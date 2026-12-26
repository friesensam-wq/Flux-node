// Node library. Shader nodes are GLSL bodies; params become `uniform float p_<key>` (colors: vec3).
import { R, S, C, B, T, G, CATS, HEADER, WRAPS, paramDecls, composeFrag, W, isSigDef, BLEND_MODES, TONE_MODES } from './kit.js';
import { MESH_NODES } from './mesh.js';
import { OVERLAY_NODES } from './overlay.js';
import { VISION_NODES } from './vision.js';
import { SOURCE_NODES } from './sources.js';
import { MOD_NODES } from './mods.js';
import { CHOP_NODES } from './chops.js';
import { FX2_NODES } from './packs/mosh-and-tape.js';
import { BODY_NODES } from './bodyhud.js';
import { FX3_NODES } from './packs/td-tops.js';
import { FX4_NODES } from './packs/raymarch-3d.js';
import { FX5_NODES } from './packs/generators-glitch-3d.js';
import { FX6_NODES } from './packs/finger-fx.js';
import { FX7_NODES } from './packs/picture-to-3d.js';
import { FX8_NODES } from './packs/organic.js';
import { FX9_NODES } from './packs/body-and-light.js';
import { FX10_NODES } from './packs/wire-and-sparkle.js';
import { FX11_NODES } from './packs/particle-studio.js';
import { LIGHT_EXTRUDE_NODES } from './packs/light-extrude.js';
import { FX12_NODES } from './packs/glitter.js';
import { FX13_NODES } from './packs/scan3d.js';
import { PORTRAIT_NODES } from './packs/glitch-portraits.js';
import { INST3D_NODES } from './packs/instance-3d.js';
import { LOOP_NODES } from './packs/loops.js';
import { TOUCH_NODES } from './packs/touch-ops.js';
import { CHOP_MORE } from './packs/chops-more.js';
import { SHADER_NODES } from './packs/shader-code.js';
import { SOUND_SPOT_NODES } from './packs/sound-spots.js';
import { MIDI_NODES } from './packs/midi-in.js';
import { BLOCK_NODES } from './packs/blocks.js';
import { POP_NODES } from './pops/index.js';
import { BUILD3D_NODES } from './packs/build-3d.js';
import { BUILD3D_TOOLS } from './packs/build-3d-tools.js';
import { CLONE3D_NODES } from './packs/clone-3d.js';
import { AXIOM_NODES } from './packs/axiom-3d.js';
import { TIDE_NODES } from './packs/tides-3d.js';
import { VBLOOM_NODES } from './packs/bloom-3d.js';
import { CELL_NODES } from './packs/cells-3d.js';
import { DATA_NODES } from './packs/data-art.js';
import { SEW_NODES } from './packs/embroidery.js';
import { CLOTH3D_NODES } from './packs/cloth-3d.js';
import { SMOKE3D_NODES } from './packs/smoke-3d.js';
import { TD_MORE_NODES } from './packs/td-more.js';
import { SOPS_MORE } from './packs/sops-more.js';
import { SOLID3D_NODES } from './packs/solid-3d.js';
import { FACE_NODES } from './packs/face-track.js';
import { POPCODE_NODES } from './packs/pop-code.js';
import { COLOUR_NODES } from './packs/colour-tools.js';
import { SCRIPT_NODES } from './packs/script-node.js';
import { MELT_NODES } from './packs/melt-3d.js';
export { R, S, C, B, T, G, CATS, HEADER, WRAPS, paramDecls, composeFrag, BLEND_MODES };

const GLSL_BLUR = hv => `
void main(){
  vec2 d=${hv}/uRes*p_radius; vec3 acc=vec3(0.); float w=0.;
  for(int i=-6;i<=6;i++){ float f=float(i)/6.; float k=exp(-f*f*3.2); acc+=texture(uIn0,vUv+d*f).rgb*k; w+=k; }
  fragColor=vec4(acc/w,1.);
}`;

const defs = [];
const add = d => defs.push(d);

// ------------------------------------------------------------------ GENERATORS
add({
  type: 'flow',
  label: 'Flow field',
  cat: 'gen',
  inputs: 0,
  desc: 'Domain-warped noise painted with three colors.',
  params: [
    R('scale', 'Scale', 0.5, 6, 2),
    R('speed', 'Speed', 0, 2, 0.35),
    R('warp', 'Warp', 0, 3, 1.2),
    R('detail', 'Detail', 1, 5, 4, 1),
    R('bands', 'Bands', 0.2, 5, 1.4),
    R('contrast', 'Contrast', 0.5, 3, 1.3),
    C('c1', 'Shadow', '#050816'),
    C('c2', 'Mid', '#6a35ff'),
    C('c3', 'Light', '#3ef0c4'),
  ],
  frag: `
float fbmD(vec2 p){float s=0.,a=.5,n=0.;for(int i=0;i<5;i++){if(float(i)>=p_detail)break;s+=a*vnoise(p);n+=a;p=p*2.03+vec2(17.1,9.7);a*=.5;}return s/n;}
void main(){
  vec2 p=(vUv-.5)*vec2(uAspect,1.)*p_scale; float t=uTime*p_speed; vec2 q=p;
  for(int i=0;i<3;i++){ vec2 w=vec2(fbmD(q+vec2(1.7,9.2)+.35*t),fbmD(q+vec2(8.3,2.8)-.29*t)); q+=p_warp*(w-.5); }
  float n=fbmD(q*1.2+t*.1); n=clamp((n-.5)*p_contrast+.5,0.,1.);
  float v=pow(mirr(vec2(n*p_bands)).x,1.8); vec3 col=ramp3(v,p_c1,p_c2,p_c3);
  fragColor=vec4(col,1.);
}`,
});

add({
  type: 'noise',
  label: 'Noise map',
  cat: 'gen',
  inputs: 0,
  desc: 'Grayscale noise. Good as a displacement map or mesh height.',
  params: [
    S('kind', 'Kind', ['Smooth', 'Ridged', 'Turbulent', 'Cells'], 0),
    R('scale', 'Scale', 0.5, 12, 3),
    R('speed', 'Speed', 0, 2, 0.3),
    R('detail', 'Detail', 1, 5, 4, 1),
    R('contrast', 'Contrast', 0.3, 4, 1.4),
    B('invert', 'Invert'),
    C('c1', 'Low', '#000000'),
    C('c2', 'High', '#ffffff'),
  ],
  frag: `
void main(){
  vec2 p=(vUv-.5)*vec2(uAspect,1.)*p_scale; float t=uTime*p_speed; float n=0.;
  if(p_kind<2.5 && p_kind>=-.5){
    float a=.5,s=0.,nn=0.; vec2 q=p+vec2(t,t*.7);
    for(int i=0;i<5;i++){ if(float(i)>=p_detail)break; float v=vnoise(q); if(p_kind>.5&&p_kind<1.5)v=1.-abs(v*2.-1.); else if(p_kind>1.5)v=abs(v*2.-1.); s+=a*v; nn+=a; q=q*2.03+vec2(9.1,3.7); a*=.5; }
    n=s/nn;
  } else {
    vec2 ip=floor(p),fp=fract(p); float d=8.;
    for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j); vec2 o=.5+.5*sin(t*2.+TAU*hash22(ip+g)); vec2 r=g+o-fp; d=min(d,dot(r,r)); }
    n=sqrt(d);
  }
  n=clamp((n-.5)*p_contrast+.5,0.,1.); if(p_invert>.5)n=1.-n;
  fragColor=vec4(mix(p_c1,p_c2,n),1.);
}`,
});

add({
  type: 'voronoi',
  label: 'Voronoi cells',
  cat: 'gen',
  inputs: 0,
  desc: 'Drifting cells with glowing seams.',
  params: [
    R('scale', 'Cells', 2, 24, 7),
    R('speed', 'Speed', 0, 2, 0.4),
    R('jitter', 'Jitter', 0, 1, 0.9),
    R('edge', 'Seam width', 0.01, 0.4, 0.08),
    S('mode', 'Mode', ['Color cells', 'Seams only', 'Depth'], 0),
    C('c1', 'Color A', '#0c1030'),
    C('c2', 'Color B', '#2cf0ff'),
  ],
  frag: `
void main(){
  vec2 p=(vUv-.5)*vec2(uAspect,1.)*p_scale; vec2 ip=floor(p),fp=fract(p); float d1=8.,d2=8.; vec2 id=vec2(0.);
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j); vec2 o=.5+.5*sin(uTime*p_speed+TAU*hash22(ip+g)); o=mix(vec2(.5),o,p_jitter); vec2 r=g+o-fp; float d=dot(r,r); if(d<d1){d2=d1;d1=d;id=ip+g;}else if(d<d2)d2=d; }
  float e=sqrt(d2)-sqrt(d1); float seam=1.-smoothstep(0.,p_edge,e); vec3 col;
  if(p_mode<.5) col=mix(p_c1,p_c2,hash21(id))*(1.-sqrt(d1)*.5)+p_c2*seam*.6;
  else if(p_mode<1.5) col=mix(p_c1,p_c2,seam);
  else col=mix(p_c1,p_c2,1.-sqrt(d1)*1.2);
  fragColor=vec4(col,1.);
}`,
});

