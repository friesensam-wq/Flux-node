# Flux

A node-based visual effects studio in the browser, built for the iPhone first: a friendlier TouchDesigner.
Wire nodes together on a map, tweak them with sliders, drive any slider with signals (LFOs, audio, touch, hand tracking,
phone tilt), chain signal tools together the way TouchDesigner chains CHOPs, and watch the result live. Everything runs on the device with WebGL 2; nothing is uploaded.

## Run it

It's a static site with no build step. The website is the `public/` folder: serve it with any static server and open `index.html`:

```
npm run serve        # or: cd public && python3 -m http.server 8080
```

The camera, microphone, hand tracking and motion sensors need HTTPS (or `localhost`).

## Deploy

Pushing to GitHub deploys the `public/` folder through Cloudflare (Workers Builds), using `wrangler.jsonc`.

## Tests

```
npm test             # or: node tests/run.js [nodes|looks|touch|files]
```

Runs the site in headless Chromium (needs Playwright) and checks that every node type and every Look renders without
errors, that nodes can be selected and dragged on a phone-sized touch screen, and that loaded files survive a reload.

## Layout

The website lives in `public/`; paths below are inside it.

| Path | What it is |
| :- | :- |
| `index.html` | The page and all of its CSS (kept inline so the claude.ai preview can show it) |
| `js/main.js` | App start-up: wires the editor, renderer, inputs, toolbar, phone modes and saving together |
| `js/engine.js` | Thin WebGL 2 layer: render targets, shader programs, full-screen passes |
| `js/r3d.js` | Flux's own 3D renderer: camera and light maths, instanced shapes, lit materials with real shadows, and the finishing chain (contact shadows, depth blur, glow, filmic tone mapping, edge smoothing). Used by the 3D instancing node in `js/packs/instance-3d.js` |
| `js/graph.js` | The graph model (nodes, cables, signal bindings), undo history, and the per-frame runner |
| `js/editor.js` | The node map: touch and mouse interaction, menus, the settings panel |
| `js/kit.js` | Helpers for describing nodes (`R` slider, `S` menu, `C` colour, `B` switch, `T` text, `G` group), categories, the shared GLSL prelude, colour helpers |
| `js/nodes.js` | The core effect nodes, and the registry that collects every pack |
| `js/packs/*.js` | Effect packs, one file per family (3D, glitch, organic, particles, touch, scans…) |
| `js/sources.js`, `js/mods.js` | Source nodes (footage, camera, text) and signal nodes |
| `js/chops.js` | Signal tools that wire into each other like TouchDesigner's CHOPs: Audio in, Audio spectrum, Analyze, Trigger, Lag, Math, Logic, Speed, Count, Hold, Delay. Signals are worked out every frame in wiring order (`Runner.frame` in `graph.js`) |
| `js/packs/chops-more.js` | More signal tools: Constant, Clock, Pulse, Beat, Timer, Keyframes, Null, Slope, Limit, Ease, Spring, Filter, Curve lookup, Dynamics, Merge, Switch, Cross fade, Formula (a small safe parser, no eval) and Record and loop |
| `js/packs/touch-ops.js` | Picture operators from TouchDesigner's TOP list: Blend two pictures, Channel mix, Reorder, Crop, Cross fade, Emboss, Flip, Level, Limit, Luma blur, Mirror, Monochrome, Normal map, Remap, Lookup, Threshold, RGB/HSV, Corner pin, Smooth edges, Matte, Switch, Layout, Cache, Slope and Optical flow |
| `js/packs/loops.js` | Loop start and Loop end: feeds a whole chain's output back into its start (matched by loop number), the way a Feedback TOP wraps a network. Used by the Red liquid and Flow push Looks |
| `js/mesh.js`, `js/overlay.js`, `js/bodyhud.js`, `js/regions.js` | 3D mesh, tracking overlays, body tracking, shared tracker masks |
| `js/inputs.js`, `js/touch.js` | Camera, microphone, motion sensors, hand tracking, finger input |
| `js/scan.js` | Reads 3D scans (PLY, GLB, OBJ, XYZ) into point clouds |
| `js/store.js` | Keeps loaded footage and scans in the browser's storage on this device |
| `js/looks.js` | Ready-made graphs ("Looks") and the Surprise me generator |
| `vendor/`, `public/models/` | MediaPipe runtime and models for hand, body and object tracking |

## Adding a node

A node is a plain object. Most are a list of settings plus a GLSL fragment shader body; every setting becomes a
`p_<key>` uniform automatically, and the settings panel builds itself from the list.

```js
import { R, C } from '../kit.js';

export const MY_NODES = [{
  type: 'tint', label: 'Tint', cat: 'fx', inputs: 1,
  desc: 'Colours the picture.',
  params: [R('amount', 'Amount', 0, 1, .5), C('col', 'Colour', '#ff3a8c')],
  frag: `void main(){ vec3 c = texture(uIn0, vUv).rgb; fragColor = vec4(mix(c, c * p_col, p_amount), 1.); }`,
}];
```

Register the pack in `public/js/nodes.js` (`import` it and `add()` each node), then run `npm test`.
Nodes that need more than one pass or draw geometry provide a `render(c)` function instead (see `public/js/packs/scan3d.js`).
