// Sound spots: machine vision for sound. Machine vision makes a target of every thing it sees; this makes a target of
// every sound it hears. Each one is a bright spot where the sound landed (higher notes higher up, louder ones
// bigger) with a box round it carrying its number, its pitch in Hz and as a note, and how loud it was, and a line on
// to the sound after it, so you watch the sound being tracked. A note that is held is one sound: it keeps its target,
// which glides with the pitch, instead of a new spot for every frame it lasts. Turn in 3D puts the targets in a space
// with depth seen by a slowly circling camera, with wire cubes round them, a floor grid and a pitch scale, and older
// sounds drifting back into the distance. A strip along the bottom shows what it is hearing and where the sound is
// coming from, and when it hears nothing it says why rather than leaving a black frame.
//
// By default the sound builds its own shape in 3D: every moment of it is a point placed by what it sounds like (pitch
// up and down, tone across, loudness front to back), strung to the points that sound most alike. A phrase that comes
// round again lands on itself, so a song grows a web of its own, and the boxes sit on that web where the notes are.
//
// With the boxes, labels, lines and readout off it is the plain cloud of bright spots it always was, for Plexus lines,
// Linked 3D boxes or Wire lattice 3D to lock onto (the Birdsong Looks use it that way, and so do projects saved before
// it grew the rest).
import { R, S, C, B, G, W, rgba, hexRGB } from '../kit.js';

export const SOUND_SPOT_NODES = [];
const add = d => SOUND_SPOT_NODES.push(d);

// repeatable pseudo-random numbers (same sound, same picture)
const hash = n => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

function canvasFor(c) {
  const s = c.state,
    W = c.out.w,
    H = c.out.h;
  if (!s.cv) s.cv = document.createElement('canvas');
  if (s.cv.width !== W || s.cv.height !== H) {
    s.cv.width = W;
    s.cv.height = H;
  }
  return s.cv.getContext('2d');
}

// ---------------------------------------------------------------- hearing
// What the sound is doing right now inside the pitch range: how loud (0..1), where the pitch sits in the range
// (0 low .. 1 high), the pitch itself in Hz, and the loudest band in dB.
export function listen(a, lo, hi) {
  const n = a.f.length,
    i0 = clamp(Math.floor(lo / a.binHz), 1, n - 2),
    i1 = clamp(Math.ceil(hi / a.binHz), i0 + 1, n - 1);
  let sum = 0,
    sq = 0,
    wsum = 0,
    peak = 0;
  for (let i = i0; i <= i1; i++) {
    const v = a.f[i] / 255;
    sum += v;
    sq += v * v;
    wsum += v * v * i;
    if (v > peak) peak = v;
  }
  const centre = sq > 1e-6 ? wsum / sq : (i0 + i1) / 2;
  let ws = 0;
  for (let i = i0; i <= i1; i++) {
    const v = a.f[i] / 255;
    ws += v * v * (i - centre) * (i - centre);
  }
  return {
    // how spread out it is in pitch, as a share of the range: a clean whistle is narrow, a rasp is wide
    spread: sq > 1e-6 ? clamp(Math.sqrt(ws / sq) / (i1 - i0)) : 0,
    loud: sum / (i1 - i0 + 1),
    pitch: clamp((centre - i0) / (i1 - i0)),
    hz: centre * a.binHz,
    db: -100 + 70 * peak,
    i0,
    i1,
  };
}

// How high a target sits for its pitch: mostly the pitch, a little its own random height (Pitch sets height).
const heightOf = (pitch, ry, P) => {
  const yPitch = 0.12 + 0.76 * (1 - pitch),
    yRand = 0.1 + 0.8 * ry;
  return clamp(yRand + (yPitch - yRand) * P.pitchy, 0.08, 0.92);
};

// A new target for a sound: where it lands, how big, how long it stays. snd is { pitch, hz, db }, level how loud it
// is (0..1), since the seconds since the last target was dropped.
function spawnSpot(s, P, snd, level, t, since) {
  const cur = s.spots[s.spots.length - 1];
  s.lastSpawn = t;
  s.n = (s.n || 0) + 1;
  const n = s.n,
    prev = cur || { x: 0.5, y: 0.5 },
    // a sound that comes hard on the heels of the last is part of the same burst, until the burst has run for most
    // of a second: a bird that never pauses still moves on to a new burst, and a new colour
    inBurst = !!cur && since < 0.3 && !!s.burst && t - s.burst.t0 < 0.8,
    gapS = Math.min(9.99, cur ? since : 0);
  // where: sideways is a jump from the last spot (all the way across at Jump = 1), height follows pitch, and a
  // burst can keep to one patch, the way a chirp throws up a cluster of boxes in one place
  const rx = hash(n * 1.7),
    ry = hash(n * 2.9),
    cl = inBurst ? clamp(P.cluster || 0) : 0;
  let x = clamp(P.jump >= 1 ? 0.1 + 0.8 * rx : prev.x + (rx - 0.5) * (0.12 + P.jump * 0.9), 0.08, 0.92),
    y = heightOf(snd.pitch, ry, P);
  if (cl > 0) {
    x = clamp(x + (prev.x + (rx - 0.5) * 0.14 - x) * cl, 0.06, 0.94);
    y = clamp(y + (prev.y + (ry - 0.5) * 0.16 - y) * cl * 0.7, 0.06, 0.94);
  }
  // with a picture plugged in, the target lands on a point of what the picture shows instead, and stays on it
  const on = (P.land | 0) === 1 ? pickFeature(s, P, n, cur, cl, snd) : null;
  if (on) {
    x = on.x;
    y = on.y;
  }
  // in the shape of the song: on the point this very sound just made
  const pt = inSong(P) ? songPointFor(s, P, snd, level, t) : null;
  s.burst = inBurst ? s.burst : { pitch: snd.pitch, n, t0: t };
  s.loudSpawn = Math.max(s.loudSpawn || 0, level);
  const sp = {
    x,
    y,
    ty: y,
    ry,
    // how far in front of or behind the middle it sits, for when the targets turn in 3D
    z: on ? on.z : hash(n * 4.1) * 2 - 1,
    // the point of the picture it landed on, which it follows as the picture moves
    fid: on ? on.id : null,
    // the point of the song's own shape it marks, and the one before it
    pt,
    from: pt && cur ? cur.pt : null,
    pitch: snd.pitch,
    hz: snd.hz,
    db: snd.db,
    spread: snd.spread || 0,
    r: (0.35 + 0.65 * level) * P.size,
    amp: clamp(0.45 + level * 0.8, 0, 1.4),
    life: P.linger * (0.7 + 0.6 * hash(n * 5.3)),
    age: 0,
    seed: n,
    born: t,
    heard: t,
    // seconds since the sound before it: 0.00 inside a burst, longer for the first sound after a quiet spell
    gap: gapS,
    // the note that started its burst, for when a burst shares one colour
    bp: s.burst.pitch,
  };
  if (pt && s.ear) {
    sp.kind = s.ear.kind;
    sp.r0 = sp.r;
    sp.r *= KIND_SIZE[sp.kind];
  }
  s.spots.push(sp);
  if (pt) echoBoxes(s, P, sp, t);
  if (s.spots.length > P.max) s.spots.splice(0, s.spots.length - P.max);
  return sp;
}

// how big each kind of sound's box is: a held whistle fills the space, a tick is a speck
const KIND_SIZE = [0.6, 1, 2.1, 0.85, 1.1];

// A target whose sound is still going: it glides with the pitch and stays fresh.
function carryOn(sp, snd, level, t, dt, P, kind) {
  // in the shape of the song a box marks one moment: it stays there and cools while the note moves on
  if (sp.pt) {
    sp.heard = t;
    // it only turns out to be a whistle once it has been held
    if (kind === WHISTLE && sp.r0) {
      sp.kind = WHISTLE;
      sp.r += (sp.r0 * KIND_SIZE[WHISTLE] - sp.r) * Math.min(1, dt * 14);
    }
    return;
  }
  const k = Math.min(1, dt * 7);
  sp.pitch += (snd.pitch - sp.pitch) * k;
  sp.hz += (snd.hz - sp.hz) * k;
  sp.db = Math.max(sp.db - dt * 10, snd.db);
  sp.spread += ((snd.spread || 0) - sp.spread) * k;
  sp.amp = Math.max(sp.amp, clamp(0.45 + level * 0.8, 0, 1.4));
  if (sp.fid == null) sp.ty = heightOf(sp.pitch, sp.ry, P);
  sp.age = Math.min(sp.age, 0.12 * sp.life);
  sp.heard = t;
}

// The separate sounds in the spectrum right now, the way blob tracking finds the separate blobs in a picture: each
// peak that stands clear of the steady background in its own band, strongest first, no two side by side, and none
// that is only the overtone of a stronger one. floor is the background level in each band.
export function peaksOf(a, snd, floor, max, gain) {
  const { i0, i1 } = snd,
    found = [];
  for (let i = Math.max(1, i0); i <= Math.min(i1, a.f.length - 2); i++) {
    const v = a.f[i] / 255,
      l = a.f[i - 1] / 255,
      r = a.f[i + 1] / 255;
    if (v < l || v < r || v < 0.2) continue;
    const lev = clamp((v - floor[i]) * gain);
    if (lev <= 0.02) continue;
    // the true centre lies between bands: fit a parabola through the peak and its neighbours
    const d = l - 2 * v + r,
      off = d < 0 ? clamp((0.5 * (l - r)) / d, -0.5, 0.5) : 0;
    // how wide the peak is: the bands either side still within about 7 dB of it
    let w0 = i,
      w1 = i;
    while (w0 > i0 && a.f[w0 - 1] / 255 > v - 0.1) w0--;
    while (w1 < i1 && a.f[w1 + 1] / 255 > v - 0.1) w1++;
    found.push({ i: i + off, lev, v, w: w1 - w0 + 1 });
  }
  found.sort((p, q) => q.lev - p.lev);
  // a sound a long way under the loudest one is the room, an echo or the edge of the loud one, not a sound of its own
  const top = found.reduce((m, p) => Math.max(m, p.v), 0),
    keep = [];
  for (const p of found) {
    if (keep.length >= max) break;
    const apart = keep.every(k => Math.abs(k.i - p.i) > 3),
      overtone = keep.some(k => [2, 3].some(m => Math.abs(p.i / (k.i * m) - 1) < 0.04));
    if (apart && !overtone && p.v > top - 0.3) keep.push(p);
  }
  return keep.map(p => ({
    level: p.lev,
    hz: p.i * a.binHz,
    pitch: clamp((p.i - i0) / Math.max(1, i1 - i0)),
    db: -100 + 70 * p.v,
    spread: clamp((p.w * 0.5) / Math.max(1, i1 - i0)),
  }));
}

// Several sounds at once, tracked the way blob tracking tracks blobs: find the sounds in this frame, match each to the
// target that was following a sound at about that pitch a moment ago, carry that target on, and give any sound left
// over a new one. A target that loses its sound is no longer followed and simply fades.
function stepVoices(s, P, a, snd, t, dt) {
  const n = a.f.length;
  if (!s.bf || s.bf.length !== n) s.bf = Float32Array.from(a.f, v => v / 255);
  // the background in each band: drops straight away, creeps back up slowly
  for (let i = 0; i < n; i++) s.bf[i] = Math.min(a.f[i] / 255, s.bf[i] + dt * 0.03);
  const peaks = peaksOf(a, snd, s.bf, P.voices | 0, P.gain),
    follow = P.follow || 0,
    hold = inSong(P) ? 0.12 + 1.2 * follow : 0.5 + 4 * follow,
    used = new Set();
  // new targets are rationed, so a dense song throws up bursts rather than a solid wall of boxes
  s.tokens = Math.min(4, (s.tokens ?? 4) + dt * 5 * P.busy);
  s.voicesHeard = peaks.length;
  for (const pk of peaks) {
    if (pk.level < P.thr || (s.ear && pk.db < s.ear.gate)) continue;
    // a buzz is drawn by the web it knits, with only the odd box on it
    if (s.ear?.kind === BUZZ && t - (s.lastSpawn ?? -9) < 0.35) continue;
    let best = null,
      bd = 0.04 + 0.12 * follow;
    for (const sp of s.spots) {
      if (used.has(sp) || t - sp.heard > 0.12) continue;
      const d = Math.abs(sp.pitch - pk.pitch);
      if (d < bd) {
        bd = d;
        best = sp;
      }
    }
    // still the same sound: keep its target (for a while, then a long note drops a fresh one)
    if (best && t - best.born < hold) {
      used.add(best);
      if (follow > 0) carryOn(best, pk, pk.level, t, dt, P, s.ear?.kind);
      else best.heard = t;
      continue;
    }
    if (s.tokens < 1) continue;
    s.tokens -= 1;
    if (best) best.heard = -9;
    used.add(spawnSpot(s, P, pk, pk.level, t, t - (s.lastSpawn ?? -9)));
  }
}

