// Ninth pack, from the user's second set of reference clips:
// thread body (Kinect + POPs), hand markers, audio scope panel, light smear, glyph glow, wind sway, fire.
import { R, S, C, B, G, rgba, hexRGB } from '../kit.js';
import { dragOrbit } from '../touch.js';
export const FX9_NODES = [];
const add = d => FX9_NODES.push(d);

const hash = n => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
function canvasFor(c) {
  const s = c.state,
    W = c.out.w,
    H = c.out.h;
  if (!s.cv) s.cv = document.createElement('canvas');
  if (s.cv.width !== W || s.cv.height !== H) {
    s.cv.width = W;
    s.cv.height = H;
    s.dirty = true;
  }
  return s.cv.getContext('2d');
}
function due(c, fps) {
  const s = c.state;
  if (s.t0 === undefined || c.t < s.t0 || c.t - s.t0 >= 1 / fps) {
    s.t0 = c.t;
    return true;
  }
  return false;
}
// brightness of the input on a small grid, row 0 at the top
function lumaGrid(c, gw) {
  const s = c.state,
    gh = Math.max(8, Math.round(gw / c.aspect));
  if (!c.ins[0]) return null;
  s.hold = s.hold || {};
  const buf = c.eng.readSmall(c.ins[0], gw, gh, s.hold),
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
  return { L, RGB, gw, gh };
}
const OV = `uniform sampler2D uOv;`;

// ------------------------------------------------------------------ thread body
// Drawn on the GPU: the picture is sampled on a grid like a depth camera, and every sample that belongs to the body
// sends out a few short threads, mostly along the body's outlines. Brightness becomes depth, so the whole thing is a
// real 3D line cloud you can turn. Tens of thousands of lines, added together, then a soft glow.
const TB_VERT = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uPic; uniform vec2 uGrid; uniform float uAspect,uTime,uDepth,uThr,uEdge,uReach,uCurl,uFlow,uJit,uYaw,uPitch,uZoom,uMode,uLinks,uPts,uAlpha,uCol,uSize,uH,uHi;
uniform vec3 uC1,uC2;
out vec4 vCol;
float h11(float n){ return fract(sin(n*12.9898+78.233)*43758.5453); }
float lum(vec2 uv){ return dot(texture(uPic,uv).rgb,vec3(.299,.587,.114)); }
float feat(vec2 uv){
  float l=lum(uv);
  vec2 e=vec2(1.5/uGrid.x,1.5/uGrid.y);
  float g=length(vec2(lum(uv+vec2(e.x,0.))-lum(uv-vec2(e.x,0.)),lum(uv+vec2(0.,e.y))-lum(uv-vec2(0.,e.y))));
  if(uMode<.5) return smoothstep(uEdge*.5,uEdge,g)*step(uThr*.4,l);
  if(uMode<1.5) return smoothstep(uThr-.05,uThr+.05,l);
  float b=0.; for(int i=0;i<8;i++){ float a=float(i)*.785398; b+=lum(uv+vec2(cos(a)/uAspect,sin(a))*.08); } b/=8.;
  float edge=min(1.,min(min(uv.x,1.-uv.x)/.05,min(uv.y,1.-uv.y)/.04));
  return smoothstep(uThr*.6,uThr*.6+.12,abs(l-b)*2.6+g*1.4)*edge;
}
void main(){
  int v=gl_VertexID; int per=int(uLinks); int nx=int(uGrid.x);
  int seg=uPts>.5?v:v/2; int end=uPts>.5?0:v-(v/2)*2; int pid=uPts>.5?v:seg/per; int link=uPts>.5?0:seg-pid*per;
  float seed=float(pid)*1.37+float(link)*7.13;
  vec2 ij=vec2(float(pid%nx),float(pid/nx));
  vec2 uv=(ij+vec2(h11(seed+.3),h11(seed+.9)))/uGrid;
  vCol=vec4(0.); gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=1.;
  float f0=feat(uv); if(f0<.5) return;
  // direction: along the outline (across the brightness change), mixed with a slow wandering angle
  vec2 e=vec2(2./uGrid.x,2./uGrid.y);
  vec2 gr=vec2(lum(uv+vec2(e.x,0.))-lum(uv-vec2(e.x,0.)),lum(uv+vec2(0.,e.y))-lum(uv-vec2(0.,e.y)));
  vec2 tang=length(gr)>1e-4?normalize(vec2(-gr.y,gr.x)):vec2(1.,0.);
  float a=h11(seed+5.)*6.2832+uTime*.25*uCurl+sin(uTime*.6+seed)*uCurl;
  vec2 dir=normalize(mix(vec2(cos(a),sin(a)),tang*(h11(seed+8.)<.5?-1.:1.),uFlow)+1e-4);
  vec2 uv1=uv+dir*uReach*(.35+.9*h11(seed+2.))*vec2(1./uAspect,1.);
  if(uPts<.5&&feat(uv1)<.5) return;
  vec2 q=end==0?uv:uv1; vec3 pc=texture(uPic,q).rgb; float l=dot(pc,vec3(.299,.587,.114));
  float sd=seed+float(end)*.5;
  vec3 p=vec3((q.x-.5)*uAspect,q.y-.5,(l-.5)*uDepth);
  p+=(vec3(h11(sd),h11(sd+1.7),h11(sd+3.1))-.5)*uJit*.006*vec3(1.,1.,5.)*(1.+.6*sin(uTime*1.7+sd*6.));
  float cy=cos(uYaw),sy=sin(uYaw),cp=cos(uPitch),sp=sin(uPitch);
  p=vec3(cy*p.x+sy*p.z,p.y,-sy*p.x+cy*p.z); p=vec3(p.x,cp*p.y-sp*p.z,sp*p.y+cp*p.z);
  float D=2.4, z=D-p.z; float k=D/max(z,.2)*uZoom;
  gl_Position=vec4(p.x*k/(uAspect*.5),p.y*k/.5,0.,1.);
  vec3 col=uCol<.5?min(pc*1.5+.06,vec3(1.)):(uCol<1.5?uC1:mix(uC1,uC2,clamp(l*1.2,0.,1.)));
  float br=uAlpha*(.55+.9*l)*(1.+uHi*smoothstep(.7,1.,l)*2.)*clamp(k*.9,.4,1.3);
  if(uPts>.5){ br=uAlpha*6.*(smoothstep(.6,.95,l)*uHi+.05); gl_PointSize=max(1.,uSize*uH/700.*k*(.6+l)); }
  vCol=vec4(col*br,1.);
}`;
const TB_FRAG = `#version 300 es
precision highp float; in vec4 vCol; out vec4 o; uniform float uPts;
void main(){ float a=1.; if(uPts>.5){ vec2 q=gl_PointCoord*2.-1.; a=smoothstep(1.,.1,length(q)); } o=vec4(vCol.rgb*a,1.); }`;
add({
  type: 'threadbody',
  label: 'Thread body',
  cat: 'detect',
  inputs: 1,
  desc: 'Rebuilds a person, face or hand out of tens of thousands of fine glowing threads that follow its outlines, like a Kinect point cloud in TouchDesigner. Brightness becomes depth, so it is a real 3D line body that sways and turns. Drag on the output to turn it, pinch to zoom.',
  frags: {
    main: `uniform sampler2D uL;
