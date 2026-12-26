# Spectra

A node-based visual effects studio in the browser, built for the iPhone first: a friendlier TouchDesigner.
Wire nodes together on a map, tweak them with sliders, drive any slider with signals (LFOs, audio, touch, hand tracking,
phone tilt, MIDI controllers), chain signal tools together the way TouchDesigner chains CHOPs, and watch the result live.
Write your own nodes in GLSL, pack chains into reusable Blocks (like TouchDesigner components), and share any effect as a
link that opens live for anyone. Everything runs on the device with WebGL 2; nothing is uploaded.

## What it can do

- **TouchDesigner's way of working** (see [TOUCHDESIGNER.md](TOUCHDESIGNER.md)). Every node belongs to a family, TOP,
  CHOP, SOP, POP, MAT, COMP or DAT, shown as a tag in TouchDesigner's colours and as tabs in the Add menu. Settings in
  groups show as pages. Every picture node has a Common page: Resolution (half, quarter, eighth, double or a typed
  size), Pixel format (8-bit, 16-bit or 32-bit float), Smoothness (smooth, hard pixels, mipmapped), Lock, and the
  node's real size and cook time. Any slider takes a formula (`sin(t)`, `beat`, a signal by its name) with the ƒ
  button. Operators added from TouchDesigner's lists: Resolution, Fit, Math, Projection, Select, Cache select, Time
  machine, Trail graph and Screen capture; Keyboard, Gamepad, Parameter, Button and Performance signals; a Table;
  and Platonic solid, Superquad, Revolve, Mirror, Carve, Sprinkle, Trace, Text 3D, Trail and Signal line in 3D.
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
- **iPhone videos on any computer.** A clip the browser cannot show (HEVC, what iPhones film in) is turned into one it
  can while it loads, on the device itself (`js/convert.js`): up to 1080p, 30 frames a second, sound kept.
- **Recording.** Records MP4 (H.264) where the browser can (Safari, Chrome, Edge), falling back to WebM. On a phone,
  finished videos and saved frames open the share sheet, so Save Video puts them straight into Photos.
- **High definition.** New projects start at Full HD, 1080p, and Quality goes up to 4K. The quality is the frame's
  short side, as video sizes are named, so 9:16 at 1080p is 1080×1920, a real HD phone video. The long side stops at
  3840 and keeps the frame's shape. Settings counted in pixels (a blur, a block or glyph size) grow with the frame, so
  a sharper frame shows the same picture, finer. If a device can't keep up, the preview steps down on its own. Nothing
  restarts when it does: a new frame size keeps every simulation, cloth, smoke and trail going. Recordings and Save
  frame still use the chosen quality. Photos and videos bigger than the frame shrink smoothly (mipmaps), as do pictures
  on 3D objects. The demo scenes, tracking overlays and ASCII letters are drawn at the frame's own size. 3D shapes and
  particle shapes and lines are anti-aliased. The ray-traced 3D nodes (3D object, fractal, planet, terrain, the picture
  extrusions and the rest) draw one ray per pixel, so their outlines get an edge-smoothing pass (FXAA). It only touches
  hard edges, so a photo wrapped on a shape stays sharp. Particle sizes are capped relative to the frame, so a 4K
  render keeps the sprite sizes of the preview.
