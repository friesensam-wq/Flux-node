// The 3D kit's geometry: real meshes built on the CPU and handed from node to node, the way TouchDesigner's SOPs
// hand geometry down their wires. Nothing here touches WebGL; render.js uploads what it is given.
//
// A scene travels on a node's output as rt.geo = { items, lights, cam, fingerBusy? }:
//   item   { mesh | curve, xf: mat4, mat: material or null, inst?: Float32Array (16 per copy), icol?: Float32Array (3 per copy) }
//          Clones (clone-3d.js) also carry iglow (1 per copy: how much it lights itself), cid (1 per copy: which
//          clone it is, out of cn) and iv, a stamp that changes whenever the copies do, so a cached tool after
//          them knows to look again.
//          frame, a box ({ lo, hi, c, r }, in the item's own space) to frame it by in place of its shape's own: cloth
//          and rope (cloth-3d.js) hand on a steadier one, so the camera and floor hold still while they flap about.
//   fingerBusy  an effector, or a cloth or rope being pulled, is following the finger, so Render 3D leaves dragging
//          to it instead of turning round
//   mesh   { pos, nrm, uv, idx, em, n, t, id, bounds }   em = one byte per triangle: which of its edges are real
//          edges (bit 0 = v0-v1, bit 1 = v1-v2, bit 2 = v2-v0), so a wireframe skips the diagonals that split quads
//          open = true for a sheet that is seen from both sides (cloth), so it is drawn without hiding its back
//   curve  { pts, closed, id }                            a line through space, drawn as a thin tube
//   light  { kind: 0 sun, 1 point, 2 spot, 3 sky, col, pos, dir, cone, soft, shadow, shSoft }
//   cam    { eye, target, up, fov }
// Meshes are never changed once built, so a renderer can keep a mesh's GPU copy for as long as it sees the same object.

let NEXT = 1;
export const newId = () => NEXT++;

// ---------------------------------------------------------------- matrices (column-major)
export const I4 = () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
export function mul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}
// move * turn (Y, then X, then Z, all in degrees) * size
export function compose(t = [0, 0, 0], rDeg = [0, 0, 0], s = [1, 1, 1]) {
  const d = Math.PI / 180,
    [x, y, z] = rDeg.map(v => v * d);
  const cx = Math.cos(x),
    sx = Math.sin(x),
    cy = Math.cos(y),
    sy = Math.sin(y),
    cz = Math.cos(z),
    sz = Math.sin(z);
  // R = Ry * Rx * Rz
  const r00 = cy * cz + sy * sx * sz,
    r01 = -cy * sz + sy * sx * cz,
    r02 = sy * cx,
    r10 = cx * sz,
    r11 = cx * cz,
    r12 = -sx,
    r20 = -sy * cz + cy * sx * sz,
    r21 = sy * sz + cy * sx * cz,
    r22 = cy * cx;
  return new Float32Array([
    r00 * s[0],
    r10 * s[0],
    r20 * s[0],
    0,
    r01 * s[1],
    r11 * s[1],
    r21 * s[1],
    0,
    r02 * s[2],
    r12 * s[2],
    r22 * s[2],
    0,
    t[0],
    t[1],
    t[2],
    1,
  ]);
}
export const apply = (m, p) => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
];
export const applyDir = (m, p) => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2],
];
export const maxScale = m => Math.max(Math.hypot(m[0], m[1], m[2]), Math.hypot(m[4], m[5], m[6]), Math.hypot(m[8], m[9], m[10]));

