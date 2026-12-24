// Face tracking, on the device: 478 points on each face, and how open the mouth is, a smile, blinks and which way
// the head turns, as signals. Works on the camera or on any picture or video wired in. Nothing is sent anywhere.
import { R, S, C, B, G, W, HEADER } from '../kit.js';
import { vision } from '../bodyhud.js';

const url = p => new URL(p, import.meta.url).href;
export async function makeFace(n = 2) {
  const { v, files } = await vision();
  const lm = await v.FaceLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: url('../../models/face.task'), delegate: 'CPU' },
    runningMode: 'VIDEO',
    numFaces: n,
    outputFaceBlendshapes: true,
  });
  const L = v.FaceLandmarker;
  return {
    lm,
    sets: {
      // the model lists every edge once for each triangle beside it: once is enough
      mesh: [...new Map(L.FACE_LANDMARKS_TESSELATION.map(e => [Math.min(e.start, e.end) + '-' + Math.max(e.start, e.end), e])).values()],
      lines: L.FACE_LANDMARKS_CONTOURS,
      oval: L.FACE_LANDMARKS_FACE_OVAL,
      lips: L.FACE_LANDMARKS_LIPS,
      eyes: [...L.FACE_LANDMARKS_LEFT_EYE, ...L.FACE_LANDMARKS_RIGHT_EYE],
      iris: [...L.FACE_LANDMARKS_LEFT_IRIS, ...L.FACE_LANDMARKS_RIGHT_IRIS],
    },
  };
}
const c01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
// what the first face is doing, as numbers from 0 to 1 (0.5 is straight ahead for the head)
export function readFace(out, r, aspect, mirror = false) {
  const f = r?.faceLandmarks?.[0];
  out.present = !!f;
  if (!f) return;
  const b = {};
  for (const q of r.faceBlendshapes?.[0]?.categories || []) b[q.categoryName] = q.score;
  const L = f[234],
    Rr = f[454],
    top = f[10],
    chin = f[152],
    nose = f[1],
    w = Math.hypot((Rr.x - L.x) * aspect, Rr.y - L.y) || 1e-3,
    h = Math.hypot((chin.x - top.x) * aspect, chin.y - top.y) || 1e-3;
  const x = (L.x + Rr.x) / 2,
    turn = ((nose.x - x) * aspect) / w;
  Object.assign(out, {
    x: c01(mirror ? 1 - x : x),
    y: c01(1 - (top.y + chin.y) / 2),
    size: c01(h * 1.2),
    mouth: c01((b.jawOpen || 0) * 1.4),
    smile: c01(((b.mouthSmileLeft || 0) + (b.mouthSmileRight || 0)) / 1.6),
    blink: c01(((b.eyeBlinkLeft || 0) + (b.eyeBlinkRight || 0)) / 1.4),
    brow: c01((b.browInnerUp || 0) * 1.3),
    turn: c01(0.5 + turn * (mirror ? -1.4 : 1.4)),
    nod: c01(0.5 - ((nose.y - (top.y + chin.y) / 2) / h - 0.06) * 2.4),
    tilt: c01(0.5 + Math.atan2(Rr.y - L.y, (Rr.x - L.x) * aspect) * (mirror ? -0.6 : 0.6)),
  });
}
const CHANNELS = [
  ['Mouth open', 'mouth'],
  ['Smile', 'smile'],
  ['Blink', 'blink'],
  ['Eyebrows up', 'brow'],
  ['Head turns left / right', 'turn'],
  ['Head nods up / down', 'nod'],
  ['Head tilts', 'tilt'],
  ['Face left / right', 'x'],
  ['Face up / down', 'y'],
  ['How close', 'size'],
  ['A face is there', 'present'],
];

