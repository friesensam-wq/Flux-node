// Tools that rework 3D objects, as TouchDesigner's SOPs do: twist, bend, noise, subdivide, sweep a shape along
// a line, push faces out, and copy one object onto the points of another. Each takes a 3D scene in and hands a
// new one on, so they chain in any order between a shape and Render 3D.
import { R, S, C, B, G } from '../kit.js';
import { freeSceneTargets } from '../r3d.js';
import {
  I4,
  newId,
  mul,
  compose,
  apply,
  applyDir,
  hexRGB,
  makeMesh,
  makeCurve,
  reshape,
  baked,
  weldOf,
  computeNormals,
  boundsOf,
  curveFrames,
  tubeAlong,
  emptyScene,
  sceneOf,
} from '../geo/core.js';
import { drawScene } from '../geo/render.js';

export const BUILD3D_TOOLS = [];
function dispose(st, e) {
  freeSceneTargets(e, st);
}
const add = d =>
  BUILD3D_TOOLS.push({ cat: 'geo', depth: true, optionalInput: true, inputs: 1, inputNames: ['3D objects'], geoIn: [0], dispose, ...d });
function show(c, scene) {
  c.out.geo = scene;
  drawScene(c, scene, { quick: true });
}
const D2R = Math.PI / 180;
const AXES = ['Up and down (Y)', 'Side to side (X)', 'Front to back (Z)'];
const AXIS = [1, 0, 2];

// What a set of objects is, as a short key: which meshes, where they are placed, and for copies how many and
// which version of them (a Cloner or an effector stamps `iv` each time its copies change, which a count alone
// would miss: an effector moves the same number of clones every frame).
export const itemsKey = items =>
  items
    .map(
      it =>
        (it.mesh?.id ?? it.curve?.id) +
        '@' +
        Array.prototype.join.call(it.xf, ',') +
        (it.inst ? '#' + it.inst.length + ':' + (it.iv ?? '') : ''),
    )
    .join(';');
// Remake only when what comes in, or a setting, has changed (or the clock, for a tool that moves by itself).
export function cachedScene(c, scene, keys, moving, make) {
  const s = c.state,
    k = itemsKey(scene.items) + '|' + keys.map(q => c.P[q]).join('|') + (moving ? '|' + c.t : '');
  if (s.key !== k || !s.made) {
    s.key = k;
    s.made = make();
  }
  // Only the shapes are kept from the last remake. The lights and the camera are the ones coming in now (a
  // Camera before this node moves every frame), and so is each object's material: a Material slider changes
  // the look without changing the shape, and a kept copy of the old material would hide the change.
  const items = s.made.items,
    fresh = items.length === scene.items.length && items.some((it, i) => it.mat !== scene.items[i].mat);
  return { ...scene, items: fresh ? items.map((it, i) => ({ ...it, mat: scene.items[i].mat })) : items };
}
const slotOf = (c, i) => 'n' + c.node.id + ':' + i;

