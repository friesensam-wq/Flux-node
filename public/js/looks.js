// Starter graphs. Each is a ready-made chain you can pull apart. The first five are built from the reference clips.
import { NODE_LIST, NODE_TYPES } from './nodes.js';
import { isGeoDef, isSigDef } from './kit.js';

const GX = 250,
  GY = 186;
function make(nodes) {
  return g => {
    const ids = {};
    // `id` is only ever set when a node is being carried over from the project you were just in, so
    // that cfg.files (node id -> the file saved on this device) still points at its picture.
    for (const n of nodes) ids[n.k] = g.add(n.type, { x: n.col * GX, y: n.row * GY, params: n.p || {}, id: n.id }).id;
    for (const n of nodes) {
      (n.in || []).forEach((s, i) => {
        // 'tide:2' takes the node's third output
        const [k, port] = String(s || '').split(':');
        if (k) g.connect(ids[k], ids[n.k], i, port | 0);
      });
      for (const [param, src, amt, mode] of n.bind || []) {
        const b = g.bind(ids[n.k], param, ids[src], amt);
        if (b && mode) mode === 'add' ? (b.mode = 'add') : delete b.mode;
      }
    }
  };
}
// One camera for every 3D node in a scene: they only read as one space if they turn together, and the
// stepped turn (swing, settle, tilt, settle) only reads if nothing is turning on its own at the same time.
const CAM3D = { rx: 0, ry: 0, rz: 0, turn: 0, spin: 10, swing: 20, zoom: 0.78, cam: 3.6 };
const chain = nodes => nodes.map(n => NODE_TYPES[n.type].label);
const pre = (type, name) => ({ ...NODE_TYPES[type].presets.find(q => q.n === name).p });