// Update the targets for this frame: a new one when a sound arrives, the current one carried on while its note is
// held, and the old ones aged out. With Sounds at once above 1 it follows several sounds at the same time.
export function stepSpots(s, P, snd, t, a = null) {
  s.spots = s.spots || [];
  const dt = s.last === undefined || t < s.last || t - s.last > 0.5 ? 0 : t - s.last;
  s.last = t;
  // ignore the steady background hiss: the floor drops straight away and creeps back up slowly
  s.floor = s.floor === undefined ? snd.loud : Math.min(snd.loud, s.floor + dt * 0.02);
  const level = clamp((snd.loud - s.floor) * P.gain * 2.2);
  s.level = level;
  s.avg = s.avg === undefined ? level : s.avg + (level - s.avg) * Math.min(1, dt * 8);
  const onset = level > P.thr && level > s.avg * 1.25 + 0.03;
  // while the sound stays loud, keep dropping spots, faster the louder it is
  const gap = (0.9 - 0.6 * level) / Math.max(0.2, P.busy);
  const since = t - (s.lastSpawn ?? -9);
  const cur = s.spots[s.spots.length - 1],
    follow = P.follow || 0;
  s.loudSpawn = 0;
  if ((P.voices | 0) > 1 && a && a.f) stepVoices(s, P, a, snd, t, dt);
  else {
    // The same note carrying on, at about the same pitch, is the same sound: keep its target rather than dropping a
    // new spot for every moment it lasts, and let it glide with the pitch. A fresh attack is always a new sound.
    const held =
      follow > 0 &&
      cur &&
      level > P.thr &&
      !(onset && since > 0.14) &&
      t - cur.heard < 0.25 &&
      t - cur.born < 0.5 + 4 * follow &&
      Math.abs(snd.pitch - cur.pitch) < 0.05 + 0.15 * follow;
    if (held) carryOn(cur, snd, level, t, dt, P, s.ear?.kind);
    else if (level > P.thr && ((onset && since > 0.14) || since > gap)) spawnSpot(s, P, snd, level, t, since);
  }
  for (const sp of s.spots) {
    sp.age += dt;
    // A target born before the picture's outline had been read found nothing to land on, and used to
    // float at its pitch height for the rest of its life: the first sounds after a picture was plugged
    // in never attached to the subject. Try again each frame until it lands.
    if (sp.fid == null && (P.land | 0) === 1) {
      const on = pickFeature(s, P, sp.seed, sp, 0, sp);
      if (on) {
        // go to the point at once, the way one that lands at birth does, rather than sliding across
        // the frame from the pitch height it was floating at
        sp.fid = on.id;
        sp.x = on.x;
        sp.y = sp.ty = on.y;
        sp.z = on.z;
      }
    }
    // a target on the picture stays on its point as the subject moves
    const q = sp.fid != null && s.feat ? s.feat.get(sp.fid) : null;
    if (q) {
      const k = Math.min(1, dt * 10);
      sp.x += (q.x - sp.x) * k;
      sp.z += (q.z - sp.z) * k;
      sp.ty = q.y;
    }
    sp.y += (sp.ty - sp.y) * Math.min(1, dt * 8);
  }
  s.spots = s.spots.filter(sp => sp.age < sp.life);
}

// ---------------------------------------------------------------- the shape of the song
const inSong = P => (P.land | 0) === 2;
const SONG_MAX = 420;
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
// where a point sits in the shape, each direction 0..1 across what has been heard lately
const songAt = (g, q) => q.raw.map((v, k) => clamp((v - g.lo[k]) / (g.hi[k] - g.lo[k]), -0.2, 1.2));

// a point that has had its time lets go of the ones before it, or the whole song would be kept in memory
const drop = q => {
  q.gone = true;
  q.links = [];
};

// What kind of sound is going on, by ear: a short tick, an ordinary chirp, a held clean whistle, a fast trill, or a rough
// buzz. Also keeps how loud the song has been lately, so what lies far under it (wind, traffic, other birds a long way
// off) can be left out and the picture goes still when the singer pauses.
export const TICK = 0,
  CHIRP = 1,
  WHISTLE = 2,
  TRILL = 3,
  BUZZ = 4;
function hearKind(s, P, a, snd, t) {
  let h = s.ear;
  if (!h || t < h.t)
    h = s.ear = { t, pk: -60, swing: 0, on: 0, hz: snd.hz, last: snd.hz, still: 0, quiet: 0, kind: CHIRP, wide: 0, open: true };
  const dt = Math.min(0.1, t - h.t);
  h.t = t;
  let top = 0,
    at = snd.i0;
  for (let i = snd.i0; i <= snd.i1; i++)
    if (a.f[i] > top) {
      top = a.f[i];
      at = i;
    }
  const db = -100 + (70 * top) / 255;
  h.pk = Math.max(db, h.pk - dt * 1.6, -78);
  // Ignore the background: at 0 everything counts, at 1 only sounds nearly as loud as the loudest
  h.gate = P.calm > 0 ? h.pk - (44 - 34 * P.calm) : -200;
  h.open = db > h.gate;
  h.quiet = h.open ? 0 : h.quiet + dt;
  // how much of the range is loud at once: a buzz fills it, a whistle is a line
  h.loud = [];
  for (let i = snd.i0; i <= snd.i1; i++) if (a.f[i] > top - 40) h.loud.push(i);
  const n = h.loud.length;
  h.wide += ((n * a.binHz) / 1000 - h.wide) * Math.min(1, dt * 22);
  // how long it has kept to one pitch
  const hz = at * a.binHz;
  h.still = h.open && Math.abs(Math.log2(hz / h.hz)) < 0.05 ? h.still + dt : 0;
  // a trill swings between low and high over and over and never drops out; a scatter of quick clicks does
  const k = Math.min(1, dt * 6);
  h.swing += (Math.min(1, Math.abs(Math.log2(hz / h.last))) - h.swing) * k;
  h.on += ((db > h.pk - 27 ? 1 : 0) - h.on) * k;
  h.last = hz;
  h.hz += (hz - h.hz) * Math.min(1, dt * 25);
  // the click at the front of any note is broad for an instant: a buzz has to last
  h.rough = h.open && h.wide > 1.25 ? (h.rough || 0) + dt : 0;
  if (h.open)
    h.kind =
      h.rough > 0.06
        ? BUZZ
        : h.still > 0.09 && h.wide < 0.75
          ? WHISTLE
          : h.on > 0.86 && h.swing > 0.32
            ? TRILL
            : db < h.pk - 9
              ? TICK
              : CHIRP;
  return h;
}

// Add a point for one sound: across is its tone (how spread out it is, and whether it is rising or falling), up is
// its pitch by ear (each octave the same height), towards you is how loud it is. It is strung to the point before it
// and to the few that sound most like it, and warms the points round it so the part being sung lights up.
function addSongPoint(g, snd, level, slope, t, kind = CHIRP) {
  const n = ++g.n,
    raw = [(snd.spread || 0) * 2.2 + slope, Math.log2(Math.max(50, snd.hz)), level],
    q = { n, raw, hz: snd.hz, born: t, heat: 1, links: [], boxed: -9, kind };
  const here = songAt(g, q),
    near = [];
  for (const o of g.pts) {
    const d = dist3(here, songAt(g, o));
    if (d < 0.17) o.heat = Math.max(o.heat, 0.75 * (1 - d / 0.17));
    // not the last few moments: those are joined up already by the path of the song
    if (t - o.born > 0.1) near.push([d, o]);
  }
  near.sort((a, b) => a[0] - b[0]);
  for (let i = 0; i < Math.min(5, near.length); i++) if (i < 2 || near[i][0] < (kind === BUZZ ? 0.5 : 0.3)) q.links.push(near[i][1]);
  // now and then a strand right through the shape, which is what makes it a web and not a thread
  if (near.length > 8 && hash(n * 3.3) < 0.16) q.links.push(near[Math.floor(hash(n * 8.7) * near.length)][1]);
  const last = g.pts[g.pts.length - 1];
  if (last && t - last.born < 0.6) q.links.push(last);
  g.pts.push(q);
  if (g.pts.length > SONG_MAX) drop(g.pts.shift());
  return q;
}

export function stepSong(s, P, a, snd, t) {
  if (!hears(P)) {
    s.song = null;
    s.ear = null;
    return;
  }
  const ear = hearKind(s, P, a, snd, t);
  let g = s.song;
  if (!g || t < g.t) g = s.song = { pts: [], n: 0, t, tick: -9, pitch: snd.pitch, lo: [0, 11, 0], hi: [0.5, 13, 1], mid: [0.5, 0.5, 0.5] };
  const dt = Math.min(0.5, t - g.t);
  g.t = t;
  // which way the pitch is moving
  const slope = clamp((snd.pitch - g.pitch) * 1.4, -0.4, 0.4);
  g.pitch += (snd.pitch - g.pitch) * Math.min(1, dt * 9);
  if (t - g.tick > 1 / 45) {
    g.tick = t;
    const bed = s.bf && s.bf.length === a.f.length ? s.bf : (g.zero ||= new Float32Array(a.f.length));
    if (ear.open && ear.kind === BUZZ) {
      // a rough sound is lots of pitches at once: a handful of points all over it, knitted into a dense ball
      for (let i = 0; i < 8; i++) {
        const k = g.n + i * 0.37,
          b = ear.loud[Math.floor(hash(k * 1.9) * ear.loud.length)];
        const v = a.f[b] / 255;
        if (v - bed[b] < 0.05) continue;
        addSongPoint(
          g,
          { hz: b * a.binHz, spread: 0.3 + 0.12 * hash(k * 5.1) },
          clamp((v - bed[b]) * P.gain) * (0.55 + 0.45 * hash(k * 7.7)),
          0,
          t,
          BUZZ,
        );
      }
    } else if (ear.open)
      for (const pk of peaksOf(a, snd, bed, Math.min(2, P.voices | 0), P.gain))
        if (pk.level > P.thr && pk.db > ear.gate) addSongPoint(g, { ...pk, spread: snd.spread }, pk.level, slope, t, ear.kind);
  }
  const stay = Math.max(0.5, P.stay);
  g.pts = g.pts.filter(q => {
    q.heat *= Math.exp(-dt * 1.5);
    if (!q.gone && t - q.born > stay) drop(q);
    return !q.gone;
  });
  if (!g.pts.length) return;
  // the shape always fills its space: each direction runs from the lowest to the highest heard lately, bar the odd
  // stray, and eases there so the shape swells rather than jumps
  const k = Math.min(1, dt * 2.5),
    lim = [0.08, 0.35, 0.25];
  for (let i = 0; i < 3; i++) {
    const v = g.pts.map(q => q.raw[i]).sort((x, y) => x - y),
      a0 = v[Math.floor((v.length - 1) * 0.05)],
      a1 = v[Math.floor((v.length - 1) * 0.95)],
      m = (a0 + a1) / 2,
      h = Math.max(lim[i], a1 - a0) / 2;
    g.lo[i] += (m - h - g.lo[i]) * k;
    g.hi[i] += (m + h - g.hi[i]) * k;
    // where most of it is, leaning towards the part being sung
    let sum = 0,
      ws = 0;
    for (const q of g.pts) {
      const w = 0.3 + q.heat;
      sum += w * clamp((q.raw[i] - g.lo[i]) / (g.hi[i] - g.lo[i]), -0.2, 1.2);
      ws += w;
    }
    g.mid[i] += (sum / ws - g.mid[i]) * k;
  }
}

