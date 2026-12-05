// Third effect pack, in the spirit of TouchDesigner's TOPs: shapes, patterns, plasma, starfield, metaballs, scope lines,
// matrix rain, polar warp, time echo, chroma key, oil paint, cross-hatch, convolve, hex pixels, infinite zoom, reaction-diffusion.
import { R, S, C, B, G, W } from '../kit.js';

export const FX3_NODES = [];
const add = d => FX3_NODES.push(d);

// ---------------------------------------------------------------- generators
add({
  type: 'shape',
  label: 'Shape',
  cat: 'gen',
  inputs: 0,
  desc: 'A crisp circle, box, triangle, star, ring, hexagon or cross. Repeat it into a grid, spin it, outline it.',
  params: [
    S('shape', 'Shape', ['Circle', 'Box', 'Triangle', 'Star', 'Ring', 'Hexagon', 'Cross'], 0),
    R('size', 'Size', 0.03, 1.2, 0.35),
    R('soft', 'Edge softness', 0, 0.4, 0.004, 0.002),
    R('stroke', 'Outline only', 0, 0.3, 0, 0.005),
    R('count', 'Repeat', 1, 14, 1, 1),
    W(R('rotate', 'Rotate', -180, 180, 0, 1, '°'), { shape: [1, 2, 3, 4, 5, 6] }),
    W(R('spin', 'Spin speed', -180, 180, 0, 1, '°/s'), { shape: [1, 2, 3, 4, 5, 6] }),
    R('pulse', 'Pulse', 0, 1, 0),
    R('x', 'Shift X', -1, 1, 0),
    R('y', 'Shift Y', -0.6, 0.6, 0),
    C('fg', 'Shape color', '#ffffff'),
    C('bg', 'Background', '#050608'),
    B('invert', 'Invert'),
  ],
  frag: `
float sdBox(vec2 p,vec2 b){ vec2 d=abs(p)-b; return length(max(d,0.))+min(max(d.x,d.y),0.); }
float sdTri(vec2 p,float r){ const float k=1.7320508; p.x=abs(p.x)-r; p.y=p.y+r/k; if(p.x+k*p.y>0.) p=vec2(p.x-k*p.y,-k*p.x-p.y)/2.; p.x-=clamp(p.x,-2.*r,0.); return -length(p)*sign(p.y); }
float sdHex(vec2 p,float r){ const vec3 k=vec3(-.866025404,.5,.577350269); p=abs(p); p-=2.*min(dot(k.xy,p),0.)*k.xy; p-=vec2(clamp(p.x,-k.z*r,k.z*r),r); return length(p)*sign(p.y); }
float sdShape(vec2 p,float s,float k){
  if(k<.5) return length(p)-s;
  if(k<1.5) return sdBox(p,vec2(s*.8));
  if(k<2.5) return sdTri(p,s);
  if(k<3.5){ float a=atan(p.y,p.x); float r=s*(.45+.55*pow(.5+.5*cos(5.*a),1.6)); return length(p)-r; }
  if(k<4.5) return abs(length(p)-s)-s*.14;
  if(k<5.5) return sdHex(p,s);
  return min(sdBox(p,vec2(s,s*.3)),sdBox(p,vec2(s*.3,s)));
}
void main(){
  vec2 p=(vUv-.5)*vec2(uAspect,1.)-vec2(p_x,p_y); float n=floor(p_count+.5);
  if(n>1.5) p=(fract(p*n+.5)-.5)/n;
  p=rot(radians(p_rotate)+uTime*radians(p_spin))*p;
  float s=p_size/n*(1.+p_pulse*.35*sin(uTime*3.)); float d=sdShape(p,s,p_shape);
  if(p_stroke>0.) d=abs(d)-p_stroke/n*.5;
  float e=max(p_soft,.0015)/n; float m=1.-smoothstep(-e,e,d); if(p_invert>.5) m=1.-m;
  fragColor=vec4(mix(p_bg,p_fg,m),1.);
}`,
});

