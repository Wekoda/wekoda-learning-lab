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
  it("a trilha real de física só cita fontes registradas", () => {
    const { catalog, errors } = loadCatalog();
    expect(errors).toEqual([]);
    const sources = new Set(catalog.sources.map((s) => s.id));
    const refs = catalog.tracks.flatMap((t) => t.concepts.flatMap((c) => c.refs ?? []));
    expect(refs.length).toBeGreaterThan(0);
    for (const r of refs) expect(sources.has(r.sourceId)).toBe(true);
  });
});
