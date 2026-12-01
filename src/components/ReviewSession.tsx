"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { rateCard } from "../app/actions";
import { SpeakButton } from "./SpeakButton";

export type QueueCard = {
  cardId: string; front: string; back: string; context: string; lang: string | null;
  discipline: "physics" | "german"; preview?: Record<1 | 2 | 3 | 4, string>;
};
const GRADES = [[1, "De novo"], [2, "Difícil"], [3, "Bom"], [4, "Fácil"]] as const;

/** Sessão de revisão: Espaço mostra a resposta; 1 a 4 avaliam. "De novo" devolve o cartão ao fim da fila. */
export function ReviewSession({ initial }: { initial: QueueCard[] }) {
  const [queue, setQueue] = useState(initial);
  const [shown, setShown] = useState(false);
  const [done, setDone] = useState(0);
  const [firstTry, setFirstTry] = useState(0);
  const [missed, setMissed] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  const t0 = useRef(Date.now());
  const revealBtn = useRef<HTMLButtonElement>(null);
  const gradeBox = useRef<HTMLDivElement>(null);
  const card = queue[0];
  const total = done + queue.length;

  const reveal = useCallback(() => {
    if (!card) return;
    setShown(true); setTurn((n) => n + 1);
    requestAnimationFrame(() => gradeBox.current?.querySelector("button")?.focus());
  }, [card]);

  const gradeIt = useCallback(async (g: 1 | 2 | 3 | 4) => {
    if (!card || !shown) return;
    setErr(null);
    try {
      await rateCard(card.cardId, g, Date.now() - t0.current);
    } catch {
      setErr("Não deu para salvar a nota. Tente de novo.");
      return;
    }
    t0.current = Date.now();
    setShown(false);
    if (g === 1) {
      setMissed((m) => (m.includes(card.cardId) ? m : [...m, card.cardId]));
      setQueue((q) => [...q.slice(1), { ...q[0], preview: undefined }]);
    } else {
      setDone((d) => d + 1);
      if (!missed.includes(card.cardId)) setFirstTry((f) => f + 1);
      setQueue((q) => q.slice(1));
    }
    requestAnimationFrame(() => revealBtn.current?.focus());
  }, [card, shown, missed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).matches?.("input, textarea")) return;
      if (e.code === "Space" && !shown && card && (document.activeElement === document.body || document.activeElement === revealBtn.current)) { e.preventDefault(); reveal(); }
      if (/^[1-4]$/.test(e.key) && shown) gradeIt(Number(e.key) as 1 | 2 | 3 | 4);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [shown, card, reveal, gradeIt]);

  const pct = Math.round((100 * done) / Math.max(1, total));
  if (!initial.length) {
    return (
      <div className="panel empty">
        <h2>Nenhuma revisão para agora</h2>
        <p className="muted">Os cartões aparecem aqui quando você conclui uma lição ou marca uma palavra como &quot;Aprendendo&quot; no leitor.</p>
        <p><Link className="btn btn-quiet" href="/">Voltar ao Painel</Link></p>
      </div>
    );
  }
  return (
    <section className="panel card-wrap" aria-labelledby="h-flash">
      <div className="track-head">
        <h2 id="h-flash" style={{ fontSize: "var(--step-1)" }}>Revisão</h2>
        <span className="muted num">{card ? `Cartão ${done + 1} de ${total}` : `${done} cartões revisados`}</span>
      </div>
      <div className="session-bar" role="progressbar" aria-label="Progresso da sessão" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><span style={{ width: `${pct}%` }} /></div>
      <div className={`flash${turn ? " turn" : ""}`} key={turn} aria-live="polite">
        {card ? (
          <>
            <p className="tag-lab">{card.discipline === "german" ? "Alemão" : "Física"}</p>
            <p className="front" lang={card.lang ?? undefined}>{card.front}</p>
            <p className="ctx" lang={card.lang ?? undefined}>„{card.context}“</p>
            {shown && <p className="back">{card.back}</p>}
            {card.lang === "de" && <SpeakButton text={card.front} />}
          </>
        ) : (
          <>
            <p className="front">Revisão concluída</p>
            <p className="ctx">{firstTry} de {done} lembrados de primeira. Os próximos cartões aparecem quando vencerem.</p>
            <p><Link href="/">Voltar ao Painel</Link></p>
          </>
        )}
      </div>
      {card && !shown && <button ref={revealBtn} className="btn btn-quiet" type="button" onClick={reveal}>Mostrar resposta <kbd>Espaço</kbd></button>}
      {card && shown && (
        <div className="grades" role="group" aria-label="Como foi lembrar?" ref={gradeBox}>
          {GRADES.map(([g, l]) => (
            <button type="button" key={g} onClick={() => gradeIt(g)}>
              {l}<small><kbd>{g}</kbd>{card.preview ? ` ${card.preview[g]}` : ""}</small>
            </button>
          ))}
        </div>
      )}
      <div aria-live="polite">{err && <div className="feedback bad"><strong>{err}</strong></div>}</div>
      <p className="muted" style={{ fontSize: "var(--step--1)" }}>Os intervalos vêm do FSRS e se ajustam a cada nota.</p>
    </section>
  );
}
