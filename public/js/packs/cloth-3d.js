// Cloth and rope, simulated. A sheet that hangs from an edge, flaps in the wind, falls and drapes over whatever is
// plugged into its second port and can be pulled about with a finger; a rope that sags between its ends, swings, and
// falls over things. Both work the way most real-time cloth does (position-based dynamics): every point carries on
// the way it was going, then the lengths between points are put back, a few times over, and points that have gone
// into something are pushed back out. Fewer goes round makes it stretchier.
//
// A cloth's points are its shape's own, joined where they sit in the same place (a sphere's seam, a box's corners),
// so a shape stays in one piece. Lengths join the two ends of every edge, and the far corners of every two triangles
// that share an edge, which is what makes it resist folding.
import { R, S, B, G, W } from '../kit.js';
import { freeSceneTargets } from '../r3d.js';
import {
  I4,
  mul,
  apply,
  maxScale,
  grid,
  makeCurve,
  tubeAlong,
  reshape,
  weldOf,
  baked,
  emptyScene,
  sceneOf,
  sceneBounds,
} from '../geo/core.js';
import { drawScene } from '../geo/render.js';
import { noise3 } from './build-3d-tools.js';
import { popStatus, bumpPopStatus } from '../pops/core.js';

export const CLOTH3D_NODES = [];
const add = d => CLOTH3D_NODES.push({ cat: 'geo', depth: true, optionalInput: true, dispose: (st, e) => freeSceneTargets(e, st), ...d });
const D2R = Math.PI / 180;
// more points than this would be too slow to move on a phone
const MAX_POINTS = 6000;
const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);

// a short note on the node's card, said once when it changes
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
// The time since the last frame: none on the first, and never more than a twentieth of a second, so a slow frame,
// or coming back to a node that was not drawn for a while, does not throw everything about.
export function stepTime(c) {
  const st = c.state,
    dt = st.lt === undefined ? 0 : Math.min(1 / 20, Math.max(0, c.t - st.lt));
  st.lt = c.t;
  return dt * (c.P.speed ?? 1);
}
// "Start again" starts again when it is switched on, and "Start again every" does it by the clock (a slider,
// so a signal such as a beat or an LFO can drive it too)
export function restarted(c) {
  const st = c.state,
    on = !!c.P.restart,
    every = c.P.every || 0;
  let go = on && !st.rs;
  st.rs = on;
  if (st.t0 === undefined || c.t < st.t0) st.t0 = c.t;
  if (every > 0 && c.t - st.t0 >= every - 1e-4) go = true;
  if (go) st.t0 = c.t;
  return go;
}
function boxOf(x, n) {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 3; k++) {
      const v = x[i * 3 + k];
      if (v < lo[k]) lo[k] = v;
      if (v > hi[k]) hi[k] = v;
    }
  return { lo, hi };
}

// ---------------------------------------------------------------- the simulation
// A body is n points (x where each is, p where it was a step ago, w 1 for a free point and 0 for a held one) and the
// lengths that join them: pairs of points in L, their resting lengths in len, and in kind 0 for a length that holds
// firm, 1 for one across a fold, which only pushes back gently, and 2 for a rope's, which can be pulled tight but
// goes slack instead of pushing back. A rope also keeps mid, threes of points in a row: the middle one is drawn
// towards the line between the other two, which is how a rope resists bending without pushing itself longer; one
// that keeps its line's bends keeps runs instead (see keepShape).
function makeBody(pos, pairs, kinds) {
  const n = pos.length / 3,
    m = pairs.length / 2,
    len = new Float32Array(m);
  for (let i = 0; i < m; i++) {
    const a = pairs[i * 2] * 3,
      b = pairs[i * 2 + 1] * 3;
    len[i] = Math.hypot(pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]);
  }
  return {
    n,
    x: Float32Array.from(pos),
    p: Float32Array.from(pos),
    w: new Float32Array(n).fill(1),
    acc: new Float32Array(n * 3),
    L: Int32Array.from(pairs),
    len,
    base: Float32Array.from(len),
    kind: Uint8Array.from(kinds),
    grab: -1,
  };
}

// What it falls on: a ball or a box round each object in a scene, or round each copy of one (up to 200). Left to
// choose, a ball goes round things about as wide as they are tall and deep whose corners stick out no further than
// their sides (a sphere, a blob), and a box round everything else. Smoke (Smoke 3D) is nothing to fall on. Smoke 3D
// uses this too, for what its smoke flows round.
export function collidersOf(g, mode) {
  const out = [];
  if (!g) return out;
  for (const it of g.items) {
    const m = it.mesh;
    if (!m || it.vol) continue;
    const b0 = m.bounds,
      e = [b0.hi[0] - b0.lo[0], b0.hi[1] - b0.lo[1], b0.hi[2] - b0.lo[2]],
      big = Math.max(e[0], e[1], e[2]),
      ball = mode === 1 || (mode === 0 && Math.min(e[0], e[1], e[2]) > big * 0.75 && b0.r < big * 0.6),
      count = it.inst ? Math.min(200, it.inst.length / 16) : 1;
    for (let j = 0; j < count; j++) {
      const xf = it.inst ? mul(it.xf, it.inst.subarray(j * 16, j * 16 + 16)) : it.xf;
      if (ball) {
        const c = apply(xf, b0.c),
          r = b0.r * maxScale(xf);
        out.push({ ball: true, c, r, lo: c.map(v => v - r), hi: c.map(v => v + r) });
      } else {
        const b = sceneBounds([{ mesh: m, xf }]);
        out.push({ ball: false, lo: b.lo, hi: b.hi });
      }
    }
  }
  return out;
}
function collide(b, o, cols, last) {
  const { x, p, w, n } = b,
    t = o.thick,
    fl = o.floor,
    fr = last ? o.friction : 0;
  for (let i = 0; i < n; i++) {
    if (w[i] === 0) continue;
    const i3 = i * 3;
    let hit = false;
    for (let q = 0; q < cols.length; q++) {
      const cl = cols[q];
      if (cl.ball) {
        const dx = x[i3] - cl.c[0],
          dy = x[i3 + 1] - cl.c[1],
          dz = x[i3 + 2] - cl.c[2],
          r = cl.r + t,
          d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < r * r) {
          const d = Math.sqrt(d2) || 1e-6,
            s = r / d;
          x[i3] = cl.c[0] + dx * s;
          x[i3 + 1] = cl.c[1] + dy * s;
          x[i3 + 2] = cl.c[2] + dz * s;
          hit = true;
        }
      } else {
        // inside the box: out through the nearest side
        let best = Infinity,
          ax = -1,
          to = 0;
        for (let k = 0; k < 3; k++) {
          const v = x[i3 + k],
            lo = cl.lo[k] - t,
            hi = cl.hi[k] + t;
          if (v <= lo || v >= hi) {
            ax = -1;
            break;
          }
          if (v - lo < best) ((best = v - lo), (ax = k), (to = lo));
          if (hi - v < best) ((best = hi - v), (ax = k), (to = hi));
        }
        if (ax >= 0) {
          x[i3 + ax] = to;
          hit = true;
        }
      }
    }
    if (fl !== null && x[i3 + 1] < fl + t) {
      x[i3 + 1] = fl + t;
      hit = true;
    }
    // touching something slows its sliding along it
    if (hit && fr > 0) for (let k = 0; k < 3; k++) p[i3 + k] += (x[i3 + k] - p[i3 + k]) * fr;
  }
}

