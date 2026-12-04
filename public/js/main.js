import { SCANS, parseScan } from './scan.js';
import { putFile, getFile, delFile, allKeys, newKey } from './store.js';
import { Engine } from './engine.js';
import { Graph, Runner, History, ASPECTS } from './graph.js';
import { Editor, NODE_W } from './editor.js';
import { Inputs } from './inputs.js';
import { LOOKS, surprise } from './looks.js';
import { NODE_TYPES } from './nodes.js';
import { isSigDef } from './kit.js';

const $ = s => document.querySelector(s);
const STORE = 'flux3-graph';
const toastEl = $('#toast');
let toastT;
function toast(msg, ms = 4200) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => toastEl.classList.remove('show'), ms);
}

let eng;
try {
  eng = new Engine($('#gl'));
} catch (e) {
  $('#fatal').hidden = false;
  $('#fatal p').textContent = e.message + ' Flux needs WebGL 2, which current Chrome, Edge, Firefox and Safari provide.';
  throw e;
}

const inputs = new Inputs(toast);
const app = { inputs };
let graph = new Graph();
try {
  const raw = localStorage.getItem(STORE);
  if (raw) graph = Graph.from(JSON.parse(raw));
} catch {
  /* private mode */
}
if (graph.nodes.size < 2) (LOOKS[0].build(graph), ensureOutput());
function ensureOutput() {
  if (!graph.output()) graph.add('output', { x: 1400, y: 0 });
}
ensureOutput();

const runner = new Runner(eng, graph, app);
const history = new History();
history.reset(graph.toJSON());

let saveT;
function persist() {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify(graph.toJSON()));
    } catch {
      /* storage full or blocked */
    }
  }, 250);
}
function updateHistoryButtons() {
  $('#undo').disabled = !history.canUndo;
  $('#redo').disabled = !history.canRedo;
}
function commit() {
  history.push(graph.toJSON());
  updateHistoryButtons();
  persist();
  updateViewerBar();
}
function replaceGraph(next) {
  graph.nodes = next.nodes;
  graph.nextId = next.nextId;
  graph.viewId = next.viewId;
  graph.cfg = next.cfg;
  ensureOutput();
  syncConfigUI();
  editor.sync();
  updateViewerBar();
}
function restore(json) {
  if (!json) return;
  replaceGraph(Graph.from(json));
  persist();
  updateHistoryButtons();
}

const editor = new Editor({
  pane: $('#graph'),
  world: $('#world'),
  nodesEl: $('#nodes'),
  svg: $('#cables'),
  inspector: $('#inspector'),
  menu: $('#menu'),
  graph,
  cb: {
    commit,
    toast,
    onView: () => {
      updateViewerBar();
      commit();
    },
    onSelect: id => buildMode.reveal(id),
    onEmpty: empty => {
      $('#empty').hidden = !empty;
    },
    live: () => persist(),
    action: handleAction,
    actionLabel: (n, a) =>
      a.id === 'camera'
        ? inputs.cameraOn
          ? 'Stop camera'
          : 'Start camera'
        : a.id === 'mic'
          ? inputs.mic
            ? 'Microphone is on'
            : a.label
          : a.id === 'footsound'
            ? inputs.footOn
              ? 'Using the video’s sound'
              : a.label
            : a.id === 'hand'
              ? inputs.handOn
                ? 'Hand tracking is on'
                : a.label
              : a.id === 'load'
                ? inputs.media.get(n.id)
                  ? 'Replace file: ' + inputs.media.get(n.id).name.slice(0, 22)
                  : a.label
                : a.label,
  },
});
inputs.onChange = () => editor.renderInspector();

