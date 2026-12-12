// Reading 3D models into the 3D kit: glTF / GLB (with their colours, pictures, shine and metal), OBJ and STL.
// Every part comes back as a mesh in one shared space, centred and sized to fit a box 2 units across, so a
// model from any program lands at a sensible size. FBX is a closed format with no reader small enough to ship
// in a web page; the message says how to get a GLB out of the program instead.
import { makeMesh, computeNormals, weldOf, boundsOf, mul, I4 } from './core.js';

export const MODELS = new Map(); // node id -> { parts: [{ mesh, col, rough, metal, img }], name, ver }

const FBX_HELP =
  'FBX can’t be read in a web browser. Export the model as GLB instead: in Blender, File › Export › glTF 2.0 (.glb); in Cinema 4D, File › Export › glTF; most other 3D apps and online converters can do the same.';

export async function parseModel(file) {
  const name = file.name.replace(/\.[^.]+$/, ''),
    ext = (file.name.match(/\.([^.]+)$/)?.[1] || '').toLowerCase();
  if (ext === 'fbx') throw new Error(FBX_HELP);
  let parts;
  if (ext === 'obj') parts = parseObj(await file.text());
  else if (ext === 'stl') parts = parseStl(await file.arrayBuffer());
  else if (ext === 'glb' || ext === 'gltf') parts = await parseGltf(await file.arrayBuffer());
  else throw new Error('That isn’t a 3D model this can read. Use a .glb, .gltf, .obj or .stl file.');
  if (!parts.length) throw new Error('No 3D surfaces found in that file.');
  return { parts: fit(parts), name, ver: Date.now() };
}

// centre every part together and size the whole to fit a 2-unit box
function fit(parts) {
  const all = new Float32Array(parts.reduce((s, p) => s + p.pos.length, 0));
  let o = 0;
  for (const p of parts) (all.set(p.pos, o), (o += p.pos.length));
  const b = boundsOf(all),
    span = Math.max(b.hi[0] - b.lo[0], b.hi[1] - b.lo[1], b.hi[2] - b.lo[2]) || 1,
    k = 2 / span;
  return parts
    .map(p => {
      const pos = new Float32Array(p.pos.length);
      for (let i = 0; i < pos.length; i += 3) for (let q = 0; q < 3; q++) pos[i + q] = (p.pos[i + q] - b.c[q]) * k;
      const uv = p.uv || new Float32Array((pos.length / 3) * 2);
      if (!p.nrm) return { ...creased(pos, uv, p.idx), p };
      const mesh = makeMesh(pos, p.nrm, uv, p.idx, new Uint8Array(p.idx.length / 3).fill(7));
      return { mesh, p };
    })
    .map(({ mesh, p }) => ({ mesh, col: p.col || [0.8, 0.8, 0.82], rough: p.rough ?? 0.5, metal: p.metal ?? 0, img: p.img || null }));
}
// A model with no normals of its own: smooth across gentle bends, sharp at corners (a pyramid's faces stay
// flat, a sphere stays round). Each triangle gets its own corners and flat normal, then corners in the same
// place that face within 60° of each other share one. Past 300k triangles it is simply smoothed.
function creased(pos, uv, idx) {
  if (idx.length / 3 > 300000) return { mesh: makeMesh(pos, computeNormals(pos, idx), uv, idx, new Uint8Array(idx.length / 3).fill(7)) };
  const T = idx.length / 3,
    P = new Float32Array(T * 9),
    U = new Float32Array(T * 6);
  for (let t = 0; t < T; t++)
    for (let k = 0; k < 3; k++) {
      const v = idx[t * 3 + k];
      P.set(pos.subarray(v * 3, v * 3 + 3), (t * 3 + k) * 3);
      U.set(uv.subarray(v * 2, v * 2 + 2), (t * 3 + k) * 2);
    }
  const I = Uint32Array.from({ length: T * 3 }, (_, i) => i),
    flat = computeNormals(P, I),
    mesh = makeMesh(P, flat, U, I, new Uint8Array(T).fill(7));
  mesh.nrm = computeNormals(P, I, weldOf(mesh));
  return { mesh };
}