// One step of h seconds: carry on, put the lengths back, push out of what it has gone into.
function step(b, h, o) {
  const { x, p, w, acc, L, len, kind, n } = b,
    keep = Math.pow(o.keep, h * 60),
    hh = h * h,
    gy = -9.8 * o.weight * hh;
  for (let i = 0; i < n; i++) {
    if (w[i] === 0) continue;
    const i3 = i * 3;
    for (let k = 0; k < 3; k++) {
      const v = (x[i3 + k] - p[i3 + k]) * keep;
      p[i3 + k] = x[i3 + k];
      x[i3 + k] += v + acc[i3 + k] * hh;
    }
    x[i3 + 1] += gy;
  }
  // only what it could reach in this step
  let cols = o.cols;
  if (cols.length) {
    const bx = boxOf(x, n),
      m = o.thick + 0.02;
    cols = cols.filter(
      k =>
        k.lo[0] - m <= bx.hi[0] &&
        k.hi[0] + m >= bx.lo[0] &&
        k.lo[1] - m <= bx.hi[1] &&
        k.hi[1] + m >= bx.lo[1] &&
        k.lo[2] - m <= bx.hi[2] &&
        k.hi[2] + m >= bx.lo[2],
    );
  }
  const every = cols.length > 24 ? 3 : 1,
    links = len.length,
    bend = o.bend;
  for (let it = 0; it < o.iters; it++) {
    for (let q = 0; q < links; q++) {
      const a = L[q * 2],
        c = L[q * 2 + 1],
        wa = w[a],
        wc = w[c],
        ws = wa + wc;
      if (ws === 0) continue;
      const a3 = a * 3,
        c3 = c * 3,
        dx = x[c3] - x[a3],
        dy = x[c3 + 1] - x[a3 + 1],
        dz = x[c3 + 2] - x[a3 + 2],
        d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d < 1e-9) continue;
      const kq = kind[q],
        over = d - len[q];
      if (kq === 2 && over < 0) continue;
      const f = ((kq === 1 ? bend : 1) * over) / (d * ws);
      x[a3] += dx * f * wa;
      x[a3 + 1] += dy * f * wa;
      x[a3 + 2] += dz * f * wa;
      x[c3] -= dx * f * wc;
      x[c3 + 1] -= dy * f * wc;
      x[c3 + 2] -= dz * f * wc;
    }
    if (b.mid) straighten(b, o.straight);
    if (b.runs) keepShape(b, Math.min(0.9, o.straight * 1.6));
    if ((it + 1) % every === 0 && it < o.iters - 1) collide(b, o, cols, false);
  }
  collide(b, o, cols, true);
}
// draw the middle of every three points in a row towards the line between the other two
function straighten(b, k) {
  if (!k) return;
  const { x, w, mid } = b;
  for (let q = 0; q < mid.length; q += 3) {
    const a = mid[q],
      m = mid[q + 1],
      c = mid[q + 2],
      wa = w[a],
      wm = w[m],
      wc = w[c],
      ws = wm + 0.25 * (wa + wc);
    if (ws === 0) continue;
    const a3 = a * 3,
      m3 = m * 3,
      c3 = c * 3,
      s = k / ws;
    for (let j = 0; j < 3; j++) {
      const off = (x[m3 + j] - 0.5 * (x[a3 + j] + x[c3 + j])) * s;
      x[m3 + j] -= off * wm;
      x[a3 + j] += 0.5 * off * wa;
      x[c3 + j] += 0.5 * off * wc;
    }
  }
}

