// Tracking & data overlays: bright-spot tracker, motion boxes, dot tracker net, plexus lines, HUD readouts.
// (Machine vision lives in vision.js.)
// Each one reads a tiny copy of the picture on the CPU, finds things, draws annotations to a 2D canvas, and composites it.
import { R, S, C, B, G, hexRGB, rgba } from './kit.js';
import { REGION_INPUTS, REGION_PARAMS, REGION_GLSL, drawMask, regionUniforms } from './regions.js';

const hash = n => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

function lumaGrid(c, gw) {
  const s = c.state,
    gh = Math.max(8, Math.round(gw / c.aspect));
  if (!c.ins[0]) return null;
  s.hold = s.hold || {};
  const buf = c.eng.readSmall(c.ins[0], gw, gh, s.hold),
    L = new Float32Array(gw * gh);
  for (let y = 0; y < gh; y++) {
    const row = gh - 1 - y;
    for (let x = 0; x < gw; x++) {
      const i = (row * gw + x) * 4;
      L[y * gw + x] = (0.299 * buf[i] + 0.587 * buf[i + 1] + 0.114 * buf[i + 2]) / 255;
    }
  }
  return { L, gw, gh, buf };
}
function canvasFor(c) {
  const s = c.state,
    W = c.out.w,
    H = c.out.h;
  if (!s.cv) {
    s.cv = document.createElement('canvas');
  }
  if (s.cv.width !== W || s.cv.height !== H) {
    s.cv.width = W;
    s.cv.height = H;
    s.dirty = true;
  }
  return s.cv.getContext('2d');
}
function due(c, fps) {
  const s = c.state;
  if (s.t0 === undefined || c.t < s.t0 || c.t - s.t0 >= 1 / fps) {
    s.t0 = c.t;
    return true;
  }
  return false;
}

// ---- spots ---------------------------------------------------------------
function findSpots(g, P, s) {
  const { L, gw, gh } = g,
    r = 2,
    cand = [];
  for (let y = r; y < gh - r; y++)
    for (let x = r; x < gw - r; x++) {
      const v = L[y * gw + x];
      if (v < P.thr) continue;
      let ok = true;
      for (let dy = -r; dy <= r && ok; dy++)
        for (let dx = -r; dx <= r; dx++) {
          const o = L[(y + dy) * gw + x + dx];
          if (o > v || (o === v && (dy < 0 || (dy === 0 && dx < 0)))) {
            ok = false;
            break;
          }
        }
      if (ok) cand.push({ gx: x, gy: y, v });
    }
  cand.sort((a, b) => b.v - a.v);
  const picked = [],
    md = P.gap;
  for (const p of cand) {
    const nx = p.gx / gw,
      ny = p.gy / gh;
    if (picked.every(q => Math.hypot(((q.gx - p.gx) / gw) * g.asp, (q.gy - p.gy) / gh) >= md)) {
      p.nx = nx;
      p.ny = ny;
      picked.push(p);
      if (picked.length >= P.count) break;
    }
  }
  for (const p of picked) {
    // box extent
    const lim = p.v * 0.55,
      walk = (dx, dy) => {
        let n = 0,
          x = p.gx,
          y = p.gy;
        while (n < 14) {
          x += dx;
          y += dy;
          if (x < 0 || y < 0 || x >= gw || y >= gh || L[y * gw + x] < lim) break;
          n++;
        }
        return n;
      };
    p.w = ((walk(-1, 0) + walk(1, 0) + 2) / gw) * P.box;
    p.h = ((walk(0, -1) + walk(0, 1) + 2) / gh) * P.box;
  }
  // identity tracking
  const prev = s.spots || [],
    used = new Set();
  for (const p of picked) {
    let best = null,
      bd = 0.09;
    for (const q of prev) {
      if (used.has(q.id)) continue;
      const d = Math.hypot((q.nx - p.nx) * g.asp, q.ny - p.ny);
      if (d < bd) {
        bd = d;
        best = q;
      }
    }
    if (best) {
      used.add(best.id);
      p.id = best.id;
      const k = 1 - P.smooth;
      p.nx = best.nx + (p.nx - best.nx) * k;
      p.ny = best.ny + (p.ny - best.ny) * k;
      p.w = best.w + (p.w - best.w) * k;
      p.h = best.h + (p.h - best.h) * k;
      p.age = best.age + 1;
    } else {
      p.id = ++s.idc;
      p.age = 0;
    }
  }
  s.spots = picked;
}