// The point a new target marks: the one this sound has just made, or a new one if it has none.
function songPointFor(s, P, snd, level, t) {
  const g = s.song || (s.song = { pts: [], n: 0, t, tick: t, pitch: snd.pitch, lo: [0, 11, 0], hi: [0.5, 13, 1], mid: [0.5, 0.5, 0.5] });
  let best = null,
    bd = 0.06;
  for (let i = g.pts.length - 1; i >= 0 && t - g.pts[i].born < 0.08; i--) {
    const d = Math.abs(Math.log2(g.pts[i].hz / snd.hz));
    if (d < bd) {
      bd = d;
      best = g.pts[i];
    }
  }
  best = best || addSongPoint(g, snd, level, 0, t, s.ear?.kind);
  best.boxed = t;
  return best;
}

// A sound like one heard before boxes that one again too, with the seconds since it was sung.
function echoBoxes(s, P, sp, t) {
  const g = s.song,
    want = sp.kind === TICK || sp.kind === BUZZ ? 0 : P.echo | 0;
  if (!want) return;
  const here = songAt(g, sp.pt);
  g.pts
    .filter(q => t - q.born > 0.4 && t - q.boxed > 1)
    .map(q => [dist3(here, songAt(g, q)), q])
    .filter(([d]) => d < 0.3)
    .sort((a, b) => a[0] - b[0])
    .slice(0, want)
    .forEach(([, q], i) => {
      q.boxed = t;
      q.heat = Math.max(q.heat, 0.8);
      s.spots.push({ ...sp, pt: q, from: null, gap: Math.min(9.99, t - q.born), heard: -9, r: sp.r * 0.85, seed: sp.seed + 0.1 * (i + 1) });
    });
}

// Where a point is in the world, before the camera.
function songWorld(s, q, asp, P) {
  const n = songAt(s.song, q),
    w = clamp(asp, 0.62, 1.35),
    j = k => (hash(q.n * k) - 0.5) * 0.05;
  // the middle of the song stays in the middle of the frame
  const m = s.song.mid;
  return [(n[0] - m[0]) * 0.56 * w + j(1.31), (m[1] - n[1]) * 0.6 + j(2.77), (m[2] - n[2]) * 0.62 * P.depth3d + j(4.19)];
}

const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
// The web itself: strands dim and cool where the song has been, bright and warm where it is now.
function drawSong(ctx, H, s, P, cam, t) {
  const g = s.song;
  if (!g?.pts.length || !(P.song > 0)) return;
  const stay = Math.max(0.5, P.stay),
    N = 9,
    // near, middle and far strands are kept apart: near ones are thicker and brighter, which is what makes it read as solid
    D = 4,
    // and by what sang them: a buzz in the web's own colour, a trill in the singing colour, single notes pale
    T = 3,
    lines = Array.from({ length: N * D * T }, () => []),
    web = hexRGB(P.webcol),
    warm = hexRGB(P.knotcol),
    tints = [web, mix(web, warm, 0.75), mix(web, [0.72, 0.72, 0.78], 0.7)];
  for (const q of g.pts) {
    const w = songWorld(s, q, cam.asp, P);
    q.v = cam.at(w[0], w[1], w[2]);
    // full for most of its life, then gone
    q.a = clamp((1 - (t - q.born) / stay) * 2.2);
  }
  for (const q of g.pts)
    for (const o of q.links) {
      if (o.gone) continue;
      const h = Math.max(q.heat, o.heat) * 0.6 + Math.min(q.heat, o.heat) * 0.4,
        e = Math.min(q.a, o.a) * (0.2 + 0.8 * h);
      if (e <= 0.02) continue;
      const near = cam.flat ? 0.6 : clamp(((q.v[2] + o.v[2]) / 2 / (cam.zoom || 1) - 0.76) / 0.6);
      const tint = !P.kindcol || q.kind === BUZZ ? 0 : q.kind === TRILL ? 1 : 2;
      lines[(Math.min(N - 1, Math.floor(e * N)) * D + Math.min(D - 1, Math.floor(near * D))) * T + tint].push(q.v, o.v);
    }
  ctx.globalCompositeOperation = 'lighter';
  const css = (k, al, cool) => {
    const c = k < 0.6 ? mix(cool, warm, k / 0.6) : mix(warm, [1, 0.94, 0.96], (k - 0.6) / 0.4);
    return `rgba(${c.map(v => Math.round(v * 255)).join(',')},${al})`;
  };
  lines.forEach((L, i) => {
    if (!L.length) return;
    const b = Math.floor(i / T),
      k = (Math.floor(b / D) + 0.5) / N,
      near = (b % D) / (D - 1);
    ctx.lineWidth = Math.max(0.75, H / 1500) * (1 + k * 0.5) * (0.7 + near * 1.3);
    ctx.strokeStyle = css(k, clamp((0.24 + 0.5 * k) * P.song * (0.4 + near * 1.6)), tints[i % T]);
    ctx.beginPath();
    for (let j = 0; j < L.length; j += 2) {
      ctx.moveTo(L[j][0], L[j][1]);
      ctx.lineTo(L[j + 1][0], L[j + 1][1]);
    }
    ctx.stroke();
  });
  // the knots of a buzz or a trill glow where its strands meet
  if (P.kindcol)
    for (const q of g.pts) {
      if (q.kind !== BUZZ && q.kind !== TRILL) continue;
      const r = Math.max(0.8, H * 0.0016 * q.v[2]);
      ctx.fillStyle = rgba(P.knotcol, clamp((0.25 + 0.75 * q.heat) * q.a * Math.min(1, P.song * 2)));
      ctx.fillRect(q.v[0] - r, q.v[1] - r, r * 2, r * 2);
    }
  ctx.globalCompositeOperation = 'source-over';
}

// Faint straight lines running right through the space the song is in, so you can see it turn.
function drawRoom(ctx, H, cam, P) {
  const al = clamp(P.space3d) * 0.3;
  if (al <= 0 || cam.flat) return;
  ctx.lineWidth = Math.max(0.75, H / 1800);
  ctx.strokeStyle = `rgba(190,196,214,${al})`;
  ctx.beginPath();
  for (let i = 0; i < 21; i++) {
    const ax = i % 3,
      p = [0, 1, 2].map(k => (hash(i * 4.7 + k * 9.1) - 0.5) * 1.5),
      a = p.slice(),
      b = p.slice();
    a[ax] = -1.3;
    b[ax] = 1.3;
    const u = cam.at(...a),
      v = cam.at(...b);
    ctx.moveTo(u[0], u[1]);
    ctx.lineTo(v[0], v[1]);
  }
  ctx.stroke();
}

