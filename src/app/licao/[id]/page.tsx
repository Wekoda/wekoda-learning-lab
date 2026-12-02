import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Exercise, Lesson, Vocab } from "../../../content/schemas";
import { toPublicVersion } from "../../../learning/grade";
import { shownVersion, versionDay } from "../../../learning/variants";
import { STATE_LABEL } from "../../../learning/mastery";
import { buildLexicon, presentLine } from "../../../german/forms";
import { catalog, db, LAB, learnableLessons, lessonById } from "../../../lib/data";
import { LESSON_STATUS_HELP, lessonMode } from "../../../content/lifecycle";
import { LessonStatusBadge } from "../../../components/LessonStatusBadge";
import { assessmentLocks, lastVariants, masteryStates, seenVariants, viewedSections } from "../../../db/progress";
import { allExercises } from "../../../content/load";
import { articleGameNouns } from "../../../content/load";
import { lessonGate } from "../../../lib/plan";
import { EquationBlock } from "../../../components/Equation";
import { Markdown, parseBlocks } from "../../../components/Markdown";
import { MasteryNode } from "../../../components/MasteryNode";
import { ExerciseCard } from "../../../components/ExerciseCard";
import { ViewTracker } from "../../../components/ViewTracker";
import { FinishLesson } from "../../../components/FinishLesson";
import { Simulation } from "../../../components/Simulation";
import { Reader, type WordInfo } from "../../../components/Reader";
import { ArticleGame } from "../../../components/ArticleGame";
import { wordStatuses } from "../../../db/progress";

type Props = { params: Promise<{ id: string }>; searchParams?: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const l = lessonById((await params).id);
  return { title: l ? `${LAB[l.discipline].name}: ${l.title}` : "Lição não encontrada" };
}

function wordInfo(v: Vocab): WordInfo {
  if (v.pos === "noun") return { lemma: v.lemma, pos: v.pos, gender: v.gender, plural: v.plural, translation: v.translation };
  if (v.pos === "verb") {
    return { lemma: v.lemma, pos: v.pos, translation: v.translation, forms: presentLine(v.lemma), perfekt: `${v.perfektAux === "sein" ? "ist" : "hat"} ${v.partizip2}` };
  }
  return { lemma: v.lemma, pos: v.pos, translation: v.translation };
}

/** Lição não publicada fora do modo de desenvolvimento: aviso, objetivos, roteiro e fontes; sem exercícios. */
function LessonSummary({ lesson }: { lesson: Lesson }) {
  const lab = LAB[lesson.discipline];
  return (
    <div className={`page ${lab.cls}`}>
      <article className="reading lesson-summary">
        <div className="page-head">
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <p className="crumbs"><Link href={`/${lab.slug}`}>{lab.name}</Link><span aria-hidden="true">/</span><span>{lesson.level}</span></p>
            <h1>{lesson.title}</h1>
            <p className="item-meta"><LessonStatusBadge status={lesson.status} /> <span className="muted">{LESSON_STATUS_HELP[lesson.status]}</span></p>
          </div>
        </div>
        <div className="preview-banner" role="note">
          <strong>Esta lição ainda não está publicada.</strong>
          <p>Ela aparece no catálogo para você acompanhar a construção do currículo, mas fica fora do estudo: sem exercícios, sem progresso, sem cartões de revisão. Só lições publicadas contam.</p>
        </div>
        <section className="prose" aria-labelledby="h-por-que">
          <h2 id="h-por-que" className="h-ui">Por que importa</h2>
          <p>{lesson.whyItMatters}</p>
          <h3 className="h-ui">Objetivos planejados</h3>
          <ol className="objectives">{lesson.objectives.map((o) => <li key={o}>{o}</li>)}</ol>
          <h3 className="h-ui">Roteiro</h3>
          <ol>{lesson.sections.map((s) => <li key={s.id}>{s.title}</li>)}</ol>
          <p className="muted">{lesson.practice.length} exercícios de prática e {lesson.assessment.length} itens de avaliação, disponíveis quando a lição for publicada.</p>
        </section>
        <footer className="sources">
          <h2 className="h-card">Fontes</h2>
          <ul>
            {lesson.sourceRefs.map((r) => {
              const s = catalog().sources.find((x) => x.id === r.sourceId)!;
              return <li key={r.sourceId}><a href={s.url} rel="noreferrer" target="_blank">{s.title}</a>{r.locator ? `, ${r.locator}` : ""}. {r.summary}</li>;
            })}
          </ul>
        </footer>
      </article>
    </div>
  );
}

