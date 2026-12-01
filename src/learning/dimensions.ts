/**
 * Três dimensões do aprendizado de um conceito (condição do Paulo na ADR-0014):
 * memorização, compreensão e aplicação. Não confundir com src/content/dimensions.ts (dimensões físicas SI).
 *
 * Só evidência objetiva de desempenho, já registrada no progress.db e só de lições publicadas (escopo scope_*):
 * - memorização: recuperação nos cartões (review_log + card_state do FSRS). Por cartão vale a última revisão:
 *   "lembrou" = nota ≥ 2 (Difícil, Bom, Fácil). Também conta quantas lembranças foram espaçadas (≥ 1 dia) e a
 *   estabilidade FSRS média (dias) dos cartões revisados.
 * - compreensão: exercícios de nível recognition, guided ou open (verificação rápida, prática, intercalada, avaliação);
 *   as jogadas do jogo der/die/das contam como recognition.
 * - aplicação: exercícios de nível transfer (contexto novo), em qualquer contexto.
 * Exposição (abrir lição, ler, ver seção) nunca entra.
 *
 * Itens (compreensão e aplicação): por item vale a última tentativa "contável" (a primeira e depois só as feitas
 * ≥ 1 dia após a anterior contada; a mesma regra da avaliação, ADR-0012). Refazer na hora depois de ver o
 * gabarito não muda o resultado. Variantes contam pelo item base.
 *
 * Estado de cada dimensão:
 * - "none" (sem evidência): nenhum cartão revisado / nenhum item respondido;
 * - "solid" (sólido): taxa ≥ 80% E evidência mínima: itens respondidos ≥ min(2, itens publicados do conceito
 *   naquela dimensão); na memorização, cartões revisados ≥ min(2, cartões do conceito) E ≥ 1 lembrança espaçada;
 * - "developing" (em desenvolvimento): o resto.
 * Limiares em DIMENSION_THRESHOLDS, hipóteses iniciais como os de mastery.ts.
 */
import { countedAssessment } from "./mastery";

export type Dimension = "memorization" | "comprehension" | "application";
export const DIMENSIONS: readonly Dimension[] = ["memorization", "comprehension", "application"];
export type ExerciseLevel = "recognition" | "guided" | "open" | "transfer";
export type DimensionState = "none" | "developing" | "solid";

export const DIMENSION_THRESHOLDS = { solidRate: 0.8, minEvidence: 2, minSpacedRecalls: 1, spacedDays: 1 } as const;

export const DIMENSION_LABEL: Record<Dimension, string> = { memorization: "Memorização", comprehension: "Compreensão", application: "Aplicação" };
export const DIMENSION_STATE_LABEL: Record<DimensionState, string> = { none: "sem evidência", developing: "em desenvolvimento", solid: "sólido" };

export type DimensionResult = {
  /** Cartões revisados (memorização) ou itens respondidos (compreensão, aplicação). */
  n: number;
  /** Cartões cuja última revisão foi lembrada / itens cuja última tentativa contável está certa. */
  correct: number;
  rate: number | null;
  state: DimensionState;
  /** Cartões do conceito (memorização) ou itens publicados do conceito nesta dimensão. */
  available: number;
  /** Só memorização: lembranças com ≥ 1 dia de intervalo. */
  spacedRecalls?: number;
  /** Só memorização: estabilidade FSRS média dos cartões revisados, em dias. */
  stabilityDays?: number | null;
};
export type ConceptDimensions = Record<Dimension, DimensionResult>;

export type DimensionEvidence = {
  attempts: { exerciseId: string; level: ExerciseLevel; correct: boolean; at: string }[];
  cards: { cardId: string; stability: number; reviews: { rating: number; elapsedDays: number; at: string }[] }[];
  /** Itens publicados do conceito por dimensão (para a evidência mínima). */
  available: { comprehension: number; application: number };
};

export const dimensionOfLevel = (l: ExerciseLevel): Exclude<Dimension, "memorization"> => (l === "transfer" ? "application" : "comprehension");

function state(n: number, rate: number | null, minN: number, extra = true): DimensionState {
  if (n === 0 || rate === null) return "none";
  return rate >= DIMENSION_THRESHOLDS.solidRate && n >= minN && extra ? "solid" : "developing";
}

