// Fifth pack: more generators, glitch & data effects, and separate 3D scenes.
import { R, S, C, B, G, W } from '../kit.js';

export const FX5_NODES = [];
const add = d => FX5_NODES.push(d);
const ROT3 = `
mat3 rotM(vec3 a){ float cx=cos(a.x),sx=sin(a.x),cy=cos(a.y),sy=sin(a.y),cz=cos(a.z),sz=sin(a.z);
  mat3 X=mat3(1.,0.,0., 0.,cx,sx, 0.,-sx,cx); mat3 Y=mat3(cy,0.,-sy, 0.,1.,0., sy,0.,cy); mat3 Z=mat3(cz,sz,0., -sz,cz,0., 0.,0.,1.); return Z*Y*X; }
float smin3(float a,float b,float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*k*.25; }
vec3 envPic(vec3 r){ return textureLod(uIn0,mirr(vec2(atan(r.x,r.z)/TAU+.5,asin(clamp(r.y,-1.,1.))/PI+.5)),0.).rgb; }
`;

// =============================================================== GENERATORS
add({
  type: 'truchet',
  label: 'Truchet tiles',
  cat: 'gen',
  inputs: 0,
  desc: 'Arc and diagonal tiles that flip at random, weaving endless paths and mazes.',
  params: [
    S('mode', 'Pattern', ['Arcs', 'Diagonals', 'Double arcs'], 0),
    R('scale', 'Tile count', 0.5, 8, 2.4),
    R('thick', 'Line weight', 0.2, 2, 0.8),
    R('flip', 'Flip rate', 0, 3, 0.5),
    R('pan', 'Scroll', -2, 2, 0.3),
    R('glow', 'Glow', 0, 3, 1),
    C('c1', 'Color A', '#1c3dff'),
    C('c2', 'Color B', '#2ff0d0'),
    C('c3', 'Color C', '#fff4c8'),
    C('bg', 'Background', '#050814'),
  ],
  frag: `
void main(){
  vec2 p=(vUv-.5)*vec2(uAspect,1.)*p_scale*6.+vec2(uTime*p_pan,uTime*p_pan*.4); vec2 id=floor(p), f=fract(p)-.5;
  float h0=hash21(id); float h=hash21(id+floor(uTime*p_flip+h0*4.)*.37); if(h>.5) f.x=-f.x;
  float w=p_thick*.06; float d;
  if(p_mode<.5) d=min(abs(length(f-vec2(.5))-.5),abs(length(f+vec2(.5))-.5));
  else if(p_mode<1.5) d=abs(f.x-f.y)*.7071+0.;
  else { float a=abs(length(f-vec2(.5))-.5),b=abs(length(f+vec2(.5))-.5); d=min(min(abs(a-.13),abs(a+.13)),min(abs(b-.13),abs(b+.13))); }
  float ln=smoothstep(w+.012,w-.012,d); float gl=exp(-d*14./max(p_thick,.2))*p_glow*.5;
  vec3 col=ramp3(fract(h0*1.7+id.x*.07+uTime*.04),p_c1,p_c2,p_c3);
  fragColor=vec4(p_bg+col*(ln+gl),1.);
}`,
});

add({
  type: 'fractal2d',
  label: 'Fractal zoom',
  cat: 'gen',
  inputs: 0,
  desc: 'Endless zoom into the Mandelbrot set, a morphing Julia set or the Burning Ship, with a color palette that cycles.',
  params: [
    S('kind', 'Fractal', ['Mandelbrot', 'Julia', 'Burning ship'], 0),
    W(R('speed', 'Zoom speed', 0.1, 3, 0.8), { kind: [0, 2] }),
    R('iter', 'Detail', 30, 200, 90, 1),
    R('cycle', 'Color cycle', 0, 3, 0.6),
    R('rep', 'Color bands', 0.3, 6, 1.6),
    W(R('morph', 'Julia morph', 0, 1, 0.3), { kind: [1] }),
    R('rot', 'Rotate', -1, 1, 0.1),
    C('c1', 'Color A', '#07123a'),
    C('c2', 'Color B', '#2ee6d0'),
    C('c3', 'Color C', '#ffd9a0'),
    C('ins', 'Inside', '#02030a'),
  ],
  frag: `
void main(){
  vec2 uv=(vUv-.5)*vec2(uAspect,1.); uv=rot(uTime*p_rot*.2)*uv;
  vec2 z,c; int n=int(p_iter); float zoom=2.2*exp(-fract(uTime*p_speed*.04)*7.);
  float it=0.; bool esc=false; float sm=0.;
  if(p_kind<.5){ c=vec2(-.7436447860,.1318252536)+uv*zoom; z=vec2(0.); }
  else if(p_kind<1.5){ z=uv*1.7; float a=uTime*p_morph*.5; c=.7885*vec2(cos(a),sin(a)); }
  else { c=vec2(-1.7625,-.0285)+uv*zoom*.8; z=vec2(0.); }
  for(int i=0;i<200;i++){ if(i>=n) break; if(p_kind>1.5) z=abs(z); z=vec2(z.x*z.x-z.y*z.y,2.*z.x*z.y)+c; float d=dot(z,z); if(d>256.){ esc=true; sm=float(i)-log2(log2(d))+4.; break; } it=float(i); }
  vec3 col=p_ins;
  if(esc){ float t=fract(sm*.02*p_rep+uTime*p_cycle*.1); col=ramp3(t<.5?t*2.:2.-t*2.,p_c1,p_c2,p_c3); }
  fragColor=vec4(col,1.);
}`,
});

add({
  type: 'mandala',
  label: 'Mandala folds',
  cat: 'gen',
  inputs: 0,
  desc: 'Fold space over and over to grow glowing symmetrical mandalas and sacred-geometry patterns.',
  params: [
    R('iter', 'Folds', 2, 12, 7, 1),
    R('zoom', 'Zoom', 0.4, 4, 1.6),
    R('off', 'Offset', 0.1, 1.2, 0.55),
    R('sc', 'Scale per fold', 1.1, 2, 1.45),
    R('twist', 'Twist per fold', -1, 1, 0.25),
    R('spin', 'Spin', -1, 1, 0.12),
    R('lines', 'Line glow', 0, 3, 1.2),
    R('cs', 'Color spread', 0.1, 3, 0.8),
    C('c1', 'Color A', '#3a0ca3'),
    C('c2', 'Color B', '#f72585'),
    C('c3', 'Color C', '#ffd6a5'),
  ],
  frag: `
void main(){
  vec2 p=(vUv-.5)*vec2(uAspect,1.)*p_zoom; float tr=1e9,tl=1e9; float a=uTime*p_spin;
  for(int i=0;i<12;i++){ if(float(i)>=p_iter) break; p=abs(p)-vec2(p_off,p_off*.62); p=rot(a+float(i)*p_twist)*p; p*=p_sc; tr=min(tr,length(p)); tl=min(tl,min(abs(p.x),abs(p.y))); }
  vec3 col=ramp3(fract(tr*p_cs+uTime*.04),p_c1,p_c2,p_c3); float ln=exp(-tl*3.)*p_lines;
  fragColor=vec4(col*(.18+ln)+p_c3*ln*.3,1.);
}`,
});

