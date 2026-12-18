// More SOPs, the ones TouchDesigner has and Spectra didn't: platonic solids, superquads, revolve, mirror,
// carve, sprinkle, trace, 3D text, trail, and a signal drawn as a line. They hand on a 3D scene like every
// other 3D build node, so they wire into the tools, Material and Render 3D.
import { R, S, C, B, T, W } from '../kit.js';
import { freeSceneTargets } from '../r3d.js';
import {
  I4,
  newId,
  mul,
  compose,
  apply,
  hexRGB,
  makeMesh,
  makeCurve,
  acc,
  finish,
  sheet,
  sphere,
  box,
  tube,
  computeNormals,
  weldOf,
  boundsOf,
  baked,
  emptyScene,
  sceneOf,
} from '../geo/core.js';
import { drawScene } from '../geo/render.js';
import { cachedScene, bakeCurve, worldNormals, alignTo, norm } from './build-3d-tools.js';
import { outlines, solidFrom } from '../geo/contours.js';

export const SOPS_MORE = [];
function dispose(st, e) {
  freeSceneTargets(e, st);
  if (st.hold) e.freeHold(st.hold);
  st.hold = null;
}
const add = d => SOPS_MORE.push({ cat: 'geo', depth: true, optionalInput: true, inputs: 0, dispose, ...d });
const tool = d => add({ inputs: 1, inputNames: ['3D objects'], geoIn: [0], ...d });
function show(c, scene) {
  c.out.geo = scene;
  drawScene(c, scene, { quick: true });
}
const COL = C('col', 'Colour', '#c4c8d0');
const matOf = P => ({ kind: 0, col: hexRGB(P.col), rough: 0.35, metal: 0, emit: 0 });
const TAU = Math.PI * 2;
const AXES = ['Up and down (Y)', 'Side to side (X)', 'Front to back (Z)'];
const AXIS = [1, 0, 2];
const slotOf = (c, i) => 'n' + c.node.id + ':' + i;
// rebuild only when one of these settings changes
function cached(c, keys, make) {
  const s = c.state,
    k = keys.map(q => c.P[q]).join('|');
  if (s.key !== k || !s.made) {
    s.key = k;
    s.made = make(c.P);
  }
  return s.made;
}
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// a small repeatable random number generator
const rng = seed => {
  let s = (Math.floor(seed * 9973) ^ 0x9e3779b9) >>> 0 || 1;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
};

