// Cloners and effectors, the motion-graphics way. A Cloner lays copies of an object out - in a grid, a ring, a
// line, round a spiral, over a ball, scattered through a box, or over another shape - and effectors after it
// change the clones a field reaches: a ball rolling through a grid of cubes lifts, turns, colours and lights up
// the ones it touches, a wipe sweeps a wave across them, the sound raises a city of bars.
//
// Clones travel as an ordinary 3D kit item with copies (geo/core.js), with iglow, cid and iv besides. Effectors
// work in the scene's own space: they bake each set's own placement into its clones and hand them on placed
// directly, so a Transform 3D between a Cloner and an effector moves the clones before the field looks at them.
//
// Each node keeps two sets of arrays and fills the one it did not hand on last time. The renderer uploads copies
// again only when it is handed a different array, so a set that changes is a different array every frame, and
// one that has not changed is handed on as it was and costs nothing to draw again.
import { R, S, C, B, G, W } from '../kit.js';
import { freeSceneTargets } from '../r3d.js';
import {
  I4,
  mul,
  compose,
  apply,
  applyDir,
  newId,
  hexRGB,
  box,
  sphere,
  grid,
  tubeAlong,
  emptyScene,
  sceneOf,
  sceneBounds,
} from '../geo/core.js';
import { drawScene, defaultCam } from '../geo/render.js';
import { noise3, pointsOf, alignTo, norm, itemsKey } from './build-3d-tools.js';
import { popStatus, bumpPopStatus } from '../pops/core.js';

export const CLONE3D_NODES = [];
// more clones than this would be too slow to move on a phone
const MAX = 40000;
const D2R = Math.PI / 180;
const TAU = Math.PI * 2;
function dispose(st, e) {
  freeSceneTargets(e, st);
  if (st.pic) e.freeHold(st.pic);
  st.pic = null;
}
const add = d => CLONE3D_NODES.push({ cat: 'geo', depth: true, optionalInput: true, dispose, ...d });

const hash = n => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const clampS = v => (v < -1 ? -1 : v > 1 ? 1 : v);
const smooth = x => x * x * (3 - 2 * x);
// the same run of random numbers every time for the same seed
function rng(seed) {
  let a = Math.imul((seed | 0) + 1, 2654435761) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// a short note on the node's card (the same badge the particle nodes use), said once when it changes
function note(c, key) {
  const was = popStatus.get(c.node);
  if ((was?.note || '') === (key || '') && !was?.demo) return;
  popStatus.set(c.node, { demo: false, note: key || '' });
  bumpPopStatus();
}
function show(c, scene, extra) {
  c.out.geo = scene;
  drawScene(c, extra && extra.length ? { ...scene, items: [...scene.items, ...extra] } : scene, { quick: true });
}

// ---------------------------------------------------------------- matrix work, in place (column-major)
// out[o..o+16] = a[ao..] * b[bo..]; out must not be a or b
function mulInto(out, o, a, ao, b, bo) {
  for (let col = 0; col < 4; col++) {
    const q = bo + col * 4,
      b0 = b[q],
      b1 = b[q + 1],
      b2 = b[q + 2],
      b3 = b[q + 3],
      w = o + col * 4;
    out[w] = a[ao] * b0 + a[ao + 4] * b1 + a[ao + 8] * b2 + a[ao + 12] * b3;
    out[w + 1] = a[ao + 1] * b0 + a[ao + 5] * b1 + a[ao + 9] * b2 + a[ao + 13] * b3;
    out[w + 2] = a[ao + 2] * b0 + a[ao + 6] * b1 + a[ao + 10] * b2 + a[ao + 14] * b3;
    out[w + 3] = a[ao + 3] * b0 + a[ao + 7] * b1 + a[ao + 11] * b2 + a[ao + 15] * b3;
  }
}
// the turn compose() makes (round Y, then X, then Z; radians), as a 4x4 with no move or size
function turnInto(m, x, y, z) {
  const cx = Math.cos(x),
    sx = Math.sin(x),
    cy = Math.cos(y),
    sy = Math.sin(y),
    cz = Math.cos(z),
    sz = Math.sin(z);
  m[0] = cy * cz + sy * sx * sz;
  m[1] = cx * sz;
  m[2] = -sy * cz + cy * sx * sz;
  m[3] = 0;
  m[4] = -cy * sz + sy * sx * cz;
  m[5] = cx * cz;
  m[6] = sy * sz + cy * sx * cz;
  m[7] = 0;
  m[8] = sy * cx;
  m[9] = -sx;
  m[10] = cy * cx;
  m[11] = 0;
  m[12] = m[13] = m[14] = 0;
  m[15] = 1;
}
// turn a clone round its own middle, in its own frame: A = A * m
function turnLocal(A, o, m) {
  for (let r = 0; r < 3; r++) {
    const a0 = A[o + r],
      a1 = A[o + 4 + r],
      a2 = A[o + 8 + r];
    A[o + r] = a0 * m[0] + a1 * m[1] + a2 * m[2];
    A[o + 4 + r] = a0 * m[4] + a1 * m[5] + a2 * m[6];
    A[o + 8 + r] = a0 * m[8] + a1 * m[9] + a2 * m[10];
  }
}
function scale3(A, o, s) {
  for (let i = 0; i < 11; i++) if (i !== 3 && i !== 7) A[o + i] *= s;
}
// stretch a clone along its own height by f, keeping its bottom (y = ly in the object's own frame) where it was,
// so bars grow up out of the floor instead of out of their middles
function stretchTall(A, o, ly, f) {
  const d = ly * (1 - f);
  A[o + 12] += A[o + 4] * d;
  A[o + 13] += A[o + 5] * d;
  A[o + 14] += A[o + 6] * d;
  A[o + 4] *= f;
  A[o + 5] *= f;
  A[o + 6] *= f;
}
const isIdentity = m => {
  for (let i = 0; i < 16; i++) if (Math.abs(m[i] - (i % 5 === 0 ? 1 : 0)) > 1e-9) return false;
  return true;
};
// quaternions (x, y, z, w) for blending turns
function quatOf(A, o, sx, sy, sz, q) {
  const m00 = A[o] / sx,
    m10 = A[o + 1] / sx,
    m20 = A[o + 2] / sx,
    m01 = A[o + 4] / sy,
    m11 = A[o + 5] / sy,
    m21 = A[o + 6] / sy,
    m02 = A[o + 8] / sz,
    m12 = A[o + 9] / sz,
    m22 = A[o + 10] / sz;
  const tr = m00 + m11 + m22;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    q[3] = 0.25 * s;
    q[0] = (m21 - m12) / s;
    q[1] = (m02 - m20) / s;
    q[2] = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q[3] = (m21 - m12) / s;
    q[0] = 0.25 * s;
    q[1] = (m01 + m10) / s;
    q[2] = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q[3] = (m02 - m20) / s;
    q[0] = (m01 + m10) / s;
    q[1] = 0.25 * s;
    q[2] = (m12 + m21) / s;
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q[3] = (m10 - m01) / s;
    q[0] = (m02 + m20) / s;
    q[1] = (m12 + m21) / s;
    q[2] = 0.25 * s;
  }
}
// q = q blended towards p by f, the short way round, kept a unit
function nlerp(q, qo, p, po, f) {
  const d = q[qo] * p[po] + q[qo + 1] * p[po + 1] + q[qo + 2] * p[po + 2] + q[qo + 3] * p[po + 3],
    s = d < 0 ? -f : f;
  let l = 0;
  for (let i = 0; i < 4; i++) {
    q[qo + i] = q[qo + i] * (1 - f) + p[po + i] * s;
    l += q[qo + i] * q[qo + i];
  }
  l = Math.sqrt(l) || 1;
  for (let i = 0; i < 4; i++) q[qo + i] /= l;
}
// write a turn (from a quaternion) and a size along each of the clone's own axes into a placement
function setTurn(A, o, q, qo, sx, sy, sz) {
  const x = q[qo],
    y = q[qo + 1],
    z = q[qo + 2],
    w = q[qo + 3];
  A[o] = (1 - 2 * (y * y + z * z)) * sx;
  A[o + 1] = 2 * (x * y + z * w) * sx;
  A[o + 2] = 2 * (x * z - y * w) * sx;
  A[o + 4] = 2 * (x * y - z * w) * sy;
  A[o + 5] = (1 - 2 * (x * x + z * z)) * sy;
  A[o + 6] = 2 * (y * z + x * w) * sy;
  A[o + 8] = 2 * (x * z + y * w) * sz;
  A[o + 9] = 2 * (y * z - x * w) * sz;
  A[o + 10] = (1 - 2 * (x * x + y * y)) * sz;
}
const TMP = new Float32Array(16),
  TMP2 = new Float32Array(16),
  QA = new Float32Array(4),
  QB = new Float32Array(4),
  RV = new Float32Array(10),
  RGB = [0, 0, 0];

// two sets of arrays for each set of clones, used in turn (see the top of the file)
function nextArrays(st, i, n) {
  const all = (st.pp ||= []);
  let p = all[i];
  if (!p || p.n !== n)
    p = all[i] = {
      n,
      k: 0,
      sets: [0, 1].map(() => ({
        inst: new Float32Array(n * 16),
        icol: new Float32Array(n * 3),
        iglow: new Float32Array(n),
        cid: new Float32Array(n),
      })),
    };
  p.k ^= 1;
  return p.sets[p.k];
}

