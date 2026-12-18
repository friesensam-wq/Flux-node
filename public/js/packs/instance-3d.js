// 3D instancing: TouchDesigner-style "one real 3D object per pixel". Every cell of the picture becomes a lit 3D shape
// (cube, sphere, bar, diamond...) laid out as a wall, a city floor, a planet, a tunnel, a floating cloud or a loaded 3D scan.
// Drawn by Spectra's own 3D renderer (r3d.js): key light with real shadows, fill, rim and sky light, materials, contact shadows,
// fog, depth blur and glow.
import { R, S, C, B, G, hexRGB as hx } from '../kit.js';
import { SCANS, demoScan } from '../scan.js';
import { dragOrbit } from '../touch.js';
import {
  V3,
  perspective,
  ortho,
  lookAt,
  mul4,
  setMat,
  sceneTargets,
  freeSceneTargets,
  shadowTarget,
  SHAPE_NAMES,
  SHAPE_VERTS,
  SHAPES_GLSL,
  LIGHT_GLSL,
  FINISH_FRAGS,
  finishScene,
} from '../r3d.js';
export const INST3D_NODES = [];
let DEMO = null;

const VERT =
  `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform mat4 uVP;
uniform sampler2D uCells,uSP,uSC;
uniform vec2 uGrid; uniform float uLayout,uShape,uAspect,uTime,uCell,uSWid,uSStride,uUp,uSnap,uTL,uDepthC;
uniform float uSize,uExtrude,uPush,uSizeBy,uTurnBy,uHide,uInvert,uMotion,uWave,uWSpeed,uDrift,uSpin,uScatter,uPulse,uFly;
uniform float uColMode,uSat,uBright; uniform vec3 uC1,uC2;
uniform float uFloorPass,uFloorY,uFloorR; uniform vec3 uFloorC; uniform vec2 uFloorXZ;
out vec3 vW; out vec3 vN; out vec3 vCol; out vec4 vE; out vec3 vLS; out vec3 vHS; out vec3 vAX; out vec3 vAY; out vec3 vAZ; out vec3 vInfo;
` +
  SHAPES_GLSL +
  `
float h1f(float n){ return fract(sin(n*12.9898)*43758.5453); }
mat3 rotm(vec3 a,float t){ float c=cos(t),s=sin(t),k=1.-c;
  return mat3(c+a.x*a.x*k,a.y*a.x*k+a.z*s,a.z*a.x*k-a.y*s, a.x*a.y*k-a.z*s,c+a.y*a.y*k,a.z*a.y*k+a.x*s, a.x*a.z*k+a.y*s,a.y*a.z*k-a.x*s,c+a.z*a.z*k); }
vec3 grade(vec3 c){ return mix(vec3(dot(c,vec3(.299,.587,.114))),c,uSat)*uBright; }
void flat0(){ vN=vec3(0.,1.,0.); vE=vec4(1.); vLS=vec3(0.); vHS=vec3(1.); vAX=vec3(1.,0.,0.); vAY=vec3(0.,1.,0.); vAZ=vec3(0.,0.,1.); }
void main(){
  int v=gl_VertexID;
  if(uFloorPass>.5){
    vec2 q=qc(v%6); vec3 W=vec3(uFloorXZ.x+(q.x*2.-1.)*uFloorR,uFloorY,uFloorXZ.y-(q.y*2.-1.)*uFloorR);
    flat0(); vW=W; vCol=uFloorC; vInfo=vec3(0.); gl_Position=uVP*vec4(W,1.); return;
  }
  int sh=int(uShape+.5); vec3 lp,ln; vec4 e; float fr; shapeV(sh,v,lp,ln,e,fr);
  int id=gl_InstanceID; float fid=float(id);
  float h1=h1f(fid*.1373+.11), h2=h1f(fid*.7311+3.7), h3=h1f(fid*.3917+9.1);
  int L=int(uLayout+.5); vec3 C,Tn,Bn,Nn; vec3 col; float mot=0.; vec2 cuv=vec2(.5); float wsc=1.;
  if(L==5){
    int si=int(fid*uSStride); int SW=int(uSWid); ivec2 tc=ivec2(si%SW,si/SW);
    vec3 p=texelFetch(uSP,tc,0).xyz;
    if(uUp>.5&&uUp<1.5) p=vec3(p.x,p.z,-p.y); else if(uUp>1.5) p=vec3(p.x,-p.y,-p.z);
    if(uSnap>0.){ float g=uCell*2.; p=mix(p,floor(p/g+.5)*g,uSnap); }
    C=p; Tn=vec3(1.,0.,0.); Bn=vec3(0.,1.,0.); Nn=vec3(0.,0.,1.); col=texelFetch(uSC,tc,0).rgb;
    cuv=clamp(p.xy*.5+.5,0.,1.);
  } else {
    int nx=int(uGrid.x); int i=id%nx, j=id/nx; cuv=(vec2(float(i),float(j))+.5)/uGrid;
    if(L==4){
      vec3 P=(vec3(h1,h2,h3)-.5)*vec3(2.*uAspect,2.,2.*uDepthC);
      if(uFly>0.) P.z=(fract(h3+uTime*uFly*.035)-.5)*2.*uDepthC;
      cuv=clamp(vec2(P.x/(2.*uAspect)+.5,P.y*.5+.5),0.,1.);
      C=P; Tn=vec3(1.,0.,0.); Bn=vec3(0.,1.,0.); Nn=vec3(0.,0.,1.);
    } else if(L==3){
      float al=fract(cuv.y-uTime*uFly*.025); cuv.y=al; float a=cuv.x*TAU-PI*.5; vec3 rd=vec3(cos(a),sin(a),0.);
      C=rd+vec3(0.,0.,1.2-al*uTL); Nn=-rd; Tn=vec3(sin(a),-cos(a),0.); Bn=vec3(0.,0.,1.);
    } else if(L==2){
      float lon=(cuv.x-.5)*TAU, lat=(cuv.y-.5)*PI*.97; Nn=vec3(cos(lat)*sin(lon),sin(lat),cos(lat)*cos(lon));
      Tn=normalize(cross(vec3(0.,1.,0.),Nn)); Bn=cross(Nn,Tn); C=Nn; wsc=max(cos(lat),.22);
    } else if(L==1){
      C=vec3((cuv.x-.5)*2.*uAspect,0.,-(cuv.y-.5)*2.); Tn=vec3(1.,0.,0.); Bn=vec3(0.,0.,-1.); Nn=vec3(0.,1.,0.);
    } else {
      C=vec3((cuv.x-.5)*2.*uAspect,(cuv.y-.5)*2.,0.); Tn=vec3(1.,0.,0.); Bn=vec3(0.,1.,0.); Nn=vec3(0.,0.,1.);
    }
    vec4 cs=textureLod(uCells,cuv,0.); col=cs.rgb; mot=cs.a;
  }
  float Lm=dot(col,vec3(.299,.587,.114)); if(uInvert>.5) Lm=1.-Lm;
  float D=clamp(Lm+mot*uMotion,0.,1.6);
  float vis=1.; if(uHide>.001) vis=smoothstep(uHide-.04,uHide+.06,Lm+mot*uMotion);
  if(vis<.02){ flat0(); vW=vec3(0.); vCol=vec3(0.); vInfo=vec3(0.); gl_Position=vec4(2.,2.,2.,1.); return; }
  float w=uCell*uSize*mix(1.,D*1.5+.05,uSizeBy)*vis*(1.+uPulse*.45*sin(uTime*4.+h1*TAU));
  float base=sh==6?.16:(sh==4?1.45:1.);
  float hl=w*base+uExtrude*D*.32*vis; if(sh==7) hl=w;
  vec3 hs=vec3(w*wsc,w,hl);
  float wv=uWave*.28*sin(length((cuv-.5)*vec2(uAspect,1.))*13.-uTime*uWSpeed*3.);
  float off=L>=4?uPush*D*.6:hl+uPush*D*.6;
  if(sh==7) off=(L>=4?0.:w*.02)+(uPush+uExtrude*.5)*D*.6;
  C+=Nn*(off+wv);
  vec3 rnd=normalize(vec3(h1,h2,h3)-.5+1e-3);
  C+=uDrift*.2*vec3(sin(uTime*.6+h1*TAU),sin(uTime*.47+h2*TAU),sin(uTime*.71+h3*TAU));
  C+=rnd*uScatter*(.2+h2*.9)*.75;
  mat3 Rm=rotm(vec3(0.,1.,0.),uTurnBy*D*PI*.8)*rotm(rnd,uSpin*uTime*(.35+h3*1.2)+uSpin*h1*6.);
  mat3 A=mat3(Tn,Bn,Nn)*Rm;
  vec3 ls=lp*hs; vec3 W=C+A*ls;
  vN=normalize(A*(ln/hs)); vW=W; vLS=ls; vHS=hs; vAX=A[0]; vAY=A[1]; vAZ=A[2]; vE=e;
  vec3 c0=col;
  if(uColMode>.5&&uColMode<1.5) c0=uC1;
  else if(uColMode>1.5&&uColMode<2.5) c0=mix(uC1,uC2,clamp(D,0.,1.));
  else if(uColMode>2.5&&uColMode<3.5){
    float hh=L==1?W.y/(uExtrude*.64+.12):(L==2?(length(W)-1.)*2.:(L==3?(1.-length(W.xy))*2.5:W.y*.5+.5));
    c0=mix(uC1,uC2,clamp(hh,0.,1.));
  } else if(uColMode>3.5) c0=mix(col,Lm*uC1*1.7,.75);
  vCol=grade(c0);
  vInfo=vec3(cuv,fr);
  gl_Position=uVP*vec4(W,1.);
}`;

