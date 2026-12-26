// Data art: a file of data drawn as a picture, every row of it at once. A row becomes a line, a dot, a tower or a hair,
// and columns decide how tall, what colour and how big it is.
//   Data file    the picture, in seven styles, all fed from the same two small tables on the graphics chip
//   Data signal  one column of the same file as a moving value, to drive any slider
import { R, S, C, B, G, T, W, hexRGB } from '../kit.js';
import { dragOrbit } from '../touch.js';
import { setMat } from '../r3d.js';
import { keep, dropKept, setPorts, orbitCam, Marks, quality, NDC, bitScene } from '../fields.js';
import { demoData } from '../data.js';

export const DATA_NODES = [];
export const DATA = new Map(); // node id -> what readData() gave
const dataOf = id => DATA.get(id) || demoData(),
  c01 = x => Math.max(0, Math.min(1, x)),
  fract = x => x - Math.floor(x),
  TAU = Math.PI * 2,
  TW = 1024, // the tables are this wide
  STREAMS = 10; // most columns drawn as flowing lines

// ---------------------------------------------------------------- which column does what
// Numbers that only count or name things (1, 2, 3...; an id, a postcode) say nothing about how big something is
const isCount = c => {
  const words = c.name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  if (
    /(^|[^a-z])(id|ids|uid|uuid|key|index|idx|row|zip|postcode|phone|code|#|no\.?|nr|num|number|ticket|order|position|deal|trade|magic|account|serial|invoice|ref|reference)([^a-z]|$)/.test(
      words,
    )
  )
    return true;
  if (c.v.length < 4) return false;
  // whole numbers that only ever go one way, never twice the same: a running number, or a clock
  if (c.v.length > 20) {
    let up = 0,
      down = 0,
      whole = true;
    for (let i = 1; i < c.v.length; i++) {
      if (c.v[i] > c.v[i - 1]) up++;
      else if (c.v[i] < c.v[i - 1]) down++;
      if (Number.isFinite(c.v[i]) && c.v[i] % 1) whole = false;
    }
    if (whole && Math.max(up, down) > (c.v.length - 1) * 0.98) return true;
  }
  for (let i = 1; i < Math.min(c.v.length, 200); i++) if (c.v[i] - c.v[i - 1] !== c.v[1] - c.v[0]) return false;
  return c.v[1] !== c.v[0];
};
function roles(d, P) {
  if (!d.auto) {
    const alive = d.cols.filter(c => c.max > c.min),
      nums = alive.filter(c => c.type === 'number'),
      good = nums.filter(c => !isCount(c)),
      words = alive.filter(c => c.type === 'word'),
      few = words.find(c => c.words.length <= 24),
      dates = alive.filter(c => c.type === 'date'),
      N = good.length ? good : nums.length ? nums : [...dates, ...words],
      any = N[0] || d.cols[0],
      find = r => N.find(c => r.test(c.name));
    // where and when something was says less about it than how much of it there was
    const where = c => /(^|[^a-z])(year|month|day|hour|lat|latitude|lon|lng|longitude|x|y)([^a-z]|$)/i.test(c.name),
      first = /profit|p&l|pnl|revenue|sales|earn|income|gain|return|spent|cost/i,
      much = /mag|amount|total|sales|sold|price|value|count|score|temp|played|duration|size|weight|population|steps|rate/i;
    const h = N.find(c => !where(c) && first.test(c.name)) || N.find(c => !where(c) && much.test(c.name)) || N.find(c => !where(c)) || any,
      rest = N.filter(c => c !== h).sort((a, b) => where(a) - where(b));
    d.auto = {
      co: dates[0] || null,
      ch: h,
      cc: rest[0] || few || words[0] || h,
      cs: rest[1] || rest[0] || h,
      cx: find(/(^|[^a-z])(lon|lng|longitude|x)([^a-z]|$)/i) || h,
      cy: find(/(^|[^a-z])(lat|latitude|y)([^a-z]|$)/i) || rest[0] || h,
      cz: rest[1] || few || rest[0] || h,
      cl: words.find(c => c.words.length > d.n * 0.3 || c.words.length > 40) || dates[0] || words[0] || null,
      many: N.slice(0, STREAMS),
    };
  }
  const o = {};
  for (const k of ['co', 'ch', 'cc', 'cs', 'cx', 'cy', 'cz', 'cl'])
    o[k] = P[k] ? d.cols.find(c => c.name === P[k]) || d.auto[k] : d.auto[k];
  if (P.co === '-') o.co = null;
  return o;
}
// a column from 0 to 1; an empty cell stays below 0
function spread(c, how) {
  const n = c.v.length,
    o = new Float32Array(n);
  if (c.max === c.min) return o.fill(0.5);
  if (how === 2) {
    const s = Float64Array.from(c.v.filter(Number.isFinite)).sort(),
      at = x => {
        let a = 0,
          b = s.length;
        while (a < b) {
          const m = (a + b) >> 1;
          if (s[m] < x) a = m + 1;
          else b = m;
        }
        return a;
      };
    for (let i = 0; i < n; i++) o[i] = Number.isFinite(c.v[i]) ? at(c.v[i]) / Math.max(1, s.length - 1) : -1;
    return o;
  }
  let lo = c.min,
    hi = c.max;
  if (how === 1 && c.type === 'number' && n > 60) {
    const s = Float64Array.from(c.v.filter(Number.isFinite)).sort();
    const a = s[Math.floor(s.length * 0.01)],
      b = s[Math.ceil(s.length * 0.99) - 1];
    if (b > a) ((lo = a), (hi = b));
  }
  for (let i = 0; i < n; i++) o[i] = Number.isFinite(c.v[i]) ? c01((c.v[i] - lo) / (hi - lo)) : -1;
  return o;
}
const DAY = 86400000;
export function say(c, i) {
  const v = c?.v[i];
  if (!Number.isFinite(v)) return '';
  if (c.type === 'word') return c.words[v];
  if (c.type === 'date') {
    const s = new Date(v).toISOString();
    return c.max - c.min < DAY && c.min < DAY
      ? s.slice(11, 16)
      : c.max - c.min < 3 * DAY
        ? s.slice(5, 16).replace('T', ' ')
        : s.slice(0, 10);
  }
  const a = Math.abs(v);
  return a >= 1e6
    ? (v / 1e6).toFixed(1) + 'M'
    : a >= 1e4
      ? Math.round(v).toLocaleString('en-US')
      : String(+v.toFixed(a < 1 ? 3 : a < 100 ? 2 : 0));
}
// only the letters the read-outs can draw
const plain = s =>
  String(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, '?');

