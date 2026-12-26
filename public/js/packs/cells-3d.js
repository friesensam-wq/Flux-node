// Spatial Cell Decomposition: a picture or video cut into boxes that stand still in space, while the piece of picture
// inside each one turns on its own. With everything back at zero the pieces are the picture again, pixel for pixel.
// One node; inside it, in order:
//   1 analysis: brightness, detail and depth of the picture, and a small copy of it for the processor
//   2 the cutting: rectangles of different sizes, smaller where there is detail. A rectangle keeps its identity until
//     the picture has really changed; then the old ones close, and the new ones open from the closed picture
//   3 two matrices for every piece: one for the picture inside its box, one for the box itself, kept in a small table
//   4 the pieces: a solid relief, a cloud of points or a stack of layers, cut off at the six sides of their box
//   5 the boxes, markers, links, measuring lines and numbers
// Where the boxes go is a question of its own (Places, below): the whole picture, the subject, what moves, a colour, a
// mask, or spots drawn by hand. A piece without a box lies flat where it belongs.
import { R, S, C, B, G, T, W, hexRGB } from '../kit.js';
import { dragOrbit, fingers } from '../touch.js';
import { V3, perspective, lookAt, mul4, setMat } from '../r3d.js';
import { boundsOf, newId, I4, box, emptyScene } from '../geo/core.js';
import { keep, dropKept, setPorts, NOISE, analyse, Marks, quality, readFloats, signed } from '../fields.js';

export const CELL_NODES = [];

const DEG = Math.PI / 180,
  TAU = Math.PI * 2,
  c01 = x => Math.max(0, Math.min(1, x)),
  ss = (a, b, x) => ((x = c01((x - a) / (b - a))), x * x * (3 - 2 * x)),
  // a number from 0 to 1 that belongs to a piece (its key) and a purpose
  hsh = (k, n) => {
    let x = Math.imul(k ^ Math.imul(n + 1, 0x9e3779b1), 0x7feb352d);
    x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
    return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
  };

const COPY = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uT; void main(){ o=vec4(texture(uT,vUv).rgb,1.); }`;
// how much detail there is (or what the subdivision map says), how much each spot may turn, and the mask
const SMALL = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uAna,uSub,uRot,uMask; uniform vec3 uHas;
float g(sampler2D t){ return dot(texture(t,vUv).rgb,vec3(1./3.)); }
void main(){ vec4 a=textureLod(uAna,vUv,1.5); o=vec4(uHas.x>.5?g(uSub):clamp(a.g*.7+a.b*1.1,0.,1.),uHas.y>.5?g(uRot):1.,uHas.z>.5?g(uMask):1.,1.); }`;