// ---------------------------------------------------------------- Platonic solids
const PHI = (1 + Math.sqrt(5)) / 2;
const SOLIDS = {
  tetra: [
    [
      [1, 1, 1],
      [1, -1, -1],
      [-1, 1, -1],
      [-1, -1, 1],
    ],
    [
      [0, 1, 2],
      [0, 3, 1],
      [0, 2, 3],
      [1, 3, 2],
    ],
  ],
  cube: [
    Array.from({ length: 8 }, (_, i) => [i & 4 ? 1 : -1, i & 2 ? 1 : -1, i & 1 ? 1 : -1]),
    [
      [0, 1, 3, 2],
      [4, 6, 7, 5],
      [0, 4, 5, 1],
      [2, 3, 7, 6],
      [0, 2, 6, 4],
      [1, 5, 7, 3],
    ],
  ],
  octa: [
    [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ],
    [
      [0, 2, 4],
      [0, 4, 3],
      [0, 3, 5],
      [0, 5, 2],
      [1, 4, 2],
      [1, 3, 4],
      [1, 5, 3],
      [1, 2, 5],
    ],
  ],
  icosa: [
    [
      [-1, PHI, 0],
      [1, PHI, 0],
      [-1, -PHI, 0],
      [1, -PHI, 0],
      [0, -1, PHI],
      [0, 1, PHI],
      [0, -1, -PHI],
      [0, 1, -PHI],
      [PHI, 0, -1],
      [PHI, 0, 1],
      [-PHI, 0, -1],
      [-PHI, 0, 1],
    ],
    [
      [0, 11, 5],
      [0, 5, 1],
      [0, 1, 7],
      [0, 7, 10],
      [0, 10, 11],
      [1, 5, 9],
      [5, 11, 4],
      [11, 10, 2],
      [10, 7, 6],
      [7, 1, 8],
      [3, 9, 4],
      [3, 4, 2],
      [3, 2, 6],
      [3, 6, 8],
      [3, 8, 9],
      [4, 9, 5],
      [2, 4, 11],
      [6, 2, 10],
      [8, 6, 7],
      [9, 8, 1],
    ],
  ],
};
// the dodecahedron is the icosahedron turned inside out: a corner in the middle of every face, a face round
// every corner
{
  const [V, F] = SOLIDS.icosa;
  const cent = F.map(f => norm([0, 1, 2].map(k => (V[f[0]][k] + V[f[1]][k] + V[f[2]][k]) / 3)));
  const faces = V.map((v, i) => {
    const n = norm(v),
      around = F.map((f, k) => (f.includes(i) ? k : -1)).filter(k => k >= 0),
      p0 = cent[around[0]],
      a = norm(
        sub3(
          p0,
          n.map(x => x * dot(p0, n)),
        ),
      ),
      b = cross(n, a);
    return around.sort((p, q) => Math.atan2(dot(cent[p], b), dot(cent[p], a)) - Math.atan2(dot(cent[q], b), dot(cent[q], a)));
  });
  SOLIDS.dodeca = [cent, faces];
}
function solid(kind, r, subdiv, puff, smooth) {
  const [V0, F] = SOLIDS[kind],
    V = V0.map(v => norm(v));
  // triangles, each with which of its edges are the solid's own (for the wireframe)
  let tris = [];
  for (const f of F)
    for (let i = 1; i < f.length - 1; i++)
      tris.push([V[f[0]], V[f[i]], V[f[i + 1]], (i === 1 ? 1 : 0) | 2 | (i + 1 === f.length - 1 ? 4 : 0)]);
  for (let s = 0; s < subdiv; s++) {
    const out = [];
    for (const [a, b, c] of tris) {
      const m = (p, q) => {
        const x = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
        return puff ? norm(x) : x;
      };
      const ab = m(a, b),
        bc = m(b, c),
        ca = m(c, a);
      out.push([a, ab, ca, 7], [ab, b, bc, 7], [ca, bc, c, 7], [ab, bc, ca, 7]);
    }
    tris = out;
  }
  if (puff) tris = tris.map(([a, b, c, e]) => [norm(a), norm(b), norm(c), e]);
  const o = acc(),
    at = new Map();
  const vert = (p, n) => {
    if (smooth) {
      const k = p.map(x => Math.round(x * 1e5)).join(',');
      if (at.has(k)) return at.get(k);
      at.set(k, o.pos.length / 3);
      n = norm(p);
    }
    o.pos.push(p[0] * r, p[1] * r, p[2] * r);
    o.nrm.push(...n);
    o.uv.push(0.5 + Math.atan2(p[2], p[0]) / TAU, 0.5 + Math.asin(Math.max(-1, Math.min(1, norm(p)[1]))) / Math.PI);
    return o.pos.length / 3 - 1;
  };
  for (const [a, b, c, e] of tris) {
    let n = norm(cross(sub3(b, a), sub3(c, a)));
    if (dot(n, [a[0] + b[0] + c[0], a[1] + b[1] + c[1], a[2] + b[2] + c[2]]) < 0) n = n.map(x => -x);
    o.idx.push(vert(a, n), vert(b, n), vert(c, n));
    o.em.push(e);
  }
  return finish(o);
}
add({
  type: 'g3platonic',
  label: 'Platonic solid',
  desc: 'The five perfect solids: tetrahedron, cube, octahedron, dodecahedron and icosahedron. Subdivide and puff one up for a geodesic sphere. Like the Platonic SOP.',
  params: [
    S('kind', 'Shape', ['Tetrahedron (4 faces)', 'Cube (6)', 'Octahedron (8)', 'Dodecahedron (12)', 'Icosahedron (20)'], 4),
    R('r', 'Size', 0.1, 4, 1),
    R('sub', 'Divide the faces', 0, 4, 0, 1),
    B('puff', 'Puff onto a sphere (geodesic)'),
    B('smooth', 'Smooth shading'),
    COL,
  ],
  render(c) {
    const m = cached(c, ['kind', 'r', 'sub', 'puff', 'smooth'], P =>
      solid(['tetra', 'cube', 'octa', 'dodeca', 'icosa'][P.kind | 0], P.r, Math.round(P.sub), !!P.puff, !!P.smooth),
    );
    show(c, { ...emptyScene(), items: [{ mesh: m, xf: I4(), mat: matOf(c.P) }] });
  },
});