// ---------------------------------------------------------------- keeping a shape
// A rope that keeps its line's bends is held in short overlapping runs of points. Each run is turned to fit as well
// as it can over where its points are now, and its points are drawn towards where the run would put them; it
// keeps the twist of a coil, which lengths alone would let flip and unwind.
function makeRuns(home, n, closed, size, stride) {
  const runs = [],
    starts = [];
  if (closed) for (let s0 = 0; s0 < n; s0 += stride) starts.push(s0);
  else {
    for (let s0 = 0; s0 + size <= n; s0 += stride) starts.push(s0);
    if (starts[starts.length - 1] !== n - size) starts.push(n - size);
  }
  for (const s0 of starts) {
    const ids = Array.from({ length: size }, (_, j) => (s0 + j) % n),
      mid = [0, 0, 0],
      rest = new Float32Array(size * 3);
    for (const i of ids) for (let k = 0; k < 3; k++) mid[k] += home[i * 3 + k] / size;
    ids.forEach((i, j) => {
      for (let k = 0; k < 3; k++) rest[j * 3 + k] = home[i * 3 + k] - mid[k];
    });
    runs.push({ ids, rest, q: [0, 0, 0, 1] });
  }
  return runs;
}
// the turn that best carries a run's resting offsets onto its offsets now, found a little at a time from the last
// frame's (after Müller and others, 2016); A holds the sum of now times rest, column by column
function bestTurn(A, q) {
  for (let it = 0; it < 6; it++) {
    const [x, y, z, w] = q,
      r0x = 1 - 2 * (y * y + z * z),
      r0y = 2 * (x * y + z * w),
      r0z = 2 * (x * z - y * w),
      r1x = 2 * (x * y - z * w),
      r1y = 1 - 2 * (x * x + z * z),
      r1z = 2 * (y * z + x * w),
      r2x = 2 * (x * z + y * w),
      r2y = 2 * (y * z - x * w),
      r2z = 1 - 2 * (x * x + y * y);
    const d =
        Math.abs(r0x * A[0] + r0y * A[1] + r0z * A[2] + r1x * A[3] + r1y * A[4] + r1z * A[5] + r2x * A[6] + r2y * A[7] + r2z * A[8]) + 1e-9,
      ox = (r0y * A[2] - r0z * A[1] + r1y * A[5] - r1z * A[4] + r2y * A[8] - r2z * A[7]) / d,
      oy = (r0z * A[0] - r0x * A[2] + r1z * A[3] - r1x * A[5] + r2z * A[6] - r2x * A[8]) / d,
      oz = (r0x * A[1] - r0y * A[0] + r1x * A[4] - r1y * A[3] + r2x * A[7] - r2y * A[6]) / d,
      ang = Math.hypot(ox, oy, oz);
    if (ang < 1e-9) break;
    const s = Math.sin(ang / 2) / ang,
      px = ox * s,
      py = oy * s,
      pz = oz * s,
      pw = Math.cos(ang / 2),
      // q = p * q
      nx = pw * x + px * w + py * z - pz * y,
      ny = pw * y - px * z + py * w + pz * x,
      nz = pw * z + px * y - py * x + pz * w,
      nw = pw * w - px * x - py * y - pz * z,
      l = Math.hypot(nx, ny, nz, nw) || 1;
    q[0] = nx / l;
    q[1] = ny / l;
    q[2] = nz / l;
    q[3] = nw / l;
  }
  return q;
}
function keepShape(b, k) {
  if (!k) return;
  const { x, w } = b,
    A = (b.A ||= new Float32Array(9));
  for (const run of b.runs) {
    const { ids, rest, q } = run,
      m = ids.length;
    let cx = 0,
      cy = 0,
      cz = 0;
    for (const i of ids) ((cx += x[i * 3] / m), (cy += x[i * 3 + 1] / m), (cz += x[i * 3 + 2] / m));
    A.fill(0);
    for (let j = 0; j < m; j++) {
      const i3 = ids[j] * 3,
        px = x[i3] - cx,
        py = x[i3 + 1] - cy,
        pz = x[i3 + 2] - cz,
        rx = rest[j * 3],
        ry = rest[j * 3 + 1],
        rz = rest[j * 3 + 2];
      A[0] += px * rx;
      A[1] += py * rx;
      A[2] += pz * rx;
      A[3] += px * ry;
      A[4] += py * ry;
      A[5] += pz * ry;
      A[6] += px * rz;
      A[7] += py * rz;
      A[8] += pz * rz;
    }
    const [qx, qy, qz, qw] = bestTurn(A, q);
    for (let j = 0; j < m; j++) {
      const i = ids[j];
      if (w[i] === 0) continue;
      const i3 = i * 3,
        rx = rest[j * 3],
        ry = rest[j * 3 + 1],
        rz = rest[j * 3 + 2],
        // the resting offset turned by q
        tx = 2 * (qy * rz - qz * ry),
        ty = 2 * (qz * rx - qx * rz),
        tz = 2 * (qx * ry - qy * rx),
        gx = rx + qw * tx + (qy * tz - qz * ty),
        gy = ry + qw * ty + (qz * tx - qx * tz),
        gz = rz + qw * tz + (qx * ty - qy * tx);
      x[i3] += (cx + gx - x[i3]) * k;
      x[i3 + 1] += (cy + gy - x[i3 + 1]) * k;
      x[i3 + 2] += (cz + gz - x[i3 + 2]) * k;
    }
  }
}

