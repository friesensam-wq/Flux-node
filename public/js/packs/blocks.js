// Blocks: a chain of nodes packed into one node, like a TouchDesigner component (COMP).
// A Block runs its own little graph with its own runner. Inside it, Block input nodes hand over the pictures
// plugged into the Block, and its Output node is what the Block shows. Any setting inside can be published:
// it then appears as a control on the Block itself, where signals from outside can drive it.
// Blocks can be saved to "My blocks" on this device and added again anywhere, and they travel in share links.
import { S, paramsOf, isSigDef } from '../kit.js';
import { NODE_TYPES } from '../nodes.js';
// (nodes.js imports this file, and this file imports nodes.js and graph.js: the imports are only used inside
// functions, so the cycle is harmless as long as nothing imports this file before nodes.js.)
import { Runner, innerOf, isMod, blockJSON, SAVE_VERSION, PX_REF } from '../graph.js';

// ---------- published controls ----------
export const pubKey = (id, k) => `x${id}_${k}`;
const PUBLISHABLE = new Set(['range', 'select', 'bool', 'color']);
export function exposedParams(n) {
  const inner = n._inner,
    out = [];
  if (!inner) return out;
  for (const e of n.block?.exposed || []) {
    const m = inner.nodes.get(e.id);
    if (!m) continue;
    const p = paramsOf(NODE_TYPES[m.type], m).find(q => q.k === e.k);
    if (!p || !PUBLISHABLE.has(p.t)) continue;
    const { when, ...rest } = p; // a rule about the inner node's other settings means nothing on the outside
    out.push({ ...rest, k: pubKey(e.id, e.k), l: `${m.name || NODE_TYPES[m.type].label} · ${p.l}`, from: e });
  }
  return out;
}
export const isPublished = (host, inner, k) => !!host?.block?.exposed.some(e => e.id === inner.id && e.k === k);
export function togglePublish(host, inner, k) {
  const ex = host.block.exposed,
    i = ex.findIndex(e => e.id === inner.id && e.k === k);
  if (i >= 0) {
    ex.splice(i, 1);
    delete host.params[pubKey(inner.id, k)];
    host.mods = host.mods.filter(m => m.p !== pubKey(inner.id, k));
    return false;
  }
  if (ex.length >= 24) return null;
  ex.push({ id: inner.id, k });
  host.params[pubKey(inner.id, k)] = inner.params[k];
  return true;
}

// ---------- running ----------
const PASS =
  '#version 300 es\nprecision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uIn0; uniform vec2 uHas; uniform float uTime;\n' +
  'void main(){ vec2 p=vUv-.5; float r=length(p*vec2(1.6,1.)); vec3 c=mix(vec3(.05,.03,.12),vec3(.12,.2,.35),vUv.y);' +
  ' c+=vec3(.4,.6,1.)*smoothstep(.01,0.,abs(r-.3-.02*sin(uTime*2.)))*.8; o=vec4(uHas.x>.5?texture(uIn0,vUv).rgb:c,1.); }';

function renderBlock(c) {
  const n = c.node,
    inner = innerOf(n),
    st = c.state;
  if (!st.child || st.child.graph !== inner) {
    st.child?.runner.freeAll();
    // the inner runner shares the devices (camera, sound...) and sees this Block's pictures as its inputs
    const app = Object.create(c.app);
    st.child = { graph: inner, runner: new Runner(c.eng, inner, app) };
    st.lastT = c.t;
  }
  const R = st.child.runner;
  R.app.blockIns = c.ins;
  inner.size = () => ({ W: c.W, H: c.H });
  // published controls (with any signals driving them from outside) override the settings inside
  const ov = new Map();
  // (a control counted in pixels reaches this node already scaled to the frame, and is scaled again by the
  // runner inside, so it goes in as set)
  const pxK = c.H / PX_REF;
  for (const p of exposedParams(n)) {
    const o = ov.get(p.from.id) || {};
    o[p.from.k] = p.unit === 'px' && p.t === 'range' ? c.P[p.k] / pxK : c.P[p.k];
    ov.set(p.from.id, o);
  }
  R.overrides = ov;
  // while someone is editing inside this Block, render the nodes they can see as well
  const path = c.app.focusPath || [],
    i = path.indexOf(n);
  const vis = i < 0 ? new Set() : i === path.length - 1 ? c.app.focusVis || new Set() : new Set([path[i + 1].id]);
  // the inside runs on the main clock, so time-based effects look the same packed or not, and pausing pauses it too
  const dt = Math.min(0.1, Math.max(0, c.t - st.lastT));
  st.lastT = c.t;
  R.paused = false;
  R.t = c.t - dt;
  R.errors.clear();
  R.frame(dt, vis);
  n._runner = R;
  const o = inner.output();
  const res = o ? R.res.get(o.id) : null;
  if (res) c.eng.copy(res, c.out);
  else c.eng.pass('block:empty', PASS, c.out, { uHas: [0, 0], uTime: c.t }, {});
  if (R.errors.size) c.fail();
}