// ---------------------------------------------------------------- Superquad
const spow = (x, e) => Math.sign(x) * Math.pow(Math.abs(x), e);
function superquad(P) {
  const e1 = P.e1,
    e2 = P.e2,
    a = P.sx * P.r,
    b = P.sy * P.r,
    cz = P.sz * P.r,
    n = Math.round(P.seg),
    o = acc();
  sheet(
    n * 2,
    n,
    (u, v) => {
      const ph = u * TAU - Math.PI,
        et = v * Math.PI - Math.PI / 2,
        ce = Math.cos(et),
        se = Math.sin(et),
        cp = Math.cos(ph),
        sp = Math.sin(ph);
      const p = [a * spow(ce, e1) * spow(cp, e2), b * spow(se, e1), cz * spow(ce, e1) * spow(sp, e2)];
      let nr = [(spow(ce, 2 - e1) * spow(cp, 2 - e2)) / a, spow(se, 2 - e1) / b, (spow(ce, 2 - e1) * spow(sp, 2 - e2)) / cz];
      // at the poles and along sharp edges the formula divides by nothing: point straight out instead
      if (!nr.every(Number.isFinite) || Math.hypot(...nr) < 1e-9) nr = Math.abs(se) > 0.999 ? [0, Math.sign(se), 0] : p;
      return [...p, ...norm(nr)];
    },
    o,
  );
  return finish(o);
}
add({
  type: 'g3superquad',
  label: 'Superquad',
  desc: 'One shape that goes from a sphere to a cube, a cylinder, a pillow or a star, by two roundness settings. Like the Superquad SOP.',
  params: [
    R('r', 'Size', 0.1, 4, 1),
    R('e1', 'Roundness top to bottom', 0.05, 4, 0.4, 0.01),
    R('e2', 'Roundness around', 0.05, 4, 1, 0.01),
    R('sx', 'Width', 0.1, 3, 1),
    R('sy', 'Height', 0.1, 3, 1),
    R('sz', 'Depth', 0.1, 3, 1),
    R('seg', 'Smoothness', 8, 96, 40, 1),
    COL,
  ],
  render(c) {
    const m = cached(c, ['r', 'e1', 'e2', 'sx', 'sy', 'sz', 'seg'], superquad);
    show(c, { ...emptyScene(), items: [{ mesh: m, xf: I4(), mat: matOf(c.P) }] });
  },
});

// ---------------------------------------------------------------- Revolve
const VASE = [
  [0, -1],
  [0.55, -1],
  [0.63, -0.86],
  [0.76, -0.42],
  [0.71, 0],
  [0.47, 0.44],
  [0.33, 0.7],
  [0.37, 0.9],
  [0.44, 1],
];
function revolve(prof, P) {
  const ax = P.axis | 0,
    seg = Math.round(P.seg),
    sweep = P.sweep * (Math.PI / 180),
    full = P.sweep >= 359.5,
    m = prof.length,
    cols = seg + 1,
    o = acc();
  // a point at distance r from the axis, h along it, a round it
  const place = (r, h, a) => (ax ? [h, r * Math.cos(a), -r * Math.sin(a)] : [r * Math.cos(a), h, -r * Math.sin(a)]);
  for (let i = 0; i < m; i++)
    for (let j = 0; j < cols; j++) {
      o.pos.push(...place(prof[i][0], prof[i][1], (j / seg) * sweep));
      o.uv.push(j / seg, i / Math.max(1, m - 1));
    }
  for (let i = 0; i < m - 1; i++)
    for (let j = 0; j < seg; j++) {
      const a = i * cols + j,
        b = a + 1,
        cc = a + cols + 1,
        d = a + cols;
      o.idx.push(a, b, cc, a, cc, d);
      o.em.push(0b011, 0b110);
    }
  const pos = new Float32Array(o.pos),
    nrm = computeNormals(pos, o.idx, weldOf({ pos }, true));
  // outward, away from the axis, whichever way the profile was drawn
  let out = 0;
  for (let i = 0; i < pos.length; i += 3)
    out += ax ? pos[i + 1] * nrm[i + 1] + pos[i + 2] * nrm[i + 2] : pos[i] * nrm[i] + pos[i + 2] * nrm[i + 2];
  if (out < 0) for (let i = 0; i < nrm.length; i++) nrm[i] = -nrm[i];
  o.nrm = Array.from(nrm);
  // lids where the profile ends away from the axis
  if (P.caps && full)
    for (const [i, next] of [
      [0, 1],
      [m - 1, m - 2],
    ]) {
      const [r, h] = prof[i];
      if (r < 1e-3 || m < 2) continue;
      const dir = Math.sign(h - prof[next][1]) || (i ? 1 : -1),
        n = ax ? [dir, 0, 0] : [0, dir, 0],
        base = o.pos.length / 3;
      o.pos.push(...place(0, h, 0));
      o.nrm.push(...n);
      o.uv.push(0.5, 0.5);
      for (let j = 0; j <= seg; j++) {
        const a = (j / seg) * sweep;
        o.pos.push(...place(r, h, a));
        o.nrm.push(...n);
        o.uv.push(0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5);
      }
      for (let j = 0; j < seg; j++) {
        o.idx.push(base, base + 1 + j, base + 2 + j);
        o.em.push(0b010);
      }
    }
  return finish(o);
}
tool({
  type: 'g3revolve',
  label: 'Revolve',
  inputNames: ['line to turn (optional)'],
  desc: 'Spins a line round an axis into a solid: a vase, a bowl, a lamp shade. Plug in a line (Line, Spiral, a traced outline), or use the vase it starts with. Like the Revolve SOP.',
  params: [
    S('axis', 'Spin round', ['Up and down (Y)', 'Side to side (X)'], 0),
    R('sweep', 'How far round', 10, 360, 360, 1, '°'),
    R('seg', 'Steps round', 3, 128, 48, 1),
    B('caps', 'Close the ends', true),
    COL,
  ],
  render(c) {
    const g = sceneOf(c.ins[0]) || emptyScene(),
      curves = g.items.filter(it => it.curve);
    const made = cachedScene(c, g, ['axis', 'sweep', 'seg', 'caps', 'col'], false, () => {
      const ax = c.P.axis | 0;
      // each incoming line, as distance from the axis and height along it
      const profs = curves.length
        ? curves.map(it => {
            const p = bakeCurve(it),
              out = [];
            for (let i = 0; i < p.length; i += 3)
              out.push(ax ? [Math.hypot(p[i + 1], p[i + 2]), p[i]] : [Math.hypot(p[i], p[i + 2]), p[i + 1]]);
            return out;
          })
        : [VASE];
      return {
        ...g,
        items: [
          ...g.items.filter(it => !it.curve),
          ...profs.filter(p => p.length > 1).map(p => ({ mesh: revolve(p, c.P), xf: I4(), mat: matOf(c.P) })),
        ],
      };
    });
    show(c, made);
  },
});

