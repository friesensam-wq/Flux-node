// A small real 3D renderer that lives inside Spectra's own WebGL2 engine, so its pictures chain straight into every other node.
// It gives a node: camera and light matrices, procedural shapes drawn with instancing (no vertex buffers, everything comes from
// gl_VertexID / gl_InstanceID), a lit material model with a real shadow map, and a finishing chain: contact shadows (AO),
// depth blur, glow from bright parts, filmic tone mapping and edge smoothing.

// ---------------------------------------------------------------- matrices (column-major, like WebGL wants)
export const V3 = {
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  norm: a => {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  },
};
export function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2),
    nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
}
export function ortho(l, r, b, t, n, f) {
  return new Float32Array([
    2 / (r - l),
    0,
    0,
    0,
    0,
    2 / (t - b),
    0,
    0,
    0,
    0,
    -2 / (f - n),
    0,
    -(r + l) / (r - l),
    -(t + b) / (t - b),
    -(f + n) / (f - n),
    1,
  ]);
}
export function lookAt(eye, tgt, up = [0, 1, 0]) {
  const z = V3.norm(V3.sub(eye, tgt));
  let x = V3.cross(up, z);
  if (Math.hypot(...x) < 1e-5) x = V3.cross([0, 0, 1], z);
  x = V3.norm(x);
  const y = V3.cross(z, x);
  return new Float32Array([
    x[0],
    y[0],
    z[0],
    0,
    x[1],
    y[1],
    z[1],
    0,
    x[2],
    y[2],
    z[2],
    0,
    -V3.dot(x, eye),
    -V3.dot(y, eye),
    -V3.dot(z, eye),
    1,
  ]);
}
export function mul4(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  return o;
}
export function setMat(e, pm, name, m) {
  const l = e.loc(pm, name);
  if (l !== null) e.gl.uniformMatrix4fv(l, false, m);
}

// ---------------------------------------------------------------- render targets
// The scene is drawn into two pictures at once: colour (with room for brighter-than-white light) and a "G" picture that
// remembers how far away each pixel is, for contact shadows, fog and depth blur.
export function sceneTargets(e, s, w, h) {
  const gl = e.gl;
  // Extra-smooth edges draws the scene half as big again and shrinks it. A 4K frame drawn that way would
  // be bigger than many phones' graphics chips can hold (and draw nothing), so stop at what this one can.
  e.maxRB ||= Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096;
  const big = Math.max(w, h);
  if (big > e.maxRB) {
    w = Math.floor((w * e.maxRB) / big);
    h = Math.floor((h * e.maxRB) / big);
  }
  if (s.tg && s.tg.w === w && s.tg.h === h) return s.tg;
  freeColour(e, s);
  const fl = e.floatOK;
  const tex = (filter, f = fl) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, f ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA, f ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const col = tex(gl.LINEAR),
    gb = tex(gl.NEAREST);
  const rb = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, col, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, gb, 0);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
  const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  s.tg = { fbo, col, gb, rb, w, h, pack: !fl, ok };
  return s.tg;
}
function freeColour(e, s) {
  const gl = e.gl;
  if (s.tg) {
    gl.deleteFramebuffer(s.tg.fbo);
    // smoke's way of drawing into the colour alone (geo/volume.js)
    if (s.tg.vfbo) gl.deleteFramebuffer(s.tg.vfbo);
    gl.deleteTexture(s.tg.col);
    gl.deleteTexture(s.tg.gb);
    gl.deleteRenderbuffer(s.tg.rb);
    s.tg = null;
  }
}
// everything the renderer made for one node
export function freeSceneTargets(e, s) {
  const gl = e.gl;
  freeColour(e, s);
  if (s.sh) {
    gl.deleteFramebuffer(s.sh.fbo);
    gl.deleteTexture(s.sh.tex);
    if (s.sh.cb) gl.deleteRenderbuffer(s.sh.cb);
    s.sh = null;
  }
  for (const k of ['q1', 'q2', 'behind']) if (s[k]) (e.free(s[k]), (s[k] = null));
  // the light through each block of smoke (geo/volume.js)
  if (s.volL) {
    for (const L of s.volL.values()) e.free(L);
    s.volL = null;
  }
}
// Depth picture seen from the key light, for real shadows.
export function shadowTarget(e, s, size) {
  const gl = e.gl;
  if (s.sh && s.sh.size === size) return s.sh;
  if (s.sh) {
    gl.deleteFramebuffer(s.sh.fbo);
    gl.deleteTexture(s.sh.tex);
    if (s.sh.cb) gl.deleteRenderbuffer(s.sh.cb);
  }
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, size, size, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
  gl.drawBuffers([gl.NONE]);
  gl.readBuffer(gl.NONE);
  let cb = null;
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
    // some drivers want a colour attachment too
    cb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, cb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, size, size);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, cb);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
  }
  gl.clearDepth(1);
  gl.clear(gl.DEPTH_BUFFER_BIT);
  s.sh = { fbo, tex, size, cb };
  return s.sh;
}

