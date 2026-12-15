// The flat world: a falling-sand box drawn pixel by pixel over a sky that turns from day to night.
import { EL, T, NT, KINDS, makeFlat } from './engine.js';

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const pack = (r, g, b, a = 255) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
const mix = (a, b, k) => a.map((x, i) => Math.round(x + (b[i] - x) * k));

// palette: 8 shades per element (variants and a little brightness jitter)
const PAL = new Uint32Array(NT * 8);
const RGB = [];
EL.forEach((e) => {
  RGB[e.id] = e.cols.map(hex);
  for (let k = 0; k < 8; k++) {
    const c = RGB[e.id][k % e.cols.length];
    const j = 1 + ((k * 37) % 7 - 3) * 0.025;
    PAL[e.id * 8 + k] = pack(...c.map((x) => Math.max(0, Math.min(255, Math.round(x * j)))), e.alpha);
  }
});
const GLOW = Float32Array.from(EL, (e) => e.glow || 0);
// what people wear in each age
const CLOTH_HEX = [
  ['#8a5a3a', '#6e4a2e', '#a07050'],
  ['#c8a060', '#a88050', '#d8b878'],
  ['#7a8a4a', '#5a6a3a', '#9a7a4a'],
  ['#3a5aa8', '#a83a3a', '#5a8a3a'],
  ['#2a2a34', '#4a4a5a', '#6a4a3a'],
  ['#2a5ab8', '#d8d8d0', '#c83a3a'],
  ['#1e1e24', '#e8e8ec', '#3aa8c8'],
];
const CLOTH = CLOTH_HEX.map((a) => a.map((h) => pack(...hex(h))));
const SKIN = ['#f1c9a5', '#d9a273', '#a86e46', '#6e4529'];
const LEGS = ['#5a3a22', '#7a5a34', '#4a4a3a', '#2a2a4a', '#1e1e28', '#2a3a5a', '#3a3a44'];
const CRIT = KINDS.CRITTER;
// animals drawn as little sprites on top: [width, height] in sprite pixels
const CRIT_SIZE = { [T.DEER]: [4, 3], [T.WOLF]: [4, 2], [T.RABBIT]: [2, 2], [T.BIRD]: [3, 1], [T.FROG]: [2, 1], [T.FISH]: [3, 2] };

