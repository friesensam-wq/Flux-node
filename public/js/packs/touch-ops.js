// More picture operators in the spirit of TouchDesigner's TOP list: blend modes, channel mixing, crop, flip, level,
// mirror, emboss, threshold, remap, corner pin, optical flow, switch, layout and friends.
import { R, S, C, B, G, W } from '../kit.js';

export const TOUCH_NODES = [];
const add = d => TOUCH_NODES.push(d);

// a picture remembered from the previous frame (for operators that compare now with then)
const prevOf = (c, name = 'prev') => {
  const s = c.state;
  if (!s[name] || s[name].w !== c.out.w || s[name].h !== c.out.h) {
    c.eng.free(s[name]);
    s[name] = c.eng.rt(c.out.w, c.out.h);
    s.has = false;
  }
  return s[name];
};
const freePrev = (s, eng) => {
  eng.free(s.prev);
  eng.free(s.held);
};

add({
  type: 'blend2',
  label: 'Blend two pictures',
  cat: 'fx',
  inputs: 2,
  inputNames: ['A', 'B'],
  desc: 'Combine two pictures: add, subtract, multiply, screen, difference, over, under, inside, outside and more. Like the Add, Multiply, Over, Inside TOPs.',
  params: [
    S(
      'mode',
      'How they combine',
      [
        'Add',
        'Subtract (A − B)',
        'Multiply',
        'Screen',
        'Difference',
        'Over (B on top of A)',
        'Under (A on top of B)',
        'Inside (A where B is bright)',
        'Outside (A where B is dark)',
        'Average',
        'Darken',
        'Lighten',
        'Overlay',
        'Divide',
        'Exclusion',
      ],
      0,
    ),
    R('amount', 'Amount of B', 0, 1, 1),
  ],
  frag: `
void main(){
  vec3 a=T0(vUv); if(uHas.y<.5){ fragColor=vec4(a,1.); return; }
  vec3 b=texture(uIn1,vUv).rgb; float lb=luma(b), la=luma(a); vec3 o; float m=p_mode;
  if(m<.5) o=a+b; else if(m<1.5) o=a-b; else if(m<2.5) o=a*b; else if(m<3.5) o=1.-(1.-clamp(a,0.,1.))*(1.-clamp(b,0.,1.));
  else if(m<4.5) o=abs(a-b); else if(m<5.5) o=mix(a,b,smoothstep(0.,.08,lb)); else if(m<6.5) o=mix(b,a,smoothstep(0.,.08,la));
  else if(m<7.5) o=a*lb; else if(m<8.5) o=a*(1.-lb); else if(m<9.5) o=(a+b)*.5; else if(m<10.5) o=min(a,b); else if(m<11.5) o=max(a,b);
  else if(m<12.5) o=mix(2.*a*b,1.-2.*(1.-a)*(1.-b),step(.5,a)); else if(m<13.5) o=a/max(b,.02); else o=a+b-2.*a*b;
  fragColor=vec4(mix(a,o,p_amount),1.);
}`,
});

add({
  type: 'chanmix',
  label: 'Channel mix',
  cat: 'fx',
  inputs: 1,
  desc: 'Build each of red, green and blue from any mix of the three. Swap channels, make sepia, pull one colour out.',
  presets: [
    { n: 'Swap red and blue', p: { rr: 0, rg: 0, rb: 1, bb: 0, br: 1 } },
    { n: 'Sepia', p: { rr: 0.39, rg: 0.77, rb: 0.19, gr: 0.35, gg: 0.69, gb: 0.17, br: 0.27, bg: 0.53, bb: 0.13 } },
    { n: 'Red only', p: { gg: 0, bb: 0 } },
    { n: 'Black and white', p: { rr: 0.3, rg: 0.59, rb: 0.11, gr: 0.3, gg: 0.59, gb: 0.11, br: 0.3, bg: 0.59, bb: 0.11 } },
  ],
  params: [
    G('Red comes from'),
    R('rr', 'red', -2, 2, 1),
    R('rg', 'green', -2, 2, 0),
    R('rb', 'blue', -2, 2, 0),
    G('Green comes from'),
    R('gr', 'red', -2, 2, 0),
    R('gg', 'green', -2, 2, 1),
    R('gb', 'blue', -2, 2, 0),
    G('Blue comes from'),
    R('br', 'red', -2, 2, 0),
    R('bg', 'green', -2, 2, 0),
    R('bb', 'blue', -2, 2, 1),
  ],
  frag: `void main(){ vec3 c=T0(vUv); fragColor=vec4(max(vec3(dot(c,vec3(p_rr,p_rg,p_rb)),dot(c,vec3(p_gr,p_gg,p_gb)),dot(c,vec3(p_br,p_bg,p_bb))),0.),1.); }`,
});

