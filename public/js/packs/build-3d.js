// Build-your-own 3D, the way TouchDesigner does it: shapes, tools that reshape and place them, materials, a camera
// and lights, each its own node, wired into one Render 3D node. Between these nodes travels a 3D scene (core.js),
// not a picture; every one of them also shows a quick preview of what it holds, so it can be looked at, or plugged
// into any picture node, on its own.
import { R, S, C, B, G, W } from '../kit.js';
import { FINISH_FRAGS, freeSceneTargets } from '../r3d.js';
import { dragOrbit } from '../touch.js';
import {
  I4,
  mul,
  compose,
  hexRGB,
  sphere,
  box,
  torus,
  tube,
  grid,
  disc,
  circleCurve,
  lineCurve,
  spiralCurve,
  makeCurve,
  tubeAlong,
  emptyScene,
  mergeScenes,
  sceneOf,
  sceneBounds,
} from '../geo/core.js';
import { drawScene, GPASS, fitDistance, ALL_ROUND } from '../geo/render.js';
import { MODELS } from '../geo/models.js';

export const BUILD3D_NODES = [];
// every one of these keeps a shadow map, and Render 3D its scene targets too: hand them all back when the node goes
function dispose(st, e) {
  freeSceneTargets(e, st);
  if (st.behind) (e.free(st.behind), (st.behind = null));
}
const add = d => BUILD3D_NODES.push({ cat: 'geo', depth: true, optionalInput: true, inputs: 0, dispose, ...d });

// a stand-in ball, only in the preview of a light or camera that has nothing to show yet
const STANDIN = { mesh: sphere(0.6, 24), xf: I4(), mat: { kind: 0, col: [0.8, 0.8, 0.84], rough: 0.35 } };
function show(c, scene, standin = false) {
  c.out.geo = scene;
  drawScene(c, standin && !scene.items.length ? { ...scene, items: [STANDIN] } : scene, { quick: true });
}
const shapeMat = P => ({ kind: 0, col: hexRGB(P.col), rough: 0.35, metal: 0, emit: 0 });
// Build the mesh again only when one of these settings has changed; signals moving a slider do rebuild it.
function cached(c, keys, make) {
  const s = c.state,
    k = keys.map(q => c.P[q]).join('|');
  if (s.key !== k || !s.made) {
    s.key = k;
    s.made = make(c.P);
  }
  return s.made;
}
const COL = C('col', 'Colour', '#c4c8d0');

// ---------------------------------------------------------------- shapes
const shape = (type, label, desc, params, keys, make, curve = false) =>
  add({
    type,
    label,
    desc: desc + ' Wire it into Render 3D to see it lit, shaded and in place with others.',
    params: [...params, COL],
    render(c) {
      const g = cached(c, keys, make);
      const item = curve ? { curve: g, xf: I4(), mat: { ...shapeMat(c.P), lw: 0.02 } } : { mesh: g, xf: I4(), mat: shapeMat(c.P) };
      show(c, { ...emptyScene(), items: [item] });
    },
  });

