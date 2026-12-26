// Graph model (nodes, cables, signal bindings) and the per-frame runner that evaluates it on the GPU.
import { NODE_TYPES, composeFrag, HEADER } from './nodes.js';
import { fingers, fingerUniforms } from './touch.js';
import { hexRGB, isGeoDef, isSigDef, paramsOf } from './kit.js';
import { compileExpr } from './expr.js';
// Shown to any effect node that has nothing plugged in, so it never looks like a black box: a neon figure with colour and detail to chew on.
const DEMOFRAG =
  HEADER +
  `void main(){ vec2 p=(vUv-.5)*vec2(uAspect,1.); float t=uTime*.4; vec3 c=mix(vec3(.02,.01,.08),vec3(.0,.05,.12),vUv.y);
  for(int i=0;i<5;i++){ float fi=float(i); vec2 q=p-vec2(sin(t+fi*1.3)*.32,cos(t*.8+fi*2.1)*.18); float d=length(q); c+=ramp3(fract(fi*.23+t*.1),vec3(1.,.2,.5),vec3(.2,.7,1.),vec3(1.,.85,.2))*(smoothstep(.2,.0,d)*.9+exp(-d*9.)*.5); }
  float r=length(p); c+=vec3(.3,.6,1.)*smoothstep(.012,.0,abs(r-.38-sin(t*2.)*.03))*.9; c+=vec3(1.,.4,.7)*smoothstep(.01,.0,abs(abs(p.x)+abs(p.y)-.55))*.8;
  float g=smoothstep(.02,.0,abs(fract(p.x*8.)-.5)-.47)*.12+smoothstep(.02,.0,abs(fract(p.y*8.)-.5)-.47)*.12; c+=g; fragColor=vec4(c,1.); }`;
// Mixes the untouched picture (uIn0) with the effected one (uIn1). "Where it applies" can limit the effect to chosen parts of the picture.
const WETFRAG =
  HEADER +
  `uniform sampler2D uIn2; uniform float uWet,uArea,uSoft,uInv,uLvl,uTol,uX,uY,uSize,uShow; uniform vec3 uCol;
float soft(float d){ float s=.002+uSoft*.25; return smoothstep(s,-s,d); }
void main(){ vec3 a=texture(uIn0,vUv).rgb, b=texture(uIn1,vUv).rgb; float m=1.; vec2 p=(vUv-vec2(uX,uY))*vec2(uAspect,1.); float l=luma(a); float s=.01+uSoft*.4;
  if(uArea<1.5) m=smoothstep(uLvl-s,uLvl+s,l); else if(uArea<2.5) m=smoothstep(uLvl+s,uLvl-s,l);
  else if(uArea<3.5){ vec3 h=rgb2hsv(a),h2=rgb2hsv(uCol); float dh=abs(h.x-h2.x); dh=min(dh,1.-dh); float d=dh/uTol+(1.-smoothstep(.08,.25,h.y*h.z))*2.; m=smoothstep(1.+uSoft*2.,.6,d); }
  else if(uArea<4.5) m=soft(length(p)-uSize); else if(uArea<5.5){ vec2 q=abs(p)-vec2(uSize*1.3,uSize); m=soft(max(q.x,q.y)); } else if(uArea<6.5) m=soft(abs(vUv.y-uY)-uSize*.5);
  else if(uArea<7.5) m=smoothstep(.02,.02+s,texture(uIn2,vUv).r);
  else if(uArea<8.5){ float n=fbm((vUv*vec2(uAspect,1.))*(2.+uSize*8.)+uX*9.+uTime*.1); m=smoothstep(uLvl-s*.6,uLvl+s*.6,n); }
  else { float e=abs(luma(texture(uIn0,vUv+vec2(.003,0.)).rgb)-l)+abs(luma(texture(uIn0,vUv+vec2(0.,.003)).rgb)-l); m=smoothstep(uLvl*.12,uLvl*.12+s*.2,e); }
  if(uInv>.5) m=1.-m; m*=uWet; vec3 r=mix(a,b,m); if(uShow>.5) r=mix(r*.45,r*.5+vec3(.1,.9,.5)*.6,m); fragColor=vec4(r,1.); }`;
const PAINTFRAG =
  HEADER +
  `uniform vec4 uT0,uT1,uT2,uT3; uniform float uDecay,uBrush,uClear;
float dot_(vec4 f){ if(f.z<.01) return 0.; vec2 d=(vUv-f.xy)*vec2(uAspect,1.); return smoothstep(uBrush,uBrush*.35,length(d)); }
void main(){ float o=texture(uIn0,vUv).r*uDecay; float m=max(max(dot_(uT0),dot_(uT1)),max(dot_(uT2),dot_(uT3))); fragColor=vec4(vec3(uClear>.5?0.:max(o,m)),1.); }`;

const ISOFRAG =
  HEADER +
  `uniform float uThr;
void main(){ vec3 a=texture(uIn0,vUv).rgb, b=texture(uIn1,vUv).rgb; float m=smoothstep(uThr,uThr*3.,length(a-b)); fragColor=vec4(a*m,1.); }`;
const MIXFRAG =
  HEADER +
  `uniform sampler2D uIn2; uniform float uThr, uPart, uMix;
void main(){ vec3 a=texture(uIn0,vUv).rgb, fx=texture(uIn1,vUv).rgb, b=texture(uIn2,vUv).rgb;
  vec3 r=fx; if(uPart>.5){ float m=smoothstep(uThr,uThr*3.,length(a-b)); r=a*(1.-m)+fx; } fragColor=vec4(mix(a,r,uMix),1.); }`;
const GENFRAG =
  HEADER +
  `uniform float uMode; uniform float uAmt;
void main(){ vec3 b=texture(uIn0,vUv).rgb; vec3 g=texture(uIn1,vUv).rgb; float l=luma(g); vec3 r=g;
  if(uMode<1.5){ vec2 d=vec2(l,luma(texture(uIn1,fract(vUv+vec2(.31,.17))).rgb))-.5; r=texture(uIn0,clamp(vUv+d*uAmt*.22,0.,1.)).rgb; fragColor=vec4(r,1.); return; }
  else if(uMode<2.5) r=b+g; else if(uMode<3.5) r=1.-(1.-b)*(1.-g); else if(uMode<4.5) r=b*g*1.6;
  else if(uMode<5.5) r=mix(2.*b*g,1.-2.*(1.-b)*(1.-g),step(.5,b)); else if(uMode<6.5) r=abs(b-g); else r=b*(.1+1.4*l);
  fragColor=vec4(mix(b,r,uAmt),1.); }`;

// settings counted in pixels were tuned on a frame this many pixels high (see Runner.effective)
export const PX_REF = 720;
export const ASPECTS = { '16:9': 16 / 9, '9:16': 9 / 16, '1:1': 1, '4:3': 4 / 3, '21:9': 21 / 9 };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const isMod = n => isSigDef(NODE_TYPES[n.type]);
export const defaultsFor = def => {
  const o = {};
  for (const p of def.params || []) if (p.t !== 'group') o[p.k] = p.v;
  return o;
};