const defs = [
  {
    name: 'Head scan',
    note: 'Voxel bust in a 3D cage, with tracker dots and blue corruption blocks.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 3 } },
      {
        k: 'ms',
        type: 'mesh',
        col: 1,
        row: 0,
        in: ['m'],
        p: { mode: 3, detail: 150, height: 0.7, cage: true, floor: true, ry: -18, rx: 12, zoom: 1.05 },
        bind: [['ry', 'lf', 0.12]],
      },
      { k: 'tn', type: 'trackernet', col: 2, row: 0, in: ['ms'], p: { count: 9, thr: 0.3, tint: '#7dffc4' } },
      { k: 'pa', type: 'patches', col: 3, row: 0, in: ['tn'], p: { count: 9, solid: 0.22, color: '#19d9c8' } },
      { k: 'hd', type: 'hud', col: 4, row: 0, in: ['pa'] },
      { k: 'out', type: 'output', col: 5, row: 0, in: ['hd'] },
      { k: 'lf', type: 'lfo', col: 1, row: 1.2, p: { rate: 0.06 } },
    ],
  },
  {
    name: 'Wave of Eternity',
    note: 'Stippled particle dust, plexus lines, a text block and a strip of stage thumbnails.',
    nodes: [
      { k: 'a', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      { k: 'b', type: 'stipple', col: 1, row: 0, in: ['a'], p: { color: 1, tint: '#9fd0ff', size: 4 } },
      { k: 'c', type: 'plexus', col: 2, row: 0, in: ['b'], p: { color: '#bcd8ff' } },
      { k: 'e', type: 'text', col: 2, row: 1.3 },
      { k: 'f', type: 'composite', col: 3, row: 0, in: ['c', 'e'], p: { mode: 1 } },
      { k: 'd', type: 'edge', col: 1, row: 1.3, in: ['a'] },
      { k: 'g', type: 'strip', col: 4, row: 0, in: ['f', 'a', 'b', 'd'] },
      { k: 'out', type: 'output', col: 5, row: 0, in: ['g'] },
    ],
  },
  {
    name: 'Lightning net',
    note: 'Night grade with bright-spot boxes joined by thin lines.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 1 } },
      { k: 'cg', type: 'colorgrade', col: 1, row: 0, in: ['m'], p: { sat: 0.7, tintAmt: 0.45, tint: '#3a62c8', contrast: 1.15 } },
      { k: 'bt', type: 'blobtrack', col: 2, row: 0, in: ['cg'], p: { count: 14, thr: 0.38 } },
      { k: 'cr', type: 'crt', col: 3, row: 0, in: ['bt'], p: { curve: 0, scan: 0.08, mask: 0, flicker: 0, grain: 0.06, vig: 0.5 } },
      { k: 'out', type: 'output', col: 4, row: 0, in: ['cr'] },
    ],
  },
  {
    name: 'Motion boxes',
    note: 'Whatever moves gets labelled boxes and a noisy purple-blue fill.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 2 } },
      { k: 'mb', type: 'motionbox', col: 1, row: 0, in: ['m'] },
      { k: 'cr', type: 'crt', col: 2, row: 0, in: ['mb'], p: { curve: 0, scan: 0.12, mask: 0, flicker: 0, grain: 0.05, vig: 0.4 } },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['cr'] },
    ],
  },
  {
    name: 'Tree dissolve',
    note: 'A glowing tree that breaks into blocks, with prism edges and bloom.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      { k: 'ds', type: 'dissolve', col: 1, row: 0, in: ['m'], p: { amount: 0.6, block: 34 }, bind: [['amount', 'lf', 1.1]] },
      { k: 'rg', type: 'rgbsplit', col: 2, row: 0, in: ['ds'], p: { amount: 0.012 } },
      { k: 'bl', type: 'bloom', col: 3, row: 0, in: ['rg'], p: { thr: 0.55, amount: 1.1 } },
      { k: 'out', type: 'output', col: 4, row: 0, in: ['bl'] },
      { k: 'lf', type: 'lfo', col: 1, row: 1.2, p: { rate: 0.12 } },
    ],
  },
  {
    name: 'Thread body',
    note: 'A figure rebuilt from thousands of drifting threads, turning in 3D, with an audio scope panel underneath.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 2 } },
      { k: 't', type: 'threadbody', col: 1, row: 0, in: ['m'] },
      { k: 'sp', type: 'scopepanel', col: 2, row: 0, in: ['t'] },
      { k: 'g', type: 'colorgrade', col: 3, row: 0, in: ['sp'] },
      { k: 'out', type: 'output', col: 4, row: 0, in: ['g'] },
    ],
  },
  {
    name: 'Hand tracker',
    note: 'Boxes, ID numbers and blue fingertip lenses that follow your hand. Start the camera and hand tracking.',
    nodes: [
      { k: 'cam', type: 'camera', col: 0, row: 0 },
      { k: 'h', type: 'handmark', col: 1, row: 0, in: ['cam'] },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['h'] },
    ],
  },
  {
    name: 'Smeared bloom',
    note: 'Colors pulled into long, soft, breathing streaks with a dreamy glow.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      { k: 's', type: 'smear', col: 1, row: 0, in: ['m'] },
      { k: 'b', type: 'bloom', col: 2, row: 0, in: ['s'], p: { amount: 0.5 } },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'Code tree',
    note: 'A tree swaying in the wind, its glowing branches made of tiny flickering characters.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      { k: 'w', type: 'sway', col: 1, row: 0, in: ['m'] },
      { k: 'gl', type: 'glyphglow', col: 2, row: 0, in: ['w'] },
      { k: 'b', type: 'bloom', col: 3, row: 0, in: ['gl'], p: { amount: 1.2 } },
      { k: 'out', type: 'output', col: 4, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'Burning tracker',
    note: 'The bright parts catch fire while tracker boxes and blue patches lock onto the flames.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      { k: 'f', type: 'fire', col: 1, row: 0, in: ['m'] },
      { k: 'tn', type: 'trackernet', col: 2, row: 0, in: ['f'] },
      { k: 'pa', type: 'patches', col: 3, row: 0, in: ['tn'], p: { count: 6, color: '#4aa3ff' } },
      { k: 'out', type: 'output', col: 4, row: 0, in: ['pa'] },
    ],
  },
  {
    name: 'Particle studio',
    note: 'Your picture rebuilt from glowing particles you can reshape: dots, rings, donuts, lines, stars or real 3D objects. Open the Particle studio node and try its Quick looks.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 3 } },
      { k: 'p', type: 'particles', col: 1, row: 0, in: ['m'], p: { depth: 1, ry: -20, rx: 12, sway3: 12 } },
      { k: 'b', type: 'bloom', col: 2, row: 0, in: ['p'], p: { amount: 0.6 } },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'Flower data',
    note: 'Picture tilted in 3D, broken into square particles, with wire boxes, a measuring-grid tracker and a moody color look. Every part is its own node.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      { k: 'cw', type: 'colorwash', col: 1, row: 0, in: ['m'], p: { mode: 2, amount: 0.6, black: 0.5 } },
      { k: 'tl', type: 'tilt3d', col: 2, row: 0, in: ['cw'] },
      { k: 'sq', type: 'squareparts', col: 3, row: 0, in: ['tl'] },
      { k: 'vb', type: 'voxelboxes', col: 4, row: 1, in: ['sq'] },
      { k: 'ws', type: 'wireswarm', col: 4, row: 0, in: ['vb'], p: { count: 24 } },
      { k: 'gt', type: 'gridtrack', col: 5, row: 0, in: ['ws'] },
      { k: 'out', type: 'output', col: 6, row: 0, in: ['gt'] },
    ],
  },
  {
    name: 'Crystal in a cube',
    note: 'A flat picture held inside a turning wire cube as a rainbow 3D point cloud, with floating dust.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 3 } },
      { k: 'cw', type: 'colorwash', col: 1, row: 0, in: ['m'], p: { black: 0 } },
      { k: 'wc', type: 'wirecube', col: 2, row: 0, in: ['cw'] },
      {
        k: 'du',
        type: 'dust3d',
        col: 3,
        row: 0,
        in: ['wc'],
        p: { count: 400, size: 0.8, cmode: 2, alpha: 0.45, dot: 2.2, dim: 1, gain: 1.2 },
      },
      { k: 'out', type: 'output', col: 4, row: 0, in: ['du'] },
    ],
  },
  {
    name: 'Sparkle orb',
    note: 'The picture as twinkling sparkle dust, with a glowing orb wandering through it and pushing the sparkles away.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      { k: 'sp', type: 'sparkle', col: 1, row: 0, in: ['m'] },
      { k: 'ro', type: 'repelorb', col: 2, row: 0, in: ['sp'] },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['ro'] },
    ],
  },
  {
    name: 'Body in space',
    note: 'A point-cloud figure in a dark room of long measuring lines, with slit-scan streaks cutting across.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 2 } },
      { k: 'p3', type: 'points3d', col: 1, row: 0, in: ['m'], p: { detail: 320, depth: 1.6 } },
      { k: 'sl', type: 'spacelines', col: 2, row: 0, in: ['p3'] },
      { k: 'st', type: 'slitstreak', col: 3, row: 0, in: ['sl'] },
      { k: 'out', type: 'output', col: 4, row: 0, in: ['st'] },
    ],
  },
  {
    name: 'Emission face',
    note: 'Bright parts burn off into streams of glowing particles drifting upward.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 3 } },
      { k: 'e', type: 'emit', col: 1, row: 0, in: ['m'] },
      { k: 'sp', type: 'sparkle', col: 2, row: 0, in: ['e'], p: { pic: 0.7, density: 160, boost: 1 } },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['sp'] },
    ],
  },
  {
    name: 'Thermal boxes',
    note: 'Machine vision boxes on a grey picture, with a heat-camera view showing only inside each box.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 2 } },
      { k: 'th', type: 'thermal', col: 1, row: 1.3, in: ['m'] },
      { k: 'v', type: 'vision', col: 2, row: 0, in: ['m', 'th'], p: { dim: 0.7, mono: 1, style: 1, label: 2, fill: 1, share: 1 } },
      { k: 'cr', type: 'crt', col: 3, row: 0, in: ['v'], p: { curve: 0, scan: 0.15, mask: 0, flicker: 0, grain: 0.05, vig: 0.4 } },
      { k: 'out', type: 'output', col: 4, row: 0, in: ['cr'] },
    ],
  },
  {
    name: 'Body HUD',
    note: 'Person, face and joint boxes with labels, code and a status line over any picture. Load your own video in Footage.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 2 } },
      { k: 'b', type: 'bodyhud', col: 1, row: 0, in: ['m'], p: { dim: 0.8 } },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'Mosh boxes',
    note: 'Moving things get boxes. Inside them the picture is datamoshed; the background stays clean.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 2 } },
      { k: 'dm', type: 'datamosh', col: 1, row: 1.3, in: ['m'], p: { amount: 1, gain: 1.6, blocky: 0.6 } },
      {
        k: 'v',
        type: 'vision',
        col: 2,
        row: 0,
        in: ['m', 'dm'],
        p: { detect: 0, layout: 0, style: 2, label: 3, trail: 24, grow: 2, fill: 1, share: 1, mono: 0, dim: 1 },
      },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['v'] },
    ],
  },
  {
    name: 'ASCII boxes',
    note: 'A bust where only the bright areas are boxed and rebuilt from characters.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 3 } },
      { k: 'a', type: 'ascii', col: 1, row: 1.3, in: ['m'], p: { color: 2, cell: 9 } },
      {
        k: 'v',
        type: 'vision',
        col: 2,
        row: 0,
        in: ['m', 'a'],
        p: { detect: 1, thr: 0.45, layout: 0, style: 0, label: 1, dim: 0.5, grow: 2, min: 6, fill: 1, share: 1 },
      },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['v'] },
    ],
  },
  {
    name: 'Tape ghost',
    note: 'The tree on worn VHS tape with static.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      { k: 'vh', type: 'vhs', col: 1, row: 0, in: ['m'] },
      { k: 'ns', type: 'noisefx', col: 2, row: 0, in: ['vh'], p: { amount: 0.2 } },
      { k: 'b', type: 'bloom', col: 3, row: 0, in: ['ns'] },
      { k: 'out', type: 'output', col: 4, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'Pixel sort',
    note: 'Bright pixels stream downward in streaks.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      { k: 'ps', type: 'pixelsort', col: 1, row: 0, in: ['m'] },
      { k: 'b', type: 'bloom', col: 2, row: 0, in: ['ps'], p: { thr: 0.75, amount: 0.6 } },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'Matrix bust',
    note: 'Falling green glyphs that glow where the picture is bright.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 3 } },
      { k: 'mr', type: 'matrixrain', col: 1, row: 0, in: ['m'] },
      { k: 'b', type: 'bloom', col: 2, row: 0, in: ['mr'] },
      { k: 'cr', type: 'crt', col: 3, row: 0, in: ['b'], p: { curve: 0.1, scan: 0.25, mask: 0, flicker: 0, grain: 0.05, vig: 0.5 } },
      { k: 'out', type: 'output', col: 4, row: 0, in: ['cr'] },
    ],
  },
  {
    name: 'Dancer echo',
    note: 'Long-exposure ghost trails of the dancer with prism edges.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 2 } },
      { k: 'e', type: 'echo', col: 1, row: 0, in: ['m'], p: { count: 6, gap: 0.09, decay: 0.85 } },
      { k: 'r', type: 'rgbsplit', col: 2, row: 0, in: ['e'], p: { amount: 0.01 } },
      { k: 'b', type: 'bloom', col: 3, row: 0, in: ['r'] },
      { k: 'out', type: 'output', col: 4, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'Coral growth',
    note: 'Reaction-diffusion that grows on its own.',
    nodes: [
      { k: 'rd', type: 'reactdiff', col: 0, row: 0 },
      { k: 'b', type: 'bloom', col: 1, row: 0, in: ['rd'], p: { amount: 0.7 } },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'Hyperspace',
    note: 'Starfield streaming past, with CRT glow.',
    nodes: [
      { k: 's', type: 'starfield', col: 0, row: 0 },
      { k: 'b', type: 'bloom', col: 1, row: 0, in: ['s'] },
      { k: 'cr', type: 'crt', col: 2, row: 0, in: ['b'], p: { curve: 0.15, scan: 0.15, mask: 0.1, flicker: 0.03, grain: 0.06, vig: 0.7 } },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['cr'] },
    ],
  },
  {
    name: 'Ink sketch',
    note: 'The bust redrawn as pen cross-hatching on paper.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 3, gain: 1.6 } },
      { k: 'h', type: 'crosshatch', col: 1, row: 0, in: ['m'] },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['h'] },
    ],
  },
  {
    name: 'Liquid prism',
    note: 'Warped color field folded into a kaleidoscope with prism edges.',
    nodes: [
      { k: 'f', type: 'flow', col: 0, row: 0 },
      { k: 'k', type: 'kaleido', col: 1, row: 0, in: ['f'], bind: [['rotate', 'lf', 1]] },
      { k: 'r', type: 'rgbsplit', col: 2, row: 0, in: ['k'], p: { style: 1, amount: 0.03 } },
      { k: 'b', type: 'bloom', col: 3, row: 0, in: ['r'] },
      { k: 'out', type: 'output', col: 4, row: 0, in: ['b'] },
      { k: 'lf', type: 'lfo', col: 1, row: 1.2, p: { rate: 0.05 } },
    ],
  },
  {
    name: 'Terrain wire',
    note: 'Noise lifted into a glowing wireframe landscape that pulses with a beat.',
    nodes: [
      { k: 'n', type: 'noise', col: 0, row: 0, p: { scale: 2.4 } },
      {
        k: 'm',
        type: 'mesh',
        col: 1,
        row: 0,
        in: ['n'],
        p: { mode: 0, detail: 110, height: 0.6, tint: '#8fe9ff', color: 1, rx: 52, ry: 0, spin: 6, zoom: 1.05, gain: 0.45 },
        bind: [['height', 'au', 0.8]],
      },
      { k: 'b', type: 'bloom', col: 2, row: 0, in: ['m'], p: { amount: 1.1, thr: 0.3 } },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['b'] },
      { k: 'au', type: 'audio', col: 1, row: 1.2 },
    ],
  },
  {
    name: 'Halftone pop',
    note: 'Flowing color turned into print dots, then re-graded.',
    nodes: [
      { k: 'f', type: 'flow', col: 0, row: 0, p: { c2: '#ff2d75', c3: '#ffe14a' } },
      { k: 'h', type: 'halftone', col: 1, row: 0, in: ['f'], p: { size: 10 } },
      { k: 'c', type: 'colorgrade', col: 2, row: 0, in: ['h'], p: { contrast: 1.2 } },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['c'] },
    ],
  },
  {
    name: 'Signal rot',
    note: 'Tunnel rings fed back into themselves, then torn and scanned.',
    nodes: [
      { k: 't', type: 'tunnel', col: 0, row: 0 },
      { k: 'fb', type: 'feedback', col: 1, row: 0, in: ['t'], p: { rotate: 1.2, decay: 0.94 } },
      { k: 'g', type: 'glitch', col: 2, row: 0, in: ['fb'] },
      { k: 'cr', type: 'crt', col: 3, row: 0, in: ['g'] },
      { k: 'out', type: 'output', col: 4, row: 0, in: ['cr'] },
    ],
  },
  {
    name: 'ASCII storm',
    note: 'The thunderstorm rebuilt from green characters.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 1 } },
      { k: 'a', type: 'ascii', col: 1, row: 0, in: ['m'] },
      { k: 'b', type: 'bloom', col: 2, row: 0, in: ['a'] },
      { k: 'cr', type: 'crt', col: 3, row: 0, in: ['b'] },
      { k: 'out', type: 'output', col: 4, row: 0, in: ['cr'] },
    ],
  },
  {
    name: 'Ridge portrait',
    note: 'A bust drawn as stacked pulsing lines.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 3 } },
      { k: 'r', type: 'ridges', col: 1, row: 0, in: ['m'], bind: [['amp', 'au', 0.6]] },
      { k: 'b', type: 'bloom', col: 2, row: 0, in: ['r'], p: { amount: 1 } },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['b'] },
      { k: 'au', type: 'audio', col: 1, row: 1.2, p: { band: 0 } },
    ],
  },
  {
    name: 'Hand-drawn light',
    note: 'Camera edges that smear into trails. Wave your hand to steer (press Start hand tracking).',
    nodes: [
      { k: 'c', type: 'camera', col: 0, row: 0 },
      { k: 'e', type: 'edge', col: 1, row: 0, in: ['c'], p: { mode: 2, gain: 3.5 } },
      { k: 'fb', type: 'feedback', col: 2, row: 0, in: ['e'], p: { decay: 0.95 }, bind: [['zoom', 'h', 0.6]] },
      { k: 'b', type: 'bloom', col: 3, row: 0, in: ['fb'] },
      { k: 'out', type: 'output', col: 4, row: 0, in: ['b'] },
      { k: 'h', type: 'hand', col: 2, row: 1.2 },
    ],
  },
  {
    name: 'Glass cube',
    note: 'Your footage wrapped on a spinning, lit 3D cube with soft shadows and a halo.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 3 } },
      { k: 'o', type: 'obj3d', col: 1, row: 0, in: ['m'], p: { shape: 2, bgm: 1 } },
      { k: 'b', type: 'bloom', col: 2, row: 0, in: ['o'] },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'Terrain flight',
    note: 'Fly low over mountains built from your footage, with haze and glowing grid lines.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      { k: 't', type: 'terrain3d', col: 1, row: 0, in: ['m'], p: { wire: 0.6 } },
      { k: 'g', type: 'godrays', col: 2, row: 0, in: ['t'], p: { y: 0.3, inten: 1 } },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['g'] },
    ],
  },
  {
    name: 'Tunnel ride',
    note: 'A corkscrew tunnel with your footage on the walls and light pulses.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 1 } },
      { k: 't', type: 'tunnel3d', col: 1, row: 0, in: ['m'], p: { shape: 2 } },
      { k: 'b', type: 'bloom', col: 2, row: 0, in: ['t'] },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'Mandelbulb',
    note: 'A ray-marched 3D fractal that morphs and glows.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 3 } },
      { k: 'f', type: 'fractal3d', col: 1, row: 0, in: ['m'] },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['f'] },
    ],
  },
  {
    name: 'Depth parallax',
    note: 'A flat picture turned 2.5D with drifting camera, depth of field and moving lights.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 3 } },
      { k: 'p', type: 'parallax', col: 1, row: 0, in: ['m'], p: { dof: 1.2 } },
      { k: 'l', type: 'bumplight', col: 2, row: 0, in: ['p'] },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['l'] },
    ],
  },
  {
    name: 'Dust portrait',
    note: 'Thousands of 3D particles that only show where your footage is bright, so the picture forms out of dust.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 3 } },
      { k: 'p', type: 'particles3d', col: 1, row: 0, in: ['m'], p: { gate: 1, ghost: 0, density: 11, size: 0.3 } },
      { k: 'b', type: 'bloom', col: 2, row: 0, in: ['p'] },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'Neon city',
    note: 'Your footage built as lit 3D towers with glowing roofs, sonar ripples and fog, orbiting.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      {
        k: 'c',
        type: 'cubecity',
        col: 1,
        row: 0,
        in: ['m'],
        p: { color: 1, tint: '#35f0ff', glow: 1.6, topc: '#ff4fd8', fog: 1.2, wave: 0.6 },
      },
      { k: 'b', type: 'bloom', col: 2, row: 0, in: ['c'] },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'Chrome ring',
    note: 'A chrome hero object circled by melting shapes over a mirror floor, reflecting your footage.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      { k: 's', type: 'scene3d', col: 1, row: 0, in: ['m'], p: { mat: 0, op: 1, count: 7 } },
      { k: 'b', type: 'bloom', col: 2, row: 0, in: ['s'] },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'Kaleido crystal',
    note: 'Iridescent shapes folded into six mirrored slices.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      { k: 's', type: 'scene3d', col: 1, row: 0, in: ['m'], p: { mat: 5, slices: 6, op: 1, count: 4, camspin: 14, floor: false } },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['s'] },
    ],
  },
  {
    name: 'Synthwave drive',
    note: 'Retro sun and grid with moving glow, scanlines and bloom.',
    nodes: [
      { k: 'g', type: 'retrogrid', col: 0, row: 0 },
      { k: 'c', type: 'crt', col: 1, row: 0, in: ['g'] },
      { k: 'b', type: 'bloom', col: 2, row: 0, in: ['c'] },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'Storm sea',
    note: 'A choppy 3D ocean with a stormy sky and a flash of lightning.',
    nodes: [
      { k: 'o', type: 'ocean3d', col: 0, row: 0, p: { height: 1, chop: 1.8, sky1: '#2a3340', sky2: '#8a96a8', sea: '#1c3a4a', foam: 1 } },
      { k: 'out', type: 'output', col: 1, row: 0, in: ['o'] },
    ],
  },
  {
    name: 'Planet with moon',
    note: 'Your footage becomes the surface of a spinning planet with atmosphere and a moon.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      { k: 'p', type: 'planet3d', col: 1, row: 0, in: ['m'] },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['p'] },
    ],
  },
  {
    name: 'Liquid chrome',
    note: 'Merging chrome blobs reflecting your footage.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      { k: 'l', type: 'metal3d', col: 1, row: 0, in: ['m'] },
      { k: 'b', type: 'bloom', col: 2, row: 0, in: ['l'] },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'Crystal cave flight',
    note: 'Fly through a glowing neon cavern.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      { k: 'c', type: 'cave3d', col: 1, row: 0, in: ['m'] },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['c'] },
    ],
  },
  {
    name: 'Gyroscope',
    note: 'Tumbling chrome rings around a core.',
    nodes: [
      { k: 'g', type: 'gyro3d', col: 0, row: 0 },
      { k: 'b', type: 'bloom', col: 1, row: 0, in: ['g'] },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'Hex terminal',
    note: 'Your footage rebuilt from hex characters over a green terminal glow.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      { k: 'h', type: 'hexdata', col: 1, row: 0, in: ['m'], p: { color: 1 } },
      { k: 'b', type: 'bloom', col: 2, row: 0, in: ['h'] },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'Corrupt file',
    note: 'Block corruption, databend, bit flips and signal loss stacked together.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      { k: 'a', type: 'blockcorrupt', col: 1, row: 0, in: ['m'] },
      { k: 'd', type: 'databend', col: 2, row: 0, in: ['a'], p: { amt: 0.3 } },
      { k: 'b', type: 'bitcrush', col: 3, row: 0, in: ['d'], p: { bits: 5, flip: 0.3 } },
      { k: 's', type: 'signalloss', col: 4, row: 0, in: ['b'] },
      { k: 'out', type: 'output', col: 5, row: 0, in: ['s'] },
    ],
  },
  {
    name: 'Mandala bloom',
    note: 'Folded mandala glow.',
    nodes: [
      { k: 'g', type: 'mandala', col: 0, row: 0 },
      { k: 'b', type: 'bloom', col: 1, row: 0, in: ['g'] },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'Extruded logo',
    note: 'A flat picture pushed into a 3D slab. Drag to turn it.',
    nodes: [
      { k: 'g', type: 'mandala', col: 0, row: 0 },
      { k: 'e', type: 'extrude3d', col: 1, row: 0, in: ['g'], p: { mode: 1, depth: 0.5, side: 2, sidec: '#e8b84a' } },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['e'] },
    ],
  },
  {
    name: 'Paper layers',
    note: 'Cut-paper depth model. Drag to orbit.',
    nodes: [
      { k: 'g', type: 'noise', col: 0, row: 0, p: { scale: 1.6 } },
      { k: 'p', type: 'papercut3d', col: 1, row: 0, in: ['g'], p: { color: 1, layers: 14 } },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['p'] },
    ],
  },
  {
    name: 'Picture card room',
    note: 'Your footage as a card in a reflective 3D room.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      { k: 'c', type: 'card3d', col: 1, row: 0, in: ['m'] },
      { k: 'b', type: 'bloom', col: 2, row: 0, in: ['c'] },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'Hand-held slab',
    note: 'Start hand tracking: hand height tilts it, pinch resizes, spread spins it.',
    nodes: [
      { k: 'g', type: 'mandala', col: 0, row: 0 },
      {
        k: 'e',
        type: 'extrude3d',
        col: 1,
        row: 0,
        in: ['g'],
        p: { mode: 1, depth: 0.5 },
        bind: [
          ['tilt', 'hy', 0.9],
          ['size', 'hp', 0.9],
          ['spiny', 'hs', 0.9],
        ],
      },
      { k: 'hy', type: 'hand', col: 0, row: 1.2, p: { ch: 1 } },
      { k: 'hp', type: 'hand', col: 0, row: 2.2, p: { ch: 2 } },
      { k: 'hs', type: 'hand', col: 0, row: 3.2, p: { ch: 3 } },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['e'] },
    ],
  },
  {
    name: 'Finger dust',
    note: 'Touch the output: particles scatter away from your finger.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      { k: 't', type: 'touchdust', col: 1, row: 0, in: ['m'] },
      { k: 'b', type: 'bloom', col: 2, row: 0, in: ['t'] },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'Finger drag',
    note: 'Drag the final image around with your finger, pinch to zoom.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      { k: 'd', type: 'touchmove', col: 1, row: 0, in: ['m'] },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['d'] },
    ],
  },
  {
    name: 'Ink smoke',
    note: 'Smoke flow with bleeding colour.',
    nodes: [
      { k: 'g', type: 'aurora', col: 0, row: 0 },
      { k: 's', type: 'smoke', col: 1, row: 0, in: ['g'], p: { amount: 1, steps: 10 } },
      { k: 'i', type: 'inkdrop', col: 2, row: 0, in: ['s'] },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['i'] },
    ],
  },
  {
    name: 'Rainy window',
    note: 'Footage seen through rain on glass.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 1 } },
      { k: 'r', type: 'raindrops', col: 1, row: 0, in: ['m'] },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['r'] },
    ],
  },
  {
    name: 'Living veins',
    note: 'Glowing vein network over the picture.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      { k: 'v', type: 'bioform', col: 1, row: 0, in: ['m'] },
      { k: 'b', type: 'bloom', col: 2, row: 0, in: ['v'] },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'MV: neon dancer',
    note: 'Echo trails, chromatic split and heavy glow on your footage.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      { k: 'g', type: 'gradmap', col: 1, row: 0, in: ['m'] },
      { k: 'e', type: 'echo', col: 2, row: 0, in: ['g'], p: { count: 8, gap: 0.07, decay: 0.88 } },
      { k: 'f', type: 'feedback', col: 3, row: 0, in: ['e'], p: { decay: 0.92, rotate: 0.6 }, bind: [['zoom', 'lf', 0.5]] },
      { k: 'r', type: 'rgbsplit', col: 4, row: 0, in: ['f'], p: { amount: 0.018 } },
      { k: 'b', type: 'bloom', col: 5, row: 0, in: ['r'], p: { thr: 0.25, amount: 1.6 } },
      { k: 'lf', type: 'lfo', col: 2, row: 1.4, p: { rate: 0.1 } },
      { k: 'out', type: 'output', col: 6, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'MV: crystal tunnel',
    note: 'Facets, kaleidoscope, infinite zoom and light shafts.',
    nodes: [
      { k: 'g', type: 'fractal2d', col: 0, row: 0 },
      { k: 'k', type: 'kaleido', col: 1, row: 0, in: ['g'], bind: [['rotate', 'lf', 1]] },
      { k: 'c', type: 'lowpoly', col: 2, row: 0, in: ['k'], p: { size: 24, light: 1 } },
      { k: 'z', type: 'zoomtunnel', col: 3, row: 0, in: ['c'] },
      { k: 'r', type: 'godrays', col: 4, row: 0, in: ['z'], p: { inten: 1.2 } },
      { k: 'b', type: 'bloom', col: 5, row: 0, in: ['r'], p: { amount: 1.4 } },
      { k: 'lf', type: 'lfo', col: 1, row: 1.4, p: { rate: 0.06 } },
      { k: 'out', type: 'output', col: 6, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'MV: liquid chrome room',
    note: 'A chrome ring above a reflective floor, with smoke and glow.',
    nodes: [
      { k: 'g', type: 'aurora', col: 0, row: 0 },
      { k: 'c', type: 'metal3d', col: 1, row: 0, in: ['g'] },
      { k: 's', type: 'smoke', col: 2, row: 0, in: ['c'], p: { amount: 0.7, steps: 8 } },
      { k: 'r', type: 'rgbsplit', col: 3, row: 0, in: ['s'], p: { amount: 0.012 } },
      { k: 'b', type: 'bloom', col: 4, row: 0, in: ['r'], p: { amount: 1.3 } },
      { k: 'out', type: 'output', col: 5, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'MV: touch storm',
    note: 'Neon particles scatter from your finger over shattered, glowing footage.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      { k: 's', type: 'shatter', col: 1, row: 0, in: ['m'], p: { apart: 0.6 } },
      { k: 't', type: 'touchdust', col: 2, row: 0, in: ['s'] },
      { k: 'r', type: 'rgbsplit', col: 3, row: 0, in: ['t'], p: { amount: 0.014 } },
      { k: 'b', type: 'bloom', col: 4, row: 0, in: ['r'], p: { amount: 1.5 } },
      { k: 'out', type: 'output', col: 5, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'Glitter transition',
    note: 'The picture breaks into sparkling glitter and becomes another one. Loops by itself, or set it to open from your finger.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      { k: 'a', type: 'aurora', col: 0, row: 1.4 },
      { k: 'g', type: 'glitter', col: 1, row: 0, in: ['m', 'a'] },
      { k: 'b', type: 'bloom', col: 2, row: 0, in: ['g'], p: { amount: 1.2 } },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'Glitter from my finger',
    note: 'Touch the Output screen: your picture turns to glitter around your finger.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      { k: 'g', type: 'glitter', col: 1, row: 0, in: ['m'], p: { mode: 6, auto: 0 } },
      { k: 'b', type: 'bloom', col: 2, row: 0, in: ['g'] },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['b'] },
    ],
  },
  {
    name: '3D scan tour',
    note: 'Load a Polycam scan (GLB or PLY) with the 3D scan button, then fly through it as glowing particles. Starts with a demo street.',
    nodes: [
      { k: 's', type: 'scan3d', col: 0, row: 0, p: { cam: 1, dof: 0.25 } },
      { k: 'b', type: 'bloom', col: 1, row: 0, in: ['s'], p: { amount: 1.1 } },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'Neon scan',
    note: 'Your scan as a neon height-coloured point cloud, slowly orbiting.',
    nodes: [
      { k: 's', type: 'scan3d', col: 0, row: 0, p: { color: 2, c1: '#35f0ff', c2: '#ff4fd8', glow: 1, size: 0.8 } },
      { k: 'b', type: 'bloom', col: 1, row: 0, in: ['s'], p: { amount: 1.4 } },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'Silhouette tracker',
    note: 'Stacked tracking boxes hug the person, with glittering blue and purple inside some of them, on a grey picture. Load your own video in Footage.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 2 } },
      {
        k: 'v',
        type: 'vision',
        col: 1,
        row: 0,
        in: ['m'],
        p: { detect: 5, layout: 1, style: 1, label: 1, fill: 2, share: 0.45, mono: 1, dim: 0.6 },
      },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['v'] },
    ],
  },
  {
    name: 'Storm tracker',
    note: 'Small cyan boxes lock onto the brightest points and are joined by thin lines, like lightning tracking.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      {
        k: 'v',
        type: 'vision',
        col: 1,
        row: 0,
        in: ['m'],
        p: {
          detect: 1,
          thr: 0.62,
          layout: 2,
          spot: 0.06,
          glow: 0.3,
          style: 0,
          label: 1,
          fill: 0,
          links: 1,
          color: '#9fd8ff',
          accent: '#cfe9ff',
          mono: 0,
          dim: 1,
          maxn: 16,
          min: 3,
          grain: 0,
        },
      },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['v'] },
    ],
  },
  {
    name: 'Kinect threads',
    note: 'The person rebuilt from fine white threads in 3D that sway and turn. Drag on the output to turn it yourself.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 2 } },
      { k: 't', type: 'threadbody', col: 1, row: 0, in: ['m'], p: { cmode: 1, color: '#dfe7f7', pic: 0, glow: 0.9, alpha: 0.32 } },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['t'] },
    ],
  },
  {
    name: 'Display cases',
    note: 'Wireframe boxes stay in place while the picture inside each one turns with it in 3D.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 2 } },
      { k: 'w', type: 'wireswarm', col: 1, row: 0, in: ['m'], p: { place: 0, count: 10, size: 0.13 } },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['w'] },
    ],
  },
  {
    name: 'Scan bloom',
    note: 'The picture rebuilt from tiles of tiny triangles, with a few connected 3D boxes and measurement numbers on the main shape.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 2 } },
      { k: 'n0', type: 'trimosaic', col: 1, row: 0, in: ['m'] },
      { k: 'n1', type: 'linkboxes', col: 2, row: 0, in: ['n0'] },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['n1'] },
    ],
  },
  {
    name: 'Eyes to dust',
    note: 'A band across the face blows apart into a cloud of fine dust that streams outwards.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 2 } },
      { k: 'n0', type: 'dustburst', col: 1, row: 0, in: ['m'] },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['n0'] },
    ],
  },
  {
    name: 'Clay slices',
    note: 'The picture is cut into slabs that slide sideways with shaded 3D edges.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 2 } },
      { k: 'n0', type: 'sliceshift', col: 1, row: 0, in: ['m'] },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['n0'] },
    ],
  },
  {
    name: 'Old video rot',
    note: 'Blocky decay, colour specks and torn rows of bleeding colour, like a ruined old video.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 2 } },
      { k: 'n0', type: 'comprot', col: 1, row: 0, in: ['m'] },
      { k: 'n1', type: 'blockbleed', col: 2, row: 0, in: ['n0'], p: { amount: 0.25 } },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['n1'] },
    ],
  },
  {
    name: 'Into the eye',
    note: 'The picture repeats inside itself in rings that zoom inwards forever.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 2 } },
      { k: 'n0', type: 'droste', col: 1, row: 0, in: ['m'] },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['n0'] },
    ],
  },
  {
    name: 'Wailing echo',
    note: 'The picture is pulled sideways into rippling mirrored echoes with fine streaks.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 2 } },
      { k: 'n0', type: 'echostretch', col: 1, row: 0, in: ['m'] },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['n0'] },
    ],
  },
  {
    name: 'Scanned away',
    note: 'One side of the picture breaks into long trailing speed lines.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 2 } },
      { k: 'n0', type: 'streakdissolve', col: 1, row: 0, in: ['m'] },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['n0'] },
    ],
  },
  // Built like a TouchDesigner network: the picture chain on top, a chain of signal tools (CHOPs) underneath driving it
  {
    name: 'Birdsong web',
    note: 'A glowing plexus web that lights up while a bird sings and sinks to black in the silences, with tracking boxes that pop on every chirp. Built from separate signal tools: Audio in → Audio spectrum → Trigger and Lag → the web and the boxes. Load your own bird video and set Audio in to the video’s sound.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      {
        k: 'px',
        type: 'plexus',
        col: 1,
        row: 0,
        in: ['m'],
        p: { ...pre('plexus', 'Glowing web'), alpha: 0.03 },
        bind: [['alpha', 'lg', 0.22]],
      },
      {
        k: 'mv',
        type: 'vision',
        col: 2,
        row: 0,
        in: ['px'],
        p: {
          detect: 1,
          thr: 0.5,
          layout: 2,
          maxn: 1,
          spot: 0.035,
          style: 0,
          label: 6,
          color: '#ff7a2a',
          accent: '#ff9a52',
          txt: 0.012,
          fill: 0,
          mono: 0,
          dim: 1.15,
          grain: 0.08,
          glow: 0.7,
          keep: 0.5,
        },
        bind: [
          ['maxn', 'tr', 0.3],
          ['spot', 'tr', 0.25],
          ['hue', 'ct', 1],
        ],
      },
      { k: 'bl', type: 'bloom', col: 3, row: 0, in: ['mv'], p: { thr: 0.35, radius: 18, amount: 1.1 } },
      { k: 'out', type: 'output', col: 4, row: 0, in: ['bl'] },
      { k: 'ai', type: 'audioin', col: 0, row: 1.25, p: { src: 0 } },
      { k: 'sp', type: 'aspectrum', col: 1, row: 1.25, in: ['ai'], p: { band: 4 } },
      { k: 'tr', type: 'trigger', col: 2, row: 1.25, in: ['sp'], p: { thr: 0.3, decay: 0.15, sustain: 0.4, release: 0.45 } },
      { k: 'lg', type: 'lag', col: 2, row: 2.1, in: ['sp'], p: { up: 0.04, down: 1.4 } },
      { k: 'ct', type: 'count', col: 3, row: 2.1, in: ['lg'], p: { thr: 0.3, out: 1 } },
    ],
  },
  // The sound itself decides where the web and the boxes appear: Sound spots drops bright spots where the sound lands,
  // and the three nodes that lock onto bright parts jump to each new spot.
  {
    name: 'Birdsong spots',
    note: 'The sound decides where things appear. Every note of the bird song drops a spot of light, higher notes higher up and each note its own colour, and the whole cloud slowly turns in 3D. A web of lines strings itself across the spots and a small numbered box tracks each one, against a faint grid of wire boxes further back. Set Sound spots to Microphone or the video’s sound for real birds.',
    nodes: [
      // Each note lands at a height set by its pitch and takes a colour from it, and the cloud of spots turns
      // slowly in 3D, so the notes bounce around a shape that keeps changing angle. The pitch range is narrowed to
      // where bird song actually sits, so high and low notes land far apart instead of bunched in the middle.
      {
        k: 'ss',
        type: 'soundspots',
        col: 0,
        row: 0,
        p: {
          src: 0,
          color: '#ffd9a8',
          size: 0.45,
          dots: 12,
          linger: 2.6,
          max: 22,
          pitchy: 0.85,
          lo: 2500,
          hi: 7000,
          turn3d: 0.5,
          depth3d: 0.8,
          pcolor: true,
          // like the bird-song clip: a loud chirp can throw the camera to a new angle, which the web, boxes and lattice
          // follow because they lock onto the spots. One sound at a time: with two the web gathers into bigger balls.
          cut3d: 0.6,
          voices: 1,
          // the bare spots: the web, boxes and lattice below lock onto them, and would lock onto writing too
          follow: 0,
          boxes: 0,
          label: 0,
          links: 0,
          hud: false,
          glow: 0,
          back3d: 0,
          space3d: 0,
          land: 0,
          song: 0,
          echo: 0,
          agecol: false,
          line: 1.2,
          rays: 0,
          busy: 1,
        },
      },
      // The web is what carries the look, so it leads. Link distance decides whether it is a web at all: the
      // old 0.3 joined every point to every other and gave one solid lump, while pulling it right down gave a
      // separate little ball of thread on each spot. At 0.2, with the spots small and numerous, the strands
      // reach between spots and the whole frame becomes one web with knots in it. Each strand takes the colour
      // of the note it starts from, with the long chords left pale. Those colours are read off the picture as
      // they are, and the edge of a glow is dim, so the web needs more gain than a single-colour one.
      {
        k: 'px',
        type: 'plexus',
        col: 1,
        row: -0.1,
        in: ['ss'],
        p: {
          ...pre('plexus', 'Glowing web'),
          thr: 0.25,
          count: 700,
          dist: 0.2,
          long: 40,
          alpha: 0.22,
          gain: 2.2,
          max: 10,
          cmode: 4,
          lcolor: '#9aa6c8',
        },
      },
      // Many small measuring boxes a long way back, rather than a few big ones across the middle: pulled back
      // with Zoom, spread wider than the subject, and faint enough to read as structure behind the web.
      {
        k: 'wl',
        type: 'wirelattice',
        col: 1,
        row: 1.3,
        in: ['ss', 'ss'],
        p: {
          ...CAM3D,
          style: 1,
          crawl: 0,
          field: 170,
          zoom: 0.52,
          depth: 1,
          thr: 0.15,
          dim: 0,
          spread: 0.42,
          field: 260,
          slab: 0.03,
          alpha: 0.07,
          fog: 0.85,
          lw: 0.45,
          dot: 1,
          lead: 0.18,
          gain: 0.5,
          glow: 0.1,
          labels: false,
          echo: 1,
          echod: 0.08,
        },
      },
      // A small box on each spot, each in its own colour with its own little number, the way a tracker follows
      // several things at once. Small on purpose: the first version of this Look put three big boxes with big
      // numbers across the middle, and the readouts were the first thing you saw.
      {
        k: 'lb',
        type: 'linkboxes',
        col: 1,
        row: 2.6,
        in: ['ss'],
        p: {
          mode: 1,
          boxes: 9,
          find: 0,
          thr: 0.3,
          dim: 0,
          label: 1,
          txt: 0.013,
          name: '',
          pad: 0.005,
          depth: 0.12,
          color: '#e9e4ff',
          mixed: true,
          pcol: true,
          alpha: 0.75,
          glow: 0.3,
          smooth: 0.6,
        },
      },
      { k: 'c1', type: 'composite', col: 2, row: 0.6, in: ['px', 'wl'], p: { mode: 1, amount: 1 } },
      { k: 'c2', type: 'composite', col: 3, row: 1.2, in: ['c1', 'lb'], p: { mode: 1, amount: 1 } },
      // The spots themselves, which until now never reached the screen: the sound made the web move but you
      // could not see the light it was moving to.
      { k: 'c3', type: 'composite', col: 4, row: 1.2, in: ['c2', 'ss'], p: { mode: 1, amount: 0.25 } },
      { k: 'bl', type: 'bloom', col: 5, row: 1.2, in: ['c3'], p: { thr: 0.5, radius: 14, amount: 0.55 } },
      { k: 'out', type: 'output', col: 6, row: 1.2, in: ['bl'] },
    ],
  },
  // A whole chain looped back into its own start: the classic displace + feedback liquid
  {
    name: 'Red liquid',
    note: 'Slow red and cream ink that swirls and marbles by itself. The loop (Loop start to Loop end) pushes its own picture around with Displace again and again, so tiny nudges build into liquid. Try Displace amount and Noise scale, or plug your own picture into the grey-to-colour node.',
    nodes: [
      { k: 'n', type: 'noise', col: 0, row: 1.3, p: { kind: 1, scale: 3.2, speed: 0.1, detail: 3, contrast: 1.3, invert: true } },
      {
        k: 'gm',
        type: 'gradmap',
        col: 1,
        row: 1.3,
        in: ['n'],
        p: { c1: '#0d0000', c2: '#c9100a', c3: '#ffe8cf', contrast: 1.3 },
      },
      { k: 'li', type: 'loopin', col: 2, row: 0, in: ['gm'], p: { ...pre('loopin', 'Liquid'), inject: 0.07 } },
      {
        k: 'dp',
        type: 'displace',
        col: 3,
        row: 0,
        in: ['li'],
        p: { src: 2, amount: 0.04, scale: 2.4, speed: 0.12 },
        bind: [['amount', 'lf', 0.03]],
      },
      { k: 'bl', type: 'blur', col: 4, row: 0, in: ['dp'], p: { radius: 0.5 } },
      { k: 'cg', type: 'colorgrade', col: 5, row: 0, in: ['bl'], p: { contrast: 1, sat: 1.02 } },
      { k: 'lo', type: 'loopout', col: 6, row: 0, in: ['cg'] },
      { k: 'bm', type: 'bloom', col: 7, row: 0, in: ['lo'], p: { thr: 0.7, radius: 12, amount: 0.3 } },
      { k: 'out', type: 'output', col: 8, row: 0, in: ['bm'] },
      { k: 'lf', type: 'lfo', col: 3, row: 1.3, p: { rate: 0.05 } },
    ],
  },
  {
    name: 'Flow push',
    note: 'Whatever moves in front of the camera drags the picture along with it. Optical flow works out which way each part is moving, and the loop (Loop start to Loop end) keeps pushing the result around so it smears like paint.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 2 } },
      { k: 'li', type: 'loopin', col: 1, row: 0, in: ['m'], p: { inject: 0.06, blend: 0, decay: 0.995 } },
      { k: 'dp', type: 'displace', col: 2, row: 0, in: ['li', 'of'], p: { src: 0, amount: 0.5 } },
      { k: 'lo', type: 'loopout', col: 3, row: 0, in: ['dp'] },
      { k: 'out', type: 'output', col: 4, row: 0, in: ['lo'] },
      { k: 'of', type: 'opticalflow', col: 1, row: 1.3, in: ['m'], p: { gain: 4, mode: 0 } },
    ],
  },
  // Real 3D: one lit 3D shape per pixel (3D instancing)
  {
    name: '3D pixel wall',
    note: 'The picture rebuilt as a wall of real 3D cubes. Bright parts grow towards you, with shadows on the floor. Drag on the output to turn it.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 2 } },
      { k: 'n0', type: 'inst3d', col: 1, row: 0, in: ['m'], p: { motion: 1.2 } },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['n0'] },
    ],
  },
  {
    name: 'Neon city',
    note: 'Every pixel becomes a glowing tower on a grid floor, taller where the picture is brighter.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      { k: 'n0', type: 'inst3d', col: 1, row: 0, in: ['m'], p: pre('inst3d', 'Neon city') },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['n0'] },
    ],
  },
  {
    name: 'Chrome bubbles',
    note: 'Mirror-chrome spheres where the picture is bright, bigger where it is brighter, in a lit studio.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 2 } },
      { k: 'n0', type: 'inst3d', col: 1, row: 0, in: ['m'], p: pre('inst3d', 'Chrome bubbles') },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['n0'] },
    ],
  },
  {
    name: 'Tunnel ride',
    note: 'Fly down an endless tunnel built from the picture, with fog and glow.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 1 } },
      { k: 'n0', type: 'inst3d', col: 1, row: 0, in: ['m'], p: pre('inst3d', 'Tunnel ride') },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['n0'] },
    ],
  },
  {
    name: 'Planet of you',
    note: 'The picture wrapped round a spinning planet of blocks that stick out where it is bright.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 2 } },
      { k: 'n0', type: 'inst3d', col: 1, row: 0, in: ['m'], p: pre('inst3d', 'Planet of you') },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['n0'] },
    ],
  },
  {
    name: 'Clay toy',
    note: 'Soft rounded blocks in a bright studio with real soft shadows, like a toy photographed on a table.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 3 } },
      { k: 'n0', type: 'inst3d', col: 1, row: 0, in: ['m'], p: pre('inst3d', 'Clay toy') },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['n0'] },
    ],
  },
  {
    name: 'Scan in blocks',
    note: 'A 3D scan rebuilt from little lit blocks. Load your own Polycam scan from the node (GLB or PLY).',
    nodes: [
      { k: 'n0', type: 'inst3d', col: 0, row: 0, p: pre('inst3d', 'Scan in blocks') },
      { k: 'b', type: 'bloom', col: 1, row: 0, in: ['n0'], p: { amount: 0.6 } },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['b'] },
    ],
  },
  // Particles (POPs): chains of particle nodes, emitter -> system -> forces -> shading -> render
  {
    name: 'Particle fountain',
    note: 'A chainable particle system: a fountain that falls under gravity, bounces on the floor and cools from white to red over its life.',
    nodes: [
      {
        k: 'e',
        type: 'popemitprim',
        col: 0,
        row: 0,
        p: { shape: 0, py: -0.7, rate: 9000, life: 3.5, speed: 1.6, spread: 0.18, outward: 0, color: '#ffffff' },
      },
      { k: 's', type: 'popsystem', col: 1, row: 0, in: ['e'], p: { gravity: -1.4, drag: 0.15 } },
      { k: 'c', type: 'popcollide', col: 2, row: 0, in: ['s'], p: { shape: 0, cy: -0.75, bounce: 0.45, friction: 0.2 } },
      { k: 'l', type: 'poplife', col: 3, row: 0, in: ['c'] },
      { k: 'r', type: 'poppoint', col: 4, row: 0, in: ['l'], p: { size: 3, spin: 8 } },
      { k: 'out', type: 'output', col: 5, row: 0, in: ['r'] },
    ],
  },
  {
    name: 'Liquid in a tank',
    note: 'Particles become a splashing liquid (FLIP fluid) and are coloured by speed. Drag a finger on the output to stir the water.',
    nodes: [
      {
        k: 'e',
        type: 'popemitprim',
        col: 0,
        row: 0,
        p: { shape: 7, py: 0.2, scale: 0.8, mode: 2, cap: 0, life: 30, lifevar: 0, speed: 0, spread: 0, outward: 0, color: '#3fa8ff' },
      },
      // a tall phone picture has a third of the tank a wide one has: 4 thousand particles at 2 to a cell settle
      // just over half way up a phone's tank and about a quarter of the way up a wide one, leaving room to splash
      { k: 'f', type: 'popflip', col: 1, row: 0, in: ['e'], p: { rest: 2 } },
      { k: 'v', type: 'popvel', col: 2, row: 0, in: ['f'], p: { c0: '#1550ff', c1: '#c8f4ff', max: 1.5 } },
      { k: 'r', type: 'poppoint', col: 3, row: 0, in: ['v'], p: { size: 6.5, rx: 0, ry: 0, fadein: 0, fadeout: 0 } },
      { k: 'out', type: 'output', col: 4, row: 0, in: ['r'] },
    ],
  },
  {
    name: 'Gather into shapes',
    note: 'A cloud of particles pulled onto a heart, then a torus knot and back (Mesh attractor), drawing light trails as they fly.',
    nodes: [
      {
        k: 'e',
        type: 'popemitprim',
        col: 0,
        row: 0,
        p: { shape: 5, scale: 2, rate: 6000, life: 6, speed: 0.05, outward: 0, color: '#ff6fb5' },
      },
      { k: 'n', type: 'popcurl', col: 1, row: 0, in: ['e'], p: { amount: 0.6 } },
      { k: 'a', type: 'popattract', col: 2, row: 0, in: ['n'], p: { shape: 6, morph: 1, shape2: 3, mspeed: 0.12, size: 1.1 } },
      { k: 'c', type: 'popcolor', col: 3, row: 0, in: ['a'], p: { mode: 1, c0: '#ff3a8c', c1: '#ffb0e0', c2: '#8f7bff' } },
      { k: 'r', type: 'poptrails', col: 4, row: 0, in: ['c'], p: { len: 8, bright: 0.35, size: 2 } },
      { k: 'out', type: 'output', col: 5, row: 0, in: ['r'] },
    ],
  },
  {
    name: 'Picture to dust',
    note: 'The picture is rebuilt from 16 thousand particles, each carrying its own piece of it (Picture emitter + Texture). A sweep lets go of it from left to right, the wind blows it away as dust, and it comes back together in the same order.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0 } },
      {
        k: 'e',
        type: 'popemittop',
        col: 1,
        row: 0,
        in: ['m'],
        p: { layout: 0, cap: 1, hold: 0.4, snap: 0.3, sweep: 1, sweept: 4, depth: 0.3 },
      },
      { k: 't', type: 'popturb', col: 2, row: 0, in: ['e'], p: { amount: 0.8 } },
      { k: 'w', type: 'popwind', col: 3, row: 0, in: ['t'], p: { wx: 1.2, wy: 0.4, grip: 0.5 } },
      { k: 'r', type: 'poptexture', col: 4, row: 0, in: ['w', 'm'], p: { mode: 1, size: 2.4, rx: 0, ry: 0 } },
      { k: 'out', type: 'output', col: 5, row: 0, in: ['r'] },
    ],
  },
  {
    name: 'Whirlpool',
    note: 'The whole picture as 65 thousand particles, held to their spots, with a whirlpool in the middle (Vortex) that drags the picture round into glowing rings while its edges hold.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 1 } },
      { k: 'e', type: 'popemittop', col: 1, row: 0, in: ['m'], p: { layout: 0, cap: 2, hold: 0.35, snap: 0, depth: 0.5, bright: 2 } },
      { k: 'v', type: 'popvortex', col: 2, row: 0, in: ['e'], p: { amount: 1.5 } },
      { k: 'r', type: 'poppoint', col: 3, row: 0, in: ['v'], p: { size: 3, rx: 0, ry: 0 } },
      { k: 'out', type: 'output', col: 4, row: 0, in: ['r'] },
    ],
  },
  {
    name: 'Strange attractor',
    note: 'Particles follow the Lorenz attractor (3D field), coloured by the direction they fly, leaving rainbow trails.',
    nodes: [
      { k: 'e', type: 'popemitprim', col: 0, row: 0, p: { shape: 5, scale: 1.4, rate: 4000, life: 6, speed: 0, outward: 0 } },
      { k: 'f', type: 'popfield', col: 1, row: 0, in: ['e'], p: { field: 6, amount: 1, scale: 1 } },
      { k: 'v', type: 'popvel', col: 2, row: 0, in: ['f'], p: { mode: 1 } },
      { k: 'r', type: 'poptrails', col: 3, row: 0, in: ['v'], p: { len: 12, bright: 0.3, size: 1.5, spin: 10 } },
      { k: 'out', type: 'output', col: 4, row: 0, in: ['r'] },
    ],
  },
  {
    name: 'Particle nebula',
    note: 'Particles born on a donut drift in curl noise, take drifting colours (Noise) and are seen as glowing smoke (3D texture).',
    nodes: [
      { k: 'e', type: 'popemitmesh', col: 0, row: 0, p: { shape: 2, rate: 12000, life: 4, outward: 0.1, speed: 0.02 } },
      { k: 'n', type: 'popcurl', col: 1, row: 0, in: ['e'], p: { amount: 1.5, scale: 1.2 } },
      { k: 'c', type: 'popnoise', col: 2, row: 0, in: ['n'], p: { c0: '#3a6bff', c1: '#ff3a8c', scale: 1.5 } },
      { k: 'r', type: 'pop3dtex', col: 3, row: 0, in: ['c'], p: { spin: 12, rx: 25 } },
      { k: 'out', type: 'output', col: 4, row: 0, in: ['r'] },
    ],
  },
  {
    name: 'Constellation web',
    note: 'A few hundred drifting particles joined by lines whenever they come close (Connect).',
    nodes: [
      {
        k: 'e',
        type: 'popemitprim',
        col: 0,
        row: 0,
        p: { shape: 7, scale: 1.4, cap: 0, rate: 220, life: 8, speed: 0.06, spread: 1, outward: 0, color: '#9fdcff' },
      },
      { k: 'n', type: 'popcurl', col: 1, row: 0, in: ['e'], p: { amount: 0.4, scale: 0.8 } },
      { k: 'r', type: 'popconnect', col: 2, row: 0, in: ['n'], p: { dist: 0.35, links: 10, bright: 1.2, size: 4, spin: 6 } },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['r'] },
    ],
  },
  {
    name: 'Measured in 3D',
    note: 'Your subject as a depth ghost inside a wire lattice that measures it, with axes and labels. Everything shares one camera that turns one way at a time — swing, settle, tilt, settle — so the whole scene stays square to you.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 0, zoom: 0.95 } },
      { k: 'cw', type: 'colorwash', col: 1, row: 0, in: ['m'], p: { mode: 2, amount: 0.55, black: 0.45 } },
      { k: 'gh', type: 'ghost3d', col: 2, row: 0, in: ['cw'], p: { ...CAM3D, slices: 22, depth: 1, opacity: 1, fog: 0.25 } },
      { k: 'bd', type: 'bands3d', col: 2, row: 1.3, in: ['cw'], p: { ...CAM3D, bands: 2, echoes: 2, echoa: 0.25, edge: 0.04, swivel: 26 } },
      { k: 'c1', type: 'composite', col: 3, row: 0.4, in: ['gh', 'bd'], p: { mode: 2, amount: 0.2 } },
      {
        k: 'sq',
        type: 'squares3d',
        col: 2,
        row: 2.6,
        in: ['cw'],
        p: { ...CAM3D, keep: false, loose: 0.06, res: 150, fill: 0.7, depth: 1, alpha: 0.45, boost: 0.9, thr: 0.3, spread: 0.5, glow: 0.6 },
      },
      { k: 'c2', type: 'composite', col: 4, row: 1, in: ['c1', 'sq'], p: { mode: 1, amount: 1 } },
      // the lattice is drawn over the finished picture but follows the clean footage (its second port), so its points
      // and still boxes measure the subject, not the turning bands' ghost copies. Its lines run between points that
      // move only where the subject moves. It shares the camera with the 3D nodes, so it doesn't also lean on its own
      { k: 'wl', type: 'wirelattice', col: 5, row: 0, in: ['c2', 'cw'], p: { ...CAM3D, style: 0, turn: 4, depth: 1, thr: 0.34, lean: 0 } },
      { k: 'ax', type: 'axes3d', col: 6, row: 0, in: ['wl', 'cw'], p: { ...CAM3D, depth: 1, thr: 0.34 } },
      { k: 'out', type: 'output', col: 7, row: 0, in: ['ax'], p: { vig: 0.3 } },
    ],
  },
];

