// Particles: the System nodes (Particle system, Multi spawn, Group) and the Emitters.
import { R, S, C, B, G, W } from '../kit.js';
import {
  popDef,
  opDef,
  emitDef,
  PLACE_PARAMS,
  PLACE_GLSL,
  MESHES,
  CURVES,
  SCAN_ACTIONS,
  scanUniforms,
  scanSamplers,
  pathUniforms,
  pathArrays,
} from './common.js';
import { inStream, nextSet, particlePass, streamFrom, publish, samplersOf } from './core.js';

const SYS = 'popsys',
  EMIT = 'popemit';

// ================================================================================================ System
const particleSystem = opDef({
  type: 'popsystem',
  label: 'Particle system',
  cat: SYS,
  affect: false,
  desc: 'The settings for a whole particle system: gravity, air drag, a top speed and a box the particles live in. Also slows down, speeds up or freezes time for every particle node in the chain. Put it right after the emitters.',
  params: [
    G('Physics'),
    R('gravity', 'Gravity', -4, 4, -0.6),
    R('drag', 'Air drag', 0, 4, 0.2),
    R('maxspeed', 'Top speed (0 = none)', 0, 10, 0),
    G('Box'),
    S('bounds', 'At the edge of the box', ['Nothing (no box)', 'Remove them', 'Bounce off', 'Wrap round to the other side'], 0),
    R('bsize', 'Box size', 0.3, 3, 1.15),
    R('bounce', 'Bounciness', 0, 1, 0.6),
    G('Time'),
    R('ts', 'Time speed', 0, 3, 1),
    B('freeze', 'Freeze'),
  ],
  body: `void op(inout Pt q){
  q.v.y+=p_gravity*uDt; q.v*=exp(-p_drag*uDt);
  float s=length(q.v); if(p_maxspeed>0. && s>p_maxspeed) q.v*=p_maxspeed/s;
  int b=int(p_bounds+.5); vec3 B=vec3(uAspect,1.,1.)*p_bsize;
  if(b==1){ if(any(greaterThan(abs(q.p),B))) q.life=0.; }
  else if(b==2){ for(int i=0;i<3;i++) if(abs(q.p[i])>B[i]){ q.p[i]=sign(q.p[i])*B[i]; if(q.v[i]*q.p[i]>0.) q.v[i]*=-p_bounce; } }
  else if(b==3){ q.p=mod(q.p+B,2.*B)-B; }
}`,
  // time speed and freeze reach the emitters of this chain on their next frame
  after(c, s) {
    for (const part of s.parts) {
      part.owner.sys = { ts: c.P.ts, frozen: !!c.P.freeze };
      part.owner.sysTick = part.owner.tick;
    }
  },
});

