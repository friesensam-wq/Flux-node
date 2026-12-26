// All tracking coordinates are in the source picture, bottom-up. A track owns its
// template and ID, independently of its current screen position or fragment count.
import { G, R, T, B, C, hexRGB } from '../kit.js';
import { keep, dropKept, setPorts, Tracker } from '../fields.js';
import { readSpots } from './cells-3d.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const MAX = 12;
const SAMPLE = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o;
uniform sampler2D uPic,uDepth; uniform float uHasDepth; uniform vec2 uStep;
void main(){
  vec2 e=.23*uStep;
  vec3 c=(texture(uPic,vUv+e).rgb+texture(uPic,vUv-e).rgb+
          texture(uPic,vUv+vec2(e.x,-e.y)).rgb+texture(uPic,vUv+vec2(-e.x,e.y)).rgb)*.25;
  float z=uHasDepth>.5?texture(uDepth,vUv).r:dot(c,vec3(.299,.587,.114));
  o=vec4(c,z);
}`;

// Sample over the entire box, including the border. Colour keeps equally bright
// petals distinguishable. A small penalty breaks ties in favour of predicted motion.
function sample(data, w, h, x, y, a, b, patch, write) {
  let cost = 0, k = 0, depth = 0;
  for (let j = -3; j <= 3; j++) {
    const row = clamp(Math.round(y + (j * b) / 6), 0, h - 1) * w;
    for (let i = -3; i <= 3; i++) {
      const p = (row + clamp(Math.round(x + (i * a) / 6), 0, w - 1)) * 4;
      for (let ch = 0; ch < 3; ch++, k++) {
        if (write) patch[k] += (data[p + ch] - patch[k]) * write;
        else cost += Math.abs(data[p + ch] - patch[k]);
      }
      depth += data[p + 3];
    }
  }
  return write ? depth / (49 * 255) : cost / 147;
}

export class RegionTracker {
  constructor() {
    this.tracks = [];
    this.next = 1;
  }

  step(data, w, h, t, P) {
    const key = [w, h, P.spots, P.count, P.radius].join('/');
    const reset = key !== this.key || t < this.t || t - this.t > 0.75;
    if (reset) this.tracks = [];
    const dt = reset ? 0 : clamp(t - this.t, 0, 0.15);
    this.t = t;
    this.key = key;
    const spots = readSpots(P.spots).slice(0, MAX);
    const add = (x, y, a, b) => {
      const patch = new Float32Array(147);
      const z = sample(data, w, h, x, y, a, b, patch, 1);
      this.tracks.push({ id: this.next++, x, y, a, b, a0: a, b0: b, z, patch, vx: 0, vy: 0, lost: 0, opacity: 1 });
    };
    if (reset) {
      for (const [u, v, r, s] of spots) add((u + r) * w / 2 - 0.5, (v + s) * h / 2 - 0.5, (r - u) * w, (s - v) * h);
    } else if (dt > 0) {
      for (const p of this.tracks) {
        const px = Math.round(p.x + clamp(p.vx * dt, -4, 4));
        const py = Math.round(p.y + clamp(p.vy * dt, -4, 4));
        let best = Infinity, x = p.x, y = p.y, scale = 1;
        const tryAt = (i, j, k) => {
          if (i < 0 || i >= w || j < 0 || j >= h || p.a * k < p.a0 * 0.5 || p.a * k > p.a0 * 2) return;
          const cost = sample(data, w, h, i, j, p.a * k, p.b * k, p.patch, 0)
            + 0.24 * (Math.abs(i - px) + Math.abs(j - py)) + Math.abs(1 - k) * 18;
          if (cost < best) {
            best = cost;
            x = i;
            y = j;
            scale = k;
          }
        };
        const reach = p.lost ? 10 : 6;
        for (let j = -reach; j <= reach; j += 2)
          for (let i = -reach; i <= reach; i += 2) tryAt(px + i, py + j, 1);
        const cx = x, cy = y;
        for (let j = -1; j <= 1; j++)
          for (let i = -1; i <= 1; i++)
            for (const k of [1, 0.93, 1.07]) tryAt(cx + i, cy + j, k);
        if (best > 36) {
          p.lost += dt;
          p.opacity = clamp(1 - p.lost / Math.max(P.hold, 0.001), 0, 1);
          p.vx *= 0.5;
          p.vy *= 0.5;
          continue; // never learn the occluder
        }
        const gain = 1 - Math.pow(P.smooth, dt * 30);
        p.vx += (clamp((x - p.x) / dt, -w, w) - p.vx) * 0.45;
        p.vy += (clamp((y - p.y) / dt, -h, h) - p.vy) * 0.45;
        p.x += (x - p.x) * gain;
        p.y += (y - p.y) * gain;
        p.a *= 1 + gain * (scale - 1);
        p.b *= 1 + gain * (scale - 1);
        p.lost = 0;
        p.opacity = Math.min(1, p.opacity + dt * 6);
        const z = sample(data, w, h, x, y, p.a, p.b, p.patch, 0.12);
        p.z += (z - p.z) * gain;
      }
    }
    // Hand-picked patches may come back into view. Automatic ones yield their slots.
    if (!spots.length) {
      this.tracks = this.tracks.filter(p => p.opacity > 0);
      const count = Math.min(MAX, Math.round(P.count));
      if (this.tracks.length < count && (reset || t >= this.refill)) {
        this.refill = t + 0.25;
        const luma = new Float32Array(w * h);
        for (let i = 0; i < luma.length; i++)
          luma[i] = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
        const side = Math.max(6, Math.min(w, h) * P.radius);
        const seeds = new Tracker().step(luma, w, h, count * 3, side * 0.6, dt).pts;
        for (const q of seeds) {
          if (this.tracks.length >= count) break;
          if (this.tracks.some(p => Math.hypot(p.x - q.x, p.y - q.y) < side * 0.9)) continue;
          add(q.x, q.y, side, side);
        }
      }
    }
    return this.tracks.filter(p => p.opacity > 0).map(p => ({
      id: p.id, z: p.z, opacity: p.opacity, vx: p.vx / h, vy: p.vy / h,
      u0: Math.max(0, (p.x + 0.5 - p.a / 2) / w), u1: Math.min(1, (p.x + 0.5 + p.a / 2) / w),
      v0: Math.max(0, (p.y + 0.5 - p.b / 2) / h), v1: Math.min(1, (p.y + 0.5 + p.b / 2) / h),
    }));
  }
}

const MAP = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uPic; uniform vec4 uRect[${MAX}],uTrack[${MAX}];
uniform float uN,uMode,uBoxes; uniform vec2 uRes; uniform vec3 uCol;
void main(){
  vec3 pic=texture(uPic,vUv).rgb; float mask=0.,line=0.,z=0.; vec2 flow=vec2(0.);
  for(int i=0;i<${MAX};i++){
    if(float(i)>=uN) break;
    vec4 r=uRect[i], t=uTrack[i];
    vec2 d=min(vUv-r.xy,r.zw-vUv)*uRes;
    float edge=min(d.x,d.y);
    line=max(line,(1.-smoothstep(.55,1.55,abs(edge)))*t.w);
    float a=smoothstep(-.5,.5,edge)*t.w;
    if(a>mask){mask=a; flow=t.xy; z=t.z;}
  }
  vec3 c=mix(pic,uCol,line*uBoxes);
  if(uMode>.5) c=vec3(mask);
  if(uMode>1.5) c=vec3(.5+.5*clamp(flow,vec2(-1.),vec2(1.))*mask,mask);
  if(uMode>2.5) c=vec3(mix(.5,z,mask));
  if(uMode>3.5){
    vec2 e=1.5/uRes;
    vec3 dx=texture(uPic,vUv+vec2(e.x,0.)).rgb-texture(uPic,vUv-vec2(e.x,0.)).rgb;
    vec3 dy=texture(uPic,vUv+vec2(0.,e.y)).rgb-texture(uPic,vUv-vec2(0.,e.y)).rgb;
    c=vec3(mask*clamp(.12+length(dx)+length(dy)+.4*length(flow),0.,1.));
  }
  o=vec4(c,1.);
}`;

