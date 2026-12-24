// What the picture-into-space effects (Fractured Tides, Vector Bloom, Spectral Embroidery) share: a camera, noise,
// kept render targets, points that are followed from frame to frame, a nearest-neighbour search, and one drawing
// call for every marker, line and character laid over them.
import { box, I4, emptyScene } from './geo/core.js';
import { V3, perspective, lookAt, mul4, setMat } from './r3d.js';

// ---------------------------------------------------------------- targets kept on the node
export function keep(c, name, w, h, opts) {
  const F = (c.state.F ||= {});
  let r = F[name];
  if (!r || r.w !== w || r.h !== h) {
    c.eng.free(r);
    r = F[name] = c.eng.rt(w, h, opts);
  }
  return r;
}
export function dropKept(st, e) {
  for (const k in st.F || {}) e.free(st.F[k]);
  st.F = {};
  e.freeHold(st.hold);
  st.hold = null;
  st.marks?.free(e);
  st.marks = null;
  if (st.fbuf) e.gl.deleteFramebuffer(st.fbuf);
  st.fbuf = null;
}
// Hands a node's extra outputs on. `list` has one entry for each output after the first; an entry may be a picture,
// or a 3D scene, which travels on the back of the finished picture.
export function setPorts(c, list) {
  const P = (c.state.ports = []);
  list.forEach((r, i) => {
    if (r) P[i + 1] = r.items ? { tex: c.out.tex, fbo: c.out.fbo, w: c.out.w, h: c.out.h, geo: r } : r;
  });
}

// ---------------------------------------------------------------- camera
// The picture stands upright round the middle, 2 tall and 2 x aspect wide, whatever the shape of the frame.
export function orbitCam({ yaw, pitch, roll = 0, dist, fov, aspect, at = [0, 0, 0] }) {
  const p = Math.max(-1.5, Math.min(1.5, pitch)),
    eye = [at[0] + Math.sin(yaw) * Math.cos(p) * dist, at[1] + Math.sin(p) * dist, at[2] + Math.cos(yaw) * Math.cos(p) * dist],
    fwd = V3.norm(V3.sub(at, eye)),
    r0 = V3.norm(V3.cross(fwd, [0, 1, 0])),
    u0 = V3.cross(r0, fwd),
    c = Math.cos(roll),
    s = Math.sin(roll),
    up = u0.map((x, i) => x * c + r0[i] * s),
    right = V3.cross(fwd, up);
  return { eye, fwd, up, right, tan: Math.tan(fov / 2), VP: mul4(perspective(fov, aspect, 0.03, 60), lookAt(eye, at, up)) };
}

// ---------------------------------------------------------------- noise
export const NOISE = `
uint mixU(uint x){ x^=x>>16; x*=0x7feb352dU; x^=x>>15; x*=0x846ca68bU; x^=x>>16; return x; }
float rnd(uint a,uint b){ return float(mixU(a*1664525U+mixU(b+uint(uSeed)*7919U)))/4294967296.; }
float h31(vec3 p){ ivec3 i=ivec3(floor(p)); return float(mixU(uint(i.x)+mixU(uint(i.y)+mixU(uint(i.z)+uint(uSeed)*7919U))))/4294967296.; }
float n3(vec3 p){ vec3 i=floor(p),f=p-i; f=f*f*f*(f*(f*6.-15.)+10.); vec2 e=vec2(0.,1.);
  return mix(mix(mix(h31(i),h31(i+e.yxx),f.x),mix(h31(i+e.xyx),h31(i+e.yyx),f.x),f.y),mix(mix(h31(i+e.xxy),h31(i+e.yxy),f.x),mix(h31(i+e.xyy),h31(i+e.yyy),f.x),f.y),f.z); }
float fbmN(vec3 p,float oct){ float s=0.,a=.5,t=0.; for(int i=0;i<8;i++){ float k=clamp(oct-float(i),0.,1.); if(k<=0.) break; s+=a*k*n3(p); t+=a*k; p=p*2.03+vec3(17.1,9.7,3.3); a*=.5; } return s/max(t,1e-4); }
// an even scatter over the picture that keeps every earlier point where it was when more are added
vec2 r2(uint i){ return vec2(float(i*3242174889U+uint(uSeed)*2654435769U),float(i*2447445414U+uint(uSeed)*1640531527U))/4294967296.; }
`;

