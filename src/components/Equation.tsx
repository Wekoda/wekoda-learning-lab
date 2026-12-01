import katex from "katex";
import type { Equation as Eq } from "../content/schemas";

const KEYS = [["M", "M"], ["L", "L"], ["T", "T"], ["I", "I"], ["Th", "Θ"], ["N", "N"], ["J", "J"]] as const;
const SUP: Record<string, string> = { "-": "⁻", "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹" };
function dim(d: Record<string, number | undefined>) {
  const parts = KEYS.filter(([k]) => d[k]).map(([k, s]) => (d[k] === 1 ? s : s + String(d[k]).replace(/./g, (c) => SUP[c] ?? c)));
  return parts.join(" ") || "adimensional";
}
/** KaTeX no servidor com saída MathML: sem fontes nem script no navegador, e leitores de tela leem a fórmula. */
export function tex(latex: string, display = false) {
  return katex.renderToString(latex, { output: "mathml", displayMode: display, throwOnError: false });
}
const SYMBOL_TEX: Record<string, string> = { theta: "\\theta", v0: "v_0", v0x: "v_{0x}" };

export function EquationBlock({ eq }: { eq: Eq }) {
  return (
    <figure className="eq" style={{ margin: 0 }}>
      <div className="eq-main" dangerouslySetInnerHTML={{ __html: tex(eq.latex, true) }} />
      <div className="vars" tabIndex={0} role="region" aria-label={`Variáveis de ${eq.id}`}>
        <table>
          <caption className="visually-hidden">Variáveis da equação</caption>
          <thead><tr><th scope="col">Símbolo</th><th scope="col">Grandeza</th><th scope="col">Unidade SI</th><th scope="col">Dimensão</th></tr></thead>
          <tbody>
            {eq.variables.map((v) => (
              <tr key={v.symbol}>
                <td dangerouslySetInnerHTML={{ __html: tex(SYMBOL_TEX[v.symbol] ?? v.symbol) }} />
                <td>{v.name}</td><td>{v.unit}</td><td>{dim(v.dimension)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="assume"><span className="muted">Hipóteses:</span>{eq.assumptions.map((a) => <span className="chip" key={a}>{a}</span>)}</div>
    </figure>
  );
}