export const BLOCK_NODES = [
  {
    type: 'block',
    label: 'Block',
    cat: 'fx',
    inputs: 2,
    inputNames: ['in 1', 'in 2'],
    block: true,
    noAddon: true,
    desc: 'Several nodes packed into one, like a TouchDesigner component. Open it to change what’s inside, and publish any setting to show it here.',
    params: [],
    dynParams: exposedParams,
    actions: [
      { id: 'blockopen', label: 'Open block' },
      { id: 'blocksave', label: 'Save to My blocks' },
      { id: 'blockunpack', label: 'Unpack' },
    ],
    render: renderBlock,
    dispose(st) {
      st.child?.runner.freeAll();
    },
  },
  {
    type: 'blockin',
    label: 'Block input',
    cat: 'src',
    inputs: 0,
    inBlock: true,
    desc: 'Inside a Block: the picture plugged into the Block’s first or second input.',
    params: [S('slot', 'Which input', ['In 1', 'In 2'], 0)],
    render(c) {
      const src = c.app.blockIns?.[c.P.slot | 0];
      c.eng.pass('block:in', PASS, c.out, { uHas: [src ? 1 : 0, 0], uTime: c.t }, { uIn0: src?.tex });
    },
  },
];

// ---------- packing a chain into a Block ----------
const isSrc = d => d.cat === 'src' || d.cat === 'out';
// Packs the node `id` and everything upstream that feeds only it (stopping at sources such as Footage or
// Camera, which stay outside and plug into the Block). Signals that drive the packed nodes go inside too:
// moved if nothing else uses them, copied if something outside still does.
export function packChain(g, id) {
  const head = g.nodes.get(id);
  if (!head) return { msg: 'Pick a node first.' };
  const hd = NODE_TYPES[head.type];
  if (isMod(head) || isSrc(hd)) return { msg: 'Pick an effect node: the chain that ends at it is packed into a Block.' };
  const users = sid => [...g.nodes.values()].filter(m => m.inputs.includes(sid));
  const set = new Set([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const mid of [...set])
      for (const s of g.nodes.get(mid).inputs) {
        if (s == null || set.has(s)) continue;
        const u = g.nodes.get(s);
        if (!u || isMod(u) || isSrc(NODE_TYPES[u.type])) continue;
        if (users(s).every(m => set.has(m.id))) {
          set.add(s);
          grew = true;
        }
      }
  }
  // pictures coming in from outside become the Block's inputs
  const ext = [];
  for (const mid of set) for (const s of g.nodes.get(mid).inputs) if (s != null && !set.has(s) && !ext.includes(s)) ext.push(s);
  if (ext.length > 2) return { msg: 'That chain takes in more than two pictures from outside, and a Block has two inputs.' };
  // picture ports with nothing plugged in get the Block's spare inputs, the last node's first. Without this a
  // Block made from an unwired node showed two inputs that led nowhere, and a video plugged in did nothing.
  const spare = [];
  for (const mid of [id, ...[...set].filter(m => m !== id)]) {
    const n = g.nodes.get(mid);
    for (let i = 0; i < (NODE_TYPES[n.type].inputs || 0); i++)
      if (n.inputs[i] == null && ext.length + spare.length < 2) spare.push({ mid, i });
  }
  // signals: the ones driving packed nodes, with the signal tools feeding them
  const sig = new Set();
  const addSig = sid => {
    if (sid == null || sig.has(sid)) return;
    const s = g.nodes.get(sid);
    if (!s || !isMod(s)) return;
    sig.add(sid);
    for (const q of s.inputs) addSig(q);
  };
  for (const mid of set) for (const m of g.nodes.get(mid).mods) addSig(m.src);
  const inside = new Set([...set, ...sig]);
  const usedOutside = sid =>
    [...g.nodes.values()].some(m => !inside.has(m.id) && (m.mods.some(b => b.src === sid) || (isMod(m) && m.inputs.includes(sid))));
  const moved = [...sig].filter(sid => !usedOutside(sid));

  // build the inner graph from the saved form of these nodes, laid out where they were
  const all = g.toJSON().nodes.filter(j => inside.has(j.id));
  const xs = all.map(j => j.x),
    ys = all.map(j => j.y),
    x0 = Math.min(...xs),
    y0 = Math.min(...ys);
  const nodes = all.map(j => ({ ...JSON.parse(JSON.stringify(j)), x: j.x - x0 + 320, y: j.y - y0 }));
  let next = Math.max(...nodes.map(j => j.id)) + 1;
  const ins = ext.map((s, i) => ({ id: next++, type: 'blockin', x: 0, y: i * 220, params: { slot: i }, inputs: [], mods: [] }));
  for (const j of nodes) j.inputs = (j.inputs || []).map(s => (s == null ? null : inside.has(s) ? s : (ins[ext.indexOf(s)]?.id ?? null)));
  for (const { mid, i } of spare) {
    const bi = { id: next++, type: 'blockin', x: 0, y: ins.length * 220, params: { slot: ins.length }, inputs: [], mods: [] };
    ins.push(bi);
    const j = nodes.find(q => q.id === mid);
    while (j.inputs.length < i) j.inputs.push(null);
    j.inputs[i] = bi.id;
  }
  const out = { id: next++, type: 'output', x: Math.max(...nodes.map(j => j.x)) + 300, y: head.y - y0, inputs: [id], mods: [] };
  // these nodes come from the live graph, so they are already in today's form: marked as older, a setting that
  // changed meaning since (Particle studio's Size, say) would be converted a second time
  const innerJSON = { v: SAVE_VERSION, nodes: [...ins, ...nodes, out] };

  // publish the head node's first few sliders, so the Block is useful straight away
  const hp = paramsOf(hd, head)
    .filter(p => p.t === 'range' && !/^(wet|wh_|gamt|oglow|hqd)/.test(p.k))
    .slice(0, 3);
  const exposed = hp.map(p => ({ id, k: p.k }));
  const params = Object.fromEntries(hp.map(p => [pubKey(id, p.k), head.params[p.k]]));

  const b = g.add('block', {
    x: head.x,
    y: head.y,
    name: ((head.name || hd.label) + ' block').slice(0, 40),
    block: { exposed, graph: innerJSON },
    params,
  });
  ext.forEach((s, i) => (b.inputs[i] = s));
  for (const m of g.nodes.values()) {
    if (m === b) continue;
    m.inputs = m.inputs.map(s => (s === id ? b.id : s));
  }
  if (g.viewId === id) g.viewId = b.id;
  for (const mid of [...set, ...moved]) g.remove(mid);
  return { node: b, count: set.size + sig.size };
}

