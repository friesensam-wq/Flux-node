// Touch pack: nodes you play with your fingers on the output screen.
import { R, S, C, B, G, hexRGB as hx } from '../kit.js';
import { fingers, fingerUniforms, TOUCH_DECL } from '../touch.js';

export const FX6_NODES = [];
const add = d => FX6_NODES.push(d);

// ------------------------------------------------------------------ particles that run from your finger
const SIM = `#version 300 es
precision highp float; out vec4 o;
uniform sampler2D uS; uniform vec2 uG; uniform float uDt,uTime,uAspect,uMode,uRadius,uForce,uSwirl,uSpring,uDamp,uWander,uGrav,uVar,uBoom;
${TOUCH_DECL}
float h21(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
void main(){
  ivec2 ij=ivec2(gl_FragCoord.xy); vec4 s=texelFetch(uS,ij,0); vec2 off=s.xy, vel=s.zw; vec2 home=(vec2(ij)+.5)/uG; vec2 pos=home+off; vec2 asp=vec2(uAspect,1.);
  float mass=1.+(h21(vec2(ij))-.5)*uVar;
  vec2 acc=vec2(0.);
  for(int i=0;i<4;i++){ vec4 t=FT(i); if(t.z<.001) continue; vec2 dl=(pos-t.xy)*asp; float d=length(dl); vec2 dir=dl/max(d,1e-4); float fall=smoothstep(uRadius,0.,d); fall*=fall*(3.-2.*fall)+.0;
    float sgn=uMode<.5?1.:(uMode<1.5?-1.:(uMode<2.5?.2:1.)); vec2 perp=vec2(-dir.y,dir.x);
    acc+=(dir*sgn*uForce+perp*uSwirl*uForce)*fall*t.z/mass/asp;
    if(uMode>2.5&&t.w<.18) acc+=dir*uBoom*smoothstep(uRadius*2.2,0.,d)*t.z/mass/asp*(1.-t.w/.18); }
  float a=h21(vec2(ij)+3.1)*6.2831; acc+=vec2(cos(a+uTime*1.3),sin(a*1.7+uTime))*uWander*.35/asp; acc.y-=uGrav*.8;
  acc-=off*uSpring*6.; vel+=acc*uDt; vel*=exp(-uDamp*uDt); off+=vel*uDt;
  o=vec4(off,vel);
}`;
// Drawing: each particle is a tiny soft sprite added into a float buffer, so where thousands overlap they build
// up light the way real dense particles do. A finishing pass then tone-maps that light (no flat white
// blow-outs) and adds a soft glow. Brightness pushes particles forward in depth and a slow camera sway
// shows that depth, which is what makes a dense cloud read as 3D instead of flat confetti.
const PVERT = `#version 300 es
precision highp float;
uniform sampler2D uS,uC; uniform vec2 uG; uniform float uHasC,uSize,uPx,uBoost,uAspect,uTintMix,uGain,uSat,uDepth,uThick,uTime,uSway,uScatter,uDensK,uThr; uniform vec3 uTint;
out vec3 vCol; out float vSp;
vec3 hsv(vec3 c){vec4 K=vec4(1.,2./3.,1./3.,3.);vec3 p=abs(fract(c.xxx+K.xyz)*6.-K.www);return c.z*mix(K.xxx,clamp(p-K.xxx,0.,1.),c.y);}
float h21(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
void main(){
  int nx=int(uG.x); ivec2 ij=ivec2(gl_VertexID%nx,gl_VertexID/nx); vec4 s=texelFetch(uS,ij,0);
  vec2 jit=(vec2(h21(vec2(ij)),h21(vec2(ij)+7.3))-.5)*uScatter; vec2 home=(vec2(ij)+.5+jit)/uG; vec2 pos=home+s.xy;
  vec3 col=uHasC>.5?textureLod(uC,clamp(home,0.,1.),0.).rgb:hsv(vec3(home.x*.8+home.y*.3,.7,1.)); float l=dot(col,vec3(.299,.587,.114));
  gl_PointSize=0.; gl_Position=vec4(2.,2.,2.,1.); vCol=vec3(0.); vSp=0.;
  if(uHasC>.5&&l<uThr) return;
  float sp=length(s.zw*vec2(uAspect,1.)); vSp=sp;
  col=mix(vec3(l),col,uSat); col*=1.+sp*uBoost; col=mix(col,uTint,clamp(sp*uTintMix,0.,1.)); vCol=col*uGain*uDensK;
  // depth: brighter comes forward, plus a little thickness so it isn't a flat sheet
  float z=(l-.5)*uDepth+(h21(vec2(ij)+3.7)-.5)*uThick; vec2 cam=vec2(sin(uTime*.31),sin(uTime*.23+1.))*uSway;
  vec2 sc=(pos-.5)*(1.+z*.18)+.5+cam*z*vec2(1./uAspect,1.)*.12;
  gl_Position=vec4(sc*2.-1.,0.,1.); gl_PointSize=max(1.,uSize*uPx*(1.+z*.25));
}`;
const PFRAG = `#version 300 es
precision highp float; in vec3 vCol; in float vSp; out vec4 o; uniform float uShape;
void main(){ vec2 q=gl_PointCoord-.5; float d=uShape<1.5?length(q)*2.:max(abs(q.x),abs(q.y))*2.;
  float a=uShape<.5?exp(-d*d*4.5)+exp(-d*2.5)*.12:(uShape<1.5?1.-smoothstep(.7,1.,d):1.-smoothstep(.85,1.,d)); if(a<.003) discard; o=vec4(vCol*a,a); }`;

