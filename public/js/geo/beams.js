// Two things drawn over the solids of a 3D scene, as light rather than as surfaces: hair-thin lines growing out of
// objects (Line extrusion) and small numbers standing at points in space (Number labels). Both sit at their true
// depth, so anything solid in front of them hides them, and both are worked out on the graphics card from the
// copies they belong to: tens of thousands of lines cost the processor nothing.
import { setMat } from '../r3d.js';
import { colourOnly } from './volume.js';

// ---------------------------------------------------------------- shaders
const LINE_VERT = `#version 300 es
precision highp float; precision highp int;
layout(location=5) in vec4 iM0; layout(location=6) in vec4 iM1; layout(location=7) in vec4 iM2; layout(location=8) in vec4 iM3;
layout(location=9) in vec3 iC; layout(location=10) in float iG;
uniform mat4 uVP,uM; uniform vec3 uLo,uHi,uEye,uFwd,uAxes,uSrc,uTint,uDark; uniform vec2 uVPs; uniform vec4 uKin;
uniform float uPer,uLen,uVary,uWidth,uSeed,uPlanes,uShare,uLong,uInherit,uLift,uGlowK,uDots,uT,uRef,uOut,uSizeK;
out vec2 vQ; out float vD; out vec3 vC; out float vPx;
uint mixU(uint x){ x^=x>>16; x*=0x7feb352dU; x^=x>>15; x*=0x846ca68bU; x^=x>>16; return x; }
float rnd(uint a,uint b){ return float(mixU(a*1664525U+mixU(b+uint(uSeed)*7919U)))/4294967296.; }
float wave(float x,uint k){ float i=floor(x),f=x-i; f=f*f*(3.-2.*f); return mix(rnd(uint(int(i)+4096),k),rnd(uint(int(i)+4097),k),f); }
int pick3(vec3 w,float r){ r*=max(w.x+w.y+w.z,1e-4); return r<w.x?0:(r<w.x+w.y?1:2); }
void main(){
  int per=int(uPer), li=gl_InstanceID%per; uint ci=uint(gl_InstanceID/per), k=uint(li)+ci*97U;
  gl_Position=vec4(2.,2.,2.,1.); vQ=vec2(0.); vD=0.; vC=vec3(0.); vPx=1.;
  if(rnd(ci,1U)>=uShare) return;
  mat4 M=uM*mat4(iM0,iM1,iM2,iM3);
  vec3 L=vec3(length(M[0].xyz),length(M[1].xyz),length(M[2].xyz)); if(min(L.x,min(L.y,L.z))<1e-5) return;
  vec3 p; int ax; float sg,ln;
  if(rnd(ci,2U)<uPlanes){
    // an even comb of lines standing along one edge, all the same way: together they read as a sheet of light
    ax=pick3(uAxes,rnd(ci,3U)); int e=(ax+1+int(rnd(ci,4U)*2.))%3, o=3-ax-e; float f=(float(li)+.5)/uPer;
    p[e]=f; sg=rnd(ci,5U)<uOut?1.:-1.; p[ax]=sg>0.?1.:0.; p[o]=rnd(ci,6U)<.5?0.:1.;
    ln=.3+.7*wave(f*3.+uT*uKin.x*.6+rnd(ci,7U)*40.,ci);
    ln*=.35+.9*pow(rnd(ci,8U),1.5);
  } else {
    ax=pick3(uAxes,rnd(k,3U)); sg=rnd(k,5U)<uOut?1.:-1.;
    int s=pick3(uSrc,rnd(k,9U)); vec3 r=vec3(rnd(k,10U),rnd(k,11U),rnd(k,12U)), c=step(.5,r);
    if(s==0) p=c; else { int e=int(rnd(k,13U)*3.); vec3 q=c; q[e]=rnd(k,14U); if(s==2){ int e2=(e+1)%3; q[e2]=rnd(k,15U); } p=q; }
    if(s!=1||rnd(k,16U)<.5) p[ax]=sg>0.?1.:0.;
    ln=mix(1.,pow(rnd(k,17U),2.4),uVary);
  }
  if(rnd(k,18U)<uLong) ln*=3.5;
  // each line runs out and draws back at its own pace, either smoothly or in clicks
  float ph=uT*uKin.x*(.4+1.2*rnd(k,19U))+rnd(k,20U)*50., a=wave(ph,k), st=wave(floor(ph*2.)+smoothstep(0.,.25,fract(ph*2.)),k+7U);
  ln*=mix(1.,.15+1.1*mix(a,st,uKin.z),uKin.y)*(1.+iG*uKin.w);
  vec4 w0=M*vec4(mix(uLo,uHi,p),1.); vec3 dir=M[ax].xyz/L[ax]*sg;
  // a small part throws short, faint lines and a big one long ones, so a tiny copy of a thing looks like the thing
  float part=max(L.x*(uHi.x-uLo.x),max(L.y*(uHi.y-uLo.y),L.z*(uHi.z-uLo.z)))/uSizeK;
  ln*=uLen*clamp(part,.08,1.6); vec3 A=w0.xyz, Bp=A+dir*ln;
  vec4 ca=uVP*vec4(A,1.), cb=uVP*vec4(Bp,1.); float nr=.02; if(ca.w<nr&&cb.w<nr) return;
  float fa=0.,fb=1.; if(ca.w<nr){ fa=(nr-ca.w)/(cb.w-ca.w); ca=mix(ca,cb,fa); } else if(cb.w<nr){ fb=(nr-ca.w)/(cb.w-ca.w); cb=mix(ca,cb,fb); }
  vec2 sa=ca.xy/ca.w*uVPs*.5, sb=cb.xy/cb.w*uVPs*.5, d=sb-sa; float dl=length(d); vec2 t=dl>1e-3?d/dl:vec2(1.,0.), n=vec2(-t.y,t.x);
  int v=gl_VertexID; float e=(v==1||v==3)?1.:0., s=v>=2?1.:-1.; vec4 c=e>.5?cb:ca;
  float px=uWidth*uVPs.y/1080.*clamp(uRef/max(c.w,.05),.55,2.6), cov=min(px,1.); px=max(px,1.);
  float al=(.25+.75*rnd(k,21U))*clamp(part*1.4,.12,1.);
  if(uDots>.5){ px=max(uWidth*2.2*uVPs.y/1080.*clamp(uRef/max(ca.w,.05),.5,3.),1.5); c=ca; e=0.; vQ=vec2(e,s);
    c.xy+=(t*((v==1||v==3)?1.:-1.)+n*s)*px*2./uVPs*c.w; vQ=vec2((v==1||v==3)?1.:-1.,s); cov=1.; al=clamp(part*2.,.3,1.); }
  else { vQ=vec2(mix(fa,fb,e),s); c.xy+=n*s*(px*.5+.75)*2./uVPs*c.w; }
  vPx=px*.5+.75;
  float mx=max(iC.r,max(iC.g,iC.b)); vec3 own=mix(iC,iC/max(mx,1e-3),uLift); own=mix(uDark,own,smoothstep(.12,.3,mx));
  vC=mix(uTint,own,uInherit)*al*cov*(1.+iG*uGlowK);
  vD=dot((e>.5?Bp:A)-uEye,uFwd); if(ca.w<=nr*1.01||cb.w<=nr*1.01) vD=c.w;
  gl_Position=c;
}`;
const DEPTH = `uniform sampler2D uG; uniform float uFull,uPack,uDirect,uExpo; uniform vec2 uVPs;
void hide(float d,float slack){ if(uFull<.5) return; vec4 g=texelFetch(uG,ivec2(gl_FragCoord.xy),0); float s=uPack>.5?(g.r+g.g/255.)*48.:g.r; if(uPack>.5&&g.a<.5) return; if(d>s+slack) discard; }`;
const LINE_FRAG = `#version 300 es
precision highp float; in vec2 vQ; in float vD; in vec3 vC; in float vPx; uniform float uBright,uFade,uDots; out vec4 o; ${DEPTH}
void main(){ hide(vD,.004+vD*.0015); float a;
  if(uDots>.5) a=smoothstep(1.,.55,length(vQ));
  else a=clamp((1.-abs(vQ.y))*vPx,0.,1.)*pow(max(1.-vQ.x,0.),uFade);
  o=vec4(vC*a*uBright*(uDirect>.5?1.:uExpo),0.); }`;

