// Fourth effect pack: real 3D, ray-marched on the GPU. Every node takes your footage and wraps, lights or flies through it.
// 3D object, fly-over terrain, textured tunnel, 3D fractals, 2.5D depth parallax, bump lighting and light shafts.
import { R, S, C, B, G, hexRGB as hx, W } from '../kit.js';

export const FX4_NODES = [];
const add = d => FX4_NODES.push(d);

const ROT3 = `
mat3 rotM(vec3 a){ float cx=cos(a.x),sx=sin(a.x),cy=cos(a.y),sy=sin(a.y),cz=cos(a.z),sz=sin(a.z);
  mat3 X=mat3(1.,0.,0., 0.,cx,sx, 0.,-sx,cx); mat3 Y=mat3(cy,0.,-sy, 0.,1.,0., sy,0.,cy); mat3 Z=mat3(cz,sz,0., -sz,cz,0., 0.,0.,1.); return Z*Y*X; }
float sdBox3(vec3 p,vec3 b){ vec3 q=abs(p)-b; return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.); }
float smin3(float a,float b,float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*k*.25; }
vec3 envPic(vec3 r){ return textureLod(uIn0,mirr(vec2(atan(r.x,r.z)/TAU+.5,asin(clamp(r.y,-1.,1.))/PI+.5)),0.).rgb; }
`;

// ---------------------------------------------------------------- 3D object
add({
  type: 'obj3d',
  smooth: true,
  label: '3D object',
  cat: 'd3',
  inputs: 1,
  optionalInput: true,
  inputNames: ['picture to wrap'],
  desc: 'A real lit 3D shape with your footage wrapped on it, projected through it like glass, or reflected in it. Spin it, twist it, copy it into a lattice.',
  params: [
    G('Shape'),
    S('shape', 'Shape', ['Sphere', 'Cube', 'Rounded cube', 'Torus', 'Twisted ribbon', 'Octahedron', 'Blobs', 'Gyroid'], 2),
    R('size', 'Size', 0.3, 1.6, 1, 0.01),
    S('inst', 'Copies', ['Single', 'Row', 'Grid', 'Lattice'], 0),
    R('spread', 'How many each way', 1, 4, 1, 1),
    R('twist', 'Twist', -3, 3, 0),
    R('wobble', 'Wobble', 0, 2, 0),
    R('bump', 'Bump from picture', 0, 1, 0),
    G('Surface'),
    S('tex', 'Picture goes', ['Wrapped on surface', 'Seen through (glass)', 'Solid color', 'Rainbow normals'], 0),
    R('tile', 'Wrap repeat', 0.3, 4, 1),
    R('refr', 'Glass bend', 0, 3, 1),
    C('col', 'Solid color', '#9fe8ff'),
    R('refl', 'Reflection', 0, 1, 0.35),
    R('spec', 'Shine', 0, 2, 0.7),
    R('gloss', 'Shine tightness', 4, 120, 40, 1),
    R('amb', 'Ambient light', 0, 1, 0.28),
    R('rim', 'Rim glow', 0, 2, 0.5),
    C('rimc', 'Rim color', '#6ff0e0'),
    G('Motion'),
    R('sx', 'Spin X', -120, 120, 14, 1, '°/s'),
    R('sy', 'Spin Y', -120, 120, 28, 1, '°/s'),
    R('sz', 'Spin Z', -120, 120, 0, 1, '°/s'),
    R('tx', 'Tilt X', -180, 180, 0, 1, '°'),
    R('ty', 'Tilt Y', -180, 180, 0, 1, '°'),
    G('Camera & light'),
    R('cam', 'Camera distance', 2, 12, 5),
    R('fov', 'Zoom', 0.8, 4, 2),
    R('orbit', 'Orbit', -180, 180, 0, 1, '°'),
    R('orbitspin', 'Orbit speed', -60, 60, 0, 1, '°/s'),
    R('elev', 'Height angle', -70, 70, 14, 1, '°'),
    R('laz', 'Light angle', -180, 180, 40, 1, '°'),
    R('lel', 'Light height', 0, 85, 45, 1, '°'),
    B('shadow', 'Soft shadows', true),
    B('ao', 'Contact shading', true),
    G('Backdrop'),
    S('bgm', 'Behind it', ['Your picture', 'Gradient', 'Solid'], 1),
    C('bg1', 'Top color', '#16233b'),
    C('bg2', 'Bottom color', '#05070d'),
    R('glow', 'Halo', 0, 2, 0.3),
    C('glowc', 'Halo color', '#59e4ff'),
    R('fog', 'Depth fade', 0, 3, 0.4),
  ],
  frag:
    ROT3 +
    `
mat3 OM;
vec3 triTex(vec3 p,vec3 n){ vec3 w=pow(abs(n),vec3(6.)); w/=dot(w,vec3(1.));
  vec2 a=mirr(p.zy*.5*p_tile+.5),b=mirr(p.xz*.5*p_tile+.5),c=mirr(p.xy*.5*p_tile+.5);
  return textureLod(uIn0,a,0.).rgb*w.x+textureLod(uIn0,b,0.).rgb*w.y+textureLod(uIn0,c,0.).rgb*w.z; }
float shapeD(vec3 q){
  float s=p_size, k=p_shape;
  if(k<.5) return length(q)-s;
  if(k<1.5) return sdBox3(q,vec3(s*.78));
  if(k<2.5) return sdBox3(q,vec3(s*.62))-s*.16;
  if(k<3.5){ vec2 t=vec2(length(q.xz)-s*.8,q.y); return length(t)-s*.3; }
  if(k<4.5){ float a=atan(q.z,q.x); vec2 t=vec2(length(q.xz)-s*.8,q.y); t=rot(a*3.+uTime*.4)*t; vec2 u=abs(t)-vec2(s*.3,s*.07); return (length(max(u,0.))+min(max(u.x,u.y),0.)-s*.04)*.6; }
  if(k<5.5){ vec3 a=abs(q); return (a.x+a.y+a.z-s*.95)*.57735; }
  if(k<6.5){ float t=uTime*.7; float d=length(q-vec3(sin(t),cos(t*1.3),sin(t*.7))*s*.5)-s*.45; d=smin3(d,length(q-vec3(cos(t*1.1),sin(t*.9),cos(t))*s*.5)-s*.4,.5); d=smin3(d,length(q+vec3(sin(t*.6),cos(t*.8),0.)*s*.5)-s*.38,.5); return d; }
  float g=dot(sin(q*5.),cos(q.zxy*5.)); return max(length(q)-s*1.15,(abs(g)-.25)*.2);
}
float map(vec3 p){
  vec3 q=OM*p;
  if(p_inst>.5){ float sp=p_size*2.6; vec3 L=p_inst<1.5?vec3(p_spread,0.,0.):(p_inst<2.5?vec3(p_spread,0.,p_spread):vec3(p_spread)); q-=sp*clamp(floor(q/sp+.5),-L,L); }
  if(p_twist!=0.) q.xz=rot(q.y*p_twist)*q.xz;
  if(p_wobble>0.) q+=sin(q.zxy*3.+uTime*1.5)*p_wobble*.06;
  float d=shapeD(q);
  if(p_bump>0. && uHas.x>.5) d-=(luma(triTex(q,normalize(q+1e-3)))-.5)*p_bump*.2;
  return d;
}
void main(){
  vec2 uv=(vUv-.5)*vec2(uAspect,1.); float tt=uTime;
  OM=rotM(vec3(radians(p_tx)+tt*radians(p_sx),radians(p_ty)+tt*radians(p_sy),tt*radians(p_sz)));
  float oa=radians(p_orbit)+tt*radians(p_orbitspin), el=radians(p_elev);
  vec3 ro=vec3(sin(oa)*cos(el),sin(el),cos(oa)*cos(el))*p_cam;
  vec3 fw=normalize(-ro), rt=normalize(cross(fw,vec3(0.,1.,0.))), up=cross(rt,fw);
  vec3 rd=normalize(fw*p_fov+rt*uv.x+up*uv.y);
  bool hasPic=uHas.x>.5;
  vec3 bg;
  if(p_bgm>1.5) bg=p_bg1; else if(p_bgm<.5&&hasPic) bg=T0(vUv)*.9; else bg=mix(p_bg2,p_bg1,smoothstep(0.,1.,vUv.y));
  float t=0.,md=1e3; bool hit=false; vec3 p=ro;
  for(int i=0;i<110;i++){ p=ro+rd*t; float d=map(p); md=min(md,d); if(d<.0012){hit=true;break;} t+=d*.9; if(t>40.) break; }
  vec3 col=bg;
  if(hit){
    vec2 e=vec2(.0016,-.0016); vec3 n=normalize(e.xyy*map(p+e.xyy)+e.yyx*map(p+e.yyx)+e.yxy*map(p+e.yxy)+e.xxx*map(p+e.xxx));
    vec3 q=OM*p, nq=OM*n; vec3 base;
    if(p_tex<.5) base=hasPic?triTex(q,nq):vec3(.5+.5*step(.5,fract(q.x*2.))*step(.5,fract(q.y*2.)));
    else if(p_tex<1.5) base=hasPic?textureLod(uIn0,mirr(vUv+n.xy*p_refr*.12),0.).rgb:vec3(.8);
    else if(p_tex<2.5) base=p_col; else base=n*.5+.5;
    float la=radians(p_laz), le=radians(p_lel);
    vec3 l=normalize(vec3(sin(la)*cos(le),sin(le),cos(la)*cos(le)));
    float dif=max(dot(n,l),0.); float spc=pow(max(dot(reflect(-l,n),-rd),0.),p_gloss)*p_spec; float fre=pow(1.-max(dot(n,-rd),0.),3.);
    float sh=1.;
    if(p_shadow>.5){ float st=.04; for(int i=0;i<24;i++){ float d=map(p+n*.004+l*st); sh=min(sh,7.*d/st); st+=clamp(d,.03,.5); if(sh<.02||st>8.) break; } sh=clamp(sh,0.,1.); }
    float ao=1.;
    if(p_ao>.5){ float o=0.,w=1.; for(int i=1;i<=5;i++){ float h=.07*float(i); o+=(h-map(p+n*h))*w; w*=.6; } ao=clamp(1.-o*1.5,0.,1.); }
    vec3 r=reflect(rd,n); vec3 env=hasPic?envPic(r):mix(p_bg2,p_bg1,r.y*.5+.5)*1.4;
    col=base*(p_amb+dif*sh*(1.-p_amb))*ao+spc*sh+env*fre*p_refl*.9+p_rim*fre*p_rimc;
    col=mix(col,bg,1.-exp(-t*p_fog*.04));
  } else col+=p_glowc*p_glow*exp(-md*9.);
  fragColor=vec4(clamp(col,0.,1.),1.);
}`,
});