add({
  type: 'touchdust',
  label: 'Touch particles',
  cat: 'fx',
  inputs: 1,
  optionalInput: true,
  depth: false,
  inputNames: ['picture to build from'],
  desc: 'Your picture made of thousands of particles. Put a finger on the output and they run away, spiral, get pulled in or explode, then drift back home. Works with several fingers. With no finger, a ghost finger roams so you can see it alive.',
  params: [
    G('Particles'),
    R('detail', 'Particle count (columns)', 40, 900, 420, 1),
    R('size', 'Particle size', 0.3, 4, 1.6),
    S('shape', 'Shape', ['Soft glow', 'Hard dot', 'Square'], 0),
    R('scatter', 'Break up the grid', 0, 1, 0.9),
    R('thr', 'Drop dark parts', 0, 0.6, 0.08),
    G('Finger'),
    S('mode', 'Particles', ['Run away', 'Get pulled in', 'Swirl around', 'Explode on touch'], 0),
    R('radius', 'Finger reach', 0.05, 0.7, 0.24),
    R('force', 'Push strength', 0.2, 6, 2.2),
    R('swirl', 'Swirl', -2, 2, 0.2),
    R('boom', 'Explosion kick', 0, 12, 5),
    B('ghost', 'Roaming ghost finger when idle', true),
    G('Motion'),
    R('spring', 'Come back home', 0, 3, 0.45),
    R('damp', 'Friction', 0.3, 8, 2.4),
    R('wander', 'Idle drift', 0, 3, 0.4),
    R('grav', 'Gravity', -1, 1, 0),
    R('var', 'Weight variety', 0, 1.5, 0.6),
    G('3D'),
    R('depth', 'Depth from brightness', 0, 3, 1.1),
    R('thick', 'Cloud thickness', 0, 2, 0.5),
    R('sway', 'Camera sway', 0, 2, 0.6),
    G('Look'),
    R('expo', 'Exposure', 0.2, 4, 1.05),
    R('glow', 'Glow', 0, 2, 0.6),
    R('sat', 'Color richness', 0, 2, 1.25),
    R('boost', 'Glow when moving', 0, 8, 1.5),
    C('tint', 'Speed color', '#7fe8ff'),
    R('tintmix', 'Speed color amount', 0, 3, 0.3),
    R('picbg', 'Picture behind the particles', 0, 1, 0),
    C('bg', 'Background', '#04050a'),
    R('gain', 'Brightness', 0.4, 3, 1),
  ],
  frags: {
    fin: `uniform sampler2D uAcc;
vec3 A(vec2 o){ return texture(uAcc,vUv+o).rgb; }
void main(){ vec2 px=1./uRes; vec3 a=A(vec2(0.))*p_expo; vec3 g=vec3(0.);
  for(int i=0;i<12;i++){ float an=float(i)*.5236; for(int r=1;r<=3;r++){ g+=A(vec2(cos(an),sin(an))*px*float(r*r)*2.5)/float(r); } }
  g*=p_expo*p_glow/16.; vec3 c=vec3(1.)-exp(-(a+g)); vec3 pic=uHas.x>.5?T0(vUv):vec3(0.);
  fragColor=vec4(p_bg+pic*p_picbg+c,1.); }`,
  },
  render(c) {
    const e = c.eng,
      gl = e.gl,
      P = c.P,
      s = c.state,
      out = c.out;
    const nx = Math.round(P.detail),
      ny = Math.max(2, Math.round(nx / c.aspect));
    if (s.nx !== nx || s.ny !== ny) {
      if (s.A) {
        e.free(s.A);
        e.free(s.B);
      }
      s.A = e.rt(nx, ny);
      s.B = e.rt(nx, ny);
      s.nx = nx;
      s.ny = ny;
      s.cur = 0;
      for (const r of [s.A, s.B]) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, r.fbo);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
    }
    const fs = fingers(c.app, c.t, P.ghost);
    if (s.lastT !== c.t) {
      const dt = Math.min(0.05, Math.max(0.001, s.lastT === undefined ? 0.016 : c.t - s.lastT));
      s.lastT = c.t;
      const src = s.cur ? s.B : s.A,
        dst = s.cur ? s.A : s.B;
      e.pass(
        'tdust:sim',
        SIM,
        dst,
        {
          uG: [nx, ny],
          uDt: dt,
          uTime: c.t,
          uAspect: c.aspect,
          uMode: P.mode,
          uRadius: P.radius,
          uForce: P.force,
          uSwirl: P.swirl,
          uSpring: P.spring,
          uDamp: P.damp,
          uWander: P.wander,
          uGrav: P.grav,
          uVar: P.var,
          uBoom: P.boom,
          ...fingerUniforms(fs, f => 1),
        },
        { uS: src.tex },
      );
      s.cur = s.cur ? 0 : 1;
    }
    const pm = e.program('tdust:draw2', { vert: PVERT, frag: PFRAG });
    if (!pm) return;
    if (!s.acc || s.acc.w !== out.w || s.acc.h !== out.h) {
      if (s.acc) e.free(s.acc);
      s.acc = e.rt(out.w, out.h);
    }
    gl.useProgram(pm.prog);
    gl.bindFramebuffer(gl.FRAMEBUFFER, s.acc.fbo);
    gl.viewport(0, 0, out.w, out.h);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    // keep the overall brightness about the same whatever the particle count and size
    const cell = out.h / ny,
      spr = Math.max(1, cell * P.size),
      densK = Math.min(1.5, (cell * cell) / (spr * spr * 0.55));
    e.setUniforms(
      pm,
      {
        uG: [nx, ny],
        uHasC: c.ins[0] ? 1 : 0,
        uSize: spr,
        uPx: 1,
        uSat: P.sat,
        uDepth: P.depth,
        uThick: P.thick,
        uTime: c.t,
        uSway: P.sway,
        uScatter: P.scatter,
        uDensK: densK,
        uThr: P.thr,
        uBoost: P.boost,
        uAspect: c.aspect,
        uTintMix: P.tintmix,
        uGain: P.gain,
        uTint: hx(P.tint),
        uShape: P.shape,
      },
      { uS: (s.cur ? s.B : s.A).tex, uC: c.ins[0]?.tex },
    );
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.disable(gl.DEPTH_TEST);
    gl.drawArrays(gl.POINTS, 0, nx * ny);
    gl.disable(gl.BLEND);
    c.run('fin', out, {}, { uAcc: s.acc.tex });
  },
  dispose(st, e) {
    if (st.acc) {
      e.free(st.acc);
      st.acc = null;
    }
    if (st.A) {
      e.free(st.A);
      e.free(st.B);
      st.A = st.B = null;
    }
  },
});