add({
  type: 'tunnel',
  label: 'Tunnel rings',
  cat: 'gen',
  inputs: 0,
  desc: 'Repeating rings, boxes or hexagons rushing toward you.',
  params: [
    S('shape', 'Shape', ['Circle', 'Square', 'Hexagon', 'Diamond', 'Cross'], 0),
    R('count', 'Density', 1, 24, 8),
    R('speed', 'Speed', -3, 3, 0.6),
    R('thick', 'Thickness', 0.02, 0.5, 0.16),
    R('soft', 'Softness', 0.005, 0.5, 0.12),
    W(R('twist', 'Twist', -6, 6, 1.2), { shape: [1, 2, 3, 4] }),
    W(R('spin', 'Spin', -2, 2, 0.2), { shape: [1, 2, 3, 4] }),
    R('fade', 'Depth fade', 0, 4, 1.2),
    C('c1', 'Space', '#03030a'),
    C('c2', 'Line', '#ff6a3d'),
  ],
  frag: `
void main(){
  vec2 p=(vUv-.5)*vec2(uAspect,1.); p*=rot(p_twist*length(p)+uTime*p_spin); float d;
  if(p_shape<.5) d=length(p); else if(p_shape<1.5) d=max(abs(p.x),abs(p.y)); else if(p_shape<2.5) d=max(abs(p.x)*.866+abs(p.y)*.5,abs(p.y)); else if(p_shape<3.5) d=abs(p.x)+abs(p.y); else d=min(abs(p.x),abs(p.y))+length(p)*.3;
  float f=fract(sqrt(d)*p_count-uTime*p_speed); float v=1.-smoothstep(p_thick,p_thick+p_soft,abs(f-.5)*2.);
  float fade=exp(-d*p_fade*.4); vec3 col=mix(p_c1,p_c2,v*clamp(.2+fade,0.,1.));
  fragColor=vec4(col+p_c2*pow(v,3.)*.25*fade,1.);
}`,
});

add({
  type: 'gradient',
  label: 'Gradient',
  cat: 'gen',
  inputs: 0,
  desc: 'Linear, radial, conic or diamond color ramp.',
  params: [
    S('kind', 'Kind', ['Linear', 'Radial', 'Conic', 'Diamond'], 1),
    W(R('angle', 'Angle', -180, 180, 0, 1, '°'), { kind: [0, 2, 3] }),
    R('repeat', 'Repeat', 0.5, 8, 1),
    W(R('spin', 'Spin', -90, 90, 0, 1, '°/s'), { kind: [0, 2, 3] }),
    C('c1', 'Start', '#050505'),
    C('c2', 'Middle', '#5a3dff'),
    C('c3', 'End', '#ffffff'),
  ],
  frag: `
void main(){
  vec2 p=(vUv-.5)*vec2(uAspect,1.); p*=rot(radians(p_angle)+uTime*radians(p_spin)); float t;
  if(p_kind<.5) t=p.x+.5; else if(p_kind<1.5) t=length(p)*1.4; else if(p_kind<2.5) t=atan(p.y,p.x)/TAU+.5; else t=(abs(p.x)+abs(p.y))*1.1;
  t=p_repeat>1.01?1.-abs(1.-mod(t*p_repeat,2.)):t; fragColor=vec4(ramp3(t,p_c1,p_c2,p_c3),1.);
}`,
});

add({
  type: 'moire',
  label: 'Op-art moiré',
  cat: 'gen',
  inputs: 0,
  desc: 'Two interfering patterns that shimmer as they drift.',
  params: [
    S('kind', 'Pattern', ['Lines', 'Circles', 'Dots'], 1),
    R('freq', 'Frequency', 4, 120, 40, 1),
    R('delta', 'Offset', 0, 1, 0.25),
    R('speed', 'Speed', 0, 2, 0.3),
    R('sharp', 'Sharpness', 0.5, 8, 3),
    C('c1', 'Ink', '#050505'),
    C('c2', 'Paper', '#f2efe6'),
  ],
  frag: `
void main(){
  vec2 p=(vUv-.5)*vec2(uAspect,1.); float t=uTime*p_speed; float v;
  if(p_kind<.5){ v=sin(dot(p,vec2(cos(t*.3),sin(t*.3)))*p_freq)*sin(dot(p,vec2(cos(t*.3+p_delta),sin(t*.3+p_delta)))*p_freq); }
  else if(p_kind<1.5){ v=sin(length(p-vec2(sin(t)*.2*p_delta*2.,cos(t*.8)*.1))*p_freq)*sin(length(p+vec2(sin(t*.7)*.2,cos(t)*.2*p_delta*2.))*p_freq); }
  else { vec2 a=p*rot(.4*p_delta+t*.1); v=sin(a.x*p_freq)*sin(a.y*p_freq)+sin(p.x*p_freq*1.03)*sin(p.y*p_freq*1.03); v*=.5; }
  float m=smoothstep(-.5/p_sharp,.5/p_sharp,v); fragColor=vec4(mix(p_c1,p_c2,m),1.);
}`,
});

// ------------------------------------------------------------------ EFFECTS
add({
  type: 'transform',
  label: 'Transform',
  cat: 'fx',
  inputs: 1,
  desc: 'Move, rotate, scale and flip.',
  params: [
    R('zoom', 'Zoom', 0.2, 4, 1),
    R('rotate', 'Rotate', -180, 180, 0, 1, '°'),
    R('spin', 'Spin', -180, 180, 0, 1, '°/s'),
    R('x', 'Shift X', -1, 1, 0),
    R('y', 'Shift Y', -1, 1, 0),
    B('flipx', 'Flip X'),
    B('flipy', 'Flip Y'),
    S('wrap', 'Edges', WRAPS, 1),
  ],
  frag: `
void main(){
  vec2 uv=vUv-.5; uv.x*=uAspect; uv=rot(radians(p_rotate)+uTime*radians(p_spin))*uv; uv/=p_zoom; uv-=vec2(p_x,p_y); uv.x/=uAspect; uv+=.5;
  if(p_flipx>.5)uv.x=1.-uv.x; if(p_flipy>.5)uv.y=1.-uv.y;
  fragColor=vec4(samp(uIn0,uv,p_wrap),1.);
}`,
});

add({
  type: 'kaleido',
  label: 'Kaleidoscope',
  cat: 'fx',
  inputs: 1,
  desc: 'Fold the image into mirrored wedges.',
  params: [
    R('segments', 'Segments', 2, 32, 6, 1),
    R('rotate', 'Rotate', -180, 180, 0, 1, '°'),
    R('spin', 'Spin', -1, 1, 0.05),
    R('zoom', 'Zoom', 0.3, 4, 1),
    R('ox', 'Source X', -0.5, 0.5, 0),
    R('oy', 'Source Y', -0.5, 0.5, 0),
  ],
  frag: `
void main(){
  vec2 p=(vUv-.5)*vec2(uAspect,1.)/p_zoom; float a=atan(p.y,p.x)+radians(p_rotate)+uTime*p_spin; float r=length(p);
  float seg=TAU/p_segments; a=mod(a,seg); a=abs(a-seg*.5);
  vec2 q=vec2(cos(a),sin(a))*r+vec2(p_ox,p_oy); q.x/=uAspect; fragColor=vec4(texture(uIn0,mirr(q+.5)).rgb,1.);
}`,
});

add({
  type: 'tile',
  label: 'Mirror & tile',
  cat: 'fx',
  inputs: 1,
  desc: 'Mirror halves, make quads, or repeat the image in a grid.',
  params: [
    S('mode', 'Mode', ['Tile', 'Mirror X', 'Mirror Y', 'Quad mirror'], 0),
    R('n', 'Tiles', 1, 12, 3, 1),
    R('sx', 'Scroll X', -1, 1, 0),
    R('sy', 'Scroll Y', -1, 1, 0),
    B('alt', 'Mirror alternate tiles', true),
  ],
  frag: `
void main(){
  vec2 uv=vUv;
  if(p_mode<.5){ uv=uv*p_n+vec2(p_sx,p_sy)*uTime; uv=p_alt>.5?mirr(uv):fract(uv); }
  else { uv+=vec2(p_sx,p_sy)*uTime*.2; if(p_mode<1.5||p_mode>2.5)uv.x=.5-abs(fract(uv.x)-.5)*1.; if(p_mode>1.5)uv.y=.5-abs(fract(uv.y)-.5)*1.; uv=uv*2.; uv=clamp(uv,0.,1.); }
  fragColor=vec4(texture(uIn0,uv).rgb,1.);
}`,
});

add({
  type: 'displace',
  label: 'Displace',
  cat: 'fx',
  inputs: 2,
  inputNames: ['image', 'map'],
  desc: 'Push pixels around using a map (second input) or built-in noise.',
  params: [
    R('amount', 'Amount', 0, 1, 0.25),
    W(R('scale', 'Noise scale', 0.5, 16, 4), { src: [2] }),
    W(R('speed', 'Noise speed', 0, 2, 0.3), { src: [2] }),
    S('src', 'Map type', ['Map red/green', 'Map brightness', 'Noise'], 2),
    W(R('angle', 'Direction', -180, 180, 0, 1, '°'), { src: [1] }),
  ],
  frag: `
void main(){
  vec2 d; bool useMap=uHas.y>.5 && p_src<1.5;
  if(useMap){ vec3 m=texture(uIn1,vUv).rgb; if(p_src<.5) d=(m.rg-.5)*2.; else d=(luma(m)-.5)*2.*vec2(cos(radians(p_angle)),sin(radians(p_angle))); }
  else { vec2 q=(vUv-.5)*vec2(uAspect,1.)*p_scale; float t=uTime*p_speed; d=vec2(vnoise(q+t)-.5,vnoise(q+vec2(7.3,2.1)-t)-.5)*3.; }
  vec2 uv=vUv+d*p_amount*.2*vec2(1./uAspect,1.); fragColor=vec4(texture(uIn0,uv).rgb,1.);
}`,
});

add({
  type: 'lens',
  label: 'Lens warp',
  cat: 'fx',
  inputs: 1,
  desc: 'Swirl, bulge, pinch, ripple or fisheye distortions.',
  params: [
    S('mode', 'Warp', ['Swirl', 'Bulge', 'Pinch', 'Ripple', 'Fisheye', 'Wave'], 0),
    R('amount', 'Amount', -3, 3, 1.2),
    R('radius', 'Radius', 0.1, 1.5, 0.6),
    R('cx', 'Center X', -0.5, 0.5, 0),
    R('cy', 'Center Y', -0.5, 0.5, 0),
    W(R('freq', 'Frequency', 2, 60, 18, 1), { mode: [3, 5] }),
    W(R('speed', 'Speed', -4, 4, 1), { mode: [3, 5] }),
  ],
  frag: `
void main(){
  vec2 p=(vUv-.5)*vec2(uAspect,1.)-vec2(p_cx,p_cy); float r=length(p); float k=smoothstep(p_radius,0.,r);
  if(p_mode<.5){ p*=rot(p_amount*k*k*3.); }
  else if(p_mode<1.5){ p*=1.-p_amount*.5*k; }
  else if(p_mode<2.5){ p*=1.+p_amount*.5*k; }
  else if(p_mode<3.5){ p+=normalize(p+1e-5)*sin(r*p_freq-uTime*p_speed*3.)*.02*p_amount*k*2.; }
  else if(p_mode<4.5){ p*=mix(1.,pow(r/max(p_radius,.01)+.001,p_amount*.4)*1.0,.9*clamp(p_amount/3.,0.,1.)); }
  else { p.x+=sin(p.y*p_freq+uTime*p_speed*2.)*.03*p_amount; p.y+=cos(p.x*p_freq*.8+uTime*p_speed*1.7)*.03*p_amount; }
  p+=vec2(p_cx,p_cy); p.x/=uAspect; fragColor=vec4(texture(uIn0,p+.5).rgb,1.);
}`,
});

