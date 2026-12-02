/**
 * Ciclo de vida das lições (draft → in_review → validated → published → archived).
 *
 * Regra de aprendizagem: SOMENTE lições `published` alimentam progresso, avaliações, domínio,
 * cartões/revisões, recomendações, prática intercalada, palavras do leitor, jogo de artigos e indicadores.
 * As outras aparecem no catálogo (com o estado escrito) e podem ser vistas em modo prévia
 * (WEKODA_DEV_MODE=1), mas nunca gravam no progress.db.
 *
 * Funções puras: o "escopo de aprendizagem" calculado aqui é o que o progress.db usa para filtrar
 * tentativas, cartões e revisões já gravados (ver registerCatalog em src/db/progress.ts).
 */
import type { Catalog } from "./load";
import { ARTICLE_CONCEPT, articleGameNouns, allExercises } from "./load";
import { exerciseDimension, type EvidenceDimension, type Exercise, type Lesson, type LessonStatus } from "./schemas";

export const LESSON_STATUSES: readonly LessonStatus[] = ["draft", "in_review", "validated", "published", "archived"];

/** Rótulos em texto (a identificação do estado nunca depende só de cor). */
export const LESSON_STATUS_LABEL: Record<LessonStatus, string> = {
  draft: "Rascunho",
  in_review: "Em revisão",
  validated: "Validada",
  published: "Publicada",
  archived: "Arquivada",
};

/** Explicação curta de cada estado, mostrada na página da lição. */
export const LESSON_STATUS_HELP: Record<LessonStatus, string> = {
  draft: "ainda não revisada com as fontes",
  in_review: "conteúdo conferido, aguardando aprovação final",
  validated: "revisada e aprovada, aguardando publicação",
  published: "liberada para estudo",
  archived: "retirada do estudo",
};

export { ARTICLE_CONCEPT } from "./load";

export const isPublished = (l: Pick<Lesson, "status">) => l.status === "published";

export function publishedLessons(lessons: Lesson[]): Lesson[] {
  return lessons.filter(isPublished);
}

/** Id do exercício gravado por uma jogada do jogo de artigos. */
export const articleExerciseId = (lemma: string) => `artigo-${lemma.toLocaleLowerCase("de-DE")}`;
/** Tentativa gravada por uma jogada do jogo de artigos (ids `artigo-*`; nenhum exercício de lição usa esse prefixo). */
export const isArticleExerciseId = (id: string) => id.startsWith("artigo-");

/** Id do cartão criado ao marcar uma palavra como "Aprendendo" no leitor. */
export const wordCardId = (lemma: string) => `palavra-${lemma.toLocaleLowerCase("de-DE").replace(/[^a-z0-9äöüß]+/g, "-")}`;

export type LearningScope = {
  lessons: string[];
  exercises: string[];
  cards: string[];
  concepts: string[];
};

/**
 * O que pode contar como evidência de aprendizagem: ids de lições publicadas, dos exercícios delas
 * (inclui as jogadas do jogo de artigos), dos cartões (de lição e de palavra do vocabulário delas)
 * e dos conceitos que elas tocam.
 */
export function learningScope(catalog: Pick<Catalog, "lessons">): LearningScope {
  const lessons = new Set<string>(), exercises = new Set<string>(), cards = new Set<string>(), concepts = new Set<string>();
  for (const l of publishedLessons(catalog.lessons)) {
    lessons.add(l.id);
    for (const s of l.sections) concepts.add(s.newConceptId);
    for (const e of allExercises(l)) {
      exercises.add(e.id);
      for (const c of e.conceptIds) concepts.add(c);
    }
    for (const k of l.cards) {
      cards.add(k.id);
      for (const c of k.conceptIds) concepts.add(c);
    }
    for (const n of articleGameNouns(l)) exercises.add(articleExerciseId(n));
    for (const v of l.vocab) {
      cards.add(wordCardId(v.lemma));
      if (v.pos === "noun") concepts.add(ARTICLE_CONCEPT);
    }
  }
  return { lessons: [...lessons], exercises: [...exercises], cards: [...cards], concepts: [...concepts] };
}

/**
 * Item publicado com o que as dimensões e a regra de aplicação precisam saber. `dimension` já resolvida
 * (`evidence` do exercício ou a regra pelo nível; ver exerciseDimension em schemas.ts).
 */
export type ScopeItem = { id: string; level: Exercise["level"]; dimension: EvidenceDimension; assessment: boolean; conceptIds: string[] };

/**
 * Jogadas do jogo der/die/das: gênero e artigo de substantivo isolado, sem contexto a interpretar. É recuperação
 * lexical, então contam como MEMORIZAÇÃO (decisão do Paulo, 2026-12-02), nunca como compreensão. O nível
 * (formato) continua recognition.
 */
export const ARTICLE_GAME_ITEM = { level: "recognition", dimension: "memorization" } as const satisfies Pick<ScopeItem, "level" | "dimension">;

/**
 * Itens (exercícios) das lições publicadas com nível, dimensão e papel: base das dimensões memorização/compreensão/
 * aplicação (src/learning/dimensions.ts) e da regra "avaliação com item transfer exige acertar um transfer".
 * Ativação (previsão antes da lição) fica de fora: não liga a conceito. Jogadas do jogo der/die/das: ARTICLE_GAME_ITEM.
 */
