// Particles: Forces. Each is one pass over the particles; each can work on everyone, one group, or more on some.
import { R, S, B, G } from '../kit.js';
import {
  opDef,
  MESHES,
  CURVES,
  SCAN_ACTIONS,
  scanUniforms,
  scanSamplers,
  pathUniforms,
  pathArrays,
  FINGER_GLSL,
  fingerUniform,
} from './common.js';
import { ownRT } from './core.js';

const F = 'popforce';
const CENTRE = (y = 0) => [
  R('cx', 'Centre left / right', -2, 2, 0),
  R('cy', 'Centre up / down', -2, 2, y),
  R('cz', 'Centre near / far', -2, 2, 0),
];
const AXIS = (x = 0, y = 1, z = 0) => [R('ax', 'Axis X', -1, 1, x), R('ay', 'Axis Y', -1, 1, y), R('az', 'Axis Z', -1, 1, z)];

const axial = opDef({
  type: 'popaxial',
  label: 'Axial force',
  cat: F,
  desc: 'Swirls particles round an axis, pulls them in towards it (or pushes them out) and moves them along it, like a spinning column.',
  params: [
    G('Axis'),
    ...CENTRE(),
    ...AXIS(),
    G('Force'),
    R('swirl', 'Swirl', -6, 6, 2),
    R('pull', 'Pull in', -4, 4, 0.6),
    R('along', 'Move along the axis', -3, 3, 0),
  ],
  body: `void op(inout Pt q){
  vec3 A=normalize(vec3(p_ax,p_ay,p_az)+1e-5), d=q.p-vec3(p_cx,p_cy,p_cz), r=d-A*dot(d,A); float l=length(r)+1e-4;
  q.v+=(normalize(cross(A,r)+1e-6)*p_swirl - r/l*p_pull + A*p_along)*q.k*uDt; }`,
});

const buoyancy = opDef({
  type: 'popbuoy',
  label: 'Buoyancy',
  cat: F,
  desc: 'A water surface: below it particles float up and slow down as if in liquid, above it they fall. The surface can have waves.',
  params: [
    G('Water'),
    R('level', 'Water level', -1.5, 1.5, -0.3),
    R('lift', 'Float up', 0, 8, 2.5),
    R('wdrag', 'Thickness of the liquid', 0, 8, 2),
    R('waves', 'Waves', 0, 1, 0.3),
    R('wspeed', 'Wave speed', 0, 4, 1),
  ],
  body: `void op(inout Pt q){
  float surf=p_level+sin(q.p.x*3.+uTime*p_wspeed)*.1*p_waves+sin(q.p.z*4.3-uTime*p_wspeed*1.3)*.06*p_waves;
  float under=clamp((surf-q.p.y)*6.,0.,1.);
  q.v.y+=p_lift*under*q.k*uDt; q.v*=mix(1.,exp(-p_wdrag*uDt),under*q.k); }`,
});

const collision = opDef({
  type: 'popcollide',
  label: 'Collision',
  cat: F,
  desc: 'Particles bounce off a floor, the walls of a box, a ball in the way, or stay inside a ball. Choose how bouncy and slippery, or have them stick or disappear when they hit. Hits can be counted into custom data 2.',
  params: [
    G('Collide with'),
    S('shape', 'Shape', ['Floor', 'Walls of a box', 'A ball in the way', 'Inside a ball'], 0),
    ...CENTRE(-0.6),
    R('size', 'Size', 0.05, 3, 0.6),
    G('When they hit'),
    S('hit', 'Then', ['Bounce', 'Stick', 'Disappear'], 0),
    R('bounce', 'Bounciness', 0, 1.2, 0.55),
    R('friction', 'Friction', 0, 1, 0.1),
    B('count', 'Count hits in custom data 2'),
  ],
  body: `void op(inout Pt q){
  int s=int(p_shape+.5); vec3 c=vec3(p_cx,p_cy,p_cz), d=q.p-c; vec3 n=vec3(0.); float pen=0.;
  if(s==0){ pen=c.y-q.p.y; n=vec3(0.,1.,0.); }
  else if(s==1){ vec3 B=vec3(p_size*uAspect,p_size,p_size); vec3 o=abs(d)-B; int i=o.x>o.y?(o.x>o.z?0:2):(o.y>o.z?1:2);
    pen=o[i]; n=vec3(0.); n[i]=-sign(d[i]); }
  else if(s==2){ float l=length(d)+1e-5; pen=p_size-l; n=d/l; }
  else { float l=length(d)+1e-5; pen=l-p_size; n=-d/l; }
  if(pen>0.){
    q.p+=n*pen;
    float vn=dot(q.v,n);
    if(vn<0.){
      int h=int(p_hit+.5);
      if(h==2){ q.life=0.; return; }
      vec3 vt=q.v-n*vn;
      q.v= h==1? vec3(0.) : vt*(1.-p_friction) - n*vn*p_bounce;
      if(p_count>.5) q.a.z+=1.;
    }
  } }`,
});

