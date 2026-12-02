// Shared "inside the boxes" machinery for every tracker node.
// A tracker finds boxes, draws a small mask image (R,G = position inside its box, B = covered), and the shader
// then mixes three pictures: the source (what gets analysed), an "inside" picture, and an "outside" picture.
import { R, S, B, G } from './kit.js';

export const REGION_INPUTS = ['video', 'inside boxes', 'outside boxes'];

export const REGION_PARAMS = [
  G('Inside the boxes'),
  S('place', 'Inside picture', ['Same place', 'Fit to each box'], 0),
  R('izoom', 'Fit zoom', 1, 4, 1),
  S('shape', 'Box shape', ['Rectangle', 'Rounded', 'Ellipse'], 0),
  R('pad', 'Box padding', 0, 0.08, 0, 0.002),
  R('feather', 'Edge softness', 0, 0.08, 0.004, 0.001),
  B('swap', 'Swap inside / outside'),
  S('view', 'Show', ['Result', 'Box mask only'], 0),
];

export const REGION_GLSL = `
uniform sampler2D uIn2; uniform sampler2D uMk; uniform float uHasO;
float boxM(){
  float m=texture(uMk,vUv).b; float f=p_feather;
  if(f>.0004){ m*=2.; for(int i=0;i<8;i++){ float a=float(i)*.785398; m+=texture(uMk,vUv+vec2(cos(a)/uAspect,sin(a))*f).b; } m=smoothstep(.12,.88,m/10.); }
  return p_swap>.5?1.-m:m;
}
vec3 insideCol(){
  vec4 k=texture(uMk,vUv); vec2 u=p_place<.5?vUv:(vec2(k.r,1.-k.g)-.5)/p_izoom+.5;
  return uHas.y>.5?texture(uIn1,u).rgb:T0(u);
}
vec3 outsideCol(){ return uHasO>.5?texture(uIn2,vUv).rgb:T0(vUv); }
`;

// boxes: [{x,y,w,h}] in 0..1, top-left origin.
export function drawMask(c, boxes) {
  const s = c.state,
    P = c.P,
    W = 512,
    H = Math.max(64, Math.round(W / c.aspect));
  if (!s.mkcv) s.mkcv = document.createElement('canvas');
  if (s.mkcv.width !== W || s.mkcv.height !== H) {
    s.mkcv.width = W;
    s.mkcv.height = H;
  }
  const g = s.mkcv.getContext('2d');
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  const shape = P.shape | 0;
  for (const b of boxes) {
    const pad = P.pad || 0;
    const x = (b.x - pad / c.aspect) * W,
      y = (b.y - pad) * H,
      w = (b.w + (2 * pad) / c.aspect) * W,
      h = (b.h + 2 * pad) * H;
    if (w < 1 || h < 1) continue;
    g.save();
    g.beginPath();
    if (shape === 2) g.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, 7);
    else if (shape === 1 && g.roundRect) g.roundRect(x, y, w, h, Math.min(w, h) * 0.28);
    else g.rect(x, y, w, h);
    g.clip();
    const gx = g.createLinearGradient(x, 0, x + w, 0);
    gx.addColorStop(0, 'rgb(0,0,255)');
    gx.addColorStop(1, 'rgb(255,0,255)');
    g.globalCompositeOperation = 'lighten';
    g.fillStyle = gx;
    g.fillRect(x, y, w, h);
    const gy = g.createLinearGradient(0, y, 0, y + h);
    gy.addColorStop(0, 'rgb(0,0,0)');
    gy.addColorStop(1, 'rgb(0,255,0)');
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = gy;
    g.fillRect(x, y, w, h);
    g.restore();
  }
  s.mk = c.eng.upload(s.mk, s.mkcv);
}

export const regionUniforms = c => ({ uHasO: c.ins[2] ? 1 : 0 });
