"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { rateCard } from "../app/actions";
import { SpeakButton } from "./SpeakButton";

export type QueueCard = {
  cardId: string; front: string; back: string; context: string; lang: string | null;
  discipline: "physics" | "german"; kind?: "lesson" | "word"; preview?: Record<1 | 2 | 3 | 4, string>;
};
const GRADES = [[1, "De novo"], [2, "Difícil"], [3, "Bom"], [4, "Fácil"]] as const;

/** Sessão de revisão: Espaço mostra a resposta; 1 a 4 avaliam. "De novo" devolve o cartão ao fim da fila. */
export function ReviewSession({ initial, capped = false }: { initial: QueueCard[]; capped?: boolean }) {
  const [queue, setQueue] = useState(initial);
  // a sessão vale pelo que foi carregado na abertura; o servidor recalcula a fila a cada nota e não deve apagá-la
  const [hadCards] = useState(initial.length > 0);
  const [shown, setShown] = useState(false);
  const [done, setDone] = useState(0);
  const [firstTry, setFirstTry] = useState(0);
  const [missed, setMissed] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  const t0 = useRef(Date.now());
  const revealBtn = useRef<HTMLButtonElement>(null);
  const gradeBox = useRef<HTMLDivElement>(null);
  const doneRef = useRef<HTMLParagraphElement>(null);
  const busy = useRef(false); // uma nota por vez: tecla repetida não grava duas vezes nem pula cartão
  const [said, setSaid] = useState("");
  const card = queue[0];
  const total = done + queue.length;

  const reveal = useCallback(() => {
    if (!card) return;
    setShown(true); setTurn((n) => n + 1);
    setSaid(`Resposta: ${card.back}`);
    requestAnimationFrame(() => gradeBox.current?.querySelector("button")?.focus());
  }, [card]);

  const gradeIt = useCallback(async (g: 1 | 2 | 3 | 4) => {
    if (!card || !shown || busy.current) return;
    busy.current = true;
    setErr(null);
    try {
      await rateCard(card.cardId, g, Date.now() - t0.current);
    } catch {
      setErr("Não deu para salvar a nota. Tente de novo.");
      busy.current = false;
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
    setSaid("");
    busy.current = false;
    // último cartão: o foco vai para a mensagem de conclusão, não se perde no body
    requestAnimationFrame(() => (revealBtn.current ?? doneRef.current)?.focus());
  }, [card, shown, missed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).matches?.("input, textarea")) return;
      if (e.code === "Space" && !shown && card && (document.activeElement === document.body || document.activeElement === revealBtn.current)) { e.preventDefault(); reveal(); }
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
      if (/^[1-4]$/.test(e.key) && shown) gradeIt(Number(e.key) as 1 | 2 | 3 | 4);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [shown, card, reveal, gradeIt]);

  const pct = Math.round((100 * done) / Math.max(1, total));
  if (!hadCards) {
    return (
      <div className="panel empty">
        <h2>Nenhuma revisão para agora</h2>
        <p className="muted">{capped
          ? "Você chegou ao limite de revisões de hoje. O que venceu continua guardado e aparece amanhã."
          : <>Os cartões aparecem aqui quando você conclui uma lição ou marca uma palavra como &quot;Aprendendo&quot; no leitor.</>}</p>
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
      <p className="visually-hidden" aria-live="polite">{said}</p>
      <div className={`flash${turn ? " turn" : ""}`} key={turn}>
        {card ? (
          <>
            <p className="tag-lab">{card.discipline === "german" ? "Alemão" : "Física"}</p>
            <p className="front" lang={card.kind === "word" ? card.lang ?? undefined : undefined}>{card.front}</p>
            {/* o contexto pode conter a resposta: só aparece depois de lembrar (P2) */}
            {shown && <p className="back">{card.back}</p>}
            {shown && <p className="ctx" lang={card.lang ?? undefined}>„{card.context}“</p>}
            {card.lang === "de" && (card.kind === "word" ? <SpeakButton text={card.front} /> : shown && <SpeakButton text={card.context} />)}
          </>
        ) : (
          <>
            <p className="front" ref={doneRef} tabIndex={-1}>Revisão concluída</p>
            <p className="ctx">{firstTry} de {done} lembrados de primeira. Os próximos cartões aparecem quando vencerem.</p>
            <p><Link href="/">Voltar ao Painel</Link></p>
          </>
        )}
      </div>
      {card && !shown && <button ref={revealBtn} className="btn btn-quiet" type="button" onClick={reveal}>Mostrar resposta <kbd>Espaço</kbd></button>}
      {card && shown && (
        <div className="grades" role="group" aria-label="Como foi lembrar?" ref={gradeBox}>
          {GRADES.map(([g, l]) => (
            <button type="button" key={g} onClick={() => gradeIt(g)} aria-keyshortcuts={String(g)}
              aria-label={`${l}${card.preview ? `, volta em ${card.preview[g]}` : ""}`}>
              {l}<small><kbd aria-hidden="true">{g}</kbd>{card.preview ? ` ${card.preview[g]}` : ""}</small>
            </button>
          ))}
        </div>
      )}
      <div aria-live="polite">{err && <div className="feedback bad"><strong>{err}</strong></div>}</div>
      <p className="muted" style={{ fontSize: "var(--step--1)" }}>Os intervalos vêm do FSRS e se ajustam a cada nota.</p>
    </section>
  );
}
