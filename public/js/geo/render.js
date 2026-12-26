// Draws a 3D kit scene (see core.js) with real lights, a shadow map, materials and the shared finishing chain
// from r3d.js (contact shadows, depth blur, glow, film tone). Every 3D build node also uses it, in a quick mode
// with no shadows or finishing, for its own little preview.
import { perspective, ortho, lookAt, mul4, setMat, sceneTargets, shadowTarget, finishScene } from '../r3d.js';
import { sceneBounds, tubeAlong, grid, hexRGB, I4, compose } from './core.js';
import { drawVolumes, fireLights } from './volume.js';
import { drawBeams } from './beams.js';

// ---------------------------------------------------------------- GPU copies of meshes, kept while they are in use
const CACHE = new Map();
let lastSweep = 0;
function gpu(obj, build) {
  let g = CACHE.get(obj);
  if (!g) CACHE.set(obj, (g = build()));
  g.used = performance.now();
  return g;
}
function sweep(e) {
  const now = performance.now();
  if (now - lastSweep < 2000) return;
  lastSweep = now;
  for (const [k, g] of CACHE)
    if (now - g.used > 4000) {
      g.free(e.gl);
      CACHE.delete(k);
    }
}
function buf(gl, data, target = gl.ARRAY_BUFFER) {
  const b = gl.createBuffer();
  gl.bindBuffer(target, b);
  gl.bufferData(target, data, gl.STATIC_DRAW);
  return b;
}
function attr(gl, loc, b, size) {
  gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
}
// A mesh a tool remakes every frame (a twist that keeps winding, noise that moves) carries a `slot`: the
// same GPU buffers are then refilled in place, instead of a new set made each frame and kept for seconds.
function meshGPU(gl, m) {
  const g = gpu(m.slot || m, () => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const b = [buf(gl, m.pos), buf(gl, m.nrm), buf(gl, m.uv)];
    attr(gl, 0, b[0], 3);
    attr(gl, 1, b[1], 3);
    attr(gl, 2, b[2], 2);
    const ib = buf(gl, m.idx, gl.ELEMENT_ARRAY_BUFFER);
    gl.bindVertexArray(null);
    return {
      vao,
      b,
      ib,
      src: m,
      count: m.idx.length,
      n: m.n,
      free: gl => (gl.deleteVertexArray(vao), [...b, ib].forEach(x => gl.deleteBuffer(x))),
    };
  });
  if (g.src !== m) {
    const fill = (target, b, data) => (gl.bindBuffer(target, b), gl.bufferData(target, data, gl.DYNAMIC_DRAW));
    gl.bindVertexArray(null);
    fill(gl.ARRAY_BUFFER, g.b[0], m.pos);
    fill(gl.ARRAY_BUFFER, g.b[1], m.nrm);
    fill(gl.ARRAY_BUFFER, g.b[2], m.uv);
    if (g.src.idx !== m.idx) (gl.bindVertexArray(g.vao), fill(gl.ELEMENT_ARRAY_BUFFER, g.ib, m.idx), gl.bindVertexArray(null));
    g.src = m;
    g.count = m.idx.length;
    g.n = m.n;
  }
  return g;
}
// The wireframe needs each triangle's own three corners (so each can carry "which corner am I"), so it gets an
// unshared copy of the mesh with that and the triangle's edge mask attached.
function wireGPU(gl, m) {
  const key = 'w' + (m.slot || m.id),
    old = CACHE.get(key);
  if (old && old.src !== m) (old.free(gl), CACHE.delete(key));
  return gpu(key, () => {
    const T = m.t,
      P = new Float32Array(T * 9),
      N = new Float32Array(T * 9),
      U = new Float32Array(T * 6),
      Bc = new Float32Array(T * 9),
      M = new Float32Array(T * 3);
    for (let t = 0; t < T; t++)
      for (let k = 0; k < 3; k++) {
        const v = m.idx[t * 3 + k],
          o = t * 3 + k;
        P.set(m.pos.subarray(v * 3, v * 3 + 3), o * 3);
        N.set(m.nrm.subarray(v * 3, v * 3 + 3), o * 3);
        U.set(m.uv.subarray(v * 2, v * 2 + 2), o * 2);
        Bc[o * 3 + k] = 1;
        M[o] = m.em[t];
      }
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const b = [buf(gl, P), buf(gl, N), buf(gl, U), buf(gl, Bc), buf(gl, M)];
    attr(gl, 0, b[0], 3);
    attr(gl, 1, b[1], 3);
    attr(gl, 2, b[2], 2);
    attr(gl, 3, b[3], 3);
    attr(gl, 4, b[4], 1);
    gl.bindVertexArray(null);
    return { vao, src: m, count: T * 3, free: gl => (gl.deleteVertexArray(vao), b.forEach(x => gl.deleteBuffer(x))) };
  });
}
// per-copy placements and colours: refilled in place when the node that makes them says which slot they are
function instGPU(gl, arr, slot) {
  const g = gpu(slot || arr, () => {
    const b = buf(gl, arr);
    return { b, src: arr, free: gl => gl.deleteBuffer(b) };
  });
  if (g.src !== arr) {
    gl.bindBuffer(gl.ARRAY_BUFFER, g.b);
    gl.bufferData(gl.ARRAY_BUFFER, arr, gl.DYNAMIC_DRAW);
    g.src = arr;
  }
  return g;
}
// tubes for curves, made once per curve and thickness
const TUBES = new Map();
function curveMesh(curve, r) {
  const k = curve.id + ':' + r.toFixed(4);
  let t = TUBES.get(k);
  if (!t) {
    if (TUBES.size > 200) TUBES.clear();
    t = tubeAlong(curve, r, 6);
    if (t && curve.slot) t.slot = 't' + curve.slot;
    TUBES.set(k, t);
  }
  return t;
}
const FLOOR = grid(2, 2, 1, 1, false);

