/**
 * Verificação dimensional e numérica de equações (docs/VALIDATION.md).
 * Suporta expressões com + - * / ^ e parênteses sobre os símbolos declarados.
 */
import type { Dimension, Equation } from "./schemas";

const KEYS = ["M", "L", "T", "I", "Th", "N", "J"] as const;
type Dim = Record<(typeof KEYS)[number], number>;

const zero = (): Dim => ({ M: 0, L: 0, T: 0, I: 0, Th: 0, N: 0, J: 0 });
const norm = (d: Partial<Dimension>): Dim => ({ ...zero(), ...d }) as Dim;
const add = (a: Dim, b: Dim, s = 1): Dim => {
  const r = zero();
  for (const k of KEYS) r[k] = a[k] + s * b[k];
  return r;
};
const scale = (a: Dim, n: number): Dim => {
  const r = zero();
  for (const k of KEYS) r[k] = a[k] * n;
  return r;
};
const eq = (a: Dim, b: Dim) => KEYS.every((k) => Math.abs(a[k] - b[k]) < 1e-9);
export const formatDim = (d: Dim) =>
  KEYS.filter((k) => d[k] !== 0).map((k) => `${k}^${d[k]}`).join(" ") || "adimensional";

type Tok = { t: "num"; v: number } | { t: "id"; v: string } | { t: "op"; v: string };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  const re = /\s*(?:(\d+(?:\.\d+)?(?:e[+-]?\d+)?)|([A-Za-z_][A-Za-z0-9_]*)|([-+*/^()]))/y;
  let m: RegExpExecArray | null;
  let i = 0;
  while (i < src.length) {
    re.lastIndex = i;
    m = re.exec(src);
    if (!m) {
      if (/^\s*$/.test(src.slice(i))) break;
      throw new Error(`símbolo inválido em "${src}" na posição ${i}`);
    }
    if (m[1]) out.push({ t: "num", v: Number(m[1]) });
    else if (m[2]) out.push({ t: "id", v: m[2] });
    else if (m[3]) out.push({ t: "op", v: m[3] });
    i = re.lastIndex;
  }
  return out;
}

/** Avalia a expressão em dois domínios ao mesmo tempo: valor numérico e dimensão. */
interface Val {
  num: number;
  dim: Dim;
  /** true quando o valor é um literal numérico (expoentes precisam ser literais). */
  literal: boolean;
}

function parse(src: string, env: Record<string, { num: number; dim: Dim }>): Val {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const take = () => toks[p++];

  function primary(): Val {
    const t = take();
    if (!t) throw new Error(`expressão incompleta: "${src}"`);
    if (t.t === "num") return { num: t.v, dim: zero(), literal: true };
    if (t.t === "id") {
      if (t.v === "sqrt" || t.v === "sin" || t.v === "cos" || t.v === "tan") {
        if (take()?.v !== "(") throw new Error(`falta '(' depois de ${t.v}`);
        const a = expr();
        if (take()?.v !== ")") throw new Error("falta ')'");
        if (t.v === "sqrt") return { num: Math.sqrt(a.num), dim: scale(a.dim, 0.5), literal: false };
        if (!eq(a.dim, zero())) throw new Error(`argumento de ${t.v} deve ser adimensional`);
        const f = t.v === "sin" ? Math.sin : t.v === "cos" ? Math.cos : Math.tan;
        return { num: f(a.num), dim: zero(), literal: false };
      }
      const v = env[t.v];
      if (!v) throw new Error(`símbolo "${t.v}" não declarado nas variáveis`);
      return { ...v, literal: false };
    }
    if (t.v === "(") {
      const v = expr();
      if (take()?.v !== ")") throw new Error("falta ')'");
      return v;
    }
    if (t.v === "-") {
      const v = power();
      return { ...v, num: -v.num };
    }
    throw new Error(`token inesperado "${t.v}"`);
  }
  function power(): Val {
    const b = primary();
    if (peek()?.v === "^") {
      take();
      const e = power();
      if (!e.literal || !eq(e.dim, zero())) throw new Error("expoente deve ser número literal adimensional");
      return { num: b.num ** e.num, dim: scale(b.dim, e.num), literal: false };
    }
    return b;
  }
  function term(): Val {
    let a = power();
    while (peek()?.v === "*" || peek()?.v === "/") {
      const op = take().v;
      const b = power();
      a = op === "*"
        ? { num: a.num * b.num, dim: add(a.dim, b.dim), literal: false }
        : { num: a.num / b.num, dim: add(a.dim, b.dim, -1), literal: false };
    }
    return a;
  }
  function expr(): Val {
    let a = term();
    while (peek()?.v === "+" || peek()?.v === "-") {
      const op = take().v;
      const b = term();
      if (!eq(a.dim, b.dim)) {
        throw new Error(`soma de dimensões diferentes: ${formatDim(a.dim)} ${op} ${formatDim(b.dim)}`);
      }
      a = { num: op === "+" ? a.num + b.num : a.num - b.num, dim: a.dim, literal: false };
    }
    return a;
  }
  const v = expr();
  if (p !== toks.length) throw new Error(`sobrou texto em "${src}"`);
  return v;
}

export interface EquationCheck {
  ok: boolean;
  errors: string[];
}

/** Confere: (1) lados com a mesma dimensão; (2) cada caso de teste dentro da tolerância. */
export function checkEquation(e: Equation): EquationCheck {
  const errors: string[] = [];
  const dims = Object.fromEntries(e.variables.map((v) => [v.symbol, norm(v.dimension)]));
  try {
    const env = Object.fromEntries(Object.entries(dims).map(([k, d]) => [k, { num: 1, dim: d }]));
    const l = parse(e.lhs, env);
    const r = parse(e.rhs, env);
    if (!eq(l.dim, r.dim)) errors.push(`${e.id}: dimensões diferentes (${formatDim(l.dim)} ≠ ${formatDim(r.dim)})`);
  } catch (err) {
    errors.push(`${e.id}: ${(err as Error).message}`);
  }
  for (const [i, tc] of e.testCases.entries()) {
    try {
      const env = Object.fromEntries(
        Object.entries(dims).map(([k, d]) => [k, { num: tc.inputs[k] ?? NaN, dim: d }]),
      );
      const got = parse(e.rhs, env).num;
      if (!Number.isFinite(got) || Math.abs(got - tc.expected) > tc.tolerance) {
        errors.push(`${e.id}: caso ${i} esperava ${tc.expected} ± ${tc.tolerance}, obteve ${got}`);
      }
    } catch (err) {
      errors.push(`${e.id}: caso ${i}: ${(err as Error).message}`);
    }
  }
  return { ok: errors.length === 0, errors };
}
