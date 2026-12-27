// Node graph editor + inspector (DOM/SVG). Node previews are punched holes; the GL canvas behind paints into them.
import { NODE_TYPES, NODE_LIST } from './nodes.js';
import { isSigDef, shown, paramsOf, FAMILIES, SHELVES, shelfOf, famOf, famColor, hasCommon, wakeOnWire } from './kit.js';
import { isMod, defaultsFor, innerOf, COM_DEFAULTS, cleanCom, RES_OPTS, FMT_OPTS, FILT_OPTS, exprName, POP_OUT } from './graph.js';
import { compileExpr } from './expr.js';
import { randomParams } from './looks.js';
import { shaderStatus, TEMPLATES } from './packs/shader-code.js';
import { popStatus } from './pops/core.js';
import { isPublished, togglePublish, pubKey, library, removeFromLibrary, blockSummary } from './packs/blocks.js';

export const NODE_W = 196,
  HDR = 32,
  PREV_H = 110,
  MOD_H = 76;
// Where an input port sits down the left edge: spread over the node's body and centred on it, so one
// input lands exactly level with the output port opposite it and four still fit inside. The old
// fixed 30px step put a fourth port below the bottom edge, which is why Switch, Layout, Contact
// strip, Multi spawn and the 4-input signal tools had a dot hanging off them. The 18px floor is for
// the signal tools, whose body is only 76px tall: four evenly-spread ports there would be closer
// together than a port is wide.
// A node with a great many ports is made tall enough to keep them apart.
const bodyH = def => (isSigDef(def) ? MOD_H : Math.max(PREV_H, (Math.max(def.inputs || 0, def.outPorts?.length || 0) + 1) * 19));
const portY = (def, i, n) => {
  const body = bodyH(def);
  return HDR + body / 2 + (i - (n - 1) / 2) * Math.max(body / (n + 1), 18);
};
// What a port is for. Every declared port is named in the registry (nodes.js fills the ones no node
// spelled out), so this is a fallback for the one case that outruns the registry: a Block holding
// more connections than its type declares.
const portLabel = (def, i) => def.inputNames?.[i] || 'input';
// How a slider's number is written, on the node and in Settings.
const fmtParam = (p, v) =>
  (p.step >= 1
    ? String(Math.round(v))
    : (+v)
        .toFixed(p.step < 0.01 ? 3 : 2)
        .replace(/0+$/, '')
        .replace(/\.$/, '')) + (p.unit || '');
// The first slider a node shows: the number its readout carries on the map.
const leadParam = (def, n) => paramsOf(def, n).find(p => p.t === 'range' && shown(p, n.params));
// Orbit Studio wires: right angles, like a circuit diagram. Set to false for the old curves.
const SQUARE_WIRES = true;
const SIGNALS = [
  'lfo',
  'wander',
  'noise',
  'steps',
  'seq',
  'bounce',
  'heart',
  'chaos',
  'ramp',
  'audio',
  'sound',
  'pointer',
  'touch',
  'tilt',
  'shake',
  'hand',
  'knob',
  'midi',
];
const SIGNAL_TYPE = {
  lfo: 'lfo',
  wander: 'wander',
  steps: 'steps',
  audio: 'audio',
  sound: 'audioin',
  pointer: 'mouse',
  hand: 'hand',
  knob: 'knob',
  noise: 'noisesig',
  seq: 'sequencer',
  bounce: 'bounce',
  heart: 'heartbeat',
  chaos: 'chaos',
  ramp: 'ramp',
  tilt: 'tilt',
  shake: 'shake',
  touch: 'touchsig',
  midi: 'midi',
};

const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null) e.append(kid);
  return e;
};
// The add-node menu opens with these, so the strongest nodes are one tap away; everything else sits in folded categories.
const TOP_PICKS = [
  'media',
  'camera',
  'flow',
  'feedback',
  'bloom',
  'kaleido',
  'displace',
  'rgbsplit',
  'colorgrade',
  'particles',
  'glitter',
  'datamosh',
  'pixelsort',
  'scan3d',
  'inst3d',
  'mesh',
  'plexus',
  'fire',
  'metal3d',
];
const FAV_KEY = 'flux-favs';
const loadFavs = () => {
  try {
    return new Set(JSON.parse(localStorage.getItem(FAV_KEY) || '[]'));
  } catch {
    return new Set();
  }
};
const saveFavs = f => {
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify([...f]));
  } catch {
    /* storage blocked */
  }
};
const svgNS = 'http://www.w3.org/2000/svg';
// Code editing helpers for the Shader code node
const indentOf = line => /^[ \t]*/.exec(line)[0];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ICON = {
  eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>',
  bypass: '<svg viewBox="0 0 24 24"><path d="M12 3v9m5.7-6.2a8 8 0 1 1-11.4 0"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg>',
  wave: '<svg viewBox="0 0 24 24"><path d="M2 12c3-8 5-8 8 0s5 8 8 0 3-4 4-3"/></svg>',
  pub: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M12 8v8M8 12h8"/></svg>',
  pubOn: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="m8 12 3 3 5-6"/></svg>',
  pack: '<svg viewBox="0 0 24 24"><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V4h8v3M3 12h18"/></svg>',
  expand: '<svg viewBox="0 0 24 24"><path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/></svg>',
  dup: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
  dice: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="9" cy="9" r="1.2"/><circle cx="15" cy="15" r="1.2"/><circle cx="15" cy="9" r="1.2"/><circle cx="9" cy="15" r="1.2"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
};

export class Editor {
  constructor({ pane, world, nodesEl, svg, inspector, menu, graph, cb }) {
    Object.assign(this, { pane, world, nodesEl, svg, inspector, menuEl: menu, graph, cb });
    this.pageOf = {}; // the settings page last open for each node type
    this.openCats = new Set();
    this.view = { x: 60, y: 120, k: 1 };
    this.sel = null;
    // several nodes picked at once (with the Select button, or Shift)
    this.many = new Set();
    this.picking = false;
    this.els = new Map();
    this.scopes = new Map();
    this.pointers = new Map();
    this.drag = null;
    this.paneRect = { x: 0, y: 0, w: 0, h: 0 };
    this.cableEls = [];
    this.tempPath = document.createElementNS(svgNS, 'path');
    this.tempPath.setAttribute('class', 'cable temp');
    this.svg.append(this.tempPath);
    new ResizeObserver(() => this.measure()).observe(pane);
    this.bind();
    this.sync();
    this.fit();
  }

  // ---------- geometry ----------
  measure() {
    const r = this.pane.getBoundingClientRect();
    this.paneRect = { x: r.left, y: r.top, w: r.width, h: r.height };
  }
  nodeH(n) {
    return HDR + bodyH(NODE_TYPES[n.type]);
  }
  // Input dots down the left edge, each with its name beside it. Iterates n.inputs rather than
  // def.inputs because a Block can end up holding more connections than its type declares.
  addInPorts(el, n, def, sig) {
    const cnt = n.inputs.length;
    if (!def.inputs || !cnt) return;
    if (cnt > 1) el.classList.add('multi');
    n.inputs.forEach((_, i) => {
      const name = portLabel(def, i),
        y = portY(def, i, cnt);
      el.append(
        h('i', { class: 'port in' + (sig || def.sigIn?.includes(i) ? ' sig' : ''), 'data-slot': i, title: name, style: `top:${y}px` }),
      );
      el.append(h('span', { class: 'port-name', style: `top:${y - 8}px`, text: name }));
    });
  }
  inPort(n, i) {
    return { x: n.x, y: n.y + portY(NODE_TYPES[n.type], i, n.inputs.length) };
  }
  outPort(n, port = 0) {
    const def = NODE_TYPES[n.type];
    return { x: n.x + NODE_W, y: n.y + (def.outPorts ? portY(def, port, def.outPorts.length) : HDR + bodyH(def) / 2) };
  }
  toWorld(cx, cy) {
    const r = this.pane.getBoundingClientRect();
    return { x: (cx - r.left - this.view.x) / this.view.k, y: (cy - r.top - this.view.y) / this.view.k };
  }
  applyView() {
    const { x, y, k } = this.view;
    this.world.style.transform = `translate(${x}px,${y}px) scale(${k})`;
    this.world.style.setProperty('--k', k);
    const s = 24 * k;
    document.body.style.setProperty('--gs', s + 'px');
    document.body.style.setProperty('--gx', x + 'px');
    document.body.style.setProperty('--gy', y + 'px');
  }
  fit() {
    this.measure();
    const ns = [...this.graph.nodes.values()];
    if (!ns.length || !this.paneRect.w) {
      this.applyView();
      return;
    }
    const x0 = Math.min(...ns.map(n => n.x)),
      y0 = Math.min(...ns.map(n => n.y)),
      x1 = Math.max(...ns.map(n => n.x + NODE_W)),
      y1 = Math.max(...ns.map(n => n.y + this.nodeH(n)));
    const narrow = this.paneRect.w < 700;
    const k = clamp(
      Math.min((this.paneRect.w - 70) / (x1 - x0), (this.paneRect.h - 90) / (y1 - y0)),
      narrow ? 0.55 : 0.3,
      narrow ? 1.1 : 1.35,
    );
    const cx = narrow && (x1 - x0) * k > this.paneRect.w - 32 ? 20 - x0 * k : (this.paneRect.w - (x1 - x0) * k) / 2 - x0 * k;
    this.view = { k, x: cx, y: (this.paneRect.h - (y1 - y0) * k) / 2 - y0 * k + 14 };
    this.applyView();
  }
  zoomAt(cx, cy, f) {
    const r = this.pane.getBoundingClientRect(),
      v = this.view,
      k2 = clamp(v.k * f, 0.25, 1.8),
      px = cx - r.left,
      py = cy - r.top;
    v.x = px - (px - v.x) * (k2 / v.k);
    v.y = py - (py - v.y) * (k2 / v.k);
    v.k = k2;
    this.applyView();
  }
  // screen-space preview boxes for nodes currently in view
  previews() {
    this.measure();
    const r = this.paneRect,
      v = this.view,
      out = [];
    if (r.w < 10) return out;
    for (const n of this.graph.nodes.values()) {
      if (isMod(n)) continue;
      const x = r.x + v.x + n.x * v.k,
        y = r.y + v.y + (n.y + HDR) * v.k,
        w = NODE_W * v.k,
        hh = bodyH(NODE_TYPES[n.type]) * v.k;
      if (x + w < r.x || y + hh < r.y || x > r.x + r.w || y > r.y + r.h) continue;
      // use where the browser actually put the preview box: fonts, zoom and scrollbars differ between browsers
      // (Safari on a Mac drew pictures outside their boxes when this was worked out from the layout numbers alone)
      const pe = this.els.get(n.id)?.querySelector('.preview'),
        b = pe?.getBoundingClientRect();
      if (b && b.width > 2 && b.height > 2) out.push({ id: n.id, box: { x: b.left, y: b.top, w: b.width, h: b.height } });
      else out.push({ id: n.id, box: { x: x + 1, y: y, w: w - 2, h: hh - 1 } });
    }
    return out;
  }

