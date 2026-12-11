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
      // how far in front of or behind the middle it sits, for when the cloud turns in 3D, and the pitch it was
      // sung at, for colouring it by note
      z: hash(n * 4.1) * 2 - 1,
      pitch: snd.pitch,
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

// Low notes warm, high notes cool: orange, magenta, violet, blue, mint. The stops sit close together in the middle,
// where most song falls, so neighbouring notes come out clearly different colours rather than shades of one pink.
const RAMP = [
  [0.2, [255, 122, 47]],
  [0.42, [255, 63, 180]],
  [0.58, [154, 107, 255]],
  [0.72, [90, 168, 255]],
  [0.86, [98, 255, 208]],
];
function noteColour(p) {
  let i = 1;
  while (i < RAMP.length - 1 && p > RAMP[i][0]) i++;
  const [p0, c0] = RAMP[i - 1],
    [p1, c1] = RAMP[i],
    k = clamp((p - p0) / (p1 - p0));
  return (
    '#' +
    c0
      .map((v, j) =>
        Math.round(v + (c1[j] - v) * k)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

// The spots as a cloud in 3D, seen by a camera that slowly circles it and tips up and down, so a spot near the
// front swings across the frame while one at the back barely moves, and the cloud is tall and thin one moment and
// spread wide the next. Each cluster's dots are spread through a ball rather than a flat disc, so a cluster turns
// with it. Pitch still sets height: turning changes where a note sits sideways, never how high.
function drawSpots3D(ctx, W, H, s, P, t) {
  const yaw = t * P.turn3d * 0.6 + Math.sin(t * 0.23) * 0.35,
    tilt = Math.sin(t * 0.17) * 0.22,
    cy0 = Math.cos(yaw),
    sy0 = Math.sin(yaw),
    ct = Math.cos(tilt),
    st = Math.sin(tilt),
    asp = W / H,
    cam = 1.7;
  // world units are fractions of the frame height, centred on the middle of the frame
  const view = (X, Y, Z) => {
    const x1 = X * cy0 + Z * sy0,
      z1 = -X * sy0 + Z * cy0,
      y2 = Y * ct - z1 * st,
      z2 = Y * st + z1 * ct,
      k = cam / Math.max(0.3, cam + z2);
    return [W / 2 + x1 * k * H, H / 2 + y2 * k * H, k];
  };
  // draw the far spots first so the near ones land on top of them
  const placed = s.spots
    .map(sp => ({ sp, X: (sp.x - 0.5) * asp, Y: sp.y - 0.5, Z: sp.z * 0.5 * P.depth3d }))
    .map(o => ({ ...o, v: view(o.X, o.Y, o.Z) }))
    .sort((a, b) => a.v[2] - b.v[2]);
  for (const { sp, X, Y, Z, v } of placed) {
    const k = clamp(1 - sp.age / sp.life),
      fade = Math.min(1, sp.age / 0.04 + 0.2) * k * k * (3 - 2 * k) ** 0.5,
      near = clamp(v[2], 0.6, 1.4),
      // further away is smaller and dimmer, which is most of what makes the turning read as depth
      lit = fade * clamp(0.35 + (0.65 * (near - 0.6)) / 0.5, 0.35, 1.2),
      R = sp.r * 0.16,
      hex = P.pcolor ? noteColour(sp.pitch ?? 0.5) : P.color,
      R0 = R * H * v[2];
    const g = ctx.createRadialGradient(v[0], v[1], 0, v[0], v[1], R0 * 1.6);
    g.addColorStop(0, rgba(hex, 0.55 * sp.amp * lit));
    g.addColorStop(1, rgba(hex, 0));
    ctx.fillStyle = g;
    ctx.fillRect(v[0] - R0 * 1.6, v[1] - R0 * 1.6, R0 * 3.2, R0 * 3.2);
    for (let i = 0; i < P.dots; i++) {
      // a point in a ball of radius R around the spot
      const a = hash(sp.seed * 13.1 + i * 3.7) * Math.PI * 2,
        u = hash(sp.seed * 2.3 + i * 7.1) * 2 - 1,
        d = Math.cbrt(hash(sp.seed * 7.3 + i * 5.9)) * R * 0.75,
        w = Math.sqrt(1 - u * u),
        q = view(X + Math.cos(a) * w * d, Y + u * d * 0.8, Z + Math.sin(a) * w * d),
        pr = Math.max(1.2, H * 0.006 * (0.6 + hash(sp.seed + i) * 1.2) * q[2]);
      ctx.fillStyle = rgba(hex, clamp(0.95 * sp.amp * lit));
      ctx.beginPath();
      ctx.arc(q[0], q[1], pr, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

export function drawSpots(ctx, W, H, s, P, t = 0) {
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'lighter';
  if (P.turn3d > 0) return drawSpots3D(ctx, W, H, s, P, t);
  for (const sp of s.spots) {
    const k = clamp(1 - sp.age / sp.life),
      fade = Math.min(1, sp.age / 0.04 + 0.2) * k * k * (3 - 2 * k) ** 0.5,
      R0 = sp.r * 0.16 * H,
      cx = sp.x * W,
      cy = sp.y * H;
    // soft glow under the cluster
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R0 * 1.6);
    const hex = P.pcolor ? noteColour(sp.pitch ?? 0.5) : P.color;
    g.addColorStop(0, rgba(hex, 0.55 * sp.amp * fade));
    g.addColorStop(1, rgba(hex, 0));
    ctx.fillStyle = g;
    ctx.fillRect(cx - R0 * 1.6, cy - R0 * 1.6, R0 * 3.2, R0 * 3.2);
    // the bright dots the web nodes lock onto
    for (let i = 0; i < P.dots; i++) {
      const a = hash(sp.seed * 13.1 + i * 3.7) * Math.PI * 2,
        d = Math.sqrt(hash(sp.seed * 7.3 + i * 5.9)) * R0 * 0.75,
        px = cx + Math.cos(a) * d,
        py = cy + Math.sin(a) * d * 0.8,
        pr = Math.max(1.5, H * 0.006 * (0.6 + hash(sp.seed + i) * 1.2));
      ctx.fillStyle = rgba(hex, clamp(0.95 * sp.amp * fade));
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
  desc: 'Bright spots that appear wherever there is sound, then fade. Pitch sets how high a spot sits, loudness sets its size. Plug it into Plexus lines, Linked 3D boxes or Wire lattice 3D and they jump to each new spot, like the bird-song clip. Turn in 3D makes the spots a cloud that slowly circles, and Colour follows pitch tints each spot by its note.',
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
    R('turn3d', 'Turn in 3D', 0, 1, 0),
    R('depth3d', '3D depth', 0, 1, 0.6),
    B('pcolor', 'Colour follows pitch', false),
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
    drawSpots(ctx, W, H, s, P, c.t);
    s.tex = c.eng.upload(s.tex, s.cv);
    c.run('main', c.out, {}, { uOv: s.tex });
  },
});
