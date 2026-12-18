// Glitch portrait pack, from the user's Pinterest recording (Dec 2) and the "scan bloom" screenshot:
// echo stretch, slice shift 3D, dust burst, streak dissolve, Droste spiral, compression rot, block bleed,
// triangle mosaic and linked 3D boxes. Every look is its own node so they can be chained in any order.
import { R, S, C, B, G, T, rgba } from '../kit.js';
import { lumaGrid, components } from '../overlay.js';

export const PORTRAIT_NODES = [];
const add = d => PORTRAIT_NODES.push(d);
const hash = n => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

// ------------------------------------------------------------------ echo stretch ("angeli & demoni")
add({
  type: 'echostretch',
  label: 'Echo stretch',
  cat: 'glitch',
  inputs: 1,
  desc: 'Pulls the picture sideways from the middle into rippling, mirrored echoes, with fine vertical streaks like a comb dragged through wet paint. Faces turn into long wailing smears.',
  params: [
    R('stretch', 'Stretch sideways', 1, 8, 3.2),
    R('center', 'Stretch from', 0, 1, 0.5),
    R('cols', 'Streak count', 20, 400, 160, 1),
    R('drip', 'Streak length', 0, 0.3, 0.06),
    R('wave', 'Ripple', 0, 1, 0.35),
    R('speed', 'Speed', 0, 3, 0.6),
    B('mirror', 'Mirror the echoes', true),
    R('mono', 'Black and white', 0, 1, 1),
    R('contrast', 'Contrast', 0.5, 2.5, 1.35),
  ],
  presets: [
    { n: 'Wail', p: {} },
    { n: 'Soft smear', p: { cols: 60, drip: 0.12, wave: 0.15, mono: 0.6 } },
    { n: 'Comb', p: { cols: 320, drip: 0.02, stretch: 2, wave: 0.6 } },
  ],
  frag: `void main(){
  vec2 uv=vUv; float t=uTime*p_speed;
  float col=floor(uv.x*p_cols); float h=hash11(col*1.37);
  float dx=(uv.x-p_center)/p_stretch;
  dx+=sin(uv.y*18.+t*2.+col*.07)*.012*p_wave;
  float sx=p_center+dx; if(p_mirror>.5) sx=mirr(vec2(sx,0.)).x;
  // each streak samples a little higher or lower and drags its colour down
  float off=(h-.5)*p_drip+sin(t+h*6.283)*p_drip*.4*p_wave;
  vec3 c=vec3(0.); for(int i=0;i<6;i++){ float k=float(i)/5.; c+=T0(vec2(sx,clamp(uv.y+off-k*p_drip*.6,0.,1.))); } c/=6.;
  float edge=fract(uv.x*p_cols); c*=.82+.18*smoothstep(0.,.5,edge)*smoothstep(1.,.5,edge);
  c=mix(c,vec3(luma(c)),p_mono); c=(c-.5)*p_contrast+.5;
  fragColor=vec4(clamp(c,0.,1.),1.);
}`,
});

// ------------------------------------------------------------------ slice shift 3D (Adam Pizurny)
add({
  type: 'sliceshift',
  label: 'Slice shift 3D',
  cat: 'glitch',
  inputs: 1,
  desc: 'Cuts the picture into bands and slides each one sideways like a stack of thick slabs. The bright shape is pulled out into a solid, shaded 3D edge where it moved, so a head looks carved from layered clay.',
  params: [
    R('bands', 'Bands', 3, 60, 14, 1),
    R('vary', 'Band size variety', 0, 1, 0.7),
    R('amount', 'Slide distance', 0, 0.4, 0.12),
    R('speed', 'Movement speed', 0, 3, 0.5),
    S('dir', 'Slide', ['Sideways', 'Up and down'], 0),
    R('thr', 'What counts as the shape', 0, 1, 0.18),
    R('shade', 'Edge shading', 0, 1, 0.6),
    C('edge', 'Cut-edge tint', '#c03a2b'),
    R('tint', 'Cut-edge tint amount', 0, 1, 0.35),
  ],
  presets: [
    { n: 'Clay slabs', p: {} },
    { n: 'Thin shreds', p: { bands: 45, amount: 0.05, shade: 0.4 } },
    { n: 'Big blocks', p: { bands: 6, amount: 0.22, tint: 0.15 } },
    { n: 'Vertical cut', p: { dir: 1, bands: 9, amount: 0.15 } },
  ],
  frag: `void main(){
  vec2 uv=vUv; bool v=p_dir>.5; float a=v?uv.x:uv.y; float t=uTime*p_speed;
  // uneven bands: warp the coordinate before cutting it
  float w=a+(vnoise(vec2(a*3.,7.))-.5)*p_vary/p_bands*3.; float id=floor(w*p_bands);
  float d=(vnoise(vec2(id*1.7,t*.6))-.5)*2.*p_amount+(hash11(id*3.1)-.5)*p_amount*.6;
  vec2 dir=v?vec2(0.,1.):vec2(1.,0.);
  // walk back along the slide: the nearest part of the shape seen through the gap is its extruded side
  vec3 c=T0(uv-dir*d); float hitk=0.; vec3 side=vec3(0.); bool found=luma(c)>p_thr;
  if(!found){ for(int i=1;i<=24;i++){ float k=float(i)/24.; vec3 s=T0(uv-dir*d*(1.-k)); if(luma(s)>p_thr){ side=s; hitk=k; found=true; break; } } if(found) c=side*(1.-p_shade*(.35+.65*hitk))+p_edge*p_tint*(1.-hitk)*.6; }
  float seam=smoothstep(.0,.02,abs(fract(w*p_bands)-.0))*smoothstep(1.,.98,fract(w*p_bands)); c*=.75+.25*seam;
  fragColor=vec4(c,1.);
}`,
});