// Bird song in 3D: the web the song itself makes, with a box on every note, filling the frame; and the same above the
// footage that sings it, the way the bird-song clip it comes from is laid out.
{
  const i = defs.findIndex(d => d.name === 'Birdsong spots');
  defs.splice(
    i,
    0,
    {
      name: 'Bird song in 3D',
      note: 'The song builds its own 3D web: every moment of it is a point placed by how it sounds, joined to the sounds most like it. A box jumps onto each note, flashes white and cools to red, orange and blue, white beams shoot from note to note, and loud chirps throw the camera to a new angle. Set Sound from to Microphone or The video’s own sound for real birds.',
      nodes: [
        { k: 'ss', type: 'soundspots', col: 0, row: 0, p: { src: 0 } },
        { k: 'out', type: 'output', col: 1, row: 0, in: ['ss'] },
      ],
    },
    {
      name: 'Birdsong split screen',
      note: 'The song’s own 3D web and tracking boxes above, your footage below, like the original bird-song clip. Load your bird video into Footage and set Sound from on Sound spots to The video’s own sound. Until then it runs on the demo bird song over a stand-in scene.',
      nodes: [
        { k: 'ss', type: 'soundspots', col: 0, row: 0, p: { src: 0 } },
        { k: 'ft', type: 'media', col: 0, row: 1.6, p: { scene: 0 } },
        { k: 'sp', type: 'splitscreen', col: 1, row: 0.6, in: ['ss', 'ft'], p: { dir: 0, split: 0.7, line: 0 } },
        { k: 'out', type: 'output', col: 2, row: 0.6, in: ['sp'] },
      ],
    },
  );
}