add({
  type: 'rgbsplit',
  label: 'Chromatic split',
  cat: 'fx',
  inputs: 1,
  desc: 'Separate color channels, or smear into a full prism.',
  params: [
    R('amount', 'Amount', 0, 0.12, 0.028, 0.001),
    W(R('angle', 'Angle', -180, 180, 0, 1, '°'), { mode: [0] }),
    S('mode', 'Direction', ['Linear', 'Radial'], 1),
    S('style', 'Style', ['RGB', 'Prism'], 0),
    W(R('bias', 'Edge bias', 0, 3, 1.6), { mode: [1] }),
  ],
  frag: `
void main(){
  vec2 c=vUv-.5; float rr=length(c*vec2(uAspect,1.));
  vec2 off=p_mode<.5?vec2(cos(radians(p_angle)),sin(radians(p_angle)))*p_amount:normalize(c+1e-5)*p_amount*pow(rr*2.,p_bias);
  off.x/=uAspect; vec3 col;
  if(p_style<.5){ col=vec3(texture(uIn0,vUv+off).r,texture(uIn0,vUv).g,texture(uIn0,vUv-off).b); }
  else { vec3 acc=vec3(0.),w=vec3(0.); for(int i=0;i<12;i++){ float t=float(i)/11.; vec3 cc=hsv2rgb(vec3(t*.85,1.,1.)); acc+=texture(uIn0,vUv+off*(t-.5)*2.).rgb*cc; w+=cc; } col=acc/w; }
  fragColor=vec4(col,1.);
}`,
});

add({
  type: 'pixelate',
  label: 'Pixelate',
  cat: 'fx',
  inputs: 1,
  desc: 'Chunky pixels, round dots or bevelled tiles, with color crush.',
  params: [
    R('size', 'Pixel size', 2, 140, 16, 1, 'px'),
    R('levels', 'Color levels', 2, 32, 32, 1),
    R('wobble', 'Wobble', 0, 1, 0),
    S('shape', 'Shape', ['Square', 'Round dots', 'Bevelled tiles'], 0),
    R('gap', 'Gap', 0, 0.6, 0),
    C('bg', 'Gap color', '#000000'),
  ],
  frag: `
void main(){
  vec2 cells=uRes/p_size; vec2 id=floor(vUv*cells); vec2 uv=(id+.5)/cells; vec2 f=fract(vUv*cells)-.5;
  uv+=(hash22(id+floor(uTime*8.))-.5)*p_wobble*p_size/uRes*1.5;
  vec3 c=texture(uIn0,uv).rgb; if(p_levels<31.5) c=floor(c*p_levels+.5)/p_levels;
  float m=1.;
  if(p_shape<.5) m=step(max(abs(f.x),abs(f.y)),.5-p_gap*.5);
  else if(p_shape<1.5) m=1.-smoothstep(.5*(1.-p_gap)-.04,.5*(1.-p_gap),length(f));
  else { c*=1.-.45*max(f.x+f.y,0.)+.3*max(-f.x-f.y,0.); m=step(max(abs(f.x),abs(f.y)),.5-p_gap*.5); }
  fragColor=vec4(mix(p_bg,c,m),1.);
}`,
});

add({
  type: 'halftone',
  label: 'Halftone',
  cat: 'fx',
  inputs: 1,
  desc: 'Print-style dots, lines or crosses sized by brightness.',
  params: [
    R('size', 'Cell size', 4, 40, 12, 1, 'px'),
    R('angle', 'Angle', -90, 90, 25, 1, '°'),
    S('shape', 'Shape', ['Dots', 'Lines', 'Squares'], 0),
    S('color', 'Color', ['Source color', 'Single ink'], 0),
    R('gain', 'Gain', 0.4, 2.5, 1.2),
    C('ink', 'Ink', '#ffffff'),
    C('paper', 'Paper', '#050505'),
  ],
  frag: `
void main(){
  float a=radians(p_angle); mat2 R=rot(a); vec2 px=vUv*uRes; vec2 g=R*px/p_size; vec2 cell=floor(g)+.5; vec2 f=g-cell;
  vec2 cuv=(transpose(R)*(cell*p_size))/uRes; vec3 c=texture(uIn0,clamp(cuv,0.,1.)).rgb; float l=clamp(luma(c)*p_gain,0.,1.);
  float m; float aa=1.2/p_size;
  if(p_shape<.5){ float r=sqrt(l)*.72; m=smoothstep(r+aa,r-aa,length(f)); }
  else if(p_shape<1.5){ float h=l*.5; m=smoothstep(h+aa,h-aa,abs(f.y)); }
  else { float h=sqrt(l)*.5; m=smoothstep(h+aa,h-aa,max(abs(f.x),abs(f.y))); }
  vec3 ink=p_color<.5?c/max(l,.2)*.9:p_ink; fragColor=vec4(mix(p_paper,ink,m),1.);
}`,
});

add({
  type: 'dither',
  label: 'Dither',
  cat: 'fx',
  inputs: 1,
  desc: 'Ordered or noise dithering with limited palettes.',
  params: [
    S('kind', 'Pattern', ['Bayer 4×4', 'Bayer 8×8', 'Noise', 'Scanline'], 1),
    R('scale', 'Pixel size', 1, 8, 2, 1, 'px'),
    R('levels', 'Levels', 2, 8, 2, 1),
    S('pal', 'Palette', ['Source color', 'Two colors', 'Gameboy', 'Amber CRT'], 1),
    C('c1', 'Dark', '#05060a'),
    C('c2', 'Light', '#d9fff4'),
  ],
  frag: `
void main(){
  vec2 px=floor(vUv*uRes/p_scale); vec3 c=texture(uIn0,(px+.5)*p_scale/uRes).rgb; float th;
  if(p_kind<.5)th=bayer(px,2); else if(p_kind<1.5)th=bayer(px,3); else if(p_kind<2.5)th=hash21(px+floor(uTime*12.)); else th=fract(px.y*.5+px.x*.0)*.5+hash21(px)*.5;
  float n=p_levels-1.;
  if(p_pal<.5){ fragColor=vec4(floor(c*n+th)/n,1.); return; }
  float l=floor(luma(c)*n+th)/n;
  vec3 a=p_c1,b=p_c2; if(p_pal>1.5&&p_pal<2.5){a=vec3(.06,.22,.06);b=vec3(.61,.74,.06);} else if(p_pal>2.5){a=vec3(.1,.04,0.);b=vec3(1.,.69,.1);}
  fragColor=vec4(mix(a,b,l),1.);
}`,
});

add({
  type: 'edge',
  label: 'Edge map',
  cat: 'fx',
  inputs: 1,
  desc: 'Sobel outlines, as a map, an overlay, or neon.',
  params: [
    S('mode', 'Output', ['Edges only', 'Overlay', 'Neon'], 0),
    R('thick', 'Thickness', 0.5, 4, 1.2),
    R('gain', 'Strength', 0.5, 8, 2.5),
    R('thr', 'Threshold', 0, 1, 0.05),
    C('color', 'Edge color', '#ffffff'),
    B('invert', 'Invert'),
  ],
  frag: `
void main(){
  vec2 t=p_thick/uRes; float tl=luma(T0(vUv+vec2(-t.x,t.y))),tc=luma(T0(vUv+vec2(0.,t.y))),tr=luma(T0(vUv+t));
  float ml=luma(T0(vUv+vec2(-t.x,0.))),mr=luma(T0(vUv+vec2(t.x,0.)));
  float bl=luma(T0(vUv-t)),bc=luma(T0(vUv-vec2(0.,t.y))),br=luma(T0(vUv+vec2(t.x,-t.y)));
  float gx=-tl-2.*ml-bl+tr+2.*mr+br, gy=-tl-2.*tc-tr+bl+2.*bc+br; float e=clamp((length(vec2(gx,gy))-p_thr)*p_gain,0.,1.);
  vec3 src=T0(vUv); vec3 col;
  if(p_mode<.5) col=p_color*e; else if(p_mode<1.5) col=src+p_color*e; else col=hsv2rgb(vec3(fract(atan(gy,gx)/TAU+uTime*.1),.8,1.))*e+src*.15;
  if(p_invert>.5) col=1.-col; fragColor=vec4(col,1.);
}`,
});

add({
  type: 'blur',
  label: 'Blur',
  cat: 'fx',
  inputs: 1,
  desc: 'Soft gaussian blur.',
  passes: ['h', 'v'],
  params: [R('radius', 'Radius', 0, 40, 14, 0.5, 'px'), R('mix', 'Mix', 0, 1, 1)],
  frags: {
    h: GLSL_BLUR('vec2(1.,0.)'),
    v: GLSL_BLUR('vec2(0.,1.)').replace('fragColor=vec4(acc/w,1.);', 'fragColor=vec4(mix(texture(uIn1,vUv).rgb,acc/w,p_mix),1.);'),
  },
  render(c) {
    const tmp = c.tmp('a');
    c.run('h', tmp, {}, { uIn0: c.ins[0]?.tex });
    c.run('v', c.out, {}, { uIn0: tmp.tex, uIn1: c.ins[0]?.tex });
  },
});

