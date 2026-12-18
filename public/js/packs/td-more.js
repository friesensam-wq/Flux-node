// What TouchDesigner has that Spectra didn't (see TOUCHDESIGNER.md). Pictures: Resolution, Fit, Math, Projection,
// Select, Cache select, Time machine, Trail graph and Screen capture. Signals: Keyboard, Gamepad, Parameter,
// Button and Performance. Data: Table.
import { R, S, C, B, T, G, W } from '../kit.js';
import { NODE_TYPES } from '../nodes.js';
import { FIT, fitParams, uploadFit } from '../sources.js';

export const TD_MORE_NODES = [];
const add = d => TD_MORE_NODES.push(d);
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

// A node by the name it shows (its own name, or its type's), for the nodes that reach others without a wire.
// An exact match wins over one that only starts the same way.
export function findNode(g, name, skip) {
  const q = String(name || '')
    .trim()
    .toLowerCase();
  if (!q || !g) return null;
  let near = null;
  for (const m of g.nodes.values()) {
    if (m.id === skip || m.id === '__post') continue;
    const nm = String(m.name || NODE_TYPES[m.type]?.label || '').toLowerCase();
    if (nm === q) return m;
    if (!near && nm.startsWith(q)) near = m;
  }
  return near;
}
// glide a signal toward where it is going; 0 jumps straight there
function glide(st, target, amount, dt) {
  if (!(amount > 0) || st.gv === undefined) return (st.gv = target);
  st.gv += (target - st.gv) * (1 - Math.exp(-dt / (amount * 0.6)));
  return st.gv;
}

// ---------------------------------------------------------------- Resolution
const SIZE_OPTS = ['Half', 'Quarter', 'Eighth', 'Double', 'Custom', 'Same as the picture coming in'];
add({
  type: 'restop',
  label: 'Resolution',
  cat: 'fx',
  inputs: 1,
  plain: true,
  desc: 'Makes the picture bigger or smaller: half, quarter, eighth, double or a size you type. Shrinking averages the pixels so nothing sparkles; Hard pixels keeps them square, for a pixel-art look. Like the Resolution TOP.',
  params: [
    S('res', 'Size', SIZE_OPTS, 0),
    W(R('w', 'Width', 8, 4096, 640, 1), { res: [4] }),
    W(R('h', 'Height', 8, 4096, 360, 1), { res: [4] }),
    S('filt', 'Scaling', ['Smooth (averages the pixels)', 'Hard pixels (nearest)'], 0),
  ],
  outSize(p, W, H, ins) {
    const r = p.res | 0,
      src = ins?.[0];
    let w, h;
    if (r === 4) ((w = +p.w || 640), (h = +p.h || 360));
    else if (r === 5 && src) ((w = src.w), (h = src.h));
    else {
      const k = [0.5, 0.25, 0.125, 2][r] ?? 1;
      ((w = W * k), (h = H * k));
    }
    const cap = Math.min(1, 4096 / Math.max(w, h));
    return [Math.max(8, Math.round(w * cap)), Math.max(8, Math.round(h * cap))];
  },
  frag: `
void main(){
  vec2 src=vec2(textureSize(uIn0,0));
  if(p_filt>.5){ fragColor=vec4(texelFetch(uIn0,ivec2(min(vUv*src,src-1.)),0).rgb,1.); return; }
  vec2 r=src/uRes;
  if(max(r.x,r.y)<=1.01){ fragColor=vec4(texture(uIn0,vUv).rgb,1.); return; }
  // the mean of the patch of pixels under this one: up to 4 x 4 smooth taps, each already the mean of 2 x 2
  vec2 n=clamp(ceil(r*.5),1.,4.); vec3 s=vec3(0.);
  for(int j=0;j<4;j++) for(int i=0;i<4;i++){
    if(float(i)>=n.x||float(j)>=n.y) continue;
    s+=texture(uIn0,vUv+((vec2(i,j)+.5)/n-.5)/uRes).rgb;
  }
  fragColor=vec4(s/(n.x*n.y),1.);
}`,
});

// ---------------------------------------------------------------- Fit
add({
  type: 'fit',
  label: 'Fit',
  cat: 'fx',
  inputs: 1,
  plain: true,
  desc: 'Places a picture of any shape in the frame: fit it inside, fill and crop, stretch, or show it at its actual pixels, lined up where you like. Like the Fit TOP.',
  params: [
    S('fit', 'Fit', ['Fit inside (show all of it)', 'Fill the frame (crop)', 'Stretch to the frame', 'Actual pixels'], 0),
    R('ax', 'Line up left / right', -1, 1, 0),
    R('ay', 'Line up bottom / top', -1, 1, 0),
    R('zoom', 'Zoom', 0.25, 4, 1),
    S('outside', 'Around the picture', ['Background colour', 'Repeat', 'Mirror', 'Stretch the edge'], 0),
    W(C('bg', 'Background', '#000000'), { outside: [0] }),
  ],
  frag: `
void main(){
  vec2 src=vec2(textureSize(uIn0,0)); float M=src.x/src.y, A=uAspect; vec2 s;
  if(p_fit<.5) s=A>M?vec2(M/A,1.):vec2(1.,A/M);
  else if(p_fit<1.5) s=A>M?vec2(1.,A/M):vec2(M/A,1.);
  else if(p_fit<2.5) s=vec2(1.);
  else s=src/uRes;
  s*=p_zoom;
  vec2 c=.5+vec2(p_ax,p_ay)*(1.-s)*.5, uv=(vUv-c)/s+.5;
  if(uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.){
    if(p_outside<.5){ fragColor=vec4(p_bg,1.); return; }
    uv=p_outside<1.5?fract(uv):p_outside<2.5?mirr(uv):clamp(uv,0.,1.);
  }
  fragColor=vec4(texture(uIn0,uv).rgb,1.);
}`,
});

