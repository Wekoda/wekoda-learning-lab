/**
 * Acesso ao progress.db: exposição, tentativas, cartões, revisões, palavras e o que o Painel mostra.
 * Todas as funções recebem o banco, para os testes usarem um banco temporário.
 */
import type { DatabaseSync } from "node:sqlite";
import type { Card as ContentCard, Lesson } from "../content/schemas";
import type { Catalog } from "../content/load";
import { isPublished, learningScope, scopeItems, wordCardId } from "../content/lifecycle";
import { computeDimensions, type ConceptDimensions, type Dimension, type ExerciseLevel } from "../learning/dimensions";
import { assessmentLockedUntil, computeMastery, countedAssessment, type ConceptEvidence, type Mastery, type MasteryState } from "../learning/mastery";
import { DEFAULT_RETENTION, newCardRow, RETENTION_RANGE, review, type CardRow } from "../learning/scheduler";
import { migrate, openDb } from "./migrate";
import { isIdempotencyKey } from "../lib/idempotency";

type Discipline = "physics" | "german";
type Context = "quick_check" | "practice" | "assessment" | "interleaved";

const iso = (d: Date) => d.toISOString();
const all = <T>(db: DatabaseSync, sql: string, ...p: (string | number | null)[]) => db.prepare(sql).all(...p) as T[];
const one = <T>(db: DatabaseSync, sql: string, ...p: (string | number | null)[]) => db.prepare(sql).get(...p) as T | undefined;

// ---------- Escopo de aprendizagem (só lições publicadas contam) ----------
//
// Tabelas temporárias (por conexão) preenchidas por registerCatalog a partir do catálogo:
// só o que pertence a lições `published` entra. Toda consulta de domínio, fila, avaliação e indicador
// filtra por elas. Dados antigos de lições não publicadas continuam no banco, só não contam.
// Sem registerCatalog as tabelas existem vazias: nada conta (falha fechada).

/** Tentativa de gravar evidência de lição não publicada. */
export class NotPublishedError extends Error {
  constructor(what: string) {
    super(`Lição não publicada: nada é gravado (${what}).`);
    this.name = "NotPublishedError";
  }
}

export function ensureScope(db: DatabaseSync) {
  db.exec(`CREATE TEMP TABLE IF NOT EXISTS concept_section (lesson_id TEXT NOT NULL, concept_id TEXT NOT NULL);
    CREATE TEMP TABLE IF NOT EXISTS scope_lesson (id TEXT PRIMARY KEY);
    CREATE TEMP TABLE IF NOT EXISTS scope_exercise (id TEXT PRIMARY KEY);
    CREATE TEMP TABLE IF NOT EXISTS scope_card (id TEXT PRIMARY KEY);
    CREATE TEMP TABLE IF NOT EXISTS scope_concept (id TEXT PRIMARY KEY);
    CREATE TEMP TABLE IF NOT EXISTS scope_item (id TEXT PRIMARY KEY, level TEXT NOT NULL, dimension TEXT NOT NULL, assessment INTEGER NOT NULL, concept_ids TEXT NOT NULL);`);
}

const IN_EX = (col = "exercise_id") => `${col} IN (SELECT id FROM scope_exercise)`;
const IN_CARD = (col = "card_id") => `${col} IN (SELECT id FROM scope_card)`;
const IN_LESSON = (col = "lesson_id") => `${col} IN (SELECT id FROM scope_lesson)`;
const IN_CONCEPT = (col = "concept_id") => `${col} IN (SELECT id FROM scope_concept)`;

const inScope = (db: DatabaseSync, table: "scope_lesson" | "scope_exercise" | "scope_card", id: string) => {
  ensureScope(db);
  return !!one(db, `SELECT 1 FROM ${table} WHERE id = ?`, id);
};
export const lessonInScope = (db: DatabaseSync, id: string) => inScope(db, "scope_lesson", id);
export const exerciseInScope = (db: DatabaseSync, id: string) => inScope(db, "scope_exercise", id);
export const cardInScope = (db: DatabaseSync, id: string) => inScope(db, "scope_card", id);

function assertPublished(db: DatabaseSync, lesson: Lesson, what: string) {
  if (!isPublished(lesson) || !lessonInScope(db, lesson.id)) throw new NotPublishedError(what);
}

/**
 * Abre o progress.db de `dataDir` (padrão: WEKODA_DATA_DIR) e aplica as migrações que faltam.
 * É o mesmo caminho do app, dos testes de persistência e de `npm run verify:persistence`:
 * reabrir um banco existente não reaplica nada (cada migração roda uma vez, registrada em _migration).
 */
export function openProgressDb(dataDir?: string): DatabaseSync {
  const db = openDb("progress", dataDir);
  migrate(db, "progress");
  return db;
}

/** Banco único por processo (o Next reaproveita o módulo entre requisições). */
export function getProgressDb(): DatabaseSync {
  const g = globalThis as unknown as { __wekodaProgress?: DatabaseSync };
  if (!g.__wekodaProgress) g.__wekodaProgress = openProgressDb();
  return g.__wekodaProgress;
}

/**
 * Roda em uma transação (ou dentro da que já está aberta): gravação + recálculo de domínio ficam juntos.
 * BEGIN IMMEDIATE pega a trava de escrita no início: a leitura que decide a gravação (versão do cartão,
 * recibo de idempotência) não pode ser feita por dois processos ao mesmo tempo.
 */
