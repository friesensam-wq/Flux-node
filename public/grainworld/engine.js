// Grainworld simulation engine.
//
// One rule set drives both the flat world and the planet. A world is a set of cells; each cell knows the cell
// above it (UP), below it (DN) and S cells beside it (SD: 2 in the flat world, 4 on the planet). "Down" is
// toward the floor in the flat world and toward the planet's core on the globe, so sand, water, fire, plants
// and creatures follow the same rules in both.
//
// Per cell: t = element id, m = a small counter whose meaning depends on the element (life left, growth left,
// direction, ...), v = a random variant (shade, flower colour, creature id), c = the tick it last moved.

const DEFS = [
  // key, name, category, kind, colours, extra
  ['EMPTY', 'Empty', null, 'empty', ['#000000']],
  // Earth
  ['SAND', 'Sand', 'earth', 'powder', ['#e8c872', '#dfbd63', '#f0d68a', '#d6b058'], { dens: 1.6, desc: 'Piles up, slides, turns to glass in lava.' }],
  ['DIRT', 'Soil', 'earth', 'powder', ['#7a5232', '#6b4528', '#86603b', '#5e3c22'], { dens: 1.7, sticky: 0.75, desc: 'Seeds sprout in it. Grass spreads on it. Water turns it to mud.' }],
  ['GRAVEL', 'Gravel', 'earth', 'powder', ['#8d8a86', '#77736f', '#a19d98', '#686460'], { dens: 2.2, desc: 'Heavy pebbles. Sinks fast, never melts.' }],
  ['SNOW', 'Snow', 'earth', 'powder', ['#f4f8ff', '#e6eefc', '#ffffff', '#dde8f8'], { dens: 1.1, slow: 0.5, desc: 'Drifts down slowly and melts near anything warm.' }],
  ['SALT', 'Salt', 'earth', 'powder', ['#f2eeea', '#e4ddd8', '#fbfbfb'], { dens: 1.5, desc: 'Dissolves in water and melts ice.' }],
  ['ASH', 'Ash', 'earth', 'powder', ['#9a958f', '#86817c', '#aaa59f'], { dens: 0.9, desc: 'What fire leaves behind. Worms turn it into soil.' }],
  ['STONE', 'Stone', 'earth', 'solid', ['#7c7f8a', '#6e717c', '#8a8d97', '#646771'], { desc: 'Solid rock. Hot lava can melt it again.' }],
  ['METAL', 'Metal', 'earth', 'solid', ['#a9b3bf', '#98a2ae', '#bac4cf', '#8f99a6'], { desc: 'Unbreakable. Carries lightning sparks along itself.' }],
  ['WOOD', 'Wood', 'earth', 'solid', ['#8a5a2b', '#7a4e24', '#976433', '#6f4520'], { flam: 0.08, burn: 90, ash: 1, desc: 'Burns slowly and leaves ash.' }],
  ['GLASS', 'Glass', 'earth', 'solid', ['#bfe6ef', '#cdeef5', '#b0dbe6'], { alpha: 150, desc: 'Clear. Acid cannot eat it.' }],
  ['ICE', 'Ice', 'earth', 'solid', ['#a8dcf5', '#bfe8fa', '#96d0ee'], { alpha: 230, desc: 'Freezes the water it touches, melts near heat.' }],
  // Liquids
  ['WATER', 'Water', 'liquid', 'liquid', ['#2d8fe0', '#2a86d6', '#3398ea'], { dens: 1, alpha: 205, flow: 4, desc: 'Flows, puts out fire, makes things grow.' }],
  ['SALTWATER', 'Sea water', 'liquid', 'liquid', ['#2a9fc4', '#2794b7', '#30a8cc'], { dens: 1.1, alpha: 205, flow: 4, desc: 'Heavier than fresh water. Boils down to salt.' }],
  ['OIL', 'Oil', 'liquid', 'liquid', ['#3b2a1e', '#46321f', '#33251a'], { dens: 0.8, alpha: 235, flow: 3, flam: 0.5, burn: 30, desc: 'Floats on water and burns hot.' }],
  ['LAVA', 'Lava', 'liquid', 'liquid', ['#ff5a1f', '#ff7a29', '#e8401a', '#ff9a3a'], { dens: 2.5, flow: 1, visc: 0.7, glow: 1, desc: 'Sets things alight, boils water and cools into stone.' }],
  ['ACID', 'Acid', 'liquid', 'liquid', ['#8cff3a', '#7aee2c', '#a2ff5c'], { dens: 1.05, alpha: 220, flow: 3, glow: 0.3, desc: 'Eats almost anything except glass and metal.' }],
  ['MUD', 'Mud', 'liquid', 'liquid', ['#5b3d24', '#4f3420', '#664629'], { dens: 1.8, flow: 1, visc: 0.85, desc: 'Thick and slow. Dries into soil.' }],
  ['HONEY', 'Honey', 'liquid', 'liquid', ['#f2a922', '#e09a1a', '#f7b73a'], { dens: 1.4, alpha: 230, flow: 1, visc: 0.92, desc: 'Very slow. Bees make it, ants love it.' }],
  // Fire and air
  ['FIRE', 'Fire', 'air', 'gas', ['#ffdf5a', '#ffa62b', '#ff6a1f', '#e83a14'], { dens: -0.5, glow: 1, desc: 'Flickers upward and spreads to anything that burns.' }],
  ['STEAM', 'Steam', 'air', 'gas', ['#d6e6f2', '#c8dcec'], { dens: -1, alpha: 120, desc: 'Rises and turns back into rain clouds.' }],
  ['SMOKE', 'Smoke', 'air', 'gas', ['#4c4a52', '#5a5860', '#403e46'], { dens: -0.8, alpha: 150, desc: 'Drifts up and fades.' }],
  ['GAS', 'Swamp gas', 'air', 'gas', ['#a6c96a', '#94b85a'], { dens: -1.2, alpha: 110, flam: 1, desc: 'Floats up. One spark and it goes off.' }],
  ['CLOUD', 'Cloud', 'air', 'cloud', ['#eef2f8', '#dfe6ef', '#f8fafd'], { dens: -2, alpha: 215, desc: 'Drifts and rains (or snows, in winter weather).' }],
  ['LIGHTNING', 'Lightning', 'air', 'bolt', ['#fffbd1', '#d9f2ff'], { glow: 1, desc: 'Strikes down, sets fires, fuses sand into glass, runs through metal.' }],
  ['GUNPOWDER', 'Gunpowder', 'air', 'powder', ['#4a4a52', '#3b3b42', '#5a5960'], { dens: 1.5, flam: 1, desc: 'A small explosion waiting for a spark.' }],
  ['TNT', 'TNT', 'air', 'solid', ['#d8322f', '#c22a28', '#e04440'], { flam: 1, desc: 'A big explosion waiting for a spark.' }],
  // Life
  ['SEED', 'Flower seeds', 'life', 'powder', ['#b98a3c', '#a87a30', '#c99a4a'], { dens: 1.2, flam: 0.3, burn: 4, desc: 'Lands on soil or sand near water, sprouts and blooms.' }],
  ['SAPLING', 'Tree seeds', 'life', 'powder', ['#6f9a3a', '#5f8a30', '#7caa44'], { dens: 1.2, flam: 0.3, burn: 4, desc: 'Grows a trunk and a leafy crown on soil.' }],
  ['GRASS', 'Grass', 'life', 'plant', ['#5cc84a', '#4fb23f', '#6ad656', '#46a83a'], { flam: 0.4, burn: 6, desc: 'Creeps across soil, faster near water.' }],
  ['VINE', 'Vine', 'life', 'plant', ['#3c9a52', '#2f8a45', '#48aa5e'], { flam: 0.3, burn: 10, desc: 'Hangs from whatever it touches and grows down.' }],
  ['KELP', 'Kelp', 'life', 'plant', ['#2fa36a', '#3bb878', '#268a59'], { flam: 0.1, burn: 8, desc: 'Grows up through water from the bottom. Fish nibble it.' }],
  ['ANT', 'Ants', 'life', 'critter', ['#2a1a14', '#3a2418', '#b8341f'], { flam: 0.6, burn: 3, desc: 'Dig tunnels, carry soil to the surface, eat honey and multiply.' }],
  ['WORM', 'Worms', 'life', 'critter', ['#e88a9a', '#d9788a', '#f09aa8'], { flam: 0.5, burn: 3, desc: 'Burrow through soil and turn sand and ash into soil.' }],
  ['BEE', 'Bees', 'life', 'critter', ['#ffd23f', '#2a2016'], { flam: 0.8, burn: 2, desc: 'Visit flowers, then scatter seeds and drip honey.' }],
  ['FISH', 'Fish', 'life', 'critter', ['#ff8a3a', '#ffb03a', '#ff6a5a', '#6ad0ff'], { flam: 0.3, burn: 3, desc: 'Swim in water, eat kelp and breed.' }],
  ['FIREFLY', 'Fireflies', 'life', 'critter', ['#f6ff7a', '#e2ff4a'], { flam: 0.8, burn: 2, glow: 1, desc: 'Drift around and blink, brightest at night.' }],
  // Strange
  ['CLONE', 'Cloner', 'magic', 'solid', ['#c9a63a', '#b8952a', '#d8b54a'], { desc: 'Copies the first thing that touches it, forever.' }],
  ['VOID', 'Void', 'magic', 'solid', ['#1a0b2a', '#241036', '#2e1442'], { glow: 0.2, desc: 'Swallows anything that touches it.' }],
  ['VIRUS', 'Virus', 'magic', 'solid', ['#c23aff', '#a92ee0', '#d65cff'], { flam: 1, burn: 2, glow: 0.6, desc: 'Infects whatever it touches, then dies off. Fire cures it.' }],
  // Made by the simulation, not in the palette
  ['EMBER', 'Ember', null, 'solid', ['#ff7a2a', '#ffb347', '#d94a1a'], { glow: 1 }],
  ['STEM', 'Stem', null, 'plant', ['#5aa83a', '#4d9631', '#66b844'], { flam: 0.3, burn: 6 }],
  ['LEAF', 'Leaf', null, 'plant', ['#3f9a3c', '#4fb048', '#348a35', '#5cbf4f'], { flam: 0.3, burn: 6 }],
  ['FLOWER', 'Flower', null, 'plant', ['#ff6fa8', '#ffd23f', '#b07cff', '#ff7a4a', '#ffffff', '#5ec8ff'], { flam: 0.4, burn: 4 }],
  ['TRUNK', 'Trunk', null, 'plant', ['#6e4422', '#7c4d27', '#5f3a1d'], { flam: 0.06, burn: 120, ash: 1 }],
  ['BOLT', 'Bolt', null, 'gas', ['#fffbd1', '#cfeeff'], { dens: -3, glow: 1 }],
];