const curl = opDef({
  type: 'popcurl',
  label: 'Curl noise',
  cat: F,
  desc: 'Smooth swirling flow that never bunches particles up: the classic smoke and magic-dust motion.',
  params: [
    G('Flow'),
    R('amount', 'Strength', 0, 6, 1.2),
    R('scale', 'Size of the swirls', 0.2, 8, 1.6),
    R('speed', 'Changes over time', 0, 3, 0.3),
    B('steer', 'Follow the flow exactly (no momentum)'),
  ],
  body: `void op(inout Pt q){
  vec3 f=curl3(q.p*p_scale+vec3(0.,0.,uTime*p_speed))*p_amount*.25;
  if(p_steer>.5) q.v=mix(q.v,f,clamp(q.k*uDt*8.,0.,1.)); else q.v+=f*q.k*uDt*4.; }`,
});

const custom = opDef({
  type: 'popcustom',
  label: 'Custom data',
  cat: F,
  inputs: 2,
  inputNames: ['particles', 'picture (optional)'],
  desc: 'Stores a number on every particle (custom data 1 or 2): random, age, speed, height, distance, noise, colour brightness, or the brightness of a picture where the particle is. Other nodes can then use it: strength per particle, Group rules, Scale.',
  params: [
    G('Store'),
    S('target', 'Into', ['Custom data 1', 'Custom data 2', 'Both'], 0),
    S(
      'source',
      'Value',
      [
        'Random per particle',
        'Age (0 to 1)',
        'Speed',
        'Height',
        'Distance from the centre',
        'Noise',
        'Colour brightness',
        'Picture brightness where it is',
        'A fixed number',
        'A wave over time',
      ],
      0,
    ),
    S('how', 'How', ['Set', 'Add', 'Multiply', 'Ease towards'], 0),
    R('mul', 'Multiply by', -4, 4, 1),
    R('add', 'Add', -2, 2, 0),
    R('nscale', 'Noise size', 0.2, 8, 2),
  ],
  body: `void op(inout Pt q){
  int s=int(p_source+.5); float v=0.;
  if(s==0) v=h11(q.seed*17.3+.2);
  else if(s==1) v=q.age/max(q.life,1e-4);
  else if(s==2) v=length(q.v);
  else if(s==3) v=q.p.y*.5+.5;
  else if(s==4) v=length(q.p);
  else if(s==5) v=fbm3(q.p*p_nscale+vec3(0.,0.,uTime*.3))*.5+.5;
  else if(s==6) v=luma(q.c.rgb);
  else if(s==7) v=luma(texture(uIn1,vec2(q.p.x/uAspect*.5+.5,q.p.y*.5+.5)).rgb);
  else if(s==8) v=1.;
  else v=sin(uTime*TAU*.5+q.seed*TAU)*.5+.5;
  v=v*p_mul+p_add;
  int h=int(p_how+.5), t=int(p_target+.5);
  for(int i=0;i<2;i++){
    if(t==0&&i==1 || t==1&&i==0) continue;
    float o=i==0?q.a.y:q.a.z;
    o= h==0? v : h==1? o+v*uDt : h==2? o*v : mix(o,v,clamp(uDt*3.,0.,1.));
    o=mix(i==0?q.a.y:q.a.z,o,q.k);
    if(i==0) q.a.y=o; else q.a.z=o;
  } }`,
  samplers: c => ({ uIn1: c.ins[1]?.tex }),
});

const avoid = opDef({
  type: 'popavoid',
  label: 'Avoid',
  cat: F,
  desc: 'Particles steer away from a point, a ball, or your finger on the output, smoothly, before they get there.',
  params: [
    G('Avoid'),
    S('what', 'What', ['A point', 'A ball', 'My finger'], 2),
    ...CENTRE(),
    R('rad', 'How far away they notice', 0.05, 2, 0.45),
    R('amount', 'Strength', 0, 20, 6),
  ],
  extra: FINGER_GLSL,
  body: `void op(inout Pt q){
  int w=int(p_what+.5); vec3 c=w==2?uFinger.xyz:vec3(p_cx,p_cy,p_cz); if(w==2&&uFinger.w<.5) return;
  vec3 d=q.p-c; if(w==2) d.z*=.3; float l=length(d)+1e-4, r=p_rad+(w==1?p_rad*.5:0.);
  float f=smoothstep(r,r*.2,l);
  q.v+=d/l*f*p_amount*q.k*uDt; }`,
  uniforms: c => fingerUniform(c),
});