add({
  type: 'mblur',
  label: 'Motion blur',
  cat: 'fx',
  inputs: 1,
  desc: 'Zoom, spin or directional streaks.',
  params: [
    S('mode', 'Type', ['Zoom', 'Spin', 'Directional'], 0),
    R('amount', 'Length', 0, 1, 0.25),
    W(R('angle', 'Angle', -180, 180, 0, 1, '°'), { mode: [2] }),
    W(R('cx', 'Center X', -0.5, 0.5, 0), { mode: [0, 1] }),
    W(R('cy', 'Center Y', -0.5, 0.5, 0), { mode: [0, 1] }),
    R('boost', 'Highlight boost', 0, 2, 0.5),
  ],
  frag: `
void main(){
  vec2 c=vec2(p_cx,p_cy)+.5; vec3 acc=vec3(0.); float w=0.;
  for(int i=0;i<24;i++){ float f=float(i)/23.-.5; vec2 uv;
    if(p_mode<.5) uv=c+(vUv-c)*(1.-f*p_amount);
    else if(p_mode<1.5){ vec2 d=(vUv-c)*vec2(uAspect,1.); d=rot(f*p_amount*1.2)*d; uv=c+d/vec2(uAspect,1.); }
    else uv=vUv+vec2(cos(radians(p_angle)),sin(radians(p_angle)))*f*p_amount*.3/vec2(uAspect,1.);
    vec3 s=texture(uIn0,uv).rgb; float k=1.-abs(f)*.8; acc+=s*(1.+p_boost*pow(luma(s),3.)*3.)*k; w+=k; }
  fragColor=vec4(acc/w,1.);
}`,
});

// Bloom as a pyramid. The old version blurred twice at full resolution with 13 taps, which at a wide
// radius left 32 pixels between taps: that is where the ringing and the stepped edges in every glow
// came from. Halving the picture six times and filtering a little at each level covers the same spread
// with taps that are never more than a pixel or two apart, so the falloff is smooth all the way out -
// and it touches about a third of the pixels the old one did, so it is also quicker.
// Both filters are the Call of Duty ones: a 13-tap box cluster going down (no pulsing when the picture
// moves) and a 9-tap tent coming back up (no boxy seams between levels).
const BLOOM_DOWN = `void main(){ vec2 t=1./uRes;
  vec3 a=texture(uIn0,vUv+t*vec2(-2,2)).rgb, b=texture(uIn0,vUv+t*vec2(0,2)).rgb, c=texture(uIn0,vUv+t*vec2(2,2)).rgb;
  vec3 d=texture(uIn0,vUv+t*vec2(-2,0)).rgb, e=texture(uIn0,vUv).rgb,          f=texture(uIn0,vUv+t*vec2(2,0)).rgb;
  vec3 g=texture(uIn0,vUv+t*vec2(-2,-2)).rgb,h=texture(uIn0,vUv+t*vec2(0,-2)).rgb,i=texture(uIn0,vUv+t*vec2(2,-2)).rgb;
  vec3 j=texture(uIn0,vUv+t*vec2(-1,1)).rgb, k=texture(uIn0,vUv+t*vec2(1,1)).rgb;
  vec3 l=texture(uIn0,vUv+t*vec2(-1,-1)).rgb,m=texture(uIn0,vUv+t*vec2(1,-1)).rgb;
  fragColor=vec4(e*.125+(a+c+g+i)*.03125+(b+d+f+h)*.0625+(j+k+l+m)*.125,1.); }`;
const BLOOM_UP = `uniform sampler2D uLo; uniform float uSpread; uniform float uScatter; void main(){ vec2 t=uSpread/uRes;
  vec3 s=texture(uLo,vUv+t*vec2(-1,1)).rgb + texture(uLo,vUv+t*vec2(0,1)).rgb*2. + texture(uLo,vUv+t*vec2(1,1)).rgb
        +texture(uLo,vUv+t*vec2(-1,0)).rgb*2.+texture(uLo,vUv).rgb*4.          + texture(uLo,vUv+t*vec2(1,0)).rgb*2.
        +texture(uLo,vUv+t*vec2(-1,-1)).rgb+texture(uLo,vUv+t*vec2(0,-1)).rgb*2.+texture(uLo,vUv+t*vec2(1,-1)).rgb;
  // blend the level below in rather than add it: adding six levels at full strength multiplies the
  // energy by six and the glow floods the frame. Mixing keeps the total bounded by the brightest
  // level, so "how wide" and "how bright" stay separate controls.
  fragColor=vec4(mix(texture(uIn0,vUv).rgb,s/16.,uScatter),1.); }`;
const BLOOM_LEVELS = 6;
add({
  type: 'bloom',
  label: 'Bloom glow',
  cat: 'fx',
  inputs: 1,
  desc: 'Bright areas bleed light, the way a lens does: a tight bright core with a wide soft falloff around it.',
  passes: ['thresh', 'down', 'up', 'comb'],
  params: [
    R('thr', 'Threshold', 0, 1, 0.62),
    R('radius', 'Radius', 1, 60, 16, 0.5, 'px'),
    R('amount', 'Intensity', 0, 4, 0.9),
    R('knee', 'Soft threshold', 0, 1, 0.5),
    C('tint', 'Tint', '#ffffff'),
  ],
  frags: {
    // threshold on linear light with a soft knee, so a highlight eases into the glow instead of
    // popping in as the picture changes
    thresh: `void main(){ vec3 c=max(texture(uIn0,vUv).rgb,0.); float l=max(c.r,max(c.g,c.b));
      fragColor=vec4(toLin(c)*smoothstep(p_thr,p_thr+.06+p_knee*.4,l),1.); }`,
    down: BLOOM_DOWN,
    up: BLOOM_UP,
    comb: `uniform sampler2D uGlow; void main(){ vec3 c=toLin(T0(vUv));
      fragColor=vec4(toSrgb(c+texture(uGlow,vUv).rgb*p_amount*toLin(p_tint)),1.); }`,
  },
  render(c) {
    const s = c.state,
      W = c.out.w,
      H = c.out.h;
    // the levels are half the output and down; rebuilt only when the output size changes
    if (!s.mips || s.mw !== W || s.mh !== H) {
      for (const r of s.mips || []) c.eng.free(r);
      for (const r of s.ups || []) c.eng.free(r);
      s.mips = [];
      s.ups = [];
      s.mw = W;
      s.mh = H;
      for (let i = 0, w = W >> 1, h = H >> 1; i < BLOOM_LEVELS && w >= 4 && h >= 4; i++, w >>= 1, h >>= 1)
        s.mips.push(c.eng.rt(Math.max(4, w), Math.max(4, h)));
      // the way back up cannot read and write one target in the same pass, so each level it lands on
      // gets a partner of the same size
      for (let i = 0; i < s.mips.length - 1; i++) s.ups.push(c.eng.rt(s.mips[i].w, s.mips[i].h));
    }
    const m = s.mips,
      u = s.ups;
    if (!m.length) return c.run('comb', c.out, {}, { uIn0: c.ins[0]?.tex });
    c.run('thresh', m[0], {}, { uIn0: c.ins[0]?.tex });
    for (let i = 1; i < m.length; i++) c.run('down', m[i], {}, { uIn0: m[i - 1].tex });
    // Radius sets how much of each wider level survives on the way back up. Because every step is a
    // mix and not an add, the weights down the chain are (1-s), s(1-s), s(1-s)^0... and sum to exactly
    // 1, so widening the glow never brightens it: Radius and Intensity stay independent.
    const r = Math.min(1, Math.max(0, (c.P.radius - 1) / 59)),
      scatter = 0.2 + 0.72 * Math.pow(r, 0.55),
      spread = 1 + 0.5 * r;
    let lo = m[m.length - 1];
    for (let i = m.length - 2; i >= 0; i--) {
      c.run('up', u[i], { uSpread: spread, uScatter: scatter }, { uIn0: m[i].tex, uLo: lo.tex });
      lo = u[i];
    }
    c.run('comb', c.out, {}, { uIn0: c.ins[0]?.tex, uGlow: lo.tex });
  },
  dispose(st, e) {
    for (const r of st.mips || []) e.free(r);
    for (const r of st.ups || []) e.free(r);
    st.mips = st.ups = null;
  },
});

add({
  type: 'feedback',
  label: 'Feedback trails',
  cat: 'fx',
  inputs: 1,
  desc: 'Echoes that spiral, zoom and decay. The classic TouchDesigner look.',
  passes: ['main'],
  params: [
    R('decay', 'Persistence', 0.5, 0.995, 0.92, 0.001),
    R('zoom', 'Zoom', 0.9, 1.1, 1.008, 0.001),
    R('rotate', 'Rotate', -6, 6, 0.4, 0.05, '°'),
    R('x', 'Drift X', -0.02, 0.02, 0, 0.0005),
    R('y', 'Drift Y', -0.02, 0.02, 0.002, 0.0005),
    R('hue', 'Hue shift', -0.05, 0.05, 0.004, 0.001),
    S('blend', 'Blend', ['Lighten', 'Add', 'Screen'], 0),
    R('inject', 'Input gain', 0, 2, 1),
  ],
  frag: `
uniform sampler2D uPrev;
void main(){
  vec2 uv=vUv-.5; uv.x*=uAspect; uv=rot(radians(p_rotate)*.1)*uv; uv/=p_zoom; uv.x/=uAspect; uv+=.5-vec2(p_x,p_y);
  vec3 prev=texture(uPrev,uv).rgb; vec3 h=rgb2hsv(prev); h.x=fract(h.x+p_hue); prev=hsv2rgb(h)*p_decay;
  vec3 cur=T0(vUv)*p_inject; vec3 col;
  if(p_blend<.5) col=max(cur,prev); else if(p_blend<1.5) col=cur+prev; else col=1.-(1.-clamp(cur,0.,1.))*(1.-clamp(prev,0.,1.));
  fragColor=vec4(col,1.);
}`,
  render(c) {
    const s = c.state;
    if (!s.prev || s.prev.w !== c.out.w || s.prev.h !== c.out.h) {
      c.eng.free(s.prev);
      s.prev = c.eng.rt(c.out.w, c.out.h);
    }
    c.run('main', c.out, {}, { uPrev: s.prev.tex });
    // copy out -> prev for next frame
    c.eng.copy(c.out, s.prev);
  },
  dispose(s, eng) {
    eng.free(s.prev);
  },
});

