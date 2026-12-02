import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Source } from "../src/content/schemas";

/**
 * Bloco `asr` da ficha: os mesmos casos são conferidos pelo Python
 * (tools/ingest/tests/test_perfis_asr.py), para os dois lados aceitarem exatamente o mesmo.
 */
type Caso = { nota: string; asr?: unknown; ausente?: boolean; ok: boolean };
const casos = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", "asr-ficha-casos.json"), "utf8")) as Caso[];

const base = {
  id: "fonte-teste", url: "https://example.org/curso", title: "Curso", platform: "course", language: "en",
  discipline: "physics", license: "CC BY 4.0", usageMode: "quote", reliability: "academic",
  rightsCheckedAt: "2026-12-01", validation: "draft",
};

describe("Source.asr (perfis de transcrição)", () => {
  it.each(casos)("$nota", (c) => {
    const ficha = c.ausente ? base : { ...base, asr: c.asr };
    expect(Source.safeParse(ficha).success).toBe(c.ok);
  });
});
