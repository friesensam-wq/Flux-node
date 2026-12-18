// Sixth pack: turn flat 2D pictures into 3D. Extrude, spin a silhouette into a vase, stack paper layers, or stand the picture up as a card in a room.
// All of them can be turned with your finger on the output screen.
import { R, S, C, B, G } from '../kit.js';
import { dragOrbit } from '../touch.js';

export const FX7_NODES = [];
const add = d => FX7_NODES.push(d);
const ROT3 = `
mat3 rotM(vec3 a){ float cx=cos(a.x),sx=sin(a.x),cy=cos(a.y),sy=sin(a.y),cz=cos(a.z),sz=sin(a.z);
  mat3 X=mat3(1.,0.,0., 0.,cx,sx, 0.,-sx,cx); mat3 Y=mat3(cy,0.,-sy, 0.,1.,0., sy,0.,cy); mat3 Z=mat3(cz,sz,0., -sz,cz,0., 0.,0.,1.); return Z*Y*X; }
vec3 skyc(vec3 r){ vec3 s=mix(p_bg2,p_bg1,clamp(r.y*.6+.5,0.,1.))*1.4+vec3(.5,.55,.7)*exp(-abs(r.y-.1)*7.)*.5+vec3(.9,.95,1.)*smoothstep(.55,.9,r.y)*.35; return s; }
`;
const TOUCH_UNI = 'uniform float uDY,uDP,uZm;\n';
const TOUCH_P = [R('touch', 'Finger turns it', 0, 2, 1)];

const run = c => {
  const o = dragOrbit(c, c.P);
  c.run('main', c.out, { uDY: o.dy, uDP: o.dp, uZm: o.zm });
};