const MASK = ['Nothing', 'Only the face shows', 'Hide the face (blocks)', 'Hide the face (blur)', 'Cut the face out'];
const FRAG =
  HEADER +
  `uniform sampler2D uOv, uMk; uniform float uDim, uMode, uAmt;
void main(){ vec3 c=uHas.x>.5?texture(uIn0,vUv).rgb:vec3(0.); float m=texture(uMk,vUv).r; int k=int(uMode+.5);
  if(k==1) c*=m;
  else if(k==2){ vec2 g=vec2(uAspect,1.)*mix(60.,8.,uAmt); vec2 u=(floor(vUv*g)+.5)/g; c=mix(c,texture(uIn0,u).rgb,m); }
  else if(k==3){ vec3 s=vec3(0.); float w=0.; for(int i=0;i<40;i++){ float a=float(i)*2.39996, r=sqrt(float(i)/40.)*.07*uAmt; s+=texture(uIn0,vUv+vec2(cos(a)/uAspect,sin(a))*r).rgb; w++; } c=mix(c,s/w,m); }
  else if(k==4) c*=1.-m;
  c*=uDim; vec4 o=texture(uOv,vUv); fragColor=vec4(c*(1.-o.a)+o.rgb,1.); }`;
const COPY = HEADER + `uniform sampler2D uOv; void main(){ fragColor=vec4(texture(uOv,vUv).rgb,1.); }`;