// ---------- files kept on this device ----------
// graph.cfg.files maps a node id to a file saved in the browser's storage, so footage and scans survive a reload.
async function keepFile(n, rec) {
  try {
    const key = newKey();
    await putFile(key, { ...rec, type: n.type });
    graph.cfg.files = { ...(graph.cfg.files || {}), [n.id]: key };
    return true;
  } catch {
    return false;
  }
}
function forgetFile(id) {
  if (graph.cfg.files?.[id]) {
    const f = { ...graph.cfg.files };
    delete f[id];
    graph.cfg.files = f;
  }
}
async function restoreFiles() {
  const map = graph.cfg.files || {};
  const used = new Set();
  let count = 0;
  for (const [id, key] of Object.entries(map)) {
    const n = graph.nodes.get(+id);
    if (!n) continue;
    let rec;
    try {
      rec = await getFile(key);
    } catch {
      return;
    }
    if (!rec || rec.type !== n.type) continue;
    used.add(key);
    try {
      if (rec.kind === 'media') {
        await inputs.loadFile(n.id, new File([rec.blob], rec.name, { type: rec.blob.type }));
        count++;
      } else if (rec.kind === 'scan') {
        SCANS.set(n.id, { ...rec.scan, ver: Date.now() + count });
        count++;
      }
    } catch {
      /* unreadable now: leave the node on its demo */
    }
  }
  if (count) {
    editor.renderInspector();
    toast(count === 1 ? 'Your saved file is back.' : `Your ${count} saved files are back.`, 1800);
  }
  try {
    for (const k of await allKeys()) if (!used.has(k)) await delFile(k);
  } catch {
    /* storage unavailable */
  } // drop files no project uses any more
}

// ---------- node actions ----------
const filePick = $('#file-pick');
let pickFor = null;
filePick.addEventListener('change', async () => {
  const f = filePick.files[0];
  filePick.value = '';
  if (!f || pickFor == null) return;
  const n = graph.nodes.get(pickFor);
  pickFor = null;
  if (!n) return;
  toast('Loading ' + f.name + '…');
  try {
    const name = await inputs.loadFile(n.id, f);
    n.params.src = 1;
    editor.renderInspector();
    const kept = await keepFile(n, { kind: 'media', name: f.name, blob: f });
    commit();
    toast(
      kept
        ? `Loaded ${name}. It's kept on this device, so it's still here after a reload.`
        : `Loaded ${name}. It was too big to keep, so load it again after a reload.`,
    );
  } catch (e) {
    toast(e.message);
  }
});
const scanPick = $('#scan-pick');
let scanFor = null;
scanPick.addEventListener('change', async () => {
  const f = scanPick.files[0];
  scanPick.value = '';
  if (!f || scanFor == null) return;
  const n = graph.nodes.get(scanFor);
  scanFor = null;
  if (!n) return;
  toast('Reading ' + f.name + '… big scans can take a few seconds.');
  try {
    await new Promise(r => setTimeout(r, 30));
    const sc = await parseScan(f);
    SCANS.set(n.id, sc);
    const kept = await keepFile(n, { kind: 'scan', name: sc.name, scan: { pos: sc.pos, col: sc.col, n: sc.n, name: sc.name } });
    commit();
    toast(
      `Loaded ${sc.name} (${Math.round(sc.n / 1000)}k points). ` +
        (kept ? 'It’s kept on this device.' : 'It was too big to keep, so load it again after a reload.'),
    );
  } catch (e) {
    toast(e.message || 'Could not read that file.');
  }
});
// "Upload 3D scan" buttons: reuse the scan node if there is one, otherwise add one wired to the output, then open the file picker
function uploadScan() {
  let n = [...graph.nodes.values()].find(q => q.type === 'scan3d');
  if (!n) {
    const out = graph.output();
    n = graph.add('scan3d', { x: (out?.x ?? 600) - 320, y: (out?.y ?? 0) + 220 });
    if (out) graph.connect(n.id, out.id, 0);
    editor.sync();
    commit();
  }
  scanFor = n.id;
  scanPick.click();
}
for (const id of ['#scan-up', '#scan-up2']) $(id)?.addEventListener('click', uploadScan);
async function handleAction(n, id) {
  try {
    if (id === 'loadscan') {
      scanFor = n.id;
      scanPick.click();
    } else if (id === 'demoscan') {
      SCANS.delete(n.id);
      forgetFile(n.id);
      commit();
      toast('Back to the demo street.');
    } else if (id === 'load') {
      pickFor = n.id;
      filePick.click();
    } else if (id === 'camera') {
      if (inputs.cameraOn) inputs.stopCamera();
      else {
        await inputs.startCamera(n.params.facing > 0.5 ? 'environment' : 'user');
        toast('Camera is on. Frames are processed here and never uploaded.');
      }
    } else if (id === 'mic') {
      await inputs.startMic();
      n.params.src = NODE_TYPES[n.type].micSrc ?? 1;
      editor.renderInspector();
      toast('Microphone is on. Audio is analysed locally and never recorded.');
    } else if (id === 'footsound') {
      await inputs.startFootSound();
      n.params.src = 3;
      editor.renderInspector();
      toast('Listening to the video’s sound. It plays out loud and is analysed here, never uploaded.');
    } else if (id === 'motion') {
      await inputs.startMotion();
      toast('Motion sensors are on. Tilt or shake your phone.');
    } else if (id === 'hand') {
      toast('Loading the hand model…');
      await inputs.startHand();
      toast('Hand tracking is on. Show your hand to the camera.');
    }
  } catch (e) {
    if (window.self !== window.top && /camera|microphone|NotAllowed|Permission|getUserMedia|NotFound|Security/i.test(e.name + e.message)) {
      toast('The camera and microphone are blocked inside this preview. Open the full hosted site to use them.');
      return;
    }
    const denied = /denied|NotAllowed|Permission/i.test(e.name + e.message);
    toast(
      denied
        ? 'Access was blocked. Allow the camera or microphone in your browser’s site settings, then try again.'
        : e.message || 'That device couldn’t be started.',
    );
  }
}

