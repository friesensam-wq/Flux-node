// Any 3D shape as a set of parts, for the nodes that move parts about. What is already in separate pieces (the pins of
// a bed of pins) is left in them, and a piece that is large is cut along straight planes, like a sawn block. Put back
// together the parts are the shape again, exactly. Each part is an item of its own with one copy, whose place is the
// middle of the part, so moving a part is moving that copy.
import { I4, apply, applyDir, newId, boundsOf, weldOf } from './core.js';

const WANT = 72, // about how many parts a whole scene is cut into
  MOST = 16000; // triangles; a finer model than this is moved in one piece

// which triangles hang together
function pieces(m) {
  const w = weldOf(m, true),
    up = Int32Array.from({ length: w.groups }, (_, i) => i),
    root = i => {
      while (up[i] !== i) i = up[i] = up[up[i]];
      return i;
    };
  for (let t = 0; t < m.t; t++) {
    const a = root(w.g[m.idx[t * 3]]);
    up[root(w.g[m.idx[t * 3 + 1]])] = a;
    up[root(w.g[m.idx[t * 3 + 2]])] = root(a);
  }
  const by = new Map();
  for (let t = 0; t < m.t; t++) {
    const r = root(w.g[m.idx[t * 3]]);
    if (!by.has(r)) by.set(r, []);
    by.get(r).push(t);
  }
  return [...by.values()];
}
// A corner: x y z, normal, u v, and whether the side from it to the next corner is a real edge of the shape
const mix = (a, b, f, edge) => {
  const o = a.map((v, i) => v + (b[i] - v) * f);
  o[8] = edge;
  return o;
};
// the part of a polygon on one side of a plane across axis k
function half(poly, k, at, sign) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length],
      da = (a[k] - at) * sign,
      db = (b[k] - at) * sign;
    if (da >= 0) out.push(a);
    if (da >= 0 !== db >= 0) out.push(mix(a, b, da / (da - db), da >= 0 ? 0 : a[8]));
  }
  return out.length > 2 ? out : null;
}
// Is a point inside a closed shape: a line from it goes out through the skin an odd number of times
function inside(polys) {
  const T = [];
  for (const p of polys) for (let i = 1; i < p.length - 1; i++) T.push(p[0], p[i], p[i + 1]);
  const out = (o, D) => {
    let odd = false;
    for (let i = 0; i < T.length; i += 3) {
      const a = T[i],
        b = T[i + 1],
        c = T[i + 2],
        ux = b[0] - a[0],
        uy = b[1] - a[1],
        uz = b[2] - a[2],
        vx = c[0] - a[0],
        vy = c[1] - a[1],
        vz = c[2] - a[2],
        px = D[1] * vz - D[2] * vy,
        py = D[2] * vx - D[0] * vz,
        pz = D[0] * vy - D[1] * vx,
        det = ux * px + uy * py + uz * pz;
      if (Math.abs(det) < 1e-12) continue;
      const tx = o[0] - a[0],
        ty = o[1] - a[1],
        tz = o[2] - a[2],
        u = (tx * px + ty * py + tz * pz) / det;
      if (u < 0 || u > 1) continue;
      const qx = ty * uz - tz * uy,
        qy = tz * ux - tx * uz,
        qz = tx * uy - ty * ux,
        v = (D[0] * qx + D[1] * qy + D[2] * qz) / det;
      if (v < 0 || u + v > 1) continue;
      if ((vx * qx + vy * qy + vz * qz) / det > 0) odd = !odd;
    }
    return odd;
  };
  // a line that happens to run exactly through a seam is counted wrong: two are asked, and a third if they disagree
  const A = [0.8271, 0.4319, 0.3597],
    B = [-0.3163, 0.7411, 0.5923],
    C = [0.2239, -0.5077, 0.8319];
  return o => {
    const a = out(o, A);
    return a === out(o, B) ? a : out(o, C);
  };
}
// the outline round some points on a plane
function hull(P) {
  // two sums that should give the same corner differ in their last digits, and would hide it from each other
  const seen = new Map();
  for (const p of P) {
    const q = p.map(v => Math.round(v * 1e5) / 1e5);
    if (!seen.has(q.join())) seen.set(q.join(), q);
  }
  P = [...seen.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]),
    run = L => {
      const o = [];
      for (const p of L) {
        while (o.length > 1 && turn(o[o.length - 2], o[o.length - 1], p) <= 1e-9) o.pop();
        o.push(p);
      }
      o.pop();
      return o;
    },
    H = [...run(P), ...run(P.slice().reverse())];
  return H.length > 2 ? H : null;
}
function meshOf(polys, c) {
  const pos = [],
    nrm = [],
    uv = [],
    idx = [],
    em = [];
  for (const p of polys) {
    const b = pos.length / 3;
    for (const v of p) (pos.push(v[0] - c[0], v[1] - c[1], v[2] - c[2]), nrm.push(v[3], v[4], v[5]), uv.push(v[6], v[7]));
    for (let i = 1; i < p.length - 1; i++) {
      idx.push(b, b + i, b + i + 1);
      em.push((i === 1 && p[0][8] ? 1 : 0) | (p[i][8] ? 2 : 0) | (i === p.length - 2 && p[p.length - 1][8] ? 4 : 0));
    }
  }
  const P = new Float32Array(pos);
  return {
    pos: P,
    nrm: new Float32Array(nrm),
    uv: new Float32Array(uv),
    idx: new Uint32Array(idx),
    em: new Uint8Array(em),
    n: pos.length / 3,
    t: idx.length / 3,
    id: newId(),
    bounds: boundsOf(P),
    open: true,
  };
}