// ------------------------------------------------------------------ extrude
add({
  type: 'extrude3d',
  smooth: true,
  label: 'Extrude to 3D',
  cat: 'd3',
  inputs: 1,
  inputNames: ['2D picture or shape'],
  desc: 'Turns any flat picture into a solid 3D object. Bright shapes become slabs, relief carvings or puffy inflated forms with bevels, lit and spinning. Drag with a finger to turn it, pinch to zoom.',
  params: [
    S('mode', 'Make it', ['Cutout slab (bright = solid)', 'Relief (brightness = height)', 'Inflate (puffy balloon)'], 0),
    R('thr', 'Cut-off level', 0.02, 0.9, 0.35),
    R('depth', 'Thickness', 0.05, 1.6, 0.45),
    R('bevel', 'Rounded edge', 0, 0.6, 0.18),
    R('smooth', 'Soften shape', 0, 4, 1.2),
    B('inv', 'Flip bright and dark'),
    S('side', 'Sides look like', ['Stretched picture', 'Darker picture', 'Solid color'], 1),
    C('sidec', 'Side color', '#ffb347'),
    R('shine', 'Shine', 0, 2, 0.8),
    R('refl', 'Reflection', 0, 1, 0.35),
    R('amb', 'Ambient light', 0, 1, 0.3),
    R('size', 'Size', 0.5, 2.5, 1.5),
    R('spiny', 'Auto spin', -90, 90, 14, 1, '°/s'),
    R('tilt', 'Tilt', -60, 60, 10, 1, '°'),
    R('cam', 'Camera distance', 3, 12, 6),
    R('fov', 'Zoom', 1, 4, 2.2),
    TOUCH_P[0],
    C('bg1', 'Backdrop top', '#16233b'),
    C('bg2', 'Backdrop bottom', '#05070d'),
    R('shadow', 'Soft shadow', 0, 1, 0.6),
    R('steps', 'Quality', 30, 110, 70, 1),
  ],
  frag:
    ROT3 +
    TOUCH_UNI +
    `
mat3 OM;
float msk(vec2 uv){ float l=luma(textureLod(uIn0,uv,0.).rgb); return p_inv>.5?1.-l:l; }
float mblur(vec2 uv){ float r=p_smooth*.006; float s=msk(uv)*.25+(msk(uv+vec2(r,0.))+msk(uv-vec2(r,0.))+msk(uv+vec2(0.,r))+msk(uv-vec2(0.,r)))*.125+(msk(uv+vec2(r))+msk(uv-vec2(r))+msk(uv+vec2(r,-r))+msk(uv+vec2(-r,r)))*.0625; return s; }
vec2 uvOf(vec2 xy){ return xy/(2.*p_size*vec2(uAspect,1.))+.5; }
float map(vec3 p){
  vec2 uv=uvOf(p.xy); vec2 o=max(abs(uv-.5)-.5,0.); float out_=length(o*vec2(uAspect,1.))*p_size*2.;
  float m=mblur(clamp(uv,0.,1.)); float inside=m-p_thr;
  float tz; float e=clamp(inside/max(p_bevel,.001),0.,1.); float rnd=p_bevel>.001?sqrt(1.-pow(1.-e,2.)):1.;
  if(p_mode<.5) tz=p_depth*p_size*.5*rnd; else if(p_mode<1.5) tz=p_depth*p_size*.5*clamp((m-p_thr)/(1.-p_thr),0.,1.)*rnd; else tz=p_depth*p_size*.6*sqrt(clamp(inside/(1.-p_thr),0.,1.));
  float dz=abs(p.z)-tz; float dm=(-inside)*p_size*1.1+out_*2.;
  return max(dz,dm)*.62;
}
void main(){
  vec2 uv=(vUv-.5)*vec2(uAspect,1.); float tt=uTime;
  OM=rotM(vec3(radians(p_tilt)+uDP,radians(p_spiny)*tt+uDY,0.));
  vec3 ro=vec3(0.,0.,p_cam); vec3 rd=normalize(vec3(uv,-p_fov*uZm));
  vec3 roo=ro*OM, rdo=rd*OM;
  vec3 bg=mix(p_bg2,p_bg1,smoothstep(0.,1.,vUv.y)); vec3 col=bg;
  float t=max(p_cam-p_size*2.6,0.),md=1e3; bool hit=false; vec3 p=roo; int mx=int(p_steps);
  for(int i=0;i<110;i++){ if(i>=mx) break; p=roo+rdo*t; float d=map(p); md=min(md,d); if(d<.0015){hit=true;break;} t+=d; if(t>p_cam+p_size*3.) break; }
  if(hit){
    vec2 e=vec2(.004,-.004); vec3 n=normalize(e.xyy*map(p+e.xyy)+e.yyx*map(p+e.yyx)+e.yxy*map(p+e.yxy)+e.xxx*map(p+e.xxx));
    vec2 puv=clamp(uvOf(p.xy),0.,1.); vec3 pic=textureLod(uIn0,puv,0.).rgb; float face=smoothstep(.45,.85,abs(n.z));
    vec3 side=p_side<.5?pic:(p_side<1.5?pic*.45:p_sidec); vec3 base=mix(side,pic,face);
    vec3 nw=OM*n; vec3 l=normalize(vec3(.5,.7,.6)); float dif=max(dot(nw,l),0.); vec3 vd=-rd; float spc=pow(max(dot(reflect(-l,nw),vd),0.),40.)*p_shine; float fre=pow(1.-max(dot(nw,vd),0.),3.);
    vec3 r=reflect(rd,nw); vec3 env=skyc(r);
    col=base*(p_amb+dif*(1.-p_amb))+spc+env*fre*p_refl;
  } else { vec2 q=uv; col*=1.-.3*dot(q,q); col+=vec3(.0);
    if(p_shadow>0.){ float sd=length(uv-vec2(.0,-.38))/(p_size*.55); col*=1.-p_shadow*.5*smoothstep(1.,.2,sd*vec2(.6,2.2).x); } }
  fragColor=vec4(clamp(col,0.,1.),1.);
}`,
  render: run,
});