// The wind: a steady blow that gusts, with swirls in it that are carried along with it.
function windAt(o, t, x, y, z) {
  const s = o.blow,
    q = o.turb * o.wind,
    f = 0.6,
    run = o.wind * t * 0.5,
    sx = (x - o.wdir[0] * run) * f,
    sy = (y - o.wdir[1] * run) * f,
    sz = (z - o.wdir[2] * run) * f;
  return [
    o.wdir[0] * s + q * noise3(sx, sy + 7.1, sz + t * 0.3),
    o.wdir[1] * s + q * 0.6 * noise3(sx + 5.3, sy, sz + 11.7 + t * 0.3),
    o.wdir[2] * s + q * noise3(sx + 13.1, sy + 2.9, sz + t * 0.3),
  ];
}
function gustAt(o, t) {
  o.blow = o.wind * (1 + o.gust * noise3(t * 0.5, 3.7, 1.3));
}
// What the air does to a sheet. Each triangle is pushed along its facing by the air blowing through it (the wind,
// less its own movement, so a falling sheet floats down), and dragged a little along itself by the air blowing
// across it; the push is shared among its corners by area, so a finer sheet is pushed just as hard.
function sheetAir(b, tris, o, t, h) {
  const { x, p, acc, n } = b;
  acc.fill(0);
  if (!o.air) return;
  const area = (b.area ||= new Float32Array(n)),
    cn = o.air,
    ct = o.air * o.along,
    ih = 1 / (3 * h);
  area.fill(0);
  gustAt(o, t);
  for (let q = 0; q < tris.length; q += 3) {
    const a = tris[q] * 3,
      c = tris[q + 1] * 3,
      d = tris[q + 2] * 3;
    const ux = x[c] - x[a],
      uy = x[c + 1] - x[a + 1],
      uz = x[c + 2] - x[a + 2],
      vx = x[d] - x[a],
      vy = x[d + 1] - x[a + 1],
      vz = x[d + 2] - x[a + 2];
    let nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (l < 1e-12) continue;
    nx /= l;
    ny /= l;
    nz /= l;
    const A = l / 6,
      wv = o.wind
        ? windAt(o, t, (x[a] + x[c] + x[d]) / 3, (x[a + 1] + x[c + 1] + x[d + 1]) / 3, (x[a + 2] + x[c + 2] + x[d + 2]) / 3)
        : null,
      // the air going past it: the wind, less the triangle's own speed
      rx = (wv ? wv[0] : 0) - (x[a] - p[a] + x[c] - p[c] + x[d] - p[d]) * ih,
      ry = (wv ? wv[1] : 0) - (x[a + 1] - p[a + 1] + x[c + 1] - p[c + 1] + x[d + 1] - p[d + 1]) * ih,
      rz = (wv ? wv[2] : 0) - (x[a + 2] - p[a + 2] + x[c + 2] - p[c + 2] + x[d + 2] - p[d + 2]) * ih,
      vn = (rx * nx + ry * ny + rz * nz) * (cn - ct),
      fx = (ct * rx + vn * nx) * A,
      fy = (ct * ry + vn * ny) * A,
      fz = (ct * rz + vn * nz) * A;
    for (const k of [a, c, d]) {
      acc[k] += fx;
      acc[k + 1] += fy;
      acc[k + 2] += fz;
      area[k / 3] += A;
    }
  }
  for (let i = 0; i < n; i++)
    if (area[i] > 0) {
      const s = 1 / area[i];
      acc[i * 3] *= s;
      acc[i * 3 + 1] *= s;
      acc[i * 3 + 2] *= s;
    }
}
// What the air does to a rope: pushed across its length by the air going past it, and a little along it.
function ropeAir(b, o, t, h) {
  const { x, p, acc, n } = b;
  acc.fill(0);
  if (!o.air) return;
  gustAt(o, t);
  const cn = o.air * 0.8,
    ct = o.air * 0.08;
  for (let i = 0; i < n; i++) {
    const i3 = i * 3,
      a = Math.max(0, i - 1) * 3,
      c = Math.min(n - 1, i + 1) * 3;
    let tx = x[c] - x[a],
      ty = x[c + 1] - x[a + 1],
      tz = x[c + 2] - x[a + 2];
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl;
    ty /= tl;
    tz /= tl;
    const wv = o.wind ? windAt(o, t, x[i3], x[i3 + 1], x[i3 + 2]) : [0, 0, 0],
      rx = wv[0] - (x[i3] - p[i3]) / h,
      ry = wv[1] - (x[i3 + 1] - p[i3 + 1]) / h,
      rz = wv[2] - (x[i3 + 2] - p[i3 + 2]) / h,
      along = rx * tx + ry * ty + rz * tz;
    acc[i3] = cn * (rx - tx * along) + ct * tx * along;
    acc[i3 + 1] = cn * (ry - ty * along) + ct * ty * along;
    acc[i3 + 2] = cn * (rz - tz * along) + ct * tz * along;
  }
}

// ---------------------------------------------------------------- the finger
// The finger on the screen as a point on a box's widest side: facing you when the box stands up, seen from above when
// it lies flat (0..1 across the screen and 0..1 up it, over the box grown by half again each way).
export function fingerOn(c, box) {
  const f = c.app?.inputs?.touch?.pts?.[0];
  return f ? fingerOnUV(box, clamp01(f.x), clamp01(1 - f.y)) : null;
}
function fingerOnUV(box, u, v) {
  const { lo, hi } = box,
    ext = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]],
    mid = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2],
    big = Math.max(ext[0], ext[1], ext[2], 0.5) * 1.5;
  return ext[1] >= ext[2]
    ? [mid[0] + (u - 0.5) * big, mid[1] + (v - 0.5) * big, mid[2]]
    : [mid[0] + (u - 0.5) * big, mid[1], mid[2] - (v - 0.5) * big];
}
// the stretch of space the finger reaches over a box (see fingerOn), as a box
function fingerArea(box) {
  const lo = fingerOnUV(box, 0, 0),
    hi = fingerOnUV(box, 1, 1);
  return { lo: lo.map((v, k) => Math.min(v, hi[k])), hi: lo.map((v, k) => Math.max(v, hi[k])) };
}
// Hold the point nearest the finger while it is down, and drag it about; let it go, at the speed it was going,
// when the finger lifts. The box the finger is measured over is kept from the moment it went down, so the cloth
// moving does not move what the finger means.
function grabWith(c, b) {
  if (!c.app?.inputs?.touch?.pts?.[0]) return ((b.grab = -1), false);
  const x = b.x;
  if (b.grab < 0) {
    b.grabBox = boxOf(x, b.n);
    const T = fingerOn(c, b.grabBox);
    let best = Infinity;
    for (let i = 0; i < b.n; i++) {
      const d = (x[i * 3] - T[0]) ** 2 + (x[i * 3 + 1] - T[1]) ** 2 + (x[i * 3 + 2] - T[2]) ** 2;
      if (d < best) ((best = d), (b.grab = i));
    }
  }
  const T = fingerOn(c, b.grabBox),
    g = b.grab * 3;
  for (let k = 0; k < 3; k++) {
    b.p[g + k] = x[g + k];
    x[g + k] += (T[k] - x[g + k]) * 0.5;
  }
  b.w[b.grab] = 0;
  return true;
}

// A steadier box to frame it by than its shape's own: it takes in at once wherever the points go, and lets go of
// where they were over a second or two, so a flapping cloth or a swinging rope does not make the camera breathe.
// One that is let fall also takes in the floor it will land on, so the floor stays put while it falls.
function frameOf(b, dt, floor, also) {
  const cur = boxOf(b.x, b.n);
  if (also)
    for (let k = 0; k < 3; k++) {
      cur.lo[k] = Math.min(cur.lo[k], also.lo[k]);
      cur.hi[k] = Math.max(cur.hi[k], also.hi[k]);
    }
  if (!b.env) b.env = { lo: cur.lo.slice(), hi: cur.hi.slice() };
  const k = 1 - Math.exp(-dt / 1.5),
    E = b.env;
  for (let i = 0; i < 3; i++) {
    E.lo[i] = cur.lo[i] < E.lo[i] ? cur.lo[i] : E.lo[i] + (cur.lo[i] - E.lo[i]) * k;
    E.hi[i] = cur.hi[i] > E.hi[i] ? cur.hi[i] : E.hi[i] + (cur.hi[i] - E.hi[i]) * k;
  }
  const lo = E.lo.slice(),
    hi = E.hi.slice();
  if (floor !== null) lo[1] = Math.min(lo[1], floor);
  const c = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  return { lo, hi, c, r: Math.max(0.05, Math.hypot(hi[0] - c[0], hi[1] - c[1], hi[2] - c[2])) };
}

