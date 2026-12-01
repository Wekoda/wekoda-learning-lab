import Link from "next/link";
import { catalog, conceptById, db, LAB } from "../lib/data";
import { lessonStatuses, masteryStates } from "../db/progress";
import { Legend, TrackLine } from "./Track";
import { MasteryNode } from "./MasteryNode";
import { focusConcept, lessonGate } from "../lib/plan";
import { STATE_LABEL } from "../learning/mastery";

const STATUS: Record<string, string> = { in_progress: "Em andamento", completed: "Concluída" };

export function LabPage({ discipline }: { discipline: "physics" | "german" }) {
  const { tracks, lessons } = catalog();
  const states = masteryStates(db());
  const statuses = lessonStatuses(db());
  const lab = LAB[discipline];
  const track = tracks.find((t) => t.discipline === discipline)!;
  const mine = lessons.filter((l) => l.discipline === discipline);
  return (
    <div className={`page ${lab.cls}`}>
      <div className="page-head">
        <div>
          <h1>{track.title}</h1>
          <p>{mine.length} {mine.length === 1 ? "lição disponível" : "lições disponíveis"}. Cada conceito só conta como dominado depois da avaliação e de duas revisões espaçadas.</p>
        </div>
      </div>
      <section className="panel lab-card track" aria-labelledby="h-trilha">
        <h2 id="h-trilha" className="h-card">Trilha de conceitos</h2>
        <TrackLine track={track} states={states} current={focusConcept(track, lessons, states)} />
        <Legend />
      </section>
      <section aria-labelledby="h-licoes" className="lesson-list">
        <h2 id="h-licoes" className="h-card">Lições</h2>
        <ul>
          {mine.map((l) => {
            const gate = lessonGate(l, lessons, states);
            return (
              <li key={l.id} className="panel lesson-item">
                <div>
                  <h3><Link href={`/licao/${l.id}`}>{l.title}</Link></h3>
                  <p className="muted">{l.estimatedMinutes} min · {STATUS[statuses[l.id]] ?? "Não iniciada"}{l.status !== "validated" ? " · conteúdo em rascunho" : ""}</p>
                  <ul className="concept-chips" aria-label="Conceitos desta lição">
                    {l.sections.map((s) => {
                      const st = states[s.newConceptId] ?? "unseen";
                      return <li key={s.id} className="chip"><MasteryNode state={st} />{conceptById(s.newConceptId)?.name}<span className="visually-hidden">: {STATE_LABEL[st]}</span></li>;
                    })}
                  </ul>
                  {gate.locked && <p className="warn-line">Domine antes: {gate.blocking.map((c) => conceptById(c)?.name).join(", ")}.</p>}
                </div>
                <Link className={`btn ${discipline === "physics" ? "btn-phys" : "btn-deu"}`} href={`/licao/${l.id}`} aria-label={`${statuses[l.id] ? "Continuar" : "Abrir"} ${l.title}`}>
                  {statuses[l.id] ? "Continuar" : "Abrir"}
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