add({
  type: 'pattern',
  label: 'Pattern',
  cat: 'gen',
  inputs: 0,
  desc: 'Checkerboards, grids, dots, stripes, rings, zigzags and diamonds that scroll, rotate and wobble.',
  params: [
    S('kind', 'Pattern', ['Checker', 'Grid lines', 'Dots', 'Stripes', 'Rings', 'Zigzag', 'Diamonds'], 0),
    R('scale', 'Scale', 1, 40, 8),
    R('angle', 'Angle', -180, 180, 0, 1, '°'),
    R('speed', 'Scroll speed', -3, 3, 0.3),
    R('thick', 'Thickness', 0.02, 0.5, 0.2),
    R('soft', 'Softness', 0.001, 0.3, 0.02),
    R('warp', 'Wobble', 0, 1.5, 0),
    C('c1', 'Color A', '#05060a'),
    C('c2', 'Color B', '#e8f4ff'),
  ],
  frag: `
void main(){
  vec2 p=(vUv-.5)*vec2(uAspect,1.); p=rot(radians(p_angle))*p;
  p+=p_warp*(vec2(vnoise(p*3.+uTime*.2),vnoise(p*3.+7.-uTime*.2))-.5);
  vec2 q=p*p_scale; vec2 r=q; r.x+=uTime*p_speed; float v;
  if(p_kind<.5) v=mod(floor(r.x)+floor(r.y),2.);
  else if(p_kind<1.5){ vec2 f=min(fract(r),1.-fract(r)); v=1.-smoothstep(p_thick*.5,p_thick*.5+p_soft,min(f.x,f.y)); }
  else if(p_kind<2.5){ float f=length(fract(r)-.5); v=1.-smoothstep(p_thick,p_thick+p_soft,f); }
  else if(p_kind<3.5){ float f=abs(fract(r.x)-.5)*2.; v=smoothstep(1.-p_thick*2.-p_soft,1.-p_thick*2.,f); }
  else if(p_kind<4.5){ float f=abs(fract(length(q)-uTime*p_speed)-.5)*2.; v=smoothstep(1.-p_thick*2.-p_soft,1.-p_thick*2.,f); }
  else if(p_kind<5.5){ float f=abs(fract(r.y+abs(fract(r.x)-.5)*2.*.5)-.5)*2.; v=smoothstep(1.-p_thick*2.-p_soft,1.-p_thick*2.,f); }
  else { vec2 f=fract(r)-.5; float d=abs(f.x)+abs(f.y); v=1.-smoothstep(p_thick*2.,p_thick*2.+p_soft,d); }
  fragColor=vec4(mix(p_c1,p_c2,v),1.);
}`,
});

add({
  type: 'plasma',
  label: 'Plasma',
  cat: 'gen',
  inputs: 0,
  desc: 'Classic overlapping sine waves, painted with a three-color ramp.',
  params: [
    R('scale', 'Scale', 0.5, 8, 2.5),
    R('speed', 'Speed', 0, 3, 0.6),
    R('twist', 'Twist', 0, 3, 1),
    R('bands', 'Bands', 0.5, 6, 1.5),
    R('contrast', 'Contrast', 0.5, 3, 1.2),
    C('c1', 'Shadow', '#04101c'),
    C('c2', 'Mid', '#ff5a36'),
    C('c3', 'Light', '#ffe9a8'),
  ],
  frag: `
void main(){
  vec2 p=(vUv-.5)*vec2(uAspect,1.)*p_scale; float t=uTime*p_speed;
  float v=sin(p.x*2.+t)+sin((p.y*2.+t*1.3)*1.1)+sin((p.x+p.y)*1.5+t*.7)+sin(length(p+vec2(sin(t*.5),cos(t*.4))*1.5*p_twist)*3.-t);
  v=v*.25+.5; v=clamp((v-.5)*p_contrast+.5,0.,1.); v=fract(v*p_bands); v=1.-abs(v*2.-1.);
  fragColor=vec4(ramp3(v,p_c1,p_c2,p_c3),1.);
}`,
});

add({
  type: 'starfield',
  label: 'Starfield',
  cat: 'gen',
  inputs: 0,
  desc: 'Stars streaming past as if you were flying forward.',
  params: [
    R('speed', 'Speed', 0, 3, 0.6),
    R('layers', 'Depth layers', 1, 6, 4, 1),
    R('size', 'Star size', 0.02, 0.3, 0.08),
    R('streak', 'Streak', 0, 1, 0.3),
    R('twinkle', 'Twinkle', 0, 1, 0.4),
    C('bg', 'Space', '#02030a'),
    C('tint', 'Star tint', '#bcd8ff'),
  ],
  frag: `
void main(){
  vec2 uv=(vUv-.5)*vec2(uAspect,1.); vec3 col=p_bg;
  for(int i=0;i<6;i++){
    if(float(i)>=p_layers) break; float z=fract(uTime*p_speed*.08+float(i)/p_layers); float sc=mix(22.,1.2,z);
    vec2 q=uv*sc+float(i)*13.37; vec2 id=floor(q); vec2 g=fract(q)-.5; float n=hash21(id); vec2 off=(hash22(id)-.5)*.7;
    vec2 d=g-off; vec2 dir=normalize(uv+1e-4); float along=dot(d,dir); float perp=length(d-dir*along); float st=p_streak*z*1.5;
    float dist=length(vec2(max(abs(along)-st,0.),perp)); float star=smoothstep(p_size*(.4+z),0.,dist)*step(.55,n);
    float fade=smoothstep(0.,.15,z)*smoothstep(1.,.75,z); float tw=1.-p_twinkle*.5*(.5+.5*sin(uTime*3.+n*40.));
    col+=star*fade*tw*mix(vec3(1.),p_tint,hash21(id+3.));
  }
  fragColor=vec4(col,1.);
}`,
});