add({
  type: 'colorgrade',
  label: 'Color grade',
  cat: 'fx',
  inputs: 1,
  desc: 'Brightness, contrast, saturation, hue, tint and invert.',
  params: [
    R('bright', 'Brightness', -1, 1, 0),
    R('contrast', 'Contrast', 0, 3, 1),
    R('sat', 'Saturation', 0, 3, 1),
    R('hue', 'Hue', -0.5, 0.5, 0),
    R('gamma', 'Gamma', 0.3, 3, 1),
    C('tint', 'Tint', '#4d7bff'),
    R('tintAmt', 'Tint amount', 0, 1, 0),
    B('invert', 'Invert'),
    R('solar', 'Solarize', 0, 1, 0),
  ],
  frag: `
void main(){
  vec3 c=T0(vUv); vec3 h=rgb2hsv(max(c,0.)); h.x=fract(h.x+p_hue); c=hsv2rgb(h);
  float l=luma(c); c=mix(vec3(l),c,p_sat); c=(c-.5)*p_contrast+.5+p_bright; c=pow(max(c,0.),vec3(1./p_gamma));
  c=mix(c,c*p_tint*1.6+l*p_tint*.2,p_tintAmt*smoothstep(0.,.6,l+.2));
  c=mix(c,abs(c-.5)*2.,p_solar); if(p_invert>.5)c=1.-c; fragColor=vec4(c,1.);
}`,
});

add({
  type: 'gradmap',
  label: 'Gradient map',
  cat: 'fx',
  inputs: 1,
  desc: 'Recolor by brightness using a 3-stop ramp.',
  params: [
    C('c1', 'Shadows', '#000010'),
    C('c2', 'Midtones', '#ff3d7f'),
    C('c3', 'Highlights', '#fff3b0'),
    R('contrast', 'Contrast', 0.4, 3, 1.1),
    R('shift', 'Cycle', 0, 1, 0),
    R('cycle', 'Auto cycle', -1, 1, 0),
    R('mix', 'Mix', 0, 1, 1),
  ],
  frag: `
void main(){
  vec3 c=T0(vUv); float l=clamp((luma(c)-.5)*p_contrast+.5,0.,1.); float t=fract(l+p_shift+uTime*p_cycle*.1); if(p_cycle==0. && p_shift==0.) t=l;
  fragColor=vec4(mix(c,ramp3(t,p_c1,p_c2,p_c3),p_mix),1.);
}`,
});

add({
  type: 'posterize',
  label: 'Posterize',
  cat: 'fx',
  inputs: 1,
  desc: 'Flatten into bands or hard black and white.',
  params: [
    S('mode', 'Mode', ['Posterize', 'Threshold'], 0),
    W(R('levels', 'Levels', 2, 12, 4, 1), { mode: [0] }),
    W(R('thr', 'Threshold', 0, 1, 0.5), { mode: [1] }),
    W(C('c1', 'Dark', '#000000'), { mode: [1] }),
    W(C('c2', 'Light', '#ffffff'), { mode: [1] }),
  ],
  frag: `
void main(){ vec3 c=T0(vUv); if(p_mode<.5) c=floor(c*p_levels)/(p_levels-1.); else c=mix(p_c1,p_c2,step(p_thr,luma(c))); fragColor=vec4(c,1.); }`,
});

add({
  type: 'ridges',
  label: 'Ridge lines',
  cat: 'fx',
  inputs: 1,
  desc: 'Brightness lifts stacked horizontal lines, like a radio-pulsar plot.',
  params: [
    R('lines', 'Lines', 12, 160, 64, 1),
    R('amp', 'Height', 0, 0.3, 0.08),
    R('thick', 'Line weight', 0.2, 3, 1),
    S('color', 'Color', ['Source color', 'Single ink'], 1),
    C('ink', 'Ink', '#ffffff'),
    C('bg', 'Background', '#030305'),
    R('fill', 'Hide behind', 0, 1, 0.7),
  ],
  frag: `
void main(){
  float N=p_lines; float row=vUv.y*N; vec3 col=p_bg;
  // higher rows sit further back: draw them first, then let each nearer row's filled body cover what is behind it
  for(int i=6;i>=-4;i--){ float r=floor(row)+float(i); float y0=(r+.5)/N; vec3 c=T0(vec2(vUv.x,clamp(y0,0.,1.))); float l=luma(c);
    float y=y0+l*p_amp; float under=step(y0-.5/N,vUv.y)*step(vUv.y,y); col=mix(col,p_bg,under*p_fill);
    float d=abs(vUv.y-y)*uRes.y; float m=1.-smoothstep(p_thick*.6,p_thick*.6+1.4,d);
    vec3 ink=p_color<.5?c*1.3:p_ink; col=mix(col,ink,m); }
  fragColor=vec4(col,1.);
}`,
});

add({
  type: 'stipple',
  label: 'Stipple dust',
  cat: 'fx',
  inputs: 1,
  desc: 'Bright areas break into sparkling points, like a particle cloud.',
  params: [
    R('size', 'Spacing', 2, 20, 5, 1, 'px'),
    R('density', 'Density', 0.2, 4, 2.2),
    R('gamma', 'Contrast', 0.4, 3, 1.4),
    R('dot', 'Dot size', 0.1, 1, 0.8),
    R('sparkle', 'Sparkle', 0, 1, 0.35),
    R('drift', 'Flicker', 0, 4, 1.2),
    S('color', 'Color', ['Source color', 'Tint'], 0),
    C('tint', 'Tint', '#7fb7ff'),
    R('ghost', 'Faint source', 0, 0.6, 0.16),
  ],
  frag: `
void main(){
  vec2 cells=uRes/p_size; vec2 g=vUv*cells; vec2 id=floor(g); vec2 f=fract(g)-.5; float tq=floor(uTime*p_drift*3.);
  vec2 j=(hash22(id+tq*.37)-.5)*.7; vec2 cuv=(id+.5)/cells; vec3 c=T0(cuv); float l=luma(c);
  float thr=hash21(id*1.7+tq*.13); float on=step(thr,pow(l,p_gamma)*p_density);
  float r=p_dot*mix(.35,.8,hash21(id+9.)); float d=length(f-j); float dotm=smoothstep(r*.5+.12,r*.5-.05,d)*on;
  float sp=step(1.-p_sparkle*.06,hash21(id+tq*.7))*on; float cross=max(0.,1.-abs(f.x)*7.)*max(0.,1.-abs(f.y)*1.2)+max(0.,1.-abs(f.y)*7.)*max(0.,1.-abs(f.x)*1.2);
  vec3 base=p_color<.5?c*1.5+.2*l:p_tint*(.5+l);
  vec3 col=T0(vUv)*p_ghost+base*dotm+vec3(1.)*sp*cross*1.5; fragColor=vec4(col,1.);
}`,
});

add({
  type: 'composite',
  label: 'Composite',
  cat: 'fx',
  inputs: 2,
  inputNames: ['base', 'layer'],
  desc: 'Blend two images together.',
  params: [
    S('mode', 'Blend', ['Mix', 'Add', 'Screen', 'Multiply', 'Difference', 'Lighten', 'Darken', 'Overlay', 'Mask by layer'], 1),
    R('amount', 'Amount', 0, 1, 1),
  ],
  frag: `
void main(){
  vec3 a=T0(vUv), b=texture(uIn1,vUv).rgb; vec3 r;
  if(p_mode<.5) r=b; else if(p_mode<1.5) r=a+b; else if(p_mode<2.5) r=1.-(1.-clamp(a,0.,1.))*(1.-clamp(b,0.,1.)); else if(p_mode<3.5) r=a*b;
  else if(p_mode<4.5) r=abs(a-b); else if(p_mode<5.5) r=max(a,b); else if(p_mode<6.5) r=min(a,b);
  else if(p_mode<7.5) r=mix(2.*a*b,1.-2.*(1.-a)*(1.-b),step(.5,a)); else r=a*luma(b);
  fragColor=vec4(mix(a,r,p_amount),1.);
}`,
});

add({
  type: 'strip',
  label: 'Contact strip',
  cat: 'fx',
  inputs: 4,
  inputNames: ['main', 'thumb 1', 'thumb 2', 'thumb 3'],
  desc: 'Row of framed thumbnails along the bottom, showing other stages of your graph.',
  params: [
    R('size', 'Thumb size', 0.1, 0.4, 0.27),
    R('gap', 'Gap', 0, 0.08, 0.02),
    R('y', 'Height', 0, 0.9, 0.03),
    R('dim', 'Dim main', 0, 1, 1),
    R('frame', 'Frame weight', 0.5, 4, 1.4),
    C('fc', 'Frame color', '#ffffff'),
  ],
  frag: `
uniform sampler2D uIn2; uniform sampler2D uIn3;
void main(){
  vec3 col=T0(vUv)*p_dim; float tw=p_size; float th=tw*uRes.x/uRes.y; float total=3.*tw+2.*p_gap; float x0=(1.-total)/2.;
  for(int i=0;i<3;i++){
    vec2 org=vec2(x0+float(i)*(tw+p_gap),p_y); vec2 q=(vUv-org)/vec2(tw,th);
    if(q.x>=0.&&q.x<=1.&&q.y>=0.&&q.y<=1.){
      vec2 uv=.5+(q-.5)*vec2(1./uAspect,1.);
      vec3 t = i==0?texture(uIn1,uv).rgb:(i==1?texture(uIn2,uv).rgb:texture(uIn3,uv).rgb);
      col=t*.92; vec2 e=min(q,1.-q)*vec2(tw*uRes.x,th*uRes.y); float fr=1.-smoothstep(p_frame-.5,p_frame+.5,min(e.x,e.y)); col=mix(col,p_fc,fr);
    }
  }
  fragColor=vec4(col,1.);
}`,
});