// One setting's saved value, checked against what the setting allows (anything else falls back to its default).
export function cleanValue(p, v) {
  if (p.t === 'range') return Number.isFinite(v) ? clamp(v, p.min, p.max) : p.v;
  if (p.t === 'bool') return typeof v === 'boolean' ? v : p.v;
  if (p.t === 'select') return Number.isInteger(v) && v >= 0 && v < p.opts.length ? v : p.v;
  if (p.t === 'color') return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : p.v;
  if (p.t === 'text' || p.t === 'code') return typeof v === 'string' ? v.slice(0, p.max || 2000) : p.v;
  return p.v;
}
export function cleanParams(def, raw) {
  const params = {};
  for (const p of def.params || []) if (p.t !== 'group') params[p.k] = cleanValue(p, raw?.[p.k]);
  return params;
}

// TouchDesigner's Common page, on every picture node: the size it draws at, how many bits each pixel
// keeps, how it looks scaled, and Lock. Kept in n.com, apart from the node's own settings, and only
// saved when something differs from the defaults.
export const RES_OPTS = ['Project size', 'Half', 'Quarter', 'Eighth', 'Double', 'Custom'];
export const FMT_OPTS = ['16-bit float', '8-bit fixed', '32-bit float'];
export const FILT_OPTS = ['Smooth', 'Hard pixels', 'Mipmap'];
export const COM_DEFAULTS = { res: 0, w: 1280, h: 720, fmt: 0, filt: 0, lock: false };
export function cleanCom(raw) {
  if (!raw || typeof raw !== 'object') return undefined;
  const int = (v, a, b, d) => (Number.isInteger(v) && v >= a && v <= b ? v : d);
  const c = {
    res: int(raw.res, 0, RES_OPTS.length - 1, 0),
    w: int(raw.w, 8, 4096, COM_DEFAULTS.w),
    h: int(raw.h, 8, 4096, COM_DEFAULTS.h),
    fmt: int(raw.fmt, 0, FMT_OPTS.length - 1, 0),
    filt: int(raw.filt, 0, FILT_OPTS.length - 1, 0),
    lock: raw.lock === true,
  };
  return Object.keys(COM_DEFAULTS).some(k => c[k] !== COM_DEFAULTS[k]) ? c : undefined;
}
// the size a node draws at, given the project's frame
export function nodeSize(com, W, H) {
  const r = com?.res | 0;
  if (!r) return [W, H];
  if (r === 5) return [clamp(com.w | 0 || W, 8, 4096), clamp(com.h | 0 || H, 8, 4096)];
  const k = [1, 0.5, 0.25, 0.125, 2][r];
  let w = Math.max(8, Math.round(W * k)),
    h = Math.max(8, Math.round(H * k));
  const big = Math.max(w, h);
  if (big > 4096) ((w = Math.round((w * 4096) / big)), (h = Math.round((h * 4096) / big)));
  return [w, h];
}
// Formulas typed into sliders (TouchDesigner's expression mode): { settingKey: 'sin(t)*0.5+0.5' }.
// Only sliders take one; anything else, or anything too long, is dropped.
export function cleanExprs(def, n, raw) {
  if (!raw || typeof raw !== 'object') return undefined;
  const ranges = new Set(
      paramsOf(def, n)
        .filter(p => p.t === 'range')
        .map(p => p.k),
    ),
    o = {};
  for (const [k, v] of Object.entries(raw)) if (ranges.has(k) && typeof v === 'string' && v.trim() && v.length <= 200) o[k] = v.trim();
  return Object.keys(o).length ? o : undefined;
}
// The name a signal goes by inside a formula: its own name, or its type's, in lower case with
// underscores, so an LFO called "LFO wave" is lfo_wave.
export const exprName = s =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^(\d)/, '_$1');

// Every saved project and share link carries the format version it was written with (toJSON's `v`).
// When a setting's meaning changes, the old value is converted here, on the way in and once, so that
// nothing downstream — the node, the editor, the shader — ever has to know there was an older meaning.
// A share link drops any setting that sat at its default (share.js slim), so a project that was at the
// old default simply arrives at the new one, which is what you want.
export const SAVE_VERSION = 9;
// Settings whose default changed, by the version that changed it: a project saved before then (and a share
// link, which leaves out every setting at its default) gets the old default back, so it opens as it was made.
const OLD_DEFAULTS = {
  // v5: the Picture emitter turns the whole picture into particles by default; it used to scatter a stream at
  // random bright spots
  5: {
    popemittop: { layout: 1, where: 0, cap: 1, life: 3 },
    // and the Vortex's axis points through the screen, so a picture swirls like a drain; it used to point up
    popvortex: { ay: 1, az: 0, amount: 3 },
  },
  // v6: Sound spots became machine vision for sound, with boxes, labels, lines, a readout, held notes that keep
  // their target, older sounds drifting back in 3D, and the picture shown behind. Before, it was the bare spots, and
  // a project made then most likely feeds them to Plexus lines or Wire lattice, which would lock onto the writing.
  6: {
    soundspots: { follow: 0, boxes: 0, label: 0, links: 0, hud: false, glow: 0, back3d: 0, space3d: 0, dim: 0, size: 1.2, voices: 1 },
  },
  // v7: Picture UV brightens the picture's colours so a glowing cloud does not all but vanish, and with nothing in
  // its picture port it uses the picture the particles came from; before, it took the colours as they were and
  // did nothing with the port empty. Texture render's pieces likewise come from the particles' own picture when
  // its port is empty; before, they were cut from the round sprite.
  7: {
    poptopuv: { bright: 1, own: false },
    poptexture: { own: false },
  },
  // v8: Sound spots draws a picture plugged into it as a 3D web and lands its targets on it, with no photo behind;
  // before, it showed the photo dimmed behind targets placed by pitch alone.
  8: {
    soundspots: { web: 0, land: 0, dim: 0.55 },
  },
  // v9: the sound builds its own 3D web in Sound spots and the boxes sit on that; before, they sat by pitch or on
  // the picture, with other defaults for nearly everything.
  9: {
    soundspots: {
      land: 1,
      web: 1,
      song: 0,
      echo: 0,
      agecol: false,
      kindcol: false,
      calm: 0,
      busy: 1,
      follow: 0.7,
      size: 0.4,
      linger: 1.4,
      max: 10,
      label: 1,
      links: 1,
      line: 1.2,
      hud: true,
      txt: 0.012,
      glow: 0.35,
      rays: 0,
      turn3d: 0,
      cut3d: 0,
      depth3d: 0.6,
      back3d: 0.5,
      space3d: 0.5,
      cubes: true,
      webcol: '#6d52ff',
      knotcol: '#ff4f8b',
    },
  },
};
export function migrateParams(type, raw, v) {
  if (v >= SAVE_VERSION) return raw;
  // v4: Particle studio's Size was in pixels scaled by the output height, which has nothing to do with
  // how far apart the particles are, so the same project looked wrong in portrait. It is now a multiple
  // of the gap between particles. Old pixels at 1080p landscape were size*1080/800 and the gap at 1920
  // across was 1920/density, so size*density/1422 is the value that keeps a project looking as it did.
  if (raw && v < 4 && type === 'particles' && Number.isFinite(raw.size)) {
    const density = Number.isFinite(raw.density) ? raw.density : 170;
    raw = { ...raw, size: clamp((raw.size * density) / 1422, 0.1, 4) };
  }
  for (const [ver, byType] of Object.entries(OLD_DEFAULTS)) {
    const old = v < +ver && byType[type];
    if (!old) continue;
    raw = { ...(raw || {}) };
    for (const k in old) if (raw[k] === undefined) raw[k] = old[k];
  }
  return raw;
}
// Settings a node builds for itself (shader uniforms, a block's published controls): fill in or check their values.
export function fillDynamic(n, raw) {
  const def = NODE_TYPES[n.type];
  if (!def?.dynParams) return;
  for (const p of def.dynParams(n)) if (p.t !== 'group') n.params[p.k] = cleanValue(p, raw ? raw[p.k] : n.params[p.k]);
}

