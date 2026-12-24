// Source nodes: footage (demo scenes or your own file), camera, and text.
import { R, S, C, B, T, G } from './kit.js';
import { drawDemo, demoClip, SCENES } from './demo.js';

export const FIT = `
uniform vec2 uMediaSize; uniform float uHasBg;
void main(){
  float M=uMediaSize.x/uMediaSize.y; float A=uAspect; vec2 s;
  if(p_fit<.5) s=A>M?vec2(1.,M/A):vec2(A/M,1.); else s=A>M?vec2(A/M,1.):vec2(1.,M/A);
  vec2 q=vUv-.5; q.x*=A; q=rot(radians(p_rotate))*q; q/=p_zoom; q-=vec2(p_x,p_y); q.x/=A;
  vec2 uv=q*s+.5; if(p_flip>.5)uv.x=1.-uv.x;
  bool outside=(uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.); vec3 c=outside?vec3(0.):texture(uIn0,uv).rgb; c=(c-.5)*p_contrast+.5; c=max(c*p_gain,0.); if(outside&&uHasBg>.5&&uHasBg<1.5) c=texture(uIn1,vUv).rgb; if(uHasBg>1.5){ vec3 pt=texture(uIn1,vUv).rgb; c=c+pt*(1.-clamp(c,0.,1.)*.5); } fragColor=vec4(c,1.);
}`;
export const fitParams = (fit = 0) => [
  S('fit', 'Fit', ['Fill frame', 'Show all'], fit),
  R('zoom', 'Zoom', 0.3, 4, 1),
  R('rotate', 'Rotate', -180, 180, 0, 1, '°'),
  R('x', 'Shift X', -1, 1, 0),
  R('y', 'Shift Y', -1, 1, 0),
  B('flip', 'Mirror'),
  R('gain', 'Brightness', 0.2, 3, 1),
  R('contrast', 'Contrast', 0.4, 3, 1),
];

// what is plugged into a clip's port: 0 nothing, 1 a picture (shown around the clip), 2 particles (shown over it)
const behind = c => (c.ins[0]?.pop ? 2 : c.ins[0] ? 1 : 0);
export function uploadFit(c, source, w, h, still) {
  const s = c.state;
  s.clip = null;
  // a picture or video bigger than the frame gets smaller copies too, so it shrinks smoothly
  const mips = w > c.out.w * 1.25 || h > c.out.h * 1.25;
  if (!still || s.upKey !== still || s.upMips !== mips) {
    s.tex = c.eng.upload(s.tex, source, null, mips);
    s.upKey = still;
    s.upMips = mips;
  }
  c.run('main', c.out, { uMediaSize: [w, h], uHasBg: behind(c) }, { uIn0: s.tex, uIn1: c.ins[0]?.tex });
}

// A video's current frame. Going back to its start, a video has no frame to give for a moment: the last one stays
// up meanwhile, where it used to blink black once per loop. False until the video has shown its first frame.
export function showVideo(c, v) {
  const s = c.state;
  if (v.readyState >= 2 && v.videoWidth > 0) {
    uploadFit(c, v, v.videoWidth, v.videoHeight, null);
    s.clip = v;
    s.clipSize = [v.videoWidth, v.videoHeight];
    return true;
  }
  if (s.clip !== v || !s.tex) return false;
  c.run('main', c.out, { uMediaSize: s.clipSize, uHasBg: behind(c) }, { uIn0: s.tex, uIn1: c.ins[0]?.tex });
  return true;
}

