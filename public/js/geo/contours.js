// Marching squares: where a grid of values crosses a threshold. Used to trace a picture's outlines as 3D lines
// (Trace) and to build solid letters and shapes with a front, a back and walls (Text 3D, Trace with depth).
// The grid is f[j * w + i], row 0 at the bottom; anything above thr is inside.
import { makeMesh } from './core.js';

// edges of a cell: 0 bottom (a-b), 1 right (b-c), 2 top (d-c), 3 left (a-d); corners a bottom-left, b bottom-right,
// c top-right, d top-left. Each case lists the pairs of edges a line joins; the saddles (5, 10) depend on the middle.
const CASES = [
  [],
  [[3, 0]],
  [[0, 1]],
  [[3, 1]],
  [[1, 2]],
  null,
  [[0, 2]],
  [[3, 2]],
  [[2, 3]],
  [[0, 2]],
  null,
  [[1, 2]],
  [[1, 3]],
  [[0, 1]],
  [[3, 0]],
  [],
];

// a copy of the grid with a ring of "outside" all round, so every outline closes
function padded(f, w, h) {
  const W = w + 2,
    H = h + 2,
    g = new Float32Array(W * H);
  for (let j = 0; j < h; j++) g.set(f.subarray(j * w, j * w + w), (j + 1) * W + 1);
  return { g, W, H };
}

// every crossing of the threshold as a short line between two cell edges; ids name the edge, so lines that
// share an edge join up
function segments(g, W, H, thr) {
  const segs = [];
  const at = (i, j) => g[j * W + i];
  const cross = (i, j, e) => {
    // the point on edge e of cell (i, j) where the value crosses thr, and that edge's id
    let x0, y0, x1, y1;
    if (e === 0) ((x0 = i), (y0 = j), (x1 = i + 1), (y1 = j));
    else if (e === 1) ((x0 = i + 1), (y0 = j), (x1 = i + 1), (y1 = j + 1));
    else if (e === 2) ((x0 = i), (y0 = j + 1), (x1 = i + 1), (y1 = j + 1));
    else ((x0 = i), (y0 = j), (x1 = i), (y1 = j + 1));
    const v0 = at(x0, y0),
      v1 = at(x1, y1),
      t = Math.abs(v1 - v0) < 1e-9 ? 0.5 : Math.max(0, Math.min(1, (thr - v0) / (v1 - v0)));
    const id = e === 0 || e === 2 ? 'h' + x0 + ',' + y0 : 'v' + x0 + ',' + y0;
    return { x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t, id };
  };
  for (let j = 0; j < H - 1; j++)
    for (let i = 0; i < W - 1; i++) {
      const a = at(i, j) > thr,
        b = at(i + 1, j) > thr,
        c = at(i + 1, j + 1) > thr,
        d = at(i, j + 1) > thr;
      const k = (a ? 1 : 0) | (b ? 2 : 0) | (c ? 4 : 0) | (d ? 8 : 0);
      let pairs = CASES[k];
      if (!pairs) {
        const mid = (at(i, j) + at(i + 1, j) + at(i + 1, j + 1) + at(i, j + 1)) / 4 > thr;
        pairs =
          k === 5
            ? mid
              ? [
                  [0, 1],
                  [2, 3],
                ]
              : [
                  [3, 0],
                  [1, 2],
                ]
            : mid
              ? [
                  [3, 0],
                  [1, 2],
                ]
              : [
                  [0, 1],
                  [2, 3],
                ];
      }
      for (const [e0, e1] of pairs) segs.push([cross(i, j, e0), cross(i, j, e1)]);
    }
  return segs;
}