  // ---------- build DOM ----------
  sync() {
    this.nodesEl.replaceChildren();
    this.els.clear();
    this.scopes.clear();
    for (const n of this.graph.nodes.values()) this.buildNode(n);
    if (this.sel != null && !this.graph.nodes.has(this.sel)) this.sel = null;
    for (const id of this.many) if (!this.graph.nodes.has(id)) this.many.delete(id);
    this.drawCables();
    this.refreshAll();
    this.renderInspector();
    this.cb.onEmpty?.(this.graph.nodes.size <= 1);
  }
  buildNode(n) {
    const def = NODE_TYPES[n.type],
      mod = isMod(n);
    const el = h('div', {
      class: 'node cat-' + def.cat + ' fam-' + famOf(def) + (mod ? ' is-mod' : ''),
      'data-id': n.id,
      style: `--cat:${famColor(def)};width:${NODE_W}px`,
    });
    const title = h('span', { class: 'n-title', text: n.name || def.label });
    const head = h(
      'header',
      {},
      h('i', { class: 'n-dot' }),
      // the family it belongs to, as TouchDesigner names them: TOP, CHOP, SOP, POP, MAT, COMP or DAT
      h('span', { class: 'n-fam', text: famOf(def), title: FAMILIES[famOf(def)].name }),
      title,
      mod ? null : h('button', { class: 'n-btn n-eye', title: 'Show this stage in the output', 'aria-label': 'View in output' }),
      def.type === 'output' ? null : h('button', { class: 'n-btn n-byp', title: 'Bypass this node', 'aria-label': 'Bypass node' }),
    );
    head.querySelector('.n-eye')?.insertAdjacentHTML('beforeend', ICON.eye);
    head.querySelector('.n-byp')?.insertAdjacentHTML('beforeend', ICON.bypass);
    el.append(head);
    if (mod) {
      const cv = h('canvas', { class: 'scope', width: NODE_W * 2, height: MOD_H * 2 });
      el.append(cv);
      this.scopes.set(n.id, cv.getContext('2d'));
      el.append(h('i', { class: 'port out sig', 'data-id': n.id, style: `top:${HDR + MOD_H / 2}px` }));
      // signal tools take signals in on the left, like CHOPs
      if (def.inputs) el.classList.add('has-in');
      this.addInPorts(el, n, def, true);
    } else {
      el.append(
        h(
          'div',
          { class: 'preview', style: bodyH(def) > PREV_H ? `height:${bodyH(def)}px` : null },
          h('div', { class: 'n-read', hidden: true }, h('span', { class: 'n-rl' }), h('b', { class: 'n-rv' })),
        ),
        h('div', { class: 'badges' }),
      );
      this.addInPorts(el, n, def, false);
      if (def.outPorts) {
        // several outputs, each with its name: the first is the finished picture
        el.classList.add('multi');
        def.outPorts.forEach((name, i) => {
          const y = portY(def, i, def.outPorts.length);
          el.append(h('i', { class: 'port out', 'data-id': n.id, 'data-port': i, title: name, style: `top:${y}px` }));
          el.append(h('span', { class: 'port-name out', style: `top:${y - 8}px`, text: name }));
        });
      } else el.append(h('i', { class: 'port out', 'data-id': n.id, style: `top:${HDR + bodyH(def) / 2}px` }));
    }
    el.style.transform = `translate(${n.x}px,${n.y}px)`;
    this.nodesEl.append(el);
    this.els.set(n.id, el);
    this.refreshNode(n);
  }
  refreshNode(n) {
    const el = this.els.get(n.id);
    if (!el) return;
    const def = NODE_TYPES[n.type];
    el.classList.toggle('sel', this.sel === n.id);
    el.classList.toggle('many', this.many.has(n.id));
    el.classList.toggle('bypassed', !!n.bypass);
    el.classList.toggle('viewing', this.graph.viewId === n.id);
    el.querySelector('.n-title').textContent = n.name || def.label;
    this.refreshRead(n);
    el.querySelector('.n-eye')?.setAttribute('aria-pressed', String(this.graph.viewId === n.id));
    el.querySelector('.n-byp')?.setAttribute('aria-pressed', String(!!n.bypass));
    el.querySelectorAll('.port.in').forEach((p, i) => p.classList.toggle('on', n.inputs[i] != null));
    const sh = (def.codeInfo?.status || shaderStatus).get(n);
    el.classList.toggle('has-err', !!sh && !sh.ok);
    if (sh && !sh.ok)
      el.title =
        `${def.label}: ${sh.errors.length} error${sh.errors.length > 1 ? 's' : ''}` +
        (sh.running ? ' (the last working version keeps running)' : '');
    else el.removeAttribute('title');
    const nfx = (n.fx || []).filter(a => a.on).length;
    if (nfx) el.dataset.fx = `+${nfx} add-on${nfx > 1 ? 's' : ''}`;
    else delete el.dataset.fx;
    const b = el.querySelector('.badges');
    if (b) {
      // A particle node with nothing real on its particles port runs a stand-in fountain, and it is
      // the same fountain in every node, so a row of them all draw the identical spray. Say so on the
      // node: without this the only thing to see is several nodes that appear to do nothing.
      const pop = popStatus.get(n);
      const demo = pop?.demo
        ? [
            h('span', {
              class: 'badge warn',
              text: 'demo particles · no emitter',
              title:
                'Nothing is feeding particles into this node, so it is showing a built-in demo fountain. ' +
                'Every node does the same, which is why a row of them can look identical. Plug an emitter ' +
                'into the particles port to see your own.',
            }),
          ]
        : [];
      const note = pop?.note && def.notes?.[pop.note];
      if (note) demo.push(h('span', { class: 'badge warn', text: note[0], title: note[1] }));
      b.replaceChildren(
        ...demo,
        ...n.mods.map(m => {
          const s = this.graph.nodes.get(m.src),
            p = paramsOf(def, n).find(q => q.k === m.p);
          return h('span', { class: 'badge', text: `${p?.l || m.p} ← ${s?.name || NODE_TYPES[s?.type]?.label || '?'}` });
        }),
      );
    }
  }
  // The readout in a node's corner: its first slider's name and number, so the map shows what each
  // stage is set to without opening it. A slider a signal is moving gets a ~ in front of its number.
  refreshRead(n) {
    const r = this.els.get(n.id)?.querySelector('.n-read');
    if (!r) return;
    const def = NODE_TYPES[n.type],
      p = leadParam(def, n),
      v = p && n.params[p.k];
    if (!p || typeof v !== 'number' || !isFinite(v)) {
      r.hidden = true;
      return;
    }
    const lab = r.firstChild,
      val = r.lastChild,
      txt = (n.mods.some(m => m.p === p.k) ? '~' : '') + fmtParam(p, v);
    if (lab.textContent !== p.l) lab.textContent = p.l;
    if (val.textContent !== txt) val.textContent = txt;
    r.hidden = false;
  }
  refreshAll() {
    for (const n of this.graph.nodes.values()) this.refreshNode(n);
  }
  moveNode(n) {
    const el = this.els.get(n.id);
    if (el) el.style.transform = `translate(${n.x}px,${n.y}px)`;
  }

  // ---------- cables ----------
  cablePath(a, b, vertical) {
    if (SQUARE_WIRES) {
      const r = v => Math.round(v * 2) / 2;
      // a signal dropping onto the top of a node: across, then straight down onto it
      if (vertical && b.x > a.x + 24 && b.y > a.y + 24) return `M${a.x},${a.y} H${r(b.x)} V${b.y}`;
      // a picture going forward: out, across at the halfway line, and in. Cables from one output share that line.
      if (!vertical && b.x > a.x + 36) {
        const mx = r(a.x + Math.max(18, (b.x - a.x) / 2));
        return Math.abs(b.y - a.y) < 0.5 ? `M${a.x},${a.y} H${b.x}` : `M${a.x},${a.y} H${mx} V${b.y} H${b.x}`;
      }
      // anything that has to double back keeps the curve, so it never runs through the nodes
    }
    if (vertical) {
      const d = Math.max(50, Math.abs(b.y - a.y) / 2);
      return `M${a.x},${a.y} C${a.x + 60},${a.y} ${b.x},${b.y - d} ${b.x},${b.y}`;
    }
    const d = Math.max(50, Math.abs(b.x - a.x) / 2);
    return `M${a.x},${a.y} C${a.x + d},${a.y} ${b.x - d},${b.y} ${b.x},${b.y}`;
  }
  drawCables() {
    for (const p of this.cableEls) p.remove();
    this.cableEls = [];
    const add = (d, cls) => {
      const p = document.createElementNS(svgNS, 'path');
      p.setAttribute('d', d);
      p.setAttribute('class', 'cable ' + cls);
      this.svg.insertBefore(p, this.tempPath);
      this.cableEls.push(p);
    };
    for (const n of this.graph.nodes.values()) {
      n.inputs.forEach((s, i) => {
        const src = s != null && this.graph.nodes.get(s);
        if (src)
          add(
            this.cablePath(this.outPort(src, n.from?.[i]), this.inPort(n, i)),
            (isMod(src) ? 'sig ' : '') + (this.sel === n.id || this.sel === s ? 'hot' : ''),
          );
      });
      const seen = new Set();
      for (const m of n.mods) {
        if (seen.has(m.src)) continue;
        seen.add(m.src);
        const src = this.graph.nodes.get(m.src);
        if (src)
          add(
            this.cablePath(this.outPort(src), { x: n.x + NODE_W / 2, y: n.y }, true),
            'sig ' + (this.sel === n.id || this.sel === m.src ? 'hot' : ''),
          );
      }
    }
  }

