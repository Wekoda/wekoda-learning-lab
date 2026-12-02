/**
 * Ajustes da revisão das dimensões (ADR-0017 §3): `evidence` obrigatório em lição validated/published (M1) e
 * substantivos do jogo der/die/das sem repetir os itens de memorização de gênero da mesma lição (M4).
 */
import { describe, expect, it } from "vitest";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { articleGameNouns, loadCatalog, ARTICLE_CONCEPT } from "../src/content/load";
import type { Exercise, Lesson } from "../src/content/schemas";
import { computeDimensions, describeDimension, dimensionCell, type DimensionAttempt } from "../src/learning/dimensions";

describe("B6: dimensão sem itens publicados no conceito", () => {
  const d = (available: { memorization: number; comprehension: number; application: number }) => computeDimensions({ attempts: [], cards: [], available });
  it("diz 'sem itens publicados' em vez de 'ainda não respondeu'", () => {
    const none = d({ memorization: 0, comprehension: 0, application: 0 });
    expect(describeDimension("comprehension", none.comprehension)).toBe("sem itens publicados");
    expect(dimensionCell(none.application, "application")).toBe("sem itens publicados");
    const some = d({ memorization: 0, comprehension: 2, application: 1 });
    expect(describeDimension("comprehension", some.comprehension)).toBe("ainda não respondeu itens de compreensão");
    expect(dimensionCell(some.application, "application")).toBe("sem evidência");
    // memorização: cartões aparecem com o uso, então continua "sem evidência"
    expect(dimensionCell(none.memorization, "memorization")).toBe("sem evidência");
  });
});

type Item = { id: string; level: string; evidence?: string; variants?: { id: string; evidence?: string }[] };
type LessonJson = { status: string; activation?: Item[]; sections: { quickCheck: Item[] }[]; practice: Item[]; assessment: Item[] };

/** Copia a fixture, aplica `patch` à lição alemã publicada e devolve os erros do content:check. */
function check(patch: (l: LessonJson) => void) {
  const dir = mkdtempSync(join(tmpdir(), "wekoda-evidence-pub-"));
  cpSync("tests/fixtures/content", dir, { recursive: true });
  const p = join(dir, "german/licao-teste-alemao.json");
  const l = JSON.parse(readFileSync(p, "utf8")) as LessonJson;
  patch(l);
  writeFileSync(p, JSON.stringify(l));
  return loadCatalog(dir).errors;
}

describe("M1: evidence explícito na publicação", () => {
  const msg = (status: string, id: string) => `licao-teste-alemao: lição ${status} tem exercício sem evidence: ${id} (memorization, comprehension ou application)`;

  it("fixture publicada com evidence em todos os itens: sem erro", () => {
    expect(check(() => {})).toEqual([]);
  });

  it("published e validated recusam item sem evidence (verificação rápida, prática e avaliação)", () => {
    expect(check((l) => { delete l.practice[0].evidence; })).toEqual([msg("published", "de-pr-tag")]);
    expect(check((l) => { delete l.sections[0].quickCheck[0].evidence; })).toEqual([msg("published", "de-qc-hallo")]);
    expect(check((l) => { l.status = "validated"; delete l.assessment[0].evidence; })).toEqual([msg("validated", "de-av-morgen")]);
  });

  it("draft e in_review continuam aceitando sem evidence (regra pelo nível)", () => {
    for (const status of ["draft", "in_review"]) {
      expect(check((l) => { l.status = status; for (const e of [...l.practice, ...l.assessment]) delete e.evidence; })).toEqual([]);
    }
  });

  it("ativação não precisa de evidence; variante herda do item base", () => {
    expect(check((l) => {
      l.activation = [{ type: "multiple_choice", id: "de-at-previsao", conceptIds: ["saudacao-teste"], level: "recognition", prompt: "Arrisque: Tschüss é?",
        options: [{ id: "a", text: "Tchau", correct: true, feedback: "Isso." }, { id: "b", text: "Olá", correct: false, feedback: "Não." }] } as unknown as Item];
      l.assessment[0].variants = [{ type: "cloze", id: "de-av-morgen-v2", conceptIds: ["saudacao-teste"], level: "open", text: "Guten {{1}}, Frau Weber!", answers: { "1": ["Morgen"] }, explanation: "Guten Morgen." } as unknown as Item & { id: string }];
    })).toEqual([]);
  });

  it("o conteúdo real continua passando", () => {
    expect(loadCatalog(resolve("content")).errors).toEqual([]);
  });
});