function drawSpots(ctx, W, H, spots, P, style) {
  ctx.clearRect(0, 0, W, H);
  const fs = Math.max(8, Math.round(H * 0.011)),
    ink = P.tint;
  ctx.font = `${fs}px ui-monospace,Menlo,Consolas,monospace`;
  ctx.textBaseline = 'bottom';
  const pts = spots.slice().sort((a, b) => a.id - b.id);
  const link = (a, b) => {
    ctx.beginPath();
    ctx.moveTo(a.nx * W, a.ny * H);
    ctx.lineTo(b.nx * W, b.ny * H);
    ctx.stroke();
  };
  ctx.lineWidth = Math.max(1, (H / 700) * P.line);
  ctx.strokeStyle = rgba(P.linec, P.linea);
  const m = P.links | 0;
  if (m === 1) for (let i = 1; i < pts.length; i++) link(pts[i - 1], pts[i]);
  else if (m === 2)
    for (let i = 1; i < pts.length; i++) {
      link(pts[i - 1], pts[i]);
      if (i % 3 === 0) link(pts[0], pts[i]);
    }
  else if (m === 3)
    for (const p of pts) {
      let b = null,
        bd = 9;
      for (const q of pts)
        if (q !== p) {
          const d = Math.hypot(((p.nx - q.nx) * W) / H, p.ny - q.ny);
          if (d < bd) {
            bd = d;
            b = q;
          }
        }
      if (b) link(p, b);
    }
  else if (m === 4) for (let i = 1; i < pts.length; i++) link(pts[0], pts[i]);
  for (const p of pts) {
    const x = p.nx * W,
      y = p.ny * H,
      w = Math.max(p.w * W, H * 0.02),
      h = Math.max(p.h * H, H * 0.02);
    const txt =
      P.label < 0.5
        ? ''
        : P.label < 1.5
          ? '0x' + (p.id & 255).toString(16).padStart(2, '0')
          : String(572900 + p.id * 7 + ((p.id * 13) % 90));
    if (style === 'box') {
      if (P.fill > 0) {
        ctx.fillStyle = rgba(ink, P.fill);
        ctx.fillRect(x - w / 2, y - h / 2, w, h);
      }
      ctx.strokeStyle = rgba(ink, 0.9);
      ctx.lineWidth = Math.max(1, H / 600);
      ctx.strokeRect(x - w / 2, y - h / 2, w, h);
      ctx.fillStyle = rgba(ink, 0.95);
      if (txt) ctx.fillText(txt, x - w / 2, y - h / 2 - 2);
    } else {
      const rx = Math.max(H * 0.006, Math.min(w * 0.12, H * 0.03)),
        ry = rx * 1.35;
      ctx.fillStyle = rgba(ink, 0.95);
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, 0, 0, 7);
      ctx.fill();
      ctx.fillStyle = rgba(P.linec, 0.95);
      if (txt) ctx.fillText(txt, x + rx + 3, y - ry * 0.2);
    }
  }
}

const spotFrag =
  REGION_GLSL +
  `
uniform sampler2D uOv;
void main(){ vec3 o=outsideCol(); float l=luma(o); o=mix(o,vec3(l)*p_gradec,p_grade)*p_dim; float m=boxM(); vec3 c=mix(o,insideCol(),m); if(p_view>.5) c=vec3(m); vec4 ov=texture(uOv,vUv); c=mix(c,ov.rgb,ov.a); fragColor=vec4(c,1.); }`;

const spotBoxes = (spots, asp) =>
  spots.map(p => {
    const w = Math.max(p.w, 0.02 / asp),
      h = Math.max(p.h, 0.02);
    return { x: p.nx - w / 2, y: p.ny - h / 2, w, h };
  });