// ---------- header ----------
function syncConfigUI() {
  inputs.setCameraQuality(graph.cfg.height);
  $('#finger').value = graph.cfg.finger || '';
  $('#aspect').value = graph.cfg.aspect;
  $('#quality').value = String(graph.cfg.height);
  document.documentElement.style.setProperty('--aspect', String(graph.aspect));
}
$('#aspect').addEventListener('change', e => {
  graph.cfg.aspect = e.target.value;
  syncConfigUI();
  commit();
});
$('#finger').addEventListener('change', e => {
  graph.cfg.finger = e.target.value;
  commit();
});
$('#quality').addEventListener('change', e => {
  graph.cfg.height = +e.target.value;
  inputs.setCameraQuality(graph.cfg.height);
  commit();
  if (graph.cfg.height >= 1440)
    toast(
      graph.cfg.height >= 2160
        ? '4K is very heavy for a phone. If it stutters, drop to 1440p or 1080p, or set 3D nodes to 2× samples.'
        : '1440p: sharper, and the camera now runs in 4K.',
    );
});
$('#undo').addEventListener('click', () => restore(history.undo()));
$('#redo').addEventListener('click', () => restore(history.redo()));
const pauseBtn = $('#pause');
function setPaused(p) {
  runner.paused = p;
  pauseBtn.setAttribute('aria-pressed', String(p));
  pauseBtn.querySelector('span').textContent = p ? 'Play' : 'Pause';
}
pauseBtn.addEventListener('click', () => setPaused(!runner.paused));
$('#add-node').addEventListener('click', e => {
  const r = e.currentTarget.getBoundingClientRect();
  editor.openAddMenu(r.left, r.bottom + 6, null);
});
$('#surprise').addEventListener('click', () => {
  const g = new Graph();
  g.cfg = { ...graph.cfg, files: {} };
  surprise(g);
  runner.freeAll();
  replaceGraph(g);
  editor.fit();
  commit();
  toast('A fresh random chain. Press again for another, or tweak anything.');
});
$('#remix').addEventListener('click', () => {
  for (const n of graph.nodes.values()) {
    const def = NODE_TYPES[n.type];
    if (isSigDef(def) || n.type === 'output') continue;
    for (const p of def.params) {
      if (p.t === 'range' && Math.random() < 0.7)
        n.params[p.k] = Math.min(p.max, Math.max(p.min, n.params[p.k] + (Math.random() - 0.5) * (p.max - p.min) * 0.3));
      if (p.t === 'select' && p.opts.length > 1 && Math.random() < 0.12) n.params[p.k] = Math.floor(Math.random() * p.opts.length);
    }
  }
  editor.renderInspector();
  commit();
  toast('Every setting nudged. Undo brings it back.');
});

// ---------- looks dialog ----------
const looksDlg = $('#looks'),
  looksGrid = $('#looks-grid');
