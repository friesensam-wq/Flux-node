// Second effect pack: datamosh, pixel sort, VHS, noise, thermal, crystallize, mask mix, tone tricks.
import { R, S, C, B, G, W } from '../kit.js';

export const FX2_NODES = [];
const add = d => FX2_NODES.push(d);

// ---- Datamosh -------------------------------------------------------------
// What a video does when it loses its keyframes. A video file mostly stores, for each square block of a frame,
// where that block came from in the frame before and what changed; a keyframe now and then stores the whole
// picture. Take the keyframes out and the player keeps the last picture it had and goes on moving it, block by
// block, by the new frames' motion, adding only their changes. So the old picture stays and melts along with
// whatever moves, the new one shows through only as ghostly edges where things move, still areas freeze, and the
// next keyframe brings the real picture back. This works the same way: it finds each block's motion as an encoder
// does, by searching the frame before for where the block came from, and moves its own last picture by it.
// "Bloom" keeps the motion going, as when the same frame of motion is repeated; "Melt" makes a still picture move;
// a second picture plugged in is the one that gets moved, the classic mosh from one clip into another.
const MOSH_VEC = `
uniform sampler2D uPrevIn,uOldV; uniform vec2 uFull; uniform float uKey,uSeed,uVS;
// uVS>0: the vectors are stored as v/uVS+.5, for devices whose render targets are 8-bit (no negatives)
vec2 unV(vec2 t){ return uVS>0.?(t-.5)*uVS:t; }
float L(sampler2D t,vec2 p){ return luma(texture(t,p/uFull).rgb); }
// how unlike the frame before is at an offset, with a pull towards no motion, as an encoder has
float costAt(vec2 o,vec2 d,float cur[16]){ float c=0.;
  for(int k=0;k<16;k++) c+=abs(cur[k]-L(uPrevIn,o+(vec2(float(k%4),float(k/4))+.5)*p_block*.25+d));
  return c+.02*length(d); }
void main(){
  vec2 b=floor(gl_FragCoord.xy), o=b*p_block;
  if(uKey>.5){ fragColor=vec4(0.); return; }
  // the block, sampled four by four
  float cur[16];
  for(int k=0;k<16;k++) cur[k]=L(uIn0,o+(vec2(float(k%4),float(k/4))+.5)*p_block*.25);
  // search the frame before for where it came from: a coarse sweep across the reach, then pixel by pixel
  float best=1e9, st=max(1.,floor(p_reach/4.)); vec2 bd=vec2(0.);
  for(int j=-4;j<=4;j++) for(int i=-4;i<=4;i++){ vec2 d=vec2(float(i),float(j))*st; float c=costAt(o,d,cur); if(c<best){ best=c; bd=d; } }
  vec2 cd=bd;
  if(st>1.) for(int j=-2;j<=2;j++) for(int i=-2;i<=2;i++){ vec2 d=cd+vec2(float(i),float(j)); float c=costAt(o,d,cur); if(c<best){ best=c; bd=d; } }
  vec2 v=length(bd)<p_thr?vec2(0.):bd;
  // a still picture made to melt: every block drifts its own way, round the direction set
  float h=hash21(b*.37+floor(uTime*.6)), a=radians(p_meltdir)+(h-.5)*p_meltvar*2.4;
  v-=vec2(cos(a),sin(a))*p_melt*(1.-p_meltvar*.5+p_meltvar*hash21(b*1.7+3.1));
  // bloom: the motion of the frames before keeps going
  v=mix(v,unV(texelFetch(uOldV,ivec2(b),0).xy),p_bloom);
  // a few blocks a frame break, and jump
  if(hash21(b+uSeed)<p_broken*.03) v+=(vec2(hash21(b*3.1+uSeed),hash21(b*5.3+uSeed))-.5)*p_reach*4.;
  fragColor=vec4(uVS>0.?v/uVS+.5:v,best,1.);
}`;
const MOSH_MAIN = `
uniform sampler2D uM,uPrevIn,uV; uniform vec2 uVRes; uniform float uKey,uVS;
vec2 unV(vec2 t){ return uVS>0.?(t-.5)*uVS:t; }
void main(){
  vec3 cur=T0(vUv), src=uHas.y>.5?texture(uIn1,vUv).rgb:cur;
  if(uKey>.5){ fragColor=vec4(src,1.); return; }
  vec2 px=vUv*uRes, bc=px/p_block;
  // this pixel's block's motion: the block's own, or blended with its neighbours' when less blocky
  vec2 d=unV(mix(texture(uV,bc/uVRes).xy,texelFetch(uV,ivec2(bc),0).xy,p_blocky))*p_gain;
  // in whole pixels, so however long the picture is dragged it stays sharp
  d=floor(d+.5);
  vec2 q=(px+d)/uRes;
  vec3 m=texture(uM,q).rgb;
  // what an encoder adds to the moved block: the new frame less where it came from in the frame before
  vec3 r=cur-texture(uPrevIn,q).rgb;
  vec3 res=m+r*(1.-p_amount*.92);
  if(p_bleed>0.) res.r=texture(uM,q+vec2(p_bleed,0.)/uRes).r+r.r*(1.-p_amount*.92);
  fragColor=vec4(clamp(mix(res,src,p_leak),0.,1.),1.);
}`;
add({
  type: 'datamosh',
  label: 'Datamosh',
  cat: 'glitch',
  inputs: 2,
  inputNames: ['video (its motion does the moshing)', 'picture to mosh (optional)'],
  desc: 'A real datamosh: what a video does when it loses its keyframes. The old picture stays and is dragged along, block by block, by the motion in the video, with the new picture showing through only as ghostly edges, until a keyframe brings it back. Plug a second picture in to have the video’s motion drag that one instead. Bloom keeps the motion going; Melt moves a still picture.',
  frags: { vec: MOSH_VEC, main: MOSH_MAIN },
  params: [
    G('Mosh'),
    R('amount', 'Mosh (how much of the old picture stays)', 0, 1, 0.85),
    R('interval', 'Keyframe every (s, 0 = never)', 0, 20, 5, 0.5, 's'),
    B('restart', 'Keyframe now'),
    R('block', 'Block size', 4, 64, 16, 1, 'px'),
    R('reach', 'How far it looks for motion', 2, 48, 16, 1, 'px'),
    R('gain', 'Motion strength', 0, 3, 1),
    R('thr', 'Ignore motion under', 0, 6, 1, 0.1, 'px'),
    R('bloom', 'Bloom (the motion keeps going)', 0, 0.98, 0),
    R('blocky', 'Blockiness', 0, 1, 0.9),
    R('broken', 'Broken blocks', 0, 1, 0),
    R('leak', 'Healing', 0, 0.2, 0, 0.005),
    R('bleed', 'Color bleed', 0, 20, 0, 1, 'px'),
    G('Melt a still picture'),
    R('melt', 'Melt', 0, 12, 0, 0.1, 'px'),
    R('meltdir', 'Melt direction', -180, 180, -90, 1, '°'),
    R('meltvar', 'Melt wobble', 0, 1, 0.5),
  ],
  presets: [
    { n: 'Melt into the motion', p: {} },
    { n: 'Bloom', p: { bloom: 0.92, amount: 0.95, gain: 1.2 } },
    { n: 'Never heal', p: { interval: 0 } },
    { n: 'Big broken blocks', p: { block: 32, reach: 32, broken: 0.3 } },
    { n: 'Melt a photo', p: { melt: 3, meltvar: 0.6, amount: 0.9 } },
  ],
  render(c) {
    const s = c.state,
      P = c.P,
      e = c.eng;
    if (!c.ins[0]) {
      c.run('main', c.out, { uKey: 1 });
      return;
    }
    const pin = c.tmp('pin'),
      pm = c.tmp('pout'),
      bs = Math.max(4, P.block | 0),
      bw = Math.ceil(c.W / bs),
      bh = Math.ceil(c.H / bs);
    // the motion of every block, this frame's and the last (for bloom)
    s.tmps ||= {};
    for (const k of ['va', 'vb'])
      if (!s.tmps[k] || s.tmps[k].w !== bw || s.tmps[k].h !== bh) {
        if (s.tmps[k]) e.free(s.tmps[k]);
        s.tmps[k] = e.rt(bw, bh);
        s.vkey = null;
      }
    // a keyframe: at the start, every so often, by hand, or when the blocks change size
    const hand = !!P.restart && !s.rs;
    s.rs = !!P.restart;
    let key = !s.init || c.t < s.k0 || hand || s.vkey !== bs + '|' + bw;
    if (!key && P.interval > 0 && c.t - s.k0 >= P.interval) key = true;
    if (key) {
      s.init = 1;
      s.k0 = c.t;
      s.vkey = bs + '|' + bw;
    }
    const k = key ? 1 : 0,
      // 8-bit targets can't hold negative or large vectors: store them scaled round 0.5
      uVS = e.floatOK ? 0 : 8 * Math.max(1, P.reach) + 8 * (P.melt || 0);
    c.run('vec', s.tmps.vb, { uKey: k, uFull: [c.W, c.H], uSeed: (c.t * 13.7) % 97, uVS }, { uPrevIn: pin.tex, uOldV: s.tmps.va.tex });
    c.run('main', c.out, { uKey: k, uVRes: [bw, bh], uVS }, { uM: pm.tex, uPrevIn: pin.tex, uV: s.tmps.vb.tex });
    [s.tmps.va, s.tmps.vb] = [s.tmps.vb, s.tmps.va];
    e.copy(c.out, pm);
    e.copy(c.ins[0], pin);
  },
});

