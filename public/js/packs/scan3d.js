// 3D scan particles: load a Polycam (or other) 3D scan and see it as a cloud of glowing points you can orbit or fly through.
import { R, S, C, B, G, hexRGB as hx } from '../kit.js';
import { SCANS, demoScan } from '../scan.js';
import { dragOrbit } from '../touch.js';
export const FX13_NODES = [];
let DEMO = null;

const VERT = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uP,uC,uPic; uniform float uWf,uN,uAspect,uTime,uH;
uniform vec3 uEye,uRight,uUp,uFwd; uniform float uTan,uSize,uDensity,uReveal,uScatter,uRipple,uShimmer,uDof,uFocus,uFog,uPersp,uUpAxis,uSpin,uColMode,uSat,uBright,uBlendSolid,uPicOK,uGlow;
uniform vec3 uC1,uC2,uBg;
out vec3 vCol; out float vA; out float vSh;
float h11(float n){ return fract(sin(n*12.9898)*43758.5453); }
vec3 h13(float n){ return vec3(h11(n),h11(n+19.19),h11(n+47.7)); }
void main(){
  int id=gl_VertexID; int W=int(uWf); vec4 pt=texelFetch(uP,ivec2(id%W,id/W),0); vec3 p=pt.xyz; vec3 rgb=texelFetch(uC,ivec2(id%W,id/W),0).rgb;
  float hh=h11(float(id)*.7311);
  gl_PointSize=0.; gl_Position=vec4(2.,2.,2.,1.);
  if(hh>uDensity) return;
  if(uUpAxis>.5&&uUpAxis<1.5) p=vec3(p.x,p.z,-p.y); else if(uUpAxis>1.5) p=vec3(p.x,-p.y,-p.z);
  float c=cos(uSpin),s=sin(uSpin); p=vec3(c*p.x+s*p.z,p.y,-s*p.x+c*p.z);
  float h01=clamp(p.y*.5+.5,0.,1.);
  // scan reveal: a glowing plane sweeps up through the scene
  float rv=uReveal*1.25-.1; float edge=0.; if(uReveal<.999){ float d=(h01*.8+h11(float(id))*.2)-rv; if(d>0.) return; edge=exp(d*14.); }
  vec3 rnd=h13(float(id)); vec3 dir=normalize(rnd-.5+1e-3);
  float dist0=length(p);
  p+=dir*uScatter*.35*(.4+rnd.x*1.6)*(.5+.5*sin(uTime*.7+rnd.y*6.28)); p+=dir*uShimmer*.012*sin(uTime*3.+rnd.z*40.);
  p.y+=uRipple*.07*sin(dist0*7.-uTime*3.)*exp(-dist0*.4);
  vec3 rel=p-uEye; float z=dot(rel,uFwd); if(z<.05) return;
  float x=dot(rel,uRight)/(z*uTan*uAspect), y=dot(rel,uUp)/(z*uTan); if(abs(x)>1.15||abs(y)>1.15) return;
  float near=.05,far=60.; float zc=((far+near)*z-2.*far*near)/(far-near);
  gl_Position=vec4(x*z,y*z,zc,z);
  float sz=uSize*uH/540.*2.4*mix(1.,2.6/z,uPersp); float blur=abs(z-uFocus)*uDof; sz+=blur*uH/540.*3.; sz=clamp(sz,1.,uH*mix(.06,.025,uBlendSolid));
  gl_PointSize=sz; vSh=clamp(blur*1.2,0.,1.);
  vec3 col=rgb;
  if(uColMode>.5&&uColMode<1.5) col=uC1; else if(uColMode>1.5&&uColMode<2.5) col=mix(uC1,uC2,h01); else if(uColMode>2.5&&uColMode<3.5) col=mix(uC1,uC2,clamp(z/6.,0.,1.))*(.4+.6*luma3(rgb)); else if(uColMode>3.5&&uPicOK>.5) col=textureLod(uPic,vec2(x*.5+.5,y*.5+.5),0.).rgb;
  float l=dot(col,vec3(.299,.587,.114)); col=mix(vec3(l),col,uSat)*uBright;
  col=mix(col,uBg,clamp(1.-exp(-z*uFog*.35),0.,1.));
  col+=vec3(1.,.9,.8)*edge*1.5; vCol=col; vA=1./(1.+blur*.8);
}`.replace('luma3(rgb)', 'dot(rgb,vec3(.299,.587,.114))');
const FRAG = `#version 300 es
precision highp float; in vec3 vCol; in float vA; in float vSh; uniform float uShape,uBlendSolid,uOpacity,uGlow,uK; out vec4 o;
void main(){ vec2 q=gl_PointCoord*2.-1.; float r=length(q); float a;
  if(uShape<.5) a=smoothstep(1.,uBlendSolid>.5?.7:.0,r); else if(uShape<1.5) a=1.; else if(uShape<2.5) a=smoothstep(1.,.8,r)*smoothstep(.4,.65,r); else a=max(exp(-abs(q.x)*10.)*exp(-abs(q.y)*2.5),exp(-abs(q.y)*10.)*exp(-abs(q.x)*2.5))+exp(-r*3.)*.4;
  a*=mix(1.,.5,vSh);
  if(uBlendSolid>.5){ if(a<.5) discard; o=vec4(vCol,1.); } else { if(a<.01) discard; o=vec4(vCol*a*uOpacity*(1.+uGlow)*vA*uK,1.); } }`;

const norm = v => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

FX13_NODES.push({
  type: 'scan3d',
  label: '3D scan particles',
  cat: 'd3',
  inputs: 1,
  optionalInput: true,
  depth: true,
  inputNames: ['picture for colour (optional)'],
  desc: 'Load a 3D scan from Polycam (export as GLB or PLY) and see it as a cloud of glowing particles. Orbit around it or take an automatic tour that flies through it. Drag with a finger to look around, pinch to zoom. Starts with a demo street so you can try it right away.',
  actions: [
    { id: 'loadscan', label: 'Load a 3D scan (.glb, .ply or .zip)…' },
    { id: 'demoscan', label: 'Go back to the demo street' },
  ],
  params: [
    G('Camera'),
    S('cam', 'Camera', ['Orbit around it', 'Tour: fly through it', 'Tour: fly around it', 'Hold still']),
    R('yaw', 'Turn', -180, 180, 25, 1, '°'),
    R('pitch', 'Look up / down', -80, 80, 12, 1, '°'),
    R('dist', 'Distance', 0.6, 8, 3.2),
    R('fov', 'Wide angle', 30, 120, 65, 1, '°'),
    R('spin', 'Slow spin', -60, 60, 8, 1, '°/s'),
    R('tspeed', 'Tour speed', 0.02, 1, 0.12),
    R('tsize', 'Tour path size', 0.1, 1.5, 0.55),
    R('theight', 'Tour height', -1, 1, -0.15),
    R('tsway', 'Camera sway', 0, 1, 0.35),
    R('touch', 'Finger looks around', 0, 2, 1),
    S('up', 'Which way is up', ['Y is up', 'Z is up', 'Upside down'], 0),
    G('Particles'),
    R('size', 'Particle size', 0.2, 4, 1),
    S('shape', 'Shape', ['Soft dot', 'Square', 'Ring', 'Sparkle'], 0),
    S('blend', 'Draw as', ['Glowing light', 'Solid points'], 0),
    R('density', 'How many to show', 0.02, 1, 1),
    R('opacity', 'Brightness', 0.1, 3, 1),
    R('glow', 'Extra glow', 0, 2, 0.3),
    B('persp', 'Near ones look bigger', true),
    G('Colour'),
    S('color', 'Colour from', ['The scan itself', 'One colour', 'Height gradient', 'Distance glow', 'The picture connected'], 0),
    C('c1', 'Colour A', '#58c8ff'),
    C('c2', 'Colour B', '#ff58d2'),
    R('sat', 'Colour strength', 0, 2, 1.2),
    R('bright', 'Exposure', 0.3, 3, 1.1),
    G('Motion'),
    R('reveal', 'Scan reveal', 0, 1, 1),
    B('revloop', 'Replay the reveal over and over'),
    R('scatter', 'Blow apart', 0, 1.5, 0),
    R('shimmer', 'Shimmer', 0, 1, 0.2),
    R('ripple', 'Pulse wave', 0, 2, 0),
    G('Focus and fog'),
    R('dof', 'Depth blur', 0, 1, 0.15),
    R('focus', 'Focus distance', 0.3, 8, 3),
    R('fog', 'Fog', 0, 2, 0.25),
    C('bg', 'Background', '#05060c'),
  ],
  presets: [
    { n: 'Glow scan', p: { color: 0, blend: 0, size: 1, glow: 0.5, dof: 0.2 } },
    { n: 'Neon outline', p: { color: 2, c1: '#35f0ff', c2: '#ff4fd8', size: 0.8, glow: 1 } },
    { n: 'Tour through it', p: { cam: 1, size: 1.2, dof: 0.3 } },
    { n: 'Solid scan', p: { blend: 1, size: 1.3, glow: 0, dof: 0, shape: 1, fog: 0.15 } },
    { n: 'Blow apart', p: { scatter: 0.8, shimmer: 0.6, cam: 2 } },
    { n: 'Scan it live', p: { reveal: 0, revloop: true, size: 1 } },
  ],
  render(c) {
    const e = c.eng,
      gl = e.gl,
      P = c.P,
      out = c.out,
      s = c.state;
    const bg = hx(P.bg);
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo);
    gl.viewport(0, 0, out.w, out.h);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(bg[0], bg[1], bg[2], 1);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    let scan = SCANS.get(c.node.id);
    if (!scan) {
      DEMO = DEMO || demoScan();
      scan = DEMO;
    }
    if (s.ver !== scan || !s.tp) {
      // upload to GPU
      if (s.tp) {
        gl.deleteTexture(s.tp);
        gl.deleteTexture(s.tc);
      }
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
      const mk = (fmt, ifmt, type, data) => {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, W, H, 0, fmt, type, data);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        return t;
      };
      s.tp = mk(gl.RGBA, gl.RGBA32F, gl.FLOAT, pf);
      s.tc = mk(gl.RGBA, gl.RGBA8, gl.UNSIGNED_BYTE, cf);
      s.W = W;
      s.ver = scan;
    }
    const o = dragOrbit(c, P, { turn: 1.8, minZoom: 0.3, maxZoom: 4 });
    const t = c.t;
    const rad = Math.PI / 180;
    let eye, tgt;
    const aY = P.yaw * rad + o.dy,
      aP = Math.max(-1.4, Math.min(1.4, P.pitch * rad + o.dp));
    const zm = o.zm;
    if (P.cam < 1.5 && P.cam > 0.5) {
      // fly through: glide along a looping path inside the scan, looking along it
      const a = t * P.tspeed * 2 * Math.PI * 0.5,
        R0 = P.tsize;
      const pf = a2 => [Math.sin(a2) * R0, P.theight + Math.sin(a2 * 2.3) * 0.08 * P.tsway, Math.cos(a2 * 0.7 + 1) * R0 * 1.1];
      eye = pf(a);
      const nx = pf(a + 0.08);
      let fw = norm([nx[0] - eye[0], nx[1] - eye[1], nx[2] - eye[2]]);
      const ya = Math.atan2(fw[0], fw[2]) + aY + Math.sin(t * 0.6) * 0.25 * P.tsway,
        pa = Math.asin(fw[1]) + aP * 0.6 + Math.sin(t * 0.45) * 0.08 * P.tsway;
      tgt = [eye[0] + Math.sin(ya) * Math.cos(pa), eye[1] + Math.sin(pa), eye[2] + Math.cos(ya) * Math.cos(pa)];
    } else if (P.cam > 1.5 && P.cam < 2.5) {
      // fly around the outside
      const a = t * P.tspeed * 2 * Math.PI * 0.5 + aY,
        r = P.dist / zm;
      eye = [Math.sin(a) * r, P.theight * 0.5 + Math.sin(t * 0.3 * P.tspeed * 6) * 0.3 * P.tsway + Math.sin(aP) * r * 0.6, Math.cos(a) * r];
      tgt = [0, 0, 0];
    } else {
      const r = P.dist / zm;
      eye = [Math.sin(aY) * Math.cos(aP) * r, Math.sin(aP) * r, Math.cos(aY) * Math.cos(aP) * r];
      tgt = [0, 0, 0];
    }
    const fwd = norm([tgt[0] - eye[0], tgt[1] - eye[1], tgt[2] - eye[2]]);
    let right = cross(fwd, [0, 1, 0]);
    if (Math.hypot(...right) < 1e-4) right = [1, 0, 0];
    right = norm(right);
    const up = cross(right, fwd);
    const pm = e.program('scan3d:draw', { vert: VERT, frag: FRAG });
    if (!pm) return;
    let reveal = P.reveal;
    if (P.revloop) reveal = (t * 0.18) % 1.2;
    if (reveal > 1) reveal = 1;
    gl.useProgram(pm.prog);
    const picOK = c.ins[0] ? 1 : 0;
    e.setUniforms(
      pm,
      {
        uWf: s.W,
        uN: scan.n,
        uAspect: c.aspect,
        uTime: t,
        uH: out.h,
        uEye: eye,
        uRight: right,
        uUp: up,
        uFwd: fwd,
        uTan: Math.tan((P.fov * rad) / 2),
        uSize: P.size,
        uDensity: P.density,
        uReveal: reveal,
        uScatter: P.scatter,
        uRipple: P.ripple,
        uShimmer: P.shimmer,
        uDof: P.dof,
        uFocus: P.focus,
        uFog: P.fog,
        uPersp: P.persp ? 1 : 0,
        uUpAxis: P.up,
        uSpin: P.spin * rad * t,
        uColMode: P.color,
        uSat: P.sat,
        uBright: P.bright,
        uBlendSolid: P.blend > 0.5 ? 1 : 0,
        uPicOK: picOK,
        uC1: hx(P.c1),
        uC2: hx(P.c2),
        uBg: bg,
        uShape: P.shape,
        uOpacity: P.opacity,
        uGlow: P.glow,
        uK: Math.min(1, 0.5 * Math.sqrt(120000 / Math.max(1, scan.n * P.density))) / Math.max(0.6, P.size),
      },
      { uP: s.tp, uC: s.tc, uPic: c.ins[0]?.tex || s.tc },
    );
    if (P.blend > 0.5) {
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LESS);
      gl.disable(gl.BLEND);
    } else {
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
    }
    gl.drawArrays(gl.POINTS, 0, scan.n);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
  },
  dispose(st, e) {
    const gl = e.gl;
    if (st.tp) {
      gl.deleteTexture(st.tp);
      gl.deleteTexture(st.tc);
      st.tp = st.tc = null;
    }
  },
});
