"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { addReflection, finishLesson, type FinishResult } from "../app/actions";
import { keyPerSubmission } from "../lib/idempotency";

export function FinishLesson({ lessonId, cards }: { lessonId: string; cards: number }) {
  const [state, setState] = useState<FinishResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const out = useRef<HTMLDivElement>(null);
  const keys = useRef(keyPerSubmission()).current;
  const inFlight = useRef(false); // trava síncrona contra duplo clique
  async function finish() {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true); setErr(null);
    try {
      setState(await finishLesson(lessonId, keys.key(lessonId)));
      keys.done();
    } catch {
      setErr("Não deu para concluir. Confira se o app ainda está rodando e tente de novo.");
    } finally {
      inFlight.current = false;
      setPending(false);
      // o resultado recebe o foco: o botão não some com ele
      requestAnimationFrame(() => out.current?.focus());
    }
  }
  const weakConcepts = state?.ok ? state.concepts.filter((c) => c.correct / c.total < 0.8) : [];
  return (
    <div className="finish">
      <button className="btn btn-lab" type="button" aria-disabled={pending || undefined} aria-busy={pending || undefined} onClick={finish}>
        Concluir lição e criar cartões de revisão
      </button>
      <div aria-live="polite" ref={out} tabIndex={-1}>
        {err && <div className="feedback bad"><strong>{err}</strong></div>}
        {state && !state.ok && (
          <div className="feedback bad"><strong>Faltam itens da avaliação.</strong><p>Você respondeu {state.answered} de {state.total}. Responda todos para concluir.</p></div>
        )}
        {state && state.ok && (
          <div className={`feedback ${weakConcepts.length === 0 ? "ok" : "bad"}`}>
            <strong>Avaliação: {state.correct} de {state.total} ({Math.round((100 * state.correct) / state.total)}%).</strong>
            {state.concepts.length > 1 && (
              <ul className="by-concept">
                {state.concepts.map((c) => <li key={c.name}>{c.name}: {c.correct} de {c.total}{c.correct / c.total >= 0.8 ? "" : " (abaixo de 80%)"}</li>)}
              </ul>
            )}
            <p>
              {weakConcepts.length === 0
                ? "Cada conceito ficou com 80% ou mais. Para virar dominado, faltam duas revisões espaçadas (a primeira daqui a pelo menos 1 dia)."
                : `Abaixo de 80% em ${weakConcepts.map((c) => c.name).join(", ")}. Refaça a prática desse conceito antes de tentar de novo; os cartões ajudam a fixar.`}{" "}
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
  const note = useRef<HTMLDivElement>(null);
  const keys = useRef(keyPerSubmission()).current;
  const inFlight = useRef(false);
  return (
    <form className="reflection" aria-busy={pending || undefined} onSubmit={async (e) => {
      e.preventDefault();
      if (inFlight.current) return;
      if (!text.trim() || !rating) return setMsg({ ok: false, text: "Escreva algumas palavras e escolha como se sente sobre a lição." });
      inFlight.current = true;
      setPending(true);
      try {
        const r = await addReflection({ lessonId, text, selfRating: rating, key: keys.key(JSON.stringify([text, rating])) });
        keys.done();
        setMsg(r.ok ? { ok: true, text: "Autoavaliação salva. Ela aparece no Histórico." } : { ok: false, text: "O texto precisa ter entre 1 e 4000 caracteres." });
        if (r.ok) setText("");
      } catch {
        setMsg({ ok: false, text: "Não deu para salvar. Confira se o app ainda está rodando." });
      } finally { inFlight.current = false; setPending(false); requestAnimationFrame(() => note.current?.focus()); }
    }}>
      <label htmlFor={`refl-${lessonId}`}><strong>Em duas ou três frases: o que você entendeu e o que ainda está confuso?</strong></label>
      <textarea id={`refl-${lessonId}`} rows={3} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} />
      <fieldset className="state-btns">
        <legend className="muted">Como você se sente sobre esta lição?</legend>
        {RATINGS.map(([v, l]) => (
          <button key={v} type="button" aria-pressed={rating === v} onClick={() => setRating(v)}>{l}</button>
        ))}
      </fieldset>
      <p><button className="btn btn-quiet" type="submit" aria-disabled={pending || undefined}>Salvar autoavaliação</button></p>
      <div aria-live="polite" ref={note} tabIndex={-1}>{msg && <div className={`feedback ${msg.ok ? "ok" : "bad"}`}><strong>{msg.text}</strong></div>}</div>
    </form>
  );
}