export const T = {};
export const EL = DEFS.map(([key, name, cat, kind, cols, x = {}], id) => {
  T[key] = id;
  return { id, key, name, cat, kind, cols, dens: 0, alpha: 255, flam: 0, burn: 0, glow: 0, ...x };
});
export const NT = EL.length;

const KIND = EL.map((e) => e.kind);
const DENS = Float32Array.from(EL, (e) => e.dens);
const FLAM = Float32Array.from(EL, (e) => e.flam);
// Fluids (liquids, gases, empty) can be swapped through.
const FLUID = Uint8Array.from(EL, (e) => (e.kind === 'liquid' || e.kind === 'gas' || e.kind === 'empty' ? 1 : 0));
const LIQ = Uint8Array.from(EL, (e) => (e.kind === 'liquid' ? 1 : 0));
const GASK = Uint8Array.from(EL, (e) => (e.kind === 'gas' || e.kind === 'cloud' ? 1 : 0));
const SOIL = new Uint8Array(NT);
for (const k of ['DIRT', 'MUD', 'GRASS', 'SAND', 'ASH']) SOIL[T[k]] = 1;
const WET = new Uint8Array(NT);
for (const k of ['WATER', 'SALTWATER', 'MUD']) WET[T[k]] = 1;
const CRITTER = Uint8Array.from(EL, (e) => (e.kind === 'critter' ? 1 : 0));
const PLANT = Uint8Array.from(EL, (e) => (e.kind === 'plant' ? 1 : 0));
// Things acid, void and viruses leave alone.
const TOUGH = new Uint8Array(NT);
for (const k of ['EMPTY', 'GLASS', 'METAL', 'VOID', 'CLONE', 'ACID', 'BOLT', 'LIGHTNING']) TOUGH[T[k]] = 1;
export const KINDS = { FLUID, LIQ, GASK, CRITTER, PLANT };

const {
  EMPTY, SAND, DIRT, GRAVEL, SNOW, SALT, ASH, STONE, METAL, WOOD, GLASS, ICE, WATER, SALTWATER, OIL, LAVA, ACID, MUD,
  HONEY, FIRE, STEAM, SMOKE, GAS, CLOUD, LIGHTNING, GUNPOWDER, TNT, SEED, SAPLING, GRASS, VINE, KELP, ANT, WORM, BEE,
  FISH, FIREFLY, CLONE, VOID, VIRUS, EMBER, STEM, LEAF, FLOWER, TRUNK, BOLT,
} = T;

