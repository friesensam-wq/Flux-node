// Smoke and fire in a 3D scene: Render 3D's side of Smoke 3D.
//
// A volume is an ordinary mesh item, a box, so every tool that moves, copies, merges or frames objects carries it
// along, and it also holds `vol`: a block of smoke worked out by Smoke 3D on the graphics chip. The block is a 3D
// grid of N cells along each side, laid out as tiles in a 2D texture (cell i, j of slice k is pixel i, j of tile k,
// tiles in rows of T), holding in each cell how much smoke there is (r), how hot it is (g) and how much fuel is
// left (b). Render 3D leaves the box out of its solid passes and instead marches a ray through it for every pixel
// it covers: smoke lit by the scene's first light, shading itself where it is thick, and flame glowing by its heat.
// The ray stops at whatever solid is in front, so a thing standing in the smoke shows through it and a thing in
// front of the smoke hides it.
//
// Flame is drawn the way fire looks: its colour and brightness are those of something glowing at its temperature
// (deep red at the edges, orange, then yellow-white and far brighter in the hottest middle), with a crisp edge, and
// with detail far finer than the grid, from noise carried along by the smoke's own motion, so it burns in licking
// tongues. A fire also lights its own smoke, and Render 3D turns it into a flickering light for everything round it.
import { setMat } from '../r3d.js';
import { mul } from './core.js';

// Reading the grid in a shader: which cell a pixel of the tiled texture holds, one cell's value, and a smooth
// value anywhere (in cells, with cell centres at i + 0.5), blended within a slice by the texture unit and between
// slices by hand. Kept half a cell inside the tile's edge, so the blending never reaches into the next tile.
export const GRID_GLSL = `
uniform float uN,uT;
ivec3 cellOf(vec2 fc){ ivec2 p=ivec2(fc); int N=int(uN),T=int(uT); ivec2 tl=p/N; int k=tl.y*T+tl.x; return k<N?ivec3(p-tl*N,k):ivec3(-1); }
ivec2 texOf(ivec3 c){ int N=int(uN),T=int(uT); c=clamp(c,ivec3(0),ivec3(N-1)); return ivec2(c.x+(c.z%T)*N,c.y+(c.z/T)*N); }
vec4 at(sampler2D s,ivec3 c){ return texelFetch(s,texOf(c),0); }
vec4 samp(sampler2D s,vec3 p){
  float N=uN,T=uT; p=clamp(p,vec3(.5),vec3(N-.5));
  float z=p.z-.5, z0=floor(z), f=z-z0, z1=min(z0+1.,N-1.);
  vec2 a=(vec2(mod(z0,T),floor(z0/T))*N+p.xy)/(T*N), b=(vec2(mod(z1,T),floor(z1/T))*N+p.xy)/(T*N);
  return mix(texture(s,a),texture(s,b),f);
}`;

// How much light gets through to each cell from the light, worked out once a frame for the whole block, so the
// ray through it reads one value for its shadow instead of marching towards the light at every step.
const LIGHT_FRAG = `#version 300 es
precision highp float; precision highp sampler2D;
out vec4 o; uniform sampler2D uS; uniform vec3 uLd; uniform float uStep,uK;
${GRID_GLSL}
void main(){ ivec3 c=cellOf(gl_FragCoord.xy); if(c.x<0){ o=vec4(1.); return; }
  vec3 p=vec3(c)+.5; float tau=0.;
  for(int i=1;i<=24;i++){ vec3 q=p+uLd*(float(i)*uStep);
    if(any(lessThan(q,vec3(0.)))||any(greaterThan(q,vec3(uN)))) break;
    tau+=samp(uS,q).r; }
  o=vec4(exp(-tau*uStep*uK),0.,0.,1.); }`;

// The box, made from the vertex number alone (no buffers): 12 triangles wound outwards.
const VOL_VERT = `#version 300 es
precision highp float;
uniform mat4 uVP,uM; uniform vec3 uLo,uHi; out vec3 vW;
const int IDX[36]=int[36](0,2,1,1,2,3, 4,5,6,5,7,6, 0,1,4,1,5,4, 2,6,3,3,6,7, 0,4,2,2,4,6, 1,3,5,3,7,5);
void main(){ int i=IDX[gl_VertexID]; vec3 q=vec3(float(i&1),float((i>>1)&1),float((i>>2)&1));
  vec4 w=uM*vec4(mix(uLo,uHi,q),1.); vW=w.xyz; gl_Position=uVP*w; }`;