LOOKS.forEach((L, i) => {
  const b = document.createElement('button');
  b.className = 'look';
  b.type = 'button';
  const fromRef = i < 5;
  b.innerHTML = `<span class="look-name"></span><span class="look-note"></span><span class="look-chain"></span>`;
  b.querySelector('.look-name').textContent = L.name;
  b.querySelector('.look-note').textContent = L.note;
  b.querySelector('.look-chain').textContent = L.chain.join('  ›  ');
  if (fromRef) b.dataset.ref = 'true';
  b.addEventListener('click', () => {
    looksDlg.close();
    const g = new Graph();
    g.cfg = { ...graph.cfg, files: {} };
    L.build(g);
    ensureOutputIn(g);
    runner.freeAll();
    replaceGraph(g);
    editor.fit();
    commit();
  });
  looksGrid.append(b);
});
function ensureOutputIn(g) {
  if (!g.output()) g.add('output', { x: 1400, y: 0 });
}
$('#looks-open').addEventListener('click', () => looksDlg.showModal());
$('#looks-close').addEventListener('click', () => looksDlg.close());
looksDlg.addEventListener('click', e => {
  if (e.target === looksDlg) looksDlg.close();
});
$('#empty-looks').addEventListener('click', () => looksDlg.showModal());

// ---------- project menu & help ----------
const helpDlg = $('#help');
$('#help-open').addEventListener('click', () => helpDlg.showModal());
$('#help-close').addEventListener('click', () => helpDlg.close());
helpDlg.addEventListener('click', e => {
  if (e.target === helpDlg) helpDlg.close();
});
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const stamp = () => new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
$('#project').addEventListener('click', e => {
  const r = e.currentTarget.getBoundingClientRect(),
    m = $('#menu');
  m.className = 'menu params';
  m.replaceChildren();
  const item = (label, sub, fn) => {
    const b = document.createElement('button');
    b.className = 'menu-item slim';
    b.innerHTML = '<b></b><small></small>';
    b.firstChild.textContent = label;
    b.lastChild.textContent = sub;
    b.addEventListener('click', () => {
      editor.closeMenu();
      fn();
    });
    m.append(b);
  };
  item('Export graph', 'Save this setup as a .json file', () =>
    download(new Blob([JSON.stringify(graph.toJSON(), null, 1)], { type: 'application/json' }), `flux-graph-${stamp()}.json`),
  );
  item('Import graph', 'Load a .json file you exported', () => $('#graph-pick').click());
  item('Clear graph', 'Start from an empty canvas', () => {
    const g = new Graph();
    g.cfg = { ...graph.cfg, files: {} };
    g.add('output', { x: 400, y: 100 });
    runner.freeAll();
    replaceGraph(g);
    editor.fit();
    commit();
  });
  item('Quick guide', 'How the graph works', () => helpDlg.showModal());
  m.style.right = 'auto';
  editor.placeMenu(r.left - 140, r.bottom + 6);
});
$('#graph-pick').addEventListener('change', async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const g = Graph.from(JSON.parse(await f.text()));
    if (g.nodes.size < 2) throw new Error('empty');
    runner.freeAll();
    replaceGraph(g);
    editor.fit();
    commit();
    toast('Graph imported.');
  } catch {
    toast('That file isn’t a Flux graph. Export one from the Project menu first.');
  }
});

// ---------- viewer ----------
const hole = $('#hole'),
  viewLabel = $('#view-label');
function updateViewerBar() {
  const v = graph.viewId != null ? graph.nodes.get(graph.viewId) : null;
  viewLabel.textContent = v ? `Viewing ${v.name || NODE_TYPES[v.type].label}` : 'Output';
  $('#pip-label').textContent = v ? v.name || NODE_TYPES[v.type].label : 'Output';
  $('#unpin').hidden = !v;
  hole.parentElement.classList.toggle('pinned', !!v);
}
$('#unpin').addEventListener('click', () => {
  graph.viewId = null;
  editor.refreshAll();
  updateViewerBar();
  commit();
});
let fs = false;
function setFs(on) {
  fs = on;
  resetZoom();
  document.body.classList.toggle('fs', on);
  if (on) document.documentElement.requestFullscreen?.().catch(() => {});
  else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
}
$('#fs').addEventListener('click', () => setFs(!fs));
$('#fs-exit').addEventListener('click', () => setFs(false));
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && fs) {
    fs = false;
    document.body.classList.remove('fs');
    resetZoom();
  }
});
$('#save').addEventListener('click', () => {
  const rt = runner.res.get(graph.viewId != null ? graph.viewId : graph.output()?.id);
  if (!rt) return;
  const img = eng.snapshot(rt),
    cv = document.createElement('canvas');
  cv.width = img.width;
  cv.height = img.height;
  cv.getContext('2d').putImageData(img, 0, 0);
  cv.toBlob(b => {
    download(b, `flux-${stamp()}.png`);
    toast('Saved the current frame as a PNG.');
  }, 'image/png');
});
// pointer signal
const ptr = inputs.pointer;
let lpx = 0.5,
  lpy = 0.5;