// ---------------------------------------------------------------- reading a picture
// A small copy of the picture, read back without making the graphics chip wait (it arrives a frame or two
// behind). Wide and tall pictures keep their shape.
function readPicture(c, rt) {
  const st = c.state,
    a = rt.w / rt.h,
    w = a >= 1 ? 160 : Math.max(8, Math.round(160 * a)),
    h = a >= 1 ? Math.max(8, Math.round(160 / a)) : 160;
  st.pic ||= {};
  return { buf: c.eng.readSmallLater(rt, w, h, st.pic, c.t), w, h, aspect: a };
}
// the picture's colour at u, v (0..1 across, 0..1 up), smoothly between its pixels, into RGB
function samplePic(px, u, v) {
  const x = clamp01(u) * (px.w - 1),
    y = clamp01(v) * (px.h - 1),
    x0 = Math.floor(x),
    y0 = Math.floor(y),
    x1 = Math.min(px.w - 1, x0 + 1),
    y1 = Math.min(px.h - 1, y0 + 1),
    fx = x - x0,
    fy = y - y0,
    b = px.buf,
    i00 = (y0 * px.w + x0) * 4,
    i10 = (y0 * px.w + x1) * 4,
    i01 = (y1 * px.w + x0) * 4,
    i11 = (y1 * px.w + x1) * 4;
  for (let q = 0; q < 3; q++)
    RGB[q] = ((b[i00 + q] + (b[i10 + q] - b[i00 + q]) * fx) * (1 - fy) + (b[i01 + q] + (b[i11 + q] - b[i01 + q]) * fx) * fy) / 255;
  return RGB;
}
// Where a point stands on the picture, laid over the clones from the side they spread out most on: facing you
// when they stand up as a wall, from above when they lie as a floor. The picture keeps its shape and is
// cropped to fit, the way a photo fills a frame.
function picUV(pl, px, x, y, z) {
  let u = pl.ext[0] > 1e-6 ? (x - pl.lo[0]) / pl.ext[0] : 0.5;
  let v = pl.front
    ? pl.ext[1] > 1e-6
      ? (y - pl.lo[1]) / pl.ext[1]
      : 0.5
    : pl.ext[2] > 1e-6
      ? (pl.lo[2] + pl.ext[2] - z) / pl.ext[2]
      : 0.5;
  const la = Math.max(pl.ext[0], 1e-6) / Math.max(pl.front ? pl.ext[1] : pl.ext[2], 1e-6);
  if (pl.ext[0] > 1e-6 && (pl.front ? pl.ext[1] : pl.ext[2]) > 1e-6) {
    if (px.aspect > la) u = 0.5 + (u - 0.5) * (la / px.aspect);
    else v = 0.5 + (v - 0.5) * (px.aspect / la);
  }
  return [u, v];
}
const planeOf = (lo, hi) => {
  const ext = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
  return { lo, hi, ext, front: ext[1] >= ext[2] * 0.999, mid: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2] };
};

// ---------------------------------------------------------------- the Cloner
const STANDIN_MAT = { kind: 0, col: [0.86, 0.88, 0.92], rough: 0.32, metal: 0, emit: 0 };
const CUBE = { mesh: box(1, 1, 1, 1), xf: I4(), mat: STANDIN_MAT };
const BALL = { ...emptyScene(), items: [{ mesh: sphere(2, 28), xf: I4(), mat: STANDIN_MAT }] };

const LAYOUTS = [
  'In a grid',
  'In a ring',
  'In a line, each moved on from the last',
  'Round a spiral',
  'Over a ball',
  'Scattered through a box or a ball',
  'Over the surface of the shape in port 2',
  'On the points of the shape in port 2',
];
// the settings each layout is made from, so it is made again only when one of them changes
const LAYOUT_KEYS = [
  ['nx', 'ny', 'nz', 'gap', 'hex'],
  ['rn', 'rings', 'rr', 'rgap', 'rplane', 'face'],
  ['ln', 'tx', 'ty', 'tz', 'ry', 'rz', 'grow'],
  ['sn', 'sr', 'turns', 'sh', 'shrink', 'face'],
  ['bn', 'br', 'face'],
  ['xn', 'xshape', 'xw', 'xh', 'xd', 'seed'],
  ['fn', 'face', 'seed'],
  ['every', 'face'],
];
const at = (p, rot) => {
  const m = rot ? Float32Array.from(rot) : I4();
  m[12] = p[0];
  m[13] = p[1];
  m[14] = p[2];
  m[15] = 1;
  return m;
};
// facing out from an upright axis: a turn round Y that points the front (z) along (dx, 0, dz)
const faceRound = (dx, dz) => compose([0, 0, 0], [0, Math.atan2(dx, dz) / D2R, 0], [1, 1, 1]);

// Every clone's place (a full placement: where it stands and which way it faces) for a layout.
function makeLayout(P, L, shape) {
  const places = [],
    face = !!P.face;
  let capped = false;
  const push = m => (places.length < MAX ? places.push(m) : (capped = true));
  if (L === 0) {
    const nx = Math.round(P.nx),
      ny = Math.round(P.ny),
      nz = Math.round(P.nz),
      gap = P.gap,
      hex = !!P.hex,
      // a honeycomb shifts every other row half a gap and packs the rows closer: the rows run along the
      // depth when there is more than one row deep, otherwise up the height
      rowsDeep = nz > 1,
      dy = hex && !rowsDeep ? gap * 0.866 : gap,
      dz = hex && rowsDeep ? gap * 0.866 : gap;
    for (let j = 0; j < ny; j++)
      for (let q = 0; q < nz; q++)
        for (let i = 0; i < nx; i++) {
          const row = rowsDeep ? q : j,
            sh = hex ? (row % 2 ? gap / 4 : -gap / 4) : 0;
          push(at([(i - (nx - 1) / 2) * gap + sh, (j - (ny - 1) / 2) * dy, (q - (nz - 1) / 2) * dz], null));
        }
  } else if (L === 1) {
    const flat = (P.rplane | 0) === 0;
    for (let r = 0; r < Math.round(P.rings); r++) {
      const rad = P.rr + r * P.rgap,
        cnt = Math.max(1, Math.round((P.rn * rad) / Math.max(P.rr, 1e-3)));
      for (let i = 0; i < cnt; i++) {
        const a = (i / cnt) * TAU,
          ca = Math.cos(a),
          sa = Math.sin(a);
        if (flat) push(at([ca * rad, 0, -sa * rad], face ? faceRound(ca, -sa) : null));
        else push(at([ca * rad, sa * rad, 0], face ? alignTo([ca, sa, 0], 0) : null));
      }
    }
  } else if (L === 2) {
    let M = I4();
    const step = compose([P.tx, P.ty, P.tz], [0, P.ry, P.rz], [P.grow, P.grow, P.grow]);
    for (let i = 0; i < Math.round(P.ln); i++) {
      push(Float32Array.from(M));
      M = mul(M, step);
    }
    // the line stands round the middle, not off to one side
    const n = places.length,
      mid = [0, 0, 0];
    for (const m of places) for (let q = 0; q < 3; q++) mid[q] += m[12 + q] / n;
    for (const m of places) for (let q = 0; q < 3; q++) m[12 + q] -= mid[q];
  } else if (L === 3) {
    const n = Math.round(P.sn);
    for (let i = 0; i < n; i++) {
      const t = n > 1 ? i / (n - 1) : 0.5,
        a = t * P.turns * TAU,
        r = P.sr * (1 - P.shrink * t),
        ca = Math.cos(a),
        sa = Math.sin(a);
      push(at([ca * r, (t - 0.5) * P.sh, -sa * r], face ? faceRound(ca, -sa) : null));
    }
  } else if (L === 4) {
    // evenly over a ball: each clone a golden-angle turn on from the last, down from the top to the bottom
    const n = Math.round(P.bn),
      ga = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < n; i++) {
      const y = 1 - (2 * (i + 0.5)) / n,
        r = Math.sqrt(Math.max(0, 1 - y * y)),
        a = i * ga,
        nn = [Math.cos(a) * r, y, Math.sin(a) * r];
      push(at([nn[0] * P.br, nn[1] * P.br, nn[2] * P.br], face ? alignTo(nn, 0) : null));
    }
  } else if (L === 5) {
    const rand = rng(P.seed),
      ball = (P.xshape | 0) === 1;
    for (let i = 0; i < Math.round(P.xn); i++) {
      let x = rand() * 2 - 1,
        y = rand() * 2 - 1,
        z = rand() * 2 - 1;
      if (ball) {
        // a point picked evenly inside a ball: tries again when it lands in a corner of the box round it
        for (let k = 0; k < 8 && x * x + y * y + z * z > 1; k++) ((x = rand() * 2 - 1), (y = rand() * 2 - 1), (z = rand() * 2 - 1));
      }
      push(at([(x * P.xw) / 2, (y * P.xh) / 2, (z * P.xd) / 2], null));
    }
  } else if (L === 6) for (const s of surfaceSamples(shape, Math.round(P.fn), P.seed)) push(at(s.p, face ? alignTo(s.n, 0) : null));
  else for (const q of pointsOf(shape, Math.round(P.every))) push(at(q.p, face ? alignTo(q.n, 0) : null));
  const n = places.length,
    M = new Float32Array(n * 16),
    lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  places.forEach((m, k) => {
    M.set(m, k * 16);
    for (let q = 0; q < 3; q++) {
      lo[q] = Math.min(lo[q], m[12 + q]);
      hi[q] = Math.max(hi[q], m[12 + q]);
    }
  });
  if (!n) (lo.fill(0), hi.fill(0));
  return { M, n, capped, plane: planeOf(lo, hi) };
}