// ---------- blocks (nodes packed into one, like TouchDesigner components) ----------
// A Block node keeps its own little graph: n._inner (a live Graph, never saved directly) and n.block.exposed,
// the inner settings it shows on the outside ([{ id, k }]). Saved as { exposed, graph } in toJSON.
const MAX_DEPTH = 4;
export function defaultInner() {
  const g = new Graph();
  const a = g.add('blockin', { x: 0, y: 0 }),
    o = g.add('output', { x: 420, y: 0 });
  g.connect(a.id, o.id, 0);
  return g;
}
export function innerOf(n) {
  if (!n._inner) n._inner = defaultInner();
  if (!n.block) n.block = { exposed: [] };
  return n._inner;
}
function blockFrom(raw, depth) {
  const exposed = (Array.isArray(raw?.exposed) ? raw.exposed : [])
    .filter(e => e && Number.isInteger(e.id) && typeof e.k === 'string' && e.k.length < 40)
    .slice(0, 24)
    .map(e => ({ id: e.id, k: e.k }));
  const inner = depth < MAX_DEPTH && raw?.graph ? Graph.from(raw.graph, depth + 1) : defaultInner();
  return { block: { exposed: exposed.filter(e => inner.nodes.has(e.id)) }, inner };
}
export const blockJSON = n => ({ exposed: (n.block?.exposed || []).map(e => ({ ...e })), graph: innerOf(n).toJSON() });
export const POP_OUT = new Set(['popsys', 'popemit', 'popforce', 'popshade', 'poprender']);
const POP_WRAPPERS = new Set(['block', 'blockin', 'loopin', 'loopout', 'nullpic', 'cachepic']);
const makesParticles = type => POP_OUT.has(NODE_TYPES[type]?.cat) || POP_WRAPPERS.has(type);
// 3D build nodes and effectors hand each other a 3D scene; the wrappers pass whatever they are given straight on.
const makesGeo = type => isGeoDef(NODE_TYPES[type]) || POP_WRAPPERS.has(type);

export class Graph {
  constructor() {
    this.nodes = new Map();
    this.nextId = 1;
    this.viewId = null;
    // Full HD, 1080p. If a device cannot keep up, the governor in main.js lowers the preview on its own
    // and says so (recordings and saved frames still use the chosen quality), and the quality picker
    // still goes from 360p to 4K. Saved projects keep whatever they were saved with.
    this.cfg = { aspect: '16:9', height: 1080 };
  }

