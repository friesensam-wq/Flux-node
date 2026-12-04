// Flux smoke tests. Runs the site in a headless browser and checks that:
//  1. every node type compiles and renders without errors,
//  2. every Look loads without errors,
//  3. on a phone-sized touch screen, nodes can be selected and dragged (also after a "lost" finger),
//  4. loaded files are kept on the device across a reload,
//  5. signal tools chain like CHOPs (Audio in -> Audio spectrum -> Trigger -> Lag) and drive sliders.
// Usage:  node tests/run.js            (needs Playwright with Chromium; no other setup)
//         node tests/run.js nodes      (just one part: nodes, looks, signals, loops, touch or files)
const http = require('http'),
  fs = require('fs'),
  path = require('path');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..', 'public');
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.png': 'image/png',
};
const only = process.argv[2];
let failed = 0;
const ok = (cond, msg) => {
  console.log((cond ? '  ✓ ' : '  ✗ ') + msg);
  if (!cond) failed++;
};

function serve() {
  return new Promise(res => {
    const srv = http.createServer((q, r) => {
      const u = decodeURIComponent(q.url.split('?')[0]);
      const f = path.join(ROOT, u === '/' ? 'index.html' : u);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
        r.writeHead(404);
        return r.end();
      }
      r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(r);
    });
    srv.listen(0, () => res(srv));
  });
}
async function page(b, url, opts = {}) {
  const ctx = await b.newContext(opts);
  const p = await ctx.newPage();
  p.errs = [];
  p.on('console', m => {
    if (
      (m.type() === 'error' || m.type() === 'warning') &&
      !/GPU stall|GL Driver|Failed to load resource|Automatic fallback to software/.test(m.text())
    )
      p.errs.push(m.text().slice(0, 300));
  });
  p.on('pageerror', e => p.errs.push('PAGEERR ' + e.message));
  await p.goto(url);
  await p.waitForSelector('.node', { timeout: 60000 });
  await p.waitForTimeout(500);
  p.ctx = ctx;
  return p;
}

