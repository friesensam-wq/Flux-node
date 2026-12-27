// How a computer screen is shared out between the node map, the settings and the picture. A tall or square picture gets a
// column of its own with the settings in another beside it, both the full height; a wide one goes across the top right
// with the settings under it. The lines between them can be dragged, and where they were put is remembered.
// The stylesheet does the placing (the end of orbit.css); this sets the sizes it reads. Phones have their own layout.
const KEY = 'spectra-panels',
  MAP = 340, // the node map is never made narrower than this
  root = document.documentElement;
const $ = s => document.querySelector(s);

let saved = {};
try {
  saved = JSON.parse(localStorage.getItem(KEY)) || {};
} catch {}
const keep = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {}
};
const clamp = (v, a, b) => Math.max(a, Math.min(Math.max(a, b), v));
export const columns = () => innerWidth >= 1180 && $('#stage').dataset.shape === 'tall';
const open = () => !$('#inspector').querySelector('.insp-empty');

// what each size would be on this screen if nobody had touched it
function own(aspect) {
  const W = innerWidth,
    H = innerHeight - 48;
  return {
    set: clamp(W * 0.23, 320, 400),
    pic: clamp((H - 146) * aspect + 27, 300, W * 0.29),
    side: clamp(W * 0.33, 400, 600),
    high: H * 0.38,
  };
}
let aspect = 16 / 9;
function sizes() {
  const o = own(aspect),
    W = innerWidth,
    H = innerHeight - 48,
    v = { ...o };
  for (const k in o) if (Number.isFinite(saved[k])) v[k] = saved[k];
  v.pic = clamp(v.pic, 220, W - MAP - 280);
  v.set = clamp(v.set, 280, W - MAP - v.pic);
  v.side = clamp(v.side, 320, W - MAP);
  v.high = clamp(v.high, 120, H - 260);
  return v;
}
export function layOut(a) {
  if (a) aspect = a;
  $('#stage').dataset.shape = aspect <= 1.05 ? 'tall' : 'wide';
  const v = sizes();
  for (const k in v) root.style.setProperty('--p-' + k, Math.round(v[k]) + 'px');
  for (const s of document.querySelectorAll('.split')) {
    s.setAttribute('aria-orientation', s.classList.contains('mid') && !columns() ? 'horizontal' : 'vertical');
  }
}

// moving a line by d pixels, from the sizes it had when it was picked up
function move(which, d, from) {
  const W = innerWidth;
  if (which === 'edge') {
    if (!columns()) saved.side = clamp(from.side - d, 320, W - MAP);
    else if (open()) saved.set = clamp(from.set - d, 280, W - MAP - from.pic);
    else saved.pic = clamp(from.pic - d, 220, W - MAP - 280);
  } else if (columns()) {
    // between the settings and the picture: what one gains the other gives, and the map stays as it is
    const x = clamp(d, 280 - from.set, from.pic - 220);
    saved.set = from.set + x;
    saved.pic = from.pic - x;
  } else saved.high = clamp(from.high + d, 120, innerHeight - 48 - 260);
  layOut();
}
export function dividers(onDone) {
  const side = $('.side');
  for (const [which, label] of [
    ['edge', 'Make the node map wider or narrower'],
    ['mid', 'Make the picture bigger or smaller'],
  ]) {
    const s = document.createElement('div');
    s.className = 'split ' + which;
    s.tabIndex = 0;
    s.title = 'Drag to resize. Double-click to put it back.';
    s.setAttribute('role', 'separator');
    s.setAttribute('aria-label', label);
    const flat = () => which === 'mid' && !columns();
    s.addEventListener('pointerdown', e => {
      if (e.button) return;
      e.preventDefault();
      s.setPointerCapture(e.pointerId);
      const at = flat() ? e.clientY : e.clientX,
        from = sizes();
      s.classList.add('on');
      const go = ev => move(which, (flat() ? ev.clientY : ev.clientX) - at, from),
        end = () => {
          s.classList.remove('on');
          s.removeEventListener('pointermove', go);
          keep();
          onDone?.();
        };
      s.addEventListener('pointermove', go);
      s.addEventListener('lostpointercapture', end, { once: true });
    });
    s.addEventListener('dblclick', () => {
      for (const k of !columns() ? [which === 'mid' ? 'high' : 'side'] : ['set', 'pic']) delete saved[k];
      keep();
      layOut();
    });
    s.addEventListener('keydown', e => {
      const d = { ArrowLeft: -24, ArrowUp: -24, ArrowRight: 24, ArrowDown: 24 }[e.key];
      if (!d) return;
      e.preventDefault();
      e.stopPropagation();
      move(which, d, sizes());
      keep();
    });
    side.append(s);
  }
  addEventListener('resize', () => layOut());
}
