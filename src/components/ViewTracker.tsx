"use client";
import { useEffect } from "react";
import { recordLessonView } from "../app/actions";

/**
 * Registra exposição: a abertura da lição e cada seção que aparece na tela (uma vez por visita).
 * O servidor guarda no máximo uma linha por lição e seção por dia (essa guarda dispensa chave de idempotência).
 */
export function ViewTracker({ lessonId, sectionIds }: { lessonId: string; sectionIds: string[] }) {
  useEffect(() => {
    recordLessonView(lessonId, null).catch(() => {});
    const seen = new Set<string>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const id = e.target.id;
        if (e.isIntersecting && !seen.has(id)) {
          seen.add(id);
          recordLessonView(lessonId, id).catch(() => {});
        }
      }
    }, { threshold: 0.4 });
    for (const id of sectionIds) {
      const el = document.getElementById(id);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, [lessonId, sectionIds]);
  return null;
}
