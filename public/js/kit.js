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
  src: { label: 'Sources', color: '#3fe0c0' },
  gen: { label: 'Generators', color: '#52d6ff' },
  fx: { label: 'Effects', color: '#7f9cff' },
  glitch: { label: 'Glitch & data', color: '#ff8f5a' },
  detect: { label: 'Tracking overlays', color: '#ff5fa3' },
  sim: { label: 'Organic & fluid', color: '#6be08a' },
  d3: { label: '3D', color: '#c28bff' },
  popsys: { label: 'Particles · System', color: '#ff9b3d' },
  popemit: { label: 'Particles · Emitters', color: '#ffb347' },
  popforce: { label: 'Particles · Forces', color: '#ff8a2a' },
  popshade: { label: 'Particles · Shading', color: '#ffc56b' },
  poprender: { label: 'Particles · Render', color: '#ff7a1f' },
  mod: { label: 'Signals', color: '#ffd24a' },
  chop: { label: 'Signal tools (CHOPs)', color: '#ffad42' },
  out: { label: 'Output', color: '#f4f6ff' },
};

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
`;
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
