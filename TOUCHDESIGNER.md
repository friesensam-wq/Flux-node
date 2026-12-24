# Spectra next to TouchDesigner

How Spectra's nodes line up with TouchDesigner's operator families, and what TouchDesigner has that Spectra
didn't. Spectra runs in a phone's browser, so anything that needs a desktop (NDI, Spout, Syphon, DMX over a cable,
Python, plug-in hardware such as Kinect) is left out on purpose. Status: ✅ added in this pass, ⏳ still to do,
— left out (needs a desktop).

## Families

Every node now belongs to one TouchDesigner family, shown as a tag on the node and as the tabs of the Add menu,
in TouchDesigner's colours:

| Family | What it carries | Spectra shelves |
|---|---|---|
| **TOP** (picture) | pictures, video | Sources, Generators, Filters, Composite, Glitch, Tracking, Simulation, 3D looks, Output |
| **CHOP** (channel) | numbers that change over time | Signal sources, Devices, Signal tools |
| **SOP** (surface) | 3D shapes | Shapes, Shape tools, Clone and effect, Physics |
| **POP** (points) | particles | System, Emitters, Forces, Shading, Render |
| **MAT** (material) | how a surface looks | Material |
| **COMP** (component) | cameras, lights, render, Blocks | Camera, Light, Render 3D, Block |
| **DAT** (data) | text and tables | Data (Table) |

## Settings

| TouchDesigner | Spectra |
|---|---|
| Parameter pages (tabs) | ✅ Settings with several groups show as pages: tap a page name to see just that group |
| Common page: Output Resolution | ✅ Every picture node: Resolution (project size, half, quarter, eighth, double, or custom width × height) |
| Common page: Pixel Format | ✅ 8-bit fixed, 16-bit float, 32-bit float |
| Common page: Input Smoothness | ✅ Interpolate (linear), nearest pixel, mipmapped |
| Bypass flag | had it (⏻ on the node) |
| Display / Viewer flag | had it (👁 on the node) |
| Lock flag | ✅ Lock on the Common page: the node keeps its last picture |
| Expression mode on a parameter | ✅ Any slider can take a formula instead of a value (`sin(t)`, `beat`, `t*0.1`) |
| Export (CHOP → parameter) | had it (wire a signal onto a setting) |
| Global resolution, aspect | had it (project Quality and Shape) |
| Node info (resolution, format, cook time) | ✅ shown at the foot of the Common page |
| Timeline, tempo (BPM) | ⏳ |
| Perform mode / Window COMP on a second screen | ✅ Second screen, in the project menu |

## TOPs

Had: Movie File In (Footage), Video Device In (Camera), Text, Constant, Ramp (Gradient), Noise, Circle and
Rectangle (Shape), Transform, Flip, Crop, Corner Pin, Displace, Lens Distort (Lens warp), Blur, Luma Blur, Edge,
Emboss, Bloom, Feedback, Level, Limit, Threshold, Monochrome, HSV Adjust (Color grade), RGB to HSV / HSV to RGB,
Channel Mix, Reorder, Lookup, Remap, Normal Map, Convolve, Chroma Key, RGB Key, Matte, Composite (Over, Under,
Add, Multiply, Screen, Difference…), Cross, Switch, Layout, Tile (Mirror & tile), Mirror, Cache (freeze), Slope,
Anti Alias, Optical Flow, Blob Track, GLSL (Shader code), Render (Render 3D), SSAO and Render Pass (in Render 3D),
Null, Movie File Out (Record).

