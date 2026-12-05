// Shader code: a node you program yourself in GLSL, like TouchDesigner's GLSL TOP.
// The code is compiled live as you type. Every `uniform float/vec3/bool` you declare becomes a control on the
// node (a slider, colour or switch) that signals can drive, and Shadertoy's mainImage() works unchanged.
// A broken edit never blanks the picture: the last version that compiled keeps running, and the errors are
// reported per line (shaderStatus) for the code editor to show.
import { CODE, HEADER, hexRGB } from '../kit.js';

// Extra inputs every shader gets, plus Shadertoy's names for the same things.
const PRE = `uniform sampler2D uPrev; uniform vec3 uMouse; uniform float uFrame;
#define iTime uTime
#define iTimeDelta (1./60.)
#define iFrame int(uFrame)
#define iResolution vec3(uRes,1.)
#define iChannel0 uIn0
#define iChannel1 uIn1
#define iMouse vec4(uMouse.xy*uRes,uMouse.z>.5?uMouse.xy*uRes:vec2(0.))
`;
const BUILT_IN = ['vUv', 'fragColor', 'uRes', 'uTime', 'uAspect', 'uHas', 'uIn0', 'uIn1', 'uPrev', 'uMouse', 'uFrame'];
const RESERVED = new Set([...BUILT_IN, 'iTime', 'iTimeDelta', 'iFrame', 'iResolution', 'iChannel0', 'iChannel1', 'iMouse']);
// a line that re-declares something Spectra already provides (common when pasting a whole shader) is switched off
const REDECL = new RegExp(`^\\s*(?:(?:uniform|in|out)\\s+)(?:(?:lowp|mediump|highp)\\s+)?\\w+\\s+(?:${[...RESERVED].join('|')})\\s*;`);

export const DEFAULT_CODE = `// Shader code: GLSL that runs for every pixel, live as you type.
// Ready to use: uIn0 and uIn1 (the pictures plugged in), uPrev (this node's last frame),
// vUv (0..1 position), uTime, uRes, uAspect, uMouse (x, y, pressed),
// and helpers: fbm(), vnoise(), hash21(), luma(), rot(), mirr(), hsv2rgb(), rgb2hsv().
// Each uniform you declare becomes a control that signals can drive:
//   uniform float amount; // 0, 2, 1      min, max, start  "Label"
//   uniform vec3 tint;    // #ff3a8c      a colour
//   uniform bool flip;                    a switch
// Pasting from Shadertoy? mainImage(), iTime and iChannel0 work as they are.

uniform float amount; // 0, 1, 0.5
uniform float speed;  // 0, 4, 1
uniform vec3 tint;    // #ff3a8c

void main() {
  vec2 p = (vUv - .5) * vec2(uAspect, 1.);
  float r = length(p);
  float wave = sin(r * 30. - uTime * speed * 4.) * .5 + .5;
  vec2 uv = vUv + normalize(p + 1e-5) * wave * amount * .02;
  vec3 c = texture(uIn0, uv).rgb;
  c = mix(c, c * tint * 1.6, wave * amount);
  fragColor = vec4(c, 1.);
}
`;