vec3 glow(vec2 uv){ vec3 s=vec3(0.); for(int i=0;i<12;i++){ float a=float(i)*.5236+.26; for(int r=1;r<=3;r++){ vec2 o=vec2(cos(a),sin(a))*float(r*r)*.0024*vec2(1./uAspect,1.); s+=texture(uL,uv+o).rgb/float(r); } } return s/20.; }
void main(){ vec3 L=texture(uL,vUv).rgb; vec3 pic=uHas.x>.5?T0(vUv)*p_pic:vec3(0.); vec3 c=pic*(1.-min(1.,luma(L)*1.5)*.6)+L*p_gain+glow(vUv)*p_glow*p_gain; fragColor=vec4(p_bg+c,1.); }`,
  },
  params: [
    G('Body'),
    S('from', 'Build from', ['Edges and outlines', 'Bright parts', 'The subject (automatic)'], 2),
    R('thr', 'Brightness / subject cut', 0, 1, 0.22),
    R('ethr', 'Edge strength needed', 0.01, 0.4, 0.06),
    R('density', 'Detail (points across)', 50, 300, 150, 1),
    R('links', 'Threads per point', 1, 6, 3, 1),
    G('Threads'),
    R('reach', 'Thread length', 0.005, 0.15, 0.03),
    R('flow', 'Follow the outlines', 0, 1, 0.75),
    R('curl', 'Tangle and drift', 0, 2, 0.6),
    R('jitter', 'Shimmer', 0, 3, 0.8),
    R('alpha', 'Thread brightness', 0.05, 2, 0.6),
    R('hi', 'Bright highlights', 0, 2, 0.8),
    B('dots', 'Glowing dots in bright spots', true),
    R('dsize', 'Dot size', 0.5, 6, 1.8),
    G('3D'),
    R('depth', 'Depth', 0, 2, 0.8),
    R('turn', 'Turn', -90, 90, 18, 1, '°'),
    R('sway', 'Auto sway', 0, 60, 16, 1, '°'),
    R('swayspeed', 'Sway speed', 0, 2, 0.35),
    R('pitch', 'Tilt', -45, 45, 4, 1, '°'),
    R('zoom', 'Zoom', 0.5, 2.5, 1),
    R('touch', 'Finger turns it', 0, 2, 1),
    G('Look'),
    S('cmode', 'Thread colour', ['From the picture', 'One colour', 'Depth gradient'], 0),
    C('color', 'Colour', '#e8eef8'),
    C('c2', 'Second colour', '#4aa3ff'),
    R('glow', 'Glow', 0, 3, 1),
    R('gain', 'Brightness', 0.3, 3, 1.2),
    R('pic', 'Picture behind', 0, 1, 0.12),
    C('bg', 'Background', '#000000'),
  ],
  presets: [
    { n: 'Kinect white', p: { cmode: 1, color: '#dfe7f7', from: 2, pic: 0, glow: 0.9, alpha: 0.32 } },
    { n: 'Colour threads', p: { cmode: 0, pic: 0.1 } },
    { n: 'Neon depth', p: { cmode: 2, color: '#35f0ff', c2: '#ff4fd8', glow: 1.4, pic: 0 } },
    { n: 'Hair tangle', p: { reach: 0.06, flow: 0.2, curl: 1.5, links: 4, alpha: 0.5 } },
    { n: 'Contour lines', p: { flow: 1, reach: 0.05, links: 2, curl: 0.1, jitter: 0.2, from: 0 } },
  ],
  render(c) {
    const e = c.eng,
      gl = e.gl,
      P = c.P,
      rad = Math.PI / 180;
    const L = c.tmp('lines');
    // Thousands of thin threads, each one a single sample per pixel, came out as stair-stepped wire.
    // Draw them into four samples a pixel and fold those back in before the threads are composited.
    e.aa(L);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const pm = c.ins[0] && e.program('threadbody:draw', { vert: TB_VERT, frag: TB_FRAG });
    if (pm) {
      const o = dragOrbit(c, P),
        nx = Math.round(P.density),
        ny = Math.max(2, Math.round(nx / c.aspect)),
        n = nx * ny,
        links = Math.round(P.links);
      const yaw = P.turn * rad + Math.sin(c.t * P.swayspeed) * P.sway * rad + o.dy,
        pitch = P.pitch * rad + o.dp;
      gl.useProgram(pm.prog);
      // keep the brightness the same however many threads there are: roughly how many lines cross each pixel
      const cover = (n * links * P.reach * 0.8 * L.h) / (L.w * L.h * 0.45),
        bright = (P.alpha * 1.4) / Math.max(1, cover);
      const U = {
        uGrid: [nx, ny],
        uAspect: c.aspect,
        uTime: c.t,
        uDepth: P.depth,
        uThr: P.thr,
        uEdge: P.ethr,
        uReach: P.reach,
        uCurl: P.curl,
        uFlow: P.flow,
        uJit: P.jitter,
        uYaw: yaw,
        uPitch: pitch,
        uZoom: P.zoom * o.zm,
        uMode: P.from,
        uLinks: links,
        uAlpha: bright,
        uCol: P.cmode,
        uC1: hexRGB(P.color),
        uC2: hexRGB(P.c2),
        uSize: P.dsize,
        uH: L.h,
        uHi: P.hi,
      };
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      e.setUniforms(pm, { ...U, uPts: 0 }, { uPic: c.ins[0].tex });
      gl.drawArrays(gl.LINES, 0, n * links * 2);
      if (P.dots) {
        e.setUniforms(pm, { ...U, uPts: 1 }, { uPic: c.ins[0].tex });
        gl.drawArrays(gl.POINTS, 0, n);
      }
      gl.disable(gl.BLEND);
    }
    e.aaDone(L);
    c.run('main', c.out, {}, { uL: L.tex });
  },
});

// ------------------------------------------------------------------ hand markers
const TIPS = [4, 8, 12, 16, 20],
  // Which joints get a box, in the order they are worth marking: the five fingertips first, then the
  // knuckles, the wrist, and finally the middle bones. Boxes used to land on hash(i)*21, which both
  // repeated joints (so "12 boxes" drew eight) and picked them in no sensible order.
  MARK_ORDER = [8, 4, 12, 16, 20, 5, 9, 13, 17, 0, 2, 6, 10, 14, 18, 1, 3, 7, 11, 15, 19],
  BONES = [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 4],
    [0, 5],
    [5, 6],
    [6, 7],
    [7, 8],
    [5, 9],
    [9, 10],
    [10, 11],
    [11, 12],
    [9, 13],
    [13, 14],
    [14, 15],
    [15, 16],
    [13, 17],
    [0, 17],
    [17, 18],
    [18, 19],
    [19, 20],
  ];
// a hand that waves by itself, so the node shows something before tracking starts
function ghostHand(t) {
  const pts = [],
    wx = 0.5 + Math.sin(t * 0.5) * 0.12,
    wy = 0.78,
    open = 0.55 + 0.45 * Math.sin(t * 1.3),
    tilt = Math.sin(t * 0.7) * 0.3;
  pts.push({ x: wx, y: wy });
  const angles = [-1.1, -0.45, -0.12, 0.2, 0.5],
    lens = [0.07, 0.1, 0.11, 0.1, 0.08];
  angles.forEach((a0, f) => {
    const a = a0 * (0.6 + 0.4 * open) + tilt - Math.PI / 2;
    let x = wx + Math.cos(a) * 0.06,
      y = wy + Math.sin(a) * 0.1;
    for (let j = 0; j < 4; j++) {
      const curl = (1 - open) * j * 0.35;
      const aa = a + (f ? curl : -curl);
      x += Math.cos(aa) * lens[f] * 0.45;
      y += Math.sin(aa) * lens[f] * 0.75;
      pts.push({ x, y });
    }
  });
  return pts;
}
function handsIn(c) {
  const inp = c.app.inputs,
    h = inp.hand;
  if (!(inp.handOn && h.present && h.hands?.length)) return { hands: [ghostHand(c.t)], live: false };
  const v = inp.video,
    va = (v.videoWidth || 16) / (v.videoHeight || 9),
    oa = c.aspect,
    mirror = inp.facing === 'user';
  const fit = p => {
    let x = mirror ? 1 - p.x : p.x,
      y = p.y;
    if (va > oa) {
      const f = oa / va;
      x = (x - (1 - f) / 2) / f;
    } else {
      const f = va / oa;
      y = (y - (1 - f) / 2) / f;
    }
    return { x, y };
  };
  return { hands: h.hands.map(hd => hd.map(fit)), live: true };
}
add({
  type: 'handmark',
  label: 'Hand markers',
  cat: 'detect',
  inputs: 1,
  actions: [{ id: 'hand', label: 'Start hand tracking' }],
  desc: 'Pins boxes, joint numbers and a web of lines to your real hand, with magnified blue lenses on the fingertips. Each box sits on a named joint and keeps its number for as long as the hand is held. Press Start hand tracking to use your camera; until then it draws a faint dashed stand-in hand so you can see the markers.',
  frags: {
    main:
      OV +
      `
