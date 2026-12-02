/** Memorização, compreensão e aplicação (ADR-0014) e a regra de domínio com item transfer. */
import { describe, expect, it, beforeEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";
import { migrate } from "../src/db/migrate";
import { loadCatalog, type Catalog } from "../src/content/load";
import {
  completeLesson, conceptDimensions, masteryDetails, masteryStates, recordAttempt, recordView, registerCatalog, reviewCard,
} from "../src/db/progress";
import { computeDimensions, dimensionSentence, weakestDimension, type DimensionEvidence } from "../src/learning/dimensions";
import { computeMastery } from "../src/learning/mastery";
import { dimensionTarget, recommend, type RecommendInput } from "../src/learning/recommend";

const fixture = loadCatalog(resolve("tests/fixtures/content"));
const catalog = fixture.catalog;
const lesson = catalog.lessons.find((l) => l.id === "licao-teste")!;
const t0 = new Date("2026-12-01T15:00:00Z");
const day = (n: number, h = 0) => new Date(t0.getTime() + n * 86_400_000 + h * 3_600_000);
const at = (n: number, h = 0) => day(n, h).toISOString();

describe("computeDimensions (função pura)", () => {
  const empty: DimensionEvidence = { attempts: [], cards: [], available: { memorization: 0, comprehension: 3, application: 2 } };

  it("sem evidência: as três dimensões em 'sem evidência'", () => {
    const d = computeDimensions(empty);
    expect([d.memorization.state, d.comprehension.state, d.application.state]).toEqual(["none", "none", "none"]);
    expect(d.memorization.rate).toBeNull();
  });

  it("memorização conta a última revisão de cada cartão e exige lembrança espaçada para ser sólida", () => {
    const cards = Array.from({ length: 10 }, (_, i) => ({
      cardId: `c${i}`, stability: 4,
      reviews: [{ rating: 3, elapsedDays: 0, at: at(0) }, { rating: i === 0 ? 1 : 3, elapsedDays: 0.1, at: at(0, 2) }],
    }));
    const sameDay = computeDimensions({ ...empty, cards });
    expect(sameDay.memorization).toMatchObject({ n: 10, correct: 9, state: "developing", spacedRecalls: 0, stabilityDays: 4 });
    cards[1].reviews.push({ rating: 3, elapsedDays: 1.2, at: at(1, 5) });
    expect(computeDimensions({ ...empty, cards }).memorization.state).toBe("solid");
  });

  it("compreensão e aplicação: por item, refazer na hora não muda o resultado", () => {
    const d = computeDimensions({
      ...empty,
      attempts: [
        { exerciseId: "a", level: "guided", correct: false, at: at(0) },
        { exerciseId: "a", level: "guided", correct: true, at: at(0, 0.01) }, // logo depois do gabarito: não conta
        { exerciseId: "b", level: "recognition", correct: true, at: at(0) },
        { exerciseId: "t", level: "transfer", correct: false, at: at(0) },
        { exerciseId: "t2", level: "transfer", correct: false, at: at(0) },
      ],
    });
    expect(d.comprehension).toMatchObject({ n: 2, correct: 1, state: "developing" });
    expect(d.application).toMatchObject({ n: 2, correct: 0, rate: 0, state: "developing" });
    // no dia seguinte, a nova tentativa conta
    const later = computeDimensions({ ...empty, attempts: [{ exerciseId: "a", level: "open", correct: false, at: at(0) }, { exerciseId: "a", level: "open", correct: true, at: at(1, 1) }] });
    expect(later.comprehension).toMatchObject({ n: 1, correct: 1 });
  });

  it("sólido exige evidência mínima: min(2, itens publicados)", () => {
    const one = computeDimensions({ ...empty, attempts: [{ exerciseId: "t", level: "transfer", correct: true, at: at(0) }] });
    expect(one.application.state).toBe("developing"); // 1 de 2 itens publicados respondido
    const onlyOne = computeDimensions({ ...empty, available: { memorization: 0, comprehension: 3, application: 1 }, attempts: [{ exerciseId: "t", level: "transfer", correct: true, at: at(0) }] });
    expect(onlyOne.application.state).toBe("solid"); // só existe 1 item transfer
  });

  it("aponta a dimensão fraca e escreve a frase com os números", () => {
    const cards = Array.from({ length: 10 }, (_, i) => ({ cardId: `c${i}`, stability: 3, reviews: [{ rating: i ? 3 : 1, elapsedDays: 2, at: at(2) }] }));
    const attempts = [
      { exerciseId: "t", level: "transfer" as const, correct: false, at: at(0) },
      { exerciseId: "t2", level: "transfer" as const, correct: false, at: at(0) },
    ];
    const d = computeDimensions({ ...empty, cards, attempts });
    expect(weakestDimension(d)).toBe("application");
    expect(dimensionSentence(d, "application")).toBe("Lembra 9 de 10 cartões, mas acertou 0 de 2 itens de aplicação.");
    // nada respondido de aplicação: falta de evidência não é ponto fraco (a trilha normal produz essa evidência)
    const noApp = computeDimensions({ ...empty, attempts: [{ exerciseId: "a", level: "open", correct: true, at: at(0) }, { exerciseId: "b", level: "open", correct: true, at: at(0) }] });
    expect(weakestDimension(noApp)).toBeNull();
    expect(weakestDimension(computeDimensions(empty))).toBeNull();
    // com evidência, mas acima do limiar: nada a apontar
    const fine = computeDimensions({ ...empty, attempts: [{ exerciseId: "t", level: "transfer", correct: true, at: at(0) }] });
    expect(weakestDimension(fine)).toBeNull();
  });
});

describe("regra de domínio: avaliação com item transfer exige acertar um transfer", () => {
  const reviews = [{ rating: 3, elapsedDays: 1.5, at: at(1) }, { rating: 3, elapsedDays: 3, at: at(4) }];
  const base = (transferCorrect: boolean) => ({
    viewed: true, reviews,
    attempts: [
      { exerciseId: "a1", context: "assessment" as const, correct: true, at: at(0) },
      { exerciseId: "a2", context: "assessment" as const, correct: true, at: at(0) },
      { exerciseId: "a3", context: "assessment" as const, correct: true, at: at(0) },
      { exerciseId: "a4", context: "assessment" as const, correct: true, at: at(0) },
      { exerciseId: "tr", context: "assessment" as const, correct: transferCorrect, at: at(0) },
    ],
  });

  it("80% na avaliação e revisões espaçadas não bastam se o único transfer está errado", () => {
    const m = computeMastery({ ...base(false), transferItems: ["tr"] });
    expect(m.detail).toMatchObject({ assessmentScore: 0.8, spacedReviews: 2, transferItems: 1, transferCorrect: 0 });
    expect(m.state).toBe("practicing");
  });
  it("com o transfer certo, domina", () => {
    expect(computeMastery({ ...base(true), transferItems: ["tr"] }).state).toBe("mastered");
  });
  it("sem item transfer na avaliação, vale a regra antiga", () => {
    expect(computeMastery(base(false)).state).toBe("mastered");
    expect(computeMastery({ ...base(false), transferItems: [] }).state).toBe("mastered");
  });
  it("transfer certo na prática não substitui o da avaliação", () => {
    const e = base(false);
    e.attempts.push({ exerciseId: "pr-tr", context: "practice" as never, correct: true, at: at(0) });
    expect(computeMastery({ ...e, transferItems: ["tr"] }).state).toBe("practicing");
  });
});

describe("no progress.db (conteúdo de teste)", () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = new DatabaseSync(":memory:");
    migrate(db, "progress");
    registerCatalog(db, catalog, t0);
  });
  const attempt = (id: string, correct: boolean, when: Date, context: "quick_check" | "practice" | "assessment" = "assessment") => {
    const e = [...lesson.sections.flatMap((s) => s.quickCheck), ...lesson.practice, ...lesson.assessment].find((x) => x.id === id)!;
    return recordAttempt(db, { exerciseId: id, conceptIds: e.conceptIds, context, answer: {}, correct, confidence: 3, durationMs: 1000, contentVersion: 1 }, when);
  };
  const spacedReviews = () => {
    completeLesson(db, lesson, t0);
    let c1 = reviewCard(db, "t-card-1", 3, 1000, day(0, 1));
    c1 = reviewCard(db, "t-card-1", 3, 1000, day(2));
    reviewCard(db, "t-card-1", 3, 1000, day(5));
    reviewCard(db, "t-card-3", 3, 1000, day(0, 1));
    reviewCard(db, "t-card-3", 3, 1000, day(2));
    reviewCard(db, "t-card-3", 3, 1000, day(5));
    return c1;
  };

  it("exposição não entra em nenhuma dimensão", () => {
    recordView(db, lesson, "secao-teste", t0);
    const d = conceptDimensions(db)["conceito-teste"];
    expect([d.memorization.n, d.comprehension.n, d.application.n]).toEqual([0, 0, 0]);
    expect(d.application.available).toBe(2); // t-pr-transfer e t-av-transfer
    expect(d.comprehension.available).toBe(3); // t-qc, t-pr-guiado, t-av-aberto
  });

  it("transfer errado na avaliação segura o domínio; acertar no dia seguinte libera", () => {
    attempt("t-qc", true, t0, "quick_check");
    attempt("t-av-aberto", true, t0);
    attempt("t-av-transfer", false, t0);
    attempt("t-av-sem-transfer", true, t0);
    spacedReviews();
    // conceito-teste: 50% na avaliação e transfer errado; conceito-sem-transfer: 100% e sem transfer exigido
    expect(masteryStates(db)["conceito-sem-transfer"]).toBe("mastered");
    expect(masteryStates(db)["conceito-teste"]).toBe("practicing");
    expect(masteryDetails(db, ["conceito-teste"])["conceito-teste"].detail).toMatchObject({ transferItems: 1, transferCorrect: 0 });
    attempt("t-av-transfer", true, day(6));
    expect(masteryStates(db)["conceito-teste"]).toBe("mastered");
    const d = conceptDimensions(db, ["conceito-teste"])["conceito-teste"];
    expect(d.application).toMatchObject({ n: 1, correct: 1 });
    expect(d.comprehension).toMatchObject({ n: 2, correct: 2 });
    expect(d.memorization).toMatchObject({ n: 1, correct: 1, available: 2 });
  });

  it("só lições publicadas: a mesma evidência some quando a lição sai de publicada", () => {
    attempt("t-av-transfer", false, t0);
    attempt("t-qc", true, t0, "quick_check");
    expect(conceptDimensions(db)["conceito-teste"].application.n).toBe(1);
    const draft: Catalog = { ...catalog, lessons: catalog.lessons.map((l) => (l.id === "licao-teste" ? { ...l, status: "draft" as const } : l)) };
    registerCatalog(db, draft, t0);
    expect(conceptDimensions(db)["conceito-teste"]).toBeUndefined(); // fora do escopo
    const d = conceptDimensions(db, ["conceito-teste"])["conceito-teste"];
    expect([d.comprehension.n, d.application.n, d.application.available]).toEqual([0, 0, 0]);
  });

  const recsFor = (extra: Partial<RecommendInput> = {}) => recommend({
    queue: { dueTotal: 0, cap: 60, doneToday: 0 }, lessons: catalog.lessons, statuses: {}, states: masteryStates(db), details: {},
    stats: new Map(), conceptName: (id) => id, assessment: {}, gate: () => ({ locked: false, blocking: [] }),
    minutes7: { physics: 0, german: 0 }, hasInterleaving: false, dimensions: conceptDimensions(db), ...extra,
  });
  const answeredIds = () => new Set((db.prepare("SELECT DISTINCT exercise_id id FROM attempt").all() as { id: string }[]).map((r) => r.id));

  it("recomendação nomeia a dimensão fraca e mostra os números", () => {
    attempt("t-qc", true, t0, "quick_check");
    attempt("t-pr-guiado", true, t0, "practice");
    attempt("t-pr-transfer", false, t0, "practice");
    attempt("t-av-transfer", false, t0);
    const r = recsFor({ answered: answeredIds() }).find((x) => x.id === "dimensao-conceito-teste")!;
    expect(r.title).toBe("Reforçar aplicação: conceito-teste");
    expect(r.reason).toContain("Acertou 2 de 2 itens de compreensão, mas acertou 0 de 2 itens de aplicação.");
    expect(r.reason).toContain("antes de refazer a avaliação"); // o item de aplicação da avaliação foi respondido
    expect(r.href).toBe("/licao/licao-teste#pratica"); // t-pr-transfer está na prática
  });

  it("falta de evidência não gera 'Reforçar aplicação' na frente da próxima lição", () => {
    // compreensão toda certa, nenhum item de aplicação respondido ainda
    attempt("t-qc", true, t0, "quick_check");
    attempt("t-pr-guiado", true, t0, "practice");
    const recs = recsFor({ answered: answeredIds() });
    expect(recs.some((x) => x.id.startsWith("dimensao-"))).toBe(false);
    expect(recs.some((x) => x.kind === "reinforce")).toBe(false);
    expect(recs[0]).toMatchObject({ kind: "next", id: "proxima-licao-teste" });
  });

  it("aplicação errada só na prática: não fala em refazer a avaliação, que não foi feita", () => {
    attempt("t-pr-transfer", false, t0, "practice");
    const recs = recsFor({ answered: answeredIds() });
    const r = recs.find((x) => x.id === "dimensao-conceito-teste")!;
    expect(r.reason).toBe("Acertou 0 de 1 item de aplicação. Pratique os itens em contexto novo da lição.");
    expect(r.reason).not.toMatch(/refa[zç]/i);
    expect(r.href).toBe("/licao/licao-teste#pratica");
    // ordem da ADR-0014 §3: reforço antes da próxima lição, depois das revisões
    expect(recsFor({ queue: { dueTotal: 3, cap: 60, doneToday: 0 }, answered: answeredIds() }).map((x) => x.kind).slice(0, 3)).toEqual(["review", "reinforce", "next"]);
  });

  it("o link aponta para onde há itens daquela dimensão (ou fica sem link)", () => {
    // sem item transfer na prática: o de aplicação só existe na avaliação
    const noPracticeTransfer = catalog.lessons.map((l) => (l.id === "licao-teste" ? { ...l, practice: l.practice.filter((e) => e.level !== "transfer") } : l));
    attempt("t-av-transfer", false, t0);
    const r = recsFor({ lessons: noPracticeTransfer, answered: answeredIds() }).find((x) => x.id === "dimensao-conceito-teste")!;
    expect(r.href).toBe("/licao/licao-teste#avaliacao");
    expect(r.reason).toContain("Refaça o item de aplicação da avaliação");
    expect(dimensionTarget(catalog.lessons, "conceito-teste", "comprehension")).toMatchObject({ where: "practice", href: "/licao/licao-teste#pratica" });
    expect(dimensionTarget(catalog.lessons, "conceito-sem-transfer", "comprehension")).toMatchObject({ where: "quick_check", href: "/licao/licao-teste#secao-sem-transfer" });
    // conceito sem nenhum item transfer: sem link (nunca #pratica sem itens daquela dimensão)
    expect(dimensionTarget(catalog.lessons, "conceito-sem-transfer", "application")).toMatchObject({ where: null, href: undefined, cta: undefined });
  });
});