// Two Looks built only from the 3D build shelf, to show it working as separate pieces wired together
defs.push(
  {
    name: 'Pulse sculpture',
    note: 'Built from 3D build pieces: a sphere with every face pushed out and pulsing, a golden spiral swept round it, a sun and a circling camera, rendered with shadows, glow and depth blur. Open any piece to change it: swap the Sphere for your own 3D model, or the Material for glass.',
    nodes: [
      { k: 'sp', type: 'g3sphere', col: 0, row: 0, p: { r: 0.9, seg: 22 } },
      { k: 'ex', type: 'g3extrude', col: 1, row: 0, in: ['sp'], p: { depth: 0.32, vary: 0.8, inset: 0.3, speed: 0.35 } },
      { k: 'm1', type: 'g3mat', col: 2, row: 0, in: ['ex'], p: { kind: 0, col: '#e9ecf2', rough: 0.18, metal: 1 } },
      { k: 'sl', type: 'g3spiral', col: 0, row: 1.2, p: { r: 1.75, turns: 3, h: 2.6, n: 300 } },
      { k: 'sw', type: 'g3sweep', col: 1, row: 1.2, in: ['sl'], p: { width: 0.07, taper: 0.7 } },
      { k: 'm2', type: 'g3mat', col: 2, row: 1.2, in: ['sw'], p: { kind: 0, col: '#ffcb6b', rough: 0.22, metal: 1 } },
      { k: 'mg', type: 'g3merge', col: 3, row: 0.6, in: ['m1', 'm2'] },
      { k: 'li', type: 'g3light', col: 4, row: 0.6, in: ['mg'], p: { kind: 0, col: '#fff1dc', power: 3, turn: -40, height: 55 } },
      { k: 'ca', type: 'g3cam', col: 5, row: 0.6, in: ['li'], p: { move: 0, speed: 8, height: 14, dist: 6.4, lens: 38 } },
      { k: 'rn', type: 'g3render', col: 6, row: 0.6, in: ['ca'], p: { glow: 0.6, dof: 0.25, ao: 0.9, vig: 0.35 } },
      { k: 'out', type: 'output', col: 7, row: 0.6, in: ['rn'] },
    ],
  },
  {
    name: 'Cube field',
    note: 'Built from 3D build pieces: a box copied onto every point of a grid, each copy a random mix of two colours, rolled by moving noise and lit by a low sun. Change the Grid for a Sphere or a Spiral to copy onto that instead.',
    nodes: [
      { k: 'bx', type: 'g3box', col: 0, row: 0, p: { w: 1, h: 1, d: 1 } },
      { k: 'm1', type: 'g3mat', col: 1, row: 0, in: ['bx'], p: { kind: 0, col: '#ffffff', rough: 0.35 } },
      { k: 'gr', type: 'g3grid', col: 1, row: 1.2, p: { w: 7, l: 7, nx: 18, ny: 18 } },
      {
        k: 'cp',
        type: 'g3copy',
        col: 2,
        row: 0.6,
        in: ['m1', 'gr'],
        p: { align: 0, size: 0.3, vsize: 0.3, colour: 2, ca: '#5cf2ff', cb: '#ff4fb0' },
      },
      { k: 'nz', type: 'g3noise', col: 3, row: 0.6, in: ['cp'], p: { amount: 0.6, size: 1.8, speed: 0.4, mode: 1 } },
      {
        k: 'li',
        type: 'g3light',
        col: 4,
        row: 0.6,
        in: ['nz'],
        p: { kind: 0, col: '#ffe2c0', power: 3.2, turn: 60, height: 28, shsoft: 0.6 },
      },
      {
        k: 'ca',
        type: 'g3cam',
        col: 5,
        row: 0.6,
        in: ['li'],
        p: { move: 1, turn: 20, swing: 50, speed: 8, height: 32, dist: 8.5, lens: 40 },
      },
      { k: 'rn', type: 'g3render', col: 6, row: 0.6, in: ['ca'], p: { floor: false, glow: 0.35, ao: 1, fog: 0.15 } },
      { k: 'out', type: 'output', col: 7, row: 0.6, in: ['rn'] },
    ],
  },
);