// ---------------------------------------------------------------- smooth 3D noise
const PERM = new Uint8Array(512);
{
  const p = [...Array(256).keys()];
  let seed = 1337;
  for (let i = 255; i > 0; i--) {
    seed = (seed * 16807) % 2147483647;
    const j = seed % (i + 1);
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
}
const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
function grad(h, x, y, z) {
  const u = h < 8 ? x : y,
    v = h < 4 ? y : h === 12 || h === 14 ? x : z;
  return (h & 1 ? -u : u) + (h & 2 ? -v : v);
}
export function noise3(x, y, z) {
  const X = Math.floor(x) & 255,
    Y = Math.floor(y) & 255,
    Z = Math.floor(z) & 255;
  x -= Math.floor(x);
  y -= Math.floor(y);
  z -= Math.floor(z);
  const u = fade(x),
    v = fade(y),
    w = fade(z);
  const A = PERM[X] + Y,
    AA = PERM[A] + Z,
    AB = PERM[A + 1] + Z,
    Bq = PERM[X + 1] + Y,
    BA = PERM[Bq] + Z,
    BB = PERM[Bq + 1] + Z;
  const L = (a, b, t) => a + (b - a) * t;
  return L(
    L(
      L(grad(PERM[AA] & 15, x, y, z), grad(PERM[BA] & 15, x - 1, y, z), u),
      L(grad(PERM[AB] & 15, x, y - 1, z), grad(PERM[BB] & 15, x - 1, y - 1, z), u),
      v,
    ),
    L(
      L(grad(PERM[AA + 1] & 15, x, y, z - 1), grad(PERM[BA + 1] & 15, x - 1, y, z - 1), u),
      L(grad(PERM[AB + 1] & 15, x, y - 1, z - 1), grad(PERM[BB + 1] & 15, x - 1, y - 1, z - 1), u),
      v,
    ),
    w,
  );
}
const hash = n => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

// ---------------------------------------------------------------- point-moving tools
// fn(points, normals or null, bounds, P, t) moves the points in place. Meshes and lines are first carried into
// the scene's own space, so two objects merged and then twisted twist together, round one middle.
// A set of copies is reworked as one copy, in its own space, so all the copies change alike.
function deformer(type, label, desc, params, keys, moving, fn) {
  add({
    type,
    label,
    desc: desc + ' Works on shapes, lines and copies; turn up Smoothness or Divisions on the shape for a smoother result.',
    params,
    render(c) {
      const g = sceneOf(c.ins[0]) || emptyScene(),
        P = c.P,
        t = c.t;
      const made = cachedScene(c, g, keys, moving(P), () => {
        // every item's points in the scene's own space; for a set of copies, where each copy stands (smoke from
        // Smoke 3D can't be bent, so it stays as it is and doesn't count)
        const world = g.items.map(it => (it.vol ? null : it.inst ? copyPlaces(it) : it.mesh ? baked(it) : bakeCurve(it))),
          some = world.filter(Boolean);
        const b = some.length ? boundsOf(concat(some)) : null;
        const items = g.items.map((it, i) => {
          if (it.vol) return it;
          const pts = world[i];
          if (it.inst) {
            // the copies move as a whole (a twisted grid of cubes twists), each copy keeping its own shape
            const n = it.inst.length / 16,
              up = new Float32Array(n * 3),
              inst = new Float32Array(it.inst.length);
            for (let k = 0; k < n; k++) {
              const M = mul(it.xf, it.inst.subarray(k * 16, k * 16 + 16));
              up.set(norm([M[4], M[5], M[6]]), k * 3);
              inst.set(M, k * 16);
            }
            fn(pts, up, b, P, t);
            for (let k = 0; k < n; k++) inst.set(pts.subarray(k * 3, k * 3 + 3), k * 16 + 12);
            return { ...it, xf: I4(), inst, iv: newId(), slot: it.slot || slotOf(c, i) };
          }
          if (it.mesh) {
            fn(pts, worldNormals(it), b, P, t);
            return { ...it, xf: I4(), mesh: reshape(it.mesh, pts, slotOf(c, i)) };
          }
          fn(pts, null, b, P, t);
          return { ...it, xf: I4(), curve: { ...makeCurve(pts, it.curve.closed), slot: slotOf(c, i) } };
        });
        return { ...g, items };
      });
      show(c, made);
    },
  });
}
export function copyPlaces(it) {
  const n = it.inst.length / 16,
    out = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) out.set(apply(it.xf, [it.inst[k * 16 + 12], it.inst[k * 16 + 13], it.inst[k * 16 + 14]]), k * 3);
  return out;
}
export function bakeCurve(it) {
  const src = it.curve.pts,
    out = new Float32Array(src.length);
  for (let i = 0; i < src.length; i += 3) out.set(apply(it.xf, [src[i], src[i + 1], src[i + 2]]), i);
  return out;
}
export function worldNormals(it) {
  const src = it.mesh.nrm,
    out = new Float32Array(src.length);
  for (let i = 0; i < src.length; i += 3) {
    const d = applyDir(it.xf, [src[i], src[i + 1], src[i + 2]]),
      l = Math.hypot(...d) || 1;
    out[i] = d[0] / l;
    out[i + 1] = d[1] / l;
    out[i + 2] = d[2] / l;
  }
  return out;
}
function concat(list) {
  const out = new Float32Array(list.reduce((s, a) => s + a.length, 0));
  let o = 0;
  for (const a of list) (out.set(a, o), (o += a.length));
  return out;
}
// the other two axes, in a fixed turning order, for the axis an object runs along
const OTHER = { 0: [1, 2], 1: [2, 0], 2: [0, 1] };

deformer(
  'g3twist',
  'Twist 3D',
  'Wrings objects like a towel: one end turns one way and the other end the other way, round the axis you pick.',
  [
    S('axis', 'Round', AXES, 0),
    R('amount', 'Twist', -720, 720, 180, 1, '°'),
    R('wave', 'Twist back and forth', 0, 720, 0, 1, '°'),
    R('speed', 'Back and forth speed', 0, 4, 0.5),
  ],
  ['axis', 'amount', 'wave', 'speed'],
  P => P.wave > 0,
  (pts, _n, b, P, t) => {
    const a = AXIS[P.axis | 0],
      [u, v] = OTHER[a],
      half = Math.max(1e-4, (b.hi[a] - b.lo[a]) / 2),
      tw = (P.amount + Math.sin(t * P.speed * Math.PI * 2) * P.wave) * D2R * 0.5;
    for (let i = 0; i < pts.length; i += 3) {
      const h = (pts[i + a] - b.c[a]) / half,
        ang = tw * h,
        cs = Math.cos(ang),
        sn = Math.sin(ang);
      const x = pts[i + u] - b.c[u],
        y = pts[i + v] - b.c[v];
      pts[i + u] = b.c[u] + x * cs - y * sn;
      pts[i + v] = b.c[v] + x * sn + y * cs;
    }
  },
);