add({
  type: 'lissajous',
  label: 'Lissajous scope',
  cat: 'gen',
  inputs: 0,
  desc: 'Glowing oscilloscope curves. Change the two frequencies to morph between knots, rings and ribbons.',
  params: [
    R('fx', 'Frequency X', 1, 9, 3, 1),
    R('fy', 'Frequency Y', 1, 9, 2, 1),
    R('phase', 'Phase drift', 0, 2, 0.4),
    R('size', 'Size', 0.2, 1, 0.62),
    R('thick', 'Line weight', 0.2, 3, 1),
    R('glow', 'Glow', 0, 3, 1.2),
    R('trail', 'Color trail', 0, 3, 1),
    R('wob', 'Wobble', 0, 1, 0.15),
    C('c1', 'Color A', '#ff3dcc'),
    C('c2', 'Color B', '#3de8ff'),
    C('bg', 'Background', '#03050c'),
  ],
  frag: `
vec2 curve(float t){ float ph=uTime*p_phase; vec2 w=vec2(sin(t*p_fx+ph+sin(t*5.+uTime)*p_wob),sin(t*p_fy+sin(t*3.-uTime*.7)*p_wob)); return w*p_size*vec2(uAspect*.5+.1,.5); }
void main(){
  vec2 p=(vUv-.5)*vec2(uAspect,1.); float d=1e3,tt=0.; vec2 a=curve(0.);
  for(int i=1;i<=160;i++){ float t=float(i)/160.*TAU; vec2 b=curve(t); vec2 pa=p-a,ba=b-a; float h=clamp(dot(pa,ba)/dot(ba,ba),0.,1.); float dd=length(pa-ba*h); if(dd<d){ d=dd; tt=t/TAU; } a=b; }
  vec3 col=mix(p_c1,p_c2,.5+.5*sin(tt*TAU*p_trail+uTime*.5));
  float w=p_thick*.004; float core=smoothstep(w*1.6,w*.4,d); float gl=exp(-d*26./p_thick)*p_glow;
  fragColor=vec4(p_bg+col*(gl*.7+core)+vec3(1.)*core*.5,1.);
}`,
});

add({
  type: 'interfere',
  label: 'Wave interference',
  cat: 'gen',
  inputs: 0,
  desc: 'Several drifting wave sources overlap into liquid ripples, moiré and cymatic patterns.',
  params: [
    R('src', 'Sources', 2, 8, 4, 1),
    R('freq', 'Wave density', 4, 80, 26),
    R('speed', 'Wave speed', -4, 4, 1.2),
    R('drift', 'Source drift', 0, 2, 0.6),
    R('spread', 'Spread', 0.1, 1, 0.5),
    R('sharp', 'Sharpness', 0, 1, 0.35),
    S('look', 'Look', ['Soft bands', 'Hard bands', 'Contours'], 0),
    C('c1', 'Color A', '#0a1a4a'),
    C('c2', 'Color B', '#28d8ff'),
    C('c3', 'Color C', '#fff0d0'),
  ],
  frag: `
void main(){
  vec2 p=(vUv-.5)*vec2(uAspect,1.); float s=0.; int n=int(p_src);
  for(int i=0;i<8;i++){ if(i>=n) break; float fi=float(i); float a=fi/float(n)*TAU+uTime*p_drift*.3*(1.+fi*.2); vec2 c=vec2(cos(a),sin(a*1.3))*p_spread*vec2(uAspect*.6,.6); s+=sin(length(p-c)*p_freq-uTime*p_speed*3.+fi); }
  s=s/float(n)*.5+.5; float t=s;
  if(p_look>.5&&p_look<1.5) t=smoothstep(.5-p_sharp*.45,.5+p_sharp*.45,s); else if(p_look>1.5) t=exp(-abs(fract(s*6.)-.5)*14.*(1.2-p_sharp));
  fragColor=vec4(ramp3(t,p_c1,p_c2,p_c3),1.);
}`,
});

add({
  type: 'retrogrid',
  label: 'Retro sun grid',
  cat: 'gen',
  inputs: 0,
  desc: 'Synthwave horizon: striped sun, scrolling perspective grid, mountains and stars.',
  params: [
    R('speed', 'Drive speed', -3, 3, 1),
    R('dens', 'Grid density', 2, 20, 8),
    R('sun', 'Sun size', 0.1, 0.6, 0.3),
    R('horizon', 'Horizon height', -0.25, 0.25, 0.02),
    R('mount', 'Mountains', 0, 1, 0.6),
    R('stars', 'Stars', 0, 1, 0.6),
    R('glow', 'Grid glow', 0, 3, 1.2),
    C('s1', 'Sun top', '#ffe45c'),
    C('s2', 'Sun bottom', '#ff2a8a'),
    C('sky1', 'Sky top', '#12023a'),
    C('sky2', 'Sky horizon', '#9b1fa8'),
    C('grid', 'Grid color', '#37e8ff'),
    C('ground', 'Ground', '#08021c'),
  ],
  frag: `
void main(){
  vec2 p=(vUv-.5)*vec2(uAspect,1.); float hy=p_horizon; vec3 col;
  if(p.y>hy){ float h=(p.y-hy)/(.5-hy); col=mix(p_sky2,p_sky1,pow(h,.6));
    col+=vec3(step(1.-p_stars*.012,hash21(floor(p*160.))))*smoothstep(.2,.8,h)*(.5+.5*sin(uTime*3.+hash21(floor(p*160.))*30.));
    vec2 sp=p-vec2(0.,hy+p_sun*.85); float sd=length(sp);
    if(sd<p_sun){ float k=(sp.y/p_sun)*.5+.5; vec3 sc=mix(p_s2,p_s1,k); float cut=step(.0,sin((sp.y-uTime*.02)*60./ (1.+ (1.-k)*1.5)+(1.-k)*0.))*smoothstep(.55,.2,k)+smoothstep(.2,.55,k); col=mix(col,sc,clamp(cut,0.,1.)); }
    col+=p_s2*exp(-max(sd-p_sun,0.)*9.)*.5;
    float mh=fbm(vec2(p.x*3.2+2.,1.))*.22*p_mount; float my=p.y-hy; if(my<mh*(1.-abs(p.x)*.35)) col=mix(p_ground,p_sky2*.25,smoothstep(0.,mh,my)*.6);
  } else { float z=1./max(hy-p.y,.004); float zz=z*.06+uTime*p_speed*.4; float gx=abs(fract(p.x*z*.35*p_dens*.25)-.5), gz=abs(fract(zz*p_dens*.5)-.5);
    float ln=max(smoothstep(.46,.5,gx),smoothstep(.46,.5,gz)); col=p_ground+p_grid*ln*exp(-z*.012)*p_glow; col+=p_s2*.25*exp(-(hy-p.y)*14.); }
  fragColor=vec4(col,1.);
}`,
});

add({
  type: 'lightning',
  label: 'Lightning arcs',
  cat: 'gen',
  inputs: 0,
  desc: 'Jagged electric bolts with branching and flicker. Wire a beat signal into Strike rate.',
  params: [
    R('bolts', 'Bolts', 1, 6, 3, 1),
    R('amp', 'Jaggedness', 0.05, 0.6, 0.22),
    R('freq', 'Detail', 0.5, 6, 2.4),
    R('rate', 'Strike rate', 0.3, 12, 5),
    R('thick', 'Thickness', 0.2, 3, 1),
    R('glow', 'Glow', 0, 3, 1.3),
    B('horiz', 'Sideways'),
    C('core', 'Core', '#ffffff'),
    C('c1', 'Glow', '#6f7dff'),
    C('bg', 'Background', '#02030a'),
  ],
  frag: `
void main(){
  vec2 p=(vUv-.5)*vec2(uAspect,1.); if(p_horiz>.5) p=p.yx*vec2(1.,1.); float tick=floor(uTime*p_rate); float acc=0.,cr=0.; int n=int(p_bolts);
  for(int i=0;i<6;i++){ if(i>=n) break; float fi=float(i); float h=hash11(tick*7.1+fi*13.3); float on=step(.25,hash11(tick+fi*3.1)); float bx=(hash11(fi*5.7+floor(tick*.5))-.5)*.9*uAspect*.6;
    for(int b=0;b<2;b++){ float fb=float(b); float yy=p.y*(1.+fb*.5)+fb*.12; float x=bx+(fbm(vec2(yy*p_freq*3.+h*40.+fb*7.,tick*1.7+fi))-.5)*p_amp*2.+yy*(h-.5)*.6*fb; float d=abs(p.x-x)*(1.+fb*1.6);
      float env=smoothstep(-.52,-.4,p.y)*smoothstep(.55,.4,p.y)*(fb<.5?1.:.55); acc+=on*env*exp(-d*30./p_thick)*.8; cr+=on*env*smoothstep(.006*p_thick,0.,d)*(fb<.5?1.:.5); } }
  float flash=hash11(tick*1.9)*.08*p_glow;
  fragColor=vec4(p_bg+p_c1*(acc*p_glow+flash)+p_core*cr,1.);
}`,
});

