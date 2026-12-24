// Vector Bloom: a picture or video taken apart into squares, blocks and points in black space, and put back together,
// over and over. One node; inside it, in order:
//   1 analysis: brightness, contrast, edges and depth, and one number for how much detail each spot holds
//   2 the subdivision: a tree of squares, split again and again where there is detail. Every possible square has its own
//     pixel in two small pictures (where it is and how big; its colour and how far it has come away), worked out on
//     the graphics card, so a square always is the same square and always finds its way back exactly
//   3 the picture itself, then solid blocks, then see-through ones, then loose points
//   4 boxes round real squares, measuring lines between them and their numbers
//   5 a restrained glow
import { R, S, C, B, G, hexRGB } from '../kit.js';
import { dragOrbit } from '../touch.js';
import { setMat } from '../r3d.js';
import { keep, dropKept, setPorts, orbitCam, NOISE, analyse, quality, readFloats, glyphs, bitScene } from '../fields.js';

export const VBLOOM_NODES = [];

const DETAIL = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uAna,uS,uMask; uniform vec2 uPx; uniform float uHasMask,uHasD;
void main(){ vec4 a=texture(uAna,vUv); vec3 c=texture(uS,vUv).rgb, v=vec3(0.); for(int i=0;i<4;i++){ vec2 d=(vec2(float(i&1),float(i>>1))*2.-1.)*uPx*3.; v+=abs(texture(uS,vUv+d).rgb-c)*.25; }
  float l=dot(c,vec3(.299,.587,.114)), dz=uHasD>.5?length(vec2(dFdx(a.a),dFdy(a.a)))*20.:0.;
  float d=a.g*.55+a.b*.8+dot(v,vec3(.6))+l*.12+dz; o=vec4(clamp(d,0.,1.5),a.r,a.a,uHasMask>.5?dot(texture(uMask,vUv).rgb,vec3(1./3.)):1.); }`;
const COPY = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uT; void main(){ o=vec4(texture(uT,vUv).rgb,1.); }`;

// how far any spot has come away, 0 to 1, and where a loose thing from there goes
const FIELD = `uniform float uSeed; ${NOISE}
uniform sampler2D uDet,uSrc,uFm,uCm; uniform float uAspect,uT,uFrag,uRecon,uClus,uScat,uDirA,uDrift,uNs,uDepthK,uLay,uHasFm,uHasCm,uKeep,uEmit,uDw,uSw; uniform vec4 uB0,uB1,uB2;
float burst(vec4 b,vec2 uv){ return b.w*smoothstep(b.z,b.z*.25,length((uv-b.xy)*vec2(uAspect,1.))); }
float loose(vec2 uv,float h){ vec2 q=uv*vec2(uAspect,1.)/uClus; float n=fbmN(vec3(q,uT*.09),3.); float F=uFrag; if(uHasFm>.5) F=clamp(F*2.*dot(textureLod(uFm,uv,0.).rgb,vec3(1./3.)),0.,1.);
  float f=F<=0.?0.:smoothstep(.98-F*.82,1.16-F*.62,n*.86+h*.22);
  f=max(f,max(burst(uB0,uv),max(burst(uB1,uv),burst(uB2,uv)))*(.45+.55*h));
  // reconstruction comes in slow sweeps, and takes everything back when it is all the way up
  float w=n3(vec3(uv*2.3+20.,uT*.16)); return f*(1.-uRecon*mix(smoothstep(.35,.65,w),1.,uRecon*uRecon)); }
vec3 away(vec2 uv,float f,vec3 h){ vec2 q=uv*vec2(uAspect,1.)/uClus; vec3 c=vec3(floor(q+vec2(n3(vec3(q*1.7,3.)),n3(vec3(q*1.7,8.)))),5.);
  // a cluster leaves together, mostly the way it is told and partly straight on, then its pieces part
  float a=uDirA+(h31(c)-.5)*1.5, g=h31(c+20.); vec3 d=vec3(cos(a),sin(a),(g-.35)*1.7); vec3 own=(h-.5)*vec3(1.1,1.1,1.8);
  float t=uT*.35; vec3 slow=vec3(sin(t+h.x*40.),cos(t*.8+h.y*40.),sin(t*.6+h.z*40.))+vec3(0.,.6,0.)*sin(t*.4+g*30.)+vec3(.5,.5,0.)*sin(t*.3+g*70.);
  return (d*(.35+.65*g)*f+own*f*f)*uScat+slow*uDrift*.12*f; }
float relief(vec2 uv,float lod){ vec4 d=textureLod(uDet,uv,lod); return (d.b-.4)*uDepthK+(fbmN(vec3(uv*vec2(uAspect,1.)*uNs,uT*.15),3.)-.5)*.35*min(uDepthK+.15,1.); }
vec3 BOT(int i){ return i==0?vec3(.10,.03,.30):i==1?vec3(.16,.13,.95):i==2?vec3(.62,.03,.42):i==3?vec3(1.,.12,.62):i==4?vec3(.05,.36,.16):i==5?vec3(.62,.95,.10):i==6?vec3(.62,.96,1.):vec3(1.,.95,.35); }
vec3 paint(vec3 c,float seed){ float l=dot(c,vec3(.299,.587,.114)); if(uKeep>.999&&uHasCm<.5) return c; vec3 k;
  if(uHasCm>.5) k=textureLod(uCm,vec2(clamp(l,.01,.99),.5),0.).rgb;
  else { float mx=max(c.r,max(c.g,c.b)),mn=min(c.r,min(c.g,c.b)), hue=mx-mn<.02?.5:(c.r>=mx?.12+.2*(c.g-c.b)/(mx-mn):c.g>=mx?.55+.15*(c.b-c.r)/(mx-mn):.3+.1*(c.r-c.g)/(mx-mn));
    float t=clamp(pow(l,.7)*6.2+(hue-.35)*2.6+(seed-.2)*4.5,0.,6.99); int i=int(t); k=mix(BOT(i),BOT(i+1),smoothstep(.2,.8,fract(t)))*(.12+1.25*l); }
  return mix(k,c,uKeep); }`;
