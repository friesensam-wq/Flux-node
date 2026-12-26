// Reads a file of data into columns: CSV and its relatives, JSON, and Excel's .xlsx. Everything happens on the device.
//   { name, n, total, cols: [{ name, type: 'number' | 'date' | 'word', v: Float64Array, min, max, words? }] }
// v holds the number, the moment (milliseconds) or the place in `words`; NaN is an empty cell.
const MOST = 200000; // rows kept; a longer file is thinned out evenly

// ---------------------------------------------------------------- one cell
const NUM = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i;
export function toNumber(s, comma = false) {
  if (typeof s === 'number') return s;
  if (typeof s === 'boolean') return s ? 1 : 0;
  let t = String(s ?? '')
    .trim()
    .replace(/[\u00a0\u202f\s']/g, '')
    .replace(/^\((.+)\)$/, '-$1')
    .replace(/\u2212/g, '-')
    .replace(/^([-+]?)(?:[$€£¥₹]|USD|EUR|GBP|CAD|AUD)/i, '$1')
    .replace(/(?:[$€£¥₹%°]|USD|EUR|GBP|CAD|AUD|°[CF])$/i, '');
  if (comma) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
  return NUM.test(t) ? +t : NaN;
}
const MONTH = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i;
export function toDate(s, dayFirst = false) {
  const t = String(s ?? '').trim();
  let m = /^(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:[.,]\d+)?)?\s*(Z|[-+]\d{2}:?\d{2})?)?$/i.exec(t);
  const make = (y, mo, d, h = 0, mi = 0, se = 0) =>
    mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && h < 25 ? Date.UTC(y, mo - 1, d, h, mi, se) : NaN;
  if (m) return make(+m[1], +m[2], +(m[3] || 1), +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]m)?)?$/i.exec(t);
  if (m) {
    const y = +m[3] < 100 ? 2000 + +m[3] - (+m[3] > 69 ? 100 : 0) : +m[3],
      h = m[4] ? (+m[4] % (m[7] ? 12 : 24)) + (/pm/i.test(m[7] || '') ? 12 : 0) : 0;
    return dayFirst ? make(y, +m[2], +m[1], h, +(m[5] || 0), +(m[6] || 0)) : make(y, +m[1], +m[2], h, +(m[5] || 0), +(m[6] || 0));
  }
  m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(t);
  if (m) return +m[1] < 25 ? Date.UTC(1970, 0, 1, +m[1], +m[2], +(m[3] || 0)) : NaN;
  if (MONTH.test(t) && /\d/.test(t) && t.length < 40) {
    const d = Date.parse(/\d{4}/.test(t) ? t : t + ' 2000');
    if (Number.isFinite(d)) return d - new Date(d).getTimezoneOffset() * 60000;
  }
  return NaN;
}

