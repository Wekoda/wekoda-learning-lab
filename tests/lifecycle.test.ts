/** Ciclo de vida das lições: schema, content:check, escopo de aprendizagem, catálogo e filtros no progress.db. */
import { describe, expect, it, beforeEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "../src/db/migrate";
import { loadCatalog, type Catalog } from "../src/content/load";
import { LessonStatus } from "../src/content/schemas";
import {
  articleExerciseId, curriculum, isDevMode, learningScope, lessonMode, parseCatalogFilter, trackOutline, wordCardId,
} from "../src/content/lifecycle";
import {
  completeLesson, conceptStats, dailyQueue, dashboard, designCriteria, dueCards, exerciseHistory, history, lessonStatuses,
  masteredLast7Days, masteryStates, NotPublishedError, recordAttempt, recordView, reflections, registerCatalog, reviewCard,
  saveReflection, setWordStatus, viewedSections, wordStatuses,
} from "../src/db/progress";
import { asPublished } from "./helpers";

const actual = loadCatalog().catalog; // conteúdo real, com as lições já publicadas
// Base dos testes de "não publicada": o conteúdo real com as publicadas devolvidas a in_review.
const real: Catalog = { ...actual, lessons: actual.lessons.map((l) => (l.status === "published" ? { ...l, status: "in_review" as const } : l)) };
const published = asPublished(real);
const lesson = (c: Catalog, id: string) => c.lessons.find((l) => l.id === id)!;
const t0 = new Date("2026-12-01T15:00:00Z");
const day = (n: number) => new Date(t0.getTime() + n * 86_400_000);
const discOf = (c: string) => real.tracks.find((t) => t.concepts.some((x) => x.id === c))?.discipline;

describe("schema e content:check", () => {
  it("aceita os cinco estados e mais nenhum", () => {
    expect(LessonStatus.options).toEqual(["draft", "in_review", "validated", "published", "archived"]);
    expect(LessonStatus.safeParse("deprecated").success).toBe(false);
  });

  it("nenhuma lição real mudou de estado", () => {
    expect(Object.fromEntries(actual.lessons.map((l) => [l.id, l.status]))).toEqual({
      "grandezas-e-unidades": "published", "escalares-e-vetores": "published", "posicao-velocidade-aceleracao": "published",
      "movimento-retilineo-uniforme": "published",
      "movimento-uniformemente-variado": "published", "queda-livre": "published", "lancamento-obliquo": "published",
      "sich-vorstellen": "published", "perguntas-w": "published", "numeros-e-plural": "published",
      "saudacoes-e-despedidas": "published", "pronomes-pessoais": "published", "sein-und-haben": "published", "artigos-der-die-das": "published",
    });
  });

  it("campo order: único por disciplina, 1…n, na mesma ordem do primeiro conceito que cada lição ensina na trilha", () => {
    for (const t of real.tracks) {
      const pos = new Map(t.concepts.map((c, i) => [c.id, i]));
      const mine = real.lessons.filter((l) => l.discipline === t.discipline);
      const byOrder = [...mine].sort((a, b) => a.order - b.order);
      expect(byOrder.map((l) => l.order)).toEqual(mine.map((_, i) => i + 1));
      const first = (l: (typeof mine)[number]) => Math.min(...l.sections.map((s) => pos.get(s.newConceptId) ?? Infinity));
      expect(byOrder.map((l) => l.id)).toEqual([...mine].sort((a, b) => first(a) - first(b)).map((l) => l.id));
    }
  });

  it("published exige o mesmo que validated: fontes validadas", () => {
    const dir = mkdtempSync(join(tmpdir(), "wekoda-content-"));
    cpSync("content", dir, { recursive: true });
    const set = (file: string, status: string) => {
      const p = join(dir, file);
      writeFileSync(p, JSON.stringify({ ...JSON.parse(readFileSync(p, "utf8")), status }));
    };
    // fonte de volta a draft na cópia: lição published/validated que a cita é recusada
    const src = join(dir, "sources/de-wiktionary.json");
    writeFileSync(src, JSON.stringify({ ...JSON.parse(readFileSync(src, "utf8")), validation: "draft" }));
    set("german/sich-vorstellen.json", "published");
    set("german/perguntas-w.json", "validated");
    set("german/numeros-e-plural.json", "archived");
    const { errors } = loadCatalog(dir);
    expect(errors.some((e) => e.startsWith("sich-vorstellen: lição published usa fonte não validada"))).toBe(true);
    expect(errors.some((e) => e.startsWith("perguntas-w: lição validated usa fonte não validada"))).toBe(true);
    expect(errors.some((e) => e.startsWith("numeros-e-plural"))).toBe(false); // arquivada não exige
  });
});

describe("escopo de aprendizagem", () => {
  it("só lições publicadas entram", () => {
    const pub = actual.lessons.filter((l) => l.status === "published").map((l) => l.id);
    expect([...learningScope(actual).lessons].sort()).toEqual([...pub].sort());
    const none = real.lessons.map((l) => (l.status === "published" ? { ...l, status: "in_review" as const } : l));
    expect(learningScope({ lessons: none })).toEqual({ lessons: [], exercises: [], cards: [], concepts: [] });
    const one = { lessons: none.map((l) => (l.id === "sich-vorstellen" ? { ...l, status: "published" as const } : l)) };
    const s = learningScope(one);
    expect(s.lessons).toEqual(["sich-vorstellen"]);
    expect(s.exercises).toContain(articleExerciseId("Apfel"));
    expect(s.exercises).not.toContain(articleExerciseId("Tisch")); // já cobrado em item de memorização da prática (M4)
    expect(s.cards).toContain(wordCardId("Buch"));
    expect(s.cards).not.toContain("card-alcance-formula");
    expect(s.concepts).toContain("genero-artigo-definido");
  });

  it("modo da lição: publicada aprende; não publicada só em prévia com WEKODA_DEV_MODE=1", () => {
    expect(lessonMode({ status: "published" }, {})).toBe("learn");
    expect(lessonMode({ status: "published" }, { WEKODA_DEV_MODE: "1" })).toBe("learn");
    for (const s of ["draft", "in_review", "validated", "archived"] as const) {
      expect(lessonMode({ status: s }, {})).toBe("blocked");
      expect(lessonMode({ status: s }, { WEKODA_DEV_MODE: "1" })).toBe("preview");
    }
    expect(isDevMode({ WEKODA_DEV_MODE: "true" })).toBe(false); // só "1" liga
    expect(isDevMode({})).toBe(false);
  });
});

describe("catálogo", () => {
  const track = real.tracks.find((t) => t.discipline === "physics")!;
  const mine = real.lessons.filter((l) => l.discipline === "physics");

  it("mostra lições e conceitos planejados na ordem da trilha", () => {
    const e = curriculum(track, mine);
    const ids = e.map((x) => (x.kind === "lesson" ? `L:${x.lesson.id}` : `P:${x.concept.id}`));
    // começo da trilha: cada lição na posição do primeiro conceito que ensina, entre os planejados
    expect(ids.slice(0, 15)).toEqual([
      "L:grandezas-e-unidades", "L:escalares-e-vetores", "P:mat-derivada", "P:mat-regras-derivacao",
      "L:posicao-velocidade-aceleracao", "L:movimento-retilineo-uniforme",
      "L:movimento-uniformemente-variado", "L:queda-livre",
      "P:mat-antiderivada", "P:mat-integral-definida", "P:cinematica-por-integracao", "P:cinematica-2d",
      "L:lancamento-obliquo", "P:primeira-lei-newton", "P:segunda-lei-newton",
    ]);
    // lições na ordem da trilha, uma vez cada; todo conceito não ensinado aparece planejado, na ordem da trilha
    expect(ids.filter((x) => x.startsWith("L:"))).toEqual([
      "L:grandezas-e-unidades", "L:escalares-e-vetores", "L:posicao-velocidade-aceleracao", "L:movimento-retilineo-uniforme",
      "L:movimento-uniformemente-variado", "L:queda-livre", "L:lancamento-obliquo",
    ]);
    const taught = new Set(mine.flatMap((l) => l.sections.map((s) => s.newConceptId)));
    expect(ids.filter((x) => x.startsWith("P:"))).toEqual(track.concepts.filter((c) => !taught.has(c.id)).map((c) => `P:${c.id}`));
  });

  it("arquivadas ficam ocultas por padrão e aparecem pelo filtro; o conceito delas volta a ser planejado", () => {
    // queda-livre arquivada e lancamento-obliquo em rascunho só neste teste (no real as duas estão publicadas)
    const withArchived = mine.map((l) => (l.id === "queda-livre" ? { ...l, status: "archived" as const } : l.id === "lancamento-obliquo" ? { ...l, status: "draft" as const } : l));
    const def = curriculum(track, withArchived);
    expect(def.some((x) => x.kind === "lesson" && x.lesson.id === "queda-livre")).toBe(false);
    expect(def.some((x) => x.kind === "planned" && x.concept.id === "queda-livre")).toBe(true);
    expect(curriculum(track, withArchived, "archived").map((x) => (x.kind === "lesson" ? x.lesson.id : x.concept.id))).toEqual(["queda-livre"]);
    expect(curriculum(track, withArchived, "draft").map((x) => (x.kind === "lesson" ? x.lesson.id : ""))).toEqual(["lancamento-obliquo"]);
    expect(curriculum(track, withArchived, "planned").every((x) => x.kind === "planned")).toBe(true);
  });

  it("lista compacta da trilha: todos os conceitos numerados, com pré-requisitos e a lição de quem tem", () => {
    const rows = trackOutline(track, mine);
    expect(rows.map((r) => r.position)).toEqual(track.concepts.map((_, i) => i + 1));
    expect(rows.map((r) => r.concept.id)).toEqual(track.concepts.map((c) => c.id));
    const mruv = rows.find((r) => r.concept.id === "mruv")!;
    expect(mruv.position).toBe(11);
    expect(mruv.prerequisites).toEqual(["MRU", "Aceleração em 1D"]);
    expect(mruv.lessons.map((l) => l.id)).toEqual(["movimento-uniformemente-variado"]);
    expect(rows[0].prerequisites).toEqual([]);
    // a lição aparece em cada conceito que ensina; o primeiro deles é a posição dela na lista de lições
    expect(rows.filter((r) => r.lessons.some((l) => l.id === "lancamento-obliquo")).map((r) => r.position)).toEqual([17, 18]);
    expect(rows.filter((r) => r.lessons.length === 0)).toHaveLength(track.concepts.length - 12);
  });

  it("lista compacta com filtro: Planejado só os sem lição ativa (com a posição da trilha); outros estados, vazia", () => {
    // queda-livre arquivada e lancamento-obliquo em rascunho só neste teste (no real as duas estão publicadas)
    const withArchived = mine.map((l) => (l.id === "queda-livre" ? { ...l, status: "archived" as const } : l.id === "lancamento-obliquo" ? { ...l, status: "draft" as const } : l));
    const planned = trackOutline(track, withArchived, "planned");
    expect(planned.every((r) => r.lessons.length === 0)).toBe(true);
    expect(planned.find((r) => r.concept.id === "queda-livre")?.position).toBe(12); // arquivada não conta como lição
    expect(planned.map((r) => r.concept.id)).toEqual(curriculum(track, withArchived, "planned").map((x) => (x.kind === "planned" ? x.concept.id : "")));
    expect(trackOutline(track, mine, "draft")).toEqual([]);
    expect(trackOutline(track, mine, "archived")).toEqual([]);
  });

  it("filtro inválido vira o padrão", () => {
    expect(parseCatalogFilter(undefined)).toBe("active");
    expect(parseCatalogFilter("published")).toBe("published");
    expect(parseCatalogFilter(["archived", "draft"])).toBe("archived");
    expect(parseCatalogFilter("<script>")).toBe("active");
  });
});

describe("progress.db: lição não publicada não grava", () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = new DatabaseSync(":memory:");
    migrate(db, "progress");
    registerCatalog(db, real);
  });

  it("recusa visualização, tentativa, conclusão, cartão, palavra e autoavaliação", () => {
    const l = lesson(real, "lancamento-obliquo");
    expect(() => recordView(db, l, null, t0)).toThrow(NotPublishedError);
    expect(() => recordAttempt(db, { exerciseId: "qc-componente-x", conceptIds: ["componentes-velocidade"], context: "quick_check", answer: {}, correct: true, confidence: 3, durationMs: 1000, contentVersion: 1 }, t0)).toThrow(NotPublishedError);
    expect(() => completeLesson(db, l, t0)).toThrow(NotPublishedError);
    expect(() => setWordStatus(db, { lemma: "Buch", status: "learning", front: "x", back: "y", context: "z" }, t0)).toThrow(NotPublishedError);
    expect(() => saveReflection(db, l.id, "texto", 2, t0)).toThrow(NotPublishedError);
    for (const t of ["attempt", "lesson_view", "lesson_progress", "card", "word_status", "reflection"]) {
      expect((db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n, t).toBe(0);
    }
  });

  it("uma lição publicada passa no meio de rascunhos", () => {
    const mixed = { ...real, lessons: real.lessons.map((l) => (l.id === "lancamento-obliquo" ? { ...l, status: "published" as const } : l)) };
    registerCatalog(db, mixed);
    expect(() => recordView(db, lesson(mixed, "lancamento-obliquo"), null, t0)).not.toThrow();
    expect(() => recordView(db, lesson(mixed, "perguntas-w"), null, t0)).toThrow(NotPublishedError);
    // a mesma lição com status alterado no objeto não engana a checagem
    expect(() => recordView(db, { ...lesson(mixed, "perguntas-w"), status: "published" }, null, t0)).toThrow(NotPublishedError);
  });

  it("sem registerCatalog nada conta (falha fechada)", () => {
    const bare = new DatabaseSync(":memory:");
    migrate(bare, "progress");
    expect(() => recordAttempt(bare, { exerciseId: "qc-componente-x", conceptIds: ["componentes-velocidade"], context: "quick_check", answer: {}, correct: true, confidence: 3, durationMs: 1000, contentVersion: 1 }, t0)).toThrow(NotPublishedError);
  });
});