// ------------------------------------------------------------------ GLITCH & DATA
add({
  type: 'glitch',
  label: 'Glitch slices',
  cat: 'glitch',
  inputs: 1,
  desc: 'Tears, jolts, block corruption and channel splits on a stuttering clock.',
  params: [
    R('amount', 'Amount', 0, 1, 0.35),
    R('rows', 'Slice rows', 6, 120, 40, 1),
    R('shift', 'Shift', 0, 0.5, 0.12),
    R('rate', 'Rate', 1, 24, 8, 1, 'fps'),
    R('rgb', 'RGB split', 0, 0.05, 0.01, 0.001),
    R('jolt', 'Frame jolt', 0, 1, 0.15),
    R('noise', 'Static', 0, 1, 0.1),
    S('dir', 'Direction', ['Horizontal', 'Vertical', 'Either'], 0),
    S('wrap', 'Edges', ['Wrap', 'Clamp'], 0),
    R('blocks', 'Block corruption', 0, 1, 0),
    R('seed', 'Seed', 0, 50, 0, 1),
  ],
  frag: `
bool vert;
vec3 S(vec2 u){ if(vert) u=u.yx; u=p_wrap<.5?fract(u):clamp(u,0.,1.); return texture(uIn0,u).rgb; }
void main(){
  float t=floor(uTime*p_rate)+p_seed*13.; vert=p_dir>1.5?hash11(t*.37)>.5:p_dir>.5;
  vec2 uv=vert?vUv.yx:vUv; float row=floor(uv.y*p_rows); float r=hash21(vec2(row,t)); float on=step(1.-p_amount,r);
  float band=floor(uv.y*3.+hash11(t)*5.); float big=step(1.-p_amount*.5,hash21(vec2(band,t+3.)));
  uv.x+=on*(hash21(vec2(row,t+9.))-.5)*p_shift+big*(hash11(band+t)-.5)*p_shift*2.;
  float j=step(1.-p_jolt*.2,hash11(t*1.7)); uv.y+=j*(hash11(t+4.)-.5)*.1;
  float sp=(on+big)*p_rgb+p_rgb*.15; vec3 c=vec3(S(uv+vec2(sp,0.)).r,S(uv).g,S(uv-vec2(sp,0.)).b);
  vec2 bc=floor(vUv*vec2(12.*uAspect,12.)); if(hash21(bc+t)<p_blocks*.18){ vec2 off=(hash22(bc+t*1.3)-.5)*.3; c=texture(uIn0,fract(vUv+off)).rgb*(.8+.4*hash21(bc)); }
  c+=(hash21(vUv*uRes+t)-.5)*p_noise*(on*2.+.2); fragColor=vec4(c,1.);
}`,
});

add({
  type: 'patches',
  label: 'Patch glitch',
  cat: 'glitch',
  inputs: 1,
  desc: 'Rectangular chunks jump, smear or flash a solid color, like corrupted video.',
  params: [
    R('count', 'Patches', 1, 24, 16, 1),
    R('cell', 'Grid size', 6, 64, 22, 1),
    R('rate', 'Change rate', 0.5, 20, 6, 0.5, 'fps'),
    R('shift', 'Jump distance', 0, 1, 0.5),
    R('solid', 'Solid color chance', 0, 1, 0.18),
    R('smear', 'Smear chance', 0, 1, 0.3),
    R('mosaic', 'Mosaic chance', 0, 1, 0.35),
    C('color', 'Solid color', '#19d9c8'),
  ],
  frag: `
void main(){
  vec2 uv=vUv; vec3 col=T0(uv); float t=floor(uTime*p_rate); vec2 cells=vec2(p_cell*uAspect,p_cell);
  for(int i=0;i<24;i++){ if(float(i)>=p_count)break; float s=float(i)*7.31+t*3.17;
    vec2 c0=floor(vec2(hash11(s+1.),hash11(s+2.))*cells); vec2 sz=1.+floor(vec2(hash11(s+3.)*hash11(s+3.),hash11(s+4.)*hash11(s+4.))*vec2(.55,.3)*cells);
    if(hash11(s+5.)<.35) sz.x*=.25; if(hash11(s+5.)>.8) sz.y*=.18;
    vec2 g=floor(uv*cells); if(g.x>=c0.x&&g.x<c0.x+sz.x&&g.y>=c0.y&&g.y<c0.y+sz.y){
      float k=hash11(s+6.);
      if(k<p_solid){ col=p_color*(.8+.4*hash21(g)); }
      else if(k<p_solid+p_smear){ vec2 u=uv; if(hash11(s+8.)<.5)u.x=(c0.x)/cells.x; else u.y=(c0.y)/cells.y; col=T0(u); }
      else if(k<p_solid+p_smear+p_mosaic){ vec2 m=floor(uv*cells*2.)/ (cells*2.); col=T0(m+ (vec2(hash11(s+9.),hash11(s+10.))-.5)*p_shift*.3); }
      else { vec2 off=(vec2(hash11(s+11.),hash11(s+12.))-.5)*p_shift; col=T0(fract(uv+off)); }
    } }
  fragColor=vec4(col,1.);
}`,
});

add({
  type: 'dissolve',
  label: 'Block dissolve',
  cat: 'glitch',
  inputs: 1,
  desc: 'The image breaks into a mosaic of blocks that appear and vanish at random sizes.',
  params: [
    R('amount', 'Visible', 0, 1, 0.55),
    R('block', 'Block size', 6, 120, 28, 1, 'px'),
    R('mix', 'Big/small mix', 0, 1, 0.55),
    R('rate', 'Flicker rate', 0, 24, 5, 0.5, 'fps'),
    R('pixel', 'Pixelated blocks', 0, 1, 0.35),
    R('edge', 'Edge light', 0, 2, 0.6),
    B('invert', 'Invert'),
  ],
  frag: `
void main(){
  float t=floor(uTime*p_rate); vec2 px=vUv*uRes;
  vec2 c1=floor(px/p_block); vec2 c2=floor(px/(p_block*3.7)); vec2 c3=floor(px/(p_block*.45));
  float h=mix(hash21(c1+t*1.3),hash21(c2+t*.7+11.),p_mix); h=mix(h,hash21(c3+t*2.1),.12);
  float vis=step(h,p_amount); if(p_invert>.5)vis=1.-vis;
  vec2 uv=vUv; if(hash21(c1+4.2+t)<p_pixel){ uv=(floor(px/(p_block*.5))+.5)*p_block*.5/uRes; }
  vec3 c=T0(uv)*vis; vec2 f=fract(px/p_block); float e=min(min(f.x,1.-f.x),min(f.y,1.-f.y)); float ed=vis*(1.-smoothstep(0.,.06,e))*p_edge*step(.5,hash21(c1+t));
  fragColor=vec4(c+ed*vec3(.7,.8,1.)*.4,1.);
}`,
});

add({
  type: 'crt',
  label: 'CRT & film',
  cat: 'glitch',
  inputs: 1,
  desc: 'Curved screen, scanlines, vignette, grain and flicker.',
  params: [
    R('curve', 'Curvature', 0, 1, 0.25),
    R('scan', 'Scanlines', 0, 1, 0.35),
    R('mask', 'RGB mask', 0, 1, 0.2),
    R('vig', 'Vignette', 0, 1.5, 0.6),
    R('grain', 'Grain', 0, 1, 0.12),
    R('flicker', 'Flicker', 0, 1, 0.08),
    R('bleed', 'Bleed', 0, 3, 0.6, 0.05, 'px'),
    R('jitter', 'Line jitter', 0, 1, 0),
    R('roll', 'Rolling bar', 0, 1, 0),
    R('tint', 'Phosphor tint', 0, 1, 0),
    C('phos', 'Phosphor color', '#7dffb0'),
    R('glow', 'Glow', 0, 1, 0),
  ],
  frag: `
void main(){
  vec2 c=vUv*2.-1.; c*=1.+dot(c,c)*p_curve*.12; vec2 uv=c*.5+.5;
  if(uv.x<0.||uv.x>1.||uv.y<0.||uv.y>1.){ fragColor=vec4(0.,0.,0.,1.); return; }
  float rb=exp(-pow((fract(uv.y+uTime*.12)-.5)*8.,2.)); uv.x+=(hash21(vec2(floor(uv.y*uRes.y),floor(uTime*30.)))-.5)*p_jitter*.006+rb*p_roll*.004*sin(uv.y*200.+uTime*50.);
  vec2 b=vec2(p_bleed/uRes.x,0.); vec3 col=vec3(texture(uIn0,uv-b).r,texture(uIn0,uv).g,texture(uIn0,uv+b).b);
  float sl=.5+.5*sin(uv.y*uRes.y*PI*.9); col*=1.-p_scan*(1.-sl)*.6;
  vec3 mk=.75+.25*vec3(sin(uv.x*uRes.x*2.1),sin(uv.x*uRes.x*2.1+2.1),sin(uv.x*uRes.x*2.1+4.2)); col*=mix(vec3(1.),mk,p_mask);
  col*=1.+rb*p_roll*.35; col+=p_glow*.15*(texture(uIn0,uv+vec2(3./uRes.x,0.)).rgb+texture(uIn0,uv-vec2(3./uRes.x,0.)).rgb+texture(uIn0,uv+vec2(0.,3./uRes.y)).rgb+texture(uIn0,uv-vec2(0.,3./uRes.y)).rgb); col=mix(col,vec3(luma(col))*p_phos*1.3,p_tint);
  col*=1.-p_vig*pow(length(c)*.6,2.2); col*=1.-p_flicker*.5*(.5+.5*sin(uTime*60.+uv.y*3.));
  col+=(hash21(uv*uRes+fract(uTime)*91.)-.5)*p_grain; fragColor=vec4(col,1.);
}`,
});

