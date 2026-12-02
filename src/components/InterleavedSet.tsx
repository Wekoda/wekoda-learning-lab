"use client";
import { useState } from "react";
import { ExerciseCard } from "./ExerciseCard";
import type { PublicExercise } from "../learning/grade";

type Item = { lessonId: string; discipline: "physics" | "german"; ex: PublicExercise; title: string };

/**
 * Rodada de prática intercalada. Guarda a lista inicial no estado: depois de cada resposta o servidor
 * recalcula a seleção, e sem isso o item respondido sumiria junto com o feedback. A lista (quais itens e em que
 * ordem) fica fixa; a versão de cada item vem da seleção mais recente quando o item ainda está nela (ex.: depois
 * de uma resposta recusada como versão velha, o card recebe a versão atual). Item que saiu da seleção vai com `gone`:
 * respondido há menos de 12 h (inclusive em outra aba), trocado por outro de score maior depois de outras respostas
 * (pickInterleaved pega os de maior score) ou virada do dia. O card não troca de versão e, depois de uma recusa por
 * versão velha, avisa que o item saiu da rodada, pede para recarregar a página e não deixa reenviar.
 */
export function InterleavedSet({ items, conceptNames }: { items: Item[]; conceptNames: Record<string, string> }) {
  const [round] = useState(items);
  const latest = new Map(items.map((it) => [it.ex.id, it]));
  return (
    <>
      {round.map((first) => ({ it: latest.get(first.ex.id) ?? first, gone: !latest.has(first.ex.id) })).map(({ it, gone }) => (
        <div key={it.ex.id} className={it.discipline === "german" ? "lab-deu" : "lab-phys"}>
          <ExerciseCard lessonId={it.lessonId} context="practice" interleaved ex={it.ex} lang={it.discipline === "german" ? "de" : undefined}
            conceptNames={conceptNames} title={it.title} gone={gone} />
        </div>
      ))}
    </>
  );
}