const vw = $('#viewer');
vw.addEventListener('pointermove', e => {
  const r = hole.getBoundingClientRect();
  const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
    y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
  ptr.speed = Math.hypot(x - lpx, y - lpy) * 20;
  ptr.x = x;
  ptr.y = y;
  lpx = x;
  lpy = y;
});

// fingers on the output screen (drives the touch nodes)
const tch = inputs.touch;
{
  const tUv = e => {
    const r = hole.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const nowS = () => performance.now() / 1000;
  hole.addEventListener('pointerdown', e => {
    try {
      hole.setPointerCapture(e.pointerId);
    } catch {}
    const p = tUv(e);
    tch.pts = tch.pts.filter(q => q.id !== e.pointerId);
    tch.pts.push({ id: e.pointerId, x: p.x, y: p.y, born: nowS() });
    e.preventDefault();
  });
  hole.addEventListener('pointermove', e => {
    const p = tUv(e);
    const q = tch.pts.find(q => q.id === e.pointerId);
    if (q) {
      q.x = p.x;
      q.y = p.y;
    } else if (e.pointerType === 'mouse') tch.hover = { x: p.x, y: p.y, t: nowS() };
  });
  const up = e => {
    tch.pts = tch.pts.filter(q => q.id !== e.pointerId);
  };
  hole.addEventListener('pointerup', up);
  hole.addEventListener('pointercancel', up);
  hole.addEventListener('lostpointercapture', up);
  hole.addEventListener('pointerleave', e => {
    if (e.pointerType === 'mouse') tch.hover = null;
  });
}

// recording
let rec = null;
$('#record').addEventListener('click', () => {
  if (rec) {
    rec.stop();
    return;
  }
  const type = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find(t =>
    window.MediaRecorder?.isTypeSupported?.(t),
  );
  if (!type) {
    toast('This browser can’t record video. Use Save frame, or try Chrome or Edge.');
    return;
  }
  const rt0 = runner.res.get(graph.viewId != null ? graph.viewId : graph.output()?.id);
  if (!rt0) return;
  graph.previewCap = null;
  const full = graph.size();
  const W = Math.min(full.W, 3840),
    Hh = Math.round((W * full.H) / full.W),
    cv = document.createElement('canvas');
  cv.width = W;
  cv.height = Hh;
  const g2 = cv.getContext('2d');
  const stream = cv.captureStream(30),
    mr = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: Math.round(Math.min(45e6, Math.max(8e6, W * Hh * 30 * 0.12))) }),
    chunks = [];
  mr.ondataavailable = e => e.data.size && chunks.push(e.data);
  mr.onstop = () => {
    clearInterval(rec.timer);
    $('#record').classList.remove('on');
    $('#record span').textContent = 'Record';
    download(new Blob(chunks, { type }), `flux-${stamp()}.${type.includes('mp4') ? 'mp4' : 'webm'}`);
    toast('Recording saved.');
    rec = null;
  };
  rec = {
    mr,
    cv,
    g2,
    W,
    Hh,
    t0: performance.now(),
    timer: setInterval(() => {
      $('#record span').textContent = 'Stop ' + Math.floor((performance.now() - rec.t0) / 1000) + 's';
    }, 500),
  };
  mr.start();
  $('#record').classList.add('on');
});

// stop Safari's own page zoom from fighting the two-finger zoom of the node map
// only on the node map: everywhere else Safari's normal page zoom keeps working, so you can always zoom back out
for (const ev of ['gesturestart', 'gesturechange'])
  document.addEventListener(
    ev,
    e => {
      if (e.target.closest?.('#graph')) e.preventDefault();
    },
    { passive: false },
  );
// Snap the page back to normal zoom (iOS resets zoom when the viewport tag briefly caps the scale)
function resetZoom() {
  const m = document.querySelector('meta[name=viewport]');
  if (!m) return;
  const c = m.content;
  if (!/maximum-scale/.test(c)) {
    m.content = c + ',maximum-scale=1';
    setTimeout(() => {
      m.content = c;
    }, 400);
  }
}
addEventListener('dblclick', e => {
  if (document.body.classList.contains('fs') || !e.target.closest?.('#graph')) resetZoom();
});
// if iOS zoomed the page in while typing, snap back when the text box loses focus
document.addEventListener('focusout', e => {
  if (matchMedia('(pointer:coarse)').matches && e.target.matches?.('input:not([type=range]),select,textarea')) resetZoom();
});

