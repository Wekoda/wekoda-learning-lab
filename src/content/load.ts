/**
 * Carrega e valida todo o conteúdo de content/ (trilhas, lições, fontes) e confere as referências cruzadas.
 * Usado pelo app (leitura no servidor), por `npm run content:check` e pelos testes.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve, relative } from "node:path";
import { exerciseDimension, Lesson, Source, Track, type Exercise } from "./schemas";
import { checkEquation } from "./dimensions";

export const CONTENT_ROOT = resolve(/*turbopackIgnore: true*/ process.env.WEKODA_CONTENT_DIR ?? join(process.cwd(), "content"));

export type Catalog = {
  tracks: Track[];
  lessons: Lesson[];
  sources: Source[];
};

const walk = (d: string): string[] =>
  readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));

export function loadCatalog(root = CONTENT_ROOT): { catalog: Catalog; errors: string[]; files: string[] } {
  const catalog: Catalog = { tracks: [], lessons: [], sources: [] };
  const errors: string[] = [];
  const files = walk(root).filter((f) => f.endsWith(".json")).sort();
  for (const file of files) {
    const rel = relative(root, file);
    let data: unknown;
    try {
      data = JSON.parse(readFileSync(file, "utf8"));
    } catch (e) {
      errors.push(`${rel}: JSON inválido (${(e as Error).message})`);
      continue;
    }
    const kind = rel.startsWith("sources") ? "source" : rel.endsWith("track.json") ? "track" : "lesson";
    const schema = kind === "source" ? Source : kind === "track" ? Track : Lesson;
    const r = schema.safeParse(data);
    if (!r.success) {
      errors.push(...r.error.issues.map((i) => `${rel}: ${i.path.join(".")}: ${i.message}`));
      continue;
    }
    if (kind === "source") catalog.sources.push(r.data as Source);
    else if (kind === "track") catalog.tracks.push(r.data as Track);
    else {
      const lesson = r.data as Lesson;
      for (const eq of lesson.equations) {
        const c = checkEquation(eq);
        if (!c.ok) errors.push(...c.errors.map((e) => `${rel}: ${eq.id}: ${e}`));
      }
      catalog.lessons.push(lesson);
    }
  }
  errors.push(...crossCheck(catalog));
  const disc = (d: string) => (d === "physics" ? 0 : 1);
  catalog.tracks.sort((a, b) => disc(a.discipline) - disc(b.discipline));
  catalog.lessons.sort((a, b) => disc(a.discipline) - disc(b.discipline) || a.order - b.order);
  return { catalog, errors, files };
}

/** Conceito ligado às jogadas do jogo der/die/das e aos cartões de substantivo do leitor (reexportado em lifecycle.ts). */
export const ARTICLE_CONCEPT = "genero-artigo-definido";

/**
 * Substantivos do jogo der/die/das: os do vocabulário com plural, menos
 * - os que aparecem na avaliação (o jogo é prática e daria a resposta antes; "nenhum item de avaliação repete a prática");
 * - os já cobrados em itens de MEMORIZAÇÃO do gênero (conceito ARTICLE_CONCEPT) da verificação rápida ou da prática da
 *   mesma lição: o mesmo fato não conta duas ou três vezes como memorização logo depois de ver o gabarito.
 */
export function articleGameNouns(lesson: Lesson): string[] {
  const genderRecall = [...lesson.sections.flatMap((s) => s.quickCheck), ...lesson.practice]
    .filter((e) => e.conceptIds.includes(ARTICLE_CONCEPT) && exerciseDimension(e) === "memorization");
  const covered = JSON.stringify([lesson.assessment, genderRecall]).toLocaleLowerCase("de-DE");
  const word = (w: string) => new RegExp(`(^|[^\\p{L}])${w.toLocaleLowerCase("de-DE")}($|[^\\p{L}])`, "u");
  return lesson.vocab.filter((v) => v.pos === "noun" && v.plural !== null && !word(v.lemma).test(covered)).map((v) => v.lemma);
}

/** Exercícios que entram nas dimensões (verificação rápida, prática, avaliação; a ativação fica de fora). */
export function dimensionExercises(lesson: Lesson): Exercise[] {
  return [...lesson.sections.flatMap((s) => s.quickCheck), ...lesson.practice, ...lesson.assessment];
}

