// 3D scan loading: PLY (point clouds and meshes), GLB/glTF (textured meshes), OBJ and XYZ text.
// Everything is turned into one cloud of coloured points, centred and scaled to fit a 2-unit box, entirely on this device.
export const SCANS = new Map(); // node id -> { pos: Float32Array(n*3), col: Uint8Array(n*3), n, name, ver }
let verCounter = 1;
const MAX_POINTS = 700000,
  MESH_POINTS = 450000;

// ---------------------------------------------------------------- helpers
function finish(pos, col, name) {
  let n = pos.length / 3;
  if (!n) throw new Error('That file has no points in it.');
  if (n > MAX_POINTS) {
    const keep = MAX_POINTS,
      np = new Float32Array(keep * 3),
      nc = new Uint8Array(keep * 3);
    const step = n / keep;
    for (let i = 0; i < keep; i++) {
      const j = Math.floor(i * step) * 3;
      np.set(pos.subarray(j, j + 3), i * 3);
      nc.set(col.subarray(j, j + 3), i * 3);
    }
    pos = np;
    col = nc;
    n = keep;
  }
  let lo = [1e30, 1e30, 1e30],
    hi = [-1e30, -1e30, -1e30];
  // use 0.5%-99.5% range so stray points don't shrink the scene
  const sorted = [0, 1, 2].map(a => {
    const arr = new Float32Array(Math.min(n, 20000));
    const st = n / arr.length;
    for (let i = 0; i < arr.length; i++) arr[i] = pos[Math.floor(i * st) * 3 + a];
    return arr.sort();
  });
  for (let a = 0; a < 3; a++) {
    lo[a] = sorted[a][Math.floor(sorted[a].length * 0.005)];
    hi[a] = sorted[a][Math.floor(sorted[a].length * 0.995)];
  }
  const ext = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1;
  const s = 2 / ext;
  const c = [0, 1, 2].map(a => (lo[a] + hi[a]) / 2);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = (pos[i * 3] - c[0]) * s;
    pos[i * 3 + 1] = (pos[i * 3 + 1] - c[1]) * s;
    pos[i * 3 + 2] = (pos[i * 3 + 2] - c[2]) * s;
  }
  return { pos, col, n, name, spacing: spacingOf(pos, n), ver: verCounter++ };
}

