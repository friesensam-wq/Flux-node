// Particles: Shading (colour, size, turn) and Render (dots, trails, lines, 3D shapes, pictures, volumes) nodes.
import { R, S, C, B, G, W, hexRGB } from '../kit.js';
import { VIEW_PARAMS } from '../packs/wire-and-sparkle.js';
import { popDef, opDef } from './common.js';
import { inStream, drawPoints, clearTo, viewFrom, ownRT, particlePass, PW, CAM_GLSL_EXPORT, disposePop } from './core.js';

const SH = 'popshade',
  RN = 'poprender';

// ================================================================================================ Shading
const density = opDef({
  type: 'popdensity',
  label: 'Density',
  cat: SH,
  desc: 'Works out how crowded each particle is, by looking at a handful of others, and turns that into colour, brightness, size or custom data: dense cores glow, loners fade.',
  params: [
    G('Crowding'),
    R('rad', 'Neighbourhood size', 0.03, 1, 0.2),
    R('look', 'Others checked', 4, 32, 16, 1),
    S('to', 'Show it as', ['Colour from sparse to dense', 'Brightness', 'Size', 'Custom data 1'], 0),
    C('c0', 'Sparse colour', '#2a3cff'),
    C('c1', 'Dense colour', '#fff2c0'),
    R('gain', 'Strength', 0.1, 6, 1.5),
  ],
  body: `void op(inout Pt q){
  float n=0.; for(int i=0;i<32;i++){ if(float(i)>=p_look) break;
    float id=floor(h11(q.id*.0173+float(i)*2.113)*uCount); ivec2 ij=ivec2(int(mod(id,256.)),int(floor(id/256.)));
    vec4 P=texelFetch(sP,ij,0), V=texelFetch(sV,ij,0); if(V.w>0.&&P.w<V.w&&distance(P.xyz,q.p)<p_rad) n+=1.; }
  float d=clamp(n/p_look*p_gain*4.,0.,1.); int t=int(p_to+.5);
  if(t==0) q.c.rgb=mix(q.c.rgb,mix(p_c0,p_c1,d),q.k);
  else if(t==1) q.c.rgb*=mix(1.,.25+d*1.5,q.k);
  else if(t==2) q.a.w*=mix(1.,.4+d*1.6,q.k);
  else q.a.y=mix(q.a.y,d,q.k); }`,
});

const life = opDef({
  type: 'poplife',
  label: 'Life',
  cat: SH,
  desc: 'Changes colour, size and see-through over each particle’s life: born hot white, cooling to orange, ending as dark red smoke.',
  params: [
    G('Colour over life'),
    C('c0', 'When born', '#ffffff'),
    C('c1', 'Middle of life', '#ffa040'),
    C('c2', 'End of life', '#ff2050'),
    R('mid', 'Where the middle is', 0.05, 0.95, 0.35),
    R('mix', 'Colour amount', 0, 1, 1),
    G('Size and fade'),
    R('s0', 'Size when born', 0, 3, 1),
    R('s1', 'Size at the end', 0, 3, 0.3),
    R('a1', 'See-through at the end', 0, 1, 0.8),
  ],
  body: `void op(inout Pt q){
  float t=clamp(q.age/max(q.life,1e-4),0.,1.);
  vec3 c= t<p_mid? mix(p_c0,p_c1,t/p_mid) : mix(p_c1,p_c2,(t-p_mid)/(1.-p_mid));
  q.c.rgb=mix(q.c.rgb,c,p_mix*q.k);
  float base=q.a.w>0.?q.a.w:1.; q.a.w=base*mix(1.,mix(p_s0,p_s1,t),q.k);
  q.c.a*=mix(1.,1.-p_a1*t,q.k); }`,
});

const noiseShade = opDef({
  type: 'popnoise',
  label: 'Noise',
  cat: SH,
  desc: 'Patches of colour, brightness or size that drift through the particles, so a plain cloud gets texture and life.',
  params: [
    G('Noise'),
    S('to', 'Changes', ['Colour', 'Brightness', 'Size', 'Custom data 1'], 0),
    C('c0', 'Colour A', '#00e0ff'),
    C('c1', 'Colour B', '#ff2fa0'),
    R('scale', 'Patch size', 0.2, 10, 2),
    R('speed', 'Drift', 0, 3, 0.4),
    R('amount', 'Amount', 0, 1, 0.8),
  ],
  body: `void op(inout Pt q){
  float n=fbm3(q.p*p_scale+vec3(uTime*p_speed,0.,uTime*p_speed*.6))*.5+.5; n=smoothstep(.2,.8,n); int t=int(p_to+.5); float a=p_amount*q.k;
  if(t==0) q.c.rgb=mix(q.c.rgb,mix(p_c0,p_c1,n),a);
  else if(t==1) q.c.rgb*=mix(1.,n*2.,a);
  else if(t==2) q.a.w=(q.a.w>0.?q.a.w:1.)*mix(1.,.2+n*1.6,a);
  else q.a.y=mix(q.a.y,n,a); }`,
});

const velocity = opDef({
  type: 'popvel',
  label: 'Velocity',
  cat: SH,
  desc: 'Colours particles by how fast they move (slow cool, fast hot), or by which way they go as a rainbow. Can also make fast ones bigger.',
  params: [
    G('Speed'),
    S('mode', 'Colour by', ['Speed', 'Direction (rainbow)'], 0),
    C('c0', 'Slow', '#1b3cff'),
    C('c1', 'Fast', '#ffe9a0'),
    R('max', 'Fastest', 0.05, 5, 1),
    R('mix', 'Colour amount', 0, 1, 1),
    R('grow', 'Fast ones grow', 0, 3, 0),
  ],
  body: `void op(inout Pt q){
  float s=clamp(length(q.v)/p_max,0.,1.);
  vec3 c= p_mode<.5? mix(p_c0,p_c1,s) : hsv2rgb(vec3(atan(q.v.y,q.v.x)/TAU+.5,.8,.4+.6*s));
  q.c.rgb=mix(q.c.rgb,c,p_mix*q.k);
  float b=q.a.w>0.?q.a.w:1.; q.a.w=mix(b,b*(1.+p_grow*s),q.k); }`,
});