// join the short lines into whole outlines: [{ pts: [[x, y], ...], closed }]
function chain(segs) {
  const by = new Map();
  segs.forEach((s, k) => {
    for (const p of s) {
      const l = by.get(p.id);
      if (l) l.push(k);
      else by.set(p.id, [k]);
    }
  });
  const used = new Uint8Array(segs.length),
    out = [];
  const next = (id, from) => (by.get(id) || []).find(k => k !== from && !used[k]);
  for (let s0 = 0; s0 < segs.length; s0++) {
    if (used[s0]) continue;
    used[s0] = 1;
    const line = [segs[s0][0], segs[s0][1]];
    // forwards from the end, then backwards from the start
    for (let dir = 0; dir < 2; dir++) {
      let cur = dir ? line[0] : line[line.length - 1],
        from = s0;
      for (;;) {
        const k = next(cur.id, from);
        if (k === undefined) break;
        used[k] = 1;
        const s = segs[k],
          p = s[0].id === cur.id ? s[1] : s[0];
        if (dir) line.unshift(p);
        else line.push(p);
        cur = p;
        from = k;
      }
    }
    const closed = line.length > 2 && line[0].id === line[line.length - 1].id;
    if (closed) line.pop();
    out.push({ pts: line.map(p => [p.x - 1, p.y - 1]), closed });
  }
  return out;
}