// How far apart the points sit, in the 2-unit box everything above is scaled into. The renderer sizes
// each point from this, so that a scan reads as a surface rather than as a dusting of specks whatever
// its own resolution - a dense Polycam capture and a sparse one should both look solid, and the only
// way to know how big a point should be is to know how far it is from the next one.
//
// Measured on a random sample, then scaled back up: a scan is a surface, so taking a fraction f of the
// points multiplies the gaps by 1/sqrt(f). (A cloud filling a volume would follow a cube root and this
// reads a little wide for one, which is the harmless direction: slightly overlapping points look solid,
// slightly separated ones look like noise.) Sampling is what keeps this under about 30ms on a
// 700,000-point scan rather than a visible pause. Checked against clouds whose spacing is known: an
// even lattice measures its own gap exactly, a scattered cloud within about 8%.
export function spacingOf(pos, n) {
  // An eighth of the cloud at most, never all of it: the doubling below assumes the sample is scattered
  // rather than evenly spread, and a cloud already on a regular lattice would hand back its own gap and
  // come out twice too wide. At an eighth a lattice and a random cloud both measure their own gap.
  const m = Math.min(20000, n >> 3);
  if (m < 64) return 2 / Math.sqrt(Math.max(n, 1));
  // A real random sample, not every n/m'th point. Scanners often write their points in scan order, so
  // a fixed stride lands on points that are neighbours along one axis - on a regular grid that read the
  // gaps five times too small. Partial Fisher-Yates, on a fixed seed so a file always measures the same.
  const idx = new Int32Array(n);
  for (let i = 0; i < n; i++) idx[i] = i;
  let seed = 0x9e3779b9;
  const P = new Float32Array(m * 3);
  for (let i = 0; i < m; i++) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    const r = i + ((seed >>> 0) % (n - i)),
      j = idx[r] * 3;
    idx[r] = idx[i];
    P[i * 3] = pos[j];
    P[i * 3 + 1] = pos[j + 1];
    P[i * 3 + 2] = pos[j + 2];
  }
  // start at the gap a surface of m points spread over the box would have, so a cell holds a few points
  for (let h = 4 / Math.sqrt(m), attempt = 0; attempt < 4; attempt++, h *= 2) {
    const ix = new Int16Array(m * 3),
      cells = new Map();
    const cell = (a, b, c) => ((a + 512) * 1024 + (b + 512)) * 1024 + (c + 512);
    for (let i = 0; i < m; i++) {
      // outliers share the edge cells rather than breaking the key; a median does not care
      for (let a = 0; a < 3; a++) ix[i * 3 + a] = Math.max(-511, Math.min(511, Math.floor(P[i * 3 + a] / h)));
      const k = cell(ix[i * 3], ix[i * 3 + 1], ix[i * 3 + 2]),
        b = cells.get(k);
      b ? b.push(i) : cells.set(k, [i]);
    }
    const got = [],
      every = Math.max(1, Math.floor(m / 2000));
    for (let i = 0; i < m; i += every) {
      const x = P[i * 3],
        y = P[i * 3 + 1],
        z = P[i * 3 + 2];
      let best = Infinity;
      for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++)
          for (let c = -1; c <= 1; c++) {
            const bucket = cells.get(cell(ix[i * 3] + a, ix[i * 3 + 1] + b, ix[i * 3 + 2] + c));
            if (!bucket) continue;
            for (const j of bucket) {
              if (j === i) continue;
              const d = (P[j * 3] - x) ** 2 + (P[j * 3 + 1] - y) ** 2 + (P[j * 3 + 2] - z) ** 2;
              if (d < best) best = d;
            }
          }
      if (best < Infinity) got.push(Math.sqrt(best));
    }
    if (got.length > 200) {
      got.sort((a, b) => a - b);
      // The doubling turns "how far is the nearest other point" into "what gap would an even grid of
      // this density have", which is the number a point has to be as wide as to close the surface up.
      // Scattered points sit in pairs and clumps, so their nearest neighbour is about half the gap -
      // measured, a perfect lattice and a random cloud of the same density now both read their own gap.
      const d = 2 * got[got.length >> 1] * Math.sqrt(m / n);
      if (d > 1e-6) return Math.min(d, 0.2);
    }
  }
  return 4 / Math.sqrt(n); // nothing found within four tries: fall back to the even-spread guess
}
// area-weighted random points on triangles. tri(i) -> [a,b,c] vertex indices; colorAt(i,u,v,w)->[r,g,b]
function sampleTriangles(P, triCount, tri, colorAt, target) {
  const cum = new Float64Array(triCount);
  let total = 0;
  for (let i = 0; i < triCount; i++) {
    const [a, b, c] = tri(i);
    const ux = P[b * 3] - P[a * 3],
      uy = P[b * 3 + 1] - P[a * 3 + 1],
      uz = P[b * 3 + 2] - P[a * 3 + 2],
      vx = P[c * 3] - P[a * 3],
      vy = P[c * 3 + 1] - P[a * 3 + 1],
      vz = P[c * 3 + 2] - P[a * 3 + 2];
    const cx = uy * vz - uz * vy,
      cy = uz * vx - ux * vz,
      cz = ux * vy - uy * vx;
    total += Math.sqrt(cx * cx + cy * cy + cz * cz) * 0.5;
    cum[i] = total;
  }
  const pos = new Float32Array(target * 3),
    col = new Uint8Array(target * 3);
  for (let k = 0; k < target; k++) {
    const r = Math.random() * total;
    let lo = 0,
      hi = triCount - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (cum[m] < r) lo = m + 1;
      else hi = m;
    }
    const [a, b, c] = tri(lo);
    let u = Math.random(),
      v = Math.random();
    if (u + v > 1) {
      u = 1 - u;
      v = 1 - v;
    }
    const w = 1 - u - v;
    pos[k * 3] = P[a * 3] * w + P[b * 3] * u + P[c * 3] * v;
    pos[k * 3 + 1] = P[a * 3 + 1] * w + P[b * 3 + 1] * u + P[c * 3 + 1] * v;
    pos[k * 3 + 2] = P[a * 3 + 2] * w + P[b * 3 + 2] * u + P[c * 3 + 2] * v;
    const rgb = colorAt(lo, w, u, v, a, b, c);
    col[k * 3] = rgb[0];
    col[k * 3 + 1] = rgb[1];
    col[k * 3 + 2] = rgb[2];
  }
  return { pos, col };
}