// ------------------------------------------------------------------ move the whole picture with your fingers
add({
  type: 'touchmove',
  label: 'Touch move',
  cat: 'fx',
  inputs: 1,
  desc: 'Drag the final picture around with your finger, pinch with two fingers to zoom, twist to rotate. Put it just before Output to steer your whole effect by hand.',
  params: [
    S('mode', 'One finger', ['Picture follows finger', 'Drag the picture', 'Tilt toward finger'], 1),
    R('reach', 'How far it moves', 0.2, 2, 1),
    B('pinch', 'Pinch to zoom', true),
    B('twist', 'Twist to rotate', true),
    R('minz', 'Zoom limit in', 1, 6, 4),
    S('release', 'When you let go', ['Slide to a stop', 'Stay put', 'Spring back to center'], 0),
    R('smooth', 'Smoothness', 0, 0.95, 0.55),
    R('fric', 'Slide friction', 0.5, 8, 2.2),
    S('edge', 'Edges', ['Mirror', 'Repeat', 'Stretch', 'Black'], 0),
    R('tilt', 'Tilt amount', 0, 1, 0.5),
  ],
  frag: `
uniform vec2 uOff; uniform float uZ,uR,uTx,uTy;
void main(){
  vec2 asp=vec2(uAspect,1.); vec2 p=(vUv-.5)*asp; p=rot(-uR)*p; p/=uZ; vec2 uv=p/asp+.5-uOff;
  if(abs(uTx)+abs(uTy)>0.){ vec2 q=vUv-.5; float k=1.+q.x*uTx*.6+q.y*uTy*.6; uv=(uv-.5)/k+.5; }
  vec3 c; if(p_edge<.5) c=texture(uIn0,mirr(uv)).rgb; else if(p_edge<1.5) c=texture(uIn0,fract(uv)).rgb; else if(p_edge<2.5) c=texture(uIn0,clamp(uv,0.,1.)).rgb; else c=(uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.)?vec3(0.):texture(uIn0,uv).rgb;
  fragColor=vec4(c,1.);
}`,
  render(c) {
    const s = c.state,
      P = c.P;
    const fs = fingers(c.app, c.t, false).filter(f => f.real);
    if (!s.init) {
      s.init = 1;
      s.off = [0, 0];
      s.vel = [0, 0];
      s.z = 1;
      s.r = 0;
      s.tz = 1;
      s.tr = 0;
      s.last = c.t;
      s.prev = null;
    }
    const dt = Math.min(0.05, Math.max(0.001, c.t - s.last));
    if (c.t !== s.last) s.last = c.t;
    const tcn = c.app?.inputs?.touch;
    const real = tcn ? tcn.pts.length : 0;
    const k = 1 - P.smooth * 0.92;
    if (real >= 1) {
      const f = fs[0];
      const cx = real >= 2 ? (fs[0].x + fs[1].x) / 2 : f.x,
        cy = real >= 2 ? (fs[0].y + fs[1].y) / 2 : f.y;
      if (P.mode < 0.5 || P.mode > 1.5) {
        const tx = (cx - 0.5) * P.reach * 0.8,
          ty = (cy - 0.5) * P.reach * 0.8;
        s.off[0] +=
          (-tx * (P.mode > 1.5 ? 0 : 1) +
            (P.mode < 0.5 ? 0 : 0) -
            s.off[0] * (P.mode > 1.5 ? 1 : 0) -
            (P.mode < 0.5 ? s.off[0] + tx * 0 : 0)) *
          0;
        if (P.mode < 0.5) {
          s.off[0] += (tx - s.off[0]) * k;
          s.off[1] += (ty - s.off[1]) * k;
        }
        s.tiltx = (cx - 0.5) * 2 * P.tilt;
        s.tilty = (cy - 0.5) * 2 * P.tilt;
      } else if (s.prev) {
        const dx = (cx - s.prev.x) * P.reach,
          dy = (cy - s.prev.y) * P.reach;
        s.off[0] += dx;
        s.off[1] += dy;
        s.vel = [(dx / dt) * 0.9 + s.vel[0] * 0.1, (dy / dt) * 0.9 + s.vel[1] * 0.1];
      }
      s.prev = { x: cx, y: cy };
      if (real >= 2) {
        const a = Math.atan2(fs[1].y - fs[0].y, (fs[1].x - fs[0].x) * c.aspect),
          d = Math.hypot((fs[1].x - fs[0].x) * c.aspect, fs[1].y - fs[0].y);
        if (s.pd) {
          if (P.pinch) s.tz = Math.min(P.minz, Math.max(0.35, s.tz * (d / s.pd)));
          if (P.twist) {
            let da = a - s.pa;
            if (da > Math.PI) da -= 2 * Math.PI;
            if (da < -Math.PI) da += 2 * Math.PI;
            s.tr += da;
          }
        }
        s.pd = d;
        s.pa = a;
      } else {
        s.pd = 0;
      }
    } else {
      s.prev = null;
      s.pd = 0;
      if (P.release < 0.5) {
        s.off[0] += s.vel[0] * dt;
        s.off[1] += s.vel[1] * dt;
        const f = Math.exp(-P.fric * dt);
        s.vel[0] *= f;
        s.vel[1] *= f;
      } else if (P.release > 1.5) {
        const q = 1 - Math.exp(-4 * dt);
        s.off[0] -= s.off[0] * q;
        s.off[1] -= s.off[1] * q;
        s.tz += (1 - s.tz) * q;
        s.tr -= s.tr * q;
      }
      if (P.mode > 1.5) {
        s.tiltx = (s.tiltx || 0) * 0.9;
        s.tilty = (s.tilty || 0) * 0.9;
      } else {
        s.vel = P.release < 0.5 ? s.vel : [0, 0];
      }
    }
    s.z += (s.tz - s.z) * (1 - Math.exp(-14 * dt));
    s.r += (s.tr - s.r) * (1 - Math.exp(-14 * dt));
    s.off[0] = Math.max(-2, Math.min(2, s.off[0]));
    s.off[1] = Math.max(-2, Math.min(2, s.off[1]));
    c.run('main', c.out, {
      uOff: [s.off[0], s.off[1]],
      uZ: s.z,
      uR: s.r,
      uTx: P.mode > 1.5 ? s.tiltx || 0 : 0,
      uTy: P.mode > 1.5 ? s.tilty || 0 : 0,
    });
  },
});

