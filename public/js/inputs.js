// Devices and files: camera, microphone (+ demo beat), pointer, hand tracking, loaded media.
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const url = rel => new URL(rel, import.meta.url).href;

export class Inputs {
  constructor(say = () => {}) {
    this.say = say;
    this.video = document.createElement('video');
    this.video.playsInline = true;
    this.video.muted = true;
    this.video.setAttribute('playsinline', '');
    this.cameraOn = false;
    this.facing = 'user';
    this.media = new Map();
    this.pointer = { x: 0.5, y: 0.5, speed: 0 };
    this.touch = { pts: [], hover: null };
    this.motion = { gx: 0, gy: 0, shake: 0 };
    this.motionOn = false;
    this.mic = null;
    this._a = { level: 0, bass: 0, mid: 0, high: 0, beat: 0 };
    this._aT = -1;
    this._avgBass = 0.2;
    this.hand = { x: 0.5, y: 0.5, pinch: 0, spread: 0.5, present: false };
    this.handOn = false;
    this._hl = null;
    this._hT = 0;
    this._hLoading = false;
    this.onChange = () => {};
    this._stalled = new Set();
  }

  // Start, or restart, every loaded video that is not running.
  //
  // One play() at load time is not enough on a phone. A muted inline video is normally allowed to
  // start on its own, but iOS refuses it in Low Power Mode, and both iOS and Android refuse it once
  // the await on the file has carried us outside the tap that opened the picker. The call is rejected,
  // the clip sits on its first frame, and the app looks as though it loaded a still. So keep a list of
  // the ones that would not start and try them again from inside a real tap, which is always allowed.
  // Returns how many were started, so the caller can say something useful the first time.
  playVideos() {
    let started = 0;
    for (const m of this.media.values()) {
      if (m.kind !== 'video' || !m.el.paused) continue;
      const p = m.el.play();
      started++;
      if (p && p.catch) p.catch(() => {});
    }
    return started;
  }

  // Is a loaded video sitting still when it should be running? Checked after a load and on a tap.
  stalledVideo() {
    for (const m of this.media.values()) if (m.kind === 'video' && m.el.paused) return m;
    return null;
  }

