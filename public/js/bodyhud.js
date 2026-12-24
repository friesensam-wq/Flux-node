// Body tracking HUD: person, face and joint boxes with labels, link lines, drifting rectangles, bars, code and a status line.
// With a body model it follows the real skeleton. Without one it lays the same graphics over the largest moving thing.
import { R, S, C, B, G } from './kit.js';
import { REGION_INPUTS, REGION_PARAMS, REGION_GLSL, drawMask, regionUniforms } from './regions.js';
import { lumaGrid, canvasFor, due, components, rgba } from './overlay.js';

const url = rel => new URL(rel, import.meta.url).href;
const REMOTE_MODEL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const hash = n => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const JOINTS = [
  ['R.SHOULDER', 12],
  ['L.SHOULDER', 11],
  ['R.ELBOW', 14],
  ['L.ELBOW', 13],
  ['R.HAND', 16],
  ['L.HAND', 15],
  ['R.HIP', 24],
  ['L.HIP', 23],
  ['R.KNEE', 26],
  ['L.KNEE', 25],
  ['R.FOOT', 28],
  ['L.FOOT', 27],
];
const CODE = [
  'for(i=0;i<n;i++)',
  'return d>eps;',
  'void scan(){...}',
  'while(true){step();}',
  'int main(){for(;;){',
  'if(!f)break;',
  'int x=(a+b)>>1;',
  'float d=len(p-q);',
];

const frag =
  REGION_GLSL +
  `
uniform sampler2D uOv;
void main(){ vec3 o=outsideCol(); o=mix(o,vec3(luma(o)),p_mono)*p_dim; float m=boxM(); vec3 c=mix(o,insideCol(),m); if(p_view>.5) c=vec3(m); vec4 ov=texture(uOv,vUv); c=mix(c,ov.rgb,ov.a); fragColor=vec4(c,1.); }`;

const REMOTE_OBJECTS =
  'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite';
let VISION = null;
export async function vision() {
  if (!VISION) {
    const v = await import('../vendor/mediapipe/vision_bundle.mjs');
    VISION = { v, files: await v.FilesetResolver.forVisionTasks(url('../vendor/mediapipe/wasm')) };
  }
  return VISION;
}
async function firstThatLoads(make, models) {
  let last;
  for (const m of models) {
    try {
      return await make(m);
    } catch (e) {
      last = e;
    }
  }
  throw last;
}
async function loadPose(s) {
  try {
    const { v, files } = await vision();
    s.pose = await firstThatLoads(
      m =>
        v.PoseLandmarker.createFromOptions(files, {
          baseOptions: { modelAssetPath: m, delegate: 'CPU' },
          runningMode: 'VIDEO',
          numPoses: 2,
        }),
      [url('../models/pose.task'), REMOTE_MODEL],
    );
  } catch (e) {
    s.poseErr = String((e && e.message) || e).slice(0, 80);
  }
}
async function loadObjects(s) {
  try {
    const { v, files } = await vision();
    s.obj = await firstThatLoads(
      m =>
        v.ObjectDetector.createFromOptions(files, {
          baseOptions: { modelAssetPath: m, delegate: 'CPU' },
          runningMode: 'VIDEO',
          scoreThreshold: 0.3,
          maxResults: 15,
        }),
      [url('../models/objects.tflite'), REMOTE_OBJECTS],
    );
  } catch (e) {
    s.objErr = String((e && e.message) || e).slice(0, 80);
  }
}

