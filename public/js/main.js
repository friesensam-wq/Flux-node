import { layOut, dividers, columns } from './layout.js';
import { SCANS, parseScan, spacingOf } from './scan.js';
import { MODELS, parseModel } from './geo/models.js';
import { LUTS, parseCube } from './packs/colour-tools.js';
import { DATA } from './packs/data-art.js';
import { readData } from './data.js';
import { putFile, getFile, delFile, allKeys, newKey } from './store.js';
import { popStatus, popStatusVer } from './pops/core.js';
import { Engine } from './engine.js';
import { Graph, Runner, History, ASPECTS, innerOf } from './graph.js';
import { Editor, NODE_W } from './editor.js';
import { Inputs } from './inputs.js';
import { playClips } from './demo.js';
import { LOOKS, LOOK_KINDS, surprise } from './looks.js';
import { setupPanel, secondScreen } from './perform.js';
import { putProject, getProject, dropProject, allProjects, ago } from './projects.js';
import { NODE_TYPES } from './nodes.js';
import { isSigDef } from './kit.js';
import { packChain, unpackBlock, saveToLibrary } from './packs/blocks.js';
import { midi, describe as describeMidi } from './midi.js';
import { encodeGraph, decodeGraph, hasShare, linkFor } from './share.js';
import { pickVideoType, SOUND_TYPES, extFor, canShareFile } from './delivery.js';

const $ = s => document.querySelector(s);
const STORE = 'flux3-graph';
const PREV_STORE = 'flux3-graph-prev'; // the project that was there before a shared one was kept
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
  $('#fatal p').textContent = e.message + ' Spectra needs WebGL 2, which current Chrome, Edge, Firefox and Safari provide.';
  throw e;
}

const inputs = new Inputs(toast);
// focus: the Blocks being edited, outermost first (empty on the main graph). Block nodes read it to render
// the nodes on screen inside them.
const focus = [];
const app = { inputs, focusPath: focus, focusVis: null };
let graph = new Graph();
// opened from a share link: the shared graph is shown, and the person's own project stays untouched until they keep it
const startShared = hasShare(location.hash);
let sharedView = null;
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
  if (sharedView) return;
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify(graph.toJSON()));
    } catch {
      /* storage full or blocked */
    }
    keepProject();
  }, 250);
}
let panelReady = null;
// ---------- my projects ----------
// Every project has an id of its own (cfg.proj), so undoing back into another project goes back to that one's entry.
// A project is kept from its first real change: trying out twenty Looks does not leave twenty projects behind.
const born = new Map(); // id -> how the project looked when it began
const looksLike = g => JSON.stringify((g.toJSON?.() || g).nodes.map(n => ({ ...n, x: 0, y: 0 })));
function beginProject(g, title) {
  g.cfg.proj = newKey();
  g.cfg.title = title || 'Untitled';
  born.set(g.cfg.proj, looksLike(g));
}
function shot() {
  try {
    const rt = runner.res.get(graph.output()?.id);
    if (!rt?.tex) return null;
    const w = 320,
      hh = Math.round((w * rt.h) / rt.w),
      cv = document.createElement('canvas');
    cv.width = w;
    cv.height = hh;
    cv.getContext('2d').putImageData(eng.snapshot(rt, w, hh), 0, 0);
    return cv.toDataURL('image/jpeg', 0.72);
  } catch {
    return null;
  }
}
async function keepProject(always = false) {
  const id = graph.cfg.proj;
  if (!id || sharedView) return;
  const json = graph.toJSON();
  if (!always && born.get(id) === looksLike(json)) return;
  born.delete(id);
  const rec = { id, name: graph.cfg.title || 'Untitled', when: Date.now(), json: JSON.stringify(json), pic: shot() };
  try {
    await putProject(rec);
  } catch {
    /* storage unavailable: the project is still saved the ordinary way */
  }
}
// leave the project that is open (it stays in My projects if it was changed) and show another
function startProject(g, title) {
  keepProject();
  beginProject(g, title);
  runner.freeAll();
  replaceGraph(g);
  editor.fit();
  commit();
}
async function openProject(id) {
  if (id === graph.cfg.proj) return;
  await keepProject();
  const rec = await getProject(id).catch(() => null);
  if (!rec) return toast('That project could not be opened.');
  const g = Graph.from(JSON.parse(rec.json));
  g.cfg.proj = rec.id;
  g.cfg.title = rec.name;
  runner.freeAll();
  // clips, scans and models belong to the project they were loaded in
  for (const k of [...inputs.media.keys()]) inputs.media.get(k).el.pause?.();
  inputs.media.clear();
  SCANS.clear();
  MODELS.clear();
  replaceGraph(g);
  history.reset(graph.toJSON());
  editor.fit();
  persist();
  updateHistoryButtons();
  restoreFiles();
  toast(`Opened “${rec.name}”.`);
}
if (!graph.cfg.proj) {
  beginProject(graph, 'My first project');
  try {
    if (localStorage.getItem(STORE)) born.delete(graph.cfg.proj); // one from before My projects: keep it as it is
  } catch {
    /* private mode */
  }
}
function updateHistoryButtons() {
  // undo, redo and opening another project change what the panel shows
  if (panelReady) panelReady();
  $('#undo').disabled = !history.canUndo;
  $('#redo').disabled = !history.canRedo;
}
function commit() {
  history.push(graph.toJSON());
  updateHistoryButtons();
  persist();
  updateViewerBar();
}
// keepFocus: after undo or redo, stay inside the Block being edited if it is still there
function replaceGraph(next, keepFocus = false) {
  graph.nodes = next.nodes;
  graph.nextId = next.nextId;
  graph.viewId = next.viewId;
  graph.cfg = next.cfg;
  // another project: let go of the songs and colour files that belonged to the last one
  if (!keepFocus) {
    const mine = next.cfg.files || {};
    for (const id of [...inputs.songs.keys()]) if (!mine[id]) inputs.dropSong(id);
    for (const id of [...LUTS.keys()]) if (!mine[id]) LUTS.delete(id);
    for (const id of [...DATA.keys()]) if (!mine[id]) DATA.delete(id);
  }
  ensureOutput();
  syncConfigUI();
  if (!keepFocus) focus.length = 0;
  refocus();
  editor.sync();
  updateViewerBar();
}
function restore(json) {
  if (!json) return;
  replaceGraph(Graph.from(json), true);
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
    // a small copy of what goes into a node, for settings that are drawn on the picture
    picture: (n, w) => {
      const rt = scopeRunner()?.res.get(n.inputs[0]);
      if (!rt?.tex || !rt.w) return null;
      const k = w / Math.max(rt.w, rt.h);
      return eng.snapshot(rt, Math.max(8, Math.round(rt.w * k)), Math.max(8, Math.round(rt.h * k)));
    },
    onView: () => {
      updateViewerBar();
      commit();
    },
    // the map slides the node clear of its settings card only when the card is open; the first time a node is
    // picked out on a phone, say how to open its settings, since a tap no longer does
    onSelect: (id, open) => {
      buildMode.uncover(id);
      if (open) buildMode.reveal(id);
      else if (id != null && buildMode.on() && !store.get(TAP_HINT)) {
        store.set(TAP_HINT, 1);
        toast('Double-tap a node to open its settings.');
      }
    },
    onOpen: id => buildMode.reveal(id),
    onEmpty: empty => {
      $('#empty').hidden = !empty;
    },
    live: () => persist(),
    // what the Common page shows about a node: the picture it last made and how long that took
    nodeInfo: n => {
      const r = runner.res.get(n.id) || runner.rts.get(n.id);
      if (!r) return null;
      const fmt = r.eightBit ? '8-bit' : r.f32 ? '32-bit float' : eng.floatOK ? '16-bit float' : '8-bit';
      return { w: r.w, h: r.h, fmt, ms: runner.cook.get(n.id) };
    },
    action: handleAction,
    pack: n => {
      const r = packChain(editor.graph, n.id);
      if (!r.node) return toast(r.msg);
      editor.sync();
      editor.select(r.node.id);
      commit();
      toast(
        `Packed ${r.count} node${r.count === 1 ? '' : 's'} into a Block. Open it to change what’s inside; its main settings are already on the Block.`,
      );
    },
    actionLabel: (n, a) =>
      NODE_TYPES[n.type]?.actionLabel?.(n, a) ||
      (a.id === 'screen' ? (inputs.screenOn ? 'Stop sharing' : a.label) : null) ||
      (a.id === 'camera'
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
            : a.id === 'face'
              ? inputs.faceOn
                ? 'Face tracking is on'
                : a.label
              : a.id === 'hand'
                ? inputs.handOn
                  ? 'Hand tracking is on'
                  : a.label
                : a.id === 'midi'
                  ? midi.on
                    ? midi.devices.length
                      ? 'MIDI: ' + midi.devices.join(', ').slice(0, 30)
                      : 'MIDI on, no controller yet'
                    : a.label
                  : a.id === 'midilearn'
                    ? midi.learn
                      ? 'Listening… move a control'
                      : a.label
                    : a.id === 'loadsong'
                      ? inputs.songs.get(n.id)
                        ? 'Replace: ' + inputs.songs.get(n.id).name.slice(0, 24)
                        : a.label
                      : a.id === 'load'
                        ? inputs.media.get(n.id)
                          ? 'Replace file: ' + inputs.media.get(n.id).name.slice(0, 22)
                          : a.label
                        : a.label),
  },
});
inputs.onChange = () => editor.renderInspector();
midi.onChange = () => {
  if (editor.graph.nodes.get(editor.sel)?.type === 'midi') editor.renderInspector();
};

