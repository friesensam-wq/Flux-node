// Tenth pack, split out of the user's flower / crystal / sparkle reference clips so every part is its own node:
// wire cube, wire box swarm, picture to 3D points, 3D dust, tilt in 3D, square particles, grid tracker,
// color wash, sparkle dust and the repel orb.
// The wire cube, 3D points and 3D dust share the same camera math and default turn, so chained or layered
// together they stay locked inside each other.
import { R, S, C, B, G, W, hexRGB as hex, rgba } from '../kit.js';
export const FX10_NODES = [];
const add = d => FX10_NODES.push(d);

const hash = n => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
function canvasFor(c, key = 'cv', scale = 1) {
  const s = c.state,
    W = Math.max(8, Math.round(c.out.w * scale)),
    H = Math.max(8, Math.round(c.out.h * scale));
  if (!s[key]) s[key] = document.createElement('canvas');
  const cv = s[key];
  if (cv.width !== W || cv.height !== H) {
    cv.width = W;
    cv.height = H;
    s.dirty = true;
  }
  return cv.getContext('2d');
}
function due(c, fps) {
  const s = c.state;
  if (s.t0 === undefined || c.t < s.t0 || c.t - s.t0 >= 1 / fps) {
    s.t0 = c.t;
    return true;
  }
  return false;
}
// small copy of the input, row 0 at the top: luma plus rgb
function grid(c, gw, slot = 0) {
  const s = c.state,
    gh = Math.max(8, Math.round(gw / c.aspect));
  if (!c.ins[slot]) return null;
  s.hold = s.hold || {};
  const buf = c.eng.readSmall(c.ins[slot], gw, gh, s.hold),
    L = new Float32Array(gw * gh),
    RGB = new Uint8ClampedArray(gw * gh * 3);
  for (let y = 0; y < gh; y++) {
    const row = gh - 1 - y;
    for (let x = 0; x < gw; x++) {
      const i = (row * gw + x) * 4,
        o = y * gw + x;
      L[o] = (0.299 * buf[i] + 0.587 * buf[i + 1] + 0.114 * buf[i + 2]) / 255;
      RGB[o * 3] = buf[i];
      RGB[o * 3 + 1] = buf[i + 1];
      RGB[o * 3 + 2] = buf[i + 2];
    }
  }
  return {
    L,
    RGB,
    gw,
    gh,
    col: (o, a = 1, k = 1) =>
      `rgba(${Math.min(255, RGB[o * 3] * k) | 0},${Math.min(255, RGB[o * 3 + 1] * k) | 0},${Math.min(255, RGB[o * 3 + 2] * k) | 0},${a})`,
  };
}
const OV = `uniform sampler2D uOv;
vec3 ovGlow(vec2 uv){ vec3 s=vec3(0.); for(int i=0;i<12;i++){ float a=float(i)*.5236+.26; for(int r=1;r<=3;r++){ vec2 o=vec2(cos(a),sin(a))*float(r*r)*.0022*vec2(1./uAspect,1.); vec4 t=texture(uOv,uv+o); s+=t.rgb*t.a/float(r); } } return s/14.; }
void main(){ vec3 c=T0(vUv)*p_dim; vec4 ov=texture(uOv,vUv); c=c*(1.-ov.a*.5)+ov.rgb*p_gain+ovGlow(vUv)*p_gain*.9; fragColor=vec4(c,1.); }`;

// ---- shared 3D camera (same math as the 3D mesh node) ----------------------------------------
// Also used by the particle (POP) render nodes, which pass their own starting values.
export const VIEW_PARAMS = ({ rx = 18, ry = -24, spin = 14, zoom = 0.85, turn = 3, swing = 24 } = {}) => [
  G('Turn and camera (keep these the same on nodes that should line up)'),
  S('turn', 'How it turns', TURN_MODES, turn),
  R('rx', 'Tilt X', -90, 90, rx, 1, '°'),
  R('ry', 'Turn Y', -180, 180, ry, 1, '°'),
  R('rz', 'Roll Z', -180, 180, 0, 1, '°'),
  R('spin', 'Turn speed', -60, 60, spin, 1, '°/s'),
  W(R('swing', 'How far it turns', 2, 90, swing, 1, '°'), { turn: [0, 1, 2] }),
  R('zoom', 'Zoom', 0.3, 2.5, zoom),
  R('cam', 'Perspective', 1.5, 12, 4.2),
];
export const TURN_MODES = [
  'One at a time: turn, then tilt',
  'Turn left and right only',
  'Tilt up and down only',
  'Keep spinning round',
  'Hold still',
];
// How much to turn right now, as [tilt°, turn°] added to the Tilt X and Turn Y settings.
// In the stepped modes the shape turns on ONE axis at a time: it swings round, settles, then tilts, and settles
// again, so the flat faces stay square to the screen instead of sitting on a constant diagonal.
export function stepTurn(t, P) {
  const m = P.turn === undefined ? 3 : P.turn | 0,
    sp = P.spin ?? 0,
    S = P.swing ?? 24;
  if (m === 4) return [0, 0];
  if (m === 3) return [0, sp * t];
  const beat = Math.max(0.3, Math.abs(S) / Math.max(1, Math.abs(sp))) / 0.62;
  const ph = t / beat,
    k = ((Math.floor(ph) % 4) + 4) % 4;
  let f = Math.min(1, (((ph % 1) + 1) % 1) / 0.62);
  f = f * f * (3 - 2 * f); // ease in and out, then hold until the next beat
  const amt = S * (sp < 0 ? -1 : 1),
    there = k % 2 === 0 ? f : 1 - f;
  if (m === 1) return [0, amt * there];
  if (m === 2) return [amt * there, 0];
  return k < 2 ? [0, amt * there] : [amt * there, 0]; // two beats turning, then two beats tilting
}
const viewOf = (c, P) => {
  const [dx, dy] = stepTurn(c.t, P);
  return {
    rot: [((P.rx + dx) * Math.PI) / 180, ((P.ry + dy) * Math.PI) / 180, (P.rz * Math.PI) / 180],
    scale: P.zoom,
    cam: P.cam,
    asp: c.aspect,
    W: c.out.w,
    H: c.out.h,
  };
};
function rotv([x, y, z], r) {
  const cx = Math.cos(r[0]),
    sx = Math.sin(r[0]),
    cy = Math.cos(r[1]),
    sy = Math.sin(r[1]),
    cz = Math.cos(r[2]),
    sz = Math.sin(r[2]);
  [y, z] = [y * cx - z * sx, y * sx + z * cx];
  [x, z] = [x * cy + z * sy, -x * sy + z * cy];
  [x, y] = [x * cz - y * sz, x * sz + y * cz];
  return [x, y, z];
}
function proj(p, V) {
  let [x, y, z] = rotv(p, V.rot);
  x *= V.scale;
  y *= V.scale;
  z *= V.scale;
  const k = V.cam / Math.max(V.cam - z, 0.1);
  return [((x / V.asp) * k * 0.5 + 0.5) * V.W, (1 - (y * k * 0.5 + 0.5)) * V.H, k, z];
}
const CUBE_V = [
  [-1, -1, -1],
  [1, -1, -1],
  [1, 1, -1],
  [-1, 1, -1],
  [-1, -1, 1],
  [1, -1, 1],
  [1, 1, 1],
  [-1, 1, 1],
];
const CUBE_E = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 0],
  [4, 5],
  [5, 6],
  [6, 7],
  [7, 4],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
];
const XFORM = `#version 300 es
precision highp float; precision highp int;
uniform vec3 uRot; uniform float uCam; uniform float uAspect; uniform float uScale;
vec3 rotv(vec3 p){ float cx=cos(uRot.x),sx=sin(uRot.x),cy=cos(uRot.y),sy=sin(uRot.y),cz=cos(uRot.z),sz=sin(uRot.z);
  p=vec3(p.x,p.y*cx-p.z*sx,p.y*sx+p.z*cx); p=vec3(p.x*cy+p.z*sy,p.y,-p.x*sy+p.z*cy); p=vec3(p.x*cz-p.y*sz,p.x*sz+p.y*cz,p.z); return p; }
vec4 proj(vec3 p){ p=rotv(p)*uScale; float d=uCam-p.z; float k=uCam/max(d,.1); return vec4(p.x/uAspect*k,p.y*k,(d-uCam)*.15,1.); }
float hash21(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
`;

// ------------------------------------------------------------------ wire cube
// By default the cube holds your picture: it is rebuilt as 3D points inside the box and turns with it,
// with everything outside the box black. It can also just draw the cube over the picture.
const flat0 = inside => inside === 1;
const CUBE_PTS_VERT =
  XFORM +
  `
uniform sampler2D uH; uniform vec2 uGrid; uniform float uDepth; uniform float uThr; uniform vec2 uHalf; uniform float uPt; uniform float uTime; uniform vec2 uRes; uniform vec4 uCrop;
out vec3 vCol;
void main(){ int id=gl_VertexID; int nx=int(uGrid.x); vec2 ij=vec2(float(id%nx),float(id/nx)); vec2 uv=(ij+.5)/uGrid;
  vec3 c=texture(uH,mix(uCrop.xy,uCrop.zw,uv)).rgb; float l=dot(c,vec3(.299,.587,.114)); vCol=c; gl_PointSize=1.;
  if(l<uThr){ gl_Position=vec4(2.,2.,2.,1.); return; }
  float h=hash21(ij); vec3 p=vec3((uv.x-.5)*2.*uHalf.x,(uv.y-.5)*2.*uHalf.y,(l-.5)*uDepth+(h-.5)*uDepth*.08);
  p.xy+=(vec2(h,hash21(ij+7.))-.5)*.004*sin(uTime*1.7+h*6.28);
  gl_Position=proj(p); float persp=uCam/max(uCam-rotv(p).z*uScale,.1); gl_PointSize=max(1.,uPt*persp*uRes.y/800.); }`;
add({
  type: 'wirecube',
  label: 'Wire cube',
  cat: 'd3',
  inputs: 1,
  optionalInput: true,
  desc: 'A big glowing wireframe cube with bright corner points, turning in 3D with your picture held inside it as 3D points (or on a flat card), and everything outside the box blacked out. Set Inside to Nothing to just draw the cube over the picture.',
  frags: {
    main: OV,
    comp: `uniform sampler2D uOv; uniform sampler2D uPts;
vec3 ovGlow(vec2 uv){ vec3 s=vec3(0.); for(int i=0;i<12;i++){ float a=float(i)*.5236+.26; for(int r=1;r<=3;r++){ vec2 o=vec2(cos(a),sin(a))*float(r*r)*.0022*vec2(1./uAspect,1.); vec4 t=texture(uOv,uv+o); s+=t.rgb*t.a/float(r); } } return s/14.; }
void main(){ vec3 c=texture(uPts,vUv).rgb; vec4 ov=texture(uOv,vUv); c=c*(1.-ov.a*.5)+ov.rgb*p_gain+ovGlow(vUv)*p_gain*.9; fragColor=vec4(c,1.); }`,
  },
  params: [
    G('Inside the cube'),
    S('inside', 'Inside', ['Your picture as 3D points', 'Your picture on a flat card', 'Nothing (draw over the picture)'], 0),
    B('autofit', 'Zoom in on the subject', true),
    R('pfit', 'Picture size in the cube', 0.3, 1.2, 0.9),
    R('pdepth', 'Picture depth', 0, 2.5, 1.3),
    R('pdens', 'Point density', 80, 700, 380, 1),
    R('pdot', 'Dot size', 0.3, 5, 1.6),
    R('thr', 'Drop dark parts', 0, 0.9, 0.06),
    R('pgain', 'Picture brightness', 0.3, 4, 1.8),
    G('Cube'),
    R('size', 'Cube size', 0.3, 2.5, 1),
    R('stretch', 'Stretch wide', 0.5, 2, 1),
    R('alpha', 'Line opacity', 0.1, 1, 0.8),
    R('lw', 'Line width', 0.5, 4, 1.2, 0.1),
    R('dots', 'Corner points', 0, 12, 4, 0.5),
    B('inner', 'Inner cross lines', false),
    C('color', 'Line color', '#e8eef8'),
    R('dim', 'Picture brightness (Nothing mode)', 0, 1.2, 1),
    R('gain', 'Glow', 0.3, 3, 1.2),
    ...VIEW_PARAMS(),
  ],
  render(c) {
    const s = c.state,
      P = c.P,
      W = c.out.w,
      H = c.out.h,
      ctx = canvasFor(c),
      V = viewOf(c, P),
      inside = P.inside | 0;
    ctx.clearRect(0, 0, W, H);
    const pts = CUBE_V.map(v => proj([v[0] * P.size * P.stretch, v[1] * P.size, v[2] * P.size], V));
    ctx.lineWidth = (P.lw * H) / 900;
    ctx.strokeStyle = rgba(P.color, P.alpha);
    ctx.beginPath();
    for (const [a, b] of CUBE_E) {
      ctx.moveTo(pts[a][0], pts[a][1]);
      ctx.lineTo(pts[b][0], pts[b][1]);
    }
    if (P.inner) {
      ctx.moveTo(pts[0][0], pts[0][1]);
      ctx.lineTo(pts[6][0], pts[6][1]);
      ctx.moveTo(pts[1][0], pts[1][1]);
      ctx.lineTo(pts[7][0], pts[7][1]);
    }
    ctx.stroke();
    if (P.dots > 0) {
      ctx.fillStyle = rgba(P.color, 1);
      for (const p of pts) {
        ctx.beginPath();
        ctx.arc(p[0], p[1], ((P.dots * H) / 900) * p[2], 0, 7);
        ctx.fill();
      }
    }
    s.tex = c.eng.upload(s.tex, s.cv);
    if (inside === 2 || !c.ins[0]) {
      c.run('main', c.out, {}, { uOv: s.tex });
      return;
    }
    // the picture as points inside the box, same camera as the cube
    const e = c.eng,
      gl = e.gl,
      tmp = c.tmp('pts');
    // find the bright subject's box every few frames so it fills the cube
    let crop = [0, 0, 1, 1];
    if (P.autofit && inside !== 1) {
      if (!s.cropT || c.t - s.cropT > 0.4 || c.t < s.cropT) {
        s.cropT = c.t;
        const g = grid(c, 64);
        if (g) {
          let x0 = 1e9,
            y0 = 1e9,
            x1 = -1,
            y1 = -1;
          for (let i = 0; i < g.L.length; i++)
            if (g.L[i] > Math.max(0.05, P.thr)) {
              const x = i % g.gw,
                y = (i / g.gw) | 0;
              if (x < x0) x0 = x;
              if (x > x1) x1 = x;
              if (y < y0) y0 = y;
              if (y > y1) y1 = y;
            }
          if (x1 >= x0 && y1 >= y0) {
            const m = 1;
            const t = [
              Math.max(0, (x0 - m) / g.gw),
              Math.max(0, 1 - (y1 + 1 + m) / g.gh),
              Math.min(1, (x1 + 1 + m) / g.gw),
              Math.min(1, 1 - (y0 - m) / g.gh),
            ];
            s.crop = s.crop ? s.crop.map((v, i) => v + (t[i] - v) * 0.5) : t;
          }
        }
      }
      if (s.crop) crop = s.crop;
    }
    // bind only after the subject scan above, which reads pixels through its own framebuffer
    gl.bindFramebuffer(gl.FRAMEBUFFER, tmp.fbo);
    gl.viewport(0, 0, tmp.w, tmp.h);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const pm = e.program('3d:cubepts', { vert: CUBE_PTS_VERT, frag: PTS_FRAG });
    if (pm) {
      const ca = (c.aspect * (crop[2] - crop[0])) / Math.max(0.01, crop[3] - crop[1]);
      const flat = inside === 1,
        nx = Math.round(flat ? Math.max(P.pdens, 420) : P.pdens),
        ny = Math.max(2, Math.round(nx / ca));
      const S = P.size * P.pfit,
        half = ca >= 1 ? [S * P.stretch, (S * P.stretch) / ca] : [S * ca, S];
      gl.useProgram(pm.prog);
      e.setUniforms(
        pm,
        {
          uRot: V.rot,
          uCam: P.cam,
          uAspect: c.aspect,
          uScale: P.zoom,
          uGrid: [nx, ny],
          uDepth: flat ? 0 : P.pdepth * P.size,
          uThr: flat ? -1 : P.thr,
          uHalf: half,
          uPt: flat ? Math.max(P.pdot, 2.2) : P.pdot,
          uTime: c.t,
          uRes: [tmp.w, tmp.h],
          uGain: P.pgain,
          uCrop: crop,
        },
        { uH: c.ins[0].tex },
      );
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.drawArrays(gl.POINTS, 0, nx * ny);
      gl.disable(gl.BLEND);
    }
    c.run('comp', c.out, {}, { uOv: s.tex, uPts: tmp.tex });
  },
});