export const REGION_TRACK = {
  type: 'regiontrack', label: 'Region tracker', cat: 'detect', noAddon: true,
  inputs: 2, inputNames: ['picture or video', 'depth map'],
  outPorts: ['picture', 'tracked mask', 'movement', 'depth', 'detail'],
  desc: 'Draw around details to follow them, or leave the pad empty for automatic tracking. Wire tracked mask to Spatial cells → mask, or use the maps on another effect. Depth comes from the depth input, otherwise from brightness.',
  params: [
    G('Follow'),
    { ...T('spots', 'Draw up to 12 regions', ''), pad: true, limit: MAX },
    R('count', 'Automatic regions', 1, MAX, 7, 1),
    R('radius', 'Automatic region size', 0.06, 0.5, 0.24),
    R('smooth', 'Smoothing', 0, 0.9, 0.28),
    R('hold', 'Hold when lost', 0, 2, 0.45, 0.05, 's'),
    B('boxes', 'Show tracked boxes', true),
    C('colour', 'Box colour', '#c6fbff'),
  ],
  dispose(s, e) { dropKept(s, e); },
  render(c) {
    const { eng: e, state: s, P, node, ins } = c;
    const aspect = ins[0] ? ins[0].w / ins[0].h : c.aspect;
    const w = clamp(Math.round(128 * aspect), 32, 128), h = clamp(Math.round(128 / aspect), 32, 128);
    const src = ins[0]?.tex || e.black;
    const media = c.app?.inputs?.media?.get(node.inputs[0]);
    const videoTime = media?.kind === 'video' ? media.el.currentTime : undefined;
    const seek = videoTime < s.videoTime - 0.05 || videoTime - s.videoTime > 0.75;
    s.videoTime = videoTime;
    const source = [node.inputs[0], node.from?.[0], node.inputs[1], node.from?.[1], w, h, P.spots].join('/');
    if (seek || source !== s.source || media !== s.media || c.t < s.time || c.t - s.time > 0.75) {
      e.freeHold(s.hold);
      s.hold = { rgba: true };
      s.tracker = new RegionTracker();
      s.source = source;
      s.media = media;
    }
    s.time = c.t;
    const tiny = keep(c, 'tiny', w, h, { eightBit: true });
    const sampled = e.pass('region:sample', SAMPLE, tiny,
      { uStep: [1 / w, 1 / h], uHasDepth: ins[1] ? 1 : 0 }, { uPic: src, uDepth: ins[1]?.tex || e.black });
    if (!sampled) return c.fail();
    const data = e.readSmallLater(tiny, w, h, s.hold, c.t);
    if (s.hold.fresh || !s.regions) s.regions = s.tracker.step(data, w, h, s.hold.stamp, P);
    const u = { uN: s.regions.length, uBoxes: +P.boxes, uCol: hexRGB(P.colour) };
    s.regions.forEach((r, i) => {
      u['uRect[' + i + ']'] = [r.u0, r.v0, r.u1, r.v1];
      u['uTrack[' + i + ']'] = [r.vx, r.vy, r.z, r.opacity];
    });
    const draw = (rt, mode) => {
      if (!e.pass('region:map', MAP, rt, { ...u, uMode: mode, uRes: [rt.w, rt.h] }, { uPic: src })) c.fail();
      return rt;
    };
    if (P.boxes) draw(c.out, 0);
    else e.copy(ins[0] || { tex: e.black }, c.out);
    const ports = [1, 2, 3, 4].map(i => c.wants(i) && draw(keep(c, 'map' + i, w * 2, h * 2, { eightBit: true }), i));
    if (ports[0]) {
      ports[0].regions = s.regions;
      ports[0].tracker = s.tracker;
    }
    setPorts(c, ports);
  },
};