  add(type, { x = 0, y = 0, params = {}, name, id, block } = {}) {
    const def = NODE_TYPES[type];
    if (!def) throw new Error('Unknown node type: ' + type);
    id = id ?? this.nextId++;
    this.nextId = Math.max(this.nextId, id + 1);
    const node = {
      id,
      type,
      x,
      y,
      name: name || '',
      params: { ...defaultsFor(def), ...params },
      inputs: Array(def.inputs || 0).fill(null),
      mods: [],
      bypass: false,
      fx: [],
    };
    if (def.block) {
      const b = blockFrom(block, 1);
      node.block = b.block;
      node._inner = b.inner;
    }
    fillDynamic(node);
    this.nodes.set(id, node);
    return node;
  }
  remove(id) {
    this.nodes.delete(id);
    for (const n of this.nodes.values()) {
      if (n.from) n.inputs.forEach((s, i) => s === id && delete n.from[i]);
      n.inputs = n.inputs.map(s => (s === id ? null : s));
      n.mods = n.mods.filter(m => m.src !== id);
    }
    if (this.viewId === id) this.viewId = null;
  }
  reaches(from, to, seen = new Set()) {
    // does `from` depend (upstream) on `to`?
    if (from === to) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    const n = this.nodes.get(from);
    if (!n) return false;
    return n.inputs.some(s => s != null && this.reaches(s, to, seen));
  }
  // Why this connection is not allowed, in words a person can act on, or null when it is allowed.
  // Everything that decides whether two nodes may be wired together lives here and nowhere else, so
  // the ports the editor lights up while you drag can never disagree with what the drop does.
  // Does this node hand a particle stream down its wire? Every particle node does, render nodes
  // included (they pass the particles on as well as drawing them). The wrappers are let through
  // without checking: a Block or a loop can carry a stream out of whatever is inside it, and a
  // wrongly refused wire is worse here than a wire that ends up on the stand-in fountain.
  whyNot(src, dst, slot) {
    const a = this.nodes.get(src),
      b = this.nodes.get(dst);
    if (!a || !b) return 'That node is gone.';
    if (src === dst) return 'A node can’t feed itself. Use Loop start and Loop end for that.';
    // pictures go into picture nodes, signals into signal nodes (like CHOP wires into CHOPs)
    // (a few effects have ports made for a signal, named in sigIn: sound and outside control)
    const sigPort = !isMod(b) && !!NODE_TYPES[b.type]?.sigIn?.includes(slot);
    if (sigPort && !isMod(a)) return 'That port takes a signal, such as Audio level or LFO, not a picture.';
    if (isMod(a) && !isMod(b) && !sigPort) return 'A signal can’t be a picture. Drop it on the node to drive one of its settings instead.';
    if (!isMod(a) && isMod(b)) return 'That’s a signal port. Signal tools take signals, not pictures.';
    if (!(slot >= 0 && slot < b.inputs.length))
      return isMod(b) ? 'That signal tool has no input.' : 'That node has no input to connect to.';
    if (this.reaches(src, dst)) return 'That would make a loop. Connect to a node further downstream instead.';
    // Particle ports take particles. A picture dropped on one used to connect without complaint, and
    // the node then quietly ran a built-in demo fountain instead - the same fountain in every node,
    // so a whole chain drew the identical spray and looked as though none of it did anything.
    const pin = NODE_TYPES[b.type]?.popIn;
    if (pin?.includes(slot) && !makesParticles(a.type))
      return 'That port takes particles, not a picture. To turn a picture into particles, wire it into a Picture emitter (Particles · Emitters) and the emitter into this node.';
    // A 3D port used to refuse a picture. Now anything goes in: a picture wired into one becomes a flat
    // card with the picture on it (see pictureCard in geo/core.js), so a clip or an effect chain can be
    // cloned, placed and lit like any other object. A particle stream is the one thing that still can't:
    // its texture holds raw positions, so it would draw as noise rather than as the spray you see.
    const gin = NODE_TYPES[b.type]?.geoIn;
    if (gin?.includes(slot) && makesParticles(a.type) && !makesGeo(a.type))
      return 'That port takes 3D objects or a picture, not particles. Wire the particles into Render particles first, then this.';
    return null;
  }
  // A shape (Box, Circle, Text 3D...) has no port of its own, but a picture dropped on one has an obvious
  // meaning: wear it. That takes a Material holding both, which the editor puts in (see wrapOnto).
  canWrap(src, dst) {
    const a = this.nodes.get(src),
      b = this.nodes.get(dst);
    if (!a || !b || src === dst || isMod(a) || b.inputs.length || !isGeoDef(NODE_TYPES[b.type])) return false;
    return !isGeoDef(NODE_TYPES[a.type]) && !makesParticles(a.type);
  }
  // Put the picture on the shape. A Material already dressing the shape takes the picture; otherwise a new one
  // goes in, and everything the shape fed is fed by the Material instead - except anything the picture itself
  // is made from, which keeps the bare shape, since feeding that from the Material would be a loop.
  wrapOnto(src, dst, at) {
    if (!this.canWrap(src, dst)) return null;
    const fed = [...this.nodes.values()].filter(n => n.inputs.includes(dst) && !this.reaches(src, n.id));
    let mat = fed.find(n => n.type === 'g3mat' && n.inputs[0] === dst);
    const added = !mat;
    if (added) {
      mat = this.add('g3mat', at);
      for (const n of fed) n.inputs = n.inputs.map((s, i) => (s === dst ? (n.from && delete n.from[i], mat.id) : s));
      mat.inputs[0] = dst;
    }
    mat.inputs[1] = src;
    mat.params.pic = true;
    return { mat, added, shown: [...this.nodes.values()].some(n => n.inputs.includes(mat.id)) };
  }
  // A picture dropped on a particles port has an obvious meaning too: become particles. That takes a Picture
  // emitter in between, which the editor puts in (see emitInto).
  canEmit(src, dst, slot) {
    const a = this.nodes.get(src),
      b = this.nodes.get(dst);
    if (!a || !b || isMod(a) || isMod(b) || makesParticles(a.type) || isGeoDef(NODE_TYPES[a.type])) return false;
    return !!NODE_TYPES[b.type]?.popIn?.includes(slot) && !this.reaches(src, dst);
  }
  // The picture, through a Picture emitter, into the port. An emitter the same picture already feeds is used again.
  emitInto(src, dst, slot, port = 0, at) {
    if (!this.canEmit(src, dst, slot)) return null;
    let em = [...this.nodes.values()].find(
      n => n.type === 'popemittop' && !n.bypass && n.inputs[0] === src && (n.from?.[0] | 0) === port && !this.reaches(n.id, dst),
    );
    const added = !em;
    if (added) {
      em = this.add('popemittop', at);
      this.connect(src, em.id, 0, port);
    }
    this.connect(em.id, dst, slot);
    return { em, added };
  }
  // port: which of the source's outputs, for the few nodes that have several (outPorts); 0 is its picture
  connect(src, dst, slot, port = 0) {
    if (this.whyNot(src, dst, slot)) return false;
    const n = this.nodes.get(dst);
    n.inputs[slot] = src;
    if (n.from) delete n.from[slot];
    if (port > 0 && NODE_TYPES[this.nodes.get(src).type].outPorts?.[port]) (n.from ||= {})[slot] = port;
    return true;
  }
  disconnect(dst, slot) {
    const b = this.nodes.get(dst);
    if (b) b.inputs[slot] = null;
    if (b?.from) delete b.from[slot];
  }
  bind(nodeId, param, src, amt = 0.5) {
    const n = this.nodes.get(nodeId),
      s = this.nodes.get(src);
    if (!n || !s || !isMod(s) || isMod(n)) return null;
    if (!paramsOf(NODE_TYPES[n.type], n).some(p => p.k === param && p.t === 'range')) return null;
    let m = n.mods.find(m => m.p === param && m.src === src);
    if (!m) {
      // signals that rest at 0 (sound, hits) push the slider up from where it is; others swing around it
      m = NODE_TYPES[s.type].oneSided ? { p: param, src, amt, mode: 'add' } : { p: param, src, amt };
      n.mods.push(m);
    }
    return m;
  }
  unbind(nodeId, param, src) {
    const n = this.nodes.get(nodeId);
    if (n) n.mods = n.mods.filter(m => !(m.p === param && m.src === src));
  }
  clone(id) {
    const n = this.nodes.get(id);
    if (!n) return null;
    const c = this.add(n.type, { x: n.x + 40, y: n.y + 40, params: { ...n.params }, name: n.name });
    c.bypass = n.bypass;
    c.inputs = [...n.inputs];
    if (n.from) c.from = { ...n.from };
    c.mods = n.mods.map(m => ({ ...m }));
    c.fx = (n.fx || []).map(a => ({ ...a, params: { ...a.params } }));
    if (n.com) c.com = { ...n.com };
    if (n.exprs) c.exprs = { ...n.exprs };
    if (n.block) {
      const b = blockFrom(blockJSON(n), 1);
      c.block = b.block;
      c._inner = b.inner;
    }
    return c;
  }
  output() {
    for (const n of this.nodes.values()) if (n.type === 'output') return n;
    return null;
  }
  get aspect() {
    return ASPECTS[this.cfg.aspect] || 16 / 9;
  }
  // The quality is the frame's short side, as video sizes are named: 1080p is 1920x1080 wide and
  // 1080x1920 on a phone held upright. (It used to be the height whatever the shape, so a 9:16
  // "1080p" frame was only 608 pixels wide.) The long side stops at 3840, 4K, keeping the shape.
  size() {
    const q = Math.min(this.cfg.height, this.previewCap || 1e9),
      a = this.aspect;
    let W = a >= 1 ? q * a : q,
      H = a >= 1 ? q : q / a;
    const big = Math.max(W, H);
    if (big > 3840) {
      W *= 3840 / big;
      H *= 3840 / big;
    }
    return { W: Math.round(W / 2) * 2, H: Math.round(H / 2) * 2 };
  }