// ------------------------------------------------------------------ wire boxes
// Boxes stay where they are. Inside each one sits the part of the picture under it, and the box and its picture
// turn together on the X and Y axes, in 3D, in place. Drawn on the GPU: picture cards (or 3D dots), then the
// wireframe edges and corner points, then a soft glow on the lines.
const WB_HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uPic; uniform sampler2D uBox; uniform float uAspect,uTime,uAX,uAY,uSpeed,uMode,uSync,uPersp,uFill,uZoomIn,uDepth,uDots,uH,uLine;
vec4 boxOf(int b){ return texelFetch(uBox,ivec2(b,0),0); } // centre x, centre y (0..1 from top-left), size (fraction of height), phase
mat3 rotOf(vec4 bx){
  float ph=bx.w*uSync, t=uTime*uSpeed;
  float ax,ay;
  if(uMode<.5){ ax=uAX*sin(t+ph*6.2832); ay=uAY*sin(t*.83+ph*6.2832+1.3); }
  else { ax=uAX*sin(t*.5+ph*6.2832)+t*.0; ay=t*1.3+ph*6.2832; ax+=uAX*.0; }
  float cx=cos(ax),sx=sin(ax),cy=cos(ay),sy=sin(ay);
  mat3 X=mat3(1.,0.,0., 0.,cx,sx, 0.,-sx,cx); mat3 Y=mat3(cy,0.,-sy, 0.,1.,0., sy,0.,cy); return Y*X;
}
vec4 project(vec4 bx,vec3 p,out float k){ // p in box units (cube from -.5 to .5)
  float D=uPersp; k=D/max(D-p.z,.2);
  vec2 sp=vec2(bx.x+p.x*k*bx.z/uAspect, bx.y-p.y*k*bx.z);
  return vec4(sp.x*2.-1.,1.-sp.y*2.,clamp(-p.z*.2,-.9,.9),1.);
}
vec2 picUV(vec4 bx,vec2 l){ return vec2(bx.x+l.x*bx.z*uZoomIn/uAspect,1.-bx.y+l.y*bx.z*uZoomIn); }
`;
const WB_CARD_VERT =
  WB_HEAD +
  `
out vec2 vUv2; out float vShade;
const vec2 Q[6]=vec2[6](vec2(-.5,-.5),vec2(.5,-.5),vec2(.5,.5),vec2(-.5,-.5),vec2(.5,.5),vec2(-.5,.5));
void main(){ int b=gl_VertexID/6; vec2 l=Q[gl_VertexID%6]*uFill; vec4 bx=boxOf(b); mat3 R=rotOf(bx);
  vec3 p=R*vec3(l,0.); float k; gl_Position=project(bx,p,k); vUv2=picUV(bx,l);
  vec3 n=R*vec3(0.,0.,1.); vShade=n.z; }`;
const WB_CARD_FRAG = `#version 300 es
precision highp float; uniform sampler2D uPic; uniform float uGain; in vec2 vUv2; in float vShade; out vec4 o;
void main(){ vec3 c=texture(uPic,clamp(vUv2,0.,1.)).rgb; float f=vShade>0.?.75+.35*vShade:.35+.25*(-vShade); o=vec4(c*f*uGain,1.); }`;
const WB_DOT_VERT =
  WB_HEAD +
  `
uniform float uN; out vec3 vC;
void main(){ int per=int(uN*uN); int b=gl_VertexID/per; int i=gl_VertexID-b*per; int n=int(uN);
  vec2 l=(vec2(float(i%n),float(i/n))+.5)/uN-.5; l*=uFill; vec4 bx=boxOf(b); mat3 R=rotOf(bx);
  vec2 uv=picUV(bx,l); vec3 c=texture(uPic,clamp(uv,0.,1.)).rgb; float lu=dot(c,vec3(.299,.587,.114));
  vec3 p=R*vec3(l,(lu-.5)*uDepth); float k; gl_Position=project(bx,p,k);
  gl_PointSize=max(1.,uDots*uH/900.*k); vC=c*(.5+lu); }`;
const WB_DOT_FRAG = `#version 300 es
precision highp float; in vec3 vC; out vec4 o; uniform float uGain; void main(){ vec2 q=gl_PointCoord*2.-1.; float a=smoothstep(1.,.2,length(q)); o=vec4(vC*a*uGain,1.); }`;
const WB_LINE_VERT =
  WB_HEAD +
  `
uniform float uCorner; out float vA;
const int E[24]=int[24](0,1,1,3,3,2,2,0, 4,5,5,7,7,6,6,4, 0,4,1,5,2,6,3,7);
vec3 corner(int i){ return vec3(float(i&1),float((i>>1)&1),float((i>>2)&1))-.5; }
void main(){ vec4 bx; float k;
  if(uCorner>.5){ int b=gl_VertexID/8; bx=boxOf(b); vec3 p=rotOf(bx)*corner(gl_VertexID-b*8); gl_Position=project(bx,p,k); gl_PointSize=max(1.,uLine*2.5*uH/900.*k); vA=1.; return; }
  int b=gl_VertexID/24; bx=boxOf(b); vec3 p=rotOf(bx)*corner(E[gl_VertexID-b*24]); gl_Position=project(bx,p,k); vA=clamp(.55+.45*k,.3,1.2); }`;
const WB_LINE_FRAG = `#version 300 es
precision highp float; uniform vec3 uCol; uniform float uAlpha,uCorner; in float vA; out vec4 o;
void main(){ float a=1.; if(uCorner>.5){ vec2 q=gl_PointCoord*2.-1.; a=smoothstep(1.,.3,length(q)); } o=vec4(uCol*uAlpha*vA*a,1.); }`;

add({
  type: 'wireswarm',
  label: 'Wire boxes',
  cat: 'detect',
  inputs: 1,
  desc: 'Wireframe boxes that stay in place, each holding the part of your picture under it. The box and its picture turn together in 3D on the X and Y axes, like little display cases. Boxes can sit in a neat grid, on the bright or busy parts, or scattered.',
  frags: {
    bg: `void main(){ fragColor=vec4(T0(vUv)*p_dim,1.); }`,
    main: `uniform sampler2D uA; uniform sampler2D uB;
vec3 glow(vec2 uv){ vec3 s=vec3(0.); for(int i=0;i<12;i++){ float a=float(i)*.5236+.26; for(int r=1;r<=3;r++){ vec2 o=vec2(cos(a),sin(a))*float(r*r)*.002*vec2(1./uAspect,1.); s+=texture(uB,uv+o).rgb/float(r); } } return s/20.; }
void main(){ vec3 c=texture(uA,vUv).rgb+texture(uB,vUv).rgb+glow(vUv)*p_glow; fragColor=vec4(c,1.); }`,
  },
  params: [
    G('Where the boxes go'),
    S('place', 'Boxes', ['On the bright and busy parts', 'Neat grid', 'Scattered'], 0),
    R('count', 'How many', 1, 64, 14, 1),
    R('cols', 'Grid columns', 1, 10, 3, 1),
    R('size', 'Box size', 0.04, 0.6, 0.12),
    R('vary', 'Size variety', 0, 1, 0.4),
    R('thr', 'Brightness needed', 0, 1, 0.2),
    R('move', 'Move to new spots every (s, 0 = never)', 0, 10, 0),
    G('Turning'),
    S('turn', 'Turn style', ['Swing back and forth', 'Keep spinning'], 0),
    R('ax', 'Turn on X (up and down)', 0, 90, 35, 1, '°'),
    R('ay', 'Turn on Y (side to side)', 0, 90, 50, 1, '°'),
    R('speed', 'Turn speed', 0, 3, 0.7),
    R('sync', 'Each box on its own timing', 0, 1, 0.6),
    R('persp', 'Perspective', 1.2, 8, 2.6),
    G('Inside the box'),
    S('inside', 'Picture inside', ['Flat picture card', '3D dots', 'Both', 'Nothing'], 0),
    R('fill', 'Picture fills the box', 0.3, 1, 0.92),
    R('zoomin', 'Picture area', 0.3, 2, 1),
    R('depth', 'Dot depth', 0, 1.5, 0.6),
    R('dots', 'Dot size', 0.5, 6, 1.6),
    R('pgain', 'Picture brightness', 0.3, 2, 1.1),
    G('Lines'),
    C('color', 'Line colour', '#e8eef8'),
    R('alpha', 'Line brightness', 0.1, 1.5, 0.9),
    R('corner', 'Corner points', 0, 4, 1.4),
    R('glow', 'Glow', 0, 3, 1),
    G('Background'),
    R('dim', 'Picture behind', 0, 1.2, 0.25),
  ],
  presets: [
    { n: 'Display cases', p: { place: 0, count: 10, size: 0.13, inside: 0, dim: 0.2 } },
    { n: 'Grid of cubes', p: { place: 1, cols: 3, size: 0.3, inside: 0, sync: 0.3, dim: 0.1 } },
    { n: 'Dot cubes', p: { place: 0, count: 8, inside: 1, depth: 0.9, dim: 0.15 } },
    { n: 'Spinning swarm', p: { place: 2, count: 28, size: 0.09, turn: 1, speed: 1, inside: 0, vary: 0.7 } },
    { n: 'One big case', p: { place: 1, cols: 1, size: 0.42, inside: 2, ax: 25, ay: 40, speed: 0.5, dim: 0 } },
  ],
  render(c) {
    const e = c.eng,
      gl = e.gl,
      P = c.P,
      s = c.state,
      asp = c.aspect;
    const scene = c.tmp('scene'),
      lines = c.tmp('lines');
    c.run('bg', scene);
    gl.bindFramebuffer(gl.FRAMEBUFFER, lines.fbo);
    gl.viewport(0, 0, lines.w, lines.h);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!c.ins[0]) {
      c.run('main', c.out, {}, { uA: scene.tex, uB: lines.tex });
      return;
    }
    // ---- choose the box spots: they only change when the layout settings change, or every "move" seconds
    const place = P.place | 0,
      key = [place, P.count, P.cols, P.size, P.vary, P.thr, asp].join('|');
    const moveNow = P.move > 0 && (s.placedAt === undefined || c.t - s.placedAt > P.move || c.t < s.placedAt);
    if (s.key !== key || moveNow || !s.boxes) {
      s.key = key;
      s.placedAt = c.t;
      s.round = (s.round || 0) + 1;
      const boxes = [],
        sz = i => P.size * (1 - P.vary * 0.6 + P.vary * 1.2 * hash(i * 9.1 + s.round));
      if (place === 1) {
        const cols = Math.round(P.cols),
          rows = cols === 1 ? 1 : Math.max(1, Math.round(cols / asp));
        for (let r = 0; r < rows; r++)
          for (let q = 0; q < cols; q++)
            boxes.push([(q + 0.5) / cols, (r + 0.5) / rows, Math.min(P.size, 0.55 / Math.max(rows, cols / asp)), hash(r * 7 + q)]);
      } else if (place === 2) {
        for (let i = 0; i < P.count; i++)
          boxes.push([0.08 + 0.84 * hash(i * 3.1 + s.round), 0.08 + 0.84 * hash(i * 5.7 + s.round), sz(i), hash(i)]);
      } else {
        const g = grid(c, 64);
        if (g) {
          // score cells by brightness and detail, then pick the best ones far enough apart
          const { L, gw, gh } = g,
            cand = [];
          for (let y = 2; y < gh - 2; y++)
            for (let x = 2; x < gw - 2; x++) {
              const i = y * gw + x,
                l = L[i];
              if (l < P.thr) continue;
              const d = Math.abs(L[i + 1] - L[i - 1]) + Math.abs(L[i + gw] - L[i - gw]);
              cand.push([x, y, l * 0.6 + d * 2 + hash(i + s.round) * 0.15]);
            }
          cand.sort((a, b) => b[2] - a[2]);
          for (const [x, y] of cand) {
            if (boxes.length >= P.count) break;
            const bx = (x + 0.5) / gw,
              by = (y + 0.5) / gh,
              size = sz(boxes.length);
            if (boxes.some(b => Math.hypot((b[0] - bx) * asp, b[1] - by) < (b[2] + size) * 0.8)) continue;
            boxes.push([bx, by, size, hash(boxes.length * 1.7)]);
          }
        }
      }
      s.boxes = boxes;
    }
    const n = s.boxes.length;
    if (!n) {
      c.run('main', c.out, {}, { uA: scene.tex, uB: lines.tex });
      return;
    }
    // box data texture: one RGBA float per box
    const data = new Float32Array(n * 4);
    s.boxes.forEach((b, i) => data.set(b, i * 4));
    if (!s.boxTex) s.boxTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, s.boxTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, n, 1, 0, gl.RGBA, gl.FLOAT, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const rad = Math.PI / 180,
      U = {
        uAspect: asp,
        uTime: c.t,
        uAX: P.ax * rad,
        uAY: P.ay * rad,
        uSpeed: P.speed,
        uMode: P.turn,
        uSync: P.sync,
        uPersp: P.persp,
        uFill: P.fill,
        uZoomIn: P.zoomin,
        uDepth: P.depth,
        uDots: P.dots,
        uH: scene.h,
        uLine: P.corner,
        uGain: P.pgain,
      };
    const S = { uPic: c.ins[0].tex, uBox: s.boxTex };
    const inside = P.inside | 0;
    // pictures inside the boxes
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fbo);
    gl.viewport(0, 0, scene.w, scene.h);
    if (inside === 0 || inside === 2) {
      const pm = e.program('wireboxes:card', { vert: WB_CARD_VERT, frag: WB_CARD_FRAG });
      if (pm) {
        gl.useProgram(pm.prog);
        e.setUniforms(pm, U, S);
        gl.disable(gl.BLEND);
        gl.drawArrays(gl.TRIANGLES, 0, n * 6);
      }
    }
    if (inside === 1 || inside === 2) {
      const pm = e.program('wireboxes:dots', { vert: WB_DOT_VERT, frag: WB_DOT_FRAG }),
        N = 34;
      if (pm) {
        gl.useProgram(pm.prog);
        e.setUniforms(pm, { ...U, uN: N }, S);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.drawArrays(gl.POINTS, 0, n * N * N);
        gl.disable(gl.BLEND);
      }
    }
    // wire edges and corner points
    const pl = e.program('wireboxes:lines', { vert: WB_LINE_VERT, frag: WB_LINE_FRAG });
    if (pl) {
      // The wire edges turn in 3D, so nearly every one is a shade off straight and climbed in steps at one
      // sample a pixel. Draw them with four and fold those back in. The sample buffer keeps last frame's
      // wires, so it is cleared here; lines itself was already cleared above for the early returns.
      // (The pictures inside the boxes are left alone: their edges sit under these wires.)
      e.aa(lines);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(pl.prog);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      e.setUniforms(pl, { ...U, uCorner: 0, uCol: hex(P.color), uAlpha: P.alpha }, S);
      gl.drawArrays(gl.LINES, 0, n * 24);
      if (P.corner > 0) {
        e.setUniforms(pl, { ...U, uCorner: 1, uCol: hex(P.color), uAlpha: P.alpha }, S);
        gl.drawArrays(gl.POINTS, 0, n * 8);
      }
      gl.disable(gl.BLEND);
      e.aaDone(lines);
    }
    c.run('main', c.out, {}, { uA: scene.tex, uB: lines.tex });
  },
  dispose(st, e) {
    if (st.boxTex) e.gl.deleteTexture(st.boxTex);
  },
});

// ------------------------------------------------------------------ picture to 3D points
const PTS_VERT =
  XFORM +
  `
