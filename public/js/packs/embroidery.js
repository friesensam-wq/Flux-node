// Spectral Embroidery: a picture or video sewn out of light. Fine grains, short stitches that follow every contour,
// long threads from the bright edges, a few loose motes, and what they leave behind as they move. One node; in order:
//   1 analysis: brightness, contrast, edges, depth
//   2 the direction field: which way the picture runs at each spot, from gradients at three sizes, smoothed without
//     running across edges
//   3 movement in the video (optical flow), and where there has been movement lately
//   4 the particles themselves, moved by the graphics card: pushed by flowing noise and by the video, and each pulled
//     back by a spring to the spot of the picture it came from
//   5 the four drawn layers, then the fifth, the trails, which feed back into themselves
//   6 followed points, a few regions and a frame, all thin and quiet
import { R, S, C, B, G, hexRGB } from '../kit.js';
import { dragOrbit } from '../touch.js';
import { setMat } from '../r3d.js';
import {
  keep,
  dropKept,
  setPorts,
  orbitCam,
  NOISE,
  analyse,
  quality,
  readFloats,
  bitScene,
  Tracker,
  Marks,
  dataPic,
  NDC,
} from '../fields.js';

export const SEW_NODES = [];
const SW = 1024; // the particles' own picture is this wide, one pixel each

// ---------------------------------------------------------------- 2 the direction field
// The structure tensor of all three colours at three sizes: xx, yy, xy, and how strong
const TENSOR = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uS; uniform vec2 uPx;
vec3 g3(vec2 e){ vec3 x=texture(uS,vUv+vec2(e.x,0.)).rgb-texture(uS,vUv-vec2(e.x,0.)).rgb+.5*(texture(uS,vUv+e).rgb-texture(uS,vUv+vec2(-e.x,e.y)).rgb+texture(uS,vUv+vec2(e.x,-e.y)).rgb-texture(uS,vUv-e).rgb);
  vec3 y=texture(uS,vUv+vec2(0.,e.y)).rgb-texture(uS,vUv-vec2(0.,e.y)).rgb+.5*(texture(uS,vUv+e).rgb-texture(uS,vUv+vec2(e.x,-e.y)).rgb+texture(uS,vUv+vec2(-e.x,e.y)).rgb-texture(uS,vUv-e).rgb); return vec3(dot(x,x),dot(y,y),dot(x,y)); }
void main(){ vec3 t=g3(uPx)+g3(uPx*2.5)*.7+g3(uPx*6.)*.45; o=vec4(t,t.x+t.y); }`;
// one direction of a blur that takes less from spots much weaker than itself, so edges keep their own direction
const SMOOTH = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uT; uniform vec2 uStep; uniform float uFirst;
void main(){ vec4 c=texture(uT,vUv); float cs=sqrt(c.w); vec4 s=vec4(0.); float w=0.; for(int i=-5;i<=5;i++){ vec4 v=texture(uT,vUv+uStep*float(i)); float k=exp(-float(i*i)*.09)*(.15+smoothstep(0.,cs+.02,sqrt(v.w))); s+=v*k; w+=k; } o=s/w; }`;
// the way it runs (along the contour), how sure that is, and how strong the edge
const ORIENT = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uT,uVec; uniform float uTurn,uHasVec,uSens;
void main(){ vec4 t=texture(uT,vUv); float d=sqrt((t.x-t.y)*(t.x-t.y)+4.*t.z*t.z), a=.5*atan(2.*t.z,t.x-t.y)+1.5707963+uTurn; float co=t.w>1e-5?d/t.w:0.; vec2 v=vec2(cos(a),sin(a));
  if(uHasVec>.5){ vec2 f=(texture(uVec,vUv).rg-.5)*2.; float l=length(f); v=l>.04?normalize(mix(v*sign(dot(v,f)+1e-5),f/l,min(l*2.,1.))):v; co=max(co,min(l*2.,1.)); }
  o=vec4(v,co*smoothstep(0.,.02,t.w*uSens),clamp(sqrt(t.w)*uSens*.55,0.,1.)); }`;
// ---------------------------------------------------------------- 3 movement: how far each patch has gone since the last picture
const FLOW = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uA,uB,uPrev,uIn; uniform vec2 uPx; uniform float uAspect,uHasIn,uKeep,uSens,uFade,uNew;
float A(vec2 u){ return texture(uA,u).r; } float B(vec2 u){ return texture(uB,u).r; }
void main(){ vec4 p=texture(uPrev,vUv); vec2 f=vec2(0.);
  if(uHasIn>.5){ f=(texture(uIn,vUv).rg-.5)*2.; if(length(f)<.03) f=vec2(0.); }
  else if(uNew>.5){ float xx=0.,yy=0.,xy=0.,xt=0.,yt=0.; for(int j=-2;j<=2;j++) for(int i=-2;i<=2;i++){ vec2 u=vUv+vec2(float(i),float(j))*uPx*1.5; float x=(A(u+vec2(uPx.x,0.))-A(u-vec2(uPx.x,0.))+B(u+vec2(uPx.x,0.))-B(u-vec2(uPx.x,0.)))*.25, y=(A(u+vec2(0.,uPx.y))-A(u-vec2(0.,uPx.y))+B(u+vec2(0.,uPx.y))-B(u-vec2(0.,uPx.y)))*.25, t=A(u)-B(u); xx+=x*x; yy+=y*y; xy+=x*y; xt+=x*t; yt+=y*t; }
    float reg=.0012; xx+=reg; yy+=reg; float det=xx*yy-xy*xy; f=-vec2(yy*xt-xy*yt,xx*yt-xy*xt)/det; f*=smoothstep(.0004,.003,abs(xt)+abs(yt)); f=clamp(f,-4.,4.)*uPx*vec2(uAspect,1.)*60.; f/=max(1.,length(f)); }
  else { o=vec4(p.xy,p.z*uFade,1.); return; }
  f=mix(f,p.xy,uKeep); o=vec4(f,max(p.z*uFade,clamp(length(f)*uSens*3.,0.,1.)),1.); }`;
