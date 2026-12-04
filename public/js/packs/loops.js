// Whole-chain feedback, in the spirit of TouchDesigner's Feedback TOP wrapped around a network.
// "Loop start" hands out last frame's picture from "Loop end" (matched by loop number), so everything between the two
// nodes - displace, colour, blur, contrast - is applied again and again to its own result. That is what makes liquid.
import { R, S, B, G } from '../kit.js';

export const LOOP_NODES = [];
const add = d => LOOP_NODES.push(d);

const keyOf = P => Math.max(1, Math.min(8, Math.round(P.loop)));

add({
  type: 'loopin',
  label: 'Loop start',
  cat: 'fx',
  inputs: 1,
  optionalInput: true,
  inputNames: ['new picture (optional)'],
  desc: 'Top of a feedback loop. Starts each frame from the previous frame, as returned by the Loop end with the same number. Everything you chain between the two gets applied over and over.',
  passes: ['main'],
  params: [
    R('loop', 'Loop number', 1, 8, 1, 1),
    R('inject', 'New picture in', 0, 1, 0.06, 0.005),
    S('blend', 'How new meets old', ['Mix', 'Lighten', 'Add', 'Screen'], 0),
    R('decay', 'Persistence', 0.5, 1, 0.998, 0.001),
    G('Slow drift of the old picture'),
    R('zoom', 'Zoom', 0.95, 1.05, 1, 0.0005),
    R('rotate', 'Rotate', -6, 6, 0, 0.05, '°'),
    R('x', 'Drift X', -0.01, 0.01, 0, 0.0002),
    R('y', 'Drift Y', -0.01, 0.01, 0, 0.0002),
    R('hue', 'Hue shift', -0.02, 0.02, 0, 0.0005),
    B('restart', 'Restart from the new picture'),
  ],
  presets: [
    { n: 'Liquid', p: { inject: 0.05, blend: 0, decay: 0.998, zoom: 1, rotate: 0 } },
    { n: 'Smoke trails', p: { inject: 0.4, blend: 1, decay: 0.94, zoom: 1.004, rotate: 0.3 } },
    { n: 'Burning light', p: { inject: 0.25, blend: 2, decay: 0.9, zoom: 1.006, rotate: 0.2, hue: 0.003 } },
  ],
  frag: `
uniform sampler2D uPrev; uniform float uFirst;
void main(){
  vec3 cur=uHas.x>.5?T0(vUv):vec3(0.);
  if(uFirst>.5){ fragColor=vec4(cur,1.); return; }
  vec2 uv=vUv-.5; uv.x*=uAspect; uv=rot(radians(p_rotate)*.1)*uv; uv/=p_zoom; uv.x/=uAspect; uv+=.5-vec2(p_x,p_y);
  vec3 prev=texture(uPrev,uv).rgb;
  if(abs(p_hue)>.00001){ vec3 h=rgb2hsv(max(prev,0.)); h.x=fract(h.x+p_hue); prev=hsv2rgb(h); }
  prev*=p_decay;
  vec3 col;
  if(p_blend<.5) col=mix(prev,cur,p_inject);
  else if(p_blend<1.5) col=max(prev,cur*p_inject*2.);
  else if(p_blend<2.5) col=prev+cur*p_inject;
  else col=1.-(1.-clamp(prev,0.,1.))*(1.-clamp(cur*p_inject*2.,0.,1.));
  fragColor=vec4(col,1.);
}`,
  render(c) {
    const buf = c.loops.get(keyOf(c.P));
    const blank = c.tmp('blank');
    const first = !buf || buf.w !== c.out.w || buf.h !== c.out.h || !!c.P.restart;
    c.run('main', c.out, { uFirst: first ? 1 : 0 }, { uPrev: (first ? blank : buf).tex });
  },
});

add({
  type: 'loopout',
  label: 'Loop end',
  cat: 'fx',
  inputs: 1,
  inputNames: ['end of the chain'],
  desc: 'Bottom of a feedback loop. Passes the picture on, and sends a copy back to the Loop start with the same number for the next frame.',
  passes: ['main'],
  params: [R('loop', 'Loop number', 1, 8, 1, 1)],
  frag: `void main(){ fragColor=vec4(T0(vUv),1.); }`,
  render(c) {
    const s = c.state,
      key = keyOf(c.P);
    c.run('main');
    if (s.buf && (s.buf.w !== c.out.w || s.buf.h !== c.out.h)) {
      if (c.loops.get(s.key) === s.buf) c.loops.delete(s.key);
      c.eng.free(s.buf);
      s.buf = null;
    }
    if (!s.buf) s.buf = c.eng.rt(c.out.w, c.out.h);
    if (s.key !== undefined && s.key !== key && c.loops.get(s.key) === s.buf) c.loops.delete(s.key);
    s.key = key;
    s.loops = c.loops;
    c.eng.copy(c.out, s.buf);
    c.loops.set(key, s.buf);
  },
  dispose(s, eng) {
    if (s.loops && s.loops.get(s.key) === s.buf) s.loops.delete(s.key);
    eng.free(s.buf);
    s.buf = null;
  },
});
