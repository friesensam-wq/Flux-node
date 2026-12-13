// Grainworld app: palette, toolbar, flat world and planet modes.
import { EL, T } from './engine.js';
import { Flat, FLAT_SCENES } from './flat.js';

const $ = (s) => document.querySelector(s);
const store = {
  get(k, d) {
    try {
      const v = localStorage.getItem('grainworld.' + k);
      return v === null ? d : JSON.parse(v);
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem('grainworld.' + k, JSON.stringify(v));
      return true;
    } catch {
      return false;
    }
  },
};

const CATS = [
  ['earth', 'Earth'],
  ['liquid', 'Liquids'],
  ['air', 'Fire & sky'],
  ['life', 'Life'],
  ['magic', 'Strange'],
  ['tools', 'Tools'],
];
const TOOLS = [
  { key: 'erase', name: 'Eraser', desc: 'Clears whatever you touch.' },
  { key: 'heat', name: 'Heat', desc: 'Melts, boils and sets alight.' },
  { key: 'cool', name: 'Cold', desc: 'Freezes water, cools lava, puts out fire.' },
];

// 8x8 pixel sprites for the palette. Other elements get a texture drawn from their colours.
const SPRITES = {
  ANT: ['........', '........', '.k..k...', '..kk.kk.', 'kkkkkkkk', '.kk.kkk.', 'k..k..k.', '........'],
  BEE: ['..ww.ww.', '..wwwww.', '.yykyky.', 'yykykykk', 'yykykyky', '.yykyky.', '........', '........'],
  FISH: ['........', '...oo...', '.ooooo.o', 'okoooooo', 'oooooooo', '.ooooo.o', '...oo...', '........'],
  WORM: ['........', '........', '.....pp.', '....p..p', '..pp....', '.p......', 'p.......', '........'],
  FIREFLY: ['........', '.g......', 'ggg..k..', '.g..kkk.', '....kgk.', '.....g..', '........', '........'],
  SEED: ['........', '...s....', '..sSs...', '..sss...', '...s..s.', '.....sSs', '......s.', '........'],
  SAPLING: ['...ll...', '..llll..', '.llllll.', '..llll..', '...tt...', '...tt...', '..tttt..', '........'],
  GRASS: ['........', '........', '.g...g..', '.g.g.g.g', 'gg.g.gg.', 'gggggggg', 'dddddddd', 'dddddddd'],
  VINE: ['vvvvvvvv', '.v...v..', '.vl..v..', '.v...vl.', 'lv...v..', '.v.....v', '.v......', '........'],
  KELP: ['...k....', '..k..k..', '...k.k..', '..k...k.', '...k.k..', '..k..k..', '...k.k..', 'ssssssss'],
  TNT: ['rrrrrrrr', 'rrrrrrrr', 'wwwwwwww', 'wkwkwkkw', 'wkwkwkkw', 'wwwwwwww', 'rrrrrrrr', 'rrrrrrrr'],
  LIGHTNING: ['....yy..', '...yy...', '..yy....', '.yyyyy..', '...yy...', '..yy....', '.yy.....', 'y.......'],
  FIRE: ['...y....', '..yo....', '..yoo.y.', '.yoroyo.', '.orrroo.', 'orrrrro.', '.orrro..', '..ooo...'],
  CLONE: ['cccccccc', 'c......c', 'c.cc...c', 'c.cc.ccc', 'c....ccc', 'c......c', 'cccccccc', '........'],
  VIRUS: ['.p..p...', '..pp..p.', '.pppppp.', 'pppkpppp', '.pppppp.', '..pppp..', '.p..p.p.', '........'],
  CLOUD: ['........', '...ww...', '..wwww..', '.wwwwwww', 'wwwwwwww', '.wwwwww.', '..b..b..', '.b..b...'],
  erase: ['........', '....pp..', '...pppp.', '..ppppp.', '.wwppp..', 'wwwwp...', '.www....', '........'],
  heat: ['...o....', '..oo..o.', '.oyo.oo.', '.oyyooo.', 'oyyyyyo.', 'oyywyyo.', '.oyyyo..', '..ooo...'],
  cool: ['...b....', '.b.b.b..', '..bbb...', 'bbbwbbb.', '..bbb...', '.b.b.b..', '...b....', '........'],
};
const SPRITE_COLS = {
  k: '#2a1a14', w: '#dff3ff', y: '#ffd23f', o: '#ff8a3a', p: '#ef8fa0', g: '#f6ff7a', s: '#b98a3c', S: '#e0b860',
  l: '#4fb048', t: '#7a4e24', d: '#6b4528', v: '#3c9a52', r: '#e2362f', c: '#d8b54a', b: '#7fd0ff',
};
const SPRITE_OVERRIDE = { VIRUS: { p: '#c23aff', k: '#2a0a3a' }, KELP: { k: '#2fa36a', s: '#e8c872' }, FIRE: { r: '#e83a14', y: '#ffe680' }, CLONE: { c: '#d8b54a' }, BEE: { k: '#2a2016' }, FISH: { k: '#1a1010' }, VINE: { l: '#5cbf4f' }, erase: { p: '#ff8fb8' }, heat: { w: '#fff' } };

