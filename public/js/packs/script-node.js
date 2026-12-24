// Script: a node you program in a few plain lines, like TouchDesigner's Script and Execute DATs. It runs once a
// frame, can remember things, sends out a signal, and can move the settings of any other node by name. The
// language is our own (script.js), so a shared project's scripts can only do sums and move sliders.
import { CODE, isSigDef, paramsOf } from '../kit.js';
import { NODE_TYPES } from '../nodes.js';
import { compileScript, slidersOf, ScriptError } from '../script.js';

export const SCRIPT_START = `// Runs every frame. Whatever you put in "out" (0 to 1) is this
// node's signal: drop it on another node to move a slider.

slider speed = 1     // 0, 4
slider height = 0.8  // 0, 1

keep beats = 0            // "keep" remembers from frame to frame
if every(60 / bpm) {      // true once on every beat
  beats += 1
}

out = wave(speed) * height
if beats % 4 == 0 { out = 1 }   // full on every fourth beat
`;
const TEMPLATES = [
  { n: 'First steps', code: SCRIPT_START },
  {
    n: 'Move other nodes',
    code: `// set("node", "setting", value) moves any setting of any node.
// Use the names you see on screen, and the numbers the slider shows.
// This finds nodes called Bloom glow and Output. Change them to yours.

slider speed = 0.3   // 0, 2

let swell = wave(speed)
set("Bloom glow", "Amount", remap(swell, 0, 1, 0.2, 2))

out = swell
`,
  },
  {
    n: 'Random every beat',
    code: `// Picks a new value on every beat and glides to it.
slider glide_time = 0.25   // 0, 2  "Glide"

keep goal = 0.5
if every(60 / bpm) {
  goal = random()
}
out = glide(goal, glide_time)
`,
  },
  {
    n: 'Count the hits',
    code: `// Plug a sound into the first port. Every 4 hits it switches over.
slider level = 0.5   // 0, 1  "What counts as a hit"

keep hits = 0
if hit(in1, level) {
  hits += 1
  print("hits: " + hits)
}
if floor(hits / 4) % 2 == 0 { out = 0 } else { out = 1 }
`,
  },
  {
    n: 'Slow build and drop',
    code: `// Climbs for some bars, then drops back to nothing and starts again.
slider bars = 8   // 1, 32

let along = (bar % bars) / bars
out = along ^ 2
if along > 0.97 { out = 0 }
`,
  },
  {
    n: 'Follow my finger',
    code: `// 1 when your finger or the mouse is near the middle, 0 at the edges.
let dx = mouseX - 0.5
let dy = mouseY - 0.5
let far = sqrt(dx * dx + dy * dy)
out = glide(clamp(1 - far * 2, 0, 1), 0.2)
`,
  },
];

export const scriptStatus = new WeakMap(); // node -> { ok, errors, ver, running, say }
const COMPILED = new Map(); // text -> { run, sliders } or { err }
function compiled(code) {
  let c = COMPILED.get(code);
  if (!c) {
    try {
      c = { run: compileScript(code), sliders: slidersOf(code) };
    } catch (e) {
      c = { err: e instanceof ScriptError ? e : new ScriptError(0, 'This script can’t be read.') };
    }
    if (COMPILED.size > 60) COMPILED.clear();
    COMPILED.set(code, c);
  }
  return c;
}
const key = s => 'k_' + s;
const DYN = new Map();
const dynParams = n => {
  const code = String(n.params?.code ?? SCRIPT_START);
  let l = DYN.get(code);
  if (!l) {
    if (DYN.size > 60) DYN.clear();
    l = slidersOf(code).map(s => ({
      t: 'range',
      k: key(s.name),
      l: s.label,
      min: s.min,
      max: s.max,
      v: s.v,
      step: s.max - s.min > 20 ? 1 : 0.01,
      unit: '',
    }));
    DYN.set(code, l);
  }
  return l;
};
function report(n, st, err, lines) {
  const sig = (err ? err.line + err.message : '') + '|' + lines.join('\n');
  if (sig === st.sig && scriptStatus.has(n)) return;
  // a script that prints every frame would otherwise redraw the panel sixty times a second
  const now = performance.now();
  if (!err && !st.err && st.sig !== undefined && now - (st.said || 0) < 150) return;
  st.said = now;
  st.sig = sig;
  st.err = !!err;
  scriptStatus.set(n, {
    ok: !err,
    errors: err ? [{ line: err.line, msg: err.message }] : [],
    ver: (scriptStatus.get(n)?.ver || 0) + 1,
    running: false,
    say: lines,
  });
}

