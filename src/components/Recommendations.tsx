import Link from "next/link";
import type { Recommendation } from "../learning/recommend";

const KIND: Record<Recommendation["kind"], string> = {
  review: "Revisão", reinforce: "Reforço", finish: "Avaliação", next: "Próximo passo",
  interleave: "Prática intercalada", wait: "Aguardar", balance: "Equilíbrio", calibrate: "Confiança",
};

/** Lista de recomendações com o motivo à vista: o porquê vem dos dados, não de um algoritmo opaco. */
export function Recommendations({ recs, limit, headingId }: { recs: Recommendation[]; limit?: number; headingId: string }) {
  const list = limit ? recs.slice(0, limit) : recs;
  if (!list.length) {
    return <p className="muted">Ainda não há resultados suficientes para recomendar algo. Abra uma lição e responda os exercícios.</p>;
  }
  return (
    <ol className="recs" aria-labelledby={headingId}>
      {list.map((r) => (
        <li key={r.id} className={r.discipline === "german" ? "lab-deu" : r.discipline === "physics" ? "lab-phys" : undefined}>
          <span className="tag">{KIND[r.kind]}</span>
          <div>
            <p className="rec-title">{r.title}</p>
            <p className="rec-why">{r.reason}</p>
          </div>
          {r.href && <Link className="btn btn-quiet" href={r.href}>{r.cta ?? "Abrir"}</Link>}
        </li>
      ))}
    </ol>
  );
}
