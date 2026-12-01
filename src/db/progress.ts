/**
 * Acesso ao progress.db: exposição, tentativas, cartões, revisões, palavras e o que o Painel mostra.
 * Todas as funções recebem o banco, para os testes usarem um banco temporário.
 */
import type { DatabaseSync } from "node:sqlite";
import type { Card as ContentCard, Lesson } from "../content/schemas";
import type { Catalog } from "../content/load";
import { assessmentLockedUntil, computeMastery, countedAssessment, type ConceptEvidence, type Mastery, type MasteryState } from "../learning/mastery";
import { newCardRow, review, type CardRow } from "../learning/scheduler";
import { migrate, openDb } from "./migrate";

type Discipline = "physics" | "german";
type Context = "quick_check" | "practice" | "assessment" | "interleaved";

const iso = (d: Date) => d.toISOString();
const all = <T>(db: DatabaseSync, sql: string, ...p: (string | number | null)[]) => db.prepare(sql).all(...p) as T[];
const one = <T>(db: DatabaseSync, sql: string, ...p: (string | number | null)[]) => db.prepare(sql).get(...p) as T | undefined;

/** Banco único por processo (o Next reaproveita o módulo entre requisições). */
export function getProgressDb(): DatabaseSync {
  const g = globalThis as unknown as { __wekodaProgress?: DatabaseSync };
  if (!g.__wekodaProgress) {
    const db = openDb("progress");
    migrate(db, "progress");
    g.__wekodaProgress = db;
  }
  return g.__wekodaProgress;
}

// ---------- Exposição ----------

export function recordView(db: DatabaseSync, lesson: Lesson, sectionId: string | null, now = new Date()) {
  db.prepare("INSERT INTO lesson_view(lesson_id, section_id, content_version, viewed_at) VALUES (?,?,?,?)").run(
    lesson.id, sectionId, lesson.version, iso(now),
  );
  const cur = one<{ status: string }>(db, "SELECT status FROM lesson_progress WHERE lesson_id = ?", lesson.id);
  if (!cur || cur.status === "available" || cur.status === "locked") {
    db.prepare(
      `INSERT INTO lesson_progress(lesson_id, status, last_section_id, content_version, updated_at) VALUES (?,?,?,?,?)
       ON CONFLICT(lesson_id) DO UPDATE SET status = excluded.status, last_section_id = excluded.last_section_id, updated_at = excluded.updated_at`,
    ).run(lesson.id, "in_progress", sectionId, lesson.version, iso(now));
  } else if (sectionId) {
    db.prepare("UPDATE lesson_progress SET last_section_id = ?, updated_at = ? WHERE lesson_id = ?").run(sectionId, iso(now), lesson.id);
  }
  refreshMastery(db, lesson.sections.map((s) => s.newConceptId), now);
}

// ---------- Tentativas ----------

export function recordAttempt(
  db: DatabaseSync,
  a: { exerciseId: string; conceptIds: string[]; context: Context; answer: unknown; correct: boolean; confidence: number | null; durationMs: number | null; contentVersion: number },
  now = new Date(),
): Record<string, Mastery> {
  db.prepare(
    `INSERT INTO attempt(exercise_id, concept_ids, context, answer, correct, confidence, duration_ms, content_version, attempted_at)
     VALUES (?,?,?,?,?,?,?,?,?)`,
  ).run(
    a.exerciseId, JSON.stringify(a.conceptIds), a.context, JSON.stringify(a.answer), a.correct ? 1 : 0,
    a.confidence, a.durationMs === null ? null : Math.min(Math.max(0, Math.round(a.durationMs)), 5 * 60_000),
    a.contentVersion, iso(now),
  );
  return refreshMastery(db, a.conceptIds, now);
}

function assessmentAttempts(db: DatabaseSync, exerciseId: string) {
  return all<{ correct: number; attempted_at: string }>(
    db, "SELECT correct, attempted_at FROM attempt WHERE exercise_id = ? AND context = 'assessment' ORDER BY attempted_at, id", exerciseId,
  ).map((r) => ({ exerciseId, correct: !!r.correct, at: r.attempted_at }));
}