add({
  type: 'aurora',
  label: 'Aurora curtains',
  cat: 'gen',
  inputs: 0,
  desc: 'Soft layered northern-lights curtains drifting over a starry sky.',
  params: [
    R('layers', 'Layers', 1, 6, 4, 1),
    R('speed', 'Drift', 0, 3, 0.6),
    R('height', 'Curtain height', 0.1, 1, 0.55),
    R('ray', 'Vertical rays', 0, 1, 0.6),
    R('wave', 'Waviness', 0, 2, 1),
    R('stars', 'Stars', 0, 1, 0.7),
    C('c1', 'Low color', '#27ff9a'),
    C('c2', 'High color', '#a63cff'),
    C('sky', 'Sky', '#02040e'),
  ],
  frag: `
void main(){
  vec2 p=vUv; vec3 col=p_sky*(.4+.8*(1.-p.y)); float s=hash21(floor(vUv*vec2(uAspect,1.)*220.)); col+=vec3(step(1.-p_stars*.01,s))*(.4+.6*sin(uTime*2.+s*50.));
  int n=int(p_layers);
  for(int i=0;i<6;i++){ if(i>=n) break; float fi=float(i); float y=p.y-(.28+fi*.07)-(sin(p.x*(2.2+fi*.5)+uTime*p_speed*.4*(1.+fi*.2)+fbm(vec2(p.x*1.6+fi*3.,uTime*.1*p_speed))*4.)*.07*p_wave);
    float band=exp(-pow(max(y,0.)*(3.5/p_height),1.2)*3.)*smoothstep(-.02,.01,y)*exp(-max(-y,0.)*60.);
    float rays=mix(1.,.35+.9*vnoise(vec2(p.x*60.+fi*10.,uTime*.4*p_speed+fi)),p_ray);
    col+=mix(p_c1,p_c2,clamp(y*3.+fi*.08,0.,1.))*band*rays*(.55-fi*.05); }
  fragColor=vec4(col,1.);
}`,
});

// =============================================================== GLITCH & DATA
add({
  type: 'bitcrush',
  label: 'Bit crush & flip',
  cat: 'glitch',
  inputs: 1,
  desc: 'Squash color depth, then flip random bits in random blocks like corrupted memory.',
  params: [
    R('bits', 'Bits per channel', 1, 8, 3, 0.1),
    R('block', 'Pixel block', 1, 24, 2, 1),
    R('dither', 'Dither', 0, 1, 0.5),
    R('flip', 'Bit flips', 0, 1, 0.2),
    R('plane', 'Which bit flips', 0, 7, 6, 1),
    R('fsize', 'Flip block size', 2, 20, 6, 1),
    R('rate', 'Flip refresh', 0.5, 30, 8),
  ],
  frag: `
void main(){
  vec2 px=vUv*uRes; vec2 uv=(floor(px/p_block)*p_block+p_block*.5)/uRes; vec3 c=T0(uv);
  float lv=exp2(p_bits); float d=(bayer(px/p_block,2)-.5)*p_dither/lv; c=floor(clamp(c+d,0.,1.)*(lv-1.)+.5)/(lv-1.);
  float bk=hash21(floor(px/(p_block*p_fsize*3.))+floor(uTime*p_rate)*1.37);
  if(bk<p_flip){ ivec3 v=ivec3(clamp(c,0.,1.)*255.+.5); int m=1<<int(p_plane); vec3 sel=step(.33,hash22(floor(px/(p_block*p_fsize*3.))).xyx); v=ivec3(mix(vec3(v),vec3(v^ivec3(m)),sel)); c=vec3(v)/255.; }
  fragColor=vec4(c,1.);
}`,
});

add({
  type: 'blockcorrupt',
  label: 'Block corruption',
  cat: 'glitch',
  inputs: 1,
  desc: 'Video-compression failure: macroblocks jump, repeat, swap colors and smear chroma.',
  params: [
    R('size', 'Block size', 6, 120, 36, 1, 'px'),
    R('amt', 'Corruption', 0, 1, 0.42),
    R('range', 'Jump distance', 1, 12, 4, 1),
    R('rate', 'Refresh rate', 0.5, 24, 6),
    R('chroma', 'Chroma bleed', 0, 1, 0.7),
    R('swap', 'Color swaps', 0, 1, 0.4),
    R('smear', 'Smear', 0, 1, 0.4),
  ],
  frag: `
void main(){
  vec2 bs=vec2(p_size)/uRes; vec2 cell=floor(vUv/bs); float tick=floor(uTime*p_rate); vec2 h=hash22(cell+tick*3.17); vec2 uv=vUv;
  vec3 col;
  if(h.x<p_amt){ vec2 j=(hash22(cell*1.7+tick)-.5)*2.*p_range; if(h.y<.4) uv=(cell+j+fract(vUv/bs))*bs; else if(h.y<.7) uv=vec2(vUv.x-p_smear*.12*h.x*8.*.2,(cell.y+.5)*bs.y); else uv=vec2((cell.x+.5)*bs.x,vUv.y)+vec2(0.,p_smear*.06*(h.x-.5)); uv=clamp(uv,0.,1.); }
  col=T0(uv);
  if(h.x<p_amt){ vec2 cb=(floor(uv/(bs*2.))+.5)*bs*2.; vec3 co=T0(cb); col=mix(col,vec3(luma(col))+(co-vec3(luma(co))),p_chroma); if(h.y>.55&&hash11(h.y*31.+tick)<p_swap) col=col.gbr; }
  fragColor=vec4(col,1.);
}`,
});

add({
  type: 'signalloss',
  label: 'Signal loss',
  cat: 'glitch',
  inputs: 1,
  desc: 'A rolling sync bar, vertical jumps, tearing lines, white dropouts and snow, like a dying analog signal.',
  params: [
    R('bar', 'Roll bar', 0, 1, 0.6),
    R('rollspd', 'Roll speed', -2, 2, 0.35),
    R('tear', 'Tearing', 0, 1, 0.5),
    R('jump', 'Vertical jumps', 0, 1, 0.2),
    R('smear', 'Color smear', 0, 1, 0.5),
    R('drop', 'Dropouts', 0, 1, 0.3),
    R('snow', 'Snow', 0, 1, 0.25),
    R('wob', 'Line wobble', 0, 1, 0.2),
  ],
  frag: `
void main(){
  vec2 uv=vUv; float tick=floor(uTime*18.); float jp=step(1.-p_jump*.35,hash11(floor(uTime*3.))); uv.y=fract(uv.y+jp*hash11(floor(uTime*3.)+4.)*.4);
  float bp=fract(uTime*p_rollspd); float bd=abs(uv.y-bp); bd=min(bd,1.-bd); float inb=smoothstep(.11,.0,bd)*p_bar;
  float row=floor(uv.y*uRes.y/3.); float tr=(hash21(vec2(row,tick))-.5)*step(1.-p_tear*.25-inb*.4,hash21(vec2(row*.37,tick)))*.18;
  uv.x+=tr*(1.+inb*3.)+sin(uv.y*40.+uTime*10.)*.0025*p_wob+inb*.02*sin(uTime*40.);
  vec3 c; float sm=p_smear*.012; c.r=T0(uv+vec2(sm,0.)).r; c.g=T0(uv).g; c.b=T0(uv-vec2(sm,0.)).b;
  c=mix(c,c*1.5+.08,inb*.6);
  float dr=step(1.-p_drop*.05,hash21(vec2(row,floor(uTime*24.)))); float dx=step(hash21(vec2(floor(uv.x*20.),row)),.35); c=mix(c,vec3(1.),dr*dx*.9);
  c+=(hash21(uv*uRes+uTime)-.5)*p_snow*(.6+inb*2.);
  fragColor=vec4(c,1.);
}`,
});