// 2 every square of the tree. uStart etc: level l has base*2^l squares across and down, one after another.
const CELLS = `#version 300 es
precision highp float; precision highp int; in vec2 vUv; out vec4 o; ${FIELD}
uniform vec2 uBase; uniform float uW,uTotal,uDmax,uShare,uSens,uWhat,uMinL; uniform vec4 uMore;
float lodOf(float L){ return log2(max(uDw/(uBase.x*exp2(L)),1.)); }
float splitK(vec2 ij,float L){ if(L>=uDmax) return 0.; if(L<uMinL) return 1.; vec2 uv=(ij+.5)/(uBase*exp2(L)); vec4 d=textureLod(uDet,uv,lodOf(L)); float h=h31(vec3(ij,L+30.));
  // each region changes its mind at its own pace
  float n=n3(vec3(uv*vec2(uAspect,1.)*3.+L*7.,uT*(.07+.16*h31(vec3(floor(uv*uBase),2.))))); float all=max(textureLod(uDet,vec2(.5),12.).r,.02);
  // judged against the picture's own average, so a busy picture keeps large squares and a plain one still gets small ones
  float v=min(d.r/all,3.)*uSens+(n-.5)*1.1, thr=.32+.3*L; float s=smoothstep(thr-.18,thr+.18,v)*smoothstep(.015,.05,d.r);
  if(L>uDmax-1.5) s*=step(h,uShare); return s; }
void main(){ int id=int(gl_FragCoord.y)*int(uW)+int(gl_FragCoord.x); o=vec4(0.); if(float(id)>=uTotal) return;
  float L=0.; int n0=int(uBase.x*uBase.y+.5), at=id; for(int i=0;i<9;i++){ int n=n0<<(2*i); if(at<n){ L=float(i); break; } at-=n; }
  int nx=int(uBase.x*exp2(L)+.5); vec2 ij=vec2(float(at%nx),float(at/nx)), uv=(ij+.5)/(uBase*exp2(L)); float full=2.*uAspect/(uBase.x*exp2(L));
  // it is there as far as everything above it has split and it has not
  float k=1.; for(int i=0;i<9;i++){ float l=float(i); if(l>=L) break; k*=splitK(floor(ij/exp2(L-l)),l); if(k<=0.) return; } k*=1.-splitK(ij,L); vec4 d=textureLod(uDet,uv,lodOf(L)); k*=smoothstep(.1,.5,d.a)*smoothstep(.008,.04,d.g); if(k<.02) return;
  vec3 h=vec3(h31(vec3(ij,L)),h31(vec3(ij,L+10.)),h31(vec3(ij,L+20.))); float f=loose(uv,h.x);
  if(uWhat>.5){ vec3 c=textureLod(uSrc,uv,log2(max(uSw/(uBase.x*exp2(L)),1.))).rgb; o=vec4(paint(c,h.y*.4),f); return; }
  vec3 p=vec3((uv-.5)*2.*vec2(uAspect,1.),relief(uv,lodOf(L))); float lay=uLay<1.5?0.:floor(h.z*uLay)/(uLay-1.)-.5; p.z+=lay*(.1+.75*f)*min(uDepthK+.25,1.2); p+=away(uv,f,h);
  o=vec4(p,full*k*mix(1.,.12+.75*h.y*h.y,smoothstep(.05,.8,f))); }`;

// 3 blocks. Only the three sides facing the camera are drawn, and nothing ever turns, so every outline stays square.
const HEAD = `#version 300 es
precision highp float; precision highp int; uniform sampler2D uC0,uC1; uniform mat4 uVP; uniform vec3 uEye,uFwd,uRight,uUp; uniform vec2 uBase; uniform float uL,uStart,uW,uAspect;
uint mixU(uint x){ x^=x>>16; x*=0x7feb352dU; x^=x>>15; x*=0x846ca68bU; x^=x>>16; return x; }
uniform float uSeed; float rnd(uint a,uint b){ return float(mixU(a*1664525U+mixU(b+uint(uSeed)*7919U)))/4294967296.; }
ivec2 tx(int i){ int w=int(uW); return ivec2(i%w,i/w); }`;
const VOX_VERT = `${HEAD}
uniform float uPass,uOpa,uShape; out vec2 vT; out vec3 vC,vN; out float vF,vZ,vA; out vec2 vS;
void main(){ int id=int(uStart)+gl_InstanceID; vec4 a=texelFetch(uC0,tx(id),0); gl_Position=vec4(2.,2.,2.,1.); vT=vS=vec2(0.); vC=vN=vec3(0.); vF=vZ=vA=0.; if(a.w<=0.) return;
  vec4 b=texelFetch(uC1,tx(id),0); uint u=uint(id); float h=rnd(u,41U), solid=step(h,mix(1.,uOpa,smoothstep(0.,.25,b.a))); if(abs(solid-(1.-uPass))>.5) return;
  float sh=uShape>.5?uShape:(rnd(u,42U)<.3?3.:rnd(u,42U)<.65?1.:2.); int face=gl_VertexID/6, k=gl_VertexID%6; if(sh>2.5&&face>0) return;
  vec2 q=k==0?vec2(0.):(k==1||k==3)?vec2(1.,0.):(k==2||k==4)?vec2(0.,1.):vec2(1.);
  vec3 s=vec3(a.w); s.z*=sh>1.5?.5+2.6*rnd(u,43U)*rnd(u,44U):1.; s.z*=mix(.35,1.,smoothstep(0.,.3,b.a)); vec3 p,n=vec3(0.); vec3 to=sign(uEye-a.xyz);
  if(sh>2.5&&b.a>.12){ p=a.xyz+(uRight*(q.x-.5)+uUp*(q.y-.5))*a.w; n=vec3(0.,0.,1.); }
  else { vec3 c; if(face==0){ c=vec3(q-.5,.5*to.z); n.z=1.; } else if(face==1){ c=vec3(.5*to.x,q.y-.5,q.x-.5); n.x=1.; } else { c=vec3(q.x-.5,.5*to.y,q.y-.5); n.y=1.; } p=a.xyz+c*s-vec3(0.,0.,s.z*.5); }
  int nx=int(uBase.x*exp2(uL)+.5); vec2 ij=vec2(float(gl_InstanceID%nx),float(gl_InstanceID/nx)); vT=(ij+(face==0?q:vec2(.5)))/(uBase*exp2(uL)); vS=(q-.5)*2.;
  vC=b.rgb; vF=b.a; vN=n; vZ=dot(p-uEye,uFwd); vA=.35+.65*h; gl_Position=uVP*vec4(p,1.); }`;
