// Seventh pack: a new "Organic & fluid" category. Smoke, ink, melting, shattering, rain on glass, crystals, heat.
import { R, S, C, B, G } from '../kit.js';
export const FX8_NODES = [];
const add = d => FX8_NODES.push(d);
const CURL = `
vec2 curl(vec2 p,float t){ float e=.02; float a=fbm(p+vec2(0.,e)+t)-fbm(p-vec2(0.,e)+t); float b=fbm(p+vec2(e,0.)+t)-fbm(p-vec2(e,0.)+t); return vec2(a,-b)/(2.*e); }
vec3 pic(vec2 uv){ return textureLod(uIn0,mirr(uv),0.).rgb; }
`;
add({
  type: 'smoke',
  label: 'Smoke flow',
  cat: 'sim',
  inputs: 1,
  desc: 'The picture is carried along by swirling smoke currents, smearing and curling like ink in water.',
  params: [
    R('amount', 'Push', 0, 1.5, 0.5),
    R('scale', 'Swirl size', 0.5, 6, 2),
    R('speed', 'Speed', 0, 2, 0.3),
    R('steps', 'Smear length', 1, 12, 6, 1),
    R('tint', 'Smoke glow', 0, 1, 0.25),
    C('c', 'Smoke color', '#9ad7ff'),
  ],
  frag:
    CURL +
    `void main(){ vec2 uv=vUv; vec2 q=(uv-.5)*vec2(uAspect,1.)*p_scale; vec3 acc=vec3(0.); float w=0.; int n=int(p_steps); vec2 p=uv; float len=0.;
  for(int i=0;i<12;i++){ if(i>=n) break; vec2 cv=curl((p-.5)*vec2(uAspect,1.)*p_scale,uTime*p_speed); p+=cv*p_amount*.012/vec2(uAspect,1.); len+=length(cv); float k=1.-float(i)/float(n); acc+=pic(p)*k; w+=k; }
  vec3 c=acc/w; c+=p_c*smoothstep(.0,3.,len)*p_tint*.5; fragColor=vec4(c,1.); }`,
});
add({
  type: 'inkdrop',
  label: 'Ink bleed',
  cat: 'sim',
  inputs: 1,
  desc: 'Colors bleed outward like wet ink on paper, with dark rims where the pigment pools.',
  params: [
    R('bleed', 'Bleed', 0, 1, 0.8),
    R('scale', 'Blot size', 0.5, 6, 2.5),
    R('speed', 'Flow speed', 0, 1, 0.12),
    R('rim', 'Dark rims', 0, 1, 0.7),
    R('paper', 'Paper', 0, 1, 0.3),
    C('pc', 'Paper color', '#f1ead8'),
  ],
  frag:
    CURL +
    `void main(){ vec2 uv=vUv; vec2 q=(uv-.5)*vec2(uAspect,1.)*p_scale; float n=fbm(q+uTime*p_speed); vec2 o=vec2(fbm(q*1.3+7.+uTime*p_speed),fbm(q*1.3-3.))-.5; vec2 u2=uv+o*p_bleed*.12; vec3 c=pic(u2); vec3 b=vec3(0.); for(int i=0;i<6;i++){ float a=float(i)*1.047; b+=pic(u2+vec2(cos(a),sin(a))*p_bleed*.015*(.5+n)); } c=mix(c,b/6.,.6);
  float l=luma(c); float edge=abs(luma(pic(u2+vec2(.004,0.)))-l)+abs(luma(pic(u2+vec2(0.,.004)))-l); c*=1.-smoothstep(.02,.2,edge)*p_rim*.6; c=mix(c,c*p_pc*1.1+(1.-c)*.0,p_paper*(.4+.6*n)); fragColor=vec4(c,1.); }`,
});
add({
  type: 'melt',
  label: 'Melt & drip',
  cat: 'sim',
  inputs: 1,
  desc: 'The picture sags and drips downward in wobbly streaks, like hot wax or a melting clock.',
  params: [
    R('amount', 'Melt', 0, 1.5, 0.6),
    R('drips', 'Drip count', 2, 40, 12),
    R('speed', 'Speed', 0, 2, 0.4),
    R('wobble', 'Wobble', 0, 1, 0.4),
    B('loop', 'Loop forever', true),
    R('bright', 'Highlight', 0, 1, 0.3),
  ],
  frag:
    CURL +
    `void main(){ vec2 uv=vUv; float col=floor(uv.x*p_drips); float h=hash11(col*3.7); float ph=p_loop>.5?fract(uTime*p_speed*.2+h):min(uTime*p_speed*.2,1.); float x=uv.x*p_drips; float prof=.5+.5*sin(x*6.2831*.5+h*6.28); float len=p_amount*ph*(.25+.75*h)*(.4+.6*prof);
  vec2 u2=vec2(uv.x+sin(uv.y*9.+uTime+h*6.)*.01*p_wobble,uv.y+len); vec3 c=pic(u2); float edge=smoothstep(0.,.08,len)*smoothstep(.4,0.,len-.12); c+=vec3(1.)*p_bright*.15*smoothstep(.1,.0,abs(fract(uv.y*8.+len*6.)-.5)-.45)*smoothstep(0.,.1,len); fragColor=vec4(c,1.); }`,
});
add({
  type: 'shatter',
  label: 'Shatter glass',
  cat: 'sim',
  inputs: 1,
  desc: 'The picture breaks into shards that drift, tilt and catch the light, with dark cracks between them.',
  params: [
    R('size', 'Shard count', 2, 30, 9),
    R('apart', 'Drift apart', 0, 1, 0.35),
    R('tilt', 'Tilt refract', 0, 1, 0.5),
    R('crack', 'Crack lines', 0, 1, 0.5),
    R('speed', 'Animate', 0, 1, 0.25),
    R('shine', 'Glint', 0, 1, 0.4),
  ],
  frag: `vec3 pic(vec2 uv){ return textureLod(uIn0,mirr(uv),0.).rgb; }
void main(){ vec2 p=(vUv-.5)*vec2(uAspect,1.)*p_size; vec2 ip=floor(p),fp=fract(p); float d1=9.,d2=9.; vec2 id=vec2(0.),cc=vec2(0.);
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 g=vec2(float(i),float(j)); vec2 o=hash22(ip+g); vec2 r=g+o-fp; float d=dot(r,r); if(d<d1){d2=d1;d1=d;id=ip+g;cc=r;} else if(d<d2) d2=d; }
  float h=hash21(id); vec2 ctr=(id+hash22(id))/p_size/vec2(uAspect,1.)+.5; float ph=.5+.5*sin(uTime*p_speed*3.+h*6.28); vec2 dir=normalize(ctr-.5+1e-3); vec2 off=dir*p_apart*.04*ph+vec2(sin(h*9.),cos(h*7.))*.01*ph;
  vec2 nrm=(hash22(id+3.)-.5)*p_tilt*.08*ph; vec3 c=pic(vUv-off+nrm); float e=sqrt(d2)-sqrt(d1); c*=1.-smoothstep(.1,.0,e)*p_crack; c+=vec3(1.)*p_shine*pow(max(dot(normalize(nrm+1e-4),vec2(.7,.7)),0.),6.)*.25*ph; c*=.85+.3*h*p_tilt; fragColor=vec4(c,1.); }`,
});
add({
  type: 'raindrops',
  label: 'Rain on glass',
  cat: 'sim',
  inputs: 1,
  desc: 'Droplets cling to a window and run down it, each one a tiny upside-down lens of your picture.',
  params: [
    R('density', 'Drop count', 1, 12, 5),
    R('speed', 'Run speed', 0, 2, 0.6),
    R('lens', 'Lens strength', 0, 1, 0.6),
    R('blur', 'Fog behind', 0, 1, 0.55),
    R('trail', 'Trails', 0, 1, 0.6),
    R('size', 'Drop size', 0.5, 2, 1),
  ],
  frag: `
vec3 pic(vec2 uv){ return textureLod(uIn0,mirr(uv),0.).rgb; }
vec3 drops(vec2 uv,float t){ vec2 asp=vec2(2.,1.); vec2 st=uv*asp*p_density; vec2 id=floor(st); st=fract(st)-.5; float n=hash21(id); t=t+n*6.28; float x=(n-.5)*.7; float y=-sin(t+sin(t+sin(t)*.5))*.35; vec2 dp=(st-vec2(x,y))/asp; float d=length(dp*vec2(1.,1.)*asp.y)/ (p_size*.3); float m=smoothstep(.5,.4,d);
  float tr=smoothstep(.5,.0,abs(st.x-x)*3.)*smoothstep(0.,.1,y-st.y)*smoothstep(.45,.0,y-st.y)*p_trail*.5; return vec3(dp/ (p_size*.3)*m,m+tr*.3); }
void main(){ vec2 uv=vUv; float t=uTime*p_speed*.4; vec3 d=drops(uv,t)+drops(uv*1.7+3.1,t*1.2)*.8; vec2 off=d.xy*-p_lens*.25; vec3 fog=vec3(0.); for(int i=0;i<8;i++){ float a=float(i)*.785; fog+=pic(uv+vec2(cos(a),sin(a))*.012*p_blur*(1.+float(i%2))); } fog/=8.; vec3 sharp=pic(uv+off); float m=clamp(d.z,0.,1.); vec3 c=mix(fog*.85,sharp*1.1,m); c+=vec3(1.)*pow(m,6.)*.08; fragColor=vec4(c,1.); }`,
});
add({
  type: 'lowpoly',
  label: 'Crystal facets',
  cat: 'sim',
  inputs: 1,
  desc: 'Rebuilds the picture out of flat triangular facets with a gem-like light sweep across them.',
  params: [
    R('size', 'Facet count', 4, 60, 20),
    R('jitter', 'Irregularity', 0, 1, 0.8),
    R('light', 'Light sweep', 0, 1, 0.5),
    R('edge', 'Edge lines', 0, 1, 0.25),
    R('speed', 'Sweep speed', 0, 2, 0.4),
    R('sat', 'Color boost', 0, 2, 1.2),
  ],
  frag: `
vec3 pic(vec2 uv){ return textureLod(uIn0,mirr(uv),0.).rgb; }
vec2 pt(vec2 g){ return g+(hash22(g)-.5)*p_jitter; }
void main(){ vec2 p=(vUv-.5)*vec2(uAspect,1.)*p_size; vec2 s=vec2(p.x+p.y*.5,p.y); vec2 i=floor(s),f=fract(s); vec2 g0=i; vec2 a,b,c3; if(f.x+f.y<1.){ a=i;b=i+vec2(1.,0.);c3=i+vec2(0.,1.);} else { a=i+vec2(1.,1.);b=i+vec2(1.,0.);c3=i+vec2(0.,1.);} 
  vec2 cen=(a+b+c3)/3.; vec2 w=vec2(cen.x-cen.y*.5,cen.y); vec2 uv=w/p_size/vec2(uAspect,1.)+.5; vec3 c=pic(uv); float h=hash21(floor(cen*2.)+a); float ang=atan(cen.y,cen.x); float sw=.5+.5*sin(uTime*p_speed*2.+h*4.+cen.x*.3); c*=1.-p_light*.45+p_light*.9*sw; c=mix(vec3(luma(c)),c,p_sat);
  vec2 d=min(f,1.-f); float e=min(min(f.x,f.y),abs(1.-f.x-f.y)); c*=1.-smoothstep(.05,.0,e)*p_edge; fragColor=vec4(c,1.); }`,
});
add({
  type: 'heathaze',
  label: 'Heat shimmer',
  cat: 'sim',
  inputs: 1,
  desc: 'Rising hot air ripples the picture, rippling upward with a mirage-like colour fringe.',
  params: [
    R('amount', 'Shimmer', 0, 1, 0.75),
    R('scale', 'Ripple size', 1, 20, 7),
    R('speed', 'Rise speed', 0, 3, 1),
    R('fringe', 'Colour fringe', 0, 1, 0.55),
    R('base', 'Heat from bottom', 0, 1, 0.6),
  ],
  frag:
    CURL +
    `void main(){ vec2 uv=vUv; float k=mix(1.,smoothstep(1.,0.,uv.y),p_base); vec2 q=vec2(uv.x*p_scale*uAspect,uv.y*p_scale*.6-uTime*p_speed); vec2 o=(vec2(fbm(q),fbm(q+9.))-.5)*p_amount*.06*k; float f=p_fringe*.01*k; vec3 c=vec3(pic(uv+o+vec2(f,0.)).r,pic(uv+o).g,pic(uv+o-vec2(f,0.)).b); c+=vec3(1.,.5,.2)*k*.04*p_amount; fragColor=vec4(c,1.); }`,
});
add({
  type: 'bioform',
  label: 'Living veins',
  cat: 'sim',
  inputs: 1,
  desc: 'Branching vein-like cells grow across the picture, glowing where edges and bright shapes sit.',
  params: [
    R('scale', 'Vein size', 0.5, 8, 3),
    R('thick', 'Thickness', 0.1, 1.5, 0.5),
    R('glow', 'Glow', 0, 2, 1),
    R('pulse', 'Pulse speed', 0, 3, 1),
    R('follow', 'Follow picture', 0, 1, 0.6),
    C('vc', 'Vein color', '#ff4f7b'),
    R('show', 'Picture visible', 0, 1, 0.5),
  ],
  frag:
    CURL +
    `void main(){ vec2 uv=vUv; vec2 p=(uv-.5)*vec2(uAspect,1.)*p_scale; vec3 base=pic(uv); float l=luma(base); vec2 w=p+(vec2(fbm(p+3.),fbm(p-4.))-.5)*1.4; float d1=9.,d2=9.; vec2 ip=floor(w),fp=fract(w); for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 g=vec2(float(i),float(j)); vec2 r=g+hash22(ip+g)-fp; float d=dot(r,r); if(d<d1){d2=d1;d1=d;} else if(d<d2) d2=d; }
  float e=sqrt(d2)-sqrt(d1); float v=smoothstep(.08*p_thick+.02,0.,e); float pl=.5+.5*sin(uTime*p_pulse*3.-sqrt(d1)*6.+hash21(ip)*6.); float k=mix(1.,l*1.6,p_follow); vec3 c=base*p_show+p_vc*v*(.4+.9*pl)*k*p_glow+p_vc*exp(-e*9.)*.15*p_glow*k; fragColor=vec4(c,1.); }`,
});

const PRE = {
  smoke: [
    { n: 'Ink in water', p: { amount: 1, steps: 10 } },
    { n: 'Wisp', p: { amount: 0.3, scale: 4, tint: 0.5 } },
  ],
  melt: [
    { n: 'Hot wax', p: { amount: 1.2, drips: 8 } },
    { n: 'Fine drips', p: { drips: 30, amount: 0.5 } },
  ],
  shatter: [
    { n: 'Cracked', p: { apart: 0.1, crack: 1 } },
    { n: 'Exploded', p: { apart: 1, size: 14 } },
  ],
  raindrops: [
    { n: 'Storm', p: { density: 8, speed: 1.2 } },
    { n: 'Light drizzle', p: { density: 3, trail: 0.2 } },
  ],
  lowpoly: [
    { n: 'Gem', p: { size: 16, light: 1 } },
    { n: 'Fine', p: { size: 40, edge: 0.1 } },
  ],
};
for (const d of FX8_NODES) if (PRE[d.type]) d.presets = PRE[d.type];