// Each label is six squares: a mark at the point itself with a short leader, then five digits.
const CELLS = 14;
const TEXT_VERT = `#version 300 es
precision highp float; layout(location=5) in vec4 iP; layout(location=6) in vec4 iC;
uniform mat4 uVP; uniform vec3 uEye,uFwd; uniform vec2 uVPs; uniform float uSize,uRef,uDepthy,uMark; out vec2 vT; out float vD,vK; out vec3 vC;
void main(){
  int ch=gl_InstanceID%6; vec4 c=uVP*vec4(iP.xyz,1.); gl_Position=vec4(2.,2.,2.,1.); vT=vec2(0.); vD=0.; vK=0.; vC=vec3(0.);
  if(c.w<.03||iC.a<=0.) return;
  vec2 q=vec2(float(gl_VertexID&1),float(gl_VertexID>>1));
  float h=max(uSize*uVPs.y/1080.*mix(1.,clamp(uRef/c.w,.45,3.),uDepthy),uVPs.y/200.); vec2 at=floor((c.xy/c.w*.5+.5)*uVPs)+.5, w=vec2(h*.6,h);
  float cell; vec2 o;
  if(ch==0){ if(uMark<.5) return; o=(q-.5)*h*1.1; cell=12.; w=vec2(h*1.1); }
  else { float dg=mod(floor(iP.w/pow(10.,float(5-ch))+1e-3),10.); cell=dg; o=vec2(h*.95+float(ch-1)*w.x,h*.25)+q*w; }
  gl_Position=vec4(((at+o)/uVPs*2.-1.)*c.w,c.z,c.w);
  float x0=cell/${CELLS}., cw=(ch==0?1.:.6)/${CELLS}.; vT=vec2(x0+(ch==0?0.:.2/${CELLS}.)+q.x*cw,1.-q.y);
  vD=dot(iP.xyz-uEye,uFwd); vC=iC.rgb; vK=iC.a;
}`;
const TEXT_FRAG = `#version 300 es
precision highp float; in vec2 vT; in float vD,vK; in vec3 vC; uniform sampler2D uA; uniform float uBright; out vec4 o; ${DEPTH}
void main(){ hide(vD,.05); float a=texture(uA,vT).r; o=vec4(vC*a*vK*uBright*(uDirect>.5?1.:uExpo),0.); }`;