// ---------------------------------------------------------------- Math
add({
  type: 'mathtop',
  label: 'Math',
  cat: 'fx',
  inputs: 2,
  plain: true,
  inputNames: ['picture', 'second picture (optional)'],
  desc: 'Arithmetic on every pixel: combine with a second picture or a number, run a function (sine, log, power, steps), remap a range, set the gamma, on all channels or one. Like the Math and Function TOPs.',
  params: [
    S('pre', 'First', ['Nothing', 'Negative (1 − x)', 'Absolute', 'Square', 'Square root'], 0),
    S(
      'comb',
      'Combine with',
      [
        'Nothing',
        'Port 2: add',
        'Port 2: subtract',
        'Port 2: multiply',
        'Port 2: divide',
        'Port 2: the brighter',
        'Port 2: the darker',
        'Port 2: average',
        'Port 2: difference',
        'A number: add',
        'A number: multiply',
        'A number: power',
      ],
      0,
    ),
    W(R('num', 'Number', -2, 4, 0.5), { comb: [9, 10, 11] }),
    S(
      'fn',
      'Function',
      [
        'None',
        'Sine (k waves)',
        'Cosine (k waves)',
        'Log (bend by k)',
        'Exp (bend by k)',
        'Power (x to the k)',
        'Step (at k ÷ 16)',
        'Repeat (k times)',
        'Steps (k levels)',
      ],
      0,
    ),
    W(R('k', 'k', 0, 16, 2, 0.05), { fn: [1, 2, 3, 4, 5, 6, 7, 8] }),
    G('Range'),
    R('flo', 'From low', -1, 2, 0),
    R('fhi', 'From high', -1, 2, 1),
    R('tlo', 'To low', -1, 2, 0),
    R('thi', 'To high', -1, 2, 1),
    R('gamma', 'Gamma', 0.1, 5, 1),
    R('gain', 'Multiply', 0, 4, 1),
    R('bias', 'Add', -1, 1, 0),
    S('chan', 'Channels', ['Red, green and blue', 'Red only', 'Green only', 'Blue only', 'Brightness (keeps the colour)'], 0),
    B('clamp', 'Keep between 0 and 1'),
  ],
  frag: `
float pre(float x){ return p_pre<.5?x:p_pre<1.5?1.-x:p_pre<2.5?abs(x):p_pre<3.5?x*x:sqrt(max(x,0.)); }
float comb(float a,float b){
  float m=p_comb;
  if(m<.5||(m<8.5&&uHas.y<.5)) return a;
  if(m<1.5) return a+b; if(m<2.5) return a-b; if(m<3.5) return a*b;
  if(m<4.5) return a/(abs(b)<1e-4?1e-4:b);
  if(m<5.5) return max(a,b); if(m<6.5) return min(a,b); if(m<7.5) return (a+b)*.5; if(m<8.5) return abs(a-b);
  if(m<9.5) return a+p_num; if(m<10.5) return a*p_num; return pow(max(a,0.),p_num);
}
float fn(float x){
  float m=p_fn, k=max(p_k,1e-3);
  if(m<.5) return x;
  if(m<1.5) return .5+.5*sin(x*k*6.2831853);
  if(m<2.5) return .5+.5*cos(x*k*6.2831853);
  if(m<3.5) return log(1.+max(x,0.)*k)/log(1.+k);
  if(m<4.5) return (exp(x*k)-1.)/(exp(k)-1.);
  if(m<5.5) return pow(max(x,0.),p_k);
  if(m<6.5) return step(p_k/16.,x);
  if(m<7.5) return fract(x*k);
  return floor(x*k+.5)/k;
}
float doit(float a,float b){
  float x=fn(comb(pre(a),b));
  x=(x-p_flo)/(abs(p_fhi-p_flo)<1e-4?1e-4:p_fhi-p_flo)*(p_thi-p_tlo)+p_tlo;
  x=sign(x)*pow(abs(x),1./p_gamma);
  x=x*p_gain+p_bias;
  return p_clamp>.5?clamp(x,0.,1.):x;
}
void main(){
  vec3 a=texture(uIn0,vUv).rgb, b=texture(uIn1,vUv).rgb, c=a;
  if(p_chan<.5) c=vec3(doit(a.r,b.r),doit(a.g,b.g),doit(a.b,b.b));
  else if(p_chan<1.5) c.r=doit(a.r,b.r);
  else if(p_chan<2.5) c.g=doit(a.g,b.g);
  else if(p_chan<3.5) c.b=doit(a.b,b.b);
  else { float l=luma(a), n=doit(l,luma(b)); c=l>1e-4?a*(n/l):vec3(n); }
  fragColor=vec4(c,1.);
}`,
});