const FRAG =
  `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DShadow;
in vec3 vW; in vec3 vN; in vec3 vCol; in vec4 vE; in vec3 vLS; in vec3 vHS; in vec3 vAX; in vec3 vAY; in vec3 vAZ; in vec3 vInfo;
layout(location=0) out vec4 oC; layout(location=1) out vec4 oG;
uniform sampler2D uPic; uniform vec2 uGrid; uniform vec2 uFloorXZ; uniform vec3 uEdgeC,uC1;
uniform float uShape,uMat,uGloss,uEmit,uEdge,uEdgeW,uRound,uDetail,uFloorPass,uGridOn,uSat,uBright,uPack,uColMode,uFloorR;
uniform float uBgMode,uAspect; uniform vec3 uBg1,uBg2,uRight,uUpV; uniform vec2 uVPs;
` +
  LIGHT_GLSL +
  `
vec3 grade(vec3 c){ return mix(vec3(dot(c,vec3(.299,.587,.114))),c,uSat)*uBright; }
vec3 bgAt(){ vec2 uv=gl_FragCoord.xy/uVPs;
  if(uBgMode<.5) return uBg1; if(uBgMode<1.5) return mix(uBg2,uBg1,smoothstep(0.,1.,length((uv-vec2(.5,.42))*vec2(uAspect,1.))*.95)); return uFogC; }
void main(){
  vec3 N=normalize(vN); if(!gl_FrontFacing) N=-N;
  float viewD=dot(vW-uEye,uFwd); vec3 c;
  if(uFloorPass>.5){
    c=shade(vCol,vW,N,1.,.3,0.);
    if(uGridOn>.5){ vec2 gq=vW.xz*2.5; vec2 gg=abs(fract(gq+.5)-.5)/max(fwidth(gq),vec2(1e-4)); c+=uEdgeC*(1.-min(min(gg.x,gg.y),1.))*.8; }
    c=mix(c,bgAt(),smoothstep(.25,.9,length(vW.xz-uFloorXZ)/uFloorR));
  } else {
    vec3 alb=vCol;
    if(uDetail>.5&&vInfo.z>.5&&(uColMode<.5||uColMode>3.5)){
      vec3 pc=texture(uPic,vInfo.xy+(vE.xy-.5)/uGrid).rgb;
      if(uColMode>3.5) pc=mix(pc,dot(pc,vec3(.299,.587,.114))*uC1*1.7,.75);
      alb=grade(pc);
    }
    int sh=int(uShape+.5);
    if((sh==0||sh==6)&&uRound>.001){
      float rr=uRound*min(vHS.x,min(vHS.y,vHS.z)); vec3 q=vLS-clamp(vLS,-vHS+rr,vHS-rr);
      if(dot(q,q)>1e-14){ vec3 ln=normalize(q); N=normalize(vAX*ln.x+vAY*ln.y+vAZ*ln.z); if(!gl_FrontFacing) N=-N; }
    }
    float ed=min(min(vE.x,vE.y),min(vE.z,vE.w)); float fw=max(fwidth(ed),1e-5);
    bool wire=uMat>4.5&&uMat<5.5; float lw=wire?max(uEdgeW,1.4):uEdgeW;
    float line=1.-smoothstep(fw*lw*.5,fw*lw*.5+fw,ed);
    if(wire&&line<.4) discard;
    c=shade(alb,vW,N,uMat,uGloss,uEmit);
    if(wire) c=mix(alb,uEdgeC,uEdge)*(1.5+uEmit*1.5);
    else if(uMat>5.5) c=mix(c,vec3(0.),line*.92);
    else c=mix(c,uEdgeC*2.4,line*uEdge);
  }
  c=mix(c,bgAt(),clamp(1.-exp(-max(viewD-1.2,0.)*uFog*.22),0.,1.));
  oC=vec4(c,1.);
  float x=viewD/48.;
  oG=uPack>.5?vec4(floor(x*255.)/255.,fract(x*255.),0.,1.):vec4(viewD,dot(N,uRight),dot(N,uUpV),1.);
}`;

