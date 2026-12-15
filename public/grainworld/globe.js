// The planet: the same elements living on a little globe. The surface is a cube-sphere (six square faces bent
// into a ball) of columns, each column a stack of L layers rising from the core. Cell i = column * L + layer.
//
// To hold millions of cells it keeps no neighbour tables per cell (neighbours are worked out from the index), only
// simulates columns where something changed recently (quiet columns get a look one tick in eight), and draws the
// planet in chunks, redrawing only chunks whose cells changed.
import * as THREE from './three.module.min.js';
import { World, EL, T, NT, KINDS, ERAS, INERT } from './engine.js';

const { LIQ, GASK, CRITTER } = KINDS;
// liquids that settle; deep settled water in a quiet column has nothing to do
const SETL = Uint8Array.from(LIQ, (l, id) => (l && id !== T.LAVA && id !== T.ACID ? 1 : 0));
// loose ground that only moves when something next to it changes
const HEAP = new Uint8Array(SETL.length);
for (const k of ['SAND', 'DIRT', 'CLAY', 'GRAVEL', 'SNOW']) HEAP[T[k]] = 1;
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
const Q = Math.PI / 4;

export class GlobeWorld extends World {
  constructor(N, L = 32, R = 10) {
    const C = 6 * N * N;
    super(C * L, 4);
    const SH = Math.log2(L);
    Object.assign(this, { N, L, R, C, SH, LM: L - 1 });
    const dir = new Float32Array(C * 3), east = new Float32Array(C * 3), north = new Float32Array(C * 3);
    const nbr = new Int32Array(C * 4);
    const width = new Float32Array(C);
    const point = (f, a, b) => {
      const [n, u, v] = FACES[f];
      const x = Math.tan(a * Q), y = Math.tan(b * Q);
      const p = [n[0] + u[0] * x + v[0] * y, n[1] + u[1] * x + v[1] * y, n[2] + u[2] * x + v[2] * y];
      const l = Math.hypot(...p);
      return p.map((q) => q / l);
    };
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
          let wsum = 0;
          [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([di, dj], s) => {
            const p = point(f, a + (di * 2) / N, b + (dj * 2) / N);
            nbr[c * 4 + s] = this.toCol(p[0], p[1], p[2]);
            wsum += Math.acos(Math.min(1, p[0] * d[0] + p[1] * d[1] + p[2] * d[2]));
          });
          width[c] = (wsum / 4) * R;
        }
    // directions of the grid corners between columns, for drawing faces
    const N1 = N + 1;
    const corner = new Float32Array(6 * N1 * N1 * 3);
    for (let f = 0; f < 6; f++)
      for (let j = 0; j <= N; j++)
        for (let i = 0; i <= N; i++) corner.set(point(f, (i / N) * 2 - 1, (j / N) * 2 - 1), ((f * N1 + j) * N1 + i) * 3);
    this.corner = corner;
    const cw = (R * Math.PI) / 2 / N;
    Object.assign(this, { dir, east, north, nbr, width, cw, h: cw * 0.9 });
    this.top = new Uint8Array(C);
    this.chg = new Uint8Array(C).fill(1);
    this.awake = new Uint8Array(C);
    this.rdirty = new Uint8Array(C).fill(1);
    this.perm = Int32Array.from({ length: C }, (_, i) => i);
    for (let i = C - 1; i > 0; i--) {
      const j = ri(i + 1);
      const x = this.perm[i];
      this.perm[i] = this.perm[j];
      this.perm[j] = x;
    }
    this.scale = 0.45;
    this.rainRate = Math.max(2, Math.round(C / 800));
    this.sunDir = [1, 0.3, 0];
  }

  toCol(x, y, z) {
    const N = this.N;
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
  }

  up(i) { return (i & this.LM) === this.LM ? -1 : i + 1; }
  dn(i) { return (i & this.LM) === 0 ? -1 : i - 1; }
  sd(i, s) { return (this.nbr[((i >> this.SH) << 2) + s] << this.SH) | (i & this.LM); }

  touch(i) {
    const c = i >> this.SH;
    this.chg[c] = 1;
    this.rdirty[c] = 1;
    const k = i & this.LM;
    if (k > this.top[c] && this.t[i]) this.top[c] = k;
  }

  touchAll() {
    this.chg.fill(1);
    this.rdirty.fill(1);
    this.top.fill(this.LM);
  }

  dist2(a, b) {
    const { dir, R, h, SH, LM } = this;
    const ca = (a >> SH) * 3, cb = (b >> SH) * 3;
    const ra = R + (a & LM) * h, rb = R + (b & LM) * h;
    const dx = dir[ca] * ra - dir[cb] * rb, dy = dir[ca + 1] * ra - dir[cb + 1] * rb, dz = dir[ca + 2] * ra - dir[cb + 2] * rb;
    return (dx * dx + dy * dy + dz * dz) / (h * h);
  }

  light(i) {
    const c = (i >> this.SH) * 3;
    const s = this.sunDir, d = this.dir;
    const x = d[c] * s[0] + d[c + 1] * s[1] + d[c + 2] * s[2];
    return x < -0.15 ? 0 : x > 0.35 ? 1 : (x + 0.15) * 2;
  }

  spawnTop() {
    return (ri(this.C) << this.SH) | (this.L - 2);
  }

  step() {
    this.beginTick();
    const { C, chg, awake, nbr, perm, t, m, c: cc, top, SH, LM } = this;
    for (let c = 0; c < C; c++) {
      const q = c << 2;
      awake[c] = chg[c] | chg[nbr[q]] | chg[nbr[q + 1]] | chg[nbr[q + 2]] | chg[nbr[q + 3]];
    }
    chg.fill(0);
    const tb = this.tb;
    const fwd = this.tick & 1;
    const lazy = this.tick & 15;
    for (let p = 0; p < C; p++) {
      const c = perm[fwd ? p : C - 1 - p];
      const lz = !awake[c];
      if (lz && ((c + lazy) & 15) !== 0) continue;
      const base = c << SH;
      const hi = Math.min(LM, top[c] + 1);
      let nt = 0;
      for (let k = 0; k <= hi; k++) {
        const i = base + k;
        const a = t[i];
        if (a === 0) continue;
        nt = k;
        if (INERT[a] || cc[i] === tb) continue;
        // In a quiet column nothing around loose ground has changed, so it cannot slide or fall.
        if (lz && HEAP[a]) continue;
        if (k > 0 && k < LM && SETL[a] && m[i] >= 10 && LIQ[t[i + 1]] && (lz || t[i - 1] === a)) continue; // inside still water
        this.update(i, a);
      }
      if (top[c] > nt + 1) top[c] = nt + 1;
    }
    if (this.tick % 30 === 1) this.census();
    this.endTick();
  }

  census() {
    const { C, t, top, SH, counts, flowers } = this;
    counts.fill(0);
    let nf = 0;
    const FL = T.FLOWER;
    for (let c = 0; c < C; c++) {
      const base = c << SH;
      for (let k = 0, hi = top[c]; k <= hi; k++) {
        const a = t[base + k];
        counts[a]++;
        if (a === FL && nf < 4096) flowers[nf++] = base + k;
      }
    }
    this.nFlowers = nf;
  }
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
function fbm(x, y, z, seed, oct = 5) {
  let a = 0.5, f = 1, s = 0;
  for (let o = 0; o < oct; o++) {
    s += a * noise(x * f + seed, y * f + seed * 1.7, z * f - seed);
    a *= 0.5;
    f *= 2.03;
  }
  return s / 0.97;
}