const rnd = Math.random;
const ri = (n) => (Math.random() * n) | 0;

export class World {
  // n cells, S side neighbours per cell, neighbour tables and a processing order (bottom layer first).
  constructor({ n, S, UP, DN, SD, orders, pos, kind }) {
    Object.assign(this, { n, S, UP, DN, SD, orders, pos, kind });
    this.t = new Uint8Array(n);
    this.m = new Uint8Array(n);
    this.v = new Uint8Array(n);
    this.c = new Uint8Array(n);
    this.tick = 0;
    this.counts = new Uint32Array(NT);
    this.flowers = new Int32Array(4096);
    this.nFlowers = 0;
    this.weather = 'clear'; // clear | rain | snow | storm
    this.sun = 1; // daylight 0..1 (flat world); the planet overrides light()
    this.pending = []; // explosions queued during a tick
    this.spawnTop = null; // set by the world builder: returns a random top cell for rain
  }

  light() {
    return this.sun;
  }

  set(i, type, meta = 0) {
    this.t[i] = type;
    this.m[i] = meta;
    this.v[i] = ri(256);
    this.c[i] = this.tick & 255;
  }

  // Put a fresh element down (from the brush or a scene), with the starting counter it needs.
  place(i, type) {
    const S = this.S;
    const meta =
      type === VINE ? 10 + ri(25)
      : type === KELP ? 5 + ri(14)
      : type === ICE ? 3
      : type === FIRE ? 20 + ri(25)
      : type === STEAM || type === SMOKE ? 60 + ri(60)
      : type === CLOUD ? 1 + ri(3)
      : type === LIGHTNING ? 200
      : type === ANT || type === FISH ? ri(S)
      : 0;
    this.set(i, type, meta);
  }

  clear() {
    this.t.fill(0);
    this.m.fill(0);
  }

  snapshot() {
    return { t: this.t.slice(), m: this.m.slice(), v: this.v.slice() };
  }

  restore(s) {
    this.t.set(s.t);
    this.m.set(s.m);
    this.v.set(s.v);
  }

  swap(i, j) {
    const { t, m, v, c } = this;
    let x = t[i];
    t[i] = t[j];
    t[j] = x;
    x = m[i];
    m[i] = m[j];
    m[j] = x;
    x = v[i];
    v[i] = v[j];
    v[j] = x;
    c[i] = c[j] = this.tb;
  }

  // A random neighbour: up, down or one of the sides (may be -1 off the edge).
  nb(i) {
    const r = ri(this.S + 2);
    return r === 0 ? this.UP[i] : r === 1 ? this.DN[i] : this.SD[i * this.S + r - 2];
  }

  side(i) {
    return this.SD[i * this.S + ri(this.S)];
  }

  // Can a falling `a` move into a cell holding `b`?
  sinks(a, b) {
    return b === EMPTY || (FLUID[b] === 1 && DENS[a] > DENS[b]);
  }

  rises(a, b) {
    return b === EMPTY || (FLUID[b] === 1 && b !== a && DENS[a] < DENS[b] && b !== FIRE && b !== BOLT);
  }

  fall(i, a) {
    const d = this.DN[i];
    if (d >= 0 && this.sinks(a, this.t[d])) {
      this.swap(i, d);
      return d;
    }
    return -1;
  }

  slide(i, a) {
    const { S, SD, DN, t } = this;
    const o = ri(S);
    for (let k = 0; k < S; k++) {
      const n = SD[i * S + ((o + k) % S)];
      if (n < 0 || !FLUID[t[n]]) continue;
      const d = DN[n];
      if (d >= 0 && this.sinks(a, t[d])) {
        this.swap(i, d);
        return d;
      }
    }
    return -1;
  }

  flow(i, a, steps) {
    const { S, SD, DN, t } = this;
    let cur = i;
    let s = ri(S);
    for (let k = 0; k < steps; k++) {
      const n = SD[cur * S + s];
      if (n < 0 || !(t[n] === EMPTY || (FLUID[t[n]] && DENS[t[n]] < DENS[a]))) {
        if (k > 0) break;
        s = ri(S);
        continue;
      }
      this.swap(cur, n);
      cur = n;
      const d = DN[cur];
      if (d >= 0 && this.sinks(a, t[d])) break;
    }
    return cur;
  }

  rise(i, a) {
    const u = this.UP[i];
    if (u < 0) return -2;
    if (this.rises(a, this.t[u])) {
      this.swap(i, u);
      return u;
    }
    // drift up and sideways
    const n = this.side(i);
    if (n >= 0) {
      const un = this.UP[n];
      if (un >= 0 && this.rises(a, this.t[un]) && FLUID[this.t[n]]) {
        this.swap(i, un);
        return un;
      }
      if (this.rises(a, this.t[n]) && rnd() < 0.5) {
        this.swap(i, n);
        return n;
      }
    }
    return -1;
  }

  // Set fire to cell j if it burns. Returns true if something caught.
  ignite(j) {
    const tj = this.t[j];
    const f = FLAM[tj];
    if (!f || rnd() > f) return false;
    if (tj === GUNPOWDER) this.pending.push([j, 3]);
    else if (tj === TNT) this.pending.push([j, 9]);
    else if (tj === GAS) this.pending.push([j, 2]);
    else if (tj === OIL) {
      this.set(j, FIRE, 40 + ri(30));
      return true;
    } else if (tj === VIRUS || CRITTER[tj]) {
      this.set(j, FIRE, 10 + ri(10));
      return true;
    } else {
      const e = EL[tj];
      this.set(j, EMBER, Math.min(250, e.burn + ri(e.burn)));
      this.v[j] = e.ash ? 1 : 0;
      return true;
    }
    this.t[j] = FIRE;
    this.m[j] = 10;
    return true;
  }

  // Warmth from fire, embers, lava or the heat brush reaching cell j. power 0..1.
  heat(j, power, src = -1) {
    const tj = this.t[j];
    switch (tj) {
      case WATER:
        if (rnd() < power * 0.5) this.set(j, STEAM, 60 + ri(60));
        return true;
      case SALTWATER:
        if (rnd() < power * 0.4) this.set(j, rnd() < 0.3 ? SALT : STEAM, 60 + ri(60));
        return true;
      case ICE:
      case SNOW:
        if (rnd() < power * 0.5) this.set(j, WATER);
        return true;
      case MUD:
        if (rnd() < power * 0.1) this.set(j, DIRT);
        return false;
      case SAND:
        if (rnd() < power * 0.03) this.set(j, GLASS);
        return false;
      case STONE:
        if (power > 1 && rnd() < 0.05) this.set(j, LAVA);
        return false;
      case HONEY:
        if (rnd() < power * 0.05) this.set(j, FIRE, 20);
        return false;
      default:
        if (FLAM[tj]) this.ignite(j);
        return false;
    }
  }