/** Resultado da avaliação da lição: última tentativa contável de cada item (mesma regra do domínio). */
export function assessmentResult(db: DatabaseSync, lesson: Lesson) {
  const ids = lesson.assessment.map((e) => e.id);
  let correct = 0, answered = 0;
  for (const id of ids) {
    const r = countedAssessment(assessmentAttempts(db, id)).get(id);
    if (r) { answered++; correct += r.correct ? 1 : 0; }
  }
  return { total: ids.length, answered, correct };
}

/** Itens de avaliação já respondidos que ainda não podem ser refeitos: id → quando liberam (ISO). */
export function assessmentLocks(db: DatabaseSync, lesson: Lesson, now = new Date()): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of lesson.assessment) {
    const until = assessmentLockedUntil(assessmentAttempts(db, e.id).map((a) => a.at), now);
    if (until) out[e.id] = iso(until);
  }
  return out;
}

export function completeLesson(db: DatabaseSync, lesson: Lesson, now = new Date()) {
  db.prepare(
    `INSERT INTO lesson_progress(lesson_id, status, last_section_id, content_version, updated_at) VALUES (?, 'completed', NULL, ?, ?)
     ON CONFLICT(lesson_id) DO UPDATE SET status = 'completed', updated_at = excluded.updated_at`,
  ).run(lesson.id, lesson.version, iso(now));
  return addLessonCards(db, lesson, now);
}

// ---------- Cartões e revisões ----------

