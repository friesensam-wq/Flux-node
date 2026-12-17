// Smoke and fire, simulated in 3D. A block of air a few metres across, cut into a grid of cells (32, 48 or 64 along
// each side), is worked out on the graphics chip every frame, the way most real-time smoke is (Stam's stable fluids):
// the air carries itself and the smoke along, heat makes it rise, swirls are kept from dying away, and then the air
// is made to flow without bunching up or thinning out anywhere (a pressure solve). Fuel let into the air burns,
// turning into heat, which glows as flame, and soot, which is the smoke. The block is handed on as a box that Render
// 3D marches a ray through (geo/volume.js), so the smoke is lit by the scene's light and stands among its objects.
//
// The grid lives in 2D textures, one N x N tile for each slice up the block's depth (see GRID_GLSL). The floor is
// solid, the sides and the top are open air that smoke leaves through and wind blows in through, and the things in
// the second port are solid too: the air goes round them.
import { R, S, C, B, G, W } from '../kit.js';
import { freeSceneTargets } from '../r3d.js';
import { compose, box, mul, apply, newId, hexRGB, sceneOf, sceneBounds } from '../geo/core.js';
import { drawScene } from '../geo/render.js';
import { GRID_GLSL } from '../geo/volume.js';
import { collidersOf, restarted, stepTime } from './cloth-3d.js';
import { itemsKey } from './build-3d-tools.js';
import { popStatus, bumpPopStatus, floatTex } from '../pops/core.js';

export const SMOKE3D_NODES = [];
const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
// cells along each side, and pressure steps a frame, for each Detail setting
const RES = [32, 48, 64],
  ITERS = [14, 20, 24];
// shape points it burns from at most, and things it flows round
const MAX_PTS = 4096,
  MAX_BALLS = 8,
  MAX_BOXES = 8;

// ---------------------------------------------------------------- shaders
const PRE = `#version 300 es
precision highp float; precision highp sampler2D;
out vec4 o;
${GRID_GLSL}
uniform sampler2D uM;
// open air round the sides and over the top (the floor, below, is solid)
bool open(ivec3 n){ int N=int(uN); return n.x<0||n.z<0||n.x>=N||n.z>=N||n.y>=N; }
bool solid(ivec3 n){ return texelFetch(uM,texOf(n),0).r>.5; }
`;
const NOISE = `
float h31(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.x+p.y)*p.z); }
float vn(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z)*2.-1.; }
vec3 vn3(vec3 p){ return vec3(vn(p),vn(p+vec3(31.4,7.1,-12.9)),vn(p+vec3(-5.3,19.7,43.1))); }
`;
// which cells are inside the things in the way: a ball or a box round each (cloth-3d.js collidersOf), in cells
const MASK = `${PRE}
uniform vec4 uBall[${MAX_BALLS}]; uniform vec3 uBoxLo[${MAX_BOXES}],uBoxHi[${MAX_BOXES}]; uniform float uNB,uNX;
void main(){ ivec3 c=cellOf(gl_FragCoord.xy); if(c.x<0){ o=vec4(0.); return; }
  vec3 p=vec3(c)+.5; float s=0.;
  for(int i=0;i<${MAX_BALLS};i++){ if(float(i)>=uNB) break; if(distance(p,uBall[i].xyz)<uBall[i].w) s=1.; }
  for(int i=0;i<${MAX_BOXES};i++){ if(float(i)>=uNX) break; if(all(greaterThan(p,uBoxLo[i]))&&all(lessThan(p,uBoxHi[i]))) s=1.; }
  o=vec4(s,0.,0.,0.); }`;
// the air carries itself along (traced back half a step first, which keeps the swirls sharper)
const ADVECT = `${PRE}
uniform sampler2D uV; uniform float uDt;
void main(){ ivec3 c=cellOf(gl_FragCoord.xy); if(c.x<0){ o=vec4(0.); return; }
  vec3 p=vec3(c)+.5, v=at(uV,c).xyz, vm=samp(uV,p-.5*uDt*v).xyz;
  o=vec4(samp(uV,p-uDt*vm).xyz,0.); }`;
