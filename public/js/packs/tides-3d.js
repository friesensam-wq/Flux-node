// Fractured Tides: any picture or video as a landscape of hundreds of thousands of fine points, folding and breaking
// like a sea, with the points a machine would follow marked on it. One node; everything inside it runs in order:
//   1 analysis (brightness, local contrast, edges, depth)      a picture, kept and eased in time
//   2 the surface: those plus layered, warped noise and waves   a picture of positions
//   3 a solid mesh of it, which can be seen, hides what is behind, and breaks up into the same pieces as the points
//   4 the points themselves, each placed and coloured by the graphics card from 1, 2 and the source
//   5 followed features, their links and labels, the box, the read-outs and the three small panels
import { R, S, C, B, G, hexRGB } from '../kit.js';
import { dragOrbit } from '../touch.js';
import { setMat } from '../r3d.js';
import { box, I4, emptyScene } from '../geo/core.js';
import {
  keep,
  dropKept,
  setPorts,
  orbitCam,
  NOISE,
  analyse,
  Tracker,
  neighbours,
  Marks,
  quality,
  dataPic,
  readFloats,
  NDC,
  signed,
} from '../fields.js';

export const TIDE_NODES = [];

// ---------------------------------------------------------------- 2 the surface
// xyz is how far each spot of the picture has moved from where it lies flat; w is how much of it the mask lets through.
const SURF = `#version 300 es
precision highp float; precision highp int; in vec2 vUv; out vec4 o; uniform float uSeed; ${NOISE}
uniform sampler2D uAna,uDisp,uMask; uniform float uHasDisp,uHasMask,uHasD,uAspect,uT,uDepth,uAmt,uScale,uOct,uTurb,uWarp,uFold,uRelief;
void main(){ vec4 a=texture(uAna,vUv); vec2 xy=(vUv-.5)*2.*vec2(uAspect,1.);
  vec3 q=vec3(xy*uScale,uT*.22);
  // bend the space the noise lives in by more noise, so its hills shear and curl instead of sitting there
  vec3 w=vec3(fbmN(q*.8+vec3(3.1,7.7,0.),3.),fbmN(q*.8+vec3(11.3,1.9,4.),3.),0.)-vec3(.5,.5,0.); q.xy+=w.xy*uWarp*2.4;
  float n=fbmN(q,uOct)-.5;
  // turbulence is the same noise folded over at its middle, which leaves sharp crests
  float r=0.,am=.55; vec3 p=q*1.7+5.; for(int i=0;i<4;i++){ float v=1.-abs(2.*n3(p)-1.); r+=am*v*v; am*=.5; p=p*2.07+vec3(3.7,1.3,uT*.05); }
  float lift=(uHasD>.5?a.a:a.r)-.42; float live=.35+a.g*1.1+a.r*.5;
  float z=lift*uDepth+n*uAmt*1.9*live+(r-.42)*uTurb*.75*live-a.b*uRelief*.35;
  if(uHasDisp>.5) z+=(dot(texture(uDisp,vUv).rgb,vec3(1./3.))-.5)*uAmt*2.;
  // waves that travel across it. Each carries the surface forward as well as up, so a steep one leans, curls and falls over
  vec2 m=vec2(0.); float roll=0.;
  for(int i=0;i<3;i++){ float fi=float(i), an=.5+fi*1.9+rnd(uint(i),3U)*1.2, k=(2.1+fi*1.7)*sqrt(uScale*.7); vec2 d=vec2(cos(an),sin(an));
    float ph=dot(d,xy)*k+w.x*uWarp*5.+n*3.-uT*(.55+.25*fi), A=uFold*.2/(1.+fi*.8)*(.4+1.2*live*.7); roll+=A*cos(ph); m-=d*A*1.5*sin(ph); }
  o=vec4(m+w.xy*uWarp*.12,z+roll,uHasMask>.5?smoothstep(.02,.6,dot(texture(uMask,vUv).rgb,vec3(1./3.))):1.); }`;

