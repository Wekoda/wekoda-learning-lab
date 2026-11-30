import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { Lesson, Vocab, Exercise, SourceRef } from "../src/content/schemas";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/example-lesson.json", import.meta.url), "utf8"));

describe("Lesson", () => {
  it("aceita a lição de exemplo", () => {
    const r = Lesson.safeParse(fixture);
    expect(r.success, JSON.stringify(r.error?.issues)).toBe(true);
  });

  it("rejeita item de avaliação repetido da prática", () => {
    const bad = structuredClone(fixture);
    bad.assessment[0].id = bad.practice[0].id;
    expect(Lesson.safeParse(bad).success).toBe(false);
  });

  it("rejeita seção que usa equação inexistente", () => {
    const bad = structuredClone(fixture);
    bad.sections[0].equationIds = ["eq-nao-existe"];
    expect(Lesson.safeParse(bad).success).toBe(false);
  });

  it("rejeita mais de 4 objetivos", () => {
    const bad = structuredClone(fixture);
    bad.objectives = ["a", "b", "c", "d", "e"];
    expect(Lesson.safeParse(bad).success).toBe(false);
  });
});

describe("Exercise", () => {
  it("exige exatamente uma alternativa correta", () => {
    const mc = structuredClone(fixture.sections[0].quickCheck[0]);
    mc.options[1].correct = true;
    expect(Exercise.safeParse(mc).success).toBe(false);
  });

  it("lacuna precisa da marca {{n}}", () => {
    const r = Exercise.safeParse({
      type: "cloze", id: "c1", conceptIds: ["sein"], level: "recognition",
      text: "Ich bin Paulo.", answers: { "1": ["bin"] }, explanation: "x",
    });
    expect(r.success).toBe(false);
  });
});

describe("Vocab", () => {
  it("substantivo sem gênero é rejeitado", () => {
    const r = Vocab.safeParse({ pos: "noun", lemma: "Tisch", plural: "Tische", level: "A1", translation: "mesa", example: "Der Tisch ist groß." });
    expect(r.success).toBe(false);
  });
  it("substantivo completo é aceito", () => {
    const r = Vocab.safeParse({ pos: "noun", lemma: "Tisch", gender: "der", plural: "Tische", level: "A1", translation: "mesa", example: "Der Tisch ist groß." });
    expect(r.success).toBe(true);
  });
  it("verbo exige auxiliar do Perfekt", () => {
    const r = Vocab.safeParse({ pos: "verb", lemma: "gehen", separable: false, irregular: true, partizip2: "gegangen", level: "A1", translation: "ir", example: "Ich gehe nach Hause." });
    expect(r.success).toBe(false);
  });
});

describe("SourceRef", () => {
  it("exige tempo ou página", () => {
    expect(SourceRef.safeParse({ sourceId: "x", summary: "s" }).success).toBe(false);
  });
  it("rejeita fim antes do início", () => {
    expect(SourceRef.safeParse({ sourceId: "x", startS: 10, endS: 5, summary: "s" }).success).toBe(false);
  });
});