  toJSON() {
    return {
      v: SAVE_VERSION,
      cfg: this.cfg,
      nodes: [...this.nodes.values()].map(n => ({
        id: n.id,
        type: n.type,
        x: Math.round(n.x),
        y: Math.round(n.y),
        name: n.name,
        params: n.params,
        inputs: n.inputs,
        from: n.from && Object.keys(n.from).length ? { ...n.from } : undefined,
        mods: n.mods,
        bypass: n.bypass,
        com: cleanCom(n.com),
        exprs: n.exprs && Object.keys(n.exprs).length ? { ...n.exprs } : undefined,
        fx: n.fx?.length ? n.fx : undefined,
        block: n.block ? blockJSON(n) : undefined,
      })),
    };
  }
  static from(json, depth = 0) {
    const g = new Graph();
    if (!json || !Array.isArray(json.nodes)) return g;
    if (json.cfg && ASPECTS[json.cfg.aspect]) g.cfg.aspect = json.cfg.aspect;
    if (json.cfg && [360, 540, 720, 1080, 1440, 2160].includes(json.cfg.height)) g.cfg.height = json.cfg.height;
    if (json.cfg && typeof json.cfg.finger === 'string') g.cfg.finger = json.cfg.finger;
    // which of My projects this is, and what it is called
    if (typeof json.cfg?.proj === 'string' && json.cfg.proj.length < 40) g.cfg.proj = json.cfg.proj;
    if (typeof json.cfg?.title === 'string') g.cfg.title = json.cfg.title.slice(0, 60);
    if (json.cfg?.files && typeof json.cfg.files === 'object') {
      const f = {};
      for (const [k, v] of Object.entries(json.cfg.files)) if (/^\d+$/.test(k) && typeof v === 'string' && v.length < 40) f[k] = v;
      g.cfg.files = f;
    } // node id -> saved file on this device
    const ver = Number.isFinite(json.v) ? json.v : 3; // no version at all means it predates them
    for (const raw of json.nodes) {
      const def = NODE_TYPES[raw.type];
      if (!def || !Number.isInteger(raw.id)) continue;
      const params = cleanParams(def, migrateParams(raw.type, raw.params, ver));
      const n = g.add(raw.type, {
        id: raw.id,
        x: Number(raw.x) || 0,
        y: Number(raw.y) || 0,
        params,
        name: typeof raw.name === 'string' ? raw.name.slice(0, 40) : '',
      });
      n.bypass = !!raw.bypass;
      if (def.block) {
        const b = blockFrom(raw.block, depth);
        n.block = b.block;
        n._inner = b.inner;
      }
      fillDynamic(n, raw.params || {});
      const com = cleanCom(raw.com);
      if (com) n.com = com;
      const ex = cleanExprs(def, n, raw.exprs);
      if (ex) n.exprs = ex;
      n.fx = (Array.isArray(raw.fx) ? raw.fx : [])
        .slice(0, 12)
        .filter(a => a && NODE_TYPES[a.type] && Number.isInteger(a.id))
        .map(a => ({
          id: a.id,
          type: a.type,
          params: cleanParams(NODE_TYPES[a.type], migrateParams(a.type, a.params, ver)),
          scope: a.scope === 1 ? 1 : 0,
          on: a.on !== false,
          mix: Number.isFinite(a.mix) ? clamp(a.mix, 0, 1) : 1,
          thr: Number.isFinite(a.thr) ? clamp(a.thr, 0.005, 0.5) : 0.04,
        }));
      n._in = Array.isArray(raw.inputs) ? raw.inputs : [];
      n._from = raw.from && typeof raw.from === 'object' ? raw.from : {};
      n._mods = Array.isArray(raw.mods) ? raw.mods : [];
    }
    for (const n of g.nodes.values()) {
      (n._in || []).forEach((s, i) => {
        if (s != null && g.nodes.has(s)) g.connect(s, n.id, i, n._from[i] | 0);
      });
      delete n._from;
      for (const m of n._mods || []) {
        const def = NODE_TYPES[n.type];
        if (Number.isInteger(m.src) && Number.isFinite(m.amt)) {
          const b = g.bind(n.id, m.p, m.src, clamp(m.amt, -3, 3));
          if (b) {
            if (m.mode === 'add') b.mode = 'add';
            else delete b.mode;
          }
        }
      }
      delete n._in;
      delete n._mods;
    }
    if (!g.output()) g.add('output', { x: 800, y: 0 });
    return g;
  }
}

export class History {
  constructor(max = 80) {
    this.max = max;
    this.stack = [];
    this.i = -1;
  }
  reset(json) {
    this.stack = [JSON.stringify(json)];
    this.i = 0;
  }
  push(json) {
    const s = JSON.stringify(json);
    if (s === this.stack[this.i]) return false;
    this.stack = this.stack.slice(0, this.i + 1);
    this.stack.push(s);
    if (this.stack.length > this.max) this.stack.shift();
    this.i = this.stack.length - 1;
    return true;
  }
  get canUndo() {
    return this.i > 0;
  }
  get canRedo() {
    return this.i < this.stack.length - 1;
  }
  undo() {
    return this.canUndo ? JSON.parse(this.stack[--this.i]) : null;
  }
  redo() {
    return this.canRedo ? JSON.parse(this.stack[++this.i]) : null;
  }
}

export class Runner {
  constructor(eng, graph, app) {
    this.eng = eng;
    this.g = graph;
    this.app = app;
    this.t = 0;
    this.paused = false;
    this.rts = new Map();
    this.states = new Map();
    this.res = new Map();
    this.vals = new Map();
    this.streams = new Map(); // extra data a signal hands down its wire (e.g. the sound's spectrum)
    this.loops = new Map(); // feedback loops: loop number -> last frame's picture, written by Loop end, read by Loop start
    this.idle = new Set(); // signal tools waiting for a signal to be wired in
    this.hist = new Map();
    this.sizeKey = '';
    this.frags = new Map();
    this.errors = new Set();
    this.cook = new Map(); // node id -> how long it took to draw, in ms (smoothed), shown on its Common page
    this.exprFns = new Map(); // formula text -> compiled formula (null if it does not parse)
    this.ev = { t: 0, frame: 0, beat: 0, bar: 0, bpm: 120 };
  }
  // A slider's formula, compiled once and reused
  exprFn(src) {
    if (!this.exprFns.has(src)) {
      if (this.exprFns.size > 400) this.exprFns.clear();
      let f = null;
      try {
        f = compileExpr(src);
      } catch (e) {
        f = null;
      }
      this.exprFns.set(src, f);
    }
    return this.exprFns.get(src);
  }
  // A node now drawing at another size: its scratch pictures of the old size are made again at the
  // new one, with their picture scaled across, as resizeAll does for the whole frame.
  regrow(st, w, h) {
    const e = this.eng;
    for (const k in st.tmps || {}) {
      const r = st.tmps[k];
      if (!r || r.w !== st.frameW0 || r.h !== st.frameH0 || k === '__lock') continue;
      const n = e.rt(w, h, { depth: r.depth, eightBit: r.eightBit, f32: r.f32 });
      e.copy(r, n);
      e.free(r);
      st.tmps[k] = n;
    }
  }
  setGraph(g) {
    this.freeAll();
    this.g = g;
  }
  freeAll() {
    this.eng.free(this.demoRT);
    this.demoRT = null;
    for (const id of [...this.states.keys()]) this.drop(id);
    for (const rt of this.rts.values()) this.eng.free(rt);
    this.rts.clear();
    this.states.clear();
    this.res.clear();
    this.loops.clear();
  }
  // A new frame size (a quality change, the frame shape, or the preview stepping down on a slow device)
  // keeps every node's state, so simulations, particles, cloth, smoke and trails carry on instead of
  // starting again. Scratch pictures and outputs the size of the old frame are made again at the new
  // size with their picture scaled across; a node's own pictures of other sizes are its own business
  // (every node that keeps one checks its size each frame).
  resizeAll(W, H) {
    const e = this.eng,
      [oW, oH] = this.sizeKey.split('x').map(Number);
    const grow = rt => {
      if (!rt || rt.w !== oW || rt.h !== oH) return rt;
      const n = e.rt(W, H, { depth: rt.depth, eightBit: rt.eightBit });
      e.copy(rt, n);
      e.free(rt);
      return n;
    };
    for (const st of this.states.values()) for (const k in st.tmps || {}) st.tmps[k] = grow(st.tmps[k]);
    for (const [id, rt] of this.rts) this.rts.set(id, grow(rt));
    this.res.clear();
    e.free(this.demoRT);
    this.demoRT = null;
  }
  // Everything a node made for itself. What the node's own dispose does not know of is found here: the picture it
  // paints its lines or words on, the mask of what it found, and the small copy it reads back
  freeState(def, st) {
    const e = this.eng;
    def?.dispose?.(st, e);
    for (const k in st.tmps || {}) e.free(st.tmps[k]);
    for (const k of ['tex', 'mtex', 'mk', 'atlas']) if (st[k] instanceof WebGLTexture) (e.gl.deleteTexture(st[k]), (st[k] = null));
    for (const h of [st.hold, st.bright?.hold]) if (h?.rt) e.freeHold(h);
    if (st.vrt?.fbo) (e.free(st.vrt), (st.vrt = null));
  }
  drop(id) {
    const st = this.states.get(id);
    if (st) {
      // by now the node itself is usually gone, so what it was is kept with its state
      this.freeState(NODE_TYPES[st.type0 || this.g.nodes.get(id)?.type], st);
      for (const k in st.fx || {}) this.freeAddon(st.fx[k]);
    }
    this.states.delete(id);
    this.eng.free(this.rts.get(id));
    this.rts.delete(id);
    this.res.delete(id);
    this.vals.delete(id);
    this.streams.delete(id);
    this.hist.delete(id);
    this.cook.delete(id);
  }

