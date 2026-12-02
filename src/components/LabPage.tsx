import Link from "next/link";
import { catalog, conceptById, db, LAB, learnableLessons } from "../lib/data";
import { lessonStatuses, masteryStates } from "../db/progress";
import { Legend, TrackLine } from "./Track";
import { MasteryNode } from "./MasteryNode";
import { LessonStatusBadge, PlannedBadge } from "./LessonStatusBadge";
import { focusConcept, lessonGate } from "../lib/plan";
import { STATE_LABEL } from "../learning/mastery";
import { curriculum, isDevMode, isPublished, LESSON_STATUS_LABEL, LESSON_STATUSES, type CatalogFilter } from "../content/lifecycle";

const STATUS: Record<string, string> = { in_progress: "Em andamento", completed: "Concluída" };

/**
 * Catálogo de um laboratório: todas as lições (inclusive em construção, com o estado escrito) e os
 * conceitos da trilha ainda sem lição ("planejado"), na ordem da trilha. Filtro por estado via ?status=
 * (links comuns: funciona sem JavaScript). Só lições publicadas entram no estudo.
 */
export function LabPage({ discipline, filter }: { discipline: "physics" | "german"; filter: CatalogFilter }) {
  const { tracks, lessons } = catalog();
  const learn = learnableLessons();
  const states = masteryStates(db());
  const statuses = lessonStatuses(db());
  const lab = LAB[discipline];
  const dev = isDevMode();
  const track = tracks.find((t) => t.discipline === discipline)!;
  const mine = lessons.filter((l) => l.discipline === discipline);
  const entries = curriculum(track, mine, filter);
  const planned = curriculum(track, mine, "planned").length;
  const count = (s: string) => mine.filter((l) => l.status === s).length;
  const published = count("published");
  const filters: { value: CatalogFilter; label: string; n: number }[] = [
    { value: "active", label: "Todas", n: mine.filter((l) => l.status !== "archived").length + planned },
    ...LESSON_STATUSES.map((s) => ({ value: s, label: LESSON_STATUS_LABEL[s], n: count(s) })),
    { value: "planned", label: "Planejadas", n: planned },
  ];
  const href = (f: CatalogFilter) => (f === "active" ? `/${lab.slug}` : `/${lab.slug}?status=${f}`);
  const current = filters.find((f) => f.value === filter)!;
  return (
    <div className={`page ${lab.cls}`}>
      <div className="page-head">
        <div>
          <h1>{track.title}</h1>
          <p>
            {mine.length} {mine.length === 1 ? "lição no catálogo" : "lições no catálogo"}, {published} {published === 1 ? "publicada" : "publicadas"}; {planned} {planned === 1 ? "conceito planejado" : "conceitos planejados"} sem lição ainda.
            {" "}Só lições publicadas entram no estudo. Cada conceito só conta como dominado depois da avaliação e de duas revisões espaçadas.
          </p>
        </div>
      </div>
      <section className="panel lab-card track" aria-labelledby="h-trilha">
        <h2 id="h-trilha" className="h-card">Trilha de conceitos</h2>
        <TrackLine track={track} states={states} current={focusConcept(track, learn, states)} />
        <Legend lab={lab.cls} />
      </section>
      <section aria-labelledby="h-licoes" className="lesson-list">
        <h2 id="h-licoes" className="h-card">Estrutura curricular</h2>
        <nav aria-label="Filtrar por estado" className="status-filter">
          <ul>
            {filters.map((f) => (
              <li key={f.value}>
                <Link href={href(f.value)} aria-current={f.value === filter ? "page" : undefined}>
                  {f.label} <span className="num">({f.n})</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <p className="muted">
          {filter === "active" ? "Mostrando lições em qualquer estado, menos arquivadas, e os conceitos planejados, na ordem da trilha." : `Mostrando: ${current.label.toLowerCase()} (${current.n}).`}
        </p>
        {entries.length === 0 ? (
          <p className="panel muted">Nada neste estado. <Link href={href("active")}>Ver todas</Link>.</p>
        ) : (
          <ul>
            {entries.map((e) => {
              if (e.kind === "planned") {
                return (
                  <li key={`plan-${e.concept.id}`} className="panel lesson-item planned">
                    <div>
                      <h3>{e.concept.name}</h3>
                      <p className="item-meta"><PlannedBadge /> <span className="muted">Conceito da trilha ainda sem lição.</span></p>
                      <p className="muted">{e.concept.description}</p>
                    </div>
                  </li>
                );
              }
              const l = e.lesson;
              const live = isPublished(l);
              const gate = live ? lessonGate(l, learn, states) : null;
              const action = live ? (statuses[l.id] ? "Continuar" : "Abrir") : dev ? "Ver prévia de" : "Ver resumo de";
              return (
                <li key={l.id} className={`panel lesson-item${live ? "" : " unpublished"}`}>
                  <div>
                    <h3><Link href={`/licao/${l.id}`}>{l.title}</Link></h3>
                    <p className="item-meta">
                      <LessonStatusBadge status={l.status} />{" "}
                      <span className="muted">{l.estimatedMinutes} min · {live ? STATUS[statuses[l.id]] ?? "Não iniciada" : "fora do estudo: não grava progresso"}</span>
                    </p>
                    <ul className="concept-chips" aria-label="Conceitos desta lição">
                      {[...new Map(l.sections.map((s) => [s.newConceptId, s])).values()].map((s) => {
                        const st = states[s.newConceptId] ?? "unseen";
                        return <li key={s.id} className="chip"><MasteryNode state={st} />{conceptById(s.newConceptId)?.name}<span className="visually-hidden">: {STATE_LABEL[st]}</span></li>;
                      })}
                    </ul>
                    {gate?.locked && <p className="warn-line">Domine antes: {gate.blocking.map((c) => conceptById(c)?.name).join(", ")}.</p>}
                  </div>
                  <Link className={live ? `btn ${discipline === "physics" ? "btn-phys" : "btn-deu"}` : "btn btn-quiet"} href={`/licao/${l.id}`} aria-label={`${action} ${l.title}`}>
                    {live ? action : dev ? "Ver prévia" : "Ver resumo"}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
