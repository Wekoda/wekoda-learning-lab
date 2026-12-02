"use client";
import { useMemo, useRef, useState } from "react";
import { markWord } from "../app/actions";
import { keyPerSubmission } from "../lib/idempotency";
import { SpeakButton } from "./SpeakButton";

export type WordInfo = {
  lemma: string;
  pos: string;
  gender?: "der" | "die" | "das";
  plural?: string | null;
  translation: string;
  forms?: string;
  perfekt?: string;
};
type Status = "new" | "learning" | "known" | "ignored";

const POS: Record<string, string> = { noun: "substantivo", verb: "verbo", adjective: "adjetivo", adverb: "advérbio", preposition: "preposição", pronoun: "pronome", conjunction: "conjunção", phrase: "expressão", other: "outra" };

/** Leitor do Deutsch Lab: cada palavra conhecida pelo léxico da lição é um botão. */
export function Reader({
  uid, name, lessonId, paragraphs, forms, words, initial, preview,
}: {
  uid: string;
  name: string;
  lessonId: string;
  paragraphs: string[];
  forms: Record<string, string>; // forma minúscula → lema
  words: Record<string, WordInfo>; // lema → verbete
  initial: Record<string, Status>;
  /** Modo prévia (lição não publicada): a marcação muda só na tela, nada é gravado nem vira cartão. */
  preview?: boolean;
}) {
  const [status, setStatus] = useState<Record<string, Status>>(initial);
  const [sel, setSel] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const keys = useRef(keyPerSubmission()).current;
  const inFlight = useRef(false); // uma marcação por vez

  const tokens = useMemo(
    () => paragraphs.map((p) => p.split(/(\p{L}+)/u).map((t) => ({ t, lemma: /^\p{L}+$/u.test(t) ? forms[t.toLocaleLowerCase("de-DE")] : undefined }))),
    [paragraphs, forms],
  );
  const all = tokens.flat().filter((x) => x.lemma);
  const known = all.filter((x) => status[x.lemma!] === "known").length;
  const w = sel ? words[sel] : null;
  const st = (l: string): Status => status[l] ?? "new";

  async function set(next: "new" | "learning" | "known") {
    if (!sel || inFlight.current) return;
    inFlight.current = true;
    setSaving(true); setErr(null);
    try {
      if (!preview) await markWord(lessonId, sel, next, keys.key(JSON.stringify([sel, next])));
      keys.done();
      setStatus({ ...status, [sel]: next });
    } catch {
      setErr("Não deu para salvar. Tente de novo.");
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="deu-grid">
      <div className="panel">
        <div className="track-head" style={{ marginBottom: 14 }}>
          <h3 id={`h-read-${uid}`}>Leia e toque nas palavras que não conhece</h3>
          <span className="coverage num">{all.length ? Math.round((100 * known) / all.length) : 0}% das palavras já conhecidas</span>
        </div>
        {/* o estado da palavra não pode depender só da cor (WCAG 1.4.1) */}
        <span id={`${uid}-st-learning`} hidden lang="pt-BR">aprendendo</span>
        <span id={`${uid}-st-known`} hidden lang="pt-BR">conhecida</span>
        <div className="reader" lang="de">
          {tokens.map((p, i) => (
            <p key={i}>
              {p.map((x, j) =>
                x.lemma ? (
                  <button key={j} type="button" className="w" data-s={st(x.lemma)} aria-describedby={st(x.lemma) === "new" ? undefined : `${uid}-st-${st(x.lemma)}`} aria-expanded={sel === x.lemma} onClick={() => setSel(x.lemma!)}>{x.t}</button>
                ) : (
                  <span key={j}>{x.t}</span>
                ),
              )}
            </p>
          ))}
        </div>
      </div>
      <section className="panel word-panel" aria-label={`Palavra selecionada: ${name}`} aria-live="polite">
        {!w ? (
          <p className="muted">Selecione uma palavra no texto para ver artigo, plural, tradução e marcá-la para revisão.</p>
        ) : (
          <>
            <p className="lemma" lang="de">{w.gender && <span className={`art art-${w.gender}`}>{w.gender} </span>}{w.lemma}</p>
            <SpeakButton text={(w.gender ? w.gender + " " : "") + w.lemma} />
            <dl className="kv">
              <dt>Tradução</dt><dd>{w.translation}</dd>
              <dt>Classe</dt><dd>{POS[w.pos] ?? w.pos}</dd>
              {w.gender && <><dt>Gênero</dt><dd>{{ der: "masculino", die: "feminino", das: "neutro" }[w.gender]}</dd></>}
              {w.plural !== undefined && <><dt>Plural</dt><dd lang="de">{w.plural ? `die ${w.plural}` : "sem plural"}</dd></>}
              {w.forms && <><dt>Presente</dt><dd lang="de">{w.forms}</dd></>}
              {w.perfekt && <><dt>Perfekt</dt><dd lang="de">{w.perfekt}</dd></>}
            </dl>
            <div className="state-btns" role="group" aria-label="Estado desta palavra" aria-busy={saving || undefined}>
              {([["new", "Nova"], ["learning", "Aprendendo"], ["known", "Conhecida"]] as const).map(([v, l]) => (
                <button key={v} type="button" aria-pressed={st(w.lemma) === v} aria-disabled={saving || undefined} onClick={() => { if (!saving) set(v); }}>{l}</button>
              ))}
            </div>
            <p className="muted" style={{ fontSize: "var(--step--1)" }}>{preview ? "Modo prévia: a marcação fica só na tela e não cria cartão." : <>&quot;Aprendendo&quot; cria um cartão de revisão com a frase de exemplo.</>}</p>
            {err && <div className="feedback bad"><strong>{err}</strong></div>}
          </>
        )}
      </section>
    </div>
  );
}
