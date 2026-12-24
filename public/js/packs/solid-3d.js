// Solid things. Cut & combine: one 3D shape cut out of another, joined to it, or only what they share (a Boolean SOP).
// Fall & collide: objects that drop, tumble, stack and knock into each other (a Bullet Solver).
import { R, S, C, B, G, W } from '../kit.js';
import { freeSceneTargets } from '../r3d.js';
import { I4, mul, apply, applyDir, hexRGB, makeMesh, box, sphere, emptyScene, sceneOf } from '../geo/core.js';
import { drawScene } from '../geo/render.js';
import { popStatus, bumpPopStatus } from '../pops/core.js';
import { stepTime, restarted, fingerOn } from './cloth-3d.js';

export const SOLID3D_NODES = [];
const add = d => SOLID3D_NODES.push({ cat: 'geo', depth: true, optionalInput: true, dispose: (st, e) => freeSceneTargets(e, st), ...d });
function note(c, key) {
  const was = popStatus.get(c.node);
  if ((was?.note || '') === (key || '') && !was?.demo) return;
  popStatus.set(c.node, { demo: false, note: key || '' });
  bumpPopStatus();
}
function show(c, scene) {
  c.out.geo = scene;
  drawScene(c, scene, { quick: true });
}
const matOf = hex => ({ kind: 0, col: hexRGB(hex), rough: 0.35, metal: 0, emit: 0 });
const solid = it => it.mesh && !it.vol && !it.mesh.open;