uniform vec4 uP0,uP1,uP2,uP3,uP4;
vec4 PP(int i){ return i==0?uP0:i==1?uP1:i==2?uP2:i==3?uP3:uP4; }
void main(){ vec3 c=T0(vUv)*p_dim; vec2 asp=vec2(uAspect,1.);
  for(int i=0;i<5;i++){ vec4 q=PP(i); if(q.w<.5) continue; vec2 d=(vUv-q.xy)*asp; if(abs(d.x)<q.z&&abs(d.y)<q.z){ vec3 s=T0(q.xy+(vUv-q.xy)/p_zoom); float l=luma(s); vec3 t=mix(p_tint*.2,mix(p_tint,vec3(1.),.6),l); c=mix(s,t,p_tintamt); } }
  vec4 ov=texture(uOv,vUv); c=c*(1.-ov.a)+ov.rgb; fragColor=vec4(c,1.); }`,
  },
  params: [
    G('Markers'),
    R('boxes', 'Boxes on joints', 0, 21, 12, 1),
    R('box', 'Box size', 0.005, 0.06, 0.018),
    B('ids', 'ID numbers', true),
    B('bones', 'Hand skeleton', false),
    R('links', 'Web lines', 0, 40, 14, 1),
    R('alpha', 'Line opacity', 0.1, 1, 0.75),
    G('Fingertip lenses'),
    R('patches', 'Lenses', 0, 5, 3, 1),
    R('psize', 'Lens size', 0.01, 0.12, 0.04),
    R('zoom', 'Magnify', 1, 4, 1.8),
    C('tint', 'Lens tint', '#4aa3ff'),
    R('tintamt', 'Tint amount', 0, 1, 0.75),
    G('Look'),
    C('color', 'Line color', '#ffffff'),
    R('dim', 'Picture brightness', 0, 1.2, 1),
  ],
  render(c) {
    const s = c.state,
      P = c.P,
      W = c.out.w,
      H = c.out.h,
      ctx = canvasFor(c),
      { hands, live } = handsIn(c);
    ctx.clearRect(0, 0, W, H);
    ctx.lineWidth = Math.max(1, H / 700);
    ctx.font = `${Math.max(8, Math.round(H / 75))}px ui-monospace,Menlo,monospace`;
    const pts = hands.flat(),
      lw = ctx.lineWidth;
    // Before you press Start hand tracking there is no hand to mark, so the node draws a stand-in.
    // Drawn faint and dashed, with a line saying so: at full strength it was indistinguishable from
    // the real thing tracking badly, which is the worst of both.
    if (!live) {
      ctx.setLineDash([lw * 4, lw * 4]);
      ctx.globalAlpha = 0.45;
    }
    ctx.strokeStyle = rgba(P.color, P.alpha);
    if (P.bones)
      for (const hd of hands)
        for (const [a, b] of BONES) {
          ctx.beginPath();
          ctx.moveTo(hd[a].x * W, hd[a].y * H);
          ctx.lineTo(hd[b].x * W, hd[b].y * H);
          ctx.stroke();
        }
    // The web picks its endpoints from the joint count, not from the clock. It used to reroll them
    // about twice a second, which made a tracked hand look like flickering spaghetti.
    for (let k = 0; k < P.links && pts.length > 2; k++) {
      const a = pts[Math.floor(hash(k * 7.13 + 0.31) * pts.length)],
        b = pts[Math.floor(hash(k * 11.7 + 4.2) * pts.length)];
      ctx.beginPath();
      ctx.moveTo(a.x * W, a.y * H);
      ctx.lineTo(b.x * W, b.y * H);
      ctx.stroke();
    }
    const bs = P.box * H;
    for (const [hi, hd] of hands.entries()) {
      // How big the hand is on screen, so the boxes shrink and grow with it instead of pulsing on a
      // timer. Wrist to middle knuckle is the usual hand-scale measure and it survives rotation.
      const scale = Math.max(0.04, Math.hypot((hd[9].x - hd[0].x) * c.aspect, hd[9].y - hd[0].y)) / 0.22;
      for (let i = 0; i < Math.min(MARK_ORDER.length, P.boxes | 0); i++) {
        const j = MARK_ORDER[i],
          p = hd[j],
          sz = bs * scale * (TIPS.includes(j) ? 1.25 : j === 0 ? 1.5 : 0.85);
        ctx.strokeStyle = rgba(P.color, 0.9);
        ctx.lineWidth = lw;
        ctx.strokeRect(p.x * W - sz / 2, p.y * H - sz / 2, sz, sz);
        if (P.ids) {
          ctx.fillStyle = rgba(P.color, 0.85);
          // The joint's own number, which is what a tracker would actually report, and which stays
          // on that knuckle for as long as the hand is held. The old label was a random four-digit
          // number redrawn every two thirds of a second - an ID that changes is not an ID.
          const tag = (hands.length > 1 ? (hi === 0 ? 'L' : 'R') : '') + String(j).padStart(2, '0');
          ctx.fillText(tag, p.x * W + sz / 2 + 3, p.y * H - sz / 2);
        }
      }
    }
    const u = {},
      ps = P.psize,
      tips = hands[0];
    // Lenses stay on the same fingertips, thumb first. They used to rotate through the five tips on
    // a timer, so a perfectly still hand looked like the tracking kept losing and refinding it.
    for (let i = 0; i < 5; i++) {
      const on = i < (P.patches | 0) && tips;
      const p = on ? tips[TIPS[i]] : { x: 0, y: 0 };
      u['uP' + i] = [p.x, 1 - p.y, ps, on ? 1 : 0];
      if (on) {
        const w = ps * 2 * H;
        ctx.strokeStyle = rgba(P.color, 0.95);
        ctx.strokeRect(p.x * W - w / 2, p.y * H - w / 2, w, w);
      }
    }
    if (!live) {
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      // On its own plate: over a bright picture a bare line of white text is unreadable, and this is
      // the one thing on screen that has to be read.
      const msg = 'NO HAND · press Start hand tracking',
        fs = Math.max(10, Math.round(H / 54));
      ctx.font = `${fs}px ui-monospace,Menlo,monospace`;
      const tw = ctx.measureText(msg).width,
        px = W * 0.035,
        py = H * 0.035;
      ctx.fillStyle = 'rgba(8,9,13,.72)';
      ctx.fillRect(px, py, tw + fs, fs * 1.9);
      ctx.fillStyle = rgba(P.color, 0.95);
      ctx.fillText(msg, px + fs / 2, py + fs * 1.25);
    }
    s.tex = c.eng.upload(s.tex, s.cv);
    c.run('main', c.out, u, { uOv: s.tex });
  },
});

// ------------------------------------------------------------------ audio scope panel
add({
  type: 'scopepanel',
  label: 'Audio scope panel',
  cat: 'detect',
  inputs: 1,
  optionalInput: true,
  desc: 'A small instrument panel with a live spectrum and waveform, like the readout under a TouchDesigner visual. Uses the microphone if it is on, otherwise a built-in demo beat.',
  frags: {
    main:
      OV +
      `