add({
  type: 'metaballs',
  label: 'Metaballs',
  cat: 'gen',
  inputs: 0,
  desc: 'Soft blobs that merge and split as they drift.',
  params: [
    R('count', 'Blobs', 2, 14, 7, 1),
    R('size', 'Size', 0.03, 0.3, 0.12),
    R('speed', 'Speed', 0, 2, 0.5),
    R('thr', 'Merge threshold', 0.2, 3, 1),
    R('soft', 'Edge softness', 0.02, 1, 0.15),
    R('glow', 'Glow', 0, 2, 0.6),
    C('bg', 'Background', '#05060c'),
    C('c1', 'Blob edge', '#ff3d7f'),
    C('c2', 'Blob core', '#ffd9a0'),
  ],
  frag: `
void main(){
  vec2 p=(vUv-.5)*vec2(uAspect,1.); float f=0.;
  for(int i=0;i<14;i++){ if(float(i)>=p_count) break; float k=float(i)*1.7;
    vec2 c=vec2(sin(uTime*p_speed*(.5+hash11(k))+k*3.1)*.5*uAspect*.8,cos(uTime*p_speed*(.4+hash11(k+1.))+k*2.3)*.4);
    float r=p_size*(.6+hash11(k+2.)*.8); f+=r*r/(dot(p-c,p-c)+1e-4); }
  float m=smoothstep(p_thr-p_soft,p_thr+p_soft,f); vec3 col=mix(p_bg+p_c1*p_glow*clamp(f*.15,0.,1.),mix(p_c1,p_c2,clamp((f-p_thr)*.5,0.,1.)),m);
  fragColor=vec4(col,1.);
}`,
});

add({
  type: 'scope',
  label: 'Scope lines',
  cat: 'gen',
  inputs: 0,
  desc: 'Glowing oscilloscope lines that move with the beat or your microphone.',
  params: [
    R('lines', 'Lines', 1, 24, 6, 1),
    R('amp', 'Wave height', 0, 1, 0.35),
    R('freq', 'Frequency', 0.5, 20, 5),
    R('speed', 'Speed', 0, 4, 1),
    R('phase', 'Line offset', 0, 2, 0.5),
    R('react', 'Reacts to sound', 0, 2, 1),
    R('glow', 'Glow', 0.2, 4, 1.5),
    R('width', 'Line width', 0.001, 0.02, 0.004, 0.001),
    B('mic', 'Use microphone'),
    C('bg', 'Background', '#03050a'),
    C('c1', 'Line color', '#6cf2ff'),
    C('c2', 'Hot color', '#ffffff'),
  ],
  frag: `
uniform vec4 uAudio;
void main(){
  float x=vUv.x; vec3 col=p_bg; float t=uTime*p_speed;
  for(int i=0;i<24;i++){ if(float(i)>=p_lines) break; float fi=float(i)/max(p_lines-1.,1.); float y0=mix(.12,.88,fi);
    float amp=p_amp*(.25+p_react*(uAudio.w*1.2+uAudio.x*.5*sin(fi*6.)));
    float w=sin(x*p_freq+t+float(i)*p_phase)*amp*.5*(.4+.6*sin(x*3.14159))+sin(x*p_freq*2.3-t*1.3)*amp*.12*(1.+uAudio.z*p_react*2.);
    float d=abs(vUv.y-(y0+w*.5)); float line=smoothstep(p_width,0.,d); float gl=p_width*p_glow/(d+p_width*2.)*.25;
    col+=mix(p_c1,p_c2,line)*(line+gl); }
  fragColor=vec4(col,1.);
}`,
  render(c) {
    const a = c.app.inputs.audio(!!c.P.mic, c.t);
    c.run('main', c.out, { uAudio: [a.bass, a.mid, a.high, a.level] });
  },
});