const radial = opDef({
  type: 'popradial',
  label: 'Radial force',
  cat: F,
  desc: 'Pushes particles straight out from a point, or pulls them in (negative strength), weaker or stronger with distance.',
  params: [
    G('Force'),
    ...CENTRE(),
    R('amount', 'Strength (minus pulls in)', -8, 8, -1.5),
    S('fall', 'With distance', ['Same everywhere', 'Weaker far away', 'Only near the centre'], 0),
    R('rad', 'Reach', 0.05, 3, 1),
  ],
  body: `void op(inout Pt q){
  vec3 d=q.p-vec3(p_cx,p_cy,p_cz); float l=length(d)+1e-4; int f=int(p_fall+.5);
  float w= f==0?1. : f==1? 1./(1.+l*l/(p_rad*p_rad)) : smoothstep(p_rad,0.,l);
  q.v+=d/l*p_amount*w*q.k*uDt; }`,
});

const wind = opDef({
  type: 'popwind',
  label: 'Wind',
  cat: F,
  desc: 'Moving air that carries particles along at its own speed, with gusts that come and go.',
  params: [
    G('Wind'),
    R('wx', 'Blows left / right', -4, 4, 1),
    R('wy', 'Blows up / down', -4, 4, 0),
    R('wz', 'Blows near / far', -4, 4, 0),
    R('grip', 'How much it carries them', 0, 6, 1.2),
    R('gust', 'Gusts', 0, 2, 0.6),
    R('gspeed', 'Gust speed', 0, 4, 1),
  ],
  body: `void op(inout Pt q){
  vec3 W=vec3(p_wx,p_wy,p_wz); float g=1.+p_gust*vn3(q.p*.7-W*uTime*.2+vec3(0.,0.,uTime*p_gspeed));
  q.v+=(W*g-q.v)*clamp(p_grip*uDt*q.k,0.,1.); }`,
});

const flock = opDef({
  type: 'popflock',
  label: 'Flock',
  cat: F,
  desc: 'Particles behave like birds or fish: they keep a little space, line up with their neighbours and stay together. Each particle looks at a handful of others every frame.',
  params: [
    G('Flock'),
    R('rad', 'How far they see', 0.05, 1.5, 0.35),
    R('sep', 'Keep apart', 0, 6, 1.5),
    R('align', 'Line up', 0, 6, 1.5),
    R('coh', 'Stay together', 0, 6, 1),
    R('speed', 'Cruising speed', 0, 3, 0.6),
    R('look', 'Neighbours checked', 4, 24, 12, 1),
  ],
  body: `void op(inout Pt q){
  vec3 sep=vec3(0.), al=vec3(0.), cen=vec3(0.); float n=0.;
  for(int i=0;i<24;i++){ if(float(i)>=p_look) break;
    float id=floor(h11(q.id*.0137+float(i)*1.731+floor(uTime*4.)*.37)*uCount); ivec2 ij=ivec2(int(mod(id,256.)),int(floor(id/256.)));
    vec4 P=texelFetch(sP,ij,0), V=texelFetch(sV,ij,0); if(!(V.w>0.&&P.w<V.w)||id==q.id) continue;
    vec3 d=q.p-P.xyz; float l=length(d); if(l>p_rad) continue;
    sep+=d/(l*l+.002); al+=V.xyz; cen+=P.xyz; n+=1.; }
  if(n>0.){ al/=n; cen/=n; q.v+=(sep*p_sep*.02+(al-q.v)*p_align*.5+(cen-q.p)*p_coh)*q.k*uDt; }
  float s=length(q.v); if(s>1e-4) q.v=mix(q.v,q.v/s*p_speed,clamp(uDt*q.k,0.,1.)); }`,
});

