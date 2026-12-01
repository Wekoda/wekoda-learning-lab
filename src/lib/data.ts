/**
 * Dados do lado do servidor: catálogo de conteúdo (lido uma vez) e o progress.db.
 */
import { loadCatalog, type Catalog } from "../content/load";
import { getProgressDb, registerCatalog } from "../db/progress";
import type { Concept, Lesson } from "../content/schemas";
import { publishedLessons } from "../content/lifecycle";

const g = globalThis as unknown as { __wekodaCatalog?: Catalog; __wekodaRegistered?: boolean };

export function catalog(): Catalog {
  if (!g.__wekodaCatalog || process.env.NODE_ENV === "development") {
    const { catalog, errors } = loadCatalog();
    if (errors.length) throw new Error(`Conteúdo inválido em content/:\n${errors.join("\n")}`);
    g.__wekodaCatalog = catalog;
    g.__wekodaRegistered = false;
  }
  return g.__wekodaCatalog;
}

export function db() {
  const d = getProgressDb();
  if (!g.__wekodaRegistered) {
    registerCatalog(d, catalog());
    g.__wekodaRegistered = true;
  }
  return d;
}

export function lessonById(id: string): Lesson | undefined {
  return catalog().lessons.find((l) => l.id === id);
}

/** Lições que entram no fluxo de aprendizagem (só `published`). */
export function learnableLessons(): Lesson[] {
  return publishedLessons(catalog().lessons);
}

export function conceptById(id: string): Concept | undefined {
  for (const t of catalog().tracks) {
    const c = t.concepts.find((x) => x.id === id);
    if (c) return c;
  }
}

export const LAB = {
  physics: { slug: "fisica", name: "Física", cls: "lab-phys" },
  german: { slug: "alemao", name: "Alemão", cls: "lab-deu" },
} as const;