// ---------------------------------------------------------------- terrain fly-over
add({
  type: 'terrain3d',
  smooth: true,
  label: 'Fly-over terrain',
  cat: 'd3',
  inputs: 1,
  optionalInput: true,
  inputNames: ['height picture'],
  desc: 'Fly low over a landscape built from your picture: brightness becomes mountains. Sun, haze, water, glowing grid lines.',
  params: [
    G('Landscape'),
    R('height', 'Mountain height', 0.1, 3, 1.1),
    R('tile', 'Picture size', 0.2, 3, 1),
    B('inv', 'Flip high and low'),
    R('detail', 'Rocky detail', 0, 1, 0.25),
    R('water', 'Water level', 0, 0.8, 0),
    S('look', 'Colors', ['From picture', 'Height ramp'], 1),
    C('lo', 'Low', '#0b2a3d'),
    C('mid', 'Middle', '#4fae8f'),
    C('hi', 'High', '#f4fbff'),
    G('Flight'),
    R('speed', 'Fly speed', -3, 3, 0.6),
    R('alt', 'Camera height', 0.15, 4, 0.8),
    R('pitch', 'Look up / down', -40, 40, -8, 1, '°'),
    R('bank', 'Bank', -40, 40, 0, 1, '°'),
    R('sway', 'Side to side', 0, 3, 0.8),
    R('fov', 'Zoom', 0.6, 3, 1.4),
    G('Sky & light'),
    R('sun', 'Sun angle', -180, 180, 30, 1, '°'),
    R('sunh', 'Sun height', 2, 80, 22, 1, '°'),
    C('sky1', 'Sky top', '#2a4a8c'),
    C('sky2', 'Horizon', '#ffb48a'),
    R('fog', 'Haze', 0, 2, 0.6),
    R('far', 'View distance', 6, 60, 30, 1),
    G('Grid lines'),
    R('wire', 'Grid glow', 0, 1, 0),
    R('grid', 'Grid density', 0.5, 8, 2),
    C('gc', 'Grid color', '#7dffe6'),
  ],
  frag:
    ROT3 +
    `
float HT(vec2 xz){
  float h; if(uHas.x>.5) h=luma(textureLod(uIn0,mirr(xz*.1*p_tile+.5),0.).rgb); else h=fbm(xz*.35*p_tile);
  if(p_inv>.5) h=1.-h;
  if(p_detail>0.) h+=(fbm(xz*2.3)-.5)*p_detail*.35;
  return max(h,p_water);
}
void main(){
  vec2 uv=(vUv-.5)*vec2(uAspect,1.); float tt=uTime;
  vec3 ro=vec3(sin(tt*.23)*p_sway,0.,tt*p_speed);
  ro.y=max(p_alt,HT(ro.xz)*p_height+.25);
  vec3 rd=normalize(vec3(uv,p_fov));
  rd.yz=rot(radians(p_pitch))*rd.yz; rd.xy=rot(radians(p_bank))*rd.xy;
  float t=.02; bool hit=false; vec3 p=ro;
  for(int i=0;i<150;i++){ p=ro+rd*t; float h=p.y-HT(p.xz)*p_height; if(h<.0015*t){hit=true;break;} t+=max(h*.42,.012*t); if(t>p_far) break; }
  float sa=radians(p_sun), sl=radians(p_sunh);
  vec3 sd=normalize(vec3(sin(sa)*cos(sl),sin(sl),cos(sa)*cos(sl)));
  vec3 sky=mix(p_sky2,p_sky1,pow(clamp(rd.y*1.6+.1,0.,1.),.6));
  sky+=vec3(1.,.8,.55)*pow(max(dot(rd,sd),0.),48.)*.9;
  vec3 col=sky;
  if(hit){
    vec2 e=vec2(.012*max(1.,t*.12),0.);
    vec3 n=normalize(vec3((HT(p.xz-e.xy)-HT(p.xz+e.xy))*p_height,2.*e.x,(HT(p.xz-e.yx)-HT(p.xz+e.yx))*p_height));
    float h=HT(p.xz); vec3 base;
    if(p_look<.5&&uHas.x>.5) base=textureLod(uIn0,mirr(p.xz*.1*p_tile+.5),0.).rgb; else base=ramp3(h,p_lo,p_mid,p_hi);
    float dif=max(dot(n,sd),0.);
    vec3 c=base*(.22+dif*.95);
    if(h<=p_water+.002&&p_water>0.){ float fr=pow(1.-max(dot(n,-rd),0.),3.); c=mix(p_lo*.7,sky,.35+.5*fr)+vec3(1.,.85,.6)*pow(max(dot(reflect(rd,vec3(0.,1.,0.)),sd),0.),64.); }
    if(p_wire>0.){ vec2 g=abs(fract(p.xz*p_grid)-.5); float ln=smoothstep(.465,.5,max(g.x,g.y)); c=mix(c,c*.35,p_wire*.5)+p_gc*ln*p_wire*(1.-t/p_far); }
    col=mix(c,sky,1.-exp(-t*t*p_fog*.0018*(40./p_far)));
  }
  fragColor=vec4(clamp(col,0.,1.),1.);
}`,
});

// ---------------------------------------------------------------- tunnel
add({
  type: 'tunnel3d',
  smooth: true,
  label: '3D tunnel ride',
  cat: 'd3',
  inputs: 1,
  optionalInput: true,
  inputNames: ['picture for the walls'],
  desc: 'Ride through a round, square, hex or octagonal tunnel whose walls are your footage. Twist, pulse lights, fog and color fringing.',
  params: [
    S('shape', 'Tunnel shape', ['Round', 'Square', 'Hexagon', 'Octagon'], 0),
    R('speed', 'Ride speed', -3, 3, 0.6),
    R('twist', 'Corkscrew', -6, 6, 1),
    R('tiles', 'Picture repeats around', 1, 12, 3, 1),
    R('stretch', 'Picture length', 0.1, 1.5, 0.4),
    R('roll', 'Roll', -1, 1, 0.06),
    R('sway', 'Camera sway', 0, 2, 0.6),
    R('depth', 'Depth', 0.3, 3, 1),
    R('fog', 'Fog', 0, 3, 1),
    R('pulse', 'Light pulses', 0, 2, 0.6),
    C('pc', 'Pulse color', '#59e4ff'),
    C('fogc', 'Fog color', '#05070d'),
    R('chroma', 'Color fringing', 0, 0.15, 0.02, 0.002),
    R('wall', 'Wall brightness', 0.3, 2, 1.1),
  ],
  frag: `
vec3 wallTex(vec2 uv){
  uv.x=fract(uv.x); 
  if(uHas.x>.5) return textureLod(uIn0,vec2(uv.x,fract(uv.y)),0.).rgb;
  float c=step(.5,fract(uv.x*8.))*step(.5,fract(uv.y*8.))+step(.5,1.-fract(uv.x*8.))*step(.5,1.-fract(uv.y*8.));
  return mix(vec3(.05,.08,.16),vec3(.45,.9,1.),c)*(.6+.4*sin(uv.y*40.));
}
void main(){
  vec2 p=(vUv-.5)*vec2(uAspect,1.)+vec2(sin(uTime*.7),cos(uTime*.5))*p_sway*.07;
  float a=atan(p.y,p.x)+p_roll*uTime*TAU*.25; float r=length(p); float rr=r;
  if(p_shape>.5){ float sides=p_shape<1.5?4.:(p_shape<2.5?6.:8.); float an=TAU/sides; float aa=mod(a+an*.5,an)-an*.5; rr=r*cos(aa)/cos(an*.5); }
  float z=p_depth/max(rr,.0008);
  float ax=a/TAU*p_tiles+z*p_twist*.05, ay=z*p_stretch+uTime*p_speed;
  vec3 c;
  c.r=wallTex(vec2(ax,ay-p_chroma*z*.3)).r; c.g=wallTex(vec2(ax,ay)).g; c.b=wallTex(vec2(ax,ay+p_chroma*z*.3)).b;
  c*=p_wall;
  float f=exp(-p_fog*z*.09);
  float ring=pow(.5+.5*sin(z*5.-uTime*4.*abs(p_speed+.3)),10.)*p_pulse;
  c+=p_pc*ring*f; c*=.35+.65*smoothstep(0.,1.2,z*.35);
  c=mix(p_fogc,c,f);
  fragColor=vec4(clamp(c,0.,1.),1.);
}`,
});