// ---------------------------------------------------------------- shapes
// Every shape is a unit object in -1..1 with its length along local z. shapeV() returns position, normal and an "edge" vector
// whose smallest component is 0 on the drawn edges (used for wireframe and edge lines).
export const SHAPE_NAMES = ['Cube', 'Sphere', 'Bar', 'Pyramid', 'Diamond', 'Ring', 'Flat tile', 'Picture card'];
export const SHAPE_VERTS = [36, 576, 144, 18, 24, 504, 36, 6];
export const SHAPES_GLSL = `
const float PI=3.14159265, TAU=6.2831853;
vec2 qc(int k){ return k==0?vec2(0.,0.):k==1?vec2(1.,0.):k==2?vec2(1.,1.):k==3?vec2(0.,0.):k==4?vec2(1.,1.):vec2(0.,1.); }
vec3 axv(int a){ return a==0?vec3(1.,0.,0.):a==1?vec3(0.,1.,0.):vec3(0.,0.,1.); }
vec2 sqc(int i){ int k=i%4; return k==0?vec2(-1.,-1.):k==1?vec2(1.,-1.):k==2?vec2(1.,1.):vec2(-1.,1.); }
// out: p position, n normal, e edge vector, fr = 1 on the front (+z) face of boxes and cards
void shapeV(int sh,int v,out vec3 p,out vec3 n,out vec4 e,out float fr){
  fr=0.;
  if(sh==0||sh==6){
    int f=v/6; vec2 q=qc(v%6); int a=f/2; float s=(f%2==0)?1.:-1.;
    vec3 N=axv(a)*s, T=axv((a+1)%3), B=axv((a+2)%3); if(s<0.){ vec3 tt=T; T=B; B=tt; }
    p=N+(q.x*2.-1.)*T+(q.y*2.-1.)*B; n=N; e=vec4(q,1.-q); fr=f==4?1.:0.; return;
  }
  if(sh==1){
    int qi=v/6; vec2 q=qc(v%6); int i=qi%12, j=qi/12;
    float th=(float(i)+q.x)/12.*TAU, la=((float(j)+q.y)/8.-.5)*PI;
    n=vec3(cos(la)*cos(th),sin(la),-cos(la)*sin(th)); p=n; e=vec4(q,1.-q); return;
  }
  if(sh==2){
    if(v<72){ int i=v/6; vec2 q=qc(v%6); float a=(float(i)+q.x)/12.*TAU; n=vec3(cos(a),sin(a),0.); p=vec3(n.xy,q.y*2.-1.); e=vec4(1.,q.y,1.,1.-q.y); return; }
    int w=v-72; int cap=w/36; int r=w%36; int i=r/3, k=r%3; float s=cap==0?1.:-1.;
    int kk=s>0.?k:(k==1?2:(k==2?1:0));
    float a0=float(i)/12.*TAU, a1=float(i+1)/12.*TAU;
    p=kk==0?vec3(0.,0.,s):kk==1?vec3(cos(a0),sin(a0),s):vec3(cos(a1),sin(a1),s); n=vec3(0.,0.,s); e=kk==0?vec4(1.):vec4(0.,1.,1.,1.); return;
  }
  if(sh==3){
    if(v<12){ int f=v/3, k=v%3; vec3 A=vec3(sqc(f),-1.), Bq=vec3(sqc(f+1),-1.), Ap=vec3(0.,0.,1.);
      p=k==0?A:k==1?Bq:Ap; n=normalize(cross(Bq-A,Ap-A)); e=k==0?vec4(1.,0.,0.,1.):k==1?vec4(0.,1.,0.,1.):vec4(0.,0.,1.,1.); return; }
    int w=v-12; int t=w/3, k=w%3; vec2 c=t==0?(k==0?vec2(-1.,-1.):k==1?vec2(-1.,1.):vec2(1.,1.)):(k==0?vec2(-1.,-1.):k==1?vec2(1.,1.):vec2(1.,-1.));
    p=vec3(c,-1.); n=vec3(0.,0.,-1.); vec2 q=c*.5+.5; e=vec4(q,1.-q); return;
  }
  if(sh==4){
    int f=v/3, k=v%3; float sx=(f&1)==1?-1.:1., sy=(f&2)==2?-1.:1., sz=(f&4)==4?-1.:1.;
    vec3 X=vec3(sx,0.,0.), Y=vec3(0.,sy,0.), Z=vec3(0.,0.,sz); if(sx*sy*sz<0.){ vec3 tt=Y; Y=Z; Z=tt; }
    p=k==0?X:k==1?Y:Z; n=normalize(vec3(sx,sy,sz)); e=k==0?vec4(1.,0.,0.,1.):k==1?vec4(0.,1.,0.,1.):vec4(0.,0.,1.,1.); return;
  }
  if(sh==5){
    int qi=v/6; vec2 q=qc(v%6); int i=qi%14, j=qi/14; float u=(float(i)+q.x)/14.*TAU, w=(float(j)+q.y)/6.*TAU;
    n=vec3(cos(w)*cos(u),cos(w)*sin(u),sin(w)); p=vec3((.68+.32*cos(w))*cos(u),(.68+.32*cos(w))*sin(u),.32*sin(w)); e=vec4(q,1.-q); return;
  }
  vec2 q=qc(v%6); p=vec3(q*2.-1.,0.); n=vec3(0.,0.,1.); e=vec4(q,1.-q); fr=1.;
}
`;