// ---------- inside Blocks ----------
// Opening a Block shows its own graph in the node map; a path bar on top leads back out.
function showScope(fit = true) {
  const host = focus[focus.length - 1] || null;
  editor.graph = host ? innerOf(host) : graph;
  editor.blockHost = host;
  editor.sel = null;
  editor.disarm();
  editor.closeMenu();
  editor.sync();
  if (fit) editor.fit();
  renderCrumbs();
}
function enterBlock(n) {
  focus.push(n);
  showScope();
  toast('You’re inside the Block. Press ⊞ beside a setting to show it on the Block. Done takes you back.', 3600);
}
function exitTo(depth) {
  focus.length = Math.max(0, depth);
  showScope();
}
// after undo/redo the graph is rebuilt: find the same Blocks again by id, or step out
function refocus() {
  let g = graph;
  const next = [];
  for (const n of focus) {
    const m = g.nodes.get(n.id);
    if (!m || m.type !== 'block') break;
    next.push(m);
    g = innerOf(m);
  }
  focus.splice(0, focus.length, ...next);
  editor.graph = g;
  editor.blockHost = focus[focus.length - 1] || null;
  renderCrumbs();
}
function renderCrumbs() {
  const c = $('#crumbs');
  document.body.classList.toggle('in-block', focus.length > 0);
  c.hidden = !focus.length;
  c.replaceChildren();
  if (!focus.length) return;
  const crumb = (label, depth, current) => {
    const b = document.createElement('button');
    b.className = 'crumb';
    b.textContent = label;
    if (current) b.setAttribute('aria-current', 'location');
    else b.addEventListener('click', () => exitTo(depth));
    return b;
  };
  c.append(crumb('Main graph', 0, false));
  focus.forEach((n, i) => {
    const sep = document.createElement('span');
    sep.className = 'crumb-sep';
    sep.textContent = '›';
    sep.setAttribute('aria-hidden', 'true');
    c.append(sep, crumb(n.name || 'Block', i + 1, i === focus.length - 1));
  });
  const done = document.createElement('button');
  done.className = 'btn primary crumb-done';
  done.textContent = 'Done';
  done.addEventListener('click', () => exitTo(focus.length - 1));
  c.append(done);
}
// the runner of what's on screen: the innermost open Block's, or the main one
const scopeRunner = () => (focus.length ? focus[focus.length - 1]._runner || null : runner);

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
        n.params.isvid = inputs.media.get(n.id)?.kind === 'video';
        count++;
      } else if (rec.kind === 'model') {
        MODELS.set(n.id, await parseModel(new File([rec.blob], rec.name)));
        count++;
      } else if (rec.kind === 'lut') {
        LUTS.set(n.id, parseCube(await rec.blob.text(), rec.name));
        count++;
      } else if (rec.kind === 'data') {
        DATA.set(n.id, await readData(new File([rec.blob], rec.name)));
        count++;
      } else if (rec.kind === 'song') {
        await inputs.loadSong(n.id, new File([rec.blob], rec.name, { type: rec.blob.type }));
        count++;
      } else if (rec.kind === 'scan') {
        const sc = { ...rec.scan, ver: Date.now() + count };
        // a scan saved on this device before point spacing was measured: measure it now, once
        if (!sc.spacing) sc.spacing = spacingOf(sc.pos, sc.n);
        SCANS.set(n.id, sc);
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
  // files any of My projects uses stay too. If they cannot be read, nothing is thrown away
  try {
    for (const p of await allProjects()) for (const k of Object.values(JSON.parse(p.json).cfg?.files || {})) used.add(k);
  } catch {
    return;
  }
  // and those of the kept-aside previous project
  try {
    const prev = JSON.parse(localStorage.getItem(PREV_STORE) || 'null');
    for (const k of Object.values(prev?.cfg?.files || {})) used.add(k);
  } catch {
    /* unreadable: nothing extra to keep */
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
    let said = -1;
    const name = await inputs.loadFile(n.id, f, p => {
      const pc = Math.floor(p * 100);
      if (pc === said) return;
      said = pc;
      toast(`Converting ${f.name} so this browser can show it… ${pc}%. Keep this page open.`, 60000);
    });
    n.params.isvid = inputs.media.get(n.id)?.kind === 'video';
    n.params.src = 1;
    editor.renderInspector();
    // an upright phone video in a wide project sits small between black bars, so the first one turns it upright
    const el = inputs.media.get(n.id)?.el,
      upright = inputs.media.size === 1 && graph.aspect > 1 && (el?.videoHeight || el?.height) > (el?.videoWidth || el?.width) * 1.2;
    if (upright) {
      graph.cfg.aspect = '9:16';
      syncConfigUI();
    }
    const kept = await keepFile(n, {
      kind: 'media',
      name: f.name,
      blob: inputs.media.get(n.id)?.converted ? inputs.media.get(n.id).file : f,
    });
    commit();
    // Give the browser a moment to start the clip on its own, then say plainly if it would not. On a
    // phone in Low Power Mode it never will until you touch the screen, and a video frozen on frame
    // one with a cheerful "Loaded" underneath it just looks broken.
    await new Promise(r => setTimeout(r, 350));
    const stalled = inputs.stalledVideo();
    toast(
      upright && !stalled
        ? `Loaded ${name}. Your project is now 9:16 to fit it. You can change that at the top of Output.`
        : stalled
          ? `Loaded ${name}. Tap the screen to start it — your phone is holding videos still (Low Power Mode does this).`
          : kept
            ? `Loaded ${name}. It's kept on this device, so it's still here after a reload.`
            : `Loaded ${name}. It was too big to keep, so load it again after a reload.`,
      stalled ? 4200 : undefined,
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
// 3D models for the 3D model node (3D build). The picker is made here rather than in the page, like the others
// it is hidden, and it lets FBX be chosen so that the node can explain why it can't be read.
const modelPick = Object.assign(document.createElement('input'), { type: 'file', accept: '.glb,.gltf,.obj,.stl,.fbx', hidden: true });
document.body.append(modelPick);
let modelFor = null;
modelPick.addEventListener('change', async () => {
  const f = modelPick.files[0];
  modelPick.value = '';
  if (!f || modelFor == null) return;
  const n = graph.nodes.get(modelFor);
  modelFor = null;
  if (!n) return;
  toast('Reading ' + f.name + '…');
  try {
    await new Promise(r => setTimeout(r, 30));
    const m = await parseModel(f);
    MODELS.set(n.id, m);
    const tris = m.parts.reduce((s, p) => s + p.mesh.t, 0);
    const kept = await keepFile(n, { kind: 'model', name: f.name, blob: f });
    commit();
    toast(
      `Loaded ${m.name} (${tris >= 1000 ? Math.round(tris / 1000) + 'k' : tris} triangles). ` +
        (kept ? 'It’s kept on this device.' : 'It was too big to keep, so load it again after a reload.'),
    );
  } catch (e) {
    toast(e.message || 'Could not read that file.', 6000);
  }
});
// .cube looks for the LUT node, and audio files for the sound nodes: the same kind of hidden picker. iPhones grey
// out .cube files unless anything may be chosen, so that one takes any file and says so if it isn't a look.
const picker = (accept, use) => {
  const el = Object.assign(document.createElement('input'), { type: 'file', accept, hidden: true });
  let id = null;
  document.body.append(el);
  el.addEventListener('change', async () => {
    const f = el.files[0],
      n = id != null && graph.nodes.get(id);
    el.value = '';
    id = null;
    if (!f || !n) return;
    try {
      await use(n, f);
    } catch (e) {
      toast(e.message || 'Could not read that file.', 6000);
    }
  });
  return n => {
    if (graph.nodes.get(n.id) !== n) return toast('Load files from outside the Block: go back to the main map first.');
    id = n.id;
    el.click();
  };
};
const kindOfKept = kept => (kept ? 'It’s kept on this device.' : 'It was too big to keep, so load it again after a reload.');
const pickLut = picker('', async (n, f) => {
  if (f.size > 40 * 1048576) throw new Error('That file is too big to be a .cube look.');
  const l = parseCube(await f.text(), f.name);
  LUTS.set(n.id, l);
  n.params.look = NODE_TYPES.lut.mine;
  const kept = await keepFile(n, { kind: 'lut', name: f.name, blob: f });
  editor.renderInspector();
  commit();
  toast(`Loaded ${l.name}. ` + kindOfKept(kept));
});
const pickData = picker(
  '.csv,.tsv,.txt,.json,.geojson,.jsonl,.ndjson,.xlsx,text/*,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  async (n, f) => {
    toast('Reading ' + f.name + '…', 9000);
    const d = await readData(f);
    DATA.set(n.id, d);
    // columns picked by hand that this file does not have go back to Automatic
    for (const p of NODE_TYPES[n.type].params) if (p.choices && !p.choices(n, graph).some(o => o.v === n.params[p.k])) n.params[p.k] = p.v;
    const kept = await keepFile(n, { kind: 'data', name: f.name, blob: f });
    editor.renderInspector();
    commit();
    toast(
      `Loaded ${d.total.toLocaleString()} rows and ${d.cols.length} column${d.cols.length > 1 ? 's' : ''}${d.total > d.n ? `, thinned to ${d.n.toLocaleString()} rows` : ''}. ` +
        kindOfKept(kept),
      6000,
    );
  },
);
const pickSong = picker('audio/*,.mp3,.m4a,.wav,.aac,.ogg,.flac', async (n, f) => {
  toast('Reading ' + f.name + '…', 9000);
  await inputs.loadSong(n.id, f);
  listenToSong(n);
  const kept = await keepFile(n, { kind: 'song', name: f.name, blob: f });
  editor.renderInspector();
  commit();
  toast(`Playing ${f.name}. ` + kindOfKept(kept));
});
// a node with a list of sound sources is switched to the file; the Audio file node only has the one
function listenToSong(n) {
  const i = NODE_TYPES[n.type].params.find(p => p.k === 'src')?.opts.indexOf('My audio file') ?? -1;
  if (i >= 0) n.params.src = i;
  else if ('play' in n.params) n.params.play = true;
}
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
    } else if (id === 'loadmodel') {
      modelFor = n.id;
      modelPick.click();
    } else if (id === 'loadlut') pickLut(n);
    else if (id === 'loaddata') pickData(n);
    else if (id === 'demodata') {
      DATA.delete(n.id);
      forgetFile(n.id);
      editor.renderInspector();
      commit();
      toast('Back to the made-up year of weather.');
    } else if (id === 'loadsong') pickSong(n);
    else if (id === 'usesong') {
      // My audio file was picked from the list: use the one already loaded in this project, or ask for one
      if (inputs.songFor(n.id)) inputs.playSongs(true);
      else pickSong(n);
    } else if (id === 'songstart') {
      const m = inputs.songs.get(n.id);
      if (!m) return pickSong(n);
      m.el.currentTime = 0;
      m.asked = performance.now();
      n.params.play = m.want = true;
      inputs.playSongs(true);
      editor.renderInspector();
    } else if (id === 'demomodel') {
      MODELS.delete(n.id);
      forgetFile(n.id);
      commit();
      toast('Back to the knot.');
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
    } else if (id === 'screen') {
      if (inputs.screenOn) inputs.stopScreen();
      else
        try {
          await inputs.startScreen();
          toast('Sharing. The picture stays on this device; stop from here or from the browser’s bar.');
        } catch (e) {
          // closing the browser's picker is a choice, not an error
          if (/NotAllowed|AbortError/i.test(e.name)) return toast('Screen sharing was cancelled.');
          throw e;
        }
    } else if (id === 'addcloner') {
      // An effector with no clones to change: put a Cloner between it and whatever feeds it. The Cloner takes the
      // effector's place on the map and the effector steps to the right, so the chain still reads left to right.
      const src = n.inputs[0],
        cl = graph.add('g3clone', { x: n.x, y: n.y });
      n.x += NODE_W + 44;
      if (src != null) graph.connect(src, cl.id, 0);
      graph.connect(cl.id, n.id, 0);
      popStatus.set(n, { demo: false, note: '' });
      editor.sync();
      commit();
      toast('Cloner added. It makes the copies, and this node works on them.');
    } else if (NODE_TYPES[n.type]?.onAction) {
      // a node that handles its own buttons (Button)
      const msg = NODE_TYPES[n.type].onAction(n, id);
      if (msg) toast(msg);
      if (editor.sel === n.id) editor.renderInspector();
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
    } else if (id === 'face') {
      toast('Loading the face model…');
      await inputs.startFace();
      toast('Face tracking is on. Look at the camera.');
    } else if (id === 'hand') {
      toast('Loading the hand model…');
      await inputs.startHand();
      toast('Hand tracking is on. Show your hand to the camera.');
    } else if (id === 'midi') {
      const d = await midi.start();
      editor.renderInspector();
      toast(
        d.length
          ? `MIDI is on: ${d.join(', ')}. Press Learn, then move a control.`
          : 'MIDI is on, but no controller is plugged in. Plug one in and it’s picked up straight away.',
      );
    } else if (id === 'midilearn') {
      await midi.start();
      midi.learn = m => {
        n.params.kind = m.kind;
        if (m.kind !== 2) n.params.num = m.num;
        n.params.chan = m.ch + 1;
        if (editor.sel === n.id) editor.renderInspector();
        commit();
        toast(`Learned: ${describeMidi(m)}.`, 2600);
      };
      editor.renderInspector();
      toast('Move a knob, fader, pad or key on your controller…', 8000);
    } else if (id === 'blockopen') enterBlock(n);
    else if (id === 'blocksave') {
      saveToLibrary(n);
      toast(`Saved “${n.name || 'Block'}” to My blocks. Add it from the Add node menu in any project.`);
    } else if (id === 'blockunpack') {
      const r = unpackBlock(editor.graph, n.id);
      if (!r || r.msg) return toast(r?.msg || 'That Block could not be unpacked.');
      editor.sel = null;
      editor.sync();
      commit();
      toast(`Unpacked ${r.count} node${r.count === 1 ? '' : 's'}. Undo packs them again.`);
    }
  } catch (e) {
    if (window.self !== window.top && /camera|microphone|NotAllowed|Permission|getUserMedia|NotFound|Security/i.test(e.name + e.message)) {
      toast('The camera and microphone are blocked inside this preview. Open the full hosted site to use them.');
      return;
    }
    if (e.name === 'NotSupported') return toast(e.message, 7000);
    const denied = /denied|NotAllowed|Permission|SecurityError/i.test(e.name + e.message);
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
  layOut(graph.aspect);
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
const msPlay = $('#ms-play');
// music stops with the picture, and doesn't play on from a page nobody is looking at
function holdSongs(tap) {
  inputs.held = runner.paused || document.hidden;
  if (inputs.songs.size) inputs.playSongs(tap);
}
document.addEventListener('visibilitychange', () => holdSongs(false));
function setPaused(p) {
  runner.paused = p;
  holdSongs(true);
  pauseBtn.setAttribute('aria-pressed', String(p));
  pauseBtn.querySelector('span').textContent = p ? 'Play' : 'Pause';
  msPlay.setAttribute('aria-pressed', String(p));
  msPlay.setAttribute('aria-label', p ? 'Play' : 'Pause');
}
pauseBtn.addEventListener('click', () => setPaused(!runner.paused));
msPlay.addEventListener('click', () => setPaused(!runner.paused));
$('#add-node').addEventListener('click', e => {
  const r = e.currentTarget.getBoundingClientRect();
  editor.openAddMenu(r.left, r.bottom + 6, null);
});
$('#surprise').addEventListener('click', () => {
  const g = new Graph();
  // Keep the file mapping across, because surprise() may build on a photo, video or camera you already
  // had: cfg.files is keyed by node id, so it carries the node's id over too. Anything it did not keep
  // is dropped afterwards, so a stale id can never hand a file to an unrelated node later on.
  g.cfg = { ...graph.cfg };
  surprise(g, graph);
  g.cfg.files = Object.fromEntries(Object.entries(g.cfg.files || {}).filter(([id]) => g.nodes.has(+id)));
  startProject(g, 'Surprise');
  toast('A fresh random chain. Press again for another, or tweak anything.');
});
$('#remix').addEventListener('click', () => {
  for (const n of editor.graph.nodes.values()) {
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
    startProject(g, L.name);
  });
  const pic = document.createElement('img');
  pic.className = 'look-pic';
  pic.loading = 'lazy';
  pic.decoding = 'async';
  pic.alt = '';
  pic.src = L.pic;
  pic.addEventListener('error', () => pic.remove());
  b.prepend(pic);
  L.el = b;
  looksGrid.append(b);
});
// find a look by its name, what it says, the nodes in it, or its kind
let lookKind = '';
function filterLooks() {
  const words = $('#looks-q').value.toLowerCase().split(/\s+/).filter(Boolean);
  let n = 0;
  for (const L of LOOKS) {
    const text = `${L.name} ${L.note} ${L.chain.join(' ')} ${L.kinds.join(' ')}`.toLowerCase(),
      on = (!lookKind || L.kinds.includes(lookKind)) && words.every(w => text.includes(w));
    L.el.hidden = !on;
    n += on;
  }
  $('#looks-none').hidden = n > 0;
  for (const c of $('#looks-chips').children) c.setAttribute('aria-pressed', String(c.dataset.kind === lookKind));
}
for (const k of ['', ...LOOK_KINDS]) {
  const c = document.createElement('button');
  c.className = 'chip';
  c.type = 'button';
  c.dataset.kind = k;
  c.textContent = k || 'All';
  c.addEventListener('click', () => {
    lookKind = k;
    filterLooks();
  });
  $('#looks-chips').append(c);
}
$('#looks-q').addEventListener('input', filterLooks);
filterLooks();