const colour = opDef({
  type: 'popcolor',
  label: 'Colour',
  cat: SH,
  desc: 'Sets the colour of particles: one colour, a random pick from a palette of three, a rainbow, by height, by group, or a tint over the colour they already have.',
  params: [
    G('Colour'),
    S('mode', 'Colour', ['One colour', 'Random from three colours', 'Rainbow', 'By height', 'By group (A, B, neither)', 'Tint'], 1),
    C('c0', 'Colour 1', '#ff3a8c'),
    C('c1', 'Colour 2', '#3fe0ff'),
    C('c2', 'Colour 3', '#ffd24a'),
    R('amount', 'Amount', 0, 1, 1),
    R('bright', 'Brightness', 0, 3, 1),
    R('hspeed', 'Rainbow speed', -2, 2, 0.1),
  ],
  body: `void op(inout Pt q){
  int m=int(p_mode+.5); vec3 c=q.c.rgb; float r=h11(q.seed*23.1+.5); float g=floor(q.a.x+.0001);
  if(m==0) c=p_c0;
  else if(m==1) c= r<.333? p_c0 : r<.666? p_c1 : p_c2;
  else if(m==2) c=hsv2rgb(vec3(fract(q.seed+uTime*p_hspeed),.75,1.));
  else if(m==3){ float h=clamp(q.p.y*.5+.5,0.,1.); c= h<.5? mix(p_c0,p_c1,h*2.) : mix(p_c1,p_c2,h*2.-1.); }
  else if(m==4) c= mod(g,2.)>.5? p_c0 : mod(floor(g/2.),2.)>.5? p_c1 : p_c2;
  else c=q.c.rgb*p_c0;
  q.c.rgb=mix(q.c.rgb,c*p_bright,p_amount*q.k); }`,
});

const scale = opDef({
  type: 'popscale',
  label: 'Scale',
  cat: SH,
  desc: 'Sets the size of each particle: one size, random sizes, by speed, by custom data 1, or pulsing.',
  params: [
    G('Size'),
    S('mode', 'Size', ['Same for all', 'Random', 'By speed', 'By custom data 1', 'Pulsing'], 1),
    R('min', 'Smallest', 0, 5, 0.4),
    R('max', 'Biggest', 0, 8, 2),
    R('rate', 'Pulse speed', 0, 10, 2),
  ],
  body: `void op(inout Pt q){
  int m=int(p_mode+.5); float t=0.;
  if(m==0) t=1.;
  else if(m==1) t=pow(h11(q.seed*41.7+.3),2.);
  else if(m==2) t=clamp(length(q.v),0.,1.);
  else if(m==3) t=clamp(q.a.y,0.,1.);
  else t=sin(uTime*p_rate+q.seed*TAU)*.5+.5;
  q.a.w=mix(q.a.w>0.?q.a.w:1.,mix(p_min,p_max,t),q.k); }`,
});

// Orientation is read by the render nodes (dots, textures and 3D shapes); no pass needed
const orientation = popDef({
  type: 'poporient',
  label: 'Orientation',
  cat: SH,
  inputNames: ['particles'],
  desc: 'Which way particles face: towards you, along their motion (streaks and arrows), at a random angle, or spinning. Used by Point render, Texture and Mesh render further down.',
  params: [
    G('Turn'),
    S('mode', 'Face', ['Towards the camera', 'Along their motion', 'Random angle', 'Spinning'], 1),
    R('spin', 'Spin speed', 0, 12, 3),
  ],
  step(c) {
    const s = inStream(c, 0);
    return { ...s, meta: { ...s.meta, orient: { mode: c.P.mode | 0, spin: c.P.spin } } };
  },
});

// The picture Picture UV reads: the one in its picture port, or with that empty, the picture the particles were made
// from (a Picture or Mask emitter hands it on with them). It used to do nothing you could see with the port empty,
// and the picture's own colours made a glowing cloud all but disappear, so it looked as though it did not work.
const uvPicture = (c, P, s) => c.ins[1] || (P.own ? s.meta.pic : null) || null;
const topUV = opDef({
  type: 'poptopuv',
  label: 'Picture UV',
  cat: SH,
  inputs: 2,
  inputNames: ['particles', 'picture'],
  desc: 'Puts a picture on the particles (like TouchDesigner’s TOP UV): each gets a spot on it, where it sits seen from the front or where it was born, and takes the picture’s colour there. Plug your footage into the second port; particles from a Picture emitter already know their picture. Then Texture render (Its own piece) shows that piece of the picture on each particle.',
  notes: {
    nopic: [
      'no picture · plug one in',
      'Nothing is plugged into the picture port, and these particles were not made from a picture, so there is nothing to put on them. Plug your footage (or any picture) into the second port.',
    ],
  },
  params: [
    G('Spot on the picture'),
    S('mode', 'Spot', ['Where it is now (front view)', 'Where it was born, then kept'], 0),
    R('fit', 'Picture size', 0.2, 2, 1),
    R('pcol', "Take the picture's colour", 0, 1, 1),
    R('bright', 'Brightness', 0.3, 3, 1.8),
    B('own', 'Nothing plugged in: use the picture the particles came from', true),
  ],
  body: `void op(inout Pt q){
  vec2 uv=vec2(q.p.x/(uAspect*p_fit)*.5+.5,q.p.y/p_fit*.5+.5);
  bool set=p_mode<.5 || q.age<=uDt*1.5;
  if(set) q.a.yz=mix(q.a.yz,clamp(uv,0.,1.),q.k);
  if(uHasPic>.5) q.c.rgb=mix(q.c.rgb,texture(uIn1,q.a.yz).rgb*p_bright,p_pcol*q.k); }`,
  extra: 'uniform float uHasPic;',
  uniforms: (c, P, s) => ({ uHasPic: uvPicture(c, P, s) ? 1 : 0 }),
  samplers: (c, P, s) => ({ uIn1: uvPicture(c, P, s)?.tex }),
  // Texture render further down shows this same picture in its pieces when its own port is empty
  after(c, s, out) {
    const pic = uvPicture(c, c.P, s);
    out.meta.uvPic = pic;
    if (!pic) c.state.popNote = 'nopic';
  },
});

