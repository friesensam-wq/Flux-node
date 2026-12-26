// node --test tests/tracking.mjs (Node 22.7+). No browser or GPU needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Graph, Runner } from '../public/js/graph.js';
import { Inputs } from '../public/js/inputs.js';
import { slim } from '../public/js/share.js';
import { LOOKS } from '../public/js/looks.js';
import { REGION_TRACK, RegionTracker } from '../public/js/packs/region-track.js';
import { CELL_NODES, trackedCut } from '../public/js/packs/cells-3d.js';

const params = type => new Graph().add(type).params;
const P = { ...params('regiontrack'), spots: '0.125,0.5,0.25,0.25', smooth: 0 };
const cells = { ...params('spatialcells'), where: 5, cells: 12 };
function picture(left, depth = 160, size = 24) {
  const data = new Uint8Array(96 * 96 * 4);
  for (let y = 24; y < 24 + size; y++)
    for (let x = left; x < left + size; x++) {
      const k = (y * 96 + x) * 4;
      data.set([240, x < left + size / 2 ? 200 : 50, y < 36 ? 10 : 160, depth], k);
    }
  return data;
}

test('translation, depth, brief occlusion, recovery, seek and loss', () => {
  const tracker = new RegionTracker();
  const step = (d, t) => tracker.step(d, 96, 96, t, P)[0];
  const a = step(picture(12), 0);
  const b = step(picture(16, 230), 0.04);
  assert.equal(a.id, b.id);
  assert.ok(b.z > a.z && b.vx > 0 && Math.abs(b.u0 - 16/96) < 0.015);
  assert.ok(step(new Uint8Array(96 * 96 * 4), 0.08).opacity < 1);
  assert.equal(step(picture(17), 0.12).id, a.id);
  assert.notEqual(step(picture(12), 0).id, a.id);
  for (let i = 1; i <= 6; i++) step(new Uint8Array(96 * 96 * 4), i / 10);
  assert.equal(step(new Uint8Array(96 * 96 * 4), 0.7), undefined);
});

test('automatic seeds stay bounded, follow a translated corner and ignore a blank input', () => {
  const tracker = new RegionTracker(), auto = { ...P, spots: '', count: 3 };
  assert.equal(tracker.step(new Uint8Array(96 * 96 * 4), 96, 96, 0, auto).length, 0);
  const a = tracker.step(picture(12), 96, 96, 0.3, auto);
  const b = tracker.step(picture(14), 96, 96, 0.34, auto);
  assert.ok(a.length && a.length <= 3);
  assert.ok(b.some(r => r.vx > 0 && a.some(x => x.id === r.id)));
});

test('local subdivision retains IDs and covers the frame exactly once through overlaps', () => {
  const def = CELL_NODES[0], state = {};
  const a = { u0: 0.2, v0: 0.35, u1: 0.5, v1: 0.7, id: 7, z: 0.75, opacity: 1, vx: 0.3, vy: 0 };
  for (let kind = 0; kind < 5; kind++) {
    const s = {}, p = { ...cells, kind };
    const cut = tracks => {
      def.take(s, trackedCut(s, tracks, p, 1, () => 0.35, 1), true);
      const pieces = s.cur.cells;
      const area = pieces.reduce((v, x) => v + (x.u1 - x.u0) * (x.v1 - x.v0), 0);
      assert.ok(Math.abs(area - 1) < 1e-6);
      for (const [i, x] of pieces.entries())
        for (const y of pieces.slice(i+1))
          assert.ok(Math.min(x.u1,y.u1) <= Math.max(x.u0,y.u0)+1e-8 || Math.min(x.v1,y.v1) <= Math.max(x.v0,y.v0)+1e-8);
      const ids = pieces.filter(x => x.region).map(x => x.id);
      assert.equal(new Set(ids).size, ids.length);
      return ids;
    };
    assert.deepEqual(cut([a]), cut([{ ...a, u0: 0.32, u1: 0.62 }]));
    cut([a, { ...a, id: 9, u0: 0.25, u1: 0.8, z: 0.4 }]);
    assert.deepEqual(cut([]), []);
  }
  const low = trackedCut(state, [a], cells, 1, () => 0, 0);
  const high = trackedCut(state, [a], cells, 1, () => 1, 2);
  assert.ok(high.cells.length > low.cells.length);
});

