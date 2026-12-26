// Axiom: the parts of a machine that never stops rebuilding itself, as a chain of ordinary 3D nodes. A point layout,
// a recursive spread, a set of mechanical shapes, one shape on every point, a noise field, colours, movement along
// one axis at a time, parts that slide out, sampled surface points, lines of light growing from them, their
// colour, glowing parts, number labels, a moving camera, a pixel stretch and a telemetry layer.
// They pass on ordinary 3D scenes, so they mix with Cloner, the effectors, Material, Camera and the rest.
import { R, S, C, B, G } from '../kit.js';
import { freeSceneTargets } from '../r3d.js';
import { drawScene } from '../geo/render.js';
import { I4, box, mul, compose, acc, finish, emptyScene, sceneOf, sceneBounds, hexRGB, newId } from '../geo/core.js';
import { BEAM } from '../geo/beams.js';
import { cutToParts } from '../geo/parts.js';
import { noise3, itemsKey } from './build-3d-tools.js';
import { popStatus, bumpPopStatus } from '../pops/core.js';

export const AXIOM_NODES = [];
const add = d =>
  AXIOM_NODES.push({ cat: 'geo', shelf: 'sopaxiom', depth: true, optionalInput: true, inputs: 1, geoIn: [0], dispose, ...d });
function dispose(st, e) {
  e.free(st.tiles?.rt);
  freeSceneTargets(e, st);
}
const show = (c, scene) => {
  c.out.geo = scene;
  drawScene(c, scene, { quick: true });
};
function note(c, key) {
  if ((popStatus.get(c.node)?.note || '') === (key || '')) return;
  popStatus.set(c.node, { demo: false, note: key || '' });
  bumpPopStatus();
}
const NEED = {
  parts: [
    'no parts · wire in a 3D set of parts',
    'This node works on many parts at once. Wire any 3D shape, a picture or a Cloner into it; a shape is cut into parts.',
  ],
};

// ---------------------------------------------------------------- small maths
const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = x => ((x = clamp01(x)), x * x * (3 - 2 * x));
// a number from 0 to 1 that is always the same for the same two whole numbers
function h2(a, b) {
  let x = Math.imul((a | 0) ^ 0x5bd1e995, 0x7feb352d) ^ Math.imul((b | 0) + 0x9e3779b9, 0x846ca68b);
  x ^= x >>> 15;
  x = Math.imul(x, 0x2c1b3c6d);
  x ^= x >>> 12;
  x = Math.imul(x, 0x297a2d39);
  return ((x ^ (x >>> 15)) >>> 0) / 4294967296;
}
function rng(seed) {
  let i = 0;
  return () => h2(seed | 0, i++);
}

// ---------------------------------------------------------------- sets of parts
// A set of parts is an ordinary set of clones (item.inst, icol, iglow, cid) that also says, in item.ax, which way
// each part faces (0 x, 1 y, 2 z), which side (+1 or -1), and what sort it is (block, plate, beam).
const BLOCK = 0,
  PLATE = 1,
  BEAM_K = 2;
// A picture, or a plain shape, wired into a node that needs parts: the picture is cut into a wall of small tiles,
// each in the colour of that bit of the picture (its dark bits left out). A shape is cut into parts (geo/parts.js); one
// that changes shape every frame, which would have to be cut again each time, is left in one piece.
const TILE = box(1, 1, 1);
function partsFrom(c, rt) {
  const g = sceneOf(rt);
  if (!g) return emptyScene();
  if (g.items.some(it => it.beam) || setsOf(g).length) return g;
  if (rt.geo) {
    const own = g.items.filter(it => it.mesh && !it.labels && !it.vol),
      s = c.state,
      key = own.map(it => it.mesh.id + '@' + Array.prototype.join.call(it.xf)).join('|');
    if (s.cutKey !== key) {
      // the same thing again and again in a moment: something that never stands still
      s.cutRun = c.t - (s.cutAt ?? -9) < 0.12 && c.t !== s.cutAt ? (s.cutRun || 0) + 1 : 0;
      s.cutAt = c.t;
      s.cutKey = key;
      s.cut = s.cutRun > 8 ? null : cutToParts(own);
      s.cutOf = own.map(it => it.mesh);
    }
    if (!s.cut) return { ...g, items: g.items.map(it => (own.includes(it) ? { ...it, inst: I4() } : it)) };
    // how it looks is not cut, so a colour that changes or a picture that moves is passed on as it is
    const look = new Map(own.map((it, i) => [s.cutOf[i], it]));
    return {
      ...g,
      items: [...g.items.filter(it => !own.includes(it)), ...s.cut.map(q => ({ ...q, mat: look.get(q.from)?.mat ?? q.mat }))],
    };
  }
  const s = c.state,
    asp = rt.w / rt.h,
    nx = Math.max(8, Math.round(34 * Math.min(1, asp * 1.2))),
    ny = Math.max(8, Math.round(nx / asp)),
    n = nx * ny,
    px = c.eng.readSmall(rt, nx, ny, (s.tiles ||= {})),
    inst = new Float32Array(n * 16),
    icol = new Float32Array(n * 3),
    size = 2 / ny,
    ax = { axis: new Uint8Array(n).fill(2), side: new Int8Array(n).fill(1), kind: new Uint8Array(n) };
  for (let i = 0; i < n; i++) {
    const r = px[i * 4] / 255,
      gr = px[i * 4 + 1] / 255,
      b = px[i * 4 + 2] / 255,
      l = Math.max(r, gr, b),
      k = l < 0.06 ? 0 : size * 0.86,
      o = i * 16;
    inst[o] = inst[o + 5] = k;
    inst[o + 10] = k * 0.6;
    inst[o + 12] = ((i % nx) + 0.5 - nx / 2) * size;
    inst[o + 13] = (Math.floor(i / nx) + 0.5) * size - 1;
    inst[o + 15] = 1;
    icol.set([r, gr, b], i * 3);
  }
  return {
    ...g,
    items: [
      {
        mesh: TILE,
        xf: I4(),
        mat: { kind: 0, col: [1, 1, 1], rough: 0.6, metal: 0, emit: 0 },
        inst,
        icol,
        ax,
        slot: 'x' + c.node.id + ':t',
        tiled: true,
      },
    ],
  };
}
const setsOf = g => g.items.filter(it => it.inst && it.mesh && !it.beam && !it.labels);
function axOf(it) {
  const n = it.inst.length / 16;
  if (it.ax && it.ax.axis.length === n) return it.ax;
  // parts from somewhere else (a Cloner): each faces along its longest side
  const ax = { axis: new Uint8Array(n), side: new Int8Array(n), kind: new Uint8Array(n) };
  const b = it.mesh.bounds;
  for (let i = 0; i < n; i++) {
    const m = it.inst,
      o = i * 16,
      L = [0, 1, 2].map(a => Math.hypot(m[o + a * 4], m[o + a * 4 + 1], m[o + a * 4 + 2]) * (b.hi[a] - b.lo[a]));
    ax.axis[i] = L[0] >= L[1] && L[0] >= L[2] ? 0 : L[1] >= L[2] ? 1 : 2;
    ax.side[i] = h2(i, 3) < 0.5 ? -1 : 1;
    ax.kind[i] = BLOCK;
  }
  return ax;
}
// two sets of arrays used turn about, so the one the graphics card is reading is never the one being written
function arrays(st, key, n, src) {
  const all = (st.arr ||= {});
  let p = all[key];
  if (!p || p.n !== n) {
    const one = () => ({ inst: new Float32Array(n * 16), icol: new Float32Array(n * 3), iglow: new Float32Array(n) });
    p = all[key] = { n, k: 0, sets: [one(), one()] };
  }
  p.k ^= 1;
  const A = p.sets[p.k];
  if (src) {
    A.inst.set(src.inst);
    if (src.icol) A.icol.set(src.icol);
    else A.icol.fill(1);
    if (src.iglow) A.iglow.set(src.iglow);
    else A.iglow.fill(0);
  }
  return A;
}
// the box round every part, worked out once in one go (sceneBounds takes it as it is)
function boxOf(inst, mesh) {
  const b = mesh.bounds,
    cx = b.c[0],
    cy = b.c[1],
    cz = b.c[2],
    ex = (b.hi[0] - b.lo[0]) / 2,
    ey = (b.hi[1] - b.lo[1]) / 2,
    ez = (b.hi[2] - b.lo[2]) / 2,
    lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (let o = 0; o < inst.length; o += 16)
    for (let q = 0; q < 3; q++) {
      const m = inst[o + 12 + q] + inst[o + q] * cx + inst[o + 4 + q] * cy + inst[o + 8 + q] * cz,
        e = Math.abs(inst[o + q]) * ex + Math.abs(inst[o + 4 + q]) * ey + Math.abs(inst[o + 8 + q]) * ez;
      if (m - e < lo[q]) lo[q] = m - e;
      if (m + e > hi[q]) hi[q] = m + e;
    }
  if (!(lo[0] <= hi[0])) (lo.fill(0), hi.fill(0));
  const c = [0, 1, 2].map(q => (lo[q] + hi[q]) / 2);
  return { of: inst, lo, hi, c, r: Math.hypot(hi[0] - c[0], hi[1] - c[1], hi[2] - c[2]) };
}
const remade = (c, it, i, A, ax) => ({
  ...it,
  inst: A.inst,
  icol: A.icol,
  iglow: A.iglow,
  ax,
  iv: newId(),
  slot: 'x' + c.node.id + ':' + i,
  ibox: boxOf(A.inst, it.mesh),
});

