// The small language behind the Script node. It is read and run by this file, never by the browser's own
// JavaScript, so a script can do sums, remember things and move sliders, and nothing else: no web pages, files,
// camera or storage. That is what makes it fine to open somebody else's project with scripts in it.
import { FUNCS } from './expr.js';

export class ScriptError extends Error {
  constructor(line, msg) {
    super(msg);
    this.line = line;
  }
}
const KEYWORDS = new Set([
  'let',
  'keep',
  'slider',
  'if',
  'else',
  'while',
  'for',
  'to',
  'repeat',
  'fn',
  'function',
  'return',
  'break',
  'and',
  'or',
  'not',
  'true',
  'false',
]);
const TOKEN =
  /(\s*\n)|[ \t\r]+|\/\/[^\n]*|#[^\n]*|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+)|([a-z_][a-z0-9_]*)|(\+\+|--|[-+*/%]=|<=|>=|==|!=|&&|\|\||[-+*/%^(){},;<>=!?:])/giy;
function tokens(src) {
  const out = [];
  let line = 1;
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < src.length) {
    const at = TOKEN.lastIndex,
      m = TOKEN.exec(src);
    if (!m) {
      const ch = src[at];
      throw new ScriptError(
        line,
        /["'“”‘’]/.test(ch) ? 'This text is missing its closing quote.' : `“${ch}” isn’t something a script can use.`,
      );
    }
    if (m[1] !== undefined) {
      out.push({ t: 'nl', line });
      line += m[1].split('\n').length - 1;
    } else if (m[2] !== undefined) out.push({ t: 'str', v: m[2].slice(1, -1).replace(/\\(.)/g, '$1'), line });
    else if (m[3] !== undefined) out.push({ t: 'num', v: parseFloat(m[3]), line });
    else if (m[4] !== undefined) out.push({ t: KEYWORDS.has(m[4]) ? 'kw' : 'id', v: m[4], line });
    else if (m[5] !== undefined) out.push(m[5] === ';' ? { t: 'nl', line } : { t: 'op', v: m[5], line });
  }
  out.push({ t: 'end', line });
  return out;
}