// ------------------------------------------------------------------ dust burst (@AM)
const DUST_VERT = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uPic; uniform vec2 uGrid; uniform float uAspect,uTime,uMode,uPos,uWidth,uSpread,uSpeed,uSize,uH,uLift,uThr,uTurb,uBright;
out vec3 vC; out float vA;
float h11(float n){ return fract(sin(n*12.9898+78.233)*43758.5453); }
void main(){
  int nx=int(uGrid.x); int id=gl_VertexID; vec2 ij=vec2(float(id%nx),float(id/nx));
  vec2 home=(ij+vec2(h11(float(id)),h11(float(id)+.7)))/uGrid; float r1=h11(float(id)*1.3+2.),r2=h11(float(id)*.7+5.);
  vec3 c=texture(uPic,home).rgb; float l=dot(c,vec3(.299,.587,.114));
  gl_PointSize=0.; gl_Position=vec4(2.,2.,2.,1.); vC=vec3(0.); vA=0.;
  if(l<uThr) return;
  // how much this grain is blown away: a band across the picture, or one side
  float m;
  if(uMode<.5) m=exp(-pow((home.y-uPos)/max(uWidth,.01),2.));
  else if(uMode<1.5) m=smoothstep(uPos-uWidth,uPos+uWidth,home.x);
  else m=smoothstep(uPos+uWidth,uPos-uWidth,home.x);
  m=clamp(m*(.6+.8*r1)-.05,0.,1.); if(m<.02) return;
  float ph=fract(uTime*uSpeed*.15+r2); float life=ph*m;
  vec2 dir;
  if(uMode<.5) dir=vec2(home.x<.5?-1.:1.,(r2-.5)*.35);
  else dir=vec2(uMode<1.5?1.:-1.,(r1-.5)*.4);
  float dist=life*uSpread*(.3+1.4*r1);
  vec2 p=home+dir*dist*vec2(1./uAspect,1.)+vec2(0.,uLift*life*life*.2);
  p+=vec2(sin(uTime*1.7+r1*40.),cos(uTime*1.3+r2*40.))*uTurb*.01*life;
  gl_Position=vec4(p*2.-1.,0.,1.); gl_PointSize=max(1.,uSize*uH/900.*(.6+r2*.8)*(1.-life*.5));
  vC=c*uBright; vA=(1.-ph*ph)*smoothstep(0.,.05,life);
}`;
const DUST_FRAG = `#version 300 es
precision highp float; in vec3 vC; in float vA; out vec4 o; void main(){ vec2 q=gl_PointCoord*2.-1.; float a=smoothstep(1.,.3,length(q))*vA; if(a<.01) discard; o=vec4(vC*a,a); }`;
add({
  type: 'dustburst',
  label: 'Dust burst',
  cat: 'sim',
  inputs: 1,
  desc: 'Part of the picture blows apart into fine grains of dust that stream outwards, endlessly. Choose a band across the middle (like eyes dissolving into a cloud) or one side crumbling away.',
  frags: {
    bg: `void main(){
  vec2 uv=vUv; float m;
  if(p_mode<.5) m=exp(-pow((uv.y-(1.-p_pos))/max(p_width,.01),2.));
  else if(p_mode<1.5) m=smoothstep(p_pos-p_width,p_pos+p_width,uv.x);
  else m=smoothstep(p_pos+p_width,p_pos-p_width,uv.x);
  float holes=smoothstep(.35,.65,vnoise(uv*vec2(uAspect,1.)*60.)+m*.9-.45);
  vec3 c=T0(uv)*(1.-clamp(m*p_eat+holes*m*.5,0.,1.)); fragColor=vec4(c,1.); }`,
  },
  params: [
    S('mode', 'Breaks apart', ['A band across the middle', 'Towards the right', 'Towards the left'], 0),
    R('pos', 'Where (from the top, or from the left)', 0, 1, 0.42),
    R('width', 'Band width', 0.02, 0.5, 0.11),
    R('spread', 'How far it flies', 0.05, 1.5, 0.5),
    R('speed', 'Speed', 0, 3, 0.8),
    R('lift', 'Rise', -1, 1, 0.15),
    R('turb', 'Swirl', 0, 3, 0.8),
    R('density', 'Grains across', 80, 420, 260, 1),
    R('size', 'Grain size', 0.5, 4, 1.4),
    R('thr', 'Skip dark grains', 0, 0.6, 0.06),
    R('eat', 'Hole where it breaks', 0, 1, 0.85),
    R('bright', 'Dust brightness', 0.3, 2.5, 1.2),
  ],
  presets: [
    { n: 'Eyes to dust', p: { mode: 0, pos: 0.42, width: 0.1 } },
    { n: 'Crumble right', p: { mode: 1, pos: 0.6, width: 0.15, spread: 0.7, lift: 0.3 } },
    { n: 'Crumble left', p: { mode: 2, pos: 0.4, width: 0.15, spread: 0.7 } },
    { n: 'Cloud halo', p: { mode: 0, width: 0.2, spread: 0.9, turb: 2, size: 1 } },
  ],
  render(c) {
    const e = c.eng,
      gl = e.gl,
      P = c.P,
      out = c.out;
    c.run('bg', out);
    if (!c.ins[0]) return;
    const pm = e.program('dustburst:draw', { vert: DUST_VERT, frag: DUST_FRAG });
    if (!pm) return;
    const nx = Math.round(P.density),
      ny = Math.max(2, Math.round(nx / c.aspect));
    gl.useProgram(pm.prog);
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo);
    gl.viewport(0, 0, out.w, out.h);
    e.setUniforms(
      pm,
      {
        uGrid: [nx, ny],
        uAspect: c.aspect,
        uTime: c.t,
        uMode: P.mode,
        uPos: P.mode < 0.5 ? 1 - P.pos : P.pos,
        uWidth: P.width,
        uSpread: P.spread,
        uSpeed: P.speed,
        uSize: P.size,
        uH: out.h,
        uLift: P.lift,
        uThr: P.thr,
        uTurb: P.turb,
        uBright: P.bright,
      },
      { uPic: c.ins[0].tex },
    );
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.POINTS, 0, nx * ny);
    gl.disable(gl.BLEND);
  },
});

// ------------------------------------------------------------------ streak dissolve (Felix Rothschild)
add({
  type: 'streakdissolve',
  label: 'Streak dissolve',
  cat: 'glitch',
  inputs: 1,
  desc: 'One side of the picture breaks up into long horizontal speed lines that trail away, with gaps between them, as if the image were being scanned apart.',
  params: [
    S('dir', 'Streaks run', ['To the right', 'To the left', 'Up', 'Down'], 0),
    R('edge', 'Where it starts', 0, 1, 0.55),
    R('ragged', 'Ragged edge', 0, 0.5, 0.18),
    R('lines', 'Line count', 40, 800, 300, 1),
    R('len', 'Line length', 0, 1, 0.5),
    R('gaps', 'Gaps', 0, 1, 0.45),
    R('speed', 'Flicker speed', 0, 4, 1),
    R('bright', 'Line brightness', 0.3, 2.5, 1.2),
  ],
  presets: [
    { n: 'Scanned away', p: {} },
    { n: 'Fine hair', p: { lines: 700, gaps: 0.25, len: 0.7 } },
    { n: 'Raining down', p: { dir: 3, edge: 0.4, lines: 200 } },
  ],
  frag: `vec2 toQ(vec2 u){ int d=int(p_dir+.5); return d==0?u:d==1?vec2(1.-u.x,u.y):d==2?vec2(u.y,u.x):vec2(1.-u.y,u.x); }