// ---------------------------------------------------------------- columns out of rows of cells
const empty = c => c === null || c === undefined || (typeof c === 'string' && /^\s*(?:-|n\/?a|nan|null|none|\?)?\s*$/i.test(c));
function column(name, cells) {
  const full = cells.filter(c => !empty(c)),
    some = full.length > 2000 ? full.filter((_, i) => i % Math.ceil(full.length / 2000) === 0) : full,
    share = f => (some.length ? some.reduce((k, c) => k + (Number.isFinite(f(c)) ? 1 : 0), 0) / some.length : 0),
    strs = some.filter(c => typeof c === 'string');
  // 1,5 for one and a half: only if the column has such numbers and none that read as thousands
  const comma = strs.some(c => /^\s*[-+]?\d{1,3}(?:\.\d{3})*,(?:\d{1,2}|\d{4,})\s*\D?$/.test(c)) && !strs.some(c => /,\d{3}\.\d/.test(c));
  let type = 'word',
    f = null;
  if (share(c => toNumber(c, comma)) >= 0.8) ((type = 'number'), (f = c => toNumber(c, comma)));
  else {
    const day = strs.some(c => +(/^\s*(\d{1,2})[-/.]\d{1,2}[-/.]/.exec(c)?.[1] || 0) > 12);
    if (share(c => toDate(c, day)) >= 0.8) ((type = 'date'), (f = c => toDate(c, day)));
  }
  const v = new Float64Array(cells.length),
    col = { name, type, v, min: Infinity, max: -Infinity };
  if (type === 'word') {
    // words in the order they turn up, except that a short list is put in order of the alphabet
    const at = new Map();
    for (const c of cells) if (!empty(c) && !at.has(String(c))) at.set(String(c), at.size);
    let words = [...at.keys()];
    if (words.length <= 40) {
      words.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      words.forEach((w, i) => at.set(w, i));
    }
    col.words = words;
    cells.forEach((c, i) => (v[i] = empty(c) ? NaN : at.get(String(c))));
  } else cells.forEach((c, i) => (v[i] = empty(c) ? NaN : f(c)));
  for (const x of v) if (Number.isFinite(x)) ((col.min = Math.min(col.min, x)), (col.max = Math.max(col.max, x)));
  if (col.min > col.max) return null; // nothing in it at all
  return col;
}
function build(name, heads, rows) {
  const total = rows.length;
  if (rows.length > MOST) {
    const k = rows.length / MOST;
    rows = Array.from({ length: MOST }, (_, i) => rows[Math.floor(i * k)]);
  }
  const seen = new Set(),
    cols = [];
  for (let c = 0; c < Math.min(heads.length, 60); c++) {
    let nm =
      String(heads[c] ?? '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60) || `Column ${c + 1}`;
    for (let k = 2, base = nm; seen.has(nm); k++) nm = `${base} ${k}`;
    seen.add(nm);
    const col = column(
      nm,
      rows.map(r => r[c]),
    );
    if (col) cols.push(col);
  }
  if (!cols.length || !rows.length) throw new Error('There is no data in that file that I can read.');
  return { name, n: rows.length, total, cols };
}
// rows of cells, the first of which may or may not say what the columns are called
function fromRows(name, rows) {
  rows = rows.filter(r => r.some(c => !empty(c)));
  if (!rows.length) throw new Error('That file is empty.');
  const filled = r => r.reduce((k, c) => k + !empty(c), 0),
    sorted = rows
      .slice(0, 400)
      .map(filled)
      .sort((a, b) => a - b),
    usual = sorted[sorted.length >> 1];
  // a title or a note above the table is not part of it
  while (rows.length > 2 && usual > 1 && filled(rows[0]) <= usual / 2) rows.shift();
  const plain = c => !empty(c) && !Number.isFinite(toNumber(c)) && !Number.isFinite(toDate(c)),
    first = rows[0],
    below = rows.slice(1, 60),
    wide = rows.reduce((k, r) => Math.max(k, r.length), 0);
  // a heading: words on top of numbers; or, where everything is words, a first row that never comes back
  const nums = first.filter((c, i) => plain(c) && below.some(r => !empty(r[i])) && !below.some(r => plain(r[i]))).length,
    years = first.length > 2 && first.slice(1).every(c => /^\s*(19|20)\d\d\s*$/.test(String(c))) && plain(first[0]),
    words = first.every(c => empty(c) || plain(c)) && below.length > 0 && !first.some((c, i) => !empty(c) && below.some(r => r[i] === c));
  const head = nums > 0 || years || words;
  return build(name, head ? Array.from({ length: wide }, (_, i) => first[i]) : Array(wide).fill(''), head ? rows.slice(1) : rows);
}

// ---------------------------------------------------------------- CSV and its relatives
export function splitText(text) {
  const lines = text.split(/\r\n|\n|\r/, 60).filter(l => l.trim()),
    count = (l, d) => l.replace(/"[^"]*"/g, '').split(d).length - 1;
  let sep = null,
    top = 0;
  for (const d of ['\t', ';', ',', '|']) {
    const k = lines.map(l => count(l, d)).sort((a, b) => a - b),
      mid = k[k.length >> 1] || 0,
      same = k.filter(x => x === mid).length / k.length;
    if (mid > 0 && same * Math.min(mid, 4) > top) ((top = same * Math.min(mid, 4)), (sep = d));
  }
  // columns of numbers set apart by spaces
  if (
    !sep &&
    lines.length &&
    lines.slice(1).every(
      l =>
        l.trim().split(/\s+/).length > 1 &&
        l
          .trim()
          .split(/\s+/)
          .every(c => Number.isFinite(toNumber(c))),
    ) &&
    lines.length > 1
  )
    return text
      .split(/\r\n|\n|\r/)
      .filter(l => l.trim())
      .map(l => l.trim().split(/\s+/));
  sep ??= ',';
  const rows = [];
  let row = [],
    cell = '',
    quoted = false,
    was = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') ((cell += '"'), i++);
      else quoted = false;
    } else if (ch === '"' && !cell.trim()) ((quoted = was = true), (cell = ''));
    else if (ch === sep) (row.push(cell), (cell = ''), (was = false));
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      if (row.length || cell || was) (row.push(cell), rows.push(row));
      row = [];
      cell = '';
      was = false;
    } else cell += ch;
  }
  if (row.length || cell) (row.push(cell), rows.push(row));
  return rows;
}

