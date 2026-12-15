// Procedural demo footage so every effect has something to work on before you load media.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = n => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export const SCENES = ['Glowing tree', 'Thunderstorm', 'Dancer', 'Marble bust', 'Leaves (video)'];

// Scenes that were filmed rather than drawn: a short muted clip that plays forward and then back, so
// it loops without a jump. It is fetched only when the scene is first chosen, and it is paused again
// whenever nothing has shown it for a moment, so a phone is not left decoding a video nobody sees.
const CLIPS = { 4: new URL('../media/leaves.mp4', import.meta.url).href };
const clips = new Map();
let sweep = 0;

export const isClip = scene => (scene | 0) in CLIPS;

function start(v) {
  v.lastTry = performance.now();
  const p = v.play();
  // Refused (iOS in Low Power Mode will not start even a muted clip on its own): say so, and the next
  // tap starts it - see playClips
  if (p && p.then)
    p.then(
      () => (v.refused = false),
      e => (v.refused = e?.name === 'NotAllowedError'),
    );
}

// The scene's video element, playing, or null for a drawn scene.
export function demoClip(scene) {
  const src = CLIPS[scene | 0];
  if (!src) return null;
  let v = clips.get(src);
  if (!v) {
    v = document.createElement('video');
    v.muted = true;
    v.loop = true;
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.preload = 'auto';
    v.src = src;
    clips.set(src, v);
    sweep ||= setInterval(() => {
      const now = performance.now();
      for (const c of clips.values()) if (!c.paused && now - c.seen > 1500) c.pause();
    }, 1000);
  }
  v.seen = performance.now();
  // a refused play is tried again now and then, not on every frame
  if (v.paused && !(v.refused && v.seen - v.lastTry < 2000)) start(v);
  return v;
}

// From inside a tap, which is always allowed to start a video: start every clip that is on screen.
export function playClips() {
  const now = performance.now();
  for (const v of clips.values()) if (v.paused && now - v.seen < 1500) start(v);
}

export function drawDemo(g, w, h, t, scene) {
  g.globalCompositeOperation = 'source-over';
  g.shadowBlur = 0;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  // a filmed scene's holding frame, while its clip loads, or says why it is not running
  if (isClip(scene)) {
    const v = demoClip(scene);
    return still(g, w, h, v?.error ? 'The clip could not load' : v?.refused ? 'Tap to start the clip' : '');
  }
  [tree, storm, dancer, bust][scene | 0](g, w, h, t);
}