// ---------------------------------------------------------------- colours
const PALS = [
  ['Ember', '#1f2a6b', '#8e2f8f', '#ff6b4a', '#ffe08a'],
  ['Ocean', '#12325e', '#1c7fa6', '#6fe0c8', '#f4fff0'],
  ['Aurora', '#2b1a5e', '#2f7f8f', '#5fe08a', '#f2ffb0'],
  ['Candy', '#4a3aff', '#ff4fa3', '#ffb23e', '#fff3c4'],
  ['Rose', '#3a1030', '#a8325f', '#ff8fa3', '#ffe9e0'],
  ['Heat (cold to hot)', '#2f6bff', '#8fd0ff', '#ffc46b', '#ff3b2f'],
  ['One light', '#20242c', '#6a7484', '#c4ccd8', '#ffffff'],
  ['Print (dark inks for paper)', '#1b2a49', '#1f6f78', '#d1495b', '#edae49'],
];
const STYLES = ['Radial bloom', 'Galaxy', 'Landscape', 'Flowing lines', 'Towers', 'Cloud (a real 3D chart)', 'Hair (a drawing)'];

// ---------------------------------------------------------------- the shaders
const COMMON = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uA,uB,uPic; uniform mat4 uVP; uniform vec2 uPx; uniform vec3 uPal[4]; uniform float uRows,uN,uStyle,uWrap,uPush,uTime,uAlive,uReveal,uHead,uHeadOn,uAng,uSeed,uSwirl,uFromPic,uK;
const float PI2=6.2831853;
int rowOf(int i){ return min(int((float(i)+.5)*uRows/uN),int(uRows)-1); }
vec4 a4(int r){ return texelFetch(uA,ivec2(r%${TW},r/${TW}),0); }
vec4 b4(int r){ return texelFetch(uB,ivec2(r%${TW},r/${TW}),0); }
vec3 pal(float x){ if(x<0.) return uPal[0]*.6; x=clamp(x,0.,1.)*3.; return x<1.?mix(uPal[0],uPal[1],x):x<2.?mix(uPal[1],uPal[2],x-1.):mix(uPal[2],uPal[3],x-2.); }
vec3 tint(float x,vec4 clip){ return uFromPic>.5?texture(uPic,clamp(clip.xy/clip.w*.5+.5,0.,1.)).rgb*1.15+.04:pal(x); }
vec3 sway(vec3 p,float t){ return uAlive*.03*vec3(sin(p.y*3.1+uTime*.9+t*40.),sin(p.x*2.7+uTime*.7+t*70.),sin(p.x*2.1-p.y*1.7+uTime*.8+t*20.)); }
float vis(float t){ return smoothstep(0.,.02,uReveal*1.02-t); }
float lit(float t){ float d=abs(t-uHead); d=min(d,1.-d); float w=max(.010,1.6/uRows); return uHeadOn*exp(-d*d/(w*w)); }
// where a row is (the tip of its line, for the styles that draw lines). The same sums as place() in the script
vec3 place(vec4 a,vec4 b){ float h=max(a.y,0.)*uPush, t=a.x;
  if(uStyle<.5){ float k=floor(min(t,.99999)*uWrap), an=fract(t*uWrap)*PI2+uAng; if(t>=1.) an=uAng; float w=.62/uWrap, r=.3+k*w+h*(uWrap>1.5?w*1.5:.62); float s=an+uSwirl*h; return vec3(sin(s),cos(s),0.)*r+vec3(0.,0.,k*.06+h*.12); }
  if(uStyle<1.5){ float r=.08+1.12*sqrt(t)+(h-.5*uPush)*.16, an=t*uWrap*PI2+uAng+uTime*uAlive*.05/(r+.35); return vec3(cos(an)*r,(b.z-.5)*.55*uPush*(1.25-.8*sqrt(t)),sin(an)*r); }
  return (max(b.xyz,0.)*2.-1.)*vec3(1.2,.8,.8)*vec3(1.,uPush,1.); }
`;
const FRAG_COL = `uniform float uInk; out vec4 o; void put(vec3 c,float a){ o=uInk>.5?vec4(min(c,1.)*min(a,1.),min(a,1.)):vec4(c*a,0.); }`;
// round dots, with a glow round them
const DOT_VERT = `${COMMON} uniform float uSize,uGlow; out vec2 vQ; out vec4 vC; out float vE;
void main(){ int i=gl_InstanceID, r=rowOf(i); vec4 a=a4(r), b=b4(r); vec2 q=vec2(float(gl_VertexID&1),float(gl_VertexID>>1))*2.-1.; gl_Position=vec4(2.,2.,2.,1.); vQ=vec2(0.); vC=vec4(0.); vE=1.;
  float v=vis(a.x); if(a.y<0.||v<=0.) return; float L=lit(a.x); vec3 p=place(a,b); p+=sway(p,a.x); vec4 c=uVP*vec4(p,1.); if(c.w<.05) return;
  float s=uSize*(.35+1.3*max(a.w,0.))*(1.+L*1.6)*v*clamp(uK/c.w,.3,3.), big=max(s,.75), out_=1.+uGlow*1.6; vC=vec4(tint(a.z,c)*(1.+L*2.),min(1.,s*s/(big*big))*v); vQ=q*out_; vE=1./big; c.xy+=q*out_*big*2./uPx*c.w; gl_Position=c; }`;
const DOT_FRAG = `#version 300 es
precision highp float; in vec2 vQ; in vec4 vC; in float vE; uniform float uGlow,uGain; ${FRAG_COL}
void main(){ float d=length(vQ), core=1.-smoothstep(1.-vE,1.+vE,d), halo=uGlow*.22*max(0.,exp(-d*d*1.1)-exp(-(1.+uGlow*1.6)*(1.+uGlow*1.6)*1.1)); float a=vC.a*(core+(uInk>.5?0.:halo))*uGain; if(a<.002) discard; put(vC.rgb,a); }`;
// lines, as strips with a soft edge: uKind 0 the spokes of the bloom, 1 a thread from row to row, 2 hair
const LINE_VERT = `${COMMON} uniform float uKind,uSeg,uW; out float vS,vD,vH; out vec4 vC;
vec2 field(vec2 p){ float q=sin(p.x*2.3+uSeed)+cos(p.y*2.9-uSeed*1.3+uTime*uAlive*.25)+.6*sin((p.x+p.y)*4.1+uSeed*2.1-uTime*uAlive*.17); return vec2(cos(q*1.5),sin(q*1.5)); }
vec3 at(vec4 a,vec4 b,vec4 a2,vec4 b2,float s){ float h=max(a.y,0.)*uPush, t=a.x;
  if(uKind<.5){ float k=floor(min(t,.99999)*uWrap), w=.62/uWrap, an=fract(t*uWrap)*PI2+uAng; if(t>=1.) an=uAng; float len=h*(uWrap>1.5?w*1.5:.62)*s, sp=an+uSwirl*h*s*s; vec3 p=vec3(sin(sp),cos(sp),0.)*(.3+k*w+len)+vec3(0.,0.,(k*.06+h*.12)*s); return p+sway(p,t)*s; }
  if(uKind<1.5){ vec3 p=place(a,b), q=place(a2,b2); return mix(p+sway(p,a.x),q+sway(q,a2.x),s); }
  float an=t*PI2*uWrap+uAng; vec2 d=vec2(sin(an),cos(an)), p=d*(.16+.1*max(b.x,0.)); float len=.05+h*.95, n=18.*s, st=len/18.;
  for(int j=0;j<18;j++){ float k=clamp(n-float(j),0.,1.); if(k<=0.) break; vec2 f=field(p*1.15); p+=normalize(d*.75+f*(.35+.75*float(j)/18.)+1e-4)*st*k; }
  return vec3(p,(max(b.z,0.)-.5)*.5*s*s); }