- **Datamosh** (`js/packs/mosh-and-tape.js`). Does what a video does when it loses its keyframes. It finds each
  square block's motion the way an encoder does, by searching the frame before for where the block came from. Then it
  keeps its own last picture and moves it block by block by that motion, adding only what changed. The old picture
  stays and melts along with whatever moves, still areas freeze, the new picture shows through as ghostly edges, and
  a keyframe (every few seconds, or by hand) brings the real picture back. A picture plugged into its second port is
  the one that gets dragged by the video's motion, the classic mosh from one clip into another. Bloom keeps the
  motion going; Melt makes a still picture drip.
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
- **Particles (POPs).** A chainable GPU particle system laid out like TouchDesigner's POP family, in five menu
  sections. Particles flow along the wires from node to node like pictures do, and every node shows a preview of them.
  - **System:** Particle system (gravity, drag, top speed, a box to bounce in or wrap round, time speed and freeze),
    Multi spawn (joins up to four streams; each emitter keeps looping) and Group (sorts particles into group A or B
    by a rule, so later nodes can work on one group).
  - **Emitters:** Picture (TOP), Mask, Primitive, Mesh (shapes or your own 3D scan), Curve (shapes or a path drawn with
    a finger) and Particle (POP) emitters. The Picture emitter turns the whole picture into particles by default, one
    on every spot of a grid, in its colours (a video keeps playing in them). They are held to their spots, so forces
    bend and ripple the picture and it comes back together; pulled too far, or passed by a sweep, pieces tear off and
    blow away as dust, and are born again on their spots. Primitive, Mesh and Curve emitters take an optional picture:
    each particle takes its colour from the spot where it is born, and the picture travels on with the particles, so
    Picture UV and Texture render's pieces use it without another wire.
  - **Forces:** Axial, Buoyancy, Collision, Curl noise, Custom data, Avoid (a point, ball or your finger), Radial,
    Wind, Flock, Follow surface, Follow curve, Turbulence, Optical flow (real movement in a video pushes them),
    3D field (including Lorenz, Thomas and Aizawa attractors), Vortex, FLIP fluid (a real liquid solver: particles to
    grid, pressure, back to particles) and Mesh attractor (gather into a shape or scan, and morph between two).
  - **Shading:** Density, Life, Noise, Velocity, Colour, Scale, Orientation and Picture UV (TOP UV).
  - **Render:** Point, Trails, Connect (lines between nearby particles), Mesh (lit 3D shapes with depth), Texture
    (your own picture on every particle, whole or a piece each), 3D texture (particles poured into a volume and seen
    as glowing smoke) and Kill area.

  Forces and shading can work on all particles, one group, or more on some (by custom data, age or at random).
  How it works is described at the top of `js/pops/core.js`: each stream is four float textures (position and age,
  velocity and lifetime, colour, group/custom data/size), each node is one GPU pass, and each emitter starts the next
  frame from where the end of its chain left its particles. Looks: Particle fountain, Liquid in a tank, Gather into
  shapes, Picture to dust, Whirlpool, Strange attractor, Particle nebula, Constellation web.