// Points spread evenly over a shape: over the area of its surfaces (a big face gets more than a small one),
// along the length of its lines, or among its copies' places. Each with the way the surface faces there.
function surfaceSamples(g, count, seed) {
  const rand = rng(seed + 7),
    P3 = [],
    N3 = [],
    cum = [],
    lines = [],
    spots = [];
  let area = 0;
  for (const it of g.items) {
    // smoke has no surface, only the box it fills
    if (it.vol) continue;
    if (it.inst) {
      for (let i = 0; i < it.inst.length; i += 16) {
        const M = mul(it.xf, it.inst.subarray(i, i + 16));
        spots.push({ p: [M[12], M[13], M[14]], n: norm(applyDir(M, [0, 1, 0])) });
      }
      continue;
    }
    if (it.curve) {
      const src = it.curve.pts,
        pts = [];
      for (let i = 0; i < src.length; i += 3) pts.push(apply(it.xf, [src[i], src[i + 1], src[i + 2]]));
      if (it.curve.closed && pts.length > 2) pts.push(pts[0]);
      lines.push(pts);
      continue;
    }
    const m = it.mesh;
    if (!m) continue;
    const wp = [],
      wn = [];
    for (let i = 0; i < m.pos.length; i += 3) {
      wp.push(apply(it.xf, [m.pos[i], m.pos[i + 1], m.pos[i + 2]]));
      wn.push(norm(applyDir(it.xf, [m.nrm[i], m.nrm[i + 1], m.nrm[i + 2]])));
    }
    for (let t = 0; t < m.idx.length; t += 3) {
      const a = wp[m.idx[t]],
        b = wp[m.idx[t + 1]],
        c = wp[m.idx[t + 2]];
      const ux = b[0] - a[0],
        uy = b[1] - a[1],
        uz = b[2] - a[2],
        vx = c[0] - a[0],
        vy = c[1] - a[1],
        vz = c[2] - a[2];
      const s = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
      if (!(s > 0)) continue;
      area += s;
      cum.push(area);
      P3.push(a, b, c);
      N3.push(wn[m.idx[t]], wn[m.idx[t + 1]], wn[m.idx[t + 2]]);
    }
  }
  const out = [];
  if (cum.length) {
    for (let i = 0; i < count; i++) {
      // a triangle picked by its area, then a point picked evenly inside it
      const r = rand() * area;
      let lo = 0,
        hi = cum.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cum[mid] < r) lo = mid + 1;
        else hi = mid;
      }
      const s = Math.sqrt(rand()),
        k = rand(),
        wa = 1 - s,
        wb = s * (1 - k),
        wc = s * k,
        a = P3[lo * 3],
        b = P3[lo * 3 + 1],
        c = P3[lo * 3 + 2],
        na = N3[lo * 3],
        nb = N3[lo * 3 + 1],
        nc = N3[lo * 3 + 2];
      out.push({
        p: [0, 1, 2].map(q => a[q] * wa + b[q] * wb + c[q] * wc),
        n: norm([0, 1, 2].map(q => na[q] * wa + nb[q] * wb + nc[q] * wc)),
      });
    }
    return out;
  }
  if (lines.length) {
    // evenly along every line, by length
    const segs = [];
    let len = 0;
    for (const pts of lines)
      for (let i = 0; i + 1 < pts.length; i++) {
        const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1], pts[i + 1][2] - pts[i][2]);
        if (l > 0) (segs.push({ a: pts[i], b: pts[i + 1], s: len, l }), (len += l));
      }
    let j = 0;
    for (let i = 0; i < count && segs.length; i++) {
      const d = ((i + 0.5) / count) * len;
      while (j < segs.length - 1 && segs[j].s + segs[j].l < d) j++;
      const sg = segs[j],
        f = clamp01((d - sg.s) / sg.l);
      out.push({ p: [0, 1, 2].map(q => sg.a[q] + (sg.b[q] - sg.a[q]) * f), n: norm([0, 1, 2].map(q => sg.b[q] - sg.a[q])) });
    }
    return out;
  }
  for (let i = 0; i < count && spots.length; i++) out.push(spots[Math.floor(rand() * spots.length)]);
  return out;
}

const COLOURING = [
  'Leave the colour alone',
  'Blend from colour A to colour B along the clones',
  'Each clone a random mix of A and B',
  'A rainbow along the clones',
];
// what each clone is made of: the objects coming in (a line becomes a thin tube, made once per line)
function objectsOf(c, g) {
  const st = c.state,
    src = g && g.items.length ? g.items : [CUBE];
  st.tubes ||= new Map();
  const used = new Set(),
    out = [];
  for (const it of src) {
    if (it.mesh) out.push(it);
    else if (it.curve) {
      const k = it.curve.id + ':' + (it.mat?.lw ?? 0.02);
      let m = st.tubes.get(k);
      if (m === undefined) st.tubes.set(k, (m = tubeAlong(it.curve, it.mat?.lw ?? 0.02, 6)));
      used.add(k);
      if (m) out.push({ ...it, mesh: m, curve: null });
    }
  }
  for (const k of st.tubes.keys()) if (!used.has(k)) st.tubes.delete(k);
  return out;
}

// Every clone of every object: placements, colours and glow, written into this node's arrays.
function buildClones(c, P, lay, objs, pic, t) {
  const st = c.state,
    n = lay.n,
    nObj = objs.length;
  // which object each clone is: they take turns, or each picks one at random
  const which = new Int32Array(n),
    counts = new Array(nObj).fill(0);
  for (let k = 0; k < n; k++) {
    const m = nObj === 1 ? 0 : (P.order | 0) === 1 ? Math.min(nObj - 1, Math.floor(hash(k * 3.1 + 0.7) * nObj)) : k % nObj;
    which[k] = m;
    counts[m]++;
  }
  // each object's own placement, made the clone's size and centred on its spot when Fit is on; a set of copies
  // coming in is cloned whole, every copy of it at every spot
  const obj = objs.map((it, m) => {
    let xfs = it.inst ? Array.from({ length: it.inst.length / 16 }, (_, j) => mul(it.xf, it.inst.subarray(j * 16, j * 16 + 16))) : [it.xf];
    if (counts[m] && counts[m] * xfs.length > MAX * 2) xfs = xfs.slice(0, Math.max(1, Math.floor((MAX * 2) / counts[m])));
    if (P.fit) {
      const b = sceneBounds([it]),
        s = 1 / Math.max(b.hi[0] - b.lo[0], b.hi[1] - b.lo[1], b.hi[2] - b.lo[2], 1e-6),
        pre = compose([-b.c[0] * s, -b.c[1] * s, -b.c[2] * s], [0, 0, 0], [s, s, s]);
      xfs = xfs.map(x => mul(pre, x));
    }
    return { xfs, icol: it.inst ? it.icol : null, iglow: it.inst ? it.iglow : null };
  });
  const out = objs.map((_, m) => (counts[m] ? nextArrays(st, m, counts[m] * obj[m].xfs.length) : null)),
    fill = new Int32Array(nObj);
  const px = pic ? readPicture(c, pic) : null,
    pl = lay.plane,
    nrm = pl.front ? [0, 0, 1] : [0, 1, 0];
  const ca = hexRGB(P.ca),
    cb = hexRGB(P.cb),
    mode = P.colour | 0,
    spin = P.spin * t * D2R,
    C = TMP2;
  for (let k = 0; k < n; k++) {
    const m = which[k],
      A = out[m],
      ob = obj[m];
    if (!A) continue;
    let s = P.size * (1 - P.vsize * hash(k * 1.618 + 0.5)),
      cr = 1,
      cg = 1,
      cbl = 1,
      glow = 0,
      push = 0;
    if (mode > 0) {
      const f = mode === 2 ? hash(k * 3.7 + 1.1) : n > 1 ? k / (n - 1) : 0;
      if (mode === 3) {
        // round the colour wheel: red, yellow, green, cyan, blue, magenta
        const h = f * 0.85 * 6;
        [cr, cg, cbl] = [0, 4, 2].map(o => clamp01(Math.abs(((h + o) % 6) - 3) - 1));
      } else [cr, cg, cbl] = [0, 1, 2].map(q => ca[q] + (cb[q] - ca[q]) * f);
    }
    if (px) {
      const o = k * 16,
        uv = picUV(pl, px, lay.M[o + 12], lay.M[o + 13], lay.M[o + 14]),
        rgb = samplePic(px, uv[0], uv[1]),
        L = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
      cr += (rgb[0] - cr) * P.piccol;
      cg += (rgb[1] - cg) * P.piccol;
      cbl += (rgb[2] - cbl) * P.piccol;
      s *= 1 - P.picsize + P.picsize * (0.15 + 1.35 * L);
      if (P.pichide > 0) s *= smooth(clamp01((L - P.pichide) / 0.08 + 0.5));
      push = P.picpush * L;
      glow = P.picglow * L;
    }
    // the clone: its place, a random turn and its spin, its size, and pushed out by the picture
    const vt = P.vturn * TAU;
    turnInto(TMP, vt * (hash(k * 5.3 + 1) - 0.5), vt * (hash(k * 2.71 + 3) - 0.5) + spin, vt * (hash(k * 7.7 + 2) - 0.5));
    mulInto(C, 0, lay.M, k * 16, TMP, 0);
    scale3(C, 0, Math.max(0, s));
    C[12] += nrm[0] * push;
    C[13] += nrm[1] * push;
    C[14] += nrm[2] * push;
    for (let j = 0; j < ob.xfs.length; j++) {
      const q = fill[m]++;
      mulInto(A.inst, q * 16, C, 0, ob.xfs[j], 0);
      const oc = ob.icol;
      A.icol[q * 3] = cr * (oc ? oc[j * 3] : 1);
      A.icol[q * 3 + 1] = cg * (oc ? oc[j * 3 + 1] : 1);
      A.icol[q * 3 + 2] = cbl * (oc ? oc[j * 3 + 2] : 1);
      A.iglow[q] = glow + (ob.iglow ? ob.iglow[j] : 0);
      A.cid[q] = k;
    }
  }
  const iv = newId();
  return out.map((A, m) => A && { inst: A.inst, icol: A.icol, iglow: A.iglow, cid: A.cid, cn: n, iv, slot: 'n' + c.node.id + ':' + m });
}

const CLONER_NOTES = {
  standin: [
    'stand-in cube · plug a shape in',
    'Nothing is plugged into the first port, so it clones a plain cube. Wire in any 3D object: a shape, your own 3D model, or several merged together to take turns.',
  ],
  noshape: [
    'port 2 empty · cloning over a ball',
    'This layout puts the clones over the shape in the second port, and nothing is plugged in there, so it uses a stand-in ball. Plug a shape or your own 3D model into port 2.',
  ],
  capped: [
    'capped at 40,000 clones',
    'That many clones would be too slow to move on a phone, so only the first 40,000 are made. Lower the counts.',
  ],
};
// the settings that change the clones but not their places
const EACH_KEYS = [
  'size',
  'fit',
  'vsize',
  'vturn',
  'spin',
  'order',
  'colour',
  'ca',
  'cb',
  'piccol',
  'picsize',
  'picpush',
  'pichide',
  'picglow',
];

