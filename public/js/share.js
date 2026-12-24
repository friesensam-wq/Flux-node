// Share links: the whole graph travels inside the link (after the #, so it never reaches a server).
// The graph is slimmed (settings left at their default are dropped), compressed and written as base64url:
//   #g=<deflate-raw>   or, in browsers without CompressionStream, #j=<plain JSON>
import { NODE_TYPES } from './nodes.js';
import { paramsOf } from './kit.js';

const MAX_BYTES = 8e6; // a link can never unpack to more than this

// The smallest form of a saved graph that loads back the same.
export function slim(json) {
  const cfg = {};
  if (json?.cfg) for (const k of ['aspect', 'height', 'finger']) if (json.cfg[k] !== undefined && json.cfg[k] !== '') cfg[k] = json.cfg[k];
  const nodes = (json?.nodes || []).map(n => {
    const def = NODE_TYPES[n.type],
      o = { id: n.id, type: n.type, x: Math.round(n.x), y: Math.round(n.y) };
    if (n.name) o.name = n.name;
    if (n.bypass) o.bypass = true;
    if (n.inputs?.some(s => s != null)) o.inputs = n.inputs;
    if (n.from) o.from = n.from;
    if (n.mods?.length) o.mods = n.mods.map(m => ({ ...m, amt: +(+m.amt).toFixed(3) }));
    if (n.fx?.length) o.fx = n.fx;
    if (n.com) o.com = n.com;
    if (n.exprs && Object.keys(n.exprs).length) o.exprs = n.exprs;
    if (n.block) o.block = { exposed: n.block.exposed, graph: slim(n.block.graph) };
    const dflt = new Map(def ? paramsOf(def, n).map(p => [p.k, p.v]) : []);
    const P = {};
    for (const [k, v] of Object.entries(n.params || {})) {
      if (dflt.has(k) && dflt.get(k) === v) continue;
      P[k] = typeof v === 'number' ? +v.toFixed(4) : v;
    }
    if (Object.keys(P).length) o.params = P;
    return o;
  });
  return { v: json?.v || 3, cfg, nodes };
}

const b64u = bytes => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64u = str => {
  str = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(str + '==='.slice((str.length + 3) % 4));
  return Uint8Array.from(bin, c => c.charCodeAt(0));
};
async function through(bytes, stream) {
  const r = new Blob([bytes]).stream().pipeThrough(stream).getReader(),
    parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await r.read();
    if (done) break;
    n += value.length;
    if (n > MAX_BYTES) {
      r.cancel().catch(() => {});
      throw new Error('That link holds more than Spectra can open.');
    }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) (out.set(p, o), (o += p.length));
  return out;
}

export async function encodeGraph(json) {
  const bytes = new TextEncoder().encode(JSON.stringify(slim(json)));
  if (typeof CompressionStream === 'function') return 'g=' + b64u(await through(bytes, new CompressionStream('deflate-raw')));
  return 'j=' + b64u(bytes);
}
export const hasShare = hash => /(?:^#|&)[gj]=[A-Za-z0-9_-]/.test(hash || '');
export async function decodeGraph(hash) {
  const m = /(?:^#|&)([gj])=([A-Za-z0-9_-]+)/.exec(hash || '');
  if (!m) return null;
  let bytes;
  try {
    bytes = unb64u(m[2]);
  } catch {
    throw new Error('That link is damaged. Ask for it again, or copy the whole link.');
  }
  if (m[1] === 'g') {
    if (typeof DecompressionStream !== 'function')
      throw new Error('This browser is too old to open Spectra links. Update it and try again.');
    try {
      bytes = await through(bytes, new DecompressionStream('deflate-raw'));
    } catch (e) {
      throw new Error(/more than/.test(e.message) ? e.message : 'That link is damaged or cut short. Copy the whole link and try again.');
    }
  }
  if (bytes.length > MAX_BYTES) throw new Error('That link holds more than Spectra can open.');
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error('That link is damaged or cut short. Copy the whole link and try again.');
  }
}
export const linkFor = frag => location.origin + location.pathname + location.search + '#' + frag;