// ---------------------------------------------------------------- meshes, all inside a box one unit across
function addBox(o, cx, cy, cz, w, h, d, bev = 0) {
  const H = [w / 2, h / 2, d / 2],
    C0 = [cx, cy, cz],
    b = Math.min(bev, H[0], H[1], H[2]) * 0.98;
  const quad = (P, n) => {
    const s = o.pos.length / 3;
    for (const p of P) {
      o.pos.push(p[0] + C0[0], p[1] + C0[1], p[2] + C0[2]);
      o.nrm.push(...n);
      o.uv.push(p[0] / w + 0.5, p[1] / h + 0.5);
    }
    if (P.length === 4) {
      o.idx.push(s, s + 1, s + 2, s, s + 2, s + 3);
      o.em.push(1, 2);
    } else {
      o.idx.push(s, s + 1, s + 2);
      o.em.push(7);
    }
  };
  for (let a = 0; a < 3; a++)
    for (const s of [1, -1]) {
      const u = (a + 1) % 3,
        v = (a + 2) % 3,
        n = [0, 0, 0];
      n[a] = s;
      quad(
        [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ].map(([i, j]) => {
          const p = [0, 0, 0];
          p[a] = s * H[a];
          p[u] = i * (H[u] - b);
          p[v] = j * (H[v] - b);
          return p;
        }),
        n,
      );
    }
  if (!(b > 0)) return;
  const R2 = Math.SQRT1_2,
    R3 = 1 / Math.sqrt(3);
  for (let a = 0; a < 3; a++) {
    const u = (a + 1) % 3,
      v = (a + 2) % 3;
    for (const i of [1, -1])
      for (const j of [1, -1]) {
        const n = [0, 0, 0];
        n[u] = i * R2;
        n[v] = j * R2;
        const pt = (t, k) => {
          const p = [0, 0, 0];
          p[a] = t * (H[a] - b);
          p[u] = i * (H[u] - (k ? b : 0));
          p[v] = j * (H[v] - (k ? 0 : b));
          return p;
        };
        quad([pt(-1, 0), pt(1, 0), pt(1, 1), pt(-1, 1)], n);
      }
  }
  for (const i of [1, -1])
    for (const j of [1, -1])
      for (const k of [1, -1]) {
        const s = [i, j, k];
        quad(
          [0, 1, 2].map(a => s.map((g, q) => g * (H[q] - (q === a ? 0 : b)))),
          s.map(g => g * R3),
        );
      }
}
const built = f => {
  const o = acc();
  f(o);
  return finish(o);
};
// The mechanical set. z is the way a part faces.
const SHAPES = [
  ['Block', (o, b) => addBox(o, 0, 0, 0, 1, 1, 1, b)],
  [
    'Plate',
    (o, b, d) => {
      addBox(o, 0, 0, -0.2, 1, 1, 0.6, b);
      const n = Math.max(2, Math.round(d * 0.6));
      for (let i = 0; i < n; i++) addBox(o, -0.5 + (i + 0.5) / n, 0.08 * (i % 2 ? 1 : -1), 0.3, 0.62 / n, 0.72, 0.4, b * 0.4);
    },
  ],
  [
    'Beam',
    (o, b, d) => {
      addBox(o, 0, 0, 0, 0.62, 0.62, 1, b);
      const n = Math.max(3, d);
      for (let i = 0; i < n; i++) addBox(o, 0, 0, -0.5 + (i + 0.5) / n, 1, 1, 0.34 / n, 0);
    },
  ],
  [
    'Fins',
    (o, b, d) => {
      addBox(o, 0, 0, -0.35, 1, 1, 0.3, b);
      for (let i = 0; i < d; i++) addBox(o, -0.5 + (i + 0.5) / d, 0, 0.15, 0.42 / d, 0.94, 0.7, 0);
    },
  ],
  [
    'Broken block',
    (o, b) => {
      addBox(o, -0.18, -0.12, -0.1, 0.64, 0.76, 0.8, b);
      addBox(o, 0.33, -0.28, -0.18, 0.34, 0.44, 0.64, b);
      addBox(o, 0.3, 0.27, 0.05, 0.36, 0.46, 0.5, b);
      addBox(o, -0.27, 0.38, 0.14, 0.4, 0.2, 0.72, b * 0.6);
      addBox(o, -0.05, -0.1, 0.41, 0.3, 0.3, 0.18, b * 0.6);
    },
  ],
  [
    'Pins',
    (o, b, d) => {
      addBox(o, 0, 0, -0.38, 1, 1, 0.24, b);
      const n = Math.max(2, Math.round(d / 2.4));
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          const h = 0.25 + 0.5 * h2(i * 7 + 1, j * 5 + 2);
          addBox(o, -0.5 + (i + 0.5) / n, -0.5 + (j + 0.5) / n, -0.26 + h / 2, 0.52 / n, 0.52 / n, h, 0);
        }
    },
  ],
];
const UNIT = built(o => addBox(o, 0, 0, 0, 1, 1, 1, 0));

// ---------------------------------------------------------------- 01 points
// A few big volumes, each cut in two again and again across its longest side until there are enough pieces.
function layout(P) {
  const rand = rng(P.seed * 977 + 13),
    seeds = [],
    put = (x, y, z, w, h, d, k = 1) => seeds.push({ c: [x, y, z], s: [w, h, d], k });
  const form = P.form | 0,
    rr = (a, b) => a + (b - a) * rand();
  if (form === 0) {
    put(0, 0, 0, 1.15, 1.7, 1.05, 1.4);
    put(0, 0, 0, 3.3, 0.34, 0.5, 1.2);
    put(0, 0.1, 0, 0.42, 0.42, 3.1, 1.2);
    put(0, 0, 0, 0.36, 3.2, 0.36, 1);
    for (let i = 0; i < 12; i++) {
      const a = i % 3,
        s = i & 1 ? 1 : -1,
        p = [rr(-0.7, 0.7), rr(-0.8, 0.8), rr(-0.7, 0.7)],
        z = [rr(0.18, 0.5), rr(0.14, 0.5), rr(0.18, 0.5)];
      p[a] = s * rr(0.75, 1.6);
      z[a] = rr(0.3, 1.1);
      put(...p, ...z, 0.7);
    }
    for (let i = 0; i < 8; i++) put(rr(-1.5, 1.5), rr(-1.2, 1.2), rr(-1.3, 1.3), rr(0.4, 1.3), 0.035, rr(0.3, 1), 0.7);
  } else if (form === 1) {
    put(0, -0.9, 0, 3.6, 0.2, 3.6, 1.2);
    for (let i = 0; i < 34; i++) {
      const x = Math.round(rr(-6, 6)) * 0.26,
        z = Math.round(rr(-6, 6)) * 0.26,
        far = Math.hypot(x, z) / 2,
        h = 0.15 + 2.3 * Math.pow(rand(), 2.2) * (1.15 - far * 0.7);
      put(x, -0.8 + h / 2, z, rr(0.18, 0.46), Math.max(0.12, h), rr(0.18, 0.46), 0.8);
    }
  } else if (form === 2) {
    // square frames one behind another, with a way through the middle
    for (let i = 0; i < 9; i++) {
      const z = (i - 4) * 0.42,
        R0 = rr(0.55, 1.05),
        t = rr(0.16, 0.42),
        d = rr(0.12, 0.34);
      put(0, R0 + t / 2, z, 2 * R0 + 2 * t, t, d, 1);
      put(0, -R0 - t / 2, z, 2 * R0 + 2 * t, t, d, 1);
      put(R0 + t / 2, 0, z, t, 2 * R0, d, 0.9);
      put(-R0 - t / 2, 0, z, t, 2 * R0, d, 0.9);
    }
  } else {
    // decks held up by columns
    for (let i = 0; i < 7; i++) put(rr(-0.25, 0.25), (i - 3) * 0.42, rr(-0.25, 0.25), rr(1.4, 2.6), rr(0.05, 0.2), rr(1.4, 2.6), 1.1);
    for (let i = 0; i < 12; i++) put(rr(-0.95, 0.95), rr(-0.7, 0.7), rr(-0.95, 0.95), rr(0.08, 0.2), rr(0.8, 2.2), rr(0.08, 0.2), 0.6);
  }
  const area = b => (b.s[0] * b.s[1] + b.s[1] * b.s[2] + b.s[0] * b.s[2]) * b.k,
    total = seeds.reduce((a, b) => a + area(b), 0),
    out = [];
  const cut = (b, n, from, deep) => {
    if (n <= 1 || deep > 14) {
      out.push({ ...b, from });
      return;
    }
    const L = b.s,
      long = L[0] >= L[1] && L[0] >= L[2] ? 0 : L[1] >= L[2] ? 1 : 2,
      a = rand() < 0.8 ? long : Math.floor(rand() * 3),
      f = rand() < 0.3 ? 0.5 : rr(0.2, 0.8),
      n1 = Math.max(1, Math.min(n - 1, Math.round(n * f))),
      A = { c: [...b.c], s: [...b.s] },
      Bb = { c: [...b.c], s: [...b.s] };
    A.s[a] = L[a] * f;
    Bb.s[a] = L[a] * (1 - f);
    A.c[a] = b.c[a] - L[a] / 2 + A.s[a] / 2;
    Bb.c[a] = b.c[a] + L[a] / 2 - Bb.s[a] / 2;
    cut(A, n1, from, deep + 1);
    cut(Bb, n - n1, from, deep + 1);
  };
  for (const s of seeds) cut(s, Math.max(1, Math.round((P.count * area(s)) / total)), s, 0);
  const keep = out.filter((_, i) => h2(i, P.seed * 31 + 5) >= P.voids),
    n = keep.length,
    A = { inst: new Float32Array(n * 16), icol: new Float32Array(n * 3).fill(1), iglow: new Float32Array(n) },
    ax = { axis: new Uint8Array(n), side: new Int8Array(n), kind: new Uint8Array(n) },
    cid = new Float32Array(n);
  keep.forEach((b, i) => {
    // it faces out of the volume it was cut from, through the nearest side
    let best = -1,
      a = 0;
    for (let q = 0; q < 3; q++) {
      const v = Math.abs(b.c[q] - b.from.c[q]) + b.s[q] / 2 - b.from.s[q] / 2 + (1 - b.from.s[q] / 4);
      if (v > best) ((best = v), (a = q));
    }
    const side = b.c[a] >= b.from.c[a] ? 1 : -1,
      s = b.s.map(v => Math.max(0.006, v * (1 - P.gap) - 0.004));
    const grow = P.relief * Math.pow(h2(i, 77), 3) * 0.9;
    s[a] += grow;
    const o = i * 16,
      c0 = [...b.c];
    c0[a] += (side * grow) / 2;
    place(A.inst, o, c0, s, a, P.size);
    const srt = [...s].sort((x, y) => x - y);
    ax.axis[i] = a;
    ax.side[i] = side;
    ax.kind[i] = srt[0] / srt[1] < 0.24 ? PLATE : srt[2] / srt[1] > 2.6 ? BEAM_K : BLOCK;
    cid[i] = i;
  });
  return { ...A, ax, cid, n };
}
// a part at c, s across, whose own z points along axis a (its x and y take the other two)
function place(m, o, c, s, a, k = 1) {
  m.fill(0, o, o + 16);
  const u = (a + 1) % 3,
    v = (a + 2) % 3;
  m[o + u] = s[u] * k;
  m[o + 4 + v] = s[v] * k;
  m[o + 8 + a] = s[a] * k;
  for (let q = 0; q < 3; q++) m[o + 12 + q] = c[q] * k;
  m[o + 15] = 1;
}
const GRAPH_MAT = { kind: 0, col: [0.35, 0.35, 0.38], rough: 0.35, metal: 0.8, emit: 0 };
const cachedOn = (c, key, make) => {
  if (c.state.key !== key || !c.state.made) ((c.state.key = key), (c.state.made = make()));
  return c.state.made;
};
add({
  type: 'axpoints',
  label: 'Axiom points',
  inputs: 0,
  geoIn: [],
  desc: 'A machine’s worth of points, each with its own size and the way it faces: a few big volumes cut in two again and again. A deconstructed machine, a miniature city, a tunnel of frames or a stack of decks. Put shapes on them with Put shapes on points.',
  presets: [
    { n: 'Machine', p: { form: 0 } },
    { n: 'Miniature city', p: { form: 1, relief: 0.5 } },
    { n: 'Tunnel of frames', p: { form: 2, relief: 0.3 } },
    { n: 'Decks', p: { form: 3 } },
    { n: 'Coarse', p: { count: 420, gap: 0.05 } },
  ],
  params: [
    S('form', 'Built like', ['A machine', 'A miniature city', 'A tunnel of frames', 'A stack of decks'], 0),
    R('count', 'Points', 50, 8000, 1300, 1),
    R('size', 'Size', 0.2, 4, 1),
    R('voids', 'Missing pieces', 0, 0.9, 0.18),
    R('gap', 'Gap between pieces', 0, 0.8, 0.1),
    R('relief', 'Uneven surface', 0, 1.5, 0.35),
    R('seed', 'Shuffle', 0, 100, 3, 1),
  ],
  render(c) {
    const P = c.P,
      key = [P.form, P.count, P.size, P.voids, P.gap, P.relief, P.seed].join('|');
    const it = cachedOn(c, key, () => {
      const L = layout(P);
      return {
        mesh: UNIT,
        xf: I4(),
        mat: GRAPH_MAT,
        inst: L.inst,
        icol: L.icol,
        iglow: L.iglow,
        cid: L.cid,
        cn: L.n,
        ax: L.ax,
        iv: newId(),
        slot: 'x' + c.node.id,
        ibox: boxOf(L.inst, UNIT),
      };
    });
    show(c, { ...emptyScene(), items: it.inst.length ? [it] : [] });
  },
});