add({
  type: 'databend',
  label: 'Databend',
  cat: 'glitch',
  inputs: 1,
  desc: 'Treats the image like a corrupted file: pixels slide along the byte stream, rows skew diagonally and channels drift apart.',
  params: [
    R('stride', 'Row skew', -8, 8, 1.2),
    R('amt', 'Stream shifts', 0, 1, 0.4),
    R('blk', 'Shift band height', 2, 80, 22, 1),
    R('chan', 'Channel drift', 0, 1, 0.4),
    R('rate', 'Change rate', 0.2, 20, 4),
    R('bytes', 'Byte swaps', 0, 1, 0.25),
    R('wrap', 'Whole-frame slip', 0, 1, 0),
  ],
  frag: `
vec3 fetchAt(vec2 px,float shift){
  float idx=px.y*uRes.x+px.x+shift; float ny=floor(idx/uRes.x); float nx=idx-ny*uRes.x; ny=mod(ny,uRes.y);
  return T0((vec2(nx,ny)+.5)/uRes);
}
void main(){
  vec2 px=floor(vUv*uRes); float tick=floor(uTime*p_rate); float blk=floor(px.y/p_blk);
  float on=step(1.-p_amt,hash11(blk*1.31+tick*7.7)); float off=(hash11(blk+tick*3.3)-.5)*2.*uRes.x*.6*on;
  float base=px.y*p_stride+off+p_wrap*sin(uTime*.7)*uRes.x*uRes.y*.05;
  float cd=p_chan*uRes.x*.012;
  vec3 c; c.r=fetchAt(px,base+cd*0.).r; c.g=fetchAt(px,base+cd*3.).g; c.b=fetchAt(px,base+cd*6.).b;
  float sb=step(1.-p_bytes*.3,hash11(blk*5.1+tick)); if(sb>.5) c=hash11(blk+tick)<.5?c.gbr:c.brg;
  fragColor=vec4(c,1.);
}`,
});

add({
  type: 'ditherpal',
  label: 'Dither palette',
  cat: 'glitch',
  inputs: 1,
  desc: 'Retro dithering: 1-bit, four-tone, per-channel or CGA palettes with Bayer, noise or interleaved patterns.',
  params: [
    S('pal', 'Palette', ['Two tone', 'Three tone', 'Keep colors', 'CGA'], 0),
    S('pat', 'Pattern', ['Bayer', 'Noise', 'Lines', 'Interleaved'], 0),
    R('size', 'Dot size', 1, 12, 2, 1, 'px'),
    R('strength', 'Dither strength', 0, 1.5, 1),
    R('levels', 'Levels (keep colors)', 2, 8, 3, 1),
    R('bias', 'Brightness bias', -0.4, 0.4, 0),
    C('c1', 'Dark', '#0a0b12'),
    C('c2', 'Mid / Light', '#6a8cff'),
    C('c3', 'Light', '#f4f1d8'),
  ],
  frag: `
void main(){
  vec2 px=floor(vUv*uRes/p_size); vec3 c=T0((px+.5)*p_size/uRes); float l=clamp(luma(c)+p_bias,0.,1.); float t;
  if(p_pat<.5) t=bayer(px,3); else if(p_pat<1.5) t=hash21(px+floor(uTime*8.)); else if(p_pat<2.5) t=fract(px.y*.5+px.x*.17)*.9+.05; else t=fract(52.9829189*fract(dot(px,vec2(.06711056,.00583715))));
  float d=(t-.5)*p_strength; vec3 o;
  if(p_pal<.5) o=(l+d*.9>.5)?p_c3:p_c1;
  else if(p_pal<1.5){ float q=floor(clamp(l+d*.34,0.,1.)*2.+.5)/2.; o=ramp3(q,p_c1,p_c2,p_c3); }
  else if(p_pal<2.5){ float lv=p_levels-1.; o=floor(clamp(c+d/lv,0.,1.)*lv+.5)/lv; }
  else { float q=floor(clamp(l+d*.34,0.,1.)*3.+.5); o=q<.5?vec3(0.):(q<1.5?vec3(.1,.95,.95):(q<2.5?vec3(.95,.15,.9):vec3(1.))); }
  fragColor=vec4(o,1.);
}`,
});

add({
  type: 'slicer',
  label: 'Slice & shuffle',
  cat: 'glitch',
  inputs: 1,
  desc: 'Cuts the picture into a grid and shuffles, flips and swaps the pieces on a beat. Wire a signal to Shuffle amount for beat-synced cuts.',
  params: [
    R('cols', 'Columns', 1, 24, 8, 1),
    R('rows', 'Rows', 1, 24, 1, 1),
    R('amt', 'Shuffle amount', 0, 1, 0.5),
    R('rate', 'Changes per second', 0.3, 16, 4),
    R('flip', 'Mirror pieces', 0, 1, 0.3),
    R('slide', 'Slide pieces', 0, 1, 0.3),
    R('gap', 'Gaps', 0, 0.3, 0),
  ],
  frag: `
void main(){
  vec2 g=vec2(p_cols,p_rows); vec2 q=vUv*g; vec2 cell=floor(q); vec2 loc=fract(q); float tick=floor(uTime*p_rate);
  vec2 h=hash22(cell+tick*1.73); vec2 uv=vUv; vec3 col;
  if(h.x<p_amt){ vec2 src=floor(hash22(cell*2.3+tick)*g); loc=fract(q+vec2(0.,h.y*p_slide*3.)); if(hash21(cell+tick*.3)<p_flip) loc.x=1.-loc.x; if(g.y>1.5&&hash21(cell*1.9+tick)<p_flip) loc.y=1.-loc.y; uv=(src+loc)/g; }
  col=T0(clamp(uv,0.,1.)); float gp=step(min(fract(q.x),fract(q.y)),p_gap); col*=1.-gp;
  fragColor=vec4(col,1.);
}`,
});

const GL = [31599, 11415, 29671, 29647, 23497, 31183, 31215, 29257, 31727, 31695, 11245, 27566, 14627, 27502, 31143, 31140];
add({
  type: 'hexdata',
  label: 'Hex data',
  cat: 'glitch',
  inputs: 1,
  desc: 'Rebuilds the picture out of hexadecimal characters, like a memory dump scrolling on a terminal.',
  params: [
    R('px', 'Character size', 1, 8, 3, 1, 'px'),
    S('src', 'Digit follows', ['Brightness', 'Random data', 'Mixed'], 2),
    R('scroll', 'Data scroll', 0, 4, 1),
    S('color', 'Color', ['From picture', 'Terminal green', 'Amber'], 0),
    R('bright', 'Brightness', 0.5, 3, 1.5),
    R('dim', 'Dark characters', 0, 1, 0.25),
    R('flick', 'Flicker', 0, 1, 0.25),
  ],
  frag: `
const int GL[16]=int[16](${GL.join(',')});
void main(){
  vec2 cp=vec2(4.,6.)*p_px; vec2 cell=floor(vUv*uRes/cp); vec2 lc=fract(vUv*uRes/cp); vec2 cuv=(cell+.5)*cp/uRes; vec3 c=T0(cuv); float l=luma(c);
  float rnd=hash21(cell+floor(uTime*p_scroll*4.+cell.y*.3)); int ch; float lv=l*15.99; if(p_src<.5) ch=int(lv); else if(p_src<1.5) ch=int(rnd*16.); else ch=int(mod(floor(lv)+floor(rnd*4.),16.));
  int gx=int(lc.x*4.), gy=int(lc.y*6.); float on=0.;
  if(gx<3&&gy<5){ int bp=(4-gy)*3+(2-gx); on=float((GL[ch]>>bp)&1); }
  float fl=1.-p_flick*.5*step(.93,hash21(cell+floor(uTime*20.)));
  vec3 tint=p_color<.5?c*1.2:(p_color<1.5?vec3(.2,1.,.4)*(.4+l):vec3(1.,.7,.2)*(.4+l));
  vec3 o=tint*on*p_bright*fl*(p_dim+(1.-p_dim)*smoothstep(.05,.5,l))+tint*.04*l;
  fragColor=vec4(o,1.);
}`,
});