void main(){ int i=gl_InstanceID, r=rowOf(i), r2=rowOf(min(i+1,int(uN)-1)); vec4 a=a4(r), b=b4(r), a2=a4(r2), b2=b4(r2); gl_Position=vec4(2.,2.,2.,1.); vS=vD=vH=0.; vC=vec4(0.);
  float v=uKind>.5&&uKind<1.5?vis(a2.x):vis(a.x); if(a.y<0.||v<=0.||(uKind>.5&&uKind<1.5&&(a2.y<0.||r==r2))) return;
  int k=gl_VertexID%6; float e=(k==1||k==3||k==5)?1.:0., sd=(k==2||k==4||k==5)?1.:-1., s=(float(gl_VertexID/6)+e)/uSeg, ds=.5/uSeg; s*=v;
  vec4 c=uVP*vec4(at(a,b,a2,b2,s),1.), f=uVP*vec4(at(a,b,a2,b2,s+(s>.5?-ds:ds)),1.); if(c.w<.05||f.w<.05) return;
  vec2 d=(f.xy/f.w-c.xy/c.w)*uPx*(s>.5?-1.:1.); float l=length(d); d=l>1e-5?d/l:vec2(1.,0.); float L=lit(a.x);
  float w=uW*(uKind>.5&&uKind<1.5?1.:.35+1.3*max(a.w,0.))*(1.+L*1.5)*clamp(uK/c.w,.3,3.)*(uKind<.5?1.-.45*s:uKind<1.5?1.:1.-.8*s), hw=max(w,1.)*.5+.75;
  vC=vec4(tint(a.z,c)*(1.+L*2.),min(w,1.)); if(uKind<.5) vC.rgb*=.35+.65*s; vS=s; vD=sd*hw; vH=hw; c.xy+=vec2(-d.y,d.x)*sd*hw*2./uPx*c.w; gl_Position=c; }`;
const LINE_FRAG = `#version 300 es
precision highp float; in float vS,vD,vH; in vec4 vC; uniform float uGain; ${FRAG_COL}
void main(){ float a=clamp(vH-abs(vD),0.,1.)*vC.a*uGain; if(a<.002) discard; put(vC.rgb,a); }`;
// towers on a square
const BOX_VERT = `${COMMON} uniform vec2 uGrid; uniform float uFill; out vec3 vN,vC; out vec2 vU; out float vT,vHh;
void main(){ int i=gl_InstanceID, r=rowOf(i), id=gl_VertexID, f=id/6, k=id%6; vec4 a=a4(r); gl_Position=vec4(2.,2.,2.,1.); vN=vC=vec3(0.); vU=vec2(0.); vT=vHh=0.; float v=vis(a.x); if(a.y<0.||v<=0.) return;
  vec2 q=k==0?vec2(0.):(k==1||k==3)?vec2(1.,0.):(k==2||k==4)?vec2(0.,1.):vec2(1.); vec3 n, p; q=q*2.-1.;
  if(f==0){ n=vec3(0.,1.,0.); p=vec3(q.x,1.,-q.y); } else if(f==1){ n=vec3(0.,0.,1.); p=vec3(q.x,q.y,1.); } else if(f==2){ n=vec3(0.,0.,-1.); p=vec3(-q.x,q.y,-1.); } else if(f==3){ n=vec3(1.,0.,0.); p=vec3(1.,q.y,-q.x); } else { n=vec3(-1.,0.,0.); p=vec3(-1.,q.y,q.x); }
  float L=lit(a.x), h=(.012+a.y*uPush*.85*(1.+uAlive*.12*sin(uTime*1.4+a.x*60.)))*v; vec2 g=vec2(mod(float(i),uGrid.x),floor(float(i)/uGrid.x)); float cell=2.4/max(uGrid.x,uGrid.y*1.3); vec2 at=(g-(uGrid-1.)*.5)*cell;
  vec3 w=vec3(at.x+p.x*cell*.5*uFill*(.55+.45*max(a.w,0.)),(p.y*.5+.5)*h-.35,at.y+p.z*cell*.5*uFill*(.55+.45*max(a.w,0.))); vec4 c=uVP*vec4(w,1.); vN=n; vU=q; vT=p.y*.5+.5; vHh=h/cell; vC=tint(a.z,c)*(1.+L*2.2); gl_Position=c; }`;
const BOX_FRAG = `#version 300 es
precision highp float; in vec3 vN,vC; in vec2 vU; in float vT,vHh; uniform float uGlow; ${FRAG_COL}
void main(){ float l=vN.y>.5?1.:(abs(vN.z)>.5?.55:.36), s=vN.y>.5?1.:mix(.25,1.,vT*vT); vec2 e=1.-abs(vU), w=fwidth(vU)*1.2; float edge=1.-min(smoothstep(0.,w.x,e.x),vN.y>.5?smoothstep(0.,w.y,e.y):1.);
  vec3 c=vC*l*s; c+=vC*(edge*.35+(vN.y>.5?.35:0.))*uGlow; o=vec4(c,1.); }`;
// a surface with lines on it
const LAND_VERT = `${COMMON} uniform vec2 uGrid,uMesh; out vec3 vC; out vec2 vG; out float vY,vV;
vec2 cell(vec2 g){ g=clamp(g,vec2(0.),uGrid-1.); float r=min(g.y*uGrid.x+g.x,uRows-1.); vec4 a=a4(int(r)); return vec2(max(a.y,0.),max(a.z,0.)); }
vec2 look(vec2 g){ vec2 i=floor(g), f=g-i; f=f*f*(3.-2.*f); vec2 e=vec2(0.,1.); return mix(mix(cell(i),cell(i+e.yx),f.x),mix(cell(i+e.xy),cell(i+e.yy),f.x),f.y); }
void main(){ int id=gl_VertexID, q=id/6, k=id%6; vec2 m=vec2(float(q%int(uMesh.x)),float(q/int(uMesh.x)))+(k==0?vec2(0.):(k==1||k==3)?vec2(1.,0.):(k==2||k==4)?vec2(0.,1.):vec2(1.)); m/=uMesh; vec2 g=m*(uGrid-1.), v=look(g); float t=clamp((floor(g.y+.5)*uGrid.x+g.x)/uRows,0.,1.), L=lit(t);
  vec3 p=vec3((m.x*2.-1.)*1.6,v.x*uPush*.62-.25,(m.y*2.-1.)*1.15); p.y+=uAlive*.02*sin(p.x*4.+uTime)*cos(p.z*5.-uTime*.8)+L*.05; vV=vis(t); p.y=mix(-.25,p.y,vV); vec4 c=uVP*vec4(p,1.); vC=tint(v.y,c)*(1.+L*1.5); vG=m; vY=v.x; gl_Position=c; }`;
const LAND_FRAG = `#version 300 es
precision highp float; in vec3 vC; in vec2 vG; in float vY,vV; uniform vec2 uLines; uniform vec3 uBg; uniform float uLw,uGlow; ${FRAG_COL}
float ln(float x,float n,float w){ float g=x*n, d=abs(fract(g+.5)-.5)/max(fwidth(g),1e-5); return clamp(w*.5+.5-d,0.,1.)*clamp(.5/max(fwidth(g),1e-5),0.,1.); }
void main(){ float a=ln(vG.y,uLines.y,uLw), b=ln(vG.x,uLines.x,uLw*.6)*.28; vec3 base=mix(uBg,vC,(.05+.16*vY)*vV); vec3 c=mix(base,vC*(.45+.75*vY),max(a,b)*vV); if(uInk<.5) c+=vC*vY*vY*.12*uGlow*vV; o=vec4(c,1.); }`;
// every column as a bundle of lines that flows through the rows
const FLOW_VERT = `${COMMON} uniform sampler2D uC; uniform float uCols,uStr,uSeg,uW; out float vD,vH; out vec4 vC;
float val(float t,int c){ float x=clamp(t,0.,1.)*float(${TW}-1); int i=int(x); return mix(texelFetch(uC,ivec2(i,c),0).g,texelFetch(uC,ivec2(min(i+1,${TW}-1),c),0).g,fract(x)); }
vec3 at(float t,int c,float j){ float v=val(t,c)-.5, base=uCols>1.?(float(c)/(uCols-1.)-.5)*1.05:0., k=j*2.-1., wide=.03+.10*(.5+.5*sin(t*7.+float(c)*2.1+uTime*uAlive*.6))+.10*abs(v);
  return vec3((t*2.-1.)*1.75,base+v*uPush*.62+k*wide+uAlive*.02*sin(t*9.+uTime+k*2.+float(c)),.35*sin(t*4.+k*1.6+float(c)*1.7+uTime*uAlive*.3)); }