vec2 back(vec2 q){ int d=int(p_dir+.5); return d==0?q:d==1?vec2(1.-q.x,q.y):d==2?vec2(q.y,q.x):vec2(q.y,1.-q.x); }
void main(){
  // work in a frame where the streaks always run along +x
  vec2 q=toQ(vUv);
  float row=floor(q.y*p_lines); float r=hash11(row*1.31); float tt=floor(uTime*p_speed*6.+r*5.);
  float e=p_edge+(vnoise(vec2(row*.05,tt*.1))-.5)*2.*p_ragged;
  vec3 c;
  if(q.x<e) c=T0(vUv);
  else {
    float lenR=p_len*(.2+.8*hash11(row*7.7+tt)); float k=(q.x-e)/max(lenR,.001);
    bool gap=hash11(row*3.3+floor(q.x*30.)+tt)<p_gaps*.5||hash11(row*9.1+tt)<p_gaps*.4;
    vec3 src=T0(back(vec2(e-.002,q.y)));
    c=gap||k>1.?vec3(0.):src*(1.-k)*p_bright*(.7+.6*hash11(row));
  }
  fragColor=vec4(c,1.);
}`,
});

// ------------------------------------------------------------------ Droste spiral (the face in rings)
add({
  type: 'droste',
  label: 'Droste rings',
  cat: 'fx',
  inputs: 1,
  desc: 'Puts the picture inside itself again and again in rings that shrink towards the middle and slowly zoom inwards forever, like a face looking into its own eye. Can twist into a spiral.',
  params: [
    R('ratio', 'Ring size step', 1.3, 6, 2.6),
    R('zoom', 'Zoom speed', -2, 2, 0.25),
    R('twist', 'Spiral twist', -1, 1, 0),
    R('x', 'Centre left / right', 0, 1, 0.5),
    R('y', 'Centre up / down', 0, 1, 0.5),
    R('fit', 'Picture size in each ring', 0.3, 1.5, 0.9),
    R('ring', 'Dark ring edges', 0, 1, 0.5),
    R('mono', 'Black and white', 0, 1, 0.8),
  ],
  presets: [
    { n: 'Into the eye', p: {} },
    { n: 'Spiral', p: { twist: 0.5, zoom: 0.4 } },
    { n: 'Tight rings', p: { ratio: 1.6, ring: 0.8 } },
  ],
  frag: `void main(){
  vec2 p=(vUv-vec2(p_x,p_y))*vec2(uAspect,1.); float r=length(p)+1e-5; float a=atan(p.y,p.x);
  float L=log(p_ratio); float lr=log(r)-uTime*p_zoom*.3+a/6.2832*p_twist*L;
  float f=fract(lr/L); float rr=exp(f*L)/p_ratio; // radius within one ring, 1/ratio..1
  vec2 q=vec2(cos(a),sin(a))*rr*.5/p_fit; vec2 uv=q/vec2(uAspect,1.)+.5;
  vec3 c=texture(uIn0,mirr(uv)).rgb; c=mix(c,vec3(luma(c)),p_mono);
  float edge=smoothstep(0.,.08,f)*smoothstep(1.,.92,f); c*=1.-p_ring*(1.-edge);
  fragColor=vec4(c,1.);
}`,
});

// ------------------------------------------------------------------ compression rot (Denis Volnov)
add({
  type: 'comprot',
  label: 'Compression rot',
  cat: 'glitch',
  inputs: 1,
  desc: 'The picture decays like an old, badly compressed video: patches go blocky and flat, colours smear between blocks, and bright red, green and blue specks crackle over it.',
  params: [
    R('block', 'Block size', 4, 48, 12, 1),
    R('rot', 'How rotten', 0, 1, 0.55),
    R('smear', 'Block smear', 0, 1, 0.5),
    R('levels', 'Colour steps', 3, 32, 10, 1),
    R('specks', 'Colour specks', 0, 1, 0.45),
    R('speed', 'Change speed', 0, 4, 1),
    R('dark', 'Murk', 0, 1, 0.3),
  ],
  presets: [
    { n: 'Old SFM video', p: {} },
    { n: 'Barely holding', p: { rot: 0.85, smear: 0.8, block: 16, specks: 0.7 } },
    { n: 'Light crackle', p: { rot: 0.25, specks: 0.3, block: 8 } },
  ],
  frag: `void main(){
  vec2 px=vUv*uRes; float t=floor(uTime*p_speed*8.);
  vec2 b=floor(px/p_block); float slow=floor(uTime*p_speed*1.5);
  float rotten=step(1.-p_rot,vnoise(b*.35+slow*.3)*.6+hash21(b+slow)*.4);
  vec3 c=T0(vUv);
  if(rotten>.5){
    // flat block colour taken from a neighbour block, so colours drift and smear
    vec2 nb=b+floor((hash22(b+t*.13)-.5)*3.*p_smear);
    vec2 cuv=(nb+.5)*p_block/uRes; vec3 bc=(T0(cuv)+T0(cuv+vec2(.3,.2)*p_block/uRes)+T0(cuv-vec2(.25,.3)*p_block/uRes))/3.;
    bc=floor(bc*p_levels+.5)/p_levels;
    vec2 f=fract(px/p_block); float ed=step(.92,max(f.x,f.y))*.25;
    c=mix(c,bc*(1.-ed),.85)*(1.-p_dark*.4);
  }
  float h=hash21(floor(px/2.)+t); if(h<p_specks*.012){ float k=hash21(floor(px/2.)+t+3.); c=k<.33?vec3(1.,.1,.15):k<.66?vec3(.1,.9,.3):vec3(.2,.3,1.); }
  fragColor=vec4(c,1.);
}`,
});

// ------------------------------------------------------------------ block bleed (Possession 1981)
add({
  type: 'blockbleed',
  label: 'Block bleed',
  cat: 'glitch',
  inputs: 1,
  desc: 'Heavy video breakdown: rows of blocks tear sideways and bleed their colour across the frame in streaks of saturated red, green and blue, flickering every few frames.',
  params: [
    R('amount', 'How broken', 0, 1, 0.55),
    R('rowh', 'Row height', 2, 60, 10, 1),
    R('blockw', 'Block width', 4, 120, 26, 1),
    R('bleed', 'Bleed length', 0, 1, 0.5),
    R('split', 'Colour split', 0, 1, 0.6),
    R('speed', 'Flicker speed', 0, 4, 1.2),
    R('sat', 'Colour boost', 0, 3, 1.6),
  ],
  presets: [
    { n: 'Possession', p: {} },
    { n: 'Fine tear', p: { rowh: 3, blockw: 10, amount: 0.4 } },
    { n: 'Meltdown', p: { amount: 0.9, bleed: 0.9, sat: 2.2 } },
  ],
  frag: `void main(){
  vec2 px=vUv*uRes; float t=floor(uTime*p_speed*10.);
  float row=floor(px.y/p_rowh); float hr=hash11(row*1.7+t);
  vec3 c=T0(vUv);
  if(hr<p_amount){
    float start=hash11(row*3.1+t)*uRes.x; float len=p_bleed*uRes.x*(.2+.8*hash11(row*5.3+t));
    if(px.x>start&&px.x<start+len){
      float bx=floor((start+floor((px.x-start)/p_blockw)*p_blockw*.25)/1.);
      vec2 suv=vec2(start/uRes.x,vUv.y); float k=(px.x-start)/max(len,1.);
      float s=p_split*.02;
      c=vec3(T0(suv+vec2(s,0.)).r,T0(suv).g,T0(suv-vec2(s,0.)).b);
      c=mix(vec3(luma(c)),c,1.+p_sat); c*=1.-k*.5;
      if(hash11(row*7.+floor(px.x/p_blockw)+t)<.3) c=c.gbr;
    }
  }
  fragColor=vec4(clamp(c,0.,1.),1.);
}`,
});

// ------------------------------------------------------------------ triangle mosaic (scan bloom screenshot)
add({
  type: 'trimosaic',
  label: 'Triangle mosaic',
  cat: 'glitch',
  inputs: 1,
  desc: 'Rebuilds the picture from square tiles, each one textured with tiny triangles in its own colour. Dark tiles drop out to black and a few loose triangles float around, like a pixel bloom scan.',
  params: [
    R('tile', 'Tile size', 0.01, 0.08, 0.03),
    R('tri', 'Triangles per tile', 1, 8, 4, 1),
    R('cut', 'Drop dark tiles', 0, 0.6, 0.12),
    R('glow', 'Tile glow', 0, 2, 0.8),
    R('loose', 'Loose triangles', 0, 1, 0.4),
    R('gridl', 'Grid lines', 0, 1, 0.35),
    R('sat', 'Colour', 0, 2, 1.1),
  ],
  presets: [
    { n: 'Scan bloom', p: {} },
    { n: 'Big tiles', p: { tile: 0.06, tri: 6 } },
    { n: 'Fine', p: { tile: 0.015, tri: 2, loose: 0.2 } },
  ],
  frag: `void main(){
  vec2 p=vUv*vec2(uAspect,1.)/p_tile; vec2 id=floor(p),f=fract(p);
  vec2 cuv=(id+.5)*p_tile/vec2(uAspect,1.); vec3 tc=T0(cuv); float l=luma(tc);
  tc=mix(vec3(l),tc,p_sat);
  vec3 c=vec3(0.);
  if(l>p_cut){
    vec2 g=f*p_tri; vec2 gi=floor(g),gf=fract(g); float up=step(gf.x,gf.y); float h=hash21(id*7.+gi+up);
    float tri=(.55+.6*h)*(up>.5?1.:.8); c=tc*tri*(.6+p_glow*.6*l);
    c*=.85+.15*step(.08,min(f.x,f.y));
  }
  // loose triangles drifting over the dark parts
  vec2 q=vUv*vec2(uAspect,1.)*28.+vec2(0.,uTime*.3); vec2 qi=floor(q),qf=fract(q)-.5; float hh=hash21(qi);
  if(hh<p_loose*.08){ float s=.25; float tr=step(abs(qf.x)*1.7+qf.y,s)*step(-s,qf.y); c=max(c,vec3(.85)*tr); }
  float gl=step(.985,max(fract(vUv.x*6.),fract(vUv.y*6.*1./uAspect)));
  c+=vec3(.25,.27,.4)*gl*p_gridl*.25;
  fragColor=vec4(c,1.);
}`,
});

// ------------------------------------------------------------------ one small box on each bright spot
// The Tracker mode of Linked 3D boxes. Each bright patch gets its own little box, and a box keeps following the same
// patch from frame to frame rather than being redrawn from scratch, so boxes glide when the patches move, fade in
// when a new one appears and fade out when one goes, instead of flickering on and off.
const MARK_COLS = ['#ff5fd2', '#7dffc2', '#ffb46a', '#7fb8ff'];
// the colour under the middle of a patch, brightened so its brightest channel is full, since a dim patch should
// still give a clearly coloured box
function patchColour(g, cx, cy) {
  const { buf, gw, gh } = g,
    x0 = Math.round(cx * gw),
    y0 = Math.round(cy * gh),
    sum = [0, 0, 0];
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const x = Math.min(gw - 1, Math.max(0, x0 + dx)),
        y = Math.min(gh - 1, Math.max(0, y0 + dy)),
        i = ((gh - 1 - y) * gw + x) * 4;
      for (let j = 0; j < 3; j++) sum[j] += buf[i + j];
    }
  const top = Math.max(...sum);
  return top > 0 ? sum.map(v => (v / top) * 255) : null;
}
function trackMarks(s, comps, asp, k, g) {
  s.marks = s.marks || [];
  s.mid = s.mid || 0;
  for (const m of s.marks) m.hit = false;
  for (const q of comps) {
    const cx = q.x + q.w / 2,
      cy = q.y + q.h / 2,
      sz = Math.max(q.w * asp, q.h);
    // the nearest box not yet claimed this frame, if it is close enough to be the same patch
    let best = null,
      bd = 0.12;
    for (const m of s.marks) {
      if (m.hit) continue;
      const d = Math.hypot((m.cx - cx) * asp, m.cy - cy);
      if (d < bd) ((bd = d), (best = m));
    }
    const rgb = g && patchColour(g, cx, cy);
    if (best) {
      best.cx += (cx - best.cx) * k;
      best.cy += (cy - best.cy) * k;
      best.sz += (sz - best.sz) * k;
      if (rgb) best.rgb = best.rgb ? best.rgb.map((v, j) => v + (rgb[j] - v) * k) : rgb;
      best.a = Math.min(1, best.a + 0.25);
      best.hit = true;
    } else s.marks.push({ cx, cy, sz, rgb, a: 0.25, hit: true, id: s.mid++ });
  }
  for (const m of s.marks) if (!m.hit) m.a -= 0.08;
  s.marks = s.marks.filter(m => m.a > 0);
}
function drawMarks(ctx, s, P, OW, OH, t) {
  if (!s.marks) return;
  const fs = Math.max(9, Math.round(OH * P.txt)),
    ang = ((P.turn + Math.sin(t * 0.5) * P.sway) * Math.PI) / 180,
    m0 = Math.max(2, OH / 360);
  ctx.font = `${fs}px ui-monospace,Menlo,Consolas,monospace`;
  ctx.textBaseline = 'alphabetic';
  ctx.lineWidth = Math.max(1, OH / 900);
  // where numbers have gone already: two patches side by side would otherwise print one number over the other
  const said = [];
  for (const m of s.marks) {
    const hex =
        P.pcol && m.rgb
          ? '#' + m.rgb.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')
          : P.mixed
            ? [P.color, ...MARK_COLS][m.id % 5]
            : P.color,
      col = a => rgba(hex, a * P.alpha * m.a),
      // small and square whatever the patch's shape, the way a tracker marks a point rather than outlines a thing
      half = Math.min(OH * 0.026, Math.max(OH * 0.01, (m.sz / 3 + P.pad) * OH)),
      x = m.cx * OW,
      y = m.cy * OH,
      D = P.depth * half * 2,
      off = [Math.sin(ang) * D, -Math.cos(ang) * D * 0.35];
    const f = [
      [x - half, y - half],
      [x + half, y - half],
      [x + half, y + half],
      [x - half, y + half],
    ];
    const b = f.map(([px, py]) => [px + off[0], py + off[1]]);
    ctx.strokeStyle = col(1);
    ctx.beginPath();
    ctx.moveTo(...f[0]);
    for (const p of f.slice(1)) ctx.lineTo(...p);
    ctx.closePath();
    ctx.stroke();
    if (D > 0.5) {
      ctx.strokeStyle = col(0.45);
      ctx.beginPath();
      ctx.moveTo(...b[0]);
      for (const p of b.slice(1)) ctx.lineTo(...p);
      ctx.closePath();
      for (let k = 0; k < 4; k++) (ctx.moveTo(...f[k]), ctx.lineTo(...b[k]));
      ctx.stroke();
    }
    ctx.fillStyle = col(1);
    ctx.fillRect(x - m0 / 2, y - m0 / 2, m0, m0);
    const tx = x - half,
      ty = y - half - fs * 0.35;
    if (P.label && !said.some(([ax, ay]) => Math.abs(ax - tx) < fs * 2.6 && Math.abs(ay - ty) < fs * 1.2)) {
      said.push([tx, ty]);
      const v = P.label === 1 ? (1 - m.cy).toFixed(2) : `${Math.round(m.sz * 100)}cm`;
      ctx.fillText(v, tx, ty);
    }
  }
}

// ------------------------------------------------------------------ linked 3D boxes (scan bloom screenshot)
// A few tall wireframe boxes stacked on the subject and joined to each other, with readout numbers at the corners.
add({
  type: 'linkboxes',
  label: 'Linked 3D boxes',
  cat: 'detect',
  costly: true,
  inputs: 1,
  desc: 'Finds the main shape and stacks a few 3D wireframe boxes on it, joined corner to corner, with small square markers and measurement numbers at the corners and an object name. Few boxes, all connected, gently turning in 3D. Or set Boxes go to One on each bright spot for a small box on every bright patch, each with its own number, like a tracker following several things at once.',
  frags: {
    main: `uniform sampler2D uOv;