// ------------------------------------------------------------------ lathe
add({
  type: 'lathe3d',
  smooth: true,
  label: 'Spin into 3D (lathe)',
  cat: 'd3',
  inputs: 1,
  inputNames: ['silhouette picture'],
  desc: 'Takes the outline of a flat shape and spins it around an axis into a round 3D object like a vase, bottle, chess piece or lamp. Your picture wraps around it. Drag to turn it.',
  params: [
    S('prof', 'Outline taken from', ['Right half', 'Left half', 'Both halves averaged'], 2),
    R('thr', 'Outline cut-off', 0.05, 0.9, 0.14),
    B('inv', 'Flip bright and dark'),
    R('height', 'Height', 0.5, 2.5, 1.5),
    R('width', 'Width', 0.3, 2.5, 1.2),
    R('round', 'Smooth outline', 0, 1, 0.5),
    S('wrap', 'Picture goes', ['Wrapped around', 'Projected from front', 'Solid color'], 0),
    C('col', 'Solid color', '#d9c7a8'),
    R('shine', 'Shine', 0, 2, 1),
    R('refl', 'Reflection', 0, 1.2, 0.5),
    R('amb', 'Ambient light', 0, 1, 0.25),
    R('spiny', 'Spin', -120, 120, 25, 1, '°/s'),
    R('tilt', 'Tilt', -60, 60, 14, 1, '°'),
    R('cam', 'Camera distance', 3, 12, 6.5),
    R('fov', 'Zoom', 1, 4, 2.2),
    TOUCH_P[0],
    C('bg1', 'Backdrop top', '#1b2438'),
    C('bg2', 'Backdrop bottom', '#05070d'),
    R('steps', 'Quality', 30, 100, 64, 1),
  ],
  frag:
    ROT3 +
    TOUCH_UNI +
    `
mat3 OM;
float m(vec2 uv){ float l=luma(textureLod(uIn0,uv,0.).rgb); return p_inv>.5?1.-l:l; }
float radiusAt(float y){
  float v=y/(2.*p_height)+.5; if(v<0.||v>1.) return -1.;
  float best=-1.;
  for(int side=0;side<2;side++){ if(p_prof<.5&&side==1) break; if(p_prof>.5&&p_prof<1.5&&side==0) continue; float sg=side==0?1.:-1.; float r=0.;
    for(int k=0;k<16;k++){ float u=.5+sg*(float(k)+.5)/16.*.5; if(m(vec2(u,v))>p_thr) r=(float(k)+1.)/16.; else break; }
    best=side==0?r:(best<0.?r:(p_prof>1.5?(best+r)*.5:r)); if(p_prof>1.5&&side==0) best=r; }
  return best;
}
float map(vec3 p){
  float r=radiusAt(p.y); float rr=r*p_width*.9; float lr=length(p.xz);
  float d=(r<.04)?(lr+.1):(lr-rr); d=max(d,abs(p.y)-p_height);
  return d*(.55+.2*p_round);
}
void main(){
  vec2 uv=(vUv-.5)*vec2(uAspect,1.); float tt=uTime;
  OM=rotM(vec3(radians(p_tilt)+uDP,radians(p_spiny)*tt+uDY,0.)); vec3 ro=vec3(0.,0.,p_cam); vec3 rd=normalize(vec3(uv,-p_fov*uZm)); vec3 roo=ro*OM,rdo=rd*OM;
  vec3 bg=mix(p_bg2,p_bg1,smoothstep(0.,1.,vUv.y)); vec3 col=bg; float t=max(p_cam-3.5,0.); bool hit=false; vec3 p=roo; int mx=int(p_steps);
  for(int i=0;i<100;i++){ if(i>=mx) break; p=roo+rdo*t; float d=map(p); if(d<.002){hit=true;break;} t+=d; if(t>p_cam+4.) break; }
  col*=1.-.3*dot(uv,uv);
  if(hit){ vec2 e=vec2(.004,-.004); vec3 n=normalize(e.xyy*map(p+e.xyy)+e.yyx*map(p+e.yyx)+e.yxy*map(p+e.yxy)+e.xxx*map(p+e.xxx));
    vec3 base; if(p_wrap<.5) base=textureLod(uIn0,mirr(vec2(atan(p.x,p.z)/TAU*1.+.5,p.y/(2.*p_height)+.5)),0.).rgb; else if(p_wrap<1.5) base=textureLod(uIn0,clamp(vec2(p.x/(2.*p_height*uAspect*.6)+.5,p.y/(2.*p_height)+.5),0.,1.),0.).rgb; else base=p_col;
    vec3 nw=OM*n; vec3 l=normalize(vec3(.5,.7,.6)); float dif=max(dot(nw,l),0.); float spc=pow(max(dot(reflect(-l,nw),-rd),0.),40.)*p_shine; float fre=pow(1.-max(dot(nw,-rd),0.),3.);
    vec3 env=mix(p_bg2,p_bg1,clamp(reflect(rd,nw).y*.6+.5,0.,1.))*1.5+vec3(.4)*exp(-abs(reflect(rd,nw).y-.1)*6.)*.4;
    col=base*(p_amb+dif*(1.-p_amb))+spc+env*(fre+.05)*p_refl; }
  fragColor=vec4(clamp(col,0.,1.),1.);
}`,
  render: run,
});