// ================================================================================================ Render
export const VIEW = () => VIEW_PARAMS({ rx: 0, ry: 0, turn: 0, spin: 10, swing: 20, zoom: 0.85 });
export const BG_PARAMS = () => [
  G('Background'),
  S('bg', 'Behind the particles', ['Black', 'The picture in the second port', 'A colour'], 0),
  C('bgc', 'Background colour', '#05060a'),
  R('dim', 'Picture brightness', 0, 1, 0.6),
];
export function background(c, P, depth = false) {
  const gl = c.eng.gl;
  if ((P.bg | 0) === 2) {
    const k = hexRGB(P.bgc);
    gl.bindFramebuffer(gl.FRAMEBUFFER, c.eng.fboOf(c.out));
    gl.viewport(0, 0, c.out.w, c.out.h);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(k[0], k[1], k[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  } else clearTo(c, c.out, (P.bg | 0) === 1 ? c.ins[1] : null, P.dim);
  if (depth) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, c.eng.fboOf(c.out));
    gl.depthMask(true);
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
  }
}
const renderDef = d =>
  popDef({
    inputs: 2,
    inputNames: ['particles', 'background picture (optional)'],
    drawsOwn: true,
    ...d,
    step(c) {
      const s = inStream(c, 0);
      // shapes and lines are drawn through four samples a pixel, so their edges are smooth, not stepped
      const ms = !!d.aa && c.eng.aa(c.out, !!d.depth);
      background(c, c.P, !!d.depth);
      d.draw(c, s, c.P);
      if (ms) c.eng.aaDone(c.out);
      return s;
    },
  });

const point = renderDef({
  type: 'poppoint',
  label: 'Point render',
  cat: RN,
  desc: 'Draws particles as glowing dots, solid dots, squares, rings or sparkles, in 3D with the same camera as the other 3D nodes. Turn on spin or drag the Turn sliders to fly around them.',
  params: [
    G('Dots'),
    R('size', 'Dot size', 0.2, 16, 3),
    S('shape', 'Shape', ['Soft glow', 'Solid dot', 'Square', 'Ring', 'Sparkle'], 0),
    R('glow', 'Glow', 0, 3, 0.5),
    S('blend', 'Mix', ['Glow (adds light)', 'Solid (covers)'], 0),
    B('atten', 'Smaller further away', true),
    R('fadein', 'Fade in', 0, 1, 0.1),
    R('fadeout', 'Fade out (share of life)', 0, 1, 0.3),
    ...BG_PARAMS(),
    ...VIEW(),
  ],
  draw(c, s, P) {
    drawPoints(c, s, c.out, {
      ...viewFrom(c, P),
      size: P.size,
      shape: P.shape | 0,
      glow: P.glow,
      blend: P.blend | 0,
      atten: P.atten ? 1 : 0,
      fadeIn: P.fadein,
      fadeOut: P.fadeout,
    });
  },
});

