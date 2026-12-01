/**
 * Agendamento de revisões com ts-fsrs 6 (ADR-0009). Mantém o formato da tabela card_state.
 */
import { createEmptyCard, fsrs, State, type Card, type Grade } from "ts-fsrs";

/** Retenção-alvo padrão do FSRS (LEARNING_DESIGN §8). O aluno pode ajustar entre 0,80 e 0,97 em /ajustes. */
export const DEFAULT_RETENTION = 0.9;
export const RETENTION_RANGE = [0.8, 0.97] as const;
const schedulers = new Map<number, ReturnType<typeof fsrs>>();
function scheduler(retention = DEFAULT_RETENTION) {
  const r = Math.min(RETENTION_RANGE[1], Math.max(RETENTION_RANGE[0], retention));
  let s = schedulers.get(r);
  if (!s) schedulers.set(r, (s = fsrs({ enable_fuzz: false, request_retention: r })));
  return s;
}

export type CardRow = {
  card_id: string;
  due: string;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: number;
  last_review: string | null;
};

export function newCardRow(cardId: string, now: Date): CardRow {
  return fromCard(cardId, createEmptyCard(now), 0);
}

function toCard(r: CardRow): Card {
  return {
    due: new Date(r.due),
    stability: r.stability,
    difficulty: r.difficulty,
    scheduled_days: r.scheduled_days,
    learning_steps: r.learning_steps,
    reps: r.reps,
    lapses: r.lapses,
    state: r.state as State,
    last_review: r.last_review ? new Date(r.last_review) : undefined,
  } as Card;
}

function fromCard(cardId: string, c: Card, elapsedDays: number): CardRow {
  return {
    card_id: cardId,
    due: c.due.toISOString(),
    stability: c.stability,
    difficulty: c.difficulty,
    elapsed_days: elapsedDays,
    scheduled_days: c.scheduled_days,
    learning_steps: c.learning_steps,
    reps: c.reps,
    lapses: c.lapses,
    state: c.state,
    last_review: c.last_review ? c.last_review.toISOString() : null,
  };
}

/** Dias desde a última revisão (ou desde a criação, se nunca revisado). */
export function elapsedDays(r: CardRow, now: Date, createdAt: string): number {
  const from = new Date(r.last_review ?? createdAt).getTime();
  return Math.max(0, (now.getTime() - from) / 86_400_000);
}

export function review(r: CardRow, rating: 1 | 2 | 3 | 4, now: Date, createdAt: string, retention = DEFAULT_RETENTION): { next: CardRow; elapsed: number } {
  const elapsed = elapsedDays(r, now, createdAt);
  const out = scheduler(retention).next(toCard(r), now, rating as Grade);
  return { next: fromCard(r.card_id, out.card, elapsed), elapsed };
}

/** Prévia dos intervalos para cada nota, para mostrar nos botões. */
export function preview(r: CardRow, now: Date, retention = DEFAULT_RETENTION): Record<1 | 2 | 3 | 4, string> {
  const rec = scheduler(retention).repeat(toCard(r), now);
  const label = (d: Date) => {
    const min = (d.getTime() - now.getTime()) / 60_000;
    if (min < 60) return `${Math.max(1, Math.round(min))} min`;
    if (min < 1440) return `${Math.round(min / 60)} h`;
    const days = Math.round(min / 1440);
    return days === 1 ? "1 dia" : `${days} dias`;
  };
  return { 1: label(rec[1].card.due), 2: label(rec[2].card.due), 3: label(rec[3].card.due), 4: label(rec[4].card.due) };
}