// ---------------------------------------------------------------- PLY
const PLY_SIZES = {
  char: 1,
  int8: 1,
  uchar: 1,
  uint8: 1,
  short: 2,
  int16: 2,
  ushort: 2,
  uint16: 2,
  int: 4,
  int32: 4,
  uint: 4,
  uint32: 4,
  float: 4,
  float32: 4,
  double: 8,
  float64: 8,
};
function plyRead(dv, off, type, le) {
  switch (type) {
    case 'char':
    case 'int8':
      return dv.getInt8(off);
    case 'uchar':
    case 'uint8':
      return dv.getUint8(off);
    case 'short':
    case 'int16':
      return dv.getInt16(off, le);
    case 'ushort':
    case 'uint16':
      return dv.getUint16(off, le);
    case 'int':
    case 'int32':
      return dv.getInt32(off, le);
    case 'uint':
    case 'uint32':
      return dv.getUint32(off, le);
    case 'float':
    case 'float32':
      return dv.getFloat32(off, le);
    default:
      return dv.getFloat64(off, le);
  }
}
function parsePly(buf, name) {
  const head = new TextDecoder('latin1').decode(new Uint8Array(buf, 0, Math.min(buf.byteLength, 20000)));
  const endIdx = head.indexOf('end_header');
  if (endIdx < 0) throw new Error('Not a valid PLY file.');
  let bodyStart = endIdx + 'end_header'.length;
  const nl = new Uint8Array(buf, bodyStart, 2);
  bodyStart += nl[0] === 13 && nl[1] === 10 ? 2 : 1;
  const lines = head.slice(0, endIdx).split(/\r?\n/);
  let format = 'ascii';
  const els = [];
  let cur = null;
  for (const l of lines) {
    const t = l.trim().split(/\s+/);
    if (t[0] === 'format') format = t[1];
    else if (t[0] === 'element') {
      cur = { name: t[1], count: +t[2], props: [] };
      els.push(cur);
    } else if (t[0] === 'property' && cur) {
      if (t[1] === 'list') cur.props.push({ list: true, ct: t[2], it: t[3], name: t[4] });
      else cur.props.push({ type: t[1], name: t[2] });
    }
  }
  if (els.some(e => e.props.some(p => p.name === 'f_dc_0')))
    throw new Error('That is a Gaussian splat file. Export a point cloud or mesh PLY, or a GLB, from Polycam instead.');
  const vEl = els.find(e => e.name === 'vertex');
  if (!vEl) throw new Error('No points found in that PLY.');
  const fEl = els.find(e => e.name === 'face');
  const nV = vEl.count;
  const P = new Float32Array(nV * 3),
    C = new Uint8Array(nV * 3).fill(200);
  const pn = vEl.props.map(p => p.name);
  const ix = pn.indexOf('x'),
    iy = pn.indexOf('y'),
    iz = pn.indexOf('z');
  const ir = ['red', 'r', 'diffuse_red'].map(k => pn.indexOf(k)).find(i => i >= 0) ?? -1,
    ig = ['green', 'g', 'diffuse_green'].map(k => pn.indexOf(k)).find(i => i >= 0) ?? -1,
    ib = ['blue', 'b', 'diffuse_blue'].map(k => pn.indexOf(k)).find(i => i >= 0) ?? -1;
  const tris = [];
  const dv = new DataView(buf);
  if (format === 'ascii') {
    const text = new TextDecoder().decode(new Uint8Array(buf, bodyStart));
    const L = text.split(/\r?\n/);
    let li = 0;
    for (let i = 0; i < nV; i++) {
      const t = L[li++].trim().split(/\s+/).map(Number);
      P[i * 3] = t[ix];
      P[i * 3 + 1] = t[iy];
      P[i * 3 + 2] = t[iz];
      if (ir >= 0) {
        const m = Math.max(t[ir], t[ig], t[ib]) <= 1.001 ? 255 : 1;
        C[i * 3] = t[ir] * m;
        C[i * 3 + 1] = t[ig] * m;
        C[i * 3 + 2] = t[ib] * m;
      }
    }
    if (fEl)
      for (let i = 0; i < fEl.count; i++) {
        const t = L[li++].trim().split(/\s+/).map(Number);
        for (let k = 2; k < t[0]; k++) tris.push(t[1], t[k], t[k + 1]);
      }
  } else {
    const le = format === 'binary_little_endian';
    let off = bodyStart;
    const offs = [];
    let o2 = 0;
    const fixed = vEl.props.every(p => !p.list);
    for (const p of vEl.props) {
      offs.push(o2);
      o2 += PLY_SIZES[p.type] || 0;
    }
    const stride = o2;
    for (let i = 0; i < nV; i++) {
      const b = off + i * stride;
      P[i * 3] = plyRead(dv, b + offs[ix], vEl.props[ix].type, le);
      P[i * 3 + 1] = plyRead(dv, b + offs[iy], vEl.props[iy].type, le);
      P[i * 3 + 2] = plyRead(dv, b + offs[iz], vEl.props[iz].type, le);
      if (ir >= 0) {
        const sc = vEl.props[ir].type.startsWith('float') || vEl.props[ir].type === 'double' ? 255 : 1;
        C[i * 3] = plyRead(dv, b + offs[ir], vEl.props[ir].type, le) * sc;
        C[i * 3 + 1] = plyRead(dv, b + offs[ig], vEl.props[ig].type, le) * sc;
        C[i * 3 + 2] = plyRead(dv, b + offs[ib], vEl.props[ib].type, le) * sc;
      }
    }
    off += nV * stride;
    if (fEl) {
      for (let i = 0; i < fEl.count; i++) {
        let idx = [];
        for (const p of fEl.props) {
          if (p.list) {
            const n = plyRead(dv, off, p.ct, le);
            off += PLY_SIZES[p.ct];
            const arr = [];
            for (let k = 0; k < n; k++) {
              arr.push(plyRead(dv, off, p.it, le));
              off += PLY_SIZES[p.it];
            }
            if (p.name.startsWith('vertex_ind')) idx = arr;
          } else off += PLY_SIZES[p.type];
        }
        for (let k = 1; k < idx.length - 1; k++) tris.push(idx[0], idx[k], idx[k + 1]);
      }
    }
  }
  const triCount = tris.length / 3;
  if (triCount > 0 && nV < MESH_POINTS * 0.6) {
    const r = sampleTriangles(
      P,
      triCount,
      i => [tris[i * 3], tris[i * 3 + 1], tris[i * 3 + 2]],
      (i, w, u, v, a, b, c) => [
        C[a * 3] * w + C[b * 3] * u + C[c * 3] * v,
        C[a * 3 + 1] * w + C[b * 3 + 1] * u + C[c * 3 + 1] * v,
        C[a * 3 + 2] * w + C[b * 3 + 2] * u + C[c * 3 + 2] * v,
      ],
      Math.max(MESH_POINTS, nV),
    );
    return finish(r.pos, r.col, name);
  }
  return finish(P, C, name);
}

