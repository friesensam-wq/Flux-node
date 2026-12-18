// Particle Studio: turns any picture, video or camera feed into GPU particles.
// One particle per sample of the picture; everything (shape, color, 3D, motion) is worked out on the GPU
// every frame, so it stays fast at hundreds of thousands of particles and has no simulation to drift.
import { R, S, C, B, G, hexRGB, W } from '../kit.js';
export const FX11_NODES = [];

const SHAPES = [
  'Glow dot',
  'Solid dot',
  'Ring',
  'Donut',
  'Square',
  'Empty square',
  'Triangle',
  'Plus',
  'Star',
  'Hexagon',
  'Line',
  'Sparkle (4 rays)',
  'Sphere (3D)',
  'Cube (3D)',
  'Donut (3D)',
  'Pyramid (3D)',
];

const VERT = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D uH; uniform vec2 uGrid; uniform vec2 uRes; uniform float uAspect; uniform float uTime;
uniform vec3 uRot; uniform float uCam, uZoom, uFit;
uniform float uThr, uDepth, uInv, uScatter, uSize, uSizeL, uVary, uOpa, uOpaL, uGlow;
uniform float uMode, uAmt, uSpeed, uTurb, uTwinkle;
uniform float uCMode, uSat, uGain, uHueShift; uniform vec3 uC1, uC2;
uniform float uRotA, uSpin, uAlign, uDof, uFocus, uShape, uBlendN;
uniform vec3 uPtr; uniform float uPushR, uPushS;
out vec3 vCol; out float vA; out float vRotO; out float vPx; out vec3 vAx; out float vSeed; out float vZ;
float h1(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
vec3 hsv(vec3 c){ vec3 p=abs(fract(c.xxx+vec3(1.,2./3.,1./3.))*6.-3.); return c.z*mix(vec3(1.),clamp(p-1.,0.,1.),c.y); }
vec3 rgb2hsv(vec3 c){ vec4 K=vec4(0.,-1./3.,2./3.,-1.); vec4 p=mix(vec4(c.bg,K.wz),vec4(c.gb,K.xy),step(c.b,c.g)); vec4 q=mix(vec4(p.xyw,c.r),vec4(c.r,p.yzx),step(p.x,c.r)); float d=q.x-min(q.w,q.y); return vec3(abs(q.z+(q.w-q.y)/(6.*d+1e-10)),d/(q.x+1e-10),q.x); }
vec3 rotv(vec3 p){ float cx=cos(uRot.x),sx=sin(uRot.x),cy=cos(uRot.y),sy=sin(uRot.y),cz=cos(uRot.z),sz=sin(uRot.z);
  p=vec3(p.x,p.y*cx-p.z*sx,p.y*sx+p.z*cx); p=vec3(p.x*cy+p.z*sy,p.y,-p.x*sy+p.z*cy); p=vec3(p.x*cz-p.y*sz,p.x*sz+p.y*cz,p.z); return p; }
float curlPsi(vec2 q,float t){ return sin(q.x*1.3+t*.5)*sin(q.y*1.7-t*.4)+.5*sin((q.x+q.y)*2.1+t*.3)+.25*sin(q.x*3.3-q.y*2.9+t*.7); }
void main(){
  int id=gl_VertexID; int nx=int(uGrid.x); vec2 ij=vec2(float(id%nx),float(id/nx));
  float h=h1(ij), h2=h1(ij+17.3), h3=h1(ij+41.7), h4=h1(ij+77.1); vSeed=h;
  vec2 uv=(ij+.5+(vec2(h,h2)-.5)*uScatter)/uGrid;
  vec3 pc=textureLod(uH,clamp(uv,0.,1.),0.).rgb; float l=dot(pc,vec3(.299,.587,.114));
  gl_PointSize=0.; gl_Position=vec4(2.,2.,2.,1.);
  if(l<uThr) return;
  float t=uTime*uSpeed;
  vec3 p=vec3((uv.x-.5)*2.*uAspect*uFit,(uv.y-.5)*2.*uFit,((uInv>.5)?(.5-l):(l-.5))*uDepth);
  vec3 vel=vec3(0.);
  // motion
  if(uMode>.5&&uMode<1.5){ vel=vec3(sin(t*.7+h*20.),cos(t*.9+h2*13.),sin(t*.5+h3*7.)); p+=vel*uAmt*.06; }
  else if(uMode<2.5&&uMode>1.5){ vec3 q=p*2.5*(.5+uTurb); vel=vec3(sin(q.y*1.7+t)+sin(q.z*2.3-t*.7),cos(q.x*1.9-t*1.1)+sin(q.z*1.3+t*.8),sin((q.x+q.y)*1.4+t*.9)); p+=vel*uAmt*.07; }
  else if(uMode<3.5&&uMode>2.5){ float w=sin(p.x*3.*(.5+uTurb)-t*2.)+sin(p.y*2.*(.5+uTurb)+t*1.3)*.5; p.z+=w*uAmt*.25; vel=vec3(1.,0.,0.); }
  else if(uMode<4.5&&uMode>3.5){ float r=length(p.xy); float a=uAmt*(1.2-min(r,1.2))*sin(t*.8)*2.; float c=cos(a),s=sin(a); p.xy=mat2(c,-s,s,c)*p.xy; vel=vec3(-p.y,p.x,0.); }
  else if(uMode<5.5&&uMode>4.5){ float f=pow(.5-.5*cos(t*.9),2.); vec3 dir=normalize(vec3(h,h2,h3)-.5+1e-3); p+=dir*f*uAmt*2.2+vec3(0.,-f*f*uAmt*.6,0.); vel=dir; }
  else if(uMode<6.5&&uMode>5.5){ float f=fract(t*.25+h*uTurb); p.y-=f*uAmt*1.4; p.x+=sin(f*6.28+h*9.)*.03*uAmt; vel=vec3(0.,-1.,0.); }
  else if(uMode<7.5&&uMode>6.5){ p*=1.+sin(t*1.5+length(p)*3.)*uAmt*.12; vel=normalize(p+1e-3); }
  else if(uMode>7.5&&uMode<8.5){ float f=smoothstep(0.,1.,fract(t*.12)); float g=f<.5?f*2.:2.-f*2.; vec3 rnd=(vec3(h,h2,h3)-.5)*vec3(uAspect*2.6,2.6,1.6); p=mix(p,rnd,smoothstep(0.,1.,g)*uAmt); vel=rnd-p; }
  else if(uMode>8.5&&uMode<9.5){ vec2 q=p.xy*1.4*(.5+uTurb); vec2 e=vec2(.01,0.); float a0=curlPsi(q,t);
    vec2 cu=vec2(curlPsi(q+e.yx,t)-a0,-(curlPsi(q+e.xy,t)-a0))/.01; p.xy+=cu*uAmt*.12; vel=vec3(cu,0.); }
  else if(uMode>9.5&&uMode<10.5){ float r=length(p.xy); float a=uAmt*3.*exp(-r*1.8)*(.6+.4*sin(t*.7)); float c=cos(a),s=sin(a); p.xy=mat2(c,-s,s,c)*p.xy; vel=vec3(-p.y,p.x,0.); }
  else if(uMode>10.5&&uMode<11.5){ float r=length(p.xy); float w=pow(.5+.5*sin(t*1.4-r*4.),3.); p.xy*=1.+uAmt*.45*w; vel=vec3(normalize(p.xy+1e-3),0.); }
  else if(uMode>11.5&&uMode<12.5){ float g=sin(t*.6+p.y*1.5+h*2.)*.5+.5; p.x+=uAmt*.5*g*(.4+h2); p.y+=sin(t*1.3+p.x*3.+h*9.)*.03*uAmt; vel=vec3(1.,0.,0.); }
  else if(uMode>12.5&&uMode<13.5){ float f=fract(t*.2+h); p.y+=f*uAmt*1.5-.2; p.x+=sin(f*6.28*(.5+uTurb)+h*9.)*.06*uAmt*f; vel=vec3(0.,1.,0.); }
  else if(uMode>13.5&&uMode<14.5){ vec3 q=p*5.*(.5+uTurb); vel=vec3(sin(q.y*2.+t*3.+h*6.),sin(q.z*2.+t*2.7+h2*6.),sin(q.x*2.+t*3.3+h3*6.)); p+=vel*uAmt*.05; }
  else if(uMode>14.5&&uMode<15.5){ float a=uAmt*t*.8; float c=cos(a),s=sin(a); p.xz=mat2(c,-s,s,c)*p.xz; vel=vec3(-p.z,0.,p.x); }
  else if(uMode>15.5){ float k=floor(h*4.); vec2 A=vec2(sin(t*.7+k*1.57)*uAspect*.5,cos(t*.9+k*2.1)*.5); vec2 T=A+vec2(cos(h2*6.28),sin(h2*6.28))*h3*.3;
    p.xy=mix(p.xy,T,clamp(uAmt*.6,0.,1.)*(.5+.5*sin(t*.4+h*6.))); vel=vec3(T-p.xy,0.); }
  vec3 r=rotv(p)*uZoom; float d=uCam-r.z; float k=uCam/max(d,.15);
  vec2 ndc=vec2(r.x/uAspect*k,r.y*k);
  // finger push
  if(uPushS>0.&&uPtr.z>.5){ vec2 dd=(ndc-uPtr.xy)*vec2(uAspect,1.); float dl=length(dd); float f=exp(-dl*dl/(uPushR*uPushR)); ndc+=dd/max(dl,1e-3)*f*uPushS*uPushR*vec2(1./uAspect,1.); }
  gl_Position=vec4(ndc,clamp(-r.z*.12,-.99,.99),1.); vZ=r.z;
  // color
  vec3 col=pc;
  if(uCMode>.5&&uCMode<1.5) col=uC1*(.35+.65*l);
  else if(uCMode<2.5&&uCMode>1.5) col=mix(uC1,uC2,l);
  else if(uCMode<3.5&&uCMode>2.5) col=hsv(vec3(fract(h*.15+uv.x*.6+uTime*.05),.85,.55+.45*l));
  else if(uCMode>3.5) { vec3 hv=rgb2hsv(pc); col=hsv(vec3(fract(hv.x+uHueShift),hv.y,hv.z)); }
  vec3 gray=vec3(dot(col,vec3(.299,.587,.114))); col=mix(gray,col,uSat)*uGain;
  // size, opacity, depth of field
  float dof=abs(r.z-uFocus)*uDof;
  // How far apart neighbouring particles land on screen, in pixels. The grid is uGrid.x wide across a
  // picture uRes.x wide, and uFit, uZoom and the perspective k all stretch that gap the same way, so this
  // is the real distance between one particle and the next. Sizing from it is what makes a particle
  // cloud rebuild the picture: at uSize 1 the sprites just touch, below it you see the gaps, above it
  // they overlap into a surface. The old formula used uRes.y/800., which has nothing to do with the
  // spacing - so in portrait, where the picture is tall and the grid is counted across its narrow side,
  // every sprite came out several times wider than its own gap and the frame filled with overlapping glow.
  float spacing=uRes.x/uGrid.x*uFit*uZoom*k;
  float sz=uSize*spacing*mix(1.,.25+l*1.5,uSizeL)*(1.-uVary+uVary*2.*h4)*(1.+dof*2.5);
  float a=uOpa*mix(1.,l*1.4,uOpaL)/(1.+dof*dof*6.);
  a*=mix(1.,.15+.85*pow(.5+.5*sin(uTime*3.*(.5+h2)+h*40.),3.),uTwinkle);
  float halo=uShape<.5?1.+uGlow*1.5:1.+uGlow*.8;
  // Glow mode adds light, so wherever sprites overlap their light sums, and a sprite several gaps wide
  // is laid over every pixel many times. Past about three gaps the light is spread back out, so the
  // total stays put: Size changes the texture and Glow changes the spread, and neither quietly raises
  // the exposure of the whole frame - that is what Brightness is for. Narrower sprites are left alone,
  // because covering less of the picture is exactly what they are being asked to do. Solid mode draws
  // over itself instead of summing, so it needs none of this.
  float cover=sz*halo/max(spacing,1e-3);
  if(uBlendN<.5) a*=min(1.,8.3/max(cover*cover,1e-3));
  gl_PointSize=clamp(sz*halo,1.,256.*max(1.,uRes.y/1080.)); vPx=gl_PointSize; vCol=col; vA=a;
  // rotation: fixed, spinning, or along the motion
  vec2 sv=(rotv(vel)).xy; float va=atan(sv.y,sv.x+1e-5);
  vRotO=mix(uRotA+uSpin*uTime*(h-.5)*2.,va,uAlign);
  vAx=normalize(vec3(h-.5,h2-.5,h3-.5))*(uTime*uSpin*.6+h*6.283);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec3 vCol; in float vA; in float vRotO; in float vPx; in vec3 vAx; in float vSeed; in float vZ;
uniform float uShape, uThick, uGlow, uCore, uBlendN; uniform vec3 uLight;
out vec4 o;
mat3 axrot(vec3 a){ float an=length(a); if(an<1e-4) return mat3(1.); vec3 u=a/an; float c=cos(an),s=sin(an),C=1.-c;
  return mat3(c+u.x*u.x*C,u.y*u.x*C+u.z*s,u.z*u.x*C-u.y*s, u.x*u.y*C-u.z*s,c+u.y*u.y*C,u.z*u.y*C+u.x*s, u.x*u.z*C+u.y*s,u.y*u.z*C-u.x*s,c+u.z*u.z*C); }
float sdStar(vec2 p,float r,float rf){ const vec2 k1=vec2(.809017,-.587785); const vec2 k2=vec2(-k1.x,k1.y); p.x=abs(p.x); p-=2.*max(dot(k1,p),0.)*k1; p-=2.*max(dot(k2,p),0.)*k2; p.x=abs(p.x); p.y-=r; vec2 ba=rf*vec2(-k1.y,k1.x)-vec2(0,1); float h=clamp(dot(p,ba)/dot(ba,ba),0.,r); return length(p-ba*h)*sign(p.y*ba.x-p.x*ba.y); }
float sdHex(vec2 p,float r){ const vec3 k=vec3(-.866025,.5,.57735); p=abs(p); p-=2.*min(dot(k.xy,p),0.)*k.xy; p-=vec2(clamp(p.x,-k.z*r,k.z*r),r); return length(p)*sign(p.y); }
float sdTri(vec2 p,float r){ const float k=1.7320508; p.x=abs(p.x)-r; p.y=p.y+r/k; if(p.x+k*p.y>0.) p=vec2(p.x-k*p.y,-k*p.x-p.y)/2.; p.x-=clamp(p.x,-2.*r,0.); return -length(p)*sign(p.y); }
float sdBox(vec2 p,vec2 b){ vec2 d=abs(p)-b; return length(max(d,0.))+min(max(d.x,d.y),0.); }
vec3 shade(vec3 n,vec3 base){ vec3 L=normalize(uLight); float df=max(dot(n,L),0.); float sp=pow(max(dot(reflect(-L,n),vec3(0.,0.,1.)),0.),32.); float rim=pow(1.-max(n.z,0.),2.); return base*(.38+1.05*df)+vec3(sp)*.8+base*rim*.6; }
void main(){
  float halo=uShape<.5?1.+uGlow*1.5:1.+uGlow*.8;
  vec2 q=(gl_PointCoord*2.-1.)*vec2(1.,-1.)*halo; float aa=2.5*halo/max(vPx,1.);
  float c=cos(vRotO),s=sin(vRotO); vec2 p=mat2(c,s,-s,c)*q;
  float sd=1e3; vec3 col=vCol; float a=vA; bool solid3=false;
  int S=int(uShape+.5);
  if(S==0){ float d=length(q); float core=exp(-d*d*6./(uCore*uCore+.05))*1.8; float gl=exp(-d*2.6)*uGlow*.7; float m=core+gl; if(m<.004) discard; o=vec4(col*m*a,m*a*(uBlendN>.5?1.:0.)); return; }
  else if(S==1) sd=length(p)-.8;
  else if(S==2) sd=abs(length(p)-.72)-uThick*.18;
  else if(S==3) sd=abs(length(p)-.58)-uThick*.36;
  else if(S==4) sd=sdBox(p,vec2(.72));
  else if(S==5) sd=abs(sdBox(p,vec2(.66)))-uThick*.14;
  else if(S==6) sd=sdTri(p*1.05+vec2(0.,.12),.78);
  else if(S==7) sd=min(sdBox(p,vec2(.82,uThick*.2)),sdBox(p,vec2(uThick*.2,.82)));
  else if(S==8) sd=sdStar(p,.85,.42);
  else if(S==9) sd=sdHex(p,.74);
  else if(S==10) sd=sdBox(p,vec2(.95,max(.03,uThick*.1)));
  else if(S==11){ float r=length(p); float ray=exp(-abs(p.x)*18./uThick)*exp(-abs(p.y)*1.6)+exp(-abs(p.y)*18./uThick)*exp(-abs(p.x)*1.6); float m=(ray*1.6+exp(-r*r*14.)*2.)+exp(-r*3.)*uGlow*.5; if(m<.004) discard; o=vec4(col*m*a,m*a*(uBlendN>.5?1.:0.)); return; }
  else {
    // 3D objects, ray-cast inside the sprite with their own spin
    solid3=true; mat3 M=axrot(vAx); vec3 ro=M*vec3(q,3.), rd=M*vec3(0.,0.,-1.); vec3 n=vec3(0.); bool hit=false;
    if(S==12){ float d2=dot(q,q); if(d2<.64){ hit=true; n=vec3(q/.8,sqrt(1.-d2/.64)); } }
    else if(S==13){ vec3 b=vec3(.56); vec3 m=1./rd; vec3 nn=m*ro; vec3 kk=abs(m)*b; vec3 t1=-nn-kk, t2=-nn+kk; float tn=max(max(t1.x,t1.y),t1.z), tf=min(min(t2.x,t2.y),t2.z);
      if(tn<tf&&tf>0.){ hit=true; vec3 nl=-sign(rd)*step(t1.yzx,t1.xyz)*step(t1.zxy,t1.xyz); n=transpose(M)*nl; } }
    else if(S==14){ float t=1.8; for(int i=0;i<40;i++){ vec3 pp=ro+rd*t; vec2 qq=vec2(length(pp.xz)-.52,pp.y); float d=length(qq)-.2-uThick*.06; if(d<.002){ hit=true; vec2 e=vec2(.002,0.);
          vec3 g=vec3(length(vec2(length((pp+e.xyy).xz)-.52,(pp+e.xyy).y)),length(vec2(length((pp+e.yxy).xz)-.52,(pp+e.yxy).y)),length(vec2(length((pp+e.yyx).xz)-.52,(pp+e.yyx).y)))-length(qq);
          n=transpose(M)*normalize(g); break; } t+=d; if(t>4.5) break; } }
    else { float t=1.8; for(int i=0;i<40;i++){ vec3 pp=ro+rd*t; float d=max(dot(vec2(abs(pp.x)+abs(pp.z),pp.y),normalize(vec2(1.,.6)))-.38,-pp.y-.4); if(d<.002){ hit=true; vec2 e=vec2(.002,0.);
          float b0=d; vec3 g=vec3(max(dot(vec2(abs(pp.x+e.x)+abs(pp.z),pp.y),normalize(vec2(1.,.6)))-.38,-pp.y-.4)-b0, max(dot(vec2(abs(pp.x)+abs(pp.z),pp.y+e.x),normalize(vec2(1.,.6)))-.38,-(pp.y+e.x)-.4)-b0, max(dot(vec2(abs(pp.x)+abs(pp.z+e.x),pp.y),normalize(vec2(1.,.6)))-.38,-pp.y-.4)-b0);
          n=transpose(M)*normalize(g); break; } t+=d; if(t>4.5) break; } }
    if(!hit){ float d=length(q); float gl=exp(-max(d-.6,0.)*5.)*uGlow*.25; if(gl<.01) discard; o=vec4(col*gl*a,0.); return; }
    vec3 cc=shade(n,col); o=vec4(cc*a,a); return;
  }
  float m=1.-smoothstep(-aa,aa,sd); float gl=uGlow*.5*exp(-max(sd,0.)*6.)*(1.-m);
  float tot=m+gl; if(tot<.004) discard;
  o=vec4(col*tot*a,m*a*(uBlendN>.5?1.:0.));
}`;

FX11_NODES.push({
  type: 'particles',
  label: 'Particle studio',
  cat: 'sim',
  inputs: 1,
  depth: true,
  desc: 'Turns your picture, video or camera into thousands of particles. Pick the shape (glowing dots, rings, donuts, squares, lines, stars, or real 3D spheres, cubes, donuts and pyramids), how they are colored, how they move, and turn the whole cloud in 3D.',
  presets: [
    // Sizes are in gaps between particles (see the size param), so they read the same at any aspect.
    {
      n: 'Glow dust',
      p: { shape: 0, density: 150, size: 0.55, glow: 1.4, core: 0.7, gain: 1.7, cmode: 0, motion: 1, amt: 0.5, sizel: 0.8 },
    },
    // A shape with something inside it - a ring, a donut, a line, a star - has to be wider than one
    // gap before you can see what it is, so those sit above 1 and the plain dusty ones below.
    { n: 'Neon rings', p: { shape: 2, density: 100, size: 1.1, glow: 1, cmode: 2, c1: '#2a6bff', c2: '#ff3ad1', depth: 0.8, thr: 0.2 } },
    { n: 'Donut field', p: { shape: 3, density: 90, size: 1.1, glow: 0.6, cmode: 0, sizel: 0.8, ry: -25, rx: 20 } },
    { n: '3D spheres', p: { shape: 12, density: 70, size: 0.85, glow: 0, blend: 1, sizel: 0.9, depth: 1.4, rx: 20, ry: -30, spin: 0 } },
    { n: 'Cube swarm', p: { shape: 13, density: 60, size: 0.85, glow: 0.2, blend: 1, motion: 2, amt: 0.8, spin: 1.2, depth: 1 } },
    { n: 'Light lines', p: { shape: 10, density: 160, size: 1.2, thick: 0.25, glow: 1, align: 1, motion: 2, amt: 1.2 } },
    { n: 'Explode', p: { shape: 0, density: 170, size: 0.55, motion: 5, amt: 1, speed: 1, glow: 1.4, gain: 1.8 } },
    { n: 'Stars', p: { shape: 11, density: 120, size: 1, glow: 1, twinkle: 0.8, cmode: 0, thr: 0.25 } },
  ],
  params: [
    G('Particles'),
    R('density', 'Particles across', 20, 700, 170, 1),
    R('thr', 'Drop dark parts', 0, 0.95, 0.08),
    R('scatter', 'Scatter (less grid-like)', 0, 1, 0.8),
    S('shape', 'Shape', SHAPES, 0),
    // Measured in gaps between particles, not pixels, so one number means one thing on every screen:
    // 1 is "just touching", under 1 leaves the grid showing, over 1 closes the picture into a surface.
    R('size', 'Size (1 = particles just touch)', 0.1, 4, 1.15, 0.05),
    R('sizel', 'Bigger where brighter', 0, 1, 0.5),
    R('vary', 'Size variety', 0, 1, 0.35),
    W(R('thick', 'Line / ring thickness', 0.05, 2, 0.6), { shape: [2, 3, 5, 7, 10, 11, 14] }),
    G('Look'),
    R('glow', 'Glow', 0, 3, 1),
    // At 1 the bright middle of a glow dot is about as wide as the disc the solid shapes draw, so
    // "Size 1 = just touching" means the same thing whichever shape you pick. Lower leaves a small
    // bright point inside a soft halo (dustier, and what the Glow dust look wants); higher is nearly
    // a solid dot with a glow around it.
    W(R('core', 'Glow dot core', 0.2, 1.5, 1), { shape: [0] }),
    R('opa', 'Opacity', 0, 1, 0.9),
    R('opal', 'More see-through where darker', 0, 1, 0.3),
    R('twinkle', 'Twinkle', 0, 1, 0),
    S('blend', 'Blend', ['Glow (adds light)', 'Solid (hides what is behind)'], 0),
    G('Color'),
    S('cmode', 'Colors', ['From the picture', 'One color', 'Two-color gradient', 'Rainbow', 'Picture, hue shifted'], 0),
    W(C('c1', 'Color 1', '#5fd3ff'), { cmode: [1, 2] }),
    W(C('c2', 'Color 2', '#ff4fd8'), { cmode: [2] }),
    W(R('hue', 'Hue shift', 0, 1, 0.5), { cmode: [4] }),
    R('sat', 'Saturation', 0, 2, 1.2),
    R('gain', 'Brightness', 0.2, 4, 1.6),
    G('Motion'),
    S(
      'motion',
      'Movement',
      [
        'Still',
        'Float',
        'Flow field',
        'Wave',
        'Swirl',
        'Explode and reform',
        'Rain down',
        'Breathe',
        'Scatter and gather',
        'Curl noise (smoke)',
        'Vortex',
        'Shockwave rings',
        'Wind gusts',
        'Buoyancy (rise)',
        'Turbulence',
        'Axial spin',
        'Swarm (flock)',
      ],
      1,
    ),
    R('amt', 'Amount', 0, 2, 0.6),
    R('speed', 'Speed', 0, 3, 1),
    R('turb', 'Detail', 0, 2, 0.8),
    R('rota', 'Shape angle', -180, 180, 0, 1, '°'),
    R('spin', 'Shapes spin', 0, 4, 0.6),
    R('align', 'Point along their movement', 0, 1, 0),
    G('3D'),
    R('depth', 'Depth from brightness', 0, 3, 0.6),
    B('inv', 'Dark parts come forward', false),
    R('rx', 'Tilt X', -90, 90, 0, 1, '°'),
    R('ry', 'Turn Y', -180, 180, 0, 1, '°'),
    R('rz', 'Roll', -180, 180, 0, 1, '°'),
    R('autospin', 'Auto turn', -60, 60, 0, 1, '°/s'),
    R('sway3', 'Sway', 0, 45, 8, 1, '°'),
    R('zoom', 'Zoom', 0.3, 3, 1),
    R('fit', 'Size in frame', 0.2, 1.5, 1),
    R('cam', 'Perspective', 1.5, 12, 4),
    R('dof', 'Depth blur', 0, 3, 0),
    R('focus', 'Focus depth', -1.5, 1.5, 0),
    R('lx', 'Light direction', -1, 1, 0.5),
    G('Touch'),
    R('pushs', 'Finger pushes particles', 0, 2, 0),
    R('pushr', 'Push radius', 0.05, 0.8, 0.25),
    G('Background'),
    R('pic', 'Picture behind', 0, 1, 0),
    C('bg', 'Background color', '#000000'),
  ],
  frags: { bg: `void main(){ vec3 c=p_bg+(uHas.x>.5?T0(vUv)*p_pic:vec3(0.)); fragColor=vec4(c,1.); }` },
  render(c) {
    const e = c.eng,
      gl = e.gl,
      P = c.P,
      out = c.out;
    c.run('bg', out);
    if (!c.ins[0]) return;
    const pm = e.program('fx11:particles', { vert: VERT, frag: FRAG });
    if (!pm) return;
    const nx = Math.round(P.density),
      ny = Math.max(2, Math.round(nx / c.aspect)),
      D = Math.PI / 180;
    const sw = P.sway3 * D,
      ptr = c.app.inputs.pointer;
    const col = hexRGB;
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo);
    gl.viewport(0, 0, out.w, out.h);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(pm.prog);
    e.setUniforms(
      pm,
      {
        uGrid: [nx, ny],
        uRes: [out.w, out.h],
        uAspect: c.aspect,
        uTime: c.t,
        uRot: [P.rx * D + Math.sin(c.t * 0.5) * sw, (P.ry + P.autospin * c.t) * D + Math.cos(c.t * 0.37) * sw, P.rz * D],
        uCam: P.cam,
        uZoom: P.zoom,
        uFit: P.fit,
        uThr: P.thr,
        uDepth: P.depth,
        uInv: P.inv ? 1 : 0,
        uScatter: P.scatter,
        uSize: P.size,
        uSizeL: P.sizel,
        uVary: P.vary,
        uOpa: P.opa,
        uOpaL: P.opal,
        uGlow: P.glow,
        uMode: P.motion,
        uAmt: P.amt,
        uSpeed: P.speed,
        uTurb: P.turb,
        uTwinkle: P.twinkle,
        uCMode: P.cmode,
        uSat: P.sat,
        uGain: P.gain,
        uHueShift: P.hue,
        uC1: col(P.c1),
        uC2: col(P.c2),
        uRotA: P.rota * D,
        uSpin: P.spin,
        uAlign: P.align,
        uDof: P.dof,
        uFocus: P.focus,
        uShape: P.shape,
        uPtr: [ptr.x * 2 - 1, 1 - ptr.y * 2, P.pushs > 0 && ptr.down !== false ? 1 : 0],
        uPushR: P.pushr,
        uPushS: P.pushs,
        uThick: P.thick,
        uCore: P.core,
        uBlendN: P.blend,
        uLight: [P.lx, 0.8, 0.6],
      },
      { uH: c.ins[0].tex },
    );
    const solid = P.blend > 0.5;
    gl.enable(gl.BLEND);
    if (solid) {
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    } else {
      gl.disable(gl.DEPTH_TEST);
      gl.blendFunc(gl.ONE, gl.ONE);
    }
    gl.drawArrays(gl.POINTS, 0, nx * ny);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
  },
});