// Real motion tracking: boxes around whatever is moving. No names, because nothing here knows what it is looking at.
function motionDets(c, s, P) {
  const g = lumaGrid(c, 80);
  if (!g) return [];
  const { L, gw, gh } = g,
    N = L.length;
  if (!s.prev || s.prev.length !== N) {
    s.prev = L.slice();
    s.m = new Float32Array(N);
  }
  let mask = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const d = Math.abs(L[i] - s.prev[i]);
    s.m[i] = Math.max(s.m[i] * 0.75, d > 0.05 ? 1 : 0);
    s.prev[i] = L[i] * 0.5 + s.prev[i] * 0.5;
    mask[i] = s.m[i] > 0.5 ? 1 : 0;
  }
  for (let k = 0; k < 2; k++) {
    const d = new Uint8Array(mask);
    for (let y = 1; y < gh - 1; y++)
      for (let x = 1; x < gw - 1; x++) {
        const i = y * gw + x;
        if (mask[i - 1] || mask[i + 1] || mask[i - gw] || mask[i + gw]) d[i] = 1;
      }
    mask = d;
  }
  return components(mask, gw, gh, 12)
    .sort((a, b) => b.area - a.area)
    .slice(0, P.maxn | 0)
    .map(q => ({ label: 'MOTION', score: Math.min(0.99, q.n / (q.area * 1.1)), x: q.x, y: q.y, w: q.w, h: q.h }));
}

function objectDetect(c, s, P) {
  const W = 320,
    H = Math.max(64, Math.round(W / c.aspect));
  s.hold2 = s.hold2 || {};
  const buf = c.eng.readSmall(c.ins[0], W, H, s.hold2);
  if (!buf) return null;
  if (!s.ocv) s.ocv = document.createElement('canvas');
  if (s.ocv.width !== W || s.ocv.height !== H) {
    s.ocv.width = W;
    s.ocv.height = H;
    s.oimg = null;
  }
  const g = s.ocv.getContext('2d');
  const img = s.oimg || (s.oimg = g.createImageData(W, H));
  for (let y = 0; y < H; y++) {
    const sr = (H - 1 - y) * W * 4,
      dr = y * W * 4;
    for (let i = 0; i < W * 4; i++) img.data[dr + i] = buf[sr + i];
  }
  g.putImageData(img, 0, 0);
  s.ots = (s.ots || 0) + 33;
  const res = s.obj.detectForVideo(s.ocv, s.ots),
    out = [];
  for (const d of res?.detections || []) {
    const cat = d.categories?.[0],
      bb = d.boundingBox;
    if (!cat || !bb || cat.score < P.conf) continue;
    out.push({
      label: String(cat.categoryName || 'object').toUpperCase(),
      score: cat.score,
      x: bb.originX / W,
      y: bb.originY / H,
      w: bb.width / W,
      h: bb.height / H,
    });
  }
  return out;
}

// Keep a stable ID per thing across detections, and glide each box toward its newest position every frame.
function updateTracks(s, dets, now, asp) {
  const tracks = s.tracks || (s.tracks = []),
    used = new Set();
  for (const d of dets) {
    let best = null,
      bd = 0.22;
    const dcx = d.x + d.w / 2,
      dcy = d.y + d.h / 2;
    for (const t of tracks) {
      if (used.has(t) || t.label !== d.label) continue;
      const dist = Math.hypot((t.tx + t.tw / 2 - dcx) * asp, t.ty + t.th / 2 - dcy);
      if (dist < bd) {
        bd = dist;
        best = t;
      }
    }
    if (best) {
      used.add(best);
      best.tx = d.x;
      best.ty = d.y;
      best.tw = d.w;
      best.th = d.h;
      best.score += (d.score - best.score) * 0.5;
      best.seen = now;
      best.hits++;
    } else {
      const t = {
        id: ++s.tid,
        label: d.label,
        score: d.score,
        x: d.x,
        y: d.y,
        w: d.w,
        h: d.h,
        tx: d.x,
        ty: d.y,
        tw: d.w,
        th: d.h,
        seen: now,
        hits: 1,
      };
      tracks.push(t);
      used.add(t);
    }
  }
  s.tracks = tracks.filter(t => now - t.seen < 0.8);
}
function glide(s, dt, follow) {
  const k = 1 - Math.exp(-dt * follow);
  for (const t of s.tracks || []) {
    t.x += (t.tx - t.x) * k;
    t.y += (t.ty - t.y) * k;
    t.w += (t.tw - t.w) * k;
    t.h += (t.th - t.h) * k;
  }
}