shape('g3sphere', 'Sphere', 'A ball.', [R('r', 'Size', 0.05, 4, 1), R('seg', 'Smoothness', 3, 64, 24, 1)], ['r', 'seg'], P =>
  sphere(P.r, Math.round(P.seg)),
);
shape(
  'g3box',
  'Box',
  'A box. Turn up Divisions for a box made of a finer grid of faces, which bends and twists more smoothly.',
  [R('w', 'Width', 0.05, 6, 1.4), R('h', 'Height', 0.05, 6, 1.4), R('d', 'Depth', 0.05, 6, 1.4), R('div', 'Divisions', 1, 24, 1, 1)],
  ['w', 'h', 'd', 'div'],
  P => box(P.w, P.h, P.d, Math.round(P.div)),
);
shape(
  'g3torus',
  'Torus',
  'A ring, like a doughnut.',
  [R('r', 'Size', 0.1, 4, 1), R('th', 'Thickness', 0.02, 2, 0.32), R('seg', 'Smoothness', 3, 96, 40, 1)],
  ['r', 'th', 'seg'],
  P => torus(P.r, P.th, Math.round(P.seg), Math.max(3, Math.round(P.seg / 2))),
);
shape(
  'g3tube',
  'Tube',
  'A tube, a cylinder or a cone: make the top or bottom width 0 for a cone, or lower Sides for a prism.',
  [
    R('rt', 'Top width', 0, 3, 0.6),
    R('rb', 'Bottom width', 0, 3, 0.6),
    R('h', 'Height', 0.05, 8, 2),
    R('sides', 'Sides', 3, 96, 32, 1),
    R('rows', 'Rows', 1, 48, 1, 1),
    B('caps', 'Close the ends', true),
  ],
  ['rt', 'rb', 'h', 'sides', 'rows', 'caps'],
  P => tube(P.rt, P.rb, P.h, Math.round(P.sides), P.caps, Math.round(P.rows)),
);
shape(
  'g3grid',
  'Grid',
  'A flat grid of squares: a floor, a wall, or a sheet to bend into terrain with Noise 3D.',
  [
    R('w', 'Width', 0.1, 20, 4),
    R('l', 'Length', 0.1, 20, 4),
    R('nx', 'Columns', 1, 200, 20, 1),
    R('ny', 'Rows', 1, 200, 20, 1),
    S('face', 'Lies', ['Flat, like a floor', 'Standing up, facing you'], 0),
  ],
  ['w', 'l', 'nx', 'ny', 'face'],
  P => grid(P.w, P.l, Math.round(P.nx), Math.round(P.ny), P.face >= 0.5),
);
shape(
  'g3circle',
  'Circle',
  'A circle: an outline (a line you can sweep a shape along or copy things onto), or a filled disc.',
  [R('r', 'Size', 0.05, 6, 1), R('sides', 'Sides', 3, 128, 48, 1), B('fill', 'Filled disc')],
  ['r', 'sides', 'fill'],
  P => (P.fill ? disc(P.r, Math.round(P.sides)) : circleCurve(P.r, Math.round(P.sides))),
);
// Circle switches between a solid and a line, so it decides at render time which it hands down
BUILD3D_NODES[BUILD3D_NODES.length - 1].render = function (c) {
  const g = cached(c, ['r', 'sides', 'fill'], P => (P.fill ? disc(P.r, Math.round(P.sides)) : circleCurve(P.r, Math.round(P.sides))));
  const item = g.pts ? { curve: g, xf: I4(), mat: { ...shapeMat(c.P), lw: 0.02 } } : { mesh: g, xf: I4(), mat: shapeMat(c.P) };
  show(c, { ...emptyScene(), items: [item] });
};
shape(
  'g3line',
  'Line',
  'A straight line made of points: a path to sweep a shape along, or to copy things onto.',
  [
    R('len', 'Length', 0.1, 12, 3),
    R('n', 'Points', 2, 200, 12, 1),
    S('axis', 'Runs along', ['Side to side (X)', 'Up and down (Y)', 'Front to back (Z)'], 0),
  ],
  ['len', 'n', 'axis'],
  P => lineCurve(P.len, Math.round(P.n), P.axis | 0),
  true,
);
shape(
  'g3spiral',
  'Spiral',
  'A spiral line that winds up and round: a spring, a helix, or a path to copy things along.',
  [
    R('r', 'Width', 0.05, 4, 1),
    R('turns', 'Turns', 0.25, 20, 4),
    R('h', 'Height', 0, 10, 2.5),
    R('n', 'Points', 8, 800, 200, 1),
    R('shrink', 'Narrows towards the top', 0, 1, 0),
  ],
  ['r', 'turns', 'h', 'n', 'shrink'],
  P => spiralCurve(P.r, P.turns, P.h, Math.round(P.n), P.shrink),
  true,
);

