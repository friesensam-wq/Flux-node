// Signal nodes: they output a single 0..1 value you can wire into any slider.
import { R, S, B, T } from './kit.js';

const smoothstate = (st, v, a) => {
  st.v = st.v === undefined ? v : st.v + (v - st.v) * a;
  return st.v;
};

export const MOD_NODES = [
  {
    type: 'lfo',
    label: 'LFO wave',
    cat: 'mod',
    inputs: 0,
    desc: 'A repeating wave. The simplest way to make something breathe.',
    params: [
      S('shape', 'Shape', ['Sine', 'Triangle', 'Saw', 'Square', 'Pulse'], 0),
      R('rate', 'Rate', 0.02, 8, 0.4, 0.01, 'Hz'),
      R('phase', 'Phase', 0, 1, 0),
      R('width', 'Pulse width', 0.05, 0.95, 0.5),
    ],
    evalMod(P, c) {
      const x = (c.t * P.rate + P.phase) % 1;
      const s = P.shape | 0;
      if (s === 0) return 0.5 + 0.5 * Math.sin(x * Math.PI * 2);
      if (s === 1) return 1 - Math.abs(x * 2 - 1);
      if (s === 2) return x;
      if (s === 3) return x < 0.5 ? 1 : 0;
      return x < P.width ? 1 : 0;
    },
  },
  {
    type: 'wander',
    label: 'Wander',
    cat: 'mod',
    inputs: 0,
    desc: 'Smooth random drift that never repeats.',
    params: [R('rate', 'Speed', 0.05, 4, 0.5), R('detail', 'Wobble', 0, 1, 0.3)],
    evalMod(P, c) {
      const t = c.t * P.rate;
      const n = v => {
        const x = Math.sin(v * 12.9898 + c.node.id * 78.233) * 43758.5453;
        return x - Math.floor(x);
      };
      const sm = (a, b, f) => a + (b - a) * (f * f * (3 - 2 * f));
      const i = Math.floor(t),
        f = t - i;
      const base = sm(n(i), n(i + 1), f);
      const t2 = t * 3.1,
        j = Math.floor(t2);
      return base * (1 - P.detail * 0.5) + sm(n(j + 40), n(j + 41), t2 - j) * P.detail * 0.5;
    },
  },
  {
    type: 'steps',
    label: 'Random steps',
    cat: 'mod',
    inputs: 0,
    desc: 'Jumps to a new random value on every tick.',
    params: [R('rate', 'Ticks per second', 0.2, 16, 3), R('glide', 'Glide', 0, 1, 0)],
    evalMod(P, c) {
      const st = c.state;
      const k = Math.floor(c.t * P.rate);
      if (st.k !== k) {
        st.k = k;
        st.target = Math.random();
      }
      return smoothstate(st, st.target, 1 - P.glide * 0.95);
    },
  },
  {
    type: 'knob',
    label: 'Knob',
    cat: 'mod',
    inputs: 0,
    desc: 'A manual slider you can wire to many controls at once.',
    params: [R('value', 'Value', 0, 1, 0.5)],
    evalMod(P) {
      return P.value;
    },
  },
  {
    type: 'audio',
    label: 'Audio (all-in-one)',
    cat: 'mod',
    inputs: 0,
    desc: 'Loudness, bass, mids, highs or beats in one node. Works with a demo beat, your microphone or an audio file of your own. For TouchDesigner-style control, chain Audio in → Audio spectrum → Trigger or Lag instead.',
    params: [
      S('src', 'Source', ['Demo beat', 'Microphone', 'My audio file'], 0),
      S('band', 'Band', ['Level', 'Bass', 'Mids', 'Highs', 'Beat'], 1),
      R('gain', 'Gain', 0.2, 4, 1.2),
      R('smooth', 'Smoothing', 0, 0.95, 0.5),
    ],
    actions: [
      { id: 'mic', label: 'Enable microphone' },
      { id: 'loadsong', label: 'Load an audio file…' },
    ],
    evalMod(P, c) {
      const inp = c.app.inputs,
        a = (P.src | 0) === 2 ? inp.levelsOf(inp.audioFrame('song', c.t, c.node.id), c.t) : inp.audio(P.src > 0.5, c.t);
      const band = ['level', 'bass', 'mid', 'high', 'beat'][P.band | 0];
      const v = Math.min(1, (a[band] || 0) * P.gain);
      return smoothstate(c.state, v, 1 - P.smooth);
    },
  },
  {
    type: 'mouse',
    label: 'Pointer',
    cat: 'mod',
    inputs: 0,
    desc: 'Follows your mouse or finger over the output preview.',
    params: [S('axis', 'Axis', ['X', 'Y', 'Speed'], 0), R('smooth', 'Smoothing', 0, 0.95, 0.6)],
    evalMod(P, c) {
      const m = c.app.inputs.pointer;
      const v = P.axis < 0.5 ? m.x : P.axis < 1.5 ? 1 - m.y : Math.min(1, m.speed * 4);
      return smoothstate(c.state, v, 1 - P.smooth);
    },
  },
  {
    type: 'hand',
    label: 'Hand tracker',
    cat: 'mod',
    inputs: 0,
    desc: 'Reads your hand through the camera: position, pinch and spread. Runs on-device.',
    params: [S('ch', 'Channel', ['Hand X', 'Hand Y', 'Pinch', 'Spread'], 0), R('smooth', 'Smoothing', 0, 0.95, 0.55)],
    actions: [{ id: 'hand', label: 'Start hand tracking' }],
    evalMod(P, c) {
      const h = c.app.inputs.hand;
      const v = [h.x, h.y, h.pinch, h.spread][P.ch | 0];
      return smoothstate(c.state, v, 1 - P.smooth);
    },
  },

  {
    type: 'noisesig',
    label: 'Smooth noise',
    cat: 'mod',
    inputs: 0,
    desc: 'Layered organic noise that drifts without repeating, richer than Wander.',
    params: [
      R('rate', 'Speed', 0.05, 6, 0.6),
      R('oct', 'Layers', 1, 4, 3, 1),
      R('gain', 'Contrast', 0.5, 3, 1.4),
      R('seed', 'Seed', 0, 50, 0, 1),
    ],
    evalMod(P, c) {
      const h = v => {
        const x = Math.sin(v * 127.1 + (P.seed + c.node.id) * 311.7) * 43758.5453;
        return x - Math.floor(x);
      };
      const n1 = x => {
        const i = Math.floor(x),
          f = x - i,
          u = f * f * (3 - 2 * f);
        return h(i) * (1 - u) + h(i + 1) * u;
      };
      let v = 0,
        a = 0.5,
        f = 1,
        tot = 0;
      for (let o = 0; o < (P.oct | 0); o++) {
        v += n1(c.t * P.rate * f + o * 17.3) * a;
        tot += a;
        a *= 0.5;
        f *= 2.1;
      }
      v = v / tot;
      return Math.max(0, Math.min(1, (v - 0.5) * P.gain + 0.5));
    },
  },
  {
    type: 'sequencer',
    label: 'Step sequencer',
    cat: 'mod',
    inputs: 0,
    desc: 'A looping pattern of up to 16 steps. Tap the pattern box to type values from 0 to 9.',
    params: [
      R('rate', 'Steps per second', 0.5, 16, 4),
      R('steps', 'Length', 2, 16, 8, 1),
      T('pat', 'Pattern (digits 0-9)', '9 0 5 0 9 3 0 6'),
      R('glide', 'Glide', 0, 1, 0.1),
    ],
    evalMod(P, c) {
      const arr = String(P.pat || '')
        .replace(/[^0-9]/g, '')
        .split('')
        .map(Number);
      if (!arr.length) return 0;
      const n = Math.min(P.steps | 0, arr.length);
      const k = Math.floor(c.t * P.rate) % n;
      return smoothstate(c.state, arr[k] / 9, 1 - P.glide * 0.9);
    },
  },
  {
    type: 'bounce',
    label: 'Bouncing ball',
    cat: 'mod',
    inputs: 0,
    desc: 'Falls and bounces with gravity and loses energy, then gets kicked again. Good for impact hits.',
    params: [
      R('period', 'Seconds per drop', 0.4, 6, 1.6),
      R('damp', 'Bounciness', 0.2, 0.95, 0.68),
      R('shape', 'Hit sharpness', 1, 4, 1.6),
    ],
    evalMod(P, c) {
      let pos;
      let seg = 1 - P.damp,
        amp = 1;
      pos = (c.t % P.period) / P.period;
      while (pos > seg) {
        pos -= seg;
        seg *= P.damp;
        amp *= P.damp;
        if (seg < 0.004) return 0;
      }
      const u = pos / seg;
      return Math.pow(Math.max(0, 1 - Math.pow(2 * u - 1, 2)), 1 / P.shape) * amp;
    },
  },
  {
    type: 'heartbeat',
    label: 'Heartbeat',
    cat: 'mod',
    inputs: 0,
    desc: 'A double thump like a pulse. Wire it to glow, scale or brightness.',
    params: [R('bpm', 'Beats per minute', 30, 200, 72, 1), R('thump', 'Second thump', 0, 1, 0.6), R('tight', 'Sharpness', 1, 6, 3)],
    evalMod(P, c) {
      const x = ((c.t * P.bpm) / 60) % 1;
      const b = (t0, w) => Math.exp(-Math.pow((x - t0) / w, 2));
      return Math.min(1, b(0.08, (0.035 / P.tight) * 3) + P.thump * b(0.26, (0.045 / P.tight) * 3));
    },
  },
  {
    type: 'chaos',
    label: 'Chaos (Lorenz)',
    cat: 'mod',
    inputs: 0,
    desc: 'Follows the Lorenz attractor: never repeats, but swings in a familiar butterfly pattern.',
    params: [S('axis', 'Axis', ['X', 'Y', 'Z'], 0), R('speed', 'Speed', 0.1, 3, 1), R('smooth', 'Smoothing', 0, 0.9, 0.3)],
    evalMod(P, c) {
      const st = c.state;
      if (!st.p) st.p = [1, 1, 1];
      const dt = 0.008 * P.speed;
      for (let i = 0; i < 4; i++) {
        const [x, y, z] = st.p;
        st.p = [x + 10 * (y - x) * dt, y + (x * (28 - z) - y) * dt, z + (x * y - (8 / 3) * z) * dt];
      }
      const ax = P.axis | 0;
      const v = ax === 2 ? st.p[2] / 50 : (st.p[ax] + 25) / 50;
      return smoothstate(c.state, Math.max(0, Math.min(1, v)), 1 - P.smooth);
    },
  },
  {
    type: 'ramp',
    label: 'Eased ramp',
    cat: 'mod',
    inputs: 0,
    desc: 'Sweeps 0 to 1 with easing, then loops, ping-pongs or holds. Good for builds and drops.',
    params: [
      R('len', 'Seconds', 0.3, 30, 4),
      S('ease', 'Easing', ['Linear', 'Ease in', 'Ease out', 'Ease in-out', 'Snap'], 3),
      S('loop', 'Then', ['Loop', 'Ping-pong', 'Hold'], 0),
    ],
    evalMod(P, c) {
      let x = c.t / P.len;
      const l = P.loop | 0;
      if (l === 0) x = x % 1;
      else if (l === 1) {
        x = x % 2;
        x = x > 1 ? 2 - x : x;
      } else x = Math.min(1, x);
      const e = P.ease | 0;
      if (e === 1) return x * x * x;
      if (e === 2) return 1 - Math.pow(1 - x, 3);
      if (e === 3) return x * x * (3 - 2 * x);
      if (e === 4) return x < 0.8 ? Math.pow(x / 0.8, 6) * 0.2 : 0.2 + ((x - 0.8) / 0.2) * 0.8;
      return x;
    },
  },
  {
    type: 'tilt',
    label: 'Phone tilt',
    cat: 'mod',
    inputs: 0,
    desc: 'Reads how you hold your phone: left-right or forward-back tilt. Tap Enable motion first.',
    params: [
      S('axis', 'Tilt', ['Left / right', 'Forward / back'], 0),
      R('range', 'Range', 20, 90, 45, 1, '°'),
      R('smooth', 'Smoothing', 0, 0.95, 0.6),
    ],
    actions: [{ id: 'motion', label: 'Enable motion sensors' }],
    evalMod(P, c) {
      const m = c.app.inputs.motion || { x: 0.5, y: 0.5 };
      const raw = P.axis < 0.5 ? m.gx : m.gy;
      const v = 0.5 + (raw || 0) / (P.range * 2);
      return smoothstate(c.state, Math.max(0, Math.min(1, v)), 1 - P.smooth);
    },
  },
  {
    type: 'shake',
    label: 'Phone shake',
    cat: 'mod',
    inputs: 0,
    desc: 'Jumps up when you shake or bump the phone, then settles. Tap Enable motion first.',
    params: [R('gain', 'Sensitivity', 0.2, 4, 1.2), R('decay', 'Settle time', 0, 0.95, 0.85)],
    actions: [{ id: 'motion', label: 'Enable motion sensors' }],
    evalMod(P, c) {
      const m = c.app.inputs.motion || { shake: 0 };
      const v = Math.min(1, ((m.shake || 0) * P.gain) / 12);
      const st = c.state;
      st.v = Math.max(v, (st.v || 0) * P.decay);
      return st.v;
    },
  },
  {
    type: 'touchsig',
    label: 'Finger',
    cat: 'mod',
    inputs: 0,
    desc: 'Reads your finger on the output screen: where it is, whether it is down, how many fingers, or the pinch distance.',
    params: [
      S('ch', 'Channel', ['Finger X', 'Finger Y', 'Finger down', 'Finger count', 'Pinch spread'], 0),
      R('smooth', 'Smoothing', 0, 0.95, 0.5),
    ],
    evalMod(P, c) {
      const t = c.app.inputs.touch;
      const pts = t ? t.pts : [];
      const f = pts[0] || (t && t.hover);
      let v = 0.5;
      const ch = P.ch | 0;
      if (ch === 0) v = f ? f.x : (c.state.v ?? 0.5);
      else if (ch === 1) v = f ? 1 - f.y : (c.state.v ?? 0.5);
      else if (ch === 2) v = pts.length ? 1 : 0;
      else if (ch === 3) v = Math.min(1, pts.length / 4);
      else v = pts.length > 1 ? Math.min(1, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) * 1.4) : (c.state.v ?? 0.5);
      return smoothstate(c.state, v, 1 - P.smooth);
    },
  },
];