// signed distance to the shapes particles can follow (the analytic ones of the Mesh list)
const SDF_GLSL = `
float sdShape(int m, vec3 p){
  if(m==1){ vec3 d=abs(p)-vec3(.6); return length(max(d,0.))+min(max(d.x,max(d.y,d.z)),0.); }
  if(m==2){ vec2 t=vec2(length(p.xz)-.62,p.y); return length(t)-.26; }
  if(m==4){ float h=clamp((p.y+.7)/1.4,0.,1.); return max(length(p.xz)-.7*(1.-h), abs(p.y)-.7); }
  if(m==5){ return max(length(p.xz)-.55, abs(p.y)-.7); }
  if(m==7){ return (abs(p.x)+abs(p.y)+abs(p.z)-.85)*.577; }
  if(m==8){ return (p.y-.135*sin(p.x/.9*4.)*cos(p.z/.9*3.))*.7; }
  return length(p)-.8;
}
vec3 sdNormal(int m, vec3 p){ const float e=.01; return normalize(vec3(sdShape(m,p+vec3(e,0.,0.))-sdShape(m,p-vec3(e,0.,0.)),sdShape(m,p+vec3(0.,e,0.))-sdShape(m,p-vec3(0.,e,0.)),sdShape(m,p+vec3(0.,0.,e))-sdShape(m,p-vec3(0.,0.,e)))+1e-6); }`;
const SURF = ['Ball', 'Cube', 'Donut', 'Cone', 'Cylinder', 'Diamond', 'Wavy sheet'];
const SURF_IDX = '(0,1,2,4,5,7,8)';
const followSurface = opDef({
  type: 'popfollowsurf',
  label: 'Follow surface',
  cat: F,
  desc: 'Particles are drawn onto the surface of a shape and slide over it, so they cover it like a skin of light that flows.',
  params: [
    G('Surface'),
    S('shape', 'Shape', SURF, 0),
    R('size', 'Shape size', 0.2, 3, 1),
    R('turn', 'Turning', -90, 90, 15, 1, '°/s'),
    G('Force'),
    R('pull', 'Pull onto the surface', 0, 40, 12),
    R('stick', 'Stay on it', 0, 10, 3),
    R('slide', 'Flow around it', -4, 4, 1),
    R('off', 'Float above it', -0.3, 0.5, 0),
  ],
  extra: SDF_GLSL,
  body: `void op(inout Pt q){
  int ms[7]=int[7]${SURF_IDX}; int m=ms[clamp(int(p_shape+.5),0,6)];
  mat3 M=rotY(radians(uTime*p_turn)); mat3 Mi=transpose(M);
  vec3 lp=Mi*q.p/p_size; float d=sdShape(m,lp)*p_size-p_off; vec3 n=M*sdNormal(m,lp);
  vec3 vn=n*dot(q.v,n);
  q.v+=(-n*d*p_pull - vn*p_stick + normalize(cross(n,vec3(0.,1.,0.))+cross(n,vec3(.3,0.,1.))*.3+1e-5)*p_slide)*q.k*uDt; }`,
});

const followCurve = opDef({
  type: 'popfollowcurve',
  label: 'Follow curve',
  cat: F,
  desc: 'Particles are pulled onto a curve and flow along it like traffic on a road: circle, helix, knot, heart, or a path you draw with your finger on the output.',
  params: [
    G('Curve'),
    S('curve', 'Curve', CURVES, 1),
    R('size', 'Curve size', 0.2, 3, 1),
    R('tube', 'Width of the stream', 0, 0.6, 0.05),
    G('Force'),
    R('pull', 'Pull onto the curve', 0, 30, 6),
    R('flow', 'Flow along it', -4, 4, 1.2),
    R('damp', 'Calm', 0, 10, 2),
  ],
  body: `void op(inout Pt q){
  int t=int(p_curve+.5); vec3 lp=q.p/p_size; float bs=0., bd=1e9;
  for(int i=0;i<48;i++){ float s=(float(i)+.5)/48.; float d=distance(curveAt(t,s),lp); if(d<bd){ bd=d; bs=s; } }
  for(int i=0;i<2;i++){ float h=.01/float(i+1); float a=distance(curveAt(t,bs-h),lp), b=distance(curveAt(t,bs+h),lp); bs+= a<b? -h*.5 : h*.5; }
  vec3 c=curveAt(t,bs)*p_size, T=curveTan(t,bs); vec3 d=c-q.p; float l=length(d);
  vec3 pull=l>p_tube? d*(1.-p_tube/max(l,1e-4)) : vec3(0.);
  q.v+=(pull*p_pull + T*p_flow*2. - q.v*p_damp*.5)*q.k*uDt; }`,
  uniforms: (c, P) => ((P.curve | 0) === 9 ? pathUniforms(c) : {}),
  arrays: (c, P) => ((P.curve | 0) === 9 ? pathArrays(c) : null),
});

const turbulence = opDef({
  type: 'popturb',
  label: 'Turbulence',
  cat: F,
  desc: 'Rough, jittery noise that shakes particles about: fire, sparks, a fizzing cloud.',
  params: [
    G('Shake'),
    R('amount', 'Strength', 0, 10, 2),
    R('scale', 'Size of the noise', 0.2, 12, 3),
    R('speed', 'How fast it changes', 0, 8, 2),
  ],
  body: `void op(inout Pt q){ q.v+=nvec(q.p*p_scale+vec3(uTime*p_speed,-uTime*p_speed*.7,uTime*p_speed*.4))*p_amount*q.k*uDt; }`,
});