// ---------------------------------------------------------------- your own model
// a torus knot stands in until a model is loaded
let KNOT = null;
function knot() {
  if (KNOT) return KNOT;
  const p = [];
  for (let i = 0; i < 400; i++) {
    const a = (i / 400) * Math.PI * 2,
      r = 0.62 + 0.28 * Math.cos(3 * a);
    p.push(r * Math.cos(2 * a), 0.28 * Math.sin(3 * a), r * Math.sin(2 * a));
  }
  return (KNOT = tubeAlong(makeCurve(p, true), 0.17, 18));
}
// the model's own pictures, made into GL textures once per loaded model
function modelTextures(c, model) {
  const s = c.state,
    gl = c.eng.gl;
  if (s.texVer === model.ver) return s.tex;
  for (const t of s.tex || []) if (t) gl.deleteTexture(t);
  s.texVer = model.ver;
  s.tex = model.parts.map(pt => {
    if (!pt.img) return null;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pt.img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    return t;
  });
  return s.tex;
}
add({
  type: 'g3model',
  label: '3D model',
  desc: 'Your own 3D model: a .glb or .gltf (from Blender, Polycam, Sketchfab and most 3D apps, with its colours and pictures), an .obj or an .stl. It is centred and sized to fit, ready to light, reshape, copy or render. FBX can’t be read in a browser; export a GLB instead. Shows a knot until you load one.',
  actions: [
    { id: 'loadmodel', label: 'Load a 3D model (.glb, .gltf, .obj, .stl)…' },
    { id: 'demomodel', label: 'Go back to the knot' },
  ],
  params: [
    R('size', 'Size', 0.05, 6, 1),
    B('own', 'Use its own colours and pictures', true),
    C('col', 'Colour (when not its own)', '#c4c8d0'),
    R('rough', 'Roughness (when not its own)', 0, 1, 0.4),
  ],
  render(c) {
    const P = c.P,
      model = MODELS.get(c.node.id),
      xf = compose([0, 0, 0], [0, 0, 0], [P.size, P.size, P.size]);
    let items;
    if (!model) items = [{ mesh: knot(), xf, mat: shapeMat(P) }];
    else {
      const tex = modelTextures(c, model);
      items = model.parts.map((pt, i) => ({
        mesh: pt.mesh,
        xf,
        mat: P.own
          ? { kind: 0, col: pt.col, rough: pt.rough, metal: pt.metal, emit: 0, tex: tex[i] }
          : { kind: 0, col: hexRGB(P.col), rough: P.rough, metal: 0, emit: 0 },
      }));
    }
    show(c, { ...emptyScene(), items });
  },
  dispose(st, e) {
    dispose(st, e);
    for (const t of st.tex || []) if (t) e.gl.deleteTexture(t);
    st.tex = null;
  },
});

// ---------------------------------------------------------------- placing and joining
add({
  type: 'g3xform',
  label: 'Transform 3D',
  inputs: 1,
  inputNames: ['3D objects'],
  geoIn: [0],
  desc: 'Moves, turns and sizes 3D objects, and can keep them spinning. Use one after each shape to put it in its own place before joining them with Merge 3D.',
  params: [
    G('Move'),
    R('tx', 'Left / right', -10, 10, 0),
    R('ty', 'Down / up', -10, 10, 0),
    R('tz', 'Back / front', -10, 10, 0),
    G('Turn'),
    R('rx', 'Tip forward', -180, 180, 0, 1, '°'),
    R('ry', 'Turn round', -180, 180, 0, 1, '°'),
    R('rz', 'Roll', -180, 180, 0, 1, '°'),
    R('sx', 'Keep tipping', -180, 180, 0, 1, '°/s'),
    R('sy', 'Keep turning', -180, 180, 0, 1, '°/s'),
    R('sz', 'Keep rolling', -180, 180, 0, 1, '°/s'),
    G('Size'),
    R('scale', 'Size', 0.01, 6, 1),
    R('kx', 'Stretch wide', 0.05, 6, 1),
    R('ky', 'Stretch tall', 0.05, 6, 1),
    R('kz', 'Stretch deep', 0.05, 6, 1),
    R('bob', 'Float up and down', 0, 2, 0),
  ],
  render(c) {
    const P = c.P,
      t = c.t,
      g = sceneOf(c.ins[0]) || emptyScene();
    const M = compose(
      [P.tx, P.ty + Math.sin(t * 1.3) * P.bob * 0.5, P.tz],
      [P.rx + P.sx * t, P.ry + P.sy * t, P.rz + P.sz * t],
      [P.scale * P.kx, P.scale * P.ky, P.scale * P.kz],
    );
    show(c, { ...g, items: g.items.map(it => ({ ...it, xf: mul(M, it.xf) })) });
  },
});