add({
  type: 'stutter',
  label: 'Buffer stutter',
  cat: 'glitch',
  inputs: 1,
  desc: 'Freezes a random slice of the picture and repeats it like a skipping CD or a stuck frame buffer.',
  params: [
    R('amt', 'How often', 0, 1, 0.5),
    R('rate', 'Changes per second', 0.5, 16, 5),
    R('size', 'Repeat size', 0.03, 0.5, 0.07),
    S('dir', 'Direction', ['Horizontal', 'Vertical', 'Both'], 0),
    R('band', 'Band height', 0.05, 1, 0.35),
    R('tint', 'Color shift', 0, 1, 0.2),
  ],
  frag: `
void main(){
  float tick=floor(uTime*p_rate); float act=step(hash11(tick*1.37),p_amt); vec2 uv=vUv; vec3 add=vec3(0.);
  float by=hash11(tick+9.)*(1.-p_band); float inband=step(by,vUv.y)*step(vUv.y,by+p_band);
  if(act>.5&&(inband>.5||p_band>.99)){ vec2 org=hash22(vec2(tick,2.))*(1.-p_size*2.); float s=p_size*(.5+hash11(tick+3.));
    float seam=0.; if(p_dir<.5||p_dir>1.5){ uv.x=org.x+mod(vUv.x,s); seam=max(seam,smoothstep(.985,1.,fract(vUv.x/s))); } if(p_dir>.5){ float sy=s*.6+.04; uv.y=org.y+mod(vUv.y,sy); seam=max(seam,smoothstep(.985,1.,fract(vUv.y/sy))); }
    float rep=floor(vUv.x/s); uv.y+=(hash11(rep+tick)-.5)*.004; add=vec3(.12,-.05,.1)*p_tint*(hash11(tick)-.3)*1.5+vec3(seam)*.35;
    float e=smoothstep(.0,.004,abs(vUv.y-by))*smoothstep(.0,.004,abs(vUv.y-by-p_band)); add+=vec3(1.)*(1.-e)*.5; }
  vec3 o=T0(uv); fragColor=vec4(o+add*(.3+luma(o)),1.);
}`,
});

// =============================================================== 3D (separate scenes)
add({
  type: 'metal3d',
  smooth: true,
  label: 'Liquid metal',
  cat: 'd3',
  inputs: 1,
  optionalInput: true,
  inputNames: ['picture to reflect'],
  desc: 'A mass of molten metaballs that merge and split, in chrome, mercury, oil slick or lava, reflecting your footage.',
  params: [
    R('balls', 'Blobs', 2, 9, 6, 1),
    R('melt', 'Blobbiness', 0.1, 1.4, 0.7),
    R('size', 'Blob size', 0.3, 1.2, 0.62),
    R('speed', 'Speed', 0, 3, 0.8),
    R('spread', 'Spread', 0.4, 2, 1.1),
    S('look', 'Material', ['Chrome', 'Mercury', 'Oil slick', 'Lava', 'Glass'], 0),
    C('tint', 'Tint', '#cfe0ff'),
    R('refl', 'Reflection', 0, 1.5, 1),
    C('bg1', 'Sky top', '#2a3a66'),
    C('bg2', 'Sky bottom', '#05060c'),
    R('orbit', 'Orbit', -30, 30, 8, 1, '°/s'),
    R('cam', 'Camera distance', 3, 9, 5),
    R('steps', 'Quality', 40, 110, 70, 1),
  ],
  frag:
    ROT3 +
    `
float map(vec3 p){
  float d=1e3; int n=int(p_balls); float t=uTime*p_speed;
  for(int i=0;i<9;i++){ if(i>=n) break; float fi=float(i); vec3 c=vec3(sin(t*.7+fi*1.9)*1.,sin(t*.9+fi*2.7)*.8,cos(t*.6+fi*3.3)*1.)*p_spread*.9; float r=p_size*(.65+.35*sin(t*1.3+fi*5.)); d=(i==0)?length(p-c)-r:smin3(d,length(p-c)-r,p_melt); }
  return d;
}
vec3 sky(vec3 r){ vec3 s=mix(p_bg2,p_bg1,clamp(r.y*.6+.5,0.,1.))*1.4+vec3(.6,.65,.8)*exp(-abs(r.y-.05)*8.)*.6+vec3(1.)*smoothstep(.6,.95,r.y)*.4; return uHas.x>.5?mix(s,envPic(r),.8):s; }
void main(){
  vec2 uv=(vUv-.5)*vec2(uAspect,1.); float oa=uTime*radians(p_orbit);
  vec3 ro=vec3(sin(oa),.25,cos(oa))*p_cam; vec3 fw=normalize(-ro),rt=normalize(cross(fw,vec3(0.,1.,0.))),up=cross(rt,fw); vec3 rd=normalize(fw*1.9+rt*uv.x+up*uv.y);
  float t=0.,md=1e3; bool hit=false; int mx=int(p_steps); vec3 p=ro;
  for(int i=0;i<110;i++){ if(i>=mx) break; p=ro+rd*t; float d=map(p); md=min(md,d); if(d<.001){hit=true;break;} t+=d*.9; if(t>14.) break; }
  vec3 col=sky(rd)*.8;
  if(hit){ vec2 e=vec2(.0015,-.0015); vec3 n=normalize(e.xyy*map(p+e.xyy)+e.yyx*map(p+e.yyx)+e.yxy*map(p+e.yxy)+e.xxx*map(p+e.xxx));
    vec3 r=reflect(rd,n); float ndv=max(dot(n,-rd),0.); float fre=pow(1.-ndv,3.); vec3 env=sky(r); vec3 l=normalize(vec3(.5,.8,.4)); float spc=pow(max(dot(reflect(-l,n),-rd),0.),60.);
    if(p_look<.5) col=env*mix(p_tint,vec3(1.),.5)*(.7+.6*fre)*p_refl+spc;
    else if(p_look<1.5) col=vec3(luma(env))*1.25*(.6+.5*fre)*p_refl+spc*1.3;
    else if(p_look<2.5){ vec3 ir=hsv2rgb(vec3(fract(ndv*1.6+dot(n,vec3(.4,.3,.5))+uTime*.05),.75,1.)); col=mix(env*.25,ir,.6)*(.5+.7*fre)+spc; }
    else if(p_look<3.5){ float h=.5+.5*sin(p.y*3.+uTime); col=mix(vec3(.9,.1,0.),vec3(1.,.85,.2),h*pow(1.-ndv,.6))*(.7+.6*fre)+env*.12; }
    else { vec3 tr=uHas.x>.5?textureLod(uIn0,mirr(vUv+n.xy*.12),0.).rgb:env*.6; col=mix(tr*p_tint,env,.12+.7*fre)+spc; }
  } else col+=mix(p_bg2,vec3(.5,.7,1.),.5)*exp(-md*8.)*.25;
  fragColor=vec4(clamp(col*(1.-.3*dot(uv,uv)),0.,1.),1.);
}`,
});

