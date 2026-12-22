// Machine vision: finds things in the picture and tracks each one with a box that keeps its ID from frame to frame.
//
// Each update it reads a small copy of the picture, builds a "feature map" (what counts as a thing: motion, brightness,
// a colour, detail, or an automatic subject guess), turns that map into boxes (around each thing, split into many
// stacked boxes, or small boxes on points of interest), and matches the boxes to the tracks it already has, so IDs
// stay put and boxes glide instead of jumping. Between detections the tracks keep moving smoothly every frame.
//
// Drawing is split in two: lines, labels and readouts go on a 2D canvas; box fills (the coloured glitter silhouette,
// flash blocks, or another picture) are done on the GPU from a small fill map and the feature map.
import { R, S, C, B, G, hexRGB, rgba, hueShift } from './kit.js';
import { REGION_INPUTS, REGION_PARAMS, REGION_GLSL, drawMask, regionUniforms } from './regions.js';
import { lumaGrid } from './overlay.js';

const hash = n => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);

// ---------------------------------------------------------------- feature map
// Returns F (0..1 per grid cell): how much each cell looks like "a thing" for the chosen Find mode.
function featureMap(s, g, P) {
  const { L, gw, gh, buf } = g,
    N = L.length,
    F = s.F && s.F.length === N ? s.F : (s.F = new Float32Array(N)),
    mode = P.detect | 0;
  // motion is always tracked, because the automatic subject mode uses it too
  if (!s.prevL || s.prevL.length !== N) {
    s.prevL = L.slice();
    s.mot = new Float32Array(N);
  }
  const mot = s.mot;
  for (let i = 0; i < N; i++) {
    const d = Math.abs(L[i] - s.prevL[i]);
    mot[i] = Math.max(mot[i] * P.hold, clamp01((d - P.sens * 0.5) / (P.sens + 1e-3)));
    s.prevL[i] = L[i] * 0.6 + s.prevL[i] * 0.4;
  }
  const edges = () => {
    const E = new Float32Array(N);
    for (let y = 1; y < gh - 1; y++)
      for (let x = 1; x < gw - 1; x++) {
        const i = y * gw + x;
        const gx = L[i - gw + 1] + 2 * L[i + 1] + L[i + gw + 1] - L[i - gw - 1] - 2 * L[i - 1] - L[i + gw - 1];
        const gy = L[i + gw - 1] + 2 * L[i + gw] + L[i + gw + 1] - L[i - gw - 1] - 2 * L[i - gw] - L[i - gw + 1];
        E[i] = Math.hypot(gx, gy);
      }
    return E;
  };
  if (mode === 0) for (let i = 0; i < N; i++) F[i] = mot[i];
  else if (mode === 1) for (let i = 0; i < N; i++) F[i] = clamp01((L[i] - P.thr) / 0.12 + 0.5);
  else if (mode === 2) for (let i = 0; i < N; i++) F[i] = clamp01((1 - P.thr - L[i]) / 0.12 + 0.5);
  else if (mode === 3) {
    const t = hexRGB(P.target),
      tol = P.tol * 1.7;
    for (let y = 0; y < gh; y++)
      for (let x = 0; x < gw; x++) {
        const o = ((gh - 1 - y) * gw + x) * 4;
        const d = Math.hypot(buf[o] / 255 - t[0], buf[o + 1] / 255 - t[1], buf[o + 2] / 255 - t[2]);
        F[y * gw + x] = clamp01(1 - d / tol);
      }
  } else if (mode === 4) {
    const E = edges();
    for (let i = 0; i < N; i++) F[i] = clamp01(E[i] / (P.sens * 6 + 0.05));
  } else {
    // automatic subject: what stands out from its surroundings, plus detail and movement
    const E = edges(),
      r = Math.max(2, Math.round(gw / 10)),
      tmp = new Float32Array(N),
      blur = new Float32Array(N);
    for (let y = 0; y < gh; y++) {
      let acc = 0,
        n = 0;
      for (let x = -r; x < gw + r; x++) {
        if (x + r < gw) ((acc += L[y * gw + x + r]), n++);
        if (x - r - 1 >= 0) ((acc -= L[y * gw + x - r - 1]), n--);
        if (x >= 0 && x < gw) tmp[y * gw + x] = acc / n;
      }
    }
    for (let x = 0; x < gw; x++) {
      let acc = 0,
        n = 0;
      for (let y = -r; y < gh + r; y++) {
        if (y + r < gh) ((acc += tmp[(y + r) * gw + x]), n++);
        if (y - r - 1 >= 0) ((acc -= tmp[(y - r - 1) * gw + x]), n--);
        if (y >= 0 && y < gh) blur[y * gw + x] = acc / n;
      }
    }
    // the frame edge rarely holds the subject: fade the map out towards the border
    for (let y = 0; y < gh; y++)
      for (let x = 0; x < gw; x++) {
        const i = y * gw + x,
          ex = Math.min(x, gw - 1 - x) / (gw * 0.08),
          ey = Math.min(y, gh - 1 - y) / (gh * 0.06),
          border = Math.min(1, ex, ey);
        const v = Math.abs(L[i] - blur[i]) * 3.2 + E[i] * 0.55 + mot[i] * 0.9;
        F[i] = clamp01((v - P.sens) * 1.6) * border;
      }
  }
  // soften so boxes and silhouettes don't flicker cell by cell
  if (!s.Fs || s.Fs.length !== N) s.Fs = F.slice();
  const Fs = s.Fs,
    a = 1 - P.steady * 0.8;
  for (let i = 0; i < N; i++) Fs[i] += (F[i] - Fs[i]) * a;
  return Fs;
}

