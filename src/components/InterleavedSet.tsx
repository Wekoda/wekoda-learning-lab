"use client";
import { useState } from "react";
import { ExerciseCard } from "./ExerciseCard";
import type { PublicExercise } from "../learning/grade";

type Item = { lessonId: string; discipline: "physics" | "german"; ex: PublicExercise; title: string };

/**
 * Rodada de prática intercalada. Guarda a lista inicial no estado: depois de cada resposta o servidor
 * recalcula a seleção, e sem isso o item respondido sumiria junto com o feedback.
 */
export function InterleavedSet({ items, conceptNames }: { items: Item[]; conceptNames: Record<string, string> }) {
  const [round] = useState(items);
  return (
    <>
      {round.map((it) => (
        <div key={it.ex.id} className={it.discipline === "german" ? "lab-deu" : "lab-phys"}>
          <ExerciseCard lessonId={it.lessonId} context="practice" interleaved ex={it.ex} lang={it.discipline === "german" ? "de" : undefined}
            conceptNames={conceptNames} title={it.title} />
        </div>
      ))}
    </>
  );
}