// ---------------------------------------------------------------- fractals
add({
  type: 'fractal3d',
  smooth: true,
  label: '3D fractal',
  cat: 'd3',
  inputs: 1,
  optionalInput: true,
  inputNames: ['picture to reflect'],
  desc: 'Ray-marched Mandelbulb, Menger sponge or Mandelbox that spins, morphs and glows. Plug in footage to see it reflected in the metal.',
  params: [
    S('kind', 'Fractal', ['Mandelbulb', 'Menger sponge', 'Mandelbox'], 0),
    R('iter', 'Detail steps', 2, 10, 6, 1),
    W(R('power', 'Bulb power', 2, 12, 8, 0.1), { kind: [0] }),
    R('morph', 'Morph', 0, 4, 1.2),
    W(R('fold', 'Box fold', -2.5, 3, 2, 0.01), { kind: [2] }),
    R('sx', 'Spin', -90, 90, 14, 1, '°/s'),
    R('tilt', 'Tilt', -90, 90, 25, 1, '°'),
    R('cam', 'Camera distance', 1.5, 9, 3.2),
    R('breathe', 'Fly in and out', 0, 1.5, 0.25),
    R('zoom', 'Zoom', 0.8, 3, 1.6),
    R('steps', 'Quality', 30, 140, 80, 1),
    C('c1', 'Color A', '#0b2a4a'),
    C('c2', 'Color B', '#2fd1c5'),
    C('c3', 'Color C', '#ffe9b0'),
    R('ctrap', 'Color spread', 0.2, 3, 1),
    R('refl', 'Reflect picture', 0, 1, 0.85),
    R('glow', 'Glow', 0, 2, 0.6),
    C('glowc', 'Glow color', '#5de6ff'),
    C('bg1', 'Background top', '#0b1020'),
    C('bg2', 'Background bottom', '#020307'),
  ],
  frag:
    ROT3 +
    `
float trap;
float deBulb(vec3 p){ vec3 z=p; float dr=1.,r=0.; trap=1e9; float pw=p_power+sin(uTime*.35)*p_morph;
  for(int i=0;i<10;i++){ if(float(i)>=p_iter) break; r=length(z); if(r>2.5) break; float th=acos(clamp(z.z/r,-1.,1.)),ph=atan(z.y,z.x); dr=pow(r,pw-1.)*pw*dr+1.; float zr=pow(r,pw); th*=pw; ph*=pw;
    z=zr*vec3(sin(th)*cos(ph),sin(ph)*sin(th),cos(th))+p; trap=min(trap,dot(z,z)); }
  return .5*log(max(r,1e-4))*r/dr; }
float deMenger(vec3 p){ float d=sdBox3(p,vec3(1.)); float s=1.; trap=1e9;
  for(int m=0;m<5;m++){ if(float(m)>=p_iter) break; vec3 a=mod(p*s,2.)-1.; s*=3.; vec3 r=abs(1.-3.*abs(a)); float c=(min(max(r.x,r.y),min(max(r.y,r.z),max(r.z,r.x)))-1.)/s; d=max(d,c); trap=min(trap,dot(a,a)); }
  return d; }
float deBox(vec3 p){ vec3 z=p; float dr=1.; float sc=p_fold+sin(uTime*.3)*p_morph*.15; trap=1e9;
  for(int i=0;i<10;i++){ if(float(i)>=p_iter) break; z=clamp(z,-1.,1.)*2.-z; float r2=dot(z,z); if(r2<.25){ z*=4.; dr*=4.; } else if(r2<1.){ z/=r2; dr/=r2; } z=z*sc+p; dr=dr*abs(sc)+1.; trap=min(trap,r2); }
  return length(z)/abs(dr); }
mat3 OM; float K;
float map(vec3 p){ vec3 q=OM*p*K; float d= p_kind<.5?deBulb(q):(p_kind<1.5?deMenger(q):deBox(q)); return d/K; }
void main(){
  vec2 uv=(vUv-.5)*vec2(uAspect,1.); float tt=uTime;
  K=p_kind<.5?1.:(p_kind<1.5?.85:.32);
  OM=rotM(vec3(radians(p_tilt),tt*radians(p_sx),0.));
  float cd=p_cam*(1.+p_breathe*.25*sin(tt*.25));
  vec3 ro=vec3(0.,.4,cd); vec3 rd=normalize(vec3(uv,-p_zoom*1.6));
  rd.yz=rot(-.12)*rd.yz;
  vec3 bg=mix(p_bg2,p_bg1,smoothstep(0.,1.,vUv.y));
  float t=0.,md=1e3; bool hit=false; int si=0; vec3 p=ro; int mx=int(p_steps);
  for(int i=0;i<140;i++){ if(i>=mx) break; p=ro+rd*t; float d=map(p); md=min(md,d); si=i; if(d<.0008*t){hit=true;break;} t+=d*.85; if(t>cd+4.) break; }
  vec3 col=bg;
  if(hit){
    float tr=trap; vec2 e=vec2(.0012*t,-.0012*t); vec3 n=normalize(e.xyy*map(p+e.xyy)+e.yyx*map(p+e.yyx)+e.yxy*map(p+e.yxy)+e.xxx*map(p+e.xxx));
    float tp=clamp(sqrt(tr)*p_ctrap*(p_kind<.5?.9:(p_kind<1.5?1.4:.6)),0.,1.);
    vec3 base=ramp3(tp,p_c1,p_c2,p_c3);
    vec3 l=normalize(vec3(.6,.8,.5)); float dif=max(dot(n,l),0.); float back=max(dot(n,normalize(vec3(-.6,-.2,-.5))),0.)*.25;
    float ao=1.-float(si)/float(mx); ao=clamp(ao*1.5,0.,1.);
    vec3 r=reflect(rd,n); vec3 env=uHas.x>.5?envPic(r):mix(p_bg2,p_bg1,r.y*.5+.5)*1.6+p_c3*.15;
    float fre=pow(1.-max(dot(n,-rd),0.),3.);
    col=base*(.18+dif+back)*ao+env*(fre*.9+.1)*p_refl+pow(max(dot(reflect(-l,n),-rd),0.),30.)*.5;
    col=mix(col,bg,1.-exp(-t*.08));
  }
  col+=p_glowc*p_glow*exp(-md*28.)*(hit?.25:1.)+p_glowc*p_glow*.2*float(si)/float(max(mx,1))*(hit?0.:1.);
  fragColor=vec4(clamp(col,0.,1.),1.);
}`,
});

// ---------------------------------------------------------------- 2.5D depth parallax
add({
  type: 'parallax',
  label: 'Depth parallax',
  cat: 'd3',
  inputs: 2,
  optionalInput: true,
  inputNames: ['picture', 'depth map (optional)'],
  desc: 'Turns a flat picture into 2.5D: bright areas pop forward and the camera drifts around them. Add depth of field and bump lighting. Plug a noise map or gradient in the second port to use as depth.',
  params: [
    G('Depth'),
    R('depth', 'Depth amount', 0, 2, 1.4),
    R('layers', 'Layer quality', 8, 64, 32, 1),
    B('inv', 'Flip near and far'),
    R('contrast', 'Depth contrast', 0.3, 3, 1.3),
    G('Camera'),
    R('ax', 'Look left / right', -1, 1, 0),
    R('ay', 'Look up / down', -1, 1, 0),
    R('sway', 'Auto drift', 0, 2, 1.4),
    G('Look'),
    R('dof', 'Depth of field', 0, 3, 0.7),
    R('focus', 'Focus depth', 0, 1, 0.6),
    R('light', 'Bump lighting', 0, 1, 0.5),
    R('bump', 'Bump strength', 0.2, 4, 1.4),
    R('fogd', 'Darken far parts', 0, 1, 0.25),
  ],
  frag: `
float Hf(vec2 uv){ vec2 m=mirr(uv); vec3 c=uHas.y>.5?textureLod(uIn1,m,0.).rgb:textureLod(uIn0,m,0.).rgb; float h=luma(c); h=p_inv>.5?1.-h:h; return clamp((h-.5)*p_contrast+.5,0.,1.); }
void main(){
  vec2 ang=vec2(sin(uTime*.8),cos(uTime*.6))*p_sway*.6+vec2(p_ax,p_ay);
  vec2 dir=-ang*p_depth*.12*vec2(1./uAspect,1.);
  int N=int(p_layers); float stp=1./float(N); vec2 uv=vUv; float layer=1.; float h=Hf(uv);
  for(int i=0;i<64;i++){ if(i>=N||layer<=h) break; uv+=dir*stp; h=Hf(uv); layer-=stp; }
  vec3 col=textureLod(uIn0,mirr(uv),0.).rgb;
  if(p_dof>0.){ float rad=abs(h-p_focus)*p_dof*.012; vec3 acc=col; float w=1.; for(int i=0;i<10;i++){ float a=float(i)*2.39996; vec2 o=vec2(cos(a),sin(a))*sqrt((float(i)+1.)/10.)*rad*vec2(1./uAspect,1.); acc+=textureLod(uIn0,mirr(uv+o),0.).rgb; w+=1.; } col=acc/w; }
  if(p_light>0.){ vec2 e=1./uRes; vec3 n=normalize(vec3((Hf(uv-vec2(e.x,0.))-Hf(uv+vec2(e.x,0.)))*p_bump*6.,(Hf(uv-vec2(0.,e.y))-Hf(uv+vec2(0.,e.y)))*p_bump*6.,1.));
    vec3 l=normalize(vec3(-ang*.9+vec2(.25,.35),1.)); float d=max(dot(n,l),0.); col*=mix(1.,.5+.75*d,p_light); col+=pow(max(dot(reflect(-l,n),vec3(0.,0.,1.)),0.),24.)*.25*p_light; }
  col*=mix(1.,.45+.55*h,p_fogd);
  fragColor=vec4(clamp(col,0.,1.),1.);
}`,
});

