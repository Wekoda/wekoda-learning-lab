/**
 * Três dimensões do aprendizado de um conceito (condição do Paulo na ADR-0014; regra final na ADR-0017 §3):
 * memorização, compreensão e aplicação. Não confundir com src/content/dimensions.ts (dimensões físicas SI).
 *
 * A dimensão de um item vem da OPERAÇÃO COGNITIVA que ele exige, não do formato (decisão do Paulo, 2026-12-02):
 * campo `evidence` do exercício (src/content/schemas.ts) ou, sem ele, a regra pelo nível (transfer → aplicação;
 * recognition/guided/open → compreensão). Recuperação lexical (gênero e artigo de substantivo isolado, plural,
 * forma irregular, fórmula ou definição decorada) é memorização e nunca vira compreensão ou aplicação sozinha.
 *
 * Só evidência objetiva de desempenho, já registrada no progress.db e só de lições publicadas (escopo scope_*):
 * - memorização = cartões + itens de memorização (inclui TODAS as jogadas do jogo der/die/das). Taxa sobre o
 *   conjunto: cada cartão revisado conta 1 (vale a última revisão; "lembrou" = nota ≥ 2: Difícil, Bom, Fácil) e
 *   cada item respondido conta 1 (vale a última tentativa contável). Lembranças espaçadas = revisões lembradas com
 *   ≥ 1 dia de intervalo + tentativas certas de item de memorização feitas ≥ 1 dia depois da anterior contada do
 *   mesmo item. Estabilidade FSRS média só dos cartões.
 * - compreensão: itens cuja dimensão é comprehension (identificar ou explicar regra, interpretar o contexto).
 * - aplicação: itens cuja dimensão é application (só nível transfer: regra usada em situação inédita).
 * Exposição (abrir lição, ler, ver seção) nunca entra.
 *
 * Itens: por item vale a última tentativa "contável" (a primeira e depois só as feitas ≥ 1 dia após a anterior
 * contada; a mesma regra da avaliação, ADR-0012). Refazer na hora depois de ver o gabarito não muda o resultado.
 * Variantes contam pelo item base (e têm a mesma dimensão dele).
 *
 * Estado de cada dimensão:
 * - "none" (sem evidência): nenhum cartão revisado nem item respondido naquela dimensão;
 * - "solid" (sólido): taxa ≥ solidRate E evidência mínima: respondidos/revisados ≥ min(minEvidence, disponíveis do
 *   conceito naquela dimensão); na memorização, também ≥ minSpacedRecalls lembrança espaçada;
 * - "developing" (em desenvolvimento): o resto.
 * Limiares em DIMENSION_THRESHOLDS: hipóteses iniciais, sem calibração.
 */
import { exerciseDimension, type EvidenceDimension } from "../content/schemas";
import { countedAssessment, THRESHOLDS } from "./mastery";

export type Dimension = EvidenceDimension;
export const DIMENSIONS: readonly Dimension[] = ["memorization", "comprehension", "application"];
export type ExerciseLevel = "recognition" | "guided" | "open" | "transfer";
export type DimensionState = "none" | "developing" | "solid";

/**
 * Limiares das três dimensões: HIPÓTESE INICIAL, sem calibração com dados reais (como os de mastery.ts).
 * Ajustar com o histórico de uso e registrar a mudança na ADR-0017; não são valores validados.
 * - solidRate: taxa mínima de acerto/lembrança para "sólido";
 * - minEvidence: cartões e itens exigidos, limitado ao que existe publicado do conceito naquela dimensão;
 * - minSpacedRecalls: lembranças espaçadas exigidas na memorização;
 * - spacedDays: intervalo mínimo, em dias, para uma lembrança contar como espaçada.
 */
export const DIMENSION_THRESHOLDS = { solidRate: 0.8, minEvidence: 2, minSpacedRecalls: 1, spacedDays: 1 } as const;

export const DIMENSION_LABEL: Record<Dimension, string> = { memorization: "Memorização", comprehension: "Compreensão", application: "Aplicação" };
export const DIMENSION_STATE_LABEL: Record<DimensionState, string> = { none: "sem evidência", developing: "em desenvolvimento", solid: "sólido" };

/**
 * Uma parte da memorização: cartões ou itens de memorização. `missed` (só itens): ids dos itens cuja última
 * tentativa contável está errada, para a recomendação mandar ao lugar certo (jogo der/die/das ou lição).
 */
