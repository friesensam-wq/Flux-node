// Glitter transition: one picture breaks into sparkling glitter particles and becomes another, like the "flowers to glitter" hand trick,
// but driven by a slider, an automatic loop or your finger instead of a tracked hand.
import { R, S, C, B, G } from '../kit.js';
import { fingers } from '../touch.js';
export const FX12_NODES = [];

FX12_NODES.push({
  type: 'glitter',
  label: 'Glitter transition',
  cat: 'sim',
  inputs: 2,
  inputNames: ['picture to break up', 'picture underneath (optional)'],
  desc: 'The picture breaks apart into thousands of glittering, twinkling particles that fly off and reveal a second picture underneath. Drive it with the Progress slider, let it loop by itself, or touch the Output screen and it opens from your finger.',
  params: [
    S(
      'mode',
      'Opens from',
      ['Left to right', 'Right to left', 'Bottom to top', 'Top to bottom', 'A point I set', 'Noise patches', 'Where my finger touches'],
      0,
    ),
    R('amt', 'Progress', 0, 1, 0.5),
    S('auto', 'Animate', ['By hand (use Progress)', 'Loop back and forth', 'Loop one way'], 1),
    R('speed', 'Auto speed', 0.02, 1, 0.15),
    G('Glitter'),
    R('band', 'Glitter band width', 0.05, 0.9, 0.35),
    R('cells', 'Particle count', 20, 220, 100),
    R('size', 'Particle size', 0.1, 1.6, 0.45),
    R('spread', 'How far they fly', 0, 1.5, 0.55),
    R('swirl', 'Swirl', 0, 2, 0.8),
    R('boost', 'Brightness', 0, 3, 0.85),
    R('sparkle', 'Twinkle', 0, 1, 0.7),
    C('gcol', 'Glitter tint', '#ffd1f3'),
    R('tint', 'Tint amount', 0, 1, 0.3),
    G('Edge'),
    R('wobble', 'Edge wobble', 0, 1, 0.4),
    R('fringe', 'Colour fringe', 0, 1, 0.35),
    R('trail', 'Smear trails', 0, 1, 0.4),
    R('glow', 'Edge glow', 0, 1, 0.3),
    G('Point and background'),
    R('ox', 'Point left / right', 0, 1, 0.5),
    R('oy', 'Point up / down', 0, 1, 0.5),
    C('bgc', 'Colour underneath (no 2nd picture)', '#14050c'),
  ],
  presets: [
    { n: 'Flowers to glitter', p: { cells: 110, size: 0.45, tint: 0.35, fringe: 0.4, glow: 0.35 } },
    { n: 'Fine dust', p: { cells: 200, size: 0.3, spread: 0.9, swirl: 1.4, tint: 0.1 } },
    { n: 'Big confetti', p: { cells: 40, size: 1.3, spread: 1, sparkle: 0.3, swirl: 1.6 } },
    { n: 'From my finger', p: { mode: 6, auto: 0 } },
  ],
  frag: `uniform float uProg,uOx,uOy;
vec3 A(vec2 uv){ return texture(uIn0,clamp(uv,0.,1.)).rgb; }
float field(vec2 uv){ vec2 q=uv; float f;
  if(p_mode<.5) f=q.x; else if(p_mode<1.5) f=1.-q.x; else if(p_mode<2.5) f=q.y; else if(p_mode<3.5) f=1.-q.y;
  else if(p_mode<4.5||p_mode>5.5) f=length((q-vec2(uOx,uOy))*vec2(uAspect,1.))/(.5*uAspect+.5)*1.1;
  else f=fbm(q*vec2(uAspect,1.)*2.5+3.)*1.4-.2;
  return f+(fbm(q*vec2(uAspect,1.)*4.+uTime*.15)-.5)*p_wobble*.5; }
void main(){
  vec2 uv=vUv; float band=p_band; float s=(uProg*(1.+band)-field(uv))/band; // <0 untouched, 0..1 glitter, >1 gone
  vec3 under=uHas.y>.5?texture(uIn1,uv).rgb:p_bgc; vec3 a0=A(uv); vec3 col;
  vec2 dir=normalize(uv-vec2(uOx,uOy)+1e-3); if(p_mode<4.5||p_mode>5.5){} 
  if(p_mode<.5) dir=vec2(1.,0.); else if(p_mode<1.5) dir=vec2(-1.,0.); else if(p_mode<2.5) dir=vec2(0.,1.); else if(p_mode<3.5) dir=vec2(0.,-1.);
  float sc=clamp(s,0.,1.);
  // the intact picture fades out and smears in the glitter band, with colour fringing on the front
  vec2 sm=dir*sc*p_trail*.06; vec3 pa=vec3(A(uv-sm).r,A(uv-sm*.5).g,A(uv).b); vec2 fr=dir*sc*p_fringe*.012; pa=vec3(A(uv+fr-sm).r,A(uv-sm*.5).g,A(uv-fr).b);
  float keep=s<0.?1.:(1.-smoothstep(0.,.65,s)); float show=smoothstep(.45,1.,s);
  col=mix(pa*keep,under,show); if(s<0.) col=a0; col=mix(col,under,clamp((s-1.)*8.,0.,1.));
  // glitter particles: one per cell, picks up the picture colour, flies away along the front
  if(s>-.05&&s<1.4){ float C=p_cells; vec3 add=vec3(0.); float kp=clamp(s,0.,1.2);
    for(int L=0;L<3;L++){ float mult=.3+float(L)*.4; vec2 dr0=(dir*.9+vec2(0.,-.15))*p_spread*mult*.35; vec2 src=uv-(dr0*kp)/vec2(uAspect,1.); vec2 ip=floor(src*vec2(uAspect,1.)*C);
      for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 id=ip+vec2(float(i),float(j)); vec2 h=hash22(id+float(L)*17.); float h2=hash21(id+7.3+float(L)*11.); vec2 home=(id+h)/C/vec2(uAspect,1.);
        float st=(uProg*(1.+band)-field(home))/band; if(st<0.||st>1.35) continue; float k=clamp(st,0.,1.2);
        float ang=(h2-.5)*6.+k*p_swirl*3.; vec2 pos=home+((dir*.9+vec2(0.,-.15))*p_spread*mult*.35*k+vec2(cos(ang),sin(ang))*p_swirl*.03*k)/vec2(uAspect,1.);
        float r=(.0035+.006*h2)*p_size*(1.-.55*min(k,1.))*(.5+.5*hash21(id)); vec2 dd=(uv-pos)*vec2(uAspect,1.); float dist=length(dd);
        float tw=mix(1.,.35+.65*abs(sin(uTime*(3.+h.y*6.)+h2*20.)),p_sparkle);
        float core=smoothstep(r,r*.3,dist)+exp(-dist/(r*1.8))*.35; float cr=(exp(-abs(dd.x)/(r*.3))*exp(-abs(dd.y)/(r*4.))+exp(-abs(dd.y)/(r*.3))*exp(-abs(dd.x)/(r*4.)))*.5*step(.55,h2);
        vec3 pc=mix(A(home),p_gcol,p_tint)*p_boost+vec3(.4)*step(.7,h2); float fade=(1.-smoothstep(.7,1.35,st))*smoothstep(0.,.08,st);
        add+=pc*(core+cr)*tw*fade; } }
    col+=add; }
  float edge=exp(-abs(s-.05)*9.)*step(-.2,s)*p_glow; col+=mix(vec3(1.),p_gcol,.6)*edge*.25*(.5+.5*fbm(uv*30.+uTime));
  fragColor=vec4(col,1.); }`,
  render(c) {
    const P = c.P,
      s = c.state;
    if (s.k === undefined) {
      s.k = 0;
      s.ox = 0.5;
      s.oy = 0.5;
      s.last = c.t;
    }
    const dt = Math.min(0.05, Math.max(0, c.t - s.last));
    s.last = c.t;
    let prog = P.amt,
      ox = P.ox,
      oy = P.oy;
    if (P.mode > 5.5) {
      const fs = fingers(c.app, c.t, false);
      const f = fs[0];
      if (f) {
        s.ox = f.x;
        s.oy = f.y;
      }
      s.k += ((f ? 1 : 0) - s.k) * (1 - Math.exp(-dt * (f ? 2.2 : 1.6)));
      prog = s.k;
      ox = s.ox;
      oy = s.oy;
    } else if (P.auto === 1) prog = 0.5 - 0.5 * Math.cos(c.t * P.speed * Math.PI * 2);
    else if (P.auto === 2) prog = (c.t * P.speed) % 1;
    c.run('main', c.out, { uProg: prog, uOx: ox, uOy: oy });
  },
});