function poseDetect(c, s) {
  const W = 256,
    H = Math.max(64, Math.round(W / c.aspect));
  s.hold = s.hold || {};
  const buf = c.eng.readSmall(c.ins[0], W, H, s.hold);
  if (!buf) return null;
  if (!s.pcv) {
    s.pcv = document.createElement('canvas');
  }
  if (s.pcv.width !== W || s.pcv.height !== H) {
    s.pcv.width = W;
    s.pcv.height = H;
    s.pimg = null;
  }
  const g = s.pcv.getContext('2d');
  const img = s.pimg || (s.pimg = g.createImageData(W, H));
  for (let y = 0; y < H; y++) {
    const sr = (H - 1 - y) * W * 4,
      dr = y * W * 4;
    for (let i = 0; i < W * 4; i++) img.data[dr + i] = buf[sr + i];
  }
  g.putImageData(img, 0, 0);
  s.pts = (s.pts || 0) + 1;
  const res = s.pose.detectForVideo(s.pcv, performance.now() + s.pts * 1e-3);
  const L = res?.landmarks?.[0];
  if (!L) return { lm: [], found: false, auto: false };
  const k = 1 - Math.min(0.9, s.smoothP ?? 0.4),
    prev = s.prevLm || [];
  const lm = L.map((p, i) => {
    const q = prev[i];
    return q ? { x: q.x + (p.x - q.x) * k, y: q.y + (p.y - q.y) * k, v: p.visibility ?? 0.9 } : { x: p.x, y: p.y, v: p.visibility ?? 0.9 };
  });
  s.prevLm = lm;
  return { lm, found: true, auto: false };
}