add({
  type: 'reactdiff',
  label: 'Reaction-diffusion',
  cat: 'gen',
  inputs: 1,
  optionalInput: true,
  inputNames: ['seed picture'],
  desc: 'Living coral, spots and mazes that grow by themselves. Plug a picture in to paint new growth wherever it is bright.',
  frags: {
    init: `uniform sampler2D uState; void main(){ float b=step(.985,hash21(floor(vUv*uRes/6.)))*1.; fragColor=vec4(1.,b,0.,1.); }`,
    step: `
uniform sampler2D uState;
void main(){
  vec2 px=1./uRes; vec2 c=texture(uState,vUv).rg;
  vec2 lap=-c+(texture(uState,vUv+vec2(px.x,0.)).rg+texture(uState,vUv-vec2(px.x,0.)).rg+texture(uState,vUv+vec2(0.,px.y)).rg+texture(uState,vUv-vec2(0.,px.y)).rg)*.2
    +(texture(uState,vUv+px).rg+texture(uState,vUv-px).rg+texture(uState,vUv+vec2(px.x,-px.y)).rg+texture(uState,vUv+vec2(-px.x,px.y)).rg)*.05;
  float f=p_feed,k=p_kill; float abb=c.x*c.y*c.y;
  float a=c.x+(p_diffA*lap.x-abb+f*(1.-c.x))*p_dt; float b=c.y+(p_diffB*lap.y+abb-(k+f)*c.y)*p_dt;
  if(uHas.x>.5 && luma(T0(vUv))>.75) b=max(b,.6);
  fragColor=vec4(clamp(a,0.,1.),clamp(b,0.,1.),0.,1.);
}`,
    view: `
uniform sampler2D uState;
void main(){
  vec2 c=texture(uState,vUv).rg; float v=smoothstep(.02,.55,c.y); vec2 px=1./uRes; float e=abs(texture(uState,vUv+px*2.).g-texture(uState,vUv-px*2.).g);
  vec3 col=ramp3(v,p_c1,p_c2,p_c3)+p_edge*e*3.*p_c3; fragColor=vec4(col,1.);
}`,
  },
  params: [
    S('preset', 'Pattern', ['Coral', 'Spots', 'Maze', 'Worms', 'Mitosis', 'Custom'], 0),
    R('feed', 'Feed (custom)', 0.01, 0.09, 0.055, 0.001),
    R('kill', 'Kill (custom)', 0.04, 0.075, 0.062, 0.001),
    R('steps', 'Speed', 1, 16, 8, 1),
    R('diffA', 'Spread A', 0.5, 1.2, 1),
    R('diffB', 'Spread B', 0.2, 0.8, 0.5),
    R('dt', 'Time step', 0.3, 1.2, 1),
    R('edge', 'Edge light', 0, 1, 0.3),
    B('restart', 'Restart'),
    C('c1', 'Background', '#04070d'),
    C('c2', 'Growth', '#16e0b0'),
    C('c3', 'Highlight', '#f4fff4'),
  ],
  render(c) {
    const s = c.state,
      P = c.P,
      W = c.out.w,
      H = c.out.h,
      presets = [
        [0.0545, 0.062],
        [0.035, 0.065],
        [0.029, 0.057],
        [0.078, 0.061],
        [0.0367, 0.0649],
      ];
    const fk = P.preset < 4.5 ? presets[P.preset | 0] : [P.feed, P.kill];
    const A = c.tmp('rdA'),
      Bt = c.tmp('rdB');
    if (!s.init || (P.restart && !s.rs)) {
      c.run('init', A);
      c.run('init', Bt);
      s.init = 1;
      s.cur = 0;
    }
    s.rs = !!P.restart;
    if (s.lastT !== c.t || s.n === undefined) {
      s.lastT = c.t;
      s.n = 1;
      const n = P.steps | 0;
      let src = s.cur ? Bt : A,
        dst = s.cur ? A : Bt;
      for (let i = 0; i < n; i++) {
        c.run('step', dst, { p_feed: fk[0], p_kill: fk[1] }, { uState: src.tex });
        const t = src;
        src = dst;
        dst = t;
      }
      s.cur = src === A ? 0 : 1;
    }
    c.run('view', c.out, {}, { uState: (s.cur ? Bt : A).tex });
  },
});

