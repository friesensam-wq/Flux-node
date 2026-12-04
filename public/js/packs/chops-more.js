// More signal tools, in the spirit of TouchDesigner's CHOP list: constant, pulse, beat, timer, clock, keyframe curves, spring,
// filter, slope, limit, ease, curve lookup, dynamics, merge, switch, cross fade, expression, record and null.
// Like the others they hand on a single value from 0 to 1 (see chops.js).
import { R, S, B, T, G } from '../kit.js';

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const inV = (c, i = 0) => c.ins?.[i] ?? 0;
const has = (c, i) => c.ins?.[i] !== undefined;
const smooth = t => t * t * (3 - 2 * t);
const mixv = (a, b, t) => a + (b - a) * t;
const hash = n => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const vnoise = x => {
  const i = Math.floor(x),
    f = x - i;
  return mixv(hash(i), hash(i + 1), smooth(f));
};

// ---- a small, safe formula parser (no eval, so it also works where scripts are locked down) ----
const FUNCS = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  abs: Math.abs,
  sqrt: x => Math.sqrt(Math.max(0, x)),
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  fract: x => x - Math.floor(x),
  sign: Math.sign,
  exp: Math.exp,
  log: x => Math.log(Math.max(1e-9, x)),
  sat: x => clamp(x),
  noise: vnoise,
  min: Math.min,
  max: Math.max,
  pow: Math.pow,
  step: (e, x) => (x >= e ? 1 : 0),
  clamp: (x, a, b) => clamp(x, a, b),
  mix: mixv,
  smoothstep: (a, b, x) => smooth(clamp((x - a) / (b - a || 1))),
};
const CONSTS = { pi: Math.PI, tau: Math.PI * 2 };
function compileExpr(src) {
  const tk = src.match(/\d*\.?\d+(?:e[+-]?\d+)?|[a-z_][a-z0-9_]*|<=|>=|==|!=|[-+*/%^(),<>]/gi) || [];
  let i = 0;
  const peek = () => tk[i],
    next = () => tk[i++];
  const fail = () => {
    throw new Error('bad formula');
  };
  const cmp = () => {
    let l = add();
    while (['<', '>', '<=', '>=', '==', '!='].includes(peek())) {
      const o = next(),
        r = add(),
        L = l;
      l = e =>
        ({ '<': L(e) < r(e), '>': L(e) > r(e), '<=': L(e) <= r(e), '>=': L(e) >= r(e), '==': L(e) === r(e), '!=': L(e) !== r(e) })[o]
          ? 1
          : 0;
    }
    return l;
  };
  const add = () => {
    let l = mul();
    while (peek() === '+' || peek() === '-') {
      const o = next(),
        r = mul(),
        L = l;
      l = o === '+' ? e => L(e) + r(e) : e => L(e) - r(e);
    }
    return l;
  };
  const mul = () => {
    let l = pw();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const o = next(),
        r = pw(),
        L = l;
      l =
        o === '*'
          ? e => L(e) * r(e)
          : o === '/'
            ? e => L(e) / (r(e) || 1e-9)
            : e => ((L(e) % (r(e) || 1e-9)) + (r(e) || 1e-9)) % (r(e) || 1e-9);
    }
    return l;
  };
  const pw = () => {
    const l = un();
    if (peek() === '^') {
      next();
      const r = pw();
      return e => Math.pow(l(e), r(e));
    }
    return l;
  };
  const un = () => {
    if (peek() === '-') {
      next();
      const v = un();
      return e => -v(e);
    }
    if (peek() === '+') {
      next();
      return un();
    }
    return prim();
  };
  const prim = () => {
    const t = next();
    if (t === undefined) fail();
    if (t === '(') {
      const v = cmp();
      if (next() !== ')') fail();
      return v;
    }
    if (/^[\d.]/.test(t)) {
      const n = parseFloat(t);
      return () => n;
    }
    if (/^[a-z_]/i.test(t)) {
      const name = t.toLowerCase();
      if (peek() === '(') {
        next();
        const args = [];
        if (peek() !== ')')
          for (;;) {
            args.push(cmp());
            if (peek() === ',') next();
            else break;
          }
        if (next() !== ')') fail();
        const f = FUNCS[name];
        if (!f) fail();
        return e => f(...args.map(a => a(e)));
      }
      if (name in CONSTS) return () => CONSTS[name];
      return e => e[name] ?? 0;
    }
    return fail();
  };
  const f = cmp();
  if (i < tk.length) fail();
  return f;
}