- **3D build.** 3D scenes made from separate pieces wired together, the way TouchDesigner builds with SOPs: shapes
  (Sphere, Box, Torus, Tube, Grid, Circle, Line, Spiral) or your own 3D model (glTF/GLB, OBJ, STL), tools (Transform,
  Merge, Copy, Subdivide, Extrude, Sweep, Twist, Bend, Noise), Material, Light and Camera, all drawn by Render 3D with
  real shadows, reflections, contact shadows, depth blur and glow. The Camera can frame everything by itself, on a
  phone held upright as well as on a wide screen. Looks: Pulse sculpture, Cube field.
  - **Cloners and effectors**, the motion-graphics way (`js/packs/clone-3d.js`). A Cloner lays copies of any object
    out in a grid or honeycomb, a ring, a line (each copy moved, turned and sized on from the last), a spiral, over a
    ball, scattered through a box, or over the surface or points of another shape, thousands of them drawn in one go.
    Plug a picture into it and each clone takes the colour under it, grows, stands out and lights up where the
    picture is bright, on a grid shaped like the picture. Effectors then change the clones a field reaches. The
    field is everywhere, a ball or box that sweeps, circles, wanders or follows your finger, a wipe, moving noise,
    the clones' order, or a picture. The effectors:
    - **Effector**: lifts, turns, sizes, stretches, colours, lights up or hides them, or tips them over like dominoes.
    - **Random**: each clone nudged its own way, fixed, drifting, or as noise rolling through them.
    - **Sound**: a city of bars dancing to the demo beat, bird song, the microphone or a video's own sound, each clone
      listening to its own pitch.
    - **Look-at**: turns them to face the camera, a point or your finger.
    - **Delay**: they follow the others a little behind, springing past and wobbling back.

    Looks: Effector wave, Sound city, Picture in cubes.
  - **Cloth and rope** (`js/packs/cloth-3d.js`). Cloth 3D turns a shape (a Grid works best), or a picture plugged straight in, into cloth that hangs from
    an edge, two corners, its middle or all round, flaps and billows in gusty, swirling wind, falls and drapes over the
    objects plugged into its second port, and lands on the floor. Rope 3D does the same for a line: it sags between its
    ends, swings, blows about, falls over things, or follows your finger, and with "keeps the line's own bends" a
    Spiral hangs as a spring and keeps its coils. Drag a finger across the screen to grab either and fling it. Both
    can start again by hand or every few seconds by the clock. They work by position-based dynamics: points that move
    on by their own speed, pulled back into shape by their lengths a few times a frame, with air pressing on every
    triangle. Looks: Flag in the wind, Picture on cloth, String lights.
  - **Smoke and fire** (`js/packs/smoke-3d.js`, `js/geo/volume.js`). Smoke 3D fills a box with real 3D smoke, fire, or
    both. It comes from a fire at the bottom, from a shape or line plugged into its first port, which then burns all
    over, or from your finger. It rises with the heat, curls, swirls and tumbles, drifts in the wind, and flows round
    whatever is plugged into its second port. Flames glow the way fire does, by their temperature: deep red at the
    edges, then orange, then a yellow-white middle many times brighter. Their edges are crisp, and they burn in
    licking tongues finer than the grid, drawn from detail that moves with the flames. The fire gives off its own
    flickering light, which Render 3D adds to the scene, so it lights the things round it and its own smoke. Flames
    can also be a blue gas flame, magic, or the smoke's own colour glowing. Render 3D lights the smoke with the
    scene's first light, so thick smoke shades itself, and the smoke gets the same fine wisps (they can be turned off
    on a slow phone). Drag a finger across the screen to stir it. It is a stable-fluids solver that runs on the
    graphics chip on a 32, 48 or 64-cell grid, and Render 3D draws it by marching rays through the box, so solid
    things hide it and it hides solid things. Transform, the shape tools and the Cloner move and copy it like any
    other object. Looks: Campfire, Smoke past a ball, Gas ring.
- **Three nodes that rebuild any picture or video in 3D**, each one node with several outputs (dots on its right) and
  sound and control inputs that take a signal:
  - **Fractured Tides** (`js/packs/tides-3d.js`): a sea of up to a million points that folds and breaks apart, with
    tracked points, links, red markers, a measuring box, live readings and three analysis panels.
  - **Vector Bloom** (`js/packs/bloom-3d.js`): squares and blocks, small where there is detail, that drift off and come
    back exactly, with boxes, measuring lines and numbers taken from the real pieces.
  - **Spectral Embroidery** (`js/packs/embroidery.js`): stitches and threads of light along every contour, moved by the
    video's own movement, in five layers with trails.
  All three share `js/fields.js` (picture analysis, point tracking, markers, automatic detail for slower devices).
- **Region tracker** follows up to 12 textured areas. Try **Looks → Tracked fragments**. Load your clip in Footage.
  Draw around a petal or another recognisable feature in Region tracker, or clear the pad for automatic selection.
  The pad stores starting rectangles. Let the clip play from the same position to repeat a manual track.
  A patch keeps an ID while it translates, changes size or briefly disappears. A long occlusion, fast cuts, flat
  colours and similar patterns can lose a track. This is local image matching, not semantic segmentation.
  Plug a depth map into the second input for relative Z. Otherwise brightness estimates depth.
  The main output previews the boxes. Keep the original footage on each effect's picture input.
  The other outputs drive these ready-made Looks.

  | Look | Wiring from Region tracker |
  | --- | --- |
  | Tracked fragments | Tracked mask → Spatial Cell Decomposition mask. Choose “Only where the mask is bright” to follow the boxes. |
  | Tracked bloom | Detail → Vector Bloom where it breaks, tracked mask → mask |
  | Tracked tides | Depth → Fractured Tides depth map, tracked mask → mask |
  | Tracked stitches | Movement → Spectral Embroidery movement, tracked mask → mask |

  In Tracked fragments, detail controls local subdivision, velocity drives edge particles, and tracked depth moves
  the pieces forward and back. Master transformation at zero returns the connected picture. Keep the mask wire
  direct to carry region identities. Passing through a filter yields a regular brightness mask.
  Older projects without a placement choice use the whole frame. Version 9 compact links did not distinguish
  the two defaults, so choose subject again if needed and save a new link.
