// Shared node-definition helpers and the GLSL prelude.
export const R = (k, l, min, max, v, step = 0.01, unit = '') => ({ t: 'range', k, l, min, max, v, step, unit });
export const S = (k, l, opts, v = 0) => ({ t: 'select', k, l, opts, v });
export const C = (k, l, v) => ({ t: 'color', k, l, v });
export const B = (k, l, v = false) => ({ t: 'bool', k, l, v });
export const T = (k, l, v, rows = 1) => ({ t: 'text', k, l, v, rows });
export const G = l => ({ t: 'group', l });
// Code editor setting (the Shader code node). Kept out of the uniforms; long texts are allowed.
export const CODE = (k, l, v) => ({ t: 'code', k, l, v, max: 20000 });
// A node's full list of settings. Most nodes have a fixed list (def.params); some build extra settings from
// what the node holds (def.dynParams): the Shader code node's uniforms, a Block's published controls.
export const paramsOf = (def, node) => {
  const base = def?.params || [];
  if (!def?.dynParams || !node) return base;
  const dyn = def.dynParams(node);
  return dyn.length ? base.concat(dyn) : base;
};
// Show a slider only when it matters: W(R(...), { mode: [1, 2] }) or W(R(...), P => P.wire > 0)
export const W = (p, when) => ({ ...p, when });
// true when a slider's `when` rule matches the node's current settings
export const shown = (p, P) => {
  const w = p.when;
  if (!w) return true;
  if (typeof w === 'function') return !!w(P);
  return Object.entries(w).every(([k, v]) =>
    Array.isArray(v) ? v.includes(typeof P[k] === 'boolean' ? P[k] : Math.round(+P[k])) : P[k] === v,
  );
};
// '#rrggbb' -> [r, g, b] in 0..1, for colour uniforms
// '#rrggbb' + alpha -> a CSS colour, for 2D canvas drawing
export const rgba = (h, a = 1) => {
  const n = parseInt(h.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};
export const hexRGB = h => {
  const n = parseInt(h.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
// Turn a colour round the colour wheel by `turns` (0..1); greys and white stay as they are.
export const hueShift = (hex, turns) => {
  const [r, g, b] = hexRGB(hex),
    mx = Math.max(r, g, b),
    mn = Math.min(r, g, b),
    d = mx - mn;
  if (d < 1e-4 || !turns) return hex;
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (((h / 6 + turns) % 1) + 1) % 1;
  const l = (mx + mn) / 2,
    sat = d / (1 - Math.abs(2 * l - 1)),
    f = n => {
      const k = (n + h * 12) % 12;
      return l - sat * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    };
  return (
    '#' +
    [f(0), f(8), f(4)]
      .map(v =>
        Math.round(Math.max(0, Math.min(1, v)) * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
};

export const CATS = {
  src: { label: 'Sources', color: '#3DDC97' },
  gen: { label: 'Generators', color: '#59C9F5' },
  fx: { label: 'Effects', color: '#8FA2FF' },
  glitch: { label: 'Glitch & data', color: '#FF9A52' },
  detect: { label: 'Tracking overlays', color: '#FF7EB6' },
  sim: { label: 'Organic & fluid', color: '#A8E85A' },
  d3: { label: '3D', color: '#C4A1FF' },
  geo: { label: '3D build', color: '#7FE3D2' },
  eff: { label: 'Effectors', color: '#35BFA8' },
  popsys: { label: 'Particles · System', color: '#FFAE42' },
  popemit: { label: 'Particles · Emitters', color: '#FFC15E' },
  popforce: { label: 'Particles · Forces', color: '#FF9A3C' },
  popshade: { label: 'Particles · Shading', color: '#FFD27A' },
  poprender: { label: 'Particles · Render', color: '#FF8A24' },
  mod: { label: 'Signals', color: '#FFE14D' },
  chop: { label: 'Signal tools (CHOPs)', color: '#E8B84A' },
  out: { label: 'Output', color: '#FFFFFF' },
};

// TouchDesigner's operator families. Every node belongs to one, by what it carries: TOPs pictures, CHOPs signals,
// SOPs 3D shapes, POPs particles, MATs materials, COMPs cameras, lights, renders and Blocks, DATs text, tables and
// code. A node wears its family's tag and colour, as in TouchDesigner, and the Add menu has a tab for each.
export const FAMILIES = {
  TOP: { name: 'Pictures', color: '#a37ff2' },
  CHOP: { name: 'Signals', color: '#62c974' },
  SOP: { name: '3D shapes', color: '#5d9df2' },
  POP: { name: 'Particles', color: '#3ccbc4' },
  MAT: { name: 'Materials', color: '#e6c556' },
  COMP: { name: 'Components', color: '#b7bcc4' },
  DAT: { name: 'Data', color: '#ec7db9' },
};
// The shelves inside each family, in menu order: [family, label]
export const SHELVES = {
  topsrc: ['TOP', 'Sources'],
  topgen: ['TOP', 'Generators'],
  topfilt: ['TOP', 'Filters'],
  topcomp: ['TOP', 'Composite & switch'],
  topglitch: ['TOP', 'Glitch & data'],
  toptrack: ['TOP', 'Tracking'],
  topsim: ['TOP', 'Simulation & organic'],
  top3d: ['TOP', '3D looks'],
  pointcloud: ['TOP', '3D · Point cloud'],
  voxelimg: ['TOP', '3D · Voxel imaging'],
  flowimg: ['TOP', 'Particle & optical flow'],
  topout: ['TOP', 'Output'],
  chopsrc: ['CHOP', 'Generators'],
  chopdev: ['CHOP', 'Devices & inputs'],
  choptool: ['CHOP', 'Filters & math'],
  sopshape: ['SOP', 'Shapes'],
  soptool: ['SOP', 'Shape tools'],
  sopclone: ['SOP', 'Cloners'],
  sopeff: ['SOP', 'Effectors'],
  sopphys: ['SOP', 'Physics'],
  sopaxiom: ['SOP', 'Axiom machine'],
  popsys: ['POP', 'System'],
  popemit: ['POP', 'Emitters'],
  popforce: ['POP', 'Forces'],
  popshade: ['POP', 'Shading'],
  poprender: ['POP', 'Render'],
  mat: ['MAT', 'Materials'],
  comp3d: ['COMP', 'Camera & light'],
  compblock: ['COMP', 'Blocks'],
  datdat: ['DAT', 'Data'],
};
const SHELF_BY_TYPE = {
  composite: 'topcomp',
  blend2: 'topcomp',
  crossfade: 'topcomp',
  maskmix: 'topcomp',
  matte: 'topcomp',
  switchpic: 'topcomp',
  layout: 'topcomp',
  splitscreen: 'topcomp',
  strip: 'topcomp',
  mouse: 'chopdev',
  hand: 'chopdev',
  tilt: 'chopdev',
  shake: 'chopdev',
  touchsig: 'chopdev',
  audioin: 'chopdev',
  audio: 'chopdev',
  midi: 'chopdev',
  knob: 'chopdev',
  g3mat: 'mat',
  g3cam: 'comp3d',
  g3light: 'comp3d',
  g3render: 'top3d', // TouchDesigner's Render is a TOP: it makes the picture
  block: 'compblock',
  blockin: 'compblock',
  g3copy: 'sopclone',
  g3clone: 'sopclone',
  g3cloth: 'sopphys',
  g3rope: 'sopphys',
  g3smoke: 'sopphys',
};
const SHELF_BY_CAT = {
  src: 'topsrc',
  gen: 'topgen',
  fx: 'topfilt',
  glitch: 'topglitch',
  detect: 'toptrack',
  sim: 'topsim',
  d3: 'top3d',
  eff: 'sopeff',
  out: 'topout',
  mod: 'chopsrc',
  chop: 'choptool',
  dat: 'datdat',
  popsys: 'popsys',
  popemit: 'popemit',
  popforce: 'popforce',
  popshade: 'popshade',
  poprender: 'poprender',
};
// Both kinds of 3D-scene node: the builds that make shapes and copies ('geo') and the effectors that
// reshape the copies a Cloner made ('eff'). Both hand on a 3D scene, so both wire into a 3D input.
export const GEO_CATS = new Set(['geo', 'eff']);
export const isGeoDef = def => GEO_CATS.has(def?.cat);

export const shelfOf = d =>
  (d && (d.shelf || SHELF_BY_TYPE[d.type] || (d.cat === 'geo' ? (d.inputs ? 'soptool' : 'sopshape') : SHELF_BY_CAT[d.cat]))) || 'topfilt';
export const famOf = d => SHELVES[shelfOf(d)][0];
export const famColor = d => FAMILIES[famOf(d)].color;
// picture nodes get TouchDesigner's Common page (resolution, pixel format, smoothing, Lock)
export const hasCommon = d => !!d && famOf(d) === 'TOP' && d.cat !== 'out' && !isSigDef(d);

// A port that quietly ignores what you plug into it is no better than one that refuses it: the wire
// lands, the cable is drawn, and nothing on screen changes. Two optional ports are gated by a setting
// that starts in its off position - a generator's "Combine with picture", and Footage's Fit, which
// leaves the picture behind nowhere to show. Plugging something in is the moment a person means it to
// show, so the setting moves with the wire and the toast says which one moved.
export function wakeOnWire(def, node, slot, particles = false) {
  if (!def || slot !== 0 || !node) return null;
  const p = node.params || {};
  if (def.genBlend && !((p.gmode | 0) > 0))
    return { k: 'gmode', v: 3, note: 'Combine with picture set to Screen, so what you plugged in shows. Change it on the node.' };
  // particles go in front of a clip, whatever its Fit (see uploadFit)
  if (particles && (def.type === 'media' || def.type === 'camera')) return { note: 'Your particles now fly in front of the picture.' };
  // Footage is the one that cannot be made to show everything: the picture behind fills the edges the
  // clip leaves empty, and with Fit on Fill frame there are never any. Show all at least gives it room,
  // and the line says plainly that it shows around the clip, not through it.
  if (def.type === 'media' && !((p.fit | 0) > 0))
    return {
      k: 'fit',
      v: 1,
      note: 'Fit set to Show all. Footage shows what you plugged in only around the edges, where the clip does not reach.',
    };
  return null;
}

// Both kinds of signal node: sources ('mod') and the tools that reshape a signal ('chop', like TouchDesigner's CHOPs).
export const SIG_CATS = new Set(['mod', 'chop']);
export const isSigDef = def => SIG_CATS.has(def?.cat);

export const HEADER = `#version 300 es
precision highp float; precision highp int;
in vec2 vUv; out vec4 fragColor;
uniform vec2 uRes; uniform float uTime; uniform float uAspect; uniform vec2 uHas;
uniform sampler2D uIn0; uniform sampler2D uIn1;
#define PI 3.14159265359
#define TAU 6.28318530718
float hash11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
float hash21(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
vec2 hash22(vec2 p){vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));p3+=dot(p3,p3.yzx+33.33);return fract((p3.xx+p3.yz)*p3.zy);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash21(i),hash21(i+vec2(1.,0.)),f.x),mix(hash21(i+vec2(0.,1.)),hash21(i+vec2(1.,1.)),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*vnoise(p);p=p*2.03+vec2(17.1,9.7);a*=.5;}return s;}
float luma(vec3 c){return dot(c,vec3(.299,.587,.114));}
mat2 rot(float a){float s=sin(a),c=cos(a);return mat2(c,-s,s,c);}
vec2 mirr(vec2 u){return 1.-abs(1.-mod(u,2.));}
vec3 hsv2rgb(vec3 c){vec4 K=vec4(1.,2./3.,1./3.,3.);vec3 p=abs(fract(c.xxx+K.xyz)*6.-K.www);return c.z*mix(K.xxx,clamp(p-K.xxx,0.,1.),c.y);}
vec3 rgb2hsv(vec3 c){vec4 K=vec4(0.,-1./3.,2./3.,-1.);vec4 p=mix(vec4(c.bg,K.wz),vec4(c.gb,K.xy),step(c.b,c.g));vec4 q=mix(vec4(p.xyw,c.r),vec4(c.r,p.yzx),step(p.x,c.r));float d=q.x-min(q.w,q.y);float e=1e-10;return vec3(abs(q.z+(q.w-q.y)/(6.*d+e)),d/(q.x+e),q.x);}
vec3 ramp3(float t,vec3 a,vec3 b,vec3 c){t=clamp(t,0.,1.);return t<.5?mix(a,b,smoothstep(0.,.5,t)):mix(b,c,smoothstep(.5,1.,t));}
vec3 samp(sampler2D t,vec2 uv,float m){
  if(m<.5){ if(uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.) return vec3(0.); return texture(t,uv).rgb; }
  if(m<1.5) return texture(t,uv).rgb;
  if(m<2.5) return texture(t,mirr(uv)).rgb;
  return texture(t,fract(uv)).rgb;
}
vec3 T0(vec2 uv){return texture(uIn0,uv).rgb;}
float bayer(vec2 p,int n){float v=0.;for(int k=0;k<4;k++){if(k>=n)break;vec2 q=mod(floor(p/exp2(float(k))),2.);float m=q.x<.5?(q.y<.5?0.:3.):(q.y<.5?2.:1.);v=v*4.+m;}return (v+.5)/exp2(float(2*n));}
// Light adds up in linear space, not in the gamma-encoded numbers a picture is stored in. Anywhere we
// gather light - a blur, a glow, a bloom, a blend - we decode first and re-encode after, or the result
// reads as grey haze instead of light. The real sRGB transfer, not a 2.2 power: the toe matters in the
// darks, which is exactly where a glow's falloff lives.
vec3 toLin(vec3 c){return mix(c*.0773993808,pow(max(c,0.)*.9478672986+.0521327014,vec3(2.4)),step(.04045,c));}
vec3 toSrgb(vec3 c){c=max(c,0.);return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}
// The same idea at gamma 2, which is a multiply and a square root instead of a pow. Inside a gather
// loop the exact transfer is charged once per tap - a 36-tap glow pays for a hundred pow() calls a
// pixel, which is real money on a phone - and nobody can see the difference between these and the
// real thing once thirty samples have been averaged. Use the exact pair anywhere the value is kept
// (a blend, the output stage); use these inside a loop.
vec3 toLin2(vec3 c){c=max(c,0.);return c*c;}
vec3 toSrgb2(vec3 c){return sqrt(max(c,0.));}
// Edge of a signed distance field, one pixel wide whatever the resolution: the cheap way to stop a
// shape from having stair-steps without rendering it several times over.
float aa(float d){float w=fwidth(d);return 1.-smoothstep(-w,w,d);}
// Triangular-PDF noise at one 8-bit step. Without it every smooth gradient in the app bands when it
// lands in the 8-bit framebuffer; with it the banding turns into grain far below what the eye picks up.
vec3 dither(vec3 c,vec2 p){float a=hash21(p),b=hash21(p+vec2(37.1,17.3));return c+(a-b)/255.;}
// Highlights that just clamp at 1.0 go flat and colourless: that is why a bright magenta ends up a
// white blob. A shoulder rolls them off instead.
// Filmic is the default and is deliberately conservative: a colour the screen can show comes out EXACTLY as
// it went in - white stays white, pure red stays pure red - and only what is brighter than white is touched.
// That keeps its hue and pales towards white the brighter it gets, where clipping would jump straight there.
// (It used to start bending at 70%, which turned every white in a video into light grey.) ACES and AgX are
// the real film curves for people who want the whole picture graded, and they do move everything.
vec3 tonemap(vec3 c,float mode){
  c=max(c,0.); if(mode<.5) return c;
  if(mode<1.5){
    float m=max(c.r,max(c.g,c.b));
    if(m<=1.) return c;
    return mix(c/m,vec3(1.),.6*(1.-exp(-(m-1.)*.7)));
  }
  float l=luma(c); vec3 s=mix(c,vec3(l),clamp((l-.6)*.6,0.,.5));
  if(mode<2.5) return (s*(2.51*s+.03))/(s*(2.43*s+.59)+.14);
  return pow(clamp((s*(s*.28+.58))/(s*(s*.3+1.25)+.14),0.,1.),vec3(1.06));
}
// One blend function for the whole app, in the order the menu lists them. Base is what is already
// there, layer is what is going on top. Everything is done on linear light, so Screen and the dodges
// behave like light and not like arithmetic on display numbers.
float bSoft(float b,float s){return s<=.5?b-(1.-2.*s)*b*(1.-b):b+(2.*s-1.)*((b<=.25?((16.*b-12.)*b+4.)*b:sqrt(b))-b);}
float bOne(float m,float b,float s){
  if(m<1.5) return s;                                     // 1 dissolve (handled per-pixel by caller)
  if(m<2.5) return min(b,s);                              // 2 darken
  if(m<3.5) return b*s;                                   // 3 multiply
  if(m<4.5) return s<=0.?0.:1.-min(1.,(1.-b)/s);          // 4 colour burn
  if(m<5.5) return max(0.,b+s-1.);                        // 5 linear burn
  if(m<6.5) return max(b,s);                              // 6 lighten
  if(m<7.5) return b+s-b*s;                               // 7 screen
  if(m<8.5) return s>=1.?1.:min(1.,b/(1.-s));             // 8 colour dodge
  if(m<9.5) return b+s;                                   // 9 linear dodge (add)
  if(m<10.5) return b<=.5?2.*b*s:1.-2.*(1.-b)*(1.-s);     // 10 overlay
  if(m<11.5) return bSoft(b,s);                           // 11 soft light
  if(m<12.5) return s<=.5?2.*b*s:1.-2.*(1.-b)*(1.-s);     // 12 hard light
  if(m<13.5) return s<=.5?(s<=0.?0.:1.-min(1.,(1.-b)/(2.*s))):(s>=1.?1.:min(1.,b/(2.*(1.-s))));
  if(m<14.5) return clamp(b+2.*s-1.,0.,1.);               // 14 linear light
  if(m<15.5) return s<=.5?min(b,2.*s):max(b,2.*s-1.);     // 15 pin light
  if(m<16.5) return step(1.,b+2.*s-1.);                   // 16 hard mix
  if(m<17.5) return abs(b-s);                             // 17 difference
  if(m<18.5) return b+s-2.*b*s;                           // 18 exclusion
  if(m<19.5) return b-s;                                  // 19 subtract
  return s<=0.?1.:b/s;                                    // 20 divide
}
vec3 blend(float m,vec3 base,vec3 lay){
  if(m<.5) return lay;                                    // 0 normal
  if(m<20.5){
    return vec3(bOne(m,base.r,lay.r),bOne(m,base.g,lay.g),bOne(m,base.b,lay.b));
  }
  // the four that work on the colour as a whole rather than channel by channel
  vec3 hb=rgb2hsv(base),hl=rgb2hsv(lay);
  if(m<21.5) return hsv2rgb(vec3(hl.x,hb.y,hb.z));        // 21 hue
  if(m<22.5) return hsv2rgb(vec3(hb.x,hl.y,hb.z));        // 22 saturation
  if(m<23.5) return hsv2rgb(vec3(hl.x,hl.y,hb.z));        // 23 colour
  return base+(luma(lay)-luma(base));                     // 24 luminosity
}
// The same, but decoding to linear first and encoding back after - what the compositing call sites use.
vec3 blendLin(float m,vec3 base,vec3 lay){
  if(m<.5) return lay;
  if(m>20.5) return blend(m,base,lay);                    // hue/sat/colour/luminosity stay perceptual
  return toSrgb(clamp(blend(m,toLin(base),toLin(lay)),-4.,64.));
}
// Dissolve needs the pixel position, so it is its own call: a random share of pixels take the layer whole.
vec3 blendAt(float m,vec3 base,vec3 lay,float amt,vec2 px){
  if(m>.5&&m<1.5) return hash21(px)<amt?lay:base;
  return mix(base,blendLin(m,base,lay),amt);
}
`;
// The one blend menu, shared by every node that puts one picture over another. The order matches
// bOne()/blend() above - add to the end only, or saved projects will change mode.
export const BLEND_MODES = [
  'Normal',
  'Dissolve',
  'Darken',
  'Multiply',
  'Color burn',
  'Linear burn',
  'Lighten',
  'Screen',
  'Color dodge',
  'Add',
  'Overlay',
  'Soft light',
  'Hard light',
  'Vivid light',
  'Linear light',
  'Pin light',
  'Hard mix',
  'Difference',
  'Exclusion',
  'Subtract',
  'Divide',
  'Hue',
  'Saturation',
  'Color',
  'Luminosity',
];
export const TONE_MODES = ['None', 'Filmic', 'ACES', 'AgX (longest roll-off)'];
export const WRAPS = ['Black', 'Clamp', 'Mirror', 'Repeat'];

export function paramDecls(def) {
  let s = '';
  for (const p of def.params || []) {
    if (p.t === 'color') s += `uniform vec3 p_${p.k};\n`;
    else if (p.t !== 'group' && p.t !== 'text' && p.t !== 'code') s += `uniform float p_${p.k};\n`;
  }
  return s;
}
export function composeFrag(def, name = 'main') {
  const body = def.frags ? def.frags[name] : def.frag;
  return HEADER + paramDecls(def) + body;
}