const VOX_FRAG = `#version 300 es
precision highp float; precision highp int; in vec2 vT,vS; in vec3 vC,vN; in float vF,vZ,vA; uniform float uMode,uFar,uPass,uEm,uKeep2; uniform sampler2D uSrc; out vec4 o;
void main(){ if(uMode>.5){ o=vec4(vec3(1.-clamp(vZ/uFar,0.,1.)),1.); return; }
  // a square in its place shows its own piece of the picture; the further away it is, the more it is one flat colour
  vec3 c=mix(vC,texture(uSrc,vT).rgb,(1.-smoothstep(.08,.55,vF))*vN.z*uKeep2); float l=dot(c,vec3(.299,.587,.114)); c*=vN.z+vN.x*.42+vN.y*.68; c+=c*uEm*smoothstep(.35,.95,l)*1.4;
  if(uPass<.5){ o=vec4(c,1.); return; }
  // a see-through one is a faint body with a slightly brighter rim
  vec2 e=(1.-abs(vS))/max(fwidth(vS),1e-4); float r=1.-clamp(min(e.x,e.y)-.4,0.,1.); o=vec4(c*(.16+.5*r)*vA,0.); }`;
// the picture, lying where it belongs, gone wherever its squares have left
const BASE_VERT = `#version 300 es
precision highp float; precision highp int; ${FIELD} uniform mat4 uVP; uniform vec2 uGrid; uniform vec3 uEye,uFwd; out vec2 vUv; out float vZ,vK;
void main(){ int q=gl_VertexID/6,k=gl_VertexID%6,nx=int(uGrid.x); vec2 o=k==0?vec2(0.):(k==1||k==3)?vec2(1.,0.):(k==2||k==4)?vec2(0.,1.):vec2(1.); vUv=(vec2(float(q%nx),float(q/nx))+o)/uGrid;
  vec3 p=vec3((vUv-.5)*2.*vec2(uAspect,1.),relief(vUv,3.)-.03); vK=(1.-smoothstep(.0,.35,loose(vUv,.5)))*textureLod(uDet,vUv,0.).a; vZ=dot(p-uEye,uFwd); gl_Position=uVP*vec4(p,1.); }`;
const BASE_FRAG = `#version 300 es
precision highp float; in vec2 vUv; in float vZ,vK; uniform sampler2D uSrc; uniform float uVis,uMode,uFar; out vec4 o; void main(){ if(uMode>.5){ if(vK*uVis<.4) discard; o=vec4(vec3(1.-clamp(vZ/uFar,0.,1.)),1.); return; } o=vec4(texture(uSrc,vUv).rgb*vK*uVis,0.); }`;
// loose points, from the parts that are coming away
const DOT_CORE = `vec4 dotAt(uint id,out vec3 col){ vec2 uv=r2(id); vec3 h=vec3(rnd(id,1U),rnd(id,2U),rnd(id,3U)); vec3 c=textureLod(uSrc,uv,0.).rgb; float l=dot(c,vec3(.299,.587,.114)); col=vec3(0.); if(h.y>.05+l*1.3) return vec4(0.); float f=loose(uv,h.x); if(f<.04||textureLod(uDet,uv,0.).a<.3) return vec4(0.);
  col=paint(c,h.z*.4);
  vec3 p=vec3((uv-.5)*2.*vec2(uAspect,1.),relief(uv,2.))+away(uv,f,mix(vec3(.5),h,.9))*(.7+.6*h.z); return vec4(p,smoothstep(.04,.3,f)*(1.-.45*smoothstep(.75,1.,f))); }`;
const DOT_VERT = `#version 300 es
precision highp float; precision highp int; ${FIELD} ${DOT_CORE} uniform mat4 uVP; uniform vec3 uEye,uFwd; uniform float uH,uRef,uPs; out vec4 vC; out float vZ;
void main(){ vec3 c; vec4 p=dotAt(uint(gl_VertexID),c); gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=1.; vC=vec4(0.); vZ=0.; if(p.w<=0.) return; vec4 q=uVP*vec4(p.xyz,1.); if(q.w<.04) return;
  float s=uPs*uH/1080.*clamp(uRef/q.w,.4,2.2)*(.6+.9*rnd(uint(gl_VertexID),9U)); vC=vec4(c*(1.+uEmit*.6),p.w*min(s*s,1.)); vZ=dot(p.xyz-uEye,uFwd); gl_PointSize=max(s,1.); gl_Position=q; }`;
const DOT_FRAG = `#version 300 es
precision highp float; in vec4 vC; in float vZ; uniform float uMode,uFar; out vec4 o; void main(){ if(uMode>.5){ o=vec4(vec3(1.-clamp(vZ/uFar,0.,1.)),1.); return; } o=vec4(vC.rgb*vC.a,0.); }`;

