// Light extrude: the picture is stood up as thousands of thin glowing columns, like light fibres or a pin-art
// relief. Each column grows from its spot in the picture by its brightness, glows at its tip, and fades
// along its length, so a hand on a keyboard turns into a city of light. It is one screen pass: for every
// output pixel it looks back down the streak direction for the columns that reach that far.
import { R, S, C, B, G } from '../kit.js';

export const LIGHT_EXTRUDE_NODES = [
  {
    type: 'lightextrude',
    label: 'Light extrude',
    cat: 'fx',
    inputs: 1,
    desc: 'Stands the picture up as thousands of thin glowing columns of light. Brighter parts grow taller, the tips glow, and the streaks fade as they rise, like light fibres or a pin-art relief.',
    presets: [
      { n: 'Light fibres', p: {} },
      { n: 'Tall aurora', p: { height: 0.55, fade: 0.8, cols: 260, tip: 1.4, tint: 0.45 } },
      { n: 'Pin blocks', p: { cols: 90, height: 0.18, fade: 0.25, tip: 0.6, sharp: 1 } },
      { n: 'Rain down', p: { angle: 270, height: 0.35 } },
      { n: 'Sideways', p: { angle: 0, height: 0.3, lean: 0 } },
    ],
    params: [
      G('Columns'),
      R('cols', 'Columns across', 30, 600, 180, 1),
      R('height', 'Height', 0.02, 0.8, 0.3),
      R('thr', 'Dark parts stay flat', 0, 0.8, 0.18),
      R('vary', 'Height variety', 0, 1, 0.45),
      R('angle', 'Direction', 0, 360, 90, 1, '°'),
      R('lean', 'Lean back (perspective)', 0, 1, 0.35),
      B('sharp', 'Blocky columns', false),
      G('Light'),
      R('fade', 'Fade as they rise', 0, 1, 0.6),
      R('tip', 'Glowing tips', 0, 3, 1),
      R('body', 'Column brightness', 0, 3, 1.1),
      R('glow', 'Glow', 0, 2, 0.6),
      R('shimmer', 'Shimmer', 0, 2, 0.5),
      R('tint', 'Cool tint toward the top', 0, 1, 0.25),
      C('tintc', 'Top color', '#7fd6a8'),
      G('Picture'),
      R('base', 'Picture behind', 0, 1.5, 0.85),
      R('rootfade', 'Solid picture at the base', 0, 1, 0.75),
      R('dark', 'Darken dark parts', 0, 1, 0.7),
    ],
    frag: `
float colOf(float x){ return p_sharp>.5?(floor(x*p_cols)+.5)/p_cols:x; }
void main(){
  float a=radians(p_angle); vec2 dir=vec2(cos(a),sin(a)); vec2 asp=vec2(uAspect,1.);
  vec2 perp=vec2(-dir.y,dir.x);
  // column grid in a frame that runs along the streaks
  float across=dot((vUv-.5)*asp,perp); float cw=uAspect/p_cols; float ci=floor(across/cw); float h=hash11(ci*1.37);
  float within=fract(across/cw);
  // each column is a thin bright fibre with a soft edge and a dark gap beside it
  float wd=p_sharp>.5?.42:mix(.10,.32,hash11(ci*3.3)); float thin=exp(-pow((within-.5)/wd,2.)*2.);
  vec3 base=T0(vUv);
  vec3 acc=vec3(0.); float tipAcc=0.; int N=48;
  float H=p_height;
  for(int i=1;i<=48;i++){
    float k=float(i)/float(N);            // how far back down the streak we look, 0..1 of max height
    vec2 suv=vUv-dir*k*H/asp*vec2(1.,1.);
    suv+=dir*k*H*p_lean*.0;               // (kept for clarity; lean is applied to the length below)
    if(suv.x<0.||suv.x>1.||suv.y<0.||suv.y>1.) break;
    vec2 sc=suv; if(p_sharp>.5){ vec2 q=(sc-.5)*asp; float c2=dot(q,perp); q=q-perp*c2+perp*((floor(c2/cw)+.5)*cw); sc=q/asp+.5; }
    vec3 s=T0(sc); float l=luma(s); if(l<p_thr) continue;
    float hh=(l-p_thr)/(1.-p_thr); hh*=mix(1.,.4+1.2*hash11(ci*7.1+floor(dot(sc*asp,dir)*p_cols)),p_vary);
    float len=hh*(1.-p_lean*.5*(1.-sc.y));                 // things further up the frame are further away: shorter
    if(k>len) continue;
    float f=k/max(len,1e-3);                                // 0 at the root, 1 at the tip
    float fade=mix(1.,1.-f,p_fade);
    float sh=1.+p_shimmer*.35*sin(uTime*3.+h*40.+k*30.);
    vec3 c=s*fade*sh*(.55+.45*hh)*smoothstep(0.,.3,f+(1.-p_rootfade)); c=mix(c,p_tintc*(.4+l),p_tint*f);  // faint at the root, so the picture reads there
    acc=max(acc,c*p_body);                                  // the brightest fibre passing through wins: crisp, not a haze
    tipAcc=max(tipAcc,exp(-pow((1.-f)*len*80.,2.))*l);
  }
  float core=thin, halo=exp(-pow((within-.5)/.5,2.)*1.5);
  vec3 light=acc*core*1.25+acc*halo*p_glow*.35+vec3(1.,.9,.78)*tipAcc*(core*1.6+halo*.6)*p_tip*1.6;
  float bl=luma(base); vec3 b2=base*p_base*mix(1.-p_dark,1.,smoothstep(p_thr,p_thr+.3,bl));
  vec3 c=b2*(1.-clamp(luma(light)*.6,0.,.7))+light;
  c=vec3(1.)-exp(-c*1.35);
  fragColor=vec4(c,1.);
}`,
  },
];
