# Spectra

A node-based visual effects studio in the browser, built for the iPhone first: a friendlier TouchDesigner.
Wire nodes together on a map, tweak them with sliders, drive any slider with signals (LFOs, audio, touch, hand tracking,
phone tilt, MIDI controllers), chain signal tools together the way TouchDesigner chains CHOPs, and watch the result live.
Write your own nodes in GLSL, pack chains into reusable Blocks (like TouchDesigner components), and share any effect as a
link that opens live for anyone. Everything runs on the device with WebGL 2; nothing is uploaded.

## What it can do

- **Shader code node.** Type GLSL and it compiles live. Each `uniform float/vec3/bool` you declare becomes a slider,
  colour or switch on the node that signals can drive, with range, start value and label set in a comment
  (`uniform float amount; // 0, 2, 1 "Amount"`). Errors show on their line, and the last version that compiled keeps
  running. `uPrev` gives the node's own last frame for feedback. Shadertoy code (`mainImage`, `iTime`, `iChannel0`) works
  unchanged. Six starter templates.
- **Blocks.** The box icon in a node's settings packs that node and the chain feeding it into one Block. Sources stay
  outside and plug into it, and signals that drive the packed nodes move in with them. Open a Block to edit inside,
  then press ⊞ beside any setting to publish it on the Block, where signals from outside can drive it. Blocks can hold
  Blocks, can be unpacked again, and can be saved to My blocks and added to any project.
- **Share links.** Share makes a link that holds the whole setup, compressed, after the `#`, so it never reaches a
  server. Opening one shows the effect live and leaves your own project untouched until you press Make it mine.
  Project → Bring back previous project swaps back.
- **MIDI in.** A signal node for knobs, faders, pads, keys and pitch bend, with Learn. This works on computers and
  Android; iPhone and iPad browsers have no Web MIDI.
- **Recording.** Records MP4 (H.264) where the browser can (Safari, Chrome, Edge), falling back to WebM. On a phone,
  finished videos and saved frames open the share sheet, so Save Video puts them straight into Photos.
- **3D scan set.** Five separate 3D nodes in `js/packs/wire-and-sparkle.js` that use the same camera as Wire cube,
  3D points and 3D dust, so with matching Turn and camera settings they all line up:
  - **Depth ghost 3D** slices the picture by brightness into see-through layers in depth.
  - **Turning bands** stands horizontal bands up as panels that each turn on their own axis, trailing ghost copies.
  - **Wire lattice 3D** measures the subject: each part gets a 3D wire box snapped to eighths of the frame, echoed
    back in depth, and the main parts get a bright core frame labelled 0.375 / 0.5 / 0.625.
  - **3D axes** start at the corner of the lattice's main box, with a tick at every eighth, so their ticks fall on the
    lattice's lines. Both nodes measure the same way (same Subject settings), and over a 3D render they take the flat
    picture in their second port to measure.
  - **Squares in 3D** breaks squares off the bright parts and sends them flying through space.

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
npm test             # or: node tests/run.js [nodes|looks|signals|loops|shader|blocks|midi|share|record|touch|files]
```

Runs the site in headless Chromium (needs Playwright) and checks that:

- every node type and every Look renders without errors;
- signal chains, feedback loops and formulas work;
- Shader code compiles, reports errors on the right line and turns uniforms into controls;
- Blocks pack without changing the picture, publish controls, save, nest and unpack;
- MIDI in reads controllers and learns;
- share links come back exactly and never overwrite your own project;
- recordings come out as real MP4 files and go to the share sheet on a phone;
- nodes can be selected and dragged on a phone-sized touch screen;
- loaded files survive a reload.

## Layout

The website lives in `public/`; paths below are inside it.

| Path | What it is |
| :- | :- |
| `index.html` | The page and all of its CSS (kept inline so the claude.ai preview can show it) |
| `js/main.js` | App start-up: wires the editor, renderer, inputs, toolbar, phone modes and saving together |
| `js/engine.js` | Thin WebGL 2 layer: render targets, shader programs, full-screen passes |
| `js/r3d.js` | Spectra's own 3D renderer: camera and light maths, instanced shapes, lit materials with real shadows, and the finishing chain (contact shadows, depth blur, glow, filmic tone mapping, edge smoothing). Used by the 3D instancing node in `js/packs/instance-3d.js` |
| `js/graph.js` | The graph model (nodes, cables, signal bindings, Block insides), undo history, and the per-frame runner |
| `js/editor.js` | The node map: touch and mouse interaction, menus, the settings panel |
| `js/kit.js` | Helpers for describing nodes (`R` slider, `S` menu, `C` colour, `B` switch, `T` text, `CODE` code editor, `G` group), `paramsOf` (a node's full settings, including ones it builds itself), categories, the shared GLSL prelude, colour helpers |
| `js/nodes.js` | The core effect nodes, and the registry that collects every pack |
| `js/packs/*.js` | Effect packs, one file per family (3D, glitch, organic, particles, touch, scans…) |
| `js/sources.js`, `js/mods.js` | Source nodes (footage, camera, text) and signal nodes |
| `js/chops.js` | Signal tools that wire into each other like TouchDesigner's CHOPs: Audio in, Audio spectrum, Analyze, Trigger, Lag, Math, Logic, Speed, Count, Hold, Delay. Signals are worked out every frame in wiring order (`Runner.frame` in `graph.js`) |
| `js/packs/chops-more.js` | More signal tools: Constant, Clock, Pulse, Beat, Timer, Keyframes, Null, Slope, Limit, Ease, Spring, Filter, Curve lookup, Dynamics, Merge, Switch, Cross fade, Formula (a small safe parser, no eval) and Record and loop |
| `js/packs/touch-ops.js` | Picture operators from TouchDesigner's TOP list: Blend two pictures, Channel mix, Reorder, Crop, Cross fade, Emboss, Flip, Level, Limit, Luma blur, Mirror, Monochrome, Normal map, Remap, Lookup, Threshold, RGB/HSV, Corner pin, Smooth edges, Matte, Switch, Layout, Cache, Slope and Optical flow |
| `js/packs/shader-code.js` | The Shader code node: live GLSL, uniforms as controls, per-line errors, Shadertoy compatibility, templates |
| `js/packs/blocks.js` | Blocks: the Block and Block input nodes, packing and unpacking chains, published controls, My blocks |
| `js/packs/midi-in.js`, `js/midi.js` | The MIDI in signal node, and Web MIDI input with Learn |
| `js/share.js` | Share links: slimming, compressing and reading a graph in the link |
| `js/delivery.js` | Recording format choice (MP4 first) and handing files to the phone's share sheet |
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
Nodes whose settings depend on what they hold (like Shader code's uniforms) add `dynParams(node)`, which returns extra
settings in the same form; use `paramsOf(def, node)` from `kit.js` wherever you need a node's full list.