// ---------------------------------------------------------------- lighting
// Key light with soft shadows, fill, sky light, rim light, and reflections of either a studio or a picture.
export const LIGHT_GLSL = `
uniform vec3 uEye,uFwd,uL,uKeyC,uFillD,uRimD,uRimC,uSkyC,uGndC,uFogC; uniform float uKey,uFill,uRim,uAmb,uFog;
uniform mat4 uLVP; uniform float uShadowOn,uSoft,uShSize,uBias;
uniform highp sampler2DShadow uShadow; uniform sampler2D uEnv; uniform float uEnvMode;
const vec2 PD[8]=vec2[8](vec2(-.613,.617),vec2(.170,-.040),vec2(-.299,-.792),vec2(.645,.493),vec2(-.651,-.718),vec2(.421,.027),vec2(-.817,-.271),vec2(.977,-.108));
float hashF(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float shadowAt(vec3 wp,vec3 N,float ndl){
  if(uShadowOn<.5) return 1.;
  vec4 lp=uLVP*vec4(wp+N*.012,1.); vec3 p=lp.xyz/lp.w*.5+.5;
  if(p.x<0.||p.y<0.||p.x>1.||p.y>1.||p.z>1.) return 1.;
  float r=(uSoft*4.+.75)/uShSize, a=hashF(gl_FragCoord.xy)*6.283, s=0.; mat2 R=mat2(cos(a),-sin(a),sin(a),cos(a));
  float b=uBias*(1.+3.*(1.-ndl));
  for(int i=0;i<8;i++) s+=texture(uShadow,vec3(p.xy+R*PD[i]*r,p.z-b));
  return s/8.;
}
vec3 envLook(vec3 d){
  if(uEnvMode>.5){ vec2 uv=vec2(atan(d.x,-d.z)/6.2831853+.5,clamp(d.y*.5+.5,0.,1.)); return texture(uEnv,uv).rgb*1.25+uKeyC*pow(max(dot(d,uL),0.),80.)*2.; }
  vec3 c=mix(uGndC*.5,uSkyC*1.1,smoothstep(-.35,.75,d.y));
  c+=vec3(3.2)*smoothstep(.86,.93,dot(d,normalize(vec3(-.45,.75,.5))));
  c+=vec3(2.2)*smoothstep(.06,.0,abs(d.x-.8))*smoothstep(-.3,.35,d.y)*smoothstep(-.2,.3,d.z);
  c+=vec3(1.4)*smoothstep(.05,.0,abs(d.x+.85))*smoothstep(-.2,.4,d.y)*smoothstep(.3,-.2,d.z);
  c+=vec3(.9,.95,1.)*smoothstep(.55,.95,-d.z)*smoothstep(-.4,.4,d.y)*1.1;
  c+=uKeyC*pow(max(dot(d,uL),0.),48.)*3.;
  return c;
}
// mat: 0 matte, 1 glossy, 2 chrome, 3 glass, 4 glowing, 5 wireframe, 6 toon
vec3 shade(vec3 alb,vec3 W,vec3 N,float mat,float gloss,float emit){
  vec3 V=normalize(uEye-W); float ndv=max(dot(N,V),0.);
  float ndl=max(dot(N,uL),0.); float sh=shadowAt(W,N,ndl);
  vec3 H=normalize(uL+V); float sp=mix(10.,320.,gloss*gloss); float spec=pow(max(dot(N,H),0.),sp)*(sp+8.)/25.;
  float F=.04+.96*pow(1.-ndv,5.);
  vec3 sky=mix(uGndC,uSkyC,N.y*.5+.5)*uAmb;
  vec3 fill=uFill*max(dot(N,uFillD),0.)*vec3(.75,.85,1.);
  vec3 rim=uRim*uRimC*pow(1.-ndv,2.6)*(.35+.65*max(dot(N,uRimD),0.));
  vec3 R=reflect(-V,N); vec3 c;
  if(mat<.5){ c=alb*(uKeyC*uKey*ndl*sh+fill+sky)+uKeyC*uKey*spec*sh*.08*gloss+rim*.7; }
  else if(mat<1.5){ c=alb*(uKeyC*uKey*ndl*sh+fill+sky)+uKeyC*uKey*spec*sh*mix(.15,.9,gloss)+envLook(R)*F*mix(.15,.8,gloss)+rim; }
  else if(mat<2.5){ vec3 tint=mix(vec3(1.),alb/(max(alb.r,max(alb.g,alb.b))+.05),.45); c=envLook(R)*tint*mix(.55,1.,F)*(.35+.65*mix(1.,sh,.6))+uKeyC*uKey*spec*sh*.9+alb*sky*.15+rim; }
  else if(mat<3.5){ vec3 rf=envLook(refract(-V,N,.72)); vec3 gt=mix(vec3(1.),alb/(max(alb.r,max(alb.g,alb.b))+.05),.7); c=mix(rf*gt*1.2+alb*.25,envLook(R),F)+uKeyC*uKey*spec*sh+rim*1.3; }
  else if(mat<4.5){ c=alb*(1.6+emit*1.5)+alb*(uKeyC*uKey*ndl*sh+sky)*.25+rim*.5; }
  else if(mat<5.5){ c=alb*(1.3+emit); }
  else { float t=ndl*sh; t=t<.12?.0:(t<.55?.5:1.); c=alb*(uKeyC*uKey*t*.75+sky*.9+fill*.5)+uKeyC*step(.92,pow(max(dot(N,H),0.),sp*.25))*gloss*.8; c*=smoothstep(.05,.3,ndv)*.85+.15; }
  return c+alb*emit*(mat>3.5&&mat<5.5?0.:1.);
}
`;

