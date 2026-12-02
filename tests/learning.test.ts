import { describe, expect, it } from "vitest";
import { grade, parseNumber, stableShuffle, toPublic } from "../src/learning/grade";
import { computeMastery, type ConceptEvidence } from "../src/learning/mastery";
import { newCardRow, review, preview } from "../src/learning/scheduler";
import { buildLexicon, presentForms, presentLine } from "../src/german/forms";
import type { Exercise } from "../src/content/schemas";

const mc: Exercise = {
  type: "multiple_choice", id: "x", conceptIds: ["c"], level: "recognition", prompt: "?",
  options: [
    { id: "a", text: "A", correct: false, feedback: "fa" },
    { id: "b", text: "B", correct: true, feedback: "fb" },
  ],
};
const num: Exercise = { type: "numeric", id: "n", conceptIds: ["c"], level: "guided", prompt: "?", answer: 19.863, unit: "m", relativeTolerance: 0.02, solution: "s" };
const cz: Exercise = { type: "cloze", id: "z", conceptIds: ["c"], level: "guided", text: "Wie {{1}} du?", answers: { "1": ["heißt", "heisst"] }, explanation: "e" };

describe("correção", () => {
  it("lê números no formato brasileiro", () => {
    expect(parseNumber("19,86")).toBe(19.86);
    expect(parseNumber("1.234,5")).toBe(1234.5);
    expect(parseNumber("2e3")).toBe(2000);
    expect(parseNumber("\u22123,05")).toBe(-3.05);
    expect(parseNumber("abc")).toBeNull();
    expect(parseNumber("")).toBeNull();
  });
  it("múltipla escolha devolve o feedback da alternativa escolhida", () => {
    expect(grade(mc, { choice: "a" })).toMatchObject({ correct: false, feedback: "fa", expected: "B" });
    expect(grade(mc, { choice: "b" })).toMatchObject({ correct: true, feedback: "fb" });
  });
  it("numérico respeita a tolerância relativa", () => {
    expect(grade(num, { value: "19,9" }).correct).toBe(true);
    expect(grade(num, { value: "20,5" }).correct).toBe(false);
    expect(grade(num, { value: "dezenove" })).toMatchObject({ correct: false });
  });
  it("lacuna aceita variantes e ignora maiúsculas e espaços", () => {
    expect(grade(cz, { blanks: { "1": " Heisst " } })).toMatchObject({ correct: true, blanks: { "1": true } });
    expect(grade(cz, { blanks: { "1": "heißen" } })).toMatchObject({ correct: false, blanks: { "1": false } });
  });
  it("alternativas embaralhadas de forma estável", () => {
    const opts = ["a", "b", "c", "d", "e"].map((id) => ({ id }));
    expect(stableShuffle(opts, "x")).toEqual(stableShuffle(opts, "x"));
    expect(stableShuffle(opts, "x").map((o) => o.id).sort()).toEqual(["a", "b", "c", "d", "e"]);
    const firsts = new Set(["q1", "q2", "q3", "q4", "q5", "q6", "q7", "q8"].map((s) => stableShuffle(opts, s)[0].id));
    expect(firsts.size).toBeGreaterThan(1);
  });
  it("a versão pública não leva gabarito", () => {
    const s = JSON.stringify([toPublic(mc), toPublic(num), toPublic(cz)]);
    expect(s).not.toMatch(/correct|feedback|19\.863|heißt|solution|explanation/);
  });
});

