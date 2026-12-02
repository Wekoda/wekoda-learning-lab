/**
 * Dimensão pela operação cognitiva (decisão do Paulo, 2026-12-02; ADR-0017 §3): campo `evidence` dos exercícios,
 * jogo der/die/das como memorização, memorização = cartões + itens de recuperação.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Exercise, exerciseDimension } from "../src/content/schemas";
import { allExercises, loadCatalog, type Catalog } from "../src/content/load";
import { ARTICLE_CONCEPT, articleExerciseId, scopeItems } from "../src/content/lifecycle";
import { migrate } from "../src/db/migrate";
import { conceptDimensions, recordAttempt, registerCatalog, reviewCard, setWordStatus } from "../src/db/progress";
import { computeDimensions, describeDimension, dimensionSentence, type DimensionEvidence } from "../src/learning/dimensions";
import { dimensionTarget, recommend, type RecommendInput } from "../src/learning/recommend";

const t0 = new Date("2026-12-02T15:00:00Z");
const at = (days: number, hours = 0) => new Date(t0.getTime() + days * 86_400_000 + hours * 3_600_000).toISOString();

const mc = (over: Record<string, unknown> = {}) => ({
  type: "multiple_choice", id: "art-tisch", conceptIds: ["genero-artigo-definido"], level: "recognition", prompt: "Qual é o artigo de „Tisch“?",
  options: [{ id: "a", text: "der Tisch", correct: true, feedback: "Isso." }, { id: "b", text: "die Tisch", correct: false, feedback: "Não." }],
  ...over,
});
const issues = (x: unknown) => {
  const r = Exercise.safeParse(x);
  return r.success ? [] : r.error.issues.map((i) => i.message);
};

describe("schema: campo evidence", () => {
  it("sem evidence vale a regra antiga pelo nível", () => {
    expect(issues(mc())).toEqual([]);
    expect(exerciseDimension({ level: "recognition" })).toBe("comprehension");
    expect(exerciseDimension({ level: "guided" })).toBe("comprehension");
    expect(exerciseDimension({ level: "open" })).toBe("comprehension");
    expect(exerciseDimension({ level: "transfer" })).toBe("application");
  });

  it("evidence explícito define a dimensão", () => {
    const ex = Exercise.parse(mc({ evidence: "memorization" }));
    expect(exerciseDimension(ex)).toBe("memorization");
    expect(exerciseDimension({ level: "open", evidence: "comprehension" })).toBe("comprehension");
  });

  it("recusa application fora de transfer e transfer marcado como memorização ou compreensão", () => {
    expect(issues(mc({ evidence: "application" }))).toEqual([`art-tisch: evidence "application" exige level "transfer" (é recognition)`]);
    expect(issues(mc({ level: "transfer", evidence: "memorization" }))[0]).toMatch(/item transfer .* não pode ser marcado como memorization/);
    expect(issues(mc({ level: "transfer", evidence: "comprehension" }))[0]).toMatch(/não pode ser marcado como comprehension/);
    expect(issues(mc({ level: "transfer", evidence: "application" }))).toEqual([]);
    expect(issues(mc({ evidence: "lembrar" })).length).toBeGreaterThan(0); // valor fora do enum
  });

  it("variante herda a dimensão do item base e não pode mudá-la", () => {
    const variant = (evidence?: string) => ({ ...mc({ id: "art-tisch-v2", prompt: "Qual é o artigo de „Stuhl“?" }), ...(evidence ? { evidence } : {}) });
    expect(issues(mc({ evidence: "memorization", variants: [variant()] }))).toEqual([]);
    expect(issues(mc({ evidence: "memorization", variants: [variant("memorization")] }))).toEqual([]);
    expect(issues(mc({ evidence: "memorization", variants: [variant("comprehension")] }))).toEqual([
      "variante art-tisch-v2: evidence comprehension diferente da dimensão do item base (memorization)",
    ]);
    // base sem evidence (compreensão pela regra do nível): variante não pode virar memorização
    expect(issues(mc({ variants: [variant("memorization")] }))).toEqual([
      "variante art-tisch-v2: evidence memorization diferente da dimensão do item base (comprehension)",
    ]);
  });

  it("content:check (loadCatalog) acusa a incoerência no arquivo da lição", () => {
    const dir = mkdtempSync(join(tmpdir(), "wekoda-evidence-"));
    cpSync("tests/fixtures/content", dir, { recursive: true });
    const p = join(dir, "physics/licao-teste.json");
    const l = JSON.parse(readFileSync(p, "utf8"));
    l.assessment.find((e: { id: string }) => e.id === "t-av-transfer").evidence = "memorization";
    l.practice.find((e: { id: string }) => e.id === "t-pr-guiado").evidence = "application";
    writeFileSync(p, JSON.stringify(l));
    const errors = loadCatalog(dir).errors.join("\n");
    expect(errors).toContain("t-av-transfer: item transfer (contexto novo) não pode ser marcado como memorization");
    expect(errors).toContain(`t-pr-guiado: evidence "application" exige level "transfer" (é guided)`);
  });
});

describe("conteúdo real: classificação pela operação cognitiva", () => {
  const { catalog, errors } = loadCatalog(resolve("content"));
  const items = catalog.lessons.flatMap((l) => allExercises(l).map((e) => ({ lesson: l.id, e })));
  it("conteúdo válido", () => expect(errors).toEqual([]));
  it("gênero/artigo de substantivo isolado é sempre memorização", () => {
    const isolated = items.filter(({ e }) => e.type === "multiple_choice" && /^Qual é o artigo de „[^“]+“\?$/.test(e.prompt));
    expect(isolated.length).toBeGreaterThanOrEqual(5);
    for (const { e } of isolated) expect(exerciseDimension(e), e.id).toBe("memorization");
  });
  it("plural de palavra que está na lição é memorização; plural de palavra nova em situação nova é aplicação", () => {
    const dim = (id: string) => exerciseDimension(items.find((x) => x.e.id === id)!.e);
    expect(["pr-np-tomaten", "pr-np-glaeser", "pr-np-autos"].map(dim)).toEqual(["memorization", "memorization", "memorization"]);
    expect(["av-np-compra-bananen", "av-np-taxis", "av-np-lehrer"].map(dim)).toEqual(["application", "application", "application"]);
    expect(["qc-np-die-eier", "pr-np-die-aepfel", "av-np-corrigir-kinos"].map(dim)).toEqual(["comprehension", "comprehension", "comprehension"]);
  });
  it("nenhum item transfer foi rebaixado e nenhuma variante declara outra dimensão", () => {
    for (const { e } of items) {
      if (e.level === "transfer") expect(exerciseDimension(e), e.id).toBe("application");
      for (const v of e.variants ?? []) expect(v.evidence ?? exerciseDimension(e), v.id).toBe(exerciseDimension(e));
    }
  });
});

describe("computeDimensions: memorização = cartões + itens de recuperação", () => {
  const empty: DimensionEvidence = { attempts: [], cards: [], available: { memorization: 2, comprehension: 1, application: 0 } };

  it("item com evidence memorization entra na memorização, não na compreensão", () => {
    const d = computeDimensions({ ...empty, attempts: [
      { exerciseId: "m1", level: "recognition", evidence: "memorization", correct: true, at: at(0) },
      { exerciseId: "c1", level: "recognition", correct: false, at: at(0) }, // sem evidence: regra antiga (compreensão)
    ] });
    expect(d.memorization).toMatchObject({ n: 1, correct: 1, items: { n: 1, correct: 1, available: 2 }, cards: { n: 0, correct: 0, available: 0 } });
    expect(d.comprehension).toMatchObject({ n: 1, correct: 0 });
    expect(describeDimension("memorization", d.memorization)).toBe("acertou 1 de 1 item de memorização");
  });

  it("taxa sobre o conjunto e lembrança espaçada também por item (≥ 1 dia depois da anterior contada)", () => {
    const cards = [{ cardId: "k1", stability: 2, reviews: [{ rating: 3, elapsedDays: 0, at: at(0) }] }];
    const attempts = [
      { exerciseId: "m1", level: "recognition" as const, evidence: "memorization" as const, correct: false, at: at(0) },
      { exerciseId: "m1", level: "recognition" as const, evidence: "memorization" as const, correct: true, at: at(0, 1) }, // refeito na hora: não conta
      { exerciseId: "m2", level: "guided" as const, evidence: "memorization" as const, correct: true, at: at(0) },
    ];
    const sameDay = computeDimensions({ ...empty, cards, attempts });
    expect(sameDay.memorization).toMatchObject({ n: 3, correct: 2, available: 3, spacedRecalls: 0, state: "developing", stabilityDays: 2 });
    expect(describeDimension("memorization", sameDay.memorization)).toBe("lembra 1 de 1 cartão e acertou 1 de 2 itens de memorização");
    // no dia seguinte, m1 certo: conta como lembrança espaçada e a taxa chega a 100%
    const later = computeDimensions({ ...empty, cards, attempts: [...attempts, { ...attempts[0], correct: true, at: at(1, 2) }] });
    expect(later.memorization).toMatchObject({ n: 3, correct: 3, spacedRecalls: 1, state: "solid" });
  });

  it("só cartões: frase e números de antes", () => {
    const cards = Array.from({ length: 10 }, (_, i) => ({ cardId: `c${i}`, stability: 3, reviews: [{ rating: i ? 3 : 1, elapsedDays: 2, at: at(2) }] }));
    const d = computeDimensions({ ...empty, cards, attempts: [{ exerciseId: "t", level: "transfer", correct: false, at: at(0) }] });
    expect(dimensionSentence(d, "application")).toBe("Lembra 9 de 10 cartões, mas acertou 0 de 1 item de aplicação.");
  });
});

describe("no progress.db: jogo der/die/das conta como memorização", () => {
  const fixture = loadCatalog(resolve("tests/fixtures/content")).catalog;
  let db: DatabaseSync;
  const register = (c: Catalog) => registerCatalog(db, c, t0);
  beforeEach(() => {
    db = new DatabaseSync(":memory:");
    migrate(db, "progress");
    register(fixture);
  });
  const play = (lemma: string, correct: boolean, when: string) =>
    recordAttempt(db, { exerciseId: articleExerciseId(lemma), conceptIds: [ARTICLE_CONCEPT], context: "practice", answer: { article: "x" }, correct, confidence: null, durationMs: 500, contentVersion: 1 }, new Date(when));

  it("scopeItems: jogadas com nível recognition e dimensão memorization", () => {
    const game = scopeItems(fixture).filter((i) => i.id.startsWith("artigo-"));
    expect(game.map((i) => i.id).sort()).toEqual(["artigo-buch", "artigo-tisch"]);
    for (const i of game) expect(i).toMatchObject({ level: "recognition", dimension: "memorization", assessment: false, conceptIds: [ARTICLE_CONCEPT] });
  });

  it("jogadas entram na memorização e não na compreensão", () => {
    play("Tisch", false, at(0));
    play("Tisch", true, at(0, 0.01)); // na hora, depois do erro: não conta
    play("Buch", true, at(0));
    const d = conceptDimensions(db, [ARTICLE_CONCEPT])[ARTICLE_CONCEPT];
    expect(d.memorization).toMatchObject({ n: 2, correct: 1, items: { n: 2, correct: 1, available: 2 } });
    expect(d.comprehension).toMatchObject({ n: 0, available: 0 });
    expect(d.application.n).toBe(0);
  });

  it("cartão de palavra e jogadas se somam na memorização", () => {
    setWordStatus(db, { lemma: "Buch", status: "learning", front: "___ Buch", back: "das Buch", context: "Das ist ein Buch.", conceptIds: [ARTICLE_CONCEPT] }, new Date(at(0)));
    reviewCard(db, "palavra-buch", 3, 1000, new Date(at(0, 1)));
    play("Tisch", true, at(0));
    play("Tisch", true, at(2)); // ≥ 1 dia depois: lembrança espaçada
    const d = conceptDimensions(db, [ARTICLE_CONCEPT])[ARTICLE_CONCEPT];
    expect(d.memorization).toMatchObject({ n: 2, correct: 2, spacedRecalls: 1, cards: { n: 1, correct: 1 }, items: { n: 1, correct: 1 } });
    expect(d.memorization.state).toBe("solid");
  });

  it("exercício de lição com evidence memorization entra na memorização; sem evidence segue a regra do nível", () => {
    const marked: Catalog = {
      ...fixture,
      lessons: fixture.lessons.map((l) => (l.id !== "licao-teste-alemao" ? l : { ...l, practice: l.practice.map((e) => (e.id === "de-pr-tag" ? { ...e, evidence: "memorization" as const } : e)) })),
    };
    const answer = (id: string) => {
      const l = fixture.lessons.find((x) => x.id === "licao-teste-alemao")!;
      const e = allExercises(l).find((x) => x.id === id)!;
      recordAttempt(db, { exerciseId: id, conceptIds: e.conceptIds, context: "practice", answer: {}, correct: true, confidence: 3, durationMs: 1000, contentVersion: 1 }, new Date(at(0)));
    };
    answer("de-pr-tag");
    answer("de-qc-hallo");
    const before = conceptDimensions(db, ["saudacao-teste"])["saudacao-teste"];
    expect([before.memorization.n, before.comprehension.n]).toEqual([0, 2]); // fixture sem evidence: regra antiga
    register(marked);
    const after = conceptDimensions(db, ["saudacao-teste"])["saudacao-teste"];
    expect([after.memorization.n, after.comprehension.n]).toEqual([1, 1]);
    expect([after.memorization.available, after.comprehension.available]).toEqual([1, 2]); // de-pr-tag | de-qc-hallo, de-av-morgen
  });

  it("recomendação de memorização fraca pelas jogadas aponta para o jogo, com os números", () => {
    play("Tisch", false, at(0));
    play("Buch", false, at(0));
    const recs = recommend({
      queue: { dueTotal: 0, cap: 60, doneToday: 0 }, lessons: fixture.lessons, statuses: {}, states: {}, details: {},
      stats: new Map(), conceptName: (id) => id, assessment: {}, gate: () => ({ locked: false, blocking: [] }),
      minutes7: { physics: 0, german: 0 }, hasInterleaving: false, dimensions: conceptDimensions(db), answered: new Set(["artigo-tisch", "artigo-buch"]),
    } satisfies RecommendInput);
    const r = recs.find((x) => x.id === `dimensao-${ARTICLE_CONCEPT}`)!;
    expect(r.title).toBe(`Reforçar memorização: ${ARTICLE_CONCEPT}`);
    expect(r.reason).toBe("Acertou 0 de 2 itens de memorização. Jogue de novo o der, die, das, tentando lembrar o artigo antes de escolher.");
    expect(r.href).toBe("/licao/licao-teste-alemao#jogo-artigos");
    expect(dimensionTarget(fixture.lessons, ARTICLE_CONCEPT, "comprehension").where).toBeNull();
  });
});