// ---------------------------------------------------------------- Projection
add({
  type: 'projection',
  label: 'Projection',
  cat: 'fx',
  inputs: 1,
  plain: true,
  desc: 'Turns a 360° panorama into a dome (fisheye), a little planet, an ordinary view you can look around in, or a cube cross, and a fisheye back into a panorama. Like the Projection TOP.',
  params: [
    S(
      'mode',
      'Turn',
      [
        'Panorama into a dome (fisheye)',
        'Panorama into a little planet',
        'Panorama into a view to look around',
        'Fisheye into a panorama',
        'Panorama into a cube cross',
      ],
      0,
    ),
    W(R('fov', 'Lens angle', 30, 360, 180, 1, '°'), { mode: [0, 1, 2, 3] }),
    R('pan', 'Turn', -180, 180, 0, 1, '°'),
    R('tilt', 'Tilt', -90, 90, 0, 1, '°'),
    R('roll', 'Roll', -180, 180, 0, 1, '°'),
    R('spin', 'Keep turning', -60, 60, 0, 1, '°/s'),
    W(R('zoom', 'Zoom', 0.3, 4, 1), { mode: [0, 1, 2] }),
    C('bg', 'Outside', '#000000'),
  ],
  frag: `
mat3 rY(float a){float c=cos(a),s=sin(a);return mat3(c,0.,-s,0.,1.,0.,s,0.,c);}
mat3 rX(float a){float c=cos(a),s=sin(a);return mat3(1.,0.,0.,0.,c,s,0.,-s,c);}
mat3 rZ(float a){float c=cos(a),s=sin(a);return mat3(c,s,0.,-s,c,0.,0.,0.,1.);}
mat3 vr(){ return rY(radians(p_pan)+uTime*radians(p_spin))*rX(radians(p_tilt))*rZ(radians(p_roll)); }
// a direction to a place in a panorama: straight ahead (-z) in the middle, up at the top
vec2 eq(vec3 d){ return vec2(atan(d.x,-d.z)/(2.*PI)+.5, asin(clamp(d.y,-1.,1.))/PI+.5); }
vec3 pano(vec3 d){ return texture(uIn0,eq(vr()*d)).rgb; }
void main(){
  vec2 p=(vUv-.5)*vec2(uAspect,1.)/p_zoom; vec3 col=p_bg; float m=p_mode;
  if(m<.5){
    // a dome master: the middle looks straight up, the front is at the bottom
    float r=length(p)*2.;
    if(r<=1.){ float th=r*radians(p_fov)*.5, ph=atan(p.y,p.x); col=pano(vec3(sin(th)*cos(ph),cos(th),sin(th)*sin(ph))); }
  } else if(m<1.5){
    // stereographic, looking straight down: the horizon at the top and bottom of the frame for a 180° lens
    float th=2.*atan(length(p)*2.*tan(radians(min(p_fov,350.))*.25)), ph=atan(p.y,p.x);
    col=pano(vec3(sin(th)*cos(ph),-cos(th),sin(th)*sin(ph)));
  } else if(m<2.5){
    float f=.5/tan(radians(clamp(p_fov,10.,170.))*.5);
    col=pano(normalize(vec3(p,-f)));
  } else if(m<3.5){
    // every place in the panorama, looked up in a fisheye that points straight up
    float lon=(vUv.x-.5)*2.*PI, lat=(vUv.y-.5)*PI;
    vec3 d=transpose(vr())*vec3(cos(lat)*sin(lon),sin(lat),-cos(lat)*cos(lon));
    float th=acos(clamp(d.y,-1.,1.)), half_=radians(p_fov)*.5;
    if(th<=half_){
      vec2 src=vec2(textureSize(uIn0,0)); float ph=atan(d.z,d.x);
      col=texture(uIn0,.5+vec2(cos(ph)*src.y/src.x,sin(ph))*(th/half_)*.5).rgb;
    }
  } else {
    // four faces across the middle row (left, front, right, back), up above the front and down below it
    vec2 cell=floor(vUv*vec2(4.,3.)), q=fract(vUv*vec2(4.,3.))*2.-1.; vec3 d=vec3(0.); bool on=true;
    if(cell.y==1.){ d=cell.x==0.?vec3(-1.,q.y,-q.x):cell.x==1.?vec3(q.x,q.y,-1.):cell.x==2.?vec3(1.,q.y,q.x):vec3(-q.x,q.y,1.); }
    else if(cell.x==1.) d=cell.y==2.?vec3(q.x,1.,q.y):vec3(q.x,-1.,-q.y);
    else on=false;
    if(on) col=pano(normalize(d));
  }
  fragColor=vec4(col,1.);
}`,
});

// ---------------------------------------------------------------- Select
add({
  type: 'selecttop',
  label: 'Select',
  cat: 'src',
  inputs: 0,
  plain: true,
  desc: 'Shows the picture of any other node, by its name, without a wire: type the name shown on the node. Handy for reusing one picture in a far corner of a big project. Like the Select TOP.',
  params: [T('from', 'Name of the node to show', 'Footage'), C('bg', 'When there is nothing to show', '#101216')],
  refs(n, g) {
    const m = findNode(g, n.params.from, n.id);
    return m && !NODE_TYPES[m.type]?.evalMod ? [m.id] : [];
  },
  frag: `void main(){ vec3 c=uHas.x>.5?texture(uIn0,vUv).rgb:p_bg; if(uHas.x<.5){ vec2 g=floor(vUv*vec2(uAspect,1.)*12.); c+=.025*mod(g.x+g.y,2.); } fragColor=vec4(c,1.); }`,
  render(c) {
    const m = findNode(c.graph, c.P.from, c.node.id),
      pic = m && c.pic(m.id);
    // never its own picture (a node named after itself), which would be read while it is being drawn
    const ok = pic && pic !== c.out && pic.tex;
    c.run('main', c.out, { uHas: [ok ? 1 : 0, 0] }, { uIn0: ok ? pic.tex : null });
  },
});