export type MemorizationPart = { n: number; correct: number; available: number; missed?: string[] };

export type DimensionResult = {
  /** Cartões revisados + itens respondidos (memorização) ou itens respondidos (compreensão, aplicação). */
  n: number;
  /** Cartões lembrados na última revisão + itens cuja última tentativa contável está certa. */
  correct: number;
  rate: number | null;
  state: DimensionState;
  /** Cartões + itens publicados (memorização) ou itens publicados do conceito nesta dimensão. */
  available: number;
  /** Só memorização: lembranças espaçadas (cartões e itens). */
  spacedRecalls?: number;
  /** Só memorização: estabilidade FSRS média dos cartões revisados, em dias. */
  stabilityDays?: number | null;
  /** Só memorização: a parte dos cartões e a dos itens, para mostrar os números separados. */
  cards?: MemorizationPart;
  items?: MemorizationPart;
};
export type ConceptDimensions = Record<Dimension, DimensionResult>;

export type DimensionAttempt = { exerciseId: string; level: ExerciseLevel; evidence?: Dimension | null; correct: boolean; at: string };

export type DimensionEvidence = {
  attempts: DimensionAttempt[];
  cards: { cardId: string; stability: number; reviews: { rating: number; elapsedDays: number; at: string }[] }[];
  /** Itens publicados do conceito por dimensão (para a evidência mínima); os cartões vêm de `cards`. */
  available: Record<Dimension, number>;
};

/** Dimensão de um item: `evidence` explícito ou a regra pelo nível (exerciseDimension em src/content/schemas.ts). */
export const dimensionOf = (e: { level: ExerciseLevel; evidence?: Dimension | null }): Dimension =>
  exerciseDimension({ level: e.level, evidence: e.evidence ?? undefined });

const DAY = 86_400_000;

function state(n: number, rate: number | null, minN: number, extra = true): DimensionState {
  if (n === 0 || rate === null) return "none";
  return rate >= DIMENSION_THRESHOLDS.solidRate && n >= minN && extra ? "solid" : "developing";
}
const minEvidence = (available: number) => Math.max(1, Math.min(DIMENSION_THRESHOLDS.minEvidence, available));

function itemPart(attempts: DimensionAttempt[], available: number): MemorizationPart {
  const last = [...countedAssessment(attempts).values()];
  return { n: last.length, correct: last.filter((a) => a.correct).length, available, missed: last.filter((a) => !a.correct).map((a) => a.exerciseId).sort() };
}

function items(attempts: DimensionAttempt[], available: number): DimensionResult {
  const { n, correct } = itemPart(attempts, available);
  const rate = n ? correct / n : null;
  return { n, correct, rate, available, state: state(n, rate, minEvidence(available)) };
}

/**
 * Tentativas certas de item feitas ≥ spacedDays depois da anterior CONTADA do mesmo item. A primeira tentativa
 * nunca é espaçada, e refazer na hora não conta (a mesma sequência de countedAssessment).
 */
export function spacedItemRecalls(attempts: Pick<DimensionAttempt, "exerciseId" | "correct" | "at">[]): number {
  const gap = Math.max(THRESHOLDS.minGapDays, DIMENSION_THRESHOLDS.spacedDays) * DAY;
  const lastCounted = new Map<string, number>();
  let spaced = 0;
  for (const a of attempts.slice().sort((x, y) => x.at.localeCompare(y.at))) {
    const t = new Date(a.at).getTime();
    const prev = lastCounted.get(a.exerciseId);
    if (prev !== undefined && t - prev < gap) continue;
    if (prev !== undefined && a.correct) spaced++;
    lastCounted.set(a.exerciseId, t);
  }
  return spaced;
}