add({
  type: 'ascii',
  label: 'ASCII text',
  cat: 'glitch',
  inputs: 1,
  desc: 'Rebuild the image out of characters.',
  passes: ['main'],
  params: [
    R('cell', 'Cell size', 6, 32, 12, 1, 'px'),
    S('set', 'Characters', ['Classic ramp', 'Binary', 'Blocks', 'Hex', 'Dots', 'Your own text'], 0),
    T('custom', 'Your characters (dark to light)', ' .:-=+*#%@'),
    S('color', 'Color', ['Source', 'Single ink', 'Two-tone'], 0),
    C('ink', 'Ink', '#7dffb0'),
    C('ink2', 'Second ink', '#ffffff'),
    C('bg', 'Background', '#020504'),
    R('gamma', 'Gamma', 0.4, 2.5, 1),
    R('boost', 'Boost', 0.5, 3, 1.8),
    R('ch', 'Cell height', 0.6, 2.2, 1),
    B('flip', 'Invert brightness'),
    R('flicker', 'Flicker', 0, 1, 0),
    R('srcmix', 'Picture behind text', 0, 1, 0.2),
  ],
  frag: `
uniform sampler2D uAtlas; uniform float uN;
void main(){
  vec2 cells=uRes/vec2(p_cell,p_cell*p_ch); vec2 id=floor(vUv*cells); vec2 f=fract(vUv*cells); vec2 cuv=(id+.5)/cells; vec3 c=T0(cuv);
  float l=clamp(pow(luma(c)*p_boost,p_gamma),0.,1.); l=clamp(l+(hash21(id+floor(uTime*10.))-.5)*p_flicker,0.,1.); if(p_flip>.5) l=1.-l; float idx=floor(l*(uN-.001));
  float g=texture(uAtlas,vec2((idx+f.x)/uN,f.y)).r; vec3 ink=p_color<.5?c*1.4:p_color<1.5?p_ink:mix(p_ink,p_ink2,l); fragColor=vec4(mix(mix(p_bg,c*.35,p_srcmix),ink,g),1.);
}`,
  render(c) {
    const sets = [' .:-=+*#%@', '01', ' ░▒▓█', '0123456789ABCDEF', ' ·•●'];
    const custom = (c.P.custom || '').replace(/\s+$/, ' ') || ' .#';
    const chars = [...((c.P.set | 0) === 5 ? custom : sets[c.P.set | 0])].slice(0, 40);
    // the letters are drawn as big as one cell is on screen (from 16 to 128 pixels), so they are crisp
    // at any quality: neither stretched up on a sharp frame nor squeezed down on a small one
    const cs = Math.max(16, Math.min(128, Math.round(c.P.cell / 8) * 8)),
      key = (c.P.set | 0) + ':' + ((c.P.set | 0) === 5 ? custom : '') + ':' + cs;
    if (c.state.atlasKey !== key) {
      const cv = document.createElement('canvas');
      cv.width = cs * chars.length;
      cv.height = cs;
      const g = cv.getContext('2d');
      g.fillStyle = '#000';
      g.fillRect(0, 0, cv.width, cv.height);
      g.fillStyle = '#fff';
      g.font = `bold ${Math.round(cs * 0.82)}px ui-monospace,Menlo,Consolas,monospace`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      chars.forEach((ch, i) => g.fillText(ch, i * cs + cs / 2, cs / 2 + cs / 16));
      c.state.atlas = c.eng.upload(c.state.atlas, cv);
      c.state.atlasKey = key;
      c.state.atlasN = chars.length;
    }
    c.run('main', c.out, { uN: c.state.atlasN }, { uAtlas: c.state.atlas });
  },
});

add({
  type: 'output',
  label: 'Output',
  cat: 'out',
  inputs: 1,
  desc: 'The final picture: exposure, how the highlights roll off, and the finishing touches that stop it looking like a screenshot — halation around the bright parts, film grain, a vignette, and dithering so smooth gradients do not band.',
  passes: ['pre', 'main'],
  params: [
    G('Picture'),
    R('exposure', 'Exposure', 0.2, 3, 1),
    S('tone', 'Highlight roll-off', TONE_MODES, 1),
    R('fade', 'Black lift', 0, 0.2, 0),
    G('Finish'),
    R('halo', 'Halation (warm bleed around highlights)', 0, 1, 0.08),
    R('grain', 'Film grain', 0, 1, 0.04),
    R('vig', 'Vignette', 0, 1, 0),
    B('dith', 'Smooth out banding', true),
  ],
  frags: {
    // The bright parts, blurred wide and pushed warm: what a real lens does around a highlight, and
    // one of the things most readily read as "this was shot" rather than "this was rendered".
    // Halation spreads OUT of a highlight onto what surrounds it, so the threshold is applied to each
    // tap as it is gathered, not to the pixel being written: masking the result instead would trap the
    // bleed inside the bright area, where it does nothing. The gather is on linear values - averaging
    // gamma numbers makes a highlight next to shadow come out far too bright - the radii are fractions
    // of the frame rather than pixels so the effect does not shrink with resolution, and only what is
    // genuinely near clipping contributes, so a bright picture does not turn into a warm wash.
    // Rendered at a quarter of the width and height: it is a wide soft glow, and a 30-tap pass at full
    // size every frame is real money for a difference nobody can see.
    // The ring of taps is turned, and its radius nudged, by a different amount at every pixel. With the
    // same 30 taps everywhere, anything thin and bright - writing, wire lines, tracker boxes - came back
    // as 30 faint copies of itself in a ring around it, which reads as ghosted text, not as a glow. Turned
    // per pixel the copies smear into one soft halo, and the quarter-size picture smooths what is left.
    pre: `void main(){ vec3 s=vec3(0.); float w=0.; float j=hash21(gl_FragCoord.xy)*6.2832, jr=hash21(gl_FragCoord.yx+7.3);
      for(int r=1;r<=3;r++){ float rad=float(r*r)*.0052*(.7+.6*fract(jr+float(r)*.37)), k=1./float(r);
        for(int i=0;i<10;i++){ float a=float(i)*.6283+float(r)*.41+j;
          vec3 t=toLin2(texture(uIn0,vUv+vec2(cos(a)/uAspect,sin(a))*rad).rgb)*p_exposure*p_exposure;
          s+=t*smoothstep(.70,1.25,max(t.r,max(t.g,t.b)))*k; w+=k; } }
      fragColor=vec4(s/max(w,1e-4)*vec3(1.,.75,.65),1.); }`,
    main: `uniform sampler2D uHal;
void main(){
  // Exposure and halation are light, so they are applied on linear values - but the trip there and
  // back is two sets of pow() per pixel, and with neither of them in play it is an expensive way of
  // arriving at the number we started with. The test is on uniforms, so the branch is free.
  vec3 c=max(T0(vUv),0.);
  if(p_halo>.001||abs(p_exposure-1.)>.002)
    c=toSrgb(toLin(c)*p_exposure*p_exposure+texture(uHal,vUv).rgb*p_halo*.9);
  c=tonemap(c,p_tone);
  c=c*(1.-p_fade)+p_fade*.5;
  // grain belongs in the mid-tones: film has almost none in the blacks and none in a blown highlight,
  // and it is sized in pixels so it does not turn to mush when the picture is scaled
  if(p_grain>.001){ float l=luma(c); float amt=p_grain*.08*(1.-pow(abs(l*2.-1.),2.));
    vec2 gp=floor(vUv*uRes/1.5)+floor(uTime*24.);
    c+=vec3(hash21(gp),hash21(gp+19.7),hash21(gp+71.3))*amt-amt*.5; }
  float r=length((vUv-.5)*vec2(uAspect,1.));
  c*=1.-p_vig*smoothstep(.30,1.05,r);
  if(p_dith>.5) c=dither(c,vUv*uRes);
  fragColor=vec4(clamp(c,0.,1.),1.);
}`,
  },
  render(c) {
    const s = c.state;
    if (c.P.halo > 0.001) {
      const w = Math.max(4, c.out.w >> 2),
        h = Math.max(4, c.out.h >> 2);
      if (!s.hal || s.hal.w !== w || s.hal.h !== h) {
        if (s.hal) c.eng.free(s.hal);
        s.hal = c.eng.rt(w, h);
      }
      c.run('pre', s.hal, {}, { uIn0: c.ins[0]?.tex });
      c.run('main', c.out, {}, { uIn0: c.ins[0]?.tex, uHal: s.hal.tex });
    }
    // With no halation the glow texture is never read, but the shader still declares it, and an unbound sampler
    // falls back to whatever texture was used last: often this node's own target, which the browser reports as a
    // feedback loop on every frame. Bind the input there instead, which is always safe to read.
    else c.run('main', c.out, {}, { uIn0: c.ins[0]?.tex, uHal: c.ins[0]?.tex });
  },
  dispose(st, e) {
    if (st.hal) e.free(st.hal);
    st.hal = null;
  },
});

for (const d of FX2_NODES) add(d);
for (const d of SOURCE_NODES) add(d);
for (const d of MOD_NODES) add(d);
for (const d of CHOP_NODES) add(d);
for (const d of CHOP_MORE) add(d);
for (const d of MESH_NODES) add(d);
for (const d of VISION_NODES) add(d);
for (const d of OVERLAY_NODES) add(d);
for (const d of BODY_NODES) add(d);
for (const d of FX3_NODES) add(d);
for (const d of FX4_NODES) add(d);
for (const d of FX5_NODES) add(d);
for (const d of LIGHT_EXTRUDE_NODES) add(d);
for (const d of FX6_NODES) add(d);
for (const d of FX7_NODES) add(d);
for (const d of FX8_NODES) add(d);
for (const d of FX9_NODES) add(d);
for (const d of FX10_NODES) add(d);
for (const d of FX11_NODES) add(d);
for (const d of FX12_NODES) add(d);
for (const d of FX13_NODES) add(d);
for (const d of PORTRAIT_NODES) add(d);
for (const d of INST3D_NODES) add(d);
for (const d of LOOP_NODES) add(d);
for (const d of TOUCH_NODES) add(d);
for (const d of SHADER_NODES) add(d);
for (const d of SOUND_SPOT_NODES) add(d);
for (const d of MIDI_NODES) add(d);
for (const d of BLOCK_NODES) add(d);
for (const d of POP_NODES) add(d);
for (const d of BUILD3D_NODES) add(d);
for (const d of BUILD3D_TOOLS) add(d);
for (const d of CLONE3D_NODES) add(d);
for (const d of AXIOM_NODES) add(d);
for (const d of TIDE_NODES) add(d);
for (const d of VBLOOM_NODES) add(d);
for (const d of CELL_NODES) add(d);
for (const d of DATA_NODES) add(d);
for (const d of SEW_NODES) add(d);
for (const d of CLOTH3D_NODES) add(d);
for (const d of SMOKE3D_NODES) add(d);
for (const d of TD_MORE_NODES) add(d);
for (const d of SOPS_MORE) add(d);
for (const d of [...SOLID3D_NODES, ...FACE_NODES, ...POPCODE_NODES]) add(d);
for (const d of COLOUR_NODES) add(d);
for (const d of SCRIPT_NODES) add(d);
for (const d of MELT_NODES) add(d);

