import type { Metadata } from "next";
import Link from "next/link";
import { ReviewSession } from "../../components/ReviewSession";
import { reviewQueue } from "../actions";
export const metadata: Metadata = { title: "Revisões" };

export default async function Revisoes() {
  const q = await reviewQueue();
  const n = q.cards.length;
  const left = q.dueTotal - n;
  let lead = "Tudo em dia.";
  if (n) lead = `${n} ${n === 1 ? "cartão" : "cartões"} para hoje, intercalados entre as lições. Tente lembrar antes de mostrar a resposta.`;
  else if (q.dueTotal) lead = `Limite diário atingido: você já revisou ${q.doneToday} cartões hoje.`;
  return (
    <div className="page review-page">
      <div className="page-head">
        <div>
          <h1>Revisões</h1>
          <p>{lead}</p>
          {left > 0 && (
            <p className="muted" style={{ fontSize: "var(--step--1)" }}>
              {left} {left === 1 ? "cartão vencido fica" : "cartões vencidos ficam"} para amanhã: o limite diário é {q.cap} (<Link href="/ajustes">ajustar</Link>).
            </p>
          )}
        </div>
      </div>
      <ReviewSession initial={q.cards} capped={q.cards.length === 0 && q.dueTotal > 0} />
    </div>
  );
}