// Optical flow: works out the motion in a video (Lucas-Kanade, as in the Optical flow node) and pushes particles with it
const FLOW_FRAG = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uIn0, uPrev; uniform vec2 uRes; uniform float uGain;
float L(sampler2D t,vec2 uv){ return dot(texture(t,uv).rgb,vec3(.299,.587,.114)); }
void main(){
  vec2 px=2./uRes; float sxx=0.,sxy=0.,syy=0.,sxt=0.,syt=0.;
  for(int j=-2;j<=2;j++) for(int i=-2;i<=2;i++){
    vec2 uv=vUv+vec2(float(i),float(j))*px;
    float ix=(L(uIn0,uv+vec2(px.x,0.))-L(uIn0,uv-vec2(px.x,0.)))*.5, iy=(L(uIn0,uv+vec2(0.,px.y))-L(uIn0,uv-vec2(0.,px.y)))*.5, it=L(uIn0,uv)-L(uPrev,uv);
    sxx+=ix*ix; sxy+=ix*iy; syy+=iy*iy; sxt+=ix*it; syt+=iy*it; }
  float det=sxx*syy-sxy*sxy+.003;
  o=vec4(clamp(vec2(-(syy*sxt-sxy*syt),-(sxx*syt-sxy*sxt))/det*uGain,-2.,2.),0.,1.); }`;
const opticalFlow = opDef({
  type: 'popflow',
  label: 'Optical flow',
  cat: F,
  inputs: 2,
  inputNames: ['particles', 'video that moves them'],
  desc: 'Particles are pushed by real movement in a video or the camera: wave your hand and the particles in front of it get swept along.',
  params: [
    G('Movement'),
    R('gain', 'Sensitivity', 0.2, 12, 3),
    R('amount', 'Push', 0, 10, 3),
    R('grip', 'How quickly they follow', 0, 10, 3),
  ],
  body: `void op(inout Pt q){
  vec2 f=texture(uIn1,vec2(q.p.x/uAspect*.5+.5,q.p.y*.5+.5)).xy; float w=smoothstep(.01,.08,length(f));
  q.v.xy+=(f*p_amount-q.v.xy)*clamp(p_grip*uDt*q.k*w,0.,1.); }`,
  samplers: c => {
    const v = c.ins[1];
    if (!v) return { uIn1: null };
    const w = Math.max(16, c.W >> 1),
      h = Math.max(16, c.H >> 1),
      flow = ownRT(c, 'flow', w, h),
      prev = ownRT(c, 'prev', w, h);
    c.eng.pass('pop:flow', FLOW_FRAG, flow, { uRes: [w, h], uGain: c.P.gain }, { uIn0: v.tex, uPrev: c.state.hasPrev ? prev.tex : v.tex });
    c.eng.copy(v, prev);
    c.state.hasPrev = true;
    return { uIn1: flow.tex };
  },
});

const field3d = opDef({
  type: 'popfield',
  label: '3D field',
  cat: F,
  desc: 'A flow field filling space: a tornado, a sink, a saddle, a gyroid, or a strange attractor (Lorenz, Thomas, Aizawa) that draws beautiful looping shapes as particles follow it.',
  params: [
    G('Field'),
    S(
      'field',
      'Field',
      [
        'Tornado',
        'Sink to the centre',
        'Saddle',
        'Source and sink',
        'Gyroid flow',
        'Waves',
        'Lorenz attractor',
        'Thomas attractor',
        'Aizawa attractor',
      ],
      6,
    ),
    R('amount', 'Strength', 0, 5, 1),
    R('scale', 'Field size', 0.2, 3, 1),
    S('mode', 'How', ['Steer them along it', 'Push them (keeps momentum)'], 0),
  ],
  body: `vec3 fieldAt(int f, vec3 p){
  if(f==0) return vec3(-p.z,0.,p.x)*2.+vec3(-p.x,.6,-p.z)*.6/(1.+dot(p.xz,p.xz));
  if(f==1) return -p*1.5;
  if(f==2) return vec3(p.x,-p.y,0.)*1.5+vec3(0.,0.,-p.z);
  if(f==3){ vec3 a=p-vec3(-.6,0.,0.), b=p-vec3(.6,0.,0.); return a/(dot(a,a)+.05)*.3-b/(dot(b,b)+.05)*.3; }
  if(f==4){ vec3 q=p*3.; return vec3(cos(q.y)-sin(q.z),cos(q.z)-sin(q.x),cos(q.x)-sin(q.y))*.6; }
  if(f==5) return vec3(sin(p.y*4.+uTime),sin(p.z*4.+uTime*1.3),sin(p.x*4.-uTime*.7))*.6;
  // Lorenz, stood upright so its two wings face you (its z is up the screen, its y goes into it), sized to fit the
  // picture, and run fast enough that a particle goes round a wing every couple of seconds
  if(f==6){ vec3 q=vec3(p.x,p.z,p.y)*30.+vec3(0.,0.,26.); vec3 d=vec3(10.*(q.y-q.x),q.x*(28.-q.z)-q.y,q.x*q.y-8./3.*q.z); return vec3(d.x,d.z,d.y)/30.*.45; }
  if(f==7){ vec3 q=p*5.; return vec3(sin(q.y)-.19*q.x,sin(q.z)-.19*q.y,sin(q.x)-.19*q.z)*.6; }
  // Aizawa, stood upright like Lorenz: its axis (z) up the screen, so you see the ball with the tube through it,
  // centred and sized to fit the picture
  vec3 q=vec3(p.x,p.z,p.y)*2.4+vec3(0.,0.,.7); float a=.95,b=.7,c=.6,d=3.5,e=.25,f2=.1;
  vec3 v=vec3((q.z-b)*q.x-d*q.y, d*q.x+(q.z-b)*q.y, c+a*q.z-q.z*q.z*q.z/3.-(q.x*q.x+q.y*q.y)*(1.+e*q.z)+f2*q.z*q.x*q.x*q.x);
  return vec3(v.x,v.z,v.y)*.33;
}
// the attractors have a size of their own, so they are fitted to the narrower side of the picture: a butterfly
// that fills a landscape picture would be cut off at the sides of a phone's
vec3 flowAt(int f, vec3 x){ float s=p_scale*(f>=6? min(uAspect,1.) : 1.); return fieldAt(f,x/s)*s*p_amount; }
void op(inout Pt q){
  int f=int(p_field+.5);
  if(f>=6 && p_mode<.5){
    // a strange attractor is followed exactly, in small steps, rather than steered towards: it pulls particles
    // in faster than steering can turn them, and the lag flung them off it to infinity
    if(uDt<=0.) return;
    vec3 x=q.p; float h=uDt*.25;
    for(int i=0;i<4;i++){ vec3 k1=flowAt(f,x); x+=flowAt(f,x+k1*h*.5)*h; }
    q.v=mix(q.v,(x-q.p)/uDt,clamp(q.k,0.,1.));
    return;
  }
  vec3 v=flowAt(f,q.p);
  if(p_mode<.5) q.v=mix(q.v,v,clamp(uDt*6.*q.k,0.,1.)); else q.v+=v*q.k*uDt*3.; }`,
});

const vortex = opDef({
  type: 'popvortex',
  label: 'Vortex',
  cat: F,
  desc: 'A whirlpool: fast near the middle, slower further out, sucking particles in and lifting them along its axis, like water down a drain or a tornado. Its axis points through the screen to begin with, so a picture swirls round like water in a drain; point it up (Axis Y) for a tornado.',
  params: [
    G('Vortex'),
    ...CENTRE(),
    ...AXIS(0, 0, 1), // through the screen, so on a picture it is a whirlpool you look into
    R('amount', 'Spin', -8, 8, 1.5),
    R('core', 'Size of the eye', 0.02, 1, 0.2),
    R('suck', 'Suck in', -3, 3, 0.5),
    R('lift', 'Lift', -3, 3, 0.4),
  ],
  body: `void op(inout Pt q){
  vec3 A=normalize(vec3(p_ax,p_ay,p_az)+1e-5), d=q.p-vec3(p_cx,p_cy,p_cz), r=d-A*dot(d,A); float l=length(r)+1e-4;
  float sp= l<p_core? l/p_core : p_core/l;
  q.v+=(normalize(cross(A,r)+1e-6)*p_amount*sp - r/l*p_suck*sp + A*p_lift*sp)*q.k*uDt*3.; }`,
});

// FLIP fluid: particles carry the water; each frame their motion is put on a grid, made incompressible there
// (pressure solve), and the change is handed back to the particles (FLIP), blended with the grid motion (PIC).
const SPLAT_VERT = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D sP, sV; uniform vec2 uDom; out vec4 vv;
void main(){ int i=gl_VertexID; ivec2 ij=ivec2(i%256,i/256); vec4 P=texelFetch(sP,ij,0), V=texelFetch(sV,ij,0);
  gl_PointSize=3.; gl_Position=vec4(2.,2.,2.,1.); if(!(V.w>0.&&P.w<V.w)) return;
  gl_Position=vec4(P.xy/uDom,0.,1.); vv=vec4(V.xy,1.,0.); }`;