const bounds = (lm, idx, pad = 0) => {
  let x0 = 9,
    y0 = 9,
    x1 = -9,
    y1 = -9,
    n = 0;
  for (const i of idx) {
    const p = lm[i];
    if (!p) continue;
    n++;
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return n ? { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad } : null;
};

function draw(ctx, W, H, asp, P, det, t, s) {
  ctx.clearRect(0, 0, W, H);
  const fs = Math.max(8, Math.round(H * P.txt)),
    ink = a => rgba(P.color, a),
    lw = Math.max(1, (H / 900) * P.line),
    lm = det.lm,
    boxes = { joints: [], face: null, person: null, objects: [] };
  ctx.font = `${fs}px ui-monospace,Menlo,Consolas,monospace`;
  ctx.textBaseline = 'alphabetic';
  ctx.lineWidth = lw;
  ctx.strokeStyle = ink(0.85);
  ctx.fillStyle = ink(0.9);
  const px = (v, a) => v * (a ? W : H),
    seed = Math.floor(t * 2);
  const rect = (b, a = 0.85) => {
    ctx.strokeStyle = ink(a);
    ctx.strokeRect(b.x * W, b.y * H, b.w * W, b.h * H);
  };
  const corners = (b, f = 0.3, a = 0.9) => {
    const x = b.x * W,
      y = b.y * H,
      w = b.w * W,
      h = b.h * H,
      lx = w * f,
      ly = h * f;
    ctx.strokeStyle = ink(a);
    for (const [qx, qy, dx, dy] of [
      [x, y, 1, 1],
      [x + w, y, -1, 1],
      [x, y + h, 1, -1],
      [x + w, y + h, -1, -1],
    ]) {
      ctx.beginPath();
      ctx.moveTo(qx, qy + dy * ly);
      ctx.lineTo(qx, qy);
      ctx.lineTo(qx + dx * lx, qy);
      ctx.stroke();
    }
  };
  const cross = (x, y, r) => {
    ctx.beginPath();
    ctx.moveTo(x - r, y);
    ctx.lineTo(x + r, y);
    ctx.moveTo(x, y - r);
    ctx.lineTo(x, y + r);
    ctx.stroke();
  };
  const text = (s2, x, y, a = 0.9) => {
    ctx.fillStyle = ink(a);
    ctx.fillText(s2, x, y);
  };
  const link = (ax, ay, bx, by, a = 0.6) => {
    ctx.strokeStyle = ink(a);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
  };
  const num = k => (hash(k * 3.7 + seed * 0.1) * 900000 + 100000).toFixed(1);
  const score = k => (0.4 + hash(k * 9.1 + Math.floor(t)) * 0.59).toFixed(2);

  // drifting empty rectangles
  const dens = P.decor | 0;
  ctx.lineWidth = lw;
  for (let i = 0; i < dens; i++) {
    const k = i * 13.7 + Math.floor(t * 1.5) * 3.1,
      x = hash(k) * 0.94,
      y = hash(k + 1) * 0.94,
      w = 0.015 + hash(k + 2) * (i % 4 === 0 ? 0.1 : 0.045),
      h = w * asp * (0.4 + hash(k + 3) * 0.8);
    rect({ x, y, w, h }, 0.35 + hash(k + 4) * 0.4);
    if (i % 5 === 0) text(num(k).slice(0, 4), x * W, y * H - 3, 0.7);
  }
  // blue bars
  if (P.bars)
    for (let i = 0; i < 5; i++) {
      const k = i * 5.3 + Math.floor(t * 0.8) * 2.7,
        x = hash(k) * 0.95,
        y = i % 2 ? 0.02 + hash(k + 1) * 0.1 : 0.8 + hash(k + 1) * 0.15,
        bw = 0.012,
        bh = 0.035 + hash(k + 2) * 0.02;
      ctx.fillStyle = rgba(P.accent, 0.85);
      ctx.fillRect(x * W, y * H, bw * W, bh * H);
      text(hash(k + 5).toFixed(2), x * W, y * H - 3, 0.85);
    }

  // detected things, each with its own name in the top-left corner
  for (const t of s.tracks || []) {
    if (!(t.hits >= 2 || t.score > 0.6)) continue;
    if (P.only > 0.5 && t.label !== 'PERSON') continue;
    const b = { x: t.x, y: t.y, w: t.w, h: t.h };
    boxes.objects.push(b);
    const fade = Math.max(0.3, 1 - Math.max(0, t.age || 0) * 1.2);
    ctx.lineWidth = lw * 1.2;
    if (P.bstyle > 0.5) corners(b, 0.22, 0.95 * fade);
    else rect(b, 0.95 * fade);
    ctx.lineWidth = lw;
    const txt =
        (P.names | 0) === 1
          ? t.label
          : (P.names | 0) === 2
            ? `${t.label} #${String(t.id).padStart(2, '0')}`
            : `${t.label} ${t.score.toFixed(2)}`,
      tw = ctx.measureText(txt).width + 8,
      ty = Math.max(0, b.y * H - fs - 5);
    if (P.tag) {
      ctx.fillStyle = 'rgba(0,0,0,.62)';
      ctx.fillRect(b.x * W, ty, tw, fs + 5);
    }
    ctx.fillStyle = ink(1);
    ctx.fillRect(b.x * W, ty, 2, fs + 5);
    text(txt, b.x * W + 5, ty + fs + 1, 1);
  }
  const facePts = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  if (det.found) {
    const body = bounds(lm, [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28], 0.04),
      face = bounds(lm, [0, 2, 5, 7, 8], 0.035);
    if (P.person && body && !s.obj) {
      boxes.person = body;
      corners(body, 0.38);
      text('PERSON N' + num(1), body.x * W + 4, body.y * H - 6);
      link(body.x * W, body.y * H, (lm[12]?.x ?? body.x) * W, (lm[12]?.y ?? body.y) * H, 0.45);
    }
    if (P.face && face) {
      boxes.face = face;
      face.w = Math.max(face.w, 0.06);
      face.h = Math.max(face.h, face.w * asp);
      rect(face, 0.95);
      text('FACE ' + num(2), face.x * W, face.y * H - 6);
      ctx.strokeStyle = ink(0.9);
      for (const i of facePts) {
        const p = lm[i];
        if (p) cross(p.x * W, p.y * H, H * 0.007);
      }
    }
    if (P.joints)
      JOINTS.forEach(([name, idx], j) => {
        const p = lm[idx];
        if (!p) return;
        const sz = H * 0.032,
          x = p.x * W - sz / 2,
          y = p.y * H - sz / 2,
          b = { x: x / W, y: y / H, w: sz / W, h: sz / H };
        corners(b, 0.3);
        boxes.joints.push(b);
        text(
          name + ' ' + (hash(j + seed) < 0.25 ? String(1000 + Math.floor(hash(j * 3 + seed) * 8999)) : score(j)),
          x + sz + 5,
          y + sz * 0.8,
          0.9,
        );
      });
    if (P.big) {
      const hips = bounds(lm, [23, 24], 0),
        sh = bounds(lm, [11, 12], 0);
      if (hips && sh) {
        const tb = { x: Math.min(hips.x, sh.x) - 0.02, y: sh.y + sh.h * 0.5, w: Math.max(hips.w, sh.w) + 0.04, h: hips.y - sh.y - 0.02 };
        if (tb.h > 0.02) {
          rect(tb, 0.9);
          text(num(3) + ' ' + score(3), tb.x * W, tb.y * H - 5);
          link(tb.x * W, tb.y * H + tb.h * H, tb.x * W - 0.05 * W, tb.y * H + tb.h * H + 0.04 * H, 0.6);
          boxes.big = tb;
        }
      }
      for (const [i, k] of [
        [26, 4],
        [25, 5],
      ]) {
        const p = lm[i];
        if (!p) continue;
        const w = 0.09,
          h = w * asp * 0.9,
          b = { x: p.x - w / 2, y: p.y - h / 2, w, h };
        rect(b, 0.85);
        text(String(7000 + Math.floor(hash(k + seed) * 900)), b.x * W, b.y * H - 4, 0.85);
      }
    }
    if (P.code)
      for (const i of [16, 15]) {
        const p = lm[i];
        if (!p) continue;
        for (let k = 0; k < 3; k++)
          text(
            CODE[(Math.floor(t * 0.7) * 3 + k + i) % CODE.length],
            (p.x + 0.05) * W,
            (p.y + 0.02 + k * 0.018) * H,
            0.55 + hash(k + i + seed) * 0.4,
          );
      }
    // lines between boxes
    ctx.lineWidth = lw;
    const a = lm[12],
      b2 = lm[26],
      c2 = lm[25],
      d = lm[16];
    if (a && b2) link(a.x * W, a.y * H, b2.x * W, b2.y * H, 0.5);
    if (lm[23] && c2) link(lm[23].x * W, lm[23].y * H, (c2.x + 0.07) * W, c2.y * H, 0.5);
    if (d && lm[28]) link(d.x * W, d.y * H, lm[28].x * W, lm[28].y * H, 0.4);
  }
  if (P.status) text(s.statusText || '', H * 0.03, H - H * 0.025, 0.9);
  return boxes;
}

const BODY = {
  type: 'bodyhud',
  label: 'Object & body tracking',
  cat: 'detect',
  inputs: 3,
  inputNames: REGION_INPUTS,
  desc: 'Real-time object detection: boxes follow each thing and name it in the top-left corner (PERSON, CUP, CAR…). People also get a face box and joint boxes. This needs two small AI models, which load on a hosted https copy of the site; without them it falls back to boxes that follow motion but cannot name anything. Plug a picture into the middle port to edit what is inside the boxes.',
  frags: { main: frag },
  params: [
    S('detect', 'Finder', ['Real detection (needs models)', 'Motion only'], 0),
    R('conf', 'Min confidence', 0.2, 0.9, 0.4),
    S('only', 'Show', ['All objects', 'People only'], 0),
    R('rate', 'Detection rate', 4, 30, 14, 1, 'fps'),
    R('follow', 'Box follow speed', 2, 40, 16),
    R('smooth', 'Joint smoothing', 0, 0.9, 0.4),
    R('maxn', 'Max boxes (motion)', 1, 12, 6, 1),
    G('Show'),
    S('bstyle', 'Box style', ['Outline', 'Corner brackets'], 1),
    S('names', 'Label text', ['Name and score', 'Name only', 'Name and ID'], 0),
    B('tag', 'Label background', true),
    B('person', 'Person bracket (pose only)', false),
    B('face', 'Face box and points', true),
    B('joints', 'Joint boxes', true),
    B('big', 'Torso and knee boxes', false),
    B('status', 'Status line', true),
    G('Decoration (not tracking)'),
    R('decor', 'Drifting rectangles', 0, 40, 4, 1),
    B('bars', 'Blue bars', false),
    B('code', 'Code near hands', false),
    G('Look'),
    R('line', 'Line weight', 0.5, 4, 1, 0.1),
    R('txt', 'Text size', 0.008, 0.03, 0.0125, 0.0005),
    C('color', 'Line color', '#ffffff'),
    C('accent', 'Bar color', '#4aa8ff'),
    R('dim', 'Dim picture', 0.1, 1.2, 1),
    R('mono', 'Make grey', 0, 1, 0),
    S('boxset', 'Boxes used for “inside”', ['Detected objects', 'Joint boxes', 'Face', 'Everything'], 0),
    ...REGION_PARAMS,
  ],
  render(c) {
    const s = c.state,
      P = c.P,
      W = c.out.w,
      H = c.out.h;
    const ctx = canvasFor(c);
    s.smoothP = P.smooth;
    if (!s.tid) {
      s.tid = 0;
      s.turn = 0;
    }
    const dt = s.lastT === undefined ? 0 : Math.max(0, Math.min(0.1, c.t - s.lastT));
    s.lastT = c.t;
    const wantModels = P.detect < 0.5 && c.ins[0];
    if (wantModels && !s.loading && !s.tried) {
      s.tried = true;
      s.loading = true;
      Promise.all([loadObjects(s), loadPose(s)]).finally(() => {
        s.loading = false;
      });
    }
    const ready = !!(s.obj || s.pose);
    if (c.ins[0] && due(c, P.rate)) {
      let dets = null;
      try {
        if (wantModels && s.obj && (!s.pose || s.turn++ % 2 === 0)) dets = objectDetect(c, s, P);
        else if (wantModels && s.pose) s.det = poseDetect(c, s) || s.det;
      } catch (e) {
        s.obj = null;
        s.objErr = 'detect failed';
      }
      if (!dets && (!wantModels || !s.obj) && !s.loading) dets = motionDets(c, s, P);
      if (dets) updateTracks(s, dets, c.t, c.aspect);
    }
    if (!c.ins[0]) s.tracks = [];
    for (const t of s.tracks || []) t.age = c.t - t.seen;
    glide(s, dt || 0.016, P.follow);
    s.statusText = !c.ins[0]
      ? 'NO PICTURE'
      : !wantModels
        ? `MOTION ONLY  ${(s.tracks || []).length} TGT`
        : s.loading
          ? 'LOADING MODELS...'
          : !ready
            ? 'NO MODEL - MOTION ONLY  ' + (s.tracks || []).length + ' TGT'
            : `TRACKING ${(s.tracks || []).length} OBJ  OBJECTS ${s.obj ? 'ON' : 'OFF'}  POSE ${s.pose ? 'ON' : 'OFF'}`;
    if (!ready && wantModels && !s.loading) s.statusText = 'NO MODEL - MOTION ONLY  ' + (s.tracks || []).length + ' TGT';
    const det = s.pose && s.det ? s.det : { lm: [], found: false };
    const b = draw(ctx, W, H, c.aspect, P, det, c.t, s);
    s.tex = c.eng.upload(s.tex, s.cv);
    const set = P.boxset | 0,
      list =
        set === 0
          ? b.objects
          : set === 1
            ? b.joints
            : set === 2
              ? b.face
                ? [b.face]
                : []
              : [...b.objects, ...b.joints, ...(b.face ? [b.face] : []), ...(b.big ? [b.big] : [])];
    drawMask(c, list);
    c.run('main', c.out, regionUniforms(c), { uOv: s.tex, uMk: s.mk });
  },
};
export const BODY_NODES = [BODY];