// ---------------------------------------------------------------- 02 recursive spread
const DIRS = [
  [0, 1],
  [0, -1],
  [2, 1],
  [2, -1],
  [1, 1],
  [1, -1],
];
add({
  type: 'axspread',
  label: 'Recursive spread',
  inputNames: ['points or parts'],
  desc: 'Repeats the whole layout on itself: smaller copies stand out along the axes, each with smaller copies of its own, joined back to the middle by thin beams.',
  params: [
    R('levels', 'Copies of copies', 0, 3, 2, 1),
    R('arms', 'Directions', 1, 6, 4, 1),
    R('reach', 'How far out', 0.2, 3, 1.25),
    R('shrink', 'Size of each copy', 0.1, 0.9, 0.34),
    R('max', 'Most parts in all', 200, 12000, 2600, 10),
    B('links', 'Beams joining them', true),
    R('open', 'Spread the middle apart', 0, 1, 0),
    R('seed', 'Shuffle', 0, 100, 1, 1),
  ],
  notes: NEED,
  render(c) {
    const P = c.P,
      g = partsFrom(c, c.ins[0]),
      sets = setsOf(g);
    note(c, sets.length ? '' : 'parts');
    if (!sets.length) return show(c, g);
    const it = cachedOn(c, itemsKey(sets) + JSON.stringify(P), () => spread(c, sets[0], P));
    show(c, { ...g, items: [it, ...g.items.filter(x => !sets.includes(x))] });
  },
});
function spread(c, src, P) {
  const n0 = src.inst.length / 16,
    sax = axOf(src),
    B0 = boxOf(src.inst, src.mesh),
    R0 = B0.r * 0.72;
  // where every copy stands: size, place, and which of the whole's axes each of its own becomes
  const spots = [{ s: 1, p: [0, 0, 0], t: 0, d: 0 }],
    arms = Math.round(P.arms);
  let last = [spots[0]];
  for (let L = 1; L <= Math.round(P.levels); L++) {
    const next = [];
    for (const q of last)
      for (let i = 0; i < arms; i++) {
        const [a, s] = DIRS[i],
          p = [...q.p],
          j = h2(next.length + L * 97, P.seed + 7);
        p[a] += s * R0 * P.reach * q.s * (0.8 + 0.5 * j);
        p[(a + 1) % 3] += (h2(next.length, P.seed + L * 11) - 0.5) * R0 * q.s * 0.8;
        p[(a + 2) % 3] += (h2(next.length, P.seed + L * 13) - 0.5) * R0 * q.s * 0.8;
        next.push({ s: q.s * P.shrink * (0.6 + 0.8 * j), p, t: (q.t + 1 + i) % 3, d: L, from: q });
      }
    spots.push(...next);
    last = next;
  }
  // the budget: the first keeps all it can, the copies share the rest
  const max = Math.round(P.max),
    beams = P.links ? (spots.length - 1) * 2 : 0,
    first = Math.min(n0, spots.length > 1 ? Math.round(max * 0.62) : max),
    each = spots.length > 1 ? Math.max(2, Math.floor((max - first - beams) / (spots.length - 1))) : 0,
    out = [];
  spots.forEach((q, k) => {
    const want = Math.min(n0, k ? each : first);
    for (let i = 0; i < want; i++) out.push([q, Math.floor((i * n0) / want)]);
  });
  const n = out.length + beams,
    A = { inst: new Float32Array(n * 16), icol: new Float32Array(n * 3).fill(1), iglow: new Float32Array(n) },
    ax = { axis: new Uint8Array(n), side: new Int8Array(n), kind: new Uint8Array(n) },
    cid = new Float32Array(n),
    M = src.inst;
  out.forEach(([q, i], k) => {
    const o = k * 16,
      s = i * 16,
      open = q.d ? 1 : 1 + P.open;
    // turning a copy is handing its axes round: x to y, y to z, so everything stays square to the whole
    for (let col = 0; col < 4; col++)
      for (let r = 0; r < 3; r++) {
        const v = M[s + col * 4 + r] - (col === 3 ? B0.c[r] : 0);
        A.inst[o + col * 4 + ((r + q.t) % 3)] = v * q.s * (col === 3 ? open : 1);
      }
    for (let r = 0; r < 3; r++) A.inst[o + 12 + r] += q.p[r] + B0.c[r];
    A.inst[o + 15] = 1;
    if (src.icol) A.icol.set(src.icol.subarray(i * 3, i * 3 + 3), k * 3);
    ax.axis[k] = (sax.axis[i] + q.t) % 3;
    ax.side[k] = sax.side[i];
    ax.kind[k] = sax.kind[i];
    cid[k] = k;
  });
  let k = out.length;
  if (P.links)
    for (const q of spots.slice(1)) {
      // two thin beams from a copy to the one it grew from: along its axis, then across
      const f = q.from.p,
        d = [0, 1, 2].map(r => q.p[r] - f[r]),
        a = d.reduce((b, v, r) => (Math.abs(v) > Math.abs(d[b]) ? r : b), 0),
        b = (a + 1) % 3,
        th = 0.05 * q.s + 0.006;
      for (const [axis, base] of [
        [a, f],
        [b, [0, 1, 2].map(r => (r === a ? q.p[r] : f[r]))],
      ]) {
        const m = [0, 1, 2].map(r => base[r] + (r === axis ? d[axis] / 2 : 0) + B0.c[r]),
          s = [th, th, th];
        s[axis] = Math.max(th, Math.abs(d[axis]));
        place(A.inst, k * 16, m, s, axis);
        ax.axis[k] = axis;
        ax.side[k] = d[axis] < 0 ? -1 : 1;
        ax.kind[k] = BEAM_K;
        cid[k] = k++;
      }
    }
  return { ...src, xf: src.xf, ...A, ax, cid, cn: n, iv: newId(), slot: 'x' + c.node.id, ibox: boxOf(A.inst, src.mesh) };
}

// ---------------------------------------------------------------- 03 shapes
add({
  type: 'axshapes',
  label: 'Machine shapes',
  inputs: 0,
  geoIn: [],
  desc: 'A set of six mechanical shapes with cut edges that catch the light: block, ribbed plate, ringed beam, cooling fins, broken block and a bed of pins. Feeds the second port of Put shapes on points.',
  params: [
    S('only', 'Shapes', ['All six', ...SHAPES.map(s => 'Only ' + s[0].toLowerCase())], 0),
    R('bevel', 'Cut edges', 0, 0.2, 0.035, 0.005),
    R('detail', 'Repeats (ribs, fins, pins)', 2, 16, 7, 1),
  ],
  render(c) {
    const P = c.P,
      list = cachedOn(c, [P.only, P.bevel, P.detail].join('|'), () => {
        const pick = P.only | 0 ? [(P.only | 0) - 1] : SHAPES.map((_, i) => i);
        return pick.map((k, i) => ({
          mesh: built(o => SHAPES[k][1](o, P.bevel, Math.round(P.detail))),
          part: k,
          mat: GRAPH_MAT,
          xf: compose([((i % 3) - (Math.min(3, pick.length) - 1) / 2) * 1.35, pick.length > 3 ? (i < 3 ? 0.7 : -0.7) : 0, 0], [-25, 35, 0]),
        }));
      });
    show(c, { ...emptyScene(), items: list });
  },
});

// ---------------------------------------------------------------- 04 shapes on points
add({
  type: 'axput',
  label: 'Put shapes on points',
  inputs: 2,
  inputNames: ['points', 'shapes (any 3D objects)'],
  geoIn: [0, 1],
  desc: 'Stands a shape on every point, stretched to the point’s own size and turned the way it faces. All the copies are drawn in one go, so thousands cost little. Shapes can be anything 3D: a box, a model you loaded, several merged together.',
  params: [
    S('how', 'Which shape goes where', ['The one that suits the point', 'At random', 'In turn'], 0),
    R('fill', 'Size in its place', 0.2, 1.5, 1),
    R('mix', 'Surprises (how many take another shape)', 0, 1, 0.3),
    R('seed', 'Shuffle', 0, 100, 1, 1),
  ],
  notes: {
    ...NEED,
    noshapes: ['no shapes · using plain blocks', 'Nothing 3D is wired into the second port, so every point gets a plain block.'],
  },
  render(c) {
    const P = c.P,
      g = partsFrom(c, c.ins[0]),
      s = sceneOf(c.ins[1]),
      sets = setsOf(g),
      shapes = (s?.items || []).filter(it => it.mesh && !it.beam && !it.labels);
    note(c, !sets.length ? 'parts' : shapes.length ? '' : 'noshapes');
    if (!sets.length) return show(c, g);
    const key = itemsKey(sets) + '|' + shapes.map(x => x.mesh.id).join() + JSON.stringify(P);
    const items = cachedOn(c, key, () => putShapes(c, sets, shapes, P));
    show(c, { ...g, items });
  },
});
function putShapes(c, sets, shapes, P) {
  const list = shapes.length ? shapes : [{ mesh: UNIT, part: 0, mat: GRAPH_MAT }],
    named = list.map((it, i) => it.part ?? i % 6),
    // for a block, a plate, a beam: the shapes that suit it, best first
    suit = [
      [0, 4, 3, 5],
      [1, 3, 5, 0],
      [2, 0, 4, 1],
    ].map(w => w.map(k => named.indexOf(k)).filter(i => i >= 0));
  const buckets = list.map(() => []);
  let gk = 0;
  for (const src of sets) {
    const ax = axOf(src),
      n = src.inst.length / 16;
    for (let i = 0; i < n; i++, gk++) {
      const how = P.how | 0,
        ok = suit[ax.kind[i]];
      let k;
      if (how === 0 && ok.length) k = h2(gk, P.seed + 21) < P.mix ? ok[Math.floor(h2(gk, P.seed + 22) * ok.length)] : ok[0];
      else k = how === 2 ? gk % list.length : Math.floor(h2(gk, P.seed + 23) * list.length);
      buckets[k].push([src, ax, i, gk]);
    }
  }
  return buckets
    .map((b, k) => {
      if (!b.length) return null;
      const n = b.length,
        A = { inst: new Float32Array(n * 16), icol: new Float32Array(n * 3).fill(1), iglow: new Float32Array(n) },
        ax = { axis: new Uint8Array(n), side: new Int8Array(n), kind: new Uint8Array(n) },
        cid = new Float32Array(n),
        m = list[k].mesh,
        bb = m.bounds,
        sz = [0, 1, 2].map(q => 1 / Math.max(1e-5, bb.hi[q] - bb.lo[q])),
        // the shape brought to one unit across and centred, so whatever it is it fills its place
        fit = compose(
          [-bb.c[0] * sz[0] * P.fill, -bb.c[1] * sz[1] * P.fill, -bb.c[2] * sz[2] * P.fill],
          [0, 0, 0],
          sz.map(v => v * P.fill),
        );
      b.forEach(([src, sx, i, id], j) => {
        let M = mul(src.xf, src.inst.subarray(i * 16, i * 16 + 16));
        // facing the other way: turned half round its own up, so it stays the same way out
        if (sx.side[i] < 0) for (const q of [0, 1, 2, 8, 9, 10]) M[q] = -M[q];
        A.inst.set(mul(M, fit), j * 16);
        if (src.icol) A.icol.set(src.icol.subarray(i * 3, i * 3 + 3), j * 3);
        ax.axis[j] = sx.axis[i];
        ax.side[j] = sx.side[i];
        ax.kind[j] = sx.kind[i];
        cid[j] = id;
      });
      return {
        mesh: m,
        xf: I4(),
        mat: list[k].mat || GRAPH_MAT,
        ...A,
        ax,
        cid,
        cn: gk,
        iv: newId(),
        slot: 'x' + c.node.id + ':' + k,
        ibox: boxOf(A.inst, m),
      };
    })
    .filter(Boolean);
}

