// Devices and files: camera, microphone (+ demo beat), pointer, hand tracking, loaded media.
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const url = rel => new URL(rel, import.meta.url).href;

// ---------------------------------------------------------------- a video's soundtrack, read from the file
// Listening to a playing video through the browser's own analyser can come back as pure silence on an iPhone while
// the video plays out loud: the sound reaches the speaker and none of it reaches the nodes. So the soundtrack is
// decoded from the file once, and each frame's spectrum is worked out here from the samples at the point the video
// has reached. That needs no tap and works while the video is muted. It is scaled exactly the way a Web Audio
// analyser scales it (Blackman window, smoothing over time, -100..-30 dB onto 0..255), so every node that reads
// sound sees the same numbers whichever way the sound arrived.
const TRACK_RATE = 32000, // up to 16 kHz, the top of every pitch range in the app
  FFT_N = 1024;
let fft = null;
function fftTables() {
  if (fft) return fft;
  const N = FFT_N,
    bits = Math.log2(N),
    rev = new Uint16Array(N),
    cos = new Float32Array(N / 2),
    sin = new Float32Array(N / 2),
    win = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
    rev[i] = r;
    const x = i / N;
    win[i] = 0.42 - 0.5 * Math.cos(2 * Math.PI * x) + 0.08 * Math.cos(4 * Math.PI * x);
  }
  for (let i = 0; i < N / 2; i++) {
    cos[i] = Math.cos((-2 * Math.PI * i) / N);
    sin[i] = Math.sin((-2 * Math.PI * i) / N);
  }
  return (fft = { rev, cos, sin, win, re: new Float32Array(N), im: new Float32Array(N) });
}
// One analyser frame from the samples that end at `end`, into a.f (spectrum bytes), a.td (waveform bytes) and a.rms.
export function spectrumOf(pcm, end, a, smooth = 0.45) {
  const N = FFT_N,
    { rev, cos, sin, win, re, im } = fftTables();
  for (let i = 0; i < N; i++) {
    const j = end - N + i,
      v = j >= 0 && j < pcm.length ? pcm[j] : 0;
    re[rev[i]] = v * win[i];
    im[rev[i]] = 0;
  }
  for (let size = 2; size <= N; size <<= 1) {
    const half = size >> 1,
      step = N / size;
    for (let s = 0; s < N; s += size)
      for (let k = 0; k < half; k++) {
        const c = cos[k * step],
          si = sin[k * step],
          i = s + k,
          j = i + half,
          tr = re[j] * c - im[j] * si,
          ti = re[j] * si + im[j] * c;
        re[j] = re[i] - tr;
        im[j] = im[i] - ti;
        re[i] += tr;
        im[i] += ti;
      }
  }
  const sm = a.sm && a.sm.length === N / 2 ? a.sm : (a.sm = new Float32Array(N / 2)),
    bins = Math.min(a.f.length, N / 2);
  for (let k = 0; k < bins; k++) {
    sm[k] = smooth * sm[k] + ((1 - smooth) * Math.hypot(re[k], im[k])) / N;
    const db = 20 * Math.log10(sm[k] + 1e-12);
    a.f[k] = clamp(Math.round((255 * (db + 100)) / 70), 0, 255);
  }
  let r = 0;
  const M = a.td.length;
  for (let i = 0; i < M; i++) {
    const j = end - M + i,
      v = j >= 0 && j < pcm.length ? pcm[j] : 0;
    a.td[i] = clamp(Math.round(128 + v * 128), 0, 255);
    r += v * v;
  }
  a.rms = Math.sqrt(r / M);
  return a;
}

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
    this.held = false; // the whole app is paused, or its page is out of sight: no audio file plays
    this.songs = new Map(); // audio files: node id -> { name, file, el, track, want }
    this.pointer = { x: 0.5, y: 0.5, speed: 0 };
    this.touch = { pts: [], hover: null };
    this.motion = { gx: 0, gy: 0, shake: 0 };
    this.motionOn = false;
    this.mic = null;
    this._a = { level: 0, bass: 0, mid: 0, high: 0, beat: 0 };
    this._aT = -1;
    this._avgBass = 0.2;
    this.face = { present: false, x: 0.5, y: 0.5, turn: 0.5, nod: 0.5, tilt: 0.5 };
    this.faceOn = false;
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
      if (m.kind !== 'video' || !m.el.paused || m.held) continue;
      const p = m.el.play();
      started++;
      if (p && p.catch) p.catch(() => {});
    }
    return started;
  }

  // Is a loaded video sitting still when it should be running? Checked after a load and on a tap.
  stalledVideo() {
    for (const m of this.media.values()) if (m.kind === 'video' && m.el.paused && !m.held) return m;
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

  // A window, a tab or the whole screen, for Screen capture. The browser asks which one every time.
  async startScreen() {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      const e = new Error('This browser can’t share a screen. Use Chrome, Edge, Firefox or Safari on a computer.');
      e.name = 'NotSupported';
      throw e;
    }
    this.stopScreen();
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30 } }, audio: false });
    if (!this.screen) {
      this.screen = document.createElement('video');
      this.screen.muted = true;
      this.screen.playsInline = true;
    }
    this.screen.srcObject = stream;
    // the browser's own "Stop sharing" bar ends the track
    stream.getVideoTracks()[0]?.addEventListener('ended', () => this.stopScreen());
    await this.screen.play();
    this.screenOn = true;
    this.onChange();
  }
  stopScreen() {
    const s = this.screen?.srcObject;
    if (s) s.getTracks().forEach(t => t.stop());
    if (this.screen) this.screen.srcObject = null;
    const was = this.screenOn;
    this.screenOn = false;
    if (was) this.onChange();
  }

  // One sound context for the microphone and the video's sound. A phone only lets it run once a tap has started or
  // resumed it, so it is made at the start of a tap's handler, before anything is awaited (by the time the
  // microphone permission prompt has been answered, the tap no longer counts), and every later tap resumes it in
  // case the phone paused it (a call, another app taking the sound, the screen locking).
  audioCtx() {
    if (!this.actx) this.actx = new (window.AudioContext || window.webkitAudioContext)();
    this.resumeAudio();
    return this.actx;
  }
  resumeAudio() {
    const x = this.actx;
    if (x && x.state !== 'running' && x.state !== 'closed') {
      const p = x.resume?.();
      if (p && p.catch) p.catch(() => {});
    }
  }

  async startMic() {
    if (this.mic) return;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser can’t open a microphone here.');
    const ctx = this.audioCtx();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      video: false,
    });
    this.resumeAudio();
    const src = ctx.createMediaStreamSource(stream);
    const an = ctx.createAnalyser();
    an.fftSize = 1024;
    an.smoothingTimeConstant = 0.6;
    src.connect(an);
    this.mic = { ctx, stream, src, an, f: new Uint8Array(an.frequencyBinCount), td: new Uint8Array(an.fftSize) };
    this.onChange();
  }
  stopMic() {
    if (!this.mic) return;
    this.mic.stream.getTracks().forEach(t => t.stop());
    this.mic.src.disconnect();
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
  // loudness. kind: 'bird' (built-in bird song), 'beat' (built-in beat), 'mic', 'foot' (the sound of a loaded video), or
  // 'song' (an audio file; id is the node asking).
  //
  // Besides the numbers it says where the sound came from (a.route: 'demo', 'mic', 'file' for a soundtrack read
  // from the video file, 'browser' for one heard through the browser's analyser) and, when there is none, why not
  // (a.why: 'micoff', 'suspended', 'novideo', 'reading', 'paused', 'tap', 'nosong', 'songtap', 'songpaused'), so a node can say so instead of going
  // black.
  audioFrame(kind, t, id) {
    this._af = this._af || {};
    const song = kind === 'song' ? this.songFor(id) : null,
      key = song ? 'song:' + song.url : kind;
    let a = this._af[key];
    if (song) song.asked = performance.now();
    if (!a)
      a = this._af[key] = {
        f: new Uint8Array(512),
        td: new Uint8Array(1024),
        rms: 0,
        binHz: 48000 / 1024,
        t: -1,
        live: false,
        route: '',
        why: '',
      };
    if (a.t === t) return a;
    a.t = t;
    a.why = '';
    const quiet = why => {
      a.f.fill(0);
      a.td.fill(128);
      a.rms = 0;
      a.live = false;
      a.why = why;
      return a;
    };
    const read = (an, route) => {
      an.getByteFrequencyData(a.f);
      an.getByteTimeDomainData(a.td);
      let r = 0;
      for (let i = 0; i < a.td.length; i++) {
        const v = (a.td[i] - 128) / 128;
        r += v * v;
      }
      a.rms = Math.sqrt(r / a.td.length);
      a.binHz = an.context.sampleRate / an.fftSize;
      a.live = true;
      a.route = route;
      // a paused context hands back the last numbers forever, or zeros: either way nothing is being heard
      if (an.context.state !== 'running') a.why = 'suspended';
      return a;
    };
    if (kind === 'mic') return this.mic ? read(this.mic.an, 'mic') : quiet('micoff');
    if (kind === 'song') {
      if (!song) return quiet('nosong');
      a.route = 'song';
      if (song.el.paused) return quiet(song.want && !this.held ? 'songtap' : 'songpaused');
      spectrumOf(song.track.pcm, Math.floor(song.el.currentTime * song.track.rate), a);
      a.binHz = song.track.rate / FFT_N;
      a.live = true;
      return a;
    }
    if (kind === 'foot') {
      const m = this.firstVideo();
      if (!m) return quiet('novideo');
      this.readTrack(m);
      if (m.track) {
        a.route = 'file';
        if (m.el.paused) return quiet('paused');
        spectrumOf(m.track.pcm, Math.floor(m.el.currentTime * m.track.rate), a);
        a.binHz = m.track.rate / FFT_N;
        a.live = true;
        return a;
      }
      if (m.trackState === 'reading') return quiet('reading');
      // the soundtrack could not be read from the file: listen through the browser instead, which needs a tap
      const src = this.footSource();
      return src ? read(src.an, 'browser') : quiet('tap');
    }
    a.route = 'demo';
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
  // ---------- your own audio file ----------
  // The file plays through an ordinary audio element, and its numbers are read from the decoded sound at the moment
  // being played (as with a video's soundtrack), so the picture stays in step and nothing needs the microphone.
  async loadSong(id, file) {
    this.dropSong(id);
    const m = { kind: 'audio', name: file.name, file, want: true, vol: 1, loop: true, rate: 1, asked: performance.now(), tried: 0 };
    m.url = URL.createObjectURL(file);
    m.el = new Audio();
    m.el.preload = 'auto';
    m.el.loop = true;
    m.el.src = m.url;
    this.readTrack(m);
    // inside the tap that chose the file: the best chance a phone gives to start the sound by itself
    m.el.play().catch(() => {});
    while (m.trackState === 'reading') await new Promise(r => setTimeout(r, 40));
    if (!m.track) {
      m.el.pause();
      URL.revokeObjectURL(m.url);
      throw new Error('That sound couldn’t be read. MP3, M4A and WAV files work.');
    }
    m.asked = performance.now();
    m.len = m.track.pcm.length / m.track.rate;
    this.songs.set(id, m);
    this.onChange();
    return m;
  }
  dropSong(id) {
    const m = this.songs.get(id);
    if (!m) return;
    m.el.pause();
    m.el.removeAttribute('src');
    URL.revokeObjectURL(m.url);
    this.songs.delete(id);
  }
  // the audio file a node listens to: its own, or else the last one loaded anywhere in the project
  songFor(id) {
    return this.songs.get(id) || [...this.songs.values()].pop() || null;
  }
  // play what should be playing (from a tap when the browser insists on one), and stop what no node listens to any more
  playSongs(tap = false) {
    const now = performance.now();
    for (const m of this.songs.values()) {
      const on = m.want && !this.held && now - m.asked < 900,
        done = !m.loop && m.el.ended;
      if (!on && !m.el.paused) m.el.pause();
      else if (on && !done && m.el.paused && (tap || now - m.tried > 1500)) {
        m.tried = now;
        m.el.play().catch(() => {});
      }
    }
  }
  // bass, mids, highs and beats of any of the sounds above, each 0 to 1
  levelsOf(a, t) {
    const l = (a.lv = a.lv || { level: 0, bass: 0, mid: 0, high: 0, beat: 0, avg: 0.2, t: -1 });
    if (l.t === t) return l;
    l.t = t;
    const avg = (lo, hi) => {
      const i0 = Math.max(1, Math.floor(lo / a.binHz)),
        i1 = Math.min(a.f.length - 1, Math.max(i0 + 1, Math.ceil(hi / a.binHz)));
      let s = 0;
      for (let i = i0; i < i1; i++) s += a.f[i];
      return s / ((i1 - i0) * 255);
    };
    l.level = clamp(a.rms * 3);
    l.bass = clamp((avg(30, 180) - 0.35) * 1.7);
    l.mid = clamp((avg(300, 2400) - 0.25) * 1.9);
    l.high = clamp((avg(4000, 12000) - 0.12) * 2.4);
    l.beat = Math.max(l.beat * 0.88, l.bass > l.avg * 1.3 && l.bass > 0.25 ? 1 : 0);
    l.avg += (l.bass - l.avg) * 0.05;
    return l;
  }

  firstVideo() {
    for (const m of this.media.values()) if (m.kind === 'video') return m;
    return null;
  }
  // Decode a loaded video's soundtrack from its file, once, in the background (see spectrumOf above). Leaves
  // m.trackState at 'reading', then 'ok' with m.track, or 'failed' (no sound track, or a file this browser will not
  // decode the sound of), when the browser's own analyser is the fallback.
  readTrack(m) {
    if (m.trackState) return;
    const Off = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!m.file || !Off || m.file.size > 400 * 1048576) {
      m.trackState = 'failed';
      return;
    }
    m.trackState = 'reading';
    (async () => {
      try {
        const data = await m.file.arrayBuffer(),
          ctx = new Off(1, 1, TRACK_RATE),
          ab = await new Promise((res, rej) => {
            const p = ctx.decodeAudioData(data, res, rej);
            if (p && p.then) p.then(res, rej);
          });
        const n = ab.length,
          k = ab.numberOfChannels,
          pcm = new Float32Array(n);
        for (let c = 0; c < k; c++) {
          const d = ab.getChannelData(c);
          for (let i = 0; i < n; i++) pcm[i] += d[i] / k;
        }
        m.track = { pcm, rate: ab.sampleRate };
        m.trackState = 'ok';
      } catch {
        m.trackState = 'failed';
      }
    })();
  }
  // The sound of the first loaded video, out loud: unmute it (must start from a tap). The nodes read its sound from
  // the file; the sound context is only made here, inside the tap, in case the file cannot be read and the browser
  // has to listen to the playing video instead.
  async startFootSound() {
    const m = this.firstVideo();
    if (!m) throw new Error('First load a video with sound into a Media node (Media → Load image or video…).');
    this.audioCtx();
    this.footOn = true;
    this.readTrack(m);
    m.el.muted = false;
    if (m.loud) m.loud.gain.value = 1;
    const p = m.el.play();
    if (p && p.catch) p.catch(() => {});
    this.onChange();
  }
  hookFoot(m) {
    if (m.fa) return m.fa;
    const ctx = this.audioCtx(),
      src = m.out || ctx.createMediaElementSource(m.el),
      an = ctx.createAnalyser();
    an.fftSize = 1024;
    an.smoothingTimeConstant = 0.45;
    src.connect(an);
    if (!m.out) an.connect(ctx.destination);
    m.fa = { src, an };
    return m.fa;
  }
  // The sound for a recording: every playing audio file and every loaded video's own soundtrack, or the microphone
  // when there is neither. Must start from a tap. Returns the track and a way to let go again, or null for silence.
  // A video that is muted on screen is recorded with its sound but stays quiet in the room.
  recordSound() {
    const songs = [...this.songs.values()].filter(m => m.want),
      // with a song playing, a muted clip's own sound would only fight it
      vids = [...this.media.values()].filter(m => m.kind === 'video' && (!m.el.muted || !songs.length) && m.trackState !== 'silent');
    if (!songs.length && !vids.length && !this.mic) return null;
    const ctx = this.audioCtx(),
      dest = ctx.createMediaStreamDestination(),
      undo = [];
    let n = 0;
    for (const m of [...songs, ...vids])
      try {
        const quiet = m.el.muted;
        if (!m.fa && !m.out) {
          m.out = ctx.createMediaElementSource(m.el);
          m.loud = ctx.createGain();
          m.out.connect(m.loud);
          m.loud.connect(ctx.destination);
        }
        const src = m.fa?.src || m.out;
        if (quiet && m.loud) {
          m.loud.gain.value = 0;
          m.el.muted = false;
          undo.push(() => {
            if (!this.footOn || m !== this.firstVideo()) m.el.muted = true;
            m.loud.gain.value = 1;
          });
        }
        src.connect(dest);
        undo.push(() => src.disconnect(dest));
        n++;
      } catch {
        /* this one cannot be tapped: the others still can */
      }
    if (!n && this.mic) {
      this.mic.src.connect(dest);
      undo.push(() => this.mic?.src.disconnect(dest));
      n++;
    }
    if (!n) return null;
    return { track: dest.stream.getAudioTracks()[0], stop: () => undo.forEach(f => f()) };
  }
  // The browser's own analyser on the playing video: only once listening was started from a tap, and only for a
  // video whose soundtrack could not be read from the file.
  footSource() {
    if (!this.footOn || !this.actx) return null;
    const m = this.firstVideo();
    if (!m || m.trackState !== 'failed') return null;
    if (!m.fa)
      try {
        this.hookFoot(m);
        m.el.muted = false;
      } catch {
        return null;
      }
    return m.fa;
  }

  releaseMedia(m) {
    m?.el.pause?.();
    if (m?.objectUrl) URL.revokeObjectURL(m.objectUrl);
  }

  loadFile(nodeId, file, onConvert = () => {}) {
    // the last file picked for a node is the one it gets, however long an earlier one is still converting
    const turn = Symbol();
    (this.turns ??= new Map()).set(nodeId, turn);
    const late = () => this.turns.get(nodeId) !== turn;
    const install = m => {
      if (late()) {
        this.releaseMedia(m);
        throw new DOMException('A newer file or project was selected.', 'AbortError');
      }
      // Keep the old clip playable if its replacement fails.
      this.releaseMedia(this.media.get(nodeId));
      this.media.set(nodeId, m);
      return file.name;
    };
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
        return install({ el, kind: 'video', name: file.name, objectUrl, file });
      } catch (e) {
        if (e.name === 'AbortError') throw e;
        why = e.message;
        URL.revokeObjectURL(objectUrl);
      }
      // An iPhone clip on a computer without HEVC: make a copy this browser can show, here on the device.
      if (/decode|rejected/.test(why)) {
        let made = null;
        try {
          const { convertVideo } = await import('./convert.js');
          if (!late()) {
            onConvert(0);
            made = await convertVideo(file, onConvert, late);
          }
        } catch (e) {
          if (!late()) console.warn('Converting the video did not work:', e);
        }
        if (late()) throw new DOMException('Stopped converting.', 'AbortError');
        if (made) {
          const url = URL.createObjectURL(made);
          try {
            const el = await tryVideo(url, 30000);
            return install({ el, kind: 'video', name: file.name, objectUrl: url, file: made, converted: true });
          } catch (e) {
            if (e.name === 'AbortError') throw e;
            URL.revokeObjectURL(url);
          }
        }
      }
      // Some sandboxed previews refuse local video URLs. If the host offers file storage, route the video through it.
      let assets = null;
      try {
        assets = await window.claude?.use?.('assets');
      } catch {
        assets = null;
      }
      if (!late() && assets && file.size <= 20 * 1024 * 1024) {
        try {
          const up = await assets.upload(file);
          const el = await tryVideo(up.url, 30000);
          return install({ el, kind: 'video', name: file.name, objectUrl: null, file });
        } catch (e) {
          if (e.name === 'AbortError') throw e;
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
        /decode|rejected/.test(why)
          ? 'This browser can’t show that video, and converting it here didn’t work. Open Spectra on the phone that filmed it, or save the clip as MP4 (H.264) and load that.'
          : `Gave up waiting for ${file.name} (${Math.round(file.size / 1048576)} MB). It may just be slow — try it again, and if your phone is in Low Power Mode, turning that off helps.`,
      );
    };
    if (isVideo) return loadVideo();
    return new Promise((resolve, reject) => {
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          resolve(install({ el: img, kind: 'image', name: file.name, objectUrl }));
        } catch (e) {
          reject(e);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('That image couldn’t be read. Try a PNG or JPG.'));
      };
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
  // the face in the camera (see packs/face-track.js); a Face tracking node fills this in too when this is off
  async startFace() {
    if (this._fLoading) return;
    this._fLoading = true;
    try {
      if (!this.cameraOn) await this.startCamera(this.facing);
      const { makeFace, readFace } = await import('./packs/face-track.js');
      this._fl ||= await makeFace(1);
      this._readFace = readFace;
      this.faceOn = true;
      this.onChange();
    } finally {
      this._fLoading = false;
    }
  }
  updateFace(now) {
    const v = this.video;
    if (!this.faceOn || v.readyState < 2 || now - (this._fT || 0) < 40) return;
    this._fT = now;
    try {
      this._readFace(this.face, this._fl.lm.detectForVideo(v, now), v.videoWidth / v.videoHeight || 1, this.facing === 'user');
    } catch {
      /* no frame yet */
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
