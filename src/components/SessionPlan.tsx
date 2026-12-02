import Link from "next/link";
import type { SessionPlan } from "../learning/session";

const KIND: Record<string, string> = {
  review: "Revisão", reinforce: "Reforço", finish: "Avaliação", next: "Lição",
  interleave: "Prática intercalada", wait: "Aguardar", balance: "Equilíbrio", calibrate: "Confiança",
};

/** Roteiro da sessão do dia: cada passo com tempo e motivo (ADR-0020). */
export function SessionPlanView({ plan, headingId }: { plan: SessionPlan; headingId: string }) {
  if (!plan.blocks.length) {
    return <p className="muted">Nada pendente para {plan.budgetMin} min agora: sem revisões vencidas, dificuldades ou lição liberada. Que tal reler uma lição concluída?</p>;
  }
  return (
    <>
      <p className="muted session-sum">
        <span className="num">{plan.plannedMin}</span> de <span className="num">{plan.budgetMin}</span> min planejados, na ordem: revisões, reforço, avaliação, lição nova e prática misturada.
      </p>
      <ol className="recs session" aria-labelledby={headingId}>
        {plan.blocks.map((b) => (
          <li key={b.id} className={b.discipline === "german" ? "lab-deu" : b.discipline === "physics" ? "lab-phys" : undefined}>
            <span className="tag">{KIND[b.kind] ?? b.kind} · <span className="num">{b.minutes}</span> min</span>
            <div>
              <p className="rec-title">{b.title}</p>
              <p className="rec-why">{b.reason}{b.partial ? ` Hoje: ${b.partial}.` : ""}</p>
            </div>
            {b.href && <Link className="btn btn-quiet" href={b.href}>{b.cta ?? "Abrir"}</Link>}
          </li>
        ))}
      </ol>
      {plan.skipped.length > 0 && (
        <p className="muted">Ficou para outra sessão: {plan.skipped.map((s) => `${s.title} (${s.why})`).join("; ")}.</p>
      )}
    </>
  );
}