// ---------------------------------------------------------------- JSON
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
function flat(o, out = {}, at = '', deep = 0) {
  for (const [k, v] of Object.entries(o)) {
    const key = at ? `${at}.${k}` : k;
    if (isObj(v) && deep < 4) flat(v, out, key, deep + 1);
    else if (Array.isArray(v)) {
      if (v.length <= 4 && v.every(x => typeof x === 'number')) v.forEach((x, i) => (out[`${key}.${i + 1}`] = x));
      else out[key] = v.every(x => !x || typeof x !== 'object') ? v.join(', ') : v.length;
    } else out[key] = v;
  }
  return out;
}
export function fromJSON(name, j) {
  // the longest list anywhere in it is taken to be the data
  let best = null;
  const look = (v, deep) => {
    if (Array.isArray(v)) {
      if (!best || v.length > best.length) best = v;
      if (deep < 5) for (const x of v.slice(0, 20)) if (x && typeof x === 'object' && !(Array.isArray(x) && best === v)) look(x, deep + 1);
    } else if (isObj(v) && deep < 6) for (const x of Object.values(v)) look(x, deep + 1);
  };
  const keys = isObj(j) ? Object.keys(j) : [],
    lists = keys.filter(k => Array.isArray(j[k]) && j[k].every(x => !x || typeof x !== 'object'));
  // columns side by side: { day: [...], rain: [...] }
  if (lists.length > 1) {
    const n = j[lists[0]].length,
      same = lists.filter(k => j[k].length === n);
    if (n > 1 && same.length > 1)
      return build(
        name,
        same,
        Array.from({ length: n }, (_, i) => same.map(k => j[k][i])),
      );
  }
  look(j, 0);
  // or one entry for each name: { Oslo: 4, Rome: 9 } or { Oslo: { rain: 4 } }
  if (isObj(j) && keys.length > 2 && (!best || best.length < keys.length)) {
    const vals = Object.values(j);
    if (vals.every(isObj)) best = keys.map(k => ({ name: k, ...j[k] }));
    else if (vals.filter(v => typeof v === 'number').length > keys.length * 0.7) best = keys.map(k => ({ name: k, value: j[k] }));
  }
  if (!best?.length) throw new Error('I could not find a list of data in that JSON file.');
  if (best.every(Array.isArray)) return fromRows(name, best);
  if (!best.some(isObj))
    return build(
      name,
      ['value'],
      best.map(v => [v]),
    );
  const recs = best.filter(isObj).map(o => flat(o)),
    heads = [];
  const known = new Set();
  for (const r of recs.length > 3000 ? recs.filter((_, i) => i % Math.ceil(recs.length / 3000) === 0) : recs)
    for (const k in r) if (!known.has(k)) (known.add(k), heads.push(k));
  return build(
    name,
    heads,
    recs.map(r => heads.map(k => r[k])),
  );
}