add({
  type: 'g3clone',
  label: 'Cloner',
  inputs: 3,
  inputNames: ['object to clone', 'shape to clone over (optional)', 'picture (optional)'],
  geoIn: [0, 1],
  notes: CLONER_NOTES,
  desc: 'Lays copies of an object out in a grid, a ring, a line, round a spiral, over a ball, scattered through a box, or over the surface or points of another shape, all drawn in one go so thousands stay fast. Merge several objects in and they take turns. Plug in a picture and each clone takes its colour, grows or stands out where it is bright. Then add effectors (Effector, Random, Sound, Look-at, Delay) to move, turn, colour and light up the clones a field reaches.',
  params: [
    G('Layout'),
    S('layout', 'Lay the clones out', LAYOUTS, 0),
    W(R('nx', 'Across', 1, 60, 10, 1), { layout: [0] }),
    W(R('ny', 'Up', 1, 60, 1, 1), { layout: [0] }),
    W(R('nz', 'Deep', 1, 60, 10, 1), { layout: [0] }),
    W(R('gap', 'Gap between them', 0.05, 4, 0.55), { layout: [0] }),
    W(B('hex', 'Honeycomb: every other row shifted'), { layout: [0] }),
    W(R('rn', 'Clones round the ring', 1, 400, 24, 1), { layout: [1] }),
    W(R('rings', 'Rings', 1, 30, 1, 1), { layout: [1] }),
    W(R('rr', 'Radius', 0.1, 12, 2.2), { layout: [1] }),
    W(R('rgap', 'Gap between rings', 0.05, 4, 0.6), { layout: [1] }),
    W(S('rplane', 'The ring lies', ['Flat, like a floor', 'Standing up, facing you'], 0), { layout: [1] }),
    W(R('ln', 'Clones', 1, 400, 16, 1), { layout: [2] }),
    W(R('tx', 'Each moved right', -4, 4, 0.5), { layout: [2] }),
    W(R('ty', 'Each moved up', -4, 4, 0), { layout: [2] }),
    W(R('tz', 'Each moved forward', -4, 4, 0), { layout: [2] }),
    W(R('ry', 'Each turned round', -180, 180, 0, 1, '°'), { layout: [2] }),
    W(R('rz', 'Each rolled', -180, 180, 0, 1, '°'), { layout: [2] }),
    W(R('grow', 'Each sized', 0.5, 1.5, 1), { layout: [2] }),
    W(R('sn', 'Clones', 2, 2000, 90, 1), { layout: [3] }),
    W(R('sr', 'Width', 0.1, 10, 2), { layout: [3] }),
    W(R('turns', 'Turns', 0.25, 30, 3), { layout: [3] }),
    W(R('sh', 'Height', 0, 20, 4), { layout: [3] }),
    W(R('shrink', 'Narrows towards the top', 0, 1, 0), { layout: [3] }),
    W(R('bn', 'Clones', 4, 5000, 200, 1), { layout: [4] }),
    W(R('br', 'Radius', 0.1, 10, 2.2), { layout: [4] }),
    W(R('xn', 'Clones', 1, 20000, 300, 1), { layout: [5] }),
    W(S('xshape', 'Through', ['A box', 'A ball'], 0), { layout: [5] }),
    W(R('xw', 'Width', 0.1, 20, 5), { layout: [5] }),
    W(R('xh', 'Height', 0.1, 20, 3), { layout: [5] }),
    W(R('xd', 'Depth', 0.1, 20, 5), { layout: [5] }),
    W(R('fn', 'Clones', 1, 20000, 400, 1), { layout: [6] }),
    W(R('every', 'Use every Nth point', 1, 20, 1, 1), { layout: [7] }),
    W(B('face', 'Face out (from the middle, the surface, or along the line)', true), { layout: [1, 3, 4, 6, 7] }),
    W(R('seed', 'Shuffle', 0, 100, 0, 1), { layout: [5, 6] }),
    G('Each clone'),
    R('size', 'Size', 0.01, 4, 0.42),
    B('fit', 'Make every object this size, whatever comes in', true),
    R('vsize', 'Sizes vary', 0, 1, 0),
    R('vturn', 'Turned at random', 0, 1, 0),
    R('spin', 'Keep spinning', -360, 360, 0, 1, '°/s'),
    S('order', 'With several objects merged in', ['They take turns', 'Each clone picks one at random'], 0),
    S('colour', 'Colour', COLOURING, 0),
    W(C('ca', 'Colour A', '#5cf2ff'), { colour: [1, 2] }),
    W(C('cb', 'Colour B', '#ff4fb0'), { colour: [1, 2] }),
    G('Picture (plug one into port 3)'),
    W(B('picfit', 'Shape the grid like the picture (sets Up, or Deep for a floor)'), { layout: [0] }),
    R('piccol', 'Take the picture’s colour', 0, 1, 1),
    R('picsize', 'Bright parts bigger', 0, 1, 0),
    R('picpush', 'Bright parts stand out', 0, 4, 0),
    R('pichide', 'Hide where the picture is dark', 0, 1, 0),
    R('picglow', 'Bright parts light up', 0, 3, 0.25),
  ],
  presets: [
    { n: 'Floor of cubes', p: { layout: 0, nx: 12, ny: 1, nz: 12, gap: 0.5, hex: false, size: 0.4 } },
    { n: 'Wall', p: { layout: 0, nx: 16, ny: 9, nz: 1, gap: 0.42, size: 0.36 } },
    { n: 'Block of cubes', p: { layout: 0, nx: 7, ny: 7, nz: 7, gap: 0.6, size: 0.3 } },
    { n: 'Honeycomb', p: { layout: 0, nx: 14, ny: 1, nz: 14, gap: 0.42, hex: true, size: 0.38 } },
    { n: 'Ring', p: { layout: 1, rn: 32, rings: 1, rr: 2.4, rplane: 0, face: true, size: 0.36 } },
    { n: 'Target rings', p: { layout: 1, rn: 14, rings: 6, rr: 0.8, rgap: 0.55, rplane: 0, face: true, size: 0.32 } },
    { n: 'Spiral staircase', p: { layout: 2, ln: 40, tx: 0.36, ty: 0.1, tz: 0, ry: 15, rz: 0, grow: 1, size: 0.4 } },
    { n: 'Shell', p: { layout: 2, ln: 60, tx: 0.5, ty: 0, tz: 0, ry: 22, rz: 0, grow: 0.965, size: 0.5 } },
    { n: 'Helix', p: { layout: 3, sn: 140, sr: 1.6, turns: 4, sh: 5, shrink: 0, face: true, size: 0.28 } },
    { n: 'Ball of clones', p: { layout: 4, bn: 260, br: 2.2, face: true, size: 0.28 } },
    { n: 'Cloud', p: { layout: 5, xn: 600, xshape: 1, xw: 6, xh: 4, xd: 6, size: 0.18, vsize: 0.6, vturn: 1 } },
  ],
  render(c) {
    const P = c.P,
      st = c.state,
      t = c.t,
      g = sceneOf(c.ins[0]),
      L = P.layout | 0,
      g2 = L >= 6 ? sceneOf(c.ins[1]) : null,
      shape = L >= 6 ? (g2 && g2.items.length ? g2 : BALL) : null,
      pic = c.ins[2] || null;
    // shaped like the picture: a wall gets as many rows up, and a floor as many rows deep, as its shape asks for
    let PL = P;
    if (L === 0 && P.picfit && pic && pic.w > 0 && pic.h > 0) {
      const rows = Math.max(1, Math.round(Math.round(P.nx) / (pic.w / pic.h)));
      if (Math.round(P.nz) === 1) PL = { ...P, ny: rows };
      else if (Math.round(P.ny) === 1) PL = { ...P, nz: rows };
    }
    const lkey = [L, ...LAYOUT_KEYS[L].map(k => PL[k]), shape ? itemsKey(shape.items) : ''].join('|');
    if (st.lkey !== lkey || !st.lay) {
      st.lkey = lkey;
      st.lay = makeLayout(PL, L, shape);
    }
    const lay = st.lay,
      objs = objectsOf(c, g);
    note(c, !g || !g.items.length ? 'standin' : shape && shape === BALL ? 'noshape' : lay.capped ? 'capped' : '');
    // Made again when anything they depend on changes; every frame when they spin or a picture drives them
    // (a picture can be a video).
    const key = lkey + '|' + itemsKey(objs) + '|' + EACH_KEYS.map(k => P[k]).join('|');
    if (P.spin !== 0 || pic || st.key !== key || !st.arrs) {
      st.key = key;
      st.arrs = buildClones(c, P, lay, objs, pic, t);
    }
    // the materials are the ones coming in now, so a Material before the Cloner can change while the clones stay
    const items = [];
    // (smoke from Smoke 3D stays smoke: each clone is a copy of the same smoke)
    objs.forEach(
      (it, m) => st.arrs[m] && items.push({ mesh: it.mesh, mat: it.mat, ...(it.vol ? { vol: it.vol } : {}), xf: I4(), ...st.arrs[m] }),
    );
    show(c, { ...(g || emptyScene()), items });
  },
});

// ---------------------------------------------------------------- fields
// Where an effector works. A field gives every clone a weight from 0 (untouched) to 1 (the full effect).
const FIELDS = [
  'Everywhere',
  'Inside a ball',
  'Inside a box',
  'A wipe across them',
  'Moving noise',
  'By order, first clone to last',
  'Where the picture in port 2 is bright',
];
const MOVES = ['Stays where you put it', 'Sweeps across and back', 'Circles round', 'Follows your finger', 'Wanders about'];
const isShape = P => [1, 2, 3].includes(P.field | 0);
const FIELD_PARAMS = def => [
  G('Where it works: the field'),
  S('field', 'Field', FIELDS, def),
  W(S('fmove', 'The field', MOVES, 1), isShape),
  W(R('fr', 'Field size', 0.05, 20, 1.6), { field: [1, 2] }),
  W(S('faxis', 'Wipes along', ['Side to side (X)', 'Up and down (Y)', 'Front to back (Z)'], 0), { field: [3] }),
  W(R('fpos', 'Where the wipe stands', -1, 1, 0), P => (P.field | 0) === 3 && (P.fmove | 0) === 0),
  W(R('fx', 'Field left / right', -10, 10, 0), { field: [1, 2] }),
  W(R('fy', 'Field down / up', -10, 10, 0), { field: [1, 2] }),
  W(R('fz', 'Field back / front', -10, 10, 0), { field: [1, 2] }),
  W(R('fscale', 'Blob size', 0.2, 12, 2.5), { field: [4] }),
  W(
    S(
      'forder',
      'Runs',
      ['A ramp from the first clone to the last', 'A wave running along them', 'One after another, then all back again'],
      1,
    ),
    { field: [5] },
  ),
  W(R('fspeed', 'Speed', 0, 4, 0.5), P =>
    isShape(P) ? ![0, 3].includes(P.fmove | 0) : (P.field | 0) === 4 || ((P.field | 0) === 5 && (P.forder | 0) > 0),
  ),
  W(R('fsoft', 'Soft edge', 0, 1, 0.5), P => (P.field | 0) > 0),
  W(B('finv', 'Flip it: work everywhere but the field'), P => (P.field | 0) > 0),
  W(B('fshow', 'Show the field in this node’s preview', true), isShape),
];
// does the field change by itself from frame to frame
function fieldMoves(P) {
  const F = P.field | 0,
    mv = P.fmove | 0;
  if (F >= 1 && F <= 3) return mv === 3 || (mv !== 0 && P.fspeed > 0);
  if (F === 4) return P.fspeed > 0;
  if (F === 5) return P.fspeed > 0 && (P.forder | 0) > 0;
  return F === 6;
}
// the finger on the output screen, as 0..1 across and 0..1 up, or null
function fingerUV(c) {
  const f = c.app?.inputs?.touch?.pts?.[0];
  return f ? [clamp01(f.x), clamp01(1 - f.y)] : null;
}
// follow the finger smoothly; stay where it was let go
function followFinger(c) {
  const st = c.state,
    f = fingerUV(c);
  if (st.fu === undefined) ((st.fu = 0.5), (st.fv = 0.5));
  if (f) {
    st.fu += (f[0] - st.fu) * 0.45;
    st.fv += (f[1] - st.fv) * 0.45;
  }
  return [st.fu, st.fv];
}
const GIZMO_MAT = { kind: 5, col: [1, 0.8, 0.3], emit: 1.4, wire: 1.1, back: true, rough: 0.5 };
const GIZMO_BALL = sphere(1, 12),
  GIZMO_BOX = box(2, 2, 2, 2),
  GIZMO_SHEET = grid(1, 1, 6, 6, true);