// ---------------------------------------------------------------- 05 noise field
// A field is { at(x, y, z) -> 0..1, burst(x, y, z) -> 0..1, id }: how strongly things happen at each place, now.
function makeField(P, t) {
  const kind = P.kind | 0,
    s = 1 / Math.max(0.05, P.scale),
    tt = t * P.speed,
    sd = P.seed * 3.7;
  const at = (x, y, z) => {
    let v;
    if (kind === 1) {
      // square cells that change their mind one at a time
      const i = Math.floor(x * s * 1.6 + 1000),
        j = Math.floor(y * s * 1.6 + 1000),
        k = Math.floor(z * s * 1.6 + 1000),
        id = i * 73 + j * 1931 + k * 517 + P.seed,
        q = tt * 1.4 + h2(id, 1) * 9,
        f = Math.floor(q);
      v = h2(id, f + 2) + (h2(id, f + 3) - h2(id, f + 2)) * ease((q - f - 0.6) / 0.4);
    } else if (kind === 2) {
      const d = x * 0.62 + y + z * 0.41;
      v = 0.5 + 0.5 * Math.sin(d * s * 5 - tt * 3 + noise3(x * s, y * s + sd, z * s) * 2);
    } else {
      v = noise3(x * s + sd, y * s - tt * 0.35, z * s + tt * 0.6);
      v += 0.45 * noise3(x * s * 2.3 - tt * 0.5, y * s * 2.3 + sd, z * s * 2.3);
      v = clamp01(0.5 + v * 0.95);
    }
    return clamp01((v - 0.5) * P.sharp + 0.5);
  };
  // now and then one part of the space goes off: a ball of activity that swells and dies away
  const q = t / Math.max(0.2, P.every),
    b = Math.floor(q),
    f = q - b,
    len = Math.min(0.9, 1.4 / Math.max(0.5, P.every)),
    env = P.burst * Math.min(1, f / (len * 0.12)) * Math.pow(clamp01(1 - f / len), 1.6),
    bx = (h2(b, P.seed + 1) - 0.5) * 2.4,
    by = (h2(b, P.seed + 2) - 0.5) * 2,
    bz = (h2(b, P.seed + 3) - 0.5) * 2.4,
    br = 0.45 + 0.8 * h2(b, P.seed + 4);
  const burst = (x, y, z) => (env <= 0.001 ? 0 : env * ease(1 - Math.hypot(x - bx, y - by, z - bz) / br));
  return { at, burst, busy: env };
}
const NOFIELD = { at: () => 0.5, burst: () => 0, busy: 0 };
const fieldFrom = rt => rt?.geo?.field || NOFIELD;
add({
  type: 'axfield',
  label: 'Moving noise field',
  inputs: 0,
  geoIn: [],
  desc: 'Where things happen: smooth noise, square cells or bands drifting through space, with bursts that go off somewhere new every few seconds. Wire one field into several nodes and they all move together. Its picture is the field itself, shown on a lattice.',
  presets: [
    { n: 'Smooth', p: { kind: 0 } },
    { n: 'Square cells', p: { kind: 1, sharp: 1.6 } },
    { n: 'Bands', p: { kind: 2 } },
    { n: 'Calm', p: { kind: 0, speed: 0.15, burst: 0 } },
    { n: 'Restless', p: { kind: 1, speed: 1.4, every: 1.8, burst: 1 } },
  ],
  params: [
    S('kind', 'Kind', ['Smooth noise', 'Square cells', 'Bands'], 0),
    R('scale', 'Size', 0.1, 6, 0.9),
    R('speed', 'Speed', 0, 4, 0.5),
    R('sharp', 'Contrast', 0.2, 6, 1.7),
    G('Bursts'),
    R('burst', 'Strength', 0, 1, 0.8),
    R('every', 'One every', 0.5, 20, 4.5, 0.1, 's'),
    R('seed', 'Shuffle', 0, 100, 2, 1),
  ],
  render(c) {
    const f = makeField(c.P, c.t),
      N = 7,
      n = N * N * N,
      A = arrays(c.state, 'f', n);
    let k = 0;
    for (let i = 0; i < N; i++)
      for (let j = 0; j < N; j++)
        for (let q = 0; q < N; q++, k++) {
          const p = [i, j, q].map(v => (v / (N - 1) - 0.5) * 2.6),
            v = f.at(...p),
            b = f.burst(...p),
            s = 0.03 + 0.24 * v + 0.12 * b;
          place(A.inst, k * 16, p, [s, s, s], 2);
          A.icol.set([0.16 + b * 0.8, 0.11 + b * 0.9, 0.3 + v * 0.7 * (1 - b)], k * 3);
          A.iglow[k] = 0.3 + b * 2;
        }
    const it = { mesh: UNIT, xf: I4(), mat: GRAPH_MAT, ax: null, iv: newId() };
    const item = { ...it, inst: A.inst, icol: A.icol, iglow: A.iglow, slot: 'x' + c.node.id, ibox: boxOf(A.inst, UNIT) };
    show(c, { ...emptyScene(), items: [{ ...item, ax: axOf(item) }], field: f });
  },
});

// ---------------------------------------------------------------- 06 attributes
add({
  type: 'axcolour',
  label: 'Shuffle colours and sizes',
  inputNames: ['parts'],
  desc: 'Gives every part its own colour from a short palette, a small change of size, and picks the few that will light up. Neighbours tend to agree, so colour gathers in patches instead of confetti.',
  params: [
    G('Palette'),
    C('c0', 'Most of them', '#0b0b0e'),
    C('c1', 'Graphite', '#101014'),
    C('c2', 'Blue', '#291cff'),
    C('c3', 'Yellow', '#e2f500'),
    C('c4', 'White', '#f2f4ff'),
    C('c5', 'Grey', '#777993'),
    G('How many'),
    R('blue', 'Blue', 0, 1, 0.075),
    R('yellow', 'Yellow', 0, 1, 0.016),
    R('white', 'White', 0, 1, 0.022),
    R('grey', 'Grey', 0, 1, 0.09),
    R('clump', 'Gather in patches', 0, 1, 0.65),
    G('Light and size'),
    R('lit', 'How many of the coloured ones light up', 0, 1, 0.6),
    R('vary', 'Change of size', 0, 1, 0.12),
    R('seed', 'Shuffle', 0, 100, 4, 1),
  ],
  notes: NEED,
  render(c) {
    const P = c.P,
      g = partsFrom(c, c.ins[0]),
      sets = setsOf(g);
    note(c, sets.length ? '' : 'parts');
    if (!sets.length) return show(c, g);
    const made = cachedOn(c, itemsKey(sets) + JSON.stringify(P), () => {
      const col = [P.c0, P.c1, P.c2, P.c3, P.c4, P.c5].map(hexRGB),
        sum = Math.max(1, P.blue + P.yellow + P.white + P.grey);
      return new Map(
        sets.map((it, s) => {
          const n = it.inst.length / 16,
            A = arrays(c.state, s, n, it);
          for (let k = 0; k < n; k++) {
            const o = k * 16,
              id = it.cid ? it.cid[k] : k,
              M = A.inst,
              own = h2(id, P.seed * 7 + 1),
              x = M[o + 12],
              y = M[o + 13],
              z = M[o + 14],
              near = (q, w) => ease(1.5 * noise3(x * 1.7 + q * 9 + P.seed, y * 1.7, z * 1.7 + q) + 0.5) * w * 2.4;
            // big parts stay dark: bright colour belongs to the small ones
            const big = Math.cbrt(
                Math.hypot(M[o], M[o + 1], M[o + 2]) * Math.hypot(M[o + 4], M[o + 5], M[o + 6]) * Math.hypot(M[o + 8], M[o + 9], M[o + 10]),
              ),
              shy = 1 - 0.85 * ease((big - 0.07) / 0.12);
            // a part takes a colour more easily where that colour's patch is
            let r = own * sum,
              pick = r < sum * 0.55 ? 0 : 1;
            const w = [P.blue, P.yellow, P.white, P.grey]
              .map((v, q) => v * (1 - P.clump) + near(q + 1, v) * P.clump)
              .map((v, q) => (q < 3 ? v * shy : v));
            for (let q = 0; q < 4; q++) {
              if (r < w[q]) {
                pick = q + 2;
                break;
              }
              r -= w[q];
            }
            const l = 0.8 + 0.4 * h2(id, P.seed + 5);
            for (let q = 0; q < 3; q++) A.icol[k * 3 + q] = col[pick][q] * l;
            A.iglow[k] = pick >= 2 && pick <= 4 && h2(id, P.seed + 6) < P.lit ? 1 : 0;
            const v = 1 + (h2(id, P.seed + 8) - 0.5) * 2 * P.vary;
            for (let q = 0; q < 11; q++) M[o + q] *= v;
          }
          return [it, remade(c, it, s, A, axOf(it))];
        }),
      );
    });
    show(c, { ...g, items: g.items.map(it => made.get(it) || it) });
  },
});