// The jump from the last note to this one: a white-hot beam, thick where the song now is and thin where it was.
function drawBeam(ctx, H, s, sp, v, cam, P) {
  const life = 0.26;
  if (!sp.from || sp.from.gone || sp.age > life || hash(Math.floor(sp.seed) * 9.13) > P.rays * (0.35 + sp.amp * 0.6)) return;
  const w = songWorld(s, sp.from, cam.asp, P),
    u = cam.at(w[0], w[1], w[2]),
    dx = v[0] - u[0],
    dy = v[1] - u[1],
    d = Math.hypot(dx, dy);
  if (d < H * 0.03) return;
  const k = 1 - sp.age / life,
    // the tail catches up with the head
    q = 1 - k,
    x0 = u[0] + dx * q * 0.7,
    y0 = u[1] + dy * q * 0.7,
    r = Math.max(1, H * 0.013 * v[2] * (0.4 + 0.6 * k)),
    nx = (-dy / d) * r,
    ny = (dx / d) * r,
    g = ctx.createLinearGradient(x0, y0, v[0], v[1]);
  g.addColorStop(0, rgba(P.knotcol, 0));
  g.addColorStop(0.45, rgba(P.knotcol, 0.35 * k));
  g.addColorStop(0.8, `rgba(255,248,244,${0.95 * k})`);
  g.addColorStop(1, `rgba(255,255,255,${k})`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(v[0] + nx, v[1] + ny);
  ctx.lineTo(v[0] - nx, v[1] - ny);
  ctx.fill();
}

// White hot when the sound lands, then red, orange, violet and blue as it cools.
const COOL = [
  [0, [255, 255, 255]],
  [0.05, [255, 250, 248]],
  [0.13, [255, 58, 44]],
  [0.36, [255, 122, 46]],
  [0.58, [238, 160, 84]],
  [0.74, [158, 92, 246]],
  [1, [74, 150, 255]],
];
// each kind of sound cools its own way: ticks to amber, whistles to violet then cyan, trills to green then teal
const COOL_KIND = {
  [TICK]: [
    [0, [255, 255, 255]],
    [0.08, [255, 240, 170]],
    [0.3, [255, 190, 60]],
    [0.65, [255, 130, 40]],
    [1, [150, 96, 60]],
  ],
  [WHISTLE]: [
    [0, [255, 255, 255]],
    [0.1, [250, 220, 255]],
    [0.25, [226, 76, 255]],
    [0.5, [170, 120, 255]],
    [0.72, [64, 210, 255]],
    [1, [40, 140, 190]],
  ],
  [TRILL]: [
    [0, [255, 255, 255]],
    [0.12, [255, 250, 205]],
    [0.26, [200, 255, 170]],
    [0.45, [45, 255, 120]],
    [0.75, [30, 214, 150]],
    [1, [44, 140, 160]],
  ],
};
function coolColour(k, kind) {
  const C = COOL_KIND[kind] || COOL;
  let i = 1;
  while (i < C.length - 1 && k > C[i][0]) i++;
  const [k0, c0] = C[i - 1],
    [k1, c1] = C[i],
    m = clamp((k - k0) / (k1 - k0));
  return (
    '#' +
    mix(c0, c1, m)
      .map(v => Math.round(v).toString(16).padStart(2, '0'))
      .join('')
  );
}

// ---------------------------------------------------------------- what to write on a target
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteOf = hz => {
  if (!(hz > 16)) return '';
  const m = Math.round(69 + 12 * Math.log2(hz / 440));
  return NOTES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
};
export const fmtHz = hz => (hz >= 1000 ? (hz / 1000).toFixed(hz >= 10000 ? 1 : 2) + ' kHz' : Math.round(hz) + ' Hz');
const hexId = n => '0x' + ((Math.imul(Math.floor(n), 2654435761) >>> 16) & 0xffff).toString(16).toUpperCase().padStart(4, '0');
const font = px => `${Math.round(px)}px ui-monospace,Menlo,Consolas,monospace`;

// Low notes warm, high notes cool: orange, magenta, violet, blue, mint. The stops sit close together in the middle,
// where most song falls, so neighbouring notes come out clearly different colours rather than shades of one pink.
const RAMP = [
  [0.2, [255, 122, 47]],
  [0.42, [255, 63, 180]],
  [0.58, [154, 107, 255]],
  [0.72, [90, 168, 255]],
  [0.86, [98, 255, 208]],
];
function noteColour(p) {
  let i = 1;
  while (i < RAMP.length - 1 && p > RAMP[i][0]) i++;
  const [p0, c0] = RAMP[i - 1],
    [p1, c1] = RAMP[i],
    k = clamp((p - p0) / (p1 - p0));
  return (
    '#' +
    c0
      .map((v, j) =>
        Math.round(v + (c1[j] - v) * k)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
const colourOf = (sp, P) =>
  P.agecol
    ? coolColour(sp.age / sp.life, P.kindcol ? sp.kind : undefined)
    : P.pcolor
      ? noteColour((P.burstcol ? sp.bp : sp.pitch) ?? 0.5)
      : P.color;
// fades in over a few hundredths of a second, holds, then eases out
const fadeOf = sp => {
  const k = clamp(1 - sp.age / sp.life);
  return Math.min(1, sp.age / 0.04 + 0.2) * k * k * (3 - 2 * k) ** 0.5;
};

// ---------------------------------------------------------------- the camera
// Flat: a target sits where it landed. In 3D the targets are a cloud seen by a camera that slowly circles it and
// tips up and down, so one near the front swings across the frame while one at the back barely moves, and the cloud
// is tall and thin one moment and spread wide the next. Pitch still sets height: turning changes where a note sits
// sideways, never how high. World units are fractions of the frame height, centred on the middle of the frame.
function cameraFor(W, H, P, t, jump = null) {
  const asp = W / H;
  const song = inSong(P) && jump;
  if (!(P.turn3d > 0)) return { flat: true, asp, at: (X, Y) => [W / 2 + X * H, H / 2 + Y * H, 1] };
  const yaw = t * P.turn3d * 0.6 + Math.sin(t * 0.23) * 0.35 + (jump ? jump.yaw : 0),
    tilt = Math.sin(t * 0.17) * 0.22 + (jump ? jump.tilt : 0),
    // round the song's own shape the camera also leans over and moves in and out, as it does in the clip
    roll = song ? jump.roll || 0 : 0,
    zoom = song ? jump.zoom || 1 : 1,
    cr = Math.cos(roll) * zoom,
    sr = Math.sin(roll) * zoom,
    cy0 = Math.cos(yaw),
    sy0 = Math.sin(yaw),
    ct = Math.cos(tilt),
    st = Math.sin(tilt),
    // closer in, so near and far differ more
    cam = song ? 1.25 : 1.7;
  return {
    flat: false,
    asp,
    zoom,
    at: (X, Y, Z) => {
      const x1 = X * cy0 + Z * sy0,
        z1 = -X * sy0 + Z * cy0,
        y2 = Y * ct - z1 * st,
        z2 = Y * st + z1 * ct,
        k = cam / Math.max(0.3, cam + z2);
      return [W / 2 + (x1 * cr - y2 * sr) * k * H, H / 2 + (x1 * sr + y2 * cr) * k * H, k * zoom];
    },
  };
}
// where a target is in the world: older ones drift back, away from the front of the space
const worldOf = (sp, cam, P, s) =>
  sp.pt && s?.song
    ? songWorld(s, sp.pt, cam.asp, P)
    : [(sp.x - 0.5) * cam.asp, sp.y - 0.5, cam.flat ? 0 : sp.z * 0.5 * P.depth3d + (P.back3d || 0) * 0.9 * clamp(sp.age / sp.life)];

// ---------------------------------------------------------------- the picture as a web
// Machine vision's view of the picture: the points along its edges, the way a tracker finds the corners and outline
// of what it sees. A small copy of the picture is read back and the strongest edge in each little patch kept, so the
// points gather along the subject's outline and its markings while a plain sky or a soft background gives none. Each
// patch keeps its point from frame to frame, eased, so the web holds still on a still subject and follows a moving
// one. Depth makes the subject a rounded shape: the middle of the cloud of points comes forward, its edge goes back,
// so it reads as a solid thing when the camera turns round it. Points are { id, x, y (0..1, down), z (-1..1, near
// is negative), w (edge strength 0..1), a (fade 0..1) }.
const FROWS = 112,
  FCELL = 4;
function stepFeatures(s, c, P) {
  const pic = c.ins[0];
  if (!pic?.tex || !(P.web > 0 || (P.land | 0) === 1)) {
    s.feat = null;
    s.featList = null;
    return;
  }
  const gh = FROWS,
    gw = Math.max(24, Math.round((FROWS * c.out.w) / c.out.h)),
    hold = s.fhold || (s.fhold = {}),
    px = c.eng.readSmallLater(pic, gw, gh, hold, c.t),
    feat = s.feat || (s.feat = new Map());
  if (hold.fresh) {
    const n = gw * gh,
      L = s.fL?.length === n ? s.fL : (s.fL = new Float32Array(n));
    for (let i = 0; i < n; i++) L[i] = (px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114) / 255;
    // the strongest edge in each patch (Sobel), and how strong edges in this picture run, to judge them by
    const cw = Math.floor(gw / FCELL),
      ch = Math.floor(gh / FCELL),
      best = [];
    for (let cy = 0; cy < ch; cy++)
      for (let cx = 0; cx < cw; cx++) {
        let e = 0,
          bi = -1;
        for (let y = cy * FCELL; y < cy * FCELL + FCELL; y++) {
          if (y < 1 || y >= gh - 1) continue;
          for (let x = cx * FCELL; x < cx * FCELL + FCELL; x++) {
            if (x < 1 || x >= gw - 1) continue;
            const i = y * gw + x,
              gx = L[i - gw + 1] + 2 * L[i + 1] + L[i + gw + 1] - L[i - gw - 1] - 2 * L[i - 1] - L[i + gw - 1],
              gy = L[i + gw - 1] + 2 * L[i + gw] + L[i + gw + 1] - L[i - gw - 1] - 2 * L[i - gw] - L[i - gw + 1],
              m = gx * gx + gy * gy;
            if (m > e) {
              e = m;
              bi = i;
            }
          }
        }
        if (bi >= 0) best.push([Math.sqrt(e), bi, cy * cw + cx]);
      }
    const sorted = best.map(b => b[0]).sort((a, b) => a - b),
      ref = Math.max(0.12, sorted[Math.floor(sorted.length * 0.92)] || 0),
      keep = best.filter(b => b[0] > Math.max(0.08, ref * 0.32));
    // the middle of the subject, and how far its points reach, for its depth
    let mx = 0,
      my = 0,
      ws = 0;
    for (const [e, i] of keep) {
      mx += (i % gw) * e;
      my += Math.floor(i / gw) * e;
      ws += e;
    }
    mx /= ws || 1;
    my /= ws || 1;
    let reach = 1;
    for (const [, i] of keep) reach = Math.max(reach, Math.hypot((i % gw) - mx, Math.floor(i / gw) - my));
    const seen = new Set();
    for (const [e, i, id] of keep) {
      const gx = i % gw,
        gy = Math.floor(i / gw),
        d = Math.hypot(gx - mx, gy - my) / reach,
        x = (gx + 0.5) / gw,
        y = 1 - (gy + 0.5) / gh,
        z = clamp(0.5 - 1.1 * (1 - d * d) + (hash(id * 1.37) - 0.5) * 0.35, -1, 1),
        w = clamp(e / (ref * 1.2));
      seen.add(id);
      const q = feat.get(id);
      if (q) {
        q.x += (x - q.x) * 0.6;
        q.y += (y - q.y) * 0.6;
        q.z += (z - q.z) * 0.3;
        q.w = w;
        q.on = true;
      } else feat.set(id, { id, x, y, z, w, a: 0, on: true, cx: id % cw, cy: Math.floor(id / cw) });
    }
    for (const q of feat.values()) if (!seen.has(q.id)) q.on = false;
  }
  for (const [id, q] of feat) {
    q.a += ((q.on ? 1 : 0) - q.a) * 0.25;
    if (!q.on && q.a < 0.04) feat.delete(id);
  }
  s.featList = [...feat.values()];
}

// The point of the picture a new sound lands on: any edge point, the strong ones likelier, kept near the sound before
// it when a burst keeps together, and higher up for a higher note as far as Pitch sets height says.
function pickFeature(s, P, n, prev, cl, snd) {
  const pts = s.featList;
  if (!pts || pts.length < 6) return null;
  const yP = 0.12 + 0.76 * (1 - snd.pitch),
    near = cl > 0 && prev ? 0.05 + 0.3 * (1 - cl) : P.jump < 1 && prev ? 0.08 + 0.9 * P.jump : 0;
  let best = null,
    bw = -1;
  for (const q of pts) {
    if (q.a < 0.5) continue;
    let w = (0.2 + q.w) * hash(n * 11.31 + q.id * 0.377);
    if (P.pitchy > 0) w *= Math.exp(-(((q.y - yP) / 0.32) ** 2) * P.pitchy);
    if (near) w *= Math.exp(-((Math.hypot(q.x - prev.x, q.y - prev.y) / near) ** 2));
    if (w > bw) {
      bw = w;
      best = q;
    }
  }
  return best;
}

// ---------------------------------------------------------------- boxes round what is bright in the picture
// Blob tracking on the picture itself, played by the sound: a box wraps each bright thing exactly, follows it, and keeps
// its number as it moves. How many show is up to the sound: a bang brings them all out, and they thin out as it dies.
const onBright = P => (P.land | 0) === 3;
const webBehind = P => inSong(P) || (onBright(P) && P.song > 0);
// whether the node has to work out what kind of sound it is hearing
const hears = P => inSong(P) || (onBright(P) && (P.song > 0 || (P.agecol && P.kindcol)));
const BROWS = 216;

// The separate bright patches in a small picture (w x h, brightness 0..1, bottom row first), biggest first, each
// { x0, y0, x1, y1 (0..1, down), n }. A patch has to stand out from what is round it, so a glowing sky is not one, but
// the sparks in it are. want is how bright counts, 0..1.
export function brightPatches(L, w, h, want) {
  const n = w * h,
    sum = new Float64Array((w + 1) * (h + 1)),
    on = new Uint8Array(n),
    r = Math.max(4, Math.round(h / 9)),
    floor = 0.2 + 0.6 * want,
    clear = 0.08 + 0.24 * want;
  for (let y = 0; y < h; y++)
    for (let x = 0, row = 0; x < w; x++) {
      row += L[y * w + x];
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
    }
  for (let y = 0; y < h; y++) {
    const a = Math.max(0, y - r),
      b = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const v = L[y * w + x];
      if (v < floor) continue;
      const c = Math.max(0, x - r),
        d = Math.min(w, x + r + 1),
        mean = (sum[b * (w + 1) + d] - sum[a * (w + 1) + d] - sum[b * (w + 1) + c] + sum[a * (w + 1) + c]) / ((b - a) * (d - c));
      if (v - mean > clear) on[y * w + x] = 1;
    }
  }
  // join up what touches, or is only a dark dot or two apart
  const out = [],
    stack = [];
  for (let i = 0; i < n; i++) {
    if (on[i] !== 1) continue;
    let x0 = w,
      y0 = h,
      x1 = 0,
      y1 = 0,
      count = 0;
    on[i] = 2;
    stack.push(i);
    while (stack.length) {
      const j = stack.pop(),
        x = j % w,
        y = (j - x) / w;
      count++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (let yy = Math.max(0, y - 2); yy <= Math.min(h - 1, y + 2); yy++)
        for (let xx = Math.max(0, x - 2); xx <= Math.min(w - 1, x + 2); xx++) {
          const k = yy * w + xx;
          if (on[k] === 1) {
            on[k] = 2;
            stack.push(k);
          }
        }
    }
    // a single dot is grain, and something as big as the frame is the light, not a thing in it
    if (count < 2 || (x1 - x0) * (y1 - y0) > n * 0.5) continue;
    out.push({ x0: (x0 - 1) / w, x1: (x1 + 2) / w, y0: 1 - (y1 + 2) / h, y1: 1 - (y0 - 1) / h, n: count });
  }
  return out.sort((p, q) => q.n - p.n);
}

export function stepBright(s, c, P, snd, t) {
  const pic = c.ins[0];
  if (!onBright(P) || !pic?.tex) {
    s.bright = null;
    return;
  }
  let b = s.bright;
  if (!b || t < b.t) b = s.bright = { t, list: [], n: 0, hit: 0, pk: 0.15, hold: b?.hold || {} };
  const dt = Math.min(0.2, t - b.t);
  b.t = t;
  // the bang: up at once, dying away over a second or so, judged against the loudest lately
  const lev = Math.max(0, snd.loud - P.thr * 0.4) * P.gain;
  b.pk = Math.max(lev, b.pk - dt * 0.04, 0.08);
  const now = clamp((lev / b.pk) ** 1.4);
  b.fresh = now > b.hit + 0.25;
  if (b.fresh) b.hitAt = t;
  b.hit = Math.max(now, b.hit - dt / Math.max(0.2, P.linger));
  const gh = BROWS,
    gw = Math.max(48, Math.round((BROWS * c.out.w) / c.out.h)),
    px = c.eng.readSmallLater(pic, gw, gh, b.hold, t);
  if (b.hold.fresh) {
    const L = b.L?.length === gw * gh ? b.L : (b.L = new Float32Array(gw * gh));
    for (let i = 0; i < L.length; i++) {
      const R = px[i * 4],
        G = px[i * 4 + 1],
        B = px[i * 4 + 2];
      // half how light it is, half its strongest colour, so a red spark counts as much as a white one
      L[i] = (0.15 * R + 0.29 * G + 0.06 * B + 0.5 * Math.max(R, G, B)) / 255;
    }
    const found = brightPatches(L, gw, gh, P.bright).slice(0, P.max | 0),
      used = new Set();
    for (const q of b.list) q.on = false;
    for (const f of found) {
      const cx = (f.x0 + f.x1) / 2,
        cy = (f.y0 + f.y1) / 2;
      let best = null,
        bd = 0.07 + 0.3 * Math.max(f.x1 - f.x0, f.y1 - f.y0);
      for (const q of b.list) {
        if (used.has(q)) continue;
        const d = Math.hypot((q.x0 + q.x1) / 2 - cx, (q.y0 + q.y1) / 2 - cy);
        if (d < bd) {
          bd = d;
          best = q;
        }
      }
      if (!best) b.list.push((best = { id: ++b.n, x0: f.x0, x1: f.x1, y0: f.y0, y1: f.y1, a: 0, born: t }));
      used.add(best);
      best.on = true;
      best.to = f;
      best.size = f.n;
    }
  }
  // the biggest come out first, and the quieter it gets the fewer stay
  const live = b.list.filter(q => q.on).sort((p, q) => q.size - p.size),
    show = Math.ceil(live.length * (1 - P.hear + P.hear * b.hit));
  const rank = new Map(live.map((q, i) => [q, i]));
  const k = Math.min(1, dt * 22);
  for (const q of b.list) {
    for (const e of ['x0', 'x1', 'y0', 'y1']) q[e] += (q.to[e] - q[e]) * k;
    const want = q.on && rank.get(q) < show ? 1 : 0;
    if (want && q.a < 0.05) {
      q.lit = t;
      q.kind = s.ear?.kind;
    }
    q.a += (want - q.a) * Math.min(1, dt * (want ? 30 : 24));
  }
  b.list = b.list.filter(q => q.on || q.a > 0.03);
}

// Curved lines from each box to the next couple, bowed one way then the other. pts: { id, cx, cy, a, hex }.
function drawArcs(ctx, H, P, pts) {
  if (!(P.arcs > 0) || pts.length < 2) return;
  ctx.lineWidth = Math.max(0.8, (P.line * H) / 2600);
  pts.forEach((u, i) => {
    for (let j = 1; j <= 2; j++) {
      const v = pts[(i + j) % pts.length],
        dx = v.cx - u.cx,
        dy = v.cy - u.cy,
        bow = (hash(u.id * 3.7 + v.id) > 0.5 ? 1 : -1) * (0.3 + 0.25 * hash(u.id * 1.3 + j));
      if (v === u || hash(u.id * 5.9 + j * 2.3) > P.arcs) continue;
      ctx.strokeStyle = rgba(u.hex, 0.55 * Math.min(u.a, v.a));
      ctx.beginPath();
      ctx.moveTo(u.cx, u.cy);
      ctx.bezierCurveTo(
        u.cx + dx * 0.2 - dy * bow,
        u.cy + dy * 0.2 + dx * bow,
        u.cx + dx * 0.8 - dy * bow,
        u.cy + dy * 0.8 + dx * bow,
        v.cx,
        v.cy,
      );
      ctx.stroke();
    }
  });
}

function drawBright(ctx, W, H, s, P, t, snd) {
  const b = s.bright;
  if (!b) return;
  const grow = 0.7 + P.size,
    fs = Math.max(8, P.txt * H * 0.6),
    at = b.list
      .filter(q => q.a > 0.03)
      .map(q => {
        const cx = ((q.x0 + q.x1) / 2) * W,
          cy = ((q.y0 + q.y1) / 2) * H,
          hw = Math.max(((q.x1 - q.x0) / 2) * W * grow, H * 0.007),
          hh = Math.max(((q.y1 - q.y0) / 2) * H * grow, H * 0.007),
          age = clamp((t - (q.lit ?? q.born)) / Math.max(0.2, P.linger));
        const hex = P.agecol ? coolColour(age, P.kindcol ? q.kind : undefined) : P.pcolor ? noteColour(1 - cy / H) : P.color;
        return { q, cx, cy, hex, box: [cx - hw, cy - hh, cx + hw, cy + hh], age };
      })
      .sort((u, v) => u.q.id - v.q.id);
  drawArcs(
    ctx,
    H,
    P,
    at.map(o => ({ id: o.q.id, cx: o.cx, cy: o.cy, a: o.q.a, hex: o.hex })),
  );
  const bare = { ...P, label: 0 },
    lab = P.label | 0,
    // positions are written on a frame 1080 wide, whatever size it is drawn
    px = 1080 / W;
  for (const o of at) {
    const [x0, y0] = o.box;
    // a new one, and all of them on a bang, are drawn a touch heavier for a moment
    if ((P.boxes | 0) > 0)
      drawTarget(
        ctx,
        W,
        H,
        { ...bare, line: P.line * (1 + 0.8 * clamp(1 - (t - (b.hitAt ?? -9)) / 0.15)) },
        { seed: o.q.id },
        o.box,
        o.hex,
        o.q.a,
      );
    if (!lab) continue;
    const txt =
      lab === 6
        ? `${Math.max(0, Math.round(x0 * px))}.${Math.max(0, Math.round(y0 * px))}`
        : lab === 5
          ? (t - (o.q.lit ?? o.q.born)).toFixed(2)
          : lab === 3
            ? String(o.q.id)
            : lab === 4
              ? `${Math.round(snd?.db ?? -100)} dB`
              : `${fmtHz(snd?.hz || 0)} ${noteOf(snd?.hz || 0)}`;
    ctx.font = font(fs);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'right';
    ctx.fillStyle = rgba(o.hex, 0.95 * o.q.a);
    const tw = ctx.measureText(txt).width;
    ctx.fillText(txt, Math.max(tw + 2, x0 + fs * 0.1), Math.max(fs, y0 - fs * 0.3));
    ctx.textAlign = 'left';
  }
}

// Where the boxes are, as a small picture, so the footage can be shown at full strength inside them and dimmed outside.
function boxMask(c, s, W, H, P) {
  const cv = s.mcv || (s.mcv = document.createElement('canvas')),
    on = s.bright && P.inside > 0,
    w = on ? Math.round(W / 2) : 2,
    h = on ? Math.round(H / 2) : 2;
  if (!on && s.mtex && s.moff) return s.mtex;
  s.moff = !on;
  if (cv.width !== w || cv.height !== h) {
    cv.width = w;
    cv.height = h;
  }
  const ctx = cv.getContext('2d');
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  if (on) {
    ctx.globalCompositeOperation = 'lighten';
    const grow = 0.7 + P.size;
    for (const q of s.bright.list) {
      const v = Math.round(255 * clamp(q.a)),
        hw = Math.max(((q.x1 - q.x0) / 2) * w * grow, h * 0.007),
        hh = Math.max(((q.y1 - q.y0) / 2) * h * grow, h * 0.007);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(((q.x0 + q.x1) / 2) * w - hw, ((q.y0 + q.y1) / 2) * h - hh, hw * 2, hh * 2);
    }
  }
  return (s.mtex = c.eng.upload(s.mtex, cv));
}

// The web: each point strung to its nearest few, the strands in one colour and the knots where they meet in another,
// all adding up so the thick of the subject glows; and a few long pale lines right across the frame between points
// far apart, the way a tracker's guide lines run off past the picture.
function drawWeb(ctx, W, H, s, P, cam, t) {
  const pts = s.featList;
  if (!pts?.length || !(P.web > 0)) return;
  const zk = 0.5 * P.depth3d,
    v = pts.map(q => cam.at((q.x - 0.5) * cam.asp, q.y - 0.5, cam.flat ? 0 : q.z * zk)),
    byCell = new Map();
  pts.forEach((q, i) => byCell.set(q.cy * 10000 + q.cx, i));
  const lw = Math.max(1, H / 1400),
    al = clamp(0.3 * P.web);
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineWidth = lw;
  ctx.strokeStyle = rgba(P.webcol, al);
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const q = pts[i],
      cand = [];
    for (let dy = -3; dy <= 3; dy++)
      for (let dx = -3; dx <= 3; dx++) {
        if (dy < 0 || (dy === 0 && dx <= 0)) continue;
        const j = byCell.get((q.cy + dy) * 10000 + q.cx + dx);
        if (j !== undefined) cand.push([dx * dx + dy * dy, j]);
      }
    cand.sort((a, b) => a[0] - b[0]);
    for (let k = 0; k < Math.min(3, cand.length); k++) {
      const j = cand[k][1];
      if (Math.min(q.a, pts[j].a) < 0.3) continue;
      ctx.moveTo(v[i][0], v[i][1]);
      ctx.lineTo(v[j][0], v[j][1]);
    }
    // one longer strand through the body from some of the points, so the web criss-crosses rather than tiles
    if (hash(q.id * 3.17) < 0.35) {
      const j = Math.floor(hash(q.id * 7.9 + Math.floor(t / 4)) * pts.length);
      if (j !== i && Math.hypot(pts[j].x - q.x, pts[j].y - q.y) < 0.28 && pts[j].a > 0.3) {
        ctx.moveTo(v[i][0], v[i][1]);
        ctx.lineTo(v[j][0], v[j][1]);
      }
    }
  }
  ctx.stroke();
  // the knots
  ctx.fillStyle = rgba(P.knotcol, clamp(0.85 * P.web));
  const kr = Math.max(1, H * 0.0016);
  for (let i = 0; i < pts.length; i++) {
    if (pts[i].a < 0.3 || pts[i].w < 0.45) continue;
    const r = kr * (0.6 + pts[i].w) * clamp(v[i][2], 0.5, 1.5);
    ctx.fillRect(v[i][0] - r, v[i][1] - r, r * 2, r * 2);
  }
  // long pale guide lines between points far apart, run on past both ends; a new set every few seconds
  const nl = Math.round(24 * (P.chords || 0));
  if (nl > 0 && pts.length > 8) {
    const ep = Math.floor(t / 5);
    ctx.lineWidth = Math.max(1, H / 1800);
    ctx.strokeStyle = `rgba(200,205,220,${0.16 * P.web})`;
    ctx.beginPath();
    for (let k = 0; k < nl; k++) {
      const i = Math.floor(hash(k * 5.71 + ep * 1.3) * pts.length),
        j = Math.floor(hash(k * 9.13 + ep * 2.7) * pts.length);
      if (i === j) continue;
      const [ax, ay] = v[i],
        [bx, by] = v[j],
        dx = bx - ax,
        dy = by - ay,
        d = Math.hypot(dx, dy);
      if (d < H * 0.15) continue;
      const e = (H * 1.5) / d;
      ctx.moveTo(ax - dx * e, ay - dy * e);
      ctx.lineTo(bx + dx * e, by + dy * e);
    }
    ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
}

// ---------------------------------------------------------------- drawing
// The bright spot itself: a soft glow and a few dots, the part Plexus lines and Wire lattice lock onto.
function drawSpot(ctx, H, cam, sp, X, Y, Z, v, hex, P) {
  const fade = fadeOf(sp);
  let lit = fade;
  if (!cam.flat) {
    // further away is smaller and dimmer, which is most of what makes the turning read as depth
    const near = clamp(v[2], 0.6, 1.4);
    lit = fade * clamp(0.35 + (0.65 * (near - 0.6)) / 0.5, 0.35, 1.2);
  }
  const blob = (P.boxes | 0) === 5,
    onWeb = P.web > 0 && sp.fid != null,
    R0 = sp.r * 0.16 * H * v[2] * (blob ? 0.55 : 1) * (onWeb ? 0.35 : 1);
  const g = ctx.createRadialGradient(v[0], v[1], 0, v[0], v[1], R0 * 1.6);
  // with boxes round them the spots are the small bright middle of a target; bare, they are the light that Plexus
  // lines and Wire lattice lock onto, and keep the size and glow they always had
  const mv = (P.boxes | 0) > 0 || (P.label | 0) > 0;
  g.addColorStop(0, rgba(hex, (mv ? 0.32 : 0.55) * sp.amp * lit));
  g.addColorStop(1, rgba(hex, 0));
  ctx.fillStyle = g;
  ctx.fillRect(v[0] - R0 * 1.6, v[1] - R0 * 1.6, R0 * 3.2, R0 * 3.2);
  ctx.fillStyle = rgba(hex, clamp(0.95 * sp.amp * lit));
  const R = sp.r * 0.16,
    // dots in scale with the spot, so a small one is a small star rather than a blob
    dotK = mv ? clamp(sp.r / 0.45, 0.25, 1.4) : 1;
  for (let i = 0; i < P.dots; i++) {
    const a = hash(sp.seed * 13.1 + i * 3.7) * Math.PI * 2;
    let px, py, pr;
    if (cam.flat) {
      const d = Math.sqrt(hash(sp.seed * 7.3 + i * 5.9)) * R0 * 0.75;
      px = v[0] + Math.cos(a) * d;
      py = v[1] + Math.sin(a) * d * 0.8;
      pr = Math.max(1, H * 0.006 * dotK * (0.6 + hash(sp.seed + i) * 1.2));
    } else {
      // a point in a ball round the spot, so a cluster turns with the camera
      const u = hash(sp.seed * 2.3 + i * 7.1) * 2 - 1,
        d = Math.cbrt(hash(sp.seed * 7.3 + i * 5.9)) * R * 0.75,
        w = Math.sqrt(1 - u * u),
        q = cam.at(X + Math.cos(a) * w * d, Y + u * d * 0.8, Z + Math.sin(a) * w * d);
      px = q[0];
      py = q[1];
      pr = Math.max(1, H * 0.006 * dotK * (0.6 + hash(sp.seed + i) * 1.2) * q[2]);
    }
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  }
}

// A bright streak shot out of a loud new sound, gone in a third of a second: a white-hot line that fades along its
// length. Only some sounds get one (Streaks sets how many), the loud ones first.
function drawStreak(ctx, H, o, P) {
  const { sp, v } = o,
    life = 0.35;
  if (sp.age > life || hash(sp.seed * 9.13) > P.rays * (0.4 + sp.amp * 0.6)) return;
  const k = 1 - sp.age / life,
    // mostly up or down, leaning one way or the other, like the clip
    ang = -Math.PI / 2 + (hash(sp.seed * 3.77) - 0.5) * 1.3 + (hash(sp.seed * 1.9) > 0.5 ? Math.PI : 0),
    len = H * (0.08 + 0.2 * hash(sp.seed * 6.1)) * (0.4 + 0.6 * k),
    x1 = v[0] + Math.cos(ang) * len,
    y1 = v[1] + Math.sin(ang) * len,
    g = ctx.createLinearGradient(v[0], v[1], x1, y1);
  g.addColorStop(0, `rgba(255,255,255,${0.95 * k})`);
  g.addColorStop(0.35, `rgba(255,250,240,${0.6 * k})`);
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.strokeStyle = g;
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1.5, H * 0.0045 * (0.5 + 0.5 * k));
  ctx.beginPath();
  ctx.moveTo(v[0], v[1]);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.lineCap = 'butt';
}

// The box round a target, in one of Machine vision's styles, and the writing beside it. Returns nothing; draws in
// place. [x0,y0,x1,y1] is the box on screen.
function drawTarget(ctx, W, H, P, sp, box, hex, a, cubeEdges) {
  const lw = Math.max(1, (P.line * H) / 1080),
    fs = Math.max(9, P.txt * H),
    [x0, y0, x1, y1] = box,
    w = x1 - x0,
    h = y1 - y0,
    cx = (x0 + x1) / 2,
    cy = (y0 + y1) / 2,
    style = P.boxes | 0;
  ctx.lineWidth = lw;
  ctx.strokeStyle = rgba(hex, 0.9 * a);
  ctx.fillStyle = rgba(hex, 0.9 * a);
  ctx.beginPath();
  if (cubeEdges) {
    for (const [p, q] of cubeEdges) {
      ctx.moveTo(p[0], p[1]);
      ctx.lineTo(q[0], q[1]);
    }
  } else if (style === 1 || style === 4) ctx.rect(x0, y0, w, h);
  else if (style === 5) {
    // Blob tracking: a crisp hairline round the sound, on whole pixels so it stays sharp, a small cross on its
    // middle and a tick at each corner, and its number written plainly on top
    const X0 = Math.round(x0) + 0.5,
      Y0 = Math.round(y0) + 0.5,
      X1 = Math.round(x1) + 0.5,
      Y1 = Math.round(y1) + 0.5,
      r = Math.max(2, Math.min(w, h) * (sp.pt ? 0.1 : 0.16)),
      tk = Math.max(2, lw * 2.5);
    ctx.rect(X0, Y0, X1 - X0, Y1 - Y0);
    ctx.moveTo(cx - r, cy);
    ctx.lineTo(cx + r, cy);
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx, cy + r);
    ctx.stroke();
    ctx.beginPath();
    for (const [px, py] of [
      [X0, Y0],
      [X1, Y0],
      [X0, Y1],
      [X1, Y1],
    ])
      ctx.fillRect(px - tk / 2, py - tk / 2, tk, tk);
  }
  if (!cubeEdges && (style === 2 || style === 3)) {
    const k = Math.min(w, h) * 0.3;
    for (const [px, py, sx, sy] of [
      [x0, y0, 1, 1],
      [x1, y0, -1, 1],
      [x0, y1, 1, -1],
      [x1, y1, -1, -1],
    ]) {
      ctx.moveTo(px + sx * k, py);
      ctx.lineTo(px, py);
      ctx.lineTo(px, py + sy * k);
    }
  }
  if (style === 3) {
    // crosshair: hairlines out from the box, a small cross in the middle
    const r = Math.min(w, h) * 0.12;
    ctx.moveTo(x0 - w * 0.5, cy);
    ctx.lineTo(x0, cy);
    ctx.moveTo(x1, cy);
    ctx.lineTo(x1 + w * 0.5, cy);
    ctx.moveTo(cx, y0 - h * 0.5);
    ctx.lineTo(cx, y0);
    ctx.moveTo(cx, y1);
    ctx.lineTo(cx, y1 + h * 0.5);
    ctx.moveTo(cx - r, cy);
    ctx.lineTo(cx + r, cy);
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx, cy + r);
  }
  ctx.stroke();
  // what it heard
  const id = hexId(sp.seed),
    pitch = `${fmtHz(sp.hz)} ${noteOf(sp.hz)}`.trim(),
    db = `${Math.round(sp.db)} dB`;
  const lab = P.label | 0;
  if (style === 5 && lab > 0) {
    const num = String(Math.floor(sp.seed)),
      secs = (sp.gap || 0).toFixed(2),
      rest = lab === 1 ? `${pitch}  ${db}` : lab === 2 ? pitch : lab === 4 ? db : '',
      tf = sp.pt ? Math.max(8, fs * clamp(w / (0.075 * H), 0.4, 1.5)) : fs * 0.9;
    ctx.font = sp.pt ? `${Math.round(tf)}px Verdana,"DejaVu Sans",sans-serif` : font(tf);
    ctx.textBaseline = 'alphabetic';
    const ty = Math.max(tf, y0 - tf * 0.35),
      first = lab === 5 ? secs : num;
    ctx.fillStyle = rgba(hex, 0.95 * a);
    ctx.fillText(first, x0, ty);
    if (rest) {
      ctx.fillStyle = rgba(hex, 0.6 * a);
      ctx.fillText(rest, x0 + ctx.measureText(first + '  ').width, ty);
    }
    return;
  }
  if (lab === 5) {
    // the number sits on the box's top edge, the way the bird-song clip does it
    const txt = (sp.gap || 0).toFixed(2);
    ctx.font = font(fs);
    ctx.textBaseline = 'alphabetic';
    if (style === 1) {
      const tf = fs * 0.92,
        tw = ctx.measureText(txt).width + tf * 0.7,
        th = tf * 1.35;
      ctx.font = font(tf);
      ctx.fillStyle = rgba(hex, 0.92 * a);
      ctx.fillRect(x0 - lw / 2, y0 - th, tw, th);
      ctx.fillStyle = `rgba(0,0,0,${0.9 * a})`;
      ctx.textBaseline = 'top';
      ctx.fillText(txt, x0 + tf * 0.35, y0 - th + tf * 0.2);
    } else {
      ctx.fillStyle = rgba(hex, 0.92 * a);
      ctx.fillText(txt, x0, Math.max(fs, y0 - fs * 0.25));
    }
    return;
  }
  const tab = style === 1 && lab > 0;
  let lines = lab === 1 ? [id, pitch, db] : lab === 2 ? [pitch] : lab === 3 ? [id] : lab === 4 ? [db] : [];
  ctx.font = font(fs);
  ctx.textBaseline = 'top';
  if (tab) {
    // a solid tab sitting on the box's top edge with the number in it, dark on light, the way Machine vision does it
    const tf = fs * 0.92,
      txt = lab === 4 ? db : lab === 2 ? pitch : id;
    ctx.font = font(tf);
    const tw = ctx.measureText(txt).width + tf * 0.7,
      th = tf * 1.35;
    ctx.fillStyle = rgba(hex, 0.92 * a);
    ctx.fillRect(x0 - lw / 2, y0 - th, tw, th);
    ctx.fillStyle = `rgba(0,0,0,${0.9 * a})`;
    ctx.fillText(txt, x0 + tf * 0.35, y0 - th + tf * 0.2);
    ctx.font = font(fs);
    lines = lab === 1 ? [pitch, db] : [];
  }
  if (!lines.length) return;
  // beside the box, on whichever side has room
  const tw = Math.max(...lines.map(s => ctx.measureText(s).width)),
    right = x1 + fs * 0.5 + tw < W - fs,
    tx = right ? x1 + fs * 0.5 : x0 - fs * 0.5 - tw;
  ctx.fillStyle = rgba(hex, 0.85 * a);
  lines.forEach((s, i) => ctx.fillText(s, tx, Math.max(2, y0 + i * fs * 1.2)));
}