- **Spatial Cell Decomposition** (`js/packs/cells-3d.js`): a picture or video cut into 3D boxes that stand still while the
  piece in each one turns by itself, as a solid relief, a point cloud or layers; at 0 it is the picture again, pixel for
  pixel. Boxes go on the whole picture, only on the subject (the default: a plain background gets
  none), only on what moves, on one colour, where a mask is bright, or in spots drawn by hand on the picture.
  Six inputs (picture, depth, subdivision, rotation, displacement, mask) and five outputs. Look: Spatial cells.
- **AXIOM** (`js/packs/axiom-3d.js`): a machine that keeps taking itself apart, as a Look of 27 separate nodes.

- **My projects.** Every project you change is kept on the device by itself, with a picture. Open, rename, copy or delete them from the project menu.
- **Find a Look.** Each Look has a picture, and the list can be searched or narrowed to a kind.
- **Several nodes at once.** Press Select (or hold Shift), pick nodes or drag a box, then move, copy, paste, duplicate or delete them. Paste works between projects.
- **Video controls.** Play, speed, start and end points, and stepping through your own clips.
- **Live panel and second screen.** Your own sliders, buttons and pads over the picture, and the picture alone on a projector.
- **Face tracking, Fall & collide, Cut & combine 3D, Particle code.** A mesh and signals from a face, objects that pile up, one shape cut out of another, and your own code on every particle.
- **Home screen.** Add it to the home screen and it opens without a connection.

## Run it

It's a static site with no build step. The website is the `public/` folder: serve it with any static server and open `index.html`:

```
npm run serve        # or: cd public && python3 -m http.server 8080
```

The camera, microphone, hand tracking and motion sensors need HTTPS (or `localhost`).

## Deploy

Pushing to `main` deploys the `public/` folder through Cloudflare (Workers Builds), using `wrangler.jsonc`.

The live site is the Cloudflare Worker named in `wrangler.jsonc`: **`empty-rain-1dd3`**. Every push updates that
same address in place, so the link never changes. To open it, or to read the address off:

> Cloudflare dashboard → **Workers & Pages** → **empty-rain-1dd3**. The address is at the top of that page, in the
> form `https://empty-rain-1dd3.<account-subdomain>.workers.dev`.

Build settings (Worker → Settings → Build): repository `friesensam-wq/Flux-node`, branch `main`, build command
empty, deploy command `npx wrangler deploy`, root directory `/`.

## Tests

```
node --test tests/tracking.mjs  # Node 22.7+ without a browser
node tests/run.js tracking     # moving patch through the WebGL graph
npm test             # or: node tests/run.js [nodes|hd|clone|cloth|smoke|mosh|pops|looks|signals|loops|shader|blocks|midi|share|record|touch|files|td|tdops|colour|song|script|melt|axiom|tides|vbloom|sew]
```

Runs the site in headless Chromium (needs Playwright) and checks that:

- every node type and every Look renders without errors;
- Cloners make the clones each layout says, take a picture's colours, and hand unchanged clones on without uploading
  them again; effectors change only the clones their field reaches, and Look-at, Delay, Sound and a domino tip each do
  what they say;
- cloth falls and comes to rest over a ball, hangs without stretching, starts again by hand and by the clock, and
  follows a finger; rope sags smoothly between its ends without buckling, drapes over a box, and a coil keeps its turns;