// The field for this frame: at(x, y, z, index, count) gives a clone's weight. info holds the box round all the
// clones (lo, hi, mid, ext, front).
function makeField(c, P, info) {
  const t = c.t,
    F = P.field | 0,
    mv = P.fmove | 0,
    sp = P.fspeed,
    soft = P.fsoft,
    { lo, hi, mid, ext, front } = info;
  const res = { at: null, gizmo: null, finger: false, note: '' };
  // a point on the clones' widest plane from u, v (0..1, left to right and bottom to top of the screen)
  const onPlane = (u, v, base) =>
    front ? [lo[0] + u * ext[0], lo[1] + v * ext[1], base[2]] : [lo[0] + u * ext[0], base[1], hi[2] - v * ext[2]];
  const wander = k => clamp01(0.5 + 0.7 * noise3(t * sp * 0.45, 1.7 + k * 4.2, 0.3 + k * 1.9));
  const fall = d => (soft < 1e-3 ? (d < 1 ? 1 : 0) : smooth(clamp01((1 - d) / soft)));
  if (F === 0) res.at = () => 1;
  else if (F === 1 || F === 2) {
    const r = Math.max(1e-3, P.fr),
      base = [mid[0] + P.fx, mid[1] + P.fy, mid[2] + P.fz];
    let p = base;
    if (mv === 1) {
      // to and fro along the way the clones spread out most
      const a = ext[0] >= ext[1] && ext[0] >= ext[2] ? 0 : ext[1] >= ext[2] ? 1 : 2;
      p = base.slice();
      p[a] = base[a] + Math.sin(t * sp * 1.3) * (ext[a] / 2 + r * 0.6);
    } else if (mv === 2) {
      const a = t * sp * 1.3,
        R0 = 0.32 * Math.max(ext[0], front ? ext[1] : ext[2]);
      p = front
        ? [base[0] + Math.cos(a) * R0, base[1] + Math.sin(a) * R0, base[2]]
        : [base[0] + Math.cos(a) * R0, base[1], base[2] - Math.sin(a) * R0];
    } else if (mv === 3) {
      const [u, v] = followFinger(c);
      p = onPlane(u, v, base);
      res.finger = true;
    } else if (mv === 4) p = onPlane(wander(0), wander(1), base);
    const [cx, cy, cz] = p;
    res.at =
      F === 1
        ? (x, y, z) => fall(Math.hypot(x - cx, y - cy, z - cz) / r)
        : (x, y, z) => fall(Math.max(Math.abs(x - cx), Math.abs(y - cy), Math.abs(z - cz)) / r);
    // the outline: a ball of radius r, or a box reaching r each way from its middle (GIZMO_BOX is 2 across)
    res.gizmo = [{ mesh: F === 1 ? GIZMO_BALL : GIZMO_BOX, xf: compose(p, [0, 0, 0], [r, r, r]), mat: GIZMO_MAT, noFrame: true }];
  } else if (F === 3) {
    const ax = P.faxis | 0,
      band = Math.max(1e-3, soft * (ext[ax] * 0.5 + 0.3));
    // how far across the wipe has gone, from before the first clone (0) to past the last (1)
    let k;
    if (mv === 0) k = (P.fpos + 1) / 2;
    else if (mv === 1 || mv === 2) k = 0.5 + 0.5 * Math.sin(t * sp * 1.3);
    else if (mv === 3) {
      const [u, v] = followFinger(c);
      k = ax === 0 ? u : ax === 1 ? v : 1 - v;
      res.finger = true;
    } else k = wander(2);
    const e = lo[ax] - band + k * (ext[ax] + 2 * band);
    res.at = (x, y, z) => smooth(clamp01(0.5 - ((ax === 0 ? x : ax === 1 ? y : z) - e) / band));
    const pad = Math.max(ext[0], ext[1], ext[2]) * 0.12 + 0.4,
      p = mid.slice();
    p[ax] = e;
    const xf =
      ax === 0
        ? compose(p, [0, 90, 0], [ext[2] + pad, ext[1] + pad, 1])
        : ax === 1
          ? compose(p, [-90, 0, 0], [ext[0] + pad, ext[2] + pad, 1])
          : compose(p, [0, 0, 0], [ext[0] + pad, ext[1] + pad, 1]);
    res.gizmo = [{ mesh: GIZMO_SHEET, xf, mat: GIZMO_MAT, noFrame: true }];
  } else if (F === 4) {
    const s = Math.max(0.05, P.fscale),
      o = t * sp,
      k = 0.9 / Math.max(0.05, soft);
    res.at = (x, y, z) => smooth(clamp01(0.5 + noise3(x / s + o * 0.31, y / s + o * 0.17 + 7.3, z / s - o * 0.23) * k));
  } else if (F === 5) {
    const ord = P.forder | 0,
      wd = Math.max(0.02, soft * 0.5),
      pp = ord === 1 ? (((t * sp * 0.25) % 1) + 1) % 1 : 0.5 + 0.5 * Math.sin(t * sp * 1.3),
      // the front of the last way: from before the first clone, when it reaches none, to past the last
      front = -wd + pp * (1 + 2 * wd);
    res.at = (x, y, z, i, n) => {
      const s = n > 1 ? i / (n - 1) : 0;
      if (ord === 0) return s;
      if (ord === 2) return smooth(clamp01(0.5 + (front - s) / wd));
      const d = Math.abs(s - pp);
      return smooth(clamp01(1 - Math.min(d, 1 - d) / wd));
    };
  } else {
    const rt = c.ins[1];
    if (!rt) {
      res.note = 'nopic';
      res.at = () => 0;
    } else {
      const px = readPicture(c, rt),
        k = 1 / Math.max(0.05, soft);
      res.at = (x, y, z) => {
        const uv = picUV(info, px, x, y, z),
          rgb = samplePic(px, uv[0], uv[1]);
        return smooth(clamp01((0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2] - 0.5) * k + 0.5));
      };
    }
  }
  if (P.finv && F > 0) {
    const f = res.at;
    res.at = (x, y, z, i, n) => 1 - f(x, y, z, i, n);
  }
  return res;
}