// ---------------------------------------------------------------- 07 movement along one axis at a time
add({
  type: 'axmove',
  label: 'Move along axes',
  inputs: 2,
  inputNames: ['parts', 'noise field (optional)'],
  geoIn: [0, 1],
  desc: 'Moves every part like a machine does: square to the axes, in clicks. The whole opens up and closes again, parts step in and out, pairs of parts change places one axis at a time, and bursts in the noise field throw a corner apart for a moment.',
  presets: [
    { n: 'Breathing machine', p: { open: 0.55, cycle: 14, step: 0.12, swap: 0.12 } },
    { n: 'Restless', p: { step: 0.3, rate: 1.6, swap: 0.35, every: 1.4 } },
    { n: 'Exploded view', p: { open: 1.4, cycle: 0, step: 0.05, swap: 0 } },
    { n: 'Only swaps', p: { open: 0, step: 0, swap: 0.6, every: 2, burst: 0 } },
  ],
  params: [
    G('Open and close'),
    R('open', 'How far it opens', 0, 3, 0.55),
    R('cycle', 'One round takes (0 = stays open)', 0, 60, 14, 0.5, 's'),
    G('Steps'),
    R('step', 'Step size', 0, 1, 0.1),
    R('rate', 'Steps a second', 0, 6, 0.7),
    R('grid', 'Snap to', 0, 0.3, 0.03, 0.005),
    S('axis', 'Which way', ['The way each part faces', 'Side to side', 'Up and down', 'Back and forth', 'Any of the three'], 0),
    G('Reassembly'),
    R('swap', 'How many change places', 0, 1, 0.14),
    R('every', 'Every', 0.4, 12, 3, 0.1, 's'),
    G('Bursts (from the noise field)'),
    R('burst', 'How far they throw', 0, 3, 0.8),
    R('seed', 'Shuffle', 0, 100, 1, 1),
  ],
  notes: NEED,
  render(c) {
    const P = c.P,
      t = c.t,
      g = partsFrom(c, c.ins[0]),
      F = fieldFrom(c.ins[1]),
      sets = setsOf(g);
    note(c, sets.length ? '' : 'parts');
    if (!sets.length) return show(c, g);
    const B0 = sceneBounds(sets),
      cx = B0.c,
      f = P.cycle > 0 ? (t / P.cycle) % 1 : 0.6,
      sb = Math.floor(t / P.every),
      sf = t / P.every - sb,
      bitOf = b => 1 << (1 + Math.floor(h2(b, P.seed + 40) * 6)),
      made = new Map();
    sets.forEach((it, s) => {
      const src = it.inst,
        n = src.length / 16,
        ax = axOf(it),
        A = arrays(c.state, s, n, it),
        M = A.inst,
        glow = it.iglow;
      // where a part's place is on beat b: its own, or its partner's
      const spot = (k, b) => {
        const j = k ^ bitOf(b),
          id = Math.min(k, j);
        return j < n && h2(id + s * 5000, b * 3 + P.seed) < P.swap ? j : k;
      };
      for (let k = 0; k < n; k++) {
        const o = k * 16,
          id = it.cid ? it.cid[k] : k;
        let x = src[o + 12],
          y = src[o + 13],
          z = src[o + 14];
        const hx = x - cx[0],
          hy = y - cx[1],
          hz = z - cx[2],
          v = F.at(x, y, z),
          bst = F.burst(x, y, z);
        if (P.swap > 0) {
          const a = spot(k, sb - 1) * 16,
            b = spot(k, sb) * 16;
          if (a !== o || b !== o) {
            // first across, then up, then in: three short moves, each finished before the next starts
            const u = clamp01((sf - 0.25 * h2(id, sb)) * 2.2);
            x = src[a + 12] + (src[b + 12] - src[a + 12]) * ease(u * 3);
            y = src[a + 13] + (src[b + 13] - src[a + 13]) * ease(u * 3 - 1);
            z = src[a + 14] + (src[b + 14] - src[a + 14]) * ease(u * 3 - 2);
          }
        }
        // opening: out along the axis it is furthest along, later where the field is low
        const q = f + (v - 0.5) * 0.16,
          op = P.cycle > 0 ? ease((q - 0.34) / 0.2) * (1 - ease((q - 0.72) / 0.2)) : 1,
          e = P.open * op * (0.55 + 0.9 * h2(id, 9)),
          big = Math.abs(hx) > Math.abs(hy) ? (Math.abs(hx) > Math.abs(hz) ? 0 : 2) : Math.abs(hy) > Math.abs(hz) ? 1 : 2;
        x += hx * e * (big === 0 ? 1 : 0.22);
        y += hy * e * (big === 1 ? 1 : 0.22);
        z += hz * e * (big === 2 ? 1 : 0.22);
        // steps: from one resting place to the next, quickly, then a wait
        const w = P.axis | 0,
          st = t * P.rate * (0.6 + 0.8 * h2(id, 12)) + h2(id, 13) * 20,
          i = Math.floor(st),
          a = w === 0 ? ax.axis[k] : w === 4 ? Math.floor(h2(id, i) * 3) : w - 1;
        let d = 0;
        if (P.step > 0) {
          const r0 = h2(id, i + 100) - 0.5,
            r1 = h2(id, i + 101) - 0.5;
          d = (r0 + (r1 - r0) * ease((st - i) / 0.22)) * 2 * P.step * v;
          if (w === 4) d = r1 * 2 * P.step * v * Math.sin(Math.PI * clamp01((st - i) / 0.7));
          if (P.grid > 0) d = Math.round(d / P.grid) * P.grid + (d - Math.round(d / P.grid) * P.grid) * 0.15;
        }
        if (bst > 0) d += bst * P.burst * (h2(id, 15) - 0.25) * (w ? 1 : ax.side[k]);
        M[o + 12] = x + (a === 0 ? d : 0);
        M[o + 13] = y + (a === 1 ? d : 0);
        M[o + 14] = z + (a === 2 ? d : 0);
        if (bst > 0 && glow) A.iglow[k] = glow[k] * (1 + bst * 1.5);
      }
      made.set(it, remade(c, it, s, A, ax));
    });
    show(c, { ...g, items: g.items.map(it => made.get(it) || it) });
  },
});

// ---------------------------------------------------------------- 08 slide out
add({
  type: 'axslide',
  label: 'Slide parts out',
  inputs: 2,
  inputNames: ['parts', 'noise field (optional)'],
  geoIn: [0, 1],
  desc: 'Pushes parts out along the way they face and draws them back in, the bottom staying where it is: each on its own, or all together in time. Where the noise field is strong they come out further.',
  params: [
    R('amt', 'How far out', 0, 4, 0.7),
    R('share', 'How many do it', 0, 1, 0.45),
    R('speed', 'Speed', 0, 4, 0.5),
    R('together', 'In time with each other', 0, 1, 0.25),
    R('steps', 'In clicks (0 = smooth)', 0, 10, 5, 1),
    R('thin', 'Thinner as they come out', 0, 1, 0.25),
    R('seed', 'Shuffle', 0, 100, 6, 1),
  ],
  notes: NEED,
  render(c) {
    const P = c.P,
      t = c.t * P.speed,
      g = partsFrom(c, c.ins[0]),
      F = fieldFrom(c.ins[1]),
      sets = setsOf(g);
    note(c, sets.length ? '' : 'parts');
    if (!sets.length) return show(c, g);
    const made = new Map();
    sets.forEach((it, s) => {
      const n = it.inst.length / 16,
        ax = axOf(it),
        A = arrays(c.state, s, n, it),
        M = A.inst;
      for (let k = 0; k < n; k++) {
        const id = it.cid ? it.cid[k] : k;
        if (h2(id, P.seed + 3) >= P.share) continue;
        const o = k * 16,
          a = ax.axis[k],
          x = M[o + 12],
          y = M[o + 13],
          z = M[o + 14];
        const own = 0.5 + 0.5 * Math.sin(t * (0.7 + h2(id, 5)) * 1.6 + h2(id, 6) * 40),
          all = 0.5 + 0.5 * Math.sin(t * 1.6);
        let v = own + (all - own) * P.together;
        if (P.steps >= 1) {
          const q = v * P.steps,
            i = Math.floor(q);
          v = (i + ease((q - i - 0.65) / 0.35)) / P.steps;
        }
        const e = P.amt * v * (0.25 + 1.5 * F.at(x, y, z)) * (0.3 + 1.4 * Math.pow(h2(id, 7), 2)) + F.burst(x, y, z) * P.amt;
        // its own axis that lies along the way it faces is the one that grows
        let c0 = 2,
          best = 0;
        for (let q = 0; q < 3; q++) {
          const l = Math.abs(M[o + q * 4 + a]);
          if (l > best) ((best = l), (c0 = q));
        }
        const b = it.mesh.bounds,
          len = best * (b.hi[c0] - b.lo[c0]),
          add0 = Math.min(e * (0.12 + len), 1.6),
          k1 = 1 + add0 / Math.max(len, 1e-4),
          th = 1 - P.thin * clamp01(v) * 0.7;
        for (let q = 0; q < 3; q++) for (let r = 0; r < 3; r++) M[o + q * 4 + r] *= q === c0 ? k1 : th;
        M[o + 12 + a] += (ax.side[k] * add0) / 2;
      }
      made.set(it, remade(c, it, s, A, ax));
    });
    show(c, { ...g, items: g.items.map(it => made.get(it) || it) });
  },
});

// ---------------------------------------------------------------- 09 sampled points
const withBeams = (g, f) => ({ ...g, items: g.items.filter(it => it.beam).map(f) });
// lines straight from parts, for a node that was given no points
const few = g => {
  const n = setsOf(g).reduce((k, it) => k + it.inst.length / 16, 0);
  return n < 200 ? Math.min(40, Math.ceil(1600 / Math.max(1, n))) : 0;
};
const linesFrom = g => ({
  ...g,
  items: setsOf(g).map((it, i) => ({
    ...it,
    ax: axOf(it),
    beam: {
      ...BEAM,
      // every set its own lines, or parts that are each a set would all have the same ones
      seed: i * 13,
      len: 0.6,
      bright: it.tiled ? 1 : 0.5,
      dots: 0,
      // a few large parts get many lines each, so that a shape looks as full as a machine of a thousand parts
      ...(few(g) ? { per: few(g), share: 1 } : { share: 0.6 }),
      ...(it.tiled ? { inherit: 0.95, lift: 0.1, sizeK: 0.12 } : null),
    },
  })),
});
add({
  type: 'axsample',
  label: 'Points on the surface',
  inputNames: ['parts or a picture'],
  desc: 'Picks points on every part: its corners, along its edges, across its faces. They ride along as the part moves. On their own they show as specks of light; Lines of light grows a line from each. Worked out on the graphics card, so tens of thousands are fine.',
  params: [
    R('per', 'Points on each part', 1, 64, 18, 1),
    R('share', 'How many parts have them', 0, 1, 0.6),
    R('corner', 'On corners', 0, 1, 0.5),
    R('edge', 'Along edges', 0, 1, 0.7),
    R('face', 'Across faces', 0, 1, 0.35),
    R('dot', 'Speck size', 0.2, 6, 1.2),
    R('bright', 'Brightness', 0, 4, 0.8),
    R('seed', 'Shuffle', 0, 100, 1, 1),
  ],
  notes: NEED,
  render(c) {
    const P = c.P,
      g = partsFrom(c, c.ins[0]),
      sets = setsOf(g);
    note(c, sets.length ? '' : 'parts');
    show(c, {
      ...g,
      items: sets.map(it => ({
        ...it,
        ax: axOf(it),
        beam: {
          ...BEAM,
          per: Math.round(P.per),
          share: P.share,
          src: [P.corner, P.edge, P.face],
          width: P.dot,
          bright: P.bright,
          seed: P.seed,
          t: c.t,
          ...(it.tiled ? { inherit: 0.95, lift: 0.1, sizeK: 0.12 } : null),
        },
      })),
    });
  },
});