// how fast and which way the air turns round at each cell
const CURL = `${PRE}
uniform sampler2D uV;
vec3 V(ivec3 c){ return at(uV,c).xyz; }
void main(){ ivec3 c=cellOf(gl_FragCoord.xy); if(c.x<0){ o=vec4(0.); return; }
  vec3 L=V(c-ivec3(1,0,0)),R=V(c+ivec3(1,0,0)),B=V(c-ivec3(0,1,0)),T=V(c+ivec3(0,1,0)),K=V(c-ivec3(0,0,1)),F=V(c+ivec3(0,0,1));
  vec3 w=.5*vec3((T.z-B.z)-(F.y-K.y),(F.x-K.x)-(R.z-L.z),(R.y-L.y)-(T.x-B.x));
  o=vec4(w,length(w)); }`;
// everything that pushes the air
const FORCES = `${PRE}${NOISE}
uniform sampler2D uV,uC,uS; uniform float uDt,uTime,uRise,uSwirl,uTurb,uWindK,uDrag,uStir,uFOn,uFR,uPushOn,uPush,uMaxV;
uniform vec2 uWind; uniform vec3 uFP,uFV,uSrc,uSrcR;
float Wn(ivec3 c){ return at(uC,c).w; }
void main(){ ivec3 c=cellOf(gl_FragCoord.xy); if(c.x<0||solid(c)){ o=vec4(0.); return; }
  vec3 p=vec3(c)+.5, v=at(uV,c).xyz; vec4 s=at(uS,c);
  // heat lifts, and smoke weighs a little
  v.y+=uDt*(uRise*1.2*s.g-.08*s.r)*uN;
  // swirls kept from dying away (vorticity confinement): pushed round the way they already turn
  vec3 eta=.5*vec3(Wn(c+ivec3(1,0,0))-Wn(c-ivec3(1,0,0)),Wn(c+ivec3(0,1,0))-Wn(c-ivec3(0,1,0)),Wn(c+ivec3(0,0,1))-Wn(c-ivec3(0,0,1)));
  float el=length(eta); if(el>1e-4) v+=uDt*uSwirl*2.5*cross(eta/el,at(uC,c).xyz);
  // turbulence, rolling upwards, wildest where it is hot
  v+=uDt*uTurb*.6*uN*(vn3(p/uN*4.+vec3(0.,-uTime*.7,0.))+.6*vn3(p/uN*9.+vec3(0.,-uTime*1.6,0.)))*(.6+s.g);
  // the wind carries the air along with it
  v.xz+=(uWind-v.xz)*uWindK;
  v*=uDrag;
  // the fire pushes up out of its bed
  if(uPushOn>.5){ vec3 d=(p-uSrc)/uSrcR; float f=clamp(1.-dot(d,d),0.,1.); v.y=mix(v.y,max(v.y,uPush),f); }
  // the finger drags the air with it
  if(uFOn>.5){ float f=clamp(1.-distance(p,uFP)/uFR,0.,1.); v+=(uFV-v)*f*f*min(1.,uDt*14.)*uStir; }
  float m=length(v); if(m>uMaxV) v*=uMaxV/m;
  if(isnan(v.x)||isnan(v.y)||isnan(v.z)||isinf(v.x)||isinf(v.y)||isinf(v.z)) v=vec3(0.);
  o=vec4(v,0.); }`;
// how much more air leaves each cell than comes in
const DIV = `${PRE}
uniform sampler2D uV;
vec3 nb(ivec3 n,vec3 vs){
  if(n.y<0) return vec3(vs.x,-vs.y,vs.z);  // the floor: nothing goes through it
  if(open(n)) return vs;
  if(solid(n)) return vec3(0.);
  return at(uV,n).xyz; }
void main(){ ivec3 c=cellOf(gl_FragCoord.xy); if(c.x<0||solid(c)){ o=vec4(0.); return; }
  vec3 vs=at(uV,c).xyz;
  float d=.5*(nb(c+ivec3(1,0,0),vs).x-nb(c-ivec3(1,0,0),vs).x+nb(c+ivec3(0,1,0),vs).y-nb(c-ivec3(0,1,0),vs).y
             +nb(c+ivec3(0,0,1),vs).z-nb(c-ivec3(0,0,1),vs).z);
  o=vec4(d,0.,0.,0.); }`;
