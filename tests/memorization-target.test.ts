/**
 * M2 (revisão das dimensões): memorização fraca aponta para o jogo der/die/das quando os erros são jogadas e para os
 * itens da lição quando são itens de prática/verificação. Catálogo REAL, com as lições alemãs forçadas a publicadas
 * só em memória (nada muda em content/).
 */
import { beforeEach, describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { allExercises, loadCatalog, type Catalog } from "../src/content/load";
import { ARTICLE_CONCEPT, articleExerciseId } from "../src/content/lifecycle";
import { migrate } from "../src/db/migrate";
import { conceptDimensions, recordAttempt, registerCatalog } from "../src/db/progress";
import { memorizationTarget, recommend } from "../src/learning/recommend";

const real = loadCatalog(resolve("content")).catalog;
const catalog: Catalog = { ...real, lessons: real.lessons.map((l) => (l.discipline === "german" ? { ...l, status: "published" as const } : l)) };
const german = catalog.lessons.filter((l) => l.status === "published");
const t0 = new Date("2026-12-02T15:00:00Z");

describe("memorização fraca: jogo × itens da lição (catálogo real)", () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = new DatabaseSync(":memory:");
    migrate(db, "progress");
    registerCatalog(db, catalog, t0);
  });
  const play = (lemma: string) =>
    recordAttempt(db, { exerciseId: articleExerciseId(lemma), conceptIds: [ARTICLE_CONCEPT], context: "practice", answer: {}, correct: false, confidence: null, durationMs: 500, contentVersion: 1 }, t0);
  const answer = (id: string, correct = false) => {
    const e = german.flatMap(allExercises).find((x) => x.id === id)!;
    recordAttempt(db, { exerciseId: id, conceptIds: e.conceptIds, context: "practice", answer: {}, correct, confidence: 3, durationMs: 1000, contentVersion: 1 }, t0);
  };
  const rec = () => recommend({
    queue: { dueTotal: 0, cap: 60, doneToday: 0 }, lessons: german, statuses: {}, states: {}, details: {}, stats: new Map(),
    conceptName: (id) => id, assessment: {}, gate: () => ({ locked: false, blocking: [] }), minutes7: { physics: 0, german: 0 },
    hasInterleaving: false, dimensions: conceptDimensions(db, [ARTICLE_CONCEPT]),
  }).find((r) => r.id === `dimensao-${ARTICLE_CONCEPT}`)!;

  it("só jogadas erradas: vai para o jogo da lição que tem esses substantivos", () => {
    play("Koffer");
    play("Bruder");
    const r = rec();
    expect(r.href).toBe("/licao/artigos-der-die-das#jogo-artigos");
    expect(r.reason).toBe("Acertou 0 de 2 itens de memorização. Jogue de novo o der, die, das, tentando lembrar o artigo antes de escolher.");
    // a lição com MAIS substantivos errados vence (Schule e Herr: pronomes-pessoais e sein-und-haben têm os dois; Lehrer só pronomes)
    expect(memorizationTarget(german, ARTICLE_CONCEPT, ["artigo-herr", "artigo-lehrer", "artigo-schule"]).href).toBe("/licao/pronomes-pessoais#jogo-artigos");
  });

  it("só item de prática errado: vai para a prática da lição, não para o jogo", () => {
    answer("pr-das-buch");
    const r = rec();
    expect(r.href).toBe("/licao/sich-vorstellen#pratica");
    expect(r.reason).toContain("Refaça os itens de recuperação na lição");
    answer("qc-die-lampe"); // verificação rápida: o primeiro item errado (ordem alfabética dos ids) decide
    expect(memorizationTarget(german, ARTICLE_CONCEPT, ["qc-die-lampe"]).href).toBe("/licao/sich-vorstellen#der-die-das");
  });

  it("precedência: mais erros no jogo → jogo; empate ou mais erros em itens → lição", () => {
    play("Koffer");
    play("Radio");
    answer("pr-das-buch");
    expect(rec().href).toBe("/licao/artigos-der-die-das#jogo-artigos"); // 2 jogadas × 1 item
    answer("pr-der-tisch");
    expect(rec().href).toBe("/licao/sich-vorstellen#pratica"); // 2 × 2: lição
    expect(memorizationTarget(german, ARTICLE_CONCEPT, ["artigo-koffer", "pr-ar-foto"]).href).toBe("/licao/artigos-der-die-das#pratica");
  });

  it("acerto não conta como erro: item certo e jogada errada → jogo", () => {
    answer("pr-das-buch", true);
    play("Flasche");
    expect(conceptDimensions(db, [ARTICLE_CONCEPT])[ARTICLE_CONCEPT].memorization.items).toMatchObject({ n: 2, correct: 1, missed: ["artigo-flasche"] });
    expect(rec().href).toBe("/licao/artigos-der-die-das#jogo-artigos");
  });
});

describe("prefixo artigo- reservado às jogadas", () => {
  it("content:check recusa exercício de lição com id artigo-*", () => {
    const dir = mkdtempSync(join(tmpdir(), "wekoda-prefixo-"));
    cpSync("tests/fixtures/content", dir, { recursive: true });
    const p = join(dir, "german/licao-teste-alemao.json");
    const l = JSON.parse(readFileSync(p, "utf8"));
    l.practice[0].id = "artigo-tag";
    writeFileSync(p, JSON.stringify(l));
    expect(loadCatalog(dir).errors).toContain("licao-teste-alemao: id de exercício artigo-tag usa o prefixo reservado artigo-");
  });
});
