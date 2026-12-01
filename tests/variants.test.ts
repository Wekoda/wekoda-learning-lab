/**
 * Versões alternativas dos exercícios para reavaliação: schema/content:check, seleção, correção pela variante
 * e recusa de variante inválida. Conteúdo de TESTE em tests/fixtures/content (content/ não muda).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadCatalog } from "../src/content/load";
import { Exercise } from "../src/content/schemas";
import { grade, toPublicVersion } from "../src/learning/grade";
import { acceptsVersion, selectVersion, shownVersion, versionById, versions } from "../src/learning/variants";
import { newIdempotencyKey } from "../src/lib/idempotency";
import { ExerciseCard } from "../src/components/ExerciseCard";

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
// a página da lição é renderizada aqui fora do Next: o roteador do ExerciseCard vira um objeto sem efeito
vi.mock("next/navigation", async (orig) => ({ ...(await orig<typeof import("next/navigation")>()), useRouter: () => ({ refresh: () => {} }) }));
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

  it("com o histórico, a reavaliação mostra primeiro uma versão ainda não vista; todas vistas, a vista há mais tempo", () => {
    // base → v2: a terceira tentativa só pode ser v3 (a base já foi vista com gabarito), em qualquer dia
    for (const day of ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]) {
      expect(selectVersion(aberto, "t-av-aberto-v2", day, ["t-av-aberto-v2", null]).variantId).toBe("t-av-aberto-v3");
      expect(selectVersion(aberto, "t-av-aberto-v3", day, ["t-av-aberto-v3", null]).variantId).toBe("t-av-aberto-v2");
      // todas vistas (mais recente primeiro: v3, v2, base): volta à vista há mais tempo, a base
      expect(selectVersion(aberto, "t-av-aberto-v3", day, ["t-av-aberto-v3", "t-av-aberto-v2", null]).variantId).toBeNull();
      expect(selectVersion(aberto, null, day, [null, "t-av-aberto-v3", "t-av-aberto-v2"]).variantId).toBe("t-av-aberto-v2");
    }
    // variante que saiu do conteúdo no histórico é ignorada; nunca repete a da última tentativa
    expect(selectVersion(aberto, "t-av-aberto-v3", "x", ["t-av-aberto-v3", "sumiu", "t-av-aberto-v2", null]).variantId).toBeNull();
    // shownVersion e acceptsVersion usam o mesmo histórico
    const seen = ["t-av-aberto-v2", null];
    expect(shownVersion(aberto, "t-av-aberto-v2", "2026-12-09", false, seen).variantId).toBe("t-av-aberto-v3");
    expect(acceptsVersion(aberto, "t-av-aberto-v3", "t-av-aberto-v2", "2026-12-09", { assessment: true }, seen)).toBe(true);
    expect(acceptsVersion(aberto, null, "t-av-aberto-v2", "2026-12-09", { assessment: true }, seen)).toBe(false);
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

  it("versão mostrada: item travado mostra a da última tentativa; liberado, a nova", () => {
    // respondeu a base hoje e está travado: continua vendo a base, não a variante da reavaliação
    expect(shownVersion(aberto, null, "2026-12-01", true)).toMatchObject({ variantId: null, version: { id: "t-av-aberto" } });
    expect(shownVersion(aberto, "t-av-aberto-v3", "2026-12-01", true)).toMatchObject({ variantId: "t-av-aberto-v3", version: { answer: 12 } });
    expect(shownVersion(aberto, null, "2026-12-02", false)).toEqual(selectVersion(aberto, null, "2026-12-02"));
    expect(shownVersion(aberto, "sumiu-do-conteudo", "2026-12-01", true).variantId).toBeNull();
  });

  it("o servidor só aceita a versão esperada; fora da avaliação também a da última tentativa (Tentar de novo)", () => {
    const day = "2026-12-02";
    const expected = selectVersion(aberto, null, day).variantId;
    const other = expected === "t-av-aberto-v2" ? "t-av-aberto-v3" : "t-av-aberto-v2";
    const assessment = { assessment: true };
    expect(acceptsVersion(aberto, null, undefined, day, assessment)).toBe(true); // primeira tentativa: a base
    expect(acceptsVersion(aberto, "t-av-aberto-v2", undefined, day, assessment)).toBe(false); // variante na primeira: não
    expect(acceptsVersion(aberto, expected, null, day, assessment)).toBe(true);
    expect(acceptsVersion(aberto, null, null, day, assessment)).toBe(false); // a base já respondida: nunca na avaliação
    expect(acceptsVersion(aberto, other, null, day, assessment)).toBe(false);
    const practice = { assessment: false };
    expect(acceptsVersion(aberto, null, null, day, practice)).toBe(true); // refazer a mesma na prática
    expect(acceptsVersion(aberto, expected, null, day, practice)).toBe(true);
    expect(acceptsVersion(aberto, other, null, day, practice)).toBe(false);
    expect(acceptsVersion(aberto, "t-av-aberto-v2", undefined, day, practice)).toBe(false);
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
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterAll(() => { vi.useRealTimers(); });
  // dias locais: a semente das variantes e a trava diária seguem o calendário (ADR-0015 §5)
  const at = (day: number, h = 10, min = 0) => vi.setSystemTime(new Date(2026, 11, day, h, min));
  const send = (exerciseId: string, variantId: string | null | undefined, answer: object) =>
    actions.submitAttempt({ key: newIdempotencyKey(), lessonId: "licao-teste", exerciseId, variantId, answer, confidence: 3, durationMs: 1000 });
  const rows = () => data.db().prepare("SELECT exercise_id, variant_id, correct FROM attempt ORDER BY id").all() as { exercise_id: string; variant_id: string | null; correct: number }[];
  const receipts = () => (data.db().prepare("SELECT COUNT(*) n FROM action_receipt").get() as { n: number }).n;
  const stale = { ok: false, stale: true };
  type CardProps = Parameters<typeof ExerciseCard>[0];

  // A página da lição de verdade (componente do servidor), sem o Next: props de cada ExerciseCard e o HTML.
  async function lessonPage() {
    const { default: LessonPage } = await import("../src/app/licao/[id]/page");
    const tree = await LessonPage({ params: Promise.resolve({ id: "licao-teste" }) });
    const cards = new Map<string, CardProps>();
    const walk = (n: unknown): void => {
      if (Array.isArray(n)) return n.forEach(walk);
      if (!isValidElement(n)) return;
      const el = n as ReactElement<Record<string, unknown>>;
      if (el.type === ExerciseCard) cards.set((el.props as CardProps).ex.id, el.props as CardProps);
      for (const v of Object.values(el.props)) walk(v);
    };
    walk(tree);
    return { cards, html: renderToStaticMarkup(tree as ReactNode) };
  }

  it("recusa variante de outro item ou inexistente, sem gravar", async () => {
    at(1);
    await expect(send("t-av-aberto", "t-av-transfer-v2", { value: "30" })).rejects.toThrow("Versão do exercício inválida.");
    await expect(send("t-av-aberto", "inexistente", { value: "30" })).rejects.toThrow("Versão do exercício inválida.");
    await expect(send("t-av-aberto", "x".repeat(200), { value: "30" })).rejects.toThrow();
    expect(rows()).toEqual([]);
    expect(receipts()).toBe(0);
  });

  it("primeira tentativa: só a base; variante escolhida pelo navegador é recusada (stale), sem gravar nem recibo", async () => {
    at(1);
    expect(await send("t-av-aberto", "t-av-aberto-v2", { value: "30" })).toEqual(stale);
    expect(await send("t-av-transfer", "t-av-transfer-v2", { choice: "b" })).toEqual(stale);
    expect(rows()).toEqual([]);
    expect(receipts()).toBe(0);
  });

  it("dia 1: responde a base; o item travado continua mostrando a base, não a variante da reavaliação", async () => {
    at(1);
    expect(await send("t-av-aberto", null, { value: "20" })).toMatchObject({ ok: true, result: { correct: true } });
    expect(await send("t-av-transfer", undefined, { choice: "a" })).toMatchObject({ ok: true, result: { correct: true } });
    expect(await send("t-pr-guiado", undefined, { value: "6" })).toMatchObject({ ok: true, result: { correct: true } });
    const { cards, html } = await lessonPage();
    expect(cards.get("t-av-aberto")).toMatchObject({ context: "assessment", lockedUntil: expect.any(String), ex: { prompt: "Distância a 4 m/s por 5 s?" } });
    expect(cards.get("t-av-aberto")!.ex.variantId).toBeUndefined();
    expect(cards.get("t-av-transfer")).toMatchObject({ lockedUntil: expect.any(String), ex: { prompt: "Situação nova: o que acontece?" } });
    // nenhum enunciado de variante no HTML enquanto os itens estão travados
    for (const v of ["6 m/s por 5 s", "3 m/s por 4 s", "Outra situação nova"]) expect(html).not.toContain(v);
    expect(html).toContain("Distância a 4 m/s por 5 s?");
    // e o servidor também não corrige a variante hoje: o item está travado
    expect(await send("t-av-transfer", "t-av-transfer-v2", { choice: "b" })).toMatchObject({ ok: false, lockedUntil: expect.any(String) });
  });

  it("dia 2: mandar a base já corrigida (ou outra variante) é recusado; só a versão esperada é corrigida", async () => {
    at(2);
    expect(selectVersion(aberto, null, "2026-12-02").variantId).toBe("t-av-aberto-v3"); // pré-condição da fixture
    const before = receipts();
    // o caso do revisor: a página mostraria v3, mas o navegador manda a base com a resposta vista ontem
    expect(await send("t-av-aberto", null, { value: "20" })).toEqual(stale);
    expect(await send("t-av-aberto", "t-av-aberto-v2", { value: "30" })).toEqual(stale);
    expect(await send("t-av-transfer", null, { choice: "a" })).toEqual(stale);
    expect(rows()).toHaveLength(3);
    expect(receipts()).toBe(before);
    // a página mostra a versão esperada, liberada
    const { cards, html } = await lessonPage();
    expect(cards.get("t-av-aberto")).toMatchObject({ lockedUntil: undefined, ex: { variantId: "t-av-aberto-v3", prompt: "Distância a 3 m/s por 4 s?" } });
    expect(cards.get("t-av-transfer")).toMatchObject({ lockedUntil: undefined, ex: { variantId: "t-av-transfer-v2" } });
    expect(html).toContain("Distância a 3 m/s por 4 s?");
    // corrige pela variante: "a" é a certa na base e errada na variante
    const r = await send("t-av-transfer", "t-av-transfer-v2", { choice: "a" });
    expect(r).toMatchObject({ ok: true, result: { correct: false, feedback: "Não, na variante é a outra.", expected: "Certa na variante" } });
    // depois de responder, o item travado mostra a variante respondida
    expect((await lessonPage()).cards.get("t-av-transfer")).toMatchObject({ lockedUntil: expect.any(String), ex: { variantId: "t-av-transfer-v2" } });
  });

  it("virada da meia-noite: a versão da página de ontem é recusada (stale); a de hoje é corrigida", async () => {
    // a página aberta no dia 2 às 23:59 mostrava v3 (t-av-aberto não foi respondido no dia 2)
    at(2, 23, 59);
    expect((await lessonPage()).cards.get("t-av-aberto")!.ex.variantId).toBe("t-av-aberto-v3");
    at(3, 0, 1);
    expect(selectVersion(aberto, null, "2026-12-03").variantId).toBe("t-av-aberto-v2");
    expect(await send("t-av-aberto", "t-av-aberto-v3", { value: "12" })).toEqual(stale);
    expect(rows()).toHaveLength(4);
    expect(await send("t-av-aberto", "t-av-aberto-v2", { value: "30" })).toMatchObject({ ok: true, result: { correct: true, expected: "30 m" } });
  });

  it("reavaliação nunca aceita a versão da última tentativa", async () => {
    at(4);
    expect(await send("t-av-aberto", "t-av-aberto-v2", { value: "30" })).toEqual(stale);
    // histórico: base (dia 1) e v2 (dia 3); a reavaliação vai para a versão ainda não vista, v3 — nunca de volta à base
    expect(await send("t-av-aberto", null, { value: "20" })).toEqual(stale);
    expect(await send("t-av-aberto", "t-av-aberto-v3", { value: "12" })).toMatchObject({ ok: true, result: { correct: true } });
  });

  it("grava variant_id no item base; trava diária e domínio continuam por item base", async () => {
    at(4, 12);
    expect(await send("t-av-aberto", "t-av-aberto-v3", { value: "12" })).toMatchObject({ ok: false, lockedUntil: expect.any(String) });
    expect(rows()).toEqual([
      { exercise_id: "t-av-aberto", variant_id: null, correct: 1 },
      { exercise_id: "t-av-transfer", variant_id: null, correct: 1 },
      { exercise_id: "t-pr-guiado", variant_id: null, correct: 1 },
      { exercise_id: "t-av-transfer", variant_id: "t-av-transfer-v2", correct: 0 },
      { exercise_id: "t-av-aberto", variant_id: "t-av-aberto-v2", correct: 1 },
      { exercise_id: "t-av-aberto", variant_id: "t-av-aberto-v3", correct: 1 },
    ]);
    const { lastVariants, assessmentResult } = await import("../src/db/progress");
    expect(lastVariants(data.db(), ["t-av-aberto", "t-av-transfer", "t-pr-guiado", "t-av-sem-transfer"])).toEqual(
      new Map([["t-av-aberto", "t-av-aberto-v3"], ["t-av-transfer", "t-av-transfer-v2"], ["t-pr-guiado", null]]),
    );
    expect(assessmentResult(data.db(), data.lessonById("licao-teste")!)).toMatchObject({ answered: 2, correct: 1 });
  });

  it("prática: Tentar de novo no mesmo cartão (versão da última tentativa) continua aceito", async () => {
    at(4, 13);
    expect((await send("t-pr-guiado", null, { value: "6" })).ok).toBe(true);
    expect((await send("t-pr-guiado", null, { value: "7" })).ok).toBe(true);
  });
});