export function scopeItems(catalog: Pick<Catalog, "lessons">): ScopeItem[] {
  const out = new Map<string, ScopeItem>();
  for (const l of publishedLessons(catalog.lessons)) {
    const activation = new Set(l.activation.map((e) => e.id));
    const assessed = new Set(l.assessment.map((e) => e.id));
    for (const e of allExercises(l)) {
      if (!activation.has(e.id)) out.set(e.id, { id: e.id, level: e.level, dimension: exerciseDimension(e), assessment: assessed.has(e.id), conceptIds: e.conceptIds });
    }
    for (const n of articleGameNouns(l)) out.set(articleExerciseId(n), { id: articleExerciseId(n), ...ARTICLE_GAME_ITEM, assessment: false, conceptIds: [ARTICLE_CONCEPT] });
  }
  return [...out.values()];
}

/** Modo de desenvolvimento/administração: lições não publicadas abrem inteiras, em prévia (nada é gravado). */
export function isDevMode(env: Record<string, string | undefined> = process.env): boolean {
  return env.WEKODA_DEV_MODE === "1";
}

/**
 * Como o servidor trata uma lição: "learn" (publicada: grava), "preview" (não publicada em modo de
 * desenvolvimento: mostra e corrige, não grava) ou "blocked" (não publicada: recusa exercícios).
 */
export function lessonMode(lesson: Pick<Lesson, "status">, env: Record<string, string | undefined> = process.env): "learn" | "preview" | "blocked" {
  if (isPublished(lesson)) return "learn";
  return isDevMode(env) ? "preview" : "blocked";
}

// ---------- Catálogo: estrutura curricular planejada e filtro por estado ----------

/** Filtro do catálogo: um estado de lição, "planned" (conceitos sem lição) ou "active" (padrão: tudo menos arquivadas). */
export type CatalogFilter = LessonStatus | "planned" | "active";

export function parseCatalogFilter(raw: unknown): CatalogFilter {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return typeof v === "string" && (v === "planned" || (LESSON_STATUSES as readonly string[]).includes(v)) ? (v as CatalogFilter) : "active";
}

export type CurriculumEntry =
  | { kind: "lesson"; lesson: Lesson }
  | { kind: "planned"; concept: { id: string; name: string; description: string } };

/**
 * Estrutura curricular na ordem da trilha: cada lição aparece na posição do primeiro conceito que ensina;
 * conceitos que nenhuma lição ativa (não arquivada) ensina aparecem como "planejado".
 * Lições cujos conceitos não estão na trilha vão para o fim, na ordem do campo `order`.
 */
export function curriculum(
  track: { concepts: { id: string; name: string; description: string }[] },
  lessons: Lesson[],
  filter: CatalogFilter = "active",
): CurriculumEntry[] {
  const active = lessons.filter((l) => l.status !== "archived");
  const taughtActive = new Set(active.flatMap((l) => l.sections.map((s) => s.newConceptId)));
  const show = (l: Lesson) => (filter === "active" ? l.status !== "archived" : l.status === filter);
  const showPlanned = filter === "active" || filter === "planned";
  const out: CurriculumEntry[] = [];
  const placed = new Set<string>();
  const sorted = [...lessons].sort((a, b) => a.order - b.order);
  for (const c of track.concepts) {
    for (const l of sorted) {
      if (placed.has(l.id) || !l.sections.some((s) => s.newConceptId === c.id)) continue;
      placed.add(l.id);
      if (show(l)) out.push({ kind: "lesson", lesson: l });
    }
    if (!taughtActive.has(c.id) && showPlanned) out.push({ kind: "planned", concept: c });
  }
  for (const l of sorted) if (!placed.has(l.id) && show(l)) out.push({ kind: "lesson", lesson: l });
  return out;
}

/** Uma linha da lista compacta da trilha: posição (1…n), conceito, nomes dos pré-requisitos e lições ativas que o ensinam. */
export type OutlineRow = {
  position: number;
  concept: { id: string; name: string };
  prerequisites: string[];
  lessons: Lesson[];
};

/**
 * Lista compacta da trilha, na ordem da trilha e com a posição de cada conceito. Filtro "active": todos os conceitos
 * (os que têm lição ativa trazem a lição); "planned": só os sem lição ativa (arquivada não conta); outros filtros: [].
 */
export function trackOutline(
  track: { concepts: { id: string; name: string; prerequisites: string[] }[] },
  lessons: Lesson[],
  filter: CatalogFilter = "active",
): OutlineRow[] {
  if (filter !== "active" && filter !== "planned") return [];
  const name = new Map(track.concepts.map((c) => [c.id, c.name]));
  const active = [...lessons].filter((l) => l.status !== "archived").sort((a, b) => a.order - b.order);
  const rows = track.concepts.map((c, i) => ({
    position: i + 1,
    concept: { id: c.id, name: c.name },
    prerequisites: c.prerequisites.map((p) => name.get(p) ?? p),
    lessons: active.filter((l) => l.sections.some((s) => s.newConceptId === c.id)),
  }));
  return filter === "planned" ? rows.filter((r) => r.lessons.length === 0) : rows;
}