// ---------------------------------------------------------------- effects
add({
  type: 'matrixrain',
  label: 'Matrix rain',
  cat: 'fx',
  inputs: 1,
  desc: 'Falling columns of glyphs. Let the picture show through, or make the rain brighter where the picture is bright.',
  params: [
    R('size', 'Glyph size', 6, 40, 14, 1, 'px'),
    R('speed', 'Fall speed', 0.1, 4, 1),
    R('trail', 'Trail length', 2, 40, 14, 1),
    R('density', 'Density', 0.1, 1, 0.7),
    R('rate', 'Glyph change', 0, 20, 6, 1, 'fps'),
    R('keep', 'Picture visible', 0, 1, 0.35),
    R('lum', 'Follow picture', 0, 1, 0.6),
    C('color', 'Rain color', '#27ff6a'),
    C('head', 'Head color', '#e8fff0'),
  ],
  frag: `
void main(){
  vec3 src=T0(vUv); vec2 cells=uRes/p_size; vec2 id=floor(vUv*cells); vec2 f=fract(vUv*cells);
  float colSeed=hash11(id.x*1.31); float spd=(.4+colSeed)*p_speed; float len=p_trail*(.5+hash11(id.x+9.));
  float head=fract(uTime*spd*.15+hash11(id.x*7.7))*(cells.y+len*2.)-len; float dist=head-(cells.y-id.y);
  float on=step(0.,dist)*step(dist,len)*step(hash11(id.x*3.3),p_density); float br=on*pow(1.-dist/len,1.8);
  vec2 g=floor(f*vec2(3.,5.)); float glyph=step(.45,hash21(g+id*1.7+floor(uTime*p_rate)*vec2(3.1,1.9))); vec2 fg=fract(f*vec2(3.,5.)); glyph*=step(.15,fg.x)*step(fg.x,.85)*step(.15,fg.y)*step(fg.y,.85);
  float lum=mix(1.,clamp(luma(src)*2.2,0.,1.),p_lum); vec3 rain=p_color*br*glyph*lum; rain+=p_head*step(dist,1.)*step(0.,dist)*glyph*on*lum;
  fragColor=vec4(src*p_keep+rain*1.4,1.);
}`,
});

add({
  type: 'polar',
  label: 'Polar warp',
  cat: 'fx',
  inputs: 1,
  desc: 'Wraps the picture around a circle, unwraps a circle into a strip, or builds a spinning tunnel.',
  params: [
    S('mode', 'Mode', ['To polar (wrap around)', 'From polar (unwrap)', 'Tunnel'], 0),
    R('repeat', 'Repeat around', 1, 12, 1, 1),
    R('scale', 'Radius scale', 0.3, 3, 1),
    R('spin', 'Spin', -2, 2, 0),
    W(R('depth', 'Tunnel depth speed', -2, 2, 0.3), { mode: [2] }),
    R('mirror', 'Mirror seam', 0, 1, 1, 1),
  ],
  frag: `
vec3 sm(vec2 u){ return texture(uIn0,p_mirror>.5?mirr(u):fract(u)).rgb; }
void main(){
  vec2 p=(vUv-.5)*vec2(uAspect,1.); float r=length(p), a=atan(p.y,p.x)/TAU+.5+uTime*p_spin*.1; vec3 c;
  if(p_mode<.5) c=sm(vec2(a*p_repeat,r*2.*p_scale));
  else if(p_mode<1.5){ float ang=(vUv.x*p_repeat+uTime*p_spin*.1)*TAU; vec2 q=vec2(cos(ang),sin(ang))*vUv.y*p_scale*.5; q.x/=uAspect; c=sm(q+.5); }
  else { float d=.25/(r+.02)*p_scale+uTime*p_depth; c=sm(vec2(a*p_repeat,d))*smoothstep(0.,.18,r); }
  fragColor=vec4(c,1.);
}`,
});