export const PLANETS = [
  ['people', 'Green world with people'],
  ['earth', 'Green world'],
  ['ocean', 'Ocean world'],
  ['desert', 'Desert world'],
  ['ice', 'Ice world'],
  ['lava', 'Lava world'],
  ['bare', 'Bare rock'],
];

export function terraform(w, kind) {
  const { C, L, dir, SH } = w;
  w.clear();
  const tribe = kind === 'people';
  if (tribe) kind = 'earth';
  const seed = R0() * 100;
  const sea = Math.round(L * 0.4);
  w.weather = kind === 'ice' ? 'snow' : 'clear';
  const put = (c, k, type) => {
    if (k >= 0 && k < L) w.place((c << SH) | k, type);
  };
  const lift = { earth: 0, ocean: -0.12, desert: 0.08, ice: 0, lava: 0.02, bare: 0 }[kind];
  const camps = [];
  // heights first: continents, ridged mountain ranges and fine bumps
  const H = new Int8Array(C);
  for (let c = 0; c < C; c++) {
    const x = dir[c * 3], y = dir[c * 3 + 1], z = dir[c * 3 + 2];
    // warp the coordinates a little so coasts wiggle
    const wx = x + 0.25 * (noise(x * 3 + seed, y * 3, z * 3) - 0.5), wy = y + 0.25 * (noise(x * 3, y * 3 + seed, z * 3) - 0.5);
    const e = fbm(wx * 1.6, wy * 1.6, z * 1.6, seed, 7);
    const ridge = 1 - Math.abs(fbm(x * 3.2, y * 3.2, z * 3.2, seed + 17, 5) * 2 - 1);
    const mount = Math.max(0, e - 0.5) * 2.2 * ridge * ridge;
    const fine = (noise(x * 40 + seed, y * 40, z * 40) - 0.5) * 1.2;
    let top = Math.round(4 + (e + lift - 0.2) * L * 0.85 + mount * L * 0.55 + fine);
    if (kind === 'bare') top = 4 + Math.round(e * 4);
    H[c] = Math.max(2, Math.min(L - 5, top));
  }
  for (let c = 0; c < C; c++) {
    const x = dir[c * 3], y = dir[c * 3 + 1], z = dir[c * 3 + 2];
    const top = H[c];
    let steep = 0;
    for (let s = 0; s < 4; s++) steep = Math.max(steep, Math.abs(top - H[w.nbr[c * 4 + s]]));
    const polar = Math.abs(y) > 0.84;
    const shore = top >= sea - 1 && top <= sea + 1;
    // climate: warm at the equator, cold at the poles and up high; moisture from noise
    const temp = 1 - Math.abs(y) * 1.0 - Math.max(0, top - sea - 4) / L * 1.1 + (noise(x * 5 + seed, y * 5, z * 5) - 0.5) * 0.25;
    const wet = fbm(x * 2.4, y * 2.4, z * 2.4, seed + 61, 4);
    const biome = top <= sea + 1 ? 'shore' : temp < 0.1 || polar ? 'snow' : steep >= 3 ? 'rock' : wet < 0.4 && temp > 0.45 ? 'desert' : wet > 0.56 ? 'forest' : 'meadow';
    const pebble = noise(x * 60 + seed, y * 60, z * 60);
    for (let k = 0; k <= top; k++) {
      const depth = top - k;
      let m = T.STONE;
      if (depth > 2 && kind !== 'bare') {
        const px = x * (1 + k * 0.05) * 7, py = y * (1 + k * 0.05) * 7, pz = z * (1 + k * 0.05) * 7;
        if (noise(px + seed, py, pz) > 0.78) m = T.ORE;
        else if (k < top - 3 && noise(px - seed, py + 9, pz) > 0.8) m = T.COAL;
      }
      if (m === T.STONE) {
        if (kind === 'earth' || kind === 'ocean') {
          if (biome === 'shore') m = depth < 2 ? (shore && pebble > 0.7 ? T.GRAVEL : shore && R0() < 0.25 ? T.CLAY : T.SAND) : T.STONE;
          else if (biome === 'snow') m = depth < 2 ? T.SNOW : T.STONE;
          else if (biome === 'rock') m = depth < 1 && pebble > 0.55 ? T.GRAVEL : T.STONE;
          else if (biome === 'desert') m = depth < 4 ? T.SAND : T.STONE;
          else m = depth < 3 ? (depth === 0 && biome === 'meadow' && pebble > 0.85 ? T.GRAVEL : T.DIRT) : T.STONE;
        } else if (kind === 'desert') m = depth < 4 ? T.SAND : steep >= 3 && depth < 1 ? T.GRAVEL : T.STONE;
        else if (kind === 'ice') m = depth < 3 ? T.SNOW : depth < 5 ? T.DIRT : T.STONE;
        else if (kind === 'lava') m = depth < 1 && R0() < 0.3 ? T.ASH : T.STONE;
      }
      put(c, k, m);
    }
    const land = top > sea;
    const r = R0();
    if (kind === 'earth' || kind === 'ocean') {
      if (!land) {
        for (let k = top + 1; k <= sea; k++) put(c, k, T.SALTWATER);
        if (polar) put(c, sea, T.ICE);
        else if (r < 0.07) put(c, top + 1, T.KELP);
        else if (r < 0.11 && sea - top < 5) put(c, top + 1, T.CORAL);
        else if (r < 0.13) put(c, sea - 1, T.FISH);
      } else if (biome === 'forest' || biome === 'meadow') {
        put(c, top + 1, T.GRASS);
        const forest = biome === 'forest';
        const gr = top + 2;
        if (forest) {
          if (r < 0.07) put(c, gr, T.SAPLING);
          else if (r < 0.09) put(c, gr, T.MUSHROOM);
          else if (r < 0.11) put(c, gr, T.BUSH);
          else if (r < 0.112) put(c, gr, T.DEER);
          else if (r < 0.113) put(c, gr, T.WOLF);
          else if (r < 0.118) put(c, gr + 4, T.FIREFLY);
          else if (r < 0.12) put(c, gr + 6, T.BIRD);
        } else {
          if (r < 0.006) put(c, gr, T.SAPLING);
          else if (r < 0.05) put(c, gr, T.FLOWER);
          else if (r < 0.07) put(c, gr, T.SEED);
          else if (r < 0.08) put(c, gr, T.BUSH);
          else if (r < 0.084) put(c, gr, T.RABBIT);
          else if (r < 0.086) put(c, gr, T.DEER);
          else if (r < 0.0865) put(c, gr, T.WOLF);
          else if (r < 0.09) put(c, gr, T.ANT);
          else if (r < 0.093) put(c, gr + 3, T.BEE);
          else if (r < 0.095) put(c, gr + 6, T.BIRD);
        }
        if (R0() < 0.02) put(c, top - 1, T.WORM);
        if (tribe && top >= sea + 2 && top <= sea + 3 && !forest) camps.push(c);
      } else if (biome === 'desert') {
        if (r < 0.012) put(c, top + 1, T.CACTUS);
        else if (r < 0.016) put(c, top + 1, T.ANT);
      } else if (biome === 'snow') {
        if (r < 0.002) put(c, top + 1, T.WOLF);
      } else if (biome === 'rock') {
        if (r < 0.01) put(c, top + 1, T.BUSH);
      } else if (biome === 'shore' && land) {
        if (r < 0.03) put(c, top + 1, T.FROG);
        else if (r < 0.05) put(c, top + 1, T.GRASS);
      }
    } else if (kind === 'desert') {
      if (top < sea - 3) for (let k = top + 1; k <= sea - 3; k++) put(c, k, T.WATER);
      else if (top < sea) {
        if (r < 0.3) put(c, top + 1, r < 0.15 ? T.GRASS : T.SAPLING);
      } else if (r < 0.015) put(c, top + 1, T.CACTUS);
      else if (r < 0.018) put(c, top + 1, T.ANT);
    } else if (kind === 'ice') {
      if (!land) {
        for (let k = top + 1; k <= sea; k++) put(c, k, k >= sea - 1 ? T.ICE : T.WATER);
        if (r < 0.02) put(c, sea - 3, T.FISH);
      } else if (r < 0.003) put(c, top + 1, T.WOLF);
    } else if (kind === 'lava') {
      if (!land) for (let k = top + 1; k <= sea; k++) put(c, k, T.LAVA);
      else if (r < 0.01) put(c, top + 2, T.SMOKE);
    }
    const cl = fbm(x * 2.5, y * 2.5, z * 2.5, seed + 40, 4);
    if (kind !== 'bare' && kind !== 'lava' && cl > 0.66) put(c, L - 3 - (cl > 0.7 ? 1 : 0), T.CLOUD);
  }
  // a band of hunter-gatherers on a coast
  if (tribe && !camps.length) for (let c = 0; c < C; c++) if (H[c] > sea + 1 && H[c] < sea + 6) camps.push(c);
  if (tribe && camps.length) {
    const c0 = camps[ri(camps.length)];
    let placed = 0;
    w.around(c0 << SH, 6, (i) => {
      const c = i >> SH;
      if ((i & w.LM) !== 0 || placed >= 12) return true;
      let k = w.L - 2;
      while (k > 0 && w.t[(c << SH) | k] === 0) k--;
      const spot = (c << SH) | (k + 1);
      const ground = w.t[(c << SH) | k];
      if (k + 1 < w.L && !LIQ[ground] && R0() < 0.4) {
        w.place(spot, T.PERSON);
        placed++;
      }
      return true;
    });
    w.focus = c0;
  }
  // the seas start out settled, so a new planet does not spend its first minutes stirring them
  for (let i = 0; i < w.n; i++) if (LIQ[w.t[i]] && w.t[i] !== T.LAVA) w.m[i] = 12;
  w.touchAll();
  w.census();
}