// ---------------------------------------------------------------- Mirror
function mirrorItem(it, k, o) {
  if (it.vol) return null;
  const flip = p => {
    p[k] = 2 * o - p[k];
    return p;
  };
  if (it.inst) {
    // each copy reflected to the other side, and turned the right way out again (a reflection would
    // turn its faces inside out)
    const inst = new Float32Array(it.inst.length);
    for (let q = 0; q < it.inst.length; q += 16) {
      const M = mul(it.xf, it.inst.subarray(q, q + 16));
      for (let col = 0; col < 4; col++) M[col * 4 + k] = -M[col * 4 + k];
      M[12 + k] += 2 * o;
      for (let r = 0; r < 3; r++) M[k * 4 + r] = -M[k * 4 + r];
      inst.set(M, q);
    }
    return { ...it, xf: I4(), inst, iv: newId(), slot: undefined };
  }
  if (it.mesh) {
    const pos = baked(it),
      nrm = worldNormals(it);
    for (let i = 0; i < pos.length; i += 3) {
      pos[i + k] = 2 * o - pos[i + k];
      nrm[i + k] = -nrm[i + k];
    }
    const m = it.mesh;
    return { ...it, xf: I4(), slot: undefined, mesh: makeMesh(pos, nrm, m.uv, new Uint32Array(m.idx), new Uint8Array(m.em)) };
  }
  if (it.curve) {
    const p = bakeCurve(it);
    for (let i = 0; i < p.length; i += 3) flip(p.subarray(i, i + 3));
    return { ...it, xf: I4(), curve: makeCurve(p, it.curve.closed) };
  }
  return null;
}
tool({
  type: 'g3mirror',
  label: 'Mirror',
  desc: 'A mirror copy of everything that comes in, on the other side of a plane you place, beside the original or instead of it. Like the Mirror SOP.',
  params: [
    S('axis', 'Mirror across', ['Left ↔ right (X)', 'Up ↔ down (Y)', 'Front ↔ back (Z)'], 0),
    R('off', 'Mirror position', -3, 3, 0),
    B('keep', 'Keep the original', true),
  ],
  render(c) {
    const g = sceneOf(c.ins[0]) || emptyScene();
    const made = cachedScene(c, g, ['axis', 'off', 'keep'], false, () => {
      const m = g.items.map(it => mirrorItem(it, c.P.axis | 0, c.P.off)).filter(Boolean);
      return { ...g, items: c.P.keep ? [...g.items, ...m] : m };
    });
    show(c, made);
  },
});