add({
  type: 'echo',
  label: 'Time echo',
  cat: 'glitch',
  inputs: 1,
  desc: 'Layers past frames on top of the live picture, like long-exposure trails and ghost copies.',
  frags: {
    main: `
uniform sampler2D uE0; uniform sampler2D uE1; uniform sampler2D uE2; uniform sampler2D uE3; uniform sampler2D uE4; uniform sampler2D uE5;
vec3 ghost(int k){ if(k==0) return texture(uE0,vUv).rgb; if(k==1) return texture(uE1,vUv).rgb; if(k==2) return texture(uE2,vUv).rgb; if(k==3) return texture(uE3,vUv).rgb; if(k==4) return texture(uE4,vUv).rgb; return texture(uE5,vUv).rgb; }
void main(){
  vec3 col=T0(vUv); vec3 acc=col; float wsum=1.;
  for(int k=0;k<6;k++){ if(float(k)>=p_count) break; vec3 g=ghost(k); float w=pow(p_decay,float(k+1));
    if(p_mode<.5) col=max(col,g*w); else if(p_mode<1.5){ acc+=g*w; wsum+=w; } else if(p_mode<2.5) col+=abs(g-T0(vUv))*w*1.5; else col=1.-(1.-clamp(col,0.,1.))*(1.-clamp(g*w,0.,1.)); }
  if(p_mode>.5&&p_mode<1.5) col=acc/wsum;
  fragColor=vec4(col,1.);
}`,
  },
  params: [
    R('count', 'Ghosts', 1, 6, 6, 1),
    R('gap', 'Time between ghosts', 0.02, 0.6, 0.2, 0.01, 's'),
    R('decay', 'Fade', 0.3, 0.98, 0.88),
    S('mode', 'Blend', ['Light trails (max)', 'Average blur', 'Difference ghosts', 'Screen'], 0),
  ],
  render(c) {
    const s = c.state,
      P = c.P;
    const ring = [0, 1, 2, 3, 4, 5].map(i => c.tmp('echo' + i));
    if (s.idx === undefined) {
      s.idx = 0;
      s.t0 = -9;
    }
    if (c.ins[0] && (c.t - s.t0 >= P.gap || c.t < s.t0)) {
      s.t0 = c.t;
      c.eng.copy(c.ins[0], ring[s.idx % 6]);
      s.idx++;
    }
    const samp = {};
    for (let k = 0; k < 6; k++) samp['uE' + k] = ring[(((s.idx - 1 - k) % 6) + 6) % 6].tex;
    c.run('main', c.out, {}, samp);
  },
});

add({
  type: 'chromakey',
  label: 'Chroma key',
  cat: 'fx',
  inputs: 2,
  inputNames: ['picture', 'new background'],
  desc: 'Removes a color (a green screen, a blue sky) and shows another picture, or a plain color, in its place.',
  params: [
    C('key', 'Color to remove', '#14c83c'),
    R('tol', 'Tolerance', 0.02, 0.6, 0.22),
    R('soft', 'Edge softness', 0.005, 0.4, 0.08),
    R('spill', 'Spill cleanup', 0, 1, 0.5),
    B('flip', 'Keep only that color'),
    C('bg', 'Fill color (no picture)', '#101420'),
  ],
  frag: `
vec2 cc(vec3 c){ return vec2(-.169*c.r-.331*c.g+.5*c.b, .5*c.r-.419*c.g-.081*c.b); }
void main(){
  vec3 c=T0(vUv); vec3 bgc=uHas.y>.5?texture(uIn1,vUv).rgb:p_bg;
  float d=length(cc(c)-cc(p_key)); float a=smoothstep(p_tol,p_tol+p_soft,d); if(p_flip>.5) a=1.-a;
  vec2 kk=normalize(cc(p_key)+1e-4); float spill=clamp(dot(cc(c),kk)*4.,0.,1.)*p_spill*a; c=mix(c,vec3(luma(c)),spill);
  fragColor=vec4(mix(bgc,c,a),1.);
}`,
});

add({
  type: 'oilpaint',
  label: 'Oil paint',
  cat: 'fx',
  inputs: 1,
  desc: 'Flattens the picture into painted patches while keeping edges.',
  params: [R('radius', 'Brush size', 1, 6, 5, 1), R('scale', 'Stroke spread', 0.5, 3, 1), R('punch', 'Color punch', 0.5, 2, 1.35)],
  frag: `
void sector(vec2 sg,out vec3 m,out float s){
  vec3 sum=vec3(0.),sq=vec3(0.); float n=0.;
  for(int j=0;j<=6;j++){ if(float(j)>p_radius) break; for(int i=0;i<=6;i++){ if(float(i)>p_radius) break;
    vec3 c=texture(uIn0,vUv+vec2(float(i)*sg.x,float(j)*sg.y)*p_scale/uRes).rgb; sum+=c; sq+=c*c; n+=1.; } }
  m=sum/n; vec3 v=sq/n-m*m; s=v.r+v.g+v.b;
}
void main(){
  vec3 m0,m1,m2,m3; float s0,s1,s2,s3; sector(vec2(-1.,-1.),m0,s0); sector(vec2(1.,-1.),m1,s1); sector(vec2(-1.,1.),m2,s2); sector(vec2(1.,1.),m3,s3);
  vec3 c=m0; float s=s0; if(s1<s){s=s1;c=m1;} if(s2<s){s=s2;c=m2;} if(s3<s){s=s3;c=m3;}
  float l=luma(c); c=mix(vec3(l),c,p_punch); fragColor=vec4(c,1.);
}`,
});