add({
  type: 'reorder',
  label: 'Reorder channels',
  cat: 'fx',
  inputs: 1,
  desc: 'Choose what feeds red, green and blue: another channel, the brightness, black or white.',
  params: [
    S('r', 'Red from', ['Red', 'Green', 'Blue', 'Black', 'White', 'Brightness'], 0),
    S('g', 'Green from', ['Red', 'Green', 'Blue', 'Black', 'White', 'Brightness'], 1),
    S('b', 'Blue from', ['Red', 'Green', 'Blue', 'Black', 'White', 'Brightness'], 2),
  ],
  frag: `
float pk(vec3 c,float s){ return s<.5?c.r:s<1.5?c.g:s<2.5?c.b:s<3.5?0.:s<4.5?1.:luma(c); }
void main(){ vec3 c=T0(vUv); fragColor=vec4(pk(c,p_r),pk(c,p_g),pk(c,p_b),1.); }`,
});

add({
  type: 'crop',
  label: 'Crop',
  cat: 'fx',
  inputs: 1,
  desc: 'Cut away the edges. Leave them black, stretch what is left to fill the frame, or smear the edge pixels outwards.',
  params: [
    R('left', 'Left', 0, 0.9, 0.1),
    R('right', 'Right', 0, 0.9, 0.1),
    R('top', 'Top', 0, 0.9, 0.1),
    R('bottom', 'Bottom', 0, 0.9, 0.1),
    S('fill', 'What fills the cut', ['Black', 'Stretch what is left', 'Smear the edge'], 0),
  ],
  frag: `
void main(){
  vec2 lo=vec2(p_left,p_bottom), hi=vec2(1.-p_right,1.-p_top); hi=max(hi,lo+.01);
  if(p_fill<.5){ bool ins=vUv.x>=lo.x&&vUv.x<=hi.x&&vUv.y>=lo.y&&vUv.y<=hi.y; fragColor=vec4(ins?T0(vUv):vec3(0.),1.); }
  else if(p_fill<1.5) fragColor=vec4(T0(mix(lo,hi,vUv)),1.);
  else fragColor=vec4(T0(clamp(vUv,lo,hi)),1.);
}`,
});

add({
  type: 'crossfade',
  label: 'Cross fade',
  cat: 'fx',
  inputs: 2,
  inputNames: ['from', 'to'],
  desc: 'Move from one picture to another with a fade, a wipe, a circle or a dissolve. Wire a signal to Progress to automate it.',
  params: [
    S('shape', 'Style', ['Fade', 'Wipe sideways', 'Wipe upwards', 'Circle', 'Dissolve'], 0),
    R('amount', 'Progress', 0, 1, 0.5),
    W(R('soft', 'Edge softness', 0, 1, 0.15), { shape: [1, 2, 3, 4] }),
  ],
  frag: `
void main(){
  vec3 a=T0(vUv); if(uHas.y<.5){ fragColor=vec4(a,1.); return; } vec3 b=texture(uIn1,vUv).rgb;
  float s=p_soft+.002, t=p_amount*(1.+s)-s, m;
  if(p_shape<.5) m=p_amount;
  else if(p_shape<1.5) m=1.-smoothstep(t,t+s,vUv.x);
  else if(p_shape<2.5) m=1.-smoothstep(t,t+s,vUv.y);
  else if(p_shape<3.5){ float d=length((vUv-.5)*vec2(uAspect,1.))/(.5*sqrt(uAspect*uAspect+1.)); m=1.-smoothstep(t,t+s,d); }
  else { float n=hash21(floor(vUv*uRes/4.)); m=smoothstep(n-s*.5,n+s*.5+.001,p_amount); }
  fragColor=vec4(mix(a,b,m),1.);
}`,
});