const TINY = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uT; void main(){ o=vec4(textureLod(uT,vUv,max(0.,log2(float(textureSize(uT,0).x)/96.)-.3)).rgb,1.); }`;

// ---------------------------------------------------------------- the pieces
// Nine numbers-of-four for every piece: where it is in the picture, picture -> box, box -> space, and its own depth
const CELL = `
uniform sampler2D uCells,uAna,uDisp; uniform mat4 uVP; uniform vec3 uEye,uFwd; uniform float uSa,uInner,uPull,uHasDisp;
vec4 ce(int i,int k){ return texelFetch(uCells,ivec2(k,i),0); }
// 0 to 1: how far forward a spot of the picture is
float lift(vec2 uv){ float d=textureLod(uAna,uv,2.2).a-.45; if(uHasDisp>.5) d+=dot(textureLod(uDisp,uv,0.).rgb,vec3(1./3.))-.5; return .5+.5*tanh(d*uPull*2.2); }
vec3 inBox(int i,vec2 uv,float z){ vec4 r=ce(i,0); vec2 c=(r.xy+r.zw)*.5; vec4 p=vec4((uv-c)*2.*vec2(uSa,1.),z,1.); return vec3(dot(ce(i,1),p),dot(ce(i,2),p),dot(ce(i,3),p)); }
vec3 inSpace(int i,vec3 b){ vec4 p=vec4(b,1.); return vec3(dot(ce(i,4),p),dot(ce(i,5),p),dot(ce(i,6),p)); }
vec3 turned(int i,vec3 n){ vec3 b=vec3(dot(ce(i,1).xyz,n),dot(ce(i,2).xyz,n),dot(ce(i,3).xyz,n)); return vec3(dot(ce(i,4).xyz,b),dot(ce(i,5).xyz,b),dot(ce(i,6).xyz,b)); }
vec3 halfOf(int i){ vec4 r=ce(i,0); return vec3((r.zw-r.xy)*vec2(uSa,1.),0.); }
`;
const FRAG = `#version 300 es
precision highp float; precision highp int; in vec2 vUv; in vec3 vB,vN; in float vZ; flat in int vI; flat in vec4 vH; flat in vec4 vK; out vec4 o;
flat in int vC; in vec3 vP; ${CELL}
uniform sampler2D uS; uniform float uClip,uFar,uMode,uKind,uShade,uL;
float h(int i,int k){ uint x=uint(i*7+k*131+17)*2654435769U; x^=x>>15; x*=2246822519U; x^=x>>13; return float(x)/4294967296.; }
void main(){ gl_FragDepth=gl_FragCoord.z; vec2 uvc=vUv; float z=vZ, cap=0.;
  // the six sides of the box, in the box's own space, so it cuts right however either of them is turned
  if(uClip>.5&&(abs(vB.x)>vH.x+.0025||abs(vB.y)>vH.y+.0025||vB.z>vH.z+.0025||vB.z<-vH.w-.0025)) discard;
  // A piece is solid. Seeing the inside of its shell means the box has cut its near side off: show the cut itself,
  // where the line of sight comes into the box, with the picture running through it
  if(uClip>.5&&uKind<.5&&vK.x>.002){ vec3 rd=normalize(vP-uEye); if(dot(vN,rd)>0.){
    mat3 W=mat3(ce(vC,4).xyz,ce(vC,5).xyz,ce(vC,6).xyz), M=mat3(ce(vC,1).xyz,ce(vC,2).xyz,ce(vC,3).xyz); vec3 d=W*rd, lo=vec3(-vH.xy,-vH.w), hi=vH.xyz;
    vec3 back=min((lo-vB)/d,(hi-vB)/d); float t=max(back.x,max(back.y,back.z)); vec3 b=vB+d*t;
    vec3 q=b-vec3(ce(vC,1).w,ce(vC,2).w,ce(vC,3).w); float s2=dot(M[0],M[0]); q=(M*q)/s2; vec4 r=ce(vC,0), k=ce(vC,7); vec2 uv=(r.xy+r.zw)*.5+q.xy*.5/vec2(uSa,1.);
    if(t<0.&&all(greaterThan(uv,r.xy-.002))&&all(lessThan(uv,r.zw+.002))&&q.z<(lift(uv)-.5)*uInner*k.y*k.x+.004&&q.z>-(k.z+uInner*k.y*.5)*k.x-.004){
      vec3 p=vP+rd*t; vec4 c=uVP*vec4(p,1.); gl_FragDepth=clamp(c.z/c.w*.5+.5,0.,1.); uvc=uv; z=dot(p-uEye,uFwd); cap=1.; } } }
  if(uKind>1.5&&uL>=0.&&vK.y>0.){ float d=textureLod(uAna,vUv,1.).a; if(.5+.5*tanh((d-.45)*vK.z*2.2)<vK.y) discard; }
  // where points take over, the sheet comes apart grain by grain as they leave it
  if(uKind>.5&&uKind<1.5){ float g=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715)))); if(g<smoothstep(.02,.3,vK.x)) discard; }
  if(uMode>1.5){ vec3 c=vec3(h(vI,1),h(vI,2),h(vI,3)); o=vec4(.15+.85*c,1.); return; }
  if(uMode>.5){ o=vec4(vec3(1.-clamp(z/uFar,0.,1.)),1.); return; }
  vec3 c=textureGrad(uS,uvc,dFdx(vUv)*.66,dFdy(vUv)*.66).rgb, n=normalize(vN); float l=.6+.5*abs(dot(n,normalize(vec3(-.35,.5,.8)))); if(cap>.5) l=.78;
  o=vec4(c*mix(1.,l*(cap>.5?1.:vK.w),min(vK.x*2.5,1.)*uShade),1.); }`;

// a slab: its front carries the relief, its back is flat, and four walls join them
const SLAB_VERT = `#version 300 es
precision highp float; precision highp int; ${CELL}
uniform float uN,uEps; out vec2 vUv; out vec3 vB,vN; out float vZ; flat out int vI,vC; out vec3 vP; flat out vec4 vH; flat out vec4 vK;
void main(){ int n=int(uN), id=gl_VertexID, i=gl_InstanceID, F=n*n*6; vC=i; vP=vec3(0.); vec4 r=ce(i,0),q=ce(i,7),e=ce(i,8); float a=q.x; vec2 g; float back=0.; vec3 nn=vec3(0.,0.,1.); vK=vec4(a,0.,0.,1.);
  gl_Position=vec4(2.,2.,2.,1.); vUv=vec2(0.); vB=vN=vec3(0.); vZ=0.; vI=int(e.y+.5); vec3 hf=halfOf(i); vH=vec4(hf.xy,e.x,q.w);
  if(id<F){ int s=id/6,k=id%6; vec2 c=vec2(float(s%n),float(s/n)); g=(c+(k==0?vec2(0.):(k==1||k==3)?vec2(1.,0.):(k==2||k==4)?vec2(0.,1.):vec2(1.)))/uN; }
  else { if(a<.002||q.z<=0.) return; id-=F;
    if(id<6){ int k=id; g=k==0?vec2(0.):(k==1||k==3)?vec2(1.,0.):(k==2||k==4)?vec2(0.,1.):vec2(1.); back=1.; nn.z=-1.; vK.w=.8; }
    else { id-=6; int w=id/(n*6), s=(id%(n*6))/6, k=id%6; float x=(float(s)+((k==1||k==3||k==5)?1.:0.))/uN; back=(k==2||k==4||k==5)?1.:0.;
      g=w==0?vec2(x,0.):w==1?vec2(x,1.):w==2?vec2(0.,x):vec2(1.,x); nn=w==0?vec3(0.,-1.,0.):w==1?vec3(0.,1.,0.):w==2?vec3(-1.,0.,0.):vec3(1.,0.,0.); vK.w=.62; } }
  // a hair wider than it is, so neighbours meet without a seam
  vec2 uv=mix(r.xy,r.zw,g)+(g*2.-1.)*uEps*vec2(1./uSa,1.); float hi=uInner*q.y*a, z=back>.5?-(q.z+uInner*q.y*.5)*a:(lift(uv)-.5)*hi;
  if(back<.5&&nn.z>.5){ vec2 d=vec2(.006/uSa,.006); nn=normalize(vec3((lift(uv-vec2(d.x,0.))-lift(uv+vec2(d.x,0.)))*hi/.024,(lift(uv-vec2(0.,d.y))-lift(uv+vec2(0.,d.y)))*hi/.024,1.)); }
  vUv=uv; vB=inBox(i,uv,z); vec3 p=inSpace(i,vB); vP=p; vN=turned(i,nn); vZ=dot(p-uEye,uFwd); gl_Position=uVP*vec4(p,1.); }`;

// layers: each holds everything at least as near as itself, so no layer has a hole where a nearer one covers it
const LAYER_VERT = `#version 300 es
precision highp float; precision highp int; ${CELL}
uniform float uLay,uEps; out vec2 vUv; out vec3 vB,vN; out float vZ; flat out int vI,vC; out vec3 vP; flat out vec4 vH; flat out vec4 vK;
void main(){ int L=int(uLay), i=gl_InstanceID/L, j=gl_InstanceID%L, k=gl_VertexID; vC=i; vec4 r=ce(i,0),q=ce(i,7),e=ce(i,8); float f=float(j)/uLay;
  vec2 g=k==0?vec2(0.):(k==1||k==3)?vec2(1.,0.):(k==2||k==4)?vec2(0.,1.):vec2(1.); vec2 uv=mix(r.xy,r.zw,g)+(g*2.-1.)*uEps*vec2(1./uSa,1.);
  float z=((uLay>1.?float(j)/(uLay-1.):.5)-.5)*(uInner*q.y+q.z)*q.x; vUv=uv; vB=inBox(i,uv,z); vec3 p=inSpace(i,vB); vP=p; vN=turned(i,vec3(0.,0.,1.));
  vZ=dot(p-uEye,uFwd); vI=int(e.y+.5); vH=vec4(halfOf(i).xy,e.x,q.w); vK=vec4(q.x,f,uPull,.62+.45*f); gl_Position=uVP*vec4(p,1.); }`;

// points: an even scatter over the picture; each finds its piece in a map of them and goes where that piece goes
const PT_VERT = `#version 300 es
precision highp float; precision highp int; uniform float uSeed; ${NOISE} ${CELL}
uniform sampler2D uMap,uS; uniform float uClip,uSize,uShade,uDist; out vec4 vC; out float vZ,vR; flat out int vI;
void main(){ uint id=uint(gl_VertexID); vec2 uv=r2(id); vec4 m=texelFetch(uMap,ivec2(uv*512.),0); int i=int(m.r*255.+.5)+int(m.g*255.+.5)*256;
  gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=1.; vC=vec4(0.); vZ=0.; vR=1.; vI=0; vec4 r=ce(i,0),q=ce(i,7),e=ce(i,8); if(q.x<.01) return; uv=clamp(uv,r.xy,r.zw);
  float b=rnd(id,2U), d=rnd(id,3U), lay=d<.55?0.:(d-.55)/.45; float z=(lift(uv)-.5)*uInner*q.y-lay*q.z+(b-.5)*.03*q.y;
  // what lies deeper spreads a little, so the body of a piece is not a stack of copies
  uv+=(vec2(rnd(id,4U),rnd(id,5U))-.5)*lay*.03*q.x; uv=clamp(uv,r.xy,r.zw);
  vec3 bx=inBox(i,uv,z*q.x); vec3 h=halfOf(i); if(uClip>.5&&(any(greaterThan(abs(bx.xy),h.xy+.002))||bx.z>e.x||bx.z<-q.w)) return;
  vec3 p=inSpace(i,bx); vec4 c=uVP*vec4(p,1.); if(c.w<.03) return; vZ=dot(p-uEye,uFwd); float s=uSize*(.75+.5*b)*clamp(uDist/c.w,.3,3.)*smoothstep(.0,.2,q.x);
  vR=max(s,1.); gl_PointSize=vR+(vR>2.?1.:0.); vC=vec4(textureLod(uS,uv,0.).rgb*mix(1.,1.08-.5*lay,uShade*min(q.x*2.,1.)),1.); vI=int(e.y+.5); gl_Position=c; }`;
const PT_FRAG = `#version 300 es
precision highp float; precision highp int; in vec4 vC; in float vZ,vR; flat in int vI; uniform float uMode,uFar; out vec4 o;
float h(int i,int k){ uint x=uint(i*7+k*131+17)*2654435769U; x^=x>>15; x*=2246822519U; x^=x>>13; return float(x)/4294967296.; }
void main(){ if(vR>2.&&length(gl_PointCoord-.5)*(vR+1.)>vR*.5) discard; if(uMode>1.5) o=vec4(.15+.85*vec3(h(vI,1),h(vI,2),h(vI,3)),1.); else if(uMode>.5) o=vec4(vec3(1.-clamp(vZ/uFar,0.,1.)),1.); else o=vC; }`;

// ---------------------------------------------------------------- 2 the cutting
const GW = 96;
// the average of a small picture's channel over any rectangle, from a table of running sums
const sums = (buf, w, h, ch) => table(w, h, i => buf[i * 4 + ch] / 255);
function table(w, h, val) {
  const T = new Float32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += val(y * w + x);
      T[(y + 1) * (w + 1) + x + 1] = T[y * (w + 1) + x + 1] + row;
    }
  }
  return (u0, v0, u1, v1) => {
    const a = Math.min(w - 1, Math.floor(u0 * w)),
      b = Math.min(h - 1, Math.floor(v0 * h)),
      c = Math.max(a + 1, Math.min(w, Math.ceil(u1 * w))),
      d = Math.max(b + 1, Math.min(h, Math.ceil(v1 * h))),
      k = w + 1;
    return (T[d * k + c] - T[b * k + c] - T[d * k + a] + T[b * k + a]) / ((c - a) * (d - b));
  };
}

// ---------------------------------------------------------------- places: where boxes may be
// Spots drawn on the picture are kept as text, "x,y,wide,high;...", from its top left corner, in parts of 1.
export const readSpots = t =>
  String(t || '')
    .split(';')
    .map(q => q.split(',').map(Number))
    .filter(q => q.length === 4 && q.every(Number.isFinite) && q[2] > 0.005 && q[3] > 0.005)
    .slice(0, 60)
    .map(([x, y, w, h]) => [c01(x), c01(1 - y - h), c01(x + w), c01(1 - y)])
    .filter(q => q[2] - q[0] > 0.005 && q[3] - q[1] > 0.005);
// A small picture of where the boxes belong, 0 to 1, out of a small copy of the source
function places(s, P, buf, w, h, t) {
  const n = w * h,
    M = s.placeMap?.length === n ? s.placeMap : (s.placeMap = new Float32Array(n)),
    at = i => [buf[i * 4] / 255, buf[i * 4 + 1] / 255, buf[i * 4 + 2] / 255];
  if (P.where === 1) {
    // the subject: whatever is not the plain backdrop, if the edge of the picture is mostly one colour. A picture
    // without a backdrop is all subject, except where it is black
    const edge = [];
    for (let x = 0; x < w; x++) edge.push(at(x), at((h - 1) * w + x));
    for (let y = 1; y < h - 1; y++) edge.push(at(y * w), at(y * w + w - 1));
    const mid = [0, 1, 2].map(k => edge.map(q => q[k]).sort((a, b) => a - b)[edge.length >> 1]),
      off = q => Math.max(Math.abs(q[0] - mid[0]), Math.abs(q[1] - mid[1]), Math.abs(q[2] - mid[2])),
      same = edge.filter(q => off(q) < 0.1).length / edge.length;
    s.plain = same > (s.plain ? 0.45 : 0.6);
    for (let i = 0; i < n; i++) {
      const q = at(i);
      M[i] = s.plain ? ss(0.06, 0.16, off(q)) : ss(0.015, 0.04, Math.max(...q));
    }
  } else if (P.where === 2) {
    // what moves: what is different from a tenth of a second ago, less what the whole picture did
    if (s.was?.length !== n * 3 || t < s.wasAt) {
      s.was = new Float32Array(n * 3);
      for (let i = 0; i < n * 3; i++) s.was[i] = buf[((i / 3) | 0) * 4 + (i % 3)] / 255;
      s.wasAt = t;
      M.fill(0);
    } else if (t - s.wasAt >= 0.095) {
      const d = new Float32Array(n),
        gone = t - s.wasAt,
        th = 0.025 + 0.12 * (1 - P.wsens) ** 2;
      for (let i = 0; i < n; i++)
        for (let k = 0; k < 3; k++) {
          const v = buf[i * 4 + k] / 255;
          d[i] = Math.max(d[i], Math.abs(v - s.was[i * 3 + k]));
          s.was[i * 3 + k] = v;
        }
      const all = Float32Array.from(d).sort()[n >> 1];
      for (let i = 0; i < n; i++) M[i] = Math.max(ss(th, th * 2, d[i] - all), M[i] - gone / Math.max(0.05, P.whold));
      s.wasAt = t;
    }
  } else if (P.where === 4) {
    const tone = q => {
        const m = q[0] + q[1] + q[2] + 0.12;
        return [q[0] / m, q[1] / m, q[2] / m, m * 0.12];
      },
      want = tone(hexRGB(P.wtint)),
      tol = 0.05 + 0.28 * P.wsens;
    for (let i = 0; i < n; i++) M[i] = ss(tol, tol * 0.7, Math.hypot(...tone(at(i)).map((v, k) => v - want[k])));
  }
  return table(w, h, i => M[i]);
}

// Cuts the unit square into rectangles. sa: how many times wider than tall the picture is. With spots, they are cut
// out first, exactly as drawn; only they are cut further, and the rest is marked `out`.
export function cutUp(P, sa, detail, spots = []) {
  const kind = P.kind | 0,
    seed = Math.imul((P.seed | 0) + 1, 0x2545f491),
    make = (u0, v0, u1, v1, key, lvl, grp, par) => ({ u0, v0, u1, v1, key, lvl, grp, par, d: detail(u0, v0, u1, v1) }),
    groups = [];
  let L = [make(0, 0, 1, 1, seed, 0, -1, 0)],
    want = kind === 3 ? P.hdiv * P.vdiv : Math.round(P.cells);
  if (spots.length) {
    const inside = c =>
      spots.some(q => q[0] <= (c[0] + c[2]) / 2 && q[2] >= (c[0] + c[2]) / 2 && q[1] <= (c[1] + c[3]) / 2 && q[3] >= (c[1] + c[3]) / 2);
    let Q = [[0, 0, 1, 1]];
    for (const [a, b, c, d] of spots)
      Q = Q.flatMap(q => {
        const x0 = Math.max(a, q[0]),
          y0 = Math.max(b, q[1]),
          x1 = Math.min(c, q[2]),
          y1 = Math.min(d, q[3]);
        if (x1 - x0 < 1e-4 || y1 - y0 < 1e-4) return [q];
        return [
          [x0, y0, x1, y1],
          [q[0], q[1], x0, q[3]],
          [x1, q[1], q[2], q[3]],
          [x0, q[1], x1, y0],
          [x0, y1, x1, q[3]],
        ].filter(r => r[2] - r[0] > 1e-4 && r[3] - r[1] > 1e-4);
      });
    L = Q.map(q => ({
      ...make(
        ...q,
        q.reduce((k, v) => Math.imul(k ^ Math.round(v * 4096), 0x01000193) ^ (k >>> 13), seed),
        0,
        -1,
        0,
      ),
      out: !inside(q),
    }));
    // fewer boxes for a small part of the picture, though not as few as its share of it
    const own = L.filter(c => !c.out),
      share = own.reduce((k, c) => k + (c.u1 - c.u0) * (c.v1 - c.v0), 0);
    want = L.length - own.length + Math.max(own.length, Math.round(want * Math.sqrt(share)));
  }
  const group = () => {
    L.forEach((c, i) => ((c.grp = i), groups.push([c.u0, c.v0, c.u1, c.v1])));
  };
  const grid = (c, nx, ny, wob) => {
    const at = (n, k) => Array.from({ length: n + 1 }, (_, i) => (i === 0 || i === n ? i / n : (i + (hsh(c.key, k + i) - 0.5) * wob) / n));
    const X = at(nx, 10),
      Y = at(ny, 60),
      out = [];
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++)
        out.push(
          make(
            c.u0 + (c.u1 - c.u0) * X[x],
            c.v0 + (c.v1 - c.v0) * Y[y],
            c.u0 + (c.u1 - c.u0) * X[x + 1],
            c.v0 + (c.v1 - c.v0) * Y[y + 1],
            Math.imul(c.key ^ (x * 73 + y * 1999 + 7), 0x01000193) ^ (c.key >>> 9),
            c.lvl + 1,
            c.grp,
            (c.par + x + y) & 1,
          ),
        );
    return out;
  };
  if (kind === 3) {
    const part = (n, d) => Math.max(1, Math.round(n * d));
    L = L.flatMap(c => (c.out ? [c] : grid(c, part(P.hdiv, c.u1 - c.u0), part(P.vdiv, c.v1 - c.v0), 0)));
    // the groups of an even grid are its quarters
    L.forEach(c => (c.grp = (c.u0 >= 0.499 ? 1 : 0) + (c.v0 >= 0.499 ? 2 : 0)));
    for (let g = 0; g < 4; g++) {
      const m = L.filter(c => c.grp === g);
      groups.push(
        m.length
          ? [Math.min(...m.map(c => c.u0)), Math.min(...m.map(c => c.v0)), Math.max(...m.map(c => c.u1)), Math.max(...m.map(c => c.v1))]
          : [0, 0, 1, 1],
      );
    }
    return { cells: L, groups };
  }
  const wide = c => (c.u1 - c.u0) * sa,
    tall = c => c.v1 - c.v0,
    least = Math.max(0.018, 0.16 / Math.sqrt(want)),
    vr = P.vary;
  // one piece into two, across its longer side, or into four
  const cut = c => {
    if (kind === 1) return grid(c, 2, 2, 0);
    if (kind === 4) return grid(c, wide(c) > tall(c) * 1.7 ? 3 : 2, tall(c) > wide(c) * 1.7 ? 3 : 2, vr * 0.8);
    const across = wide(c) * (1 + (hsh(c.key, 1) - 0.5) * vr) >= tall(c);
    return across ? grid(c, 2, 1, vr * 1.1) : grid(c, 1, 2, vr * 1.1);
  };
  const deep = Math.round(P.levels) * (kind === 0 || kind === 2 ? 2 : 1),
    sens = kind === 2 ? 0 : P.sens;
  const need = c => {
    if (c.out || c.lvl >= deep || Math.max(wide(c), tall(c)) < least * 2 || Math.min(wide(c), tall(c)) < least) return -1;
    const area = wide(c) * tall(c);
    return area ** (1 - 0.25 * sens) * (1 - sens + sens * (0.04 + c.d * c.d * 6)) * (1 + vr * 2.5 * (hsh(c.key, 2) - 0.35));
  };
  const some = Math.max(3, Math.min(9, want / 6));
  if (kind === 4) {
    // every piece into pieces, over and over; some stop early and stay large
    for (let l = 0; l < deep && L.length < want; l++) {
      const next = [];
      let room = want - L.length;
      for (const c of [...L].sort((a, b) => need(b) - need(a))) {
        const stop = l > 0 && hsh(c.key, 3) < vr * 0.45;
        if (stop || room < 3 || need(c) < 0) next.push(c);
        else {
          const q = cut(c);
          room -= q.length - 1;
          next.push(...q);
        }
      }
      if (next.length === L.length) break;
      L = next;
      if (l === 0) group();
    }
  } else
    while (L.length < want) {
      let best = -1,
        top = 0;
      for (let i = 0; i < L.length; i++) {
        const n = (L[i].n ??= need(L[i]));
        if (n > top) ((top = n), (best = i));
      }
      if (best < 0) break;
      const q = cut(L[best]);
      L.splice(best, 1, ...q);
      if (!groups.length && L.length >= some) group();
    }
  if (!groups.length) group();
  return { cells: L, groups };
}
// Subtract one rectangle, retaining the other pieces of the picture exactly once.
// Front-to-back ownership also handles two tracks crossing without drawing twice.
function subtract(q, r) {
  const left = Math.max(q.u0, r.u0), right = Math.min(q.u1, r.u1);
  const low = Math.max(q.v0, r.v0), high = Math.min(q.v1, r.v1);
  if (left >= right || low >= high) return [q];
  const rest = [];
  if (q.u0 < left) rest.push({ ...q, u1: left });
  if (q.u1 > right) rest.push({ ...q, u0: right });
  if (q.v0 < low) rest.push({ ...q, u0: left, u1: right, v1: low });
  if (q.v1 > high) rest.push({ ...q, u0: left, u1: right, v0: high });
  return rest;
}

// Subdivision lives in local UVs. Translating or scaling a region never re-rolls
// the rotations or the IDs. Only a substantial detail change warrants another cut.
export function trackedCut(s, regions, P, sa, detail, time) {
  const cells = [], groups = [], front = [], cache = new Map();
  const removeFront = pieces => front.reduce((list, r) => list.flatMap(q => subtract(q, r)), pieces);
  const count = Math.max(1, regions.length);
  for (const r of [...regions].sort((a, b) => b.z - a.z || a.id - b.id)) {
    const w = r.u1 - r.u0, h = r.v1 - r.v0;
    const u = x => r.u0 + x * w, v = y => r.v0 + y * h;
    const local = (a, b, c, d) => detail(u(a), v(b), u(c), v(d));
    let tree = s.trees?.get(r.id);
    const density = local(0, 0, 1, 1);
    if (!tree || time < tree.time || (time - tree.time > 1.6 && Math.abs(tree.density - density) > 0.2)) {
      const seed = Math.imul(P.seed + 1, 31) ^ r.id;
      const adapt = P.kind === 0 ? 1 + P.sens * (density - 0.5) : 1;
      const params = { ...P, seed, cells: Math.max(1, Math.round(P.cells * adapt / count)),
        hdiv: Math.max(1, Math.round(P.hdiv / Math.sqrt(count))), vdiv: Math.max(1, Math.round(P.vdiv / Math.sqrt(count))) };
      const next = cutUp(params, sa * w / h, local);
      const previous = new Map(tree?.cells.map(q => [nameOf(q), q.ids]));
      for (const q of next.cells) q.ids = previous.get(nameOf(q)) || [];
      tree = { ...next, time, density };
    }
    cache.set(r.id, tree);
    const offset = groups.length;
    for (const [a, b, c, d] of tree.groups) groups.push([u(a), v(b), u(c), v(d)]);
    for (const q of tree.cells) {
      const rect = { u0: u(q.u0), v0: v(q.v0), u1: u(q.u1), v1: v(q.v1) };
      const tag = r.id + '/' + nameOf(q);
      removeFront([rect]).forEach((box, i) => {
        // A small hash can collide even with a few dozen fragments. Keep each ID on
        // the local piece while another region temporarily hides it.
        if (q.ids[i] === undefined) q.ids[i] = s.nextFragment = (s.nextFragment || 999) + 1;
        cells.push({
          ...q, ...box, region: r, fragmentId: q.ids[i], tag: tag + '/' + i, grp: q.grp < 0 ? -1 : q.grp + offset,
        });
      });
    }
    front.push(r);
  }
  s.trees = cache;
  for (const q of removeFront([{ u0: 0, v0: 0, u1: 1, v1: 1 }]))
    cells.push({ ...q, key: 0, grp: -1, par: 0, out: true });
  return { cells, groups };
}

const nameOf = c => c.tag || [c.u0, c.v0, c.u1, c.v1].map(v => Math.round(v * 4096)).join();

// ---------------------------------------------------------------- 3 small matrices: three rows of four
const turn = (x, y, z) => {
  const cx = Math.cos(x),
    sx = Math.sin(x),
    cy = Math.cos(y),
    sy = Math.sin(y),
    cz = Math.cos(z),
    sz = Math.sin(z);
  return [
    cy * cz + sy * sx * sz,
    -cy * sz + sy * sx * cz,
    sy * cx,
    cx * sz,
    cx * cz,
    -sx,
    -sy * cz + cy * sx * sz,
    sy * sz + cy * sx * cz,
    cy * cx,
  ];
};
const mul3 = (a, b) => {
  const o = new Array(9);
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return o;
};
const app3 = (m, p) => [
  m[0] * p[0] + m[1] * p[1] + m[2] * p[2],
  m[3] * p[0] + m[4] * p[1] + m[5] * p[2],
  m[6] * p[0] + m[7] * p[1] + m[8] * p[2],
];
const ONE = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const PIVOT = [
  [0, 0, 0],
  [-1, 0, 0],
  [1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [-1, 1, 0],
  [0, 0, -1],
];
const FW = 9;

CELL_NODES.push({
  type: 'spatialcells',
  label: 'Spatial Cell Decomposition',
  cat: 'd3',
  shelf: 'pointcloud',
  inputs: 6,
  inputNames: ['picture', 'depth map', 'subdivision map', 'rotation map', 'displacement map', 'mask'],
  outPorts: ['picture', 'depth', 'cell IDs', 'fragment geometry', 'wireframe geometry'],
  depth: true,
  desc: 'Cuts any picture or video into clear 3D boxes, like small display cases. The boxes stand still while the piece of picture inside each one turns by itself in 3D, and every so often all the pieces line up and the picture is whole again. Master transformation at 0 is the untouched picture, 1 is fully open. The other dots on the left take optional maps: bright parts of a depth map come forward, of a subdivision map get smaller boxes, of a rotation map turn more; a mask keeps its dark parts whole. Where the boxes go puts them only on the subject, on what moves, on a colour, or in spots you draw.',
  params: [
    G('Overall'),
    R('master', 'Master transformation', 0, 1, 1),
    S('quality', 'Detail', ['Automatic (follows your device)', 'Always full', 'Light'], 0),
    G('Where the boxes go'),
    S(
      'where',
      'Put boxes',
      [
        'On the whole picture',
        'Only on the subject (skips a plain background)',
        'Only on what moves',
        'Only in the spots I draw',
        'Only on one colour',
        'Only where the mask is bright',
      ],
      1,
    ),
    W({ ...T('spots', 'Draw your spots', ''), pad: true }, { where: [1, 2, 3, 4] }),
    W(C('wtint', 'The colour to look for', '#ff3b30'), { where: [4] }),
    W(R('wsens', 'How easily a box appears', 0, 1, 0.5), { where: [1, 2, 4, 5] }),
    W(R('zfollow', 'Region tracker depth', 0, 2, 0.6), { where: [5] }),
    W(R('sparks', 'Region tracker edge particles', 0, 1, 0.4), { where: [5] }),
    W(R('whold', 'How long a box stays', 0, 6, 0.8, 0.1, 's'), { where: [2] }),
    W(S('rest', 'The rest of the picture', ['Stays, flat and still', 'Hidden'], 0), { where: [1, 2, 3, 4, 5] }),
    G('Subdivision'),
    S('kind', 'Subdivision type', ['Follows the detail', 'Quadtree', 'Irregular', 'Even grid', 'Recursive'], 0),
    W(R('cells', 'Cell count', 4, 400, 64, 1), { kind: [0, 1, 2, 4] }),
    W(R('hdiv', 'Horizontal divisions', 1, 24, 8, 1), { kind: [3] }),
    W(R('vdiv', 'Vertical divisions', 1, 24, 8, 1), { kind: [3] }),
    W(R('vary', 'Cell size variation', 0, 1, 0.6), { kind: [0, 1, 2, 4] }),
    W(R('sens', 'Detail sensitivity', 0, 1, 0.65), { kind: [0, 1, 4] }),
    W(R('levels', 'Recursive depth', 1, 8, 6, 1), { kind: [0, 1, 2, 4] }),
    R('seed', 'Random seed', 0, 999, 7, 1),
    G('Image reconstruction'),
    S('mode', 'Reconstruction mode', ['Solid relief', 'Point cloud', 'Layers'], 0),
    R('inner', 'Internal depth', 0, 3, 0.9),
    R('pull', 'Depth strength', -3, 3, 1.1),
    R('vol', 'Volume thickness', 0, 2, 0.5),
    W(R('mesh', 'Mesh resolution', 2, 64, 28, 1), { mode: [0] }),
    W(R('dens', 'Particle density', 20000, 1000000, 320000, 10000), { mode: [1] }),
    W(R('psize', 'Particle size', 0.3, 5, 1.3, 0.05), { mode: [1] }),
    W(R('layers', 'Depth layers', 2, 16, 7, 1), { mode: [2] }),
    R('shade', 'Shading on turned pieces', 0, 1, 0.7),
    G('Internal movement'),
    R('rx', 'Rotation X', 0, 360, 38, 1, '°'),
    R('ry', 'Rotation Y', 0, 360, 95, 1, '°'),
    R('rz', 'Rotation Z', 0, 360, 14, 1, '°'),
    R('rspeed', 'Rotation speed', 0, 5, 1),
    R('rrand', 'Rotation randomness', 0, 1, 0.85),
    S('rdir', 'Rotation direction', ['Both ways, each its own', 'One way', 'The other way', 'Neighbours opposite'], 0),
    R('sync', 'Rotation synchronization', 0, 1, 0),
    R('iscale', 'Internal scale', 0.2, 2, 1),
    S('pivot', 'Pivot position', ['Middle', 'Left edge', 'Right edge', 'Top edge', 'Bottom edge', 'Corner', 'Behind', 'Each its own'], 0),
    B('clip', 'Internal clipping (stay inside the box)', true),
    B('fit', 'Automatic fit (shrink to fit the box)', false),
    G('External movement'),
    S(
      'anim',
      'Animation',
      [
        'Each on its own',
        'One after another',
        'Cascade',
        'Wave',
        'Taking turns',
        'From the middle out',
        'Mechanical steps',
        'Drifting noise',
        'Magnet (follows a finger)',
        'Break and rebuild',
      ],
      0,
    ),
    R('aspeed', 'Animation speed', 0, 4, 1),
    R('recon', 'Reconstruction strength', 0, 1, 1),
    R('period', 'Time between reconstructions', 3, 60, 18, 0.5, 's'),
    R('stagger', 'Animation stagger', 0, 1, 0.3),
    R('sep', 'Cell separation', 0, 2, 0),
    R('thick', 'Cell thickness', 0.05, 4, 1.1),
    R('crot', 'Cell rotation', 0, 180, 0, 1, '°'),
    R('cdisp', 'Cell displacement', 0, 2, 0),
    R('expl', 'Explosion strength', 0, 2, 0),
    G('Wireframe'),
    S('lattice', 'Lattice behaviour', ['Stationary', 'Attached to the pieces', 'Elastic', 'Exploded', 'Recursive'], 0),
    R('wvis', 'Wireframe visibility', 0, 1, 1),
    R('lw', 'Wireframe thickness', 0.3, 5, 1, 0.1),
    R('wop', 'Wireframe opacity', 0, 1, 0.72),
    C('wcol', 'Wireframe colour', '#ffffff'),
    R('msize', 'Corner marker size', 0, 16, 4, 0.5),
    R('conn', 'Connection density', 0, 1, 0.25),
    R('labels', 'Coordinate labels', 0, 1, 0.25),
    R('nest', 'Nested bounding boxes', 0, 1, 0.3),
    G('Camera'),
    R('persp', 'Perspective', 0, 1, 1),
    R('fov', 'Field of view', 15, 110, 38, 1, '°'),
    R('dist', 'Camera distance (1 fills the frame)', 0.2, 4, 1.32),
    R('orbit', 'Camera orbit', -180, 180, -24, 1, '°'),
    R('elev', 'Camera elevation', -85, 85, 13, 1, '°'),
    R('auto', 'Automatic rotation', -60, 60, 0, 0.5, '°/s'),
    R('touch', 'Finger turns it', 0, 2, 1),
    C('bg', 'Background colour', '#000000'),
  ],
  presets: [
    { n: 'Display cases', p: {} },
    {
      n: 'Specimens',
      p: { mode: 1, cells: 40, vol: 1, inner: 1.2, thick: 1.4, sep: 0.12, ry: 150, labels: 0.5, orbit: -32 },
    },
    { n: 'Paper theatre', p: { mode: 2, cells: 30, layers: 10, inner: 1.8, rx: 24, ry: 58, rz: 0, thick: 1.6, conn: 0.1 } },
    { n: 'Exploded', p: { lattice: 3, expl: 0.35, orbit: -34, elev: 20, dist: 1.6, conn: 0.45, labels: 0.4 } },
    { n: 'Elastic web', p: { lattice: 2, sep: 0.35, cdisp: 0.5, conn: 0.8, dist: 1.55, nest: 0, cells: 48 } },
    { n: 'Boxes in boxes', p: { lattice: 4, kind: 4, cells: 120, levels: 4, crot: 30, rx: 30, ry: 70, dist: 1.4, sens: 0.4 } },
    { n: 'Machine', p: { anim: 6, kind: 3, hdiv: 8, vdiv: 6, rx: 180, ry: 180, rz: 0, rrand: 0.5, stagger: 0.6, nest: 0 } },
    { n: 'Turning together', p: { sync: 1, rrand: 0, anim: 2, stagger: 1, rx: 0, ry: 180, rz: 0, rdir: 1 } },
    { n: 'Fine survey', p: { cells: 220, labels: 0.15, conn: 0.4, mode: 1, dens: 600000, psize: 1.1, elev: 28 } },
  ],
  dispose(st, e) {
    dropKept(st, e);
    e.freeHold(st.hold2);
    st.hold2 = null;
    for (const k of ['cellTex', 'mapTex']) if (st[k]) (e.gl.deleteTexture(st[k]), (st[k] = null));
  },
  render(c) {
    const e = c.eng,
      gl = e.gl,
      s = c.state,
      out = c.out,
      P = c.P,
      asp = c.aspect,
      in0 = c.ins[0],
      sa = in0 ? in0.w / in0.h : asp,
      dt = Math.max(0, Math.min(0.1, c.t - (s.t0 ?? c.t))),
      q = quality(c, P.quality | 0);
    s.t0 = c.t;
    s.clock = (s.clock ?? 0) + dt * P.aspeed;
    s.rot = (s.rot ?? 1.7) + dt * P.aspeed * P.rspeed;

    // 1 the source with its smaller sizes, so a piece shown small does not sparkle; at full size it is read as it is
    const src = keep(c, 'src', in0?.w || 640, in0?.h || 360);
    e.pass('cells:copy', COPY, src, {}, { uT: in0?.tex || e.black });
    e.filter(src, 2);
    const aw = sa >= 1 ? 320 : Math.max(48, Math.round(320 * sa)),
      ah = Math.max(16, Math.round(aw / sa)),
      ana = analyse(c, src.tex, c.ins[1]?.tex, aw, ah, dt, 9);
    e.filter(ana, 2);
    const gh = Math.max(24, Math.min(192, Math.round(GW / sa))),
      small = keep(c, 'small', GW, gh, { eightBit: true });
    e.pass(
      'cells:small',
      SMALL,
      small,
      { uHas: [c.ins[2] ? 1 : 0, c.ins[3] ? 1 : 0, c.ins[5] ? 1 : 0] },
      { uAna: ana.tex, uSub: c.ins[2]?.tex || e.black, uRot: c.ins[3]?.tex || e.black, uMask: c.ins[5]?.tex || e.black },
    );
    s.hold ||= {};
    const buf = e.readSmallLater(small, GW, gh, s.hold, c.t);
    if (s.hold.fresh || !s.detail || s.gh !== gh) {
      s.detail = sums(buf, GW, gh, 0);
      s.turnMap = sums(buf, GW, gh, 1);
      s.maskMap = sums(buf, GW, gh, 2);
      s.gh = gh;
      s.newer = true;
    }

    // where boxes belong: spots cut the picture their own way, the rest is asked of every piece
    const spots = P.where >= 1 && P.where <= 4 ? readSpots(P.spots) : [];
    if (s.whereWas !== P.where) ((s.whereWas = P.where), (s.place = null), (s.was = null), (s.plain = false));
    if ([1, 2, 4].includes(P.where)) {
      s.hold2 ||= {};
      const tiny = keep(c, 'tiny', GW, gh, { eightBit: true });
      e.pass('cells:tiny', TINY, tiny, {}, { uT: src.tex });
      const b2 = e.readSmallLater(tiny, GW, gh, s.hold2, c.t);
      if (s.hold2.fresh || !s.place || s.tintWas !== P.wtint) ((s.place = places(s, P, b2, GW, gh, c.t)), (s.tintWas = P.wtint));
    }

    // 2 cut again when a setting asks for it, or when the picture has become a different one
    const how = [P.kind, P.cells, P.hdiv, P.vdiv, P.vary, P.sens, P.levels, P.seed, sa.toFixed(3), !!c.ins[2], spots.join('/')].join();
    const regions = P.where === 5 && c.ins[5]?.regions;
    if (regions) {
      if (s.how !== how || s.trackSource !== c.ins[5].tracker) s.trees = null;
      s.trackSource = c.ins[5].tracker;
      if (s.regions !== regions || s.how !== how) {
        this.take(s, trackedCut(s, regions, P, sa, s.detail, c.t), true);
        s.regions = regions;
        s.how = how;
        s.next = null;
      }
    } else if (s.regions) {
      s.regions = s.trees = s.how = s.trackSource = null;
    }
    let again = s.how !== how;
    const seen = () => {
      const f = new Float32Array(144);
      for (let i = 0; i < 144; i++) f[i] = s.detail((i % 12) / 12, ((i / 12) | 0) / 12, ((i % 12) + 1) / 12, (((i / 12) | 0) + 1) / 12);
      return f;
    };
    if (!regions && !again && s.newer && P.kind !== 3 && P.kind !== 2 && c.t - s.cutAt > 1.6) {
      const f = seen();
      let d = 0,
        m = 0.02;
      for (let i = 0; i < 144; i++) ((d += Math.abs(f[i] - s.saw[i])), (m += s.saw[i] / 144));
      again = d / 144 / m > 0.45;
    }
    s.newer = false;
    if (again) {
      const next = cutUp(P, sa, s.detail, spots),
        jump = s.how !== how || !s.cur;
      s.how = how;
      s.cutAt = c.t;
      s.saw = seen();
      // a setting has the last word: a new set still waiting its turn was cut for the old settings
      if (jump) (this.take(s, next, true), (s.next = null));
      else s.next = next;
    }
    if (s.next) {
      // the pieces that will not be there any more go home first; then the new ones open from the same place
      const stay = new Set(s.next.cells.map(nameOf));
      let busy = false;
      for (const x of s.cur.cells)
        if (!stay.has(x.name)) {
          x.k = Math.max(0, x.k - dt * 1.4);
          if (x.k > 0) busy = true;
        }
      if (!busy) (this.take(s, s.next, false), (s.next = null));
    } else for (const x of s.cur.cells) x.k = Math.min(1, x.k + dt * 0.7);

    // which pieces have a box: it takes a little more to get one than to keep it, so none flickers
    const least = 0.01 + 0.3 * (1 - P.wsens) ** 2,
      score = [1, 2, 4].includes(P.where) ? s.place : P.where === 5 && c.ins[5] ? s.maskMap : null;
    for (const x of s.cur.cells) {
      const threshold = least * (x.has ? 0.55 : 1);
      x.has = !x.out && (x.region ? x.region.opacity > threshold : !score || score(x.u0, x.v0, x.u1, x.v1) > threshold);
      x.w = x.w === undefined ? +x.has : Math.max(0, Math.min(1, x.w + dt * (x.has ? 5 : -2.5)));
    }

    // 3
    this.pose(c, s, P, sa);
    const cells = s.cur.cells,
      N = cells.length;
    s.n = N;
    if (!s.cellTex) {
      s.cellTex = gl.createTexture();
      s.cellN = 0;
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, s.cellTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, FW, N, 0, gl.RGBA, gl.FLOAT, s.data.subarray(0, N * FW * 4));
    e._tp(s.cellTex, gl.NEAREST);
    if (P.mode === 1 && s.mapOf !== s.cur) {
      const px = (s.mapBytes ||= new Uint8Array(512 * 512 * 4));
      cells.forEach((x, i) => {
        for (let y = Math.floor(x.v0 * 512); y < Math.min(512, Math.ceil(x.v1 * 512)); y++)
          for (let u = Math.floor(x.u0 * 512); u < Math.min(512, Math.ceil(x.u1 * 512)); u++) {
            const k = (y * 512 + u) * 4;
            px[k] = i & 255;
            px[k + 1] = i >> 8;
          }
      });
      s.mapTex = e.uploadBytes(s.mapTex, 512, 512, px);
      s.mapOf = s.cur;
    }

    // the camera: straight on and filling the frame at 0, where it has been put from halfway up
    const o = dragOrbit(c, P, { turn: 1.4, minZoom: 0.3, maxZoom: 5 }),
      cm = ss(0, 0.5, P.master),
      fov = Math.max(2, P.fov * P.persp) * DEG,
      tan = Math.tan(fov / 2),
      dist = (Math.max(1, sa / asp) / tan) * (1 + (P.dist / o.zm - 1) * cm),
      yaw = ((P.orbit + P.auto * c.t) * DEG + o.dy) * cm,
      pitch = Math.max(-1.5, Math.min(1.5, P.elev * DEG + o.dp)) * cm,
      eye = [Math.sin(yaw) * Math.cos(pitch) * dist, Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist],
      fwd = V3.norm(V3.sub([0, 0, 0], eye)),
      far = dist + 9,
      VP = mul4(perspective(fov, asp, Math.max(dist * 0.08, dist - 9), far), lookAt(eye, [0, 0, 0])),
      view = { uEye: eye, uFwd: fwd, uFar: Math.min(far, dist + 2.5), uSa: sa, uInner: P.inner, uPull: P.pull, uHasDisp: c.ins[4] ? 1 : 0 };
    const tex = { uCells: s.cellTex, uAna: ana.tex, uDisp: c.ins[4]?.tex || e.black, uS: src.tex };

    // 4
    const eps = (0.7 / out.h) * 2 * (dist * tan),
      n = Math.max(2, Math.round(Math.min(P.mesh, Math.sqrt((90000 * q) / N)))),
      L = Math.round(P.layers),
      dots = Math.round(P.dens * q);
    const pieces = mode => {
      const use = (key, vert, frag) => {
        const p = e.program('cells:' + key, { vert, frag });
        if (!p) return (c.fail(), null);
        gl.useProgram(p.prog);
        setMat(e, p, 'uVP', VP);
        return p;
      };
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      const common = { ...view, uClip: P.clip ? 1 : 0, uMode: mode, uKind: P.mode, uShade: P.shade, uEps: eps * 0.5, uN: n, uLay: L };
      if (P.mode === 2) {
        const p = use('layer', LAYER_VERT, FRAG);
        if (!p) return;
        e.setUniforms(p, { ...common, uL: 1 }, tex);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, N * L);
        return;
      }
      const p = use('slab', SLAB_VERT, FRAG);
      if (!p) return;
      e.setUniforms(p, { ...common, uL: -1 }, tex);
      // a cloud needs only the front of the slab, to dissolve from
      gl.drawArraysInstanced(gl.TRIANGLES, 0, P.mode === 1 ? n * n * 6 : n * n * 6 + 6 + n * 24, N);
      if (P.mode === 1) {
        const d = use('dots', PT_VERT, PT_FRAG);
        if (!d) return;
        const gap = Math.sqrt((4 * sa) / dots) * (out.h / (2 * dist * tan));
        e.setUniforms(d, { ...common, uSeed: P.seed, uSize: P.psize * gap * 1.25, uDist: dist }, { ...tex, uMap: s.mapTex });
        gl.drawArrays(gl.POINTS, 0, dots);
      }
    };
    const clear = col => {
      gl.disable(gl.SCISSOR_TEST);
      gl.depthMask(true);
      gl.clearDepth(1);
      gl.clearColor(...col, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    };
    // At exactly 0 it is the picture itself: no graphics chip places a corner more finely than a fraction of a pixel,
    // and that would soften it by a hair
    const whole = P.master <= 0 && Math.abs(sa / asp - 1) < 0.01;
    if (whole) e.pass('cells:copy', COPY, out, {}, { uT: in0?.tex || e.black });
    else {
      e.aa(out, true);
      clear(hexRGB(P.bg));
      pieces(0);
    }
    // 5 what is behind a piece shows through it faintly, as through glass
    const m = this.wires(c, s, P, sa, eye, dist);
    if (m.n) {
      const with_ = { ref: dist, persp: 0.45, bias: 0.0004 };
      const dim = k => {
        for (let i = 0; i < m.n; i++) m.d[i * 12 + 11] *= k;
      };
      dim(0.22);
      m.draw(e, out.w, out.h, VP, with_);
      dim(1 / 0.22);
      m.draw(e, out.w, out.h, VP, { ...with_, depth: true });
    }
    if (!whole) e.aaDone(out);

    // the other outputs, only those something is wired to
    const again2 = (name, mode) => {
      const r = keep(c, name, out.w, out.h, { depth: true });
      gl.bindFramebuffer(gl.FRAMEBUFFER, r.fbo);
      gl.viewport(0, 0, r.w, r.h);
      clear([0, 0, 0]);
      pieces(mode);
      gl.disable(gl.DEPTH_TEST);
      return r;
    };
    gl.disable(gl.DEPTH_TEST);
    setPorts(c, [
      c.wants(1) && again2('dep', 1),
      c.wants(2) && again2('ids', 2),
      c.wants(3) && this.solid(c, s, P, sa, ana, src),
      c.wants(4) && this.frame(s, P),
    ]);
  },

  // a new set of pieces; those that were there before carry on exactly where they were
  take(s, next, open) {
    const old = new Map((s.cur?.cells || []).map(x => [x.name, x]));
    for (const x of next.cells) {
      x.name = nameOf(x);
      const was = old.get(x.name);
      if (was) x.key = was.key;
      x.k = was ? was.k : open ? 1 : 0;
      if (was) ((x.w = was.w), (x.has = was.has));
      x.id = x.fragmentId ?? (100 + (((x.key >>> 0) * 7919) % 900));
    }
    // which of them touch, for the links
    const C = next.cells,
      E = 1e-4,
      links = [];
    for (let i = 0; i < C.length; i++)
      for (let j = i + 1; j < C.length; j++) {
        const a = C[i],
          b = C[j],
          ox = Math.min(a.u1, b.u1) - Math.max(a.u0, b.u0),
          oy = Math.min(a.v1, b.v1) - Math.max(a.v0, b.v0);
        if ((Math.abs(ox) < E && oy > E) || (Math.abs(oy) < E && ox > E)) links.push([i, j]);
      }
    next.links = links;
    s.cur = next;
    if (s.data?.length !== C.length * FW * 4) s.data = new Float32Array(C.length * FW * 4);
  },

  // Where every piece and every box is at this moment. Everything about a piece comes from its key and the clocks, so
  // it moves the same way each time, and all of it is multiplied by a, which is 0 when the piece is home.
  pose(c, s, P, sa) {
    const { cells, groups } = s.cur,
      D = s.data,
      N = cells.length,
      mode = P.lattice | 0,
      still = mode === 0,
      style = P.anim | 0,
      rr = P.rrand,
      cyc = s.clock / (style === 9 ? P.period * 0.5 : P.period) + 0.36;
    const f = style === 8 ? fingers(c.app, c.t * P.aspeed, true)[0] : null;
    const G3 = groups.map((g, i) => {
      if (mode !== 4) return null;
      const k = hsh(i * 77 + (P.seed | 0), 5),
        w = (P.crot || 24) * DEG * Math.sin(s.clock * (0.25 + 0.3 * k) + k * TAU);
      return {
        c: [(g[0] + g[2] - 1) * sa, g[1] + g[3] - 1, 0],
        a: [w * (hsh(i, 6) - 0.5), w * (hsh(i, 7) > 0.5 ? 1 : -1), 0],
      };
    });
    for (let i = 0; i < N; i++) {
      const x = cells[i],
        h = n => hsh(x.key, n),
        cu = (x.u0 + x.u1) / 2,
        cv = (x.v0 + x.v1) / 2,
        cx = (cu * 2 - 1) * sa,
        cy = cv * 2 - 1,
        hw = (x.u1 - x.u0) * sa,
        hh = x.v1 - x.v0,
        size = Math.sqrt(hw * hh);
      // how open it is
      const rad = Math.hypot(cx, cy) / Math.hypot(sa, 1),
        order = style === 1 ? (1 - cv) * 0.92 + cu * 0.08 : style === 2 ? (cu + 1 - cv) / 2 : style === 3 ? cu : style === 5 ? rad : h(20),
        spread = [2, 3, 5].includes(style) ? 0.9 : 0.2,
        ph = cyc - P.stagger * spread * (order - 0.5),
        y = ph - Math.floor(ph);
      let a = 1 - P.recon * (1 - ss(0.06, 0.32, y) * (1 - ss(0.8, 0.98, y)));
      if (style === 1) {
        const d = order - (cyc - Math.floor(cyc)) * 1.5 + 0.25;
        a = 1 - P.recon * (1 - ss(0.32 + P.stagger * 0.3, 0.08, Math.abs(d)));
      } else if (style === 3) a *= 0.12 + 0.88 * ss(-0.7, 0.7, Math.sin(s.clock * 0.9 - (cx * 0.8 + cy * 0.35) * (1 + P.stagger * 3)));
      else if (style === 4) a *= ss(-0.35, 0.35, Math.sin(s.clock * 0.7 + (x.par ? Math.PI : 0)));
      else if (f) a *= ss(0.1, 0.45 + 0.3 * P.stagger, Math.hypot((f.x - cu) * sa, f.y - cv) / Math.max(sa, 1));
      // Use the matching sample directly. The GPU mask readback can lag by several frames.
      const own = x.k * ss(0.25, 1, x.w) * (x.region?.opacity ?? s.maskMap(x.u0, x.v0, x.u1, x.v1));
      a *= P.master * own;
      x.a = a;
      // how far its picture has turned
      const w = 1 + rr * (0.3 + 1.9 * h(1) * h(1) - 0.75),
        p = s.rot * 0.62 * w + (1 - P.sync) * TAU * h(2),
        sg = P.rdir === 0 ? (h(3) > 0.5 || rr === 0 ? 1 : -1) : P.rdir === 3 ? (x.par ? -1 : 1) : P.rdir === 2 ? -1 : 1,
        osc = (v, n) => {
          if (style === 6) {
            // steps: hold, snap to the next position, hold
            const st = v * 0.9,
              k = Math.floor(st),
              at = j => Math.round(hsh(P.sync === 1 ? P.seed | 0 : x.key, 300 + n * 50 + ((j % 40) + 40)) * 4 - 2) / 2;
            return at(k) + (at(k + 1) - at(k)) * ss(0, 0.28, st - k);
          }
          if (style === 7) return Math.sin(v * 0.6 + cx * 2.1 + n) * 0.6 + Math.sin(v * 1.13 - cy * 2.7 + n * 2.3) * 0.4;
          const b = P.rdir === 1 || P.rdir === 2 ? (1 - Math.cos(v)) / 2 : Math.sin(v);
          // some slow down in the middle, some rest at each end
          return h(4) < 0.35 * rr ? b * b * b : h(4) > 1 - 0.35 * rr ? Math.max(-1, Math.min(1, b * 1.35)) * (1 - 0.1 * b * b) : b;
        },
        gain = n => 1 + rr * (1.5 * h(n) - 0.75),
        by = s.turnMap(x.u0, x.v0, x.u1, x.v1) * a * sg * DEG,
        lag = (1 - P.sync) * rr;
      const ax = P.rx * osc(p * 0.77 + lag * h(5) * 5, 1) * gain(6) * by,
        ay = P.ry * osc(p, 2) * gain(7) * by,
        az = P.rz * osc(p * 0.59 + lag * h(8) * 5, 3) * gain(9) * by;
      x.ang = ay / DEG;
      const T = turn(ax, ay, az);
      // the box: as deep as the piece is big, some much deeper, always with the flat picture inside it
      const zf = Math.max(0.004, P.thick * size * (0.55 + 0.9 * h(10) * h(10) + 0.25 * h(11))),
        zb = Math.max(0.004, P.thick * size * (0.55 + 0.9 * h(12) * h(12) + 0.25 * h(13)));
      const body = P.vol * size * (1 + rr * 0.5 * (h(14) - 0.5)),
        deep = size * (1 + rr * 0.6 * (h(15) - 0.5));
      let sc = P.iscale * (1 - 0.18 * rr * h(16) * (P.iscale < 1 ? 1 : 0));
      if (P.fit) {
        const e3 = [hw, hh, (body + P.inner * deep) * 0.5 * a],
          r = k => Math.abs(T[k]) * e3[0] + Math.abs(T[k + 1]) * e3[1] + Math.abs(T[k + 2]) * e3[2];
        sc *= Math.min(1, hw / r(0), hh / r(3), Math.min(zf, zb) / Math.max(1e-4, r(6)));
      }
      sc = 1 + (sc - 1) * ss(0, 0.35, a);
      // a piece without a box can be left out altogether, but not when the picture is to be whole
      if (P.where && P.rest === 1) sc *= Math.max(1e-4, 1 - (1 - ss(0, 0.4, x.w)) * ss(0, 0.15, P.master));
      const pi = P.pivot === 7 ? Math.floor(h(17) * 7) : P.pivot | 0,
        pv = [PIVOT[pi][0] * hw, PIVOT[pi][1] * hh, PIVOT[pi][2] * size],
        tp = app3(T, pv).map((v, k) => pv[k] - v * sc);

      // the box in space. A still lattice only listens to the master control; the others move with their piece
      const am = still ? P.master * (x.k > 0 ? 1 : 0) * ss(0, 1, x.w) : a,
        ex = P.expl + (mode === 3 ? 0.3 : 0),
        t2 = s.clock * 0.6 + h(21) * TAU,
        wob = still ? 0 : 1,
        off = [
          cx * (P.sep + ex * (0.5 + 0.9 * h(22))) + P.cdisp * 0.22 * (h(24) - 0.5 + wob * 0.6 * Math.sin(t2)),
          cy * (P.sep + ex * (0.5 + 0.9 * h(23))) + P.cdisp * 0.22 * (h(25) - 0.5 + wob * 0.6 * Math.cos(t2 * 0.83)),
          ex * 1.7 * (h(26) - 0.5) +
            P.cdisp * (h(27) - 0.5 + wob * 0.35 * Math.sin(t2 * 0.71 + 1)) +
            (style === 5 && !still ? 0.35 * rad : 0),
        ].map(v => v * am);
      if (x.region) off[2] += (x.region.z - 0.5) * P.zfollow * a;
      if (mode === 2) {
        const b = 0.09 * a * Math.sin(s.clock * 2.1 + rad * 5 + h(28) * 2);
        off[0] += cx * b;
        off[1] += cy * b;
        off[2] += b * 1.5;
      }
      let Bx = ONE;
      if (P.crot > 0 && mode !== 4) {
        const w2 = P.crot * DEG * am * (still ? 1 : Math.sin(s.clock * (0.3 + 0.5 * h(29)) + h(30) * TAU));
        Bx = turn(w2 * (h(31) - 0.5) * 2, w2 * (h(32) - 0.5) * 2, w2 * (h(33) - 0.5));
      }
      let M = T,
        mt = tp,
        ms = sc,
        o3 = [cx + off[0], cy + off[1], off[2]];
      if (mode === 1) {
        // the box takes the piece's turn, about the piece's pivot, and the piece only its scale
        const r = app3(T, pv).map((v, k) => pv[k] - v);
        o3 = o3.map((v, k) => v + r[k]);
        Bx = mul3(Bx, T);
        M = ONE;
        mt = pv.map(v => v * (1 - sc));
      }
      const g = G3[x.grp];
      if (g) {
        const R3 = turn(g.a[0] * a, g.a[1] * a, 0),
          r = app3(R3, [o3[0] - g.c[0], o3[1] - g.c[1], o3[2]]);
        o3 = [g.c[0] + r[0], g.c[1] + r[1], r[2]];
        Bx = mul3(R3, Bx);
        g.R = R3;
        g.am = a;
      }
      let k = i * FW * 4;
      D[k] = x.u0;
      D[k + 1] = x.v0;
      D[k + 2] = x.u1;
      D[k + 3] = x.v1;
      for (let r = 0; r < 3; r++) {
        for (let j = 0; j < 3; j++) {
          D[k + 4 + r * 4 + j] = M[r * 3 + j] * ms;
          D[k + 16 + r * 4 + j] = Bx[r * 3 + j];
        }
        D[k + 7 + r * 4] = mt[r];
        D[k + 19 + r * 4] = o3[r];
      }
      k += 28;
      D[k] = a;
      D[k + 1] = deep;
      D[k + 2] = body;
      D[k + 3] = zb;
      D[k + 4] = zf;
      D[k + 5] = x.id;
      x.h = [hw, hh, zb, zf];
    }
    s.G3 = G3;
  },

  wires(c, s, P, sa, eye, dist) {
    const m = (s.marks ||= new Marks()).clear(),
      all = ss(0, 0.08, P.master) * P.wop;
    if (all <= 0 || P.wvis <= 0) return m;
    const { cells, links, groups } = s.cur,
      D = s.data,
      col = hexRGB(P.wcol),
      row = (k, p) => D[k] * p[0] + D[k + 1] * p[1] + D[k + 2] * p[2] + D[k + 3],
      toSpace = (i, p) => {
        const k = i * FW * 4 + 16;
        return [row(k, p), row(k + 4, p), row(k + 8, p)];
      },
      toBox = (i, p) => {
        const k = i * FW * 4 + 4;
        return [row(k, p), row(k + 4, p), row(k + 8, p)];
      },
      // fainter the further away it is, so near and far lines come apart
      far = p => Math.max(0.35, Math.min(1.15, 1 + (dist - Math.hypot(p[0] - eye[0], p[1] - eye[1], p[2] - eye[2])) * 0.45));
    const cage = (at, al, w) => {
      for (let i = 0; i < 8; i++)
        for (const b of [1, 2, 4]) if (!(i & b)) m.line(at[i], at[i | b], col, al * (far(at[i]) + far(at[i | b])) * 0.5, w);
    };
    const shown = cells.map(x => x.w > 0.01 && hsh(x.key, 40) < P.wvis),
      ends = cells.map((x, i) => {
        const [hw, hh, zb, zf] = x.h;
        return Array.from({ length: 8 }, (_, j) => toSpace(i, [j & 1 ? hw : -hw, j & 2 ? hh : -hh, j & 4 ? zf : -zb]));
      });
    cells.forEach((x, i) => {
      if (!shown[i]) return;
      const on = all * ss(0, 0.6, x.w),
        at = ends[i],
        h = n => hsh(x.key, n),
        [hw, hh, zb, zf] = x.h;
      cage(at, on * 0.62, P.lw);
      if (P.msize > 0)
        for (let j = 0; j < 8; j++)
          if (j & 4 || h(41 + j) < 0.35) m.mark(4, at[j], col, Math.min(1, on * 1.7) * far(at[j]), P.msize * (j & 4 ? 1 : 0.7));
      // a box inside the box, round the piece itself, which goes with it
      if (h(50) < P.nest && x.a > 0.01) {
        const k = 0.45 + 0.4 * h(51),
          z = Math.min(zb, zf) * k * x.a;
        cage(
          Array.from({ length: 8 }, (_, j) => toSpace(i, toBox(i, [j & 1 ? hw * k : -hw * k, j & 2 ? hh * k : -hh * k, j & 4 ? z : -z]))),
          on * 0.42 * Math.min(1, x.a * 3),
          P.lw * 0.7,
        );
      }
      // a diagonal over one side
      if (h(52) < P.conn * 0.6) {
        const [p, q] = [
          [4, 7],
          [5, 6],
          [1, 7],
          [2, 4],
        ][Math.floor(h(53) * 4)];
        m.line(at[p], at[q], col, on * 0.3 * far(at[p]), P.lw * 0.6);
      }
      // a measuring line, standing off one edge, with its two ends and a tick for every tenth of the picture
      if (h(54) < P.conn * 0.55) {
        const up = h(55) > 0.5,
          d = 0.035 + 0.05 * h(56),
          a = up ? [-hw - d, -hh, zf] : [-hw, hh + d, zf],
          b = up ? [-hw - d, hh, zf] : [hw, hh + d, zf],
          tick = (p, l) => {
            const e = up ? [p[0] + l, p[1], p[2]] : [p[0], p[1] - l, p[2]];
            m.line(toSpace(i, p), toSpace(i, e), col, on * 0.5, P.lw * 0.6);
          },
          len = up ? hh : hw;
        m.line(toSpace(i, a), toSpace(i, b), col, on * 0.5, P.lw * 0.6);
        tick(a, d);
        tick(b, d);
        for (let t = 0.1; t < len * 2; t += 0.1) tick(up ? [a[0], -hh + t, zf] : [-hw + t, a[1], zf], 0.012);
      }
      if (x.region && P.sparks && x.a > 0) {
        const { vx, vy } = x.region, speed = Math.min(1, Math.hypot(vx, vy) * 5);
        for (let j = 0; j < 6; j++) {
          const age = (s.clock * 1.5 + h(80 + j)) % 1;
          const strength = speed * x.a * P.sparks * (1 - age);
          if (strength < 0.01) continue;
          const start = at[4 + (j % 4)];
          const point = [start[0] - vx * age * 0.4, start[1] - vy * age * 0.4 + age * (h(90 + j) - 0.5) * 0.15,
            start[2] + age * h(100 + j) * 0.16];
          m.mark(1, point, col, on * strength, 2 + h(110 + j) * 4);
        }
      }
      if (h(57) < P.labels) {
        const p = toSpace(i, [0, 0, 0]);
        m.text(at[6], String(x.id), col, Math.min(1, on * 1.8), 15, 7, -17);
        m.text(at[6], `${signed(p[0])} ${signed(p[1])} ${signed(p[2])}`, col, on * 1.1, 11, 7, -31);
        if (h(58) < 0.5) m.text(at[4], `R ${signed(x.ang, 1)}`, col, on * 1.1, 11, 7, 6);
      }
    });
    // from box to box: nearest corners of two that touch. Elastic ones are all there, and thin out as they stretch
    const el = (P.lattice | 0) === 2;
    links.forEach(([i, j], n) => {
      const r = hsh(cells[i].key ^ cells[j].key, 60);
      if (!shown[i] || !shown[j] || (!el && r > P.conn * 0.7) || (el && r > 0.35 + P.conn)) return;
      const on = all * ss(0, 0.6, Math.min(cells[i].w, cells[j].w)),
        ks = el ? [4, 5, 6, 7, 0, 3] : [4 + (n % 4)];
      for (const k of ks) {
        let best = null,
          bd = 1e9;
        for (let q = 0; q < 8; q++) {
          const d = Math.hypot(ends[i][k][0] - ends[j][q][0], ends[i][k][1] - ends[j][q][1], ends[i][k][2] - ends[j][q][2]);
          if (d < bd) ((bd = d), (best = ends[j][q]));
        }
        if (bd > 1e-3 && (!el || bd < 0.9)) m.line(ends[i][k], best, col, on * (el ? 0.7 / (1 + bd * 2.5) : 0.38), P.lw * (el ? 0.8 : 0.6));
      }
    });
    if ((P.lattice | 0) === 4)
      groups.forEach((g, i) => {
        const q = s.G3[i];
        if (!q?.R || !cells.some(x => x.grp === i && x.w > 0.5)) return;
        const hw = (g[2] - g[0]) * sa * 1.02,
          hh = (g[3] - g[1]) * 1.02,
          z = P.thick * Math.sqrt(hw * hh) * 0.6;
        cage(
          Array.from({ length: 8 }, (_, j) => app3(q.R, [j & 1 ? hw : -hw, j & 2 ? hh : -hh, j & 4 ? z : -z]).map((v, k) => v + q.c[k])),
          all * 0.75,
          P.lw * 1.2,
        );
      });
    return m;
  },

  // the pieces as real 3D shapes with the picture on them, for Material, the shape tools and Render 3D
  solid(c, s, P, sa, ana, src) {
    const N = s.cur.cells.length,
      K = 6,
      V = (K + 1) * (K + 1),
      per = V + 4,
      map = keep(c, 'gmap', 128, 128);
    c.eng.pass(
      'cells:lift',
      LIFT,
      map,
      { uPull: P.pull, uHasDisp: c.ins[4] ? 1 : 0 },
      { uAna: ana.tex, uDisp: c.ins[4]?.tex || c.eng.black },
    );
    const Z = readFloats(c, map),
      pos = new Float32Array(N * per * 3),
      nrm = new Float32Array(N * per * 3),
      uv = new Float32Array(N * per * 2),
      D = s.data;
    if (s.gN !== N) {
      s.gN = N;
      s.gIdx = new Uint32Array(N * (K * K * 6 + 6));
      let w = 0;
      for (let i = 0; i < N; i++) {
        const b = i * per;
        for (let y = 0; y < K; y++)
          for (let x = 0; x < K; x++) {
            const a = b + y * (K + 1) + x;
            for (const v of [a, a + 1, a + K + 2, a, a + K + 2, a + K + 1]) s.gIdx[w++] = v;
          }
        for (const v of [0, 2, 1, 1, 2, 3]) s.gIdx[w++] = b + V + v;
      }
      s.gEm = new Uint8Array(w / 3).fill(3);
    }
    const at = (o, k, p, w) => D[o + k] * p[0] + D[o + k + 1] * p[1] + D[o + k + 2] * p[2] + D[o + k + 3] * w,
      put = (i, v, u, t, z, nz) => {
        const o = i * FW * 4,
          x = s.cur.cells[i],
          p = [(u - (x.u0 + x.u1) / 2) * 2 * sa, (t - (x.v0 + x.v1) / 2) * 2, z],
          b = [at(o, 4, p, 1), at(o, 8, p, 1), at(o, 12, p, 1)],
          m = [at(o, 4, [0, 0, nz], 0), at(o, 8, [0, 0, nz], 0), at(o, 12, [0, 0, nz], 0)],
          k = i * per + v;
        for (let r = 0; r < 3; r++) {
          pos[k * 3 + r] = at(o, 16 + r * 4, b, 1);
          nrm[k * 3 + r] = at(o, 16 + r * 4, m, 0);
        }
        uv[k * 2] = u;
        uv[k * 2 + 1] = t;
      };
    s.cur.cells.forEach((x, i) => {
      const o = i * FW * 4 + 28,
        a = D[o];
      for (let y = 0; y <= K; y++)
        for (let q = 0; q <= K; q++) {
          const u = x.u0 + ((x.u1 - x.u0) * q) / K,
            t = x.v0 + ((x.v1 - x.v0) * y) / K,
            l = Z[(Math.min(127, (t * 128) | 0) * 128 + Math.min(127, (u * 128) | 0)) * 4];
          put(i, y * (K + 1) + q, u, t, (l - 0.5) * P.inner * D[o + 1] * a, 1);
        }
      for (let k = 0; k < 4; k++)
        put(i, V + k, k & 1 ? x.u1 : x.u0, k & 2 ? x.v1 : x.v0, -(D[o + 2] + P.inner * D[o + 1] * 0.5) * a - 0.001, -1);
    });
    s.slot ||= {};
    const mesh = {
      pos,
      nrm,
      uv,
      idx: s.gIdx,
      em: s.gEm,
      n: N * per,
      t: s.gIdx.length / 3,
      id: newId(),
      bounds: boundsOf(pos),
      slot: s.slot,
      open: true,
    };
    return {
      ...emptyScene(),
      items: [{ mesh, xf: I4(), mat: { kind: 0, col: [1, 1, 1], rough: 0.8, metal: 0, emit: 0, tex: src.tex, live: true } }],
    };
  },
  // the boxes as thin rods
  frame(s, P) {
    const cells = s.cur.cells,
      D = s.data,
      inst = new Float32Array(cells.length * 12 * 16),
      w = 0.0035 * P.lw;
    let k = 0;
    cells.forEach((x, i) => {
      if (x.w < 0.3) return void (k += 192);
      const o = i * FW * 4 + 16,
        [hw, hh, zb, zf] = x.h,
        half = [hw, hh, (zb + zf) / 2];
      for (let ax = 0; ax < 3; ax++)
        for (let j = 0; j < 4; j++) {
          const b = (ax + 1) % 3,
            d = (ax + 2) % 3,
            p = [0, 0, (zf - zb) / 2],
            sz = [w, w, w];
          p[b] += half[b] * (j & 1 ? 1 : -1);
          p[d] += half[d] * (j & 2 ? 1 : -1);
          sz[ax] = half[ax] * 2;
          for (let r = 0; r < 3; r++) {
            for (let q = 0; q < 3; q++) inst[k + q * 4 + r] = D[o + r * 4 + q] * sz[q];
            inst[k + 12 + r] = D[o + r * 4] * p[0] + D[o + r * 4 + 1] * p[1] + D[o + r * 4 + 2] * p[2] + D[o + r * 4 + 3];
          }
          inst[k + 15] = 1;
          k += 16;
        }
    });
    s.rod ||= box(1, 1, 1);
    return {
      ...emptyScene(),
      items: [{ mesh: s.rod, xf: I4(), inst, mat: { kind: 0, col: hexRGB(P.wcol), rough: 0.6, metal: 0, emit: 0.6 } }],
    };
  },
});
const LIFT = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uAna,uDisp; uniform float uPull,uHasDisp;
void main(){ float d=textureLod(uAna,vUv,2.2).a-.45; if(uHasDisp>.5) d+=dot(texture(uDisp,vUv).rgb,vec3(1./3.))-.5; o=vec4(vec3(.5+.5*tanh(d*uPull*2.2)),1.); }`;
