/**
 * Regras de navegação pedagógica: qual lição continuar, qual conceito está "em foco"
 * e se uma lição está liberada (P1: domínio antes de avançar).
 */
import type { Lesson, Track } from "../content/schemas";
import type { MasteryState } from "../learning/mastery";

const isMastered = (s?: MasteryState) => s === "mastered" || s === "retained";

/** Pré-requisitos que bloqueiam: só os ensinados por uma lição do catálogo e ainda não dominados.
 *  Pré-requisitos sem lição no app aparecem como aviso, sem bloquear (o app ainda não tem como medi-los). */
export function lessonGate(lesson: Lesson, lessons: Lesson[], states: Record<string, MasteryState>) {
  const taught = new Map(lessons.flatMap((l) => l.sections.map((s) => [s.newConceptId, l] as const)));
  const blocking = lesson.prerequisiteConceptIds.filter((c) => taught.has(c) && taught.get(c)!.id !== lesson.id && !isMastered(states[c]));
  const unmeasured = lesson.prerequisiteConceptIds.filter((c) => !taught.has(c) && !isMastered(states[c]));
  return { locked: blocking.length > 0, blocking, unmeasured };
}

export function focusConcept(track: Track, lessons: Lesson[], states: Record<string, MasteryState>) {
  const taught = new Set(lessons.filter((l) => l.trackId === track.id).flatMap((l) => l.sections.map((s) => s.newConceptId)));
  return track.concepts.find((c) => taught.has(c.id) && !isMastered(states[c.id]))?.id;
}

/** "Domine X para abrir Y": o próximo conceito que depende do foco. */
export function nextUnlock(track: Track, focus?: string) {
  if (!focus) return null;
  const f = track.concepts.find((c) => c.id === focus)!;
  const next = track.concepts.find((c) => c.prerequisites.includes(focus));
  return next ? { focus: f.name, next: next.name } : null;
}
