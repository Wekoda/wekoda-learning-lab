"use client";
import { useState } from "react";
import Link from "next/link";
import { finishLesson } from "../app/actions";

export function FinishLesson({ lessonId, cards }: { lessonId: string; cards: number }) {
  const [state, setState] = useState<Awaited<ReturnType<typeof finishLesson>> | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <div className="finish">
      <button className="btn btn-lab" type="button" disabled={pending} onClick={async () => { setPending(true); setState(await finishLesson(lessonId)); setPending(false); }}>
        Concluir lição e criar cartões de revisão
      </button>
      <div aria-live="polite">
        {state && !state.ok && (
          <div className="feedback bad"><strong>Faltam itens da avaliação.</strong><p>Você respondeu {state.answered} de {state.total}. Responda todos para concluir.</p></div>
        )}
        {state && state.ok && (
          <div className={`feedback ${state.correct / state.total >= 0.8 ? "ok" : "bad"}`}>
            <strong>Avaliação: {state.correct} de {state.total} ({Math.round((100 * state.correct) / state.total)}%).</strong>
            <p>
              {state.correct / state.total >= 0.8
                ? "Acima de 80%. Para o conceito virar dominado, faltam duas revisões espaçadas (a primeira daqui a pelo menos 1 dia)."
                : "Abaixo de 80%. Refaça a prática antes de tentar a avaliação de novo; os cartões ajudam a fixar."}{" "}
              {state.added > 0 ? `${state.added} de ${cards} cartões entraram na revisão.` : "Os cartões desta lição já estavam na revisão."}
            </p>
            <p><Link href="/revisoes">Ir para as revisões</Link></p>
          </div>
        )}
      </div>
    </div>
  );
}