// Trails: the last few positions of every particle are kept in a tall texture and joined with lines
const HIST_FRAG = `#version 300 es
precision highp float; precision highp sampler2D; uniform sampler2D sP; uniform float uRow0; out vec4 o;
void main(){ o=texelFetch(sP,ivec2(gl_FragCoord.xy)-ivec2(0,int(uRow0)),0); }`;
const TRAIL_VERT = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D sH, sV, sC; uniform float uAspect, uK, uRows, uHead, uFill, uTime;
${CAM_GLSL_EXPORT}
out vec4 vCol;
void main(){
  int v=gl_VertexID, seg=v/2, end=v%2, K1=int(uK)-1, pid=seg/K1, j=seg%K1, rows=int(uRows);
  ivec2 ij=ivec2(pid%256,pid/256);
  gl_Position=vec4(2.,2.,2.,1.); vCol=vec4(0.);
  if(float(j+1)>=uFill) return;
  vec4 V=texelFetch(sV,ij,0); if(!(V.w>0.)) return;
  int K=int(uK), a=(int(uHead)-j+K*4)%K, b=(int(uHead)-j-1+K*4)%K;
  vec4 pa=texelFetch(sH,ivec2(ij.x,ij.y+a*rows),0), pb=texelFetch(sH,ivec2(ij.x,ij.y+b*rows),0);
  // the older end must be the same particle a moment earlier: younger than now (a slot that died and was born
  // again has an older age there), not too long ago, and alive at all (a slot never used yet is age 0 at the
  // middle of the scene, and joining to it drew a starburst of lines from the middle while the slots filled)
  if(!(pb.w<pa.w) || !(pb.w>0.) || pa.w-pb.w>.5) return;
  vec4 p= end==0? pa : pb; float k; vec4 cp=project(p.xyz,k); if(cp.w<0.) return;
  float f=1.-(float(j)+float(end))/float(K1); vec4 C=texelFetch(sC,ij,0);
  gl_Position=vec4(cp.xyz,1.); vCol=vec4(C.rgb,C.a)*f*f; }`;
const TRAIL_FRAG = `#version 300 es
precision highp float; in vec4 vCol; uniform float uBright; out vec4 o; void main(){ o=vec4(vCol.rgb*vCol.a*uBright,vCol.a); }`;
function histTex(c, rows, K) {
  const st = c.state,
    gl = c.eng.gl;
  if (st.hist && st.hist.rows === rows && st.hist.K === K) return st.hist;
  if (st.hist) {
    gl.deleteTexture(st.hist.tex);
    gl.deleteFramebuffer(st.hist.fbo);
  }
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, PW, rows * K, 0, gl.RGBA, gl.FLOAT, null);
  for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  return (st.hist = { tex, fbo, rows, K, w: PW, head: -1, fill: 0 });
}
const trails = renderDef({
  type: 'poptrails',
  aa: true,
  label: 'Trails',
  cat: RN,
  desc: 'Every particle draws a fading line behind it, from its last few positions: light painting, comet tails, fireworks streaks.',
  params: [
    G('Trails'),
    R('len', 'Trail length', 2, 32, 10, 1),
    R('bright', 'Brightness', 0.02, 4, 0.3),
    B('dots', 'Also draw the particles', true),
    R('size', 'Dot size', 0.2, 12, 2),
    ...BG_PARAMS(),
    ...VIEW(),
  ],
  draw(c, s, P) {
    const eng = c.eng,
      gl = eng.gl;
    const K = Math.max(2, Math.min(P.len | 0, Math.floor(8192 / s.rows)));
    const H = histTex(c, s.rows, K);
    H.head = (H.head + 1) % K;
    H.fill = Math.min(K, H.fill + 1);
    particlePass(
      c,
      'pop:hist',
      HIST_FRAG,
      { fbo: H.fbo, w: PW, rows: s.rows * K },
      { uRow0: H.head * s.rows },
      { sP: s.P },
      { row0: H.head * s.rows, rows: s.rows },
    );
    const p = eng.program('pop:trails', { vert: TRAIL_VERT, frag: TRAIL_FRAG });
    if (!p) return c.fail?.();
    const v = viewFrom(c, P);
    gl.useProgram(p.prog);
    gl.bindFramebuffer(gl.FRAMEBUFFER, c.eng.fboOf(c.out));
    gl.viewport(0, 0, c.out.w, c.out.h);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    eng.setUniforms(
      p,
      {
        uAspect: c.out.w / c.out.h,
        uK: K,
        uRows: s.rows,
        uHead: H.head,
        uFill: H.fill,
        uRot: v.rot,
        uZoom: v.zoom,
        uCam: v.cam,
        uBright: P.bright,
        uTime: c.t,
      },
      { sH: H.tex, sV: s.V, sC: s.C },
    );
    gl.drawArrays(gl.LINES, 0, s.n * (K - 1) * 2);
    gl.disable(gl.BLEND);
    if (P.dots) drawPoints(c, s, c.out, { ...v, size: P.size, shape: 0, glow: 0.5 });
  },
  dispose(st, eng) {
    if (st.hist) {
      eng.gl.deleteTexture(st.hist.tex);
      eng.gl.deleteFramebuffer(st.hist.fbo);
    }
    disposePop(st, eng);
  },
});

// Connect: particles are sorted into a grid of cells as big as the longest line (one particle kept per cell);
// each particle then links to the particles kept in its own and the 26 cells around it, when close enough.
const GRID_GLSL = `
uniform float uR, uTiles, uKeep;
vec3 cellOf(vec3 p){ return floor((p+2.)/4.*uR); }
// with many particles only a share of them (uKeep) take part in the web, picked at random, so a dense cloud (a
// whole picture made of particles) gets a web over it instead of a white-out of lines
// and a particle that can't be seen (a dark part of the picture, under the picture emitter's Show where) is left
// out, so no web is spun over empty ground
bool inWeb(int i){ if(texelFetch(sC,ivec2(i%256,i/256),0).a<.06) return false;
  float x=fract(float(i)*.6180339+.137); x=fract(x*x*43758.5453); return x<uKeep; }
vec2 cellPx(vec3 c){ return vec2(mod(c.z,uTiles),floor(c.z/uTiles))*uR+c.xy+.5; }`;
const CELL_VERT = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D sP, sV, sC; ${GRID_GLSL} out vec3 vP;
void main(){ int i=gl_VertexID; ivec2 ij=ivec2(i%256,i/256); vec4 P=texelFetch(sP,ij,0), V=texelFetch(sV,ij,0);
  gl_PointSize=1.; gl_Position=vec4(2.,2.,2.,1.); vP=P.xyz; if(!(V.w>0.&&P.w<V.w)||!inWeb(i)) return;
  vec3 c=cellOf(P.xyz); if(any(lessThan(c,vec3(0.)))||any(greaterThanEqual(c,vec3(uR)))) return;
  gl_Position=vec4(cellPx(c)/(uR*uTiles)*2.-1.,0.,1.); }`;