// 0..1 shaping curves
const EASES = [
  t => smooth(t),
  t => t * t * t,
  t => 1 - Math.pow(1 - t, 3),
  t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  t => 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2), // overshoot
  t => {
    // bounce
    const n = 7.5625,
      d = 2.75;
    if (t < 1 / d) return n * t * t;
    if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
    if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
    return n * (t -= 2.625 / d) * t + 0.984375;
  },
  t => (t <= 0 ? 0 : t >= 1 ? 1 : Math.pow(2, -10 * t) * Math.sin(((t * 10 - 0.75) * (2 * Math.PI)) / 3) + 1), // elastic
];

// smooth curve through evenly spaced values (Catmull-Rom), x in 0..1
const through = (vals, x, kind = 0) => {
  const n = vals.length - 1,
    f = clamp(x) * n,
    i = Math.min(n - 1, Math.floor(f)),
    t = f - i;
  if (kind === 2) return vals[Math.min(n, Math.round(f))];
  if (kind === 1) return mixv(vals[i], vals[i + 1], t);
  const p0 = vals[Math.max(0, i - 1)],
    p1 = vals[i],
    p2 = vals[i + 1],
    p3 = vals[Math.min(n, i + 2)];
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
};

const pts = (n, label, defs) => defs.map((v, i) => R('v' + i, label(i, n), 0, 1, v));