// ---------------------------------------------------------------- building meshes
// A mesh from flat arrays. Triangles are turned to face the way their normals point, so builders need not worry
// about winding, and the per-triangle edge mask follows the vertices when a triangle is flipped.
export function makeMesh(pos, nrm, uv, idx, em) {
  const n = pos.length / 3,
    t = idx.length / 3;
  for (let i = 0; i < t; i++) {
    const a = idx[i * 3],
      b = idx[i * 3 + 1],
      c = idx[i * 3 + 2];
    const ux = pos[b * 3] - pos[a * 3],
      uy = pos[b * 3 + 1] - pos[a * 3 + 1],
      uz = pos[b * 3 + 2] - pos[a * 3 + 2];
    const vx = pos[c * 3] - pos[a * 3],
      vy = pos[c * 3 + 1] - pos[a * 3 + 1],
      vz = pos[c * 3 + 2] - pos[a * 3 + 2];
    const fx = uy * vz - uz * vy,
      fy = uz * vx - ux * vz,
      fz = ux * vy - uy * vx;
    const nx = nrm[a * 3] + nrm[b * 3] + nrm[c * 3],
      ny = nrm[a * 3 + 1] + nrm[b * 3 + 1] + nrm[c * 3 + 1],
      nz = nrm[a * 3 + 2] + nrm[b * 3 + 2] + nrm[c * 3 + 2];
    if (fx * nx + fy * ny + fz * nz < 0) {
      idx[i * 3 + 1] = c;
      idx[i * 3 + 2] = b;
      const m = em[i];
      em[i] = ((m >> 2) & 1) | (m & 2) | ((m & 1) << 2);
    }
  }
  return { pos, nrm, uv, idx, em, n, t, id: newId(), bounds: boundsOf(pos) };
}
export function boundsOf(pos) {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const v = pos[i + k];
      if (v < lo[k]) lo[k] = v;
      if (v > hi[k]) hi[k] = v;
    }
  if (!(lo[0] <= hi[0])) return { lo: [0, 0, 0], hi: [0, 0, 0], c: [0, 0, 0], r: 0 };
  const c = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  let r = 0;
  for (let i = 0; i < pos.length; i += 3) r = Math.max(r, Math.hypot(pos[i] - c[0], pos[i + 1] - c[1], pos[i + 2] - c[2]));
  return { lo, hi, c, r };
}

// A grid of (nu+1) x (nv+1) points from f(u, v) -> [x, y, z, nx, ny, nz], split into triangles with the
// diagonal of every quad left out of the wireframe.
export function sheet(nu, nv, f, out, u0 = 0, u1 = 1, v0 = 0, v1 = 1) {
  const base = out.pos.length / 3;
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++) {
      const u = i / nu,
        v = j / nv;
      const q = f(u, v);
      out.pos.push(q[0], q[1], q[2]);
      out.nrm.push(q[3], q[4], q[5]);
      out.uv.push(u0 + (u1 - u0) * u, v0 + (v1 - v0) * v);
    }
  const W = nu + 1;
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const a = base + j * W + i,
        b = a + 1,
        c = a + W + 1,
        d = a + W;
      out.idx.push(a, b, c, a, c, d);
      out.em.push(0b011, 0b110);
    }
}
export const acc = () => ({ pos: [], nrm: [], uv: [], idx: [], em: [] });
export const finish = o =>
  makeMesh(new Float32Array(o.pos), new Float32Array(o.nrm), new Float32Array(o.uv), new Uint32Array(o.idx), new Uint8Array(o.em));
const TAU = Math.PI * 2;

export function sphere(r, seg) {
  const o = acc(),
    nu = Math.max(3, seg * 2),
    nv = Math.max(2, seg);
  sheet(
    nu,
    nv,
    (u, v) => {
      const th = u * TAU,
        la = (v - 0.5) * Math.PI,
        x = Math.cos(la) * Math.cos(th),
        y = Math.sin(la),
        z = -Math.cos(la) * Math.sin(th);
      return [x * r, y * r, z * r, x, y, z];
    },
    o,
  );
  return finish(o);
}
export function box(w, h, d, div = 1) {
  const o = acc(),
    hs = [w / 2, h / 2, d / 2];
  // each face: its normal axis and sign, and the two axes it spreads along
  for (const [ax, s] of [
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [2, 1],
    [2, -1],
  ]) {
    const a1 = (ax + 1) % 3,
      a2 = (ax + 2) % 3;
    sheet(
      div,
      div,
      (u, v) => {
        const p = [0, 0, 0],
          n = [0, 0, 0];
        p[ax] = s * hs[ax];
        p[a1] = (u * 2 - 1) * hs[a1];
        p[a2] = (v * 2 - 1) * hs[a2];
        n[ax] = s;
        return [...p, ...n];
      },
      o,
    );
  }
  return finish(o);
}
export function torus(R, r, nu, nv) {
  const o = acc();
  sheet(
    Math.max(3, nu),
    Math.max(3, nv),
    (u, v) => {
      const a = u * TAU,
        b = v * TAU,
        nx = Math.cos(b) * Math.cos(a),
        ny = Math.sin(b),
        nz = -Math.cos(b) * Math.sin(a);
      return [(R + r * Math.cos(b)) * Math.cos(a), r * Math.sin(b), -(R + r * Math.cos(b)) * Math.sin(a), nx, ny, nz];
    },
    o,
  );
  return finish(o);
}
// a disc of triangles round a middle point; only the rim is a real edge
function fan(o, r, y, ny, sides) {
  const base = o.pos.length / 3;
  o.pos.push(0, y, 0);
  o.nrm.push(0, ny, 0);
  o.uv.push(0.5, 0.5);
  for (let i = 0; i <= sides; i++) {
    const a = (i / sides) * TAU;
    o.pos.push(Math.cos(a) * r, y, -Math.sin(a) * r);
    o.nrm.push(0, ny, 0);
    o.uv.push(0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5);
  }
  for (let i = 0; i < sides; i++) {
    o.idx.push(base, base + 1 + i, base + 2 + i);
    o.em.push(0b010);
  }
}
export function tube(rTop, rBot, h, sides, caps, rows = 1) {
  const o = acc(),
    s = Math.max(3, sides),
    slope = (rBot - rTop) / Math.max(h, 1e-6);
  sheet(
    s,
    Math.max(1, rows),
    (u, v) => {
      const a = u * TAU,
        r = rBot + (rTop - rBot) * v,
        c = Math.cos(a),
        sn = -Math.sin(a),
        k = 1 / Math.hypot(1, slope);
      return [c * r, (v - 0.5) * h, sn * r, c * k, slope * k, sn * k];
    },
    o,
  );
  if (caps) {
    if (rTop > 1e-6) fan(o, rTop, h / 2, 1, s);
    if (rBot > 1e-6) fan(o, rBot, -h / 2, -1, s);
  }
  return finish(o);
}
// flat grid: lying down like a floor (facing up), or standing up facing you
export function grid(w, l, nx, ny, standing) {
  const o = acc();
  sheet(
    Math.max(1, nx),
    Math.max(1, ny),
    (u, v) => (standing ? [(u - 0.5) * w, (v - 0.5) * l, 0, 0, 0, 1] : [(u - 0.5) * w, 0, (0.5 - v) * l, 0, 1, 0]),
    o,
  );
  return finish(o);
}
export function disc(r, sides) {
  const o = acc();
  fan(o, r, 0, 1, Math.max(3, sides));
  return finish(o);
}

