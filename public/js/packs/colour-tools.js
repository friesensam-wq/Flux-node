// Colour tools: the colourist's wheels (shadows, midtones, highlights, everything), and LUTs - the .cube files
// film looks are sold and shared as - with a set of looks built in.
import { R, S, B, G, W } from '../kit.js';
import { popStatus } from '../pops/core.js';

export const COLOUR_NODES = [];
const add = d => COLOUR_NODES.push(d);

// ---------------------------------------------------------------- colour wheels
// One wheel is three ordinary sliders - across, up, and how bright - so signals, formulas, saving and sharing
// treat it like any other setting. The editor draws the first two as a disc to drag (see wheelRow).
const wheel = (k, name, lo, hi) => [
  { ...R(k + 'x', `${name}: colour left / right`, -1, 1, 0), wheel: { y: k + 'y', m: k, name } },
  { ...R(k + 'y', `${name}: colour up / down`, -1, 1, 0), inWheel: true },
  { ...R(k, `${name}: brightness`, lo, hi, 0), inWheel: true },
];
add({
  type: 'colourwheels',
  label: 'Colour wheels',
  cat: 'fx',
  inputs: 1,
  desc: 'Grade like a colourist. Drag inside a wheel to push a colour into the shadows, the midtones, the highlights or the whole picture, and use the slider under it to make that part darker or brighter. Double-tap a wheel to put it back to the middle.',
  presets: [
    { n: 'Teal and orange', p: { liftx: -0.32, lifty: -0.2, gainx: 0.3, gainy: 0.12, gamx: 0.08, con: 1.14, sat: 1.1 } },
    { n: 'Golden hour', p: { temp: 0.32, gainx: 0.22, gainy: 0.16, lift: 0.04, liftx: 0.12, sat: 1.12, con: 1.05 } },
    { n: 'Cold night', p: { temp: -0.42, gam: -0.16, liftx: -0.16, lifty: -0.3, sat: 0.82, con: 1.18 } },
    { n: 'Faded film', p: { lift: 0.13, gain: -0.08, liftx: -0.06, lifty: 0.14, gainx: 0.12, gainy: 0.08, sat: 0.8, con: 0.92 } },
    { n: 'Punchy', p: { con: 1.3, boost: 0.45, sat: 1.12, shad: 0.18 } },
    { n: 'Silver', p: { sat: 0.22, con: 1.36, gain: 0.05 } },
    { n: 'Green code', p: { liftx: -0.3, lifty: 0.3, gamx: -0.22, gamy: 0.24, sat: 0.72, con: 1.2 } },
    { n: 'Rose', p: { gainx: 0.24, gainy: -0.12, gamx: 0.16, gamy: -0.1, lift: 0.05, con: 0.98 } },
  ],
  params: [
    G('Wheels'),
    ...wheel('lift', 'Shadows', -0.5, 0.5),
    ...wheel('gam', 'Midtones', -1, 1),
    ...wheel('gain', 'Highlights', -1, 1),
    ...wheel('off', 'Everything', -0.5, 0.5),
    G('Light & colour'),
    R('exp', 'Exposure', -3, 3, 0),
    R('con', 'Contrast', 0, 2, 1),
    R('pivot', 'Contrast turns around', 0.1, 0.9, 0.45),
    R('high', 'Bright parts', -1, 1, 0),
    R('shad', 'Dark parts', -1, 1, 0),
    R('temp', 'Cool ↔ warm', -1, 1, 0),
    R('tint', 'Green ↔ pink', -1, 1, 0),
    R('sat', 'Saturation', 0, 2, 1),
    R('boost', 'Boost the quiet colours', -1, 1, 0),
    R('hue', 'Turn all colours', -180, 180, 0, 1, '°'),
    G('Compare'),
    B('cmp', 'Before / after split'),
    W(R('line', 'Where the split is', 0, 1, 0.5), { cmp: [true] }),
  ],
  frag: `
// a point on the wheel as a push of red, green and blue that adds up to nothing, so it changes the colour and not the brightness
vec3 ball(float x,float y){ return vec3(x,-.5*x+.8660254*y,-.5*x-.8660254*y); }
void main(){
  vec3 src=max(T0(vUv),0.), c=src;
  // exposure and white balance are light, so they are worked out on light
  vec3 wb=vec3(1.+.38*p_temp,1.-.24*p_tint,1.-.38*p_temp); wb/=dot(wb,vec3(.2126,.7152,.0722));
  c=toSrgb(toLin(c)*exp2(p_exp)*wb);
  float l=dot(c,vec3(.2126,.7152,.0722));
  c*=1.+p_shad*.9*(1.-smoothstep(0.,.55,l))+p_high*.5*smoothstep(.45,1.,l);
  c=(c-p_pivot)*p_con+p_pivot;
  // lift moves black and leaves white where it is, gain moves white and leaves black, gamma bends what is between
  vec3 lift=ball(p_liftx,p_lifty)*.28+p_lift, gain=max(vec3(0.),1.+ball(p_gainx,p_gainy)*.45+p_gain), gam=exp2(-(ball(p_gamx,p_gamy)*.75+p_gam*1.4));
  c=max(c,0.); c=c*gain+lift*max(vec3(0.),1.-c); c=pow(max(c,0.),gam);
  c+=ball(p_offx,p_offy)*.25+p_off;
  l=dot(c,vec3(.2126,.7152,.0722));
  float mx=max(c.r,max(c.g,c.b)), mn=min(c.r,min(c.g,c.b)), s=mx>1e-4?(mx-mn)/mx:0.;
  c=mix(vec3(l),c,max(0.,p_sat*(1.+p_boost*(1.-clamp(s,0.,1.)))));
  if(p_hue!=0.){ float a=radians(p_hue), co=cos(a), si=sin(a); vec3 k=vec3(.57735); c=c*co+cross(k,c)*si+k*dot(k,c)*(1.-co); }
  c=max(c,0.);
  if(p_cmp>.5){ float d=vUv.x-p_line; if(d<0.) c=src; c=mix(c,vec3(1.),1.-smoothstep(1.,2.,abs(d)*uRes.x)); }
  fragColor=vec4(c,1.);
}`,
});