// `slider speed = 1 // 0, 4 "How fast"` puts a real slider on the node
const SLIDER =
  /^[ \t]*slider[ \t]+([a-z_]\w*)[ \t]*=[ \t]*(-?[\d.]+)[ \t]*;?[ \t]*(?:(?:\/\/|#)[ \t]*(-?[\d.]+)[ \t]*(?:,|to)[ \t]*(-?[\d.]+))?(?:[^"\n]*"([^"\n]+)")?/gim;
const nice = s =>
  s
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .replace(/^./, c => c.toUpperCase());
export function slidersOf(src) {
  const out = [],
    seen = new Set();
  for (const m of String(src).matchAll(SLIDER)) {
    const [, name, val, a, b, label] = m,
      v = parseFloat(val);
    if (seen.has(name) || !Number.isFinite(v) || out.length >= 24) continue;
    seen.add(name);
    let lo = parseFloat(a),
      hi = parseFloat(b);
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo === hi) ((lo = Math.min(0, v)), (hi = Math.max(1, v * 2)));
    if (lo > hi) [lo, hi] = [hi, lo];
    out.push({ name, v: Math.max(lo, Math.min(hi, v)), min: lo, max: hi, label: label || nice(name) });
  }
  return out;
}

const STEPS = 60000, // how much work one frame may do before a script is stopped
  DEPTH = 40;
const num = v => (typeof v === 'number' ? (Number.isFinite(v) ? v : 0) : typeof v === 'string' ? parseFloat(v) || 0 : v ? 1 : 0);
const yes = v => (typeof v === 'string' ? v !== '' : num(v) !== 0);
const BREAK = { b: 1 },
  RETURN = { r: 1 };

// Turn the text into a function that runs one frame. `host` supplies the outside world: vars(name) for time, beat,
// signals..., and calls {set, get, print...}. Everything a script remembers is in `mem`.
export function compileScript(src) {
  const tk = tokens(src),
    fns = Object.create(null),
    known = new Set(['out']);
  let i = 0,
    sites = 0,
    inFn = 0,
    inLoop = 0;
  const peek = (k = 0) => tk[Math.min(tk.length - 1, i + k)],
    next = () => tk[Math.min(tk.length - 1, i++)],
    is = v => (peek().t === 'op' || peek().t === 'kw') && peek().v === v,
    skip = () => {
      while (peek().t === 'nl') i++;
    },
    fail = (msg, t = peek()) => {
      throw new ScriptError(t.line, msg);
    },
    show = t => (t.t === 'end' ? 'the end' : t.t === 'nl' ? 'the end of the line' : `“${t.v}”`),
    need = v => (is(v) ? next() : fail(`Expected “${v}” here but found ${show(peek())}.`));
  const tick = (E, line) => {
    if (++E.steps > STEPS) throw new ScriptError(line, 'This script never finishes: a loop here goes round too many times.');
  };

  // ---- expressions, lowest priority first
  const expr = () => {
    const c = orE();
    if (!is('?')) return c;
    next();
    const a = expr();
    need(':');
    const b = expr();
    return E => (yes(c(E)) ? a(E) : b(E));
  };
  const orE = () => {
    let l = andE();
    while (is('||') || is('or')) {
      next();
      const a = l,
        b = andE();
      l = E => (yes(a(E)) || yes(b(E)) ? 1 : 0);
    }
    return l;
  };
  const andE = () => {
    let l = cmp();
    while (is('&&') || is('and')) {
      next();
      const a = l,
        b = cmp();
      l = E => (yes(a(E)) && yes(b(E)) ? 1 : 0);
    }
    return l;
  };
  const CMP = {
    '<': (a, b) => num(a) < num(b),
    '>': (a, b) => num(a) > num(b),
    '<=': (a, b) => num(a) <= num(b),
    '>=': (a, b) => num(a) >= num(b),
    '==': (a, b) => (typeof a === 'string' && typeof b === 'string' ? a === b : num(a) === num(b)),
    '!=': (a, b) => (typeof a === 'string' && typeof b === 'string' ? a !== b : num(a) !== num(b)),
  };
  const cmp = () => {
    let l = sum();
    while (peek().t === 'op' && CMP[peek().v]) {
      const f = CMP[next().v],
        a = l,
        b = sum();
      l = E => (f(a(E), b(E)) ? 1 : 0);
    }
    if (is('=')) fail('To compare two things use two equals signs: ==');
    return l;
  };
  const sum = () => {
    let l = mul();
    while (is('+') || is('-')) {
      const plus = next().v === '+',
        a = l,
        b = mul();
      l = plus
        ? E => {
            const x = a(E),
              y = b(E);
            return typeof x === 'string' || typeof y === 'string' ? (String(x) + String(y)).slice(0, 400) : num(x) + num(y);
          }
        : E => num(a(E)) - num(b(E));
    }
    return l;
  };
  const mul = () => {
    let l = unary();
    while (is('*') || is('/') || is('%')) {
      const o = next().v,
        a = l,
        b = unary();
      l =
        o === '*'
          ? E => num(a(E)) * num(b(E))
          : E => {
              const x = num(a(E)),
                y = num(b(E));
              if (!y) return 0; // dividing by nothing gives nothing, rather than infinity
              return o === '/' ? x / y : ((x % y) + y) % y;
            };
    }
    return l;
  };
  const unary = () => {
    if (is('-')) {
      next();
      const a = unary();
      return E => -num(a(E));
    }
    if (is('+')) {
      next();
      return unary();
    }
    if (is('!') || is('not')) {
      next();
      const a = unary();
      return E => (yes(a(E)) ? 0 : 1);
    }
    const b = prim();
    if (!is('^')) return b;
    next();
    const p = unary();
    return E => num(b(E)) ** num(p(E));
  };
  const args = () => {
    const a = [];
    need('(');
    skip();
    if (!is(')'))
      for (;;) {
        a.push(expr());
        skip();
        if (!is(',')) break;
        next();
        skip();
      }
    need(')');
    return a;
  };
  const prim = () => {
    const t = next(),
      line = t.line;
    if (t.t === 'num' || t.t === 'str') return () => t.v;
    if (t.t === 'kw' && (t.v === 'true' || t.v === 'false')) {
      // worked out once: comparing the word on every turn of a long loop, Chrome's optimiser (seen in 158) sometimes
      // answered false, so “while true” ended by itself instead of being reported
      const v = t.v === 'true' ? 1 : 0;
      return () => v;
    }
    if (t.t === 'op' && t.v === '(') {
      const e = expr();
      need(')');
      return e;
    }
    if (t.t !== 'id') fail(`Expected a number or a name here but found ${show(t)}.`, t);
    const name = t.v;
    if (!is('('))
      return E => {
        tick(E, line);
        if (name in E.vars) return E.vars[name];
        if (name in E.mem) return E.mem[name];
        if (name in E.top) return E.top[name];
        const v = E.host.vars(name);
        if (v === undefined) throw new ScriptError(line, `There is nothing called “${name}”. Set it first, or check the spelling.`);
        return v;
      };
    const a = args(),
      site = sites++;
    return E => {
      tick(E, line);
      const f = fns[name];
      if (f) {
        if (E.depth >= DEPTH) throw new ScriptError(line, `“${name}” keeps calling itself and never stops.`);
        const was = E.vars,
          v = Object.create(null);
        f.names.forEach((nm, k) => (v[nm] = a[k] ? a[k](E) : 0));
        E.vars = v;
        E.depth++;
        E.ret = 0;
        run(f.body, E);
        E.depth--;
        E.vars = was;
        return E.ret;
      }
      const vals = a.map(x => x(E));
      if (Object.hasOwn(MADE, name)) return MADE[name](vals, E, (E.mem['@' + site] ??= {}), line);
      if (Object.hasOwn(E.host.calls, name)) return E.host.calls[name](vals, line) ?? 0;
      if (Object.hasOwn(FUNCS, name)) return FUNCS[name](...vals.map(num));
      throw new ScriptError(line, `There is no “${name}(…)”. Check the spelling.`);
    };
  };

  // ---- statements
  const run = (list, E) => {
    for (const s of list) {
      const r = s(E);
      if (r) return r;
    }
  };
  const block = () => {
    skip();
    need('{');
    const list = [];
    for (;;) {
      skip();
      if (is('}')) break;
      if (peek().t === 'end') fail('A { is never closed. Add a } where it should end.');
      list.push(stmt());
    }
    next();
    return list;
  };
  const endOf = () => {
    if (!['nl', 'end'].includes(peek().t) && !is('}')) fail(`Didn’t expect ${show(peek())} here. Put each step on its own line.`);
  };
  const store = (E, name, v) => {
    if (E.vars !== E.top && !(name in E.vars) && (name in E.top || name in E.mem)) {
      if (name in E.mem) E.mem[name] = v;
      else E.top[name] = v;
    } else if (name in E.mem && !(name in E.vars)) E.mem[name] = v;
    else E.vars[name] = v;
  };
  const loop = body => {
    inLoop++;
    const b = body();
    inLoop--;
    return b;
  };
  function stmt() {
    const t = peek(),
      line = t.line;
    if (t.t === 'kw') {
      if (t.v === 'slider') {
        next();
        const nm = next();
        if (nm.t !== 'id') fail('A slider needs a name: slider speed = 1 // 0, 4', nm);
        known.add(nm.v);
        while (!['nl', 'end'].includes(peek().t)) next();
        return () => undefined;
      }
      if (t.v === 'keep') {
        next();
        const nm = next();
        if (nm.t !== 'id') fail('keep needs a name: keep count = 0', nm);
        need('=');
        const e = expr();
        endOf();
        return E => {
          if (!(nm.v in E.mem)) E.mem[nm.v] = e(E);
        };
      }
      if (t.v === 'let') {
        next();
        if (peek().t !== 'id') fail('let needs a name: let x = 1');
        const nm = next().v;
        need('=');
        const e = expr();
        endOf();
        return E => {
          E.vars[nm] = e(E);
        };
      }
      if (t.v === 'if') {
        next();
        const c = expr(),
          a = block(),
          mark = i;
        skip();
        let b = null;
        if (is('else')) {
          next();
          skip();
          b = is('if') ? [stmt()] : block();
        } else i = mark;
        return E => {
          tick(E, line);
          return yes(c(E)) ? run(a, E) : b ? run(b, E) : undefined;
        };
      }
      if (t.v === 'while') {
        next();
        const c = expr(),
          b = loop(block);
        return E => {
          while (yes(c(E))) {
            tick(E, line);
            const r = run(b, E);
            if (r === BREAK) break;
            if (r) return r;
          }
        };
      }
      if (t.v === 'repeat' || t.v === 'for') {
        next();
        let nm = null,
          a = () => 1;
        if (t.v === 'for') {
          if (peek().t !== 'id') fail('for needs a name: for i = 1 to 10 { … }');
          nm = next().v;
          need('=');
          a = expr();
          need('to');
        }
        const z = expr(),
          b = loop(block);
        return E => {
          const end = num(z(E));
          for (let k = num(a(E)); k <= end; k++) {
            tick(E, line);
            if (nm) E.vars[nm] = k;
            const r = run(b, E);
            if (r === BREAK) break;
            if (r) return r;
          }
        };
      }
      if (t.v === 'fn' || t.v === 'function') {
        next();
        const nm = next();
        if (nm.t !== 'id') fail('A function needs a name: fn double(x) { return x * 2 }', nm);
        const names = [];
        need('(');
        while (!is(')')) {
          const q = next();
          if (q.t !== 'id') fail('Only names go inside these brackets.', q);
          names.push(q.v);
          if (!is(')')) need(',');
        }
        next();
        const f = (fns[nm.v] = { names, body: [] });
        inFn++;
        f.body = block();
        inFn--;
        return () => undefined;
      }
      if (t.v === 'return') {
        if (!inFn) fail('return only works inside a fn { … }.');
        next();
        const e = ['nl', 'end'].includes(peek().t) || is('}') ? () => 0 : expr();
        endOf();
        return E => {
          E.ret = e(E);
          return RETURN;
        };
      }
      if (t.v === 'break') {
        if (!inLoop) fail('break only works inside a loop.');
        next();
        endOf();
        return () => BREAK;
      }
      if (!['true', 'false', 'not'].includes(t.v)) fail(`Didn’t expect “${t.v}” here.`);
    }
    // name = …, name += …, name++
    if (t.t === 'id' && peek(1).t === 'op') {
      const o = peek(1).v;
      if (o === '=' || /^[-+*/%]=$/.test(o)) {
        i += 2;
        const e = expr();
        endOf();
        const nm = t.v;
        if (o === '=') return E => store(E, nm, e(E));
        return E => {
          const was = nm in E.vars ? E.vars[nm] : nm in E.mem ? E.mem[nm] : E.top[nm];
          if (was === undefined)
            throw new ScriptError(line, `“${nm}” has no value to change yet. To count up over time, start with: keep ${nm} = 0`);
          const x = num(was),
            y = num(e(E));
          store(E, nm, o === '+=' ? x + y : o === '-=' ? x - y : o === '*=' ? x * y : !y ? 0 : o === '/=' ? x / y : ((x % y) + y) % y);
        };
      }
      if (o === '++' || o === '--') {
        i += 2;
        endOf();
        return E => {
          const nm = t.v,
            was = nm in E.vars ? E.vars[nm] : nm in E.mem ? E.mem[nm] : E.top[nm];
          if (was === undefined)
            throw new ScriptError(line, `“${nm}” has no value to change yet. To count up over time, start with: keep ${nm} = 0`);
          store(E, nm, num(was) + (o === '++' ? 1 : -1));
        };
      }
    }
    const e = expr();
    endOf();
    return E => void e(E);
  }

  const body = [];
  for (;;) {
    skip();
    if (peek().t === 'end') break;
    if (is('}')) fail('There is a } here with no { before it.');
    body.push(stmt());
  }
  // one frame: returns what `out` was set to (undefined if the script never sets it)
  return (mem, host, sliders) => {
    const top = Object.assign(Object.create(null), sliders),
      E = { mem, host, vars: top, top, steps: 0, depth: 0, ret: 0 };
    run(body, E);
    return top.out === undefined ? mem.out : top.out;
  };
}

// Helpers that need a memory of their own for each place they are written (m), or the time
const MADE = {
  // true for one frame, every so many seconds
  every([s], E, m) {
    const p = Math.max(0.02, num(s)),
      k = Math.floor(num(E.host.vars('time')) / p),
      hit = m.k !== undefined && m.k !== k;
    m.k = k;
    return hit ? 1 : 0;
  },
  // true for one frame when the value climbs past a level
  hit([v, level = 0.5], E, m) {
    const up = num(v) > num(level),
      h = up && m.up === false;
    m.up = up;
    return h ? 1 : 0;
  },
  // glide towards a value instead of jumping to it
  glide([v, s = 0.3], E, m) {
    const to = num(v);
    m.v = m.v === undefined ? to : m.v + (to - m.v) * (1 - Math.exp(-num(E.host.vars('dt')) / Math.max(0.001, num(s) / 3)));
    return m.v;
  },
  // a wave from 0 to 1 and back, so many times a second
  // (it keeps its own place, so changing the speed doesn't make it jump)
  wave([hz = 1, shift = 0], E, m) {
    m.at = m.at === undefined ? num(E.host.vars('time')) * num(hz) : m.at + num(E.host.vars('dt')) * num(hz);
    return 0.5 - 0.5 * Math.cos((m.at + num(shift)) * Math.PI * 2);
  },
  random([a, b]) {
    const r = Math.random();
    return a === undefined ? r : b === undefined ? r * num(a) : num(a) + r * (num(b) - num(a));
  },
  pick(v) {
    return v.length ? v[Math.floor(Math.random() * v.length)] : 0;
  },
  // scale a value from one range to another
  remap([v, a, b, c, d]) {
    const k = num(b) - num(a);
    return num(c) + (k ? (num(v) - num(a)) / k : 0) * (num(d) - num(c));
  },
  colour([hue = 0, sat = 1, val = 1]) {
    const f = n => {
      const k = (n + (((num(hue) % 1) + 1) % 1) * 6) % 6,
        v = Math.max(0, Math.min(1, num(val))),
        s = Math.max(0, Math.min(1, num(sat)));
      return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))))
        .toString(16)
        .padStart(2, '0');
    };
    return '#' + f(5) + f(3) + f(1);
  },
};
MADE.color = MADE.colour;