deformer(
  'g3bend',
  'Bend 3D',
  'Bends objects into an arc, like bending a ruler: pick which way the object runs, how far it bends and which way.',
  [
    S('axis', 'Runs', AXES, 0),
    R('angle', 'Bend', -360, 360, 90, 1, '°'),
    R('dir', 'Bends towards', -180, 180, 0, 1, '°'),
    R('wave', 'Bend back and forth', 0, 360, 0, 1, '°'),
    R('speed', 'Back and forth speed', 0, 4, 0.5),
  ],
  ['axis', 'angle', 'dir', 'wave', 'speed'],
  P => P.wave > 0,
  (pts, _n, b, P, t) => {
    const a = AXIS[P.axis | 0],
      [u, v] = OTHER[a],
      L = Math.max(1e-4, b.hi[a] - b.lo[a]),
      th = (P.angle + Math.sin(t * P.speed * Math.PI * 2) * P.wave) * D2R;
    if (Math.abs(th) < 1e-4) return;
    const Rr = L / th,
      cd = Math.cos(P.dir * D2R),
      sd = Math.sin(P.dir * D2R);
    for (let i = 0; i < pts.length; i += 3) {
      const along = pts[i + a] - b.c[a],
        x = pts[i + u] - b.c[u],
        y = pts[i + v] - b.c[v];
      // the side the bend leans towards, and the one across it
      const side = x * cd + y * sd,
        across = -x * sd + y * cd;
      const ang = along / Rr,
        s2 = Rr - (Rr - side) * Math.cos(ang),
        a2 = (Rr - side) * Math.sin(ang);
      pts[i + a] = b.c[a] + a2;
      pts[i + u] = b.c[u] + s2 * cd - across * sd;
      pts[i + v] = b.c[v] + s2 * sd + across * cd;
    }
  },
);

deformer(
  'g3noise',
  'Noise 3D',
  'Pushes the surface in and out with smooth, natural-looking bumps: rocks, blobs, terrain from a Grid, or a wobble that keeps moving.',
  [
    R('amount', 'Strength', 0, 3, 0.3),
    R('size', 'Bump size', 0.05, 6, 0.9),
    R('speed', 'Moves', 0, 3, 0.3),
    S('mode', 'Pushes', ['Out from the surface', 'In every direction'], 0),
    R('detail', 'Finer detail', 0, 1, 0.35),
    R('seed', 'Variation', 0, 100, 0, 1),
  ],
  ['amount', 'size', 'speed', 'mode', 'detail', 'seed'],
  P => P.speed > 0,
  (pts, nrm, _b, P, t) => {
    const f = 1 / Math.max(0.02, P.size),
      z0 = t * P.speed + P.seed * 7.31,
      dir = P.mode < 0.5 && nrm,
      d2 = P.detail;
    const nz = (x, y, z) => noise3(x, y, z) + d2 * 0.5 * noise3(x * 2.03 + 11, y * 2.03, z * 2.03);
    for (let i = 0; i < pts.length; i += 3) {
      const x = pts[i] * f,
        y = pts[i + 1] * f,
        z = pts[i + 2] * f + z0;
      if (dir) {
        const d = nz(x, y, z) * P.amount;
        pts[i] += nrm[i] * d;
        pts[i + 1] += nrm[i + 1] * d;
        pts[i + 2] += nrm[i + 2] * d;
      } else {
        pts[i] += nz(x, y, z) * P.amount;
        pts[i + 1] += nz(x + 31.4, y, z) * P.amount;
        pts[i + 2] += nz(x, y + 47.2, z) * P.amount;
      }
    }
  },
);

// ---------------------------------------------------------------- subdivide
// Every triangle split into four through the middles of its sides, as many times as asked; then, if wanted,
// every point pulled towards the middle of its neighbours, which rounds a box into a pebble.
function subdivideOnce(m) {
  const P = m.pos,
    N = m.nrm,
    U = m.uv,
    I = m.idx,
    E = m.em;
  const pos = Array.from(P),
    nrm = Array.from(N),
    uv = Array.from(U),
    idx = [],
    em = [],
    mid = new Map();
  const midOf = (a, b) => {
    const k = a < b ? a * 4294967296 + b : b * 4294967296 + a;
    let v = mid.get(k);
    if (v === undefined) {
      v = pos.length / 3;
      for (let q = 0; q < 3; q++) {
        pos.push((P[a * 3 + q] + P[b * 3 + q]) / 2);
        nrm.push((N[a * 3 + q] + N[b * 3 + q]) / 2);
      }
      uv.push((U[a * 2] + U[b * 2]) / 2, (U[a * 2 + 1] + U[b * 2 + 1]) / 2);
      mid.set(k, v);
    }
    return v;
  };
  for (let t = 0; t < I.length / 3; t++) {
    const a = I[t * 3],
      b = I[t * 3 + 1],
      c = I[t * 3 + 2],
      e = E[t];
    const m0 = midOf(a, b),
      m1 = midOf(b, c),
      m2 = midOf(c, a);
    idx.push(a, m0, m2, m0, b, m1, m2, m1, c, m0, m1, m2);
    // the outer three keep the parent's lines; the middle one's sides run parallel to the parent's sides
    em.push(e, e, e, ((e >> 2) & 1) | ((e & 1) << 1) | (((e >> 1) & 1) << 2));
  }
  return makeMesh(new Float32Array(pos), new Float32Array(nrm), new Float32Array(uv), new Uint32Array(idx), new Uint8Array(em));
}
function relax(m, k) {
  const W = weldOf(m, true),
    P = m.pos,
    n = P.length / 3;
  const sum = new Float32Array(W.groups * 3),
    cnt = new Float32Array(W.groups),
    cur = new Float32Array(W.groups * 3);
  for (let i = 0; i < n; i++) cur.set(P.subarray(i * 3, i * 3 + 3), W.g[i] * 3);
  for (let i = 0; i < m.idx.length; i += 3)
    for (let e = 0; e < 3; e++) {
      const a = W.g[m.idx[i + e]],
        b = W.g[m.idx[i + ((e + 1) % 3)]];
      for (let q = 0; q < 3; q++) ((sum[a * 3 + q] += cur[b * 3 + q]), (sum[b * 3 + q] += cur[a * 3 + q]));
      cnt[a]++;
      cnt[b]++;
    }
  const out = new Float32Array(P.length);
  for (let i = 0; i < n; i++) {
    const g = W.g[i];
    for (let q = 0; q < 3; q++) out[i * 3 + q] = cur[g * 3 + q] + (sum[g * 3 + q] / Math.max(1, cnt[g]) - cur[g * 3 + q]) * k;
  }
  const r = { ...m, pos: out, bounds: boundsOf(out) };
  r.nrm = computeNormals(out, m.idx, weldOf(m, true));
  return r;
}
add({
  type: 'g3subdiv',
  label: 'Subdivide 3D',
  desc: 'Splits every face into smaller ones, for smoother bends and twists, finer wireframes and more points to copy onto. Round it off to turn a box into a pebble or a low-poly ball into a smooth one.',
  params: [R('levels', 'Times', 1, 4, 1, 1), B('round', 'Round it off', true), R('soft', 'How round', 0, 1, 0.6)],
  render(c) {
    const g = sceneOf(c.ins[0]) || emptyScene(),
      P = c.P;
    const made = cachedScene(c, g, ['levels', 'round', 'soft'], false, () => ({
      ...g,
      items: g.items.map(it => {
        if (!it.mesh || it.vol) return it;
        let m = it.mesh,
          lv = Math.round(P.levels);
        while (lv > 0 && m.t * 4 > 600000) lv--;
        for (let i = 0; i < lv; i++) {
          m = subdivideOnce(m);
          if (P.round) m = relax(m, P.soft);
        }
        return { ...it, mesh: m };
      }),
    }));
    show(c, made);
  },
});