// Rendering -------------------------------------------------------------------------------------------------------
// which mesh each element is drawn in: 0 solid, 1 see-through liquid, 2 soft (gases, clouds), 3 glowing
const GROUP = new Uint8Array(NT);
const OPAQ = new Uint8Array(NT);
const SX = new Float32Array(NT).fill(1), SY = new Float32Array(NT).fill(1);
EL.forEach((e) => {
  GROUP[e.id] = e.kind === 'liquid' ? 1 : e.kind === 'gas' || e.kind === 'cloud' ? 2 : 0;
  if (e.glow >= 0.6 && e.kind !== 'critter') GROUP[e.id] = 3;
  if (e.kind === 'critter') SX[e.id] = SY[e.id] = 0.5;
});
GROUP[T.GLASS] = 1;
GROUP[T.ACID] = 1;
GROUP[T.FIREFLY] = 3;
GROUP[T.LAVA] = 3;
const SIZE = {
  STEM: [0.35, 1], FIREFLY: [0.35, 0.35], GRASS: [1, 0.45], VINE: [0.6, 1], KELP: [0.5, 1], LIGHTNING: [0.4, 1], BOLT: [0.4, 1],
  FIRE: [0.8, 0.8], ROAD: [1, 0.25], CROP: [0.6, 0.7], MUSHROOM: [0.55, 0.55], CACTUS: [0.6, 1], LAMP: [0.3, 1], CAMPFIRE: [0.7, 0.5],
  PERSON: [0.4, 0.85], DEER: [0.55, 0.7], RABBIT: [0.4, 0.4], WOLF: [0.5, 0.55], BIRD: [0.4, 0.3], FROG: [0.4, 0.35], BUSH: [0.9, 0.8], CORAL: [0.7, 1],
};
for (const [k, [x, y]] of Object.entries(SIZE)) {
  SX[T[k]] = x;
  SY[T[k]] = y;
}
EL.forEach((e) => {
  OPAQ[e.id] = GROUP[e.id] === 0 && SX[e.id] === 1 && SY[e.id] === 1 && e.kind !== 'critter' ? 1 : 0;
});
OPAQ[T.EMPTY] = 0;
const COVER = new Uint8Array(NT);
EL.forEach((e) => {
  COVER[e.id] = GROUP[e.id] === 0 && SX[e.id] === 1 && e.kind !== 'critter' ? 1 : 0;
});
COVER[T.EMPTY] = 0;
// can a solid (SEE0) or a liquid (SEE1) block be seen past a neighbour of this type?
const SEE0 = Uint8Array.from(OPAQ, (o) => (o ? 0 : 1));
const SEE1 = Uint8Array.from(OPAQ, (o, id) => (o || LIQ[id] ? 0 : 1));