// ------------------------------------------------------------------ paper layers
add({
  type: 'papercut3d',
  smooth: true,
  label: 'Paper layers 3D',
  cat: 'd3',
  inputs: 1,
  inputNames: ['2D picture'],
  desc: 'Slices a picture by brightness into stacked cut-paper layers with soft shadows, like a topographic model or a pop-up book. Orbit it with your finger.',
  params: [
    R('layers', 'Layers', 3, 24, 12, 1),
    R('gap', 'Space between layers', 0.02, 0.4, 0.12),
    R('lo', 'First layer at', 0, 0.6, 0.08),
    R('hi', 'Last layer at', 0.4, 1, 0.9),
    B('inv', 'Flip bright and dark'),
    S('color', 'Layer color', ['Picture', 'Tinted by height', 'Solid paper'], 0),
    C('c1', 'Back layer', '#14307a'),
    C('c2', 'Front layer', '#ffe9c0'),
    R('shadow', 'Layer shadows', 0, 1, 0.7),
    R('edge', 'Cut edge glow', 0, 2, 0.6),
    R('size', 'Size', 0.5, 2.5, 1.5),
    R('yaw', 'Turn', -60, 60, 22, 1, '°'),
    R('pitch', 'Tilt', -60, 60, 14, 1, '°'),
    R('sway', 'Auto sway', 0, 60, 18, 1, '°'),
    R('cam', 'Camera distance', 3, 12, 6),
    R('fov', 'Zoom', 1, 4, 2.2),
    TOUCH_P[0],
    C('bg1', 'Backdrop top', '#101830'),
    C('bg2', 'Backdrop bottom', '#05070d'),
  ],
  frag:
    ROT3 +
    TOUCH_UNI +
    `
float lm(vec2 uv){ if(uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.) return -1.; float l=luma(textureLod(uIn0,uv,0.).rgb); return p_inv>.5?1.-l:l; }
void main(){
  vec2 uv=(vUv-.5)*vec2(uAspect,1.); float tt=uTime;
  mat3 R=rotM(vec3(radians(p_pitch)+uDP,radians(p_yaw)+sin(tt*.5)*radians(p_sway)+uDY,0.));
  vec3 ro=vec3(0.,0.,p_cam)*R; vec3 rd=normalize(vec3(uv,-p_fov*uZm))*R;
  vec3 col=mix(p_bg2,p_bg1,smoothstep(0.,1.,vUv.y)); col*=1.-.3*dot(uv,uv); int n=int(p_layers); float D=p_gap*float(n);
  for(int i=0;i<24;i++){ if(i>=n) break; float f=float(i)/float(max(n-1,1)); float z=-D*.5+f*D; float t=(z-ro.z)/rd.z; if(t<0.) continue; vec3 h=ro+rd*t; vec2 puv=h.xy/(2.*p_size*vec2(uAspect,1.))+.5;
    float thr=mix(p_lo,p_hi,f); float l=lm(puv); float mk=smoothstep(thr-.01,thr+.01,l)*step(0.,l); if(mk<.01) continue;
    vec3 pic=textureLod(uIn0,puv,0.).rgb; vec3 lc=p_color<.5?pic:(p_color<1.5?mix(p_c1,p_c2,f):mix(p_c1,p_c2,.5)*(.7+.3*f)); float shade=.5+.5*f;
    float sh=1.; if(p_shadow>0.&&i<n-1){ float f2=float(i+1)/float(max(n-1,1)); float thr2=mix(p_lo,p_hi,f2); vec2 off=vec2(.012,-.018)*(1.+float(n-i)*.0)*p_size*2.*(p_gap*8.+.4); float l2=lm(puv-off); sh=1.-p_shadow*.55*smoothstep(thr2-.01,thr2+.01,l2)*step(0.,l2); }
    float rim=smoothstep(thr+.05,thr,l)*p_edge; vec3 c=lc*shade*sh+vec3(1.,.95,.85)*rim*.35; col=mix(col,c,mk); }
  fragColor=vec4(clamp(col,0.,1.),1.);
}`,
  render: run,
});