// curves
export const makeCurve = (pts, closed) => ({
  pts: pts instanceof Float32Array ? pts : new Float32Array(pts),
  closed: !!closed,
  id: newId(),
});
export function circleCurve(r, sides) {
  const p = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * TAU;
    p.push(Math.cos(a) * r, 0, -Math.sin(a) * r);
  }
  return makeCurve(p, true);
}
export function lineCurve(len, n, axis) {
  const p = [];
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1) - 0.5) * len,
      q = [0, 0, 0];
    q[axis] = t;
    p.push(...q);
  }
  return makeCurve(p, false);
}
export function spiralCurve(r, turns, h, n, shrink) {
  const p = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1),
      a = t * turns * TAU,
      rr = r * (1 - shrink * t);
    p.push(Math.cos(a) * rr, (t - 0.5) * h, -Math.sin(a) * rr);
  }
  return makeCurve(p, false);
}
// A frame at every point of a curve (and once more at the start, for a closed one): the point p, the way
// on t, and two sideways directions n and b that roll along without twisting.
export function curveFrames(curve) {
  const P = curve.pts,
    m = P.length / 3,
    at = i => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]],
    rows = curve.closed ? m : m - 1;
  const tang = i => {
    const a = at(curve.closed ? (i - 1 + m) % m : Math.max(0, i - 1)),
      b = at(curve.closed ? (i + 1) % m : Math.min(m - 1, i + 1));
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
      l = Math.hypot(...d) || 1;
    return d.map(v => v / l);
  };
  const frames = [];
  let t0 = tang(0),
    nrm = Math.abs(t0[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  for (let i = 0; i <= rows; i++) {
    const t = tang(i % m);
    // project the last normal off the new tangent
    const d = nrm[0] * t[0] + nrm[1] * t[1] + nrm[2] * t[2];
    let n = [nrm[0] - t[0] * d, nrm[1] - t[1] * d, nrm[2] - t[2] * d];
    const l = Math.hypot(...n) || 1;
    n = n.map(v => v / l);
    const b = [t[1] * n[2] - t[2] * n[1], t[2] * n[0] - t[0] * n[2], t[0] * n[1] - t[1] * n[0]];
    frames.push({ p: at(i % m), t, n, b });
    nrm = n;
  }
  return frames;
}
// A curve made solid: a thin tube following it, so it lights and shades like any other object.
export function tubeAlong(curve, radius, sides = 6) {
  const P = curve.pts,
    m = P.length / 3;
  if (m < 2) return null;
  const o = acc(),
    at = i => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]],
    rows = curve.closed ? m : m - 1;
  const frames = curveFrames(curve);
  sheet(
    sides,
    rows,
    (u, v) => {
      const f = frames[Math.round(v * rows)],
        a = u * TAU,
        c = Math.cos(a),
        s = Math.sin(a);
      const dx = f.n[0] * c + f.b[0] * s,
        dy = f.n[1] * c + f.b[1] * s,
        dz = f.n[2] * c + f.b[2] * s;
      return [f.p[0] + dx * radius, f.p[1] + dy * radius, f.p[2] + dz * radius, dx, dy, dz];
    },
    o,
  );
  return finish(o);
}