const COL = new Float32Array(NT * 8 * 3);
const lin = (hex) => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};
EL.forEach((e) => {
  for (let k = 0; k < 8; k++) {
    const c = lin(e.cols[k % e.cols.length]);
    const j = 1 + (((k * 37) % 7) - 3) * 0.03;
    COL.set([c[0] * j, c[1] * j, c[2] * j], (e.id * 8 + k) * 3);
  }
});
// clothes of each age
const CLOTH = [
  ['#8a5a3a', '#6e4a2e', '#a07050'],
  ['#c8a060', '#a88050', '#d8b878'],
  ['#7a8a4a', '#5a6a3a', '#9a7a4a'],
  ['#3a5aa8', '#a83a3a', '#5a8a3a'],
  ['#2a2a34', '#4a4a5a', '#6a4a3a'],
  ['#2a5ab8', '#d8d8d0', '#c83a3a'],
  ['#1e1e24', '#e8e8ec', '#3aa8c8'],
].map((a) => a.map(lin));
const SKIN = ['#f1c9a5', '#d9a273', '#a86e46', '#6e4529'].map(lin);
const HAIR = ['#2a1a10', '#5a3a1e', '#141010', '#b08a4a'].map(lin);
const LEGS = ['#5a3a22', '#7a5a34', '#4a4a3a', '#2a2a4a', '#1e1e28', '#2a3a5a', '#3a3a44'].map(lin);
// what a person carries: nothing, wood, stone, snow, earth, sand, ore, coal
const CARRY = ['#000', '#8a5a2e', '#8a8a92', '#f4f8ff', '#7a5232', '#e8d08a', '#c46a3a', '#1e1e22'].map(lin);
const BERRY = lin('#e0304a');
const RIPE = lin('#e8c040');