// ---------------------------------------------------------------- LUTs
// A LUT is a table: for this red, green and blue, show that red, green and blue. A .cube file is one as text.
export const LUTS = new Map(); // node id -> { n, data: Float32Array(n*n*n*4), name }

const NOT_CUBE = 'That doesn’t look like a .cube file. Film looks for Premiere, Resolve and Final Cut usually come as .cube.';
export function parseCube(text, name = 'My look') {
  let n3 = 0,
    n1 = 0,
    title = '';
  const lo = [0, 0, 0],
    hi = [1, 1, 1],
    rows = [];
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const w = line.split(/[\s,;]+/);
    if (/^[-+.\d]/.test(w[0])) {
      if (w.length < 3) throw new Error(NOT_CUBE);
      const v = [+w[0], +w[1], +w[2]];
      if (!v.every(Number.isFinite)) throw new Error('That .cube file has a line that isn’t numbers, so it can’t be read.');
      rows.push(v[0], v[1], v[2]);
      continue;
    }
    const k = w[0].toUpperCase();
    if (k === 'TITLE') title = line.replace(/^TITLE\s*/i, '').replace(/^"|"$/g, '');
    else if (k === 'LUT_3D_SIZE') n3 = +w[1];
    else if (k === 'LUT_1D_SIZE') n1 = +w[1];
    else if (k === 'DOMAIN_MIN') for (let i = 0; i < 3; i++) lo[i] = +w[i + 1];
    else if (k === 'DOMAIN_MAX') for (let i = 0; i < 3; i++) hi[i] = +w[i + 1];
    else if (/^LUT_[13]D_INPUT_RANGE$/.test(k)) (lo.fill(+w[1]), hi.fill(+w[2]));
  }
  const got = rows.length / 3;
  if (!n3 && !n1) throw new Error(NOT_CUBE);
  if (n3 && !(Number.isInteger(n3) && n3 >= 2 && n3 <= 129))
    throw new Error('That .cube file is a size this can’t use (2 to 129 is fine).');
  if (n1 && !(Number.isInteger(n1) && n1 >= 2 && n1 <= 65536)) throw new Error('That .cube file is a size this can’t use.');
  if (got < n1 + n3 ** 3) throw new Error(`That .cube file is cut short: it has ${got} of its ${n1 + n3 ** 3} colours.`);
  if (![...lo, ...hi].every(Number.isFinite) || lo.some((v, i) => hi[i] <= v))
    throw new Error('That .cube file gives a colour range that makes no sense.');
  // a curve first (a 1D LUT, one per channel), then the block of colours; either can be there alone
  const at = (v, i) => Math.max(0, Math.min(1, (v - lo[i]) / (hi[i] - lo[i])));
  const curve = (v, i) => {
    const x = v * (n1 - 1),
      a = Math.min(n1 - 2, Math.floor(x));
    return rows[a * 3 + i] + (rows[(a + 1) * 3 + i] - rows[a * 3 + i]) * (x - a);
  };
  const plain = n3 && !n1 && lo.every(v => v === 0) && hi.every(v => v === 1),
    n = plain ? n3 : 65,
    data = new Float32Array(n * n * n * 4);
  const block = v => {
    const o = [0, 0, 0],
      p = v.map(x => Math.max(0, Math.min(1, x)) * (n3 - 1)),
      a = p.map(x => Math.min(n3 - 2, Math.floor(x)));
    for (let c = 0; c < 8; c++) {
      let k = 1,
        i = 0,
        m = 1;
      for (let d = 0; d < 3; d++) {
        const up = (c >> d) & 1,
          f = p[d] - a[d];
        k *= up ? f : 1 - f;
        i += (a[d] + up) * m;
        m *= n3;
      }
      if (k) for (let d = 0; d < 3; d++) o[d] += k * rows[(n1 + i) * 3 + d];
    }
    return o;
  };
  for (let i = 0; i < n * n * n; i++) {
    let v;
    if (plain) v = [rows[i * 3], rows[i * 3 + 1], rows[i * 3 + 2]];
    else {
      v = [i % n, Math.floor(i / n) % n, Math.floor(i / (n * n))].map((x, d) => at(x / (n - 1), d));
      if (n1) v = v.map(curve);
      if (n3) v = block(v);
    }
    data.set([v[0], v[1], v[2], 1], i * 4);
  }
  return { n, data, name: title || name.replace(/\.[^.]+$/, '') };
}