add({
  type: 'ocean3d',
  smooth: true,
  label: '3D ocean',
  cat: 'd3',
  inputs: 1,
  optionalInput: true,
  inputNames: ['picture for the sky'],
  desc: 'A rolling sea with choppy waves, foam, a low sun and haze. Plug footage in to paint the sky and reflections.',
  params: [
    R('height', 'Wave height', 0.05, 1.2, 0.45),
    R('chop', 'Choppiness', 0, 2, 1),
    R('speed', 'Wave speed', 0, 3, 1),
    R('wind', 'Wind direction', -180, 180, 20, 1, '°'),
    R('foam', 'Foam', 0, 1, 0.5),
    R('cam', 'Camera height', 0.3, 4, 1.3),
    R('pitch', 'Look up / down', -25, 30, 4, 1, '°'),
    R('drift', 'Drift speed', -2, 2, 0.3),
    R('sun', 'Sun angle', -180, 180, 30, 1, '°'),
    R('sunh', 'Sun height', 1, 60, 9, 1, '°'),
    C('sea', 'Water', '#0b4a66'),
    C('sky1', 'Sky top', '#2f5fae'),
    C('sky2', 'Horizon', '#ffc9a0'),
    R('haze', 'Haze', 0, 2, 0.8),
    R('pic', 'Picture in sky', 0, 1, 0.9),
    R('picsize', 'Picture size', 0.4, 3, 1),
    R('steps', 'Quality', 40, 120, 80, 1),
  ],
  frag:
    ROT3 +
    `
float wv(vec2 p){ float t=uTime*p_speed; float a=radians(p_wind); vec2 d=vec2(cos(a),sin(a)); float h=0.; float amp=.5,fq=1.2; for(int i=0;i<5;i++){ vec2 dir=rot(float(i)*.9)*d; float ph=dot(p,dir)*fq+t*(1.+float(i)*.35); float w=sin(ph); h+=amp*(1.-abs(w))*p_chop*.6+amp*w*(1.-p_chop*.3); amp*=.52; fq*=1.9; } return h*p_height*.5; }
vec3 skyPic(vec3 r){ vec2 q=vec2(.5+atan(r.x,r.z)/(PI*.35),asin(clamp(abs(r.y),0.,1.))/(PI*.2))/vec2(1.,1.); q=(q-vec2(.5,0.))/max(p_picsize,.05)+vec2(.5,0.); return textureLod(uIn0,mirr(q),0.).rgb; }
vec3 skyc(vec3 r,vec3 sd){ vec3 s=mix(p_sky2,p_sky1,pow(clamp(r.y,0.,1.),.45)); if(uHas.x>.5){ float k=p_pic*smoothstep(-.02,.06,r.y); s=mix(s,skyPic(r)*1.15,k); } s+=vec3(1.,.8,.55)*pow(max(dot(r,sd),0.),80.)*1.6+vec3(1.,.7,.4)*pow(max(dot(r,sd),0.),6.)*.25; return s; }
void main(){
  vec2 uv=(vUv-.5)*vec2(uAspect,1.); float tt=uTime;
  vec3 ro=vec3(0.,p_cam,tt*p_drift); vec3 rd=normalize(vec3(uv,1.5)); rd.yz=rot(radians(p_pitch))*rd.yz;
  float sa=radians(p_sun),sl=radians(p_sunh); vec3 sd=normalize(vec3(sin(sa)*cos(sl),sin(sl),cos(sa)*cos(sl)));
  vec3 col=skyc(rd,sd);
  if(rd.y<.02){ float t=(wv(ro.xz)*0.+0.-ro.y)/min(rd.y,-.001); t=max(t,0.); bool hit=false; vec3 p=ro;
    for(int i=0;i<120;i++){ if(i>=int(p_steps)) break; p=ro+rd*t; float h=wv(p.xz); float d=p.y-h; if(d<.002*t){hit=true;break;} t+=max(d*.55,.01*t); if(t>90.) break; }
    if(hit){ vec2 e=vec2(.02*max(1.,t*.08),0.); vec3 n=normalize(vec3(wv(p.xz-e.xy)-wv(p.xz+e.xy),2.*e.x,wv(p.xz-e.yx)-wv(p.xz+e.yx))); vec3 r=reflect(rd,n); r.y=abs(r.y);
      float fr=pow(1.-max(dot(n,-rd),0.),4.)*.9+.04; vec3 refc=skyc(r,sd); float h=wv(p.xz); vec3 wc=p_sea*(.4+.6*smoothstep(-.3,.4,h/p_height))+p_sea*.8*pow(max(dot(n,sd),0.),2.)*.3;
      vec3 c=mix(wc,refc,fr); float foam=smoothstep(.62,.95,h/(p_height*.5+.001)*.5+.5*n.y*.0+.3*(1.-n.y)*8.)*p_foam; c=mix(c,vec3(.95),clamp(foam*(.4+.6*vnoise(p.xz*8.)),0.,1.)*.8);
      c+=vec3(1.,.8,.55)*pow(max(dot(r,sd),0.),180.)*2.; col=mix(c,skyc(vec3(rd.x,.0,rd.z),sd),1.-exp(-t*t*p_haze*.00018)); }
    else col=mix(p_sea,skyc(vec3(rd.x,.01,rd.z),sd),.6);
  }
  fragColor=vec4(clamp(col,0.,1.),1.);
}`,
});

add({
  type: 'cave3d',
  smooth: true,
  label: 'Crystal cave',
  cat: 'd3',
  inputs: 1,
  optionalInput: true,
  inputNames: ['picture for the walls'],
  desc: 'Fly through an endless glowing gyroid cavern with volumetric neon light, fog and swaying camera.',
  params: [
    R('scale', 'Cave scale', 0.5, 3, 1.6),
    R('thick', 'Wall thickness', 0.02, 0.5, 0.16),
    R('speed', 'Fly speed', -2, 3, 0.8),
    R('sway', 'Camera sway', 0, 2, 0.8),
    R('roll', 'Roll', -1, 1, 0.15),
    R('glow', 'Volumetric glow', 0, 3, 1.2),
    R('fog', 'Fog', 0, 2, 0.7),
    R('tex', 'Picture on walls', 0, 1, 0.85),
    C('c1', 'Light A', '#1fa6ff'),
    C('c2', 'Light B', '#ff3fb0'),
    C('c3', 'Wall', '#d8e8ff'),
    R('steps', 'Quality', 30, 100, 64, 1),
  ],
  frag:
    ROT3 +
    `
float map(vec3 p){ vec3 q=p*p_scale; float g=dot(sin(q),cos(q.zxy)); float d=(abs(g)-p_thick)/p_scale*.6; return d; }
void main(){
  vec2 uv=(vUv-.5)*vec2(uAspect,1.); float tt=uTime;
  vec3 ro=vec3(.785/p_scale+sin(tt*.3)*p_sway*.3,.785/p_scale+cos(tt*.23)*p_sway*.25,.3+tt*p_speed*2.); uv=rot(tt*p_roll*.4)*uv; vec3 rd=normalize(vec3(uv,1.2)); rd.xz=rot(sin(tt*.2)*.3*p_sway)*rd.xz;
  float t=.1; vec3 acc=vec3(0.); bool hit=false; vec3 p=ro; int mx=int(p_steps);
  for(int i=0;i<100;i++){ if(i>=mx) break; p=ro+rd*t; float d=map(p); if(i==0&&d<.0) { t+=.3; continue; } vec3 lc=mix(p_c1,p_c2,.5+.5*sin(p.z*.4+p.x*.6+uTime*.3)); acc+=lc*exp(-abs(d)*16.)*.014*p_glow*exp(-t*.05); if(d<.003){hit=true;break;} t+=d*.8; if(t>40.) break; }
  vec3 col=acc;
  if(hit){ vec2 e=vec2(.004,-.004); vec3 n=normalize(e.xyy*map(p+e.xyy)+e.yyx*map(p+e.yyx)+e.yxy*map(p+e.yxy)+e.xxx*map(p+e.xxx));
    vec3 lc=mix(p_c1,p_c2,.5+.5*sin(p.z*.4+p.x*.6+uTime*.3)); vec3 base=p_c3; if(uHas.x>.5){ vec3 aw=pow(abs(n),vec3(4.)); aw/=aw.x+aw.y+aw.z; vec3 tp=textureLod(uIn0,mirr(p.zy*.3+.5),0.).rgb*aw.x+textureLod(uIn0,mirr(p.xz*.3+.5),0.).rgb*aw.y+textureLod(uIn0,mirr(p.xy*.3+.5),0.).rgb*aw.z; base=mix(base,tp*1.25,p_tex); }
    float dif=max(dot(n,normalize(vec3(.2,.5,-.8))),0.); float fre=pow(1.-max(dot(n,-rd),0.),2.5);
    col+=base*(.12+.5*dif)*exp(-t*.05)+lc*fre*.9*exp(-t*.04)+pow(max(dot(reflect(rd,n),vec3(0.,0.,-1.)),0.),30.)*.3; }
  col*=exp(-t*p_fog*.03); col=pow(col,vec3(.92));
  fragColor=vec4(clamp(col*(1.-.3*dot(uv,uv)),0.,1.),1.);
}`,
});

