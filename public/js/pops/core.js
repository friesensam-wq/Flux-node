// Particles (POPs): a chainable GPU particle system, laid out like TouchDesigner's POP family.
//
// How it works
// - A particle stream is four float textures, 256 particles per row:
//     P = position xyz, age        V = velocity xyz, lifetime
//     C = colour rgba               A = group bits + per-life seed, custom data 1, custom data 2, size
//   A particle is alive while lifetime > 0 and age < lifetime.
// - Every node in the chain is one GPU pass that reads a stream and writes a new one (all four textures at once).
//   The stream rides along the wire on the node's picture, which also shows a preview of the particles, so a
//   particle node can be watched, and even plugged into picture effects, like any other node.
// - The simulation loops: each frame an emitter starts from where the END of its chain left the particles last
//   frame (the latest stream published for it), moves them on by their velocity, ages them, removes the dead
//   and gives birth to new ones. Forces and shading downstream then change that stream for this frame.
// - Multi spawn joins streams into one; each emitter still gets its own rows back, so merged systems keep looping.
import { hexRGB, paramDecls, R, S, C, G, W } from '../kit.js';
import { stepTurn } from '../packs/wire-and-sparkle.js';

export const PW = 256; // particles per texture row
export const CAP_LABELS = ['4 thousand', '16 thousand', '65 thousand', '262 thousand'];
export const capRows = i => [16, 64, 256, 1024][i | 0] || 64;
const MAX_ROWS = 1024;