// ------------------------------------------------------------------ picture card in 3D
add({
  type: 'card3d',
  smooth: true,
  label: 'Picture in 3D room',
  cat: 'd3',
  inputs: 1,
  inputNames: ['picture'],
  desc: 'Stands your picture up as a card in a 3D space with perspective, a reflective floor and a shadow. Spin it, tilt it, throw it with your finger.',
  params: [
    R('size', 'Card size', 0.5, 2.2, 1.3),
    R('round', 'Rounded corners', 0, 0.4, 0.06),
    R('thick', 'Border', 0, 0.1, 0.02),
    C('border', 'Border color', '#f4f6ff'),
    R('bend', 'Curve', -1.2, 1.2, 0),
    R('yaw', 'Turn', -90, 90, 25, 1, '°'),
    R('pitch', 'Tilt', -60, 60, 6, 1, '°'),
    R('roll', 'Roll', -45, 45, 0, 1, '°'),
    R('spin', 'Auto spin', -90, 90, 0, 1, '°/s'),
    R('sway', 'Auto sway', 0, 60, 14, 1, '°'),
    B('floor', 'Reflective floor', true),
    R('fy', 'Floor height', 0.8, 2.5, 1.5),
    R('refl', 'Reflection', 0, 1, 0.45),
    R('shadow', 'Shadow', 0, 1, 0.6),
    R('cam', 'Camera distance', 3, 12, 6),
    R('fov', 'Zoom', 1, 4, 2.2),
    TOUCH_P[0],
    C('bg1', 'Backdrop top', '#18233a'),
    C('bg2', 'Backdrop bottom', '#05070d'),
    C('gc', 'Floor grid', '#36e0ff'),
    R('grid', 'Floor grid glow', 0, 1, 0.25),
  ],
  frag:
    ROT3 +
    TOUCH_UNI +
    `
bool card(vec3 ro,vec3 rd,mat3 R,out vec3 col,out float t){
  vec3 o=ro*R,d=rd*R; if(abs(d.z)<1e-4) return false; t=-o.z/d.z; if(t<0.) return false;
  vec3 h=o+d*t; vec2 q=h.xy; float bz=p_bend*(q.x*q.x)*.5; t=(-bz-o.z)/d.z; h=o+d*t; q=h.xy; vec2 hs=vec2(p_size*uAspect*.62,p_size*.62);
  vec2 uv=q/(2.*hs)+.5; vec2 dd=abs(q)-hs+p_round; float sd=length(max(dd,0.))+min(max(dd.x,dd.y),0.)-p_round; if(sd>0.) return false;
  vec3 pic=textureLod(uIn0,clamp(uv,0.,1.),0.).rgb; col=mix(pic,p_border,smoothstep(-p_thick,-p_thick+.006,sd)); if(d.z>0.) col*=.4; return t>0.; }
void main(){
  vec2 uv=(vUv-.5)*vec2(uAspect,1.); float tt=uTime;
  mat3 R=rotM(vec3(radians(p_pitch)+uDP,radians(p_yaw)+tt*radians(p_spin)+sin(tt*.5)*radians(p_sway)+uDY,radians(p_roll)));
  vec3 ro=vec3(0.,0.,p_cam); vec3 rd=normalize(vec3(uv,-p_fov*uZm));
  vec3 col=mix(p_bg2,p_bg1,smoothstep(0.,1.,vUv.y)); float fy=-p_fy; float tf=1e3; if(p_floor>.5&&rd.y<-1e-3) tf=(fy-ro.y)/rd.y;
  vec3 cc; float t; bool hit=card(ro,rd,R,cc,t);
  if(hit&&t<tf) col=cc;
  else if(tf<1e2){ vec3 p=ro+rd*tf; vec2 g=abs(fract(p.xz*.8)-.5); float ln=smoothstep(.46,.5,max(g.x,g.y))*p_grid*exp(-length(p.xz)*.2); vec3 fc=vec3(.015,.018,.03)+p_gc*ln;
    vec3 rr=vec3(rd.x,-rd.y,rd.z); vec3 c2; float t2; if(card(p+vec3(0.,.001,0.),rr,R,c2,t2)) fc=mix(fc,c2,p_refl*exp(-t2*.12));
    vec3 ld=normalize(vec3(.15,1.,.25)); vec3 c3; float t3; if(p_shadow>0.&&card(p+vec3(0.,.001,0.),ld,R,c3,t3)) fc*=1.-p_shadow*.6;
    col=mix(fc,col,exp(-tf*.05)*.0+.0)*1.; col=mix(col,p_bg2,1.-exp(-tf*.04)); }
  col*=1.-.25*dot(uv,uv); fragColor=vec4(clamp(col,0.,1.),1.);
}`,
  render: run,
});