function insertCard(
  db: DatabaseSync,
  c: { id: string; kind: "lesson" | "word"; discipline: Discipline; lessonId: string | null; conceptIds: string[]; front: string; back: string; context: string; lang: string | null },
  now: Date,
): boolean {
  if (one(db, "SELECT 1 FROM card WHERE card_id = ?", c.id)) return false;
  db.prepare(
    "INSERT INTO card(card_id, kind, discipline, lesson_id, concept_ids, front, back, context, lang, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
  ).run(c.id, c.kind, c.discipline, c.lessonId, JSON.stringify(c.conceptIds), c.front, c.back, c.context, c.lang, iso(now));
  const r = newCardRow(c.id, now);
  db.prepare(
    `INSERT INTO card_state(card_id, due, stability, difficulty, elapsed_days, scheduled_days, learning_steps, reps, lapses, state, last_review)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(r.card_id, r.due, r.stability, r.difficulty, r.elapsed_days, r.scheduled_days, r.learning_steps, r.reps, r.lapses, r.state, r.last_review);
  return true;
}

export function addLessonCards(db: DatabaseSync, lesson: Lesson, now = new Date()): number {
  const lang = lesson.discipline === "german" ? "de" : null;
  return lesson.cards.filter((k: ContentCard) =>
    insertCard(db, { id: k.id, kind: "lesson", discipline: lesson.discipline, lessonId: lesson.id, conceptIds: k.conceptIds, front: k.front, back: k.back, context: k.context, lang }, now),
  ).length;
}

export type WordStatus = "new" | "learning" | "known" | "ignored";

export function wordStatuses(db: DatabaseSync): Record<string, WordStatus> {
  return Object.fromEntries(all<{ lemma: string; status: WordStatus }>(db, "SELECT lemma, status FROM word_status").map((r) => [r.lemma, r.status]));
}

/** Marca uma palavra. "Aprendendo" cria (ou reativa) um cartão com a frase de contexto. */
export function setWordStatus(
  db: DatabaseSync,
  w: { lemma: string; status: WordStatus; front: string; back: string; context: string },
  now = new Date(),
) {
  const cardId = `palavra-${w.lemma.toLocaleLowerCase("de-DE").replace(/[^a-z0-9äöüß]+/g, "-")}`;
  db.exec("BEGIN");
  try {
    if (w.status === "learning") {
      insertCard(db, { id: cardId, kind: "word", discipline: "german", lessonId: null, conceptIds: [], front: w.front, back: w.back, context: w.context, lang: "de" }, now);
    }
    db.prepare("UPDATE card_state SET suspended = ? WHERE card_id = ?").run(w.status === "learning" ? 0 : 1, cardId);
    db.prepare(
      `INSERT INTO word_status(lemma, status, card_id, updated_at) VALUES (?,?,?,?)
       ON CONFLICT(lemma) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`,
    ).run(w.lemma, w.status, w.status === "learning" ? cardId : null, iso(now));
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export type DueCard = { cardId: string; front: string; back: string; context: string; lang: string | null; discipline: Discipline; row: CardRow };

export function dueCards(db: DatabaseSync, now = new Date(), limit = 50): DueCard[] {
  return all<CardRow & { front: string; back: string; context: string; lang: string | null; discipline: Discipline }>(
    db,
    `SELECT s.*, c.front, c.back, c.context, c.lang, c.discipline FROM card_state s JOIN card c USING(card_id)
     WHERE s.suspended = 0 AND s.due <= ? ORDER BY s.due LIMIT ?`,
    iso(now), limit,
  ).map((r) => ({ cardId: r.card_id, front: r.front, back: r.back, context: r.context, lang: r.lang, discipline: r.discipline, row: r }));
}

export function reviewCard(db: DatabaseSync, cardId: string, rating: 1 | 2 | 3 | 4, durationMs: number | null, now = new Date()) {
  const row = one<CardRow & { created_at: string; concept_ids: string }>(
    db, "SELECT s.*, c.created_at, c.concept_ids FROM card_state s JOIN card c USING(card_id) WHERE card_id = ?", cardId,
  );
  if (!row) throw new Error(`cartão inexistente: ${cardId}`);
  const { next, elapsed } = review(row, rating, now, row.created_at);
  db.exec("BEGIN");
  try {
    db.prepare(
      `INSERT INTO review_log(card_id, rating, state_before, due_before, stability_before, difficulty_before, elapsed_days, duration_ms, reviewed_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
    ).run(cardId, rating, row.state, row.due, row.stability, row.difficulty, elapsed,
      durationMs === null ? null : Math.min(Math.max(0, Math.round(durationMs)), 5 * 60_000), iso(now));
    db.prepare(
      `UPDATE card_state SET due=?, stability=?, difficulty=?, elapsed_days=?, scheduled_days=?, learning_steps=?, reps=?, lapses=?, state=?, last_review=? WHERE card_id=?`,
    ).run(next.due, next.stability, next.difficulty, next.elapsed_days, next.scheduled_days, next.learning_steps, next.reps, next.lapses, next.state, next.last_review, cardId);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  refreshMastery(db, JSON.parse(row.concept_ids) as string[], now);
  return next;
}

// ---------- Domínio ----------

function evidenceFor(db: DatabaseSync, conceptId: string): ConceptEvidence {
  const like = `%"${conceptId}"%`;
  const viewed = !!one(
    db,
    "SELECT 1 FROM lesson_view v WHERE EXISTS (SELECT 1 FROM concept_section cs WHERE cs.lesson_id = v.lesson_id AND cs.concept_id = ?) LIMIT 1",
    conceptId,
  );
  const attempts = all<{ exercise_id: string; context: Context; correct: number; attempted_at: string }>(
    db, "SELECT exercise_id, context, correct, attempted_at FROM attempt WHERE concept_ids LIKE ?", like,
  ).map((a) => ({ exerciseId: a.exercise_id, context: a.context, correct: !!a.correct, at: a.attempted_at }));
  const reviews = all<{ rating: number; elapsed_days: number; reviewed_at: string }>(
    db, "SELECT r.rating, r.elapsed_days, r.reviewed_at FROM review_log r JOIN card c USING(card_id) WHERE c.concept_ids LIKE ?", like,
  ).map((r) => ({ rating: r.rating, elapsedDays: r.elapsed_days, at: r.reviewed_at }));
  return { viewed, attempts, reviews };
}

/** Tabela auxiliar (temporária por conexão) que liga lição → conceitos ensinados, usada para "exposto". */
export function registerCatalog(db: DatabaseSync, catalog: Catalog) {
  db.exec("CREATE TEMP TABLE IF NOT EXISTS concept_section (lesson_id TEXT NOT NULL, concept_id TEXT NOT NULL)");
  db.exec("DELETE FROM concept_section");
  const ins = db.prepare("INSERT INTO concept_section(lesson_id, concept_id) VALUES (?, ?)");
  for (const l of catalog.lessons) for (const s of l.sections) ins.run(l.id, s.newConceptId);
}

export function refreshMastery(db: DatabaseSync, conceptIds: string[], now = new Date()): Record<string, Mastery> {
  const out: Record<string, Mastery> = {};
  db.exec("CREATE TEMP TABLE IF NOT EXISTS concept_section (lesson_id TEXT NOT NULL, concept_id TEXT NOT NULL)");
  for (const id of new Set(conceptIds)) {
    const m = computeMastery(evidenceFor(db, id));
    db.prepare(
      `INSERT INTO concept_mastery(concept_id, state, score, evidence_count, updated_at) VALUES (?,?,?,?,?)
       ON CONFLICT(concept_id) DO UPDATE SET state=excluded.state, score=excluded.score, evidence_count=excluded.evidence_count, updated_at=excluded.updated_at`,
    ).run(id, m.state, m.score, m.evidence, iso(now));
    out[id] = m;
  }
  return out;
}

export function masteryStates(db: DatabaseSync): Record<string, MasteryState> {
  return Object.fromEntries(all<{ concept_id: string; state: MasteryState }>(db, "SELECT concept_id, state FROM concept_mastery").map((r) => [r.concept_id, r.state]));
}

// ---------- Painel ----------

const DAY = 86_400_000;
/** Meia-noite local de `d`, em ISO (o app roda no PC do Paulo; "hoje" é o dia local dele). */
function localMidnight(d: Date) {
  const m = new Date(d);
  m.setHours(0, 0, 0, 0);
  return m;
}

export type Dashboard = {
  due: { total: number; physics: number; german: number };
  minutesToday: number;
  goalMinutes: number;
  week: { label: string; studied: boolean; today: boolean }[];
  retention: { week: string; rate: number | null; n: number }[];
  weak: { conceptId: string; errors: number; lapses: number; attempts: number }[];
  lastLesson: { lessonId: string; sectionId: string | null; status: string } | null;
};

export function dashboard(db: DatabaseSync, now = new Date()): Dashboard {
  const due = all<{ discipline: Discipline; n: number }>(
    db, "SELECT c.discipline, COUNT(*) n FROM card_state s JOIN card c USING(card_id) WHERE s.suspended = 0 AND s.due <= ? GROUP BY c.discipline", iso(now),
  );
  const dueBy = (d: Discipline) => due.find((x) => x.discipline === d)?.n ?? 0;

  const today = localMidnight(now);
  const ms = (from: Date, to: Date) =>
    (one<{ t: number }>(db, "SELECT COALESCE(SUM(duration_ms),0) t FROM attempt WHERE attempted_at >= ? AND attempted_at < ?", iso(from), iso(to))?.t ?? 0) +
    (one<{ t: number }>(db, "SELECT COALESCE(SUM(duration_ms),0) t FROM review_log WHERE reviewed_at >= ? AND reviewed_at < ?", iso(from), iso(to))?.t ?? 0);
  const minutesToday = Math.round(ms(today, new Date(today.getTime() + DAY)) / 60_000);
  const goal = one<{ target: number }>(db, "SELECT target FROM goal WHERE kind = 'minutes_per_day' AND discipline IS NULL ORDER BY starts_on DESC LIMIT 1");

  const names = ["D", "S", "T", "Q", "Q", "S", "S"];
  const week = Array.from({ length: 7 }, (_, i) => {
    const start = new Date(today.getTime() - (6 - i) * DAY);
    const end = new Date(start.getTime() + DAY);
    const studied =
      !!one(db, "SELECT 1 FROM attempt WHERE attempted_at >= ? AND attempted_at < ? LIMIT 1", iso(start), iso(end)) ||
      !!one(db, "SELECT 1 FROM review_log WHERE reviewed_at >= ? AND reviewed_at < ? LIMIT 1", iso(start), iso(end));
    return { label: i === 6 ? "Hoje" : names[start.getDay()], studied, today: i === 6 };
  });

  const retention = Array.from({ length: 8 }, (_, i) => {
    const end = new Date(today.getTime() + DAY - (7 - i) * 7 * DAY);
    const start = new Date(end.getTime() - 7 * DAY);
    const r = one<{ n: number; ok: number }>(
      // Só revisões espaçadas (≥ 1 dia): os passos de aprendizagem do mesmo dia inflariam a taxa.
      db, "SELECT COUNT(*) n, COALESCE(SUM(rating >= 2),0) ok FROM review_log WHERE reviewed_at >= ? AND reviewed_at < ? AND elapsed_days >= 1", iso(start), iso(end),
    )!;
    return { week: `S${i + 1}`, rate: r.n ? r.ok / r.n : null, n: r.n };
  });

  const since = iso(new Date(now.getTime() - 14 * DAY));
  const counts = new Map<string, { errors: number; lapses: number; attempts: number }>();
  for (const a of all<{ concept_ids: string; correct: number }>(db, "SELECT concept_ids, correct FROM attempt WHERE attempted_at >= ?", since)) {
    for (const c of JSON.parse(a.concept_ids) as string[]) {
      const x = counts.get(c) ?? { errors: 0, lapses: 0, attempts: 0 };
      x.attempts++; if (!a.correct) x.errors++;
      counts.set(c, x);
    }
  }
  for (const r of all<{ concept_ids: string }>(db, "SELECT c.concept_ids FROM review_log r JOIN card c USING(card_id) WHERE r.rating = 1 AND r.reviewed_at >= ?", since)) {
    for (const c of JSON.parse(r.concept_ids) as string[]) {
      const x = counts.get(c) ?? { errors: 0, lapses: 0, attempts: 0 };
      x.lapses++;
      counts.set(c, x);
    }
  }
  const weak = [...counts.entries()]
    .map(([conceptId, v]) => ({ conceptId, ...v }))
    .filter((w) => w.errors + w.lapses > 0)
    .sort((a, b) => b.errors + b.lapses - (a.errors + a.lapses))
    .slice(0, 3);

  const last = one<{ lesson_id: string; last_section_id: string | null; status: string }>(
    db, "SELECT lesson_id, last_section_id, status FROM lesson_progress ORDER BY updated_at DESC LIMIT 1",
  );

  return {
    due: { total: dueBy("physics") + dueBy("german"), physics: dueBy("physics"), german: dueBy("german") },
    minutesToday,
    goalMinutes: goal?.target ?? 45,
    week,
    retention,
    weak,
    lastLesson: last ? { lessonId: last.lesson_id, sectionId: last.last_section_id, status: last.status } : null,
  };
}

export function lessonStatuses(db: DatabaseSync): Record<string, string> {
  return Object.fromEntries(all<{ lesson_id: string; status: string }>(db, "SELECT lesson_id, status FROM lesson_progress").map((r) => [r.lesson_id, r.status]));
}

export function setDailyGoal(db: DatabaseSync, minutes: number, now = new Date()) {
  db.prepare("INSERT INTO goal(kind, discipline, target, starts_on) VALUES ('minutes_per_day', NULL, ?, ?)").run(minutes, iso(now).slice(0, 10));
}

export function viewedSections(db: DatabaseSync, lessonId: string): string[] {
  return all<{ section_id: string }>(db, "SELECT DISTINCT section_id FROM lesson_view WHERE lesson_id = ? AND section_id IS NOT NULL", lessonId).map((r) => r.section_id);
}