// Two pictures in one frame, each in its own panel, like a music video that shows the effect above and the
// footage that drives it below. Each picture is fitted into its panel rather than cut off by a wipe, and the
// slider picks which part of it shows when it has to be cropped.
add({
  type: 'splitscreen',
  label: 'Split screen',
  cat: 'fx',
  inputs: 2,
  inputNames: ['top / left', 'bottom / right'],
  desc: 'Shows two pictures in one frame, one above the other or side by side, each fitted into its own panel. Use it to put an effect above the footage that drives it, like a bird-song clip with the visual on top and the bird underneath.',
  params: [
    S('dir', 'Layout', ['Top and bottom', 'Side by side'], 0),
    R('split', 'Where it splits', 0.2, 0.8, 0.5),
    S('fit', 'Fit each picture', ['Fill its panel (crops)', 'Whole picture (bars)'], 0),
    W(R('focus1', 'First picture: part shown', 0, 1, 0.5), { fit: [0] }),
    W(R('focus2', 'Second picture: part shown', 0, 1, 0.5), { fit: [0] }),
    R('line', 'Divider', 0, 8, 2, 0.5, ' px'),
    C('lcol', 'Divider colour', '#ffffff'),
  ],
  frag: `
// where in a full-frame picture to look for point q (0..1 across the panel), the panel being k times as long as
// the frame along the split (k < 1)
vec2 panelUv(vec2 q, float k, bool across, float focus){
  if(p_fit<.5){ // fill: keep all of the long side, crop the short one around focus
    if(across) return vec2(q.x, mix(1.-k*.5, k*.5, focus)+(q.y-.5)*k); // focus 0 = the top of the picture
    return vec2(mix(k*.5, 1.-k*.5, focus)+(q.x-.5)*k, q.y);
  }
  // whole picture: shrink it to fit, with bars either side
  if(across) return vec2((q.x-.5)/k+.5, q.y);
  return vec2(q.x, (q.y-.5)/k+.5);
}
void main(){
  bool tb=p_dir<.5;
  // GL's v runs upwards, so the first picture's panel is the upper one: above the split line
  float s=tb?1.-p_split:p_split, along=tb?vUv.y:vUv.x;
  bool first=tb?along>=s:along<s;
  float lo=first?(tb?s:0.):(tb?0.:s), len=first?(tb?1.-s:s):(tb?s:1.-s);
  vec2 q=tb?vec2(vUv.x,(along-lo)/len):vec2((along-lo)/len,vUv.y);
  vec2 uv=panelUv(q, len, tb, first?p_focus1:p_focus2);
  bool has=first?true:uHas.y>.5;
  vec3 c=vec3(0.);
  if(has && all(greaterThanEqual(uv,vec2(0.))) && all(lessThanEqual(uv,vec2(1.)))) c=first?T0(uv):texture(uIn1,uv).rgb;
  float px=abs(along-s)*(tb?uRes.y:uRes.x);
  if(p_line>0.) c=mix(c,p_lcol,1.-smoothstep(p_line*.5-.5,p_line*.5+.5,px));
  fragColor=vec4(c,1.);
}`,
});

add({
  type: 'emboss',
  label: 'Emboss',
  cat: 'fx',
  inputs: 1,
  desc: 'Makes the picture look pressed into metal or paper, lit from one side.',
  params: [
    R('size', 'Edge width', 0.5, 6, 1.5),
    R('strength', 'Strength', 0, 6, 2),
    R('angle', 'Light angle', -180, 180, 45, 1, '°'),
    R('keep', 'Keep colour', 0, 1, 0.3),
  ],
  frag: `
void main(){
  vec2 o=vec2(cos(radians(p_angle)),sin(radians(p_angle)))/uRes*p_size;
  float d=luma(T0(vUv+o))-luma(T0(vUv-o)); float k=.5+d*p_strength; vec3 c=T0(vUv);
  fragColor=vec4(mix(vec3(k),c*k*2.,p_keep),1.);
}`,
});

add({
  type: 'flip',
  label: 'Flip and rotate',
  cat: 'fx',
  inputs: 1,
  desc: 'Flip the picture left to right or upside down, and turn it in quarter turns.',
  params: [B('fx', 'Flip left to right'), B('fy', 'Flip upside down'), S('rot', 'Turn', ['None', '90°', '180°', '270°'], 0)],
  frag: `
void main(){
  vec2 uv=vUv; float r=p_rot;
  if(r>.5&&r<1.5) uv=vec2(uv.y,1.-uv.x); else if(r>1.5&&r<2.5) uv=1.-uv; else if(r>2.5) uv=vec2(1.-uv.y,uv.x);
  if(p_fx>.5) uv.x=1.-uv.x; if(p_fy>.5) uv.y=1.-uv.y;
  fragColor=vec4(T0(uv),1.);
}`,
});