// the pressure that evens that out, a step nearer each time (open air is at none; walls and things push back)
const PN = `
float pn(ivec3 n,float ps){ if(n.y<0) return ps; if(open(n)) return 0.; if(solid(n)) return ps; return at(uP,n).r; }`;
const JACOBI = `${PRE}
uniform sampler2D uP,uD;${PN}
void main(){ ivec3 c=cellOf(gl_FragCoord.xy); if(c.x<0||solid(c)){ o=vec4(0.); return; }
  float ps=at(uP,c).r;
  float s=pn(c+ivec3(1,0,0),ps)+pn(c-ivec3(1,0,0),ps)+pn(c+ivec3(0,1,0),ps)+pn(c-ivec3(0,1,0),ps)+pn(c+ivec3(0,0,1),ps)+pn(c-ivec3(0,0,1),ps);
  o=vec4((s-at(uD,c).r)/6.,0.,0.,0.); }`;
// the air with the bunching taken out
const PROJECT = `${PRE}
uniform sampler2D uV,uP;${PN}
void main(){ ivec3 c=cellOf(gl_FragCoord.xy); if(c.x<0||solid(c)){ o=vec4(0.); return; }
  float ps=at(uP,c).r;
  vec3 g=.5*vec3(pn(c+ivec3(1,0,0),ps)-pn(c-ivec3(1,0,0),ps),pn(c+ivec3(0,1,0),ps)-pn(c-ivec3(0,1,0),ps),pn(c+ivec3(0,0,1),ps)-pn(c-ivec3(0,0,1),ps));
  vec3 v=at(uV,c).xyz-g;
  if(c.y==0) v.y=max(v.y,0.);
  o=vec4(v,0.); }`;
// smoke (r), heat (g) and fuel (b) carried along by the air; fuel burns, heat cools, smoke thins, and more comes
// from wherever it comes from. Air blowing in from outside brings none.
const SCALARS = `${PRE}${NOISE}
uniform sampler2D uV,uS,uE; uniform float uDt,uTime,uBurn,uSoot,uCool,uFade,uFuel,uSmoke,uHeat,uSrcOn,uShapeOn,uFEm,uFR;
uniform vec3 uSrc,uSrcR,uFP;
void main(){ ivec3 c=cellOf(gl_FragCoord.xy); if(c.x<0||solid(c)){ o=vec4(0.); return; }
  vec3 p=vec3(c)+.5, v=at(uV,c).xyz, q=p-v*uDt;
  vec4 s=(q.x<0.||q.z<0.||q.x>uN||q.z>uN||q.y>uN)?vec4(0.):samp(uS,q);
  float b=s.b*(1.-exp(-uDt*uBurn));
  s.b-=b; s.g+=b*2.; s.r+=b*uSoot;
  s.g=max(0.,s.g-uDt*uCool*(.25+.75*s.g));
  s.r*=exp(-uDt*uFade);
  float e=0.;
  if(uSrcOn>.5){ vec3 d=(p-uSrc)/uSrcR; e+=clamp(1.-dot(d,d),0.,1.); }
  if(uShapeOn>.5) e+=at(uE,c).r;
  if(uFEm>.5){ float d=distance(p,uFP)/uFR; e+=clamp(1.-d*d,0.,1.); }
  // flickering, in patches, so a fire burns in tongues
  e*=.2+1.6*smoothstep(-.3,.7,vn(p*.3+vec3(0.,-uTime*3.,uTime*.7)));
  s.b+=uDt*e*uFuel; s.r+=uDt*e*uSmoke; s.g+=uDt*e*uHeat;
  s=clamp(s,0.,4.);
  if(isnan(s.r)||isnan(s.g)||isnan(s.b)||isinf(s.r)||isinf(s.g)||isinf(s.b)) s=vec4(0.);
  o=vec4(s.rgb,0.); }`;