// ---------------------------------------------------------------- Carve
function carveRange(P, t) {
  const m = P.anim | 0,
    sp = P.speed;
  let a = 0,
    b = 1;
  if (m === 1) b = (t * sp) % 1;
  else if (m === 2) {
    const ph = (t * sp) % 2;
    if (ph < 1) b = ph;
    else a = ph - 1;
  } else if (m === 3) {
    const head = (t * sp) % (1 + P.len);
    ((a = Math.max(0, head - P.len)), (b = Math.min(1, head)));
  }
  const lo = Math.min(P.from, P.to),
    span = Math.abs(P.to - P.from);
  return [lo + a * span, lo + b * span];
}
// the part of a line between two shares of its length
function carveLine(p, closed, a, b) {
  const n = p.length / 3,
    seg = closed ? n : n - 1,
    L = [0];
  for (let i = 0; i < seg; i++) {
    const j = (i + 1) % n;
    L.push(L[i] + Math.hypot(p[j * 3] - p[i * 3], p[j * 3 + 1] - p[i * 3 + 1], p[j * 3 + 2] - p[i * 3 + 2]));
  }
  const tot = L[seg],
    A = a * tot,
    Bv = b * tot,
    out = [];
  const at = d => {
    let i = 0;
    while (i < seg - 1 && L[i + 1] < d) i++;
    const j = (i + 1) % n,
      f = L[i + 1] > L[i] ? (d - L[i]) / (L[i + 1] - L[i]) : 0;
    return [0, 1, 2].map(k => p[i * 3 + k] + (p[j * 3 + k] - p[i * 3 + k]) * Math.max(0, Math.min(1, f)));
  };
  if (!(tot > 0) || Bv - A < tot * 1e-4) return null;
  out.push(...at(A));
  for (let i = 1; i <= seg; i++) if (L[i] > A && L[i] < Bv) out.push(...p.subarray((i % n) * 3, (i % n) * 3 + 3));
  out.push(...at(Bv));
  return out;
}
tool({
  type: 'g3carve',
  label: 'Carve',
  desc: 'Shows only part of a line, from one point along it to another, and can draw it on over time. Shapes build up from the bottom; copies appear one after another. Like the Carve SOP.',
  params: [
    R('from', 'Start', 0, 1, 0),
    R('to', 'End', 0, 1, 1),
    S('anim', 'Draws itself', ['No', 'Draws on, then starts again', 'Draws on, then off again', 'A piece runs along it'], 1),
    W(R('speed', 'Speed', 0.02, 2, 0.3, 0.01), { anim: [1, 2, 3] }),
    W(R('len', 'Piece length', 0.02, 1, 0.25), { anim: [3] }),
    S('axis', 'Shapes build up along', AXES, 0),
  ],
  render(c) {
    const g = sceneOf(c.ins[0]) || emptyScene(),
      P = c.P,
      moving = (P.anim | 0) > 0;
    const made = cachedScene(c, g, ['from', 'to', 'anim', 'speed', 'len', 'axis'], moving, () => {
      const [a, b] = carveRange(P, c.t),
        ax = AXIS[P.axis | 0];
      const items = g.items.map((it, i) => {
        if (it.curve) {
          const pts = carveLine(bakeCurve(it), it.curve.closed, a, b);
          return pts && { ...it, xf: I4(), curve: { ...makeCurve(pts, false), slot: moving ? slotOf(c, i) : undefined } };
        }
        if (it.inst) {
          const n = it.inst.length / 16,
            s0 = Math.floor(a * n),
            s1 = Math.ceil(b * n);
          return s1 > s0 && { ...it, inst: it.inst.slice(s0 * 16, s1 * 16), iv: newId(), slot: moving ? slotOf(c, i) : undefined };
        }
        if (it.mesh) {
          // the triangles whose middles lie within the shown share of the height
          const m = it.mesh,
            pos = baked(it),
            bb = boundsOf(pos),
            lo = bb.lo[ax],
            span = bb.hi[ax] - lo || 1,
            idx = [],
            em = [];
          for (let q = 0; q < m.idx.length; q += 3) {
            const h = (pos[m.idx[q] * 3 + ax] + pos[m.idx[q + 1] * 3 + ax] + pos[m.idx[q + 2] * 3 + ax]) / 3,
              f = (h - lo) / span;
            if (f >= a && f <= b) (idx.push(m.idx[q], m.idx[q + 1], m.idx[q + 2]), em.push(m.em[q / 3]));
          }
          if (!idx.length) return null;
          return {
            ...it,
            mesh: {
              ...m,
              idx: new Uint32Array(idx),
              em: new Uint8Array(em),
              t: idx.length / 3,
              id: newId(),
              slot: moving ? slotOf(c, i) : undefined,
            },
          };
        }
        return it;
      });
      return { ...g, items: items.filter(Boolean) };
    });
    show(c, made);
  },
});