// ---------- phone modes ----------
// Build: the node map fills the screen, the output floats in a movable window,
// and a node's settings open as a card when you tap it. Output: the big preview with all its tools.
const stage = $('#stage'),
  viewer = $('#viewer'),
  MODE_KEY = 'flux-phone-mode',
  PIP_KEY = 'flux-pip';
const narrow = () => innerWidth <= 900;
const store = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {}
  },
};
function setMode(m) {
  stage.dataset.tab = m;
  store.set(MODE_KEY, m);
  document.querySelectorAll('.tabs button').forEach(x => x.setAttribute('aria-selected', String(x.dataset.tab === m)));
  editor.measure();
  placePip();
  placeCard();
}
const insp = $('#inspector'),
  side = $('.side');
function placeCard() {
  const pb = narrow() && stage.dataset.tab === 'build';
  document.body.classList.toggle('pb', pb);
  if (pb && insp.parentElement !== document.body) document.body.append(insp);
  else if (!pb && insp.parentElement !== side) side.append(insp);
}
for (const b of document.querySelectorAll('.tabs button')) b.addEventListener('click', () => setMode(b.dataset.tab));
const buildMode = {
  on: () => narrow() && stage.dataset.tab === 'build' && !fs,
  // after a tap, slide the map so the chosen node sits above its settings card
  reveal(id) {
    if (id == null || !this.on()) return;
    // only after a plain tap: never slide the map after a node was dragged
    // select() runs just before the drag starts, so look a frame later: if a finger is still down, wait for it to lift
    const go = () => requestAnimationFrame(() => requestAnimationFrame(() => this.slideTo(id)));
    requestAnimationFrame(() => {
      const d = editor.drag;
      if (d)
        addEventListener(
          'pointerup',
          () => {
            if (!d.moved) go();
          },
          { once: true },
        );
      else go();
    });
  },
  slideTo(id) {
    const n = graph.nodes.get(id);
    if (!n || !this.on()) return;
    editor.measure();
    const P = editor.paneRect,
      v = editor.view,
      cardTop = insp.offsetHeight ? innerHeight - parseFloat(getComputedStyle(insp).bottom) - insp.offsetHeight : P.y + P.h;
    const bottom = cardTop - P.y - 14,
      sx = v.x + n.x * v.k,
      sy = v.y + n.y * v.k,
      w = NODE_W * v.k,
      hh = editor.nodeH(n) * v.k;
    let dx = 0,
      dy = 0;
    if (sy + hh <= bottom + 4) return; // the card doesn't cover it: leave the map alone
    if (sy + hh > bottom) dy = bottom - (sy + hh);
    if (sy + dy < 12) dy = 12 - sy;
    if (sx < 10) dx = 10 - sx;
    else if (sx + w > P.w - 10) dx = Math.max(10 - sx, P.w - 10 - (sx + w));
    if (!dx && !dy) return;
    const x0 = v.x,
      y0 = v.y,
      t0 = performance.now(),
      still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const step = now => {
      const t = still ? 1 : Math.min(1, (now - t0) / 240),
        e = 1 - (1 - t) ** 3;
      v.x = x0 + dx * e;
      v.y = y0 + dy * e;
      editor.applyView();
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  },
};

// the floating output window
const pipCv = $('#pip'),
  pipCtx = pipCv.getContext('2d');
function placePip() {
  const saved = JSON.parse(store.get(PIP_KEY) || 'null');
  if (!saved || !narrow()) {
    viewer.style.removeProperty('--pip-x');
    viewer.style.removeProperty('--pip-y');
    viewer.style.removeProperty('--pip-r');
    viewer.classList.remove('mini');
    return;
  }
  const S = stage.getBoundingClientRect(),
    W = viewer.offsetWidth || 200,
    H = viewer.offsetHeight || 140;
  const x = Math.min(Math.max(8, saved.x * S.width), S.width - W - 8),
    y = Math.min(Math.max(8, saved.y * S.height), Math.max(8, S.height - H - 8));
  viewer.style.setProperty('--pip-x', x + 'px');
  viewer.style.setProperty('--pip-y', y + 'px');
  viewer.style.setProperty('--pip-r', 'auto');
  viewer.classList.toggle('mini', !!saved.mini);
}
function savePip() {
  const S = stage.getBoundingClientRect(),
    r = viewer.getBoundingClientRect();
  store.set(
    PIP_KEY,
    JSON.stringify({ x: (r.left - S.left) / S.width, y: (r.top - S.top) / S.height, mini: viewer.classList.contains('mini') }),
  );
}
{
  const head = $('#pip-head');
  let d = null;
  head.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    const r = viewer.getBoundingClientRect();
    d = { id: e.pointerId, ox: e.clientX - r.left, oy: e.clientY - r.top };
    try {
      head.setPointerCapture(e.pointerId);
    } catch {}
    e.preventDefault();
  });
  head.addEventListener('pointermove', e => {
    if (!d || e.pointerId !== d.id) return;
    const S = stage.getBoundingClientRect(),
      W = viewer.offsetWidth,
      H = viewer.offsetHeight;
    const x = Math.min(Math.max(4, e.clientX - S.left - d.ox), S.width - W - 4),
      y = Math.min(Math.max(4, e.clientY - S.top - d.oy), Math.max(4, S.height - H - 4));
    viewer.style.setProperty('--pip-x', x + 'px');
    viewer.style.setProperty('--pip-y', y + 'px');
    viewer.style.setProperty('--pip-r', 'auto');
  });
  const end = e => {
    if (!d || e.pointerId !== d.id) return;
    d = null;
    savePip();
  };
  head.addEventListener('pointerup', end);
  head.addEventListener('pointercancel', end);
}
$('#pip-min').addEventListener('click', () => {
  viewer.classList.toggle('mini');
  savePip();
});
$('#pip-fs').addEventListener('click', () => {
  viewer.classList.remove('mini');
  setFs(true);
});
$('#fab-add').addEventListener('click', () => {
  const r = $('#graph').getBoundingClientRect();
  editor.openAddMenu(r.left + 16, r.top + 60, null);
});
function drawPip(r) {
  const d = eng.dpr,
    w = Math.max(1, Math.round(r.width * d)),
    hh = Math.max(1, Math.round(r.height * d));
  if (pipCv.width !== w || pipCv.height !== hh) {
    pipCv.width = w;
    pipCv.height = hh;
  }
  const sx = Math.round(r.left * d),
    sy = Math.round(r.top * d),
    cw = eng.canvas.width,
    ch = eng.canvas.height;
  const x0 = Math.max(0, sx),
    y0 = Math.max(0, sy),
    x1 = Math.min(cw, sx + w),
    y1 = Math.min(ch, sy + hh);
  pipCtx.fillStyle = '#000';
  pipCtx.fillRect(0, 0, w, hh);
  if (x1 > x0 && y1 > y0) pipCtx.drawImage(eng.canvas, x0, y0, x1 - x0, y1 - y0, x0 - sx, y0 - sy, x1 - x0, y1 - y0);
}
setMode(narrow() && store.get(MODE_KEY) === 'output' ? 'output' : 'build');
addEventListener('resize', () => {
  placePip();
  placeCard();
});