function spotNode(type, label, desc, style, over) {
  return {
    type,
    label,
    cat: 'detect',
    costly: true,
    inputs: 3,
    inputNames: REGION_INPUTS,
    desc,
    frags: { main: spotFrag },
    params: [
      R('count', 'Max points', 1, 40, 18, 1),
      R('thr', 'Brightness needed', 0.05, 1, 0.45),
      R('gap', 'Min spacing', 0.02, 0.4, 0.1),
      R('box', 'Box size', 0.5, 3, 1.4),
      R('smooth', 'Smoothing', 0, 0.95, 0.55),
      S('label', 'Labels', ['None', 'Hex IDs', 'Numbers'], style === 'box' ? 1 : 2),
      S('links', 'Link lines', ['None', 'Chain', 'Web', 'Nearest', 'Star'], style === 'box' ? 1 : 2),
      R('line', 'Line weight', 0.5, 4, 1.8, 0.1),
      R('linea', 'Line opacity', 0, 1, 0.8),
      R('fill', 'Box fill', 0, 0.5, style === 'box' ? 0.05 : 0),
      R('rate', 'Update rate', 2, 30, 15, 1, 'fps'),
      R('grade', 'Night grade', 0, 1, over.grade ?? 0),
      R('dim', 'Dim picture', 0.2, 1.2, over.dim ?? 1),
      C('tint', 'Marker color', over.tint),
      C('linec', 'Line color', '#e8eef6'),
      C('gradec', 'Grade color', '#9fb8d8'),
      ...REGION_PARAMS,
    ],
    render(c) {
      const s = c.state;
      if (!s.idc) s.idc = 0;
      const ctx = canvasFor(c);
      const W = c.out.w,
        H = c.out.h;
      if (due(c, c.P.rate) || s.dirty) {
        const g = lumaGrid(c, 96);
        if (g) {
          g.asp = c.aspect;
          findSpots(g, c.P, s);
        }
        drawSpots(ctx, W, H, s.spots || [], c.P, style);
        s.tex = c.eng.upload(s.tex, s.cv);
        drawMask(c, spotBoxes(s.spots || [], c.aspect));
        s.dirty = false;
      }
      c.run('main', c.out, regionUniforms(c), { uOv: s.tex, uMk: s.mk });
    },
  };
}

// ---- motion boxes ---------------------------------------------------------
const motionFrag =
  REGION_GLSL +
  `
uniform sampler2D uOv; uniform sampler2D uMask;
void main(){
  vec3 src=outsideCol(); float l=luma(src); float mm=texture(uMask,vUv).r; mm=smoothstep(.35,.62,mm);
  float n=hash21(floor(vUv*uRes/2.)+floor(uTime*30.)); vec3 tint=mix(p_c1,p_c2,clamp(fract(vUv.y*1.3+uTime*.07)+(n-.5)*.35,0.,1.));
  vec3 base=mix(src,vec3(l),p_mono)*p_dim; vec3 fillc=tint*(.55+.9*n*p_noise+.5*l); vec3 o=mix(base,fillc,mm*p_fillAmt);
  float m=boxM(); vec3 c=mix(o,insideCol(),m); if(p_view>.5) c=vec3(m);
  vec4 ov=texture(uOv,vUv); c=mix(c,ov.rgb,ov.a); fragColor=vec4(c,1.);
}`;

function components(mask, gw, gh, minCells) {
  const seen = new Uint8Array(gw * gh),
    out = [],
    stack = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || seen[i]) continue;
    let minx = gw,
      miny = gh,
      maxx = 0,
      maxy = 0,
      n = 0;
    stack.push(i);
    seen[i] = 1;
    while (stack.length) {
      const k = stack.pop(),
        x = k % gw,
        y = (k / gw) | 0;
      n++;
      if (x < minx) minx = x;
      if (x > maxx) maxx = x;
      if (y < miny) miny = y;
      if (y > maxy) maxy = y;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = x + dx,
          ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
        const j = ny * gw + nx;
        if (mask[j] && !seen[j]) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    if (n >= minCells)
      out.push({
        x: minx / gw,
        y: miny / gh,
        w: (maxx - minx + 1) / gw,
        h: (maxy - miny + 1) / gh,
        n,
        area: (maxx - minx + 1) * (maxy - miny + 1),
      });
  }
  return out;
}