add({
  type: 'g3merge',
  label: 'Merge 3D',
  inputs: 4,
  inputNames: ['3D objects', '3D objects 2', '3D objects 3', '3D objects 4'],
  geoIn: [0, 1, 2, 3],
  desc: 'Joins up to four sets of 3D objects, lights and cameras into one, so they can go into one Render 3D or one tool together.',
  params: [],
  render(c) {
    show(c, mergeScenes(c.ins.slice(0, 4).map(sceneOf)));
  },
});

// ---------------------------------------------------------------- material
const KINDS = ['Standard (set Shine and Metal)', 'Glass', 'Glow (lights itself)', 'Toon', 'Show surface directions', 'Wireframe', 'Points'];
add({
  type: 'g3mat',
  label: 'Material',
  inputs: 2,
  inputNames: ['3D objects', 'picture to wrap on (optional)'],
  geoIn: [0],
  desc: 'How the surface looks: shiny or rough, plastic or metal, glass, glowing, toon, wireframe or points. Plug a picture or video into the second port to wrap it onto the surface; wires and points keep your Colour and only get brighter and darker with it.',
  params: [
    S('kind', 'Surface', KINDS, 0),
    C('col', 'Colour', '#e6e9f0'),
    R('rough', 'Roughness (0 = mirror)', 0, 1, 0.3),
    R('metal', 'Metal', 0, 1, 0),
    R('emit', 'Glow', 0, 4, 0),
    R('wire', 'Line width (wireframe)', 0.5, 8, 1.5),
    B('back', 'Show wires at the back too', true),
    R('pt', 'Point size (points)', 0.2, 20, 3),
    R('lw', 'Thickness of lines (Line, Circle, Spiral)', 0.002, 0.3, 0.02),
    B('pic', 'Wrap the picture onto the surface', true),
  ],
  presets: [
    { n: 'Chrome', p: { kind: 0, col: '#eef1f6', rough: 0.06, metal: 1 } },
    { n: 'Gold', p: { kind: 0, col: '#ffcb6b', rough: 0.22, metal: 1 } },
    { n: 'Shiny plastic', p: { kind: 0, col: '#ff4f8b', rough: 0.25, metal: 0 } },
    { n: 'Clay', p: { kind: 0, col: '#d9cbb8', rough: 0.95, metal: 0 } },
    { n: 'Glass', p: { kind: 1, col: '#cfe8ff' } },
    { n: 'Neon wire', p: { kind: 5, col: '#5cf2ff', emit: 1.2, wire: 1.6 } },
    { n: 'Glow', p: { kind: 2, col: '#ff7ad9', emit: 1 } },
    { n: 'Toon', p: { kind: 3, col: '#ffd24a', rough: 0.5 } },
    { n: 'Point cloud', p: { kind: 6, col: '#cfe0ff', pt: 2.5, emit: 0.5 } },
  ],
  render(c) {
    const P = c.P,
      g = sceneOf(c.ins[0]) || emptyScene();
    const mat = {
      kind: P.kind | 0,
      col: hexRGB(P.col),
      rough: P.rough,
      metal: P.metal,
      emit: P.emit,
      wire: P.wire,
      back: !!P.back,
      pt: P.pt,
      lw: P.lw,
      tex: P.pic && c.ins[1] ? c.ins[1].tex : null,
      live: !!(P.pic && c.ins[1]),
    };
    show(c, { ...g, items: g.items.map(it => ({ ...it, mat })) }, true);
  },
});