// Speed, trim and stepping through a clip by hand. A clip looping by itself is left to the browser, which does it
// without a gap; a trimmed one is sent back to its start from here.
function steer(m, P) {
  const el = m.el,
    d = el.duration;
  if (!(d > 0) || !Number.isFinite(d)) return;
  const a = Math.min(P.vin / 100, 0.99) * d,
    b = Math.max(a + 0.08, (P.vout / 100) * d),
    whole = P.vin <= 0 && P.vout >= 100;
  if (el.playbackRate !== P.vrate) el.playbackRate = P.vrate;
  el.loop = whole && P.vend < 0.5;
  if (!P.vplay) {
    m.held = true;
    if (!el.paused) el.pause();
    const t = Math.min(a + ((b - a) * P.vpos) / 100, d - 0.04);
    if (!el.seeking && Math.abs(el.currentTime - t) > 0.02) el.currentTime = t;
    return;
  }
  const over = el.ended || (!whole && el.currentTime >= b - 0.02);
  if (over && P.vend > 0.5) {
    m.held = true;
    if (!el.paused) el.pause();
    return;
  }
  if (!el.seeking && (over || el.currentTime < a - 0.1)) el.currentTime = a;
  if (m.held) {
    m.held = false;
    if (P.vend > 0.5 && over) el.currentTime = a;
    el.play().catch(() => {});
  }
}

export function demoCanvas(c, scene, t) {
  // drawn at the frame's own size (up to 2560 on the long side), so the demo scenes are as sharp as the frame
  const s = c.state,
    k = Math.min(1, 2560 / Math.max(c.out.w, c.out.h)),
    w = Math.round(c.out.w * k),
    h = Math.round(c.out.h * k);
  if (!s.cv) s.cv = document.createElement('canvas');
  if (s.cv.width !== w || s.cv.height !== h) {
    s.cv.width = w;
    s.cv.height = h;
  }
  drawDemo(s.cv.getContext('2d'), w, h, t, scene);
  return s.cv;
}