function still(g, w, h, say) {
  g.fillStyle = '#060807';
  g.fillRect(0, 0, w, h);
  if (!say) return;
  g.fillStyle = 'rgba(235,240,235,.75)';
  g.font = `500 ${Math.round(Math.min(w, h) * 0.045)}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(say, w / 2, h / 2);
  g.textAlign = 'start';
  g.textBaseline = 'alphabetic';
}

function tree(g, w, h, t) {
  g.fillStyle = '#020203';
  g.fillRect(0, 0, w, h);
  const s = Math.min(w, h * 1.1);
  const grd = g.createRadialGradient(w / 2, h * 0.55, 0, w / 2, h * 0.55, s * 0.7);
  grd.addColorStop(0, 'rgba(70,75,90,.35)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'lighter';
  const baseY = h * 0.8,
    trunk = s * 0.2;
  const branch = (x, y, len, ang, depth, id) => {
    const sway = Math.sin(t * 1.1 + depth * 0.6 + id * 0.37) * 0.022 * (9 - depth);
    const a = ang + sway,
      x2 = x + Math.cos(a) * len,
      y2 = y + Math.sin(a) * len;
    g.strokeStyle = `rgba(200,208,225,${0.16 + depth * 0.03})`;
    g.lineWidth = Math.max(0.6, depth * s * 0.0045);
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x2, y2);
    g.stroke();
    if (depth <= 3) {
      const n = depth === 1 ? 7 : 3;
      for (let k = 0; k < n; k++) {
        const r1 = hash(id * 13.1 + k * 7.7),
          r2 = hash(id * 5.3 + k * 3.1);
        const lx = x2 + (r1 - 0.5) * s * 0.05,
          ly = y2 + (r2 - 0.5) * s * 0.05,
          lr = s * (0.004 + hash(id + k) * 0.007);
        const flick = 0.55 + 0.45 * Math.sin(t * 2 + id + k * 2);
        g.fillStyle = `rgba(235,240,255,${0.16 + 0.26 * flick})`;
        g.fillRect(lx, ly, lr * 1.6, lr * 0.9);
      }
    }
    if (depth <= 1) return;
    const sp = 0.32 + hash(id * 2.1) * 0.3;
    branch(x2, y2, len * (0.7 + hash(id) * 0.1), a - sp, depth - 1, id * 2 + 1);
    branch(x2, y2, len * (0.7 + hash(id + 4) * 0.1), a + sp, depth - 1, id * 2 + 2);
    if (depth > 4 && hash(id * 9) > 0.55) branch(x2, y2, len * 0.55, a + (hash(id) - 0.5) * 0.4, depth - 2, id * 3 + 7);
  };
  branch(w / 2, baseY, trunk, -Math.PI / 2, 9, 1);
  // roots
  for (let i = 0; i < 9; i++) {
    const dir = (i / 8 - 0.5) * 2.4 + Math.PI / 2,
      len = s * (0.12 + hash(i) * 0.1);
    g.strokeStyle = 'rgba(190,200,225,.45)';
    g.lineWidth = Math.max(0.8, s * 0.004 * (1 - (i % 3) * 0.25));
    g.beginPath();
    g.moveTo(w / 2, baseY);
    g.quadraticCurveTo(
      w / 2 + Math.cos(dir) * len * 0.5,
      baseY + Math.abs(Math.sin(dir)) * len * 0.15,
      w / 2 + Math.sin((i - 4) * 0.5) * len * 1.4,
      baseY + len * 0.1,
    );
    g.stroke();
  }
  g.globalCompositeOperation = 'source-over';
}

function storm(g, w, h, t) {
  const phase = t % 2.4,
    strike = Math.floor(t / 2.4);
  let flash = 0;
  if (phase < 0.6)
    flash = Math.max(0, Math.sin(phase * 40) * 0.5 + 0.5) * Math.exp(-phase * 3.5) + (phase > 0.15 && phase < 0.25 ? 0.5 : 0);
  const sky = g.createLinearGradient(0, 0, 0, h * 0.8);
  sky.addColorStop(0, '#060c1c');
  sky.addColorStop(1, '#22335e');
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  const r = rng(11);
  for (let i = 0; i < 26; i++) {
    const cx = (((r() * 1.4 - 0.2) * w + t * (4 + r() * 8)) % (w * 1.3)) - w * 0.1,
      cy = h * (0.18 + r() * 0.4),
      rad = w * (0.12 + r() * 0.22);
    const gr = g.createRadialGradient(cx, cy, 0, cx, cy, rad);
    const lum = 95 + r() * 45 + flash * 140 * (1 - Math.abs(cx / w - 0.5));
    gr.addColorStop(0, `rgba(${lum},${lum + 12},${lum + 40},${0.26 + r() * 0.16})`);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  }
  if (flash > 0.02) {
    const rb = rng(strike * 97 + 5);
    let x = w * (0.25 + rb() * 0.5),
      y = h * 0.12;
    g.save();
    g.strokeStyle = `rgba(235,242,255,${Math.min(1, flash * 1.3)})`;
    g.shadowColor = '#9bb8ff';
    g.shadowBlur = 26;
    g.lineWidth = w * 0.006;
    const branchOut = (x0, y0, len, dir, wdt) => {
      let px = x0,
        py = y0;
      g.lineWidth = wdt;
      g.beginPath();
      g.moveTo(px, py);
      for (let i = 0; i < len; i++) {
        px += (rb() - 0.5 + dir) * w * 0.03;
        py += h * 0.028;
        g.lineTo(px, py);
        if (rb() < 0.08 && wdt > 1.2) branchOut(px, py, len - i - 4, dir + (rb() - 0.5), wdt * 0.5);
      }
      g.stroke();
    };
    branchOut(x, y, 22, 0, w * 0.006);
    g.restore();
    const gl = g.createRadialGradient(x, h * 0.35, 0, x, h * 0.35, w * 0.6);
    gl.addColorStop(0, `rgba(190,210,255,${flash * 0.5})`);
    gl.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gl;
    g.fillRect(0, 0, w, h);
  }
  g.fillStyle = '#05070b';
  g.beginPath();
  g.moveTo(0, h * 0.78);
  for (let x = 0; x <= w; x += w / 24) g.lineTo(x, h * (0.77 + hash(x * 0.01) * 0.02));
  g.lineTo(w, h);
  g.lineTo(0, h);
  g.fill();
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(255,${190 + hash(i) * 50},${120 + hash(i + 3) * 60},${0.3 + hash(i + 1) * 0.5})`;
    g.fillRect(hash(i * 3.3) * w, h * (0.8 + hash(i * 1.7) * 0.05), 2, 2);
  }
}