add({
  type: 'planet3d',
  smooth: true,
  label: 'Planet',
  cat: 'd3',
  inputs: 1,
  optionalInput: true,
  inputNames: ['picture for the surface'],
  desc: 'Your picture mapped around a spinning planet with day and night, glowing atmosphere, drifting clouds, a moon and stars.',
  params: [
    R('spin', 'Rotation', -60, 60, 10, 1, '°/s'),
    R('tilt', 'Axis tilt', -60, 60, 20, 1, '°'),
    R('sun', 'Sun angle', -180, 180, 50, 1, '°'),
    R('lights', 'City lights at night', 0, 3, 1.2),
    R('relief', 'Relief shading', 0, 1, 0.5),
    R('cloud', 'Clouds', 0, 1, 0.3),
    R('atmo', 'Atmosphere', 0, 2, 1),
    C('ac', 'Atmosphere color', '#5fb0ff'),
    R('moon', 'Moon', 0, 1, 1),
    R('stars', 'Stars', 0, 1, 0.7),
    R('zoom', 'Size', 0.8, 2.5, 1.3),
    R('cam', 'Camera height', -50, 50, 12, 1, '°'),
    C('lc', 'Light color', '#ffe9c8'),
  ],
  frag:
    ROT3 +
    `
bool hitS(vec3 ro,vec3 rd,vec3 c,float r,out float t){ vec3 oc=ro-c; float b=dot(oc,rd); float cc=dot(oc,oc)-r*r; float h=b*b-cc; if(h<0.) return false; t=-b-sqrt(h); return t>0.; }
void main(){
  vec2 uv=(vUv-.5)*vec2(uAspect,1.)/p_zoom; float tt=uTime; float el=radians(p_cam);
  vec3 ro=vec3(0.,sin(el)*4.,cos(el)*4.); vec3 fw=normalize(-ro),rt=normalize(cross(fw,vec3(0.,1.,0.))),up=cross(rt,fw); vec3 rd=normalize(fw*2.4+rt*uv.x+up*uv.y);
  float sa=radians(p_sun); vec3 sd=normalize(vec3(sin(sa),.25,cos(sa)));
  vec3 col=vec3(0.005,.007,.015); float s=hash21(floor(vUv*uRes/2.)); col+=vec3(step(1.-p_stars*.012,s))*(.4+.6*sin(tt*2.+s*60.));
  float t; 
  float mt; vec3 mc=vec3(sin(tt*.35)*2.6,.4,cos(tt*.35)*2.6); bool mh=p_moon>.01&&hitS(ro,rd,mc,.28*p_moon,mt);
  if(hitS(ro,rd,vec3(0.),1.,t)&&(!mh||t<mt)){
    vec3 p=ro+rd*t; vec3 n=p; mat3 R=rotM(vec3(radians(p_tilt0()),tt*radians(p_spin),0.)); 
    vec3 q=R*n; float lon=atan(q.x,q.z)/TAU+.5, lat=asin(clamp(q.y,-1.,1.))/PI+.5;
    vec3 base=uHas.x>.5?textureLod(uIn0,vec2(fract(lon),clamp(lat,.01,.99)),0.).rgb:mix(vec3(.05,.2,.5),vec3(.2,.5,.2),fbm(vec2(lon*8.,lat*6.)));
    float h=luma(base); float dif=max(dot(n,sd),0.); float nightm=smoothstep(.12,-.08,dot(n,sd));
    vec3 lit=base*(.04+dif*1.05)*mix(vec3(1.),p_lc,.4);
    float rel=1.+p_relief*(h-.5)*.8; lit*=rel;
    float cl=fbm(vec2(lon*6.+tt*.01,lat*5.))+fbm(vec2(lon*14.-tt*.02,lat*10.))*.4; cl=smoothstep(.68,.98,cl)*p_cloud*.85; lit=mix(lit,vec3(1.)*(.1+dif),cl);
    lit+=base*nightm*p_lights*smoothstep(.35,.9,h)*(1.-cl*.8)*1.2;
    float fre=pow(1.-max(dot(n,-rd),0.),3.); lit+=p_ac*fre*p_atmo*(.15+.85*smoothstep(-.3,.6,dot(n,sd)));
    col=lit; }
  else if(mh){ vec3 p=ro+rd*mt; vec3 n=normalize(p-mc); float dif=max(dot(n,sd),0.); float cr=fbm(n.xy*6.+n.z*3.); col=vec3(.62,.6,.57)*(.5+.5*cr)*(.04+dif); }
  else { float b=dot(-ro,rd); float cd=length(ro+rd*b); float ring=exp(-max(cd-1.,0.)*14.)*step(1.,cd+.0)*step(0.,b); col+=p_ac*ring*p_atmo*.7*(.3+.7*smoothstep(-.4,.7,dot(normalize(ro+rd*b),sd))); }
  fragColor=vec4(clamp(col,0.,1.),1.);
}`.replace('p_tilt0()', 'p_tilt'),
});

add({
  type: 'gyro3d',
  smooth: true,
  label: 'Gyroscope rings',
  cat: 'd3',
  inputs: 1,
  optionalInput: true,
  inputNames: ['picture for the rings'],
  desc: 'Nested rings that tumble on different axes around a core, in metal, neon or picture-wrapped styles, with orbiting beads.',
  params: [
    R('rings', 'Rings', 1, 6, 4, 1),
    R('thick', 'Ring thickness', 0.03, 0.25, 0.09),
    R('gap', 'Ring spacing', 0.2, 0.7, 0.36),
    R('speed', 'Tumble speed', 0, 3, 0.8),
    R('core', 'Core size', 0, 0.6, 0.3),
    S('look', 'Material', ['Chrome', 'Neon', 'Picture wrap', 'Rainbow'], 0),
    C('c1', 'Ring color', '#9fdcff'),
    C('c2', 'Neon color', '#ff3fb0'),
    R('refl', 'Reflection', 0, 1.5, 0.9),
    R('glow', 'Glow', 0, 2, 0.6),
    R('beads', 'Orbiting beads', 0, 1, 1),
    R('cam', 'Camera distance', 2.5, 9, 5),
    R('orbit', 'Orbit', -30, 30, 6, 1, '°/s'),
    R('steps', 'Quality', 40, 110, 70, 1),
  ],
  frag:
    ROT3 +
    `
float ID;
float tor(vec3 p,float R,float r){ vec2 q=vec2(length(p.xz)-R,p.y); return length(q)-r; }
float map(vec3 p){
  float d=length(p)-p_core; ID=0.; int n=int(p_rings);
  for(int i=0;i<6;i++){ if(i>=n) break; float fi=float(i); float R=p_core+.3+fi*p_gap; vec3 a=vec3(uTime*p_speed*(.5+fi*.23)*(mod(fi,2.)<.5?1.:-1.),uTime*p_speed*.3*(fi+1.)*.5,fi*1.1); vec3 q=rotM(a)*p;
    float dd=tor(q,R,p_thick*(1.-fi*.06)); if(dd<d){ d=dd; ID=fi+1.; }
    if(p_beads>.01){ float ang=uTime*p_speed*(1.2+fi*.4)+fi*2.; vec3 bp=vec3(cos(ang),0.,sin(ang))*R; float bd=length(q-bp)-p_thick*1.7*p_beads; if(bd<d){ d=bd; ID=fi+.5; } } }
  return d;
}
vec3 sky(vec3 r){ vec3 s=mix(vec3(.02,.03,.06),vec3(.25,.3,.5),clamp(r.y*.5+.5,0.,1.))+vec3(.6,.65,.8)*exp(-abs(r.y)*8.)*.5; return uHas.x>.5?mix(s,envPic(r),.8):s; }
void main(){
  vec2 uv=(vUv-.5)*vec2(uAspect,1.); float oa=uTime*radians(p_orbit); vec3 ro=vec3(sin(oa)*.5,.5,cos(oa))*p_cam; vec3 fw=normalize(-ro),rt=normalize(cross(fw,vec3(0.,1.,0.))),up=cross(rt,fw); vec3 rd=normalize(fw*2.+rt*uv.x+up*uv.y);
  float t=0.,md=1e3; bool hit=false; vec3 p=ro; int mx=int(p_steps);
  for(int i=0;i<110;i++){ if(i>=mx) break; p=ro+rd*t; float d=map(p); md=min(md,d); if(d<.001){hit=true;break;} t+=d*.9; if(t>16.) break; }
  vec3 col=mix(vec3(.01,.012,.03),vec3(.04,.05,.1),vUv.y); if(uHas.x>.5) col=mix(col,T0(vUv)*.5,.12);
  if(hit){ float id=ID; vec2 e=vec2(.0015,-.0015); vec3 n=normalize(e.xyy*map(p+e.xyy)+e.yyx*map(p+e.yyx)+e.yxy*map(p+e.yxy)+e.xxx*map(p+e.xxx)); ID=id;
    vec3 r=reflect(rd,n); float ndv=max(dot(n,-rd),0.); float fre=pow(1.-ndv,3.); vec3 env=sky(r); vec3 l=normalize(vec3(.5,.8,.4)); float dif=max(dot(n,l),0.); float spc=pow(max(dot(reflect(-l,n),-rd),0.),50.);
    if(p_look<.5) col=env*mix(p_c1,vec3(1.),.4)*(.7+.6*fre)*p_refl+spc+p_c1*.05*dif;
    else if(p_look<1.5) col=mix(p_c1,p_c2,fract(id*.37))*(.1+1.6*pow(1.-ndv,1.6))+env*.08;
    else if(p_look<2.5){ vec3 w=pow(abs(n),vec3(6.)); w/=dot(w,vec3(1.)); vec3 q=p*.5+.5; vec3 tx=uHas.x>.5?textureLod(uIn0,mirr(q.zy),0.).rgb*w.x+textureLod(uIn0,mirr(q.xz),0.).rgb*w.y+textureLod(uIn0,mirr(q.xy),0.).rgb*w.z:p_c1; col=tx*(.2+dif)+env*fre*.3*p_refl+spc*.4; }
    else col=hsv2rgb(vec3(fract(id*.14+ndv*.4+uTime*.05),.7,1.))*(.25+.8*dif)+env*fre*.4+spc*.5;
    col=mix(col,vec3(0.),1.-exp(-t*.02)); }
  col+=mix(p_c1,p_c2,.5)*p_glow*exp(-md*9.)*(hit?.1:.5);
  fragColor=vec4(clamp(col*(1.-.3*dot(uv,uv)),0.,1.),1.);
}`,
});

