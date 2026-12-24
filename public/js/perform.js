// Playing live: a panel of big sliders, buttons and pads under the picture, and the picture on its own on a second
// screen or a projector. The panel is made from the Knob, Button and XY pad signals in the project, so whatever they
// are wired to moves, and the project keeps them.
import { NODE_TYPES } from './nodes.js';
import { paramsOf, shown } from './kit.js';

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const nameOf = n => n.name || NODE_TYPES[n.type].label;

export function setupPanel({ box, graph, commit, sync, press }) {
  let open = false,
    editing = false;
  const G = () => graph();
  // what a control moves
  const wires = id => {
    const out = [];
    for (const n of G().nodes.values())
      for (const m of n.mods || [])
        if (m.src === id) {
          const p = paramsOf(NODE_TYPES[n.type], n).find(q => q.k === m.p);
          out.push({ n, m, text: nameOf(n) + ': ' + (p?.l || m.p) });
        }
    return out;
  };
  function chooser(src, done) {
    const s = el('select');
    s.setAttribute('aria-label', 'What this moves');
    s.append(new Option('Also move…', ''));
    for (const n of G().nodes.values()) {
      const def = NODE_TYPES[n.type],
        ps = paramsOf(def, n).filter(p => p.t === 'range' && shown(p, n.params));
      if (def.evalMod || !ps.length) continue;
      const g = el('optgroup');
      g.label = nameOf(n);
      for (const p of ps) g.append(new Option(p.l, n.id + '|' + p.k));
      s.append(g);
    }
    s.addEventListener('change', () => {
      if (!s.value) return;
      const [id, k] = s.value.split('|'),
        n = G().nodes.get(+id),
        p = paramsOf(NODE_TYPES[n.type], n).find(q => q.k === k);
      // the control sweeps the setting's whole range: the setting itself goes to its lowest, and the control adds to it
      const was = n.params[k],
        m = G().bind(n.id, k, src.id, 1);
      if (!m) return;
      m.mode = 'add';
      n.params[k] = p.min;
      if (src.type !== 'button' && src.params.value !== undefined) src.params.value = (was - p.min) / (p.max - p.min || 1);
      done();
    });
    return s;
  }
  const changed = () => {
    sync();
    commit();
    draw();
  };
  function card(ns, title, body, cls) {
    const c = el('div', 'pf-card ' + cls),
      head = el('div', 'pf-head'),
      n = ns[0],
      name = el('input');
    name.type = 'text';
    name.value = title;
    name.maxLength = 40;
    name.setAttribute('aria-label', 'Name of this control');
    name.readOnly = !editing;
    name.addEventListener('change', () => {
      for (const q of ns) q.name = name.value.trim() + (ns.length > 1 ? (q.params.way ? ' up' : ' across') : '');
      changed();
    });
    head.append(name);
    c.append(head, body);
    if (editing) {
      const x = el('button', 'pf-x', 'Remove');
      x.addEventListener('click', () => {
        for (const q of ns) G().remove(q.id);
        changed();
      });
      head.append(x);
    }
    for (const q of ns) {
      const w = wires(q.id),
        row = el('div', 'pf-wires');
      if (ns.length > 1) row.append(el('b', '', q.params.way ? 'Up' : 'Across'));
      for (const { n: to, m, text } of w) {
        const t = el('span', 'pf-to', text);
        if (editing) {
          const cut = el('button', '', '×');
          cut.setAttribute('aria-label', 'Stop moving ' + text);
          cut.addEventListener('click', () => {
            // leave the setting where the control had it
            const p = paramsOf(NODE_TYPES[to.type], to).find(z => z.k === m.p);
            if (p && m.mode === 'add' && q.params.value !== undefined)
              to.params[m.p] = Math.min(p.max, Math.max(p.min, to.params[m.p] + q.params.value * m.amt * (p.max - p.min)));
            G().unbind(to.id, m.p, m.src);
            changed();
          });
          t.append(cut);
        }
        row.append(t);
      }
      if (editing || !w.length) {
        const s = chooser(q, changed);
        if (!w.length) s.options[0].textContent = 'Choose what it moves…';
        row.append(s);
      }
      if (row.childNodes.length) c.append(row);
    }
    return n && c;
  }
  // drag anywhere on a control; the value is kept in the node, and saved when the finger lifts
  function drag(e, move, end) {
    e.addEventListener('pointerdown', v => {
      v.preventDefault();
      e.setPointerCapture?.(v.pointerId);
      const at = q => {
        const r = e.getBoundingClientRect();
        move(Math.min(1, Math.max(0, (q.clientX - r.left) / r.width)), Math.min(1, Math.max(0, 1 - (q.clientY - r.top) / r.height)));
      };
      at(v);
      e.onpointermove = at;
      const up = () => {
        e.onpointermove = e.onpointerup = e.onpointercancel = null;
        end?.();
        commit();
      };
      e.onpointerup = e.onpointercancel = up;
    });
  }
  function slider(n) {
    const s = el('div', 'pf-slider'),
      fill = el('i'),
      show = () => {
        fill.style.width = n.params.value * 100 + '%';
        s.setAttribute('aria-valuenow', String(Math.round(n.params.value * 100)));
      };
    s.append(fill);
    s.tabIndex = 0;
    s.setAttribute('role', 'slider');
    s.setAttribute('aria-label', nameOf(n));
    s.setAttribute('aria-valuemin', '0');
    s.setAttribute('aria-valuemax', '100');
    s.addEventListener('keydown', e => {
      const d = { ArrowRight: 0.05, ArrowUp: 0.05, ArrowLeft: -0.05, ArrowDown: -0.05 }[e.key];
      if (!d) return;
      e.preventDefault();
      n.params.value = Math.min(1, Math.max(0, n.params.value + d));
      show();
      commit();
    });
    drag(s, x => {
      n.params.value = x;
      show();
    });
    show();
    return s;
  }
  function button(n) {
    const b = el('button', 'pf-button', (n.params.mode | 0) === 1 ? 'On / off' : 'Press');
    b.type = 'button';
    b.addEventListener('pointerdown', () => {
      press(n);
      b.classList.add('hit');
      setTimeout(() => b.classList.remove('hit'), 160);
    });
    b.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') press(n);
    });
    return b;
  }
  function pad(ns) {
    const s = el('div', 'pf-pad'),
      dot = el('i'),
      of = w => ns.filter(n => (n.params.way | 0) === w),
      show = () => {
        dot.style.left = (of(0)[0]?.params.value ?? 0.5) * 100 + '%';
        dot.style.top = 100 - (of(1)[0]?.params.value ?? 0.5) * 100 + '%';
      };
    s.append(dot);
    drag(
      s,
      (x, y) => {
        for (const n of of(0)) n.params.value = x;
        for (const n of of(1)) n.params.value = y;
        for (const n of of(2)) n.params.value = 1;
        show();
      },
      () => {
        for (const n of of(2)) n.params.value = 0;
        for (const n of ns) if (n.params.back && (n.params.way | 0) < 2) n.params.value = 0.5;
        show();
      },
    );
    show();
    return s;
  }
  function add(kind) {
    const g = G(),
      out = g.output(),
      y = Math.max(...[...g.nodes.values()].map(n => n.y)) + 170,
      x = Math.min(...[...g.nodes.values()].map(n => n.x));
    if (kind === 'pad') {
      const used = new Set([...g.nodes.values()].filter(n => n.type === 'padsig').map(n => n.params.pad | 0));
      let k = 1;
      while (used.has(k) && k < 8) k++;
      for (const way of [0, 1])
        g.add('padsig', { x: x + way * 170, y, params: { pad: k, way }, name: `Pad ${k} ${way ? 'up' : 'across'}` });
    } else {
      const k = [...g.nodes.values()].filter(n => n.type === kind).length + 1;
      g.add(kind, { x: x + (out ? 0 : 1), y, name: (kind === 'knob' ? 'Slider ' : 'Button ') + k });
    }
    editing = true;
    changed();
  }
  function draw() {
    if (!open) return;
    const all = [...G().nodes.values()],
      pads = new Map();
    for (const n of all) if (n.type === 'padsig') pads.set(n.params.pad | 0, [...(pads.get(n.params.pad | 0) || []), n]);
    const list = el('div', 'pf-list');
    for (const n of all) if (n.type === 'knob') list.append(card([n], nameOf(n), slider(n), 'is-slider'));
    for (const n of all) if (n.type === 'button') list.append(card([n], nameOf(n), button(n), 'is-button'));
    for (const [k, ns] of pads)
      list.append(
        card(
          ns.sort((a, b) => a.params.way - b.params.way),
          (ns[0].name || 'Pad ' + k).replace(/ (across|up)$/, ''),
          pad(ns),
          'is-pad',
        ),
      );
    if (!list.childNodes.length)
      list.append(
        el('p', 'pf-none', 'No controls yet. Add a slider, a button or a pad, then choose what it moves. They stay in this project.'),
      );
    const bar = el('div', 'pf-bar');
    for (const [t, k] of [
      ['+ Slider', 'knob'],
      ['+ Button', 'button'],
      ['+ Pad', 'pad'],
    ]) {
      const b = el('button', 'chip', t);
      b.addEventListener('click', () => add(k));
      bar.append(b);
    }
    const ed = el('button', 'chip', editing ? 'Done' : 'Edit');
    ed.setAttribute('aria-pressed', String(editing));
    ed.addEventListener('click', () => {
      editing = !editing;
      draw();
    });
    const x = el('button', 'chip', '✕');
    x.setAttribute('aria-label', 'Close the panel');
    x.addEventListener('click', () => set(false));
    bar.append(el('span', 'grow'), ed, x);
    const top = box.scrollTop;
    box.replaceChildren(bar, list);
    box.scrollTop = top;
  }
  function set(on) {
    open = on;
    box.hidden = !on;
    document.body.classList.toggle('performing', on);
    draw();
  }
  return {
    set,
    draw,
    get open() {
      return open;
    },
  };
}