// ---- Pixel sort ------------------------------------------------------------
add({
  type: 'pixelsort',
  label: 'Pixel sort',
  cat: 'glitch',
  inputs: 1,
  desc: 'Streaks the brightest (or darkest) pixels along a direction, inside the brightness range you choose.',
  params: [
    R('angle', 'Direction', -180, 180, 90, 1, '°'),
    R('length', 'Streak length', 4, 500, 140, 1, 'px'),
    R('lo', 'Sort above', 0, 1, 0.2),
    R('hi', 'Sort below', 0, 1, 1),
    S('by', 'Keep', ['Brightest', 'Darkest', 'Hue order'], 0),
    R('jitter', 'Length jitter', 0, 1, 0.45),
    R('rate', 'Jitter speed', 0, 24, 6, 1, 'fps'),
    R('wave', 'Breathing', 0, 1, 0.2),
    R('mix', 'Strength', 0, 1, 1),
  ],
  frag: `
float keyOf(vec3 c){ return p_by<.5?luma(c):p_by<1.5?1.-luma(c):rgb2hsv(c).x; }
void main(){
  vec2 dir=vec2(cos(radians(p_angle)),sin(radians(p_angle))); vec2 px=1./uRes; vec3 base=T0(vUv); float l0=luma(base);
  vec3 best=base; float bk=keyOf(base);
  if(l0>=p_lo && l0<=p_hi){
    float row=floor(dot(vUv*uRes,vec2(-dir.y,dir.x))/2.);
    float len=p_length*(1.-p_jitter*hash11(row+floor(uTime*p_rate)*7.3))*(1.+p_wave*sin(uTime*1.3+row*.05));
    for(int i=1;i<=48;i++){
      float f=float(i)/48.; vec3 c=texture(uIn0,vUv-dir*(f*len)*px).rgb; float lq=luma(c);
      if(lq<p_lo||lq>p_hi) break;
      float k=keyOf(c); if(k>bk){ bk=k; best=c; }
    }
  }
  fragColor=vec4(mix(base,best,p_mix),1.);
}`,
});