// ---------------------------------------------------------------- what the picture holds: brightness, contrast, edges, depth
export const ANALYSE = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uS,uD,uPrev; uniform vec2 uPx; uniform float uHasD,uMix,uFirst;
float L(vec2 u){ return dot(texture(uS,clamp(u,0.,1.)).rgb,vec3(.299,.587,.114)); }
void main(){ vec2 e=uPx; float s[9]; float m=0.,m2=0.; int k=0;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ float v=L(vUv+vec2(x,y)*e); s[k++]=v; float w=(x==0?2.:1.)*(y==0?2.:1.)/16.; m+=v*w; m2+=v*v*w; }
  // and wider, so local contrast is about the neighbourhood and not about the grain
  float wide=0.; for(int i=0;i<8;i++){ float a=float(i)*.7854; wide+=L(vUv+vec2(cos(a),sin(a))*e*5.)/8.; }
  float gx=(s[2]+2.*s[5]+s[8]-s[0]-2.*s[3]-s[6]), gy=(s[6]+2.*s[7]+s[8]-s[0]-2.*s[1]-s[2]);
  vec4 v=vec4(m,clamp(abs(m-wide)*2.+sqrt(max(m2-m*m,0.))*2.,0.,1.),clamp(length(vec2(gx,gy))*.7,0.,1.),uHasD>.5?dot(texture(uD,vUv).rgb,vec3(1./3.)):m);
  o=uFirst>.5?v:mix(texture(uPrev,vUv),v,uMix); }`;
// Brightness, contrast, edges and depth of `src` at w x h, eased in time so a noisy video does not make them jitter.
export function analyse(c, src, depth, w, h, dt, ease = 14) {
  const e = c.eng,
    s = c.state,
    F = s.F || {},
    fresh = !F.anA || F.anA.w !== w || F.anA.h !== h;
  const a = keep(c, 'anA', w, h),
    b = keep(c, 'anB', w, h),
    to = s.anFlip ? a : b,
    from = s.anFlip ? b : a;
  s.anFlip = !s.anFlip;
  e.pass(
    'fields:analyse',
    ANALYSE,
    to,
    {
      uPx: [1 / w, 1 / h],
      uHasD: depth ? 1 : 0,
      uMix: 1 - Math.exp(-Math.max(dt, 0.001) * ease),
      uFirst: fresh || !(c.t >= (s.anT ?? 1e9)) || c.t - s.anT > 0.5 ? 1 : 0,
    },
    { uS: src || e.black, uD: depth || e.black, uPrev: from.tex },
  );
  s.anT = c.t;
  return to;
}

// ---------------------------------------------------------------- following points
// Corners of the picture, each with an identity it keeps for as long as it can be found again. Works on a small
// brightness picture (gw x gh, 0 to 255). A point looks for its own little patch near where it was heading; one that
// can no longer be found fades out, and the strongest corner nobody is on takes its place.
export class Tracker {
  constructor() {
    this.pts = [];
    this.next = 1;
    this.fw = 0;
  }
  step(L, gw, gh, want, gap, dt) {
    if (this.fw !== gw * 10000 + gh) {
      this.fw = gw * 10000 + gh;
      this.pts = [];
    }
    const n = gw * gh,
      S = this.S?.length === n ? this.S : (this.S = new Float32Array(n)),
      R = 2; // patch half-size
    let top = 1e-6;
    for (let y = 3; y < gh - 3; y++)
      for (let x = 3; x < gw - 3; x++) {
        let xx = 0,
          yy = 0,
          xy = 0;
        for (let j = -1; j <= 1; j++)
          for (let i = -1; i <= 1; i++) {
            const k = (y + j) * gw + x + i,
              dx = L[k + 1] - L[k - 1],
              dy = L[k + gw] - L[k - gw];
            xx += dx * dx;
            yy += dy * dy;
            xy += dx * dy;
          }
        const s = (xx + yy - Math.sqrt((xx - yy) ** 2 + 4 * xy * xy)) / 2;
        S[y * gw + x] = s;
        if (s > top) top = s;
      }
    const cost = (p, x, y) => {
      let s = 0,
        k = 0;
      for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) s += Math.abs(L[(y + j) * gw + x + i] - p.patch[k++]);
      return s / k;
    };
    const cut = (p, x, y) => {
      let k = 0;
      for (let j = -R; j <= R; j++)
        for (let i = -R; i <= R; i++) {
          const v = L[(y + j) * gw + x + i];
          p.patch[k] = p.age ? p.patch[k] * 0.8 + v * 0.2 : v;
          k++;
        }
    };
    const inside = (x, y) => x >= 4 && y >= 4 && x < gw - 4 && y < gh - 4;
    const taken = new Uint8Array(n),
      block = (x, y) => {
        const g = Math.ceil(gap);
        for (let j = Math.max(0, y - g); j <= Math.min(gh - 1, y + g); j++)
          for (let i = Math.max(0, x - g); i <= Math.min(gw - 1, x + g); i++) taken[j * gw + i] = 1;
      };
    let live = 0;
    for (const p of this.pts) {
      if (!p.on) continue;
      const px = Math.round(p.x + p.vx),
        py = Math.round(p.y + p.vy);
      let bx = 0,
        by = 0,
        bc = 1e9;
      for (let j = -4; j <= 4; j++)
        for (let i = -4; i <= 4; i++) {
          if (!inside(px + i, py + j)) continue;
          const q = cost(p, px + i, py + j) + (Math.abs(i) + Math.abs(j)) * 0.15;
          if (q < bc) ((bc = q), (bx = px + i), (by = py + j));
        }
      if (bc > 30 || S[by * gw + bx] < top * 0.0006 || ++live > want || (p.age > 4 && taken[by * gw + bx])) {
        p.on = false;
        continue;
      }
      // between the grid's points: where a curve through the neighbouring costs is lowest
      const sub = (a, b) => {
          const d = a + b - 2 * bc;
          return d > 0.01 ? Math.max(-0.5, Math.min(0.5, (a - b) / (2 * d))) : 0;
        },
        still = bx === Math.round(p.x) && by === Math.round(p.y),
        fx = bx + (still ? p.x - bx : sub(cost(p, bx - 1, by), cost(p, bx + 1, by))),
        fy = by + (still ? p.y - by : sub(cost(p, bx, by - 1), cost(p, bx, by + 1)));
      p.vx = p.vx * 0.5 + (fx - p.x) * 0.5;
      p.vy = p.vy * 0.5 + (fy - p.y) * 0.5;
      p.x = fx;
      p.y = fy;
      p.s = S[by * gw + bx] / top;
      cut(p, bx, by);
      p.age++;
      block(bx, by);
    }
    if (live < want) {
      const C = [];
      for (let y = 5; y < gh - 5; y++)
        for (let x = 5; x < gw - 5; x++) {
          const k = y * gw + x,
            s = S[k];
          if (s > top * 0.002 && s >= S[k - 1] && s >= S[k + 1] && s >= S[k - gw] && s >= S[k + gw] && !taken[k]) C.push(k);
        }
      C.sort((a, b) => S[b] - S[a]);
      for (const k of C) {
        if (live >= want) break;
        if (taken[k]) continue;
        const x = k % gw,
          y = (k / gw) | 0,
          p = { id: this.next++, x, y, vx: 0, vy: 0, age: 0, a: 0, on: true, s: S[k] / top, patch: new Float32Array(25) };
        cut(p, x, y);
        this.pts.push(p);
        block(x, y);
        live++;
      }
    }
    return this;
  }
  // every frame, whether or not a new picture arrived: points fade in and out rather than blink
  ease(dt) {
    for (const p of this.pts) p.a = Math.max(0, Math.min(1, p.a + (p.on ? dt * 2.5 : -dt * 2)));
    this.pts = this.pts.filter(p => p.on || p.a > 0);
    return this.pts;
  }
}
// The links between points (P holds x, y, z of each): each to its `k` nearest within `r`, every pair once. Points are
// sorted into boxes `r` across first, so each looks only at the boxes round its own.
export function neighbours(P, n, r, k) {
  const box = new Map(),
    out = [],
    seen = new Set(),
    key = (x, y, z) => (x + 512) * 1048576 + (y + 512) * 1024 + z + 512,
    B = v => Math.floor(v / r);
  if (!(r > 0) || k < 1) return out;
  for (let i = 0; i < n; i++) {
    const q = key(B(P[i * 3]), B(P[i * 3 + 1]), B(P[i * 3 + 2]));
    if (box.has(q)) box.get(q).push(i);
    else box.set(q, [i]);
  }
  for (let i = 0; i < n; i++) {
    const x = P[i * 3],
      y = P[i * 3 + 1],
      z = P[i * 3 + 2],
      near = [];
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (let c = -1; c <= 1; c++)
          for (const j of box.get(key(B(x) + a, B(y) + b, B(z) + c)) || []) {
            if (j === i) continue;
            const d = Math.hypot(P[j * 3] - x, P[j * 3 + 1] - y, P[j * 3 + 2] - z);
            if (d < r) near.push([d, j]);
          }
    near.sort((a, b) => a[0] - b[0]);
    for (const [d, j] of near.slice(0, k)) {
      const q = Math.min(i, j) * 100000 + Math.max(i, j);
      if (!seen.has(q)) (seen.add(q), out.push([i, j, 1 - d / r]));
    }
  }
  return out;
}

// ---------------------------------------------------------------- markers, lines and type
// Everything is one instanced square: a line between two places, a dot, a ring, a small square or a character. A place is either
// in space or, with `map`, a spot on the node's own surface (u, v, lift), which the graphics card looks up, so a
// marker stays on a moving surface exactly.
const CH = 32,
  COLS = 16,
  ROWS = 6;
const ATLAS = new WeakMap();
export function glyphs(gl) {
  let t = ATLAS.get(gl);
  if (t) return t;
  const cv = document.createElement('canvas'),
    W = 40,
    H = 64;
  cv.width = W * COLS;
  cv.height = H * ROWS;
  const x = cv.getContext('2d');
  x.fillStyle = '#000';
  x.fillRect(0, 0, cv.width, cv.height);
  x.fillStyle = '#fff';
  x.font = '400 52px ui-monospace, Menlo, "SF Mono", Consolas, "DejaVu Sans Mono", monospace';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  for (let i = 0; i < COLS * ROWS - 1; i++)
    x.fillText(String.fromCharCode(CH + i), W * ((i % COLS) + 0.5), H * (((i / COLS) | 0) + 0.53), W);
  t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  ATLAS.set(gl, t);
  return t;
}
const markVert = map => `#version 300 es
precision highp float; precision highp int;
layout(location=0) in vec4 iA; layout(location=1) in vec4 iB; layout(location=2) in vec4 iC;
uniform mat4 uVP; uniform vec2 uVPs; uniform float uRef,uPersp,uBias; out vec2 vQ; out vec4 vC; flat out int vK; out float vPx;
${map || 'vec3 onMap(vec3 q){ return q; }'}
void main(){
  int k=int(iB.w+.5); bool mp=k>=10; k=k%10; vK=k; vC=iC; vPx=1.; vQ=vec2(0.); gl_Position=vec4(2.,2.,2.,1.);
  vec2 q=vec2(float(gl_VertexID&1),float(gl_VertexID>>1)); float u=uVPs.y<uVPs.x?uVPs.y/1080.:uVPs.x/1080.;
  vec4 a=uVP*vec4(mp?onMap(iA.xyz):iA.xyz,1.);
  float ps=mix(1.,clamp(uRef/max(a.w,.05),.4,2.6),uPersp);
  if(k==0){
    vec4 b=uVP*vec4(mp?onMap(iB.xyz):iB.xyz,1.); float nr=.03; if(a.w<nr&&b.w<nr) return;
    if(a.w<nr) a=mix(a,b,(nr-a.w)/(b.w-a.w)); else if(b.w<nr) b=mix(a,b,(nr-a.w)/(b.w-a.w));
    vec2 sa=a.xy/a.w*uVPs*.5, sb=b.xy/b.w*uVPs*.5, d=sb-sa; float l=length(d); vec2 t=l>1e-3?d/l:vec2(1.,0.), n=vec2(-t.y,t.x);
    float w=iA.w*u*ps, cov=min(w,1.); w=max(w,1.); vPx=w*.5+.75; vC.a*=cov; vec4 c=q.x>.5?b:a; float s=q.y*2.-1.;
    c.xy+=n*s*vPx*2./uVPs*c.w; vQ=vec2(q.x,s); c.z-=uBias*c.w; gl_Position=c; return;
  }
  if(a.w<.03) return;
  if(k==3){
    float h=iA.w*u, w=h*.6; vec2 at=floor((a.xy/a.w*.5+.5)*uVPs)+floor(iB.xy*u+.5), p=at+q*vec2(w,h); int ch=int(iB.z+.5)-${CH};
    vQ=(vec2(float(ch%${COLS}),float(ch/${COLS}))+vec2(q.x,1.-q.y))/vec2(${COLS}.,${ROWS}.);
    gl_Position=vec4((p/uVPs*2.-1.)*a.w,a.z-uBias*a.w,a.w); return;
  }
  float r=max(iA.w*u*ps*.5,.75); vC.a*=min(iA.w*u*ps/1.5,1.); vPx=r+1.; vQ=(q*2.-1.)*vPx; vec4 c=a; c.xy+=vQ*2./uVPs*c.w; c.z-=uBias*c.w; vQ/=r; vPx=r; gl_Position=c;
}`;
const MARK_FRAG = `#version 300 es
precision highp float; in vec2 vQ; in vec4 vC; flat in int vK; in float vPx; uniform sampler2D uA; uniform float uAdd; out vec4 o;
void main(){ float a=1.;
  if(vK==0) a=clamp((1.-abs(vQ.y))*vPx,0.,1.);
  else if(vK==3) a=texture(uA,vQ).r;
  else { float d=vK==4||vK==5?max(abs(vQ.x),abs(vQ.y)):length(vQ), e=1./vPx; a=1.-smoothstep(1.-e,1.+e,d);
    if(vK==2||vK==5) a*=smoothstep(1.-2.6*e,1.-1.2*e,d); }
  a*=vC.a; if(a<.003) discard; o=vec4(vC.rgb*a,a*(1.-uAdd)); }`;
export class Marks {
  constructor() {
    this.d = new Float32Array(12 * 512);
    this.n = 0;
    this.from = 0;
  }
  put(...v) {
    if ((this.n + 1) * 12 > this.d.length) {
      const d = new Float32Array(this.d.length * 2);
      d.set(this.d);
      this.d = d;
    }
    this.d.set(v, this.n++ * 12);
  }
  clear() {
    this.n = 0;
    return this;
  }
  line(a, b, col, al, w = 1, map = 0) {
    this.put(a[0], a[1], a[2], w, b[0], b[1], b[2], map * 10, col[0], col[1], col[2], al);
  }
  // kind: 1 dot, 2 ring, 4 square, 5 square outline
  mark(kind, a, col, al, size, map = 0) {
    this.put(a[0], a[1], a[2], size, 0, 0, 0, kind + map * 10, col[0], col[1], col[2], al);
  }
  // text whose bottom left corner is (dx, dy) away from the place, all in pixels of a 1080 picture
  text(a, str, col, al, size, dx = 0, dy = 0, map = 0) {
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      if (ch > 32 && ch < 127) this.put(a[0], a[1], a[2], size, dx + i * size * 0.6, dy, ch, 3 + map * 10, col[0], col[1], col[2], al);
    }
  }
  // Draw all of it into what is bound. key and map name the lookup a surface needs (see onMap), with its uniforms.
  draw(e, w, h, VP, { key = '', map = '', u = {}, s = {}, ref = 3, persp = 0, bias = 0, add = 0, depth = false } = {}) {
    if (!this.n) return;
    const gl = e.gl,
      pm = e.program('fields:marks' + key, { vert: markVert(map), frag: MARK_FRAG });
    if (!pm) return;
    if (!this.vao) {
      this.vao = gl.createVertexArray();
      this.buf = gl.createBuffer();
    }
    gl.useProgram(pm.prog);
    setMat(e, pm, 'uVP', VP);
    e.setUniforms(pm, { ...u, uVPs: [w, h], uRef: ref, uPersp: persp, uBias: bias, uAdd: add }, { ...s, uA: glyphs(gl) });
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, this.d.subarray(0, this.n * 12), gl.DYNAMIC_DRAW);
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 48, i * 16);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (depth) gl.enable(gl.DEPTH_TEST);
    else gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.n);
    gl.depthMask(true);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }
  free(e) {
    if (this.vao) (e.gl.deleteVertexArray(this.vao), e.gl.deleteBuffer(this.buf));
    this.vao = this.buf = null;
  }
}

// ---------------------------------------------------------------- the rest
// How much of the full number of particles to draw. On Automatic it follows how fast frames really come, down to a
// quarter, and creeps back up; a held frame or a slow start is not counted.
export function quality(c, mode) {
  if (mode === 1) return 1;
  if (mode === 2) return 0.35;
  const s = c.state,
    now = performance.now(),
    ms = now - (s.qT || now);
  s.qT = now;
  s.q ??= matchMedia('(pointer:coarse)').matches ? 0.7 : 1;
  if (ms > 4 && ms < 250 && c.t !== s.qt) {
    s.qms = s.qms ? s.qms * 0.95 + ms * 0.05 : ms;
    s.qn = (s.qn || 0) + 1;
    if (s.qn > 45) {
      if (s.qms > 30) s.q = Math.max(0.25, s.q * 0.88);
      else if (s.qms < 19) s.q = Math.min(1, s.q * 1.03);
      s.qn = 25;
    }
  }
  s.qt = c.t;
  return s.q;
}
// a table of numbers as a picture, four to a pixel (Tracking coordinates)
export function dataPic(c, name, w, h, data) {
  const e = c.eng,
    gl = e.gl,
    r = keep(c, name, w, h);
  e.filter(r, 1);
  gl.bindTexture(gl.TEXTURE_2D, r.tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  if (e.floatOK) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.FLOAT, data);
  else
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      w,
      h,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      Uint8Array.from(data, v => Math.max(0, Math.min(255, v * 255))),
    );
  return r;
}
// Reads a small float picture back at once. Only for an output something is wired to (a 3D scene made from the surface).
export function readFloats(c, rt) {
  const gl = c.eng.gl,
    n = rt.w * rt.h * 4;
  gl.bindFramebuffer(gl.FRAMEBUFFER, rt.fbo);
  if (c.eng.floatOK) {
    const f = new Float32Array(n);
    gl.readPixels(0, 0, rt.w, rt.h, gl.RGBA, gl.FLOAT, f);
    return f;
  }
  const b = new Uint8Array(n);
  gl.readPixels(0, 0, rt.w, rt.h, gl.RGBA, gl.UNSIGNED_BYTE, b);
  return Float32Array.from(b, v => v / 255);
}
export const NDC = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
export const signed = (v, d = 3) => (v < 0 ? '-' : '+') + Math.abs(v).toFixed(d);
// small blocks as a 3D scene: place(i) gives x, y, z and size, col their colours (four numbers each)
export function bitScene(s, n, place, col) {
  const inst = new Float32Array(n * 16),
    icol = new Float32Array(n * 3);
  let m = 0;
  for (let i = 0; i < n; i++) {
    const p = place(i);
    if (!(p[3] > 0)) continue;
    inst[m * 16] = inst[m * 16 + 5] = inst[m * 16 + 10] = p[3];
    inst[m * 16 + 15] = 1;
    inst.set(p.slice(0, 3), m * 16 + 12);
    icol.set(col.subarray(i * 4, i * 4 + 3), m * 3);
    m++;
  }
  const g = emptyScene();
  s.bit ||= box(1, 1, 1);
  if (m) g.items.push({ mesh: s.bit, xf: I4(), inst: inst.subarray(0, m * 16), icol: icol.subarray(0, m * 3) });
  return g;
}