// ---------------------------------------------------------------- GLB / glTF
const mul = (a, b) => {
  const o = new Array(16);
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k];
      o[i * 4 + j] = s;
    }
  return o;
};
const trs = (t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]) => {
  const [x, y, z, w] = q;
  const xx = x * x,
    yy = y * y,
    zz = z * z,
    xy = x * y,
    xz = x * z,
    yz = y * z,
    wx = w * x,
    wy = w * y,
    wz = w * z;
  return [
    (1 - 2 * (yy + zz)) * s[0],
    2 * (xy + wz) * s[0],
    2 * (xz - wy) * s[0],
    0,
    2 * (xy - wz) * s[1],
    (1 - 2 * (xx + zz)) * s[1],
    2 * (yz + wx) * s[1],
    0,
    2 * (xz + wy) * s[2],
    2 * (yz - wx) * s[2],
    (1 - 2 * (xx + yy)) * s[2],
    0,
    t[0],
    t[1],
    t[2],
    1,
  ];
};
async function parseGlb(buf, name) {
  const dv = new DataView(buf);
  let json, bin;
  if (dv.getUint32(0, true) === 0x46546c67) {
    let off = 12;
    while (off < buf.byteLength) {
      const len = dv.getUint32(off, true),
        type = dv.getUint32(off + 4, true);
      const chunk = buf.slice(off + 8, off + 8 + len);
      if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(chunk));
      else if (type === 0x004e4942) bin = chunk;
      off += 8 + len;
    }
  } else {
    json = JSON.parse(new TextDecoder().decode(buf));
  }
  if (!json) throw new Error('Could not read that GLB.');
  if (!bin && json.buffers?.[0]?.uri?.startsWith('data:')) {
    const b64 = json.buffers[0].uri.split(',')[1];
    bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0)).buffer;
  }
  if (!bin) throw new Error('This glTF refers to separate files. Export a single .glb from Polycam.');
  const CT = {
    5120: [Int8Array, 1],
    5121: [Uint8Array, 1],
    5122: [Int16Array, 2],
    5123: [Uint16Array, 2],
    5125: [Uint32Array, 4],
    5126: [Float32Array, 4],
  };
  const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  const acc = (i, asFloat = true) => {
    const a = json.accessors[i],
      bv = json.bufferViews[a.bufferView],
      [T, sz] = CT[a.componentType],
      nc = NC[a.type];
    const base = (bv.byteOffset || 0) + (a.byteOffset || 0);
    const stride = bv.byteStride || sz * nc;
    const out = asFloat ? new Float32Array(a.count * nc) : new T(a.count * nc);
    const v = new DataView(bin);
    for (let k = 0; k < a.count; k++)
      for (let c = 0; c < nc; c++) {
        const o = base + k * stride + c * sz;
        let x;
        switch (a.componentType) {
          case 5126:
            x = v.getFloat32(o, true);
            break;
          case 5125:
            x = v.getUint32(o, true);
            break;
          case 5123:
            x = v.getUint16(o, true);
            break;
          case 5121:
            x = v.getUint8(o);
            break;
          case 5122:
            x = v.getInt16(o, true);
            break;
          default:
            x = v.getInt8(o);
        }
        if (asFloat && a.normalized) x /= a.componentType === 5121 ? 255 : a.componentType === 5123 ? 65535 : 1;
        out[k * nc + c] = x;
      }
    return { data: out, nc, count: a.count };
  };
  const texCache = new Map();
  const getTex = async ti => {
    if (texCache.has(ti)) return texCache.get(ti);
    const img = json.images?.[json.textures?.[ti]?.source];
    let res = null;
    if (img) {
      try {
        let blob;
        if (img.bufferView !== undefined) {
          const bv = json.bufferViews[img.bufferView];
          blob = new Blob([new Uint8Array(bin, bv.byteOffset || 0, bv.byteLength)], { type: img.mimeType || 'image/jpeg' });
        } else if (img.uri?.startsWith('data:')) {
          blob = await (await fetch(img.uri)).blob();
        }
        if (blob) {
          const bm = await createImageBitmap(blob);
          const sc = Math.min(1, 4096 / Math.max(bm.width, bm.height));
          const w = Math.max(1, Math.round(bm.width * sc)),
            h = Math.max(1, Math.round(bm.height * sc));
          const cv = document.createElement('canvas');
          cv.width = w;
          cv.height = h;
          const cx = cv.getContext('2d', { willReadFrequently: true });
          cx.drawImage(bm, 0, 0, w, h);
          res = { d: cx.getImageData(0, 0, w, h).data, w, h };
        }
      } catch {
        res = null;
      }
    }
    texCache.set(ti, res);
    return res;
  };
  const prims = [];
  const walk = async (ni, parent) => {
    const nd = json.nodes[ni];
    const m = mul(parent, nd.matrix || trs(nd.translation, nd.rotation, nd.scale));
    if (nd.mesh !== undefined)
      for (const pr of json.meshes[nd.mesh].primitives) {
        if (pr.mode !== undefined && pr.mode !== 4) continue;
        const p = acc(pr.attributes.POSITION).data;
        const n = p.length / 3;
        const w = new Float32Array(p.length);
        for (let i = 0; i < n; i++) {
          const x = p[i * 3],
            y = p[i * 3 + 1],
            z = p[i * 3 + 2];
          w[i * 3] = m[0] * x + m[4] * y + m[8] * z + m[12];
          w[i * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
          w[i * 3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
        }
        const idx = pr.indices !== undefined ? acc(pr.indices, false).data : Uint32Array.from({ length: n }, (_, i) => i);
        const uv = pr.attributes.TEXCOORD_0 !== undefined ? acc(pr.attributes.TEXCOORD_0).data : null;
        const cl = pr.attributes.COLOR_0 !== undefined ? acc(pr.attributes.COLOR_0) : null;
        const mat = json.materials?.[pr.material]?.pbrMetallicRoughness || {};
        const tex = mat.baseColorTexture && uv ? await getTex(mat.baseColorTexture.index) : null;
        prims.push({ P: w, idx, uv, cl, tex, f: mat.baseColorFactor || [1, 1, 1, 1] });
      }
    for (const c of nd.children || []) await walk(c, m);
  };
  const sc = json.scenes?.[json.scene ?? 0];
  for (const r of sc ? sc.nodes : [0]) await walk(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  if (!prims.length) throw new Error('No mesh found in that file.');
  // area per primitive
  const areas = prims.map(pr => {
    let t = 0;
    const P = pr.P,
      I = pr.idx;
    for (let i = 0; i < I.length; i += 3) {
      const a = I[i] * 3,
        b = I[i + 1] * 3,
        c = I[i + 2] * 3;
      const ux = P[b] - P[a],
        uy = P[b + 1] - P[a + 1],
        uz = P[b + 2] - P[a + 2],
        vx = P[c] - P[a],
        vy = P[c + 1] - P[a + 1],
        vz = P[c + 2] - P[a + 2];
      t += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) * 0.5;
    }
    return t;
  });
  const tot = areas.reduce((a, b) => a + b, 0) || 1;
  const parts = [];
  prims.forEach((pr, pi) => {
    const target = Math.max(2000, Math.round((MESH_POINTS * areas[pi]) / tot));
    const I = pr.idx;
    const triCount = I.length / 3;
    if (!triCount) return;
    const color = (ti, w, u, v, a, b, c) => {
      let r = 255 * pr.f[0],
        g = 255 * pr.f[1],
        bl = 255 * pr.f[2];
      if (pr.cl) {
        const nc = pr.cl.nc,
          d = pr.cl.data;
        const cr = k => d[a * nc + k] * w + d[b * nc + k] * u + d[c * nc + k] * v;
        r *= cr(0);
        g *= cr(1);
        bl *= cr(2);
      }
      if (pr.tex) {
        const U = pr.uv[a * 2] * w + pr.uv[b * 2] * u + pr.uv[c * 2] * v,
          V = pr.uv[a * 2 + 1] * w + pr.uv[b * 2 + 1] * u + pr.uv[c * 2 + 1] * v;
        const x = Math.min(pr.tex.w - 1, Math.max(0, Math.floor((U - Math.floor(U)) * pr.tex.w))),
          y = Math.min(pr.tex.h - 1, Math.max(0, Math.floor((V - Math.floor(V)) * pr.tex.h)));
        const k = (y * pr.tex.w + x) * 4;
        r = pr.tex.d[k] * pr.f[0];
        g = pr.tex.d[k + 1] * pr.f[1];
        bl = pr.tex.d[k + 2] * pr.f[2];
      }
      return [r, g, bl];
    };
    parts.push(sampleTriangles(pr.P, triCount, i => [I[i * 3], I[i * 3 + 1], I[i * 3 + 2]], color, target));
  });
  const n = parts.reduce((a, p) => a + p.pos.length / 3, 0);
  const pos = new Float32Array(n * 3),
    col = new Uint8Array(n * 3);
  let o = 0;
  for (const p of parts) {
    pos.set(p.pos, o * 3);
    col.set(p.col, o * 3);
    o += p.pos.length / 3;
  }
  return finish(pos, col, name);
}

// ---------------------------------------------------------------- OBJ and plain text points
function parseObj(text, name) {
  const V = [],
    Cc = [];
  const tris = [];
  let hasCol = false;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('v ')) {
      const t = line.trim().split(/\s+/).slice(1).map(Number);
      V.push(t[0], t[1], t[2]);
      if (t.length >= 6) {
        hasCol = true;
        const m = Math.max(t[3], t[4], t[5]) <= 1.001 ? 255 : 1;
        Cc.push(t[3] * m, t[4] * m, t[5] * m);
      } else Cc.push(210, 210, 210);
    } else if (line.startsWith('f ')) {
      const t = line
        .trim()
        .split(/\s+/)
        .slice(1)
        .map(s => {
          let i = parseInt(s.split('/')[0]);
          return i < 0 ? V.length / 3 + i : i - 1;
        });
      for (let k = 1; k < t.length - 1; k++) tris.push(t[0], t[k], t[k + 1]);
    }
  }
  const P = Float32Array.from(V),
    C = Uint8Array.from(Cc);
  if (tris.length) {
    const r = sampleTriangles(
      P,
      tris.length / 3,
      i => [tris[i * 3], tris[i * 3 + 1], tris[i * 3 + 2]],
      (i, w, u, v, a, b, c) => [
        C[a * 3] * w + C[b * 3] * u + C[c * 3] * v,
        C[a * 3 + 1] * w + C[b * 3 + 1] * u + C[c * 3 + 1] * v,
        C[a * 3 + 2] * w + C[b * 3 + 2] * u + C[c * 3 + 2] * v,
      ],
      MESH_POINTS,
    );
    return finish(r.pos, r.col, name);
  }
  return finish(P, C, name);
}
function parseXyz(text, name) {
  const pos = [],
    col = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line
      .trim()
      .split(/[\s,;]+/)
      .map(Number);
    if (t.length < 3 || t.slice(0, 3).some(Number.isNaN)) continue;
    pos.push(t[0], t[1], t[2]);
    if (t.length >= 6 && !t.slice(3, 6).some(Number.isNaN)) {
      const m = Math.max(t[3], t[4], t[5]) <= 1.001 ? 255 : 1;
      col.push(t[3] * m, t[4] * m, t[5] * m);
    } else col.push(210, 210, 210);
  }
  return finish(Float32Array.from(pos), Uint8Array.from(col), name);
}