// ---------------------------------------------------------------- settings both share
const AIR_PARAMS = d => [
  G('Wind'),
  R('wind', 'Wind', 0, 12, d),
  R('wturn', 'Blows towards (round)', -180, 180, 0, 1, '°'),
  R('wup', 'Blows towards (up)', -90, 90, 0, 1, '°'),
  R('gust', 'Gusts', 0, 1, 0.5),
  R('turb', 'Swirls', 0, 1, 0.4),
];
const FALL_PARAMS = [
  G('Falls on'),
  S('cshape', 'Each object in port 2 counts as', ['A ball or a box, whichever fits it better', 'A ball round it', 'A box round it'], 0),
  S('floor', 'Floor', ['Under the objects in port 2, or a little below it', 'No floor', 'At a height'], 0),
  W(R('fy', 'Floor height', -20, 20, -1.5), { floor: [2] }),
  R('thick', 'Keeps this far off what it touches', 0, 0.3, 0.03),
  R('friction', 'Grip on what it touches', 0, 1, 0.3),
];
// the settings, ready for the simulation; start is the box round the shape as it came in
function opts(P, cols, start) {
  const a = P.wturn * D2R,
    e = P.wup * D2R;
  let floor = null;
  if ((P.floor | 0) === 2) floor = P.fy;
  else if ((P.floor | 0) === 0) {
    if (cols.length) floor = Math.min(...cols.map(k => k.lo[1]));
    else floor = start.lo[1] - Math.max(start.hi[0] - start.lo[0], start.hi[1] - start.lo[1], start.hi[2] - start.lo[2], 0.5) * 0.6;
  }
  return {
    weight: P.weight,
    keep: 1 - P.drag * 0.08,
    iters: Math.round(3 + P.stiff * 13),
    bend: P.bend * P.bend * 0.8,
    straight: P.bend * P.bend * 0.5,
    air: (P.air ?? 0.5) * 8,
    along: 0.5,
    wind: P.wind,
    wdir: [Math.cos(e) * Math.cos(a), Math.sin(e), -Math.cos(e) * Math.sin(a)],
    gust: P.gust,
    turb: P.turb,
    blow: P.wind,
    cols,
    floor,
    thick: P.thick,
    friction: P.friction,
  };
}
// A body that has come apart (a number run off to infinity, or not a number at all) starts again from the shape
// coming in, rather than taking the whole scene, and the camera framing it, with it.
function broken(b) {
  let s = 0;
  for (let i = 0; i < b.x.length; i++) s += b.x[i];
  return !Number.isFinite(s);
}
// a rope has few points, so it can take finer steps, which hold it together better than more goes round
function substeps(dt, fine) {
  const steps = Math.max(1, Math.min(fine ? 8 : 4, Math.ceil(dt * (fine ? 180 : 90))));
  return { steps, h: dt / steps };
}

// ---------------------------------------------------------------- Cloth 3D
const FLAG = { mesh: grid(3, 2, 30, 20, true), xf: I4(), mat: { kind: 0, col: [0.9, 0.22, 0.3], rough: 0.75, metal: 0, emit: 0 } };
// a picture plugged straight in: a flag as wide as the picture is, 2 high, with the picture on it
function picFlag(st, pic) {
  const a = Math.min(3, Math.max(0.33, pic.w / Math.max(1, pic.h))),
    k = a.toFixed(2);
  if (st.picKey !== k) {
    st.picKey = k;
    st.picMesh = grid(2 * a, 2, Math.round(Math.min(40, 20 * a)), 20, true);
  }
  return {
    ...emptyScene(),
    items: [{ mesh: st.picMesh, xf: I4(), mat: { kind: 0, col: [1, 1, 1], rough: 0.8, metal: 0, emit: 0, tex: pic.tex, live: true } }],
  };
}
const PINS = [
  'Its top edge',
  'Its left edge, like a flag',
  'Its two top corners',
  'Its middle',
  'All round its edges',
  'Nothing: it falls',
];