- a datamosh keeps the old picture after a cut, drags a picture along exactly as far as the video moved, heals at a
  keyframe, keeps moving with bloom, and melts a still picture;
- smoke rises, drifts downwind, flows round a ball without getting inside it, comes off a burning shape's surface,
  follows a finger, stays finite under extreme settings, starts again by hand and by the clock, hides behind solid
  things in Render 3D, survives the shape tools and the Cloner, and frees its memory when deleted;
- particles fall under gravity, collide, die in a kill area, join with Multi spawn, flow as FLIP fluid, and shading
  doesn't pile up from frame to frame;
- signal chains, feedback loops and formulas work;
- every node has a TouchDesigner family; the Common page sets a node's size, pixel format, smoothness and Lock, and
  slider formulas follow time, the beat and signals by name, and survive saving and share links;
- the TouchDesigner operators do what they say: Resolution sizes, Fit lines up, Math adds, Select reads a node by
  name, Time machine and Cache select reach back in time, Keyboard, Button, Gamepad, Parameter and Table give the
  right values, the platonic solids have their faces, and Mirror, Sprinkle, Trace, Text 3D, Carve and Trail build
  what they should;
- Shader code compiles, reports errors on the right line and turns uniforms into controls;
- Blocks pack without changing the picture, publish controls, save, nest and unpack;
- MIDI in reads controllers and learns;
- Fractured Tides, Vector Bloom and Spectral Embroidery draw, fill every output, take signals, copy, save, share and
  survive every setting at both ends; so does Spatial Cell Decomposition, whose boxes stay still, whose pieces show the
  right part of the picture and which is exactly the picture again at 0; AXIOM draws, stays dark and keeps changing;
- share links come back exactly and never overwrite your own project;
- recordings come out as real MP4 files and go to the share sheet on a phone;
- a new project is 1080p, the quality is the frame's short side (an upright 1080p frame is 1080×1920), pixel settings keep
  their look at every quality, a new frame size keeps every node's state, Save frame uses the chosen quality while
  the preview is stepped down, and big photos shrink smoothly;
- nodes can be selected and dragged on a phone-sized touch screen;
- loaded files survive a reload.

## Layout

The website lives in `public/`; paths below are inside it.

