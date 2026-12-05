// MIDI in: a signal from a knob, fader, pad, key or pitch wheel on a MIDI controller (like TouchDesigner's MIDI In CHOP).
import { R, S, W } from '../kit.js';
import { midi } from '../midi.js';

export const MIDI_NODES = [
  {
    type: 'midi',
    label: 'MIDI in',
    cat: 'mod',
    inputs: 0,
    oneSided: true,
    desc: 'A knob, fader, pad or key on a MIDI controller. Press Learn, then move the control you want. Needs a computer or Android: iPhone browsers have no MIDI.',
    params: [
      S('kind', 'Listen to', ['Knob or fader', 'Key or pad', 'Pitch bend'], 0),
      W(R('num', 'Control or note number', 0, 127, 1, 1), { kind: [0, 1] }),
      R('chan', 'Channel (0 = any)', 0, 16, 0, 1),
      W(S('notemode', 'Key gives', ['How hard it was hit, while held', 'On while held', 'Toggles on each press'], 0), { kind: [1] }),
      R('lo', 'Output at the bottom', 0, 1, 0),
      R('hi', 'Output at the top', 0, 1, 1),
      R('smooth', 'Smoothing', 0, 0.95, 0.2),
    ],
    actions: [
      { id: 'midi', label: 'Connect MIDI' },
      { id: 'midilearn', label: 'Learn: move a control' },
    ],
    evalMod(P, c) {
      const raw = midi.read(P.kind | 0, P.num | 0, P.chan | 0, P.notemode | 0);
      const v = P.lo + (P.hi - P.lo) * raw;
      const st = c.state;
      // smoothing that behaves the same at any frame rate
      const k = P.smooth > 0 ? 1 - Math.pow(P.smooth, Math.max(0.001, c.dt ?? 1 / 60) * 60) : 1;
      st.v = st.v === undefined ? v : st.v + (v - st.v) * k;
      return st.v;
    },
  },
];