// ---------------------------------------------------------------- 4 the particles
const HOME = `uniform float uSeed; ${NOISE}
uniform float uAspect,uT; vec2 homeOf(int id){ return r2(uint(id)); } vec2 toUv(vec2 w){ return w/vec2(uAspect,1.)*.5+.5; } vec2 toW(vec2 u){ return (u-.5)*2.*vec2(uAspect,1.); }
vec2 curl(vec2 p,float t){ float e=.04; float a=n3(vec3(p+vec2(0.,e),t)),b=n3(vec3(p-vec2(0.,e),t)),c=n3(vec3(p+vec2(e,0.),t)),d=n3(vec3(p-vec2(e,0.),t)); return vec2(a-b,d-c)/(2.*e); }`;
const SIM = `#version 300 es
precision highp float; precision highp int; out vec4 o; in vec2 vUv; ${HOME}
uniform sampler2D uSt,uOri,uFlow,uNo; uniform float uDt,uCurl,uFreq,uTurb,uDisp,uSpring,uDamp,uRecon,uFlowK,uCoh,uHasNo,uReset;
void main(){ ivec2 px=ivec2(gl_FragCoord.xy); int id=px.y*${SW}+px.x; if(uReset>.5){ o=vec4(0.); return; } vec4 s=texelFetch(uSt,px,0); vec2 h=homeOf(id), w=toW(h)+s.xy, u=toUv(w); vec4 d=texture(uOri,u);
  float nt=uHasNo>.5?texture(uNo,fract(h*2.+vec2(uT*.02,0.))).r-.5:0.; vec2 q=w*uFreq; q+=(vec2(n3(vec3(q*.7,uT*.13)),n3(vec3(q*.7+9.,uT*.13)))-.5)*uTurb*1.6+nt; vec2 c=curl(q,uT*.22)+curl(q*2.3+5.,uT*.35)*.45*uTurb;
  // the noise says how hard and which way along; the picture says along what
  vec2 f=mix(c,d.xy*dot(d.xy,c)*1.3,uCoh*d.z*.85);
  // waves of loosening cross the picture; between them everything is drawn back into place
  float wave=smoothstep(.38,.72,n3(vec3(h*vec2(uAspect,1.)*1.7,uT*.17+3.))); vec2 m=texture(uFlow,u).xy;
  float r=rnd(uint(id),31U); vec2 a=f*uCurl*uDisp*14.*(.16+1.3*wave)*(.45+1.1*r)+m*uFlowK*uDisp*90.; a-=s.xy*(2.5+26.*uSpring*uSpring)*(.35+uRecon)*(1.2-.8*wave); a-=s.zw*(.8+7.*uDamp);
  vec2 v=s.zw+a*uDt; vec2 p=s.xy+v*uDt; float far=uDisp*4.+.02, pl=length(p); if(pl>far){ p*=far/pl; v*=.6; } o=vec4(p,v); }`;
// ---------------------------------------------------------------- 5 drawing them
const LOOK = `uniform sampler2D uSt,uOri,uSrc,uAna,uMask,uFlow; uniform mat4 uVP; uniform vec2 uVPs; uniform float uFray,uHasMask,uSep,uRelief,uSat,uRom,uHi,uOpa,uN0,uSens; uniform vec4 uDust;
vec3 ROM(int i){ return i==0?vec3(.10,.09,.10):i==1?vec3(.33,.06,.13):i==2?vec3(.62,.33,.24):i==3?vec3(.78,.47,.50):i==4?vec3(.95,.60,.53):i==5?vec3(1.,.77,.63):i==6?vec3(.95,.86,.70):vec3(1.,.97,.90); }
vec3 tone(vec3 c,float r){ float l=dot(c,vec3(.299,.587,.114)); c=max(mix(vec3(l),c,uSat),0.); if(uRom>0.){ float t=clamp(pow(l,.85)*6.4+(c.r-c.b)*2.+(r-.5)*1.2,0.,6.99); int i=int(t); vec3 k=mix(ROM(i),ROM(i+1),fract(t)); k*=(.04+.96*l)/max(dot(k,vec3(.299,.587,.114)),.08); c=mix(c,min(k,1.05),uRom); } return c*(.86+.28*r)*(1.+uHi*smoothstep(.62,1.,l)); }
float zAt(vec2 u){ return (textureLod(uAna,u,0.).a-.45)*uRelief; }
// the border of the picture frays: the nearer to it, the fewer threads, in uneven tufts
float maskAt(vec2 u){ float m=uHasMask>.5?smoothstep(.05,.6,dot(textureLod(uMask,u,0.).rgb,vec3(1./3.))):1.; if(uFray<=0.) return m; vec2 b=min(u,1.-u)*vec2(uAspect,1.); float d=min(b.x,b.y), n=n3(vec3(u*vec2(uAspect,1.)*9.,2.)); return m*smoothstep(0.,uFray*(.05+.22*n*n),d); }
vec4 st(int id){ return texelFetch(uSt,ivec2(id%${SW},id/${SW}),0); }`;
const DOT_VERT = `#version 300 es
precision highp float; precision highp int; ${HOME} ${LOOK} uniform float uPx1,uFloat; out vec4 vC; out float vR;
void main(){ int id=gl_VertexID+int(uN0); uint u=uint(id); vec2 h=homeOf(id); vec4 s=st(id); gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=1.; vC=vec4(0.); vR=1.; float m=maskAt(h); if(m<=rnd(u,1U)) return;
  vec3 src=textureLod(uSrc,h,0.).rgb; float l=dot(src,vec3(.299,.587,.114)), r=rnd(u,2U), r3=rnd(u,3U); vec2 w=toW(h)+s.xy; float z=zAt(h), a=uOpa*(.22+.85*smoothstep(0.,.45,l)), sz=uPx1*(.7+.6*r3);
  if(uFloat>.5){ // motes: let go of the brighter parts, drift off, and fade before they are anywhere
    if(r3>.15+l*1.2) return; float ph=fract(uT*(.05+.07*r)+rnd(u,4U)); vec2 c=curl(w*1.3+r*3.,uT*.1); w+=(c*.22+vec2((r-.5)*.12,.10+.2*r))*ph*(.6+uSep); z+=.1+ph*(.25+.5*r)*(.4+uSep); a=uOpa*sin(3.14159*ph)*.9; sz=uPx1*(.5+1.3*r*r); }
  vec4 q=uVP*vec4(w,z,1.); if(q.w<.05) return; float cov=min(sz*sz,1.); vC=vec4(tone(src,r),a*cov); vR=max(sz,1.); gl_PointSize=vR+(vR>1.5?1.:0.); gl_Position=q; }`;