// The space the targets live in when they turn in 3D: a wire box, a floor grid and a pitch scale up one edge.
function drawSpace(ctx, H, cam, P, lo, hi, hex) {
  const al = clamp(P.space3d) * 0.55;
  if (al <= 0) return;
  const hx = cam.asp / 2,
    z0 = -0.5 * P.depth3d - 0.06,
    z1 = 0.5 * P.depth3d + (P.back3d || 0) * 0.9 + 0.06,
    y0 = -0.5,
    y1 = 0.5,
    lw = Math.max(1, (P.line * H) / 1600),
    line = (a, b) => {
      const p = cam.at(...a),
        q = cam.at(...b);
      ctx.moveTo(p[0], p[1]);
      ctx.lineTo(q[0], q[1]);
    };
  ctx.lineWidth = lw;
  // floor grid
  ctx.strokeStyle = rgba(hex, al * 0.45);
  ctx.beginPath();
  for (let i = 0; i <= 8; i++) {
    const x = -hx + (2 * hx * i) / 8,
      z = z0 + ((z1 - z0) * i) / 8;
    line([x, y1, z0], [x, y1, z1]);
    line([-hx, y1, z], [hx, y1, z]);
  }
  ctx.stroke();
  // the box
  ctx.strokeStyle = rgba(hex, al);
  ctx.beginPath();
  for (const z of [z0, z1]) {
    line([-hx, y0, z], [hx, y0, z]);
    line([hx, y0, z], [hx, y1, z]);
    line([hx, y1, z], [-hx, y1, z]);
    line([-hx, y1, z], [-hx, y0, z]);
  }
  for (const [x, y] of [
    [-hx, y0],
    [hx, y0],
    [hx, y1],
    [-hx, y1],
  ])
    line([x, y, z0], [x, y, z1]);
  ctx.stroke();
  // pitch scale up the front left edge: where a note of that pitch lands when Pitch sets height is all the way up
  const fs = Math.max(9, P.txt * H * 0.9);
  ctx.font = font(fs);
  ctx.textBaseline = 'middle';
  ctx.fillStyle = rgba(hex, Math.min(1, al * 1.6));
  ctx.beginPath();
  for (let i = 0; i <= 4; i++) {
    const p = i / 4,
      y = 0.12 + 0.76 * (1 - p) - 0.5,
      a = cam.at(-hx, y, z0),
      b = cam.at(-hx + 0.03, y, z0);
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.fillText(fmtHz(lo + (hi - lo) * p), b[0] + fs * 0.3, b[1]);
  }
  ctx.stroke();
}

