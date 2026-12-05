// MIDI controllers (knobs, faders, pads, keys) through Web MIDI. Values are kept per channel and number, so any
// number of MIDI signal nodes can read them every frame. Channel index 16 holds "any channel" (the latest value).
// Web MIDI exists in Chrome, Edge, Firefox and Opera on computers and Android; iPhone and iPad browsers have none.
const N = 17 * 128;
export const midi = {
  supported: typeof navigator !== 'undefined' && !!navigator.requestMIDIAccess,
  on: false,
  access: null,
  devices: [],
  cc: new Float32Array(N),
  note: new Float32Array(N),
  toggle: new Uint8Array(N),
  bend: new Float32Array(17).fill(0.5),
  last: null, // the last message, for display: { kind, ch, num, v }
  learn: null, // a function waiting for the next control that moves
  onChange: null,

  async start() {
    if (this.on) return this.devices;
    if (!this.supported) {
      const e = new Error(
        'This browser has no MIDI support. iPhone and iPad browsers don’t offer MIDI; use Chrome or Edge on a computer or an Android phone.',
      );
      e.name = 'NotSupported';
      throw e;
    }
    this.access = await navigator.requestMIDIAccess({ sysex: false });
    this.on = true;
    const hook = () => {
      this.devices = [];
      for (const inp of this.access.inputs.values()) {
        inp.onmidimessage = e => this.feed(e.data);
        this.devices.push(inp.name || 'MIDI device');
      }
      this.onChange?.();
    };
    hook();
    this.access.onstatechange = hook; // controllers plugged in later are picked up too
    return this.devices;
  },

  // One raw MIDI message: [status, data1, data2]
  feed(d) {
    if (!d || d.length < 2) return;
    const type = d[0] & 0xf0,
      ch = d[0] & 0x0f,
      a = d[1] & 127,
      b = (d[2] ?? 0) & 127;
    let msg = null;
    if (type === 0xb0) {
      this.cc[ch * 128 + a] = this.cc[16 * 128 + a] = b / 127;
      msg = { kind: 0, ch, num: a, v: b / 127 };
    } else if (type === 0x90 && b > 0) {
      this.note[ch * 128 + a] = this.note[16 * 128 + a] = b / 127;
      this.toggle[ch * 128 + a] ^= 1;
      this.toggle[16 * 128 + a] ^= 1;
      msg = { kind: 1, ch, num: a, v: b / 127 };
    } else if (type === 0x80 || type === 0x90) {
      this.note[ch * 128 + a] = this.note[16 * 128 + a] = 0;
      msg = null; // a key let go is not something to learn from
      this.last = { kind: 1, ch, num: a, v: 0 };
    } else if (type === 0xe0) {
      this.bend[ch] = this.bend[16] = ((b << 7) | a) / 16383;
      msg = { kind: 2, ch, num: 0, v: this.bend[ch] };
    }
    if (!msg) return;
    this.last = msg;
    if (this.learn) {
      const f = this.learn;
      this.learn = null;
      f(msg);
    }
  },

  // Value for a signal node's settings: kind 0 = CC, 1 = note, 2 = pitch bend; chan 0 = any, 1..16
  read(kind, num, chan, noteMode = 0) {
    const c = chan >= 1 && chan <= 16 ? chan - 1 : 16,
      i = c * 128 + (num & 127);
    if (kind === 2) return this.bend[c];
    if (kind === 1) {
      if (noteMode === 2) return this.toggle[i];
      const v = this.note[i];
      return noteMode === 1 ? (v > 0 ? 1 : 0) : v;
    }
    return this.cc[i];
  },
};
export const describe = m =>
  m.kind === 2 ? `pitch bend on channel ${m.ch + 1}` : `${m.kind === 1 ? 'note' : 'control (CC)'} ${m.num} on channel ${m.ch + 1}`;