void main(){ vec3 c=uHas.x>.5?T0(vUv):vec3(0.); vec4 ov=texture(uOv,vUv); c=c*(1.-ov.a*p_back)+ov.rgb; fragColor=vec4(c,1.); }`,
  },
  params: [
    R('px', 'Across', 0, 1, 0.5),
    R('py', 'Down', 0, 1, 0.82),
    R('pw', 'Width', 0.2, 1, 0.62),
    R('ph', 'Height', 0.05, 0.5, 0.16),
    B('mic', 'Use microphone', true),
    R('gain', 'Sensitivity', 0.2, 4, 1.3),
    C('color', 'Color', '#e8eef8'),
    R('back', 'Panel darkness', 0, 1, 0.55),
    B('labels', 'Labels', true),
  ],
  render(c) {
    const s = c.state,
      P = c.P,
      W = c.out.w,
      H = c.out.h,
      ctx = canvasFor(c),
      inp = c.app.inputs;
    if (due(c, 30) || s.dirty) {
      const a = inp.audio(!!P.mic, c.t),
        m = P.mic && inp.mic ? inp.mic : null,
        N = 96,
        spec = new Float32Array(N),
        wave = new Float32Array(160);
      if (m) {
        for (let i = 0; i < N; i++) spec[i] = m.f[Math.floor(Math.pow(i / N, 1.8) * 300)] / 255;
        for (let i = 0; i < 160; i++) wave[i] = (m.td[Math.floor((i / 160) * m.td.length)] - 128) / 128;
      } else {
        for (let i = 0; i < N; i++) {
          const f = i / N;
          spec[i] =
            a.bass * Math.exp(-((f - 0.08) ** 2) / 0.004) +
            a.mid * 0.7 * Math.exp(-((f - 0.35 - 0.05 * Math.sin(c.t)) ** 2) / 0.01) +
            a.high * 0.5 * Math.exp(-((f - 0.7) ** 2) / 0.02) +
            0.05 * hash(i + Math.floor(c.t * 20));
        }
        for (let i = 0; i < 160; i++) {
          const x = i / 160;
          wave[i] = Math.sin(x * 22 + c.t * 6) * (0.25 + a.level * 0.5) + Math.sin(x * 61 - c.t * 9) * a.high * 0.3;
        }
      }
      const pw = P.pw * W,
        ph = P.ph * H,
        x0 = Math.max(0, Math.min(W - pw, P.px * W - pw / 2)),
        y0 = Math.max(0, Math.min(H - ph, P.py * H - ph / 2)),
        col = o => rgba(P.color, o);
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = `rgba(0,0,0,${P.back})`;
      ctx.fillRect(x0, y0, pw, ph);
      ctx.lineWidth = Math.max(1, H / 800);
      ctx.strokeStyle = col(0.7);
      ctx.strokeRect(x0 + 0.5, y0 + 0.5, pw - 1, ph - 1);
      const top = y0 + ph * 0.08,
        mid = y0 + ph * 0.5,
        bot = y0 + ph * 0.86;
      ctx.beginPath();
      ctx.moveTo(x0, mid);
      for (let i = 0; i < N; i++) ctx.lineTo(x0 + ((i + 0.5) / N) * pw, mid - Math.min(1, spec[i] * P.gain) * (mid - top));
      ctx.lineTo(x0 + pw, mid);
      ctx.fillStyle = col(0.35);
      ctx.fill();
      ctx.strokeStyle = col(0.9);
      ctx.stroke();
      ctx.beginPath();
      for (let i = 0; i < 160; i++) {
        const x = x0 + (i / 159) * pw,
          y = (mid + bot) / 2 - wave[i] * P.gain * (bot - mid) * 0.5;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.strokeStyle = col(1);
      ctx.stroke();
      ctx.strokeStyle = col(0.25);
      ctx.beginPath();
      ctx.moveTo(x0, mid);
      ctx.lineTo(x0 + pw, mid);
      ctx.stroke();
      if (P.labels) {
        const fs = Math.max(7, Math.round(H / 95));
        ctx.font = `${fs}px ui-monospace,Menlo,monospace`;
        ctx.fillStyle = col(0.75);
        ctx.fillText('● ' + (m ? 'MIC' : 'DEMO'), x0 + 4, y0 + ph + fs + 3);
        ctx.fillText(a.level.toFixed(4), x0 + pw * 0.2, y0 + ph + fs + 3);
        ctx.fillText('BPM ' + (m ? '—' : '120'), x0 + pw * 0.62, y0 + ph + fs + 3);
        for (let i = 0; i <= 10; i++) {
          const x = x0 + (i / 10) * pw;
          ctx.fillRect(x, y0 + ph, 1, i % 5 ? 3 : 6);
        }
      }
      s.tex = c.eng.upload(s.tex, s.cv);
      s.dirty = false;
    }
    c.run('main', c.out, {}, { uOv: s.tex });
  },
});

// ------------------------------------------------------------------ light smear
add({
  type: 'smear',
  label: 'Light smear',
  cat: 'sim',
  inputs: 1,
  desc: 'Drags the colors into long soft streaks, like a long exposure or wet paint pulled across the glass. Each strip streaks a different length and the streaks slowly breathe.',
  params: [
    R('angle', 'Direction', 0, 360, 90, 1, '°'),
    B('both', 'Streak both ways', true),
    R('length', 'Streak length', 0.02, 1, 0.45),
    R('variety', 'Uneven streaks', 0, 1, 0.75),
    R('stripes', 'Streak width', 2, 80, 26),
    R('speed', 'Breathing', 0, 2, 0.25),
    R('soft', 'Softness', 0, 1, 0.5),
    R('glow', 'Glow', 0, 3, 0.9),
    R('amount', 'Amount', 0, 1, 0.8),
    R('keep', 'Keep the subject sharp', 0, 1, 0.35),
  ],
  frag: `
