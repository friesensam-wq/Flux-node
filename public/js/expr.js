// A small, safe formula parser (no eval, so it also works where scripts are locked down). The Formula
// signal uses it, and so does every slider that has a formula typed into it instead of a value.
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = t => t * t * (3 - 2 * t);
const mixv = (a, b, t) => a + (b - a) * t;
const hash = n => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const vnoise = x => {
  const i = Math.floor(x),
    f = x - i;
  return mixv(hash(i), hash(i + 1), smooth(f));
};
export const FUNCS = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  abs: Math.abs,
  sqrt: x => Math.sqrt(Math.max(0, x)),
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  fract: x => x - Math.floor(x),
  sign: Math.sign,
  exp: Math.exp,
  log: x => Math.log(Math.max(1e-9, x)),
  sat: x => clamp(x),
  noise: vnoise,
  min: Math.min,
  max: Math.max,
  pow: Math.pow,
  step: (e, x) => (x >= e ? 1 : 0),
  clamp: (x, a, b) => clamp(x, a, b),
  mix: mixv,
  smoothstep: (a, b, x) => smooth(clamp((x - a) / (b - a || 1))),
};
const CONSTS = { pi: Math.PI, tau: Math.PI * 2 };
export function compileExpr(src) {
  const tk = src.match(/\d*\.?\d+(?:e[+-]?\d+)?|[a-z_][a-z0-9_]*|<=|>=|==|!=|[-+*/%^(),<>]/gi) || [];
  let i = 0;
  const peek = () => tk[i],
    next = () => tk[i++];
  const fail = () => {
    throw new Error('bad formula');
  };
  const cmp = () => {
    let l = add();
    while (['<', '>', '<=', '>=', '==', '!='].includes(peek())) {
      const o = next(),
        r = add(),
        L = l;
      l = e =>
        ({ '<': L(e) < r(e), '>': L(e) > r(e), '<=': L(e) <= r(e), '>=': L(e) >= r(e), '==': L(e) === r(e), '!=': L(e) !== r(e) })[o]
          ? 1
          : 0;
    }
    return l;
  };
  const add = () => {
    let l = mul();
    while (peek() === '+' || peek() === '-') {
      const o = next(),
        r = mul(),
        L = l;
      l = o === '+' ? e => L(e) + r(e) : e => L(e) - r(e);
    }
    return l;
  };
  const mul = () => {
    let l = pw();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const o = next(),
        r = pw(),
        L = l;
      l =
        o === '*'
          ? e => L(e) * r(e)
          : o === '/'
            ? e => L(e) / (r(e) || 1e-9)
            : e => ((L(e) % (r(e) || 1e-9)) + (r(e) || 1e-9)) % (r(e) || 1e-9);
    }
    return l;
  };
  const pw = () => {
    const l = un();
    if (peek() === '^') {
      next();
      const r = pw();
      return e => Math.pow(l(e), r(e));
    }
    return l;
  };
  const un = () => {
    if (peek() === '-') {
      next();
      const v = un();
      return e => -v(e);
    }
    if (peek() === '+') {
      next();
      return un();
    }
    return prim();
  };
  const prim = () => {
    const t = next();
    if (t === undefined) fail();
    if (t === '(') {
      const v = cmp();
      if (next() !== ')') fail();
      return v;
    }
    if (/^[\d.]/.test(t)) {
      const n = parseFloat(t);
      return () => n;
    }
    if (/^[a-z_]/i.test(t)) {
      const name = t.toLowerCase();
      if (peek() === '(') {
        next();
        const args = [];
        if (peek() !== ')')
          for (;;) {
            args.push(cmp());
            if (peek() === ',') next();
            else break;
          }
        if (next() !== ')') fail();
        const f = FUNCS[name];
        if (!f) fail();
        return e => f(...args.map(a => a(e)));
      }
      if (name in CONSTS) return () => CONSTS[name];
      return e => e[name] ?? 0;
    }
    return fail();
  };
  const f = cmp();
  if (i < tk.length) fail();
  return f;
}