// ---------------------------------------------------------------- bump lighting
add({
  type: 'bumplight',
  label: 'Moving lights',
  cat: 'fx',
  inputs: 1,
  desc: 'Treats the picture like a bumpy surface and sweeps up to three colored lights over it, with specular shine. Like TouchDesigner’s Light and Phong.',
  params: [
    R('bump', 'Bump strength', 0.3, 10, 3),
    R('count', 'Lights', 1, 3, 2, 1),
    R('rad', 'Light path size', 0.1, 1.2, 0.5),
    R('speed', 'Light speed', 0, 3, 0.6),
    R('hgt', 'Light height', 0.1, 1.5, 0.35),
    R('inten', 'Intensity', 0.2, 3, 1.3),
    R('spec', 'Shine', 0, 2, 0.8),
    R('gloss', 'Shine tightness', 4, 120, 36, 1),
    R('amb', 'Ambient', 0, 1, 0.22),
    R('keep', 'Keep picture color', 0, 1, 0.7),
    C('l1', 'Light 1', '#ff9d5c'),
    C('l2', 'Light 2', '#56d8ff'),
    C('l3', 'Light 3', '#7dff9c'),
    S('show', 'Show', ['Lit picture', 'Normal map', 'Height'], 0),
  ],
  frag: `
float H(vec2 uv){ return luma(texture(uIn0,clamp(uv,0.,1.)).rgb); }
void main(){
  vec2 e=1.2/uRes; float hx=H(vUv+vec2(e.x,0.))-H(vUv-vec2(e.x,0.)), hy=H(vUv+vec2(0.,e.y))-H(vUv-vec2(0.,e.y));
  vec3 n=normalize(vec3(-hx*p_bump*8.,-hy*p_bump*8.,1.));
  if(p_show>.5&&p_show<1.5){ fragColor=vec4(n*.5+.5,1.); return; }
  if(p_show>1.5){ fragColor=vec4(vec3(H(vUv)),1.); return; }
  vec3 base=T0(vUv); vec3 lit=vec3(0.); vec3 sp=vec3(0.); vec2 P=(vUv-.5)*vec2(uAspect,1.);
  for(int i=0;i<3;i++){ if(float(i)>=p_count-.5) break; float fi=float(i); float a=uTime*p_speed*(1.+fi*.37)+fi*2.1;
    vec3 lp=vec3(cos(a)*p_rad*uAspect*.7,sin(a*1.3)*p_rad*.6,p_hgt); vec3 L=normalize(lp-vec3(P,0.)); float d=length(lp-vec3(P,0.));
    vec3 lc=i==0?p_l1:(i==1?p_l2:p_l3); float att=p_inten/(1.+d*d*1.8);
    lit+=lc*max(dot(n,L),0.)*att; sp+=lc*pow(max(dot(reflect(-L,n),vec3(0.,0.,1.)),0.),p_gloss)*p_spec*att; }
  vec3 mat=mix(vec3(luma(base)),base,p_keep);
  fragColor=vec4(clamp(mat*(p_amb+lit)+sp,0.,1.),1.);
}`,
});

// ---------------------------------------------------------------- light shafts
add({
  type: 'godrays',
  label: 'Light shafts',
  cat: 'fx',
  inputs: 1,
  desc: 'Bright areas throw volumetric rays from a point, like sun through smoke.',
  params: [
    R('x', 'Light X', -0.8, 0.8, 0),
    R('y', 'Light Y', -0.8, 0.8, 0.25),
    R('len', 'Ray length', 0.1, 1.6, 0.9),
    R('thr', 'Brightness cut-off', 0, 1, 0.55),
    R('decay', 'Fade along ray', 0.85, 1, 0.96, 0.001),
    R('inten', 'Intensity', 0, 4, 1.4),
    R('jit', 'Grain', 0, 1, 0.6),
    R('base', 'Original picture', 0, 1.2, 1),
    C('tint', 'Ray color', '#ffe2b0'),
    R('orbit', 'Light drift', 0, 1, 0),
  ],
  frag: `
void main(){
  vec2 c=vec2(p_x,p_y)+vec2(sin(uTime*.5),cos(uTime*.4))*p_orbit*.25+.5; vec2 stp=(c-vUv)*p_len/48.; vec2 uv=vUv+stp*hash21(vUv*uRes+uTime)*p_jit;
  vec3 acc=vec3(0.); float w=1.;
  for(int i=0;i<48;i++){ uv+=stp; vec3 s=texture(uIn0,clamp(uv,0.,1.)).rgb; s*=smoothstep(p_thr,p_thr+.25,luma(s)); acc+=s*w; w*=p_decay; }
  acc*=p_inten/20.;
  fragColor=vec4(T0(vUv)*p_base+acc*p_tint,1.);
}`,
});

// ---------------------------------------------------------------- 3D particle swarm
// With a picture plugged in, the picture itself becomes the particles: one per spot, in that spot's color, set in
// depth by brightness, and a flow field pulls them apart and lets them settle back. With nothing plugged in (or
// in Flythrough mode) it is the old endless flight through layered dust.
const PART_VERT = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D uH; uniform vec2 uGrid; uniform float uAspect; uniform float uTime; uniform vec3 uRot; uniform float uCam;
uniform float uDepth; uniform float uScatter; uniform float uMove; uniform float uSpeed; uniform float uTurb; uniform float uSize;
uniform float uPaint; uniform vec3 uCol; uniform float uGate; uniform float uThr; uniform float uTrail; uniform vec2 uRes; uniform float uZoom;
out vec3 vCol; out float vA;
float h21(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
float vn(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); float n=i.x+i.y*57.+i.z*113.;
  vec4 a=fract(sin(vec4(n,n+1.,n+57.,n+58.))*43758.5453), b=fract(sin(vec4(n+113.,n+114.,n+170.,n+171.))*43758.5453);
  vec4 m=mix(a,b,f.z); vec2 m2=mix(m.xy,m.zw,f.y); return mix(m2.x,m2.y,f.x); }
vec3 flow(vec3 p,float t){ return vec3(vn(p+vec3(0.,t,0.)),vn(p+vec3(17.,t*.9,3.)),vn(p+vec3(5.,-t,31.)))-.5; }
vec3 rotv(vec3 p){ float cx=cos(uRot.x),sx=sin(uRot.x),cy=cos(uRot.y),sy=sin(uRot.y),cz=cos(uRot.z),sz=sin(uRot.z);
  p=vec3(p.x,p.y*cx-p.z*sx,p.y*sx+p.z*cx); p=vec3(p.x*cy+p.z*sy,p.y,-p.x*sy+p.z*cy); return vec3(p.x*cz-p.y*sz,p.x*sz+p.y*cz,p.z); }