function spriteCanvas(key, el) {
  const c = document.createElement('canvas');
  c.width = c.height = 8;
  const g = c.getContext('2d');
  const map = SPRITES[key];
  if (map) {
    const cols = { ...SPRITE_COLS, ...(SPRITE_OVERRIDE[key] || {}) };
    map.forEach((row, y) => [...row].forEach((ch, x) => {
      if (ch === '.') return;
      g.fillStyle = cols[ch] || '#fff';
      g.fillRect(x, y, 1, 1);
    }));
    return c;
  }
  // texture by kind
  let seed = [...key].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7);
  const rr = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const cols = el.cols;
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      let col = cols[(rr() * cols.length) | 0];
      let on = true;
      if (el.kind === 'powder') on = y > 2 && rr() < 0.25 + (y - 2) * 0.15 && Math.abs(x - 3.5) < y - 1;
      else if (el.kind === 'liquid') on = y > 2 + (Math.sin(x * 1.2) > 0.3 ? 1 : 0);
      else if (el.kind === 'gas') on = (x - 4) ** 2 + (y - 4) ** 2 < 12 && rr() < 0.6;
      else if (el.kind === 'solid') {
        on = true;
        if ((y % 4 === 3) || ((x + (y >> 2) * 4) % 8 === 7)) col = shade(cols[0], -0.25);
      }
      if (!on) continue;
      if (el.kind === 'liquid' && y === 3) col = shade(cols[0], 0.35);
      g.fillStyle = col;
      g.fillRect(x, y, 1, 1);
    }
  return c;
}
function shade(hex, k) {
  const n = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const m = n.map((x) => Math.round(k > 0 ? x + (255 - x) * k : x * (1 + k)));
  return `rgb(${m})`;
}

// ---------------------------------------------------------------------------------------------------------------
const state = {
  mode: 'flat',
  cat: 'earth',
  type: T.SAND,
  tool: null,
  size: store.get('size', 3),
  paused: false,
  speed: 1,
  dayCycle: true,
};

const flatCanvas = $('#flat');
const globeCanvas = $('#globe');
const SIZES = { small: [110, 140], normal: [160, 200], big: [230, 288] };
let flatSize = store.get('flatSize', 'normal');
const flat = new Flat(flatCanvas, ...SIZES[flatSize]);
let globe = null;
let globeLoading = null;
const undo = { flat: [], globe: [] };

function world() {
  return state.mode === 'flat' ? flat.world : globe && globe.world;
}

function snapshot() {
  const w = world();
  if (!w) return;
  const u = undo[state.mode];
  u.push(w.snapshot());
  if (u.length > 12) u.shift();
}

// palette ------------------------------------------------------------------------------------------------------
function buildTabs() {
  $('#cats').innerHTML = CATS.map(([k, n]) => `<button role="tab" data-cat="${k}" aria-selected="${k === state.cat}">${n}</button>`).join('');
  $('#cats').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    state.cat = b.dataset.cat;
    buildTabs();
    buildPalette();
  };
}