const VOL_FRAG = `#version 300 es
precision highp float; precision highp sampler2D; precision highp sampler3D;
in vec3 vW; out vec4 o;
uniform mat4 uMi; uniform vec3 uEye,uFwd,uLo,uHi,uCol,uLC,uLdW,uSky,uF0,uF1,uF2,uGP,uGC; uniform vec4 uLPos;
uniform sampler2D uS,uL,uG,uU; uniform sampler3D uNz;
uniform float uFull,uPack,uDens,uGlow,uShade,uDirect,uExpo,uSeed,uLRg,uTime,uGR,uMode,uFine; uniform vec2 uVPs;
${GRID_GLSL}
float dep(vec2 uv){ vec4 g=texture(uG,uv); return uPack>.5?(g.r+g.g/255.)*48.:g.r; }
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
float hash(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233))+uSeed)*43758.5453); }
// the colour of something glowing at K kelvin (Planck's curve, in Krystek's fit), at a brightness of one
vec3 bb(float K){
  float u=(.860117757+1.54118254e-4*K+1.28641212e-7*K*K)/(1.+8.42420235e-4*K+7.08145163e-7*K*K),
    v=(.317398726+4.22806245e-5*K+4.20481691e-8*K*K)/(1.-2.89741816e-5*K+1.61456053e-7*K*K),
    d=2.*u-8.*v+4., x=3.*u/d, y=2.*v/d;
  return max(mat3(3.2404542,-.969266,.0556434,-1.5371385,1.8760108,-.2040259,-.4985314,.041556,1.0572252)*vec3(x/y,1.,(1.-x-y)/y),0.);
}
// Detail finer than the grid: noise carried along by the smoke's own motion, in two layers that each start
// afresh every half second while the other is at full strength, stretched upwards the way flame is.
vec4 detail(vec3 p){
  vec3 v=samp(uU,p).xyz;
  float a=fract(uTime*2.), b=fract(uTime*2.+.5), wa=1.-abs(2.*a-1.);
  vec3 sq=vec3(1.,.5,1.)/30., qa=(p-v*a*.5)*sq+vec3(.37,.71,.13)*floor(uTime*2.), qb=(p-v*b*.5)*sq+vec3(.59,.23,.87)*floor(uTime*2.+.5);
  vec4 na=texture(uNz,qa)*.62+texture(uNz,qa*2.37+.31)*.38, nb=texture(uNz,qb)*.62+texture(uNz,qb*2.37+.31)*.38;
  // two layers half and half are flatter than either: stretched back, so the detail never seems to breathe
  return .5+(mix(nb,na,wa)-.5)/sqrt(wa*wa+(1.-wa)*(1.-wa));
}
// What a bit of flame gives out, by its heat h and the fuel still burning there. Fire glows by its temperature,
// barely at all at the edge, many times brighter in the middle, with a little blue where fuel meets the air; the
// other flames run through their own three colours.
vec3 flame(float h,float fu){
  float x=clamp((h-.16)/1.9,0.,1.3), on=smoothstep(.1,.3,h);
  if(uMode<.5){ float K=1150.+1350.*x;
    return (bb(K)*pow(K/1700.,5.)*.9+vec3(.04,.12,1.)*smoothstep(.1,.6,fu)*(1.-smoothstep(0.,.25,x))*.1)*on; }
  vec3 c=x<.5?mix(uF0,uF1,x*2.):mix(uF1,uF2,min(1.,x*2.-1.));
  return c*(.5+1.5*x)*on;
}
void main(){
  vec3 rd=normalize(vW-uEye);
  // the same ray in the box's own space: t runs the same along both
  vec3 ro=(uMi*vec4(uEye,1.)).xyz, rl=(uMi*vec4(rd,0.)).xyz;
  vec3 iv=1./rl, ta=(uLo-ro)*iv, tb=(uHi-ro)*iv, tn=min(ta,tb), tf=max(ta,tb);
  float t0=max(max(tn.x,tn.y),max(tn.z,0.)), t1=min(tf.x,min(tf.y,tf.z));
  // stop at the solid in front
  if(uFull>.5) t1=min(t1,dep(gl_FragCoord.xy/uVPs)/max(dot(rd,uFwd),1e-3));
  if(t1<=t0) discard;
  vec3 ext=uHi-uLo; float size=max(ext.x,max(ext.y,ext.z)), ll=length(rl);
  // steps of about four fifths of a cell, twice that through empty air
  float dt=.8*size/uN/ll, k=uDens*6./size, ke=uGlow*6./size;
  // light scatters mostly onwards, so smoke between you and the light glows
  float cs=dot(rd,uLdW), hg=(1.-.1225)/pow(1.1225-.7*cs,1.5), ph=.45+.55*hg;
  vec3 acc=vec3(0.); float Tr=1., t=t0+dt*hash(gl_FragCoord.xy);
  for(int i=0;i<200;i++){ if(t>=t1) break;
    vec3 pc=(ro+rl*t-uLo)/ext*uN;
    vec4 s=samp(uS,pc);
    // it thins out as it leaves through the open sides and top, instead of stopping at a wall
    float fe=smoothstep(0.,uN*.1,min(min(pc.x,uN-pc.x),min(pc.z,uN-pc.z)))*smoothstep(0.,uN*.25,uN-pc.y);
    s.rg*=fe;
    if(s.r+s.g<.003){ t+=dt*2.; continue; }
    float h=min(dt,t1-t), dl=h*ll;
    vec3 c=vec3(0.);
    if(uGlow>0.&&s.g>.02){
      // where it burns: the heat and smoke read a little off to the side, and thinned or thickened, by the detail
      vec4 n=detail(pc), s2=samp(uS,pc+(n.xyz-.5)*7.)*fe;
      float m=clamp(.5+(n.w-.5)*5.,0.,1.), hd=s2.g*(.25+1.5*m);
      // soot glows while it is in the flame, and only shows as smoke once it has cooled
      s.r=mix(s.r,s2.r*(.55+.9*m),.75)*(1.-.85*smoothstep(.25,1.2,hd));
      c=flame(hd,s2.b)*ke; }
    else if(uFine>.5&&s.r>.015){
      // smoke away from the flame: drawn out into wisps by the same detail, more gently
      vec4 n=detail(pc);
      s.r=samp(uS,pc+(n.xyz-.5)*5.).r*fe*(.4+1.2*clamp(.5+(n.w-.5)*4.,0.,1.)); }
    float sig=s.r*k;
    if(sig>0.){
      // a bulb's light falls off with distance, as it does on surfaces; the fire lights the smoke round it
      vec3 dw=uEye+rd*t-uLPos.xyz, dg=pc-uGP; float att=uLPos.w>.5?1./(1.+dot(dw,dw)/(uLRg*uLRg)):1.;
      c+=uCol*(uLC*att*pow(samp(uL,pc).r,uShade)*ph+uSky+uGC/(1.+dot(dg,dg)/(uGR*uGR)))*sig; }
    acc+=Tr*c*dl; Tr*=exp(-sig*dl);
    if(Tr<.01) break;
    t+=dt; }
  acc*=uExpo;
  if(uDirect>.5) acc=aces(acc);
  o=vec4(acc,1.-Tr);
}`;