const MOTION = {
  type: 'motionbox',
  label: 'Motion boxes',
  cat: 'detect',
  costly: true,
  inputs: 3,
  inputNames: REGION_INPUTS,
  desc: 'Finds what moved and wraps it in labelled boxes, optionally tinting the moving pixels. Feed the middle port to change what shows inside each box.',
  frags: { main: motionFrag },
  params: [
    R('sens', 'Sensitivity', 0.01, 0.4, 0.06),
    R('min', 'Min size', 1, 40, 6, 1),
    R('merge', 'Merge nearby', 0, 3, 1, 1),
    R('hold', 'Hold', 0.3, 0.98, 0.8),
    R('ghosts', 'Ghost boxes', 0, 40, 18, 1),
    R('life', 'Ghost life', 0.1, 3, 1.1),
    R('fillAmt', 'Motion tint', 0, 1, 0.55),
    R('noise', 'Tint grain', 0, 1.5, 0.8),
    R('dim', 'Dim picture', 0.1, 1.2, 0.55),
    R('mono', 'Make grey', 0, 1, 0.6),
    S('label', 'Labels', ['None', 'Percent'], 1),
    R('rate', 'Update rate', 4, 30, 20, 1, 'fps'),
    C('c1', 'Tint color A', '#19e6a0'),
    C('c2', 'Tint color B', '#1d8cff'),
    C('box', 'Box color', '#f2f6ff'),
    ...REGION_PARAMS,
  ],
  render(c) {
    const s = c.state,
      P = c.P,
      W = c.out.w,
      H = c.out.h;
    const ctx = canvasFor(c);
    if (due(c, P.rate) || s.dirty) {
      const g = lumaGrid(c, 80);
      if (g) {
        const { L, gw, gh } = g;
        if (!s.prev || s.prev.length !== L.length) {
          s.prev = L.slice();
          s.m = new Float32Array(L.length);
          s.hist = [];
        }
        for (let i = 0; i < L.length; i++) {
          const d = Math.abs(L[i] - s.prev[i]);
          s.m[i] = Math.max(s.m[i] * P.hold, d > P.sens ? 1 : 0);
          s.prev[i] = L[i] * 0.5 + s.prev[i] * 0.5;
        }
        let mask = new Uint8Array(L.length);
        for (let i = 0; i < L.length; i++) mask[i] = s.m[i] > 0.5 ? 1 : 0;
        for (let k = 0; k < P.merge; k++) {
          const d = new Uint8Array(mask);
          for (let y = 1; y < gh - 1; y++)
            for (let x = 1; x < gw - 1; x++) {
              const i = y * gw + x;
              if (mask[i - 1] || mask[i + 1] || mask[i - gw] || mask[i + gw]) d[i] = 1;
            }
          mask = d;
        }
        s.boxes = components(mask, gw, gh, P.min);
        for (const b of s.boxes) {
          b.pct = Math.round(Math.min(1, b.n / (b.area * 1.3)) * 100);
          s.hist.push({ ...b, t: c.t });
        }
        s.hist = s.hist.filter(h => c.t - h.t < P.life).slice(-Math.max(0, P.ghosts) * 3);
        const data = new Uint8Array(gw * gh * 4);
        for (let y = 0; y < gh; y++)
          for (let x = 0; x < gw; x++) {
            const v = Math.min(255, s.m[y * gw + x] * 255);
            const o = ((gh - 1 - y) * gw + x) * 4;
            data[o] = v;
            data[o + 3] = 255;
          }
        s.mtex = c.eng.uploadBytes(s.mtex, gw, gh, data, c.eng.gl.LINEAR);
      }
      ctx.clearRect(0, 0, W, H);
      const fs = Math.max(8, Math.round(H * 0.009));
      ctx.font = `${fs}px ui-monospace,Menlo,Consolas,monospace`;
      ctx.textBaseline = 'top';
      const hist = (s.hist || []).slice(-P.ghosts * 2);
      for (const b of hist) {
        const a = Math.max(0, 1 - (c.t - b.t) / P.life) * 0.55;
        ctx.strokeStyle = rgba(P.box, a * 0.6);
        ctx.lineWidth = 1;
        ctx.strokeRect(b.x * W, b.y * H, b.w * W, b.h * H);
      }
      for (const b of s.boxes || []) {
        ctx.strokeStyle = rgba(P.box, 0.95);
        ctx.lineWidth = Math.max(1, H / 700);
        ctx.strokeRect(b.x * W, b.y * H, b.w * W, b.h * H);
        if (P.label > 0.5) {
          ctx.fillStyle = 'rgba(255,255,255,.9)';
          const tx = Math.round(b.x * W) + 2,
            ty = Math.round(b.y * H) + 2;
          ctx.fillStyle = 'rgba(0,0,0,.45)';
          ctx.fillRect(tx - 1, ty - 1, fs * 2.6, fs + 2);
          ctx.fillStyle = '#fff';
          ctx.fillText(b.pct + '%', tx, ty);
        }
      }
      s.tex = c.eng.upload(s.tex, s.cv);
      drawMask(
        c,
        (s.boxes || []).map(b => ({ x: b.x, y: b.y, w: b.w, h: b.h })),
      );
      s.dirty = false;
    }
    c.run('main', c.out, regionUniforms(c), { uOv: s.tex, uMask: s.mtex, uMk: s.mk });
  },
};