// the digits, drawn once with the device's own fixed-width face
const ATLAS = new WeakMap();
function atlas(gl) {
  let t = ATLAS.get(gl);
  if (t) return t;
  const S = 64,
    cv = document.createElement('canvas');
  cv.width = S * CELLS;
  cv.height = S;
  const x = cv.getContext('2d');
  x.fillStyle = '#000';
  x.fillRect(0, 0, cv.width, S);
  x.fillStyle = x.strokeStyle = '#fff';
  x.font = '500 58px ui-monospace, Menlo, "SF Mono", Consolas, "DejaVu Sans Mono", monospace';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  for (let i = 0; i < 10; i++) x.fillText(String(i), S * (i + 0.5), S * 0.54);
  // cell 12: a small open cross
  const cx = S * 12.5;
  x.lineWidth = 5;
  x.beginPath();
  for (const [a, b] of [
    [-26, -9],
    [9, 26],
  ]) {
    x.moveTo(cx + a, S / 2);
    x.lineTo(cx + b, S / 2);
    x.moveTo(cx, S / 2 + a);
    x.lineTo(cx, S / 2 + b);
  }
  x.stroke();
  t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  ATLAS.set(gl, t);
  return t;
}

export const BEAM = {
  per: 8,
  len: 0,
  vary: 1,
  width: 1,
  bright: 0.5,
  fade: 1,
  axes: [1, 1, 1],
  src: [1, 1, 1],
  planes: 0,
  share: 1,
  long: 0,
  seed: 0,
  dots: 1,
  out: 0.5,
  // the size of part that throws lines of the length asked for
  sizeK: 0.3,
  // pace, how much they run in and out, how clicky that is, how much further a glowing part throws its lines
  kin: [0, 0, 0, 0],
  inherit: 0,
  lift: 0,
  glowK: 0,
  tint: [1, 1, 1],
  dark: [0.3, 0.3, 0.4],
  t: 0,
};