// ---- VHS -------------------------------------------------------------------
add({
  type: 'vhs',
  label: 'VHS tape',
  cat: 'glitch',
  inputs: 1,
  desc: 'Worn tape: line wobble, rolling tracking noise, smeared color, head-switch noise at the bottom and static.',
  params: [
    R('jitter', 'Line wobble', 0, 3, 0.8),
    R('wobble', 'Slow wave', 0, 3, 0.6),
    R('lineh', 'Wobble line height', 1, 8, 2, 1, 'px'),
    R('band', 'Tracking tear', 0, 3, 1),
    R('bandh', 'Tear height', 0.01, 0.3, 0.08),
    R('bandspeed', 'Tear speed', 0, 4, 1),
    R('bleed', 'Color bleed', 0, 12, 3, 0.5, 'px'),
    R('soft', 'Softness', 0, 1, 0.4),
    R('sat', 'Color', 0, 1.6, 0.85),
    R('tintamt', 'Tape tint', 0, 1, 0.25),
    C('tint', 'Tint', '#ffe9c4'),
    R('head', 'Bottom head noise', 0, 0.3, 0.06),
    R('noise', 'Static', 0, 0.6, 0.12),
    R('scan', 'Scanlines', 0, 1, 0.3),
    R('ghost', 'Ghost echo', 0, 1, 0.2),
  ],
  frag: `
void main(){
  vec2 uv=vUv; float t=uTime; float line=floor(uv.y*uRes.y/p_lineh);
  uv.x+=(hash21(vec2(line,floor(t*24.)))-.5)*p_jitter*.008;
  uv.x+=sin(uv.y*16.+t*1.7)*p_wobble*.0025;
  float by=fract(-t*p_bandspeed*.12); float bd=abs(uv.y-by); float bm=1.-smoothstep(0.,p_bandh,bd);
  uv.x+=bm*(hash11(floor(uv.y*uRes.y/2.)+floor(t*30.))-.5)*p_band*.06;
  float hs=1.-smoothstep(0.,p_head+1e-4,vUv.y); hs*=step(.001,p_head);
  uv.x+=hs*(hash21(vec2(line,t))-.5)*.1;
  float cb=p_bleed/uRes.x;
  vec3 col=vec3(texture(uIn0,uv+vec2(cb,0.)).r,texture(uIn0,uv).g,texture(uIn0,uv-vec2(cb,0.)).b);
  float sx=2.5/uRes.x; vec3 bl=(texture(uIn0,uv+vec2(sx,0.)).rgb+texture(uIn0,uv-vec2(sx,0.)).rgb)*.5; col=mix(col,bl,p_soft);
  col+=texture(uIn0,uv-vec2(.012,0.)).rgb*p_ghost*.25;
  float l=luma(col); col=mix(vec3(l),col,p_sat); col=mix(col,col*p_tint*1.1,p_tintamt);
  col+=(hash21(uv*uRes+floor(t*60.))-.5)*p_noise*(1.+bm*2.);
  col=mix(col,vec3(hash21(vec2(floor(uv.x*uRes.x*.4),line)+t)),hs*.5);
  col*=1.-p_scan*.4*(.5+.5*sin(vUv.y*uRes.y*PI));
  col+=bm*.05*p_band;
  fragColor=vec4(col,1.);
}`,
});

