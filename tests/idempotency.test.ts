/**
 * Proteção contra respostas e registros duplicados (condição do Paulo na ADR-0015).
 * Server Actions com o conteúdo de TESTE em tests/fixtures/content (lições publicadas; nada de content/ muda).
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { newIdempotencyKey, isIdempotencyKey, keyPerSubmission } from "../src/lib/idempotency";

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const dataDir = mkdtempSync(join(tmpdir(), "wekoda-idem-"));
let actions: typeof import("../src/app/actions");
let data: typeof import("../src/lib/data");
let progress: typeof import("../src/db/progress");

beforeAll(async () => {
  process.env.WEKODA_DATA_DIR = dataDir;
  process.env.WEKODA_CONTENT_DIR = resolve("tests/fixtures/content");
  delete process.env.WEKODA_DEV_MODE;
  actions = await import("../src/app/actions");
  data = await import("../src/lib/data");
  progress = await import("../src/db/progress");
});

const k = () => newIdempotencyKey();
const count = (sql: string, ...p: string[]) => (data.db().prepare(sql).get(...p) as { n: number }).n;
const attempt = (key: string, extra: object = {}) => ({
  key, lessonId: "licao-teste", exerciseId: "t-qc", answer: { choice: "a" }, confidence: 3, durationMs: 1000, ...extra,
});

describe("chave de idempotência", () => {
  it("gera UUID válido, com e sem crypto.randomUUID", () => {
    expect(isIdempotencyKey(newIdempotencyKey())).toBe(true);
    const orig = globalThis.crypto.randomUUID;
    try {
      Object.defineProperty(globalThis.crypto, "randomUUID", { value: undefined, configurable: true });
      const key = newIdempotencyKey();
      expect(isIdempotencyKey(key)).toBe(true);
      expect(key[14]).toBe("4");
    } finally {
      Object.defineProperty(globalThis.crypto, "randomUUID", { value: orig, configurable: true });
    }
    expect(isIdempotencyKey("x".repeat(36))).toBe(false);
    expect(isIdempotencyKey(newIdempotencyKey().toUpperCase())).toBe(false);
  });

  it("uma chave por envio: o mesmo conteúdo reaproveita a chave até o envio terminar", () => {
    const keys = keyPerSubmission();
    const a = keys.key("resposta-1");
    expect(keys.key("resposta-1")).toBe(a);
    expect(keys.key("resposta-2")).not.toBe(a);
    const b = keys.key("resposta-2");
    keys.done();
    expect(keys.key("resposta-2")).not.toBe(b);
  });
});

describe("Server Actions com chave", () => {
  it("a mesma chave duas vezes grava 1 tentativa e devolve o mesmo resultado", async () => {
    const key = k();
    const r1 = await actions.submitAttempt(attempt(key));
    const r2 = await actions.submitAttempt(attempt(key));
    expect(r2).toEqual(r1);
    expect(count("SELECT COUNT(*) n FROM attempt WHERE exercise_id = 't-qc'")).toBe(1);
    expect(count("SELECT COUNT(*) n FROM action_receipt WHERE key = ?", key)).toBe(1);
    // chave nova = envio novo: grava
    await actions.submitAttempt(attempt(k()));
    expect(count("SELECT COUNT(*) n FROM attempt WHERE exercise_id = 't-qc'")).toBe(2);
  });

  it("envios simultâneos com a mesma chave gravam uma vez", async () => {
    const key = k();
    const before = count("SELECT COUNT(*) n FROM attempt");
    const rs = await Promise.all([1, 2, 3].map(() => actions.submitAttempt(attempt(key, { exerciseId: "t-pr-guiado", answer: { value: "6" } }))));
    expect(new Set(rs.map((r) => JSON.stringify(r))).size).toBe(1);
    expect(count("SELECT COUNT(*) n FROM attempt") - before).toBe(1);
  });

  it("chave ausente, curta, longa ou fora do formato é recusada sem gravar", async () => {
    const before = count("SELECT COUNT(*) n FROM attempt");
    for (const bad of [undefined, "", "abc", `${newIdempotencyKey()}x`, "zzzzzzzz-zzzz-zzzz-zzzz-zzzzzzzzzzzz", "'; DROP TABLE attempt; --".padEnd(36, "-")]) {
      await expect(actions.submitAttempt(attempt(bad as string))).rejects.toThrow();
    }
    await expect(actions.finishLesson("licao-teste", "nao-e-uuid")).rejects.toThrow();
    await expect(actions.rateCard("t-card-1", 3, 100, { reps: 0, lastReview: null }, "")).rejects.toThrow();
    expect(count("SELECT COUNT(*) n FROM attempt")).toBe(before);
  });

  it("a mesma chave para outro exercício é conflito e não grava", async () => {
    const key = k();
    await actions.submitAttempt(attempt(key));
    const before = count("SELECT COUNT(*) n FROM attempt");
    await expect(actions.submitAttempt(attempt(key, { exerciseId: "t-pr-guiado", answer: { value: "6" } }))).rejects.toThrow("Chave de idempotência já usada");
    expect(count("SELECT COUNT(*) n FROM attempt")).toBe(before);
  });

  it("avaliação: repetir a chave devolve o resultado, não a trava do dia", async () => {
    const key = k();
    const r1 = await actions.submitAttempt(attempt(key, { exerciseId: "t-av-aberto", answer: { value: "20" } }));
    expect(r1.ok).toBe(true);
    expect(await actions.submitAttempt(attempt(key, { exerciseId: "t-av-aberto", answer: { value: "20" } }))).toEqual(r1);
    // chave nova no mesmo dia: trava (ADR-0012), sem gravar nada, nem o recibo (nada foi gravado)
    const k3 = k();
    const r3 = await actions.submitAttempt(attempt(k3, { exerciseId: "t-av-aberto", answer: { value: "20" } }));
    expect(r3).toMatchObject({ ok: false, lockedUntil: expect.any(String) });
    expect(count("SELECT COUNT(*) n FROM attempt WHERE exercise_id = 't-av-aberto'")).toBe(1);
    expect(count("SELECT COUNT(*) n FROM action_receipt WHERE key = ?", k3)).toBe(0);
  });

  it("concluir com a avaliação incompleta não grava recibo: a mesma chave conclui depois de responder o resto", async () => {
    const key = k();
    const early = await actions.finishLesson("licao-teste", key);
    expect(early).toMatchObject({ ok: false, answered: 1, total: 3, added: 0 });
    expect(count("SELECT COUNT(*) n FROM action_receipt WHERE key = ?", key)).toBe(0);
    expect(count("SELECT COUNT(*) n FROM card WHERE lesson_id = 'licao-teste'")).toBe(0);
    for (const [id, value, choice] of [["t-av-transfer", undefined, "a"], ["t-av-sem-transfer", "9", undefined]] as const) {
      await actions.submitAttempt(attempt(k(), { exerciseId: id, answer: value ? { value } : { choice } }));
    }
    // antes a mesma chave devolvia para sempre o "false" guardado
    expect(await actions.finishLesson("licao-teste", key)).toMatchObject({ ok: true, added: 3 });
    expect(count("SELECT COUNT(*) n FROM action_receipt WHERE key = ?", key)).toBe(1);
  });

  it("concluir duas vezes não duplica cartões nem muda a data de conclusão", async () => {
    const key = k();
    const f1 = await actions.finishLesson("licao-teste", key);
    expect(f1).toMatchObject({ ok: true, added: 0 }); // os cartões entraram no teste anterior
    expect(await actions.finishLesson("licao-teste", key)).toEqual(f1); // mesma chave: mesmo resultado
    const at = (data.db().prepare("SELECT updated_at FROM lesson_progress WHERE lesson_id = 'licao-teste'").get() as { updated_at: string }).updated_at;
    const f3 = await actions.finishLesson("licao-teste", k()); // chave nova: lição já concluída
    expect(f3).toMatchObject({ ok: true, added: 0 });
    expect(count("SELECT COUNT(*) n FROM card WHERE lesson_id = 'licao-teste'")).toBe(3);
    expect(count("SELECT COUNT(*) n FROM card_state WHERE card_id LIKE 't-card-%'")).toBe(3);
    expect((data.db().prepare("SELECT updated_at FROM lesson_progress WHERE lesson_id = 'licao-teste'").get() as { updated_at: string }).updated_at).toBe(at);
  });

  it("duas chaves concorrentes para a mesma revisão: só uma grava", async () => {
    const q = await actions.reviewQueue();
    const card = q.cards.find((c) => c.cardId === "t-card-1")!;
    const [a, b] = await Promise.all([
      actions.rateCard(card.cardId, 3, 1000, card.version, k()),
      actions.rateCard(card.cardId, 1, 1000, card.version, k()),
    ]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    expect(count("SELECT COUNT(*) n FROM review_log WHERE card_id = 't-card-1'")).toBe(1);
    // com a versão nova (devolvida pela gravação), a próxima nota grava
    const ok = (a.ok ? a : b) as Extract<typeof a, { ok: true }>;
    expect(ok.version.reps).toBe(1);
    expect((await actions.rateCard(card.cardId, 3, 1000, ok.version, k())).ok).toBe(true);
    expect(count("SELECT COUNT(*) n FROM review_log WHERE card_id = 't-card-1'")).toBe(2);
  });

  it("a mesma chave de revisão duas vezes grava uma vez", async () => {
    const card = (await actions.reviewQueue()).cards.find((c) => c.cardId === "t-card-2")!;
    const key = k();
    const a = await actions.rateCard(card.cardId, 3, 1000, card.version, key);
    const b = await actions.rateCard(card.cardId, 3, 1000, card.version, key);
    expect(b).toEqual(a);
    expect(count("SELECT COUNT(*) n FROM review_log WHERE card_id = 't-card-2'")).toBe(1);
  });

  it("visita: no máximo uma linha por lição e seção por dia, sem recibo (a guarda diária dispensa a chave)", async () => {
    const receipts = count("SELECT COUNT(*) n FROM action_receipt");
    for (let i = 0; i < 20; i++) {
      await actions.recordLessonView("licao-teste", null);
      await actions.recordLessonView("licao-teste", "secao-teste");
    }
    await Promise.all([1, 2, 3].map(() => actions.recordLessonView("licao-teste", "secao-sem-transfer")));
    expect(count("SELECT COUNT(*) n FROM lesson_view WHERE lesson_id = 'licao-teste' AND section_id IS NULL")).toBe(1);
    expect(count("SELECT COUNT(*) n FROM lesson_view WHERE lesson_id = 'licao-teste' AND section_id = 'secao-teste'")).toBe(1);
    expect(count("SELECT COUNT(*) n FROM lesson_view WHERE lesson_id = 'licao-teste' AND section_id = 'secao-sem-transfer'")).toBe(1);
    expect(count("SELECT COUNT(*) n FROM action_receipt")).toBe(receipts);
    expect(count("SELECT COUNT(*) n FROM action_receipt WHERE action = 'recordLessonView'")).toBe(0);
  });

  it("autoavaliação, palavra e jogo de artigos: a mesma chave grava uma vez", async () => {
    const rk = k();
    await actions.addReflection({ lessonId: "licao-teste", text: "Entendi a fórmula.", selfRating: 3, key: rk });
    await actions.addReflection({ lessonId: "licao-teste", text: "Entendi a fórmula.", selfRating: 3, key: rk });
    // chave nova com o mesmo texto no mesmo dia: guarda natural, não duplica
    await actions.addReflection({ lessonId: "licao-teste", text: "Entendi a fórmula.", selfRating: 3, key: k() });
    expect(count("SELECT COUNT(*) n FROM reflection WHERE lesson_id = 'licao-teste'")).toBe(1);

    const wk = k();
    await actions.markWord("licao-teste-alemao", "Buch", "learning", wk);
    await actions.markWord("licao-teste-alemao", "Buch", "learning", wk);
    expect(count("SELECT COUNT(*) n FROM card WHERE card_id = 'palavra-buch'")).toBe(1);
    expect(count("SELECT COUNT(*) n FROM action_receipt WHERE key = ?", wk)).toBe(1);

    const ak = k();
    const a1 = await actions.answerArticle("licao-teste-alemao", "Tisch", "die", 500, ak);
    const a2 = await actions.answerArticle("licao-teste-alemao", "Tisch", "die", 500, ak);
    expect(a2).toEqual(a1);
    expect(count("SELECT COUNT(*) n FROM attempt WHERE exercise_id = 'artigo-tisch'")).toBe(1);
  });

  it("falha dentro da ação não consome a chave", async () => {
    const key = k();
    // cartão inexistente: a ação falha e nada fica gravado, nem o recibo
    await expect(actions.rateCard("cartao-que-nao-existe", 3, 100, { reps: 0, lastReview: null }, key)).rejects.toThrow();
    expect(count("SELECT COUNT(*) n FROM action_receipt WHERE key = ?", key)).toBe(0);
  });
});

describe("duas conexões no mesmo arquivo (dois processos)", () => {
  it("a mesma versão do cartão só grava numa das conexões", async () => {
    const dir = mkdtempSync(join(tmpdir(), "wekoda-idem2-"));
    const { loadCatalog } = await import("../src/content/load");
    const cat = loadCatalog(resolve("tests/fixtures/content")).catalog;
    const a = progress.openProgressDb(dir);
    const b = progress.openProgressDb(dir);
    for (const d of [a, b]) progress.registerCatalog(d, cat);
    const lesson = cat.lessons.find((l) => l.id === "licao-teste")!;
    progress.completeLesson(a, lesson);
    const seen = { reps: 0, lastReview: null };
    progress.reviewCard(a, "t-card-1", 3, 100, new Date(), seen);
    expect(() => progress.reviewCard(b, "t-card-1", 3, 100, new Date(), seen)).toThrow(progress.StaleCardError);
    expect((b.prepare("SELECT COUNT(*) n FROM review_log").get() as { n: number }).n).toBe(1);
    // e a mesma chave usada nas duas conexões grava uma vez
    const key = k();
    const run = (d: typeof a) => progress.idempotent(d, { key, action: "teste", subject: "s" }, () => {
      d.prepare("INSERT INTO reflection(lesson_id, text, self_rating, created_at) VALUES ('licao-teste', 'x', 1, '2026-01-01')").run();
      return 1;
    });
    expect(run(a).replayed).toBe(false);
    expect(run(b).replayed).toBe(true);
    expect((a.prepare("SELECT COUNT(*) n FROM reflection").get() as { n: number }).n).toBe(1);
    a.close(); b.close();
  });
});