export class Globe {
  constructor(canvas, opts) {
    this.canvas = canvas;
    this.opts = opts;
    const renderer = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true }));
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#05061a');
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.005, 2000);
    this.yaw = 0.6;
    this.pitch = 0.35;
    this.time = 0.12;
    this.mode = 'paint';
    this.autoSpin = true;
    this.lastTouch = 0;
    this.sun = new THREE.DirectionalLight('#fff1d6', 3.4);
    this.scene.add(this.sun);
    this.scene.add(new THREE.HemisphereLight('#a8c8ff', '#4a3a40', 1.5));
    this.scene.add(new THREE.AmbientLight('#5a6090', 0.9));
    this.addStars();
    this.box = new THREE.BoxGeometry(1, 1, 1);
    this.mats = [
      new THREE.MeshLambertMaterial(),
      new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.72, depthWrite: false }),
      new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.55, depthWrite: false }),
      new THREE.MeshBasicMaterial({ toneMapped: false }),
    ];
    this.ray = new THREE.Raycaster();
    this.pointers = new Map();
    this.bindPointer();
  }

  build(N) {
    const R = 10;
    if (this.chunks)
      for (const ch of this.chunks)
        for (const m of [...ch.meshes, ...ch.inst])
          if (m) {
            this.scene.remove(m);
            if (m.isInstancedMesh) m.dispose();
            else m.geometry.dispose();
          }
    if (this.core) this.scene.remove(this.core, this.atmo);
    this.world = new GlobeWorld(N, 32, R);
    const w = this.world;
    // chunks: each face split into 4 x 4
    const CD = Math.max(4, Math.ceil(N / 32)), CS = Math.ceil(N / CD);
    this.chunkOf = new Uint16Array(w.C);
    this.chunks = Array.from({ length: 6 * CD * CD }, () => ({ cols: [], meshes: [null, null, null, null], inst: [null, null], dirty: true }));
    for (let f = 0; f < 6; f++)
      for (let j = 0; j < N; j++)
        for (let i = 0; i < N; i++) {
          const c = f * N * N + j * N + i;
          const k = f * CD * CD + Math.floor(j / CS) * CD + Math.floor(i / CS);
          this.chunkOf[c] = k;
          this.chunks[k].cols.push(c);
        }
    for (const ch of this.chunks) {
      let x = 0, y = 0, z = 0;
      for (const c of ch.cols) x += w.dir[c * 3], y += w.dir[c * 3 + 1], z += w.dir[c * 3 + 2];
      const l = Math.hypot(x, y, z) || 1;
      ch.cx = x / l, ch.cy = y / l, ch.cz = z / l;
    }
    this.cursor = 0;
    if (!this.quads) {
      // scratch for building one chunk: faces per group, and small things (people, plants, animals) as boxes
      this.quads = [90000, 40000, 30000, 20000].map((cap) => ({ cap, n: 0, pos: new Float32Array(cap * 12), nor: new Int8Array(cap * 12), col: new Float32Array(cap * 12) }));
      this.smallCap = 30000;
      this.scratchM = [0, 1].map(() => new Float32Array(this.smallCap * 16));
      this.scratchC = [0, 1].map(() => new Float32Array(this.smallCap * 3));
      const idx = new Uint32Array(90000 * 6);
      for (let q = 0; q < 90000; q++) idx.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3], q * 6);
      this.index = new THREE.BufferAttribute(idx, 1);
      this.faceMats = [
        new THREE.MeshLambertMaterial({ vertexColors: true }),
        new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.72, depthWrite: false }),
        new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false }),
        new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
      ];
    }
    this.core = new THREE.Mesh(new THREE.SphereGeometry(R * 0.998, 64, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color('#3a1508') }));
    const top = R + w.L * w.h;
    this.topR = top;
    this.atmo = new THREE.Mesh(
      new THREE.SphereGeometry(top * 1.1, 64, 48),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        uniforms: { uSun: { value: new THREE.Vector3(1, 0, 0) } },
        vertexShader: `varying vec3 vN; varying vec3 vW; void main(){ vN = normalize(normalMatrix*normal); vW = normalize((modelMatrix*vec4(position,1.)).xyz); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
        fragmentShader: `uniform vec3 uSun; varying vec3 vN; varying vec3 vW; void main(){ float rim = pow(clamp(1.0 + vN.z, 0., 1.), 3.0); float lit = 0.25 + 0.75*clamp(dot(vW, uSun)*1.2+0.3, 0., 1.); gl_FragColor = vec4(vec3(0.35,0.6,1.0)*rim*lit*1.4, rim); }`,
      }),
    );
    this.scene.add(this.core, this.atmo);
    this.alt = top * 2.1; // camera height above the top of the atmosphere layer
    this.minAlt = top * 0.012;
    this.maxAlt = top * 5;
  }

  // point the camera at a column (used to show a new tribe)
  lookAt(col, alt = 1.3) {
    const w = this.world;
    const x = w.dir[col * 3], y = w.dir[col * 3 + 1], z = w.dir[col * 3 + 2];
    this.yaw = Math.atan2(x, z);
    this.pitch = Math.asin(Math.max(-0.95, Math.min(0.95, y)));
    this.alt = this.topR * alt;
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

  // mark chunks whose columns (or neighbouring columns) changed
  collectDirty() {
    const w = this.world;
    const { rdirty, nbr, C } = w;
    const chunkOf = this.chunkOf, chunks = this.chunks;
    for (let c = 0; c < C; c++) {
      if (!rdirty[c]) continue;
      rdirty[c] = 0;
      chunks[chunkOf[c]].dirty = true;
      const q = c << 2;
      for (let s = 0; s < 4; s++) {
        const k = chunkOf[nbr[q + s]];
        if (!chunks[k].dirty) chunks[k].dirty = true;
      }
    }
  }

  rebuildChunk(ch) {
    const w = this.world;
    const { t, m, v, L, R, h, dir, east, north, width, nbr, SH, top, N, corner } = w;
    const N1 = N + 1, NN = N * N;
    const tick = w.tick;
    const era = w.civ.era;
    const QS = this.quads;
    for (const q of QS) q.n = 0;
    const SM = this.scratchM, SC = this.scratchC, cap = this.smallCap;
    const cnt = [0, 0];
    // one box of a small thing: width ww, height hh, centred rc out from the middle, shifted sideways by off
    const put = (g, dx, dy, dz, ex, ey, ez, nx, ny, nz, ww, hh, rc, off, col) => {
      const o = cnt[g];
      if (o >= cap) return;
      cnt[g]++;
      const M = SM[g], q = o * 16;
      M[q] = ex * ww; M[q + 1] = ey * ww; M[q + 2] = ez * ww; M[q + 3] = 0;
      M[q + 4] = dx * hh; M[q + 5] = dy * hh; M[q + 6] = dz * hh; M[q + 7] = 0;
      M[q + 8] = nx * ww; M[q + 9] = ny * ww; M[q + 10] = nz * ww; M[q + 11] = 0;
      M[q + 12] = dx * rc + ex * off; M[q + 13] = dy * rc + ey * off; M[q + 14] = dz * rc + ez * off; M[q + 15] = 1;
      const C3 = SC[g];
      C3[o * 3] = col[0]; C3[o * 3 + 1] = col[1]; C3[o * 3 + 2] = col[2];
    };
    // one face: corners p0..p3 (corner index into the grid, and radius), outward normal n, colour, darker at the base
    let fr = 0, fg = 0, fb = 0;
    const face = (q, i0, r0, i1, r1, i2, r2, i3, r3, nx, ny, nz, base) => {
      if (q.n >= q.cap) return;
      const P = q.pos, o = q.n * 12;
      let ax = corner[i0] * r0, ay = corner[i0 + 1] * r0, az = corner[i0 + 2] * r0;
      let bx = corner[i1] * r1, by = corner[i1 + 1] * r1, bz = corner[i1 + 2] * r1;
      let cx = corner[i2] * r2, cy = corner[i2 + 1] * r2, cz = corner[i2 + 2] * r2;
      let qx = corner[i3] * r3, qy = corner[i3 + 1] * r3, qz = corner[i3 + 2] * r3;
      // wind the face so it faces outward
      const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
      const flip = (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz < 0;
      if (flip) {
        let tx = bx, ty = by, tz = bz;
        bx = qx; by = qy; bz = qz;
        qx = tx; qy = ty; qz = tz;
      }
      P[o] = ax; P[o + 1] = ay; P[o + 2] = az;
      P[o + 3] = bx; P[o + 4] = by; P[o + 5] = bz;
      P[o + 6] = cx; P[o + 7] = cy; P[o + 8] = cz;
      P[o + 9] = qx; P[o + 10] = qy; P[o + 11] = qz;
      const Nn = q.nor, X = Math.round(nx * 127), Y = Math.round(ny * 127), Z = Math.round(nz * 127);
      for (let k = 0; k < 12; k += 3) (Nn[o + k] = X), (Nn[o + k + 1] = Y), (Nn[o + k + 2] = Z);
      const Cc = q.col;
      // side faces: corners 0 and (1 or 3 after flipping) are at the bottom
      const s0 = base, s1 = flip ? 1 : base, s3 = flip ? base : 1;
      Cc[o] = fr * s0; Cc[o + 1] = fg * s0; Cc[o + 2] = fb * s0;
      Cc[o + 3] = fr * s1; Cc[o + 4] = fg * s1; Cc[o + 5] = fb * s1;
      Cc[o + 6] = fr; Cc[o + 7] = fg; Cc[o + 8] = fb;
      Cc[o + 9] = fr * s3; Cc[o + 10] = fg * s3; Cc[o + 11] = fb * s3;
      q.n++;
    };
    for (const c of ch.cols) {
      const f = (c / NN) | 0, rem = c - f * NN, j = (rem / N) | 0, i = rem - j * N;
      const v00 = ((f * N1 + j) * N1 + i) * 3, v10 = v00 + 3, v01 = v00 + N1 * 3, v11 = v01 + 3;
      const dx = dir[c * 3], dy = dir[c * 3 + 1], dz = dir[c * 3 + 2];
      const ex = east[c * 3], ey = east[c * 3 + 1], ez = east[c * 3 + 2];
      const nx = north[c * 3], ny = north[c * 3 + 1], nz = north[c * 3 + 2];
      const base = c << SH;
      const wc = width[c] * 1.08;
      const n0 = nbr[c * 4] << SH, n1 = nbr[c * 4 + 1] << SH, n2 = nbr[c * 4 + 2] << SH, n3 = nbr[c * 4 + 3] << SH;
      const hi = Math.min(L - 1, top[c] + 1);
      for (let k = 0; k <= hi; k++) {
        const ii = base + k;
        const a = t[ii];
        if (a === 0) continue;
        const g = GROUP[a];
        if (a === T.PERSON) {
          // legs, body in the clothes of the age, head, hair, and whatever they carry
          const vv = v[ii], carry = (m[ii] >> 2) & 7;
          const b0 = R + k * h, sc = wc * (b0 / R);
          put(0, dx, dy, dz, ex, ey, ez, nx, ny, nz, sc * 0.26, h * 0.4, b0 + h * 0.2, 0, LEGS[era]);
          put(0, dx, dy, dz, ex, ey, ez, nx, ny, nz, sc * 0.4, h * 0.34, b0 + h * 0.57, 0, CLOTH[era][vv % 3]);
          put(0, dx, dy, dz, ex, ey, ez, nx, ny, nz, sc * 0.26, h * 0.22, b0 + h * 0.85, 0, SKIN[(vv >> 2) & 3]);
          put(0, dx, dy, dz, ex, ey, ez, nx, ny, nz, sc * 0.29, h * 0.07, b0 + h * 0.97, 0, HAIR[(vv >> 4) & 3]);
          if (carry) put(0, dx, dy, dz, ex, ey, ez, nx, ny, nz, sc * 0.22, h * 0.22, b0 + h * 0.6, sc * 0.3, CARRY[carry]);
          continue;
        }
        // colour of this cell
        const vv = v[ii];
        let ci = a * 8 + (vv & 7);
        switch (a) {
          case T.FIRE:
            ci = a * 8 + (m[ii] > 22 ? 0 : m[ii] > 12 ? 1 : m[ii] > 5 ? 2 : 3);
            break;
          case T.LAVA:
            ci = a * 8 + ((vv + (tick >> 2)) & 7);
            break;
          case T.EMBER:
          case T.CAMPFIRE:
            ci = a * 8 + ri(3);
            break;
          case T.FLOWER:
          case T.CORAL:
            ci = a * 8 + (vv % (a === T.FLOWER ? 6 : 4));
            break;
        }
        let r = COL[ci * 3], gg = COL[ci * 3 + 1], b = COL[ci * 3 + 2];
        if (a === T.BUSH && m[ii] >= 200 && vv & 1) [r, gg, b] = BERRY;
        else if (a === T.CROP && m[ii] >= 125) {
          const fq = m[ii] >= 250 ? 1 : 0.5;
          r += (RIPE[0] - r) * fq;
          gg += (RIPE[1] - gg) * fq;
          b += (RIPE[2] - b) * fq;
        }
        let br = 0.85 + 0.15 * (k / L);
        if (a === T.FIREFLY && (tick + vv) % 30 >= 12) br = 0.15;
        if (a === T.METAL && m[ii] > 0) br = 2.2;
        const sx = SX[a], sy = SY[a];
        if (sx < 1) {
          // small things stay little boxes
          const rr = R + (k + sy / 2) * h;
          const ww = wc * sx * (rr / R);
          put(g === 3 ? 1 : 0, dx, dy, dz, ex, ey, ez, nx, ny, nz, ww, h * sy, rr, 0, [r * br, gg * br, b * br]);
          continue;
        }
        // a full-width cell: draw only the faces that can be seen
        const up = k < L - 1 ? t[ii + 1] : 0;
        const dw = k > 0 ? t[ii - 1] : T.STONE;
        const b0 = t[n0 | k], b1 = t[n1 | k], b2 = t[n2 | k], b3 = t[n3 | k];
        const liq = g === 1;
        const hid = (x) => OPAQ[x] === 1 || x === a || (liq && GROUP[x] === 1 && SX[x] === 1);
        const showTop = !(hid(up) || COVER[up]);
        const showDn = !hid(dw) && sy === 1;
        const s0 = !hid(b0), s1 = !hid(b1), s2 = !hid(b2), s3 = !hid(b3);
        if (!(showTop || showDn || s0 || s1 || s2 || s3)) continue;
        const q = QS[g];
        fr = r * br;
        fg = gg * br;
        fb = b * br;
        const r0 = R + k * h;
        let r1 = R + (k + sy) * h;
        if (liq && up === 0) r1 = R + (k + 0.85) * h;
        if (showTop) face(q, v00, r1, v10, r1, v11, r1, v01, r1, dx, dy, dz, 1);
        if (showDn) face(q, v00, r0, v01, r0, v11, r0, v10, r0, -dx, -dy, -dz, 1);
        const sh = g === 3 ? 1 : 0.72;
        if (s0) face(q, v10, r0, v11, r0, v11, r1, v10, r1, ex, ey, ez, sh);
        if (s1) face(q, v00, r0, v01, r0, v01, r1, v00, r1, -ex, -ey, -ez, sh);
        if (s2) face(q, v01, r0, v11, r0, v11, r1, v01, r1, nx, ny, nz, sh);
        if (s3) face(q, v00, r0, v10, r0, v10, r1, v00, r1, -nx, -ny, -nz, sh);
      }
    }
    // faces
    for (let g = 0; g < 4; g++) {
      const q = QS[g], n = q.n;
      let mesh = ch.meshes[g];
      if (n === 0) {
        if (mesh) mesh.visible = false;
        continue;
      }
      if (!mesh || mesh.userData.cap < n) {
        if (mesh) {
          this.scene.remove(mesh);
          mesh.geometry.dispose();
        }
        const capq = Math.min(q.cap, Math.ceil(n * 1.4) + 256);
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(capq * 12), 3).setUsage(THREE.DynamicDrawUsage));
        geo.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(capq * 12), 3, true).setUsage(THREE.DynamicDrawUsage));
        geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(capq * 12), 3).setUsage(THREE.DynamicDrawUsage));
        geo.setIndex(this.index);
        mesh = new THREE.Mesh(geo, this.faceMats[g]);
        mesh.frustumCulled = false;
        mesh.renderOrder = g === 1 ? 1 : g === 2 ? 2 : 0;
        mesh.userData.cap = capq;
        this.scene.add(mesh);
        ch.meshes[g] = mesh;
      }
      const geo = mesh.geometry;
      geo.attributes.position.array.set(q.pos.subarray(0, n * 12));
      geo.attributes.normal.array.set(q.nor.subarray(0, n * 12));
      geo.attributes.color.array.set(q.col.subarray(0, n * 12));
      geo.attributes.position.needsUpdate = geo.attributes.normal.needsUpdate = geo.attributes.color.needsUpdate = true;
      geo.setDrawRange(0, n * 6);
      mesh.visible = true;
    }
    // small things
    for (let g = 0; g < 2; g++) {
      const n = cnt[g];
      let mesh = ch.inst[g];
      if (n === 0) {
        if (mesh) mesh.visible = false;
        continue;
      }
      if (!mesh || mesh.userData.cap < n) {
        if (mesh) {
          this.scene.remove(mesh);
          mesh.dispose();
        }
        const capn = Math.ceil(n * 1.5) + 64;
        mesh = new THREE.InstancedMesh(this.box, this.mats[g === 1 ? 3 : 0], capn);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capn * 3), 3);
        mesh.frustumCulled = false;
        mesh.userData.cap = capn;
        this.scene.add(mesh);
        ch.inst[g] = mesh;
      }
      mesh.instanceMatrix.array.set(SM[g].subarray(0, n * 16));
      mesh.instanceColor.array.set(SC[g].subarray(0, n * 3));
      mesh.count = n;
      mesh.visible = true;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
    ch.dirty = false;
    ch.built = true;
  }

  // draw every chunk now (a new or loaded world)
  rebuildAll() {
    this.collectDirty();
    for (const ch of this.chunks) this.rebuildChunk(ch);
  }

  render(dt) {
    const w = this.world;
    const a = this.time * Math.PI * 2;
    const s = [Math.cos(a), 0.3, Math.sin(a)];
    const l = Math.hypot(...s);
    w.sunDir = s.map((x) => x / l);
    this.sun.position.set(w.sunDir[0] * 100, w.sunDir[1] * 100, w.sunDir[2] * 100);
    this.atmo.material.uniforms.uSun.value.set(...w.sunDir);
    if (this.autoSpin && performance.now() - this.lastTouch > 3500) this.yaw += dt * 0.05 * Math.min(1, this.alt / this.topR);
    const dist = this.topR + this.alt;
    // close to the ground, tilt toward the horizon, and step back so the tilted view still centres on the target
    const near = 1 - Math.min(1, this.alt / (this.topR * 0.35));
    const tilt = near * 1.05;
    const pe = Math.max(-1.5, Math.min(1.5, this.pitch - (near > 0 ? Math.atan(((this.alt + (this.topR - this.world.R) * 0.4) * Math.tan(tilt)) / this.topR) : 0)));
    const cp = Math.cos(pe);
    this.camera.position.set(Math.sin(this.yaw) * cp * dist, Math.sin(pe) * dist, Math.cos(this.yaw) * cp * dist);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(0, 0, 0);
    if (near > 0) this.camera.rotateX(tilt);
    this.collectDirty();
    // Rebuild dirty chunks for a few ms a frame, most important first: ones just painted, then the ones nearest
    // the middle of the view. Ones out of sight wait.
    this.camera.updateMatrixWorld();
    const cam = this.camera.position;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    // where the middle of the view meets the planet (or the nearest point if it misses)
    const bq = cam.dot(fwd), disc = bq * bq - (cam.lengthSq() - this.world.R * this.world.R);
    const hitP = disc > 0 ? fwd.clone().multiplyScalar(-bq - Math.sqrt(disc)).add(cam) : cam.clone();
    hitP.normalize();
    const cl = cam.length();
    const cx = cam.x / cl, cy = cam.y / cl, cz = cam.z / cl;
    const horizon = this.world.R / cl - 0.25; // chunks further round than this are behind the planet
    const list = [];
    for (const ch of this.chunks) {
      if (!ch.dirty) continue;
      const facing = ch.cx * cx + ch.cy * cy + ch.cz * cz;
      const near = ch.cx * hitP.x + ch.cy * hitP.y + ch.cz * hitP.z;
      const seen = facing >= horizon;
      ch.wait = (ch.wait || 0) + 1;
      ch.score = (ch.urgent ? 100 : 0) + (seen ? (ch.built ? 0 : 20) + near + ch.wait * 0.03 : near - 4 + ch.wait * 0.01);
      list.push(ch);
    }
    list.sort((p, q) => q.score - p.score);
    const t0 = performance.now();
    for (let k = 0; k < list.length; k++) {
      const ch = list[k];
      if (k >= 2 && performance.now() - t0 > 8 && !ch.urgent) break;
      this.rebuildChunk(ch);
      ch.urgent = false;
      ch.wait = 0;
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
    const disc = b * b - (o.lengthSq() - top * top);
    if (disc < 0) return null;
    let s = Math.max(0, -b - Math.sqrt(disc));
    const end = -b + Math.sqrt(disc);
    const p = new THREE.Vector3();
    for (; s < end; s += w.h * 0.3) {
      p.copy(d).multiplyScalar(s).add(o);
      const r = p.length();
      const col = w.toCol(p.x, p.y, p.z);
      if (r < w.R) return { col, k: 0 };
      const k = Math.floor((r - w.R) / w.h);
      if (k >= w.L) continue;
      const a = w.t[(col << w.SH) | k];
      if (a !== 0 && !GASK[a] && !CRITTER[a]) return { col, k };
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
    const { L, t, SH } = w;
    const at = (c, k) => (c << SH) | k;
    const topOf = (c) => {
      for (let k = L - 1; k >= 0; k--) {
        const a = t[at(c, k)];
        if (a !== 0 && !GASK[a] && !CRITTER[a]) return k;
      }
      return -1;
    };
    if (type === T.LIGHTNING && !tool) {
      w.place(at(hit.col, L - 1), T.LIGHTNING);
      return;
    }
    const kind = tool || EL[type].kind;
    const cols = this.brushCols(hit.col, r);
    for (const c of cols) this.chunks[this.chunkOf[c]].urgent = true;
    const rate = kind === 'critter' ? (type === T.PERSON ? 0.02 : 0.05) : type === T.SEED || type === T.SAPLING ? 0.25 : 1;
    for (const c of cols) {
      if (c !== hit.col && R0() > rate) continue;
      const k0 = topOf(c);
      if (tool === 'erase') {
        for (let k = L - 1; k > Math.max(0, k0 - 1); k--) if (t[at(c, k)]) w.set(at(c, k), 0);
        continue;
      }
      if (tool === 'heat' || tool === 'cool') {
        for (let k = Math.max(0, k0 - 1); k <= Math.min(L - 1, k0 + 1); k++) {
          const i = at(c, k);
          if (!t[i]) continue;
          if (tool === 'heat') w.heat(i, 2);
          else w.chill(i, 1);
        }
        continue;
      }
      if (type === T.FISH || type === T.KELP || type === T.CORAL) {
        let lo = -1, hi = -1;
        for (let k = 0; k < L; k++) {
          const a = t[at(c, k)];
          if (a === T.WATER || a === T.SALTWATER) {
            if (lo < 0) lo = k;
            hi = k;
          }
        }
        if (lo >= 0) {
          w.place(at(c, type === T.FISH ? Math.max(lo, hi - 1) : lo), type);
          continue;
        }
      }
      let k = k0 + 1;
      if (kind === 'cloud') k = L - 3 - ri(2);
      else if (kind === 'gas' && type !== T.FIRE) k = Math.min(L - 1, k0 + 2);
      else if (type === T.BEE || type === T.FIREFLY || type === T.BIRD) k = Math.min(L - 2, k0 + 3 + ri(3));
      if (k >= 0 && k < L && t[at(c, k)] === 0) w.place(at(c, k), type);
    }
  }

  // Touch: one finger drags to turn, two fingers pinch to zoom, press and hold to pour. Mouse: drag turns,
  // hold pours, wheel zooms, right-drag always turns.
  bindPointer() {
    const el = this.canvas;
    const HOLD = 280, SLOP = 9;
    let pinch = null;
    let lastPaint = 0;
    const spin = (dx, dy) => {
      const k = (2.2 / el.clientHeight) * Math.min(1, (this.alt + this.topR * 0.05) / this.topR);
      this.yaw -= dx * k;
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch + dy * k));
    };
    const paint = (x, y) => {
      const now = performance.now();
      if (now - lastPaint < 80) return;
      lastPaint = now;
      const hit = this.pick(x, y);
      if (!hit) return;
      const { type, tool, size } = this.opts.getTool();
      this.paintAt(hit, type, size, tool);
    };
    const zoom = (f) => {
      this.alt = Math.max(this.minAlt, Math.min(this.maxAlt, this.alt * f));
    };
    el.addEventListener('pointerdown', (e) => {
      try {
        el.setPointerCapture(e.pointerId);
      } catch {}
      this.lastTouch = performance.now();
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t0: performance.now(), mode: e.button === 0 ? 'wait' : 'turn' });
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        for (const p of this.pointers.values()) p.mode = 'pinch';
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) };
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
        const d = Math.max(10, Math.hypot(a.x - b.x, a.y - b.y));
        zoom(pinch.d / d);
        pinch.d = d;
        return;
      }
      if (p.mode === 'wait' && Math.hypot(p.x - p.sx, p.y - p.sy) > SLOP) p.mode = 'turn';
      if (p.mode === 'turn') spin(dx, dy);
      else if (p.mode === 'paint') paint(p.x, p.y);
    });
    const up = (e) => {
      const p = this.pointers.get(e.pointerId);
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) pinch = null;
      // the finger left after a pinch only turns
      for (const q of this.pointers.values()) if (q.mode === 'pinch') q.mode = 'turn';
      if (p && p.mode === 'paint') this.holding = false;
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.lastTouch = performance.now();
        zoom(Math.exp(e.deltaY * 0.0015));
      },
      { passive: false },
    );
    this.zoomBy = zoom;
    // called every frame: a finger held still long enough starts pouring, and keeps pouring while held
    this.holdPaint = () => {
      if (this.pointers.size !== 1) return;
      const now = performance.now();
      for (const p of this.pointers.values()) {
        if (p.mode === 'wait' && now - p.t0 > HOLD) {
          p.mode = 'paint';
          this.holding = true;
          this.opts.onPaintStart();
          lastPaint = 0;
          if (navigator.vibrate) navigator.vibrate(12);
        }
        if (p.mode === 'paint') paint(p.x, p.y);
      }
    };
  }
};