// ---------------------------------------------------------------- 10 lines of light
add({
  type: 'axlines',
  label: 'Lines of light',
  inputNames: ['points, parts or a picture'],
  desc: 'Grows a hair-thin line of light out of every point, square to the part it belongs to. Some stand in even rows and read as sheets of glass, some shoot out alone, each running out and back at its own pace. They sit at their true depth, so solid parts hide them. Merge them with the parts before Render 3D.',
  presets: [
    { n: 'Projection planes', p: { rows: 0.8, len: 0.7, long: 0.03, bright: 0.3 } },
    { n: 'Long needles', p: { rows: 0.1, len: 0.9, long: 0.12, vary: 1, bright: 0.4 } },
    { n: 'Short fur', p: { rows: 0.3, len: 0.16, long: 0, bright: 0.6 } },
    { n: 'Rain', p: { x: 0, y: 1, z: 0, len: 1.2, rows: 0.2, bright: 0.35 } },
  ],
  params: [
    R('len', 'Length', 0, 5, 0.95),
    R('vary', 'Some much shorter', 0, 1, 0.9),
    R('long', 'A few very long', 0, 0.3, 0.025, 0.005),
    R('rows', 'In even rows (sheets)', 0, 1, 0.68),
    G('Along'),
    R('x', 'Side to side', 0, 1, 0.8),
    R('y', 'Up and down', 0, 1, 1),
    R('z', 'The way the part faces', 0, 1, 1),
    R('out', 'Outwards more than inwards', 0, 1, 0.8),
    G('Look'),
    R('width', 'Thickness', 0.2, 6, 0.9, 0.1, 'px'),
    R('bright', 'Brightness', 0, 3, 0.5),
    R('fade', 'Fade towards the end', 0, 4, 1.1),
    C('tint', 'Colour', '#f2f4ff'),
    G('Movement'),
    R('speed', 'Speed', 0, 4, 0.5),
    R('pulse', 'How much they run in and out', 0, 1, 0.75),
    R('click', 'In clicks', 0, 1, 0.35),
  ],
  notes: NEED,
  render(c) {
    const P = c.P,
      g0 = partsFrom(c, c.ins[0]),
      g = g0.items.some(it => it.beam) ? g0 : linesFrom(g0);
    // On a wall of tiles thick or long lines cover each other, and light on light soon is white: as they fill up, each
    // gives a little less, so Thickness and Length make more lines and not more glare
    const full = 1 + 0.5 * Math.max(0, (P.width / 0.9) * Math.max(0.3, P.len / 0.95) - 1);
    note(c, g.items.length ? '' : 'parts');
    show(
      c,
      withBeams(g, it => ({
        ...it,
        noFrame: true,
        beam: {
          ...it.beam,
          dots: 0,
          len: P.len,
          vary: P.vary,
          long: P.long,
          planes: P.rows,
          axes: [P.x, P.y, P.z],
          out: P.out,
          width: P.width * (it.tiled ? 1.6 : 1),
          // a wall of tiles stands much further apart than the parts of a model, so its lines need more light
          bright: P.bright * (it.tiled ? 1.8 / full : 1),
          fade: P.fade,
          tint: hexRGB(P.tint),
          kin: [P.speed, P.pulse, P.click, 0.25],
          t: c.t,
        },
      })),
    );
  },
});

// ---------------------------------------------------------------- 11 line colour from the surface
add({
  type: 'axlinecol',
  label: 'Colour lines from surfaces',
  inputs: 2,
  inputNames: ['lines, points or a picture', 'parts to take colour from (optional)'],
  geoIn: [0, 1],
  desc: 'Each line takes the colour of the part it grows from, brightened so that it reads as light. Lines from near-black parts get a quiet colour of their own. Wire the finished, glowing parts into the second port and lines from lit parts burn brighter and reach further.',
  params: [
    R('inherit', 'Colour from the surface', 0, 1, 0.92),
    R('lift', 'Brighten it', 0, 1, 0.85),
    C('dark', 'Lines from dark parts', '#4a4c66'),
    R('glow', 'Lit parts throw brighter lines', 0, 4, 1.1),
    R('reach', '…and longer ones', 0, 3, 0.5),
    R('bright', 'Brightness', 0, 4, 1),
  ],
  notes: { lines: ['no lines · wire in Lines of light', 'Put this after Lines of light or Points on the surface.'] },
  render(c) {
    const P = c.P,
      g0 = partsFrom(c, c.ins[0]),
      g = g0.items.some(it => it.beam) ? g0 : linesFrom(g0),
      from = setsOf(sceneOf(c.ins[1]) || emptyScene());
    let i = 0;
    note(c, g.items.some(it => it.beam) ? '' : 'lines');
    show(
      c,
      withBeams(g, it => {
        const f = from[i++],
          same = f && f.inst.length === it.inst.length;
        return {
          ...it,
          icol: same ? f.icol : it.icol,
          iglow: same ? f.iglow : it.iglow,
          slot: same ? 'x' + c.node.id + ':' + i : it.slot,
          beam: {
            ...it.beam,
            inherit: P.inherit,
            lift: P.lift,
            dark: hexRGB(P.dark),
            glowK: P.glow,
            kin: [it.beam.kin[0], it.beam.kin[1], it.beam.kin[2], P.reach],
            bright: it.beam.bright * P.bright,
          },
        };
      }),
    );
  },
});

// ---------------------------------------------------------------- 13 glowing parts
add({
  type: 'axglow',
  label: 'Glowing parts',
  inputs: 2,
  inputNames: ['parts', 'noise field (optional)'],
  geoIn: [0, 1],
  desc: 'Lights up the parts that Shuffle colours chose, and lets them flicker like a machine at work: blinks, slow swells, and a flash when the noise field bursts. With nothing chosen, it picks some itself.',
  params: [
    R('power', 'Brightness', 0, 8, 1.2),
    R('blink', 'Blinking', 0, 1, 0.45),
    R('swell', 'Slow swelling', 0, 1, 0.35),
    R('speed', 'Speed', 0, 6, 1),
    R('extra', 'Light up a few more', 0, 0.5, 0, 0.005),
    R('burst', 'Flash in a burst', 0, 6, 1.5),
    R('seed', 'Shuffle', 0, 100, 1, 1),
  ],
  notes: NEED,
  render(c) {
    const P = c.P,
      t = c.t * P.speed,
      g = partsFrom(c, c.ins[0]),
      F = fieldFrom(c.ins[1]),
      sets = setsOf(g);
    note(c, sets.length ? '' : 'parts');
    if (!sets.length) return show(c, g);
    const chosen = sets.some(it => it.iglow?.some(v => v > 0)),
      share = chosen ? P.extra : Math.max(P.extra, 0.05),
      made = new Map();
    sets.forEach((it, s) => {
      const n = it.inst.length / 16,
        st = c.state,
        two = (st.gl ||= {});
      if (!two[s] || two[s].n !== n) two[s] = { n, k: 0, a: [new Float32Array(n), new Float32Array(n)] };
      const G0 = two[s].a[(two[s].k ^= 1)];
      for (let k = 0; k < n; k++) {
        const id = it.cid ? it.cid[k] : k,
          on = Math.max(it.iglow ? it.iglow[k] : 0, h2(id, P.seed + 1) < share ? 1 : 0);
        if (on <= 0) {
          G0[k] = 0;
          continue;
        }
        const q = t * (1 + 3 * h2(id, 2)) + h2(id, 3) * 30,
          bl = h2(id, Math.floor(q) + 9) < 0.3 ? 0.06 : 1,
          sw = 0.55 + 0.45 * Math.sin(t * (0.5 + h2(id, 4)) + h2(id, 5) * 9);
        const o = k * 16,
          b = F.busy > 0.001 ? F.burst(it.inst[o + 12], it.inst[o + 13], it.inst[o + 14]) : 0;
        G0[k] = P.power * on * (1 + (bl - 1) * P.blink) * (1 + (sw - 1) * P.swell) + b * P.burst;
      }
      made.set(it, { ...it, iglow: G0, iv: newId(), slot: 'x' + c.node.id + ':' + s });
    });
    show(c, { ...g, items: g.items.map(it => made.get(it) || it) });
  },
});

// ---------------------------------------------------------------- 14 labels
add({
  type: 'axlabels',
  label: 'Number labels',
  inputNames: ['parts'],
  desc: 'Small five-digit numbers standing at the corners of chosen parts. They move with the part, always face the camera, and are hidden by whatever is in front. Each is the part’s own number, or where it is right now, counted from its position.',
  params: [
    R('count', 'How many', 0, 600, 80, 1),
    R('size', 'Size', 4, 60, 11, 0.5, 'px'),
    S('what', 'Shows', ['The part’s number', 'Where it is (live)', 'Some of each'], 2),
    S('who', 'On', ['Lit parts first', 'Any part'], 0),
    R('depth', 'Smaller further away', 0, 1, 0.45),
    B('mark', 'A small cross at the point', true),
    C('col', 'Colour', '#f2f4ff'),
    R('bright', 'Brightness', 0, 3, 0.75),
    R('blink', 'Come and go', 0, 1, 0.3),
    R('seed', 'Shuffle', 0, 100, 1, 1),
  ],
  notes: NEED,
  render(c) {
    const P = c.P,
      t = c.t,
      st = c.state,
      g = partsFrom(c, c.ins[0]),
      sets = setsOf(g);
    note(c, sets.length ? '' : 'parts');
    if (!sets.length) return show(c, g);
    // who carries one is settled once, so a number stays with its part
    const key = sets.map(it => it.inst.length).join() + '|' + [P.count, P.who, P.seed].join();
    if (st.key !== key) {
      st.key = key;
      const all = [];
      sets.forEach((it, s) => {
        for (let k = 0; k < it.inst.length / 16; k++) {
          const id = it.cid ? it.cid[k] : k,
            col = it.icol ? Math.max(it.icol[k * 3], it.icol[k * 3 + 1], it.icol[k * 3 + 2]) : 0;
          all.push([h2(id, P.seed + 1) - ((P.who | 0) === 0 && col > 0.15 ? 0.75 : 0), s, k, id]);
        }
      });
      st.who = all.sort((a, b) => a[0] - b[0]).slice(0, Math.round(P.count));
      st.data = [0, 1].map(() => new Float32Array(Math.max(1, st.who.length) * 8));
    }
    const D = st.data[(st.flip ^= 1)],
      col = hexRGB(P.col);
    st.who.forEach(([, s, k, id], i) => {
      const it = sets[s],
        M = it.inst,
        b = it.mesh.bounds,
        o = k * 16,
        cr = [0, 1, 2].map(q => (h2(id, q + 60) < 0.5 ? b.lo[q] : b.hi[q])),
        p = [0, 1, 2].map(r => M[o + 12 + r] + M[o + r] * cr[0] + M[o + 4 + r] * cr[1] + M[o + 8 + r] * cr[2]),
        live = P.what === 1 || (P.what === 2 && h2(id, 70) < 0.4),
        a = Math.floor(h2(id, 71) * 3),
        on = h2(id, Math.floor(t * 0.7 + h2(id, 72) * 8) + 80) >= P.blink ? 1 : 0.12;
      D.set(p, i * 8);
      D[i * 8 + 3] = live ? Math.min(99999, Math.floor(Math.abs(p[a]) * 10000)) : Math.floor(10000 + h2(id, 73) * 89999);
      D.set(col, i * 8 + 4);
      D[i * 8 + 7] = on;
    });
    const labels = {
      n: st.who.length,
      data: D,
      size: P.size,
      depthy: P.depth,
      mark: !!P.mark,
      bright: P.bright,
      slot: 'x' + c.node.id + ':t',
    };
    show(c, { ...emptyScene(), items: st.who.length ? [{ xf: I4(), labels, noFrame: true, ax: {}, iv: newId() }] : [] });
  },
});