// Where a spot of the picture is in space, for the mesh, the points and the markers alike: the surface, and on top of
// it the pieces that have come away. A piece is a cell of a warped pattern; whether it is loose, and how far, changes
// slowly, so parts break off, hang there and settle back.
const PLACE = `uniform float uSeed; ${NOISE}
uniform sampler2D uSurf; uniform float uAspect,uFrag,uT,uCells,uBurst;
vec3 flat3(vec2 uv){ return vec3((uv-.5)*2.*vec2(uAspect,1.),0.); }
vec3 place(vec2 uv){ return flat3(uv)+textureLod(uSurf,uv,0.).xyz; }
float rim(vec2 uv){ vec2 e=min(uv,1.-uv)*vec2(uAspect,1.); return 1.-smoothstep(0.,.02+.24*n3(vec3(uv*vec2(uAspect,1.)*7.,1.3)),min(e.x,e.y)); }
vec4 piece(vec2 uv){ vec2 g=uv*vec2(uAspect,1.)*uCells; vec3 w=vec3(n3(vec3(g*.9,.5)),n3(vec3(g*.9+31.,.5)),0.)-.5; g+=w.xy*1.5; vec2 c=floor(g);
  if(h31(vec3(c,9.))>.55){ c=floor(g*2.)+400.; }
  float a=h31(vec3(c,1.)), f=n3(vec3(c*.17+7.,uT*.12)), v=a*.45+f*.55+rim(uv)*.3; float loose=smoothstep(1.02-uFrag*.85,1.3-uFrag*.85,v)*step(.001,uFrag);
  return vec4(c,a,loose); }
vec3 drift(vec4 c,vec3 p,vec2 uv){ if(c.w<=0.) return p; vec3 h=vec3(h31(vec3(c.xy,2.)),h31(vec3(c.xy,3.)),h31(vec3(c.xy,4.)));
  vec3 d=vec3((h.xy-.5)*.7+(uv-.5)*.5,.25+h.z*.9*(h.x>.35?1.:-1.)); float t=uT*(.25+h.y*.5)+h.x*40.;
  float k=c.w*c.w*(.5+uFrag)*(.7+uBurst); return p+d*k+vec3(sin(t),cos(t*.8),sin(t*.6+1.))*.05*c.w; }
vec3 onMap(vec3 q){ return drift(piece(q.xy),place(q.xy),q.xy)+vec3(0.,0.,q.z); }`;

// ---------------------------------------------------------------- 3 the mesh
const MESH_VERT = `#version 300 es
precision highp float; precision highp int; ${PLACE}
uniform mat4 uVP; uniform vec2 uGrid; uniform vec3 uEye,uFwd; out vec2 vUv,vG; out vec3 vP; out float vZ,vM; flat out float vL;
void main(){ int id=gl_VertexID, q=id/6, k=id%6, nx=int(uGrid.x); vec2 ij=vec2(float(q%nx),float(q/nx));
  vec2 o=k==0?vec2(0.):(k==1||k==3)?vec2(1.,0.):(k==2||k==4)?vec2(0.,1.):vec2(1.); vec2 uv=(ij+o)/uGrid, mid=(ij+.5)/uGrid;
  vec4 c=piece(mid); vec3 p=drift(c,place(uv),mid); vUv=uv; vG=ij+o; vP=p; vZ=dot(p-uEye,uFwd); vL=c.w; vM=textureLod(uSurf,mid,0.).w;
  gl_Position=uVP*vec4(p,1.); }`;
const MESH_FRAG = `#version 300 es
precision highp float; in vec2 vUv,vG; in vec3 vP; in float vZ,vM; flat in float vL; uniform sampler2D uS; uniform float uVis,uFar,uMode,uWire; out vec4 o;
void main(){ if(vM<.05||vL>.92) discard; if(uMode>.5){ o=vec4(vec3(1.-clamp(vZ/uFar,0.,1.)),1.); return; }
  vec3 n=normalize(cross(dFdx(vP),dFdy(vP))); float li=.25+.75*abs(dot(n,normalize(vec3(-.4,.6,.7)))); vec3 c=texture(uS,vUv).rgb;
  vec2 g=abs(fract(vG-.5)-.5)/max(fwidth(vG),1e-4); float w=1.-clamp(min(g.x,g.y)-.3,0.,1.); float a=mix(1.,w,uWire)*uVis*(1.-vL);
  o=vec4(c*mix(li,.35+.65*li,uWire)*a,0.); }`;

// ---------------------------------------------------------------- 4 the points
const DUST_VERT = `#version 300 es
precision highp float; precision highp int; ${PLACE}
uniform sampler2D uS,uAna; uniform mat4 uVP; uniform vec3 uEye,uFwd; uniform float uSize,uOpa,uThick,uH,uRef,uCover,uMode,uGain,uDark,uFaint; uniform vec2 uStep;
out vec4 vC; out float vZ,vR;
void main(){ uint id=uint(gl_VertexID); vec2 uv=r2(id); gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=1.; vC=vec4(0.); vZ=0.; vR=1.;
  float a=rnd(id,1U), b=rnd(id,2U), d=rnd(id,3U), e=rnd(id,4U); vec4 an=textureLod(uAna,uv,0.); vec3 c=textureLod(uS,uv,0.).rgb; float l=dot(c,vec3(.299,.587,.114));
  float mk=textureLod(uSurf,uv,0.).w; if(mk<=b) return;
  // fewer in the dark, everywhere there is something to see
  float want=mix(1.,clamp(.22+l*1.25+an.b*.7+an.g*.4,0.,1.),uDark); if(a>want) return;
  vec4 pc=piece(uv); vec3 p0=place(uv), px=place(uv+vec2(uStep.x,0.)), py=place(uv+vec2(0.,uStep.y)); vec3 n=normalize(cross(px-p0,py-p0));
  vec3 p=drift(pc,p0,uv);
  // most points lie on the surface; the rest make its thickness, in thinner and thinner layers behind it
  float lay=d<.62?0.:pow((d-.62)/.38,1.6); float sgn=e<.8?-1.:.6; p+=n*lay*sgn*uThick*(.5+l); p+=n*(b-.5)*.006;
  // dust: the edges and the loose pieces shed single points, which hang in the air round them
  float shed=max(rim(uv)*.8,pc.w)*uFrag+uFrag*.06; vec3 r=vec3(rnd(id,5U),rnd(id,6U),rnd(id,7U))-.5; float s=smoothstep(1.-shed*.7,1.,e);
  float t=uT*.3+a*30.; p+=(r*vec3(.8,.8,1.6)+.12*vec3(sin(t),cos(t*1.3),sin(t*.7)))*s*(.25+pc.w*.6)*(1.+uBurst);
  vec4 q=uVP*vec4(p,1.); if(q.w<.04) return;
  float slope=.4+.75*abs(dot(n,normalize(vec3(-.45,.55,.75)))), z=dot(p-uEye,uFwd);
  float sz=uSize*uH/1080.*(.65+.8*l*b+.35*a)*clamp(uRef/q.w,.35,2.4); float cov=min(sz*sz,1.); sz=clamp(sz,1.,uH*.02);
  float al=uOpa*uCover*cov*(.45+.75*l+.35*an.b)*(1.-.55*lay)*(1.-.4*s); vC=vec4((c+uFaint*vec3(.8,.9,1.)*(1.-l))*uGain*slope,al); vZ=z; vR=sz; gl_PointSize=sz+(sz>1.5?1.:0.); gl_Position=q; }`;