const DOT_FRAG = `#version 300 es
precision highp float; in vec4 vC; in float vR; uniform float uAdd; out vec4 o; void main(){ float a=vC.a; if(vR>1.5) a*=clamp(vR*.5+.5-length(gl_PointCoord-.5)*(vR+1.),0.,1.); if(a<.003) discard; o=vec4(vC.rgb*a,a*(1.-uAdd)); }`;
// A stitch is a ribbon that finds its own way: from its middle it steps along the direction field, so it bends where the
// picture bends. It is widest in the middle and runs out to nothing at both ends.
const THREAD_VERT = `#version 300 es
precision highp float; precision highp int; ${HOME} ${LOOK} uniform float uLong,uSeg,uLen,uWid,uBend,uTaper,uCoh,uLift,uGrad; out vec4 vC; out vec2 vQ; out float vP;
vec2 way(vec2 w,vec2 last){ vec2 d=textureLod(uOri,toUv(w),0.).xy; return dot(d,last)<0.?-d:d; }
void main(){ int id=gl_InstanceID+int(uN0); uint u=uint(id); vec2 h=homeOf(id); gl_Position=vec4(2.,2.,2.,1.); vC=vec4(0.); vQ=vec2(0.); vP=1.; float m=maskAt(h); if(m<=rnd(u,1U)) return;
  vec4 s=st(id), d=textureLod(uOri,h,0.); vec3 src=textureLod(uSrc,h,0.).rgb; float l=dot(src,vec3(.299,.587,.114)), r=rnd(u,2U), r3=rnd(u,3U);
  // short ones everywhere the picture has some direction, long ones only out of bright edges
  float want=uLong>.5?smoothstep(.12,.6,d.w)*smoothstep(.16,.6,l)*1.2:.14+d.w*1.1*uGrad+d.z*.4*uGrad; if(r3>want) return;
  vec2 w=toW(h)+s.xy; float an=(rnd(u,5U)-.5)*3.14159*(1.-uCoh*(.35+.65*d.z)); vec2 dir=mat2(cos(an),sin(an),-sin(an),cos(an))*d.xy; if(r<.5) dir=-dir; if(dot(s.zw,s.zw)>1e-4) dir*=dot(dir,s.zw)<0.?-1.:1.;
  float sp=length(s.zw), len=uLen*(.35+1.1*r*r)*(1.+min(sp*3.,1.2)); int k=gl_VertexID/2; float side=float(gl_VertexID&1)*2.-1., f=float(k)/uSeg, half1=(f-.5); float steps=max(1.,ceil(abs(half1)*uSeg-.01)); vec2 go=half1<0.?-dir:dir, p=w; float hs=abs(half1)*len/steps, curve=(rnd(u,6U)-.5)*uBend*1.4;
  for(int i=0;i<8;i++){ if(float(i)>=steps||half1==0.) break; vec2 n=way(p,go); go=normalize(mix(go,n,uBend*uCoh)+vec2(-go.y,go.x)*curve/uSeg*2.); p+=go*hs; }
  float z=zAt(h)+uLift+abs(half1)*uLift*.8*(r-.3); vec4 a=uVP*vec4(p,z,1.), b=uVP*vec4(p+go*.01,z,1.); if(a.w<.05) return; vec2 t=(b.xy/b.w-a.xy/a.w)*uVPs; t=length(t)>1e-5?normalize(t)*(half1<0.?-1.:1.):vec2(1.,0.); vec2 n=vec2(-t.y,t.x);
  float tp=pow(max(1.-abs(half1)*2.,0.),mix(.12,1.3,uTaper)); float wd=uWid*(.55+.9*rnd(u,7U))*mix(1.,tp,.85), cov=min(wd,1.); wd=max(wd,1.); vP=wd*.5+.75; a.xy+=n*side*vP*2./uVPs*a.w;
  float al=uOpa*(uLong>.5?.2+.5*l:.3+.65*l)*mix(1.,tp,.6)*cov; vC=vec4(tone(src,r)*(uLong>.5?1.18:1.),al); vQ=vec2(f,side); gl_Position=a; }`;