| Path | What it is |
| :- | :- |
| `index.html` | The page and all of its CSS (kept inline so the claude.ai preview can show it) |
| `js/main.js` | App start-up: wires the editor, renderer, inputs, toolbar, phone modes and saving together |
| `js/engine.js` | Thin WebGL 2 layer: render targets, shader programs, full-screen passes |
| `js/geo/core.js`, `js/geo/render.js`, `js/geo/models.js`, `js/geo/volume.js` | The 3D build kit's scene (objects, copies, curves, materials, lights, camera), its renderer, 3D model import, and the ray marcher that draws smoke and fire |
| `js/packs/build-3d.js`, `js/packs/build-3d-tools.js`, `js/packs/clone-3d.js`, `js/packs/cloth-3d.js`, `js/packs/smoke-3d.js` | The 3D build nodes: shapes, Transform, Merge, Material, Camera, Light and Render 3D; the shape tools; the Cloner and its effectors; Cloth 3D and Rope 3D; Smoke 3D |
| `js/r3d.js` | Spectra's own 3D renderer: camera and light maths, instanced shapes, lit materials with real shadows, and the finishing chain (contact shadows, depth blur, glow, filmic tone mapping, edge smoothing). Used by the 3D instancing node in `js/packs/instance-3d.js` |
| `js/graph.js` | The graph model (nodes, cables, signal bindings, Block insides), undo history, and the per-frame runner |
| `js/editor.js` | The node map: touch and mouse interaction, menus, the settings panel |
| `js/kit.js` | Helpers for describing nodes (`R` slider, `S` menu, `C` colour, `B` switch, `T` text, `CODE` code editor, `G` group), `paramsOf` (a node's full settings, including ones it builds itself), categories, the shared GLSL prelude, colour helpers |
| `js/nodes.js` | The core effect nodes, and the registry that collects every pack |
| `js/pops/*.js` | The particle (POP) family: `core.js` (particle streams, passes, the shared renderer), `common.js`, `system-emit.js`, `forces.js`, `shade-render.js` |
| `js/packs/*.js` | Effect packs, one file per family (3D, glitch, organic, particles, touch, scans…) |
| `js/sources.js`, `js/mods.js` | Source nodes (footage, camera, text) and signal nodes |
| `js/demo.js`, `media/leaves.mp4` | The demo scenes in Footage: four drawn ones (Glowing tree, Thunderstorm, Dancer, Marble bust) and one filmed, Leaves (video), a 7-second muted loop fetched only when chosen |
| `js/chops.js` | Signal tools that wire into each other like TouchDesigner's CHOPs: Audio in, Audio spectrum, Analyze, Trigger, Lag, Math, Logic, Speed, Count, Hold, Delay. Signals are worked out every frame in wiring order (`Runner.frame` in `graph.js`) |
| `js/packs/chops-more.js` | More signal tools: Constant, Clock, Pulse, Beat, Timer, Keyframes, Null, Slope, Limit, Ease, Spring, Filter, Curve lookup, Dynamics, Merge, Switch, Cross fade, Formula (a small safe parser, no eval) and Record and loop |
| `js/packs/td-more.js` | The TouchDesigner operators Spectra lacked: Resolution, Fit, Math, Projection, Select, Cache select, Time machine, Trail graph, Screen capture; Keyboard, Gamepad, Parameter, Button, Performance; Table |
| `js/packs/sops-more.js` | More SOPs: Platonic solid, Superquad, Revolve, Mirror, Carve, Sprinkle, Trace, Text 3D, Trail, Signal line |
| `js/geo/contours.js` | Marching squares: a picture's outlines as lines, and solid shapes with depth (Trace, Text 3D) |
| `js/expr.js` | The formula parser behind slider formulas and the Formula signal |
| `js/packs/touch-ops.js` | Picture operators from TouchDesigner's TOP list: Blend two pictures, Channel mix, Reorder, Crop, Cross fade, Emboss, Flip, Level, Limit, Luma blur, Mirror, Monochrome, Normal map, Remap, Lookup, Threshold, RGB/HSV, Corner pin, Smooth edges, Matte, Switch, Layout, Cache, Slope and Optical flow |
| `js/packs/shader-code.js` | The Shader code node: live GLSL, uniforms as controls, per-line errors, Shadertoy compatibility, templates |
| `js/packs/blocks.js` | Blocks: the Block and Block input nodes, packing and unpacking chains, published controls, My blocks |
| `js/packs/midi-in.js`, `js/midi.js` | The MIDI in signal node, and Web MIDI input with Learn |
| `js/share.js` | Share links: slimming, compressing and reading a graph in the link |
| `js/delivery.js` | Recording format choice (MP4 first) and handing files to the phone's share sheet |
| `js/packs/loops.js` | Loop start and Loop end: feeds a whole chain's output back into its start (matched by loop number), the way a Feedback TOP wraps a network. Used by the Red liquid and Flow push Looks |
| `js/mesh.js`, `js/overlay.js`, `js/bodyhud.js`, `js/regions.js` | 3D mesh, tracking overlays, body tracking, shared tracker masks |
| `js/inputs.js`, `js/touch.js` | Camera, microphone, a video’s soundtrack (read from the file itself, which works on a phone), motion sensors, hand tracking, finger input |
| `js/scan.js` | Reads 3D scans (PLY, GLB, OBJ, XYZ) into point clouds |
| `js/store.js` | Keeps loaded footage and scans in the browser's storage on this device |
| `js/looks.js` | Ready-made graphs ("Looks") and the Surprise me generator |
| `vendor/video/` | [Mediabunny](https://mediabunny.dev) 1.66.8 (MPL-2.0) and [hevc.js](https://hevcjs.dev) core 1.9.3 with its Mediabunny plugin 0.2.0 (MIT), unchanged but for their import paths |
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
