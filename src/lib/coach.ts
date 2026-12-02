/**
 * Junta a evidência do progress.db com o catálogo para as telas do Painel e de Hoje.
 * Toda recomendação nasce de tentativas e revisões reais (P8: exposição ≠ domínio).
 */
import { assessmentResult, conceptDimensions, conceptStats, dailyQueue, exerciseHistory, lessonStatuses, masteryDetails, masteryStates, minutesByDiscipline7 } from "../db/progress";
import { pickInterleaved, recommend } from "../learning/recommend";
import { conceptById, db, learnableLessons } from "./data";
import { lessonGate } from "./plan";

export const discOf = (conceptId: string) => conceptById(conceptId)?.discipline;

export function coach(now = new Date()) {
  const d = db();
  // só lições publicadas alimentam recomendações, prática intercalada e avaliações (ciclo de vida)
  const lessons = learnableLessons();
  const states = masteryStates(d);
  const statuses = lessonStatuses(d);
  const stats = conceptStats(d, now);
  const queue = dailyQueue(d, now);
  const blocking = [...new Set(lessons.flatMap((l) => lessonGate(l, lessons, states).blocking))];
  const details = masteryDetails(d, blocking);
  const history = exerciseHistory(d);
  const interleaved = pickInterleaved(lessons, states, stats, history, 6, now);
  const recs = recommend({
    queue, lessons, statuses, states, details, stats,
    conceptName: (id) => conceptById(id)?.name ?? id,
    assessment: Object.fromEntries(lessons.map((l) => [l.id, assessmentResult(d, l)])),
    gate: (l) => lessonGate(l, lessons, states),
    minutes7: minutesByDiscipline7(d, discOf, now),
    hasInterleaving: interleaved.length >= 2,
    dimensions: conceptDimensions(d),
    answered: new Set(history.keys()),
  });
  return { recs, queue, interleaved, states, statuses };
}