// ---------------------------------------------------------------- reworking meshes
// Which points are really one point: the same place and, unless byPlace, facing the same way. A sphere's seam
// and poles are made of several copies of one point; summing their normals together keeps a reshaped
// sphere from showing a crease down its seam, while a box's corners (same place, facing apart) stay sharp.
export function weldOf(mesh, byPlace = false) {
  const key = byPlace ? 'weldP' : 'weld';
  if (mesh[key]) return mesh[key];
  const P = mesh.pos,
    N = mesh.nrm,
    n = P.length / 3,
    g = new Int32Array(n),
    seen = new Map();
  let groups = 0;
  for (let i = 0; i < n; i++) {
    const k = Math.round(P[i * 3] * 1e4) + ',' + Math.round(P[i * 3 + 1] * 1e4) + ',' + Math.round(P[i * 3 + 2] * 1e4);
    let list = seen.get(k);
    if (!list) seen.set(k, (list = []));
    let found = -1;
    for (const j of list)
      if (byPlace || N[i * 3] * N[j * 3] + N[i * 3 + 1] * N[j * 3 + 1] + N[i * 3 + 2] * N[j * 3 + 2] > 0.5) {
        found = g[j];
        break;
      }
    if (found < 0) {
      found = groups++;
      list.push(i);
    }
    g[i] = found;
  }
  return (mesh[key] = { g, groups });
}
// each point's sum of the (area-weighted) normals of the triangles round it
function faceSums(pos, idx) {
  const acc = new Float32Array(pos.length);
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3,
      b = idx[i + 1] * 3,
      c = idx[i + 2] * 3;
    const ux = pos[b] - pos[a],
      uy = pos[b + 1] - pos[a + 1],
      uz = pos[b + 2] - pos[a + 2],
      vx = pos[c] - pos[a],
      vy = pos[c + 1] - pos[a + 1],
      vz = pos[c + 2] - pos[a + 2];
    const fx = uy * vz - uz * vy,
      fy = uz * vx - ux * vz,
      fz = ux * vy - uy * vx;
    for (const k of [a, b, c]) {
      acc[k] += fx;
      acc[k + 1] += fy;
      acc[k + 2] += fz;
    }
  }
  return acc;
}
export function computeNormals(pos, idx, weld = null) {
  const acc = faceSums(pos, idx),
    n = pos.length / 3;
  let sum = acc,
    at = i => i * 3;
  if (weld) {
    sum = new Float32Array(weld.groups * 3);
    for (let i = 0; i < n; i++) {
      const q = weld.g[i] * 3;
      sum[q] += acc[i * 3];
      sum[q + 1] += acc[i * 3 + 1];
      sum[q + 2] += acc[i * 3 + 2];
    }
    at = i => weld.g[i] * 3;
  }
  const out = new Float32Array(pos.length);
  for (let i = 0; i < n; i++) {
    const q = at(i),
      l = Math.hypot(sum[q], sum[q + 1], sum[q + 2]) || 1;
    out[i * 3] = sum[q] / l;
    out[i * 3 + 1] = sum[q + 1] / l;
    out[i * 3 + 2] = sum[q + 2] / l;
  }
  return out;
}
// The same triangles with new point positions (and fresh normals), keeping UVs and the wireframe's edge mask.
export function reshape(mesh, pos, slot) {
  const weld = weldOf(mesh);
  return { ...mesh, pos, nrm: computeNormals(pos, mesh.idx, weld), weld, id: newId(), bounds: boundsOf(pos), slot };
}
// Bake an item's placement into its points, so a tool that bends or twists works in the scene's own space.
export function baked(item) {
  if (!item.mesh) return item.mesh;
  const m = item.xf,
    src = item.mesh.pos,
    pos = new Float32Array(src.length);
  for (let i = 0; i < src.length; i += 3) {
    const x = src[i],
      y = src[i + 1],
      z = src[i + 2];
    pos[i] = m[0] * x + m[4] * y + m[8] * z + m[12];
    pos[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    pos[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
  }
  return pos;
}

// ---------------------------------------------------------------- scenes
export const emptyScene = () => ({ items: [], lights: [], cam: null });

// Anything can go into a 3D port. A picture wired into one becomes a flat card with the picture on it,
// two units tall and as wide as the picture's shape, standing upright and facing the camera. So a clip,
// a generator or a whole chain of effects can be cloned, placed, lit and swept by an effector like any
// other object, instead of the wire being refused. One card mesh is kept per shape and reused, because
// a mesh's id is what the renderer batches on: a fresh one each frame would rebuild the buffers.
const CARDS = new Map();
const cardMesh = aspect => {
  const k = Math.min(16, Math.max(0.0625, Math.round(aspect * 50) / 50));
  let m = CARDS.get(k);
  if (!m) {
    if (CARDS.size > 24) CARDS.clear();
    m = grid(2 * k, 2, 1, 1, true);
    m.open = true; // a card is seen from both sides
    m.card = true;
    CARDS.set(k, m);
  }
  return m;
};
export const pictureCard = rt => {
  if (!rt || !rt.tex) return null;
  const w = rt.w > 0 ? rt.w : 1,
    h = rt.h > 0 ? rt.h : 1;
  return {
    items: [
      {
        mesh: cardMesh(w / h),
        xf: I4(),
        // kind 2 is the unlit, glowing surface, so the picture reads at its own brightness whether or
        // not the scene has a light. Put a Material after the card to shade, roughen or tint it.
        mat: { kind: 2, col: [1, 1, 1], rough: 1, metal: 0, emit: 1, tex: rt.tex, live: true },
      },
    ],
    lights: [],
    cam: null,
  };
};
// A particle stream's texture holds raw positions, not a picture, so it never becomes a card.
export const sceneOf = rt => rt?.geo || (rt && !rt.pop ? pictureCard(rt) : null);
// Join several incoming scenes. The first camera found wins, as in a TouchDesigner render with one camera.
export function mergeScenes(list) {
  const s = emptyScene();
  for (const g of list) {
    if (!g) continue;
    s.items.push(...g.items);
    s.lights.push(...g.lights);
    if (!s.cam && g.cam) s.cam = g.cam;
    if (g.fingerBusy) s.fingerBusy = true;
  }
  return s;
}
// Rough size of a scene: the middle and a radius that holds everything, for framing cameras and shadow boxes.
// The box round everything, from the corners of each object's own box carried through its placement,
// and a radius that is the smaller of that box's half-diagonal and the farthest reach of any one object.
// (Growing a cube round each object's sphere instead put a flat 10 m grid inside a 14 m cube, so the
// camera stood twice as far back as it needed to and the floor sat 7 m below the grid.)
export function sceneBounds(items) {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity],
    balls = [];
  const corner = (M, b) => {
    for (let i = 0; i < 8; i++) {
      const p = apply(M, [i & 1 ? b.hi[0] : b.lo[0], i & 2 ? b.hi[1] : b.lo[1], i & 4 ? b.hi[2] : b.lo[2]]);
      for (let k = 0; k < 3; k++) {
        if (p[k] < lo[k]) lo[k] = p[k];
        if (p[k] > hi[k]) hi[k] = p[k];
      }
    }
    balls.push([apply(M, b.c), b.r * maxScale(M)]);
  };
  for (const it of items) {
    // a framing box counts only for the mesh it was made for: a tool that reshapes the mesh drops it
    const b =
      (it.frame && it.frame.of === (it.mesh || it.curve) ? it.frame : null) ||
      (it.mesh ? it.mesh.bounds : it.curve ? (it.curve.bounds ||= boundsOf(it.curve.pts)) : null);
    if (!b) continue;
    // a set of copies that already knows the box round all of them (thousands, moving every frame) says so
    if (it.ibox && it.ibox.of === it.inst) corner(it.xf, it.ibox);
    else if (it.inst) for (let i = 0; i < it.inst.length; i += 16) corner(mul(it.xf, it.inst.subarray(i, i + 16)), b);
    else corner(it.xf, b);
  }
  if (!(lo[0] <= hi[0])) return { c: [0, 0, 0], r: 1, lo: [-1, -1, -1], hi: [1, 1, 1] };
  const c = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  let reach = 0;
  for (const [p, r] of balls) reach = Math.max(reach, Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) + r);
  const half = Math.hypot(hi[0] - c[0], hi[1] - c[1], hi[2] - c[2]);
  return { c, r: Math.max(0.05, Math.min(half, reach)), lo, hi };
}
export const hexRGB = h => {
  const v = parseInt((h || '#ffffff').slice(1), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
};