// v: { VP, eye, fwd, dist, expo, tg, W, H, quick, out, inst(gl, array, slot) -> { b } }
export function drawBeams(e, items, v) {
  const gl = e.gl,
    lp = e.program('geo3d:beam', { vert: LINE_VERT, frag: LINE_FRAG }),
    tp = e.program('geo3d:label', { vert: TEXT_VERT, frag: TEXT_FRAG });
  if (!lp || !tp) return;
  gl.bindFramebuffer(gl.FRAMEBUFFER, v.quick ? (v.out.msActive ? v.out.ms.fbo : v.out.fbo) : colourOnly(gl, v.tg));
  gl.viewport(0, 0, v.W, v.H);
  gl.bindVertexArray(null);
  gl.disable(gl.CULL_FACE);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  gl.depthMask(false);
  if (v.quick) {
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
  } else gl.disable(gl.DEPTH_TEST);
  const common = {
    uEye: v.eye,
    uFwd: v.fwd,
    uVPs: [v.W, v.H],
    uFull: v.quick ? 0 : 1,
    uPack: v.tg?.pack ? 1 : 0,
    uDirect: v.quick ? 1 : 0,
    uExpo: v.expo ?? 1,
    uRef: v.dist,
  };
  const feed = (arr, slot, loc, size, stride, off, div) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, v.inst(gl, arr, slot).b);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off);
    gl.vertexAttribDivisor(loc, div);
  };
  const clear = () => {
    for (let k = 5; k <= 10; k++) (gl.vertexAttribDivisor(k, 0), gl.disableVertexAttribArray(k));
  };
  for (const it of items) {
    if (it.beam && it.inst?.length) {
      const b = { ...BEAM, ...it.beam },
        per = Math.max(1, Math.round(b.per)),
        n = it.inst.length / 16;
      gl.useProgram(lp.prog);
      setMat(e, lp, 'uVP', v.VP);
      setMat(e, lp, 'uM', it.xf);
      e.setUniforms(
        lp,
        {
          ...common,
          uLo: it.mesh.bounds.lo,
          uHi: it.mesh.bounds.hi,
          uAxes: b.axes,
          uSrc: b.src,
          uTint: b.tint,
          uDark: b.dark,
          uKin: b.kin,
          uPer: per,
          uLen: b.len,
          uVary: b.vary,
          uWidth: b.width,
          uSeed: b.seed,
          uPlanes: b.planes,
          uShare: b.share,
          uLong: b.long,
          uInherit: b.inherit,
          uLift: b.lift,
          uGlowK: b.glowK,
          uDots: b.dots,
          uT: b.t % 4000,
          uOut: b.out,
          uSizeK: b.sizeK,
          uBright: b.bright,
          uFade: b.fade,
        },
        { uG: v.tg ? v.tg.gb : e.black },
      );
      for (let k = 0; k < 4; k++) feed(it.inst, it.slot && it.slot + ':i', 5 + k, 4, 64, k * 16, per);
      if (it.icol) feed(it.icol, it.slot && it.slot + ':c', 9, 3, 0, 0, per);
      else gl.vertexAttrib3f(9, 1, 1, 1);
      if (it.iglow) feed(it.iglow, it.slot && it.slot + ':g', 10, 1, 0, 0, per);
      else gl.vertexAttrib1f(10, 0);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n * per);
      clear();
    } else if (it.labels?.n) {
      const L = it.labels;
      gl.useProgram(tp.prog);
      setMat(e, tp, 'uVP', v.VP);
      e.setUniforms(
        tp,
        { ...common, uSize: L.size, uDepthy: L.depthy ?? 0.5, uMark: L.mark ? 1 : 0, uBright: L.bright ?? 1 },
        { uG: v.tg ? v.tg.gb : e.black, uA: atlas(gl) },
      );
      feed(L.data, L.slot, 5, 4, 32, 0, 6);
      feed(L.data, L.slot, 6, 4, 32, 16, 6);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, L.n * 6);
      clear();
    }
  }
  gl.disable(gl.BLEND);
  gl.depthMask(true);
}