  chill(j, power) {
    const tj = this.t[j];
    if (tj === WATER || tj === SALTWATER) {
      if (rnd() < power) this.set(j, ICE, 0);
    } else if (tj === LAVA) {
      if (rnd() < power) this.set(j, STONE);
    } else if (tj === STEAM) {
      if (rnd() < power) this.set(j, WATER);
    } else if (tj === FIRE || tj === BOLT) {
      this.set(j, EMPTY);
    } else if (tj === EMBER) {
      this.set(j, this.v[j] ? ASH : EMPTY);
    } else if (tj === MUD) {
      if (rnd() < power * 0.3) this.set(j, ICE, 0);
    }
  }

  explode(i0, r) {
    const { t, UP, DN, SD, S } = this;
    const seen = new Map([[i0, 0]]);
    const q = [i0];
    for (let h = 0; h < q.length; h++) {
      const i = q[h];
      const d = seen.get(i);
      const ti = t[i];
      if (ti === METAL || ti === VOID || ti === CLONE) continue;
      if (i !== i0 && (ti === TNT || ti === GUNPOWDER || ti === GAS)) {
        this.pending.push([i, ti === TNT ? 9 : ti === GAS ? 2 : 3]);
        this.set(i, FIRE, 20);
      } else if (WET[ti] && ti !== MUD) {
        this.set(i, STEAM, 40 + ri(40));
      } else if (ti !== GLASS || rnd() < 0.5) {
        const inner = d < r * 0.6;
        if (inner || rnd() < 0.6) this.set(i, FIRE, 8 + ri(20));
        else if (ti === EMPTY || FLUID[ti]) this.set(i, SMOKE, 30 + ri(40));
        else if (rnd() < 0.5) this.set(i, ti === STONE || ti === GRAVEL ? GRAVEL : ASH);
      }
      if (d >= r) continue;
      const add = (j) => {
        if (j >= 0 && !seen.has(j)) {
          seen.set(j, d + 1);
          q.push(j);
        }
      };
      add(UP[i]);
      add(DN[i]);
      for (let s = 0; s < S; s++) add(SD[i * S + s]);
    }
  }

  // Fill empty cells around i (graph distance up to r) with type, each with probability p.
  sprout(i0, type, r, p, v) {
    const { t, UP, DN, SD, S } = this;
    const seen = new Map([[i0, 0]]);
    const q = [i0];
    for (let h = 0; h < q.length; h++) {
      const i = q[h];
      const d = seen.get(i);
      if (i !== i0 && t[i] === EMPTY && rnd() < p) {
        this.set(i, type);
        if (v !== undefined) this.v[i] = v;
      }
      if (d >= r) continue;
      for (const j of [UP[i], DN[i], SD[i * S], SD[i * S + 1], S > 2 ? SD[i * S + 2] : -1, S > 2 ? SD[i * S + 3] : -1]) {
        if (j >= 0 && !seen.has(j) && (t[j] === EMPTY || t[j] === LEAF)) {
          seen.set(j, d + 1);
          q.push(j);
        }
      }
    }
  }

  // Is something of `type` close to i? Checks a short random walk (cheap, probabilistic).
  near(i, test, steps = 4) {
    let cur = i;
    for (let k = 0; k < steps; k++) {
      cur = this.nb(cur);
      if (cur < 0) return false;
      if (test(this.t[cur])) return true;
    }
    return false;
  }

  step() {
    const { t, m, c, counts } = this;
    this.tick++;
    const tb = (this.tb = this.tick & 255);
    counts.fill(0);
    this.nFlowers = 0;
    const order = this.orders[this.tick & 1];
    const n = order.length;
    for (let k = 0; k < n; k++) {
      const i = order[k];
      const a = t[i];
      if (a === EMPTY) continue;
      counts[a]++;
      if (c[i] === tb) continue;
      this.update(i, a);
    }
    for (let h = 0; h < this.pending.length && h < 400; h++) {
      const [i, r] = this.pending[h];
      this.explode(i, r);
    }
    this.pending.length = 0;
    this.weatherStep();
  }

  weatherStep() {
    if (!this.spawnTop) return;
    const w = this.weather;
    if (w === 'clear') return;
    const rate = this.rainRate || 2;
    for (let k = 0; k < rate; k++) {
      const i = this.spawnTop();
      if (i < 0 || this.t[i] !== EMPTY) continue;
      if (w === 'snow') {
        if (rnd() < 0.5) this.set(i, SNOW);
      } else this.set(i, WATER);
    }
    if (w === 'storm' && rnd() < 0.006) {
      const i = this.spawnTop();
      if (i >= 0) this.set(i, LIGHTNING, 200);
    }
  }

  update(i, a) {
    const { t, m, v, UP, DN, S, SD } = this;
    switch (KIND[a]) {
      case 'powder':
        return this.powder(i, a);
      case 'liquid':
        return this.liquid(i, a);
      case 'gas':
        return this.gas(i, a);
      case 'cloud':
        return this.cloud(i);
      case 'bolt':
        return this.bolt(i);
      case 'plant':
        return this.plant(i, a);
      case 'critter':
        return this.critter(i, a);
      case 'solid':
        return this.solid(i, a);
    }
  }

  powder(i, a) {
    const { t, m } = this;
    // reactions first
    if (a === SALT || a === SEED || a === SAPLING || a === SNOW || a === DIRT || a === ASH) {
      const j = this.nb(i);
      if (j >= 0) {
        const tj = t[j];
        if (a === SALT) {
          if (tj === WATER && rnd() < 0.1) {
            this.set(j, SALTWATER);
            this.set(i, EMPTY);
            return;
          }
          if ((tj === ICE || tj === SNOW) && rnd() < 0.05) this.set(j, WATER);
        } else if (a === SNOW) {
          if ((tj === WATER || tj === SALTWATER) && rnd() < 0.02) {
            this.set(i, WATER);
            return;
          }
        } else if (a === DIRT) {
          if (tj === WATER && rnd() < 0.004) {
            this.set(i, MUD);
            this.set(j, EMPTY);
            return;
          }
        } else if (a === SEED || a === SAPLING) {
          if (this.germinate(i, a)) return;
        }
      }
    }
    const def = EL[a];
    if (def.slow && rnd() < def.slow) return;
    if (this.fall(i, a) >= 0) return;
    if (def.sticky && rnd() < def.sticky) return;
    this.slide(i, a);
  }

