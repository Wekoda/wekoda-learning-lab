"use server";
/**
 * Server Actions: toda gravação no progress.db passa por aqui, com entrada validada.
 * A correção acontece no servidor; o navegador só recebe o gabarito depois de responder.
 *
 * Duplicidade (ADR-0015): toda ação que grava recebe uma chave de idempotência (UUID gerado no navegador por envio).
 * A chave é gravada em action_receipt na mesma transação da gravação (`idempotent` em src/db/progress.ts);
 * repetir a chave devolve o resultado guardado sem gravar de novo. Chave ausente ou fora do formato é recusada.
 * Resposta que não grava nada (item travado, versão velha, avaliação incompleta) não deixa recibo (`noReceipt`).
 * Exceção: `recordLessonView` não usa chave (a guarda de uma visita por dia já basta; ver a função).
 * Em modo prévia nada é gravado, nem a chave.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { allExercises, articleGameNouns } from "../content/load";
import { articleExerciseId, ARTICLE_CONCEPT, isPublished, lessonMode } from "../content/lifecycle";
import { grade } from "../learning/grade";
import { acceptsVersion, versionById, versionDay } from "../learning/variants";
import type { MasteryState } from "../learning/mastery";
import { preview } from "../learning/scheduler";
import {
  assessmentLocks, assessmentResult, completeLesson, dailyQueue, getSettings, idempotent, lastVariants, noReceipt, seenVariants, recordAttempt, recordView,
  reviewCard, saveReflection, saveSettings, setWordStatus, StaleCardError,
} from "../db/progress";
import { RETENTION_RANGE } from "../learning/scheduler";
import { IDEMPOTENCY_KEY_RE } from "../lib/idempotency";
import { catalog, db, lessonById } from "../lib/data";

const IdIn = z.string().min(1).max(120);
/** Chave de idempotência: UUID, exatamente 36 caracteres. */
const KeyIn = z.string().length(36).regex(IDEMPOTENCY_KEY_RE, "chave de idempotência inválida");

// Ciclo de vida: só lição publicada grava. Não publicada: "preview" com WEKODA_DEV_MODE=1 (corrige, não grava)
// ou "blocked" (recusa). A checagem é sempre aqui no servidor (e de novo no progress.ts); a UI só reflete.
const NOT_PUBLISHED = "Lição não publicada: nada é gravado.";
const PREVIEW_ASSESSMENT = "Avaliação oculta na prévia para não estragar a avaliação real.";
const AttemptInput = z.object({
  key: KeyIn,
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
  /**
   * Variante que a tela mostrou (null/ausente = versão base). O servidor confere que é do item E que é a versão que
   * a tela devia mostrar agora (acceptsVersion); só então corrige por ela.
   */
  variantId: IdIn.nullable().optional(),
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

/**
 * `lockedUntil`: item de avaliação já respondido hoje. `stale`: a versão enviada não é a que a tela devia mostrar
 * agora (virada do dia, outra aba, ou o navegador tentou escolher a versão): nada foi gravado, nem o recibo;
 * a tela recarrega o item.
 */
export type AttemptResponse = { ok: true; result: AttemptResult } | { ok: false; lockedUntil: string } | { ok: false; stale: true };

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
  // O navegador só diz qual versão viu, nunca a resposta. Id que não é a base nem variante deste item é recusado
  // aqui; se é a versão certa para agora, só a transação decide (abaixo).
  const version = versionById(ex, input.variantId);
  if (!version) throw new Error("Versão do exercício inválida.");
  const variantId = input.variantId ?? null;
  // grava só as lacunas que a versão tem
  if (input.answer.blanks && version.type === "cloze") input.answer.blanks = Object.fromEntries(Object.entries(input.answer.blanks).filter(([k]) => k in version.answers));
  // Prévia: a avaliação fica oculta e o servidor não corrige item de avaliação. Ver o gabarito antes de a lição ser
  // publicada destruiria o sinal "acertou item de avaliação não visto" (LEARNING_DESIGN §5 e §8).
  if (mode === "preview" && base === "assessment") throw new Error(PREVIEW_ASSESSMENT);
  if (mode === "preview") return { ok: true, result: { ...grade(version, input.answer), mastery: {}, preview: true } };
  const d = db();
  const now = new Date();
  const { result } = idempotent<AttemptResponse>(d, { key: input.key, action: "submitAttempt", subject: `${lesson.id}/${ex.id}` }, () => {
    // Recusas sem gravar nada nem recibo: a mesma chave, reenviada quando o item liberar, é avaliada de novo.
    if (context === "assessment") {
      const lock = assessmentLocks(d, lesson, now)[ex.id];
      if (lock) return noReceipt<AttemptResponse>({ ok: false, lockedUntil: lock });
    }
    // A versão é escolhida pelo servidor, não pelo navegador: recalcula aqui, já com a trava de escrita, a versão
    // que a tela devia mostrar (última tentativa + dia de hoje). Outra versão (a base já corrigida ontem, uma página
    // aberta antes da meia-noite, outra aba) é "stale". Na avaliação a versão da última tentativa nunca vale.
    const last = lastVariants(d, [ex.id]).get(ex.id);
    const seen = seenVariants(d, [ex.id]).get(ex.id);
    if (!acceptsVersion(ex, variantId, last, versionDay(now), { assessment: context === "assessment" }, seen)) return noReceipt<AttemptResponse>({ ok: false, stale: true });
    const g = grade(version, input.answer);
    const m = recordAttempt(d, {
      exerciseId: ex.id, conceptIds: activation ? [] : ex.conceptIds, context, answer: input.answer, variantId,
      correct: g.correct, confidence: activation ? null : input.confidence, durationMs: input.durationMs, contentVersion: lesson.version,
    }, now);
    return { ok: true, result: { ...g, mastery: Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v.state])) } };
  }, now);
  revalidatePath("/");
  revalidatePath("/hoje");
  return result;
}

