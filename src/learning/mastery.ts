/**
 * Estado de domínio de um conceito (docs/LEARNING_DESIGN.md §5).
 *
 * não visto → exposto (só viu) → em prática (tem tentativas) → dominado → retido
 * - dominado: a avaliação do conceito soma ≥ 80% de acertos E há ≥ 2 revisões bem-sucedidas
 *   (nota ≥ 2, com ≥ 1 dia desde a revisão anterior do cartão) feitas em sessões separadas por ≥ 20 h
 *   e depois do último lapso.
 * - avaliação: vale a última tentativa "contável" de cada item. Uma tentativa só conta se a anterior
 *   contada do mesmo item tem ≥ 1 dia; refazer na hora (depois de ver o gabarito) não muda a nota.
 * - aplicação (condição do Paulo na ADR-0014): se a avaliação publicada do conceito tem item de nível transfer,
 *   dominar exige que pelo menos um desses itens esteja certo na sua última tentativa contável.
 * - retido: dominado E alguma dessas revisões com ≥ 21 dias de intervalo.
 * - lapso: uma revisão "De novo" (1) zera as revisões espaçadas anteriores do conceito.
 * Exposição nunca conta como evidência de domínio (CLAUDE.md, regra 6).
 * Os limiares são hipóteses iniciais (ver docs/DECISIONS.md) e ficam aqui em um só lugar.
 */
export const THRESHOLDS = { assessment: 0.8, spacedReviews: 2, minGapDays: 1, sessionGapHours: 20, retainedGapDays: 21 } as const;

const HOUR = 3_600_000;
const t = (iso: string) => new Date(iso).getTime();

/**
 * Tentativas de avaliação que contam: por item, a primeira e depois só as feitas ≥ 1 dia após a anterior contada.
 * Devolve a última contada de cada item.
 */
export function countedAssessment<A extends { exerciseId: string; correct: boolean; at: string }>(attempts: A[]): Map<string, A> {
  const out = new Map<string, A>();
  for (const a of attempts.slice().sort((x, y) => x.at.localeCompare(y.at))) {
    const prev = out.get(a.exerciseId);
    if (!prev || t(a.at) - t(prev.at) >= THRESHOLDS.minGapDays * 24 * HOUR) out.set(a.exerciseId, a);
  }
  return out;
}

/** Quando o item de avaliação pode ser respondido de novo (null = já pode). */
export function assessmentLockedUntil(previous: string[], now: Date): Date | null {
  const counted = countedAssessment(previous.map((at) => ({ exerciseId: "x", correct: false, at })));
  const last = counted.get("x");
  if (!last) return null;
  const until = t(last.at) + THRESHOLDS.minGapDays * 24 * HOUR;
  return until > now.getTime() ? new Date(until) : null;
}

export type MasteryState = "unseen" | "exposed" | "practicing" | "mastered" | "retained";

export type ConceptEvidence = {
  viewed: boolean;
  attempts: { exerciseId: string; context: "quick_check" | "practice" | "assessment" | "interleaved"; correct: boolean; at: string }[];
  reviews: { rating: number; elapsedDays: number; at: string }[];
  /** Itens de avaliação publicados do conceito com nível transfer (vazio = a regra de aplicação não se aplica). */
  transferItems?: string[];
};

/** O que falta para o próximo estado (usado nas recomendações, nunca inventado). */
export type MasteryDetail = {
  assessed: number; assessmentScore: number; spacedReviews: number; lapsedRecently: boolean;
  /** Itens transfer da avaliação do conceito (0 = não exigido) e quantos estão certos na última tentativa contável. */
  transferItems: number; transferCorrect: number;
};
export type Mastery = { state: MasteryState; score: number; evidence: number; detail?: MasteryDetail };

export function computeMastery(e: ConceptEvidence): Mastery {
  const evidence = e.attempts.length + e.reviews.length;
  if (!evidence) return { state: e.viewed ? "exposed" : "unseen", score: 0, evidence: 0 };

  const assessed = [...countedAssessment(e.attempts.filter((x) => x.context === "assessment")).values()];
  const assessmentScore = assessed.length ? assessed.filter((a) => a.correct).length / assessed.length : 0;

  const recent = e.attempts.slice().sort((a, b) => a.at.localeCompare(b.at)).slice(-10);
  const practiceScore = recent.length ? recent.filter((a) => a.correct).length / recent.length : 0;
  const score = assessed.length ? assessmentScore : practiceScore;

  const reviews = e.reviews.slice().sort((a, b) => a.at.localeCompare(b.at));
  let lastLapse = -1;
  reviews.forEach((r, i) => { if (r.rating === 1) lastLapse = i; });
  // Revisões espaçadas depois do último lapso, uma por sessão (sessões separadas por ≥ 20 h).
  const spaced: typeof reviews = [];
  for (const r of reviews.slice(lastLapse + 1)) {
    if (r.rating < 2 || r.elapsedDays < THRESHOLDS.minGapDays) continue;
    const prev = spaced[spaced.length - 1];
    if (prev && t(r.at) - t(prev.at) < THRESHOLDS.sessionGapHours * HOUR) {
      if (r.elapsedDays > prev.elapsedDays) spaced[spaced.length - 1] = { ...r, at: prev.at }; // mesma sessão: guarda o maior intervalo
      continue;
    }
    spaced.push(r);
  }

  const transfer = new Set(e.transferItems ?? []);
  const transferCorrect = assessed.filter((a) => transfer.has(a.exerciseId) && a.correct).length;
  const detail: MasteryDetail = {
    assessed: assessed.length, assessmentScore, spacedReviews: spaced.length, lapsedRecently: lastLapse >= 0 && lastLapse >= reviews.length - 2,
    transferItems: transfer.size, transferCorrect,
  };
  const mastered = assessed.length > 0 && assessmentScore >= THRESHOLDS.assessment && spaced.length >= THRESHOLDS.spacedReviews
    && (transfer.size === 0 || transferCorrect >= 1);
  if (!mastered) return { state: "practicing", score, evidence, detail };
  const retained = spaced.some((r) => r.elapsedDays >= THRESHOLDS.retainedGapDays);
  return { state: retained ? "retained" : "mastered", score, evidence, detail };
}

export const STATE_LABEL: Record<MasteryState, string> = {
  unseen: "não visto",
  exposed: "exposto (leu, sem prática)",
  practicing: "em prática",
  mastered: "dominado",
  retained: "retido (revisão após 21+ dias)",
};