// ---------------------------------------------------------------- Sprinkle
const DOTS = [() => sphere(1, 10), () => box(1.6, 1.6, 1.6), () => tube(0, 1, 2, 8, true)];
const DOT_MESH = [];
let BALL = null; // what gets sprinkled when nothing is plugged in
tool({
  type: 'g3sprinkle',
  label: 'Sprinkle',
  desc: 'Scatters points evenly over the surface of what comes in, and puts a ball, a cube or a spike on each, standing out from the surface. With nothing plugged in it sprinkles a ball. Like the Sprinkle SOP.',
  params: [
    R('count', 'Points', 10, 5000, 400, 1),
    R('seed', 'Seed', 0, 100, 1, 1),
    R('size', 'Dot size', 0.005, 0.4, 0.05, 0.005),
    R('vary', 'Sizes vary', 0, 1, 0.3),
    S('dot', 'Dots are', ['Balls', 'Cubes', 'Spikes'], 0),
    B('keep', 'Keep the surface', true),
    C('dcol', 'Dot colour', '#ffd27a'),
    R('glow', 'Dot glow', 0, 4, 0.4),
  ],
  render(c) {
    const fed = sceneOf(c.ins[0]),
      g =
        fed && fed.items.some(it => it.mesh)
          ? fed
          : BALL || (BALL = { ...emptyScene(), items: [{ mesh: sphere(1, 24), xf: I4(), mat: matOf({ col: '#3a3f4a' }) }] });
    const made = cachedScene(c, g, ['count', 'seed', 'size', 'vary', 'dot', 'keep', 'dcol', 'glow'], false, () => {
      const P = c.P;
      // every triangle in the scene's own space, and how much area it covers
      const tris = [];
      let total = 0;
      for (const it of g.items) {
        if (!it.mesh || it.inst) continue;
        const p = baked(it),
          ix = it.mesh.idx;
        for (let q = 0; q < ix.length; q += 3) {
          const a = p.subarray(ix[q] * 3, ix[q] * 3 + 3),
            b = p.subarray(ix[q + 1] * 3, ix[q + 1] * 3 + 3),
            cc = p.subarray(ix[q + 2] * 3, ix[q + 2] * 3 + 3),
            n = cross(sub3(b, a), sub3(cc, a)),
            ar = Math.hypot(...n) / 2;
          if (ar <= 0) continue;
          total += ar;
          tris.push({ a, b, c: cc, n: norm(n), at: total });
        }
      }
      const N = Math.round(P.count),
        r = rng(P.seed + 1),
        inst = new Float32Array(N * 16),
        dot = P.dot | 0;
      let w = 0;
      for (let k = 0; k < N && tris.length; k++) {
        const x = r() * total;
        let lo = 0,
          hi = tris.length - 1;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (tris[mid].at < x) lo = mid + 1;
          else hi = mid;
        }
        const t = tris[lo],
          u = Math.sqrt(r()),
          v = r(),
          p = [0, 1, 2].map(q => t.a[q] * (1 - u) + t.b[q] * u * (1 - v) + t.c[q] * u * v),
          s = P.size * (1 - P.vary * r());
        const M = alignTo(t.n, r() * TAU);
        for (let q = 0; q < 12; q++) M[q] *= s;
        // a spike stands on the surface rather than through it
        const lift = dot === 2 ? s : 0;
        M[12] = p[0] + t.n[0] * lift;
        M[13] = p[1] + t.n[1] * lift;
        M[14] = p[2] + t.n[2] * lift;
        inst.set(M, 16 * w++);
      }
      const mesh = DOT_MESH[dot] || (DOT_MESH[dot] = DOTS[dot]());
      const dots = {
        mesh,
        xf: I4(),
        inst: inst.subarray(0, w * 16),
        iv: newId(),
        mat: { kind: 0, col: hexRGB(P.dcol), rough: 0.4, metal: 0, emit: P.glow },
      };
      return { ...g, items: [...(P.keep ? g.items : []), ...(w ? [dots] : [])] };
    });
    show(c, made);
  },
});

// ---------------------------------------------------------------- Trace
const TRACE_BY = ['Brightness', 'Darkness', 'Red', 'Green', 'Blue', 'Colourfulness'];
add({
  type: 'g3trace',
  label: 'Trace',
  inputs: 1,
  optionalInput: false,
  inputNames: ['picture'],
  desc: 'Traces the outlines of a picture into 3D: as lines, or as solid flat shapes with depth, like a cookie cutter. Follows a moving picture. Like the Trace SOP.',
  params: [
    S('by', 'Trace by', TRACE_BY, 0),
    R('thr', 'Threshold', 0.02, 0.98, 0.5),
    S('make', 'Make', ['Outlines (lines)', 'Solid shapes with depth'], 0),
    W(R('depth', 'Depth', 0, 1, 0.15), { make: [1] }),
    W(R('lw', 'Line thickness', 0.002, 0.06, 0.012, 0.001), { make: [0] }),
    R('detail', 'Detail', 16, 200, 96, 1),
    R('smooth', 'Smooth the outlines', 0, 3, 1, 1),
    R('min', 'Leave out small specks', 0, 60, 6, 1),
    R('size', 'Size', 0.5, 8, 3),
    COL,
  ],
  render(c) {
    const P = c.P,
      s = c.state,
      src = c.ins[0];
    if (!src) return show(c, emptyScene());
    const gw = Math.round(P.detail),
      gh = Math.max(8, Math.round((gw * src.h) / src.w));
    s.hold = s.hold || {};
    const px = c.eng.readSmallLater(src, gw, gh, s.hold, c.t);
    // a quick fingerprint of the pixels, so a still picture is traced once and not every frame
    let sum = 0;
    for (let i = 0; i < px.length; i += 13) sum = (sum * 31 + px[i]) | 0;
    const key = [gw, gh, P.by, P.thr, P.make, P.depth, P.lw, P.smooth, P.min, P.size, P.col, sum].join('|');
    if (s.key !== key || !s.made) {
      s.key = key;
      const f = new Float32Array(gw * gh),
        by = P.by | 0;
      for (let i = 0; i < gw * gh; i++) {
        const r = px[i * 4] / 255,
          g = px[i * 4 + 1] / 255,
          b = px[i * 4 + 2] / 255;
        f[i] =
          by === 0
            ? 0.299 * r + 0.587 * g + 0.114 * b
            : by === 1
              ? 1 - (0.299 * r + 0.587 * g + 0.114 * b)
              : by === 2
                ? r
                : by === 3
                  ? g
                  : by === 4
                    ? b
                    : Math.max(r, g, b) - Math.min(r, g, b);
      }
      const mat = matOf(P),
        items = [];
      if ((P.make | 0) === 1) {
        const m = solidFrom(f, gw, gh, P.thr, P.size, P.depth * P.size);
        if (m) items.push({ mesh: { ...m, slot: slotOf(c, 's') }, xf: I4(), mat });
      } else {
        const unit = P.size / Math.max(1, gh - 1),
          cx = (gw - 1) / 2,
          cy = (gh - 1) / 2;
        outlines(f, gw, gh, P.thr, { minLen: P.min, smooth: Math.round(P.smooth) })
          .slice(0, 80)
          .forEach((l, i) => {
            const pts = [];
            for (const [x, y] of l.pts) pts.push((x - cx) * unit, (y - cy) * unit, 0);
            items.push({ curve: { ...makeCurve(pts, l.closed), slot: slotOf(c, i) }, xf: I4(), mat: { ...mat, lw: P.lw } });
          });
      }
      s.made = { ...emptyScene(), items };
    }
    show(c, s.made);
  },
});