function dancer(g, w, h, t) {
  const bg = g.createRadialGradient(w / 2, h * 0.45, 0, w / 2, h * 0.45, h * 0.8);
  bg.addColorStop(0, '#3a3a40');
  bg.addColorStop(1, '#101012');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(0,0,0,.35)';
  g.fillRect(0, h * 0.78, w, h * 0.22);
  const s = h * 0.0011,
    cx = w / 2 + Math.sin(t * 0.8) * w * 0.14,
    hip = h * 0.55 + Math.sin(t * 3.2) * h * 0.012;
  const limb = (x0, y0, a1, l1, a2, l2, wd) => {
    const x1 = x0 + Math.cos(a1) * l1,
      y1 = y0 + Math.sin(a1) * l1,
      x2 = x1 + Math.cos(a2) * l2,
      y2 = y1 + Math.sin(a2) * l2;
    g.lineWidth = wd;
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.lineTo(x2, y2);
    g.stroke();
  };
  g.strokeStyle = '#08080a';
  g.fillStyle = '#08080a';
  const lean = Math.sin(t * 1.6) * 0.25,
    sh = [cx + Math.sin(lean) * 40 * s * 2, hip - Math.cos(lean) * 200 * s * 2];
  g.lineWidth = 62 * s * 2;
  g.beginPath();
  g.moveTo(cx, hip);
  g.lineTo(sh[0], sh[1]);
  g.stroke();
  g.beginPath();
  g.arc(sh[0] + Math.sin(lean * 1.5) * 20 * s, sh[1] - 70 * s * 2, 40 * s * 2, 0, 7);
  g.fill();
  const P = t * 3.2;
  limb(
    sh[0] - 25 * s * 2,
    sh[1] + 10,
    Math.PI * 0.5 + Math.sin(P) * 1.1 + 0.2,
    120 * s * 2,
    Math.PI * 0.5 + Math.sin(P + 1) * 1.4,
    110 * s * 2,
    26 * s * 2,
  );
  limb(
    sh[0] + 25 * s * 2,
    sh[1] + 10,
    Math.PI * 0.5 - Math.sin(P + 0.5) * 1.2 - 0.2,
    120 * s * 2,
    Math.PI * 0.5 - Math.sin(P + 1.5) * 1.3,
    110 * s * 2,
    26 * s * 2,
  );
  limb(
    cx - 18 * s * 2,
    hip,
    Math.PI * 0.5 + Math.sin(P * 0.5) * 0.4,
    150 * s * 2,
    Math.PI * 0.5 + Math.sin(P * 0.5 + 1) * 0.3,
    150 * s * 2,
    34 * s * 2,
  );
  limb(
    cx + 18 * s * 2,
    hip,
    Math.PI * 0.5 - Math.sin(P * 0.5) * 0.4,
    150 * s * 2,
    Math.PI * 0.5 - Math.sin(P * 0.5 + 1) * 0.3,
    150 * s * 2,
    34 * s * 2,
  );
}

function bust(g, w, h, t) {
  g.fillStyle = '#010102';
  g.fillRect(0, 0, w, h);
  const cx = w / 2,
    cy = h * 0.42,
    rx = h * 0.17,
    ry = h * 0.23,
    la = t * 0.5,
    lx = cx + Math.cos(la) * rx * 1.6,
    ly = cy - ry * 0.3;
  const ell = (x, y, a, b, c0, c1, rot) => {
    g.save();
    g.translate(x, y);
    g.rotate(rot || 0);
    g.scale(a, b);
    const gr = g.createRadialGradient(((lx - x) / a) * 0.5, ((ly - y) / b) * 0.5, 0, 0, 0, 1.2);
    gr.addColorStop(0, c0);
    gr.addColorStop(1, c1);
    g.fillStyle = gr;
    g.beginPath();
    g.arc(0, 0, 1, 0, 7);
    g.fill();
    g.restore();
  };
  ell(cx, h * 0.83, h * 0.36, h * 0.2, '#a8a8ac', '#020203'); // shoulders
  ell(cx, h * 0.62, h * 0.09, h * 0.15, '#9a9a9e', '#020203'); // neck
  ell(cx, cy, rx, ry, '#f0f0f2', '#0a0a0c'); // head
  ell(cx, cy - ry * 0.78, rx * 1.05, ry * 0.42, '#505056', '#010102'); // hair
  g.fillStyle = 'rgba(0,0,0,.75)';
  for (const sx of [-1, 1]) {
    g.beginPath();
    g.ellipse(cx + sx * rx * 0.38, cy - ry * 0.12, rx * 0.18, ry * 0.06, 0, 0, 7);
    g.fill();
  }
  g.fillStyle = 'rgba(255,255,255,.35)';
  g.beginPath();
  g.ellipse(cx, cy + ry * 0.08, rx * 0.08, ry * 0.26, 0, 0, 7);
  g.fill();
  g.strokeStyle = 'rgba(0,0,0,.7)';
  g.lineWidth = h * 0.006;
  g.beginPath();
  g.moveTo(cx - rx * 0.28, cy + ry * 0.5);
  g.quadraticCurveTo(cx, cy + ry * (0.55 + Math.sin(t * 2) * 0.03), cx + rx * 0.28, cy + ry * 0.5);
  g.stroke();
  const r = rng(5);
  g.fillStyle = 'rgba(255,255,255,.05)';
  for (let i = 0; i < 400; i++) {
    g.fillRect(cx + (r() - 0.5) * rx * 2, cy + (r() - 0.5) * ry * 2, 2, 2);
  }
}
