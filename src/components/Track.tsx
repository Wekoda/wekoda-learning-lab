import type { Track as T } from "../content/schemas";
import { STATE_LABEL, type MasteryState } from "../learning/mastery";
import { MasteryNode } from "./MasteryNode";

export function TrackLine({ track, states, current }: { track: T; states: Record<string, MasteryState>; current?: string }) {
  const s = (id: string) => states[id] ?? "unseen";
  return (
    <ol className="track-line" tabIndex={0} aria-label={`Conceitos de ${track.title}, em ordem de pré-requisito`}>
      {track.concepts.map((c, i) => {
        const prev = track.concepts[i - 1];
        const done = !!prev && ["mastered", "retained"].includes(s(prev.id)) && s(c.id) !== "unseen";
        return (
          <li key={c.id} className={done ? "done" : ""} aria-current={c.id === current ? "step" : undefined}>
            <MasteryNode state={s(c.id)} />
            <span>{c.name}<span className="visually-hidden">: {STATE_LABEL[s(c.id)]}{c.id === current ? ", próximo a estudar" : ""}</span></span>
          </li>
        );
      })}
    </ol>
  );
}

export function Legend() {
  return (
    <ul className="legend" aria-label="Legenda dos estados de domínio">
      {(Object.keys(STATE_LABEL) as MasteryState[]).map((k) => (
        <li key={k} className="lab-phys"><MasteryNode state={k} />{STATE_LABEL[k]}</li>
      ))}
    </ul>
  );
}