// ---- Noise -----------------------------------------------------------------
add({
  type: 'noisefx',
  label: 'Noise & static',
  cat: 'glitch',
  inputs: 1,
  desc: 'Static, film grain, blocky noise, clouds or tearing lines, applied as an overlay, a warp, a dissolve or a multiply.',
  params: [
    S('kind', 'Noise', ['Static', 'Film grain', 'Blocks', 'Clouds', 'Horizontal lines'], 0),
    S('apply', 'Apply as', ['Add on top', 'Mix over', 'Multiply', 'Dissolve to color', 'Warp the picture'], 0),
    R('amount', 'Amount', 0, 1, 0.35),
    W(R('size', 'Grain size', 1, 40, 2, 1, 'px'), { kind: [0, 1, 2, 4] }),
    W(R('scale', 'Cloud scale', 0.5, 14, 4), { kind: [3] }),
    R('rate', 'Update rate', 1, 60, 24, 1, 'fps'),
    S('tone', 'Noise color', ['Grey', 'Tinted', 'RGB'], 0),
    C('tint', 'Tint / dissolve color', '#ffffff'),
    R('contrast', 'Contrast', 0.3, 4, 1),
    S('where', 'Affects', ['Everything', 'Shadows', 'Highlights'], 0),
  ],
  frag: `
void main(){
  vec3 src=T0(vUv); float tt=floor(uTime*p_rate); vec2 q=floor(vUv*uRes/p_size); float n; vec3 nc;
  if(p_kind<.5) n=hash21(q+tt*17.);
  else if(p_kind<1.5) n=(hash21(q+tt*17.)+hash21(q*1.7+tt*5.))*.5;
  else if(p_kind<2.5) n=hash21(floor(vUv*uRes/(p_size*6.))+tt*3.);
  else if(p_kind<3.5) n=fbm(vUv*vec2(uAspect,1.)*p_scale+tt*.1);
  else n=hash11(floor(vUv.y*uRes.y/p_size)+tt*5.);
  n=clamp((n-.5)*p_contrast+.5,0.,1.);
  nc=vec3(n); if(p_tone>1.5) nc=vec3(n,hash21(q+tt*3.1+4.),hash21(q+tt*5.3+9.)); else if(p_tone>.5) nc=n*p_tint;
  float l=luma(src); float w=p_where<.5?1.:p_where<1.5?1.-smoothstep(.2,.7,l):smoothstep(.3,.8,l);
  float a=p_amount*w; vec3 col;
  if(p_apply<.5) col=src+(nc-.5)*a;
  else if(p_apply<1.5) col=mix(src,nc,a);
  else if(p_apply<2.5) col=src*mix(vec3(1.),nc*2.,a);
  else if(p_apply<3.5) col=mix(src,p_tint,step(n,a));
  else col=texture(uIn0,vUv+(nc.rg-.5)*a*.12).rgb;
  fragColor=vec4(col,1.);
}`,
});