// Three Looks built round the Cloner and its effectors
defs.push(
  {
    name: 'Effector wave',
    note: 'A floor of cubes laid out by a Cloner. A glowing ball circles through it, lifting, turning and colouring the cubes it reaches, and a Delay effector makes them spring after it and wobble back. Open the Effector to change what it does or where it goes: set its field to follow your finger and drag across the screen.',
    nodes: [
      { k: 'bx', type: 'g3box', col: 0, row: 0, p: { w: 1, h: 1, d: 1 } },
      { k: 'm1', type: 'g3mat', col: 1, row: 0, in: ['bx'], p: { kind: 0, col: '#f2f4f8', rough: 0.3 } },
      { k: 'cl', type: 'g3clone', col: 2, row: 0, in: ['m1'], p: { layout: 0, nx: 16, ny: 1, nz: 16, gap: 0.42, size: 0.36 } },
      {
        k: 'ef',
        type: 'g3effect',
        col: 3,
        row: 0,
        in: ['cl'],
        p: { my: 1, ry: 45, sc: 1.15, col: '#ff4fb0', colamt: 1, glow: 0.8, field: 1, fmove: 2, fr: 1.5, fsoft: 0.6, fspeed: 0.5 },
      },
      { k: 'dl', type: 'g3effdelay', col: 4, row: 0, in: ['ef'], p: { lag: 0.6, spring: 0.6 } },
      { k: 'li', type: 'g3light', col: 5, row: 0, in: ['dl'], p: { kind: 0, col: '#ffe7d0', power: 3, turn: 50, height: 40, shsoft: 0.5 } },
      { k: 'rn', type: 'g3render', col: 6, row: 0, in: ['li'], p: { glow: 0.55, ao: 1, vig: 0.3 } },
      { k: 'out', type: 'output', col: 7, row: 0, in: ['rn'] },
    ],
  },
  {
    name: 'Sound city',
    note: 'A city of bars laid out by a Cloner and raised by a Sound effector: bass in the middle and treble at the edge, each bar listening to its own pitch and lighting up when it is loud. It plays a demo beat: open the Sound effector to switch to bird song, your microphone, or the sound of a video you have loaded.',
    nodes: [
      { k: 'bx', type: 'g3box', col: 0, row: 0, p: { w: 1, h: 1, d: 1 } },
      { k: 'm1', type: 'g3mat', col: 1, row: 0, in: ['bx'], p: { kind: 0, col: '#aab4cc', rough: 0.35, metal: 0.3 } },
      { k: 'cl', type: 'g3clone', col: 2, row: 0, in: ['m1'], p: { layout: 0, nx: 18, ny: 1, nz: 18, gap: 0.34, size: 0.28 } },
      {
        k: 'sd',
        type: 'g3effsound',
        col: 3,
        row: 0,
        in: ['cl'],
        p: { src: 0, map: 1, tall: 7, col: '#00b4ff', colamt: 1, glow: 0.5, fall: 0.92 },
      },
      {
        k: 'li',
        type: 'g3light',
        col: 4,
        row: 0,
        in: ['sd'],
        p: { kind: 0, col: '#ffffff', power: 2.6, turn: -30, height: 55, shsoft: 0.5 },
      },
      { k: 'rn', type: 'g3render', col: 5, row: 0, in: ['li'], p: { glow: 0.7, gthr: 0.9, ao: 1, vig: 0.35, fog: 0.2 } },
      { k: 'out', type: 'output', col: 6, row: 0, in: ['rn'] },
    ],
  },
  {
    name: 'Picture in cubes',
    note: 'Your picture rebuilt from cubes by a Cloner: each cube takes the colour under it, and the bright parts grow and stand out of the wall. Drag a finger across the screen and the cubes under it come forward and light up. Load your own photo or video in Footage to build it from that.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 1, p: { scene: 0 } },
      { k: 'bx', type: 'g3box', col: 0, row: 0, p: { w: 1, h: 1, d: 1 } },
      {
        k: 'cl',
        type: 'g3clone',
        col: 1,
        row: 0.5,
        in: ['bx', null, 'm'],
        p: { layout: 0, nx: 60, ny: 34, nz: 1, gap: 0.11, size: 0.1, picfit: true, picsize: 0.5, picpush: 0.6, picglow: 0.3 },
      },
      {
        k: 'ef',
        type: 'g3effect',
        col: 2,
        row: 0.5,
        in: ['cl'],
        p: { my: 0, mz: 1, ry: 0, sc: 1.4, colamt: 0, glow: 1, field: 1, fmove: 3, fr: 0.8, fsoft: 0.7 },
      },
      { k: 'dl', type: 'g3effdelay', col: 3, row: 0.5, in: ['ef'], p: { lag: 0.5, spring: 0.5 } },
      {
        k: 'ca',
        type: 'g3cam',
        col: 4,
        row: 0.5,
        in: ['dl'],
        p: { fit: true, move: 1, turn: 0, swing: 50, speed: 12, height: 8, lens: 34 },
      },
      { k: 'rn', type: 'g3render', col: 5, row: 0.5, in: ['ca'], p: { floor: false, glow: 0.5, ao: 0.9, vig: 0.3 } },
      { k: 'out', type: 'output', col: 6, row: 0.5, in: ['rn'] },
    ],
  },
);