/**
 * Exposição (abriu a lição / viu a seção). SEM chave de idempotência: a guarda natural já basta e é mais forte —
 * no máximo uma linha por lição e seção por dia (recordView, na transação com BEGIN IMMEDIATE), e nada lê a
 * quantidade de visitas. Um recibo por chamada só acumulava linhas (20 visitas = 20 recibos para 1 linha).
 */
export async function recordLessonView(lessonId: string, sectionId: string | null) {
  ({ lessonId, sectionId } = z.object({ lessonId: IdIn, sectionId: IdIn.nullable() }).parse({ lessonId, sectionId }));
  const lesson = lessonById(lessonId);
  // exposição de lição não publicada não é registrada (nem em modo prévia)
  if (!lesson || !isPublished(lesson)) return;
  if (sectionId && !lesson.sections.some((s) => s.id === sectionId)) sectionId = null;
  recordView(db(), lesson, sectionId);
}

export type FinishResult = {
  ok: boolean; total: number; answered: number; correct: number;
  concepts: { name: string; total: number; correct: number }[]; added: number;
};

export async function finishLesson(lessonId: string, key: string): Promise<FinishResult> {
  ({ lessonId, key } = z.object({ lessonId: IdIn, key: KeyIn }).parse({ lessonId, key }));
  const lesson = lessonById(lessonId);
  if (!lesson) throw new Error("Lição não encontrada.");
  if (lessonMode(lesson) !== "learn") throw new Error(NOT_PUBLISHED);
  const names = Object.fromEntries(catalog().tracks.flatMap((t) => t.concepts.map((c) => [c.id, c.name])));
  const d = db();
  const { result } = idempotent<FinishResult>(d, { key, action: "finishLesson", subject: lesson.id }, () => {
    const r = assessmentResult(d, lesson);
    const concepts = Object.entries(r.byConcept).map(([id, v]) => ({ name: names[id] ?? id, ...v }));
    // Incompleta: nada gravado, nem o recibo; a mesma chave, depois de responder o resto, conclui de verdade.
    if (r.answered < r.total) return noReceipt<FinishResult>({ ok: false, total: r.total, answered: r.answered, correct: r.correct, concepts, added: 0 });
    const added = completeLesson(d, lesson);
    return { ok: true, total: r.total, answered: r.answered, correct: r.correct, concepts, added };
  });
  if (result.ok) {
    revalidatePath("/");
    revalidatePath("/revisoes");
  }
  return result;
}

const RateInput = z.object({
  cardId: IdIn,
  rating: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  durationMs: z.number().int().nonnegative().nullable(),
  /** Versão do cartão que o navegador mostrou; se o cartão já mudou, nada é gravado. */
  expected: z.object({ reps: z.number().int().nonnegative(), lastReview: z.string().max(40).nullable() }),
  key: KeyIn,
});

export type CardVersionOut = { reps: number; lastReview: string | null };
export type RateResult = { ok: true; due: string; version: CardVersionOut } | { ok: false; stale: true };

export async function rateCard(cardId: string, rating: number, durationMs: number | null, expected: CardVersionOut, key: string): Promise<RateResult> {
  const r = RateInput.parse({ cardId, rating, durationMs, expected, key });
  const d = db();
  try {
    const { result } = idempotent<RateResult>(d, { key: r.key, action: "rateCard", subject: r.cardId }, () => {
      const next = reviewCard(d, r.cardId, r.rating, r.durationMs, new Date(), r.expected);
      return { ok: true, due: next.due, version: { reps: next.reps, lastReview: next.last_review } };
    });
    revalidatePath("/");
    return result;
  } catch (e) {
    // outra chave já gravou esta mesma revisão (duplo envio, outra aba): nada foi gravado agora
    if (e instanceof StaleCardError) return { ok: false, stale: true };
    throw e;
  }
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
    cards: q.cards.map((c) => ({
      cardId: c.cardId, front: c.front, back: c.back, context: c.context, lang: c.lang, discipline: c.discipline, kind: c.kind,
      preview: preview(c.row, now, retention), version: { reps: c.row.reps, lastReview: c.row.last_review },
    })),
  };
}