// ---- Thermal / false color --------------------------------------------------
add({
  type: 'thermal',
  label: 'Thermal vision',
  cat: 'fx',
  inputs: 1,
  desc: 'Repaints brightness with a heat-camera, night-vision, X-ray or other false-color palette.',
  params: [
    S('pal', 'Palette', ['Thermal', 'Night vision', 'X-ray', 'Ice', 'Cyber', 'Amber CRT'], 0),
    R('gain', 'Gain', 0.3, 3, 1.1),
    R('gamma', 'Gamma', 0.3, 2.5, 1),
    R('steps', 'Banding', 0, 24, 0, 1),
    B('invert', 'Invert'),
    R('noise', 'Sensor noise', 0, 0.4, 0.06),
    R('soft', 'Soften', 0, 6, 0, 0.5, 'px'),
    R('glow', 'Hot glow', 0, 1, 0.2),
  ],
  frag: `
vec3 pal(float t){
  t=clamp(t,0.,1.);
  if(p_pal<.5) return t<.25?mix(vec3(0.,0.,.02),vec3(.32,.03,.03),t*4.):t<.5?mix(vec3(.32,.03,.03),vec3(.85,.15,.05),(t-.25)*4.):t<.8?mix(vec3(.85,.1,.1),vec3(1.,.85,.1),(t-.5)/.3):mix(vec3(1.,.85,.1),vec3(1.),(t-.8)/.2);
  if(p_pal<1.5) return vec3(.05,1.,.25)*t*1.1+vec3(0.,.04,0.);
  if(p_pal<2.5) return mix(vec3(0.,.02,.05),vec3(.7,.9,1.),pow(t,.8));
  if(p_pal<3.5) return ramp3(t,vec3(0.,.02,.12),vec3(.1,.55,.95),vec3(.95,1.,1.));
  if(p_pal<4.5) return ramp3(t,vec3(.02,0.,.06),vec3(0.,.9,.8),vec3(1.,.95,.35));
  return mix(vec3(.04,.01,0.),vec3(1.,.62,.12),t);
}
void main(){
  vec2 px=p_soft/uRes; vec3 c=T0(vUv); if(p_soft>0.) c=(c+T0(vUv+vec2(px.x,0.))+T0(vUv-vec2(px.x,0.))+T0(vUv+vec2(0.,px.y))+T0(vUv-vec2(0.,px.y)))/5.;
  float l=pow(clamp(luma(c)*p_gain,0.,1.),p_gamma); l+=(hash21(vUv*uRes+floor(uTime*30.))-.5)*p_noise;
  if(p_steps>1.5) l=floor(l*p_steps)/(p_steps-1.); if(p_invert>.5) l=1.-l;
  vec3 col=pal(l); col+=col*smoothstep(.7,1.,l)*p_glow; fragColor=vec4(col,1.);
}`,
});

// ---- Crystallize -------------------------------------------------------------
add({
  type: 'crystallize',
  label: 'Crystallize',
  cat: 'fx',
  inputs: 1,
  desc: 'Breaks the picture into drifting glass-like cells, each taking one color, with optional seams.',
  params: [
    R('cells', 'Cells', 4, 90, 26, 1),
    R('jitter', 'Irregularity', 0, 1, 0.85),
    R('speed', 'Drift', 0, 2, 0.25),
    R('edge', 'Seam width', 0.005, 0.2, 0.05),
    R('lineamt', 'Seam strength', 0, 1, 0.5),
    C('line', 'Seam color', '#0a0a0a'),
    R('shade', 'Cell shading', 0, 1, 0.25),
  ],
  frag: `
void main(){
  vec2 s=vec2(uAspect,1.)*p_cells; vec2 p=vUv*s; vec2 ip=floor(p),fp=fract(p); float d1=8.,d2=8.; vec2 best=p; float idr=0.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
    vec2 g=vec2(i,j); vec2 o=mix(vec2(.5),.5+.5*sin(uTime*p_speed+TAU*hash22(ip+g)),p_jitter); vec2 r=g+o-fp; float d=dot(r,r);
    if(d<d1){ d2=d1; d1=d; best=ip+g+o; idr=hash21(ip+g); } else if(d<d2) d2=d;
  }
  vec3 col=texture(uIn0,clamp(best/s,0.,1.)).rgb*(1.-p_shade*.5+p_shade*idr);
  float e=1.-smoothstep(0.,p_edge,sqrt(d2)-sqrt(d1)); col=mix(col,p_line,e*p_lineamt); fragColor=vec4(col,1.);
}`,
});