// ---------------------------------------------------------------- effectors
const EFFECTOR_NOTES = {
  noclones: [
    'no clones · put a Cloner first',
    'This node changes clones made by a Cloner (or by Copy 3D). Wire a Cloner into its first port, and this node after it.',
  ],
  nopic: [
    'no picture · plug one into port 2',
    'The field is set to follow a picture, and nothing is plugged into the second port, so it reaches no clones.',
  ],
  picunused: [
    'picture in port 2 unused · see Field',
    'A picture is plugged into the second port, but the field isn’t set to follow it, so it does nothing yet. Set Field to “Where the picture in port 2 is bright”.',
  ],
};
// One tap fixes the commonest mix-up: a shape wired straight into an effector, which has no clones to change.
// Shown only while that is the case; main.js puts the Cloner in.
const ADD_CLONER = {
  id: 'addcloner',
  label: 'Put a Cloner in front of it',
  when: n => popStatus.get(n)?.note === 'noclones',
};
// d: { field: the field it starts with, or undefined for none; params; per(x, A, k, w, idx, count, mb, P, g), where
//      mb is the box round the object in its own frame (lo, hi) and g counts every clone of every set;
//      begin(c, P, info, dt) -> x, made once a frame; moving(P): changes by itself from frame to frame }
function effector(d) {
  add({
    // Effectors have their own category and shelf, but they still hand on a 3D scene, so they wire
    // into anything a 3D build does: see GEO_CATS in kit.js.
    cat: 'eff',
    inputs: d.field !== undefined ? 2 : 1,
    inputNames: d.field !== undefined ? ['clones', 'picture for the field (optional)'] : ['clones'],
    geoIn: [0],
    ...d,
    actions: [ADD_CLONER, ...(d.actions || [])],
    notes: { ...EFFECTOR_NOTES, ...(d.notes || {}) },
    params: d.field !== undefined ? [...d.params, ...FIELD_PARAMS(d.field)] : d.params,
    render: c => runEffector(c, d),
  });
}
function runEffector(c, d) {
  const g = sceneOf(c.ins[0]) || emptyScene(),
    P = c.P,
    st = c.state,
    t = c.t;
  const sets = [];
  g.items.forEach((it, i) => it.inst && it.mesh && sets.push(i));
  if (!sets.length) {
    note(c, 'noclones');
    return show(c, g);
  }
  const dt = st.lt === undefined ? 1 / 60 : Math.min(0.1, Math.max(0, t - st.lt));
  st.lt = t;
  // worked out again every frame when it moves by itself, otherwise only when the clones or a setting change
  const moving = (d.field !== undefined && fieldMoves(P)) || !!d.moving?.(P);
  const key = itemsKey(sets.map(i => g.items[i])) + '|' + JSON.stringify(P);
  if (moving || st.key !== key || !st.res) {
    st.key = key;
    st.res = workClones(c, d, g, sets, P, dt);
  }
  const res = st.res;
  // a picture plugged into port 2 does nothing until the field is set to follow it: say so on the card
  const unused = d.field !== undefined && (P.field | 0) !== 6 && !!c.ins[1];
  note(c, res.note || (unused ? 'picunused' : ''));
  const items = g.items.map((it, i) => (res.out.has(i) ? { ...it, xf: I4(), ...res.out.get(i) } : it));
  show(c, { ...g, items, fingerBusy: !!(g.fingerBusy || res.finger) }, P.fshow && isShape(P) ? res.gizmo : null);
}
function workClones(c, d, g, sets, P, dt) {
  const st = c.state;
  // every clone placed in the scene's own space, with its colour and glow, and the box round them all
  let total = 0;
  for (const i of sets) total += g.items[i].inst.length / 16;
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  const arrs = sets.map((i, si) => {
    const it = g.items[i],
      n = it.inst.length / 16,
      A = nextArrays(st, si, n),
      plain = isIdentity(it.xf);
    for (let k = 0; k < n; k++) {
      const o = k * 16;
      if (plain) A.inst.set(it.inst.subarray(o, o + 16), o);
      else mulInto(A.inst, o, it.xf, 0, it.inst, o);
      for (let q = 0; q < 3; q++) {
        const v = A.inst[o + 12 + q];
        if (v < lo[q]) lo[q] = v;
        if (v > hi[q]) hi[q] = v;
      }
    }
    if (it.icol && it.icol.length >= n * 3) A.icol.set(it.icol.subarray(0, n * 3));
    else A.icol.fill(1);
    if (it.iglow && it.iglow.length >= n) A.iglow.set(it.iglow.subarray(0, n));
    else A.iglow.fill(0);
    return A;
  });
  const info = { ...planeOf(lo, hi), total, scene: g };
  const field = d.field !== undefined ? makeField(c, P, info) : null,
    x = d.begin ? d.begin(c, P, info, dt) : {},
    amt = P.amt ?? 1,
    out = new Map();
  let run = 0;
  sets.forEach((i, si) => {
    const it = g.items[i],
      A = arrs[si],
      I = A.inst,
      n = it.inst.length / 16,
      mb = it.mesh.bounds,
      cnt = it.cn || total;
    for (let k = 0; k < n; k++) {
      const o = k * 16,
        idx = it.cid ? it.cid[k] : run + k,
        w = (field ? field.at(I[o + 12], I[o + 13], I[o + 14], idx, cnt) : 1) * amt;
      d.per(x, A, k, w, idx, cnt, mb, P, run + k);
    }
    run += n;
    out.set(i, {
      inst: A.inst,
      icol: A.icol,
      iglow: A.iglow,
      cid: it.cid || null,
      cn: it.cn || 0,
      iv: newId(),
      slot: 'n' + c.node.id + ':' + si,
    });
  });
  return { out, gizmo: field?.gizmo || null, finger: !!(field?.finger || x.finger), note: field?.note || x.note || '' };
}
// move, turn, size and colour one clone by a weight, the way the plain Effector does
function lift(x, A, k, w, mb, P, ry) {
  const I = A.inst,
    o = k * 16,
    ly = mb.lo[1];
  if (P.rx || ry || P.rz) {
    turnInto(TMP, P.rx * w * D2R, ry * w * D2R, P.rz * w * D2R);
    if (P.hinge) {
      // Tipped over the edge of its bottom it falls towards, the way a domino falls, instead of turning round its
      // own middle: that edge (p, in the object's own frame) stays where it was, which moves the clone by
      // p - (turned p). Tipping forward falls towards the front, rolling one way or the other towards that side.
      const px = P.rz < 0 ? mb.hi[0] : P.rz > 0 ? mb.lo[0] : (mb.lo[0] + mb.hi[0]) / 2,
        pz = P.rx > 0 ? mb.hi[2] : P.rx < 0 ? mb.lo[2] : (mb.lo[2] + mb.hi[2]) / 2,
        dx = px - (TMP[0] * px + TMP[4] * ly + TMP[8] * pz),
        dy = ly - (TMP[1] * px + TMP[5] * ly + TMP[9] * pz),
        dz = pz - (TMP[2] * px + TMP[6] * ly + TMP[10] * pz);
      I[o + 12] += I[o] * dx + I[o + 4] * dy + I[o + 8] * dz;
      I[o + 13] += I[o + 1] * dx + I[o + 5] * dy + I[o + 9] * dz;
      I[o + 14] += I[o + 2] * dx + I[o + 6] * dy + I[o + 10] * dz;
    }
    turnLocal(I, o, TMP);
  }
  if (P.tall !== 1) stretchTall(I, o, ly, Math.max(0, 1 + w * (P.tall - 1)));
  const s = (1 + w * (P.sc - 1)) * (1 - w * P.hide);
  if (s !== 1) scale3(I, o, Math.max(0, s));
  I[o + 12] += w * P.mx;
  I[o + 13] += w * P.my;
  I[o + 14] += w * P.mz;
  if (P.colamt > 0) {
    const f = w * P.colamt;
    for (let q = 0; q < 3; q++) A.icol[k * 3 + q] += (x.col[q] - A.icol[k * 3 + q]) * f;
  }
  A.iglow[k] += w * P.glow;
}

effector({
  type: 'g3effect',
  label: 'Effector',
  field: 1,
  desc: 'Changes the clones a field reaches: lifts, moves, turns, sizes or stretches them, colours them, lights them up or hides them. The field can be a ball or a box that sweeps, circles, wanders or follows your finger, a wipe, moving noise, the order the clones stand in, or a picture. Chain several, each with its own field. Put a Cloner before it.',
  params: [
    G('What it does to the clones it reaches'),
    R('my', 'Lift up', -10, 10, 1),
    R('mx', 'Move right', -10, 10, 0),
    R('mz', 'Move forward', -10, 10, 0),
    R('rx', 'Tip forward', -360, 360, 0, 1, '°'),
    R('ry', 'Turn round', -360, 360, 45, 1, '°'),
    R('rz', 'Roll', -360, 360, 0, 1, '°'),
    R('spin', 'Keep turning', -360, 360, 0, 1, '°/s'),
    B('hinge', 'Tip over a bottom edge, like a domino'),
    R('sc', 'Size', 0, 4, 1.15),
    R('tall', 'Stretch tall, from the bottom', 0.05, 8, 1),
    R('hide', 'Hide them', 0, 1, 0),
    C('col', 'Colour', '#ff4fb0'),
    R('colamt', 'Colour them', 0, 1, 1),
    R('glow', 'Light them up', 0, 4, 0.6),
    R('amt', 'Strength', 0, 1, 1),
  ],
  presets: [
    { n: 'Lift and glow', p: { my: 1, ry: 45, sc: 1.15, tall: 1, colamt: 1, glow: 0.6, field: 1, fmove: 1 } },
    { n: 'Wave that flips them', p: { my: 0.6, rx: 180, ry: 0, sc: 1, colamt: 0.6, glow: 0.6, field: 3, fmove: 1, fsoft: 0.6 } },
    { n: 'Rising islands', p: { my: 1.4, ry: 0, sc: 1, colamt: 0.5, glow: 0.4, field: 4, fspeed: 0.6, fscale: 2.2, fsoft: 0.7 } },
    { n: 'Finger magnet', p: { my: 1.5, ry: 45, sc: 1.6, colamt: 0.9, glow: 1.6, field: 1, fmove: 3, fr: 1.4 } },
    {
      n: 'Dominoes',
      p: { my: 0, ry: 0, rz: -90, hinge: true, sc: 1, colamt: 0.4, glow: 0.3, field: 5, forder: 2, fspeed: 0.4, fsoft: 0.25 },
    },
    { n: 'Grow from the picture', p: { my: 0, ry: 0, tall: 4, sc: 1, colamt: 0, glow: 0.4, field: 6, fsoft: 0.8 } },
    { n: 'Vanish inside', p: { my: 0, ry: 0, sc: 1, hide: 1, colamt: 0, glow: 0, field: 1, fmove: 2, fr: 1.8 } },
  ],
  moving: P => P.spin !== 0,
  begin: (c, P) => ({ col: hexRGB(P.col), t: c.t }),
  per(x, A, k, w, idx, cnt, mb, P) {
    if (w > 0) lift(x, A, k, w, mb, P, P.ry + P.spin * x.t);
  },
});