function buildPalette() {
  const items = state.cat === 'tools' ? TOOLS.map((t) => ({ ...t, tool: true })) : EL.filter((e) => e.cat === state.cat);
  const box = $('#palette');
  box.innerHTML = '';
  for (const it of items) {
    const b = document.createElement('button');
    b.className = 'el';
    const sel = it.tool ? state.tool === it.key : !state.tool && state.type === it.id;
    b.setAttribute('aria-pressed', sel);
    b.title = it.desc || '';
    const sp = spriteCanvas(it.key, it);
    b.append(sp);
    const s = document.createElement('span');
    s.textContent = it.name;
    b.append(s);
    b.onclick = () => {
      if (it.tool) state.tool = it.key;
      else {
        state.tool = null;
        state.type = it.id;
      }
      buildPalette();
    };
    box.append(b);
  }
  const cur = state.tool ? TOOLS.find((t) => t.key === state.tool) : EL[state.type];
  $('#chosen').textContent = cur.name;
  $('#desc').textContent = cur.desc || '';
}

// flat world input --------------------------------------------------------------------------------------------
{
  let last = null;
  let down = false;
  let heldAt = null;
  const stroke = (e) => {
    const p = flat.cellAt(e.clientX, e.clientY);
    if (!p) return;
    const r = state.size;
    if (state.tool || state.type !== T.LIGHTNING || !last) {
      if (last) {
        const n = Math.max(Math.abs(p.x - last.x), Math.abs(p.y - last.y));
        const step = Math.max(1, r * 0.6);
        for (let k = step; k < n; k += step) flat.paint(Math.round(last.x + ((p.x - last.x) * k) / n), Math.round(last.y + ((p.y - last.y) * k) / n), state.type, r, state.tool);
      }
      flat.paint(p.x, p.y, state.type, r, state.tool);
    }
    last = p;
    heldAt = p;
  };
  flatCanvas.addEventListener('pointerdown', (e) => {
    flatCanvas.setPointerCapture(e.pointerId);
    snapshot();
    down = true;
    last = null;
    stroke(e);
  });
  flatCanvas.addEventListener('pointermove', (e) => down && stroke(e));
  const end = () => {
    down = false;
    last = null;
    heldAt = null;
  };
  flatCanvas.addEventListener('pointerup', end);
  flatCanvas.addEventListener('pointercancel', end);
  // keep pouring while a finger rests still
  flat.hold = () => {
    if (down && heldAt && state.type !== T.LIGHTNING) flat.paint(heldAt.x, heldAt.y, state.type, state.size, state.tool);
  };
}

// toolbar -----------------------------------------------------------------------------------------------------
function setPaused(p) {
  state.paused = p;
  $('#pause').textContent = p ? 'Play' : 'Pause';
  $('#pause').setAttribute('aria-pressed', p);
}
$('#pause').onclick = () => setPaused(!state.paused);
$('#undo').onclick = () => {
  const s = undo[state.mode].pop();
  const w = world();
  if (s && w) {
    w.restore(s);
    if (globe) globe.dirty = true;
  }
};
$('#clear').onclick = () => {
  const w = world();
  if (!w) return;
  snapshot();
  if (state.mode === 'flat') w.clear();
  else {
    // keep a bare planet
    import('./globe.js').then(({ terraform }) => {
      terraform(w, 'bare');
      globe.dirty = true;
    });
  }
};
$('#speed').onchange = (e) => (state.speed = +e.target.value);
$('#weather').onchange = (e) => {
  const w = world();
  if (w) w.weather = e.target.value;
};
$('#daynight').onclick = () => {
  state.dayCycle = !state.dayCycle;
  $('#daynight').setAttribute('aria-pressed', state.dayCycle);
};
$('#size').value = state.size;
$('#sizeVal').textContent = state.size;
$('#size').oninput = (e) => {
  state.size = +e.target.value;
  $('#sizeVal').textContent = state.size;
  store.set('size', state.size);
};

function fillScenes() {
  const sel = $('#scene');
  const list = state.mode === 'flat' ? FLAT_SCENES : globeScenes;
  sel.innerHTML = '<option value="">New world…</option>' + list.map(([k, n]) => `<option value="${k}">${n}</option>`).join('');
}
let globeScenes = [];
$('#scene').onchange = (e) => {
  const k = e.target.value;
  e.target.value = '';
  if (!k) return;
  snapshot();
  if (state.mode === 'flat') flat.scene(k);
  else
    import('./globe.js').then(({ terraform }) => {
      terraform(globe.world, k);
      globe.dirty = true;
    });
  $('#weather').value = world().weather;
};