vec3 pic(vec2 uv){ return textureLod(uIn0,clamp(uv,0.,1.),0.).rgb; }
void main(){ float a=radians(p_angle); vec2 dir=vec2(cos(a),sin(a)); vec2 asp=vec2(uAspect,1.); float across=dot((vUv-.5)*asp,vec2(-dir.y,dir.x));
  float n=fbm(vec2(across*p_stripes,uTime*p_speed)); float len=p_length*mix(1.,n*1.8,p_variety); vec2 du=dir/asp*len;
  vec3 base=pic(vUv), acc=vec3(0.), mx=vec3(0.); float w=0.; float k0=1.+p_soft*3.;
  for(int i=1;i<=22;i++){ float f=float(i)/22.; float k=pow(1.-f,k0); vec3 s=pic(vUv-du*f); acc+=s*k; w+=k; mx=max(mx,s*k);
    if(p_both>.5){ vec3 s2=pic(vUv+du*f*.6); acc+=s2*k*.6; w+=k*.6; mx=max(mx,s2*k*.6); } }
  vec3 sm=mix(acc/max(w,1e-3),mx,.55)*p_glow; float keep=smoothstep(.15,.9,luma(base))*p_keep;
  vec3 c=mix(base,max(base*.7,sm),p_amount*(1.-keep)); fragColor=vec4(c,1.); }`,
});

// ------------------------------------------------------------------ glyph glow
add({
  type: 'glyphglow',
  label: 'Glyph glow',
  cat: 'glitch',
  inputs: 1,
  desc: 'Covers the bright parts and edges with tiny flickering code characters in the picture’s own colors, with a few red and blue ones mixed in, so the subject glows like data.',
  params: [
    R('rows', 'Character rows', 20, 220, 64, 1),
    S('where', 'Where', ['Bright parts', 'Edges', 'Both'], 2),
    R('thr', 'Threshold', 0, 1, 0.3),
    R('flicker', 'Flicker speed', 0, 20, 6),
    R('fill', 'Character fill', 0.2, 1, 0.7),
    R('accent', 'Accent characters', 0, 1, 0.25),
    C('c1', 'Accent 1', '#ff4d6d'),
    C('c2', 'Accent 2', '#4da3ff'),
    R('boost', 'Character brightness', 0.5, 4, 2),
    R('glow', 'Glow', 0, 2, 1),
    R('pic', 'Picture behind', 0, 1, 0.45),
  ],
  frag: `