// ---------------------------------------------------------------- push faces out
// Faces are taken in the quads the shapes are made of (two triangles sharing their hidden diagonal), or alone.
function facesOf(m) {
  const I = m.idx,
    E = m.em,
    T = I.length / 3,
    out = [];
  for (let t = 0; t < T; t++) {
    const a = [I[t * 3], I[t * 3 + 1], I[t * 3 + 2]];
    if (t + 1 < T && E[t] !== 7 && E[t + 1] !== 7) {
      const b = [I[t * 3 + 3], I[t * 3 + 4], I[t * 3 + 5]],
        shared = a.filter(v => b.includes(v));
      if (shared.length === 2) {
        const x = a.find(v => !shared.includes(v)),
          d = b.find(v => !shared.includes(v)),
          xi = a.indexOf(x);
        out.push([x, a[(xi + 1) % 3], d, a[(xi + 2) % 3]]);
        t++;
        continue;
      }
    }
    out.push(a);
  }
  return out;
}
function pushFaces(m, P, t, salt) {
  const pos = [],
    nrm = [],
    uv = [],
    idx = [],
    em = [];
  const V = m.pos,
    UVs = m.uv;
  const put = (p, n, u) => (pos.push(p[0], p[1], p[2]), nrm.push(n[0], n[1], n[2]), uv.push(u[0], u[1]), pos.length / 3 - 1);
  const quad = (a, b, c, d) => (idx.push(a, b, c, a, c, d), em.push(0b011, 0b110));
  facesOf(m).forEach((f, fi) => {
    const pts = f.map(v => [V[v * 3], V[v * 3 + 1], V[v * 3 + 2]]),
      uvs = f.map(v => [UVs[v * 2], UVs[v * 2 + 1]]);
    const cen = [0, 1, 2].map(q => pts.reduce((s, p) => s + p[q], 0) / pts.length);
    // the face's way out (Newell's method, fine for a slightly bent quad)
    let n = [0, 0, 0];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i],
        q = pts[(i + 1) % pts.length];
      n[0] += (p[1] - q[1]) * (p[2] + q[2]);
      n[1] += (p[2] - q[2]) * (p[0] + q[0]);
      n[2] += (p[0] - q[0]) * (p[1] + q[1]);
    }
    const nl = Math.hypot(...n) || 1;
    n = n.map(v => v / nl);
    const r = hash(fi * 1.37 + salt),
      wob = P.speed > 0 ? 0.5 + 0.5 * Math.sin(t * P.speed * Math.PI * 2 + r * 40) : 1;
    const h = P.depth * (1 - P.vary + P.vary * r) * wob,
      k = 1 - P.inset;
    const top = pts.map(p => [0, 1, 2].map(q => cen[q] + (p[q] - cen[q]) * k + n[q] * h));
    const ti = top.map((p, i) => put(p, n, uvs[i]));
    if (ti.length === 4) quad(...ti);
    else (idx.push(...ti), em.push(7));
    // walls between the old edge and the new one
    for (let i = 0; i < pts.length; i++) {
      const j = (i + 1) % pts.length,
        a = pts[i],
        b = pts[j],
        c = top[j],
        d = top[i];
      const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
        e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
      let w = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const wl = Math.hypot(...w) || 1;
      w = w.map(v => v / wl);
      if (w[0] * (cen[0] - a[0]) + w[1] * (cen[1] - a[1]) + w[2] * (cen[2] - a[2]) > 0) w = w.map(v => -v);
      quad(put(a, w, uvs[i]), put(b, w, uvs[j]), put(c, w, uvs[j]), put(d, w, uvs[i]));
    }
  });
  return makeMesh(new Float32Array(pos), new Float32Array(nrm), new Float32Array(uv), new Uint32Array(idx), new Uint8Array(em));
}
// a closed line becomes a solid with a lid on each end; an open one becomes a wall
function extrudeCurve(pts, closed, P) {
  const n = pts.length / 3;
  let up = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    up[0] += (pts[i * 3 + 1] - pts[j * 3 + 1]) * (pts[i * 3 + 2] + pts[j * 3 + 2]);
    up[1] += (pts[i * 3 + 2] - pts[j * 3 + 2]) * (pts[i * 3] + pts[j * 3]);
    up[2] += (pts[i * 3] - pts[j * 3]) * (pts[i * 3 + 1] + pts[j * 3 + 1]);
  }
  const ul = Math.hypot(...up);
  up = !closed || ul < 1e-6 ? [0, 1, 0] : up.map(v => v / ul);
  const cen = [0, 1, 2].map(q => {
    let s = 0;
    for (let i = 0; i < n; i++) s += pts[i * 3 + q];
    return s / n;
  });
  const h = P.depth * 4,
    k = 1 - P.inset;
  const at = i => [pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]];
  const lift = p => [0, 1, 2].map(q => cen[q] + (p[q] - cen[q]) * k + up[q] * h);
  const pos = [],
    nrm = [],
    uv = [],
    idx = [],
    em = [];
  const put = (p, nn, u, v) => (pos.push(...p), nrm.push(...nn), uv.push(u, v), pos.length / 3 - 1);
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % n,
      a = at(i),
      b = at(j),
      c = lift(b),
      d = lift(a);
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    let w = [e1[1] * up[2] - e1[2] * up[1], e1[2] * up[0] - e1[0] * up[2], e1[0] * up[1] - e1[1] * up[0]];
    const wl = Math.hypot(...w) || 1;
    w = w.map(v => v / wl);
    if (closed && w[0] * (cen[0] - a[0]) + w[1] * (cen[1] - a[1]) + w[2] * (cen[2] - a[2]) > 0) w = w.map(v => -v);
    const q = [put(a, w, i / segs, 0), put(b, w, (i + 1) / segs, 0), put(c, w, (i + 1) / segs, 1), put(d, w, i / segs, 1)];
    idx.push(q[0], q[1], q[2], q[0], q[2], q[3]);
    em.push(0b011, 0b110);
  }
  if (closed)
    for (const [side, lid] of [
      [-1, false],
      [1, true],
    ]) {
      const nn = up.map(v => v * side),
        c0 = lid ? lift(cen) : cen,
        ci = put(c0, nn, 0.5, 0.5);
      const ring = [];
      for (let i = 0; i < n; i++) {
        const p = lid ? lift(at(i)) : at(i);
        ring.push(put(p, nn, 0.5 + (p[0] - c0[0]) * 0.3, 0.5 + (p[2] - c0[2]) * 0.3));
      }
      for (let i = 0; i < n; i++) (idx.push(ci, ring[i], ring[(i + 1) % n]), em.push(0b010));
    }
  return makeMesh(new Float32Array(pos), new Float32Array(nrm), new Float32Array(uv), new Uint32Array(idx), new Uint8Array(em));
}
add({
  type: 'g3extrude',
  label: 'Extrude 3D',
  desc: 'Pushes every face of an object out into a block of its own, each by a different amount: a box into a city, a sphere into a spiky ball, and with Moves on they pulse in and out. A circle or other closed line becomes a solid with a lid; an open line becomes a wall.',
  params: [
    R('depth', 'How far', -1, 2, 0.25),
    R('vary', 'Each face different', 0, 1, 0.7),
    R('inset', 'Narrow the tops', 0, 0.95, 0.15),
    R('speed', 'Moves', 0, 3, 0),
    R('seed', 'Variation', 0, 100, 0, 1),
  ],
  render(c) {
    const g = sceneOf(c.ins[0]) || emptyScene(),
      P = c.P,
      t = c.t;
    const made = cachedScene(c, g, ['depth', 'vary', 'inset', 'speed', 'seed'], P.speed > 0, () => ({
      ...g,
      items: g.items.map((it, i) => {
        if (it.vol) return it;
        if (it.mesh) return { ...it, mesh: { ...pushFaces(it.mesh, P, t, P.seed * 3.1), slot: slotOf(c, i) } };
        if (it.curve) return { ...it, curve: null, mesh: { ...extrudeCurve(it.curve.pts, it.curve.closed, P), slot: slotOf(c, i) } };
        return it;
      }),
    }));
    show(c, made);
  },
});

