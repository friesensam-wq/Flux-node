// Tracking & data overlays: bright-spot tracker, motion boxes, dot tracker net, plexus lines, HUD readouts.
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
  inputs: 1,
  desc: 'Scatters points over bright areas and links neighbours with thin lines, plus a few long chords across the frame.',
  frags: { main: plexFrag },
  params: [
    R('count', 'Points', 10, 260, 170, 1),
    R('thr', 'Brightness needed', 0, 1, 0.3),
    R('dist', 'Link distance', 0.03, 0.5, 0.14),
    R('max', 'Links per point', 1, 6, 3, 1),
    R('long', 'Long chords', 0, 14, 4, 1),
    R('alpha', 'Line opacity', 0.05, 1, 0.7),
    R('dot', 'Dot size', 0, 6, 3, 0.5),
    R('drift', 'Drift', 0, 2, 0.7),
    R('rate', 'Update rate', 4, 30, 24, 1, 'fps'),
    R('dim', 'Dim picture', 0, 1.2, 1),
    R('gain', 'Overlay gain', 0.2, 3, 1.2),
    C('color', 'Line color', '#cfe0ff'),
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
        const { L, gw, gh } = g;
        const cand = [];
        for (let i = 0; i < L.length; i++) if (L[i] > P.thr) cand.push(i);
        const pr = Math.min(1, P.count / Math.max(1, cand.length));
        const seed = Math.floor(c.t * 0.15);
        for (const i of cand)
          if (hash(i * 1.7 + seed * 3.1) < pr) {
            const id = i;
            pts.push({
              x: ((i % gw) + 0.5) / gw + Math.sin(c.t * P.drift + id) * 0.004 * P.drift,
              y: (((i / gw) | 0) + 0.5) / gh + Math.cos(c.t * P.drift * 0.8 + id * 1.3) * 0.004 * P.drift,
              id,
            });
          }
      }
      ctx.clearRect(0, 0, W, H);
      ctx.lineWidth = Math.max(1, H / 900);
      const asp = c.aspect;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i],
          near = [];
        for (let j = 0; j < pts.length; j++) {
          if (i === j) continue;
          const d = Math.hypot((a.x - pts[j].x) * asp, a.y - pts[j].y);
          if (d < P.dist) near.push([d, j]);
        }
        near.sort((p, q) => p[0] - q[0]);
        for (const [d, j] of near.slice(0, P.max | 0)) {
          ctx.strokeStyle = rgba(P.color, P.alpha * (1 - d / P.dist));
          ctx.beginPath();
          ctx.moveTo(a.x * W, a.y * H);
          ctx.lineTo(pts[j].x * W, pts[j].y * H);
          ctx.stroke();
        }
      }
      if (pts.length > 4)
        for (let k = 0; k < P.long; k++) {
          const sd = Math.floor(c.t * 0.4) * 13 + k * 7;
          const a = pts[Math.floor(hash(sd) * pts.length)],
            b = pts[Math.floor(hash(sd + 1) * pts.length)];
          ctx.strokeStyle = rgba(P.color, P.alpha * 0.8);
          ctx.lineWidth = Math.max(1, H / 600);
          ctx.beginPath();
          ctx.moveTo(a.x * W, a.y * H);
          ctx.lineTo(b.x * W, b.y * H);
          ctx.stroke();
        }
      ctx.fillStyle = rgba(P.color, 0.9);
      if (P.dot > 0)
        for (const p of pts) {
          ctx.beginPath();
          ctx.arc(p.x * W, p.y * H, (P.dot * H) / 540, 0, 7);
          ctx.fill();
        }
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

// ---- machine vision ---------------------------------------------------------
const visionFrag =
  REGION_GLSL +
  `
uniform sampler2D uOv;
void main(){ vec3 o=outsideCol(); o=mix(o,vec3(luma(o)),p_mono)*p_dim; float m=boxM(); vec3 c=mix(o,insideCol(),m); if(p_view>.5) c=vec3(m); vec4 ov=texture(uOv,vUv); c=mix(c,ov.rgb,ov.a); fragColor=vec4(c,1.); }`;