// The cloth worked out from a mesh: its points joined where they sit together (g maps each of the mesh's points to
// one of the cloth's), the lengths along every edge and across every fold, its triangles (for the wind), which points
// lie on an edge of it, and the box round it as it came in.
function clothOf(mesh, pos) {
  const wp = weldOf(mesh, true),
    n = wp.groups,
    g = wp.g,
    P = new Float32Array(n * 3);
  for (let i = 0; i < g.length; i++) for (let k = 0; k < 3; k++) P[g[i] * 3 + k] = pos[i * 3 + k];
  const idx = mesh.idx,
    tris = new Int32Array(idx.length),
    edges = new Map(),
    pairs = [],
    kinds = [];
  for (let i = 0; i < idx.length; i++) tris[i] = g[idx[i]];
  for (let q = 0; q < tris.length; q += 3)
    for (let e = 0; e < 3; e++) {
      const a = tris[q + e],
        b = tris[q + ((e + 1) % 3)],
        far = tris[q + ((e + 2) % 3)];
      if (a === b) continue;
      const k = a < b ? a * n + b : b * n + a,
        seen = edges.get(k);
      if (!seen) {
        edges.set(k, { far, uses: 1 });
        pairs.push(a, b);
        kinds.push(0);
      } else {
        seen.uses++;
        // across the fold between this triangle and the one on the other side of the edge
        if (seen.far !== far && seen.uses === 2) (pairs.push(seen.far, far), kinds.push(1));
      }
    }
  const edge = new Uint8Array(n);
  for (const [k, e] of edges)
    if (e.uses === 1) {
      const a = Math.floor(k / n);
      edge[a] = edge[k - a * n] = 1;
    }
  return { P, n, g, tris, pairs, kinds, edge, box: boxOf(P, n), size: mesh.bounds };
}
// which points are held, for each way of holding it
function heldPoints(cl, pin) {
  const { P, n, edge, box } = cl,
    { lo, hi } = box,
    ext = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]],
    tol = k => Math.max(1e-4, ext[k] * 0.02),
    held = new Uint8Array(n);
  // a sheet lying flat has no top: its back edge stands in for it
  const flat = ext[1] < 0.05 * Math.max(ext[0], ext[2]),
    onTop = i => (flat ? P[i * 3 + 2] <= lo[2] + tol(2) : P[i * 3 + 1] >= hi[1] - tol(1));
  if (pin === 0) for (let i = 0; i < n; i++) held[i] = onTop(i) ? 1 : 0;
  else if (pin === 1) for (let i = 0; i < n; i++) held[i] = P[i * 3] <= lo[0] + tol(0) ? 1 : 0;
  else if (pin === 2) {
    let a = -1,
      b = -1;
    for (let i = 0; i < n; i++)
      if (onTop(i)) {
        if (a < 0 || P[i * 3] < P[a * 3]) a = i;
        if (b < 0 || P[i * 3] > P[b * 3]) b = i;
      }
    if (a >= 0) held[a] = held[b] = 1;
  } else if (pin === 3) {
    const m = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
    let best = Infinity,
      bi = 0;
    for (let i = 0; i < n; i++) {
      const d = (P[i * 3] - m[0]) ** 2 + (P[i * 3 + 1] - m[1]) ** 2 + (P[i * 3 + 2] - m[2]) ** 2;
      if (d < best) ((best = d), (bi = i));
    }
    held[bi] = 1;
  } else if (pin === 4) held.set(edge);
  return held;
}
// has the shape coming in changed size by more than a quarter since the cloth was made from it?
function resized(a, b) {
  const big = Math.max(a.hi[0] - a.lo[0], a.hi[1] - a.lo[1], a.hi[2] - a.lo[2], 1e-6);
  for (let k = 0; k < 3; k++) if (Math.abs(a.hi[k] - a.lo[k] - (b.hi[k] - b.lo[k])) > big * 0.25) return true;
  return false;
}
const CLOTH_NOTES = {
  standin: [
    'stand-in flag · plug a Grid in',
    'Nothing is plugged into the first port, so it flies a stand-in flag. Wire in a Grid (finer grids fold more softly), or any shape.',
  ],
  nomesh: [
    'no shape · plug a Grid in',
    'What is plugged into the first port has no surface to make cloth of (a line has none), so it flies a stand-in flag. Wire in a Grid, or any shape.',
  ],
  big: [
    'too many points · use a coarser grid',
    'This shape has more points than the cloth can move smoothly on a phone (6,000), so it is left as it is. Lower the Grid’s columns and rows.',
  ],
};

add({
  type: 'g3cloth',
  label: 'Cloth 3D',
  inputs: 2,
  inputNames: ['cloth: a Grid (works best), any shape, or a picture to fly as a flag', 'things it falls on (optional)'],
  geoIn: [0, 1],
  // a picture in the first port becomes the cloth itself: a flag the picture's shape, printed with it
  picIn: [0],
  notes: CLOTH_NOTES,
  desc: 'Turns a shape into cloth: it hangs from an edge or a corner, flaps and billows in the wind, falls and drapes over the objects plugged into its second port, and lands on the floor. Drag a finger across the screen to pull it about. A Grid makes the best cloth; finer grids fold more softly.',
  params: [
    G('Cloth'),
    S('pin', 'Held by', PINS, 1),
    R('weight', 'Gravity', 0, 3, 1),
    R('stiff', 'Stiffness (low is stretchy)', 0, 1, 0.7),
    R('bend', 'Resists folding', 0, 1, 0.3),
    R('air', 'Air resistance (floats down like silk)', 0, 1, 0.5),
    R('drag', 'Settles down', 0, 1, 0.1),
    R('speed', 'Time speed', 0, 2, 1),
    B('grab', 'Pull it about with your finger', true),
    B('restart', 'Start again'),
    R('every', 'Start again every (s, 0 = never)', 0, 30, 0, 0.5),
    ...AIR_PARAMS(7),
    ...FALL_PARAMS,
  ],
  presets: [
    { n: 'Flag in the wind', p: {} },
    { n: 'Curtain in a breeze', p: { pin: 0, wind: 0.8, wturn: 90, gust: 1, turb: 0.8 } },
    { n: 'Hung by two corners', p: { pin: 2, wind: 0.6, wturn: 90 } },
    { n: 'Drop it', p: { pin: 5, wind: 0 } },
    { n: 'Stormy', p: { wind: 11, gust: 1, turb: 0.9 } },
    { n: 'Silk', p: { air: 1, weight: 0.6, bend: 0.1, wind: 3, turb: 0.8 } },
  ],
  render(c) {
    const P = c.P,
      st = c.state,
      pic = !sceneOf(c.ins[0]) && c.ins[0]?.tex ? c.ins[0] : null,
      g = pic ? picFlag(st, pic) : sceneOf(c.ins[0]),
      g2 = sceneOf(c.ins[1]),
      // (smoke from Smoke 3D passes through: it is no sheet)
      sheet = it => it.mesh && !it.vol,
      own = !!g && g.items.some(sheet),
      src = own ? g : { ...emptyScene(), ...(g || {}), items: [FLAG, ...(g ? g.items : [])] },
      dt = stepTime(c),
      cols = collidersOf(g2, P.cshape | 0);
    // one cloth for each shape coming in, made again when the shapes change, or on Start again
    const key = src.items.map(it => (sheet(it) ? it.mesh.idx.length + ':' + it.mesh.n : '-')).join('|');
    if (restarted(c) || st.key !== key || !st.bodies) {
      st.key = key;
      st.bodies = new Map();
    }
    let big = false,
      grabbed = false;
    const items = src.items.map((it, i) => {
      if (!sheet(it)) return it;
      let b = st.bodies.get(i);
      if (b && resized(b.cl.size, it.mesh.bounds)) b = null;
      const pos = baked(it);
      if (!b) {
        if (weldOf(it.mesh, true).groups > MAX_POINTS) {
          big = true;
          return it;
        }
        const cl = clothOf(it.mesh, pos);
        b = makeBody(cl.P, cl.pairs, cl.kinds);
        b.cl = cl;
        st.bodies.set(i, b);
      }
      const cl = b.cl,
        held = heldPoints(cl, P.pin | 0);
      // held points go where the shape coming in puts them, so a Transform 3D before the cloth carries what holds it
      for (let q = 0; q < cl.n; q++) b.w[q] = held[q] ? 0 : 1;
      for (let v = 0; v < cl.g.length; v++) {
        const q = cl.g[v];
        if (held[q]) for (let k = 0; k < 3; k++) b.x[q * 3 + k] = b.p[q * 3 + k] = pos[v * 3 + k];
      }
      if (P.grab && grabWith(c, b)) grabbed = true;
      else b.grab = -1;
      const o = opts(P, cols, cl.box);
      if (dt > 0) {
        const { steps, h } = substeps(dt);
        for (let s = 0; s < steps; s++) {
          sheetAir(b, cl.tris, o, c.t + s * h, h);
          step(b, h, o);
        }
      }
      if (broken(b)) {
        st.bodies.delete(i);
        return it;
      }
      // back onto the shape's own points, as a fresh shape
      const out = new Float32Array(pos.length);
      for (let v = 0; v < cl.g.length; v++) {
        const q = cl.g[v] * 3;
        out[v * 3] = b.x[q];
        out[v * 3 + 1] = b.x[q + 1];
        out[v * 3 + 2] = b.x[q + 2];
      }
      const mesh = reshape(it.mesh, out, 'n' + c.node.id + ':' + i);
      mesh.open = true;
      return { mesh, xf: I4(), mat: it.mat, frame: { ...frameOf(b, dt, (P.pin | 0) === 5 ? o.floor : null), of: mesh } };
    });
    note(c, !g ? 'standin' : !own ? 'nomesh' : big ? 'big' : '');
    show(c, {
      items: [...items, ...(g2 ? g2.items : [])],
      lights: [...src.lights, ...(g2 ? g2.lights : [])],
      cam: src.cam || g2?.cam || null,
      fingerBusy: !!(src.fingerBusy || g2?.fingerBusy || grabbed),
    });
  },
});

