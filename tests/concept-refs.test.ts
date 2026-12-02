import { describe, expect, it } from "vitest";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Concept } from "../src/content/schemas";
import { loadCatalog } from "../src/content/load";

const base = { id: "mru", discipline: "physics", name: "MRU", description: "x", prerequisites: [] };

describe("Concept.refs", () => {
  it("é opcional", () => {
    expect(Concept.safeParse(base).success).toBe(true);
  });
  it("exige sourceId em kebab-case e locator não vazio", () => {
    expect(Concept.safeParse({ ...base, refs: [{ sourceId: "mit-ocw-8-01sc-2016", locator: "Lesson 1.4" }] }).success).toBe(true);
    expect(Concept.safeParse({ ...base, refs: [{ sourceId: "mit-ocw-8-01sc-2016", locator: "" }] }).success).toBe(false);
    expect(Concept.safeParse({ ...base, refs: [{ sourceId: "MIT OCW", locator: "Lesson 1.4" }] }).success).toBe(false);
  });
  it("content:check acusa fonte inexistente em conceito da trilha", () => {
    const dir = mkdtempSync(join(tmpdir(), "wekoda-refs-"));
    cpSync("content", dir, { recursive: true });
    const p = join(dir, "physics/track.json");
    const track = JSON.parse(readFileSync(p, "utf8"));
    track.concepts[0].refs = [{ sourceId: "fonte-que-nao-existe", locator: "Seção 1.1" }];
    writeFileSync(p, JSON.stringify(track));
    const { errors } = loadCatalog(dir);
    expect(errors).toContain(`mecanica-classica: conceito ${track.concepts[0].id}: fonte inexistente fonte-que-nao-existe`);
  });
  it("content:check recusa item transfer de avaliação que marca um pré-requisito da própria lição (cadeado)", () => {
    const dir = mkdtempSync(join(tmpdir(), "wekoda-cadeado-"));
    cpSync("tests/fixtures/content", dir, { recursive: true });
    const p = join(dir, "physics/licao-teste.json");
    const write = (patch: (l: { prerequisiteConceptIds: string[]; assessment: { id: string; level: string; evidence?: string }[] }) => void) => {
      const l = JSON.parse(readFileSync("tests/fixtures/content/physics/licao-teste.json", "utf8"));
      patch(l);
      writeFileSync(p, JSON.stringify(l));
      return loadCatalog(dir).errors;
    };
    const msg = "licao-teste: item transfer de avaliação t-av-sem-transfer marca o conceito pré-requisito conceito-sem-transfer (o domínio de conceito-sem-transfer dependeria de uma lição que conceito-sem-transfer bloqueia)";
    // t-av-sem-transfer marca conceito-sem-transfer; vira transfer numa lição que tem esse conceito como pré-requisito
    expect(write((l) => {
      l.prerequisiteConceptIds = ["conceito-sem-transfer"];
      Object.assign(l.assessment.find((e) => e.id === "t-av-sem-transfer")!, { level: "transfer", evidence: "application" });
    })).toContain(msg);
    // item que não é transfer marcando o pré-requisito: não cria cadeado
    expect(write((l) => { l.prerequisiteConceptIds = ["conceito-sem-transfer"]; })).toEqual([]);
    // transfer sem ser pré-requisito: ok
    expect(write((l) => { Object.assign(l.assessment.find((e) => e.id === "t-av-sem-transfer")!, { level: "transfer", evidence: "application" }); })).toEqual([]);
  });

  it("a trilha real de física só cita fontes registradas", () => {
    const { catalog, errors } = loadCatalog();
    expect(errors).toEqual([]);
    const sources = new Set(catalog.sources.map((s) => s.id));
    const refs = catalog.tracks.flatMap((t) => t.concepts.flatMap((c) => c.refs ?? []));
    expect(refs.length).toBeGreaterThan(0);
    for (const r of refs) expect(sources.has(r.sourceId)).toBe(true);
  });
});