describe("M4: jogo der/die/das sem repetir item de memorização de gênero", () => {
  const base = loadCatalog(resolve("tests/fixtures/content")).catalog.lessons.find((l) => l.id === "licao-teste-alemao")!;
  const mc = (id: string, noun: string, evidence: Exercise["evidence"], conceptIds = [ARTICLE_CONCEPT]): Exercise => ({
    type: "multiple_choice", id, conceptIds, level: "recognition", evidence, prompt: `Qual é o artigo de „${noun}“?`,
    options: [{ id: "a", text: `der ${noun}`, correct: true, feedback: "x" }, { id: "b", text: `das ${noun}`, correct: false, feedback: "x" }],
  });

  it("sem itens de gênero: Tisch e Buch no jogo", () => {
    expect(articleGameNouns(base)).toEqual(["Tisch", "Buch"]);
  });

  it("substantivo de item de memorização de gênero na prática ou na verificação rápida sai do jogo", () => {
    const inPractice: Lesson = { ...base, practice: [...base.practice, mc("de-pr-tisch", "Tisch", "memorization")] };
    expect(articleGameNouns(inPractice)).toEqual(["Buch"]);
    const inQuick: Lesson = { ...base, sections: base.sections.map((s) => ({ ...s, quickCheck: [...s.quickCheck, mc("de-qc-buch", "Buch", "memorization")] })) };
    expect(articleGameNouns(inQuick)).toEqual(["Tisch"]);
  });

  it("item de compreensão (artigo pelo contexto) ou de outro conceito não tira o substantivo do jogo", () => {
    const comprehension: Lesson = { ...base, practice: [...base.practice, mc("de-pr-tisch", "Tisch", "comprehension")] };
    expect(articleGameNouns(comprehension)).toEqual(["Tisch", "Buch"]);
    const otherConcept: Lesson = { ...base, practice: [...base.practice, mc("de-pr-tisch", "Tisch", "memorization", ["saudacao-teste"])] };
    expect(articleGameNouns(otherConcept)).toEqual(["Tisch", "Buch"]);
  });

  it("conteúdo real: sich-vorstellen só joga o que não está nos itens de gênero", () => {
    const sv = loadCatalog(resolve("content")).catalog.lessons.find((l) => l.id === "sich-vorstellen")!;
    const nouns = articleGameNouns(sv);
    for (const n of ["Tisch", "Buch", "Lampe", "Fenster", "Uhr"]) expect(nouns).not.toContain(n);
  });
});

describe("lembrança espaçada por item", () => {
  const t0 = new Date("2026-12-02T15:00:00Z").getTime();
  const at = (h: number) => new Date(t0 + h * 3_600_000).toISOString();
  const a = (h: number, correct = true): DimensionAttempt => ({ exerciseId: "m", level: "recognition", evidence: "memorization", correct, at: at(h) });
  const empty = { cards: [], available: { memorization: 1, comprehension: 0, application: 0 } };

  it("tentativa < 1 dia depois da anterior contada não conta como espaçada", () => {
    expect(computeDimensions({ ...empty, attempts: [a(0), a(23.9)] }).memorization.spacedRecalls).toBe(0);
    // 20 h depois de 0 h não conta; 30 h conta (≥ 24 h da contada em 0 h), mesmo com a de 20 h no meio
    expect(computeDimensions({ ...empty, attempts: [a(0), a(20), a(30)] }).memorization.spacedRecalls).toBe(1);
    // a de 30 h passa a ser a contada: 40 h não é espaçada, 54 h é
    expect(computeDimensions({ ...empty, attempts: [a(0), a(30), a(40), a(54)] }).memorization.spacedRecalls).toBe(2);
    // espaçada, mas errada: não é lembrança
    expect(computeDimensions({ ...empty, attempts: [a(0), a(30, false)] }).memorization.spacedRecalls).toBe(0);
  });
});