// save / load ---------------------------------------------------------------------------------------------------
const b64 = (u8) => {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
$('#save').onclick = () => {
  const w = world();
  if (!w) return;
  const ok = store.set('save.' + state.mode, { n: w.n, size: state.mode === 'flat' ? flatSize : globeSize, t: b64(w.t), m: b64(w.m) });
  toast(ok ? 'World saved on this device' : 'Could not save here (storage is full or blocked)');
};
$('#load').onclick = () => {
  const s = store.get('save.' + state.mode, null);
  const w = world();
  if (!s || !w) return toast('Nothing saved yet');
  if (state.mode === 'flat' && s.size !== flatSize) setFlatSize(s.size, false);
  if (state.mode === 'globe' && s.size !== globeSize) setGlobeSize(s.size, false);
  const ww = world();
  if (s.n !== ww.n) return toast('That save does not fit this world size');
  snapshot();
  ww.t.set(unb64(s.t));
  ww.m.set(unb64(s.m));
  for (let i = 0; i < ww.n; i++) ww.v[i] = (Math.random() * 256) | 0;
  if (globe) globe.dirty = true;
  toast('World loaded');
};
let toastT = 0;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => (el.hidden = true), 2200);
}

function setFlatSize(k, fresh = true) {
  flatSize = k;
  store.set('flatSize', k);
  flat.resize(...SIZES[k]);
  fitFlat();
  undo.flat = [];
  if (fresh) flat.scene('garden');
}
const GLOBE_SIZES = { small: [20, 20], normal: [28, 22], big: [36, 24] };
let globeSize = store.get('globeSize', 'normal');
function setGlobeSize(k, fresh = true) {
  globeSize = k;
  store.set('globeSize', k);
  globe.build(...GLOBE_SIZES[k]);
  undo.globe = [];
  if (fresh)
    import('./globe.js').then(({ terraform }) => {
      terraform(globe.world, 'earth');
      globe.dirty = true;
    });
}
$('#res').onchange = (e) => (state.mode === 'flat' ? setFlatSize(e.target.value) : setGlobeSize(e.target.value));

// modes -----------------------------------------------------------------------------------------------------------
async function setMode(mode) {
  state.mode = mode;
  document.body.dataset.mode = mode;
  $('#tabFlat').setAttribute('aria-selected', mode === 'flat');
  $('#tabGlobe').setAttribute('aria-selected', mode === 'globe');
  $('#spinWrap').hidden = mode !== 'globe';
  if (mode === 'globe' && !globe) {
    $('#loading').hidden = false;
    globeLoading = globeLoading || import('./globe.js');
    const mod = await globeLoading;
    globeScenes = mod.PLANETS;
    globe = new mod.Globe(globeCanvas, {
      getTool: () => ({ type: state.type, tool: state.tool, size: Math.max(0, Math.round(state.size / 2)) }),
      onPaintStart: snapshot,
    });
    globe.build(...GLOBE_SIZES[globeSize]);
    mod.terraform(globe.world, 'earth');
    globe.resize();
    $('#loading').hidden = true;
  }
  if (mode === 'globe') globe.resize();
  $('#res').value = mode === 'flat' ? flatSize : globeSize;
  $('#weather').value = world().weather;
  fillScenes();
  location.hash = mode === 'globe' ? 'planet' : '';
}
$('#tabFlat').onclick = () => setMode('flat');
$('#tabGlobe').onclick = () => setMode('globe');
$('#spin').onclick = () => {
  if (!globe) return;
  globe.mode = globe.mode === 'paint' ? 'spin' : 'paint';
  $('#spin').textContent = globe.mode === 'paint' ? 'Finger paints' : 'Finger spins';
  $('#spin').setAttribute('aria-pressed', globe.mode === 'spin');
};
$('#autospin').onclick = () => {
  if (!globe) return;
  globe.autoSpin = !globe.autoSpin;
  $('#autospin').setAttribute('aria-pressed', globe.autoSpin);
};

