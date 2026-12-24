// Signal tools, wired together like TouchDesigner's CHOPs: each one takes a signal in on the left, reshapes it, and hands it on.
// A typical chain: Audio in -> Audio spectrum -> Trigger -> Lag -> (any slider on any node).
// Signals are single values from 0 to 1, worked out once per frame in wiring order (see Runner.frame in graph.js).
import { R, S, B, G } from './kit.js';

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const inV = (c, i = 0) => c.ins?.[i] ?? 0;
const has = (c, i) => c.ins?.[i] !== undefined;
// time-based smoothing that behaves the same at any frame rate; tau in seconds (0 = instant)
const ease = (from, to, dt, tau) => (tau <= 0 ? to : from + (to - from) * (1 - Math.exp(-dt / tau)));

// Frequency ranges for Audio spectrum, in Hz
const BANDS = [
  [40, 160],
  [160, 600],
  [600, 2000],
  [2000, 8000],
  [2500, 9000],
];

export const CHOP_NODES = [
  // ---------------------------------------------------------------- source
  {
    type: 'audioin',
    label: 'Audio in',
    cat: 'mod',
    inputs: 0,
    oneSided: true,
    micSrc: 2,
    desc: 'The start of a sound chain, like Audio Device In or Audio Movie in TouchDesigner. Outputs how loud the sound is, and hands its full spectrum down the wire to Audio spectrum. Sound comes from a built-in bird song, a demo beat, your microphone, the sound of the video in a Media node, or an audio file of your own.',
    params: [
      S('src', 'Sound from', ['Demo bird song', 'Demo beat', 'Microphone', 'The video’s own sound', 'My audio file'], 0),
      R('gain', 'Gain', 0.2, 6, 1.5),
    ],
    actions: [
      { id: 'mic', label: 'Enable microphone' },
      { id: 'footsound', label: 'Use the video’s sound (Media node)' },
      { id: 'loadsong', label: 'Load an audio file…' },
    ],
    evalMod(P, c) {
      const kind = ['bird', 'beat', 'mic', 'foot', 'song'][P.src | 0];
      const a = c.app.inputs.audioFrame(kind, c.t, c.node.id);
      c.state.stream = { kind: 'audio', f: a.f, binHz: a.binHz, gain: P.gain };
      return clamp(a.rms * 3.2 * P.gain);
    },
  },

  // Your own music, like TouchDesigner's Audio File In. It plays out loud, sends the sound down the wire like Audio in
  // does, and is also useful on its own: what comes out can be the loudness, the bass, the mids, the highs or the beat.
  {
    type: 'audiofile',
    label: 'Audio file',
    cat: 'mod',
    shelf: 'chopdev',
    inputs: 0,
    oneSided: true,
    desc: 'Load your own song or sound and let it drive the picture. It plays out loud and loops. Drop this node on any other node to move one of its sliders with the music, or wire it into Audio spectrum for finer control. Until you load a file it uses a demo beat. The file stays on this device. On an iPhone the side buttons set how loud it is.',
    actions: [
      { id: 'loadsong', label: 'Load an audio file…' },
      { id: 'songstart', label: 'Back to the start', when: () => true },
    ],
    params: [
      B('play', 'Play', true),
      B('loop', 'Loop', true),
      R('vol', 'Volume (0 = silent, still drives the picture)', 0, 1, 1),
      R('speed', 'Speed', 0.25, 2, 1, 0.05, '×'),
      S('meas', 'What comes out', ['Loudness', 'Bass', 'Mids', 'Highs', 'Beat'], 1),
      R('gain', 'Gain', 0.2, 6, 1.2),
      R('smooth', 'Smoothing', 0, 0.95, 0.3),
    ],
    evalMod(P, c) {
      const inp = c.app.inputs,
        m = inp.songs.get(c.node.id);
      if (m) {
        if (m.want !== P.play) ((m.want = P.play), (m.tried = 0));
        if (m.el.loop !== P.loop) m.el.loop = m.loop = P.loop;
        if (m.vol !== P.vol) m.vol = P.vol;
        if (m.el.volume !== P.vol) m.el.volume = P.vol;
        if (m.el.muted !== P.vol < 0.01) m.el.muted = P.vol < 0.01;
        if (m.el.playbackRate !== P.speed) m.el.playbackRate = P.speed;
      }
      const a = inp.audioFrame(m ? 'song' : 'beat', c.t, c.node.id),
        lv = inp.levelsOf(a, c.t),
        v = clamp([lv.level, lv.bass, lv.mid, lv.high, lv.beat][P.meas | 0] * P.gain);
      c.state.stream = { kind: 'audio', f: a.f, binHz: a.binHz, gain: P.gain };
      return (c.state.v = ease(c.state.v ?? v, v, c.dt || 0.016, P.smooth * 0.4));
    },
  },

  // ---------------------------------------------------------------- tools
  {
    type: 'aspectrum',
    label: 'Audio spectrum',
    cat: 'chop',
    inputs: 1,
    inputNames: ['sound'],
    oneSided: true,
    desc: 'Listens to one range of pitches in the sound coming in from Audio in: bass, mids, highs, or the high range where birds sing. Like Audio Spectrum + Analyze in TouchDesigner.',
    params: [
      S(
        'band',
        'Listen to',
        ['Bass (40–160 Hz)', 'Low mids (160–600 Hz)', 'Mids (600–2k Hz)', 'Highs (2k–8k Hz)', 'Birdsong (2.5k–9k Hz)', 'My own range'],
        4,
      ),
      R('lo', 'From', 20, 16000, 2500, 10, 'Hz'),
      R('hi', 'To', 40, 20000, 9000, 10, 'Hz'),
      S('meas', 'Measure', ['Average of the range', 'Loudest pitch in the range'], 1),
      R('floor', 'Ignore sounds quieter than', 0, 0.9, 0.35),
      R('gain', 'Gain', 0.2, 8, 1.8),
    ],
    evalMod(P, c) {
      const s = c.streams?.[0];
      if (!s || s.kind !== 'audio') return inV(c); // not a sound: pass it through
      const [lo, hi] = (P.band | 0) === 5 ? [Math.min(P.lo, P.hi), Math.max(P.lo, P.hi)] : BANDS[P.band | 0];
      const n = s.f.length,
        i0 = clamp(Math.floor(lo / s.binHz), 1, n - 2),
        i1 = clamp(Math.ceil(hi / s.binHz), i0 + 1, n - 1);
      let v = 0;
      if ((P.meas | 0) === 1) for (let i = i0; i <= i1; i++) v = Math.max(v, s.f[i]);
      else {
        for (let i = i0; i <= i1; i++) v += s.f[i];
        v /= i1 - i0 + 1;
      }
      v /= 255;
      return clamp(((v - P.floor) / Math.max(0.05, 1 - P.floor)) * P.gain);
    },
  },
  {
    type: 'analyze',
    label: 'Analyze',
    cat: 'chop',
    inputs: 1,
    oneSided: true,
    desc: 'Measures the signal over the last moments: its average, its peak, its lowest point, its power, or how fast it is changing. Like the Analyze CHOP.',
    params: [
      S('fn', 'Measure', ['Average', 'Peak (highest)', 'Lowest', 'Power (RMS)', 'How fast it changes'], 0),
      R('win', 'Over the last', 0.05, 5, 0.5, 0.05, 's'),
      R('gain', 'Gain', 0.2, 8, 1),
    ],
    evalMod(P, c) {
      const st = c.state,
        x = inV(c);
      st.buf = st.buf || [];
      st.buf.push([c.t, x]);
      while (st.buf.length > 2 && st.buf[0][0] < c.t - P.win) st.buf.shift();
      if (st.buf.length > 600) st.buf.splice(0, st.buf.length - 600);
      const b = st.buf,
        fn = P.fn | 0;
      let v = 0;
      if (fn === 0) v = b.reduce((s, q) => s + q[1], 0) / b.length;
      else if (fn === 1) v = Math.max(...b.map(q => q[1]));
      else if (fn === 2) v = Math.min(...b.map(q => q[1]));
      else if (fn === 3) v = Math.sqrt(b.reduce((s, q) => s + q[1] * q[1], 0) / b.length);
      else {
        let s = 0;
        for (let i = 1; i < b.length; i++) s += Math.abs(b[i][1] - b[i - 1][1]);
        v = (s / Math.max(0.05, b[b.length - 1][0] - b[0][0])) * 0.25;
      }
      return clamp(v * P.gain);
    },
  },
  {
    type: 'trigger',
    label: 'Trigger',
    cat: 'chop',
    inputs: 1,
    oneSided: true,
    desc: 'Fires a hit every time the signal crosses a level, then shapes it: rises (attack), drops to a held level (decay, sustain) and fades out when the signal falls again (release). Wire a sound into it to turn each chirp or beat into a pop. Like the Trigger CHOP.',
    params: [
      G('When to fire'),
      R('thr', 'Fire at', 0, 1, 0.3),
      S('on', 'Fire when the signal', ['Goes up past it', 'Goes down past it'], 0),
      R('gap', 'Shortest gap between hits', 0, 1, 0.06, 0.01, 's'),
      G('Shape of each hit'),
      R('attack', 'Attack', 0, 1, 0.01, 0.005, 's'),
      R('peak', 'Peak', 0, 1, 1),
      R('decay', 'Decay', 0, 2, 0.12, 0.01, 's'),
      R('sustain', 'Sustain level', 0, 1, 0.5),
      R('release', 'Release', 0, 4, 0.5, 0.01, 's'),
    ],
    evalMod(P, c) {
      const st = c.state,
        x = inV(c),
        dt = c.dt || 0;
      const up = (P.on | 0) === 0;
      const over = up ? x > P.thr : x < P.thr,
        off = up ? x < P.thr - 0.03 : x > P.thr + 0.03;
      st.v = st.v || 0;
      st.since = (st.since ?? 9) + dt;
      st.pt = (st.pt || 0) + dt;
      if (!st.gate && over && st.since >= P.gap) {
        st.gate = true;
        st.ph = 'a';
        st.pt = 0;
        st.since = 0;
        st.from = st.v;
      } else if (st.gate && off) st.gate = false;
      if (st.ph === 'a') {
        st.v = P.attack > 0 ? st.from + (P.peak - st.from) * Math.min(1, st.pt / P.attack) : P.peak;
        if (st.pt >= P.attack) ((st.ph = 'd'), (st.pt = 0));
      }
      if (st.ph === 'd') {
        const k = P.decay > 0 ? Math.min(1, st.pt / P.decay) : 1;
        st.v = P.peak + (P.sustain - P.peak) * k;
        if (k >= 1) st.ph = 's';
      }
      if (st.ph === 's') st.v = P.sustain;
      if (!st.gate && (st.ph === 'd' || st.ph === 's')) {
        st.ph = 'r';
        st.pt = 0;
        st.rf = st.v;
      }
      if (st.ph === 'r') {
        st.v = P.release > 0 ? st.rf * Math.max(0, 1 - st.pt / P.release) : 0;
        if (st.v <= 0) st.ph = null;
      }
      return st.v;
    },
  },
  {
    type: 'lag',
    label: 'Lag',
    cat: 'chop',
    inputs: 1,
    oneSided: true,
    desc: 'Smooths the signal with separate rise and fall times: jump up fast and fade out slowly, so things glow with a sound and sink away in the silences. Like the Lag CHOP.',
    params: [R('up', 'Rise time', 0, 3, 0.05, 0.01, 's'), R('down', 'Fall time', 0, 6, 1.2, 0.01, 's')],
    evalMod(P, c) {
      const st = c.state,
        x = inV(c);
      if (st.v === undefined) st.v = x;
      st.v = ease(st.v, x, c.dt || 0, (x > st.v ? P.up : P.down) / 3);
      return st.v;
    },
  },
  {
    type: 'math',
    label: 'Math',
    cat: 'chop',
    inputs: 2,
    inputNames: ['signal', 'second (optional)'],
    oneSided: true,
    desc: 'Combines two signals and remaps the range: turn 0.2–0.6 into 0–1, flip it, or curve it. Like the Math CHOP.',
    params: [
      G('With a second signal'),
      S('comb', 'Combine them by', ['Adding', 'Subtracting', 'Multiplying', 'Keeping the higher', 'Keeping the lower', 'Averaging'], 2),
      G('Range'),
      R('from0', 'From low', 0, 1, 0),
      R('from1', 'From high', 0, 1, 1),
      R('to0', 'To low', 0, 1, 0),
      R('to1', 'To high', 0, 1, 1),
      R('curve', 'Curve', 0.2, 5, 1),
      B('invert', 'Flip it (1 becomes 0)'),
    ],
    evalMod(P, c) {
      let x = inV(c);
      if (has(c, 1)) {
        const y = inV(c, 1);
        x = [x + y, x - y, x * y, Math.max(x, y), Math.min(x, y), (x + y) / 2][P.comb | 0];
      }
      x = P.from1 !== P.from0 ? (x - P.from0) / (P.from1 - P.from0) : 0;
      x = Math.pow(clamp(x), P.curve);
      if (P.invert) x = 1 - x;
      return P.to0 + (P.to1 - P.to0) * x;
    },
  },
  {
    type: 'logic',
    label: 'Logic',
    cat: 'chop',
    inputs: 1,
    oneSided: true,
    desc: 'Turns a signal into on (1) or off (0): on while it is above a level, on while it is below, or flipping on and off with each hit. Like the Logic CHOP.',
    params: [
      S('mode', 'Output', ['On while above the level', 'On while below the level', 'Flips on each hit'], 0),
      R('thr', 'Level', 0, 1, 0.5),
      R('hyst', 'Wobble guard', 0, 0.3, 0.04),
    ],
    evalMod(P, c) {
      const st = c.state,
        x = inV(c);
      const above = st.above ? x > P.thr - P.hyst : x > P.thr + P.hyst;
      const rose = above && !st.above;
      st.above = above;
      const m = P.mode | 0;
      if (m === 2) {
        if (rose) st.tog = !st.tog;
        return st.tog ? 1 : 0;
      }
      return (m === 0) === above ? 1 : 0;
    },
  },
  {
    type: 'speed',
    label: 'Speed',
    cat: 'chop',
    inputs: 1,
    oneSided: true,
    desc: 'Adds the signal up over time, so it acts as a speed: loud sound makes it race ahead, silence makes it stop. Wire it into a rotation or scroll. Like the Speed CHOP.',
    params: [
      R('rate', 'Speed from the signal', 0, 4, 0.6),
      R('base', 'Speed in silence', 0, 1, 0),
      S('wrap', 'Then', ['Loop 0 → 1', 'Ping-pong', 'Stop at 1'], 0),
    ],
    evalMod(P, c) {
      const st = c.state;
      st.p = (st.p || 0) + (inV(c) * P.rate + P.base) * (c.dt || 0);
      const w = P.wrap | 0;
      if (w === 2) return clamp(st.p);
      if (w === 1) {
        const q = st.p % 2;
        return q > 1 ? 2 - q : q;
      }
      return st.p % 1;
    },
  },
  {
    type: 'count',
    label: 'Count',
    cat: 'chop',
    inputs: 1,
    oneSided: true,
    desc: 'Counts the hits coming in, stepping 0 → 1 and looping, or jumps to a new random value on every hit. Good for changing colour on each burst. Like the Count CHOP.',
    params: [
      R('thr', 'Counts a hit at', 0, 1, 0.5),
      R('steps', 'Steps before it loops', 2, 32, 4, 1),
      S('out', 'Output', ['Steps 0 → 1', 'A new random value each hit'], 0),
    ],
    evalMod(P, c) {
      const st = c.state,
        x = inV(c);
      const above = st.above ? x > P.thr - 0.04 : x > P.thr;
      if (above && !st.above) {
        st.n = (st.n || 0) + 1;
        st.rv = Math.random();
      }
      st.above = above;
      if ((P.out | 0) === 1) return st.rv ?? 0;
      const k = Math.max(2, P.steps | 0);
      return ((st.n || 0) % k) / (k - 1);
    },
  },
  {
    type: 'hold',
    label: 'Hold',
    cat: 'chop',
    inputs: 2,
    inputNames: ['signal', 'when to grab'],
    oneSided: true,
    desc: 'Grabs the value of the first signal each time the second one hits, and holds it until the next hit. Like the Hold CHOP.',
    params: [R('thr', 'Grab when the second signal passes', 0, 1, 0.5)],
    evalMod(P, c) {
      const st = c.state,
        x = inV(c);
      if (!has(c, 1)) return x;
      const tr = inV(c, 1);
      const above = st.above ? tr > P.thr - 0.04 : tr > P.thr;
      if ((above && !st.above) || st.v === undefined) st.v = x;
      st.above = above;
      return st.v;
    },
  },
  {
    type: 'delay',
    label: 'Delay',
    cat: 'chop',
    inputs: 1,
    oneSided: true,
    desc: 'Plays the signal back a moment later. Wire one sound to two things, one through a Delay, for echoes. Like the Delay CHOP.',
    params: [R('time', 'Delay', 0, 5, 0.4, 0.01, 's')],
    evalMod(P, c) {
      const st = c.state;
      st.buf = st.buf || [];
      st.buf.push([c.t, inV(c)]);
      while (st.buf.length > 2 && st.buf[1][0] <= c.t - P.time) st.buf.shift();
      if (st.buf.length > 900) st.buf.splice(0, st.buf.length - 900);
      return st.buf[0][1];
    },
  },
];