const ROUTES = {
  bird: 'DEMO BIRD SONG',
  beat: 'DEMO BEAT',
  mic: 'MICROPHONE',
  file: 'VIDEO SOUNDTRACK',
  browser: 'VIDEO SOUND',
  song: 'AUDIO FILE',
};
// Why nothing is being heard, in words. Shown in the middle of the frame, readout or not.
export const WHY = {
  micoff: 'Microphone is off. Tap Enable microphone.',
  suspended: 'The phone has paused the sound. Tap anywhere to carry on.',
  novideo: 'No video loaded. Load one with sound into Footage.',
  nosong: 'No audio file yet. Tap Load an audio file.',
  songtap: 'Tap the screen to hear your audio file.',
  songpaused: 'Your audio file is paused.',
  reading: 'Reading the video’s soundtrack…',
  paused: 'The video is paused.',
  tap: 'Tap Use the video’s sound to listen to it.',
  silent: 'Hearing only silence from this video. It may have no sound: try Microphone.',
  quiet: 'Listening… nothing loud enough yet. Turn up Sensitivity, or lower Ignore sounds quieter than.',
  nopic: 'Plug a picture or video into Sound spots, and it boxes what is bright in it.',
};

// The readout along the bottom: the spectrum inside the pitch range, a marker on the pitch it hears, a level meter
// with the Sound needed mark on it, and a line saying where the sound comes from.
function drawHud(ctx, W, H, P, a, snd, s, route, hex) {
  const fs = Math.max(9, P.txt * H),
    pad = fs * 1.2,
    hh = Math.max(fs * 4.5, H * 0.1),
    x0 = pad,
    x1 = W - pad - fs * 2.2,
    yb = H - pad,
    yt = yb - hh + fs * 1.6,
    lw = Math.max(1, (P.line * H) / 1600);
  ctx.lineWidth = lw;
  ctx.strokeStyle = rgba(hex, 0.35);
  ctx.beginPath();
  ctx.moveTo(x0, yb + lw);
  ctx.lineTo(x1, yb + lw);
  ctx.stroke();
  // spectrum bars
  const bars = Math.max(24, Math.min(96, Math.round((x1 - x0) / (fs * 0.7)))),
    bw = (x1 - x0) / bars,
    span = snd.i1 - snd.i0 + 1;
  ctx.fillStyle = rgba(hex, 0.5);
  for (let b = 0; b < bars; b++) {
    const i = snd.i0 + Math.floor((b / bars) * span),
      j = Math.max(i + 1, snd.i0 + Math.floor(((b + 1) / bars) * span));
    let v = 0;
    for (let k = i; k < j && k < a.f.length; k++) v = Math.max(v, a.f[k]);
    const bh = (v / 255) * (yb - yt);
    if (bh > 0.5) ctx.fillRect(x0 + b * bw + bw * 0.15, yb - bh, bw * 0.7, bh);
  }
  // the pitch it hears, while it hears one
  if (s.level > P.thr * 0.6) {
    const px = x0 + snd.pitch * (x1 - x0);
    ctx.fillStyle = rgba(hex, 0.95);
    ctx.beginPath();
    ctx.moveTo(px, yt - fs * 0.15);
    ctx.lineTo(px - fs * 0.4, yt - fs * 0.75);
    ctx.lineTo(px + fs * 0.4, yt - fs * 0.75);
    ctx.fill();
  }
  // level meter on the right, with the Sound needed mark
  const mx = W - pad - fs * 1.2,
    mh = yb - yt;
  ctx.strokeStyle = rgba(hex, 0.5);
  ctx.strokeRect(mx, yt, fs * 0.8, mh);
  ctx.fillStyle = rgba(hex, 0.85);
  const lv = clamp(s.level || 0);
  ctx.fillRect(mx, yb - lv * mh, fs * 0.8, lv * mh);
  ctx.fillRect(mx - fs * 0.25, yb - clamp(P.thr) * mh - lw / 2, fs * 1.3, lw);
  // what and where from
  ctx.font = font(fs);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = rgba(hex, 0.8);
  const n = s.spots.length;
  ctx.fillText(
    `SOUND · ${ROUTES[route] || '—'} · ${fmtHz(P.lo)}–${fmtHz(Math.max(P.hi, P.lo + 500))} · ${n} TARGET${n === 1 ? '' : 'S'}`,
    x0,
    yt - fs * 0.9,
  );
}