vec3 glw(vec2 uv){ vec3 s=vec3(0.); for(int i=0;i<10;i++){ float a=float(i)*.628; vec4 q=texture(uOv,uv+vec2(cos(a)/uAspect,sin(a))*.003); s+=q.rgb*q.a; } return s/10.; }
void main(){ vec3 c=T0(vUv)*p_dim; vec4 ov=texture(uOv,vUv); c+=glw(vUv)*p_glow; c=mix(c,ov.rgb,ov.a); fragColor=vec4(c,1.); }`,
  },
  params: [
    R('boxes', 'Boxes', 1, 12, 3, 1),
    S('find', 'Find', ['Bright parts', 'Whatever stands out'], 1),
    R('thr', 'What counts as the shape', 0, 1, 0.22),
    R('pad', 'Box padding', 0, 0.3, 0.04),
    R('depth', 'Box depth', 0, 0.6, 0.22),
    R('turn', 'Turn', -60, 60, 14, 1, '°'),
    R('sway', 'Sway', 0, 40, 10, 1, '°'),
    R('smooth', 'Follow smoothness', 0, 0.97, 0.85),
    C('color', 'Line colour', '#c9ccf2'),
    R('alpha', 'Line opacity', 0.1, 1, 0.75),
    S('label', 'Corner numbers', ['None', 'Positions (0.352)', 'Sizes (cm)'], 1),
    T('name', 'Object name', 'OBJ · FLORA_01'),
    R('txt', 'Text size', 0.008, 0.04, 0.018, 0.001),
    R('dim', 'Picture brightness', 0, 1.2, 1),
    R('glow', 'Glow', 0, 2, 0.3),
    S('mode', 'Boxes go', ['Stacked on the main shape', 'One on each bright spot'], 0),
    B('mixed', 'Mixed colours', false),
    B('pcol', 'Colour from the picture', false),
  ],
  presets: [
    { n: 'Scan bloom', p: {} },
    { n: 'Single box', p: { boxes: 1, depth: 0.3 } },
    { n: 'Tall stack', p: { boxes: 5, depth: 0.15, sway: 18 } },
    { n: 'Tracker', p: { mode: 1, boxes: 9, find: 0, thr: 0.3, pad: 0.01, depth: 0.12, mixed: true, txt: 0.014, name: '', smooth: 0.6 } },
  ],
  render(c) {
    const s = c.state,
      P = c.P,
      asp = c.aspect;
    const spots = P.mode >= 0.5;
    const g = lumaGrid(c, spots ? 96 : 64);
    if (g) {
      // bounding box of the shape, robust to a few stray pixels
      const { L, gw, gh } = g,
        xs = [],
        ys = [];
      // the shape: bright parts, or whatever differs most from the picture's average tone; then the biggest connected piece
      let mean = 0;
      for (const v of L) mean += v;
      mean /= L.length;
      const mask = new Uint8Array(gw * gh);
      for (let y = 1; y < gh - 1; y++)
        for (let x = 1; x < gw - 1; x++) {
          const v = L[y * gw + x];
          mask[y * gw + x] = (P.find < 0.5 ? v > P.thr : Math.abs(v - mean) > P.thr * 0.8) ? 1 : 0;
        }
      const comps = components(mask, gw, gh, spots ? 2 : 6).sort((a, b) => b.n - a.n);
      if (spots) trackMarks(s, comps.slice(0, Math.round(P.boxes)), asp, 1 - P.smooth, g);
      const big = comps[0];
      if (big && !spots) {
        const tb = { x0: big.x, x1: big.x + big.w, y0: big.y, y1: big.y + big.h };
        if (!s.bb) s.bb = tb;
        const k = 1 - P.smooth;
        for (const key in tb) s.bb[key] += (tb[key] - s.bb[key]) * k;
      }
    }
    // drawn at the frame's own size, so the lines and labels are as sharp as the frame at 1440p and 4K too
    const OH = c.out.h,
      OW = Math.round(OH * asp);
    if (!s.cv) s.cv = document.createElement('canvas');
    if (s.cv.width !== OW || s.cv.height !== OH) ((s.cv.width = OW), (s.cv.height = OH));
    const ctx = s.cv.getContext('2d');
    ctx.clearRect(0, 0, OW, OH);
    if (spots) drawMarks(ctx, s, P, OW, OH, c.t);
    else if (s.bb) {
      const bb = s.bb,
        n = Math.round(P.boxes),
        pad = P.pad,
        x0 = (bb.x0 - pad / asp) * OW,
        x1 = (bb.x1 + pad / asp) * OW,
        y0 = (bb.y0 - pad) * OH,
        y1 = (bb.y1 + pad) * OH;
      const ang = ((P.turn + Math.sin(c.t * 0.5) * P.sway) * Math.PI) / 180,
        D = P.depth * (x1 - x0);
      // a box's back face is its front face shifted by the turn: cheap, stable 3D
      const off = [Math.sin(ang) * D, -Math.cos(ang) * D * 0.35];
      const fs = Math.max(9, Math.round(OH * P.txt));
      ctx.font = `${fs}px ui-monospace,Menlo,Consolas,monospace`;
      ctx.textBaseline = 'middle';
      ctx.lineWidth = Math.max(1, OH / 800);
      const col = a => rgba(P.color, a * P.alpha);
      const h = (y1 - y0) / n,
        all = [];
      for (let i = 0; i < n; i++) {
        // each box a little narrower or wider, nudged sideways, so the stack looks hand-placed
        const w = (x1 - x0) * (0.78 + 0.22 * hash(i * 3.1 + 1)),
          cx = (x0 + x1) / 2 + (hash(i * 5.7) - 0.5) * (x1 - x0) * 0.18;
        const f = [
          [cx - w / 2, y0 + i * h],
          [cx + w / 2, y0 + i * h],
          [cx + w / 2, y0 + (i + 1) * h],
          [cx - w / 2, y0 + (i + 1) * h],
        ];
        const b = f.map(([x, y]) => [x + off[0], y + off[1]]);
        all.push({ f, b });
        ctx.strokeStyle = col(1);
        ctx.beginPath();
        for (const face of [f, b]) {
          ctx.moveTo(...face[0]);
          for (const p of face.slice(1)) ctx.lineTo(...p);
          ctx.closePath();
        }
        for (let k = 0; k < 4; k++) (ctx.moveTo(...f[k]), ctx.lineTo(...b[k]));
        ctx.stroke();
      }
      // join neighbouring boxes corner to corner
      ctx.strokeStyle = col(0.6);
      ctx.beginPath();
      for (let i = 1; i < all.length; i++)
        for (const [a, bIdx] of [
          [3, 0],
          [2, 1],
        ]) {
          ctx.moveTo(...all[i - 1].f[a]);
          ctx.lineTo(...all[i].f[bIdx]);
          ctx.moveTo(...all[i - 1].b[a]);
          ctx.lineTo(...all[i].b[bIdx]);
        }
      ctx.stroke();
      // square markers and numbers
      const m = Math.max(3, OH / 260);
      ctx.fillStyle = col(1);
      all.forEach(({ f, b }, i) => {
        for (const p of [...f, ...b]) ctx.fillRect(p[0] - m / 2, p[1] - m / 2, m, m);
        if (!P.label) return;
        const ks = i === 0 ? [0, 1] : i === all.length - 1 ? [2, 3] : [1];
        for (const k of ks) {
          const p = f[k],
            v =
              P.label === 1 ? (k === 0 || k === 3 ? p[1] / OH : p[0] / OW).toFixed(3) : `${Math.round(Math.abs(f[1][0] - f[0][0]) / 4)}cm`;
          ctx.fillText(v, p[0] + m * 2, p[1] + (k < 2 ? fs * 0.7 : -fs * 0.7));
        }
      });
      if (P.name) {
        ctx.fillStyle = col(0.85);
        const mid = all[Math.floor(all.length / 2)].f;
        ctx.fillText(P.name, mid[0][0] + fs * 2, mid[0][1] + h * 0.12);
      }
    }
    s.tex = c.eng.upload(s.tex, s.cv);
    c.run('main', c.out, {}, { uOv: s.tex });
  },
  dispose(st, e) {
    if (st.tex) e.gl.deleteTexture(st.tex);
  },
});