vec3 hsv(vec3 c){ vec3 p=abs(fract(c.xxx+vec3(1.,2./3.,1./3.))*6.-3.); return c.z*mix(vec3(1.),clamp(p-1.,0.,1.),c.y); }
// where a particle is at time t
vec3 placeAt(vec3 home, vec2 uv, float h, float t, out float k){
  float sp=uSpeed;
  vec3 f=flow(home*vec3(2.2,2.2,2.)+h*.3,t*sp*.35)*(.4+uTurb);
  vec3 p=home;
  if(uMove<.5){            // breathes apart and back together, in slow waves across the picture
    k=pow(.5-.5*cos(t*sp*.55+uv.x*1.8+uv.y*1.1+h*.6),2.);
    p+=f*k*uScatter*1.6+vec3(0.,0.,k*uScatter*.35*(h-.3));
  } else if(uMove<1.5){    // blown away by the wind, a little at a time, and built back
    float age=fract(t*sp*.11+h*.45+uv.x*.6+uv.y*.15); k=smoothstep(.6,1.,age);
    p+=(vec3(1.,.35,.25)*k*k*2.4+f*k*1.2)*uScatter;
  } else if(uMove<2.5){    // bursts out from the middle and falls back in
    k=pow(max(0.,sin(t*sp*.45)),3.); vec3 d=normalize(home+vec3(0.,0.,.4)+(vec3(h,h21(uv+3.),h21(uv+7.))-.5)*.6);
    p+=(d*(.6+h)*1.4+f*.6)*k*uScatter;
  } else {                 // a slow whirlpool round the middle
    float r=length(home.xy); k=.5-.5*cos(t*sp*.4+h*.3);
    float a=k*uScatter*2.2/(.4+r); float c=cos(a),s=sin(a); p.xy=mat2(c,-s,s,c)*p.xy; p+=f*k*uScatter*.5;
  }
  return p;
}
void main(){
  int id=gl_VertexID, tr=id%3, pid=id/3; int nx=int(uGrid.x);
  vec2 ij=vec2(float(pid%nx),float(pid/nx)); vec2 uv=(ij+.5)/uGrid; float h=h21(ij);
  vec2 jit=(vec2(h,h21(ij+9.))-.5)/uGrid;
  vec3 c=texture(uH,uv+jit).rgb; float l=dot(c,vec3(.299,.587,.114));
  float g=uGate<.5?1.:(uGate<1.5?smoothstep(uThr-.08,uThr+.08,l):1.-smoothstep(uThr-.08,uThr+.08,l));
  gl_PointSize=1.;
  if(g<.02||(tr>0&&uTrail<.5)){ gl_Position=vec4(2.,2.,2.,1.); vCol=vec3(0.); vA=0.; return; }
  vec3 home=vec3(((uv+jit).x-.5)*2.*uAspect,((uv+jit).y-.5)*2.,(l-.4)*uDepth);
  float k; vec3 p=placeAt(home,uv,h,uTime-float(tr)*.06,k);
  vec3 col=uPaint<.5?c:(uPaint<1.5?hsv(vec3(fract(h+uv.x*.3+uTime*.05),.7,1.)):uCol);
  vCol=col; vA=g*(1.-float(tr)*.3)*(1.-k*.35);
  vec3 q=rotv(p)*uZoom; float d=uCam-q.z; float kk=uCam/max(d,.1);
  gl_Position=vec4(q.x/uAspect*kk,q.y*kk,0.,1.);
  gl_PointSize=max(1.,uSize*uRes.x/uGrid.x*kk*(1.-k*.4)*(tr>0?.7:1.));  // about one grid step, so the picture reads whole
}`;
const PART_FRAG = `#version 300 es
precision highp float; in vec3 vCol; in float vA; out vec4 o; uniform float uStyle; uniform float uBright;
void main(){ vec2 q=gl_PointCoord-.5; float d=length(q), m;
  if(uStyle<.5) m=exp(-d*d*14.)*3.;                          // soft glow
  else if(uStyle<1.5) m=1.-smoothstep(.38,.5,d);             // hard dot
  else if(uStyle<2.5) m=(1.-smoothstep(.4,.5,max(abs(q.x),abs(q.y))))*.75;  // square
  else m=exp(-d*d*10.)*1.2;                                  // streak (trails do the stretching)
  if(m<.004) discard;
  o=vec4(vCol*m*vA*uBright,m*vA); }`;
add({
  type: 'particles3d',
  label: '3D particles',
  cat: 'd3',
  inputs: 1,
  optionalInput: true,
  inputNames: ['picture to turn into particles'],
  desc: 'Turns your picture into tens of thousands of glowing particles in 3D, each in its own spot’s color and set forward by brightness, then pulls them apart and lets them settle back: breathing, blown away, bursting out or swirling, while the camera drifts. With nothing plugged in it flies through layered dust.',
  frags: {
    fly: `
void main(){
  vec2 p=(vUv-.5)*vec2(uAspect,1.); p=rot(p_roll*uTime*.3)*p; p-=vec2(sin(uTime*.3),cos(uTime*.23))*p_drift*.15;
  vec3 acc=vec3(0.); int L=int(p_layers); vec2 rdir=normalize(p+1e-4);
  for(int i=0;i<48;i++){ if(i>=L) break; float fi=float(i); float z=fract(fi/float(L)-uTime*p_speed*.1); z=z<0.?z+1.:z;
    float s=mix(p_density*2.4,p_density*.28,z*z); vec2 off=hash22(vec2(fi,3.7))*50.; vec2 q=p*s+off; vec2 cell=floor(q); vec2 f=fract(q)-.5;
    vec2 h=hash22(cell+fi*17.31); vec2 pos=(h-.5)*.7+vec2(sin(uTime*p_turb*.9+h.x*TAU),cos(uTime*p_turb*.8+h.y*TAU))*.14*min(p_turb,1.5);
    vec2 dv=f-pos; if(p_style>2.5){ float al=dot(dv,rdir),pe=dot(dv,vec2(-rdir.y,rdir.x)); dv=vec2(al*.22,pe*2.2); }
    float r=p_size*(.4+.6*(1.-z)); float d=p_style<1.5?length(dv):(p_style<2.5?max(abs(dv.x),abs(dv.y)):length(dv));
    float m=p_style<.5?smoothstep(r,0.,d):(p_style<2.5?1.-smoothstep(r*.8,r,d):smoothstep(r,0.,d));
    vec2 pc=(cell+.5+pos-off)/s; vec2 uvc=clamp(pc/vec2(uAspect,1.)+.5,0.,1.);
    vec3 col; if(p_paint<.5&&uHas.x>.5) col=textureLod(uIn0,uvc,0.).rgb*1.2; else if(p_paint<1.5) col=hsv2rgb(vec3(fract(h.x+uTime*.05),.7,1.)); else col=p_col;
    float g=1.; if(uHas.x>.5){ float l=luma(textureLod(uIn0,uvc,0.).rgb); g=p_gate<.5?1.:(p_gate<1.5?smoothstep(p_thr-.1,p_thr+.1,l):1.-smoothstep(p_thr-.1,p_thr+.1,l)); }
    float fade=smoothstep(0.,.12,z)*smoothstep(1.,.8,z);
    acc+=col*m*fade*g*mix(.5,1.,1.-z);
  }
  vec3 base=p_bg+(uHas.x>.5?T0(vUv)*p_ghost:vec3(0.));
  fragColor=vec4(clamp(base+acc*p_bright*.35,0.,1.),1.);
}`,
    comp: `uniform sampler2D uP;