// A small block of smooth noise (32 cells a side, four independent channels, repeating), made once: what the
// fine detail in flame is read from.
function noiseBlock(e) {
  if (e.volNoise) return e.volNoise;
  const gl = e.gl,
    n = 32,
    L = 8,
    sc = n / L;
  let seed = 9;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296) * 2 - 1;
  // a random direction at every corner of an 8 by 8 by 8 lattice, one lattice for each channel
  const G = new Float32Array(4 * L * L * L * 3);
  for (let i = 0; i < G.length; i += 3) {
    let x, y, z, d;
    do {
      x = rnd();
      y = rnd();
      z = rnd();
      d = x * x + y * y + z * z;
    } while (d > 1 || d < 0.01);
    d = Math.sqrt(d);
    G[i] = x / d;
    G[i + 1] = y / d;
    G[i + 2] = z / d;
  }
  const fade = t => t * t * t * (t * (t * 6 - 15) + 10),
    data = new Uint8Array(n * n * n * 4);
  for (let z = 0; z < n; z++)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const px = (x + 0.5) / sc,
          py = (y + 0.5) / sc,
          pz = (z + 0.5) / sc,
          x0 = Math.floor(px),
          y0 = Math.floor(py),
          z0 = Math.floor(pz),
          fx = px - x0,
          fy = py - y0,
          fz = pz - z0,
          u = fade(fx),
          v = fade(fy),
          w = fade(fz);
        for (let ch = 0; ch < 4; ch++) {
          let a = 0;
          for (let k = 0; k < 8; k++) {
            const i = k & 1,
              j = (k >> 1) & 1,
              l = k >> 2,
              g = ((((ch * L + ((z0 + l) % L)) * L + ((y0 + j) % L)) * L + ((x0 + i) % L)) * 3) | 0;
            a += (G[g] * (fx - i) + G[g + 1] * (fy - j) + G[g + 2] * (fz - l)) * (i ? u : 1 - u) * (j ? v : 1 - v) * (l ? w : 1 - w);
          }
          data[((z * n + y) * n + x) * 4 + ch] = Math.max(0, Math.min(255, Math.round(128 + a * 200)));
        }
      }
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_3D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, n, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  for (const wr of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, wr, gl.REPEAT);
  gl.bindTexture(gl.TEXTURE_3D, null);
  return (e.volNoise = tex);
}