export function allExercises(lesson: Lesson): Exercise[] {
  return [...lesson.activation, ...lesson.sections.flatMap((s) => s.quickCheck), ...lesson.practice, ...lesson.assessment];
}

function crossCheck(c: Catalog): string[] {
  const errors: string[] = [];
  const concepts = new Map(c.tracks.flatMap((t) => t.concepts.map((x) => [x.id, x] as const)));
  const tracks = new Set(c.tracks.map((t) => t.id));
  const sources = new Set(c.sources.map((s) => s.id));
  const exerciseIds = new Set<string>();
  const cardIds = new Set<string>();
  for (const t of c.tracks)
    for (const k of t.concepts)
      for (const r of k.refs ?? []) if (!sources.has(r.sourceId)) errors.push(`${t.id}: conceito ${k.id}: fonte inexistente ${r.sourceId}`);
  for (const l of c.lessons) {
    if (!tracks.has(l.trackId)) errors.push(`${l.id}: trilha inexistente ${l.trackId}`);
    const ids = [
      ...l.prerequisiteConceptIds,
      ...l.sections.map((s) => s.newConceptId),
      ...allExercises(l).flatMap((e) => e.conceptIds),
      ...l.cards.flatMap((k) => k.conceptIds),
    ];
    for (const id of ids) if (!concepts.has(id)) errors.push(`${l.id}: conceito inexistente ${id}`);
    for (const r of [...l.sourceRefs, ...l.cards.flatMap((k) => (k.sourceRef ? [k.sourceRef] : []))])
      if (!sources.has(r.sourceId)) errors.push(`${l.id}: fonte inexistente ${r.sourceId}`);
    // ids de exercícios e de variantes são únicos no catálogo inteiro (a tentativa grava o item base e a variante)
    for (const e of allExercises(l)) {
      for (const id of [e.id, ...(e.variants ?? []).map((v) => v.id)]) {
        if (exerciseIds.has(id)) errors.push(`${l.id}: exercício repetido ${id}`);
        // `artigo-*` é reservado às jogadas do jogo der/die/das (as recomendações separam jogo de item por esse prefixo)
        if (id.startsWith("artigo-")) errors.push(`${l.id}: id de exercício ${id} usa o prefixo reservado artigo-`);
        exerciseIds.add(id);
      }
    }
    // Cadeado (ADR-0017 §4): dominar um conceito exige acertar um item transfer da avaliação publicada que o marca.
    // Se esse item estiver na avaliação de uma lição que tem o conceito como PRÉ-REQUISITO, a lição fica bloqueada
    // até o conceito ser dominado, e o conceito só se domina respondendo a lição bloqueada. Recusado aqui.
    for (const e of l.assessment) {
      if (e.level !== "transfer") continue;
      for (const c of e.conceptIds.filter((x) => l.prerequisiteConceptIds.includes(x)))
        errors.push(`${l.id}: item transfer de avaliação ${e.id} marca o conceito pré-requisito ${c} (o domínio de ${c} dependeria de uma lição que ${c} bloqueia)`);
    }
    for (const k of l.cards) {
      if (cardIds.has(k.id)) errors.push(`${l.id}: cartão repetido ${k.id}`);
      cardIds.add(k.id);
    }
    if (l.status === "validated" || l.status === "published") {
      // publicada exige o mesmo que validada: fontes da lição validated (o schema de Source exige rightsCheckedAt)
      const bad = [...new Set(l.sourceRefs.map((r) => r.sourceId))].filter((id) => c.sources.find((s) => s.id === id)?.validation !== "validated");
      if (bad.length) errors.push(`${l.id}: lição ${l.status} usa fonte não validada (${bad.join(", ")})`);
      // dimensão explícita (ADR-0017 §3): na publicação, cada item que conta precisa dizer a operação cognitiva
      // (a regra pelo nível é só a transição para rascunhos). Variantes herdam do item base; ativação não conta.
      for (const e of dimensionExercises(l))
        if (e.evidence === undefined) errors.push(`${l.id}: lição ${l.status} tem exercício sem evidence: ${e.id} (memorization, comprehension ou application)`);
    }
  }
  return errors;
}
