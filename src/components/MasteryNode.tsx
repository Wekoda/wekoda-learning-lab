import type { MasteryState } from "../learning/mastery";

const PATH: Record<MasteryState, string> = {
  unseen: "",
  exposed: "M14 14 L14 4 A10 10 0 0 1 24 14 Z",
  practicing: "M14 4 A10 10 0 0 1 14 24 Z",
  mastered: "M14 4 A10 10 0 1 1 13.99 4 Z",
  retained: "M14 4 A10 10 0 1 1 13.99 4 Z",
};

/** Ícone do estado de domínio: a forma (não só a cor) diz o estado. */
export function MasteryNode({ state }: { state: MasteryState }) {
  return (
    <svg className="node" viewBox="0 0 28 28" aria-hidden="true">
      {state === "retained" && <circle className="ring" cx="14" cy="14" r="13" />}
      <circle cx="14" cy="14" r="10" />
      {PATH[state] && <path d={PATH[state]} />}
    </svg>
  );
}