(async () => {
  const srv = await serve();
  const url = `http://localhost:${srv.address().port}/index.html`;
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    if (!only || only === 'nodes') {
      console.log('Every node type renders');
      const p = await page(b, url, { viewport: { width: 900, height: 600 } });
      const res = await p.evaluate(async () => {
        const f = window.__flux;
        const { NODE_TYPES } = await import('./js/nodes.js');
        const bad = [];
        let n = 0;
        f.graph.cfg.height = 360;
        for (const [type, def] of Object.entries(NODE_TYPES)) {
          if (type === 'output' || def.cat === 'mod') continue;
          n++;
          for (const id of [...f.graph.nodes.keys()]) f.graph.remove(id);
          f.runner.errors.clear();
          const src = f.graph.add('media', { x: 0 });
          const node = f.graph.add(type, { x: 300 });
          const out = f.graph.add('output', { x: 600 });
          if (def.inputs) f.graph.connect(src.id, node.id, 0);
          f.graph.connect(node.id, out.id, 0);
          for (let i = 0; i < 3; i++) {
            f.runner.frame(1 / 30, new Set());
          }
          if (f.runner.errors.size) bad.push(type);
        }
        // signals: evaluate each one
        for (const [type, def] of Object.entries(NODE_TYPES)) {
          if (def.cat !== 'mod') continue;
          n++;
          try {
            const v = def.evalMod(Object.fromEntries(def.params.filter(p => p.t !== 'group').map(p => [p.k, p.v])), {
              t: 1,
              node: { id: 1 },
              state: {},
              app: f.runner.app,
            });
            if (!Number.isFinite(v)) bad.push(type);
          } catch {
            bad.push(type);
          }
        }
        return { n, bad };
      });
      ok(res.bad.length === 0, `${res.n} node types checked` + (res.bad.length ? `, broken: ${res.bad.join(', ')}` : ''));
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }
    if (!only || only === 'looks') {
      console.log('Every Look loads');
      const p = await page(b, url, { viewport: { width: 900, height: 600 } });
      const res = await p.evaluate(async () => {
        const f = window.__flux,
          bad = [];
        f.graph.cfg.height = 360;
        for (const L of f.LOOKS) {
          for (const id of [...f.graph.nodes.keys()]) f.graph.remove(id);
          f.runner.errors.clear();
          try {
            L.build(f.graph);
            for (let i = 0; i < 3; i++) f.runner.frame(1 / 30, new Set());
            if (f.runner.errors.size) bad.push(L.name);
          } catch (e) {
            bad.push(L.name + ' (' + e.message + ')');
          }
        }
        return { n: f.LOOKS.length, bad };
      });
      ok(res.bad.length === 0, `${res.n} Looks checked` + (res.bad.length ? `, broken: ${res.bad.join(', ')}` : ''));
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }
    if (!only || only === 'signals') {
      console.log('Signal chains (like CHOPs)');
      const p = await page(b, url, { viewport: { width: 900, height: 600 } });
      const res = await p.evaluate(() => {
        const f = window.__flux,
          g = f.graph;
        for (const id of [...g.nodes.keys()]) g.remove(id);
        const a = g.add('audioin', { params: { src: 1 } }),
          sp = g.add('aspectrum', { params: { band: 0 } }),
          tr = g.add('trigger', { params: { thr: 0.3 } }),
          lg = g.add('lag', { params: { down: 1 } }),
          px = g.add('plexus'),
          o = g.add('output');
        const wired = [g.connect(a.id, sp.id, 0), g.connect(sp.id, tr.id, 0), g.connect(tr.id, lg.id, 0), g.connect(px.id, o.id, 0)];
        const mixed = [g.connect(a.id, px.id, 0), g.connect(px.id, tr.id, 0), g.connect(lg.id, a.id, 0)];
        const loop = g.connect(lg.id, sp.id, 0);
        const b0 = g.bind(px.id, 'alpha', lg.id, 0.5);
        let hits = 0,
          prev = 0,
          maxLag = 0;
        // the demo beat kicks twice a second: three seconds should give about six hits through the chain
        for (let i = 0; i < 90; i++) {
          f.runner.frame(1 / 30, new Set());
          const v = f.runner.vals.get(tr.id);
          if (v > 0.9 && prev <= 0.9) hits++;
          prev = v;
          maxLag = Math.max(maxLag, f.runner.vals.get(lg.id));
        }
        const back = g.constructor.from(JSON.parse(JSON.stringify(g.toJSON())));
        return {
          wired: wired.every(Boolean),
          mixed: mixed.some(Boolean),
          loop,
          hits,
          maxLag,
          mode: b0?.mode,
          kept: back.nodes.get(lg.id).inputs[0] === tr.id && back.nodes.get(px.id).mods[0]?.mode === 'add',
          errors: f.runner.errors.size,
        };
      });
      ok(res.wired, 'signals wire into signal tools');
      ok(!res.mixed && !res.loop, 'pictures and signals stay apart, and loops are refused');
      ok(res.hits >= 4 && res.hits <= 8, `Audio in → Audio spectrum → Trigger fires on the beat (${res.hits} hits in 3 s)`);
      ok(res.maxLag > 0.5, 'Lag follows the hits');
      ok(res.mode === 'add' && res.kept, 'sliders driven by sound push up, and wiring survives saving');
      ok(res.errors === 0 && p.errs.length === 0, 'no errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }
    if (!only || only === 'loops') {
      console.log('Feedback loops and formulas');
      const p = await page(b, url, { viewport: { width: 900, height: 600 } });
      const res = await p.evaluate(() => {
        const f = window.__flux,
          g = f.graph;
        for (const id of [...g.nodes.keys()]) g.remove(id);
        g.cfg.height = 270;
        f.LOOKS.find(l => l.name === 'Red liquid').build(g);
        for (let i = 0; i < 150; i++) f.runner.frame(1 / 30, new Set());
        const { W, H } = g.size();
        const d = f.eng.snapshot(f.runner.res.get(g.output().id), W, H).data;
        let r = 0,
          gr = 0,
          n = 0;
        for (let i = 0; i < d.length; i += 4 * 97) ((r += d[i]), (gr += d[i + 1]), n++);
        const hadLoop = f.runner.loops.size;
        const le = [...g.nodes.values()].find(q => q.type === 'loopout');
        g.remove(le.id);
        for (let i = 0; i < 5; i++) f.runner.frame(1 / 30, new Set());
        // formulas: a good one works, a broken one is harmless
        for (const id of [...g.nodes.keys()]) g.remove(id);
        const e = g.add('expression', { params: { f: '0.25+0.5*abs(sin(1))' } }),
          e2 = g.add('expression', { params: { f: 'sin(((' } });
        f.runner.frame(1 / 30, new Set());
        return { r: r / n, g: gr / n, hadLoop, ok: f.runner.vals.get(e.id), bad: f.runner.vals.get(e2.id), errors: f.runner.errors.size };
      });
      ok(res.hadLoop === 1, 'Loop end hands its picture to Loop start');
      ok(
        res.r > res.g * 1.6 && res.r < 240,
        `Red liquid stays red and does not blow out (red ${res.r.toFixed(0)}, green ${res.g.toFixed(0)})`,
      );
      ok(
        Math.abs(res.ok - (0.25 + 0.5 * Math.sin(1))) < 0.01 && res.bad === 0,
        'formulas evaluate, and a broken one gives 0 instead of an error',
      );
      ok(res.errors === 0 && p.errs.length === 0, 'no errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }
    if (!only || only === 'touch') {
      console.log('Phone touch: select and drag nodes');
      const p = await page(b, url, { viewport: { width: 430, height: 860 }, isMobile: true, hasTouch: true });
      const cdp = await p.ctx.newCDPSession(p);
      const touch = (type, pts) =>
        cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((q, i) => ({ x: q[0], y: q[1], id: i })) });
      const drag = async (x0, y0, x1, y1) => {
        await touch('touchStart', [[x0, y0]]);
        for (let i = 1; i <= 8; i++) {
          await touch('touchMove', [[x0 + ((x1 - x0) * i) / 8, y0 + ((y1 - y0) * i) / 8]]);
          await p.waitForTimeout(16);
        }
        await touch('touchEnd', []);
        await p.waitForTimeout(200);
      };
      const visible = () =>
        p.evaluate(() =>
          [...document.querySelectorAll('.node')]
            .map(n => {
              const r = n.querySelector('header').getBoundingClientRect();
              return [+n.dataset.id, r.x + r.width * 0.3, r.y + r.height / 2];
            })
            .filter(a => a[1] > 10 && a[1] < 330 && a[2] > 120 && a[2] < 560),
        );
      const pos = id =>
        p.evaluate(id => {
          const n = window.__flux.graph.nodes.get(id);
          return [n.x, n.y, window.__flux.editor.sel];
        }, id);
      let v = await visible();
      ok(v.length >= 2, 'nodes are on screen');
      let [id, x, y] = v[0];
      let a = await pos(id);
      await drag(x, y, x + 60, y + 70);
      let c = await pos(id);
      ok(c[0] !== a[0] && c[2] === id, 'a node can be dragged and is selected');
      await p.evaluate(() => window.__flux.editor.pointers.set(999, { x: 200, y: 400 })); // a finger whose lift was lost
      v = await visible();
      [id, x, y] = v.find(q => q[0] !== c[2]) || v[0];
      a = await pos(id);
      const k0 = await p.evaluate(() => window.__flux.editor.view.k);
      await drag(x, y, x - 50, y + 60);
      c = await pos(id);
      const k1 = await p.evaluate(() => window.__flux.editor.view.k);
      ok(c[0] !== a[0] && k0 === k1, 'still works after a lost finger (no accidental zoom)');
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }
    if (!only || only === 'files') {
      console.log('Loaded files survive a reload');
      const p = await page(b, url, { viewport: { width: 900, height: 600 } });
      const ply =
        'ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n0 0 0 255 0 0\n1 0 0 0 255 0\n0 1 0 0 0 255\n3 0 1 2\n';
      const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#scan-up')]);
      await fc.setFiles({ name: 'room.ply', mimeType: 'application/octet-stream', buffer: Buffer.from(ply) });
      await p.waitForTimeout(3000);
      await p.waitForTimeout(500);
      await p.reload();
      await p.waitForSelector('.node', { timeout: 60000 });
      await p.waitForTimeout(3000);
      const n = await p.evaluate(async () => {
        const m = await import('./js/scan.js');
        const s = [...window.__flux.graph.nodes.values()].find(n => n.type === 'scan3d');
        return s && m.SCANS.has(s.id) ? m.SCANS.get(s.id).n : 0;
      });
      ok(n > 0, '3D scan is back after reload');
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }
  } finally {
    await b.close();
    srv.close();
  }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})();