// ---------------------------------------------------------------- Text 3D
const FONTS = [
  '-apple-system,Segoe UI,Helvetica,Arial,sans-serif',
  'Georgia,Times New Roman,serif',
  'ui-monospace,Menlo,Consolas,monospace',
  'Impact,Haettenschweiler,Arial Narrow,sans-serif',
];
function textMesh(P) {
  const px = Math.round(48 * P.detail),
    lead = Math.round(px * 1.2),
    pad = Math.round(px * 0.25),
    lines = String(P.text || ' ').split('\n'),
    cv = document.createElement('canvas'),
    g = cv.getContext('2d'),
    font = `${[400, 700, 900][P.weight | 0]} ${px}px ${FONTS[P.font | 0]}`;
  g.font = font;
  const wide = Math.max(1, ...lines.map(l => g.measureText(l).width));
  cv.width = Math.min(4096, Math.ceil(wide + pad * 2));
  cv.height = Math.min(4096, lead * lines.length + pad * 2);
  g.font = font;
  g.fillStyle = '#fff';
  g.textBaseline = 'middle';
  const al = P.align | 0;
  g.textAlign = ['center', 'left', 'right'][al];
  const x = al === 0 ? cv.width / 2 : al === 1 ? pad : cv.width - pad;
  lines.forEach((l, i) => g.fillText(l, x, pad + lead * (i + 0.5)));
  const W = cv.width,
    H = cv.height,
    d = g.getImageData(0, 0, W, H).data,
    f = new Float32Array(W * H);
  // the field's first row is the bottom of the picture
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) f[j * W + i] = d[((H - 1 - j) * W + i) * 4 + 3] / 255;
  return solidFrom(f, W, H, 0.5, (P.size * (H - 1)) / lead, P.depth * P.size);
}
add({
  type: 'g3text',
  label: 'Text 3D',
  desc: 'Solid 3D letters with a front, a back and sides, from any words you type, in a few fonts. Light them, bend them, copy them. Like the Text SOP.',
  params: [
    T('text', 'Text', 'SPECTRA', 3),
    S('font', 'Font', ['Sans', 'Serif', 'Mono', 'Condensed'], 0),
    S('weight', 'Weight', ['Regular', 'Bold', 'Black'], 1),
    S('align', 'Lines line up', ['In the middle', 'On the left', 'On the right'], 0),
    R('size', 'Letter size', 0.2, 6, 1.4),
    R('depth', 'Depth', 0, 1, 0.25),
    R('detail', 'Detail', 0.5, 3, 1, 0.1),
    COL,
  ],
  render(c) {
    const m = cached(c, ['text', 'font', 'weight', 'align', 'size', 'depth', 'detail'], textMesh);
    show(c, { ...emptyScene(), items: m ? [{ mesh: m, xf: I4(), mat: matOf(c.P) }] : [] });
  },
});