export function computeDimensions(e: DimensionEvidence): ConceptDimensions {
  const by = (d: Dimension) => e.attempts.filter((a) => dimensionOf(a) === d);
  const reviewed = e.cards.filter((c) => c.reviews.length > 0);
  const lastOk = reviewed.filter((c) => c.reviews.slice().sort((a, b) => a.at.localeCompare(b.at)).at(-1)!.rating >= 2).length;
  const cardRecalls = reviewed.reduce((s, c) => s + c.reviews.filter((r) => r.rating >= 2 && r.elapsedDays >= DIMENSION_THRESHOLDS.spacedDays).length, 0);
  const cards: MemorizationPart = { n: reviewed.length, correct: lastOk, available: e.cards.length };
  const memAttempts = by("memorization");
  const memItems = itemPart(memAttempts, e.available.memorization);
  const spacedRecalls = cardRecalls + spacedItemRecalls(memAttempts);
  const n = cards.n + memItems.n;
  const correct = cards.correct + memItems.correct;
  const available = cards.available + memItems.available;
  const memRate = n ? correct / n : null;
  const memorization: DimensionResult = {
    n, correct, rate: memRate, available, spacedRecalls, cards, items: memItems,
    stabilityDays: reviewed.length ? reviewed.reduce((s, c) => s + c.stability, 0) / reviewed.length : null,
    state: state(n, memRate, minEvidence(available), spacedRecalls >= DIMENSION_THRESHOLDS.minSpacedRecalls),
  };
  return {
    memorization,
    comprehension: items(by("comprehension"), e.available.comprehension),
    application: items(by("application"), e.available.application),
  };
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/**
 * Os números de uma dimensão em texto: "lembra 9 de 10 cartões", "acertou 0 de 2 itens de aplicação",
 * "lembra 2 de 3 cartões e acertou 4 de 5 itens de memorização".
 */
export function describeDimension(d: Dimension, r: DimensionResult): string {
  if (d === "memorization") {
    const c = r.cards ?? { n: r.n, correct: r.correct, available: r.available };
    const i = r.items ?? { n: 0, correct: 0, available: 0 };
    const parts = [
      c.n ? `lembra ${c.correct} de ${c.n} ${plural(c.n, "cartão", "cartões")}` : "",
      i.n ? `acertou ${i.correct} de ${i.n} ${plural(i.n, "item", "itens")} de memorização` : "",
    ].filter(Boolean);
    return parts.length ? parts.join(" e ") : "ainda não revisou cartões nem respondeu itens de memorização";
  }
  const what = d === "application" ? "de aplicação" : "de compreensão";
  if (!r.n && !r.available) return NO_ITEMS;
  return r.n ? `acertou ${r.correct} de ${r.n} ${plural(r.n, "item", "itens")} ${what}` : `ainda não respondeu itens ${what}`;
}

/** Compreensão ou aplicação sem nenhum item publicado do conceito: não há o que responder (não é "falta responder"). */
export const NO_ITEMS = "sem itens publicados";

/** Resumo para a tabela: "sólido · 9 de 10"; "sem itens publicados" quando a dimensão não tem item no conceito. */
export function dimensionCell(r: DimensionResult, d?: Dimension): string {
  if (r.n) return `${DIMENSION_STATE_LABEL[r.state]} · ${r.correct} de ${r.n}`;
  return d && d !== "memorization" && !r.available ? NO_ITEMS : DIMENSION_STATE_LABEL.none;
}

/**
 * Dimensão mais fraca de um conceito, para recomendar reforço: a de menor taxa entre as que TÊM evidência (n > 0) e
 * taxa abaixo do limiar. Falta de evidência não é fraqueza: dimensão sem resposta nunca é apontada (o caminho
 * normal da trilha, praticar e fazer a avaliação, já produz essa evidência). Empate: aplicação antes de
 * compreensão antes de memorização. null = nada a apontar.
 */
export function weakestDimension(dims: ConceptDimensions): Dimension | null {
  const order: Dimension[] = ["application", "comprehension", "memorization"];
  const low = order.filter((d) => dims[d].n > 0 && dims[d].rate !== null && dims[d].rate < DIMENSION_THRESHOLDS.solidRate);
  if (!low.length) return null;
  return low.sort((a, b) => (dims[a].rate ?? 0) - (dims[b].rate ?? 0) || order.indexOf(a) - order.indexOf(b))[0];
}

/** Frase com os números: "Lembra 9 de 10 cartões, mas acertou 0 de 2 itens de aplicação." */
export function dimensionSentence(dims: ConceptDimensions, weak: Dimension): string {
  const strong = DIMENSIONS.filter((d) => d !== weak && dims[d].n > 0).map((d) => describeDimension(d, dims[d]));
  const s = strong.length ? `${strong.join(" e ")}, mas ${describeDimension(weak, dims[weak])}` : describeDimension(weak, dims[weak]);
  return `${s.charAt(0).toUpperCase()}${s.slice(1)}.`;
}