export const SOURCE_NODES = [
  {
    type: 'media',
    label: 'Footage',
    cat: 'src',
    inputs: 1,
    optionalInput: true,
    inputNames: ['picture behind'],
    desc: 'Built-in demo scenes, or load your own image or video. Optionally plug a picture into the left port to show behind it when the footage does not fill the frame (set Fit to Show all). Particles plugged in there fly in front of it instead.',
    params: [
      S('src', 'Source', ['Demo scene', 'My file'], 0),
      S('scene', 'Demo scene', SCENES, 0),
      ...fitParams(0),
      ...[
        { ...G('Video'), k: 'vgroup' },
        B('vplay', 'Play', true),
        R('vpos', 'Move through the clip', 0, 100, 0, 0.1, '%'),
        R('vrate', 'Speed', 0.1, 4, 1, 0.05, '×'),
        R('vin', 'Start at', 0, 100, 0, 0.1, '%'),
        R('vout', 'End at', 0, 100, 100, 0.1, '%'),
        S('vend', 'At the end', ['Start again', 'Stop on the last frame'], 0),
      ].map(p => ({ ...p, when: P => P.src > 0.5 && P.isvid === true && (p.k !== 'vpos' || !P.vplay) })),
    ],
    actions: [{ id: 'load', label: 'Load image or video…' }],
    frag: FIT,
    render(c) {
      const m = c.app.inputs.media.get(c.node.id);
      if (c.P.src > 0.5 && m) {
        const el = m.el;
        if (m.kind === 'video') {
          c.node.params.isvid = true; // its video settings show only for a video
          steer(m, c.P);
          if (!showVideo(c, el)) c.run('main', c.out, { uMediaSize: [16, 9], uHasBg: behind(c) }, { uIn0: null, uIn1: c.ins[0]?.tex });
        } else ((c.node.params.isvid = false), uploadFit(c, el, el.naturalWidth, el.naturalHeight, el));
        return;
      }
      // a filmed demo scene goes up as it is, once its first frame is in. If the browser would not start it, the
      // holding frame asks for a tap instead: a clip frozen on its first frame looks like a still that broke
      const v = demoClip(c.P.scene);
      if (v && !v.refused && showVideo(c, v)) return;
      const cv = demoCanvas(c, c.P.scene, c.t);
      uploadFit(c, cv, cv.width, cv.height, null);
    },
  },

  {
    type: 'camera',
    label: 'Camera',
    cat: 'src',
    inputs: 1,
    optionalInput: true,
    inputNames: ['picture behind'],
    desc: 'Live webcam. Starts only when you press the button; frames never leave your device. Optionally plug a picture into the left port to show behind it (Fit: Show all).',
    params: [
      S('facing', 'Lens', ['Front (selfie)', 'Rear'], 0),
      ...fitParams(0).map(p => (p.k === 'flip' ? B('flip', 'Mirror', true) : p)),
    ],
    actions: [{ id: 'camera', label: 'Start camera' }],
    frag: FIT,
    render(c) {
      const v = c.app.inputs.video;
      if (c.app.inputs.cameraOn && showVideo(c, v)) return;
      const cv = demoCanvas(c, 2, c.t);
      uploadFit(c, cv, cv.width, cv.height, null);
    },
  },

  {
    type: 'text',
    label: 'Text',
    cat: 'src',
    inputs: 0,
    desc: 'Titles and small paragraphs. Blend onto footage with Composite.',
    params: [
      T('title', 'Title', 'Wave of Eternity'),
      R('tsize', 'Title size', 0.01, 0.3, 0.06),
      R('tx', 'Title X', 0, 1, 0.08),
      R('ty', 'Title Y', 0, 1, 0.09),
      T('body', 'Body text', 'Pure and clean, a treasure true\nSparkling droplets, crystal bright\nReflecting sun’s warm, golden light', 5),
      R('bsize', 'Body size', 0.008, 0.1, 0.02),
      R('bx', 'Body X', 0, 1, 0.08),
      R('by', 'Body Y', 0, 1, 0.16),
      S('font', 'Font', ['Sans', 'Mono', 'Serif', 'Condensed'], 0),
      S('weight', 'Weight', ['Light', 'Regular', 'Bold'], 1),
      R('lead', 'Line spacing', 1, 2.5, 1.5),
      R('track', 'Letter spacing', 0, 12, 0, 0.5, 'px'),
      C('color', 'Text color', '#ffffff'),
      C('bg', 'Background', '#000000'),
    ],
    frag: `void main(){ fragColor=vec4(texture(uIn0,vUv).rgb,1.); }`,
    render(c) {
      const s = c.state,
        P = c.P,
        W = c.out.w,
        H = c.out.h;
      const key = JSON.stringify([P, W, H]);
      if (s.key !== key) {
        s.key = key;
        if (!s.cv) s.cv = document.createElement('canvas');
        s.cv.width = W;
        s.cv.height = H;
        const g = s.cv.getContext('2d');
        g.fillStyle = P.bg;
        g.fillRect(0, 0, W, H);
        g.fillStyle = P.color;
        g.textBaseline = 'top';
        const fam = [
          '-apple-system,Segoe UI,Helvetica,Arial,sans-serif',
          'ui-monospace,Menlo,Consolas,monospace',
          'Georgia,Times New Roman,serif',
          'Impact,Haettenschweiler,Arial Narrow,sans-serif',
        ][P.font | 0];
        const wt = [300, 400, 700][P.weight | 0];
        try {
          g.letterSpacing = (P.track || 0) + 'px';
        } catch {
          /* older browsers */
        }
        const draw = (text, size, x, y, lead) => {
          g.font = `${wt} ${Math.round(size * H)}px ${fam}`;
          String(text || '')
            .split('\n')
            .forEach((ln, i) => g.fillText(ln, x * W, y * H + i * size * H * lead));
        };
        draw(P.title, P.tsize, P.tx, P.ty, 1.1);
        draw(P.body, P.bsize, P.bx, P.by, P.lead);
        s.tex = c.eng.upload(s.tex, s.cv);
      }
      c.run('main', c.out, {}, { uIn0: s.tex });
    },
  },
];