const low = s => String(s).trim().toLowerCase();
// find a node by the name on it, then one of its settings by the words beside the slider
function finder(c) {
  const nodes = [...c.graph.nodes.values()],
    seen = new Map();
  const node = (name, line) => {
    const q = low(name),
      hit =
        nodes.find(n => n !== c.node && low(n.name || NODE_TYPES[n.type].label) === q) ||
        nodes.find(n => n !== c.node && low(NODE_TYPES[n.type].label) === q);
    if (!hit) throw new ScriptError(line, `There’s no node called “${name}” on this map.`);
    return hit;
  };
  const setting = (name, set, line) => {
    const id = name + '\n' + set;
    let r = seen.get(id);
    if (r) return r;
    const n = node(name, line),
      ps = paramsOf(NODE_TYPES[n.type], n).filter(p => ['range', 'bool', 'select', 'color'].includes(p.t)),
      q = low(set),
      p = ps.find(x => low(x.l) === q) || ps.find(x => low(x.k) === q) || ps.find(x => low(x.l).startsWith(q));
    if (!p)
      throw new ScriptError(
        line,
        `“${name}” has no setting called “${set}”. Some it has: ${ps
          .slice(0, 6)
          .map(x => x.l)
          .join(', ')}.`,
      );
    seen.set(id, (r = { n, p }));
    return r;
  };
  return { node, setting };
}
const asNum = v => (typeof v === 'number' ? (Number.isFinite(v) ? v : 0) : parseFloat(v) || 0);
// the value as this kind of setting keeps it
function fit(p, v, line) {
  if (p.t === 'range') return Math.max(p.min, Math.min(p.max, p.step >= 1 ? Math.round(asNum(v)) : asNum(v)));
  if (p.t === 'bool') return typeof v === 'string' ? /^(on|yes|true)$/i.test(v) : asNum(v) > 0.5;
  if (p.t === 'color') {
    if (/^#[0-9a-f]{6}$/i.test(v)) return v;
    throw new ScriptError(line, `“${p.l}” is a colour. Give it one like "#ff3a8c", or colour(hue, strength, brightness).`);
  }
  if (typeof v === 'string') {
    const i = p.opts.findIndex(o => low(o) === low(v)),
      j = i >= 0 ? i : p.opts.findIndex(o => low(o).startsWith(low(v)));
    if (j < 0) throw new ScriptError(line, `“${p.l}” has no choice called “${v}”. It has: ${p.opts.slice(0, 6).join(', ')}.`);
    return j;
  }
  return Math.max(0, Math.min(p.opts.length - 1, Math.round(asNum(v))));
}

export const SCRIPT_NODES = [
  {
    type: 'script',
    label: 'Script',
    cat: 'mod',
    shelf: 'datdat',
    inputs: 4,
    runsEmpty: true,
    inputNames: ['in1', 'in2', 'in3', 'in4'],
    desc: 'Write a few lines that run every frame: count beats, make choices, remember things, and move the settings of any other node by name. What you put in “out” comes out as a signal. Start from one of the examples and change it: mistakes are pointed out by line, and nothing you type can break the project. Scripts in projects people share with you can only do sums and move sliders.',
    params: [CODE('code', 'Script', SCRIPT_START)],
    templates: TEMPLATES,
    dynParams,
    dynAfter: 'code',
    codeInfo: {
      status: scriptStatus,
      idle: 'Starts as soon as you type.',
      ok: st => ['Running live.', ...(st.say || [])].join('\n'),
    },
    evalMod(P, c) {
      const st = c.state,
        n = c.node,
        run = c.runner,
        code = String(P.code ?? SCRIPT_START),
        fresh = st.code !== code;
      if (run.paused && !fresh) return st.v || 0;
      const S = compiled(code);
      if (fresh) {
        st.code = code;
        // a mistake while typing keeps what the script had counted; a script that runs starts afresh
        if (S.run) st.mem = Object.create(null);
      }
      if (S.err) {
        run.driven?.delete(n.id);
        report(n, st, S.err, []);
        return st.v || 0;
      }
      const sets = new Map(),
        find = finder(c),
        said = [],
        ptr = c.app?.inputs?.pointer || { x: 0.5, y: 0.5 },
        pts = c.app?.inputs?.touch?.pts || [],
        ev = run.ev || {},
        own = {
          time: c.t,
          t: c.t,
          dt: c.dt,
          pi: Math.PI,
          tau: Math.PI * 2,
          mouseX: ptr.x,
          mouseY: 1 - ptr.y,
          mouseDown: pts.length ? 1 : 0,
          in1: c.ins[0] ?? 0,
          in2: c.ins[1] ?? 0,
          in3: c.ins[2] ?? 0,
          in4: c.ins[3] ?? 0,
        };
      const host = {
        vars: k => (Object.hasOwn(own, k) ? own[k] : Object.hasOwn(ev, k) ? ev[k] : undefined),
        calls: {
          set([name, what, v], line) {
            if (what === undefined || v === undefined) throw new ScriptError(line, 'set needs three things: set("node", "setting", value)');
            const { n: to, p } = find.setting(name, what, line);
            let o = sets.get(to.id);
            if (!o) sets.set(to.id, (o = {}));
            o[p.k] = fit(p, v, line);
            return 0;
          },
          get([name, what], line) {
            if (what === undefined) {
              const s = find.node(name, line);
              if (isSigDef(NODE_TYPES[s.type])) return run.vals.get(s.id) ?? 0;
              throw new ScriptError(line, 'get needs two things: get("node", "setting")');
            }
            const { n: to, p } = find.setting(name, what, line),
              v = sets.get(to.id)?.[p.k] ?? run.effective(to, NODE_TYPES[to.type], 720)[p.k];
            return typeof v === 'boolean' ? +v : (v ?? 0);
          },
          print(v) {
            if (said.length < 6) said.push(v.map(x => (typeof x === 'number' ? +x.toFixed(3) : x)).join(' '));
            return 0;
          },
        },
      };
      const sl = {};
      for (const s of S.sliders) sl[s.name] = n.params[key(s.name)] ?? s.v;
      try {
        const v = S.run((st.mem ??= Object.create(null)), host, sl);
        if (v !== undefined) st.v = asNum(v);
        run.driven ??= new Map();
        if (sets.size) run.driven.set(n.id, sets);
        else run.driven.delete(n.id);
        report(n, st, null, said);
      } catch (e) {
        run.driven?.delete(n.id);
        report(n, st, e instanceof ScriptError ? e : new ScriptError(0, 'Something in this script can’t be worked out.'), []);
      }
      return st.v || 0;
    },
  },
];