export function cutToParts(items) {
  const solid = items.filter(it => it.mesh && !it.labels && !it.vol && !it.beam && it.mesh.idx?.length);
  let lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  const all = [];
  for (const it of solid) {
    const m = it.mesh;
    if (m.t > MOST) {
      all.push({ it, whole: true });
      continue;
    }
    const V = new Array(m.n);
    for (let i = 0; i < m.n; i++) {
      const p = apply(it.xf, m.pos.subarray(i * 3, i * 3 + 3)),
        q = applyDir(it.xf, m.nrm.subarray(i * 3, i * 3 + 3)),
        l = Math.hypot(...q) || 1;
      V[i] = [p[0], p[1], p[2], q[0] / l, q[1] / l, q[2] / l, m.uv[i * 2] || 0, m.uv[i * 2 + 1] || 0];
      for (let k = 0; k < 3; k++) ((lo[k] = Math.min(lo[k], p[k])), (hi[k] = Math.max(hi[k], p[k])));
    }
    const P = pieces(m);
    // hundreds of loose crumbs are one thing, not hundreds of parts
    for (const T of P.length > 400 ? [Array.from({ length: m.t }, (_, t) => t)] : P)
      all.push({
        it,
        polys: T.map(t => [0, 1, 2].map(k => [...V[m.idx[t * 3 + k]], (m.em[t] >> k) & 1])),
        closed: !m.open,
      });
  }
  // how big a cell has to be for the whole of it to make about as many parts as are wanted
  const cells = all
      .filter(a => a.polys)
      .map(a => {
        const l = [Infinity, Infinity, Infinity],
          h = [-Infinity, -Infinity, -Infinity];
        for (const p of a.polys)
          for (const v of p) for (let k = 0; k < 3; k++) ((l[k] = Math.min(l[k], v[k])), (h[k] = Math.max(h[k], v[k])));
        return ((a.lo = l), (a.hi = h), a);
      }),
    split = (a, s) => [0, 1, 2].map(k => Math.max(1, Math.round((a.hi[k] - a.lo[k]) / s)));
  let s = Math.max(...[0, 1, 2].map(k => hi[k] - lo[k]), 1e-3) * 2;
  for (let i = 0; i < 40 && cells.length; i++) {
    const next = s * 0.88;
    if (cells.reduce((k, a) => k + split(a, next).reduce((x, y) => x * y, 1), 0) > WANT) break;
    s = next;
  }
  const mid = [0, 1, 2].map(k => (lo[k] + hi[k]) / 2),
    ext = [0, 1, 2].map(k => Math.max(hi[k] - lo[k], 1e-4)),
    out = [];
  const add = (it, mesh, c, inst) => {
    // each faces out of the shape, along the axis it is furthest along
    const d = [0, 1, 2].map(k => (c[k] - mid[k]) / ext[k]),
      a = [0, 1, 2].reduce((x, k) => (Math.abs(d[k]) > Math.abs(d[x]) + 1e-3 ? k : x), 0);
    const I = inst || I4();
    // a hair larger than they are, so that no light comes through where two of them meet
    if (!inst) ((I[0] = I[5] = I[10] = 1.0015), (I[12] = c[0]), (I[13] = c[1]), (I[14] = c[2]));
    out.push({
      ...it,
      mesh,
      from: it.mesh,
      xf: I4(),
      inst: I,
      cid: new Uint32Array([out.length]),
      ax: { axis: new Uint8Array([a]), side: new Int8Array([d[a] < 0 ? -1 : 1]), kind: new Uint8Array([0]) },
    });
  };
  for (const a of all) {
    if (a.whole) {
      const c = apply(a.it.xf, a.it.mesh.bounds.c);
      add(a.it, a.it.mesh, c, Float32Array.from(a.it.xf));
      continue;
    }
    // sawn along each axis in turn
    let L = [{ polys: a.polys, at: [0, 0, 0] }];
    const n = split(a, s);
    for (let k = 0; k < 3; k++)
      for (let i = 1; i < n[k]; i++) {
        const at = a.lo[k] + ((a.hi[k] - a.lo[k]) * i) / n[k],
          next = [];
        for (const q of L) {
          if (q.at[k] !== i - 1) {
            next.push(q);
            continue;
          }
          const A = [],
            B = [];
          for (const p of q.polys) {
            let l = Infinity,
              h = -Infinity;
            for (const v of p) ((l = Math.min(l, v[k])), (h = Math.max(h, v[k])));
            if (h <= at + 1e-6) A.push(p);
            else if (l >= at - 1e-6) B.push(p);
            else {
              const x = half(p, k, at, -1),
                y = half(p, k, at, 1);
              if (x) A.push(x);
              if (y) B.push(y);
            }
          }
          const on = q.at.slice();
          on[k] = i;
          if (A.length) next.push({ polys: A, at: q.at });
          if (B.length) next.push({ polys: B, at: on });
        }
        L = next;
      }
    const cut = n[0] * n[1] * n[2] > 1,
      has = a.closed && cut ? inside(a.polys) : null,
      step = [0, 1, 2].map(k => (a.hi[k] - a.lo[k]) / n[k]);
    // blocks from the middle of something solid have no outside, but they are there all the same
    if (has) {
      const seen = new Set(L.map(q => q.at.join()));
      for (let x = 0; x < n[0]; x++)
        for (let y = 0; y < n[1]; y++)
          for (let z = 0; z < n[2]; z++)
            if (!seen.has([x, y, z].join()) && has([x, y, z].map((v, k) => a.lo[k] + (v + 0.5) * step[k])))
              L.push({ polys: [], at: [x, y, z] });
    }
    for (const q of L) {
      const polys = q.polys.slice(),
        lo = [0, 1, 2].map(k => a.lo[k] + q.at[k] * step[k]),
        hi = [0, 1, 2].map(k => a.lo[k] + (q.at[k] + 1) * step[k]);
      // A sawn piece of something solid is solid: every sawn side is closed, with what the shape's outline leaves of it
      if (has)
        for (let k = 0; k < 3; k++)
          for (const side of [0, 1]) {
            if (side ? q.at[k] >= n[k] - 1 : q.at[k] <= 0) continue;
            const wall = side ? hi[k] : lo[k],
              e = (k + 1) % 3,
              f = (k + 2) % 3,
              rim = [];
            for (const p of q.polys) for (const v of p) if (Math.abs(v[k] - wall) < 1e-5) rim.push([v[e], v[f]]);
            for (const [x, y] of [
              [0, 0],
              [1, 0],
              [1, 1],
              [0, 1],
            ]) {
              const p = [0, 0, 0];
              p[k] = wall + (side ? -1 : 1) * step[k] * 1e-3;
              p[e] = (x ? hi : lo)[e] + (x ? -1 : 1) * step[e] * 2e-3;
              p[f] = (y ? hi : lo)[f] + (y ? -1 : 1) * step[f] * 2e-3;
              if (has(p)) rim.push([(x ? hi : lo)[e], (y ? hi : lo)[f]]);
            }
            const H = hull(rim);
            if (!H) continue;
            const mid2 = [0, 1].map(d => H.reduce((x, p) => x + p[d], 0) / H.length),
              t = [0, 0, 0];
            t[k] = wall + (side ? -1 : 1) * step[k] * 1e-3;
            t[e] = mid2[0];
            t[f] = mid2[1];
            if (!has(t)) continue; // a gap in the shape, not a side of it
            const near = q.polys[0]?.[0] || a.polys[0][0],
              nn = [0, 0, 0];
            nn[k] = side ? 1 : -1;
            polys.push(
              H.map(([x, y]) => {
                const v = [0, 0, 0, ...nn, near[6], near[7], 0];
                v[k] = wall;
                v[e] = x;
                v[f] = y;
                return v;
              }),
            );
          }
      if (!polys.length) continue;
      const l = [Infinity, Infinity, Infinity],
        h = [-Infinity, -Infinity, -Infinity];
      for (const p of polys) for (const v of p) for (let k = 0; k < 3; k++) ((l[k] = Math.min(l[k], v[k])), (h[k] = Math.max(h[k], v[k])));
      const c = [0, 1, 2].map(k => (l[k] + h[k]) / 2);
      const mesh = meshOf(polys, c);
      mesh.card = a.it.mesh.card;
      add(a.it, mesh, c);
    }
  }
  return out;
}