// Three Looks built round Cloth 3D and Rope 3D
defs.push(
  {
    name: 'Flag in the wind',
    note: 'A flag made of cloth: a Grid turned into Cloth 3D, held along one edge by a pole and streaming in gusty wind. Drag a finger across the screen to grab it and fling it about. Open Cloth 3D for its other presets: a curtain, a sheet hung by two corners, a storm, silk, or letting it drop.',
    nodes: [
      { k: 'gr', type: 'g3grid', col: 0, row: 0, p: { w: 3, l: 2, nx: 36, ny: 24, face: 1 } },
      { k: 'm1', type: 'g3mat', col: 1, row: 0, in: ['gr'], p: { kind: 0, col: '#b80f26', rough: 0.75 } },
      { k: 'cl', type: 'g3cloth', col: 2, row: 0, in: ['m1'] },
      { k: 'po', type: 'g3tube', col: 0, row: 1.2, p: { rt: 0.04, rb: 0.055, h: 3.6, sides: 20 } },
      { k: 'xf', type: 'g3xform', col: 1, row: 1.2, in: ['po'], p: { tx: -1.55, ty: -0.7 } },
      { k: 'm2', type: 'g3mat', col: 2, row: 1.2, in: ['xf'], p: { kind: 0, col: '#c4c8d0', rough: 0.4 } },
      { k: 'mg', type: 'g3merge', col: 3, row: 0.6, in: ['cl', 'm2'] },
      {
        k: 'li',
        type: 'g3light',
        col: 4,
        row: 0.6,
        in: ['mg'],
        p: { kind: 0, col: '#fff4e6', power: 1.6, turn: -35, height: 40, shsoft: 0.5 },
      },
      {
        k: 'ca',
        type: 'g3cam',
        col: 5,
        row: 0.6,
        in: ['li'],
        p: { fit: true, move: 1, turn: 25, swing: 40, speed: 6, height: 8, lens: 40 },
      },
      { k: 'rn', type: 'g3render', col: 6, row: 0.6, in: ['ca'], p: { glow: 0.2, amb: 0.3, refl: 0.3, ao: 0.9, vig: 0.3 } },
      { k: 'out', type: 'output', col: 7, row: 0.6, in: ['rn'] },
    ],
  },
  {
    name: 'Picture on cloth',
    note: 'Your picture printed on a sheet of cloth that falls onto a ball, drapes over it and settles, then falls again every six seconds. Grab it with a finger and pull it off. Load your own photo or video in Footage to print that instead.',
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 1.2, p: { scene: 4 } },
      { k: 'gr', type: 'g3grid', col: 0, row: 0, p: { w: 4.4, l: 3.2, nx: 44, ny: 32 } },
      { k: 'xf', type: 'g3xform', col: 1, row: 0, in: ['gr'], p: { ty: 2 } },
      { k: 'm1', type: 'g3mat', col: 2, row: 0, in: ['xf', 'm'], p: { kind: 0, col: '#ffffff', rough: 0.85 } },
      { k: 'sp', type: 'g3sphere', col: 1, row: 2.2, p: { r: 0.9, seg: 32 } },
      { k: 'm2', type: 'g3mat', col: 2, row: 2.2, in: ['sp'], p: { kind: 0, col: '#7d828c', rough: 0.8 } },
      { k: 'cl', type: 'g3cloth', col: 3, row: 1, in: ['m1', 'm2'], p: { pin: 5, wind: 0, every: 6 } },
      {
        k: 'li',
        type: 'g3light',
        col: 4,
        row: 1,
        in: ['cl'],
        p: { kind: 0, col: '#ffffff', power: 1.3, turn: 40, height: 50, shsoft: 0.6 },
      },
      { k: 'ca', type: 'g3cam', col: 5, row: 1, in: ['li'], p: { fit: true, move: 1, turn: 0, swing: 50, speed: 8, height: 30, lens: 40 } },
      { k: 'rn', type: 'g3render', col: 6, row: 1, in: ['ca'], p: { glow: 0.2, amb: 0.2, refl: 0.2, ao: 1, vig: 0.3 } },
      { k: 'out', type: 'output', col: 7, row: 1, in: ['rn'] },
    ],
  },
  {
    name: 'String lights',
    note: 'A string of glowing bulbs hung between two poles, swaying in a gusty wind. Rope 3D makes the string sag and swing, Sweep 3D draws its wire and Copy 3D hangs a bulb on every point of it. Drag a finger across the screen to tug it. Open Rope 3D to change the wind and the slack, or let it drop.',
    nodes: [
      { k: 'ln', type: 'g3line', col: 0, row: 0, p: { len: 5, n: 2 } },
      {
        k: 'rp',
        type: 'g3rope',
        col: 1,
        row: 0,
        in: ['ln'],
        p: { pin: 1, slack: 1.12, pts: 40, as: 1, wind: 4, wturn: 90, gust: 1, turb: 0.6 },
      },
      { k: 'sw', type: 'g3sweep', col: 2, row: 0, in: ['rp'], p: { width: 0.012, sides: 8 } },
      { k: 'm1', type: 'g3mat', col: 3, row: 0, in: ['sw'], p: { kind: 0, col: '#55585f', rough: 0.5 } },
      { k: 'bu', type: 'g3sphere', col: 1, row: 1.2, p: { r: 1, seg: 16 } },
      { k: 'm2', type: 'g3mat', col: 2, row: 1.2, in: ['bu'], p: { kind: 2, col: '#ffffff', emit: 1.8 } },
      {
        k: 'cp',
        type: 'g3copy',
        col: 3,
        row: 1.2,
        in: ['m2', 'rp'],
        p: { align: 0, every: 2, size: 0.06, colour: 2, ca: '#ffa630', cb: '#ff3f86' },
      },
      { k: 'po', type: 'g3tube', col: 1, row: 2.4, p: { rt: 0.035, rb: 0.05, h: 3.4, sides: 16 } },
      { k: 'm3', type: 'g3mat', col: 2, row: 2.4, in: ['po'], p: { kind: 0, col: '#8a8f99', rough: 0.35, metal: 1 } },
      { k: 'x1', type: 'g3xform', col: 3, row: 2.4, in: ['m3'], p: { tx: -2.5, ty: -1.7 } },
      { k: 'x2', type: 'g3xform', col: 3, row: 3.4, in: ['m3'], p: { tx: 2.5, ty: -1.7 } },
      { k: 'mg', type: 'g3merge', col: 4, row: 1.2, in: ['m1', 'cp', 'x1', 'x2'] },
      {
        k: 'li',
        type: 'g3light',
        col: 5,
        row: 1.2,
        in: ['mg'],
        p: { kind: 0, col: '#9fb2ff', power: 1.2, turn: 30, height: 50, shsoft: 0.6 },
      },
      {
        k: 'ca',
        type: 'g3cam',
        col: 6,
        row: 1.2,
        in: ['li'],
        p: { fit: true, move: 1, turn: 35, swing: 40, speed: 6, height: 10, lens: 40 },
      },
      { k: 'rn', type: 'g3render', col: 7, row: 1.2, in: ['ca'], p: { glow: 0.8, gthr: 0.8, amb: 0.3, ao: 0.9, vig: 0.4, fog: 0.25 } },
      { k: 'out', type: 'output', col: 8, row: 1.2, in: ['rn'] },
    ],
  },
);