const CELL_FRAG = `#version 300 es
precision highp float; in vec3 vP; out vec4 o; void main(){ o=vec4(vP,1.); }`;
const LINK_VERT = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D sP, sV, sC, uGrid; uniform float uAspect, uLinks, uDist, uOne, uTime; uniform vec3 uCol;
${GRID_GLSL}
${CAM_GLSL_EXPORT}
out vec4 vCol;
void main(){
  int v=gl_VertexID, e=v/2, end=v%2, L=int(uLinks), i=e/L, j=e%L;
  ivec2 a=ivec2(i%256,i/256);
  vec4 Pa=texelFetch(sP,a,0), Va=texelFetch(sV,a,0);
  gl_Position=vec4(2.,2.,2.,1.); vCol=vec4(0.);
  if(!(Va.w>0.&&Pa.w<Va.w)||!inWeb(i)) return;
  vec3 c0=cellOf(Pa.xyz); int found=0; vec3 Pb=vec3(0.); float d=0.; bool ok=false;
  for(int k=0;k<27;k++){
    vec3 c=c0+vec3(float(k%3-1),float((k/3)%3-1),float(k/9-1));
    if(any(lessThan(c,vec3(0.)))||any(greaterThanEqual(c,vec3(uR)))) continue;
    vec4 g=texelFetch(uGrid,ivec2(cellPx(c)),0); if(g.w<.5) continue;
    float dd=distance(g.xyz,Pa.xyz); if(dd>uDist||dd<1e-3) continue;
    if(found==j){ Pb=g.xyz; d=dd; ok=true; break; }
    found++;
  }
  if(!ok) return;
  float k; vec4 cp=project(end==0?Pa.xyz:Pb,k); if(cp.w<0.) return;
  vec3 col= uOne>.5? uCol : texelFetch(sC,a,0).rgb;
  float f=1.-d/uDist; gl_Position=vec4(cp.xyz,1.); vCol=vec4(col,f*f); }`;
const LINK_FRAG = `#version 300 es
precision highp float; in vec4 vCol; uniform float uBright; out vec4 o; void main(){ o=vec4(vCol.rgb*vCol.a*uBright,vCol.a); }`;
const connect = renderDef({
  type: 'popconnect',
  aa: true,
  label: 'Connect',
  cat: RN,
  desc: 'Draws lines between particles that come close to each other: a web, a constellation, a plexus that forms and breaks as they move. With a big crowd of particles (a whole picture made of particles) the web is drawn between a few thousand of them, over all the dots.',
  params: [
    G('Lines'),
    R('dist', 'Longest line', 0.02, 1, 0.3),
    R('links', 'Links per particle', 1, 12, 6, 1),
    R('bright', 'Brightness', 0.1, 4, 1),
    S('cmode', 'Line colour', ['Particle colours', 'One colour'], 0),
    C('col', 'Colour', '#8fd6ff'),
    B('dots', 'Also draw the particles', true),
    R('size', 'Dot size', 0.2, 12, 2.5),
    ...BG_PARAMS(),
    ...VIEW(),
  ],
  draw(c, s, P) {
    const eng = c.eng,
      gl = eng.gl,
      p = eng.program('pop:links', { vert: LINK_VERT, frag: LINK_FRAG });
    if (!p) return c.fail?.();
    const v = viewFrom(c, P),
      L = Math.max(1, P.links | 0),
      R = Math.max(4, Math.min(40, Math.floor(4 / P.dist))),
      tiles = Math.ceil(Math.sqrt(R)),
      grid = ownRT(c, 'grid', R * tiles, R * tiles),
      gp = eng.program('pop:cells', { vert: CELL_VERT, frag: CELL_FRAG });
    if (!gp) return c.fail?.();
    gl.useProgram(gp.prog);
    gl.bindFramebuffer(gl.FRAMEBUFFER, grid.fbo);
    gl.viewport(0, 0, grid.w, grid.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.BLEND);
    // only a whole picture of particles is thinned out: every one of them is alive, so the count is known. A
    // stream from a rate is mostly empty slots, and thinning it by its capacity would gut a sparse web
    const keep = s.meta.gridFit ? Math.min(1, 6000 / s.n) : 1;
    eng.setUniforms(gp, { uR: R, uTiles: tiles, uKeep: keep }, { sP: s.P, sV: s.V, sC: s.C });
    gl.drawArrays(gl.POINTS, 0, s.n);
    gl.useProgram(p.prog);
    gl.bindFramebuffer(gl.FRAMEBUFFER, c.eng.fboOf(c.out));
    gl.viewport(0, 0, c.out.w, c.out.h);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    eng.setUniforms(
      p,
      {
        uAspect: c.out.w / c.out.h,
        uLinks: L,
        uR: R,
        uTiles: tiles,
        uKeep: keep,
        uDist: P.dist,
        uOne: P.cmode | 0,
        uCol: hexRGB(P.col),
        uBright: P.bright,
        uRot: v.rot,
        uZoom: v.zoom,
        uCam: v.cam,
        uTime: c.t,
      },
      { sP: s.P, sV: s.V, sC: s.C, uGrid: grid.tex },
    );
    gl.drawArrays(gl.LINES, 0, s.n * L * 2);
    gl.disable(gl.BLEND);
    if (P.dots) drawPoints(c, s, c.out, { ...v, size: P.size, shape: 0, glow: 0.4 });
  },
});

// Mesh render: one lit 3D shape per particle, built in the vertex shader from gl_VertexID (no buffers needed)
const MESH_VERT = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D sP, sV, sC, sA; uniform float uAspect, uShape, uSize, uOrient, uSpin, uTime, uFadeOut;
${CAM_GLSL_EXPORT}
out vec3 vN; out vec3 vC; out vec3 vV;
float h11(float p){ p=fract(p*.1031); p*=p+33.33; p*=p+p; return fract(p); }
mat3 rotAxis(vec3 a, float t){ a=normalize(a); float c=cos(t),s=sin(t),k=1.-c;
  return mat3(c+a.x*a.x*k, a.y*a.x*k+a.z*s, a.z*a.x*k-a.y*s, a.x*a.y*k-a.z*s, c+a.y*a.y*k, a.z*a.y*k+a.x*s, a.x*a.z*k+a.y*s, a.y*a.z*k-a.x*s, c+a.z*a.z*k); }
void shape(int sh, int v, out vec3 p, out vec3 n){
  if(sh==0){ // cube
    int f=v/6, t=v%6; int cIdx[6]=int[6](0,1,2,0,2,3); int c=cIdx[t]; vec2 q=vec2(c==1||c==2?1.:-1., c>=2?1.:-1.);
    vec3 N= f==0?vec3(1,0,0):f==1?vec3(-1,0,0):f==2?vec3(0,1,0):f==3?vec3(0,-1,0):f==4?vec3(0,0,1):vec3(0,0,-1);
    vec3 U= abs(N.x)>.5? vec3(0,1,0) : vec3(1,0,0); vec3 W=cross(N,U); if(f==1||f==3||f==5) q.x=-q.x;
    p=N+U*q.x+W*q.y; n=N; return; }
  if(sh==1){ // ball (8 x 6)
    int qd=v/6, t=v%6; int lo=qd%8, la=qd/8; int cIdx[6]=int[6](0,1,2,0,2,3); int c=cIdx[t];
    float a=(float(lo)+(c==1||c==2?1.:0.))/8.*6.2832, b=(float(la)+(c>=2?1.:0.))/6.*3.1416;
    p=vec3(sin(b)*cos(a),cos(b),sin(b)*sin(a)); n=p; return; }
  // diamond (octahedron); 3 = spike, stretched along its length
  int f=v/3, k=v%3; vec3 s=vec3(f%2==0?1.:-1.,(f/2)%2==0?1.:-1.,f<4?1.:-1.);
  p= k==0? vec3(s.x,0,0) : k==1? vec3(0,s.y,0) : vec3(0,0,s.z);
  if(s.x*s.y*s.z<0. && k>0) p= k==1? vec3(0,0,s.z) : vec3(0,s.y,0);
  n=normalize(s); if(sh==3){ p.z*=3.; n=normalize(n*vec3(1.,1.,.33)); }
}
void main(){
  int i=gl_InstanceID; ivec2 ij=ivec2(i%256,i/256);
  vec4 P=texelFetch(sP,ij,0), V=texelFetch(sV,ij,0), C=texelFetch(sC,ij,0), A=texelFetch(sA,ij,0);
  gl_Position=vec4(2.,2.,2.,1.); vN=vec3(0.); vC=vec3(0.); vV=vec3(0.);
  if(!(V.w>0.&&P.w<V.w)) return;
  vec3 lp, ln; shape(int(uShape+.5), gl_VertexID, lp, ln);
  float sd=fract(A.x), lf=P.w/V.w, fade=uFadeOut>0.?1.-smoothstep(1.-uFadeOut,1.,lf):1.;
  int om=int(uOrient+.5); mat3 M=mat3(1.);
  if(om==1 && length(V.xyz)>1e-4){ vec3 z=normalize(V.xyz), x=normalize(cross(abs(z.y)<.99?vec3(0,1,0):vec3(1,0,0),z)); M=mat3(x,cross(z,x),z); }
  else if(om==0 || om==2) M=rotAxis(vec3(h11(sd*3.1)-.5,h11(sd*5.7)-.5,h11(sd*9.3)-.5)+1e-3, sd*6.2832+(om==0?uTime*uSpin*(h11(sd*7.)-.5):0.));
  float sz=uSize*.02*(A.w>0.?A.w:1.)*fade;
  vec3 wp=P.xyz+M*lp*sz;
  float k; vec4 cp=project(wp,k); if(cp.w<0. || k>3.) return;
  gl_Position=vec4(cp.xyz,1.); vN=rotv(M*ln); vC=C.rgb; vV=rotv(wp)*uZoom;
}`;
const MESH_FRAG = `#version 300 es
precision highp float; in vec3 vN; in vec3 vC; in vec3 vV; uniform float uShine, uCam; out vec4 o;
void main(){ vec3 n=normalize(vN+1e-6); vec3 L=normalize(vec3(.5,.8,.6)); vec3 E=normalize(vec3(0.,0.,uCam)-vV);
  float d=max(dot(n,L),0.), r=pow(1.-max(dot(n,E),0.),3.), s=pow(max(dot(reflect(-L,n),E),0.),24.);
  o=vec4(vC*(.18+.82*d)+vec3(s)*uShine+vC*r*.6,1.); }`;