export function drawSpots(ctx, W, H, s, P, t = 0, a = null, snd = null, route = 'demo', why = '') {
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, W, H);
  const cam = cameraFor(W, H, P, t, s.cam),
    lo = P.lo,
    hi = Math.max(P.hi, P.lo + 500),
    mv = (P.boxes | 0) > 0 || (P.label | 0) > 0;
  if (inSong(P)) {
    drawRoom(ctx, H, cam, P);
    drawSong(ctx, H, s, P, cam, t);
  } else if (onBright(P)) drawSong(ctx, H, s, P, cam, t);
  else if (!cam.flat) drawSpace(ctx, H, cam, P, lo, hi, P.color);
  drawWeb(ctx, W, H, s, P, cam, t);
  drawBright(ctx, W, H, s, P, t, snd);
  // far targets first, so the near ones land on top
  const placed = s.spots
    .map(sp => {
      const [X, Y, Z] = worldOf(sp, cam, P, s);
      return { sp, X, Y, Z, v: cam.at(X, Y, Z), hex: colourOf(sp, P) };
    })
    .sort((p, q) => p.v[2] - q.v[2]);
  // lines between targets: in the order they were heard, or each to its nearest two
  const lk = P.links | 0;
  if (lk > 0 && placed.length > 1) {
    ctx.lineWidth = Math.max(1, (P.line * H) / 1350);
    const seg = (p, q) => {
      const al = 0.55 * Math.min(fadeOf(p.sp), fadeOf(q.sp));
      if (al <= 0.01) return;
      ctx.strokeStyle = rgba(p.hex, al);
      ctx.beginPath();
      ctx.moveTo(p.v[0], p.v[1]);
      ctx.lineTo(q.v[0], q.v[1]);
      ctx.stroke();
    };
    if (lk === 1) {
      const byTime = [...placed].sort((p, q) => p.sp.seed - q.sp.seed);
      for (let i = 1; i < byTime.length; i++) seg(byTime[i - 1], byTime[i]);
    } else {
      const done = new Set();
      for (const p of placed) {
        const near = placed
          .filter(q => q !== p)
          .map(q => [q, Math.hypot(q.v[0] - p.v[0], q.v[1] - p.v[1])])
          .sort((u, w) => u[1] - w[1])
          .slice(0, 2);
        for (const [q] of near) {
          const key = Math.min(p.sp.seed, q.sp.seed) + ':' + Math.max(p.sp.seed, q.sp.seed);
          if (done.has(key)) continue;
          done.add(key);
          seg(p, q);
        }
      }
    }
  }
  drawArcs(
    ctx,
    H,
    P,
    placed
      .map(o => ({
        id: o.sp.seed,
        cx: o.v[0],
        cy: o.v[1],
        a: o.sp.pt ? clamp((1 - o.sp.age / o.sp.life) * 1.9) : clamp(fadeOf(o.sp) * 1.15),
        hex: o.hex,
      }))
      .sort((u, v) => u.id - v.id),
  );
  ctx.globalCompositeOperation = 'lighter';
  // a box marks the sound by itself: the spot of light is only for when there is no box
  if (!(P.boxes | 0)) for (const o of placed) drawSpot(ctx, H, cam, o.sp, o.X, o.Y, o.Z, o.v, o.hex, P);
  if (P.rays > 0)
    for (const o of placed) {
      if (o.sp.pt) drawBeam(ctx, H, s, o.sp, o.v, cam, P);
      else drawStreak(ctx, H, o, P);
    }
  ctx.globalCompositeOperation = 'source-over';
  if (mv)
    for (const o of placed) {
      const { sp, X, Y, Z, v, hex } = o,
        a = (sp.pt ? clamp((1 - sp.age / sp.life) * 1.9) : clamp(fadeOf(sp) * 1.15)) * (cam.flat ? 1 : clamp(0.45 + 0.55 * v[2], 0.45, 1)),
        // in the shape of the song a box lands big and draws in as it cools
        half = Math.max(0.012, sp.r * 0.16 * 0.95) * (sp.pt ? 1.15 - 0.75 * clamp(sp.age / sp.life) : 1);
      let box, edges;
      if (!cam.flat && P.cubes && (P.boxes | 0) > 0 && (P.boxes | 0) !== 5) {
        // a wire cube round the target, turning with the camera
        const c = [];
        for (const dx of [-1, 1])
          for (const dy of [-1, 1]) for (const dz of [-1, 1]) c.push(cam.at(X + dx * half, Y + dy * half, Z + dz * half));
        edges = [
          [0, 1],
          [2, 3],
          [4, 5],
          [6, 7],
          [0, 2],
          [1, 3],
          [4, 6],
          [5, 7],
          [0, 4],
          [1, 5],
          [2, 6],
          [3, 7],
        ].map(([i, j]) => [c[i], c[j]]);
        box = [Math.min(...c.map(p => p[0])), Math.min(...c.map(p => p[1])), Math.max(...c.map(p => p[0])), Math.max(...c.map(p => p[1]))];
      } else if ((P.boxes | 0) === 5 && !sp.pt) {
        // the box is the sound's own shape, the way a blob's box is the blob's: wider the longer it has lasted,
        // taller the more spread out it is in pitch
        const r = half * H * v[2],
          lasted = Math.max(0, sp.heard - sp.born),
          hw = r * (0.6 + clamp(lasted * 1.6, 0, 1.4)),
          hh = r * (0.55 + clamp((sp.spread || 0) * 8, 0, 1.2));
        box = [v[0] - hw, v[1] - hh, v[0] + hw, v[1] + hh];
      } else {
        const r = half * H * v[2];
        box = [v[0] - r, v[1] - r, v[0] + r, v[1] + r];
      }
      drawTarget(ctx, W, H, P, sp, box, hex, a, edges);
    }
  if (P.hud && a && snd) drawHud(ctx, W, H, P, a, snd, s, route, P.color);
  if (why && WHY[why]) {
    const fs = Math.max(10, P.txt * H * 1.3);
    ctx.font = font(fs);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = rgba(P.color, 0.75);
    ctx.fillText(WHY[why], W / 2, H / 2, W - fs * 2);
    ctx.textAlign = 'left';
  }
}

// The camera's jumps: a loud sound, a second or more after the last jump, can throw the camera to a new angle round
// the targets, swung there fast rather than cut, so it reads as a whip round the space.
export function stepCamera(s, P, t) {
  const cam = s.cam || (s.cam = { yaw: 0, tilt: 0, ty: 0, tt: 0, at: -9, n: 0 }),
    dt = cam.last === undefined || t < cam.last ? 0 : Math.min(0.5, t - cam.last);
  cam.last = t;
  if (t < cam.at) cam.at = -9;
  // round the song it glides, and only moves off when the bird starts up again after a breath, or holds a loud whistle
  const h = inSong(P) ? s.ear : null,
    back = h && h.open && cam.rest > 0.35,
    due = h ? (back || h.kind === WHISTLE) && t - cam.at > 2.2 : t - cam.at > 1.1;
  if (h) cam.rest = h.open ? 0 : h.quiet;
  if (P.cut3d > 0 && P.turn3d > 0 && s.loudSpawn > P.thr * 1.4 && due) {
    cam.n++;
    if (hash(cam.n * 7.7 + 0.3) < P.cut3d) {
      cam.at = t;
      const d = (0.6 + 0.9 * hash(cam.n * 3.1)) * (hash(cam.n * 5.3) > 0.5 ? 1 : -1);
      cam.ty += d;
      cam.tt = (hash(cam.n * 2.2) - 0.5) * 0.7;
      cam.tr = (hash(cam.n * 4.9) - 0.5) * 1.3;
      cam.tz = 0.85 + 0.45 * hash(cam.n * 6.7);
    }
  }
  const k = Math.min(1, dt * (h ? 5 : 12));
  cam.yaw += (cam.ty - cam.yaw) * k;
  cam.tilt += (cam.tt - cam.tilt) * k;
  cam.roll = (cam.roll || 0) + ((cam.tr || 0) - (cam.roll || 0)) * k;
  cam.zoom = (cam.zoom || 1) + ((cam.tz || 1) - (cam.zoom || 1)) * k;
}