// Three Looks built round Smoke 3D
defs.push(
  {
    name: 'Campfire',
    note: 'A fire burning on crossed logs at night. Smoke 3D works out the flames and their smoke in 3D, and the fire gives off its own flickering light, which picks out the logs, the ground and the smoke above it. Drag a finger across the screen to stir it. Open Smoke 3D for its other presets: a candle, a chimney in the wind, steam, a magic flame.',
    nodes: [
      { k: 'sm', type: 'g3smoke', col: 0, row: 0, p: { size: 2, width: 0.55 } },
      { k: 'xs', type: 'g3xform', col: 1, row: 0, in: ['sm'], p: { ty: 0.9 } },
      { k: 'lg', type: 'g3tube', col: 0, row: 1.2, p: { rt: 0.085, rb: 0.1, h: 1.25, sides: 14 } },
      { k: 'xl', type: 'g3xform', col: 1, row: 1.2, in: ['lg'], p: { rz: 90, ty: -0.04 } },
      { k: 'cp', type: 'g3copy', col: 2, row: 1.2, in: ['xl'], p: { count: 3, tx: 0, ry: 60 } },
      { k: 'ml', type: 'g3mat', col: 3, row: 1.2, in: ['cp'], p: { kind: 0, col: '#33241b', rough: 0.95 } },
      { k: 'mg', type: 'g3merge', col: 4, row: 0.6, in: ['xs', 'ml'] },
      {
        k: 'mo',
        type: 'g3light',
        col: 5,
        row: 0.6,
        in: ['mg'],
        p: { kind: 0, col: '#8fa6ff', power: 0.35, turn: -40, height: 35, shadow: false },
      },
      { k: 'ca', type: 'g3cam', col: 6, row: 0.6, in: ['mo'], p: { move: 0, speed: 6, turn: 20, height: 10, dist: 4, ly: 0.65, lens: 40 } },
      {
        k: 'rn',
        type: 'g3render',
        col: 7,
        row: 0.6,
        in: ['ca'],
        p: { bg: '#040508', bg2: '#10141d', floorc: '#0f0c0a', amb: 0.12, glow: 0.7, gthr: 0.9, fog: 0.1, vig: 0.45, refl: 0.2 },
      },
      { k: 'out', type: 'output', col: 8, row: 0.6, in: ['rn'] },
    ],
  },
  {
    name: 'Smoke past a ball',
    note: 'Smoke rising from the floor meets a chrome ball and flows round it, curling as it goes: Smoke 3D treats whatever is plugged into its second port as solid. Plug other shapes in there, or move the ball with its Transform.',
    nodes: [
      { k: 'sp', type: 'g3sphere', col: 0, row: 1.2, p: { r: 0.4, seg: 48 } },
      { k: 'xb', type: 'g3xform', col: 1, row: 1.2, in: ['sp'], p: { tx: 0.12, ty: -0.35 } },
      { k: 'mb', type: 'g3mat', col: 2, row: 1.2, in: ['xb'], p: { kind: 0, col: '#d9dce2', rough: 0.18, metal: 1 } },
      {
        k: 'sm',
        type: 'g3smoke',
        col: 3,
        row: 0.6,
        in: [null, 'mb'],
        p: { kind: 0, width: 0.45, amount: 1.4, rise: 1.8, fade: 0.6, swirl: 0.85, turb: 0.35, col: '#e8eaee', dens: 1.3, shade: 1.2 },
      },
      {
        k: 'li',
        type: 'g3light',
        col: 4,
        row: 0.6,
        in: ['sm'],
        p: { kind: 0, col: '#ffffff', power: 2, turn: 60, height: 35, shsoft: 0.5 },
      },
      {
        k: 'ca',
        type: 'g3cam',
        col: 5,
        row: 0.6,
        in: ['li'],
        p: { move: 1, swing: 50, speed: 6, turn: 15, height: 14, dist: 5, ly: 0.1, lens: 40 },
      },
      { k: 'rn', type: 'g3render', col: 6, row: 0.6, in: ['ca'], p: { glow: 0.3, amb: 0.35, refl: 0.8, vig: 0.35 } },
      { k: 'out', type: 'output', col: 7, row: 0.6, in: ['rn'] },
    ],
  },
  {
    name: 'Gas ring',
    note: 'A ring of blue gas flames, like a stove burner: a thin Torus plugged into Smoke 3D burns all round its surface. Plug any shape or line in instead to set it alight, or switch the flame to Fire or Magic.',
    nodes: [
      { k: 'to', type: 'g3torus', col: 0, row: 0, p: { r: 0.8, th: 0.07, seg: 64 } },
      { k: 'mt', type: 'g3mat', col: 1, row: 0, in: ['to'], p: { kind: 0, col: '#3a3d44', rough: 0.35, metal: 1 } },
      {
        k: 'sm',
        type: 'g3smoke',
        col: 2,
        row: 0,
        in: ['mt'],
        p: { src: 1, kind: 2, flame: 1, amount: 0.6, tall: 0.45, rise: 1.2, swirl: 0.25, turb: 0.15, size: 2.4, glow: 1.4 },
      },
      { k: 'li', type: 'g3light', col: 3, row: 0, in: ['sm'], p: { kind: 0, col: '#d6e0ff', power: 0.8, turn: 30, height: 55 } },
      { k: 'ca', type: 'g3cam', col: 4, row: 0, in: ['li'], p: { move: 0, speed: 8, height: 35, dist: 3.4, ly: 0.2, lens: 40 } },
      {
        k: 'rn',
        type: 'g3render',
        col: 5,
        row: 0,
        in: ['ca'],
        p: { bg: '#030407', bg2: '#0c1018', amb: 0.15, glow: 0.9, gthr: 0.8, vig: 0.45 },
      },
      { k: 'out', type: 'output', col: 6, row: 0, in: ['rn'] },
    ],
  },
);

// The three nodes that rebuild any picture or video in 3D, each on the leaves clip
for (const [name, type, p, note] of [
  [
    'Fractured Tides',
    'fracturedtides',
    {},
    'Your video becomes a sea of hundreds of thousands of points that folds and breaks apart, with green tracking lines, red markers, a measuring box and live readings. Load your own clip in Footage. Try Fragmentation, Surface depth and the presets.',
  ],
  [
    'Vector Bloom',
    'vectorbloom',
    {},
    'Your video in pieces: squares and blocks that are small where there is detail, drifting off into black space and coming back exactly. Load your own clip in Footage. Try Fragmentation, Reconstruction and the Botanical spectrum preset.',
  ],
  [
    'Spatial cells',
    'spatialcells',
    {},
    'Your video inside a lattice of clear 3D boxes that stand still while the piece in each one turns by itself, then all of them line up and the picture is whole again. Load your own clip in Footage. Try Master transformation, Reconstruction mode and the Specimens and Exploded presets.',
  ],
  [
    'Spectral Embroidery',
    'embroidery',
    {},
    'Your video sewn out of light: fine stitches follow every contour, loosen in slow waves and find their way back. Load your own clip in Footage. Try the Romantic and Long exposure presets, or turn the five layers up and down.',
  ],
])
  defs.push({
    name,
    note,
    nodes: [
      { k: 'm', type: 'media', col: 0, row: 0, p: { scene: 4 } },
      { k: 'n', type, col: 1, row: 0, in: ['m'], p },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['n'] },
    ],
  });

// A file of data as a picture. Both start on the made-up year of weather, until a file is loaded in Data file
defs.push(
  {
    name: 'Data art',
    note: 'A file of data as a glowing ring: every row is a line, as long as its number. It starts on a made-up year of weather. Open Data file and press Load a data file to use your own CSV, Excel or JSON, then pick the columns and try the other styles.',
    nodes: [
      { k: 'd', type: 'datafile', col: 0, row: 0, p: {} },
      { k: 'b', type: 'bloom', col: 1, row: 0, in: ['d'], p: { amount: 0.7, thr: 0.45 } },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['b'] },
    ],
  },
  {
    name: 'Data print',
    note: 'The same data drawn like hair in ink on warm paper, one hair for every row. Load your own file in Data file. Another drawing gives you a new one from the same numbers.',
    nodes: [
      {
        k: 'd',
        type: 'datafile',
        col: 0,
        row: 0,
        p: { style: 6, ink: 1, bg: '#f3ecdf', pal: 7, tcol: '#2a2622', size: 1.1, names: 0, playt: 40 },
      },
      { k: 'out', type: 'output', col: 1, row: 0, in: ['d'], p: { grain: 0.03 } },
    ],
  },
);

// AXIOM: a machine, a circuit and a miniature city as one thing that keeps taking itself apart. Twenty-seven nodes,
// each doing one step of it, so every step can be opened, changed or replaced.
defs.push({
  name: 'AXIOM — Spatial Data Fragmentation',
  note: 'A black, evolving machine built from thousands of moving parts, with hair-thin lines of light growing out of them and small live numbers standing in space. Every step is its own node: open Axiom points for a different build, Move along axes to open it up, Lines of light for the light, Camera moves for the shots.',
  nodes: [
    { k: 'pt', type: 'axpoints', col: 0, row: 0, p: {} },
    { k: 'sp', type: 'axspread', col: 1, row: 0, in: ['pt'], p: {} },
    { k: 'sh', type: 'axshapes', col: 1, row: 1.15, p: {} },
    { k: 'pu', type: 'axput', col: 2, row: 0.3, in: ['sp', 'sh'], p: {} },
    { k: 'fi', type: 'axfield', col: 2, row: 1.5, p: {} },
    { k: 'co', type: 'axcolour', col: 3, row: 0.3, in: ['pu'], p: {} },
    { k: 'mv', type: 'axmove', col: 4, row: 0.3, in: ['co', 'fi'], p: {} },
    { k: 'sl', type: 'axslide', col: 5, row: 0.3, in: ['mv', 'fi'], p: {} },
    { k: 'mt', type: 'g3mat', col: 6, row: 0, in: ['sl'], p: { kind: 0, col: '#ffffff', rough: 0.24, metal: 0.92, emit: 0 } },
    { k: 'em', type: 'axglow', col: 7, row: 0, in: ['mt', 'fi'], p: {} },
    { k: 'sa', type: 'axsample', col: 6, row: 1.2, in: ['sl'], p: {} },
    { k: 'li', type: 'axlines', col: 7, row: 1.2, in: ['sa'], p: {} },
    { k: 'lc', type: 'axlinecol', col: 8, row: 1.2, in: ['li', 'em'], p: {} },
    { k: 'nu', type: 'axlabels', col: 8, row: 2.35, in: ['em'], p: {} },
    { k: 'mg', type: 'g3merge', col: 9, row: 0.6, in: ['em', 'lc', 'nu'], p: {} },
    {
      k: 'l1',
      type: 'g3light',
      col: 10,
      row: 0.6,
      in: ['mg'],
      p: { kind: 0, col: '#eef1ff', power: 9, turn: 52, height: 38, shadow: true, shsoft: 0.1 },
    },
    {
      k: 'l2',
      type: 'g3light',
      col: 11,
      row: 0.6,
      in: ['l1'],
      p: { kind: 0, col: '#5b52ff', power: 2.2, turn: -128, height: 12, shadow: false },
    },
    {
      k: 'ca',
      type: 'g3cam',
      col: 12,
      row: 0.6,
      in: ['l2'],
      p: { fit: true, move: 2, turn: 34, height: 22, lens: 34, shake: 0 },
    },
    { k: 'cm', type: 'axcam', col: 13, row: 0.6, in: ['ca'], p: {} },
    {
      k: 'rn',
      type: 'g3render',
      col: 14,
      row: 0.6,
      in: ['cm'],
      p: { bgmode: 0, bg: '#000000', floor: false, fog: 0, expo: 1.1, amb: 0.1, refl: 1.1, ao: 1.1, glow: 0, vig: 0, grain: 0, touch: 1 },
    },
    { k: 'ps', type: 'pixelpull', col: 15, row: 0.6, in: ['rn'], p: {} },
    {
      k: 'fb',
      type: 'feedback',
      col: 16,
      row: 0.6,
      in: ['ps'],
      p: { decay: 0.72, zoom: 1, rotate: 0, x: 0, y: 0, hue: 0, blend: 0, inject: 1 },
    },
    { k: 'ed', type: 'convolve', col: 17, row: 0.6, in: ['fb'], p: { kernel: 1, amount: 0.28, scale: 1, keep: 0 } },
    { k: 'bl', type: 'bloom', col: 18, row: 0.6, in: ['ed'], p: { thr: 0.72, radius: 9, amount: 0.38, knee: 0.4 } },
    { k: 'gr', type: 'colourwheels', col: 19, row: 0.6, in: ['bl'], p: { con: 1.12, pivot: 0.3, liftx: -0.03, lifty: -0.05, sat: 1.06 } },
    { k: 'te', type: 'telemetry', col: 19, row: 1.8, in: ['cm'], p: {} },
    { k: 'fc', type: 'composite', col: 20, row: 0.6, in: ['gr', 'te'], p: { mode: 2, amount: 1 } },
    { k: 'out', type: 'output', col: 21, row: 0.6, in: ['fc'] },
  ],
});