const SHAPE_VERTS = [36, 288, 24, 24];
const meshRender = renderDef({
  type: 'popmeshr',
  aa: true,
  label: 'Mesh render',
  cat: RN,
  depth: true,
  desc: 'Every particle becomes a small lit 3D shape: cubes, balls, diamonds or spikes that point the way they fly. Shapes hide each other properly in depth.',
  params: [
    G('Shapes'),
    S('shape', 'Shape', ['Cube', 'Ball', 'Diamond', 'Spike'], 0),
    R('size', 'Size', 0.1, 10, 0.6),
    S('orient', 'Turn', ['Tumbling', 'Along their motion', 'Random, still'], 0),
    R('spin', 'Tumble speed', 0, 12, 3),
    R('shine', 'Shine', 0, 2, 0.6),
    R('fadeout', 'Shrink away at the end (share of life)', 0, 1, 0.3),
    ...BG_PARAMS(),
    ...VIEW(),
  ],
  draw(c, s, P) {
    const eng = c.eng,
      gl = eng.gl,
      p = eng.program('pop:mesh', { vert: MESH_VERT, frag: MESH_FRAG });
    if (!p) return c.fail?.();
    const v = viewFrom(c, P),
      sh = P.shape | 0;
    gl.useProgram(p.prog);
    gl.bindFramebuffer(gl.FRAMEBUFFER, c.eng.fboOf(c.out));
    gl.viewport(0, 0, c.out.w, c.out.h);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.disable(gl.BLEND);
    eng.setUniforms(
      p,
      {
        uAspect: c.out.w / c.out.h,
        uShape: sh,
        uSize: P.size,
        uOrient: P.orient | 0,
        uSpin: P.spin,
        uTime: c.t,
        uFadeOut: P.fadeout,
        uShine: P.shine,
        uRot: v.rot,
        uZoom: v.zoom,
        uCam: v.cam,
      },
      { sP: s.P, sV: s.V, sC: s.C, sA: s.A },
    );
    gl.drawArraysInstanced(gl.TRIANGLES, 0, SHAPE_VERTS[sh], s.n);
    gl.disable(gl.DEPTH_TEST);
  },
});

