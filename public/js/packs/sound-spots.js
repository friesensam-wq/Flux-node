// Sound spots: the sound decides where things appear. Every burst of sound drops a small cluster of bright dots
// somewhere in the frame, and they fade out. Plug it into Plexus lines, Linked 3D boxes or Wire lattice 3D: those
// nodes lock onto bright parts, so the web of lines and the numbered boxes jump to wherever the sound just landed,
// like the bird-song point cloud clip. Pitch can decide how high a spot sits, loudness how big and bright it is.
import { R, S, C, B, rgba } from '../kit.js';

export const SOUND_SPOT_NODES = [];
const add = d => SOUND_SPOT_NODES.push(d);

// repeatable pseudo-random numbers (same sound, same picture)
const hash = n => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

function canvasFor(c) {
  const s = c.state,
    W = c.out.w,
    H = c.out.h;
  if (!s.cv) s.cv = document.createElement('canvas');
  if (s.cv.width !== W || s.cv.height !== H) {
    s.cv.width = W;
    s.cv.height = H;
    s.dirty = true;
  }
  return s.cv.getContext('2d');
}

// What the sound is doing right now, inside the pitch range: how loud, and how high the pitch sits (0 low .. 1 high).
export function listen(a, lo, hi) {
  const i0 = clamp(Math.floor(lo / a.binHz), 1, a.f.length - 2),
    i1 = clamp(Math.ceil(hi / a.binHz), i0 + 1, a.f.length - 1);
  let sum = 0,
    wsum = 0;
  for (let i = i0; i <= i1; i++) {
    const v = a.f[i] / 255;
    sum += v;
    wsum += v * v * i;
  }
  const loud = sum / (i1 - i0 + 1);
  let sq = 0;
  for (let i = i0; i <= i1; i++) sq += (a.f[i] / 255) ** 2;
  const centre = sq > 1e-6 ? wsum / sq : (i0 + i1) / 2;
  return { loud, pitch: clamp((centre - i0) / (i1 - i0)) };
}

// Update the list of spots for this frame: spawn new ones when sound arrives, age the old ones.
export function stepSpots(s, P, snd, t) {
  s.spots = s.spots || [];
  const dt = s.last === undefined || t < s.last || t - s.last > 0.5 ? 0 : t - s.last;
  s.last = t;
  // ignore the steady background hiss: the floor drops straight away and creeps back up slowly
  s.floor = s.floor === undefined ? snd.loud : Math.min(snd.loud, s.floor + dt * 0.02);
  const level = clamp((snd.loud - s.floor) * P.gain * 2.2);
  s.avg = s.avg === undefined ? level : s.avg + (level - s.avg) * Math.min(1, dt * 8);
  const onset = level > P.thr && level > s.avg * 1.25 + 0.03;
  // while the sound stays loud, keep dropping spots, faster the louder it is
  const gap = (0.9 - 0.6 * level) / Math.max(0.2, P.busy);
  const since = t - (s.lastSpawn ?? -9);
  if (level > P.thr && ((onset && since > 0.14) || since > gap)) {
    s.lastSpawn = t;
    s.n = (s.n || 0) + 1;
    const n = s.n,
      prev = s.spots[s.spots.length - 1] || { x: 0.5, y: 0.5 };
    // where: sideways is a jump from the last spot (all the way across at Jump = 1), height follows pitch
    const rx = hash(n * 1.7),
      ry = hash(n * 2.9);
    const x = clamp(P.jump >= 1 ? 0.1 + 0.8 * rx : prev.x + (rx - 0.5) * (0.12 + P.jump * 0.9), 0.08, 0.92);
    const yPitch = 0.12 + 0.76 * (1 - snd.pitch),
      yRand = 0.1 + 0.8 * ry;
    const y = clamp(yRand + (yPitch - yRand) * P.pitchy, 0.08, 0.92);
    s.spots.push({
      x,
      y,
      r: (0.35 + 0.65 * level) * P.size,
      amp: clamp(0.45 + level * 0.8, 0, 1.4),
      life: P.linger * (0.7 + 0.6 * hash(n * 5.3)),
      age: 0,
      seed: n,
    });
    if (s.spots.length > P.max) s.spots.splice(0, s.spots.length - P.max);
  }
  for (const sp of s.spots) sp.age += dt;
  s.spots = s.spots.filter(sp => sp.age < sp.life);
}