// ---------------------------------------------------------------- 16 camera moves
const mix = (a, b, f) => a + (b - a) * f;
add({
  type: 'axcam',
  label: 'Camera moves',
  inputNames: ['3D scene with a Camera'],
  desc: 'Takes the Camera it is given and flies it: a slow orbit from far off, a push right up to one part, a climb to look straight down, a low pass, and a run through the middle, easing from one to the next with a gentle roll. Put it after Camera, before Render 3D.',
  presets: [
    { n: 'The whole tour', p: { shot: 0 } },
    { n: 'Slow orbit', p: { shot: 1, orbit: 8, roll: 0.3 } },
    { n: 'Macro', p: { shot: 2, len: 6 } },
    { n: 'From above', p: { shot: 3 } },
    { n: 'Through the middle', p: { shot: 5, len: 8 } },
  ],
  params: [
    S('shot', 'Shots', ['All, one after another', 'Wide orbit', 'Push in close', 'Overhead', 'Low pass', 'Through the middle'], 0),
    R('len', 'Each shot lasts', 2, 40, 8, 0.5, 's'),
    R('blend', 'Time spent easing between them', 0, 1, 0.45),
    R('orbit', 'Orbit speed', -60, 60, 9, 1, '°/s'),
    R('rise', 'Rises and sinks', 0, 40, 10, 1, '°'),
    R('roll', 'Roll', 0, 1, 0.45),
    R('push', 'How close it gets', 0, 1, 0.7),
    R('far', 'How far the wide shots stand', 0.3, 3, 0.62),
    R('seed', 'Shuffle', 0, 100, 1, 1),
  ],
  notes: { nocam: ['no Camera · using its own', 'Wire a Camera in before this one to choose the lens and the starting view.'] },
  render(c) {
    const P = c.P,
      t = c.t,
      st = c.state,
      g = sceneOf(c.ins[0]) || emptyScene(),
      fr = g.items.filter(it => !it.noFrame),
      b = sceneBounds(fr.length ? fr : g.items),
      cam0 = g.cam;
    note(c, cam0 ? '' : 'nocam');
    let T = cam0 ? cam0.target : b.c,
      off = cam0 ? cam0.eye.map((v, q) => v - T[q]) : [b.r * 1.6, b.r * 0.9, b.r * 2],
      d0 = Math.hypot(...off),
      fov0 = cam0?.fov || 36;
    // the size of the thing changes as it opens and closes; the camera follows that slowly, not in jerks
    const dt = st.t === undefined || t < st.t || t - st.t > 1 ? 9 : t - st.t;
    st.t = t;
    const k = 1 - Math.exp(-dt * 0.8);
    st.d = st.d === undefined ? d0 : mix(st.d, d0, k);
    st.T = st.T ? st.T.map((v, q) => mix(v, T[q], k)) : [...T];
    // on a tall screen the lens takes in more from top to bottom, so there is less to spare at the sides
    d0 = st.d * P.far * (c.out.w < c.out.h ? 1.35 : 1);
    T = st.T;
    const yaw0 = Math.atan2(off[0], off[2]) + (t * P.orbit * Math.PI) / 180,
      pit0 = Math.asin(Math.max(-1, Math.min(1, off[1] / Math.hypot(...off)))),
      sway = ((Math.sin(t * 0.23) * P.rise) / 180) * Math.PI;
    const sets = setsOf(g);
    const polar = (yaw, pit, d, at = T) => [
      at[0] + Math.sin(yaw) * Math.cos(pit) * d,
      at[1] + Math.sin(pit) * d,
      at[2] + Math.cos(yaw) * Math.cos(pit) * d,
    ];
    // the straight line through the middle with the most room round it, found once for each run: of a dozen lines
    // side by side, the one whose nearest part is furthest away
    const clearWay = (n, a, D) => {
      if (st.wk === n && st.way) return st.way;
      let best = [0, 0, 0],
        bs = -1;
      for (let i = 0; i < 14; i++) {
        const u = i ? (h2(n * 17 + i, 3) - 0.5) * d0 * 0.4 : 0,
          v = i ? (h2(n * 17 + i, 4) - 0.35) * d0 * 0.4 : 0,
          o = [Math.cos(a) * u, v, -Math.sin(a) * u];
        let near = d0 * 0.09;
        for (const it of sets) {
          const M = it.inst,
            b0 = it.mesh.bounds.r;
          for (let k = 0; k < M.length; k += 16) {
            const p = [0, 1, 2].map(q => M[k + 12 + q] - T[q] - o[q]),
              f = clamp01(((p[0] * D[0] + p[1] * D[1] + p[2] * D[2]) / d0 + 0.3) / 1.02) * 1.02 - 0.3,
              size = Math.max(
                Math.abs(M[k]) + Math.abs(M[k + 4]) + Math.abs(M[k + 8]),
                Math.abs(M[k + 1]) + Math.abs(M[k + 5]) + Math.abs(M[k + 9]),
              ),
              away = Math.hypot(p[0] - D[0] * f * d0, p[1] - D[1] * f * d0, p[2] - D[2] * f * d0) - size * b0 * 0.6;
            if (away < near) near = away;
          }
        }
        if (near > bs) ((bs = near), (best = o));
      }
      st.wk = n;
      return (st.way = best);
    };
    // one shot: number n of kind k, u of the way through
    const shot = (kind, n, u) => {
      const h = q => h2(n * 11 + q, P.seed + 5),
        rl = (h(1) - 0.5) * 2 * P.roll;
      if (kind === 2) {
        // up to one part, chosen once for the shot and followed as it moves
        let at = T;
        if (sets.length) {
          const it = sets[Math.floor(h(2) * sets.length)],
            i = Math.floor(h(3) * (it.inst.length / 16)) * 16;
          at = [0, 1, 2].map(q => mix(T[q], it.inst[i + 12 + q], 0.75));
          const key = n + ':' + it.inst.length;
          if (st.mk !== key) ((st.mk = key), (st.ma = at));
          st.ma = st.ma.map((v, q) => mix(v, at[q], 1 - Math.exp(-Math.min(dt, 1) * 1.5)));
          at = st.ma;
        }
        const d = d0 * mix(0.62, mix(0.4, 0.13, P.push), ease(u));
        return { e: polar(yaw0 + h(4) * 1.5, 0.12 + h(5) * 0.5, d, at), g: at, r: rl * 0.7 + u * 0.12 * P.roll, f: fov0 * 0.92 };
      }
      if (kind === 3) return { e: polar(yaw0, mix(1.05, 1.5, ease(u)), d0 * 0.92), g: T, r: rl + u * 0.5 * P.roll, f: fov0 };
      if (kind === 4) return { e: polar(yaw0 + 0.6, -0.32 + sway * 0.4, d0 * mix(0.62, 0.5, u)), g: T, r: -rl * 0.9, f: fov0 * 1.15 };
      if (kind === 5) {
        const a = yaw0 - (t * P.orbit * Math.PI) / 180 + h(6) * 0.6 - 0.3,
          D = [Math.sin(a), 0.16 * (h(7) - 0.5), Math.cos(a)],
          s = mix(0.72, -0.3, u),
          // it starts dead ahead, so the machine fills the shot, and slips over to the clear line on the way in
          w = ease(Math.min(1, u * 2.2)),
          way = clearWay(n, a, D).map(q => q * w);
        return {
          e: [0, 1, 2].map(q => T[q] + D[q] * d0 * s + way[q]),
          g: [0, 1, 2].map(q => T[q] + D[q] * d0 * (s - 0.5) + way[q] * 0.6),
          r: (u - 0.5) * 0.9 * P.roll,
          f: fov0 * 1.45,
        };
      }
      return { e: polar(yaw0, pit0 + sway, d0 * mix(1.06, 0.94, u)), g: T, r: rl * 0.35, f: fov0 };
    };
    const TOUR = [1, 2, 4, 5, 3, 2],
      want = P.shot | 0,
      n = Math.floor(t / P.len),
      u = t / P.len - n,
      kindAt = i => (want ? want : TOUR[((i % 6) + 6) % 6]);
    let v = shot(kindAt(n), n, u);
    const bl = P.blend * 0.5;
    // the last part of a shot already leans into the next, from that shot's very start
    if (bl > 0 && u > 1 - bl) {
      const w = ease((u - 1 + bl) / bl),
        q = shot(kindAt(n + 1), n + 1, 0);
      v = { e: v.e.map((x, i) => mix(x, q.e[i], w)), g: v.g.map((x, i) => mix(x, q.g[i], w)), r: mix(v.r, q.r, w), f: mix(v.f, q.f, w) };
    }
    // roll: the up direction leans over, square to where it looks
    const z = v.g.map((x, i) => x - v.e[i]),
      zl = Math.hypot(...z) || 1,
      zz = z.map(x => x / zl),
      flat = Math.hypot(zz[0], zz[2]);
    let r = flat > 0.02 ? [-zz[2] / flat, 0, zz[0] / flat] : [1, 0, 0];
    const up0 = [r[1] * zz[2] - r[2] * zz[1], r[2] * zz[0] - r[0] * zz[2], r[0] * zz[1] - r[1] * zz[0]],
      up = up0.map((x, i) => x * Math.cos(v.r) + r[i] * Math.sin(v.r));
    show(c, { ...g, cam: { eye: v.e, target: v.g, up, fov: v.f } });
  },
});