describe("domínio por conceito", () => {
  const at = (d: number) => new Date(Date.UTC(2026, 11, d)).toISOString();
  const base: ConceptEvidence = { viewed: false, attempts: [], reviews: [] };
  const assess = (ok: boolean[]) => ok.map((c, i) => ({ exerciseId: `a${i}`, context: "assessment" as const, correct: c, at: at(1) }));

  it("só ver não é domínio", () => {
    expect(computeMastery(base).state).toBe("unseen");
    expect(computeMastery({ ...base, viewed: true }).state).toBe("exposed");
  });
  it("tentativas levam a em prática, mesmo com 100% de acerto sem revisões espaçadas", () => {
    expect(computeMastery({ ...base, viewed: true, attempts: assess([true, true, true, true, true]) }).state).toBe("practicing");
  });
  it("dominado exige avaliação ≥ 80% e 2 revisões com ≥ 1 dia de intervalo", () => {
    const reviews = [{ rating: 3, elapsedDays: 1.2, at: at(2) }, { rating: 3, elapsedDays: 3, at: at(5) }];
    expect(computeMastery({ ...base, attempts: assess([true, true, true, true, false]), reviews }).state).toBe("mastered");
    expect(computeMastery({ ...base, attempts: assess([true, true, true, false, false]), reviews }).state).toBe("practicing");
    expect(computeMastery({ ...base, attempts: assess([true, true, true, true]), reviews: [reviews[0], { rating: 3, elapsedDays: 0.2, at: at(2) }] }).state).toBe("practicing");
  });
  it("avaliação: refazer no mesmo dia não conta; refazer ≥ 1 dia depois conta", () => {
    const reviews = [{ rating: 3, elapsedDays: 1, at: at(4) }, { rating: 4, elapsedDays: 4, at: at(8) }];
    const wrong = { exerciseId: "a0", context: "assessment" as const, correct: false, at: at(1) };
    const sameDay = { ...wrong, correct: true, at: new Date(Date.UTC(2026, 11, 1, 0, 5)).toISOString() };
    expect(computeMastery({ ...base, attempts: [wrong, sameDay], reviews })).toMatchObject({ state: "practicing", score: 0 });
    expect(computeMastery({ ...base, attempts: [wrong, sameDay, { ...wrong, correct: true, at: at(3) }], reviews }).state).toBe("mastered");
  });
  it("lapso zera as revisões espaçadas anteriores", () => {
    const attempts = assess([true, true, true, true, true]);
    const ok = [{ rating: 3, elapsedDays: 1, at: at(2) }, { rating: 3, elapsedDays: 4, at: at(6) }];
    const lapse = { rating: 1, elapsedDays: 25, at: at(31) };
    const soon = { rating: 3, elapsedDays: 0.007, at: new Date(Date.UTC(2026, 11, 31, 0, 10)).toISOString() };
    expect(computeMastery({ ...base, attempts, reviews: [...ok, lapse, soon] }).state).toBe("practicing");
    expect(computeMastery({ ...base, attempts, reviews: [...ok, lapse, soon, { rating: 3, elapsedDays: 2, at: "2027-01-02T00:10:00.000Z" }] }).state).toBe("practicing");
    expect(computeMastery({ ...base, attempts, reviews: [...ok, lapse, soon, { rating: 3, elapsedDays: 2, at: "2027-01-02T00:10:00.000Z" }, { rating: 3, elapsedDays: 5, at: "2027-01-07T00:10:00.000Z" }] }).state).toBe("mastered");
  });
  it("duas revisões espaçadas na mesma sessão contam como uma", () => {
    const attempts = assess([true, true, true, true, true]);
    const sameSession = [{ rating: 3, elapsedDays: 1, at: at(2) }, { rating: 3, elapsedDays: 1, at: new Date(Date.UTC(2026, 11, 2, 0, 3)).toISOString() }];
    expect(computeMastery({ ...base, attempts, reviews: sameSession }).state).toBe("practicing");
    expect(computeMastery({ ...base, attempts, reviews: [...sameSession, { rating: 3, elapsedDays: 3, at: at(5) }] }).state).toBe("mastered");
  });
  it("retido exige revisão bem-sucedida após 21+ dias; lapso rebaixa", () => {
    const attempts = assess([true, true, true, true, true]);
    const reviews = [{ rating: 3, elapsedDays: 1, at: at(2) }, { rating: 3, elapsedDays: 22, at: at(24) }];
    expect(computeMastery({ ...base, attempts, reviews }).state).toBe("retained");
    expect(computeMastery({ ...base, attempts, reviews: [...reviews, { rating: 1, elapsedDays: 30, at: at(30) }] }).state).toBe("practicing");
  });
});

describe("léxico do leitor", () => {
  it("plural abre o verbete e o painel mostra as formas irregulares", () => {
    const lex = buildLexicon([{ lemma: "Apfel", pos: "noun", gender: "der", plural: "Äpfel", translation: "maçã", example: "Der Apfel ist rot." } as never]);
    expect(lex.get("äpfel")?.lemma).toBe("Apfel");
    expect(presentLine("haben")).toBe("ich habe · du hast · er hat · wir haben");
    expect(presentLine("möchten")).toBe("ich möchte · du möchtest · er möchte · wir möchten");
    expect(presentLine("wohnen")).toBe("ich wohne · du wohnst · er wohnt · wir wohnen");
  });
});