// ---------------------------------------------------------------- feature map -> boxes
function maskOf(F, cut, grow, gw, gh) {
  let m = new Uint8Array(F.length);
  for (let i = 0; i < F.length; i++) m[i] = F[i] > cut ? 1 : 0;
  for (let k = 0; k < grow; k++) {
    const d = new Uint8Array(m);
    for (let y = 1; y < gh - 1; y++)
      for (let x = 1; x < gw - 1; x++) {
        const i = y * gw + x;
        if (m[i - 1] || m[i + 1] || m[i - gw] || m[i + gw]) d[i] = 1;
      }
    m = d;
  }
  return m;
}
function blobs(m, gw, gh, minCells) {
  const seen = new Uint8Array(m.length),
    out = [],
    st = [];
  for (let i = 0; i < m.length; i++) {
    if (!m[i] || seen[i]) continue;
    let x0 = gw,
      y0 = gh,
      x1 = 0,
      y1 = 0,
      n = 0;
    st.push(i);
    seen[i] = 1;
    while (st.length) {
      const k = st.pop(),
        x = k % gw,
        y = (k / gw) | 0;
      n++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x > 0 && m[k - 1] && !seen[k - 1]) ((seen[k - 1] = 1), st.push(k - 1));
      if (x < gw - 1 && m[k + 1] && !seen[k + 1]) ((seen[k + 1] = 1), st.push(k + 1));
      if (y > 0 && m[k - gw] && !seen[k - gw]) ((seen[k - gw] = 1), st.push(k - gw));
      if (y < gh - 1 && m[k + gw] && !seen[k + gw]) ((seen[k + gw] = 1), st.push(k + gw));
    }
    const area = (x1 - x0 + 1) * (y1 - y0 + 1);
    if (n >= minCells)
      out.push({ x: x0 / gw, y: y0 / gh, w: (x1 - x0 + 1) / gw, h: (y1 - y0 + 1) / gh, score: Math.min(0.99, n / area + 0.25), big: n });
  }
  return out.sort((a, b) => b.big - a.big);
}
// Split the frame into square cells; keep cells the thing fills, split the ones it half fills. This gives the stacked,
// grid-aligned boxes of different sizes that hug a body. Some nearly empty cells become empty "decoy" boxes.
function splitBoxes(m, gw, gh, P) {
  const I = new Float64Array((gw + 1) * (gh + 1));
  for (let y = 0; y < gh; y++) {
    let row = 0;
    for (let x = 0; x < gw; x++) {
      row += m[y * gw + x];
      I[(y + 1) * (gw + 1) + x + 1] = I[y * (gw + 1) + x + 1] + row;
    }
  }
  const sum = (x, y, w, h) => {
    const x1 = Math.min(gw, x + w),
      y1 = Math.min(gh, y + h);
    return I[y1 * (gw + 1) + x1] - I[y * (gw + 1) + x1] - I[y1 * (gw + 1) + x] + I[y * (gw + 1) + x];
  };
  const out = [],
    minS = Math.max(2, Math.round(P.min)),
    S0 = Math.max(minS * 2, Math.round(Math.min(gw, gh) / 3));
  const visit = (x, y, sz) => {
    const w = Math.min(sz, gw - x),
      h = Math.min(sz, gh - y);
    if (w < 1 || h < 1) return;
    const cov = sum(x, y, w, h) / (w * h),
      key = x * 7919 + y * 104729 + sz * 31;
    if (cov < 0.05) {
      if (cov > 0.004 && sz <= S0 / 2 && hash(key) < P.decoy)
        out.push({ x: x / gw, y: y / gh, w: w / gw, h: h / gh, score: cov, decoy: true });
      return;
    }
    if (cov > 0.6 || sz / 2 < minS) {
      if (cov > 0.3) out.push({ x: x / gw, y: y / gh, w: w / gw, h: h / gh, score: Math.min(0.99, 0.5 + cov * 0.5) });
      else if (hash(key) < P.decoy) out.push({ x: x / gw, y: y / gh, w: w / gw, h: h / gh, score: cov, decoy: true });
      return;
    }
    const hs = Math.ceil(sz / 2);
    visit(x, y, hs);
    visit(x + hs, y, hs);
    visit(x, y + hs, hs);
    visit(x + hs, y + hs, hs);
  };
  for (let y = 0; y < gh; y += S0) for (let x = 0; x < gw; x += S0) visit(x, y, S0);
  return out.sort((a, b) => !!a.decoy - !!b.decoy || b.w * b.h - a.w * a.h);
}
// Small boxes on the strongest points (lightning, lights, eyes, edges), each sized to the spot around it.
function spotBoxes(F, gw, gh, P) {
  const cand = [],
    r = 2;
  for (let y = r; y < gh - r; y++)
    for (let x = r; x < gw - r; x++) {
      const v = F[y * gw + x];
      if (v < 0.3) continue;
      let peak = true;
      for (let dy = -r; dy <= r && peak; dy++)
        for (let dx = -r; dx <= r; dx++)
          if (F[(y + dy) * gw + x + dx] > v) {
            peak = false;
            break;
          }
      if (peak) cand.push({ x, y, v });
    }
  cand.sort((a, b) => b.v - a.v);
  const out = [],
    sep = Math.max(3, P.min * 1.5, gw * 0.05),
    cap = Math.max(P.min, gw * P.spot);
  for (const c of cand) {
    if (out.length >= P.maxn) break;
    if (out.some(o => Math.hypot(o.px - c.x, o.py - c.y) < sep)) continue;
    let x0 = c.x,
      x1 = c.x,
      y0 = c.y,
      y1 = c.y;
    const lim = c.v * 0.5,
      far = Math.round(gw / 6);
    while (x0 > 0 && c.x - x0 < far && F[c.y * gw + x0 - 1] > lim) x0--;
    while (x1 < gw - 1 && x1 - c.x < far && F[c.y * gw + x1 + 1] > lim) x1++;
    while (y0 > 0 && c.y - y0 < far && F[(y0 - 1) * gw + c.x] > lim) y0--;
    while (y1 < gh - 1 && y1 - c.y < far && F[(y1 + 1) * gw + c.x] > lim) y1++;
    const w = Math.min(cap, Math.max(P.min, x1 - x0 + 2)),
      h = Math.min(cap * 1.3, Math.max(P.min, y1 - y0 + 2));
    out.push({ px: c.x, py: c.y, x: (c.x - w / 2) / gw, y: (c.y - h / 2) / gh, w: w / gw, h: h / gh, score: Math.min(0.99, c.v) });
  }
  return out;
}