// ---------------------------------------------------------------- shaders
const VERT = `#version 300 es
precision highp float;
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec2 aUV;
layout(location=3) in vec3 aB; layout(location=4) in float aM;
layout(location=5) in vec4 iM0; layout(location=6) in vec4 iM1; layout(location=7) in vec4 iM2; layout(location=8) in vec4 iM3;
layout(location=9) in vec3 iC; layout(location=10) in float iG;
uniform mat4 uVP, uM; uniform float uInst, uPt, uVH;
out vec3 vW; out vec3 vN; out vec2 vUV; out vec3 vB; flat out int vM; out vec3 vIC; out float vIG;
void main(){
  mat4 M=uM; vIC=vec3(1.); vIG=0.;
  if(uInst>.5){ M=uM*mat4(iM0,iM1,iM2,iM3); vIC=iC; vIG=iG; }
  vec4 w=M*vec4(aP,1.); vW=w.xyz;
  vN=normalize(transpose(inverse(mat3(M)))*aN);
  vUV=aUV; vB=aB; vM=int(aM+.5);
  gl_Position=uVP*w;
  gl_PointSize=clamp(uPt*uVH*.01/max(gl_Position.w,.05),1.,96.*max(1.,uVH/1080.));
}`;

const FRAG = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 vW; in vec3 vN; in vec2 vUV; in vec3 vB; flat in int vM; in vec3 vIC; in float vIG;
layout(location=0) out vec4 oC; layout(location=1) out vec4 oG;
uniform vec3 uEye,uFwd,uRight,uUpV;
uniform float uNL; uniform vec4 uLP[4]; uniform vec3 uLC[4]; uniform vec4 uLD[4]; uniform vec4 uLX[4];
uniform vec3 uSky,uGnd; uniform float uAmb,uRefl;
uniform float uKind,uRough,uMetal,uEmit,uTexOn,uWireW,uMode,uBack;
uniform vec3 uCol; uniform sampler2D uTex;
uniform float uEnvMode; uniform sampler2D uEnv;
uniform mat4 uLVP; uniform float uShadowOn,uSoft,uShSize,uBias; uniform sampler2DShadow uShadow;
uniform float uFog,uPack,uDirect,uExpo;
uniform float uFloor,uFloorR,uGridOn; uniform vec3 uFloorC0,uGridC; uniform vec2 uFloorXZ;
uniform float uBgMode,uAspect; uniform vec3 uBg1,uBg2; uniform vec2 uVPs; uniform sampler2D uPic;
uniform float uSceneOn; uniform sampler2D uScene;
const float PI=3.14159265;
const vec2 PD[8]=vec2[8](vec2(-.613,.617),vec2(.170,-.040),vec2(-.299,-.792),vec2(.645,.493),vec2(-.651,-.718),vec2(.421,.027),vec2(-.817,-.271),vec2(.977,-.108));
float hashF(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float shadowAt(vec3 wp,vec3 N,float ndl){
  if(uShadowOn<.5) return 1.;
  vec4 lp=uLVP*vec4(wp+N*.01,1.); vec3 p=lp.xyz/lp.w*.5+.5;
  if(p.x<0.||p.y<0.||p.x>1.||p.y>1.||p.z>1.) return 1.;
  float r=(uSoft*4.+.75)/uShSize, a=hashF(gl_FragCoord.xy)*6.283, s=0.; mat2 R=mat2(cos(a),-sin(a),sin(a),cos(a));
  float b=uBias*(1.+3.*(1.-ndl));
  for(int i=0;i<8;i++) s+=texture(uShadow,vec3(p.xy+R*PD[i]*r,p.z-b));
  return s/8.;
}
vec3 envLook(vec3 d){
  if(uEnvMode>.5){ vec2 uv=vec2(atan(d.x,-d.z)/6.2831853+.5,clamp(d.y*.5+.5,0.,1.)); return texture(uEnv,uv).rgb*1.2; }
  vec3 c=mix(uGnd*.6,uSky*1.1,smoothstep(-.35,.75,d.y));
  c+=vec3(3.)*smoothstep(.86,.93,dot(d,normalize(vec3(-.45,.75,.5))));
  c+=vec3(2.)*smoothstep(.06,0.,abs(d.x-.8))*smoothstep(-.3,.35,d.y)*smoothstep(-.2,.3,d.z);
  c+=vec3(1.3)*smoothstep(.05,0.,abs(d.x+.85))*smoothstep(-.2,.4,d.y)*smoothstep(.3,-.2,d.z);
  return c;
}
vec3 bgAt(){ vec2 uv=gl_FragCoord.xy/uVPs;
  if(uBgMode<.5) return uBg1; if(uBgMode<1.5) return mix(uBg2,uBg1,smoothstep(0.,1.,length((uv-vec2(.5,.42))*vec2(uAspect,1.))*.95));
  return texture(uPic,uv).rgb*.85; }
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
float px(float b){ return b/max(fwidth(b),1e-5); }
// kind: 0 standard, 1 glass, 2 glow, 3 toon, 4 normals, 5 wireframe, 6 points
vec3 light(vec3 alb,vec3 W,vec3 N,float rough,float metal,bool toon,float envK){
  vec3 V=normalize(uEye-W); float nv=max(dot(N,V),1e-4);
  float a=max(rough*rough,.003), a2=a*a, k=(rough+1.)*(rough+1.)/8.;
  vec3 F0=mix(vec3(.04),alb,metal); vec3 c=vec3(0.);
  for(int i=0;i<4;i++){
    if(float(i)>=uNL) break;
    vec4 lp=uLP[i]; vec3 L; float att=1.;
    if(lp.w<.5) L=normalize(lp.xyz);
    else { vec3 d=lp.xyz-W; float dl=length(d); L=d/max(dl,1e-4); float rg=max(uLX[i].y,.01); att=1./(1.+dl*dl/(rg*rg));
      if(lp.w>1.5) att*=smoothstep(uLD[i].w,uLX[i].x,dot(-L,normalize(uLD[i].xyz))); }
    float nl=max(dot(N,L),0.); if(nl<=0.||att<=0.) continue;
    float sh=uLX[i].z>.5?shadowAt(W,N,nl):1.;
    vec3 H=normalize(L+V); float nh=max(dot(N,H),0.), vh=max(dot(V,H),0.);
    float D=a2/(PI*pow(nh*nh*(a2-1.)+1.,2.)); float G=nl/(nl*(1.-k)+k)*nv/(nv*(1.-k)+k);
    vec3 F=F0+(1.-F0)*pow(1.-vh,5.);
    vec3 spec=D*G*F/(4.*nl*nv+1e-4); vec3 kd=(1.-F)*(1.-metal);
    float dif=nl; if(toon){ dif=dif*sh<.15?0.:(dif*sh<.6?.5:1.); sh=1.; spec=vec3(step(.5,length(spec)))*.6; }
    c+=(kd*alb*dif+spec*nl*PI*.25)*uLC[i]*att*sh;
  }
  vec3 R=reflect(-V,N);
  vec3 Fe=F0+(max(vec3(1.-rough),F0)-F0)*pow(1.-nv,5.);
  vec3 env=mix(envLook(R),mix(uGnd,uSky,R.y*.5+.5)*1.2,clamp(rough*1.15,0.,1.));
  c+=alb*(1.-metal)*mix(uGnd,uSky,N.y*.5+.5)*uAmb;
  c+=env*Fe*uRefl*mix(.55,1.,metal)*envK;
  return c;
}
void main(){
  vec3 N=normalize(vN); if(!gl_FrontFacing) N=-N;
  float viewD=dot(vW-uEye,uFwd); vec3 c;
  if(uFloor>.5){
    c=light(uFloorC0,vW,vec3(0.,1.,0.),.85,0.,false,.2);
    if(uGridOn>.5){ vec2 gq=vW.xz*(4./max(uFloorR*.2,.05)); vec2 gg=abs(fract(gq+.5)-.5)/max(fwidth(gq),vec2(1e-4)); c+=uGridC*(1.-min(min(gg.x,gg.y),1.))*.6; }
    c=mix(c,bgAt(),smoothstep(.2,.95,length(vW.xz-uFloorXZ)/uFloorR));
  } else {
    vec3 alb=(uTexOn>.5?texture(uTex,vUV).rgb:uCol)*vIC;
    // the material's own glow, plus any a clone has been given (a Cloner's picture, an effector lighting it up)
    float emit=uEmit+vIG;
    // Wires and points are light, not surface: the material's own colour is the one they have, and a picture on it only
    // makes them brighter and darker. With no colour chosen (near white) they take the picture's. The more they glow the
    // deeper the colour gets, or a strong glow would wash it out to white.
    if(uMode>.5){
      float hi=max(uCol.r,max(uCol.g,uCol.b)), sat=(hi-min(uCol.r,min(uCol.g,uCol.b)))/max(hi,1e-3);
      if(uTexOn>.5){ vec3 t=texture(uTex,vUV).rgb; alb=mix(t,uCol*(.45+.75*dot(t,vec3(.299,.587,.114))),smoothstep(.08,.3,sat))*vIC; }
      float m=max(alb.r,max(alb.g,alb.b)); alb=m*pow(alb/max(m,1e-4),vec3(1.+.45*min(emit,4.)));
    }
    if(uMode>1.5){ vec2 q=gl_PointCoord-.5; float d=length(q); if(d>.5) discard; c=alb*(1.2+emit)*(.45+.55*smoothstep(.5,.15,d)); }
    else if(uMode>.5){
      float ed=1e5; if((vM&1)!=0) ed=min(ed,px(vB.z)); if((vM&2)!=0) ed=min(ed,px(vB.x)); if((vM&4)!=0) ed=min(ed,px(vB.y));
      if(ed>uWireW*.5+.5) discard;
      c=alb*(1.2+emit);
      if(uBack<.5 && !gl_FrontFacing) c*=.35;
    }
    else if(uKind>3.5) c=N*.5+.5;
    else if(uKind>2.5) c=light(alb,vW,N,uRough,0.,true,1.)+alb*emit;
    else if(uKind>1.5) c=alb*(1.+emit*1.5)+alb*.15*max(dot(N,normalize(uEye-vW)),0.);
    else if(uKind>.5){
      vec3 V=normalize(uEye-vW); float F=.04+.96*pow(1.-max(dot(N,V),0.),5.);
      vec3 tint=mix(vec3(1.),alb/(max(alb.r,max(alb.g,alb.b))+.05),.7);
      vec3 behind=envLook(refract(-V,N,.72));
      if(uSceneOn>.5){ vec3 rd=refract(-V,N,.72)-(-V); vec2 o=vec2(dot(rd,uRight),dot(rd,uUpV));
        vec2 suv=gl_FragCoord.xy/uVPs+o*.12; behind=vec3(texture(uScene,suv+vec2(.003,0.)).r,texture(uScene,suv).g,texture(uScene,suv-vec2(.003,0.)).b); }
      c=mix(behind*tint*1.05+alb*.04,envLook(reflect(-V,N)),F)+light(vec3(0.),vW,N,.08,0.,false,0.)+alb*vIG;
    }
    else c=light(alb,vW,N,uRough,uMetal,false,1.)+alb*emit;
  }
  c=mix(c,bgAt(),clamp(1.-exp(-max(viewD-.5,0.)*uFog*.2),0.,1.));
  if(uDirect>.5) c=aces(c*uExpo); else c*=uExpo;
  oC=vec4(c,1.);
  float x=viewD/48.;
  oG=uPack>.5?vec4(floor(x*255.)/255.,fract(x*255.),0.,1.):vec4(viewD,dot(N,uRight),dot(N,uUpV),1.);
}`;

const SHADOW_FRAG = `#version 300 es
precision highp float; in vec3 vB; flat in int vM; uniform float uMode,uWireW; out vec4 o;
float px(float b){ return b/max(fwidth(b),1e-5); }
void main(){
  if(uMode>.5&&uMode<1.5){ float ed=1e5; if((vM&1)!=0) ed=min(ed,px(vB.z)); if((vM&2)!=0) ed=min(ed,px(vB.x)); if((vM&4)!=0) ed=min(ed,px(vB.y)); if(ed>uWireW*.5+.5) discard; }
  o=vec4(1.);
}`;

const BG_FRAG = `#version 300 es
precision highp float; in vec2 vUv; layout(location=0) out vec4 oC; layout(location=1) out vec4 oG;
uniform float uBgMode,uAspect,uPack,uFar,uDirect,uExpo; uniform vec3 uBg1,uBg2; uniform sampler2D uPic;
void main(){
  vec3 c=uBg1;
  if(uBgMode>.5&&uBgMode<1.5){ float r=length((vUv-vec2(.5,.42))*vec2(uAspect,1.)); c=mix(uBg2,uBg1,smoothstep(0.,1.,r*.95)); }
  else if(uBgMode>1.5) c=texture(uPic,vUv).rgb*.85;
  oC=vec4(c,1.); oG=uPack>.5?vec4(1.,0.,0.,0.):vec4(uFar,0.,0.,0.);
}`;

// ---------------------------------------------------------------- default camera and lights
// How far back a camera aimed at the middle of box b stands to see all of it from every one of these directions
// (degrees round, and degrees down from above), through a lens fov degrees from top to bottom, on a picture this
// many times as wide as it is tall: each corner of the box is taken into the camera's frame and kept inside it.
export function fitDistance(b, yaws, pitchDeg, fov, aspect) {
  const tv = Math.tan((fov * Math.PI) / 360),
    th = tv * aspect,
    pitch = (pitchDeg * Math.PI) / 180,
    cp = Math.cos(pitch),
    sp = Math.sin(pitch);
  const hx = (b.hi[0] - b.lo[0]) / 2,
    hy = (b.hi[1] - b.lo[1]) / 2,
    hz = (b.hi[2] - b.lo[2]) / 2;
  let dist = 0;
  for (const yd of yaws) {
    const y0 = (yd * Math.PI) / 180,
      sy = Math.sin(y0),
      cy = Math.cos(y0);
    for (let i = 0; i < 8; i++) {
      const x = i & 1 ? hx : -hx,
        y = i & 2 ? hy : -hy,
        z = i & 4 ? hz : -hz;
      // into the camera's frame: right, up, and towards the camera
      const rx = x * cy - z * sy,
        f = x * sy + z * cy,
        ry = y * cp - f * sp,
        rz = y * sp + f * cp;
      dist = Math.max(dist, rz + Math.abs(rx) / th, rz + Math.abs(ry) / tv);
    }
  }
  // a ball round everything sometimes fits closer than the box does; on a tall screen it is the narrow side that counts
  return Math.min(dist, (b.r / Math.sin(Math.atan(Math.min(tv, th)))) * 1.05) * 1.12 + 0.2;
}
// sixteen ways round, for a camera that circles
export const ALL_ROUND = Array.from({ length: 16 }, (_, k) => (k / 16) * 360);
// With no Camera node: circle the scene slowly, standing just far enough back that the whole box round
// it stays in the frame from every side (so the framing doesn't breathe as it turns), at this screen shape.
// A flat picture has nothing to show edge-on, so round one it swings from side to side instead.
export function defaultCam(b, t, turn = 1, aspect = 16 / 9, flat = false) {
  const fov = 38,
    pitch = (20 * Math.PI) / 180,
    cp = Math.cos(pitch),
    sp = Math.sin(pitch),
    dist = fitDistance(b, ALL_ROUND, 20, fov, aspect);
  const yaw = ((flat ? 36 * Math.sin(0.6 + t * 0.28 * turn) : 30 + t * 10 * turn) * Math.PI) / 180;
  return {
    eye: [b.c[0] + Math.sin(yaw) * cp * dist, b.c[1] + sp * dist, b.c[2] + Math.cos(yaw) * cp * dist],
    target: b.c.slice(),
    up: [0, 1, 0],
    fov,
  };
}
const isFlat = L => {
  const M = L.filter(it => it.mesh);
  return M.length > 0 && M.every(it => it.tiled || it.mesh.card);
};
const dirFrom = (turn, height) => {
  const a = (turn * Math.PI) / 180,
    h = (height * Math.PI) / 180;
  return [Math.sin(a) * Math.cos(h), Math.sin(h), Math.cos(a) * Math.cos(h)];
};
export function defaultLights() {
  return [
    { kind: 0, col: [2.2, 2.08, 1.92], dir: dirFrom(-35, 48), shadow: true, shSoft: 0.4 },
    { kind: 0, col: [0.3, 0.36, 0.48], dir: dirFrom(120, 20), shadow: false },
    { kind: 0, col: [0.7, 0.85, 1.2], dir: dirFrom(170, 30), shadow: false },
  ];
}

// ---------------------------------------------------------------- drawing
// Every sampler of the main program gets its own fixed unit on every draw. Left to the engine's
// helper, a sampler the call didn't name kept unit 0, where the shadow map's depth texture sat, and
// WebGL refuses a draw in which two textures of different kinds share a unit.
function samplers(e, p, tex, o, SM, behind) {
  const gl = e.gl;
  [
    ['uTex', tex || e.black],
    ['uEnv', o.env || e.black],
    ['uShadow', SM.tex],
    ['uPic', o.pic || e.black],
    ['uScene', behind || e.black],
  ].forEach(([k, t], i) => {
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, t);
    const l = e.loc(p, k);
    if (l !== null) gl.uniform1i(l, i);
  });
}

// o: { quick: true for a node's preview (straight into c.out, no shadows or finishing), or the Render node's
//      own settings: bg, bg2, bgmode, floor, floorc, grid, fog, expo, amb, refl, envmode, sharp, shadows, soft, show,
//      plus orbit = { dy, dp, zm } from dragging on the output }
export function drawScene(c, scene, o) {
  const e = c.eng,
    gl = e.gl,
    out = c.out,
    t = c.t,
    s = c.state,
    quick = !!o.quick;
  // A very big set of parts (an Axiom machine) is drawn afresh in a node's own little preview only a few times a
  // second: a dozen nodes each redrawing thousands of parts every frame would leave no time for the picture itself.
  if (quick && c.app?.graph?.viewId !== c.node?.id && scene.items.some(it => it.ax)) {
    if (s.lastPreview === out && (s.previews = (s.previews | 0) + 1) % 10) return true;
    s.lastPreview = out;
  }
  sweep(e);
  // curves become thin tubes
  const items = [];
  for (const it of scene.items) {
    if (it.mesh || it.labels) items.push(it);
    else if (it.curve) {
      const m = curveMesh(it.curve, it.mat?.lw ?? 0.015);
      if (m) items.push({ ...it, mesh: m, curve: null });
    }
  }
  // Smoke and fire (Smoke 3D) come as boxes: framed like any object, but marched through by a ray after the
  // solids instead of drawn as surfaces, and casting no shadow.
  // Lines of light and number labels (beams.js) go over the solids too.
  const vols = items.filter(it => it.vol),
    beams = items.filter(it => it.beam || it.labels),
    solids = vols.length || beams.length ? items.filter(it => !it.vol && !it.beam && !it.labels) : items;
  // A helper drawn only in a node's own preview (an effector's field) is left out of the framing, so the view
  // does not breathe as the field sweeps out past the clones and back.
  const b = sceneBounds(items.some(it => it.noFrame) ? items.filter(it => !it.noFrame) : items);
  // camera
  const cam = scene.cam || defaultCam(b, t, quick ? 1 : (o.turn ?? 1), out.w / out.h, isFlat(scene.items));
  let eye = cam.eye,
    tgt = cam.target;
  if (o.orbit) {
    const d = [eye[0] - tgt[0], eye[1] - tgt[1], eye[2] - tgt[2]];
    let r = Math.hypot(...d),
      yaw = Math.atan2(d[0], d[2]),
      pit = Math.asin(Math.max(-1, Math.min(1, d[1] / (r || 1))));
    yaw += o.orbit.dy;
    pit = Math.max(-1.45, Math.min(1.45, pit + o.orbit.dp));
    r /= o.orbit.zm || 1;
    eye = [tgt[0] + Math.sin(yaw) * Math.cos(pit) * r, tgt[1] + Math.sin(pit) * r, tgt[2] + Math.cos(yaw) * Math.cos(pit) * r];
  }
  const dist = Math.hypot(eye[0] - tgt[0], eye[1] - tgt[1], eye[2] - tgt[2]);
  const a = out.w / out.h;
  // A Camera node's lens is how much it takes in across the narrow side of the screen, so a project framed on
  // a wide screen keeps its framing on a tall phone instead of cutting off the sides.
  let fov = ((cam.fov || 40) * Math.PI) / 180;
  if (scene.cam && a < 1) fov = Math.min(2.8, 2 * Math.atan(Math.tan(fov / 2) / a));
  const near = Math.max(0.01, (dist - b.r * 2) * 0.3, dist * 0.01),
    far = dist + b.r * 6 + 30;
  const view = lookAt(eye, tgt, cam.up || [0, 1, 0]),
    VP = mul4(perspective(fov, a, near, far), view);
  const fwd = [-view[2], -view[6], -view[10]],
    right = [view[0], view[4], view[8]],
    upv = [view[1], view[5], view[9]];
  // lights: up to four direct lights, a fire's own flickering light after the scene's; sky lights add to the
  // ambient instead
  const all = scene.lights.length ? scene.lights : defaultLights();
  const own = all.filter(l => l.kind !== 3),
    direct = [...own, ...(vols.length ? fireLights(vols, 4 - Math.min(4, own.length)) : [])].slice(0, 4);
  let sky = [0.62, 0.7, 0.85],
    gnd = [0.2, 0.18, 0.17],
    amb = o.amb ?? 0.45;
  const skies = all.filter(l => l.kind === 3);
  if (skies.length) {
    sky = [0, 0, 0];
    gnd = [0, 0, 0];
    amb = 1;
    for (const l of skies)
      for (let k = 0; k < 3; k++) {
        sky[k] += l.col[k];
        gnd[k] += l.col[k] * 0.35;
      }
  }
  // shadows from the first light that casts them
  const floorY = b.lo[1] - b.r * 0.002;
  const shI = quick || o.shadows === false ? -1 : direct.findIndex(l => l.shadow && l.kind !== 3);
  const shL = shI >= 0 ? direct[shI] : null;
  let LVP = I4(),
    SM = null;
  const R = b.r * 1.25 + (o.floor ? b.r * 0.6 : 0);
  if (shL) {
    if (shL.kind === 0) {
      const L = shL.dir,
        lv = lookAt(
          [b.c[0] + L[0] * R * 3, b.c[1] + L[1] * R * 3, b.c[2] + L[2] * R * 3],
          b.c,
          Math.abs(L[1]) > 0.99 ? [0, 0, 1] : [0, 1, 0],
        );
      LVP = mul4(ortho(-R, R, -R, R, 0.05, R * 6), lv);
    } else {
      const lv = lookAt(shL.pos, b.c, [0, 1, 0]),
        ld = Math.hypot(shL.pos[0] - b.c[0], shL.pos[1] - b.c[1], shL.pos[2] - b.c[2]);
      const cone = shL.kind === 2 ? Math.min(2.6, Math.acos(Math.max(-1, Math.min(1, shL.cone))) * 2.2) : 1.9;
      LVP = mul4(perspective(cone, 1, Math.max(0.02, ld - R * 2), ld + R * 2), lv);
    }
  }
  // always a real depth picture bound to the shadow sampler, even a tiny one when nothing casts shadows
  SM = shadowTarget(e, s, shL ? 2048 : 16);
  const pm = e.program('geo3d:main', { vert: VERT, frag: FRAG });
  if (!pm) return false;
  const matOf = it => it.mat || DEFAULT_MAT;
  const modeOf = m => (m.kind === 5 ? 1 : m.kind === 6 ? 2 : 0);
  // A live picture on an object (a Material's picture port) is nearly always shown smaller than it is
  // made: give it its smaller copies for this frame, so it shrinks smoothly instead of sparkling.
  for (const t of new Set(solids.map(it => it.mat?.live && it.mat.tex).filter(Boolean))) {
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  }

  // draw every item with program p (main or shadow)
  const isGlass = it => matOf(it).kind === 1;
  const drawItems = (p, shadowPass, list = solids, behind = null) => {
    for (const it of list) {
      const m = matOf(it),
        mode = modeOf(m);
      if (shadowPass && mode === 2) continue;
      const geo = mode === 1 ? wireGPU(gl, it.mesh) : meshGPU(gl, it.mesh);
      const u = { uInst: it.inst ? 1 : 0, uMode: mode, uWireW: (m.wire ?? 1.5) * (out.h / 720), uPt: m.pt ?? 2 };
      if (!shadowPass)
        Object.assign(u, {
          uKind: m.kind ?? 0,
          uCol: m.col || [0.85, 0.85, 0.9],
          uRough: m.rough ?? 0.4,
          uMetal: m.metal ?? 0,
          uEmit: m.emit ?? 0,
          uTexOn: m.tex ? 1 : 0,
          uBack: m.back === false ? 0 : 1,
        });
      e.setUniforms(p, u, {});
      if (!shadowPass) samplers(e, p, m.tex, o, SM, behind);
      setMat(e, p, 'uM', it.xf);
      gl.bindVertexArray(geo.vao);
      let count = 0;
      if (it.inst) {
        count = it.inst.length / 16;
        const ib = instGPU(gl, it.inst, it.slot && it.slot + ':i');
        gl.bindBuffer(gl.ARRAY_BUFFER, ib.b);
        for (let k = 0; k < 4; k++) {
          gl.enableVertexAttribArray(5 + k);
          gl.vertexAttribPointer(5 + k, 4, gl.FLOAT, false, 64, k * 16);
          gl.vertexAttribDivisor(5 + k, 1);
        }
        if (it.icol) {
          const cb = instGPU(gl, it.icol, it.slot && it.slot + ':c');
          gl.bindBuffer(gl.ARRAY_BUFFER, cb.b);
          gl.enableVertexAttribArray(9);
          gl.vertexAttribPointer(9, 3, gl.FLOAT, false, 0, 0);
          gl.vertexAttribDivisor(9, 1);
        } else {
          gl.disableVertexAttribArray(9);
          gl.vertexAttrib3f(9, 1, 1, 1);
        }
        // how much each copy lights itself (clones only)
        if (it.iglow) {
          const gb = instGPU(gl, it.iglow, it.slot && it.slot + ':g');
          gl.bindBuffer(gl.ARRAY_BUFFER, gb.b);
          gl.enableVertexAttribArray(10);
          gl.vertexAttribPointer(10, 1, gl.FLOAT, false, 0, 0);
          gl.vertexAttribDivisor(10, 1);
        } else {
          gl.disableVertexAttribArray(10);
          gl.vertexAttrib1f(10, 0);
        }
      }
      const open = mode !== 0 || it.mesh.open;
      if (open) gl.disable(gl.CULL_FACE);
      else (gl.enable(gl.CULL_FACE), gl.cullFace(shadowPass ? gl.FRONT : gl.BACK));
      if (mode === 2) it.inst ? gl.drawArraysInstanced(gl.POINTS, 0, geo.n, count) : gl.drawArrays(gl.POINTS, 0, geo.n);
      else if (mode === 1) it.inst ? gl.drawArraysInstanced(gl.TRIANGLES, 0, geo.count, count) : gl.drawArrays(gl.TRIANGLES, 0, geo.count);
      else
        it.inst
          ? gl.drawElementsInstanced(gl.TRIANGLES, geo.count, gl.UNSIGNED_INT, 0, count)
          : gl.drawElements(gl.TRIANGLES, geo.count, gl.UNSIGNED_INT, 0);
      if (it.inst) for (let k = 5; k <= 10; k++) (gl.vertexAttribDivisor(k, 0), gl.disableVertexAttribArray(k));
      gl.bindVertexArray(null);
    }
    gl.disable(gl.CULL_FACE);
  };

  // 1. shadow map
  if (shL) {
    const sp = e.program('geo3d:shadow', { vert: VERT, frag: SHADOW_FRAG });
    if (sp) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, SM.fbo);
      gl.viewport(0, 0, SM.size, SM.size);
      gl.disable(gl.SCISSOR_TEST);
      gl.disable(gl.BLEND);
      gl.clearDepth(1);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LESS);
      gl.useProgram(sp.prog);
      setMat(e, sp, 'uVP', LVP);
      e.setUniforms(sp, { uVH: SM.size }, {});
      drawItems(sp, true);
      gl.disable(gl.DEPTH_TEST);
    }
  }

  // 2. the scene
  let tg = null,
    W,
    H;
  if (quick) {
    e.aa(out, true);
    W = out.w;
    H = out.h;
  } else {
    const k = o.sharp ? 1.5 : 1;
    tg = sceneTargets(e, s, Math.round(out.w * k), Math.round(out.h * k));
    gl.bindFramebuffer(gl.FRAMEBUFFER, tg.fbo);
    W = tg.w;
    H = tg.h;
    gl.viewport(0, 0, W, H);
  }
  gl.disable(gl.SCISSOR_TEST);
  gl.disable(gl.BLEND);
  gl.disable(gl.DEPTH_TEST);
  gl.clearDepth(1);
  gl.clear(gl.DEPTH_BUFFER_BIT);
  const bg = hexRGB(o.bg || '#07080d'),
    bg2 = hexRGB(o.bg2 || '#1c2333'),
    bgmode = quick ? 1 : (o.bgmode ?? 1);
  const bp = e.program('geo3d:bg', { frag: BG_FRAG });
  if (bp) {
    gl.useProgram(bp.prog);
    e.setUniforms(bp, { uBgMode: bgmode, uAspect: a, uPack: tg?.pack ? 1 : 0, uFar: far, uBg1: bg, uBg2: bg2 }, { uPic: o.pic || e.black });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LESS);
  gl.useProgram(pm.prog);
  const U = {
    uEye: eye,
    uFwd: fwd,
    uRight: right,
    uUpV: upv,
    uNL: direct.length,
    uSky: sky,
    uGnd: gnd,
    uAmb: amb,
    uRefl: o.refl ?? 1,
    uEnvMode: o.env ? 1 : 0,
    uShadowOn: shL ? 1 : 0,
    uSoft: shL?.shSoft ?? o.soft ?? 0.4,
    uShSize: SM ? SM.size : 1,
    uBias: 0.004 / Math.max(0.5, R),
    uFog: o.fog ?? 0,
    uPack: tg?.pack ? 1 : 0,
    uDirect: quick ? 1 : 0,
    uExpo: o.expo ?? 1,
    uFloor: 0,
    uFloorR: R * 4,
    uGridOn: o.grid ? 1 : 0,
    uFloorC0: hexRGB(o.floorc || '#0b0c10'),
    uGridC: hexRGB(o.gridc || '#5a6680'),
    uFloorXZ: [b.c[0], b.c[2]],
    uBgMode: bgmode,
    uAspect: a,
    uBg1: bg,
    uBg2: bg2,
    uVPs: [W, H],
    uVH: H,
  };
  direct.forEach((l, i) => {
    U[`uLP[${i}]`] = l.kind === 0 ? [...l.dir, 0] : [...l.pos, l.kind];
    U[`uLC[${i}]`] = l.col;
    U[`uLD[${i}]`] = [...(l.dir || [0, -1, 0]), l.cone ?? -1];
    U[`uLX[${i}]`] = [l.inner ?? 1, l.range ?? 6, i === shI ? 1 : 0, 0];
  });
  e.setUniforms(pm, U, {});
  setMat(e, pm, 'uVP', VP);
  setMat(e, pm, 'uLVP', LVP);
  if (o.floor && !quick) {
    const fm = meshGPU(gl, FLOOR);
    e.setUniforms(pm, { uFloor: 1, uInst: 0 }, {});
    samplers(e, pm, null, o, SM);
    setMat(e, pm, 'uM', compose([b.c[0], floorY, b.c[2]], [0, 0, 0], [R * 4, 1, R * 4]));
    gl.bindVertexArray(fm.vao);
    gl.drawElements(gl.TRIANGLES, fm.count, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(null);
    e.setUniforms(pm, { uFloor: 0 }, {});
  }
  // Glass goes last, so it can show what stands behind it, bent: everything else is drawn, the picture
  // so far copied aside, and the glass drawn sampling that copy through its own surface.
  const glass = solids.filter(isGlass);
  drawItems(pm, false, glass.length ? solids.filter(it => !isGlass(it)) : solids);
  // smoke over the solids, before the glass, so the glass shows the smoke behind it
  if (vols.length) {
    drawVolumes(e, s, vols, {
      VP,
      eye,
      fwd,
      light: direct.find(l => !l.fire) || null,
      sky: sky.map((v, k) => (gnd[k] + (v - gnd[k]) * 0.65) * amb),
      expo: o.expo ?? 1,
      tg,
      W,
      H,
      quick,
      out,
      t,
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, quick ? (out.msActive ? out.ms.fbo : out.fbo) : tg.fbo);
    gl.viewport(0, 0, W, H);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.useProgram(pm.prog);
  }
  if (beams.length) {
    drawBeams(e, beams, { VP, eye, fwd, dist, expo: o.expo ?? 1, tg, W, H, quick, out, inst: instGPU });
    gl.bindFramebuffer(gl.FRAMEBUFFER, quick ? (out.msActive ? out.ms.fbo : out.fbo) : tg.fbo);
    gl.viewport(0, 0, W, H);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.useProgram(pm.prog);
  }
  if (glass.length) {
    let behind = null;
    if (!quick) {
      s.behind = s.behind && s.behind.w === W && s.behind.h === H ? s.behind : (s.behind && e.free(s.behind), e.rt(W, H));
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, tg.fbo);
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, s.behind.fbo);
      gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, tg.fbo);
      gl.viewport(0, 0, W, H);
      behind = s.behind.tex;
    }
    e.setUniforms(pm, { uSceneOn: behind ? 1 : 0 }, {});
    drawItems(pm, false, glass, behind);
  }
  gl.disable(gl.DEPTH_TEST);

  if (quick) {
    e.aaDone(out);
    return true;
  }
  // 3. finishing: contact shadows, depth blur, glow, film tone; or one of the raw passes
  const show = o.show | 0;
  if (show === 0) finishScene(c, s, tg, { uTanF: Math.tan(fov / 2), ...(o.autofocus ? { p_focus: dist } : {}) });
  else
    c.run(
      'gpass',
      c.out,
      { uPack: tg.pack ? 1 : 0, uFar: far, uShow: show, uNear: Math.max(0.01, dist - b.r * 1.5), uSpan: b.r * 3 },
      { uG: tg.gb, uCol: tg.col },
    );
  return true;
}

// raw passes: how far away each pixel is, or which way its surface faces
export const GPASS = `
uniform sampler2D uG,uCol; uniform float uPack,uFar,uShow,uNear,uSpan;
void main(){ vec4 g=texture(uG,vUv); float d=uPack>.5?(g.r+g.g/255.)*48.:g.r;
  if(uShow<1.5){ float v=d>=uFar*.99?0.:1.-clamp((d-uNear)/max(uSpan,.01),0.,1.); fragColor=vec4(vec3(v),1.); return; }
  vec3 n=uPack>.5?vec3(.5,.5,1.):vec3(g.g,g.b,sqrt(max(0.,1.-g.g*g.g-g.b*g.b)));
  fragColor=vec4(d>=uFar*.99?vec3(0.):n*.5+.5,1.); }`;

export const DEFAULT_MAT = { kind: 0, col: [0.85, 0.86, 0.9], rough: 0.35, metal: 0, emit: 0 };
