// Particle code: your own code on every particle, like TouchDesigner's GLSL POP. It runs on the graphics chip, so
// thousands of particles cost no more than a few. The code is live: a mistake never stops the particles, the last
// version that worked keeps running while the editor points at the line.
import { CODE, hexRGB } from '../kit.js';
import { AFFECT_PARAMS, inStream, opFrag, runOp } from '../pops/core.js';
import { popDef } from '../pops/common.js';
import { parseErrors, parseUniforms, shaderStatus } from './shader-code.js';

const DEFAULT = `// Particle code: runs for every particle, every frame, live as you type.
// Change any of these:
//   pos   where it is (x, y, z; the picture is -1 to 1 up and down)
//   vel   which way it is going, and how fast
//   col   its colour (r, g, b, a)      size  how big it is
// Read these: id, seed (0..1, different for each), age, life, time, dt
// Helpers: noise3(p) gives a drifting direction, picture(pos) the colour of
// the picture plugged in at that place.
// Each uniform becomes a slider:  uniform float name; // min, max, start

uniform float swirl;  // -6, 6, 2.5
uniform float pull;   // 0, 6, 1.6
uniform float ripple; // 0, 1, 0.35

void particle() {
  float r = length(pos.xy) + 0.05;
  vel += vec3(-pos.y, pos.x, 0.) / r * swirl * dt;
  vel -= pos * pull * dt;
  vel.z += sin(r * 9. - time * 4.) * ripple * dt * 6.;
  vel *= 1. - 0.6 * dt;
  col.rgb = mix(col.rgb, 0.5 + 0.5 * cos(vec3(0., 2., 4.) + r * 5. - time), 0.05);
}
`;
export const POP_TEMPLATES = [
  { n: 'Whirlpool', code: DEFAULT },
  {
    n: 'Follow the picture',
    code: `// Particles take the picture's colour, and slow down where it is bright.
uniform float drift; // 0, 3, 0.8
uniform float stick; // 0, 12, 6

void particle() {
  vec3 c = picture(pos);
  float l = dot(c, vec3(.3, .6, .1));
  vel += noise3(pos * 2. + time * .3) * drift * dt * 4.;
  vel *= 1. - clamp(l * stick * dt, 0., .9);
  col.rgb = c;
  size = .5 + l * 2.;
}
`,
  },
  {
    n: 'Heartbeat',
    code: `// Every beat pushes the particles out, then they fall back in.
uniform float rate;  // 0.2, 4, 1.2  "Beats per second"
uniform float punch; // 0, 20, 8

void particle() {
  float beat = pow(1. - fract(time * rate), 8.);
  vel += normalize(pos + 1e-4) * beat * punch * dt;
  vel -= pos * 3. * dt;
  vel *= 1. - 1.5 * dt;
  size = 1. + beat * 2.;
}
`,
  },
  {
    n: 'Snap to a grid',
    code: `// Pulls each particle to the nearest corner of a 3D grid.
uniform float cells; // 1, 16, 6  "Grid lines"
uniform float snap;  // 0, 20, 8  "How firmly"

void particle() {
  vec3 to = (floor(pos * cells) + .5) / cells;
  vel += (to - pos) * snap * 10. * dt;
  vel *= 1. - clamp(6. * dt, 0., .9);
}
`,
  },
];
const LIB = `
vec3 pos, vel; vec4 col; float size, age, life, id, seed, time, dt;
uniform float uPic;
vec3 noise3(vec3 p){ return nvec(p); }
vec3 picture(vec3 p){ return uPic>.5? texture(uIn1, vec2(p.x/uAspect*.5+.5,p.y*.5+.5)).rgb : vec3(.5); }
`;
const WRAP = `
void op(inout Pt q){
  pos=q.p; vel=q.v; col=q.c; size=q.a.w>0.?q.a.w:1.; age=q.age; life=q.life; id=q.id; seed=q.seed; time=uTime; dt=uDt;
  particle();
  // a sum gone wrong (dividing by nothing) leaves the particle as it was
  if(any(isnan(pos))||any(isnan(vel))||any(isinf(pos))||any(isinf(vel))) return;
  float k=clamp(q.k,0.,1.);
  q.p=mix(q.p,clamp(pos,-50.,50.),k); q.v=mix(q.v,clamp(vel,-60.,60.),k); q.c=mix(q.c,clamp(col,0.,16.),k); q.a.w=mix(q.a.w>0.?q.a.w:1.,clamp(size,.001,60.),k);
}`;
const hash = s => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36) + s.length.toString(36);
};
const AFFECT = { params: AFFECT_PARAMS() };
const MARK = '//#code';

export const POPCODE_NODES = [
  popDef({
    type: 'popcode',
    label: 'Particle code',
    cat: 'popforce',
    inputs: 2,
    inputNames: ['particles', 'picture (optional)'],
    desc: 'Write your own rules for the particles: a few lines of code that run on every one of them, live. Each uniform you declare becomes a slider that signals can move. Pick a ready-made one from the list to start from. Like a GLSL POP.',
    dynAfter: 'code',
    templates: POP_TEMPLATES,
    codeInfo: { ok: () => 'Working. Running on every particle.' },
    params: [CODE('code', 'Code', DEFAULT), ...AFFECT_PARAMS()],
    dynParams: n => parseUniforms(n.params?.code ?? DEFAULT),
    step(c) {
      const st = c.state,
        code = String(c.P.code ?? DEFAULT),
        s = inStream(c, 0);
      if (st.code !== code) {
        st.code = code;
        const frag = opFrag(AFFECT, MARK + '\n' + code + '\n' + WRAP, LIB),
          key = 'code:' + hash(code),
          r = c.eng.tryProgram('pop:op:' + key, frag);
        if (r.ok) {
          if (st.good && st.good.key !== key) c.eng.dropProgram('pop:op:' + st.good.key);
          st.good = { key, frag, code };
        } else c.eng.dropProgram('pop:op:' + key);
        const old = shaderStatus.get(c.node);
        shaderStatus.set(c.node, {
          ok: r.ok,
          errors: r.ok ? [] : parseErrors(r.log, frag.slice(0, frag.indexOf(MARK)).split('\n').length, code.split('\n').length),
          ver: (old?.ver || 0) + 1,
          running: !!st.good,
        });
      }
      if (!st.good) return s;
      return runOp(
        c,
        {
          ...st.good,
          def: AFFECT,
          uniforms: () => {
            const U = { uPic: c.ins[1]?.tex && !c.ins[1].pop ? 1 : 0 };
            for (const p of parseUniforms(st.good.code)) {
              const v = c.P[p.k] ?? p.v;
              U[p.u] = p.t === 'color' ? hexRGB(v) : p.t === 'bool' ? (v ? 1 : 0) : +v;
            }
            return U;
          },
          samplers: () => (c.ins[1]?.tex && !c.ins[1].pop ? { uIn1: c.ins[1].tex } : {}),
        },
        s,
      );
    },
  }),
];