// ------------------------------------------------------------------------------------------------ GLSL library
export const POP_LIB = `
#define TAU 6.28318530718
#define PI 3.14159265359
float h11(float p){ p=fract(p*.1031); p*=p+33.33; p*=p+p; return fract(p); }
float h21(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
vec3 h33(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
vec3 h13(float s){ return h33(vec3(s,s*1.37+.21,s*2.11+.73)); }
// a random direction, evenly over the sphere
vec3 unitRand(float s){ vec3 r=h13(s); float z=r.x*2.-1., a=r.y*TAU, q=sqrt(max(0.,1.-z*z)); return vec3(q*cos(a),z,q*sin(a)); }
vec3 ballRand(float s){ return unitRand(s)*pow(h11(s*7.31+.17),1./3.); }
float luma(vec3 c){ return dot(c,vec3(.299,.587,.114)); }
vec3 hsv2rgb(vec3 c){ vec3 p=abs(fract(c.xxx+vec3(1.,2./3.,1./3.))*6.-3.); return c.z*mix(vec3(1.),clamp(p-1.,0.,1.),c.y); }
mat3 rotY(float a){ float c=cos(a),s=sin(a); return mat3(c,0.,-s, 0.,1.,0., s,0.,c); }
mat3 rotX(float a){ float c=cos(a),s=sin(a); return mat3(1.,0.,0., 0.,c,s, 0.,-s,c); }
mat3 rotZ(float a){ float c=cos(a),s=sin(a); return mat3(c,s,0., -s,c,0., 0.,0.,1.); }
// smooth 3D value noise, fbm and divergence-free curl noise
float vn3(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  float n000=h21(i.xy+i.z*57.),n100=h21(i.xy+vec2(1.,0.)+i.z*57.),n010=h21(i.xy+vec2(0.,1.)+i.z*57.),n110=h21(i.xy+vec2(1.,1.)+i.z*57.);
  float n001=h21(i.xy+(i.z+1.)*57.),n101=h21(i.xy+vec2(1.,0.)+(i.z+1.)*57.),n011=h21(i.xy+vec2(0.,1.)+(i.z+1.)*57.),n111=h21(i.xy+vec2(1.,1.)+(i.z+1.)*57.);
  return mix(mix(mix(n000,n100,f.x),mix(n010,n110,f.x),f.y),mix(mix(n001,n101,f.x),mix(n011,n111,f.x),f.y),f.z)*2.-1.; }
float fbm3(vec3 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*vn3(p); p=p*2.03+17.1; a*=.5; } return s; }
vec3 nvec(vec3 p){ return vec3(fbm3(p),fbm3(p+vec3(31.4,-12.7,8.3)),fbm3(p+vec3(-7.9,22.1,-41.3))); }
vec3 curl3(vec3 p){ const float e=.08;
  vec3 dx=vec3(e,0.,0.),dy=vec3(0.,e,0.),dz=vec3(0.,0.,e);
  vec3 px0=nvec(p-dx),px1=nvec(p+dx),py0=nvec(p-dy),py1=nvec(p+dy),pz0=nvec(p-dz),pz1=nvec(p+dz);
  return vec3((py1.z-py0.z)-(pz1.y-pz0.y),(pz1.x-pz0.x)-(px1.z-px0.z),(px1.y-px0.y)-(py1.x-py0.x))/(2.*e); }

// Curves, shared by the Curve emitter and Follow curve. s runs 0..1 along the curve.
uniform vec4 uPath[64]; uniform float uPathN;
vec3 curveAt(int t, float s){
  float a=s*TAU;
  if(t==0) return vec3(cos(a),sin(a),0.)*.8;                                   // circle
  if(t==1) return vec3(cos(a*4.)*.5,s*2.-1.,sin(a*4.)*.5);                       // helix
  if(t==2) return vec3(sin(a),sin(a*2.)*.5,0.)*.9;                              // figure eight
  if(t==3) return vec3(sin(a)+2.*sin(2.*a),cos(a)-2.*cos(2.*a),-sin(3.*a))*.28;  // trefoil knot
  if(t==4) return vec3(sin(a*3.+.5),sin(a*2.),sin(a*5.))*.8;                    // lissajous
  if(t==5) return vec3(s*2.-1.,sin(a*2.)*.25,0.)*vec3(1.4,1.,1.);              // wave line
  if(t==6){ float r=mix(.35,.85,step(.5,fract(s*10.))); float k=fract(s*10.); r=mix(.85,.35,abs(k-.5)*2.); return vec3(cos(a),sin(a),0.)*r; } // star
  if(t==7){ float r=s*.9; return vec3(cos(a*3.)*r,sin(a*3.)*r,0.); }            // spiral
  if(t==8){ float x=16.*pow(sin(a),3.), y=13.*cos(a)-5.*cos(2.*a)-2.*cos(3.*a)-cos(4.*a); return vec3(x,y+2.,0.)/20.; } // heart
  // the path drawn with a finger
  float n=max(uPathN,2.), f=s*(n-1.); int i=int(floor(f)); float k=fract(f);
  vec3 p0=uPath[clamp(i,0,63)].xyz, p1=uPath[clamp(i+1,0,63)].xyz; return mix(p0,p1,k);
}
vec3 curveTan(int t, float s){ return normalize(curveAt(t,s+.002)-curveAt(t,s-.002)+1e-6); }

// Shapes, shared by the Mesh emitter and Mesh attractor: a point on the surface for 3 random numbers, and its normal.
uniform sampler2D uScanP; uniform float uScanN, uScanW;
vec3 meshAt(int m, vec3 r, out vec3 n){
  if(m==0){ vec3 u=unitRand(r.x*91.7+r.y); n=u; return u*.8; }                                         // ball
  if(m==1){ float f=floor(r.z*6.); vec2 q=r.xy*2.-1.; vec3 p; int fi=int(f);                           // cube
    p = fi==0?vec3(1.,q):fi==1?vec3(-1.,q):fi==2?vec3(q.x,1.,q.y):fi==3?vec3(q.x,-1.,q.y):fi==4?vec3(q,1.):vec3(q,-1.);
    n = fi==0?vec3(1,0,0):fi==1?vec3(-1,0,0):fi==2?vec3(0,1,0):fi==3?vec3(0,-1,0):fi==4?vec3(0,0,1):vec3(0,0,-1); return p*.6; }
  if(m==2){ float th=r.x*TAU, ph=r.y*TAU; float R=.62, rr=.26; vec3 c=vec3(cos(th),0.,sin(th));         // donut
    n=normalize(c*cos(ph)+vec3(0.,sin(ph),0.)); return c*R+n*rr; }
  if(m==3){ float t=r.x*TAU, ph=r.y*TAU;                                                                  // torus knot
    vec3 c=vec3((2.+cos(3.*t))*cos(2.*t),sin(3.*t),(2.+cos(3.*t))*sin(2.*t))*.25;
    vec3 c2=vec3((2.+cos(3.*(t+.01)))*cos(2.*(t+.01)),sin(3.*(t+.01)),(2.+cos(3.*(t+.01)))*sin(2.*(t+.01)))*.25;
    vec3 T=normalize(c2-c), N=normalize(cross(T,vec3(0.,1.,0.))+1e-5), B=cross(T,N); n=N*cos(ph)+B*sin(ph); return c+n*.11; }
  if(m==4){ float th=r.x*TAU, h=1.-sqrt(r.y); vec3 c=vec3(cos(th),0.,sin(th));                            // cone
    n=normalize(c+vec3(0.,.7,0.)); return c*(1.-h)*.7+vec3(0.,h*1.4-.7,0.); }
  if(m==5){ float th=r.x*TAU; vec3 c=vec3(cos(th),0.,sin(th)); n=c; return c*.55+vec3(0.,r.y*1.4-.7,0.); } // cylinder
  if(m==6){ float a=r.x*TAU; float x=16.*pow(sin(a),3.), y=13.*cos(a)-5.*cos(2.*a)-2.*cos(3.*a)-cos(4.*a); // heart
    float k=sqrt(r.y); vec3 o=vec3(x,y+2.,0.)/20.*k; float z=(r.z*2.-1.)*.22*(1.-k*k*.6);
    n=normalize(vec3(o.xy*.3,z)+1e-5); return o+vec3(0.,0.,z); }
  if(m==7){ float f=floor(r.z*8.); vec3 s=vec3(mod(f,2.)<1.?1.:-1.,mod(floor(f/2.),2.)<1.?1.:-1.,f<4.?1.:-1.); // diamond
    vec2 b=r.xy; if(b.x+b.y>1.) b=1.-b; vec3 p=vec3(s.x,0.,0.)*b.x+vec3(0.,s.y,0.)*b.y+vec3(0.,0.,s.z)*(1.-b.x-b.y);
    n=normalize(s); return p*.85; }
  if(m==8){ vec2 q=r.xy*2.-1.; float y=.15*sin(q.x*4.)*cos(q.y*3.);                                       // wavy sheet
    n=normalize(vec3(-.6*cos(q.x*4.)*cos(q.y*3.),1.,.45*sin(q.x*4.)*sin(q.y*3.))); return vec3(q.x,y,q.y)*.9; }
  // the loaded 3D scan (or the demo scan)
  float i=floor(r.x*uScanN); vec4 s=texelFetch(uScanP,ivec2(int(mod(i,uScanW)),int(floor(i/uScanW))),0);
  n=normalize(s.xyz+1e-5); return s.xyz*.8;
}
`;

