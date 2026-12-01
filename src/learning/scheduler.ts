/**
 * Agendamento de revisões com ts-fsrs 6 (ADR-0005). Mantém o formato da tabela card_state.
 */
import { createEmptyCard, fsrs, State, type Card, type Grade } from "ts-fsrs";

const scheduler = fsrs({ enable_fuzz: false });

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

export function review(r: CardRow, rating: 1 | 2 | 3 | 4, now: Date, createdAt: string): { next: CardRow; elapsed: number } {
  const elapsed = elapsedDays(r, now, createdAt);
  const out = scheduler.next(toCard(r), now, rating as Grade);
  return { next: fromCard(r.card_id, out.card, elapsed), elapsed };
}

/** Prévia dos intervalos para cada nota, para mostrar nos botões. */
export function preview(r: CardRow, now: Date): Record<1 | 2 | 3 | 4, string> {
  const rec = scheduler.repeat(toCard(r), now);
  const label = (d: Date) => {
    const min = (d.getTime() - now.getTime()) / 60_000;
    if (min < 60) return `${Math.max(1, Math.round(min))} min`;
    if (min < 1440) return `${Math.round(min / 60)} h`;
    const days = Math.round(min / 1440);
    return days === 1 ? "1 dia" : `${days} dias`;
  };
  return { 1: label(rec[1].card.due), 2: label(rec[2].card.due), 3: label(rec[3].card.due), 4: label(rec[4].card.due) };
}