  // ---------- interactions ----------
  bind() {
    const pane = this.pane;
    for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) pane.addEventListener(ev, e => e.preventDefault());
    pane.addEventListener('pointerdown', e => this.down(e));
    pane.addEventListener('pointermove', e => this.move(e));
    pane.addEventListener('pointerup', e => this.up(e));
    pane.addEventListener('pointercancel', e => this.up(e));
    // A finger whose "lift" never reached us (iOS can drop it when the keyboard, a picker or page zoom steals the touch)
    // would stay in the list, and every later one-finger touch would then look like a two-finger pinch. Forget such fingers.
    pane.addEventListener('lostpointercapture', e => {
      if (this.pointers.has(e.pointerId)) this.up(e);
    });
    const forget = () => {
      this.pointers.clear();
      if (this.drag?.type === 'pinch') this.drag = null;
    };
    addEventListener('blur', forget);
    document.addEventListener('visibilitychange', forget);
    pane.addEventListener(
      'wheel',
      e => {
        e.preventDefault();
        this.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
      },
      { passive: false },
    );
    pane.addEventListener('dblclick', e => {
      if (e.target === pane || e.target === this.world || (e.target.closest('.world') && !e.target.closest('.node')))
        this.openAddMenu(e.clientX, e.clientY, null);
    });
    pane.addEventListener('click', e => {
      const b = e.target.closest('button');
      const nodeEl = e.target.closest('.node');
      if (!b || !nodeEl) return;
      const n = this.graph.nodes.get(+nodeEl.dataset.id);
      if (!n) return;
      if (b.classList.contains('n-eye')) {
        this.graph.viewId = this.graph.viewId === n.id ? null : n.id;
        this.refreshAll();
        this.cb.onView?.();
      }
      if (b.classList.contains('n-byp')) {
        n.bypass = !n.bypass;
        this.refreshNode(n);
        this.renderInspector();
        this.cb.commit('Bypass');
      }
    });
    document.addEventListener(
      'pointerdown',
      e => {
        if (!this.menuEl.hidden && !e.target.closest('#menu')) this.closeMenu();
      },
      true,
    );
  }
  down(e) {
    // a primary pointer means no other finger is on the screen, so anything still remembered is stale
    if (e.isPrimary) {
      this.pointers.clear();
      if (this.drag?.type === 'pinch') this.drag = null;
    }
    if (e.target.closest('button')) return;
    this.pane.setPointerCapture?.(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()],
        mx = (a.x + b.x) / 2,
        my = (a.y + b.y) / 2;
      this.measure();
      this.drag = {
        type: 'pinch',
        d0: this.pinchDist(),
        k0: this.view.k,
        wx: (mx - this.paneRect.x - this.view.x) / this.view.k,
        wy: (my - this.paneRect.y - this.view.y) / this.view.k,
      };
      return;
    }
    const port = e.target.closest('.port'),
      nodeEl = e.target.closest('.node');
    // tap-to-connect: an output dot was tapped earlier, so this tap picks where the cable goes
    if (this.armed && !(port && port.classList.contains('out'))) {
      this.drag = { type: 'armed', x: e.clientX, y: e.clientY };
      return;
    }
    if (port && port.classList.contains('out')) {
      const src = this.graph.nodes.get(+port.dataset.id);
      this.drag = { type: 'link', src, port: port.dataset.port | 0, sig: isMod(src), moved: false, sx: e.clientX, sy: e.clientY };
      this.markTargets(src);
      this.updateTemp(e);
      return;
    }
    if (port && port.classList.contains('in')) {
      const n = this.graph.nodes.get(+nodeEl.dataset.id),
        slot = +port.dataset.slot,
        s = n.inputs[slot];
      if (s != null) {
        const out = n.from?.[slot] | 0;
        this.graph.disconnect(n.id, slot);
        this.drawCables();
        this.refreshAll();
        const sn = this.graph.nodes.get(s);
        this.drag = { type: 'link', src: sn, port: out, sig: isMod(sn), moved: true, detached: true };
        this.markTargets(sn);
        this.updateTemp(e);
      }
      return;
    }
    if (nodeEl && (this.picking || e.shiftKey)) {
      // picking several: a tap adds a node or takes it out again (decided on the way up, so a drag moves them all)
      const n = this.graph.nodes.get(+nodeEl.dataset.id),
        fresh = !this.many.has(n.id);
      if (fresh) this.pickMany([...this.many, n.id]);
      this.drag = {
        type: 'node',
        n,
        group: true,
        fresh,
        sx: e.clientX,
        sy: e.clientY,
        ox: n.x,
        oy: n.y,
        moved: false,
        from: this.manyAt(),
      };
      return;
    }
    if (nodeEl && this.many.size > 1 && this.many.has(+nodeEl.dataset.id)) {
      const n = this.graph.nodes.get(+nodeEl.dataset.id);
      this.drag = { type: 'node', n, sx: e.clientX, sy: e.clientY, ox: n.x, oy: n.y, moved: false, from: this.manyAt() };
      return;
    }
    if (!nodeEl && (this.picking || e.shiftKey)) {
      this.drag = { type: 'box', sx: e.clientX, sy: e.clientY, had: [...this.many], moved: false };
      return;
    }
    if (nodeEl) {
      if (this.many.size) this.pickMany([]);
      const n = this.graph.nodes.get(+nodeEl.dataset.id);
      // One tap or click picks a node out, to drag or wire it; two in quick succession on the same node open its
      // settings. Counted here rather than from the browser's double-click, which a phone does not reliably send,
      // and timed by when each tap happened, not when it was handled, so a busy frame cannot split a double tap.
      const now = e.timeStamp || performance.now(),
        last = this.lastTap,
        twice = last && last.id === n.id && now - last.t < 400 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 24;
      this.lastTap = twice ? null : { id: n.id, t: now, x: e.clientX, y: e.clientY };
      if (twice) this.openSettings(n.id);
      else this.select(n.id);
      this.drag = { type: 'node', n, sx: e.clientX, sy: e.clientY, ox: n.x, oy: n.y, moved: false };
      return;
    }
    this.drag = { type: 'pan', sx: e.clientX, sy: e.clientY, vx: this.view.x, vy: this.view.y, moved: false };
  }
  // The port under the finger, or failing that the nearest input port on the node under it (fingers are fat).
  // With a source given, a port this cable could actually land in beats a nearer one it could not.
  dropAt(x, y, sig, src) {
    const t = document.elementFromPoint(x, y);
    if (!t) return null;
    const inP = t.closest('.port.in'),
      nodeEl = t.closest('.node');
    // a signal cable only lands on signal ports, a picture cable only on picture ports
    if (inP && nodeEl) return inP.classList.contains('sig') === !!sig ? { port: inP, nodeEl } : null;
    if (!nodeEl || nodeEl.classList.contains('is-mod') !== !!sig) return null;
    let best = null,
      bd = 1e9;
    for (const p of nodeEl.querySelectorAll('.port.in')) {
      const r = p.getBoundingClientRect(),
        d = Math.hypot(r.left + r.width / 2 - x, r.top + r.height / 2 - y),
        slot = +p.dataset.slot,
        dst = +nodeEl.dataset.id,
        bad = src ? !!this.graph.whyNot(src.id, dst, slot) : false,
        // a particles port takes a picture too, but one already in use is only replaced by dropping right on its dot
        turns = bad && this.graph.canEmit(src.id, dst, slot) && this.graph.nodes.get(dst).inputs[slot] == null,
        score = d + (bad && !turns ? 1e6 : 0);
      if (score < bd) {
        bd = score;
        best = p;
      }
    }
    return best ? { port: best, nodeEl } : null;
  }
  // A wire has just landed. If the port it landed on is one that does nothing until a setting is
  // turned on, turn that setting on and hand back the line to say so (see wakeOnWire in kit.js).
  // Called before commit, so one undo takes the setting back with the wire.
  wake(dst, slot) {
    const src = this.graph.nodes.get(dst.inputs[slot]),
      w = wakeOnWire(NODE_TYPES[dst.type], dst, slot, !!src && POP_OUT.has(NODE_TYPES[src.type].cat));
    if (!w) return null;
    if (w.k) dst.params[w.k] = w.v;
    return w.note;
  }
  // A picture dropped on a shape: wrap it on, with a Material beside the shape in the first clear spot.
  wrapOnto(src, dst) {
    const at = { x: dst.x + NODE_W + 44, y: dst.y };
    const clash = () => [...this.graph.nodes.values()].find(n => Math.abs(n.x - at.x) < NODE_W + 10 && Math.abs(n.y - at.y) < 170);
    for (let i = 0, n; i < 40 && (n = clash()); i++) at.y = n.y + 180;
    const w = this.graph.wrapOnto(src.id, dst.id, at);
    if (!w) return false;
    if (w.added) this.buildNode(w.mat);
    this.drawCables();
    this.refreshAll();
    this.cb.commit('Wrap picture');
    const what = w.added
      ? 'Material added, with your picture wrapped onto the shape.'
      : 'Your picture is wrapped on by the shape’s Material.';
    this.cb.toast?.(what + (w.shown ? '' : ' Tap the eye on the Material to see it, or wire it into Render 3D.'), 5000);
    return true;
  }
  // halfway between two nodes, moved down until it covers nothing
  between(a, b) {
    const at = { x: Math.round((a.x + b.x) / 20) * 10, y: Math.round((a.y + b.y) / 20) * 10 };
    const clash = () => [...this.graph.nodes.values()].find(n => Math.abs(n.x - at.x) < NODE_W + 10 && Math.abs(n.y - at.y) < 170);
    for (let i = 0, n; i < 40 && (n = clash()); i++) at.y = n.y + 180;
    return at;
  }
  // A picture dropped on a particles port: put a Picture emitter in between and say so.
  emitInto(src, dst, slot, port) {
    if (!this.graph.canEmit(src.id, dst.id, slot)) return false;
    const w = this.graph.emitInto(src.id, dst.id, slot, port, this.between(src, dst));
    if (!w) return false;
    if (w.added) this.buildNode(w.em);
    this.drawCables();
    this.refreshAll();
    this.cb.commit('Connect as particles');
    this.cb.toast?.(
      w.added
        ? 'Connected. A Picture emitter was added in between, to turn the picture into particles.'
        : 'Connected, through the Picture emitter this picture already feeds.',
      5000,
    );
    return true;
  }
  // Mark every input port with whether this cable could land there, asking the graph the same
  // question the drop will ask, so what lights up can never disagree with what happens.
  // Hands back how many nodes could take it and, when none could, the reason the graph gave most
  // often, so the person holding the cable can be told why instead of watching every port fade out.
  markTargets(src) {
    if (!src) return null;
    const sig = isMod(src);
    this.pane.classList.add('wiring');
    let takers = 0;
    const seen = new Map();
    for (const el of this.nodesEl.querySelectorAll('.node')) {
      const id = +el.dataset.id,
        n = this.graph.nodes.get(id);
      if (!n) continue;
      let any = false;
      for (const p of el.querySelectorAll('.port.in')) {
        const no = this.graph.canEmit(src.id, id, +p.dataset.slot) ? null : this.graph.whyNot(src.id, id, +p.dataset.slot);
        p.classList.toggle('ok', !no);
        p.classList.toggle('no', !!no);
        any = any || !no;
        if (no && id !== src.id) seen.set(no, (seen.get(no) || 0) + 1);
      }
      // a signal dropped on a picture node drives one of its settings, so the node is a real target
      // even though none of its ports would take the cable. Mark it as such: left plain it would be
      // indistinguishable from a node the cable can't land on at all.
      const drives = sig && !isMod(n) && n.id !== src.id,
        wraps = this.graph.canWrap(src.id, id);
      el.classList.toggle('drives', drives);
      el.classList.toggle('wraps', wraps);
      el.classList.toggle('can-take', any || drives || wraps);
      if (any || drives || wraps) takers++;
    }
    let reason = null,
      best = 0;
    for (const [r, k] of seen) if (k > best) ((best = k), (reason = r));
    return { takers, reason };
  }
  clearTargets() {
    this.pane.classList.remove('wiring');
    for (const p of this.pane.querySelectorAll('.port.ok,.port.no')) p.classList.remove('ok', 'no');
    for (const el of this.pane.querySelectorAll('.node.can-take')) el.classList.remove('can-take', 'drives', 'wraps');
  }
  pinchDist() {
    const p = [...this.pointers.values()];
    return Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1;
  }
  move(e) {
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const d = this.drag;
    if (!d) return;
    if (d.type === 'pinch' && this.pointers.size >= 2) {
      // two fingers: zoom, and the spot between them follows the fingers
      const p = [...this.pointers.values()],
        mx = (p[0].x + p[1].x) / 2,
        my = (p[0].y + p[1].y) / 2,
        k = clamp((d.k0 * this.pinchDist()) / d.d0, 0.25, 1.8);
      this.view.k = k;
      this.view.x = mx - this.paneRect.x - d.wx * k;
      this.view.y = my - this.paneRect.y - d.wy * k;
      this.applyView();
      return;
    }
    if (d.type === 'pan') {
      const dx = e.clientX - d.sx,
        dy = e.clientY - d.sy;
      if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
      this.view.x = d.vx + dx;
      this.view.y = d.vy + dy;
      this.applyView();
    } else if (d.type === 'node') {
      const dx = (e.clientX - d.sx) / this.view.k,
        dy = (e.clientY - d.sy) / this.view.k;
      if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
      if (d.moved) {
        d.n.x = d.ox + dx;
        d.n.y = d.oy + dy;
        if (d.from)
          for (const [m, x, y] of d.from) {
            m.x = x + dx;
            m.y = y + dy;
            this.moveNode(m);
          }
        this.moveNode(d.n);
        this.drawCables();
      }
    } else if (d.type === 'box') {
      if (Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) > 6) d.moved = true;
      if (d.moved) this.boxPick(d, e.clientX, e.clientY);
    } else if (d.type === 'link') {
      if (d.sx != null && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 10 && !d.moved) return;
      d.moved = true;
      this.updateTemp(e);
      const t = document.elementFromPoint(e.clientX, e.clientY);
      this.pane.querySelectorAll('.drop').forEach(x => x.classList.remove('drop'));
      const dt = this.dropAt(e.clientX, e.clientY, d.sig, d.src);
      // A port that is faded out as "this cable can't go here" must not also swell up as the drop
      // target. Dropping on it still lands and still explains itself; it just isn't advertised.
      const hot = dt && !dt.port.classList.contains('no') ? dt.port : t?.closest(d.sig ? '.node:not(.is-mod)' : '.node.wraps');
      hot?.classList.add('drop');
    }
  }
  up(e) {
    this.pointers.delete(e.pointerId);
    const d = this.drag;
    if (!d) return;
    if (d.type === 'pinch') {
      if (this.pointers.size < 2) this.drag = null;
      return;
    }
    this.drag = null;
    this.tempPath.setAttribute('d', '');
    this.pane.querySelectorAll('.drop').forEach(x => x.classList.remove('drop'));
    if (d.type === 'link') this.clearTargets(); // arm() below lights them again if the cable is parked
    if (d.type === 'armed') {
      this.finishArmed(d.x, d.y);
      return;
    }
    if (d.type === 'link' && !d.moved && !d.detached) {
      this.arm(d.src, d.port);
      return;
    }
    if (d.type === 'box') {
      this.boxEl?.remove();
      this.boxEl = null;
      if (!d.moved) this.pickMany([]);
      return;
    }
    if (d.type === 'pan') {
      if (!d.moved) (this.many.size && this.pickMany([]), this.select(null));
    } else if (d.type === 'node') {
      if (!d.moved && d.group && !d.fresh) this.pickMany([...this.many].filter(id => id !== d.n.id));
      if (d.moved) {
        for (const [m] of d.from || []) {
          m.x = Math.round(m.x / 10) * 10;
          m.y = Math.round(m.y / 10) * 10;
          this.moveNode(m);
        }
        d.n.x = Math.round(d.n.x / 10) * 10;
        d.n.y = Math.round(d.n.y / 10) * 10;
        this.moveNode(d.n);
        this.drawCables();
        this.cb.commit('Move');
      }
    } else if (d.type === 'link') {
      const t = document.elementFromPoint(e.clientX, e.clientY),
        dt = this.dropAt(e.clientX, e.clientY, d.sig, d.src),
        inP = dt?.port || t?.closest('.port.in'),
        nodeEl = dt?.nodeEl || t?.closest('.node');
      if (d.sig) {
        if (inP && nodeEl && inP.classList.contains('sig')) {
          // signal into a signal tool (Trigger, Lag, Math…), like wiring CHOPs
          const dst = this.graph.nodes.get(+nodeEl.dataset.id);
          if (this.graph.connect(d.src.id, dst.id, +inP.dataset.slot, d.port)) {
            this.drawCables();
            this.refreshAll();
            this.cb.commit('Connect');
          } else this.cb.toast?.(this.graph.whyNot(d.src.id, dst.id, +inP.dataset.slot));
        } else if (nodeEl && !nodeEl.classList.contains('is-mod'))
          this.openParamMenu(e.clientX, e.clientY, this.graph.nodes.get(+nodeEl.dataset.id), d.src);
        else if (nodeEl) this.cb.toast?.('That signal has no input. Signal tools like Trigger, Lag and Math take a signal in.');
        else if (d.detached) {
          this.drawCables();
          this.refreshAll();
          this.cb.commit('Disconnect');
        } else if (d.moved) this.openAddMenu(e.clientX, e.clientY, d.src);
      } else if (inP && nodeEl) {
        const dst = this.graph.nodes.get(+nodeEl.dataset.id);
        if (this.graph.connect(d.src.id, dst.id, +inP.dataset.slot, d.port)) {
          const note = this.wake(dst, +inP.dataset.slot);
          this.drawCables();
          this.refreshAll();
          this.cb.commit('Connect');
          if (note) this.cb.toast?.(note, 5000);
        } else if (!this.emitInto(d.src, dst, +inP.dataset.slot, d.port))
          this.cb.toast?.(this.graph.whyNot(d.src.id, dst.id, +inP.dataset.slot));
      } else if (!nodeEl && d.moved) {
        this.addPort = d.port;
        this.openAddMenu(e.clientX, e.clientY, d.src);
      } else if (nodeEl && this.wrapOnto(d.src, this.graph.nodes.get(+nodeEl.dataset.id))) return;
      else {
        // dropped on a node with no port for it: this used to do nothing and say nothing
        if (nodeEl && +nodeEl.dataset.id !== d.src.id) this.cb.toast?.('That node has no input to connect to.');
        if (d.detached) {
          this.drawCables();
          this.refreshAll();
          this.cb.commit('Disconnect');
        }
      }
    }
  }
  // Tap an output dot, then tap a node (or one of its input dots) to connect, no dragging needed.
  arm(src, port = 0) {
    this.armed = src;
    this.armedPort = port;
    this.pane.classList.add('arming');
    this.pane.classList.toggle('arming-sig', isMod(src));
    this.pane
      .querySelectorAll('.port.out')
      .forEach(p => p.classList.toggle('armed', +p.dataset.id === src.id && (p.dataset.port | 0) === port));
    // Every port fading out at once used to look like a fault in the app. If nothing on the canvas can
    // take this cable, say so at once, with the reason the graph gave most often - usually that every
    // node left already feeds this one, so wiring back into it would be a loop.
    const m = this.markTargets(src);
    if (m && !m.takers)
      this.cb.toast?.(
        (m.reason || 'Nothing here can take this wire.') + ' Tap empty space to cancel, or Add node to make something new to feed.',
        6000,
      );
    else
      this.cb.toast?.(
        isMod(src)
          ? 'Now tap the node this signal should control, or a signal tool to feed it into.'
          : 'Now tap the node to connect it to. Tap empty space to cancel.',
      );
  }
  disarm() {
    this.armed = null;
    this.pane.classList.remove('arming', 'arming-sig');
    this.pane.querySelectorAll('.port.armed').forEach(p => p.classList.remove('armed'));
    this.clearTargets();
  }
  finishArmed(x, y) {
    const src = this.armed;
    this.disarm();
    if (!src) return;
    const t = document.elementFromPoint(x, y),
      nodeEl = t?.closest('.node');
    if (!nodeEl || +nodeEl.dataset.id === src.id) {
      this.cb.toast?.('Cancelled.', 1200);
      return;
    }
    const dst = this.graph.nodes.get(+nodeEl.dataset.id);
    if (isMod(src)) {
      if (!nodeEl.classList.contains('is-mod') && !t.closest('.port.in.sig')) {
        this.openParamMenu(x, y, dst, src);
        return;
      }
      if (!dst.inputs.length) {
        this.cb.toast?.('That signal has no input. Signal tools like Trigger, Lag and Math take a signal in.');
        return;
      }
      const sp = t.closest('.port.in.sig'),
        slot = sp
          ? +sp.dataset.slot
          : Math.max(
              0,
              dst.inputs.findIndex(s => s == null),
            );
      if (this.graph.connect(src.id, dst.id, slot)) {
        const note = this.wake(dst, slot);
        this.drawCables();
        this.refreshAll();
        this.cb.commit('Connect');
        this.cb.toast?.(note || 'Connected.', note ? 5000 : 1200);
      } else this.cb.toast?.(this.graph.whyNot(src.id, dst.id, slot));
      return;
    }
    let inP = t.closest('.port.in');
    if (!inP) {
      // No particular port was tapped, so pick the one the person almost certainly meant: the first
      // free port that would actually accept this cable, and failing that the first port at all.
      const ports = [...nodeEl.querySelectorAll('.port.in')],
        takes = slot => !this.graph.whyNot(src.id, dst.id, slot) || this.graph.canEmit(src.id, dst.id, slot);
      inP = ports.find(p => dst.inputs[+p.dataset.slot] == null && takes(+p.dataset.slot)) || ports[0];
    }
    if (!inP) {
      if (this.wrapOnto(src, dst)) return;
      this.cb.toast?.('That node has no inputs.');
      return;
    }
    if (this.graph.connect(src.id, dst.id, +inP.dataset.slot, this.armedPort)) {
      const note = this.wake(dst, +inP.dataset.slot);
      this.drawCables();
      this.refreshAll();
      this.cb.commit('Connect');
      this.cb.toast?.(note || 'Connected.', note ? 5000 : 1200);
      // Tap-to-connect used to blame a loop for every refusal, so a picture tapped onto a particle
      // node said "That would make a loop" and gave no clue what to do. Ask the graph for the real reason.
    } else if (!this.emitInto(src, dst, +inP.dataset.slot, this.armedPort))
      this.cb.toast?.(this.graph.whyNot(src.id, dst.id, +inP.dataset.slot), 5000);
  }
  updateTemp(e) {
    const d = this.drag;
    if (!d?.src) return;
    const w = this.toWorld(e.clientX, e.clientY);
    this.tempPath.setAttribute('class', 'cable temp' + (d.sig ? ' sig' : ''));
    this.tempPath.setAttribute('d', this.cablePath(this.outPort(d.src, d.port), w));
  }

  // Picking a node out does not open its settings: on a phone they come up as a card over half the map, which
  // got in the way of simply moving or wiring nodes. Once the settings are open (a double tap or double-click),
  // they follow whichever node is picked next, until closed or the empty map is tapped.
  select(id) {
    this.sel = id;
    if (id == null) this.settingsOpen = false;
    this.showSettings();
    this.refreshAll();
    this.drawCables();
    this.renderInspector();
    this.cb.onSelect?.(id, !!this.settingsOpen);
  }
  // ---------- several nodes at once ----------
  manyAt() {
    return [...this.many]
      .map(id => this.graph.nodes.get(id))
      .filter(Boolean)
      .map(n => [n, n.x, n.y]);
  }
  pickMany(ids) {
    this.many = new Set(ids.filter(id => this.graph.nodes.has(id)));
    this.refreshAll();
    this.cb.onMany?.(this.many.size, this.picking);
  }
  setPicking(on) {
    this.picking = on;
    if (on) this.closeSettings();
    this.pickMany(on && this.sel != null ? [this.sel] : []);
  }
  boxPick(d, x, y) {
    const r = this.pane.getBoundingClientRect();
    if (!this.boxEl) this.pane.append((this.boxEl = h('div', { class: 'many-box' })));
    const L = Math.min(d.sx, x),
      T = Math.min(d.sy, y),
      W = Math.abs(x - d.sx),
      H = Math.abs(y - d.sy);
    Object.assign(this.boxEl.style, { left: L - r.left + 'px', top: T - r.top + 'px', width: W + 'px', height: H + 'px' });
    const a = this.toWorld(L, T),
      b = this.toWorld(L + W, T + H),
      hit = [...this.graph.nodes.values()].filter(n => n.x < b.x && n.x + NODE_W > a.x && n.y < b.y && n.y + this.nodeH(n) > a.y);
    this.pickMany([...d.had, ...hit.map(n => n.id)]);
  }
  // The picked nodes as text that can be put back in this project or another one: the wires between them come along,
  // the wires to anything else do not. The Output stays where it is, since a project has just one.
  copyMany() {
    const ids = new Set([...(this.many.size ? this.many : [this.sel])].filter(id => this.graph.nodes.has(id)));
    const nodes = this.graph.toJSON().nodes.filter(n => ids.has(n.id) && n.type !== 'output');
    if (!nodes.length) return null;
    return JSON.stringify({ spectra: 'nodes', v: this.graph.toJSON().v, files: this.graph.cfg.files || {}, nodes });
  }
  // Put copied nodes in. keepOuter: a duplicate in the same project keeps the wires coming in from outside the group.
  pasteMany(text, keepOuter = false) {
    let from;
    try {
      from = JSON.parse(text);
    } catch {
      return 0;
    }
    if (from?.spectra !== 'nodes' || !Array.isArray(from.nodes) || !from.nodes.length) return 0;
    const g = this.graph,
      part = g.constructor.from({ v: from.v, nodes: from.nodes }),
      map = new Map(),
      raw = new Map(from.nodes.map(n => [n.id, n]));
    const ns = [...part.nodes.values()].filter(n => raw.has(n.id));
    let dx = 60,
      dy = 60;
    if (!keepOuter) {
      // in the middle of what is on the screen
      const c = this.toWorld(this.paneRect.x + this.paneRect.w / 2, this.paneRect.y + this.paneRect.h / 2),
        xs = ns.map(n => n.x),
        ys = ns.map(n => n.y);
      dx = c.x - (Math.min(...xs) + Math.max(...xs) + NODE_W) / 2;
      dy = c.y - (Math.min(...ys) + Math.max(...ys) + 120) / 2;
    }
    for (const n of ns) {
      const c = g.add(n.type, { x: Math.round((n.x + dx) / 10) * 10, y: Math.round((n.y + dy) / 10) * 10, params: n.params, name: n.name });
      for (const k of ['bypass', 'fx', 'com', 'exprs', 'block', '_inner']) if (n[k] !== undefined) c[k] = n[k];
      if (n.inputs.length > c.inputs.length) c.inputs = n.inputs.map(() => null);
      map.set(n.id, c);
      const file = from.files?.[n.id];
      if (typeof file === 'string') g.cfg.files = { ...(g.cfg.files || {}), [c.id]: file };
    }
    for (const n of ns) {
      const c = map.get(n.id),
        r = raw.get(n.id);
      (r.inputs || []).forEach((s, i) => {
        const to = map.get(s)?.id ?? (keepOuter && g.nodes.has(s) ? s : null);
        if (to != null) g.connect(to, c.id, i, r.from?.[i] | 0);
      });
      for (const m of r.mods || []) {
        const src = map.get(m.src)?.id ?? (keepOuter && g.nodes.has(m.src) ? m.src : null),
          b = src != null && g.bind(c.id, m.p, src, m.amt);
        if (b && m.mode === 'add') b.mode = 'add';
        else if (b) delete b.mode;
      }
    }
    this.sync();
    this.pickMany([...map.values()].map(n => n.id));
    this.cb.commit(keepOuter ? 'Duplicate' : 'Paste');
    this.cb.onPaste?.([...map.values()]);
    return map.size;
  }
  deleteMany() {
    const ids = [...this.many].filter(id => this.graph.nodes.get(id)?.type !== 'output');
    for (const id of ids) this.graph.remove(id);
    if (ids.includes(this.sel)) this.sel = null;
    this.sync();
    this.pickMany([]);
    this.cb.commit('Delete');
    this.cb.onView?.();
    return ids.length;
  }
  openSettings(id) {
    this.settingsOpen = true;
    this.select(id);
    this.cb.onOpen?.(id);
  }
  // On a phone the X puts the card away and leaves the node picked; on a computer, where the panel stays, it clears it.
  closeSettings() {
    if (!document.body.classList.contains('pb')) return this.select(null);
    this.settingsOpen = false;
    this.showSettings();
  }
  // the phone's settings card is only shown while open; on a computer the settings panel is always there
  showSettings() {
    document.body.classList.toggle('settings-open', !!this.settingsOpen && this.sel != null);
  }

  // ---------- menus ----------
  placeMenu(x, y) {
    const m = this.menuEl;
    m.hidden = false;
    const r = m.getBoundingClientRect();
    m.style.left = clamp(x, 8, innerWidth - r.width - 8) + 'px';
    m.style.top = clamp(y, 8, innerHeight - r.height - 8) + 'px';
  }
  closeMenu() {
    this.addPort = 0;
    this.menuEl.hidden = true;
    this.menuEl.replaceChildren();
  }
  openAddMenu(cx, cy, from, opts = {}) {
    const world = from
      ? this.toWorld(cx, cy)
      : (() => {
          this.measure();
          return this.toWorld(this.paneRect.x + this.paneRect.w / 2, this.paneRect.y + this.paneRect.h / 2);
        })();
    const m = this.menuEl;
    // dragged out of a signal: the signal tools are what can go next, so show them unfolded
    if (from && isMod(from)) this.openCats.add('choptool');
    m.className = 'menu add';
    m.replaceChildren();
    const q = h('input', {
      type: 'search',
      placeholder: 'Search nodes: blur, glitch, mesh…',
      'aria-label': 'Search nodes',
      autocomplete: 'off',
    });
    const list = h('div', { class: 'menu-list' }),
      tabs = h('div', { class: 'menu-tabs', role: 'toolbar', 'aria-label': 'Families' });
    const fits = d =>
      d.type !== 'output' &&
      (!d.inBlock || (this.blockHost && !opts.pick)) &&
      // footage and scans are kept per project, so they stay on the main graph
      !(this.blockHost && d.actions?.some(a => a.id === 'load' || a.id === 'loadscan' || a.id === 'loadmodel')) &&
      (opts.pick
        ? !isSigDef(d) && d.inputs > 0 && !d.noAddon
        : !from || (isMod(from) ? isSigDef(d) && d.inputs > 0 : !isSigDef(d) && d.inputs > 0));
    const draw = () => {
      list.replaceChildren();
      const t = q.value.trim().toLowerCase();
      let first = null;
      const favs = loadFavs();
      // one row per node: the node button, plus a star to keep it in Favourites
      const row = d => {
        const b = h(
          'button',
          {
            class: 'menu-item',
            style: `--cat:${famColor(d)}`,
            onclick: () => {
              this.closeMenu();
              if (opts.pick) opts.pick(d.type);
              else this.addNode(d.type, world, from);
            },
          },
          h('b', {}, h('span', { class: 'menu-fam', text: famOf(d) }), d.label),
          h('small', { text: d.desc }),
        );
        const on = favs.has(d.type);
        const star = h('button', {
          class: 'star' + (on ? ' on' : ''),
          'aria-label': (on ? 'Remove ' : 'Add ') + d.label + (on ? ' from' : ' to') + ' favourites',
          'aria-pressed': String(on),
          text: on ? '★' : '☆',
          onclick: e => {
            e.stopPropagation();
            const f = loadFavs();
            f.has(d.type) ? f.delete(d.type) : f.add(d.type);
            saveFavs(f);
            draw();
          },
        });
        first = first || b;
        return h('div', { class: 'menu-row' }, b, star);
      };
      const section = (label, color, items, open, key) => {
        if (!items.length) return;
        const head = h(
          'button',
          {
            class: 'menu-cat' + (key ? ' fold' : ''),
            style: `--cat:${color}`,
            'aria-expanded': String(open),
            onclick: key
              ? () => {
                  this.openCats.has(key) ? this.openCats.delete(key) : this.openCats.add(key);
                  draw();
                }
              : null,
          },
          h('span', { text: label }),
          key ? h('span', { class: 'menu-count', text: `${items.length} ${open ? '▾' : '▸'}` }) : null,
        );
        list.append(head);
        if (open) for (const d of items) list.append(row(d));
      };
      // blocks saved on this device
      const mine = opts.pick || (from && isMod(from)) ? [] : library().filter(e => !t || e.name.toLowerCase().includes(t));
      if (mine.length) {
        list.append(h('div', { class: 'menu-cat', style: '--cat:' + FAMILIES.COMP.color }, h('span', { text: 'COMP · My blocks' })));
        for (const e of mine) {
          const b = h(
            'button',
            {
              class: 'menu-item',
              style: `--cat:${FAMILIES.COMP.color}`,
              onclick: () => {
                this.closeMenu();
                this.addNode('block', world, from, { name: e.name, block: e.block, params: e.params });
              },
            },
            h('b', { text: e.name }),
            h('small', { text: blockSummary(e) }),
          );
          const del = h('button', {
            class: 'star',
            'aria-label': `Remove ${e.name} from My blocks`,
            title: 'Remove from My blocks',
            text: '✕',
            onclick: ev => {
              ev.stopPropagation();
              removeFromLibrary(e.name);
              draw();
            },
          });
          first = first || b;
          list.append(h('div', { class: 'menu-row' }, b, del));
        }
      }
      // the family tabs, like TouchDesigner's OP Create dialog: only families that have something that fits here
      const fam = this.menuFam || 'ALL',
        inFam = d => fam === 'ALL' || famOf(d) === fam,
        have = new Set(NODE_LIST.filter(fits).map(famOf));
      tabs.replaceChildren(
        ...['ALL', ...Object.keys(FAMILIES).filter(f => have.has(f))].map(f =>
          h('button', {
            class: 'menu-tab' + (f === fam ? ' on' : ''),
            'data-fam': f,
            style: f === 'ALL' ? '' : `--cat:${FAMILIES[f].color}`,
            title: f === 'ALL' ? 'Every family' : FAMILIES[f].name,
            'aria-pressed': String(f === fam),
            text: f === 'ALL' ? 'All' : f,
            onclick: () => {
              this.menuFam = f;
              draw();
            },
          }),
        ),
      );
      const shelfLabel = sid => `${SHELVES[sid][0]} · ${SHELVES[sid][1]}`;
      if (t) {
        // searching: every match, grouped by family and shelf
        for (const sid of Object.keys(SHELVES))
          section(
            shelfLabel(sid),
            FAMILIES[SHELVES[sid][0]].color,
            NODE_LIST.filter(d => shelfOf(d) === sid && inFam(d) && fits(d) && (d.label + ' ' + d.desc).toLowerCase().includes(t)),
            true,
          );
      } else {
        // browsing every family: favourites and top picks open, the shelves folded so the list stays short; one
        // family picked: all of its shelves open
        if (fam === 'ALL') {
          section(
            'Favourites',
            'var(--sig)',
            [...favs].map(k => NODE_TYPES[k]).filter(d => d && fits(d)),
            true,
          );
          section(
            'Top picks',
            'var(--wire)',
            TOP_PICKS.map(k => NODE_TYPES[k]).filter(d => d && fits(d) && !favs.has(d.type)),
            true,
          );
        }
        for (const sid of Object.keys(SHELVES))
          if (fam === 'ALL' || SHELVES[sid][0] === fam)
            section(
              shelfLabel(sid),
              FAMILIES[SHELVES[sid][0]].color,
              NODE_LIST.filter(d => shelfOf(d) === sid && fits(d)),
              fam !== 'ALL' || this.openCats.has(sid),
              fam === 'ALL' ? sid : null,
            );
      }
      if (!list.children.length) list.append(h('p', { class: 'menu-empty', text: 'No node matches. Try “blur”, “mesh” or “glitch”.' }));
      q.onkeydown = e => {
        if (e.key === 'Enter' && first) first.click();
        if (e.key === 'Escape') this.closeMenu();
      };
    };
    q.addEventListener('input', draw);
    draw();
    m.append(q, tabs, list);
    this.placeMenu(cx, cy);
    if (!matchMedia('(pointer:coarse)').matches) q.focus();
  }
  addNode(type, world, from, extra = {}) {
    const def = NODE_TYPES[type],
      n = this.graph.add(type, { x: Math.round((world.x - NODE_W / 2) / 10) * 10, y: Math.round((world.y - 20) / 10) * 10, ...extra });
    if (from && def.inputs && isMod(from) === isSigDef(def)) {
      if (!this.graph.connect(from.id, n.id, 0, this.addPort)) {
        const w = this.graph.emitInto(from.id, n.id, 0, this.addPort, this.between(from, n));
        if (w?.added) this.buildNode(w.em);
      }
      // one rule for both ways of wiring (see wake): this used to warp what came in, which turns a
      // 3D shape into a grey smear and reads as the wire having done nothing
      this.wake(n, 0);
    }
    this.buildNode(n);
    this.drawCables();
    this.refreshAll();
    this.select(n.id);
    this.cb.commit('Add ' + (extra.name || def.label));
    this.cb.onEmpty?.(false);
  }
  openParamMenu(cx, cy, node, src) {
    const def = NODE_TYPES[node.type],
      m = this.menuEl;
    m.className = 'menu params';
    m.replaceChildren();
    const ps = paramsOf(def, node).filter(p => p.t === 'range');
    const sname = src.name || NODE_TYPES[src.type].label;
    m.append(
      h('div', { class: 'menu-title', text: `Drive which control on ${node.name || def.label}?` }),
      h('div', { class: 'menu-sub', text: `Signal: ${sname}` }),
    );
    if (!ps.length) m.append(h('p', { class: 'menu-empty', text: 'This node has no sliders to drive.' }));
    const list = h('div', { class: 'menu-list' });
    for (const p of ps)
      list.append(
        h(
          'button',
          {
            class: 'menu-item slim',
            onclick: () => {
              this.closeMenu();
              this.graph.bind(node.id, p.k, src.id, 0.5);
              this.drawCables();
              this.refreshAll();
              this.select(node.id);
              this.cb.commit('Wire signal');
            },
          },
          h('b', { text: p.l }),
          node.mods.some(x => x.p === p.k && x.src === src.id) ? h('small', { text: 'already wired' }) : null,
        ),
      );
    m.append(list);
    this.placeMenu(cx, cy);
  }
  openSignalMenu(cx, cy, node, param) {
    // from a slider's wave button
    const m = this.menuEl,
      def = NODE_TYPES[node.type];
    m.className = 'menu params';
    m.replaceChildren();
    const p = paramsOf(def, node).find(q => q.k === param);
    m.append(h('div', { class: 'menu-title', text: `Animate “${p.l}”` }));
    const mods = [...this.graph.nodes.values()].filter(isMod);
    const list = h('div', { class: 'menu-list' });
    if (mods.length) list.append(h('div', { class: 'menu-cat', text: 'Use a signal already in the graph' }));
    for (const s of mods)
      list.append(
        h(
          'button',
          {
            class: 'menu-item slim',
            onclick: () => {
              this.closeMenu();
              this.graph.bind(node.id, param, s.id, 0.5);
              this.afterBind(node);
            },
          },
          h('b', { text: s.name || NODE_TYPES[s.type].label }),
        ),
      );
    list.append(h('div', { class: 'menu-cat', text: 'Or add a new one' }));
    for (const k of SIGNALS) {
      const t = SIGNAL_TYPE[k],
        d = NODE_TYPES[t];
      list.append(
        h(
          'button',
          {
            class: 'menu-item',
            onclick: () => {
              this.closeMenu();
              const sn = this.graph.add(t, { x: node.x - 20 + Math.random() * 40, y: node.y + this.nodeH(node) + 40 });
              this.graph.bind(node.id, param, sn.id, 0.5);
              this.buildNode(sn);
              this.afterBind(node);
            },
          },
          h('b', { text: d.label }),
          h('small', { text: d.desc }),
        ),
      );
    }
    m.append(list);
    this.placeMenu(cx, cy);
  }
  afterBind(node) {
    this.drawCables();
    this.refreshAll();
    this.renderInspector();
    this.cb.commit('Wire signal');
  }

  // ---------- inspector ----------
  renderInspector() {
    const box = this.inspector,
      n = this.graph.nodes.get(this.sel);
    box.replaceChildren();
    if (!n) {
      delete box.dataset.title;
      delete box.dataset.count;
      box.append(
        h(
          'div',
          { class: 'insp-empty' },
          h('h3', { text: 'Select a node' }),
          h('p', {
            text: 'Click any node to tune it here. Drag from a round port to connect nodes. Drag a yellow signal port onto a node to animate one of its controls.',
          }),
          h('p', { class: 'hint', text: 'Double-click the canvas to add a node.' }),
        ),
      );
      return;
    }
    const def = NODE_TYPES[n.type],
      mod = isMod(n);
    box.style.setProperty('--cat', famColor(def));
    // the card's title bar on a phone: "TWIST / PARAMS · 03"
    box.dataset.title = `${(n.name || def.label).toUpperCase()} / ${mod ? 'SIGNAL' : 'PARAMS'}`;
    box.dataset.count = String(paramsOf(def, n).filter(p => shown(p, n.params)).length).padStart(2, '0');
    const name = h('input', {
      class: 'insp-name',
      value: n.name || '',
      placeholder: def.label,
      'aria-label': 'Node name',
      maxlength: 40,
      oninput: () => {
        n.name = name.value;
        box.dataset.title = `${(n.name || def.label).toUpperCase()} / ${mod ? 'SIGNAL' : 'PARAMS'}`;
        this.refreshNode(n);
        this.drawCables();
      },
      onchange: () => this.cb.commit('Rename'),
    });
    const tools = h(
      'div',
      { class: 'insp-tools' },
      mod
        ? null
        : this.tool(ICON.eye, 'View in output', () => {
            this.graph.viewId = this.graph.viewId === n.id ? null : n.id;
            this.refreshAll();
            this.cb.onView?.();
          }),
      def.type === 'output'
        ? null
        : this.tool(ICON.bypass, 'Bypass', () => {
            n.bypass = !n.bypass;
            this.refreshNode(n);
            this.cb.commit('Bypass');
          }),
      this.tool(ICON.dice, 'Randomize settings', () => {
        Object.assign(n.params, randomParams(n.type));
        this.refreshNode(n);
        this.renderInspector();
        this.cb.commit('Randomize');
      }),
      def.type === 'output'
        ? null
        : this.tool(ICON.dup, 'Duplicate', () => {
            const c = this.graph.clone(n.id);
            this.buildNode(c);
            this.select(c.id);
            this.cb.commit('Duplicate');
          }),
      mod || ['src', 'out'].includes(def.cat) ? null : this.tool(ICON.pack, 'Pack into a Block', () => this.cb.pack?.(n)),
      def.type === 'output' ? null : this.tool(ICON.trash, 'Delete node', () => this.deleteSel()),
      Object.assign(
        this.tool(ICON.x, 'Close settings', () => this.closeSettings()),
        { className: 'icon-btn insp-close' },
      ),
    );
    box.append(
      h('div', { class: 'insp-head' }, h('span', { class: 'insp-type', text: def.label }), tools),
      name,
      // on a computer it is cut to two lines, so the sliders come first; a click shows the rest
      h('p', { class: 'insp-desc', text: def.desc, title: def.desc, onclick: e => e.currentTarget.classList.toggle('all') }),
    );
    // an action with `when` shows only while it applies (an effector's Put a Cloner in front of it)
    const acts = (def.actions || []).filter(a => !a.when || a.when(n));
    if (acts.length) {
      const row = h('div', { class: 'insp-actions' });
      for (const a of acts)
        row.append(
          h('button', {
            class: 'btn',
            'data-action': a.id,
            text: this.cb.actionLabel?.(n, a) || a.label,
            onclick: () => this.cb.action?.(n, a.id),
          }),
        );
      box.append(row);
    }
    // What is plugged into each port, by name. The old version only said "nothing connected yet",
    // which told you neither what the ports are for nor what is already in them.
    if (def.inputs && n.inputs.length) {
      const list = h('ul', { class: 'insp-ports' });
      n.inputs.forEach((s, i) => {
        const from = s != null && this.graph.nodes.get(s);
        list.append(
          h(
            'li',
            { class: from ? 'on' : def.optionalInput || i > 0 ? '' : 'want' },
            h('span', { class: 'ip-name', text: portLabel(def, i) }),
            h('span', {
              class: 'ip-src',
              text: from
                ? '← ' +
                  (from.name || NODE_TYPES[from.type].label) +
                  (n.from?.[i] ? ' · ' + NODE_TYPES[from.type].outPorts?.[n.from[i]] : '')
                : // a particle port left empty is not merely empty: the node runs a demo fountain
                  def.popIn?.includes(i)
                  ? 'nothing plugged in — showing demo particles'
                  : 'nothing plugged in',
            }),
          ),
        );
      });
      box.append(list);
      if (!n.inputs.some(x => x != null) && !def.optionalInput)
        box.append(
          h('p', {
            class: 'insp-hint',
            text: 'Drag from another node’s round port on the right onto one of this node’s ports on the left.',
          }),
        );
    }
    if (n.type === 'block') box.append(this.blockInfo(n));
    if (this.blockHost && n.type !== 'output')
      box.append(h('p', { class: 'insp-hint', text: 'Inside a Block: press ⊞ beside a setting to show it on the Block.' }));
    if (!mod && def.params.some(p => p.t === 'range') && !def.dynParams) {
      const row = h('div', { class: 'insp-presets' }, h('span', { class: 'insp-pl', text: 'Quick looks' }));
      const apply = p => {
        // some settings are a choice of what to listen to or look at, not of how it looks: a Quick look keeps them
        // (picking one used to switch Sound spots straight back to the demo bird song)
        const keep = Object.fromEntries((def.keepOnPreset || []).map(k => [k, n.params[k]]));
        Object.assign(n.params, defaultsFor(def), p || {}, keep);
        this.renderInspector();
        this.cb.live?.();
        this.cb.commit('Preset');
      };
      for (const pr of def.presets || []) row.append(h('button', { class: 'chip', onclick: () => apply(pr.p), text: pr.n }));
      row.append(h('button', { class: 'chip ghost', onclick: () => apply(null), text: 'Reset' }));
      box.append(row);
    }
    const form = h('div', { class: 'insp-form' });
    // sliders that only matter for some settings (e.g. "Angle" only for the Directional mode) hide until they do
    const ruled = [];
    // settings the node builds for itself (shader uniforms, a Block's published controls) sit in their own box,
    // rebuilt when they change, after the setting named by def.dynAfter (or first)
    let dynBox = null;
    if (def.dynParams) {
      dynBox = h('div', { class: 'dyn-form' });
      this.fillDyn(dynBox, n, def, mod);
    }
    // TouchDesigner's parameter pages: each group of settings (the G headings in a node's list) is a page
    // with its own tab, and picture nodes add a Common page. Before this the headings were never drawn,
    // so a node with forty settings showed them as one long list.
    const first = def.label.length <= 12 ? def.label : 'Main',
      pages = [];
    let cur = null;
    for (const p of def.params) {
      if (p.t === 'group') {
        cur = { name: p.l, rows: [] };
        pages.push(cur);
        continue;
      }
      if (!cur) pages.push((cur = { name: first, rows: [] }));
      if (p.inWheel) continue; // drawn with its wheel
      const row =
        p.t === 'code'
          ? this.codeRow(n, def, p, dynBox)
          : p.wheel
            ? this.wheelRow(n, def, p, mod)
            : p.pad
              ? this.padRow(n, p)
              : this.paramRow(n, def, p, mod);
      if (p.when) ruled.push([p, row]);
      cur.rows.push(row);
      if (dynBox && def.dynAfter === p.k) cur.rows.push(dynBox);
    }
    const live = pages.filter(pg => pg.rows.length);
    if (dynBox && !def.dynAfter) (live[0] || (live[0] = { name: first, rows: [] })).rows.unshift(dynBox);
    if (hasCommon(def)) live.push({ name: 'Common', rows: [this.commonPage(n, def)] });
    const vis = () => {
      for (const [p, row] of ruled) row.hidden = !shown(p, n.params);
    };
    if (live.length < 2) for (const pg of live) form.append(...pg.rows);
    else {
      const names = live.map(pg => pg.name),
        want = this.pageOf[def.type],
        on = names.includes(want) ? want : names[0];
      const tabs = h('div', { class: 'insp-pages', role: 'tablist', 'aria-label': 'Setting pages' });
      for (const pg of live) {
        const body = h('div', { class: 'insp-page', role: 'tabpanel', 'data-page': pg.name }, ...pg.rows);
        body.hidden = pg.name !== on;
        const tab = h('button', {
          class: 'insp-page-tab' + (pg.name === on ? ' on' : ''),
          role: 'tab',
          'aria-selected': String(pg.name === on),
          'data-page': pg.name,
          text: pg.name,
          onclick: () => {
            this.pageOf[def.type] = pg.name;
            for (const b of tabs.children) {
              const me = b.dataset.page === pg.name;
              b.classList.toggle('on', me);
              b.setAttribute('aria-selected', String(me));
            }
            for (const d of form.querySelectorAll(':scope > .insp-page')) d.hidden = d.dataset.page !== pg.name;
          },
        });
        tabs.append(tab);
        form.append(body);
      }
      form.prepend(tabs);
    }
    vis();
    form.addEventListener('change', vis);
    form.addEventListener('input', vis);
    box.append(form);
    if (!mod && def.type !== 'output') box.append(this.addonSection(n));
  }
  // TouchDesigner's Common page: the size the node draws at, its pixel format, how it looks scaled, Lock,
  // and what it costs. Kept in n.com, apart from the node's own settings.
  commonPage(n, def) {
    const c = { ...COM_DEFAULTS, ...(n.com || {}) },
      wrap = h('div', { class: 'insp-common' });
    const save = label => {
      n.com = cleanCom(c);
      if (!n.com) delete n.com;
      this.refreshNode(n);
      this.cb.live?.();
      this.cb.commit(label);
      fill();
    };
    const pick = (k, label, opts) => {
      const id = `com-${n.id}-${k}`,
        sel = h(
          'select',
          {
            id,
            onchange: () => {
              c[k] = +sel.value;
              save(label);
            },
          },
          opts.map((o, i) => h('option', { value: i, text: o })),
        );
      sel.value = c[k];
      return h('div', { class: 'row inline' }, h('label', { for: id, text: label }), h('span', { class: 'row-ctl' }, sel));
    };
    const num = (k, label) => {
      const id = `com-${n.id}-${k}`,
        inp = h('input', {
          id,
          type: 'number',
          min: 8,
          max: 4096,
          step: 1,
          value: c[k],
          class: 'com-num',
          onchange: () => {
            const v = Math.round(+inp.value);
            c[k] = Number.isFinite(v) ? Math.max(8, Math.min(4096, v)) : COM_DEFAULTS[k];
            inp.value = c[k];
            save(label);
          },
        });
      return h('div', { class: 'row inline' }, h('label', { for: id, text: label }), h('span', { class: 'row-ctl' }, inp));
    };
    const lockId = `com-${n.id}-lock`,
      lock = h('input', {
        type: 'checkbox',
        id: lockId,
        onchange: () => {
          c.lock = lock.checked;
          save(c.lock ? 'Lock' : 'Unlock');
        },
      });
    lock.checked = c.lock;
    const custom = h('div', { class: 'com-custom' }, num('w', 'Width'), num('h', 'Height')),
      info = h('p', { class: 'com-info', 'aria-live': 'polite' });
    const fill = () => {
      custom.hidden = c.res !== 5;
      const r = this.cb.nodeInfo?.(n);
      info.textContent = r
        ? `${r.w} × ${r.h} · ${r.fmt}${r.ms != null ? ` · draws in ${r.ms < 0.1 ? '<0.1' : r.ms.toFixed(1)} ms` : ''}${c.lock ? ' · locked' : ''}`
        : 'Not drawn yet: wire it toward the Output or press its eye to see it.';
    };
    wrap.append(
      pick('res', 'Resolution', RES_OPTS),
      custom,
      pick('fmt', 'Pixel format', FMT_OPTS),
      pick('filt', 'Smoothness', FILT_OPTS),
      h(
        'div',
        { class: 'row inline' },
        h('label', { for: lockId, text: 'Lock (keep this picture)' }),
        h('span', { class: 'row-ctl' }, h('span', { class: 'switch' }, lock, h('i'))),
      ),
      info,
    );
    fill();
    // the cost changes as it runs: refresh the line while the page is open
    clearInterval(this.comTimer);
    this.comTimer = setInterval(() => (wrap.isConnected ? fill() : clearInterval(this.comTimer)), 1000);
    return wrap;
  }
  // Add-on effects: any effect can be attached to just this node, like a mini chain inside it.
  addonSection(n) {
    n.fx = n.fx || [];
    const wrap = h(
      'section',
      { class: 'insp-fx', 'aria-label': 'Add-on effects' },
      h(
        'div',
        { class: 'fx-head' },
        h('h4', { text: 'Add-on effects' }),
        h('span', { class: 'fx-sub', text: 'These change only this node, not the rest of the chain.' }),
      ),
    );
    const changed = label => {
      this.refreshNode(n);
      this.cb.live?.();
      this.cb.commit(label);
    };
    n.fx.forEach((a, i) => {
      const ad = NODE_TYPES[a.type];
      if (!ad) return;
      const fake = { id: `${n.id}x${a.id}`, params: a.params, mods: [] };
      const on = h('input', {
        type: 'checkbox',
        checked: a.on,
        'aria-label': `Turn ${ad.label} on or off`,
        onchange: () => {
          a.on = on.checked;
          card.classList.toggle('off', !a.on);
          changed('Add-on on/off');
        },
      });
      const seg = (v, text) =>
        h('button', {
          class: 'seg' + (a.scope === v ? ' on' : ''),
          'aria-pressed': String(a.scope === v),
          text,
          onclick: () => {
            a.scope = v;
            this.renderInspector();
            changed('Add-on scope');
          },
        });
      const mv = (d, label, icon) =>
        h('button', {
          class: 'icon-btn tiny',
          'aria-label': label,
          title: label,
          text: icon,
          disabled: i + d < 0 || i + d >= n.fx.length,
          onclick: () => {
            const j = i + d;
            [n.fx[i], n.fx[j]] = [n.fx[j], n.fx[i]];
            this.renderInspector();
            changed('Reorder add-ons');
          },
        });
      const rm = h('button', {
        class: 'icon-btn tiny',
        'aria-label': `Remove ${ad.label}`,
        title: 'Remove',
        text: '✕',
        onclick: () => {
          n.fx.splice(i, 1);
          this.renderInspector();
          changed('Remove add-on');
        },
      });
      const slider = (label, key, min, max, step) => {
        const id = `fx-${n.id}-${a.id}-${key}`;
        const out = h('output', { for: id, text: String(Math.round(a[key] * 100)) + '%' });
        const inp = h('input', {
          type: 'range',
          id,
          min,
          max,
          step,
          value: a[key],
          oninput: () => {
            a[key] = +inp.value;
            out.textContent = Math.round(a[key] * 100) + '%';
            this.cb.live?.();
          },
          onchange: () => this.cb.commit('Add-on ' + label),
        });
        return h('div', { class: 'row range' }, h('label', { for: id, text: label }), out, inp);
      };
      const settings = h('details', { class: 'fx-set' }, h('summary', { text: `${ad.label} settings` }));
      for (const p of ad.params) {
        const r = this.paramRow(fake, ad, p, true);
        r.querySelectorAll('.wave-btn, .expr-btn').forEach(x => x.remove());
        settings.append(r);
      }
      const card = h(
        'div',
        { class: 'fx-card' + (a.on ? '' : ' off'), style: `--cat:${ad ? famColor(ad) : 'var(--wire)'}` },
        h(
          'div',
          { class: 'fx-top' },
          h('label', { class: 'fx-name' }, on, h('b', { text: ad.label })),
          mv(-1, 'Move up', '↑'),
          mv(1, 'Move down', '↓'),
          rm,
        ),
        h(
          'div',
          { class: 'fx-scope', role: 'group', 'aria-label': 'What it changes' },
          seg(0, 'Just this node’s part'),
          seg(1, 'Whole output'),
        ),
        slider('Amount', 'mix', 0, 1, 0.01),
        a.scope === 1 ? null : slider('Part detection', 'thr', 0.005, 0.3, 0.005),
        settings,
      );
      wrap.append(card);
    });
    const addBtn = h('button', {
      class: 'btn fx-add',
      text: '+ Add an effect to this node',
      onclick: ev => {
        const r = ev.currentTarget.getBoundingClientRect();
        this.openAddMenu(r.left, Math.max(60, r.top - 320), null, {
          pick: type => {
            const id = (n.fx.reduce((m, a) => Math.max(m, a.id), 0) || 0) + 1;
            n.fx.push({ id, type, params: defaultsFor(NODE_TYPES[type]), scope: 0, on: true, mix: 1, thr: 0.04 });
            this.renderInspector();
            changed('Add-on ' + NODE_TYPES[type].label);
            requestAnimationFrame(() => this.inspector.querySelector('.fx-card:last-of-type')?.scrollIntoView({ block: 'nearest' }));
          },
        });
      },
    });
    wrap.append(addBtn);
    return wrap;
  }
  tool(icon, label, fn) {
    const b = h('button', { class: 'icon-btn', title: label, 'aria-label': label, onclick: fn });
    b.innerHTML = icon;
    return b;
  }
  deleteSel() {
    if (this.many.size) return void this.deleteMany();
    const n = this.graph.nodes.get(this.sel);
    if (!n || n.type === 'output') return;
    this.graph.remove(n.id);
    this.sel = null;
    this.sync();
    this.cb.commit('Delete');
    this.cb.onView?.();
  }
  // A colour wheel: a disc to drag for which colour and how much of it, and a slider under it for how bright. It is
  // three ordinary settings underneath (across, up, brightness), so anything already driving those still works.
  wheelRow(n, def, p, mod) {
    const kx = p.k,
      { y: ky, m, name } = p.wheel,
      commit = () => this.cb.commit('Colour ' + name),
      dot = h('i', { class: 'wh-dot' }),
      out = h('output', { class: 'wh-out' });
    const disc = h('div', {
      class: 'wh-disc',
      role: 'slider',
      tabindex: 0,
      'aria-label': `${name} colour`,
      'aria-valuemin': 0,
      'aria-valuemax': 100,
    });
    const show = () => {
      const x = +n.params[kx] || 0,
        y = +n.params[ky] || 0,
        amt = Math.round(Math.min(1, Math.hypot(x, y)) * 100),
        a = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
      dot.style.left = 50 + x * 50 + '%';
      dot.style.top = 50 - y * 50 + '%';
      const hue = ['red', 'orange', 'yellow', 'green', 'green', 'teal', 'cyan', 'blue', 'blue', 'purple', 'pink', 'rose'][
        Math.round(a / 30) % 12
      ];
      out.textContent = amt ? `${hue} ${amt}` : 'no tint';
      disc.setAttribute('aria-valuenow', amt);
      disc.setAttribute('aria-valuetext', out.textContent);
    };
    const put = (x, y) => {
      const l = Math.max(1, Math.hypot(x, y));
      n.params[kx] = +(x / l).toFixed(3);
      n.params[ky] = +(y / l).toFixed(3);
      show();
      this.cb.live?.();
    };
    let grab = null,
      lastTap = 0;
    disc.addEventListener('pointerdown', e => {
      e.preventDefault();
      disc.setPointerCapture?.(e.pointerId);
      const now = performance.now();
      if (now - lastTap < 320) {
        lastTap = 0;
        put(0, 0);
        commit();
        return;
      }
      lastTap = now;
      // the dot moves by as much as the finger does, slowed down for fine work, and never jumps to the finger
      grab = { x: e.clientX, y: e.clientY, px: +n.params[kx] || 0, py: +n.params[ky] || 0, r: disc.clientWidth / 2, moved: false };
    });
    disc.addEventListener('pointermove', e => {
      if (!grab) return;
      const dx = e.clientX - grab.x,
        dy = e.clientY - grab.y;
      if (!grab.moved && Math.hypot(dx, dy) < 2) return;
      grab.moved = true;
      lastTap = 0;
      const k = (e.shiftKey ? 0.2 : 0.75) / grab.r;
      put(grab.px + dx * k, grab.py - dy * k);
    });
    const drop = () => {
      if (grab?.moved) commit();
      grab = null;
    };
    disc.addEventListener('pointerup', drop);
    disc.addEventListener('pointercancel', drop);
    disc.addEventListener('keydown', e => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
      if (!d && e.key !== 'Home') return;
      e.preventDefault();
      if (d) put((+n.params[kx] || 0) + d[0] * 0.03, (+n.params[ky] || 0) + d[1] * 0.03);
      else put(0, 0);
      commit();
    });
    disc.append(dot);
    show();
    const mp = def.params.find(q => q.k === m);
    return h(
      'div',
      { class: 'row wheel' },
      h('div', { class: 'wh-head' }, h('b', { text: name }), out),
      disc,
      mp ? this.paramRow(n, def, { ...mp, l: 'Brightness' }, mod) : null,
    );
  }
  // The node's own picture, to draw spots on: drag to make one, drag one to move it, tap one to take it away.
  // They are kept as text, "x,y,wide,high;...", in parts of the picture from its top left corner.
  padRow(n, p) {
    const read = () =>
        String(n.params[p.k] || '')
          .split(';')
          .map(q => q.split(',').map(Number))
          .filter(q => q.length === 4 && q.every(Number.isFinite)),
      cv = h('canvas', { class: 'pad-cv', role: 'img', 'aria-label': p.l + ': drag on the picture' }),
      note = h('span', { class: 'pad-note' }),
      g = cv.getContext('2d'),
      pic = document.createElement('canvas'),
      snap = v => Math.round(v * 100) / 100;
    let L = read(),
      drag = null;
    const put = (done, what) => {
      n.params[p.k] = L.map(q => q.map(v => +v.toFixed(3)).join()).join(';');
      this.cb.live?.();
      if (done) this.cb.commit(what);
    };
    const wipe = h('button', {
      class: 'btn pad-clear',
      type: 'button',
      text: 'Clear spots',
      onclick: () => {
        L = [];
        put(true, 'Clear spots');
        draw();
      },
    });
    const draw = () => {
      const w = cv.width,
        t = cv.height;
      g.drawImage(pic, 0, 0, w, t);
      if (L.length) {
        g.fillStyle = 'rgba(0,0,0,.45)';
        g.beginPath();
        g.rect(0, 0, w, t);
        g.fill();
      }
      for (const [x, y, a, b] of L) {
        g.save();
        g.beginPath();
        g.rect(x * w, y * t, a * w, b * t);
        g.clip();
        g.drawImage(pic, 0, 0, w, t);
        g.restore();
        g.lineWidth = 3;
        g.strokeStyle = '#000';
        g.strokeRect(x * w, y * t, a * w, b * t);
        g.lineWidth = 1.5;
        g.strokeStyle = '#fff';
        g.strokeRect(x * w, y * t, a * w, b * t);
      }
      note.textContent = L.length
        ? `${L.length} spot${L.length > 1 ? 's' : ''}. Drag one to move it, tap it to remove it.`
        : 'Drag on the picture to draw a spot. With none, boxes can go anywhere.';
      wipe.disabled = !L.length;
    };
    // the picture is asked for again every so often, while the page it is on is the one being looked at
    const look = first => {
      if (!first && !cv.isConnected) return;
      if ((first || cv.offsetParent) && !(drag && drag.i != null)) {
        const im = this.cb.picture?.(n, 320);
        if (im) {
          if (pic.width !== im.width || pic.height !== im.height) ((pic.width = cv.width = im.width), (pic.height = cv.height = im.height));
          pic.getContext('2d').putImageData(im, 0, 0);
        } else if (first) ((pic.width = cv.width = 320), (pic.height = cv.height = 180));
        draw();
      }
      setTimeout(look, 400);
    };
    const at = e => {
      const r = cv.getBoundingClientRect();
      return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))];
    };
    cv.addEventListener('pointerdown', e => {
      e.preventDefault();
      cv.setPointerCapture?.(e.pointerId);
      const [x, y] = at(e),
        i = L.findLastIndex(q => x >= q[0] && x <= q[0] + q[2] && y >= q[1] && y <= q[1] + q[3]);
      drag = { x, y, i, from: i >= 0 ? [...L[i]] : null, moved: false, px: e.clientX, py: e.clientY };
    });
    cv.addEventListener('pointermove', e => {
      if (!drag) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.px, e.clientY - drag.py) < 5) return;
      const [x, y] = at(e);
      if (!drag.moved && drag.i < 0) drag.i = L.push([0, 0, 0, 0]) - 1;
      drag.moved = true;
      const f = drag.from;
      L[drag.i] = f
        ? [snap(Math.max(0, Math.min(1 - f[2], f[0] + x - drag.x))), snap(Math.max(0, Math.min(1 - f[3], f[1] + y - drag.y))), f[2], f[3]]
        : [snap(Math.min(x, drag.x)), snap(Math.min(y, drag.y)), snap(Math.abs(x - drag.x)), snap(Math.abs(y - drag.y))];
      draw();
    });
    const drop = e => {
      if (!drag) return;
      const { i, moved, from } = drag;
      drag = null;
      if (e.type === 'pointercancel') L = read();
      else if (moved) {
        if (L[i][2] < 0.02 || L[i][3] < 0.02) L.splice(i, 1);
        put(true, from ? 'Move a spot' : 'Draw a spot');
      } else if (i >= 0) {
        L.splice(i, 1);
        put(true, 'Remove a spot');
      }
      draw();
    };
    cv.addEventListener('pointerup', drop);
    cv.addEventListener('pointercancel', drop);
    look(true);
    return h('div', { class: 'row pad' }, h('div', { class: 'pad-head' }, h('b', { text: p.l }), wipe), cv, note);
  }
  paramRow(n, def, p, mod) {
    const id = `p-${n.id}-${p.k}`;
    const commit = () => this.cb.commit('Edit ' + p.l);
    // inside a Block, a published setting is set from the Block: keep the two in step
    const host = this.blockHost,
      pk = host && this.graph.nodes.get(n.id) === n && isPublished(host, n, p.k) ? pubKey(n.id, p.k) : null;
    if (pk && host.params[pk] !== undefined) n.params[p.k] = host.params[pk];
    const pub = this.pubBtn(n, p);
    const set = v => {
      n.params[p.k] = v;
      if (pk) host.params[pk] = v;
      this.cb.live?.();
    };
    if (p.t === 'range') {
      const out = h('output', { for: id });
      const fmt = v => fmtParam(p, v);
      out.textContent = fmt(n.params[p.k]);
      const input = h('input', {
        type: 'range',
        id,
        min: p.min,
        max: p.max,
        step: p.step,
        value: n.params[p.k],
        oninput: () => {
          set(+input.value);
          out.textContent = fmt(+input.value);
          this.refreshRead(n);
        },
        onchange: commit,
      });
      const wave = h('button', {
        class: 'wave-btn' + (n.mods.some(m => m.p === p.k) ? ' on' : ''),
        title: 'Animate with a signal',
        'aria-label': `Animate ${p.l}`,
        onclick: ev => {
          const r = ev.currentTarget.getBoundingClientRect();
          this.openSignalMenu(r.left, r.bottom + 4, n, p.k);
        },
      });
      wave.innerHTML = ICON.wave;
      // TouchDesigner's expression mode: a formula in place of the value, worked out every frame
      const hasEx = !!n.exprs?.[p.k];
      const fx = h('button', {
        class: 'expr-btn' + (hasEx ? ' on' : ''),
        title: 'Type a formula instead of a value',
        'aria-label': `Formula for ${p.l}`,
        'aria-pressed': String(hasEx),
        text: 'ƒ',
        onclick: () => {
          const nx = row.nextElementSibling,
            open = nx?.classList.contains('expr-row') ? nx : null;
          if (open && !n.exprs?.[p.k]) return open.remove();
          if (!open) row.after(this.exprRow(n, p, fx, input));
          row.nextElementSibling?.querySelector('input')?.focus();
        },
      });
      if (hasEx) input.classList.add('by-expr');
      const row = h('div', { class: 'row range' + (pub ? ' has-pub' : '') }, h('label', { for: id, text: p.l }), out, pub, fx, wave, input);
      const binds = n.mods.filter(m => m.p === p.k);
      if (!binds.length && !hasEx) return row;
      const wrap = h('div', { class: 'row-wrap' }, row);
      if (hasEx) wrap.append(this.exprRow(n, p, fx, input));
      for (const m of binds) {
        const s = this.graph.nodes.get(m.src);
        const amt = h('input', {
          type: 'range',
          min: -2,
          max: 2,
          step: 0.05,
          value: m.amt,
          'aria-label': 'Swing amount',
          oninput: () => {
            m.amt = +amt.value;
          },
          onchange: () => this.cb.commit('Swing'),
        });
        const rm = h('button', {
          class: 'icon-btn tiny',
          title: 'Remove signal',
          'aria-label': 'Remove signal',
          onclick: () => {
            this.graph.unbind(n.id, m.p, m.src);
            this.afterBind(n);
          },
        });
        rm.innerHTML = ICON.x;
        // how the signal moves the slider: around where it is set, or only upwards from it (for sounds and hits)
        const mode = h(
          'select',
          {
            class: 'bind-mode',
            'aria-label': 'How the signal moves this control',
            onchange: () => {
              if (mode.value === 'add') m.mode = 'add';
              else delete m.mode;
              this.cb.commit('Signal mode');
            },
          },
          h('option', { value: 'around', text: 'swings' }),
          h('option', { value: 'add', text: 'pushes up' }),
        );
        mode.value = m.mode === 'add' ? 'add' : 'around';
        wrap.append(
          h(
            'div',
            { class: 'bind' },
            h('span', { class: 'bind-name', text: s?.name || NODE_TYPES[s?.type]?.label || 'signal' }),
            mode,
            amt,
            rm,
          ),
        );
      }
      return wrap;
    }
    if (p.t === 'select') {
      const sel = h(
        'select',
        {
          id,
          onchange: () => {
            set(+sel.value);
            commit();
            // Picking Microphone or The video's own sound used to change nothing on its own: the listening only
            // started from a separate button above, so the node sat silent and looked broken. Run that button's
            // action here instead. Choosing from the menu is itself the tap a browser wants before it will open
            // the microphone or play a video's sound, and the action is a no-op if it is already on.
            if (p.k === 'src') {
              const d = NODE_TYPES[n.type],
                has = id => (d.actions || []).some(a => a.id === id),
                v = +sel.value,
                act =
                  p.opts[v] === 'My audio file' && has('loadsong')
                    ? 'usesong'
                    : v === (d.micSrc ?? 1) && has('mic')
                      ? 'mic'
                      : v === 3 && has('footsound')
                        ? 'footsound'
                        : null;
              if (act) this.cb.action?.(n, act);
            }
          },
        },
        p.opts.map((o, i) => h('option', { value: i, text: o })),
      );
      sel.value = n.params[p.k];
      return h('div', { class: 'row inline' }, h('label', { for: id, text: p.l }), h('span', { class: 'row-ctl' }, pub, sel));
    }
    if (p.t === 'bool') {
      const c = h('input', {
        type: 'checkbox',
        id,
        onchange: () => {
          set(c.checked);
          commit();
        },
      });
      c.checked = !!n.params[p.k];
      return h(
        'div',
        { class: 'row inline' },
        h('label', { for: id, text: p.l }),
        h('span', { class: 'row-ctl' }, pub, h('span', { class: 'switch' }, c, h('i'))),
      );
    }
    if (p.t === 'color') {
      const c = h('input', { type: 'color', id, value: n.params[p.k], oninput: () => set(c.value), onchange: commit });
      return h('div', { class: 'row inline' }, h('label', { for: id, text: p.l }), h('span', { class: 'row-ctl' }, pub, c));
    }
    // a text picked from a list the node makes up as it goes, such as the columns of its file
    if (p.t === 'text' && p.choices) {
      const s = h('select', { id, onchange: () => (set(s.value), commit()) }),
        L = p.choices(n, this.graph),
        now = n.params[p.k];
      if (!L.some(o => o.v === now)) L.push({ v: now, l: now + ' (not in this file)' });
      for (const o of L) s.append(h('option', { value: o.v, text: o.l }));
      s.value = now;
      return h('div', { class: 'row inline' }, h('label', { for: id, text: p.l }), s);
    }
    if (p.t === 'text') {
      const t = h(p.rows > 1 ? 'textarea' : 'input', { id, rows: p.rows, oninput: () => set(t.value), onchange: commit });
      t.value = n.params[p.k];
      return h('div', { class: 'row text' }, h('label', { for: id, text: p.l }), t);
    }
    return h('div');
  }

  // The formula box under a slider. A formula that reads is saved and runs every frame; one that does not
  // is kept in the box with a note, and the slider's own value stays in charge until it is fixed.
  exprRow(n, p, btn, slider) {
    const id = `ex-${n.id}-${p.k}`,
      names = [...this.graph.nodes.values()]
        .filter(q => isMod(q))
        .map(q => exprName(q.name || NODE_TYPES[q.type].label))
        .filter(Boolean),
      note = h('span', { class: 'expr-note' });
    const help = `t = seconds, beat, bar, frame, v = this slider's own value, lo and hi = its ends${
      names.length ? ', and your signals: ' + [...new Set(names)].slice(0, 6).join(', ') : ''
    }`;
    const inp = h('input', {
      id,
      class: 'expr-in',
      value: n.exprs?.[p.k] || '',
      placeholder: 'e.g. v + 0.2*sin(t*2)',
      spellcheck: false,
      autocomplete: 'off',
      'aria-describedby': id + '-n',
      onchange: () => {
        const src = inp.value.trim();
        n.exprs = n.exprs || {};
        if (!src) delete n.exprs[p.k];
        else {
          let ok = true;
          try {
            compileExpr(src);
          } catch (e) {
            ok = false;
          }
          if (!ok) {
            note.textContent = 'That doesn’t read as a formula yet. ' + help;
            note.classList.add('bad');
            return;
          }
          n.exprs[p.k] = src;
        }
        if (!Object.keys(n.exprs).length) delete n.exprs;
        const on = !!n.exprs?.[p.k];
        btn.classList.toggle('on', on);
        btn.setAttribute('aria-pressed', String(on));
        slider.classList.toggle('by-expr', on);
        note.classList.remove('bad');
        note.textContent = on ? 'Runs every frame. ' + help : help;
        this.refreshNode(n);
        this.cb.live?.();
        this.cb.commit(on ? 'Formula' : 'Remove formula');
        if (!on) row.remove();
      },
    });
    note.id = id + '-n';
    note.textContent = n.exprs?.[p.k] ? 'Runs every frame. ' + help : help;
    const row = h('div', { class: 'expr-row' }, h('label', { for: id, class: 'expr-l', text: 'ƒ =' }), inp, note);
    return row;
  }
  // "Show on the Block" switch beside a setting, while editing inside a Block
  pubBtn(n, p) {
    const host = this.blockHost;
    if (!host || this.graph.nodes.get(n.id) !== n || !['range', 'select', 'bool', 'color'].includes(p.t)) return null;
    const on = isPublished(host, n, p.k);
    const b = h('button', {
      class: 'pub-btn' + (on ? ' on' : ''),
      title: on ? 'Shown on the Block. Press to hide it there.' : 'Show this setting on the Block',
      'aria-label': (on ? 'Hide ' : 'Show ') + p.l + (on ? ' from the Block' : ' on the Block'),
      'aria-pressed': String(on),
      onclick: () => {
        const r = togglePublish(host, n, p.k);
        if (r === null) {
          this.cb.toast?.('A Block shows at most 24 settings.');
          return;
        }
        this.renderInspector();
        this.cb.commit(r ? 'Publish setting' : 'Hide setting');
        this.cb.toast?.(r ? `“${p.l}” now shows on the Block.` : `“${p.l}” no longer shows on the Block.`, 1800);
      },
    });
    b.innerHTML = on ? ICON.pubOn : ICON.pub;
    return b;
  }
  // The controls a node builds for itself: a Shader code node's uniforms, a Block's published settings
  fillDyn(box, n, def, mod) {
    const ps = def.dynParams(n);
    box.replaceChildren();
    box.dataset.sig = ps.map(p => [p.k, p.t, p.l, p.min, p.max, p.step].join(':')).join('|');
    const block = n.type === 'block';
    box.append(h('h4', { class: 'dyn-title', text: block ? 'Block controls' : 'Your controls' }));
    if (!ps.length)
      box.append(
        h('p', {
          class: 'dyn-empty',
          text: block
            ? 'Nothing is shown here yet. Open the Block and press ⊞ beside any setting inside to show it here.'
            : 'Declare a uniform and it appears here as a control, for example:  uniform float amount; // 0, 1, 0.5',
        }),
      );
    for (const p of ps) box.append(this.paramRow(n, def, p, mod));
  }
  blockInfo(n) {
    const inner = innerOf(n),
      inside = [...inner.nodes.values()].filter(q => q.type !== 'blockin' && q.type !== 'output');
    const pics = inside.filter(q => !isMod(q)).map(q => q.name || NODE_TYPES[q.type].label);
    return h(
      'p',
      { class: 'block-info' },
      h('b', { text: `${inside.length} node${inside.length === 1 ? '' : 's'} inside` }),
      pics.length ? h('span', { text: ': ' + pics.slice(0, 6).join(' › ') + (pics.length > 6 ? ' …' : '') }) : null,
    );
  }
  // The Shader code editor: line numbers, errors on their lines, tab and auto-indent, templates, live compiling
  codeRow(n, def, p, dynBox) {
    // what this kind of code calls itself and where it reports how it is going (the Script node has its own)
    const info = {
      status: shaderStatus,
      idle: 'Runs when it’s on screen or wired to the output.',
      ok: () => 'Compiled. Running live.',
      ...def.codeInfo,
    };
    const id = `p-${n.id}-${p.k}`;
    const ta = h('textarea', {
      id,
      class: 'code-ta',
      spellcheck: 'false',
      autocapitalize: 'off',
      autocomplete: 'off',
      autocorrect: 'off',
      wrap: 'off',
      'aria-label': def.label,
      'aria-describedby': id + '-st',
    });
    ta.value = n.params[p.k] ?? p.v;
    const gutter = h('div', { class: 'code-gut', 'aria-hidden': 'true' });
    const status = h('div', {
      class: 'code-status',
      id: id + '-st',
      role: 'status',
      text: info.idle,
    });
    const errs = h('ol', { class: 'code-errs' });
    const edit = h('div', { class: 'code-edit' }, gutter, ta);
    let errLines = new Set(),
      seenVer = -1,
      tApply,
      tCommit;
    const drawGutter = () => {
      const count = ta.value.split('\n').length;
      const kids = [];
      for (let i = 1; i <= count; i++) {
        const sp = document.createElement('span');
        sp.textContent = i;
        if (errLines.has(i)) sp.className = 'err';
        kids.push(sp);
      }
      gutter.replaceChildren(...kids);
      gutter.scrollTop = ta.scrollTop;
    };
    const lineH = () => parseFloat(getComputedStyle(ta).lineHeight) || 18;
    const goLine = line => {
      if (!line) return;
      const v = ta.value;
      let a = 0;
      for (let i = 1; i < line && a >= 0; i++) a = v.indexOf('\n', a) + 1;
      const b = v.indexOf('\n', a);
      ta.focus();
      ta.setSelectionRange(a, b < 0 ? v.length : b);
      ta.scrollTop = Math.max(0, (line - 4) * lineH());
    };
    const refreshDyn = () => {
      if (!dynBox) return;
      const sig = def
        .dynParams(n)
        .map(q => [q.k, q.t, q.l, q.min, q.max, q.step].join(':'))
        .join('|');
      if (sig !== dynBox.dataset.sig) this.fillDyn(dynBox, n, def, false);
    };
    const apply = () => {
      clearTimeout(tApply);
      if (n.params[p.k] === ta.value) return;
      n.params[p.k] = ta.value;
      for (const q of def.dynParams(n)) if (n.params[q.k] === undefined) n.params[q.k] = q.v;
      refreshDyn();
      this.cb.live?.();
      clearTimeout(tCommit);
      tCommit = setTimeout(() => this.cb.commit('Edit code'), 1200);
    };
    const show = () => {
      const st = info.status.get(n);
      if (!st || st.ver === seenVer) return;
      seenVer = st.ver;
      errLines = new Set(st.errors.map(e => e.line).filter(Boolean));
      drawGutter();
      status.className = 'code-status ' + (st.ok ? 'ok' : 'bad');
      status.textContent = st.ok
        ? info.ok(st)
        : `${st.errors.length} error${st.errors.length > 1 ? 's' : ''}` + (st.running ? '. The last working version keeps running.' : '.');
      errs.replaceChildren(
        ...st.errors.map(e =>
          h(
            'li',
            {},
            h(
              'button',
              { class: 'code-err', onclick: () => goLine(e.line), disabled: !e.line },
              e.line ? h('b', { text: `Line ${e.line}` }) : null,
              h('span', { text: e.msg }),
            ),
          ),
        ),
      );
      this.refreshNode(n);
    };
    const timer = setInterval(() => {
      if (!edit.isConnected) {
        clearInterval(timer);
        return;
      }
      show();
    }, 150);
    // typing: insert text so the browser's own undo (Ctrl+Z inside the box) keeps working
    const insert = txt => {
      if (!document.execCommand?.('insertText', false, txt)) {
        ta.setRangeText(txt, ta.selectionStart, ta.selectionEnd, 'end');
        ta.dispatchEvent(new Event('input'));
      }
    };
    ta.addEventListener('keydown', e => {
      const { selectionStart: a, selectionEnd: b, value: v } = ta;
      if (e.key === 'Tab' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        if (a === b && !e.shiftKey) return insert('  ');
        // indent or outdent every selected line
        const s0 = v.lastIndexOf('\n', a - 1) + 1,
          block = v.slice(s0, b);
        const out = block
          .split('\n')
          .map(l => (e.shiftKey ? l.replace(/^ {1,2}|^\t/, '') : '  ' + l))
          .join('\n');
        ta.setSelectionRange(s0, b);
        insert(out);
        ta.setSelectionRange(s0, s0 + out.length);
      } else if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        const s0 = v.lastIndexOf('\n', a - 1) + 1,
          before = v.slice(s0, a);
        insert('\n' + indentOf(before) + (/\{\s*$/.test(before) ? '  ' : ''));
      } else if (e.key === '}' && /^[ \t]+$/.test(v.slice(v.lastIndexOf('\n', a - 1) + 1, a)) && a === b) {
        // a closing brace on an empty line steps back one level
        e.preventDefault();
        const s0 = v.lastIndexOf('\n', a - 1) + 1;
        ta.setSelectionRange(s0, a);
        insert(v.slice(s0, a).replace(/ {1,2}$|\t$/, '') + '}');
      } else if ((e.metaKey || e.ctrlKey) && (e.key === 's' || e.key === 'Enter')) {
        e.preventDefault();
        apply();
        this.cb.commit('Edit code');
      } else if (e.key === 'Escape') ta.blur();
    });
    ta.addEventListener('input', () => {
      drawGutter();
      clearTimeout(tApply);
      tApply = setTimeout(apply, 280);
    });
    ta.addEventListener('change', () => {
      apply();
      clearTimeout(tCommit);
      this.cb.commit('Edit code');
    });
    ta.addEventListener('scroll', () => (gutter.scrollTop = ta.scrollTop));
    const wrap = h('div', { class: 'row code' });
    const big = h('button', {
      class: 'icon-btn tiny',
      title: 'Bigger editor',
      'aria-label': 'Make the code editor bigger',
      'aria-pressed': 'false',
      onclick: () => {
        const on = wrap.classList.toggle('big');
        big.setAttribute('aria-pressed', String(on));
      },
    });
    big.innerHTML = ICON.expand;
    const chips = h(
      'div',
      { class: 'code-tpl' },
      h('span', { class: 'insp-pl', text: 'Start from' }),
      (def.templates || []).map(t =>
        h('button', {
          class: 'chip',
          text: t.n,
          onclick: () => {
            ta.value = t.code;
            drawGutter();
            apply();
            clearTimeout(tCommit);
            this.cb.commit('Code template');
          },
        }),
      ),
    );
    wrap.append(h('div', { class: 'code-head' }, h('label', { for: id, text: p.l }), big), chips, edit, status, errs);
    drawGutter();
    queueMicrotask(show);
    return wrap;
  }

  // ---------- per-frame ----------
  drawScopes(runner) {
    for (const [id, g] of this.scopes) {
      const hist = runner.hist.get(id),
        v = runner.vals.get(id) ?? 0,
        W = NODE_W * 2,
        H = MOD_H * 2;
      g.clearRect(0, 0, W, H);
      g.fillStyle = 'rgba(255,210,74,.12)';
      g.beginPath();
      g.moveTo(0, H);
      if (hist) hist.forEach((y, i) => g.lineTo((i / 119) * W, H - 12 - y * (H - 36)));
      g.lineTo(W, H);
      g.fill();
      g.strokeStyle = '#ffd24a';
      g.lineWidth = 3;
      g.beginPath();
      if (hist)
        hist.forEach((y, i) => {
          const px = (i / 119) * W,
            py = H - 12 - y * (H - 36);
          i ? g.lineTo(px, py) : g.moveTo(px, py);
        });
      g.stroke();
      // Right-hand side: the left is where the port names are now, and a four-input signal tool put
      // its top port's name straight through this readout.
      g.fillStyle = '#ffd24a';
      g.font = '600 22px ui-monospace,Menlo,monospace';
      g.textAlign = 'right';
      if (runner.idle?.has(id)) {
        g.fillStyle = 'rgba(255,210,74,.75)';
        g.font = '600 19px system-ui,sans-serif';
        g.fillText('Wire a signal into the left port', W - 16, 30);
      } else g.fillText(v.toFixed(2), W - 16, 28);
    }
  }
}
