"use client";
import { useState } from "react";
import Link from "next/link";
import { addReflection, finishLesson } from "../app/actions";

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
      {state && state.ok && <Reflection lessonId={lessonId} />}
    </div>
  );
}

const RATINGS = [[1, "Ainda confuso"], [2, "Entendi com ajuda"], [3, "Entendi bem"]] as const;

/** Autoavaliação (P9): explicar com as próprias palavras. Não conta como evidência de domínio. */
function Reflection({ lessonId }: { lessonId: string }) {
  const [text, setText] = useState("");
  const [rating, setRating] = useState<1 | 2 | 3 | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <form className="reflection" onSubmit={async (e) => {
      e.preventDefault();
      if (!text.trim() || !rating) return setMsg({ ok: false, text: "Escreva algumas palavras e escolha como se sente sobre a lição." });
      setPending(true);
      try {
        const r = await addReflection({ lessonId, text, selfRating: rating });
        setMsg(r.ok ? { ok: true, text: "Autoavaliação salva. Ela aparece no Histórico." } : { ok: false, text: "O texto precisa ter entre 1 e 4000 caracteres." });
        if (r.ok) setText("");
      } catch {
        setMsg({ ok: false, text: "Não deu para salvar. Confira se o app ainda está rodando." });
      } finally { setPending(false); }
    }}>
      <label htmlFor={`refl-${lessonId}`}><strong>Em duas ou três frases: o que você entendeu e o que ainda está confuso?</strong></label>
      <textarea id={`refl-${lessonId}`} rows={3} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} />
      <fieldset className="state-btns">
        <legend className="muted">Como você se sente sobre esta lição?</legend>
        {RATINGS.map(([v, l]) => (
          <button key={v} type="button" aria-pressed={rating === v} onClick={() => setRating(v)}>{l}</button>
        ))}
      </fieldset>
      <p><button className="btn btn-quiet" type="submit" disabled={pending}>Salvar autoavaliação</button></p>
      <div aria-live="polite">{msg && <div className={`feedback ${msg.ok ? "ok" : "bad"}`}><strong>{msg.text}</strong></div>}</div>
    </form>
  );
}