export const TEMPLATES = [
  { n: 'Ripple', code: DEFAULT_CODE },
  {
    n: 'Kaleidoscope',
    code: `// Kaleidoscope: folds the picture into mirrored slices.
uniform float slices; // 2, 16, 6
uniform float spin;   // -2, 2, 0.3
uniform float zoom;   // 0.3, 3, 1

void main() {
  vec2 p = (vUv - .5) * vec2(uAspect, 1.) / zoom;
  float a = atan(p.y, p.x) + uTime * spin, r = length(p);
  float s = TAU / floor(slices);
  a = abs(mod(a, s) - s * .5);
  vec2 uv = vec2(cos(a), sin(a)) * r / vec2(uAspect, 1.) + .5;
  fragColor = vec4(texture(uIn0, mirr(uv)).rgb, 1.);
}
`,
  },
  {
    n: 'Colour split',
    code: `// Colour split: pulls the colour channels apart and tears rows sideways.
uniform float split; // 0, 0.05, 0.012
uniform float tear;  // 0, 1, 0.4
uniform float rate;  // 0.5, 20, 6  "Tears per second"

void main() {
  float t = floor(uTime * rate);
  float row = floor(vUv.y * 40.);
  float jump = step(1. - tear * .35, hash21(vec2(row, t))) * (hash21(vec2(t, row)) - .5) * .2;
  vec2 uv = vec2(vUv.x + jump, vUv.y);
  vec2 d = vec2(split, 0.);
  vec3 c = vec3(texture(uIn0, uv + d).r, texture(uIn0, uv).g, texture(uIn0, uv - d).b);
  fragColor = vec4(c, 1.);
}
`,
  },
  {
    n: 'Feedback trails',
    code: `// Feedback trails: blends in this node's last frame (uPrev), zoomed and turned a little.
uniform float keep;  // 0, 0.98, 0.9  "Trail length"
uniform float zoom;  // 0.95, 1.05, 1.01
uniform float twist; // -0.05, 0.05, 0.01
uniform vec3 tint;   // #9fd0ff

void main() {
  vec2 p = rot(twist) * ((vUv - .5) * vec2(uAspect, 1.)) / zoom;
  vec3 old = texture(uPrev, p / vec2(uAspect, 1.) + .5).rgb * tint;
  vec3 now = texture(uIn0, vUv).rgb;
  fragColor = vec4(max(now, old * keep), 1.);
}
`,
  },
  {
    n: 'Plasma',
    code: `// Plasma: a generator. It makes its own picture, so nothing needs plugging in.
uniform float scale; // 1, 12, 4
uniform float speed; // 0, 3, 0.6
uniform vec3 colA;   // #1b0bff  "First colour"
uniform vec3 colB;   // #ff3a8c  "Second colour"

void main() {
  vec2 p = (vUv - .5) * vec2(uAspect, 1.) * scale;
  float t = uTime * speed;
  float v = sin(p.x + t) + sin(p.y * 1.3 - t) + sin(length(p) * 1.7 + t * 1.4) + fbm(p * .5 + t * .2) * 2.;
  vec3 c = mix(colA, colB, .5 + .5 * sin(v * 1.6));
  fragColor = vec4(c * (.75 + .25 * sin(v * 3.)), 1.);
}
`,
  },
  {
    n: 'Shadertoy',
    code: `// Shadertoy style: mainImage(), iTime, iResolution, iMouse and iChannel0 work as on Shadertoy.
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
  vec2 uv = fragCoord / iResolution.xy;
  vec3 pic = texture(iChannel0, uv).rgb;
  vec3 col = 0.5 + 0.5 * cos(iTime + uv.xyx + vec3(0, 2, 4));
  fragColor = vec4(mix(pic, col * pic * 1.8, 0.5), 1.0);
}
`,
  },
];

// ---------- turning code into a shader ----------
const hash = s => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36) + s.length.toString(36);
};
const HEAD = HEADER + PRE + '\n';
const OFFSET = HEAD.split('\n').length - 1; // source lines before the person's first line
export function prepare(code) {
  const lines = String(code).split('\n');
  const body = lines.map(l => (/^\s*#\s*version\b/.test(l) ? '' : REDECL.test(l) ? '// (provided by Spectra) ' + l : l)).join('\n');
  // Shadertoy code has mainImage() and no main(): call it
  const toy = /\bmainImage\s*\(/.test(body) && !/\bvoid\s+main\s*\(/.test(body);
  const wrap = toy ? '\nvoid main(){ vec4 c=vec4(0.,0.,0.,1.); mainImage(c, vUv*uRes); fragColor=vec4(c.rgb,1.); }\n' : '';
  return { src: HEAD + body + wrap, offset: OFFSET, lines: lines.length };
}
// Compiler log -> [{ line (1-based in the person's code, 0 = not tied to a line), msg }]
export function parseErrors(log, offset, nLines) {
  const out = [];
  for (const raw of String(log || '').split('\n')) {
    const m = /^\s*(?:ERROR|WARNING):\s*\d+:(\d+):\s*(.*)$/.exec(raw);
    if (!m) continue;
    let line = +m[1] - offset;
    if (line < 1 || line > nLines) line = 0;
    const msg = m[2]
      .replace(/^'([^']*)'\s*:\s*/, (s, w) => (w ? `'${w}': ` : ''))
      .replace(/\s+/g, ' ')
      .trim();
    if (!/compilation terminated/i.test(msg)) out.push({ line, msg: msg || 'Syntax error' });
  }
  if (!out.length)
    out.push({
      line: 0,
      msg: String(log || 'The shader could not be compiled.')
        .trim()
        .slice(0, 300),
    });
  return out.slice(0, 20);
}

// ---------- uniforms become controls ----------
const human = n =>
  n
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z0-9])/g, '$1 $2')
    .replace(/^./, c => c.toUpperCase());