add({
  type: 'level',
  label: 'Level',
  cat: 'fx',
  inputs: 1,
  desc: 'Black point, white point, gamma, brightness, contrast and output range. The workhorse for tightening a picture.',
  params: [
    R('black', 'Black point', 0, 1, 0),
    R('white', 'White point', 0, 2, 1),
    R('gamma', 'Gamma', 0.2, 4, 1),
    R('contrast', 'Contrast', 0, 3, 1),
    R('bright', 'Brightness', -1, 1, 0),
    R('outlo', 'Darkest output', 0, 1, 0),
    R('outhi', 'Brightest output', 0, 2, 1),
  ],
  frag: `
void main(){
  vec3 c=(T0(vUv)-p_black)/max(p_white-p_black,.001); c=pow(clamp(c,0.,1.),vec3(1./p_gamma));
  c=(c-.5)*p_contrast+.5+p_bright; fragColor=vec4(mix(vec3(p_outlo),vec3(p_outhi),c),1.);
}`,
});

add({
  type: 'limit',
  label: 'Limit',
  cat: 'fx',
  inputs: 1,
  desc: 'Squeeze brightness into a range, wrap it around, bounce it back, or cut it into steps.',
  params: [
    S('mode', 'Method', ['Clamp', 'Wrap round', 'Bounce back', 'Steps'], 0),
    R('min', 'Lowest', 0, 1, 0.1),
    R('max', 'Highest', 0, 1.5, 0.8),
    W(R('steps', 'Steps', 2, 24, 6, 1), { mode: [3] }),
  ],
  frag: `
void main(){
  vec3 c=T0(vUv); float lo=p_min, hi=max(p_max,lo+.01), w=hi-lo; vec3 o;
  if(p_mode<.5) o=clamp(c,lo,hi);
  else if(p_mode<1.5) o=lo+mod(c-lo,w);
  else if(p_mode<2.5) o=lo+w*(1.-abs(1.-mod((c-lo)/w,2.)));
  else o=lo+w*floor(clamp((c-lo)/w,0.,.999)*p_steps)/(p_steps-1.);
  fragColor=vec4(o,1.);
}`,
});

add({
  type: 'lumablur',
  label: 'Luma blur',
  cat: 'fx',
  inputs: 1,
  desc: 'Blurs by brightness: the bright parts go soft while the dark parts stay sharp, or the other way round. Fakes depth of field.',
  params: [
    R('radius', 'Blur size', 0, 40, 12, 0.5, 'px'),
    S('mode', 'Blur where', ['It is bright', 'It is dark'], 0),
    R('bias', 'Always blur a little', 0, 1, 0.1),
  ],
  frag: `
void main(){
  float l=luma(T0(vUv)); if(p_mode>.5) l=1.-l; float r=p_radius*clamp(l+p_bias,0.,1.)/uRes.y; vec3 acc=vec3(0.); float w=0.;
  for(int i=0;i<24;i++){ float a=float(i)*2.39996, d=sqrt((float(i)+.5)/24.); vec2 o=vec2(cos(a)/uAspect,sin(a))*d*r; acc+=T0(vUv+o); w+=1.; }
  fragColor=vec4(acc/w,1.);
}`,
});

add({
  type: 'mirror',
  label: 'Mirror',
  cat: 'fx',
  inputs: 1,
  desc: 'Reflect one half of the picture onto the other, or all four ways.',
  params: [
    S('mode', 'Reflect', ['Left onto right', 'Right onto left', 'Top onto bottom', 'Bottom onto top', 'All four ways', 'Diagonal'], 0),
    R('off', 'Move the mirror line', -0.4, 0.4, 0),
  ],
  frag: `
void main(){
  vec2 uv=vUv, c=vec2(.5+p_off); float m=p_mode;
  if(m<.5){ if(uv.x>c.x) uv.x=2.*c.x-uv.x; } else if(m<1.5){ if(uv.x<c.x) uv.x=2.*c.x-uv.x; }
  else if(m<2.5){ if(uv.y<c.y) uv.y=2.*c.y-uv.y; } else if(m<3.5){ if(uv.y>c.y) uv.y=2.*c.y-uv.y; }
  else if(m<4.5){ uv=c-abs(uv-c); } else { if(uv.y>uv.x) uv=uv.yx; }
  fragColor=vec4(T0(clamp(uv,0.,1.)),1.);
}`,
});