  async startCamera(facing = 'user') {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser can’t open a camera here. Try a secure (https) page.');
    this.stopCamera();
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: facing, width: { ideal: this.camW || 1920 }, height: { ideal: this.camH || 1080 }, frameRate: { ideal: 30 } },
      audio: false,
    });
    this.video.srcObject = stream;
    await this.video.play();
    this.cameraOn = true;
    this.facing = facing;
    this.onChange();
  }
  stopCamera() {
    const s = this.video.srcObject;
    if (s) s.getTracks().forEach(t => t.stop());
    this.video.srcObject = null;
    this.cameraOn = false;
    this.handOn = false;
    this.onChange();
  }

  async startMic() {
    if (this.mic) return;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser can’t open a microphone here.');
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      video: false,
    });
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const src = ctx.createMediaStreamSource(stream);
    const an = ctx.createAnalyser();
    an.fftSize = 1024;
    an.smoothingTimeConstant = 0.6;
    src.connect(an);
    this.mic = { ctx, stream, an, f: new Uint8Array(an.frequencyBinCount), td: new Uint8Array(an.fftSize) };
    this.onChange();
  }
  stopMic() {
    if (!this.mic) return;
    this.mic.stream.getTracks().forEach(t => t.stop());
    this.mic.ctx.close();
    this.mic = null;
    this.onChange();
  }

  // Returns {level,bass,mid,high,beat}, each 0..1, computed once per frame
  audio(useMic, t) {
    if (this._aT === t) return this._a;
    this._aT = t;
    const a = this._a;
    if (useMic && this.mic) {
      const m = this.mic;
      m.an.getByteFrequencyData(m.f);
      m.an.getByteTimeDomainData(m.td);
      const avg = (a0, b0) => {
        let s = 0;
        for (let i = a0; i < b0; i++) s += m.f[i];
        return s / ((b0 - a0) * 255);
      };
      let rms = 0;
      for (let i = 0; i < m.td.length; i++) {
        const v = (m.td[i] - 128) / 128;
        rms += v * v;
      }
      rms = Math.sqrt(rms / m.td.length);
      a.level = clamp(rms * 3);
      a.bass = clamp(avg(1, 7) * 1.6);
      a.mid = clamp(avg(7, 45) * 2.4);
      a.high = clamp(avg(45, 200) * 4);
      this._avgBass += (a.bass - this._avgBass) * 0.05;
      a.beat = Math.max(a.beat * 0.88, a.bass > this._avgBass * 1.35 && a.bass > 0.3 ? 1 : 0);
    } else {
      const bp = (t * 2) % 1,
        kick = Math.exp(-bp * 6),
        hat = Math.exp(-((t * 4 + 0.5) % 1) * 9) * 0.8;
      a.bass = kick;
      a.mid = 0.35 + 0.25 * Math.sin(t * 3.1) + hat * 0.3;
      a.high = hat;
      a.level = Math.max(kick * 0.85, hat * 0.5, 0.2);
      a.beat = bp < 0.08 ? 1 : kick * 0.5;
    }
    return a;
  }

  // One frame of sound for the Audio in signal: a 512-band spectrum (0..255 per band, like a Web Audio analyser) and its
  // loudness. kind: 'bird' (built-in bird song), 'beat' (built-in beat), 'mic', or 'foot' (the sound of a loaded video).
  audioFrame(kind, t) {
    this._af = this._af || {};
    let a = this._af[kind];
    if (!a) a = this._af[kind] = { f: new Uint8Array(512), td: new Uint8Array(1024), rms: 0, binHz: 48000 / 1024, t: -1, live: false };
    if (a.t === t) return a;
    a.t = t;
    if (kind === 'mic' || kind === 'foot') {
      const src = kind === 'mic' ? this.mic : this.footSource();
      if (!src) {
        a.f.fill(0);
        a.rms = 0;
        a.live = false;
        return a;
      }
      src.an.getByteFrequencyData(a.f);
      src.an.getByteTimeDomainData(a.td);
      let r = 0;
      for (let i = 0; i < a.td.length; i++) {
        const v = (a.td[i] - 128) / 128;
        r += v * v;
      }
      a.rms = Math.sqrt(r / a.td.length);
      a.binHz = src.an.context.sampleRate / src.an.fftSize;
      a.live = true;
      return a;
    }
    // built-in demo sounds, made up from maths so they work without a microphone
    const hz = a.binHz,
      g = (f, c, w) => Math.exp(-(((f - c) / w) ** 2)),
      rnd = n => {
        const x = Math.sin(n * 91.345 + 3.21) * 43758.5453;
        return x - Math.floor(x);
      };
    let env = 0,
      fc = 4000;
    if (kind === 'bird') {
      // phrases of quick chirps with silences between them, and one loud call at the end of each phrase
      const ph = t % 7.2;
      if (ph < 4.7) {
        const step = 0.17,
          k = Math.floor(t / step);
        for (const kk of [k - 1, k]) {
          if (rnd(kk) > 0.74) continue;
          const t0 = kk * step + rnd(kk + 0.5) * 0.06,
            d = t - t0;
          if (d < 0 || d > 0.09) continue;
          const e = Math.sin((Math.PI * d) / 0.09) * (0.45 + 0.55 * rnd(kk + 0.3));
          if (e > env) ((env = e), (fc = 2800 + rnd(kk + 0.7) * 3600 + d * 14000 * (rnd(kk + 0.9) - 0.5)));
        }
        if (ph > 4.42 && ph < 4.6) ((env = Math.max(env, Math.sin(((ph - 4.42) / 0.18) * Math.PI))), (fc = 3600 + (ph - 4.42) * 9000));
      }
      for (let i = 0; i < 512; i++) {
        const f = i * hz;
        a.f[i] = Math.min(255, 22 * g(f, 300, 900) + 10 * rnd(i + t * 60) + 235 * env * (g(f, fc, 650) + 0.35 * g(f, fc * 2, 900)));
      }
      a.rms = env * 0.3;
    } else {
      const bp = (t * 2) % 1,
        kick = Math.exp(-bp * 6),
        hat = Math.exp(-((t * 4 + 0.5) % 1) * 9) * 0.8;
      for (let i = 0; i < 512; i++) {
        const f = i * hz;
        a.f[i] = Math.min(
          255,
          240 * kick * g(f, 70, 70) +
            90 * g(f, 900, 1200) * (0.6 + 0.4 * Math.sin(t * 3.1)) +
            200 * hat * g(f, 9000, 3500) +
            8 * rnd(i + t * 50),
        );
      }
      a.rms = Math.max(kick * 0.3, hat * 0.12, 0.05);
    }
    a.live = true;
    return a;
  }
  // The sound of the first loaded video: unmute it and listen to it through an analyser (must start from a tap).
  async startFootSound() {
    const m = [...this.media.values()].find(x => x.kind === 'video');
    if (!m) throw new Error('First load a video with sound into a Media node (Media → Load image or video…).');
    if (!this.actx) this.actx = new (window.AudioContext || window.webkitAudioContext)();
    const resumed = this.actx.resume();
    this.footOn = true;
    this.hookFoot(m);
    m.el.muted = false;
    m.el.play().catch(() => {});
    await resumed;
    this.onChange();
  }
  hookFoot(m) {
    if (m.fa) return m.fa;
    const ctx = this.actx,
      src = ctx.createMediaElementSource(m.el),
      an = ctx.createAnalyser();
    an.fftSize = 1024;
    an.smoothingTimeConstant = 0.45;
    src.connect(an);
    an.connect(ctx.destination);
    m.fa = { src, an };
    return m.fa;
  }
  footSource() {
    if (!this.footOn || !this.actx) return null;
    const m = [...this.media.values()].find(x => x.kind === 'video');
    if (!m) return null;
    if (!m.fa)
      try {
        this.hookFoot(m);
        m.el.muted = false;
      } catch {
        return null;
      }
    return m.fa;
  }

  loadFile(nodeId, file) {
    const old = this.media.get(nodeId);
    if (old?.objectUrl) URL.revokeObjectURL(old.objectUrl);
    const isVideo = file.type.startsWith('video/') || /\.(mp4|mov|m4v|webm)$/i.test(file.name);
    // Loading a video on a phone is not the same as loading one on a desktop.
    //
    // This used to wait for loadeddata or canplay and give up after eight seconds. Both of those
    // mean "a frame has been decoded", and iOS will not decode a frame of a video nobody has asked
    // to play - more so in Low Power Mode, and more so again for the twenty-megabyte clips the
    // Photos picker hands over. So the wait ran out on a file that was perfectly good, and the app
    // said "That video couldn't be read. Try an MP4 or WebM", which sent people off converting
    // files that never needed converting.
    //
    // What it does now: ask it to play straight away, which is what makes iOS fetch and decode at
    // all; accept loadedmetadata, which fires early and tells us the one thing the renderer needs,
    // the frame size; and wait longer, in proportion to the file. The renderer already draws a
    // holding frame until readyState reaches 2, so handing it back at metadata costs nothing.
    const tryVideo = (src, ms) =>
      new Promise((res, rej) => {
        const v = document.createElement('video');
        v.muted = true;
        v.loop = true;
        v.playsInline = true;
        v.setAttribute('playsinline', '');
        v.preload = 'auto';
        let done = false;
        const finish = (fn, arg) => {
          if (done) return;
          done = true;
          clearTimeout(tm);
          fn(arg);
        };
        const ok = () => {
          // Metadata with no picture in it is a real failure: the container opened but this browser
          // cannot decode the video track. Saying so beats waiting out the clock.
          if (v.videoWidth > 0) finish(res, v);
          else if (v.readyState >= 2) finish(rej, new Error('no video track this browser can decode'));
        };
        const tm = setTimeout(() => {
          // Out of time, but if the size is known the clip is only slow, not broken - take it.
          if (v.videoWidth > 0) finish(res, v);
          else finish(rej, new Error('timed out before the video said how big it is'));
        }, ms);
        v.addEventListener('loadedmetadata', ok);
        v.addEventListener('loadeddata', ok);
        v.addEventListener('canplay', ok);
        v.addEventListener('error', () => finish(rej, new Error('the browser rejected the file')));
        v.src = src;
        v.load();
        // Before the wait, not after it: on iOS this is what starts the fetch and the decode.
        const pr = v.play();
        if (pr && pr.catch) pr.catch(() => {});
      });
    const loadVideo = async () => {
      const objectUrl = URL.createObjectURL(file);
      // Twelve seconds, and another six for every ten megabytes, up to a minute. A phone reading a
      // long clip out of Photos over a slow filesystem is not a broken phone.
      const wait = Math.min(60000, 12000 + (file.size / 10485760) * 6000);
      let why = '';
      try {
        const el = await tryVideo(objectUrl, wait);
        this.media.set(nodeId, { el, kind: 'video', name: file.name, objectUrl });
        return file.name;
      } catch (e) {
        why = e.message;
        URL.revokeObjectURL(objectUrl);
      }
      // Some sandboxed previews refuse local video URLs. If the host offers file storage, route the video through it.
      let assets = null;
      try {
        assets = await window.claude?.use?.('assets');
      } catch {
        assets = null;
      }
      if (assets && file.size <= 20 * 1024 * 1024) {
        try {
          const up = await assets.upload(file);
          const el = await tryVideo(up.url, 30000);
          this.media.set(nodeId, { el, kind: 'video', name: file.name, objectUrl: null });
          return file.name;
        } catch {
          /* fall through */
        }
      }
      const big = file.size > 20 * 1024 * 1024;
      if (window.self !== window.top)
        throw new Error(
          big
            ? 'This preview can’t play videos over 20 MB. Trim the clip, or open the full hosted site for any size.'
            : 'This preview blocked that video. Open the full hosted site to use your own videos.',
        );
      // Say which of the two it was. They need opposite things from you: a format this browser
      // cannot decode has to be converted, a clip that ran out of time just has to be tried again.
      throw new Error(
        /decode/.test(why)
          ? 'This browser can’t decode that video. On iPhone, Settings → Camera → Formats → Most Compatible records one it can, or export the clip as MP4 (H.264).'
          : `Gave up waiting for ${file.name} (${Math.round(file.size / 1048576)} MB). It may just be slow — try it again, and if your phone is in Low Power Mode, turning that off helps.`,
      );
    };
    if (isVideo) return loadVideo();
    return new Promise((resolve, reject) => {
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        this.media.set(nodeId, { el: img, kind: 'image', name: file.name, objectUrl });
        resolve(file.name);
      };
      img.onerror = () => reject(new Error('That image couldn’t be read. Try a PNG or JPG.'));
      img.src = objectUrl;
    });
  }

  async startMotion() {
    if (this.motionOn) return;
    const DM = window.DeviceMotionEvent,
      DO = window.DeviceOrientationEvent;
    if (DM && typeof DM.requestPermission === 'function') {
      const r = await DM.requestPermission();
      if (r !== 'granted')
        throw new Error(
          'Motion access was not allowed. On iPhone, allow it when asked, or enable Motion & Orientation Access in Safari settings.',
        );
    }
    window.addEventListener('deviceorientation', e => {
      this.motion.gx = e.gamma || 0;
      this.motion.gy = (e.beta || 0) - 45;
    });
    window.addEventListener('devicemotion', e => {
      const a = e.accelerationIncludingGravity || e.acceleration;
      if (!a) return;
      const m = Math.hypot(a.x || 0, a.y || 0, a.z || 0);
      const d = Math.abs(m - 9.81);
      this.motion.shake = Math.max(d, this.motion.shake * 0.9);
    });
    this.motionOn = true;
    this.onChange();
  }
  // ask the camera for 4K when the output is 1440p or 4K, otherwise 1080p
  async setCameraQuality(h) {
    const [w, hh] = h >= 1440 ? [3840, 2160] : [1920, 1080];
    if (this.camW === w) return;
    this.camW = w;
    this.camH = hh;
    const tr = this.video.srcObject?.getVideoTracks?.()[0];
    if (tr) {
      try {
        await tr.applyConstraints({ width: { ideal: w }, height: { ideal: hh }, frameRate: { ideal: 30 } });
      } catch {}
    }
  }
  async startHand() {
    if (this._hLoading) return;
    this._hLoading = true;
    try {
      if (!this.cameraOn) await this.startCamera(this.facing);
      if (!this._hl) {
        const vision = await import('../vendor/mediapipe/vision_bundle.mjs');
        const files = await vision.FilesetResolver.forVisionTasks(url('../vendor/mediapipe/wasm'));
        this._hl = await vision.HandLandmarker.createFromOptions(files, {
          baseOptions: { modelAssetPath: url('../models/hand.task'), delegate: 'CPU' },
          runningMode: 'VIDEO',
          numHands: 2,
        });
      }
      this.handOn = true;
      this.onChange();
    } finally {
      this._hLoading = false;
    }
  }
  updateHand(now) {
    if (!this.handOn || !this._hl || this.video.readyState < 2 || now - this._hT < 33) return;
    this._hT = now;
    let r;
    try {
      r = this._hl.detectForVideo(this.video, now);
    } catch {
      return;
    }
    const lm = r.landmarks?.[0];
    const h = this.hand;
    h.present = !!lm;
    h.hands = (r.landmarks || []).map(l => l.map(p => ({ x: p.x, y: p.y })));
    if (!lm) return;
    const d = (a, b) => Math.hypot(lm[a].x - lm[b].x, lm[a].y - lm[b].y);
    const size = Math.max(0.01, d(0, 9));
    const mirror = this.facing === 'user';
    h.x = clamp(mirror ? 1 - lm[8].x : lm[8].x);
    h.y = clamp(1 - lm[8].y);
    h.pinch = clamp(1 - d(4, 8) / (size * 0.9));
    h.spread = clamp(((d(0, 8) + d(0, 12) + d(0, 16) + d(0, 20)) / 4 / size - 0.8) / 1.3);
  }
}