| Missing TOP | Status |
|---|---|
| Resolution | ✅ Resolution (half, quarter, eighth, double, a typed size; smooth or hard pixels) |
| Fit | ✅ Fit (fit inside, fill, stretch, actual pixels, lined up anywhere) |
| Time Machine (a picture says how far back in time each pixel is) | ✅ Time machine (port 2 or a built-in map) |
| Cache with an index (Cache Select) | ✅ Cache select (a frame back, a loop, back and forth, or scrubbed; freeze to loop a moment) |
| Math (add, multiply, gamma, range per channel) | ✅ Math |
| Function (sqrt, pow, log, sin per pixel) | ✅ in Math |
| Projection (equirectangular ⇄ fisheye ⇄ dome) | ✅ Projection (dome, little planet, look-around view, fisheye to panorama, cube cross) |
| Screen Grab | ✅ Screen capture (asks the browser for a window, a tab or the screen; computers only) |
| Select (a picture from anywhere, without a wire) | ✅ Select (by the node's name) |
| Lookup with a .cube file, colour wheels | ✅ LUT (film looks), Colour wheels |
| Texture 3D | ⏳ |
| Face Track | ✅ Face tracking, and Face as a signal |
| NDI, Spout, Syphon, Video Stream, Web Render | — |

## CHOPs

Had: LFO and Pattern (LFO wave), Noise (Smooth noise, Wander), Lag, Math, Logic, Speed, Count, Hold, Delay, Constant,
Clock, Pulse, Beat, Timer, Keyframe (Animation COMP), Null, Slope, Limit, S Curve (Ease), Spring, Filter, Lookup
(Curve lookup), Audio Dynamics, Merge, Composite, Switch, Cross, Expression (Formula), Record, Trigger, Envelope,
Audio Spectrum, Analyze, MIDI In, Audio Device In, Mouse In (Pointer), Sequencer, plus phone tilt, shake and finger.
Spectra's signals carry one channel each; TouchDesigner's carry many.

| Missing CHOP | Status |
|---|---|
| Keyboard In | ✅ Keyboard (held, toggle, pulse, count) |
| Joystick (gamepad) | ✅ Gamepad (sticks, triggers, buttons) |
| Audio File In | ✅ your own song or sound file, for every node that listens |
| Parameter (read another node's setting) | ✅ Parameter (by node and setting name) |
| Panel / Button COMP (button, toggle) | ✅ Button (press in the settings or with a key) |
| Trail (the last seconds drawn as a graph) | ✅ Trail graph (a picture) and Signal line (in 3D) |
| Info / Perform (frame rate) | ✅ Performance (frame rate, frame time, node time) |
| OSC In, WebSocket | ⏳ |
| MIDI Out, Audio Oscillator, Audio Device Out | ⏳ |
| DMX, Art-Net, Serial, LTC, Hokuyo, Leap Motion | — |

## SOPs

Had: Sphere, Box, Torus, Tube, Grid / Rectangle, Circle, Line, Helix (Spiral), File In (3D model), Transform, Merge,
Twist, Bend, Noise, Subdivide, Extrude, Sweep, Copy, Spring (Cloth, Rope), plus Cloner, Effectors and Smoke 3D.

| Missing SOP | Status |
|---|---|
| Platonic solids (tetra, octa, dodeca, icosa), Superquad | ✅ Platonic solid (divide and puff into a geodesic sphere), Superquad |
| Revolve | ✅ (a vase until a line is plugged in) |
| Mirror | ✅ |
| Carve (draw a curve on over time) | ✅ (draws on, off, or runs a piece along; shapes build up) |
| Sprinkle (scatter points over a surface) | ✅ (balls, cubes or spikes standing on the surface) |
| Trace (a picture's outlines as 3D curves) | ✅ (lines, or solid shapes with depth) |
| Text (3D letters) | ✅ Text 3D |
| Trail (a moving shape leaves copies) | ✅ (shrinking, fading, or both) |
| CHOP to SOP (a signal drawn as a line) | ✅ Signal line |
| Boolean | ✅ Cut & combine 3D |
| Resample, Lattice, Skin | ⏳ |

## POPs

Spectra's particles follow TouchDesigner's Particle and Force POPs (emitters, forces, shading, render).

| Missing POP | Status |
|---|---|
| GLSL POP (your own code on every particle) | ✅ Particle code |
| Analyze POP (count, average position as signals) | ⏳ |
| Quantize, Relax, Line Resample, Histogram | ⏳ |

## MATs

Had: PBR, Phong, Constant, Wireframe, Point Sprite and glass are all Surfaces of the Material node.

| Missing MAT | Status |
|---|---|
| GLSL MAT | ⏳ |

## DATs

| Missing DAT | Status |
|---|---|
| Table / Text DAT (a list of words or numbers) | ✅ Table (steps through rows on the beat, on a timer, at random, or by slider) |
| Script DAT and Script CHOP (your own JavaScript) | ✅ Script (its own small language: it can only do sums and move sliders, so a shared project can't run harmful code) |
| Web Client DAT (fetch data from a web address) | ⏳ it reaches outside the device |
| WebSocket DAT, OSC In DAT | ⏳ |
| Execute DATs, Folder, File In/Out, Serial, TCP/UDP | — |

## COMPs

Had: Base / Container (Block), Geometry (Transform 3D, 3D instancing), Camera, Light, Environment Light (in Render
3D), Animation (Keyframes).

| Missing COMP | Status |
|---|---|
| Window (output on a second screen or projector) | ✅ Second screen |
| Replicator | ⏳ |
| Bullet Solver (rigid bodies) | ✅ Fall & collide |
| UI panels (sliders, buttons, XY pad) | ✅ Live panel, in the project menu |