// ten random numbers for one clone, each -1..1: fixed, drifting with time, or smooth through space
function fillRandom(kind, idx, seed, t, speed, x, y, z, ns) {
  if (kind === 0) for (let j = 0; j < 10; j++) RV[j] = hash(idx * 7.31 + j * 101.7 + seed * 13.1) * 2 - 1;
  else if (kind === 1) {
    const tt = t * speed;
    for (let j = 0; j < 10; j++) RV[j] = clampS(noise3(tt + j * 17.31, idx * 0.6173 + seed * 3.7, j * 5.13 + 0.5) * 1.8);
  } else {
    const tt = t * speed * 0.3,
      px = x / ns,
      py = y / ns,
      pz = z / ns;
    for (let j = 0; j < 10; j++) RV[j] = clampS(noise3(px + j * 31.7 + tt, py + seed * 1.37 + j * 7.3, pz - tt * 0.7) * 1.8);
  }
}
effector({
  type: 'g3effrand',
  label: 'Random effector',
  field: 0,
  desc: 'Gives every clone its own random nudge: moved, turned, sized, coloured, some lit up, some hidden. Fixed, drifting smoothly over time, or as smooth noise flowing through space, which turns a grid into a rolling sea. Put a Cloner before it.',
  params: [
    G('How much each clone can change'),
    S('kind', 'Kind', ['A fixed random for each clone', 'Each drifts smoothly over time', 'Smooth noise flowing through them'], 1),
    R('mx', 'Move side to side', 0, 5, 0.15),
    R('my', 'Move up and down', 0, 5, 0.5),
    R('mz', 'Move back and forth', 0, 5, 0.15),
    R('rot', 'Turn', 0, 360, 40, 1, '°'),
    R('sc', 'Size', 0, 1, 0.3),
    R('hide', 'Some vanish', 0, 1, 0),
    R('colamt', 'Colour', 0, 1, 0),
    W(C('ca', 'Colour A', '#5cf2ff'), P => P.colamt > 0),
    W(C('cb', 'Colour B', '#ff4fb0'), P => P.colamt > 0),
    R('glow', 'Some light up', 0, 4, 0),
    W(R('speed', 'Speed', 0, 4, 0.6), { kind: [1, 2] }),
    W(R('nscale', 'Noise size', 0.2, 12, 2.5), { kind: [2] }),
    R('seed', 'Shuffle', 0, 100, 0, 1),
    R('amt', 'Strength', 0, 1, 1),
  ],
  presets: [
    { n: 'Jitter', p: { kind: 0, mx: 0.15, my: 0.15, mz: 0.15, rot: 30, sc: 0.3, hide: 0, colamt: 0, glow: 0 } },
    { n: 'Drift', p: { kind: 1, mx: 0.2, my: 0.6, mz: 0.2, rot: 60, sc: 0.2, speed: 0.5, colamt: 0, glow: 0 } },
    { n: 'Rolling sea', p: { kind: 2, mx: 0, my: 1.2, mz: 0, rot: 20, sc: 0.2, speed: 1, nscale: 2.5, colamt: 0, glow: 0 } },
    { n: 'Two colours, some glowing', p: { kind: 0, mx: 0, my: 0, mz: 0, rot: 0, sc: 0.25, colamt: 1, glow: 2.2 } },
    { n: 'Thin out', p: { kind: 0, mx: 0, my: 0, mz: 0, rot: 0, sc: 0, hide: 0.45 } },
  ],
  moving: P => (P.kind | 0) > 0 && P.speed > 0,
  begin: (c, P) => ({ ca: hexRGB(P.ca), cb: hexRGB(P.cb), t: c.t }),
  per(x, A, k, w, idx, cnt, mb, P) {
    if (w <= 0) return;
    const I = A.inst,
      o = k * 16;
    fillRandom(P.kind | 0, idx, P.seed, x.t, P.speed, I[o + 12], I[o + 13], I[o + 14], Math.max(0.05, P.nscale));
    if (P.rot) {
      const a = P.rot * w * D2R;
      turnInto(TMP, RV[3] * a, RV[4] * a, RV[5] * a);
      turnLocal(I, o, TMP);
    }
    let s = Math.max(0, 1 + RV[6] * P.sc * w);
    if (P.hide > 0) s *= 1 - smooth(clamp01((P.hide * w - (RV[7] * 0.5 + 0.5)) / 0.06 + 0.5));
    if (s !== 1) scale3(I, o, s);
    I[o + 12] += RV[0] * P.mx * w;
    I[o + 13] += RV[1] * P.my * w;
    I[o + 14] += RV[2] * P.mz * w;
    if (P.colamt > 0) {
      const m = RV[8] * 0.5 + 0.5,
        f = w * P.colamt;
      for (let q = 0; q < 3; q++) A.icol[k * 3 + q] += (x.ca[q] + (x.cb[q] - x.ca[q]) * m - A.icol[k * 3 + q]) * f;
    }
    if (P.glow > 0) A.iglow[k] += w * P.glow * smooth(clamp01((RV[9] * 0.5 + 0.5) * 2.5 - 1.5));
  },
});

// how loud the sound is round one pitch, 0..1, from a spectrum of 0..255 bands
function bandLevel(a, lo, hi, s01) {
  const f = lo * Math.pow(hi / lo, s01),
    b = f / a.binHz,
    b0 = Math.max(1, Math.min(a.f.length - 1, Math.floor(b * 0.84))),
    b1 = Math.min(a.f.length - 1, Math.max(b0, Math.ceil(b * 1.19)));
  let s = 0;
  for (let i = b0; i <= b1; i++) s += a.f[i];
  return s / ((b1 - b0 + 1) * 255);
}
const SOUND_NOTES = {
  micoff: [
    'microphone off · tap Enable microphone',
    'The sound is set to come from the microphone, and it is not on yet. Open this node and tap Enable microphone.',
  ],
  novideo: [
    'no video · add a Media node with a video',
    'The sound is set to come from a video, and there is no video loaded in a Media node.',
  ],
  tap: [
    'tap Use the video’s sound',
    'The browser needs a tap before it lets the video’s sound be heard. Open this node and tap Use the video’s sound.',
  ],
  paused: ['video paused · no sound', 'The video is paused, so there is no sound to follow.'],
  reading: ['reading the soundtrack…', 'The video’s soundtrack is being read from the file. The clones move as soon as it is ready.'],
  suspended: ['sound paused · tap the screen', 'The browser has paused sound until the page is tapped.'],
  nosong: ['no audio file yet', 'Tap Load an audio file to choose one.'],
  songtap: ['tap the screen to hear it', 'The browser needs a tap before it plays your audio file.'],
  songpaused: ['audio file paused', 'The audio file is paused. Turn Play on in its Audio file node.'],
};
effector({
  type: 'g3effsound',
  label: 'Sound effector',
  micSrc: 2,
  desc: 'Makes the clones dance to sound. Each clone listens to its own pitch (bass in the middle and treble at the edge, bass on the left and treble on the right, or first to last), or all of them to the whole sound, and stretches up, lifts, grows, turns, colours and lights up with it, like a city of bars. Sound from a demo beat, demo bird song, your microphone, or the video in a Media node. Put a Cloner before it.',
  actions: [
    { id: 'mic', label: 'Enable microphone' },
    { id: 'footsound', label: 'Use the video’s sound (Media node)' },
    { id: 'loadsong', label: 'Load an audio file…' },
  ],
  notes: SOUND_NOTES,
  // a Quick look changes how the clones move, not what they listen to
  keepOnPreset: ['src'],
  presets: [
    { n: 'City of bars', p: {} },
    { n: 'Equaliser', p: { map: 0, tall: 6, colamt: 0.9, glow: 0.7 } },
    { n: 'All pulse together', p: { map: 3, tall: 1, sc: 1.7, colamt: 0.8, glow: 1 } },
    { n: 'Jump', p: { tall: 1, my: 1.6, colamt: 0.6, glow: 0.5 } },
    { n: 'Spin to it', p: { tall: 1, sc: 1.25, rot: 180, colamt: 0.7, glow: 0.6 } },
  ],
  params: [
    G('Listens to'),
    S('src', 'Sound from', ['Demo beat', 'Demo bird song', 'Microphone', 'The video’s own sound', 'My audio file'], 0),
    S(
      'map',
      'Each clone hears',
      [
        'Its own pitch: bass on the left, treble on the right',
        'Its own pitch: bass in the middle, treble at the edge',
        'Its own pitch: bass first, treble last',
        'The whole sound, all together',
      ],
      1,
    ),
    R('lo', 'Lowest pitch', 20, 4000, 40, 10, 'Hz'),
    R('hi', 'Highest pitch', 200, 20000, 12000, 10, 'Hz'),
    R('gain', 'Gain', 0.2, 8, 1.8),
    R('floor', 'Ignore sounds quieter than', 0, 0.9, 0.12),
    R('fall', 'Falls back slowly', 0, 0.98, 0.82),
    G('What the sound does'),
    R('tall', 'Stretch tall, from the bottom', 1, 12, 4),
    R('my', 'Lift up', 0, 10, 0),
    R('sc', 'Grow', 0.2, 4, 1),
    R('rot', 'Turn', -360, 360, 0, 1, '°'),
    C('col', 'Colour when loud', '#ff4fb0'),
    R('colamt', 'Colour them', 0, 1, 0.9),
    R('glow', 'Light them up', 0, 4, 0.7),
    R('amt', 'Strength', 0, 1, 1),
  ],
  moving: () => true,
  begin(c, P, info, dt) {
    const st = c.state,
      a = c.app.inputs.audioFrame(['beat', 'bird', 'mic', 'foot', 'song'][P.src | 0], c.t, c.node.id),
      lo = Math.max(10, Math.min(P.lo, P.hi - 10)),
      hi = Math.max(lo + 10, P.hi);
    if (!st.lv || st.lv.length !== info.total) st.lv = new Float32Array(info.total);
    // all of it together, for the last way of listening
    let whole = 0;
    if ((P.map | 0) === 3) for (let i = 0; i <= 8; i++) whole = Math.max(whole, bandLevel(a, lo, hi, i / 8));
    return {
      a,
      lo,
      hi,
      whole,
      info,
      lv: st.lv,
      decay: Math.pow(P.fall, dt * 60),
      col: hexRGB(P.col),
      maxR: 0.5 * Math.hypot(info.ext[0], info.front ? info.ext[1] : info.ext[2]) || 1,
      note: a.why || '',
    };
  },
  per(x, A, k, w, idx, cnt, mb, P, gk) {
    const I = A.inst,
      o = k * 16,
      info = x.info,
      map = P.map | 0;
    let s01 = 0;
    if (map === 0) s01 = info.ext[0] > 1e-6 ? (I[o + 12] - info.lo[0]) / info.ext[0] : 0.5;
    else if (map === 1)
      s01 = clamp01(
        (info.front
          ? Math.hypot(I[o + 12] - info.mid[0], I[o + 13] - info.mid[1])
          : Math.hypot(I[o + 12] - info.mid[0], I[o + 14] - info.mid[2])) / x.maxR,
      );
    else if (map === 2) s01 = cnt > 1 ? idx / (cnt - 1) : 0;
    let v = map === 3 ? x.whole : bandLevel(x.a, x.lo, x.hi, s01);
    v = clamp01(clamp01((v - P.floor) / Math.max(0.05, 1 - P.floor)) * P.gain);
    // rises at once, falls back slowly
    const lv = x.lv;
    lv[gk] = Math.max(v, lv[gk] * x.decay);
    const L = lv[gk] * w;
    if (L <= 1e-4) return;
    if (P.rot) {
      turnInto(TMP, 0, P.rot * L * D2R, 0);
      turnLocal(I, o, TMP);
    }
    if (P.tall !== 1) stretchTall(I, o, mb.lo[1], 1 + L * (P.tall - 1));
    if (P.sc !== 1) scale3(I, o, Math.max(0, 1 + L * (P.sc - 1)));
    I[o + 13] += L * P.my;
    if (P.colamt > 0) for (let q = 0; q < 3; q++) A.icol[k * 3 + q] += (x.col[q] - A.icol[k * 3 + q]) * L * P.colamt;
    A.iglow[k] += L * P.glow;
  },
});