uniform sampler2D uH; uniform vec2 uGrid; uniform float uDepth; uniform float uThr; uniform float uFit; uniform float uPt; uniform float uTime; uniform float uJit; uniform vec2 uRes; uniform float uInv;
out vec3 vCol;
void main(){ int id=gl_VertexID; int nx=int(uGrid.x); vec2 ij=vec2(float(id%nx),float(id/nx)); vec2 uv=(ij+.5)/uGrid;
  vec3 c=texture(uH,uv).rgb; float l=dot(c,vec3(.299,.587,.114)); vCol=c; gl_PointSize=1.;
  if(l<uThr){ gl_Position=vec4(2.,2.,2.,1.); return; }
  float h=hash21(ij); vec3 j=(vec3(h,hash21(ij+7.),hash21(ij+13.))-.5)*uJit*.06*(.6+.4*sin(uTime*1.7+h*6.28));
  float z=(uInv>.5?(.5-l):(l-.5))*uDepth;
  vec3 p=vec3((uv.x-.5)*2.*uAspect*uFit,(uv.y-.5)*2.*uFit,z)+j; gl_Position=proj(p);
  float persp=uCam/max(uCam-rotv(p).z*uScale,.1); gl_PointSize=max(1.,uPt*persp*uRes.y/800.); }`;
const PTS_FRAG = `#version 300 es
precision highp float; in vec3 vCol; out vec4 o; uniform float uGain;
void main(){ vec2 q=gl_PointCoord-.5; float d=length(q); if(d>.5) discard; o=vec4(vCol*uGain*(.35+.65*smoothstep(.5,.0,d)),1.); }`;
add({
  type: 'points3d',
  label: 'Picture to 3D points',
  cat: 'd3',
  inputs: 1,
  depth: true,
  desc: 'Turns a flat 2D picture into a 3D cloud of fine dots: brightness becomes depth, dark parts drop away, and it turns in space. Put a Wire cube after it to box it in.',
  params: [
    G('Points'),
    R('detail', 'Point density', 60, 700, 420, 1),
    R('pt', 'Dot size', 0.3, 6, 2.4),
    R('depth', 'Depth', 0, 3, 1.2),
    B('inv', 'Dark parts come forward', false),
    R('thr', 'Drop dark parts', 0, 0.9, 0.12),
    R('fit', 'Size in frame', 0.2, 1.5, 1),
    R('jit', 'Shimmer', 0, 2, 0.3),
    R('gain', 'Brightness', 0.3, 4, 2.6),
    C('bg', 'Background', '#000000'),
    ...VIEW_PARAMS(),
  ],
  render(c) {
    const e = c.eng,
      gl = e.gl,
      P = c.P,
      out = c.out,
      bg = hex(P.bg);
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo);
    gl.viewport(0, 0, out.w, out.h);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(bg[0], bg[1], bg[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!c.ins[0]) return;
    const pm = e.program('3d:points3d', { vert: PTS_VERT, frag: PTS_FRAG });
    if (!pm) return;
    const nx = Math.round(P.detail),
      ny = Math.max(2, Math.round(nx / c.aspect)),
      V = viewOf(c, P);
    gl.useProgram(pm.prog);
    e.setUniforms(
      pm,
      {
        uRot: V.rot,
        uCam: P.cam,
        uAspect: c.aspect,
        uScale: P.zoom,
        uGrid: [nx, ny],
        uDepth: P.depth,
        uThr: P.thr,
        uFit: P.fit,
        uPt: P.pt,
        uTime: c.t,
        uJit: P.jit,
        uRes: [out.w, out.h],
        uInv: P.inv ? 1 : 0,
        uGain: P.gain,
      },
      { uH: c.ins[0].tex },
    );
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.drawArrays(gl.POINTS, 0, nx * ny);
    gl.disable(gl.BLEND);
  },
});

// ------------------------------------------------------------------ 3D dust
// Drawn on the GPU as soft glowing specks; each takes its color from the picture right where it lands on screen.
const DUST_VERT =
  XFORM +
  `
uniform sampler2D uH; uniform float uTime; uniform float uBox; uniform float uDot; uniform float uDrift; uniform float uSwirl;
uniform float uMode; uniform vec3 uCol; uniform float uAlpha; uniform vec2 uRes;
out vec3 vCol; out float vA;
vec3 hsv(vec3 c){ vec3 p=abs(fract(c.xxx+vec3(1.,2./3.,1./3.))*6.-3.); return c.z*mix(vec3(1.),clamp(p-1.,0.,1.),c.y); }
void main(){ float k=float(gl_VertexID); vec2 s=vec2(k*.618,k*.377);
  float h1=hash21(s), h2=hash21(s+5.1), h3=hash21(s+9.7), h4=hash21(s+13.3);
  float a=uTime*uSwirl*(.3+h1)*.3;
  vec3 p=vec3(h1*2.-1.+sin(uTime*.3*uDrift+k)*.05*uDrift, h2*2.-1.+sin(uTime*.23*uDrift+k*1.7)*.05*uDrift, h3*2.-1.);
  p.xz=vec2(p.x*cos(a)-p.z*sin(a),p.x*sin(a)+p.z*cos(a));
  p*=uBox; gl_Position=proj(p);
  float persp=uCam/max(uCam-rotv(p).z*uScale,.1);
  vec2 sc=gl_Position.xy/gl_Position.w*.5+.5;
  vec3 col=uMode<.5?texture(uH,clamp(sc,0.,1.)).rgb*1.5+.04:(uMode<1.5?uCol:hsv(vec3(fract(h1+uTime*.055),.75,1.)));
  float tw=.65+.35*sin(uTime*(1.+h4*2.)+h4*40.);
  vCol=col; vA=uAlpha*tw*clamp(persp*.9,.35,1.4);
  gl_PointSize=max(1.5,uDot*(.6+h4*.8)*persp*uRes.y/700.); }`;
const DUST_FRAG = `#version 300 es
precision highp float; in vec3 vCol; in float vA; out vec4 o;
void main(){ vec2 q=gl_PointCoord-.5; float d2=dot(q,q); float m=exp(-d2*22.)+.6*exp(-d2*90.); if(m<.01) discard; o=vec4(vCol*m*vA,m*vA*.8); }`;
add({
  type: 'dust3d',
  label: '3D dust',
  cat: 'd3',
  costly: true,
  inputs: 1,
  optionalInput: true,
  desc: 'A cloud of tiny particles floating inside a 3D box that turns with the same camera as the Wire cube. They take their color from your picture, or one color you pick.',
  frags: { main: OV },
  params: [
    G('Dust'),
    R('count', 'Particles', 50, 4000, 1600, 10),
    R('size', 'Box size', 0.3, 2.5, 1.1),
    R('dot', 'Dot size', 0.3, 5, 2.2),
    R('drift', 'Float', 0, 2, 0.5),
    R('swirl', 'Swirl', 0, 2, 0.3),
    S('cmode', 'Color', ['From picture', 'One color', 'Rainbow'], 0),
    C('color', 'Dust color', '#cfe3ff'),
    R('alpha', 'Opacity', 0.1, 1, 0.8),
    R('dim', 'Picture brightness', 0, 1.2, 1),
    R('gain', 'Glow', 0.3, 3, 1.2),
    ...VIEW_PARAMS(),
  ],
  render(c) {
    const e = c.eng,
      gl = e.gl,
      P = c.P,
      V = viewOf(c, P),
      tmp = c.tmp('dust');
    gl.bindFramebuffer(gl.FRAMEBUFFER, tmp.fbo);
    gl.viewport(0, 0, tmp.w, tmp.h);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const pm = e.program('3d:dust3d', { vert: DUST_VERT, frag: DUST_FRAG });
    if (pm) {
      gl.useProgram(pm.prog);
      e.setUniforms(
        pm,
        {
          uRot: V.rot,
          uCam: P.cam,
          uAspect: c.aspect,
          uScale: P.zoom,
          uTime: c.t,
          uBox: P.size,
          uDot: P.dot,
          uDrift: P.drift,
          uSwirl: P.swirl,
          uMode: c.ins[0] ? P.cmode : Math.max(1, P.cmode),
          uCol: hex(P.color),
          uAlpha: P.alpha,
          uRes: [tmp.w, tmp.h],
        },
        { uH: c.ins[0]?.tex },
      );
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.drawArrays(gl.POINTS, 0, P.count | 0);
      gl.disable(gl.BLEND);
    }
    c.run('main', c.out, {}, { uOv: tmp.tex });
  },
});

// ------------------------------------------------------------------ tilt in 3D
add({
  type: 'tilt3d',
  label: 'Tilt in 3D',
  cat: 'd3',
  inputs: 1,
  desc: 'Tilts the whole picture like a flat card leaning in 3D on the X and Y axes, with perspective, while everything on it stays as it is. It can sway on its own.',
  params: [
    R('tx', 'Tilt X', -80, 80, 30, 1, '°'),
    R('ty', 'Tilt Y', -80, 80, -34, 1, '°'),
    R('rz', 'Roll', -45, 45, -4, 1, '°'),
    R('sway', 'Sway', 0, 40, 16, 1, '°'),
    R('speed', 'Sway speed', 0, 2, 0.4),
    R('persp', 'Perspective', 0.6, 6, 1.7),
    R('zoom', 'Zoom', 0.3, 2, 0.8),
    S('bgm', 'Behind it', ['Black', 'Dim picture'], 0),
    R('edge', 'Edge line', 0, 1, 0.55),
    C('edgec', 'Edge color', '#ffffff'),
    R('shade', 'Light falloff', 0, 1, 0.25),
  ],
  frag: `
void main(){ vec2 p=(vUv-.5)*vec2(uAspect,1.)/p_zoom; float ax=radians(p_tx+sin(uTime*p_speed)*p_sway), ay=radians(p_ty+cos(uTime*p_speed*.8)*p_sway), az=radians(p_rz);
  vec3 u=vec3(1.,0.,0.), v=vec3(0.,1.,0.); mat2 R1=rot(ax); v.yz=R1*v.yz; u.yz=R1*u.yz; mat2 R2=rot(ay); u.xz=R2*u.xz; v.xz=R2*v.xz; mat2 R3=rot(az); u.xy=R3*u.xy; v.xy=R3*v.xy;
  vec3 n=cross(u,v); vec3 ro=vec3(0.,0.,-p_persp); vec3 rd=normalize(vec3(p,p_persp)); float dn=dot(rd,n);
  vec3 bg=p_bgm>.5?T0(vUv)*.25:vec3(0.); vec3 col=bg;
  if(abs(dn)>1e-4){ float t=-dot(ro,n)/dn; if(t>0.){ vec3 h=ro+rd*t; vec2 q=vec2(dot(h,u),dot(h,v)); vec2 uv=q/vec2(uAspect,1.)+.5;
    if(uv.x>=0.&&uv.x<=1.&&uv.y>=0.&&uv.y<=1.){ col=T0(uv)*(1.-p_shade*clamp((t-p_persp)/p_persp*1.5,0.,1.));
      vec2 ed=min(uv,1.-uv)*vec2(uAspect,1.); col=mix(col,p_edgec,p_edge*smoothstep(.006,.0,min(ed.x,ed.y))); } } }
  fragColor=vec4(clamp(col,0.,1.),1.); }`,
});

// ------------------------------------------------------------------ square particles
add({
  type: 'squareparts',
  label: 'Square particles',
  cat: 'fx',
  inputs: 1,
  desc: 'Breaks the bright parts of the picture into little colored squares of different sizes that float and drift off the subject, like pixels coming loose.',
  params: [
    R('size', 'Square scale', 0.01, 0.15, 0.05),
    R('sq', 'Square size', 0.2, 1.5, 0.95),
    R('density', 'How many', 0, 1, 0.55),
    R('thr', 'Brightness needed', 0, 1, 0.18),
    R('spread', 'Drift distance', 0, 3, 1.6),
    R('speed', 'Drift speed', 0, 2, 0.45),
    R('opacity', 'Opacity', 0, 1, 0.95),
    R('boost', 'Color boost', 0.5, 3, 1.9),
    R('pic', 'Picture behind', 0, 1, 0.55),
  ],
  frag: `