const VISION = {
  type: 'vision',
  label: 'Machine vision',
  cat: 'detect',
  inputs: 3,
  inputNames: REGION_INPUTS,
  desc: 'Finds things by motion, brightness, color or detail and tracks each with a numbered box. Plug a different picture into the middle port to edit what is inside the boxes.',
  frags: { main: visionFrag },
  params: [
    S('detect', 'Find', ['Motion', 'Bright areas', 'Dark areas', 'A color', 'Edges and detail'], 1),
    C('target', 'Target color', '#ff4a3d'),
    R('tol', 'Color tolerance', 0.05, 0.8, 0.3),
    R('sens', 'Sensitivity', 0.01, 0.5, 0.07),
    R('thr', 'Brightness cut', 0.05, 0.95, 0.6),
    R('min', 'Min size', 1, 80, 5, 1),
    R('maxn', 'Max boxes', 1, 40, 10, 1),
    R('merge', 'Merge nearby', 0, 4, 1, 1),
    R('hold', 'Hold', 0.3, 0.98, 0.7),
    R('smooth', 'Smoothing', 0, 0.95, 0.6),
    R('rate', 'Update rate', 4, 30, 20, 1, 'fps'),
    G('Look'),
    S('style', 'Box style', ['Outline', 'Corner brackets', 'Crosshair', 'Circle', 'Filled'], 1),
    R('line', 'Line weight', 0.5, 5, 2, 0.1),
    R('corner', 'Bracket length', 0.1, 0.5, 0.28),
    R('fill', 'Fill opacity', 0, 0.6, 0),
    S('label', 'Labels', ['None', 'ID', 'ID and score', 'Speed', 'Size'], 2),
    R('txt', 'Text size', 0.008, 0.03, 0.013, 0.001),
    B('tag', 'Label background', true),
    R('trail', 'Trail length', 0, 80, 0, 1),
    B('vel', 'Velocity arrows', false),
    S('links', 'Link boxes', ['None', 'Chain', 'Nearest'], 0),
    R('dim', 'Dim picture', 0.1, 1.2, 1),
    R('mono', 'Make grey', 0, 1, 0),
    C('color', 'Box color', '#7dffc4'),
    C('accent', 'Text color', '#ffffff'),
    ...REGION_PARAMS,
  ],
  render(c) {
    const s = c.state,
      P = c.P,
      W = c.out.w,
      H = c.out.h,
      asp = c.aspect;
    const ctx = canvasFor(c);
    if (!s.idc) {
      s.idc = 0;
      s.boxes = [];
      s.trails = {};
    }
    if (due(c, P.rate) || s.dirty) {
      const g = lumaGrid(c, 96);
      if (g) {
        const { L, gw, gh, buf } = g,
          N = L.length,
          mode = P.detect | 0;
        let mask = new Uint8Array(N);
        if (mode === 0) {
          if (!s.prev || s.prev.length !== N) {
            s.prev = L.slice();
            s.m = new Float32Array(N);
          }
          for (let i = 0; i < N; i++) {
            const d = Math.abs(L[i] - s.prev[i]);
            s.m[i] = Math.max(s.m[i] * P.hold, d > P.sens ? 1 : 0);
            s.prev[i] = L[i] * 0.5 + s.prev[i] * 0.5;
            mask[i] = s.m[i] > 0.5 ? 1 : 0;
          }
        } else if (mode === 1) for (let i = 0; i < N; i++) mask[i] = L[i] > P.thr ? 1 : 0;
        else if (mode === 2) for (let i = 0; i < N; i++) mask[i] = L[i] < 1 - P.thr ? 1 : 0;
        else if (mode === 3) {
          const t = hexRGB(P.target),
            tol = P.tol * 1.7;
          for (let y = 0; y < gh; y++)
            for (let x = 0; x < gw; x++) {
              const o = ((gh - 1 - y) * gw + x) * 4;
              const d = Math.hypot(buf[o] / 255 - t[0], buf[o + 1] / 255 - t[1], buf[o + 2] / 255 - t[2]);
              mask[y * gw + x] = d < tol ? 1 : 0;
            }
        } else
          for (let y = 1; y < gh - 1; y++)
            for (let x = 1; x < gw - 1; x++) {
              const i = y * gw + x;
              mask[i] = Math.abs(L[i + 1] - L[i - 1]) + Math.abs(L[i + gw] - L[i - gw]) > P.sens * 2.2 ? 1 : 0;
            }
        for (let k = 0; k < P.merge; k++) {
          const d = new Uint8Array(mask);
          for (let y = 1; y < gh - 1; y++)
            for (let x = 1; x < gw - 1; x++) {
              const i = y * gw + x;
              if (mask[i - 1] || mask[i + 1] || mask[i - gw] || mask[i + gw]) d[i] = 1;
            }
          mask = d;
        }
        const comps = components(mask, gw, gh, P.min)
          .sort((a, b) => b.area - a.area)
          .slice(0, P.maxn | 0);
        const prev = s.boxes,
          used = new Set(),
          out = [],
          k = 1 - P.smooth,
          dtv = 1 / Math.max(1, P.rate);
        for (const b of comps) {
          const nb = { cx: b.x + b.w / 2, cy: b.y + b.h / 2, w: b.w, h: b.h, score: Math.min(0.99, b.n / (b.area * 1.15)) };
          let best = null,
            bd = 0.14;
          for (const q of prev) {
            if (used.has(q.id)) continue;
            const d = Math.hypot((q.cx - nb.cx) * asp, q.cy - nb.cy);
            if (d < bd) {
              bd = d;
              best = q;
            }
          }
          if (best) {
            used.add(best.id);
            nb.id = best.id;
            nb.vx = (nb.cx - best.cx) / dtv;
            nb.vy = (nb.cy - best.cy) / dtv;
            nb.cx = best.cx + (nb.cx - best.cx) * k;
            nb.cy = best.cy + (nb.cy - best.cy) * k;
            nb.w = best.w + (nb.w - best.w) * k;
            nb.h = best.h + (nb.h - best.h) * k;
            nb.score = best.score * 0.7 + nb.score * 0.3;
            nb.age = best.age + 1;
          } else {
            nb.id = ++s.idc;
            nb.vx = 0;
            nb.vy = 0;
            nb.age = 0;
          }
          const tr = s.trails[nb.id] || (s.trails[nb.id] = []);
          tr.push([nb.cx, nb.cy]);
          while (tr.length > Math.max(2, P.trail | 0)) tr.shift();
          nb.seen = c.t;
          out.push(nb);
        }
        s.boxes = out;
        for (const id in s.trails)
          if (!out.some(b => b.id == id)) {
            const tr = s.trails[id];
            tr.shift();
            if (!tr.length) delete s.trails[id];
          }
      }
      ctx.clearRect(0, 0, W, H);
      const fs = Math.max(8, Math.round(H * P.txt)),
        col = a => rgba(P.color, a);
      ctx.font = `${fs}px ui-monospace,Menlo,Consolas,monospace`;
      ctx.textBaseline = 'top';
      ctx.lineWidth = Math.max(1, (H / 700) * P.line);
      ctx.lineJoin = 'miter';
      const bs = s.boxes || [],
        style = P.style | 0;
      if (P.trail > 0) {
        ctx.strokeStyle = col(0.6);
        ctx.lineWidth = Math.max(1, (H / 900) * P.line);
        for (const id in s.trails) {
          const tr = s.trails[id];
          if (tr.length < 2) continue;
          ctx.beginPath();
          tr.forEach(([x, y], i) => (i ? ctx.lineTo(x * W, y * H) : ctx.moveTo(x * W, y * H)));
          ctx.stroke();
        }
        ctx.lineWidth = Math.max(1, (H / 700) * P.line);
      }
      ctx.strokeStyle = col(0.55);
      if (P.links === 1)
        for (let i = 1; i < bs.length; i++) {
          ctx.beginPath();
          ctx.moveTo(bs[i - 1].cx * W, bs[i - 1].cy * H);
          ctx.lineTo(bs[i].cx * W, bs[i].cy * H);
          ctx.stroke();
        }
      else if (P.links === 2)
        for (const a of bs) {
          let b = null,
            bd = 9;
          for (const q of bs)
            if (q !== a) {
              const d = Math.hypot((a.cx - q.cx) * asp, a.cy - q.cy);
              if (d < bd) {
                bd = d;
                b = q;
              }
            }
          if (b) {
            ctx.beginPath();
            ctx.moveTo(a.cx * W, a.cy * H);
            ctx.lineTo(b.cx * W, b.cy * H);
            ctx.stroke();
          }
        }
      for (const b of bs) {
        const x = (b.cx - b.w / 2) * W,
          y = (b.cy - b.h / 2) * H,
          w = b.w * W,
          h = b.h * H,
          cx = b.cx * W,
          cy = b.cy * H;
        if (P.fill > 0 || style === 4) {
          ctx.fillStyle = col(style === 4 ? Math.max(P.fill, 0.22) : P.fill);
          ctx.fillRect(x, y, w, h);
        }
        ctx.strokeStyle = col(0.95);
        if (style === 0 || style === 4) ctx.strokeRect(x, y, w, h);
        else if (style === 3) {
          ctx.beginPath();
          ctx.ellipse(cx, cy, w / 2, h / 2, 0, 0, 7);
          ctx.stroke();
        } else {
          const L = Math.min(w, h) * (style === 2 ? 0.22 : P.corner);
          for (const [px, py, dx, dy] of [
            [x, y, 1, 1],
            [x + w, y, -1, 1],
            [x, y + h, 1, -1],
            [x + w, y + h, -1, -1],
          ]) {
            ctx.beginPath();
            ctx.moveTo(px, py + dy * L);
            ctx.lineTo(px, py);
            ctx.lineTo(px + dx * L, py);
            ctx.stroke();
          }
          if (style === 2) {
            const r = Math.min(w, h) * 0.12;
            ctx.beginPath();
            ctx.moveTo(cx - r, cy);
            ctx.lineTo(cx + r, cy);
            ctx.moveTo(cx, cy - r);
            ctx.lineTo(cx, cy + r);
            ctx.stroke();
          }
        }
        if (P.vel) {
          const ex = cx + b.vx * W * 0.25,
            ey = cy + b.vy * H * 0.25;
          if (Math.hypot(ex - cx, ey - cy) > 3) {
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(ex, ey);
            ctx.stroke();
            const an = Math.atan2(ey - cy, ex - cx);
            ctx.beginPath();
            ctx.moveTo(ex, ey);
            ctx.lineTo(ex - Math.cos(an - 0.5) * fs, ey - Math.sin(an - 0.5) * fs);
            ctx.moveTo(ex, ey);
            ctx.lineTo(ex - Math.cos(an + 0.5) * fs, ey - Math.sin(an + 0.5) * fs);
            ctx.stroke();
          }
        }
        const lab = P.label | 0;
        if (lab) {
          const id = String(b.id).padStart(3, '0'),
            sp = Math.hypot(b.vx * asp, b.vy);
          const txt =
            lab === 1
              ? 'ID ' + id
              : lab === 2
                ? `ID ${id}  ${b.score.toFixed(2)}`
                : lab === 3
                  ? `${(sp * 100).toFixed(1)} u/s`
                  : `${Math.round(b.w * W)}x${Math.round(b.h * H)}`;
          const tw = ctx.measureText(txt).width + 6,
            ty = Math.max(0, y - fs - 4);
          if (P.tag) {
            ctx.fillStyle = 'rgba(0,0,0,.6)';
            ctx.fillRect(x, ty, tw, fs + 4);
            ctx.fillStyle = col(1);
            ctx.fillRect(x, ty, 2, fs + 4);
          }
          ctx.fillStyle = rgba(P.accent, 1);
          ctx.fillText(txt, x + 4, ty + 2);
        }
      }
      s.tex = c.eng.upload(s.tex, s.cv);
      drawMask(
        c,
        bs.map(b => ({ x: b.cx - b.w / 2, y: b.cy - b.h / 2, w: b.w, h: b.h })),
      );
      s.dirty = false;
    }
    c.run('main', c.out, regionUniforms(c), { uOv: s.tex, uMk: s.mk });
  },
};

export const OVERLAY_NODES = [
  VISION,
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