// ---------------------------------------------------------------- Rope 3D
const ROPE_PINS = ['Its top end', 'Both ends', 'Nothing: it falls', 'Its top end, which follows your finger'];
const STAND_LINE = makeCurve([-2, 1.2, 0, 2, 1.2, 0], false);
const ROPE_MAT = { kind: 0, col: [0.86, 0.72, 0.5], rough: 0.8, metal: 0, emit: 0 };
// n points spread evenly along a curve (a closed one does not repeat its first point at the end)
function resample(pts, closed, n) {
  const P = [];
  for (let i = 0; i < pts.length; i += 3) P.push([pts[i], pts[i + 1], pts[i + 2]]);
  if (closed) P.push(P[0]);
  const cum = [0];
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1], P[i][2] - P[i - 1][2]));
  const total = cum[cum.length - 1],
    out = new Float32Array(n * 3),
    segs = closed ? n : n - 1;
  let j = 0;
  for (let i = 0; i < n; i++) {
    const d = segs > 0 ? (i / segs) * total : 0;
    while (j < cum.length - 2 && cum[j + 1] < d) j++;
    const f = cum[j + 1] > cum[j] ? Math.min(1, (d - cum[j]) / (cum[j + 1] - cum[j])) : 0;
    for (let k = 0; k < 3; k++) out[i * 3 + k] = P[j][k] + (P[j + 1][k] - P[j][k]) * f;
  }
  return out;
}
const ROPE_NOTES = {
  standin: [
    'stand-in rope · plug a Line in',
    'Nothing is plugged into the first port, so it hangs a stand-in rope. Wire in a Line, a Circle or a Spiral.',
  ],
  nocurve: [
    'no line · plug a Line, Circle or Spiral in',
    'A rope is made from a line, and what is plugged into the first port has none, so it hangs a stand-in rope.',
  ],
};