void main(){ vec4 q=texture(uP,vUv); vec3 b=p_bg+T0(vUv)*p_ghost*uHas.x; fragColor=vec4(clamp(b*(1.-clamp(q.a,0.,1.)*.6)+q.rgb,0.,1.),1.); }`,
  },
  params: [
    G('Particles'),
    S('mode', 'What it does', ['Your picture turns into particles', 'Flythrough (old dust)'], 0),
    W(R('detail', 'Particles across', 60, 420, 220, 1), { mode: [0] }),
    W(S('move', 'How they move', ['Breathe apart and back', 'Blown away by the wind', 'Burst out and fall back', 'Swirl'], 0), {
      mode: [0],
    }),
    W(R('scatter', 'How far they go', 0, 2, 0.7), { mode: [0] }),
    W(R('depth', 'Depth', 0, 2.5, 0.9), { mode: [0] }),
    R('speed', 'Speed', -3, 3, 0.7),
    R('size', 'Particle size', 0.05, 0.6, 0.22),
    S('style', 'Particle look', ['Soft glow', 'Hard dot', 'Square', 'Streak'], 0),
    R('turb', 'Turbulence', 0, 3, 0.6),
    R('drift', 'Camera drift', 0, 3, 0.8),
    R('roll', 'Camera roll', -2, 2, 0.15),
    R('bright', 'Brightness', 0.3, 4, 1.6),
    W(R('layers', 'Depth layers', 8, 48, 32, 1), { mode: [1] }),
    W(R('density', 'Density', 1.5, 16, 6), { mode: [1] }),
    G('Picture'),
    S('paint', 'Particles use', ['Picture colors', 'Rainbow', 'One color'], 0),
    C('col', 'Color', '#8fe8ff'),
    S('gate', 'Show particles', ['Everywhere', 'Only where picture is bright', 'Only where picture is dark'], 0),
    R('thr', 'Gate level', 0, 1, 0.4),
    R('ghost', 'Flat picture behind', 0, 1, 0),
    C('bg', 'Background', '#03050a'),
  ],
  render(c) {
    const P = c.P;
    if (!c.ins[0] || (P.mode | 0) === 1) return void c.run('fly');
    const e = c.eng,
      gl = e.gl,
      tmp = c.tmp('parts');
    const pm = e.program('3d:particles3d', { vert: PART_VERT, frag: PART_FRAG });
    gl.bindFramebuffer(gl.FRAMEBUFFER, tmp.fbo);
    gl.viewport(0, 0, tmp.w, tmp.h);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (pm) {
      const nx = Math.round(P.detail),
        ny = Math.max(2, Math.round(nx / c.aspect)),
        t = c.t,
        dr = P.drift;
      gl.useProgram(pm.prog);
      e.setUniforms(
        pm,
        {
          uGrid: [nx, ny],
          uAspect: c.aspect,
          uTime: t,
          uRot: [Math.sin(t * 0.3) * dr * 0.12, Math.sin(t * 0.23 + 1) * dr * 0.2, P.roll * t * 0.3],
          uCam: 3.2,
          uZoom: 0.92,
          uDepth: P.depth,
          uScatter: P.scatter,
          uMove: P.move,
          uSpeed: P.speed,
          uTurb: P.turb,
          uSize: (P.size / 0.22) * 1.3,
          uPaint: P.paint,
          uCol: hx(P.col),
          uGate: P.gate,
          uThr: P.thr,
          uTrail: (P.style | 0) === 3 ? 1 : 0,
          uRes: [tmp.w, tmp.h],
          uStyle: P.style,
          uBright: P.bright * 0.62,
        },
        { uH: c.ins[0].tex },
      );
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.drawArrays(gl.POINTS, 0, nx * ny * 3);
      gl.disable(gl.BLEND);
    }
    c.run('comp', c.out, {}, { uP: tmp.tex });
  },
});

// ---------------------------------------------------------------- 3D scene (many objects, carving, folds, floor, materials)
add({
  type: 'scene3d',
  smooth: true,
  label: '3D scene',
  cat: 'd3',
  inputs: 1,
  optionalInput: true,
  inputNames: ['picture (reflections / texture)'],
  desc: 'A whole animated 3D scene: a hero object orbited by a ring of others, blended, carved or hollowed, folded into kaleidoscope slices, over a mirror floor with colored lights. Chrome, glass, neon, clay or iridescent. Plug in a picture and set Background to put it behind the shapes.',
  params: [
    G('Hero & ring'),
    S('ka', 'Hero shape', ['Sphere', 'Box', 'Torus', 'Octahedron', 'Capsule'], 2),
    S('kb', 'Ring shape', ['Sphere', 'Box', 'Torus', 'Octahedron', 'Capsule'], 1),
    R('size', 'Hero size', 0.3, 1.6, 0.8),
    R('count', 'Ring objects', 0, 12, 6, 1),
    R('ring', 'Ring radius', 0.6, 3, 1.6),
    R('bsize', 'Ring object size', 0.1, 1, 0.38),
    R('orbit', 'Ring speed', -3, 3, 0.5),
    R('bob', 'Bob', 0, 4, 1.4),
    S('op', 'How they combine', ['Side by side', 'Melt together', 'Carve the hero', 'Hollow shell'], 1),
    W(R('melt', 'Melt amount', 0.05, 1, 0.4), { op: [1, 3] }),
    G('Space warp'),
    R('slices', 'Kaleidoscope slices', 0, 12, 0, 1),
    R('twist', 'Twist', -2, 2, 0),
    R('bend', 'Ripple', 0, 2, 0),
    B('endless', 'Endless copies'),
    W(R('spacing', 'Copy spacing', 2, 8, 4.5), { endless: [true] }),
    G('Material'),
    S('mat', 'Material', ['Chrome', 'Glass', 'Neon', 'Clay', 'Picture wrap', 'Iridescent'], 0),
    C('c1', 'Hero color', '#d8e4ff'),
    C('c2', 'Ring color', '#ff6fd0'),
    R('shine', 'Shine', 0, 2, 1),
    R('refl', 'Reflection', 0, 1.5, 0.8),
    G('Floor'),
    B('floor', 'Mirror floor', true),
    W(R('fy', 'Floor height', 1, 3, 1.6), { floor: [true] }),
    W(R('grid', 'Floor grid', 0, 1, 0.4), { floor: [true] }),
    W(C('gc', 'Grid color', '#36e0ff'), { floor: [true] }),
    G('Lights & glow'),
    C('l1', 'Light 1', '#ff8a4a'),
    C('l2', 'Light 2', '#3ab8ff'),
    R('lspin', 'Lights swirl', 0, 3, 0.5),
    R('glow', 'Glow', 0, 2, 0.5),
    R('fog', 'Fog', 0, 2, 0.5),
    G('Background'),
    S(
      'bgmode',
      'Background',
      [
        'Sky',
        'My picture, flat behind the shapes',
        'My picture, wrapped all around (turns with the camera)',
        'Plain colour',
        'Black (for layering with Blend two pictures)',
      ],
      0,
    ),
    W(R('bgamt', 'Picture brightness', 0, 1.5, 1), { bgmode: [1, 2] }),
    W(C('bgcol', 'Plain colour', '#000000'), { bgmode: [3] }),
    W(C('bg1', 'Sky top', '#101a33'), { bgmode: [0] }),
    W(C('bg2', 'Sky bottom', '#030409'), { bgmode: [0] }),
    G('Camera & motion'),
    R('cam', 'Camera distance', 3, 12, 6.5),
    R('elev', 'Height angle', -10, 60, 18, 1, '°'),
    R('camspin', 'Orbit speed', -30, 30, 8, 1, '°/s'),
    R('zoom', 'Zoom', 0.8, 3, 1.6),
    R('shake', 'Camera shake', 0, 1, 0),
    R('spin', 'Hero spin', -120, 120, 25, 1, '°/s'),
    R('steps', 'Quality', 40, 120, 80, 1),
  ],
  frag:
    ROT3 +
    `