// 4 boxes (12 edges and 8 corner lights for each chosen square), measuring lines, numbers
const WIRE_VERT = `${HEAD}
uniform vec2 uVPs; uniform float uDens,uBox,uMeas,uRef,uKind; out vec4 vC; out vec2 vQ; out float vP; flat out int vK;
void main(){ int per=uKind<.5?20:3, id=int(uStart)+gl_InstanceID/per, e=gl_InstanceID%per; uint u=uint(id); gl_Position=vec4(2.,2.,2.,1.); vC=vec4(0.); vQ=vec2(0.); vP=1.; vK=0;
  float pick=rnd(u,uKind<.5?51U:52U); if(pick>uDens) return; vec4 a=texelFetch(uC0,tx(id),0); if(a.w<=0.) return; vec4 b=texelFetch(uC1,tx(id),0); float w=rnd(u,53U); vec3 A,Bp; float al;
  if(uKind<.5){ float g=uBox*(w<.14?3.4:w<.4?1.9:1.12); vec3 s=a.w*g*vec3(1.,mix(1.,.55+rnd(u,54U),step(w,.4)),.7+1.3*rnd(u,55U)); vec3 c=a.xyz-vec3(0.,0.,a.w*.3);
    if(e>=12){ int k=e-12; A=Bp=c+(vec3(float(k&1),float((k>>1)&1),float(k>>2))-.5)*s; vK=1; al=.85; }
    else { int ax=e/4,k=e%4; vec3 q=vec3(0.); int p1=(ax+1)%3,p2=(ax+2)%3; q[p1]=float(k&1)-.5; q[p2]=float(k>>1)-.5; A=q; Bp=q; A[ax]=-.5; Bp[ax]=.5; A=c+A*s; Bp=c+Bp*s; al=w<.4?.3:.5; }
    float m=max(b.r,max(b.g,b.b)); vC=vec4(mix(b.rgb/max(m,.2),vec3(1.),vK==1?.45:.2),al); }
  else { // from this square to another real one: straight across, straight up, or slanting
    int nx=int(uBase.x*exp2(uL)+.5), ny=int(uBase.y*exp2(uL)+.5), i=gl_InstanceID/per; ivec2 ij=ivec2(i%nx,i/nx); int far=1+int(rnd(u,56U)*float(nx)*.45); ivec2 d=e==0?ivec2(far,0):e==1?ivec2(0,-far):ivec2(far,far/2); if(rnd(u,57U+uint(e))>.6) return;
    ivec2 t=clamp(ij+d,ivec2(0),ivec2(nx-1,ny-1)); vec4 z=texelFetch(uC0,tx(int(uStart)+t.y*nx+t.x),0); if(z.w<=0.) return; A=a.xyz; Bp=z.xyz; if(e==0) Bp.y=A.y; else if(e==1) Bp.x=A.x; al=.42; vC=vec4(vec3(.92,.96,1.),al); }
  vec2 q=vec2(float(gl_VertexID&1),float(gl_VertexID>>1)); float un=(uVPs.y<uVPs.x?uVPs.y:uVPs.x)/1080.; vec4 ca=uVP*vec4(A,1.);
  if(vK==1){ if(ca.w<.05) return; float r=max(1.9*un*clamp(uRef/ca.w,.5,2.),.9); vP=r; vQ=q*2.-1.; ca.xy+=vQ*(r+1.)*2./uVPs*ca.w; vQ*=(r+1.)/r; gl_Position=ca; return; }
  vec4 cb=uVP*vec4(Bp,1.); float nr=.04; if(ca.w<nr&&cb.w<nr) return; if(ca.w<nr) ca=mix(ca,cb,(nr-ca.w)/(cb.w-ca.w)); else if(cb.w<nr) cb=mix(ca,cb,(nr-ca.w)/(cb.w-ca.w));
  vec2 sa=ca.xy/ca.w*uVPs*.5, sb=cb.xy/cb.w*uVPs*.5, d=sb-sa; float l=length(d); vec2 t=l>1e-3?d/l:vec2(1.,0.), n=vec2(-t.y,t.x); float wd=un*1.1; vC.a*=min(wd,1.); wd=max(wd,1.); vP=wd*.5+.75; vec4 c=q.x>.5?cb:ca; float s=q.y*2.-1.; c.xy+=n*s*vP*2./uVPs*c.w; vQ=vec2(q.x,s); gl_Position=c; }`;
const WIRE_FRAG = `#version 300 es
precision highp float; precision highp int; in vec4 vC; in vec2 vQ; in float vP; flat in int vK; uniform float uVis; out vec4 o; void main(){ float a=vK==1?1.-smoothstep(1.-1./vP,1.+1./vP,length(vQ)):clamp((1.-abs(vQ.y))*vP,0.,1.); o=vec4(vC.rgb*vC.a*a*uVis,0.); }`;
// The number is where the square lies in its block of eight, across or up, or how bright it is, as a share of one.
const NUM_VERT = `${HEAD}
uniform vec2 uVPs; uniform float uDens,uDig,uRef; uniform sampler2D uDet; out vec2 vQ; out float vA;
void main(){ int id=int(uStart)+gl_InstanceID/6, ch=gl_InstanceID%6; uint u=uint(id); gl_Position=vec4(2.,2.,2.,1.); vQ=vec2(0.); vA=0.; if(rnd(u,61U)>uDens||float(ch)>uDig+1.5) return;
  vec4 a=texelFetch(uC0,tx(id),0); if(a.w<=0.) return; int nx=int(uBase.x*exp2(uL)+.5), i=gl_InstanceID/6; ivec2 ij=ivec2(i%nx,i/nx); float r=rnd(u,62U); vec4 b=texelFetch(uC1,tx(id),0);
  float v=r<.4?float(ij.x%8)/8.:r<.75?float(ij.y%8)/8.:clamp(dot(b.rgb,vec3(.299,.587,.114)),0.,.9999); vec4 c=uVP*vec4(a.xyz+vec3(a.w*.5,a.w*.5,0.),1.); if(c.w<.08) return;
  int g=ch==0?48+int(v):ch==1?46:48+int(mod(floor(v*pow(10.,float(ch-1))+1e-3),10.)); g-=32; vec2 q=vec2(float(gl_VertexID&1),float(gl_VertexID>>1)); float un=(uVPs.y<uVPs.x?uVPs.y:uVPs.x)/1080., h=max(14.*un*clamp(uRef/c.w,.8,1.5),7.);
  vec2 at=floor((c.xy/c.w*.5+.5)*uVPs)+vec2(3.,2.)*un, p=at+vec2(float(ch)*h*.6,0.)+q*vec2(h*.6,h); vQ=(vec2(float(g%16),float(g/16))+vec2(q.x,1.-q.y))/vec2(16.,6.); vA=.55+.45*rnd(u,63U); gl_Position=vec4((p/uVPs*2.-1.)*c.w,c.z-.002*c.w,c.w); }`;