const SHADOW_FRAG = `#version 300 es
precision highp float; in vec4 vE; uniform float uMat,uEdgeW; out vec4 o;
void main(){ if(uMat>4.5&&uMat<5.5){ float ed=min(min(vE.x,vE.y),min(vE.z,vE.w)); if(ed>fwidth(ed)*max(uEdgeW,1.4)) discard; } o=vec4(1.); }`;

const BG_FRAG = `#version 300 es
precision highp float; in vec2 vUv; layout(location=0) out vec4 oC; layout(location=1) out vec4 oG;
uniform float uBgMode,uAspect,uPack,uFar; uniform vec3 uBg1,uBg2; uniform sampler2D uPic;
void main(){
  vec3 c=uBg1;
  if(uBgMode>.5&&uBgMode<1.5){ float r=length((vUv-vec2(.5,.42))*vec2(uAspect,1.)); c=mix(uBg2,uBg1,smoothstep(0.,1.,r*.95)); }
  else if(uBgMode>1.5) c=texture(uPic,vUv).rgb*.85;
  oC=vec4(c,1.); oG=uPack>.5?vec4(1.,0.,0.,0.):vec4(uFar,0.,0.,0.);
}`;

// picture -> one averaged colour per cell, smoothed over time; alpha = how much it is changing (movement)
const CELLS = `
uniform sampler2D uPrev; uniform float uFirst; uniform vec2 uCellUV;
void main(){
  vec3 s=vec3(0.); for(int i=0;i<3;i++) for(int j=0;j<3;j++) s+=texture(uIn0,vUv+(vec2(float(i),float(j))-1.)*uCellUV*.33).rgb; s/=9.;
  vec4 pv=texture(uPrev,vUv); float mot=abs(luma(s)-luma(pv.rgb));
  float k=uFirst>.5?1.:1.-p_smooth;
  fragColor=vec4(mix(pv.rgb,s,k),uFirst>.5?0.:mix(pv.a,min(1.,mot*5.),.3));
}`;

