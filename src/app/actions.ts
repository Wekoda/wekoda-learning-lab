"use server";
/**
 * Server Actions: toda gravação no progress.db passa por aqui, com entrada validada.
 * A correção acontece no servidor; o navegador só recebe o gabarito depois de responder.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { allExercises, articleGameNouns } from "../content/load";
import { articleExerciseId, ARTICLE_CONCEPT, isPublished, lessonMode } from "../content/lifecycle";
import { grade } from "../learning/grade";
import type { MasteryState } from "../learning/mastery";
import { preview } from "../learning/scheduler";
import { assessmentLocks, assessmentResult, completeLesson, dailyQueue, getSettings, recordAttempt, recordView, reviewCard, saveReflection, saveSettings, setWordStatus } from "../db/progress";
import { RETENTION_RANGE } from "../learning/scheduler";
import { catalog, db, lessonById } from "../lib/data";

const IdIn = z.string().min(1).max(120);

// Ciclo de vida: só lição publicada grava. Não publicada: "preview" com WEKODA_DEV_MODE=1 (corrige, não grava)
// ou "blocked" (recusa). A checagem é sempre aqui no servidor (e de novo no progress.ts); a UI só reflete.
const NOT_PUBLISHED = "Lição não publicada: nada é gravado.";
const AttemptInput = z.object({
  lessonId: IdIn,
  exerciseId: IdIn,
  answer: z.object({
    choice: z.string().max(80).optional(),
    value: z.string().max(40).optional(),
    blanks: z.record(z.string().max(40), z.string().max(60)).refine((b) => Object.keys(b).length <= 20, "lacunas demais").optional(),
  }),
  confidence: z.number().int().min(1).max(4),
  durationMs: z.number().int().nonnegative().nullable(),
  /** Veio da prática intercalada (/hoje). Só vale para prática e verificação rápida. */
  interleaved: z.boolean().optional(),
});

export type AttemptResult = {
  correct: boolean;
  feedback: string;
  expected: string;
  blanks?: Record<string, boolean>;
  mastery: Record<string, MasteryState>;
  /** Modo prévia (lição não publicada com WEKODA_DEV_MODE=1): corrigido, nada gravado. */
  preview?: true;
};

export type AttemptResponse = { ok: true; result: AttemptResult } | { ok: false; lockedUntil: string };

export async function submitAttempt(raw: z.input<typeof AttemptInput>): Promise<AttemptResponse> {
  const input = AttemptInput.parse(raw);
  const lesson = lessonById(input.lessonId);
  const ex = lesson && allExercises(lesson).find((e) => e.id === input.exerciseId);
  if (!lesson || !ex) throw new Error("Exercício não encontrado.");
  const mode = lessonMode(lesson);
  if (mode === "blocked" || (mode === "preview" && input.interleaved)) throw new Error(NOT_PUBLISHED);
  // O tipo de tentativa vem do conteúdo, nunca do navegador.
  const base = lesson.assessment.some((e) => e.id === ex.id) ? "assessment" : lesson.practice.some((e) => e.id === ex.id) ? "practice" : "quick_check";
  // Previsão da ativação (antes da lição) não é evidência: não liga a conceito nem entra na calibração.
  const activation = lesson.activation.some((e) => e.id === ex.id);
  // Itens de avaliação nunca entram na prática intercalada: seriam vistos antes da avaliação.
  if (input.interleaved && (base === "assessment" || activation)) throw new Error("Item de avaliação não pode ser praticado fora da lição.");
  const context = input.interleaved ? "interleaved" : base;
  if (mode === "preview") {
    if (input.answer.blanks && ex.type === "cloze") input.answer.blanks = Object.fromEntries(Object.entries(input.answer.blanks).filter(([k]) => k in ex.answers));
    return { ok: true, result: { ...grade(ex, input.answer), mastery: {}, preview: true } };
  }
  if (context === "assessment") {
    const lock = assessmentLocks(db(), lesson)[ex.id];
    if (lock) return { ok: false, lockedUntil: lock };
  }
  // grava só as lacunas que o exercício tem
  if (input.answer.blanks && ex.type === "cloze") input.answer.blanks = Object.fromEntries(Object.entries(input.answer.blanks).filter(([k]) => k in ex.answers));
  const g = grade(ex, input.answer);
  const m = recordAttempt(db(), {
    exerciseId: ex.id, conceptIds: activation ? [] : ex.conceptIds, context, answer: input.answer,
    correct: g.correct, confidence: activation ? null : input.confidence, durationMs: input.durationMs, contentVersion: lesson.version,
  });
  revalidatePath("/");
  revalidatePath("/hoje");
  return { ok: true, result: { ...g, mastery: Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v.state])) } };
}

export async function recordLessonView(lessonId: string, sectionId: string | null) {
  ({ lessonId, sectionId } = z.object({ lessonId: IdIn, sectionId: IdIn.nullable() }).parse({ lessonId, sectionId }));
  const lesson = lessonById(lessonId);
  // exposição de lição não publicada não é registrada (nem em modo prévia)
  if (!lesson || !isPublished(lesson)) return;
  if (sectionId && !lesson.sections.some((s) => s.id === sectionId)) sectionId = null;
  recordView(db(), lesson, sectionId);
}

export async function finishLesson(lessonId: string) {
  lessonId = IdIn.parse(lessonId);
  const lesson = lessonById(lessonId);
  if (!lesson) throw new Error("Lição não encontrada.");
  if (lessonMode(lesson) !== "learn") throw new Error(NOT_PUBLISHED);
  const r = assessmentResult(db(), lesson);
  const names = Object.fromEntries(catalog().tracks.flatMap((t) => t.concepts.map((c) => [c.id, c.name])));
  const concepts = Object.entries(r.byConcept).map(([id, v]) => ({ name: names[id] ?? id, ...v }));
  if (r.answered < r.total) return { ok: false as const, total: r.total, answered: r.answered, correct: r.correct, concepts, added: 0 };
  const added = completeLesson(db(), lesson);
  revalidatePath("/");
  revalidatePath("/revisoes");
  return { ok: true as const, total: r.total, answered: r.answered, correct: r.correct, concepts, added };
}