export function drawSpots(ctx, W, H, s, P) {
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'lighter';
  for (const sp of s.spots) {
    const k = clamp(1 - sp.age / sp.life),
      fade = Math.min(1, sp.age / 0.04 + 0.2) * k * k * (3 - 2 * k) ** 0.5,
      R0 = sp.r * 0.16 * H,
      cx = sp.x * W,
      cy = sp.y * H;
    // soft glow under the cluster
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R0 * 1.6);
    g.addColorStop(0, rgba(P.color, 0.55 * sp.amp * fade));
    g.addColorStop(1, rgba(P.color, 0));
    ctx.fillStyle = g;
    ctx.fillRect(cx - R0 * 1.6, cy - R0 * 1.6, R0 * 3.2, R0 * 3.2);
    // the bright dots the web nodes lock onto
    for (let i = 0; i < P.dots; i++) {
      const a = hash(sp.seed * 13.1 + i * 3.7) * Math.PI * 2,
        d = Math.sqrt(hash(sp.seed * 7.3 + i * 5.9)) * R0 * 0.75,
        px = cx + Math.cos(a) * d,
        py = cy + Math.sin(a) * d * 0.8,
        pr = Math.max(1.5, H * 0.006 * (0.6 + hash(sp.seed + i) * 1.2));
      ctx.fillStyle = rgba(P.color, clamp(0.95 * sp.amp * fade));
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

add({
  type: 'soundspots',
  label: 'Sound spots',
  cat: 'gen',
  inputs: 1,
  optionalInput: true,
  inputNames: ['picture (optional)'],
  micSrc: 2,
  desc: 'Bright spots that appear wherever there is sound, then fade. Pitch sets how high a spot sits, loudness sets its size. Plug it into Plexus lines, Linked 3D boxes or Wire lattice 3D and they jump to each new spot, like the bird-song clip.',
  actions: [
    { id: 'mic', label: 'Enable microphone' },
    { id: 'footsound', label: 'Use the video’s sound (Media node)' },
  ],
  frags: {
    main: `uniform sampler2D uOv;
void main(){ vec3 c=texture(uOv,vUv).rgb; if(uHas.x>.5) c+=T0(vUv)*p_dim; fragColor=vec4(c,1.); }`,
  },
  params: [
    S('src', 'Sound from', ['Demo bird song', 'Demo beat', 'Microphone', 'The video’s own sound'], 0),
    R('gain', 'Sensitivity', 0.2, 6, 1.5),
    R('lo', 'Lowest pitch', 200, 8000, 1500, 50, ' Hz'),
    R('hi', 'Highest pitch', 1000, 16000, 9000, 50, ' Hz'),
    R('thr', 'Sound needed', 0.02, 0.8, 0.12),
    R('busy', 'How often', 0.2, 3, 1),
    R('pitchy', 'Pitch sets height', 0, 1, 0.8),
    R('jump', 'Jump between spots', 0, 1, 1),
    R('size', 'Spot size', 0.3, 3, 1.2),
    R('dots', 'Dots per spot', 1, 14, 7, 1),
    R('linger', 'Spots stay for', 0.2, 4, 1.4, 0.05, ' s'),
    R('max', 'Most spots at once', 1, 30, 10, 1),
    C('color', 'Spot colour', '#ffffff'),
    R('dim', 'Show picture behind', 0, 1, 0),
  ],
  render(c) {
    const s = c.state,
      P = c.P,
      W = c.out.w,
      H = c.out.h,
      ctx = canvasFor(c);
    const kind = ['bird', 'beat', 'mic', 'foot'][P.src | 0] || 'bird';
    const snd = listen(c.app.inputs.audioFrame(kind, c.t), P.lo, Math.max(P.hi, P.lo + 500));
    stepSpots(s, P, snd, c.t);
    drawSpots(ctx, W, H, s, P);
    s.tex = c.eng.upload(s.tex, s.cv);
    c.run('main', c.out, {}, { uOv: s.tex });
  },
});