// 4 by 4 inverse (column-major), for taking the camera's ray into a box's own space
export function inv4(m) {
  const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
  const b00 = a00 * a11 - a01 * a10,
    b01 = a00 * a12 - a02 * a10,
    b02 = a00 * a13 - a03 * a10,
    b03 = a01 * a12 - a02 * a11,
    b04 = a01 * a13 - a03 * a11,
    b05 = a02 * a13 - a03 * a12,
    b06 = a20 * a31 - a21 * a30,
    b07 = a20 * a32 - a22 * a30,
    b08 = a20 * a33 - a23 * a30,
    b09 = a21 * a32 - a22 * a31,
    b10 = a21 * a33 - a23 * a31,
    b11 = a22 * a33 - a23 * a32;
  const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det || !Number.isFinite(det)) return null;
  const d = 1 / det;
  return new Float32Array([
    (a11 * b11 - a12 * b10 + a13 * b09) * d,
    (a02 * b10 - a01 * b11 - a03 * b09) * d,
    (a31 * b05 - a32 * b04 + a33 * b03) * d,
    (a22 * b04 - a21 * b05 - a23 * b03) * d,
    (a12 * b08 - a10 * b11 - a13 * b07) * d,
    (a00 * b11 - a02 * b08 + a03 * b07) * d,
    (a32 * b02 - a30 * b05 - a33 * b01) * d,
    (a20 * b05 - a22 * b02 + a23 * b01) * d,
    (a10 * b10 - a11 * b08 + a13 * b06) * d,
    (a01 * b08 - a00 * b10 - a03 * b06) * d,
    (a30 * b04 - a31 * b02 + a33 * b00) * d,
    (a21 * b02 - a20 * b04 - a23 * b00) * d,
    (a11 * b07 - a10 * b09 - a12 * b06) * d,
    (a00 * b09 - a01 * b07 + a02 * b06) * d,
    (a31 * b01 - a30 * b03 - a32 * b00) * d,
    (a20 * b03 - a21 * b01 + a22 * b00) * d,
  ]);
}
const det3 = m => m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]);
const norm = v => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const dirIn = (m, v) => [
  m[0] * v[0] + m[4] * v[1] + m[8] * v[2],
  m[1] * v[0] + m[5] * v[1] + m[9] * v[2],
  m[2] * v[0] + m[6] * v[1] + m[10] * v[2],
];
const pointIn = (m, v) => {
  const d = dirIn(m, v);
  return [d[0] + m[12], d[1] + m[13], d[2] + m[14]];
};
// The colours of each kind of flame, from dull to hottest (Smoke 3D's Flame setting); the last kind is worked out
// from the smoke's own colour.
export const FLAMES = [
  [
    [0.9, 0.16, 0.02],
    [1.6, 0.62, 0.1],
    [2.2, 1.7, 0.85],
  ],
  [
    [0.05, 0.16, 0.9],
    [0.3, 0.75, 1.6],
    [1.5, 1.9, 2.2],
  ],
  [
    [0.6, 0.06, 0.9],
    [0.2, 1.5, 0.6],
    [1.6, 2.2, 1.6],
  ],
];
const flameOf = V => FLAMES[V.flame | 0] || [V.col.map(x => x * 0.6), V.col.map(x => x * 1.4), V.col.map(x => x * 2.2)];
// copies of one smoke drawn at most (each is a ray through every pixel it covers)
export const MAX_COPIES = 24;