test('depth moves the fragments, motion emits sparks and master zero restores the picture', () => {
  const def = CELL_NODES[0];
  const s = { rot: 1, clock: 1, maskMap: () => 0, turnMap: () => 1 };
  const region = { u0: 0.2, v0: 0.35, u1: 0.5, v1: 0.7, id: 7, z: 0.9, opacity: 1, vx: 0.5, vy: 0 };
  def.take(s, trackedCut(s, [region], cells, 1, () => 0.4, 1), true);
  for (const q of s.cur.cells) q.w = q.region ? 1 : 0;
  const draw = p => {
    def.pose({}, s, p, 1);
    return def.wires({}, s, p, 1, [0,0,3], 3).n;
  };
  const n = draw(cells);
  assert.ok(s.data[27] > 0);
  assert.ok(draw({ ...cells, sparks: 0, zfollow: 0 }) < n);
  assert.equal(s.data[27], 0);
  assert.equal(draw({ ...cells, master: 0 }), 0);
  assert.ok(s.cur.cells.every(x => x.a === 0));
});

test('four Looks retain every tracker port after a share round trip', () => {
  const looks = LOOKS.filter(l => l.chain.includes(REGION_TRACK.label));
  assert.equal(looks.length, 4);
  for (const l of looks) {
    const g = new Graph();
    l.build(g);
    const saved = Graph.from(slim(g.toJSON()));
    const [src, track, fx, out] = [...saved.nodes.values()];
    assert.equal(track.inputs[0], src.id);
    assert.equal(fx.inputs[0], src.id);
    assert.equal(out.inputs[0], fx.id);
    for (const [slot, port] of Object.entries(g.nodes.get(fx.id).from)) {
      assert.equal(fx.inputs[slot], track.id);
      assert.equal(fx.from[slot], port);
    }
    assert.ok(Object.values(fx.from).includes(1));
    const runner = new Runner({}, saved, {});
    runner.res.set(track.id, 'preview');
    runner.states.set(track.id, { ports: [null, 'mask'] });
    const slot = fx.inputs.findIndex((id, i) => id === track.id && fx.from[i] === 1);
    assert.equal(runner.inputPicture(fx, slot), 'mask');
    track.bypass = true;
    assert.equal(runner.inputPicture(fx, slot), 'preview');
  }
});

test('legacy placements, explicit v9 choices and new compact links', () => {
  const g = new Graph();
  g.add('spatialcells');
  const saved = g.toJSON();
  const where = data => Graph.from(data).nodes.get(1).params.where;
  assert.equal(where(slim(saved)), 1);
  assert.equal(where({ ...slim(saved), v: 9 }), 0);
  for (const value of [0,1,2,3,4,5]) {
    saved.nodes[0].params.where = value;
    assert.equal(where({ ...saved, v: 9 }), value);
  }
});

test('stale image and video callbacks cannot replace a new selection or cross a project switch', async () => {
  const pending = [], I = Object.create(Inputs.prototype);
  I.media = new Map();
  globalThis.Image = class { set src(url) { pending.push(this); } };
  globalThis.document = { createElement() {
    const events = {};
    return { videoWidth: 10, addEventListener(k, f) { events[k] = f; }, setAttribute() {}, load() { pending.push(events); }, play() {} };
  } };
  const load = file => I.loadFile(1, new File(['x'], file, { type: file.endsWith('mp4') ? 'video/mp4' : 'image/png' }));
  for (const ext of ['mp4', 'png']) {
    const older = load('first.' + ext), newer = load('last.' + ext);
    const finish = ext === 'mp4' ? 'loadedmetadata' : 'onload';
    pending.pop()[finish]();
    await newer;
    pending.pop()[finish]();
    await assert.rejects(older, { name: 'AbortError' });
    assert.equal(I.media.get(1).name, 'last.' + ext);
  }
  const failed = load('bad.png');
  pending.pop().onerror();
  await assert.rejects(failed);
  assert.equal(I.media.get(1).name, 'last.png');
  const stale = load('old.png');
  I.turns.clear();
  pending.pop().onload();
  await assert.rejects(stale, { name: 'AbortError' });
  I.releaseMedia(I.media.get(1));
});