// ---- plexus --------------------------------------------------------------
const plexFrag = `
uniform sampler2D uOv;
void main(){ vec3 c=T0(vUv)*p_dim; vec4 ov=texture(uOv,vUv); c=c+ov.rgb*ov.a*p_gain; fragColor=vec4(c,1.); }`;
const PLEX = {
  type: 'plexus',
  label: 'Plexus lines',
  cat: 'detect',
  costly: true,
  inputs: 1,
  desc: 'Scatters points over the bright (or dark, or detailed) parts of the picture and links neighbours with thin lines, plus long chords across the frame. Turn on "Lines add up" with two colours for glowing webs.',
  frags: { main: plexFrag },
  params: [
    R('count', 'Points', 10, 700, 170, 1),
    S('find', 'Points go on', ['Bright areas', 'Dark areas', 'Edges and detail'], 0),
    R('thr', 'Brightness needed', 0, 1, 0.3),
    R('dist', 'Link distance', 0.03, 0.5, 0.14),
    R('max', 'Links per point', 1, 10, 3, 1),
    R('long', 'Long chords', 0, 40, 4, 1),
    R('alpha', 'Line opacity', 0.02, 1, 0.7),
    R('lw', 'Line width', 0.5, 3, 1, 0.1),
    R('dot', 'Dot size', 0, 6, 3, 0.5),
    R('drift', 'Drift', 0, 2, 0.7),
    R('rate', 'Update rate', 4, 30, 24, 1, 'fps'),
    R('dim', 'Dim picture', 0, 1.2, 1),
    R('gain', 'Overlay gain', 0.2, 3, 1.2),
    C('color', 'Line color', '#cfe0ff'),
    S(
      'cmode',
      'Colouring',
      [
        'One colour',
        'Fade left to right',
        'Fade top to bottom',
        'Short lines one colour, long lines the other',
        'Colours from the picture',
      ],
      0,
    ),
    C('color2', 'Second colour', '#ff2f7a'),
    C('lcolor', 'Long chord colour', '#cfe0ff'),
    B('add', 'Lines add up where they cross (glow)'),
  ],
  presets: [
    { n: 'Classic', p: {} },
    {
      n: 'Glowing web',
      p: {
        count: 380,
        dist: 0.18,
        max: 9,
        long: 34,
        alpha: 0.16,
        lw: 0.7,
        dot: 0,
        drift: 0.5,
        dim: 0,
        gain: 1.6,
        color: '#ff3b6b',
        cmode: 3,
        color2: '#6c5bff',
        lcolor: '#8b90a0',
        add: true,
      },
    },
    {
      n: 'Dark subject',
      p: {
        find: 1,
        thr: 0.45,
        count: 420,
        dist: 0.09,
        max: 6,
        alpha: 0.35,
        dot: 0,
        dim: 0.15,
        add: true,
        cmode: 1,
        color: '#7f6bff',
        color2: '#ff4f8b',
      },
    },
    { n: 'Edge mesh', p: { find: 2, thr: 0.25, count: 600, dist: 0.07, max: 4, alpha: 0.45, dot: 1, dim: 0.4, cmode: 4, add: true } },
  ],
  render(c) {
    const s = c.state,
      P = c.P,
      W = c.out.w,
      H = c.out.h;
    const ctx = canvasFor(c);
    if (due(c, P.rate) || s.dirty) {
      const g = lumaGrid(c, 96);
      const pts = [];
      if (g) {
        const { L, gw, gh, buf } = g,
          find = P.find | 0;
        const F = find === 0 ? L : new Float32Array(L.length);
        if (find === 1) for (let i = 0; i < L.length; i++) F[i] = 1 - L[i];
        if (find === 2)
          for (let y = 0; y < gh; y++)
            for (let x = 0; x < gw; x++) {
              const at = (xx, yy) => L[Math.min(gh - 1, Math.max(0, yy)) * gw + Math.min(gw - 1, Math.max(0, xx))];
              F[y * gw + x] = Math.min(1, (Math.abs(at(x + 1, y) - at(x - 1, y)) + Math.abs(at(x, y + 1) - at(x, y - 1))) * 2.5);
            }
        const cand = [];
        for (let i = 0; i < F.length; i++) if (F[i] > P.thr) cand.push(i);
        const pr = Math.min(1, P.count / Math.max(1, cand.length));
        const seed = Math.floor(c.t * 0.15);
        for (const i of cand)
          if (hash(i * 1.7 + seed * 3.1) < pr) {
            const gx = i % gw,
              gy = (i / gw) | 0,
              bi = ((gh - 1 - gy) * gw + gx) * 4;
            pts.push({
              x: (gx + 0.5) / gw + Math.sin(c.t * P.drift + i) * 0.004 * P.drift,
              y: (gy + 0.5) / gh + Math.cos(c.t * P.drift * 0.8 + i * 1.3) * 0.004 * P.drift,
              rgb: [buf[bi], buf[bi + 1], buf[bi + 2]],
            });
          }
      }
      ctx.clearRect(0, 0, W, H);
      ctx.globalCompositeOperation = P.add ? 'lighter' : 'source-over';
      ctx.lineCap = 'round';
      const asp = c.aspect,
        lw = Math.max(0.6, (H / 900) * P.lw);
      // neighbours through a grid of cells one link-distance wide, so hundreds of points stay quick
      const cs = P.dist,
        cells = new Map();
      pts.forEach((p, i) => {
        p.cx = Math.floor((p.x * asp) / cs);
        p.cy = Math.floor(p.y / cs);
        const k = p.cx * 4096 + p.cy;
        let a = cells.get(k);
        if (!a) cells.set(k, (a = []));
        a.push(i);
      });
      const ca = hexRGB(P.color).map(v => v * 255),
        cb = hexRGB(P.color2).map(v => v * 255),
        cm = P.cmode | 0;
      const mixc = (k, rgb) => (rgb || ca.map((v, j) => v + (cb[j] - v) * k)).map(v => Math.round(v)).join(',');
      ctx.lineWidth = lw;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i],
          near = [];
        for (let dx = -1; dx <= 1; dx++)
          for (let dy = -1; dy <= 1; dy++)
            for (const j of cells.get((a.cx + dx) * 4096 + a.cy + dy) || []) {
              if (j === i) continue;
              const d = Math.hypot((a.x - pts[j].x) * asp, a.y - pts[j].y);
              if (d < P.dist) near.push([d, j]);
            }
        if (!near.length) continue;
        near.sort((p, q) => p[0] - q[0]);
        const links = near.slice(0, P.max | 0);
        // two strokes per point: its short links brighter, its longer ones fainter
        for (const far of [0, 1]) {
          ctx.beginPath();
          let any = false;
          for (const [d, j] of links) {
            if (d >= P.dist * 0.5 !== !!far) continue;
            ctx.moveTo(a.x * W, a.y * H);
            ctx.lineTo(pts[j].x * W, pts[j].y * H);
            any = true;
          }
          if (!any) continue;
          const rgb = cm === 1 ? mixc(a.x) : cm === 2 ? mixc(a.y) : cm === 3 ? mixc(far) : cm === 4 ? mixc(0, a.rgb) : mixc(0);
          ctx.strokeStyle = `rgba(${rgb},${(P.alpha * (far ? 0.45 : 0.9)).toFixed(3)})`;
          ctx.stroke();
        }
      }
      if (pts.length > 4 && P.long > 0) {
        ctx.strokeStyle = rgba(P.lcolor, Math.min(1, P.alpha * 0.6 + 0.06));
        ctx.lineWidth = Math.max(0.6, lw * 0.85);
        ctx.beginPath();
        for (let k = 0; k < P.long; k++) {
          const sd = Math.floor(c.t * 0.4) * 13 + k * 7;
          const a = pts[Math.floor(hash(sd) * pts.length)],
            b = pts[Math.floor(hash(sd + 1) * pts.length)];
          ctx.moveTo(a.x * W, a.y * H);
          ctx.lineTo(b.x * W, b.y * H);
        }
        ctx.stroke();
      }
      if (P.dot > 0) {
        ctx.fillStyle = rgba(P.color, 0.9);
        for (const p of pts) {
          if (cm === 1 || cm === 2 || cm === 4) ctx.fillStyle = `rgba(${cm === 4 ? mixc(0, p.rgb) : mixc(cm === 1 ? p.x : p.y)},0.9)`;
          ctx.beginPath();
          ctx.arc(p.x * W, p.y * H, (P.dot * H) / 540, 0, 7);
          ctx.fill();
        }
      }
      ctx.globalCompositeOperation = 'source-over';
      s.tex = c.eng.upload(s.tex, s.cv);
      s.dirty = false;
    }
    c.run('main', c.out, {}, { uOv: s.tex });
  },
};