const NUM_FRAG = `#version 300 es
precision highp float; in vec2 vQ; in float vA; uniform sampler2D uA; out vec4 o; void main(){ o=vec4(vec3(texture(uA,vQ).r*vA),0.); }`;

// 5 the glow: only what is brighter than most, spread wide and laid on thin
const DOWN = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uT; uniform vec2 uPx; uniform float uCut; void main(){ vec3 s=vec3(0.); for(int y=0;y<2;y++) for(int x=0;x<2;x++) s+=texture(uT,vUv+(vec2(float(x),float(y))-.5)*uPx*2.).rgb*.25; o=vec4(s*(uCut>.5?smoothstep(.35,1.,max(s.r,max(s.g,s.b))):1.),1.); }`;
const FIN = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uT,uG1,uG2,uG3; uniform float uK; uniform vec3 uBg;
vec3 soft(sampler2D t){ vec2 p=1./vec2(textureSize(t,0)); vec3 s=vec3(0.); float w=0.; for(int y=-2;y<=2;y++) for(int x=-2;x<=2;x++){ float k=exp(-float(x*x+y*y)*.35); s+=texture(t,vUv+vec2(float(x),float(y))*p).rgb*k; w+=k; } return s/w; }
void main(){ vec3 c=uBg+texture(uT,vUv).rgb; if(uK>.001) c+=(soft(uG1)*.45+soft(uG2)*.35+soft(uG3)*.3)*uK; o=vec4(c,1.); }`;
const MAPS = `#version 300 es
precision highp float; precision highp int; in vec2 vUv; out vec4 o; ${FIELD} uniform vec2 uBase; uniform sampler2D uC0,uC1; uniform float uW,uDmax,uWhat;
void main(){ if(uWhat>.5){ o=vec4(vec3(loose(vUv,.5)),1.); return; } // the square that has this spot, its colour by how small it is, and its outline
  float best=0.,lv=0.,h=0.; vec2 q=vec2(0.); int start=0; for(int i=0;i<9;i++){ if(float(i)>uDmax) break; vec2 n=uBase*exp2(float(i)); ivec2 ij=ivec2(vUv*n); int id=start+ij.y*int(n.x+.5)+ij.x; float full=2.*uAspect/n.x; float s=texelFetch(uC0,ivec2(id%int(uW),id/int(uW)),0).w/full; if(s>best){ best=s; lv=float(i); q=fract(vUv*n); h=h31(vec3(vec2(ij),lv)); } start+=int(n.x*n.y+.5); }
  vec2 e=min(q,1.-q)/max(fwidth(q),1e-4); float r=1.-clamp(min(e.x,e.y)-.5,0.,1.); vec3 c=vec3(lv/max(uDmax,1.))*(.75+.25*h); o=vec4(mix(c,vec3(1.),r*.6),1.); }`;
const DOTMAP = `#version 300 es
precision highp float; precision highp int; in vec2 vUv; out vec4 o; ${FIELD} ${DOT_CORE} uniform float uW,uWhat; void main(){ vec3 c; vec4 p=dotAt(uint(int(gl_FragCoord.y)*int(uW)+int(gl_FragCoord.x)),c); o=uWhat>.5?vec4(c,1.):p; }`;