// Polycam and other apps often hand out a .zip with the scan inside. Read the zip right here (no library):
// find the first scan file in it and unpack only that one, using the browser's built-in decompressor.
const SCAN_EXTS = ['ply', 'glb', 'gltf', 'obj', 'xyz', 'txt', 'pts'];
async function unzipScan(file) {
  const buf = await file.arrayBuffer(),
    dv = new DataView(buf),
    u8 = new Uint8Array(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--)
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) throw new Error('That zip file looks damaged. Open it in Files first, then choose the .glb or .ply inside.');
  let count = dv.getUint16(eocd + 10, true),
    p = dv.getUint32(eocd + 16, true);
  const entries = [];
  for (let k = 0; k < count && p + 46 <= buf.byteLength && dv.getUint32(p, true) === 0x02014b50; k++) {
    const method = dv.getUint16(p + 10, true),
      csize = dv.getUint32(p + 20, true),
      usize = dv.getUint32(p + 24, true),
      nlen = dv.getUint16(p + 28, true),
      xlen = dv.getUint16(p + 30, true),
      clen = dv.getUint16(p + 32, true),
      lho = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nlen));
    entries.push({ name, method, csize, usize, lho });
    p += 46 + nlen + xlen + clen;
  }
  const pick = SCAN_EXTS.map(e => entries.find(x => !/(^|\/)(__MACOSX|\.)/.test(x.name) && x.name.toLowerCase().endsWith('.' + e))).find(
    Boolean,
  );
  if (!pick) throw new Error('No 3D scan inside that zip. Export a PLY or GLB from Polycam.');
  const start = pick.lho + 30 + dv.getUint16(pick.lho + 26, true) + dv.getUint16(pick.lho + 28, true),
    raw = u8.subarray(start, start + pick.csize);
  let data;
  if (pick.method === 0) data = raw;
  else if (pick.method === 8) {
    if (typeof DecompressionStream === 'undefined')
      throw new Error('This browser can’t open zip files. Open it in Files first, then choose the scan inside.');
    data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  } else throw new Error('That zip uses a packing method Spectra can’t read. Open it in Files first, then choose the scan inside.');
  return new File([data], pick.name.split('/').pop(), { type: 'application/octet-stream' });
}