add({
  type: 'mono',
  label: 'Monochrome',
  cat: 'fx',
  inputs: 1,
  desc: 'Black and white from the brightness or from a single colour channel, with an optional tint.',
  params: [
    S('src', 'Grey from', ['Brightness', 'Red', 'Green', 'Blue', 'Brightest channel'], 0),
    R('contrast', 'Contrast', 0.3, 3, 1),
    C('tint', 'Tint', '#ffffff'),
  ],
  frag: `
void main(){
  vec3 c=T0(vUv); float g=p_src<.5?luma(c):p_src<1.5?c.r:p_src<2.5?c.g:p_src<3.5?c.b:max(c.r,max(c.g,c.b));
  g=(g-.5)*p_contrast+.5; fragColor=vec4(max(g,0.)*p_tint,1.);
}`,
});

add({
  type: 'normalmap',
  label: 'Normal map',
  cat: 'fx',
  inputs: 1,
  desc: 'Turns brightness into a bumpy surface map (the blue-purple picture used for lighting). Use it as a Displace map for ripples.',
  params: [R('strength', 'Strength', 0, 12, 3), B('flip', 'Flip up and down')],
  frag: `
void main(){
  vec2 px=1./uRes; float l=luma(T0(vUv-vec2(px.x,0.))), r=luma(T0(vUv+vec2(px.x,0.))), d=luma(T0(vUv-vec2(0.,px.y))), u=luma(T0(vUv+vec2(0.,px.y)));
  vec3 n=normalize(vec3((l-r)*p_strength,(d-u)*p_strength*(p_flip>.5?-1.:1.),.35)); fragColor=vec4(n*.5+.5,1.);
}`,
});

add({
  type: 'remap',
  label: 'Remap',
  cat: 'fx',
  inputs: 2,
  inputNames: ['picture', 'map (red = across, green = up)'],
  desc: 'Looks up each pixel from a place given by a second picture. Plug in a gradient or noise to bend the picture any way you like.',
  params: [R('amount', 'Amount', 0, 1, 1)],
  frag: `
void main(){
  if(uHas.y<.5){ fragColor=vec4(T0(vUv),1.); return; }
  vec2 m=texture(uIn1,vUv).rg; fragColor=vec4(T0(mix(vUv,m,p_amount)),1.);
}`,
});

add({
  type: 'lookup',
  label: 'Lookup',
  cat: 'fx',
  inputs: 2,
  inputNames: ['picture', 'colour ramp'],
  desc: 'Recolours by brightness using any picture as the colour ramp: the left of the ramp colours the darks, the right colours the lights. Plug a Gradient or Ramp in as the second input.',
  params: [R('shift', 'Slide the ramp', 0, 1, 0), R('auto', 'Auto slide', -1, 1, 0), R('row', 'Row of the ramp', 0, 1, 0.5)],
  frag: `
void main(){
  vec3 c=T0(vUv); if(uHas.y<.5){ fragColor=vec4(c,1.); return; }
  float l=fract(luma(c)+p_shift+uTime*p_auto*.1); if(p_shift==0.&&p_auto==0.) l=clamp(luma(c),0.,1.);
  fragColor=vec4(texture(uIn1,vec2(l,p_row)).rgb,1.);
}`,
});

add({
  type: 'threshold',
  label: 'Threshold',
  cat: 'fx',
  inputs: 1,
  desc: 'Everything brighter than the level turns on, everything darker turns off. Pick the two colours, or just keep the colour of the bright or dark side.',
  params: [
    R('thr', 'Level', 0, 1, 0.5),
    R('soft', 'Softness', 0, 0.5, 0.02),
    S('mode', 'Result', ['Two colours', 'Keep the bright parts', 'Keep the dark parts'], 0),
    W(C('on', 'Bright side colour', '#ffffff'), { mode: [0] }),
    W(C('off', 'Dark side colour', '#000000'), { mode: [0] }),
    B('inv', 'Swap sides'),
  ],
  frag: `
void main(){
  vec3 c=T0(vUv); float m=smoothstep(p_thr-p_soft*.5-.0001,p_thr+p_soft*.5+.0001,luma(c)); if(p_inv>.5) m=1.-m;
  fragColor=vec4(p_mode<.5?mix(p_off,p_on,m):p_mode<1.5?c*m:c*(1.-m),1.);
}`,
});