// Cutting, falling, faces and particle code
defs.push(
  {
    name: 'Carved cube',
    note: 'A metal cube with a glowing ball cut out of it. The ball swings from side to side and the hole follows. Open Cut & combine to join the shapes or keep only where they overlap.',
    nodes: [
      { k: 'bx', type: 'g3box', col: 0, row: 0, p: { w: 1.6, h: 1.6, d: 1.6 } },
      { k: 'ma', type: 'g3mat', col: 1, row: 0, in: ['bx'], p: { kind: 0, col: '#cfd6e4', rough: 0.25, metal: 0.7 } },
      { k: 'sp', type: 'g3sphere', col: 0, row: 1, p: { r: 1 } },
      { k: 'tr', type: 'g3xform', col: 1, row: 1, in: ['sp'], bind: [['tx', 'lf', 0.12]] },
      { k: 'lf', type: 'lfo', col: 0, row: 2, p: { rate: 0.12 } },
      { k: 'cu', type: 'g3bool', col: 2, row: 0.5, in: ['ma', 'tr'], p: { mat: 2, col: '#ff4fb0', glow: 1.4 } },
      { k: 'rn', type: 'g3render', col: 3, row: 0.5, in: ['cu'], p: { glow: 0.5, ao: 1, vig: 0.3 } },
      { k: 'out', type: 'output', col: 4, row: 0.5, in: ['rn'] },
    ],
  },
  {
    name: 'Falling blocks',
    note: 'Blocks and balls drop, knock into each other and pile up. Drag them about with a finger. Every beat makes the pile jump: change the Audio node to your microphone or a song of your own.',
    nodes: [
      { k: 'fa', type: 'g3fall', col: 1, row: 0, p: { walls: true, room: 0.95, drop: 0.5, kick: 3 }, bind: [['jump', 'au', 1]] },
      { k: 'au', type: 'audio', col: 0, row: 1, p: { band: 4 } },
      { k: 'rn', type: 'g3render', col: 2, row: 0, in: ['fa'], p: { ao: 1, vig: 0.3 } },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['rn'] },
    ],
  },
  {
    name: 'Face mesh',
    note: 'A mesh that sticks to a face, shown on a marble bust. Load a video of yourself in Footage, or put a Camera node in its place: the mesh follows you and glows when you open your mouth. It all stays on your device.',
    nodes: [
      { k: 'ca', type: 'media', col: 0, row: 0, p: { scene: 3 } },
      { k: 'fc', type: 'facemesh', col: 1, row: 0, in: ['ca'], p: { dim: 0.45, box: true }, bind: [['glow', 'si', 1]] },
      { k: 'si', type: 'facesig', col: 1, row: 1.2 },
      { k: 'bl', type: 'bloom', col: 2, row: 0, in: ['fc'] },
      { k: 'out', type: 'output', col: 3, row: 0, in: ['bl'] },
    ],
  },
  {
    name: 'Coded whirlpool',
    note: 'Particles following a few lines of your own code. Open Particle code, change a number and watch, or pick another ready-made one from its list.',
    nodes: [
      { k: 'co', type: 'popcode', col: 0, row: 0 },
      { k: 'bl', type: 'bloom', col: 1, row: 0, in: ['co'] },
      { k: 'out', type: 'output', col: 2, row: 0, in: ['bl'] },
    ],
  },
);

// What kind of look each one is, from the nodes it is made of, for the buttons over the list.
export const LOOK_KINDS = ['Particles', '3D', 'Tracking', 'Glitch', 'Sound', 'Lines and light', 'Colour'];
const kindsOf = d => {
  const T = d.nodes.map(n => n.type),
    cats = T.map(t => NODE_TYPES[t]?.cat || ''),
    has = re => T.some(t => re.test(t));
  return [
    (cats.some(c => /^pop/.test(c)) || has(/partic|popcode|dust|sparkle|emit|glitter|points|swarm|spark/)) && 'Particles',
    (cats.some(c => c === 'd3' || c === 'geo' || isGeoDef({ cat: c })) || has(/3d$/)) && '3D',
    (cats.includes('detect') || has(/vision|face|hud|track|motionbox/)) && 'Tracking',
    cats.includes('glitch') && 'Glitch',
    has(/audio|sound|beat|spectrum|song/) && 'Sound',
    has(/line|wire|lattice|laser|edge|ray|streak|bloom$/) && 'Lines and light',
    has(/color|colour|grade|thermal|ramp|lookup|duotone|tint|mono/) && 'Colour',
  ].filter(Boolean);
};
export const slugOf = name =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
// two Looks may share a name: the second one's picture is numbered
const picOf = (d, i) => {
  const k = defs.slice(0, i).filter(q => q.name === d.name).length;
  return `media/looks/${slugOf(d.name)}${k ? '-' + (k + 1) : ''}.webp`;
};
export const LOOKS = defs.map((d, i) => ({
  name: d.name,
  kinds: kindsOf(d),
  pic: picOf(d, i),
  note: d.note,
  chain: chain(d.nodes).filter(l => l !== 'Output'),
  build: make(d.nodes),
}));

// ---------------------------------------------------------------- "Surprise me"
// A random chain drawn from the whole app. The version before this picked from a hand-written list of
// 26 types out of 273, always ended in Bloom glow, was always one straight line and never touched your
// own picture, so every result had the same shape and most of the app never turned up. This one picks
// by shelf, branches about a third of the time, varies how it ends, and starts each node from one of
// its own Quick looks where it has them, which keeps a node's settings coherent instead of shaking
// every slider at once.
const rnd = a => a[Math.floor(Math.random() * a.length)];
const chance = p => Math.random() < p;
const int = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const shuffled = a =>
  a
    .map(v => [Math.random(), v])
    .sort((x, y) => x[0] - y[0])
    .map(x => x[1]);

// Particle-operator nodes only work in a set order (system, emitter, forces, shading, render), so they
// are not picked at random. Nor is anything that does nothing by itself or is one half of a pair.
const POP_CATS = new Set(['popsys', 'popemit', 'popforce', 'popshade', 'poprender']);
const NEVER_RANDOM = new Set(['output', 'media', 'camera', 'text', 'blockin', 'block', 'glsl', 'nullpic', 'cachepic', 'loopin', 'loopout']);
const pickable = d => !POP_CATS.has(d.cat) && !NEVER_RANDOM.has(d.type);

// How often each shelf turns up. Effects and glitches carry a chain; 3D, simulation and trackers are
// strong flavours, so they appear often enough to surprise and seldom enough to stay a surprise.
const MIX = [
  ['fx', 32],
  ['glitch', 20],
  ['d3', 16],
  ['sim', 13],
  ['gen', 11],
  ['detect', 8],
];
const POOL = Object.fromEntries(MIX.map(([c]) => [c, NODE_LIST.filter(d => pickable(d) && d.cat === c && d.inputs >= 1).map(d => d.type)]));
const MIX_TOTAL = MIX.reduce((s, m) => s + m[1], 0);
// Thirteen nodes cost twenty to a hundred times what any other node costs - the ones that read the
// picture back to the CPU, and the ones that draw thousands of separate pieces of geometry. They carry
// `costly` on their definition, so this reads the fact off the registry rather than keeping a list
// that would quietly fall out of date. One of them makes a strong chain; two makes a slideshow.
function pickBody(used, spent) {
  for (let i = 0; i < 40; i++) {
    let r = Math.random() * MIX_TOTAL;
    const t = rnd(POOL[MIX.find(([, w]) => (r -= w) < 0)[0]]);
    if (!t || used.has(t)) continue;
    if (NODE_TYPES[t].costly) {
      if (spent.costly) continue;
      spent.costly = 1;
    }
    return t;
  }
  return null;
}

// Nodes that take two pictures and put them together: what a branch joins back into.
const MERGES = ['composite', 'blend2', 'crossfade', 'maskmix', 'matte', 'displace', 'remap', 'lookup', 'glitter', 'chromakey'];
// Ways to finish. Sometimes none at all, which is the point - it used to be Bloom glow every time.
const FINISHES = ['bloom', 'colorgrade', 'crt', 'gradmap', 'level', 'thermal', 'colorwash', 'posterize'];
const SIG_SRC = NODE_LIST.filter(d => pickable(d) && isSigDef(d) && !d.inputs).map(d => d.type);
const SIG_TOOL = NODE_LIST.filter(d => pickable(d) && isSigDef(d) && d.inputs === 1).map(d => d.type);
const SCENE_COUNT = NODE_TYPES.media.params.find(p => p.k === 'scene').opts.length;

export function surprise(g, from) {
  const used = new Set(),
    spent = { costly: 0 },
    nodes = [];
  const body = (k, col, row, inK) => {
    const type = pickBody(used, spent);
    if (!type) return null;
    used.add(type);
    nodes.push({ k, type, col, row, in: [inK], p: randomParams(type) });
    return k;
  };
  // Where the picture comes from. Reusing a loaded photo or camera keeps the node's id on purpose:
  // cfg.files maps node id -> the file saved on this device, so a new id would come up empty.
  const keep = from && [...from.nodes.values()].find(n => (n.type === 'media' && from.cfg?.files?.[n.id]) || n.type === 'camera');
  if (keep && chance(0.5)) nodes.push({ k: 'src', type: keep.type, id: keep.id, col: 0, row: 0, p: { ...keep.params } });
  else if (chance(0.3)) nodes.push({ k: 'src', type: 'media', col: 0, row: 0, p: { src: 0, scene: int(0, SCENE_COUNT - 1) } });
  else {
    const t = rnd(POOL.gen);
    used.add(t);
    nodes.push({ k: 'src', type: t, col: 0, row: 0, p: randomParams(t) });
  }
  let last = 'src',
    col = 1;
  for (let i = 0, n = int(2, 5); i < n; i++) {
    const k = body('n' + i, col, 0, last);
    if (k) ((last = k), col++);
  }
  // A second chain off the same picture, joined back in: the one thing that makes a result look built
  // rather than stacked.
  if (chance(0.35)) {
    let bLast = 'src',
      bCol = 1;
    for (let i = 0, m = int(1, 2); i < m; i++) {
      const k = body('b' + i, bCol, 1, bLast);
      if (k) ((bLast = k), bCol++);
    }
    const mt = rnd(MERGES.filter(t => !used.has(t)));
    if (bLast !== 'src' && mt) {
      used.add(mt);
      col = Math.max(col, bCol);
      nodes.push({ k: 'mg', type: mt, col, row: 0, in: [last, bLast], p: randomParams(mt) });
      last = 'mg';
      col++;
    }
  }
  const ft = rnd(FINISHES.filter(t => !used.has(t)));
  if (ft && chance(0.45)) {
    used.add(ft);
    nodes.push({ k: 'fin', type: ft, col: col++, row: 0, in: [last], p: randomParams(ft) });
    last = 'fin';
  }
  nodes.push({ k: 'out', type: 'output', col, row: 0, in: [last] });
  // Signals, each on a slider of a node that has one, sometimes through a signal tool on the way.
  const targets = nodes.filter(x => x.type !== 'output' && (NODE_TYPES[x.type].params || []).some(p => p.t === 'range'));
  for (let i = 0, m = int(1, 3); i < m && targets.length; i++) {
    const target = rnd(targets),
      rp = NODE_TYPES[target.type].params.filter(p => p.t === 'range'),
      row = 2.1 + i * 0.95;
    const st = rnd(SIG_SRC);
    nodes.push({ k: 's' + i, type: st, col: target.col - 0.5, row, p: randomParams(st) });
    let srcK = 's' + i;
    if (SIG_TOOL.length && chance(0.3)) {
      const tt = rnd(SIG_TOOL);
      nodes.push({ k: 't' + i, type: tt, col: target.col + 0.4, row, in: ['s' + i], p: randomParams(tt) });
      srcK = 't' + i;
    }
    (target.bind ||= []).push([rnd(rp).k, srcK, 0.4 + Math.random() * 0.7]);
  }
  make(nodes)(g);
}

// Settings for one node. Most of the time it starts from one of the node's own Quick looks, which were
// chosen to go together, and then nudges a couple of sliders. The version before this moved every
// slider by up to 30% of its range at once, which pulled every node towards the middle of everything
// and is the main reason each surprise felt like the last.
export function randomParams(type) {
  const def = NODE_TYPES[type];
  if (!def) return {};
  const preset = def.presets?.length && chance(0.6) ? { ...rnd(def.presets).p } : null;
  const p = preset || {};
  const ranges = (def.params || []).filter(q => q.t === 'range');
  for (const q of shuffled(ranges).slice(0, preset ? int(1, 2) : int(2, 4))) {
    const v = Math.max(q.min, Math.min(q.max, (p[q.k] ?? q.v) + (Math.random() - 0.5) * (q.max - q.min) * 0.5));
    p[q.k] = q.step >= 1 ? Math.round(v) : +v.toFixed(4);
  }
  if (!preset)
    for (const q of def.params || []) {
      if (q.t === 'select' && q.opts.length > 1 && chance(0.3)) p[q.k] = Math.floor(Math.random() * q.opts.length);
      else if (q.t === 'color' && chance(0.45))
        p[q.k] =
          '#' +
          [0, 1, 2]
            .map(() =>
              Math.floor(40 + Math.random() * 215)
                .toString(16)
                .padStart(2, '0'),
            )
            .join('');
    }
  return p;
}