// ---------- keys ----------
document.addEventListener('keydown', e => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  if (e.key === 'Escape') {
    if (fs) setFs(false);
    editor.closeMenu();
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !typing) {
    e.preventDefault();
    restore(e.shiftKey ? history.redo() : history.undo());
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y' && !typing) {
    e.preventDefault();
    restore(history.redo());
    return;
  }
  if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'Delete' || e.key === 'Backspace') {
    editor.deleteSel();
    e.preventDefault();
  } else if (e.key === ' ') {
    setPaused(!runner.paused);
    e.preventDefault();
  } else if (e.key.toLowerCase() === 'f') setFs(!fs);
  else if (e.key.toLowerCase() === 'a' || e.key === 'Tab') {
    const r = $('#graph').getBoundingClientRect();
    editor.openAddMenu(r.left + 40, r.top + 60, null);
    e.preventDefault();
  }
});
$('#zoom-in').addEventListener('click', () => {
  const r = $('#graph').getBoundingClientRect();
  editor.zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1.2);
});
$('#zoom-out').addEventListener('click', () => {
  const r = $('#graph').getBoundingClientRect();
  editor.zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1 / 1.2);
});
$('#zoom-fit').addEventListener('click', () => editor.fit());

// ---------- loop ----------
let last = performance.now(),
  frames = 0,
  fpsT = last;