// Texture: each particle shows a picture, or its own piece of it
const SPRITE_FRAG = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform float uTime;
void main(){ vec2 q=vUv*2.-1.; float r=length(q), a=atan(q.y,q.x);
  float petal=smoothstep(.05,0.,r-(.55+.35*cos(a*5.)));
  vec3 c=mix(vec3(1.,.35,.6),vec3(1.,.9,.6),smoothstep(.5,0.,r)); o=vec4(c*petal,petal); }`;
const texture = renderDef({
  type: 'poptexture',
  label: 'Texture',
  cat: RN,
  inputNames: ['particles', 'picture for the particles'],
  notes: {
    nopic: [
      'no picture · plug one in',
      'Pieces of a picture need a picture: plug one into the second port, or start the particles from a picture (a Picture emitter, or a picture plugged into the emitter). Until then the pieces are cut from the round sprite.',
    ],
  },
  desc: 'Each particle shows your own picture: plug any picture, video or the camera into the second port. Or give each particle its own piece of the picture, so together they rebuild it and can scatter it (with the port empty, the pieces come from the picture the particles were made from). When the particles are a whole picture (the Picture emitter’s default), each piece is sized to its particle, so they fit together exactly.',
  params: [
    G('Picture'),
    S('mode', 'Each particle shows', ['The whole picture', 'Its own piece (where it came from)', 'A random piece'], 0),
    W(B('own', 'Port empty: use the picture the particles came from', true), { mode: [1, 2] }),
    R('size', 'Size', 0.5, 60, 14),
    R('piece', 'Piece size', 0.005, 0.3, 0.04),
    B('tint', 'Tint with the particle colours'),
    B('lumaA', 'Dark parts see-through'),
    S('blend', 'Mix', ['Solid (covers)', 'Glow (adds light)'], 0),
    B('atten', 'Smaller further away', true),
    R('fadeout', 'Fade out (share of life)', 0, 1, 0.2),
    G('Background'),
    S('bg', 'Behind the particles', ['Black', 'A colour'], 0),
    C('bgc', 'Background colour', '#05060a'),
    ...VIEW(),
  ],
  draw(c, s, P) {
    const m = P.mode | 0;
    // pieces of a picture need a picture: with this port empty, the one the particles came from (a Picture UV up
    // the chain, or the emitter's own picture). Before, it cut pieces out of the round sprite instead.
    let tex = c.ins[1]?.tex || (m > 0 && P.own ? (s.meta.uvPic || s.meta.pic)?.tex : null);
    if (!tex && m > 0) c.state.popNote = 'nopic';
    if (!tex) {
      const r = ownRT(c, 'sprite', 128, 128);
      c.eng.pass('pop:sprite', SPRITE_FRAG, r, { uTime: c.t }, {});
      tex = r.tex;
    }
    drawPoints(c, s, c.out, {
      ...viewFrom(c, P),
      size: P.size,
      sprite: m === 0 ? 1 : 2,
      pieceRand: m === 2 ? 1 : 0,
      pieceSize: P.piece,
      pieceFit: m === 1 && s.meta.gridFit ? s.meta.gridFit : 0,
      tex,
      tint: P.tint ? 1 : 0,
      alphaFrom: P.lumaA ? 1 : 0,
      blend: (P.blend | 0) === 0 ? 1 : 0,
      atten: P.atten ? 1 : 0,
      fadeOut: P.fadeout,
    });
  },
});
// the Texture node's background menu has no picture option (its second port is the particles' picture)
texture.step = function (c) {
  const s = inStream(c, 0);
  background(c, { ...c.P, bg: (c.P.bg | 0) === 1 ? 2 : 0 });
  this.draw(c, s, c.P);
  return s;
};

// 3D texture: particles are splatted into a block of slices (a 3D texture laid out as tiles), then seen through
// as glowing smoke by marching rays from the camera.
const VOL_SPLAT_VERT = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D sP, sV, sC; uniform float uN, uTiles, uB, uAspect; out vec4 vC;
void main(){ int i=gl_VertexID; ivec2 ij=ivec2(i%256,i/256); vec4 P=texelFetch(sP,ij,0), V=texelFetch(sV,ij,0), C=texelFetch(sC,ij,0);
  gl_PointSize=1.5; gl_Position=vec4(2.,2.,2.,1.); if(!(V.w>0.&&P.w<V.w)) return;
  vec3 u=P.xyz/(vec3(uAspect,1.,1.)*uB)*.5+.5; if(any(lessThan(u,vec3(0.)))||any(greaterThan(u,vec3(1.)))) return;
  float z=floor(u.z*uN); vec2 tile=vec2(mod(z,uTiles),floor(z/uTiles));
  vec2 px=(tile*uN+u.xy*uN)/(uTiles*uN); gl_Position=vec4(px*2.-1.,0.,1.); vC=vec4(C.rgb*C.a,1.); }`;
const VOL_SPLAT_FRAG = `#version 300 es
precision highp float; in vec4 vC; out vec4 o; void main(){ o=vC; }`;
const VOL_FRAG = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o;
uniform sampler2D uVol, uBg; uniform float uN, uTiles, uB, uAspect, uDens, uGlow, uAbs, uHasBg, uDim; uniform vec3 uRot; uniform float uZoom, uCam;
vec3 unrot(vec3 p){ float cx=cos(uRot.x),sx=sin(uRot.x),cy=cos(uRot.y),sy=sin(uRot.y),cz=cos(uRot.z),sz=sin(uRot.z);
  p=vec3(p.x*cz+p.y*sz,-p.x*sz+p.y*cz,p.z); p=vec3(p.x*cy-p.z*sy,p.y,p.x*sy+p.z*cy); return vec3(p.x,p.y*cx+p.z*sx,-p.y*sx+p.z*cx); }
vec4 slice(float z, vec2 uv){ z=clamp(z,0.,uN-1.); vec2 tile=vec2(mod(z,uTiles),floor(z/uTiles));
  return texture(uVol,(tile*uN+clamp(uv*uN,.5,uN-.5))/(uTiles*uN)); }
