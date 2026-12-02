/**
 * Sessão de estudos do dia (Fase 8.1, ADR-0020). Função pura e determinística: transforma as recomendações do motor
 * (revisões vencidas, dificuldades, domínio, pré-requisitos) num roteiro que cabe no tempo disponível.
 *
 * Não sorteia nada: a ordem vem da prioridade pedagógica (LEARNING_DESIGN §6) e o corte vem do tempo.
 * 1. Revisões vencidas (até o limite diário): manter a retenção vem antes de conteúdo novo.
 * 2. Reforço de conceitos com sinais de dificuldade (no máximo 2).
 * 3. Avaliação começada e não terminada.
 * 4. Próxima lição liberada (ou a lição do pré-requisito que a libera), começando pela disciplina menos estudada
 *    nos últimos 7 dias. Uma lição maior que o tempo restante entra como "parte" só se sobrarem ≥ 10 min.
 * 5. Prática intercalada curta, se sobrar tempo.
 * O que não coube vai para `skipped`, com o motivo, em vez de sumir.
 */
import type { Recommendation } from "./recommend";

export type SessionBlock = {
  id: string;
  kind: Recommendation["kind"];
  title: string;
  reason: string;
  href?: string;
  cta?: string;
  discipline?: "physics" | "german";
  minutes: number;
  /** Só parte do bloco coube (ex.: metade da lição, parte das revisões). */
  partial?: string;
};

export type SessionInput = {
  /** Minutos que o aluno tem agora. */
  budgetMin: number;
  /** Recomendações do motor (src/learning/recommend.ts), já ordenadas por prioridade. */
  recs: Recommendation[];
  /** Revisões que cabem hoje (já limitadas pelo limite diário). */
  reviewsToday: number;
  /** Segundos por cartão (mediana real do aluno, ou o padrão). */
  secondsPerCard: number;
  /** Minutos estimados de cada lição (`estimatedMinutes`). */
  lessonMinutes: Record<string, number>;
  /** Itens restantes de avaliações começadas, por lição. */
  assessmentLeft: Record<string, number>;
  /** Minutos dos últimos 7 dias por disciplina (para começar pela menos estudada). */
  minutes7: { physics: number; german: number };
};

export type SessionPlan = { budgetMin: number; plannedMin: number; blocks: SessionBlock[]; skipped: { title: string; why: string }[] };

export const SESSION = { reinforceMin: 8, perAssessmentItemMin: 1.5, interleaveMin: 8, minLessonPartMin: 10, minBlockMin: 4, defaultSecondsPerCard: 20 } as const;
export const BUDGET_CHOICES = [15, 30, 45, 60, 90] as const;

const lessonIdOf = (r: Recommendation) => r.id.replace(/^(proxima|liberar|terminar)-/, "");