// ---------------------------------------------------------------- frame history (Cache select, Time machine)
// up to about 12 million pixels across all the kept frames (48 MB), whatever the frame size
function history(c, n) {
  const s = c.state,
    k = Math.min(1, Math.sqrt(12e6 / (n * c.out.w * c.out.h))),
    w = Math.max(16, Math.round(c.out.w * k)),
    h = Math.max(16, Math.round(c.out.h * k));
  if (!s.hist || s.hist.n !== n || s.hist.w !== w || s.hist.h !== h) {
    c.eng.freeLayers(s.hist);
    s.hist = c.eng.layers(w, h, n);
    s.head = -1;
    s.filled = 0;
    s.fc = 0;
  }
  return s.hist;
}
function record(c, H, src, every = 1) {
  const s = c.state;
  if (!src || s.fc++ % Math.max(1, every | 0)) return;
  s.head = (s.head + 1) % H.n;
  c.eng.copy(src, H.layer[s.head]);
  s.filled = Math.min(H.n, s.filled + 1);
}
const disposeHistory = (st, e) => {
  e.freeLayers(st.hist);
  st.hist = null;
};
const HIST = `uniform mediump sampler2DArray uHist; uniform float uHead; uniform float uN; uniform float uFilled;
vec3 past(float k){
  k=clamp(k,0.,max(uFilled-1.,0.)); float a=floor(k);
  vec3 c0=texture(uHist,vec3(vUv,mod(uHead-a+uN,uN))).rgb, c1=texture(uHist,vec3(vUv,mod(uHead-min(a+1.,uFilled-1.)+uN,uN))).rgb;
  return mix(c0,c1,p_blend>.5?k-a:step(.5,k-a));
}`;

add({
  type: 'cacheselect',
  label: 'Cache select',
  cat: 'glitch',
  inputs: 1,
  plain: true,
  desc: 'Keeps the last frames and shows one of them: a fixed number of frames back, the kept frames played as a loop or back and forth, or scrubbed with a slider. Stop recording to freeze a moment and loop it. Like the Cache and Cache Select TOPs.',
  params: [
    R('frames', 'Frames kept', 2, 64, 30, 1),
    R('every', 'Keep every', 1, 8, 1, 1, 'frames'),
    S(
      'play',
      'Show',
      ['A frame some way back', 'The kept frames, as a loop', 'The kept frames, back and forth', 'The frame I pick with Position'],
      0,
    ),
    W(R('back', 'Frames back', 0, 63, 10, 1), { play: [0] }),
    W(R('speed', 'Playback speed', 0.1, 4, 1, 0.05), { play: [1, 2] }),
    W(R('pos', 'Position (old to new)', 0, 1, 0.5), { play: [3] }),
    B('blend', 'Blend between frames', true),
    B('freeze', 'Stop recording (keep what is there)'),
  ],
  frag: HIST + `uniform float uK; void main(){ fragColor=vec4(uFilled<.5?texture(uIn0,vUv).rgb:past(uK),1.); }`,
  render(c) {
    const P = c.P,
      s = c.state,
      H = history(c, Math.round(P.frames));
    if (!P.freeze) record(c, H, c.ins[0], P.every);
    const f = s.filled,
      m = P.play | 0;
    let k = 0;
    if (f > 1) {
      if (m === 0) k = Math.min(P.back, f - 1);
      else if (m === 3) k = (1 - P.pos) * (f - 1);
      else {
        // frames played at 30 a second times the speed, oldest first
        const ph = (c.t * 30 * P.speed) / Math.max(1, P.every | 0);
        const at = m === 1 ? ph % f : (f - 1) * (1 - Math.abs(1 - ((ph / Math.max(1, f - 1)) % 2)));
        k = f - 1 - at;
      }
    }
    c.run('main', c.out, { uHead: s.head, uN: H.n, uFilled: f, uK: k }, { uHist: H, uIn0: c.ins[0]?.tex });
  },
  dispose: disposeHistory,
});