export function tx<T>(db: DatabaseSync, fn: () => T): T {
  if (db.isTransaction) return fn();
  db.exec("BEGIN IMMEDIATE");
  try {
    const r = fn();
    db.exec("COMMIT");
    return r;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

// ---------- Idempotência (ADR-0015: proteção contra respostas e registros duplicados) ----------

/** A mesma chave de idempotência chegou para outra ação ou outro alvo. */
export class IdempotencyConflictError extends Error {
  constructor() {
    super("Chave de idempotência já usada em outra ação.");
    this.name = "IdempotencyConflictError";
  }
}

export type Receipt = { key: string; action: string; subject: string };

/**
 * Resposta de uma ação que não gravou nada (item travado, versão velha do exercício, avaliação incompleta):
 * `idempotent` devolve o resultado SEM gravar recibo e desfaz a transação. Assim a mesma chave, reenviada depois
 * (quando a situação mudou), é avaliada de novo em vez de devolver para sempre a recusa antiga.
 */
export class NoReceipt<T> {
  constructor(readonly result: T) {}
}
export const noReceipt = <T>(result: T) => new NoReceipt(result);

/**
 * Executa `fn` (que grava) uma única vez por chave. A chave é gravada em action_receipt na MESMA transação
 * da gravação: se `fn` falha, nada fica, nem a chave. Repetir a chave devolve o resultado guardado
 * (`replayed: true`) sem gravar de novo. Chave fora do formato UUID é recusada antes de abrir a transação.
 * Se `fn` devolve `noReceipt(x)`, a transação é desfeita e `x` volta sem recibo (`recorded: false`).
 */
export function idempotent<T>(db: DatabaseSync, r: Receipt, fn: () => T | NoReceipt<T>, now = new Date()): { result: T; replayed: boolean; recorded: boolean } {
  if (!isIdempotencyKey(r.key)) throw new Error("Chave de idempotência inválida.");
  try {
    return tx(db, () => {
      const prev = one<{ action: string; subject: string; result_json: string }>(db, "SELECT action, subject, result_json FROM action_receipt WHERE key = ?", r.key);
      if (prev) {
        if (prev.action !== r.action || prev.subject !== r.subject) throw new IdempotencyConflictError();
        return { result: JSON.parse(prev.result_json) as T, replayed: true, recorded: true };
      }
      const result = fn();
      // lançar desfaz a transação (tx faz ROLLBACK): nada do que fn tenha feito fica, nem a chave
      if (result instanceof NoReceipt) throw result;
      db.prepare("INSERT INTO action_receipt(key, action, subject, created_at, result_json) VALUES (?,?,?,?,?)").run(
        r.key, r.action, r.subject, iso(now), JSON.stringify(result ?? null),
      );
      return { result, replayed: false, recorded: true };
    });
  } catch (e) {
    if (e instanceof NoReceipt) return { result: e.result as T, replayed: false, recorded: false };
    throw e;
  }
}

// ---------- Exposição ----------

export function recordView(db: DatabaseSync, lesson: Lesson, sectionId: string | null, now = new Date()) {
  assertPublished(db, lesson, "a visualização");
  tx(db, () => recordViewTx(db, lesson, sectionId, now));
}

/**
 * Exposição: no máximo uma linha por lição e seção (ou abertura, seção nula) por dia local.
 * Nada lê a quantidade de visitas (domínio só usa "viu ou não"; o sumário usa as seções vistas),
 * então repetir a visita no mesmo dia não acrescenta informação, só linhas.
 */
function recordViewTx(db: DatabaseSync, lesson: Lesson, sectionId: string | null, now: Date) {
  const seenToday = one(
    db, "SELECT 1 FROM lesson_view WHERE lesson_id = ? AND section_id IS ? AND viewed_at >= ? AND viewed_at < ? LIMIT 1",
    lesson.id, sectionId, iso(localMidnight(now)), iso(dayStart(now, 1)),
  );
  if (!seenToday) {
    db.prepare("INSERT INTO lesson_view(lesson_id, section_id, content_version, viewed_at) VALUES (?,?,?,?)").run(
      lesson.id, sectionId, lesson.version, iso(now),
    );
  }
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
  a: {
    exerciseId: string; conceptIds: string[]; context: Context; answer: unknown; correct: boolean; confidence: number | null; durationMs: number | null; contentVersion: number;
    /** Variante mostrada e corrigida (null/ausente = versão base). A tentativa conta sempre para o item base. */
    variantId?: string | null;
  },
  now = new Date(),
): Record<string, Mastery> {
  if (!exerciseInScope(db, a.exerciseId)) throw new NotPublishedError("a tentativa");
  return tx(db, () => {
  db.prepare(
    `INSERT INTO attempt(exercise_id, concept_ids, context, answer, correct, confidence, duration_ms, content_version, attempted_at, variant_id)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    a.exerciseId, JSON.stringify(a.conceptIds), a.context, JSON.stringify(a.answer), a.correct ? 1 : 0,
    a.confidence, a.durationMs === null ? null : Math.min(Math.max(0, Math.round(a.durationMs)), 5 * 60_000),
    a.contentVersion, iso(now), a.variantId ?? null,
  );
  return refreshMastery(db, a.conceptIds, now);
  });
}

/**
 * Versão usada na tentativa mais recente de cada item (só itens do escopo): id → variant_id (null = base).
 * Item sem tentativa não aparece no mapa (primeira tentativa: versão base).
 */
export function lastVariants(db: DatabaseSync, exerciseIds: string[]): Map<string, string | null> {
  ensureScope(db);
  const out = new Map<string, string | null>();
  const st = db.prepare(`SELECT variant_id FROM attempt WHERE exercise_id = ? AND ${IN_EX()} ORDER BY attempted_at DESC, id DESC LIMIT 1`);
  for (const id of new Set(exerciseIds)) {
    const r = st.get(id) as { variant_id: string | null } | undefined;
    if (r) out.set(id, r.variant_id);
  }
  return out;
}

/**
 * Versões já usadas de cada item (só itens do escopo), da mais recente para a mais antiga, sem repetição
 * (null = base). Serve para a reavaliação preferir uma versão ainda não vista (selectVersion).
 */
export function seenVariants(db: DatabaseSync, exerciseIds: string[]): Map<string, (string | null)[]> {
  ensureScope(db);
  const out = new Map<string, (string | null)[]>();
  const st = db.prepare(
    `SELECT variant_id, MAX(attempted_at) AS t, MAX(id) AS i FROM attempt WHERE exercise_id = ? AND ${IN_EX()} GROUP BY variant_id ORDER BY t DESC, i DESC`,
  );
  for (const id of new Set(exerciseIds)) {
    const rows = st.all(id) as { variant_id: string | null }[];
    if (rows.length) out.set(id, rows.map((r) => r.variant_id));
  }
  return out;
}

function assessmentAttempts(db: DatabaseSync, exerciseId: string) {
  return all<{ correct: number; attempted_at: string }>(
    db, `SELECT correct, attempted_at FROM attempt WHERE exercise_id = ? AND context = 'assessment' AND ${IN_EX()} ORDER BY attempted_at, id`, exerciseId,
  ).map((r) => ({ exerciseId, correct: !!r.correct, at: r.attempted_at }));
}

/** Resultado da avaliação da lição: última tentativa contável de cada item (mesma regra do domínio). */
export function assessmentResult(db: DatabaseSync, lesson: Lesson) {
  const ids = lesson.assessment.map((e) => e.id);
  let correct = 0, answered = 0;
  const byConcept: Record<string, { total: number; correct: number }> = {};
  for (const e of lesson.assessment) {
    const r = countedAssessment(assessmentAttempts(db, e.id)).get(e.id);
    if (r) { answered++; correct += r.correct ? 1 : 0; }
    for (const c of e.conceptIds) {
      byConcept[c] ??= { total: 0, correct: 0 };
      byConcept[c].total++;
      if (r?.correct) byConcept[c].correct++;
    }
  }
  return { total: ids.length, answered, correct, byConcept };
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
  assertPublished(db, lesson, "a conclusão");
  return tx(db, () => {
  // lição já concluída: não muda nada (nem a data, que ordena "continuar de onde parou"); cartões existentes não duplicam
  db.prepare(
    `INSERT INTO lesson_progress(lesson_id, status, last_section_id, content_version, updated_at) VALUES (?, 'completed', NULL, ?, ?)
     ON CONFLICT(lesson_id) DO UPDATE SET status = 'completed', updated_at = excluded.updated_at WHERE lesson_progress.status <> 'completed'`,
  ).run(lesson.id, lesson.version, iso(now));
  return addLessonCards(db, lesson, now);
  });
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
  assertPublished(db, lesson, "o cartão");
  const lang = lesson.discipline === "german" ? "de" : null;
  return lesson.cards.filter((k: ContentCard) =>
    insertCard(db, { id: k.id, kind: "lesson", discipline: lesson.discipline, lessonId: lesson.id, conceptIds: k.conceptIds, front: k.front, back: k.back, context: k.context, lang }, now),
  ).length;
}

export type WordStatus = "new" | "learning" | "known" | "ignored";

export { wordCardId };

/** Estados das palavras do leitor, só de lemas do vocabulário de lições publicadas (o cartão da palavra está no escopo). */
export function wordStatuses(db: DatabaseSync): Record<string, WordStatus> {
  ensureScope(db);
  const scoped = new Set(all<{ id: string }>(db, "SELECT id FROM scope_card").map((r) => r.id));
  return Object.fromEntries(
    all<{ lemma: string; status: WordStatus }>(db, "SELECT lemma, status FROM word_status")
      .filter((r) => scoped.has(wordCardId(r.lemma)))
      .map((r) => [r.lemma, r.status]),
  );
}

/** Marca uma palavra. "Aprendendo" cria (ou reativa) um cartão com a frase de contexto. */
export function setWordStatus(
  db: DatabaseSync,
  w: { lemma: string; status: WordStatus; front: string; back: string; context: string; conceptIds?: string[] },
  now = new Date(),
) {
  const cardId = wordCardId(w.lemma);
  // só palavras do vocabulário de lições publicadas
  if (!cardInScope(db, cardId)) throw new NotPublishedError("a palavra");
  tx(db, () => {
    if (w.status === "learning") {
      insertCard(db, { id: cardId, kind: "word", discipline: "german", lessonId: null, conceptIds: w.conceptIds ?? [], front: w.front, back: w.back, context: w.context, lang: "de" }, now);
    }
    db.prepare("UPDATE card_state SET suspended = ? WHERE card_id = ?").run(w.status === "learning" ? 0 : 1, cardId);
    db.prepare(
      `INSERT INTO word_status(lemma, status, card_id, updated_at) VALUES (?,?,?,?)
       ON CONFLICT(lemma) DO UPDATE SET status = excluded.status, card_id = COALESCE(excluded.card_id, word_status.card_id), updated_at = excluded.updated_at`,
    ).run(w.lemma, w.status, w.status === "learning" ? cardId : null, iso(now));
  });
}

export type DueCard = { cardId: string; front: string; back: string; context: string; lang: string | null; discipline: Discipline; group: string | null; kind: "lesson" | "word"; row: CardRow };

export function dueCards(db: DatabaseSync, now = new Date(), limit = 50): DueCard[] {
  return all<CardRow & { front: string; back: string; context: string; lang: string | null; discipline: Discipline; lesson_id: string | null; kind: "lesson" | "word" }>(
    db,
    `SELECT s.*, c.front, c.back, c.context, c.lang, c.discipline, c.lesson_id, c.kind FROM card_state s JOIN card c USING(card_id)
     WHERE s.suspended = 0 AND s.due <= ? AND ${IN_CARD()} ORDER BY s.due LIMIT ?`,
    iso(now), limit,
  ).map((r) => ({ cardId: r.card_id, front: r.front, back: r.back, context: r.context, lang: r.lang, discipline: r.discipline, group: r.lesson_id ?? "palavras", kind: r.kind, row: r }));
}

/** O cartão mudou desde que o navegador o mostrou (nota repetida, outra aba): nada é gravado. */
export class StaleCardError extends Error {
  constructor(cardId: string) {
    super(`O cartão ${cardId} já foi avaliado; recarregue a fila.`);
    this.name = "StaleCardError";
  }
}

/** Versão do cartão que o navegador viu: `reps` e `last_review` de card_state. */
export type CardVersion = { reps: number; lastReview: string | null };

/**
 * Grava a nota de um cartão. Com `expected`, só grava se o cartão ainda está na versão que o navegador viu
 * (guarda natural contra a mesma revisão gravada duas vezes). Leitura, conferência, review_log, card_state e
 * recálculo de domínio ficam na mesma transação.
 */
export function reviewCard(db: DatabaseSync, cardId: string, rating: 1 | 2 | 3 | 4, durationMs: number | null, now = new Date(), expected?: CardVersion) {
  if (!one(db, "SELECT 1 FROM card_state WHERE card_id = ?", cardId)) throw new Error(`cartão inexistente: ${cardId}`);
  if (!cardInScope(db, cardId)) throw new NotPublishedError("a revisão");
  return tx(db, () => {
    const row = one<CardRow & { created_at: string; concept_ids: string }>(
      db, "SELECT s.*, c.created_at, c.concept_ids FROM card_state s JOIN card c USING(card_id) WHERE card_id = ?", cardId,
    );
    if (!row) throw new Error(`cartão inexistente: ${cardId}`);
    if (expected && (row.reps !== expected.reps || row.last_review !== expected.lastReview)) throw new StaleCardError(cardId);
    const { next, elapsed } = review(row, rating, now, row.created_at, getSettings(db).desiredRetention);
    db.prepare(
      `INSERT INTO review_log(card_id, rating, state_before, due_before, stability_before, difficulty_before, elapsed_days, duration_ms, reviewed_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
    ).run(cardId, rating, row.state, row.due, row.stability, row.difficulty, elapsed,
      durationMs === null ? null : Math.min(Math.max(0, Math.round(durationMs)), 5 * 60_000), iso(now));
    db.prepare(
      `UPDATE card_state SET due=?, stability=?, difficulty=?, elapsed_days=?, scheduled_days=?, learning_steps=?, reps=?, lapses=?, state=?, last_review=? WHERE card_id=?`,
    ).run(next.due, next.stability, next.difficulty, next.elapsed_days, next.scheduled_days, next.learning_steps, next.reps, next.lapses, next.state, next.last_review, cardId);
    refreshMastery(db, JSON.parse(row.concept_ids) as string[], now);
    return next;
  });
}

// ---------- Domínio ----------

function evidenceFor(db: DatabaseSync, conceptId: string): ConceptEvidence {
  ensureScope(db);
  const like = `%"${conceptId}"%`;
  const viewed = !!one(
    db,
    "SELECT 1 FROM lesson_view v WHERE EXISTS (SELECT 1 FROM concept_section cs WHERE cs.lesson_id = v.lesson_id AND cs.concept_id = ?) LIMIT 1",
    conceptId,
  );
  const attempts = all<{ exercise_id: string; context: Context; correct: number; attempted_at: string }>(
    db, `SELECT exercise_id, context, correct, attempted_at FROM attempt WHERE concept_ids LIKE ? AND ${IN_EX()}`, like,
  ).map((a) => ({ exerciseId: a.exercise_id, context: a.context, correct: !!a.correct, at: a.attempted_at }));
  const reviews = all<{ rating: number; elapsed_days: number; reviewed_at: string }>(
    db, `SELECT r.rating, r.elapsed_days, r.reviewed_at FROM review_log r JOIN card c USING(card_id) WHERE c.concept_ids LIKE ? AND ${IN_CARD()}`, like,
  ).map((r) => ({ rating: r.rating, elapsedDays: r.elapsed_days, at: r.reviewed_at }));
  const transferItems = all<{ id: string }>(
    db, "SELECT id FROM scope_item WHERE assessment = 1 AND level = 'transfer' AND concept_ids LIKE ?", like,
  ).map((r) => r.id);
  return { viewed, attempts, reviews, transferItems };
}

/**
 * Memorização, compreensão e aplicação de cada conceito (src/learning/dimensions.ts), só com evidência de
 * lições publicadas: tentativas de exercícios do escopo (nível e dimensão vêm de scope_item: `evidence` do exercício
 * ou a regra pelo nível; jogadas do jogo de artigos = memorização) e revisões de cartões do escopo.
 * Sem `conceptIds`, calcula para todos os conceitos do escopo.
 */
export function conceptDimensions(db: DatabaseSync, conceptIds?: string[]): Record<string, ConceptDimensions> {
  ensureScope(db);
  const ids = conceptIds ?? all<{ id: string }>(db, "SELECT id FROM scope_concept").map((r) => r.id);
  const out: Record<string, ConceptDimensions> = {};
  for (const id of ids) {
    const like = `%"${id}"%`;
    const attempts = all<{ exercise_id: string; level: ExerciseLevel; dimension: Dimension; correct: number; attempted_at: string }>(
      db, `SELECT a.exercise_id, i.level, i.dimension, a.correct, a.attempted_at FROM attempt a JOIN scope_item i ON i.id = a.exercise_id WHERE a.concept_ids LIKE ?`, like,
    ).map((a) => ({ exerciseId: a.exercise_id, level: a.level, evidence: a.dimension, correct: !!a.correct, at: a.attempted_at }));
    const cardRows = all<{ card_id: string; stability: number }>(
      db, `SELECT c.card_id, s.stability FROM card c JOIN card_state s USING(card_id) WHERE c.concept_ids LIKE ? AND ${IN_CARD("c.card_id")}`, like,
    );
    const cards = cardRows.map((c) => ({
      cardId: c.card_id, stability: c.stability,
      reviews: all<{ rating: number; elapsed_days: number; reviewed_at: string }>(db, "SELECT rating, elapsed_days, reviewed_at FROM review_log WHERE card_id = ?", c.card_id)
        .map((r) => ({ rating: r.rating, elapsedDays: r.elapsed_days, at: r.reviewed_at })),
    }));
    const avail = (d: Dimension) => one<{ n: number }>(db, "SELECT COUNT(*) n FROM scope_item WHERE concept_ids LIKE ? AND dimension = ?", like, d)!.n;
    out[id] = computeDimensions({ attempts, cards, available: { memorization: avail("memorization"), comprehension: avail("comprehension"), application: avail("application") } });
  }
  return out;
}

/**
 * Prepara as tabelas temporárias (por conexão) a partir do catálogo: lição → conceitos ensinados (para "exposto")
 * e o escopo de aprendizagem (só lições publicadas). Depois recalcula o domínio em cache dos conceitos que já
 * têm estado, para evidência de lição não publicada sair do domínio sem apagar nada (sem registrar evento:
 * é correção do cache, não mudança de desempenho).
 */
export function registerCatalog(db: DatabaseSync, catalog: Catalog, now = new Date()) {
  ensureScope(db);
  const scope = learningScope(catalog);
  tx(db, () => {
    for (const t of ["concept_section", "scope_lesson", "scope_exercise", "scope_card", "scope_concept", "scope_item"]) db.exec(`DELETE FROM ${t}`);
    const ins = db.prepare("INSERT INTO concept_section(lesson_id, concept_id) VALUES (?, ?)");
    for (const l of catalog.lessons.filter(isPublished)) for (const s of l.sections) ins.run(l.id, s.newConceptId);
    const fill = (table: string, ids: string[]) => {
      const st = db.prepare(`INSERT OR IGNORE INTO ${table}(id) VALUES (?)`);
      for (const id of ids) st.run(id);
    };
    fill("scope_lesson", scope.lessons);
    fill("scope_exercise", scope.exercises);
    fill("scope_card", scope.cards);
    fill("scope_concept", scope.concepts);
    const item = db.prepare("INSERT OR IGNORE INTO scope_item(id, level, dimension, assessment, concept_ids) VALUES (?,?,?,?,?)");
    for (const i of scopeItems(catalog)) item.run(i.id, i.level, i.dimension, i.assessment ? 1 : 0, JSON.stringify(i.conceptIds));
    const cached = all<{ concept_id: string }>(db, "SELECT concept_id FROM concept_mastery").map((r) => r.concept_id);
    refreshMastery(db, cached, now, { log: false });
  });
}

export function refreshMastery(db: DatabaseSync, conceptIds: string[], now = new Date(), opts: { log?: boolean } = {}): Record<string, Mastery> {
  const out: Record<string, Mastery> = {};
  ensureScope(db);
  for (const id of new Set(conceptIds)) {
    const m = computeMastery(evidenceFor(db, id));
    const prev = one<{ state: MasteryState }>(db, "SELECT state FROM concept_mastery WHERE concept_id = ?", id)?.state ?? null;
    if (prev !== m.state && opts.log !== false) {
      db.prepare("INSERT INTO mastery_event(concept_id, from_state, to_state, at) VALUES (?,?,?,?)").run(id, prev, m.state, iso(now));
    }
    db.prepare(
      `INSERT INTO concept_mastery(concept_id, state, score, evidence_count, updated_at) VALUES (?,?,?,?,?)
       ON CONFLICT(concept_id) DO UPDATE SET state=excluded.state, score=excluded.score, evidence_count=excluded.evidence_count, updated_at=excluded.updated_at`,
    ).run(id, m.state, m.score, m.evidence, iso(now));
    out[id] = m;
  }
  return out;
}

/**
 * Confere o domínio em cache (concept_mastery) contra o cálculo a partir da evidência (attempt + review_log).
 * Devolve as diferenças em texto (vazio = tudo confere). Usado na verificação de persistência.
 */
export function computeStoredVsFresh(db: DatabaseSync, conceptIds: string[]): string[] {
  ensureScope(db);
  const out: string[] = [];
  for (const id of conceptIds) {
    const fresh = computeMastery(evidenceFor(db, id));
    const stored = one<{ state: string; score: number; evidence_count: number }>(db, "SELECT state, score, evidence_count FROM concept_mastery WHERE concept_id = ?", id);
    if (!stored || stored.state !== fresh.state || Math.abs(stored.score - fresh.score) > 1e-9 || stored.evidence_count !== fresh.evidence) {
      out.push(`${id}: guardado ${stored ? `${stored.state}/${stored.score}/${stored.evidence_count}` : "nada"}, calculado ${fresh.state}/${fresh.score}/${fresh.evidence}`);
    }
  }
  return out;
}

export function masteryStates(db: DatabaseSync): Record<string, MasteryState> {
  ensureScope(db);
  return Object.fromEntries(all<{ concept_id: string; state: MasteryState }>(db, `SELECT concept_id, state FROM concept_mastery WHERE ${IN_CONCEPT()}`).map((r) => [r.concept_id, r.state]));
}

// ---------- Painel ----------

const DAY = 86_400_000;
/** Meia-noite local de `d`, em ISO (o app roda no PC do Paulo; "hoje" é o dia local dele). */
/** Meia-noite local n dias depois (n negativo = antes). Conta no calendário, então dias de 23 ou 25 h (horário de verão) não deslocam a janela. */
function dayStart(d: Date, n = 0) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}
function localMidnight(d: Date) {
  const m = new Date(d);
  m.setHours(0, 0, 0, 0);
  return m;
}

export type Dashboard = {
  due: { total: number; physics: number; german: number };
  minutesToday: number;
  goalMinutes: number;
  week: { label: string; full: string; studied: boolean; today: boolean }[];
  retention: { week: string; rate: number | null; n: number }[];
  weak: { conceptId: string; errors: number; lapses: number; attempts: number }[];
  lastLesson: { lessonId: string; sectionId: string | null; status: string } | null;
};

export function dashboard(db: DatabaseSync, now = new Date()): Dashboard {
  ensureScope(db);
  const due = all<{ discipline: Discipline; n: number }>(
    db, `SELECT c.discipline, COUNT(*) n FROM card_state s JOIN card c USING(card_id) WHERE s.suspended = 0 AND s.due <= ? AND ${IN_CARD()} GROUP BY c.discipline`, iso(now),
  );
  const dueBy = (d: Discipline) => due.find((x) => x.discipline === d)?.n ?? 0;

  const today = localMidnight(now);
  const ms = (from: Date, to: Date) =>
    (one<{ t: number }>(db, `SELECT COALESCE(SUM(duration_ms),0) t FROM attempt WHERE attempted_at >= ? AND attempted_at < ? AND ${IN_EX()}`, iso(from), iso(to))?.t ?? 0) +
    (one<{ t: number }>(db, `SELECT COALESCE(SUM(duration_ms),0) t FROM review_log WHERE reviewed_at >= ? AND reviewed_at < ? AND ${IN_CARD()}`, iso(from), iso(to))?.t ?? 0);
  const minutesToday = Math.round(ms(today, dayStart(today, 1)) / 60_000);
  const goal = { target: getSettings(db).minutesPerDay };

  const names = ["D", "S", "T", "Q", "Q", "S", "S"];
  const week = Array.from({ length: 7 }, (_, i) => {
    const start = dayStart(today, i - 6);
    const end = dayStart(today, i - 5);
    const studied =
      !!one(db, `SELECT 1 FROM attempt WHERE attempted_at >= ? AND attempted_at < ? AND ${IN_EX()} LIMIT 1`, iso(start), iso(end)) ||
      !!one(db, `SELECT 1 FROM review_log WHERE reviewed_at >= ? AND reviewed_at < ? AND ${IN_CARD()} LIMIT 1`, iso(start), iso(end));
    return { label: i === 6 ? "Hoje" : names[start.getDay()], full: i === 6 ? "Hoje" : start.toLocaleDateString("pt-BR", { weekday: "long" }), studied, today: i === 6 };
  });

  const retention = Array.from({ length: 8 }, (_, i) => {
    const end = dayStart(today, 1 - (7 - i) * 7);
    const start = dayStart(end, -7);
    const r = one<{ n: number; ok: number }>(
      // Só revisões espaçadas (≥ 1 dia): os passos de aprendizagem do mesmo dia inflariam a taxa.
      db, `SELECT COUNT(*) n, COALESCE(SUM(rating >= 2),0) ok FROM review_log WHERE reviewed_at >= ? AND reviewed_at < ? AND elapsed_days >= 1 AND ${IN_CARD()}`, iso(start), iso(end),
    )!;
    return { week: `S${i + 1}`, rate: r.n ? r.ok / r.n : null, n: r.n };
  });

  const since = iso(new Date(now.getTime() - 14 * DAY));
  const counts = new Map<string, { errors: number; lapses: number; attempts: number }>();
  for (const a of all<{ concept_ids: string; correct: number }>(db, `SELECT concept_ids, correct FROM attempt WHERE attempted_at >= ? AND ${IN_EX()}`, since)) {
    for (const c of JSON.parse(a.concept_ids) as string[]) {
      const x = counts.get(c) ?? { errors: 0, lapses: 0, attempts: 0 };
      x.attempts++; if (!a.correct) x.errors++;
      counts.set(c, x);
    }
  }
  for (const r of all<{ concept_ids: string }>(db, `SELECT c.concept_ids FROM review_log r JOIN card c USING(card_id) WHERE r.rating = 1 AND r.reviewed_at >= ? AND ${IN_CARD()}`, since)) {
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
    db, `SELECT lesson_id, last_section_id, status FROM lesson_progress WHERE ${IN_LESSON()} ORDER BY updated_at DESC LIMIT 1`,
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
  ensureScope(db);
  return Object.fromEntries(all<{ lesson_id: string; status: string }>(db, `SELECT lesson_id, status FROM lesson_progress WHERE ${IN_LESSON()}`).map((r) => [r.lesson_id, r.status]));
}

/** Data local AAAA-MM-DD (o app roda no PC do Paulo). */
function localDate(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function setDailyGoal(db: DatabaseSync, minutes: number, now = new Date()) {
  setGoal(db, "minutes_per_day", minutes, now);
}

function setGoal(db: DatabaseSync, kind: "minutes_per_day" | "concepts_per_week" | "reviews_per_day", target: number, now: Date) {
  db.prepare("INSERT INTO goal(kind, discipline, target, starts_on) VALUES (?, NULL, ?, ?)").run(kind, target, localDate(now));
}

function goalOf(db: DatabaseSync, kind: string): number | null {
  return one<{ target: number }>(db, "SELECT target FROM goal WHERE kind = ? AND discipline IS NULL ORDER BY starts_on DESC, id DESC LIMIT 1", kind)?.target ?? null;
}

// ---------- Ajustes (Fase 6) ----------

export type Settings = { desiredRetention: number; reviewCap: number; minutesPerDay: number; conceptsPerWeek: number };
export const DEFAULT_SETTINGS: Settings = { desiredRetention: DEFAULT_RETENTION, reviewCap: 60, minutesPerDay: 45, conceptsPerWeek: 2 };

export function getSettings(db: DatabaseSync): Settings {
  const r = one<{ value: string }>(db, "SELECT value FROM setting WHERE key = 'desired_retention'");
  const retention = r ? Number(JSON.parse(r.value)) : DEFAULT_SETTINGS.desiredRetention;
  return {
    desiredRetention: Number.isFinite(retention) ? Math.min(RETENTION_RANGE[1], Math.max(RETENTION_RANGE[0], retention)) : DEFAULT_SETTINGS.desiredRetention,
    reviewCap: goalOf(db, "reviews_per_day") ?? DEFAULT_SETTINGS.reviewCap,
    minutesPerDay: goalOf(db, "minutes_per_day") ?? DEFAULT_SETTINGS.minutesPerDay,
    conceptsPerWeek: goalOf(db, "concepts_per_week") ?? DEFAULT_SETTINGS.conceptsPerWeek,
  };
}

export function saveSettings(db: DatabaseSync, s: Settings, now = new Date()) {
  tx(db, () => {
    const cur = getSettings(db);
    if (s.desiredRetention !== cur.desiredRetention) {
      db.prepare(
        "INSERT INTO setting(key, value, updated_at) VALUES ('desired_retention', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
      ).run(JSON.stringify(s.desiredRetention), iso(now));
    }
    if (s.reviewCap !== cur.reviewCap) setGoal(db, "reviews_per_day", s.reviewCap, now);
    if (s.minutesPerDay !== cur.minutesPerDay) setGoal(db, "minutes_per_day", s.minutesPerDay, now);
    if (s.conceptsPerWeek !== cur.conceptsPerWeek) setGoal(db, "concepts_per_week", s.conceptsPerWeek, now);
  });
}

export function viewedSections(db: DatabaseSync, lessonId: string): string[] {
  ensureScope(db);
  return all<{ section_id: string }>(db, `SELECT DISTINCT section_id FROM lesson_view WHERE lesson_id = ? AND section_id IS NOT NULL AND ${IN_LESSON()}`, lessonId).map((r) => r.section_id);
}

// ---------- Fase 6: fila diária, histórico e evidência para recomendações ----------

/** Cartões distintos revisados hoje (dia local). */
export function reviewedToday(db: DatabaseSync, now = new Date()): number {
  const start = localMidnight(now);
  ensureScope(db);
  return one<{ n: number }>(db, `SELECT COUNT(DISTINCT card_id) n FROM review_log WHERE reviewed_at >= ? AND ${IN_CARD()}`, iso(start))?.n ?? 0;
}

/**
 * Fila do dia (LEARNING_DESIGN §6): revisões vencidas, limitadas pela meta diária para não virar dívida,
 * intercaladas entre disciplinas e sem dois cartões seguidos da mesma lição quando possível (P4).
 */
export function dailyQueue(db: DatabaseSync, now = new Date()): { cards: DueCard[]; dueTotal: number; cap: number; doneToday: number } {
  const cap = getSettings(db).reviewCap;
  const doneToday = reviewedToday(db, now);
  const all_ = dueCards(db, now, 500);
  const dueTotal = one<{ n: number }>(db, `SELECT COUNT(*) n FROM card_state WHERE suspended = 0 AND due <= ? AND ${IN_CARD()}`, iso(now))?.n ?? 0;
  const room = Math.max(0, cap - doneToday);
  // cartões em aprendizagem/reaprendizagem (state 1 e 3) não esperam o dia seguinte: o limite vale só para revisões
  const learning = all_.filter((c) => c.row.state === 1 || c.row.state === 3);
  const review = all_.filter((c) => !(c.row.state === 1 || c.row.state === 3));
  const take = [...learning, ...review.slice(0, Math.max(0, room - learning.length))];
  return { cards: interleave(take), dueTotal, cap, doneToday };
}

/** Intercala: alterna disciplina e evita repetir o mesmo grupo (lição) em seguida, mantendo a ordem de vencimento dentro de cada grupo. */
export function interleave<T extends { discipline: string; group?: string | null; cardId?: string }>(items: T[]): T[] {
  const byDisc = new Map<string, T[]>();
  for (const it of items) byDisc.set(it.discipline, [...(byDisc.get(it.discipline) ?? []), it]);
  const out: T[] = [];
  let last: T | undefined;
  while (out.length < items.length) {
    const queues = [...byDisc.values()].filter((q) => q.length);
    // prefere outra disciplina; dentro dela, o primeiro item de grupo diferente do anterior
    queues.sort((a, b) => (a[0].discipline === last?.discipline ? 1 : 0) - (b[0].discipline === last?.discipline ? 1 : 0) || b.length - a.length);
    const q = queues[0];
    const idx = Math.max(0, q.findIndex((x) => !last || (x.group ?? null) === null || x.group !== last.group));
    last = q.splice(idx, 1)[0];
    out.push(last);
  }
  return out;
}

export type ConceptStat = {
  conceptId: string;
  attempts: number; correct: number;
  recentAttempts: number; recentErrors: number; overconfidentErrors: number;
  reviews: number; lapses: number; recentLapses: number;
  lastAt: string | null;
};

/** Evidência por conceito: tudo e os últimos `days` dias. Só tentativas e revisões; ver/abrir não entra. */
export function conceptStats(db: DatabaseSync, now = new Date(), days = 14): Map<string, ConceptStat> {
  const since = iso(new Date(now.getTime() - days * DAY));
  ensureScope(db);
  const m = new Map<string, ConceptStat>();
  const get = (c: string) => {
    let s = m.get(c);
    if (!s) m.set(c, (s = { conceptId: c, attempts: 0, correct: 0, recentAttempts: 0, recentErrors: 0, overconfidentErrors: 0, reviews: 0, lapses: 0, recentLapses: 0, lastAt: null }));
    return s;
  };
  for (const a of all<{ concept_ids: string; correct: number; confidence: number | null; attempted_at: string }>(
    db, `SELECT concept_ids, correct, confidence, attempted_at FROM attempt WHERE ${IN_EX()}`)) {
    for (const c of JSON.parse(a.concept_ids) as string[]) {
      const s = get(c);
      s.attempts++; s.correct += a.correct;
      if (a.attempted_at >= since) {
        s.recentAttempts++;
        if (!a.correct) { s.recentErrors++; if ((a.confidence ?? 0) >= 3) s.overconfidentErrors++; }
      }
      if (!s.lastAt || a.attempted_at > s.lastAt) s.lastAt = a.attempted_at;
    }
  }
  for (const r of all<{ concept_ids: string; rating: number; reviewed_at: string }>(
    db, `SELECT c.concept_ids, r.rating, r.reviewed_at FROM review_log r JOIN card c USING(card_id) WHERE ${IN_CARD()}`)) {
    for (const c of JSON.parse(r.concept_ids) as string[]) {
      const s = get(c);
      s.reviews++;
      if (r.rating === 1) { s.lapses++; if (r.reviewed_at >= since) s.recentLapses++; }
      if (!s.lastAt || r.reviewed_at > s.lastAt) s.lastAt = r.reviewed_at;
    }
  }
  return m;
}

/** Última tentativa e contagem por exercício (para escolher a prática intercalada). */
export function exerciseHistory(db: DatabaseSync): Map<string, { n: number; lastCorrect: boolean; lastAt: string }> {
  const m = new Map<string, { n: number; lastCorrect: boolean; lastAt: string }>();
  ensureScope(db);
  for (const r of all<{ exercise_id: string; n: number; last_at: string }>(
    db, `SELECT exercise_id, COUNT(*) n, MAX(attempted_at) last_at FROM attempt WHERE ${IN_EX()} GROUP BY exercise_id`)) {
    const last = one<{ correct: number }>(db, "SELECT correct FROM attempt WHERE exercise_id = ? ORDER BY attempted_at DESC, id DESC LIMIT 1", r.exercise_id);
    m.set(r.exercise_id, { n: r.n, lastCorrect: !!last?.correct, lastAt: r.last_at });
  }
  return m;
}

export function masteryDetails(db: DatabaseSync, conceptIds: string[]): Record<string, Mastery> {
  ensureScope(db);
  return Object.fromEntries(conceptIds.map((id) => [id, computeMastery(evidenceFor(db, id))]));
}

/** Conceitos que chegaram a dominado/retido nos últimos 7 dias (meta semanal de conceitos). */
export function masteredLast7Days(db: DatabaseSync, now = new Date()): string[] {
  const since = iso(dayStart(now, -6));
  ensureScope(db);
  return all<{ concept_id: string }>(
    db,
    `SELECT DISTINCT concept_id FROM mastery_event
     WHERE at >= ? AND to_state IN ('mastered','retained') AND (from_state IS NULL OR from_state NOT IN ('mastered','retained')) AND ${IN_CONCEPT()}`,
    since,
  ).map((r) => r.concept_id);
}

export type History = {
  days: { date: string; label: string; physics: number; german: number }[];
  weeks: { week: string; physics: { n: number; ok: number }; german: { n: number; ok: number } }[];
  calibration: { confidence: number; n: number; ok: number }[];
  retention: { week: string; rate: number | null; n: number }[];
  events: { conceptId: string; from: string | null; to: string; at: string }[];
};

/** Histórico de desempenho. `discOf` liga conceito → disciplina (vem do catálogo). */
export function history(db: DatabaseSync, discOf: (conceptId: string) => Discipline | undefined, now = new Date()): History {
  const today = localMidnight(now);
  ensureScope(db);
  const days = Array.from({ length: 30 }, (_, i) => {
    const d = dayStart(today, i - 29);
    return { date: localDate(d), label: d.toLocaleDateString("pt-BR", { day: "numeric", month: "numeric" }), physics: 0, german: 0, start: d.getTime() };
  });
  const dayIdx = (at: string) => {
    const t = new Date(at).getTime();
    for (let i = days.length - 1; i >= 0; i--) if (t >= days[i].start) return t < dayStart(new Date(days[i].start), 1).getTime() ? i : -1;
    return -1;
  };
  const since30 = iso(new Date(days[0].start));
  for (const a of all<{ concept_ids: string; duration_ms: number | null; attempted_at: string }>(
    db, `SELECT concept_ids, duration_ms, attempted_at FROM attempt WHERE attempted_at >= ? AND ${IN_EX()}`, since30)) {
    const i = dayIdx(a.attempted_at);
    const disc = discOf((JSON.parse(a.concept_ids) as string[])[0]);
    if (i >= 0 && disc) days[i][disc] += (a.duration_ms ?? 0) / 60_000;
  }
  for (const r of all<{ discipline: Discipline; duration_ms: number | null; reviewed_at: string }>(
    db, `SELECT c.discipline, r.duration_ms, r.reviewed_at FROM review_log r JOIN card c USING(card_id) WHERE r.reviewed_at >= ? AND ${IN_CARD()}`, since30)) {
    const i = dayIdx(r.reviewed_at);
    if (i >= 0) days[i][r.discipline] += (r.duration_ms ?? 0) / 60_000;
  }

  const weeks = Array.from({ length: 8 }, (_, i) => {
    const end = dayStart(today, 1 - (7 - i) * 7);
    const start = dayStart(end, -7);
    const w = { week: `S${i + 1}`, physics: { n: 0, ok: 0 }, german: { n: 0, ok: 0 } };
    for (const a of all<{ concept_ids: string; correct: number }>(
      db, `SELECT concept_ids, correct FROM attempt WHERE attempted_at >= ? AND attempted_at < ? AND ${IN_EX()}`, iso(start), iso(end))) {
      const disc = discOf((JSON.parse(a.concept_ids) as string[])[0]);
      if (disc) { w[disc].n++; w[disc].ok += a.correct; }
    }
    return w;
  });

  const calibration = [1, 2, 3, 4].map((c) => {
    const r = one<{ n: number; ok: number }>(db, `SELECT COUNT(*) n, COALESCE(SUM(correct),0) ok FROM attempt WHERE confidence = ? AND ${IN_EX()}`, c)!;
    return { confidence: c, n: r.n, ok: r.ok };
  });

  const events = all<{ concept_id: string; from_state: string | null; to_state: string; at: string }>(
    db, `SELECT concept_id, from_state, to_state, at FROM mastery_event WHERE ${IN_CONCEPT()} ORDER BY at DESC, id DESC LIMIT 30`,
  ).map((e) => ({ conceptId: e.concept_id, from: e.from_state, to: e.to_state, at: e.at }));

  return { days: days.map(({ start: _s, ...d }) => ({ ...d, physics: Math.round(d.physics), german: Math.round(d.german) })), weeks, calibration, retention: dashboard(db, now).retention, events };
}

/**
 * Critérios do LEARNING_DESIGN §8 com dados reais:
 * - retenção das revisões espaçadas nas últimas 4 semanas × alvo;
 * - acerto na 1ª tentativa de itens de avaliação dos conceitos hoje dominados (meta ≥ 70%);
 * - lições concluídas com autoavaliação registrada.
 */
export function designCriteria(db: DatabaseSync, masteredConcepts: string[], now = new Date()) {
  const since = iso(new Date(now.getTime() - 28 * DAY));
  ensureScope(db);
  const ret = one<{ n: number; ok: number }>(
    db, `SELECT COUNT(*) n, COALESCE(SUM(rating >= 2),0) ok FROM review_log WHERE reviewed_at >= ? AND elapsed_days >= 1 AND ${IN_CARD()}`, since)!;
  let n = 0, ok = 0;
  for (const c of masteredConcepts) {
    const firsts = all<{ correct: number }>(
      db,
      `SELECT a.correct FROM attempt a
       WHERE a.context = 'assessment' AND a.concept_ids LIKE ? AND ${IN_EX("a.exercise_id")}
         AND a.id = (SELECT MIN(b.id) FROM attempt b WHERE b.exercise_id = a.exercise_id AND b.context = 'assessment')`,
      `%"${c}"%`,
    );
    n += firsts.length; ok += firsts.reduce((s, r) => s + r.correct, 0);
  }
  const completed = one<{ n: number }>(db, `SELECT COUNT(*) n FROM lesson_progress WHERE status = 'completed' AND ${IN_LESSON()}`)!.n;
  const reflected = one<{ n: number }>(db, `SELECT COUNT(DISTINCT lesson_id) n FROM reflection WHERE ${IN_LESSON()}`)!.n;
  return {
    retention: { n: ret.n, rate: ret.n ? ret.ok / ret.n : null, target: getSettings(db).desiredRetention },
    unseenAssessment: { n, rate: n ? ok / n : null, target: 0.7 },
    reflections: { completed, reflected },
  };
}

/** Grava a autoavaliação. O mesmo texto e nota para a mesma lição no mesmo dia não duplica (devolve false). */
export function saveReflection(db: DatabaseSync, lessonId: string, text: string, selfRating: 1 | 2 | 3, now = new Date()): boolean {
  if (!lessonInScope(db, lessonId)) throw new NotPublishedError("a autoavaliação");
  return tx(db, () => {
    const same = one(
      db, "SELECT 1 FROM reflection WHERE lesson_id = ? AND text = ? AND self_rating = ? AND created_at >= ? AND created_at < ? LIMIT 1",
      lessonId, text, selfRating, iso(localMidnight(now)), iso(dayStart(now, 1)),
    );
    if (same) return false;
    db.prepare("INSERT INTO reflection(lesson_id, text, self_rating, created_at) VALUES (?,?,?,?)").run(lessonId, text, selfRating, iso(now));
    return true;
  });
}

export function reflections(db: DatabaseSync, lessonId?: string) {
  ensureScope(db);
  return all<{ lesson_id: string; text: string; self_rating: number; created_at: string }>(
    db,
    lessonId
      ? `SELECT lesson_id, text, self_rating, created_at FROM reflection WHERE lesson_id = ? AND ${IN_LESSON()} ORDER BY created_at DESC`
      : `SELECT lesson_id, text, self_rating, created_at FROM reflection WHERE ${IN_LESSON()} ORDER BY created_at DESC LIMIT 20`,
    ...(lessonId ? [lessonId] : []),
  );
}

/** Minutos por disciplina nos últimos 7 dias (equilíbrio entre os laboratórios). */
export function minutesByDiscipline7(db: DatabaseSync, discOf: (c: string) => Discipline | undefined, now = new Date()) {
  const h = history(db, discOf, now);
  const last7 = h.days.slice(-7);
  return { physics: last7.reduce((s, d) => s + d.physics, 0), german: last7.reduce((s, d) => s + d.german, 0) };
}

/** Durações (ms) das últimas revisões do aluno, para estimar o tempo da sessão do dia (src/learning/session.ts). */
export function recentReviewDurations(db: DatabaseSync, now = new Date(), days = 30): number[] {
  ensureScope(db);
  return all<{ d: number }>(
    db, `SELECT duration_ms d FROM review_log WHERE duration_ms IS NOT NULL AND reviewed_at >= ? AND ${IN_CARD()} ORDER BY reviewed_at DESC LIMIT 200`,
    iso(dayStart(localMidnight(now), -days)),
  ).map((r) => r.d);
}
