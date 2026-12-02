/**
 * Ajustes da revisão das dimensões (ADR-0017 §3): `evidence` obrigatório em lição validated/published (M1).
 */
import { describe, expect, it } from "vitest";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadCatalog } from "../src/content/load";
import { computeDimensions, type DimensionAttempt } from "../src/learning/dimensions";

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