/**
 * Prévia: lista as versões de um item com variantes, como links `?versao=<id>` (só em modo prévia; nada é gravado).
 * Sem isso o Paulo só veria a base dos rascunhos. A avaliação continua oculta na prévia, então isto só aparece em
 * verificação rápida, aquecimento e prática.
 */
function PreviewVersions({ e, current }: { e: Exercise; current: string | null }) {
  const all = [{ id: e.id, label: "base", param: null as string | null }, ...(e.variants ?? []).map((v, i) => ({ id: v.id, label: `variante ${i + 2}`, param: v.id }))];
  return (
    <nav className="preview-versions" aria-label={`Versões do exercício ${e.id} (prévia)`}>
      <span className="muted">Prévia, versões:</span>{" "}
      {all.map((v, i) => (
        <span key={v.id}>
          {i > 0 && " · "}
          <a href={`${v.param ? `?versao=${encodeURIComponent(v.param)}` : "?"}#ex-${e.id}`} aria-current={(v.param ?? null) === current ? "true" : undefined}>{v.label}</a>
        </span>
      ))}
    </nav>
  );
}

export default async function LessonPage({ params, searchParams }: Props) {
  const lesson = lessonById((await params).id);
  if (!lesson) notFound();
  const mode = lessonMode(lesson);
  if (mode === "blocked") return <LessonSummary lesson={lesson} />;
  // Modo prévia (WEKODA_DEV_MODE=1, lição não publicada): tudo visível e corrigido, nada gravado.
  const preview = mode === "preview";
  const states = masteryStates(db());
  const today = versionDay(new Date()); // muda a ordem das alternativas da avaliação e a semente das variantes a cada dia
  const seen = new Set(preview ? [] : viewedSections(db(), lesson.id));
  const gate = lessonGate(lesson, learnableLessons(), states);
  const lab = LAB[lesson.discipline];
  const lang = lesson.discipline === "german" ? "de" : undefined;
  const names: Record<string, string> = Object.fromEntries(catalog().tracks.flatMap((t) => t.concepts.map((c) => [c.id, c.name])));
  const locks = preview ? {} : assessmentLocks(db(), lesson);
  // Reavaliação: item já tentado e liberado mostra uma versão diferente da última (semente = id + data); primeira vez,
  // a base. Item TRAVADO (avaliação respondida hoje) mostra a versão da última tentativa: a da reavaliação só aparece
  // quando o item libera (senão o aluno leria o enunciado novo um dia antes). O servidor aceita a mesma versão.
  const withVariants = allExercises(lesson).filter((e) => e.variants?.length).map((e) => e.id);
  const lastVersion = preview ? new Map<string, string | null>() : lastVariants(db(), withVariants);
  const seenVersions = preview ? new Map<string, (string | null)[]>() : seenVariants(db(), withVariants);
  // Prévia: ?versao=<id da variante> mostra aquela variante no item dela (o servidor corrige sem gravar).
  const asked = preview ? (await searchParams)?.versao : undefined;
  const previewVariant = typeof asked === "string" ? asked : null;
  const ex = (e: Exercise, context: "quick_check" | "practice" | "assessment", title?: string) => {
    const lockedUntil = context === "assessment" && !preview ? locks[e.id] : undefined;
    const picked = preview && previewVariant ? e.variants?.find((v) => v.id === previewVariant) : undefined;
    const { version, variantId } = picked ? { version: picked, variantId: picked.id } : shownVersion(e, lastVersion.get(e.id), today, !!lockedUntil, seenVersions.get(e.id));
    const card = (
      <ExerciseCard key={preview ? `${e.id}:${variantId ?? ""}` : e.id} lessonId={lesson.id} context={context} ex={toPublicVersion(e.id, version, variantId, context === "assessment" ? today : "")} lang={lang} conceptNames={names} title={title}
        lockedUntil={lockedUntil} />
    );
    if (!preview || !e.variants?.length) return card;
    return <div key={e.id}><PreviewVersions e={e} current={variantId} />{card}</div>;
  };

  // Alemão: léxico do leitor (forma → lema) e verbetes.
  const lex = buildLexicon(lesson.vocab);
  const forms = Object.fromEntries([...lex.entries()].map(([f, v]) => [f, v.lemma]));
  const words = Object.fromEntries(lesson.vocab.map((v) => [v.lemma, wordInfo(v)]));
  const initialWords = lesson.discipline === "german" && !preview ? wordStatuses(db()) : {};
  const nouns = articleGameNouns(lesson);

  const toc = [
    { id: "por-que", title: "Por que importa" },
    ...lesson.sections.map((s) => ({ id: s.id, title: s.title, seen: seen.has(s.id) })),
    ...(lesson.simulationId === "lancamento" ? [{ id: "simulacao", title: "Simulação" }] : []),
    ...(lesson.discipline === "german" && nouns.length ? [{ id: "jogo-artigos", title: "der, die, das" }] : []),
    { id: "pratica", title: "Prática" },
    { id: "avaliacao", title: "Avaliação" },
  ];

  return (
    <div className={`page ${lab.cls}`}>
      {!preview && <ViewTracker lessonId={lesson.id} sectionIds={lesson.sections.map((s) => s.id)} />}
      <div className="lesson">
        <nav className="toc" aria-label="Seções da lição">
          <span className="muted" style={{ fontSize: "var(--step--1)" }}>{lesson.estimatedMinutes} min</span>
          <ol>
            {toc.map((t) => <li key={t.id} className={"seen" in t && t.seen ? "seen" : ""}><a href={`#${t.id}`}>{t.title}{"seen" in t && t.seen && <span className="visually-hidden"> (vista)</span>}</a></li>)}
          </ol>
        </nav>

        <article className="reading">
          <div className="page-head">
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <p className="crumbs"><Link href={`/${lab.slug}`}>{lab.name}</Link><span aria-hidden="true">/</span><span>{lesson.level}</span></p>
              <h1>{lesson.title}</h1>
            </div>
            <div className="head-pills">
              {lesson.sections.map((s) => {
                const st = states[s.newConceptId] ?? "unseen";
                return <span key={s.id} className="state-pill"><MasteryNode state={st} /><span>{names[s.newConceptId]}: {STATE_LABEL[st]}</span></span>;
              })}
              {lesson.status !== "published" && <span className="item-meta"><LessonStatusBadge status={lesson.status} /> <span className="muted">{LESSON_STATUS_HELP[lesson.status]}</span></span>}
            </div>
          </div>

          {preview && (
            <div className="preview-banner" role="note">
              <strong>Modo prévia: nada é gravado.</strong>
              <p>Esta lição não está publicada. As respostas são corrigidas, mas não contam para progresso, domínio, cartões nem indicadores.</p>
            </div>
          )}

          {gate.locked && !preview && (
            <div className="feedback bad" role="note"><strong>Esta lição depende de conceitos que você ainda não dominou.</strong>
              <p>Domine antes: {gate.blocking.map((c) => names[c]).join(", ")}. Você pode ler, mas o ideal é voltar a eles primeiro.</p></div>
          )}

          <section className="prose" id="por-que" aria-labelledby="h-por-que">
            <h2 id="h-por-que" className="h-ui">Por que importa</h2>
            <p>{lesson.whyItMatters}</p>
            <h3 className="h-ui">Ao final, você consegue</h3>
            <ol className="objectives">{lesson.objectives.map((o) => <li key={o}>{o}</li>)}</ol>
            {lesson.prerequisiteConceptIds.length > 0 && (
              <div className="prereq" role="group" aria-label="Pré-requisitos"><span className="muted">Pré-requisitos:</span>
                {lesson.prerequisiteConceptIds.map((c) => {
                  const st = states[c] ?? "unseen";
                  return <span className="chip" key={c}><MasteryNode state={st} />{names[c]}<span className="visually-hidden">: {STATE_LABEL[st]}</span></span>;
                })}
              </div>
            )}
            {gate.unmeasured.length > 0 && <p className="muted" style={{ fontSize: "var(--step--1)" }}>O app ainda não tem lições para {gate.unmeasured.map((c) => names[c]).join(", ")}; se tiver dúvida neles, revise antes.</p>}
          </section>

          {lesson.activation.length > 0 && (
            <section className="panel" aria-labelledby="h-ativ">
              <h2 id="h-ativ" className="h-card">Aquecimento: lembre antes de começar</h2>
              {lesson.activation.map((e) => ex(e, "quick_check"))}
            </section>
          )}

          {lesson.sections.map((s) => (
            <section key={s.id} id={s.id} className="lesson-section" aria-labelledby={`h-${s.id}`}>
              <div className="prose">
                <h2 id={`h-${s.id}`} className="h-ui">{s.title}</h2>
                <Markdown blocks={parseBlocks(s.body)} renderQuote={lesson.discipline === "german" ? (lines, i) => (
                  <Reader uid={`${s.id}-${i}`} name={s.title} lessonId={lesson.id} paragraphs={lines} forms={forms} words={words} initial={initialWords} preview={preview} />
                ) : undefined} />
              </div>
              {s.equationIds.map((id) => <EquationBlock key={id} eq={lesson.equations.find((e) => e.id === id)!} />)}
              <div className="panel">
                <h3 className="h-card">Verificação rápida</h3>
                {s.quickCheck.map((e) => ex(e, "quick_check"))}
              </div>
            </section>
          ))}

          {lesson.simulationId === "lancamento" && <Simulation />}
          {lesson.discipline === "german" && nouns.length > 0 && <div id="jogo-artigos"><ArticleGame lessonId={lesson.id} nouns={nouns} preview={preview} /></div>}

          <section className="panel" id="pratica" aria-labelledby="h-pratica">
            <h2 id="h-pratica" className="h-card">Prática</h2>
            <p className="muted">Com explicação depois de cada resposta. Pode tentar de novo quantas vezes quiser.</p>
            {lesson.practice.map((e, i) => ex(e, "practice", `Exercício ${i + 1} de ${lesson.practice.length}`))}
          </section>

          <section className="panel assessment" id="avaliacao" aria-labelledby="h-aval">
            <h2 id="h-aval" className="h-card">Avaliação de domínio</h2>
            {preview ? (
              // Prévia: o Paulo é o único aluno; ver os itens agora estragaria a avaliação "não vista" depois de publicada.
              <div className="preview-banner" role="note">
                <strong>Avaliação oculta na prévia para não estragar a avaliação real.</strong>
                <p>{lesson.assessment.length} {lesson.assessment.length === 1 ? "item" : "itens"} de avaliação. Eles aparecem quando a lição for publicada; concluir a lição e criar cartões também.</p>
              </div>
            ) : (
              <>
                <p className="muted">Situações novas sobre os mesmos conceitos. Cada item aceita uma resposta por dia e vale a última; a meta é 80% ou mais em cada conceito.</p>
                {lesson.assessment.map((e, i) => ex(e, "assessment", `Item ${i + 1} de ${lesson.assessment.length}`))}
                <FinishLesson lessonId={lesson.id} cards={lesson.cards.length} />
              </>
            )}
          </section>

          <footer className="sources">
            <h2 className="h-card">Fontes</h2>
            <ul>
              {lesson.sourceRefs.map((r) => {
                const s = catalog().sources.find((x) => x.id === r.sourceId)!;
                return <li key={r.sourceId}><a href={s.url} rel="noreferrer" target="_blank">{s.title}</a>{r.locator ? `, ${r.locator}` : ""}. {r.summary}</li>;
              })}
            </ul>
          </footer>
        </article>
      </div>
    </div>
  );
}