// ------------------------------------------------------------------ warp the picture around your finger
add({
  type: 'touchwarp',
  label: 'Touch warp',
  cat: 'fx',
  inputs: 1,
  desc: 'Your finger bends the picture: it can bulge, pinch, swirl, melt away from you, or send a shockwave ripple out when you touch. Works with up to four fingers.',
  params: [
    S('mode', 'Effect', ['Bulge', 'Pinch', 'Swirl', 'Push away', 'Shockwave ripple', 'Color split'], 3),
    R('radius', 'Reach', 0.05, 0.8, 0.28),
    R('amt', 'Strength', 0, 2, 1),
    R('ease', 'Fade in and out', 0.05, 1, 0.35),
    R('rings', 'Ripple rings', 1, 10, 4, 1),
    R('speed', 'Ripple speed', 0.2, 3, 1.1),
    B('ghost', 'Roaming ghost finger when idle', true),
  ],
  frag: `
${TOUCH_DECL}
void main(){
  vec2 asp=vec2(uAspect,1.); vec2 uv=vUv; vec2 sh=vec2(0.); float aberr=0.;
  for(int i=0;i<4;i++){ vec4 t=FT(i); if(t.z<.001) continue; vec2 dl=(vUv-t.xy)*asp; float d=length(dl); float r=p_radius; float f=smoothstep(r,0.,d); vec2 dir=dl/max(d,1e-4);
    if(p_mode<.5) sh-=dir/asp*f*f*p_amt*r*.8*t.z*(1.);
    else if(p_mode<1.5) sh+=dir/asp*f*f*p_amt*r*.8*t.z;
    else if(p_mode<2.5){ float a=f*f*p_amt*3.*t.z; vec2 q=rot(a)*dl; sh+=(q-dl)/asp; }
    else if(p_mode<3.5) sh-=dir/asp*f*p_amt*r*.9*t.z*(1.+.3*sin(d*40.-uTime*6.));
    else if(p_mode<4.5){ float age=min(t.w,6.); float rr=age*p_speed*.35; float w=exp(-pow((d-rr)*18./(r*3.),2.))*exp(-age*.7)*sin((d-rr)*p_rings*14.)*step(.0,rr+.001); sh+=dir/asp*w*p_amt*.05*t.z; }
    else aberr+=f*p_amt*t.z*.03; }
  vec3 c; if(p_mode>4.5){ c.r=T0(uv+sh+vec2(aberr,0.)).r; c.g=T0(uv+sh).g; c.b=T0(uv+sh-vec2(aberr,0.)).b; } else c=T0(uv+sh);
  fragColor=vec4(c,1.);
}`,
  render(c) {
    const s = c.state,
      P = c.P;
    const fs = fingers(c.app, c.t, P.ghost);
    if (!s.k) s.k = [0, 0, 0, 0];
    if (s.last === undefined) s.last = c.t;
    const dt = Math.min(0.05, Math.max(0, c.t - s.last));
    s.last = c.t;
    const kk = 1 - Math.exp(-dt / Math.max(0.02, P.ease * 0.4));
    for (let i = 0; i < 4; i++) s.k[i] += ((fs[i] ? 1 : 0) - s.k[i]) * kk;
    const keep = fs.map((f, i) => f);
    const u = fingerUniforms(fs, (f, i) => s.k[i]);
    for (let i = fs.length; i < 4; i++) u['uT' + i] = [0.5, 0.5, s.k[i] > 0.01 ? s.k[i] : 0, 99];
    c.run('main', c.out, u);
  },
});

const PRE = {
  touchdust: [
    { n: 'Scatter', p: { mode: 0 } },
    { n: 'Magnet', p: { mode: 1, force: 3 } },
    { n: 'Whirlpool', p: { mode: 2, swirl: 1.2 } },
    { n: 'Bomb', p: { mode: 3, spring: 0.25 } },
    { n: 'Dust storm', p: { detail: 600, size: 1.2, wander: 2, spring: 0.15 } },
    { n: 'Fine 3D cloud', p: { detail: 800, size: 1.1, depth: 1.8, thick: 0.9, sway: 1, glow: 0.8, expo: 1.6 } },
  ],
  touchmove: [
    { n: 'Drag & pinch', p: { mode: 1 } },
    { n: 'Joystick', p: { mode: 0, release: 2 } },
    { n: '3D tilt', p: { mode: 2, release: 2 } },
  ],
  touchwarp: [
    { n: 'Push', p: { mode: 3 } },
    { n: 'Water drops', p: { mode: 4 } },
    { n: 'Black hole', p: { mode: 2, amt: 1.6 } },
    { n: 'Fish-eye', p: { mode: 0 } },
  ],
};
for (const d of FX6_NODES) if (PRE[d.type]) d.presets = PRE[d.type];