function items(attempts: DimensionEvidence["attempts"], available: number): DimensionResult {
  const last = [...countedAssessment(attempts).values()];
  const n = last.length;
  const correct = last.filter((a) => a.correct).length;
  const rate = n ? correct / n : null;
  return { n, correct, rate, available, state: state(n, rate, Math.max(1, Math.min(DIMENSION_THRESHOLDS.minEvidence, available))) };
}

export function computeDimensions(e: DimensionEvidence): ConceptDimensions {
  const reviewed = e.cards.filter((c) => c.reviews.length > 0);
  const lastOk = reviewed.filter((c) => c.reviews.slice().sort((a, b) => a.at.localeCompare(b.at)).at(-1)!.rating >= 2).length;
  const spacedRecalls = reviewed.reduce((s, c) => s + c.reviews.filter((r) => r.rating >= 2 && r.elapsedDays >= DIMENSION_THRESHOLDS.spacedDays).length, 0);
  const memRate = reviewed.length ? lastOk / reviewed.length : null;
  const memorization: DimensionResult = {
    n: reviewed.length, correct: lastOk, rate: memRate, available: e.cards.length, spacedRecalls,
    stabilityDays: reviewed.length ? reviewed.reduce((s, c) => s + c.stability, 0) / reviewed.length : null,
    state: state(reviewed.length, memRate, Math.max(1, Math.min(DIMENSION_THRESHOLDS.minEvidence, e.cards.length)), spacedRecalls >= DIMENSION_THRESHOLDS.minSpacedRecalls),
  };
  return {
    memorization,
    comprehension: items(e.attempts.filter((a) => dimensionOfLevel(a.level) === "comprehension"), e.available.comprehension),
    application: items(e.attempts.filter((a) => dimensionOfLevel(a.level) === "application"), e.available.application),
  };
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** Os números de uma dimensão em texto ("lembra 9 de 10 cartões", "acertou 0 de 2 itens de aplicação"). */
export function describeDimension(d: Dimension, r: DimensionResult): string {
  if (d === "memorization") {
    return r.n ? `lembra ${r.correct} de ${r.n} ${plural(r.n, "cartão", "cartões")}` : "ainda não revisou cartões";
  }
  const what = d === "application" ? "de aplicação" : "de compreensão";
  return r.n ? `acertou ${r.correct} de ${r.n} ${plural(r.n, "item", "itens")} ${what}` : `ainda não respondeu itens ${what}`;
}

/** Resumo para a tabela: "sólido · 9 de 10". */
export function dimensionCell(r: DimensionResult): string {
  return r.n ? `${DIMENSION_STATE_LABEL[r.state]} · ${r.correct} de ${r.n}` : DIMENSION_STATE_LABEL.none;
}

/**
 * Dimensão mais fraca de um conceito, para recomendar reforço: a de menor taxa entre as que têm evidência e
 * taxa abaixo do limiar; sem nenhuma assim, uma dimensão com itens publicados ainda sem resposta enquanto outra já tem
 * evidência. Empate: aplicação antes de compreensão antes de memorização. null = nada a apontar.
 */
export function weakestDimension(dims: ConceptDimensions): Dimension | null {
  const order: Dimension[] = ["application", "comprehension", "memorization"];
  const low = order.filter((d) => dims[d].n > 0 && (dims[d].rate ?? 0) < DIMENSION_THRESHOLDS.solidRate);
  if (low.length) return low.sort((a, b) => (dims[a].rate ?? 0) - (dims[b].rate ?? 0) || order.indexOf(a) - order.indexOf(b))[0];
  const anyEvidence = DIMENSIONS.some((d) => dims[d].n > 0);
  if (!anyEvidence) return null;
  return order.find((d) => d !== "memorization" && dims[d].n === 0 && dims[d].available > 0) ?? null;
}

/** Frase com os números: "Lembra 9 de 10 cartões, mas acertou 0 de 2 itens de aplicação." */
export function dimensionSentence(dims: ConceptDimensions, weak: Dimension): string {
  const strong = DIMENSIONS.filter((d) => d !== weak && dims[d].n > 0).map((d) => describeDimension(d, dims[d]));
  const s = strong.length ? `${strong.join(" e ")}, mas ${describeDimension(weak, dims[weak])}` : describeDimension(weak, dims[weak]);
  return `${s.charAt(0).toUpperCase()}${s.slice(1)}.`;
}