// one small copy of the picture, right way up, for the tracker to look at
function look(c, s, rt) {
  const w = 384,
    h = Math.max(64, Math.round(w / c.aspect)),
    buf = c.eng.readSmall(rt, w, h, (s.hold ||= {}));
  if (!buf) return null;
  s.cv ||= document.createElement('canvas');
  if (s.cv.width !== w || s.cv.height !== h) {
    s.cv.width = w;
    s.cv.height = h;
    s.img = null;
  }
  const g = s.cv.getContext('2d'),
    img = (s.img ||= g.createImageData(w, h));
  for (let y = 0; y < h; y++) img.data.set(buf.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
  g.putImageData(img, 0, 0);
  return s.cv;
}
const HINT = { wait: 'Loading the face model…', none: 'No face found yet', err: 'The face model could not load' };

export const FACE_NODES = [
  {
    type: 'facemesh',
    label: 'Face tracking',
    cat: 'detect',
    inputs: 1,
    inputNames: ['picture or video with a face'],
    outPorts: ['picture', 'the lines only', 'mask of the face'],
    noAddon: true,
    desc: 'Finds faces and draws a mesh, dots or outlines that stick to them, or hides, blurs or cuts out the face. Add a Face signal to make the mouth, a smile, a blink or the head move any slider. Runs on your device, nothing is uploaded. Like a Face Track CHOP.',
    params: [
      G('Draw'),
      S('draw', 'Draw', ['Mesh', 'Dots', 'Outlines (eyes, lips, face)', 'Mesh and dots', 'Nothing'], 0),
      C('col', 'Colour', '#d4ff3a'),
      C('col2', 'Eyes and lips', '#ff5d3a'),
      W(R('line', 'Line thickness', 0.3, 6, 1, 0.1), { draw: [0, 2, 3] }),
      W(R('dot', 'Dot size', 0.5, 8, 2, 0.1), { draw: [1, 3] }),
      R('glow', 'Glow', 0, 1, 0.3),
      B('box', 'Box and numbers round it', false),
      G('The face itself'),
      S('mask', 'Do to the face', MASK, 0),
      W(R('amt', 'How strongly', 0, 1, 0.6), { mask: [2, 3] }),
      R('grow', 'Mask size', 0.6, 1.8, 1.05),
      R('dim', 'Picture behind', 0, 1, 1),
      G('Tracking'),
      R('smooth', 'Steadier', 0, 0.95, 0.4),
    ],
    presets: [
      { n: 'Mesh', p: {} },
      { n: 'Dots on black', p: { draw: 1, dim: 0, dot: 2.6 } },
      { n: 'Face in the dark', p: { draw: 4, mask: 1 } },
      { n: 'Hide who it is', p: { draw: 4, mask: 2 } },
      { n: 'Machine vision', p: { draw: 2, box: true, dim: 0.55, col: '#ffffff' } },
    ],
    render(c) {
      const s = c.state,
        P = c.P,
        src = c.ins[0],
        inp = c.app?.inputs;
      if (!s.asked) {
        s.asked = true;
        makeFace().then(
          f => (s.f = f),
          () => (s.err = true),
        );
      }
      const now = performance.now();
      if (s.f && src?.tex && now - (s.at || 0) > 40) {
        s.at = now;
        const cv = look(c, s, src);
        if (cv)
          try {
            const r = s.f.lm.detectForVideo(cv, now);
            s.faces = (r.faceLandmarks || []).map((f, q) => {
              const was = s.faces?.[q];
              // a jump is a different face, or a cut: go straight there
              const near = was && Math.hypot(was[1].x - f[1].x, was[1].y - f[1].y) < 0.12;
              return near ? f.map((p, i) => ({ x: p.x + (was[i].x - p.x) * P.smooth, y: p.y + (was[i].y - p.y) * P.smooth })) : f;
            });
            if (inp && !inp.faceOn) readFace(inp.face, r, c.aspect);
          } catch {
            /* the picture was not ready */
          }
      }
      const Wd = c.out.w,
        H = c.out.h,
        faces = src ? s.faces || [] : [],
        k = H / 720;
      s.ov ||= document.createElement('canvas');
      s.mk ||= document.createElement('canvas');
      for (const [cv, w, h] of [
        [s.ov, Wd, H],
        [s.mk, 256, Math.round(256 / c.aspect)],
      ])
        if (cv.width !== w || cv.height !== h) {
          cv.width = w;
          cv.height = h;
        }
      const g = s.ov.getContext('2d'),
        m = s.mk.getContext('2d');
      g.clearRect(0, 0, Wd, H);
      m.fillStyle = '#000';
      m.fillRect(0, 0, s.mk.width, s.mk.height);
      const d = P.draw | 0;
      for (const f of faces) {
        // finer lines on a face that is small in the picture, or the mesh fills in solid
        const near = Math.min(1, Math.max(0.25, Math.hypot((f[10].x - f[152].x) * c.aspect, f[10].y - f[152].y) / 0.55));
        const run = (set, col, w) => {
          g.strokeStyle = col;
          g.lineWidth = Math.max(0.5, w * k * near);
          g.beginPath();
          for (const e of set) {
            g.moveTo(f[e.start].x * Wd, f[e.start].y * H);
            g.lineTo(f[e.end].x * Wd, f[e.end].y * H);
          }
          g.stroke();
        };
        g.shadowColor = P.col;
        g.shadowBlur = P.glow * 14 * k * near;
        g.lineCap = 'round';
        if (d === 0 || d === 3) {
          g.globalAlpha = 0.3 + 0.35 * near;
          g.shadowBlur = 0;
          run(s.f.sets.mesh, P.col, P.line * 0.8);
          g.globalAlpha = 1;
          g.shadowBlur = P.glow * 14 * k * near;
        }
        if (d === 2) run(s.f.sets.lines, P.col, P.line * 2);
        if (d === 0 || d === 2 || d === 3) {
          run(s.f.sets.lips, P.col2, P.line * 1.7);
          run(s.f.sets.eyes, P.col2, P.line * 1.7);
          run(s.f.sets.iris, P.col2, P.line * 1.4);
        }
        if (d === 1 || d === 3) {
          g.fillStyle = P.col;
          for (const p of f)
            g.fillRect(p.x * Wd - (P.dot * k * near) / 2, p.y * H - (P.dot * k * near) / 2, P.dot * k * near, P.dot * k * near);
        }
        // the outline of the face, in order round it
        const ring = s.f.sets.oval.map(e => f[e.start]),
          cx = ring.reduce((a, p) => a + p.x, 0) / ring.length,
          cy = ring.reduce((a, p) => a + p.y, 0) / ring.length;
        m.fillStyle = '#fff';
        m.beginPath();
        ring.forEach((p, i) =>
          m[i ? 'lineTo' : 'moveTo']((cx + (p.x - cx) * P.grow) * s.mk.width, (cy + (p.y - cy) * P.grow) * s.mk.height),
        );
        m.fill();
        if (P.box) {
          const xs = f.map(p => p.x * Wd),
            ys = f.map(p => p.y * H),
            x0 = Math.min(...xs) - 8 * k,
            y0 = Math.min(...ys) - 8 * k,
            x1 = Math.max(...xs) + 8 * k,
            y1 = Math.max(...ys) + 8 * k;
          g.shadowBlur = 0;
          g.strokeStyle = P.col;
          g.lineWidth = 1.5 * k;
          g.strokeRect(x0, y0, x1 - x0, y1 - y0);
          g.fillStyle = P.col;
          g.font = `600 ${13 * k}px ui-monospace,Menlo,monospace`;
          const q = inp?.face || {};
          ['FACE', 'MOUTH', 'SMILE', 'BLINK'].forEach((t, i) =>
            g.fillText(i ? `${t} ${(q[t.toLowerCase()] || 0).toFixed(2)}` : t, x1 + 8 * k, y0 + (13 + i * 17) * k),
          );
        }
      }
      if (!faces.length && src) {
        g.shadowBlur = 0;
        g.fillStyle = '#ffffff';
        g.font = `600 ${15 * k}px ui-monospace,Menlo,monospace`;
        g.fillText(s.err ? HINT.err : s.f ? HINT.none : HINT.wait, 18 * k, 30 * k);
      }
      s.ovT = c.eng.upload(s.ovT, s.ov);
      s.mkT = c.eng.upload(s.mkT, s.mk);
      const U = { uRes: [Wd, H], uTime: c.t, uAspect: c.aspect, uHas: [src?.tex ? 1 : 0, 0] };
      const other = (s.ports = []);
      for (const [i, t] of [
        [1, s.ovT],
        [2, s.mkT],
      ]) {
        const rt = c.tmp('p' + i);
        c.eng.pass('face:copy', COPY, rt, U, { uOv: t });
        other[i] = rt;
      }
      c.eng.pass('face', FRAG, c.out, { ...U, uDim: P.dim, uMode: P.mask, uAmt: P.amt }, { uIn0: src?.tex, uOv: s.ovT, uMk: s.mkT });
    },
    dispose(s, e) {
      s.f?.lm.close?.();
      if (s.hold) e.freeHold(s.hold);
      for (const t of [s.ovT, s.mkT]) if (t) e.gl.deleteTexture(t.tex || t);
    },
  },
  {
    type: 'facesig',
    label: 'Face',
    cat: 'mod',
    shelf: 'chopdev',
    inputs: 0,
    desc: 'Your face as a control: open your mouth, smile, blink or turn your head to move any slider. Reads the camera, or whatever video a Face tracking node in this project is looking at.',
    params: [
      S(
        'ch',
        'Gives',
        CHANNELS.map(q => q[0]),
        0,
      ),
      R('gain', 'Sensitivity', 0.2, 4, 1),
      R('smooth', 'Smoothing', 0, 0.95, 0.5),
      B('flip', 'Other way round', false),
    ],
    actions: [{ id: 'face', label: 'Start face tracking (camera)' }],
    evalMod(P, c) {
      const f = c.app.inputs.face,
        ch = P.ch | 0,
        mid = ch >= 4 && ch <= 8 ? 0.5 : 0;
      let v = c01(mid + (Number(f[CHANNELS[ch][1]] ?? mid) - mid) * P.gain);
      if (P.flip) v = 1 - v;
      const st = c.state;
      st.v = st.v === undefined ? v : st.v + (v - st.v) * (1 - P.smooth);
      return st.v;
    },
  },
  {
    type: 'padsig',
    label: 'XY pad',
    cat: 'mod',
    shelf: 'chopdev',
    inputs: 0,
    desc: 'One direction of a pad you slide a finger over in the live panel. Two of these with the same pad number make one pad: one across, one up.',
    params: [
      R('pad', 'Pad number', 1, 8, 1, 1),
      S('way', 'Gives', ['Across', 'Up', 'Touching it'], 0),
      R('value', 'Value', 0, 1, 0.5),
      R('glide', 'Smooth', 0, 0.98, 0.3),
      B('back', 'Springs back when let go', false),
    ],
    evalMod(P, c) {
      const st = c.state;
      st.v = st.v === undefined ? P.value : st.v + (P.value - st.v) * (1 - P.glide);
      return st.v;
    },
  },
];