const COPY_FRAG = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D sP, sV, sC, sA; uniform float uRow0;
layout(location=0) out vec4 oP; layout(location=1) out vec4 oV; layout(location=2) out vec4 oC; layout(location=3) out vec4 oA;
void main(){ ivec2 ij=ivec2(gl_FragCoord.xy)-ivec2(0,int(uRow0));
  oP=texelFetch(sP,ij,0); oV=texelFetch(sV,ij,0); oC=texelFetch(sC,ij,0); oA=texelFetch(sA,ij,0); }`;
const multiSpawn = popDef({
  type: 'popmulti',
  label: 'Multi spawn',
  cat: SYS,
  inputs: 4,
  inputNames: ['particles', 'particles', 'particles', 'particles'],
  desc: 'Joins up to four particle streams into one system, so forces, shading and a render node work on all of them at once. Each emitter keeps its own particles and keeps looping.',
  params: [G('Join'), B('only', 'Only the first stream (switch the rest off)')],
  step(c) {
    const ss = [0, 1, 2, 3].map(i => c.ins[i]?.pop).filter(s => s && !s.set.dead);
    if (!ss.length) ss.push(inStream(c, 0));
    if (ss.length === 1 || c.P.only) return ss[0];
    const rows = ss.reduce((a, s) => a + s.rows, 0);
    const { write } = nextSet(c, rows);
    const parts = [];
    let r0 = 0;
    for (const s of ss) {
      particlePass(c, 'pop:copy', COPY_FRAG, write, { uRow0: r0 }, samplersOf(s), { row0: r0, rows: s.rows });
      for (const p of s.parts) parts.push({ owner: p.owner, row0: r0 + p.row0, rows: p.rows });
      r0 += s.rows;
    }
    const out = streamFrom(write, parts, { ...ss[0].meta });
    publish(out);
    return out;
  },
});

const group = opDef({
  type: 'popgroup',
  label: 'Group',
  cat: SYS,
  affect: false,
  desc: 'Sorts particles into group A or B by a rule (a random share, inside a ball or box, age, speed, brightness or custom data). Forces and shading further down can then work on just one group.',
  params: [
    G('Group'),
    S('target', 'Group', ['Group A', 'Group B'], 0),
    S('action', 'Do', ['Add the ones that match', 'Take out the ones that match', 'Group is exactly the ones that match'], 2),
    S(
      'rule',
      'Rule',
      [
        'A random share',
        'Inside a ball',
        'Inside a box',
        'Younger than',
        'Older than',
        'Faster than',
        'Slower than',
        'Brighter than',
        'Custom data 1 above',
        'Left half',
        'Top half',
      ],
      0,
    ),
    R('share', 'Share', 0, 1, 0.3),
    R('value', 'Value', 0, 5, 1),
    R('cx', 'Centre left / right', -2, 2, 0),
    R('cy', 'Centre up / down', -2, 2, 0),
    R('cz', 'Centre near / far', -2, 2, 0),
    R('rad', 'Size', 0.05, 2, 0.5),
    G('See it'),
    B('tint', 'Colour the group'),
    C('tcol', 'Group colour', '#ff3a8c'),
  ],
  body: `void op(inout Pt q){
  float g=floor(q.a.x+.0001), sd=fract(q.a.x); float bit=p_target<.5?1.:2.; bool has=mod(floor(g/bit),2.)>.5;
  int r=int(p_rule+.5); vec3 d=q.p-vec3(p_cx,p_cy,p_cz); float lf=q.age/max(q.life,1e-4); bool hit=false;
  if(r==0) hit=h11(sd*41.3+bit)<p_share;
  else if(r==1) hit=length(d)<p_rad;
  else if(r==2) hit=all(lessThan(abs(d),vec3(p_rad)));
  else if(r==3) hit=q.age<p_value;
  else if(r==4) hit=q.age>p_value;
  else if(r==5) hit=length(q.v)>p_value;
  else if(r==6) hit=length(q.v)<p_value;
  else if(r==7) hit=luma(q.c.rgb)>p_share;
  else if(r==8) hit=q.a.y>p_share;
  else if(r==9) hit=q.p.x<p_cx;
  else hit=q.p.y>p_cy;
  int a=int(p_action+.5);
  if(a==0){ if(hit&&!has){ g+=bit; has=true; } }
  else if(a==1){ if(hit&&has){ g-=bit; has=false; } }
  else { if(hit&&!has){ g+=bit; has=true; } else if(!hit&&has){ g-=bit; has=false; } }
  q.a.x=g+sd;
  if(p_tint>.5 && has) q.c.rgb=p_tcol;
}`,
});

// ================================================================================================ Emitters
const PIC_EMIT = { rate: 8000, life: 3, speed: 0.05, spread: 1, dy: 0, outward: 0.05, color: '#ffffff' };
// shared GLSL for the picture-driven emitters: pick the best of a few random spots of the picture
const pickBody = weight => `
void spawn(inout Pt q, inout vec3 n, inout vec3 inh){
  vec2 best=vec2(.5); float bw=-1.;
  for(int i=0;i<10;i++){
    vec2 uv=h33(vec3(q.seed*91.7,float(i)*1.37+.1,q.seed*13.1+float(i))).xy;
    float w=${weight}; w*=.75+.25*h11(q.seed*7.+float(i));
    if(w>bw){ bw=w; best=uv; }
  }
  if(bw<.05){ q.life=0.; return; }
  vec3 col=texture(uIn2,best).rgb; float l=luma(col);
  q.p=vec3((best.x*2.-1.)*uAspect*p_fit,(best.y*2.-1.)*p_fit,(l-.5)*p_depth);
  q.c.rgb=mix(p_color,col*p_bright,p_usepic); q.a.yz=best; n=vec3(0.,0.,1.);
}`;
const PIC_LOOK = [
  R('thr', 'Threshold', 0, 1, 0.45),
  R('fit', 'Size', 0.2, 2, 1),
  R('depth', 'Depth from brightness', 0, 2, 0.4),
  R('usepic', "Take the picture's colour", 0, 1, 1),
  R('bright', 'Brightness', 0.3, 3, 1.2),
];
// Where the picture emitter puts particles: bright parts, dark parts, anywhere, or on edges (0 to 1).
const PIC_WHERE = `(int(p_where+.5)==0? smoothstep(p_thr-.08,p_thr+.08,luma(texture(uIn1,uv).rgb))
      : int(p_where+.5)==1? smoothstep(p_thr+.08,p_thr-.08,luma(texture(uIn1,uv).rgb))
      : int(p_where+.5)==2? 1.
      : smoothstep(p_thr*.3,p_thr*.3+.06,length(vec2(luma(texture(uIn1,uv+vec2(.004,0.)).rgb)-luma(texture(uIn1,uv-vec2(.004,0.)).rgb),
          luma(texture(uIn1,uv+vec2(0.,.004)).rgb)-luma(texture(uIn1,uv-vec2(0.,.004)).rgb)))*4.))`;
// The whole picture as particles: one on every spot of a grid over the picture. Each particle keeps its own spot
// for good: it takes that spot's colour from the picture every frame (so a video plays on in the particles), its
// depth from that spot's brightness, and it is pulled back towards the spot, so forces bend, ripple and scatter
// the picture and it comes back together. A particle that dies is born again on its own spot.
const PIC_GRID = `
float picWhere(vec2 uv){ return ${PIC_WHERE}; }
vec2 gridUV(float id){
  vec2 cell=vec2(mod(id,uGridW),floor(id/uGridW));
  vec2 j=(h33(vec3(id*.0131,id*.0071+.3,.77)).xy-.5)*p_jit;
  return (cell+.5+j)/vec2(uGridW,uGridH); }