add({
  type: 'timemachine',
  label: 'Time machine',
  cat: 'glitch',
  inputs: 2,
  plain: true,
  inputNames: ['picture', 'time map (optional)'],
  desc: 'Every pixel from a different moment: a map says how far back each part of the picture reaches, so movement smears, slices and ripples through time. Plug any picture into port 2 as the map (bright = further back), or use one of the built-in maps. Like the Time Machine TOP.',
  params: [
    R('frames', 'Frames of history', 2, 64, 32, 1),
    S(
      'map',
      'How far back, from',
      [
        'The picture in port 2',
        'Top to bottom',
        'Left to right',
        'The middle outwards',
        'Drifting noise',
        'The picture’s own brightness',
        'Rings',
      ],
      1,
    ),
    R('depth', 'How far back at most', 0, 1, 1),
    R('scroll', 'Move the map', -1, 1, 0),
    B('invert', 'Flip the map'),
    B('blend', 'Blend between frames', true),
  ],
  frag:
    HIST +
    `
float mapv(){
  float m, s=uTime*p_scroll; vec2 q=(vUv-.5)*vec2(uAspect,1.);
  if(p_map<.5) m=uHas.y>.5?luma(texture(uIn1,vUv).rgb):1.-vUv.y;
  else if(p_map<1.5) m=1.-vUv.y;
  else if(p_map<2.5) m=vUv.x;
  else if(p_map<3.5) m=length(q)*1.4;
  else if(p_map<4.5) m=smoothstep(.25,.75,fbm(vUv*2.5+vec2(s,s*.6)));
  else if(p_map<5.5) m=luma(texture(uIn0,vUv).rgb);
  else m=fract(length(q)*4.);
  if(abs(p_scroll)>.001&&!(p_map>3.5&&p_map<4.5)) m=fract(m+s);
  m=clamp(m,0.,1.);
  return p_invert>.5?1.-m:m;
}
void main(){ fragColor=vec4(uFilled<.5?texture(uIn0,vUv).rgb:past(mapv()*p_depth*(uFilled-1.)),1.); }`,
  render(c) {
    const s = c.state,
      H = history(c, Math.round(c.P.frames));
    record(c, H, c.ins[0]);
    c.run('main', c.out, { uHead: s.head, uN: H.n, uFilled: s.filled }, { uHist: H, uIn0: c.ins[0]?.tex, uIn1: c.ins[1]?.tex });
  },
  dispose: disposeHistory,
});

// ---------------------------------------------------------------- Trail graph
add({
  type: 'plot',
  label: 'Trail graph',
  cat: 'gen',
  inputs: 0,
  plain: true,
  desc: 'Draws the last few seconds of a value as a moving graph: wire any signal onto Value. As a line, a filled area, bars or dots. Like looking at a Trail CHOP.',
  params: [
    R('value', 'Value (wire a signal here)', 0, 1, 0.5),
    R('secs', 'Seconds shown', 1, 30, 6, 0.5, 's'),
    S('style', 'Draw as', ['A line', 'A filled area', 'Bars', 'Dots'], 0),
    R('thick', 'Line thickness', 1, 16, 3, 0.5, 'px'),
    C('col', 'Colour', '#62c974'),
    C('bg', 'Background', '#07090c'),
    B('grid', 'Grid', true),
    B('glow', 'Glow', true),
  ],
  frag: `
uniform sampler2D uData; uniform float uN;
float val(float x,out float ok){
  float f=clamp(x,0.,1.)*(uN-1.), a=floor(f);
  vec4 p=texelFetch(uData,ivec2(int(a),0),0), q=texelFetch(uData,ivec2(int(min(a+1.,uN-1.)),0),0);
  ok=min(p.a,q.a);
  return mix((p.r*65280.+p.g*255.)/65535.,(q.r*65280.+q.g*255.)/65535.,f-a);
}
void main(){
  vec2 lo=vec2(.04,.1), hi=vec2(.96,.9), q=(vUv-lo)/(hi-lo), sz=(hi-lo)*uRes;
  vec3 col=p_bg; bool inside=q.x>=0.&&q.x<=1.&&q.y>=0.&&q.y<=1.;
  if(p_grid>.5&&inside){ vec2 g=q*vec2(8.,4.), d=abs(fract(g-.5)-.5)/fwidth(g); col+=vec3(.06)*(1.-min(min(d.x,d.y),1.)); }
  float ok, v=val(q.x,ok);
  if(q.x>=0.&&q.x<=1.&&ok>.5){
    float ok2, dx=1./sz.x, s=(val(q.x+dx,ok2)-val(q.x-dx,ok2))*.5*sz.y;   // slope, in pixels per pixel
    float d=abs(q.y-v)*sz.y/sqrt(1.+s*s), r=p_thick*.5, a=0.;
    if(p_style<.5) a=1.-smoothstep(r-1.,r+1.,d);
    else if(p_style<1.5) a=max(1.-smoothstep(r-1.,r+1.,d),q.y<v&&q.y>=0.?.35+.3*q.y/max(v,1e-3):0.);
    else if(p_style<2.5){ float b=floor(q.x*48.)/48.+.5/48., ok3, vb=val(b,ok3); float e=abs(fract(q.x*48.)-.5); a=q.y>=0.&&q.y<vb&&e<.36?1.:0.; v=vb; }
    else { float b=floor(q.x*48.)/48.+.5/48., ok3, vb=val(b,ok3); a=1.-smoothstep(r+1.,r+3.,length((vec2(b,vb)-q)*sz)); v=vb; }
    col=mix(col,p_col,a);
    if(p_glow>.5) col+=p_col*.5*exp(-d/(r*3.+2.))*(p_style>1.5?0.:1.);
  }
  fragColor=vec4(col,1.);
}`,
  render(c) {
    const s = c.state,
      P = c.P,
      N = 512;
    s.buf = s.buf || [];
    // one sample per moment: nothing piles up while paused, and a clock that jumps back starts afresh
    const last = s.buf[s.buf.length - 2];
    if (last !== undefined && c.t < last) s.buf.length = 0;
    if (last === undefined || c.t > last) s.buf.push(c.t, P.value);
    else s.buf[s.buf.length - 1] = P.value;
    while (s.buf.length > 4 && s.buf[2] < c.t - P.secs - 0.5) s.buf.splice(0, 2);
    // the value at 512 moments across the window, newest on the right; nothing where there is no history yet
    const d = s.data || (s.data = new Uint8Array(N * 4)),
      b = s.buf,
      t0 = c.t - P.secs;
    let j = 0;
    for (let i = 0; i < N; i++) {
      const tt = t0 + (i / (N - 1)) * P.secs;
      while (j + 2 < b.length && b[j + 2] <= tt) j += 2;
      const has = b[j] <= tt + 1e-6,
        v = Math.round(clamp(has ? b[j + 1] : 0) * 65535);
      d[i * 4] = v >> 8;
      d[i * 4 + 1] = v & 255;
      d[i * 4 + 3] = has ? 255 : 0;
    }
    s.tex = c.eng.uploadBytes(s.tex, N, 1, d);
    c.run('main', c.out, { uN: N }, { uData: s.tex });
  },
  dispose(st, e) {
    if (st.tex) e.gl.deleteTexture(st.tex);
    st.tex = null;
  },
});