  germinate(i, a) {
    const { t, DN, m } = this;
    const d = DN[i];
    if (d < 0) return false;
    const below = t[d];
    if (!(below === DIRT || below === MUD || below === GRASS || (below === SAND && a === SEED))) return false;
    if (rnd() > 0.02) return false;
    // needs water nearby (or mud underneath), and some daylight
    const wet = below === MUD || this.near(i, (x) => WET[x] === 1, 6) || this.near(d, (x) => WET[x] === 1, 6);
    if ((!wet && rnd() > 0.12) || rnd() > 0.3 + this.light(i)) return false;
    if (a === SEED) {
      t[i] = STEM;
      m[i] = 5 + ri(12);
      this.v[i] = ri(256); // flower colour rides along the stem
    } else {
      t[i] = TRUNK;
      m[i] = 8 + ri(10);
    }
    return true;
  }

  liquid(i, a) {
    const { t, m } = this;
    const j = this.nb(i);
    if (j >= 0) {
      const tj = t[j];
      if (a === LAVA) {
        if (tj === WATER || tj === SALTWATER) {
          this.set(j, STEAM, 60 + ri(60));
          if (rnd() < 0.5) {
            this.set(i, STONE);
            return;
          }
        } else if (tj === ICE || tj === SNOW) {
          this.set(j, WATER);
          if (rnd() < 0.2) {
            this.set(i, STONE);
            return;
          }
        } else if (tj === EMPTY) {
          if (j === this.UP[i] && rnd() < 0.003) this.set(j, rnd() < 0.5 ? FIRE : SMOKE, 20);
          // lava open to the air slowly crusts over into stone
          if (rnd() < 0.0015) {
            this.set(i, STONE);
            return;
          }
        } else this.heat(j, 1);
      } else if (a === ACID) {
        if (!TOUGH[tj] && rnd() < 0.15) {
          this.set(j, rnd() < 0.2 ? SMOKE : EMPTY, 20);
          if (rnd() < 0.35) {
            this.set(i, EMPTY);
            return;
          }
        }
      } else if (a === WATER) {
        // sunshine slowly lifts water from open surfaces back into the sky
        if (tj === EMPTY && j === this.UP[i] && rnd() < 0.0002 * this.light(i)) {
          this.set(i, STEAM, 80 + ri(80));
          return;
        }
        if (tj === SALT && rnd() < 0.05) {
          this.set(i, SALTWATER);
          this.set(j, EMPTY);
        }
      } else if (a === MUD) {
        if (!this.near(i, (x) => x === WATER, 2) && rnd() < 0.002) {
          this.set(i, DIRT);
          return;
        }
      } else if (a === OIL) {
        if (tj === FIRE || tj === EMBER || tj === LAVA) this.ignite(i);
      }
    }
    const def = EL[a];
    if (this.fall(i, a) >= 0) return;
    if (this.slide(i, a) >= 0) return;
    if (def.visc && rnd() < def.visc) return;
    this.flow(i, a, def.flow);
  }

  gas(i, a) {
    const { t, m } = this;
    if (a === FIRE || a === BOLT) {
      if (m[i] === 0) {
        this.set(i, a === FIRE && rnd() < 0.25 ? SMOKE : EMPTY, 30 + ri(30));
        return;
      }
      m[i]--;
      // spread heat to two neighbours
      for (let k = 0; k < 2; k++) {
        const j = this.nb(i);
        if (j < 0) continue;
        const tj = t[j];
        if (tj === WATER || tj === SALTWATER) {
          this.heat(j, 0.6);
          this.set(i, STEAM, 40);
          return;
        }
        if (tj !== EMPTY && tj !== FIRE) this.heat(j, 0.8);
      }
      if (a === BOLT) return;
      if (rnd() < 0.5) this.rise(i, a);
      else {
        const n = this.side(i);
        if (n >= 0 && t[n] === EMPTY) this.swap(i, n);
      }
      return;
    }
    // steam, smoke, swamp gas
    if (a === STEAM || a === SMOKE) {
      if (m[i] > 0) m[i]--;
      if (m[i] === 0 && rnd() < 0.05) {
        this.set(i, a === STEAM && rnd() < 0.3 ? WATER : EMPTY);
        return;
      }
      if (a === STEAM) {
        const j = this.nb(i);
        if (j >= 0 && (t[j] === ICE || t[j] === SNOW) && rnd() < 0.2) {
          this.set(i, WATER);
          return;
        }
      }
    } else if (a === GAS) {
      const j = this.nb(i);
      if (j >= 0) {
        const tj = t[j];
        if (tj === FIRE || tj === EMBER || tj === LAVA || tj === BOLT) {
          this.pending.push([i, 2]);
          this.set(i, FIRE, 15);
          return;
        }
      }
    }
    if (rnd() < 0.15) return;
    const r = this.rise(i, a);
    if (r === -2) {
      // reached the sky: steam gathers into clouds, the rest drifts away
      if (a === STEAM && rnd() < 0.08) this.set(i, CLOUD, 1);
      else if (a !== STEAM && rnd() < 0.03) this.set(i, EMPTY);
      else {
        const n = this.side(i);
        if (n >= 0 && t[n] === EMPTY) this.swap(i, n);
      }
    }
  }

  cloud(i) {
    const { t, m, DN } = this;
    // drift sideways now and then
    if (rnd() < 0.08) {
      const n = this.side(i);
      if (n >= 0 && t[n] === EMPTY) this.swap(i, n);
      i = n >= 0 && t[n] === CLOUD ? n : i;
    }
    const d = DN[i];
    const snowy = this.weather === 'snow';
    if (m[i] > 0) {
      if (d >= 0 && t[d] === EMPTY && rnd() < 0.006) {
        this.set(d, snowy ? SNOW : WATER);
        m[i]--;
      }
    } else if (rnd() < 0.0004) {
      this.set(i, EMPTY); // rained out
      return;
    }
    if (this.weather === 'storm' && rnd() < 0.00008 && d >= 0 && t[d] === EMPTY) this.set(d, LIGHTNING, 200);
    // steam joining a cloud tops it up
    const j = this.nb(i);
    if (j >= 0 && t[j] === STEAM) {
      this.set(j, EMPTY);
      if (m[i] < 250) m[i] += 1;
    }
  }

