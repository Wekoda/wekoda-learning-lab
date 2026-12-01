"use client";
import { useRef, useState } from "react";
import { answerArticle } from "../app/actions";
import { keyPerSubmission } from "../lib/idempotency";
import { speak } from "./speak";

type Art = "der" | "die" | "das";

/** Jogo der/die/das: recuperação com feedback imediato. Cada jogada vira uma tentativa no progress.db. */
export function ArticleGame({ lessonId, nouns, preview }: { lessonId: string; nouns: string[]; preview?: boolean }) {
  const [queue, setQueue] = useState(nouns);
  const [placed, setPlaced] = useState<Record<Art, string[]>>({ der: [], die: [], das: [] });
  const [sel, setSel] = useState<string | null>(null);
  const [missed, setMissed] = useState<string[]>([]);
  const [first, setFirst] = useState(0);
  const [fb, setFb] = useState<{ ok: boolean; title: string; text?: string } | null>(null);
  const [shake, setShake] = useState<string | null>(null);
  const [over, setOver] = useState<Art | null>(null);
  const t0 = useRef(Date.now());
  const pile = useRef<HTMLDivElement>(null);
  const keys = useRef(keyPerSubmission()).current;
  const inFlight = useRef(false); // uma jogada por vez: duplo clique no artigo não grava duas tentativas
  const [pending, setPending] = useState(false);

  async function place(word: string, art: Art) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    let r: { correct: boolean; gender: Art };
    try {
      r = (await answerArticle(lessonId, word, art, Date.now() - t0.current, keys.key(JSON.stringify([word, art])))) as { correct: boolean; gender: Art };
      keys.done();
    } catch {
      setFb({ ok: false, title: "Não deu para salvar a jogada. Tente de novo." });
      return;
    } finally {
      inFlight.current = false;
      setPending(false);
    }
    t0.current = Date.now();
    setSel(null);
    if (r.correct) {
      const rest = queue.filter((w) => w !== word);
      setQueue(rest);
      setPlaced({ ...placed, [art]: [...placed[art], word] });
      if (!missed.includes(word)) setFirst(first + 1);
      speak(`${art} ${word}`);
      setFb(rest.length
        ? { ok: true, title: `✓ ${art} ${word}` }
        : { ok: true, title: "✓ Todas no lugar.", text: `${first + (missed.includes(word) ? 0 : 1)} de ${nouns.length} de primeira.${missed.length ? ` Errou: ${missed.join(", ")}. Marque essas palavras como "Aprendendo" no leitor para revisar.` : ""}` });
    } else {
      setMissed(missed.includes(word) ? missed : [...missed, word]);
      setQueue([...queue.filter((w) => w !== word), word]);
      setShake(word);
      setFb({ ok: false, title: `✗ Não é ${art}.`, text: "A palavra volta para o fim da pilha. Tente lembrar uma frase com ela." });
    }
    requestAnimationFrame(() => pile.current?.querySelector<HTMLButtonElement>(".noun")?.focus());
  }

  return (
    <section className="panel lab-deu" aria-labelledby="h-art">
      <div className="track-head" style={{ marginBottom: 6 }}>
        <h3 id="h-art">der, die ou das?</h3>
        <span className="muted num">{nouns.length - queue.length} de {nouns.length} no lugar · {first} de primeira</span>
      </div>
      <p className="muted" style={{ fontSize: ".9375rem", marginBottom: 14 }}>Toque numa palavra e depois no artigo. No computador, também dá para arrastar.{preview ? " Modo prévia: as jogadas são corrigidas, mas não gravadas." : ""}</p>
      <div className="art-game" aria-busy={pending || undefined}>
        <div className="art-pile" ref={pile} lang="de" role="group" aria-label="Palavras para classificar">
          {queue.map((w) => (
            <button key={w} type="button" className={`noun${shake === w ? " shake" : ""}`} draggable aria-pressed={sel === w}
              onAnimationEnd={() => setShake(null)}
              onDragStart={(e) => e.dataTransfer.setData("text/plain", w)}
              onClick={() => setSel(sel === w ? null : w)}>{w}</button>
          ))}
        </div>
        <div className="art-bins">
          {(["der", "die", "das"] as const).map((a) => (
            <div key={a} className={`bin bin-${a}${over === a ? " over" : ""}`}
              onDragOver={(e) => { e.preventDefault(); setOver(a); }} onDragLeave={() => setOver(null)}
              onDrop={(e) => { e.preventDefault(); setOver(null); const w = e.dataTransfer.getData("text/plain"); if (w) place(w, a); }}>
              <button type="button" className="bin-btn" lang="de" aria-disabled={pending || undefined} onClick={() => (sel ? place(sel, a) : setFb({ ok: false, title: "Escolha uma palavra primeiro." }))}>
                {a}<small lang="pt-BR">{{ der: "masculino", die: "feminino", das: "neutro" }[a]}</small>
              </button>
              <ul lang="de" aria-label={`Palavras com ${a}`}>
                {placed[a].map((w) => <li key={w} className="new"><span className={`art art-${a}`}>{a}</span> {w}</li>)}
              </ul>
            </div>
          ))}
        </div>
        <div aria-live="polite">{fb && <div className={`feedback ${fb.ok ? "ok" : "bad"}`}><strong>{fb.title}</strong>{fb.text && <p>{fb.text}</p>}</div>}</div>
      </div>
    </section>
  );
}