void main(){ float rows=p_rows; vec2 cell=vec2(.62/(rows*uAspect)*1.,1./rows); vec2 id=floor(vUv/cell); vec2 f=fract(vUv/cell); vec2 cc=(id+.5)*cell;
  vec3 col=T0(cc); float l=luma(col); float e=abs(luma(T0(cc+vec2(cell.x,0.)))-luma(T0(cc-vec2(cell.x,0.))))+abs(luma(T0(cc+vec2(0.,cell.y)))-luma(T0(cc-vec2(0.,cell.y))));
  float score=p_where<.5?l:p_where<1.5?e*3.:max(l*.8,e*3.);
  float on=step(p_thr,score)*step(hash21(id*.73),p_fill);
  float h=hash21(id); float tick=floor(uTime*p_flicker*(.4+h)+h*10.);
  ivec2 px=ivec2(floor((f-vec2(.15,.12))/vec2(.7,.76)*vec2(3.,5.))); float bit=0.;
  if(px.x>=0&&px.x<3&&px.y>=0&&px.y<5){ int bits=int(hash21(id+tick*1.37)*32767.); bit=float((bits>>(px.y*3+px.x))&1); }
  float ah=hash21(id+91.); vec3 gc=col*p_boost; if(ah<p_accent*.5) gc=p_c1*(.6+l); else if(ah<p_accent) gc=p_c2*(.6+l);
  vec3 c=T0(vUv)*p_pic+gc*bit*on+gc*on*p_glow*.18; fragColor=vec4(c,1.); }`,
});

// ------------------------------------------------------------------ wind sway
add({
  type: 'sway',
  label: 'Wind sway',
  cat: 'sim',
  inputs: 1,
  desc: 'Bends the picture as if wind is blowing through it, pinned at the base like a tree or a plant, with gusts that come and go.',
  params: [
    R('amount', 'Bend', 0, 0.25, 0.1),
    R('speed', 'Speed', 0, 4, 1),
    R('curve', 'Stiff base', 0.5, 4, 2),
    R('ripple', 'Ripple', 0, 12, 3),
    R('gust', 'Gusts', 0, 1, 0.5),
    S('anchor', 'Pinned at', ['Bottom', 'Top', 'Left', 'Right'], 0),
  ],
  frag: `