void main(){ vec3 acc=T0(vUv)*p_pic; vec2 asp=vec2(uAspect,1.);
  for(int L=0;L<3;L++){ float cs=p_size*(L==0?1.:(L==1?.55:.3)); vec2 g=vUv*asp/cs;
    for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 id=floor(g)+vec2(float(i),float(j)); float h=hash21(id+float(L)*17.3); if(h>p_density) continue;
      vec2 ctr=(id+.5+(hash22(id+float(L))-.5)*.6)*cs/asp; vec3 col=T0(ctr); if(luma(col)<p_thr) continue;
      vec2 dr=(hash22(id*1.7+3.)-.5)*2.; vec2 pos=ctr+dr*p_spread*cs*(.5+.5*sin(uTime*p_speed+h*6.28))/asp;
      float sz=cs*(.12+.38*hash11(h*91.7))*p_sq; vec2 d=abs((vUv-pos)*asp); if(max(d.x,d.y)<sz) acc=mix(acc,col*p_boost,p_opacity); } }
  fragColor=vec4(acc,1.); }`,
});

// ------------------------------------------------------------------ grid tracker
add({
  type: 'gridtrack',
  label: 'Grid tracker',
  cat: 'detect',
  costly: true,
  inputs: 1,
  desc: 'A measuring-grid tracker: white frames marked 0.375 / 0.5 / 0.625, with thin right-angle lines running from the bright points in the picture to the frames, in the picture’s colors.',
  frags: { main: OV },
  params: [
    R('count', 'Points', 5, 200, 70, 1),
    R('thr', 'Brightness needed', 0, 1, 0.3),
    R('bands', 'Frames', 0, 6, 3, 1),
    R('fx0', 'Frame left', 0, 1, 0.375),
    R('fx1', 'Frame right', 0, 1, 0.625),
    B('labels', 'Number labels', true),
    R('alpha', 'Line opacity', 0.05, 1, 0.45),
    S('cmode', 'Line color', ['From picture', 'White'], 0),
    R('dot', 'Point squares', 0, 8, 2.5, 0.5),
    R('rate', 'Update rate', 2, 30, 12, 1, 'fps'),
    R('dim', 'Picture brightness', 0, 1.2, 1),
    R('gain', 'Brightness', 0.3, 3, 1.1),
  ],
  render(c) {
    const s = c.state,
      P = c.P,
      W = c.out.w,
      H = c.out.h,
      ctx = canvasFor(c);
    if (due(c, P.rate) || s.dirty) {
      const g = grid(c, 80);
      ctx.clearRect(0, 0, W, H);
      if (g) {
        const cand = [];
        for (let i = 0; i < g.L.length; i++) if (g.L[i] > P.thr) cand.push(i);
        const seed = Math.floor(c.t * 0.5),
          pts = [];
        for (let k = 0; k < Math.min(P.count, cand.length); k++) {
          const i = cand[Math.floor(hash(k * 7.3 + seed * 0.13) * cand.length)];
          pts.push({ i, x: ((i % g.gw) + 0.5) / g.gw, y: (((i / g.gw) | 0) + 0.5) / g.gh });
        }
        const ys = pts.map(p => p.y).sort((a, b) => a - b),
          bands = [];
        for (let b = 0; b < P.bands; b++)
          bands.push(ys.length ? ys[Math.floor(((b + 0.5) / P.bands) * ys.length)] : (b + 1) / (P.bands + 1));
        const cols = [P.fx0, (P.fx0 + P.fx1) / 2, P.fx1],
          lw = Math.max(0.8, H / 1100),
          fs = Math.max(8, Math.round(H / 70));
        ctx.lineWidth = lw;
        for (const p of pts) {
          const col = P.cmode < 0.5 ? g.col(p.i, P.alpha, 1.5) : `rgba(255,255,255,${P.alpha})`;
          const gx = cols.reduce((a, b) => (Math.abs(b - p.x) < Math.abs(a - p.x) ? b : a), cols[0]) + (hash(p.i) - 0.5) * 0.25,
            by = bands.length ? bands.reduce((a, b) => (Math.abs(b - p.y) < Math.abs(a - p.y) ? b : a)) : p.y;
          ctx.strokeStyle = col;
          ctx.beginPath();
          ctx.moveTo(p.x * W, p.y * H);
          ctx.lineTo(gx * W, p.y * H);
          ctx.lineTo(gx * W, by * H);
          ctx.stroke();
          if (P.dot > 0) {
            const q = ((P.dot * H) / 600) * (0.5 + hash(p.i * 3.1));
            ctx.fillStyle = P.cmode < 0.5 ? g.col(p.i, 0.9, 1.6) : 'rgba(255,255,255,.9)';
            ctx.fillRect(p.x * W - q / 2, p.y * H - q / 2, q, q);
          }
        }
        ctx.strokeStyle = 'rgba(255,255,255,.9)';
        ctx.fillStyle = 'rgba(255,255,255,.95)';
        ctx.lineWidth = lw * 1.8;
        ctx.font = `${fs}px ui-monospace,Menlo,monospace`;
        for (let b = 0; b < bands.length; b++) {
          const y = bands[b] * H,
            y2 = (b + 1 < bands.length ? bands[b + 1] : Math.min(0.98, bands[b] + 0.15)) * H;
          ctx.beginPath();
          ctx.moveTo(cols[0] * W, y);
          ctx.lineTo(cols[2] * W, y);
          ctx.moveTo(cols[1] * W, y);
          ctx.lineTo(cols[1] * W, y2);
          ctx.moveTo(cols[0] * W, y);
          ctx.lineTo(cols[0] * W, y2);
          ctx.stroke();
          for (const x of cols) {
            ctx.beginPath();
            ctx.arc(x * W, y, lw * 2.4, 0, 7);
            ctx.fill();
            if (P.labels) ctx.fillText(x.toFixed(3).replace(/0+$/, '').replace(/\.$/, ''), x * W + 4, y - 4);
          }
        }
      }
      s.tex = c.eng.upload(s.tex, s.cv);
      s.dirty = false;
    }
    c.run('main', c.out, {}, { uOv: s.tex });
  },
});

// ------------------------------------------------------------------ color wash
add({
  type: 'colorwash',
  label: 'Color wash',
  cat: 'fx',
  inputs: 1,
  desc: 'Repaints the picture with a sweep of color while keeping its light and shade: a rainbow across it, a rainbow by brightness, around the middle, or two colors you pick. Dark stays dark.',
  params: [
    S(
      'mode',
      'Colors go',
      ['Rainbow across', 'Rainbow by brightness', 'Rainbow around the middle', 'Two colors across', 'Two colors by brightness'],
      0,
    ),
    R('angle', 'Direction', 0, 360, 35, 1, '°'),
    R('scale', 'How many colors', 0.2, 3, 1),
    R('hue', 'Start color', 0, 1, 0.3),
    R('speed', 'Cycle speed', -1, 1, 0.05),
    R('sat', 'Saturation', 0, 1, 0.9),
    C('c1', 'Color 1', '#1fff7a'),
    C('c2', 'Color 2', '#ff3ad1'),
    R('amount', 'Amount', 0, 1, 1),
    R('gain', 'Brightness', 0.3, 3, 1.4),
    R('black', 'Deeper blacks', 0, 1, 0.3),
  ],
  frag: `
void main(){ vec3 src=T0(vUv); float l=luma(src); vec2 p=(vUv-.5)*vec2(uAspect,1.); float a=radians(p_angle);
  float k=p_mode<.5||p_mode>2.5&&p_mode<3.5?dot(p,vec2(cos(a),sin(a)))+.5:(p_mode<1.5||p_mode>3.5?l:atan(p.y,p.x)/TAU+.5);
  vec3 tint=p_mode<2.5?hsv2rgb(vec3(fract(p_hue+k*p_scale+uTime*p_speed),p_sat,1.)):mix(p_c1,p_c2,clamp(k*p_scale+(p_scale<1.?(1.-p_scale)*.5:0.),0.,1.));
  float lv=pow(l,1.+p_black*1.5); vec3 c=mix(src,tint*lv*p_gain,p_amount); fragColor=vec4(c,1.); }`,
});

// ------------------------------------------------------------------ sparkle dust
add({
  type: 'sparkle',
  label: 'Sparkle dust',
  cat: 'sim',
  inputs: 1,
  desc: 'Rebuilds the picture out of thousands of tiny twinkling sparkles in its own colors, slowly swirling, with star rays on the brightest ones.',
  params: [
    R('density', 'Sparkle density', 20, 260, 110, 1),
    R('size', 'Sparkle size', 0.2, 3, 1.4),
    R('thr', 'Brightness needed', 0, 1, 0.08),
    R('twinkle', 'Twinkle speed', 0, 8, 2.5),
    R('swirl', 'Swirl', 0, 2, 0.6),
    R('speed', 'Swirl speed', 0, 2, 0.3),
    R('rays', 'Star rays', 0, 2, 1),
    R('boost', 'Sparkle brightness', 0.3, 6, 3.2),
    R('pic', 'Picture behind', 0, 1, 0.12),
  ],
  frag: `
void main(){ vec2 asp=vec2(uAspect,1.); vec3 c=T0(vUv)*p_pic; float t=uTime*p_speed;
  for(int L=0;L<2;L++){ float n=p_density*(L==0?1.:1.9); vec2 q=vUv*asp; q+=vec2(sin(q.y*3.+t),cos(q.x*3.-t*1.3))*.02*p_swirl; vec2 g=q*n;
    for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 id=floor(g)+vec2(float(i),float(j)); float h=hash21(id+float(L)*31.); vec2 pp=id+hash22(id+float(L)*7.);
      vec3 col=T0(clamp(pp/n/asp,0.,1.)); float l=luma(col); if(l<p_thr) continue;
      float tw=.5+.5*sin(uTime*p_twinkle*(.4+h)+h*40.); tw=tw*tw*tw;
      vec2 d=(g-pp); float r2=dot(d,d); float sz=.09*p_size*(.5+l)*(L==0?1.:.6);
      float core=exp(-r2/(sz*sz))+exp(-sqrt(r2)/(sz*2.5))*.12; float ray=0.; if(h>.82) ray=(exp(-abs(d.x)*14./p_size)*exp(-abs(d.y)*1.6/p_size)+exp(-abs(d.y)*14./p_size)*exp(-abs(d.x)*1.6/p_size))*p_rays*.5;
      c+=col*p_boost*(core+ray)*tw*(.35+l); } }
  fragColor=vec4(c,1.); }`,
});

// ------------------------------------------------------------------ repel orb
add({
  type: 'repelorb',
  label: 'Repel orb',
  cat: 'sim',
  inputs: 1,
  desc: 'A big glowing orb drifts around and everything in the picture pushes away from it, leaving a clear ring around the light. It can wander by itself, follow your finger, or follow your hand.',
  actions: [{ id: 'hand', label: 'Start hand tracking' }],
  params: [
    S('follow', 'Orb moves', ['Wanders by itself', 'Follows my finger', 'Follows my hand'], 0),
    R('roam', 'Wander range', 0, 1, 0.55),
    R('wspeed', 'Wander speed', 0, 2, 0.35),
    G('Push'),
    R('radius', 'Push radius', 0.02, 0.6, 0.22),
    R('push', 'Push strength', 0, 1.5, 0.8),
    R('swirlp', 'Swirl around it', 0, 2, 0.3),
    G('Glow'),
    R('core', 'Orb size', 0.005, 0.15, 0.035),
    R('bright', 'Orb brightness', 0, 4, 1.6),
    R('halo', 'Halo', 0, 3, 1),
    R('rays', 'Light rays', 0, 2, 0.7),
    C('oc', 'Orb color', '#dff6ff'),
  ],
  frag: `
uniform vec2 uOrb;
void main(){ vec2 asp=vec2(uAspect,1.); vec2 d=(vUv-uOrb)*asp; float r=length(d); vec2 dir=r>1e-4?d/r:vec2(0.);
  float f=exp(-(r*r)/(p_radius*p_radius)); float rs=r-p_radius*p_push*f; float sw=p_swirlp*f*1.5;
  vec2 dd=rot(sw)*dir; vec3 c=rs>0.?T0(uOrb+dd*rs/asp):vec3(0.);
  float core=exp(-r*r/(p_core*p_core))*p_bright; float halo=p_halo*.06/(.02+r*r*30.);
  float ang=atan(d.y,d.x); float ray=pow(abs(sin(ang*7.+uTime*.3)),24.)+pow(abs(sin(ang*11.-uTime*.2)),40.)*.6; ray*=p_rays*exp(-r*6.)*.5;
  c+=p_oc*(core+halo*.15+ray); fragColor=vec4(c,1.); }`,
  render(c) {
    const P = c.P,
      inp = c.app.inputs,
      s = c.state;
    let x, y;
    const t = c.t * P.wspeed;
    const wx = 0.5 + (Math.sin(t * 1.07) * 0.7 + Math.sin(t * 2.31 + 1) * 0.3) * 0.5 * P.roam,
      wy = 0.5 + (Math.sin(t * 0.83 + 2) * 0.7 + Math.cos(t * 1.9) * 0.3) * 0.5 * P.roam;
    if (P.follow > 1.5 && inp.hand.present) {
      x = inp.hand.x;
      y = inp.hand.y;
    } else if (P.follow > 0.5 && P.follow < 1.5) {
      x = inp.pointer.x;
      y = 1 - inp.pointer.y;
    } else {
      x = wx;
      y = wy;
    }
    s.ox = s.ox === undefined ? x : s.ox + (x - s.ox) * 0.15;
    s.oy = s.oy === undefined ? y : s.oy + (y - s.oy) * 0.15;
    c.run('main', c.out, { uOrb: [s.ox, s.oy] });
  },
});

// ------------------------------------------------------------------ space lines
add({
  type: 'spacelines',
  label: 'Space lines',
  cat: 'd3',
  costly: true,
  inputs: 1,
  optionalInput: true,
  desc: 'Long thin lines stretched through 3D space around your picture, turning with the same camera as the Wire cube and 3D points, so the scene feels like a huge measured room.',
  frags: { main: OV },
  params: [
    G('Lines'),
    R('count', 'Lines', 2, 120, 18, 1),
    R('spread', 'Room size', 1, 8, 3.5),
    R('alpha', 'Opacity', 0.05, 1, 0.35),
    R('lw', 'Line width', 0.4, 3, 0.8, 0.1),
    R('mix', 'Warm lines', 0, 1, 0.5),
    C('c1', 'Warm color', '#ff8a3a'),
    C('c2', 'Cool color', '#e8eef8'),
    R('reshuffle', 'Reshuffle every', 0, 10, 0, 0.5, 's'),
    R('dim', 'Picture brightness', 0, 1.2, 1),
    R('gain', 'Brightness', 0.3, 3, 1.1),
    ...VIEW_PARAMS(),
  ],
  render(c) {
    const s = c.state,
      P = c.P,
      W = c.out.w,
      H = c.out.h,
      ctx = canvasFor(c),
      V = viewOf(c, P),
      seed = P.reshuffle > 0 ? Math.floor(c.t / P.reshuffle) * 31 : 0;
    ctx.clearRect(0, 0, W, H);
    ctx.lineWidth = (P.lw * H) / 900;
    for (let k = 0; k < P.count; k++) {
      const r = i => (hash(k * 13.1 + i + seed) * 2 - 1) * P.spread;
      const a = [r(1), r(2), r(3)],
        b = [r(4), r(5), r(6)];
      // long lines: push both ends far out along their direction
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
        A = a.map((v, i) => v - d[i] * 2),
        Bp = b.map((v, i) => v + d[i] * 2);
      const steps = 24;
      ctx.strokeStyle = hash(k * 5.7 + seed) < P.mix ? rgba(P.c1, P.alpha) : rgba(P.c2, P.alpha);
      ctx.beginPath();
      let pen = false;
      for (let i = 0; i <= steps; i++) {
        const f = i / steps,
          p = proj([A[0] + (Bp[0] - A[0]) * f, A[1] + (Bp[1] - A[1]) * f, A[2] + (Bp[2] - A[2]) * f], V);
        if (p[3] * 1 > P.cam * 0.9) {
          pen = false;
          continue;
        }
        if (!pen) {
          ctx.moveTo(p[0], p[1]);
          pen = true;
        } else ctx.lineTo(p[0], p[1]);
      }
      ctx.stroke();
    }
    s.tex = c.eng.upload(s.tex, s.cv);
    c.run('main', c.out, {}, { uOv: s.tex });
  },
});

// ------------------------------------------------------------------ slit streak
add({
  type: 'slitstreak',
  label: 'Slit streak',
  cat: 'glitch',
  inputs: 1,
  desc: 'Bands of the picture get pulled sideways into long thin streaks, like a scanner slit dragging one column across, with bright hairline glints. The bands jump around over time.',
  params: [
    R('bands', 'Bands', 1, 8, 3, 1),
    R('height', 'Band height', 0.01, 0.4, 0.13),
    R('stretch', 'Streak', 0, 1, 0.95),
    R('speed', 'Jump speed', 0, 4, 0.8),
    R('glint', 'Hairline glints', 0, 2, 1.3),
    R('lines', 'Line spacing', 20, 400, 160, 1),
    B('both', 'Streak both ways', false),
  ],
  frag: `
