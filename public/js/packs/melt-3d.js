// Melting shapes: procedural 3D, worked out from maths for every pixel, so shapes flow into each other like drops
// of water instead of poking through one another the way built (triangle) shapes do.
import { R, S, C, B, G, W } from '../kit.js';
import { LIT, MATERIALS } from '../lit.js';

export const MELT_NODES = [];
const add = d => MELT_NODES.push(d);
const SHAPES = ['None', 'Ball', 'Cube', 'Donut', 'Pill', 'Cylinder', 'Cone', 'Diamond', 'Star', 'Heart', 'Gyroid ball'];
const shape = (i, name, kind, size, col) => [
  S('s' + i, name, SHAPES, kind),
  W(R('z' + i, name + ': size', 0.1, 1.5, size), { ['s' + i]: SHAPES.map((_, k) => k).slice(1) }),
  W(C('c' + i, name + ': colour', col), { ['s' + i]: SHAPES.map((_, k) => k).slice(1) }),
];

add({
  type: 'meltshapes',
  smooth: true,
  label: 'Melting shapes',
  cat: 'd3',
  inputs: 2,
  optionalInput: true,
  inputNames: ['picture to wrap on or reflect', 'picture behind'],
  desc: 'Up to four 3D shapes, and little balls round them, that melt into each other as they meet and pull apart again. Even their colours run together. Choose what they are made of (metal, glass, jelly, clay…), or have one shape carve a hole in another. Put a signal on How far apart or How much they melt and they join and split with the music.',
  presets: [
    { n: 'Liquid metal', p: {} },
    {
      n: 'Lava lamp',
      p: {
        s1: 1,
        s2: 1,
        s3: 1,
        s4: 1,
        z1: 0.62,
        z2: 0.5,
        z3: 0.42,
        z4: 0.55,
        c1: '#ff4d1f',
        c2: '#ff7a1a',
        c3: '#ff2e55',
        c4: '#ff9a3d',
        balls: 5,
        bsize: 0.24,
        cam: 7.4,
        move: 2,
        speed: 0.55,
        apart: 1,
        melt: 0.62,
        mat: 3,
        bg1: '#4a1236',
        bg2: '#12030f',
        kc: '#ffd9b0',
        fc: '#ff4a7a',
        flr: 0,
      },
    },
    {
      n: 'Glass pebbles',
      p: {
        s1: 1,
        s2: 2,
        s3: 1,
        s4: 4,
        z1: 0.6,
        z2: 0.45,
        z3: 0.42,
        z4: 0.36,
        c1: '#9fe6ff',
        c2: '#b9ffd9',
        c3: '#cdb8ff',
        c4: '#ffd0e6',
        balls: 4,
        move: 3,
        speed: 0.4,
        apart: 0.8,
        melt: 0.35,
        mat: 2,
        bg1: '#dfeaf5',
        bg2: '#8ea9c8',
        kc: '#ffffff',
        fc: '#9fd0ff',
        flr: 0,
      },
    },
    {
      n: 'Clay toys',
      p: {
        s1: 2,
        s2: 1,
        s3: 3,
        s4: 6,
        z1: 0.52,
        z2: 0.45,
        z3: 0.5,
        z4: 0.5,
        c1: '#ff6b5a',
        c2: '#ffd166',
        c3: '#3fb8af',
        c4: '#6a7fdb',
        balls: 0,
        move: 1,
        speed: 0.4,
        apart: 0.95,
        melt: 0.3,
        mat: 4,
        bg1: '#f3e6d6',
        bg2: '#d9b99a',
        kc: '#fff1dd',
        fc: '#ffc4a0',
        amb: 0.45,
        flr: 1,
      },
    },
    {
      n: 'Carved cube',
      p: {
        s1: 2,
        s2: 1,
        s3: 1,
        s4: 3,
        z1: 0.85,
        z2: 0.62,
        z3: 0.5,
        z4: 0.6,
        c1: '#e8e2d6',
        c2: '#ff5a36',
        c3: '#ff5a36',
        c4: '#ff5a36',
        balls: 0,
        how: 1,
        move: 0,
        speed: 0.35,
        apart: 0.8,
        melt: 0.12,
        mat: 0,
        spin: 20,
        bg1: '#33445c',
        bg2: '#0b0f17',
        flr: 2,
      },
    },
    {
      n: 'Oil slick',
      p: {
        s1: 10,
        s2: 1,
        s3: 3,
        s4: 0,
        z1: 0.85,
        z2: 0.5,
        z3: 0.75,
        c1: '#8a5cff',
        c2: '#2fd6c8',
        c3: '#ff5ab0',
        balls: 3,
        move: 0,
        speed: 0.4,
        apart: 0.55,
        melt: 0.4,
        mat: 5,
        rip: 0.25,
        bg1: '#1b1030',
        bg2: '#04020a',
        flr: 0,
      },
    },
    {
      n: 'Slime',
      p: {
        s1: 1,
        s2: 4,
        s3: 1,
        s4: 1,
        z1: 0.6,
        z2: 0.4,
        z3: 0.42,
        z4: 0.36,
        c1: '#7dff3a',
        c2: '#4be04a',
        c3: '#b6ff4a',
        c4: '#58e86a',
        balls: 7,
        bsize: 0.2,
        move: 1,
        speed: 0.7,
        apart: 0.95,
        melt: 0.75,
        mat: 3,
        rip: 0.35,
        rsize: 5,
        bg1: '#143020',
        bg2: '#030a06',
        kc: '#f4ffe0',
        fc: '#3affc0',
        flr: 1,
      },
    },
    {
      n: 'Hearts and stars',
      p: {
        s1: 9,
        s2: 8,
        s3: 9,
        s4: 8,
        z1: 0.62,
        z2: 0.55,
        z3: 0.42,
        z4: 0.42,
        c1: '#ff3d78',
        c2: '#ffd23d',
        c3: '#ff7ab0',
        c4: '#fff0a0',
        balls: 3,
        move: 0,
        speed: 0.4,
        apart: 0.9,
        melt: 0.28,
        mat: 0,
        bg1: '#ffb3d1',
        bg2: '#ff7aa8',
        kc: '#ffffff',
        fc: '#ffd9f0',
        amb: 0.4,
        flr: 0,
      },
    },
  ],
  params: [
    G('Melt'),
    R('melt', 'How much they melt', 0, 1, 0.5),
    S('how', 'When they meet', ['Melt together', 'The others carve into the first', 'Keep only where they overlap'], 0),
    R('apart', 'How far apart', 0, 2, 0.75),
    S('move', 'Movement', ['Circle round each other', 'Come together and split', 'Rise and sink', 'Wander', 'Stay still'], 0),
    R('speed', 'Speed', 0, 3, 0.5),
    R('spin', 'Each one turns', -180, 180, 24, 1, '°/s'),
    R('balls', 'Little balls round them', 0, 8, 4, 1),
    W(R('bsize', 'Little ball size', 0.05, 0.5, 0.2), P => P.balls > 0),
    G('Shapes'),
    ...shape(1, 'First shape', 1, 0.7, '#e9edf2'),
    ...shape(2, 'Second shape', 2, 0.5, '#d5dbe6'),
    ...shape(3, 'Third shape', 3, 0.55, '#c9d6e8'),
    ...shape(4, 'Fourth shape', 1, 0.42, '#e6dfd5'),
    G('Surface'),
    S('mat', 'Made of', MATERIALS, 1),
    R('gloss', 'Polish', 0, 1, 0.72),
    R('refl', 'Reflections', 0, 1.5, 0.75),
    S('tex', 'The picture is', ['Wrapped on them', 'Reflected in them', 'Both'], 0),
    R('tile', 'Picture repeat', 0.3, 4, 1),
    R('bump', 'Picture pushes the surface out', 0, 1, 0),
    R('rip', 'Ripples', 0, 1, 0),
    R('rsize', 'Ripple count', 1, 14, 6),
    R('rspeed', 'Ripple speed', 0, 6, 1.6),
    R('twist', 'Twist it all', -2, 2, 0),
    G('Light'),
    R('laz', 'Light: round', -180, 180, 38, 1, '°'),
    R('lel', 'Light: height', 5, 88, 48, 1, '°'),
    C('kc', 'Light colour', '#fff4e6'),
    R('kb', 'Light strength', 0, 3, 1.15),
    C('fc', 'Second light colour', '#7fb4ff'),
    R('fb', 'Second light strength', 0, 3, 0.9),
    R('amb', 'Light from all round', 0, 1, 0.25),
    B('shadow', 'Soft shadows', true),
    G('Camera & backdrop'),
    R('cam', 'Distance', 2, 12, 5.4),
    R('fov', 'Zoom', 0.8, 4, 1.75),
    R('orbit', 'Look from: round', -180, 180, 0, 1, '°'),
    R('elev', 'Look from: height', -40, 80, 12, 1, '°'),
    R('turn', 'Keep circling', -60, 60, 6, 1, '°/s'),
    C('bg1', 'Backdrop top', '#2a3346'),
    C('bg2', 'Backdrop bottom', '#07090f'),
    S('flr', 'Floor', ['None', 'Soft shadow under them', 'Shiny floor'], 0),
  ],
  frag:
    LIT +
    `
vec3 SP[4]; mat3 SR[4]; vec3 BP[8]; float K, RS; vec3 RT, UP, FW, KEY, KC, FIL, TOP, BOT;
mat3 rotE(vec3 a){ float cx=cos(a.x),sx=sin(a.x),cy=cos(a.y),sy=sin(a.y),cz=cos(a.z),sz=sin(a.z);
  return mat3(cz,sz,0.,-sz,cz,0.,0.,0.,1.)*mat3(cy,0.,-sy,0.,1.,0.,sy,0.,cy)*mat3(1.,0.,0.,0.,cx,sx,0.,-sx,cx); }
float smn(float a,float b,float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*k*.25; }
float d2(vec2 v){ return dot(v,v); }
float ext(float d,float z,float h){ vec2 w=vec2(d,abs(z)-h); return min(max(w.x,w.y),0.)+length(max(w,0.)); }
float star2(vec2 p,float r){ const vec2 k1=vec2(.80901699,-.58778525), k2=vec2(-.80901699,-.58778525); p.x=abs(p.x);
  p-=2.*max(dot(k1,p),0.)*k1; p-=2.*max(dot(k2,p),0.)*k2; p.x=abs(p.x); p.y-=r; vec2 ba=.45*vec2(-k1.y,k1.x)-vec2(0.,1.);
  float h=clamp(dot(p,ba)/dot(ba,ba),0.,r); return length(p-ba*h)*sign(p.y*ba.x-p.x*ba.y); }
float heart2(vec2 p){ p.x=abs(p.x); if(p.y+p.x>1.) return sqrt(d2(p-vec2(.25,.75)))-.35355339;
  return sqrt(min(d2(p-vec2(0.,1.)),d2(p-.5*max(p.x+p.y,0.))))*sign(p.x-p.y); }
float prim(float k,vec3 q,float s){
  if(k<1.5) return length(q)-s;
  if(k<2.5){ vec3 b=abs(q)-s*.62; return length(max(b,0.))+min(max(b.x,max(b.y,b.z)),0.)-s*.14; }
  if(k<3.5) return length(vec2(length(q.xz)-s*.78,q.y))-s*.28;
  if(k<4.5){ q.y-=clamp(q.y,-s*.6,s*.6); return length(q)-s*.45; }
  if(k<5.5){ vec2 w=vec2(length(q.xz)-s*.55,abs(q.y)-s*.7); return min(max(w.x,w.y),0.)+length(max(w,0.))-s*.08; }
  if(k<6.5){ q.y+=s*.55; float h=s*1.25, r1=s*.58, r2=s*.06, b=(r1-r2)/h, a=sqrt(1.-b*b); vec2 u=vec2(length(q.xz),q.y); float t=dot(u,vec2(-b,a));
    return t<0.?length(u)-r1:(t>a*h?length(u-vec2(0.,h))-r2:dot(u,vec2(a,b))-r1); }
  if(k<7.5){ vec3 a=abs(q); return (a.x+a.y+a.z-s*1.12)*.57735-s*.05; }
  if(k<8.5) return ext(star2(q.xy/s,.92)*s,q.z,s*.16)-s*.09;
  if(k<9.5) return ext(heart2(q.xy/(s*1.25)+vec2(0.,.52))*s*1.25,q.z,s*.16)-s*.12;
  float g=dot(sin(q*6./s*.8),cos(q.zxy*6./s*.8)); return max(length(q)-s,(abs(g)-.3)*s*.13);
}
vec3 triTex(vec3 p,vec3 n){ vec3 w=pow(abs(n),vec3(5.)); w/=dot(w,vec3(1.));
  return textureLod(uIn0,mirr(p.zy*.5*p_tile+.5),0.).rgb*w.x+textureLod(uIn0,mirr(p.xz*.5*p_tile+.5),0.).rgb*w.y+textureLod(uIn0,mirr(p.xy*.5*p_tile+.5),0.).rgb*w.z; }
float kindOf(int i){ return i==0?p_s1:i==1?p_s2:i==2?p_s3:p_s4; }
float sizeOf(int i){ return i==0?p_z1:i==1?p_z2:i==2?p_z3:p_z4; }
vec3 colOf(int i){ return i==0?p_c1:i==1?p_c2:i==2?p_c3:p_c4; }
// how far to the nearest surface; with want on, also the colour there (W carries it)
vec4 WC;
float field(vec3 p,bool want){
  if(p_twist!=0.) p.xz=rot(p.y*p_twist)*p.xz;
  float d=1e3; vec4 w=vec4(0.); bool first=true; float ck=5./(K+.06);
  for(int i=0;i<4;i++){ float k=kindOf(i); if(k<.5) continue;
    float e=prim(k,SR[i]*(p-SP[i]),sizeOf(i));
    if(first){ d=e; first=false; }
    else if(p_how<.5) d=smn(d,e,K);
    else if(p_how<1.5) d=-smn(-d,e,K);
    else d=-smn(-d,-e,K);
    if(want){ float x=exp(-ck*(p_how>.5&&p_how<1.5&&i>0?abs(e):max(e,-.2))); w+=vec4(litIn(colOf(i)),1.)*x; } }
  for(int i=0;i<8;i++){ if(float(i)>=p_balls) break;
    float e=length(p-BP[i])-p_bsize*(.7+.5*hash11(float(i)*3.7+1.));
    d=p_how>.5&&p_how<1.5?-smn(-d,e,K):smn(d,e,K);
    if(want) w+=vec4(litIn(colOf(int(mod(float(i),4.)))),1.)*exp(-ck*max(e,-.2)); }
  if(p_rip>0.) d+=sin(p.x*p_rsize+uTime*p_rspeed)*sin(p.y*p_rsize*1.1+uTime*p_rspeed*.8)*sin(p.z*p_rsize*.9-uTime*p_rspeed*.6)*p_rip*.4/p_rsize;
  if(p_bump>0.&&uHas.x>.5) d-=(luma(triTex(p,normalize(p+1e-3)))-.5)*p_bump*.22;
  if(want) WC=w; return d;
}
float map(vec3 p){ return field(p,false); }
// (one call inside a loop, not four in a row: every call is a whole copy of the shapes for the phone to prepare)
vec3 normalAt(vec3 p){ vec3 n=vec3(0.); for(int i=0;i<4;i++){ vec3 e=i==0?vec3(1.,-1.,-1.):i==1?vec3(-1.,-1.,1.):i==2?vec3(-1.,1.,-1.):vec3(1.); n+=e*map(p+e*.0025); } return normalize(n+1e-9); }
vec3 behind(vec3 rd){
  if(uHas.y>.5){ vec2 s=vec2(dot(rd,RT),dot(rd,UP))/max(dot(rd,FW),.2)*p_fov; return litIn(textureLod(uIn1,mirr(s/vec2(uAspect,1.)+.5),0.).rgb); }
  return mix(BOT,TOP,smoothstep(-.45,.55,dot(rd,UP)*p_fov*.7)); }
vec3 around(vec3 r){
  if(p_tex>.5&&uHas.x>.5) return litIn(textureLod(uIn0,mirr(vec2(atan(r.x,-r.z)/TAU+.5,asin(clamp(r.y,-1.,1.))/PI+.5)),0.).rgb)*1.3+studio(r,KEY,KC,FIL,TOP,BOT)*.25;
  return studio(r,KEY,KC,FIL,TOP,BOT); }
float shade(vec3 p,vec3 l,float far){ float s=1.,t=.03; for(int i=0;i<22;i++){ float d=map(p+l*t); s=min(s,.5+.5*d/(.09*t)); if(s<0.) break; t+=clamp(d,.03,.35); if(t>far) break; } s=clamp(s,0.,1.); return s*s*(3.-2.*s); }
vec3 look(vec3 p,vec3 rd){
  vec3 n=normalAt(p); field(p,true); vec3 base=WC.rgb/max(WC.a,1e-6);
  if(p_tex<.5&&uHas.x>.5||p_tex>1.5&&uHas.x>.5) base=litIn(triTex(p,n));
  float o=0.,w=1.; for(int i=1;i<=4;i++){ float h=.09*float(i); o+=(h-map(p+n*h))*w; w*=.6; } float ao=clamp(1.-o*1.35,0.,1.);
  float sh=p_shadow>.5?shade(p+n*.01,KEY,5.):1.;
  int m=int(p_mat+.5); vec3 thru=vec3(0.); float thick=0.;
  if(m==2||m==3){
    // follow the light through to the far side: how thick it is there, and which way it leaves
    vec3 r2=refract(rd,n,1./1.33); float t=.05; for(int i=0;i<18;i++){ float d=-map(p+r2*t); if(d<.004) break; t+=max(d,.02); }
    thick=clamp(t*.6,0.,1.);
    if(m==2){ vec3 q=p+r2*t, n2=-normalAt(q), r3=refract(r2,n2,1.33); if(dot(r3,r3)<.1) r3=reflect(r2,n2); thru=behind(r3)+studio(r3,KEY,KC,FIL,vec3(0.),vec3(0.))*.35; } }
  return material(m,n,-rd,KEY,base,KC,FIL,mix(BOT,TOP,.6),around(reflect(rd,n)),thru,sh,ao,p_gloss,p_refl,p_amb,thick);
}
// walk along the ray until it touches something; -1 if it never does
float march(vec3 ro,vec3 rd,float far){ float b=dot(ro,rd), c=dot(ro,ro)-RS*RS, h=b*b-c; if(h<0.) return -1.; h=sqrt(h);
  float t=max(0.,-b-h), e=min(far,-b+h); float st=1./(1.+p_rip*.7+p_bump*.6+abs(p_twist)*.45);
  float d=1.; for(int i=0;i<76;i++){ d=map(ro+rd*t); if(d<.0012*t*.4) return t; t+=max(d*st,.005); if(t>e) return -1.; }
  // ran out of steps skimming along an edge: near enough counts as touching
  return d<.04?t:-1.; }
void main(){
  float oa=radians(p_orbit)+uTime*radians(p_turn), el=radians(p_elev);
  float tm=uTime*p_speed; K=.02+p_melt*1.1; float ap=p_apart, nn=0., mx=0.;
  for(int i=0;i<4;i++) if(kindOf(i)>.5){ nn+=1.; mx=max(mx,sizeOf(i)); }
  float idx=0.;
  for(int i=0;i<4;i++){ float f=float(i); if(kindOf(i)<.5) continue; float a=idx*TAU/max(nn,1.), q=idx-(nn-1.)*.5; vec3 v;
    if(p_move<.5) v=ap*vec3(cos(a+tm),.38*sin(a*1.7+tm*1.31),sin(a+tm));
    else if(p_move<1.5) v=ap*1.35*(.5-.5*cos(tm*1.6))*vec3(cos(a+.6),.55*sin(a*2.+.4),sin(a+.6));
    else if(p_move<2.5) v=vec3(.38*sin(f*2.4+tm*.4),1.15*sin(tm*(.75+.13*f)+f*1.9),.3*cos(f*1.7+tm*.3))*vec3(ap,1.,ap);
    else if(p_move<3.5) v=ap*1.1*vec3(sin(tm*.9+f*2.1),sin(tm*1.13+f*3.7)*.7,sin(tm*.71+f*5.3));
    else v=vec3(q*ap*1.25,0.,0.);
    // carving and overlapping need the first one to stay put, so there is something to carve
    if(p_how>.5&&i==0) v=vec3(0.);
    SP[i]=v; float s=uTime*radians(p_spin); float kd=kindOf(i);
    // hearts and stars are flat: they sway, so they are never seen edge-on; everything else tumbles
    SR[i]=transpose(kd>7.5&&kd<9.5?rotE(vec3(.18*sin(s*.8+f),.75*sin(s+f*1.3)+oa,.15*sin(s*.6+f*2.))):rotE(vec3(.35+s*.7+f*.9,s+f*1.3,(p_move>3.5?0.:.2*f)))); if(p_spin==0.) SR[i]=mat3(1.); idx+=1.; }
  float far=0.;
  for(int i=0;i<8;i++){ float f=float(i), r=(.55+.75*hash11(f+2.3))*(ap+mx*.6); BP[i]=r*vec3(sin(tm*(1.1+.3*hash11(f))+f*2.4),p_move>1.5&&p_move<2.5?1.35*sin(tm*(.9+.2*f)+f*1.1)/max(r,.2):.8*sin(tm*(.8+.4*hash11(f+7.))+f*1.7),cos(tm*(1.1+.3*hash11(f))+f*2.4)); }
  RS=(p_how>.5?0.:max(ap*1.4,p_move>1.5&&p_move<2.5?1.2:0.)*1.1)+mx*1.3+K*.3; if(p_balls>.5&&p_how<.5) RS=max(RS,1.35*(ap+mx*.6)*1.3+p_bsize*1.3+K*.2);
  vec3 ro=vec3(sin(oa)*cos(el),sin(el),cos(oa)*cos(el))*p_cam; FW=normalize(-ro); RT=normalize(cross(FW,vec3(0.,1.,0.))); UP=cross(RT,FW);
  vec2 uv=(vUv-.5)*vec2(uAspect,1.); vec3 rd=normalize(FW*p_fov+RT*uv.x+UP*uv.y);
  float la=radians(p_laz)+oa, le=radians(p_lel); KEY=normalize(vec3(sin(la)*cos(le),sin(le),cos(la)*cos(le)));
  KC=litIn(p_kc)*p_kb*1.6; FIL=litIn(p_fc)*p_fb; TOP=litIn(p_bg1); BOT=litIn(p_bg2);
  // twice round at most: what the eye sees, then what the shiny floor reflects
  vec3 col=vec3(0.); float w=1.; bool lit=false;
  for(int pass=0;pass<2;pass++){
    float t=march(ro,rd,40.);
    if(t>=0.){ vec3 c=look(ro+rd*t,rd); col=pass==0?c:mix(col,c,w); lit=pass==0; break; }
    if(pass==1){ col+=studio(rd,KEY,KC,FIL,vec3(0.),vec3(0.))*w*.25; break; }
    col=behind(rd);
    float fy=-1.45, ft=rd.y<-.001?(fy-ro.y)/rd.y:-1.;
    if(p_flr<.5||ft<=0.||ft>40.) break;
    vec3 p=ro+rd*ft; float fade=exp(-dot(p.xz,p.xz)*.045), near=exp(-max(map(p),0.)*2.2), sh=p_shadow>.5?shade(p,KEY,6.):1.;
    col*=1.-fade*(1.-sh)*.62; col*=1.-near*.4;
    if(p_flr<1.5) break;
    w=(.12+.6*pow(1.-abs(rd.y),4.))*fade; ro=p; rd=reflect(rd,vec3(0.,1.,0.));
  }
  // the backdrop is shown as picked; only the lit parts go through the soft roll-off
  vec3 o=lit?litOut(col):pow(max(col,0.),vec3(1./2.2));
  fragColor=vec4(clamp(o,0.,1.),1.);
}`,
});
