// Shared pieces for the particle (POP) nodes: how a node is put together, placing shapes, 3D scans, finger paths.
import { R, S, G } from '../kit.js';
import { SCANS, demoScan } from '../scan.js';
import { fingers } from '../touch.js';
import {
  popsOK,
  unsupported,
  attach,
  preview,
  disposePop,
  runOp,
  runEmitter,
  inStream,
  EMIT_PARAMS,
  AFFECT_PARAMS,
  floatTex,
  popStatus,
  bumpPopStatus,
} from './core.js';

// Every particle node: checks the device can do it, runs, hands its particles on along the wire, shows a preview.
export function popDef(d) {
  const def = {
    noAddon: true,
    optionalInput: true,
    inputs: 1,
    dispose: disposePop,
    // Which ports want particles rather than a picture, worked out from the port names: every one
    // called "particles" or "particles to emit from", and none of the mask and picture ports. The
    // graph uses it to refuse a picture wired into a particle port, which otherwise connects
    // happily and leaves the node running the stand-in fountain. Pass popIn to override.
    popIn: (d.inputNames || []).flatMap((nm, i) => (/^particles\b/.test(nm) ? [i] : [])),
    ...d,
    render(c) {
      if (!popsOK(c.eng)) return unsupported(c);
      c.state.onDemo = 0;
      // a node can leave a note for the editor to show on it (one of def.notes), such as a missing picture
      c.state.popNote = '';
      const s = def.step(c);
      const was = popStatus.get(c.node);
      if (was?.demo !== c.state.onDemo || (was?.note || '') !== c.state.popNote) {
        popStatus.set(c.node, { demo: c.state.onDemo, note: c.state.popNote });
        bumpPopStatus();
      }
      if (!s) return;
      attach(c, s);
      if (!def.drawsOwn) preview(c, s);
    },
  };
  return def;
}

// An operator: one GPU pass over the incoming particles. body is GLSL defining void op(inout Pt q).
export function opDef(d) {
  const def = popDef({
    inputNames: ['particles'],
    ...d,
    params: d.affect === false ? d.params : [...d.params, ...AFFECT_PARAMS()],
    step(c) {
      const s = inStream(c, 0);
      const out = runOp(
        c,
        { key: def.type, def, body: d.body, extra: d.extra, uniforms: d.uniforms, samplers: d.samplers, arrays: d.arrays },
        s,
        c.P,
      );
      d.after?.(c, s, out);
      return out;
    },
  });
  return def;
}

// An emitter: body is GLSL defining void spawn(inout Pt q, inout vec3 n, inout vec3 inh).
export function emitDef(d) {
  const def = popDef({
    ...d,
    // last, so projects saved before it keep every setting
    params: [...d.params, ...EMIT_PARAMS(d.emit || {}), R('behind', 'Show the picture behind', 0, 1, d.behind)],
    step(c) {
      d.before?.(c, c.P);
      return runEmitter(
        c,
        {
          key: def.type,
          def,
          body: d.body,
          extra: d.extra,
          uniforms: d.uniforms,
          samplers: d.samplers,
          arrays: d.arrays,
          grid: d.grid,
          keep: d.keep,
          meta: d.meta,
        },
        c.P,
      );
    },
  });
  return def;
}

// ------------------------------------------------------------------------------------------------ placing a shape
export const PLACE_PARAMS = () => [
  G('Place the shape'),
  R('px', 'Left / right', -2, 2, 0),
  R('py', 'Up / down', -2, 2, 0),
  R('pz', 'Near / far', -2, 2, 0),
  R('scale', 'Shape size', 0.05, 3, 1),
  R('tx', 'Tilt', -180, 180, 0, 1, '°'),
  R('ty', 'Turn', -180, 180, 0, 1, '°'),
  R('spin', 'Keep turning', -180, 180, 0, 1, '°/s'),
];
export const PLACE_GLSL = `
mat3 placeM(){ return rotY(radians(p_ty+uTime*p_spin))*rotX(radians(p_tx)); }
void place(inout Pt q, inout vec3 n, inout vec3 inh){
  mat3 M=placeM(); vec3 lp=M*(q.p*p_scale);
  inh=cross(vec3(0.,radians(p_spin),0.),lp); q.p=lp+vec3(p_px,p_py,p_pz); n=M*n; }`;