// ---------------------------------------------------------------- Screen capture
// the card shown until something is shared
function placard(s) {
  if (s.card) return s.card;
  const cv = document.createElement('canvas');
  cv.width = 960;
  cv.height = 540;
  const g = cv.getContext('2d'),
    gr = g.createLinearGradient(0, 0, 0, 540);
  gr.addColorStop(0, '#15181e');
  gr.addColorStop(1, '#08090c');
  g.fillStyle = gr;
  g.fillRect(0, 0, 960, 540);
  g.strokeStyle = 'rgba(255,255,255,.55)';
  g.lineWidth = 6;
  g.strokeRect(380, 170, 200, 130);
  g.beginPath();
  g.moveTo(450, 330);
  g.lineTo(510, 330);
  g.stroke();
  g.fillStyle = 'rgba(255,255,255,.8)';
  g.font = '500 30px -apple-system,Segoe UI,Helvetica,Arial,sans-serif';
  g.textAlign = 'center';
  g.fillText('Press “Share a screen or window”', 480, 400);
  g.fillStyle = 'rgba(255,255,255,.45)';
  g.font = '22px -apple-system,Segoe UI,Helvetica,Arial,sans-serif';
  g.fillText('on a computer; phones can’t share their screen', 480, 440);
  return (s.card = cv);
}
add({
  type: 'screencap',
  label: 'Screen capture',
  cat: 'src',
  inputs: 1,
  optionalInput: true,
  inputNames: ['picture behind'],
  desc: 'A window, a browser tab or your whole screen, live, on a computer. The browser asks which one each time; the picture stays on your device. Like the Screen Grab TOP.',
  params: fitParams(1),
  actions: [{ id: 'screen', label: 'Share a screen or window' }],
  frag: FIT,
  render(c) {
    const inp = c.app?.inputs,
      v = inp?.screen;
    if (inp?.screenOn && v && v.readyState >= 2 && v.videoWidth > 0) return uploadFit(c, v, v.videoWidth, v.videoHeight, null);
    const cv = placard(c.state);
    uploadFit(c, cv, cv.width, cv.height, cv);
  },
});

// ---------------------------------------------------------------- Keyboard
// which keys are down, and how many times each has been pressed, for the whole page (typing into a box doesn't count)
const KEYS = { down: new Set(), presses: new Map() };
const keyName = k => {
  k = String(k || '')
    .trim()
    .toLowerCase();
  return k === ' ' || k === 'space' || k === 'spacebar'
    ? 'space'
    : ['up', 'down', 'left', 'right'].includes(k)
      ? 'arrow' + k
      : k === 'esc'
        ? 'escape'
        : k;
};
if (typeof window !== 'undefined') {
  const typing = () => {
    const a = document.activeElement;
    return !!a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable);
  };
  window.addEventListener('keydown', e => {
    if (typing() || e.metaKey || e.ctrlKey) return;
    const k = keyName(e.key);
    if (!KEYS.down.has(k) && !e.repeat) KEYS.presses.set(k, (KEYS.presses.get(k) || 0) + 1);
    KEYS.down.add(k);
  });
  window.addEventListener('keyup', e => KEYS.down.delete(keyName(e.key)));
  window.addEventListener('blur', () => KEYS.down.clear());
}
// presses since this node last looked (presses before it was made don't count)
function freshPresses(st, total, slot = 'seen') {
  if (st[slot] === undefined) st[slot] = total;
  const n = total - st[slot];
  st[slot] = total;
  return n;
}
const PRESS_MODES = ['1 while held', 'Toggle on and off', 'A short pulse on each press', 'Counts presses (steps up to 1)'];
function pressValue(st, P, c, fresh, held) {
  const m = P.mode | 0;
  let v;
  if (m === 1) {
    if (fresh % 2) st.on = !st.on;
    v = st.on ? 1 : 0;
  } else if (m === 2) {
    if (fresh) st.pt = c.t;
    v = c.t - (st.pt ?? -9) < 0.12 ? 1 : 0;
  } else if (m === 3) {
    const n = Math.max(1, Math.round(P.steps));
    st.count = ((st.count || 0) + fresh) % (n + 1);
    v = st.count / n;
  } else v = held ? 1 : 0;
  return glide(st, v, P.glide, c.dt || 0.016);
}
add({
  type: 'keyboard',
  label: 'Keyboard',
  cat: 'mod',
  shelf: 'chopdev',
  inputs: 0,
  oneSided: true,
  desc: 'A key on the computer’s keyboard: 1 while it is held, on and off with each press, a pulse per press, or a count. Type the key: a letter, a number, space, up, down, left, right… (Space also pauses and F goes full screen.) Like the Keyboard In CHOP.',
  params: [
    T('key', 'Key', 'a'),
    S('mode', 'Gives', PRESS_MODES, 0),
    W(R('steps', 'Presses to reach 1', 1, 16, 4, 1), { mode: [3] }),
    R('glide', 'Smooth', 0, 1, 0),
  ],
  evalMod(P, c) {
    const k = keyName(P.key);
    return pressValue(c.state, P, c, freshPresses(c.state, KEYS.presses.get(k) || 0), KEYS.down.has(k));
  },
});