  bolt(i) {
    const { t, m, DN } = this;
    // a lightning head races down several cells per tick, leaving a glowing trail
    let cur = i;
    for (let k = 0; k < 6; k++) {
      let nx = DN[cur];
      if (rnd() < 0.45) {
        const s = this.side(cur);
        if (s >= 0) nx = DN[s] >= 0 ? DN[s] : s;
      }
      if (nx < 0 || m[cur] === 0) {
        this.set(cur, FIRE, 6);
        return;
      }
      const tn = t[nx];
      if (tn === EMPTY || GASK[tn] || tn === BOLT) {
        const life = m[cur] - 1;
        this.set(nx, LIGHTNING, life);
        this.set(cur, BOLT, 3 + ri(3));
        cur = nx;
        continue;
      }
      // hit something
      this.set(cur, BOLT, 4);
      if (tn === METAL) {
        m[nx] = 10;
      } else if (tn === SAND) {
        this.sproutGlass(nx);
      } else if (WET[tn]) {
        this.explode(nx, 2);
      } else {
        this.heat(nx, 1);
        this.pending.push([cur, 1]);
      }
      return;
    }
  }

  sproutGlass(i0) {
    const { t } = this;
    let cur = i0;
    for (let k = 0; k < 10; k++) {
      if (cur >= 0 && t[cur] === SAND) this.set(cur, GLASS);
      cur = this.nb(cur);
      if (cur < 0) cur = i0;
    }
  }

  plant(i, a) {
    const { t, m, v, UP, DN } = this;
    const lit = this.light(i);
    if (a === STEM) {
      if (m[i] > 0 && rnd() < 0.03 * (0.2 + lit)) {
        const u = UP[i];
        if (m[i] === 1 || u < 0 || !(t[u] === EMPTY || t[u] === WATER)) {
          // bloom: a small flower head in this stem's colour
          if (u >= 0 && (t[u] === EMPTY || t[u] === WATER)) {
            this.set(u, FLOWER);
            v[u] = v[i];
            this.sprout(u, FLOWER, 1, 0.8, v[i]);
          }
          m[i] = 0;
          return;
        }
        // grow up, maybe leaning, maybe putting out a leaf
        let to = u;
        if (rnd() < 0.2) {
          const s = this.side(u);
          if (s >= 0 && t[s] === EMPTY) to = s;
        }
        const keep = v[i];
        const left = m[i] - 1;
        this.set(to, STEM, left);
        v[to] = keep;
        m[i] = 0;
        if (rnd() < 0.3) {
          const s = this.side(i);
          if (s >= 0 && t[s] === EMPTY) this.set(s, LEAF);
        }
      }
      if (DN[i] >= 0 && t[DN[i]] === EMPTY && !this.supported(i)) this.set(i, EMPTY);
      return;
    }
    if (a === TRUNK) {
      if (m[i] > 0 && rnd() < 0.02 * (0.2 + lit)) {
        const u = UP[i];
        if (m[i] === 1 || u < 0 || t[u] !== EMPTY) {
          this.sprout(i, LEAF, 3, 0.75);
          m[i] = 0;
          return;
        }
        this.set(u, TRUNK, m[i] - 1);
        m[i] = 0;
        if (m[u] < 6 && rnd() < 0.25) {
          // a branch
          const s = this.side(u);
          if (s >= 0 && t[s] === EMPTY) {
            this.set(s, TRUNK, 2);
          }
        }
      }
      return;
    }
    if (a === GRASS) {
      if (rnd() < 0.01 * (0.2 + lit)) {
        const s = this.side(i);
        if (s < 0) return;
        const wet = this.near(i, (x) => WET[x] === 1, 6);
        if (!wet && rnd() < 0.7) return;
        for (const c of [s, UP[s], DN[s]]) {
          if (c >= 0 && t[c] === EMPTY && DN[c] >= 0 && (t[DN[c]] === DIRT || t[DN[c]] === MUD)) {
            this.set(c, GRASS);
            break;
          }
        }
      }
      const d = DN[i];
      if (d >= 0 && t[d] === EMPTY) this.swap(i, d); // loose grass falls
      else if (UP[i] >= 0 && KIND[t[UP[i]]] === 'powder' && t[UP[i]] !== SNOW && rnd() < 0.01) this.set(i, DIRT); // buried
      return;
    }
    if (a === VINE) {
      if (m[i] > 1 && rnd() < 0.03 * (0.2 + lit)) {
        let to = DN[i];
        if (rnd() < 0.15) {
          const s = this.side(i);
          if (s >= 0) to = s;
        }
        if (to >= 0 && (t[to] === EMPTY || t[to] === WATER)) {
          this.set(to, VINE, m[i] - 1);
          m[i] = 1;
        }
      }
      return;
    }
    if (a === KELP) {
      const u = UP[i];
      if (m[i] > 1 && u >= 0 && (t[u] === WATER || t[u] === SALTWATER) && rnd() < 0.02) {
        this.set(u, KELP, m[i] - 1);
        m[i] = 1;
      }
      const d = DN[i];
      if (d >= 0 && FLUID[t[d]] && t[d] !== EMPTY && t[d] !== KELP) {
        // drifting kelp sinks till it roots
        if (rnd() < 0.3) this.swap(i, d);
      } else if (d >= 0 && t[d] === EMPTY) this.swap(i, d);
      if (!this.near(i, (x) => WET[x] === 1, 2) && rnd() < 0.01) this.set(i, ASH);
      return;
    }
    if (a === FLOWER) {
      if (this.nFlowers < this.flowers.length) this.flowers[this.nFlowers++] = i;
      return;
    }
    if (a === LEAF) {
      // leaves that lose all support fall
      if (rnd() < 0.002 && DN[i] >= 0 && t[DN[i]] === EMPTY && !this.supported(i)) this.set(i, EMPTY);
    }
  }

  supported(i) {
    const { t, S, SD, DN, UP } = this;
    if (DN[i] >= 0 && t[DN[i]] !== EMPTY) return true;
    for (let s = 0; s < S; s++) {
      const n = SD[i * S + s];
      if (n >= 0 && t[n] !== EMPTY && !FLUID[t[n]]) return true;
    }
    return UP[i] >= 0 && t[UP[i]] !== EMPTY && !FLUID[t[UP[i]]];
  }