// Unpack: the nodes inside a Block come back out into the graph, wired as they were.
export function unpackBlock(g, id) {
  const b = g.nodes.get(id);
  if (!b || b.type !== 'block') return null;
  const inner = innerOf(b),
    o = inner.output(),
    j = inner.toJSON().nodes;
  const map = new Map();
  const keep = j.filter(q => q.type !== 'blockin' && q.type !== 'output');
  if (!keep.length) return { msg: 'This Block is empty.' };
  const x0 = Math.min(...keep.map(q => q.x)),
    y0 = Math.min(...keep.map(q => q.y));
  for (const q of keep) {
    const n = g.add(q.type, { x: b.x + q.x - x0 - 120, y: b.y + q.y - y0, name: q.name, params: q.params, block: q.block });
    n.bypass = !!q.bypass;
    n.fx = q.fx || [];
    map.set(q.id, n.id);
  }
  const blockIn = q => j.find(z => z.id === q && z.type === 'blockin');
  const resolve = s => {
    if (s == null) return null;
    if (map.has(s)) return map.get(s);
    const bi = blockIn(s);
    return bi ? (b.inputs[bi.params?.slot | 0] ?? null) : null;
  };
  // values published on the Block win over what was stored inside
  for (const p of exposedParams(b)) {
    const nid = map.get(p.from.id);
    if (nid != null) g.nodes.get(nid).params[p.from.k] = b.params[p.k];
  }
  for (const q of keep) {
    const n = g.nodes.get(map.get(q.id));
    (q.inputs || []).forEach((s, i) => {
      const r = resolve(s);
      if (r != null) g.connect(r, n.id, i);
    });
    for (const m of q.mods || []) {
      const src = map.get(m.src);
      const bd = src != null && g.bind(n.id, m.p, src, m.amt);
      if (bd && m.mode === 'add') bd.mode = 'add';
    }
  }
  const tail = resolve(o?.inputs[0]);
  for (const m of g.nodes.values()) m.inputs = m.inputs.map(s => (s === id ? (tail ?? null) : s));
  if (g.viewId === id) g.viewId = tail ?? null;
  g.remove(id);
  return { count: keep.length };
}

// ---------- My blocks (kept on this device) ----------
const LIB = 'flux-blocks';
export function library() {
  try {
    const a = JSON.parse(localStorage.getItem(LIB) || '[]');
    return Array.isArray(a) ? a.filter(e => e && typeof e.name === 'string' && e.block) : [];
  } catch {
    return [];
  }
}
export function saveToLibrary(n) {
  const name = (n.name || 'Block').slice(0, 40);
  const lib = library().filter(e => e.name !== name);
  lib.unshift({ name, block: blockJSON(n), params: { ...n.params }, saved: Date.now() });
  localStorage.setItem(LIB, JSON.stringify(lib.slice(0, 60)));
  return lib.length;
}
export function removeFromLibrary(name) {
  try {
    localStorage.setItem(LIB, JSON.stringify(library().filter(e => e.name !== name)));
  } catch {
    /* storage blocked */
  }
}
export const blockSummary = e => {
  const ns = (e.block?.graph?.nodes || []).filter(q => !['blockin', 'output'].includes(q.type) && NODE_TYPES[q.type]);
  const picts = ns.filter(q => !isSigDef(NODE_TYPES[q.type]));
  return picts.map(q => q.name || NODE_TYPES[q.type].label).join(' › ') || 'empty';
};
