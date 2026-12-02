// Finger input shared by the touch nodes. Fingers live in uv space: x left to right, y bottom to top.
export function fingers(app, t, ghost) {
  const tc = app?.inputs?.touch;
  const now = performance.now() / 1000;
  const out = [];
  if (tc) {
    for (const p of tc.pts) {
      if (out.length < 4) out.push({ x: p.x, y: 1 - p.y, age: now - p.born, real: true });
    }
    if (!out.length && tc.hover && now - tc.hover.t < 2) out.push({ x: tc.hover.x, y: 1 - tc.hover.y, age: 9, real: true });
  }
  if (!out.length && ghost) {
    const a = t * 0.7;
    out.push({ x: 0.5 + Math.cos(a * 1.1) * 0.32 + Math.sin(a * 0.37) * 0.1, y: 0.5 + Math.sin(a * 1.7) * 0.26, age: 9, real: false });
  }
  return out;
}
export const fingerUniforms = (fs, strengthOf = () => 1) => {
  const u = {};
  for (let i = 0; i < 4; i++) {
    const f = fs[i];
    u['uT' + i] = f ? [f.x, f.y, strengthOf(f, i), f.age] : [0.5, 0.5, 0, 99];
  }
  return u;
};
export const TOUCH_DECL = 'uniform vec4 uT0,uT1,uT2,uT3;\nvec4 FT(int i){ return i==0?uT0:(i==1?uT1:(i==2?uT2:uT3)); }\n';

// One finger drags to turn a 3D view (with a little momentum after you let go), two fingers pinch to zoom.
// Keeps its state on the node, returns { dy, dp, zm }: extra yaw and pitch in radians, and a zoom factor.
export function dragOrbit(c, P, { turn = 1.6, minZoom = 0.4, maxZoom = 3 } = {}) {
  const s = c.state,
    tc = c.app?.inputs?.touch;
  const n = tc ? tc.pts.length : 0;
  if (s.dy === undefined) {
    s.dy = 0;
    s.dp = 0;
    s.vy = 0;
    s.vp = 0;
    s.zm = 1;
    s.prev = null;
    s.pd = 0;
    s.last = c.t;
  }
  const dt = Math.min(0.05, Math.max(0.001, c.t - s.last));
  if (c.t !== s.last) s.last = c.t;
  const k = P.touch ?? 1;
  if (n >= 1 && k > 0) {
    const p = tc.pts[0];
    if (s.prev) {
      const dx = p.x - s.prev.x,
        dy = p.y - s.prev.y;
      s.dy += dx * Math.PI * turn * k;
      s.dp += dy * Math.PI * 1.1 * k;
      s.vy = (dx * Math.PI * turn * k) / dt;
      s.vp = (dy * Math.PI * 1.1 * k) / dt;
    }
    s.prev = { x: p.x, y: p.y };
    if (n >= 2) {
      const d = Math.hypot(tc.pts[0].x - tc.pts[1].x, tc.pts[0].y - tc.pts[1].y);
      if (s.pd) s.zm = Math.min(maxZoom, Math.max(minZoom, s.zm * (d / s.pd)));
      s.pd = d;
    } else s.pd = 0;
  } else {
    s.prev = null;
    s.pd = 0;
    const f = Math.exp(-2.2 * dt);
    s.dy += s.vy * dt * 0.5;
    s.dp += s.vp * dt * 0.5;
    s.vy *= f;
    s.vp *= f;
  }
  s.dp = Math.max(-1.3, Math.min(1.3, s.dp));
  return s;
}