// ---------- my projects dialog ----------
const projDlg = $('#projects');
async function showProjects() {
  await keepProject();
  const list = await allProjects().catch(() => []),
    grid = $('#projects-grid');
  grid.replaceChildren(
    ...list.map(p => {
      const el = document.createElement('div');
      el.className = 'proj' + (p.id === graph.cfg.proj ? ' here' : '');
      el.innerHTML =
        '<button class="proj-open" type="button"><img class="proj-pic" alt=""></button><input type="text" maxlength="60" aria-label="Project name" autocomplete="off"><small></small><div class="proj-tools"><button type="button">Copy</button><button type="button">Delete</button></div>';
      const [openB, name, when, tools] = el.children,
        [copyB, delB] = tools.children;
      if (p.pic) openB.firstChild.src = p.pic;
      openB.setAttribute('aria-label', 'Open ' + p.name);
      name.value = p.name;
      when.textContent = p.id === graph.cfg.proj ? 'Open now' : ago(p.when);
      openB.addEventListener('click', () => {
        projDlg.close();
        openProject(p.id);
      });
      name.addEventListener('change', async () => {
        p.name = name.value.trim() || 'Untitled';
        name.value = p.name;
        if (p.id === graph.cfg.proj) {
          graph.cfg.title = p.name;
          persist();
        }
        await putProject(p).catch(() => toast('The new name could not be saved.'));
      });
      copyB.addEventListener('click', async () => {
        const j = JSON.parse(p.json),
          id = newKey();
        j.cfg = { ...j.cfg, proj: id, title: p.name + ' copy' };
        await putProject({ ...p, id, name: p.name + ' copy', when: Date.now(), json: JSON.stringify(j) }).catch(() =>
          toast('No room to copy it.'),
        );
        showProjects();
      });
      delB.addEventListener('click', async () => {
        if (!delB.classList.contains('sure')) {
          delB.classList.add('sure');
          delB.textContent = 'Really delete?';
          setTimeout(() => {
            delB.classList.remove('sure');
            delB.textContent = 'Delete';
          }, 3500);
          return;
        }
        await dropProject(p.id).catch(() => {});
        if (p.id === graph.cfg.proj) {
          const g = new Graph();
          g.cfg = { ...graph.cfg, files: {} };
          g.add('output', { x: 400, y: 100 });
          beginProject(g);
          runner.freeAll();
          replaceGraph(g);
          history.reset(graph.toJSON());
          updateHistoryButtons();
          editor.fit();
          persist();
        }
        showProjects();
      });
      return el;
    }),
  );
  if (!list.length) grid.textContent = 'Nothing here yet. Change something and your project appears by itself.';
  if (!projDlg.open) projDlg.showModal();
}
function newProject() {
  const g = new Graph();
  g.cfg = { ...graph.cfg, files: {} };
  g.add('output', { x: 400, y: 100 });
  startProject(g);
}
$('#projects-close').addEventListener('click', () => projDlg.close());
$('#projects-new').addEventListener('click', () => {
  projDlg.close();
  newProject();
});
projDlg.addEventListener('click', e => {
  if (e.target === projDlg) projDlg.close();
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
// A finished recording or picture. On a phone the share sheet saves it to Photos (or sends it anywhere);
// it needs a tap of its own, so a small "ready" sheet offers it. Computers simply download the file.
const readyDlg = $('#ready');
function deliver(blob, name, kind) {
  const file = new File([blob], name, { type: blob.type });
  const mb = blob.size / 1048576;
  if (matchMedia('(pointer:coarse)').matches && canShareFile(file)) {
    $('#ready-title').textContent = kind === 'video' ? 'Your video is ready' : 'Your picture is ready';
    $('#ready-sub').textContent =
      `${name} · ${mb < 1 ? Math.max(1, Math.round(mb * 1024)) + ' KB' : mb.toFixed(1) + ' MB'}. ` +
      (kind === 'video' ? 'Choose Save Video to put it in Photos.' : 'Choose Save Image to put it in Photos.');
    $('#ready-share').onclick = async () => {
      try {
        await navigator.share({ files: [file] });
        readyDlg.close();
      } catch (e) {
        if (e.name !== 'AbortError') toast('Sharing didn’t work here. Use Download instead.');
      }
    };
    $('#ready-dl').onclick = () => {
      download(blob, name);
      readyDlg.close();
    };
    readyDlg.showModal();
    return;
  }
  download(blob, name);
  toast(kind === 'video' ? `Recording saved as ${extFor(blob.type).toUpperCase()}.` : 'Saved the current frame as a PNG.');
}
$('#ready-close').addEventListener('click', () => readyDlg.close());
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
  item('My projects', 'Open, rename or delete the projects on this device', showProjects);
  item('New project', 'Start from an empty canvas. This one is kept', newProject);
  item('Live panel', 'Your own sliders, buttons and pads for playing live', () => panel.set(true));
  item('Second screen', 'The picture alone, for a projector or monitor', openScreen);
  item('Share link', 'A link that opens this effect live for anyone', openShareDialog);
  item('Export graph', 'Save this setup as a .json file', () =>
    download(new Blob([JSON.stringify(graph.toJSON(), null, 1)], { type: 'application/json' }), `spectra-graph-${stamp()}.json`),
  );
  item('Import graph', 'Load a .json file you exported', () => $('#graph-pick').click());
  item('Clear graph', 'Empty this project. Undo brings it back', () => {
    const g = new Graph();
    g.cfg = { ...graph.cfg, files: {} };
    g.add('output', { x: 400, y: 100 });
    runner.freeAll();
    replaceGraph(g);
    editor.fit();
    commit();
  });
  if (store.get(PREV_STORE))
    item('Bring back previous project', 'The one you had before keeping a shared effect', () => {
      const prev = store.get(PREV_STORE);
      try {
        const g = Graph.from(JSON.parse(prev));
        store.set(PREV_STORE, JSON.stringify(graph.toJSON()));
        runner.freeAll();
        replaceGraph(g);
        editor.fit();
        commit();
        restoreFiles();
        toast('Your previous project is back. The one you just had is kept here too, so you can swap again.');
      } catch {
        toast('The previous project could not be read.');
      }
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
    startProject(g, f.name.replace(/\.json$/i, ''));
    keepProject(true);
    toast('Graph imported.');
  } catch {
    toast('That file isn’t a Spectra graph. Export one from the Project menu first.');
  }
});

// ---------- share links ----------
const shareDlg = $('#share');
async function openShareDialog() {
  let frag;
  try {
    frag = await encodeGraph(graph.toJSON());
  } catch {
    toast('This browser couldn’t make a link. Use Project → Export graph instead.');
    return;
  }
  const url = linkFor(frag);
  $('#share-url').value = url;
  const local = [...graph.nodes.values()].some(n => ['media', 'scan3d'].includes(n.type) && graph.cfg.files?.[n.id]);
  const notes = [];
  if (local)
    notes.push('Your own footage and 3D scans stay on this device. People who open the link see the demo picture until they load theirs.');
  if ([...graph.nodes.values()].some(n => n.type === 'camera')) notes.push('It uses the camera: they’ll be asked before theirs turns on.');
  if (url.length > 30000)
    notes.push(
      `It’s a long link (${Math.round(url.length / 1000)}k characters): some chat apps cut long links, so email or notes work best.`,
    );
  $('#share-note').textContent = notes.join(' ');
  $('#share-native').hidden = !navigator.share;
  shareDlg.showModal();
  if (!matchMedia('(pointer:coarse)').matches) $('#share-url').select();
}
$('#share-btn').addEventListener('click', openShareDialog);
$('#share-close').addEventListener('click', () => shareDlg.close());
shareDlg.addEventListener('click', e => {
  if (e.target === shareDlg) shareDlg.close();
});
$('#share-copy').addEventListener('click', async () => {
  const u = $('#share-url');
  try {
    await navigator.clipboard.writeText(u.value);
  } catch {
    u.select();
    document.execCommand?.('copy');
  }
  $('#share-copy').textContent = 'Copied';
  setTimeout(() => ($('#share-copy').textContent = 'Copy link'), 1600);
});
$('#share-native').addEventListener('click', async () => {
  try {
    await navigator.share({ title: 'A Spectra effect', text: 'Open this to see it live, then make it yours:', url: $('#share-url').value });
  } catch {
    /* closed the share sheet */
  }
});
$('#share-test').addEventListener('click', () => window.open($('#share-url').value, '_blank', 'noopener'));

// Opening a link: show the shared graph, keep the person's own project safe until they decide.
const sharedBar = $('#shared-bar');
function clearHash() {
  window.history.replaceState(null, '', location.pathname + location.search); // (`history` here is the undo stack)
}
async function openShared() {
  if (!hasShare(location.hash)) return;
  let json;
  try {
    json = await decodeGraph(location.hash);
  } catch (e) {
    toast(e.message, 7000);
    clearHash();
    return;
  }
  const g = Graph.from(json);
  if (g.nodes.size < 2) {
    toast('That link holds an empty graph.');
    clearHash();
    return;
  }
  if (!sharedView) sharedView = { prev: graph.toJSON() };
  runner.freeAll();
  replaceGraph(g);
  history.reset(graph.toJSON());
  updateHistoryButtons();
  editor.fit();
  document.body.classList.add('shared');
  sharedBar.hidden = false;
  $('#shared-cam').hidden = ![...graph.nodes.values()].some(n => n.type === 'camera');
  if (narrow()) setMode('output');
}
$('#shared-keep').addEventListener('click', () => {
  if (!sharedView) return;
  // the old project is kept aside (Project → Bring back previous project)
  if (sharedView.prev.nodes?.length > 1) store.set(PREV_STORE, JSON.stringify(sharedView.prev));
  sharedView = null;
  sharedBar.hidden = true;
  document.body.classList.remove('shared');
  clearHash();
  beginProject(graph, 'Shared effect');
  born.clear();
  persist();
  toast('It’s yours now: change anything. Your previous project is under Project → Bring back previous project.', 5200);
});
$('#shared-close').addEventListener('click', () => {
  if (!sharedView) return;
  const prev = sharedView.prev;
  sharedView = null;
  sharedBar.hidden = true;
  document.body.classList.remove('shared');
  clearHash();
  runner.freeAll();
  replaceGraph(Graph.from(prev));
  history.reset(graph.toJSON());
  updateHistoryButtons();
  editor.fit();
  restoreFiles();
});
$('#shared-cam').addEventListener('click', () => {
  const cam = [...graph.nodes.values()].find(n => n.type === 'camera');
  if (cam && !inputs.cameraOn) handleAction(cam, 'camera');
  $('#shared-cam').hidden = true;
});
addEventListener('hashchange', openShared);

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
// ---------- playing live ----------
const panel = setupPanel({
  box: $('#perform'),
  graph: () => graph,
  commit: () => commit(),
  sync: () => editor.sync(),
  press: n => NODE_TYPES.button.onAction(n, 'press'),
});
panelReady = () => panel.open && !document.activeElement?.closest?.('#perform input') && panel.draw();
let screen2 = null;
function openScreen() {
  if (screen2 && !screen2.closed) return void screen2.win.focus();
  // a phone has no second window: the picture fills the screen, and the phone's own mirroring sends it on
  if (matchMedia('(pointer: coarse)').matches) {
    setFs(true);
    return toast('Only the picture is showing now. Turn on Screen Mirroring or casting on your phone to send it to a TV or projector.');
  }
  screen2 = secondScreen('Spectra');
  if (!screen2) toast('The browser blocked the new window. Allow pop-ups for this page, then try again.');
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
  // A preview stepped down to keep a slow device smooth goes back up to the chosen quality for the one
  // frame saved (nothing restarts: a size change keeps every node's state), then down again.
  const cap = graph.previewCap;
  if (cap) {
    graph.previewCap = null;
    runner.frame(0, new Set());
  }
  const rt = runner.res.get(graph.viewId != null ? graph.viewId : graph.output()?.id);
  if (cap) graph.previewCap = cap;
  if (!rt) return;
  const img = eng.snapshot(rt),
    cv = document.createElement('canvas');
  cv.width = img.width;
  cv.height = img.height;
  cv.getContext('2d').putImageData(img, 0, 0);
  cv.toBlob(b => deliver(b, `spectra-${stamp()}.png`, 'picture'), 'image/png');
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
    if (rec.mr.state === 'recording') rec.mr.stop();
    return;
  }
  const type = pickVideoType();
  if (!type || !HTMLCanvasElement.prototype.captureStream) {
    toast('This browser can’t record video. Use Save frame, or try Safari, Chrome or Edge.');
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
  const stream = cv.captureStream(30);
  let sound = null;
  try {
    sound = pickVideoType(undefined, SOUND_TYPES) && inputs.recordSound();
  } catch {
    /* no sound to be had: the picture still records */
  }
  if (sound) stream.addTrack(sound.track);
  const mr = new MediaRecorder(stream, {
      mimeType: sound ? pickVideoType(undefined, SOUND_TYPES) : type,
      videoBitsPerSecond: Math.round(Math.min(60e6, Math.max(10e6, W * Hh * 30 * 0.2))),
    }),
    chunks = [];
  mr.ondataavailable = e => e.data.size && chunks.push(e.data);
  mr.onstop = () => {
    sound?.stop();
    clearInterval(rec.timer);
    $('#record').classList.remove('on');
    $('#record span').textContent = 'Record';
    rec = null;
    const kind = (mr.mimeType || type).split(';')[0];
    if (!chunks.length) return toast('Nothing was recorded. Record for at least a second.');
    deliver(new Blob(chunks, { type: kind }), `spectra-${stamp()}.${extFor(kind)}`, 'video');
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
  mr.start(1000); // hand data over every second, so a long take never sits in one huge buffer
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
// and a node's settings open as a card when you double-tap it. Output: the big preview with all its tools.
const stage = $('#stage'),
  viewer = $('#viewer'),
  MODE_KEY = 'flux-phone-mode',
  PIP_KEY = 'flux-pip',
  TAP_HINT = 'flux-tap-hint';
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
  // on a computer Save and Record are in the bar at the top, always in reach; on a phone they are under the picture
  const wide = !narrow(),
    acts = [$('#save'), $('#record')];
  if (wide !== (acts[0].parentElement === $('.bar'))) {
    if (wide) $('#share-btn').before(...acts);
    else $('.vb-row.tools').append(...acts);
  }
}
dividers(() => editor.measure());
for (const b of document.querySelectorAll('.tabs button')) b.addEventListener('click', () => setMode(b.dataset.tab));
// slide the map by so much, smoothly
function glide(dx, dy) {
  const v = editor.view,
    x0 = v.x,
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
}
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
    const n = editor.graph.nodes.get(id); // the graph on screen (a Block's inside, when one is open)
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
    glide(dx, dy);
  },
  // On a computer the settings column opens beside the map when a node is picked. If it would cover that very node, the
  // map slides over: after the time a double click takes, so the second click still finds the node where it was.
  wasOpen: false,
  uncover(id) {
    const was = this.wasOpen;
    this.wasOpen = id != null;
    if (id == null || was || !columns() || fs) return;
    setTimeout(() => {
      const n = editor.graph.nodes.get(id);
      if (!n || editor.sel !== id || editor.drag || !columns()) return;
      editor.measure();
      const v = editor.view,
        over = v.x + (n.x + NODE_W) * v.k - (editor.paneRect.w - 24);
      if (over > 0) glide(-Math.min(over, Math.max(0, v.x + n.x * v.k - 12)), 0);
    }, 420);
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
    else if (!$('#menu').hidden) editor.closeMenu();
    else if (focus.length && !typing) exitTo(focus.length - 1);
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !typing) {
    e.preventDefault();
    restore(e.shiftKey ? history.redo() : history.undo());
    return;
  }
  if ((e.metaKey || e.ctrlKey) && !typing && !document.querySelector('dialog[open]')) {
    const k = e.key.toLowerCase(),
      act = { c: copyNodes, v: pasteNodes, d: dupNodes, a: pickAll }[k];
    // Copy with nothing picked is left alone, so ordinary text can still be copied
    if (act && !(k === 'c' && (String(getSelection()) || (!editor.many.size && editor.sel == null)))) {
      e.preventDefault();
      act();
      return;
    }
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

// ---------- several nodes at once ----------
const CLIP = 'spectra-copied';
editor.cb.onMany = (n, picking) => {
  $('#many-bar').hidden = !picking && n < 2;
  document.body.classList.toggle('picking', picking || n > 1);
  $('#pick-many').setAttribute('aria-pressed', String(picking));
  $('#many-n').textContent = n ? `${n} picked` : 'Tap nodes, or drag a box';
  for (const id of ['#many-copy', '#many-dup', '#many-del']) $(id).disabled = !n;
  $('#many-paste').disabled = !store.get(CLIP);
};
// a pasted clip, scan or model brings its own file along
editor.cb.onPaste = ns => {
  if (ns.some(n => graph.cfg.files?.[n.id])) restoreFiles();
};
function copyNodes() {
  const t = editor.copyMany();
  if (!t) return toast('Pick some nodes first. The Output stays where it is.');
  store.set(CLIP, t);
  editor.cb.onMany(editor.many.size, editor.picking);
  toast('Copied. Paste works in any of your projects.');
}
function pasteNodes() {
  const t = store.get(CLIP),
    n = t ? editor.pasteMany(t) : 0;
  toast(n ? `Pasted ${n} node${n === 1 ? '' : 's'}.` : 'Nothing copied yet.');
}
function dupNodes() {
  const t = editor.copyMany();
  if (t) editor.pasteMany(t, true);
}
function pickAll() {
  editor.pickMany([...editor.graph.nodes.keys()]);
}
$('#pick-many').addEventListener('click', () => editor.setPicking(!editor.picking));
$('#many-all').addEventListener('click', pickAll);
$('#many-copy').addEventListener('click', copyNodes);
$('#many-paste').addEventListener('click', pasteNodes);
$('#many-dup').addEventListener('click', dupNodes);
$('#many-del').addEventListener('click', () => {
  const n = editor.deleteMany();
  toast(n ? `Deleted ${n}. Undo brings them back.` : 'The Output can’t be deleted.');
});
$('#many-done').addEventListener('click', () => editor.setPicking(false));

// ---------- loop ----------
let last = performance.now(),
  frames = 0,
  fpsT = last;
const fpsEl = $('#fps'),
  msFps = $('#ms-fps'),
  msOps = $('#ms-ops');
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
  lastPopVer = 0,
  fastMs = 0;
// Any tap anywhere is a chance to start a video the browser would not start on its own (iOS refuses
// in Low Power Mode, and refuses again once loading the file has carried us outside the tap that
// opened the picker), and the same goes for a filmed demo scene. Restarting an already-running video
// costs nothing, so this just runs on every tap rather than trying to guess when it is needed. The sound context
// (microphone, a video's sound) is resumed here too, in case the phone paused it.
for (const ev of ['pointerdown', 'touchend'])
  addEventListener(
    ev,
    () => {
      inputs.playVideos();
      playClips();
      inputs.resumeAudio();
      inputs.playSongs(true);
    },
    { capture: true, passive: true },
  );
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
  inputs.updateFace(now);
  const pv = editor.previews(),
    vis = new Set(pv.map(p => p.id));
  // inside a Block, the main graph only needs to run that Block; it renders the nodes on screen inside it
  let rootVis = vis;
  if (focus.length) {
    app.focusVis = vis;
    rootVis = new Set([focus[0].id]);
  }
  const busy = now < touchHold && narrow();
  let viewRT = busy && skip++ % 4 && lastViewRT ? lastViewRT : (lastViewRT = runner.frame(dt, rootVis));
  if (inputs.songs.size) inputs.playSongs();
  const sr = scopeRunner();
  if (focus.length && sr) {
    const ig = editor.graph;
    if (ig.viewId != null && sr.res.get(ig.viewId)) viewRT = sr.res.get(ig.viewId);
  }
  if (screen2) {
    if (screen2.closed) screen2 = null;
    else if (viewRT) {
      // drawn big across the page's own canvas first, copied to the other window, then the page is drawn as usual
      const a = graph.aspect,
        w = Math.min(innerWidth, innerHeight * a),
        q = eng.dpr;
      eng.beginScreen();
      eng.blit(viewRT, { x: 0, y: 0, w, h: w / a }, { x: 0, y: 0, w: innerWidth, h: innerHeight }, a);
      screen2.draw(eng.canvas, 0, 0, Math.round(w * q), Math.round((w / a) * q));
    }
  }
  eng.beginScreen();
  const full = { x: 0, y: 0, w: innerWidth, h: innerHeight },
    asp = graph.aspect;
  const r = hole.getBoundingClientRect();
  for (const p of pv) eng.blit(sr?.res.get(p.id) || null, p.box, editor.paneRect, asp);
  // the output goes on top, so the floating window never shows a node preview through it
  if (r.width > 4 && r.height > 4) {
    eng.blit(viewRT, { x: r.left, y: r.top, w: r.width, h: r.height }, full, asp);
    if (buildMode.on()) drawPip(r);
  }
  if (sr) editor.drawScopes(sr);
  if (rec && viewRT) {
    const img = eng.snapshot(viewRT, rec.W, rec.Hh);
    rec.g2.putImageData(img, 0, 0);
  }
  // A particle node only learns it is running on the stand-in fountain while it renders, so the
  // label on the node is put up from here. One integer compare a frame; the number only moves when
  // a node's answer actually changes.
  if (popStatusVer !== lastPopVer) {
    lastPopVer = popStatusVer;
    editor.refreshAll();
    // a button that shows only while it applies (Put a Cloner in front of it) follows the node's note
    const sn = editor.sel != null && graph.nodes.get(editor.sel);
    if (sn && NODE_TYPES[sn.type]?.actions?.some(a => a.when)) editor.renderInspector();
  }
  frames++;
  if (now - fpsT > 700) {
    const f = Math.round((frames * 1000) / (now - fpsT));
    fpsEl.textContent = f + ' fps';
    // the node map's status strip: how many ops are on the map you are looking at, and the frame rate
    msFps.textContent = runner.paused ? '--' : String(f);
    msOps.textContent = String(editor.graph.nodes.size).padStart(2, '0');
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
// files are matched to the project's nodes, so wait until we know which project is showing
if (startShared) openShared();
else restoreFiles();
// a GPU reset (driver crash, or a shader that ran far too long) loses every picture: say so and offer a reload
eng.canvas.addEventListener('webglcontextlost', e => {
  e.preventDefault();
  $('#fatal').hidden = false;
  $('#fatal h2').textContent = 'The graphics chip stopped responding';
  $('#fatal p').textContent =
    'This can happen with very heavy settings or shader code that never finishes. Your project is saved: reload to carry on.';
  $('#fatal-reload').hidden = false;
});
$('#fatal-reload').addEventListener('click', () => location.reload());
// Works from the home screen, and without a connection once it has been opened (see sw.js). Not inside a preview frame.
if ('serviceWorker' in navigator && window.self === window.top && (location.protocol === 'https:' || location.search === '?sw'))
  navigator.serviceWorker
    .register('./sw.js')
    .then(() => navigator.serviceWorker.ready)
    .then(r =>
      r.active?.postMessage({
        keep: [location.origin + location.pathname, ...performance.getEntriesByType('resource').map(e => e.name)].filter(u =>
          /^https?:/.test(u),
        ),
      }),
    )
    .catch(() => {});
requestAnimationFrame(() => requestAnimationFrame(() => editor.fit()));
window.addEventListener('resize', () => editor.measure());
window.__flux = {
  graph,
  runner,
  editor,
  eng,
  inputs,
  LOOKS,
  midi,
  focus,
  enterBlock,
  exitTo,
  openShared,
  get sharedView() {
    return sharedView;
  },
};