add({
  type: 'colourspace',
  label: 'RGB ⇄ HSV',
  cat: 'fx',
  inputs: 1,
  desc: 'Re-reads the colours as hue, saturation and value, or back again. Put effects in between to bend hue directly.',
  params: [S('dir', 'Direction', ['RGB → HSV', 'HSV → RGB'], 0)],
  frag: `void main(){ vec3 c=T0(vUv); fragColor=vec4(p_dir<.5?rgb2hsv(max(c,0.)):hsv2rgb(c),1.); }`,
});

add({
  type: 'cornerpin',
  label: 'Corner pin',
  cat: 'fx',
  inputs: 1,
  desc: 'Drag the four corners of the picture to fit it onto a screen, a wall or any four-sided shape. Great for projection mapping.',
  params: [
    G('Top left'),
    R('tlx', 'across', -0.5, 0.5, 0.06),
    R('tly', 'up', -0.5, 0.5, -0.04),
    G('Top right'),
    R('trx', 'across', -0.5, 0.5, -0.04),
    R('try', 'up', -0.5, 0.5, -0.08),
    G('Bottom left'),
    R('blx', 'across', -0.5, 0.5, 0.0),
    R('bly', 'up', -0.5, 0.5, 0.05),
    G('Bottom right'),
    R('brx', 'across', -0.5, 0.5, -0.06),
    R('bry', 'up', -0.5, 0.5, 0.0),
    C('bg', 'Outside colour', '#000000'),
  ],
  frag: `
float cr(vec2 a,vec2 b){ return a.x*b.y-a.y*b.x; }
vec2 invBil(vec2 p,vec2 a,vec2 b,vec2 c,vec2 d){
  vec2 e=b-a,f=d-a,g=a-b+c-d,h=p-a; float k2=cr(g,f),k1=cr(e,f)+cr(h,g),k0=cr(h,e);
  if(abs(k2)<.0001) return vec2((h.x*k1+f.x*k0)/(e.x*k1-g.x*k0),-k0/k1);
  float w=k1*k1-4.*k0*k2; if(w<0.) return vec2(-1.); w=sqrt(w); float ik2=.5/k2; float v=(-k1-w)*ik2; float u=(h.x-f.x*v)/(e.x+g.x*v);
  if(u<0.||u>1.||v<0.||v>1.){ v=(-k1+w)*ik2; u=(h.x-f.x*v)/(e.x+g.x*v); } return vec2(u,v);
}
void main(){
  vec2 bl=vec2(0.,0.)+vec2(p_blx,p_bly), br=vec2(1.,0.)+vec2(p_brx,p_bry), tr=vec2(1.,1.)+vec2(p_trx,p_try), tl=vec2(0.,1.)+vec2(p_tlx,p_tly);
  vec2 q=invBil(vUv,bl,br,tr,tl); bool ins=q.x>=0.&&q.x<=1.&&q.y>=0.&&q.y<=1.;
  fragColor=vec4(ins?T0(q):p_bg,1.);
}`,
});

add({
  type: 'antialias',
  label: 'Smooth edges',
  cat: 'fx',
  inputs: 1,
  desc: 'Softens jagged stair-step edges without blurring flat areas (a light-weight anti-alias).',
  params: [R('strength', 'Strength', 0, 1, 0.8), R('thr', 'Edge sensitivity', 0.01, 0.4, 0.06)],
  frag: `
void main(){
  vec2 px=1./uRes; vec3 c=T0(vUv); float l=luma(c);
  float ln=luma(T0(vUv+vec2(0.,px.y))), ls=luma(T0(vUv-vec2(0.,px.y))), le=luma(T0(vUv+vec2(px.x,0.))), lw=luma(T0(vUv-vec2(px.x,0.)));
  float e=max(max(abs(ln-l),abs(ls-l)),max(abs(le-l),abs(lw-l))); float k=smoothstep(p_thr*.5,p_thr*2.,e)*p_strength;
  vec3 av=(T0(vUv+px)+T0(vUv-px)+T0(vUv+vec2(px.x,-px.y))+T0(vUv+vec2(-px.x,px.y))+c*2.)/6.; fragColor=vec4(mix(c,av,k),1.);
}`,
});

add({
  type: 'matte',
  label: 'Matte',
  cat: 'fx',
  inputs: 2,
  inputNames: ['picture', 'mask (bright = keep)'],
  desc: 'Cuts the picture out using a second picture as a stencil. White keeps it, black hides it.',
  params: [R('soft', 'Edge softness', 0, 0.5, 0.05), B('inv', 'Swap the stencil'), C('bg', 'Behind it', '#000000')],
  frag: `
void main(){
  vec3 c=T0(vUv); if(uHas.y<.5){ fragColor=vec4(c,1.); return; }
  float m=luma(texture(uIn1,vUv).rgb); m=smoothstep(.5-p_soft-.001,.5+p_soft+.001,m); if(p_inv>.5) m=1.-m; fragColor=vec4(mix(p_bg,c,m),1.);
}`,
});