const LAYOUTS = ['Wall', 'City floor', 'Planet', 'Tunnel', 'Floating cloud', 'My 3D scan'];
const MATS = ['Matte', 'Glossy', 'Chrome', 'Glass', 'Glowing', 'Wireframe', 'Toon'];

INST3D_NODES.push({
  type: 'inst3d',
  label: '3D instancing',
  cat: 'd3',
  inputs: 2,
  inputNames: ['picture (drives the shapes)', 'reflections (optional)'],
  desc: 'TouchDesigner-style instancing: every cell of the picture becomes a real lit 3D shape. Bright parts grow, push out, turn or get bigger. Lay them out as a wall, a city floor, a planet, a tunnel you fly through, a floating cloud, or your own 3D scan. Real shadows, materials like chrome and glass, contact shadows, fog, depth blur and glow. Drag on the output screen to turn the camera, pinch to zoom.',
  actions: [
    { id: 'loadscan', label: 'Load a 3D scan for "My 3D scan" (.glb, .ply or .zip)…' },
    { id: 'demoscan', label: 'Go back to the demo scan' },
  ],
  params: [
    G('Shapes'),
    S('layout', 'Layout', LAYOUTS, 0),
    S('shape', 'Shape', SHAPE_NAMES, 0),
    R('res', 'How many across', 8, 200, 56, 1),
    R('size', 'Shape size', 0.1, 1.6, 0.86),
    R('round', 'Rounded edges', 0, 1, 0.3),
    B('detail', 'Show the picture on each face'),
    G('Brightness drives'),
    R('extrude', 'Grow longer', 0, 3, 0.9),
    R('push', 'Push out', 0, 2, 0),
    R('sizeby', 'Bright ones bigger', 0, 1, 0),
    R('turnby', 'Bright ones turn', 0, 1, 0),
    R('hide', 'Hide dark ones', 0, 1, 0),
    B('invert', 'Flip it: dark parts drive instead'),
    R('motion', 'Movement pushes out', 0, 3, 0),
    R('smooth', 'Smoothing', 0, 0.95, 0.5),
    G('Motion'),
    R('wave', 'Wave', 0, 1, 0),
    R('wspeed', 'Wave speed', 0, 4, 1.2),
    R('drift', 'Float around', 0, 1, 0),
    R('spin', 'Tumble', 0, 3, 0),
    R('scatter', 'Blow apart', 0, 2, 0),
    R('pulse', 'Pulse', 0, 1, 0),
    R('fly', 'Fly speed (tunnel and cloud)', 0, 3, 0.6),
    G('Material'),
    S('mat', 'Material', MATS, 1),
    R('gloss', 'Shine', 0, 1, 0.6),
    R('edge', 'Edge lines', 0, 1, 0),
    C('edgec', 'Edge colour', '#7fe8ff'),
    R('edgew', 'Line width', 0.5, 4, 1.2),
    R('emit', 'Glow from its colour', 0, 3, 0),
    S('env', 'Reflections show', ['Studio lights', 'The picture', 'The second input'], 0),
    G('Colour'),
    S('color', 'Colour from', ['The picture', 'One colour', 'Two colours by brightness', 'Two colours by height', 'Picture with tint'], 0),
    C('c1', 'Colour A', '#9fdcff'),
    C('c2', 'Colour B', '#ff4fb8'),
    R('sat', 'Colour strength', 0, 2, 1.1),
    R('bright', 'Exposure', 0.2, 3, 1),
    G('Lights'),
    R('lturn', 'Key light direction', -180, 180, 35, 1, '°'),
    R('lheight', 'Key light height', 5, 90, 48, 1, '°'),
    R('key', 'Key light', 0, 4, 2.1),
    C('keyc', 'Key light colour', '#fff3e6'),
    R('fill', 'Fill light', 0, 2, 0.35),
    R('rim', 'Rim light', 0, 3, 0.8),
    C('rimc', 'Rim light colour', '#7ab8ff'),
    R('amb', 'Sky light', 0, 2, 0.45),
    B('shadows', 'Shadows', true),
    R('soft', 'Shadow softness', 0, 1, 0.4),
    G('Scene'),
    S('bgmode', 'Background', ['One colour', 'Studio gradient', 'The picture'], 1),
    C('bg', 'Background', '#07080d'),
    C('bg2', 'Gradient centre', '#1c2333'),
    B('floor', 'Floor', true),
    C('floorc', 'Floor colour', '#0e1018'),
    B('grid', 'Grid on the floor'),
    R('fog', 'Fog', 0, 2, 0.2),
    R('ao', 'Contact shadows', 0, 1.5, 0.9),
    G('Camera'),
    S('cam', 'Camera', ['Swing side to side', 'Orbit all the way round', 'Cinematic drift', 'Hold still'], 0),
    R('yaw', 'Turn', -180, 180, -24, 1, '°'),
    R('pitch', 'Look down', -60, 85, 14, 1, '°'),
    R('dist', 'Distance', 1, 10, 3.7),
    R('fov', 'Lens', 15, 110, 45, 1, '°'),
    R('orbit', 'Camera movement', -45, 45, 6, 1, '°/s'),
    R('touch', 'Finger turns it', 0, 2, 1),
    G('Lens'),
    R('dof', 'Depth blur', 0, 1, 0),
    R('focus', 'Focus distance', 0.5, 10, 3.6),
    R('glow', 'Glow', 0, 2, 0.5),
    R('gthr', 'Glow starts at', 0.3, 3, 1),
    R('vig', 'Vignette', 0, 1, 0.35),
    R('grain', 'Film grain', 0, 1, 0.12),
    B('sharp', 'Extra-smooth edges (slower)', true),
    G('My 3D scan'),
    S('up', 'Which way is up', ['Y is up', 'Z is up', 'Upside down'], 0),
    R('snap', 'Snap to a block grid', 0, 1, 0),
  ],
  presets: [
    { n: 'Pixel wall', p: {} },
    {
      n: 'Chrome bubbles',
      p: { shape: 1, mat: 2, hide: 0.1, sizeby: 0.45, extrude: 0, push: 0.6, res: 32, size: 1.25, glow: 0.7, rim: 1.2, gthr: 1.2 },
    },
    {
      n: 'Neon city',
      p: {
        layout: 1,
        shape: 2,
        res: 64,
        size: 0.8,
        extrude: 2.2,
        color: 3,
        c1: '#2a1cff',
        c2: '#ff3fd0',
        mat: 1,
        edge: 0.7,
        edgec: '#6ff6ff',
        emit: 0.4,
        glow: 1.1,
        fog: 0.6,
        pitch: 30,
        dist: 3.3,
        grid: true,
        bg: '#05040a',
        bg2: '#160d2a',
        floorc: '#07060c',
        lheight: 60,
        key: 1.4,
      },
    },
    {
      n: 'Planet of you',
      p: { layout: 2, res: 72, extrude: 1.1, floor: false, cam: 1, orbit: 12, dist: 3.9, pitch: 10, rim: 1.4, glow: 0.6 },
    },
    {
      n: 'Tunnel ride',
      p: {
        layout: 3,
        res: 48,
        extrude: 1,
        size: 0.9,
        fly: 1.2,
        mat: 1,
        emit: 0.6,
        fog: 0.9,
        glow: 1.2,
        cam: 2,
        floor: false,
        shadows: false,
        ao: 1.1,
        fov: 70,
      },
    },
    {
      n: 'Wire grid',
      p: {
        mat: 5,
        edge: 0.55,
        edgec: '#7fe8ff',
        extrude: 1.3,
        bgmode: 0,
        bg: '#000000',
        floor: false,
        glow: 1.3,
        gthr: 0.8,
        cam: 2,
        emit: 0.3,
      },
    },
    {
      n: 'Floating crystals',
      p: {
        layout: 4,
        shape: 4,
        res: 34,
        size: 1.25,
        spin: 0.5,
        drift: 0.6,
        mat: 3,
        dof: 0.5,
        focus: 3.4,
        glow: 0.8,
        push: 0.8,
        extrude: 0.4,
        floor: false,
        cam: 2,
        sat: 1.4,
      },
    },
    {
      n: 'Clay toy',
      p: {
        round: 0.85,
        mat: 0,
        gloss: 0.3,
        bgmode: 0,
        bg: '#d8d2c8',
        floorc: '#cfc7bb',
        keyc: '#fff1de',
        key: 2.3,
        soft: 0.8,
        ao: 1.2,
        glow: 0,
        sat: 0.95,
        rim: 0.3,
        rimc: '#ffffff',
        amb: 0.8,
        vig: 0.15,
        grain: 0.05,
        res: 36,
      },
    },
    {
      n: 'Flip tiles',
      p: {
        shape: 6,
        detail: true,
        turnby: 0.85,
        extrude: 0,
        push: 0.2,
        size: 0.96,
        res: 34,
        cam: 3,
        yaw: 0,
        pitch: 0,
        dist: 3.1,
        orbit: 0,
        floor: false,
        ao: 0.6,
        lturn: 20,
        lheight: 35,
      },
    },
    {
      n: 'Scan in blocks',
      p: {
        layout: 5,
        res: 90,
        snap: 0.85,
        size: 1,
        extrude: 0,
        mat: 0,
        gloss: 0.4,
        round: 0.2,
        ao: 1.1,
        cam: 1,
        orbit: 10,
        dist: 3.4,
        pitch: 18,
      },
    },
  ],
  frags: { cells: CELLS, ...FINISH_FRAGS },
  render(c) {
    const e = c.eng,
      gl = e.gl,
      P = c.P,
      s = c.state,
      out = c.out,
      t = c.t,
      a = c.aspect;
    const rad = Math.PI / 180;
    const L = P.layout | 0,
      sh = P.shape | 0,
      verts = SHAPE_VERTS[sh];
    // how many shapes: limited so a phone can always draw them twice (shadow + picture)
    const budget = Math.floor(2.6e6 / verts);
    const dims = r =>
      L === 2 ? [r, Math.max(2, Math.round(r / 2))] : L === 3 ? [r, Math.max(2, Math.round(r * 1.6))] : [r, Math.max(2, Math.round(r / a))];
    let res = Math.round(P.res),
      [nx, ny] = dims(res);
    if (nx * ny > budget) [nx, ny] = dims(Math.max(4, Math.floor(res * Math.sqrt(budget / (nx * ny)))));
    let N = nx * ny,
      cell = L === 2 ? Math.PI / ny / 2 : L === 3 ? Math.PI / nx : 1 / ny;
    const TL = (2 * Math.PI * ny) / nx;
    // 3D scan as the layout
    let scan = null;
    if (L === 5) {
      scan = SCANS.get(c.node.id);
      if (!scan) scan = DEMO = DEMO || demoScan();
      if (s.sver !== scan || !s.tp) {
        if (s.tp) (gl.deleteTexture(s.tp), gl.deleteTexture(s.tc));
        const W = 2048,
          H = Math.ceil(scan.n / W);
        const pf = new Float32Array(W * H * 4),
          cf = new Uint8Array(W * H * 4);
        for (let i = 0; i < scan.n; i++) {
          pf[i * 4] = scan.pos[i * 3];
          pf[i * 4 + 1] = scan.pos[i * 3 + 1];
          pf[i * 4 + 2] = scan.pos[i * 3 + 2];
          cf[i * 4] = scan.col[i * 3];
          cf[i * 4 + 1] = scan.col[i * 3 + 1];
          cf[i * 4 + 2] = scan.col[i * 3 + 2];
          cf[i * 4 + 3] = 255;
        }
        const mk = (ifmt, type, data) => {
          const tx = gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D, tx);
          gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
          gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, W, H, 0, gl.RGBA, type, data);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
          return tx;
        };
        s.tp = mk(gl.RGBA32F, gl.FLOAT, pf);
        s.tc = mk(gl.RGBA8, gl.UNSIGNED_BYTE, cf);
        s.sW = W;
        s.sver = scan;
      }
      N = Math.max(1, Math.min(scan.n, Math.round(res * res * 2.2), budget));
      cell = Math.sqrt(5 / N) * 0.5;
    }
    if (L === 4) cell *= 0.9;
    // the picture, averaged into one colour per shape and smoothed over time
    if (!s.ca || s.ca.w !== nx || s.ca.h !== ny) {
      if (s.ca) (e.free(s.ca), e.free(s.cb));
      s.ca = e.rt(nx, ny);
      s.cb = e.rt(nx, ny);
      s.first = true;
    }
    c.run('cells', s.cb, { uCellUV: [1 / nx, 1 / ny], uFirst: s.first ? 1 : 0 }, { uPrev: s.ca.tex });
    [s.ca, s.cb] = [s.cb, s.ca];
    s.first = false;

    // camera
    const o = dragOrbit(c, P, { turn: 1.6, minZoom: 0.35, maxZoom: 3 });
    const center = [
      [0, 0, 0.25],
      [0, 0.2, 0],
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ][L];
    const cam = P.cam | 0;
    let yaw = P.yaw * rad + o.dy,
      pitch = P.pitch * rad + o.dp,
      dist = P.dist / o.zm;
    if (cam === 0) yaw += Math.sin(t * 0.3) * P.orbit * rad * 5;
    else if (cam === 1) yaw += P.orbit * rad * t;
    else if (cam === 2) {
      yaw += Math.sin(t * 0.11) * 0.55 + P.orbit * rad * t * 0.4;
      pitch += Math.sin(t * 0.17 + 1) * 0.14;
      dist *= 1 + Math.sin(t * 0.07) * 0.15;
    }
    pitch = Math.max(-1.45, Math.min(1.45, pitch));
    let eye, tgt;
    if (L === 3) {
      const dr = cam === 2 ? 1 : 0;
      const ly = yaw * 0.3 + Math.sin(t * 0.3) * 0.12 * dr,
        lpi = pitch * 0.3 + Math.sin(t * 0.23) * 0.06 * dr;
      eye = [Math.sin(t * 0.5) * 0.1 * dr, Math.cos(t * 0.37) * 0.07 * dr, 1.0];
      tgt = V3.add(eye, [Math.sin(ly) * Math.cos(lpi), Math.sin(lpi), -Math.cos(ly) * Math.cos(lpi)]);
    } else {
      eye = [
        center[0] + Math.sin(yaw) * Math.cos(pitch) * dist,
        center[1] + Math.sin(pitch) * dist,
        center[2] + Math.cos(yaw) * Math.cos(pitch) * dist,
      ];
      tgt = center;
    }
    const fov = P.fov * rad;
    const VP = mul4(perspective(fov, a, 0.05, 80), lookAt(eye, tgt));
    const fwd = V3.norm(V3.sub(tgt, eye));
    const right = V3.norm(V3.cross(fwd, [0, 1, 0]));

    // lights
    const lt = P.lturn * rad,
      lh = P.lheight * rad;
    let Ld = [Math.cos(lh) * Math.sin(lt), Math.sin(lh), Math.cos(lh) * Math.cos(lt)];
    if (L === 3) Ld = V3.norm(V3.add(V3.mul(fwd, -1), [0.25, 0.45, 0]));
    const fillD = V3.norm(V3.add(V3.mul(fwd, -0.8), [-Ld[0] * 0.8, 0.2, -Ld[2] * 0.3]));
    const rimD = V3.norm(V3.add(fwd, [0, 0.6, 0]));
    const bg = hx(P.bg),
      bg2 = hx(P.bg2),
      floorc = hx(P.floorc);
    const mix3 = (x, y, k) => x.map((v, i) => v + (y[i] - v) * k);
    const fogC = P.bgmode === 0 ? bg : P.bgmode === 1 ? mix3(bg, bg2, 0.4) : [0.03, 0.03, 0.04];
    // shadow box around the scene
    const Rb =
      [1.25 * Math.max(a, 1) + 0.35, 1.3 * Math.max(a, 1) + 0.4, 1.9, 2.2, 1.35 * Math.max(a, 1) + 0.5, 1.7][L] +
      P.extrude * 0.35 +
      P.scatter * 0.9 +
      P.push * 0.4 +
      P.drift * 0.2 +
      P.wave * 0.3;
    const lview = lookAt(V3.add(center, V3.mul(Ld, Rb * 3)), center, Math.abs(Ld[1]) > 0.99 ? [0, 0, 1] : [0, 1, 0]);
    const LVP = mul4(ortho(-Rb, Rb, -Rb, Rb, 0.1, Rb * 6), lview);
    const floorY = [-1.06, 0, -1.6 - P.extrude * 0.3, 0, -1.3, -1.06][L];

    const U = {
      uGrid: [nx, ny],
      uLayout: L,
      uShape: sh,
      uAspect: a,
      uTime: t,
      uCell: cell,
      uSWid: s.sW || 1,
      uSStride: scan ? scan.n / N : 1,
      uUp: P.up,
      uSnap: P.snap,
      uTL: TL,
      uDepthC: 1,
      uSize: P.size,
      uExtrude: P.extrude,
      uPush: P.push,
      uSizeBy: P.sizeby,
      uTurnBy: P.turnby,
      uHide: P.hide,
      uInvert: P.invert ? 1 : 0,
      uMotion: P.motion,
      uWave: P.wave,
      uWSpeed: P.wspeed,
      uDrift: P.drift,
      uSpin: P.spin,
      uScatter: P.scatter,
      uPulse: P.pulse,
      uFly: P.fly,
      uColMode: P.color,
      uSat: P.sat,
      uBright: P.bright,
      uC1: hx(P.c1),
      uC2: hx(P.c2),
      uFloorPass: 0,
      uFloorY: floorY,
      uFloorR: Rb * 5,
      uFloorC: floorc,
      uFloorXZ: [center[0], center[2]],
      uMat: P.mat,
      uEdgeW: P.edgew,
    };
    const samp = { uCells: s.ca.tex, uSP: s.tp || e.black, uSC: s.tc || e.black };
    const open = sh === 7 || (P.mat | 0) === 5; // see-through shapes are drawn from both sides

    // 1. shadow map from the key light
    const SM = shadowTarget(e, s, 2048);
    const shOn = P.shadows && L !== 3;
    if (shOn) {
      const sp = e.program('inst3d:shadow', { vert: VERT, frag: SHADOW_FRAG });
      if (!sp) return;
      gl.bindFramebuffer(gl.FRAMEBUFFER, SM.fbo);
      gl.viewport(0, 0, SM.size, SM.size);
      gl.disable(gl.SCISSOR_TEST);
      gl.disable(gl.BLEND);
      gl.clearDepth(1);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LESS);
      if (open) gl.disable(gl.CULL_FACE);
      else (gl.enable(gl.CULL_FACE), gl.cullFace(gl.FRONT));
      gl.useProgram(sp.prog);
      e.setUniforms(sp, U, samp);
      setMat(e, sp, 'uVP', LVP);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, verts, N);
    }

    // 2. the scene: background, floor, shapes
    const k = P.sharp ? 1.5 : 1;
    const tg = sceneTargets(e, s, Math.round(out.w * k), Math.round(out.h * k));
    gl.bindFramebuffer(gl.FRAMEBUFFER, tg.fbo);
    gl.viewport(0, 0, tg.w, tg.h);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    const bp = e.program('inst3d:bg', { frag: BG_FRAG });
    const pic = c.ins[0]?.tex || e.black;
    if (bp) {
      gl.useProgram(bp.prog);
      e.setUniforms(bp, { uBgMode: P.bgmode, uAspect: a, uPack: tg.pack ? 1 : 0, uFar: 80, uBg1: bg, uBg2: bg2 }, { uPic: pic });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    const mp = e.program('inst3d:main', { vert: VERT, frag: FRAG });
    if (!mp) return;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.useProgram(mp.prog);
    const env = P.env === 2 ? c.ins[1]?.tex || pic : pic;
    const MU = {
      ...U,
      uGloss: P.gloss,
      uEmit: P.emit,
      uEdge: P.edge,
      uEdgeC: hx(P.edgec),
      uRound: P.round,
      uDetail: P.detail ? 1 : 0,
      uGridOn: P.grid ? 1 : 0,
      uPack: tg.pack ? 1 : 0,
      uEye: eye,
      uFwd: fwd,
      uL: Ld,
      uKeyC: hx(P.keyc),
      uFillD: fillD,
      uRimD: rimD,
      uRimC: hx(P.rimc),
      uSkyC: mix3([0.62, 0.7, 0.85], bg2, 0.35),
      uGndC: mix3([0.2, 0.18, 0.17], floorc, 0.5),
      uFogC: fogC,
      uKey: P.key,
      uFill: P.fill,
      uRim: P.rim,
      uAmb: P.amb,
      uFog: P.fog,
      uShadowOn: shOn ? 1 : 0,
      uSoft: P.soft,
      uShSize: SM.size,
      uBias: 0.006 / (Rb * 6),
      uEnvMode: P.env > 0 ? 1 : 0,
      uBgMode: P.bgmode,
      uBg1: bg,
      uBg2: bg2,
      uRight: right,
      uUpV: V3.cross(right, fwd),
      uVPs: [tg.w, tg.h],
    };
    e.setUniforms(mp, MU, { ...samp, uPic: pic, uEnv: env, uShadow: SM.tex });
    setMat(e, mp, 'uVP', VP);
    setMat(e, mp, 'uLVP', LVP);
    if (P.floor && L !== 3) {
      e.setUniforms(mp, { uFloorPass: 1 }, {});
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      e.setUniforms(mp, { uFloorPass: 0 }, {});
    }
    if (open) gl.disable(gl.CULL_FACE);
    else (gl.enable(gl.CULL_FACE), gl.cullFace(gl.BACK));
    gl.drawArraysInstanced(gl.TRIANGLES, 0, verts, N);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);

    // 3. contact shadows, depth blur, glow, film look -> output
    finishScene(c, s, tg, { uTanF: Math.tan(fov / 2) });
  },
  dispose(st, e) {
    const gl = e.gl;
    freeSceneTargets(e, st);
    if (st.ca) (e.free(st.ca), e.free(st.cb), (st.ca = st.cb = null));
    if (st.tp) (gl.deleteTexture(st.tp), gl.deleteTexture(st.tc), (st.tp = st.tc = null));
  },
});