void main(){ vec3 c=T0(vUv); float tq=floor(uTime*p_speed);
  for(int i=0;i<8;i++){ if(float(i)>=p_bands) break; float h=hash11(float(i)*3.7+tq*.13); float y0=h*(1.-p_height); if(vUv.y<y0||vUv.y>y0+p_height) continue;
    float sx=hash11(float(i)*9.1+tq*.71); float dir=p_both>.5?sign(vUv.x-sx):1.; float x=mix(vUv.x,sx,p_stretch*(dir>0.?step(sx,vUv.x):1.));
    vec3 s=T0(vec2(x,vUv.y)); float ln=pow(.5+.5*sin(vUv.y*p_lines*6.2831+hash11(floor(vUv.y*p_lines))*6.),18.)*p_glint; c=s+vec3(ln)*luma(s+.2); }
  fragColor=vec4(c,1.); }`,
});

// ------------------------------------------------------------------ particle emission
add({
  type: 'emit',
  label: 'Particle emission',
  cat: 'sim',
  costly: true,
  inputs: 1,
  desc: 'Bright parts of the picture constantly give off tiny glowing particles that stream upward (or any way you point them), drift and fade, so a face or body looks like it is burning off into dust.',
  frags: { main: OV },
  params: [
    R('rate', 'Particles per frame', 5, 500, 260, 1),
    R('max', 'Most at once', 200, 8000, 4500, 50),
    R('thr', 'Brightness needed', 0, 1, 0.3),
    R('angle', 'Direction', 0, 360, 90, 1, '°'),
    R('speed', 'Speed', 0, 3, 0.8),
    R('spread', 'Spread', 0, 2, 0.5),
    R('turb', 'Turbulence', 0, 2, 0.6),
    R('life', 'Lifetime', 0.3, 6, 2.6, 0.1, 's'),
    R('dot', 'Dot size', 0.3, 4, 1.7),
    R('boost', 'Particle brightness', 0.5, 3, 2),
    R('dim', 'Picture brightness', 0, 1.2, 0.8),
    R('gain', 'Glow', 0.3, 3, 1.2),
  ],
  render(c) {
    const s = c.state,
      P = c.P,
      W = c.out.w,
      H = c.out.h,
      ctx = canvasFor(c);
    const dt = Math.min(0.05, Math.max(0, c.t - (s.lt ?? c.t)));
    s.lt = c.t;
    s.ps = s.ps || [];
    if (due(c, 15) || !s.g) s.g = grid(c, 96) || s.g;
    const g = s.g,
      ps = s.ps,
      a = (P.angle * Math.PI) / 180,
      vx = Math.cos(a) * P.speed * 0.15,
      vy = -Math.sin(a) * P.speed * 0.15;
    if (g && dt > 0) {
      let tries = 0;
      for (let n = 0; n < P.rate && tries < P.rate * 4 && ps.length < P.max; tries++) {
        const i = Math.floor(Math.random() * g.L.length);
        if (g.L[i] < P.thr) continue;
        n++;
        ps.push({
          x: ((i % g.gw) + Math.random()) / g.gw,
          y: (((i / g.gw) | 0) + Math.random()) / g.gh,
          vx: vx + (Math.random() - 0.5) * P.spread * 0.1,
          vy: vy + (Math.random() - 0.5) * P.spread * 0.1,
          age: 0,
          life: P.life * (0.5 + Math.random()),
          o: i,
        });
      }
    }
    ctx.clearRect(0, 0, W, H);
    const r = (P.dot * H) / 1000;
    for (let k = ps.length - 1; k >= 0; k--) {
      const p = ps[k];
      p.age += dt;
      if (p.age > p.life) {
        ps[k] = ps[ps.length - 1];
        ps.pop();
        continue;
      }
      const n = Math.sin(p.y * 13 + c.t * 2 + p.o) * P.turb * 0.05;
      p.x += (p.vx + n) * dt;
      p.y += (p.vy + Math.cos(p.x * 11 + c.t * 1.7) * P.turb * 0.03) * dt;
      const f = 1 - p.age / p.life;
      ctx.fillStyle = g ? g.col(p.o, f, P.boost) : `rgba(255,255,255,${f})`;
      const q = r * (0.5 + f);
      ctx.fillRect(p.x * W - q, p.y * H - q, q * 2, q * 2);
    }
    s.tex = c.eng.upload(s.tex, s.cv);
    c.run('main', c.out, {}, { uOv: s.tex });
  },
});

// ------------------------------------------------------------------ voxel boxes
// From the flower clip: a few areas of the picture are each caught in their own 3D wire box. Inside, that
// patch is rebuilt as chunky 3D voxels (brightness pushes them out) and the box turns on its axis, while the
// rest of the picture stays flat and dimmer.
const VOX_VERT = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D uH; uniform vec4 uReg; uniform vec3 uRot; uniform float uN; uniform float uAy; uniform float uDepth; uniform float uThr; uniform float uCam; uniform float uAspect; uniform float uVox; uniform vec2 uRes; uniform float uTime;
out vec3 vCol; out float vSh;
vec3 rotv(vec3 p){ float cx=cos(uRot.x),sx=sin(uRot.x),cy=cos(uRot.y),sy=sin(uRot.y),cz=cos(uRot.z),sz=sin(uRot.z);
  p=vec3(p.x,p.y*cx-p.z*sx,p.y*sx+p.z*cx); p=vec3(p.x*cy+p.z*sy,p.y,-p.x*sy+p.z*cy); p=vec3(p.x*cz-p.y*sz,p.x*sz+p.y*cz,p.z); return p; }
void main(){ int id=gl_VertexID; int nx=int(uN); int ny=max(2,int(uN*uAy+.5)); vec2 ij=vec2(float(id%nx),float(id/nx));
  if(ij.y>=float(ny)){ gl_Position=vec4(2.,2.,2.,1.); return; }
  vec2 lu=(ij+.5)/vec2(float(nx),float(ny)); vec2 uv=uReg.xy-uReg.zw+lu*uReg.zw*2.;
  vec3 c=texture(uH,uv).rgb; float l=dot(c,vec3(.299,.587,.114)); vCol=c; gl_PointSize=1.;
  if(l<uThr){ gl_Position=vec4(2.,2.,2.,1.); return; }
  vec3 p=vec3(lu.x*2.-1.,(lu.y*2.-1.)*uAy,(l-.5)*uDepth); vec3 r=rotv(p); float k=uCam/max(uCam-r.z,.2);
  vSh=.65+.35*clamp(r.z*.8+.5,0.,1.);
  vec2 clip=(uReg.xy*2.-1.)+vec2(r.x*k*uReg.z*2.,r.y*k*uReg.z*2.*uAspect);
  gl_Position=vec4(clip,clamp(-r.z*.1,-1.,1.),1.); gl_PointSize=max(1.,uReg.z*2.*uRes.x/uN*k*uVox); }`;
const VOX_FRAG = `#version 300 es
precision highp float; in vec3 vCol; in float vSh; out vec4 o; uniform float uGain;
void main(){ vec2 q=abs(gl_PointCoord-.5); float e=max(q.x,q.y); o=vec4(vCol*uGain*vSh*(e>.42?.55:1.),1.); }`;
add({
  type: 'voxelboxes',
  label: 'Voxel boxes',
  cat: 'd3',
  inputs: 1,
  desc: 'Catches a few areas of the picture (it finds the brightest, or you place them on a grid) each in its own 3D wire box. Inside, that patch becomes chunky 3D pixel blocks that turn on an axis, while the rest of the picture stays flat and dimmer.',
  frags: {
    comp: `uniform sampler2D uOv; uniform sampler2D uVx;
vec3 ovGlow(vec2 uv){ vec3 s=vec3(0.); for(int i=0;i<12;i++){ float a=float(i)*.5236+.26; for(int r=1;r<=3;r++){ vec2 o=vec2(cos(a),sin(a))*float(r*r)*.0022*vec2(1./uAspect,1.); vec4 t=texture(uOv,uv+o); s+=t.rgb*t.a/float(r); } } return s/14.; }
uniform vec4 uR0,uR1,uR2,uR3,uR4,uR5;
vec4 RR(int i){ return i==0?uR0:i==1?uR1:i==2?uR2:i==3?uR3:i==4?uR4:uR5; }
void main(){ vec3 base=T0(vUv); float inBox=0.; vec2 asp=vec2(uAspect,1.);
  for(int i=0;i<6;i++){ vec4 r=RR(i); if(r.z<=0.) continue; vec2 d=abs(vUv-r.xy); if(d.x<r.z*p_pad&&d.y<r.w*p_pad) inBox=1.; }
  vec3 c=base*mix(p_outside,p_hole,inBox); vec4 vx=texture(uVx,vUv); c=max(c,vx.rgb); vec4 ov=texture(uOv,vUv); c=c*(1.-ov.a*.5)+ov.rgb*p_gain+ovGlow(vUv)*p_gain*.8; fragColor=vec4(c,1.); }`,
  },
  params: [
    G('Boxes'),
    R('count', 'Boxes', 1, 6, 3, 1),
    S('place', 'Where', ['Brightest areas', 'Stacked down the middle', 'Grid'], 0),
    R('bsize', 'Box size', 0.04, 0.3, 0.085),
    R('rescan', 'Look for new areas every', 0, 10, 3, 0.5, 's'),
    G('Voxels'),
    R('n', 'Blocks across', 8, 80, 26, 1),
    R('vox', 'Block size', 0.4, 1.6, 0.95),
    R('depth', 'Depth', 0, 2, 0.7),
    R('thr', 'Drop dark blocks', 0, 0.8, 0.06),
    R('vgain', 'Block brightness', 0.3, 3, 1.4),
    G('Turning'),
    S('axis', 'Turn on', [...TURN_MODES, 'Keep spinning, tilted'], 0),
    R('spin', 'Turn speed', -90, 90, 25, 1, '°/s'),
    W(R('swing', 'How far it turns', 2, 90, 26, 1, '°'), { axis: [0, 1, 2] }),
    R('tilt', 'Extra tilt', -60, 60, 0, 1, '°'),
    R('stagger', 'Each box turns differently', 0, 1, 0),
    G('Wire box'),
    R('pad', 'Box padding', 1, 1.6, 1.1),
    R('lat', 'Lattice lines', 0, 8, 3, 1),
    C('color', 'Line color', '#e8eef8'),
    R('alpha', 'Line opacity', 0.1, 1, 0.75),
    B('labels', 'Number labels', true),
    G('Picture'),
    R('outside', 'Picture outside the boxes', 0, 1.2, 0.45),
    R('hole', 'Flat picture behind the blocks', 0, 1, 0.12),
    R('gain', 'Line glow', 0.3, 3, 1.2),
  ],
  render(c) {
    const s = c.state,
      P = c.P,
      W = c.out.w,
      H = c.out.h,
      ctx = canvasFor(c),
      asp = c.aspect,
      n = P.count | 0;
    // pick the regions (centre + half size, uv with y up)
    if (
      !s.regs ||
      s.regs.length !== n ||
      s.placeKey !== `${P.place}|${P.bsize}` ||
      (P.rescan > 0 && c.t - (s.scanT ?? -99) > P.rescan) ||
      c.t < (s.scanT ?? 0)
    ) {
      s.scanT = c.t;
      s.placeKey = `${P.place}|${P.bsize}`;
      const rw = P.bsize,
        rh = P.bsize * asp * 0.9,
        regs = [];
      if (P.place < 0.5) {
        const g = grid(c, 48);
        if (g) {
          const used = [];
          const score = (gx, gy) => {
            let a = 0,
              k = 0;
            for (let y = gy - 3; y <= gy + 3; y++)
              for (let x = gx - 3; x <= gx + 3; x++)
                if (x >= 0 && y >= 0 && x < g.gw && y < g.gh) {
                  a += g.L[y * g.gw + x];
                  k++;
                }
            return a / k;
          };
          const cands = [];
          for (let y = 2; y < g.gh - 2; y += 2)
            for (let x = 2; x < g.gw - 2; x += 2)
              cands.push([score(x, y) + hash(x * 3 + y * 7 + Math.floor(c.t / Math.max(1, P.rescan))) * 0.05, x, y]);
          cands.sort((a, b) => b[0] - a[0]);
          for (const [, x, y] of cands) {
            if (regs.length >= n) break;
            const u = (x + 0.5) / g.gw,
              v = 1 - (y + 0.5) / g.gh;
            if (used.some(([uu, vv]) => Math.abs(uu - u) < rw * 2.1 && Math.abs(vv - v) < rh * 2.1)) continue;
            used.push([u, v]);
            regs.push([Math.min(1 - rw, Math.max(rw, u)), Math.min(1 - rh, Math.max(rh, v))]);
          }
        }
      }
      while (regs.length < n) {
        const i = regs.length;
        if (P.place > 1.5) {
          const cols = Math.ceil(Math.sqrt(n)),
            rows = Math.ceil(n / cols);
          regs.push([((i % cols) + 0.5) / cols, 1 - (((i / cols) | 0) + 0.5) / rows]);
        } else regs.push([0.5 + (i % 2 ? 0.08 : -0.08), 1 - (i + 0.5) / n]);
      }
      s.target = regs.map(([u, v]) => [u, v, rw, rh]);
      if (!s.regs || s.regs.length !== n) s.regs = s.target.map(r => r.slice());
    }
    s.regs = s.regs.map((r, i) => r.map((v, j) => v + (s.target[i][j] - v) * 0.08));
    // draw voxels per region
    const e = c.eng,
      gl = e.gl;
    if (!s.vrt || s.vrt.w !== W || s.vrt.h !== H) {
      if (s.vrt) e.free(s.vrt);
      s.vrt = e.rt(W, H, { depth: true });
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, s.vrt.fbo);
    gl.viewport(0, 0, W, H);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 1);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const pm = e.program('3d:voxelboxes', { vert: VOX_VERT, frag: VOX_FRAG });
    ctx.clearRect(0, 0, W, H);
    const rots = s.regs.map((r, i) => {
      // each box turns the same way, a beat apart at most, so they read as one scene and not as loose confetti
      const off = i * 0.45 * P.stagger;
      if (P.axis > 4.5) {
        const a = ((P.spin * c.t + i * 47 * P.stagger) * Math.PI) / 180;
        return [((P.tilt + 15) * Math.PI) / 180, a, 0];
      }
      const [dx, dy] = stepTurn(c.t - off, { turn: P.axis | 0, spin: P.spin, swing: P.swing });
      return [((P.tilt + dx) * Math.PI) / 180, (dy * Math.PI) / 180, 0];
    });
    if (pm && c.ins[0]) {
      gl.useProgram(pm.prog);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LESS);
      gl.disable(gl.BLEND);
      s.regs.forEach((r, i) => {
        const ay = r[3] / (r[2] * asp),
          N = Math.round(P.n);
        e.setUniforms(
          pm,
          {
            uReg: r,
            uRot: rots[i],
            uN: N,
            uAy: ay,
            uDepth: P.depth,
            uThr: P.thr,
            uCam: 3.2,
            uAspect: asp,
            uVox: P.vox,
            uRes: [W, H],
            uTime: c.t,
            uGain: P.vgain,
          },
          { uH: c.ins[0].tex },
        );
        gl.drawArrays(gl.POINTS, 0, N * Math.max(2, Math.round(N * ay)));
      });
      gl.disable(gl.DEPTH_TEST);
    }
    // wire boxes with the same math
    const lw = Math.max(0.7, H / 1000),
      fs = Math.max(8, Math.round(H / 80));
    ctx.lineWidth = lw;
    ctx.font = `${fs}px ui-monospace,Menlo,monospace`;
    s.regs.forEach((r, i) => {
      const ay = r[3] / (r[2] * asp),
        pd = P.pad,
        dz = Math.max(0.35, P.depth * 0.6) * pd;
      const pj = ([x, y, z]) => {
        const [X, Y, Z] = rotv([x, y, z], rots[i]);
        const k = 3.2 / Math.max(3.2 - Z, 0.2);
        return [(r[0] + X * k * r[2]) * W, (1 - (r[1] + Y * k * r[2] * asp)) * H];
      };
      const V8 = CUBE_V.map(([x, y, z]) => pj([x * pd, y * ay * pd, z * dz]));
      ctx.strokeStyle = rgba(P.color, P.alpha);
      ctx.beginPath();
      for (const [a, b] of CUBE_E) {
        ctx.moveTo(...V8[a]);
        ctx.lineTo(...V8[b]);
      }
      for (let k = 1; k <= P.lat; k++) {
        const f = -1 + (2 * k) / (P.lat + 1);
        let a = pj([f * pd, -ay * pd, -dz]),
          b = pj([f * pd, -ay * pd, dz]);
        ctx.moveTo(...a);
        ctx.lineTo(...b);
        a = pj([-pd, f * ay * pd, -dz]);
        b = pj([pd, f * ay * pd, -dz]);
        ctx.moveTo(...a);
        ctx.lineTo(...b);
      }
      ctx.stroke();
      ctx.fillStyle = rgba(P.color, 0.95);
      for (const v of V8) {
        ctx.beginPath();
        ctx.arc(v[0], v[1], lw * 2.2, 0, 7);
        ctx.fill();
      }
      if (P.labels) {
        const fr = [r[0] - r[2], r[0], r[0] + r[2]];
        ctx.fillText(fr[0].toFixed(3), V8[3][0] + 4, V8[3][1] - 4);
        ctx.fillText(fr[2].toFixed(3), V8[2][0] + 4, V8[2][1] - 4);
      }
    });
    s.tex = c.eng.upload(s.tex, s.cv);
    const u = {};
    for (let i = 0; i < 6; i++) u['uR' + i] = s.regs[i] || [0, 0, 0, 0];
    c.run('comp', c.out, u, { uOv: s.tex, uVx: s.vrt.tex });
  },
});

// =================================================================================================
// The 3D flower-scan set, each part its own node: Depth ghost 3D, Turning bands, Wire lattice 3D, 3D axes and
// Squares in 3D. They all use the shared camera above (Turn and camera settings), so with the same settings
// they stay locked together, and with the Wire cube, 3D points and 3D dust too.
// =================================================================================================