// ---------------------------------------------------------------- Button
const PRESSES = new Map();
add({
  type: 'button',
  label: 'Button',
  cat: 'mod',
  shelf: 'chopdev',
  inputs: 0,
  oneSided: true,
  desc: 'A button to press in the settings, or with a key: a pulse, on and off, a count, or 1 for a while after each press. Like a Button COMP.',
  params: [
    S(
      'mode',
      'Gives',
      ['A short pulse on each press', 'Toggle on and off', 'Counts presses (steps up to 1)', '1 for a while after each press'],
      0,
    ),
    W(R('steps', 'Presses to reach 1', 1, 16, 4, 1), { mode: [2] }),
    W(R('hold', 'How long it stays on', 0.1, 10, 1, 0.1, 's'), { mode: [3] }),
    T('key', 'Also pressed by the key', ''),
    R('glide', 'Smooth', 0, 1, 0),
  ],
  actions: [{ id: 'press', label: 'Press' }],
  onAction(n, id) {
    if (id === 'press') PRESSES.set(n.id, (PRESSES.get(n.id) || 0) + 1);
  },
  actionLabel(n, a) {
    return a.id === 'press' && (n.params.mode | 0) === 1 ? 'Press (on / off)' : null;
  },
  evalMod(P, c) {
    const st = c.state,
      k = keyName(P.key),
      fresh = freshPresses(st, PRESSES.get(c.node.id) || 0) + (k ? freshPresses(st, KEYS.presses.get(k) || 0, 'kseen') : 0),
      m = P.mode | 0;
    if (m === 3) {
      if (fresh) st.pt = c.t;
      return glide(st, c.t - (st.pt ?? -99) < P.hold ? 1 : 0, P.glide, c.dt || 0.016);
    }
    // the same as a key, with the modes in a different order
    return pressValue(st, { ...P, mode: [2, 1, 3][m] }, c, fresh, false);
  },
});

// ---------------------------------------------------------------- Gamepad
const PAD = [
  ['Left stick: left / right', 'a', 0],
  ['Left stick: down / up', 'a', 1, true],
  ['Right stick: left / right', 'a', 2],
  ['Right stick: down / up', 'a', 3, true],
  ['Left trigger', 'b', 6],
  ['Right trigger', 'b', 7],
  ['A (cross)', 'b', 0],
  ['B (circle)', 'b', 1],
  ['X (square)', 'b', 2],
  ['Y (triangle)', 'b', 3],
  ['Left bumper', 'b', 4],
  ['Right bumper', 'b', 5],
  ['D-pad up', 'b', 12],
  ['D-pad down', 'b', 13],
  ['D-pad left', 'b', 14],
  ['D-pad right', 'b', 15],
  ['Start', 'b', 9],
  ['Select / back', 'b', 8],
];
add({
  type: 'gamepad',
  label: 'Gamepad',
  cat: 'mod',
  shelf: 'chopdev',
  inputs: 0,
  desc: 'A game controller plugged in or paired over Bluetooth: a stick, a trigger or a button. Press any button once so the browser lets the page see it. Sticks rest at the middle (0.5). Like the Joystick CHOP.',
  params: [
    S(
      'ctl',
      'Control',
      PAD.map(p => p[0]),
      0,
    ),
    R('pad', 'Controller', 1, 4, 1, 1),
    R('dead', 'Dead zone (sticks)', 0, 0.4, 0.1),
    B('inv', 'Flip'),
    R('glide', 'Smooth', 0, 1, 0),
  ],
  evalMod(P, c) {
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [],
      gp = pads?.[Math.round(P.pad) - 1],
      [, kind, i, up] = PAD[P.ctl | 0] || PAD[0];
    let v = kind === 'a' ? 0.5 : 0;
    if (gp) {
      if (kind === 'a') {
        let a = gp.axes[i] || 0;
        a = Math.abs(a) < P.dead ? 0 : (Math.sign(a) * (Math.abs(a) - P.dead)) / (1 - P.dead);
        v = (up ? -a : a) * 0.5 + 0.5;
      } else v = gp.buttons[i]?.value ?? (gp.buttons[i]?.pressed ? 1 : 0);
    }
    if (P.inv) v = 1 - v;
    return glide(c.state, v, P.glide, c.dt || 0.016);
  },
});