const lenOf = l => {
  let s = 0;
  for (let i = 1; i < l.pts.length; i++) s += Math.hypot(l.pts[i][0] - l.pts[i - 1][0], l.pts[i][1] - l.pts[i - 1][1]);
  return s;
};
// corner cutting: each pass rounds the outline a little more
function chaikin(l, passes) {
  let p = l.pts;
  for (let n = 0; n < passes && p.length > 2; n++) {
    const q = [],
      m = p.length,
      last = l.closed ? m : m - 1;
    if (!l.closed) q.push(p[0]);
    for (let i = 0; i < last; i++) {
      const a = p[i],
        b = p[(i + 1) % m];
      q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    if (!l.closed) q.push(p[m - 1]);
    p = q;
  }
  return { ...l, pts: p };
}

// The outlines of everything above thr, in grid units (0 .. w-1, 0 .. h-1), longest first. minLen drops
// specks; smooth (0 .. 3) rounds the corners the grid leaves.
export function outlines(f, w, h, thr, { minLen = 0, smooth = 0 } = {}) {
  const { g, W, H } = padded(f, w, h);
  let lines = chain(segments(g, W, H, thr)).filter(l => l.pts.length > 1 && lenOf(l) >= minLen);
  if (smooth > 0) lines = lines.map(l => chaikin(l, smooth));
  return lines.sort((a, b) => b.pts.length - a.pts.length);
}

// A solid made from everything above thr: a flat front and back (depth apart) and walls round every outline,
// sized so the grid's height is `size`, centred on the middle. Rows of cells that are wholly inside become one
// long strip, which keeps big letters to a few thousand triangles.
export function solidFrom(f, w, h, thr, size, depth) {
  const { g, W, H } = padded(f, w, h);
  const unit = size / Math.max(1, h - 1),
    cx = (w - 1) / 2 + 1,
    cy = (h - 1) / 2 + 1,
    zf = depth / 2;
  const pos = [],
    nrm = [],
    uv = [],
    idx = [],
    em = [];
  const at = (i, j) => g[j * W + i];
  const vert = (x, y, z, nx, ny, nz) => {
    pos.push((x - cx) * unit, (y - cy) * unit, z);
    nrm.push(nx, ny, nz);
    uv.push((x - 1) / Math.max(1, w - 1), (y - 1) / Math.max(1, h - 1));
    return pos.length / 3 - 1;
  };
  // a flat polygon on the front and the back
  const face = poly => {
    if (poly.length < 3) return;
    for (const [z, s] of [
      [zf, 1],
      [-zf, -1],
    ]) {
      const base = poly.map(([x, y]) => vert(x, y, z, 0, 0, s));
      for (let k = 1; k < base.length - 1; k++) {
        idx.push(base[0], base[k], base[k + 1]);
        em.push(0);
      }
    }
  };
  const lerp = (x0, y0, x1, y1) => {
    const v0 = at(x0, y0),
      v1 = at(x1, y1),
      t = Math.abs(v1 - v0) < 1e-9 ? 0.5 : Math.max(0, Math.min(1, (thr - v0) / (v1 - v0)));
    return [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t];
  };
  // One polygon per cell. (Joining a row of whole cells into one long strip saves triangles, but its long edge
  // then meets the corners of the cells beside it part-way along, and those T-joints open hairline cracks
  // that show as speckles on the face.)
  for (let j = 0; j < H - 1; j++)
    for (let i = 0; i < W - 1; i++) {
      const a = at(i, j) > thr,
        b = at(i + 1, j) > thr,
        c = at(i + 1, j + 1) > thr,
        d = at(i, j + 1) > thr;
      if (!(a || b || c || d)) continue;
      // the part of this cell that is inside, going round its edge: corners that are in, and the crossings
      const ring = [];
      if (a) ring.push([i, j]);
      if (a !== b) ring.push(lerp(i, j, i + 1, j));
      if (b) ring.push([i + 1, j]);
      if (b !== c) ring.push(lerp(i + 1, j, i + 1, j + 1));
      if (c) ring.push([i + 1, j + 1]);
      if (c !== d) ring.push(lerp(i + 1, j + 1, i, j + 1));
      if (d) ring.push([i, j + 1]);
      if (d !== a) ring.push(lerp(i, j + 1, i, j));
      const saddle = (a && c && !b && !d) || (b && d && !a && !c);
      const mid = (at(i, j) + at(i + 1, j) + at(i + 1, j + 1) + at(i, j + 1)) / 4 > thr;
      if (saddle && !mid) {
        // two separate corners: two triangles, not one bow tie. The ring starts at corner a when a is in
        // ([a, ab, bc, c, cd, da]) and at the crossing ab when it isn't ([ab, b, bc, cd, d, da]).
        if (a) (face([ring[5], ring[0], ring[1]]), face([ring[2], ring[3], ring[4]]));
        else (face(ring.slice(0, 3)), face(ring.slice(3)));
      } else face(ring);
    }
  // walls, from the joined outlines, with normals smoothed along each one
  if (depth > 0)
    for (const l of chain(segments(g, W, H, thr))) {
      const p = l.pts.map(([x, y]) => [x + 1, y + 1]),
        m = p.length;
      if (m < 2) continue;
      // which way is out: down the slope of the values
      const outward = (x, y) => {
        const i = Math.max(0, Math.min(W - 2, Math.floor(x))),
          j = Math.max(0, Math.min(H - 2, Math.floor(y)));
        const gx = at(i + 1, j) + at(i + 1, j + 1) - at(i, j) - at(i, j + 1),
          gy = at(i, j + 1) + at(i + 1, j + 1) - at(i, j) - at(i + 1, j);
        return [-gx, -gy];
      };
      const segN = [];
      const last = l.closed ? m : m - 1;
      for (let k = 0; k < last; k++) {
        const a = p[k],
          b = p[(k + 1) % m];
        let nx = b[1] - a[1],
          ny = -(b[0] - a[0]);
        const o = outward((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        if (nx * o[0] + ny * o[1] < 0) ((nx = -nx), (ny = -ny));
        const L = Math.hypot(nx, ny) || 1;
        segN.push([nx / L, ny / L]);
      }
      const vn = p.map((_, k) => {
        const s0 = segN[(k - 1 + segN.length) % segN.length],
          s1 = segN[Math.min(k, segN.length - 1)];
        const use0 = l.closed || k > 0,
          use1 = l.closed || k < m - 1;
        const nx = (use0 ? s0[0] : 0) + (use1 ? s1[0] : 0),
          ny = (use0 ? s0[1] : 0) + (use1 ? s1[1] : 0),
          L = Math.hypot(nx, ny) || 1;
        return [nx / L, ny / L];
      });
      for (let k = 0; k < last; k++) {
        const k2 = (k + 1) % m,
          a = p[k],
          b = p[k2];
        const v0 = vert(a[0], a[1], zf, vn[k][0], vn[k][1], 0),
          v1 = vert(b[0], b[1], zf, vn[k2][0], vn[k2][1], 0),
          v2 = vert(b[0], b[1], -zf, vn[k2][0], vn[k2][1], 0),
          v3 = vert(a[0], a[1], -zf, vn[k][0], vn[k][1], 0);
        idx.push(v0, v1, v2, v0, v2, v3);
        em.push(0b011, 0b110);
      }
    }
  if (!idx.length) return null;
  return makeMesh(new Float32Array(pos), new Float32Array(nrm), new Float32Array(uv), new Uint32Array(idx), new Uint8Array(em));
}