effector({
  type: 'g3efflook',
  label: 'Look-at effector',
  field: 0,
  desc: 'Turns every clone to face something: the camera, a point you set, your finger, or away from the middle of them all, so a wall of arrows or eyes follows you round. In a field only the clones it reaches turn, and those at its soft edge turn part of the way. Put a Cloner before it.',
  params: [
    G('Turns to face'),
    S('target', 'Face', ['The camera', 'A point', 'Your finger', 'Away from the middle'], 0),
    W(R('tx', 'Point left / right', -10, 10, 0), { target: [1] }),
    W(R('ty', 'Point down / up', -10, 10, 2), { target: [1] }),
    W(R('tz', 'Point back / front', -10, 10, 4), { target: [1] }),
    S('side', 'Which side of each clone points at it', ['Its top (the tip of a cone)', 'Its front'], 0),
    B('upright', 'Stay upright (only turn round)'),
    R('amt', 'Strength', 0, 1, 1),
  ],
  moving: P => [0, 2].includes(P.target | 0),
  begin(c, P, info) {
    const tg = P.target | 0,
      big = Math.max(info.ext[0], info.ext[1], info.ext[2], 1);
    let T = null,
      finger = false;
    if (tg === 0) {
      // the Camera node's eye, or where Render 3D's own camera stands as it circles (without one)
      const cam = info.scene.cam,
        r = 0.5 * Math.hypot(info.ext[0], info.ext[1], info.ext[2]) + 0.3;
      T = cam ? cam.eye : defaultCam({ lo: info.lo, hi: info.hi, c: info.mid, r }, c.t, 1, c.out.w / c.out.h).eye;
    } else if (tg === 1) T = [info.mid[0] + P.tx, info.mid[1] + P.ty, info.mid[2] + P.tz];
    else if (tg === 2) {
      // the finger on the clones' plane, brought out towards the viewer so the clones look up at it
      const [u, v] = followFinger(c);
      T = info.front
        ? [info.lo[0] + u * info.ext[0], info.lo[1] + v * info.ext[1], info.hi[2] + big * 0.6]
        : [info.lo[0] + u * info.ext[0], info.hi[1] + big * 0.6, info.hi[2] - v * info.ext[2]];
      finger = true;
    }
    return { T, mid: info.mid, finger };
  },
  per(x, A, k, w, idx, cnt, mb, P) {
    if (w <= 0) return;
    const I = A.inst,
      o = k * 16;
    let dx, dy, dz;
    if (x.T) ((dx = x.T[0] - I[o + 12]), (dy = x.T[1] - I[o + 13]), (dz = x.T[2] - I[o + 14]));
    else ((dx = I[o + 12] - x.mid[0]), (dy = I[o + 13] - x.mid[1]), (dz = I[o + 14] - x.mid[2]));
    if (P.upright) dy = 0;
    const l = Math.hypot(dx, dy, dz);
    if (l < 1e-6) return;
    ((dx /= l), (dy /= l), (dz /= l));
    const sx = Math.hypot(I[o], I[o + 1], I[o + 2]),
      sy = Math.hypot(I[o + 4], I[o + 5], I[o + 6]),
      sz = Math.hypot(I[o + 8], I[o + 9], I[o + 10]);
    if (sx < 1e-9 || sy < 1e-9 || sz < 1e-9) return;
    // the turn that points the chosen side along (dx, dy, dz), as three axes X, Y, Z
    let X, Y, Z;
    if ((P.side | 0) === 1) {
      Z = [dx, dy, dz];
      const up = Math.abs(dy) > 0.98 ? [0, 0, -1] : [0, 1, 0];
      X = norm([up[1] * Z[2] - up[2] * Z[1], up[2] * Z[0] - up[0] * Z[2], up[0] * Z[1] - up[1] * Z[0]]);
      Y = [Z[1] * X[2] - Z[2] * X[1], Z[2] * X[0] - Z[0] * X[2], Z[0] * X[1] - Z[1] * X[0]];
    } else {
      Y = [dx, dy, dz];
      const ref = Math.abs(dx) < 0.9 ? [1, 0, 0] : [0, 0, 1];
      Z = norm([ref[1] * Y[2] - ref[2] * Y[1], ref[2] * Y[0] - ref[0] * Y[2], ref[0] * Y[1] - ref[1] * Y[0]]);
      X = [Y[1] * Z[2] - Y[2] * Z[1], Y[2] * Z[0] - Y[0] * Z[2], Y[0] * Z[1] - Y[1] * Z[0]];
    }
    for (let q = 0; q < 3; q++) ((TMP[q] = X[q]), (TMP[4 + q] = Y[q]), (TMP[8 + q] = Z[q]));
    if (w >= 0.999) {
      for (let q = 0; q < 3; q++) ((I[o + q] = X[q] * sx), (I[o + 4 + q] = Y[q] * sy), (I[o + 8 + q] = Z[q] * sz));
      return;
    }
    // part of the way, at a field's soft edge
    quatOf(I, o, sx, sy, sz, QA);
    quatOf(TMP, 0, 1, 1, 1, QB);
    nlerp(QA, 0, QB, 0, w);
    setTurn(I, o, QA, 0, sx, sy, sz);
  },
});

// one value a spring's pull towards its target, over this frame in short steps so a slow frame stays steady
function spring(x, val, vel, i, target) {
  const k2 = x.om * x.om,
    kd = 2 * x.ze * x.om,
    h = x.h;
  for (let s = 0; s < x.steps; s++) {
    vel[i] += (k2 * (target - val[i]) - kd * vel[i]) * h;
    val[i] += vel[i] * h;
  }
}
effector({
  type: 'g3effdelay',
  label: 'Delay effector',
  desc: 'Makes the clones follow what the effectors before it do a little behind: easing in, or springing past and wobbling back, so a field passing through leaves a soft, bouncy wave instead of a hard jump. Put it after your other effectors.',
  params: [
    R('lag', 'Follows behind', 0, 0.98, 0.7),
    R('spring', 'Springs past and wobbles', 0, 1, 0.55),
    B('dpos', 'Movement', true),
    B('drot', 'Turning', true),
    B('dsize', 'Size', true),
    B('dcol', 'Colour and glow', true),
  ],
  moving: () => true,
  begin(c, P, info, dt) {
    const st = c.state,
      n = info.total;
    // each clone's own state: where it is and how fast it moves, its size and how fast that changes, its turn,
    // colour and glow
    if (!st.dl || st.dl.n !== n)
      st.dl = {
        n,
        fresh: true,
        p: new Float32Array(n * 3),
        v: new Float32Array(n * 3),
        s: new Float32Array(n * 3),
        sv: new Float32Array(n * 3),
        q: new Float32Array(n * 4),
        c: new Float32Array(n * 3),
        g: new Float32Array(n),
      };
    const om = 26 + (2.2 - 26) * P.lag,
      ze = 1 + (0.18 - 1) * P.spring,
      steps = Math.max(1, Math.ceil(dt * 120));
    const x = { dl: st.dl, om, ze, h: dt / steps, steps, ease: 1 - Math.exp(-om * dt * 0.9), fresh: st.dl.fresh };
    st.dl.fresh = false;
    return x;
  },
  per(x, A, k, w, idx, cnt, mb, P, gk) {
    const I = A.inst,
      o = k * 16,
      D = x.dl,
      p3 = gk * 3;
    const sx = Math.hypot(I[o], I[o + 1], I[o + 2]),
      sy = Math.hypot(I[o + 4], I[o + 5], I[o + 6]),
      sz = Math.hypot(I[o + 8], I[o + 9], I[o + 10]),
      turned = sx > 1e-9 && sy > 1e-9 && sz > 1e-9;
    if (turned) quatOf(I, o, sx, sy, sz, QB);
    if (x.fresh) {
      for (let q = 0; q < 3; q++) ((D.p[p3 + q] = I[o + 12 + q]), (D.v[p3 + q] = 0), (D.sv[p3 + q] = 0), (D.c[p3 + q] = A.icol[k * 3 + q]));
      ((D.s[p3] = sx), (D.s[p3 + 1] = sy), (D.s[p3 + 2] = sz));
      if (turned) for (let q = 0; q < 4; q++) D.q[gk * 4 + q] = QB[q];
      else ((D.q[gk * 4] = D.q[gk * 4 + 1] = D.q[gk * 4 + 2] = 0), (D.q[gk * 4 + 3] = 1));
      D.g[gk] = A.iglow[k];
      return;
    }
    // a spring pulls each value towards where the effectors before put it
    if (P.dpos) for (let q = 0; q < 3; q++) spring(x, D.p, D.v, p3 + q, I[o + 12 + q]);
    else for (let q = 0; q < 3; q++) ((D.p[p3 + q] = I[o + 12 + q]), (D.v[p3 + q] = 0));
    if (P.dsize) (spring(x, D.s, D.sv, p3, sx), spring(x, D.s, D.sv, p3 + 1, sy), spring(x, D.s, D.sv, p3 + 2, sz));
    else ((D.s[p3] = sx), (D.s[p3 + 1] = sy), (D.s[p3 + 2] = sz), D.sv.fill(0, p3, p3 + 3));
    if (turned) {
      if (P.drot) nlerp(D.q, gk * 4, QB, 0, x.ease);
      else for (let q = 0; q < 4; q++) D.q[gk * 4 + q] = QB[q];
    }
    if (P.dcol) {
      for (let q = 0; q < 3; q++) D.c[p3 + q] += (A.icol[k * 3 + q] - D.c[p3 + q]) * x.ease;
      D.g[gk] += (A.iglow[k] - D.g[gk]) * x.ease;
    } else {
      for (let q = 0; q < 3; q++) D.c[p3 + q] = A.icol[k * 3 + q];
      D.g[gk] = A.iglow[k];
    }
    // the clone as it is now, a little behind
    setTurn(I, o, D.q, gk * 4, Math.max(0, D.s[p3]), Math.max(0, D.s[p3 + 1]), Math.max(0, D.s[p3 + 2]));
    for (let q = 0; q < 3; q++) ((I[o + 12 + q] = D.p[p3 + q]), (A.icol[k * 3 + q] = D.c[p3 + q]));
    A.iglow[k] = Math.max(0, D.g[gk]);
  },
});