void main(){ float h=p_anchor<.5?vUv.y:p_anchor<1.5?1.-vUv.y:p_anchor<2.5?vUv.x:1.-vUv.x;
  float w=pow(clamp(h,0.,1.),p_curve); float g=1.+p_gust*(fbm(vec2(uTime*.35,3.))-.5)*3.;
  float o=(sin(uTime*p_speed+h*p_ripple)*.7+sin(uTime*p_speed*1.7+h*p_ripple*1.9+1.)*.3)*p_amount*w*g;
  vec2 uv=vUv+(p_anchor<1.5?vec2(o/uAspect,0.):vec2(0.,o)); fragColor=vec4(textureLod(uIn0,mirr(uv),0.).rgb,1.); }`,
});

// ------------------------------------------------------------------ fire
add({
  type: 'fire',
  label: 'Fire',
  cat: 'sim',
  inputs: 1,
  optionalInput: true,
  desc: 'Sets the picture alight: flames rise from the bright parts, from one color you pick, or from the bottom of the frame, with flickering tongues and drifting embers.',
  params: [
    S('src', 'Burns from', ['Bright parts', 'A color I pick', 'Bottom edge', 'Everywhere'], 0),
    R('thr', 'Brightness needed', 0, 1, 0.42),
    C('pick', 'Color to burn', '#ffffff'),
    R('range', 'Color range', 0.05, 1, 0.3),
    R('height', 'Flame height', 0.03, 0.8, 0.4),
    R('turb', 'Turbulence', 0, 2, 1.1),
    R('speed', 'Speed', 0, 3, 1.2),
    R('heat', 'Intensity', 0, 3, 2.1),
    R('embers', 'Embers', 0, 1, 0.45),
    C('hot', 'Flame color', '#ff7a1a'),
    S('blend', 'Blend', ['Over the picture', 'Fire only'], 0),
  ],
  frag: `