add({
  type: 'crosshatch',
  label: 'Cross-hatch',
  cat: 'fx',
  inputs: 1,
  desc: 'Pen-and-ink shading: darker areas get more layers of hatch lines.',
  params: [
    R('spacing', 'Line spacing', 3, 30, 8, 1, 'px'),
    R('thick', 'Line weight', 0.1, 0.9, 0.4),
    R('layers', 'Layers', 1, 4, 4, 1),
    R('angle', 'Angle', 0, 180, 45, 1, '°'),
    R('wobble', 'Hand wobble', 0, 1, 0.3),
    R('gain', 'Darkness', 0.4, 2.5, 1.2),
    R('color', 'Keep picture color', 0, 1, 0),
    C('ink', 'Ink', '#10131c'),
    C('paper', 'Paper', '#f4efe2'),
  ],
  frag: `
float hatch(vec2 px,float ang,float dark){
  vec2 q=rot(radians(ang))*px; q.x+=(vnoise(px*.05+ang)-.5)*p_wobble*p_spacing*2.; float f=abs(fract(q.x/p_spacing)-.5)*2.; float w=min(1.,p_thick*dark*1.8);
  return 1.-smoothstep(w,w+.2,f);
}
void main(){
  vec3 src=T0(vUv); float l=clamp(pow(luma(src),1./p_gain),0.,1.); vec2 px=vUv*uRes; float ink=0.;
  ink=max(ink,hatch(px,p_angle,clamp(1.-l*1.2,0.,1.))*step(l,.8));
  if(p_layers>1.5) ink=max(ink,hatch(px,p_angle+90.,clamp(1.-l*1.5,0.,1.))*step(l,.58));
  if(p_layers>2.5) ink=max(ink,hatch(px,p_angle+45.,clamp(1.-l*2.,0.,1.))*step(l,.38));
  if(p_layers>3.5) ink=max(ink,hatch(px,p_angle-45.,clamp(1.-l*3.,0.,1.))*step(l,.2));
  vec3 paper=mix(p_paper,src*1.1,p_color); fragColor=vec4(mix(paper,p_ink,clamp(ink,0.,1.)),1.);
}`,
});

add({
  type: 'convolve',
  label: 'Convolve',
  cat: 'fx',
  inputs: 1,
  desc: 'A 3×3 filter: emboss, sharpen, outline, blur, ridge or directional edge.',
  params: [
    S('kernel', 'Filter', ['Emboss', 'Sharpen', 'Outline', 'Box blur', 'Ridge', 'Edge X', 'Edge Y'], 0),
    R('amount', 'Amount', 0, 3, 1),
    R('scale', 'Spread', 0.5, 4, 1, 0.1, 'px'),
    R('keep', 'Keep picture', 0, 1, 0),
    B('mono', 'Grey result'),
  ],
  frag: `
void main(){
  vec2 px=p_scale/uRes; vec3 k0,k1,k2,k3,k4,k5,k6,k7,k8; float w[9];
  if(p_kernel<.5){ w[0]=-2.;w[1]=-1.;w[2]=0.;w[3]=-1.;w[4]=1.;w[5]=1.;w[6]=0.;w[7]=1.;w[8]=2.; }
  else if(p_kernel<1.5){ w[0]=0.;w[1]=-1.;w[2]=0.;w[3]=-1.;w[4]=5.;w[5]=-1.;w[6]=0.;w[7]=-1.;w[8]=0.; }
  else if(p_kernel<2.5){ w[0]=-1.;w[1]=-1.;w[2]=-1.;w[3]=-1.;w[4]=8.;w[5]=-1.;w[6]=-1.;w[7]=-1.;w[8]=-1.; }
  else if(p_kernel<3.5){ for(int i=0;i<9;i++) w[i]=1./9.; }
  else if(p_kernel<4.5){ w[0]=1.;w[1]=-2.;w[2]=1.;w[3]=-2.;w[4]=4.;w[5]=-2.;w[6]=1.;w[7]=-2.;w[8]=1.; }
  else if(p_kernel<5.5){ w[0]=-1.;w[1]=0.;w[2]=1.;w[3]=-2.;w[4]=0.;w[5]=2.;w[6]=-1.;w[7]=0.;w[8]=1.; }
  else { w[0]=-1.;w[1]=-2.;w[2]=-1.;w[3]=0.;w[4]=0.;w[5]=0.;w[6]=1.;w[7]=2.;w[8]=1.; }
  vec3 acc=vec3(0.); int n=0;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ acc+=texture(uIn0,vUv+vec2(float(i),float(j))*px).rgb*w[n]; n++; }
  vec3 src=T0(vUv); vec3 res; bool edge=p_kernel<.5||(p_kernel>1.5&&p_kernel<2.5)||p_kernel>3.5;
  if(edge) res=vec3(.5)+acc*p_amount*(p_kernel>2.5&&p_kernel<4.5?.5:1.); else res=mix(src,acc,clamp(p_amount,0.,1.))+(p_amount>1.?(acc-src)*(p_amount-1.):vec3(0.));
  if(p_kernel>1.5&&p_kernel<2.5) res=vec3(acc*p_amount);
  if(p_mono>.5) res=vec3(luma(res));
  fragColor=vec4(mix(res,src,p_keep),1.);
}`,
});