add({
  type: 'constcolor',
  label: 'Constant colour',
  cat: 'gen',
  inputs: 0,
  desc: 'A flat colour. Handy as a background or a stencil.',
  params: [C('color', 'Colour', '#d1130b')],
  frag: `void main(){ fragColor=vec4(p_color,1.); }`,
});

add({
  type: 'nullpic',
  label: 'Null',
  cat: 'fx',
  inputs: 1,
  desc: 'Does nothing. Pass the picture through. Use it as a tidy anchor point to wire several things from.',
  params: [],
  frag: `void main(){ fragColor=vec4(T0(vUv),1.); }`,
});

add({
  type: 'switchpic',
  label: 'Switch',
  cat: 'fx',
  inputs: 4,
  inputNames: ['0', '1', '2', '3'],
  desc: 'Picks one of up to four pictures. Wire a signal into Pick to cut between them, for example on every beat.',
  params: [R('pick', 'Pick', 0, 3, 0, 1), R('fade', 'Cross fade time', 0, 1, 0)],
  frag: `
uniform sampler2D uIn2; uniform sampler2D uIn3; uniform vec4 uAvail; uniform float uSel0; uniform float uSel1; uniform float uMixk;
vec3 pickT(float i){ return i<.5?texture(uIn0,vUv).rgb:i<1.5?texture(uIn1,vUv).rgb:i<2.5?texture(uIn2,vUv).rgb:texture(uIn3,vUv).rgb; }
void main(){ fragColor=vec4(mix(pickT(uSel0),pickT(uSel1),uMixk),1.); }`,
  render(c) {
    const s = c.state,
      want = Math.max(0, Math.min(3, Math.round(c.P.pick)));
    const have = i => !!c.ins[i];
    let k = have(want) ? want : ([0, 1, 2, 3].find(have) ?? 0);
    if (s.cur === undefined) s.cur = s.prev = k;
    if (k !== s.cur) {
      s.prev = s.cur;
      s.cur = k;
      s.m = 0;
    }
    const dur = c.P.fade;
    s.m = dur <= 0 ? 1 : Math.min(1, (s.m ?? 1) + (c.t - (s.t0 ?? c.t)) / dur);
    s.t0 = c.t;
    c.run('main', c.out, { uSel0: s.prev, uSel1: s.cur, uMixk: s.prev === s.cur ? 1 : s.m }, {});
  },
});

add({
  type: 'layout',
  label: 'Layout',
  cat: 'fx',
  inputs: 4,
  inputNames: ['1', '2', '3', '4'],
  desc: 'Puts up to four pictures side by side: a grid, a row or a column. Great for monitoring several versions at once.',
  params: [
    S('mode', 'Arrangement', ['2 × 2 grid', 'Side by side', 'Stacked'], 0),
    R('gap', 'Gap', 0, 0.1, 0.01),
    C('bg', 'Gap colour', '#000000'),
  ],
  frag: `
uniform sampler2D uIn2; uniform sampler2D uIn3;
void main(){
  float nx=p_mode<.5?2.:p_mode<1.5?4.:1., ny=p_mode<.5?2.:p_mode<1.5?1.:4.;
  vec2 g=vec2(vUv.x*nx,vUv.y*ny); vec2 cell=floor(g), f=fract(g); float idx=p_mode<.5?cell.x+(1.-cell.y)*2.:p_mode<1.5?cell.x:3.-cell.y;
  vec2 gp=vec2(p_gap*nx,p_gap*ny*uAspect)*.5; if(f.x<gp.x||f.x>1.-gp.x||f.y<gp.y||f.y>1.-gp.y){ fragColor=vec4(p_bg,1.); return; }
  vec2 uv=(f-gp)/(1.-2.*gp); vec3 c=idx<.5?texture(uIn0,uv).rgb:idx<1.5?texture(uIn1,uv).rgb:idx<2.5?texture(uIn2,uv).rgb:texture(uIn3,uv).rgb; fragColor=vec4(c,1.);
}`,
});

