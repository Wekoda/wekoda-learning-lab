import { LESSON_STATUS_LABEL } from "../content/lifecycle";
import type { LessonStatus } from "../content/schemas";

/** Estado da lição escrito por extenso (a cor e a borda só reforçam o texto). */
export function LessonStatusBadge({ status }: { status: LessonStatus }) {
  return <span className={`status-badge status-${status}`}><span className="visually-hidden">Estado: </span>{LESSON_STATUS_LABEL[status]}</span>;
}

export function PlannedBadge() {
  return <span className="status-badge status-planned"><span className="visually-hidden">Estado: </span>Planejado</span>;
}