export function planSession(i: SessionInput): SessionPlan {
  const budget = Math.max(0, Math.round(i.budgetMin));
  let left = budget;
  const blocks: SessionBlock[] = [];
  const skipped: SessionPlan["skipped"] = [];
  const base = (r: Recommendation) => ({ id: r.id, kind: r.kind, title: r.title, reason: r.reason, href: r.href, cta: r.cta, discipline: r.discipline });
  const skip = (r: Recommendation, why: string) => skipped.push({ title: r.title, why });

  // 1. Revisões: priorizadas mesmo que ocupem o tempo todo (cartão atrasado custa mais amanhã).
  const review = i.recs.find((r) => r.kind === "review");
  if (review && i.reviewsToday > 0) {
    const perCard = i.secondsPerCard / 60;
    const fits = Math.max(1, Math.min(i.reviewsToday, Math.floor(left / perCard)));
    const minutes = Math.max(1, Math.ceil(fits * perCard));
    blocks.push({
      ...base(review), minutes,
      title: `Fazer ${fits} ${fits === 1 ? "revisão" : "revisões"}`,
      partial: fits < i.reviewsToday ? `${fits} de ${i.reviewsToday}: o resto fica para a próxima sessão` : undefined,
      reason: `${review.reason} Cerca de ${Math.round(i.secondsPerCard)} s por cartão.`,
    });
    left -= minutes;
  }

  // 2. Reforço de dificuldades.
  for (const r of i.recs.filter((x) => x.kind === "reinforce").slice(0, 2)) {
    if (left < SESSION.minBlockMin) { skip(r, "não coube no tempo de hoje"); continue; }
    const minutes = Math.min(SESSION.reinforceMin, left);
    blocks.push({ ...base(r), minutes });
    left -= minutes;
  }

  // 3. Avaliações começadas.
  for (const r of i.recs.filter((x) => x.kind === "finish")) {
    const n = i.assessmentLeft[lessonIdOf(r)] ?? 4;
    const need = Math.ceil(n * SESSION.perAssessmentItemMin);
    if (left < Math.min(need, SESSION.minBlockMin * 2)) { skip(r, `precisa de cerca de ${need} min`); continue; }
    const minutes = Math.min(need, left);
    blocks.push({ ...base(r), minutes, partial: minutes < need ? "termine o que der; os itens respondidos ficam gravados" : undefined });
    left -= minutes;
  }

  // 4. Próxima lição (ou a do pré-requisito), disciplina menos estudada primeiro. Sem "next" quando o motor pausou lições novas.
  const nexts = i.recs.filter((x) => x.kind === "next")
    .sort((a, b) => (a.discipline && b.discipline ? i.minutes7[a.discipline] - i.minutes7[b.discipline] : 0));
  const seenHref = new Set<string>();
  for (const r of nexts) {
    if (r.href && seenHref.has(r.href)) continue; // duas trilhas apontando para a mesma lição de pré-requisito
    if (r.href) seenHref.add(r.href);
    const lessonId = r.href?.replace(/^\/licao\//, "").split("#")[0] ?? lessonIdOf(r);
    const need = i.lessonMinutes[lessonId] ?? i.lessonMinutes[lessonIdOf(r)] ?? 20;
    if (left >= need) {
      blocks.push({ ...base(r), minutes: need });
      left -= need;
    } else if (left >= SESSION.minLessonPartMin) {
      blocks.push({ ...base(r), minutes: left, partial: `a lição leva cerca de ${need} min: faça até onde der; o app volta à última seção` });
      left = 0;
    } else {
      skip(r, `a lição leva cerca de ${need} min`);
    }
  }

  // 5. Prática intercalada, se sobrar.
  const inter = i.recs.find((x) => x.kind === "interleave");
  if (inter) {
    if (left >= SESSION.minBlockMin) {
      const minutes = Math.min(SESSION.interleaveMin, left);
      blocks.push({ ...base(inter), minutes });
      left -= minutes;
    } else skip(inter, "não coube no tempo de hoje");
  }

  // avisos de espera (ex.: lições novas pausadas pela fila) aparecem junto do que ficou de fora, com o motivo
  for (const w of i.recs.filter((x) => x.kind === "wait")) skipped.push({ title: w.title, why: w.reason.replace(/\.$/, "") });

  return { budgetMin: budget, plannedMin: budget - left, blocks, skipped };
}

/** Mediana dos tempos de revisão (ms) em segundos, limitada a 8–60 s; sem dados, o padrão. */
export function secondsPerCard(durationsMs: number[]): number {
  const xs = durationsMs.filter((x) => x > 0).sort((a, b) => a - b);
  if (xs.length < 5) return SESSION.defaultSecondsPerCard;
  const m = xs[Math.floor(xs.length / 2)] / 1000;
  return Math.min(60, Math.max(8, m));
}

/** Tempo padrão da sessão: o que falta da meta do dia, nunca menos de 15 min. */
export function defaultBudget(goalMinutes: number, minutesToday: number): number {
  return Math.max(15, goalMinutes - minutesToday);
}
