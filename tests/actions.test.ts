/**
 * Server Actions com o conteúdo real (todo não publicado hoje): a recusa acontece no servidor.
 * Sem WEKODA_DEV_MODE: tudo recusado. Com WEKODA_DEV_MODE=1: exercícios e jogo de artigos são corrigidos
 * ("modo prévia"), mas nada é gravado; concluir, marcar palavra e autoavaliação continuam recusados.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { newIdempotencyKey } from "../src/lib/idempotency";

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
const k = () => newIdempotencyKey();

const dataDir = mkdtempSync(join(tmpdir(), "wekoda-actions-"));
let actions: typeof import("../src/app/actions");
let data: typeof import("../src/lib/data");

beforeAll(async () => {
  process.env.WEKODA_DATA_DIR = dataDir;
  // cópia do conteúdo real com as lições publicadas devolvidas a in_review (estes testes exercitam a recusa)
  const content = mkdtempSync(join(tmpdir(), "wekoda-actions-content-"));
  cpSync("content", content, { recursive: true });
  for (const d of ["physics", "german"]) for (const f of readdirSync(join(content, d))) {
    const p = join(content, d, f);
    const j = JSON.parse(readFileSync(p, "utf8"));
    if (j.status === "published") writeFileSync(p, JSON.stringify({ ...j, status: "in_review" }));
  }
  process.env.WEKODA_CONTENT_DIR = content;
  delete process.env.WEKODA_DEV_MODE;
  actions = await import("../src/app/actions");
  data = await import("../src/lib/data");
});
afterEach(() => { delete process.env.WEKODA_DEV_MODE; });

const count = (t: string) => (data.db().prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n;
const TABLES = ["action_receipt", "attempt", "lesson_view", "lesson_progress", "card", "card_state", "word_status", "reflection", "concept_mastery", "mastery_event"];
const nothingWritten = () => { for (const t of TABLES) expect(count(t), t).toBe(0); };
const attempt = (extra: object = {}) => ({
  key: k(), lessonId: "lancamento-obliquo", exerciseId: "qc-componente-x", answer: { choice: "a" }, confidence: 3, durationMs: 1000, ...extra,
});

describe("lição não publicada, uso normal", () => {
  it("as lições usadas aqui não estão publicadas no conteúdo real", () => {
    const st = new Map(data.catalog().lessons.map((l) => [l.id, l.status]));
    expect(st.get("lancamento-obliquo")).not.toBe("published");
    expect(st.get("sich-vorstellen")).not.toBe("published");
  });
  it("recusa tentativa, conclusão, palavra, jogo de artigos e autoavaliação; visualização não grava", async () => {
    await expect(actions.submitAttempt(attempt())).rejects.toThrow("Lição não publicada");
    await expect(actions.submitAttempt(attempt({ interleaved: true }))).rejects.toThrow("Lição não publicada");
    await expect(actions.finishLesson("lancamento-obliquo", k())).rejects.toThrow("Lição não publicada");
    await expect(actions.markWord("sich-vorstellen", "Buch", "learning", k())).rejects.toThrow("Lição não publicada");
    await expect(actions.answerArticle("sich-vorstellen", "Apfel", "der", 1000, k())).rejects.toThrow("Lição não publicada");
    await expect(actions.addReflection({ lessonId: "lancamento-obliquo", text: "algo", selfRating: 2, key: k() })).rejects.toThrow("Lição não publicada");
    await actions.recordLessonView("lancamento-obliquo", null);
    nothingWritten();
  });
});

describe("lição não publicada, WEKODA_DEV_MODE=1 (modo prévia)", () => {
  it("corrige o exercício e o jogo de artigos sem gravar nada", async () => {
    process.env.WEKODA_DEV_MODE = "1";
    const r = await actions.submitAttempt(attempt());
    expect(r).toMatchObject({ ok: true, result: { correct: true, preview: true, mastery: {} } });
    const wrong = await actions.submitAttempt(attempt({ answer: { choice: "b" } }));
    expect(wrong.ok && wrong.result.correct).toBe(false);
    // avaliação fica oculta na prévia: o servidor não corrige nem devolve gabarito (LEARNING_DESIGN §5/§8)
    await expect(actions.submitAttempt(attempt({ exerciseId: "av-topo", answer: { choice: "a" } }))).rejects.toThrow("Avaliação oculta na prévia");
    expect(await actions.answerArticle("sich-vorstellen", "Apfel", "der", 1000, k())).toEqual({ correct: true, gender: "der", preview: true });
    await actions.recordLessonView("lancamento-obliquo", "duas-direcoes");
    nothingWritten();
  });
  it("chave de idempotência em modo prévia não grava nada (nem o recibo)", async () => {
    process.env.WEKODA_DEV_MODE = "1";
    const key = k();
    await actions.submitAttempt(attempt({ key }));
    await actions.submitAttempt(attempt({ key }));
    await actions.answerArticle("sich-vorstellen", "Apfel", "der", 1000, key);
    expect(count("action_receipt")).toBe(0);
    nothingWritten();
  });
  it("continua recusando o que só faz sentido gravado e a prática intercalada", async () => {
    process.env.WEKODA_DEV_MODE = "1";
    await expect(actions.submitAttempt(attempt({ interleaved: true }))).rejects.toThrow("Lição não publicada");
    await expect(actions.finishLesson("lancamento-obliquo", k())).rejects.toThrow("Lição não publicada");
    await expect(actions.markWord("sich-vorstellen", "Buch", "learning", k())).rejects.toThrow("Lição não publicada");
    await expect(actions.addReflection({ lessonId: "lancamento-obliquo", text: "algo", selfRating: 2, key: k() })).rejects.toThrow("Lição não publicada");
    nothingWritten();
  });
  it("WEKODA_DEV_MODE diferente de 1 não liga a prévia", async () => {
    process.env.WEKODA_DEV_MODE = "true";
    await expect(actions.submitAttempt(attempt())).rejects.toThrow("Lição não publicada");
  });
});