// Shared camera for drawing particles: the same maths as the other 3D nodes (Wire cube, 3D points...).
const CAM_GLSL = `
uniform vec3 uRot; uniform float uZoom, uCam;
vec3 rotv(vec3 p){ float cx=cos(uRot.x),sx=sin(uRot.x),cy=cos(uRot.y),sy=sin(uRot.y),cz=cos(uRot.z),sz=sin(uRot.z);
  p=vec3(p.x,p.y*cx-p.z*sx,p.y*sx+p.z*cx); p=vec3(p.x*cy+p.z*sy,p.y,-p.x*sy+p.z*cy); return vec3(p.x*cz-p.y*sz,p.x*sz+p.y*cz,p.z); }
// clip position; w carries the perspective scale
vec4 project(vec3 p, out float k){ vec3 v=rotv(p)*uZoom; float d=uCam-v.z; k=uCam/max(d,.05);
  return vec4(v.x/uAspect*k, v.y*k, clamp(-v.z/(uCam*3.),-1.,1.), d<.05?-1.:1.); }
`;

// ------------------------------------------------------------------------------------------------ GL helpers
export const popsOK = eng => !!eng.floatOK;
function tex32(gl, w, h) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
// one stream's worth of textures, with a framebuffer that writes all four in one pass
export function makeSet(eng, rows, w = PW) {
  const gl = eng.gl,
    tex = [0, 1, 2, 3].map(() => tex32(gl, w, rows)),
    fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  tex.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2, gl.COLOR_ATTACHMENT3]);
  for (let i = 0; i < 4; i++) gl.clearBufferfv(gl.COLOR, i, [0, 0, 0, 0]);
  return { tex, fbo, rows, w, dead: false };
}
export function freeSet(eng, s) {
  if (!s) return;
  const gl = eng.gl;
  s.dead = true;
  s.tex.forEach(t => gl.deleteTexture(t));
  gl.deleteFramebuffer(s.fbo);
}
// the node's pair of sets; returns the one to write this frame (the other still holds last frame)
export function nextSet(c, rows, key = 'sets') {
  const st = c.state;
  let pair = st[key];
  if (!pair || pair[0].rows !== rows) {
    if (pair) pair.forEach(s => freeSet(c.eng, s));
    pair = st[key] = [makeSet(c.eng, rows), makeSet(c.eng, rows)];
    st[key + 'Flip'] = 0;
  }
  st[key + 'Flip'] ^= 1;
  return { write: pair[st[key + 'Flip']], prev: pair[st[key + 'Flip'] ^ 1] };
}
// one GPU pass over every particle of a set (or a band of rows of it)
export function particlePass(c, key, frag, set, u, s, { row0 = 0, rows = set.rows, arrays = null } = {}) {
  const eng = c.eng,
    gl = eng.gl,
    p = eng.program(key, frag);
  if (!p) {
    c.fail?.();
    return false;
  }
  gl.useProgram(p.prog);
  gl.bindFramebuffer(gl.FRAMEBUFFER, set.fbo);
  gl.viewport(0, row0, set.w, rows);
  gl.disable(gl.BLEND);
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.SCISSOR_TEST);
  eng.setUniforms(p, u, s);
  eng.clearRest(p, s);
  setArrays(eng, p, arrays);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  return true;
}
// vec4 array uniforms (the finger-drawn path), which the engine's setUniforms doesn't handle
export function setArrays(eng, p, arrays) {
  if (!arrays) return;
  for (const k in arrays) {
    const l = eng.gl.getUniformLocation(p.prog, k + '[0]');
    if (l) eng.gl.uniform4fv(l, arrays[k]);
  }
}
// the same values the picture nodes get: p_<key> for every setting
export function uniformsOf(def, P) {
  const u = {};
  for (const p of def.params || []) {
    if (p.t === 'group' || p.t === 'text' || p.t === 'code') continue;
    const v = P[p.k];
    u['p_' + p.k] = p.t === 'color' ? hexRGB(v) : p.t === 'bool' ? (v ? 1 : 0) : +v;
  }
  return u;
}
// time step for this node: real time between its frames, kept sensible
export function stepDt(c) {
  const st = c.state,
    d = st.lastT === undefined ? 1 / 60 : c.t - st.lastT;
  st.lastT = c.t;
  return Math.max(0, Math.min(1 / 15, d));
}
// a 1-pixel-high path or other small float data as a texture
export function floatTex(eng, old, w, h, data) {
  const gl = eng.gl,
    t = old || gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

// ------------------------------------------------------------------------------------------------ streams
// stream: { rows, n, P, V, C, A, parts: [{ owner, row0, rows }], meta }
export const streamFrom = (set, parts, meta = {}) => ({
  rows: set.rows,
  n: set.rows * PW,
  P: set.tex[0],
  V: set.tex[1],
  C: set.tex[2],
  A: set.tex[3],
  set,
  parts,
  meta,
});
// hand this frame's result back to every emitter in it, for their next frame
export function publish(s) {
  for (const part of s.parts) {
    const o = part.owner;
    o.latest = { P: s.P, V: s.V, C: s.C, A: s.A, set: s.set, row0: part.row0, rows: part.rows, tick: o.tick };
  }
}
export const timeScale = s => {
  const n = s.parts[0]?.owner.sysNow;
  return n ? (n.frozen ? 0 : n.ts) : 1;
};
export const samplersOf = s => ({ sP: s.P, sV: s.V, sC: s.C, sA: s.A });

// ------------------------------------------------------------------------------------------------ common settings
// Forces and shading can work on everyone, on a group, and more or less per particle.
export const AFFECT_PARAMS = () => [
  G('Which particles'),
  S('affect', 'Works on', ['All particles', 'Group A', 'Group B', 'Not in group A', 'Not in group B'], 0),
  S('by', 'Strength per particle', ['Same for all', 'Custom data 1', 'Custom data 2', 'More when young', 'More when old', 'Random'], 0),
];
const AFFECT_GLSL = `
  { float g=floor(q.a.x+.0001); bool ga=mod(g,2.)>.5, gb=mod(floor(g/2.),2.)>.5; int af=int(p_affect+.5);
    if((af==1&&!ga)||(af==2&&!gb)||(af==3&&ga)||(af==4&&gb)) q.k=0.;
    int by=int(p_by+.5); float lf=q.age/max(q.life,1e-4);
    q.k*= by==1?q.a.y : by==2?q.a.z : by==3?1.-lf : by==4?lf : by==5?q.seed : 1.; }`;

// The fragment shader for one node pass. body defines: void op(inout Pt q) (or, for emitters, void spawn(inout Pt q, out vec3 n)).
const PT = `struct Pt { vec3 p; vec3 v; vec4 c; vec4 a; float age; float life; float id; float seed; float k; };`;
function head(def, extra = '') {
  return `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
in vec2 vUv;
uniform sampler2D sP, sV, sC, sA, uIn1, uIn2;
uniform float uTime, uDt, uAspect, uRow0, uCount;
layout(location=0) out vec4 oP; layout(location=1) out vec4 oV; layout(location=2) out vec4 oC; layout(location=3) out vec4 oA;
${POP_LIB}
${PT}
${paramDecls(def)}
${extra}
`;
}
export function opFrag(def, body, extra) {
  const affect = def.params.some(p => p.k === 'affect') ? AFFECT_GLSL : '';
  return `${head(def, extra)}
${body}
void main(){
  ivec2 ij=ivec2(gl_FragCoord.xy);
  vec4 P=texelFetch(sP,ij,0), V=texelFetch(sV,ij,0), C=texelFetch(sC,ij,0), A=texelFetch(sA,ij,0);
  Pt q; q.p=P.xyz; q.age=P.w; q.v=V.xyz; q.life=V.w; q.c=C; q.a=A; q.id=float(ij.y*256+ij.x); q.seed=fract(A.x); q.k=1.;
  if(q.life>0. && q.age<q.life){ ${affect} if(q.k>0.) op(q); }
  oP=vec4(q.p,q.age); oV=vec4(q.v,q.life); oC=q.c; oA=q.a;
}`;
}

// node -> { demo } : which input ports fell back to the stand-in fountain this frame, as a bit per
// port. The editor reads it to label the node. A WeakMap, like shaderStatus, because nodes inside a
// Block can share ids with nodes outside it.
export const popStatus = new WeakMap();
// Bumped only when a node's answer changes, which is rare, so the frame loop can watch one number
// instead of asking every node every frame.
export let popStatusVer = 0;
export const bumpPopStatus = () => void popStatusVer++;

// ------------------------------------------------------------------------------------------------ input stream
// The particles coming into a node. With nothing plugged in (or a picture), a small built-in fountain stands in,
// so every particle node shows what it does the moment it is added.
export function inStream(c, slot = 0) {
  const r = c.ins[slot];
  if (r?.pop && !r.pop.set.dead) return r.pop;
  // Nothing real on this port, so the stand-in fountain runs instead. Remember that, because the
  // fountain is the same one in every node and on every port: a chain of nodes all fed something
  // that is not particles draws the same spray over and over, and without this there is nothing
  // on screen to say why. popDef hands it to the editor, which puts a label on the node.
  c.state.onDemo = (c.state.onDemo || 0) | (1 << slot);
  return demoStream(c, slot);
}
function demoStream(c, slot) {
  const st = c.state;
  st.demo = st.demo || {};
  const key = 'd' + slot;
  st.demo[key] = st.demo[key] || {};
  const dc = { ...c, state: st.demo[key], ins: [] };
  return runEmitter(dc, DEMO_EMIT, {
    cap: 0,
    mode: 0,
    rate: 900,
    life: 3.5,
    lifevar: 0.4,
    speed: 0.9,
    spread: 0.35,
    dx: 0,
    dy: 1,
    dz: 0,
    outward: 0,
    color: '#ffd9a8',
    size: 1,
  });
}

// ------------------------------------------------------------------------------------------------ emitters
export const EMIT_PARAMS = ({
  rate = 3000,
  life = 4,
  speed = 0.4,
  spread = 0.3,
  dy = 1,
  outward = 0.4,
  color = '#ffffff',
  cap = 1,
} = {}) => [
  G('Emission'),
  S('cap', 'Most particles at once', CAP_LABELS, cap),
  S('mode', 'Emit', ['Steady stream', 'Bursts', 'All at once, one time'], 0),
  W(R('rate', 'Particles per second', 0, 60000, rate, 10), { mode: [0] }),
  W(R('every', 'Burst every', 0.1, 10, 1.5, 0.1, 's'), { mode: [1] }),
  W(R('burst', 'Particles per burst', 1, 60000, 3000, 10), { mode: [1] }),
  R('life', 'Lifetime', 0.1, 30, life, 0.1, 's'),
  R('lifevar', 'Lifetime variety', 0, 1, 0.3),
  G('Starting motion'),
  R('speed', 'Speed', 0, 5, speed),
  R('spread', 'Random direction', 0, 1, spread),
  R('dx', 'Direction X', -1, 1, 0),
  R('dy', 'Direction Y', -1, 1, dy),
  R('dz', 'Direction Z', -1, 1, 0),
  R('outward', 'Push out from the shape', -2, 2, outward),
  R('inherit', 'Keep the motion of what they come from', 0, 2, 0),
  G('Look'),
  C('color', 'Colour', color),
  R('size', 'Size', 0.1, 5, 1),
];
// the birth part shared by every emitter: spawn() places the particle and gives a surface normal. An emitter
// can also define keep(), run on every living particle every frame (the picture emitter keeps its particles on
// their own spot of a moving picture with it). With uGrid on, every particle has a fixed place of its own:
// the moment one dies it is born again there, instead of births following a rate
function emitFrag(def, body, extra, keep) {
  return `${head(def, extra + '\nuniform float uCursor, uBirths, uCap, uSeed, uRowsIn, uGrid, uGridW, uGridH, uFirst;\nuniform sampler2D sCo, sAo;')}
${keep ? '#define HAS_KEEP' : ''}
${body}
void main(){
  ivec2 ij=ivec2(gl_FragCoord.xy), sj=ivec2(ij.x, ij.y+int(uRow0));
  vec4 P=texelFetch(sP,sj,0), V=texelFetch(sV,sj,0), A=texelFetch(sA,sj,0);
  // motion, groups and custom data carry on from the end of the chain; colour and size restart from birth values
  // every frame, so shading nodes further down never pile up on themselves
  vec4 C=texelFetch(sCo,ij,0); A.w=texelFetch(sAo,ij,0).w;
  Pt q; q.p=P.xyz; q.age=P.w; q.v=V.xyz; q.life=V.w; q.c=C; q.a=A; q.id=float(ij.y*256+ij.x); q.seed=fract(A.x); q.k=1.;
  if(float(ij.y)>=uRowsIn){ q.life=0.; q.age=0.; }
  // last frame's particles move on and age; the dead are cleared
  if(q.life>0. && q.age<q.life){ q.p+=q.v*uDt; q.age+=uDt; }
  bool dead=!(q.life>0. && q.age<q.life);
  if(dead){ q.life=0.; q.c.a=0.; }
#ifdef HAS_KEEP
  else keep(q);
#endif
  // births: the next uBirths slots after the cursor (the oldest) are reborn; on a grid, whichever have died
  float slot=mod(q.id-uCursor+uCap*4.,uCap);
  if(uGrid>.5 ? dead : slot<uBirths){
    float sd=h11(q.id*.7319+uSeed);
    q.seed=sd; q.age=0.; q.k=1.;
    q.life=max(.05,p_life*(1.+(h11(sd*13.1+.3)*2.-1.)*p_lifevar));
    q.c=vec4(p_color,1.); q.a=vec4(sd*.999,0.,0.,p_size); q.p=vec3(0.); q.v=vec3(0.);
    vec3 n=vec3(0.,1.,0.); vec3 inh=vec3(0.);
    spawn(q,n,inh);
    vec3 dir=vec3(p_dx,p_dy,p_dz); dir=length(dir)>1e-4?normalize(dir):vec3(0.,1.,0.);
    dir=normalize(mix(dir,unitRand(sd*5.77+1.3),p_spread)+1e-5);
    q.v=dir*p_speed*(.75+.5*h11(sd*3.3+.9))+n*p_outward+inh*p_inherit+q.v;
    // spread births over the frame so steady streams don't come out in bands
    float f=h11(sd*9.1+.5)*uDt; q.p+=q.v*f; q.age=f;
    // a grid all born on the first frame starts at all ages, so they don't all fade and return together
    if(uGrid>.5 && uFirst>.5) q.age=h11(sd*4.7+.2)*q.life*.95;
#ifdef HAS_KEEP
    if(q.life>0.) keep(q);
#endif
  }
  oP=vec4(q.p,q.age); oV=vec4(q.v,q.life); oC=q.c; oA=q.a;
}`;
}
// Run one emitter. E = { key, def, body, extra, uniforms(c,P), samplers(c,P) }
export function runEmitter(c, E, P) {
  const st = c.state,
    eng = c.eng;
  const owner = (st.owner = st.owner || { tick: 0, latest: null, cursor: 0, acc: 0, burstT: 0, filled: false, sys: null, sysTick: -1 });
  const rows = capRows(P.cap),
    cap = rows * PW;
  const { write, prev } = nextSet(c, rows);
  let dt = stepDt(c);
  // the Particle system node's settings from last frame (time scale, freeze)
  const sys = owner.sysTick === owner.tick ? owner.sys : null;
  owner.sysNow = sys;
  if (sys) dt = sys.frozen ? 0 : dt * sys.ts;
  // births this frame
  let births = 0;
  if (c.t < (owner.lastT ?? 0)) {
    owner.filled = false;
    owner.burstT = 0;
  }
  owner.lastT = c.t;
  const mode = P.mode | 0,
    grid = E.grid ? E.grid(c, P) : false,
    first = !owner.gridOn;
  owner.gridOn = grid;
  if (grid) {
    // nothing to count: every particle has its own place and is born again there when it dies
  } else if (mode === 0) {
    owner.acc += P.rate * dt;
    births = Math.floor(owner.acc);
    owner.acc -= births;
  } else if (mode === 1) {
    owner.burstT += dt;
    if (owner.burstT >= P.every || !owner.filled) {
      owner.burstT = 0;
      births = P.burst;
      owner.filled = true;
    }
  } else if (!owner.filled) {
    births = cap;
    owner.filled = true;
  }
  births = Math.min(births, cap);
  // where last frame's particles are: the end of the chain if it ran last frame, else this emitter's own result
  const L = owner.latest;
  const fresh = L && L.tick === owner.tick && !L.set.dead && L.rows === rows;
  const src = fresh ? L : { P: prev.tex[0], V: prev.tex[1], C: prev.tex[2], A: prev.tex[3], row0: 0 };
  const fk = E.key;
  const frag = (EMIT_FRAGS[fk] = EMIT_FRAGS[fk] || emitFrag(E.def, E.body, E.extra || '', !!E.keep));
  // the grid: as many columns and rows as fit the particles, in the picture's proportions
  const gw = Math.max(1, Math.round(Math.sqrt(cap * c.aspect))),
    gh = Math.max(1, Math.floor(cap / gw));
  const u = {
    ...uniformsOf(E.def, P),
    ...(E.uniforms ? E.uniforms(c, P) : {}),
    uTime: c.t,
    uDt: dt,
    uAspect: c.aspect,
    uRow0: src.row0,
    uRowsIn: rows,
    uCursor: owner.cursor,
    uBirths: births,
    uCap: cap,
    uSeed: (c.t * 13.37) % 1000,
    uGrid: grid ? 1 : 0,
    uGridW: gw,
    uGridH: gh,
    uFirst: grid && (first || !fresh) ? 1 : 0,
  };
  particlePass(
    c,
    'pop:emit:' + fk,
    frag,
    write,
    u,
    { sP: src.P, sV: src.V, sC: src.C, sA: src.A, sCo: prev.tex[2], sAo: prev.tex[3], ...(E.samplers ? E.samplers(c, P) : {}) },
    { arrays: E.arrays ? E.arrays(c, P) : null },
  );
  owner.cursor = (owner.cursor + births) % cap;
  owner.tick++;
  const s = streamFrom(write, [{ owner, row0: 0, rows }], E.meta ? E.meta(c, P) : {});
  publish(s);
  return s;
}
const EMIT_FRAGS = {};

// the built-in fountain used when a node has no particles plugged in
const DEMO_EMIT = {
  key: 'demo',
  def: {
    type: 'popdemo',
    params: [...EMIT_PARAMS()],
  },
  body: `void spawn(inout Pt q, inout vec3 n, inout vec3 inh){ q.p=vec3(0.,-.75,0.)+unitRand(q.seed*3.1)*.04; n=vec3(0.,1.,0.);
    q.c.rgb=hsv2rgb(vec3(.06+q.seed*.12,.55,1.)); }`,
};

// ------------------------------------------------------------------------------------------------ operators
const OP_FRAGS = {};
// Run one operator node over the incoming stream. O = { key, def, body, extra, uniforms(c,P,s), samplers(c,P,s) }
export function runOp(c, O, s, P = c.P) {
  const dt = stepDt(c) * timeScale(s);
  const { write } = nextSet(c, s.rows);
  const frag = O.frag || (OP_FRAGS[O.key] = OP_FRAGS[O.key] || opFrag(O.def, O.body, O.extra || ''));
  const u = {
    ...uniformsOf(O.def, P),
    ...(O.uniforms ? O.uniforms(c, P, s, dt) : {}),
    uTime: c.t,
    uDt: dt,
    uAspect: c.aspect,
    uCount: s.n,
  };
  particlePass(
    c,
    'pop:op:' + O.key,
    frag,
    write,
    u,
    { ...samplersOf(s), ...(O.samplers ? O.samplers(c, P, s) : {}) },
    { arrays: O.arrays ? O.arrays(c, P) : null },
  );
  const out = streamFrom(write, s.parts, { ...s.meta });
  publish(out);
  return out;
}

// ------------------------------------------------------------------------------------------------ drawing
// One renderer for dots of every kind, used by the Point render node and for every particle node's preview.
const POINT_VERT = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D sP, sV, sC, sA; uniform float uAspect, uSize, uH, uFadeIn, uFadeOut, uOrient, uSpin, uTime, uAtten, uMinA, uPieceRand, uPieceSize, uPieceFit;
${CAM_GLSL}
out vec4 vCol; out float vAng; out vec2 vPiece; out float vSeed; out float vPieceS;
float h11(float p){ p=fract(p*.1031); p*=p+33.33; p*=p+p; return fract(p); }
void main(){
  int i=gl_VertexID; ivec2 ij=ivec2(i%256,i/256);
  vec4 P=texelFetch(sP,ij,0), V=texelFetch(sV,ij,0), C=texelFetch(sC,ij,0), A=texelFetch(sA,ij,0);
  gl_PointSize=0.; gl_Position=vec4(2.,2.,2.,1.);
  if(!(V.w>0. && P.w<V.w) || C.a<=0.) return;
  float k; vec4 cp=project(P.xyz,k); if(cp.w<0.) return;
  float lf=P.w/V.w;
  float fade=(uFadeIn>0.?smoothstep(0.,uFadeIn,P.w):1.)*(uFadeOut>0.?1.-smoothstep(1.-uFadeOut,1.,lf):1.);
  float sz=uSize*(A.w>0.?A.w:1.)*mix(1.,k,uAtten)*uH/700.;
  gl_Position=vec4(cp.xyz,1.);
  float ps=clamp(sz,1.,256.*max(1.,uH/1080.)); gl_PointSize=ps;
  vCol=vec4(C.rgb,C.a*fade*clamp(sz,uMinA,1.));
  float sd=fract(A.x); vSeed=sd; vPiece=uPieceRand>.5?vec2(h11(sd*3.7+.1),h11(sd*9.1+.7)):A.yz;
  // particles that are a whole picture (uPieceFit = its size) get pieces as big as they are drawn, so together
  // they rebuild the picture exactly, at any aspect, count or zoom
  vPieceS=uPieceFit>0.? ps/(uPieceFit*uZoom*k*uH) : uPieceSize;
  int om=int(uOrient+.5);
  if(om==1){ float k2; vec4 c2=project(P.xyz+V.xyz*.05,k2); vec2 d=(c2.xy-cp.xy)*vec2(uAspect,1.); vAng=atan(d.y,d.x); }
  else if(om==2) vAng=sd*6.2832;
  else if(om==3) vAng=sd*6.2832+uTime*uSpin*(h11(sd*7.)*2.-1.);
  else vAng=0.;
}`;
const POINT_FRAG = `#version 300 es
precision highp float; in vec4 vCol; in float vAng; in vec2 vPiece; in float vSeed; in float vPieceS; out vec4 o;
uniform float uShape, uGlow, uSprite, uAlphaFrom, uTint, uAspect; uniform sampler2D uTex;
void main(){
  vec2 q=gl_PointCoord-.5; float c=cos(vAng), s=sin(vAng); q=vec2(c*q.x+s*q.y,-s*q.x+c*q.y);
  float r=length(q)*2., a=0.; int sh=int(uShape+.5); vec3 col=vCol.rgb;
  if(uSprite>.5){ vec2 uv=q+.5; if(uv.x<0.||uv.x>1.||uv.y<0.||uv.y>1.) discard;
    vec2 tuv=uSprite>1.5? vPiece+(vec2(uv.x,1.-uv.y)-.5)*vec2(vPieceS/uAspect,vPieceS) : vec2(uv.x,1.-uv.y); // a square piece, as the sprite is
    vec4 t=texture(uTex,tuv); col=uTint>.5?col*t.rgb:t.rgb; a=uAlphaFrom>.5?dot(t.rgb,vec3(.299,.587,.114)):t.a; if(a<.01) discard; }
  else if(sh==0) a=exp(-r*r*4.)*(1.+uGlow)+smoothstep(1.,.0,r)*.0;
  else if(sh==1) a=smoothstep(1.,.85,r);
  else if(sh==2) a=step(max(abs(q.x),abs(q.y)),.45);
  else if(sh==3) a=smoothstep(.12,.0,abs(r-.75));
  else if(sh==4){ float x=abs(q.x),y=abs(q.y); a=max(exp(-x*40.)*smoothstep(.5,.0,y),exp(-y*40.)*smoothstep(.5,.0,x))+exp(-r*r*12.); }
  else { a=smoothstep(1.,.0,r); }
  a*=vCol.a; if(a<.003) discard;
  o=vec4(col*a,a);
}`;
// draw particles into target (an RT); opt: { pieceRand, rot, zoom, cam, size, shape, glow, fadeIn, fadeOut, blend, atten, orient, spin, sprite, tex, pieceSize, alphaFrom }
export function drawPoints(c, s, target, opt) {
  const eng = c.eng,
    gl = eng.gl,
    p = eng.program('pop:points', { vert: POINT_VERT, frag: POINT_FRAG });
  if (!p) return c.fail?.();
  gl.useProgram(p.prog);
  gl.bindFramebuffer(gl.FRAMEBUFFER, eng.fboOf(target));
  gl.viewport(0, 0, target.w, target.h);
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.SCISSOR_TEST);
  gl.enable(gl.BLEND);
  if (opt.blend === 1) gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  else gl.blendFunc(gl.ONE, gl.ONE);
  const o = s.meta.orient || { mode: 0, spin: 0 };
  eng.setUniforms(
    p,
    {
      uAspect: target.w / target.h,
      uRot: opt.rot,
      uZoom: opt.zoom,
      uCam: opt.cam,
      uSize: opt.size,
      uH: target.h,
      uFadeIn: opt.fadeIn ?? 0.1,
      uFadeOut: opt.fadeOut ?? 0.25,
      uOrient: opt.orient ?? o.mode,
      uSpin: opt.spin ?? o.spin,
      uTime: c.t,
      uAtten: opt.atten ?? 1,
      uMinA: 0.25,
      uShape: opt.shape ?? 0,
      uGlow: opt.glow ?? 0.5,
      uSprite: opt.sprite ?? 0,
      uPieceSize: opt.pieceSize ?? 0.05,
      uPieceFit: opt.pieceFit ?? 0,
      uAlphaFrom: opt.alphaFrom ?? 0,
      uPieceRand: opt.pieceRand ?? 0,
      uTint: opt.tint ?? 1,
    },
    { sP: s.P, sV: s.V, sC: s.C, sA: s.A, uTex: opt.tex || null },
  );
  gl.drawArrays(gl.POINTS, 0, s.n);
  gl.disable(gl.BLEND);
}
const CLEAR_FRAG = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uT; uniform float uDim, uHas;
void main(){ o=vec4(uHas>.5?texture(uT,vUv).rgb*uDim:vec3(0.),1.); }`;
// fill the target with black, or with a dimmed picture behind
export function clearTo(c, target, bg, dim = 1) {
  c.eng.pass('pop:clear', CLEAR_FRAG, target, { uDim: dim, uHas: bg ? 1 : 0 }, { uT: bg?.tex || null });
}
export const PREVIEW_VIEW = { rot: [0.22, -0.32, 0], zoom: 0.85, cam: 4.2 };
// every particle node's picture: its particles, from a fixed slightly-turned camera
export function preview(c, s) {
  // Particles that came from a picture are shown over it, seen straight on so each sits on the spot it was born on.
  // Without this, plugging a picture into an emitter made the picture vanish and left a few specks of its colours.
  const { pic, picBehind, gridFit, dot = 6 } = s.meta,
    over = pic?.tex && picBehind > 0;
  clearTo(c, c.out, over ? pic : null, picBehind);
  // a held picture's dots are sized by its own grid; loose ones are drawn big enough to see on a phone
  const size = (gridFit ? 2.4 : dot) * Math.max(1, 560 / c.out.h);
  drawPoints(c, s, c.out, { ...PREVIEW_VIEW, ...(over ? { rot: [0, 0, 0], zoom: 1 } : {}), size, shape: 0, glow: 0.9 });
}
export function attach(c, s) {
  c.out.pop = s;
}
// the camera settings of a render node (the turn is the shared stepped one: one axis at a time)
export const viewFrom = (c, P) => {
  const [dx, dy] = stepTurn(c.t, P);
  return {
    rot: [((P.rx + dx) * Math.PI) / 180, ((P.ry + dy) * Math.PI) / 180, (P.rz * Math.PI) / 180],
    zoom: P.zoom,
    cam: P.cam,
  };
};
export const CAM_GLSL_EXPORT = CAM_GLSL;

const NO_FLOAT = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o;
void main(){ vec2 g=fract(vUv*vec2(16.,9.)); o=vec4(vec3(.08,.06,.1)+vec3(.25,.12,.05)*step(.94,max(g.x,g.y)),1.); }`;
// shown when the device can't render to float textures (very old GPUs): particles need it
export function unsupported(c) {
  c.eng.pass('pop:nofloat', NO_FLOAT, c.out, {}, {});
}
// free everything a particle node keeps
export function disposePop(st, eng) {
  for (const k of Object.keys(st)) {
    const v = st[k];
    if (Array.isArray(v) && v[0]?.fbo && v[0]?.tex?.length === 4) v.forEach(s => freeSet(eng, s));
    else if (v?.fbo && v?.tex?.length === 4) freeSet(eng, v);
    else if (v?.fbo && v?.tex && !v.tex.length) eng.free(v);
  }
  for (const k of ['scanTex', 'scanCol', 'pathTex']) if (st[k]) eng.gl.deleteTexture(st[k]);
  if (st.demo) for (const d of Object.values(st.demo)) disposePop(d, eng);
  if (st.rts) for (const r of Object.values(st.rts)) eng.free(r);
}
// a node's own extra picture-sized or grid textures, freed by disposePop
export function ownRT(c, name, w, h, opts) {
  const st = c.state;
  st.rts = st.rts || {};
  const r = st.rts[name];
  if (r && r.w === w && r.h === h) return r;
  if (r) c.eng.free(r);
  return (st.rts[name] = c.eng.rt(w, h, opts));
}
export { MAX_ROWS };