// ---------------------------------------------------------------- finishing passes (run through the node's own frags)
export const FINISH_FRAGS = {
  // quarter-size bright parts, for glow
  r3bright: `
uniform sampler2D uCol; uniform vec2 uSrc;
void main(){ vec3 s=vec3(0.); for(int i=0;i<4;i++){ vec2 o=(vec2(float(i%2),float(i/2))-.5)*2.*uSrc; s+=texture(uCol,vUv+o).rgb; } s*=.25;
  float l=max(s.r,max(s.g,s.b)); float k=max(l-p_gthr,0.)/max(l,1e-4); fragColor=vec4(min(s*k,vec3(40.)),1.); }`,
  r3blur: `
uniform sampler2D uSrcT; uniform vec2 uDir;
void main(){ vec3 s=texture(uSrcT,vUv).rgb*.227027;
  s+=(texture(uSrcT,vUv+uDir*1.3846).rgb+texture(uSrcT,vUv-uDir*1.3846).rgb)*.316216;
  s+=(texture(uSrcT,vUv+uDir*3.2308).rgb+texture(uSrcT,vUv-uDir*3.2308).rgb)*.070270; fragColor=vec4(s,1.); }`,
  r3post: `
uniform sampler2D uCol,uG,uBlm; uniform vec2 uSrc; uniform float uPack,uTanF;
float dep(vec2 uv){ vec4 g=texture(uG,uv); return uPack>.5?(g.r+g.g/255.)*48.:g.r; }
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
float lt(vec3 c){ float l=dot(c,vec3(.299,.587,.114)); return l/(1.+l); }
vec3 fxaa(vec2 uv){
  vec2 px=uSrc; vec3 M=texture(uCol,uv).rgb;
  vec3 nw=texture(uCol,uv+vec2(-1.,-1.)*px).rgb, ne=texture(uCol,uv+vec2(1.,-1.)*px).rgb, sw=texture(uCol,uv+vec2(-1.,1.)*px).rgb, se=texture(uCol,uv+vec2(1.,1.)*px).rgb;
  float lM=lt(M), lNW=lt(nw), lNE=lt(ne), lSW=lt(sw), lSE=lt(se);
  float mn=min(lM,min(min(lNW,lNE),min(lSW,lSE))), mx=max(lM,max(max(lNW,lNE),max(lSW,lSE)));
  vec2 dir=vec2(-((lNW+lNE)-(lSW+lSE)),((lNW+lSW)-(lNE+lSE)));
  float red=max((lNW+lNE+lSW+lSE)*.03125,1./128.); float rc=1./(min(abs(dir.x),abs(dir.y))+red);
  dir=clamp(dir*rc,-8.,8.)*px;
  vec3 A=.5*(texture(uCol,uv+dir*(1./3.-.5)).rgb+texture(uCol,uv+dir*(2./3.-.5)).rgb);
  vec3 B=A*.5+.25*(texture(uCol,uv-dir*.5).rgb+texture(uCol,uv+dir*.5).rgb);
  float lB=lt(B); return (lB<mn||lB>mx)?A:B;
}
vec3 vpos(vec2 uv,float d){ return vec3((uv.x*2.-1.)*uTanF*uAspect*d,(uv.y*2.-1.)*uTanF*d,-d); }
float cocOf(float d){ return clamp(abs(d-p_focus)/max(d,.2)*p_dof*1.6,0.,1.)*uRes.y*.03; }
void main(){
  vec2 uv=vUv; vec4 g=texture(uG,uv); float d=dep(uv); float m=g.a; vec3 c;
  if(p_dof>.001){
    float R0=cocOf(d); vec3 acc=texture(uCol,uv).rgb; float ws=1.;
    float rn=hash21(gl_FragCoord.xy)*6.283;
    for(int i=0;i<24;i++){ float fi=float(i)+.5; float r=sqrt(fi/24.)*max(R0,uRes.y*.03*p_dof*.5); float a=fi*2.39996+rn;
      vec2 su=uv+vec2(cos(a),sin(a))*r/uRes; float ds=dep(su); float cs=cocOf(ds); float w=smoothstep(-1.,1.,cs-r);
      if(ds>d+.05) w=min(w,smoothstep(-1.,1.,R0-r));
      acc+=texture(uCol,su).rgb*w; ws+=w; }
    c=acc/ws; if(R0<1.) c=mix(fxaa(uv),c,R0);
  } else c=fxaa(uv);
  vec3 Pc=vpos(uv,d); vec3 Nd=normalize(cross(dFdx(Pc),dFdy(Pc)));
  if(m>.5&&p_ao>.001){
    vec3 Nc=uPack>.5?Nd:vec3(g.g,g.b,sqrt(max(0.,1.-g.g*g.g-g.b*g.b)));
    float rad=.12+.12*p_ao; float pr=rad/(max(d,.1)*uTanF*2.); float occ=0.; float rn=hash21(gl_FragCoord.yx+3.1)*6.283;
    for(int i=0;i<12;i++){ float fi=float(i)+.5; float a=fi*2.39996+rn; float r=sqrt(fi/12.);
      vec2 su=uv+vec2(cos(a)/uAspect,sin(a))*r*pr; vec3 v=vpos(su,dep(su))-Pc; float l=length(v)+1e-4;
      occ+=max(0.,dot(Nc,v)/l-.15)*(1.-smoothstep(rad*.6,rad*1.6,l)); }
    c*=1.-clamp(occ/12.*p_ao*2.4,0.,.9);
  }
  c+=texture(uBlm,uv).rgb*p_glow*.9;
  c=aces(c*1.08);
  c=pow(c,vec3(.98));
  float vg=length((uv-.5)*vec2(uAspect,1.)*1.15); c*=1.-p_vig*smoothstep(.35,1.15,vg);
  c+=(hash21(uv*uRes+fract(uTime*7.3)*91.)-.5)*p_grain*.09;
  fragColor=vec4(clamp(c,0.,1.),1.);
}`,
};