add({
  type: 'g3rope',
  label: 'Rope 3D',
  inputs: 2,
  inputNames: ['rope: a Line, Circle or Spiral', 'things it falls on (optional)'],
  geoIn: [0, 1],
  notes: ROPE_NOTES,
  desc: 'Turns a line into rope: it sags between its ends, swings, sways in the wind, falls and drapes over the objects plugged into its second port, and can be pulled about with a finger. Comes out as a tube, or as a line for Sweep 3D and copies.',
  params: [
    G('Rope'),
    S('pin', 'Held by', ROPE_PINS, 1),
    R('pts', 'Points along it', 8, 200, 48, 1),
    R('slack', 'Length (1 = the line’s own)', 0.5, 2, 1.15),
    R('weight', 'Gravity', 0, 3, 1),
    R('stiff', 'Stiffness (low is stretchy)', 0, 1, 0.8),
    R('bend', 'Resists bending', 0, 1, 0.2),
    R('air', 'Air resistance', 0, 1, 0.3),
    R('drag', 'Settles down', 0, 1, 0.1),
    R('speed', 'Time speed', 0, 2, 1),
    B('coil', 'Keeps the line’s own bends, like a spring (a coil stays a coil)'),
    B('grab', 'Pull it about with your finger', true),
    B('restart', 'Start again'),
    R('every', 'Start again every (s, 0 = never)', 0, 30, 0, 0.5),
    S('as', 'Comes out as', ['A tube', 'A line (for Sweep 3D or copies)'], 0),
    W(R('width', 'Thickness', 0.005, 0.5, 0.04), { as: [0] }),
    ...AIR_PARAMS(1),
    ...FALL_PARAMS,
  ],
  presets: [
    { n: 'Hanging rope', p: {} },
    { n: 'Pendulum', p: { pin: 0, wind: 0, slack: 1 } },
    { n: 'Washing line in a gale', p: { slack: 1.05, wind: 8, wturn: 90, gust: 1, turb: 0.7 } },
    { n: 'Drop it', p: { pin: 2, wind: 0 } },
    { n: 'Lead it with your finger', p: { pin: 3, wind: 0.5, slack: 1 } },
    { n: 'Spring (plug a Spiral in)', p: { pin: 0, wind: 0, slack: 1, coil: true, bend: 0.8, stiff: 1, pts: 160 } },
  ],
  render(c) {
    const P = c.P,
      st = c.state,
      g = sceneOf(c.ins[0]),
      g2 = sceneOf(c.ins[1]),
      own = !!g && g.items.some(it => it.curve),
      src = own ? g : { ...emptyScene(), ...(g || {}), items: [{ curve: STAND_LINE, xf: I4(), mat: ROPE_MAT }, ...(g ? g.items : [])] },
      dt = stepTime(c),
      n = Math.max(3, Math.round(P.pts)),
      pin = P.pin | 0,
      cols = collidersOf(g2, P.cshape | 0);
    const key =
      n + (P.coil ? 'k' : '') + '|' + src.items.map(it => (it.curve ? it.curve.pts.length + (it.curve.closed ? 'c' : 'o') : '-')).join('|');
    if (restarted(c) || st.key !== key || !st.bodies) {
      st.key = key;
      st.bodies = new Map();
    }
    let grabbed = false;
    const items = src.items.map((it, i) => {
      if (!it.curve) return it;
      const pts = it.curve.pts,
        world = new Float32Array(pts.length),
        closed = it.curve.closed;
      for (let v = 0; v < pts.length; v += 3) world.set(apply(it.xf, [pts[v], pts[v + 1], pts[v + 2]]), v);
      const home = resample(world, closed, n);
      let b = st.bodies.get(i);
      if (!b) {
        // A rope straightens itself out. One that keeps its bends is held in short runs that keep their shape
        // (see keepShape), and a closed loop keeps the lengths two points apart, as straightening would draw it in.
        const pairs = [],
          kinds = [],
          coil = !!P.coil,
          link = (a, z, k) => (closed || z < n) && (pairs.push(a, z % n), kinds.push(k));
        for (let q = 0; q < n; q++) {
          link(q, q + 1, coil ? 0 : 2);
          if (closed && !coil) link(q, q + 2, 1);
        }
        b = makeBody(home, pairs, kinds);
        if (coil) b.runs = makeRuns(home, n, closed, Math.min(n, 16), 4);
        else if (!closed) b.mid = Int32Array.from({ length: (n - 2) * 3 }, (_, j) => Math.floor(j / 3) + (j % 3));
        b.slack = P.slack;
        st.bodies.set(i, b);
      }
      // longer than the line, so it sags; it follows Length as it moves, without starting again
      b.slack += (P.slack - b.slack) * (1 - Math.exp(-dt / 0.25));
      for (let q = 0; q < b.len.length; q++) b.len[q] = b.base[q] * b.slack;
      // Held ends go where the line coming in puts them. Its top end is the higher of its two ends (the first, when
      // they are level); a closed loop is held at its highest point, and for both ends halfway round from it too.
      b.w.fill(1);
      let top = 0;
      if (closed) for (let q = 1; q < n; q++) top = home[q * 3 + 1] > home[top * 3 + 1] ? q : top;
      else if (home[(n - 1) * 3 + 1] > home[1] + 1e-6) top = n - 1;
      const hold = q => {
        b.w[q] = 0;
        for (let k = 0; k < 3; k++) b.x[q * 3 + k] = b.p[q * 3 + k] = home[q * 3 + k];
      };
      if (pin === 0) hold(top);
      if (pin === 1) (hold(closed ? top : 0), hold(closed ? (top + (n >> 1)) % n : n - 1));
      if (pin === 3) {
        // the top end is led by the finger, and stays where it was left
        const T = fingerOn(c, boxOf(home, n)),
          t3 = top * 3;
        b.lead ||= Array.from(home.subarray(t3, t3 + 3));
        if (T) {
          for (let k = 0; k < 3; k++) b.lead[k] += (T[k] - b.lead[k]) * 0.4;
          grabbed = true;
        }
        b.w[top] = 0;
        for (let k = 0; k < 3; k++) {
          b.p[t3 + k] = b.x[t3 + k];
          b.x[t3 + k] = b.lead[k];
        }
      } else if (P.grab && grabWith(c, b)) grabbed = true;
      else b.grab = -1;
      const o = opts(P, cols, boxOf(home, n));
      if ((P.as | 0) === 0) o.thick = Math.max(o.thick, P.width);
      if (dt > 0) {
        const { steps, h } = substeps(dt, true);
        for (let s = 0; s < steps; s++) {
          ropeAir(b, o, c.t + s * h, h);
          step(b, h, o);
        }
      }
      if (broken(b)) {
        st.bodies.delete(i);
        return it;
      }
      const slot = 'n' + c.node.id + ':' + i,
        frame = frameOf(b, dt, pin === 2 ? o.floor : null, pin === 3 ? fingerArea(boxOf(home, n)) : null),
        curve = { ...makeCurve(Float32Array.from(b.x), closed), slot };
      if ((P.as | 0) === 1) return { curve, xf: I4(), mat: it.mat, frame: { ...frame, of: curve } };
      const mesh = tubeAlong(curve, P.width, 8);
      if (mesh) mesh.slot = slot;
      return mesh ? { mesh, xf: I4(), mat: it.mat, frame: { ...frame, of: mesh } } : it;
    });
    note(c, !g ? 'standin' : !own ? 'nocurve' : '');
    show(c, {
      items: [...items, ...(g2 ? g2.items : [])],
      lights: [...src.lights, ...(g2 ? g2.lights : [])],
      cam: src.cam || g2?.cam || null,
      fingerBusy: !!(src.fingerBusy || g2?.fingerBusy || grabbed),
    });
  },
});