// Every plain generator gets an optional picture port: plug footage in and the generator can blend with it, warp it or mask it.
for (const d of defs)
  if (d.cat === 'gen' && d.inputs === 0 && !d.render) {
    d.inputs = 1;
    d.optionalInput = true;
    d.inputNames = ['picture (optional)'];
    d.genBlend = true;
    d.params.push(
      G('Use with a picture (plug footage into the left port)'),
      S(
        'gmode',
        'Combine with picture',
        ['Off - generator only', 'Warp picture', 'Add', 'Screen', 'Multiply', 'Overlay', 'Difference', 'Use as mask'],
        0,
      ),
      R('gamt', 'Combine amount', 0, 1, 1),
    );
  }

// a setting that only means something for some choices of "Apply to", and is shown only with those
const where = (areas, p) => ({ ...p, when: { wh_area: areas } });
for (const d of defs)
  if (
    ['fx', 'glitch', 'detect', 'sim'].includes(d.cat) &&
    d.inputs >= 1 &&
    d.type !== 'maskmix' &&
    d.type !== 'loopin' &&
    d.type !== 'loopout' &&
    d.type !== 'switchpic' &&
    d.type !== 'layout' &&
    d.type !== 'cachepic' &&
    d.type !== 'nullpic' &&
    !d.plain && // utilities about size, history and arithmetic, where a mix or a mask means nothing
    !d.depth &&
    !d.params.some(p => p.k === 'wet')
  ) {
    d.params.push(
      G('Blend'),
      R('wet', 'Effect mix', 0, 1, 1),
      G('Where it applies'),
      S(
        'wh_area',
        'Apply to',
        [
          'Whole picture',
          'Bright parts',
          'Dark parts',
          'A colour I pick',
          'Circle',
          'Box',
          'Horizontal stripe',
          'Where I paint with my finger',
          'Noise blobs',
          'Edges and detail',
        ],
        0,
      ),
      where([1, 2, 3, 4, 5, 6, 7, 8, 9], R('wh_soft', 'Edge softness', 0, 1, 0.25)),
      where([1, 2, 3, 4, 5, 6, 7, 8, 9], B('wh_inv', 'Flip: apply to everything else')),
      where([1, 2, 8, 9], R('wh_lvl', 'Threshold', 0, 1, 0.5)),
      where([3], C('wh_col', 'Colour to pick', '#ff3a8c')),
      where([3], R('wh_tol', 'Colour range', 0.02, 0.5, 0.15)),
      where([4, 5, 8], R('wh_x', 'Area left / right', 0, 1, 0.5)),
      where([4, 5, 6], R('wh_y', 'Area up / down', 0, 1, 0.5)),
      where([4, 5, 6, 8], R('wh_size', 'Area size', 0.05, 1.2, 0.3)),
      where([7], R('wh_brush', 'Finger brush size', 0.02, 0.4, 0.12)),
      where([7], R('wh_fade', 'Painted area fades away', 0, 1, 0.2)),
      where([7], B('wh_clear', 'Clear painting (flip on, then off)')),
      where([1, 2, 3, 4, 5, 6, 7, 8, 9], B('wh_show', 'Show the area in green')),
    );
  }

// Every port gets a name, so the editor can print one beside every dot instead of leaving most of
// them as anonymous grey circles. 131 of the 244 types that take something in never spelled theirs
// out, and every one of those takes exactly one thing whose meaning is the same across its whole
// category - so a default by category is both shorter and less likely to rot than 131 hand-written
// strings. Anything a node names for itself is left alone, which includes the generators above.
// With this run the registry names every declared port, which is what lets the editor print a name
// beside each dot without a second table of its own to keep in step.
const DEFAULT_IN = d => (isSigDef(d) ? 'signal' : d.cat === 'detect' ? 'video' : d.cat === 'out' ? 'picture to show' : 'picture');
for (const d of defs)
  if (d.inputs)
    d.inputNames = Array.from({ length: d.inputs }, (_, i) => d.inputNames?.[i] || (d.inputs === 1 ? DEFAULT_IN(d) : `in ${i + 1}`));

// Glow for every effect that draws lines, boxes or text on top of the picture (trackers, HUDs, plexus...).
// Thin canvas lines read as cheap on a phone; a soft bloom around them is what makes them look finished.
// A ring of samples at three radii, but fixed: the old one divided by 14 when its weights summed to
// 22, so every glow in the app ran about 1.6x hot and read as a flat smear instead of a bright core
// with a soft falloff. The spread is in pixels now, not in UV, so it no longer shrinks when the
// preview drops resolution. Gathered on linear light, which is what makes it read as light.
// The angles turn with the radius so the samples do not line up into spokes. And the whole ring is turned, and
// each radius stretched, by a different amount at every pixel: with the same 36 taps everywhere, anything thin
// and sharp (a tracker box, a label, a hairline) came back as a ring of 36 faint copies of itself up to 19 pixels
// out, which reads as ghosted, doubled writing rather than as glow. Turned per pixel the copies smear into one
// soft halo.
const OV_GLOW = `vec3 ovGlow(vec2 uv){ vec3 s=vec3(0.); float w=0.;
  float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))*6.2832, jr=hash21(gl_FragCoord.xy+3.7);
  for(int r=1;r<=3;r++){ float rad=float(r*r)*2.1/uRes.y*(.65+.7*fract(jr+float(r)*.618)), k=1./float(r);
    for(int i=0;i<12;i++){ float a=float(i)*.5236+float(r)*.31+j;
      vec4 t=texture(uOv,uv+vec2(cos(a)/uAspect,sin(a))*rad); s+=toLin2(t.rgb)*t.a*k; w+=k; } }
  return toSrgb2(s/max(w,1e-4)); }`;
function addOverlayGlow(src) {
  if (!src.includes('texture(uOv,vUv)') || src.includes('ovGlow')) return src;
  const i = src.lastIndexOf('fragColor=vec4(c,1.);');
  if (i < 0) return src;
  src = src.slice(0, i) + 'fragColor=vec4(c+ovGlow(vUv)*p_oglow,1.);' + src.slice(i + 'fragColor=vec4(c,1.);'.length);
  return src.replace('uniform sampler2D uOv;', 'uniform sampler2D uOv;\n' + OV_GLOW);
}
for (const d of defs) {
  let hit = false;
  if (d.frag) {
    const f = addOverlayGlow(d.frag);
    hit = f !== d.frag;
    d.frag = f;
  }
  if (d.frags)
    for (const k in d.frags) {
      const f = addOverlayGlow(d.frags[k]);
      if (f !== d.frags[k]) {
        hit = true;
        d.frags[k] = f;
      }
    }
  if (hit) d.params.push(R('oglow', 'Line glow', 0, 2, 0.8));
}

// Quality pass for every ray-marched 3D node: several samples per pixel for smooth edges, more march steps
// for finer detail, and soft highlight roll-off instead of hard clipping. The node's own shader is renamed
// to main0() and run once per sample from a wrapper main().
const AA_WRAP = `
vec3 fin3(vec3 c){ c=max(c,0.); if(p_film>.5){ float m=max(c.r,max(c.g,c.b)); if(m>.72){ float k=.72+.28*(1.-exp(-(m-.72)/.28)); c*=k/m; } } return clamp(c,0.,1.); }
void main(){ int n=p_aa<.5?1:(p_aa<1.5?2:4); vec2 px=1./uRes; vec4 acc=vec4(0.);
  vec2 o2[2]=vec2[2](vec2(.25,.25),vec2(.75,.75)); vec2 o4[4]=vec2[4](vec2(.125,.625),vec2(.375,.125),vec2(.625,.875),vec2(.875,.375));
  for(int i=0;i<4;i++){ if(i>=n) break; vec2 o=n==1?vec2(.5):(n==2?o2[i]:o4[i]); UV=vUv+(o-.5)*px; main0(); acc+=FC; }
  vec4 c=acc/float(n); c.rgb+=(hash21(vUv*uRes+fract(uTime*7.))-.5)/255.; fragColor=vec4(c.rgb,1.); }`;
function upgrade3D(src) {
  let b = src
    .replace(/\bvUv\b/g, 'UV')
    .replace(/\bfragColor\b/g, 'FC')
    .replace(/void main\(\)/, 'void main0()');
  b = b.replace(/FC=vec4\(clamp\((.+?),0\.,1\.\),1\.\)/g, 'FC=vec4(fin3($1),1.)');
  b = b.replace(/for\(int (\w)=0;\1<(\d+);/g, (m, v, n) => (+n >= 40 ? `for(int ${v}=0;${v}<int(float(${n})*p_hqd);` : m));
  return 'vec2 UV; vec4 FC;\nvec3 fin3(vec3 c);\n' + b + AA_WRAP;
}
for (const d of defs)
  if (d.cat === 'd3' && d.frag && /void main\(\)/.test(d.frag)) {
    d.frag = upgrade3D(d.frag);
    d.hq = true;
    d.params.push(
      G('Quality'),
      S('aa', 'Smooth edges', ['Off (fastest)', '2× samples', '4× samples (sharpest, slow)'], 1),
      R('hqd', 'Ray precision', 1, 3, 1.5, 0.1),
      B('film', 'Soft highlights', true),
    );
  }

export const NODE_TYPES = Object.fromEntries(defs.map(d => [d.type, d]));
export const NODE_LIST = defs;