// ---------------------------------------------------------------- sweep
const PROFILES = ['Round', 'Square', 'Flat ribbon', 'Star', 'The line plugged into port 2'];
function profile(kind, sides, port2) {
  if (kind === 4 && port2) return port2;
  if (kind === 1)
    return [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1],
    ].map(([x, y]) => [x * 0.7071, y * 0.7071]);
  if (kind === 2)
    return [
      [1, 0.04],
      [-1, 0.04],
      [-1, -0.04],
      [1, -0.04],
    ];
  const n = kind === 3 ? 10 : Math.max(3, sides),
    out = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2,
      r = kind === 3 && i % 2 ? 0.45 : 1;
    out.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return out;
}
// a line from port 2 laid flat: centred, on its own best-fitting plane, sized to fit a circle of 1
function flatten(pts) {
  const n = pts.length / 3;
  if (n < 3) return null;
  const cen = [0, 1, 2].map(q => {
    let s = 0;
    for (let i = 0; i < n; i++) s += pts[i * 3 + q];
    return s / n;
  });
  let nn = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    nn[0] += (pts[i * 3 + 1] - pts[j * 3 + 1]) * (pts[i * 3 + 2] + pts[j * 3 + 2]);
    nn[1] += (pts[i * 3 + 2] - pts[j * 3 + 2]) * (pts[i * 3] + pts[j * 3]);
    nn[2] += (pts[i * 3] - pts[j * 3]) * (pts[i * 3 + 1] + pts[j * 3 + 1]);
  }
  const l = Math.hypot(...nn);
  nn = l > 1e-6 ? nn.map(v => v / l) : [0, 1, 0];
  const ax = Math.abs(nn[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let u = [ax[1] * nn[2] - ax[2] * nn[1], ax[2] * nn[0] - ax[0] * nn[2], ax[0] * nn[1] - ax[1] * nn[0]];
  const ul = Math.hypot(...u) || 1;
  u = u.map(v => v / ul);
  const v = [nn[1] * u[2] - nn[2] * u[1], nn[2] * u[0] - nn[0] * u[2], nn[0] * u[1] - nn[1] * u[0]];
  let r = 1e-6;
  const out = [];
  for (let i = 0; i < n; i++) {
    const d = [pts[i * 3] - cen[0], pts[i * 3 + 1] - cen[1], pts[i * 3 + 2] - cen[2]];
    const p = [d[0] * u[0] + d[1] * u[1] + d[2] * u[2], d[0] * v[0] + d[1] * v[1] + d[2] * v[2]];
    r = Math.max(r, Math.hypot(...p));
    out.push(p);
  }
  return out.map(p => [p[0] / r, p[1] / r]);
}
function sweepMesh(curve, prof, P) {
  const frames = curveFrames(curve),
    rows = frames.length;
  if (rows < 2) return null;
  const grow = Math.max(0.02, Math.min(1, P.grow)),
    used = Math.max(2, Math.round((rows - 1) * grow) + 1),
    cols = prof.length,
    pos = [],
    nrm = [],
    uv = [],
    idx = [],
    em = [];
  // distance along, for the taper and the picture's v
  const dist = [0];
  for (let i = 1; i < rows; i++) {
    const a = frames[i - 1].p,
      b = frames[i].p;
    dist.push(dist[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
  }
  const total = dist[used - 1] || 1;
  for (let i = 0; i < used; i++) {
    const f = frames[i],
      s = dist[i] / total,
      w = P.width * (1 - P.taper * s),
      tw = P.twist * D2R * s;
    const ct = Math.cos(tw),
      st = Math.sin(tw);
    for (let j = 0; j <= cols; j++) {
      const q = prof[j % cols],
        x = q[0] * ct - q[1] * st,
        y = q[0] * st + q[1] * ct;
      const d = [f.n[0] * x + f.b[0] * y, f.n[1] * x + f.b[1] * y, f.n[2] * x + f.b[2] * y];
      pos.push(f.p[0] + d[0] * w, f.p[1] + d[1] * w, f.p[2] + d[2] * w);
      const dl = Math.hypot(...d) || 1;
      nrm.push(d[0] / dl, d[1] / dl, d[2] / dl);
      uv.push(j / cols, s);
    }
  }
  const W = cols + 1;
  for (let i = 0; i < used - 1; i++)
    for (let j = 0; j < cols; j++) {
      const a = i * W + j;
      idx.push(a, a + 1, a + W + 1, a, a + W + 1, a + W);
      em.push(0b011, 0b110);
    }
  if (P.caps && !curve.closed)
    for (const [i, sgn] of [
      [0, -1],
      [used - 1, 1],
    ]) {
      const f = frames[i],
        t = f.t.map(v => v * sgn),
        c0 = pos.length / 3;
      pos.push(...f.p);
      nrm.push(...t);
      uv.push(0.5, 0.5);
      for (let j = 0; j < cols; j++) {
        const k = i * W + j;
        pos.push(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]);
        nrm.push(...t);
        uv.push(0.5 + prof[j][0] * 0.5, 0.5 + prof[j][1] * 0.5);
      }
      for (let j = 0; j < cols; j++) (idx.push(c0, c0 + 1 + j, c0 + 1 + ((j + 1) % cols)), em.push(0b010));
    }
  const m = makeMesh(new Float32Array(pos), new Float32Array(nrm), new Float32Array(uv), new Uint32Array(idx), new Uint8Array(em));
  // smooth round tubes; keep a square or star's corners crisp
  if (P.shape === 0) m.nrm = computeNormals(m.pos, m.idx, weldOf(m, true));
  return m;
}
add({
  type: 'g3sweep',
  label: 'Sweep 3D',
  inputs: 2,
  inputNames: ['line to follow (Line, Circle, Spiral)', 'shape to sweep (optional line)'],
  geoIn: [0, 1],
  desc: 'Runs a shape along a line to make a solid: a round tube along a spiral, a ribbon along a circle, a star-shaped rail along any path. Twist it as it goes, taper it to a point, or grow it along the line over time with a signal on How much of the line.',
  params: [
    S('shape', 'Shape', PROFILES, 0),
    R('width', 'Width', 0.005, 3, 0.15),
    R('sides', 'Sides (round)', 3, 48, 12, 1),
    R('taper', 'Thinner towards the end', 0, 1, 0),
    R('twist', 'Twist along the way', -1440, 1440, 0, 1, '°'),
    R('grow', 'How much of the line', 0, 1, 1),
    B('caps', 'Close the ends', true),
  ],
  render(c) {
    const g = sceneOf(c.ins[0]) || emptyScene(),
      g2 = sceneOf(c.ins[1]),
      P = c.P;
    // a new shape in port 2 means a new sweep, whatever port 1 is doing
    const key2 = g2 ? g2.items.map(it => (it.curve?.id ?? it.mesh?.id) + '@' + Array.prototype.join.call(it.xf, ',')).join(';') : '-';
    if (c.state.pk !== key2) ((c.state.pk = key2), (c.state.made = null));
    const made = cachedScene(c, g, ['shape', 'width', 'sides', 'taper', 'twist', 'grow', 'caps'], false, () => {
      const c2 = g2?.items.find(it => it.curve);
      const prof = profile(P.shape | 0, Math.round(P.sides), c2 ? flatten(bakeCurve(c2)) : null);
      return {
        ...g,
        items: g.items.flatMap((it, i) => {
          if (!it.curve) return [it];
          const m = sweepMesh({ pts: bakeCurve(it), closed: it.curve.closed }, prof, P);
          return m ? [{ ...it, xf: I4(), curve: null, mesh: m }] : [];
        }),
      };
    });
    show(c, made);
  },
});

// ---------------------------------------------------------------- copy onto points
// The points of everything in a scene, carried into the scene's own space, each with the way it faces: a
// surface's normal, or the way along a line. Copies of one point (a sphere's seam) are kept once.
export function pointsOf(scene, every) {
  const out = [],
    seen = new Set();
  const push = (p, n) => {
    const k = Math.round(p[0] * 1e3) + ',' + Math.round(p[1] * 1e3) + ',' + Math.round(p[2] * 1e3);
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ p, n });
  };
  for (const it of scene.items) {
    // smoke has no points of its own, only the corners of the box it fills
    if (it.vol) continue;
    if (it.inst) {
      for (let i = 0; i < it.inst.length; i += 16) {
        const M = mul(it.xf, it.inst.subarray(i, i + 16));
        push([M[12], M[13], M[14]], norm(applyDir(M, [0, 1, 0])));
      }
      continue;
    }
    if (it.mesh) {
      const P = it.mesh.pos,
        N = it.mesh.nrm;
      for (let i = 0; i < P.length; i += 3)
        push(apply(it.xf, [P[i], P[i + 1], P[i + 2]]), norm(applyDir(it.xf, [N[i], N[i + 1], N[i + 2]])));
    } else if (it.curve)
      for (const f of curveFrames(it.curve).slice(0, it.curve.pts.length / 3)) push(apply(it.xf, f.p), norm(applyDir(it.xf, f.t)));
  }
  return every > 1 ? out.filter((_, i) => i % every === 0) : out;
}
export const norm = v => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
// a turn that carries "up" (y) onto n, then spins round n by a
export function alignTo(n, a) {
  const y = n,
    ref = Math.abs(y[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0];
  let x = norm([ref[1] * y[2] - ref[2] * y[1], ref[2] * y[0] - ref[0] * y[2], ref[0] * y[1] - ref[1] * y[0]]);
  let z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  const c = Math.cos(a),
    s = Math.sin(a);
  [x, z] = [x.map((v, i) => v * c - z[i] * s), x.map((v, i) => v * s + z[i] * c)];
  return new Float32Array([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, 0, 0, 0, 1]);
}
const COLOURING = ['Leave the colour alone', 'Blend from colour A to colour B along the copies', 'Each copy a random mix of A and B'];
add({
  type: 'g3copy',
  label: 'Copy 3D',
  inputs: 2,
  inputNames: ['what to copy', 'points to copy onto (optional)'],
  geoIn: [0, 1],
  desc: 'Copies an object onto every point of another: cubes over a sphere, spheres along a spiral, spikes all over a torus. With nothing in the second port it makes a trail of copies instead, each moved, turned and sized a little from the one before. Drawn in one go on the graphics chip, so thousands of copies stay fast.',
  params: [
    G('Onto points'),
    S('align', 'Copies', ['Stand upright', 'Face out from the surface (or along the line)'], 1),
    R('every', 'Use every Nth point', 1, 20, 1, 1),
    R('max', 'At most', 1, 20000, 5000, 1),
    G('Each copy'),
    R('size', 'Size', 0.01, 4, 0.2),
    R('vsize', 'Sizes vary', 0, 1, 0),
    R('vturn', 'Turned at random', 0, 1, 0),
    R('spin', 'Keep spinning', -360, 360, 0, 1, '°/s'),
    R('pulse', 'Pulse in size', 0, 1, 0),
    S('colour', 'Colour', COLOURING, 0),
    C('ca', 'Colour A', '#5cf2ff'),
    C('cb', 'Colour B', '#ff4fb0'),
    G('With nothing in the points port'),
    R('count', 'Copies', 1, 400, 12, 1),
    R('tx', 'Each moved right', -4, 4, 0.6),
    R('ty', 'Each moved up', -4, 4, 0),
    R('tz', 'Each moved forward', -4, 4, 0),
    R('ry', 'Each turned round', -180, 180, 0, 1, '°'),
    R('rz', 'Each rolled', -180, 180, 0, 1, '°'),
    R('grow', 'Each sized', 0.5, 1.5, 1),
  ],
  render(c) {
    const g = sceneOf(c.ins[0]) || emptyScene(),
      gp = sceneOf(c.ins[1]),
      P = c.P,
      t = c.t;
    const moving = P.spin !== 0 || P.pulse > 0;
    const pk = gp ? itemsKey(gp.items) : '-';
    const keys = [
      'align',
      'every',
      'max',
      'size',
      'vsize',
      'vturn',
      'spin',
      'pulse',
      'colour',
      'ca',
      'cb',
      'count',
      'tx',
      'ty',
      'tz',
      'ry',
      'rz',
      'grow',
    ];
    c.state.pk !== pk && ((c.state.pk = pk), (c.state.made = null));
    const made = cachedScene(c, g, keys, moving, () => {
      // where each copy goes
      const places = [];
      if (gp && gp.items.length) {
        const pts = pointsOf(gp, Math.round(P.every)).slice(0, Math.round(P.max));
        pts.forEach((q, i) => {
          const r = hash(i * 1.618 + 0.5),
            sz = P.size * (1 - P.vsize * r) * (1 + P.pulse * 0.5 * Math.sin(t * 4 + i * 0.37));
          const spin = (P.vturn * hash(i * 2.71 + 3) * 360 + P.spin * t) * D2R;
          const Rm = P.align >= 0.5 ? alignTo(q.n, spin) : compose([0, 0, 0], [0, spin / D2R, 0], [1, 1, 1]);
          places.push(mul(compose(q.p, [0, 0, 0], [sz, sz, sz]), Rm));
        });
      } else {
        let M = I4();
        const step = compose([P.tx, P.ty, P.tz], [0, P.ry, P.rz], [P.grow, P.grow, P.grow]);
        for (let i = 0; i < Math.round(P.count); i++) {
          const spin = (P.vturn * hash(i * 2.71 + 3) * 360 + P.spin * t) * D2R,
            sz = (1 - P.vsize * hash(i * 1.618 + 0.5)) * (1 + P.pulse * 0.5 * Math.sin(t * 4 + i * 0.37));
          places.push(mul(M, compose([0, 0, 0], [0, spin / D2R, 0], [sz, sz, sz])));
          M = mul(M, step);
        }
      }
      const n = places.length,
        ca = hexRGB(P.ca),
        cb = hexRGB(P.cb),
        mode = P.colour | 0;
      let icol = null;
      if (mode > 0) {
        icol = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
          const k = mode === 1 ? i / Math.max(1, n - 1) : hash(i * 3.7 + 1.1);
          for (let q = 0; q < 3; q++) icol[i * 3 + q] = ca[q] + (cb[q] - ca[q]) * k;
        }
      }
      return {
        ...g,
        items: g.items.flatMap((it, i) => {
          const mesh = it.mesh || (it.curve && tubeAlong(it.curve, it.mat?.lw ?? 0.02, 6));
          if (!mesh) return [];
          // copies of copies: every new place gets every old copy
          const olds = it.inst
            ? Array.from({ length: it.inst.length / 16 }, (_, k) => mul(it.xf, it.inst.subarray(k * 16, k * 16 + 16)))
            : [it.xf];
          const total = Math.min(n * olds.length, 200000),
            inst = new Float32Array(total * 16);
          let w = 0;
          for (let a = 0; a < n && w < total; a++)
            for (let b = 0; b < olds.length && w < total; b++) inst.set(mul(places[a], olds[b]), 16 * w++);
          // Copy k is old copy (k % olds) at new place (k / olds). Its colour is this node's colour for the
          // place, or, left alone, the colour the old copy already had (clones a Cloner or an effector coloured
          // keep it), times both when both are set. Glow comes from the old copy.
          const m = olds.length;
          let col = null;
          if (icol || it.icol) {
            col = new Float32Array(total * 3);
            for (let k = 0; k < total; k++)
              for (let q = 0; q < 3; q++)
                col[k * 3 + q] = (icol ? icol[Math.floor(k / m) * 3 + q] : 1) * (it.icol && it.inst ? it.icol[(k % m) * 3 + q] : 1);
          }
          let glow = null;
          if (it.iglow && it.inst) {
            glow = new Float32Array(total);
            for (let k = 0; k < total; k++) glow[k] = it.iglow[k % m];
          }
          return [{ ...it, mesh, curve: null, xf: I4(), inst, icol: col, iglow: glow, cid: null, cn: 0, iv: newId(), slot: slotOf(c, i) }];
        }),
      };
    });
    show(c, made);
  },
});