// ---------------------------------------------------------------- tracking
const iou = (a, b) => {
  const x0 = Math.max(a.x, b.x),
    y0 = Math.max(a.y, b.y),
    x1 = Math.min(a.x + a.w, b.x + b.w),
    y1 = Math.min(a.y + a.h, b.y + b.h);
  const i = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  return i / (a.w * a.h + b.w * b.h - i + 1e-9);
};
function track(s, dets, t, asp, P) {
  const tracks = s.tracks,
    pairs = [];
  for (let i = 0; i < tracks.length; i++)
    for (let j = 0; j < dets.length; j++) {
      const a = tracks[i],
        b = dets[j];
      const pred = { x: a.tx + a.vx * 0.05, y: a.ty + a.vy * 0.05, w: a.tw, h: a.th };
      const d = Math.hypot((pred.x + pred.w / 2 - b.x - b.w / 2) * asp, pred.y + pred.h / 2 - b.y - b.h / 2),
        reach = Math.max(a.tw * asp, a.th, b.w * asp, b.h) * 0.9 + 0.02;
      const sc = iou(pred, b) + Math.max(0, 1 - d / reach) * 0.6;
      if (sc > 0.15 && !!a.decoy === !!b.decoy) pairs.push([sc, i, j]);
    }
  pairs.sort((p, q) => q[0] - p[0]);
  const ti = new Set(),
    dj = new Set();
  for (const [, i, j] of pairs) {
    if (ti.has(i) || dj.has(j)) continue;
    ti.add(i);
    dj.add(j);
    const a = tracks[i],
      b = dets[j],
      dt = Math.max(0.02, t - a.seen);
    a.vx = a.vx * 0.5 + ((b.x - a.tx) / dt) * 0.5;
    a.vy = a.vy * 0.5 + ((b.y - a.ty) / dt) * 0.5;
    Object.assign(a, { tx: b.x, ty: b.y, tw: b.w, th: b.h, score: a.score * 0.6 + b.score * 0.4, seen: t, miss: 0, hits: a.hits + 1 });
  }
  dets.forEach((b, j) => {
    if (dj.has(j)) return;
    const id = ++s.idc;
    tracks.push({
      id,
      x: b.x,
      y: b.y,
      w: b.w,
      h: b.h,
      tx: b.x,
      ty: b.y,
      tw: b.w,
      th: b.h,
      vx: 0,
      vy: 0,
      score: b.score,
      born: t,
      seen: t,
      miss: 0,
      hits: 1,
      decoy: !!b.decoy,
      fade: 0,
    });
  });
  for (let i = 0; i < tracks.length; i++) if (!ti.has(i) && tracks[i].seen < t) tracks[i].miss++;
  s.tracks = tracks.filter(a => t - a.seen < P.keep + 0.05).slice(0, 160);
}
// every frame: glide each box towards its latest detection, and coast lost ones along their last movement
function glide(s, dt, P) {
  const k = 1 - Math.pow(P.smooth, dt * 30);
  for (const a of s.tracks) {
    if (a.miss) {
      a.tx += a.vx * dt * 0.5;
      a.ty += a.vy * dt * 0.5;
      a.vx *= 0.92;
      a.vy *= 0.92;
    }
    a.x += (a.tx - a.x) * k;
    a.y += (a.ty - a.y) * k;
    a.w += (a.tw - a.w) * k;
    a.h += (a.th - a.h) * k;
    a.fade += ((a.miss ? 0 : 1) - a.fade) * Math.min(1, dt * (a.miss ? 3 : 8));
  }
}