add({
  type: 'cachepic',
  label: 'Cache (freeze)',
  cat: 'fx',
  inputs: 1,
  desc: 'Holds a frame. Freeze it, or only refresh every few frames for a stuttery, stop-motion feel.',
  params: [B('freeze', 'Freeze now'), R('every', 'Refresh every', 1, 30, 1, 1, ' frames')],
  render(c) {
    const s = c.state;
    if (!s.held || s.held.w !== c.out.w || s.held.h !== c.out.h) {
      c.eng.free(s.held);
      s.held = c.eng.rt(c.out.w, c.out.h);
      s.has = false;
    }
    s.n = (s.n || 0) + 1;
    if (c.ins[0] && (!s.has || (!c.P.freeze && s.n % Math.max(1, c.P.every | 0) === 0))) {
      c.eng.copy(c.ins[0], s.held);
      s.has = true;
    }
    if (s.has) c.eng.copy(s.held, c.out);
  },
  dispose: freePrev,
});

add({
  type: 'slope',
  label: 'Slope (change over time)',
  cat: 'fx',
  inputs: 1,
  desc: 'Shows only what changed since the last frame. Still things go grey (or black), moving things light up. A simple motion detector, like TouchDesigner’s Slope.',
  params: [R('gain', 'Gain', 0.5, 20, 5), S('mode', 'Show', ['Grey = no change', 'Only the amount of change', 'Change in colour'])],
  frag: `
uniform sampler2D uPrev;
void main(){
  vec3 d=T0(vUv)-texture(uPrev,vUv).rgb;
  if(p_mode<.5) fragColor=vec4(vec3(.5+luma(d)*p_gain),1.);
  else if(p_mode<1.5) fragColor=vec4(vec3(clamp(abs(luma(d))*p_gain,0.,1.)),1.);
  else fragColor=vec4(clamp(abs(d)*p_gain,0.,1.),1.);
}`,
  render(c) {
    const prev = prevOf(c);
    if (c.ins[0]) {
      c.run('main', c.out, {}, { uPrev: (c.state.has ? prev : c.ins[0]).tex });
      c.eng.copy(c.ins[0], prev);
      c.state.has = true;
    }
  },
  dispose: freePrev,
});

add({
  type: 'opticalflow',
  label: 'Optical flow',
  cat: 'sim',
  inputs: 1,
  desc: 'Works out which way every part of the picture is moving, from one frame to the next. The result is a flow map: plug it into Displace or Remap to push things along with real movement, or look at it as a colour wheel.',
  params: [
    R('gain', 'Sensitivity', 0.2, 12, 3),
    R('scale', 'Search size', 1, 6, 2),
    S('mode', 'Show', ['Flow map (for Displace)', 'Colour wheel (direction as hue)', 'Speed only']),
  ],
  frag: `
uniform sampler2D uPrev;
float L(sampler2D t,vec2 uv){ return luma(texture(t,uv).rgb); }
void main(){
  vec2 px=p_scale/uRes; float sxx=0.,sxy=0.,syy=0.,sxt=0.,syt=0.;
  for(int j=-2;j<=2;j++) for(int i=-2;i<=2;i++){
    vec2 uv=vUv+vec2(float(i),float(j))*px;
    float ix=(L(uIn0,uv+vec2(px.x,0.))-L(uIn0,uv-vec2(px.x,0.)))*.5, iy=(L(uIn0,uv+vec2(0.,px.y))-L(uIn0,uv-vec2(0.,px.y)))*.5, it=L(uIn0,uv)-L(uPrev,uv);
    sxx+=ix*ix; sxy+=ix*iy; syy+=iy*iy; sxt+=ix*it; syt+=iy*it;
  }
  float det=sxx*syy-sxy*sxy+.003;
  vec2 v=clamp(vec2(-(syy*sxt-sxy*syt),-(sxx*syt-sxy*sxt))/det*p_gain,-1.,1.); float sp=length(v);
  if(p_mode<.5) fragColor=vec4(v*.5+.5,sp,1.);
  else if(p_mode<1.5) fragColor=vec4(hsv2rgb(vec3(atan(v.y,v.x)/TAU+.5,1.,clamp(sp*2.,0.,1.))),1.);
  else fragColor=vec4(vec3(clamp(sp,0.,1.)),1.);
}`,
  render(c) {
    const prev = prevOf(c);
    if (c.ins[0]) {
      c.run('main', c.out, {}, { uPrev: (c.state.has ? prev : c.ins[0]).tex });
      c.eng.copy(c.ins[0], prev);
      c.state.has = true;
    }
  },
  dispose: freePrev,
});