const SPLAT_FRAG = `#version 300 es
precision highp float; in vec4 vv; out vec4 o;
void main(){ vec2 q=gl_PointCoord-.5; float w=max(0.,1.-length(q)*2.); o=vec4(vv.xy*w,w,0.); }`;
const GRID_HEAD = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform vec2 uRes; uniform float uDt, uGrav, uWalls; uniform vec4 uFinger, uFingerV; uniform vec2 uDom;
vec2 px(){ return 1./uRes; }
float wallAt(vec2 uv){ return uWalls>.5 && (uv.x<0.||uv.x>1.||uv.y<0.||uv.y>1.) ? 1. : 0.; }
`;
const GRID_FORCES = `${GRID_HEAD} uniform sampler2D uSplat;
void main(){ vec4 s=texture(uSplat,vUv); vec2 v=s.z>1e-4? s.xy/s.z : vec2(0.); vec2 raw=v;
  float fluid=step(.05,s.z);
  v.y+=uGrav*uDt*fluid;
  if(uFinger.w>.5){ vec2 wp=(vUv*2.-1.)*uDom; float d=length(wp-uFinger.xy); v+=uFingerV.xy*exp(-d*d/.02)*.8; }
  vec2 g=vUv*uRes; if(uWalls>.5){ if(g.x<1.&&v.x<0.) v.x=0.; if(g.x>uRes.x-1.&&v.x>0.) v.x=0.; if(g.y<1.&&v.y<0.) v.y=0.; if(g.y>uRes.y-1.&&v.y>0.) v.y=0.; }
  o=vec4(v,raw); }`;
const GRID_DIV = `${GRID_HEAD} uniform sampler2D uVel, uSplat; uniform float uStiff, uRest;
vec2 V(vec2 uv){ return wallAt(uv)>.5? vec2(0.) : texture(uVel,uv).xy; }
void main(){ vec2 e=px(); float d=(V(vUv+vec2(e.x,0.)).x-V(vUv-vec2(e.x,0.)).x+V(vUv+vec2(0.,e.y)).y-V(vUv-vec2(0.,e.y)).y)*.5;
  float w=texture(uSplat,vUv).z;
  // crowded cells push outwards, so the liquid keeps its volume even with few pressure steps
  o=vec4(d-uStiff*max(w-uRest,0.),step(.05,w),0.,1.); }`;
const GRID_JACOBI = `${GRID_HEAD} uniform sampler2D uP, uDiv;
float Pr(vec2 uv, float self){ return wallAt(uv)>.5? self : texture(uP,uv).x; }
void main(){ vec2 e=px(); vec2 dv=texture(uDiv,vUv).xy; float me=texture(uP,vUv).x;
  if(dv.y<.5){ o=vec4(0.); return; }
  float p=(Pr(vUv+vec2(e.x,0.),me)+Pr(vUv-vec2(e.x,0.),me)+Pr(vUv+vec2(0.,e.y),me)+Pr(vUv-vec2(0.,e.y),me)-dv.x)*.25; o=vec4(p,0.,0.,1.); }`;
const GRID_PROJECT = `${GRID_HEAD} uniform sampler2D uP, uVel;
float Pr(vec2 uv, float self){ return wallAt(uv)>.5? self : texture(uP,uv).x; }
void main(){ vec2 e=px(); float me=texture(uP,vUv).x; vec4 v=texture(uVel,vUv);
  vec2 g=vec2(Pr(vUv+vec2(e.x,0.),me)-Pr(vUv-vec2(e.x,0.),me),Pr(vUv+vec2(0.,e.y),me)-Pr(vUv-vec2(0.,e.y),me))*.5;
  o=vec4(v.xy-g,v.zw); }`;
const flip = opDef({
  type: 'popflip',
  label: 'FLIP fluid',
  cat: F,
  desc: 'Turns the particles into a splashing liquid (the FLIP method used in film effects): they fall, pile up, slosh and splash inside the frame, and keep their volume. Drag a finger on the output to stir the water.',
  params: [
    G('Liquid'),
    R('gravity', 'Gravity', -6, 6, -2.5),
    R('flip', 'Splashy (FLIP) or calm (PIC)', 0, 1, 0.92),
    S('res', 'Detail', ['Rough (fastest)', 'Medium', 'Fine'], 1),
    R('iters', 'Pressure steps', 4, 60, 30, 1),
    R('vol', 'Keeps its volume', 0, 2, 0.3),
    R('rest', 'Particles per cell', 0.2, 8, 3),
    R('dom', 'Tank size', 0.3, 1.5, 0.95),
    B('walls', 'Tank walls', true),
    B('flat', 'Keep it flat (2D)', true),
    R('stir', 'Finger stirs the water', 0, 4, 1.5),
  ],
  body: `void op(inout Pt q){
  vec2 dom=vec2(uAspect,1.)*p_dom; vec2 uv=q.p.xy/dom*.5+.5;
  vec4 nw=texture(uIn1,uv), od=texture(uIn2,uv);
  vec2 pic=nw.xy, fl=q.v.xy+(nw.xy-od.zw);
  q.v.xy=mix(q.v.xy,mix(pic,fl,p_flip),q.k);
  if(p_flat>.5){ q.v.z*=exp(-6.*uDt); q.p.z*=exp(-3.*uDt); }
  if(p_walls>.5){ vec2 lim=dom*.995;
    if(q.p.x<-lim.x){ q.p.x=-lim.x; q.v.x=abs(q.v.x)*.2; } if(q.p.x>lim.x){ q.p.x=lim.x; q.v.x=-abs(q.v.x)*.2; }
    if(q.p.y<-lim.y){ q.p.y=-lim.y; q.v.y=abs(q.v.y)*.2; } if(q.p.y>lim.y){ q.p.y=lim.y; q.v.y=-abs(q.v.y)*.2; } } }`,
  samplers(c, P, s) {
    const eng = c.eng,
      gl = eng.gl,
      gh = [48, 96, 160][P.res | 0] || 96,
      gw = Math.max(8, Math.round(gh * c.aspect)),
      dom = [c.aspect * P.dom, P.dom];
    const splat = ownRT(c, 'splat', gw, gh),
      vel = ownRT(c, 'vel', gw, gh),
      div = ownRT(c, 'div', gw, gh),
      pa = ownRT(c, 'pa', gw, gh),
      pb = ownRT(c, 'pb', gw, gh),
      nv = ownRT(c, 'nv', gw, gh);
    // 1. particles' motion onto the grid
    const sp = eng.program('pop:flipsplat', { vert: SPLAT_VERT, frag: SPLAT_FRAG });
    if (!sp) return c.fail?.() || {};
    gl.useProgram(sp.prog);
    gl.bindFramebuffer(gl.FRAMEBUFFER, splat.fbo);
    gl.viewport(0, 0, gw, gh);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    eng.setUniforms(sp, { uDom: dom }, { sP: s.P, sV: s.V });
    gl.drawArrays(gl.POINTS, 0, s.n);
    gl.disable(gl.BLEND);
    // 2. forces, 3. pressure, 4. make it incompressible
    const st = c.state,
      now = fingerUniform(c).uFinger,
      last = st.lastFinger || now,
      dt = Math.max(1 / 120, Math.min(1 / 15, c.t - (st.flipT ?? c.t - 1 / 60)));
    st.flipT = c.t;
    st.lastFinger = now;
    const fv =
      now[3] > 0.5 && last[3] > 0.5 ? [((now[0] - last[0]) / dt) * P.stir, ((now[1] - last[1]) / dt) * P.stir, 0, 0] : [0, 0, 0, 0];
    const U = {
      uRes: [gw, gh],
      uDt: dt,
      uGrav: P.gravity,
      uWalls: P.walls ? 1 : 0,
      uFinger: now,
      uFingerV: fv,
      uDom: dom,
      uStiff: P.vol,
      uRest: P.rest,
    };
    eng.pass('pop:flipf', GRID_FORCES, vel, U, { uSplat: splat.tex });
    eng.pass('pop:flipd', GRID_DIV, div, U, { uVel: vel.tex, uSplat: splat.tex });
    let a = pa,
      b = pb;
    gl.bindFramebuffer(gl.FRAMEBUFFER, a.fbo);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    for (let i = 0; i < (P.iters | 0); i++) {
      eng.pass('pop:flipj', GRID_JACOBI, b, U, { uP: a.tex, uDiv: div.tex });
      [a, b] = [b, a];
    }
    eng.pass('pop:flipp', GRID_PROJECT, nv, U, { uP: a.tex, uVel: vel.tex });
    // the particle pass reads the new grid motion and the motion before the solve
    return { uIn1: nv.tex, uIn2: vel.tex };
  },
});

const meshAttract = opDef({
  type: 'popattract',
  label: 'Mesh attractor',
  cat: F,
  desc: 'Every particle is pulled to its own spot on a 3D shape (or your own 3D scan), so a cloud of particles gathers into the shape. Morph between two shapes and the particles fly from one to the other.',
  actions: SCAN_ACTIONS,
  params: [
    G('Shape'),
    S('shape', 'Shape', MESHES, 6),
    S('morph', 'Morph', ['Just this shape', 'Back and forth with a second shape'], 0),
    S('shape2', 'Second shape', MESHES, 0),
    R('mspeed', 'Morph speed', 0.02, 2, 0.2),
    R('size', 'Shape size', 0.2, 3, 1),
    R('turn', 'Turning', -90, 90, 20, 1, '°/s'),
    G('Pull'),
    R('pull', 'Pull', 0, 40, 8),
    R('damp', 'Calm', 0, 12, 3),
    R('jitter', 'Shimmer', 0, 1, 0.05),
  ],
  body: `void op(inout Pt q){
  vec3 r=h13(q.seed*7.7+.1), n; int m=int(p_shape+.5);
  vec3 T=meshAt(m,r,n);
  if(p_morph>.5){ vec3 n2; vec3 T2=meshAt(int(p_shape2+.5),r,n2); float k=smoothstep(.15,.85,sin(uTime*p_mspeed*TAU)*.5+.5); T=mix(T,T2,k); }
  T=rotY(radians(uTime*p_turn))*T*p_size + unitRand(q.seed*3.+floor(uTime*8.))*p_jitter*.05;
  q.v+=((T-q.p)*p_pull - q.v*p_damp)*q.k*uDt; }`,
  uniforms: (c, P) => ((P.shape | 0) === 9 || (P.morph && (P.shape2 | 0) === 9) ? scanUniforms(c) : {}),
  samplers: (c, P) => ((P.shape | 0) === 9 || (P.morph && (P.shape2 | 0) === 9) ? scanSamplers(c) : {}),
});

export const FORCE_NODES = [
  axial,
  buoyancy,
  collision,
  curl,
  custom,
  avoid,
  radial,
  wind,
  flock,
  followSurface,
  followCurve,
  turbulence,
  opticalFlow,
  field3d,
  vortex,
  flip,
  meshAttract,
];