export class Flat {
  constructor(canvas, W, H) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.resize(W, H);
    this.stars = Array.from({ length: 70 }, () => [Math.random(), Math.random() * 0.75, Math.random()]);
    this.time = 0.3; // time of day 0..1 (0.25 sunrise .. 0.75 sunset)
  }

  resize(W, H) {
    const old = this.world;
    this.W = W;
    this.H = H;
    this.world = makeFlat(W, H);
    if (old) this.world.weather = old.weather;
    this.grid = new OffscreenOrCanvas(W, H);
    this.glow = new OffscreenOrCanvas(W, H);
    this.glowSmall = new OffscreenOrCanvas(Math.max(8, W >> 2), Math.max(8, H >> 2));
    this.img = this.grid.ctx.createImageData(W, H);
    this.px = new Uint32Array(this.img.data.buffer);
    this.gimg = this.glow.ctx.createImageData(W, H);
    this.gpx = new Uint32Array(this.gimg.data.buffer);
  }

  sunLevel() {
    // 1 at noon, 0 at night, smooth around dawn and dusk
    const s = Math.sin((this.time - 0.25) * Math.PI * 2);
    return Math.max(0, Math.min(1, s * 2.2 + 0.35));
  }

  draw() {
    const { ctx, canvas, W, H, world } = this;
    const cw = canvas.width, ch = canvas.height;
    const sun = this.sunLevel();
    world.sun = sun;
    // sky
    const dusk = Math.max(0, 1 - Math.abs(sun - 0.45) * 3);
    const top = mix(mix(hex('#060823'), hex('#4a9fea'), sun), hex('#3b2f6b'), dusk * 0.5);
    const bot = mix(mix(hex('#1a1c4a'), hex('#bfe3ff'), sun), hex('#ff9a6a'), dusk * 0.7);
    const g = ctx.createLinearGradient(0, 0, 0, ch);
    g.addColorStop(0, `rgb(${top})`);
    g.addColorStop(1, `rgb(${bot})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, cw, ch);
    // stars
    if (sun < 0.6) {
      ctx.fillStyle = '#fff';
      const s = Math.max(1, Math.round(cw / W));
      for (const [x, y, p] of this.stars) {
        ctx.globalAlpha = (0.6 - sun) * (0.5 + 0.5 * Math.sin(this.time * 400 + p * 50));
        ctx.fillRect(Math.round(x * cw), Math.round(y * ch), s, s);
      }
      ctx.globalAlpha = 1;
    }
    // sun or moon on an arc
    const day = this.time > 0.2 && this.time < 0.8;
    const a = day ? (this.time - 0.2) / 0.6 : ((this.time + 0.2) % 1) / 0.6;
    const bx = cw * (0.1 + 0.8 * a), by = ch * (0.55 - 0.45 * Math.sin(a * Math.PI));
    const r = Math.max(6, cw * 0.035);
    ctx.fillStyle = day ? '#fff4c2' : '#e8ecff';
    ctx.shadowColor = day ? '#ffd76a' : '#9fb2ff';
    ctx.shadowBlur = r * 1.6;
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // cells
    const { t, m, v } = world;
    const era = world.civ.era;
    const px = this.px, gpx = this.gpx;
    const tick = world.tick;
    const night = 1 - sun;
    const n = W * H;
    let glowing = 0;
    const crit = this.crit || (this.crit = []);
    crit.length = 0;
    for (let i = 0; i < n; i++) {
      const a = t[i];
      if (CRIT[a] && a !== T.FIREFLY && crit.length < 4000) crit.push(i);
      if (a === 0) {
        px[i] = 0;
        gpx[i] = 0;
        continue;
      }
      let col;
      const vv = v[i];
      switch (a) {
        case T.FIRE: {
          const life = m[i];
          const k = life > 22 ? 0 : life > 12 ? 1 : life > 5 ? 2 : 3;
          col = PAL[a * 8 + ((k + (Math.random() < 0.3 ? 1 : 0)) & 3)];
          break;
        }
        case T.EMBER:
          col = PAL[a * 8 + ((Math.random() * 3) | 0)];
          break;
        case T.LAVA:
          col = PAL[a * 8 + ((vv + (tick >> 3)) & 7)];
          break;
        case T.WATER:
        case T.SALTWATER: {
          const u = i - W;
          col = u >= 0 && t[u] === 0 ? pack(...mix(RGB[a][0], [220, 240, 255], 0.35), 220) : PAL[a * 8 + (vv & 7)];
          break;
        }
        case T.FIREFLY: {
          const on = (tick + vv * 7) % 70 < 25;
          col = on ? PAL[a * 8] : pack(70, 80, 30);
          break;
        }
        case T.BEE:
          col = (tick + vv) % 10 < 2 ? PAL[a * 8 + 1] : PAL[a * 8];
          break;
        case T.ANT:
          col = PAL[a * 8 + (vv < 40 ? 2 : vv & 1)];
          break;
        case T.FISH:
          col = PAL[a * 8 + (vv & 3)];
          break;
        case T.METAL:
          col = m[i] > 0 ? pack(200, 240, 255) : PAL[a * 8 + (vv & 7)];
          break;
        case T.TNT:
          col = (i % W) % 4 === 0 ? pack(250, 230, 210) : PAL[a * 8 + (vv & 7)];
          break;
        case T.PERSON:
          col = CLOTH[era][vv % 3];
          break;
        case T.CROP:
          col = m[i] >= 250 ? PAL[a * 8 + 1] : m[i] >= 125 ? pack(...mix(RGB[a][0], RGB[a][1], 0.5)) : PAL[a * 8];
          break;
        case T.BUSH:
          col = m[i] >= 200 && vv & 1 ? pack(224, 48, 74) : PAL[a * 8 + (vv & 7)];
          break;
        case T.CAMPFIRE:
          col = PAL[a * 8 + ((Math.random() * 3) | 0)];
          break;
        case T.FLOWER:
        case T.CORAL:
          col = pack(...RGB[a][vv % RGB[a].length]);
          break;
        case T.GRASS: {
          const u = i - W;
          col = u >= 0 && t[u] === 0 ? pack(...mix(RGB[a][vv & 3], [200, 255, 140], 0.25)) : PAL[a * 8 + (vv & 7)];
          break;
        }
        case T.VIRUS:
          col = PAL[a * 8 + ((vv + (tick >> 2)) % 3)];
          break;
        default:
          col = PAL[a * 8 + (vv & 7)];
      }
      px[i] = col;
      const gl = GLOW[a] * (a === T.FIREFLY ? night + 0.2 : 1);
      if (gl > 0 && !(a === T.FIREFLY && (tick + vv * 7) % 70 >= 25)) {
        gpx[i] = col;
        glowing++;
      } else gpx[i] = 0;
    }
    this.grid.ctx.putImageData(this.img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.grid.el, 0, 0, cw, ch);
    // glow: shrink the glowing pixels and stretch them back with smoothing, added on top
    if (glowing) {
      this.glow.ctx.putImageData(this.gimg, 0, 0);
      const gs = this.glowSmall;
      gs.ctx.clearRect(0, 0, gs.el.width, gs.el.height);
      gs.ctx.imageSmoothingEnabled = true;
      gs.ctx.drawImage(this.glow.el, 0, 0, gs.el.width, gs.el.height);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.imageSmoothingEnabled = true;
      ctx.globalAlpha = 0.55 + night * 0.4;
      ctx.drawImage(gs.el, 0, 0, cw, ch);
      ctx.globalAlpha = 0.35;
      ctx.drawImage(this.glow.el, 0, 0, cw, ch);
      ctx.restore();
    }
    // night tint over the cells so glowing things stand out
    if (night > 0.05) {
      ctx.fillStyle = `rgba(10,12,40,${night * 0.35})`;
      ctx.fillRect(0, 0, cw, ch);
    }
    // people and animals are smaller than a screen pixel at fine sizes: draw them as little figures on top
    const cell = cw / W;
    const sp = Math.max(1, Math.round(cell * 1.3)); // one sprite pixel
    for (const i of crit) {
      const a = t[i];
      const x = (i % W) * cell + cell / 2, y = ((i / W) | 0) * cell + cell; // bottom middle of the cell
      if (a === T.PERSON) {
        const vv = v[i], carry = (m[i] >> 2) & 7;
        const X = Math.round(x - sp * 1.5), Y = Math.round(y - sp * 7);
        ctx.fillStyle = '#1a1220';
        ctx.fillRect(X - 1, Y - 1, sp * 3 + 2, sp * 7 + 2);
        ctx.fillStyle = SKIN[(vv >> 2) & 3];
        ctx.fillRect(X + sp, Y, sp, sp * 2);
        ctx.fillStyle = CLOTH_HEX[era][vv % 3];
        ctx.fillRect(X, Y + sp * 2, sp * 3, sp * 3);
        ctx.fillStyle = LEGS[era];
        ctx.fillRect(X, Y + sp * 5, sp, sp * 2);
        ctx.fillRect(X + sp * 2, Y + sp * 5, sp, sp * 2);
        if (carry) {
          ctx.fillStyle = '#c8a060';
          ctx.fillRect(X + sp * 3, Y + sp * 2, sp, sp);
        }
      } else {
        const [w0, h0] = CRIT_SIZE[a] || [1, 1];
        const c = RGB[a][0];
        const X = Math.round(x - (sp * w0) / 2), Y = Math.round(y - sp * h0);
        ctx.fillStyle = 'rgba(20,14,24,.85)';
        ctx.fillRect(X - 1, Y - 1, sp * w0 + 2, sp * h0 + 2);
        ctx.fillStyle = `rgb(${c})`;
        ctx.fillRect(X, Y, sp * w0, sp * h0);
      }
    }
  }

  cellAt(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    const x = Math.floor(((clientX - r.left) / r.width) * this.W);
    const y = Math.floor(((clientY - r.top) / r.height) * this.H);
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return null;
    return { x, y };
  }

  // Paint a disc of radius r (cells) at x, y.
  paint(x, y, type, r, tool) {
    const { world, W, H } = this;
    const { t } = world;
    if (type === T.LIGHTNING) {
      // strike from the sky above the finger
      let yy = 0;
      while (yy < y && t[yy * W + x] !== 0 && !KINDS_GAS(t[yy * W + x])) yy++;
      world.place(yy * W + x, T.LIGHTNING);
      return;
    }
    const kind = tool ? tool : EL[type].kind;
    const rate =
      tool ? 1
      : type === T.PERSON ? 0.01
      : kind === 'critter' ? 0.03
      : kind === 'powder' ? 0.45
      : kind === 'liquid' ? 0.7
      : kind === 'gas' ? 0.5
      : kind === 'cloud' ? 0.7
      : type === T.SEED || type === T.SAPLING ? 0.15
      : 1;
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r + r * 0.6) continue;
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        if (Math.random() > rate) continue;
        const i = yy * W + xx;
        const ti = t[i];
        if (tool === 'erase') {
          if (ti) world.set(i, 0);
        } else if (tool === 'heat') {
          if (ti) world.heat(i, 2);
        } else if (tool === 'cool') {
          if (ti) world.chill(i, 1);
        } else if (ti === 0 || (kind === 'solid' && KINDS_FLUID(ti)) || (kind === 'plant' && KINDS_FLUID(ti))) {
          world.place(i, type);
        }
      }
  }

  scene(name) {
    const w = this.world;
    w.clear();
    w.weather = name === 'winter' ? 'snow' : 'clear';
    (SCENES[name] || SCENES.garden)(w, this.W, this.H);
  }
}

const KINDS_FLUID = (x) => x === 0 || EL[x].kind === 'liquid' || EL[x].kind === 'gas';
const KINDS_GAS = (x) => EL[x].kind === 'gas' || EL[x].kind === 'cloud';

function OffscreenOrCanvas(w, h) {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  this.el = el;
  this.ctx = el.getContext('2d');
}

// Scenes -------------------------------------------------------------------------------------------------------
const R = Math.random;
function helpers(w, W, H) {
  const put = (x, y, type) => {
    x = Math.round(x);
    y = Math.round(y);
    if (x >= 0 && y >= 0 && x < W && y < H) w.place(y * W + x, type);
  };
  const get = (x, y) => (x >= 0 && y >= 0 && x < W && y < H ? w.t[y * W + x] : -1);
  const rect = (x0, y0, x1, y1, type, p = 1) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (R() < p) put(x, y, type);
  };
  // ground height per column from a few sine waves
  const hill = (fn) => Array.from({ length: W }, (_, x) => Math.round(fn(x / W)));
  const topOf = (x) => {
    for (let y = 0; y < H; y++) if (get(x, y) !== 0 && EL[get(x, y)].kind !== 'liquid') return y;
    return H;
  };
  return { put, get, rect, hill, topOf };
}

const SCENES = {
  empty() {},
  garden(w, W, H) {
    const { put, rect, hill, topOf } = helpers(w, W, H);
    const ground = hill((u) => H * (0.72 - 0.16 * Math.cos(u * Math.PI * 2) + 0.03 * Math.sin(u * 17)));
    const pondY = Math.round(H * 0.74);
    for (let x = 0; x < W; x++) {
      const g = ground[x];
      for (let y = g; y < H; y++) {
        const d = y - g;
        put(x, y, y > H - 6 ? T.STONE : d < 7 && g < pondY - 2 ? T.DIRT : d < 3 ? T.SAND : y > H * 0.9 ? T.STONE : T.SAND);
      }
      for (let y = g - 1; y >= pondY; y--) put(x, y, T.WATER);
      if (g < pondY - 2) {
        put(x, g - 1, T.GRASS);
        if (R() < 0.12) put(x, g - 2, T.SEED);
        else if (R() < 0.03) put(x, g - 2, T.SAPLING);
        else if (R() < 0.03) put(x, g - 2, T.BUSH);
        else if (R() < 0.006) put(x, g - 2, T.RABBIT);
        else if (R() < 0.002) put(x, g - 2, T.DEER);
        if (R() < 0.04) put(x, g + 3, T.WORM);
      }
    }
    for (let k = 0; k < 6; k++) put(W * 0.35 + R() * W * 0.3, pondY + 3 + R() * 6, T.FISH);
    for (let k = 0; k < 4; k++) put(R() * W, H * 0.3 + R() * H * 0.2, T.BEE);
    for (let x = W * 0.42; x < W * 0.58; x++) put(x, ground[Math.round(x)] - 1, T.KELP);
    rect(Math.round(W * 0.15), Math.round(H * 0.1), Math.round(W * 0.35), Math.round(H * 0.13), T.CLOUD, 0.8);
    rect(Math.round(W * 0.62), Math.round(H * 0.16), Math.round(W * 0.78), Math.round(H * 0.19), T.CLOUD, 0.8);
  },
  village(w, W, H) {
    SCENES.garden(w, W, H);
    const { put, get } = helpers(w, W, H);
    // a band of people on the left hill, with some clay by the water and a rock outcrop holding ore and coal
    for (let k = 0; k < 10; k++) {
      const x = Math.round(W * (0.08 + R() * 0.2));
      let y = 0;
      while (y < H - 1 && get(x, y + 1) === 0) y++;
      put(x, y - 1, T.PERSON);
    }
    for (let x = Math.round(W * 0.3); x < W * 0.38; x++)
      for (let y = Math.round(H * 0.7); y < H * 0.76; y++) if (get(x, y) === T.SAND) put(x, y, T.CLAY);
    for (let x = Math.round(W * 0.8); x < W * 0.95; x++)
      for (let y = Math.round(H * 0.6); y < H * 0.68; y++) put(x, y, R() < 0.15 ? T.ORE : R() < 0.15 ? T.COAL : T.STONE);
  },
  volcano(w, W, H) {
    const { put, rect, hill } = helpers(w, W, H);
    const ground = hill((u) => H * (0.95 - 0.55 * Math.exp(-((u - 0.5) ** 2) * 22) - 0.05 * Math.sin(u * 9)));
    for (let x = 0; x < W; x++) {
      for (let y = ground[x]; y < H; y++) put(x, y, y - ground[x] < 3 && ground[x] > H * 0.75 ? T.DIRT : T.STONE);
      if (ground[x] > H * 0.8) {
        put(x, ground[x] - 1, T.GRASS);
        if (R() < 0.03) put(x, ground[x] - 2, T.SAPLING);
      }
    }
    // magma chamber and a pipe up to the crater
    const cx = W / 2;
    for (let y = Math.round(H * 0.42); y < H - 4; y++) {
      const half = y > H * 0.75 ? W * 0.14 : 2 + (y - H * 0.42) * 0.03;
      for (let x = cx - half; x < cx + half; x++) put(x, y, T.LAVA);
    }
    rect(Math.round(cx - W * 0.06), Math.round(H * 0.36), Math.round(cx + W * 0.06), Math.round(H * 0.42), T.EMPTY);
    // a lava spring deep in the chamber keeps the volcano erupting
    for (const dx of [-1, 0]) {
      const i = (H - 6) * W + Math.round(cx + dx);
      w.set(i, T.CLONE, T.LAVA);
    }
    rect(0, Math.round(H * 0.05), W, Math.round(H * 0.09), T.CLOUD, 0.4);
    rect(Math.round(cx - 6), Math.round(H * 0.25), Math.round(cx + 6), Math.round(H * 0.33), T.SMOKE, 0.3);
    // a lake on the right that the lava will meet
    for (let x = Math.round(W * 0.82); x < W; x++) for (let y = ground[x] - 4; y < ground[x]; y++) put(x, y, T.WATER);
  },
  aquarium(w, W, H) {
    const { put, rect, hill } = helpers(w, W, H);
    rect(0, 0, 2, H, T.GLASS);
    rect(W - 2, 0, W, H, T.GLASS);
    const ground = hill((u) => H * (0.86 - 0.04 * Math.sin(u * 7) - 0.03 * Math.sin(u * 19)));
    for (let x = 2; x < W - 2; x++) {
      for (let y = ground[x]; y < H; y++) put(x, y, y - ground[x] < 2 && R() < 0.4 ? T.GRAVEL : T.SAND);
      for (let y = Math.round(H * 0.18); y < ground[x]; y++) put(x, y, T.SALTWATER);
      if (R() < 0.12) put(x, ground[x] - 1, T.KELP);
    }
    rect(Math.round(W * 0.6), Math.round(H * 0.78), Math.round(W * 0.8), Math.round(H * 0.8), T.WOOD);
    for (let k = 0; k < 18; k++) put(4 + R() * (W - 8), H * 0.25 + R() * H * 0.5, T.FISH);
    rect(Math.round(W * 0.25), Math.round(H * 0.85), Math.round(W * 0.35), Math.round(H * 0.87), T.STONE);
  },
  winter(w, W, H) {
    const { put, rect, hill } = helpers(w, W, H);
    const ground = hill((u) => H * (0.75 - 0.12 * Math.sin(u * Math.PI * 2 + 1) - 0.04 * Math.sin(u * 13)));
    const pond = Math.round(H * 0.8);
    for (let x = 0; x < W; x++) {
      const g = ground[x];
      for (let y = g; y < H; y++) put(x, y, y - g < 4 ? T.SNOW : y - g < 8 ? T.DIRT : T.STONE);
      for (let y = g - 1; y >= pond; y--) put(x, y, y < pond + 2 ? T.ICE : T.WATER);
      if (g < pond - 3 && R() < 0.02) put(x, g - 1, T.SAPLING);
    }
    for (let k = 0; k < 5; k++) put(W * 0.4 + R() * W * 0.2, pond + 4, T.FISH);
    rect(0, Math.round(H * 0.04), W, Math.round(H * 0.1), T.CLOUD, 0.55);
  },
  antfarm(w, W, H) {
    const { put, rect } = helpers(w, W, H);
    rect(0, 0, 2, H, T.GLASS);
    rect(W - 2, 0, W, H, T.GLASS);
    const top = Math.round(H * 0.4);
    for (let x = 2; x < W - 2; x++) {
      const g = top + Math.round(Math.sin(x * 0.15) * 2);
      for (let y = g; y < H; y++) put(x, y, R() < 0.1 ? T.SAND : T.DIRT);
      if (R() < 0.3) put(x, g - 1, T.GRASS);
      if (R() < 0.04) put(x, g + 6 + R() * (H - g - 10), T.WORM);
    }
    for (let k = 0; k < 40; k++) put(4 + R() * (W - 8), top - 3, T.ANT);
    rect(Math.round(W * 0.45), Math.round(top - 8), Math.round(W * 0.55), Math.round(top - 5), T.HONEY);
    rect(Math.round(W * 0.2), Math.round(top - 4), Math.round(W * 0.3), Math.round(top - 2), T.SEED, 0.3);
    rect(Math.round(W * 0.7), Math.round(top - 20), Math.round(W * 0.8), Math.round(top - 17), T.WATER);
  },
  lab(w, W, H) {
    const { put, rect } = helpers(w, W, H);
    rect(0, H - 4, W, H, T.METAL);
    // a water cloner pouring onto a ramp
    rect(6, 10, 14, 13, T.CLONE);
    rect(6, 13, 14, 14, T.WATER);
    for (let k = 0; k < W * 0.35; k++) put(6 + k, 30 + k * 0.4, T.STONE);
    // a void pit
    rect(Math.round(W * 0.45), H - 6, Math.round(W * 0.55), H - 4, T.VOID);
    // gunpowder fuse into a TNT stack
    for (let x = Math.round(W * 0.6); x < W - 14; x++) put(x, H - 5, T.GUNPOWDER);
    rect(W - 14, H - 16, W - 4, H - 4, T.TNT);
    // a metal wire leading to an oil tank
    for (let y = Math.round(H * 0.25); y < H * 0.7; y++) put(Math.round(W * 0.8), y, T.METAL);
    rect(Math.round(W * 0.6), Math.round(H * 0.6), Math.round(W * 0.8), Math.round(H * 0.7), T.OIL);
    rect(Math.round(W * 0.6), Math.round(H * 0.7), Math.round(W * 0.82), Math.round(H * 0.71), T.GLASS);
    rect(Math.round(W * 0.2), Math.round(H * 0.6), Math.round(W * 0.35), Math.round(H * 0.62), T.ICE);
    rect(Math.round(W * 0.22), Math.round(H * 0.5), Math.round(W * 0.33), Math.round(H * 0.6), T.LAVA, 0.8);
  },
};
export const FLAT_SCENES = [
  ['garden', 'Garden'],
  ['village', 'Tribe by the pond'],
  ['volcano', 'Volcano'],
  ['aquarium', 'Aquarium'],
  ['winter', 'Winter'],
  ['antfarm', 'Ant farm'],
  ['lab', 'Lab'],
  ['empty', 'Empty'],
];