// ---------------------------------------------------------------- Parameter
add({
  type: 'paramchop',
  label: 'Parameter',
  cat: 'mod',
  shelf: 'chopsrc',
  inputs: 0,
  desc: 'Reads a setting of another node, as a signal from 0 (the slider’s left end) to 1 (its right end), including what formulas and signals do to it. Type the node’s name and the setting’s name. Like the Parameter CHOP.',
  params: [T('node', 'Node name', 'LFO wave'), T('setting', 'Setting name', 'Speed')],
  evalMod(P, c) {
    const m = findNode(c.graph, P.node, c.node.id);
    if (!m || !c.runner) return 0;
    const def = NODE_TYPES[m.type],
      q = String(P.setting || '')
        .trim()
        .toLowerCase(),
      ps = (def?.params || []).filter(p => p.k && p.t !== 'group');
    const p =
      ps.find(p => p.k.toLowerCase() === q) ||
      ps.find(p => String(p.l).toLowerCase() === q) ||
      ps.find(p => String(p.l).toLowerCase().startsWith(q)) ||
      ps.find(p => String(p.l).toLowerCase().includes(q));
    return (p && c.runner.paramLevel(m, p.k)) ?? 0;
  },
});

// ---------------------------------------------------------------- Performance
add({
  type: 'perf',
  label: 'Performance',
  cat: 'mod',
  shelf: 'chopsrc',
  inputs: 0,
  desc: 'How hard the device is working: frames per second (60 = 1), the time each frame takes (50 ms = 1), or the time the nodes take (25 ms = 1). Wire it into a setting to make a project lighten itself on a slow phone. Like the Perform and Info CHOPs.',
  params: [
    S('what', 'Measures', ['Frames per second (60 = 1)', 'Time per frame (50 ms = 1)', 'Time the nodes take (25 ms = 1)'], 0),
    R('smooth', 'Smooth', 0, 1, 0.5),
  ],
  evalMod(P, c) {
    const dt = c.rdt > 0 ? c.rdt : 1 / 60,
      m = P.what | 0;
    const v = m === 0 ? 1 / dt / 60 : m === 1 ? (dt * 1000) / 50 : (c.runner?.cookTotal() || 0) / 25;
    return glide(c.state, clamp(v), P.smooth * 1.5, dt);
  },
});

// ---------------------------------------------------------------- Table
// cells as numbers, or for a column of words, each word's place among the column's different words
function parseTable(src) {
  const rows = String(src || '')
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean)
    .map(l => l.split(/\s*[,;\t]\s*|\s+/).filter(Boolean));
  return rows;
}
add({
  type: 'table',
  label: 'Table',
  cat: 'mod',
  shelf: 'datdat',
  inputs: 0,
  desc: 'A list of numbers or words, one row per line, columns split by commas or spaces. Steps through the rows on the beat or every few seconds, picks one at random, or the row you choose with a slider, and hands on the column you pick. Numbers from 0 to 1 go out as they are; words become their place in the list. Like a Table DAT feeding a Select CHOP.',
  params: [
    T('rows', 'Table', '0.1, 0.9\n0.5, 0.2\n0.8, 0.6\n0.3, 1', 6),
    S(
      'pick',
      'Row',
      ['Next row on every beat', 'Next row every few seconds', 'A random row every few seconds', 'The row I pick with the slider'],
      0,
    ),
    W(R('bpm', 'Tempo', 20, 300, 120, 1, 'bpm'), { pick: [0] }),
    W(R('every', 'Seconds per row', 0.05, 10, 0.5, 0.05, 's'), { pick: [1, 2] }),
    W(R('row', 'Row (first to last)', 0, 1, 0), { pick: [3] }),
    R('col', 'Column', 1, 8, 1, 1),
    S('scale', 'Numbers', ['As written (0 to 1)', 'Spread the column from its smallest to its largest'], 0),
    R('glide', 'Glide between rows', 0, 1, 0),
  ],
  evalMod(P, c) {
    const st = c.state;
    if (st.src !== P.rows) {
      st.src = P.rows;
      st.rows = parseTable(P.rows);
    }
    const rows = st.rows;
    if (!rows.length) return 0;
    const n = rows.length,
      m = P.pick | 0;
    let r;
    if (m === 3) r = Math.round(P.row * (n - 1));
    else {
      const step = m === 0 ? Math.floor((c.t * P.bpm) / 60) : Math.floor(c.t / P.every);
      if (m === 2) {
        if (st.step !== step) ((st.step = step), (st.r = Math.floor(Math.random() * n)));
        r = st.r;
      } else r = ((step % n) + n) % n;
    }
    const col = Math.max(0, Math.round(P.col) - 1),
      cells = rows.map(row => row[Math.min(col, row.length - 1)]),
      nums = cells.map(Number);
    let v;
    if (nums.every(Number.isFinite)) {
      v = nums[r];
      if ((P.scale | 0) === 1) {
        const lo = Math.min(...nums),
          hi = Math.max(...nums);
        v = hi > lo ? (v - lo) / (hi - lo) : 0;
      }
    } else {
      const words = [...new Set(cells)].sort();
      v = words.indexOf(cells[r]) / Math.max(1, words.length - 1);
    }
    return glide(st, clamp(v), P.glide * 0.5, c.dt || 0.016);
  },
});