// ---------------------------------------------------------------- labels
const CLASSES = ['PERSON', 'FACE', 'HAND', 'OBJ', 'SIGNAL', 'ENTITY', 'L.SHOULDER', 'R.ELBOW', 'HIP', 'HEAD'];
function labelOf(a, kind, asp, W, H) {
  const h4 = (Math.floor(hash(a.id * 7.31) * 0xffff) | 0).toString(16).toUpperCase().padStart(4, '0');
  if (kind === 1) return '0x' + h4;
  if (kind === 2) return String(572900 + a.id * 3 + Math.floor(hash(a.id) * 3));
  if (kind === 3) {
    const tall = a.h > a.w * asp * 1.4,
      big = a.w * a.h > 0.04;
    const cls = big && tall ? 'PERSON' : big ? 'OBJ' : CLASSES[Math.floor(hash(a.id * 3.7) * CLASSES.length)];
    return `${cls} ${a.score.toFixed(2)}`;
  }
  if (kind === 4) return `${(a.x + a.w / 2).toFixed(3)}, ${(a.y + a.h / 2).toFixed(3)}`;
  if (kind === 5) return 'ID ' + String(a.id).padStart(3, '0');
  if (kind === 6) return (Math.hypot(a.vx * asp, a.vy) * 4).toFixed(2);
  if (kind === 7) return `${Math.round(a.w * W)}x${Math.round(a.h * H)}`;
  return '';
}

// ---------------------------------------------------------------- shader
const FRAG =
  REGION_GLSL +
  `
uniform sampler2D uOv; uniform sampler2D uFill; uniform sampler2D uFeat; uniform float uFillMode;
void main(){
  vec3 src=outsideCol(); float l=luma(src);
  vec3 base=mix(src,vec3(l),p_mono)*p_dim;
  float gr=hash21(floor(vUv*uRes/2.)+floor(uTime*24.))-.5; base+=gr*p_grain*.12;
  vec3 c=base; float m=boxM();
  vec4 f=texture(uFill,vUv);
  float n=hash21(floor(vUv*uRes/(1.+p_sparkle*2.))+floor(uTime*20.));
  if(uFillMode>.5&&uFillMode<1.5) c=mix(base,insideCol(),m);
  else if(uFillMode>1.5&&uFillMode<2.5){
    // the thing inside the box turns into glittering colour, the rest of the box goes dark in the same hue
    float sil=smoothstep(p_silcut-.12,p_silcut+.12,texture(uFeat,vUv).r);
    vec3 glit=f.rgb*(.25+1.5*n*n)*(.55+.9*l)+f.rgb*.15;
    vec3 inner=mix(base*.16+f.rgb*.07,glit,sil);
    c=mix(c,inner,f.a);
  } else if(uFillMode>2.5){
    vec3 blk=f.rgb*(.82+.18*n)+vec3(l)*.08; c=mix(c,blk,f.a);
  }
  if(p_view>.5) c=vec3(m);
  // overlay with a soft glow around lines and text
  vec4 ov=texture(uOv,vUv); vec3 glo=vec3(0.); float r=.0035*p_glow;
  for(int i=0;i<8;i++){ float a=float(i)*.785398; vec4 q=texture(uOv,vUv+vec2(cos(a)/uAspect,sin(a))*r); glo+=q.rgb*q.a; }
  c+=glo/8.*p_glow*.9; c=mix(c,ov.rgb,ov.a);
  fragColor=vec4(c,1.);
}`;