// ---------------------------------------------------------------- Trail
// an old frame's object drawn alongside the new one needs its own GPU copy, not the slot the new one refills
const NOSLOT = new WeakMap();
const own = m => {
  if (!m?.slot) return m;
  let k = NOSLOT.get(m);
  if (!k) NOSLOT.set(m, (k = { ...m, slot: undefined }));
  return k;
};
tool({
  type: 'g3trail',
  label: 'Trail',
  desc: 'A moving object leaves copies of itself behind, shrinking or fading as they get older. Put it after anything that moves (Transform 3D with spin, an effector, Noise). Like the Trail SOP.',
  params: [
    R('count', 'Copies', 2, 60, 12, 1),
    R('gap', 'Time between copies', 0.01, 0.5, 0.05, 0.01, 's'),
    S('older', 'Older copies', ['Shrink', 'Fade darker', 'Shrink and fade', 'Stay the same'], 2),
  ],
  render(c) {
    const g = sceneOf(c.ins[0]) || emptyScene(),
      s = c.state,
      P = c.P,
      n = Math.round(P.count);
    s.snaps = s.snaps || [];
    if (c.t < (s.last ?? -1)) s.snaps = [];
    if (s.last === undefined || c.t - s.last >= P.gap || c.t < s.last) {
      s.last = c.t;
      s.snaps.unshift(g.items.filter(it => !it.vol));
    }
    s.snaps.length = Math.min(s.snaps.length, n + 1);
    const items = [...g.items],
      shrink = (P.older | 0) === 0 || (P.older | 0) === 2,
      fade = (P.older | 0) === 1 || (P.older | 0) === 2;
    for (let k = 1; k < s.snaps.length; k++) {
      const age = k / (n + 1),
        f = 1 - age;
      for (const it of s.snaps[k]) {
        let xf = it.xf;
        if (shrink && !it.inst) {
          const b = it.mesh?.bounds || (it.curve && boundsOf(it.curve.pts)),
            wc = b ? apply(it.xf, b.c) : [it.xf[12], it.xf[13], it.xf[14]];
          xf = mul(compose(wc, [0, 0, 0], [f, f, f]), mul(compose([-wc[0], -wc[1], -wc[2]]), it.xf));
        }
        let mat = it.mat;
        if (fade && mat) {
          const k2 = 1 - age * 0.85;
          mat = { ...mat, col: (mat.col || [1, 1, 1]).map(v => v * k2), emit: (mat.emit || 0) * k2 };
        }
        items.push({ ...it, xf, mat, slot: undefined, mesh: own(it.mesh), curve: own(it.curve) });
      }
    }
    show(c, { ...g, items });
  },
});

// ---------------------------------------------------------------- Signal line
add({
  type: 'g3sigline',
  label: 'Signal line',
  desc: 'The last seconds of a value drawn as a 3D line, a ring or a coil that grows and shrinks with it: wire any signal onto Value. Like CHOP to SOP.',
  params: [
    R('value', 'Value (wire a signal here)', 0, 1, 0.5),
    R('secs', 'Seconds kept', 1, 30, 8, 0.5, 's'),
    S('shape', 'Draw as', ['A line', 'A ring', 'A coil'], 0),
    R('len', 'Length', 0.5, 10, 4),
    R('height', 'Height', 0.1, 5, 1.5),
    R('lw', 'Thickness', 0.005, 0.2, 0.03, 0.005),
    COL,
    R('glow', 'Glow', 0, 4, 0.6),
  ],
  render(c) {
    const s = c.state,
      P = c.P,
      N = 240;
    s.buf = s.buf || [];
    const last = s.buf[s.buf.length - 2];
    if (last !== undefined && c.t < last) s.buf.length = 0;
    if (last === undefined || c.t > last) s.buf.push(c.t, P.value);
    else s.buf[s.buf.length - 1] = P.value;
    while (s.buf.length > 4 && s.buf[2] < c.t - P.secs - 0.5) s.buf.splice(0, 2);
    const b = s.buf,
      t0 = c.t - P.secs,
      pts = [],
      shape = P.shape | 0;
    let j = 0;
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1),
        tt = t0 + u * P.secs;
      while (j + 2 < b.length && b[j + 2] <= tt) j += 2;
      const v = b[j] <= tt + 1e-6 ? b[j + 1] : b[1];
      if (shape === 1) {
        const a = u * TAU,
          r = P.len * 0.25 + (v - 0.5) * P.height;
        pts.push(Math.cos(a) * r, Math.sin(a) * r, 0);
      } else if (shape === 2) {
        const a = u * TAU * 4,
          r = 0.1 + v * P.height * 0.5;
        pts.push((u - 0.5) * P.len, Math.cos(a) * r, Math.sin(a) * r);
      } else pts.push((u - 0.5) * P.len, (v - 0.5) * P.height, 0);
    }
    const mat = { ...matOf(P), emit: P.glow, lw: P.lw };
    show(c, { ...emptyScene(), items: [{ curve: { ...makeCurve(pts, false), slot: slotOf(c, 0) }, xf: I4(), mat }] });
  },
});
