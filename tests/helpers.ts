/**
 * Apoio aos testes: o conteúdo real está todo em draft/in_review, e só lições `published` gravam evidência.
 * Os testes do motor usam uma CÓPIA em memória do catálogo com as lições marcadas como publicadas.
 * Nada aqui toca em content/ nem é usado pelo app.
 */
import type { Catalog } from "../src/content/load";

export function asPublished(catalog: Catalog): Catalog {
  return { ...catalog, lessons: catalog.lessons.map((l) => ({ ...l, status: "published" as const })) };
}