// ---------------------------------------------------------------- node
const VISION = {
  type: 'vision',
  label: 'Machine vision',
  cat: 'detect',
  costly: true,
  inputs: 3,
  inputNames: REGION_INPUTS,
  desc: 'Real tracking boxes: finds things by movement, brightness, colour, detail or an automatic subject guess, and follows each one with a box that keeps its ID. Boxes can hug a body as stacked boxes with glittering colour inside, sit on bright points linked by lines, or show IDs, scores and readouts. Plug another picture into the middle port to show it inside the boxes.',
  frags: { main: FRAG },
  params: [
    G('Find'),
    S('detect', 'Find', ['Movement', 'Bright areas', 'Dark areas', 'A colour', 'Edges and detail', 'The subject (automatic)'], 5),
    C('target', 'Colour to find', '#ff4a3d'),
    R('tol', 'Colour range', 0.05, 0.8, 0.3),
    R('sens', 'Sensitivity (lower finds more)', 0.01, 0.5, 0.12),
    R('thr', 'Brightness cut', 0.05, 0.95, 0.6),
    S('layout', 'Boxes', ['Around each thing', 'Many stacked boxes', 'Small boxes on bright points'], 1),
    R('min', 'Smallest box', 2, 24, 4, 1),
    R('maxn', 'Most boxes', 1, 120, 60, 1),
    // Off by default. These are boxes drawn on nothing, for the busy-HUD look, and at 0.25 a quarter
    // of what you saw sat on empty frame - which reads as the tracker finding things that are not
    // there. It stays available, it just no longer answers "is this tracking working?" with noise.
    R('decoy', 'Empty extra boxes (decoration)', 0, 1, 0),
    R('spot', 'Point box size', 0.02, 0.25, 0.07),
    R('grow', 'Join nearby parts', 0, 4, 1, 1),
    G('Tracking'),
    R('smooth', 'Glide (higher = smoother)', 0, 0.97, 0.72),
    R('steady', 'Steadiness', 0, 0.95, 0.5),
    R('hold', 'Movement memory', 0.3, 0.98, 0.8),
    R('keep', 'Keep lost boxes (s)', 0, 2, 0.4),
    R('rate', 'Checks per second', 4, 30, 15, 1, 'fps'),
    // How fine the picture is read before boxes are worked out. Every box edge lands on a cell
    // boundary, so at 120 across a box edge can only move in ~16px steps at 1080p - which is the
    // blocky jitter. Finer costs a bigger readback at the rate above (not every frame), so it is a
    // choice, not a default: "Normal" is exactly what this node has always done.
    S('detail', 'Detail', ['Coarse (fastest)', 'Normal', 'Fine', 'Very fine'], 1),
    G('Boxes'),
    S(
      'style',
      'Box style',
      ['Thin outline', 'Outline with label tab', 'Corner brackets', 'Dot marker', 'Crosshair and brackets', 'Circle'],
      1,
    ),
    R('line', 'Line weight', 0.5, 4, 1.1, 0.1),
    C('color', 'Line colour', '#ffffff'),
    R('alpha', 'Line opacity', 0.1, 1, 0.85),
    S(
      'label',
      'Labels',
      [
        'None',
        'Hex ID (0x3F2A)',
        'Long number (573056)',
        'Name and score',
        'Position',
        'ID number',
        'Speed (0.00 when still)',
        'Size in pixels',
      ],
      1,
    ),
    C('accent', 'Text colour', '#ffffff'),
    R('hue', 'Colour shift', 0, 1, 0),
    R('txt', 'Text size', 0.006, 0.03, 0.011, 0.001),
    S('links', 'Lines between boxes', ['None', 'Chain in order', 'Web to nearest', 'Long random lines'], 0),
    R('trail', 'Trail length', 0, 60, 0, 1),
    B('vel', 'Arrows showing where things are heading', false),
    G('Inside the boxes'),
    S('fill', 'Fill', ['Nothing', 'The middle-port picture', 'Glittering colour silhouette', 'Flashing solid blocks'], 2),
    R('share', 'How many boxes are filled', 0, 1, 0.45),
    C('c1', 'Fill colour A', '#1f5bff'),
    C('c2', 'Fill colour B', '#a33bff'),
    R('cycle', 'Colour change speed', 0, 2, 0.35),
    R('silcut', 'Silhouette cut', 0.05, 0.9, 0.35),
    R('sparkle', 'Glitter size', 0, 2, 0.3),
    G('Picture and extras'),
    R('mono', 'Make grey', 0, 1, 1),
    R('dim', 'Picture brightness', 0.1, 1.4, 0.6),
    R('grain', 'Film grain', 0, 1, 0.25),
    R('glow', 'Glow', 0, 2, 0.6),
    B('readouts', 'Number columns at the edges', false),
    B('status', 'Status line', false),
    B('grid', 'Faint grid', false),
    ...REGION_PARAMS,
  ],
  presets: [
    {
      n: 'Silhouette boxes',
      p: {
        detect: 5,
        layout: 1,
        style: 1,
        label: 1,
        fill: 2,
        share: 0.45,
        c1: '#1f5bff',
        c2: '#a33bff',
        mono: 1,
        dim: 0.6,
        links: 0,
        decoy: 0.25,
        color: '#ffffff',
        readouts: false,
        status: false,
        grid: false,
      },
    },
    {
      n: 'Storm tracker',
      p: {
        detect: 1,
        thr: 0.62,
        layout: 2,
        spot: 0.06,
        glow: 0.3,
        style: 0,
        label: 1,
        fill: 0,
        links: 1,
        color: '#9fd8ff',
        accent: '#cfe9ff',
        mono: 0,
        dim: 1,
        maxn: 16,
        min: 3,
        grain: 0,
        readouts: false,
        status: false,
        grid: false,
      },
    },
    {
      n: 'Data ghost',
      p: {
        detect: 5,
        layout: 2,
        spot: 0.1,
        style: 3,
        label: 2,
        fill: 3,
        share: 0.2,
        c1: '#1530ff',
        c2: '#2a4bff',
        cycle: 0.8,
        links: 3,
        mono: 1,
        dim: 0.85,
        maxn: 14,
        min: 4,
        readouts: true,
        grid: true,
        status: false,
        color: '#ffffff',
      },
    },
    {
      n: 'Body HUD',
      p: {
        detect: 5,
        layout: 0,
        style: 4,
        label: 3,
        fill: 0,
        links: 2,
        mono: 0,
        dim: 0.95,
        maxn: 10,
        min: 6,
        grow: 2,
        readouts: false,
        status: true,
        grid: false,
        color: '#ffffff',
        alpha: 0.75,
      },
    },
    {
      n: 'Motion tracker',
      p: {
        detect: 0,
        layout: 0,
        style: 2,
        label: 5,
        fill: 1,
        links: 1,
        trail: 24,
        mono: 0.6,
        dim: 0.9,
        maxn: 12,
        grow: 2,
        color: '#7dffc4',
        status: true,
      },
    },
  ],
  render(c) {
    const s = c.state,
      asp = c.aspect,
      t = c.t;
    // "Colour shift" turns the box, text and marker colours round the colour wheel (wire a Count into it to change colour on each burst)
    const P =
      c.P.hue > 0.001
        ? { ...c.P, color: hueShift(c.P.color, c.P.hue), accent: hueShift(c.P.accent, c.P.hue), c1: hueShift(c.P.c1, c.P.hue) }
        : c.P;
    if (!s.tracks) {
      s.tracks = [];
      s.idc = 0;
      s.trails = {};
      s.lastT = t;
    }
    const dt = Math.min(0.1, Math.max(0, t - s.lastT));
    s.lastT = t;
    // ---- detect at the chosen rate
    if (s.tD === undefined || t < s.tD || t - s.tD >= 1 / P.rate) {
      s.tD = t;
      const gwWant = [80, 120, 176, 240][P.detail | 0] || 120;
      const g = lumaGrid(c, gwWant);
      if (g) {
        const F = featureMap(s, g, P),
          { gw, gh } = g;
        // Smallest box and Join nearby parts are counted in cells, so at a finer Detail the same
        // numbers would mean much smaller boxes on screen and the frame would fill with specks.
        // Scale them with the grid, so Detail changes only how precisely an edge can land.
        const k = gw / 120,
          Pg = k === 1 ? P : { ...P, min: P.min * k, grow: Math.round(P.grow * k) };
        const m = maskOf(F, 0.5, Pg.grow | 0, gw, gh);
        const lay = P.layout | 0;
        let dets = lay === 0 ? blobs(m, gw, gh, Pg.min * Pg.min * 0.6) : lay === 1 ? splitBoxes(m, gw, gh, Pg) : spotBoxes(F, gw, gh, Pg);
        dets = dets.slice(0, P.maxn | 0);
        track(s, dets, t, asp, P);
        // feature map to the GPU (for the glitter silhouette): rows bottom-up, as GL expects
        const bytes = s.fb && s.fb.length === gw * gh * 4 ? s.fb : (s.fb = new Uint8Array(gw * gh * 4));
        for (let y = 0; y < gh; y++)
          for (let x = 0; x < gw; x++) {
            const v = Math.round(F[y * gw + x] * 255),
              o = ((gh - 1 - y) * gw + x) * 4;
            bytes[o] = bytes[o + 1] = bytes[o + 2] = v;
            bytes[o + 3] = 255;
          }
        s.featTex = c.eng.uploadBytes(s.featTex, gw, gh, bytes, c.eng.gl.LINEAR);
      }
    }
    glide(s, dt, P);
    const live = s.tracks.filter(a => a.hits >= 2 || t - a.born > 0.12);
    // trails
    if (P.trail > 0)
      for (const a of live) {
        const tr = s.trails[a.id] || (s.trails[a.id] = []);
        tr.push([a.x + a.w / 2, a.y + a.h / 2]);
        while (tr.length > P.trail) tr.shift();
      }
    for (const id in s.trails) if (!live.some(a => a.id == id)) delete s.trails[id];

    // ---- draw lines, labels and readouts
    // drawn at the frame's own size, so the lines and labels are as sharp as the frame at 1440p and 4K too
    const OH = c.out.h,
      OW = Math.round(OH * asp);
    if (!s.cv) s.cv = document.createElement('canvas');
    if (s.cv.width !== OW || s.cv.height !== OH) ((s.cv.width = OW), (s.cv.height = OH));
    const ctx = s.cv.getContext('2d');
    ctx.clearRect(0, 0, OW, OH);
    const lw = Math.max(1, (OH / 900) * P.line),
      fs = Math.max(8, Math.round(OH * P.txt)),
      col = a => rgba(P.color, a * P.alpha);
    ctx.font = `${fs}px ui-monospace,Menlo,Consolas,monospace`;
    ctx.textBaseline = 'top';
    ctx.lineWidth = lw;
    ctx.lineJoin = 'miter';
    if (P.grid) {
      ctx.strokeStyle = rgba(P.color, 0.07);
      ctx.beginPath();
      const step = OW / 12;
      for (let x = step; x < OW; x += step) (ctx.moveTo(x, 0), ctx.lineTo(x, OH));
      for (let y = step; y < OH; y += step) (ctx.moveTo(0, y), ctx.lineTo(OW, y));
      ctx.stroke();
    }
    const ctr = a => [(a.x + a.w / 2) * OW, (a.y + a.h / 2) * OH],
      real = live.filter(a => !a.decoy);
    // lines between boxes
    const links = P.links | 0;
    if (links && real.length > 1) {
      ctx.strokeStyle = col(0.6);
      ctx.lineWidth = Math.max(1, lw * 0.8);
      ctx.beginPath();
      if (links === 1) {
        const ord = [...real].sort((p, q) => p.id - q.id);
        for (let i = 1; i < ord.length; i++) {
          const [x0, y0] = ctr(ord[i - 1]),
            [x1, y1] = ctr(ord[i]);
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
        }
      } else if (links === 2) {
        for (const a of real) {
          const near = real
            .filter(q => q !== a)
            .sort((p, q) => Math.hypot(...ctr(p).map((v, i) => v - ctr(a)[i])) - Math.hypot(...ctr(q).map((v, i) => v - ctr(a)[i])));
          for (const b of near.slice(0, 2)) {
            ctx.moveTo(...ctr(a));
            ctx.lineTo(...ctr(b));
          }
        }
      } else {
        for (const a of real) {
          const b = real[Math.floor(hash(a.id * 1.93) * real.length)];
          if (b && b !== a) (ctx.moveTo(...ctr(a)), ctx.lineTo(...ctr(b)));
          if (hash(a.id * 4.1) < 0.35) {
            const e = hash(a.id * 9.7),
              ex = e < 0.5 ? (e < 0.25 ? 0 : OW) : hash(a.id * 2.2) * OW,
              ey = e >= 0.5 ? (e < 0.75 ? 0 : OH) : hash(a.id * 5.5) * OH;
            ctx.moveTo(...ctr(a));
            ctx.lineTo(ex, ey);
          }
        }
      }
      ctx.stroke();
      ctx.lineWidth = lw;
    }
    if (P.trail > 0) {
      ctx.strokeStyle = col(0.45);
      for (const id in s.trails) {
        const tr = s.trails[id];
        if (tr.length < 2) continue;
        ctx.beginPath();
        tr.forEach(([x, y], i) => (i ? ctx.lineTo(x * OW, y * OH) : ctx.moveTo(x * OW, y * OH)));
        ctx.stroke();
      }
    }
    const style = P.style | 0,
      lab = P.label | 0;
    for (const a of live) {
      const age = t - a.born,
        lock = age < 0.25 ? 1 - age / 0.25 : 0,
        grow = 1 + lock * 0.6;
      const al = a.fade * (lock > 0 ? (Math.floor(age * 40) % 2 ? 0.4 : 1) : 1) * (a.decoy ? 0.55 : 1);
      if (al < 0.02) continue;
      const w = a.w * OW * grow,
        h = a.h * OH * grow,
        [cx, cy] = ctr(a),
        x = cx - w / 2,
        y = cy - h / 2;
      ctx.strokeStyle = col(al);
      ctx.fillStyle = col(al);
      if (style === 0 || style === 1) ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h));
      if (style === 2 || style === 4) {
        const L = Math.min(w, h) * 0.24;
        ctx.beginPath();
        for (const [px, py, dx, dy] of [
          [x, y, 1, 1],
          [x + w, y, -1, 1],
          [x, y + h, 1, -1],
          [x + w, y + h, -1, -1],
        ]) {
          ctx.moveTo(px, py + dy * L);
          ctx.lineTo(px, py);
          ctx.lineTo(px + dx * L, py);
        }
        ctx.stroke();
      }
      if (style === 4) {
        const r = Math.min(w, h) * 0.08 + 3;
        ctx.beginPath();
        ctx.moveTo(cx - r, cy);
        ctx.lineTo(cx + r, cy);
        ctx.moveTo(cx, cy - r);
        ctx.lineTo(cx, cy + r);
        ctx.stroke();
      }
      if (style === 3 && !a.decoy) {
        const r = Math.max(3, Math.min(w, h) * 0.12);
        ctx.fillStyle = rgba(P.c1, al);
        ctx.beginPath();
        ctx.ellipse(cx, cy, r * 0.75, r, 0, 0, 7);
        ctx.fill();
      }
      if (style === 5) {
        ctx.beginPath();
        ctx.ellipse(cx, cy, w / 2, h / 2, 0, 0, 7);
        ctx.stroke();
      }
      if (P.vel && !a.decoy) {
        const dx = a.vx * OW * 0.25,
          dy = a.vy * OH * 0.25,
          len = Math.hypot(dx, dy);
        if (len > fs * 0.4) {
          const an = Math.atan2(dy, dx),
            hd = Math.min(fs, len * 0.5);
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + dx, cy + dy);
          for (const k of [-0.5, 0.5]) {
            ctx.moveTo(cx + dx, cy + dy);
            ctx.lineTo(cx + dx - Math.cos(an + k) * hd, cy + dy - Math.sin(an + k) * hd);
          }
          ctx.stroke();
        }
      }
      if (!lab || a.decoy) {
        if (style === 1 && a.decoy) {
          ctx.fillStyle = col(al * 0.9);
          ctx.fillRect(x + 1, y + 1, Math.min(w * 0.5, fs * 1.4), Math.max(2, fs * 0.35));
        }
        continue;
      }
      const txt = labelOf(a, lab, asp, c.W, c.H);
      ctx.fillStyle = rgba(P.accent, al);
      if (style === 1) {
        // small solid tab tucked into the top-left corner, dark text on it
        const tf = Math.max(7, Math.round(fs * 0.78));
        ctx.font = `${tf}px ui-monospace,Menlo,Consolas,monospace`;
        const tw = Math.min(w * 0.7, ctx.measureText(txt).width + 5),
          th = tf + 2;
        if (w > tf * 3 && h > th * 2) {
          ctx.fillStyle = col(al);
          ctx.fillRect(x + 1, y + 1, tw, th);
          ctx.save();
          ctx.beginPath();
          ctx.rect(x + 1, y + 1, tw, th);
          ctx.clip();
          ctx.fillStyle = 'rgba(8,10,16,.92)';
          ctx.fillText(txt, x + 3, y + 2);
          ctx.restore();
        }
        ctx.font = `${fs}px ui-monospace,Menlo,Consolas,monospace`;
      } else if (style === 3) ctx.fillText(txt, cx + Math.max(4, Math.min(w, h) * 0.15), cy - fs * 0.5);
      else ctx.fillText(txt, x + (style === 0 ? 0 : 2), Math.max(0, y - fs - 2));
    }
    if (P.readouts) {
      ctx.fillStyle = col(0.75);
      const rows = 6,
        tick = Math.floor(t * 6);
      for (let i = 0; i < rows; i++)
        ctx.fillText(String(Math.floor(hash(i * 13 + tick * 0.37) * 900000 + 100000)), fs, fs * 2 + i * fs * 1.25);
      ctx.strokeStyle = col(0.5);
      ctx.beginPath();
      for (let i = 0; i < 9; i++) {
        const yy = OH * (0.45 + i * 0.05);
        ctx.moveTo(OW - fs * 0.8, yy);
        ctx.lineTo(OW - fs * 0.3, yy);
      }
      ctx.stroke();
      for (let i = 0; i < 9; i++)
        ctx.fillText(String(Math.floor(hash(i * 7 + tick * 0.13) * 90000 + 10000)), OW - fs * 4.4, OH * (0.45 + i * 0.05) - fs * 0.5);
      const by = OH - fs * 2.2;
      for (let i = 0; i < 4; i++) ctx.fillText(String(572800 + Math.floor(hash(i + tick * 0.05) * 400)), fs + i * (OW / 4), by);
      // a small live waveform, like an audio scope
      ctx.beginPath();
      for (let i = 0; i <= 60; i++) {
        const xx = fs + (i / 60) * OW * 0.3,
          yy = by - fs * 1.6 + Math.sin(i * 0.9 + t * 7) * fs * 0.5 * hash(i + tick);
        i ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy);
      }
      ctx.stroke();
    }
    if (P.status) {
      const n = real.length,
        lost = s.tracks.some(a => a.miss);
      const st = n === 0 ? 'SCANNING' : lost ? 'RE-ACQUIRING' : 'TRACKING';
      ctx.fillStyle = col(0.85);
      ctx.fillText(
        `${st}  ${n} TOT  LK${String(Math.floor(70 + hash(Math.floor(t * 2)) * 29))}  J${18 + (n % 7)}  A${String(Math.floor(t * 10) % 99).padStart(2, '0')}`,
        fs,
        OH - fs * 1.8,
      );
    }
    s.tex = c.eng.upload(s.tex, s.cv);

    // ---- which boxes get filled, and with what colour
    const fillMode = P.fill | 0,
      filled = live.filter(a => {
        if (a.decoy) return false;
        if (fillMode === 3) return hash(a.id * 3.3 + Math.floor(t * (2 + P.cycle * 6) + hash(a.id) * 5)) < P.share * 0.6;
        return hash(a.id * 2.7) < P.share;
      });
    if (fillMode >= 2) {
      const FW = Math.min(1024, OW),
        FH = Math.max(64, Math.round(FW / asp));
      if (!s.fcv) s.fcv = document.createElement('canvas');
      if (s.fcv.width !== FW || s.fcv.height !== FH) ((s.fcv.width = FW), (s.fcv.height = FH));
      const g = s.fcv.getContext('2d');
      g.clearRect(0, 0, FW, FH);
      const A = hexRGB(P.c1),
        Bc = hexRGB(P.c2);
      for (const a of filled) {
        const k = 0.5 + 0.5 * Math.sin(t * P.cycle * 2.5 + hash(a.id) * 6.283),
          rgb = A.map((v, i) => Math.round((v + (Bc[i] - v) * k) * 255));
        g.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a.fade.toFixed(3)})`;
        g.fillRect(a.x * FW, a.y * FH, a.w * FW, a.h * FH);
      }
      s.fillTex = c.eng.upload(s.fillTex, s.fcv);
    }
    drawMask(
      c,
      (fillMode === 1 ? filled : []).map(a => ({ x: a.x, y: a.y, w: a.w, h: a.h })),
    );
    c.run(
      'main',
      c.out,
      { ...regionUniforms(c), uFillMode: fillMode },
      { uOv: s.tex, uMk: s.mk, uFill: s.fillTex || s.tex, uFeat: s.featTex || s.tex },
    );
  },
  dispose(st, e) {
    const gl = e.gl;
    for (const k of ['tex', 'mk', 'fillTex', 'featTex']) if (st[k]) gl.deleteTexture(st[k]);
  },
};

export const VISION_NODES = [VISION];