export async function parseScan(file) {
  if ((file.name.split('.').pop() || '').toLowerCase() === 'zip') file = await unzipScan(file);
  const name = file.name,
    ext = (name.split('.').pop() || '').toLowerCase();
  if (ext === 'las' || ext === 'laz' || ext === 'e57')
    throw new Error('LAS and E57 files are not supported yet. Export a PLY or GLB from Polycam.');
  if (ext === 'usdz' || ext === 'fbx' || ext === 'dae')
    throw new Error('Export from Polycam as GLB or PLY. USDZ, FBX and DAE are not supported.');
  const buf = await file.arrayBuffer();
  if (ext === 'ply') return parsePly(buf, name);
  if (ext === 'glb' || ext === 'gltf') return parseGlb(buf, name);
  const head = new Uint8Array(buf, 0, 4);
  if (head[0] === 0x67 && head[1] === 0x6c && head[2] === 0x54 && head[3] === 0x46) return parseGlb(buf, name);
  if (new TextDecoder().decode(head).startsWith('ply')) return parsePly(buf, name);
  const text = new TextDecoder().decode(buf);
  if (ext === 'obj') return parseObj(text, name);
  return parseXyz(text, name);
}

// ---------------------------------------------------------------- built-in demo: a small scanned street corner
export function demoScan() {
  let seed = 7;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const pos = [],
    col = [];
  const add = (x, y, z, r, g, b) => {
    pos.push(x, y, z);
    col.push(r, g, b);
  };
  const rect = (o, u, v, n, f) => {
    for (let i = 0; i < n; i++) {
      const a = rnd(),
        b = rnd();
      const p = [o[0] + u[0] * a + v[0] * b, o[1] + u[1] * a + v[1] * b, o[2] + u[2] * a + v[2] * b];
      const c = f(a, b, p);
      add(p[0] + (rnd() - 0.5) * 0.004, p[1] + (rnd() - 0.5) * 0.004, p[2] + (rnd() - 0.5) * 0.004, c[0], c[1], c[2]);
    }
  };
  const brick = (a, b, base) => {
    const row = Math.floor(b * 24),
      off = row % 2 ? 0.5 : 0;
    const bx = (a * 14 + off) % 1;
    const m = bx < 0.06 || (b * 24) % 1 < 0.08 ? 0.7 : 1;
    const k = m * (0.85 + rnd() * 0.3);
    return [base[0] * k, base[1] * k, base[2] * k];
  };
  rect([-3, 0, -3], [6, 0, 0], [0, 0, 6], 90000, (a, b) => {
    const c = (Math.floor(a * 12) + Math.floor(b * 12)) % 2 ? 70 : 105;
    const k = c * (0.8 + rnd() * 0.4);
    return [k, k * 0.98, k * 0.95];
  }); // street
  rect([-3, 0, -3], [0, 0, 6], [0, 3.2, 0], 70000, (a, b) => brick(a, b, [190, 120, 95])); // left building
  rect([3, 0, -3], [0, 0, 6], [0, 3.6, 0], 70000, (a, b) => brick(a, b, [205, 190, 165])); // right building
  rect([-3, 0, 3], [6, 0, 0], [0, 3, 0], 40000, (a, b) => brick(a, b, [160, 160, 170])); // end wall
  for (let k = 0; k < 7; k++) {
    const z = -2.6 + k * 0.85;
    rect([-2.995, 0.8, z], [0, 0, 0.5], [0, 0.9, 0], 1400, () => {
      const g = 40 + rnd() * 40;
      return [g * 0.8, g, g * 1.4];
    });
    rect([2.995, 1, z], [0, 0, 0.5], [0, 1.1, 0], 1600, () => {
      const w = rnd() > 0.3;
      return w ? [255, 215 + rnd() * 30, 140] : [30, 40, 60];
    });
  }
  rect([-2.99, 0, -1.2], [0, 0, 1], [0, 1.5, 0], 6000, () => [90 + rnd() * 20, 55, 40]); // door
  for (let k = 0; k < 4; k++) {
    const x = -1.6 + k * 1.1,
      z = -0.8 + (k % 2) * 1.2 - 0.5;
    const h = 0.5 + rnd() * 0.5;
    for (const [o, u, v] of [
      [
        [x, 0, z],
        [0.6, 0, 0],
        [0, h, 0],
      ],
      [
        [x, 0, z + 0.6],
        [0.6, 0, 0],
        [0, h, 0],
      ],
      [
        [x, 0, z],
        [0, 0, 0.6],
        [0, h, 0],
      ],
      [
        [x + 0.6, 0, z],
        [0, 0, 0.6],
        [0, h, 0],
      ],
      [
        [x, h, z],
        [0.6, 0, 0],
        [0, 0, 0.6],
      ],
    ])
      rect(o, u, v, 2600, () => [150 + rnd() * 60, 110 + rnd() * 50, 70]);
  } // crates
  for (let k = 0; k < 3; k++) {
    const z = -2 + k * 2,
      a0 = rnd() * 6;
    for (let i = 0; i < 4000; i++) {
      const t = rnd(),
        ang = rnd() * 6.283;
      const r = 0.03 + (t > 0.9 ? 0.18 * rnd() : 0.0);
      add(2.5 + Math.cos(ang) * r, t * 2.8, z + Math.sin(ang) * r, 70, 72, 80);
    }
    for (let i = 0; i < 5000; i++) {
      const a = rnd() * 6.283,
        b = Math.acos(2 * rnd() - 1);
      add(2.5 + Math.sin(b) * Math.cos(a) * 0.12, 2.9 + Math.cos(b) * 0.12, z + Math.sin(b) * Math.sin(a) * 0.12, 255, 225, 150);
    }
  } // lamps
  // Haze in the air. There used to be 2500 of these and they were fine when every point was drawn the
  // same few pixels wide whatever its distance. Now that a point is sized by how far away it is, the
  // ones near the camera are large, and a specked motes-in-the-air effect turned into a blizzard of
  // white blobs across the street. Fewer and dimmer: they should sit behind the scene, not in it.
  // Kept up out of the street as well as thinned: a mote a arm's length from the camera is drawn as
  // wide as perspective says it should be, which is right for a wall and silly for a speck of dust.
  for (let i = 0; i < 260; i++) add((rnd() - 0.5) * 5.6, 1.5 + rnd() * 1.9, (rnd() - 0.5) * 5.8, 96, 104, 122);
  return finish(Float32Array.from(pos), Uint8Array.from(col), 'Demo street');
}