vec4 vol(vec3 u){ float z=u.z*uN-.5, z0=floor(z); return mix(slice(z0,u.xy),slice(z0+1.,u.xy),z-z0); }
void main(){
  vec2 ndc=vUv*2.-1.; vec3 ro=unrot(vec3(0.,0.,uCam))/uZoom, rd=normalize(unrot(vec3(ndc.x*uAspect,ndc.y,-uCam)));
  vec3 B=vec3(uAspect,1.,1.)*uB; vec3 t0=(-B-ro)/rd, t1=(B-ro)/rd; vec3 tn=min(t0,t1), tf=max(t0,t1);
  float a=max(max(tn.x,tn.y),max(tn.z,0.)), b=min(tf.x,min(tf.y,tf.z));
  vec3 bg=uHasBg>.5? texture(uBg,vUv).rgb*uDim : vec3(0.);
  vec3 col=vec3(0.); float T=1.;
  if(b>a){ float st=(b-a)/96.; float t=a+st*fract(sin(dot(vUv,vec2(12.9898,78.233)))*43758.5453);
    for(int i=0;i<96;i++){ vec3 p=ro+rd*t; vec4 s=vol(p/B*.5+.5); float d=s.a*uDens;
      col+=T*s.rgb*uGlow*st*.5; T*=exp(-d*uAbs*st*.6); if(T<.01) break; t+=st; } }
  o=vec4(bg*T+col,1.); }`;
const volume = renderDef({
  type: 'pop3dtex',
  label: '3D texture',
  cat: RN,
  desc: 'Turns particles into glowing smoke or nebula: they are poured into a 3D texture (a block of thin slices), which is then seen through from the camera. Thick where there are many particles, thin where there are few.',
  params: [
    G('Smoke'),
    S('res', 'Detail', ['Fast (32 slices)', 'Fine (64 slices)'], 0),
    R('dens', 'Thickness', 0, 4, 0.8),
    R('glow', 'Glow', 0, 4, 1),
    R('abs', 'Shadowing', 0, 4, 1),
    R('box', 'Size of the block', 0.3, 2, 1.1),
    ...BG_PARAMS(),
    ...VIEW(),
  ],
  draw(c, s, P) {
    const eng = c.eng,
      gl = eng.gl,
      N = (P.res | 0) === 1 ? 64 : 32,
      tiles = 8,
      size = N * tiles;
    const vol = ownRT(c, 'vol', size, size);
    const sp = eng.program('pop:volsplat', { vert: VOL_SPLAT_VERT, frag: VOL_SPLAT_FRAG });
    if (!sp) return c.fail?.();
    gl.useProgram(sp.prog);
    gl.bindFramebuffer(gl.FRAMEBUFFER, vol.fbo);
    gl.viewport(0, 0, size, size);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    eng.setUniforms(sp, { uN: N, uTiles: tiles, uB: P.box, uAspect: c.aspect }, { sP: s.P, sV: s.V, sC: s.C });
    gl.drawArrays(gl.POINTS, 0, s.n);
    gl.disable(gl.BLEND);
    const v = viewFrom(c, P),
      bgPic = (P.bg | 0) === 1 && c.ins[1];
    // the raymarch fills the whole picture, with the chosen background seen through the smoke
    const bgRT = (P.bg | 0) === 2 ? ownRT(c, 'bgc', 4, 4) : null;
    if (bgRT) {
      const k = hexRGB(P.bgc);
      gl.bindFramebuffer(gl.FRAMEBUFFER, bgRT.fbo);
      gl.clearColor(k[0], k[1], k[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    eng.pass(
      'pop:vol',
      VOL_FRAG,
      c.out,
      {
        uN: N,
        uTiles: tiles,
        uB: P.box,
        uAspect: c.out.w / c.out.h,
        uDens: P.dens,
        uGlow: P.glow,
        uAbs: P.abs,
        uHasBg: bgPic || bgRT ? 1 : 0,
        uDim: bgRT ? 1 : P.dim,
        uRot: v.rot,
        uZoom: v.zoom,
        uCam: v.cam,
      },
      { uVol: vol.tex, uBg: bgPic ? c.ins[1].tex : bgRT?.tex || null },
    );
  },
});

// Kill area: an operator, listed with Render as in the request, that removes particles in (or out of) an area
const kill = opDef({
  type: 'popkill',
  label: 'Kill area',
  cat: RN,
  desc: 'Removes particles that go into an area (a box, a ball, below or above a height) or that leave it. They can fade out instead of vanishing at once.',
  params: [
    G('Area'),
    S('shape', 'Remove them', ['Inside a box', 'Inside a ball', 'Below a height', 'Above a height', 'Outside a box', 'Outside a ball'], 2),
    R('cx', 'Centre left / right', -2, 2, 0),
    R('cy', 'Centre up / down (or height)', -2, 2, -0.6),
    R('cz', 'Centre near / far', -2, 2, 0),
    R('size', 'Size', 0.05, 3, 0.5),
    R('fade', 'Fade out over', 0, 2, 0.3, 0.01, 's'),
  ],
  body: `void op(inout Pt q){
  int s=int(p_shape+.5); vec3 d=q.p-vec3(p_cx,p_cy,p_cz); bool hit;
  if(s==0) hit=all(lessThan(abs(d),vec3(p_size)));
  else if(s==1) hit=length(d)<p_size;
  else if(s==2) hit=q.p.y<p_cy;
  else if(s==3) hit=q.p.y>p_cy;
  else if(s==4) hit=any(greaterThan(abs(d),vec3(p_size)));
  else hit=length(d)>p_size;
  if(hit && q.k>.5){ if(p_fade>0.) q.life=min(q.life,q.age+p_fade); else q.life=0.; } }`,
});

export const SHADE_RENDER_NODES = [
  density,
  life,
  noiseShade,
  velocity,
  colour,
  scale,
  orientation,
  topUV,
  point,
  trails,
  connect,
  meshRender,
  texture,
  volume,
  kill,
];