// ---- Mask mix ----------------------------------------------------------------
add({
  type: 'maskmix',
  label: 'Mask mix',
  cat: 'fx',
  inputs: 3,
  inputNames: ['picture A', 'picture B', 'mask'],
  desc: 'Shows picture B where the mask is bright and picture A where it is dark. Use any chain as the mask, or a Box mask output from a tracker.',
  params: [
    R('level', 'Mask level', 0, 1, 0.5),
    R('soft', 'Softness', 0.01, 1, 0.25),
    B('invert', 'Invert mask'),
    S('src', 'Mask from', ['Brightness', 'Red', 'Green', 'Blue'], 0),
    R('boost', 'Mask gain', 0.3, 4, 1),
  ],
  frag: `
uniform sampler2D uIn2;
void main(){
  vec3 a=T0(vUv); vec3 b=uHas.y>.5?texture(uIn1,vUv).rgb:a; vec3 mk=texture(uIn2,vUv).rgb;
  float m=p_src<.5?luma(mk):p_src<1.5?mk.r:p_src<2.5?mk.g:mk.b; m=clamp(m*p_boost,0.,1.);
  m=smoothstep(p_level-p_soft*.5,p_level+p_soft*.5,m); if(p_invert>.5) m=1.-m; fragColor=vec4(mix(a,b,m),1.);
}`,
});

// ---- Tone tricks ---------------------------------------------------------------
add({
  type: 'tone',
  label: 'Invert & threshold',
  cat: 'fx',
  inputs: 1,
  desc: 'Invert, solarize, hard threshold, duotone or swap color channels.',
  params: [
    S('mode', 'Trick', ['Invert', 'Solarize', 'Threshold', 'Duotone', 'Swap channels', 'Sharpen'], 2),
    W(R('level', 'Level', 0, 1, 0.5), { mode: [1, 2, 3] }),
    W(R('soft', 'Softness', 0, 0.5, 0.02), { mode: [1, 2] }),
    W(C('c1', 'Dark color', '#05070a'), { mode: [2, 3] }),
    W(C('c2', 'Light color', '#e8ffe9'), { mode: [2, 3] }),
    W(R('amount', 'Amount', 0, 3, 1), { mode: [3, 5] }),
    W(S('swap', 'Channel order', ['GBR', 'BRG', 'RBG', 'GRB', 'BGR'], 0), { mode: [4] }),
  ],
  frag: `
void main(){
  vec3 c=T0(vUv); float l=luma(c); vec3 r;
  if(p_mode<.5) r=1.-c;
  else if(p_mode<1.5) r=mix(c,1.-c,smoothstep(p_level-p_soft-.001,p_level+p_soft+.001,c));
  else if(p_mode<2.5) r=mix(p_c1,p_c2,smoothstep(p_level-p_soft-.001,p_level+p_soft+.001,l));
  else if(p_mode<3.5) r=mix(p_c1,p_c2,clamp((l-p_level)*2.*p_amount+.5,0.,1.));
  else if(p_mode<4.5) r=p_swap<.5?c.gbr:p_swap<1.5?c.brg:p_swap<2.5?c.rbg:p_swap<3.5?c.grb:c.bgr;
  else { vec2 px=1./uRes; vec3 bl=(T0(vUv+vec2(px.x,0.))+T0(vUv-vec2(px.x,0.))+T0(vUv+vec2(0.,px.y))+T0(vUv-vec2(0.,px.y)))*.25; r=c+(c-bl)*p_amount*3.; }
  fragColor=vec4(r,1.);
}`,
});