// layout --------------------------------------------------------------------------------------------------------
function fitFlat() {
  const stage = $('#stage');
  const W = flat.W, H = flat.H;
  const maxW = stage.clientWidth;
  const maxH = stage.clientHeight;
  const scale = Math.min(maxW / W, maxH / H);
  const cssW = Math.floor(W * scale), cssH = Math.floor(H * scale);
  flatCanvas.style.width = cssW + 'px';
  flatCanvas.style.height = cssH + 'px';
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  flatCanvas.width = Math.round(cssW * dpr);
  flatCanvas.height = Math.round(cssH * dpr);
}
const ro = new ResizeObserver(() => {
  fitFlat();
  if (globe) globe.resize();
});
ro.observe($('#stage'));

// stats ----------------------------------------------------------------------------------------------------------
const STATS = [
  ['Plants', [T.STEM, T.LEAF, T.FLOWER, T.GRASS, T.VINE, T.KELP, T.TRUNK]],
  ['Flowers', [T.FLOWER]],
  ['Ants', [T.ANT]],
  ['Bees', [T.BEE]],
  ['Fish', [T.FISH]],
  ['Worms', [T.WORM]],
  ['Fireflies', [T.FIREFLY]],
];
function updateStats() {
  const w = world();
  if (!w) return;
  const parts = STATS.map(([n, ids]) => [n, ids.reduce((a, id) => a + w.counts[id], 0)]).filter(([n, c]) => c > 0);
  $('#stats').innerHTML = parts.length ? parts.map(([n, c]) => `<span><b>${c}</b> ${n}</span>`).join('') : '<span>Nothing alive yet: try seeds on soil near water</span>';
  const time = state.mode === 'flat' ? flat.time : globe.time;
  const lab = state.mode === 'flat' ? (flat.sunLevel() > 0.5 ? 'Day' : flat.sunLevel() > 0.05 ? 'Dusk' : 'Night') : 'Sun circling';
  $('#clock').textContent = lab;
}

// main loop -------------------------------------------------------------------------------------------------------
let lastT = performance.now();
let acc = 0;
let statT = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;
  if (state.mode === 'flat') {
    flat.hold();
    if (!state.paused) {
      const steps = state.speed >= 1 ? state.speed : 1;
      acc += state.speed < 1 ? state.speed : 1;
      if (acc >= 1) {
        acc -= 1;
        for (let k = 0; k < steps; k++) flat.world.step();
      }
      if (state.dayCycle) flat.time = (flat.time + dt / 150) % 1;
    }
    flat.draw();
  } else if (globe) {
    globe.holdPaint();
    if (!state.paused) {
      acc += dt * 14 * state.speed;
      let n = 0;
      while (acc >= 1 && n < 4) {
        globe.world.step();
        acc -= 1;
        n++;
        globe.dirty = true;
      }
      if (acc > 4) acc = 0;
      if (state.dayCycle) globe.time = (globe.time + dt / 90) % 1;
    }
    globe.render(dt);
  }
  statT += dt;
  if (statT > 0.5) {
    statT = 0;
    updateStats();
  }
  requestAnimationFrame(frame);
}

// keyboard ------------------------------------------------------------------------------------------------------
addEventListener('keydown', (e) => {
  if (e.target.closest('select, input')) return;
  if (e.key === ' ') {
    e.preventDefault();
    setPaused(!state.paused);
  } else if ((e.key === 'z' || e.key === 'Z') && (e.metaKey || e.ctrlKey)) $('#undo').click();
  else if (e.key === '[') ($('#size').value = Math.max(0, state.size - 1)), $('#size').oninput({ target: $('#size') });
  else if (e.key === ']') ($('#size').value = Math.min(12, state.size + 1)), $('#size').oninput({ target: $('#size') });
});

// start --------------------------------------------------------------------------------------------------------
buildTabs();
buildPalette();
fitFlat();
flat.scene('garden');
fillScenes();
$('#res').value = flatSize;
setMode(location.hash === '#planet' ? 'globe' : 'flat');
requestAnimationFrame(frame);
window.grainworld = { state, flat, get globe() { return globe; }, setMode };
