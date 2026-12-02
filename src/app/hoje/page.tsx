import type { Metadata } from "next";
import Link from "next/link";
import { toPublicVersion } from "../../learning/grade";
import { shownVersion, versionDay } from "../../learning/variants";
import { catalog, db, LAB } from "../../lib/data";
import { coach } from "../../lib/coach";
import { dashboard, lastVariants, seenVariants } from "../../db/progress";
import { InterleavedSet } from "../../components/InterleavedSet";
import { Recommendations } from "../../components/Recommendations";
export const metadata: Metadata = { title: "Hoje" };

/** Ciclo do dia (LEARNING_DESIGN §6): revisões → lição → prática intercalada → registro. */
export default function Hoje() {
  const now = new Date();
  const { recs, queue, interleaved } = coach(now);
  const d = dashboard(db(), now);
  const names: Record<string, string> = Object.fromEntries(catalog().tracks.flatMap((t) => t.concepts.map((c) => [c.id, c.name])));
  const left = Math.min(queue.cards.length, queue.dueTotal);
  const today = versionDay(now);
  const lastVersion = lastVariants(db(), interleaved.map((x) => x.exercise.id));
  const seenVersions = seenVariants(db(), interleaved.map((x) => x.exercise.id));
  return (
    <div className="page today-page">
      <div className="page-head">
        <div>
          <h1>Hoje</h1>
          <p>Revisões primeiro, depois a lição, depois uma rodada de prática misturada. Cada passo abaixo diz por que está aqui.</p>
        </div>
      </div>

      <section className="panel" aria-labelledby="h-reg">
        <h2 id="h-reg" className="h-card">Registro de hoje</h2>
        <dl className="kv day-kv">
          <div><dt>Prática</dt><dd className="num">{d.minutesToday} de {d.goalMinutes} min</dd></div>
          <div><dt>Revisões feitas</dt><dd className="num">{queue.doneToday}</dd></div>
          <div><dt>Revisões que faltam</dt><dd className="num">{left}</dd></div>
        </dl>
        {left > 0 && <p><Link className="btn btn-quiet" href="/revisoes">Revisar agora</Link></p>}
      </section>

      <section className="panel" aria-labelledby="h-recs">
        <h2 id="h-recs" className="h-card">O que fazer agora</h2>
        <Recommendations recs={recs} headingId="h-recs" />
      </section>

      <section id="intercalada" className="panel" aria-labelledby="h-mix">
        <h2 id="h-mix" className="h-card">Prática intercalada</h2>
        {interleaved.length >= 2 ? (
          <>
            <p className="muted">Itens de conceitos que você já praticou, misturados e com prioridade para os mais fracos. Não contam como avaliação.</p>
            <InterleavedSet conceptNames={names} items={interleaved.map(({ lessonId, discipline, exercise }) => ({
              lessonId, discipline, title: LAB[discipline].name, // sem o nome do conceito: escolher o método faz parte do exercício (P4)
              // só prática e verificação (nunca avaliação, ADR-0014 §4): sem trava diária, a mesma regra da lição e do servidor
              ex: (() => { const v = shownVersion(exercise, lastVersion.get(exercise.id), today, false, seenVersions.get(exercise.id)); return toPublicVersion(exercise.id, v.version, v.variantId); })(),
            }))} />
          </>
        ) : (
          <p className="muted">A prática intercalada aparece quando houver pelo menos dois exercícios de conceitos já praticados. Responda a prática de uma lição para começar.</p>
        )}
      </section>
    </div>
  );
}