// ---------------------------------------------------------------- OBJ
function parseObj(text) {
  const v = [],
    vt = [],
    vn = [],
    pos = [],
    uv = [],
    nrm = [],
    idx = [],
    seen = new Map();
  let anyN = false,
    anyT = false;
  const vert = tok => {
    let k = seen.get(tok);
    if (k !== undefined) return k;
    const [a, b, c] = tok.split('/');
    const ia = +a < 0 ? v.length / 3 + +a : +a - 1,
      ib = b ? (+b < 0 ? vt.length / 2 + +b : +b - 1) : -1,
      ic = c ? (+c < 0 ? vn.length / 3 + +c : +c - 1) : -1;
    k = pos.length / 3;
    pos.push(v[ia * 3], v[ia * 3 + 1], v[ia * 3 + 2]);
    if (ib >= 0) ((anyT = true), uv.push(vt[ib * 2], vt[ib * 2 + 1]));
    else uv.push(0, 0);
    if (ic >= 0) ((anyN = true), nrm.push(vn[ic * 3], vn[ic * 3 + 1], vn[ic * 3 + 2]));
    else nrm.push(0, 0, 0);
    seen.set(tok, k);
    return k;
  };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line[0] === '#') continue;
    const t = line.split(/\s+/);
    if (t[0] === 'v') v.push(+t[1], +t[2], +t[3]);
    else if (t[0] === 'vt') vt.push(+t[1], +(t[2] ?? 0));
    else if (t[0] === 'vn') vn.push(+t[1], +t[2], +t[3]);
    else if (t[0] === 'f' && t.length >= 4) {
      const f = t.slice(1).map(vert);
      for (let i = 1; i < f.length - 1; i++) idx.push(f[0], f[i], f[i + 1]);
    }
  }
  if (!idx.length) return [];
  const I = new Uint32Array(idx),
    P = new Float32Array(pos);
  return [{ pos: P, idx: I, nrm: anyN ? new Float32Array(nrm) : null, uv: anyT ? new Float32Array(uv) : null }];
}

// ---------------------------------------------------------------- STL (binary or text)
function parseStl(buf) {
  const dv = new DataView(buf),
    n = buf.byteLength >= 84 ? dv.getUint32(80, true) : 0;
  const pos = [],
    nrm = [];
  if (n && 84 + n * 50 === buf.byteLength) {
    for (let i = 0; i < n; i++) {
      const o = 84 + i * 50,
        fn = [dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true)];
      for (let k = 0; k < 3; k++) {
        const q = o + 12 + k * 12;
        pos.push(dv.getFloat32(q, true), dv.getFloat32(q + 4, true), dv.getFloat32(q + 8, true));
        nrm.push(...fn);
      }
    }
  } else {
    const text = new TextDecoder().decode(buf);
    let fn = [0, 0, 0];
    for (const line of text.split('\n')) {
      const t = line.trim().split(/\s+/);
      if (t[0] === 'facet') fn = [+t[2], +t[3], +t[4]];
      else if (t[0] === 'vertex') (pos.push(+t[1], +t[2], +t[3]), nrm.push(...fn));
    }
  }
  if (!pos.length) return [];
  const P = new Float32Array(pos),
    idx = Uint32Array.from({ length: P.length / 3 }, (_, i) => i);
  // facet normals of zero (common in exported STLs) are worked out from the triangles instead
  let N = new Float32Array(nrm);
  if (N.every(x => x === 0)) N = flatNormals(P);
  return [{ pos: P, idx, nrm: N }];
}
function flatNormals(P) {
  const N = new Float32Array(P.length);
  for (let i = 0; i < P.length; i += 9) {
    const u = [P[i + 3] - P[i], P[i + 4] - P[i + 1], P[i + 5] - P[i + 2]],
      v = [P[i + 6] - P[i], P[i + 7] - P[i + 1], P[i + 8] - P[i + 2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]],
      l = Math.hypot(...n) || 1;
    for (let k = 0; k < 3; k++) N.set([n[0] / l, n[1] / l, n[2] / l], i + k * 3);
  }
  return N;
}