// ---------------------------------------------------------------- camera and lights
const dirFrom = (turn, height) => {
  const a = (turn * Math.PI) / 180,
    h = (height * Math.PI) / 180;
  return [Math.sin(a) * Math.cos(h), Math.sin(h), Math.cos(a) * Math.cos(h)];
};
add({
  type: 'g3cam',
  label: 'Camera',
  inputs: 1,
  inputNames: ['3D objects (optional)'],
  geoIn: [0],
  desc: 'Where Render 3D looks from. Circle round the middle, swing from side to side or hold still, with a lens from wide to telephoto and an optional handheld wobble. Turn on Frame everything and it aims at the middle of what comes in and stands back just far enough to see all of it, on a phone held upright as well as on a wide screen. Chain it after your objects, or merge it in.',
  params: [
    S('move', 'Moves', ['Circles round', 'Swings side to side', 'Holds still'], 1),
    R('turn', 'Turn', -180, 180, 30, 1, '°'),
    R('height', 'Look down from', -80, 85, 20, 1, '°'),
    B('fit', 'Frame everything: aim at the middle and stand back to see it all'),
    W(R('dist', 'Distance', 0.3, 40, 6), P => !P.fit),
    R('speed', 'Speed', -90, 90, 10, 1, '°/s'),
    R('swing', 'Swing width', 0, 180, 40, 1, '°'),
    R('lens', 'Lens (low = wide, high = zoomed in)', 10, 120, 40, 1, '°'),
    R('shake', 'Handheld wobble', 0, 1, 0),
    G('Looks at (with Frame everything: moved from the middle)'),
    R('lx', 'Left / right', -10, 10, 0),
    R('ly', 'Down / up', -10, 10, 0),
    R('lz', 'Back / front', -10, 10, 0),
  ],
  render(c) {
    const P = c.P,
      t = c.t,
      g = sceneOf(c.ins[0]) || emptyScene();
    const m = P.move | 0,
      turn = P.turn + (m === 0 ? P.speed * t : m === 1 ? Math.sin((t * P.speed * Math.PI) / 180) * P.swing * 0.5 : 0);
    const w = P.shake;
    let tgt = [P.lx, P.ly, P.lz],
      dist = P.dist;
    if (P.fit && g.items.length) {
      const b = sceneBounds(g.items.some(it => it.noFrame) ? g.items.filter(it => !it.noFrame) : g.items);
      tgt = [b.c[0] + P.lx, b.c[1] + P.ly, b.c[2] + P.lz];
      // far enough back from every way it looks as it moves, so the framing holds steady instead of breathing
      const yaws = m === 0 ? ALL_ROUND : m === 1 ? [-0.5, -0.25, 0, 0.25, 0.5].map(f => P.turn + f * P.swing) : [P.turn];
      // on a tall screen the lens is what it takes in across, so it takes in more than that from top to bottom
      // (Render 3D widens it the same way)
      const a = c.out.w / c.out.h,
        tall = a < 1 ? Math.min(2.8, 2 * Math.atan(Math.tan((P.lens * Math.PI) / 360) / a)) * (180 / Math.PI) : P.lens;
      dist = fitDistance(b, yaws, P.height, tall, a);
    }
    const d = dirFrom(turn + Math.sin(t * 1.7) * w * 2, P.height + Math.sin(t * 2.3 + 1) * w * 1.5);
    const cam = {
      eye: [tgt[0] + d[0] * dist, tgt[1] + d[1] * dist, tgt[2] + d[2] * dist],
      target: [tgt[0] + Math.sin(t * 1.1) * w * 0.05, tgt[1] + Math.sin(t * 1.9) * w * 0.05, tgt[2]],
      up: [0, 1, 0],
      fov: P.lens,
    };
    show(c, { ...g, cam }, true);
  },
});

add({
  type: 'g3light',
  label: 'Light',
  inputs: 1,
  inputNames: ['3D objects (optional)'],
  geoIn: [0],
  desc: 'A light for Render 3D: a sun (far away, casting parallel shadows), a bulb that shines all round, a spotlight, or soft light from the whole sky. Add several and merge them in. With no Light at all, Render 3D uses a ready-made studio set.',
  params: [
    S('kind', 'Kind', ['Sun', 'Bulb (shines all round)', 'Spotlight', 'Sky (soft, from all round)'], 0),
    C('col', 'Colour', '#fff2e2'),
    R('power', 'Brightness', 0, 12, 2.5),
    R('turn', 'Comes from (round)', -180, 180, 35, 1, '°'),
    R('height', 'Comes from (height)', -10, 90, 50, 1, '°'),
    R('dist', 'Distance (bulb, spot)', 0.3, 30, 4),
    R('orbit', 'Circles round', -180, 180, 0, 1, '°/s'),
    R('cone', 'Spot width', 4, 150, 45, 1, '°'),
    R('edge', 'Spot edge softness', 0, 1, 0.35),
    R('range', 'Reach (bulb, spot)', 0.3, 40, 6),
    B('shadow', 'Casts shadows', true),
    R('shsoft', 'Shadow softness', 0, 1, 0.4),
  ],
  render(c) {
    const P = c.P,
      g = sceneOf(c.ins[0]) || emptyScene(),
      k = P.kind | 0;
    const d = dirFrom(P.turn + P.orbit * c.t, P.height),
      col = hexRGB(P.col).map(v => v * P.power);
    let light;
    if (k === 0) light = { kind: 0, col, dir: d, shadow: !!P.shadow, shSoft: P.shsoft };
    else if (k === 3) light = { kind: 3, col: col.map(v => v * 0.3) };
    else {
      const pos = d.map(v => v * P.dist),
        half = ((P.cone * Math.PI) / 180) * 0.5;
      light = {
        kind: k,
        col: col.map(v => v * 1.6),
        pos,
        dir: pos.map(v => -v / P.dist),
        cone: k === 2 ? Math.cos(half) : -1,
        inner: k === 2 ? Math.cos(half * (1 - P.edge)) : 1,
        range: P.range,
        shadow: !!P.shadow,
        shSoft: P.shsoft,
      };
    }
    show(c, { ...g, lights: [...g.lights, light] }, true);
  },
});