  solid(i, a) {
    const { t, m, v } = this;
    switch (a) {
      case EMBER: {
        if (m[i] === 0) {
          this.set(i, v[i] === 1 ? ASH : rnd() < 0.3 ? SMOKE : EMPTY, 30);
          return;
        }
        m[i]--;
        const u = this.UP[i];
        if (u >= 0 && t[u] === EMPTY && rnd() < 0.35) this.set(u, FIRE, 6 + ri(12));
        const j = this.nb(i);
        if (j >= 0) {
          const tj = t[j];
          if (WET[tj] && tj !== MUD) {
            this.set(j, STEAM, 40);
            this.set(i, v[i] === 1 ? ASH : EMPTY);
            return;
          }
          this.heat(j, 0.7);
        }
        return;
      }
      case ICE: {
        // spreads into water a little (m = how much spreading is left)
        const j = this.nb(i);
        if (j < 0) return;
        const tj = t[j];
        if ((tj === WATER || (tj === SALTWATER && rnd() < 0.3)) && m[i] > 0 && rnd() < 0.01) {
          this.set(j, ICE, m[i] - 1);
        } else if (tj === STEAM && rnd() < 0.2) this.set(j, WATER);
        return;
      }
      case METAL: {
        if (m[i] > 0) {
          if (m[i] === 10) {
            const { S, SD, UP, DN } = this;
            for (const n of [UP[i], DN[i], SD[i * S], SD[i * S + 1], S > 2 ? SD[i * S + 2] : -1, S > 2 ? SD[i * S + 3] : -1]) {
              if (n < 0) continue;
              if (t[n] === METAL && m[n] === 0) {
                m[n] = 11; // becomes 10 next tick (it may not have run yet this tick)
              } else if (t[n] !== METAL) this.heat(n, 0.4);
            }
          }
          m[i]--;
        }
        return;
      }
      case CLONE: {
        const j = this.nb(i);
        if (j < 0) return;
        const tj = t[j];
        if (m[i] === 0) {
          if (tj !== EMPTY && tj !== CLONE && tj !== VOID && tj !== BOLT) m[i] = tj;
        } else if (tj === EMPTY && rnd() < 0.25) this.place(j, m[i]);
        else if (tj === m[i] && LIQ[tj] && rnd() < 0.15) {
          // a liquid spring under pressure: push up through its own liquid to the surface
          let cur = j;
          for (let k = 0; k < 250 && cur >= 0 && t[cur] === tj; k++) cur = this.UP[cur];
          if (cur >= 0 && (t[cur] === EMPTY || (tj === LAVA && (t[cur] === STONE || t[cur] === ASH || t[cur] === GRAVEL)))) this.place(cur, tj);
        }
        return;
      }
      case VOID: {
        const j = this.nb(i);
        if (j >= 0 && t[j] !== EMPTY && t[j] !== VOID && t[j] !== CLONE && t[j] !== METAL) this.set(j, EMPTY);
        return;
      }
      case VIRUS: {
        if (m[i] < 255) m[i]++;
        if (m[i] > 140 + (v[i] & 63)) {
          this.set(i, rnd() < 0.5 ? EMPTY : ASH);
          return;
        }
        if (m[i] > 60) return;
        const j = this.nb(i);
        if (j >= 0 && !TOUGH[t[j]] && t[j] !== VIRUS && t[j] !== FIRE && rnd() < 0.12) this.set(j, VIRUS, 0);
        return;
      }
      case STONE:
      case GLASS:
      case WOOD:
      case TNT:
        return;
    }
  }

  // Creatures ---------------------------------------------------------------------------------------------------
  critter(i, a) {
    switch (a) {
      case ANT:
        return this.ant(i);
      case WORM:
        return this.worm(i);
      case BEE:
        return this.bee(i);
      case FISH:
        return this.fish(i);
      case FIREFLY:
        return this.firefly(i);
    }
  }

  // ant m: bits 0-1 heading (side index), bit 2 carrying, bit 3 carrying sand (else soil), bits 4-7 time in water
  ant(i) {
    const { t, m, S, SD, UP, DN } = this;
    let mm = m[i];
    const d = DN[i];
    const under = d >= 0 ? t[d] : STONE;
    if (LIQ[under] || WET[t[UP[i] >= 0 ? UP[i] : i]]) {
      // drowning: try to swim up
      const wet = (mm >> 4) + 1;
      if (wet > 14) {
        this.set(i, EMPTY);
        return;
      }
      m[i] = (mm & 15) | (wet << 4);
      const u = UP[i];
      if (u >= 0 && rnd() < 0.5 && (t[u] === EMPTY || LIQ[t[u]])) this.swap(i, u);
      return;
    }
    if (under === EMPTY || GASK[under]) {
      this.swap(i, d);
      return;
    }
    if (rnd() < 0.4) return; // ants pause
    let dir = (mm & 3) % S;
    if (dir >= S) dir = 0;
    const carrying = mm & 4;
    // eat
    const j = this.nb(i);
    if (j >= 0) {
      const tj = t[j];
      if ((tj === HONEY || tj === SEED || (tj === LEAF && rnd() < 0.2)) && rnd() < 0.05) {
        this.set(j, EMPTY);
        if (tj === HONEY && this.counts[ANT] < 500 && rnd() < 0.4) {
          const e = this.side(i);
          if (e >= 0 && t[e] === EMPTY) this.set(e, ANT, ri(S));
        }
      }
    }
    // drop what we carry once we're out in the open
    if (carrying && UP[i] >= 0 && t[UP[i]] === EMPTY && rnd() < 0.2) {
      const s = SD[i * S + ((dir + 1) % S)];
      const spot = s >= 0 && t[s] === EMPTY ? s : UP[i];
      this.set(spot, mm & 8 ? SAND : DIRT);
      mm &= ~12;
    }
    const n = SD[i * S + dir];
    if (n < 0) {
      dir = ri(S);
    } else {
      const tn = t[n];
      if (tn === EMPTY) {
        this.swap(i, n);
        i = n;
      } else if ((tn === DIRT || tn === SAND || tn === MUD) && !carrying && rnd() < 0.35) {
        // dig: pick the grain up and step into the hole
        mm |= 4 | (tn === SAND ? 8 : 0);
        this.set(n, EMPTY);
        this.swap(i, n);
        i = n;
      } else {
        // climb a step, or turn around
        const un = UP[n];
        const ui = UP[i];
        if (un >= 0 && ui >= 0 && t[un] === EMPTY && t[ui] === EMPTY && rnd() < 0.7) {
          this.swap(i, un);
          i = un;
        } else if (!carrying && d >= 0 && (under === DIRT || under === SAND) && rnd() < 0.15) {
          mm |= 4 | (under === SAND ? 8 : 0);
          this.set(d, EMPTY);
          this.swap(i, d);
          i = d;
        } else dir = ri(S);
      }
    }
    if (rnd() < 0.03) dir = ri(S);
    m[i] = (mm & ~3 & 15) | (dir & 3);
  }