// A frame buffer that draws into the scene's colour alone, so the ray can read the scene's depth meanwhile.
export function colourOnly(gl, tg) {
  if (tg.vfbo) return tg.vfbo;
  tg.vfbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, tg.vfbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tg.col, 0);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
  return tg.vfbo;
}

// The way towards the light from a point (a sun shines the same way everywhere).
const towardLight = (l, p) => (!l ? [0, 1, 0] : l.kind === 0 ? norm(l.dir) : norm([l.pos[0] - p[0], l.pos[1] - p[1], l.pos[2] - p[2]]));

// Draw every volume of the scene over what is drawn so far. v: { VP, eye, fwd, light (the first direct light or
// null), sky (the ambient colour), expo, tg (the scene's targets, or null in a quick preview), W, H, quick, out, t }.
// Leaves the frame buffer, program and blending changed: the caller sets its own back. Render 3D keeps, in s.volL,
// the light worked out for each block of smoke it draws (r3d.js frees them with the rest).
export function drawVolumes(e, s, vols, v) {
  const gl = e.gl,
    lp = e.program('geo3d:vollight', LIGHT_FRAG),
    vp = e.program('geo3d:vol', { vert: VOL_VERT, frag: VOL_FRAG });
  if (!lp || !vp) return;
  gl.bindVertexArray(null);
  gl.disable(gl.CULL_FACE);
  s.volL ||= new Map();
  const lit = new Map(),
    jobs = [];
  let copies = 0;
  for (const it of vols) {
    const V = it.vol;
    if (!V || !V.S || !it.mesh?.bounds) continue;
    const N = V.N,
      lo = it.mesh.bounds.lo,
      hi = it.mesh.bounds.hi,
      ext = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]],
      mid = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
    if (!(ext[0] > 0 && ext[1] > 0 && ext[2] > 0)) continue;
    // where it stands: once, or once for every copy of it
    const places = [];
    if (it.inst)
      for (let i = 0; i < it.inst.length && copies < MAX_COPIES; i += 16, copies++) places.push(mul(it.xf, it.inst.subarray(i, i + 16)));
    else if (copies < MAX_COPIES) (places.push(it.xf), copies++);
    for (const M of places) {
      const Mi = inv4(M);
      if (!Mi) continue;
      const ld = towardLight(v.light, pointIn(M, mid));
      // 1. the light through the block, once for each block however often it is drawn (lit from where the first
      // copy stands)
      let L = lit.get(V.id);
      if (!L) {
        L = s.volL.get(V.id);
        const size = N * V.T;
        if (!L || L.w !== size) {
          if (L) e.free(L);
          L = e.rt(size, size);
          s.volL.set(V.id, L);
        }
        // into the box's own space, then into cells
        const dl = dirIn(Mi, ld),
          lc = norm([(dl[0] * N) / ext[0], (dl[1] * N) / ext[1], (dl[2] * N) / ext[2]]);
        e.pass(
          'geo3d:vollight',
          LIGHT_FRAG,
          L,
          { uN: N, uT: V.T, uLd: lc, uStep: Math.max(1.2, N / 20), uK: ((V.dens ?? 1) * 6) / N },
          { uS: V.S },
        );
        lit.set(V.id, L);
      }
      jobs.push({ M, Mi, V, L, lo, hi, N, ld });
    }
  }
  for (const [k, L] of s.volL)
    if (!lit.has(k)) {
      e.free(L);
      s.volL.delete(k);
    }
  if (!jobs.length) return;
  // 2. the rays, over the scene: from the far side of each box (so it works from inside the box too), stopping at
  // the depth of the scene; in a quick preview, which has no depth to read, from the near side, hidden by what is
  // in front of it
  gl.bindFramebuffer(gl.FRAMEBUFFER, v.quick ? (v.out.msActive ? v.out.ms.fbo : v.out.fbo) : colourOnly(gl, v.tg));
  gl.viewport(0, 0, v.W, v.H);
  gl.useProgram(vp.prog);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.depthMask(false);
  if (v.quick) {
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
  } else gl.disable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);
  const lc = v.light ? v.light.col : [0, 0, 0];
  const nz = noiseBlock(e);
  for (const { M, Mi, V, L, lo, hi, N, ld } of jobs) {
    const fl = flameOf(V),
      F = V.fire;
    // a mirrored placement turns the box inside out
    gl.cullFace(!v.quick !== det3(M) < 0 ? gl.FRONT : gl.BACK);
    setMat(e, vp, 'uVP', v.VP);
    setMat(e, vp, 'uM', M);
    setMat(e, vp, 'uMi', Mi);
    e.setUniforms(
      vp,
      {
        uLo: lo,
        uHi: hi,
        uEye: v.eye,
        uFwd: v.fwd,
        uN: N,
        uT: V.T,
        uCol: V.col,
        uLC: lc,
        uLdW: ld,
        uLPos: v.light && v.light.kind !== 0 ? [...v.light.pos, 1] : [0, 0, 0, 0],
        uLRg: Math.max(0.01, v.light?.range ?? 6),
        uSky: v.sky,
        uF0: fl[0],
        uF1: fl[1],
        uF2: fl[2],
        uDens: V.dens ?? 1,
        uGlow: V.glow ?? 1,
        uShade: V.shade ?? 1,
        uFull: v.quick ? 0 : 1,
        uPack: v.tg?.pack ? 1 : 0,
        uDirect: v.quick ? 1 : 0,
        uExpo: v.expo ?? 1,
        uVPs: [v.W, v.H],
        uSeed: (v.t * 7.31) % 100,
        uTime: V.time ?? v.t,
        uMode: (V.flame | 0) === 0 ? 0 : 1,
        uFine: V.fine === false ? 0 : 1,
        uGP: F ? F.at : [0, 0, 0],
        uGC: F ? F.col.map(x => x * F.self) : [0, 0, 0],
        uGR: F ? F.r : 1,
      },
      // the scene's depth, or (in a quick preview, which reads none) black, never the picture being drawn into
      { uS: V.S, uL: L.tex, uG: v.tg ? v.tg.gb : null, uU: V.U || null },
    );
    // the noise block is a 3D texture, which the engine's sampler list (flat pictures only) does not bind
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_3D, nz);
    gl.uniform1i(e.loc(vp, 'uNz'), 4);
    gl.drawArrays(gl.TRIANGLES, 0, 36);
  }
  gl.activeTexture(gl.TEXTURE4);
  gl.bindTexture(gl.TEXTURE_3D, null);
  gl.activeTexture(gl.TEXTURE0);
  gl.disable(gl.BLEND);
  gl.disable(gl.CULL_FACE);
  gl.depthMask(true);
}

// The flickering light a fire gives off, for every place the fire stands (Render 3D adds these after the scene's own
// lights). Each is a bulb at the heart of the flames, casting no shadow: a single shadow picture cannot see all
// round from inside the scene.
export function fireLights(vols, most = 4) {
  const out = [];
  for (const it of vols) {
    const F = it.vol?.fire;
    if (!F || !it.mesh?.bounds || out.length >= most) continue;
    const { lo, hi } = it.mesh.bounds,
      N = it.vol.N,
      local = [0, 1, 2].map(k => lo[k] + ((hi[k] - lo[k]) * F.at[k]) / N),
      places = it.inst
        ? Array.from({ length: Math.min(most, it.inst.length / 16) }, (_, k) => mul(it.xf, it.inst.subarray(k * 16, k * 16 + 16)))
        : [it.xf];
    for (const M of places) {
      if (out.length >= most) break;
      const s = Math.cbrt(Math.abs(det3(M))) || 1;
      out.push({
        kind: 1,
        fire: true,
        pos: pointIn(M, local),
        col: F.col,
        dir: [0, -1, 0],
        cone: -1,
        inner: 1,
        range: F.range * s,
        shadow: false,
      });
    }
  }
  return out;
}