const lum = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2],
  mix = (a, b, t) => a + (b - a) * t,
  cl = v => Math.max(0, Math.min(1, v)),
  sm = (a, b, x) => ((x = cl((x - a) / (b - a))), x * x * (3 - 2 * x)),
  sat = (c, k) => c.map(v => mix(lum(c), v, k)),
  // an S-shaped contrast curve; k 0 = none
  ess = (c, k) => c.map(v => mix(v, sm(0, 1, cl(v)), k)),
  // push one colour into the darks and another into the brights
  split = (c, dark, light, k) => {
    const l = lum(c);
    return c.map((v, i) => v + ((dark[i] - 0.5) * (1 - sm(0, 0.65, l)) + (light[i] - 0.5) * sm(0.35, 1, l)) * k);
  },
  fade = (c, b, w) => c.map(v => b + v * (w - b));
const BUILT_IN = [
  ['Teal and orange', c => split(ess(sat(c, 1.12), 0.5), [0.2, 0.52, 0.62], [0.72, 0.52, 0.3], 0.36)],
  ['Warm film', c => fade(split(ess(sat(c, 0.92), 0.35), [0.42, 0.5, 0.52], [0.68, 0.55, 0.3], 0.3), 0.03, 0.97)],
  ['Faded print', c => fade(split(sat(c, 0.72), [0.42, 0.55, 0.6], [0.62, 0.56, 0.4], 0.3), 0.13, 0.92)],
  ['Bleached', c => ess(sat(c, 0.34), 0.95).map(v => v * 1.04)],
  [
    'Night blue',
    c =>
      split(
        ess(sat(c, 0.62), 0.4).map(v => v ** 1.35),
        [0.3, 0.46, 0.82],
        [0.4, 0.52, 0.72],
        0.34,
      ),
  ],
  ['Golden hour', c => split(sat(c, 1.1), [0.62, 0.45, 0.36], [0.82, 0.6, 0.18], 0.32)],
  [
    'Crossed film',
    c => [mix(c[0], sm(0, 1, c[0]), 0.9), mix(c[1], sm(0, 1, c[1]), 0.6), 0.16 + c[2] * 0.66].map((v, i) => v + [0.02, 0.03, 0][i]),
  ],
  ['Black and white', c => ((c = 0.42 * c[0] + 0.5 * c[1] + 0.08 * c[2]), Array(3).fill(mix(c, sm(0, 1, c), 0.6)))],
  ['Old photograph', c => ((c = sm(-0.08, 1.05, lum(c))), [mix(0.13, 1, c), mix(0.08, 0.9, c), mix(0.05, 0.72, c)])],
  ['Neon night', c => split(ess(sat(c, 1.45), 0.75), [0.45, 0.2, 0.9], [0.86, 0.42, 0.72], 0.34)],
  ['Pastel', c => fade(sat(c, 0.8), 0.24, 1).map((v, i) => v + [0.02, 0, 0.03][i])],
  ['Infrared', c => ess([mix(c[1], c[0], 0.25), mix(c[0], c[1], 0.45), c[2] * 0.85 + 0.06], 0.45)],
];
const MINE = BUILT_IN.length;
function bake(f) {
  const n = 33,
    data = new Float32Array(n * n * n * 4);
  for (let i = 0; i < n * n * n; i++) {
    const c = f([(i % n) / (n - 1), (Math.floor(i / n) % n) / (n - 1), Math.floor(i / (n * n)) / (n - 1)]).map(cl);
    data.set([c[0], c[1], c[2], 1], i * 4);
  }
  return { n, data, name: '' };
}
const baked = [];