// The settings this node had before the sound made its own web, for the Quick looks that still work that way.
const FLAT = {
  arcs: 0,
  busy: 1,
  follow: 0.7,
  song: 0,
  echo: 0,
  size: 0.4,
  linger: 1.4,
  max: 10,
  agecol: false,
  kindcol: false,
  calm: 0,
  label: 1,
  links: 1,
  line: 1.2,
  hud: true,
  txt: 0.012,
  glow: 0.35,
  rays: 0,
  turn3d: 0,
  cut3d: 0,
  depth3d: 0.6,
  back3d: 0.5,
  space3d: 0.5,
  cubes: true,
  webcol: '#6d52ff',
  knotcol: '#ff4f8b',
};

add({
  type: 'soundspots',
  label: 'Sound spots',
  cat: 'gen',
  inputs: 1,
  optionalInput: true,
  inputNames: ['picture (optional)'],
  micSrc: 2,
  desc: 'Turns sound into a 3D shape with tracking boxes on it. Every moment of the sound becomes a point placed by how it sounds (higher notes higher up, louder ones nearer), joined to the points that sound most like it, so a bird’s song builds its own glowing web. A box jumps onto each new note, flashes white, then cools to red, orange and blue, with the seconds since that sound was last heard. Set Sound from to your microphone or your video’s sound. For boxes on a picture, plug one in and choose On the picture under Boxes sit, or Round what is bright to wrap a box round every light, spark or flame and let the bangs bring them out. The Fireworks video and Bird song video quick looks set it up like each clip, and every difference between them is its own setting on the Style tab. For plain spots to feed Plexus lines or Wire lattice 3D, use the Just the spots quick look.',
  actions: [
    { id: 'mic', label: 'Enable microphone' },
    { id: 'footsound', label: 'Use the video’s sound (Media node)' },
    { id: 'loadsong', label: 'Load an audio file…' },
  ],
  frags: {
    main: `uniform sampler2D uOv;
uniform sampler2D uBox;
void main(){
  vec3 c=vec3(0.); if(uHas.x>.5) c=T0(vUv)*mix(p_dim,p_inside,texture(uBox,vUv).r);
  vec4 ov=texture(uOv,vUv);
  // a soft glow round the spots, lines and writing
  vec3 glo=vec3(0.); float r=.0035*p_glow;
  for(int i=0;i<8;i++){ float a=float(i)*.785398; vec4 q=texture(uOv,vUv+vec2(cos(a)/uAspect,sin(a))*r); glo+=q.rgb*q.a; }
  c=c*(1.-ov.a)+ov.rgb*ov.a+glo/8.*p_glow*.9;
  fragColor=vec4(c,1.);
}`,
  },
  // a Quick look changes how it looks, never what it listens to
  keepOnPreset: ['src', 'gain'],
  presets: [
    { n: 'Bird song video', p: {} },
    {
      // blob tracking on the footage, played by its sound: plug in a video with bright things in it
      n: 'Fireworks video',
      p: {
        ...FLAT,
        land: 3,
        lo: 200,
        hi: 8000,
        size: 0.4,
        max: 45,
        arcs: 0.6,
        linger: 1.4,
        label: 6,
        line: 1.6,
        txt: 0.016,
        hud: false,
        glow: 0.15,
        dim: 0.4,
      },
    },
    { n: 'Voice or music in 3D', p: { lo: 200, hi: 6000, busy: 1.2, stay: 6, webcol: '#1f8bff', knotcol: '#5cffd1' } },
    { n: 'White on black', p: { agecol: false, color: '#ffffff', webcol: '#8a8f9c', knotcol: '#ffffff' } },
    { n: 'Sound tracker', p: { ...FLAT, land: 0, song: 0 } },
    {
      n: 'Sound radar 3D',
      p: { ...FLAT, land: 0, turn3d: 0.45, depth3d: 0.9, back3d: 0.6, space3d: 0.6, pcolor: true, max: 16, linger: 2.2 },
    },
    {
      // the targets land on what a picture plugged in shows, drawn as a glowing web
      n: 'On the picture',
      p: { ...FLAT, land: 1, web: 1, hud: false, label: 5, links: 2, pcolor: true, burstcol: true, cluster: 0.7, turn3d: 0.3, max: 26 },
    },
    {
      n: 'Just the spots',
      p: { ...FLAT, land: 0, web: 0, boxes: 0, label: 0, links: 0, hud: false, follow: 0, glow: 0, back3d: 0, space3d: 0 },
    },
  ],
  params: [
    G('Listen'),
    S('src', 'Sound from', ['Demo bird song', 'Demo beat', 'Microphone', 'The video’s own sound', 'My audio file'], 0),
    R('gain', 'Sensitivity', 0.2, 6, 1.5),
    R('thr', 'Ignore sounds quieter than', 0.02, 0.8, 0.12),
    W(R('calm', 'Ignore the background', 0, 1, 0.7), P => hears(P)),
    R('lo', 'Lowest pitch', 200, 8000, 1500, 50, ' Hz'),
    R('hi', 'Highest pitch', 1000, 16000, 9000, 50, ' Hz'),
    R('voices', 'Sounds followed at once', 1, 6, 3, 1),
    // each way the bird clip and the fireworks clip differ, one setting apiece, so they can be mixed
    G('Style'),
    S(
      'land',
      'Boxes sit',
      ['By pitch', 'On the picture plugged in', 'On the web the sound makes', 'Round what is bright in the picture'],
      2,
    ),
    W(R('song', 'Glowing web made by the sound', 0, 2, 0.6), P => (P.land | 0) >= 2),
    W(B('kindcol', 'Each kind of sound has its own colour', true), P => P.agecol && (P.land | 0) >= 2),
    R('arcs', 'Curved lines between boxes', 0, 1, 0),
    S(
      'label',
      'Number on each box',
      [
        'None',
        'Number, pitch and loudness',
        'Pitch (Hz and note)',
        'Number',
        'Loudness (dB)',
        'Seconds since that sound',
        'Where it is in the picture',
      ],
      5,
    ),
    R('dim', 'Show picture behind', 0, 1, 0),
    W(R('inside', 'Picture inside the boxes', 0, 2, 1.25), { land: 3 }),
    W(R('bright', 'How bright counts', 0, 1, 0.45), { land: 3 }),
    W(R('hear', 'Loud sounds bring boxes out', 0, 1, 0.45), { land: 3 }),
    G('Boxes'),
    S(
      'boxes',
      'Box style',
      ['None', 'Outline with label tab', 'Corner brackets', 'Crosshair and brackets', 'Thin outline', 'Blob tracking'],
      5,
    ),
    R('size', 'Box size', 0.1, 3, 0.3),
    W(R('busy', 'How often a box appears', 0.2, 3, 2), P => !onBright(P)),
    R('linger', 'Boxes stay for', 0.2, 4, 2, 0.05, ' s'),
    R('max', 'Most boxes at once', 1, 60, 30, 1),
    W(R('echo', 'Box earlier sounds like it too', 0, 6, 2, 1), { land: 2 }),
    W(R('follow', 'Follow a held note', 0, 1, 0.2), P => !onBright(P)),
    W(R('pitchy', 'Pitch sets height', 0, 1, 0.8), P => (P.land | 0) < 2),
    W(R('jump', 'Jump sideways', 0, 1, 1), P => (P.land | 0) < 2),
    W(R('cluster', 'A burst keeps together', 0, 1, 0), P => (P.land | 0) < 2),
    W(R('dots', 'Dots per spot', 1, 14, 7, 1), { boxes: 0 }),
    G('Colour'),
    B('agecol', 'Flash white, cool to red then blue', true),
    W(B('pcolor', 'Colour follows pitch', false), { agecol: false }),
    W(B('burstcol', 'A burst shares one colour', false), P => !P.agecol && P.pcolor),
    W(C('color', 'Box colour', '#ffffff'), P => !P.agecol && !P.pcolor),
    R('glow', 'Glow', 0, 2, 0.5),
    G('Web made by the sound'),
    W(R('stay', 'Web stays for', 1, 20, 8, 0.5, ' s'), P => webBehind(P)),
    W(C('webcol', 'Web colour', '#4a35ff'), P => webBehind(P) || P.web > 0),
    W(C('knotcol', 'Colour where it is singing', '#ff2f6e'), P => webBehind(P) || P.web > 0),
    W(R('rays', 'White beams between notes', 0, 1, 0.75), P => !onBright(P)),
    W(S('links', 'Lines between boxes', ['None', 'In the order heard', 'Each to its nearest'], 0), P => !onBright(P)),
    G('Camera'),
    W(R('turn3d', 'Turn in 3D', 0, 1, 0.3), P => !onBright(P) || P.song > 0),
    W(R('cut3d', 'Camera jumps on loud sounds', 0, 1, 0.7), P => !onBright(P) || P.song > 0),
    W(R('depth3d', '3D depth', 0, 1, 1), P => !onBright(P) || P.song > 0),
    W(R('space3d', 'Show the 3D space', 0, 1, 0.35), P => P.turn3d > 0 && !onBright(P)),
    W(R('back3d', 'Older sounds drift back', 0, 1, 0), P => (P.land | 0) < 2 && P.turn3d > 0),
    W(B('cubes', 'Boxes are cubes in 3D', false), P => P.turn3d > 0 && !onBright(P) && P.boxes > 0 && (P.boxes | 0) !== 5),
    G('Text and lines'),
    B('hud', 'Sound meter along the bottom', false),
    W(R('txt', 'Text size', 0.006, 0.04, 0.022, 0.001), P => P.label > 0 || P.hud),
    R('line', 'Line weight', 0.5, 4, 2.2, 0.1),
    G('Picture as a web'),
    R('web', 'Picture as a 3D web', 0, 1, 0),
    W(R('chords', 'Long guide lines', 0, 1, 0.5), P => P.web > 0),
  ],
  render(c) {
    const s = c.state,
      P = c.P,
      W = c.out.w,
      H = c.out.h,
      ctx = canvasFor(c);
    const kind = ['bird', 'beat', 'mic', 'foot', 'song'][P.src | 0] || 'bird';
    const a = c.app.inputs.audioFrame(kind, c.t, c.node.id),
      snd = listen(a, P.lo, Math.max(P.hi, P.lo + 500));
    stepFeatures(s, c, P);
    stepSong(s, P, a, snd, c.t);
    stepBright(s, c, P, snd, c.t);
    // round what is bright the boxes belong to the picture, and only say so when there is no picture to find them in
    if (onBright(P)) s.spots = [];
    else stepSpots(s, P, snd, c.t, a);
    stepCamera(s, P, c.t);
    // say why nothing is happening, rather than leave a black frame: what the sound source reports, or, when sound
    // is arriving, that none of it is loud enough, or that a video heard through the browser is pure silence
    const dt = s.whyT === undefined ? 0 : Math.max(0, Math.min(0.5, c.t - s.whyT));
    s.whyT = c.t;
    s.quietFor = s.spots.length || (onBright(P) && s.bright?.hit > 0.1) || !a.live ? 0 : (s.quietFor || 0) + dt;
    s.zeroFor = a.route === 'browser' && a.live && a.rms === 0 ? (s.zeroFor || 0) + dt : 0;
    const why =
      onBright(P) && !c.ins[0]?.tex
        ? 'nopic'
        : onBright(P) && P.hear < 0.01
          ? ''
          : a.why || (s.zeroFor > 3 ? 'silent' : a.route !== 'demo' && s.quietFor > 2.5 ? 'quiet' : '');
    drawSpots(ctx, W, H, s, P, c.t, a, snd, kind === 'bird' || kind === 'beat' ? kind : a.route, why);
    s.tex = c.eng.upload(s.tex, s.cv);
    c.run('main', c.out, {}, { uOv: s.tex, uBox: boxMask(c, s, W, H, P) });
  },
});