add({
  type: 'hexpixel',
  label: 'Hex pixels',
  cat: 'fx',
  inputs: 1,
  desc: 'Honeycomb mosaic with optional borders.',
  params: [
    R('cells', 'Cells', 4, 120, 36, 1),
    R('gap', 'Border', 0, 0.4, 0.06),
    R('shade', 'Cell shading', 0, 1, 0.15),
    R('levels', 'Color levels', 2, 32, 32, 1),
    C('line', 'Border color', '#05060a'),
  ],
  frag: `
void main(){
  vec2 asp=vec2(uAspect,1.); vec2 p=vUv*asp*p_cells; const vec2 r=vec2(1.,1.7320508); vec2 h=r*.5;
  vec2 a=mod(p,r)-h; vec2 b=mod(p-h,r)-h; vec2 gv=dot(a,a)<dot(b,b)?a:b; vec2 id=p-gv; vec2 uv=clamp(id/(asp*p_cells),0.,1.);
  vec3 c=texture(uIn0,uv).rgb; if(p_levels<31.5) c=floor(c*p_levels+.5)/p_levels; c*=1.-p_shade*.5+p_shade*hash21(id);
  vec2 ag=abs(gv); float hd=max(dot(ag,normalize(vec2(1.,1.7320508))),ag.x); float edge=smoothstep(.5-p_gap,.5-p_gap*.5,hd);
  fragColor=vec4(mix(c,p_line,edge*step(.001,p_gap)),1.);
}`,
});

add({
  type: 'zoomtunnel',
  label: 'Infinite zoom',
  cat: 'fx',
  inputs: 1,
  desc: 'Nests the picture inside itself over and over, zooming forever like a Droste tunnel.',
  params: [
    R('zoom', 'Zoom step', 1.2, 4, 2),
    R('speed', 'Speed', -1.5, 1.5, 0.25),
    R('twist', 'Twist per layer', -60, 60, 8, 1, '°'),
    R('spin', 'Spin', -1, 1, 0),
    S('through', 'Show nested copies', ['Whole picture', 'Bright parts only', 'Dark parts only'], 0),
    R('thr', 'Brightness cut', 0.05, 0.95, 0.5),
    R('layers', 'Layers', 2, 9, 8, 1),
  ],
  frag: `
void main(){
  vec2 asp=vec2(uAspect,1.); vec2 p=(vUv-.5)*asp; vec3 col=T0(vUv); float ph=fract(uTime*p_speed);
  for(int i=0;i<9;i++){ if(float(i)>=p_layers) break; float m=pow(p_zoom,1.-float(i)-ph); vec2 q=p/m; q=rot(radians(p_twist)*(float(i)+ph)+uTime*p_spin*.3)*q; vec2 uv=q/asp+.5;
    if(uv.x>0.&&uv.x<1.&&uv.y>0.&&uv.y<1.){ vec3 c=texture(uIn0,uv).rgb; float l=luma(c);
      float mk=p_through<.5?1.:p_through<1.5?smoothstep(p_thr-.1,p_thr+.1,l):1.-smoothstep(p_thr-.1,p_thr+.1,l); col=mix(col,c,mk); } }
  fragColor=vec4(col,1.);
}`,
});