  ctxFor(def, n, P, ins, tgt, st, t, W, H) {
    const eng = this.eng;
    return {
      eng,
      node: n,
      P,
      ins,
      out: tgt,
      t,
      W,
      H,
      aspect: W / H,
      state: st,
      app: this.app,
      loops: this.loops,
      // the value of a signal wired into port i (0 to 1), or undefined when there is none
      sig: i => (n.inputs[i] == null ? undefined : this.vals.get(n.inputs[i])),
      // whether anything uses output number i
      wants: i => !!this.taps?.get(n.id)?.has(i),
      // mark this node as failed without throwing (e.g. a Block whose inside failed)
      fail: () => this.errors.add(n.id),
      run: (name = 'main', target = tgt, extraU = {}, samplers = {}) => {
        const k = def.type + ':' + name;
        let frag = this.frags.get(k);
        if (!frag) {
          frag = composeFrag(def, name);
          this.frags.set(k, frag);
        }
        const ok = eng.pass(
          k,
          frag,
          target,
          {
            uRes: [target.w, target.h],
            uTime: t,
            uAspect: target.w / target.h,
            uHas: [ins[0] ? 1 : 0, ins[1] ? 1 : 0],
            ...this.paramUniforms(def, P),
            ...extraU,
          },
          { uIn0: ins[0]?.tex, uIn1: ins[1]?.tex, uIn2: ins[2]?.tex, uIn3: ins[3]?.tex, ...samplers },
        );
        if (!ok) this.errors.add(n.id);
        return ok;
      },
      tmp: name => {
        st.tmps = st.tmps || {};
        if (!st.tmps[name]) st.tmps[name] = eng.rt(W, H);
        return st.tmps[name];
      },
      // another node's latest picture, for a node that reaches it without a wire (Select); see refs
      pic: id => this.res.get(id) || null,
      graph: this.g,
    };
  }
  // A setting's current value as a share of its slider (0 to 1), for the Parameter signal: after formulas,
  // Block controls and signals, before the scaling a pixel slider gets for the frame's size.
  paramLevel(node, key) {
    const def = NODE_TYPES[node.type],
      p = def && paramsOf(def, node).find(q => q.k === key);
    if (!p) return null;
    const v = (isMod(node) ? node.params : this.effective(node, def, PX_REF))[key] ?? node.params[key] ?? p.v;
    if (p.t === 'range') return p.max > p.min ? (v - p.min) / (p.max - p.min) : 0;
    if (p.t === 'bool') return v ? 1 : 0;
    if (p.t === 'select') return (v | 0) / Math.max(1, p.opts.length - 1);
    if (p.t === 'color') {
      const c = hexRGB(v || '#000000');
      return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
    }
    return null;
  }
  // milliseconds the picture nodes took last frame, all together
  cookTotal() {
    let s = 0;
    for (const v of this.cook.values()) s += v;
    return s;
  }
  // Add-on effects attached to one node. Each runs on that node's result only, so nothing upstream or
  // in other branches changes. "Just this node's part" isolates what the node changed compared with its
  // input, runs the add-on on that, and lays it back over the untouched rest.
  applyAddons(n, rt, ins, t, W, H) {
    if (!n.fx?.length) return rt;
    const eng = this.eng,
      st = this.states.get(n.id);
    st.fx = st.fx || {};
    const live = new Set(n.fx.map(a => a.id));
    for (const k of Object.keys(st.fx))
      if (!live.has(+k)) {
        this.freeAddon(st.fx[k]);
        delete st.fx[k];
      }
    let cur = rt;
    const base = ins[0];
    for (const a of n.fx) {
      const ad = NODE_TYPES[a.type];
      if (!a.on || !ad || isSigDef(ad) || ad.cat === 'out') continue;
      let S = st.fx[a.id];
      if (S && (S.out.w !== W || S.out.h !== H)) {
        this.freeAddon(S);
        S = null;
      }
      if (!S) S = st.fx[a.id] = { type: a.type, st: {}, out: eng.rt(W, H, { depth: !!ad.depth }), iso: eng.rt(W, H), res: eng.rt(W, H) };
      const part = a.scope !== 1 && !!base;
      const U = { uRes: [W, H], uAspect: W / H, uTime: t, uHas: [1, 1], uThr: a.thr ?? 0.04, uPart: part ? 1 : 0, uMix: a.mix ?? 1 };
      let src = cur;
      if (part) {
        eng.pass('fx:iso', ISOFRAG, S.iso, U, { uIn0: cur.tex, uIn1: base.tex });
        src = S.iso;
      }
      const P = { ...defaultsFor(ad), ...a.params };
      try {
        const ctx = this.ctxFor(ad, n, P, [src, null, null, null], S.out, S.st, t, W, H);
        if (ad.render) ad.render(ctx);
        else ctx.run('main');
      } catch (e) {
        console.error('[flux add-on]', ad.type, e);
        continue;
      }
      eng.pass('fx:mix', MIXFRAG, S.res, U, { uIn0: cur.tex, uIn1: S.out.tex, uIn2: (base || cur).tex });
      cur = S.res;
    }
    return cur;
  }
  freeAddon(S) {
    if (!S) return;
    for (const r of [S.out, S.iso, S.res]) this.eng.free(r);
    this.freeState(NODE_TYPES[S.type], S.st);
  }
  effective(node, def, nodeH) {
    const P = {},
      ps = paramsOf(def, node);
    for (const p of ps) {
      if (p.t === 'group') continue;
      P[p.k] = node.params[p.k] ?? p.v;
    }
    // a Block's published controls set the settings of the nodes inside it
    const ov = this.overrides?.get(node.id);
    if (ov) Object.assign(P, ov);
    // settings a Script node is moving: script id -> node id -> values
    if (this.driven?.size)
      for (const m of this.driven.values()) {
        const o = m.get(node.id);
        if (o) Object.assign(P, o);
      }
    // a formula typed into a slider sets it every frame; v is where the slider itself is set
    if (node.exprs) {
      const ev = this.ev;
      for (const p of ps) {
        const src = p.t === 'range' && node.exprs[p.k];
        const f = src && this.exprFn(src);
        if (!f) continue;
        ev.v = P[p.k];
        ev.lo = p.min;
        ev.hi = p.max;
        const r = f(ev);
        if (Number.isFinite(r)) P[p.k] = clamp(r, p.min, p.max);
      }
    }
    for (const m of node.mods) {
      const p = ps.find(q => q.k === m.p);
      if (!p || p.t !== 'range') continue;
      const mv = this.vals.get(m.src);
      if (mv === undefined) continue;
      const push = m.mode === 'add' ? mv : mv - 0.5;
      P[m.p] = clamp(P[m.p] + push * m.amt * (p.max - p.min), p.min, p.max);
    }
    // Settings counted in pixels (a blur radius, a block or glyph size, a line spacing) were tuned on a
    // 720-pixel-high frame. Scale them with the frame so a sharper frame shows the same picture, finer,
    // instead of every blur and block shrinking as the quality goes up.
    const k = nodeH ? nodeH / PX_REF : this.pxK || 1;
    if (k !== 1) for (const p of ps) if (p.unit === 'px' && p.t === 'range') P[p.k] *= k;
    return P;
  }
  paramUniforms(def, P) {
    const u = {};
    for (const p of def.params || []) {
      if (p.t === 'group' || p.t === 'text' || p.t === 'code') continue;
      const v = P[p.k];
      u['p_' + p.k] = p.t === 'color' ? hexRGB(v) : p.t === 'bool' ? (v ? 1 : 0) : +v;
    }
    return u;
  }