export async function rateCard(cardId: string, rating: number, durationMs: number | null) {
  const r = z.object({ cardId: z.string(), rating: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]), durationMs: z.number().int().nonnegative().nullable() })
    .parse({ cardId, rating, durationMs });
  const next = reviewCard(db(), r.cardId, r.rating, r.durationMs);
  revalidatePath("/");
  return { due: next.due };
}

/**
 * Fila do dia: cartões vencidos até o limite diário, intercalados entre disciplinas,
 * com a prévia dos intervalos (1–4) calculada com a retenção desejada.
 */
export async function reviewQueue() {
  const now = new Date();
  const q = dailyQueue(db(), now);
  const retention = getSettings(db()).desiredRetention;
  return {
    dueTotal: q.dueTotal, cap: q.cap, doneToday: q.doneToday,
    cards: q.cards.map((c) => ({ cardId: c.cardId, front: c.front, back: c.back, context: c.context, lang: c.lang, discipline: c.discipline, preview: preview(c.row, now, retention) })),
  };
}

const SettingsInput = z.object({
  desiredRetention: z.number().min(RETENTION_RANGE[0]).max(RETENTION_RANGE[1]),
  reviewCap: z.number().int().min(10).max(300),
  minutesPerDay: z.number().int().min(5).max(240),
  conceptsPerWeek: z.number().int().min(1).max(10),
});

export async function updateSettings(raw: z.input<typeof SettingsInput>) {
  const parsed = SettingsInput.safeParse(raw);
  if (!parsed.success) return { ok: false as const, errors: parsed.error.issues.map((i) => String(i.path[0])) };
  saveSettings(db(), { ...parsed.data, desiredRetention: Math.round(parsed.data.desiredRetention * 100) / 100 });
  for (const p of ["/", "/hoje", "/historico", "/ajustes", "/revisoes"]) revalidatePath(p);
  return { ok: true as const };
}

const ReflectionInput = z.object({ lessonId: z.string().max(120), text: z.string().trim().min(1).max(4000), selfRating: z.union([z.literal(1), z.literal(2), z.literal(3)]) });

/** Autoavaliação ao concluir a lição (P9). Não conta como evidência de domínio. */
export async function addReflection(raw: z.input<typeof ReflectionInput>) {
  const parsed = ReflectionInput.safeParse(raw);
  if (!parsed.success) return { ok: false as const };
  const lesson = lessonById(parsed.data.lessonId);
  if (!lesson) throw new Error("Lição não encontrada.");
  if (lessonMode(lesson) !== "learn") throw new Error(NOT_PUBLISHED);
  saveReflection(db(), parsed.data.lessonId, parsed.data.text, parsed.data.selfRating);
  revalidatePath("/historico");
  return { ok: true as const };
}

const WordInput = z.object({ lessonId: z.string().max(120), lemma: z.string().max(80), status: z.enum(["new", "learning", "known"]) });

export async function markWord(lessonId: string, lemma: string, status: "new" | "learning" | "known") {
  ({ lessonId, lemma, status } = WordInput.parse({ lessonId, lemma, status }));
  const lesson = lessonById(lessonId);
  const v = lesson?.vocab.find((x) => x.lemma === lemma);
  if (!lesson || !v) throw new Error("Palavra não encontrada.");
  if (lessonMode(lesson) !== "learn") throw new Error(NOT_PUBLISHED);
  // substantivo: a frente esconde o artigo, que é o que precisa ser lembrado (P2)
  const front = v.pos === "noun" ? `___ ${v.lemma}` : v.lemma;
  const back = v.pos === "noun" ? `${v.gender} ${v.lemma}${v.plural ? ` · plural: die ${v.plural}` : ""} · ${v.translation}` : v.pos === "verb" ? `${v.translation} · Perfekt: ${v.perfektAux === "sein" ? "ist" : "hat"} ${v.partizip2}` : v.translation;
  setWordStatus(db(), { lemma: v.lemma, status, front, back, context: v.example, conceptIds: v.pos === "noun" ? [ARTICLE_CONCEPT] : [] });
  revalidatePath("/");
  revalidatePath("/revisoes");
}

const ArticleInput = z.object({
  lessonId: z.string().max(120), lemma: z.string().max(80), article: z.enum(["der", "die", "das"]),
  durationMs: z.number().int().nonnegative().nullable(),
});

export async function answerArticle(lessonId: string, lemma: string, article: string, durationMs: number | null) {
  ({ lessonId, lemma, article, durationMs } = ArticleInput.parse({ lessonId, lemma, article, durationMs }));
  const lesson = lessonById(lessonId);
  const v = lesson?.vocab.find((x) => x.lemma === lemma);
  if (!lesson || !v || v.pos !== "noun" || !articleGameNouns(lesson).includes(v.lemma)) throw new Error("Palavra não encontrada.");
  const correct = v.gender === article;
  const mode = lessonMode(lesson);
  if (mode === "blocked") throw new Error(NOT_PUBLISHED);
  if (mode === "preview") return { correct, gender: v.gender, preview: true as const };
  recordAttempt(db(), {
    exerciseId: articleExerciseId(lemma), conceptIds: [ARTICLE_CONCEPT], context: "practice",
    answer: { article }, correct, confidence: null, durationMs, contentVersion: lesson.version,
  });
  revalidatePath("/");
  return { correct, gender: v.gender };
}