// ---------------------------------------------------------------- glTF / GLB
function trs(t = [0, 0, 0], r = [0, 0, 0, 1], s = [1, 1, 1]) {
  const [x, y, z, w] = r;
  return new Float32Array([
    (1 - 2 * (y * y + z * z)) * s[0],
    2 * (x * y + z * w) * s[0],
    2 * (x * z - y * w) * s[0],
    0,
    2 * (x * y - z * w) * s[1],
    (1 - 2 * (x * x + z * z)) * s[1],
    2 * (y * z + x * w) * s[1],
    0,
    2 * (x * z + y * w) * s[2],
    2 * (y * z - x * w) * s[2],
    (1 - 2 * (x * x + y * y)) * s[2],
    0,
    t[0],
    t[1],
    t[2],
    1,
  ]);
}
async function parseGltf(buf) {
  const dv = new DataView(buf);
  let json, bin;
  if (dv.getUint32(0, true) === 0x46546c67) {
    let off = 12;
    while (off + 8 <= buf.byteLength) {
      const len = dv.getUint32(off, true),
        type = dv.getUint32(off + 4, true);
      if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off + 8, len)));
      else if (type === 0x004e4942) bin = buf.slice(off + 8, off + 8 + len);
      off += 8 + len;
    }
  } else json = JSON.parse(new TextDecoder().decode(buf));
  if (!json) throw new Error('Could not read that glTF file.');
  if (json.extensionsRequired?.includes('KHR_draco_mesh_compression') || json.extensionsRequired?.includes('EXT_meshopt_compression'))
    throw new Error('This model is compressed in a way that can’t be read here. Export it again with compression turned off.');
  const buffers = (json.buffers || []).map((b, i) => {
    if (i === 0 && bin) return bin;
    if (b.uri?.startsWith('data:')) return Uint8Array.from(atob(b.uri.split(',')[1]), c => c.charCodeAt(0)).buffer;
    throw new Error('This glTF keeps its data in separate files. Export a single .glb file instead.');
  });
  const SIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 },
    NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  const read = (i, asFloat = true) => {
    const a = json.accessors[i],
      nc = NC[a.type],
      sz = SIZE[a.componentType],
      out = asFloat ? new Float32Array(a.count * nc) : new Uint32Array(a.count * nc);
    if (a.bufferView === undefined) return out;
    const bv = json.bufferViews[a.bufferView],
      v = new DataView(buffers[bv.buffer]),
      base = (bv.byteOffset || 0) + (a.byteOffset || 0),
      stride = bv.byteStride || sz * nc;
    const get = {
      5126: o => v.getFloat32(o, true),
      5125: o => v.getUint32(o, true),
      5123: o => v.getUint16(o, true),
      5121: o => v.getUint8(o),
      5122: o => v.getInt16(o, true),
      5120: o => v.getInt8(o),
    }[a.componentType];
    const norm = asFloat && a.normalized ? { 5121: 255, 5123: 65535, 5120: 127, 5122: 32767 }[a.componentType] || 1 : 1;
    for (let k = 0; k < a.count; k++) for (let c = 0; c < nc; c++) out[k * nc + c] = get(base + k * stride + c * sz) / norm;
    return out;
  };
  const imgCache = new Map();
  const image = async ti => {
    if (imgCache.has(ti)) return imgCache.get(ti);
    let res = null;
    const img = json.images?.[json.textures?.[ti]?.source];
    try {
      let blob = null;
      if (img?.bufferView !== undefined) {
        const bv = json.bufferViews[img.bufferView];
        blob = new Blob([new Uint8Array(buffers[bv.buffer], bv.byteOffset || 0, bv.byteLength)], { type: img.mimeType || 'image/png' });
      } else if (img?.uri?.startsWith('data:')) blob = await (await fetch(img.uri)).blob();
      if (blob) res = await createImageBitmap(blob, { imageOrientation: 'none' });
    } catch {
      res = null;
    }
    imgCache.set(ti, res);
    return res;
  };
  const parts = [];
  const walk = async (ni, parent) => {
    const nd = json.nodes[ni],
      M = mul(parent, nd.matrix ? new Float32Array(nd.matrix) : trs(nd.translation, nd.rotation, nd.scale));
    if (nd.mesh !== undefined)
      for (const pr of json.meshes[nd.mesh].primitives) {
        if ((pr.mode ?? 4) !== 4 || pr.attributes.POSITION === undefined) continue;
        const p = read(pr.attributes.POSITION),
          n = p.length / 3,
          pos = new Float32Array(p.length);
        for (let i = 0; i < n; i++) {
          const x = p[i * 3],
            y = p[i * 3 + 1],
            z = p[i * 3 + 2];
          pos[i * 3] = M[0] * x + M[4] * y + M[8] * z + M[12];
          pos[i * 3 + 1] = M[1] * x + M[5] * y + M[9] * z + M[13];
          pos[i * 3 + 2] = M[2] * x + M[6] * y + M[10] * z + M[14];
        }
        let nrm = null;
        if (pr.attributes.NORMAL !== undefined) {
          const q = read(pr.attributes.NORMAL);
          nrm = new Float32Array(q.length);
          for (let i = 0; i < n; i++) {
            const x = q[i * 3],
              y = q[i * 3 + 1],
              z = q[i * 3 + 2];
            const a = M[0] * x + M[4] * y + M[8] * z,
              b = M[1] * x + M[5] * y + M[9] * z,
              c = M[2] * x + M[6] * y + M[10] * z,
              l = Math.hypot(a, b, c) || 1;
            nrm[i * 3] = a / l;
            nrm[i * 3 + 1] = b / l;
            nrm[i * 3 + 2] = c / l;
          }
        }
        const idx = pr.indices !== undefined ? read(pr.indices, false) : Uint32Array.from({ length: n }, (_, i) => i);
        const uv = pr.attributes.TEXCOORD_0 !== undefined ? read(pr.attributes.TEXCOORD_0) : null;
        // a part with no material at all is plain matte (the glTF default of full metal looks black with no reflections)
        const mat = json.materials?.[pr.material] || { pbrMetallicRoughness: { roughnessFactor: 0.5, metallicFactor: 0 } },
          pbr = mat.pbrMetallicRoughness || {},
          f = pbr.baseColorFactor || [1, 1, 1, 1];
        parts.push({
          pos,
          nrm,
          uv,
          idx,
          col: f.slice(0, 3).map(x => Math.pow(x, 1 / 2.2)),
          rough: pbr.roughnessFactor ?? 1,
          metal: pbr.metallicFactor ?? 1,
          img: pbr.baseColorTexture && uv ? await image(pbr.baseColorTexture.index) : null,
        });
      }
    for (const ch of nd.children || []) await walk(ch, M);
  };
  const scene = json.scenes?.[json.scene ?? 0];
  for (const r of scene ? scene.nodes : json.nodes ? [0] : []) await walk(r, I4());
  return parts;
}