// ------------------------------------------------------------------------------------------------ cut & combine
// Each triangle is split only where a triangle of the other shape crosses it, then every piece is kept or dropped by
// whether its middle is inside the other shape.
const MAX_TRIS = 40000;
// every triangle of a scene in one list, in the scene's own space: 24 numbers each (3 points of place, normal, UV)
function soupOf(items, shift = 0) {
  const T = [],
    of = [],
    em = [];
  items.forEach((it, q) => {
    const m = it.mesh,
      n = it.inst ? Math.min(400, it.inst.length / 16) : 1;
    for (let j = 0; j < n; j++) {
      const M = it.inst ? mul(it.xf, it.inst.subarray(j * 16, j * 16 + 16)) : it.xf;
      if (T.length + m.idx.length / 3 > MAX_TRIS) return;
      for (let i = 0; i < m.idx.length; i += 3) {
        const t = [];
        for (let k = 0; k < 3; k++) {
          const a = m.idx[i + k],
            p = apply(M, [m.pos[a * 3], m.pos[a * 3 + 1], m.pos[a * 3 + 2]]),
            d = applyDir(M, [m.nrm[a * 3], m.nrm[a * 3 + 1], m.nrm[a * 3 + 2]]),
            l = Math.hypot(d[0], d[1], d[2]) || 1;
          // a hair out of line, so two faces lying exactly on each other still have an inside and an outside
          t.push(p[0] + shift, p[1] + shift * 0.73, p[2] + shift * 0.41, d[0] / l, d[1] / l, d[2] / l, m.uv[a * 2], m.uv[a * 2 + 1]);
        }
        T.push(t);
        of.push(q);
        em.push(m.em ? m.em[i / 3] : 7);
      }
    }
  });
  return { T, of, em, full: T.length >= MAX_TRIS - 1 };
}
const faceN = t => {
  const ux = t[8] - t[0],
    uy = t[9] - t[1],
    uz = t[10] - t[2],
    vx = t[16] - t[0],
    vy = t[17] - t[1],
    vz = t[18] - t[2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
};
// triangles sorted into columns running along x, so one is asked only about the few beside it
function columns(T) {
  const lo = [Infinity, Infinity],
    hi = [-Infinity, -Infinity];
  const boxes = T.map(t => {
    const b = [
      Math.min(t[0], t[8], t[16]),
      Math.min(t[1], t[9], t[17]),
      Math.min(t[2], t[10], t[18]),
      Math.max(t[0], t[8], t[16]),
      Math.max(t[1], t[9], t[17]),
      Math.max(t[2], t[10], t[18]),
    ];
    lo[0] = Math.min(lo[0], b[1]);
    lo[1] = Math.min(lo[1], b[2]);
    hi[0] = Math.max(hi[0], b[4]);
    hi[1] = Math.max(hi[1], b[5]);
    return b;
  });
  const N = Math.max(1, Math.min(72, Math.ceil(Math.sqrt(T.length / 2)))),
    cell = [(hi[0] - lo[0]) / N || 1, (hi[1] - lo[1]) / N || 1],
    grid = Array.from({ length: N * N }, () => []),
    at = (v, k) => Math.max(0, Math.min(N - 1, Math.floor((v - lo[k]) / cell[k])));
  boxes.forEach((b, i) => {
    for (let y = at(b[1], 0); y <= at(b[4], 0); y++) for (let z = at(b[2], 1); z <= at(b[5], 1); z++) grid[y * N + z].push(i);
  });
  return { T, boxes, lo, hi, N, at, grid, N3: T.map(faceN), seen: new Int32Array(T.length), tick: 0 };
}
// how many times round a point the shape goes: above 0 is inside (works for shapes that overlap each other)
function inside(g, x, y, z) {
  y += 1.31e-5;
  z += 0.77e-5;
  if (y < g.lo[0] || y > g.hi[0] || z < g.lo[1] || z > g.hi[1]) return false;
  let n = 0;
  for (const i of g.grid[g.at(y, 0) * g.N + g.at(z, 1)]) {
    const t = g.T[i],
      b = g.boxes[i];
    if (b[3] < x || y < b[1] || y > b[4] || z < b[2] || z > b[5]) continue;
    const d = g.N3[i],
      e0 = (t[9] - t[1]) * (z - t[2]) - (t[10] - t[2]) * (y - t[1]),
      e1 = (t[17] - t[9]) * (z - t[10]) - (t[18] - t[10]) * (y - t[9]),
      e2 = (t[1] - t[17]) * (z - t[18]) - (t[2] - t[18]) * (y - t[17]);
    if (!((e0 >= 0 && e1 >= 0 && e2 >= 0) || (e0 <= 0 && e1 <= 0 && e2 <= 0)) || Math.abs(d[0]) < 1e-14) continue;
    const hit = t[0] - (d[1] * (y - t[1]) + d[2] * (z - t[2])) / d[0];
    if (hit > x) n += d[0] > 0 ? 1 : -1;
  }
  return n > 0;
}
const EPS = 1e-6;
// a flat piece cut in two by a plane; either side may be empty
function split(poly, n, w) {
  const front = [],
    back = [];
  const d = poly.map(v => n[0] * v[0] + n[1] * v[1] + n[2] * v[2] - w);
  for (let i = 0; i < poly.length; i++) {
    const j = (i + 1) % poly.length,
      a = poly[i],
      b = poly[j];
    if (d[i] >= -EPS) front.push(a);
    if (d[i] <= EPS) back.push(a);
    if ((d[i] > EPS && d[j] < -EPS) || (d[i] < -EPS && d[j] > EPS)) {
      const k = d[i] / (d[i] - d[j]),
        v = a.map((q, m) => q + (b[m] - q) * k);
      front.push(v);
      back.push(v);
    }
  }
  return [front, back];
}
// does triangle t (with its unnormalised normal) really pass through this piece?
function crosses(poly, t, n) {
  const w = n[0] * t[0] + n[1] * t[1] + n[2] * t[2];
  let up = false,
    down = false;
  for (const v of poly) {
    const d = n[0] * v[0] + n[1] * v[1] + n[2] * v[2] - w;
    if (d > EPS) up = true;
    else if (d < -EPS) down = true;
  }
  if (!up || !down) return false;
  // and is the piece not wholly outside one of its edges
  for (let k = 0; k < 3; k++) {
    const a = k * 8,
      b = ((k + 1) % 3) * 8,
      ex = t[b] - t[a],
      ey = t[b + 1] - t[a + 1],
      ez = t[b + 2] - t[a + 2],
      px = ey * n[2] - ez * n[1],
      py = ez * n[0] - ex * n[2],
      pz = ex * n[1] - ey * n[0];
    if (poly.every(v => px * (v[0] - t[a]) + py * (v[1] - t[a + 1]) + pz * (v[2] - t[a + 2]) >= -EPS)) return false;
  }
  return true;
}
// the pieces of one shape that are inside (or outside) the other, gathered by the object they came from
function keep(S, g, wantIn, flip, n) {
  const out = Array.from({ length: n }, () => ({ pos: [], nrm: [], uv: [], idx: [], em: [] }));
  S.T.forEach((t, i) => {
    let pieces = [[t.slice(0, 8), t.slice(8, 16), t.slice(16, 24)]],
      cut = false;
    const bx = [Math.min(t[0], t[8], t[16]), Math.min(t[1], t[9], t[17]), Math.min(t[2], t[10], t[18])],
      cx = [Math.max(t[0], t[8], t[16]), Math.max(t[1], t[9], t[17]), Math.max(t[2], t[10], t[18])];
    if (cx[1] >= g.lo[0] && bx[1] <= g.hi[0] && cx[2] >= g.lo[1] && bx[2] <= g.hi[1]) {
      const tick = ++g.tick;
      for (let y = g.at(bx[1], 0); y <= g.at(cx[1], 0); y++)
        for (let z = g.at(bx[2], 1); z <= g.at(cx[2], 1); z++)
          for (const j of g.grid[y * g.N + z]) {
            if (g.seen[j] === tick) continue;
            g.seen[j] = tick;
            const b = g.boxes[j];
            if (b[0] > cx[0] || b[3] < bx[0] || b[1] > cx[1] || b[4] < bx[1] || b[2] > cx[2] || b[5] < bx[2]) continue;
            const q = g.T[j],
              nn = g.N3[j],
              l = Math.hypot(nn[0], nn[1], nn[2]);
            if (l < 1e-12) continue;
            const u = [nn[0] / l, nn[1] / l, nn[2] / l];
            if (pieces.length > 400) break;
            const next = [];
            for (const p of pieces) {
              if (!crosses(p, q, u)) {
                next.push(p);
                continue;
              }
              cut = true;
              for (const h of split(p, u, u[0] * q[0] + u[1] * q[1] + u[2] * q[2])) if (h.length > 2) next.push(h);
            }
            pieces = next;
          }
    }
    const o = out[S.of[i]],
      s = flip ? -1 : 1;
    for (const p of pieces) {
      let x = 0,
        y = 0,
        z = 0;
      for (const v of p) {
        x += v[0];
        y += v[1];
        z += v[2];
      }
      if (inside(g, x / p.length, y / p.length, z / p.length) !== wantIn) continue;
      const base = o.pos.length / 3;
      for (const v of p) {
        o.pos.push(v[0], v[1], v[2]);
        o.nrm.push(v[3] * s, v[4] * s, v[5] * s);
        o.uv.push(v[6], v[7]);
      }
      for (let k = 1; k < p.length - 1; k++) {
        o.idx.push(base, base + k, base + k + 1);
        o.em.push(cut ? 2 : S.em[i]);
      }
    }
  });
  return out;
}
const meshOf = o =>
  o.idx.length
    ? makeMesh(new Float32Array(o.pos), new Float32Array(o.nrm), new Float32Array(o.uv), new Uint32Array(o.idx), Uint8Array.from(o.em))
    : null;
const OPS = ['Cut the second out of the first', 'Join them into one', 'Only where they overlap', 'Cut each out of the other'];
const keyOf = its =>
  its
    .map(it => {
      let h = 0;
      if (it.inst) for (let i = 0; i < Math.min(6400, it.inst.length); i++) h = (h * 31 + Math.round(it.inst[i] * 2000)) | 0;
      return it.mesh.id + ':' + Array.from(it.xf, v => Math.round(v * 5000)).join(',') + ':' + (it.inst ? it.inst.length + '/' + h : '');
    })
    .join('|');
const demoA = () => [{ mesh: box(1.5, 1.5, 1.5), xf: I4(), mat: matOf('#c4c8d0') }];
const demoB = () => [{ mesh: sphere(0.97, 40), xf: I4(), mat: matOf('#ff5d3a') }];
const SOLID_NOTES = {
  flat: 'Needs solid shapes: a picture or a flat grid has no inside to cut',
  big: 'Very detailed shapes: only the first part of them was cut',
  many: 'Only the first 300 objects fall',
};
add({
  type: 'g3bool',
  label: 'Cut & combine 3D',
  inputs: 2,
  inputNames: ['the shape to keep', 'the shape that cuts it'],
  geoIn: [0, 1],
  notes: SOLID_NOTES,
  desc: 'Cuts one solid 3D shape out of another, joins two into one, or keeps only the part they share, like a Boolean SOP. Move or turn the second shape with a Transform 3D and the cut follows. With nothing plugged in it shows a cube with a ball cut out of it.',
  params: [
    S('op', 'What to do', OPS, 0),
    S('mat', 'The cut faces look like', ['The shape that made the cut', 'The rest of the shape', 'Their own colour'], 0),
    W(C('col', 'Colour of the cut', '#ff5d3a'), { mat: [2] }),
    W(R('glow', 'Cut glows', 0, 4, 0, 0.05), { mat: [2] }),
    B('ghost', 'Show the cutter as wires', false),
  ],
  presets: [
    { n: 'Cut out', p: { op: 0 } },
    { n: 'Glowing cut', p: { op: 0, mat: 2, col: '#ff3a8c', glow: 2.2 } },
    { n: 'Overlap only', p: { op: 2 } },
    { n: 'Join', p: { op: 1 } },
  ],
  render(c) {
    const st = c.state,
      P = c.P,
      g = sceneOf(c.ins[0]),
      h = sceneOf(c.ins[1]);
    st.a ||= demoA();
    st.b ||= demoB();
    const all = g ? g.items : st.a,
      A = all.filter(solid),
      B2 = (h ? h.items : st.b).filter(solid),
      op = P.op | 0;
    if (!A.length || !B2.length) {
      note(c, (g && !A.length) || (h && !B2.length) ? 'flat' : '');
      return show(c, { ...emptyScene(), ...(g || {}), items: all });
    }
    const key = op + '#' + keyOf(A) + '#' + keyOf(B2);
    if (st.key !== key) {
      st.key = key;
      const sa = soupOf(A),
        sb = soupOf(B2, 1.7e-4),
        ga = columns(sa.T),
        gb = columns(sb.T);
      st.big = sa.full || sb.full;
      const a = keep(sa, gb, op === 2, false, A.length),
        b = keep(sb, ga, op === 0 || op === 2, op === 0, B2.length);
      if (op === 3) {
        // each loses what the other covers: both outsides, and both insides turned round
        const a2 = keep(sa, gb, true, true, A.length),
          b2 = keep(sb, ga, true, true, B2.length);
        st.extra = [...a2.map(meshOf), ...b2.map(meshOf)];
      } else st.extra = [];
      st.ma = a.map(meshOf);
      st.mb = b.map(meshOf);
      const nm = 'n' + c.node.id + ':b';
      [...st.ma, ...st.mb, ...st.extra].forEach((m, i) => m && (m.slot = nm + i));
    }
    note(c, st.big ? 'big' : '');
    const own = { ...matOf(P.col), emit: P.glow, kind: P.glow > 0.02 ? 2 : 0 },
      face = it => (P.mat === 2 ? own : P.mat === 1 ? A[0].mat : it.mat),
      put = (it, mesh, mat) =>
        mesh && { ...it, mesh, mat, xf: I4(), inst: null, icol: null, iglow: null, cid: null, ibox: null, frame: null };
    const items = [
      ...all.filter(it => !solid(it)),
      ...A.map((it, i) => put(it, st.ma[i], it.mat)),
      ...B2.map((it, i) => put(it, st.mb[i], face(it))),
      ...st.extra.map((m, i) => put(i < A.length ? A[i] : B2[i - A.length], m, face(i < A.length ? B2[0] : B2[i - A.length]))),
    ].filter(Boolean);
    if (P.ghost) for (const it of B2) items.push({ ...it, mat: { ...it.mat, kind: 5, emit: 1 } });
    show(c, { ...emptyScene(), ...(g || {}), items });
  },
});

// ------------------------------------------------------------------------------------------------ fall & collide
const MAX_BODIES = 300;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
// q (x, y, z, w) as three axes
function axes(b) {
  const [x, y, z, w] = b.q;
  b.A = [
    [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)],
    [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)],
    [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)],
  ];
}
function quatOf(X, Y, Z) {
  const t = X[0] + Y[1] + Z[2];
  let q;
  if (t > 0) {
    const s = Math.sqrt(t + 1) * 2;
    q = [(Y[2] - Z[1]) / s, (Z[0] - X[2]) / s, (X[1] - Y[0]) / s, s / 4];
  } else if (X[0] > Y[1] && X[0] > Z[2]) {
    const s = Math.sqrt(1 + X[0] - Y[1] - Z[2]) * 2;
    q = [s / 4, (Y[0] + X[1]) / s, (Z[0] + X[2]) / s, (Y[2] - Z[1]) / s];
  } else if (Y[1] > Z[2]) {
    const s = Math.sqrt(1 + Y[1] - X[0] - Z[2]) * 2;
    q = [(Y[0] + X[1]) / s, s / 4, (Z[1] + Y[2]) / s, (Z[0] - X[2]) / s];
  } else {
    const s = Math.sqrt(1 + Z[2] - X[0] - Y[1]) * 2;
    q = [(Z[0] + X[2]) / s, (Z[1] + Y[2]) / s, s / 4, (X[1] - Y[0]) / s];
  }
  const l = Math.hypot(...q) || 1;
  return q.map(v => v / l);
}
// one object as a body: where it is, how it is turned, and the box or ball it knocks into things with
function bodyOf(M, m, mode, still) {
  const cols = [0, 4, 8].map(k => [M[k], M[k + 1], M[k + 2]]),
    s = cols.map(v => Math.max(1e-5, Math.hypot(...v))),
    ax = cols.map((v, k) => v.map(q => q / s[k])),
    b0 = m.bounds;
  // mirrored: turn one axis back, and keep the mirror in its size
  const mir = dot(cross(ax[0], ax[1]), ax[2]) < 0 ? -1 : 1;
  ax[2] = ax[2].map(v => v * mir);
  const h = [0, 1, 2].map(k => Math.max(0.004, ((b0.hi[k] - b0.lo[k]) / 2) * s[k])),
    mid = [0, 1, 2].map(k => (b0.hi[k] + b0.lo[k]) / 2),
    big = Math.max(...h),
    ball = mode === 2 || (mode === 0 && Math.min(...h) > big * 0.8 && b0.r * Math.max(...s) < big * 1.25),
    vol = 8 * h[0] * h[1] * h[2],
    im = still ? 0 : 1 / Math.max(1e-5, vol);
  const I = ball
    ? [0, 0, 0].map(() => 0.4 * big * big)
    : [h[1] ** 2 + h[2] ** 2, h[0] ** 2 + h[2] ** 2, h[0] ** 2 + h[1] ** 2].map(v => v / 3);
  const b = {
    p: apply(M, mid),
    q: quatOf(...ax),
    v: [0, 0, 0],
    w: [0, 0, 0],
    h,
    r: ball ? big : 0,
    R: ball ? big : Math.hypot(...h),
    im,
    iI: I.map(v => (still ? 0 : im / v)),
    s: [s[0], s[1], s[2] * mir],
    mid,
    still,
    calm: 0,
  };
  axes(b);
  return b;
}
const matrixOf = (b, out, o) => {
  const { A, s, p, mid } = b;
  for (let k = 0; k < 3; k++) {
    for (let j = 0; j < 3; j++) out[o + k * 4 + j] = A[k][j] * s[k];
    out[o + k * 4 + 3] = 0;
  }
  for (let j = 0; j < 3; j++) out[o + 12 + j] = p[j] - (out[o + j] * mid[0] + out[o + 4 + j] * mid[1] + out[o + 8 + j] * mid[2]);
  out[o + 15] = 1;
};
const toLocal = (b, v) => [dot(v, b.A[0]), dot(v, b.A[1]), dot(v, b.A[2])];
const toWorld = (b, v) => [0, 1, 2].map(k => b.A[0][k] * v[0] + b.A[1][k] * v[1] + b.A[2][k] * v[2]);
// inverse inertia times a vector, in the world
const spin = (b, t) => {
  const l = toLocal(b, t);
  return toWorld(b, [l[0] * b.iI[0], l[1] * b.iI[1], l[2] * b.iI[2]]);
};
const corner = (b, i, f = 1) => {
  const h = b.h,
    v = toWorld(b, [i & 1 ? h[0] : -h[0], i & 2 ? h[1] : -h[1], i & 4 ? h[2] : -h[2]]);
  return [b.p[0] + v[0] * f, b.p[1] + v[1] * f, b.p[2] + v[2] * f];
};
const reach = (b, n) => Math.abs(dot(b.A[0], n)) * b.h[0] + Math.abs(dot(b.A[1], n)) * b.h[1] + Math.abs(dot(b.A[2], n)) * b.h[2];
const holds = (b, p, e) => {
  const l = toLocal(b, sub(p, b.p));
  return Math.abs(l[0]) <= b.h[0] + e && Math.abs(l[1]) <= b.h[1] + e && Math.abs(l[2]) <= b.h[2] + e;
};
// where two bodies touch: points on each, and the way (n, from b towards a) to push them apart
function touch(a, b, out) {
  const d = sub(a.p, b.p),
    L2 = dot(d, d);
  if (L2 > (a.R + b.R) ** 2) return;
  if (a.r && b.r) {
    const L = Math.sqrt(L2),
      n = L > 1e-6 ? d.map(v => v / L) : [0, 1, 0];
    if (L < a.r + b.r) out.push({ a, b, n, pa: a.p.map((v, k) => v - n[k] * a.r), pb: b.p.map((v, k) => v + n[k] * b.r) });
    return;
  }
  if (a.r || b.r) {
    const [ball, bx] = a.r ? [a, b] : [b, a],
      l = toLocal(bx, sub(ball.p, bx.p)),
      q = l.map((v, k) => Math.max(-bx.h[k], Math.min(bx.h[k], v)));
    let nl = sub(l, q),
      D = Math.hypot(...nl);
    if (D >= ball.r) return;
    if (D < 1e-6) {
      // its middle is inside the box: out through the nearest face
      let k = 0;
      for (let j = 1; j < 3; j++) if (bx.h[j] - Math.abs(l[j]) < bx.h[k] - Math.abs(l[k])) k = j;
      nl = [0, 0, 0];
      nl[k] = l[k] < 0 ? -1 : 1;
      q[k] = nl[k] * bx.h[k];
      D = 1;
    }
    const n = toWorld(
        bx,
        nl.map(v => v / D),
      ),
      on = toWorld(bx, q).map((v, k) => v + bx.p[k]),
      deep = ball.p.map((v, k) => v - n[k] * ball.r);
    out.push(ball === a ? { a, b, n, pa: deep, pb: on } : { a, b, n: n.map(v => -v), pa: on, pb: deep });
    return;
  }
  // two boxes: the direction they overlap least in
  let best = Infinity,
    n = null;
  const tryAxis = (x, bias) => {
    const l = Math.hypot(...x);
    if (l < 1e-4) return true;
    const u = x.map(v => v / l),
      c = dot(d, u),
      o = reach(a, u) + reach(b, u) - Math.abs(c);
    if (o <= 0) return false;
    if (o * bias < best) {
      best = o * bias;
      n = c < 0 ? u.map(v => -v) : u;
    }
    return true;
  };
  for (let i = 0; i < 3; i++) if (!tryAxis(a.A[i], 1) || !tryAxis(b.A[i], 1)) return;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (!tryAxis(cross(a.A[i], b.A[j]), 1.06)) return;
  const top = dot(b.p, n) + reach(b, n), // b's face towards a
    low = dot(a.p, n) - reach(a, n),
    e = 0.004 * (a.R + b.R),
    from = out.length;
  const point = (p, ofA) => {
    const k = dot(p, n);
    if (ofA ? k < top && holds(b, p, e) : k > low && holds(a, p, e))
      out.push(
        ofA ? { a, b, n, pa: p, pb: p.map((v, j) => v + n[j] * (top - k)) } : { a, b, n, pa: p.map((v, j) => v - n[j] * (k - low)), pb: p },
      );
  };
  for (let i = 0; i < 8; i++) point(corner(a, i), true);
  for (let i = 0; i < 8; i++) point(corner(b, i), false);
  if (out.length - from < 2)
    // crossed like planks: points along the edges
    for (const [o, ofA] of [
      [a, true],
      [b, false],
    ])
      for (let i = 0; i < 8; i++)
        for (const bit of [1, 2, 4])
          if (!(i & bit)) {
            const p = corner(o, i),
              r = corner(o, i | bit);
            for (const f of [0.2, 0.4, 0.6, 0.8])
              point(
                p.map((v, k) => v + (r[k] - v) * f),
                ofA,
              );
          }
}
const FAR = {
  im: 0,
  iI: [0, 0, 0],
  p: [0, 0, 0],
  v: [0, 0, 0],
  w: [0, 0, 0],
  A: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  still: true,
};
function plane(a, n, w, out) {
  if (dot(a.p, n) - a.R > w) return;
  const put = p => {
    const k = dot(p, n);
    if (k < w) out.push({ a, b: FAR, n, pa: p, pb: p.map((v, j) => v + n[j] * (w - k)) });
  };
  if (a.r) put(a.p.map((v, k) => v - n[k] * a.r));
  else for (let i = 0; i < 8; i++) put(corner(a, i));
}
function turn(b, w) {
  const [x, y, z, s] = b.q,
    q = [
      x + 0.5 * (w[0] * s + w[1] * z - w[2] * y),
      y + 0.5 * (w[1] * s + w[2] * x - w[0] * z),
      z + 0.5 * (w[2] * s + w[0] * y - w[1] * x),
      s - 0.5 * (w[0] * x + w[1] * y + w[2] * z),
    ],
    l = Math.hypot(...q) || 1;
  b.q = q.map(v => v / l);
  axes(b);
}
const velAt = (b, r) => {
  const c = cross(b.w, r);
  return [b.v[0] + c[0], b.v[1] + c[1], b.v[2] + c[2]];
};
function push(b, r, j, sign) {
  if (!b.im) return;
  const t = spin(b, cross(r, j));
  for (let k = 0; k < 3; k++) {
    b.v[k] += sign * j[k] * b.im;
    b.w[k] += sign * t[k];
  }
}
// One small step: speed up by gravity, find the touching points, take out the speed that runs things into each other
// (with bounce and grip), move, then ease apart whatever still overlaps.
function stepBodies(L, pairs, h, o) {
  for (const b of L) if (b.im && b.go) for (let k = 0; k < 3; k++) b.v[k] += o.g[k] * h;
  const K = [];
  for (const [a, b] of pairs) if ((a.im && a.go) || (b.im && b.go)) touch(a, b, K);
  for (const b of L) if (b.im && b.go) for (const [n, w] of o.planes) plane(b, n, w, K);
  for (const c of K) {
    c.ra = sub(c.pa, c.a.p);
    c.rb = sub(c.pb, c.b.p);
    c.depth = dot(sub(c.pb, c.pa), c.n);
    const ia = spin(c.a, cross(c.ra, c.n)),
      ib = spin(c.b, cross(c.rb, c.n));
    c.m = 1 / (c.a.im + c.b.im + dot(cross(ia, c.ra), c.n) + dot(cross(ib, c.rb), c.n) || 1);
    const vn = dot(sub(velAt(c.a, c.ra), velAt(c.b, c.rb)), c.n);
    c.want = vn < -o.rest ? -o.bounce * vn : 0;
    c.j = 0;
  }
  for (let it = 0; it < 6; it++)
    for (const c of K) {
      let v = sub(velAt(c.a, c.ra), velAt(c.b, c.rb));
      const vn = dot(v, c.n),
        was = c.j;
      c.j = Math.max(0, was + (c.want - vn) * c.m);
      const dj = c.j - was;
      if (dj) {
        const J = c.n.map(q => q * dj);
        push(c.a, c.ra, J, 1);
        push(c.b, c.rb, J, -1);
        v = sub(velAt(c.a, c.ra), velAt(c.b, c.rb));
      }
      if (o.grip > 0 && c.j > 0) {
        const n1 = dot(v, c.n),
          tv = v.map((q, k) => q - c.n[k] * n1),
          l = Math.hypot(...tv);
        if (l > 1e-5) {
          const u = tv.map(q => q / l),
            m =
              1 / (c.a.im + c.b.im + dot(cross(spin(c.a, cross(c.ra, u)), c.ra), u) + dot(cross(spin(c.b, cross(c.rb, u)), c.rb), u) || 1),
            f = Math.min(l * m, (o.grip * c.j) / 2),
            J = u.map(q => -q * f);
          push(c.a, c.ra, J, 1);
          push(c.b, c.rb, J, -1);
        }
      }
    }
  // balls slow down as they roll instead of rolling away for ever
  for (const c of K) for (const b of [c.a, c.b]) if (b.im && b.r) for (let k = 0; k < 3; k++) b.w[k] *= 1 - Math.min(0.5, 1.6 * o.grip * h);
  const air = Math.pow(1 - o.air * 0.6, h);
  for (const b of L) {
    if (!b.im || !b.go) continue;
    for (let k = 0; k < 3; k++) {
      b.v[k] *= air;
      b.w[k] *= air;
    }
    // things that have come to rest stay there instead of creeping
    const e = Math.hypot(...b.v) + Math.hypot(...b.w) * b.R;
    b.calm = e < o.rest * 0.6 ? b.calm + h : 0;
    if (b.calm > 0.4)
      for (let k = 0; k < 3; k++) {
        b.v[k] *= 0.8;
        b.w[k] *= 0.8;
      }
    for (let k = 0; k < 3; k++) b.p[k] += b.v[k] * h;
    turn(
      b,
      b.w.map(v => v * h),
    );
  }
  for (const c of K) {
    const d = c.depth - o.slop;
    if (d <= 0) continue;
    const s = Math.min(d * 0.25, 0.05) * c.m,
      J = c.n.map(q => q * s);
    for (const [b, r, sg] of [
      [c.a, c.ra, 1],
      [c.b, c.rb, -1],
    ]) {
      if (!b.im || !b.go) continue;
      for (let k = 0; k < 3; k++) b.p[k] += sg * J[k] * b.im;
      turn(
        b,
        spin(b, cross(r, J)).map(v => v * sg),
      );
    }
  }
}
// what falls when nothing is plugged in: a loose heap of blocks and balls
const HEAP = () => {
  const cube = box(0.42, 0.42, 0.42),
    ball = sphere(0.25, 24),
    cols = ['#ff5d3a', '#d4ff3a', '#8f7bff', '#f2f0e8'];
  return Array.from({ length: 28 }, (_, i) => {
    const a = i * 1.571 + Math.floor(i / 4) * 0.6,
      r = 0.42 + (i % 3) * 0.08,
      m = I4(),
      t = i * 1.7;
    m[0] = m[10] = Math.cos(t);
    m[8] = Math.sin(t);
    m[2] = -Math.sin(t);
    m[12] = Math.cos(a) * r;
    m[13] = 0.6 + Math.floor(i / 4) * 0.56;
    m[14] = Math.sin(a) * r;
    return { mesh: i % 3 ? cube : ball, xf: m, mat: { ...matOf(cols[i % 4]), rough: 0.4 } };
  });
};
const START = ['All at once', 'One after another', 'Thrown outwards'];
add({
  type: 'g3fall',
  label: 'Fall & collide',
  shelf: 'sopphys',
  inputs: 2,
  inputNames: ['things that fall (a Cloner, several shapes)', 'things that stay put (optional)'],
  geoIn: [0, 1],
  notes: SOLID_NOTES,
  desc: 'Real physics: every object, and every copy a Cloner made, drops, tumbles, bounces off the others and piles up on the floor. Plug ramps, shelves or a bowl of blocks into the second port for them to land on. Wire a beat into Jump and the pile jumps to the music. Drag them about with a finger. Like a Bullet Solver.',
  params: [
    G('Start'),
    S('start', 'They are let go', START, 0),
    W(R('gap', 'Time between each', 0.02, 1, 0.12, 0.01, 's'), { start: [1] }),
    W(R('blast', 'How hard they are thrown', 0.5, 12, 4, 0.1), { start: [2] }),
    R('twist', 'Tumble at the start', 0, 10, 1, 0.1),
    B('restart', 'Start again'),
    R('every', 'Start again every (s, 0 = never)', 0, 30, 0, 0.5),
    G('Physics'),
    R('weight', 'Gravity', -2, 3, 1),
    R('side', 'Gravity pulls sideways', -1, 1, 0),
    R('bounce', 'Bounce', 0, 0.95, 0.3),
    R('grip', 'Grip (0 = ice)', 0, 1.5, 0.6),
    R('air', 'Air slows them', 0, 1, 0.08),
    R('speed', 'Time speed', 0, 2, 1),
    S('shape', 'They knock into things as', ['Whatever fits best', 'Boxes', 'Balls'], 0),
    G('Move them'),
    R('jump', 'Jump (wire a beat here)', 0, 1, 0),
    R('kick', 'How high they jump', 0.5, 10, 3.5, 0.1),
    B('grab', 'Drag them with your finger', true),
    G('Room'),
    B('floor', 'Floor', true),
    W(R('drop', 'Floor is this far below them', 0, 6, 1.2, 0.05), { floor: [true] }),
    B('walls', 'Walls round them', false),
    W(R('room', 'Room size', 0.5, 8, 2, 0.05), { walls: [true] }),
  ],
  presets: [
    { n: 'Drop and pile up', p: {} },
    { n: 'Rain into a box', p: { start: 1, gap: 0.1, walls: true, room: 1.2 } },
    { n: 'Explosion', p: { start: 2, blast: 7, twist: 6, drop: 0.6 } },
    { n: 'Zero gravity', p: { weight: 0, start: 2, blast: 1.2, walls: true, room: 2.4, bounce: 0.9, air: 0 } },
    { n: 'Super bouncy', p: { bounce: 0.88, walls: true, room: 1.8 } },
  ],
  render(c) {
    const st = c.state,
      P = c.P,
      g = sceneOf(c.ins[0]),
      dt = stepTime(c);
    st.heap ||= g ? null : HEAP();
    const src = g ? g.items : (st.heap ||= HEAP()),
      still = (sceneOf(c.ins[1])?.items || []).filter(it => it.mesh && !it.vol),
      mode = P.shape | 0;
    const key = mode + '|' + src.map(it => (it.mesh ? it.mesh.idx.length + ':' + (it.inst ? it.inst.length : 0) : '-')).join('|');
    if (restarted(c) || st.key !== key) {
      st.key = key;
      st.L = [];
      st.sets = [];
      st.t = 0;
      st.over = false;
      src.forEach((it, i) => {
        if (!it.mesh || it.vol) return;
        const n = it.inst ? it.inst.length / 16 : 1,
          set = { i, n: 0, L: [] };
        for (let j = 0; j < n && st.L.length < MAX_BODIES; j++) {
          const b = bodyOf(it.inst ? mul(it.xf, it.inst.subarray(j * 16, j * 16 + 16)) : it.xf, it.mesh, mode, false);
          set.L.push(b);
          st.L.push(b);
        }
        if (set.L.length < n) st.over = true;
        st.sets.push(set);
      });
      const lo = [Infinity, Infinity, Infinity],
        hi = [-Infinity, -Infinity, -Infinity];
      for (const b of st.L)
        for (let k = 0; k < 3; k++) {
          const e = b.r || Math.abs(b.A[0][k]) * b.h[0] + Math.abs(b.A[1][k]) * b.h[1] + Math.abs(b.A[2][k]) * b.h[2];
          lo[k] = Math.min(lo[k], b.p[k] - e);
          hi[k] = Math.max(hi[k], b.p[k] + e);
        }
      if (!st.L.length) (lo.fill(-1), hi.fill(1));
      st.lo = lo;
      st.hi = hi;
      st.mid = lo.map((v, k) => (v + hi[k]) / 2);
      st.size = st.L.reduce((m, b) => m + b.R, 0) / (st.L.length || 1);
      st.L.forEach((b, i) => {
        const r = k => {
          const v = Math.sin((i + 1) * 127.1 + k * 311.7) * 43758.5453;
          return (v - Math.floor(v)) * 2 - 1;
        };
        b.w = [r(1) * P.twist, r(2) * P.twist, r(3) * P.twist];
        if ((P.start | 0) === 2) {
          const d = sub(b.p, st.mid).map((v, k) => v + r(k + 4) * 0.2 * st.size),
            l = Math.hypot(...d) || 1;
          b.v = d.map((v, k) => (v / l) * P.blast * (0.6 + 0.4 * Math.abs(r(9))) + (k === 1 ? P.blast * 0.35 : 0));
        }
      });
      st.order = [...st.L].sort((a, b) => a.p[1] - b.p[1]);
      st.order.forEach((b, i) => (b.at = (P.start | 0) === 1 ? i * P.gap : 0));
    }
    note(c, st.over ? 'many' : '');
    st.t += dt;
    for (const b of st.L) b.go = st.t >= b.at;
    // a beat arriving in Jump throws whatever is resting up in the air
    if (P.jump > 0.5 && !(st.jw > 0.5))
      st.L.forEach((b, i) => {
        if (!b.go) return;
        b.calm = 0;
        b.v[1] += P.kick * (0.75 + 0.5 * (((i * 7) % 10) / 10)) * (P.weight < 0 ? -1 : 1);
        b.w[i % 3] += (i % 2 ? 1 : -1) * 2;
      });
    st.jw = P.jump;
    const floor = st.lo[1] - (P.floor ? P.drop : 3),
      planes = [];
    if (P.floor) planes.push([[0, 1, 0], floor]);
    if (P.walls)
      for (const [n, k] of [
        [[1, 0, 0], 0],
        [[-1, 0, 0], 0],
        [[0, 0, 1], 2],
        [[0, 0, -1], 2],
      ])
        planes.push([n, n[k] * st.mid[k] - P.room]);
    if (P.walls && Math.abs(P.weight) < 0.05) planes.push([[0, 1, 0], st.mid[1] - P.room], [[0, -1, 0], -st.mid[1] - P.room]);
    const S = [];
    for (const it of still) {
      const n = it.inst ? Math.min(200, it.inst.length / 16) : 1;
      for (let j = 0; j < n; j++)
        S.push(bodyOf(it.inst ? mul(it.xf, it.inst.subarray(j * 16, j * 16 + 16)) : it.xf, it.mesh, mode === 2 ? 0 : mode, true));
    }
    const frame = {
      lo: [
        st.mid[0] - Math.max(st.mid[0] - st.lo[0], P.walls ? P.room : 0) - st.size,
        floor,
        st.mid[2] - Math.max(st.mid[2] - st.lo[2], P.walls ? P.room : 0) - st.size,
      ],
      hi: [
        st.mid[0] + Math.max(st.hi[0] - st.mid[0], P.walls ? P.room : 0) + st.size,
        st.mid[1] + Math.min(st.hi[1] - st.mid[1], 0.9),
        st.mid[2] + Math.max(st.hi[2] - st.mid[2], P.walls ? P.room : 0) + st.size,
      ],
    };
    frame.c = frame.lo.map((v, k) => (v + frame.hi[k]) / 2);
    frame.r = Math.hypot(...sub(frame.hi, frame.c));
    if (dt > 0) {
      const f = P.grab ? fingerOn(c, frame) : null;
      if (f) {
        if (!st.held || !st.L.includes(st.held))
          st.held = st.L.reduce(
            (m, b) => (b.go && (!m || Math.hypot(b.p[0] - f[0], b.p[1] - f[1]) < Math.hypot(m.p[0] - f[0], m.p[1] - f[1])) ? b : m),
            null,
          );
        if (st.held) {
          st.held.calm = 0;
          for (let k = 0; k < 3; k++) st.held.v[k] = Math.max(-14, Math.min(14, (f[k] - st.held.p[k]) * 10));
        }
      } else st.held = null;
      const n = Math.max(1, Math.min(st.most || 9, Math.ceil(dt * 180))),
        began = performance.now(),
        h = dt / n,
        G9 = 9.8 * P.weight,
        o = {
          g: [9.8 * P.side, -G9, 0],
          planes,
          bounce: P.bounce,
          grip: P.grip,
          air: P.air,
          rest: Math.max(0.12, Math.abs(G9) * h * 2.5),
          slop: 0.004 * Math.max(0.2, st.size),
        };
      // who is near enough to touch this frame, found by sorting along one side
      const near = [],
        all = [...st.L.filter(b => b.go), ...S].map(b => [
          b.p[0] - b.R - Math.abs(b.v[0]) * dt - 0.02,
          b.p[0] + b.R + Math.abs(b.v[0]) * dt + 0.02,
          b,
        ]);
      all.sort((a, b) => a[0] - b[0]);
      for (let i = 0; i < all.length; i++)
        for (let j = i + 1; j < all.length && all[j][0] < all[i][1]; j++) {
          const a = all[i][2],
            b = all[j][2];
          if (a.still && b.still) continue;
          const w = a.R + b.R + 0.04 + dt * (Math.hypot(...a.v) + Math.hypot(...b.v));
          if (Math.abs(a.p[1] - b.p[1]) < w && Math.abs(a.p[2] - b.p[2]) < w) near.push(a.im ? [a, b] : [b, a]);
        }
      // lowest first, so a stack is held up from the ground
      near.sort((a, b) => Math.min(a[0].p[1], a[1].p[1]) - Math.min(b[0].p[1], b[1].p[1]));
      for (let k = 0; k < n; k++) stepBodies(st.L, near, h, o);
      // a big pile on a slow phone takes fewer, longer steps rather than holding the picture up
      const each = (performance.now() - began) / n;
      st.each = st.each === undefined ? each : st.each + (each - st.each) * 0.2;
      st.most = Math.max(2, Math.min(9, Math.floor(11 / Math.max(0.3, st.each))));
      for (const b of st.L)
        if (!Number.isFinite(b.p[0] + b.p[1] + b.p[2] + b.q[0]) || b.p[1] < floor - 40) {
          b.p = [st.mid[0], st.hi[1], st.mid[2]];
          b.q = [0, 0, 0, 1];
          b.v = [0, 0, 0];
          b.w = [0, 0, 0];
          axes(b);
          if (!P.floor) b.at = Infinity;
        }
    }
    const items = src.map((it, i) => {
      const set = st.sets.find(q => q.i === i);
      if (!set || !set.L.length) return it;
      const inst = it.inst ? Float32Array.from(it.inst) : new Float32Array(16);
      if (it.inst)
        for (let j = set.L.length; j < inst.length / 16; j++) inst.set(mul(it.xf, it.inst.subarray(j * 16, j * 16 + 16)), j * 16);
      set.L.forEach((b, j) => matrixOf(b, inst, j * 16));
      return { ...it, xf: I4(), inst, ibox: { of: inst, ...frame }, frame: null, slot: 'n' + c.node.id + ':f' + i };
    });
    show(c, { ...emptyScene(), ...(g || {}), items: [...items, ...still], fingerBusy: !!st.held || g?.fingerBusy });
  },
});