// ---------------------------------------------------------------- render
add({
  type: 'g3render',
  label: 'Render 3D',
  inputs: 5,
  inputNames: ['3D objects', '3D objects 2', '3D objects 3', '3D objects 4', 'picture (background or reflections)'],
  geoIn: [0, 1, 2, 3],
  desc: 'Turns 3D objects, lights and a camera into a picture: real shadows, reflections, contact shadows, depth blur, glow and a film finish. With no Camera it slowly circles the objects, and with no Light it uses a studio set. Drag on the output screen to turn round the scene, pinch to zoom.',
  frags: { ...FINISH_FRAGS, gpass: GPASS },
  params: [
    G('Background'),
    S('bgmode', 'Background', ['One colour', 'Studio gradient', 'The picture'], 1),
    C('bg', 'Background', '#07080d'),
    C('bg2', 'Gradient centre', '#1c2333'),
    B('floor', 'Floor', true),
    C('floorc', 'Floor colour', '#0b0c10'),
    B('grid', 'Grid on the floor'),
    R('fog', 'Fog', 0, 2, 0.1),
    G('Light'),
    R('expo', 'Exposure', 0.2, 3, 1),
    R('amb', 'Sky light', 0, 2, 0.45),
    R('refl', 'Reflections', 0, 2, 1),
    S('env', 'Reflections show', ['Studio lights', 'The picture'], 0),
    B('shadows', 'Shadows', true),
    G('Finish'),
    R('ao', 'Contact shadows', 0, 1.5, 0.8),
    R('dof', 'Depth blur', 0, 1, 0),
    B('autofocus', 'Focus on the middle', true),
    R('focus', 'Focus distance', 0.2, 30, 4),
    R('glow', 'Glow', 0, 2, 0.4),
    R('gthr', 'Glow starts at', 0.3, 3, 1.1),
    R('vig', 'Vignette', 0, 1, 0.3),
    R('grain', 'Film grain', 0, 1, 0.08),
    B('sharp', 'Extra-smooth edges (slower)', true),
    S('show', 'Show', ['Finished picture', 'Depth', 'Surface directions'], 0),
    G('Camera'),
    R('turn', 'Turns by itself (with no Camera node)', -4, 4, 1),
    R('touch', 'Finger turns it', 0, 2, 1),
  ],
  render(c) {
    const P = c.P,
      scene = mergeScenes(c.ins.slice(0, 4).map(sceneOf));
    const pic = c.ins[4]?.tex || null;
    // an effector that follows the finger gets the finger: the view does not turn under it as it is dragged
    const o = dragOrbit(c, scene.fingerBusy ? { ...P, touch: 0 } : P);
    c.out.geo = scene;
    drawScene(c, scene, {
      bgmode: P.bgmode,
      bg: P.bg,
      bg2: P.bg2,
      floor: !!P.floor,
      floorc: P.floorc,
      grid: !!P.grid,
      fog: P.fog,
      expo: P.expo,
      amb: P.amb,
      refl: P.refl,
      env: P.env >= 0.5 && pic ? pic : null,
      pic,
      shadows: !!P.shadows,
      sharp: !!P.sharp,
      show: P.show,
      autofocus: !!P.autofocus,
      turn: P.turn,
      orbit: { dy: o.dy, dp: o.dp, zm: o.zm },
    });
  },
});