mat3 OM; float ID;
float prim(vec3 p,float k,float s){
  if(k<.5) return length(p)-s;
  if(k<1.5) return sdBox3(p,vec3(s*.72))-s*.06;
  if(k<2.5){ vec2 q=vec2(length(p.xz)-s*.8,p.y); return length(q)-s*.28; }
  if(k<3.5){ vec3 a=abs(p); return (a.x+a.y+a.z-s)*.577; }
  vec3 q=p; q.y-=clamp(q.y,-s*.65,s*.65); return length(q)-s*.32;
}
float scene(vec3 p){
  vec3 q=p;
  if(p_endless>.5){ float sp=p_spacing; q.xz=mod(q.xz+sp*.5,sp)-sp*.5; }
  if(p_twist!=0.) q.xz=rot(q.y*p_twist)*q.xz;
  if(p_bend>0.) q.y+=sin(q.x*2.2+uTime*1.3)*cos(q.z*2.+uTime)*p_bend*.12;
  if(p_slices>.5){ float n=floor(p_slices+.5); float w=TAU/n; float a=atan(q.z,q.x); a=abs(mod(a+w*.5,w)-w*.5); float r=length(q.xz); q.xz=vec2(cos(a),sin(a))*r; }
  vec3 h=OM*q; float d=prim(h,p_ka,p_size);
  float rg=1e3; int n=int(p_count);
  for(int i=0;i<12;i++){ if(i>=n) break; float fi=float(i); float a=fi/float(n)*TAU+uTime*p_orbit; vec3 c=vec3(cos(a),sin(uTime*.7*p_bob*.5+fi*1.7)*.4*min(p_bob,1.),sin(a))*p_ring;
    vec3 lq=rotM(vec3(uTime*.6+fi,uTime*.4+fi*.3,0.))*(q-c); rg=min(rg,prim(lq,p_kb,p_size*p_bsize*2.)); }
  if(p_count<.5) rg=1e3;
  ID=rg<d?1.:0.;
  if(p_op<.5) return min(d,rg);
  if(p_op<1.5){ float k=p_melt; float hh=clamp(.5+.5*(rg-d)/k,0.,1.); ID=1.-hh; return mix(rg,d,hh)-k*hh*(1.-hh); }
  if(p_op<2.5) return max(d,-rg*1.0+.0);
  return abs(min(d,rg))-p_melt*.12;
}
float mapD(vec3 p){ return scene(p); }
vec3 nrm(vec3 p){ vec2 e=vec2(.0015,-.0015); return normalize(e.xyy*mapD(p+e.xyy)+e.yyx*mapD(p+e.yyx)+e.yxy*mapD(p+e.yxy)+e.xxx*mapD(p+e.xxx)); }
vec3 skyc(vec3 r){ vec3 s=mix(p_bg2,p_bg1,clamp(r.y*.6+.5,0.,1.))*1.4+vec3(.5,.55,.7)*exp(-abs(r.y-.1)*7.)*.55+vec3(.9,.95,1.)*smoothstep(.55,.9,r.y)*.35; s+=p_l1*pow(max(dot(r,normalize(vec3(cos(uTime*p_lspin),.6,sin(uTime*p_lspin)))),0.),24.)*.8+p_l2*pow(max(dot(r,normalize(vec3(-cos(uTime*p_lspin*.8),.5,-sin(uTime*p_lspin*.8)))),0.),24.)*.8; return s; }
vec3 envc(vec3 r){ return uHas.x>.5? mix(skyc(r),envPic(r),.8) : skyc(r)*1.3; }
vec3 shade(vec3 p,vec3 n,vec3 rd,float id,float ao){
  vec3 base=id>.5?p_c2:p_c1; float ndv=max(dot(n,-rd),0.); float fre=pow(1.-ndv,3.);
  vec3 la=normalize(vec3(cos(uTime*p_lspin),.6,sin(uTime*p_lspin))), lb=normalize(vec3(-cos(uTime*p_lspin*.8),.5,-sin(uTime*p_lspin*.8)));
  vec3 dif=p_l1*max(dot(n,la),0.)+p_l2*max(dot(n,lb),0.);
  vec3 spc=(p_l1*pow(max(dot(reflect(-la,n),-rd),0.),50.)+p_l2*pow(max(dot(reflect(-lb,n),-rd),0.),50.))*p_shine;
  vec3 r=reflect(rd,n); vec3 env=envc(r); vec3 col;
  if(p_mat<.5) col=base*.1*(.3+dif)+env*mix(base,vec3(1.),.55)*(.75+.7*fre)*p_refl+spc;
  else if(p_mat<1.5){ vec3 tr=uHas.x>.5?textureLod(uIn0,mirr(vUv+n.xy*.1),0.).rgb:skyc(rd); col=mix(tr*base*.9,env,.12+.75*fre*p_refl)+spc+base*.06*dif; }
  else if(p_mat<2.5){ col=base*(.08+1.8*pow(1.-ndv,1.8))+env*.08*p_refl+spc*.4+base*dif*.15; }
  else if(p_mat<3.5) col=base*(.1+dif*.85)+spc*.3+env*fre*.15*p_refl;
  else if(p_mat<4.5){ vec3 q=OM*p; vec3 w=pow(abs(OM*n),vec3(6.)); w/=dot(w,vec3(1.)); vec3 t=uHas.x>.5?textureLod(uIn0,mirr(q.zy*.5+.5),0.).rgb*w.x+textureLod(uIn0,mirr(q.xz*.5+.5),0.).rgb*w.y+textureLod(uIn0,mirr(q.xy*.5+.5),0.).rgb*w.z:base; col=t*(.18+dif*.9)+spc*.4+env*fre*.25*p_refl; }
  else { vec3 ir=hsv2rgb(vec3(fract(ndv*1.4+id*.35+uTime*.05+dot(n,vec3(.3,.5,.2))),.65,1.)); col=ir*(.3+.7*(dif.r+dif.b)*.7)+spc+env*fre*.5*p_refl; }
  return col*ao;
}
vec3 backdrop(vec3 rd){
  bool pic=uHas.x>.5; float m=p_bgmode;
  if(m<.5){ vec3 b=skyc(rd)*.85; if(pic) b=mix(b,T0(vUv)*.7,.18); return b; }
  if(m<1.5) return pic?T0(vUv)*p_bgamt:skyc(rd)*.85;
  if(m<2.5) return pic?envPic(rd)*p_bgamt:skyc(rd)*.85;
  if(m<3.5) return p_bgcol;
  return vec3(0.);
}
void march(vec3 ro,vec3 rd,float tmax,int mx,out float t,out float md,out bool hit,out int si){
  t=0.; md=1e3; hit=false; si=0;
  for(int i=0;i<120;i++){ if(i>=mx) break; vec3 p=ro+rd*t; float d=scene(p); md=min(md,d); si=i; if(d<.0012){hit=true;break;} t+=d*.88; if(t>tmax) break; }
}
void main(){
  vec2 uv=(vUv-.5)*vec2(uAspect,1.); float tt=uTime;
  OM=rotM(vec3(tt*radians(p_spin)*.6,tt*radians(p_spin),0.));
  float oa=tt*radians(p_camspin), el=radians(p_elev);
  vec3 ro=vec3(sin(oa)*cos(el),sin(el),cos(oa)*cos(el))*p_cam;
  ro+=(vec3(hash11(floor(tt*30.)),hash11(floor(tt*30.)+3.),0.)-.5)*p_shake*.25;
  vec3 fw=normalize(-ro),rt=normalize(cross(fw,vec3(0.,1.,0.))),up=cross(rt,fw);
  vec3 rd=normalize(fw*p_zoom+rt*uv.x+up*uv.y);
  int mx=int(p_steps); float fy=-p_fy;
  float tf=1e3; if(p_floor>.5&&rd.y<-1e-3) tf=(fy-ro.y)/rd.y;
  float t,md; bool hit; int si; march(ro,rd,min(tf,40.),mx,t,md,hit,si);
  vec3 bg=backdrop(rd); bool glassFloor=p_bgmode>.5&&p_bgmode<3.5&&(uHas.x>.5||p_bgmode>2.5);
  vec3 col=bg;
  if(hit){ vec3 p=ro+rd*t; float id=ID; vec3 n=nrm(p); float ao=clamp(1.-float(si)/float(mx)*1.4,0.,1.); col=shade(p,n,rd,id,ao); col=mix(col,bg,1.-exp(-t*p_fog*.05)); }
  else if(tf<1e2){
    vec3 p=ro+rd*tf; vec3 n=vec3(0.,1.,0);
    vec2 g=abs(fract(p.xz*.7)-.5); float ln=smoothstep(.46,.5,max(g.x,g.y))*p_grid; float rad=exp(-length(p.xz)*.18);
    vec3 fc=(glassFloor?bg*.8:vec3(.012,.014,.025))+p_gc*ln*(.35+rad)*1.2;
    vec3 rr=reflect(rd,n); float t2,md2; bool h2; int s2; march(p+n*.01,rr,14.,int(float(mx)*.7),t2,md2,h2,s2);
    vec3 rc=skyc(rr)*.6;
    if(h2){ vec3 p2=p+rr*t2+n*.01; vec3 n2=nrm(p2); rc=shade(p2,n2,rr,ID,clamp(1.-float(s2)/float(mx)*1.6,0.,1.)); } else rc+=p_l1*.0;
    float fr=pow(1.-max(dot(n,-rd),0.),2.);
    col=fc+rc*(.28+.5*fr)*p_refl; col=mix(col,bg,1.-exp(-tf*p_fog*.045));
  }
  col+=mix(p_l1,p_l2,.5)*p_glow*exp(-md*10.)*(hit?0.:.9)*(p_bgmode>2.5?0.:1.);
  col*=1.-.35*dot(uv,uv)*(p_bgmode<.5?1.:.3);
  fragColor=vec4(clamp(col,0.,1.),1.);
}`,
});

// ---------------------------------------------------------------- instanced cube city (real geometry)
const CITY_VERT = `#version 300 es
precision highp float;
uniform sampler2D uH; uniform vec2 uGrid; uniform float uAspect,uTime,uHeight,uQuant,uFill,uCam,uZoom,uYaw,uPitch,uWave,uPulse,uSpread,uFly;
uniform float uGain;
out vec3 vCol; out vec3 vN; out float vD; out vec2 vQ; out float vL; out float vTop;
void main(){
  int f=gl_VertexID/6, k=gl_VertexID%6; int idx[6]=int[6](0,1,2,2,1,3); int c=idx[k];
  vec2 uu=vec2(float(c&1),float(c>>1));
  int a=f/2; float sg=(f%2==0)?1.:-1.; vec3 n=vec3(0.),u=vec3(0.),v=vec3(0.); n[a]=sg; u[(a+1)%3]=1.; v[(a+2)%3]=1.;
  vec3 lp=n*.5+(uu.x-.5)*u+(uu.y-.5)*v; vQ=uu;
  int nx=int(uGrid.x); int id=gl_InstanceID; vec2 cell=vec2(float(id%nx),float(id/nx));
  vec2 uv=(cell+.5)/uGrid; vec3 tc=textureLod(uH,vec2(uv.x,uv.y),0.).rgb; float l=dot(tc,vec3(.299,.587,.114));
  if(uQuant>1.5) l=floor(l*uQuant+.5)/uQuant;
  float d=length(uv-.5); l=max(l+sin(d*18.-uTime*3.)*uWave*.18*exp(-d*2.),0.)+uPulse*.25*exp(-d*3.)*sin(uTime*6.);
  float hgt=max(l*uHeight,.015);
  float cs=2.*uAspect/uGrid.x*uFill*uSpread; vec3 ctr=vec3((uv.x-.5)*2.*uAspect*uSpread,0.,(uv.y-.5)*2.*uSpread);
  vec3 wp=ctr+vec3(lp.x*cs,(lp.y+.5)*hgt,lp.z*cs);
  float ca=cos(uYaw),sa=sin(uYaw),cp=cos(uPitch),sp=sin(uPitch);
  vec3 p=wp; p=vec3(p.x*ca+p.z*sa,p.y,-p.x*sa+p.z*ca); p.y-=.25; p=vec3(p.x,p.y*cp-p.z*sp,p.y*sp+p.z*cp); p.z-=uCam;
  vec3 nn=n; nn=vec3(nn.x*ca+nn.z*sa,nn.y,-nn.x*sa+nn.z*ca); nn=vec3(nn.x,nn.y*cp-nn.z*sp,nn.y*sp+nn.z*cp);
  float nr=.1,fr=60.; gl_Position=vec4(p.x*uZoom/uAspect,p.y*uZoom,(fr+nr)/(nr-fr)*p.z+2.*fr*nr/(nr-fr),-p.z);
  vCol=tc*uGain; vN=nn; vD=-p.z; vL=l; vTop=(a==1&&sg>0.)?1.:0.;
}`;
const CITY_FRAG = `#version 300 es
precision highp float; in vec3 vCol; in vec3 vN; in float vD; in vec2 vQ; in float vL; in float vTop; out vec4 o;
uniform vec3 uTint,uLightC,uTopC,uFogC; uniform float uTintMix,uGlow,uFog,uLA,uEdge;
void main(){
  vec3 n=normalize(vN); vec3 l=normalize(vec3(sin(uLA),.8,cos(uLA)*.5-.3)); float dif=max(dot(n,l),0.);
  vec3 base=mix(vCol,uTint*(.25+vL*1.1),uTintMix); base=base*.92+vec3(.035,.05,.08);
  vec3 c=base*(.22+dif*.85)+uLightC*pow(max(dot(reflect(-l,n),vec3(0.,0.,1.)),0.),20.)*.25;
  vec2 e=min(vQ,1.-vQ); float edge=smoothstep(0.,uEdge,min(e.x,e.y)); c*=mix(.55,1.,edge);
  c+=uTopC*uGlow*vTop*smoothstep(.15,1.,vL)*(.5+.5*edge);
  c=mix(c,uFogC,1.-exp(-vD*uFog*.08));
  o=vec4(c,1.);
}`;
add({
  type: 'cubecity',
  label: 'Cube city',
  cat: 'd3',
  inputs: 1,
  depth: true,
  desc: 'Real 3D geometry: your picture becomes a grid of lit, shaded towers, tall where it is bright. They ripple, pulse, glow on top and fade into fog while the camera orbits.',
  params: [
    G('Towers'),
    R('detail', 'Grid detail', 16, 120, 72, 1),
    R('height', 'Tower height', 0.1, 3, 0.8),
    R('quant', 'Height steps', 0, 24, 0, 1),
    R('fill', 'Tower width', 0.3, 1, 0.85),
    R('wave', 'Sonar ripple', 0, 2, 0.3),
    R('pulse', 'Beat pulse', 0, 2, 0),
    G('Look'),
    S('color', 'Color', ['From picture', 'Tint'], 0),
    C('tint', 'Tint', '#6fe8ff'),
    R('gain', 'Brightness', 0.4, 3, 1.4),
    R('glow', 'Rooftop glow', 0, 3, 0.8),
    C('topc', 'Glow color', '#ffffff'),
    R('edge', 'Edge bevel', 0.02, 0.3, 0.08),
    R('fog', 'Fog', 0, 3, 0.8),
    C('fogc', 'Fog color', '#070a14'),
    C('bg', 'Sky', '#05070f'),
    R('light', 'Light angle', -180, 180, 40, 1, '°'),
    G('Camera'),
    R('cam', 'Camera distance', 1.5, 12, 3.6),
    R('zoom', 'Zoom', 0.6, 7, 3.4),
    R('pitch', 'Tilt', 5, 85, 38, 1, '°'),
    R('yaw', 'Turn', -180, 180, 20, 1, '°'),
    R('spin', 'Auto orbit', -40, 40, 10, 1, '°/s'),
    R('spread', 'Spread', 0.5, 2, 1),
  ],
  render(c) {
    const e = c.eng,
      gl = e.gl,
      P = c.P,
      out = c.out;
    const nx = Math.round(P.detail),
      ny = Math.max(2, Math.round(nx / c.aspect));
    const bg = hx(P.bg);
    // the boxes are drawn through four samples a pixel, so their edges are smooth, not stepped
    const ms = e.aa(out, true);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(bg[0], bg[1], bg[2], 1);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const pm = e.program('3d:city', { vert: CITY_VERT, frag: CITY_FRAG });
    if (!pm || !c.ins[0]) {
      if (ms) e.aaDone(out);
      return;
    }
    gl.useProgram(pm.prog);
    e.setUniforms(
      pm,
      {
        uGrid: [nx, ny],
        uAspect: c.aspect,
        uTime: c.t,
        uHeight: P.height,
        uQuant: P.quant,
        uFill: P.fill,
        uCam: P.cam,
        uZoom: P.zoom,
        uYaw: ((P.yaw + P.spin * c.t) * Math.PI) / 180,
        uPitch: (P.pitch * Math.PI) / 180,
        uWave: P.wave,
        uPulse: P.pulse,
        uSpread: P.spread,
        uGain: P.gain,
        uTint: hx(P.tint),
        uLightC: [1, 1, 1],
        uTopC: hx(P.topc),
        uFogC: hx(P.fogc),
        uTintMix: P.color > 0.5 ? 1 : 0,
        uGlow: P.glow,
        uFog: P.fog,
        uLA: (P.light * Math.PI) / 180,
        uEdge: P.edge,
        uFly: 0,
      },
      { uH: c.ins[0].tex },
    );
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, nx * ny);
    gl.disable(gl.DEPTH_TEST);
    if (ms) e.aaDone(out);
  },
});

// ---------------------------------------------------------------- one-tap presets
const PRE = {
  obj3d: [
    { n: 'Glass cube', p: { shape: 2, tex: 1, refr: 1.4, refl: 0.5 } },
    { n: 'Chrome orb', p: { shape: 0, tex: 2, col: '#cfd6e6', refl: 1, spec: 1.4, gloss: 90 } },
    { n: 'Picture torus', p: { shape: 3, tex: 0, sx: 30, sy: 10 } },
    { n: 'Blob lamp', p: { shape: 6, tex: 0, wobble: 1, glow: 1 } },
    { n: 'Cube grid', p: { shape: 1, inst: 3, spread: 2, size: 0.45, cam: 9, orbitspin: 8 } },
    { n: 'Gyroid', p: { shape: 7, tex: 3, size: 1.1 } },
  ],
  terrain3d: [
    { n: 'Alpine', p: { look: 1, water: 0.12 } },
    {
      n: 'Neon grid',
      p: { wire: 1, look: 1, lo: '#050010', mid: '#12063a', hi: '#ff4fd8', sky1: '#10062a', sky2: '#ff8a3d', gc: '#35f0ff' },
    },
    { n: 'Your photo', p: { look: 0, height: 0.6 } },
    { n: 'Low flight', p: { alt: 0.3, speed: 1.6, pitch: 0 } },
  ],
  tunnel3d: [
    { n: 'Hex ride', p: { shape: 2, twist: 2 } },
    { n: 'Warp speed', p: { shape: 0, speed: 2.4, twist: 0, pulse: 1.6, chroma: 0.06 } },
    { n: 'Corridor', p: { shape: 1, tiles: 4, twist: 0, speed: 1 } },
  ],
  fractal3d: [
    { n: 'Bulb', p: { kind: 0 } },
    { n: 'Sponge', p: { kind: 1, iter: 4 } },
    { n: 'Box', p: { kind: 2, fold: 2 } },
    { n: 'Molten', p: { kind: 0, c1: '#2a0500', c2: '#ff5a1a', c3: '#ffe9a0', glowc: '#ff7a2a' } },
  ],
  parallax: [
    { n: 'Subtle', p: { depth: 0.45, sway: 0.6 } },
    { n: 'Dramatic', p: { depth: 1.6, dof: 1.5 } },
    { n: 'Lit relief', p: { light: 1, bump: 2.5 } },
  ],
  particles3d: [
    { n: 'Dust', p: { mode: 1, style: 0, density: 7 } },
    { n: 'Hyperspace', p: { mode: 1, style: 3, speed: 2.2, size: 0.3 } },
    { n: 'Form the picture', p: { mode: 0, gate: 1, paint: 0, ghost: 0, size: 0.3 } },
    { n: 'Confetti', p: { style: 2, paint: 1, turb: 1.6 } },
  ],
  bumplight: [
    { n: 'Neon', p: { count: 3, inten: 1.6 } },
    { n: 'Candle', p: { count: 1, l1: '#ffb056', amb: 0.12, rad: 0.3 } },
    { n: 'Relief', p: { bump: 6, keep: 1 } },
  ],
  scene3d: [
    { n: 'Chrome ring', p: { mat: 0 } },
    { n: 'Neon halo', p: { mat: 2, op: 0, count: 8, c1: '#ff2fa8', c2: '#2fe8ff', glow: 1.2, bg1: '#0a0220', bg2: '#020108' } },
    { n: 'Glass blobs', p: { mat: 1, op: 1, melt: 0.6, count: 5 } },
    { n: 'Kaleido crystal', p: { mat: 5, slices: 6, op: 1, count: 4, camspin: 14 } },
    { n: 'Carved moon', p: { op: 2, ka: 0, kb: 0, count: 7, bsize: 0.32, mat: 3, c1: '#e9dcc8' } },
    { n: 'Endless pillars', p: { endless: true, ka: 1, count: 0, twist: 0.15, mat: 2, c1: '#35f0c8', cam: 9, elev: 8 } },
  ],
  cubecity: [
    { n: 'Neon city', p: { color: 1, tint: '#35f0ff', glow: 1.6, topc: '#ff4fd8', fog: 1.2 } },
    { n: 'Pixel mountain', p: { detail: 100, fill: 1, edge: 0.02, height: 1.6 } },
    { n: 'Sonar', p: { wave: 1.6, quant: 6, height: 0.8 } },
    { n: 'Skyline', p: { pitch: 12, cam: 2.6, height: 2.2, detail: 70 } },
  ],
  godrays: [
    { n: 'Sun', p: { y: 0.35, thr: 0.5 } },
    { n: 'Spotlight', p: { y: 0.6, len: 1.3, decay: 0.975, tint: '#ffffff' } },
  ],
};
for (const d of FX4_NODES) if (PRE[d.type]) d.presets = PRE[d.type];