  frame(dt, visible = new Set()) {
    const g = this.g,
      eng = this.eng,
      { W, H } = g.size();
    const key = W + 'x' + H;
    if (key !== this.sizeKey) {
      if (this.sizeKey) this.resizeAll(W, H);
      else this.freeAll();
      this.sizeKey = key;
      eng.W = W;
      eng.H = H;
    }
    this.pxK = H / PX_REF;
    if (!this.paused) this.t += dt;
    const t = this.t,
      nodes = g.nodes,
      sdt = this.paused ? 0 : clamp(dt, 0, 0.1);
    // what a slider's formula can use: the time, the frame, the beat at the project's tempo, and every
    // signal in the graph by name (last frame's value until the signals below are worked out)
    this.fcount = (this.fcount || 0) + 1;
    const bpm = clamp(+g.cfg.bpm || 120, 20, 300),
      ev = { t, frame: this.fcount, bpm, beat: (t * bpm) / 60, bar: (t * bpm) / 240 },
      reserved = new Set([...Object.keys(ev), 'v', 'lo', 'hi', 'pi', 'tau']),
      sigName = new Map();
    for (const n of nodes.values())
      if (isMod(n)) {
        const nm = exprName(n.name || NODE_TYPES[n.type].label);
        if (nm && !reserved.has(nm) && !(nm in ev)) {
          ev[nm] = this.vals.get(n.id) ?? 0;
          sigName.set(n.id, nm);
        }
      }
    this.ev = ev;
    // a script that was taken away or switched off lets go of the sliders it was moving
    if (this.driven?.size) for (const id of this.driven.keys()) if (!nodes.get(id) || nodes.get(id).bypass) this.driven.delete(id);
    // signals first, in wiring order: a signal that feeds another one is worked out before it
    const sigs = [],
      seenSig = new Set();
    const visitSig = n => {
      if (seenSig.has(n.id)) return;
      seenSig.add(n.id);
      for (const s of n.inputs) {
        const m = s != null && nodes.get(s);
        if (m && isMod(m)) visitSig(m);
      }
      sigs.push(n);
    };
    for (const n of nodes.values()) if (isMod(n)) visitSig(n);
    for (const n of sigs) {
      const def = NODE_TYPES[n.type];
      let st = this.states.get(n.id);
      if (!st) this.states.set(n.id, (st = { type0: n.type }));
      const sins = n.inputs.map(s => (s == null ? undefined : this.vals.get(s))),
        sstr = n.inputs.map(s => (s == null ? undefined : this.streams.get(s)));
      st.stream = undefined;
      // a signal tool that works on an incoming signal (Lag, Spring, Math...) but has none wired in has nothing to say:
      // leave the sliders it is wired to alone instead of dragging them to 0
      if (def.inputs && !def.runsEmpty && def.type !== 'expression' && def.type !== 'timer' && !sins.some(x => x !== undefined)) {
        this.vals.delete(n.id);
        this.idle.add(n.id);
        continue;
      }
      this.idle.delete(n.id);
      let v =
        n.bypass && def.inputs
          ? (sins[0] ?? 0)
          : def.evalMod(this.effective(n, def), {
              t,
              dt: sdt,
              rdt: dt,
              node: n,
              state: st,
              app: this.app,
              ins: sins,
              streams: sstr,
              graph: g,
              runner: this,
            });
      v = clamp(Number.isFinite(v) ? v : 0, 0, 1);
      this.vals.set(n.id, v);
      this.streams.set(n.id, n.bypass && def.inputs ? sstr[0] : st.stream);
      let h = this.hist.get(n.id);
      if (!h) this.hist.set(n.id, (h = []));
      h.push(v);
      if (h.length > 120) h.shift();
    }
    for (const [id, nm] of sigName) ev[nm] = this.vals.get(id) ?? 0;
    // which texture nodes do we need?
    const need = new Set(),
      roots = [];
    const out = g.output();
    if (out) roots.push(out.id);
    if (g.viewId != null) roots.push(g.viewId);
    for (const id of visible) roots.push(id);
    const order = [],
      mark = new Set();
    // Finger FX on the output screen: a hidden effect node slotted between the last effect and the output, driven by touches on the screen.
    let post = null;
    const fm = (g.cfg.finger || '').split(':');
    if (out && fm[0] && NODE_TYPES[fm[0]] && out.inputs[0] != null) {
      const pd = NODE_TYPES[fm[0]];
      post = {
        id: '__post',
        type: fm[0],
        x: 0,
        y: 0,
        name: '',
        params: { ...defaultsFor(pd), ghost: 0, picbg: 0, ...(fm[1] !== undefined ? { mode: +fm[1] } : {}) },
        inputs: [out.inputs[0]],
        mods: [],
        bypass: false,
      };
      nodes.set('__post', post);
    }
    const inp = n => (post && n === out ? ['__post'] : n.inputs);
    const visit = id => {
      if (mark.has(id)) return;
      mark.add(id);
      const n = nodes.get(id);
      if (!n || isMod(n)) return;
      if (!(n.bypass && n.type !== 'output')) {
        for (const s of inp(n))
          if (s != null) visit(s);
          else; // bypassed nodes still alias input 0
        // a node that reads other nodes' pictures without a wire (Select) has them worked out first
        const rd = NODE_TYPES[n.type];
        if (rd?.refs) for (const r of rd.refs(n, g)) if (r !== id) visit(r);
      }
      if (n.bypass && n.type !== 'output') {
        const s = n.inputs[0];
        if (s != null) visit(s);
      }
      order.push(id);
      need.add(id);
    };
    // the output (and a pinned node) and everything feeding them are "core"; nodes only needed for their own little preview
    // update every other frame, which roughly halves the cost of busy graphs on a phone
    visit(out?.id);
    if (g.viewId != null) visit(g.viewId);
    // which of the extra outputs anything is listening to, so a node makes only those
    this.taps = new Map();
    for (const id of order) {
      const n = nodes.get(id);
      for (const i in n.from || {}) {
        const s = n.inputs[i];
        if (s != null) (this.taps.get(s) || this.taps.set(s, new Set()).get(s)).add(n.from[i]);
      }
    }
    const core = new Set(order);
    for (const r of roots) visit(r);
    this.fno = (this.fno || 0) + 1;
    for (const id of order) {
      if (!core.has(id) && this.fno & 1 && this.res.has(id)) continue;
      const n = nodes.get(id),
        def = NODE_TYPES[n.type];
      // inside a Block, a port fed by a Block input that has nothing plugged in counts as empty
      const ins = inp(n).map((s, i) => {
        const from = s != null ? nodes.get(s) : null;
        if (from?.type === 'blockin' && def.cat !== 'out' && !this.app.blockIns?.[from.params.slot | 0]) return null;
        if (s == null) return null;
        // one of the node's other outputs, or its picture until it has made that one
        const port = n.from?.[i];
        return (port && !from?.bypass && this.states.get(s)?.ports?.[port]) || this.res.get(s) || null;
      });
      if (!ins[0] && def.inputs >= 1 && !def.optionalInput && !['out', 'src'].includes(def.cat) && !isSigDef(def) && !n.bypass) {
        if (!this.demoRT || this.demoRT.w !== W || this.demoRT.h !== H) {
          eng.free(this.demoRT);
          this.demoRT = eng.rt(W, H);
          this.demoT = -1;
        }
        if (this.demoT !== t) {
          eng.pass('demo', DEMOFRAG, this.demoRT, { uRes: [W, H], uTime: t, uAspect: W / H, uHas: [0, 0] }, {});
          this.demoT = t;
        }
        ins[0] = this.demoRT;
      }
      if (n.bypass && n.type !== 'output') {
        this.res.set(id, ins[0] || null);
        continue;
      }
      let st = this.states.get(id);
      if (!st) this.states.set(id, (st = { type0: n.type }));
      // the Common page: Lock keeps the picture the node had when it was locked
      const com = n.type === 'output' ? null : n.com;
      if (!com?.lock && st.tmps?.__lock) {
        eng.free(st.tmps.__lock);
        delete st.tmps.__lock;
      }
      if (com?.lock && st.tmps?.__lock) {
        this.res.set(id, st.tmps.__lock);
        continue;
      }
      // ...and the node can draw at its own size and pixel format
      // (a node that is itself about size, such as Resolution, says what it wants unless the Common page does)
      const [w, h] = def.outSize && !(com?.res | 0) ? def.outSize(n.params, W, H, ins) : nodeSize(com, W, H),
        fmt = com?.fmt | 0;
      let rt = this.rts.get(id);
      if (!rt || rt.w !== w || rt.h !== h || (rt.fmt | 0) !== fmt) {
        eng.free(rt);
        rt = eng.rt(w, h, { depth: !!def.depth, eightBit: fmt === 1, f32: fmt === 2 });
        rt.fmt = fmt;
        this.rts.set(id, rt);
      }
      if (st.frameW0 && (st.frameW0 !== w || st.frameH0 !== h)) this.regrow(st, w, h);
      st.frameW0 = w;
      st.frameH0 = h;
      const P = this.effective(n, def, h);
      const mk = P.wh_area | 0;
      const wet = P.wet !== undefined && (P.wet < 0.999 || mk > 0) && ins[0] && !def.depth;
      const gb = !!def.genBlend && !!ins[0] && (P.gmode | 0) > 0;
      let tgt = rt;
      if (wet || gb) {
        st.tmps = st.tmps || {};
        tgt = st.tmps.__wet || (st.tmps.__wet = eng.rt(w, h));
      }
      // Ray-traced shapes take one sample per pixel, so their outlines come out stepped. Those nodes
      // draw into a scratch picture first and have their edges smoothed on the way to the output.
      let draw = tgt;
      if (def.smooth) {
        st.tmps = st.tmps || {};
        draw = st.tmps.__raw || (st.tmps.__raw = eng.rt(w, h));
      }
      const ctx = this.ctxFor(def, n, P, ins, draw, st, t, w, h);
      const t0 = performance.now();
      try {
        if (def.render) def.render(ctx);
        else ctx.run('main');
        if (draw !== tgt) eng.smooth(draw, tgt);
        if (wet) {
          let paint = null;
          if (mk === 7) {
            // finger-painted area: a persistent mask that fingers on the output screen draw into
            st.tmps = st.tmps || {};
            st.tmps.pa = st.tmps.pa || eng.rt(w, h);
            st.tmps.pb = st.tmps.pb || eng.rt(w, h);
            const T = st.tmps;
            const fs = fingers(this.app, t, false);
            const dtp = Math.min(0.1, dt || 0.016);
            eng.pass(
              'paint',
              PAINTFRAG,
              T.pb,
              {
                uRes: [w, h],
                uAspect: w / h,
                uTime: t,
                uHas: [0, 0],
                ...fingerUniforms(fs),
                uDecay: Math.pow(Math.max(0.0001, 1 - P.wh_fade), dtp * 1.5),
                uBrush: P.wh_brush,
                uClear: P.wh_clear ? 1 : 0,
              },
              { uIn0: T.pa.tex },
            );
            [T.pa, T.pb] = [T.pb, T.pa];
            paint = T.pa;
          }
          const col = hexRGB(P.wh_col || '#ff3a8c');
          eng.pass(
            'wetmix',
            WETFRAG,
            rt,
            {
              uRes: [w, h],
              uAspect: w / h,
              uTime: t,
              uHas: [1, 0],
              uWet: P.wet,
              uArea: mk,
              uSoft: P.wh_soft,
              uInv: P.wh_inv ? 1 : 0,
              uLvl: P.wh_lvl,
              uTol: P.wh_tol,
              uX: P.wh_x,
              uY: P.wh_y,
              uSize: P.wh_size,
              uShow: P.wh_show ? 1 : 0,
              uCol: col,
            },
            { uIn0: ins[0].tex, uIn1: tgt.tex, uIn2: paint ? paint.tex : undefined },
          );
        }
        if (gb) eng.pass('genblend', GENFRAG, rt, { uRes: [w, h], uMode: P.gmode | 0, uAmt: P.gamt }, { uIn0: ins[0].tex, uIn1: tgt.tex });
        let res = this.applyAddons(n, rt, ins, t, w, h);
        if (com?.filt | 0 || res.filt) eng.filter(res, com?.filt | 0);
        if (com?.lock) {
          // the first frame after Lock is turned on: keep this picture
          const L = ((st.tmps = st.tmps || {}).__lock = eng.rt(res.w, res.h, { eightBit: !!res.eightBit, f32: !!res.f32 }));
          eng.copy(res, L);
          res = L;
        }
        this.res.set(id, res);
        const ms = performance.now() - t0,
          was = this.cook.get(id);
        this.cook.set(id, was == null ? ms : was * 0.9 + ms * 0.1);
      } catch (e) {
        console.error('[flux]', def.type, e);
        this.errors.add(id);
        this.res.set(id, rt);
      }
    }
    // free textures of nodes that no longer exist
    for (const id of [...this.rts.keys()]) if (!nodes.has(id)) this.drop(id);
    for (const id of [...this.states.keys()]) if (!nodes.has(id)) this.drop(id);
    if (post) nodes.delete('__post');
    const viewNode = g.viewId != null && nodes.has(g.viewId) ? g.viewId : out?.id;
    return this.res.get(viewNode) || null;
  }
}