const DUST_FRAG = `#version 300 es
precision highp float; in vec4 vC; in float vZ,vR; uniform float uMode,uFar; out vec4 o;
void main(){ float a=1.; if(vR>1.5){ float d=length(gl_PointCoord-.5)*(vR+1.); a=clamp(vR*.5+.5-d,0.,1.); if(a<=0.) discard; }
  if(uMode>.5){ o=vec4(vec3(1.-clamp(vZ/uFar,0.,1.)),1.); return; } o=vec4(vC.rgb*vC.a*a,0.); }`;

// ---------------------------------------------------------------- small pictures for the processor and the other outputs
// the brightness the tracker looks at, and how far forward each spot is
const SMALL = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uAna,uSurf; uniform vec2 uPx; uniform float uZr;
void main(){ float l=0.; for(int i=0;i<4;i++) l+=texture(uAna,vUv+(vec2(float(i&1),float(i>>1))-.5)*uPx).r*.25; o=vec4(l,texture(uAna,vUv).b,clamp(texture(uSurf,vUv).z/uZr*.5+.5,0.,1.),1.); }`;
const SHOW = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uAna,uSurf; uniform float uWhat,uZr;
void main(){ if(uWhat<.5) o=vec4(vec3(texture(uAna,vUv).b),1.); else { vec4 s=texture(uSurf,vUv); o=vec4(vec3(clamp(s.z/uZr*.5+.5,0.,1.)),1.); } }`;
const COPY = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uT; void main(){ o=texture(uT,vUv); }`;

// ---------------------------------------------------------------- 5 the panels
const PANEL = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uS,uAna,uSurf; uniform float uWhat,uThr,uZr; uniform vec2 uSz; uniform vec3 uGreen;
void main(){ vec2 e=min(vUv,1.-vUv)*uSz; float fr=1.-smoothstep(.9,1.6,min(e.x,e.y)); vec3 c=vec3(0.); float a=0.;
  if(uWhat<.5){ c=texture(uS,vUv).rgb; a=.92; }
  else if(uWhat<1.5){ float l=texture(uAna,vUv).r, t=smoothstep(uThr-.02,uThr+.02,l); c=vec3(vUv.x<.5?l:t); a=max(c.r,.12)*.92; }
  else { float ed=smoothstep(.12,.5,texture(uAna,vUv).b), z=texture(uSurf,vUv).z/uZr*9.; float g=abs(fract(z)-.5)/max(fwidth(z),1e-4); float ln=(1.-clamp(g,0.,1.))*.55; c=vec3(ed)+uGreen*ln*(1.-ed); a=max(ed,ln); }
  o=vec4(mix(c*a,vec3(.85),fr*.8),max(a,fr*.8)); }`;

const DEG = Math.PI / 180,
  EXT = ['Fragmentation', 'Displacement', 'Turbulence', 'Camera turn', 'Camera distance', 'Animation speed'];