// Run glow + finishing into c.out. tg = scene targets.
export function finishScene(c, s, tg, extra = {}) {
  const e = c.eng,
    P = c.P;
  const qw = Math.max(8, Math.round(c.out.w / 4)),
    qh = Math.max(8, Math.round(c.out.h / 4));
  if (!s.q1 || s.q1.w !== qw || s.q1.h !== qh) {
    if (s.q1) e.free(s.q1);
    if (s.q2) e.free(s.q2);
    s.q1 = e.rt(qw, qh);
    s.q2 = e.rt(qw, qh);
  }
  if (P.glow > 0.001) {
    c.run('r3bright', s.q1, { uSrc: [1 / tg.w, 1 / tg.h] }, { uCol: tg.col });
    for (const k of [1, 2.2]) {
      c.run('r3blur', s.q2, { uDir: [k / qw, 0] }, { uSrcT: s.q1.tex });
      c.run('r3blur', s.q1, { uDir: [0, k / qh] }, { uSrcT: s.q2.tex });
    }
  } else {
    const gl = e.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, s.q1.fbo);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }
  c.run('r3post', c.out, { uSrc: [1 / tg.w, 1 / tg.h], uPack: tg.pack ? 1 : 0, ...extra }, { uCol: tg.col, uG: tg.gb, uBlm: s.q1.tex });
}