const SettingsInput = z.object({
  desiredRetention: z.number().min(RETENTION_RANGE[0]).max(RETENTION_RANGE[1]),
  reviewCap: z.number().int().min(10).max(300),
  minutesPerDay: z.number().int().min(5).max(240),
  conceptsPerWeek: z.number().int().min(1).max(10),
});

export async function updateSettings(raw: z.input<typeof SettingsInput>, key: string) {
  key = KeyIn.parse(key);
  const parsed = SettingsInput.safeParse(raw);
  if (!parsed.success) return { ok: false as const, errors: parsed.error.issues.map((i) => String(i.path[0])) };
  const d = db();
  idempotent(d, { key, action: "updateSettings", subject: "settings" }, () => {
    saveSettings(d, { ...parsed.data, desiredRetention: Math.round(parsed.data.desiredRetention * 100) / 100 });
    return null;
  });
  for (const p of ["/", "/hoje", "/historico", "/ajustes", "/revisoes"]) revalidatePath(p);
  return { ok: true as const };
}

const ReflectionInput = z.object({
  lessonId: z.string().max(120), text: z.string().trim().min(1).max(4000), selfRating: z.union([z.literal(1), z.literal(2), z.literal(3)]), key: KeyIn,
});

/** Autoavaliação ao concluir a lição (P9). Não conta como evidência de domínio. */
export async function addReflection(raw: z.input<typeof ReflectionInput>) {
  KeyIn.parse(raw.key);
  const parsed = ReflectionInput.safeParse(raw);
  if (!parsed.success) return { ok: false as const };
  const { lessonId, text, selfRating, key } = parsed.data;
  const lesson = lessonById(lessonId);
  if (!lesson) throw new Error("Lição não encontrada.");
  if (lessonMode(lesson) !== "learn") throw new Error(NOT_PUBLISHED);
  const d = db();
  idempotent(d, { key, action: "addReflection", subject: lesson.id }, () => { saveReflection(d, lesson.id, text, selfRating); return null; });
  revalidatePath("/historico");
  return { ok: true as const };
}

const WordInput = z.object({ lessonId: z.string().max(120), lemma: z.string().max(80), status: z.enum(["new", "learning", "known"]), key: KeyIn });

export async function markWord(lessonId: string, lemma: string, status: "new" | "learning" | "known", key: string) {
  ({ lessonId, lemma, status, key } = WordInput.parse({ lessonId, lemma, status, key }));
  const lesson = lessonById(lessonId);
  const v = lesson?.vocab.find((x) => x.lemma === lemma);
  if (!lesson || !v) throw new Error("Palavra não encontrada.");
  if (lessonMode(lesson) !== "learn") throw new Error(NOT_PUBLISHED);
  // substantivo: a frente esconde o artigo, que é o que precisa ser lembrado (P2)
  const front = v.pos === "noun" ? `___ ${v.lemma}` : v.lemma;
  const back = v.pos === "noun" ? `${v.gender} ${v.lemma}${v.plural ? ` · plural: die ${v.plural}` : ""} · ${v.translation}` : v.pos === "verb" ? `${v.translation} · Perfekt: ${v.perfektAux === "sein" ? "ist" : "hat"} ${v.partizip2}` : v.translation;
  const d = db();
  idempotent(d, { key, action: "markWord", subject: `${lesson.id}/${v.lemma}` }, () => {
    setWordStatus(d, { lemma: v.lemma, status, front, back, context: v.example, conceptIds: v.pos === "noun" ? [ARTICLE_CONCEPT] : [] });
    return null;
  });
  revalidatePath("/");
  revalidatePath("/revisoes");
}

const ArticleInput = z.object({
  lessonId: z.string().max(120), lemma: z.string().max(80), article: z.enum(["der", "die", "das"]),
  durationMs: z.number().int().nonnegative().nullable(), key: KeyIn,
});

export async function answerArticle(lessonId: string, lemma: string, article: string, durationMs: number | null, key: string) {
  ({ lessonId, lemma, article, durationMs, key } = ArticleInput.parse({ lessonId, lemma, article, durationMs, key }));
  const lesson = lessonById(lessonId);
  const v = lesson?.vocab.find((x) => x.lemma === lemma);
  if (!lesson || !v || v.pos !== "noun" || !articleGameNouns(lesson).includes(v.lemma)) throw new Error("Palavra não encontrada.");
  const correct = v.gender === article;
  const mode = lessonMode(lesson);
  if (mode === "blocked") throw new Error(NOT_PUBLISHED);
  if (mode === "preview") return { correct, gender: v.gender, preview: true as const };
  const d = db();
  const gender = v.gender;
  const { result } = idempotent(d, { key, action: "answerArticle", subject: `${lesson.id}/${v.lemma}` }, () => {
    recordAttempt(d, {
      exerciseId: articleExerciseId(lemma), conceptIds: [ARTICLE_CONCEPT], context: "practice",
      answer: { article }, correct, confidence: null, durationMs, contentVersion: lesson.version,
    });
    return { correct, gender };
  });
  revalidatePath("/");
  return result;
}