const THREAD_FRAG = `#version 300 es
precision highp float; in vec4 vC; in vec2 vQ; in float vP; uniform float uAdd; out vec4 o; void main(){ float a=vC.a*clamp((1.-abs(vQ.y))*vP,0.,1.); if(a<.002) discard; o=vec4(vC.rgb*a,a*(1.-uAdd)); }`;
// the trails: what was there, carried a little along with the movement and fading, longer where things move
const TRAIL = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uCur,uPrev,uFlow,uOri; uniform float uK,uStill,uBlur,uAspect,uFirst,uPull; 
void main(){ vec4 c=texture(uCur,vUv); if(uFirst>.5){ o=vec4(c.rgb,1.); return; } vec4 f=texture(uFlow,vUv); vec2 v=f.xy/vec2(uAspect,1.); float mv=clamp(f.z,0.,1.); vec2 al=texture(uOri,vUv).xy/vec2(uAspect,1.)*uPull; al*=dot(al,v)<0.?-1.:1.;
  // blurred along the way it moves and nowhere else, so detail across the movement stays
  vec3 p=vec3(0.); float w=0.; for(int i=0;i<5;i++){ float k=float(i)/4.; vec2 u=vUv-v*uBlur*.035*k-al*k; float g=1.-.6*k; p+=texture(uPrev,u).rgb*g; w+=g; } p/=w;
  float k=mix(uK*uStill,uK,mv); o=vec4(max(c.rgb,mix(c.rgb,p,k)),1.); }`;
const DOWN = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uT; uniform vec2 uPx; uniform float uCut; void main(){ vec3 s=vec3(0.); for(int y=0;y<2;y++) for(int x=0;x<2;x++) s+=texture(uT,vUv+(vec2(float(x),float(y))-.5)*uPx*2.).rgb*.25; o=vec4(s*(uCut>.5?smoothstep(.45,1.1,max(s.r,max(s.g,s.b))):1.),1.); }`;
const FIN = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uCur,uTr,uG1,uG2; uniform float uTrail,uGlow; uniform vec3 uBg;
// Light on light adds up to more than a screen can show. Cut off colour by colour it all turns white; brought down
// together, with a soft shoulder, the brightest parts keep their colour and the threads in them can still be told apart
vec3 hold(vec3 c){ float m=max(c.r,max(c.g,c.b)); if(m<=.7) return c; float k=.7+.3*(1.-exp(-(m-.7)/.55)); vec3 d=c*(k/m); return mix(d,vec3(k),.22*smoothstep(1.6,4.,m)); }
void main(){ vec4 c=texture(uCur,vUv); vec3 t=texture(uTr,vUv).rgb; vec3 r=c.rgb+max(t-c.rgb,0.)*uTrail*.75; r+=uBg*(1.-clamp(max(r.r,max(r.g,r.b))*1.5,0.,1.)); if(uGlow>.001) r+=(texture(uG1,vUv).rgb*.6+texture(uG2,vUv).rgb*.5)*uGlow; o=vec4(hold(r),1.); }`;
// the glow is softened where it is small, once, and not again for every pixel of the picture
const SOFT = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uT; void main(){ vec2 p=1./vec2(textureSize(uT,0)); vec3 s=vec3(0.); float w=0.; for(int y=-2;y<=2;y++) for(int x=-2;x<=2;x++){ float k=exp(-float(x*x+y*y)*.35); s+=texture(uT,vUv+vec2(float(x),float(y))*p).rgb*k; w+=k; } o=vec4(s/w,1.); }`;
// ---------------------------------------------------------------- other outputs
const SHOW = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uOri,uFlow; uniform float uWhat;
void main(){ vec4 d=texture(uOri,vUv), f=texture(uFlow,vUv); if(uWhat<.5) o=vec4(d.xy*(d.y<0.?-1.:1.)*.5*(.15+.85*d.z)+.5,.5,1.); else if(uWhat<1.5) o=vec4(clamp(f.xy,-1.,1.)*.5+.5,.5,1.); else if(uWhat<2.5) o=vec4(vec3(d.w),1.); else o=vec4(vec3(f.z),1.); }`;
const SMALL = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uAna,uFlow; uniform vec2 uPx; void main(){ float l=0.; for(int i=0;i<4;i++) l+=texture(uAna,vUv+(vec2(float(i&1),float(i>>1))-.5)*uPx).r*.25; o=vec4(l,texture(uFlow,vUv).z,texture(uAna,vUv).a,1.); }`;
const GEO = `#version 300 es
precision highp float; precision highp int; in vec2 vUv; out vec4 o; ${HOME} uniform sampler2D uSt,uSrc,uAna; uniform float uWhat,uRelief; void main(){ int id=int(gl_FragCoord.y)*96+int(gl_FragCoord.x); vec2 h=homeOf(id); vec3 c=texture(uSrc,h).rgb; if(uWhat>.5){ o=vec4(c,1.); return; } vec4 s=texelFetch(uSt,ivec2(id%${SW},id/${SW}),0); o=vec4(toW(h)+s.xy,(texture(uAna,h).a-.45)*uRelief,.3+dot(c,vec3(.33))); }`;