describe("progress.db: dados antigos de lição não publicada ficam fora sem serem apagados", () => {
  it("tentativas, cartões, revisões, domínio, eventos e indicadores somem; voltam se a lição for publicada", () => {
    const db = new DatabaseSync(":memory:");
    migrate(db, "progress");
    // Simula o banco do Paulo: evidência gravada quando a lição contava.
    registerCatalog(db, published);
    const l = lesson(published, "lancamento-obliquo");
    recordView(db, l, null, t0);
    for (const e of l.assessment) recordAttempt(db, { exerciseId: e.id, conceptIds: e.conceptIds, context: "assessment", answer: {}, correct: false, confidence: 4, durationMs: 60_000, contentVersion: 1 }, t0);
    completeLesson(db, l, t0);
    reviewCard(db, "card-alcance-formula", 1, 10_000, t0);
    saveReflection(db, l.id, "texto", 2, t0);
    setWordStatus(db, { lemma: "Buch", status: "learning", front: "___ Buch", back: "das Buch", context: "Das Buch." }, t0);
    expect(masteryStates(db)["alcance-lancamento"]).toBe("practicing");
    expect(dueCards(db, day(1)).length).toBeGreaterThan(0);
    const counts = () => Object.fromEntries(["attempt", "card", "card_state", "review_log", "reflection", "lesson_progress", "concept_mastery", "mastery_event", "word_status"]
      .map((t) => [t, (db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n]));
    const before = counts();

    // A lição volta a ser rascunho (é o caso de hoje: todo o conteúdo real é draft/in_review).
    registerCatalog(db, real, day(1));
    expect(dueCards(db, day(1))).toEqual([]);
    expect(dailyQueue(db, day(1))).toMatchObject({ dueTotal: 0, doneToday: 0, cards: [] });
    expect(dashboard(db, t0)).toMatchObject({ due: { total: 0 }, minutesToday: 0, weak: [], lastLesson: null });
    expect(dashboard(db, t0).week.every((w) => !w.studied)).toBe(true);
    expect(masteryStates(db)).toEqual({});
    expect(lessonStatuses(db)).toEqual({});
    expect(viewedSections(db, l.id)).toEqual([]);
    expect(conceptStats(db, t0).size).toBe(0);
    expect(exerciseHistory(db).size).toBe(0);
    expect(masteredLast7Days(db, t0)).toEqual([]);
    const h = history(db, discOf, t0);
    expect(h.events).toEqual([]);
    expect(h.calibration.every((c) => c.n === 0)).toBe(true);
    expect(h.days.every((d) => d.physics === 0 && d.german === 0)).toBe(true);
    expect(designCriteria(db, ["alcance-lancamento"], t0)).toMatchObject({ retention: { n: 0 }, unseenAssessment: { n: 0 }, reflections: { completed: 0, reflected: 0 } });
    expect(reflections(db)).toEqual([]);
    expect(wordStatuses(db)).toEqual({}); // palavra de lição não publicada não aparece no leitor
    expect(() => reviewCard(db, "card-alcance-formula", 3, 1000, day(1))).toThrow(NotPublishedError);
    expect(counts()).toEqual(before); // nada apagado, nenhum evento novo

    // Publicada de novo: tudo volta.
    registerCatalog(db, published, day(1));
    expect(masteryStates(db)["alcance-lancamento"]).toBe("practicing");
    expect(dueCards(db, day(1)).length).toBeGreaterThan(0);
    expect(reflections(db)).toHaveLength(1);
    expect(wordStatuses(db)).toEqual({ Buch: "learning" });
  });

  it("domínio vindo de lição não publicada não contamina conceito de lição publicada", () => {
    const db = new DatabaseSync(":memory:");
    migrate(db, "progress");
    registerCatalog(db, published);
    // tentativa numa lição alemã que depois deixa de ser publicada
    const de = lesson(published, "sich-vorstellen");
    const ex = de.practice[0];
    recordAttempt(db, { exerciseId: ex.id, conceptIds: ex.conceptIds, context: "practice", answer: {}, correct: true, confidence: 3, durationMs: 1000, contentVersion: 1 }, t0);
    expect(masteryStates(db)[ex.conceptIds[0]]).toBe("practicing");
    const onlyPhysics = { ...published, lessons: published.lessons.map((l) => (l.discipline === "german" ? { ...l, status: "draft" as const } : l)) };
    registerCatalog(db, onlyPhysics, day(1));
    expect(masteryStates(db)[ex.conceptIds[0]]).toBeUndefined();
    // o cache foi corrigido sem registrar evento de mudança de desempenho
    expect((db.prepare("SELECT state FROM concept_mastery WHERE concept_id = ?").get(ex.conceptIds[0]) as { state: string }).state).toBe("unseen");
    expect((db.prepare("SELECT COUNT(*) n FROM mastery_event WHERE concept_id = ?").get(ex.conceptIds[0]) as { n: number }).n).toBe(1);
  });
});