add({
  type: 'lut',
  label: 'LUT (film looks)',
  cat: 'fx',
  inputs: 1,
  desc: 'Drops a finished colour look onto the picture. Pick one of the built-in looks, or load your own .cube file: the kind sold and shared as film looks for Premiere, Resolve, Final Cut and CapCut. Strength fades it in.',
  actions: [{ id: 'loadlut', label: 'Load my own .cube file…' }],
  actionLabel: (n, a) => (a.id === 'loadlut' && LUTS.get(n.id) ? 'Replace: ' + LUTS.get(n.id).name.slice(0, 24) : null),
  mine: MINE,
  notes: { nofile: ['no .cube file yet', 'Tap Load my own .cube file to choose one. Until then the picture goes through unchanged.'] },
  presets: BUILT_IN.map(([n], i) => ({ n, p: { look: i } })),
  params: [
    G('Look'),
    S('look', 'Look', [...BUILT_IN.map(b => b[0]), 'My own .cube file'], 0),
    R('amt', 'Strength', 0, 1, 1),
    S('inp', 'The look was made for', ['Normal footage', 'Log footage (flat, grey-looking)'], 0),
    G('Before the look'),
    R('exp', 'Exposure', -3, 3, 0),
    R('con', 'Contrast', 0.5, 1.6, 1),
    R('sat', 'Saturation', 0, 2, 1),
    G('Compare'),
    B('cmp', 'Before / after split'),
    W(R('line', 'Where the split is', 0, 1, 0.5), { cmp: [true] }),
  ],
  frag: `uniform highp sampler3D uLut; uniform float uN;
void main(){
  vec3 src=max(T0(vUv),0.), c=toLin(src)*exp2(p_exp);
  // a look made for flat camera footage expects flat footage in: squeeze the light the way a camera's log curve does
  if(p_inp>.5) c=.24719*log(5.555556*c+.052272)/log(10.)+.385537; else c=toSrgb(c);
  c=(c-.45)*p_con+.45; c=mix(vec3(dot(c,vec3(.2126,.7152,.0722))),c,p_sat);
  // light brighter than white has no place in the table: look up the brightest it knows, then put the extra back
  float m=max(1.,max(c.r,max(c.g,c.b)));
  vec3 g=texture(uLut,clamp(c/m,0.,1.)*((uN-1.)/uN)+.5/uN).rgb*m;
  c=mix(src,g,p_amt);
  if(p_cmp>.5){ float d=vUv.x-p_line; if(d<0.) c=src; c=mix(c,vec3(1.),1.-smoothstep(1.,2.,abs(d)*uRes.x)); }
  fragColor=vec4(max(c,0.),1.);
}`,
  render(c) {
    const st = c.state,
      gl = c.eng.gl,
      i = c.P.look | 0,
      mine = i >= MINE,
      lut = mine ? LUTS.get(c.node.id) : baked[i] || (baked[i] = bake(BUILT_IN[i][1]));
    const note = mine && !lut ? 'nofile' : '';
    if ((popStatus.get(c.node)?.note || '') !== note) popStatus.set(c.node, { demo: false, note });
    if (!lut) return c.eng.copy(c.ins[0], c.out);
    if (st.lut !== lut) {
      if (!st.vol) st.vol = { vol: gl.createTexture() };
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_3D, st.vol.vol);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, lut.n, lut.n, lut.n, 0, gl.RGBA, gl.FLOAT, lut.data);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, k, gl.LINEAR);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, k, gl.CLAMP_TO_EDGE);
      st.lut = lut;
    }
    c.run('main', c.out, { uN: lut.n }, { uLut: st.vol });
  },
  dispose(st, eng) {
    if (st.vol) eng.gl.deleteTexture(st.vol.vol);
    st.vol = st.lut = null;
  },
});