const fpsEl = $('#fps');
// Keeping touches responsive on a phone. Heavy graphs (3D at 1440p/4K) can take longer than a frame,
// and while the GPU is busy Safari can't handle taps. So: (1) while a finger is on the node map, the
// effects only re-render every 4th frame (the map, cables and previews still move every frame), and
// (2) if frames stay slow, the live preview steps its resolution down. Recordings use the full setting.
const CAPS = [2160, 1440, 1080, 720, 540];
let touchHold = 0,
  slowMs = 0,
  lastDrop = 0,
  skip = 0,
  lastViewRT = null,
  fastMs = 0;
$('#graph').addEventListener(
  'pointerdown',
  () => {
    touchHold = Infinity;
  },
  true,
);
addEventListener(
  'pointerup',
  () => {
    if (touchHold === Infinity) touchHold = performance.now() + 300;
  },
  true,
);
addEventListener(
  'pointercancel',
  () => {
    touchHold = performance.now() + 300;
  },
  true,
);
$('#quality').addEventListener('change', () => {
  graph.previewCap = null;
  slowMs = 0;
});
function governor(gap, now) {
  if (rec) {
    if (graph.previewCap) {
      graph.previewCap = null;
    }
    return;
  }
  slowMs = gap > 110 ? slowMs + gap : Math.max(0, slowMs - gap * 2);
  // when things have run smoothly for a while again, step the preview back up towards the chosen quality
  fastMs = gap < 24 ? fastMs + gap : 0;
  if (graph.previewCap && fastMs > 8000 && now - lastDrop > 8000) {
    const up = [...CAPS].reverse().find(h => h > graph.previewCap);
    graph.previewCap = !up || up >= graph.cfg.height ? null : up;
    fastMs = 0;
    lastDrop = now;
  }
  if (slowMs < 1500 || now - lastDrop < 3000) return;
  const cur = Math.min(graph.cfg.height, graph.previewCap || 1e9),
    next = CAPS.find(h => h < cur);
  if (!next) return;
  graph.previewCap = next;
  slowMs = 0;
  lastDrop = now;
  toast(`Preview lowered to ${next}p to keep things responsive. Recordings still use your quality setting.`);
}
function frame(now) {
  requestAnimationFrame(frame);
  const gap = now - last,
    dt = Math.min(0.1, gap / 1000);
  last = now;
  governor(gap, now);
  inputs.updateHand(now);
  const pv = editor.previews(),
    vis = new Set(pv.map(p => p.id));
  const busy = now < touchHold && narrow(),
    viewRT = busy && skip++ % 4 && lastViewRT ? lastViewRT : (lastViewRT = runner.frame(dt, vis));
  eng.beginScreen();
  const full = { x: 0, y: 0, w: innerWidth, h: innerHeight },
    asp = graph.aspect;
  const r = hole.getBoundingClientRect();
  for (const p of pv) eng.blit(runner.res.get(p.id) || null, p.box, editor.paneRect, asp);
  // the output goes on top, so the floating window never shows a node preview through it
  if (r.width > 4 && r.height > 4) {
    eng.blit(viewRT, { x: r.left, y: r.top, w: r.width, h: r.height }, full, asp);
    if (buildMode.on()) drawPip(r);
  }
  editor.drawScopes(runner);
  if (rec && viewRT) {
    const img = eng.snapshot(viewRT, rec.W, rec.Hh);
    rec.g2.putImageData(img, 0, 0);
  }
  frames++;
  if (now - fpsT > 700) {
    fpsEl.textContent = Math.round((frames * 1000) / (now - fpsT)) + ' fps';
    frames = 0;
    fpsT = now;
  }
}
syncConfigUI();
updateViewerBar();
updateHistoryButtons();
editor.fit();
editor.cb.onEmpty(graph.nodes.size <= 1);
requestAnimationFrame(frame);
restoreFiles();
requestAnimationFrame(() => requestAnimationFrame(() => editor.fit()));
window.addEventListener('resize', () => editor.measure());
window.__flux = { graph, runner, editor, eng, inputs, LOOKS };