// The picture alone in a window of its own, to drag to a projector or a second monitor. The window is drawn from the
// app's own, so nothing is worked out twice.
export function secondScreen(title) {
  const w = window.open('', 'spectra-screen', 'popup,width=960,height=540');
  if (!w) return null;
  const d = w.document;
  d.title = title;
  d.body.replaceChildren();
  d.body.style.cssText = 'margin:0;background:#000;overflow:hidden;cursor:none';
  const cv = d.createElement('canvas');
  cv.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;object-fit:contain';
  const tip = d.createElement('p');
  tip.textContent = 'Drag this window to the other screen, then click it for full screen';
  tip.style.cssText =
    'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);margin:0;padding:10px 16px;background:#000c;color:#fff;font:600 15px system-ui;white-space:nowrap';
  d.body.append(cv, tip);
  const full = () => {
    tip.remove();
    if (d.fullscreenElement) d.exitFullscreen?.();
    else d.documentElement.requestFullscreen?.().catch(() => {});
  };
  d.addEventListener('click', full);
  const g = cv.getContext('2d');
  return {
    win: w,
    get closed() {
      return w.closed;
    },
    // from: the app's canvas with the picture drawn across it, in the box x, y, w, h
    draw(from, x, y, pw, ph) {
      if (cv.width !== pw || cv.height !== ph) {
        cv.width = pw;
        cv.height = ph;
      }
      g.drawImage(from, x, y, pw, ph, 0, 0, pw, ph);
    },
    close: () => w.close(),
  };
}