const PRE = {
  extrude3d: [
    { n: 'Logo slab', p: { mode: 0 } },
    { n: 'Relief carving', p: { mode: 1, depth: 0.6 } },
    { n: 'Balloon', p: { mode: 2, bevel: 0.3, depth: 0.9, side: 0 } },
    { n: 'Gold', p: { side: 2, sidec: '#e8b84a', refl: 0.7, shine: 1.4 } },
  ],
  lathe3d: [
    { n: 'Vase', p: { prof: 2 } },
    { n: 'Chrome', p: { wrap: 2, col: '#c9d4e6', refl: 1, shine: 1.6 } },
    { n: 'Projected', p: { wrap: 1 } },
  ],
  papercut3d: [
    { n: 'Topo map', p: { color: 1, layers: 16 } },
    { n: 'Pop-up book', p: { color: 0, layers: 8, gap: 0.2 } },
    { n: 'Solid paper', p: { color: 2, c1: '#1c4fd1', c2: '#ffd9ec' } },
  ],
  card3d: [
    { n: 'Showroom', p: {} },
    { n: 'Curved screen', p: { bend: 0.8, yaw: 0, sway: 20 } },
    { n: 'Spinning card', p: { spin: 40, sway: 0 } },
  ],
};
for (const d of FX7_NODES) if (PRE[d.type]) d.presets = PRE[d.type];