TIDE_NODES.push({
  type: 'fracturedtides',
  label: 'Fractured Tides',
  cat: 'd3',
  shelf: 'pointcloud',
  inputs: 6,
  inputNames: ['picture', 'depth map', 'displacement', 'mask', 'sound', 'control'],
  sigIn: [4, 5],
  outPorts: ['picture', 'point cloud', 'depth', 'tracking', 'edges', 'displacement'],
  depth: true,
  desc: 'Turns any picture or video into a sea of hundreds of thousands of fine points in black space: bright parts rise, waves fold and curl through it, and pieces break off and hang in the air. Green markers follow real details of the picture and link to their neighbours; red ones carry numbers. Wire a signal into sound or control to move it. The dots on the right give its point cloud (for the 3D nodes), depth, tracking, edges and displacement.',
  params: [
    G('Points'),
    R('count', 'Particle count', 10000, 1000000, 320000, 1000),
    R('size', 'Particle size', 0.3, 6, 1.25, 0.05),
    R('opacity', 'Particle opacity', 0, 2, 1),
    R('res', 'Sampling resolution', 64, 1024, 384, 16),
    R('dark', 'Thin out the dark parts', 0, 1, 0.85),
    R('faint', 'Faint light in the dark parts', 0, 0.5, 0.1),
    S('quality', 'Detail', ['Automatic (follows your device)', 'Always full', 'Light'], 0),
    G('Surface'),
    R('depth', 'Surface depth', -3, 3, 0.6),
    R('disp', 'Displacement strength', 0, 3, 0.65),
    R('thick', 'Surface thickness', 0, 1, 0.16),
    R('fold', 'Folding and curling', 0, 2, 0.6),
    R('mesh', 'Mesh visibility', 0, 1, 0.1),
    S('meshkind', 'Mesh', ['Solid', 'Wire'], 0),
    B('hide', 'The front hides what is behind it', true),
    G('Noise and movement'),
    R('nscale', 'Fractal noise scale', 0.2, 6, 1.5),
    R('oct', 'Noise octaves', 1, 8, 5, 1),
    R('turb', 'Turbulence', 0, 3, 0.7),
    R('warp', 'Domain warp', 0, 2, 0.55),
    R('speed', 'Animation speed', 0, 4, 1),
    R('frag', 'Fragmentation', 0, 1, 0.34),
    R('cells', 'Size of the pieces', 0.03, 0.6, 0.16),
    G('Tracking'),
    R('tracks', 'Tracking point count', 0, 400, 130, 1),
    R('radius', 'Connection radius', 0, 1.5, 0.42),
    R('near', 'Neighbour count', 0, 8, 3, 1),
    R('lw', 'Line thickness', 0.5, 5, 1, 0.1),
    R('msize', 'Marker size', 2, 30, 7, 0.5),
    C('mcol', 'Marker colour', '#8dff2a'),
    R('reds', 'Red markers', 0, 60, 14, 1),
    C('rcol', 'Red marker colour', '#ff1f35'),
    B('ids', 'Numbers on the red markers', true),
    G('Read-outs'),
    B('volume', 'Bounding volume', true),
    B('tele', 'Telemetry', true),
    B('p1', 'Panel 1: the source', true),
    B('p2', 'Panel 2: brightness and threshold', true),
    B('p3', 'Panel 3: edges and relief', true),
    R('thr', 'Threshold', 0, 1, 0.5),
    G('Camera'),
    R('orbit', 'Camera rotation', -60, 60, 5, 0.5, '°/s'),
    R('yaw', 'Starting angle', -180, 180, -22, 1, '°'),
    R('sweep', 'Swing instead of going round', 0, 90, 34, 1, '°'),
    R('elev', 'Camera elevation', -89, 89, 24, 1, '°'),
    R('roll', 'Roll', -90, 90, 0, 1, '°'),
    R('dist', 'Camera distance', 0.2, 10, 3.1),
    R('fov', 'Perspective', 15, 110, 46, 1, '°'),
    R('touch', 'Finger turns it', 0, 2, 1),
    C('bg', 'Background colour', '#000000'),
    G('Signals'),
    R('audio', 'How much the sound does', 0, 2, 1),
    S('extto', 'Control moves', EXT, 0),
    R('extamt', 'How far', -2, 2, 1),
    R('seed', 'Random seed', 0, 999, 7, 1),
  ],
  presets: [
    {
      n: 'Quiet relief',
      p: {
        depth: 0.7,
        disp: 0.2,
        turb: 0.2,
        fold: 0.12,
        frag: 0.08,
        warp: 0.25,
        elev: 14,
        sweep: 24,
        reds: 6,
        tracks: 60,
        p2: false,
        p3: false,
      },
    },
    { n: 'Heavy sea', p: { depth: 0.6, disp: 1.1, turb: 0.8, fold: 1.5, frag: 0.2, warp: 1, elev: 34, dist: 3.3, speed: 1.4, mesh: 0.16 } },
    {
      n: 'Broken terrain',
      p: { depth: 0.9, disp: 0.7, turb: 1.5, fold: 0.25, frag: 0.62, cells: 0.2, elev: 38, sweep: 0, orbit: 7, thick: 0.35 },
    },
    {
      n: 'Survey',
      p: {
        depth: 1.1,
        disp: 0.3,
        turb: 0.4,
        fold: 0.1,
        frag: 0.12,
        mesh: 0.5,
        meshkind: 1,
        opacity: 0.6,
        tracks: 260,
        near: 4,
        reds: 24,
        elev: 52,
      },
    },
    {
      n: 'Only dust',
      p: {
        frag: 0.95,
        thick: 0.6,
        mesh: 0,
        size: 1.6,
        hide: false,
        tracks: 0,
        reds: 0,
        volume: false,
        tele: false,
        p1: false,
        p2: false,
        p3: false,
      },
    },
    {
      n: 'Inside it',
      p: { dist: 0.75, fov: 85, elev: 8, sweep: 0, orbit: 9, thick: 0.4, size: 0.9, disp: 1, frag: 0.45, p1: false, p2: false, p3: false },
    },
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
      src = c.ins[0]?.tex,
      asp = c.aspect,
      dt = Math.max(0, Math.min(0.1, c.t - (s.t0 ?? c.t)));
    s.t0 = c.t;
    // the two signals
    const snd = (c.sig(4) ?? 0) * P.audio;
    s.snd = Math.max(snd, (s.snd || 0) * Math.exp(-dt * 5));
    const x = (c.sig(5) ?? 0) * P.extamt;
    let turnBy = 0;
    if (P.extto === 0) P.frag = Math.max(0, Math.min(1, P.frag + x));
    else if (P.extto === 1) P.disp += x * 1.5;
    else if (P.extto === 2) P.turb += x * 1.5;
    else if (P.extto === 3) turnBy = x * 180;
    else if (P.extto === 4) P.dist = Math.max(0.15, P.dist * 2 ** x);
    else P.speed = Math.max(0, P.speed + x * 2);
    P.disp += s.snd * 0.7;
    P.turb += s.snd * 0.9;
    // its own clock, so changing the speed changes the pace and does not jump it to another moment
    s.clock = s.clock === undefined ? c.t * P.speed : s.clock + dt * P.speed;
    const T = s.clock;

    const w = Math.max(16, Math.round(Math.min(P.res, asp >= 1 ? 1024 : 1024 * asp))),
      h = Math.max(16, Math.round(w / asp)),
      ana = analyse(c, src, c.ins[1]?.tex, w, h, dt),
      surf = keep(c, 'surf', w, h);
    e.pass(
      'tides:surf',
      SURF,
      surf,
      {
        uSeed: P.seed,
        uHasDisp: c.ins[2] ? 1 : 0,
        uHasMask: c.ins[3] ? 1 : 0,
        uHasD: c.ins[1] ? 1 : 0,
        uAspect: asp,
        uT: T,
        uDepth: P.depth,
        uAmt: P.disp,
        uScale: P.nscale,
        uOct: P.oct,
        uTurb: P.turb,
        uWarp: P.warp,
        uFold: P.fold,
        uRelief: 0.4 * Math.min(1, P.disp),
      },
      { uAna: ana.tex, uDisp: c.ins[2]?.tex || e.black, uMask: c.ins[3]?.tex || e.black },
    );
    const zr = Math.max(0.3, Math.abs(P.depth) * 0.6 + P.disp * 1.1 + P.turb * 0.5 + P.fold * 0.45);

    // the camera
    const o = dragOrbit(c, P, { turn: 1.8, minZoom: 0.25, maxZoom: 6 }),
      ang = P.sweep > 0 ? P.sweep * Math.sin((c.t * P.orbit * DEG * 60) / Math.max(P.sweep, 1)) : c.t * P.orbit,
      cam = orbitCam({
        yaw: (P.yaw + ang + turnBy) * DEG + o.dy,
        pitch: P.elev * DEG + o.dp + Math.sin(c.t * 0.21) * 0.05,
        roll: P.roll * DEG,
        dist: P.dist / o.zm,
        fov: P.fov * DEG,
        aspect: asp,
      });
    const far = P.dist / o.zm + 2.5,
      place = { uSeed: P.seed, uAspect: asp, uFrag: P.frag, uT: T, uCells: 1 / P.cells, uBurst: s.snd * 0.8 },
      view = { uEye: cam.eye, uFwd: cam.fwd, uFar: far };

    const bg = hexRGB(P.bg);
    const n = Math.max(1000, Math.round(P.count * quality(c, P.quality | 0))),
      gx = Math.min(w, 288),
      gy = Math.max(2, Math.round(gx / asp));
    s.n = n;
    // 3 and 4, once for the picture and, when something is wired to it, once for depth
    const world = (to, mode) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo);
      gl.viewport(0, 0, to.w, to.h);
      gl.disable(gl.SCISSOR_TEST);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.clearDepth(1);
      gl.clearColor(...(mode ? [0, 0, 0] : bg), 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      const mp = e.program('tides:mesh', { vert: MESH_VERT, frag: MESH_FRAG }),
        dp = e.program('tides:dust', { vert: DUST_VERT, frag: DUST_FRAG });
      if (!mp || !dp) return c.fail();
      gl.useProgram(mp.prog);
      setMat(e, mp, 'uVP', cam.VP);
      e.setUniforms(
        mp,
        { ...place, ...view, uGrid: [gx, gy], uVis: P.mesh, uMode: mode, uWire: P.meshkind },
        { uSurf: surf.tex, uS: src || e.black },
      );
      if (mode || P.hide) {
        // set back a little, so the points lying on it are in front of it
        if (!mode) gl.colorMask(false, false, false, false);
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(2, 60);
        gl.drawArrays(gl.TRIANGLES, 0, gx * gy * 6);
        gl.disable(gl.POLYGON_OFFSET_FILL);
        gl.colorMask(true, true, true, true);
      }
      if (!mode && P.mesh > 0.001) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.depthMask(false);
        gl.drawArrays(gl.TRIANGLES, 0, gx * gy * 6);
      }
      gl.useProgram(dp.prog);
      setMat(e, dp, 'uVP', cam.VP);
      // what the points add up to stays the same when there are more of them or they are bigger
      const k = to.h / 1080,
        // (the light of all the points over the area the picture covers on screen)
        side = (to.h / cam.tan / (P.dist / o.zm)) * 1,
        cover = (n * 0.5 * (P.size * k) ** 2) / (side * side * asp),
        gain = Math.min(2.2, 1.25 / cover);
      e.setUniforms(
        dp,
        {
          ...place,
          ...view,
          uSize: P.size,
          uOpa: P.opacity,
          uThick: P.thick,
          uH: to.w < to.h ? to.w * 1.2 : to.h,
          uRef: P.dist / o.zm,
          uCover: gain,
          uMode: mode,
          uGain: 1 + s.snd * 0.35,
          uDark: P.dark,
          uFaint: P.faint,
          uStep: [1.5 / w, 1.5 / h],
        },
        { uSurf: surf.tex, uS: src || e.black, uAna: ana.tex },
      );
      if (mode) {
        gl.disable(gl.BLEND);
        gl.depthMask(true);
      } else {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.depthMask(false);
      }
      gl.drawArrays(gl.POINTS, 0, n);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
    };
    world(out, 0);

    // 5 what is followed. The processor sees a small copy, a frame or two late; the markers are put on the surface by
    // the graphics card, so they sit on it exactly whatever the delay.
    const tw = asp >= 1 ? 176 : Math.round(176 * Math.max(asp, 0.5)),
      th = Math.round(tw / asp),
      small = keep(c, 'small', tw, th, { eightBit: true });
    let pts = s.pts || [];
    if (P.tracks > 0 || P.reds > 0 || P.volume || P.tele || c.wants(3)) {
      e.pass('tides:small', SMALL, small, { uPx: [1 / tw, 1 / th], uZr: zr }, { uAna: ana.tex, uSurf: surf.tex });
      s.hold ||= {};
      const buf = e.readSmallLater(small, tw, th, s.hold, c.t);
      s.track ||= new Tracker();
      if (s.hold.fresh) {
        const L = (s.L = s.L?.length === tw * th ? s.L : new Float32Array(tw * th));
        let lo = 255,
          hi = 0;
        for (let i = 0; i < L.length; i++) {
          L[i] = buf[i * 4];
          const z = buf[i * 4 + 2];
          if (z < lo) lo = z;
          if (z > hi) hi = z;
        }
        const zOf = v => ((v / 255) * 2 - 1) * zr;
        s.zlo = s.zlo === undefined ? zOf(lo) : s.zlo + (zOf(lo) - s.zlo) * 0.1;
        s.zhi = s.zhi === undefined ? zOf(hi) : s.zhi + (zOf(hi) - s.zhi) * 0.1;
        const want = Math.round(Math.max(P.tracks, P.reds));
        s.track.step(L, tw, th, want, Math.max(2, Math.sqrt((tw * th) / Math.max(want, 1)) * 0.42), dt);
        s.zAt = (px, py) => zOf(buf[(Math.min(th - 1, Math.round(py)) * tw + Math.min(tw - 1, Math.round(px))) * 4 + 2]);
      }
      pts = s.pts = s.track.ease(Math.max(dt, 0.001));
    }
    const m = (s.marks ||= new Marks()).clear(),
      g = hexRGB(P.mcol),
      red = hexRGB(P.rcol),
      white = [1, 1, 1],
      N = pts.length,
      Q = new Float32Array(N * 3),
      uv = pts.map((p, i) => {
        const u = (p.x + 0.5) / tw,
          v = (p.y + 0.5) / th;
        Q[i * 3] = (u - 0.5) * 2 * asp;
        Q[i * 3 + 1] = (v - 0.5) * 2;
        Q[i * 3 + 2] = s.zAt ? s.zAt(p.x, p.y) : 0;
        return [u, v, 0.012];
      });
    const links = P.tracks > 0 ? neighbours(Q, Math.min(N, 400), P.radius, P.near | 0) : [];
    for (const [i, j, k] of links) m.line(uv[i], uv[j], g, 0.4 + 0.6 * k * Math.min(pts[i].a, pts[j].a), P.lw, 1);
    // the red ones are the points that have been followed longest and stand out most, and keep the part while they last
    if (P.reds > 0 && N) {
      s.red ||= new Set();
      const by = new Map(pts.map((p, i) => [p.id, i]));
      for (const id of s.red) if (!by.has(id)) s.red.delete(id);
      const order = pts.map((p, i) => [p, i]).sort((a, b) => b[0].s - a[0].s);
      for (const [p, i] of order) {
        if (s.red.size >= P.reds) break;
        let clear = p.on && !s.red.has(p.id);
        for (const id of s.red) {
          const j = by.get(id);
          if (clear && Math.hypot(Q[j * 3] - Q[i * 3], Q[j * 3 + 1] - Q[i * 3 + 1]) < 0.9 / Math.sqrt(P.reds)) clear = false;
        }
        if (clear) s.red.add(p.id);
      }
      const R0 = [...s.red].slice(0, P.reds).map(id => by.get(id));
      // leaders: from each to the nearest one not yet joined, which walks through them all without crossing much
      const left = new Set(R0.slice(1));
      let at = R0[0];
      while (left.size) {
        let best = -1,
          bd = 1e9;
        for (const j of left) {
          const d = Math.hypot(Q[j * 3] - Q[at * 3], Q[j * 3 + 1] - Q[at * 3 + 1], Q[j * 3 + 2] - Q[at * 3 + 2]);
          if (d < bd) ((bd = d), (best = j));
        }
        if (bd < 1.6) m.line(uv[at], uv[best], white, 0.6 * Math.min(pts[at].a, pts[best].a), P.lw * 0.8, 1);
        left.delete(best);
        at = best;
      }
      s.redIdx = R0;
    } else s.redIdx = [];
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo);
    gl.viewport(0, 0, out.w, out.h);
    const onSurface = {
      key: ':tides',
      map: PLACE,
      u: place,
      s: { uSurf: surf.tex },
      ref: P.dist / o.zm,
      persp: 0.5,
      bias: 0.012,
    };
    m.draw(e, out.w, out.h, cam.VP, { ...onSurface, depth: P.hide });
    // the markers go on top of everything: among this many points a hidden one would never be seen
    m.clear();
    if (P.tracks > 0)
      for (let i = 0; i < N; i++) {
        m.mark(2, uv[i], g, 0.95 * pts[i].a, P.msize, 1);
        m.mark(1, uv[i], g, pts[i].a, P.msize * 0.36, 1);
      }
    for (const i of s.redIdx) {
      const a = pts[i].a;
      m.mark(1, uv[i], red, 0.95 * a, P.msize * 1.9, 1);
      m.mark(2, uv[i], red, 0.55 * a, P.msize * 3.1, 1);
      if (P.ids) m.text(uv[i], String(pts[i].id).padStart(3, '0'), white, 0.9 * a, 17, P.msize * 1.8 + 4, 5, 1);
    }
    m.draw(e, out.w, out.h, cam.VP, onSurface);
    // the box: as deep as the surface really is at this moment
    if (P.volume) {
      m.clear();
      const X = asp * 1.04,
        Y = 1.04,
        lo = (s.zlo ?? -zr) - 0.06,
        hi = (s.zhi ?? zr) + 0.06,
        at = i => [i & 1 ? X : -X, i & 2 ? Y : -Y, i & 4 ? hi : lo];
      for (let i = 0; i < 8; i++)
        for (const b of [1, 2, 4])
          if (!(i & b)) {
            m.line(at(i), at(i | b), white, 0.34, P.lw * 0.8);
            for (let k = 1; k < 8; k++) {
              const p0 = at(i),
                p1 = at(i | b),
                p = p0.map((v, q) => v + ((p1[q] - v) * k) / 8),
                q = p.slice(),
                ax = b === 2 ? 0 : 1;
              q[ax] += (p[ax] > 0 ? -1 : 1) * (k === 4 ? 0.05 : 0.025);
              m.line(p, q, white, 0.3, P.lw * 0.7);
            }
          }
      for (let i = 0; i < 8; i++) {
        const p = at(i);
        m.mark(4, p, white, 0.8, 4);
        if (i === 0 || i === 3 || i === 5 || i === 6)
          m.text(p, `${signed(p[0], 2)} ${signed(p[1], 2)} ${signed(p[2], 2)}`, white, 0.5, 14, 8, 6);
      }
      m.draw(e, out.w, out.h, cam.VP, { ref: P.dist / o.zm, persp: 0.4, depth: P.hide });
    }
    // the flat layer: read-outs top left, panels along the bottom
    const px = Math.min(out.w, out.h) / 1080,
      W = out.w / px,
      H = out.h / px;
    m.clear();
    // a dark strip behind the words, so they can be read over the points
    const strip = (x, y, w, h, al) =>
      m.line([-1 + (2 * x) / W, 1 - (2 * y) / H, 0], [-1 + (2 * (x + w)) / W, 1 - (2 * y) / H, 0], [0, 0, 0], al, h);
    if (P.tele) {
      const rows = 4.4 + Math.min(6, s.redIdx.length);
      strip(20, 34 + rows * 12.5, 372, rows * 25 + 22, 0.62);
      const line = (i, str, al = 0.72, col = white) => m.text([-1, 1, 0], str, col, al, 18, 34, -56 - i * 25),
        num = v => Math.round(v).toLocaleString('en-US');
      line(0, 'FRACTURED TIDES', 0.95);
      line(1, `PTS ${num(n)}  GRID ${w}x${h}`);
      line(
        2,
        `TRK ${String(N).padStart(3, '0')}  LNK ${String(links.length).padStart(3, '0')}  Z ${signed(s.zlo ?? 0, 2)} ${signed(s.zhi ?? 0, 2)}`,
      );
      line(3, `CAM ${cam.eye.map(v => signed(v, 2)).join(' ')}`);
      (s.redIdx || []).slice(0, 6).forEach((i, k) => {
        line(
          4.4 + k,
          `${String(pts[i].id).padStart(3, '0')} ${signed(Q[i * 3])} ${signed(Q[i * 3 + 1])} ${signed(Q[i * 3 + 2])}`,
          0.55,
          k ? white : red,
        );
      });
    }
    const panels = [P.p1, P.p2, P.p3].map((on, i) => (on ? i : -1)).filter(i => i >= 0);
    if (panels.length) {
      const pp = e.program('tides:panel', PANEL),
        pw = Math.min(250, (W - 68 - 32) / 3),
        ph = pw / Math.max(asp, 0.7);
      if (!pp) return c.fail();
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      panels.forEach((k, i) => {
        const x0 = Math.round((34 + i * (pw + 16)) * px),
          y0 = Math.round(34 * px),
          a = Math.round(pw * px),
          b = Math.round(ph * px);
        gl.viewport(x0, y0, a, b);
        gl.useProgram(pp.prog);
        e.setUniforms(
          pp,
          { uWhat: k, uThr: P.thr, uZr: zr, uSz: [a, b], uGreen: g },
          { uS: src || e.black, uAna: ana.tex, uSurf: surf.tex },
        );
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        const name = ['01 SOURCE', '02 LUMA / THRESHOLD ' + P.thr.toFixed(2), '03 EDGE / RELIEF'][k];
        strip(34 + i * (pw + 16), H - (34 + ph + 14), pw, 22, 0.62);
        m.text([-1, -1, 0], name, white, 0.7, 14, 34 + i * (pw + 16), 34 + ph + 8);
      });
      gl.disable(gl.BLEND);
      gl.viewport(0, 0, out.w, out.h);
    }
    m.draw(e, out.w, out.h, NDC);

    // the other outputs, only those something is wired to
    const show = (name, what) => {
      const r = keep(c, name, w, h);
      e.pass('tides:show', SHOW, r, { uWhat: what, uZr: zr }, { uAna: ana.tex, uSurf: surf.tex });
      return r;
    };
    let cloud, dep, trk;
    if (c.wants(1)) cloud = this.cloud(c, surf, src, asp);
    if (c.wants(2)) {
      dep = keep(c, 'dep', out.w, out.h, { depth: true });
      world(dep, 1);
    }
    if (c.wants(3)) {
      // one pixel for each point: across, up, forward, and how long it has been followed
      const D = new Float32Array(20 * 20 * 4);
      for (let i = 0; i < Math.min(N, 400); i++)
        D.set([uv[i][0], uv[i][1], Q[i * 3 + 2] / zr / 2 + 0.5, Math.min(1, pts[i].age / 120)], i * 4);
      trk = dataPic(c, 'trk', 20, 20, D);
    }
    setPorts(c, [cloud, dep, trk, c.wants(4) && show('edge', 0), c.wants(5) && show('dispo', 1)]);
  },
  // the surface as a 3D scene the Cloner, Material, Render 3D and the rest can work on: a small block at each of a few
  // thousand spots, in the picture's colours
  cloud(c, surf, src, asp) {
    const e = c.eng,
      gw = Math.round(Math.sqrt(9000 * asp)),
      gh = Math.round(gw / asp),
      pos = keep(c, 'cpos', gw, gh),
      col = keep(c, 'ccol', gw, gh);
    e.pass('tides:copy', COPY, pos, {}, { uT: surf.tex });
    e.pass('tides:copy', COPY, col, {}, { uT: src || e.black });
    const p = readFloats(c, pos),
      k = readFloats(c, col),
      n = gw * gh,
      inst = new Float32Array(n * 16),
      icol = new Float32Array(n * 3),
      sz = (2 / gh) * 0.55;
    let m = 0;
    for (let i = 0; i < n; i++) {
      const l = k[i * 4] * 0.3 + k[i * 4 + 1] * 0.6 + k[i * 4 + 2] * 0.1;
      if (p[i * 4 + 3] < 0.5) continue;
      const q = sz * (0.35 + 0.9 * Math.min(1, l));
      inst[m * 16] = inst[m * 16 + 5] = inst[m * 16 + 10] = q;
      inst[m * 16 + 15] = 1;
      inst[m * 16 + 12] = (((i % gw) + 0.5) / gw - 0.5) * 2 * asp + p[i * 4];
      inst[m * 16 + 13] = ((((i / gw) | 0) + 0.5) / gh - 0.5) * 2 + p[i * 4 + 1];
      inst[m * 16 + 14] = p[i * 4 + 2];
      icol.set([k[i * 4], k[i * 4 + 1], k[i * 4 + 2]], m * 3);
      m++;
    }
    const g = emptyScene();
    c.state.bit ||= box(1, 1, 1);
    g.items.push({ mesh: c.state.bit, xf: I4(), inst: inst.subarray(0, m * 16), icol: icol.subarray(0, m * 3) });
    return g;
  },
});