float src(vec2 uv){ if(p_src>2.5) return .55; if(p_src>1.5) return smoothstep(.14,0.,uv.y); vec3 c=T0(clamp(uv,0.,1.)); if(p_src>.5) return 1.-smoothstep(p_range*.5,p_range,distance(c,p_pick)); return smoothstep(p_thr,p_thr+.15,luma(c)); }
void main(){ float t=uTime*p_speed; vec2 uv=vUv; float heat=0.;
  for(int i=0;i<14;i++){ float f=float(i)/13.; vec2 s=uv-vec2(0.,f*p_height); s.x+=(vnoise(vec2(s.x*7.,s.y*5.-t*2.))-.5)*.07*p_turb*f; heat+=src(s)*(1.-f*.85); }
  heat/=7.; float n=fbm(vec2(uv.x*9.,uv.y*4.-t*2.6)); heat*=.35+1.1*n; heat=clamp(heat*p_heat,0.,2.);
  vec3 fc=heat<.5?mix(vec3(0.),p_hot*vec3(.75,.25,.1),heat*2.):heat<1.?mix(p_hot*vec3(.75,.25,.1),p_hot,(heat-.5)*2.):mix(p_hot,vec3(1.,.95,.75),min(1.,heat-1.));
  vec2 eg=vec2(uv.x*70.,uv.y*70.-t*9.); float em=step(.988,hash21(floor(eg)))*smoothstep(.45,.0,length(fract(eg)-.5))*smoothstep(.1,.6,heat+src(uv-vec2(0.,.08)))*p_embers;
  fc+=vec3(1.,.6,.25)*em*2.;
  vec3 base=T0(uv); vec3 c=p_blend>.5?fc:base*(1.-clamp(heat,0.,1.)*.35)+fc; fragColor=vec4(c,1.); }`,
});