// ---------------------------------------------------------------- 19 pixel stretch
AXIOM_NODES.push({
  type: 'pixelpull',
  label: 'Pixel stretch',
  cat: 'glitch',
  inputs: 1,
  desc: 'Bright pixels are pulled out into straight streaks along the picture’s own axes, further the brighter they are, while the picture under them stays sharp. Blocks slip sideways or up and down, thin lines break up, and the colours part slightly at the edges.',
  presets: [
    { n: 'Precise', p: { len: 0.1, amt: 0.55, slip: 0.015, lines: 0.15, split: 0.0012 } },
    { n: 'Long pulls', p: { len: 0.35, amt: 0.9, thr: 0.35, slip: 0.02 } },
    { n: 'Falling', p: { across: 0, down: 1, len: 0.3, amt: 0.9 } },
    { n: 'Broken signal', p: { slip: 0.08, slipn: 0.4, lines: 0.6, amt: 0.7, split: 0.004 } },
  ],
  params: [
    G('Stretch'),
    R('amt', 'Strength', 0, 1.5, 0.55),
    R('len', 'Length', 0, 0.6, 0.12, 0.005),
    R('thr', 'Only brighter than', 0, 1, 0.22),
    R('across', 'Sideways', 0, 1, 1),
    R('down', 'Up and down', 0, 1, 0.7),
    R('patch', 'Only in places', 0, 1, 0.6),
    G('Slipping blocks'),
    R('slip', 'How far', 0, 0.2, 0.015, 0.001),
    R('slipn', 'How many', 0, 1, 0.16),
    G('Lines and colour'),
    R('lines', 'Broken lines', 0, 1, 0.15),
    R('split', 'Colours part', 0, 0.02, 0.0012, 0.0002),
    R('rate', 'Changes a second', 0, 20, 5, 0.5),
    R('seed', 'Shuffle', 0, 100, 1, 1),
  ],
  frag: `
float h1(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031+p_seed*.017); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec3 look(vec2 uv){ vec2 d=(uv-.5)*p_split*2.; if(p_split<=0.) return texture(uIn0,uv).rgb; return vec3(texture(uIn0,uv+d).r,texture(uIn0,uv).g,texture(uIn0,uv-d).b); }
// everything along one axis that is bright enough to reach this pixel, nearest first
vec3 pull(vec2 uv,vec2 d,float reach,float side,float t){
  vec3 m=vec3(0.); float j=h1(floor(abs(d.x)>0.?vec2(gl_FragCoord.y,3.):vec2(gl_FragCoord.x,5.))+t*.37);
  for(int i=0;i<24;i++){ float f=(float(i)+.2+j*.8)/24.; f*=f; vec2 q=uv-d*side*reach*f; if(q.x<0.||q.y<0.||q.x>1.||q.y>1.) break;
    vec3 s=texture(uIn0,q).rgb; float l=luma(min(s,1.5)), far=smoothstep(p_thr,min(p_thr+.55,1.6),l); if(far<=0.) continue;
    float k=clamp(1.-f/max(far,.001),0.,1.); m=max(m,s*k*k); }
  return m; }
void main(){
  vec2 uv=vUv; float t=floor(uTime*max(p_rate,.001));
  // blocks that have slipped, along one axis each
  vec2 g=vec2(9.*uAspect,16.); float big=h1(vec2(floor(t*.5),3.))<.5?1.:2.5; vec2 id=floor(uv*g/big); float r=h1(id+t*1.7);
  if(r<p_slipn*.35){ float s=(floor(h1(id+t+9.)*5.)-2.)*.5*p_slip; if(h1(id+t+4.)<.65) uv.x+=s/uAspect; else uv.y+=s; }
  // single lines that have come loose
  float row=floor(vUv.y*uRes.y/max(1.,uRes.y/540.)), lr=h1(vec2(row,t+11.));
  if(lr<p_lines*.08) uv.x+=(h1(vec2(row,t))-.5)*p_slip*3.+.0015;
  vec3 c=look(uv);
  float px=max(2.,uRes.y/360.);
  vec2 cell=vec2(floor(uv.x*uRes.x/px),floor(uv.y*uRes.y/px));
  vec2 zone=floor(uv*vec2(5.*uAspect,5.)); float zx=mix(1.,step(h1(zone+floor(t*.2)),.5)*1.6,p_patch), zy=mix(1.,step(h1(zone+floor(t*.2)+5.),.42)*1.6,p_patch);
  float vx=.25+.75*h1(vec2(cell.y,floor(t*.25))), vy=.25+.75*h1(vec2(cell.x,floor(t*.25)+50.));
  vec3 a=vec3(0.);
  if(p_amt>0.&&p_len>0.){
    if(p_across*zx>0.) a=max(a,pull(uv,vec2(1./uAspect,0.),p_len*vx*1.4,h1(vec2(zone.y,7.))<.5?1.:-1.,t)*p_across*min(zx,1.));
    if(p_down*zy>0.) a=max(a,pull(uv,vec2(0.,1.),p_len*vy,h1(vec2(zone.x,8.))<.5?1.:-1.,t)*p_down*min(zy,1.)); }
  c=max(c,a*p_amt);
  c*=1.-p_lines*.22*step(.5,fract(gl_FragCoord.y/max(2.,floor(uRes.y/360.)*2.)));
  fragColor=vec4(c,1.);
}`,
});

// ---------------------------------------------------------------- telemetry layer
AXIOM_NODES.push({
  type: 'telemetry',
  label: 'Telemetry',
  cat: 'gen',
  shelf: 'topgen',
  inputs: 1,
  optionalInput: true,
  geoIn: [0],
  inputNames: ['3D scene to read'],
  desc: 'A quiet technical layer read from a 3D scene: how many parts, lines and labels it has, where the camera is, how far, how it is turned, the box round everything, a ruler along the edges and corner marks. On black, so Composite set to Screen or Add lays it over a picture.',
  params: [
    C('col', 'Colour', '#f2f4ff'),
    C('hot', 'Accent', '#e2f500'),
    R('bright', 'Brightness', 0, 1, 0.55),
    R('size', 'Text size', 6, 40, 11, 0.5, 'px'),
    B('text', 'Read-outs', true),
    B('ruler', 'Rulers', true),
    B('corner', 'Corner marks', true),
    R('margin', 'Distance from the edge', 0.01, 0.15, 0.035, 0.005),
  ],
  frag: `uniform sampler2D uTxt; void main(){ fragColor=vec4(texture(uTxt,vec2(vUv.x,1.-vUv.y)).rgb,1.); }`,
  dispose(st, e) {
    if (st.tex) e.gl.deleteTexture(st.tex);
    st.tex = null;
  },
  render(c) {
    const P = c.P,
      gl = c.eng.gl,
      st = c.state,
      W0 = c.out.w,
      H = c.out.h,
      now = Math.floor(c.t * 10);
    // text is slow to draw, so ten times a second is enough
    if (st.now !== now || st.w !== W0 || st.h !== H || !st.tex) {
      st.now = now;
      st.w = W0;
      st.h = H;
      drawTelemetry(c, sceneOf(c.ins[0]));
      st.tex ||= gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, st.tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, st.cv);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    }
    c.run('main', c.out, {}, { uTxt: st.tex });
  },
});
const num = (v, w = 7, d = 3) => ((v < 0 ? '-' : '+') + Math.abs(v).toFixed(d)).padStart(w, ' ');
function drawTelemetry(c, g) {
  const st = c.state,
    P = c.P,
    W0 = c.out.w,
    H = c.out.h,
    cv = (st.cv ||= document.createElement('canvas'));
  if (cv.width !== W0 || cv.height !== H) ((cv.width = W0), (cv.height = H));
  const x = cv.getContext('2d'),
    k = Math.min(W0, H) / 1080,
    s = Math.max(H / 220, P.size * k),
    m = P.margin * Math.min(W0, H),
    css = (h, a) => {
      const q = hexRGB(h).map(v => Math.round(v * 255 * P.bright * a));
      return `rgb(${q.join()})`;
    };
  x.fillStyle = '#000';
  x.fillRect(0, 0, W0, H);
  x.lineWidth = Math.max(1, k);
  const lw = x.lineWidth;
  if (P.corner) {
    x.strokeStyle = css(P.col, 0.8);
    const L = 26 * k;
    x.beginPath();
    for (const [cx, sx] of [
      [m, 1],
      [W0 - m, -1],
    ])
      for (const [cy, sy] of [
        [m, 1],
        [H - m, -1],
      ]) {
        x.moveTo(cx + sx * L, cy);
        x.lineTo(cx, cy);
        x.lineTo(cx, cy + sy * L);
      }
    x.stroke();
  }
  const cam = g?.cam,
    e = cam ? cam.eye : [0, 0, 0],
    T = cam ? cam.target : [0, 0, 0],
    d = e.map((v, i) => v - T[i]),
    dist = Math.hypot(...d),
    az = (Math.atan2(d[0], d[2]) * 180) / Math.PI,
    el = (Math.asin(dist ? d[1] / dist : 0) * 180) / Math.PI;
  if (P.ruler) {
    // the ruler on the side slides with the camera's height, the one along the bottom with its heading
    x.strokeStyle = css(P.col, 0.5);
    x.beginPath();
    const gap = 9 * k,
      top = H * 0.32,
      bot = H * 0.68;
    for (let i = 0, y = top + ((((el * 3 * k) % gap) + gap) % gap); y < bot; y += gap, i++) {
      const n = Math.round((y - el * 3 * k) / gap);
      x.moveTo(W0 - m, y);
      x.lineTo(W0 - m - (n % 5 === 0 ? 14 : 6) * k, y);
    }
    const le = W0 * 0.36,
      ri = W0 * 0.64;
    for (let q = le + ((((az * 3 * k) % gap) + gap) % gap); q < ri; q += gap) {
      const n = Math.round((q - az * 3 * k) / gap);
      x.moveTo(q, H - m);
      x.lineTo(q, H - m - (n % 5 === 0 ? 14 : 6) * k);
    }
    x.stroke();
    x.fillStyle = css(P.hot, 1);
    x.fillRect(W0 - m - 20 * k, H / 2 - lw, 20 * k, lw * 2);
    x.fillRect(W0 / 2 - lw, H - m - 20 * k, lw * 2, 20 * k);
  }
  if (!P.text) return;
  x.font = `${s}px ui-monospace, Menlo, "SF Mono", Consolas, "DejaVu Sans Mono", monospace`;
  x.textBaseline = 'top';
  let parts = 0,
    lines = 0,
    labels = 0,
    lit = 0;
  for (const it of g?.items || []) {
    if (it.labels) labels += it.labels.n;
    else if (it.beam) lines += (it.inst.length / 16) * it.beam.per * it.beam.share;
    else if (it.inst) {
      parts += it.inst.length / 16;
      if (it.iglow) for (let i = 0; i < it.iglow.length; i++) lit += it.iglow[i] > 0.4 ? 1 : 0;
    } else parts++;
  }
  const b = g?.items.length ? sceneBounds(g.items.filter(it => !it.noFrame)) : { lo: [0, 0, 0], hi: [0, 0, 0] };
  const say = (rows, px, py, right) => {
    x.textAlign = right ? 'right' : 'left';
    rows.forEach(([a, v], i) => {
      const y = py + i * s * 1.45;
      if (right) {
        x.fillStyle = css(P.col, 1);
        x.fillText(v, px, y);
      } else {
        x.fillStyle = css(P.col, 0.45);
        x.fillText(a, px, y);
        x.fillStyle = css(P.col, 1);
        x.fillText(v, px + s * 3.4, y);
      }
    });
  };
  const in1 = m + 12 * k;
  say(
    [
      ['PRT', String(parts).padStart(5, '0')],
      ['LIN', String(Math.round(lines)).padStart(5, '0')],
      ['LIT', String(lit).padStart(5, '0')],
      ['LBL', String(labels).padStart(5, '0')],
    ],
    in1,
    in1,
  );
  say(
    [
      ['X', num(e[0])],
      ['Y', num(e[1])],
      ['Z', num(e[2])],
      ['DST', num(dist)],
    ],
    in1,
    H - in1 - s * 1.45 * 4,
  );
  if (W0 > H * 0.9 || W0 > 900) {
    say(
      [
        ['', `${num(b.hi[0] - b.lo[0])} ${num(b.hi[1] - b.lo[1])} ${num(b.hi[2] - b.lo[2])}`],
        ['', `AZ ${num(az, 8, 2)}  EL ${num(el, 7, 2)}`],
      ],
      W0 - in1,
      in1,
      true,
    );
    say([['', 'T ' + c.t.toFixed(2).padStart(8, '0')]], W0 - in1, H - in1 - s * 1.45, true);
  }
}