const DEG = Math.PI / 180;
SEW_NODES.push({
  type: 'embroidery',
  label: 'Spectral Embroidery',
  cat: 'sim',
  shelf: 'flowimg',
  inputs: 8,
  inputNames: ['picture', 'movement', 'vector field', 'depth', 'mask', 'noise', 'sound', 'control'],
  sigIn: [6, 7],
  outPorts: ['picture', 'particles', 'vector field', 'movement', 'edges', 'motion', 'tracking', 'trails'],
  depth: true,
  desc: 'Redraws any picture or video as embroidery in light: fine grains, short stitches that follow every contour, long threads from the bright edges, and soft trails. The threads bend, stretch and let go in slow waves, then find their way back, so the subject stays recognisable. A video’s own movement carries them. Five layers can each be turned up or down. Wire a signal into sound or control to stir it. The dots on the right give its particles, direction field, movement, edges, tracking and trails.',
  params: [
    G('Particles'),
    R('count', 'Particle count', 10000, 2000000, 420000, 1000),
    R('size', 'Particle size', 0.2, 4, 1, 0.05),
    R('dens', 'Stroke density', 0, 1, 0.55),
    S('quality', 'Detail', ['Automatic (follows your device)', 'Always full', 'Light'], 0),
    G('Layers'),
    R('l1', 'Layer 1: fine grains', 0, 1, 0.75),
    R('l2', 'Layer 2: short stitches', 0, 1, 0.9),
    R('l3', 'Layer 3: long threads', 0, 1, 0.7),
    R('l4', 'Layer 4: loose motes', 0, 1, 0.6),
    R('l5', 'Layer 5: trails', 0, 1, 0.7),
    G('Threads'),
    R('len', 'Filament length', 0.1, 6, 1),
    R('wid', 'Filament thickness', 0.3, 8, 1.5, 0.1),
    R('bend', 'Filament curvature', 0, 1, 0.75),
    R('taper', 'Stroke taper', 0, 1, 0.75),
    R('fray', 'Frayed edges', 0, 2, 0.7),
    G('Direction'),
    R('turn', 'Stroke orientation (0 = along the contour)', -90, 90, 0, 1, '°'),
    R('sens', 'Gradient sensitivity', 0, 4, 1.2),
    R('smooth', 'Structure tensor smoothing', 0, 1, 0.45),
    R('coh', 'Directional coherence', 0, 1, 0.9),
    G('Movement'),
    R('flow', 'Optical flow strength', 0, 3, 1),
    R('msens', 'Motion sensitivity', 0, 3, 1),
    R('curl', 'Curl noise strength', 0, 3, 1),
    R('freq', 'Noise frequency', 0.2, 8, 1.6),
    R('turb', 'Turbulence', 0, 2, 0.5),
    R('disp', 'Displacement distance', 0, 0.5, 0.03, 0.005),
    R('spring', 'Spring attraction', 0, 1, 0.55),
    R('damp', 'Velocity damping', 0, 1, 0.45),
    R('recon', 'Reconstruction speed', 0, 2, 0.7),
    R('speed', 'Animation speed', 0, 4, 1),
    G('Trails'),
    R('persist', 'Temporal persistence', 0, 1, 0.75),
    R('decay', 'Feedback decay', 0, 1, 0.3),
    R('mblur', 'Motion blur', 0, 2, 0.6),
    G('Depth and camera'),
    R('sep', 'Depth separation', 0, 2, 0.45),
    R('yaw', 'Turn', -90, 90, 0, 1, '°'),
    R('pitch', 'Tilt', -80, 80, 0, 1, '°'),
    R('sway', 'Camera sway', 0, 30, 5, 0.5, '°'),
    R('zoom', 'Zoom', 0.3, 4, 0.94),
    R('fov', 'Perspective', 10, 90, 34, 1, '°'),
    R('touch', 'Finger turns it', 0, 2, 0.6),
    G('Tracking overlay'),
    B('feat', 'Feature tracking', true),
    R('tracks', 'Tracking point count', 0, 120, 22, 1),
    R('tline', 'Tracking line thickness', 0.5, 4, 1, 0.1),
    R('tvis', 'How strong it is', 0, 1, 0.55),
    B('frame', 'Frame', true),
    G('Colour and light'),
    R('sat', 'Colour saturation', 0, 2, 1.05),
    R('rom', 'Romantic botanical palette', 0, 1, 0),
    R('hi', 'Highlight emission', 0, 2, 0.25),
    R('glow', 'Glow', 0, 1, 0.12),
    C('bg', 'Background colour', '#000000'),
    G('Signals'),
    R('audio', 'How much the sound does', 0, 2, 1),
    S('extto', 'Control moves', ['Displacement', 'Curl noise', 'Filament length', 'Trails', 'Turn', 'Highlights'], 0),
    R('extamt', 'How far', -2, 2, 1),
    R('seed', 'Random seed', 0, 999, 5, 1),
  ],
  presets: [
    { n: 'Romantic', p: { rom: 1, glow: 0.2, len: 1.4, l3: 0.8, hi: 0.4, persist: 0.8, disp: 0.045 } },
    { n: 'Fine needlework', p: { size: 0.9, len: 0.6, wid: 1.2, disp: 0.012, l3: 0.35, l4: 0.2, dens: 0.75, persist: 0.5, turb: 0.2 } },
    { n: 'Long exposure', p: { len: 3.2, wid: 1.2, l1: 0.35, l3: 1, persist: 0.96, decay: 0.12, mblur: 1.6, disp: 0.06, curl: 1.4 } },
    {
      n: 'Impasto',
      p: { size: 1.4, len: 1.5, wid: 5, taper: 0.35, l1: 0.9, l2: 1, l3: 0.3, dens: 0.8, disp: 0.015, frame: false, feat: false },
    },
    { n: 'Letting go', p: { disp: 0.13, spring: 0.25, recon: 0.35, l4: 1, curl: 1.6, sep: 1.1, len: 1.7, persist: 0.88 } },
    { n: 'In depth', p: { sep: 1.6, sway: 20, fov: 52, zoom: 0.85, l4: 0.9, len: 1.2 } },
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
      src = c.ins[0]?.tex || e.black,
      jump = s.t0 === undefined || c.t < s.t0 || c.t - s.t0 > 0.6,
      dt = jump ? 0 : Math.min(0.1, c.t - s.t0);
    s.t0 = c.t;
    const snd = (c.sig(6) ?? 0) * P.audio;
    s.snd = Math.max(snd, (s.snd || 0) * Math.exp(-dt * 4));
    const x = (c.sig(7) ?? 0) * P.extamt;
    let turnBy = 0;
    if (P.extto === 0) P.disp = Math.max(0, P.disp + x * 0.2);
    else if (P.extto === 1) P.curl = Math.max(0, P.curl + x * 2);
    else if (P.extto === 2) P.len = Math.max(0.05, P.len * 2 ** (x * 1.5));
    else if (P.extto === 3) P.persist = Math.max(0, Math.min(1, P.persist + x));
    else if (P.extto === 4) turnBy = x * 60;
    else P.hi = Math.max(0, P.hi + x);
    P.curl *= 1 + s.snd * 1.6;
    P.hi += s.snd * 0.5;
    P.len *= 1 + s.snd * 0.5;
    s.clock = s.clock === undefined ? c.t * P.speed : s.clock + dt * P.speed;
    const T = s.clock;

    // 1, 2
    const w = Math.max(16, Math.round(asp >= 1 ? 512 : 512 * Math.max(asp, 0.5))),
      h = Math.max(16, Math.round(w / asp)),
      ana = analyse(c, src, c.ins[3]?.tex, w, h, dt, 20),
      t0 = keep(c, 't0', w, h),
      t1 = keep(c, 't1', w, h),
      ori = keep(c, 'ori', w, h);
    e.pass('sew:tensor', TENSOR, t0, { uPx: [1 / w, 1 / h] }, { uS: src });
    const spread = 0.35 + P.smooth * 2.6;
    for (let i = 0; i < 2; i++) {
      const k = spread * (i ? 1.8 : 1);
      e.pass('sew:smooth', SMOOTH, t1, { uStep: [k / w, 0] }, { uT: t0.tex });
      e.pass('sew:smooth', SMOOTH, t0, { uStep: [0, k / h] }, { uT: t1.tex });
    }
    e.pass(
      'sew:orient',
      ORIENT,
      ori,
      { uTurn: P.turn * DEG, uHasVec: c.ins[2] ? 1 : 0, uSens: P.sens },
      { uT: t0.tex, uVec: c.ins[2]?.tex || e.black },
    );
    // 3 (the analysis keeps the picture before this one, which is what movement is measured against)
    const fw = Math.round(w / 2),
      fh = Math.round(h / 2),
      fA = keep(c, 'fA', fw, fh),
      fB = keep(c, 'fB', fw, fh),
      flow = s.ff ? fA : fB,
      was = s.ff ? fB : fA,
      before = s.anFlip ? s.F.anA : s.F.anB;
    s.ff = !s.ff;
    e.pass(
      'sew:flow',
      FLOW,
      flow,
      {
        uPx: [1 / fw, 1 / fh],
        uAspect: asp,
        uHasIn: c.ins[1] ? 1 : 0,
        uKeep: jump ? 0 : 0.6,
        uSens: P.msens,
        uFade: jump ? 0 : Math.exp(-dt * 1.6),
        uNew: dt > 0 ? 1 : 0,
      },
      {
        uA: ana.tex,
        uB: (before === ana ? (ana === s.F.anA ? s.F.anB : s.F.anA) : before).tex,
        uPrev: was.tex,
        uIn: c.ins[1]?.tex || e.black,
      },
    );
    // 4
    const n = Math.max(2000, Math.round(P.count * quality(c, P.quality | 0))),
      // room for all that were asked for, so a change of detail does not send every one of them home
      rows = Math.ceil(P.count / SW),
      fresh = !s.F.sA || s.F.sA.h !== rows,
      sA = keep(c, 'sA', SW, rows, { f32: true }),
      sB = keep(c, 'sB', SW, rows, { f32: true }),
      base = { uSeed: P.seed, uAspect: asp, uT: T };
    let now = s.sf ? sB : sA;
    // small even steps, however uneven the frames are; a first frame runs ahead so it opens already in motion
    const steps = fresh || jump ? 12 : Math.max(1, Math.min(2, Math.ceil(dt / 0.022))),
      sd = fresh || jump ? 0.03 : dt / steps;
    if (dt > 0 || fresh || jump)
      for (let i = 0; i < steps; i++) {
        const to = now === sA ? sB : sA;
        e.pass(
          'sew:sim',
          SIM,
          to,
          {
            ...base,
            uDt: sd * Math.min(P.speed, 2),
            uCurl: P.curl,
            uFreq: P.freq,
            uTurb: P.turb,
            uDisp: P.disp,
            uSpring: P.spring,
            uDamp: P.damp,
            uRecon: P.recon,
            uFlowK: P.flow,
            uCoh: P.coh,
            uHasNo: c.ins[5] ? 1 : 0,
            uReset: fresh && i === 0 ? 1 : 0,
          },
          { uSt: now.tex, uOri: ori.tex, uFlow: flow.tex, uNo: c.ins[5]?.tex || e.black },
        );
        now = to;
      }
    s.sf = now === sB;

    // 5 the camera stands where the picture just fills the frame
    const o = dragOrbit(c, P, { turn: 0.8, minZoom: 0.4, maxZoom: 5 }),
      tan = Math.tan((P.fov * DEG) / 2),
      cam = orbitCam({
        yaw: (P.yaw + turnBy + P.sway * Math.sin(c.t * 0.23)) * DEG + o.dy,
        pitch: (P.pitch + P.sway * 0.4 * Math.sin(c.t * 0.17 + 1)) * DEG + o.dp,
        dist: 1 / tan / (P.zoom * o.zm),
        fov: P.fov * DEG,
        aspect: asp,
      });
    const cur = keep(c, 'cur', out.w, out.h),
      relief = P.sep * (c.ins[3] ? 0.8 : 0.35),
      px = Math.min(out.w, out.h) / 1080,
      shares = [0.52, 0.33 * (0.2 + P.dens * 1.4), 0.09 * (0.2 + P.dens * 1.4), 0.03],
      sum = shares.reduce((a, b) => a + b),
      N = shares.map(v => Math.round((n * v) / sum)),
      at = [0, N[0], N[0] + N[1], N[0] + N[1] + N[2]],
      look = {
        ...base,
        uVPs: [out.w, out.h],
        uFray: P.fray,
        uHasMask: c.ins[4] ? 1 : 0,
        uSep: P.sep,
        uRelief: relief,
        uSat: P.sat,
        uRom: P.rom,
        uHi: P.hi,
      },
      tex = { uSt: now.tex, uOri: ori.tex, uSrc: src, uAna: ana.tex, uMask: c.ins[4]?.tex || e.black, uFlow: flow.tex };
    gl.bindFramebuffer(gl.FRAMEBUFFER, cur.fbo);
    gl.viewport(0, 0, cur.w, cur.h);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const dots = (k, opa, sz, float) => {
      if (!(opa > 0) || !N[k]) return;
      const p = e.program('sew:dots', { vert: DOT_VERT, frag: DOT_FRAG });
      if (!p) return c.fail();
      gl.useProgram(p.prog);
      setMat(e, p, 'uVP', cam.VP);
      e.setUniforms(p, { ...look, uN0: at[k], uOpa: opa, uPx1: sz, uFloat: float, uAdd: float ? 0.8 : 0 }, tex);
      gl.drawArrays(gl.POINTS, 0, N[k]);
    };
    const threads = (k, opa, long) => {
      if (!(opa > 0) || !N[k]) return;
      const p = e.program('sew:threads', { vert: THREAD_VERT, frag: THREAD_FRAG }),
        seg = long ? 8 : 3;
      if (!p) return c.fail();
      gl.useProgram(p.prog);
      setMat(e, p, 'uVP', cam.VP);
      const over = (N[k] * P.len * (long ? 0.24 : 0.062) * 0.5 * out.h * Math.max(1, P.wid * px) * 0.4) / (out.w * out.h);
      e.setUniforms(
        p,
        {
          ...look,
          uN0: at[k],
          // the more thread there is over each spot, the thinner each one is laid, so it never piles up to white
          uOpa: opa * Math.min(1, Math.sqrt((long ? 0.9 : 2.2) / Math.max(over, 1e-3))),
          uLong: long,
          uSeg: seg,
          uLen: P.len * (long ? 0.24 : 0.062),
          uWid: P.wid * px * (long ? 0.8 : 1.15),
          uBend: P.bend,
          uTaper: P.taper,
          uCoh: P.coh,
          uLift: P.sep * (long ? 0.14 : 0.05),
          uGrad: Math.min(1.5, P.sens),
          uAdd: long ? 0.18 : 0.04,
        },
        tex,
      );
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (seg + 1) * 2, N[k]);
    };
    // a grain is as wide as the gap to the next one, so it is the same picture with ten thousand or with a million
    const gap = Math.sqrt((out.w * out.h) / N[0]) * P.zoom * o.zm;
    dots(0, P.l1, gap * 1.15 * P.size, 0);
    threads(1, P.l2, 0);
    threads(2, P.l3, 1);
    dots(3, P.l4, Math.max(1.6 * px, Math.min(gap, 3 * px)) * 1.3 * P.size, 1);
    gl.disable(gl.BLEND);

    // the trails
    const tA = keep(c, 'trA', out.w, out.h),
      tB = keep(c, 'trB', out.w, out.h),
      tr = s.tf ? tA : tB,
      old = s.tf ? tB : tA,
      hold =
        P.persist <= 0
          ? 0
          : Math.exp((-Math.max(dt, 0) * (0.25 + 9 * P.decay * P.decay + 5 * (1 - P.persist))) / Math.max(P.persist, 0.05));
    if (dt > 0 || jump || !s.trOk || s.trOk !== out.w * 10000 + out.h) {
      e.pass(
        'sew:trail',
        TRAIL,
        tr,
        {
          uK: Math.min(0.995, hold),
          uStill: 0.93,
          uBlur: P.mblur * Math.min(1, P.flow + 0.2),
          uPull: 0.0006 * P.curl,
          uAspect: asp,
          uFirst: jump || s.trOk !== out.w * 10000 + out.h ? 1 : 0,
        },
        { uCur: cur.tex, uPrev: old.tex, uFlow: flow.tex, uOri: ori.tex },
      );
      s.tf = !s.tf;
      s.trOk = out.w * 10000 + out.h;
    }
    const trail = s.tf ? tB : tA;
    const g1 = keep(c, 'g1', Math.max(2, out.w >> 2), Math.max(2, out.h >> 2)),
      g2 = keep(c, 'g2', Math.max(2, out.w >> 3), Math.max(2, out.h >> 3)),
      g1s = keep(c, 'g1s', g1.w, g1.h),
      g2s = keep(c, 'g2s', g2.w, g2.h);
    if (P.glow > 0.001) {
      e.pass('sew:down', DOWN, g1, { uPx: [1 / out.w, 1 / out.h], uCut: 1 }, { uT: cur.tex });
      e.pass('sew:down', DOWN, g2, { uPx: [1 / g1.w, 1 / g1.h], uCut: 0 }, { uT: g1.tex });
      e.pass('sew:soft', SOFT, g1s, {}, { uT: g1.tex });
      e.pass('sew:soft', SOFT, g2s, {}, { uT: g2.tex });
    }
    e.pass(
      'sew:fin',
      FIN,
      out,
      { uTrail: P.l5, uGlow: P.glow * 1.5, uBg: hexRGB(P.bg) },
      { uCur: cur.tex, uTr: trail.tex, uG1: g1s.tex, uG2: g2s.tex },
    );

    // 6
    const tw = asp >= 1 ? 160 : Math.round(160 * Math.max(asp, 0.5)),
      th = Math.round(tw / asp),
      m = (s.marks ||= new Marks()).clear(),
      white = [1, 1, 1];
    let pts = [];
    if ((P.feat && P.tracks > 0) || c.wants(6)) {
      const small = keep(c, 'small', tw, th, { eightBit: true });
      e.pass('sew:small', SMALL, small, { uPx: [1 / tw, 1 / th] }, { uAna: ana.tex, uFlow: flow.tex });
      s.hold ||= {};
      const buf = e.readSmallLater(small, tw, th, s.hold, c.t);
      s.track ||= new Tracker();
      if (s.hold.fresh) {
        s.L = s.L?.length === tw * th ? s.L : new Float32Array(tw * th);
        for (let i = 0; i < s.L.length; i++) s.L[i] = buf[i * 4];
        s.track.step(s.L, tw, th, Math.round(P.tracks) || 16, Math.max(4, Math.sqrt((tw * th) / Math.max(P.tracks, 8)) * 0.6), dt);
        s.at = (a, b, k) =>
          buf[(Math.min(th - 1, Math.max(0, Math.round(b))) * tw + Math.min(tw - 1, Math.max(0, Math.round(a)))) * 4 + k] / 255;
      }
      pts = s.track.ease(Math.max(dt, 0.001));
    }
    const W = pts.map(p => [
      ((p.x + 0.5) / tw - 0.5) * 2 * asp,
      ((p.y + 0.5) / th - 0.5) * 2,
      ((s.at?.(p.x, p.y, 2) ?? 0.45) - 0.45) * relief + P.sep * 0.16,
    ]);
    if (P.feat && P.tvis > 0) {
      const v = P.tvis;
      pts.forEach((p, i) => {
        const a = p.a * v,
          q = W[i];
        m.mark(2, q, white, 0.95 * a, 11);
        m.mark(1, q, white, 0.9 * a, 3);
        // one thin line from some of them, level, upright or slanting, that slowly grows and draws back
        const kind = p.id % 5,
          l = (0.1 + 0.22 * ((p.id * 0.618) % 1)) * (0.55 + 0.45 * Math.sin(c.t * 0.5 + p.id));
        if (kind < 3) {
          const d = kind === 0 ? [l, 0] : kind === 1 ? [0, l] : [l * 0.75, l * 0.75 * (p.id % 2 ? 1 : -1)],
            f = p.id % 4 < 2 ? 1 : -1,
            z = [q[0] + d[0] * f, q[1] + d[1] * f, q[2]];
          m.line(q, z, white, 0.5 * a, P.tline);
          m.mark(1, z, white, 0.7 * a, 2.5);
        }
      });
      // regions: round the few points that move most (or stand out most, in a still picture), as big as what moves there
      const live = pts
        .map((p, i) => [p, i, Math.hypot(p.vx, p.vy) * 2 + (s.at?.(p.x, p.y, 1) ?? 0) + p.s * 0.2])
        .sort((a, b) => b[2] - a[2]);
      const kept = [];
      s.reg ||= new Map();
      for (const [p, i] of live) {
        if (kept.length >= Math.min(4, Math.ceil(P.tracks / 7))) break;
        if (kept.some(j => Math.hypot(W[j][0] - W[i][0], W[j][1] - W[i][1]) < 0.45)) continue;
        kept.push(i);
        s.reg.set(p.id, Math.min(1, (s.reg.get(p.id) || 0) + dt * 1.5));
      }
      const ids = new Set(kept.map(i => pts[i].id));
      for (const [id, a] of s.reg) if (!ids.has(id)) a - dt > 0 && pts.some(p => p.id === id) ? s.reg.set(id, a - dt) : s.reg.delete(id);
      pts.forEach((p, i) => {
        const a = (s.reg.get(p.id) || 0) * p.a * v * 0.6;
        if (a < 0.01) return;
        const [X, Y, Z] = W[i],
          mv = s.at?.(p.x, p.y, 1) ?? 0,
          bw = 0.1 + 0.08 * ((p.id * 0.37) % 1) + mv * 0.08,
          bh = 0.1 + 0.08 * ((p.id * 0.71) % 1) + mv * 0.08,
          k = [
            [X - bw, Y - bh, Z],
            [X + bw, Y - bh, Z],
            [X + bw, Y + bh, Z],
            [X - bw, Y + bh, Z],
          ];
        k.forEach((q, j) => m.line(q, k[(j + 1) % 4], white, a, P.tline));
      });
      gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo);
      gl.viewport(0, 0, out.w, out.h);
      m.draw(e, out.w, out.h, cam.VP);
    }
    if (P.frame) {
      m.clear();
      const a = 1 - (2 * 26 * px) / out.w,
        b = 1 - (2 * 26 * px) / out.h,
        k = [
          [-a, -b, 0],
          [a, -b, 0],
          [a, b, 0],
          [-a, b, 0],
        ];
      k.forEach((q, j) => m.line(q, k[(j + 1) % 4], white, 0.7, 1.4));
      gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo);
      gl.viewport(0, 0, out.w, out.h);
      m.draw(e, out.w, out.h, NDC);
    }

    // the other outputs, only those something is wired to
    const show = (name, what) => {
      const r = keep(c, name, w, h);
      e.pass('sew:show', SHOW, r, { uWhat: what }, { uOri: ori.tex, uFlow: flow.tex });
      return r;
    };
    let geo, trk;
    if (c.wants(1)) {
      const a = keep(c, 'g_a', 96, 96),
        b = keep(c, 'g_b', 96, 96),
        u = { ...base, uRelief: relief },
        z = { uSt: now.tex, uSrc: src, uAna: ana.tex };
      e.pass('sew:geo', GEO, a, { ...u, uWhat: 0 }, z);
      e.pass('sew:geo', GEO, b, { ...u, uWhat: 1 }, z);
      const A = readFloats(c, a);
      geo = bitScene(s, 96 * 96, i => [A[i * 4], A[i * 4 + 1], A[i * 4 + 2], A[i * 4 + 3] * 0.02 * P.size], readFloats(c, b));
    }
    if (c.wants(6)) {
      const D = new Float32Array(12 * 10 * 4);
      pts.slice(0, 120).forEach((p, i) => D.set([(p.x + 0.5) / tw, (p.y + 0.5) / th, 0.5 + p.vx * 0.1, 0.5 + p.vy * 0.1], i * 4));
      trk = dataPic(c, 'trk', 12, 10, D);
    }
    setPorts(c, [
      geo,
      c.wants(2) && show('p_vec', 0),
      c.wants(3) && show('p_flow', 1),
      c.wants(4) && show('p_edge', 2),
      c.wants(5) && show('p_mot', 3),
      trk,
      c.wants(7) && trail,
    ]);
  },
});