  worm(i) {
    const { t, m, DN } = this;
    const d = DN[i];
    if (d >= 0 && (t[d] === EMPTY || GASK[t[d]])) {
      this.swap(i, d);
      return;
    }
    if (rnd() < 0.6) return;
    const j = this.nb(i);
    if (j < 0) return;
    const tj = t[j];
    if (tj === SAND && rnd() < 0.01) this.set(j, DIRT);
    else if (tj === ASH && rnd() < 0.1) this.set(j, DIRT);
    else if (tj === DIRT || tj === MUD || tj === SAND || tj === ASH) {
      this.swap(i, j); // burrow: soil slides in behind
    } else if (tj === EMPTY && j !== this.UP[i] && rnd() < 0.3) this.swap(i, j);
  }

  // bee m: bit 0 carrying pollen; v = bee id, used to pick a flower to head for
  bee(i) {
    const { t, m, v, S, SD, UP, DN, pos } = this;
    // water and fire end a bee
    const j = this.nb(i);
    if (j >= 0) {
      const tj = t[j];
      if (tj === FLOWER && !(m[i] & 1) && rnd() < 0.3) m[i] |= 1;
      if (WET[tj] && rnd() < 0.3) {
        this.set(i, EMPTY);
        return;
      }
    }
    if (rnd() < 0.15) return;
    const pollen = m[i] & 1;
    if (pollen) {
      const d = DN[i];
      if (d >= 0 && t[d] === EMPTY) {
        if (rnd() < 0.008) {
          this.set(d, SEED);
          m[i] &= ~1;
        } else if (rnd() < 0.003) this.set(d, HONEY);
      }
    }
    // choose a move: toward a flower if not carrying, otherwise wander
    let best = -1;
    let bestScore = 1e9;
    const cand = [UP[i], DN[i]];
    for (let s = 0; s < S; s++) cand.push(SD[i * S + s]);
    let tx = 0, ty = 0, tz = 0, haveTarget = false;
    if (!pollen && this.nFlowers > 0) {
      const f = this.flowers[(v[i] * 131 + (this.tick >> 7)) % this.nFlowers];
      tx = pos[f * 3]; ty = pos[f * 3 + 1]; tz = pos[f * 3 + 2];
      haveTarget = true;
    }
    for (const c of cand) {
      if (c < 0 || t[c] !== EMPTY) continue;
      let score = rnd() * (haveTarget ? 1.5 : 10);
      if (haveTarget) {
        const dx = pos[c * 3] - tx, dy = pos[c * 3 + 1] - ty, dz = pos[c * 3 + 2] - tz;
        score += Math.sqrt(dx * dx + dy * dy + dz * dz);
      }
      if (c === UP[i] && this.UP[c] < 0) score += 5; // don't stick to the sky
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (best >= 0) this.swap(i, best);
  }

  // fish m: heading in bits 0-1, out-of-water time in bits 2-7
  fish(i) {
    const { t, m, S, SD, UP, DN } = this;
    const isW = (x) => x === WATER || x === SALTWATER;
    let mm = m[i];
    const inWater = isW(t[UP[i] >= 0 ? UP[i] : i]) || isW(t[DN[i] >= 0 ? DN[i] : i]) || isW(t[SD[i * S] >= 0 ? SD[i * S] : i]) || isW(t[SD[i * S + 1] >= 0 ? SD[i * S + 1] : i]);
    if (!inWater) {
      const d = DN[i];
      if (d >= 0 && (t[d] === EMPTY || GASK[t[d]])) {
        this.swap(i, d);
        return;
      }
      const dry = (mm >> 2) + 1;
      if (dry > 50) {
        this.set(i, EMPTY);
        return;
      }
      m[i] = (mm & 3) | (dry << 2);
      // flop
      if (rnd() < 0.1) {
        const s = this.side(i);
        if (s >= 0 && (t[s] === EMPTY || isW(t[s]))) this.swap(i, s);
      }
      return;
    }
    mm &= 3;
    if (rnd() < 0.35) {
      m[i] = mm;
      return;
    }
    // eat and breed
    const j = this.nb(i);
    if (j >= 0) {
      const tj = t[j];
      if ((tj === KELP || tj === SEED) && rnd() < 0.01) this.set(j, WATER);
      if (tj === FISH && rnd() < 0.004 && this.counts[FISH] < 250) {
        const k = this.nb(i);
        if (k >= 0 && isW(t[k])) this.set(k, FISH, ri(S));
      }
    }
    let dir = mm % S;
    let to = SD[i * S + dir];
    const r = rnd();
    if (r < 0.15) to = UP[i];
    else if (r < 0.3) to = DN[i];
    if (to >= 0 && isW(t[to])) this.swap(i, to), (i = to);
    else dir = ri(S);
    if (rnd() < 0.05) dir = ri(S);
    m[i] = dir & 3;
  }

  firefly(i) {
    const { t, UP } = this;
    if (rnd() < 0.5) return;
    const j = this.nb(i);
    if (j < 0) return;
    if (WET[t[j]] && rnd() < 0.2) {
      this.set(i, EMPTY);
      return;
    }
    if (t[j] === EMPTY && !(j === UP[i] && UP[j] < 0)) this.swap(i, j);
  }
}

// Build a flat world W x H. Cell i = y * W + x, y = 0 is the top row.
export function makeFlat(W, H) {
  const n = W * H;
  const UP = new Int32Array(n), DN = new Int32Array(n), SD = new Int32Array(n * 2);
  const pos = new Float32Array(n * 3);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      UP[i] = y > 0 ? i - W : -1;
      DN[i] = y < H - 1 ? i + W : -1;
      SD[i * 2] = x > 0 ? i - 1 : -1;
      SD[i * 2 + 1] = x < W - 1 ? i + 1 : -1;
      pos[i * 3] = x;
      pos[i * 3 + 1] = -y;
    }
  const a = new Int32Array(n), b = new Int32Array(n);
  let k = 0;
  for (let y = H - 1; y >= 0; y--) {
    for (let x = 0; x < W; x++) {
      a[k] = y * W + x;
      b[k] = y * W + (W - 1 - x);
      k++;
    }
  }
  const w = new World({ n, S: 2, UP, DN, SD, orders: [a, b], pos, kind: 'flat' });
  w.W = W;
  w.H = H;
  w.spawnTop = () => ri(W);
  w.rainRate = Math.max(1, Math.round(W / 60));
  return w;
}