// the shape's points dropped into the cells they fall in, adding up how much of its surface each cell holds
const SPLAT_VERT = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uPts; uniform vec3 uLo; uniform float uSz,uN,uT,uPW; out float vA;
void main(){ ivec2 q=ivec2(gl_VertexID%int(uPW),gl_VertexID/int(uPW)); vec4 P=texelFetch(uPts,q,0);
  int N=int(uN),T=int(uT); ivec3 c=ivec3(floor((P.xyz-uLo)/uSz*uN));
  gl_PointSize=1.; vA=P.w;
  if(any(lessThan(c,ivec3(0)))||any(greaterThanEqual(c,ivec3(N)))){ gl_Position=vec4(2.,2.,0.,1.); return; }
  vec2 px=vec2(float(c.x+(c.z%T)*N),float(c.y+(c.z/T)*N))+.5;
  gl_Position=vec4(px/(uN*uT)*2.-1.,0.,1.); }`;
const SPLAT_FRAG = `#version 300 es
precision highp float; in float vA; out vec4 o; void main(){ o=vec4(vA,0.,0.,0.); }`;

// ---------------------------------------------------------------- the grid
function makeSim(e, N) {
  const T = Math.ceil(Math.sqrt(N)),
    w = N * T,
    mk = () => e.rt(w, w);
  const sim = { N, T, w, V: [mk(), mk()], S: [mk(), mk()], P: [mk(), mk()], D: mk(), C: mk(), M: mk(), E: mk() };
  clearSim(e, sim);
  return sim;
}
const simRTs = sim => [...sim.V, ...sim.S, ...sim.P, sim.D, sim.C, sim.M, sim.E];
function clearSim(e, sim) {
  const gl = e.gl;
  gl.disable(gl.SCISSOR_TEST);
  gl.clearColor(0, 0, 0, 0);
  for (const r of simRTs(sim)) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, r.fbo);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }
}
function freeSim(e, st) {
  if (st.sim) for (const r of simRTs(st.sim)) e.free(r);
  st.sim = null;
  if (st.ptex) e.gl.deleteTexture(st.ptex);
  st.ptex = null;
  st.ek = null;
}
const swap = a => a.reverse();

// One step of everything. U: the settings for this frame, worked out in render.
function stepSim(e, sim, U) {
  const { N, T } = sim,
    g = { uN: N, uT: T },
    M = sim.M.tex;
  e.pass('smoke3d:mask', MASK, sim.M, { ...g, ...U.mask }, {});
  e.pass('smoke3d:advect', ADVECT, sim.V[1], { ...g, uDt: U.dt }, { uV: sim.V[0].tex, uM: M });
  e.pass('smoke3d:curl', CURL, sim.C, g, { uV: sim.V[1].tex, uM: M });
  e.pass('smoke3d:forces', FORCES, sim.V[0], { ...g, ...U.forces }, { uV: sim.V[1].tex, uC: sim.C.tex, uS: sim.S[0].tex, uM: M });
  e.pass('smoke3d:div', DIV, sim.D, g, { uV: sim.V[0].tex, uM: M });
  for (let i = 0; i < U.iters; i++) {
    e.pass('smoke3d:jacobi', JACOBI, sim.P[1], g, { uP: sim.P[0].tex, uD: sim.D.tex, uM: M });
    swap(sim.P);
  }
  e.pass('smoke3d:project', PROJECT, sim.V[1], g, { uV: sim.V[0].tex, uP: sim.P[0].tex, uM: M });
  swap(sim.V);
  e.pass('smoke3d:scalars', SCALARS, sim.S[1], { ...g, ...U.scalars }, { uV: sim.V[0].tex, uS: sim.S[0].tex, uE: sim.E.tex, uM: M });
  swap(sim.S);
}

// ---------------------------------------------------------------- burning a shape
// Points spread evenly over the shapes' surfaces and along their lines, in the scene's own space, each carrying how
// much of a cell's worth of surface it stands for, so a cell the surface crosses adds up to about one.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shapePoints(items, cell) {
  const tri = [],
    seg = [],
    cum = [];
  let total = 0;
  for (const it of items) {
    const places = it.inst
      ? Array.from({ length: Math.min(64, it.inst.length / 16) }, (_, k) => mul(it.xf, it.inst.subarray(k * 16, k * 16 + 16)))
      : [it.xf];
    for (const M of places) {
      if (it.mesh) {
        const P = it.mesh.pos,
          I = it.mesh.idx,
          wp = [];
        for (let i = 0; i < P.length; i += 3) wp.push(apply(M, [P[i], P[i + 1], P[i + 2]]));
        for (let t = 0; t < I.length && tri.length < 200000; t += 3) {
          const a = wp[I[t]],
            b = wp[I[t + 1]],
            c = wp[I[t + 2]];
          const ux = b[0] - a[0],
            uy = b[1] - a[1],
            uz = b[2] - a[2],
            vx = c[0] - a[0],
            vy = c[1] - a[1],
            vz = c[2] - a[2];
          const ar = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
          if (!(ar > 0)) continue;
          total += ar;
          cum.push(total);
          tri.push([a, b, c]);
          seg.push(null);
        }
      } else if (it.curve) {
        const src = it.curve.pts,
          pts = [];
        for (let i = 0; i < src.length; i += 3) pts.push(apply(M, [src[i], src[i + 1], src[i + 2]]));
        if (it.curve.closed && pts.length > 2) pts.push(pts[0]);
        // a line counts as a strip one cell wide
        for (let i = 0; i + 1 < pts.length; i++) {
          const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1], pts[i + 1][2] - pts[i][2]);
          if (!(l > 0)) continue;
          total += l * cell;
          cum.push(total);
          tri.push(null);
          seg.push([pts[i], pts[i + 1]]);
        }
      }
    }
  }
  if (!cum.length) return new Float32Array(0);
  const n = MAX_PTS,
    out = new Float32Array(n * 4),
    w = Math.min(2, total / n / (cell * cell)),
    rand = rng(1234);
  for (let i = 0; i < n; i++) {
    const r = rand() * total;
    let lo = 0,
      hi = cum.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] < r) lo = mid + 1;
      else hi = mid;
    }
    let p;
    if (tri[lo]) {
      const [a, b, c] = tri[lo],
        s = Math.sqrt(rand()),
        k = rand();
      p = [0, 1, 2].map(q => a[q] * (1 - s) + b[q] * s * (1 - k) + c[q] * s * k);
    } else {
      const [a, b] = seg[lo],
        k = rand();
      p = [0, 1, 2].map(q => a[q] + (b[q] - a[q]) * k);
    }
    out.set([p[0], p[1], p[2], w], i * 4);
  }
  return out;
}
function splatShape(e, st, sim, items, lo, size) {
  const gl = e.gl,
    pts = shapePoints(items, size / sim.N),
    n = pts.length / 4,
    pw = 64,
    ph = Math.max(1, Math.ceil(n / pw)),
    data = new Float32Array(pw * ph * 4);
  data.set(pts);
  st.ptex = floatTex(e, st.ptex, pw, ph, data);
  gl.bindFramebuffer(gl.FRAMEBUFFER, sim.E.fbo);
  gl.viewport(0, 0, sim.w, sim.w);
  gl.disable(gl.SCISSOR_TEST);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  const p = e.program('smoke3d:splat', { vert: SPLAT_VERT, frag: SPLAT_FRAG });
  if (!p || !n) return;
  gl.useProgram(p.prog);
  gl.disable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  e.setUniforms(p, { uLo: lo, uSz: size, uN: sim.N, uT: sim.T, uPW: pw }, { uPts: st.ptex });
  gl.drawArrays(gl.POINTS, 0, n);
  gl.disable(gl.BLEND);
}

// ---------------------------------------------------------------- the node
function note(c, key) {
  const was = popStatus.get(c.node);
  if ((was?.note || '') === (key || '') && !was?.demo) return;
  popStatus.set(c.node, { demo: false, note: key || '' });
  bumpPopStatus();
}
function show(c, scene) {
  c.out.geo = scene;
  drawScene(c, scene, { quick: true });
}
const SMOKE_NOTES = {
  nofloat: [
    'needs float colour · not on this device',
    'This device’s graphics chip can’t keep the fine numbers smoke is worked out in, so no smoke is made. Try another browser or device.',
  ],
  noshape: [
    'nothing to burn · plug a shape in',
    'It is set to come from the shape plugged in, but nothing with a surface or a line is plugged into the first port, so it makes a fire at the bottom instead. Wire in a shape or a line.',
  ],
  finger: ['touch to make smoke', 'It comes from your finger: drag across the picture to make smoke where you touch.'],
};
// The light a fire gives off, flickering the way firelight does: where it comes from, in cells (the heart of the
// flames), its colour and strength, how far it reaches (in the box's own units) and how strongly it lights its own
// smoke. Render 3D adds it to the scene's lights, wherever the fire stands and however often it is copied.
const FIRE_LIGHT = [
  [1, 0.36, 0.08],
  [0.25, 0.45, 1],
  [0.13, 1, 0.4],
];
const hash1 = i => {
  let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const wobble = x => {
  const i = Math.floor(x),
    f = x - i,
    u = f * f * (3 - 2 * f);
  return hash1(i) * (1 - u) + hash1(i + 1) * u;
};
function fireOf(P, kind, src, N, st, sb) {
  if (kind === 0 || !P.light || !(P.glow > 0) || !(P.amount > 0)) return null;
  const lo = st.lo,
    size = st.size;
  const at =
    src === 2
      ? st.fp && [st.fp[0], st.fp[1] + 0.05 * N, st.fp[2]]
      : src === 1 && sb
        ? [((sb.c[0] - lo[0]) / size) * N, ((sb.c[1] - lo[1]) / size) * N + 0.08 * N, ((sb.c[2] - lo[2]) / size) * N]
        : [0.5 * N, (0.06 + 0.1 * P.tall) * N, 0.5 * N];
  if (!at) return null;
  const t = st.time,
    flicker = 0.62 + 0.28 * wobble(t * 5.3) + 0.16 * wobble(t * 13.7 + 7),
    spread = src === 0 ? Math.min(3, (P.width / 0.32) ** 1.5) : src === 2 ? 0.6 : 1,
    power = 2.4 * Math.min(2, P.amount) * P.glow * spread * flicker * Math.min(1, t / 0.8),
    base = FIRE_LIGHT[P.flame | 0] || hexRGB(P.col);
  return { at, col: base.map(v => v * power), range: size * 0.9, r: 0.3 * N, self: 0.5 };
}

const SOURCES = ['A fire at the bottom', 'The shape plugged in (it burns)', 'Your finger'];
const KINDS = ['Smoke', 'Fire and smoke', 'Fire'];
const FLAME_LOOKS = ['Fire', 'Blue gas flame', 'Magic', 'The smoke colour, glowing'];

SMOKE3D_NODES.push({
  type: 'g3smoke',
  label: 'Smoke 3D',
  cat: 'geo',
  depth: true,
  optionalInput: true,
  inputs: 2,
  inputNames: ['what burns (optional: a shape or a line)', 'things in the way (optional)'],
  geoIn: [0, 1],
  notes: SMOKE_NOTES,
  desc: 'Real smoke and fire in 3D: it rises, curls and swirls, drifts in the wind, flows round the objects plugged into its second port and can be stirred with a finger. It comes from a fire at the bottom, from a shape or line plugged into the first port, which then burns, or from your finger. Render 3D lights it with the scene’s first light, so thick smoke shades itself, and flames glow.',
  params: [
    G('Smoke'),
    S('src', 'Comes from', SOURCES, 0),
    S('kind', 'Makes', KINDS, 1),
    S('res', 'Detail (finer is slower)', ['Fast (32 cells across)', 'Fine (48 cells)', 'Finest (64 cells)'], 1),
    R('size', 'Size of the space it fills', 0.5, 10, 3, 0.1),
    W(R('width', 'Fire width (of the space)', 0.05, 0.9, 0.32), { src: [0] }),
    R('amount', 'How much', 0, 3, 1),
    R('rise', 'Rises', 0, 3, 1),
    W(R('tall', 'Flame height', 0.2, 2.5, 1), { kind: [1, 2] }),
    R('fade', 'Smoke fades', 0, 3, 0.4),
    R('swirl', 'Swirls', 0, 1, 0.5),
    R('turb', 'Turbulence', 0, 1, 0.35),
    R('speed', 'Time speed', 0, 2, 1),
    R('stir', 'Stir it with your finger', 0, 1, 0.6),
    B('restart', 'Start again'),
    R('every', 'Start again every (s, 0 = never)', 0, 30, 0, 0.5),
    G('Wind'),
    R('wind', 'Wind', 0, 3, 0),
    R('wturn', 'Wind direction', -180, 180, 0, 1, '°'),
    G('Look'),
    C('col', 'Smoke colour', '#a9acb4'),
    R('dens', 'Thickness', 0, 3, 1),
    R('shade', 'Shading in thick smoke', 0, 2, 1),
    B('fine', 'Fine wisps in the smoke (turn off if slow)', true),
    W(S('flame', 'Flame colour', FLAME_LOOKS, 0), { kind: [1, 2] }),
    W(R('glow', 'Flame brightness', 0, 3, 1), { kind: [1, 2] }),
    W(B('light', 'The fire lights up what is round it', true), { kind: [1, 2] }),
  ],
  presets: [
    { n: 'Campfire', p: { width: 0.5 } },
    { n: 'Chimney in the wind', p: { kind: 0, amount: 0.8, wind: 1.4, wturn: 90, fade: 0.25, col: '#b4b7bf', dens: 1.3 } },
    { n: 'Candle', p: { kind: 2, amount: 0.45, rise: 0.8, tall: 0.6, swirl: 0.2, turb: 0.12 } },
    { n: 'Steam', p: { kind: 0, col: '#f1f3f6', dens: 0.7, fade: 1.1, rise: 1.4, amount: 0.8, shade: 0.6 } },
    { n: 'Burning shape', p: { src: 1, kind: 1 } },
    { n: 'Magic flame', p: { kind: 2, flame: 2, tall: 1.4, swirl: 0.9, glow: 1.3 } },
    { n: 'Stir the smoke', p: { src: 2, kind: 0, col: '#d9dbe0', fade: 0.3, stir: 1 } },
  ],
  dispose: (st, e) => {
    freeSim(e, st);
    freeSceneTargets(e, st);
  },
  render(c) {
    const e = c.eng,
      gl = e.gl,
      P = c.P,
      st = c.state,
      g = sceneOf(c.ins[0]),
      g2 = sceneOf(c.ins[1]),
      f = c.app?.inputs?.touch?.pts?.[0] || null;
    const shapes = g ? g.items.filter(it => (it.mesh || it.curve) && !it.vol) : [],
      want = P.src | 0,
      src = want === 1 && !shapes.length ? 0 : want,
      kind = P.kind | 0,
      busy = !!f && (P.stir > 0 || src === 2);
    const scene = items => ({
      items,
      lights: [...(g ? g.lights : []), ...(g2 ? g2.lights : [])],
      cam: g?.cam || g2?.cam || null,
      fingerBusy: !!(g?.fingerBusy || g2?.fingerBusy || busy),
    });
    const passed = [...(g ? g.items : []), ...(g2 ? g2.items : [])];
    if (!e.floatOK) {
      note(c, 'nofloat');
      return show(c, scene(passed));
    }
    const N = RES[P.res | 0] || 48,
      dt = stepTime(c);
    // Where the box stands, settled when it starts: round the shape it burns, low down, or in the middle. A shape
    // that moves about burns where it is, inside the box, and the box is put round it again only if it goes right out.
    const sb = src === 1 ? sceneBounds(shapes) : null;
    const strayed =
      sb &&
      st.lo &&
      (sb.c[0] < st.lo[0] ||
        sb.c[0] > st.lo[0] + st.size ||
        sb.c[2] < st.lo[2] ||
        sb.c[2] > st.lo[2] + st.size ||
        sb.hi[1] < st.lo[1] ||
        sb.lo[1] > st.lo[1] + st.size);
    const key = N + '|' + P.size + '|' + src;
    if (restarted(c) || st.key !== key || !st.sim || strayed) {
      st.key = key;
      if (!st.sim || st.sim.N !== N) {
        freeSim(e, st);
        st.sim = makeSim(e, N);
      } else clearSim(e, st.sim);
      let size = P.size;
      if (sb) {
        const ext = [sb.hi[0] - sb.lo[0], sb.hi[1] - sb.lo[1], sb.hi[2] - sb.lo[2]];
        size = Math.max(P.size, Math.max(ext[0], ext[2]) * 1.4, ext[1] * 1.25);
        st.lo = [sb.c[0] - size / 2, sb.lo[1] - size * 0.12, sb.c[2] - size / 2];
      } else st.lo = [-size / 2, -size / 2, -size / 2];
      if (!st.box || st.size !== size) st.box = box(size, size, size, 1);
      st.size = size;
      st.xf = compose([st.lo[0] + size / 2, st.lo[1] + size / 2, st.lo[2] + size / 2]);
      st.ek = null;
      st.time = 0;
      st.fp = null;
    }
    const sim = st.sim,
      lo = st.lo,
      size = st.size;
    note(c, want === 1 && !shapes.length ? 'noshape' : src === 2 && !f ? 'finger' : '');
    // what burns, dropped into the cells (again whenever it changes)
    if (src === 1) {
      const ek = itemsKey(shapes) + '|' + N;
      if (st.ek !== ek) {
        st.ek = ek;
        splatShape(e, st, sim, shapes, lo, size);
      }
    }
    if (dt > 0) {
      st.time += dt;
      const toCell = p => [((p[0] - lo[0]) / size) * N, ((p[1] - lo[1]) / size) * N, ((p[2] - lo[2]) / size) * N];
      // the things in the way, in cells
      const mask = { uNB: 0, uNX: 0 };
      for (const cl of collidersOf(g2, 0)) {
        if (cl.ball && mask.uNB < MAX_BALLS) mask[`uBall[${mask.uNB++}]`] = [...toCell(cl.c), (cl.r / size) * N];
        else if (!cl.ball && mask.uNX < MAX_BOXES) {
          mask[`uBoxLo[${mask.uNX}]`] = toCell(cl.lo);
          mask[`uBoxHi[${mask.uNX++}]`] = toCell(cl.hi);
        }
      }
      // the finger, on the upright slice through the middle of the box, and how fast it moves
      const fp = f ? [clamp01(f.x) * N, clamp01(1 - f.y) * N, N / 2] : null,
        lim = v => Math.max(-3 * N, Math.min(3 * N, v)),
        fv = fp && st.fp ? fp.map((v, k) => lim((v - st.fp[k]) / dt)) : [0, 0, 0];
      st.fp = fp;
      const wa = (P.wturn * Math.PI) / 180,
        wind = [Math.sin(wa) * P.wind * 0.35 * N, Math.cos(wa) * P.wind * 0.35 * N],
        fire = kind > 0,
        bed = [0.5 * N, 0.06 * N, 0.5 * N],
        bedR = [P.width * 0.5 * N, 0.05 * N, P.width * 0.5 * N],
        finger = { uFP: fp || [0, 0, 0], uFR: 0.1 * N };
      gl.bindVertexArray(null);
      gl.disable(gl.CULL_FACE);
      stepSim(e, sim, {
        dt,
        iters: ITERS[P.res | 0] || 20,
        mask,
        forces: {
          uDt: dt,
          uTime: st.time,
          uRise: P.rise,
          uSwirl: P.swirl,
          uTurb: P.turb,
          uWind: wind,
          uWindK: (1 - Math.exp(-dt * 1.2)) * Math.min(1, P.wind),
          uDrag: Math.exp(-dt * 0.25),
          uStir: P.stir,
          uFOn: fp && P.stir > 0 ? 1 : 0,
          uFV: fv,
          uPushOn: src === 0 ? 1 : 0,
          uPush: (0.12 + 0.2 * P.rise) * N,
          uSrc: bed,
          uSrcR: bedR,
          uMaxV: 2.5 * N,
          ...finger,
        },
        scalars: {
          uDt: dt,
          uTime: st.time,
          uBurn: 5,
          uSoot: kind === 1 ? 0.35 : 0.02,
          uCool: fire ? 1.3 / Math.max(0.2, P.tall) : 0.7,
          uFade: P.fade * 0.6,
          uFuel: fire ? P.amount * 7 : 0,
          uSmoke: fire ? 0 : P.amount * 2.2,
          uHeat: (fire ? 0.4 : 4) * P.amount,
          uSrcOn: src === 0 ? 1 : 0,
          uShapeOn: src === 1 ? 1 : 0,
          uFEm: src === 2 && fp ? 1 : 0,
          uSrc: bed,
          uSrcR: bedR,
          ...finger,
        },
      });
    }
    // handed on as a box with the smoke inside it, kept as the same object so tools that keep what they made
    // (a Twist after this, a Cloner) see the smoke move on
    st.vol ||= { id: newId() };
    Object.assign(st.vol, {
      S: sim.S[0].tex,
      U: sim.V[0].tex,
      time: st.time,
      N,
      T: sim.T,
      col: hexRGB(P.col),
      dens: P.dens,
      glow: kind === 0 ? 0 : P.glow,
      shade: P.shade,
      fine: !!P.fine,
      flame: P.flame | 0,
      fire: fireOf(P, kind, src, N, st, sb),
    });
    show(c, scene([{ mesh: st.box, xf: st.xf, mat: null, vol: st.vol }, ...passed]));
  },
});