const niceStep = range => {
  const s = Math.pow(10, Math.floor(Math.log10(Math.max(1e-6, range / 400))));
  return Math.max(0.0001, Math.min(1, s));
};
const UCACHE = new Map();
export function parseUniforms(code) {
  code = String(code ?? '');
  let list = UCACHE.get(code);
  if (list) return list;
  list = [];
  const seen = new Set();
  const re = /^[ \t]*uniform\s+(?:(?:lowp|mediump|highp)\s+)?(float|vec3|bool)\s+([A-Za-z_]\w*)\s*;[ \t]*(?:\/\/(.*))?$/gm;
  let m;
  while ((m = re.exec(code)) && list.length < 24) {
    const [, type, name, note = ''] = m;
    if (RESERVED.has(name) || seen.has(name) || name.length > 30) continue;
    seen.add(name);
    const q = /"([^"]{1,40})"/.exec(note);
    const l = q ? q[1] : human(name),
      rest = note.replace(/"[^"]*"/g, ''),
      k = 'u_' + name;
    if (type === 'vec3') {
      const hex = /#[0-9a-f]{6}\b/i.exec(rest);
      list.push({ t: 'color', k, l, v: hex ? hex[0].toLowerCase() : '#ffffff', u: name });
    } else if (type === 'bool') {
      list.push({ t: 'bool', k, l, v: /\b(on|true|yes)\b/i.test(rest), u: name });
    } else {
      const nums = (rest.match(/-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/gi) || []).map(Number).filter(Number.isFinite);
      let [min, max, v] = nums.length >= 2 ? nums : [0, 1, 0.5];
      if (!(max > min)) [min, max] = [0, 1];
      if (!Number.isFinite(v)) v = nums.length >= 2 ? min : 0.5;
      v = Math.min(max, Math.max(min, v));
      const step = /\bint(eger)?\b|\bwhole\b/i.test(rest) ? 1 : niceStep(max - min);
      list.push({ t: 'range', k, l, min, max, v, step, u: name });
    }
  }
  if (UCACHE.size > 60) UCACHE.delete(UCACHE.keys().next().value);
  UCACHE.set(code, list);
  return list;
}

// node -> { ok, errors: [{ line, msg }], ver } for the code editor (WeakMap: nodes inside Blocks can share ids)
export const shaderStatus = new WeakMap();

const FALLBACK =
  HEADER +
  `void main(){ vec3 c=uHas.x>.5?texture(uIn0,vUv).rgb*.35:vec3(.03); float s=step(.5,fract((vUv.x+vUv.y)*uRes.y/28.));
  fragColor=vec4(mix(c,vec3(.55,.08,.12),s*.35),1.); }`;

function mouse(app) {
  const t = app?.inputs?.touch,
    f = t?.pts?.[0],
    p = app?.inputs?.pointer || { x: 0.5, y: 0.5 };
  return f ? [f.x, 1 - f.y, 1] : [p.x, 1 - p.y, 0];
}

function render(c) {
  const st = c.state,
    eng = c.eng,
    code = String(c.P.code ?? DEFAULT_CODE);
  if (st.code !== code) {
    st.code = code;
    const prep = prepare(code),
      key = 'glsl:' + hash(code),
      r = eng.tryProgram(key, prep.src);
    if (r.ok) {
      if (st.good && st.good.key !== key) eng.dropProgram(st.good.key);
      st.good = { key, src: prep.src, prev: /\buPrev\b/.test(code) };
    } else eng.dropProgram(key);
    const old = shaderStatus.get(c.node);
    shaderStatus.set(c.node, {
      ok: r.ok,
      errors: r.ok ? [] : parseErrors(r.log, prep.offset, prep.lines),
      ver: (old?.ver || 0) + 1,
      running: !!st.good,
    });
  }
  const W = c.out.w,
    H = c.out.h;
  if (!st.good) {
    eng.pass('glsl:fallback', FALLBACK, c.out, { uRes: [W, H], uHas: [c.ins[0] ? 1 : 0, 0] }, { uIn0: c.ins[0]?.tex });
    return;
  }
  st.frame = (st.frame || 0) + 1;
  const U = {
    uRes: [W, H],
    uTime: c.t,
    uAspect: W / H,
    uHas: [c.ins[0] ? 1 : 0, c.ins[1] ? 1 : 0],
    uFrame: st.frame,
    uMouse: mouse(c.app),
  };
  for (const p of parseUniforms(code)) {
    const v = c.P[p.k] ?? p.v;
    U[p.u] = p.t === 'color' ? hexRGB(v) : p.t === 'bool' ? (v ? 1 : 0) : +v;
  }
  const S = { uIn0: c.ins[0]?.tex, uIn1: c.ins[1]?.tex };
  const prev = st.good.prev ? c.tmp('prev') : null;
  if (prev) S.uPrev = prev.tex;
  eng.pass(st.good.key, st.good.src, c.out, U, S);
  if (prev) eng.copy(c.out, prev);
}

export const SHADER_NODES = [
  {
    type: 'glsl',
    label: 'Shader code',
    cat: 'fx',
    inputs: 2,
    inputNames: ['picture A (uIn0)', 'picture B (uIn1)'],
    desc: 'Write your own GLSL, live. Each uniform you declare becomes a control that signals can drive. Shadertoy code works too.',
    noAddon: true,
    dynAfter: 'code',
    templates: TEMPLATES,
    params: [CODE('code', 'Code', DEFAULT_CODE)],
    dynParams: n => parseUniforms(n.params?.code ?? DEFAULT_CODE),
    render,
    dispose(st, eng) {
      if (st.good) eng.dropProgram(st.good.key);
    },
  },
];
