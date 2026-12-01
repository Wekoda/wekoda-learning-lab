/**
 * Versões alternativas dos exercícios para reavaliação: schema/content:check, seleção, correção pela variante
 * e recusa de variante inválida. Conteúdo de TESTE em tests/fixtures/content (content/ não muda).
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadCatalog } from "../src/content/load";
import { Exercise } from "../src/content/schemas";
import { grade, toPublicVersion } from "../src/learning/grade";
import { selectVersion, versionById, versions } from "../src/learning/variants";
import { newIdempotencyKey } from "../src/lib/idempotency";

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
// load.ts lê WEKODA_CONTENT_DIR ao ser importado (antes do beforeAll): o app desta suíte lê o conteúdo de teste
vi.hoisted(() => { process.env.WEKODA_CONTENT_DIR = `${process.cwd()}/tests/fixtures/content`; });

const FIXTURE = resolve("tests/fixtures/content");
const { catalog, errors } = loadCatalog(FIXTURE);
const lesson = catalog.lessons.find((l) => l.id === "licao-teste")!;
const item = (id: string) => [...lesson.practice, ...lesson.assessment].find((e) => e.id === id)!;
const aberto = item("t-av-aberto");
const transfer = item("t-av-transfer");

describe("schema e content:check", () => {
  it("o conteúdo de teste com variantes passa", () => {
    expect(errors).toEqual([]);
    expect(aberto.variants?.map((v) => v.id)).toEqual(["t-av-aberto-v2", "t-av-aberto-v3"]);
  });

  const withVariant = (patch: object) => Exercise.safeParse({ ...aberto, variants: [{ ...aberto.variants![0], ...patch }] });
  const msgs = (r: ReturnType<typeof withVariant>) => (r.success ? [] : r.error.issues.map((i) => i.message));

  it("variante precisa ter o mesmo tipo, nível e conceitos do item base", () => {
    expect(withVariant({}).success).toBe(true);
    expect(msgs(withVariant({ level: "transfer" }))).toContain("variante t-av-aberto-v2: nível transfer diferente do item base (open)");
    expect(msgs(withVariant({ conceptIds: ["conceito-sem-transfer"] }))).toContain("variante t-av-aberto-v2: conceitos diferentes do item base");
    const mc = { type: "multiple_choice", id: "t-av-aberto-v2", conceptIds: ["conceito-teste"], level: "open", prompt: "p",
      options: [{ id: "a", text: "a", correct: true, feedback: "f" }, { id: "b", text: "b", correct: false, feedback: "f" }] };
    expect(msgs(Exercise.safeParse({ ...aberto, variants: [mc] }))).toContain("variante t-av-aberto-v2: tipo multiple_choice diferente do item base (numeric)");
  });

  it("variante segue as mesmas regras de resposta do item base", () => {
    expect(withVariant({ relativeTolerance: 0.5 }).success).toBe(false); // tolerância > 10%
    expect(withVariant({ id: "Nao_Kebab" }).success).toBe(false);
    expect(msgs(withVariant({ id: "t-av-aberto" }))).toContain("variante t-av-aberto repete um id do item t-av-aberto");
    const tv = transfer.variants![0] as Extract<typeof transfer, { type: "multiple_choice" }>;
    const twoRight = { ...tv, options: tv.options.map((o) => ({ ...o, correct: true })) };
    expect(msgs(Exercise.safeParse({ ...transfer, variants: [twoRight] }))).toContain("exatamente uma alternativa correta");
    const cloze = { type: "cloze", id: "c", conceptIds: ["x"], level: "guided", text: "a {{1}} b", answers: { "1": ["x"] }, explanation: "e" };
    expect(Exercise.safeParse({ ...cloze, variants: [{ ...cloze, id: "c-v2", text: "a {{1}} {{2}}" }] }).success).toBe(false); // lacuna sem resposta
  });

  it("ids de variantes são únicos no catálogo inteiro", () => {
    const dir = mkdtempSync(join(tmpdir(), "wekoda-variants-"));
    cpSync(FIXTURE, dir, { recursive: true });
    const p = join(dir, "physics/licao-teste.json");
    const l = JSON.parse(readFileSync(p, "utf8"));
    l.assessment[0].variants[0].id = "t-pr-guiado"; // id de um exercício de prática
    writeFileSync(p, JSON.stringify(l));
    expect(loadCatalog(dir).errors).toContain("licao-teste: exercício repetido t-pr-guiado");
  });
});

describe("seleção da versão", () => {
  it("primeira tentativa: base; reavaliação: versão diferente da última, determinística por item + data", () => {
    expect(selectVersion(aberto, undefined, "2026-12-01")).toMatchObject({ variantId: null, version: { id: "t-av-aberto", answer: 20 } });
    for (const day of ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]) {
      const afterBase = selectVersion(aberto, null, day);
      expect(afterBase.variantId).not.toBeNull();
      expect(selectVersion(aberto, null, day)).toEqual(afterBase); // mesma semente, mesma escolha
      expect(selectVersion(aberto, "t-av-aberto-v2", day).version.id).not.toBe("t-av-aberto-v2");
      expect(selectVersion(aberto, "t-av-aberto-v3", day).version.id).not.toBe("t-av-aberto-v3");
    }
    // com uma variante só, alterna entre base e variante
    expect(selectVersion(transfer, null, "x").variantId).toBe("t-av-transfer-v2");
    expect(selectVersion(transfer, "t-av-transfer-v2", "x").variantId).toBeNull();
    // ao longo de vários dias, as duas variantes aparecem depois da base
    const seen = new Set(Array.from({ length: 20 }, (_, i) => selectVersion(aberto, null, `2026-12-${String(i + 1).padStart(2, "0")}`).variantId));
    expect([...seen].sort()).toEqual(["t-av-aberto-v2", "t-av-aberto-v3"]);
  });

  it("item sem variantes: sempre a base", () => {
    const plain = item("t-pr-guiado");
    expect(selectVersion(plain, null, "x")).toMatchObject({ variantId: null, version: { id: "t-pr-guiado" } });
    expect(versions(plain)).toHaveLength(1);
  });

  it("o navegador recebe o id do item base, o id da variante e nenhum gabarito", () => {
    const v = selectVersion(transfer, null, "x");
    const pub = toPublicVersion(transfer.id, v.version, v.variantId, "x");
    expect(pub).toMatchObject({ id: "t-av-transfer", variantId: "t-av-transfer-v2", prompt: "Outra situação nova: o que acontece?" });
    const json = JSON.stringify(pub);
    for (const leak of ["correct", "feedback", "variants", "Certo (variante)"]) expect(json).not.toContain(leak);
    expect(JSON.stringify(toPublicVersion(aberto.id, versions(aberto)[0], null))).not.toMatch(/answer|solution|variants|t-av-aberto-v2/);
  });

  it("corrige pela variante e recusa id que não é do item", () => {
    expect(grade(versionById(aberto, "t-av-aberto-v2")!, { value: "30" }).correct).toBe(true);
    expect(grade(versionById(aberto, "t-av-aberto-v2")!, { value: "20" }).correct).toBe(false); // resposta da base não vale
    expect(versionById(aberto, null)?.id).toBe("t-av-aberto");
    expect(versionById(aberto, "t-av-transfer-v2")).toBeNull();
    expect(versionById(aberto, "inexistente")).toBeNull();
  });
});

describe("Server Action com variante", () => {
  let actions: typeof import("../src/app/actions");
  let data: typeof import("../src/lib/data");
  beforeAll(async () => {
    process.env.WEKODA_DATA_DIR = mkdtempSync(join(tmpdir(), "wekoda-variants-db-"));
    process.env.WEKODA_CONTENT_DIR = FIXTURE;
    delete process.env.WEKODA_DEV_MODE;
    actions = await import("../src/app/actions");
    data = await import("../src/lib/data");
  });
  const send = (exerciseId: string, variantId: string | null | undefined, answer: object) =>
    actions.submitAttempt({ key: newIdempotencyKey(), lessonId: "licao-teste", exerciseId, variantId, answer, confidence: 3, durationMs: 1000 });
  const rows = () => data.db().prepare("SELECT exercise_id, variant_id, correct FROM attempt ORDER BY id").all() as { exercise_id: string; variant_id: string | null; correct: number }[];

  it("recusa variante de outro item ou inexistente, sem gravar", async () => {
    await expect(send("t-av-aberto", "t-av-transfer-v2", { value: "30" })).rejects.toThrow("Versão do exercício inválida.");
    await expect(send("t-av-aberto", "inexistente", { value: "30" })).rejects.toThrow("Versão do exercício inválida.");
    await expect(send("t-av-aberto", "x".repeat(200), { value: "30" })).rejects.toThrow();
    expect(rows()).toEqual([]);
    expect((data.db().prepare("SELECT COUNT(*) n FROM action_receipt").get() as { n: number }).n).toBe(0);
  });

  it("corrige pela variante mostrada e grava variant_id no item base", async () => {
    const r1 = await send("t-av-aberto", "t-av-aberto-v2", { value: "30" });
    expect(r1).toMatchObject({ ok: true, result: { correct: true, expected: "30 m" } });
    const r2 = await send("t-av-transfer", "t-av-transfer-v2", { choice: "a" }); // "a" é a certa na base, errada na variante
    expect(r2).toMatchObject({ ok: true, result: { correct: false, feedback: "Não, na variante é a outra.", expected: "Certa na variante" } });
    const r3 = await send("t-pr-guiado", undefined, { value: "6" }); // sem variante: base
    expect(r3).toMatchObject({ ok: true, result: { correct: true } });
    expect(rows()).toEqual([
      { exercise_id: "t-av-aberto", variant_id: "t-av-aberto-v2", correct: 1 },
      { exercise_id: "t-av-transfer", variant_id: "t-av-transfer-v2", correct: 0 },
      { exercise_id: "t-pr-guiado", variant_id: null, correct: 1 },
    ]);
  });

  it("a trava diária e o domínio continuam por item base", async () => {
    const again = await send("t-av-aberto", null, { value: "20" }); // base no mesmo dia: travado
    expect(again.ok).toBe(false);
    const { lastVariants, assessmentResult } = await import("../src/db/progress");
    expect(lastVariants(data.db(), ["t-av-aberto", "t-av-transfer", "t-pr-guiado", "t-av-sem-transfer"])).toEqual(
      new Map([["t-av-aberto", "t-av-aberto-v2"], ["t-av-transfer", "t-av-transfer-v2"], ["t-pr-guiado", null]]),
    );
    expect(assessmentResult(data.db(), data.lessonById("licao-teste")!)).toMatchObject({ answered: 2, correct: 1 });
  });
});