// ---- HUD -----------------------------------------------------------------
const hudFrag = `
uniform sampler2D uOv;
void main(){ vec3 c=T0(vUv); vec4 ov=texture(uOv,vUv); c=c+ov.rgb*ov.a*p_gain; fragColor=vec4(c,1.); }`;
const HUD = {
  type: 'hud',
  label: 'HUD readouts',
  cat: 'detect',
  inputs: 1,
  desc: 'Number columns, corner brackets, a scope and tick marks laid over the picture.',
  frags: { main: hudFrag },
  params: [
    B('numbers', 'Number columns', true),
    B('brackets', 'Corner brackets', true),
    B('ticks', 'Edge ticks', true),
    B('scope', 'Waveform scope', true),
    B('grid', 'Dot grid', false),
    B('time', 'Timecode', false),
    R('size', 'Text size', 0.006, 0.02, 0.014, 0.0005),
    R('flicker', 'Flicker', 0, 1, 0.25),
    R('rate', 'Refresh', 1, 24, 8, 1, 'fps'),
    R('gain', 'Overlay gain', 0.2, 3, 1),
    C('color', 'Color', '#e6ecff'),
  ],
  render(c) {
    const s = c.state,
      P = c.P,
      W = c.out.w,
      H = c.out.h;
    const ctx = canvasFor(c);
    if (due(c, P.rate) || s.dirty) {
      ctx.clearRect(0, 0, W, H);
      const fs = Math.max(8, Math.round(H * P.size));
      ctx.font = `${fs}px ui-monospace,Menlo,Consolas,monospace`;
      ctx.textBaseline = 'top';
      const k = Math.floor(c.t * 2),
        a = P.flicker * 0.5;
      const col = (al = 1) => rgba(P.color, al * (1 - a * (hash(k + Math.floor(c.t * 11)) > 0.85 ? 0.7 : 0)));
      const m = Math.round(H * 0.035);
      if (P.numbers) {
        ctx.fillStyle = col(0.8);
        for (let i = 0; i < 6; i++) ctx.fillText(String(Math.floor(hash(k * 0.37 + i * 3.1 + 1) * 9e6 + 1e5)), m, m + i * fs * 1.35);
        for (let i = 0; i < 5; i++) {
          const y = H * 0.72 + i * fs * 2.4;
          ctx.fillStyle = col(0.7);
          ctx.fillText('▸', W - m - fs * 4.8, y);
          ctx.fillText(String(Math.floor(hash(k + i * 5.3) * 9e5 + 1e5)), W - m - fs * 3.4, y);
        }
      }
      if (P.brackets) {
        ctx.strokeStyle = col(0.7);
        ctx.lineWidth = Math.max(1, H / 600);
        const L = H * 0.035;
        for (const [x, y, dx, dy] of [
          [m, m, 1, 1],
          [W - m, m, -1, 1],
          [m, H - m, 1, -1],
          [W - m, H - m, -1, -1],
        ]) {
          ctx.beginPath();
          ctx.moveTo(x, y + dy * L);
          ctx.lineTo(x, y);
          ctx.lineTo(x + dx * L, y);
          ctx.stroke();
        }
      }
      if (P.ticks) {
        ctx.strokeStyle = col(0.45);
        ctx.lineWidth = 1;
        for (let i = 0; i < 40; i++) {
          const y = H * (0.12 + i * 0.02),
            l = i % 5 === 0 ? 10 : 5;
          ctx.beginPath();
          ctx.moveTo(W - m, y);
          ctx.lineTo(W - m - (l * H) / 540, y);
          ctx.stroke();
        }
        for (let i = 0; i < 30; i++) {
          const x = W * (0.1 + i * 0.03),
            l = i % 5 === 0 ? 10 : 5;
          ctx.beginPath();
          ctx.moveTo(x, H - m * 0.5);
          ctx.lineTo(x, H - m * 0.5 - (l * H) / 540);
          ctx.stroke();
        }
      }
      if (P.grid) {
        ctx.fillStyle = col(0.18);
        const st = H / 18;
        for (let y = st; y < H; y += st) for (let x = st; x < W; x += st) ctx.fillRect(x, y, 1.5, 1.5);
      }
      if (P.scope) {
        const bx = W * 0.06,
          by = H * 0.83,
          bw = W * 0.56,
          bh = H * 0.1;
        ctx.strokeStyle = col(0.5);
        ctx.lineWidth = 1;
        ctx.strokeRect(bx, by, bw, bh);
        ctx.beginPath();
        ctx.strokeStyle = col(0.9);
        const a1 = c.app.inputs.audio(false, c.t);
        for (let i = 0; i <= 160; i++) {
          const u = i / 160,
            v = Math.sin(u * 40 + c.t * 6) * (0.2 + a1.level * 0.6) * Math.sin(u * 7 + c.t) + (hash(i + k * 9) - 0.5) * 0.15;
          const x = bx + u * bw,
            y = by + bh / 2 + v * bh * 0.7;
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.stroke();
        ctx.fillStyle = col(0.7);
        for (let i = 0; i < 4; i++) ctx.fillText(String(572800 + Math.floor(hash(i + k) * 300)), bx + (i * bw) / 4, by + bh + 3);
      }
      if (P.time) {
        const t = c.t,
          tc = `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}:${String(Math.floor((t % 1) * 24)).padStart(2, '0')}`;
        ctx.fillStyle = col(0.9);
        ctx.fillText(tc, W / 2 - fs * 2.2, m);
      }
      s.tex = c.eng.upload(s.tex, s.cv);
      s.dirty = false;
    }
    c.run('main', c.out, {}, { uOv: s.tex });
  },
};

export const OVERLAY_NODES = [
  spotNode(
    'blobtrack',
    'Blob tracker',
    'Finds the brightest spots (lightning, lights, highlights) and marks them with hex-labelled boxes linked by thin lines.',
    'box',
    { tint: '#7dffc4', grade: 0.5, dim: 0.85 },
  ),
  spotNode('trackernet', 'Tracker net', 'Glowing dots with ID numbers, joined into a web of thin lines.', 'dot', {
    tint: '#7dffc4',
    grade: 0,
    dim: 1,
  }),
  MOTION,
  PLEX,
  HUD,
];

export { lumaGrid, canvasFor, due, components, rgba };
