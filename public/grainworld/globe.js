// The planet: the same elements living on a little globe. The surface is a cube-sphere (six square faces bent
// into a ball) of columns, each column a stack of layers rising from the core. Every non-hidden cell is drawn as
// a small block; a sun circles the planet, so one side is always night.
import * as THREE from './three.module.min.js';
import { World, EL, T, NT, KINDS } from './engine.js';

const { LIQ, GASK, CRITTER } = KINDS;
const ri = (n) => (Math.random() * n) | 0;
const R0 = Math.random;

const FACES = [
  [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
  [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
  [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
  [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
];

export function makeGlobe(N, L, R) {
  const C = 6 * N * N;
  const dir = new Float32Array(C * 3), east = new Float32Array(C * 3), north = new Float32Array(C * 3);
  const Q = Math.PI / 4;
  const toCol = (x, y, z) => {
    const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
    let f;
    if (ax >= ay && ax >= az) f = x > 0 ? 0 : 1;
    else if (ay >= az) f = y > 0 ? 2 : 3;
    else f = z > 0 ? 4 : 5;
    const [n, u, v] = FACES[f];
    const d = x * n[0] + y * n[1] + z * n[2];
    const pu = (x * u[0] + y * u[1] + z * u[2]) / d;
    const pv = (x * v[0] + y * v[1] + z * v[2]) / d;
    const i = Math.min(N - 1, Math.max(0, Math.floor(((Math.atan(pu) / Q + 1) / 2) * N)));
    const j = Math.min(N - 1, Math.max(0, Math.floor(((Math.atan(pv) / Q + 1) / 2) * N)));
    return f * N * N + j * N + i;
  };
  const point = (f, a, b) => {
    const [n, u, v] = FACES[f];
    const x = Math.tan(a * Q), y = Math.tan(b * Q);
    const p = [n[0] + u[0] * x + v[0] * y, n[1] + u[1] * x + v[1] * y, n[2] + u[2] * x + v[2] * y];
    const l = Math.hypot(...p);
    return p.map((q) => q / l);
  };
  const nbr = new Int32Array(C * 4);
  const width = new Float32Array(C);
  for (let f = 0; f < 6; f++)
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const c = f * N * N + j * N + i;
        const a = ((i + 0.5) / N) * 2 - 1, b = ((j + 0.5) / N) * 2 - 1;
        const d = point(f, a, b);
        dir.set(d, c * 3);
        const u = FACES[f][1];
        const dot = u[0] * d[0] + u[1] * d[1] + u[2] * d[2];
        let e = [u[0] - d[0] * dot, u[1] - d[1] * dot, u[2] - d[2] * dot];
        const el = Math.hypot(...e);
        e = e.map((q) => q / el);
        east.set(e, c * 3);
        north.set([d[1] * e[2] - d[2] * e[1], d[2] * e[0] - d[0] * e[2], d[0] * e[1] - d[1] * e[0]], c * 3);
        const steps = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        let wsum = 0;
        steps.forEach(([di, dj], s) => {
          const p = point(f, a + (di * 2) / N, b + (dj * 2) / N);
          nbr[c * 4 + s] = toCol(...p);
          wsum += Math.acos(Math.min(1, p[0] * d[0] + p[1] * d[1] + p[2] * d[2]));
        });
        width[c] = (wsum / 4) * R;
      }
  const cw = (R * Math.PI) / 2 / N;
  const h = cw * 0.85;
  const n = C * L;
  const UP = new Int32Array(n), DN = new Int32Array(n), SD = new Int32Array(n * 4), pos = new Float32Array(n * 3);
  for (let c = 0; c < C; c++)
    for (let k = 0; k < L; k++) {
      const i = c * L + k;
      UP[i] = k < L - 1 ? i + 1 : -1;
      DN[i] = k > 0 ? i - 1 : -1;
      for (let s = 0; s < 4; s++) SD[i * 4 + s] = nbr[c * 4 + s] * L + k;
      const r = R + (k + 0.5) * h;
      pos[i * 3] = dir[c * 3] * r;
      pos[i * 3 + 1] = dir[c * 3 + 1] * r;
      pos[i * 3 + 2] = dir[c * 3 + 2] * r;
    }
  const perm = Int32Array.from({ length: C }, (_, i) => i);
  for (let i = C - 1; i > 0; i--) {
    const j = ri(i + 1);
    [perm[i], perm[j]] = [perm[j], perm[i]];
  }
  const oa = new Int32Array(n), ob = new Int32Array(n);
  let q = 0;
  for (let k = 0; k < L; k++)
    for (let p = 0; p < C; p++) {
      oa[q] = perm[p] * L + k;
      ob[q] = perm[C - 1 - p] * L + k;
      q++;
    }
  const w = new World({ n, S: 4, UP, DN, SD, orders: [oa, ob], pos, kind: 'globe' });
  Object.assign(w, { N, L, R, C, h, cw, dir, east, north, nbr, width, toCol });
  w.sunDir = [1, 0.2, 0];
  w.light = (i) => {
    const c = (i / L) | 0;
    const s = w.sunDir;
    const d = dir[c * 3] * s[0] + dir[c * 3 + 1] * s[1] + dir[c * 3 + 2] * s[2];
    return Math.max(0, Math.min(1, d * 2 + 0.3));
  };
  w.spawnTop = () => ri(C) * L + L - 2;
  w.rainRate = Math.max(2, Math.round(C / 500));
  return w;
}

// 3D value noise for terrain
function hash(x, y, z) {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}
function noise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  let out = 0;
  for (let dz = 0; dz < 2; dz++)
    for (let dy = 0; dy < 2; dy++)
      for (let dx = 0; dx < 2; dx++)
        out += hash(xi + dx, yi + dy, zi + dz) * (dx ? u : 1 - u) * (dy ? v : 1 - v) * (dz ? w : 1 - w);
  return out;
}
function fbm(x, y, z, seed) {
  let a = 0.5, f = 1, s = 0;
  for (let o = 0; o < 5; o++) {
    s += a * noise(x * f + seed, y * f + seed * 1.7, z * f - seed);
    a *= 0.5;
    f *= 2.03;
  }
  return s / 0.97;
}

export const PLANETS = [
  ['earth', 'Green world'],
  ['ocean', 'Ocean world'],
  ['desert', 'Desert world'],
  ['ice', 'Ice world'],
  ['lava', 'Lava world'],
  ['bare', 'Bare rock'],
];

export function terraform(w, kind) {
  const { C, L, dir } = w;
  w.clear();
  const seed = R0() * 100;
  const sea = Math.round(L * 0.38);
  w.weather = kind === 'ice' ? 'snow' : 'clear';
  const put = (c, k, type) => {
    if (k >= 0 && k < L) w.place(c * L + k, type);
  };
  for (let c = 0; c < C; c++) {
    const x = dir[c * 3], y = dir[c * 3 + 1], z = dir[c * 3 + 2];
    const e = fbm(x * 1.6, y * 1.6, z * 1.6, seed); // ~0.2..0.8
    const lift = { earth: 0, ocean: -0.12, desert: 0.08, ice: 0, lava: 0.02, bare: 0 }[kind];
    let top = Math.round(2 + (e + lift - 0.2) * L * 1.15);
    if (kind === 'bare') top = 3 + Math.round(e * 3);
    top = Math.max(1, Math.min(L - 5, top));
    const polar = Math.abs(y) > 0.82;
    for (let k = 0; k <= top; k++) {
      const depth = top - k;
      let m = T.STONE;
      if (kind === 'earth' || kind === 'ocean') {
        if (top <= sea + 1) m = depth < 2 ? T.SAND : T.STONE;
        else if (top > L * 0.72 || polar) m = depth < 2 ? T.SNOW : T.STONE;
        else m = depth < 3 ? T.DIRT : T.STONE;
      } else if (kind === 'desert') m = depth < 4 ? T.SAND : T.STONE;
      else if (kind === 'ice') m = depth < 3 ? T.SNOW : depth < 5 ? T.DIRT : T.STONE;
      else if (kind === 'lava') m = depth < 1 && R0() < 0.3 ? T.ASH : T.STONE;
      put(c, k, m);
    }
    const land = top > sea;
    if (kind === 'earth' || kind === 'ocean') {
      if (!land) {
        for (let k = top + 1; k <= sea; k++) put(c, k, T.SALTWATER);
        if (R0() < 0.1) put(c, top + 1, T.KELP);
        if (R0() < 0.03) put(c, sea - 1, T.FISH);
        if (polar) put(c, sea, T.ICE);
      } else if (!polar && top <= L * 0.72) {
        if (top > sea + 1) {
          put(c, top + 1, T.GRASS);
          const r = R0();
          if (r < 0.025) put(c, top + 2, T.SAPLING);
          else if (r < 0.07) put(c, top + 2, T.SEED);
          else if (r < 0.075) put(c, top + 2, T.ANT);
          else if (r < 0.078) put(c, top + 6, T.BEE);
          else if (r < 0.082) put(c, top + 4, T.FIREFLY);
          if (R0() < 0.02) put(c, top - 1, T.WORM);
        }
      }
    } else if (kind === 'desert') {
      if (top < sea - 3) {
        for (let k = top + 1; k <= sea - 3; k++) put(c, k, T.WATER);
      } else if (R0() < 0.004) put(c, top + 1, T.ANT);
      if (top >= sea - 3 && top < sea && R0() < 0.3) put(c, top + 1, R0() < 0.5 ? T.GRASS : T.SAPLING);
    } else if (kind === 'ice') {
      if (!land) {
        for (let k = top + 1; k <= sea; k++) put(c, k, k >= sea - 1 ? T.ICE : T.WATER);
        if (R0() < 0.02) put(c, sea - 3, T.FISH);
      }
    } else if (kind === 'lava') {
      if (!land) for (let k = top + 1; k <= sea; k++) put(c, k, T.LAVA);
      else if (R0() < 0.01) put(c, top + 2, T.SMOKE);
    }
    // clouds
    const cl = fbm(x * 2.5, y * 2.5, z * 2.5, seed + 40);
    if (kind !== 'bare' && kind !== 'lava' && cl > 0.66) put(c, L - 2 - (cl > 0.7 ? 1 : 0), T.CLOUD);
  }
}

// Rendering -------------------------------------------------------------------------------------------------------
// which mesh each element is drawn in: 0 solid, 1 liquid (see-through), 2 soft (gases, clouds), 3 glowing
const GROUP = new Uint8Array(NT);
const OPAQ = new Uint8Array(NT);
const SX = new Float32Array(NT).fill(1), SY = new Float32Array(NT).fill(1);
EL.forEach((e) => {
  GROUP[e.id] = e.kind === 'liquid' ? 1 : e.kind === 'gas' || e.kind === 'cloud' ? 2 : 0;
  if (e.glow >= 0.6 && e.kind !== 'critter') GROUP[e.id] = 3;
  OPAQ[e.id] = GROUP[e.id] === 0 && e.kind !== 'critter' && e.id !== T.GLASS && e.id !== T.STEM ? 1 : 0;
  if (e.kind === 'critter') SX[e.id] = SY[e.id] = 0.5;
});
OPAQ[T.EMPTY] = 0;
GROUP[T.GLASS] = 1;
GROUP[T.FIREFLY] = 3;
GROUP[T.ACID] = 1;
GROUP[T.LAVA] = 3;
SX[T.STEM] = 0.35;
SX[T.FIREFLY] = SY[T.FIREFLY] = 0.35;
SY[T.GRASS] = 0.45;
SX[T.VINE] = 0.6;
SX[T.KELP] = 0.5;
SX[T.LIGHTNING] = SX[T.BOLT] = 0.4;
SX[T.FIRE] = SY[T.FIRE] = 0.8;

const COL = new Float32Array(NT * 8 * 3);
{
  const c = new THREE.Color();
  EL.forEach((e) => {
    for (let k = 0; k < 8; k++) {
      c.set(e.cols[k % e.cols.length]);
      const j = 1 + (((k * 37) % 7) - 3) * 0.03;
      COL.set([c.r * j, c.g * j, c.b * j], (e.id * 8 + k) * 3);
    }
  });
}

export class Globe {
  constructor(canvas, opts) {
    this.canvas = canvas;
    this.opts = opts; // { getTool(), onPaintStart(), brush() }
    const renderer = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true }));
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#05061a');
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 2000);
    this.yaw = 0.6;
    this.pitch = 0.35;
    this.dist = 0;
    this.time = 0.12;
    this.mode = 'paint';
    this.autoSpin = true;
    this.lastTouch = 0;
    this.sun = new THREE.DirectionalLight('#fff1d6', 3.4);
    this.scene.add(this.sun);
    this.scene.add(new THREE.HemisphereLight('#9fc0ff', '#2a1c30', 0.9));
    this.scene.add(new THREE.AmbientLight('#3a4080', 0.5));
    this.addStars();
    this.ray = new THREE.Raycaster();
    this.pointers = new Map();
    this.bindPointer();
  }

  build(N, L) {
    const R = 10;
    this.world = makeGlobe(N, L, R);
    const w = this.world;
    // meshes
    for (const m of this.meshes || []) {
      this.scene.remove(m);
      m.dispose();
    }
    if (this.core) this.scene.remove(this.core, this.atmo);
    const box = new THREE.BoxGeometry(1, 1, 1);
    const cap = w.n;
    const mk = (mat, max) => {
      const m = new THREE.InstancedMesh(box, mat, max);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
      m.instanceColor.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.count = 0;
      this.scene.add(m);
      return m;
    };
    this.meshes = [
      mk(new THREE.MeshLambertMaterial(), Math.min(cap, 160000)),
      mk(new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.72, depthWrite: false }), 60000),
      mk(new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.55, depthWrite: false }), 40000),
      mk(new THREE.MeshBasicMaterial({ toneMapped: false }), 40000),
    ];
    this.meshes[1].renderOrder = 1;
    this.meshes[2].renderOrder = 2;
    // glowing magma core, seen if you dig all the way down
    this.core = new THREE.Mesh(
      new THREE.SphereGeometry(R * 0.995, 48, 32),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#3a1508') }),
    );
    // atmosphere rim
    const top = R + L * w.h;
    this.atmo = new THREE.Mesh(
      new THREE.SphereGeometry(top * 1.12, 64, 48),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        uniforms: { uSun: { value: new THREE.Vector3(1, 0, 0) } },
        vertexShader: `varying vec3 vN; varying vec3 vW; void main(){ vN = normalize(normalMatrix*normal); vW = normalize((modelMatrix*vec4(position,1.)).xyz); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
        fragmentShader: `uniform vec3 uSun; varying vec3 vN; varying vec3 vW; void main(){ float rim = pow(clamp(1.0 + dot(vN, vec3(0,0,1)) * 1.0, 0., 1.), 3.0); float lit = 0.25 + 0.75*clamp(dot(vW, uSun)*1.2+0.3, 0., 1.); gl_FragColor = vec4(vec3(0.35,0.6,1.0)*rim*lit*1.4, rim); }`,
      }),
    );
    this.scene.add(this.core, this.atmo);
    if (!this.dist) this.dist = top * 3.1;
    this.minDist = top * 1.35;
    this.maxDist = top * 6;
    this.dirty = true;
  }

  addStars() {
    const n = 1500;
    const p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(400 + Math.random() * 300);
      p.set([v.x, v.y, v.z], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: '#cfd8ff', size: 1.6, sizeAttenuation: false })));
  }

  resize() {
    const c = this.canvas;
    const w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  sunLevel() {
    return 1; // the planet always has a day side
  }

  // Rebuild the block lists from the cells.
  rebuild() {
    const w = this.world;
    const { t, m, v, L, C, h, R, dir, east, north, width } = w;
    const meshes = this.meshes;
    const mats = meshes.map((x) => x.instanceMatrix.array);
    const cols = meshes.map((x) => x.instanceColor.array);
    const caps = meshes.map((x) => x.instanceMatrix.count);
    const cnt = [0, 0, 0, 0];
    const tick = w.tick;
    const SD = w.SD;
    for (let c = 0; c < C; c++) {
      const dx = dir[c * 3], dy = dir[c * 3 + 1], dz = dir[c * 3 + 2];
      const ex = east[c * 3], ey = east[c * 3 + 1], ez = east[c * 3 + 2];
      const nx = north[c * 3], ny = north[c * 3 + 1], nz = north[c * 3 + 2];
      const base = c * L;
      const wc = width[c] * 1.1;
      for (let k = 0; k < L; k++) {
        const i = base + k;
        const a = t[i];
        if (a === 0) continue;
        const g = GROUP[a];
        // hidden if covered on top and all sides
        if (g === 0 || g === 1) {
          const u = k < L - 1 ? t[i + 1] : 0;
          let open = g === 0 ? !OPAQ[u] : !OPAQ[u] && !LIQ[u];
          if (!open)
            for (let s = 0; s < 4; s++) {
              const nb = t[SD[i * 4 + s]];
              if (g === 0 ? !OPAQ[nb] : !OPAQ[nb] && !LIQ[nb]) {
                open = true;
                break;
              }
            }
          if (!open) continue;
        }
        const o = cnt[g];
        if (o >= caps[g]) continue;
        cnt[g]++;
        const sx = SX[a], sy = SY[a];
        const rr = R + (k + (sy < 1 && !CRITTER[a] ? sy / 2 : 0.5)) * h;
        const ww = wc * sx * (rr / R);
        const hh = h * sy * (g === 1 && k < L - 1 && t[i + 1] === 0 ? 0.85 : 1.002);
        const rc = g === 1 && hh < h ? rr - h * 0.075 : rr;
        const M = mats[g];
        const q = o * 16;
        M[q] = ex * ww; M[q + 1] = ey * ww; M[q + 2] = ez * ww; M[q + 3] = 0;
        M[q + 4] = dx * hh; M[q + 5] = dy * hh; M[q + 6] = dz * hh; M[q + 7] = 0;
        M[q + 8] = nx * ww; M[q + 9] = ny * ww; M[q + 10] = nz * ww; M[q + 11] = 0;
        M[q + 12] = dx * rc; M[q + 13] = dy * rc; M[q + 14] = dz * rc; M[q + 15] = 1;
        // colour
        let ci;
        const vv = v[i];
        switch (a) {
          case T.FIRE:
            ci = a * 8 + (m[i] > 22 ? 0 : m[i] > 12 ? 1 : m[i] > 5 ? 2 : 3);
            break;
          case T.LAVA:
            ci = a * 8 + ((vv + (tick >> 2)) & 7);
            break;
          case T.EMBER:
            ci = a * 8 + ri(3);
            break;
          case T.FLOWER:
            ci = a * 8 + (vv % 6);
            break;
          case T.FIREFLY:
            ci = a * 8 + ((tick + vv) % 30 < 12 ? 0 : 1);
            break;
          default:
            ci = a * 8 + (vv & 7);
        }
        const C3 = cols[g];
        let b = 0.82 + 0.18 * (k / L);
        if (a === T.FIREFLY && (tick + vv) % 30 >= 12) b = 0.15;
        if (a === T.METAL && m[i] > 0) b = 2.2;
        C3[o * 3] = COL[ci * 3] * b;
        C3[o * 3 + 1] = COL[ci * 3 + 1] * b;
        C3[o * 3 + 2] = COL[ci * 3 + 2] * b;
      }
    }
    meshes.forEach((x, k) => {
      x.count = cnt[k];
      x.instanceMatrix.needsUpdate = true;
      x.instanceColor.needsUpdate = true;
    });
  }

  render(dt) {
    const w = this.world;
    // sun goes round the planet
    const a = this.time * Math.PI * 2;
    const s = [Math.cos(a), 0.3, Math.sin(a)];
    const l = Math.hypot(...s);
    w.sunDir = s.map((x) => x / l);
    this.sun.position.set(w.sunDir[0] * 100, w.sunDir[1] * 100, w.sunDir[2] * 100);
    this.atmo.material.uniforms.uSun.value.set(...w.sunDir);
    if (this.autoSpin && performance.now() - this.lastTouch > 3500) this.yaw += dt * 0.06;
    const cp = Math.cos(this.pitch);
    this.camera.position.set(Math.sin(this.yaw) * cp * this.dist, Math.sin(this.pitch) * this.dist, Math.cos(this.yaw) * cp * this.dist);
    this.camera.lookAt(0, 0, 0);
    if (this.dirty) {
      this.rebuild();
      this.dirty = false;
    }
    this.renderer.render(this.scene, this.camera);
  }

  // Find the cell under a screen point by marching the camera ray through the layers.
  pick(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(ndc, this.camera);
    const { origin: o, direction: d } = this.ray.ray;
    const w = this.world;
    const top = w.R + w.L * w.h;
    const b = o.dot(d);
    const cc = o.lengthSq() - top * top;
    const disc = b * b - cc;
    if (disc < 0) return null;
    let s = -b - Math.sqrt(disc);
    const end = -b + Math.sqrt(disc);
    const p = new THREE.Vector3();
    let last = null;
    for (; s < end; s += w.h * 0.25) {
      p.copy(d).multiplyScalar(s).add(o);
      const r = p.length();
      const col = w.toCol(p.x, p.y, p.z);
      if (r < w.R) return { col, k: 0, last };
      const k = Math.floor((r - w.R) / w.h);
      if (k >= w.L) continue;
      const a = w.t[col * w.L + k];
      if (a !== 0 && !GASK[a] && !CRITTER[a]) return { col, k, last };
      last = { col, k };
    }
    return null;
  }

  brushCols(col, r) {
    const w = this.world;
    const seen = new Map([[col, 0]]);
    const q = [col];
    for (let h = 0; h < q.length; h++) {
      const c = q[h];
      const d = seen.get(c);
      if (d >= r) continue;
      for (let s = 0; s < 4; s++) {
        const n = w.nbr[c * 4 + s];
        if (!seen.has(n)) {
          seen.set(n, d + 1);
          q.push(n);
        }
      }
    }
    return q;
  }

  paintAt(hit, type, r, tool) {
    const w = this.world;
    const { L, t } = w;
    const topOf = (c) => {
      for (let k = L - 1; k >= 0; k--) {
        const a = t[c * L + k];
        if (a !== 0 && !GASK[a]) return k;
      }
      return -1;
    };
    if (type === T.LIGHTNING && !tool) {
      w.place(hit.col * L + L - 1, T.LIGHTNING);
      this.dirty = true;
      return;
    }
    const kind = tool || EL[type].kind;
    for (const c of this.brushCols(hit.col, r)) {
      const k0 = topOf(c);
      if (tool === 'erase') {
        // take off the top layer (never the bottom one) plus any gas above it
        for (let k = L - 1; k > Math.max(0, k0 - 1); k--) if (t[c * L + k]) w.set(c * L + k, 0);
        continue;
      }
      if (tool === 'heat' || tool === 'cool') {
        for (let k = Math.max(0, k0 - 1); k <= Math.min(L - 1, k0 + 1); k++) {
          const i = c * L + k;
          if (!t[i]) continue;
          if (tool === 'heat') w.heat(i, 2);
          else w.chill(i, 1);
        }
        continue;
      }
      if (kind === 'critter' && R0() > 0.12) continue;
      if ((type === T.SEED || type === T.SAPLING) && R0() > 0.4) continue;
      if (type === T.FISH || type === T.KELP) {
        // into the water of this column: fish near the top, kelp on the bottom
        let lo = -1, hi = -1;
        for (let k = 0; k < L; k++) {
          const a = t[c * L + k];
          if (a === T.WATER || a === T.SALTWATER) {
            if (lo < 0) lo = k;
            hi = k;
          }
        }
        if (lo >= 0) {
          w.place(c * L + (type === T.FISH ? Math.max(lo, hi - 1) : lo), type);
          continue;
        }
      }
      let k = k0 + 1;
      if (kind === 'cloud') k = L - 2 - ri(2);
      else if (kind === 'gas' && type !== T.FIRE) k = Math.min(L - 1, k0 + 2);
      else if (type === T.BEE || type === T.FIREFLY) k = Math.min(L - 2, k0 + 3 + ri(3));
      if (k >= 0 && k < L && t[c * L + k] === 0) w.place(c * L + k, type);
    }
    this.dirty = true;
  }

  bindPointer() {
    const el = this.canvas;
    let pinch = null;
    let lastPaint = 0;
    const spin = (dx, dy) => {
      const k = 2.4 / el.clientHeight;
      this.yaw -= dx * k * (this.dist / 40);
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch + dy * k * (this.dist / 40)));
    };
    const paint = (e) => {
      const now = performance.now();
      if (now - lastPaint < 60) return;
      lastPaint = now;
      const hit = this.pick(e.clientX, e.clientY);
      if (!hit) return;
      const { type, tool, size } = this.opts.getTool();
      this.paintAt(hit, type, size, tool);
    };
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      this.lastTouch = performance.now();
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, btn: e.button });
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, dist: this.dist };
      } else if (this.mode === 'paint' && e.button === 0) {
        this.opts.onPaintStart();
        lastPaint = 0;
        paint(e);
      }
    });
    el.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      this.lastTouch = performance.now();
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (this.pointers.size >= 2 && pinch) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        this.dist = Math.max(this.minDist, Math.min(this.maxDist, (pinch.dist * pinch.d) / Math.max(10, d)));
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        spin(mx - pinch.mx, my - pinch.my);
        pinch.mx = mx;
        pinch.my = my;
      } else if (this.mode === 'spin' || p.btn === 2 || p.btn === 1) spin(dx, dy);
      else paint(e);
    });
    const up = (e) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) pinch = null;
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.lastTouch = performance.now();
        this.dist = Math.max(this.minDist, Math.min(this.maxDist, this.dist * Math.exp(e.deltaY * 0.001)));
      },
      { passive: false },
    );
    // held finger keeps painting even without moving
    this.holdPaint = () => {
      if (this.mode !== 'paint') return;
      for (const p of this.pointers.values()) {
        if (this.pointers.size === 1 && p.btn === 0) paint({ clientX: p.x, clientY: p.y });
      }
    };
  }
}