// The shared camera in GLSL: the exact inverse of proj(), so a pixel's ray meets the same 3D points the
// canvas-drawn nodes put there. World x spans ±aspect and y spans ±1 across the frame at zoom 1.
const VIEW_GLSL = `
vec3 rotv3(vec3 p, vec3 r){ float cx=cos(r.x),sx=sin(r.x),cy=cos(r.y),sy=sin(r.y),cz=cos(r.z),sz=sin(r.z);
  p=vec3(p.x,p.y*cx-p.z*sx,p.y*sx+p.z*cx); p=vec3(p.x*cy+p.z*sy,p.y,-p.x*sy+p.z*cy); return vec3(p.x*cz-p.y*sz,p.x*sz+p.y*cz,p.z); }
vec3 unrot3(vec3 p, vec3 r){ float cx=cos(r.x),sx=sin(r.x),cy=cos(r.y),sy=sin(r.y),cz=cos(r.z),sz=sin(r.z);
  p=vec3(p.x*cz+p.y*sz,-p.x*sz+p.y*cz,p.z); p=vec3(p.x*cy-p.z*sy,p.y,p.x*sy+p.z*cy); return vec3(p.x,p.y*cx+p.z*sx,-p.y*sx+p.z*cx); }
// the same stepped turn as stepTurn() in JS: one axis at a time, so flat faces stay square to the screen
vec2 turnNow(){
  int m=int(p_turn+.5); float sp=p_spin, S=p_swing;
  if(m==4) return vec2(0.);
  if(m==3) return vec2(0.,sp*uTime);
  float beat=max(.3,abs(S)/max(1.,abs(sp)))/.62;
  float ph=uTime/beat, k=mod(floor(ph),4.);
  float f=min(1.,fract(ph)/.62); f=f*f*(3.-2.*f);
  float amt=S*(sp<0.?-1.:1.), there= mod(k,2.)<.5? f : 1.-f;
  if(m==1) return vec2(0.,amt*there);
  if(m==2) return vec2(amt*there,0.);
  return k<2. ? vec2(0.,amt*there) : vec2(amt*there,0.);
}
void viewRay(out vec3 ro, out vec3 rd){
  vec2 tn=turnNow(); vec3 r=radians(vec3(p_rx+tn.x,p_ry+tn.y,p_rz)); vec2 s=(vUv-.5)*2.;
  ro=unrot3(vec3(0.,0.,p_cam),r)/p_zoom; rd=normalize(unrot3(vec3(s.x*uAspect,s.y,-p_cam),r)); }
// turn a ray into a panel's own frame: panel centred at c, turned by a around Y, then tipped by b around X
void toPanel(inout vec3 ro, inout vec3 rd, vec3 c, float a, float b){
  ro-=c; float ca=cos(-a),sa=sin(-a),cb=cos(-b),sb=sin(-b);
  ro=vec3(ro.x*ca+ro.z*sa,ro.y,-ro.x*sa+ro.z*ca); rd=vec3(rd.x*ca+rd.z*sa,rd.y,-rd.x*sa+rd.z*ca);
  ro=vec3(ro.x,ro.y*cb-ro.z*sb,ro.y*sb+ro.z*cb); rd=vec3(rd.x,rd.y*cb-rd.z*sb,rd.y*sb+rd.z*cb); }
`;
// brightness to depth, shared by Depth ghost 3D and Squares in 3D so the squares leave from the ghost's surface
const depthOf = (l, depth) => (l - 0.35) * depth;

// ------------------------------------------------------------------ depth ghost 3D
add({
  type: 'ghost3d',
  label: 'Depth ghost 3D',
  cat: 'd3',
  inputs: 1,
  desc: 'Rebuilds the picture as a see-through ghost with real depth: it is sliced by brightness into stacked layers, the brightest parts standing furthest forward, and the stack turns in 3D so you see between the layers.',
  params: [
    G('Ghost'),
    R('slices', 'Layers', 3, 24, 12, 1),
    R('depth', 'Depth', 0, 2.5, 0.9),
    R('thr', 'Drop dark parts', 0, 0.8, 0.06),
    S('look', 'Look', ['Ghostly (see-through)', 'Solid'], 0),
    R('opacity', 'Opacity', 0.1, 1.5, 0.75),
    R('fog', 'Darken far layers', 0, 1, 0.45),
    R('fit', 'Size in frame', 0.3, 1.5, 1),
    R('behind', 'Flat picture behind', 0, 1, 0),
    ...VIEW_PARAMS(),
  ],
  frag: `${VIEW_GLSL}
void main(){
  vec3 ro,rd; viewRay(ro,rd);
  int N=int(p_slices); float fN=max(float(N-1),1.);
  vec3 acc=T0(vUv)*p_behind*.35;
  for(int j=0;j<24;j++){ if(j>=N) break;
    float f=float(j)/fN;                       // 0 = back layer, 1 = front layer
    float z=(mix(p_thr,.95,f)-.35)*p_depth;    // the same brightness-to-depth rule as Squares in 3D
    if(abs(rd.z)<1e-4) continue;
    float t=(z-ro.z)/rd.z; if(t<0.) continue;
    vec3 h=ro+rd*t; vec2 uv=vec2(h.x/(uAspect*p_fit),h.y/p_fit)*.5+.5;
    if(uv.x<0.||uv.x>1.||uv.y<0.||uv.y>1.) continue;
    vec3 c=T0(uv); float l=luma(c);
    float th=mix(p_thr,.9,f);
    float m=smoothstep(th,th+.07,l);
    float shade=1.-p_fog*(1.-f);
    if(p_look<.5) acc+=c*m*shade*p_opacity*3./float(N);
    else acc=mix(acc,c*shade,clamp(m*p_opacity,0.,1.));
  }
  fragColor=vec4(acc,1.); }`,
});

// ------------------------------------------------------------------ turning bands
add({
  type: 'bands3d',
  label: 'Turning bands',
  cat: 'd3',
  inputs: 1,
  desc: 'Cuts the picture into horizontal bands that stand as panels in 3D and each turn on their own axis, out of step with each other, trailing faint ghost copies of themselves behind.',
  params: [
    G('Bands'),
    R('bands', 'Bands', 1, 8, 3, 1),
    R('swivel', 'Turn', 0, 90, 32, 1, '°'),
    R('tip', 'Tip forward', 0, 45, 8, 1, '°'),
    R('speed', 'Turn speed', 0, 2, 0.35),
    R('gap', 'Gap between bands', 0, 0.15, 0.02),
    R('echoes', 'Ghost copies', 0, 5, 2, 1),
    R('echod', 'Ghost spacing', 0.02, 0.8, 0.22),
    R('echoa', 'Ghost strength', 0, 1, 0.45),
    S('look', 'Look', ['Solid', 'Ghostly (see-through)'], 0),
    R('edge', 'Panel outline', 0, 1, 0.35),
    ...VIEW_PARAMS(),
  ],
  frag: `${VIEW_GLSL}
void main(){
  vec3 RO,RD; viewRay(RO,RD);
  int B=int(p_bands), E=int(p_echoes);
  vec3 front=vec3(0.), glow=vec3(0.); float best=1e9;
  for(int i=0;i<8;i++){ if(i>=B) break;
    float fi=float(i), y0=-1.+2.*fi/float(B), y1=-1.+2.*(fi+1.)/float(B), yc=(y0+y1)*.5, hh=(y1-y0)*.5-p_gap;
    float sgn=mod(fi,2.)<.5?1.:-1.;
    float a=radians(p_swivel)*sin(uTime*p_speed*(1.+.31*fi)+fi*2.1)*sgn;
    float b=radians(p_tip)*sin(uTime*p_speed*.7+fi*1.3);
    vec3 ro=RO, rd=RD; toPanel(ro,rd,vec3(0.,yc,0.),a,b);
    if(abs(rd.z)<1e-4) continue;
    for(int k=0;k<6;k++){ if(k>E) break;
      float z=-float(k)*p_echod;
      float t=(z-ro.z)/rd.z; if(t<0.) continue;
      vec3 h=ro+rd*t;
      if(abs(h.y)>hh||abs(h.x)>uAspect) continue;
      vec2 uv=vec2(h.x/uAspect*.5+.5,(h.y+yc)*.5+.5);
      vec3 c=T0(uv);
      if(k==0){
        vec2 ed=vec2(uAspect-abs(h.x),hh-abs(h.y));
        c+=vec3(p_edge)*smoothstep(.008,.0,min(ed.x,ed.y));
        if(p_look<.5){ if(t<best){ best=t; front=c; } } else glow+=c*.6;
      } else glow+=c*p_echoa*pow(.62,float(k-1))*.5;
    }
  }
  fragColor=vec4(front+glow,1.); }`,
});

// ---- the shared measuring frame -------------------------------------------------------------------------------
// Wire lattice 3D and 3D axes measure the picture the same way, each from its own input: they find the subject in
// horizontal parts, box each part, and snap the boxes to eighths of the frame (so corners land on 0.25, 0.375, 0.5 ...).
// With the same Subject settings, the axes start exactly at the lattice's main corner and their ticks fall on its lines.
const eighth = h => Math.round(h * 8) / 8;
const fracLabel = v => v.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
const MEASURE_PARAMS = () => [
  G('Subject (keep these the same on Wire lattice 3D and 3D axes)'),
  R('parts', 'Parts to box', 1, 12, 2, 1),
  R('thr', 'What counts as the subject', 0, 1, 0.22),
  R('depth', 'Depth (match Depth ghost 3D)', 0, 2.5, 0.9),
];
// boxes in picture fractions (x across, y down from the top) and depth, biggest first
function measure(g, P) {
  const { L, gw, gh } = g;
  let r0 = gh,
    r1 = -1;
  for (let y = 0; y < gh; y++)
    for (let x = 0; x < gw; x++)
      if (L[y * gw + x] > P.thr) {
        r0 = Math.min(r0, y);
        r1 = Math.max(r1, y);
        break;
      }
  if (r1 < 0) return [];
  const parts = P.parts | 0,
    out = [];
  for (let k = 0; k < parts; k++) {
    const a = Math.floor(r0 + ((r1 + 1 - r0) * k) / parts),
      b = Math.floor(r0 + ((r1 + 1 - r0) * (k + 1)) / parts);
    let x0 = gw,
      x1 = -1,
      y0 = gh,
      y1 = -1,
      lo = 1,
      hi = 0,
      n = 0;
    for (let y = a; y < b; y++)
      for (let x = 0; x < gw; x++) {
        const l = L[y * gw + x];
        if (l <= P.thr) continue;
        n++;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
        lo = Math.min(lo, l);
        hi = Math.max(hi, l);
      }
    if (n < 3) continue;
    const bx0 = Math.floor((x0 / gw) * 8) / 8,
      bx1 = Math.max(bx0 + 0.125, Math.ceil(((x1 + 1) / gw) * 8) / 8),
      by0 = Math.floor((y0 / gh) * 8) / 8,
      by1 = Math.max(by0 + 0.125, Math.ceil(((y1 + 1) / gh) * 8) / 8);
    let z0 = depthOf(lo, P.depth),
      z1 = depthOf(hi, P.depth);
    if (z1 - z0 < 0.1) z1 = z0 + 0.1;
    out.push({ x0: bx0, x1: Math.min(1, bx1), y0: by0, y1: Math.min(1, by1), z0, z1 });
  }
  return out.sort((p, q) => (q.x1 - q.x0) * (q.y1 - q.y0) - (p.x1 - p.x0) * (p.y1 - p.y0));
}
// boxes glide to their new place instead of jumping
function settle(s, target) {
  if (!s.boxes || s.boxes.length !== target.length) return (s.boxes = target.map(b => ({ ...b })));
  s.boxes.forEach((b, i) => {
    for (const k in b) b[k] += (target[i][k] - b[k]) * 0.25;
  });
  return s.boxes;
}
function measured(c, P, gw) {
  const s = c.state;
  if (due(c, 8)) {
    // measure the flat picture in the second port when there is one (a 3D render in the first one would be
    // measured from an angle); otherwise the picture underneath
    const g = grid(c, gw, c.ins[1] ? 1 : 0);
    if (g) {
      s.g = g;
      settle(s, measure(g, P));
    }
  }
  return s.boxes || [];
}
const toWorld = (A, u, v, z) => [(u * 2 - 1) * A, 1 - v * 2, z];
function line3(ctx, a, b, V, cam) {
  const p = proj(a, V),
    q = proj(b, V);
  if (p[3] > cam * 0.9 || q[3] > cam * 0.9) return;
  ctx.moveTo(p[0], p[1]);
  ctx.lineTo(q[0], q[1]);
}
function dot3(ctx, p3, V, cam, r) {
  const p = proj(p3, V);
  if (p[3] > cam * 0.9) return null;
  ctx.moveTo(p[0] + r * p[2], p[1]);
  ctx.arc(p[0], p[1], r * p[2], 0, 7);
  return p;
}
function pictureColor(s, x, y, W, H, a, k) {
  if (!s.g) return `rgba(255,255,255,${a})`;
  const gx = Math.max(0, Math.min(s.g.gw - 1, ((x / W) * s.g.gw) | 0)),
    gy = Math.max(0, Math.min(s.g.gh - 1, ((y / H) * s.g.gh) | 0));
  return s.g.col(gy * s.g.gw + gx, a, k);
}
// the grid cell under a screen point: its colour, lifted and a little desaturated so a line reads as light
// sitting in the picture rather than as a smear of it, and its brightness (which the measuring turns into depth)
function pixAt(s, x, y, W, H) {
  if (!s.g) return { rgb: [230, 236, 248], l: 0.5 };
  const g = s.g,
    gx = Math.max(0, Math.min(g.gw - 1, ((x / W) * g.gw) | 0)),
    gy = Math.max(0, Math.min(g.gh - 1, ((y / H) * g.gh) | 0)),
    o = gy * g.gw + gx;
  let r = g.RGB[o * 3],
    b2 = g.RGB[o * 3 + 1],
    b3 = g.RGB[o * 3 + 2];
  // lift only as far as it takes to keep a line visible over a dark cell, and keep the hue: a line that has
  // the colour of the picture under it sits in the image, where a washed-out grey one sits on top of it
  const mx = Math.max(r, b2, b3) || 1,
    k = Math.max(1, 96 / mx);
  return { rgb: [Math.min(255, r * k) | 0, Math.min(255, b2 * k) | 0, Math.min(255, b3 * k) | 0], l: g.L[o] };
}

