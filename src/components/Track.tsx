import type { Track as T } from "../content/schemas";
import { STATE_LABEL, type MasteryState } from "../learning/mastery";
import { trackSummary } from "../lib/track-scroll";
import { MasteryNode } from "./MasteryNode";
import { TrackScroller } from "./TrackScroller";

/**
 * Trilho de conceitos (lista ordenada, rolável na horizontal). O TrackScroller rola o trilho até o conceito
 * atual ao carregar e dá Home/End e setas por item; a linha abaixo diz a posição do atual no total.
 */
export function TrackLine({ track, states, current }: { track: T; states: Record<string, MasteryState>; current?: string }) {
  const s = (id: string) => states[id] ?? "unseen";
  const summaryId = `trilha-pos-${track.id}`;
  const currentIndex = track.concepts.findIndex((c) => c.id === current);
  return (
    <>
      <TrackScroller>
        <ol className="track-line" tabIndex={0} aria-label={`Conceitos de ${track.title}, em ordem de pré-requisito`} aria-describedby={summaryId}>
          {track.concepts.map((c, i) => {
            const prev = track.concepts[i - 1];
            const done = !!prev && ["mastered", "retained"].includes(s(prev.id)) && s(c.id) !== "unseen";
            return (
              <li key={c.id} className={done ? "done" : ""} data-state={s(c.id)} aria-current={c.id === current ? "step" : undefined}>
                <MasteryNode state={s(c.id)} />
                <span>{c.name}<span className="visually-hidden">: {STATE_LABEL[s(c.id)]}{c.id === current ? ", próximo a estudar" : ""}</span></span>
              </li>
            );
          })}
        </ol>
      </TrackScroller>
      <p id={summaryId} className="track-pos">{trackSummary(track.concepts.map((c) => c.name), currentIndex)}</p>
    </>
  );
}

/** Legenda dos estados. `lab`: cor do laboratório da página; sem ele (Painel, com os dois), cor neutra. */
export function Legend({ lab }: { lab?: "lab-phys" | "lab-deu" }) {
  return (
    <ul className="legend" aria-label="Legenda dos estados de domínio">
      {(Object.keys(STATE_LABEL) as MasteryState[]).map((k) => (
        <li key={k} className={lab ?? "lab-neutral"}><MasteryNode state={k} />{STATE_LABEL[k]}</li>
      ))}
    </ul>
  );
}
