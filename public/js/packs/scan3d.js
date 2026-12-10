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
uniform float uSpacing,uZPass;
uniform vec3 uC1,uC2,uBg;
out vec3 vCol; out float vA; out float vSh; out float vZ;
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
  // The depth pass is pushed a little further away than the points really are - about a centimetre at
  // arm's length, growing with distance. Without it every point on a surface but the single nearest one
  // in each pixel fails the depth test on the colour pass, and a solid wall comes back as speckle. The
  // slack is far smaller than the gap between one surface and the next, so a wall still hides what is
  // behind it.
  float near=.05,far=60.,zd=z*(1.+uZPass*.02);
  gl_Position=vec4(x*z,y*z,(((far+near)*zd-2.*far*near)/((far-near)*zd))*z,z);
  // The scan's own point spacing, carried across on the width of the screen. uSpacing is how far apart
  // the points are in the 2-unit box the loader scales every cloud into, and uH/(2*uTan) is how many
  // pixels one unit covers at one unit away, so this is the on-screen gap between neighbouring points
  // at this depth. At Size 1 a point is exactly that wide and the surface closes up - whether the scan
  // has thirty thousand points or seven hundred thousand, and at any distance. The old formula was a
  // flat uSize*uH/540*2.4, the same few pixels for every scan, which is why a dense capture came out
  // as grey noise and a sparse one as scattered confetti.
  // The 1.9 is what it takes to actually close the surface up. uSpacing is the gap an even grid of this
  // many points would have, but a scan's points are scattered, not on a grid: some sit in pairs and
  // some leave holes, and discs the width of the average gap still leave about a third of the surface
  // showing through. Just under twice that covers it - measured, not guessed.
  float gap=uSpacing*1.9*uH/(2.*uTan);
  float szg=uSize*(uPersp>.5?gap/z:gap/max(uFocus,.3))*(.88+.24*h11(float(id)*3.77));
  // Solid points cannot fade the way glowing ones can - a translucent point shows the black behind it
  // rather than its neighbours - so instead they stop growing. Past the point where one disc covers
  // two per cent of the screen the scan has no detail left to show at that magnification, and letting
  // them keep growing turns a wall you have flown into a mosaic of lego bricks. Easing them towards
  // that ceiling leaves a fine even speckle, which is what running out of scan looks like honestly.
  if(uBlendSolid>.5){ float cap=uH*.02; szg=cap*(1.-exp(-szg/cap)); }
  float blur=abs(z-uFocus)*uDof; float sz=szg+blur*uH/540.*3.; sz=clamp(sz,1.,uH*mix(.06,.025,uBlendSolid));
  gl_PointSize=sz; vSh=clamp(blur*1.2,0.,1.); vZ=z;
  vec3 col=rgb;
  if(uColMode>.5&&uColMode<1.5) col=uC1; else if(uColMode>1.5&&uColMode<2.5) col=mix(uC1,uC2,h01); else if(uColMode>2.5&&uColMode<3.5) col=mix(uC1,uC2,clamp(z/6.,0.,1.))*(.4+.6*luma3(rgb)); else if(uColMode>3.5&&uPicOK>.5) col=textureLod(uPic,vec2(x*.5+.5,y*.5+.5),0.).rgb;
  float l=dot(col,vec3(.299,.587,.114)); col=mix(vec3(l),col,uSat)*uBright;
  col=mix(col,uBg,clamp(1.-exp(-z*uFog*.35),0.,1.));
  col+=vec3(1.,.9,.8)*edge*1.5; vCol=col;
  // A point a hand's width from the lens is drawn as wide as perspective says a disc that size should
  // be. That is right for a wall you have walked up to and wrong for a cloud you fly into: the stray
  // points floating near the camera hit the size clamp and smeared white blobs over the whole frame.
  // Spread the same light over the bigger disc instead, so a lone near point dissolves rather than
  // flares. A wall keeps its brightness either way, because every point on it grows together and the
  // extra overlap makes back exactly what each point gives up. Taken from the size before the
  // depth-of-field blur is added, so an out-of-focus point is not dimmed twice over.
  float ref=uH*.012,nf=min(1.,ref*ref/max(szg*szg,1e-4));
  vA=mix(nf,1.,uBlendSolid)/(1.+blur*.8);
}`.replace('luma3(rgb)', 'dot(rgb,vec3(.299,.587,.114))');
const FRAG = `#version 300 es
precision highp float; in vec3 vCol; in float vA; in float vSh; in float vZ;
uniform float uShape,uBlendSolid,uOpacity,uGlow,uK,uZPass; out vec4 o;
void main(){ vec2 q=gl_PointCoord*2.-1.; float r=length(q); float a;
  if(uShape<.5) a=smoothstep(1.,uBlendSolid>.5?.7:.0,r); else if(uShape<1.5) a=1.; else if(uShape<2.5) a=smoothstep(1.,.8,r)*smoothstep(.4,.65,r); else a=max(exp(-abs(q.x)*10.)*exp(-abs(q.y)*2.5),exp(-abs(q.y)*10.)*exp(-abs(q.x)*2.5))+exp(-r*3.)*.4;
  a*=mix(1.,.5,vSh);
  // The depth pass: write how far away this point is, and let the depth buffer keep the nearest. It
  // runs over the solid core of each point only, so a soft halo never occludes what is behind it.
  // scaled by the far plane so it still fits where the target is only eight bits a channel; the
  // shading pass compares logarithms of distance, and a constant scale cancels out of a difference
  if(uZPass>.5){ if(a<.35) discard; o=vec4(vZ/64.,0.,0.,1.); return; }
  if(uBlendSolid>.5){ if(a<.5) discard; o=vec4(vCol,1.); } else { if(a<.01) discard; o=vec4(vCol*a*uOpacity*(1.+uGlow)*vA*uK,1.); } }`;

// Eye-dome lighting: shade a point cloud that has no normals by comparing each pixel's distance with
// its neighbours'. Where a pixel is further away than the pixels around it - a crease, the far side of
// an edge, the gap between two surfaces - it goes dark; a flat surface, where all the neighbours are at
// much the same distance, is left alone. It is what the point-cloud viewers do, and it is the whole
// difference between a cloud reading as a scanned room and reading as coloured dust. Distances are
// compared as logarithms so the strength does not change as you walk towards something.
const EDL = `#version 300 es
precision highp float; in vec2 vUv; out vec4 fragColor;
uniform sampler2D uC,uZ; uniform vec2 uTexel; uniform float uStrength,uRadius;
void main(){
  vec3 c=texture(uC,vUv).rgb; float z=texture(uZ,vUv).r;
  if(uStrength<.001||z<=0.){ fragColor=vec4(c,1.); return; }
  float lz=log2(z), sum=0.;
  for(int i=0;i<8;i++){
    float a=float(i)*.7853981634;
    float zn=texture(uZ,vUv+vec2(cos(a),sin(a))*uTexel*uRadius).r;
    // nothing behind a silhouette: treat empty background as level with us rather than infinitely near
    // Each neighbour can darken by only so much. Seen from far enough away a point is smaller than a
    // pixel, so touching pixels come off points that are nowhere near each other and every pixel
    // looks like a cliff edge; without the clamp the whole cloud just goes dark as you back away.
    sum+=min(.3,max(0.,lz-(zn>0.?log2(zn):lz)));
  }
  fragColor=vec4(c*exp(-uStrength*4.*sum/8.),1.);
}`;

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
    G('Surface'),
    R('edl', 'Surface shading', 0, 1, 0.55),
    R('edlr', 'Shading spread', 0.5, 4, 1.4),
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
    // With surface shading on, the cloud is drawn twice: once for depth alone, into a target whose
    // colour is the distance to the nearest point, and once for colour, into a second target that
    // shares that same depth buffer. The depth pass is what stops a glowing cloud being see-through -
    // without it every point in the scene shows through every wall, which is the dust storm you get
    // when you walk into a scan - and its distance texture is what the shading pass reads.
    const edl = P.edl > 0.001;
    if (edl) {
      if (!s.zrt || s.zrt.w !== out.w || s.zrt.h !== out.h) {
        e.free(s.zrt);
        e.free(s.crt);
        s.zrt = e.rt(out.w, out.h, { depth: true });
        s.crt = e.rt(out.w, out.h);
        gl.bindFramebuffer(gl.FRAMEBUFFER, s.crt.fbo);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, s.zrt.rb);
        // read the distances point by point: smoothing them across a silhouette would blend the far
        // side with the empty background and soften the very edge the shading is there to find
        gl.bindTexture(gl.TEXTURE_2D, s.zrt.tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      }
    } else if (s.zrt) {
      e.free(s.zrt);
      e.free(s.crt);
      s.zrt = s.crt = null;
    }
    const dst = edl ? s.crt : out;
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, out.w, out.h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
    gl.clearColor(bg[0], bg[1], bg[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    // the depth buffer the two passes share lives on the distance target, so clear that one last
    gl.bindFramebuffer(gl.FRAMEBUFFER, edl ? s.zrt.fbo : out.fbo);
    if (edl) {
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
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
    const U = {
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
      // How much light one point adds. With the depth pass on, only the points on the nearest
      // surface reach the picture, and at Size 1 they just cover it, so one unit each is right and
      // Size only has to be stopped from stacking light as it grows. With it off, every point in
      // the scene shows through every wall and the sum runs away with the size of the cloud, so
      // the old reckoning from the point count stays for that case.
      uK: edl
        ? 1 / Math.max(1, P.size * P.size)
        : Math.min(1, 0.5 * Math.sqrt(120000 / Math.max(1, scan.n * P.density))) / Math.max(0.6, P.size),
      uSpacing: scan.spacing || 2 / Math.sqrt(Math.max(1, scan.n)),
      uZPass: 0,
    };
    const samplers = { uP: s.tp, uC: s.tc, uPic: c.ins[0]?.tex || s.tc };
    gl.depthMask(true);
    if (edl) {
      // pass 1: depth only. Distance out, nearest wins, no blending.
      gl.bindFramebuffer(gl.FRAMEBUFFER, s.zrt.fbo);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LESS);
      gl.disable(gl.BLEND);
      e.setUniforms(pm, { ...U, uZPass: 1 }, samplers);
      gl.drawArrays(gl.POINTS, 0, scan.n);
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
    }
    e.setUniforms(pm, U, samplers);
    if (P.blend > 0.5) {
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(edl ? gl.LEQUAL : gl.LESS);
      gl.disable(gl.BLEND);
    } else if (edl) {
      // Glowing light with the depth pass behind it: still additive, but a point only lights a pixel
      // if nothing solid is in front of it. Depth writing is off so points on the same surface still
      // add together instead of hiding each other.
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
    } else {
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
    }
    gl.drawArrays(gl.POINTS, 0, scan.n);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(true);
    if (edl)
      e.pass(
        'scan3d:edl',
        EDL,
        out,
        { uTexel: [1 / out.w, 1 / out.h], uStrength: P.edl, uRadius: P.edlr * Math.max(1, out.h / 720) },
        { uC: s.crt.tex, uZ: s.zrt.tex },
      );
  },
  dispose(st, e) {
    const gl = e.gl;
    if (st.tp) {
      gl.deleteTexture(st.tp);
      gl.deleteTexture(st.tc);
      st.tp = st.tc = null;
    }
    e.free(st.zrt);
    e.free(st.crt);
    st.zrt = st.crt = null;
  },
});
