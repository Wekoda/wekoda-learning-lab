"use client";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { submitAttempt, type AttemptResult } from "../app/actions";
import type { PublicExercise } from "../learning/grade";
import { keyPerSubmission } from "../lib/idempotency";
import { cardNotice, versionUpdate } from "./exercise-version";
import { clozeInstruction } from "./cloze-instruction";

const CONF = ["Chutei", "Pouco", "Bastante", "Certeza"] as const;
const STATE_TXT: Record<string, string> = { unseen: "não visto", exposed: "exposto", practicing: "em prática", mastered: "dominado", retained: "retido" };

function calibration(correct: boolean, conf: number) {
  const sure = conf >= 3;
  if (correct) return sure ? "Você tinha certeza e acertou: conhecimento firme." : "Você acertou com pouca confiança. Uma revisão em breve ajuda a fixar.";
  return sure
    ? "Você tinha certeza e errou. Esse é o erro que mais vale corrigir: releia a explicação e tente de novo."
    : "Você estava em dúvida e errou. Releia a seção e tente de novo.";
}

export function ExerciseCard({
  lessonId, context, ex: latest, lang, conceptNames, title, lockedUntil, interleaved, gone = false,
}: {
  lessonId: string;
  context: "quick_check" | "practice" | "assessment";
  ex: PublicExercise;
  lang?: string;
  conceptNames: Record<string, string>;
  title?: string;
  /** Item de avaliação já respondido: só pode ser refeito depois desta data (ISO). */
  lockedUntil?: string;
  /** Item da prática intercalada (/hoje): grava com contexto "interleaved". */
  interleaved?: boolean;
  /** Item da rodada intercalada que não está mais na seleção do servidor (respondido há pouco, seleção mudou ou virou o dia): não muda de versão. */
  gone?: boolean;
}) {
  const [choice, setChoice] = useState<string>();
  const [value, setValue] = useState("");
  const [blanks, setBlanks] = useState<Record<string, string>>({});
  const [conf, setConf] = useState<number | null>(null);
  const [result, setResult] = useState<AttemptResult | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [lock, setLock] = useState<string | undefined>(lockedUntil);
  const [notice, setNotice] = useState<string | null>(null);
  /** Assinatura da versão recusada como velha ("stale"), até o próximo envio ou "Tentar de novo". */
  const [staleSig, setStaleSig] = useState<string | null>(null);
  const [refreshing, startRefresh] = useTransition();
  const router = useRouter();
  // Versão na tela. Enquanto o feedback de uma resposta está visível, fica a versão respondida, mesmo que o servidor
  // já mande outra (depois de gravar, a página é recalculada e um item com variantes passa a ter outra versão).
  // Sem resultado na tela, segue a versão que o servidor manda (ex.: depois de "Tentar de novo" ou de "stale");
  // resposta em andamento apagada pela troca ganha aviso (regras em exercise-version.ts).
  const [ex, setEx] = useState(latest);
  const latestSig = JSON.stringify(latest);
  const update = versionUpdate({
    shown: JSON.stringify(ex), latest: latestSig, showingResult: !!result, pending, gone,
    draft: { choice, value, blanks, conf }, staleSig,
  });
  if (update.switch) {
    setEx(latest);
    setChoice(undefined); setValue(""); setBlanks({}); setConf(null); setMsg(null);
    setNotice(update.notice);
    if (update.clearStale) setStaleSig(null);
  }
  const shownNotice = cardNotice({ staleSig, refreshing, gone, latest: latestSig, notice });
  const started = useRef<number>(Date.now());
  // uma chave por envio: duplo clique ou reenvio da mesma resposta não grava duas vezes
  const keys = useRef(keyPerSubmission()).current;
  const inFlight = useRef(false); // trava síncrona: o segundo clique chega antes de o botão desabilitar
  const id = `ex-${ex.id}`;
  const resultRef = useRef<HTMLDivElement>(null);
  // o botão "Conferir" some com o resultado: o foco vai para o feedback, não para o topo da página
  useEffect(() => { if (result) resultRef.current?.focus(); }, [result]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (result || inFlight.current || shownNotice.blocked) return;
    const filled = ex.type === "multiple_choice" ? !!choice : ex.type === "numeric" ? value.trim() !== "" : ex.blanks.every((b) => (blanks[b] ?? "").trim());
    if (!filled) return setMsg(ex.type === "multiple_choice" ? "Escolha uma alternativa." : "Preencha a resposta.");
    // P10: a confiança vem antes do feedback.
    if (!conf) return setMsg("Antes de conferir, diga quão confiante você está.");
    setMsg(null); setNotice(null); setStaleSig(null);
    inFlight.current = true;
    setPending(true);
    try {
      const answer = ex.type === "multiple_choice" ? { choice } : ex.type === "numeric" ? { value } : { blanks };
      const key = keys.key(JSON.stringify([ex.id, ex.variantId ?? null, answer, conf]));
      const r = await submitAttempt({
        key, lessonId, exerciseId: ex.id, variantId: ex.variantId ?? null, interleaved, confidence: conf, durationMs: Date.now() - started.current, answer,
      });
      keys.done();
      if (r.ok) setResult(r.result);
      else if ("stale" in r) {
        // A versão mostrada não é mais a que vale (virou o dia ou o item foi respondido em outra aba): nada foi
        // gravado; busca a versão atual no servidor. O aviso depende do que o refresh trouxer (cardNotice).
        setStaleSig(JSON.stringify(ex));
        startRefresh(() => router.refresh());
      } else setLock(r.lockedUntil);
    } catch {
      setMsg("Não deu para salvar a resposta. Confira se o app ainda está rodando e tente de novo.");
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  function retry() {
    setResult(null); setChoice(undefined); setValue(""); setBlanks({}); setConf(null); setMsg(null); setNotice(null); setStaleSig(null);
    started.current = Date.now();
  }

  const locked = !!result || pending || !!lock || shownNotice.blocked;
  // Avaliação: uma resposta por item por dia; refazer depois de ver o gabarito não mede nada.
  const canRetry = context !== "assessment";
  // Lacuna sem instrução no texto ("{{1}} Tisch ist klein."): instrução curta visível, que também entra no nome do formulário.
  const instruction = ex.type === "cloze" ? clozeInstruction(ex.text, ex.blanks.length) : null;
  const lockText = lock && `Você já respondeu este item. Ele pode ser refeito a partir de ${new Date(lock).toLocaleString("pt-BR", { weekday: "long", hour: "2-digit", minute: "2-digit" })}.`;
  return (
    <form id={id} className="check exercise" onSubmit={onSubmit} noValidate aria-labelledby={instruction ? `${id}-i ${id}-q` : `${id}-q`} aria-busy={pending || refreshing || undefined}>
      {title && <p className="ex-kind">{title}</p>}
      {ex.type === "multiple_choice" && (
        <fieldset disabled={locked}>
          <legend id={`${id}-q`}>{ex.prompt}</legend>
          {ex.options.map((o) => (
            <label className="opt" key={o.id}>
              <input type="radio" name={id} value={o.id} checked={choice === o.id} onChange={() => setChoice(o.id)} /> <span>{o.text}</span>
            </label>
          ))}
        </fieldset>
      )}
      {ex.type === "numeric" && (
        <div className="numeric">
          <label id={`${id}-q`} htmlFor={`${id}-v`} className="ex-prompt">{ex.prompt}</label>
          <div className="numeric-row">
            <input id={`${id}-v`} inputMode="decimal" autoComplete="off" value={value} disabled={locked} onChange={(e) => setValue(e.target.value)} aria-describedby={`${id}-u`} />
            <span id={`${id}-u`}>{ex.unit}</span>
          </div>
        </div>
      )}
      {instruction && <p className="ex-note" id={`${id}-i`}>{instruction}</p>}
      {ex.type === "cloze" && (
        <p className="cloze-line" id={`${id}-q`} lang={lang}>
          {ex.text.split(/(\{\{\d+\}\})/).map((part, i) => {
            const m = /^\{\{(\d+)\}\}$/.exec(part);
            if (!m) return <span key={i}>{part}</span>;
            const k = m[1];
            const state = result?.blanks?.[k];
            return (
              <span key={i}>
                <label className="visually-hidden" htmlFor={`${id}-b${k}`} lang="pt-BR">Lacuna {k}</label>
                <input id={`${id}-b${k}`} autoComplete="off" spellCheck={false} disabled={locked} value={blanks[k] ?? ""}
                  aria-invalid={state === undefined ? undefined : !state}
                  onChange={(e) => setBlanks({ ...blanks, [k]: e.target.value })} />
              </span>
            );
          })}
        </p>
      )}
      <div className="confidence" role="group" aria-labelledby={`${id}-conf`}>
        <span id={`${id}-conf`}>Antes de conferir, quão confiante você está?</span>
        {CONF.map((c, i) => (
          <button type="button" key={c} aria-pressed={conf === i + 1} disabled={locked} onClick={() => setConf(i + 1)}>{c}</button>
        ))}
      </div>
      <div className="ex-actions">
        {!result ? (
          !lock && <button className="btn btn-lab" type="submit" disabled={pending || shownNotice.blocked}>{pending ? "Conferindo…" : "Conferir resposta"}</button>
        ) : canRetry ? (
          <button className="btn btn-quiet" type="button" onClick={retry}>Tentar de novo</button>
        ) : (
          <p className="ex-note">Item de avaliação: dá para refazer amanhã, quando a resposta não estiver fresca.</p>
        )}
      </div>
      <div aria-live="polite">
        {msg && <div className="feedback bad"><strong>{msg}</strong></div>}
        {shownNotice.text && !result && <p className="ex-note">{shownNotice.text}</p>}
        {lock && !result && <p className="ex-note" suppressHydrationWarning>{lockText}</p>}
        {result && (
          <>
            <div className={`feedback ${result.correct ? "ok" : "bad"}`} ref={resultRef} tabIndex={-1}>
              <strong>{result.correct ? "✓ Isso." : "✗ Ainda não."}</strong>
              <p>{result.feedback}</p>
              {!result.correct && <p>Resposta esperada: <span lang={ex.type === "cloze" ? lang : undefined}>{result.expected}</span></p>}
            </div>
            <p className="calib">{calibration(result.correct, conf ?? 1)}</p>
            <p className="mastery-note">
              {result.preview
                ? "Modo prévia: resposta corrigida, nada foi gravado."
                : Object.entries(result.mastery).map(([k, s]) => `${conceptNames[k] ?? k}: ${STATE_TXT[s]}`).join(" · ")}
            </p>
          </>
        )}
      </div>
    </form>
  );
}