export const CHOP_MORE = [
  // ---------------------------------------------------------------- sources
  {
    type: 'constant',
    label: 'Constant',
    cat: 'chop',
    inputs: 0,
    oneSided: true,
    desc: 'A fixed value. Wire it into a Math or Merge, or use it to hold a slider where you want it. Like the Constant CHOP.',
    params: [R('value', 'Value', 0, 1, 0.5)],
    evalMod: P => P.value,
  },
  {
    type: 'clock',
    label: 'Clock',
    cat: 'chop',
    inputs: 0,
    oneSided: true,
    desc: 'Counts time. Sweeps 0 to 1 over a period you choose and starts again, or follows the time of day. Like the Time and Clock CHOPs.',
    params: [
      S(
        'mode',
        'Counts',
        ['0 → 1 over each period', 'Up and down (triangle)', 'Time of day (0 at midnight)', 'Time since start (stops at 1)'],
        0,
      ),
      R('period', 'Period', 0.5, 120, 8, 0.5, 's'),
    ],
    evalMod(P, c) {
      const m = P.mode | 0,
        ph = (c.t / P.period) % 1;
      if (m === 1) return 1 - Math.abs(1 - ph * 2);
      if (m === 2) {
        const d = new Date();
        return (d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()) / 86400;
      }
      if (m === 3) return clamp(c.t / P.period);
      return ph;
    },
  },
  {
    type: 'pulse',
    label: 'Pulse',
    cat: 'chop',
    inputs: 0,
    oneSided: true,
    desc: 'On and off, over and over. Choose how often and how long each pulse lasts. Like the Pulse CHOP.',
    params: [
      R('rate', 'Pulses per second', 0.05, 20, 1.5, 0.05, 'Hz'),
      R('width', 'How long it stays on', 0.02, 0.98, 0.2),
      R('soft', 'Soft edges', 0, 0.5, 0),
    ],
    evalMod(P, c) {
      const ph = (c.t * P.rate) % 1,
        s = P.soft * 0.5 + 1e-4;
      return clamp(Math.min(ph / s, (P.width - ph) / s + 0.0, 1)) * (ph < P.width ? 1 : 0);
    },
  },
  {
    type: 'beat',
    label: 'Beat',
    cat: 'chop',
    inputs: 0,
    oneSided: true,
    desc: 'A steady beat at your tempo. Output a short pulse on every beat, a ramp that restarts each beat, or a counter across a bar. Like the Beat CHOP.',
    params: [
      R('bpm', 'Tempo', 30, 240, 120, 1, 'bpm'),
      S(
        'out',
        'Output',
        ['Pulse on each beat', 'Ramp across each beat', 'Counts the beats in a bar', 'Pulse on the first beat of a bar'],
        0,
      ),
      R('bar', 'Beats in a bar', 2, 8, 4, 1),
      R('len', 'Pulse length', 0.02, 0.9, 0.25),
    ],
    evalMod(P, c) {
      const beats = (c.t * P.bpm) / 60,
        ph = beats % 1,
        k = Math.max(2, P.bar | 0),
        m = P.out | 0;
      if (m === 1) return ph;
      if (m === 2) return (Math.floor(beats) % k) / (k - 1);
      if (m === 3) return Math.floor(beats) % k === 0 ? Math.max(0, 1 - ph / P.len) : 0;
      return Math.max(0, 1 - ph / P.len);
    },
  },
  {
    type: 'timer',
    label: 'Timer',
    cat: 'chop',
    inputs: 1,
    inputNames: ['start on hit (optional)'],
    oneSided: true,
    desc: 'Counts from 0 to 1 over a length of time. Runs on its own, or starts over each time the signal wired in hits. Like the Timer CHOP.',
    params: [
      R('dur', 'Takes', 0.1, 60, 4, 0.1, 's'),
      S('after', 'When it gets to 1', ['Starts again', 'Stays at 1', 'Goes back down and up'], 0),
      R('thr', 'Starts when the input passes', 0, 1, 0.5),
    ],
    evalMod(P, c) {
      const st = c.state;
      if (st.t0 === undefined) st.t0 = c.t;
      if (has(c, 0)) {
        const x = inV(c),
          up = st.up ? x > P.thr - 0.04 : x > P.thr;
        if (up && !st.up) st.t0 = c.t;
        st.up = up;
      }
      const p = (c.t - st.t0) / P.dur,
        m = P.after | 0;
      if (m === 1) return clamp(p);
      if (m === 2) return 1 - Math.abs(1 - (p % 2));
      return p % 1;
    },
  },
  {
    type: 'keyframe',
    label: 'Keyframes',
    cat: 'chop',
    inputs: 0,
    oneSided: true,
    desc: 'Draw a value over time with six points, then play it back and loop it. Smooth curves, straight lines or steps. The simple version of TouchDesigner’s Keyframe CHOP and Channel Editor.',
    presets: [
      { n: 'Swell and fall', p: { v0: 0, v1: 0.45, v2: 1, v3: 0.8, v4: 0.3, v5: 0 } },
      { n: 'Slow in, fast out', p: { v0: 0, v1: 0.02, v2: 0.1, v3: 0.35, v4: 0.8, v5: 1 } },
      { n: 'Pulses', p: { v0: 0, v1: 1, v2: 0, v3: 1, v4: 0, v5: 1, kind: 2 } },
      { n: 'Ramp', p: { v0: 0, v1: 0.2, v2: 0.4, v3: 0.6, v4: 0.8, v5: 1, kind: 1 } },
    ],
    params: [
      R('dur', 'Whole curve takes', 0.5, 120, 10, 0.5, 's'),
      S('loop', 'At the end', ['Loop', 'Stay at the end', 'Go back and forth'], 0),
      S('kind', 'Between points', ['Smooth curve', 'Straight lines', 'Steps'], 0),
      ...pts(6, (i, n) => `Point ${i + 1} (${Math.round((i / (n - 1)) * 100)}% of the way)`, [0, 0.45, 1, 0.8, 0.3, 0]),
    ],
    evalMod(P, c) {
      const p = c.t / P.dur,
        l = P.loop | 0;
      const x = l === 1 ? clamp(p) : l === 2 ? 1 - Math.abs(1 - (p % 2)) : p % 1;
      return clamp(through([P.v0, P.v1, P.v2, P.v3, P.v4, P.v5], x, P.kind | 0));
    },
  },

  // ---------------------------------------------------------------- tools
  {
    type: 'nullsig',
    label: 'Null',
    cat: 'chop',
    inputs: 1,
    oneSided: true,
    desc: 'Does nothing: hands the signal on untouched. A tidy anchor to wire several things from. Like the Null CHOP.',
    params: [],
    evalMod: (P, c) => inV(c),
  },
  {
    type: 'slopesig',
    label: 'Slope',
    cat: 'chop',
    inputs: 1,
    oneSided: true,
    desc: 'How fast the signal is changing: rising gives more, falling gives less (or the amount of change either way). Catches the moment of a hit. Like the Slope CHOP.',
    params: [
      R('gain', 'Gain', 0.1, 20, 2),
      S('mode', 'Output', ['Up for rising, down for falling (0.5 = steady)', 'How much it is changing either way', 'Only while rising'], 1),
      R('smooth', 'Smooth the result', 0, 1, 0.05, 0.01, 's'),
    ],
    evalMod(P, c) {
      const st = c.state,
        x = inV(c),
        dt = Math.max(1e-3, c.dt || 0.016);
      const d = st.x === undefined ? 0 : ((x - st.x) / dt) * 0.1 * P.gain;
      st.x = x;
      const m = P.mode | 0,
        raw = m === 0 ? 0.5 + d : m === 1 ? Math.abs(d) : Math.max(0, d);
      st.v = st.v === undefined ? raw : st.v + (raw - st.v) * (P.smooth <= 0 ? 1 : 1 - Math.exp(-dt / P.smooth));
      return clamp(st.v);
    },
  },
  {
    type: 'limitsig',
    label: 'Limit',
    cat: 'chop',
    inputs: 1,
    oneSided: true,
    desc: 'Keeps the signal inside a range: cut it off, wrap it round, bounce it back, or snap it to steps. Like the Limit CHOP.',
    params: [
      S('mode', 'Method', ['Clamp', 'Wrap round', 'Bounce back', 'Snap to steps'], 0),
      R('min', 'Lowest', 0, 1, 0.2),
      R('max', 'Highest', 0, 1, 0.8),
      R('steps', 'Steps', 2, 24, 5, 1),
    ],
    evalMod(P, c) {
      const x = inV(c),
        lo = P.min,
        hi = Math.max(P.max, lo + 0.01),
        w = hi - lo,
        m = P.mode | 0;
      if (m === 1) return lo + ((((x - lo) % w) + w) % w);
      if (m === 2) return lo + w * (1 - Math.abs(1 - (((((x - lo) / w) % 2) + 2) % 2)));
      if (m === 3) return lo + (w * Math.round(clamp((x - lo) / w) * (P.steps - 1))) / (P.steps - 1);
      return clamp(x, lo, hi);
    },
  },
  {
    type: 'easesig',
    label: 'Ease (S curve)',
    cat: 'chop',
    inputs: 1,
    oneSided: true,
    desc: 'Reshapes a 0 to 1 signal so it eases in and out, overshoots, bounces or springs. Like the S Curve and Function CHOPs.',
    params: [
      S('shape', 'Shape', ['Smooth S', 'Slow start', 'Slow finish', 'Sharp S', 'Overshoot', 'Bounce', 'Elastic'], 0),
      R('amt', 'How much', 0, 1, 1),
    ],
    evalMod(P, c) {
      const x = clamp(inV(c));
      return mixv(x, EASES[P.shape | 0](x), P.amt);
    },
  },
  {
    type: 'spring',
    label: 'Spring',
    cat: 'chop',
    inputs: 1,
    oneSided: true,
    desc: 'The value is pulled towards the signal on a spring: it overshoots and wobbles before it settles. Use it to give hits some weight. Like the Spring CHOP.',
    params: [
      R('stiff', 'Stiffness', 1, 200, 60, 1),
      R('damp', 'Wobble (low) or calm (high)', 0.5, 30, 6, 0.5),
      R('mass', 'Weight', 0.2, 5, 1, 0.1),
    ],
    evalMod(P, c) {
      const st = c.state,
        x = inV(c);
      if (st.p === undefined) ((st.p = x), (st.v = 0));
      let dt = Math.min(0.05, c.dt || 0.016);
      const n = Math.ceil(dt / 0.008);
      for (let i = 0; i < n; i++) {
        const h = dt / n;
        st.v += ((P.stiff * (x - st.p) - P.damp * st.v) / P.mass) * h;
        st.p += st.v * h;
      }
      return clamp(st.p, -0.25, 1.25);
    },
  },
  {
    type: 'filtersig',
    label: 'Filter',
    cat: 'chop',
    inputs: 1,
    oneSided: true,
    desc: 'Cleans up a jittery signal. Average over a short time, take the middle value (ignores spikes), or follow the peaks and let go slowly. Like the Filter CHOP.',
    params: [
      S('mode', 'Method', ['Average', 'Median (ignores spikes)', 'Follow the peaks'], 0),
      R('win', 'Time window', 0.02, 3, 0.25, 0.01, 's'),
      R('release', 'Let go over', 0.05, 5, 0.6, 0.05, 's'),
    ],
    evalMod(P, c) {
      const st = c.state,
        x = inV(c),
        m = P.mode | 0;
      if (m === 2) {
        if (st.p === undefined) st.p = x;
        st.p = x > st.p ? x : st.p + (x - st.p) * (1 - Math.exp(-(c.dt || 0.016) / P.release));
        return st.p;
      }
      st.b = st.b || [];
      st.b.push([c.t, x]);
      while (st.b.length > 2 && st.b[0][0] < c.t - P.win) st.b.shift();
      if (st.b.length > 300) st.b.splice(0, st.b.length - 300);
      if (m === 1) {
        const s = st.b.map(q => q[1]).sort((a, b) => a - b);
        return s[s.length >> 1];
      }
      return st.b.reduce((a, q) => a + q[1], 0) / st.b.length;
    },
  },
  {
    type: 'curvesig',
    label: 'Curve lookup',
    cat: 'chop',
    inputs: 1,
    oneSided: true,
    desc: 'Redraws the signal through your own curve: the five points set what comes out when the signal is at 0, 25, 50, 75 and 100 percent. Like the Lookup and Inverse Curve CHOPs.',
    presets: [
      { n: 'S curve', p: { v0: 0, v1: 0.12, v2: 0.5, v3: 0.88, v4: 1 } },
      { n: 'Only the loud bits', p: { v0: 0, v1: 0, v2: 0.05, v3: 0.5, v4: 1 } },
      { n: 'Flip it', p: { v0: 1, v1: 0.75, v2: 0.5, v3: 0.25, v4: 0 } },
      { n: 'Bump in the middle', p: { v0: 0, v1: 0.6, v2: 1, v3: 0.6, v4: 0 } },
    ],
    params: [
      S('kind', 'Between points', ['Smooth curve', 'Straight lines', 'Steps'], 0),
      ...pts(5, i => `When it is at ${i * 25}%`, [0, 0.25, 0.5, 0.75, 1]),
    ],
    evalMod: (P, c) => clamp(through([P.v0, P.v1, P.v2, P.v3, P.v4], clamp(inV(c)), P.kind | 0)),
  },
  {
    type: 'dynamics',
    label: 'Dynamics',
    cat: 'chop',
    inputs: 1,
    oneSided: true,
    desc: 'Gate, squash or stretch a signal, like an audio compressor. Cut out the quiet noise, tame the peaks, or exaggerate the differences. Like the Audio Dynamics CHOP.',
    params: [
      S('mode', 'Do', ['Gate (silence below the level)', 'Compress (squash above the level)', 'Expand (push away from the level)'], 0),
      R('thr', 'Level', 0, 1, 0.3),
      R('ratio', 'Strength', 1, 12, 4, 0.1),
      R('make', 'Make up gain', 0.5, 3, 1, 0.05),
    ],
    evalMod(P, c) {
      const x = inV(c),
        m = P.mode | 0;
      let y = x;
      if (m === 0) y = x < P.thr ? 0 : x;
      else if (m === 1) y = x > P.thr ? P.thr + (x - P.thr) / P.ratio : x;
      else y = P.thr + (x - P.thr) * Math.min(P.ratio, 1 + (P.ratio - 1) * 0.5);
      return clamp(y * P.make);
    },
  },
  {
    type: 'mergesig',
    label: 'Merge',
    cat: 'chop',
    inputs: 4,
    inputNames: ['1', '2', '3', '4'],
    oneSided: true,
    desc: 'Combines up to four signals into one: add, average, keep the highest or lowest, multiply, or the spread between them. Like the Merge and Composite CHOPs.',
    params: [
      S(
        'mode',
        'Combine by',
        ['Adding', 'Averaging', 'Keeping the highest', 'Keeping the lowest', 'Multiplying', 'Difference between highest and lowest'],
        1,
      ),
    ],
    evalMod(P, c) {
      const v = [0, 1, 2, 3].filter(i => has(c, i)).map(i => inV(c, i));
      if (!v.length) return 0;
      const m = P.mode | 0;
      if (m === 0) return clamp(v.reduce((a, b) => a + b, 0));
      if (m === 2) return Math.max(...v);
      if (m === 3) return Math.min(...v);
      if (m === 4) return v.reduce((a, b) => a * b, 1);
      if (m === 5) return Math.max(...v) - Math.min(...v);
      return v.reduce((a, b) => a + b, 0) / v.length;
    },
  },
  {
    type: 'switchsig',
    label: 'Switch (signal)',
    cat: 'chop',
    inputs: 4,
    inputNames: ['0', '1', '2', '3'],
    oneSided: true,
    desc: 'Chooses one of up to four signals. Wire a Count or a Timer into Pick to step between them. Like the Switch CHOP.',
    params: [R('pick', 'Pick', 0, 3, 0, 1), R('glide', 'Glide between them', 0, 2, 0, 0.05, 's')],
    evalMod(P, c) {
      const st = c.state;
      let k = clamp(Math.round(P.pick), 0, 3);
      if (!has(c, k)) k = [0, 1, 2, 3].find(i => has(c, i)) ?? 0;
      const x = inV(c, k);
      if (st.v === undefined || P.glide <= 0) st.v = x;
      else st.v += (x - st.v) * (1 - Math.exp(-(c.dt || 0.016) / (P.glide / 3)));
      return st.v;
    },
  },
  {
    type: 'crosssig',
    label: 'Cross fade (signal)',
    cat: 'chop',
    inputs: 2,
    inputNames: ['from', 'to'],
    oneSided: true,
    desc: 'Fades from one signal to another. Like the Cross CHOP.',
    params: [R('amount', 'Progress', 0, 1, 0.5)],
    evalMod: (P, c) => mixv(inV(c, 0), inV(c, 1), P.amount),
  },
  {
    type: 'expression',
    label: 'Formula',
    cat: 'chop',
    inputs: 2,
    inputNames: ['a', 'b'],
    oneSided: true,
    desc: 'Type your own formula. a and b are the two signals coming in, t is the time in seconds. Try: a*0.5+0.5*sin(t*3), or max(a,b)^2, or noise(t*2). Functions: sin cos tan abs sqrt floor ceil round fract sign exp log sat noise min max pow step clamp mix smoothstep. Like the Expression CHOP.',
    params: [T('f', 'Formula', 'a*0.5+0.5*sin(t*3)', 1)],
    evalMod(P, c) {
      const st = c.state;
      const src = String(P.f ?? '');
      if (st.src !== src) {
        st.src = src;
        try {
          st.fn = compileExpr(src);
        } catch (e) {
          st.fn = null;
        }
      }
      if (!st.fn) return 0;
      const r = st.fn({ a: inV(c, 0), b: inV(c, 1), t: c.t, dt: c.dt || 0 });
      return Number.isFinite(r) ? clamp(r, -1, 2) : 0;
    },
  },
  {
    type: 'recordsig',
    label: 'Record and loop',
    cat: 'chop',
    inputs: 1,
    oneSided: true,
    desc: 'Records the signal while Record is on, then plays the recording back in a loop. Perform a move once (or a wave of your hand on the touch pad) and let it repeat. Like the Record CHOP.',
    params: [B('rec', 'Record'), R('max', 'Longest recording', 1, 30, 10, 1, 's'), R('speed', 'Playback speed', 0.25, 4, 1, 0.05)],
    evalMod(P, c) {
      const st = c.state,
        x = inV(c);
      if (P.rec) {
        if (!st.on) ((st.on = true), (st.buf = []), (st.t0 = c.t));
        const t = c.t - st.t0;
        if (t <= P.max) st.buf.push([t, x]);
        st.len = Math.min(t, P.max);
        st.play0 = c.t;
        return x;
      }
      st.on = false;
      if (!st.buf || st.buf.length < 2) return x;
      const len = Math.max(0.05, st.buf[st.buf.length - 1][0]),
        tt = ((((c.t - (st.play0 ?? c.t)) * P.speed) % len) + len) % len;
      let i = 0;
      while (i < st.buf.length - 2 && st.buf[i + 1][0] < tt) i++;
      const a = st.buf[i],
        b = st.buf[i + 1];
      return mixv(a[1], b[1], clamp((tt - a[0]) / Math.max(1e-4, b[0] - a[0])));
    },
  },
];