describe("agendador (ts-fsrs)", () => {
  const t0 = new Date("2026-12-01T10:00:00Z");
  it("cartão novo vence na criação e 'Bom' empurra para frente", () => {
    const r = newCardRow("k", t0);
    expect(r.due).toBe(t0.toISOString());
    const { next } = review(r, 3, t0, t0.toISOString());
    expect(new Date(next.due).getTime()).toBeGreaterThan(t0.getTime());
    expect(next.reps).toBe(1);
  });
  it("'De novo' vence antes de 'Fácil'", () => {
    const r = newCardRow("k", t0);
    const again = review(r, 1, t0, t0.toISOString()).next.due, easy = review(r, 4, t0, t0.toISOString()).next.due;
    expect(again < easy).toBe(true);
  });
  it("mede o intervalo desde a revisão anterior", () => {
    const r = review(newCardRow("k", t0), 3, t0, t0.toISOString()).next;
    const t1 = new Date(t0.getTime() + 2 * 86_400_000);
    expect(review(r, 3, t1, t0.toISOString()).elapsed).toBeCloseTo(2);
  });
  it("mostra prévia dos intervalos", () => {
    const p = preview(newCardRow("k", t0), t0);
    expect(Object.keys(p)).toEqual(["1", "2", "3", "4"]);
  });
});

describe("formas do alemão", () => {
  it("conjuga o presente pelas regras de terminação", () => {
    expect(presentForms("wohnen")).toMatchObject({ ich: "wohne", du: "wohnst", er: "wohnt", wir: "wohnen" });
    expect(presentForms("heißen")).toMatchObject({ ich: "heiße", du: "heißt", er: "heißt" });
    expect(presentForms("arbeiten")).toMatchObject({ du: "arbeitest", er: "arbeitet" });
    expect(presentForms("kommen")).toMatchObject({ ich: "komme", du: "kommst" });
  });
  it("o léxico encontra a forma flexionada", () => {
    const lex = buildLexicon([
      { pos: "verb", lemma: "kommen", separable: false, irregular: true, perfektAux: "sein", partizip2: "gekommen", level: "A1", translation: "vir", example: "Ich komme." },
      { pos: "noun", lemma: "Buch", gender: "das", plural: "Bücher", level: "A1", translation: "livro", example: "Das Buch." },
    ]);
    expect(lex.get("kommst")?.lemma).toBe("kommen");
    expect(lex.get("buch")?.lemma).toBe("Buch");
  });
});

describe("lacuna: maiúscula e resposta quase certa (2026-12-02)", () => {
  const base = { type: "cloze" as const, id: "t-cloze", conceptIds: ["x"], level: "guided" as const, explanation: "Explicação." };
  it("substantivo em minúscula conta como erro com aviso de ortografia; maiúscula a mais no começo é aceita", () => {
    const ex = { ...base, text: "Zwei {{1}}.", answers: { "1": ["Tomaten"] } };
    const low = grade(ex, { blanks: { "1": "tomaten" } });
    expect(low.correct).toBe(false);
    expect(low.feedback).toContain("inicial maiúscula");
    expect(grade(ex, { blanks: { "1": "Tomaten" } }).correct).toBe(true);
    const lower = { ...base, text: "Und {{1}}?", answers: { "1": ["dir"] } };
    expect(grade(lower, { blanks: { "1": "Dir" } }).correct).toBe(true);
    const both = { ...base, text: "{{1}}", answers: { "1": ["Sie", "sie"] } };
    expect(grade(both, { blanks: { "1": "sie" } }).correct).toBe(true); // a minúscula também está na lista
  });
  it("nearMiss dá feedback próprio sem contar como acerto", () => {
    const ex = { ...base, text: "Und {{1}}?", answers: { "1": ["dir"] }, nearMiss: { "1": [{ answers: ["du"], feedback: "Quase: dativo." }] } };
    const g = grade(ex, { blanks: { "1": "du" } });
    expect(g.correct).toBe(false);
    expect(g.feedback.startsWith("Quase: dativo.")).toBe(true);
    expect(grade(ex, { blanks: { "1": "xyz" } }).feedback).toBe("Explicação.");
  });
});