export const MESHES = ['Ball', 'Cube', 'Donut', 'Torus knot', 'Cone', 'Cylinder', 'Heart', 'Diamond', 'Wavy sheet', 'My 3D scan'];
export const CURVES = [
  'Circle',
  'Helix',
  'Figure eight',
  'Trefoil knot',
  'Lissajous',
  'Wave',
  'Star',
  'Spiral',
  'Heart',
  'Path I draw with my finger',
];
export const SCAN_ACTIONS = [
  { id: 'loadscan', label: 'Use my own 3D scan (.glb, .ply, .obj)…' },
  { id: 'demoscan', label: 'Go back to the demo scan' },
];

// ------------------------------------------------------------------------------------------------ 3D scans
let DEMO = null;
// The node's loaded scan (or the demo street) as two float textures, centred and scaled to fit a unit ball.
export function scanTextures(c) {
  const st = c.state;
  let scan = SCANS.get(c.node.id);
  if (!scan) scan = DEMO = DEMO || demoScan();
  if (st.scanVer !== scan) {
    const W = 1024,
      n = Math.max(1, Math.min(scan.n, W * 256)),
      step = scan.n / n,
      H = Math.ceil(n / W);
    let mn = [1e9, 1e9, 1e9],
      mx = [-1e9, -1e9, -1e9];
    for (let i = 0; i < scan.n; i++)
      for (let k = 0; k < 3; k++) {
        const v = scan.pos[i * 3 + k];
        if (v < mn[k]) mn[k] = v;
        if (v > mx[k]) mx[k] = v;
      }
    const ctr = mn.map((v, k) => (v + mx[k]) / 2),
      half = Math.max(1e-6, ...mx.map((v, k) => (v - mn[k]) / 2));
    const pf = new Float32Array(W * H * 4),
      cf = new Float32Array(W * H * 4);
    for (let i = 0; i < n; i++) {
      const j = Math.floor(i * step);
      for (let k = 0; k < 3; k++) {
        pf[i * 4 + k] = (scan.pos[j * 3 + k] - ctr[k]) / half;
        cf[i * 4 + k] = scan.col[j * 3 + k] / 255;
      }
      pf[i * 4 + 3] = 1;
      cf[i * 4 + 3] = 1;
    }
    st.scanTex = floatTex(c.eng, st.scanTex, W, H, pf);
    st.scanCol = floatTex(c.eng, st.scanCol, W, H, cf);
    st.scanN = n;
    st.scanW = W;
    st.scanVer = scan;
  }
  return { uScanP: st.scanTex, uScanC: st.scanCol, n: st.scanN, w: st.scanW };
}
export const scanUniforms = c => {
  const t = scanTextures(c);
  return { uScanN: t.n, uScanW: t.w };
};
export const scanSamplers = c => {
  const t = scanTextures(c);
  return { uScanP: t.uScanP, uScanC: t.uScanC };
};

// ------------------------------------------------------------------------------------------------ finger paths
// A path drawn with a finger on the output: each new touch starts a new path. Until one is drawn, a gentle S curve.
export function fingerPath(c) {
  const st = c.state;
  const fp = (st.path = st.path || { pts: [], down: false, arr: new Float32Array(256) });
  const f = fingers(c.app, c.t, false).find(f => f.real && f.age !== 9);
  if (f) {
    const w = [(f.x * 2 - 1) * c.aspect, f.y * 2 - 1, 0];
    if (!fp.down) {
      fp.pts = [];
      fp.down = true;
    }
    const l = fp.pts[fp.pts.length - 1];
    if (!l || Math.hypot(w[0] - l[0], w[1] - l[1]) > 0.03) {
      fp.pts.push(w);
      if (fp.pts.length > 64) fp.pts.shift();
    }
  } else fp.down = false;
  let pts = fp.pts;
  if (pts.length < 2) {
    pts = [];
    for (let i = 0; i < 32; i++) {
      const s = i / 31;
      pts.push([(s * 2 - 1) * 0.9 * c.aspect, Math.sin(s * Math.PI * 2) * 0.45, Math.cos(s * Math.PI) * 0.3]);
    }
  }
  fp.arr.fill(0);
  pts.forEach((p, i) => fp.arr.set([p[0], p[1], p[2], 1], i * 4));
  return { n: pts.length, arr: fp.arr };
}
export const pathUniforms = c => ({ uPathN: fingerPath(c).n });
export const pathArrays = c => ({ uPath: c.state.path?.arr || fingerPath(c).arr });

export const FINGER_GLSL = `uniform vec4 uFinger; // xyz world position, w 1 while touching`;
export function fingerUniform(c) {
  const f = fingers(c.app, c.t, false).find(f => f.real);
  return { uFinger: f ? [(f.x * 2 - 1) * c.aspect, f.y * 2 - 1, 0, 1] : [0, 0, 0, 0] };
}
export { S };