vec3 homeAt(vec2 uv, float l){ return vec3((uv.x*2.-1.)*uAspect*p_fit,(uv.y*2.-1.)*p_fit,(l-.5)*p_depth); }
// the size that makes the dots just meet across the grid (at the Point render's own size)
float gridSize(){ return p_size*360./uGridH; }
// a sweep that lets the picture go: a ragged front crosses it in p_sweept seconds, letting go of every spot it
// passes; a second front follows the same way, taking the spots back, so the picture comes back together in the
// order it left; then it rests whole for half as long before the next sweep
bool swept(vec2 uv, float id){
  int m=int(p_sweep+.5); if(m==0) return false;
  float f=fract(uTime/(2.5*p_sweept))*2.5;
  float s= m==1? uv.x : m==2? 1.-uv.x : m==3? 1.-uv.y : m==4? uv.y : length(uv-.5)*1.414;
  s+=(h11(id*.173+.5)-.5)*.12;
  return s<f*1.2-.1 && s>=(f-1.)*1.2-.1; }
void keep(inout Pt q){
  if(uGrid<.5) return;
  vec2 uv=gridUV(q.id); vec3 col=texture(uIn2,uv).rgb; float l=luma(col);
  q.c.rgb=mix(p_color,col*p_bright,p_usepic); q.c.a=picWhere(uv); q.a.yz=uv; q.a.w=gridSize();
  vec3 d=homeAt(uv,l)-q.p;
  if(p_hold<=0.) return;
  bool sw=swept(uv,q.id);
  // born again on a spot the sweep has let go of: it waits there unseen until the picture is held again, so the
  // swept part stays gone rather than shedding dust over and over
  if(sw && q.age<uDt*1.5){ q.age=0.; q.c.a=0.; q.p=homeAt(uv,l); q.v=vec3(0.); return; }
  // pulled further than Let go (or passed by the sweep), it is torn off the picture and flies free until it dies
  // and is born again on its spot: a strong force scatters pieces of the picture while the rest holds and re-forms
  if((p_snap<=0. || length(d)<p_snap) && !sw){
    // a spring back to its spot: soft at low settings, so forces carry it far, tight at high ones. A little
    // under-damped, so a released picture settles with a slight wobble rather than stopping dead
    float w=1.+12.*p_hold*p_hold;
    q.v+=d*w*w*uDt; q.v*=exp(-w*.9*uDt);
    // a held particle stays young (past any fade-in, short of any fade-out), so the picture doesn't flicker
    // as its particles come to the end of their lives
    q.age=min(q.age,q.life*.25);
  } else {
    // torn off: it lives out the rest of its life twice as fast, so the hole heals, and shrinks away to dust
    q.age+=uDt;
    q.a.w*=mix(.3,1.,smoothstep(0.,.5,1.-q.age/q.life));
  }
}
void spawn(inout Pt q, inout vec3 n, inout vec3 inh){
  if(uGrid>.5){
    if(q.id>=uGridW*uGridH){ q.life=0.; return; }
    vec2 uv=gridUV(q.id); vec3 col=texture(uIn2,uv).rgb;
    q.p=homeAt(uv,luma(col)); n=vec3(0.,0.,1.);
    return;
  }
  vec2 best=vec2(.5); float bw=-1.;
  for(int i=0;i<10;i++){
    vec2 uv=h33(vec3(q.seed*91.7,float(i)*1.37+.1,q.seed*13.1+float(i))).xy;
    float w=picWhere(uv); w*=.75+.25*h11(q.seed*7.+float(i));
    if(w>bw){ bw=w; best=uv; }
  }
  if(bw<.05){ q.life=0.; return; }
  vec3 col=texture(uIn2,best).rgb; float l=luma(col);
  q.p=homeAt(best,l);
  q.c.rgb=mix(p_color,col*p_bright,p_usepic); q.a.yz=best; n=vec3(0.,0.,1.);
}`;
const held = P => Math.round(+P.layout) === 0 && +P.hold > 0;
const picEmit = emitDef({
  type: 'popemittop',
  label: 'Picture emitter',
  cat: EMIT,
  inputs: 1,
  optionalInput: false,
  inputNames: ['picture'],
  desc: 'Turns a picture or video into particles (like TouchDesigner’s TOP emitter). By default the whole picture becomes particles: one on every spot, in its colours, standing out in depth by brightness, and a video keeps playing in them. Forces then bend, ripple and scatter the picture, and Hold pulls it back together. Or particles can be born at random spots instead: its bright parts, dark parts or edges. Each particle remembers the spot it came from, for Texture and Picture UV.',
  params: [
    G('From the picture'),
    S('layout', 'Particles', ['The whole picture, one on every spot', 'Born at random spots'], 0),
    W(R('hold', 'Hold the picture together', 0, 1, 0.35), { layout: [0] }),
    // letting go only means something while the picture is held
    W(R('snap', 'Let go when pulled this far (0 = never)', 0, 2, 0.25), held),
    W(R('jit', 'Break up the grid', 0, 1, 0.7), { layout: [0] }),
    W(
      S(
        'sweep',
        'Let go in a sweep',
        ['Off', 'Left to right', 'Right to left', 'From the top', 'From the bottom', 'From the middle out'],
        0,
      ),
      held,
    ),
    W(R('sweept', 'Sweep takes (seconds)', 1, 20, 5), P => held(P) && Math.round(+P.sweep) > 0),
    S('where', 'Show where the picture is', ['Bright', 'Dark', 'Anywhere', 'On edges'], 2),
    ...PIC_LOOK,
  ],
  emit: { ...PIC_EMIT, life: 6, cap: 2 },
  behind: 0, // the particles are the picture here
  body: PIC_GRID,
  grid: (c, P) => (P.layout | 0) === 0,
  // tells Texture how big the picture is, so each particle's own piece is exactly as big as the particle, and
  // hands the picture on with the particles, for a Picture UV further down with nothing in its picture port
  meta: (c, P) => ({ ...((P.layout | 0) === 0 ? { gridFit: P.fit } : {}), pic: c.ins[0] || null, picBehind: P.behind }),
  keep: true,
  samplers: c => ({ uIn1: c.ins[0]?.tex, uIn2: c.ins[0]?.tex }),
});

const maskEmit = emitDef({
  type: 'popemitmask',
  label: 'Mask emitter',
  cat: EMIT,
  inputs: 2,
  optionalInput: false,
  inputNames: ['mask (white = born here)', 'colour picture (optional)'],
  desc: 'Particles are born only where a mask is white: a tracker’s mask, a threshold, a shape you drew. They take their colour from the picture in the second port, or from the mask itself.',
  params: [G('Mask'), B('soft', 'Grey parts give fewer particles', true), ...PIC_LOOK],
  emit: PIC_EMIT,
  behind: 0.5,
  body: pickBody(`(p_soft>.5? smoothstep(p_thr*.5,1.,luma(texture(uIn1,uv).rgb)) : step(p_thr,luma(texture(uIn1,uv).rgb)))`),
  samplers: c => ({ uIn1: c.ins[0]?.tex, uIn2: (c.ins[1] || c.ins[0])?.tex }),
  meta: (c, P) => ({ pic: c.ins[1] || c.ins[0] || null, picBehind: P.behind, dot: 3 }),
});

// The emitters that make particles from a shape used to have no input at all, so a picture tapped onto one only
// got "That node has no inputs" and there was no way to put your footage on them. Now each takes an optional
// picture: a particle takes its colour where it is born (the spot under it, seen from the front), remembers that
// spot for Picture UV and Texture render's pieces, and the picture travels on down the chain with the particles.
// With nothing plugged in nothing changes.
const PICIN_PARAMS = () => [
  G('Picture (plug one into the port)'),
  R('piccol', "Take the picture's colour", 0, 1, 1),
  R('picbright', 'Picture brightness', 0.3, 3, 1.8),
  R('picfit', 'Picture size', 0.2, 2, 1),
];
const PICIN_GLSL = `
uniform sampler2D uPicIn; uniform float uPicOn;
void takePic(inout Pt q){
  if(uPicOn<.5) return;
  vec2 uv=clamp(vec2(q.p.x/(uAspect*p_picfit)*.5+.5,q.p.y/p_picfit*.5+.5),0.,1.);
  // born over a dark part of the picture it would be black on black: there it keeps a little of its own colour
  vec3 t=texture(uPicIn,uv).rgb; t=t*p_picbright+q.c.rgb*.5*(1.-smoothstep(.02,.2,luma(t)));
  q.a.yz=uv; q.c.rgb=mix(q.c.rgb,t,p_piccol); }`;
const picIn = {
  inputs: 1,
  inputNames: ['picture (optional)'],
  behind: 0.5,
  meta: (c, P) => ({ pic: c.ins[0] || null, picBehind: P.behind }),
};
const picUniforms = c => ({ uPicOn: c.ins[0] ? 1 : 0 });
const picSamplers = c => ({ uPicIn: c.ins[0]?.tex });

const primEmit = emitDef({
  type: 'popemitprim',
  label: 'Primitive emitter',
  cat: EMIT,
  ...picIn,
  desc: 'Particles are born on a simple shape: a point, line, circle, disc, ball, box, plane, donut, cone or spiral. Place, tilt and spin the shape. Plug a picture or your footage in and each particle takes its colour from the spot where it is born.',
  params: [
    G('Shape'),
    S(
      'shape',
      'Shape',
      [
        'Point',
        'Line',
        'Circle',
        'Disc',
        'Ball (surface)',
        'Ball (inside)',
        'Box (surface)',
        'Box (inside)',
        'Plane',
        'Donut',
        'Cone',
        'Spiral',
      ],
      2,
    ),
    ...PLACE_PARAMS(),
    ...PICIN_PARAMS(),
  ],
  emit: { rate: 4000, life: 4, speed: 0.15, spread: 0.2, dy: 0, outward: 0.35, color: '#7fd8ff' },
  extra: PLACE_GLSL + PICIN_GLSL,
  body: `void spawn(inout Pt q, inout vec3 n, inout vec3 inh){
  vec3 r=h13(q.seed*11.7+.3); int sh=int(p_shape+.5); vec3 p=vec3(0.); n=unitRand(q.seed*5.3);
  if(sh==1){ p=vec3(r.x*2.-1.,0.,0.); n=normalize(vec3(0.,n.y,n.z)+1e-5); }
  else if(sh==2){ float a=r.x*TAU; p=vec3(cos(a),sin(a),0.)*.6; n=normalize(p); }
  else if(sh==3){ float a=r.x*TAU; p=vec3(cos(a),sin(a),0.)*.6*sqrt(r.y); n=vec3(0.,0.,r.z<.5?1.:-1.); }
  else if(sh==4){ n=unitRand(q.seed*3.9); p=n*.6; }
  else if(sh==5){ p=ballRand(q.seed*3.9)*.6; n=normalize(p+1e-5); }
  else if(sh==6){ p=meshAt(1,r,n); }
  else if(sh==7){ p=(r*2.-1.)*.6; n=normalize(p+1e-5); }
  else if(sh==8){ p=vec3(r.x*2.-1.,0.,r.y*2.-1.)*.8; n=vec3(0.,1.,0.); }
  else if(sh==9){ p=meshAt(2,r,n); }
  else if(sh==10){ p=meshAt(4,r,n); }
  else if(sh==11){ float s=r.x; p=vec3(cos(s*TAU*3.)*s,sin(s*TAU*3.)*s,0.)*.8; n=normalize(p+1e-5); }
  q.p=p; place(q,n,inh); takePic(q);
}`,
  uniforms: picUniforms,
  samplers: picSamplers,
});

const meshEmit = emitDef({
  type: 'popemitmesh',
  label: 'Mesh emitter',
  cat: EMIT,
  ...picIn,
  desc: 'Particles are born on the surface (or inside) of a 3D shape, or on your own 3D scan from Polycam. Scan particles can take the scan’s colours. Plug a picture or your footage in and each particle takes its colour from the spot where it is born.',
  actions: SCAN_ACTIONS,
  params: [
    G('Shape'),
    S('shape', 'Shape', MESHES, 3),
    B('inside', 'Fill the inside too'),
    R('scancol', 'Take the scan’s colours', 0, 1, 1),
    ...PLACE_PARAMS(),
    ...PICIN_PARAMS(),
  ],
  emit: { rate: 6000, life: 3, speed: 0.05, spread: 1, dy: 0, outward: 0.15, color: '#ffb0e0' },
  extra: PLACE_GLSL + PICIN_GLSL + '\nuniform sampler2D uScanC;',
  body: `void spawn(inout Pt q, inout vec3 n, inout vec3 inh){
  vec3 r=h13(q.seed*7.7+.1); int m=int(p_shape+.5); vec3 p=meshAt(m,r,n);
  if(m==9){ float i=floor(r.x*uScanN); q.c.rgb=mix(q.c.rgb,texelFetch(uScanC,ivec2(int(mod(i,uScanW)),int(floor(i/uScanW))),0).rgb,p_scancol); }
  if(p_inside>.5) p*=pow(h11(q.seed*3.3+.4),1./3.);
  q.p=p; place(q,n,inh); takePic(q);
}`,
  uniforms: (c, P) => ({ ...picUniforms(c), ...((P.shape | 0) === 9 ? scanUniforms(c) : {}) }),
  samplers: (c, P) => ({ ...picSamplers(c), ...((P.shape | 0) === 9 ? scanSamplers(c) : {}) }),
});

const curveEmit = emitDef({
  type: 'popemitcurve',
  label: 'Curve emitter',
  cat: EMIT,
  ...picIn,
  desc: 'Particles are born along a curve: a circle, helix, knot, heart, star… or a path you draw with your finger on the output. They can be spread along it or come from a point that travels along it. Plug a picture or your footage in and each particle takes its colour from the spot where it is born.',
  params: [
    G('Curve'),
    S('curve', 'Curve', CURVES, 3),
    S('travel', 'Born', ['All along the curve', 'From a point travelling along it'], 0),
    R('tspeed', 'Travel speed', -2, 2, 0.25),
    R('tlen', 'Length of the travelling part', 0, 1, 0.05),
    R('thick', 'Thickness', 0, 0.5, 0.02),
    R('along', 'Push along the curve', -3, 3, 0),
    ...PLACE_PARAMS(),
    ...PICIN_PARAMS(),
  ],
  emit: { rate: 5000, life: 3, speed: 0.05, spread: 1, dy: 0, outward: 0.1, color: '#9dffb0' },
  extra: PLACE_GLSL + PICIN_GLSL,
  body: `void spawn(inout Pt q, inout vec3 n, inout vec3 inh){
  int t=int(p_curve+.5);
  float s=p_travel>.5? fract(uTime*p_tspeed+(h11(q.seed*2.9)-.5)*p_tlen) : h11(q.seed*4.1);
  vec3 j=unitRand(q.seed*8.3)*p_thick*sqrt(h11(q.seed*1.9));
  q.p=curveAt(t,s)+j; n=normalize(j+1e-5);
  vec3 T=curveTan(t,s);
  place(q,n,inh); q.v=placeM()*T*p_along; takePic(q);
}`,
  uniforms: (c, P) => ({ ...picUniforms(c), ...((P.curve | 0) === 9 ? pathUniforms(c) : {}) }),
  samplers: picSamplers,
  arrays: (c, P) => ((P.curve | 0) === 9 ? pathArrays(c) : null),
});

const popEmit = emitDef({
  type: 'popemitpop',
  label: 'Particle emitter',
  cat: EMIT,
  inputs: 1,
  inputNames: ['particles to emit from'],
  desc: 'Particles born from other particles (like TouchDesigner’s POP emitter): sparks that trail behind fireworks, smoke from embers. Plug in any particle stream; the new particles start where those are and can keep their motion and colour. Join both streams with Multi spawn to see the originals too.',
  params: [
    G('From the particles'),
    S('from', 'Born from', ['Any particle', 'Group A', 'Group B'], 0),
    R('takecol', 'Take their colour', 0, 1, 1),
  ],
  emit: { rate: 3000, life: 1.2, speed: 0.15, spread: 1, dy: 0, outward: 0, color: '#ffe2a0' },
  extra: 'uniform sampler2D tP, tV, tC, tA; uniform float uSrcN;',
  body: `void spawn(inout Pt q, inout vec3 n, inout vec3 inh){
  int fr=int(p_from+.5); bool ok=false;
  for(int i=0;i<10;i++){
    float id=floor(h11(q.seed*31.7+float(i)*.137)*uSrcN); ivec2 ij=ivec2(int(mod(id,256.)),int(floor(id/256.)));
    vec4 P=texelFetch(tP,ij,0), V=texelFetch(tV,ij,0);
    if(!(V.w>0.&&P.w<V.w)) continue;
    float g=floor(texelFetch(tA,ij,0).x+.0001);
    if(fr==1&&mod(g,2.)<.5) continue;
    if(fr==2&&mod(floor(g/2.),2.)<.5) continue;
    q.p=P.xyz; inh=V.xyz; n=length(V.xyz)>1e-4?normalize(V.xyz):vec3(0.,1.,0.);
    q.c.rgb=mix(q.c.rgb,texelFetch(tC,ij,0).rgb,p_takecol); ok=true; break;
  }
  if(!ok) q.life=0.;
}`,
  // the source particles are read once per frame (with nothing plugged in, the built-in fountain runs once)
  before: c => (c.state.src = inStream(c, 0)),
  // the picture its parents came from stays in view behind the new particles
  behind: 0.5,
  meta: (c, P) => ({ pic: c.state.src.meta?.pic || null, picBehind: P.behind }),
  uniforms: c => ({ uSrcN: c.state.src.n }),
  samplers: c => {
    const s = c.state.src;
    return { tP: s.P, tV: s.V, tC: s.C, tA: s.A };
  },
});

export const SYSTEM_EMIT_NODES = [particleSystem, multiSpawn, group, picEmit, maskEmit, primEmit, meshEmit, curveEmit, popEmit];