// ---- depth-graded lines ---------------------------------------------------------------------
// A lattice only reads as real space when distance shows in it: edges at the back faint and hair-thin, edges
// at the front crisp, and the subject standing among them instead of underneath them. So lines are collected
// first and drawn afterwards, sorted into depth bands. Each band is stroked once, at its own opacity and
// width, from the back forwards — which grades the depth and is also far quicker than stroking every edge
// on its own.
const Z_BANDS = 7;
const WHITE = [255, 255, 255];
// A lattice whose every line is a different colour reads as confetti. Blending each sampled colour part of
// the way towards one warm off-white keeps the hint of the picture in it — pink over petals, green over
// leaves — while letting the whole web read as a single material.
const UNITONE = [206, 166, 164];
function tone(rgb, P) {
  const u = P.unify === undefined ? 0 : P.unify;
  if (u <= 0.001) return rgb;
  return [(rgb[0] + (UNITONE[0] - rgb[0]) * u) | 0, (rgb[1] + (UNITONE[1] - rgb[1]) * u) | 0, (rgb[2] + (UNITONE[2] - rgb[2]) * u) | 0];
}
const newBag = () => ({ s: [], d: [] });
// Two layers: what passes in front of the subject and what runs behind it. Keeping them apart lets the
// composite hide the ones behind, so the boxes wrap the subject instead of being painted over it.
const newLayers = () => ({ front: newBag(), back: newBag(), lo: Infinity, hi: -Infinity });
function note(L, z) {
  if (z < L.lo) L.lo = z;
  if (z > L.hi) L.hi = z;
}
const behindTest = (s, p3, V, P) => depthOf(pixAt(s, p3[0], p3[1], V.W, V.H).l, P.depth);
function addEdge(L, a, b, V, P, s, wmul = 1, fixed = null) {
  const p = proj(a, V),
    q = proj(b, V);
  if (p[3] > P.cam * 0.9 || q[3] > P.cam * 0.9) return;
  const mid = [(p[0] + q[0]) * 0.5, (p[1] + q[1]) * 0.5],
    px = pixAt(s, mid[0], mid[1], V.W, V.H),
    z = (p[3] + q[3]) * 0.5,
    B = (a[2] + b[2]) * 0.5 >= depthOf(px.l, P.depth) - 0.02 ? L.front : L.back;
  B.s.push([p[0], p[1], q[0], q[1], z, fixed || tone(px.rgb, P), wmul]);
  note(L, z);
}
function addDot(L, p3, V, P, s, r, fixed = null) {
  const p = proj(p3, V);
  if (p[3] > P.cam * 0.9) return null;
  const px = pixAt(s, p[0], p[1], V.W, V.H),
    B = p3[2] >= depthOf(px.l, P.depth) - 0.02 ? L.front : L.back;
  B.d.push([p[0], p[1], r * p[2], p[3], fixed || tone(px.rgb, P)]);
  note(L, p[3]);
  return p;
}
// o: { alpha, lw, far (how much is left of the opacity at the very back), thin (same for the width) }
// Both layers are graded over one shared depth range, so the fade carries on smoothly across the subject.
function flushBag(B, ctx, o, L) {
  if (!B.s.length && !B.d.length) return;
  const span = Math.max(1e-4, L.hi - L.lo),
    groups = new Map();
  for (const g of B.s) {
    const band = Math.min(Z_BANDS - 1, (((g[4] - L.lo) / span) * Z_BANDS) | 0),
      c = g[5],
      wk = Math.round(g[6] * 4);
    // one stroke per depth band, colour and width, so a few dozen strokes cover thousands of edges
    const key = ((band * 9 + wk) << 9) | ((c[0] >> 5) << 6) | ((c[1] >> 5) << 3) | (c[2] >> 5);
    let a = groups.get(key);
    if (!a) groups.set(key, (a = { band, c, w: g[6], segs: [] }));
    a.segs.push(g);
  }
  for (const grp of [...groups.values()].sort((x, y) => x.band - y.band)) {
    const f = (grp.band + 0.5) / Z_BANDS, // 0 at the very back, 1 at the front
      haze = o.far + (1 - o.far) * f * f; // quadratic, so the back of the lattice really does recede
    ctx.strokeStyle = `rgba(${grp.c[0]},${grp.c[1]},${grp.c[2]},${(o.alpha * haze).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.35, o.lw * grp.w * (o.thin + (1 - o.thin) * f));
    ctx.beginPath();
    for (const g of grp.segs) {
      ctx.moveTo(g[0], g[1]);
      ctx.lineTo(g[2], g[3]);
    }
    ctx.stroke();
  }
  for (const d of B.d) {
    const f = (d[3] - L.lo) / span,
      haze = o.far + (1 - o.far) * f * f;
    ctx.fillStyle = `rgba(${d[4][0]},${d[4][1]},${d[4][2]},${(o.alpha * haze).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(d[0], d[1], Math.max(0.5, d[2] * (0.6 + 0.4 * f)), 0, 7);
    ctx.fill();
  }
}
// Puts the two layers back together around the subject: the lines behind it are swallowed where it is
// bright and show through where it is dark, the subject sits in the middle, the lines in front go over
// everything. A tight bloom on the front layer only; a wide haze over the whole frame is what makes this
// kind of effect look cheap.
const OV2 = `uniform sampler2D uOvB, uOvF;
vec3 bloom(sampler2D t, vec2 uv){ vec3 s=vec3(0.); for(int i=0;i<10;i++){ float a=float(i)*.6283+.3;
  for(int r=1;r<=2;r++){ vec2 o=vec2(cos(a),sin(a))*float(r*r)*.0016*vec2(1./uAspect,1.); vec4 q=texture(t,uv+o); s+=q.rgb*q.a/float(r); } } return s/11.; }
void main(){
  vec3 pic=T0(vUv); vec3 c=pic*p_dim;
  vec4 ob=texture(uOvB,vUv), of=texture(uOvF,vUv);
  float occ=smoothstep(.015,.30,dot(pic,vec3(.299,.587,.114)))*p_occ;
  c+=ob.rgb*p_gain*(1.-occ);
  c=c*(1.-of.a*.30)+of.rgb*p_gain;
  // the bloom is twenty taps a pixel: skip it outright when it is turned off rather than multiply by zero
  if(p_glow>.002) c+=bloom(uOvF,vUv)*p_gain*p_glow;
  fragColor=vec4(c,1.);
}`;

// ------------------------------------------------------------------ wire lattice 3D
add({
  type: 'wirelattice',
  label: 'Wire lattice 3D',
  cat: 'd3',
  costly: true,
  inputs: 2,
  optionalInput: true,
  inputNames: ['picture', 'measure (optional)'],
  desc: 'Measures your subject in 3D: each part of it gets a wire box snapped to eighths of the frame, its depth taken from the picture. The core of the main boxes gets a bright frame ruled at eighths and labelled 0.375 / 0.5 / 0.625; the thin lattice is that frame echoed back in depth. Pair it with 3D axes using the same Subject settings. Over a 3D render, plug the flat picture into the second port so the measuring is done on it.',
  frags: { main: OV2 },
  params: [
    G('Frames'),
    R('bright', 'Bright frames', 0, 5, 1, 1),
    B('rules', 'Middle rule', true),
    B('labels', 'Number labels', true),
    R('lead', 'Leader lines', 0, 0.6, 0.16),
    R('echo', 'Echoes behind', 0, 12, 3, 1),
    R('echod', 'Echo spacing', 0.02, 0.5, 0.14),
    R('taper', 'Echoes shrink as they go back', 0, 0.3, 0.06),
    G('Lattice'),
    R('field', 'Lattice boxes', 0, 260, 170, 5),
    R('spread', 'How far it reaches past the subject', 0, 0.6, 0.16),
    R('deep', 'How deep it goes', 0.1, 2, 0.7),
    R('slab', 'Box thickness', 0.03, 0.6, 0.12),
    S('cmode', 'Thin line color', ['From picture', 'White'], 0),
    R('unify', 'Blend lines to one color', 0, 1, 0.6),
    G('Depth'),
    R('alpha', 'Thin line opacity', 0.05, 1, 0.12),
    R('fog', 'Fade with distance', 0, 1, 0.92),
    R('occ', 'Subject hides what is behind it', 0, 1, 0.85),
    R('lw', 'Line width', 0.4, 3, 0.55, 0.1),
    R('dot', 'Corner dots', 0, 6, 1.5, 0.5),
    G('Picture'),
    R('dim', 'Picture brightness', 0, 1.2, 1),
    R('gain', 'Brightness', 0.3, 3, 1),
    R('glow', 'Bloom on the bright frame', 0, 3, 0.5),
    ...MEASURE_PARAMS(),
    ...VIEW_PARAMS({ rx: 0, ry: 0, turn: 0, spin: 10, swing: 20, zoom: 0.8 }),
  ],
  render(c) {
    const s = c.state,
      P = c.P,
      W = c.out.w,
      H = c.out.h,
      // the overlay is capped: hairlines gain nothing above this and the upload is the expensive part
      sc = Math.min(1, 1280 / Math.max(W, 1)),
      bctx = canvasFor(c, 'cvB', sc),
      fctx = canvasFor(c, 'cvF', sc),
      CW = bctx.canvas.width,
      CH = bctx.canvas.height,
      V = { ...viewOf(c, P), W: CW, H: CH },
      A = c.aspect,
      boxes = measured(c, P, 56),
      lw = (P.lw * CH) / 900,
      L = newLayers(),
      white = P.cmode > 0.5 ? WHITE : null;
    bctx.clearRect(0, 0, CW, CH);
    fctx.clearRect(0, 0, CW, CH);
    const w = (u, v, z) => toWorld(A, u, v, z),
      edge = (a, b, wm = 1) => addEdge(L, a, b, V, P, s, wm, white);
    // the whole subject, as one box: the bright frame measures all of it, and the lattice gathers on it
    let U = null;
    for (const b of boxes)
      U = U
        ? {
            x0: Math.min(U.x0, b.x0),
            x1: Math.max(U.x1, b.x1),
            y0: Math.min(U.y0, b.y0),
            y1: Math.max(U.y1, b.y1),
            z0: Math.min(U.z0, b.z0),
            z1: Math.max(U.z1, b.z1),
          }
        : { ...b };
    // --- the quiet lattice: every box, echoed back in depth, plus smaller measured pieces inside it
    boxes.forEach(b => {
      const v = [
        w(b.x0, b.y0, b.z0),
        w(b.x1, b.y0, b.z0),
        w(b.x1, b.y1, b.z0),
        w(b.x0, b.y1, b.z0),
        w(b.x0, b.y0, b.z1),
        w(b.x1, b.y0, b.z1),
        w(b.x1, b.y1, b.z1),
        w(b.x0, b.y1, b.z1),
      ];
      for (const [p, q] of CUBE_E) edge(v[p], v[q]);
      // echoes: the front frame repeated backwards, each one joined to the last so the depth is readable
      const mx = (b.x0 + b.x1) / 2,
        my = (b.y0 + b.y1) / 2;
      let prev = null;
      for (let e = 1; e <= (P.echo | 0); e++) {
        // each echo is drawn a little smaller as well as further back, so they nest visibly instead of
        // stacking into a picket fence of near-identical edges
        const z = b.z0 - e * P.echod,
          t = 1 - e * P.taper,
          lx = mx + (b.x0 - mx) * t,
          rx2 = mx + (b.x1 - mx) * t,
          by = my + (b.y0 - my) * t,
          ty = my + (b.y1 - my) * t,
          r = [w(lx, by, z), w(rx2, by, z), w(rx2, ty, z), w(lx, ty, z)];
        for (let k = 0; k < 4; k++) edge(r[k], r[(k + 1) % 4], 0.8);
        if (prev) for (let k = 0; k < 4; k++) edge(prev[k], r[k], 0.5);
        prev = r;
      }
      if (P.dot > 0) for (const p3 of v.slice(0, 4)) addDot(L, p3, V, P, s, (P.dot * CH) / 1300, white);
    });
    // --- the field: one web of many quiet boxes around the measured parts rather than a tight cage on each
    // of them. Depth here comes from quantity and from haze, not from a handful of loud shapes, and every
    // box is shallow so its perspective edges stay short and the whole thing reads square-on.
    if (U && P.field > 0) {
      const e8 = P.spread,
        fx0 = Math.max(-0.1, U.x0 - e8),
        fx1 = Math.min(1.1, U.x1 + e8),
        fy0 = Math.max(-0.1, U.y0 - e8),
        fy1 = Math.min(1.1, U.y1 + e8),
        zc = (U.z0 + U.z1) / 2,
        snap8 = u => Math.round(u * 8) / 8,
        grip = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
      for (let i = 0; i < (P.field | 0); i++) {
        const r = j => hash(i * 13.37 + j * 2.713 + 0.11);
        // sizes skewed small, on eighths, so a few wide frames sit among many little ones
        // wider than tall: on a portrait frame equal fractions give very long vertical edges, and a
        // picket of them is the first thing that stops reading as space
        const bw = 0.125 * (1 + Math.floor(r(1) * r(1) * 5)),
          bh = 0.125 * (1 + Math.floor(r(2) * r(2) * 3)),
          // placed towards the middle of the subject, so the web gathers on it and thins out at the edges
          cx = (fx0 + fx1) / 2 + ((r(5) + r(6)) / 2 - 0.5) * (fx1 - fx0) * 0.85,
          cy = (fy0 + fy1) / 2 + ((r(7) + r(8)) / 2 - 0.5) * (fy1 - fy0) * 0.85,
          ax = grip(snap8(cx - bw / 2), fx0, fx1 - bw),
          ay = grip(snap8(cy - bh / 2), fy0, fy1 - bh),
          // mostly behind the subject, a little in front of it: that is what lets the subject sit inside
          // the web instead of being caged by it
          q0 = zc + (r(9) * 1.12 - 1) * P.deep,
          q1 = q0 + P.slab * (0.4 + r(10));
        const u = [
          w(ax, ay, q0),
          w(ax + bw, ay, q0),
          w(ax + bw, ay + bh, q0),
          w(ax, ay + bh, q0),
          w(ax, ay, q1),
          w(ax + bw, ay, q1),
          w(ax + bw, ay + bh, q1),
          w(ax, ay + bh, q1),
        ];
        for (const [p, q] of CUBE_E) edge(u[p], u[q], 0.55);
        // a rule across the front face of about half of them: that is what turns a pile of outlines into
        // the fine mesh the reference has, for one extra line instead of a whole extra box
        if (r(11) < 0.3 && bw > 0.13) {
          const ux = ax + 0.125 * (1 + Math.floor(r(12) * (bw / 0.125 - 1)));
          edge(w(ux, ay, q0), w(ux, ay + bh, q0), 0.45);
        }
        if (r(13) < 0.55 && bh > 0.13) {
          const uy = ay + 0.125 * (1 + Math.floor(r(14) * (bh / 0.125 - 1)));
          edge(w(ax, uy, q0), w(ax + bw, uy, q0), 0.45);
        }
      }
    }
    const far = 1 - P.fog * 0.92;
    flushBag(L.back, bctx, { alpha: P.alpha, lw, far, thin: 0.4 }, L);
    flushBag(L.front, fctx, { alpha: P.alpha, lw, far, thin: 0.4 }, L);
    // --- the one bright frame, drawn last and on top: the only white, the only labels
    fctx.font = `${Math.max(9, Math.round(CH / 58))}px ui-monospace,Menlo,monospace`;
    fctx.lineWidth = Math.max(1, lw * 1.6);
    fctx.strokeStyle = 'rgba(255,255,255,.95)';
    fctx.fillStyle = 'rgba(255,255,255,.96)';
    const half = fctx.lineWidth % 2 > 0.5 ? 0.5 : 0, // land on whole pixels so the hero frame stays sharp
      snap = p => [Math.round(p[0]) + half, Math.round(p[1]) + half];
    // the frame measures the whole subject first, then its separate parts, so the brightest thing on
    // screen is the one that says the most
    [U, ...boxes].slice(0, P.bright | 0).forEach(b => {
      if (!b) return;
      const cu = eighth((b.x0 + b.x1) / 2),
        f0 = Math.max(b.x0, cu - 0.125),
        f1 = Math.min(b.x1, f0 + 0.25),
        cols = [];
      for (let u = f0; u <= f1 + 1e-6; u += 0.125) cols.push(eighth(u));
      // three ruled rows down the frame, as in the reference: top, middle and bottom
      const rows = [b.y0, eighth((b.y0 + b.y1) / 2), b.y1].filter((y, i, a) => a.indexOf(y) === i);
      const seg = (a, bb) => {
        const p = proj(a, V),
          q = proj(bb, V);
        if (p[3] > P.cam * 0.9 || q[3] > P.cam * 0.9) return;
        const sp = snap(p),
          sq = snap(q);
        fctx.moveTo(sp[0], sp[1]);
        fctx.lineTo(sq[0], sq[1]);
      };
      fctx.beginPath();
      for (const y of rows) seg(w(f0, y, b.z1), w(f1, y, b.z1));
      for (const u of P.rules ? cols : [f0, f1]) seg(w(u, b.y0, b.z1), w(u, b.y1, b.z1));
      fctx.stroke();
      const labels = [],
        marks = P.rules ? cols : [f0, f1];
      fctx.beginPath();
      rows.forEach((y, ri) => {
        // the rows carry one mark, then two, then all of them, the way a drawing is dimensioned: it reads
        // as a measurement being taken rather than as a grid stamped over the picture
        for (const u of marks.slice(0, ri === rows.length - 1 ? marks.length : ri + 1)) {
          const p = proj(w(u, y, b.z1), V);
          if (p[3] > P.cam * 0.9) continue;
          const r = (Math.max(1, P.dot) * CH) / 800;
          fctx.moveTo(p[0] + r, p[1]);
          fctx.arc(p[0], p[1], r, 0, 7);
          labels.push([u, p]);
        }
      });
      fctx.fill();
      // leader lines: two long thin diagonals struck out from opposite corners, the one thing in the
      // frame that is allowed to be diagonal, and what makes it read as a measurement and not a border
      if (P.lead > 0) {
        fctx.save();
        fctx.lineWidth = Math.max(0.6, lw);
        fctx.strokeStyle = 'rgba(255,255,255,.55)';
        fctx.beginPath();
        seg(w(f0, b.y0, b.z1), w(f1 + P.lead, b.y0 + P.lead * 1.6, b.z1));
        seg(w(f1, b.y1, b.z1), w(f1 + P.lead * 0.7, b.y1 + P.lead * 1.3, b.z1));
        fctx.stroke();
        fctx.restore();
      }
      if (P.labels) for (const [u, p] of labels) fctx.fillText(fracLabel(u), p[0] + 5, p[1] - 5);
    });
    s.texB = c.eng.upload(s.texB, bctx.canvas);
    s.texF = c.eng.upload(s.texF, fctx.canvas);
    c.run('main', c.out, {}, { uOvB: s.texB, uOvF: s.texF });
  },
});

// ------------------------------------------------------------------ 3D axes
add({
  type: 'axes3d',
  label: '3D axes',
  cat: 'd3',
  costly: true,
  inputs: 2,
  optionalInput: true,
  inputNames: ['picture', 'measure (optional)'],
  desc: 'X, Y and Z axis lines with a tick at every eighth of the frame and the numbers beside them. They start at the corner of the main box that Wire lattice 3D measures (same Subject settings), so the ticks fall on the lattice’s lines and everything turns together. The parts that run behind your subject are hidden by it, so the axes sit in the scene rather than on top of it.',
  frags: { main: OV2 },
  params: [
    G('Axes'),
    B('ax', 'X axis', true),
    B('ay', 'Y axis', true),
    B('az', 'Z axis', true),
    S('anchor', 'Axes start at', ['Main box corner', 'Main box centre', 'Picture centre'], 0),
    B('labels', 'Number labels', true),
    R('zlen', 'Z axis length', 0.2, 3, 1),
    R('own', 'Turn on their own', -90, 90, 0, 1, '°/s'),
    C('color', 'Color', '#ffffff'),
    G('Depth'),
    R('alpha', 'Opacity', 0.1, 1, 0.4),
    R('fog', 'Fade with distance', 0, 1, 0.7),
    R('occ', 'Subject hides what is behind it', 0, 1, 0.85),
    R('lw', 'Line width', 0.4, 3, 0.8, 0.1),
    G('Picture'),
    R('dim', 'Picture brightness', 0, 1.2, 1),
    R('gain', 'Brightness', 0.3, 3, 1),
    R('glow', 'Bloom on the axes', 0, 3, 0.3),
    ...MEASURE_PARAMS(),
    ...VIEW_PARAMS({ rx: 0, ry: 0, turn: 0, spin: 10, swing: 20, zoom: 0.8 }),
  ],
  render(c) {
    const s = c.state,
      P = c.P,
      W = c.out.w,
      H = c.out.h,
      sc = Math.min(1, 1280 / Math.max(W, 1)),
      bctx = canvasFor(c, 'cvB', sc),
      fctx = canvasFor(c, 'cvF', sc),
      CW = bctx.canvas.width,
      CH = bctx.canvas.height,
      V = { ...viewOf(c, P), W: CW, H: CH },
      A = c.aspect,
      boxes = measured(c, P, 56),
      b = boxes[0];
    // origin in picture fractions and depth
    let ou = 0.5,
      ov = 0.5,
      oz = 0;
    if (b && P.anchor < 1.5) {
      ou = P.anchor < 0.5 ? b.x0 : (b.x0 + b.x1) / 2;
      ov = P.anchor < 0.5 ? b.y1 : (b.y0 + b.y1) / 2;
      oz = P.anchor < 0.5 ? b.z1 : (b.z0 + b.z1) / 2;
    }
    const O = toWorld(A, ou, ov, oz),
      a = (P.own * c.t * Math.PI) / 180,
      ca = Math.cos(a),
      sa = Math.sin(a),
      L = newLayers(),
      col = hex(P.color).map(v => Math.round(v * 255));
    // the axes' own turn is around their own origin (the box corner), around Y
    const W3 = (u, v, z) => {
      const p = toWorld(A, u, v, z),
        x = p[0] - O[0],
        zz = p[2] - O[2];
      return [O[0] + x * ca + zz * sa, p[1], O[2] - x * sa + zz * ca];
    };
    const edge = (p, q, wm = 1) => addEdge(L, p, q, V, P, s, wm, col);
    bctx.clearRect(0, 0, CW, CH);
    fctx.clearRect(0, 0, CW, CH);
    const tk = 0.012,
      labels = [];
    if (P.ax) {
      edge(W3(0, ov, oz), W3(1, ov, oz));
      for (let i = 0; i <= 8; i++) {
        edge(W3(i / 8, ov - tk, oz), W3(i / 8, ov + tk, oz), 0.8);
        if (i % 4 === 0) labels.push([fracLabel(i / 8), W3(i / 8, ov + tk * 2.5, oz)]);
      }
    }
    if (P.ay) {
      edge(W3(ou, 0, oz), W3(ou, 1, oz));
      for (let i = 0; i <= 8; i++) {
        edge(W3(ou - tk, i / 8, oz), W3(ou + tk, i / 8, oz), 0.8);
        if (i % 4 === 0) labels.push([fracLabel(1 - i / 8), W3(ou + tk * 2, i / 8, oz)]);
      }
    }
    if (P.az) {
      edge(W3(ou, ov, oz - P.zlen), W3(ou, ov, oz + P.zlen * 0.4));
      for (let i = -4; i <= 1; i++) {
        const z = oz + (i / 4) * P.zlen * (i < 0 ? 1 : 0.4);
        edge(W3(ou - tk, ov, z), W3(ou + tk, ov, z), 0.8);
      }
    }
    addDot(L, O, V, P, s, (2.6 * CH) / 800, col);
    const far = 1 - P.fog * 0.92,
      opt = { alpha: P.alpha, lw: (P.lw * CH) / 900, far, thin: 0.5 };
    flushBag(L.back, bctx, opt, L);
    flushBag(L.front, fctx, opt, L);
    if (P.labels) {
      fctx.font = `${Math.max(9, Math.round(CH / 70))}px ui-monospace,Menlo,monospace`;
      fctx.fillStyle = rgba(P.color, Math.min(1, P.alpha + 0.25));
      for (const [t, p3] of labels) {
        const p = proj(p3, V);
        if (p[3] < P.cam * 0.9) fctx.fillText(t, p[0] + 3, p[1] - 3);
      }
    }
    s.texB = c.eng.upload(s.texB, bctx.canvas);
    s.texF = c.eng.upload(s.texF, fctx.canvas);
    c.run('main', c.out, {}, { uOvB: s.texB, uOvF: s.texF });
  },
});

// ------------------------------------------------------------------ squares in 3D
// The picture is rebuilt on the GPU as a wall of small cubes, one per cell, each in that spot's own color and
// standing out by brightness (the Depth ghost rule). Some come loose, tumble away and shrink, then build back.
const CUBES_VERT =
  XFORM +
  `
uniform sampler2D uH; uniform vec2 uGrid; uniform float uDepth; uniform float uThr; uniform float uFit; uniform float uFill;
uniform float uLoose; uniform float uLife; uniform float uSpread; uniform float uDir; uniform float uOutline; uniform float uTime;
uniform float uBoost; uniform float uKeep; uniform float uTumble;
out vec3 vCol; out vec2 vF; out float vShade; flat out float vLine;
vec3 turnA(vec3 p, vec2 a){ float c=cos(a.x),s=sin(a.x); p.xz=mat2(c,-s,s,c)*p.xz; c=cos(a.y); s=sin(a.y); p.yz=mat2(c,-s,s,c)*p.yz; return p; }
void main(){
  int id=gl_VertexID, cube=id/36, k=id-cube*36, face=k/6, v=k-face*6;
  vec2 q=v==0?vec2(0.,0.):v==1?vec2(1.,0.):v==2?vec2(1.,1.):v==3?vec2(0.,0.):v==4?vec2(1.,1.):vec2(0.,1.);
  vF=q; vLine=0.; gl_PointSize=1.;
  vec3 n=face==0?vec3(0.,0.,1.):face==1?vec3(0.,0.,-1.):face==2?vec3(1.,0.,0.):face==3?vec3(-1.,0.,0.):face==4?vec3(0.,1.,0.):vec3(0.,-1.,0.);
  vec3 t1=abs(n.y)>.5?vec3(1.,0.,0.):vec3(-n.z,0.,n.x), t2=cross(n,t1);
  vec3 corner=n*.5+t1*(q.x-.5)+t2*(q.y-.5);
  int nx=int(uGrid.x); vec2 ij=vec2(float(cube%nx),float(cube/nx)); vec2 uv=(ij+.5)/uGrid;
  vec3 c=texture(uH,uv).rgb; float l=dot(c,vec3(.299,.587,.114));
  float h=hash21(ij), h2=hash21(ij+3.7);
  bool loose=h2<uLoose;
  if(l<uThr||(!loose&&uKeep<.5)){ gl_Position=vec4(2.,2.,2.,1.); vCol=vec3(0.); vShade=0.; return; }
  float cell=2.*uFit/uGrid.y;
  vec3 p=vec3((uv.x-.5)*2.*uAspect*uFit,(uv.y-.5)*2.*uFit,(l-.35)*uDepth);
  float sz=uFill;
  if(loose){
    float ph=uTime/uLife+h*7.31, cyc=floor(ph), age=ph-cyc;
    vec3 r=vec3(hash21(ij+cyc*1.3),hash21(ij+cyc*2.9+5.),hash21(ij+cyc*4.1+11.))-.5;
    vec3 d=uDir<.5?vec3(p.xy*.7,.35)+r:(uDir<1.5?vec3(0.,-1.,0.)+r*.6:(uDir<2.5?vec3(0.,1.,0.)+r*.6:vec3(0.,0.,1.2)+r*.6));
    float go=pow(age,1.6)*uSpread*1.4;
    p+=d*go;
    sz*=smoothstep(0.,.1,age)*(1.-.8*age);
    vec2 a=(vec2(hash21(ij+cyc*5.3),hash21(ij+cyc*6.7))-.5)*12.*uTumble*age;
    corner=turnA(corner,a); n=turnA(n,a);
    if(hash21(ij+cyc*7.7)<uOutline) vLine=1.;
  }
  gl_Position=proj(p+corner*cell*sz);
  vec3 nv=normalize(rotv(n));
  float lam=max(dot(nv,normalize(vec3(-.45,.55,.7))),0.);
  vShade=.42+.58*lam+(face==0?.18:0.);
  vCol=c*uBoost;
}`;
const CUBES_FRAG = `#version 300 es
precision highp float; in vec3 vCol; in vec2 vF; in float vShade; flat in float vLine; out vec4 o; uniform float uGain;
void main(){ vec2 e=min(vF,1.-vF); float ed=min(e.x,e.y);
  if(vLine>.5&&ed>.13) discard;
  float rim=smoothstep(0.,.12,ed);
  o=vec4(vCol*vShade*mix(.5,1.,vLine>.5?1.:rim)*uGain,1.); }`;
add({
  type: 'squares3d',
  label: 'Squares in 3D',
  cat: 'd3',
  costly: true,
  inputs: 1,
  desc: 'Rebuilds the picture as a wall of little cubes in its own colors, standing out in 3D by brightness (the same rule as Depth ghost 3D), turning with the shared camera. Some cubes come loose, tumble away and shrink, then build back, like a 3D scan coming apart.',
  frags: {
    main: `uniform sampler2D uC;
vec3 glowC(vec2 uv){ vec3 s=vec3(0.); for(int i=0;i<12;i++){ float a=float(i)*.5236+.26; for(int r=1;r<=3;r++){ vec2 o=vec2(cos(a),sin(a))*float(r*r)*.0024*vec2(1./uAspect,1.); s+=texture(uC,uv+o).rgb/float(r); } } return s/14.; }
void main(){ vec4 q=texture(uC,vUv); vec3 bg=p_bg+T0(vUv)*p_dim; vec3 c=mix(bg,q.rgb,q.a*p_alpha)+glowC(vUv)*p_glow; fragColor=vec4(c,1.); }`,
  },
  params: [
    G('Squares'),
    B('keep', 'Build the whole picture from squares', true),
    R('res', 'Squares across', 30, 240, 110, 1),
    R('fill', 'Square size', 0.3, 1, 0.86),
    R('thr', 'Drop dark parts', 0, 1, 0.08),
    R('depth', 'Depth (match Depth ghost)', 0, 2.5, 0.9),
    G('Breaking off'),
    R('loose', 'How many come loose', 0, 1, 0.15),
    S('dir', 'They fly', ['Outwards', 'Falling down', 'Rising up', 'Towards you'], 0),
    R('spread', 'Distance', 0, 3, 1),
    R('life', 'Life', 0.5, 8, 3, 0.1, 's'),
    R('tumble', 'Tumble', 0, 2, 0.7),
    R('outline', 'Outlined ones', 0, 1, 0.2),
    G('Look'),
    R('alpha', 'Opacity', 0.1, 1, 1),
    R('boost', 'Color boost', 0.5, 3, 1.25),
    R('gain', 'Brightness', 0.3, 3, 1),
    R('glow', 'Glow', 0, 2, 0.35),
    R('dim', 'Flat picture behind', 0, 1.2, 0),
    C('bg', 'Background', '#000000'),
    ...VIEW_PARAMS(),
  ],
  render(c) {
    const e = c.eng,
      gl = e.gl,
      P = c.P,
      s = c.state,
      W = c.out.w,
      H = c.out.h;
    s.tmps = s.tmps || {};
    let rt = s.tmps.cubes;
    if (rt && (rt.w !== W || rt.h !== H)) {
      e.free(rt);
      rt = null;
    }
    if (!rt) rt = s.tmps.cubes = e.rt(W, H, { depth: true });
    const ms = e.aa(rt, true);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const pm = c.ins[0] && e.program('3d:cubes', { vert: CUBES_VERT, frag: CUBES_FRAG });
    if (pm) {
      const V = viewOf(c, P),
        nx = Math.round(P.res),
        ny = Math.max(2, Math.round(nx / c.aspect));
      gl.useProgram(pm.prog);
      e.setUniforms(
        pm,
        {
          uRot: V.rot,
          uCam: P.cam,
          uAspect: c.aspect,
          uScale: P.zoom,
          uGrid: [nx, ny],
          uDepth: P.depth,
          uThr: P.thr,
          uFit: 1,
          uFill: P.fill,
          uLoose: P.loose,
          uLife: P.life,
          uSpread: P.spread,
          uDir: P.dir,
          uOutline: P.outline,
          uTime: c.t,
          uBoost: P.boost,
          uKeep: P.keep ? 1 : 0,
          uTumble: P.tumble,
          uGain: P.gain,
        },
        { uH: c.ins[0].tex },
      );
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LESS);
      gl.disable(gl.BLEND);
      gl.drawArrays(gl.TRIANGLES, 0, nx * ny * 36);
      gl.disable(gl.DEPTH_TEST);
    }
    if (ms) e.aaDone(rt);
    c.run('main', c.out, {}, { uC: rt.tex });
  },
});
