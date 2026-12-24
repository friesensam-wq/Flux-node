// Blobs: particles drawn as drops of one liquid. Each particle is a soft ball; where balls crowd together they
// fuse into a single smooth surface, which is then lit like a real object (metal, glass, jelly, clay...).
//
// How: every ball is added into two half-size pictures that hold, per pixel, how much liquid is there, which way
// its surface leans, how near it is and its colour. The nearest balls count most, so the front of the liquid wins
// without a hard edge between balls. A second pass at full size cuts the liquid's outline and does the lighting.
import { R, S, C, B, G, W, hexRGB } from '../kit.js';
import { popDef } from './common.js';
import { inStream, ownRT, viewFrom, disposePop, CAM_GLSL_EXPORT } from './core.js';
import { VIEW, BG_PARAMS } from './shade-render.js';
import { LIT, MATERIALS } from '../lit.js';

const VERT = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D sP, sV, sC, sA; uniform float uAspect, uSize, uVary, uShrink, uKeep, uGrow, uTime; uniform vec3 uOne; uniform float uMode;
${CAM_GLSL_EXPORT}
out vec2 vQ; out vec3 vCol; out float vZ, vR;
float h1(float p){ p=fract(p*.1031); p*=p+33.33; p*=p+p; return fract(p); }
void main(){
  int i=gl_InstanceID; ivec2 ij=ivec2(i%256,i/256); vec4 P=texelFetch(sP,ij,0), V=texelFetch(sV,ij,0);
  gl_Position=vec4(2.,2.,2.,1.); vQ=vec2(0.); vCol=vec3(0.); vZ=0.; vR=0.;
  if(!(V.w>0.&&P.w<V.w)||h1(float(i)+.5)>uKeep) return;
  vec4 Cc=texelFetch(sC,ij,0), A=texelFetch(sA,ij,0); if(Cc.a<.04) return;
  float sd=fract(A.x), lf=P.w/V.w, s=(A.w>0.?A.w:1.)*mix(1.,.35+1.5*h1(sd*41.7+3.),uVary);
  s*=smoothstep(0.,max(uGrow,1e-3),lf)*(uShrink>0.?smoothstep(1.,1.-uShrink,lf):1.);
  float r=uSize*s; if(r<.002) return;
  float k; vec4 cp=project(P.xyz,k); if(cp.w<0.||k>4.) return;
  int v=gl_VertexID; vec2 q=vec2(v==1||v==2||v==4?1.:-1., v==2||v==4||v==5?1.:-1.);
  vec3 vv=rotv(P.xyz)*uZoom; r*=uZoom;
  gl_Position=vec4(cp.xy+q*r*k/vec2(uAspect,1.),0.,1.); vQ=q; vZ=vv.z; vR=r; vCol=pow(max(uMode<.5?Cc.rgb:uOne,0.),vec3(2.2)); }`;
const FRAG = `#version 300 es
precision highp float; in vec2 vQ; in vec3 vCol; in float vZ, vR; uniform float uSharp;
layout(location=0) out vec4 oA; layout(location=1) out vec4 oB;
void main(){ float d=dot(vQ,vQ); if(d>1.) discard; float w=(1.-d)*(1.-d), z=vZ+vR*sqrt(1.-d*.92);
  float W=w*exp(uSharp*(clamp(z,-1.4,1.6)-.6)); oA=vec4(vQ*W,z*W,W); oB=vec4(vCol*W,w); }`;
const LOOK = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o;
uniform sampler2D uA, uB, uBg; uniform vec2 uRes; uniform float uAspect, uThr, uHasBg, uDim, uMat, uGloss, uRefl, uAmb, uShadow, uDrop, uPicEnv, uBend;
uniform vec3 uKey, uKC, uFC, uBgc;
${LIT}
vec2 mir(vec2 u){ return 1.-abs(1.-mod(u,2.)); }
vec3 back(vec2 uv){ return pow(max(uHasBg>.5?texture(uBg,mir(uv)).rgb*uDim:uBgc,0.),vec3(2.2)); }
float zAt(vec2 uv,out float f){ vec4 a=texture(uA,uv); f=texture(uB,uv).a; return a.w>1e-7?a.z/a.w:-9.; }
void main(){
  vec4 a=texture(uA,vUv), b=texture(uB,vUv); float f=b.a, w=max(fwidth(f),1e-4)*.75, cov=smoothstep(uThr-w,uThr+w,f);
  vec3 bg=back(vUv);
  // the shadow the liquid throws on what is behind it
  if(uDrop>0.){ float s=0.; for(int i=0;i<12;i++){ float t=float(i)*2.39996, r=sqrt((float(i)+.5)/12.)*.045; s+=smoothstep(uThr*.35,uThr*1.6,texture(uB,vUv+(uKey.xy*.05+vec2(cos(t),sin(t))*r)/vec2(uAspect,1.)).a); } bg*=1.-uDrop*s/12.*.85; }
  if(cov<=0.||a.w<=0.){ o=vec4(pow(max(bg,0.),vec3(1./2.2)),1.); return; }
  // which way the surface leans: the average lean of the balls here, and fully side-on at the outline
  vec2 m=a.xy/a.w; float l=length(m), edge=clamp(uThr/max(f,uThr),0.,1.), g=pow(edge,2.2);
  vec2 e=vec2(1.5)/uRes, gr=vec2(texture(uB,vUv+vec2(e.x,0.)).a-texture(uB,vUv-vec2(e.x,0.)).a,texture(uB,vUv+vec2(0.,e.y)).a-texture(uB,vUv-vec2(0.,e.y)).a);
  vec2 dir=length(gr)>1e-6?-normalize(gr):vec2(0.); vec2 nx=mix(m*.92,dir*.985,g*g); float q=dot(nx,nx); if(q>.985) nx*=sqrt(.985/q);
  vec3 n=normalize(vec3(nx,sqrt(max(1.-dot(nx,nx),.015))));
  vec3 base=b.rgb/a.w; float z=a.z/a.w, sh=1., oc=0., ff;
  if(uShadow>0.){ vec2 st=uKey.xy/vec2(uAspect,1.)*.022; float hit=0.; for(int i=1;i<=14;i++){ float t=float(i); float z2=zAt(vUv+st*t,ff); if(ff>uThr) hit=max(hit,smoothstep(.02,.16,z2-(z+uKey.z*.022*t))*(1.-t/17.)); } sh=1.-hit*uShadow; }
  for(int i=0;i<8;i++){ float t=float(i)*.7854+.3; float z2=zAt(vUv+vec2(cos(t),sin(t))*.028/vec2(uAspect,1.),ff); if(ff>uThr) oc+=clamp((z2-z-.01)*4.,0.,1.); }
  float ao=1.-oc/8.*.75, thick=clamp((f-uThr)*.45,0.,1.);
  vec3 E=vec3(0.,0.,1.), r=reflect(-E,n), top=mix(uBgc,vec3(.5,.56,.66),.35), sky=pow(top,vec3(2.2)), ref=studio(r,uKey,uKC,uFC,sky*1.4,sky*.12);
  if(uPicEnv>.5&&uHasBg>.5) ref=ref*.4+pow(texture(uBg,mir(vUv*.4+.3+r.xy*.45)).rgb,vec3(2.2))*1.2;
  int mt=int(uMat+.5); vec3 thru=back(vUv-n.xy*uBend*.16*(1.-n.z*.5))+(mt==2?studio(vec3(-n.xy,-.4),uKey,uKC,uFC,vec3(0.),vec3(0.))*.25:vec3(0.));
  vec3 c=material(mt,n,E,uKey,base,uKC,uFC,sky,ref,thru,sh,ao,uGloss,uRefl,uAmb,thick);
  o=vec4(mix(pow(max(bg,0.),vec3(1./2.2)),litOut(c),cov),1.); }`;

