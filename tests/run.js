// Spectra smoke tests. Runs the site in a headless browser and checks that:
//  1. every node type compiles and renders without errors,
//  2. every Look loads without errors,
//  3. on a phone-sized touch screen, nodes can be selected and dragged (also after a "lost" finger),
//  4. loaded files are kept on the device across a reload,
//  5. signal tools chain like CHOPs (Audio in -> Audio spectrum -> Trigger -> Lag) and drive sliders,
//  6. Shader code compiles live, reports errors on the right line and turns uniforms into controls,
//  7. Blocks pack, run, publish controls, save, load and unpack,
//  8. MIDI in reads controllers and learns, share links open safely, recordings come out as files.
// Usage:  node tests/run.js            (needs Playwright with Chromium; no other setup)
//         node tests/run.js nodes      (just one part: nodes, hd, clone, cloth, smoke, mosh, colour, song, script, melt, pops, looks, signals, loops, shader,
//                                       blocks, midi, share, record, touch or files)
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
  '.mp4': 'video/mp4',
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
      const type = TYPES[path.extname(f)] || 'application/octet-stream',
        size = fs.statSync(f).size,
        m = /bytes=(\d*)-(\d*)/.exec(q.headers.range || '');
      // byte ranges, as a real host serves them: a browser asks for a video in pieces
      if (m) {
        const a = m[1] ? +m[1] : Math.max(0, size - +m[2]),
          z = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
        r.writeHead(206, {
          'content-type': type,
          'content-range': `bytes ${a}-${z}/${size}`,
          'content-length': z - a + 1,
          'accept-ranges': 'bytes',
        });
        return fs.createReadStream(f, { start: a, end: z }).pipe(r);
      }
      r.writeHead(200, { 'content-type': type, 'content-length': size, 'accept-ranges': 'bytes' });
      fs.createReadStream(f).pipe(r);
    });
    srv.listen(0, () => res(srv));
  });
}
async function page(b, url, opts = {}) {
  const { init, ...ctxOpts } = opts;
  const ctx = await b.newContext(ctxOpts);
  if (init) await ctx.addInitScript(init); // runs before the app's own scripts
  const p = await ctx.newPage();
  p.errs = [];
  // ("OpenGL error checking is disabled" is logged by the test browser's GPU process the first time a text
  // field takes focus; like the GPU stall notes it says nothing about the page. The face model prints its start-up
  // notes, "W1224 ... file.cc:180]" and "INFO: Created TensorFlow", as errors too)
  p.on('console', m => {
    if (
      (m.type() === 'error' || m.type() === 'warning') &&
      !/GPU stall|GL Driver|Failed to load resource|Automatic fallback to software|OpenGL error checking is disabled|^W\d{4} [\d:. ]+\S+\.cc:\d+\]|^INFO: Created TensorFlow/.test(
        m.text(),
      )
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
        // Split screen: the first picture goes in the top panel and the second underneath, each filling its panel
        {
          for (const id of [...f.graph.nodes.keys()]) f.graph.remove(id);
          const red = f.graph.add('constcolor', { params: { color: '#ff0000' } }),
            blue = f.graph.add('constcolor', { params: { color: '#0000ff' } }),
            sp = f.graph.add('splitscreen', { params: { line: 0 } }),
            out = f.graph.add('output');
          f.graph.connect(red.id, sp.id, 0);
          f.graph.connect(blue.id, sp.id, 1);
          f.graph.connect(sp.id, out.id, 0);
          for (let i = 0; i < 3; i++) f.runner.frame(1 / 30, new Set());
          const px = f.runner.eng.readSmall(f.runner.res.get(sp.id), 4, 4, {});
          // GL rows run bottom-up: row 3 is the top of the frame
          const at = row => [px[(row * 4 + 1) * 4], px[(row * 4 + 1) * 4 + 2]];
          window.__split = { top: at(3), bottom: at(0) };
        }
        // 3D build: a red sphere through a Material into Render 3D comes out red in the middle and black at the
        // corner, a whole lit scene draws without a GL error, and a picture is refused by a 3D port
        {
          const g = f.graph,
            gl = f.runner.eng.gl;
          for (const id of [...g.nodes.keys()]) g.remove(id);
          const sph = g.add('g3sphere'),
            mat = g.add('g3mat', { params: { col: '#ff0000', rough: 0.6 } }),
            box = g.add('g3box'),
            mv = g.add('g3xform', { params: { tx: 3 } }),
            glass = g.add('g3mat', { params: { kind: 1 } }),
            mg = g.add('g3merge'),
            li = g.add('g3light', { params: { kind: 2 } }),
            cam = g.add('g3cam', { params: { move: 2, turn: 0, height: 0, dist: 3, lens: 40 } }),
            ren = g.add('g3render', { params: { bgmode: 0, bg: '#000000', floor: false, vig: 0, grain: 0, glow: 0 } }),
            pic = g.add('constcolor'),
            out = g.add('output');
          g.connect(ren.id, out.id, 0);
          const wired = [
            g.connect(sph.id, mat.id, 0),
            g.connect(box.id, glass.id, 0),
            g.connect(glass.id, mv.id, 0),
            g.connect(mat.id, mg.id, 0),
            g.connect(mv.id, mg.id, 1),
            g.connect(mg.id, li.id, 0),
            g.connect(li.id, cam.id, 0),
            g.connect(cam.id, ren.id, 0),
          ].every(Boolean);
          while (gl.getError()) {}
          for (let i = 0; i < 4; i++) f.runner.frame(1 / 30, new Set());
          const glErr = gl.getError();
          // then the red sphere alone, lit by the studio set, seen square on
          g.disconnect(ren.id, 0);
          const c2 = g.add('g3cam', { params: { move: 2, turn: 0, height: 0, dist: 3, lens: 40 } });
          g.connect(mat.id, c2.id, 0);
          g.connect(c2.id, ren.id, 0);
          for (let i = 0; i < 4; i++) f.runner.frame(1 / 30, new Set());
          const px = f.runner.eng.readSmall(f.runner.res.get(ren.id), 9, 9, {});
          const at = (x, y) => [0, 1, 2].map(k => px[(y * 9 + x) * 4 + k]);
          // models: an OBJ with a square base and four sides reads as six triangles, sized to fit; an FBX says what to do
          const { parseModel } = await import('./js/geo/models.js');
          const obj = await parseModel(
            new File(['v -1 0 -1\nv 1 0 -1\nv 1 0 1\nv -1 0 1\nv 0 3 0\nf 1 2 3 4\nf 1 5 2\nf 2 5 3\nf 3 5 4\nf 4 5 1\n'], 'p.obj'),
          );
          const fbx = await parseModel(new File(['x'], 'm.fbx')).then(
            () => '',
            e => e.message,
          );
          const ob = obj.parts[0].mesh.bounds;
          const model = { tris: obj.parts[0].mesh.t, tall: +(ob.hi[1] - ob.lo[1]).toFixed(3), fbx };
          // A picture in a 3D port is no longer refused: it becomes a flat card with the picture on it,
          // so anything in the app can be cloned, placed and lit. A Material's picture port still takes one.
          const cardOk = await (async () => {
            const wired = g.connect(pic.id, ren.id, 0);
            for (let i = 0; i < 3; i++) f.runner.frame(1 / 30, new Set());
            const sc = f.runner.res.get(pic.id)?.geo;
            const { sceneOf } = await import('./js/geo/core.js');
            const card = sceneOf(f.runner.res.get(pic.id));
            g.disconnect(ren.id, 0);
            g.connect(c2.id, ren.id, 0);
            return {
              wired,
              noScene: !sc, // the picture node itself still carries no scene of its own
              items: card?.items.length ?? 0,
              printed: !!card?.items[0]?.mat?.tex,
              bothSides: !!card?.items[0]?.mesh?.open,
            };
          })();
          const picOk = !g.whyNot(pic.id, mat.id, 1);
          // the tools: copies land on every point of a 5 x 5 grid, two subdivisions make 16 triangles of each,
          // and pushing out a box's six faces gives each a lid and four walls
          for (const id of [...g.nodes.keys()]) if (id !== out.id) g.remove(id);
          const bx = g.add('g3box'),
            gr = g.add('g3grid', { params: { nx: 4, ny: 4 } }),
            cp = g.add('g3copy'),
            sd = g.add('g3subdiv', { params: { levels: 2, round: false } }),
            ex = g.add('g3extrude'),
            tw = g.add('g3twist'),
            sw = g.add('g3sweep'),
            sp = g.add('g3spiral'),
            m3 = g.add('g3merge'),
            r3 = g.add('g3render');
          g.connect(bx.id, cp.id, 0);
          g.connect(gr.id, cp.id, 1);
          g.connect(bx.id, sd.id, 0);
          g.connect(bx.id, ex.id, 0);
          g.connect(cp.id, tw.id, 0);
          g.connect(sp.id, sw.id, 0);
          [tw, sd, ex, sw].forEach((n, i) => g.connect(n.id, m3.id, i));
          g.connect(m3.id, r3.id, 0);
          g.connect(r3.id, out.id, 0);
          while (gl.getError()) {}
          for (let i = 0; i < 4; i++) f.runner.frame(1 / 30, new Set());
          const geoOf = n => f.runner.res.get(n.id)?.geo?.items[0];
          const tools = {
            copies: geoOf(tw)?.inst?.length / 16,
            subTris: geoOf(sd)?.mesh?.t,
            extTris: geoOf(ex)?.mesh?.t,
            swept: !!geoOf(sw)?.mesh,
            glErr: gl.getError(),
          };
          window.__g3 = {
            model,
            tools,
            wired,
            glErr,
            mid: at(4, 4),
            corner: at(0, 8),
            cardOk,
            picOk,
          };
        }
        // signals: evaluate each one
        for (const [type, def] of Object.entries(NODE_TYPES)) {
          if (def.cat !== 'mod') continue;
          n++;
          try {
            // everything the runner hands a signal node, so one that reads its inputs or other nodes (Script) can run
            const P = Object.fromEntries(def.params.filter(p => p.t !== 'group').map(p => [p.k, p.v]));
            const v = def.evalMod(P, {
              t: 1,
              dt: 1 / 30,
              node: { id: 1, type, params: P },
              state: {},
              app: f.runner.app,
              runner: f.runner,
              graph: f.graph,
              ins: [],
              streams: [],
            });
            if (!Number.isFinite(v)) bad.push(type);
          } catch {
            bad.push(type);
          }
        }
        // Signal tools, asked directly and over time. Two things make the obvious test useless. The
        // loop above walks these types down the picture path, where they draw nothing and so can
        // never fail - they were being counted, not checked. And reading the value back off the
        // runner proves nothing either, because the runner clamps anything that is not a finite
        // number to 0 (graph.js): a tool that returns NaN comes back as a confident 0 and silently
        // freezes whatever it drives. So call evalMod itself, carrying state from frame to frame the
        // way the runner does, with a moving input, and look at what it really returns.
        const sigBad = [];
        for (const [type, def] of Object.entries(NODE_TYPES)) {
          if (def.cat !== 'chop') continue;
          const P = Object.fromEntries(def.params.filter(q => q.t !== 'group').map(q => [q.k, q.v]));
          const st = {};
          let okAll = true;
          try {
            for (let i = 0; i < 40; i++) {
              const t = i / 30;
              // a moving input on every port, so a tool that reacts to change has something to react to
              const ins = Array.from({ length: def.inputs || 0 }, (_, k) => 0.5 + 0.5 * Math.sin(t * 6 + k));
              const v = def.evalMod(P, { t, dt: 1 / 30, node: { id: 'sig' }, state: st, app: f.runner.app, ins, streams: [] });
              if (!Number.isFinite(v)) okAll = false;
            }
          } catch {
            okAll = false;
          }
          if (!okAll) sigBad.push(type);
        }
        return {
          n,
          bad,
          nSig: Object.values(NODE_TYPES).filter(d => d.cat === 'chop').length,
          sigBad,
          split: window.__split,
          g3: window.__g3,
        };
      });
      ok(res.bad.length === 0, `${res.n} node types checked` + (res.bad.length ? `, broken: ${res.bad.join(', ')}` : ''));
      ok(
        res.sigBad.length === 0,
        `all ${res.nSig} signal tools hold a real number, frame after frame` +
          (res.sigBad.length ? `, broken: ${res.sigBad.join(', ')}` : ''),
      );
      const sp = res.split;
      ok(
        sp.top[0] > 200 && sp.top[1] < 50 && sp.bottom[0] < 50 && sp.bottom[1] > 200,
        `Split screen puts the first picture on top and the second underneath (top ${sp.top}, bottom ${sp.bottom})`,
      );
      const g3 = res.g3;
      ok(
        g3.wired && g3.glErr === 0,
        `3D build: shapes, material, glass, merge, light and camera wire up and render with no GL error (${g3.glErr})`,
      );
      ok(
        g3.mid[0] > 90 && g3.mid[1] < g3.mid[0] * 0.5 && g3.corner.every(v => v < 20),
        `3D build: a red sphere renders red in the middle of a black frame (middle ${g3.mid}, corner ${g3.corner})`,
      );
      const tl = g3.tools;
      ok(
        tl.copies === 25 && tl.subTris === 192 && tl.extTris === 60 && tl.swept && tl.glErr === 0,
        `3D tools: Copy, Subdivide, Extrude, Twist and Sweep build what they should (${JSON.stringify(tl)})`,
      );
      ok(
        g3.model.tris === 6 && g3.model.tall === 2 && /GLB/.test(g3.model.fbx),
        `3D model: an OBJ is read and sized to fit, and an FBX explains how to export a GLB (${JSON.stringify(g3.model).slice(0, 80)})`,
      );
      ok(
        g3.cardOk.wired && g3.cardOk.noScene && g3.cardOk.items === 1 && g3.cardOk.printed && g3.cardOk.bothSides && g3.picOk,
        `3D build: a picture in a 3D port becomes a two-sided card printed with it, and a Material’s picture port still takes one (${JSON.stringify(g3.cardOk)})`,
      );
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }
    if (!only || only === 'clone') {
      console.log('Cloners and effectors');
      const p = await page(b, url, { viewport: { width: 900, height: 600 } });
      const r = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph,
          gl = f.runner.eng.gl;
        const { popStatus } = await import('./js/pops/core.js');
        g.cfg.height = 360;
        const clear = () => {
          for (const id of [...g.nodes.keys()]) g.remove(id);
        };
        const run = (k = 3) => {
          for (let i = 0; i < k; i++) f.runner.frame(1 / 30, new Set());
        };
        // a chain of nodes, wired port by port ({ k: [source, ...] }), the last one viewed so the runner works it out
        const chain = list => {
          clear();
          const ns = list.map(([type, params]) => g.add(type, { params: params || {} }));
          list.forEach(([, , ins], i) => (ins || []).forEach((src, port) => src != null && g.connect(ns[src].id, ns[i].id, port)));
          g.viewId = ns[ns.length - 1].id;
          return ns;
        };
        const items = n => f.runner.res.get(n.id)?.geo?.items || [];
        const copies = n => items(n).reduce((t, it) => t + (it.inst ? it.inst.length / 16 : 0), 0);
        const noteOf = n => popStatus.get(g.nodes.get(n.id))?.note || '';
        const res = {};
        // every layout makes the clones it says it will
        const lay = (params, shape) => {
          const ns = shape ? chain([shape, ['g3clone', params, [null, 0]]]) : chain([['g3clone', params]]);
          run();
          return copies(ns[ns.length - 1]);
        };
        res.counts = {
          grid: lay({}),
          honey: lay({ nx: 14, nz: 14, hex: true }),
          ring: lay({ layout: 1, rn: 24 }),
          line: lay({ layout: 2, ln: 16 }),
          spiral: lay({ layout: 3, sn: 90 }),
          ball: lay({ layout: 4, bn: 200 }),
          scatter: lay({ layout: 5, xn: 300 }),
          surface: lay({ layout: 6, fn: 400 }, ['g3torus']),
          points: lay({ layout: 7 }, ['g3grid', { nx: 4, ny: 4 }]),
        };
        {
          const [cl] = chain([['g3clone']]);
          run();
          const it = items(cl)[0];
          res.arrays = { cn: it.cn, cid: it.cid?.length, glow: it.iglow?.length, col: it.icol?.length, note: noteOf(cl) };
          // nothing changed: the same arrays are handed on, so nothing is uploaded again
          run(1);
          res.sameWhenStill = items(cl)[0].inst === it.inst;
          const [, cl2] = chain([['g3box'], ['g3clone', { layout: 6 }, [0]]]);
          run();
          res.noShapeNote = noteOf(cl2);
        }
        // several objects merged in take turns
        {
          const ns = chain([['g3sphere'], ['g3box'], ['g3merge', {}, [0, 1]], ['g3clone', {}, [2]]]);
          run();
          res.turns = items(ns[3]).map(it => it.inst.length / 16);
        }
        // the Effector: a ball of radius 1 with a hard edge, standing in the middle of the 10 x 10 floor, lifts the
        // twelve clones inside it by 1 and colours and lights them; the rest stay where they were
        {
          const ns = chain([
            ['g3clone'],
            ['g3effect', { field: 1, fmove: 0, fr: 1, fsoft: 0, my: 1, ry: 0, sc: 1, col: '#ff0000', colamt: 1, glow: 1 }, [0]],
          ]);
          run();
          const it = items(ns[1])[0];
          let up = 0,
            flat = 0,
            red = 0,
            lit = 0;
          for (let k = 0; k < it.inst.length / 16; k++) {
            const y = it.inst[k * 16 + 13];
            if (Math.abs(y - 1) < 1e-3) up++;
            else if (Math.abs(y) < 1e-3) flat++;
            if (it.icol[k * 3] > 0.99 && it.icol[k * 3 + 1] < 0.01) red++;
            if (it.iglow[k] > 0.99) lit++;
          }
          res.effect = { up, flat, red, lit };
          run(1);
          res.effectCached = items(ns[1])[0].inst === it.inst;
          g.nodes.get(ns[1].id).params.fmove = 1;
          run(1);
          const a = items(ns[1])[0].inst;
          run(1);
          res.effectMoves = items(ns[1])[0].inst !== a;
          res.noClonesNote = (() => {
            const [e] = chain([['g3effect']]);
            run(1);
            return noteOf(e);
          })();
        }
        // tipped over a bottom edge, like a domino: a cube 1 across rolled -90 degrees lands one cube along, on the floor
        {
          const tip = hinge => {
            const ns = chain([
              ['g3clone', { layout: 2, ln: 1, size: 1 }],
              ['g3effect', { field: 0, my: 0, ry: 0, rz: -90, hinge, sc: 1, colamt: 0, glow: 0 }, [0]],
            ]);
            run();
            const I = items(ns[1])[0].inst;
            return [I[12], I[13], I[14]].map(v => +v.toFixed(3));
          };
          res.hinge = { on: tip(true), off: tip(false) };
        }
        // Look-at: every cone's tip points at a point in front, or its front does
        {
          const look = side => {
            const ns = chain([
              ['g3tube', { rt: 0, rb: 0.5, h: 1.4 }],
              ['g3clone', { nx: 3, ny: 2, nz: 1 }, [0]],
              ['g3efflook', { target: 1, tx: 0, ty: 0, tz: 10, side }, [1]],
            ]);
            run();
            const it = items(ns[2])[0],
              T = [0, 0, 10];
            let worst = 1;
            for (let k = 0; k < it.inst.length / 16; k++) {
              const o = k * 16,
                c = side ? 8 : 4,
                ax = [it.inst[o + c], it.inst[o + c + 1], it.inst[o + c + 2]],
                d = [T[0] - it.inst[o + 12], T[1] - it.inst[o + 13], T[2] - it.inst[o + 14]],
                la = Math.hypot(...ax),
                ld = Math.hypot(...d);
              worst = Math.min(worst, (ax[0] * d[0] + ax[1] * d[1] + ax[2] * d[2]) / (la * ld));
            }
            return +worst.toFixed(4);
          };
          res.look = { top: look(0), front: look(1) };
        }
        // Random: a fixed random moves the clones, and keeps them where it put them
        {
          const ns = chain([['g3clone'], ['g3effrand', { kind: 0 }, [0]]]);
          run();
          const a = items(ns[0])[0].inst,
            bI = items(ns[1])[0].inst;
          let moved = 0;
          for (let k = 0; k < a.length / 16; k++)
            if (Math.hypot(a[k * 16 + 12] - bI[k * 16 + 12], a[k * 16 + 13] - bI[k * 16 + 13]) > 0.01) moved++;
          const before = Array.from(bI.subarray(0, 48));
          run(2);
          const after = Array.from(items(ns[1])[0].inst.subarray(0, 48));
          res.random = { moved, steady: before.every((v, i) => Math.abs(v - after[i]) < 1e-6) };
        }
        // Sound: the demo beat stretches some bars up, and the microphone left off says so on the card
        {
          const ns = chain([['g3clone'], ['g3effsound', { src: 0 }, [0]]]);
          let tallest = 0;
          for (let i = 0; i < 60; i++) {
            run(1);
            const I = items(ns[1])[0].inst;
            for (let k = 0; k < I.length / 16; k++) tallest = Math.max(tallest, Math.hypot(I[k * 16 + 4], I[k * 16 + 5], I[k * 16 + 6]));
          }
          g.nodes.get(ns[1].id).params.src = 2;
          run(1);
          res.sound = { tallest: +tallest.toFixed(3), micNote: noteOf(ns[1]) };
        }
        // Delay: the clones follow a jump a little behind, and get there in the end
        {
          const ns = chain([
            ['g3clone'],
            ['g3effect', { field: 0, my: 0, ry: 0, sc: 1, colamt: 0, glow: 0 }, [0]],
            ['g3effdelay', { spring: 0 }, [1]],
          ]);
          run();
          g.nodes.get(ns[1].id).params.my = 2;
          run(1);
          const y1 = items(ns[2])[0].inst[13];
          run(90);
          res.delay = { first: +y1.toFixed(3), later: +items(ns[2])[0].inst[13].toFixed(3) };
        }
        // a Transform 3D between a Cloner and an effector moves the clones before the field sees them
        {
          const ns = chain([
            ['g3clone'],
            ['g3xform', { ty: 5 }, [0]],
            ['g3effect', { field: 0, my: 0, ry: 0, sc: 1, colamt: 0, glow: 0 }, [1]],
          ]);
          run();
          const it = items(ns[2])[0];
          let lo = Infinity,
            hi = -Infinity;
          for (let k = 0; k < it.inst.length / 16; k++)
            ((lo = Math.min(lo, it.inst[k * 16 + 13])), (hi = Math.max(hi, it.inst[k * 16 + 13])));
          res.xform = { lo: +lo.toFixed(3), hi: +hi.toFixed(3), plain: it.xf[13] === 0 };
        }
        // a picture in port 3 colours the clones, and one in an effector's field drives it
        {
          const ns = chain([
            ['constcolor', { color: '#ff0000' }],
            ['g3clone', {}, [null, null, 0]],
          ]);
          run();
          const it = items(ns[1])[0];
          res.pic = { r: +it.icol[0].toFixed(2), g: +it.icol[1].toFixed(2), glow: +it.iglow[0].toFixed(3) };
          const fld = color => {
            const m = chain([
              ['constcolor', { color }],
              ['g3clone'],
              ['g3effect', { field: 6, my: 1, ry: 0, sc: 1, colamt: 0, glow: 0 }, [1, 0]],
            ]);
            run();
            return +items(m[2])[0].inst[13].toFixed(3);
          };
          res.picField = { white: fld('#ffffff'), black: fld('#000000') };
        }
        // Copy 3D after a Cloner keeps the clones' colours; a cached tool after a Material follows the Material
        {
          const ns = chain([
            ['g3clone', { layout: 1, rn: 12, colour: 3 }],
            ['g3copy', {}, [0]],
          ]);
          run();
          const c = items(ns[1])[0].icol;
          let coloured = 0;
          for (let k = 0; k < c.length / 3; k++)
            if (Math.max(c[k * 3], c[k * 3 + 1], c[k * 3 + 2]) - Math.min(c[k * 3], c[k * 3 + 1], c[k * 3 + 2]) > 0.5) coloured++;
          res.copyColours = coloured / (c.length / 3);
          const m = chain([['g3box'], ['g3mat', { col: '#ff0000' }, [0]], ['g3clone', {}, [1]], ['g3twist', {}, [2]]]);
          run();
          const was = items(m[3])[0].mat.col.slice();
          g.nodes.get(m[1].id).params.col = '#0000ff';
          run();
          const now = items(m[3])[0].mat.col;
          res.matFollows = was[0] > was[2] && now[2] > now[0];
        }
        // all of it drawn by Render 3D, glow and all, with no GL error
        {
          const ns = chain([
            ['g3clone'],
            ['g3effect', { glow: 2 }, [0]],
            ['g3effrand', {}, [1]],
            ['g3effdelay', {}, [2]],
            ['g3render', {}, [3]],
          ]);
          while (gl.getError()) {}
          run(4);
          res.glErr = gl.getError();
          res.rendered = !!f.runner.res.get(ns[4].id);
        }
        return res;
      });
      const c = r.counts;
      ok(
        c.grid === 100 && c.honey === 196 && c.ring === 24 && c.line === 16 && c.spiral === 90 && c.ball === 200 && c.scatter === 300,
        `Cloner: grid, honeycomb, ring, line, spiral, ball and scatter make the clones they say (${JSON.stringify(c)})`,
      );
      ok(c.surface === 400 && c.points === 25, `Cloner: over a torus's surface, and on a 5 x 5 grid's points (${c.surface}, ${c.points})`);
      const a = r.arrays;
      ok(
        a.cn === 100 && a.cid === 100 && a.glow === 100 && a.col === 300 && a.note === 'standin' && r.noShapeNote === 'noshape',
        `Cloner: clones carry their number, colour and glow, and an empty port says so on the card (${JSON.stringify(a)}, ${r.noShapeNote})`,
      );
      ok(r.sameWhenStill, 'Cloner: clones that do not change are handed on as they were, so nothing is uploaded again');
      ok(r.turns.length === 2 && r.turns[0] === 50 && r.turns[1] === 50, `Cloner: two objects merged in take turns (${r.turns})`);
      const e = r.effect;
      ok(
        e.up === 12 && e.flat === 88 && e.red === 12 && e.lit === 12,
        `Effector: a ball field lifts, colours and lights only the clones inside it (${JSON.stringify(e)})`,
      );
      ok(r.effectCached && r.effectMoves, 'Effector: a still field is worked out once, a moving one every frame');
      ok(r.noClonesNote === 'noclones', `Effector: with no Cloner before it, the card says so (${r.noClonesNote})`);
      const hn = r.hinge;
      ok(
        Math.abs(hn.on[0] - 1) < 1e-3 && Math.abs(hn.on[1]) < 1e-3 && Math.abs(hn.off[0]) < 1e-3 && Math.abs(hn.off[1]) < 1e-3,
        `Effector: tipping like a domino rolls a cube over its edge onto the floor (${JSON.stringify(hn)})`,
      );
      ok(r.look.top > 0.999 && r.look.front > 0.999, `Look-at: the tips, or the fronts, point at the target (${JSON.stringify(r.look)})`);
      ok(r.random.moved > 90 && r.random.steady, `Random effector: moves the clones and keeps them there (${JSON.stringify(r.random)})`);
      ok(
        r.sound.tallest > 0.42 * 1.6 && r.sound.micNote === 'micoff',
        `Sound effector: the demo beat stretches bars up, and a microphone that is off says so (${JSON.stringify(r.sound)})`,
      );
      ok(
        r.delay.first > 0.01 && r.delay.first < 1.9 && Math.abs(r.delay.later - 2) < 0.05,
        `Delay effector: follows a jump behind, and gets there (${JSON.stringify(r.delay)})`,
      );
      ok(
        Math.abs(r.xform.lo - 5) < 1e-3 && Math.abs(r.xform.hi - 5) < 1e-3 && r.xform.plain,
        `Effector after a Transform 3D works on the clones where they are moved to (${JSON.stringify(r.xform)})`,
      );
      ok(
        r.pic.r > 0.95 && r.pic.g < 0.05 && r.pic.glow > 0.05,
        `Cloner: a picture colours the clones and lights the bright ones (${JSON.stringify(r.pic)})`,
      );
      ok(
        Math.abs(r.picField.white - 1) < 1e-3 && Math.abs(r.picField.black) < 1e-3,
        `Effector: a picture field works where the picture is bright and not where it is dark (${JSON.stringify(r.picField)})`,
      );
      ok(r.copyColours > 0.8, `Copy 3D after a Cloner keeps the clones' colours (${r.copyColours})`);
      ok(r.matFollows, 'a cached 3D tool after a Material follows the Material when it changes');
      ok(r.glErr === 0 && r.rendered, `Cloner and effectors draw through Render 3D with no GL error (${r.glErr})`);
      // a shape wired straight into an effector: one tap on its button puts a Cloner in between, through the real inspector
      const fix = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph;
        const { popStatus } = await import('./js/pops/core.js');
        for (const id of [...g.nodes.keys()]) g.remove(id);
        const box = g.add('g3box', { x: 0, y: 0 }),
          look = g.add('g3efflook', { x: 300, y: 0 }),
          pic = g.add('media', { x: 0, y: 300 });
        g.connect(box.id, look.id, 0);
        g.viewId = look.id;
        const run = (k = 3) => {
          for (let i = 0; i < k; i++) f.runner.frame(1 / 30, new Set());
        };
        const noteOf = n => popStatus.get(g.nodes.get(n.id))?.note || '';
        const btn = () => document.querySelector('button[data-action="addcloner"]');
        f.editor.sync();
        run();
        f.editor.select(look.id);
        const out = { before: noteOf(look), shown: !!btn() };
        btn()?.click();
        await new Promise(r => setTimeout(r, 100));
        const cl = [...g.nodes.values()].find(n => n.type === 'g3clone');
        run();
        out.wired = !!cl && look.inputs[0] === cl.id && cl.inputs[0] === box.id;
        out.moved = look.x - cl?.x;
        out.copies = (f.runner.res.get(look.id)?.geo?.items || []).reduce((t, it) => t + (it.inst ? it.inst.length / 16 : 0), 0);
        out.after = noteOf(look);
        out.gone = !btn();
        // a picture in port 2 is said to be unused until the field follows it
        g.connect(pic.id, look.id, 1);
        run();
        out.unused = noteOf(look);
        look.params.field = 6;
        run();
        out.used = noteOf(look);
        return out;
      });
      ok(
        fix.before === 'noclones' && fix.shown && fix.wired && fix.moved > 150 && fix.copies > 1 && fix.after === '' && fix.gone,
        `Effector: a shape wired straight in shows Put a Cloner in front of it, and one tap wires one in (${JSON.stringify(fix)})`,
      );
      ok(
        fix.unused === 'picunused' && fix.used === '',
        `Effector: a picture in port 2 is said to be unused until the field follows it (${fix.unused} → ${fix.used || 'none'})`,
      );
      // anything can be cloned: a picture wired into the Cloner's object port is copied as flat cards,
      // each printed with it, and an effector afterwards moves them like any other clones
      const cards = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph;
        for (const id of [...g.nodes.keys()]) g.remove(id);
        const pic = g.add('glsl', { x: 0, y: 0, params: { code: 'void main(){ fragColor=vec4(1.,.2,.1,1.); }' } }),
          cl = g.add('g3clone', { x: 300, y: 0, params: { layout: 0, nx: 5, ny: 1, nz: 5, gap: 1 } }),
          ef = g.add('g3effect', { x: 600, y: 0, params: { field: 0, my: 4 } });
        const why = g.whyNot(pic.id, cl.id, 0);
        const wired = g.connect(pic.id, cl.id, 0);
        g.connect(cl.id, ef.id, 0);
        g.viewId = ef.id;
        f.editor.sync();
        for (let i = 0; i < 4; i++) f.runner.frame(1 / 30, new Set());
        const it = (f.runner.res.get(ef.id)?.geo?.items || [])[0];
        const inst = it?.inst || [];
        const n = inst.length / 16;
        // every clone is lifted by the effector: y sits in element 13 of each 4x4
        let lifted = 0;
        for (let k = 0; k < n; k++) if (inst[k * 16 + 13] > 3.9) lifted++;
        return { why, wired, copies: n, printed: !!it?.mat?.tex, lifted };
      });
      ok(
        cards.why === null && cards.wired && cards.copies === 25 && cards.printed && cards.lifted === 25,
        `Cloner: a picture is cloned as cards printed with it, and an effector lifts them (${JSON.stringify(cards)})`,
      );
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }
    if (!only || only === 'cloth') {
      console.log('Cloth and rope');
      const p = await page(b, url, { viewport: { width: 900, height: 600 } });
      const r = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph,
          gl = f.runner.eng.gl;
        const { popStatus } = await import('./js/pops/core.js');
        g.cfg.height = 360;
        f.inputs.touch.pts = [];
        const clear = () => {
          for (const id of [...g.nodes.keys()]) g.remove(id);
        };
        const run = (k = 3) => {
          for (let i = 0; i < k; i++) f.runner.frame(1 / 30, new Set());
        };
        const chain = list => {
          clear();
          const ns = list.map(([type, params]) => g.add(type, { params: params || {} }));
          list.forEach(([, , ins], i) => (ins || []).forEach((src, port) => src != null && g.connect(ns[src].id, ns[i].id, port)));
          g.viewId = ns[ns.length - 1].id;
          return ns;
        };
        const items = n => f.runner.res.get(n.id)?.geo?.items || [];
        const geo = n => f.runner.res.get(n.id)?.geo || {};
        const noteOf = n => popStatus.get(g.nodes.get(n.id))?.note || '';
        const dist = (P, a, c) => Math.hypot(P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]);
        const res = {};
        // a picture plugged straight into Cloth 3D becomes the cloth: a flag printed with the picture
        {
          clear();
          const pic = g.add('glsl', { params: { code: 'void main(){ fragColor=vec4(vUv,.5,1.); }' } }),
            cl = g.add('g3cloth');
          const wired = g.connect(pic.id, cl.id, 0);
          g.viewId = cl.id;
          run(3);
          const it = items(cl)[0];
          // Port 2 ("things it falls on") now takes a picture too: it becomes a flat card for the
          // cloth to land on, the same card any 3D port makes of a picture.
          res.picin = { wired, printed: !!it?.mat?.tex, note: noteOf(cl), takenBelow: !g.whyNot(pic.id, cl.id, 1) };
        }
        // a tool that reshapes a moved cloth must not frame the cloth's old, unmoved box
        {
          const { sceneBounds } = await import('./js/geo/core.js');
          const ns = chain([['g3cloth'], ['g3xform', { ty: 5 }, [0]], ['g3twist', {}, [1]]]);
          run(4);
          const yOf = n => +sceneBounds(items(n)).c[1].toFixed(2);
          res.reframe = { moved: yOf(ns[1]), twisted: yOf(ns[2]) };
        }
        // a sheet let fall onto a ball comes to rest on it: nothing inside the ball, its middle on top, its edges lower
        {
          const ns = chain([
            ['g3grid', { w: 4, l: 4, nx: 20, ny: 20 }],
            ['g3xform', { ty: 2 }, [0]],
            ['g3sphere', { r: 1 }],
            ['g3cloth', { pin: 5, wind: 0, thick: 0.03 }, [1, 2]],
          ]);
          run(90);
          const m = items(ns[3])[0].mesh,
            P = m.pos;
          let inside = 0,
            top = -Infinity,
            low = Infinity;
          for (let i = 0; i < P.length; i += 3) {
            if (Math.hypot(P[i], P[i + 1], P[i + 2]) < 1.02) inside++;
            if (Math.hypot(P[i], P[i + 2]) < 0.15) top = Math.max(top, P[i + 1]);
            low = Math.min(low, P[i + 1]);
          }
          res.drop = { inside, top: +top.toFixed(3), low: +low.toFixed(3), items: items(ns[3]).length, open: !!m.open };
        }
        // held by its top edge with no wind: the top stays put, and its lengths hold
        {
          const ns = chain([
            ['g3grid', { w: 2, l: 2, nx: 10, ny: 10, face: 1 }],
            ['g3cloth', { pin: 0, wind: 0, stiff: 1 }, [0]],
          ]);
          run(60);
          const m = items(ns[1])[0].mesh,
            P = m.pos,
            Q = items(ns[0])[0].mesh.pos;
          let topMoved = 0,
            stretch = 0;
          for (let i = 0; i < Q.length; i += 3)
            if (Q[i + 1] > 0.999) topMoved = Math.max(topMoved, Math.hypot(P[i] - Q[i], P[i + 1] - Q[i + 1], P[i + 2] - Q[i + 2]));
          for (let t = 0; t < m.idx.length; t += 3)
            for (let e = 0; e < 3; e++) {
              const a = m.idx[t + e],
                c = m.idx[t + ((e + 1) % 3)];
              stretch = Math.max(stretch, dist(P, a, c) / dist(Q, a, c) - 1);
            }
          res.hang = { topMoved: +topMoved.toFixed(5), stretch: +stretch.toFixed(3) };
        }
        // notes on the card
        {
          const [c1] = chain([['g3cloth']]);
          run(1);
          const n1 = noteOf(c1);
          const [, c2] = chain([['g3line'], ['g3cloth', {}, [0]]]);
          run(1);
          const n2 = noteOf(c2);
          const [r1] = chain([['g3rope']]);
          run(1);
          const n3 = noteOf(r1);
          const [, r2] = chain([['g3box'], ['g3rope', {}, [0]]]);
          run(1);
          res.notes = { standin: n1, nomesh: n2, rope: n3, nocurve: noteOf(r2) };
        }
        // a fresh shape every frame in the same GPU slot, framed by a box that holds it and moves less than it does
        {
          const [c1] = chain([['g3cloth']]);
          run(30);
          const a = items(c1)[0];
          run(1);
          const b1 = items(c1)[0];
          let fMove = 0,
            mMove = 0,
            holds = true,
            f0 = b1.frame,
            m0 = b1.mesh.bounds;
          for (let i = 0; i < 60; i++) {
            run(1);
            const it = items(c1)[0],
              fb = it.frame,
              mb = it.mesh.bounds;
            for (let k = 0; k < 3; k++) {
              fMove += Math.abs(fb.lo[k] - f0.lo[k]) + Math.abs(fb.hi[k] - f0.hi[k]);
              mMove += Math.abs(mb.lo[k] - m0.lo[k]) + Math.abs(mb.hi[k] - m0.hi[k]);
              if (fb.lo[k] > mb.lo[k] + 1e-5 || fb.hi[k] < mb.hi[k] - 1e-5) holds = false;
            }
            f0 = fb;
            m0 = mb;
          }
          res.fresh = {
            newMesh: a.mesh !== b1.mesh && a.mesh.id !== b1.mesh.id,
            sameSlot: !!a.mesh.slot && a.mesh.slot === b1.mesh.slot,
            holds,
            fMove: +fMove.toFixed(3),
            mMove: +mMove.toFixed(3),
          };
        }
        // Start again puts it back as it came in
        {
          const ns = chain([
            ['g3grid', { w: 2, l: 2, nx: 8, ny: 8, face: 1 }],
            ['g3cloth', { pin: 5, wind: 0 }, [0]],
          ]);
          run(30);
          const fell = items(ns[1])[0].mesh.bounds.lo[1];
          g.nodes.get(ns[1].id).params.restart = true;
          run(1);
          res.restart = { fell: +fell.toFixed(3), back: +items(ns[1])[0].mesh.bounds.lo[1].toFixed(3) };
          // and by the clock: every second, it is put back and falls again
          const c2 = chain([
            ['g3grid', { w: 2, l: 2, nx: 8, ny: 8, face: 1 }],
            ['g3cloth', { pin: 5, wind: 0, every: 1 }, [0]],
          ])[1];
          run(25);
          const lo1 = items(c2)[0].mesh.bounds.lo[1];
          run(7);
          const lo2 = items(c2)[0].mesh.bounds.lo[1];
          run(25);
          res.restart.every = [lo1, lo2, items(c2)[0].mesh.bounds.lo[1]].map(v => +v.toFixed(3));
        }
        // a finger takes hold: the cloth reaches out to it, and Render 3D is told to leave dragging alone
        {
          const ns = chain([
            ['g3cloth', { wind: 0 }],
            ['g3render', {}, [0]],
          ]);
          run(10);
          const before = !!geo(ns[0]).fingerBusy;
          f.inputs.touch.pts = [{ x: 0.95, y: 0.1 }];
          run(10);
          const bb = items(ns[0])[0].mesh.bounds,
            busy = !!geo(ns[0]).fingerBusy;
          f.inputs.touch.pts = [];
          run(1);
          res.finger = { before, busy, after: !!geo(ns[0]).fingerBusy, hiX: +bb.hi[0].toFixed(2), hiY: +bb.hi[1].toFixed(2) };
        }
        // a rope held at both ends sags between them smoothly, without buckling, and keeps its length
        {
          const ns = chain([
            ['g3line', { len: 4, n: 2 }],
            ['g3rope', { pin: 1, wind: 0, slack: 1.15, as: 1 }, [0]],
          ]);
          // how far the line turns at each point, in its own upright plane: hanging, it only ever bends upwards
          // (anticlockwise, going left to right); a buckle would bend it the other way too
          const turns = P => {
            const n = P.length / 3,
              t = [];
            for (let q = 1; q < n - 1; q++) {
              const ax = P[q * 3] - P[q * 3 - 3],
                ay = P[q * 3 + 1] - P[q * 3 - 2],
                bx = P[q * 3 + 3] - P[q * 3],
                by = P[q * 3 + 4] - P[q * 3 + 1];
              t.push((Math.atan2(ax * by - ay * bx, ax * bx + ay * by) * 180) / Math.PI);
            }
            return t;
          };
          let down = 0;
          for (let i = 0; i < 60; i++) {
            run(1);
            for (const t of turns(items(ns[1])[0].curve.pts)) down = Math.max(down, -t);
          }
          const last = turns(items(ns[1])[0].curve.pts);
          const P = items(ns[1])[0].curve.pts,
            n = P.length / 3;
          let len = 0,
            low = Infinity;
          for (let q = 1; q < n; q++) len += dist(P, q - 1, q);
          for (let q = 0; q < n; q++) low = Math.min(low, P[q * 3 + 1]);
          res.sag = {
            ends: [P[0], P[1], P[n * 3 - 3], P[n * 3 - 2]].map(v => +v.toFixed(3)),
            low: +low.toFixed(3),
            len: +len.toFixed(3),
            down: +down.toFixed(2),
            bend: +Math.max(...last.map(Math.abs)).toFixed(2),
          };
        }
        // a rope let fall onto a box drapes over it, with nothing inside it
        {
          const ns = chain([
            ['g3line', { len: 5, n: 2 }],
            ['g3xform', { ty: 2 }, [0]],
            ['g3box', { w: 1, h: 1, d: 3 }],
            ['g3rope', { pin: 2, wind: 0, as: 1 }, [1, 2]],
          ]);
          run(60);
          const P = items(ns[3])[0].curve.pts;
          let inside = 0,
            onTop = 0;
          for (let i = 0; i < P.length; i += 3) {
            if (Math.abs(P[i]) < 0.495 && Math.abs(P[i + 1]) < 0.495 && Math.abs(P[i + 2]) < 1.495) inside++;
            if (Math.abs(P[i]) < 0.4 && P[i + 1] > 0.5) onTop++;
          }
          res.ropeBox = { inside, onTop, items: items(ns[3]).length };
        }
        // a coil that keeps its bends still winds round after hanging for two seconds; a plain rope straightens out
        {
          const winds = coil => {
            const ns = chain([
              ['g3spiral', { h: 2.5, turns: 5 }],
              ['g3rope', { pin: 0, wind: 0, slack: 1, coil, bend: 0.8, stiff: 1, pts: 160, as: 1 }, [0]],
            ]);
            run(60);
            const P = items(ns[1])[0].curve.pts,
              n = P.length / 3;
            let cx = 0,
              cz = 0,
              turn = 0;
            for (let q = 0; q < n; q++) ((cx += P[q * 3] / n), (cz += P[q * 3 + 2] / n));
            for (let q = 1; q < n; q++) {
              let d = Math.atan2(P[q * 3 + 2] - cz, P[q * 3] - cx) - Math.atan2(P[q * 3 - 1] - cz, P[q * 3 - 3] - cx);
              d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
              turn += d;
            }
            return +(Math.abs(turn) / (2 * Math.PI)).toFixed(2);
          };
          res.coil = { coil: winds(true), plain: winds(false) };
        }
        // a body that comes apart starts again from the shape coming in, instead of taking the scene with it
        {
          const ns = chain([['g3cloth'], ['g3rope'], ['g3merge', {}, [0, 1]]]);
          run(5);
          for (const n of [ns[0], ns[1]]) f.runner.states.get(n.id).bodies.get(0).x[3] = NaN;
          run(1);
          const fin = n => items(n).every(it => (it.mesh ? it.mesh.pos : it.curve.pts).every(Number.isFinite));
          const now = { cloth: fin(ns[0]), rope: fin(ns[1]) };
          run(3);
          res.broken = { now, later: { cloth: fin(ns[0]), rope: fin(ns[1]) } };
        }
        // through Render 3D with no GL error
        {
          const ns = chain([['g3cloth'], ['g3rope'], ['g3merge', {}, [0, 1]], ['g3render', {}, [2]]]);
          while (gl.getError()) {}
          run(4);
          res.glErr = gl.getError();
          res.rendered = !!f.runner.res.get(ns[3].id);
        }
        return res;
      });
      const d = r.drop;
      ok(
        r.picin.wired && r.picin.printed && r.picin.note === '' && r.picin.takenBelow,
        `Cloth: a picture plugged straight in flies as a flag printed with it, and one below is a card it lands on (${JSON.stringify(r.picin)})`,
      );
      ok(
        Math.abs(r.reframe.twisted - r.reframe.moved) < 0.5 && r.reframe.moved > 3,
        `Cloth: a twist after a Transform 3D frames the cloth where it was moved to (${JSON.stringify(r.reframe)})`,
      );
      ok(
        d.inside === 0 && d.top > 1 && d.top < 1.1 && d.low > -1.01 && d.low < 0.5 && d.items === 2 && d.open,
        `Cloth 3D: a sheet let fall comes to rest over a ball, with nothing inside it (${JSON.stringify(d)})`,
      );
      ok(
        r.hang.topMoved < 1e-4 && r.hang.stretch < 0.08,
        `Cloth 3D: held by its top edge, the edge stays put and the cloth hardly stretches (${JSON.stringify(r.hang)})`,
      );
      const nt = r.notes;
      ok(
        nt.standin === 'standin' && nt.nomesh === 'nomesh' && nt.rope === 'standin' && nt.nocurve === 'nocurve',
        `Cloth and rope: the card says when they fly a stand-in (${JSON.stringify(nt)})`,
      );
      const fr = r.fresh;
      ok(fr.newMesh && fr.sameSlot, 'Cloth 3D: a fresh shape every frame, refilling the same GPU buffers');
      ok(
        fr.holds && fr.fMove < fr.mMove * 0.8,
        `Cloth 3D: framed by a box that always holds it and moves less than it does (${fr.fMove} against ${fr.mMove})`,
      );
      ok(
        r.restart.fell < -1.5 && r.restart.back > -1.05,
        `Cloth 3D: Start again puts it back as it came in (${JSON.stringify(r.restart)})`,
      );
      const ev = r.restart.every;
      ok(
        ev[0] < -1.5 && ev[1] > -1.05 && ev[2] < -1.5,
        `Cloth 3D: Start again every second puts it back by the clock (${JSON.stringify(ev)})`,
      );
      const fg = r.finger;
      ok(
        !fg.before && fg.busy && !fg.after && fg.hiX > 1.5 && fg.hiY > 1.1,
        `Cloth 3D: a finger takes hold and pulls it, and Render 3D leaves dragging alone meanwhile (${JSON.stringify(fg)})`,
      );
      const sg = r.sag;
      ok(
        Math.abs(sg.ends[0] + 2) < 1e-3 &&
          Math.abs(sg.ends[1]) < 1e-3 &&
          Math.abs(sg.ends[2] - 2) < 1e-3 &&
          Math.abs(sg.ends[3]) < 1e-3 &&
          sg.low < -0.5 &&
          sg.low > -1.4 &&
          sg.len > 4.6 * 0.97 &&
          sg.len < 4.6 * 1.06 &&
          sg.down < 10 &&
          sg.bend < 8,
        `Rope 3D: held at both ends it sags smoothly between them and keeps its length (${JSON.stringify(sg)})`,
      );
      ok(
        r.ropeBox.inside === 0 && r.ropeBox.onTop >= 3 && r.ropeBox.items === 2,
        `Rope 3D: let fall onto a box, it drapes over it (${JSON.stringify(r.ropeBox)})`,
      );
      ok(
        r.coil.coil > 3.5 && r.coil.plain < 2.5,
        `Rope 3D: a coil that keeps its bends still winds round; a plain rope loses most of its turns (${JSON.stringify(r.coil)})`,
      );
      const bk = r.broken;
      ok(
        bk.now.cloth && bk.now.rope && bk.later.cloth && bk.later.rope,
        `Cloth and rope: one that comes apart starts again instead of breaking the scene (${JSON.stringify(bk)})`,
      );
      ok(r.glErr === 0 && r.rendered, `Cloth and rope draw through Render 3D with no GL error (${r.glErr})`);
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }
    if (!only || only === 'smoke') {
      console.log('Smoke and fire');
      const p = await page(b, url, { viewport: { width: 900, height: 600 } });
      const r = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph,
          gl = f.runner.eng.gl;
        const { popStatus } = await import('./js/pops/core.js');
        g.cfg.height = 360;
        f.inputs.touch.pts = [];
        const clear = () => {
          for (const id of [...g.nodes.keys()]) g.remove(id);
        };
        const run = (k = 3) => {
          for (let i = 0; i < k; i++) f.runner.frame(1 / 30, new Set());
        };
        const chain = list => {
          clear();
          const ns = list.map(([type, params]) => g.add(type, { params: params || {} }));
          list.forEach(([, , ins], i) => (ins || []).forEach((src, port) => src != null && g.connect(ns[src].id, ns[i].id, port)));
          g.viewId = ns[ns.length - 1].id;
          return ns;
        };
        const items = n => f.runner.res.get(n.id)?.geo?.items || [];
        const geo = n => f.runner.res.get(n.id)?.geo || {};
        const noteOf = n => popStatus.get(g.nodes.get(n.id))?.note || '';
        const state = n => f.runner.states.get(n.id);
        // a tiled grid texture read back cell by cell
        const readGrid = (tex, N, T) => {
          const w = N * T,
            fb = gl.createFramebuffer(),
            buf = new Float32Array(w * w * 4);
          gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
          gl.readPixels(0, 0, w, w, gl.RGBA, gl.FLOAT, buf);
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          gl.deleteFramebuffer(fb);
          return (i, j, k) =>
            buf.subarray(
              ((j + Math.floor(k / T) * N) * w + i + (k % T) * N) * 4,
              ((j + Math.floor(k / T) * N) * w + i + (k % T) * N) * 4 + 4,
            );
        };
        // what the smoke a node hands on holds: how much smoke, heat and fuel, where the smoke's middle is (0..1
        // across the box each way), the biggest value, and how many cells hold something that is not a number
        const grid = (n, each) => {
          const it = items(n).find(it => it.vol);
          if (!it) return null;
          const V = it.vol,
            N = V.N,
            at = readGrid(V.S, N, V.T);
          let smoke = 0,
            heat = 0,
            fuel = 0,
            cx = 0,
            cy = 0,
            cz = 0,
            bad = 0,
            max = 0;
          for (let k = 0; k < N; k++)
            for (let j = 0; j < N; j++)
              for (let i = 0; i < N; i++) {
                const [s, h, fu] = at(i, j, k);
                if (!Number.isFinite(s + h + fu)) {
                  bad++;
                  continue;
                }
                smoke += s;
                heat += h;
                fuel += fu;
                max = Math.max(max, s, h, fu);
                cx += s * i;
                cy += s * j;
                cz += s * k;
                if (each) each(i, j, k, s, h, fu);
              }
          const c = smoke > 0 ? [cx / smoke / N, cy / smoke / N, cz / smoke / N] : [0.5, 0, 0.5];
          return { smoke, heat, fuel, all: smoke + heat + fuel, c, bad, max, N };
        };
        const r3 = v => +v.toFixed(3);
        const res = {};
        // a fire at the bottom: it burns, and its smoke rises up the middle
        {
          const [s] = chain([['g3smoke', { res: 0 }]]);
          run(20);
          const a = grid(s);
          run(40);
          const b = grid(s);
          res.rise = { y1: r3(a.c[1]), y2: r3(b.c[1]), x: r3(b.c[0]), z: r3(b.c[2]), smoke: r3(b.smoke), heat: r3(b.heat), bad: b.bad };
        }
        // wind blows it sideways, the way it is set to
        {
          const [s] = chain([['g3smoke', { res: 0, kind: 0, wind: 1.5, wturn: 90 }]]);
          run(60);
          const a = grid(s);
          res.wind = { x: r3(a.c[0]), z: r3(a.c[2]) };
        }
        // everything turned up for five seconds: it stays finite and in bounds, the air as well as the smoke
        {
          const [s] = chain([['g3smoke', { res: 0, amount: 3, rise: 3, swirl: 1, turb: 1, wind: 3, speed: 2 }]]);
          run(150);
          const a = grid(s),
            sim = state(s).sim,
            vat = readGrid(sim.V[0].tex, sim.N, sim.T);
          let vmax = 0,
            vbad = 0;
          for (let k = 0; k < sim.N; k++)
            for (let j = 0; j < sim.N; j++)
              for (let i = 0; i < sim.N; i++) {
                const v = vat(i, j, k),
                  m = Math.hypot(v[0], v[1], v[2]);
                if (!Number.isFinite(m)) vbad++;
                else vmax = Math.max(vmax, m);
              }
          res.wild = { bad: a.bad, max: r3(a.max), vbad, vmax: r3(vmax / sim.N), smoke: r3(a.smoke) };
        }
        // Start again empties it; Start again every second does it by the clock
        {
          const [s] = chain([['g3smoke', { res: 0 }]]);
          run(40);
          const before = grid(s).all;
          g.nodes.get(s.id).params.restart = true;
          run(1);
          res.restart = { before: r3(before), after: r3(grid(s).all) };
          const [s2] = chain([['g3smoke', { res: 0, every: 1 }]]);
          run(25);
          const a1 = grid(s2).all;
          run(7);
          const a2 = grid(s2).all;
          run(25);
          res.restart.every = [a1, a2, grid(s2).all].map(r3);
        }
        // a ball in the second port: the smoke goes round it and on up, and none is ever inside it
        {
          const ns = chain([
            ['g3sphere', { r: 0.5 }],
            ['g3smoke', { res: 0, kind: 0, amount: 1.5, rise: 2 }, [null, 0]],
          ]);
          run(150);
          const st = state(ns[1]),
            cell = st.size / 32;
          let inside = 0,
            above = 0;
          const a = grid(ns[1], (i, j, k, s) => {
            const x = st.lo[0] + (i + 0.5) * cell,
              y = st.lo[1] + (j + 0.5) * cell,
              z = st.lo[2] + (k + 0.5) * cell;
            if (Math.hypot(x, y, z) < 0.45) inside += s;
            if (y > 0.6) above += s;
          });
          res.ball = { inside: r3(inside), above: r3(above), smoke: r3(a.smoke), items: items(ns[1]).length };
        }
        // a ring plugged into the first port burns from its surface; with nothing plugged in, it says so and
        // makes a fire at the bottom instead
        {
          const ns = chain([
            ['g3torus', { r: 1, th: 0.32 }],
            ['g3smoke', { res: 0, src: 1, kind: 0 }, [0]],
          ]);
          run(10);
          const st = state(ns[1]),
            sim = st.sim,
            cell = st.size / sim.N,
            eat = readGrid(sim.E.tex, sim.N, sim.T);
          let on = 0,
            off = 0;
          for (let k = 0; k < sim.N; k++)
            for (let j = 0; j < sim.N; j++)
              for (let i = 0; i < sim.N; i++) {
                const e = eat(i, j, k)[0];
                if (!(e > 0)) continue;
                const x = st.lo[0] + (i + 0.5) * cell,
                  y = st.lo[1] + (j + 0.5) * cell,
                  z = st.lo[2] + (k + 0.5) * cell,
                  d = Math.abs(Math.hypot(Math.hypot(x, z) - 1, y) - 0.32);
                if (d < cell * 1.5) on += e;
                else off += e;
              }
          const a = grid(ns[1]);
          res.burn = { on: r3(on), off: r3(off), smoke: r3(a.smoke), note: noteOf(ns[1]), items: items(ns[1]).length };
          const [s2] = chain([['g3smoke', { res: 0, src: 1 }]]);
          run(3);
          res.burn.noshape = noteOf(s2);
          res.burn.fireInstead = r3(grid(s2).all);
        }
        // from a finger: nothing until it touches, then smoke where it is; Render 3D leaves dragging to it meanwhile
        {
          const ns = chain([
            ['g3smoke', { res: 0, src: 2, kind: 0 }],
            ['g3render', {}, [0]],
          ]);
          run(5);
          const n0 = noteOf(ns[0]),
            none = grid(ns[0]).all,
            before = !!geo(ns[0]).fingerBusy;
          f.inputs.touch.pts = [{ x: 0.25, y: 0.5 }];
          run(15);
          const a = grid(ns[0]),
            busy = !!geo(ns[0]).fingerBusy,
            n1 = noteOf(ns[0]);
          f.inputs.touch.pts = [];
          run(1);
          res.finger = { n0, n1, none, before, smoke: r3(a.smoke), x: r3(a.c[0]), busy, after: !!geo(ns[0]).fingerBusy };
        }
        // Render 3D draws the smoke, and something solid in front of it hides it: a glowing white board held up
        // in front of half the plume looks the same with the smoke on as with it off
        {
          const shot = amount => {
            const ns = chain([
              ['g3smoke', { res: 0, kind: 0, amount, dens: 2.5 }],
              ['g3box', { w: 0.6, h: 4, d: 0.1 }],
              ['g3mat', { kind: 2, col: '#ffffff', emit: 1 }, [1]],
              ['g3xform', { tx: -0.3, tz: 2.2 }, [2]],
              ['g3merge', {}, [0, 3]],
              ['g3cam', { move: 2, turn: 0, height: 0, dist: 7 }, [4]],
              ['g3render', { floor: false, grain: 0, vig: 0, glow: 0, fog: 0, dof: 0 }, [5]],
            ]);
            while (gl.getError()) {}
            run(60);
            const err = gl.getError(),
              rt = f.runner.res.get(ns[6].id);
            return { px: f.runner.eng.readSmall(rt, rt.w, rt.h, {}), w: rt.w, h: rt.h, err };
          };
          const off = shot(0),
            on = shot(1.5),
            { w, h } = on;
          // the board, from the picture without smoke, shrunk by two pixels so its soft edges don't count
          const lum = (px, i) => px[i * 4] + px[i * 4 + 1] + px[i * 4 + 2];
          const board = i => {
            const x = i % w,
              y = (i / w) | 0;
            if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) return false;
            for (const d of [0, -2, 2, -2 * w, 2 * w]) if (lum(off.px, i + d) < 700) return false;
            return true;
          };
          let inBoard = 0,
            boardDiff = 0,
            outDiff = 0;
          for (let i = 0; i < w * h; i++) {
            const d = Math.abs(lum(on.px, i) - lum(off.px, i));
            if (board(i)) (inBoard++, (boardDiff = Math.max(boardDiff, d)));
            else outDiff = Math.max(outDiff, d);
          }
          res.hide = { inBoard, boardDiff, outDiff, err: on.err || off.err };
        }
        // a fire gives off its own flickering light, which Render 3D adds after the scene's own: it lights the floor
        // round it, it goes with every copy of the fire, and smoke alone, or a fire told not to, gives none. Its
        // flame glows warm, yellow in the middle, and a gas flame glows blue.
        {
          const { fireLights } = await import('./js/geo/volume.js');
          const lightsOf = n => fireLights(items(n).filter(it => it.vol));
          const shot = (p, k = 45) => {
            const ns = chain([
              ['g3smoke', { res: 0, kind: 2, ...p }],
              ['g3light', { kind: 0, power: 0.15, shadow: false }, [0]],
              ['g3cam', { move: 2, turn: 0, height: 25, dist: 6 }, [1]],
              ['g3render', { bgmode: 0, bg: '#000000', grain: 0, vig: 0, glow: 0, fog: 0, dof: 0 }, [2]],
            ]);
            run(k);
            const rt = f.runner.res.get(ns[3].id),
              px = f.runner.eng.readSmall(rt, rt.w, rt.h, {}),
              w = rt.w,
              h = rt.h,
              rows = (h / 5) | 0;
            // the floor in front of the fire: the bottom fifth of the picture (the first rows read back)
            let floor = 0;
            for (let i = 0; i < w * rows; i++) floor += px[i * 4] + px[i * 4 + 1] + px[i * 4 + 2];
            // the colour of the brightest few pixels in a hundred: the flame
            const order = Array.from({ length: w * h }, (_, i) => i).sort(
              (a, b) => px[b * 4] + px[b * 4 + 1] + px[b * 4 + 2] - (px[a * 4] + px[a * 4 + 1] + px[a * 4 + 2]),
            );
            const top = order.slice(0, Math.max(20, ((w * h) / 50) | 0)),
              hot = [0, 1, 2].map(c => r3(top.reduce((a, i) => a + px[i * 4 + c], 0) / top.length));
            return { floor: r3(floor / (w * rows)), hot, lights: lightsOf(ns[0]), ns };
          };
          const on = shot({}),
            l0 = on.lights.map(l => l.col);
          run(6);
          const l1 = lightsOf(on.ns[0]).map(l => l.col),
            box = on.lights[0] ? on.lights[0].pos.every(v => Number.isFinite(v) && Math.abs(v) < 1.5) : false,
            flicker = l0.length === 1 && l1.length === 1 ? r3(Math.abs(l0[0][0] - l1[0][0])) : -1;
          const off = shot({ light: false }),
            blue = shot({ flame: 1 }),
            smoke = shot({ kind: 0 }, 10);
          const cl = chain([
            ['g3smoke', { res: 0, kind: 2 }],
            ['g3clone', { layout: 1 }, [0]],
            ['g3render', {}, [1]],
          ]);
          run(30);
          const cv = items(cl[1]).find(it => it.vol),
            copies = cv?.inst ? cv.inst.length / 16 : 0,
            cls = fireLights([cv].filter(Boolean)),
            apart = new Set(cls.map(l => l.pos.map(v => v.toFixed(2)).join())).size;
          res.firelight = {
            n: on.lights.length,
            kind: on.lights[0]?.kind,
            fire: !!on.lights[0]?.fire,
            box,
            col: on.lights[0] ? on.lights[0].col.map(r3) : null,
            flicker,
            floorOn: on.floor,
            floorOff: off.floor,
            nOff: off.lights.length,
            nSmoke: smoke.lights.length,
            copies,
            copyLights: cls.length,
            apart,
            err: gl.getError(),
          };
          res.flamecol = { fire: on.hot, gas: blue.hot };
        }
        // tools after it carry the smoke along without reshaping it: moved by Transform 3D, left alone by a twist,
        // subdividing and pushing faces out, and copied as smoke by a Cloner, all through Render 3D
        {
          const ns = chain([
            ['g3smoke', { res: 0 }],
            ['g3xform', { tx: 2 }, [0]],
            ['g3twist', {}, [1]],
            ['g3subdiv', {}, [2]],
            ['g3extrude', {}, [3]],
            ['g3render', {}, [4]],
          ]);
          while (gl.getError()) {}
          run(5);
          const src = items(ns[0])[0],
            out = items(ns[4]).find(it => it.vol),
            kept = !!out && out.vol === state(ns[0]).vol && out.mesh === src.mesh,
            moved = out ? r3(out.xf[12]) : null;
          const cl = chain([
            ['g3smoke', { res: 0 }],
            ['g3clone', { layout: 1 }, [0]],
            ['g3render', {}, [1]],
          ]);
          run(5);
          const ci = items(cl[1]);
          res.tools = {
            kept,
            moved,
            clones: ci.length === 1 && !!ci[0].vol && !!ci[0].inst && ci[0].inst.length / 16 > 1,
            err: gl.getError(),
          };
        }
        // removing it frees what it made without trouble
        {
          chain([
            ['g3smoke', { res: 1 }],
            ['g3render', {}, [0]],
          ]);
          run(3);
          clear();
          run(2);
          res.freed = gl.getError();
        }
        return res;
      });
      const rs = r.rise;
      ok(
        rs.smoke > 5 && rs.heat > 5 && rs.bad === 0 && rs.y2 > rs.y1 + 0.05 && Math.abs(rs.x - 0.5) < 0.12 && Math.abs(rs.z - 0.5) < 0.12,
        `Smoke 3D: a fire at the bottom burns, and its smoke rises up the middle (${JSON.stringify(rs)})`,
      );
      ok(
        r.wind.x > 0.6 && Math.abs(r.wind.z - 0.5) < 0.15,
        `Smoke 3D: the wind blows the smoke the way it is set to (${JSON.stringify(r.wind)})`,
      );
      const wl = r.wild;
      ok(
        wl.bad === 0 && wl.vbad === 0 && wl.max <= 4.001 && wl.vmax <= 2.51 && wl.smoke > 0,
        `Smoke 3D: everything turned up for five seconds, the smoke and the air stay finite and in bounds (${JSON.stringify(wl)})`,
      );
      const rr = r.restart;
      ok(rr.before > 50 && rr.after < rr.before * 0.05, `Smoke 3D: Start again empties it (${JSON.stringify(rr)})`);
      ok(
        rr.every[0] > 20 && rr.every[1] < rr.every[0] * 0.2 && rr.every[2] > 20,
        `Smoke 3D: Start again every second empties it by the clock (${JSON.stringify(rr.every)})`,
      );
      const bl = r.ball;
      ok(
        bl.inside === 0 && bl.above > 0.5 && bl.items === 2,
        `Smoke 3D: smoke goes round a ball in its second port and on up, and none gets inside it (${JSON.stringify(bl)})`,
      );
      const bn = r.burn;
      ok(
        bn.on > 50 && bn.off < bn.on * 0.02 && bn.smoke > 0.5 && bn.note === '' && bn.items === 2,
        `Smoke 3D: a ring plugged in burns from its surface (${JSON.stringify(bn)})`,
      );
      ok(
        bn.noshape === 'noshape' && bn.fireInstead > 0,
        `Smoke 3D: set to burn a shape with none plugged in, it says so and makes a fire instead (${JSON.stringify(bn)})`,
      );
      const fg = r.finger;
      ok(
        fg.n0 === 'finger' && fg.none === 0 && !fg.before && fg.smoke > 1 && fg.x < 0.4 && fg.busy && fg.n1 === '' && !fg.after,
        `Smoke 3D: from a finger, smoke comes where it touches, and Render 3D leaves dragging to it (${JSON.stringify(fg)})`,
      );
      const fl = r.firelight;
      ok(
        fl.n === 1 && fl.kind === 1 && fl.fire && fl.box && fl.col.every(v => v > 0) && fl.flicker > 0 && fl.err === 0,
        `Smoke 3D: a fire gives off a flickering light from the heart of its flames (${JSON.stringify(fl)})`,
      );
      ok(
        fl.floorOn > fl.floorOff * 1.25 + 1 && fl.nOff === 0 && fl.nSmoke === 0,
        `Smoke 3D: the fire's light lights the floor round it, and turned off, or smoke alone, gives none (${JSON.stringify(fl)})`,
      );
      ok(
        fl.copyLights === Math.min(4, fl.copies) && fl.copies > 1 && fl.apart === fl.copyLights,
        `Smoke 3D: every copy of a fire gives off its own light, where that copy stands (${JSON.stringify(fl)})`,
      );
      const fc = r.flamecol;
      ok(
        fc.fire[0] > fc.fire[1] && fc.fire[1] > fc.fire[2] && fc.fire[0] > 120 && fc.gas[2] > fc.gas[0] && fc.gas[2] > 60,
        `Render 3D: fire glows warm and gas flame glows blue (${JSON.stringify(fc)})`,
      );
      const hd = r.hide;
      ok(
        hd.err === 0 && hd.inBoard > 200 && hd.boardDiff <= 6 && hd.outDiff > 40,
        `Render 3D: draws the smoke, and something solid in front of it hides it (${JSON.stringify(hd)})`,
      );
      const tl = r.tools;
      ok(
        tl.kept && tl.moved === 2 && tl.clones && tl.err === 0,
        `Smoke 3D: Transform moves it, Twist, Subdivide and Extrude leave it as it is, and a Cloner copies it (${JSON.stringify(tl)})`,
      );
      ok(r.freed === 0, `Smoke 3D: removing it frees what it made (${r.freed})`);
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }
    if (!only || only === 'mosh') {
      console.log('Datamosh');
      const p = await page(b, url, { viewport: { width: 900, height: 600 } });
      const r = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph,
          gl = f.runner.eng.gl;
        g.cfg.height = 360;
        const run = (k = 1) => {
          for (let i = 0; i < k; i++) f.runner.frame(1 / 30, new Set());
        };
        const clear = () => {
          for (const id of [...g.nodes.keys()]) g.remove(id);
        };
        // pictures made from code: still stripes, flat red, flat blue, still noise, and smooth noise sliding right 3
        // pixels a frame (so every block has one true motion an encoder would find)
        const CODE = {
          stripes: 'void main(){ float s=step(.5,fract(vUv.x*uRes.x/64.)); fragColor=vec4(s,.3,1.-s,1.); }',
          red: 'void main(){ fragColor=vec4(.9,.1,.1,1.); }',
          blue: 'void main(){ fragColor=vec4(.1,.2,.9,1.); }',
          still: 'void main(){ float n=hash21(floor(vUv*uRes)); fragColor=vec4(n,n,n,1.); }',
          slide: 'void main(){ vec2 p=floor(vUv*uRes); p.x-=floor(uTime*90.+.5); float n=vnoise(p/5.); fragColor=vec4(n,n,n,1.); }',
        };
        const pic = n => {
          const rt = f.runner.res.get(n.id);
          return { p: f.runner.eng.readSmall(rt, rt.w, rt.h, {}), w: rt.w, h: rt.h };
        };
        // average difference, 0..1, optionally of a against b moved right by dx pixels (left edge left out)
        const diff = (a, b, dx = 0) => {
          let s = 0,
            n = 0;
          for (let y = 0; y < a.h; y++)
            for (let x = Math.max(dx, 0) + 4; x < a.w; x++) {
              const i = (y * a.w + x) * 4,
                j = (y * a.w + x - dx) * 4;
              s += Math.abs(a.p[i] - b.p[j]) + Math.abs(a.p[i + 1] - b.p[j + 1]) + Math.abs(a.p[i + 2] - b.p[j + 2]);
              n += 3;
            }
          return +(s / n / 255).toFixed(4);
        };
        const set = (n, params) => Object.assign(n.params, params);
        const make = (code0, code1, params) => {
          clear();
          const a = g.add('glsl', { params: { code: CODE[code0] } }),
            b = code1 ? g.add('glsl', { params: { code: CODE[code1] } }) : null,
            dm = g.add('datamosh', { params: { interval: 0, amount: 1, ...params } });
          g.connect(a.id, dm.id, 0);
          if (b) g.connect(b.id, dm.id, 1);
          g.viewId = dm.id;
          run(1);
          return { a, b, dm };
        };
        const res = {};
        // a keyframe shows the picture as it is; then a cut to another picture with nothing moving leaves the
        // old picture standing, as a video that lost its keyframe does; Keyframe now brings the new one back
        {
          const { a, dm } = make('red', null, {});
          const key = diff(pic(dm), pic(a)),
            old = pic(dm);
          set(a, { code: CODE.blue });
          run(10);
          const fromOld = diff(pic(dm), old),
            fromNew = diff(pic(dm), pic(a));
          set(dm, { restart: true });
          run(2);
          const healed = diff(pic(dm), pic(a));
          set(dm, { restart: false, interval: 0.5 });
          set(a, { code: CODE.red });
          run(5);
          const before = diff(pic(dm), pic(a));
          run(14);
          res.cut = { key, fromOld, fromNew, healed, before, every: diff(pic(dm), pic(a)) };
        }
        // with a picture in the second port, a keyframe shows that picture, and the video's motion then drags it
        // along, block by block, crisp: stripes moved right exactly as far as the noise slid
        {
          const { b, dm } = make('slide', 'stripes', {});
          const key = diff(pic(dm), pic(b));
          run(12);
          const out = pic(dm),
            st = pic(b);
          res.drag = { key, moved: diff(out, st, 36), still: diff(out, st), err: gl.getError() };
        }
        // the same on a device whose render targets are 8-bit: the vectors are stored scaled, so they still work
        {
          const e = f.runner.eng,
            was = e.floatOK;
          e.floatOK = false;
          const { b, dm } = make('slide', 'stripes', {});
          run(12);
          res.drag8 = { moved: diff(pic(dm), pic(b), 36), still: diff(pic(dm), pic(b)) };
          e.floatOK = was;
        }
        // bloom: once the motion stops, it keeps going
        for (const bloom of [0, 0.9]) {
          const { a, dm } = make('slide', 'stripes', { bloom });
          run(10);
          set(a, { code: CODE.still });
          run(2);
          const at = pic(dm);
          run(6);
          res['bloom' + bloom] = diff(pic(dm), at);
        }
        // a still picture can be made to melt
        {
          const { dm } = make('stripes', null, { melt: 4, meltvar: 0, meltdir: 0 });
          const at = pic(dm);
          run(8);
          res.melt = diff(pic(dm), at);
        }
        res.err = gl.getError();
        return res;
      });
      const c = r.cut;
      ok(c.key < 0.01, `Datamosh: a keyframe shows the picture as it is (${JSON.stringify(c)})`);
      ok(
        c.fromOld < 0.12 && c.fromNew > 0.4,
        `Datamosh: after a cut with nothing moving, the old picture stays, as in a video that lost its keyframe (${JSON.stringify(c)})`,
      );
      ok(
        c.healed < 0.01 && c.before > 0.4 && c.every < 0.01,
        `Datamosh: Keyframe now, and keyframes by the clock, bring the real picture back (${JSON.stringify(c)})`,
      );
      const d = r.drag;
      ok(
        d.key < 0.01 && d.moved < 0.03 && d.still > 0.3 && d.err === 0,
        `Datamosh: the video's motion drags the picture in the second port along, block by block and crisp (${JSON.stringify(d)})`,
      );
      ok(
        r.drag8.moved < 0.05 && r.drag8.still > 0.3,
        `Datamosh: the motion drags just as well where the graphics chip has no float targets (${JSON.stringify(r.drag8)})`,
      );
      ok(
        r.bloom0 < 0.01 && r['bloom0.9'] > 0.05,
        `Datamosh: with bloom, the motion keeps going after the video stops (${r.bloom0}, ${r['bloom0.9']})`,
      );
      ok(r.melt > 0.1 && r.err === 0, `Datamosh: Melt moves a still picture (${r.melt})`);
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }
    if (!only || only === 'pops') {
      console.log('Particles (POPs) chain and simulate');
      const p = await page(b, url, { viewport: { width: 900, height: 600 } });
      const r = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph,
          gl = f.runner.eng.gl;
        g.cfg.height = 360;
        // read a node's particles back: { alive, ys, vs, rows, band(row0, rows) }
        const read = id => {
          const s = f.runner.rts.get(id)?.pop;
          if (!s) return null;
          const fb = gl.createFramebuffer(),
            get = tex => {
              gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
              gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
              const a = new Float32Array(256 * s.rows * 4);
              gl.readPixels(0, 0, 256, s.rows, gl.RGBA, gl.FLOAT, a);
              return a;
            };
          const P = get(s.P),
            V = get(s.V),
            C = get(s.C);
          gl.deleteFramebuffer(fb);
          const alive = [];
          for (let i = 0; i < 256 * s.rows; i++) if (V[i * 4 + 3] > 0 && P[i * 4 + 3] < V[i * 4 + 3]) alive.push(i);
          const avg = (A, k) => alive.reduce((t, i) => t + A[i * 4 + k], 0) / Math.max(1, alive.length);
          return {
            rows: s.rows,
            n: alive.length,
            my: avg(P, 1),
            miny: Math.min(...alive.map(i => P[i * 4 + 1])),
            maxy: Math.max(...alive.map(i => P[i * 4 + 1])),
            red: avg(C, 0),
            far: alive.filter(i => !(Math.abs(P[i * 4]) < 1.5 && Math.abs(P[i * 4 + 1]) < 1.5 && Math.abs(P[i * 4 + 2]) < 1.5)).length,
            band: (r0, rr) => alive.filter(i => i >= r0 * 256 && i < (r0 + rr) * 256).length,
          };
        };
        const build = (chain, frames) => {
          for (const id of [...g.nodes.keys()]) g.remove(id);
          f.runner.errors.clear();
          const ids = [];
          chain.forEach(([type, params, ins], i) => {
            const n = g.add(type, { x: i * 250, params: params || {} });
            ids.push(n.id);
            (ins || (i ? [i - 1] : [])).forEach((k, slot) => g.connect(ids[k], n.id, slot));
          });
          const out = g.add('output', { x: chain.length * 250 });
          g.connect(ids[ids.length - 1], out.id, 0);
          for (let i = 0; i < frames; i++) f.runner.frame(1 / 30, new Set());
          return ids;
        };
        const still = { shape: 0, speed: 0, spread: 0, outward: 0, rate: 3000, life: 10 };
        const res = {};
        let ids = build(
          [
            ['popemitprim', still],
            ['popsystem', { gravity: -2, drag: 0 }],
          ],
          30,
        );
        res.gravity = read(ids[1]);
        ids = build(
          [
            ['popemitprim', { ...still, py: 0.5 }],
            ['popsystem', { gravity: -3, drag: 0 }],
            ['popcollide', { shape: 0, cy: -0.3 }],
          ],
          60,
        );
        res.collide = read(ids[2]);
        ids = build(
          [
            ['popemitprim', still],
            ['popkill', { shape: 2, cy: 0.2, fade: 0 }],
          ],
          10,
        );
        res.kill = read(ids[1]);
        ids = build(
          [
            ['popemitprim', { ...still, cap: 0 }],
            ['popemitprim', { ...still, cap: 1, py: 0.5 }],
            ['popmulti', {}, [0, 1]],
            ['popsystem', { gravity: -2 }],
          ],
          30,
        );
        res.multi = read(ids[3]);
        res.multiFirst = read(ids[0]);
        ids = build(
          [
            ['popemitprim', { shape: 7, py: 0.3, mode: 2, cap: 0, life: 30, speed: 0, spread: 0, outward: 0 }],
            ['popflip', {}],
          ],
          75,
        );
        res.flip = read(ids[1]);
        ids = build(
          [
            ['popemitprim', { ...still, color: '#ffffff' }],
            ['popcolor', { mode: 5, c0: '#808080' }],
          ],
          60,
        );
        res.tint = read(ids[1]);
        // a strange attractor keeps its particles on it: steering towards a fast flow once flung them off to infinity
        ids = build(
          [
            ['popemitprim', { shape: 5, scale: 1.4, rate: 4000, life: 6, speed: 0, outward: 0 }],
            ['popfield', { field: 6, amount: 1, scale: 1 }],
          ],
          150,
        );
        res.lorenz = read(ids[1]);
        // the picture emitter fills every spot of its grid at once and, with no force on it, holds the picture still
        ids = build(
          [
            ['media', { scene: 0 }],
            ['popemittop', { layout: 0, cap: 1, jit: 0 }],
          ],
          20,
        );
        res.grid = read(ids[1]);
        // trails start where a particle was born, not at the middle of the scene: particles born up at 0.6 with no
        // speed draw no line through the middle (a slot never used yet sat there, and trails joined to it)
        ids = build(
          [
            ['popemitprim', { ...still, py: 0.6 }],
            ['poptrails', { len: 8, bright: 4, dots: false, spin: 0, swing: 0 }],
          ],
          6,
        );
        {
          const { W, H } = g.size(),
            d = f.eng.snapshot(f.runner.res.get(g.output().id), W, H).data;
          let mid = 0;
          for (let y = -3; y <= 3; y++)
            for (let x = -3; x <= 3; x++) {
              const i = (((H / 2 + y) | 0) * W + ((W / 2 + x) | 0)) * 4;
              mid = Math.max(mid, d[i] + d[i + 1] + d[i + 2]);
            }
          res.trailMid = mid;
        }
        res.errors = f.runner.errors.size;
        res.multiBands = res.multi ? [res.multi.band(0, 16), res.multi.band(16, 64)] : [0, 0];
        for (const k in res) if (res[k]?.band) delete res[k].band;
        return res;
      });
      ok(r.gravity && r.gravity.n > 0 && r.gravity.my < -0.1, `gravity pulls particles down (mean height ${r.gravity?.my.toFixed(2)})`);
      ok(
        r.collide && r.collide.n > 0 && r.collide.miny >= -0.31,
        `collision keeps them on the floor (lowest ${r.collide?.miny.toFixed(3)})`,
      );
      ok(r.kill && r.kill.n === 0, 'kill area removes particles');
      ok(
        r.lorenz && r.lorenz.n > 1000 && r.lorenz.far < r.lorenz.n * 0.02,
        `the Lorenz attractor keeps its particles on it (${r.lorenz?.far} of ${r.lorenz?.n} strayed)`,
      );
      ok(
        r.grid && r.grid.n > 16384 * 0.98 && r.grid.maxy < 1.03 && r.grid.maxy > 0.97 && r.grid.miny > -1.03 && r.grid.miny < -0.97,
        `the picture emitter puts a particle on every spot and holds them there (${r.grid?.n} particles, ${r.grid?.miny.toFixed(3)} to ${r.grid?.maxy.toFixed(3)})`,
      );
      ok(r.trailMid < 30, `trails do not draw back to the middle of the scene (brightest there ${r.trailMid})`);
      ok(r.multi && r.multi.rows === 80 && r.multiBands[0] > 0 && r.multiBands[1] > 0, `multi spawn joins two systems (${r.multiBands})`);
      ok(
        r.multi && r.multiFirst && r.multiFirst.my < -0.05,
        'emitters keep looping through a multi spawn (gravity downstream reaches them)',
      );
      ok(
        r.flip && r.flip.n > 0 && r.flip.my < 0.2 && r.flip.miny >= -1,
        `FLIP fluid falls and stays in the tank (mean height ${r.flip?.my.toFixed(2)})`,
      );
      ok(r.tint && r.tint.red > 0.3 && r.tint.red < 0.7, `shading does not pile up frame after frame (red ${r.tint?.red.toFixed(2)})`);
      ok(r.errors === 0, 'no node errors');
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
    if (!only || only === 'surprise') {
      console.log('Surprise me');
      const p = await page(b, url, { viewport: { width: 900, height: 600 } });
      const res = await p.evaluate(async () => {
        const f = window.__flux,
          { surprise } = await import('./js/looks.js'),
          { NODE_TYPES } = await import('./js/nodes.js'),
          G = f.graph.constructor;
        const sets = new Set(),
          endings = new Set(),
          bad = [];
        let refused = 0,
          branched = 0,
          orphans = 0,
          keptPicture = 0,
          overCostly = 0;
        // a project you might already be in: a loaded photo that a surprise is allowed to build on
        const mine = new G();
        const photo = mine.add('media');
        mine.cfg.files = { [photo.id]: 'saved-file-key' };
        const N = 40;
        const g = f.graph; // the real graph, so the renderer sees exactly what the button builds
        g.cfg.height = 360;
        for (let i = 0; i < N; i++) {
          for (const id of [...g.nodes.keys()]) g.remove(id);
          const realConnect = Object.getPrototypeOf(g).connect.bind(g);
          g.connect = (s, d, j) => (g.whyNot(s, d, j) ? (refused++, false) : realConnect(s, d, j));
          surprise(g, mine);
          const list = [...g.nodes.values()];
          sets.add(
            list
              .map(n => n.type)
              .sort()
              .join(','),
          );
          const out = list.find(n => n.type === 'output');
          endings.add(g.nodes.get(out.inputs[0]).type);
          if (list.some(n => n.inputs.filter(s => s != null).length >= 2)) branched++;
          if (g.nodes.get(photo.id)?.type === 'media') keptPicture++;
          // the thirteen nodes that cost twenty to a hundred times an ordinary one: never two at once
          if (list.filter(n => NODE_TYPES[n.type].costly).length > 1) overCostly++;
          // everything built must be on the way to the output, through a wire or a signal
          const seen = new Set();
          for (const stack = [out.id]; stack.length; ) {
            const id = stack.pop();
            if (seen.has(id)) continue;
            seen.add(id);
            const n = g.nodes.get(id);
            for (const s of n.inputs) if (s != null) stack.push(s);
            for (const m of n.mods) stack.push(m.src);
          }
          orphans += list.length - seen.size;
          f.runner.errors.clear();
          try {
            for (let k = 0; k < 2; k++) f.runner.frame(1 / 30, new Set());
            for (const id of f.runner.errors) bad.push(g.nodes.get(id)?.type || id);
          } catch (e) {
            bad.push(e.message);
          }
        }
        return { N, sets: sets.size, endings: endings.size, refused, branched, orphans, keptPicture, overCostly, bad: [...new Set(bad)] };
      });
      ok(res.sets === res.N, `${res.N} random chains, all different (${res.sets} distinct)`);
      ok(res.refused === 0 && res.orphans === 0, 'every wire is legal and nothing is left unconnected');
      ok(res.endings >= 5, `they end in ${res.endings} different ways, not always Bloom glow`);
      ok(res.branched >= 4, `${res.branched} of ${res.N} branch and merge rather than running in a line`);
      ok(res.keptPicture >= 4, `${res.keptPicture} of ${res.N} build on the picture you already had`);
      ok(res.overCostly === 0, 'none of them stacks two of the thirteen expensive nodes');
      ok(res.bad.length === 0, 'they all render' + (res.bad.length ? ', broken: ' + res.bad.slice(0, 5).join(', ') : ''));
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
        // every refusal has to say what is actually wrong, because the editor prints these words and
        // lights up ports from the same answers. One message for four different causes taught the
        // wrong rule.
        const why = {
          self: g.whyNot(px.id, px.id, 0),
          sigIntoPic: g.whyNot(a.id, px.id, 0),
          picIntoSig: g.whyNot(px.id, tr.id, 0),
          noPort: g.whyNot(px.id, o.id, 9),
          loop: g.whyNot(lg.id, sp.id, 0),
          fine: g.whyNot(px.id, o.id, 0),
        };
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
          why,
          errors: f.runner.errors.size,
        };
      });
      ok(res.wired, 'signals wire into signal tools');
      ok(!res.mixed && !res.loop, 'pictures and signals stay apart, and loops are refused');
      ok(res.hits >= 4 && res.hits <= 8, `Audio in → Audio spectrum → Trigger fires on the beat (${res.hits} hits in 3 s)`);
      ok(res.maxLag > 0.5, 'Lag follows the hits');
      ok(res.mode === 'add' && res.kept, 'sliders driven by sound push up, and wiring survives saving');
      {
        const w = res.why,
          said = [w.self, w.sigIntoPic, w.picIntoSig, w.noPort, w.loop];
        ok(
          w.fine === null && said.every(s => typeof s === 'string' && s.length > 10) && new Set(said).size === 5,
          'each refusal says what is actually wrong, in its own words',
        );
        ok(/loop/i.test(w.loop) && !/loop/i.test(w.sigIntoPic) && !/loop/i.test(w.picIntoSig), 'only a real loop is called a loop');
      }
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
    if (!only || only === 'shader') {
      console.log('Shader code');
      const p = await page(b, url, { viewport: { width: 1280, height: 800 } });
      const res = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph;
        const { shaderStatus, TEMPLATES, parseUniforms } = await import('./js/packs/shader-code.js');
        for (const id of [...g.nodes.keys()]) g.remove(id);
        g.cfg.height = 270;
        const src = g.add('media'),
          sh = g.add('glsl'),
          o = g.add('output');
        g.connect(src.id, sh.id, 0);
        g.connect(sh.id, o.id, 0);
        const run = (k = 2) => {
          for (let i = 0; i < k; i++) f.runner.frame(1 / 30, new Set());
        };
        run();
        const first = { ...shaderStatus.get(sh) };
        const uniforms = parseUniforms(sh.params.code).map(q => q.k + ':' + q.t);
        // a signal can drive a uniform's slider
        const lfo = g.add('lfo');
        const bound = !!g.bind(sh.id, 'u_amount', lfo.id, 1);
        run();
        const P = f.runner.effective(sh, (await import('./js/nodes.js')).NODE_TYPES.glsl);
        const driven = P.u_amount !== sh.params.u_amount;
        // every template compiles
        const badT = [];
        for (const t of TEMPLATES) {
          sh.params.code = t.code;
          run();
          if (!shaderStatus.get(sh).ok) badT.push(t.n + ': ' + shaderStatus.get(sh).errors[0]?.msg);
        }
        // a pasted Shadertoy shader that declares its own uniforms and #version still works
        sh.params.code =
          '#version 300 es\nuniform float iTime;\nuniform vec3 iResolution;\nvoid mainImage(out vec4 c, in vec2 p){ c = vec4(p / iResolution.xy, .5 + .5 * sin(iTime), 1.); }';
        run();
        const toy = shaderStatus.get(sh).ok;
        // a mistake on line 3 is reported on line 3, nothing crashes, and the last good version keeps running
        sh.params.code = 'uniform float a; // 0, 1, 0.2\nvoid main() {\n  vec3 c = textur(uIn0, vUv).rgb;\n  fragColor = vec4(c, 1.);\n}';
        run();
        const bad = shaderStatus.get(sh);
        const { W, H } = g.size();
        const px = f.eng.snapshot(f.runner.res.get(o.id), W, H).data;
        let lit = 0;
        for (let i = 0; i < px.length; i += 4 * 61) lit += px[i] + px[i + 1] + px[i + 2];
        // saving and loading keeps the code and the uniform values
        sh.params.code = TEMPLATES[0].code;
        sh.params.u_speed = 3.25;
        const back = g.constructor.from(JSON.parse(JSON.stringify(g.toJSON())));
        const bsh = [...back.nodes.values()].find(q => q.type === 'glsl');
        return {
          first,
          uniforms,
          bound,
          driven,
          badT,
          toy,
          bad: { ok: bad.ok, running: bad.running, line: bad.errors[0]?.line, msg: bad.errors[0]?.msg },
          lit,
          kept: bsh.params.code === TEMPLATES[0].code && bsh.params.u_speed === 3.25 && bsh.mods.length === 1,
          errors: f.runner.errors.size,
        };
      });
      ok(res.first.ok, 'the starting code compiles');
      ok(
        res.uniforms.join() === 'u_amount:range,u_speed:range,u_tint:color',
        'declared uniforms become controls (' + res.uniforms.join(', ') + ')',
      );
      ok(res.bound && res.driven, 'a signal drives a uniform');
      ok(res.badT.length === 0, 'every template compiles' + (res.badT.length ? ': ' + res.badT.join(' | ') : ''));
      ok(res.toy, 'pasted Shadertoy code runs');
      ok(!res.bad.ok && res.bad.line === 3 && res.bad.running, `a typo is reported on its own line (line ${res.bad.line}: ${res.bad.msg})`);
      ok(res.lit > 0, 'the last working version keeps the picture alive');
      ok(res.kept, 'code, uniform values and signals survive saving');
      ok(res.errors === 0 && p.errs.length === 0, 'no errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      // the editor: typing shows errors in the gutter, a new uniform shows up as a slider
      const ui = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph;
        const sh = [...g.nodes.values()].find(q => q.type === 'glsl');
        f.editor.sync();
        f.editor.select(sh.id);
        await new Promise(r => setTimeout(r, 100));
        return !!document.querySelector('#inspector .code-ta') && document.querySelectorAll('#inspector .dyn-form .row').length;
      });
      await p.fill(
        '#inspector .code-ta',
        'uniform float glow; // 0, 3, 1 "Glow amount"\nvoid main() {\n  fragColor = vec4(texture(uIn0, vUv).rgb * glow, 1.) +;\n}',
      );
      await p.waitForTimeout(900);
      const ui2 = await p.evaluate(() => ({
        status: document.querySelector('#inspector .code-status')?.className,
        gutterErr: [...document.querySelectorAll('#inspector .code-gut span.err')].map(s => +s.textContent),
        sliders: [...document.querySelectorAll('#inspector .dyn-form .row label')].map(l => l.textContent),
        nodeErr: !!document.querySelector('.node.has-err'),
      }));
      ok(ui === 3, 'the code editor opens with one control per uniform');
      ok(/bad/.test(ui2.status) && ui2.gutterErr.includes(3) && ui2.nodeErr, 'typing a mistake marks its line and the node');
      ok(ui2.sliders.join() === 'Glow amount', 'a new uniform shows up as a slider with its label');
      await p.ctx.close();
    }
    if (!only || only === 'blocks') {
      console.log('Blocks (packed chains, like components)');
      const p = await page(b, url, { viewport: { width: 1280, height: 800 } });
      const res = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph;
        const B = await import('./js/packs/blocks.js');
        const { innerOf } = await import('./js/graph.js');
        for (const id of [...g.nodes.keys()]) g.remove(id);
        g.cfg.height = 270;
        const src = g.add('media', { x: 0 }),
          k = g.add('kaleido', { x: 250 }),
          bl = g.add('bloom', { x: 500, params: { amount: 1.7 } }),
          o = g.add('output', { x: 750 }),
          lfo = g.add('lfo', { x: 500, y: 250 });
        g.connect(src.id, k.id, 0);
        g.connect(k.id, bl.id, 0);
        g.connect(bl.id, o.id, 0);
        g.bind(bl.id, 'radius', lfo.id, 0.4);
        f.runner.paused = true;
        f.runner.t = 1.5;
        const { W, H } = g.size();
        const shot = () => {
          for (let i = 0; i < 3; i++) f.runner.frame(1 / 30, new Set());
          const d = f.eng.snapshot(f.runner.res.get(g.output().id), W, H).data;
          const a = [];
          for (let i = 0; i < d.length; i += 4 * 53) a.push(d[i] + d[i + 1] + d[i + 2]);
          return a;
        };
        const before = shot();
        const r = B.packChain(g, bl.id);
        const blk = r.node;
        const after = shot();
        let diff = 0;
        before.forEach((v, i) => (diff += Math.abs(v - after[i])));
        diff /= before.length * 3;
        const inner = innerOf(blk);
        const insideTypes = [...inner.nodes.values()].map(q => q.type).sort();
        const outsideTypes = [...g.nodes.values()].map(q => q.type).sort();
        const exposed = blk.block.exposed.map(e => e.k);
        // a published control drives the setting inside
        const key = B.pubKey(bl.id, 'amount');
        blk.params[key] = 3.5;
        f.runner.frame(1 / 30, new Set());
        const ib = [...inner.nodes.values()].find(q => q.type === 'bloom');
        const seen = blk._runner.effective(ib, (await import('./js/nodes.js')).NODE_TYPES.bloom).amount;
        // signals from outside can drive a published control
        const lfo2 = g.add('lfo');
        const outerBind = !!g.bind(blk.id, key, lfo2.id, 0.5);
        // saving and loading keeps the inside
        const back = g.constructor.from(JSON.parse(JSON.stringify(g.toJSON())));
        const bb = [...back.nodes.values()].find(q => q.type === 'block');
        const kept =
          innerOf(bb).nodes.size === inner.nodes.size &&
          bb.block.exposed.length === exposed.length &&
          bb.params[key] === 3.5 &&
          bb.mods.length === 1;
        // My blocks
        localStorage.removeItem('flux-blocks');
        B.saveToLibrary(blk);
        const lib = B.library();
        const fromLib = g.add('block', { name: lib[0].name, block: lib[0].block, params: lib[0].params });
        const libOK = innerOf(fromLib).nodes.size === inner.nodes.size && fromLib.params[key] === 3.5;
        g.remove(fromLib.id);
        // nested: pack inside a Block
        const ik = [...inner.nodes.values()].find(q => q.type === 'kaleido');
        const nested = B.packChain(inner, ik.id);
        for (let i = 0; i < 3; i++) f.runner.frame(1 / 30, new Set());
        const nestedOK = !!nested.node && f.runner.errors.size === 0;
        // unpack both levels: the chain is back as it was
        B.unpackBlock(inner, nested.node.id);
        const un = B.unpackBlock(g, blk.id);
        const chain = [];
        for (let n = g.output(); n && n.inputs[0] != null; n = g.nodes.get(n.inputs[0])) chain.push(g.nodes.get(n.inputs[0]).type);
        const ub = [...g.nodes.values()].find(q => q.type === 'bloom');
        const unpacked = un.count === 3 && chain.join('>') === 'bloom>kaleido>media' && ub.params.amount === 3.5 && ub.mods.length === 1;
        // packing copies today's settings as they are: none of them is converted as if from an older save
        const ps = g.add('particles', { x: 1000, params: { size: 2 } }),
          pe = g.add('popemittop', { x: 1000, y: 250 });
        g.connect(src.id, ps.id, 0);
        g.connect(src.id, pe.id, 0);
        const b1 = B.packChain(g, ps.id).node,
          b2 = B.packChain(g, pe.id).node;
        const asIs =
          [...innerOf(b1).nodes.values()].find(q => q.type === 'particles')?.params.size === 2 &&
          [...innerOf(b2).nodes.values()].find(q => q.type === 'popemittop')?.params.layout === 0;
        g.remove(b1.id);
        g.remove(b2.id);
        f.runner.paused = false;
        return {
          asIs,
          count: r.count,
          diff,
          insideTypes,
          outsideTypes,
          exposed,
          seen,
          outerBind,
          kept,
          libOK,
          nestedOK,
          unpacked,
          errors: f.runner.errors.size,
        };
      });
      ok(res.count === 3, `packing takes the chain and the signal driving it (${res.count} nodes)`);
      ok(
        res.insideTypes.join() === 'blockin,bloom,kaleido,lfo,output' && res.outsideTypes.join() === 'block,media,output',
        'sources stay outside and plug into the Block',
      );
      ok(res.diff < 2, `the picture is the same before and after packing (difference ${res.diff.toFixed(2)})`);
      ok(res.exposed.join() === 'thr,radius,amount', 'the main settings are published on the Block');
      ok(Math.abs(res.seen - 3.5) < 1e-6 && res.outerBind, 'published controls drive the inside, and signals can drive them');
      ok(res.kept, 'Blocks survive saving and loading');
      ok(res.libOK, 'My blocks saves a Block and adds it again');
      ok(res.nestedOK, 'Blocks can hold Blocks');
      ok(res.asIs, 'packing keeps settings as they are, not converted as if from an older save');
      ok(res.unpacked, 'unpacking brings the nodes, wiring, values and signals back');
      ok(res.errors === 0 && p.errs.length === 0, 'no errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      // editing inside: the path bar, the inner nodes and their previews, publishing from inside, undo stays inside
      const ui = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph;
        const bl = [...g.nodes.values()].find(q => q.type === 'bloom');
        f.editor.sync();
        f.editor.cb.pack(bl);
        const r = { node: [...g.nodes.values()].find(q => q.type === 'block') };
        f.enterBlock(r.node);
        await new Promise(res => setTimeout(res, 600));
        const inside = document.querySelectorAll('#nodes .node').length;
        const crumbs = document.querySelector('#crumbs')?.textContent;
        const preview =
          !!r.node._runner &&
          [...f.editor.graph.nodes.keys()].every(id => r.node._runner.res.has(id) || f.editor.graph.nodes.get(id).type === 'lfo');
        const ik = [...f.editor.graph.nodes.values()].find(q => q.type === 'kaleido');
        f.editor.select(ik.id);
        await new Promise(res => setTimeout(res, 50));
        const pubs = document.querySelectorAll('#inspector .pub-btn').length;
        document.querySelector('#inspector .pub-btn').click();
        const published = r.node.block.exposed.some(e => e.id === ik.id);
        document.querySelector('#undo').click();
        await new Promise(res => setTimeout(res, 50));
        const stillInside = f.focus.length === 1 && !!document.querySelector('#crumbs:not([hidden])');
        const undone = !f.focus[0].block.exposed.some(e => e.id === ik.id);
        document.querySelector('#crumbs .crumb-done').click();
        await new Promise(res => setTimeout(res, 50));
        return {
          inside,
          crumbs,
          preview,
          pubs,
          published,
          stillInside,
          undone,
          out: f.focus.length === 0 && document.querySelector('#crumbs').hidden,
        };
      });
      ok(ui.inside === 5 && /Main graph/.test(ui.crumbs), 'opening a Block shows its nodes and the way back');
      ok(ui.preview, 'nodes inside a Block preview live');
      ok(ui.pubs > 3 && ui.published, 'any setting inside can be published from its ⊞ button');
      ok(ui.stillInside && ui.undone, 'undo works inside a Block without leaving it');
      ok(ui.out, 'Done goes back to the main graph');
      // a node packed with nothing plugged in still takes what is plugged into the Block afterwards
      const late = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph,
          B = await import('./js/packs/blocks.js');
        for (const id of [...g.nodes.keys()]) g.remove(id);
        const src = g.add('media', { x: 0 }),
          inv = g.add('kaleido', { x: 250 }),
          o = g.add('output', { x: 500 });
        g.connect(inv.id, o.id, 0);
        const { W, H } = g.size();
        const shot = () => {
          for (let i = 0; i < 3; i++) f.runner.frame(1 / 30, new Set());
          const d = f.eng.snapshot(f.runner.res.get(g.output().id), W, H).data;
          let a = [];
          for (let i = 0; i < d.length; i += 4 * 53) a.push(d[i] + d[i + 1] + d[i + 2]);
          return a;
        };
        const gap = (x, y) => x.reduce((t, v, i) => t + Math.abs(v - y[i]), 0) / x.length / 3;
        f.runner.paused = true;
        const alone = shot();
        g.connect(src.id, inv.id, 0);
        const wired = shot();
        g.disconnect(inv.id, 0);
        const blk = B.packChain(g, inv.id).node;
        const emptyBlock = shot();
        g.connect(src.id, blk.id, 0);
        const fedBlock = shot();
        return { fed: gap(fedBlock, wired), empty: gap(emptyBlock, alone), moved: gap(wired, alone) };
      });
      ok(
        late.moved > 3 && late.fed < 2 && late.empty < late.moved / 10,
        `a video plugged into a Block made from an unwired node reaches it (${late.fed.toFixed(1)}, ${late.empty.toFixed(1)}, ${late.moved.toFixed(1)})`,
      );
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }
    if (!only || only === 'midi') {
      console.log('MIDI in');
      const p = await page(b, url, { viewport: { width: 1280, height: 800 } });
      const res = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph,
          m = f.midi;
        for (const id of [...g.nodes.keys()]) g.remove(id);
        const n = g.add('midi', { params: { num: 21, smooth: 0 } });
        const v = () => (f.runner.frame(1 / 30, new Set()), f.runner.vals.get(n.id));
        const v0 = v();
        m.feed([0xb0, 21, 127]); // CC 21 full, channel 1
        const v1 = v();
        m.feed([0xb3, 21, 0]); // channel 4 back to 0: "any channel" follows the latest
        const v2 = v();
        n.params.chan = 1;
        const v3 = v(); // channel 1 still holds 127
        // learn: the next control that moves sets the node up
        let learned = null;
        m.learn = x => (learned = x);
        m.feed([0x80, 60, 0]); // a key let go is ignored
        m.feed([0x92, 60, 100]); // note 60 on channel 3
        Object.assign(n.params, { kind: learned.kind, num: learned.num, chan: learned.ch + 1, notemode: 1 });
        const held = v();
        m.feed([0x82, 60, 0]);
        const released = v();
        n.params.notemode = 2;
        const t0 = v();
        m.feed([0x92, 60, 90]);
        m.feed([0x82, 60, 0]);
        const t1 = v();
        m.feed([0x92, 60, 90]);
        const toggled = t0 !== t1 && v() === t0;
        Object.assign(n.params, { kind: 2, chan: 0 });
        m.feed([0xe0, 0x7f, 0x7f]);
        const bend = v();
        return { v0, v1, v2, v3, learned, held, released, toggled, bend };
      });
      ok(
        res.v0 === 0 && Math.abs(res.v1 - 1) < 1e-6 && res.v2 === 0 && Math.abs(res.v3 - 1) < 1e-6,
        'knobs (CC) are read per channel and on any channel',
      );
      ok(res.learned?.kind === 1 && res.learned.num === 60 && res.learned.ch === 2, 'Learn picks up the next control that moves');
      ok(res.held === 1 && res.released === 0 && res.toggled, 'keys can be held or toggled');
      ok(Math.abs(res.bend - 1) < 1e-6, 'pitch bend is read');
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }
    if (!only || only === 'share') {
      console.log('Share links');
      const p = await page(b, url, { viewport: { width: 1280, height: 800 } });
      // the person's own project, which a shared link must not overwrite
      const mine = await p.evaluate(async () => {
        const f = window.__flux;
        f.LOOKS[1].build(f.graph);
        localStorage.setItem('flux3-graph', JSON.stringify(f.graph.toJSON()));
        return localStorage.getItem('flux3-graph');
      });
      const link = await p.evaluate(async () => {
        const f = window.__flux,
          g = new f.graph.constructor();
        const S = await import('./js/share.js');
        f.LOOKS.find(l => l.name === 'Red liquid').build(g);
        const sh = g.add('glsl', { x: 0, y: 400 });
        sh.params.u_speed = 2.5;
        const frag = await S.encodeGraph(g.toJSON());
        const back = await S.decodeGraph('#' + frag);
        const r = g.constructor.from(back);
        const same = JSON.stringify(r.toJSON().nodes) === JSON.stringify(g.toJSON().nodes);
        return { frag, same, raw: JSON.stringify(g.toJSON()).length, n: g.nodes.size };
      });
      ok(link.same, 'a graph comes back from its link exactly');
      ok(link.frag.length < link.raw / 3, `links are compact (${link.frag.length} characters for ${link.raw} of graph)`);
      const q = await page(b, url + '#' + link.frag, { viewport: { width: 1280, height: 800 } });
      await q.evaluate(m => localStorage.setItem('flux3-graph', m), mine);
      await q.reload();
      await q.waitForSelector('.node', { timeout: 60000 });
      await q.waitForTimeout(1200);
      const opened = await q.evaluate(() => ({
        bar: !document.querySelector('#shared-bar').hidden,
        n: window.__flux.graph.nodes.size,
        glsl: [...window.__flux.graph.nodes.values()].find(x => x.type === 'glsl')?.params.u_speed,
      }));
      await q.waitForTimeout(500);
      const untouched = (await q.evaluate(() => localStorage.getItem('flux3-graph'))) === mine;
      ok(opened.bar && opened.n === link.n && opened.glsl === 2.5, 'opening a link shows the shared effect');
      ok(untouched, 'your own project is not overwritten while you look');
      await q.click('#shared-close');
      await q.waitForTimeout(400);
      const back = await q.evaluate(m => {
        const j = window.__flux.graph.toJSON(),
          o = JSON.parse(m);
        return (
          j.nodes.map(n => n.type + n.id).join() === o.nodes.map(n => n.type + n.id).join() &&
          !location.hash &&
          document.querySelector('#shared-bar').hidden
        );
      }, mine);
      ok(back, '“Back to my project” brings yours back');
      await q.evaluate(f => (location.hash = f), link.frag);
      await q.waitForTimeout(1200);
      await q.click('#shared-keep');
      await q.waitForTimeout(600);
      const kept = await q.evaluate(
        m => ({
          saved: JSON.parse(localStorage.getItem('flux3-graph')).nodes.length,
          prev:
            JSON.parse(localStorage.getItem('flux3-graph-prev'))
              .nodes.map(n => n.type + n.id)
              .join() ===
            JSON.parse(m)
              .nodes.map(n => n.type + n.id)
              .join(),
          bar: document.querySelector('#shared-bar').hidden,
        }),
        mine,
      );
      ok(kept.saved === link.n && kept.prev && kept.bar, '“Make it mine” keeps it and sets your old project aside');
      await q.evaluate(() => (location.hash = 'g=AAAA-not-a-real-link'));
      await q.waitForTimeout(800);
      const survived = await q.evaluate(() => window.__flux.graph.nodes.size);
      ok(survived === link.n, 'a damaged link is refused without breaking anything');
      // the Share dialog makes a working link
      await q.click('#share-btn');
      await q.waitForTimeout(400);
      const dlgLink = await q.evaluate(() => document.querySelector('#share-url').value);
      ok(/#g=/.test(dlgLink) && (await q.evaluate(() => document.querySelector('#share').open)), 'Share makes a link');
      // A project saved before a setting changed meaning still opens as the project it was. Particle
      // studio's Size went from pixels to multiples of the gap between particles in v4.
      const mig = await q.evaluate(() => {
        const G = window.__flux.graph.constructor;
        const node = (v, params) => ({
          v,
          cfg: {},
          nodes: [{ id: 1, type: 'particles', x: 0, y: 0, params, inputs: [null] }],
        });
        const sizeOf = j => [...G.from(j).nodes.values()][0].params.size;
        return {
          old: sizeOf(node(3, { size: 8, density: 100 })), // 8*100/1422
          noVer: sizeOf(node(undefined, { size: 8, density: 100 })), // no v at all is older still
          huge: sizeOf(node(3, { size: 40, density: 700 })), // clamped to the new top
          dropped: sizeOf(node(3, { density: 100 })), // link dropped it: lands on the new default
          current: sizeOf(node(4, { size: 2.5, density: 100 })), // already v4, left alone
          // v5: the Picture emitter makes the whole picture into particles by default. A project saved before
          // (or a link, which leaves out settings at their default) keeps the random spots it was made with
          emitOld: (j => [j.layout, j.where, j.cap])(
            [
              ...G.from({
                v: 4,
                cfg: {},
                nodes: [{ id: 1, type: 'popemittop', x: 0, y: 0, params: { thr: 0.3 }, inputs: [null] }],
              }).nodes.values(),
            ][0].params,
          ),
          emitNew: [
            ...G.from({ v: 5, cfg: {}, nodes: [{ id: 1, type: 'popemittop', x: 0, y: 0, params: {}, inputs: [null] }] }).nodes.values(),
          ][0].params.layout,
          vortexOld: (j => [j.ay, j.az, j.amount])(
            [...G.from({ v: 4, cfg: {}, nodes: [{ id: 1, type: 'popvortex', x: 0, y: 0, params: {}, inputs: [null] }] }).nodes.values()][0]
              .params,
          ),
        };
      });
      const near = (a, b) => Math.abs(a - b) < 0.002;
      ok(
        near(mig.old, 0.5626) && near(mig.noVer, 0.5626) && near(mig.huge, 4) && near(mig.dropped, 1.15) && near(mig.current, 2.5),
        'a project saved before Size changed meaning opens looking the same',
      );
      ok(
        mig.emitOld.join() === '1,0,1' && mig.emitNew === 0 && mig.vortexOld.join() === '1,0,3',
        'a particle project saved before the Picture emitter and Vortex changed opens as it was made',
      );
      const errs = [...p.errs, ...q.errs].filter(e => !/damaged/.test(e));
      ok(errs.length === 0, 'no console errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
      await q.ctx.close();
    }
    if (!only || only === 'hd') {
      console.log('High definition');
      const p = await page(b, url, { viewport: { width: 1280, height: 800 } });
      const r = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph,
          gl = f.runner.eng.gl,
          res = {};
        const { Graph } = await import('./js/graph.js');
        const { NODE_TYPES } = await import('./js/nodes.js');
        res.fresh = new Graph().cfg.height;
        // the quality is the short side, as video sizes are named, and the shape is kept at 4K
        // (the slow test browser makes the app step its preview down: take that off while measuring)
        const sz = (aspect, height) => {
          g.previewCap = null;
          g.cfg.aspect = aspect;
          g.cfg.height = height;
          const { W, H } = g.size();
          return W + 'x' + H;
        };
        res.sizes = {
          wide720: sz('16:9', 720),
          tall1080: sz('9:16', 1080),
          square: sz('1:1', 1080),
          cinema4k: sz('21:9', 2160),
          tall4k: sz('9:16', 2160),
        };
        g.cfg.aspect = '16:9';
        for (const id of [...g.nodes.keys()]) g.remove(id);
        const run = (k = 1, vis = new Set()) => {
          for (let i = 0; i < k; i++) {
            g.previewCap = null;
            f.runner.frame(1 / 30, vis);
          }
        };
        const small = n => f.runner.eng.readSmall(f.runner.res.get(n.id), 64, 36, {});
        // a setting counted in pixels keeps its look at any quality: Pixelate at 360p and at 720p match
        const src = g.add('glsl', {
            params: { code: 'void main(){ fragColor=vec4(vec3(vnoise(vUv*vec2(48.,27.)),vnoise(vUv*vec2(30.,17.)+5.),.4),1.); }' },
          }),
          px = g.add('pixelate');
        g.connect(src.id, px.id, 0);
        g.viewId = px.id;
        g.cfg.height = 360;
        run();
        const a = small(px),
          sizeAt360 = f.runner.effective(px, NODE_TYPES.pixelate).size;
        g.cfg.height = 720;
        run();
        const b2 = small(px),
          sizeAt720 = f.runner.effective(px, NODE_TYPES.pixelate).size;
        let d = 0;
        for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b2[i]);
        res.px = { sizeAt360, sizeAt720, setting: px.params.size, diff: +(d / a.length / 255).toFixed(4) };
        // a new frame size keeps every node's state: a cloth goes on falling, a datamosh keeps its picture
        for (const id of [...g.nodes.keys()]) g.remove(id);
        g.cfg.height = 360;
        const cl = g.add('g3cloth'),
          s2 = g.add('glsl', { params: { code: 'void main(){ fragColor=vec4(vUv,.5,1.); }' } }),
          dm = g.add('datamosh');
        g.connect(s2.id, dm.id, 0);
        g.viewId = dm.id;
        run(20, new Set([cl.id]));
        const st0 = f.runner.states.get(cl.id),
          bodies0 = st0?.bodies,
          dst0 = f.runner.states.get(dm.id);
        g.cfg.height = 540;
        run(1, new Set([cl.id]));
        const st1 = f.runner.states.get(cl.id),
          dst1 = f.runner.states.get(dm.id);
        res.keep = {
          cloth: !!bodies0 && st0 === st1 && st1.bodies === bodies0,
          mosh: dst0 === dst1 && dst1.tmps?.pin?.w === 960 && dst1.tmps?.pout?.h === 540,
          out: f.runner.res.get(dm.id)?.w,
          err: gl.getError(),
        };
        // a picture bigger than the frame gets its smaller copies, so it shrinks smoothly; a small one does not
        const pic = async (w, h) => {
          const cv = document.createElement('canvas');
          cv.width = w;
          cv.height = h;
          const x = cv.getContext('2d');
          for (let i = 0; i < 40; i++) {
            x.fillStyle = i % 2 ? '#fff' : '#123';
            x.fillRect(i * (w / 40), 0, w / 80, h);
          }
          const img = new Image();
          img.src = cv.toDataURL();
          await img.decode();
          return img;
        };
        for (const id of [...g.nodes.keys()]) g.remove(id);
        const minOf = async (w, h) => {
          const m = g.add('media', { params: { src: 1 } });
          f.inputs.media.set(m.id, { el: await pic(w, h), kind: 'image', name: 'test.png' });
          g.viewId = m.id;
          run();
          gl.bindTexture(gl.TEXTURE_2D, f.runner.states.get(m.id).tex);
          const v = gl.getTexParameter(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER);
          f.inputs.media.delete(m.id);
          g.remove(m.id);
          return v === gl.LINEAR_MIPMAP_LINEAR ? 'mips' : v === gl.LINEAR ? 'plain' : v;
        };
        res.mips = { big: await minOf(3000, 2000), small: await minOf(320, 180) };
        // ray-traced shapes get their stepped outlines smoothed: only pixels at hard edges change
        const ob = g.add('obj3d', { params: { shape: 1, tx: 25, ty: 35 } });
        g.viewId = ob.id;
        g.cfg.height = 360;
        run();
        const ort = f.runner.res.get(ob.id),
          OW = ort.w,
          OH = ort.h,
          raw = f.runner.eng.readSmall(f.runner.states.get(ob.id).tmps.__raw, OW, OH, {}),
          smo = f.runner.eng.readSmall(ort, OW, OH, {}),
          lum = j => raw[j] * 0.299 + raw[j + 1] * 0.587 + raw[j + 2] * 0.114;
        let changed = 0,
          atEdge = 0;
        for (let y = 1; y < OH - 1; y++)
          for (let x = 1; x < OW - 1; x++) {
            const i = (y * OW + x) * 4;
            if (Math.abs(raw[i] - smo[i]) + Math.abs(raw[i + 1] - smo[i + 1]) + Math.abs(raw[i + 2] - smo[i + 2]) <= 6) continue;
            changed++;
            let lo = 255,
              hi = 0;
            for (let dy = -1; dy <= 1; dy++)
              for (let dx = -1; dx <= 1; dx++) {
                const v = lum(i + (dy * OW + dx) * 4);
                lo = Math.min(lo, v);
                hi = Math.max(hi, v);
              }
            if (hi - lo > 25) atEdge++;
          }
        res.smooth = { changed: +(changed / (OW * OH)).toFixed(4), atEdges: +(atEdge / Math.max(1, changed)).toFixed(3) };
        res.err = gl.getError();
        return res;
      });
      ok(r.fresh === 1080, `a new project starts at 1080p (${r.fresh})`);
      const z = r.sizes;
      ok(
        z.wide720 === '1280x720' &&
          z.tall1080 === '1080x1920' &&
          z.square === '1080x1080' &&
          z.cinema4k === '3840x1646' &&
          z.tall4k === '2160x3840',
        `the quality is the frame's short side, so an upright phone frame is real HD, and 4K keeps the frame's shape (${JSON.stringify(z)})`,
      );
      ok(
        r.px.sizeAt360 === r.px.setting / 2 && r.px.sizeAt720 === r.px.setting && r.px.diff < 0.03,
        `settings counted in pixels keep their look at every quality: the same Pixelate at 360p and 720p match (${JSON.stringify(r.px)})`,
      );
      ok(
        r.keep.cloth && r.keep.mosh && r.keep.out === 960 && r.keep.err === 0,
        `a new frame size keeps every node going: the cloth is not started again, the datamosh keeps its pictures, scaled (${JSON.stringify(r.keep)})`,
      );
      ok(r.mips.big === 'mips' && r.mips.small === 'plain', `a photo bigger than the frame shrinks smoothly (${JSON.stringify(r.mips)})`);
      ok(
        r.smooth.changed > 0.002 && r.smooth.changed < 0.1 && r.smooth.atEdges > 0.9,
        `ray-traced 3D shapes get smooth outlines, and nothing away from their edges changes (${JSON.stringify(r.smooth)})`,
      );
      // Save frame saves at the chosen quality even while a slow device's preview is stepped down
      await p.evaluate(() => {
        const f = window.__flux,
          g = f.graph;
        for (const id of [...g.nodes.keys()]) g.remove(id);
        g.cfg.aspect = '16:9';
        g.cfg.height = 720;
        const s = g.add('glsl', { params: { code: 'void main(){ fragColor=vec4(vUv,.5,1.); }' } });
        g.viewId = s.id;
        g.previewCap = 360;
        f.runner.frame(1 / 30, new Set());
      });
      const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), p.click('#save')]);
      const png = fs.readFileSync(await dl.path());
      const saved = { w: png.readUInt32BE(16), h: png.readUInt32BE(20), capAfter: await p.evaluate(() => window.__flux.graph.previewCap) };
      ok(
        saved.w === 1280 && saved.h === 720 && saved.capAfter === 360,
        `Save frame saves at the chosen quality while the preview is stepped down, then steps it back down (${JSON.stringify(saved)})`,
      );
      ok(r.err === 0, 'no GL errors');
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }
    if (!only || only === 'basics') {
      console.log('Projects, finding looks, several nodes, video controls');
      const p = await page(b, url, { viewport: { width: 1280, height: 800 } });
      const r = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph,
          ed = f.editor,
          $ = q => document.querySelector(q),
          W = ms => new Promise(r => setTimeout(r, ms)),
          P = await import('./js/projects.js'),
          looks = [...document.querySelectorAll('.look')],
          up = () => looks.filter(e => !e.hidden).length,
          out = {};
        g.size = () => ({ W: 160, H: 90 });
        for (const x of await P.allProjects()) await P.dropProject(x.id);
        $('#looks-q').value = 'zzzz';
        $('#looks-q').dispatchEvent(new Event('input'));
        out.none = up() + ',' + !$('#looks-none').hidden;
        $('#looks-q').value = 'glitch';
        $('#looks-q').dispatchEvent(new Event('input'));
        out.some = up();
        $('#looks-q').value = '';
        $('#looks-q').dispatchEvent(new Event('input'));
        out.all = up() === looks.length;
        const pics = (await import('./js/looks.js')).LOOKS.map(l => l.pic);
        out.pics = (await Promise.all(pics.map(async u => ((await fetch(u, { method: 'HEAD' })).ok ? null : u)))).filter(Boolean);
        // looking at a Look leaves nothing behind; changing it does
        looks[3].click();
        await W(600);
        out.kept0 = (await P.allProjects()).length;
        g.add('blur', { x: 0, y: 300 });
        ed.sync();
        ed.cb.commit();
        await W(600);
        const first = g.cfg.proj,
          size = g.nodes.size;
        looks[8].click();
        await W(500);
        const list = await P.allProjects();
        out.kept1 = list.length + ',' + (list[0]?.id === first) + ',' + !!list[0]?.pic + ',' + (g.cfg.proj !== first);
        $('#project').click();
        [...document.querySelectorAll('#menu .menu-item')].find(x => /My projects/.test(x.textContent)).click();
        await W(400);
        $('.proj-open').click();
        await W(600);
        out.opened = g.cfg.proj === first && g.nodes.size === size;
        // several nodes: copy keeps the wires inside the group, delete leaves the Output
        const wires = () => [...g.nodes.values()].reduce((a, n) => a + n.inputs.filter(s => s != null).length, 0);
        const w0 = wires();
        ed.pickMany([...g.nodes.keys()]);
        ed.pasteMany(ed.copyMany());
        const inner = JSON.parse(ed.copyMany()).nodes.reduce((a, n) => a + n.inputs.filter(s => s != null).length, 0);
        out.pasted = g.nodes.size === size * 2 - 1 && wires() === w0 + inner && ed.many.size === size - 1;
        ed.pickMany([...g.nodes.keys()]);
        ed.deleteMany();
        out.deleted = g.nodes.size === 1 && !!g.output();
        // video: speed, trim, stepping by hand
        const I = f.runner.app.inputs,
          m = g.add('media', { params: { src: 1 } });
        g.connect(m.id, g.output().id, 0);
        ed.sync();
        await I.loadFile(m.id, new File([await (await fetch('media/leaves.mp4')).blob()], 'a.mp4', { type: 'video/mp4' }));
        const v = I.media.get(m.id).el;
        m.params.vrate = 2;
        await W(700);
        out.rate = v.playbackRate;
        Object.assign(m.params, { vrate: 1, vin: 50, vout: 70 });
        await W(900);
        let lo = 99,
          hi = 0;
        for (let i = 0; i < 30; i++) {
          await W(60);
          lo = Math.min(lo, v.currentTime);
          hi = Math.max(hi, v.currentTime);
        }
        out.trim = lo > v.duration * 0.49 && hi < v.duration * 0.78;
        Object.assign(m.params, { vplay: false, vpos: 50 });
        await W(700);
        I.playVideos();
        out.held = v.paused && Math.abs(v.currentTime - v.duration * 0.6) < 0.1;
        for (const x of await P.allProjects()) await P.dropProject(x.id);
        return out;
      });
      ok(r.none === '0,true' && r.some > 5 && r.all, `looks can be searched (${r.some} match “glitch”)`);
      ok(!r.pics.length, 'every look has its picture' + (r.pics.length ? ': ' + r.pics.slice(0, 3).join(', ') : ''));
      ok(r.kept0 === 0 && r.kept1 === '1,true,true,true', `a project is kept once it is changed, with a picture (${r.kept0} / ${r.kept1})`);
      ok(r.opened, 'My projects opens it again as it was');
      ok(r.pasted && r.deleted, 'several nodes copy with the wires between them, and delete together without the Output');
      ok(
        r.rate === 2 && r.trim && r.held,
        `a clip can be sped up, trimmed and stepped through (${JSON.stringify([r.rate, r.trim, r.held])})`,
      );
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }
    if (!only || only === 'solid') {
      console.log('Cut & combine, falling objects, face tracking, particle code, live panel, second screen');
      const p = await page(b, url, { viewport: { width: 1100, height: 700 } });
      const r = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph,
          ed = f.editor,
          W = ms => new Promise(r => setTimeout(r, ms)),
          out = {},
          clear = () => [...g.nodes.keys()].forEach(k => g.remove(k)),
          st = n => f.runner.states.get(n.id);
        g.size = () => ({ W: 160, H: 90 });
        const real = f.runner.frame.bind(f.runner);
        // Cut & combine: a cube and a ball, so the volumes are known
        const vol = ms => {
          let v = 0;
          for (const m of ms)
            if (m)
              for (let i = 0; i < m.idx.length; i += 3) {
                const [a, b, c] = [0, 1, 2].map(k => m.pos.subarray(m.idx[i + k] * 3, m.idx[i + k] * 3 + 3));
                v += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
              }
          return Math.abs(v);
        };
        out.vol = [];
        for (const op of [0, 1, 2]) {
          clear();
          const n = g.add('g3bool', { params: { op } });
          g.connect(n.id, g.add('output', { x: 400 }).id, 0);
          ed.sync();
          real(0.02, new Set());
          out.vol.push(vol([...st(n).ma, ...st(n).mb]));
        }
        // falling: at rest on the floor, not through it, not inside each other
        clear();
        f.runner.frame = () => null;
        const n = g.add('g3fall', { params: { walls: true, room: 1.4 } });
        g.connect(n.id, g.add('output', { x: 400 }).id, 0);
        ed.sync();
        for (let i = 0; i < 260; i++) real(1 / 30, new Set());
        const L = st(n).L,
          floor = st(n).lo[1] - n.params.drop;
        out.n = L.length;
        out.low = Math.min(...L.map(b => b.p[1])) - floor;
        out.high = Math.max(...L.map(b => b.p[1])) - floor;
        out.speed = L.reduce((a, b) => a + Math.hypot(...b.v), 0) / L.length;
        let near = 9;
        for (const a of L)
          for (const b of L) if (a !== b) near = Math.min(near, Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1], a.p[2] - b.p[2]));
        out.near = near;
        n.params.jump = 1;
        for (let i = 0; i < 4; i++) real(1 / 30, new Set());
        out.jump = L.reduce((a, b) => a + b.v[1], 0) / L.length;
        // particle code: runs, keeps going through a mistake, and names the line
        clear();
        const c = g.add('popcode');
        g.connect(c.id, g.add('output', { x: 400 }).id, 0);
        ed.sync();
        const { shaderStatus } = await import('./js/packs/shader-code.js'),
          { POP_TEMPLATES } = await import('./js/packs/pop-code.js');
        out.code = [];
        for (const t of POP_TEMPLATES) {
          c.params.code = t.code;
          real(0.03, new Set());
          out.code.push(shaderStatus.get(c)?.ok);
        }
        c.params.code = 'void particle() {\n  vel += oops;\n}';
        real(0.03, new Set());
        const s = shaderStatus.get(c);
        out.bad = [s.ok, s.running, s.errors[0]?.line];
        // the face model loads, and an empty picture has no face
        clear();
        const fm = g.add('facemesh'),
          pl = g.add('media');
        g.connect(pl.id, fm.id, 0);
        g.connect(fm.id, g.add('output', { x: 400 }).id, 0);
        ed.sync();
        const t0 = Date.now();
        while (Date.now() - t0 < 30000 && !st(fm)?.faces && !st(fm)?.err) {
          real(0.03, new Set());
          await W(100);
        }
        out.face = [!st(fm)?.err, Array.isArray(st(fm)?.faces)];
        f.runner.frame = real;
        // the live panel: a slider sweeps the setting it is given, end to end
        clear();
        const bl = g.add('blur');
        g.connect(bl.id, g.add('output', { x: 400 }).id, 0);
        ed.sync();
        const menu = t => {
          document.querySelector('#project').click();
          [...document.querySelectorAll('#menu .menu-item')].find(x => x.textContent.includes(t)).click();
        };
        menu('Live panel');
        [...document.querySelectorAll('.pf-bar .chip')].find(x => x.textContent.includes('Slider')).click();
        const sel = document.querySelector('.is-slider select'),
          op = [...sel.options].find(o => o.value.startsWith(bl.id + '|'));
        sel.value = op.value;
        sel.dispatchEvent(new Event('change'));
        const kn = [...g.nodes.values()].find(x => x.type === 'knob'),
          { NODE_TYPES } = await import('./js/nodes.js'),
          key = op.value.split('|')[1],
          q = NODE_TYPES.blur.params.find(x => x.k === key),
          at = async v => {
            kn.params.value = v;
            await W(250);
            return f.runner.effective(bl, NODE_TYPES.blur)[key];
          };
        const pxk = q.unit === 'px' ? f.runner.pxK || 1 : 1;
        out.sweep = [Math.abs((await at(0)) / pxk - q.min) < 1e-3, Math.abs((await at(1)) / pxk - q.max) < 1e-3];
        document.querySelector('.pf-bar [aria-label="Close the panel"]').click();
        out.closed = document.querySelector('#perform').hidden;
        return out;
      });
      const [cut, joined, both] = r.vol,
        cube = 1.5 ** 3;
      ok(
        Math.abs(cut + both - cube) < 0.05 && both > 2 && joined > cube,
        `a ball cut out of a cube leaves the right amount (${r.vol.map(v => v.toFixed(2))})`,
      );
      ok(
        r.n === 28 && r.low > 0.15 && r.high < 1.6 && r.near > 0.3 && r.speed < 0.3,
        `objects fall, pile up and stay apart (${[r.low, r.high, r.near, r.speed].map(v => v.toFixed(2))})`,
      );
      ok(r.jump > 1, `a beat makes the pile jump (${r.jump.toFixed(1)})`);
      ok(
        r.code.every(Boolean) && !r.bad[0] && r.bad[1] && r.bad[2] === 2,
        `particle code runs, and a mistake is shown on its line (${JSON.stringify([r.code, r.bad])})`,
      );
      ok(r.face.every(Boolean), 'the face model loads and looks at the picture');
      ok(r.sweep.every(Boolean) && r.closed, 'a live panel slider sweeps the setting it is given from end to end');
      const [w] = await Promise.all([
        p.ctx.waitForEvent('page'),
        p.evaluate(() => {
          document.querySelector('#project').click();
          [...document.querySelectorAll('#menu .menu-item')].find(x => x.textContent.includes('Second screen')).click();
        }),
      ]);
      await p.waitForTimeout(800);
      ok(await w.evaluate(() => document.querySelector('canvas')?.width > 300), 'the picture opens on a second screen');
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }
    if (!only || only === 'record') {
      console.log('Recording');
      const p = await page(b, url, { viewport: { width: 1280, height: 800 } });
      const pick = await p.evaluate(async () => {
        const { pickVideoType } = await import('./js/delivery.js');
        return {
          safari: pickVideoType(t => t === 'video/mp4' || t.startsWith('video/mp4;codecs=avc1')),
          firefox: pickVideoType(t => t.startsWith('video/webm')),
          none: pickVideoType(() => false),
          here: pickVideoType(),
        };
      });
      ok(
        /^video\/mp4/.test(pick.safari) && /^video\/webm/.test(pick.firefox) && pick.none === null,
        'MP4 is preferred, WebM is the fallback',
      );
      await p.evaluate(() => (window.__flux.graph.cfg.height = 360));
      await p.click('#record');
      await p.waitForTimeout(1800);
      const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), p.click('#record')]);
      const name = dl.suggestedFilename(),
        file = await dl.path(),
        size = file ? fs.statSync(file).size : 0;
      const head = file ? fs.readFileSync(file).subarray(4, 8).toString('latin1') : '';
      ok(
        name.endsWith(pick.here.includes('mp4') ? '.mp4' : '.webm') && size > 1000 && (!name.endsWith('.mp4') || head === 'ftyp'),
        `a recording downloads as a real video file (${name}, ${Math.round(size / 1024)} KB)`,
      );
      // a song in the project is in the recording too, and comes back out of the finished file
      const heard = await p.evaluate(async () => {
        const f = window.__flux,
          I = f.runner.app.inputs,
          rate = 22050,
          n = rate * 4,
          b = new DataView(new ArrayBuffer(44 + n * 2)),
          w = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
        (w(0, 'RIFF'), b.setUint32(4, 36 + n * 2, true), w(8, 'WAVEfmt '), b.setUint32(16, 16, true), b.setUint16(20, 1, true));
        (b.setUint16(22, 1, true), b.setUint32(24, rate, true), b.setUint32(28, rate * 2, true), b.setUint16(32, 2, true));
        (b.setUint16(34, 16, true), w(36, 'data'), b.setUint32(40, n * 2, true));
        for (let i = 0; i < n; i++) b.setInt16(44 + i * 2, Math.sin((i / rate) * 440 * 6.2832) * 16000, true);
        const node = f.graph.add('audiofile', { x: 0, y: 400 });
        if (!node) return 'no audio file node';
        await I.loadSong(node.id, new File([b.buffer], 'tone.wav', { type: 'audio/wav' }));
        const keep = setInterval(() => I.songs.forEach(m => ((m.asked = performance.now()), I.playSongs(true))), 100);
        let blob;
        const mk = URL.createObjectURL;
        URL.createObjectURL = o => (o.type?.startsWith('video/') && (blob = o), mk.call(URL, o));
        document.querySelector('#record').click();
        await new Promise(r => setTimeout(r, 2200));
        document.querySelector('#record').click();
        for (let i = 0; i < 80 && !blob; i++) await new Promise(r => setTimeout(r, 100));
        URL.createObjectURL = mk;
        clearInterval(keep);
        f.graph.remove(node.id);
        I.dropSong(node.id);
        if (!blob) return 'no file';
        const ab = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await blob.arrayBuffer()).catch(e => String(e));
        if (typeof ab === 'string') return ab;
        return Math.max(...ab.getChannelData(0).filter((_, i) => i % 7 === 0));
      });
      ok(heard > 0.1, `a recording carries the sound that is playing (loudest ${typeof heard === 'number' ? heard.toFixed(2) : heard})`);
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
      // on a phone, the finished file goes to the share sheet (Save Video / Save Image puts it in Photos)
      const m = await page(b, url, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      await m.evaluate(() => {
        navigator.canShare = d => !!d?.files?.length;
        navigator.share = async d => (window.__sharedFile = d.files[0].name + ' ' + d.files[0].type);
      });
      await m.evaluate(() => document.querySelector('[data-tab=output]').click());
      await m.waitForTimeout(300);
      await m.click('#save');
      await m.waitForFunction(() => document.querySelector('#ready').open, null, { timeout: 15000 }).catch(() => {});
      const sheet = await m.evaluate(() => ({
        open: document.querySelector('#ready').open,
        title: document.querySelector('#ready-title').textContent,
      }));
      await m.click('#ready-share');
      await m.waitForTimeout(300);
      const shared = await m.evaluate(() => [window.__sharedFile, document.querySelector('#ready').open]);
      ok(
        sheet.open && /picture/.test(sheet.title) && /\.png image\/png$/.test(shared[0]) && !shared[1],
        'on a phone, the file goes to the share sheet to save to Photos',
      );
      ok(m.errs.length === 0, 'no console errors' + (m.errs.length ? ': ' + m.errs.slice(0, 3).join(' | ') : ''));
      await m.ctx.close();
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
      // In Build mode a tap picks a node out without covering half the map with its settings card; a double tap
      // opens the card, and closing it leaves the node picked out.
      await p.evaluate(() => document.querySelector('[data-tab=build]')?.click());
      await p.waitForTimeout(300);
      const tap = async (x, y) => {
        await touch('touchStart', [[x, y]]);
        await touch('touchEnd', []);
      };
      const card = () =>
        p.evaluate(() => {
          const i = document.querySelector('#inspector');
          return {
            shown: !!i && getComputedStyle(i).display !== 'none' && !!i.querySelector('.insp-head'),
            pb: document.body.classList.contains('pb'),
            sel: window.__flux.editor.sel,
          };
        });
      // The drag above can leave one node lying under another's port, so tap a header point
      // that really lands on its own node.
      v = await p.evaluate(
        pts =>
          pts.filter(([id, x, y]) => {
            const e = document.elementFromPoint(x, y);
            return e && !e.closest('.port') && +e.closest('.node')?.dataset.id === id;
          }),
        await visible(),
      );
      ok(v.length >= 1, 'a node header is clear to tap');
      [id, x, y] = v[0];
      await tap(x, y);
      await p.waitForTimeout(600);
      const c1 = await card();
      ok(c1.pb && c1.sel === id && !c1.shown, 'one tap selects a node without opening its settings card');
      // Each touch here waits for a slow software-GPU frame, so the four touches of a double tap are sent
      // together, stamped 120 ms apart as a finger would make them.
      const t0 = Date.now() / 1000,
        at = (type, pts, dt) =>
          cdp.send('Input.dispatchTouchEvent', {
            type,
            timestamp: t0 + dt,
            touchPoints: pts.map((q, i) => ({ x: q[0], y: q[1], id: i })),
          });
      await Promise.all([
        at('touchStart', [[x, y]], 0),
        at('touchEnd', [], 0.04),
        at('touchStart', [[x, y]], 0.16),
        at('touchEnd', [], 0.2),
      ]);
      await p.waitForTimeout(500);
      const c2 = await card();
      ok(c2.shown && c2.sel === id, 'a double tap opens its settings');
      await p.evaluate(() => document.querySelector('#inspector .insp-close')?.click());
      await p.waitForTimeout(200);
      const c3 = await card();
      ok(!c3.shown && c3.sel === id, 'closing the settings keeps the node selected');
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }
    if (!only || only === 'popwire') {
      // A particle node with nothing real on its particles port runs a built-in demo fountain, and
      // it is the same fountain in every node. Wire a picture into four of them and all four draw
      // the identical spray, with nothing on screen to say why. So: refuse the wire, and label any
      // node that is running on the stand-in.
      console.log('Particle ports take particles, and say so when they have none');
      const p = await page(b, url, { viewport: { width: 1200, height: 860 } });
      const r = await p.evaluate(async () => {
        const { NODE_LIST } = await import('./js/nodes.js');
        const g = window.__flux.graph;
        for (const id of [...g.nodes.keys()]) g.remove(id);
        const med = g.add('media', { x: 40, y: 40 }),
          lone = g.add('popcurl', { x: 300, y: 40 }),
          sys = g.add('popsystem', { x: 40, y: 320 }),
          fed = g.add('popcurl', { x: 300, y: 320 }),
          ren = g.add('poppoint', { x: 560, y: 320 }),
          bare = g.add('popcurl', { x: 560, y: 600 }),
          out = g.add('output', { x: 820, y: 180 });
        g.connect(sys.id, fed.id, 0);
        g.connect(fed.id, ren.id, 0);
        g.connect(ren.id, out.id, 0);
        g.connect(bare.id, ren.id, 1);
        g.viewId = out.id;
        window.__flux.editor.sync();
        const pops = NODE_LIST.filter(d => /^pop/.test(d.cat));
        return {
          refused: g.whyNot(med.id, lone.id, 0),
          // tap-to-connect (how phones wire) must give the same reason, not blame a loop
          tapSays: await (async () => {
            const e = window.__flux.editor;
            e.view.x = 0;
            e.view.y = 0;
            e.view.k = 0.6;
            e.applyView();
            e.arm(med);
            const rc = document.querySelector(`.node[data-id="${lone.id}"]`).getBoundingClientRect();
            e.finishArmed(rc.left + rc.width / 2, rc.top + 12);
            await new Promise(r => setTimeout(r, 50));
            return document.querySelector('#toast')?.textContent || '';
          })(),
          bridged: g.nodes.get(lone.inputs[0])?.type === 'popemittop' && g.nodes.get(lone.inputs[0]).inputs[0] === med.id,
          picOk: g.whyNot(med.id, ren.id, 1),
          popOk: g.whyNot(sys.id, fed.id, 0),
          bare: bare.id,
          fed: fed.id,
          // every port named "particles" is marked, and no mask or picture port is
          marked: pops.every(d => (d.inputNames || []).every((nm, i) => /^particles\b/.test(nm) === !!d.popIn?.includes(i))),
          pops: pops.length,
        };
      });
      ok(/takes particles/.test(r.refused || ''), 'a bare picture is not run as if it were particles');
      ok(
        /Picture emitter was added/.test(r.tapSays) && r.bridged,
        'tapping a picture onto a particle node puts a Picture emitter in between and says so',
      );
      ok(r.picOk === null, 'a picture still goes into a picture port');
      ok(r.popOk === null, 'particles still go into a particles port');
      ok(r.marked, `all ${r.pops} particle nodes know which of their ports take particles`);
      await p.waitForTimeout(2500);
      const badges = await p.evaluate(
        ids => ids.map(id => [...document.querySelector(`.node[data-id="${id}"]`).querySelectorAll('.badge')].map(b => b.textContent)),
        [r.bare, r.fed],
      );
      ok(
        badges[0].some(t => /demo particles/.test(t)),
        'a node with no emitter says it is showing demo particles',
      );
      ok(badges[1].length === 0, 'a node with real particles says nothing');
      // the same by dragging right onto Connect's particles port, then dropping it on a second node
      const spots = await p.evaluate(async () => {
        const g = window.__flux.graph,
          e = window.__flux.editor;
        for (const id of [...g.nodes.keys()]) g.remove(id);
        const med = g.add('media', { x: 40, y: 160 }),
          warp = g.add('displace', { x: 300, y: 160 }),
          con = g.add('popconnect', { x: 900, y: 160 }),
          pt = g.add('poppoint', { x: 900, y: 520 }),
          o = g.add('output', { x: 1200, y: 160 });
        g.connect(med.id, warp.id, 0);
        g.connect(con.id, o.id, 0);
        e.sync();
        e.view.x = e.view.y = 0;
        e.view.k = 0.6;
        e.applyView();
        await new Promise(r => setTimeout(r, 300));
        const mid = q => {
          const b = document.querySelector(q).getBoundingClientRect();
          return [b.left + b.width / 2, b.top + b.height / 2];
        };
        window.__ids = { med, warp, con, pt, o };
        return {
          from: mid(`.node[data-id="${warp.id}"] .port.out`),
          con: mid(`.node[data-id="${con.id}"] .port.in[data-slot="0"]`),
          pt: mid(`.node[data-id="${pt.id}"] .port.in[data-slot="0"]`),
        };
      });
      for (const to of [spots.con, spots.pt]) {
        await p.mouse.move(...spots.from);
        await p.mouse.down();
        await p.mouse.move(...to, { steps: 8 });
        await p.mouse.up();
        await p.waitForTimeout(200);
      }
      await p.waitForTimeout(2500);
      const drag = await p.evaluate(() => {
        const f = window.__flux,
          g = f.graph,
          e = f.editor,
          { med, warp, con, pt, o } = window.__ids,
          ems = [...g.nodes.values()].filter(n => n.type === 'popemittop'),
          em = ems[0];
        const { W, H } = g.size(),
          d = f.eng.snapshot(f.runner.res.get(o.id), W, H).data;
        let lit = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 60) lit++;
        const res = {
          one: ems.length === 1 && em.inputs[0] === warp.id && con.inputs[0] === em.id && pt.inputs[0] === em.id,
          lit: lit / (W * H),
          demo: [...document.querySelectorAll(`.node[data-id="${con.id}"] .badge`)].some(b => /demo/.test(b.textContent)),
        };
        // a picture made from the particles themselves would be a loop, and is still refused
        const bl = g.add('blur', {});
        g.connect(con.id, bl.id, 0);
        res.loop = g.canEmit(bl.id, con.id, 0);
        // the add menu: pull a picture out into empty space and choose a particle node
        e.addPort = 0;
        e.addNode('popcurl', { x: 300, y: 600 }, med);
        const curl = [...g.nodes.values()].find(n => n.type === 'popcurl'),
          up = g.nodes.get(curl.inputs[0]);
        res.menu = up?.type === 'popemittop' && up.inputs[0] === med.id;
        return res;
      });
      ok(drag.one, 'dragging an effect onto Connect wires it through one Picture emitter, used again for a second node');
      ok(drag.lit > 0.002 && !drag.demo, `and Connect draws from the picture, not the demo fountain (${drag.lit.toFixed(3)} lit)`);
      ok(!drag.loop, 'a picture made from the same particles is still refused');
      ok(drag.menu, 'choosing a particle node from the add menu does the same');
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }
    if (!only || only === 'wire') {
      // Two complaints with one cause: a cable that lands and changes nothing, and a cable that can
      // land nowhere while every port quietly fades out. Wiring into a port that is switched off now
      // switches it on and says so, and arming a cable with nowhere to go says why at once.
      console.log('Wiring says what it did, and why it could not');
      const p = await page(b, url, { viewport: { width: 1200, height: 860 } });
      const toast = () => document.querySelector('#toast')?.textContent || '';
      const r = await p.evaluate(async toastSrc => {
        const toast = new Function('return (' + toastSrc + ')()');
        const g = window.__flux.graph,
          e = window.__flux.editor;
        const reset = () => {
          for (const id of [...g.nodes.keys()]) g.remove(id);
        };
        const tapOnto = async (src, dst) => {
          e.view.x = 0;
          e.view.y = 0;
          e.view.k = 0.6;
          e.applyView();
          e.arm(src);
          const armed = toast();
          const rc = document.querySelector(`.node[data-id="${dst.id}"]`).getBoundingClientRect();
          e.finishArmed(rc.left + rc.width / 2, rc.top + 12);
          await new Promise(r => setTimeout(r, 50));
          return { armed, landed: toast() };
        };
        const out = {};

        // 1. a 3D shape into a generator's optional picture port: the port was ignored until now
        reset();
        const box = g.add('g3box', { x: 40, y: 40 }),
          flow = g.add('flow', { x: 420, y: 40 });
        e.sync();
        out.gen = { before: flow.params.gmode ?? 0, ...(await tapOnto(box, flow)), after: flow.params.gmode };

        // 2. the same into Footage's picture-behind port
        reset();
        const cir = g.add('g3circle', { x: 40, y: 40 }),
          med = g.add('media', { x: 420, y: 40 });
        e.sync();
        out.media = { before: med.params.fit ?? 0, ...(await tapOnto(cir, med)), after: med.params.fit };

        // 3. a mode the person chose themselves is left alone, and a plain effect port is untouched
        reset();
        const b2 = g.add('g3box', { x: 40, y: 40 }),
          f2 = g.add('flow', { x: 420, y: 40, params: { gmode: 6 } }),
          bl = g.add('blur', { x: 420, y: 320 });
        e.sync();
        g.connect(b2.id, f2.id, 0);
        g.connect(b2.id, bl.id, 0);
        out.kept = [e.wake(f2, 0), f2.params.gmode, e.wake(bl, 0)];

        // a picture dropped on a shape wraps onto it: through the shape's consumers, without looping when the
        // picture is itself made from the shape (the 5:49 screenshot), and reusing a Material already there
        const pos = (n, dx = 0) => {
          const q = document.querySelector(`.node[data-id="${n.id}"]`).getBoundingClientRect();
          return [q.left + q.width / 2 + dx, q.top + 12];
        };
        reset();
        const wb = g.add('g3box', { x: 420, y: 40 }),
          wf = g.add('flow', { x: 40, y: 320 }),
          wm = g.add('media', { x: 300, y: 320 }),
          wr = g.add('g3render', { x: 640, y: 40 });
        g.connect(wb.id, wf.id, 0);
        g.connect(wf.id, wm.id, 0);
        g.connect(wb.id, wr.id, 0);
        e.sync();
        const said = (await tapOnto(wm, wb)).landed;
        const mats = () => [...g.nodes.values()].filter(n => n.type === 'g3mat');
        const mt = mats()[0];
        for (let i = 0; i < 3; i++) window.__flux.runner.frame(1 / 30, new Set());
        const it = window.__flux.runner.res.get(wr.id) && window.__flux.runner.res.get(mt.id)?.geo?.items[0];
        out.wrap = {
          said,
          wired: mt?.inputs[0] === wb.id && mt?.inputs[1] === wm.id && wr.inputs[0] === mt.id,
          noLoop: wf.inputs[0] === wb.id && !g.reaches(wm.id, mt.id),
          printed: !!it?.mat?.tex,
          clear: [...g.nodes.values()].every(n => n === mt || Math.abs(n.x - mt.x) >= 190 || Math.abs(n.y - mt.y) >= 150),
        };
        // the same by dragging, a second picture: the Material that is there takes it
        const wt = g.add('truchet', { x: 40, y: 600 });
        e.sync();
        const [dx, dy] = pos(wb);
        e.drag = { type: 'link', src: wt, sig: false, moved: true };
        e.up({ pointerId: 1, clientX: dx, clientY: dy });
        out.wrap.reused = mats().length === 1 && mt.inputs[1] === wt.id;
        const ball = g.add('g3sphere', { x: 300, y: 600 });
        out.wrap.shapeRefused = !g.canWrap(ball.id, wb.id);

        // 4. the screenshot: two nodes feed a Merge 3D, then its own output is armed, so every port
        // on the canvas is itself or something upstream of it
        reset();
        const tru = g.add('truchet', { x: 420, y: 40 }),
          c3 = g.add('g3circle', { x: 40, y: 320 }),
          mer = g.add('g3merge', { x: 800, y: 180 });
        g.connect(tru.id, mer.id, 0);
        g.connect(c3.id, mer.id, 1);
        e.sync();
        e.arm(mer);
        out.deadEnd = { marks: e.markTargets(mer), said: toast() };
        e.disarm();
        e.arm(tru);
        out.liveEnd = { takers: e.markTargets(tru).takers, said: toast() };
        e.disarm();
        return out;
      }, toast.toString());
      ok(
        r.gen.before === 0 && r.gen.after === 3 && /Combine with picture/.test(r.gen.landed),
        `a 3D shape wired into a generator switches Combine with picture on and says so (${JSON.stringify(r.gen)})`,
      );
      ok(
        r.media.before === 0 && r.media.after === 1 && /Fit set to Show all/.test(r.media.landed),
        `wiring into Footage's picture-behind port gives it room and says where it shows (${JSON.stringify(r.media)})`,
      );
      ok(
        r.kept[0] === null && r.kept[1] === 6 && r.kept[2] === null,
        `a chosen mode and a plain port are left alone (${JSON.stringify(r.kept)})`,
      );
      ok(
        /wrapped/.test(r.wrap.said) && Object.values(r.wrap).every(Boolean),
        `a picture dropped on a shape is wrapped onto it, by tap or drag, with no loop (${JSON.stringify(r.wrap)})`,
      );
      ok(
        r.deadEnd.marks.takers === 0 && /loop/.test(r.deadEnd.said),
        `a cable with nowhere to land says why instead of fading every port out (${JSON.stringify(r.deadEnd)})`,
      );
      ok(
        r.liveEnd.takers > 0 && /tap the node/.test(r.liveEnd.said),
        `a cable that does have somewhere to go still says so (${JSON.stringify(r.liveEnd)})`,
      );
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }
    if (!only || only === 'picin') {
      // The Primitive, Mesh and Curve emitters had no input at all, so footage tapped onto one only got "That node
      // has no inputs". And Picture UV with nothing in its picture port did nothing you could see, while with a
      // picture it took the colours as they were, so a glowing cloud all but vanished: it looked broken either way.
      console.log('Particles take a picture: the emitters, Picture UV and Texture pieces');
      const p = await page(b, url, { viewport: { width: 900, height: 600 } });
      const r = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph,
          gl = f.runner.eng.gl;
        const { popStatus } = await import('./js/pops/core.js');
        const { Graph } = await import('./js/graph.js');
        g.cfg.height = 360;
        // a node's particles: how many, their average colour, and the average red left and right of the middle
        const read = id => {
          const s = f.runner.rts.get(id)?.pop;
          if (!s) return null;
          const fb = gl.createFramebuffer(),
            get = tex => {
              gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
              gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
              const a = new Float32Array(256 * s.rows * 4);
              gl.readPixels(0, 0, 256, s.rows, gl.RGBA, gl.FLOAT, a);
              return a;
            };
          const P = get(s.P),
            V = get(s.V),
            C = get(s.C);
          gl.deleteFramebuffer(fb);
          const alive = [];
          for (let i = 0; i < 256 * s.rows; i++) if (V[i * 4 + 3] > 0 && P[i * 4 + 3] < V[i * 4 + 3]) alive.push(i);
          const avg = (list, k) => list.reduce((t, i) => t + C[i * 4 + k], 0) / Math.max(1, list.length);
          const left = alive.filter(i => P[i * 4] < -0.25),
            right = alive.filter(i => P[i * 4] > 0.25);
          const r3 = v => +v.toFixed(3);
          return { n: alive.length, rgb: [0, 1, 2].map(k => r3(avg(alive, k))), left: r3(avg(left, 0)), right: r3(avg(right, 0)) };
        };
        const build = (chain, frames = 20) => {
          for (const id of [...g.nodes.keys()]) g.remove(id);
          f.runner.errors.clear();
          const ids = [];
          chain.forEach(([type, params, ins], i) => {
            const n = g.add(type, { x: i * 250, params: params || {} });
            ids.push(n.id);
            (ins || (i ? [i - 1] : [])).forEach((k, slot) => k != null && g.connect(ids[k], n.id, slot));
          });
          const out = g.add('output', { x: chain.length * 250 });
          g.connect(ids[ids.length - 1], out.id, 0);
          for (let i = 0; i < frames; i++) f.runner.frame(1 / 30, new Set());
          return ids;
        };
        const flat = hex => ['gradient', { c1: hex, c2: hex, c3: hex }, []];
        // a disc of particles that stay where they are born, facing the camera
        const disc = { shape: 3, scale: 1.5, speed: 0, spread: 0, outward: 0, rate: 6000, life: 10 };
        const res = {};
        let ids = build([flat('#ff0000'), ['popemitprim', { ...disc, picbright: 1 }, [0]]]);
        res.red = read(ids[1]);
        res.wired = ['popemitprim', 'popemitmesh', 'popemitcurve'].map(t => {
          const e = g.add(t, {});
          return g.whyNot(ids[0], e.id, 0);
        });
        ids = build([flat('#ff0000'), ['popemitprim', disc, [0]]]);
        res.redBright = read(ids[1]);
        ids = build([
          ['gradient', { kind: 0, angle: 0, c1: '#000000', c2: '#808080', c3: '#ffffff' }, []],
          ['popemitprim', { ...disc, picbright: 1 }, [0]],
        ]);
        res.ramp = read(ids[1]);
        ids = build([['popemitprim', disc, []]]);
        res.bare = read(ids[0]);
        ids = build([flat('#ff0000'), ['popemitmesh', { shape: 0, speed: 0, outward: 0, picbright: 1 }, [0]]]);
        res.mesh = read(ids[1]);
        ids = build([flat('#ff0000'), ['popemitcurve', { curve: 0, speed: 0, outward: 0, picbright: 1 }, [0]]]);
        res.curve = read(ids[1]);
        // What you see: a picture plugged into an emitter stays in view with its particles over it, on a tall phone
        // frame too, and particles plugged into Footage are drawn in front of the clip rather than hidden behind it
        const look = id => {
          const t = f.runner.res.get(id),
            d = f.eng.snapshot(t, t.w, t.h).data,
            n = d.length / 4;
          let red = 0,
            bright = 0;
          for (let i = 0; i < d.length; i += 4) {
            if (d[i] > 60 && d[i + 2] < 40) red++;
            if (d[i + 2] > 90) bright++;
          }
          return { red: red / n, bright: bright / n };
        };
        const was = g.cfg.aspect;
        g.cfg.aspect = '9:16';
        res.seen = {};
        for (const t of ['popemitprim', 'popemitmesh', 'popemitcurve']) {
          ids = build([flat('#ff0000'), [t, { piccol: 0 }, [0]]], 60);
          res.seen[t] = look(ids[1]);
        }
        ids = build([flat('#ff0000'), ['popemitprim', { piccol: 0 }, [0]], ['popbuoy', {}, [1]]], 60);
        res.seen.after = look(ids[2]);
        ids = build([flat('#000000'), ['popemitprim', {}, [0]]], 60);
        res.dark = look(ids[1]);
        ids = build(
          [
            ['popemitprim', {}, []],
            ['media', { scene: 2, fit: 0 }, [0]],
          ],
          60,
        );
        const over = look(ids[1]).bright;
        ids = build([['media', { scene: 2, fit: 0 }, []]], 5);
        res.front = [look(ids[0]).bright, over];
        g.cfg.aspect = was;
        // Picture UV with its port empty, after an emitter that has the red picture but keeps its own colour
        ids = build([flat('#ff0000'), ['popemitprim', { ...disc, piccol: 0 }, [0]], ['poptopuv', { bright: 1 }, [1]]]);
        res.uvOwn = read(ids[2]);
        res.uvOwnNote = popStatus.get(g.nodes.get(ids[2]))?.note || '';
        // and after an emitter with no picture at all: nothing to take colours from, and the node says so
        ids = build([
          ['popemitprim', disc, []],
          ['poptopuv', {}, [0]],
        ]);
        res.uvNone = read(ids[1]);
        res.uvNoneNote = popStatus.get(g.nodes.get(ids[1]))?.note || '';
        // Texture render cutting pieces with its port empty: from the particles' red picture, not the white sprite
        const pieces = own => {
          ids = build(
            [flat('#ff0000'), ['popemitprim', { ...disc, piccol: 0 }, [0]], ['poptexture', { mode: 1, size: 20, own, rx: 0, ry: 0 }, [1]]],
            12,
          );
          const px = f.runner.eng.readSmall(f.runner.res.get(ids[2]), 32, 18, {});
          let r = 0,
            b = 0;
          for (let i = 0; i < px.length; i += 4) {
            r += px[i];
            b += px[i + 2];
          }
          return { r, b, note: popStatus.get(g.nodes.get(ids[2]))?.note || '' };
        };
        res.texOwn = pieces(true);
        res.texSprite = pieces(false);
        // a project saved before these changes opens as it was: no borrowed picture, colours as they were
        const old = Graph.from({
          v: 6,
          nodes: [
            { id: 1, type: 'poptopuv', params: {} },
            { id: 2, type: 'poptexture', params: { mode: 1 } },
            { id: 3, type: 'popemitprim', params: {}, inputs: [] },
          ],
        });
        const now = Graph.from(JSON.parse(JSON.stringify(old.toJSON())));
        const pp = gr => [1, 2].map(id => gr.nodes.get(id).params);
        res.old = {
          uv: [pp(old)[0].own, pp(old)[0].bright],
          tex: pp(old)[1].own,
          kept: [pp(now)[0].own, pp(now)[0].bright, pp(now)[1].own],
          ports: old.nodes.get(3).inputs.length,
        };
        res.fresh = [g.add('poptopuv', {}).params.own, g.add('poptexture', {}).params.own];
        return res;
      });
      ok(
        r.wired.every(w => w === null),
        'a picture can be plugged into the Primitive, Mesh and Curve emitters' + (r.wired.some(Boolean) ? `: ${r.wired}` : ''),
      );
      ok(
        r.red?.n > 200 && r.red.rgb[0] > 0.95 && r.red.rgb[1] < 0.05 && r.red.rgb[2] < 0.05,
        `particles born on a red picture are red (${r.red?.n} of them, colour ${r.red?.rgb})`,
      );
      ok(r.redBright?.rgb[0] > 1.7, `and brightened by default, so a glowing cloud stays visible (red ${r.redBright?.rgb[0]})`);
      ok(
        r.ramp?.right - r.ramp?.left > 0.3,
        `each takes the colour under the spot where it is born: dark on the left of a dark-to-light picture (${r.ramp?.left}), light on the right (${r.ramp?.right})`,
      );
      ok(
        Math.abs(r.bare?.rgb[0] - 0x7f / 255) < 0.02 && Math.abs(r.bare?.rgb[2] - 1) < 0.02,
        `with nothing plugged in an emitter keeps its own colour (${r.bare?.rgb})`,
      );
      ok(r.mesh?.rgb[0] > 0.95 && r.mesh.rgb[2] < 0.05, `the Mesh emitter takes the picture's colour (${r.mesh?.rgb})`);
      ok(r.curve?.rgb[0] > 0.95 && r.curve.rgb[2] < 0.05, `the Curve emitter takes the picture's colour (${r.curve?.rgb})`);
      ok(
        r.uvOwn?.rgb[0] > 0.95 && r.uvOwn.rgb[2] < 0.05 && !r.uvOwnNote,
        `Picture UV with its port empty uses the picture the particles came from (${r.uvOwn?.rgb})`,
      );
      ok(
        Math.abs(r.uvNone?.rgb[0] - 0x7f / 255) < 0.02 && r.uvNoneNote === 'nopic',
        `with no picture anywhere it leaves the colours alone and says so on the node (${r.uvNone?.rgb}, note "${r.uvNoneNote}")`,
      );
      ok(
        r.texOwn.r > 2 * r.texOwn.b + 500 && !r.texOwn.note,
        `Texture render cuts its pieces from the particles' picture when its port is empty (red ${r.texOwn.r}, blue ${r.texOwn.b})`,
      );
      ok(
        r.texSprite.b > 0.5 * r.texSprite.r && r.texSprite.note === 'nopic',
        `with that turned off it uses the sprite, as before, and says there is no picture (red ${r.texSprite.r}, blue ${r.texSprite.b})`,
      );
      ok(
        r.old.uv[0] === false && r.old.uv[1] === 1 && r.old.tex === false,
        'a project saved before opens with Picture UV and Texture as they were',
      );
      ok(
        r.old.kept.join() === 'false,1,false' && r.fresh.join() === 'true,true',
        'and saves that way again, while new nodes get the new behaviour',
      );
      ok(
        Object.values(r.seen || {}).length === 4 && Object.values(r.seen).every(s => s.red > 0.2 && s.bright > 0.02),
        `a picture plugged into an emitter stays in view with the particles clearly over it (${JSON.stringify(r.seen)})`,
      );
      ok(r.dark?.bright > 0.02, `particles born on a dark part of the picture can still be seen (${r.dark?.bright.toFixed(3)})`);
      ok(r.front?.[1] > r.front?.[0] + 0.03, `particles plugged into Footage fly in front of the clip (${r.front})`);
      ok(r.old.ports === 1, 'an old Primitive emitter gets the new picture port, empty');
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }

    if (!only || only === 'video') {
      // A phone will not always start a loaded video by itself. iOS refuses in Low Power Mode, and
      // both iOS and Android refuse once reading the file has carried us past the tap that opened the
      // picker. The clip then sits on its first frame for ever and the app looks broken. A tap has to
      // get it going, and the app has to say so. This models that refusal exactly: play() is rejected
      // until the page has been touched.
      console.log('A video the browser will not autoplay');
      const p = await page(b, url, {
        viewport: { width: 900, height: 600 },
        init: () => {
          window.__lowPower = true;
          const wake = () => {
            window.__lowPower = false;
          };
          addEventListener('pointerdown', wake, { capture: true });
          addEventListener('touchend', wake, { capture: true });
          const real = HTMLMediaElement.prototype.play;
          HTMLMediaElement.prototype.play = function () {
            if (window.__lowPower) return Promise.reject(new DOMException('low power', 'NotAllowedError'));
            return real.call(this);
          };
          // The other half of what a phone does: no frame is decoded until something asks to play,
          // so loadeddata and canplay never arrive on their own. A loader that waits for either one
          // waits for ever and then blames the file. loadedmetadata still fires, and carries the
          // frame size, which is all the renderer needs to get going.
          const add = EventTarget.prototype.addEventListener;
          EventTarget.prototype.addEventListener = function (t, f, o) {
            if (this instanceof HTMLVideoElement && (t === 'loadeddata' || t === 'canplay') && window.__lowPower)
              return add.call(
                this,
                t,
                e => {
                  if (!window.__lowPower) f(e);
                },
                o,
              );
            return add.call(this, t, f, o);
          };
        },
      });
      // two seconds of flat colour, 16x16 VP8: small enough to keep here, long enough to see run
      const webm =
        'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAJvEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHYTbuMU6uEElTDZ1OsggEeTbuMU6uEHFO7a1OsggJZ7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsirXsYMPQkBNgI1MYXZmNjAuMTYuMTAwV0GNTGF2ZjYwLjE2LjEwMESJiECfQAAAAAAAFlSua8GuAQAAAAAAADjXgQFzxYgeAFd2fkpkBpyBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhB3NZQDgibCBELqBEJqBAhJUw2f8c3OgY8CAZ8iaRaOHRU5DT0RFUkSHjUxhdmY2MC4xNi4xMDBzc9ZjwItjxYgeAFd2fkpkBmfIoUWjh0VOQ09ERVJEh5RMYXZjNjAuMzEuMTAyIGxpYnZweGfIoUWjiERVUkFUSU9ORIeTMDA6MDA6MDIuMDAwMDAwMDAwAB9DtnVAtOeBAKO9gQAAgPACAJ0BKhAAEAAARwiFhYiZhIgCAgJ1qgP4A/oCDU3uAP79bvP/5G/j50b/yOP//Eqe44nj//xGgKOkgQH0ALEBAA4R2AAYADA/9AwA7wD+1JgwCXwkp/iZnMInMTAAo6SBA+gAsQEADhHYABgAMD/0DADvAP7UmDAJfCSn+JmcwicxMACjpIEF3ACxAQAOEdgAGAAwP/QMAO8A/tSYMAl8JKf4mZzCJzEwABxTu2uRu4+zgQC3iveBAfGCAZ/wgQM=';
      const mid = await p.evaluate(() => {
        const g = window.__flux.graph;
        for (const id of [...g.nodes.keys()]) g.remove(id);
        const m = g.add('media', { x: 200, y: 60 }),
          o = g.add('output', { x: 560, y: 60 });
        g.connect(m.id, o.id, 0);
        g.viewId = o.id;
        window.__flux.editor.sync();
        window.__flux.editor.openSettings(m.id);
        return m.id;
      });
      const [fc] = await Promise.all([
        p.waitForEvent('filechooser'),
        // click() on the element, not p.click(), so the test's own pointer does not count as the tap
        p.evaluate(() => document.querySelector('button[data-action="load"]').click()),
      ]);
      await fc.setFiles({ name: 'clip.webm', mimeType: 'video/webm', buffer: Buffer.from(webm, 'base64') });
      const state = () =>
        p.evaluate(id => {
          const m = window.__flux.inputs.media.get(id);
          return m && m.kind === 'video' ? { paused: m.el.paused, ct: m.el.currentTime } : null;
        }, mid);
      await p.waitForFunction(id => window.__flux.inputs.media.has(id), mid, { timeout: 30000 }).catch(() => {});
      await p.waitForTimeout(1200);
      const held = await state();
      ok(!!held, 'the clip loads at all, on a phone that decodes nothing until asked to play');
      ok(held && held.paused, 'a video the browser refuses to autoplay is left paused, not pretended to be playing');
      const told = await p.evaluate(() =>
        [...document.querySelectorAll('div,p,span')].some(e => /Tap the screen to start it/.test(e.textContent || '')),
      );
      ok(told, 'the app says a tap is needed instead of claiming it loaded fine');
      await p.mouse.click(450, 200);
      await p.waitForTimeout(1500);
      const run = await state();
      ok(run && !run.paused, 'one tap anywhere starts it');
      ok(run && run.ct > 0, `and it keeps running (clock at ${run ? run.ct.toFixed(2) : '?'}s)`);
      // Choosing "The video's own sound" on Sound spots used to change nothing: listening only started from a
      // separate button, so the node sat silent beside a playing bird video and looked broken. The menu choice
      // alone has to start it.
      const ss = await p.evaluate(() => {
        const g = window.__flux.graph,
          n = g.add('soundspots', { x: 200, y: 260 });
        window.__flux.editor.sync();
        window.__flux.editor.openSettings(n.id);
        return n.id;
      });
      await p
        .locator('select', { has: p.locator('option', { hasText: 'The video’s own sound' }) })
        .first()
        .selectOption({ label: 'The video’s own sound' });
      await p.waitForFunction(() => window.__flux.inputs.footOn, null, { timeout: 5000 }).catch(() => {});
      const heard = await p.evaluate(
        ([id, mid]) => ({
          on: !!window.__flux.inputs.footOn,
          unmuted: window.__flux.inputs.media.get(mid)?.el.muted === false,
          src: window.__flux.graph.nodes.get(id).params.src,
        }),
        [ss, mid],
      );
      ok(heard.on && heard.unmuted && heard.src === 3, 'choosing The video’s own sound from the menu starts listening, no extra button');
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }

    if (!only || only === 'soundspots') {
      // Sound spots is blob tracking for sound: every sound it hears is found, boxed, numbered and followed while it
      // lasts, several at once. Fed known tones, it has to hear the right pitch, give two notes sounding together a
      // target each, keep one target for a held note rather than one per frame, and read a video's soundtrack from
      // the file itself (which a phone allows when it will not let the page listen to a playing video).
      console.log('Sound spots: blob tracking for sound');
      const p = await page(b, url, { viewport: { width: 1280, height: 800 } });
      // round what is bright in the picture: a box fits each bright thing, a glow is not one, and a bang brings more out
      const br = await p.evaluate(async () => {
        const S = await import('./js/packs/sound-spots.js'),
          w = 120,
          h = 216,
          L = new Float32Array(w * h);
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            L[y * w + x] = 0.45 * Math.exp(-(((x - 60) / 50) ** 2) - ((y - 110) / 60) ** 2);
            if (x >= 20 && x < 26 && y >= 150 && y < 170) L[y * w + x] = 1;
            if (x >= 80 && x < 90 && y >= 40 && y < 44) L[y * w + x] = 0.9;
          }
        const f = S.brightPatches(L, w, h, 0.45),
          px = new Uint8Array(w * h * 4);
        for (let k = 0; k < 9; k++)
          for (let y = 0; y < 5; y++)
            for (let x = 0; x < 5; x++) px.fill(255, ((20 + k * 20 + y) * w + 30 + x) * 4, ((20 + k * 20 + y) * w + 31 + x) * 4);
        const P = { land: 3, thr: 0.12, gain: 1, linger: 1, bright: 0.45, max: 30, hear: 1 },
          c = { ins: [{ tex: 1 }], out: { w, h }, eng: { readSmallLater: (a, b, d, hold) => ((hold.fresh = true), px) } },
          s = {},
          shown = () => s.bright.list.filter(q => q.a > 0.5).length;
        for (let i = 0; i < 6; i++) S.stepBright(s, c, P, { loud: 0.9 }, i / 30);
        const loud = shown();
        for (let i = 6; i < 60; i++) S.stepBright(s, c, P, { loud: 0 }, i / 30);
        return { f: f.map(q => [q.x0 * w, q.x1 * w, (1 - q.y1) * h, (1 - q.y0) * h].map(Math.round)), loud, quiet: shown() };
      });
      ok(
        JSON.stringify(br.f) === '[[19,27,149,171],[79,91,39,45]]',
        `a box fits each bright thing in the picture, and a soft glow gets none (${JSON.stringify(br.f)})`,
      );
      ok(br.loud === 9 && br.quiet === 0, `a bang brings the boxes out, and they go as it dies away (${br.loud} then ${br.quiet})`);
      const r = await p.evaluate(async () => {
        const I = await import('./js/inputs.js'),
          S = await import('./js/packs/sound-spots.js');
        const rate = 32000,
          tone = (hzs, secs) => {
            const pcm = new Float32Array(Math.round(rate * secs));
            for (let i = 0; i < pcm.length; i++) for (const [hz, amp] of hzs) pcm[i] += amp * Math.sin((2 * Math.PI * hz * i) / rate);
            return pcm;
          };
        const frame = (pcm, at) => {
          const a = { f: new Uint8Array(512), td: new Uint8Array(1024), rms: 0, binHz: rate / 1024 };
          for (let k = 0; k < 8; k++) I.spectrumOf(pcm, Math.round((at - (7 - k) / 60) * rate), a);
          return a;
        };
        const P = { gain: 1.5, lo: 1500, hi: 9000, thr: 0.12, busy: 1, follow: 0.7, voices: 3, pitchy: 0.8, jump: 1 };
        Object.assign(P, { size: 0.7, linger: 1.4, max: 10, cluster: 0 });
        // one tone: the pitch it reports
        const one = frame(tone([[4000, 0.3]], 1), 0.5),
          heard = S.listen(one, P.lo, P.hi);
        // two tones together, and a tone with its own overtone
        const two = S.peaksOf(
            frame(
              tone(
                [
                  [3000, 0.3],
                  [6500, 0.2],
                ],
                1,
              ),
              0.5,
            ),
            S.listen(one, P.lo, P.hi),
            new Float32Array(512),
            3,
            1.5,
          ),
          over = S.peaksOf(
            frame(
              tone(
                [
                  [3000, 0.3],
                  [6000, 0.08],
                ],
                1,
              ),
              0.5,
            ),
            S.listen(one, P.lo, P.hi),
            new Float32Array(512),
            3,
            1.5,
          );
        // half a second of silence, then two notes held together for a second: tracked as two targets throughout
        const song = new Float32Array(rate * 1.5);
        song.set(
          tone(
            [
              [3000, 0.3],
              [6500, 0.2],
            ],
            1,
          ),
          rate * 0.5,
        );
        const run = voices => {
          const s = {},
            Q = { ...P, voices };
          let most = 0,
            made = 0;
          for (let t = 0.2; t < 1.5; t += 1 / 30) {
            const a = frame(song, t);
            S.stepSpots(s, Q, S.listen(a, Q.lo, Q.hi), t, a);
            most = Math.max(most, s.spots.filter(sp => t - sp.heard < 0.1).length);
            made = s.n || 0;
          }
          return { most, made, pitches: s.spots.map(sp => Math.round(sp.hz)) };
        };
        // the soundtrack, decoded from the file: a short WAV with a 4 kHz tone
        const wav = (() => {
          const pcm = tone([[4000, 0.3]], 0.5),
            buf = new ArrayBuffer(44 + pcm.length * 2),
            v = new DataView(buf),
            w = (o, s) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
          w(0, 'RIFF');
          v.setUint32(4, 36 + pcm.length * 2, true);
          w(8, 'WAVEfmt ');
          v.setUint32(16, 16, true);
          v.setUint16(20, 1, true);
          v.setUint16(22, 1, true);
          v.setUint32(24, rate, true);
          v.setUint32(28, rate * 2, true);
          v.setUint16(32, 2, true);
          v.setUint16(34, 16, true);
          w(36, 'data');
          v.setUint32(40, pcm.length * 2, true);
          pcm.forEach((x, i) => v.setInt16(44 + i * 2, x * 32767, true));
          return new File([buf], 'tone.wav', { type: 'audio/wav' });
        })();
        const inp = window.__flux.inputs,
          m = { kind: 'video', file: wav, el: { paused: false, currentTime: 0.25 } };
        inp.readTrack(m);
        for (let i = 0; i < 50 && m.trackState !== 'ok' && m.trackState !== 'failed'; i++) await new Promise(res => setTimeout(res, 100));
        return {
          hz: heard.hz,
          two: two.map(k => Math.round(k.hz)),
          over: over.map(k => Math.round(k.hz)),
          many: run(3),
          single: run(1),
          track: m.trackState,
          fileHz: m.track ? S.listen(frame(m.track.pcm, 0.25), P.lo, P.hi).hz : 0,
        };
      });
      ok(Math.abs(r.hz - 4000) < 120, `a 4 kHz tone is heard as ${Math.round(r.hz)} Hz`);
      ok(
        r.two.length === 2 && r.two.some(h => Math.abs(h - 3000) < 80) && r.two.some(h => Math.abs(h - 6500) < 80),
        `two notes at once are found as two sounds (${r.two.join(', ')} Hz)`,
      );
      ok(r.over.length === 1, `a note's own overtone is not a second sound (${r.over.join(', ')} Hz)`);
      ok(r.many.most === 2, `two notes held together are followed as two targets at once (${r.many.most} live)`);
      ok(r.many.made <= 4, `a held note keeps its target instead of a new one every frame (${r.many.made} made in a second)`);
      ok(r.single.most === 1, 'with Sounds followed at once set to 1 it follows one sound, as before');
      ok(
        r.track === 'ok' && Math.abs(r.fileHz - 4000) < 120,
        `a video’s soundtrack is read from the file (${r.track}, ${Math.round(r.fileHz)} Hz)`,
      );
      // the song builds its own shape: a phrase sung twice lands on itself, a higher note sits higher, the boxes are on
      // the web, one like it from before is boxed again with the seconds since, and points that fade are let go of
      const song = await p.evaluate(async () => {
        const I = await import('./js/inputs.js'),
          S = await import('./js/packs/sound-spots.js'),
          G = await import('./js/graph.js');
        const def = S.SOUND_SPOT_NODES.find(d => d.type === 'soundspots'),
          P = Object.fromEntries(def.params.filter(q => q.k).map(q => [q.k, q.v])),
          rate = 32000,
          pcm = new Float32Array(rate * 16);
        // low note, high note, a second apart, over and over for eight seconds, then silence
        for (let i = 0; i < rate * 8; i++) {
          const t = i / rate,
            on = t % 1 < 0.35;
          if (on) pcm[i] = 0.3 * Math.sin((2 * Math.PI * (Math.floor(t) % 2 ? 6000 : 3000) * i) / rate);
        }
        const s = {},
          a = { f: new Uint8Array(512), td: new Uint8Array(1024), rms: 0, binHz: rate / 1024 },
          cv = document.createElement('canvas');
        cv.width = cv.height = 200;
        const x = cv.getContext('2d', { willReadFrequently: true });
        let onWeb = true,
          again = 0,
          mid = null,
          lit = 0;
        for (let t = 0.1; t < 15.9; t += 1 / 30) {
          I.spectrumOf(pcm, Math.round(t * rate), a);
          const snd = S.listen(a, P.lo, P.hi);
          S.stepSong(s, P, a, snd, t);
          S.stepSpots(s, P, snd, t, a);
          S.stepCamera(s, P, t);
          S.drawSpots(x, 200, 200, s, P, t, a, snd, 'file', '');
          for (const sp of s.spots) {
            if (!sp.pt) onWeb = false;
            if (sp.gap > 1.5) again++;
          }
          if (!mid && t > 7) {
            const lo = s.song.pts.filter(q => Math.abs(q.hz - 3000) < 150),
              hi = s.song.pts.filter(q => Math.abs(q.hz - 6000) < 150);
            mid = {
              lo: lo.length,
              hi: hi.length,
              all: s.song.pts.length,
              up: Math.min(...hi.map(q => q.raw[1])) > Math.max(...lo.map(q => q.raw[1])),
            };
            const d = x.getImageData(0, 0, 200, 200).data;
            for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 40) lit++;
          }
        }
        const at = v => [...G.Graph.from({ v, nodes: [{ id: 1, type: 'soundspots', params: {} }], wires: [] }).nodes.values()][0].params;
        const v8 = at(8),
          v9 = at(9);
        return {
          onWeb,
          again,
          mid,
          lit,
          left: s.song.pts.length,
          v8: [v8.land, v8.song, v8.agecol, v8.max],
          v9: [v9.land, v9.song, v9.agecol, v9.max],
        };
      });
      ok(
        song.mid && song.mid.lo > 5 && song.mid.hi > 5 && song.mid.up,
        `the song makes a web of points, high notes above low (${JSON.stringify(song.mid)})`,
      );
      ok(song.onWeb && song.lit > 100, `every box sits on that web, and it is drawn (${song.lit} lit)`);
      ok(song.again > 0, 'a sound heard before is boxed again with the seconds since');
      ok(song.left === 0, 'points that have faded are let go of');
      ok(
        song.v8.join() === '1,0,false,10' && song.v9.join() === '2,0.6,true,30',
        `a project saved before opens as it was made (${song.v8.join()} / ${song.v9.join()})`,
      );
      // each kind of sound is told apart, and what lies far under the song is left out
      const ear = await p.evaluate(async () => {
        const I = await import('./js/inputs.js'),
          S = await import('./js/packs/sound-spots.js');
        const def = S.SOUND_SPOT_NODES.find(d => d.type === 'soundspots'),
          P = Object.fromEntries(def.params.filter(q => q.k).map(q => [q.k, q.v])),
          rate = 32000;
        let seed = 1;
        const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
        // half a second of silence, then the sound
        const hear = (make, dur = 0.8) => {
          const pcm = new Float32Array(rate * 2),
            s = {},
            a = { f: new Uint8Array(512), td: new Uint8Array(1024), rms: 0, binHz: rate / 1024 },
            got = {};
          for (let i = 0; i < rate * dur; i++) pcm[i + rate / 2] = make(i / rate);
          for (let t = 0.1; t < 0.5 + dur; t += 1 / 30) {
            I.spectrumOf(pcm, Math.round(t * rate), a);
            const snd = S.listen(a, P.lo, P.hi);
            S.stepSong(s, P, a, snd, t);
            S.stepSpots(s, P, snd, t, a);
            if (t > 0.8 && s.ear.open) got[s.ear.kind] = (got[s.ear.kind] || 0) + 1;
          }
          const most = Object.entries(got).sort((x, y) => y[1] - x[1])[0];
          return { kind: most ? +most[0] : -1, pts: s.song.pts.length, low: s.song.pts.filter(q => q.hz < 3000).length };
        };
        let ph = 0,
          b1 = 0,
          b2 = 0;
        const buzz = () => {
          // noise through a resonance at 5 kHz
          const y = 0.06 * rnd() + 1.0 * b1 - 0.82 * b2;
          b2 = b1;
          b1 = y;
          return y;
        };
        const trill = t => {
          const f = 6000 - 2700 * ((t % 0.09) / 0.09);
          ph += (2 * Math.PI * f) / rate;
          return 0.3 * Math.sin(ph);
        };
        const tone = (f, g) => t => g * Math.sin(2 * Math.PI * f * t);
        return {
          names: [S.WHISTLE, S.BUZZ, S.TRILL],
          whistle: hear(tone(4700, 0.3)),
          buzz: hear(buzz),
          trill: hear(trill),
          far: hear(t => tone(5000, 0.3)(t) + tone(2200, 0.003)(t)),
        };
      });
      ok(
        ear.whistle.kind === ear.names[0] && ear.buzz.kind === ear.names[1] && ear.trill.kind === ear.names[2],
        `a whistle, a buzz and a trill are told apart (${ear.whistle.kind}, ${ear.buzz.kind}, ${ear.trill.kind})`,
      );
      ok(ear.buzz.pts > ear.whistle.pts * 1.5, `a buzz knits a denser web than a whistle (${ear.buzz.pts} points to ${ear.whistle.pts})`);
      ok(ear.far.pts > 5 && ear.far.low === 0, `a sound far under the song is left out (${ear.far.low} of ${ear.far.pts})`);
      // the node itself: renders, says why when it hears nothing, and older projects keep the bare spots
      const seen = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph;
        for (const id of [...g.nodes.keys()]) g.remove(id);
        const n = g.add('soundspots', { x: 200, y: 60 }),
          o = g.add('output', { x: 560, y: 60 });
        g.connect(n.id, o.id, 0);
        g.viewId = o.id;
        f.editor.sync();
        await new Promise(res => setTimeout(res, 2500));
        const px = f.runner.eng.readSmall(f.runner.res.get(n.id), 64, 36, {});
        let lit = 0;
        for (let i = 0; i < px.length; i += 4) lit += px[i] + px[i + 1] + px[i + 2] > 60 ? 1 : 0;
        const old = g.constructor.from({ v: 5, nodes: [{ id: 1, type: 'soundspots', params: { src: 0 } }], wires: [] }),
          op = [...old.nodes.values()][0].params;
        const why = f.inputs.audioFrame('foot', 1).why;
        return { lit, old: { boxes: op.boxes, voices: op.voices, hud: op.hud, web: op.web, land: op.land }, why };
      });
      ok(seen.lit > 10, `it draws targets on the demo bird song (${seen.lit} lit cells)`);
      ok(seen.why === 'novideo', `with no video loaded it says so (${seen.why})`);
      ok(
        seen.old.boxes === 0 && seen.old.voices === 1 && seen.old.hud === false && seen.old.web === 0 && seen.old.land === 0,
        'a project saved before keeps its bare spots',
      );
      // a picture plugged in becomes a web of the points along its edges, and the sounds' targets land on it
      const web = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph;
        for (const id of [...g.nodes.keys()]) g.remove(id);
        g.cfg.aspect = '9:16';
        g.cfg.height = 360;
        // a dark round body on a pale sky, above the middle
        const cv = document.createElement('canvas');
        cv.width = 360;
        cv.height = 640;
        const x = cv.getContext('2d');
        x.fillStyle = '#f4f4f0';
        x.fillRect(0, 0, 360, 640);
        x.fillStyle = '#3a2a20';
        x.beginPath();
        x.ellipse(180, 256, 90, 115, 0, 0, Math.PI * 2);
        x.fill();
        const img = new Image();
        img.src = cv.toDataURL();
        await img.decode();
        const m = g.add('media', { params: { src: 1 } });
        f.inputs.media.set(m.id, { el: img, kind: 'image', name: 'bird.png' });
        const ss = g.add('soundspots', { params: { src: 0, turn3d: 0, land: 1, web: 1 } }),
          o = g.add('output');
        g.connect(m.id, ss.id, 0);
        g.connect(ss.id, o.id, 0);
        g.viewId = ss.id;
        // how far off the outline a point is, as a share of the radius
        const off = q => Math.abs(Math.hypot((q.x - 0.5) / 0.25, (q.y - 0.4) / (115 / 640)) - 1),
          made = new Map();
        // a whole phrase of the demo bird song, noting where every target was while it lasted
        for (let i = 0; i < 230; i++) {
          g.previewCap = null;
          f.runner.frame(1 / 30, new Set([ss.id]));
          for (const sp of f.runner.states.get(ss.id).spots)
            made.set(sp.seed, sp.fid != null ? Math.max(made.get(sp.seed) || 0, off(sp)) : -1);
        }
        const s = f.runner.states.get(ss.id),
          pts = s.featList || [],
          landed = [...made.values()].filter(v => v >= 0),
          px = f.runner.eng.readSmall(f.runner.res.get(ss.id), 90, 160, {});
        let lit = 0;
        for (let i = 0; i < px.length; i += 4) lit += px[i] + px[i + 1] + px[i + 2] > 90 ? 1 : 0;
        f.inputs.media.delete(m.id);
        return {
          n: pts.length,
          worst: +Math.max(...pts.map(off)).toFixed(3),
          meanY: +(pts.reduce((a, q) => a + q.y, 0) / Math.max(1, pts.length)).toFixed(3),
          spots: made.size,
          landed: landed.length,
          landedOff: +Math.max(0, ...landed).toFixed(3),
          lit,
        };
      });
      ok(
        web.n > 20 && web.worst < 0.2 && Math.abs(web.meanY - 0.4) < 0.05,
        `a picture plugged in is read as the points along its outline (${JSON.stringify(web)})`,
      );
      ok(
        web.landed > 0 && web.landed === web.spots && web.landedOff < 0.25,
        `each sound's target lands on the picture (${web.landed} of ${web.spots})`,
      );
      ok(web.lit > 150, `the picture is drawn as a glowing web (${web.lit} lit cells)`);
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }

    if (!only || only === 'democlip') {
      // The leaves scene is filmed, not drawn: a short clip that ships with the app. It has to arrive, play and
      // move, stop decoding when nothing shows it, and on a phone that will not start it, say so and start on a tap.
      console.log('A filmed demo scene');
      const file = fs.readFileSync(path.join(ROOT, 'media', 'leaves.mp4'));
      ok(file.length < 3 * 1024 * 1024, `the clip is small (${(file.length / 1048576).toFixed(1)} MB)`);
      // nothing about the phone it was filmed on: no sound track, no location, no maker's notes
      ok(!/soun|©xyz|com\.apple|iPhone/.test(file.toString('latin1')), 'the clip carries no sound, location or phone details');
      const setUp = pg =>
        pg.evaluate(async () => {
          const f = window.__flux,
            g = f.graph;
          for (const id of [...g.nodes.keys()]) g.remove(id);
          const m = g.add('media', { x: 200, y: 60 }),
            o = g.add('output', { x: 560, y: 60 });
          m.params.scene = 4;
          g.connect(m.id, o.id, 0);
          g.viewId = o.id;
          f.editor.sync();
          window.__clipNode = m.id;
          window.__clip = (await import('/js/demo.js')).demoClip(4);
        });
      // the picture the Footage node puts out: how bright on average, its brightest spot, how green, and the pixels
      const look = pg =>
        pg.evaluate(() => {
          const f = window.__flux,
            px = f.runner.eng.readSmall(f.runner.res.get(window.__clipNode), 96, 96, {});
          let l = 0,
            top = 0,
            gr = 0;
          for (let i = 0; i < px.length; i += 4) {
            const v = (px[i] + px[i + 1] + px[i + 2]) / 3;
            l += v;
            top = Math.max(top, v);
            gr += px[i + 1] - (px[i] + px[i + 2]) / 2;
          }
          const n = px.length / 4;
          return { lum: l / n, top, green: gr / n, px: Array.from(px) };
        });
      const clip = pg =>
        pg.evaluate(() => {
          const v = window.__clip;
          return { paused: v.paused, ready: v.readyState, ct: v.currentTime, w: v.videoWidth, h: v.videoHeight, refused: !!v.refused };
        });
      const p = await page(b, url, { viewport: { width: 900, height: 600 } });
      await setUp(p);
      await p
        .waitForFunction(() => window.__clip.readyState >= 2 && window.__clip.currentTime > 0.3, null, { timeout: 20000 })
        .catch(() => {});
      const c1 = await clip(p);
      ok(c1.ready >= 2 && !c1.paused, 'choosing Leaves (video) fetches the clip and plays it');
      ok(c1.w === 720 && c1.h === 1280, `it is upright, as filmed (${c1.w}×${c1.h})`);
      const a = await look(p);
      await p.waitForTimeout(600);
      const z = await look(p),
        moved = a.px.reduce((s, v, i) => s + Math.abs(v - z.px[i]), 0) / a.px.length;
      ok(a.lum > 25 && a.green > 2, `the Footage node shows the leaves (brightness ${a.lum.toFixed(0)}, green ${a.green.toFixed(1)})`);
      ok(moved > 1, `and they move (${moved.toFixed(1)} levels between two moments)`);
      await p.evaluate(() => {
        window.__flux.graph.nodes.get(window.__clipNode).params.scene = 0;
      });
      await p.waitForTimeout(3000);
      ok((await clip(p)).paused, 'picking a drawn scene again stops the clip, so a phone is not left decoding it');
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
      // the same phone refusal as above: play() is rejected until the page has been touched
      const q = await page(b, url, {
        viewport: { width: 900, height: 600 },
        init: () => {
          window.__lowPower = true;
          addEventListener('pointerdown', () => (window.__lowPower = false), { capture: true });
          const real = HTMLMediaElement.prototype.play;
          HTMLMediaElement.prototype.play = function () {
            if (window.__lowPower) return Promise.reject(new DOMException('low power', 'NotAllowedError'));
            return real.call(this);
          };
        },
      });
      await setUp(q);
      await q.waitForTimeout(1500);
      const h = await clip(q),
        held = await look(q);
      ok(h.paused && h.refused, 'on a phone that will not start it, the clip waits');
      ok(
        held.lum < 25 && held.top > 120,
        `and the scene shows a dark frame with a line asking for a tap (brightest ${held.top.toFixed(0)})`,
      );
      await q.mouse.click(450, 200);
      await q.waitForFunction(() => window.__clip.readyState >= 2 && !window.__clip.paused, null, { timeout: 15000 }).catch(() => {});
      await q.waitForTimeout(500);
      const r = await look(q);
      ok(!(await clip(q)).paused && r.lum > 25, `one tap starts it (brightness ${r.lum.toFixed(0)})`);
      ok(q.errs.length === 0, 'no console errors' + (q.errs.length ? ': ' + q.errs.slice(0, 3).join(' | ') : ''));
      await q.ctx.close();
    }

    if (!only || only === 'files') {
      console.log('Loaded files survive a reload');
      const p = await page(b, url, { viewport: { width: 900, height: 600 } });
      const ply =
        'ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n0 0 0 255 0 0\n1 0 0 0 255 0\n0 1 0 0 0 255\n3 0 1 2\n';
      const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#scan-up')]);
      await fc.setFiles({ name: 'room.ply', mimeType: 'application/octet-stream', buffer: Buffer.from(ply) });
      // Reading the scan and writing it to the browser's storage is asynchronous, and the project is
      // then written to localStorage on a timer. A reload before that write lands throws the file away
      // and the check fails for no reason, so wait for the mapping to be in the *saved* project rather
      // than for a fixed time. (With a fixed 500ms this failed about half the time on a busy machine.)
      await p
        .waitForFunction(
          () => {
            const g = window.__flux.graph;
            const id = Object.keys(g.cfg.files || {})[0];
            return id && (localStorage.getItem('flux3-graph') || '').includes(`"${id}":"${g.cfg.files[id]}"`);
          },
          null,
          { timeout: 60000 },
        )
        .catch(() => {});
      await p.reload();
      await p.waitForSelector('.node', { timeout: 60000 });
      const n = await p
        .waitForFunction(
          async () => {
            const m = await import('./js/scan.js');
            const s = [...window.__flux.graph.nodes.values()].find(n => n.type === 'scan3d');
            return s && m.SCANS.has(s.id) ? m.SCANS.get(s.id).n : null;
          },
          null,
          { timeout: 30000 },
        )
        .then(h => h.jsonValue())
        .catch(() => 0);
      ok(n > 0, '3D scan is back after reload');
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }

    if (!only || only === 'kept') {
      console.log('Things that went missing once: true whites, tracker extras, pictures in the ocean and the cave');
      const p = await page(b, url, { viewport: { width: 1280, height: 800 } });
      const r = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph,
          res = { cols: {} };
        g.cfg.height = 270;
        f.runner.paused = true;
        const clear = () => [...g.nodes.keys()].forEach(id => g.remove(id));
        const frames = n => {
          for (let i = 0; i < n; i++) f.runner.frame(1 / 15, new Set());
          const { W, H } = g.size();
          return { W, H, d: f.eng.snapshot(f.runner.res.get(g.output().id), W, H).data };
        };
        const gap = (x, y) => x.d.reduce((t, v, i) => t + Math.abs(v - y.d[i]), 0) / x.d.length;
        const flat = async c => {
          const cv = document.createElement('canvas');
          cv.width = cv.height = 64;
          const x = cv.getContext('2d');
          x.fillStyle = c;
          x.fillRect(0, 0, 64, 64);
          return new File([await new Promise(q => cv.toBlob(q))], 'flat.png', { type: 'image/png' });
        };
        for (const [name, c] of Object.entries({ white: '#ffffff', red: '#ff0000', yellow: '#ffff00', grey: '#c8c8c8' })) {
          clear();
          const m = g.add('media', { params: { src: 1 } }),
            o = g.add('output', { x: 300 });
          g.connect(m.id, o.id, 0);
          await f.inputs.loadFile(m.id, await flat(c));
          const { W, H, d } = frames(3),
            i = ((H >> 1) * W + (W >> 1)) * 4;
          res.cols[name] = [d[i], d[i + 1], d[i + 2]];
        }
        // the ocean and the cave with a picture plugged in and without
        res.pic = {};
        for (const type of ['ocean', 'crystal']) {
          const { NODE_LIST } = await import('./js/nodes.js');
          const def = NODE_LIST.find(q => (type === 'ocean' ? q.label === '3D ocean' : q.label === 'Crystal cave'));
          clear();
          const n = g.add(def.type, { x: 300 }),
            o = g.add('output', { x: 600 });
          g.connect(n.id, o.id, 0);
          f.runner.t = 1;
          const without = frames(2);
          const m = g.add('media', { params: { src: 1 } });
          await f.inputs.loadFile(m.id, await flat('#ff2020'));
          g.connect(m.id, n.id, 0);
          f.runner.t = 1;
          res.pic[type] = gap(frames(2), without);
        }
        // circles, arrows and size labels on the tracker each change the drawing
        const { NODE_TYPES } = await import('./js/nodes.js');
        const P = k => NODE_TYPES.vision.params.find(q => q.k === k);
        res.circle = P('style').opts.indexOf('Circle');
        res.size = P('label').opts.indexOf('Size in pixels');
        window.requestAnimationFrame = () => 0; // only the frames asked for here, so every run sees the same ones
        await new Promise(q => setTimeout(q, 100));
        const track = extra => {
          clear();
          const m = g.add('media', {}),
            v = g.add('vision', { x: 300, params: { detect: 0, fill: 0, grain: 0, glow: 0, layout: 0, ...extra } }),
            o = g.add('output', { x: 600, params: { grain: 0, dith: false } });
          g.connect(m.id, v.id, 0);
          g.connect(v.id, o.id, 0);
          f.runner.t = 1;
          f.runner.paused = false; // it follows things over time, so time has to run
          const r = frames(24);
          f.runner.paused = true;
          return r;
        };
        const base = track({ style: 0, label: 0 });
        res.same = gap(track({ style: 0, label: 0 }), base);
        res.dCircle = gap(track({ style: res.circle, label: 0 }), base);
        res.dSize = gap(track({ style: 0, label: res.size }), base);
        res.dVel = gap(track({ style: 0, label: 0, vel: true }), base);
        res.errors = f.runner.errors.size;
        return res;
      });
      const near = (a, c) => a.every((v, i) => Math.abs(v - c[i]) <= 3);
      ok(near(r.cols.white, [255, 255, 255]), `white stays white through Output (${r.cols.white})`);
      ok(near(r.cols.red, [255, 0, 0]) && near(r.cols.yellow, [255, 255, 0]), `pure colours stay pure (${r.cols.red}, ${r.cols.yellow})`);
      ok(near(r.cols.grey, [200, 200, 200]), `light grey is not shifted (${r.cols.grey})`);
      ok(r.pic.ocean > 8, `a picture shows in 3D ocean (${r.pic.ocean.toFixed(1)})`);
      ok(r.pic.crystal > 8, `a picture shows in Crystal cave (${r.pic.crystal.toFixed(1)})`);
      ok(
        r.circle > 0 && r.size > 0 && Math.min(r.dCircle, r.dSize, r.dVel) > r.same + 0.01,
        `Machine vision draws circles, sizes and arrows (${[r.same, r.dCircle, r.dSize, r.dVel].map(v => v.toFixed(3)).join(', ')})`,
      );
      ok(r.errors === 0 && p.errs.length === 0, 'no errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }

    if (!only || only === 'td') {
      console.log('TouchDesigner families, setting pages, the Common page and formulas');
      const p = await page(b, url, { viewport: { width: 1280, height: 900 } });
      const r = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph,
          eng = f.runner.eng,
          gl = eng.gl,
          res = {};
        const { NODE_TYPES, NODE_LIST } = await import('./js/nodes.js');
        const { famOf, hasCommon } = await import('./js/kit.js');
        const { Graph } = await import('./js/graph.js');
        const { slim } = await import('./js/share.js');
        // every node has a family, in TouchDesigner's terms
        const fams = {};
        for (const d of NODE_LIST) fams[famOf(d)] = (fams[famOf(d)] || 0) + 1;
        res.fams = fams;
        res.famOf = {
          render: famOf(NODE_TYPES.g3render),
          cam: famOf(NODE_TYPES.g3cam),
          sphere: famOf(NODE_TYPES.g3sphere),
          lfo: famOf(NODE_TYPES.lfo),
        };
        const clear = () => {
          for (const id of [...g.nodes.keys()]) g.remove(id);
          f.runner.errors.clear();
        };
        const run = (k = 1, vis = new Set()) => {
          for (let i = 0; i < k; i++) {
            g.previewCap = null;
            f.runner.frame(1 / 30, vis);
          }
        };
        g.cfg.height = 360;
        g.cfg.aspect = '16:9';
        // the Common page: a node draws at its own size and pixel format, and its picture still fills the frame downstream
        clear();
        const noise = g.add('glsl', { params: { code: 'void main(){ fragColor=vec4(vUv,fract(uTime),1.); }' } }),
          out = g.add('output');
        g.connect(noise.id, out.id, 0);
        run(2);
        const { W, H } = g.size();
        const sizeOf = n => {
          const t = f.runner.rts.get(n.id);
          return t ? [t.w, t.h] : null;
        };
        res.size0 = sizeOf(noise);
        noise.com = { res: 1 };
        run();
        res.half = sizeOf(noise);
        noise.com = { res: 5, w: 320, h: 200 };
        run();
        res.custom = sizeOf(noise);
        res.outSize = [f.runner.res.get(out.id)?.w, f.runner.res.get(out.id)?.h];
        noise.com = { fmt: 1 };
        run();
        res.eight = !!f.runner.rts.get(noise.id)?.eightBit && sizeOf(noise)[0] === W;
        noise.com = { fmt: 2 };
        run();
        res.f32 = { asked: true, got: !!f.runner.rts.get(noise.id)?.f32, can: !!eng.f32OK };
        noise.com = { filt: 1 };
        run();
        res.nearest = f.runner.res.get(noise.id)?.filt === 1;
        noise.com = undefined;
        run();
        res.back = { size: sizeOf(noise), filt: f.runner.res.get(noise.id)?.filt | 0, fmt: f.runner.rts.get(noise.id)?.fmt | 0 };
        // Lock keeps the picture while time goes on; unlocking lets it move again
        const read = () => [...eng.readSmall(f.runner.res.get(out.id), 8, 8, {})];
        const diff = (a, b2) => a.reduce((s, v, i) => s + Math.abs(v - b2[i]), 0) / a.length;
        noise.com = { lock: true };
        run();
        const l0 = read();
        run(7);
        const l1 = read();
        noise.com = undefined;
        run(7);
        const l2 = read();
        res.lock = { held: diff(l0, l1), moved: diff(l1, l2) };
        // the cook time is measured for the Common page
        res.cook = f.runner.cook.get(noise.id);
        // formulas on sliders: a constant, the time, and a signal by its name
        clear();
        const lfo = g.add('lfo', { name: 'Wobble' }),
          bl = g.add('blur'),
          o2 = g.add('output');
        g.connect(bl.id, o2.id, 0);
        // (a setting counted in pixels is scaled to the frame afterwards, so test one that is not)
        const def = NODE_TYPES.blur,
          rp = def.params.find(q => q.t === 'range' && q.unit !== 'px');
        bl.exprs = { [rp.k]: 'lo + (hi-lo)*0.25' };
        run();
        const P1 = f.runner.effective(bl, def)[rp.k];
        bl.exprs = { [rp.k]: 'mix(lo,hi,fract(t))' };
        run();
        const a1 = f.runner.effective(bl, def)[rp.k];
        run(5);
        const a2 = f.runner.effective(bl, def)[rp.k];
        bl.exprs = { [rp.k]: 'mix(lo,hi,wobble)' };
        run(3);
        const sig = f.runner.vals.get(lfo.id),
          w1 = f.runner.effective(bl, def)[rp.k];
        bl.exprs = { [rp.k]: 'this is not ((( a formula' };
        run();
        const bad = f.runner.effective(bl, def)[rp.k];
        res.expr = {
          quarter: +(P1 - (rp.min + (rp.max - rp.min) * 0.25)).toFixed(5),
          moves: Math.abs(a2 - a1) > 1e-6,
          sig: Math.abs(w1 - (rp.min + (rp.max - rp.min) * sig)) < (rp.max - rp.min) * 0.02,
          badKeepsValue: bad === bl.params[rp.k],
        };
        // both survive a save, a reload and a share link; a formula on something that is not a slider is dropped
        bl.exprs = { [rp.k]: 'v*0.5', nope: '1+1' };
        bl.com = { res: 2, lock: true };
        const back = Graph.from(JSON.parse(JSON.stringify(g.toJSON())));
        const bl2 = back.nodes.get(bl.id);
        const sl = slim(g.toJSON()).nodes.find(n => n.id === bl.id);
        res.saved = { exprs: bl2.exprs, com: bl2.com, share: !!sl.com && sl.exprs?.[rp.k] === 'v*0.5' };
        // every picture node draws at a quarter of the frame without an error
        const failed = [];
        let tried = 0;
        for (const d of NODE_LIST) {
          if (!hasCommon(d)) continue;
          tried++;
          clear();
          const n = g.add(d.type),
            o = g.add('output');
          g.connect(n.id, o.id, 0);
          n.com = { res: 2 };
          while (gl.getError()) {}
          run(2);
          const t = f.runner.rts.get(n.id);
          if (f.runner.errors.size || gl.getError() || !t || t.w !== Math.round(W / 4)) failed.push(d.type);
        }
        res.quarter = { tried, failed };
        return res;
      });
      ok(
        r.fams.TOP > 100 && r.fams.CHOP > 20 && r.fams.SOP > 20 && r.fams.POP > 20 && r.fams.MAT >= 1 && r.fams.COMP >= 3,
        'every node belongs to a TouchDesigner family ' + JSON.stringify(r.fams),
      );
      ok(
        r.famOf.render === 'TOP' && r.famOf.cam === 'COMP' && r.famOf.sphere === 'SOP' && r.famOf.lfo === 'CHOP',
        'Render 3D is a TOP, Camera a COMP, Sphere a SOP, LFO a CHOP',
      );
      ok(
        r.half[0] === r.size0[0] / 2 && r.half[1] === r.size0[1] / 2 && r.custom[0] === 320 && r.custom[1] === 200,
        `Resolution: a node draws at half size or at its own size (${r.size0} → ${r.half} → ${r.custom})`,
      );
      ok(r.outSize[0] === r.size0[0], 'downstream, the frame stays the project size');
      ok(r.eight && (r.f32.got || !r.f32.can), 'Pixel format: 8-bit and 32-bit float pictures ' + JSON.stringify(r.f32));
      ok(
        r.nearest && r.back.filt === 0 && r.back.fmt === 0 && r.back.size[0] === r.size0[0],
        'Smoothness: hard pixels, and back to the defaults ' + JSON.stringify(r.back),
      );
      ok(
        r.lock.held < 0.5 && r.lock.moved > 2,
        'Lock keeps the picture while time goes on, and unlocking lets it move ' + JSON.stringify(r.lock),
      );
      ok(Number.isFinite(r.cook), 'each node’s draw time is measured for its Common page');
      ok(
        r.expr.quarter === 0 && r.expr.moves && r.expr.sig && r.expr.badKeepsValue,
        'a slider takes a formula: a value, the time, a signal by name; a bad one is ignored ' + JSON.stringify(r.expr),
      );
      ok(
        r.saved.exprs && Object.keys(r.saved.exprs).length === 1 && r.saved.com?.res === 2 && r.saved.com?.lock === true && r.saved.share,
        'formulas and Common settings survive a save and a share link ' + JSON.stringify(r.saved),
      );
      ok(
        r.quarter.tried > 100 && r.quarter.failed.length === 0,
        `all ${r.quarter.tried} picture nodes draw at a quarter size` + (r.quarter.failed.length ? ': ' + r.quarter.failed.join(', ') : ''),
      );
      // the inspector: pages from the groups, a Common page, and the formula box
      const ui = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph;
        for (const id of [...g.nodes.keys()]) g.remove(id);
        g.add('output', { x: 800 });
        const ss = g.add('soundspots', { x: 100 });
        f.editor.sync();
        f.editor.select(ss.id);
        f.editor.renderInspector();
        const tabs = [...document.querySelectorAll('#inspector .insp-page-tab')].map(t => t.textContent);
        const shownPages = () => [...document.querySelectorAll('#inspector .insp-page')].filter(d => !d.hidden).map(d => d.dataset.page);
        const before = shownPages();
        document.querySelector('#inspector .insp-page-tab[data-page="Common"]').click();
        const after = shownPages();
        const common = !!document.querySelector('#inspector .insp-page[data-page="Common"] select');
        // a signal without groups shows no tabs
        const lf = g.add('lfo', { x: 100, y: 300 });
        f.editor.sync();
        f.editor.select(lf.id);
        f.editor.renderInspector();
        const lfoTabs = document.querySelectorAll('#inspector .insp-page-tab').length;
        // the same type opens on the page last used
        f.editor.select(ss.id);
        f.editor.renderInspector();
        const remembered = shownPages();
        return { tabs, before, after, common, lfoTabs, remembered };
      });
      ok(
        ui.tabs.length >= 4 && ui.tabs.at(-1) === 'Common',
        'settings show as pages, one tab per group, then Common: ' + ui.tabs.join(' | '),
      );
      ok(ui.before.length === 1 && ui.after.length === 1 && ui.after[0] === 'Common' && ui.common, 'a tab shows just its page');
      ok(ui.lfoTabs === 0 && ui.remembered[0] === 'Common', 'a node with one page has no tabs, and a type reopens on its last page');
      // the formula box: typing a formula saves it, a broken one is refused with a note
      await p.evaluate(() => document.querySelector('#inspector .insp-page-tab')?.click());
      await p.click('#inspector .insp-page:not([hidden]) .expr-btn >> nth=0');
      await p.fill('#inspector .expr-in', 'v + 0.1*sin(t)');
      await p.press('#inspector .expr-in', 'Enter');
      await p.waitForTimeout(100);
      const ex1 = await p.evaluate(() => {
        const n = [...window.__flux.graph.nodes.values()].find(n => n.type === 'soundspots');
        return { ex: n.exprs, on: !!document.querySelector('#inspector .expr-btn.on') };
      });
      await p.fill('#inspector .expr-in', 'sin(');
      await p.press('#inspector .expr-in', 'Enter');
      await p.waitForTimeout(100);
      const ex2 = await p.evaluate(() => {
        const n = [...window.__flux.graph.nodes.values()].find(n => n.type === 'soundspots');
        return { ex: n.exprs, bad: !!document.querySelector('#inspector .expr-note.bad') };
      });
      ok(ex1.on && ex1.ex && Object.values(ex1.ex)[0] === 'v + 0.1*sin(t)', 'the ƒ box saves a formula on its slider');
      ok(
        ex2.bad && Object.values(ex2.ex || {})[0] === 'v + 0.1*sin(t)',
        'a broken formula is refused with a note, and the last good one stays',
      );
      // the Add menu: a tab per family, and picking one lists only that family
      await p.click('#add-node');
      await p.waitForTimeout(200);
      const menu = await p.evaluate(() => {
        const tabs = [...document.querySelectorAll('#menu .menu-tab')].map(t => t.textContent);
        document.querySelector('#menu .menu-tab[data-fam="SOP"]')?.click();
        const fams = [...new Set([...document.querySelectorAll('#menu .menu-item .menu-fam')].map(s => s.textContent))];
        return { tabs, fams };
      });
      ok(
        menu.tabs[0] === 'All' && ['TOP', 'CHOP', 'SOP', 'POP', 'MAT', 'COMP'].every(t => menu.tabs.includes(t)),
        'the Add menu has a tab per family: ' + menu.tabs.join(' '),
      );
      ok(menu.fams.length === 1 && menu.fams[0] === 'SOP', 'picking a family lists only its nodes: ' + menu.fams.join(','));
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }

    if (!only || only === 'tdops') {
      console.log('The operators TouchDesigner had and Spectra lacked');
      const p = await page(b, url, { viewport: { width: 1280, height: 900 } });
      const r = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph,
          eng = f.runner.eng,
          res = {};
        const { NODE_TYPES } = await import('./js/nodes.js');
        const clear = () => {
          for (const id of [...g.nodes.keys()]) g.remove(id);
          f.runner.errors.clear();
        };
        const run = (k = 1) => {
          for (let i = 0; i < k; i++) {
            g.previewCap = null;
            f.runner.frame(1 / 30, new Set());
          }
        };
        const hold = {};
        // the colour of a node's picture at (x, y), 0..1 from the bottom left
        const px = (n, x, y) => {
          const rt = f.runner.res.get(n.id),
            b = eng.readSmall(rt, 32, 32, hold),
            i = (Math.min(31, Math.floor(y * 32)) * 32 + Math.min(31, Math.floor(x * 32))) * 4;
          return [b[i], b[i + 1], b[i + 2]];
        };
        const chain = (...specs) => {
          let prev = null;
          const ns = specs.map(([type, params = {}, name]) => {
            const n = g.add(type, { params, name });
            if (prev && NODE_TYPES[type].inputs) g.connect(prev.id, n.id, 0);
            prev = n;
            return n;
          });
          g.connect(prev.id, g.add('output').id, 0);
          g.viewId = prev.id;
          return ns;
        };
        const flat = c => ['glsl', { code: `void main(){ fragColor=vec4(${c},1.); }` }];
        g.cfg.height = 360;
        g.cfg.aspect = '16:9';
        const { W, H } = g.size();
        // Resolution: half, a typed size, the input's own size; the Common page still wins
        clear();
        let [, rz] = chain(flat('vec3(.5)'), ['restop', { res: 0 }]);
        run();
        const sz = n => [f.runner.rts.get(n.id)?.w, f.runner.rts.get(n.id)?.h];
        res.half = sz(rz) + '' === [W / 2, H / 2] + '';
        rz.params.res = 4;
        rz.params.w = 300;
        rz.params.h = 200;
        run();
        res.custom = sz(rz) + '' === '300,200';
        rz.com = { res: 2 };
        run();
        res.commonWins = sz(rz) + '' === [W / 4, H / 4] + '';
        // Fit: a tall picture fitted inside a wide frame has the background beside it
        clear();
        let [, , ft] = chain(
          ['glsl', { code: 'void main(){ fragColor=vec4(1.,0.,0.,1.); }' }],
          ['restop', { res: 4, w: 100, h: 300 }],
          ['fit', { bg: '#0000ff' }],
        );
        run();
        res.fit = { side: px(ft, 0.05, 0.5), mid: px(ft, 0.5, 0.5) };
        // Math: a grey of 0.25 plus 0.5
        clear();
        let [, mt] = chain(flat('vec3(.25)'), ['mathtop', { comb: 9, num: 0.5 }]);
        run();
        res.math = px(mt, 0.5, 0.5)[0];
        // Select: shows a node by its name without a wire
        clear();
        g.add('glsl', { name: 'Greenie', params: { code: 'void main(){ fragColor=vec4(0.,1.,0.,1.); }' } });
        let [sel] = chain(['selecttop', { from: 'greenie' }]);
        run(2);
        res.select = px(sel, 0.5, 0.5);
        sel.params.from = 'nobody';
        run();
        res.selectNone = px(sel, 0.5, 0.5)[1] < 60;
        // Time machine: the top of the frame is now, the bottom is the oldest kept frame
        clear();
        f.runner.t = 0;
        let [, tm] = chain(
          ['glsl', { code: 'void main(){ fragColor=vec4(vec3(clamp(uTime,0.,1.)),1.); }' }],
          ['timemachine', { frames: 8, map: 1 }],
        );
        run(20);
        const top = px(tm, 0.5, 0.97)[0],
          bot = px(tm, 0.5, 0.03)[0];
        res.timemachine = { top, bot };
        // Cache select: stopped, it keeps showing the frame it had
        clear();
        f.runner.t = 0;
        let [, cs] = chain(
          ['glsl', { code: 'void main(){ fragColor=vec4(vec3(fract(uTime*.5)),1.); }' }],
          ['cacheselect', { frames: 4, back: 0 }],
        );
        run(5);
        const live = px(cs, 0.5, 0.5)[0];
        cs.params.freeze = true;
        run(10);
        res.cache = { live, frozen: px(cs, 0.5, 0.5)[0], hist: !!f.runner.states.get(cs.id)?.hist?.arr };
        // Keyboard: held, then toggled
        clear();
        const kb = g.add('keyboard', { params: { key: 'k', mode: 0 } });
        run();
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k' }));
        run();
        const held = f.runner.vals.get(kb.id);
        window.dispatchEvent(new KeyboardEvent('keyup', { key: 'k' }));
        run();
        const up = f.runner.vals.get(kb.id);
        kb.params.mode = 1;
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k' }));
        window.dispatchEvent(new KeyboardEvent('keyup', { key: 'k' }));
        run();
        res.keyboard = { held, up, toggled: f.runner.vals.get(kb.id) };
        // Button: a press counts in steps
        const bt = g.add('button', { params: { mode: 2, steps: 4 } });
        run();
        NODE_TYPES.button.onAction(bt, 'press');
        NODE_TYPES.button.onAction(bt, 'press');
        run();
        res.button = f.runner.vals.get(bt.id);
        // Parameter: another node's slider, as a share of its range
        const lf = g.add('lfo', { name: 'Wob' }),
          pp = NODE_TYPES.lfo.params.find(q => q.t === 'range');
        lf.params[pp.k] = pp.min + (pp.max - pp.min) * 0.75;
        const pc = g.add('paramchop', { params: { node: 'wob', setting: pp.l } });
        run();
        res.param = f.runner.vals.get(pc.id);
        // Table: the row picked with the slider, numbers and words
        const tb = g.add('table', { params: { rows: '0.2, red\n0.8, blue\n0.5, green', pick: 3, row: 0.5, col: 1 } });
        run();
        const num = f.runner.vals.get(tb.id);
        tb.params.col = 2;
        run();
        res.table = { num, word: f.runner.vals.get(tb.id) };
        // Performance gives a reading
        const pf = g.add('perf');
        run(3);
        res.perf = f.runner.vals.get(pf.id);
        // Gamepad: the left stick pushed right
        const realPads = navigator.getGamepads;
        navigator.getGamepads = () => [{ axes: [1, 0, 0, 0], buttons: [{ value: 1, pressed: true }] }];
        const gp = g.add('gamepad', { params: { ctl: 0, dead: 0 } });
        run();
        res.gamepad = f.runner.vals.get(gp.id);
        navigator.getGamepads = realPads;
        // 3D: the solids have the right faces, and the tools do what they say
        const geo = n => f.runner.res.get(n.id)?.geo;
        const tris = n => geo(n)?.items.reduce((s, it) => s + (it.mesh ? it.mesh.idx.length / 3 : 0), 0);
        clear();
        res.solids = [0, 1, 2, 3, 4].map(kind => {
          clear();
          const [s] = chain(['g3platonic', { kind }]);
          run();
          return tris(s);
        });
        clear();
        let [geod] = chain(['g3platonic', { kind: 4, sub: 1, puff: true }]);
        run();
        res.geodesic = tris(geod);
        clear();
        let [, mir] = chain(['g3sphere', { r: 0.5 }], ['g3mirror', { axis: 0, off: 1 }]);
        run();
        res.mirror = geo(mir).items.map(it => +it.mesh.bounds.c[0].toFixed(2));
        clear();
        let [spr] = chain(['g3sprinkle', { count: 100, dot: 0 }]);
        run();
        const dots = geo(spr).items.find(it => it.inst);
        const dist = [];
        for (let i = 0; i < dots.inst.length; i += 16) dist.push(Math.hypot(dots.inst[i + 12], dots.inst[i + 13], dots.inst[i + 14]));
        res.sprinkle = { n: dots.inst.length / 16, near: dist.every(d => Math.abs(d - 1) < 0.02) };
        clear();
        let [, tl] = chain(
          ['glsl', { code: 'void main(){ vec2 p=(vUv-.5)*vec2(uAspect,1.); fragColor=vec4(vec3(step(length(p),.3)),1.); }' }],
          ['g3trace', {}],
        );
        run(3);
        const lines = geo(tl).items;
        tl.params.make = 1;
        run(3);
        res.trace = { lines: lines.length, closed: lines[0]?.curve?.closed, solid: tris(tl) };
        clear();
        let [tx] = chain(['g3text', { text: 'HI' }]);
        run();
        const tb3 = geo(tx).items[0].mesh.bounds;
        res.text = { tris: tris(tx), wide: tb3.hi[0] - tb3.lo[0] > tb3.hi[1] - tb3.lo[1], deep: tb3.hi[2] - tb3.lo[2] > 0.1 };
        clear();
        let [, cv] = chain(['g3line', {}], ['g3carve', { from: 0, to: 0.5, anim: 0 }]);
        run();
        const full = f.runner.res.get(g.nodes.values().next().value.id)?.geo?.items[0]?.curve?.pts,
          cut = geo(cv)?.items[0]?.curve?.pts;
        const span = q => (q ? Math.hypot(q[q.length - 3] - q[0], q[q.length - 2] - q[1], q[q.length - 1] - q[2]) : 0);
        res.carve = full && cut ? +(span(cut) / span(full)).toFixed(2) : null;
        clear();
        let [, , , trl] = chain(['g3box', {}], ['g3xform', { tx: 1.5 }], ['g3xform', { sy: 180 }], ['g3trail', { count: 6, gap: 0.03 }]);
        run(12);
        res.trail = geo(trl).items.length;
        clear();
        let [rv] = chain(['g3revolve', {}]);
        run();
        res.revolve = tris(rv) > 100;
        clear();
        let [sc] = chain(['screencap', {}]);
        run();
        // the card's lettering is thin: look for its brightest pixel at a decent size
        const hb = {},
          big = eng.readSmall(f.runner.res.get(sc.id), 320, 180, hb);
        let hi = 0;
        for (let i = 0; i < big.length; i += 4) hi = Math.max(hi, big[i]);
        eng.freeHold(hb);
        res.screen = { lit: hi > 150, label: NODE_TYPES.screencap.actions[0].label };
        res.errors = [...f.runner.errors].map(id => g.nodes.get(id)?.type);
        eng.freeHold(hold);
        return res;
      });
      ok(r.half && r.custom && r.commonWins, 'Resolution: half size, a typed size, and the Common page still wins');
      ok(
        r.fit.side[2] > 200 && r.fit.side[0] < 40 && r.fit.mid[0] > 200,
        'Fit: a tall picture sits in the middle with the background beside it',
      );
      ok(Math.abs(r.math - 191) < 6, `Math: 0.25 plus 0.5 makes 0.75 (${r.math})`);
      ok(
        r.select[1] > 200 && r.select[0] < 40 && r.selectNone,
        'Select: shows a node by name without a wire, and nothing for a name that matches nothing',
      );
      ok(
        r.timemachine.top - r.timemachine.bot > 40,
        `Time machine: the top is now, the bottom is further back (${r.timemachine.top} vs ${r.timemachine.bot})`,
      );
      ok(
        r.cache.hist && Math.abs(r.cache.frozen - r.cache.live) < 3,
        `Cache select: kept frames in a stack, and stopping keeps the frame (${r.cache.live}, ${r.cache.frozen})`,
      );
      ok(
        r.keyboard.held === 1 && r.keyboard.up === 0 && r.keyboard.toggled === 1,
        'Keyboard: 1 while held, 0 on letting go, on with a press in toggle mode',
      );
      ok(Math.abs(r.button - 0.5) < 1e-6, `Button: two presses of four make 0.5 (${r.button})`);
      ok(Math.abs(r.param - 0.75) < 0.01, `Parameter: reads another node’s slider at 3/4 (${r.param})`);
      ok(
        Math.abs(r.table.num - 0.8) < 1e-6 && Math.abs(r.table.word - 0) < 1e-6,
        `Table: the middle row, as a number and a word (${r.table.num}, ${r.table.word})`,
      );
      ok(r.perf > 0 && r.perf <= 1, `Performance gives a reading (${r.perf})`);
      ok(Math.abs(r.gamepad - 1) < 1e-6, `Gamepad: the left stick pushed right reads 1 (${r.gamepad})`);
      ok(r.solids + '' === '4,12,8,36,20' && r.geodesic === 80, `Platonic solids have their faces (${r.solids}; geodesic ${r.geodesic})`);
      ok(r.mirror + '' === '0,2', `Mirror: a ball at 0 mirrored across 1 lands at 2 (${r.mirror})`);
      ok(r.sprinkle.n === 100 && r.sprinkle.near, 'Sprinkle: 100 dots, all on the surface of the ball');
      ok(
        r.trace.lines === 1 && r.trace.closed && r.trace.solid > 50,
        `Trace: a disc gives one closed outline, or a solid (${JSON.stringify(r.trace)})`,
      );
      ok(r.text.tris > 100 && r.text.wide && r.text.deep, 'Text 3D: solid letters, wider than tall, with depth');
      ok(r.carve !== null && Math.abs(r.carve - 0.5) < 0.03, `Carve: the first half of a line is half its length (${r.carve})`);
      ok(r.trail > 3, `Trail: a moving box leaves copies (${r.trail} objects)`);
      ok(r.revolve, 'Revolve: turns its vase into a solid');
      ok(r.screen.lit && /Share/.test(r.screen.label), 'Screen capture: says how to start until something is shared');
      ok(r.errors.length === 0, 'no node failed' + (r.errors.length ? ': ' + r.errors.join(',') : ''));
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }

    if (!only || only === 'colour') {
      console.log('Colour wheels and LUTs: neutral changes nothing, files load, wheels turn under a finger');
      const p = await page(b, url, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const ids = await p.evaluate(() => {
        const f = window.__flux,
          g = f.graph;
        for (const id of [...g.nodes.keys()]) g.remove(id);
        g.cfg.height = 180;
        const s = g.add('gradient', { x: 0, y: 40 }),
          w = g.add('colourwheels', { x: 260, y: 40 }),
          l = g.add('lut', { x: 520, y: 40 }),
          o = g.add('output', { x: 780, y: 40, params: { grain: 0 } });
        g.connect(s.id, w.id, 0);
        g.connect(w.id, l.id, 0);
        g.connect(l.id, o.id, 0);
        f.editor.sync();
        // one still frame of a node's picture, and how two of them differ
        window.shot = id => {
          const was = f.runner.paused;
          f.runner.paused = true;
          f.runner.t = 1;
          f.runner.frame(1 / 30, new Set());
          f.runner.paused = was;
          const { W, H } = g.size();
          return f.eng.snapshot(f.runner.res.get(id), W, H).data;
        };
        window.diff = (a, b) => {
          let m = 0,
            s = 0;
          for (let i = 0; i < a.length; i++) if (i % 4 < 3) ((m = Math.max(m, Math.abs(a[i] - b[i]))), (s += Math.abs(a[i] - b[i])));
          return { max: m, avg: s / (a.length * 0.75) };
        };
        return { s: s.id, w: w.id, l: l.id };
      });
      const cw = await p.evaluate(({ s, w }) => {
        const g = window.__flux.graph,
          P = g.nodes.get(w).params,
          src = window.shot(s),
          same = window.diff(src, window.shot(w));
        P.gainx = 0.4;
        const c = window.shot(w);
        let r = 0,
          b = 0;
        for (let i = 0; i < c.length; i += 4) ((r += c[i] - src[i]), (b += c[i + 2] - src[i + 2]));
        P.gainx = 0;
        P.lift = 0.3;
        const lifted = window.shot(w);
        const dark = a => Math.min(...Array.from({ length: a.length / 4 }, (_, i) => a[i * 4] + a[i * 4 + 1] + a[i * 4 + 2]));
        const up = dark(lifted) - dark(src);
        P.lift = 0;
        return { same, warm: r > b, up };
      }, ids);
      ok(cw.same.max <= 2, `neutral wheels leave the picture alone (${cw.same.max} levels at most)`);
      ok(cw.warm, 'pushing the highlights wheel one way tints the picture that way');
      ok(cw.up > 10, `raising the shadows lifts the darkest part (${cw.up})`);

      const load = async (name, text) => {
        await p.evaluate(id => window.__flux.editor.openSettings(id), ids.l);
        const [fc] = await Promise.all([
          p.waitForEvent('filechooser'),
          p.evaluate(() => document.querySelector('button[data-action="loadlut"]').click()),
        ]);
        await fc.setFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(text) });
        await p.waitForTimeout(500);
      };
      const cube = (n, f) => {
        let t = `TITLE "test"\n# a comment\nLUT_3D_SIZE ${n}\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 1 1 1\n`;
        for (let b = 0; b < n; b++)
          for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) t += f(r / (n - 1), g / (n - 1), b / (n - 1)).join(' ') + '\n';
        return t;
      };
      const lutDiff = inv =>
        p.evaluate(
          ({ w, l, inv }) => {
            const a = window.shot(w);
            if (inv) for (let i = 0; i < a.length; i++) if (i % 4 < 3) a[i] = 255 - a[i];
            return window.diff(a, window.shot(l));
          },
          { ...ids, inv },
        );
      await load(
        'same.cube',
        cube(9, (r, g, b) => [r, g, b]),
      );
      const same = await lutDiff(false);
      ok(same.max <= 3, `a .cube file that changes nothing changes nothing (${same.max} levels at most)`);
      await load(
        'negative.cube',
        cube(5, (r, g, b) => [1 - r, 1 - g, 1 - b]),
      );
      const neg = await lutDiff(true);
      ok(neg.max <= 3, `a .cube file that makes a negative makes a negative (${neg.max} levels off at most)`);
      await load('curve.cube', 'LUT_1D_SIZE 3\n1 1 1\n.5 .5 .5\n0 0 0\n');
      const one = await lutDiff(true);
      ok(one.max <= 3, `the one-line-per-step kind of .cube works too (${one.max})`);
      await load('broken.cube', 'LUT_3D_SIZE 9\n0 0 0\nhello\n');
      const said = await p.evaluate(() => document.body.innerText.match(/[^\n]*(\.cube|line \d+)[^\n]*/gi)?.join(' | ') || '');
      ok(/line|numbers|cube/i.test(said), `a broken file is refused in plain words (${said.slice(0, 90)})`);
      ok((await lutDiff(true)).max <= 3, 'and the look that was loaded before stays');
      await p.waitForTimeout(700);
      await p.reload();
      await p.waitForSelector('.node');
      await p.waitForTimeout(1500);
      const back = await p.evaluate(async id => (await import('./js/packs/colour-tools.js')).LUTS.get(id)?.name, ids.l);
      ok(/curve/.test(back), `the .cube file is still there after a reload (${back})`);

      await p.evaluate(id => window.__flux.editor.openSettings(id), ids.w);
      await p.waitForTimeout(400);
      const disc = p.locator('.wh-disc').first();
      await disc.scrollIntoViewIfNeeded();
      const r = await disc.boundingBox();
      ok(r && r.width > 90, `the wheels are big enough for a thumb (${r && Math.round(r.width)} px)`);
      const cx = r.x + r.width / 2,
        cy = r.y + r.height / 2,
        lift = () => p.evaluate(id => (({ liftx, lifty }) => [liftx, lifty])(window.__flux.graph.nodes.get(id).params), ids.w);
      await p.mouse.move(cx, cy);
      await p.mouse.down();
      await p.mouse.move(cx + 25, cy - 20, { steps: 5 });
      await p.mouse.up();
      const moved = await lift();
      ok(Math.hypot(...moved) > 0.1, `dragging a wheel moves its colour (${moved.map(v => v.toFixed(2))})`);
      await p.waitForTimeout(500);
      await p.mouse.dblclick(cx, cy);
      await p.waitForTimeout(100);
      const reset = await lift();
      ok(Math.hypot(...reset) < 1e-6, 'a double tap puts it back to neutral');
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }

    if (!only || only === 'song') {
      console.log('Audio file: loads, plays, drives sliders, stops when it should, and comes back');
      const p = await page(b, url, { viewport: { width: 900, height: 700 } });
      // two seconds of one pitch, as a WAV file
      const wav = hz => {
        const rate = 22050,
          n = rate * 2,
          buf = Buffer.alloc(44 + n * 2);
        buf.write('RIFF', 0);
        buf.writeUInt32LE(36 + n * 2, 4);
        buf.write('WAVEfmt ', 8);
        buf.writeUInt32LE(16, 16);
        buf.writeUInt16LE(1, 20);
        buf.writeUInt16LE(1, 22);
        buf.writeUInt32LE(rate, 24);
        buf.writeUInt32LE(rate * 2, 28);
        buf.writeUInt16LE(2, 32);
        buf.writeUInt16LE(16, 34);
        buf.write('data', 36);
        buf.writeUInt32LE(n * 2, 40);
        for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin((i / rate) * hz * 2 * Math.PI) * 20000), 44 + i * 2);
        return buf;
      };
      const ids = await p.evaluate(() => {
        const f = window.__flux,
          g = f.graph;
        for (const id of [...g.nodes.keys()]) g.remove(id);
        g.cfg.height = 180;
        const a = g.add('audiofile', { x: 0, y: 40, params: { vol: 0 } }),
          i = g.add('audioin', { x: 0, y: 240 }),
          s = g.add('gradient', { x: 260, y: 40 }),
          o = g.add('output', { x: 520, y: 40 });
        g.connect(s.id, o.id, 0);
        f.editor.sync();
        return { a: a.id, i: i.id };
      });
      const load = async (id, file) => {
        await p.evaluate(id => window.__flux.editor.openSettings(id), id);
        const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('button[data-action="loadsong"]')]);
        await fc.setFiles(file);
        await p
          .waitForFunction(({ id, name }) => window.__flux.inputs.songs.get(id)?.name === name, { id, name: file.name }, { timeout: 15000 })
          .catch(() => {});
        await p.waitForTimeout(700);
      };
      const read = () =>
        p.evaluate(({ a }) => {
          const f = window.__flux,
            m = f.inputs.songs.get(a),
            fr = f.inputs.audioFrame('song', f.runner.t + Math.random() * 1e-6, a),
            top = fr.f.indexOf(Math.max(...fr.f)) * fr.binHz;
          return m && { paused: m.el.paused, ct: m.el.currentTime, muted: m.el.muted, top, rms: fr.rms, v: f.runner.vals.get(a) };
        }, ids);
      await load(ids.a, { name: 'low.wav', mimeType: 'audio/wav', buffer: wav(110) });
      const lo = await read();
      ok(lo && !lo.paused && lo.ct > 0, 'the file loads and plays');
      ok(lo && lo.muted && lo.rms > 0.1, 'at volume 0 it is silent but still drives the picture');
      ok(lo && Math.abs(lo.top - 110) < 60, `the loudest pitch is the one in the file (${lo && Math.round(lo.top)} Hz)`);
      ok(lo && lo.v > 0.3, `a low note reads as bass (${lo && lo.v?.toFixed(2)})`);
      await load(ids.a, { name: 'high.wav', mimeType: 'audio/wav', buffer: wav(6000) });
      const hi = await read();
      ok(
        hi && Math.abs(hi.top - 6000) < 200 && hi.v < 0.1,
        `another file takes its place, and a high note is not bass (${hi && hi.v?.toFixed(2)})`,
      );
      const shared = await p.evaluate(({ i }) => {
        const n = window.__flux.graph.nodes.get(i);
        n.params.src = window.__flux.editor.constructor && 4;
        return true;
      }, ids);
      await p.waitForTimeout(300);
      ok(shared && (await p.evaluate(({ i }) => window.__flux.runner.vals.get(i) > 0.1, ids)), 'Audio in can listen to the same file');
      const songState = () => p.evaluate(({ a }) => window.__flux.inputs.songs.get(a)?.el.paused, ids);
      await p.evaluate(() => document.querySelector('#pause').click());
      await p.waitForTimeout(200);
      const held = await songState();
      await p.evaluate(() => document.querySelector('#pause').click());
      await p.waitForTimeout(400);
      ok(held === true && (await songState()) === false, 'Pause stops the music with the picture, and Play starts both');
      await p.evaluate(({ a }) => (window.__flux.graph.nodes.get(a).params.play = false), ids);
      await p.waitForTimeout(300);
      ok((await songState()) === true, 'turning Play off on the node stops it');
      await p.evaluate(({ a }) => (window.__flux.graph.nodes.get(a).params.play = true), ids);
      await p.waitForTimeout(1800);
      ok((await songState()) === false, 'and turning it on starts it again');
      await p.evaluate(id => window.__flux.editor.openSettings(id), ids.a);
      const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('button[data-action="loadsong"]')]);
      await fc.setFiles({ name: 'notes.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('this is not music') });
      await p.waitForTimeout(1200);
      ok(await p.evaluate(() => /couldn’t be read/.test(document.body.innerText)), 'a file that is not sound is refused in plain words');
      await p.reload();
      await p.waitForSelector('.node');
      await p.waitForTimeout(1500);
      await p.mouse.click(450, 500);
      await p.waitForTimeout(700);
      const again = await p.evaluate(({ a }) => window.__flux.inputs.songs.get(a)?.name, ids);
      ok(again === 'high.wav', `the file is still there after a reload (${again})`);
      const gone = await p.evaluate(async ({ a, i }) => {
        const f = window.__flux,
          m = f.inputs.songs.get(a);
        f.graph.remove(a);
        f.graph.remove(i);
        f.editor.sync();
        await new Promise(r => setTimeout(r, 1300));
        return m?.el.paused;
      }, ids);
      ok(gone === true, 'taking the nodes away stops the music');
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }

    if (!only || only === 'script') {
      console.log('Script: the language, moving other nodes, mistakes by line, and nothing it can break');
      const p = await page(b, url, { viewport: { width: 900, height: 700 } });
      const lang = await p.evaluate(async () => {
        const { compileScript, slidersOf } = await import('./js/script.js');
        const go = (src, frames = 1, sig = {}) => {
          const run = compileScript(src),
            mem = Object.create(null);
          let v,
            t = 0;
          const env = { time: 0, dt: 0.1, bpm: 120, ...sig };
          const host = { vars: k => (Object.hasOwn(env, k) ? env[k] : undefined), calls: {} };
          for (let i = 0; i < frames; i++) ((env.time = t), (v = run(mem, host, {})), (t += 0.1));
          return v;
        };
        const err = src => {
          try {
            go(src);
            return null;
          } catch (e) {
            return { line: e.line, msg: e.message };
          }
        };
        return {
          sum: go('out = 2 + 3 * 4 - 6 / 2'),
          pow: go('out = -2 ^ 2 + 2 ^ 3 ^ 1'),
          keep: go('keep n = 0\nn += 1\nout = n', 5),
          loop: go('x = 0\nfor i = 1 to 10 { x += i }\nout = x'),
          rep: go('x = 1\nrepeat 5 { x = x * 2 }\nout = x'),
          brk: go('x = 0\nwhile true { x++\n if x >= 7 { break } }\nout = x'),
          fn: go('fn fib(n) { if n < 2 { return n }\n return fib(n - 1) + fib(n - 2) }\nout = fib(10)'),
          local: go('x = 1\nfn f(x) { x = 9\n return x }\nout = f(2) * 10 + x'),
          tern: go('out = 3 > 2 and not (1 == 2) ? 5 : 6'),
          elif: go('x = 2\nif x == 1 { out = 1 } else if x == 2 { out = 22 } else { out = 3 }'),
          every: go('keep n = 0\nif every(0.5) { n += 1 }\nout = n', 21),
          hit: go('keep n = 0\nkeep k = 0\nk += 1\nif hit(k % 2, 0.5) { n += 1 }\nout = n', 5),
          col: go('out = colour(0, 1, 1)'),
          div: go('out = 5 / 0'),
          sliders: slidersOf('slider speed = 1 // 0, 4 "How fast"\nslider b = 3 // 9, 2'),
          forever: err('x = 1\nwhile true { x += 1 }'),
          self: err('fn f() { return f() }\nout = f()'),
          typo: err('a = 1\n\nb = speeed * 2'),
          brace: err('if 1 > 0 {\n out = 1'),
          junk: err('out = 1\nout = 3 $ 4'),
          one: err('x = 1\nif x = 1 { out = 2 }'),
          outside: ['window', 'document', 'fetch("x")', 'eval("1")', 'constructor', '__proto__', 'this', 'localStorage'].map(
            s => !!err('out = ' + s),
          ),
        };
      });
      ok(lang.sum === 11 && lang.pow === 4, `sums in the right order (${lang.sum}, ${lang.pow})`);
      ok(lang.keep === 5 && lang.loop === 55 && lang.rep === 32 && lang.brk === 7, 'remembering, for, repeat, while and break');
      ok(lang.fn === 55 && lang.local === 91, `functions, with names of their own (${lang.fn}, ${lang.local})`);
      ok(lang.tern === 5 && lang.elif === 22, 'choices');
      ok(lang.every === 4 && lang.hit === 2, `every() and hit() fire once each time (${lang.every}, ${lang.hit})`);
      ok(lang.col === '#ff0000' && lang.div === 0, 'colours, and dividing by nothing is nothing');
      ok(
        lang.sliders.length === 2 && lang.sliders[0].label === 'How fast' && lang.sliders[0].max === 4 && lang.sliders[1].min === 2,
        'slider lines become sliders',
      );
      ok(/never finishes/.test(lang.forever?.msg) && /never stops/.test(lang.self?.msg), 'a script that would never finish is stopped');
      ok(
        lang.typo?.line === 3 &&
          lang.junk?.line === 2 &&
          lang.one?.line === 2 &&
          /==/.test(lang.one?.msg) &&
          /closed/.test(lang.brace?.msg),
        `mistakes are named by line (${lang.typo?.line}, ${lang.junk?.line}, ${lang.one?.line})`,
      );
      ok(lang.outside.every(Boolean), 'a script can’t reach the page, the network, storage or the browser’s own code');

      const r = await p.evaluate(() => {
        const f = window.__flux,
          g = f.graph,
          out = {};
        for (const id of [...g.nodes.keys()]) g.remove(id);
        g.cfg.height = 180;
        const s = g.add('gradient', { x: 0, y: 40 }),
          bl = g.add('bloom', { x: 260, y: 40 }),
          o = g.add('output', { x: 520, y: 40 }),
          sc = g.add('script', { x: 0, y: 240 });
        g.connect(s.id, bl.id, 0);
        g.connect(bl.id, o.id, 0);
        f.editor.sync();
        const frame = (n = 1) => {
          for (let i = 0; i < n; i++) f.runner.frame(1 / 30, new Set());
        };
        const eff = (n, k) => f.runner.effective(n, f.editor.constructor.NODE_TYPES?.[n.type] || f.types?.[n.type] || {}, 180)[k];
        const driven = () => f.runner.driven?.get(sc.id)?.get(bl.id);
        frame(3);
        out.starts = f.runner.vals.get(sc.id);
        sc.params.code = 'set("Bloom glow", "Amount", 99)\nout = 0.25';
        frame();
        out.top = driven();
        out.v = f.runner.vals.get(sc.id);
        out.kept = bl.params.amount;
        sc.params.code = 'set("Bloom glow", "Nonsense", 1)';
        frame();
        out.bad = f.editor.graph.nodes.get(sc.id) && [...document.querySelectorAll('.node.has-err')].length;
        out.released = !driven();
        f.editor.refreshAll?.();
        out.bad = document.querySelectorAll('.node.has-err').length;
        sc.params.code = 'set("Bloom glow", "Amount", 0.5)\nout = 1';
        frame();
        out.again = !!driven();
        sc.bypass = true;
        frame();
        out.bypass = !driven();
        sc.bypass = false;
        frame();
        g.remove(sc.id);
        f.editor.sync();
        frame();
        out.removed = !driven();
        void eff;
        // every example runs
        out.examples = [];
        const T = g.add('script', { x: 0, y: 240 });
        return { ...out, id: T.id };
      });
      ok(r.starts >= 0 && r.starts <= 1, `it runs as soon as it is added (${r.starts?.toFixed(2)})`);
      ok(
        r.top && Object.values(r.top)[0] < 99 && r.v === 0.25,
        `set() moves another node’s slider, no further than it goes (${JSON.stringify(r.top)})`,
      );
      ok(r.kept !== undefined && r.kept !== Object.values(r.top || {})[0], 'the slider’s own setting is left as it was');
      ok(r.released && r.bad === 1, 'a setting that isn’t there is a mistake shown on the node, and lets go of the slider');
      ok(r.again && r.bypass && r.removed, 'switching the script off or deleting it lets go too');

      const ex = await p.evaluate(async id => {
        const f = window.__flux,
          n = f.graph.nodes.get(id),
          { SCRIPT_NODES, scriptStatus } = await import('./js/packs/script-node.js'),
          res = [];
        for (const t of SCRIPT_NODES[0].templates) {
          n.params.code = t.code;
          for (let i = 0; i < 4; i++) f.runner.frame(1 / 30, new Set());
          const s = scriptStatus.get(n);
          res.push([t.n, s.ok, s.errors[0]?.msg]);
        }
        f.editor.sync();
        n.params.code = 'slider fresh = 2 // 0, 4 "How fast"\nprint("hello", fresh)\nout = fresh / 4';
        f.editor.openSettings(id);
        await new Promise(r => setTimeout(r, 500));
        return { res, text: document.querySelector('#inspector').innerText, v: f.runner.vals.get(id) };
      }, r.id);
      ok(
        ex.res.every(e => e[1]),
        'every example runs' + ex.res.filter(e => !e[1]).map(e => ` (${e[0]}: ${e[2]})`),
      );
      ok(/how fast/i.test(ex.text) && ex.v === 0.5, `a slider line puts a slider on the panel (${ex.v})`);
      ok(/hello 2/.test(ex.text), 'print() shows under the script');
      await p.fill('#inspector textarea', 'out = 1\nout = oops');
      await p.waitForTimeout(900);
      const msg = await p.evaluate(() => document.querySelector('.code-errs')?.innerText);
      ok(/2/.test(msg) && /oops/.test(msg), `a typing mistake is explained (${msg?.slice(0, 80)})`);
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }

    if (!only || only === 'melt') {
      console.log('Melting shapes and Blobs: shapes join, carve and light up; particles become liquid');
      const p = await page(b, url, { viewport: { width: 900, height: 700 } });
      const r = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph,
          out = {};
        window.requestAnimationFrame = () => 0;
        await new Promise(r => setTimeout(r, 100));
        for (const id of [...g.nodes.keys()]) g.remove(id);
        g.cfg.height = 120;
        const m = g.add('meltshapes', {
            params: {
              aa: 0,
              s1: 1,
              s2: 1,
              s3: 0,
              s4: 0,
              z1: 0.5,
              z2: 0.5,
              balls: 0,
              move: 4,
              spin: 0,
              turn: 0,
              elev: 0,
              orbit: 0,
              mat: 4,
              apart: 0.95,
              melt: 0,
              bg1: '#000000',
              bg2: '#000000',
              c1: '#ff0000',
              c2: '#0000ff',
            },
          }),
          o = g.add('output', { params: { grain: 0 } });
        g.connect(m.id, o.id, 0);
        const { W, H } = g.size();
        const shot = () => {
          f.runner.paused = true;
          f.runner.t = 1;
          f.runner.frame(1 / 30, new Set());
          return f.eng.snapshot(f.runner.res.get(m.id), W, H).data;
        };
        const at = (d, x, y) => {
          const i = (Math.floor(y * H) * W + Math.floor(x * W)) * 4;
          return [d[i], d[i + 1], d[i + 2]];
        };
        const lit = d => {
          let n = 0;
          for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 60) n++;
          return n / (d.length / 4);
        };
        const apart = shot();
        out.gap = at(apart, 0.5, 0.5);
        out.apart = lit(apart);
        m.params.melt = 0.9;
        const joined = shot();
        out.bridge = at(joined, 0.5, 0.5);
        m.params.melt = 0;
        m.params.how = 1;
        m.params.apart = 0.5;
        const carved = shot();
        out.carved = lit(carved);
        m.params.how = 0;
        m.params.s2 = 0;
        out.whole = lit(shot());
        // every shape and every material draws something that is not flat
        out.shapes = [];
        for (let k = 1; k <= 10; k++) {
          m.params.s1 = k;
          out.shapes.push(lit(shot()));
        }
        m.params.s1 = 1;
        m.params.bg1 = '#445566';
        out.mats = [];
        for (let k = 0; k < 6; k++) {
          m.params.mat = k;
          const d = shot(),
            v = new Set();
          for (let x = 0.4; x < 0.6; x += 0.01) v.add(at(d, x, 0.5).join());
          out.mats.push(v.size);
        }
        g.remove(m.id);

        const e = g.add('popemitprim', { params: { shape: 0, scale: 1, rate: 300, life: 4, speed: 0.1 } }),
          s = g.add('popsystem', { params: { gravity: 0 } }),
          bl = g.add('popblobs', { params: { bg: 2, bgc: '#000000', cmode: 1, col: '#ff2020', mat: 4 } });
        g.connect(e.id, s.id, 0);
        g.connect(s.id, bl.id, 0);
        g.connect(bl.id, o.id, 0);
        f.runner.paused = false;
        for (let i = 0; i < 30; i++) f.runner.frame(1 / 30, new Set());
        const blob = () => f.eng.snapshot(f.runner.res.get(bl.id), W, H).data;
        const b1 = blob();
        out.blob = lit(b1);
        let red = 0,
          blue = 0;
        for (let i = 0; i < b1.length; i += 4) ((red += b1[i]), (blue += b1[i + 2]));
        out.red = red > blue * 1.5;
        bl.params.size = 0.25;
        f.runner.frame(1 / 30, new Set());
        out.bigger = lit(blob());
        g.cfg.height = 240;
        f.runner.frame(1 / 30, new Set());
        g.cfg.height = 120;
        f.runner.frame(1 / 30, new Set());
        out.resized = lit(blob());
        g.remove(bl.id);
        f.runner.frame(1 / 30, new Set());
        out.gl = f.eng.gl.getError();
        out.errors = [...f.runner.errors].map(id => g.nodes.get(id)?.type);
        return out;
      });
      ok(Math.max(...r.gap) < 30 && r.apart > 0.02, 'with no melting, two balls stand apart');
      ok(Math.max(...r.bridge) > 60, `with melting, a neck joins them (${r.bridge})`);
      ok(r.bridge[0] > 20 && r.bridge[2] > 20, 'and their two colours run together in it');
      ok(
        r.carved < r.whole * 0.9 && r.carved > 0.01,
        `one shape can carve a bite out of another (${r.carved.toFixed(3)} of ${r.whole.toFixed(3)})`,
      );
      ok(
        r.shapes.every(v => v > 0.01),
        `all ten shapes draw (${r.shapes.map(v => v.toFixed(2))})`,
      );
      ok(
        r.mats.every(n => n > 5),
        `all six materials are shaded, not flat (${r.mats})`,
      );
      ok(r.blob > 0.01 && r.red, `particles become blobs in the colour asked for (${r.blob.toFixed(3)})`);
      ok(r.bigger > r.blob * 1.3, `bigger drops cover more (${r.bigger.toFixed(3)})`);
      ok(r.resized > 0.02, 'and they survive a change of size');
      ok(r.gl === 0 && r.errors.length === 0, 'no graphics errors' + (r.errors.length ? ': ' + r.errors : ''));
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }

    // the three big picture-to-3D nodes: one section each, so they can run side by side
    const THREE = [
      ['tides', 'fracturedtides', 'Fractured Tides', [1], [4, 5], { count: 10000 }],
      ['vbloom', 'vectorbloom', 'Vector Bloom', [1, 2], [5, 6], { count: 3000, dots: 4000, levels: 4 }],
      ['sew', 'embroidery', 'Spectral Embroidery', [1], [6, 7], { count: 12000 }],
      ['cells', 'spatialcells', 'Spatial Cell Decomposition', [3, 4], [], { dens: 20000 }],
    ];
    for (const [key, type, label, geoOuts, sigs, small] of THREE) {
      if (only && only !== key) continue;
      console.log(`${label}: draws any picture, every dot and every setting works`);
      const p = await page(b, url, { viewport: { width: 900, height: 700 } });
      const r = await p.evaluate(
        async ({ type, geoOuts, sigs, small }) => {
          const f = window.__flux,
            { Graph } = await import('./js/graph.js'),
            { NODE_TYPES } = await import('./js/nodes.js'),
            { encodeGraph, decodeGraph } = await import('./js/share.js'),
            g = f.graph,
            out = { bad: [] };
          window.requestAnimationFrame = () => 0;
          await new Promise(r => setTimeout(r, 100));
          for (const id of [...g.nodes.keys()]) g.remove(id);
          g.cfg.height = 120;
          const def = NODE_TYPES[type],
            m = g.add('media', { params: { scene: 0 } }),
            n = g.add(type, { params: { ...small } }),
            o = g.add('output', { params: { grain: 0 } });
          g.connect(m.id, n.id, 0);
          g.connect(n.id, o.id, 0);
          const { W, H } = g.size();
          let t = 3;
          const run = (k = 1) => {
            f.runner.paused = false;
            for (let i = 0; i < k; i++) {
              f.runner.t = t += 1 / 30;
              f.runner.frame(1 / 30, new Set());
            }
            for (const id of f.runner.errors) out.bad.push(g.nodes.get(id)?.type);
          };
          const look = id => {
            const d = f.eng.snapshot(f.runner.res.get(id), W, H).data;
            let lit = 0,
              white = 0,
              sum = 0;
            for (let i = 0; i < d.length; i += 4) {
              const v = d[i] + d[i + 1] + d[i + 2];
              if (v > 30) lit++;
              if (v > 740) white++;
              sum += v;
            }
            const N = d.length / 4;
            return { lit: lit / N, white: white / N, sum: sum / N, d };
          };
          run(6);
          const first = look(n.id);
          out.first = { lit: first.lit, white: first.white };
          // it moves by itself, with a still picture going in
          run(8);
          const later = look(n.id);
          let diff = 0;
          for (let i = 0; i < first.d.length; i++) diff += Math.abs(first.d[i] - later.d[i]);
          out.moves = diff / first.d.length;
          // every other dot on the right gives something
          out.outs = [];
          const rn = g.add('g3render', { params: { bgmode: 0, bg: '#000000', floor: false, glow: 0, grain: 0 } });
          g.connect(rn.id, o.id, 0);
          run(2);
          out.empty = look(o.id).lit;
          for (let i = 1; i < def.outPorts.length; i++) {
            const geo = geoOuts.includes(i);
            if (geo) (g.connect(n.id, rn.id, 0, i), g.connect(rn.id, o.id, 0));
            else g.connect(n.id, o.id, 0, i);
            run(4);
            out.outs.push([def.outPorts[i], +look(o.id).lit.toFixed(3)]);
          }
          g.remove(rn.id);
          g.connect(n.id, o.id, 0);
          // a signal in either signal dot changes the picture
          out.sig = [];
          for (const s of sigs) {
            run(6);
            const c = g.add('lfo', { params: {} }),
              seen = [],
              render = def.render;
            const joined = !!g.connect(c.id, n.id, s);
            def.render = q => (seen.push(q.sig(s)), render(q));
            run(6);
            def.render = render;
            out.sig.push(joined && seen.length > 0 && seen.every(Number.isFinite) && new Set(seen).size > 1);
            g.disconnect(n.id, s);
            g.remove(c.id);
          }
          // saved, shared and copied, with its extra wires kept
          const tap = g.add('blur', {});
          g.connect(n.id, tap.id, 0, def.outPorts.length - 1);
          const json = JSON.parse(JSON.stringify(g.toJSON())),
            back = Graph.from(json).nodes.get(tap.id),
            shared = Graph.from(await decodeGraph('#' + (await encodeGraph(json)))).nodes.get(tap.id);
          out.saved = back.from?.[0] === def.outPorts.length - 1 && back.inputs[0] === n.id;
          out.shared = shared.from?.[0] === def.outPorts.length - 1;
          g.remove(tap.id);
          const c = g.clone(n.id);
          g.connect(c.id, o.id, 0);
          run(3);
          out.copy = look(c.id).lit;
          g.remove(c.id);
          g.connect(n.id, o.id, 0);
          n.bypass = true;
          run(1);
          const by = look(o.id),
            src = look(m.id);
          out.bypass = Math.abs(by.sum - src.sum);
          n.bypass = false;
          // presets, then both ends of every setting
          const base = { ...n.params };
          for (const q of def.presets) {
            Object.assign(n.params, base, q.p, small);
            run(2);
            if (look(n.id).lit < 0.002) out.bad.push('preset ' + q.n);
          }
          Object.assign(n.params, base);
          g.cfg.height = 60;
          for (const q of def.params) {
            if (['count', 'dots', 'dens'].includes(q.k)) continue;
            const ends =
              q.t === 'range' ? [q.min, q.max] : q.t === 'select' ? q.opts.map((_, i) => i) : q.t === 'bool' ? [false, true] : [];
            for (const v of ends) {
              n.params[q.k] = v;
              const was = out.bad.length;
              run(1);
              if (out.bad.length > was) out.bad.push(`${q.k}=${v}`);
            }
            n.params[q.k] = base[q.k];
          }
          g.cfg.height = 120;
          run(2);
          out.after = look(n.id).lit;
          g.connect(m.id, o.id, 0);
          g.remove(n.id);
          run(2);
          out.gl = f.eng.gl.getError();
          return out;
        },
        { type, geoOuts, sigs, small },
      );
      ok(
        r.first.lit > 0.01 && r.first.white < 0.35,
        `it draws the picture without burning it out (${r.first.lit.toFixed(2)} lit, ${r.first.white.toFixed(2)} white)`,
      );
      ok(r.moves > 0.05, `a still picture is alive (${r.moves.toFixed(2)})`);
      ok(
        r.empty < 0.001 && r.outs.every(q => q[1] > 0.001),
        `every other output gives something (${r.outs.map(q => q.join(' ')).join(', ')})`,
      );
      if (sigs.length) ok(r.sig.every(Boolean), 'signals plug into sound and control, and arrive there');
      ok(r.saved && r.shared, 'a wire from an extra output is kept in saves and in share links');
      ok(r.copy > 0.01, 'a copy of it draws too');
      ok(r.bypass < 1, 'switched off, the picture passes straight through');
      ok(r.after > 0.005, 'it is fine after every setting has been to both ends');
      ok(r.bad.length === 0, 'no setting or preset breaks it' + (r.bad.length ? ': ' + [...new Set(r.bad)].slice(0, 8) : ''));
      ok(r.gl === 0, 'no graphics errors, also after deleting it');
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }

    // two halves that can run side by side: what it is, then every control
    for (const half of ['cells2', 'cells3']) {
      if (only && only !== half) continue;
      console.log(
        'Spatial Cell Decomposition: ' + (half === 'cells2' ? 'whole at 0, still boxes, turning pieces' : 'every control does something'),
      );
      const p = await page(b, url, { viewport: { width: 900, height: 700 } });
      const r = await p.evaluate(async half => {
        const f = window.__flux,
          { NODE_TYPES } = await import('./js/nodes.js'),
          { shown } = await import('./js/kit.js'),
          { cutUp } = await import('./js/packs/cells-3d.js'),
          g = f.graph,
          out = { idle: [], whole: [], near: [] };
        window.requestAnimationFrame = () => 0;
        await new Promise(r => setTimeout(r, 100));
        for (const id of [...g.nodes.keys()]) g.remove(id);
        g.cfg.height = half === 'cells2' ? 240 : 100;
        const def = NODE_TYPES.spatialcells,
          m = g.add('noise', {}),
          n = g.add('spatialcells', {}),
          o = g.add('output', { params: { grain: 0 } });
        g.connect(m.id, n.id, 0);
        g.connect(n.id, o.id, 0);
        // a picture with something different everywhere, which can be told to change
        let turnTo = 0;
        const was = NODE_TYPES.noise.render;
        NODE_TYPES.noise.render = c =>
          c.eng.pass(
            'test:chart',
            `#version 300 es
            precision highp float; in vec2 vUv; out vec4 o; uniform float uK;
            void main(){ vec2 u=uK>.5?vUv.yx:vUv; float s=step(.5,fract((u.x*u.x*9.+u.y*4.)*2.)); o=vec4(u.x,u.y,s*.6+.2,1.); }`,
            c.out,
            { uK: turnTo },
          );
        const base = { ...n.params };
        let t = 3;
        const run = (k = 1) => {
          f.runner.paused = false;
          for (let i = 0; i < k; i++) {
            f.runner.t = t += 1 / 30;
            f.runner.frame(1 / 30, new Set());
          }
        };
        const { W, H } = g.size(),
          pic = id => f.eng.snapshot(f.runner.res.get(id), W, H).data.slice(),
          diff = (a, b) => {
            let s = 0,
              top = 0;
            for (let i = 0; i < a.length; i++) {
              const d = Math.abs(a[i] - b[i]);
              s += d;
              if (d > top) top = d;
            }
            return [s / a.length, top];
          },
          st = () => f.runner.states.get(n.id),
          // the part of the table that places the boxes, and the part that places the pictures inside them
          boxes = () =>
            st().cur.cells.flatMap((x, i) => [
              ...st().data.slice(i * 36 + 16, i * 36 + 28),
              st().data[i * 36 + 31],
              st().data[i * 36 + 32],
            ]),
          pieces = () => st().cur.cells.map((x, i) => [...st().data.slice(i * 36 + 4, i * 36 + 16)]);
        run(3);
        out.n = st().n;
        out.sizes = (q => Math.max(...q) / Math.min(...q))(st().cur.cells.map(x => (x.u1 - x.u0) * (x.v1 - x.v0)));
        out.cover = st().cur.cells.reduce((s, x) => s + (x.u1 - x.u0) * (x.v1 - x.v0), 0);
        const b0 = boxes(),
          p0 = pieces(),
          a0 = pic(n.id);
        run(20);
        const b1 = boxes(),
          p1 = pieces();
        out.still = Math.max(...b0.map((v, i) => Math.abs(v - b1[i])));
        const gone = p0.map((q, i) => Math.max(...q.map((v, k) => Math.abs(v - p1[i][k]))));
        out.turning = gone.filter(v => v > 1e-3).length / gone.length;
        out.paces = new Set(gone.map(v => v.toFixed(3))).size;
        out.open = diff(pic(n.id), pic(m.id))[0];
        out.moves = diff(pic(n.id), a0)[0];
        if (half === 'cells2') {
          // whole again at 0, in every mode, way of cutting and kind of lattice
          for (const q of [
            {},
            { mode: 1 },
            { mode: 2 },
            { kind: 1, cells: 200 },
            { kind: 3 },
            { kind: 4 },
            ...[1, 2, 3, 4].map(lattice => ({ lattice, sep: 1, crot: 90, cdisp: 1, expl: 1 })),
            { iscale: 0.5, pivot: 5, fit: true, fov: 90 },
          ]) {
            Object.assign(n.params, base, q, { master: 0 });
            run(2);
            out.whole.push(diff(pic(n.id), pic(m.id))[1]);
            // and just above 0 the pieces themselves still make the picture: no seam, no gap, nothing out of place
            n.params.master = 1e-5;
            n.params.wvis = 0;
            run(1);
            out.near.push(diff(pic(n.id), pic(m.id)));
          }
          // and when the cycle brings them home, every piece is
          Object.assign(n.params, base);
          run(1);
          st().clock = base.period * (1.02 - 0.36);
          run(1);
          out.home = Math.max(...st().cur.cells.map(x => x.a));
          // a changed picture is the new picture, at once
          turnTo = 1;
          n.params.master = 0;
          run(1);
          out.fresh = diff(pic(n.id), pic(m.id))[1];
          n.params.master = 1;
          // each piece shows its own part: straight on, turned nowhere, seen through the picture's own colours
          turnTo = 0;
          // detail makes small boxes
          const busy = (u0, v0, u1) => (u0 + u1 < 1 ? 0.9 : 0.02),
            C = cutUp({ ...base, vary: 0 }, 1.5, busy).cells;
          out.detail = C.filter(x => x.u0 + x.u1 < 1).length / C.length;
          // the maps: each one changes the picture, and a black mask keeps it whole
          out.maps = [];
          for (let i = 1; i < 6; i++) {
            Object.assign(n.params, base);
            st().clock = 2;
            st().rot = 4;
            run(6);
            const a = pic(n.id),
              ramp = g.add('noise', {});
            g.connect(ramp.id, n.id, i);
            [st().clock, st().rot, t] = [2, 4, t - 6 / 30];
            run(6);
            out.maps.push([def.inputNames[i], +diff(pic(n.id), a)[0].toFixed(2)]);
            g.disconnect(n.id, i);
            g.remove(ramp.id);
          }
        } else {
          // every control changes the picture where it is on show
          const need = {
            sens: {},
            hdiv: { kind: 3 },
            vdiv: { kind: 3 },
            dens: { mode: 1 },
            psize: { mode: 1 },
            layers: { mode: 2 },
            fit: { clip: true },
            pivot: { clip: false },
            period: {},
            stagger: { anim: 2 },
            levels: {},
            touch: null,
            // where the boxes go has a test of its own
            where: null,
            spots: null,
            wtint: null,
            wsens: null,
            whold: null,
            rest: null,
            quality: null,
            sync: {},
          };
          const shot = q => {
            Object.assign(n.params, base, q);
            run(1);
            const S = st();
            S.clock = 10.2;
            S.rot = 9;
            S.cur.cells.forEach(x => (x.k = 1));
            f.runner.t = t = 50;
            run(3);
            return pic(n.id);
          };
          for (const q of def.params) {
            if (q.t === 'group' || need[q.k] === null) continue;
            const on = need[q.k] || {};
            if (!shown(q, { ...base, ...on })) out.idle.push(q.k + ' hidden');
            const v =
              q.t === 'color'
                ? '#3060ff'
                : q.t === 'bool'
                  ? !base[q.k]
                  : q.t === 'select'
                    ? (on[q.k] ?? base[q.k]) + 1
                    : base[q.k] > (q.min + q.max) / 2
                      ? q.min
                      : q.max;
            const d = diff(shot(on), shot({ ...on, [q.k]: v }))[0];
            if (d < 0.02) out.idle.push(`${q.k} ${d.toFixed(3)}`);
          }
          // and every choice in every list is different from the others
          for (const q of def.params.filter(q => q.t === 'select' && need[q.k] !== null)) {
            const all = q.opts.map((_, i) => shot({ ...(q.k === 'pivot' ? { clip: false } : {}), [q.k]: i }));
            all.forEach((a, i) => all.slice(0, i).forEach((b, j) => diff(a, b)[0] < 0.02 && out.idle.push(`${q.k} ${i}=${j}`)));
          }
        }
        NODE_TYPES.noise.render = was;
        out.gl = f.eng.gl.getError();
        out.errors = [...f.runner.errors];
        return out;
      }, half);
      if (half === 'cells2') {
        ok(
          r.n === 64 && r.sizes > 4 && Math.abs(r.cover - 1) < 1e-6,
          `64 boxes of different sizes that cover the picture exactly (${r.sizes.toFixed(1)}x)`,
        );
        ok(r.open > 8 && r.moves > 1, `plugging a picture in is enough (${r.open.toFixed(1)}, ${r.moves.toFixed(1)})`);
        ok(r.still === 0, 'the boxes do not move at all');
        ok(r.turning > 0.9 && r.paces > 40, `the pieces turn, each at its own pace (${r.turning.toFixed(2)}, ${r.paces})`);
        ok(Math.max(...r.whole) <= 2, `at 0 it is the picture, pixel for pixel, whatever the settings (${r.whole})`);
        ok(
          r.near.every(q => q[0] < 0.5 && q[1] < 20),
          `and the pieces themselves meet without a seam (${r.near.map(q => q[1])})`,
        );
        ok(r.home === 0, 'and the cycle brings every piece home at once');
        ok(r.fresh <= 2, `a new picture shows at once (${r.fresh})`);
        ok(r.detail > 0.75, `boxes are small where there is detail (${r.detail.toFixed(2)})`);
        ok(
          r.maps.every(q => q[1] > 0.05),
          `all five maps do something (${r.maps.map(q => q.join(' ')).join(', ')})`,
        );
      } else ok(r.idle.length === 0, 'every control and every choice changes the picture' + (r.idle.length ? ': ' + r.idle : ''));
      ok(r.gl === 0 && r.errors.length === 0, 'no graphics errors' + (r.errors.length ? ': ' + r.errors : ''));
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }

    if (!only || only === 'cells4') {
      console.log('Spatial Cell Decomposition: boxes only where they are wanted');
      const p = await page(b, url, { viewport: { width: 1200, height: 900 } });
      const r = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph,
          { NODE_TYPES } = await import('./js/nodes.js'),
          { cutUp, readSpots } = await import('./js/packs/cells-3d.js'),
          out = {};
        window.raf = window.requestAnimationFrame;
        window.requestAnimationFrame = () => 0;
        await new Promise(r => setTimeout(r, 100));
        for (const id of [...g.nodes.keys()]) g.remove(id);
        g.cfg.height = 120;
        g.cfg.aspect = '16:9';
        const m = g.add('noise', {}),
          n = g.add('spatialcells', {}),
          o = g.add('output', { params: { grain: 0 } }),
          mask = g.add('noise', {});
        g.connect(m.id, n.id, 0);
        g.connect(n.id, o.id, 0);
        window.N = n;
        // a green square that stands still at the top left and a red one that goes to and fro on the right, on black or on a pattern
        let busy = 0;
        window.wasNoise = NODE_TYPES.noise.render;
        NODE_TYPES.noise.render = c =>
          c.eng.pass(
            'test:places',
            `#version 300 es
            precision highp float; in vec2 vUv; out vec4 o; uniform float uT,uB,uM; float sq(vec2 c,vec2 h){ vec2 d=abs(vUv-c); return step(d.x,h.x)*step(d.y,h.y); }
            void main(){ if(uM>.5){ o=vec4(vec3(step(.5,vUv.x)*step(vUv.y,.5)),1.); return; } vec3 b=uB>.5?vec3(.3,.4,.6)+.3*cos(vUv.x*40.)*cos(vUv.y*25.):vec3(0.);
              b=mix(b,vec3(.1,.9,.3),sq(vec2(.2,.8),vec2(.1,.12))); b=mix(b,vec3(.95,.15,.1),sq(vec2(.75+.05*sin(uT*9.),.35),vec2(.08,.14))); o=vec4(b,1.); }`,
            c.out,
            { uT: c.t, uB: busy, uM: c.node.id === mask.id ? 1 : 0 },
          );
        const base = { ...n.params };
        let t = 5;
        const { W, H } = g.size(),
          run = async (q, k = 12) => {
            Object.assign(n.params, base, q);
            // the small copy of the picture comes when the graphics chip is done with it, late on one that is slow
            let got = 0;
            for (let i = 0; i < k || (i < 90 && got < 5 && [1, 2, 4].includes(q.where)); i++) {
              f.runner.t = t += 0.06;
              f.runner.frame(0.06, new Set());
              // reading a dot back waits until the picture is truly done; finish() does not in Chrome
              f.eng.snapshot(f.runner.res.get(n.id), 1, 1);
              await new Promise(r => setTimeout(r, 15));
              if (f.runner.states.get(n.id).hold2?.fresh && i > 1) (got++, got === 5 && (k = Math.max(k, i + 12)));
            }
            const s = f.runner.states.get(n.id);
            return s.cur.cells.map(x => ({ u: (x.u0 + x.u1) / 2, v: (x.v0 + x.v1) / 2, ...x }));
          },
          pic = id => f.eng.snapshot(f.runner.res.get(id), W, H).data.slice(),
          near = (x, u, v, a, b) => x.u1 > u - a && x.u0 < u + a && x.v1 > v - b && x.v0 < v + b,
          green = x => near(x, 0.2, 0.8, 0.1, 0.12),
          red = x => near(x, 0.75, 0.35, 0.15, 0.16),
          tell = L => [L.filter(x => x.has).length, L.filter(x => x.has && green(x)).length, L.filter(x => x.has && red(x)).length];
        out.seen = () => f.runner.states.get(n.id).plain;
        out.def = base.where;
        out.all = tell(await run({ where: 0 }));
        out.subject = tell(await run({ where: 1 }));
        busy = 1;
        out.photo = tell(await run({ where: 1 }));
        out.plain = out.seen();
        delete out.seen;
        out.moves = tell(await run({ where: 2, whold: 0.3 }, 20));
        out.colour = tell(await run({ where: 4, wtint: '#22dd55' }));
        const spots = '0.55,0.1,0.3,0.4;0.05,0.6,0.2,0.3',
          L = await run({ where: 3, spots });
        out.kinds = [];
        for (const kind of [0, 1, 2, 3, 4]) {
          const { cells } = cutUp({ ...base, kind }, 1.78, () => 0.3, readSpots(spots)),
            A = q => q.reduce((s, x) => s + (x.u1 - x.u0) * (x.v1 - x.v0), 0),
            ins = cells.filter(x => !x.out),
            S = readSpots(spots);
          out.kinds.push(
            Math.abs(A(cells) - 1) < 1e-6 &&
              Math.abs(A(ins) - 0.18) < 1e-6 &&
              ins.length > 5 &&
              ins.every(x => S.some(q => x.u0 > q[0] - 1e-6 && x.u1 < q[2] + 1e-6 && x.v0 > q[1] - 1e-6 && x.v1 < q[3] + 1e-6)),
          );
        }
        out.spots = [L.filter(x => x.has).length, L.filter(x => x.has && x.out).length];
        // the part of the picture without boxes: there and flat, or not there; and the whole picture at 0 either way
        const still = f.runner.states.get(n.id);
        out.flat = still.cur.cells.every((x, i) => !x.out || still.data[i * 36 + 28] === 0);
        const lit = a => a.reduce((s, v, i) => s + (i % 4 < 3 ? v : 0), 0) / a.length,
          a = lit(pic(n.id));
        await run({ where: 3, spots, rest: 1 });
        out.hidden = [a, lit(pic(n.id))];
        await run({ where: 3, spots, rest: 1, master: 0 }, 2);
        const x = pic(n.id),
          y = pic(m.id);
        out.whole = x.reduce((s, v, i) => Math.max(s, Math.abs(v - y[i])), 0);
        g.connect(mask.id, n.id, 5);
        const K = await run({ where: 5 });
        out.mask = [K.filter(x => x.has).length, K.filter(x => x.has && (x.u1 < 0.5 || x.v0 > 0.5)).length, K.length];
        g.disconnect(n.id, 5);
        // a setting changed while the picture is being cut anew: the setting wins
        const S = f.runner.states.get(n.id);
        await run({ where: 0 }, 2);
        S.next = cutUp({ ...base, cells: 9 }, 1.78, () => 0.3);
        out.last = (await run({ where: 0, cells: 30 }, 20)).length;
        g.connect(m.id, n.id, 0);
        await run({ where: 3 }, 3);
        out.gl = f.eng.gl.getError();
        out.errors = [...f.runner.errors];
        f.editor.sync();
        window.requestAnimationFrame = window.raf;
        f.editor.select(n.id);
        f.editor.openInspector?.(n.id);
        return out;
      });
      const inspector = '#inspector .pad-cv';
      ok(r.def === 1 && r.all[0] === 64, 'a new one looks for the subject; the whole picture is still there to pick');
      ok(r.subject[1] > 0 && r.subject[2] > 0 && r.subject[0] < 45, `on a plain background only the subject gets boxes (${r.subject})`);
      ok(r.photo[0] === 64, `a picture that fills the frame is all subject (${r.photo[0]}, ${r.plain})`);
      ok(r.moves[2] > 0 && r.moves[1] === 0 && r.moves[0] - r.moves[2] < 3, `only what moves (${r.moves})`);
      ok(r.colour[1] > 0 && r.colour[2] === 0 && r.colour[0] - r.colour[1] < 3, `only one colour (${r.colour})`);
      ok(r.kinds.every(Boolean), `spots are filled exactly, in every way of cutting (${r.kinds})`);
      ok(r.spots[0] > 5 && r.spots[1] === 0 && r.flat, `boxes only in the spots, the rest lies still (${r.spots})`);
      ok(r.hidden[1] < r.hidden[0] * 0.6, `the rest can be hidden (${r.hidden.map(v => v.toFixed(0))})`);
      ok(r.whole <= 2, `and at 0 it is the whole picture all the same (${r.whole})`);
      ok(r.mask[0] > 0 && r.mask[1] === 0, `only where a mask is bright (${r.mask})`);
      ok(r.last === 30, `a changed setting is not undone by a cut that was waiting (${r.last})`);
      // drawing by hand, the way a person does it
      await p.locator('#inspector .insp-page-tab', { hasText: 'Where the boxes go' }).click();
      await p.locator(inspector).scrollIntoViewIfNeeded();
      const q = await p.locator(inspector).boundingBox(),
        drag = async (a, b) => {
          await p.mouse.move(q.x + q.width * a[0], q.y + q.height * a[1]);
          await p.mouse.down();
          await p.mouse.move(q.x + q.width * b[0], q.y + q.height * b[1], { steps: 4 });
          await p.mouse.up();
        },
        got = () => p.evaluate(() => window.N.params.spots);
      await drag([0.2, 0.2], [0.5, 0.6]);
      const one = await got();
      await drag([0.3, 0.3], [0.5, 0.4]);
      const moved = await got();
      await drag([0.05, 0.7], [0.15, 0.9]);
      const two = await got();
      await p.mouse.click(q.x + q.width * 0.5, q.y + q.height * 0.5);
      const less = await got();
      await p.locator('#inspector .pad-clear').click();
      const none = await got();
      ok(/^0\.2,0\.2,0\.3,0\.4$/.test(one), `a drag on the picture draws a spot (${one})`);
      ok(moved === '0.4,0.3,0.3,0.4', `dragging a spot moves it (${moved})`);
      ok(
        two.split(';').length === 2 && less.split(';').length === 1 && less.startsWith('0.05') && none === '',
        `a tap takes one away, and Clear all of them (${two} | ${less} | ${none})`,
      );
      const px = await p.evaluate(s => {
        const c = document.querySelector(s),
          d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        return [c.width / c.height, d.reduce((a, v, i) => a + (i % 4 < 3 ? v : 0), 0) / d.length];
      }, inspector);
      ok(Math.abs(px[0] - 1.78) < 0.05 && px[1] > 20, `it shows the picture that goes in (${px.map(v => v.toFixed(2))})`);
      ok(r.gl === 0 && r.errors.length === 0, 'no graphics errors' + (r.errors.length ? ': ' + r.errors : ''));
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }

    if (!only || only === 'data') {
      console.log('Data file: reads any table, draws every row, and moves sliders');
      const p = await page(b, url, { viewport: { width: 1200, height: 900 } });
      const read = await p.evaluate(async () => {
        const { readData } = await import('./js/data.js'),
          go = async (n, t) => {
            try {
              const d = await readData(new File([t], n));
              return d.n + ' ' + d.cols.map(c => `${c.name}:${c.type}:${+c.min.toFixed(3)}:${+c.max.toFixed(3)}`).join(' ');
            } catch (e) {
              return 'no: ' + e.message;
            }
          },
          day = Date.UTC(2024, 1, 1);
        // the smallest Excel file: a zip, stored as it is, with one sheet and shared words
        const enc = new TextEncoder(),
          files = [
            ['xl/sharedStrings.xml', '<sst><si><t>When</t></si><si><t>R&amp;D</t></si></sst>'],
            ['xl/styles.xml', '<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>'],
            [
              'xl/worksheets/sheet1.xml',
              '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"><c r="A2" s="1"><v>45323</v></c><c r="C2"><v>4</v></c></row><row r="3"><c r="A3" s="1"><v>45324</v></c><c r="C3"><v>9</v></c></row></sheetData></worksheet>',
            ],
          ],
          parts = [],
          dir = [];
        let at = 0;
        for (const [n, x] of files) {
          const nb = enc.encode(n),
            xb = enc.encode(x),
            h = new DataView(new ArrayBuffer(30)),
            q = new DataView(new ArrayBuffer(46));
          h.setUint32(0, 0x04034b50, true);
          h.setUint16(26, nb.length, true);
          q.setUint32(0, 0x02014b50, true);
          q.setUint32(20, xb.length, true);
          q.setUint32(24, xb.length, true);
          q.setUint16(28, nb.length, true);
          q.setUint32(42, at, true);
          parts.push(h.buffer, nb, xb);
          dir.push(q.buffer, nb);
          at += 30 + nb.length + xb.length;
        }
        const end = new DataView(new ArrayBuffer(22));
        end.setUint32(0, 0x06054b50, true);
        end.setUint16(10, files.length, true);
        end.setUint32(16, at, true);
        return {
          csv: await go('a.csv', 'Date,Sales,City\n01/02/2024,"$1,200.50","Rome, IT"\n13/02/2024,$900,Oslo\n14/02/2024,,Oslo\n'),
          day,
          euro: await go('e.csv', 'Tag;Wert\n2024-01-01;1,5\n2024-01-02;2,75\n'),
          title: await go('t.csv', 'My report,,\nYear,A,B\n2001,1,2\n2002,3,4\n'),
          bare: await go('b.csv', '1,2\n4,5\n7,8'),
          json: await go(
            'j.json',
            JSON.stringify({
              meta: 1,
              items: [
                { a: 1, in: { b: 2 } },
                { a: 3, in: { b: 5 } },
              ],
            }),
          ),
          lines: await go('l.jsonl', '{"a":1}\n{"a":4}'),
          xlsx: await go('x.xlsx', new Uint8Array(await new Blob([...parts, ...dir, end.buffer]).arrayBuffer())),
          bad: [
            await go('x.csv', '  '),
            await go('x.json', '{"a":'),
            await go('x.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5])),
          ],
        };
      });
      ok(
        read.csv === `3 Date:date:${read.day}:${read.day + 13 * 864e5} Sales:number:900:1200.5 City:word:0:1`,
        `CSV with money, commas, gaps and days first (${read.csv})`,
      );
      ok(
        read.euro.endsWith('Wert:number:1.5:2.75') && read.title === '2 Year:number:2001:2002 A:number:1:3 B:number:2:4',
        'decimal commas, and a title above the table',
      );
      ok(read.bare === '3 Column 1:number:1:7 Column 2:number:2:8', 'a table without a heading');
      ok(read.json === '2 a:number:1:3 in.b:number:2:5' && read.lines === '2 a:number:1:4', 'JSON, nested or a record to a line');
      ok(read.xlsx === `2 When:date:${read.day}:${read.day + 864e5} R&D:number:4:9`, `Excel, with its dates (${read.xlsx})`);
      ok(
        read.bad.every(s => /^no: .{10,}/.test(s)),
        'what is not data gets a plain answer',
      );
      const r = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph,
          { NODE_TYPES } = await import('./js/nodes.js'),
          { shown } = await import('./js/kit.js'),
          { DATA } = await import('./js/packs/data-art.js'),
          { readData } = await import('./js/data.js'),
          out = { idle: [], styles: [] };
        window.raf = window.requestAnimationFrame;
        window.requestAnimationFrame = () => 0;
        await new Promise(r => setTimeout(r, 100));
        for (const id of [...g.nodes.keys()]) g.remove(id);
        g.cfg.height = 240;
        g.cfg.aspect = '16:9';
        const def = NODE_TYPES.datafile,
          n = g.add('datafile', {}),
          o = g.add('output', { params: { grain: 0 } });
        g.connect(n.id, o.id, 0);
        window.N = n;
        const base = { ...n.params },
          { W, H } = g.size(),
          run = (q, t = 6) => {
            Object.assign(n.params, base, q);
            f.runner.t = t;
            f.runner.frame(0.001, new Set());
            f.runner.t = t;
            f.runner.frame(0.001, new Set());
            return f.eng.snapshot(f.runner.res.get(n.id), W, H).data;
          },
          diff = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length,
          still = { play: 0, alive: 0, auto: 0, info: false, names: 0 };
        // every style draws, moves, and is a different picture with other data
        const mine = await readData(
          new File(
            ['a,b,c\n' + Array.from({ length: 300 }, (_, i) => `${(i * 37) % 101},${(i * 53) % 97},${i % 7}`).join('\n')],
            'mine.csv',
          ),
        );
        for (let style = 0; style < 7; style++) {
          const a = run({ ...still, style }),
            moved = diff(run({ style }, 6), run({ style }, 9)),
            lit = a.reduce((s, v, i) => s + (i % 4 < 3 && v > 40 ? 1 : 0), 0) / a.length;
          DATA.set(n.id, mine);
          const other = diff(a, run({ ...still, style }));
          DATA.delete(n.id);
          out.styles.push([+lit.toFixed(3), +moved.toFixed(2), +other.toFixed(2)]);
        }
        // every control does something where it is on show
        const need = {
          style: null,
          touch: null,
          quality: null,
          thread: { style: 1 },
          swirl: {},
          calm: { style: 3 },
          seed: { style: 6 },
          cx: { style: 5 },
          cy: { style: 5 },
          cz: { style: 5 },
          c1: { pal: 8 },
          c2: { pal: 8 },
          playt: { play: 1 },
          alive: { style: 2 },
          cl: { names: 5 },
          tcol: { info: true },
          co: { style: 0 },
        };
        for (const q of def.params) {
          if (q.t === 'group' || need[q.k] === null) continue;
          const on = { ...still, ...need[q.k] };
          if (!shown(q, { ...base, ...on })) out.idle.push(q.k + ' hidden');
          const v = q.choices
            ? { co: 'Rain', cl: 'Sky' }[q.k] || 'Sunshine'
            : q.t === 'color'
              ? '#30ff60'
              : q.t === 'bool'
                ? !on[q.k]
                : q.t === 'select'
                  ? on[q.k] === undefined
                    ? base[q.k] + 1
                    : on[q.k] + 1
                  : (on[q.k] ?? base[q.k]) > (q.min + q.max) / 2
                    ? q.min
                    : q.k === 'most'
                      ? q.min
                      : q.max;
          const x = q.k === 'most' ? { ...on, most: 60000 } : on,
            d = diff(run(x), run({ ...x, [q.k]: v }));
          if (d < 0.004) out.idle.push(`${q.k} ${d.toFixed(4)}`);
        }
        // nothing drawn at 0, all at 1
        const none = run({ ...still, reveal: 0 }),
          bare = none.reduce((s, v, i) => Math.max(s, i % 4 < 3 ? v : 0), 0);
        out.reveal = bare;
        // a file of every awkward kind
        out.odd = [];
        for (const t of ['v\n5', 'v\n5\n5\n5', 'a,b\nx,y\nz,w', 'n,v\n1,\n2,4\n3,\n4,8', 'd,' + 'k,'.repeat(70) + '\n1,2']) {
          DATA.set(n.id, await readData(new File([t], 'odd.csv')).catch(() => null));
          if (!DATA.get(n.id)) DATA.delete(n.id);
          for (let style = 0; style < 7; style++) run({ style, play: 3 });
        }
        DATA.delete(n.id);
        // the other outputs, and the signal
        const mat = g.add('g3render', {});
        g.connect(n.id, mat.id, 0, 2);
        g.connect(mat.id, o.id, 0);
        run({});
        const G3 = f.eng.snapshot(f.runner.res.get(mat.id), 64, 36).data,
          lo = Math.min(...G3.filter((_, i) => i % 4 < 3)),
          hi = Math.max(...G3.filter((_, i) => i % 4 < 3));
        out.solid = hi - lo;
        g.connect(n.id, o.id, 0, 1);
        run({});
        const S = f.eng.snapshot(f.runner.res.get(o.id), 64, 36).data;
        out.sheet = new Set(Array.from({ length: 64 * 36 }, (_, i) => S[i * 4] >> 3)).size;
        g.connect(n.id, o.id, 0);
        const sig = g.add('datasig', { params: { glide: 0, col: 'Temperature' } }),
          vals = [];
        Object.assign(n.params, base);
        for (const t of [0.4, 5, 10, 15]) {
          f.runner.t = t;
          f.runner.frame(0.0001, new Set());
          vals.push(+f.runner.vals.get(sig.id).toFixed(2));
        }
        out.sig = vals;
        // a column of a file that is not here any more: named, not lost; and it all survives a share link
        n.params.ch = 'Wind';
        const { encodeGraph, decodeGraph } = await import('./js/share.js'),
          { Graph } = await import('./js/graph.js');
        out.kept = Graph.from(await decodeGraph('#' + (await encodeGraph(g.toJSON())))).nodes.get(n.id)?.params.ch;
        n.params.ch = '';
        out.gl = f.eng.gl.getError();
        out.errors = [...f.runner.errors];
        g.remove(sig.id);
        f.editor.sync();
        window.requestAnimationFrame = window.raf;
        f.editor.openSettings(n.id);
        return out;
      });
      ok(
        r.styles.every(q => q[0] > 0.003 && q[1] > 0.02 && q[2] > 0.1),
        `every style draws, moves and follows the data (${r.styles.map(q => q.join(' ')).join(', ')})`,
      );
      ok(r.idle.length === 0, 'every control does something' + (r.idle.length ? ': ' + r.idle : ''));
      ok(r.reveal < 14, `nothing is drawn at 0 (${r.reveal})`);
      ok(r.solid > 60 && r.sheet > 6, `the data as 3D shapes and as a picture (${r.solid}, ${r.sheet})`);
      ok(r.sig[2] > r.sig[0] + 0.3 && r.sig[2] > r.sig[3], `a column moves a slider: cold, warmer, summer, autumn (${r.sig})`);
      ok(r.kept === 'Wind', 'a picked column is kept in a share link');
      // loading one by hand
      const [ch] = await Promise.all([p.waitForEvent('filechooser'), p.locator('button[data-action="loaddata"]').click()]);
      await ch.setFiles({
        name: 'songs.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from('Song,Plays,Minutes\nA,5,3\nB,9,4\nC,2,6\nD,7,2\n'),
      });
      await p.waitForFunction(() => /^Loaded 4 rows and 3 columns/.test(document.querySelector('#toast').textContent), null, {
        timeout: 15000,
      });
      await p.locator('#inspector .insp-page-tab', { hasText: 'Columns' }).click();
      const opts = await p.locator('#inspector select[id$="-ch"] option').allTextContents();
      ok(opts.join() === 'Automatic,Song,Plays,Minutes', `its columns can be picked (${opts})`);
      await p.locator('#inspector select[id$="-ch"]').selectOption('Minutes');
      const back = await p.evaluate(async () => {
        const f = window.__flux,
          { getFile } = await import('./js/store.js'),
          { DATA } = await import('./js/packs/data-art.js'),
          k = await getFile(f.graph.cfg.files[window.N.id]);
        return [window.N.params.ch, k?.kind, k?.name, DATA.get(window.N.id)?.n];
      });
      ok(back.join() === 'Minutes,data,songs.csv,4', `and the file is kept on the device (${back})`);
      await p.waitForTimeout(700);
      await p.reload();
      await p.waitForSelector('.node');
      await p.waitForFunction(async () => (await import('./js/packs/data-art.js')).DATA.size === 1, null, { timeout: 15000 });
      ok(true, 'it is there again after a reload');
      ok(r.gl === 0 && r.errors.length === 0, 'no graphics errors' + (r.errors.length ? ': ' + r.errors : ''));
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }

    if (!only || only === 'layout') {
      console.log('How a laptop screen is shared out: map, settings and picture');
      const p = await page(b, url, { viewport: { width: 1536, height: 730 } });
      const sz = () =>
        p.evaluate(() => {
          const R = s => {
            const e = document.querySelector(s),
              r = e?.getBoundingClientRect();
            return r && getComputedStyle(e).display !== 'none' ? [r.left, r.top, r.width, r.height].map(Math.round) : null;
          };
          return {
            map: R('#graph'),
            insp: R('#inspector'),
            pic: R('#hole'),
            view: R('#viewer'),
            bar: document.querySelector('.bar').scrollWidth - innerWidth,
          };
        });
      const shape = a =>
        p.evaluate(a => {
          const q = document.querySelector('#aspect');
          q.value = a;
          q.dispatchEvent(new Event('change'));
        }, a);
      const pick = id => p.evaluate(id => window.__flux.editor.select(id), id);
      const drag = async (sel, dx, dy) => {
        const r = await p.locator(sel).boundingBox(),
          x = r.x + r.width / 2,
          y = r.y + r.height / 2;
        await p.mouse.move(x, y);
        await p.mouse.down();
        await p.mouse.move(x + dx, y + dy, { steps: 5 });
        await p.mouse.up();
      };
      await p.evaluate(() => {
        const f = window.__flux,
          g = f.graph;
        g.cfg.height = 360;
        for (const k of [...g.nodes.keys()]) g.remove(k);
        const a = g.add('noise', { x: 0, y: 0 }),
          c = g.add('blur', { x: 300, y: 0 }),
          o = g.add('output', { x: 1000, y: 0 });
        g.connect(a.id, c.id, 0);
        g.connect(c.id, o.id, 0);
        window.ID = [a.id, c.id, o.id];
        f.editor.sync();
        f.editor.fit();
      });
      const [first, , last] = await p.evaluate(() => window.ID);
      await shape('9:16');
      const t0 = await sz();
      ok(!t0.insp && t0.map[2] > 1100, `a tall picture with nothing picked: no settings, all the rest is map (${t0.map[2]} wide)`);
      ok(
        t0.pic[3] > 500 && Math.abs(t0.pic[2] / t0.pic[3] - 9 / 16) < 0.01,
        `and the picture fills its column (${t0.pic[2]}x${t0.pic[3]})`,
      );
      await p.evaluate(() => window.__flux.editor.fit());
      const nodeAt = id =>
        p.evaluate(
          id =>
            (r => [r.left + r.width / 2, r.top + 14, r.right])(document.querySelector(`.node[data-id="${id}"]`).getBoundingClientRect()),
          id,
        );
      const at = await nodeAt(last);
      await p.mouse.dblclick(at[0], at[1]);
      const t1 = await sz();
      ok(
        t1.insp && t1.insp[3] > 640 && t1.insp[0] >= t1.map[0] + t1.map[2] - 1 && t1.view[0] >= t1.insp[0] + t1.insp[2] - 1,
        `picking a node opens the settings between them, full height (${t1.insp})`,
      );
      await p.waitForTimeout(900);
      const now = await nodeAt(last),
        sel = await p.evaluate(() => window.__flux.editor.sel);
      ok(
        sel === last && now[2] <= t1.map[2],
        `a node the settings would cover slides into view and stays picked, double click or not (${Math.round(now[2])} of ${t1.map[2]})`,
      );
      const row = await p.evaluate(() => (r => r.top)(document.querySelector('#inspector .row').getBoundingClientRect()));
      ok(row < 420, `sliders start near the top (${Math.round(row)})`);
      await pick(await p.evaluate(() => window.ID[1]));
      const chips = await p.evaluate(() => {
        const r = document.querySelector('#inspector').getBoundingClientRect(),
          f = window.__flux,
          n = f.graph.add('embroidery', { x: 0, y: 300 });
        f.editor.sync();
        f.editor.select(n.id);
        const c = [...document.querySelectorAll('.insp-presets .chip')].filter(e => e.getBoundingClientRect().right < r.right).length;
        f.editor.select(window.ID[2]);
        f.graph.remove(n.id);
        f.editor.sync();
        return c;
      });
      ok(chips >= 1, `Quick looks can be seen (${chips} at once, the rest by scrolling)`);
      await drag('.split.mid', -60, 0);
      const t2 = await sz();
      ok(
        t2.view[2] >= t1.view[2] + 55 && t2.insp[2] <= t1.insp[2] - 28 && Math.abs(t2.map[2] - t1.map[2]) < 40,
        `the line beside the picture makes it bigger (${t1.view[2]} to ${t2.view[2]})`,
      );
      await drag('.split.edge', -80, 0);
      const t3 = await sz();
      ok(t3.map[2] <= t2.map[2] - 75, `the line beside the map gives the settings more (${t2.insp[2]} to ${t3.insp[2]})`);
      await p.reload();
      await p.waitForSelector('.node');
      await shape('9:16');
      await pick(first);
      const t4 = await sz();
      ok(
        Math.abs(t4.view[2] - t3.view[2]) < 3 && Math.abs(t4.insp[2] - t3.insp[2]) < 3,
        'and it is all still so after opening the page again',
      );
      await drag('.split.edge', -2000, 0);
      const t5 = await sz();
      ok(t5.map[2] >= 330, `the map cannot be squeezed away (${t5.map[2]})`);
      const e = await p.locator('.split.edge').boundingBox();
      await p.mouse.dblclick(e.x, e.y + 200);
      await shape('16:9');
      const w = await sz();
      ok(
        w.insp[1] > w.view[1] + 200 && Math.abs(w.insp[0] - w.view[0]) < 3 && w.pic[2] > 420,
        `a wide picture goes across the top with the settings under it (${w.pic[2]}x${w.pic[3]})`,
      );
      await drag('.split.mid', 0, -70);
      const w2 = await sz();
      ok(
        w2.pic[3] < w.pic[3] - 40 && w2.insp[3] > w.insp[3] + 40,
        `the line between them moves too (${w.insp[3]} to ${w2.insp[3]} of settings)`,
      );
      const m = await p.locator('.split.mid').boundingBox();
      await p.mouse.dblclick(m.x + 40, m.y);
      const fit = [];
      for (const width of [1920, 1536, 1366, 1280, 1180, 1024, 920]) {
        await p.setViewportSize({ width, height: 720 });
        for (const a of ['9:16', '1:1', '16:9', '21:9']) {
          await shape(a);
          await p.waitForTimeout(30);
          const q = await sz();
          const tools = await p.evaluate(() =>
            [...document.querySelectorAll('.bar .btn, .bar .icon-btn, .viewer-bar select, .viewer-bar .icon-btn, .insp-tools button')]
              .filter(e => e.offsetParent)
              .every(e => (r => r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1)(e.getBoundingClientRect())),
          );
          if (q.bar > 0 || !tools || q.map[2] < 330 || q.pic[2] < 120) fit.push(width + ' ' + a + ' ' + JSON.stringify(q));
        }
      }
      ok(fit.length === 0, 'everything fits from a small window to a big screen' + (fit.length ? ': ' + fit.slice(0, 3).join(' | ') : ''));
      await p.setViewportSize({ width: 1366, height: 720 });
      await p.keyboard.press('f');
      const full = await sz();
      ok(full.pic[2] === 1366 && full.pic[3] === 720, 'full screen still fills the screen');
      await p.keyboard.press('Escape');
      await p.setViewportSize({ width: 390, height: 844 });
      await p.waitForTimeout(80);
      const ph = await p.evaluate(() => [
        document.querySelector('#save').closest('.viewer') !== null,
        getComputedStyle(document.querySelector('.split')).display,
        document.querySelector('#graph').clientWidth,
      ]);
      ok(ph.join() === 'true,none,390', `a phone keeps its own layout (${ph})`);
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }

    if (!only || only === 'health') {
      console.log('Nothing piles up: every node hands back what it made, and makes nothing new while it just plays');
      const p = await page(b, url);
      const r = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph,
          { NODE_TYPES } = await import('./js/nodes.js'),
          gl = f.eng.gl,
          live = { Texture: 0, Framebuffer: 0, Renderbuffer: 0 },
          made = { Texture: 0, Framebuffer: 0, Renderbuffer: 0 },
          out = { left: [], busy: [], n: 0 };
        window.requestAnimationFrame = () => 0;
        await new Promise(r => setTimeout(r, 100));
        const own = new Set();
        for (const k in live) {
          const mk = gl['create' + k].bind(gl),
            del = gl['delete' + k].bind(gl);
          gl['create' + k] = () => {
            const x = mk();
            own.add(x);
            live[k]++;
            made[k]++;
            return x;
          };
          gl['delete' + k] = x => {
            if (own.delete(x)) live[k]--;
            return del(x);
          };
        }
        g.size = () => ({ W: 160, H: 90 });
        let t = 1;
        const run = n => {
          for (let i = 0; i < n; i++) {
            f.runner.t = t += 0.04;
            f.runner.frame(0.04, new Set());
          }
        };
        for (const k of [...g.nodes.keys()]) g.remove(k);
        const o = g.add('output');
        run(2);
        for (const type of Object.keys(NODE_TYPES)) {
          if (['output', 'camera', 'screencap', 'blockin'].includes(type)) continue;
          out.n++;
          const seen = [];
          for (let z = 0; z < 3; z++) {
            const n = g.add(type),
              a = g.add('noise');
            if (NODE_TYPES[type].inputs) g.connect(a.id, n.id, 0);
            g.connect(n.id, o.id, 0);
            run(3);
            const was = made.Texture + made.Framebuffer;
            if (z === 2) {
              run(4);
              if (made.Texture + made.Framebuffer - was >= 4) out.busy.push(type);
            }
            g.remove(n.id);
            g.remove(a.id);
            run(2);
            seen.push(live.Texture + live.Framebuffer + live.Renderbuffer);
          }
          if (seen[2] > seen[1] && seen[1] > seen[0]) out.left.push(type + ' ' + (seen[2] - seen[1]));
        }
        // a slot of a shader that is not used any more must not go on pointing at the picture being drawn
        while (gl.getError());
        const at = g.add('popattract', { params: { shape: 9 } });
        g.connect(at.id, o.id, 0);
        run(3);
        g.remove(at.id);
        g.connect(g.add('popattract').id, o.id, 0);
        run(3);
        out.gl = gl.getError();
        out.errors = [...f.runner.errors];
        return out;
      });
      ok(
        r.left.length === 0,
        `a deleted node leaves nothing behind in graphics memory (${r.n} nodes)` +
          (r.left.length ? ': ' + r.left.length + ' do, ' + r.left.slice(0, 12).join(', ') : ''),
      );
      ok(
        r.busy.length === 0,
        'and makes no new pictures frame after frame' +
          (r.busy.length ? ': ' + r.busy.length + ' do, ' + r.busy.slice(0, 12).join(', ') : ''),
      );
      ok(
        r.gl === 0 && r.errors.length === 0,
        `a new Attract after one that used a scan draws without a graphics error (${r.gl})` + (r.errors.length ? ': ' + r.errors : ''),
      );
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }

    if (!only || only === 'fixes') {
      console.log('Eight things from a phone: parts, wires, lines of light, columns, names, numbers, lists, embroidery');
      const p = await page(b, url, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const r = await p.evaluate(async () => {
        const f = window.__flux,
          g = f.graph,
          { NODE_TYPES } = await import('./js/nodes.js'),
          { popStatus } = await import('./js/pops/core.js'),
          { cutToParts } = await import('./js/geo/parts.js'),
          core = await import('./js/geo/core.js'),
          { readData } = await import('./js/data.js'),
          { DATA } = await import('./js/packs/data-art.js'),
          out = { move: [] };
        window.raf = window.requestAnimationFrame;
        window.requestAnimationFrame = () => 0;
        await new Promise(r => setTimeout(r, 100));
        const W = 240,
          H = 240,
          real = g.size;
        g.size = () => ({ W, H });
        const clear = () => {
            for (const k of [...g.nodes.keys()]) g.remove(k);
          },
          show = n => {
            const o = g.add('output', { params: { grain: 0 } });
            g.connect(n.id, o.id, 0);
          },
          pic = (n, t = 6) => {
            // a 3D preview may stand still for a few frames to save work
            for (let i = 0; i < 12; i++) {
              f.runner.t = t;
              f.runner.frame(0.001, new Set());
            }
            return f.eng.snapshot(f.runner.res.get(n.id), W, H).data;
          },
          diff = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length,
          mean = a => {
            const s = [0, 0, 0];
            let k = 0;
            for (let i = 0; i < a.length; i += 4)
              if (Math.max(a[i], a[i + 1], a[i + 2]) > 90) {
                k++;
                for (let j = 0; j < 3; j++) s[j] += a[i + j];
              }
            return [...s.map(v => Math.round(v / Math.max(1, k))), k];
          };
        // 1 anything can be taken apart
        const src = {
          'one shape': () => g.add('axshapes', { params: { only: 6 } }),
          box: () => g.add('g3box'),
          sphere: () => g.add('g3sphere'),
          picture: () => g.add('media', { params: { scene: 0 } }),
          'put on points': () => g.add('axpoints'),
        };
        for (const [type, still, big] of [
          ['axmove', { open: 0, step: 0, swap: 0 }, { open: 1.5, cycle: 0 }],
          ['axslide', { amt: 0 }, { amt: 3, share: 1 }],
        ])
          for (const k in src) {
            clear();
            const a = src[k](),
              n = g.add(type, { params: still });
            g.connect(a.id, n.id, 0);
            show(n);
            const x = pic(n);
            Object.assign(n.params, big);
            out.move.push([type + ' ' + k, +diff(x, pic(n)).toFixed(2), popStatus.get(n)?.note || '']);
          }
        // cut up and not moved, it is the same shape: same surface, same size, nothing lost
        const area = m => {
            let s = 0;
            for (let i = 0; i < m.idx.length; i += 3) {
              const [a, b, c] = [0, 1, 2].map(k => m.pos.subarray(m.idx[i + k] * 3, m.idx[i + k] * 3 + 3)),
                u = [0, 1, 2].map(k => b[k] - a[k]),
                v = [0, 1, 2].map(k => c[k] - a[k]);
              s += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
            }
            return s;
          },
          vol = m => {
            let s = 0;
            for (let i = 0; i < m.idx.length; i += 3) {
              const [a, b, c] = [0, 1, 2].map(k => m.pos.subarray(m.idx[i + k] * 3, m.idx[i + k] * 3 + 3)),
                nn = m.nrm.subarray(m.idx[i] * 3, m.idx[i] * 3 + 3),
                x = [
                  (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
                  (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
                  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
                ],
                sg = x[0] * nn[0] + x[1] * nn[1] + x[2] * nn[2] < 0 ? -1 : 1;
              s += (sg * (a[0] * x[0] + a[1] * x[1] + a[2] * x[2])) / 6;
            }
            return s;
          };
        out.cut = [core.box(2, 1, 1.5), core.sphere(1, 24), core.torus(1, 0.35, 36, 18)].map(m => {
          const P = cutToParts([{ mesh: m, xf: core.I4() }]);
          // the skin of the parts, without the sawn sides, is the skin of the shape
          return [
            P.length,
            +(P.reduce((s, q) => s + vol(q.mesh), 0) / vol(m)).toFixed(3),
            P.every(q => q.inst.length === 16 && area(q.mesh) > 0),
          ];
        });
        // 2 wires in the colour that was chosen, with a picture on them too, and still that colour when they glow
        out.wire = [];
        for (const withPic of [0, 1])
          for (const emit of [0, 3.2]) {
            clear();
            const a = g.add('g3box'),
              m = g.add('g3mat', { params: { kind: 5, col: '#2060ff', emit, wire: 6 } });
            g.connect(a.id, m.id, 0);
            if (withPic) g.connect(g.add('media', { params: { scene: 3 } }).id, m.id, 1);
            show(m);
            out.wire.push(mean(pic(m)));
          }
        // 3 lines of light after Slide parts out, and on a bright picture turned up
        clear();
        const q = g.add('axshapes', { params: { only: 6 } }),
          sl = g.add('axslide'),
          li = g.add('axlines');
        g.connect(q.id, sl.id, 0);
        g.connect(sl.id, li.id, 0);
        show(li);
        const X = pic(li);
        out.lines = X.reduce((s, v, i) => s + (i % 4 === 2 && v > 70 ? 1 : 0), 0);
        clear();
        const me = g.add('media', { params: { scene: 0 } }),
          l2 = g.add('axlines', { params: { bright: 1, width: 3.5, len: 1.2 } });
        g.connect(me.id, l2.id, 0);
        show(l2);
        const Y = pic(l2);
        let w = 0,
          lit = 0;
        for (let i = 0; i < Y.length; i += 4) {
          if (Y[i] > 60) lit++;
          if (Math.min(Y[i], Y[i + 1], Y[i + 2]) > 245) w++;
        }
        out.white = +(w / lit).toFixed(3);
        // 4 a trade log: the ticket is a number and says nothing
        const rows = Array.from(
          { length: 60 },
          (_, i) => `${100 + i * 3 + (i % 2)},2026-01-0${1 + (i % 9)} 10:00,${(i * 37) % 900},${((i * 53) % 200) - 90}`,
        );
        const d = await readData(new File(['Ticket,openTime,hold_min,profit\n' + rows.join('\n')], 'log.csvHdjx'));
        clear();
        const df = g.add('datafile');
        DATA.set(df.id, d);
        show(df);
        pic(df);
        out.col = [d.name, d.auto.ch.name, d.auto.cc.name];
        // pushed hard it still fits an upright picture
        g.size = () => ({ W: 180, H: 320 });
        Object.assign(df.params, { push: 2.4, info: false, names: 0, auto: 0 });
        f.runner.frame(0.001, new Set());
        const Z = f.eng.snapshot(f.runner.res.get(df.id), 180, 320).data;
        out.edge = 0;
        for (let y = 0; y < 320; y++) for (const x of [0, 179]) if (Z[(y * 180 + x) * 4 + 2] > 120) out.edge++;
        DATA.delete(df.id);
        g.size = () => ({ W, H });
        // 8 a bright, colourful picture sewn with everything up is not white
        clear();
        const was = NODE_TYPES.noise.render;
        NODE_TYPES.noise.render = c =>
          c.eng.pass(
            'test:bright',
            '#version 300 es\nprecision highp float; in vec2 vUv; out vec4 o; void main(){ o=vec4(.7+.3*cos(vec3(0.,2.1,4.2)+vUv.y*7.),1.); }',
            c.out,
          );
        const no = g.add('noise'),
          em = g.add('embroidery', { params: { count: 60000, hi: 1, glow: 0.5, l3: 1, len: 2 } });
        g.connect(no.id, em.id, 0);
        show(em);
        const E = pic(em);
        NODE_TYPES.noise.render = was;
        let ew = 0,
          sat = 0;
        for (let i = 0; i < E.length; i += 4) {
          const hi = Math.max(E[i], E[i + 1], E[i + 2]),
            lo = Math.min(E[i], E[i + 1], E[i + 2]);
          if (lo > 240) ew++;
          sat += hi > 60 ? (hi - lo) / hi : 0;
        }
        out.sew = [+(ew / (W * H)).toFixed(3), +(sat / (W * H)).toFixed(2)];
        out.gl = f.eng.gl.getError();
        out.errors = [...f.runner.errors];
        // the rest is looked at on the screen
        clear();
        g.size = real;
        window.SH = g.add('axshapes', { params: { bevel: 0.2 } });
        window.DF = g.add('datafile', { x: 260 });
        show(window.SH);
        g.viewId = window.SH.id;
        f.editor.sync();
        f.editor.cb.onView();
        window.requestAnimationFrame = window.raf;
        f.editor.openSettings(window.SH.id);
        return out;
      });
      ok(
        r.move.every(q => q[1] > 0.4 && !q[2]),
        `any shape and any picture comes apart (${r.move.map(q => q.join(' ')).join(', ')})`,
      );
      ok(
        r.cut.every(q => q[0] > 20 && Math.abs(q[1] - 1) < 0.012 && q[2]),
        `the parts together are the whole shape, and solid (${r.cut.map(q => q.join(' ')).join(', ')})`,
      );
      ok(
        r.wire.every(q => q[3] > 200 && q[2] > 150 && q[2] > q[0] * 1.6),
        `wires are the colour picked, with a picture and glowing too (${r.wire.map(q => q.join(' ')).join(' | ')})`,
      );
      ok(r.lines > 1500, `Lines of light after Slide parts out is full of lines (${r.lines})`);
      ok(r.white < 0.12, `and turned up on a picture it is still lines (${r.white} white)`);
      ok(r.col.join() === 'log,profit,hold_min', `a running number is not taken for a value (${r.col})`);
      ok(r.edge < 6, `the ring stays inside an upright picture (${r.edge})`);
      ok(r.sew[0] < 0.05 && r.sew[1] > 0.25, `embroidery keeps its colours (${r.sew[0]} white, colour ${r.sew[1]})`);
      ok(r.gl === 0 && r.errors.length === 0, 'no graphics errors' + (r.errors.length ? ': ' + r.errors : ''));
      await p.waitForTimeout(500);
      const u = await p.evaluate(async () => {
        const box = s => document.querySelector(s).getBoundingClientRect(),
          L = box('#pip-label'),
          H = box('#pip-head'),
          M = box('#pip-min');
        const out = { title: [Math.round(L.height), Math.round(H.height), L.right <= M.left + 1, L.width > 60] };
        // names on both sides of a node do not touch
        const el =
            document.querySelector(`.node[data-id="${window.DF.id}"]`) ||
            [...document.querySelectorAll('.node')].find(e => /data file/i.test(e.textContent)),
          I = [...el.querySelectorAll('.port-name:not(.out)')].map(e => e.getBoundingClientRect()),
          O = [...el.querySelectorAll('.port-name.out')].map(e => e.getBoundingClientRect());
        out.names = I.every(a => O.every(b => a.right <= b.left + 1 || a.bottom <= b.top || b.bottom <= a.top));
        return out;
      });
      ok(u.title[0] <= u.title[1] + 1 && u.title[2] && u.title[3], `a long name stays on its one line in the small window (${u.title})`);
      ok(u.names, 'names on the two sides of a node keep apart');
      const face = () =>
        p.evaluate(() => [document.querySelector('.n-read .n-rv').textContent, document.querySelector('#inspector output').textContent]);
      let same = true;
      for (let i = 0; i < 4; i++) {
        await p.locator('#inspector button[aria-label="Randomize settings"]').click();
        await p.waitForTimeout(80);
        const [a, b2] = await face();
        same &&= a === b2;
      }
      ok(same, 'the number on the node follows the dice');
      // every list shows its choice whole
      await p.evaluate(() => window.__flux.editor.openSettings(window.DF.id));
      await p.waitForTimeout(200);
      const cut = await p.evaluate(async () => {
        const c = document.createElement('canvas').getContext('2d'),
          bad = [];
        for (const t of document.querySelectorAll('#inspector .insp-page-tab')) {
          t.click();
          await new Promise(r => setTimeout(r, 60));
          for (const s of document.querySelectorAll('#inspector select')) {
            if (!s.offsetParent) continue;
            const st = getComputedStyle(s),
              room = s.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight);
            c.font = `${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
            for (const o of s.options)
              if (c.measureText(o.text).width > room + 2)
                bad.push(o.text + ' ' + Math.round(c.measureText(o.text).width) + '>' + Math.round(room));
          }
        }
        return bad;
      });
      ok(cut.length === 0, 'lists are as wide as their choices' + (cut.length ? ': ' + cut.slice(0, 6).join(', ') : ''));
      ok(p.errs.length === 0, 'no console errors' + (p.errs.length ? ': ' + p.errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }

    if (!only || only === 'iphone') {
      console.log('iPhone videos (HEVC) on a computer that cannot show them');
      const p = await page(b, url, { viewport: { width: 1000, height: 700 } });
      await p.evaluate(() => {
        const g = window.__flux.graph;
        for (const id of [...g.nodes.keys()]) g.remove(id);
        window.M = g.add('media', {});
        const o = g.add('output', {});
        g.connect(window.M.id, o.id, 0);
        window.__flux.editor.sync();
        window.said = [];
        new MutationObserver(() => window.said.push(document.querySelector('#toast').textContent)).observe(
          document.querySelector('#toast'),
          {
            childList: true,
          },
        );
      });
      // through the real button, the way a person does it
      const pick = async f => {
        await p.evaluate(() => {
          window.said.length = 0;
          window.__flux.editor.select(window.M.id);
          window.__flux.editor.openInspector?.(window.M.id);
        });
        const [c] = await Promise.all([
          p.waitForEvent('filechooser'),
          p
            .getByText(/(Load image or video|Replace)/i)
            .first()
            .click(),
        ]);
        await c.setFiles(f);
        await p.waitForFunction(() => window.said.some(s => /^Loaded|didn’t work|Could|couldn’t/.test(s)), null, { timeout: 60000 });
        return p.evaluate(() => window.said);
      };
      const said = await pick(path.join(__dirname, 'media', 'iphone-hevc.mov'));
      const r = await p.evaluate(async () => {
        const f = window.__flux,
          m = f.inputs.media.get(window.M.id),
          { getFile } = await import('./js/store.js'),
          kept = await getFile(f.graph.cfg.files[window.M.id]),
          c = document.createElement('canvas');
        c.width = c.height = 32;
        const x = c.getContext('2d');
        x.drawImage(m.el, 0, 0, 32, 32);
        const d = x.getImageData(0, 0, 32, 32).data;
        let lo = 255,
          hi = 0;
        for (let i = 0; i < d.length; i += 4) {
          lo = Math.min(lo, d[i + 1]);
          hi = Math.max(hi, d[i + 1]);
        }
        const sound = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await m.file.arrayBuffer()).catch(() => null);
        return {
          conv: m.converted,
          w: m.el.videoWidth,
          h: m.el.videoHeight,
          d: m.el.duration,
          span: hi - lo,
          kept: kept?.blob.size === m.file.size,
          sound: sound?.duration,
        };
      });
      ok(
        r.conv && r.w === 360 && r.h === 640 && Math.abs(r.d - 1.5) < 0.2,
        `it is turned into one that plays, same shape and length (${r.w}x${r.h}, ${r.d?.toFixed(2)} s)`,
      );
      ok(r.span > 80, `with its picture in it (${r.span})`);
      ok(r.sound > 1.3, `and its sound (${r.sound?.toFixed(2)} s)`);
      ok(
        said.some(s => /Converting .*%/.test(s)),
        'it says how far along it is',
      );
      ok(r.kept, 'the converted copy is the one kept, so a reload does not convert again');
      const bad = await pick({ name: 'broken.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(4000, 7) });
      ok(
        bad.some(s => /converting it here didn’t work/.test(s)),
        'a file nothing can read gets a plain answer',
      );
      // picking another file while one converts: the last one wins
      const last = await p.evaluate(async () => {
        const I = window.__flux.inputs,
          get = async (u, n) => new File([await (await fetch(u)).blob()], n, { type: 'video/mp4' }),
          slow = new File([new Uint8Array(4000)], 'slow.mp4', { type: 'video/mp4' }),
          a = I.loadFile(window.M.id, slow).catch(e => e.message),
          b = I.loadFile(window.M.id, await get('media/leaves.mp4', 'second.mp4'));
        await Promise.all([a, b]);
        return I.media.get(window.M.id).name;
      });
      ok(last === 'second.mp4', 'pick another file meanwhile and that is the one you get');
      const errs = p.errs.filter(e => !/ERR_|Failed to load/.test(e));
      ok(errs.length === 0, 'no console errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
      await p.ctx.close();
    }

    if (!only || only === 'axiom') {
      console.log('AXIOM: the whole network draws, stays dark, and keeps rebuilding itself');
      const p = await page(b, url, { viewport: { width: 900, height: 700 } });
      const r = await p.evaluate(async () => {
        const f = window.__flux,
          { NODE_TYPES } = await import('./js/nodes.js'),
          out = {};
        window.requestAnimationFrame = () => 0;
        await new Promise(r => setTimeout(r, 100));
        const live = f.graph;
        for (const id of [...live.nodes.keys()]) live.remove(id);
        f.LOOKS.find(l => l.name.startsWith('AXIOM')).build(live);
        out.nodes = live.nodes.size;
        live.cfg.height = 180;
        const o = [...live.nodes.values()].find(n => n.type === 'output'),
          { W, H } = live.size(),
          shot = t => {
            f.runner.paused = false;
            f.runner.t = t;
            f.runner.frame(1 / 30, new Set());
            f.runner.frame(1 / 30, new Set());
            return f.eng.snapshot(f.runner.res.get(o.id), W, H).data;
          };
        const dark = d => {
          let n = 0;
          for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 90) n++;
          return n / (d.length / 4);
        };
        const a = shot(4),
          c = shot(16);
        out.dark = [dark(a), dark(c)];
        let diff = 0;
        for (let i = 0; i < a.length; i++) diff += Math.abs(a[i] - c[i]);
        out.diff = diff / a.length;
        out.errors = [...f.runner.errors].map(id => live.nodes.get(id)?.type);
        out.loose = [...live.nodes.values()]
          .filter(n => (NODE_TYPES[n.type].inputs | 0) > 0 && n.inputs.every(s => s == null))
          .map(n => n.type);
        out.gl = f.eng.gl.getError();
        return out;
      });
      ok(r.nodes >= 25, `it is built from separate nodes (${r.nodes})`);
      ok(
        r.dark.every(v => v > 0.55 && v < 0.998),
        `mostly black, never empty (${r.dark.map(v => v.toFixed(2))})`,
      );
      ok(r.diff > 0.5, `it changes with time (${r.diff.toFixed(1)})`);
      ok(r.gl === 0 && r.errors.length === 0, 'no graphics errors' + (r.errors.length ? ': ' + r.errors : ''));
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