void main(){ int i=gl_InstanceID, c=i%int(uCols), k=gl_VertexID%6; float j=(float(i/int(uCols))+.5)/uStr, e=(k==1||k==3||k==5)?1.:0., sd=(k==2||k==4||k==5)?1.:-1., t=(float(gl_VertexID/6)+e)/uSeg, ds=1./uSeg;
  vec4 p=uVP*vec4(at(t,c,j),1.), f=uVP*vec4(at(t+ds,c,j),1.); gl_Position=vec4(2.,2.,2.,1.); vD=vH=0.; vC=vec4(0.); if(p.w<.05||f.w<.05) return; vec2 d=normalize((f.xy/f.w-p.xy/p.w)*uPx+vec2(1e-5,0.)); float L=lit(t), v=val(t,c), w=uW*(1.+L)*clamp(uK/p.w,.3,3.), hw=max(w,1.)*.5+.75;
  vC=vec4(tint(uCols>1.?float(c)/(uCols-1.):v,p)*(.35+.9*v)*(1.+L*2.),min(w,1.)*vis(t)*(1.-.55*abs(j*2.-1.))); vD=sd*hw; vH=hw; p.xy+=vec2(-d.y,d.x)*sd*hw*2./uPx*p.w; gl_Position=p; }`;
const SHEET = `#version 300 es
precision highp float; precision highp sampler2D; in vec2 vUv; out vec4 o; uniform sampler2D uC; uniform float uCols; uniform vec3 uPal[4];
void main(){ float x=texelFetch(uC,ivec2(clamp(vUv.x,0.,.9999)*${TW}.,int((1.-vUv.y)*.99999*uCols)),0).r*3.; o=vec4(x<1.?mix(uPal[0],uPal[1],x):x<2.?mix(uPal[1],uPal[2],x-1.):mix(uPal[2],uPal[3],x-2.),1.); }`;

// where the light is, and how much is drawn, at a moment
export const headAt = (P, t) => fract(t / Math.max(0.5, P.playt));
const wrapOf = (P, n) => {
  const w = Math.round(P.wrap);
  return w > 0
    ? w
    : P.style === 0
      ? n > 1500
        ? Math.min(7, Math.ceil(n / 1500))
        : 1
      : P.style === 1
        ? Math.max(3, Math.min(14, Math.round(Math.sqrt(n) / 5)))
        : P.style === 2
          ? Math.max(4, Math.min(120, Math.round(Math.sqrt(n / 1.3))))
          : P.style === 4
            ? Math.ceil(Math.sqrt(n * 1.5))
            : 1;
};
// what each style looks best from: turn and height of the camera, distance
const VIEW = [
  [0, 0, 2.6],
  [0, 34, 3.1],
  [-26, 27, 3.9],
  [0, 4, 3.9],
  [-32, 32, 3.4],
  [-24, 14, 3.5],
  [0, 0, 2.6],
];

const choices = first => n => [{ v: '', l: first }, ...dataOf(n.id).cols.map(c => ({ v: c.name, l: c.name }))];
const col = (k, l, first = 'Automatic', extra = []) => ({
  ...T(k, l, ''),
  choices: n => {
    const L = choices(first)(n);
    L.splice(1, 0, ...extra);
    return L;
  },
});

DATA_NODES.push({
  type: 'datafile',
  label: 'Data file',
  cat: 'gen',
  shelf: 'datdat',
  inputs: 1,
  optionalInput: true,
  inputNames: ['colours'],
  outPorts: ['picture', 'heat map', '3D shapes'],
  depth: true,
  desc: 'Turns a file of data into generative art. Load a CSV, Excel (.xlsx) or JSON file: every row becomes a line, a dot, a tower or a hair, and you choose which column makes it tall, coloured or big. The file stays on your device. Until you load one it shows a made-up year of weather. Plug a picture in to take the colours from it.',
  actions: [
    { id: 'loaddata', label: 'Load a data file…' },
    { id: 'demodata', label: 'Back to the demo data', when: n => DATA.has(n.id) },
  ],
  actionLabel: (n, a) => (a.id === 'loaddata' && DATA.get(n.id) ? 'Replace: ' + DATA.get(n.id).name.slice(0, 24) : null),
  params: [
    G('Style'),
    S('style', 'Draw it as', STYLES, 0),
    S('pal', 'Colours', [...PALS.map(p => p[0]), 'My two colours', 'From the picture plugged in'], 0),
    W(C('c1', 'Low values', '#2b3bff'), { pal: [8] }),
    W(C('c2', 'High values', '#ffd84a'), { pal: [8] }),
    S('ink', 'Drawn with', ['Light (glows on dark)', 'Ink (prints on paper)'], 0),
    C('bg', 'Background', '#05060a'),
    R('push', 'How strongly the data shapes it', 0, 3, 1),
    R('size', 'Size of dots and lines', 0.1, 5, 1),
    R('glow', 'Glow', 0, 2, 0.8),
    R('thread', 'Join the dots with a thread', 0, 1, 0.25),
    W(R('swirl', 'Swirl', -3, 3, 0.5), { style: [0] }),
    R('wrap', 'Rings, turns or rows (0 works it out)', 0, 120, 0, 1),
    W(R('calm', 'Smoothness', 0, 1, 0.45), { style: [3] }),
    W(R('seed', 'Another drawing', 0, 99, 3, 1), { style: [6] }),
    G('Columns'),
    col('ch', 'How tall or long'),
    col('cc', 'Colour'),
    col('cs', 'Size'),
    col('co', 'Order of the rows', 'Automatic', [{ v: '-', l: 'As they are in the file' }]),
    W(col('cx', 'Left to right'), { style: [5] }),
    W(col('cy', 'Bottom to top'), { style: [5] }),
    col('cz', 'Depth'),
    S('scale', 'Spread each column', ['Smallest to largest', 'Leave out the few extremes', 'Evenly, by rank'], 1),
    R('most', 'Most rows to draw', 100, 200000, 60000, 100),
    G('Movement'),
    S('play', 'Play', ['Everything, all the time', 'A light runs through the rows', 'It draws itself, over and over', 'Both'], 1),
    R('playt', 'Seconds to go through it all', 2, 180, 20, 1, 's'),
    R('reveal', 'How much is drawn', 0, 1, 1),
    R('alive', 'Sway', 0, 3, 0.6),
    R('auto', 'Turns by itself', -60, 60, 4, 0.5, '°/s'),
    G('Words'),
    B('info', 'Say what is what', true),
    R('names', 'Name the biggest', 0, 20, 3, 1),
    col('cl', 'Name them by'),
    C('tcol', 'Colour of the words', '#dfe6f2'),
    G('Camera'),
    R('orbit', 'Turn', -180, 180, 0, 1, '°'),
    R('elev', 'Height', -80, 80, 0, 1, '°'),
    R('dist', 'Distance', 0.3, 3, 1),
    R('touch', 'Finger turns it', 0, 2, 1),
    S('quality', 'Detail', ['Automatic (follows your device)', 'Always full', 'Light'], 0),
  ],
  presets: [
    { n: 'Year ring', p: {} },
    { n: 'Star map', p: { style: 1, pal: 1, thread: 0.45, size: 1.3, glow: 1.2 } },
    { n: 'Glowing hills', p: { style: 2, pal: 2, auto: 2 } },
    { n: 'Silk', p: { style: 3, pal: 3, auto: 0, names: 0 } },
    { n: 'City at night', p: { style: 4, pal: 0, glow: 1.4, auto: 5 } },
    { n: 'Hair', p: { style: 6, pal: 4, size: 0.8, names: 0, playt: 40 } },
    { n: 'Art print', p: { ink: 1, bg: '#f3ecdf', pal: 7, tcol: '#2a2622', swirl: 1.2, size: 1.4, play: 0 } },
    { n: 'Ink hair', p: { style: 6, ink: 1, bg: '#f3ecdf', pal: 7, tcol: '#2a2622', size: 0.9, names: 0, play: 2, playt: 30 } },
    { n: 'It draws itself', p: { play: 2, playt: 12, pal: 3 } },
  ],
  dispose(st, e) {
    dropKept(st, e);
    for (const k of ['ta', 'tb', 'tc']) if (st[k]) (e.gl.deleteTexture(st[k]), (st[k] = null));
  },
  render(c) {
    const e = c.eng,
      gl = e.gl,
      s = c.state,
      P = c.P,
      out = c.out,
      d = dataOf(c.node.id),
      r = roles(d, P),
      ink = P.ink === 1,
      still = [0, 6].includes(P.style);
    // 1 the tables, made again only when a column, the spread or the file changes
    const key = [P.scale, P.calm, ...['co', 'ch', 'cc', 'cs', 'cx', 'cy', 'cz'].map(k => r[k]?.name)].join('|');
    if (s.of !== d || s.key !== key) ((s.of = d), (s.key = key), this.tables(e, s, d, r, P));

    // 2 how much, how many, from where
    const q = quality(c, P.quality),
      cap = [30000, 200000, 0, 0, 20000, 200000, 9000][P.style] * q,
      N = Math.max(1, Math.round(Math.min(d.n, P.most, cap || 1e9))),
      head = headAt(P, c.t),
      wrap = wrapOf(P, P.style === 4 ? N : d.n),
      u = out.h / 1080,
      [vy, vp, vd] = VIEW[P.style],
      // Pushed hard, the ring and the hair reach further out: stand back for it. By the slider and not by what a signal
      // makes of it, or the picture would pump with every beat
      base = c.node.params.push ?? 1,
      reach = P.style === 0 ? Math.max(1, (0.3 + 0.62 * base) / 0.95) : P.style === 6 ? Math.max(1, (0.25 + 0.8 * base) / 1.05) : 1,
      o = dragOrbit(c, P, { turn: 1.4, minZoom: 0.3, maxZoom: 5 }),
      turn = (P.auto * c.t * Math.PI) / 180,
      narrow = Math.max(1, [1.12, 1.3, 1.5, 1.65, 1.35, 1.35, 1.15][P.style] / c.aspect) * (P.style === 0 && wrap > 1 ? 1.14 : 1),
      dist = ((vd * P.dist) / o.zm) * narrow * reach,
      cam = orbitCam({
        yaw: ((vy + P.orbit) * Math.PI) / 180 + o.dy + (still ? 0 : turn),
        pitch: ((vp + P.elev) * Math.PI) / 180 + o.dp,
        dist,
        fov: 0.68,
        aspect: c.aspect,
      }),
      pal = P.pal === 8 ? [P.c1, P.c1, P.c2, P.c2].map(hexRGB) : PALS[Math.min(P.pal, PALS.length - 1)].slice(1).map(hexRGB);
    if (P.pal === 8) for (const k of [1, 2]) pal[k] = pal[0].map((v, i) => v + ((pal[3][i] - v) * k) / 3);
    const reveal = P.reveal * (P.play >= 2 ? c01(head * 1.25) : 1),
      V = (s.V = {
        style: P.style,
        wrap,
        push: P.push,
        t: c.t,
        alive: P.alive,
        ang: still ? turn : 0,
        swirl: P.swirl,
        N,
        grid: P.style === 2 ? [Math.max(2, Math.ceil(d.n / wrap)), Math.max(2, wrap)] : [wrap, Math.ceil(N / wrap)],
      });
    const U = {
      uPx: [out.w, out.h],
      uRows: d.n,
      uN: N,
      uStyle: P.style,
      uWrap: wrap,
      uPush: P.push,
      uTime: c.t,
      uAlive: P.alive,
      uReveal: reveal,
      uHead: head,
      uHeadOn: P.play === 1 || P.play === 3 ? 1 : 0,
      uAng: V.ang,
      uSeed: P.seed,
      uSwirl: P.swirl,
      uFromPic: P.pal === 9 && c.ins[0] ? 1 : 0,
      uK: dist,
      uGlow: ink ? 0 : P.glow,
      uInk: ink ? 1 : 0,
    };
    const X = { uA: s.ta, uB: s.tb, uC: s.tc, uPic: c.ins[0]?.tex || e.black };
    const use = (k, vert, frag, more) => {
      const p = e.program('data:' + k, { vert, frag });
      if (!p) return (c.fail(), null);
      gl.useProgram(p.prog);
      setMat(e, p, 'uVP', cam.VP);
      const l = (p.palAt ??= gl.getUniformLocation(p.prog, 'uPal'));
      if (l) gl.uniform3fv(l, pal.flat());
      e.setUniforms(p, { ...U, ...more }, X);
      return p;
    };

    // 3 the picture
    e.aa(out, true);
    gl.disable(gl.SCISSOR_TEST);
    gl.depthMask(true);
    gl.clearDepth(1);
    gl.clearColor(...hexRGB(P.bg), 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.CULL_FACE);
    const solid = () => {
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LEQUAL);
        gl.disable(gl.BLEND);
      },
      airy = () => {
        gl.disable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, ink ? gl.ONE_MINUS_SRC_ALPHA : gl.ONE);
      },
      lines = (kind, seg, n, w, gain) => {
        if (n > 0 && use('line', LINE_VERT, LINE_FRAG, { uKind: kind, uSeg: seg, uW: w * u, uGain: gain }))
          gl.drawArraysInstanced(gl.TRIANGLES, 0, seg * 6, n);
      },
      dots = (size, gain) => {
        if (use('dot', DOT_VERT, DOT_FRAG, { uSize: size * P.size * u, uGain: gain })) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, N);
      },
      // many are drawn small and faint, few large and bright
      room = Math.min(2.2, Math.sqrt(400 / N));
    if (P.style === 2) {
      const mx = Math.min(Math.round(420 * q), Math.max(80, V.grid[0] * 4)),
        my = Math.min(Math.round(300 * q), Math.max(80, V.grid[1] * 3));
      solid();
      if (
        use('land', LAND_VERT, LAND_FRAG, {
          uGrid: V.grid,
          uMesh: [mx, my],
          uLines: [Math.min(60, V.grid[0] - 1 || 1), Math.max(46, Math.min(90, V.grid[1] - 1))],
          uBg: hexRGB(P.bg),
          uLw: 1.6 * P.size * Math.max(u, 0.6),
        })
      )
        gl.drawArrays(gl.TRIANGLES, 0, mx * my * 6);
    } else if (P.style === 4) {
      solid();
      if (use('box', BOX_VERT, BOX_FRAG, { uGrid: V.grid, uFill: 0.86 * Math.min(1.15, 0.6 + 0.4 * P.size), uGlow: P.glow }))
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, N);
    } else if (P.style === 3) {
      const str = Math.round(26 * (0.4 + 0.6 * q)),
        seg = Math.round(420 * (0.4 + 0.6 * q));
      airy();
      if (
        use('flow', FLOW_VERT, LINE_FRAG, {
          uCols: s.cols,
          uStr: str,
          uSeg: seg,
          uW: 1.5 * P.size * u,
          uGain: ink ? 0.75 : 0.3 + 0.22 * P.glow,
        })
      )
        gl.drawArraysInstanced(gl.TRIANGLES, 0, seg * 6, str * s.cols);
    } else {
      airy();
      const g = Math.min(1, 0.35 + room);
      if (P.style === 0) {
        lines(0, 10, N, Math.max(0.9, 5.2 * room) * P.size, ink ? 0.85 : g);
        dots(Math.max(1.1, 5 * room), ink ? 0.95 : 0.9 * g);
      } else if (P.style === 6) lines(2, 26, N, Math.max(0.8, 3 * Math.sqrt(room)) * P.size, ink ? 0.7 : Math.min(0.9, 0.12 + 0.75 * room));
      else {
        if (P.thread > 0) lines(1, 2, Math.min(N - 1, 30000), 1.3 * P.size, P.thread * (ink ? 0.8 : 0.7) * g);
        dots(Math.max(1.3, 8.5 * room), ink ? 0.85 : 0.35 + 0.65 * g);
      }
    }
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    this.words(c, s, d, r, P, cam, head, reveal);
    e.aaDone(out);

    // 4 the other outputs, only if something is wired to them
    const sheet = () => {
      const k = keep(c, 'sheet', out.w, out.h),
        p = e.program('data:sheet', { frag: SHEET });
      if (!p) return null;
      gl.useProgram(p.prog);
      gl.uniform3fv(gl.getUniformLocation(p.prog, 'uPal'), pal.flat());
      e.pass('data:sheet', SHEET, k, { uCols: s.cols }, { uC: s.tc });
      return k;
    };
    setPorts(c, [c.wants(1) && sheet(), c.wants(2) && this.shapes(s, d, P, pal)]);
  },

  tables(e, s, d, r, P) {
    const gl = e.gl,
      n = d.n,
      // in the order of a column, if it has one
      idx = new Uint32Array(n).map((_, i) => i);
    if (r.co) {
      const v = r.co.v;
      idx.sort((a, b) => (Number.isFinite(v[a]) ? v[a] : Infinity) - (Number.isFinite(v[b]) ? v[b] : Infinity) || a - b);
    }
    const f = Object.fromEntries(['ch', 'cc', 'cs', 'cx', 'cy', 'cz'].map(k => [k, spread(r[k], P.scale)])),
      th = Math.ceil(n / TW),
      A = new Float32Array(TW * th * 4),
      Bt = new Float32Array(TW * th * 4);
    for (let i = 0; i < n; i++) {
      const j = idx[i];
      A.set([(i + 0.5) / n, f.ch[j], f.cc[j], f.cs[j]], i * 4);
      Bt.set([f.cx[j], f.cy[j], f.cz[j], 0], i * 4);
    }
    // every column of numbers, squeezed or stretched to one width
    const many = d.auto.many.includes(r.ch) ? d.auto.many : [r.ch, ...d.auto.many].slice(0, STREAMS),
      Ct = new Float32Array(TW * many.length * 4);
    many.forEach((c, y) => {
      const v = spread(c, P.scale);
      let was = 0.5;
      for (let x = 0; x < TW; x++) {
        let a = (x / TW) * n,
          b = ((x + 1) / TW) * n,
          sum = 0,
          k = 0;
        if (n > TW) {
          for (let i = Math.floor(a); i < Math.max(Math.floor(a) + 1, Math.floor(b)); i++) if (v[idx[i]] >= 0) ((sum += v[idx[i]]), k++);
        } else {
          a = (x / (TW - 1)) * (n - 1);
          b = a - Math.floor(a);
          b = b * b * (3 - 2 * b);
          const p = v[idx[Math.floor(a)]],
            q = v[idx[Math.min(n - 1, Math.floor(a) + 1)]];
          if (p >= 0 || q >= 0) ((sum = p < 0 ? q : q < 0 ? p : p + (q - p) * b), (k = 1));
        }
        was = k ? sum / k : was;
        Ct[(y * TW + x) * 4] = was;
      }
      // and once more, smoothed, for the lines that flow: three passes of a running average
      const w = Math.round(P.calm * TW * 0.03);
      let line = Float32Array.from({ length: TW }, (_, x) => Ct[(y * TW + x) * 4]);
      for (let pass = 0; pass < 3 && w > 0; pass++) {
        const sum = new Float64Array(TW + 1);
        for (let x = 0; x < TW; x++) sum[x + 1] = sum[x] + line[x];
        line = line.map((_, x) => {
          const a = Math.max(0, x - w),
            b = Math.min(TW, x + w + 1);
          return (sum[b] - sum[a]) / (b - a);
        });
      }
      const lo = Math.min(...line),
        hi = Math.max(...line);
      for (let x = 0; x < TW; x++) Ct[(y * TW + x) * 4 + 1] = hi > lo ? (line[x] - lo) / (hi - lo) : 0.5;
    });
    const put = (t, w, h, a) => {
      t ||= gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, a);
      e._tp(t, gl.NEAREST);
      return t;
    };
    s.ta = put(s.ta, TW, th, A);
    s.tb = put(s.tb, TW, th, Bt);
    s.tc = put(s.tc, TW, many.length, Ct);
    s.cols = many.length;
    s.many = many;
    s.A = A;
    s.B = Bt;
    s.idx = idx;
    // the biggest, for their names
    s.top = Array.from(idx, (_, i) => i)
      .filter(i => A[i * 4 + 1] >= 0)
      .sort((a, b) => r.ch.v[idx[b]] - r.ch.v[idx[a]])
      .slice(0, 4000);
    // the ones next to a bigger one are left out, so that the names do not pile up
    const far = Math.min(n / 24, 400),
      kept = [];
    for (const i of s.top) if (kept.length < 20 && kept.every(j => Math.abs(i - j) >= far)) kept.push(i);
    s.top = kept;
  },

  // where row i (in drawing order) is, as the shaders have it
  place(s, i) {
    const V = s.V,
      [t, h0, , sz] = s.A.subarray(i * 4, i * 4 + 4),
      b = s.B.subarray(i * 4, i * 4 + 3),
      h = Math.max(0, h0) * V.push;
    let p;
    if (V.style === 0) {
      const k = Math.floor(t * V.wrap),
        w = 0.62 / V.wrap,
        a = fract(t * V.wrap) * TAU + V.ang + V.swirl * h,
        q = 0.3 + k * w + h * (V.wrap > 1.5 ? w * 1.5 : 0.62);
      p = [Math.sin(a) * q, Math.cos(a) * q, k * 0.06 + h * 0.12];
    } else if (V.style === 1) {
      const q = 0.08 + 1.12 * Math.sqrt(t) + (h - 0.5 * V.push) * 0.16,
        a = t * V.wrap * TAU + V.ang + (V.t * V.alive * 0.05) / (q + 0.35);
      p = [Math.cos(a) * q, (b[2] - 0.5) * 0.55 * V.push * (1.25 - 0.8 * Math.sqrt(t)), Math.sin(a) * q];
    } else if (V.style === 2) {
      const [gx, gz] = V.grid;
      return [((i % gx) / (gx - 1)) * 3.2 - 1.6, h * 0.62 - 0.25, (Math.floor(i / gx) / (gz - 1)) * 2.3 - 1.15, sz];
    } else if (V.style === 4) {
      const [gx, gz] = V.grid,
        k = Math.min(V.N - 1, Math.floor((i / s.of.n) * V.N)),
        cell = 2.4 / Math.max(gx, gz * 1.3);
      return [((k % gx) - (gx - 1) / 2) * cell, 0.012 + h * 0.85 - 0.35, (Math.floor(k / gx) - (gz - 1) / 2) * cell, sz];
    } else if (V.style === 6) {
      const a = t * TAU * V.wrap + V.ang,
        q = 0.16 + 0.1 * Math.max(0, b[0]);
      return [Math.sin(a) * q, Math.cos(a) * q, 0, sz];
    } else p = [(Math.max(0, b[0]) * 2 - 1) * 1.2, (Math.max(0, b[1]) * 2 - 1) * 0.8 * V.push, (Math.max(0, b[2]) * 2 - 1) * 0.8];
    const k = V.alive * 0.03;
    return [
      p[0] + k * Math.sin(p[1] * 3.1 + V.t * 0.9 + t * 40),
      p[1] + k * Math.sin(p[0] * 2.7 + V.t * 0.7 + t * 70),
      p[2] + k * Math.sin(p[0] * 2.1 - p[1] * 1.7 + V.t * 0.8 + t * 20),
      sz,
    ];
  },

  words(c, s, d, r, P, cam, head, reveal) {
    const m = (s.marks ||= new Marks()).clear(),
      col = hexRGB(P.tcol),
      e = c.eng,
      out = c.out;
    if (P.style === 3) {
      // the name of every flowing line, at its end
      if (P.names > 0)
        s.many.forEach((q, i) => {
          const base = s.cols > 1 ? (i / (s.cols - 1) - 0.5) * 1.05 : 0;
          m.text([1.78, base, 0], plain(q.name).slice(0, 18), col, 0.9, 19, 6, -7);
        });
    } else
      for (const i of s.top.slice(0, Math.round(P.names))) {
        if (s.A[i * 4] > reveal) continue;
        const p = this.place(s, i),
          j = s.idx[i],
          nm = [plain(say(r.cl, j) || `Row ${j + 1}`).slice(0, 24), say(r.ch, j)].filter(Boolean).join('  ');
        m.mark(2, p, col, 0.9, 16);
        // away from the middle, so a name does not lie across what it names, unless it would leave the picture
        const V = cam.VP,
          w = V[3] * p[0] + V[7] * p[1] + V[11] * p[2] + V[15],
          x = ((V[0] * p[0] + V[4] * p[1] + V[8] * p[2] + V[12]) / w) * 0.5 + 0.5,
          long = nm.length * 19 * 0.6 + 16,
          px = (out.w * 1080) / Math.min(out.w, out.h),
          left = x < 0.5 ? x * px > long : (1 - x) * px < long;
        m.text(p, nm, col, 0.95, 19, left ? 3 - long : 13, 6);
      }
    if (m.n) m.draw(e, out.w, out.h, cam.VP, { ref: 3 });
    if (!P.info) return;
    m.clear();
    const at = [-0.955, -0.93, 0],
      L = [plain(d.name).slice(0, 44)],
      ends = q => (q.type === 'word' ? `${q.words.length} kinds` : `${sayEnd(q, q.min)} to ${sayEnd(q, q.max)}`);
    if (P.style === 3) L.push(`${s.cols} columns, ${d.n.toLocaleString('en-US')} rows`);
    else L.push(`Height  ${plain(r.ch.name).slice(0, 24)}  ${ends(r.ch)}`, `Colour  ${plain(r.cc.name).slice(0, 24)}  ${ends(r.cc)}`);
    if (P.play) {
      const j = s.idx[Math.min(d.n - 1, Math.floor(head * d.n))];
      L.push([say(r.co || r.cl, j) || `Row ${j + 1}`, say(r.ch, j)].map(plain).join('  '));
    }
    L.reverse().forEach((t, i) => m.text(at, t, col, i === L.length - 1 ? 0.95 : 0.62, i === L.length - 1 ? 24 : 18, 0, i * 27));
    m.draw(e, out.w, out.h, NDC);
  },

  // the rows as solid blocks, for Render 3D and the shape tools
  shapes(s, d, P, pal) {
    const n = Math.min(4000, d.n),
      col = new Float32Array(n * 4),
      row = i => Math.min(d.n - 1, Math.floor(((i + 0.5) * d.n) / n));
    for (let i = 0; i < n; i++) {
      const x = c01(s.A[row(i) * 4 + 2]) * 3,
        k = Math.min(2, Math.floor(x));
      for (let j = 0; j < 3; j++) col[i * 4 + j] = pal[k][j] + (pal[k + 1][j] - pal[k][j]) * (x - k);
    }
    const size = Math.min(0.09, 0.7 / Math.sqrt(n)) * P.size;
    return bitScene(
      s,
      n,
      i => {
        const j = row(i);
        if (s.A[j * 4 + 1] < 0) return [0, 0, 0, 0];
        const p = this.place(s, j);
        return [p[0], p[1], p[2], size * (0.4 + 1.2 * Math.max(0, p[3]))];
      },
      col,
    );
  },
});
const sayEnd = (q, v) => say({ ...q, v: [v] }, 0);

// ---------------------------------------------------------------- one column as a signal
const source = (g, name) => {
  const L = [...(g?.nodes.values() || [])].filter(m => m.type === 'datafile'),
    q = String(name || '')
      .trim()
      .toLowerCase();
  return (q && L.find(m => (m.name || '').toLowerCase().startsWith(q))) || L[0] || null;
};
DATA_NODES.push({
  type: 'datasig',
  label: 'Data signal',
  cat: 'mod',
  shelf: 'datdat',
  inputs: 0,
  desc: 'Moves any slider with a column of your data. It reads the file in the Data file node on the same map, and goes through the rows in step with the light there, or at its own speed.',
  params: [
    { ...T('col', 'Column', ''), choices: (n, g) => choices('Automatic')({ id: source(g, n.params.from)?.id }) },
    S('pace', 'Goes through the rows', ['In step with the Data file node', 'At its own speed'], 0),
    W(R('secs', 'Seconds to go through it all', 1, 600, 30, 1, 's'), { pace: [1] }),
    S('scale', 'Spread the column', ['From its smallest to its largest', 'Leave out the few extremes', 'Evenly, by rank'], 1),
    R('glide', 'Glide', 0, 1, 0.3),
    T('from', 'Which Data file node (empty: the first one)', ''),
  ],
  evalMod(P, c) {
    const st = c.state,
      n = source(c.graph, P.from),
      d = dataOf(n?.id),
      q = { ...Object.fromEntries((n ? ['co'] : []).map(k => [k, n.params[k]])), ch: P.col },
      r = roles(d, q),
      key = [r.ch.name, r.co?.name, P.scale].join('|');
    if (st.of !== d || st.key !== key) {
      st.of = d;
      st.key = key;
      const v = spread(r.ch, P.scale),
        o = Array.from(v, (_, i) => i);
      if (r.co) o.sort((a, b) => (r.co.v[a] || 0) - (r.co.v[b] || 0) || a - b);
      st.v = Float32Array.from(o, i => v[i]);
      // an empty cell keeps what was there before it
      for (let i = 0; i < st.v.length; i++) if (st.v[i] < 0) st.v[i] = i ? st.v[i - 1] : 0;
    }
    const at = headAt(P.pace === 0 && n ? n.params : { playt: P.secs }, c.t),
      to = st.v[Math.min(st.v.length - 1, Math.floor(at * st.v.length))];
    st.g = st.g === undefined || P.glide <= 0 ? to : st.g + (to - st.g) * (1 - Math.exp(-c.dt / (0.02 + P.glide * 0.8)));
    return st.g;
  },
});