function field(c, w, h) {
  const st = c.state,
    gl = c.eng.gl,
    a = ownRT(c, 'blobA', w, h),
    b = ownRT(c, 'blobB', w, h);
  if (st.fieldTex !== a.tex || !st.field) {
    if (!st.field) st.field = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, st.field);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, a.tex, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, b.tex, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    st.fieldTex = a.tex;
  }
  return { a, b, fbo: st.field };
}

export const BLOB_NODES = [
  popDef({
    type: 'popblobs',
    label: 'Blobs',
    cat: 'poprender',
    inputs: 2,
    inputNames: ['particles', 'picture behind (optional)'],
    drawsOwn: true,
    desc: 'Turns particles into liquid. Each one is a soft drop, and drops that touch run together into one smooth, lit surface: liquid metal, glass, jelly, clay or an oil slick, with shadows and reflections. Best with a few hundred to a few thousand particles. Make the drops bigger, or turn up How much they melt, and the crowd closes up into one mass.',
    presets: [
      { n: 'Liquid metal', p: {} },
      {
        n: 'Lava',
        p: { mat: 3, cmode: 1, col: '#ff5a1f', size: 0.22, melt: 0.75, fat: 0.6, kc: '#ffe0b8', fc: '#ff3d6e', bg: 2, bgc: '#1a0512' },
      },
      {
        n: 'Glass drops',
        p: { mat: 2, cmode: 1, col: '#bfeaff', size: 0.15, melt: 0.35, vary: 0.8, bg: 2, bgc: '#7c97b8', drop: 0.5, refl: 0.9 },
      },
      { n: 'Clay', p: { mat: 4, cmode: 0, size: 0.17, melt: 0.3, vary: 0.6, bg: 2, bgc: '#d9c4ae', drop: 0.55, amb: 0.45, fc: '#ffc9a8' } },
      {
        n: 'Slime',
        p: { mat: 3, cmode: 1, col: '#7dff3a', size: 0.2, melt: 0.85, fat: 0.65, gloss: 0.85, fc: '#3affc0', bg: 2, bgc: '#07180e' },
      },
      { n: 'Oil slick', p: { mat: 5, cmode: 0, size: 0.18, melt: 0.6, bg: 2, bgc: '#0b0716' } },
      { n: 'Sweets', p: { mat: 0, cmode: 0, size: 0.13, melt: 0.1, vary: 0.4, bg: 2, bgc: '#ffd9e6', drop: 0.5, amb: 0.45 } },
    ],
    params: [
      G('Blobs'),
      R('size', 'Drop size', 0.02, 0.6, 0.11),
      R('vary', 'Mix of sizes', 0, 1, 0.5),
      R('melt', 'How much they melt', 0, 1, 0.45),
      R('fat', 'Thin ↔ fat', 0, 1, 0.45),
      R('grow', 'Swell up when born (share of life)', 0, 1, 0.12),
      R('shrink', 'Shrink away at the end (share of life)', 0, 1, 0.3),
      R('most', 'Most drops drawn', 50, 20000, 900, 50),
      G('Surface'),
      S('mat', 'Made of', MATERIALS, 1),
      S('cmode', 'Colour from', ['The particles', 'One colour'], 1),
      W(C('col', 'Colour', '#e6ebf2'), { cmode: [1] }),
      R('gloss', 'Polish', 0, 1, 0.7),
      R('refl', 'Reflections', 0, 1.5, 0.75),
      R('bend', 'Glass: how much it bends the picture', 0, 2, 1),
      B('penv', 'Reflect the picture behind', true),
      G('Light'),
      R('laz', 'Light: left / right', -90, 90, 40, 1, '°'),
      R('lel', 'Light: height', -60, 85, 50, 1, '°'),
      C('kc', 'Light colour', '#fff4e6'),
      R('kb', 'Light strength', 0, 3, 1.15),
      C('fc', 'Second light colour', '#6fa8ff'),
      R('fb', 'Second light strength', 0, 3, 0.9),
      R('amb', 'Light from all round', 0, 1, 0.25),
      R('shadow', 'Shadows on each other', 0, 1, 0.7),
      R('drop', 'Shadow on what is behind', 0, 1, 0.2),
      ...BG_PARAMS(),
      ...VIEW(),
    ],
    step(c) {
      const s = inStream(c, 0),
        P = c.P,
        eng = c.eng,
        gl = eng.gl,
        W0 = c.out.w,
        H0 = c.out.h,
        // the liquid is smooth, so half size holds all of it; small pictures keep their full size
        k = H0 > 500 ? 0.5 : 1,
        F = field(c, Math.max(2, Math.round(W0 * k)), Math.max(2, Math.round(H0 * k))),
        p = eng.program('pop:blobs', { vert: VERT, frag: FRAG });
      if (!p) return (c.fail?.(), s);
      const v = viewFrom(c, P);
      gl.useProgram(p.prog);
      gl.bindFramebuffer(gl.FRAMEBUFFER, F.fbo);
      gl.viewport(0, 0, F.a.w, F.a.h);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.SCISSOR_TEST);
      gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
      gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      eng.setUniforms(
        p,
        {
          uAspect: W0 / H0,
          uSize: P.size * (1 + P.melt * 0.35),
          uVary: P.vary,
          uGrow: P.grow,
          uShrink: P.shrink,
          uKeep: Math.min(1, P.most / s.n),
          uSharp: 6.5 - P.melt * 3.5,
          uMode: P.cmode | 0,
          uOne: hexRGB(P.col),
          uTime: c.t,
          uRot: v.rot,
          uZoom: v.zoom,
          uCam: v.cam,
        },
        { sP: s.P, sV: s.V, sC: s.C, sA: s.A },
      );
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, s.n);
      gl.disable(gl.BLEND);
      const az = (P.laz * Math.PI) / 180,
        el = (P.lel * Math.PI) / 180,
        light = (hex, b) => hexRGB(hex).map(x => x ** 2.2 * b),
        pic = (P.bg | 0) === 1 && c.ins[1];
      eng.pass(
        'pop:bloblook',
        LOOK,
        c.out,
        {
          uRes: [F.a.w, F.a.h],
          uAspect: W0 / H0,
          uThr: 0.62 - P.fat * 0.55,
          uHasBg: pic ? 1 : 0,
          uDim: P.dim,
          uBgc: (P.bg | 0) === 2 ? hexRGB(P.bgc) : [0, 0, 0],
          uMat: P.mat | 0,
          uGloss: P.gloss,
          uRefl: P.refl,
          uAmb: P.amb,
          uShadow: P.shadow,
          uDrop: P.drop,
          uPicEnv: P.penv ? 1 : 0,
          uBend: P.bend,
          uKey: [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)],
          uKC: light(P.kc, P.kb * 1.6),
          uFC: light(P.fc, P.fb),
        },
        { uA: F.a.tex, uB: F.b.tex, uBg: pic ? c.ins[1].tex : null },
      );
      return s;
    },
    dispose(st, eng) {
      if (st.field) eng.gl.deleteFramebuffer(st.field);
      st.field = st.fieldTex = null;
      disposePop(st, eng);
    },
  }),
];