// ---------------------------------------------------------------- Excel: a zip with pages of XML in it
async function unzip(buf) {
  const d = new DataView(buf),
    b = new Uint8Array(buf);
  let e = buf.byteLength - 22;
  while (e >= 0 && d.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('That Excel file is damaged, or it is locked with a password.');
  const files = new Map();
  let p = d.getUint32(e + 16, true);
  for (let i = d.getUint16(e + 10, true); i > 0 && d.getUint32(p, true) === 0x02014b50; i--) {
    const nl = d.getUint16(p + 28, true),
      name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl));
    files.set(name, {
      how: d.getUint16(p + 10, true),
      size: d.getUint32(p + 20, true),
      at: d.getUint32(p + 42, true),
      full: d.getUint32(p + 24, true),
    });
    p += 46 + nl + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
  }
  return {
    names: [...files.keys()],
    async text(name) {
      const f = files.get(name);
      if (!f) return '';
      if (f.full > 400e6) throw new Error('That Excel file is too big to open here. Save it as CSV and load that.');
      const s = f.at + 30 + d.getUint16(f.at + 26, true) + d.getUint16(f.at + 28, true),
        part = b.subarray(s, s + f.size);
      if (f.how === 0) return new TextDecoder().decode(part);
      return new Response(new Blob([part]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    },
  };
}
const unxml = s =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
const texts = x => [...x.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => unxml(m[1])).join('');
export async function readXlsx(buf) {
  const z = await unzip(buf),
    shared = [...(await z.text('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map(m => texts(m[1] || '')),
    style = await z.text('xl/styles.xml'),
    own = new Map([...style.matchAll(/<numFmt\b[^>]*?numFmtId="(\d+)"[^>]*?formatCode="([^"]*)"/g)].map(m => [+m[1], unxml(m[2])])),
    // which looks mean "this number is a date"
    dates = [...(/<cellXfs[\s\S]*?<\/cellXfs>/.exec(style)?.[0] || '').matchAll(/<xf\b[^>]*?numFmtId="(\d+)"/g)].map(m => {
      const id = +m[1];
      return (
        (id >= 14 && id <= 22) ||
        (id >= 45 && id <= 47) ||
        /[ymdhs]/i.test((own.get(id) || '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '').replace(/general/i, ''))
      );
    });
  let best = [];
  for (const name of z.names
    .filter(n => /^xl\/worksheets\/[^/]+\.xml$/.test(n))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .slice(0, 12)) {
    const rows = [];
    for (const r of (await z.text(name)).matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const row = [];
      for (const m of (r[1] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = /\br="([A-Z]+)/.exec(m[1])?.[1],
          at = ref ? [...ref].reduce((k, c) => k * 26 + c.charCodeAt(0) - 64, 0) - 1 : row.length,
          kind = /\bt="(\w+)"/.exec(m[1])?.[1],
          v = /<v>([\s\S]*?)<\/v>/.exec(m[2] || '')?.[1];
        if (at > 400) continue;
        while (row.length < at) row.push(null);
        if (kind === 'inlineStr') row[at] = texts(m[2] || '');
        else if (v === undefined) row[at] = null;
        else if (kind === 's') row[at] = shared[+v] ?? null;
        else if (kind === 'str' || kind === 'd') row[at] = unxml(v);
        else if (kind === 'e') row[at] = null;
        else if (kind === 'b') row[at] = +v;
        else if (dates[+(/\bs="(\d+)"/.exec(m[1])?.[1] ?? -1)])
          row[at] = new Date(Math.round((+v - 25569) * 86400) * 1000).toISOString().slice(0, 19);
        else row[at] = +v;
      }
      rows.push(row);
    }
    // the sheet with the most in it
    const size = q => q.reduce((k, r) => k + r.length, 0);
    if (size(rows) > size(best)) best = rows;
  }
  return best;
}

// ---------------------------------------------------------------- any of them
function decode(buf) {
  const b = new Uint8Array(buf);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1252').decode(buf);
  }
}
export async function readData(file) {
  if (file.size > 80 * 1048576) throw new Error('That file is over 80 MB, which is too big to open here. Try a shorter one.');
  const buf = await file.arrayBuffer(),
    b = new Uint8Array(buf, 0, Math.min(8, buf.byteLength)),
    name = file.name.replace(/(\.(csv|tsv|txt|json|geojson|jsonl|ndjson|xlsx?)[^.]*)+$/i, '').replace(/\.[^.]{1,8}$/, '') || 'Data';
  if (b[0] === 0x50 && b[1] === 0x4b) {
    const rows = await readXlsx(buf);
    if (!rows.length) throw new Error('I could not find a sheet with data in that file. An Excel file has to end in .xlsx.');
    return fromRows(name, rows);
  }
  if (b[0] === 0xd0 && b[1] === 0xcf)
    throw new Error('That is an old kind of Excel file. In Excel, save it as .xlsx or CSV and load that.');
  if ([0x89, 0xff, 0x25, 0x47].includes(b[0]) && !(b[0] === 0xff && b[1] === 0xfe))
    throw new Error('That is a picture or a PDF, not data. Load a CSV, Excel or JSON file.');
  const text = decode(buf).replace(/^\ufeff/, '');
  if (!text.trim()) throw new Error('That file is empty.');
  if (/^\s*[[{]/.test(text)) {
    try {
      return fromJSON(name, JSON.parse(text));
    } catch (e) {
      if (!(e instanceof SyntaxError)) throw e;
      // one record to a line
      const recs = [];
      for (const l of text.split('\n'))
        if (l.trim())
          try {
            recs.push(JSON.parse(l));
          } catch {
            /* a broken line is left out */
          }
      if (recs.length > 1) return fromJSON(name, recs);
      if (/\.(json|geojson|jsonl|ndjson)$/i.test(file.name)) throw new Error('That JSON file is broken, so I can’t read it.');
    }
  }
  return fromRows(name, splitText(text));
}

// ---------------------------------------------------------------- what is on show until a file is loaded
let demo = null;
export function demoData() {
  if (demo) return demo;
  let s = 7;
  const rnd = () => ((s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9), ((s ^ (s >>> 13)) >>> 0) / 4294967296),
    rows = [];
  let front = 0;
  for (let d = 0; d < 365; d++) {
    front = front * 0.82 + (rnd() - 0.5) * 7;
    const warm = 11 - 12 * Math.cos(((d - 20) / 365) * Math.PI * 2),
      wet = rnd() < 0.36 + 0.14 * Math.sin((d / 365) * Math.PI * 4 + 1),
      rain = wet ? +(rnd() ** 2.2 * 34 + 0.4).toFixed(1) : 0,
      wind = +(9 + Math.abs(front) * 2.2 + rnd() * 9).toFixed(1),
      sun = +Math.max(0, (8 - 5 * Math.cos(((d + 10) / 365) * Math.PI * 2)) * (wet ? 0.3 : 0.95) * (0.6 + 0.4 * rnd())).toFixed(1);
    rows.push([
      new Date(Date.UTC(2026, 0, 1 + d)).toISOString().slice(0, 10),
      +(warm + front).toFixed(1),
      rain,
      wind,
      sun,
      rain > 9 ? 'Storm' : wet ? 'Rain' : sun > 7 ? 'Clear' : 'Cloud',
    ]);
  }
  demo = build('A made-up year of weather', ['Date', 'Temperature', 'Rain', 'Wind', 'Sunshine', 'Sky'], rows);
  demo.demo = true;
  return demo;
}