// ---------------------------------------------------------------- one-tap presets
const PRE = {
  truchet: [
    { n: 'Maze', p: { mode: 0, thick: 1.2, flip: 0.1 } },
    { n: 'Weave', p: { mode: 2, scale: 1.6 } },
    { n: 'Circuit', p: { mode: 1, thick: 0.6, glow: 2 } },
  ],
  fractal2d: [
    { n: 'Seahorse', p: { kind: 0 } },
    { n: 'Julia dance', p: { kind: 1, morph: 1 } },
    { n: 'Ship', p: { kind: 2, speed: 0.5 } },
  ],
  mandala: [
    { n: 'Lotus', p: { iter: 6, twist: 0.3 } },
    { n: 'Crystal', p: { iter: 9, sc: 1.3, off: 0.4 } },
    { n: 'Neon', p: { c1: '#00131f', c2: '#00f0ff', c3: '#ff2fb0', lines: 2 } },
  ],
  lissajous: [
    { n: 'Knot', p: { fx: 3, fy: 2 } },
    { n: 'Ribbon', p: { fx: 5, fy: 4, wob: 0.5 } },
    { n: 'Scope', p: { fx: 1, fy: 2, c1: '#35ff7a', c2: '#35ff7a' } },
  ],
  interfere: [
    { n: 'Ripples', p: { src: 3 } },
    { n: 'Cymatics', p: { src: 6, look: 1, drift: 0.1 } },
    { n: 'Contours', p: { look: 2 } },
  ],
  retrogrid: [
    { n: 'Sunset', p: {} },
    { n: 'Night drive', p: { s1: '#7fe8ff', s2: '#3a6bff', sky2: '#14246e', grid: '#ff3ec9', speed: 2 } },
  ],
  lightning: [
    { n: 'Storm', p: { bolts: 3 } },
    { n: 'Tesla', p: { horiz: true, bolts: 5, rate: 10, amp: 0.3 } },
    { n: 'Single bolt', p: { bolts: 1, rate: 2, glow: 2 } },
  ],
  aurora: [
    { n: 'Northern', p: {} },
    { n: 'Ember', p: { c1: '#ff6a2a', c2: '#ffd24a' } },
  ],
  bitcrush: [
    { n: 'Game Boy', p: { bits: 2, block: 3, flip: 0 } },
    { n: 'Corrupt', p: { bits: 4, flip: 0.6, block: 4 } },
  ],
  blockcorrupt: [
    { n: 'Mild', p: { amt: 0.12 } },
    { n: 'Broken stream', p: { amt: 0.6, range: 8, size: 24 } },
  ],
  signalloss: [
    { n: 'Old tape', p: { snow: 0.4 } },
    { n: 'Dying signal', p: { bar: 1, tear: 1, jump: 0.6, drop: 0.7, snow: 0.6 } },
  ],
  databend: [
    { n: 'Skew', p: { stride: 2.5, amt: 0 } },
    { n: 'Shredded', p: { amt: 0.9, stride: 0, blk: 8, rate: 12 } },
  ],
  ditherpal: [
    { n: 'Mac 1-bit', p: { pal: 0, c1: '#101010', c3: '#f2f2e6', size: 2 } },
    { n: 'CGA', p: { pal: 3, size: 3 } },
    { n: 'Newsprint', p: { pal: 2, levels: 3, pat: 2 } },
  ],
  slicer: [
    { n: 'Columns', p: { cols: 12, rows: 1 } },
    { n: 'Grid scramble', p: { cols: 6, rows: 6, amt: 0.7 } },
    { n: 'Blinds', p: { cols: 1, rows: 14, flip: 0 } },
  ],
  hexdata: [
    { n: 'Matrix terminal', p: { color: 1, dim: 0.15 } },
    { n: 'Amber', p: { color: 2 } },
    { n: 'Color dump', p: { color: 0, px: 2 } },
  ],
  stutter: [
    { n: 'Skipping CD', p: { dir: 0 } },
    { n: 'Stuck frame', p: { dir: 2, band: 1 } },
  ],
  metal3d: [
    { n: 'Chrome', p: { look: 0 } },
    { n: 'Mercury', p: { look: 1 } },
    { n: 'Oil slick', p: { look: 2 } },
    { n: 'Lava lamp', p: { look: 3, speed: 0.5 } },
    { n: 'Glass', p: { look: 4 } },
  ],
  ocean3d: [
    { n: 'Sunset sea', p: {} },
    { n: 'Storm', p: { height: 1, chop: 1.8, sky1: '#2a3340', sky2: '#8a96a8', sea: '#1c3a4a', foam: 1 } },
    { n: 'Calm', p: { height: 0.15, chop: 0.2 } },
  ],
  cave3d: [
    { n: 'Blue cave', p: {} },
    { n: 'Fever', p: { c1: '#ff7a1f', c2: '#ff2a6a', glow: 2, speed: 1.6 } },
    { n: 'Tight', p: { scale: 2.4, thick: 0.1 } },
  ],
  planet3d: [
    { n: 'Earth-like', p: {} },
    { n: 'No moon', p: { moon: 0 } },
    { n: 'Close up', p: { zoom: 2.2, cam: 25 } },
  ],
  gyro3d: [
    { n: 'Chrome gyro', p: { look: 0 } },
    { n: 'Neon', p: { look: 1, glow: 1.4 } },
    { n: 'Rainbow', p: { look: 3, rings: 6 } },
  ],
};
for (const d of FX5_NODES) if (PRE[d.type]) d.presets = PRE[d.type];