const DEG = Math.PI / 180;
const h1 = (a, b) => {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return v - Math.floor(v);
};
VBLOOM_NODES.push({
  type: 'vectorbloom',
  label: 'Vector Bloom',
  cat: 'd3',
  shelf: 'voxelimg',
  inputs: 7,
  inputNames: ['picture', 'depth', 'where it breaks', 'mask', 'colour map', 'sound', 'control'],
  sigIn: [5, 6],
  outPorts: ['picture', 'blocks', 'points', 'depth', 'subdivision', 'coordinates', 'broken parts'],
  depth: true,
  desc: 'Takes any picture or video apart into squares, blocks and points floating in black space, small where there is detail and large where there is none, and puts it back together exactly. Fine boxes, measuring lines and numbers are drawn round real pieces. Every part changes at its own pace, with a burst now and then. Wire a signal into sound or control to break it up in time. The dots on the right give its blocks and points (for the 3D nodes), depth, subdivision, coordinates and the broken parts.',
  params: [
    G('Subdivision'),
    R('count', 'Voxel count', 1000, 250000, 90000, 1000),
    R('vmin', 'Minimum voxel size', 0.004, 0.2, 0.012, 0.001),
    R('vmax', 'Maximum voxel size', 0.05, 1, 0.3),
    R('levels', 'Subdivision depth', 1, 8, 6, 1),
    R('sens', 'Detail sensitivity', 0, 3, 1),
    R('res', 'Sampling resolution', 64, 1024, 384, 16),
    S('shape', 'Pieces', ['A mix', 'Cubes', 'Long blocks', 'Flat squares'], 0),
    S('quality', 'Detail', ['Automatic (follows your device)', 'Always full', 'Light'], 0),
    G('Depth'),
    R('depth', 'Depth strength', 0, 3, 0.55),
    R('layers', 'Depth layers', 1, 12, 5, 1),
    G('Breaking up'),
    R('frag', 'Fragmentation', 0, 1, 0.56),
    R('recon', 'Reconstruction', 0, 1, 0.35),
    R('cluster', 'Cluster size', 0.05, 1.5, 0.42),
    R('scatter', 'Scatter distance', 0, 3, 0.95),
    R('dir', 'Scatter direction', -180, 180, 62, 1, '°'),
    R('drift', 'Particle drift', 0, 3, 1),
    R('bursts', 'Sudden bursts', 0, 1, 0.55),
    R('nscale', 'Noise scale', 0.2, 6, 1.6),
    R('speed', 'Animation speed', 0, 4, 1),
    G('What is drawn'),
    R('orig', 'Original image visibility', 0, 1, 0.22),
    R('opacity', 'Voxel opacity', 0, 1, 0.5),
    R('dots', 'Loose points', 0, 300000, 90000, 1000),
    R('dsize', 'Size of the points', 0.5, 6, 1.5, 0.1),
    R('wire', 'Wireframe density', 0, 1, 0.3),
    R('boxscale', 'Bounding box scale', 0.5, 4, 1.15),
    R('boxvis', 'Bounding box visibility', 0, 1, 0.8),
    R('labels', 'Coordinate label density', 0, 1, 0.35),
    R('digits', 'Decimal precision', 1, 4, 3, 1),
    R('lines', 'Tracking line opacity', 0, 1, 0.4),
    G('Colour and light'),
    R('keep', 'Colour preservation', 0, 1, 1),
    R('emit', 'Emission strength', 0, 2, 0.35),
    R('bloom', 'Bloom', 0, 1, 0.18),
    C('bg', 'Background colour', '#000000'),
    G('Camera'),
    R('orbit', 'Camera orbit', -60, 60, 4, 0.5, '°/s'),
    R('sweep', 'Swing instead of going round', 0, 90, 24, 1, '°'),
    R('yaw', 'Starting angle', -180, 180, 0, 1, '°'),
    R('elev', 'Camera elevation', -89, 89, 6, 1, '°'),
    R('fov', 'Camera perspective', 10, 110, 42, 1, '°'),
    R('dist', 'Camera distance', 0.3, 10, 3.2),
    R('touch', 'Finger turns it', 0, 2, 1),
    G('Signals'),
    R('audio', 'How much the sound does', 0, 2, 1),
    S('extto', 'Control moves', ['Fragmentation', 'Reconstruction', 'Scatter distance', 'Subdivision', 'Camera turn', 'Emission'], 0),
    R('extamt', 'How far', -2, 2, 1),
    R('seed', 'Random seed', 0, 999, 11, 1),
  ],
  presets: [
    {
      n: 'Botanical spectrum',
      p: { keep: 0.12, emit: 0.6, bloom: 0.28, frag: 0.55, orig: 0.12, wire: 0.4 },
    },
    { n: 'Barely holding', p: { frag: 0.3, scatter: 0.4, orig: 0.45, opacity: 0.8, wire: 0.16, labels: 0.15, lines: 0.25, recon: 0.2 } },
    {
      n: 'Blown apart',
      p: { frag: 0.9, recon: 0.1, scatter: 1.5, cluster: 0.6, orig: 0.05, dots: 180000, wire: 0.45, fov: 62, dist: 2.6 },
    },
    {
      n: 'Archive scan',
      p: { shape: 3, frag: 0.42, layers: 9, depth: 0.9, wire: 0.6, boxvis: 0.8, labels: 0.7, lines: 0.75, opacity: 0.35, sweep: 40 },
    },
    {
      n: 'Big blocks',
      p: { shape: 1, vmax: 0.5, levels: 4, vmin: 0.03, depth: 1.1, opacity: 0.95, orig: 0, frag: 0.35, dots: 20000, labels: 0.1 },
    },
    { n: 'Only points and lines', p: { opacity: 0, orig: 0, frag: 0.8, dots: 260000, dsize: 1.2, wire: 0.5, lines: 0.6, keep: 0.7 } },
  ],
  dispose(st, e) {
    dropKept(st, e);
  },
  render(c) {
    const e = c.eng,
      gl = e.gl,
      s = c.state,
      out = c.out,
      P = { ...c.P },
      asp = c.aspect,
      dt = Math.max(0, Math.min(0.1, c.t - (s.t0 ?? c.t)));
    s.t0 = c.t;
    const snd = (c.sig(5) ?? 0) * P.audio,
      hit = snd > (s.snd || 0) + 0.18;
    s.snd = Math.max(snd, (s.snd || 0) * Math.exp(-dt * 4));
    const x = (c.sig(6) ?? 0) * P.extamt,
      c01 = v => Math.max(0, Math.min(1, v));
    let turnBy = 0;
    if (P.extto === 0) P.frag = c01(P.frag + x);
    else if (P.extto === 1) P.recon = c01(P.recon + x);
    else if (P.extto === 2) P.scatter = Math.max(0, P.scatter + x);
    else if (P.extto === 3) P.sens = Math.max(0, P.sens + x);
    else if (P.extto === 4) turnBy = x * 180;
    else P.emit = Math.max(0, P.emit + x);
    P.frag = c01(P.frag + s.snd * 0.3);
    P.emit += s.snd * 0.5;
    s.clock = s.clock === undefined ? c.t * P.speed : s.clock + dt * P.speed;
    const T = s.clock,
      q = quality(c, P.quality | 0);

    // 1 the source with every smaller size of it, so a big square takes the true average colour of what it covers
    const sw = Math.min(1280, Math.max(64, c.ins[0]?.w || 640)),
      sh = Math.max(8, Math.round((sw * (c.ins[0]?.h || 360)) / (c.ins[0]?.w || 640))),
      src = keep(c, 'src', sw, sh, { eightBit: true });
    e.pass('vbloom:copy', COPY, src, {}, { uT: c.ins[0]?.tex || e.black });
    e.filter(src, 2);
    const w = Math.max(16, Math.round(Math.min(P.res, asp >= 1 ? 1024 : 1024 * asp))),
      h = Math.max(16, Math.round(w / asp)),
      ana = analyse(c, src.tex, c.ins[1]?.tex, w, h, dt),
      det = keep(c, 'det', w, h);
    e.pass(
      'vbloom:detail',
      DETAIL,
      det,
      { uPx: [1 / w, 1 / h], uHasMask: c.ins[3] ? 1 : 0, uHasD: c.ins[1] ? 1 : 0 },
      { uAna: ana.tex, uS: src.tex, uMask: c.ins[3]?.tex || e.black },
    );
    e.filter(det, 2);

    // 2 the tree: how many squares across at the top, how many times they may split, and how many of the last lot fit
    const bx = Math.max(1, Math.round((2 * asp) / P.vmax)),
      by = Math.max(1, Math.round(bx / asp)),
      n0 = bx * by,
      budget = Math.max(n0, P.count * q),
      sum = l => (n0 * (4 ** (l + 1) - 1)) / 3,
      deep = Math.min(P.levels, Math.max(0, Math.ceil(Math.log2((2 * asp) / bx / P.vmin) - 0.01)), 8);
    let D = 0;
    while (D < deep && sum(D) < budget && sum(D + 1) < 600000) D++;
    const share = D ? c01((budget - sum(D - 1)) / (sum(D) - sum(D - 1))) : 1,
      total = sum(D),
      cw = 512,
      ch = Math.ceil(total / cw);
    const C0 = keep(c, 'c0', cw, ch, { f32: true }),
      C1 = keep(c, 'c1', cw, ch);
    // a burst: somewhere, all at once, then back slowly. One every few seconds, and one on each hit of the sound
    s.bu ||= [];
    const every = 5.5,
      bn = Math.floor(T / every);
    if (s.bn !== undefined && bn !== s.bn && P.bursts > 0) s.bu.push({ at: T, k: bn });
    s.bn = bn;
    if (hit && P.audio > 0) s.bu.push({ at: T, k: Math.floor(T * 10) });
    s.bu = s.bu.filter(b => T - b.at < 5 && T >= b.at).slice(-3);
    const bv = i => {
      const b = s.bu[i];
      if (!b) return [0, 0, 1, 0];
      const a = T - b.at;
      return [
        0.2 + 0.6 * h1(b.k, 1),
        0.2 + 0.6 * h1(b.k, 2),
        0.25 + 0.35 * h1(b.k, 3),
        Math.min(1, a / 0.35) * Math.exp(-Math.max(0, a - 0.5) * 0.9) * Math.max(P.bursts, s.snd ? 0.7 : 0),
      ];
    };
    const field = {
        uSeed: P.seed,
        uAspect: asp,
        uT: T,
        uFrag: P.frag,
        uRecon: P.recon,
        uClus: P.cluster,
        uScat: P.scatter,
        uDirA: P.dir * DEG,
        uDrift: P.drift,
        uNs: P.nscale,
        uDepthK: P.depth,
        uLay: P.layers,
        uHasFm: c.ins[2] ? 1 : 0,
        uHasCm: c.ins[4] ? 1 : 0,
        uKeep: P.keep,
        uEmit: P.emit,
        uDw: w,
        uSw: sw,
        uB0: bv(0),
        uB1: bv(1),
        uB2: bv(2),
      },
      ftex = { uDet: det.tex, uSrc: src.tex, uFm: c.ins[2]?.tex || e.black, uCm: c.ins[4]?.tex || e.black };
    const cu = { ...field, uBase: [bx, by], uW: cw, uTotal: total, uDmax: D, uShare: share, uSens: P.sens, uMinL: 0 };
    e.pass('vbloom:cells', CELLS, C0, { ...cu, uWhat: 0 }, ftex);
    e.pass('vbloom:cells', CELLS, C1, { ...cu, uWhat: 1 }, ftex);

    const o = dragOrbit(c, P, { turn: 1.6, minZoom: 0.25, maxZoom: 6 }),
      ang = P.sweep > 0 ? P.sweep * Math.sin((c.t * P.orbit * DEG * 60) / Math.max(P.sweep, 1)) : c.t * P.orbit,
      dist = P.dist / o.zm,
      cam = orbitCam({
        yaw: (P.yaw + ang + turnBy) * DEG + o.dy,
        pitch: P.elev * DEG + o.dp + Math.sin(c.t * 0.17) * 0.06,
        dist,
        fov: P.fov * DEG,
        aspect: asp,
      });
    const common = {
        uEye: cam.eye,
        uFwd: cam.fwd,
        uRight: cam.right,
        uUp: cam.up,
        uBase: [bx, by],
        uW: cw,
        uAspect: asp,
        uSeed: P.seed,
        uFar: dist + 2.5,
        uRef: dist,
      },
      ctex = { uC0: C0.tex, uC1: C1.tex };
    const startOf = l => (l ? sum(l - 1) : 0),
      countOf = l => n0 * 4 ** l;
    const prog = (key, vert, frag) => {
      const p = e.program('vbloom:' + key, { vert, frag });
      if (!p) c.fail();
      else {
        gl.useProgram(p.prog);
        setMat(e, p, 'uVP', cam.VP);
      }
      return p;
    };
    const lv = p => (l, extra) => {
      gl.uniform1f(e.loc(p, 'uL'), l);
      gl.uniform1f(e.loc(p, 'uStart'), startOf(l));
      for (const k in extra) gl.uniform1f(e.loc(p, k), extra[k]);
    };
    const nd = Math.round(P.dots * q);
    const world = (to, mode) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo);
      gl.viewport(0, 0, to.w, to.h);
      gl.disable(gl.SCISSOR_TEST);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.clearDepth(1);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      const vp = prog('vox', VOX_VERT, VOX_FRAG);
      if (!vp) return;
      const vox = pass => {
        gl.useProgram(vp.prog);
        e.setUniforms(
          vp,
          { ...common, uPass: pass, uOpa: P.opacity, uShape: P.shape, uMode: mode, uEm: P.emit, uKeep2: P.keep * (c.ins[4] ? 0 : 1) },
          { ...ctex, uSrc: src.tex },
        );
        const set = lv(vp);
        for (let l = 0; l <= D; l++) {
          set(l);
          // the smallest are only ever seen from the front, and there are most of those
          gl.drawArraysInstanced(gl.TRIANGLES, 0, l > 4 ? 6 : 18, countOf(l));
        }
      };
      if (P.opacity > 0) vox(0);
      const light = () => {
        if (mode) return;
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.depthMask(false);
      };
      light();
      if (P.orig > 0) {
        const bp = prog('base', BASE_VERT, BASE_FRAG),
          gx = 96,
          gy = Math.max(2, Math.round(gx / asp));
        if (!bp) return;
        e.setUniforms(bp, { ...field, ...common, uGrid: [gx, gy], uVis: P.orig, uMode: mode }, ftex);
        gl.drawArrays(gl.TRIANGLES, 0, gx * gy * 6);
      }
      if (!mode && P.opacity > 0 && P.opacity < 1) vox(1);
      if (nd > 0) {
        const dp = prog('dots', DOT_VERT, DOT_FRAG);
        if (!dp) return;
        e.setUniforms(dp, { ...field, ...common, uH: Math.min(to.h, to.w * 1.2), uPs: P.dsize, uMode: mode }, ftex);
        gl.drawArrays(gl.POINTS, 0, nd);
      }
      if (!mode) {
        const wp = prog('wire', WIRE_VERT, WIRE_FRAG),
          top = Math.min(D, 3);
        if (!wp) return;
        e.setUniforms(wp, { ...common, uVPs: [to.w, to.h], uBox: P.boxscale }, ctex);
        const set = lv(wp);
        for (let l = 0; l <= top; l++) {
          // few enough of each size that they stay sparse
          const many = m => Math.min(1, m / countOf(l));
          if (P.wire > 0 && P.boxvis > 0) {
            set(l, { uKind: 0, uDens: P.wire * many(60 + 60 * l), uVis: P.boxvis });
            gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, countOf(l) * 20);
          }
          if (P.lines > 0) {
            set(l, { uKind: 1, uDens: many(22 + 10 * l), uVis: P.lines });
            gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, countOf(l) * 3);
          }
        }
        if (P.labels > 0) {
          const np = prog('num', NUM_VERT, NUM_FRAG);
          if (!np) return;
          e.setUniforms(np, { ...common, uVPs: [to.w, to.h], uDig: P.digits }, { ...ctex, uDet: det.tex, uA: glyphs(gl) });
          const nset = lv(np);
          for (let l = 1; l <= Math.min(D, 3); l++) {
            nset(l, { uDens: P.labels * Math.min(1, 150 / countOf(l)) });
            gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, countOf(l) * 6);
          }
        }
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
    };
    const col = keep(c, 'col', out.w, out.h, { depth: true });
    world(col, 0);

    // 5
    const g = [2, 4, 8].map((k, i) => keep(c, 'g' + i, Math.max(2, Math.round(out.w / k / 2)), Math.max(2, Math.round(out.h / k / 2))));
    if (P.bloom > 0.001)
      g.forEach((r, i) => {
        const from = i ? g[i - 1] : col;
        e.pass('vbloom:down', DOWN, r, { uPx: [1 / from.w, 1 / from.h], uCut: i ? 0 : 1 }, { uT: from.tex });
      });
    e.pass('vbloom:fin', FIN, out, { uK: P.bloom * 1.6, uBg: hexRGB(P.bg) }, { uT: col.tex, uG1: g[0].tex, uG2: g[1].tex, uG3: g[2].tex });

    // the other outputs, only those something is wired to
    const map = (name, what) => {
      const r = keep(c, name, out.w, out.h);
      e.pass('vbloom:maps', MAPS, r, { ...field, uBase: [bx, by], uW: cw, uDmax: D, uWhat: what }, { ...ftex, ...ctex });
      return r;
    };
    let blocks, pts, dep, xyz;
    if (c.wants(1)) {
      // the squares of the first few sizes as real blocks, in their own colours
      let l = 0;
      while (l < D && sum(l + 1) < 24000) l++;
      const n = sum(l),
        rows = Math.ceil(n / cw),
        a = readFloats(c, { ...C0, h: rows }),
        k = readFloats(c, { ...C1, h: rows });
      blocks = bitScene(s, n, i => [a[i * 4], a[i * 4 + 1], a[i * 4 + 2], a[i * 4 + 3] * 0.96], k);
    }
    if (c.wants(2)) {
      const a = keep(c, 'd0', 96, 96),
        b = keep(c, 'd1', 96, 96);
      e.pass('vbloom:dotmap', DOTMAP, a, { ...field, uW: 96, uWhat: 0 }, ftex);
      e.pass('vbloom:dotmap', DOTMAP, b, { ...field, uW: 96, uWhat: 1 }, ftex);
      const A = readFloats(c, a);
      pts = bitScene(s, 96 * 96, i => [A[i * 4], A[i * 4 + 1], A[i * 4 + 2], A[i * 4 + 3] * 0.014 * P.dsize], readFloats(c, b));
    }
    if (c.wants(3)) {
      dep = keep(c, 'dep', out.w, out.h, { depth: true });
      world(dep, 1);
    }
    if (c.wants(5)) {
      // where every square is, one pixel each: across, up and forward, each as a share of the space
      xyz = keep(c, 'xyz', cw, ch);
      e.pass('vbloom:xyz', XYZ, xyz, { uAspect: asp }, { uT: C0.tex });
      e.filter(xyz, 1);
    }
    setPorts(c, [blocks, pts, dep, c.wants(4) && map('sub', 0), xyz, c.wants(6) && map('brk', 1)]);
  },
});
const XYZ = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uT; uniform float uAspect; void main(){ vec4 a=texture(uT,vUv); o=a.w<=0.?vec4(0.,0.,0.,1.):vec4(clamp(a.xyz/vec3(uAspect,1.,1.)*.4+.5,0.,1.),1.); }`;
