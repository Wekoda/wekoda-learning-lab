import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { Lesson, Vocab, Exercise, Source, SourceRef } from "../src/content/schemas";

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

describe("Source.ingest", () => {
  const base = {
    id: "fonte-x", url: "https://example.org/x", title: "X", platform: "podcast", language: "de", discipline: "german",
    license: "© X", usageMode: "link-only", reliability: "creator", rightsCheckedAt: "2026-12-01", validation: "validated",
  };
  it("é opcional (ausente = proibida na ingestão)", () => {
    expect(Source.safeParse(base).success).toBe(true);
  });
  it("aceita allowed em fonte link-only com direitos conferidos", () => {
    expect(Source.safeParse({ ...base, ingest: "allowed", feedTranscript: "official" }).success).toBe(true);
  });
  it("rejeita allowed sem rightsCheckedAt e valores fora da lista", () => {
    expect(Source.safeParse({ ...base, validation: "draft", rightsCheckedAt: null, ingest: "allowed" }).success).toBe(false);
    expect(Source.safeParse({ ...base, ingest: "talvez" }).success).toBe(false);
    expect(Source.safeParse({ ...base, feedTranscript: "humana" }).success).toBe(false);
  });
  it("as fichas do content/ declaram o que a ingestão pode fazer", () => {
    const ficha = (id: string) => JSON.parse(readFileSync(new URL(`../content/sources/${id}.json`, import.meta.url), "utf8"));
    expect(ficha("openstax-university-physics-1").ingest).toBe("forbidden");
    expect(ficha("coffee-break-german")).toMatchObject({ usageMode: "link-only", ingest: "allowed" });
    expect(ficha("phet-colorado").ingest).toBeUndefined();
  });
});

describe("Source.platform user", () => {
  // Mesma regra do Python (tools/ingest/wekoda_ingest/model.py): platform "user" exige id paulo-/user-.
  const base = {
    url: "https://example.org/x", title: "Notas", platform: "user", language: "pt-BR", discipline: "general",
    license: "próprio", usageMode: "quote", reliability: "unknown", rightsCheckedAt: null, validation: "draft",
  };
  it("aceita id com prefixo paulo- ou user-", () => {
    expect(Source.safeParse({ ...base, id: "paulo-notas-mruv" }).success).toBe(true);
    expect(Source.safeParse({ ...base, id: "user-resumo" }).success).toBe(true);
  });
  it("rejeita platform user com id sem o prefixo (inclusive prefixo no meio ou sem hífen)", () => {
    for (const id of ["openstax-university-physics-1", "notas-paulo-x", "paulox", "usuario-x"]) {
      const r = Source.safeParse({ ...base, id });
      expect(r.success, id).toBe(false);
      expect(r.error?.issues.map((i) => i.message).join()).toContain("paulo- ou user-");
    }
  });
  it("não restringe o id das outras plataformas", () => {
    expect(Source.safeParse({ ...base, platform: "book", id: "paulo-livro" }).success).toBe(true);
    expect(Source.safeParse({ ...base, platform: "book", id: "qualquer-livro" }).success).toBe(true);
  });
  it("nenhuma ficha de content/sources quebra a regra", () => {
    const dir = new URL("../content/sources/", import.meta.url);
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".json"))) {
      const r = Source.safeParse(JSON.parse(readFileSync(new URL(f, dir), "utf8")));
      expect(r.success, `${f}: ${r.error?.message ?? ""}`).toBe(true);
    }
  });
});
