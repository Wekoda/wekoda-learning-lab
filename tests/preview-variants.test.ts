/**
 * Prévia (WEKODA_DEV_MODE=1): o Paulo vê as variantes de prática/verificação de um rascunho com ?versao=<id>,
 * sem gravar nada. Conteúdo: cópia temporária de tests/fixtures/content com a lição em rascunho e uma variante na
 * prática (content/ e a fixture não mudam).
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { newIdempotencyKey } from "../src/lib/idempotency";
import { ExerciseCard } from "../src/components/ExerciseCard";

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async (orig) => ({ ...(await orig<typeof import("next/navigation")>()), useRouter: () => ({ refresh: () => {} }) }));
// load.ts lê WEKODA_CONTENT_DIR ao ser importado: a cópia é montada antes de qualquer import do app
await vi.hoisted(async () => {
  const { cpSync, mkdtempSync, readFileSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "wekoda-preview-variants-"));
  cpSync(`${process.cwd()}/tests/fixtures/content`, dir, { recursive: true });
  const p = join(dir, "physics/licao-teste.json");
  const l = JSON.parse(readFileSync(p, "utf8"));
  l.status = "draft";
  const guiado = l.practice.find((e: { id: string }) => e.id === "t-pr-guiado");
  guiado.variants = [{ ...guiado, id: "t-pr-guiado-v2", prompt: "Distância a 5 m/s por 2 s?", answer: 10, solution: "d = 5 · 2 = 10 m." }];
  writeFileSync(p, JSON.stringify(l));
  process.env.WEKODA_CONTENT_DIR = dir;
  process.env.WEKODA_DATA_DIR = mkdtempSync(join(tmpdir(), "wekoda-preview-variants-db-"));
  process.env.WEKODA_DEV_MODE = "1";
});

type CardProps = Parameters<typeof ExerciseCard>[0];
async function page(versao?: string) {
  const { default: LessonPage } = await import("../src/app/licao/[id]/page");
  const tree = await LessonPage({ params: Promise.resolve({ id: "licao-teste" }), searchParams: Promise.resolve(versao ? { versao } : {}) });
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

describe("prévia: seletor de versão", () => {
  let actions: typeof import("../src/app/actions");
  let data: typeof import("../src/lib/data");
  beforeAll(async () => {
    actions = await import("../src/app/actions");
    data = await import("../src/lib/data");
  });

  it("lista as versões do item e mostra a base por padrão", async () => {
    const { cards, html } = await page();
    expect(cards.get("t-pr-guiado")!.ex).toMatchObject({ prompt: "Distância a 2 m/s por 3 s?" });
    expect(html).toContain('aria-label="Versões do exercício t-pr-guiado (prévia)"');
    expect(html).toContain('href="?versao=t-pr-guiado-v2#ex-t-pr-guiado"');
    // a avaliação continua oculta: nenhum seletor nem enunciado de variante da avaliação
    expect(html).not.toContain("t-av-aberto");
    expect(html).not.toContain("6 m/s por 5 s");
  });

  it("?versao=<id> mostra a variante e o servidor corrige por ela sem gravar nada", async () => {
    const { cards } = await page("t-pr-guiado-v2");
    expect(cards.get("t-pr-guiado")!.ex).toMatchObject({ variantId: "t-pr-guiado-v2", prompt: "Distância a 5 m/s por 2 s?" });
    expect(cards.get("t-qc")!.ex.variantId).toBeUndefined(); // os outros itens continuam na base
    const r = await actions.submitAttempt({
      key: newIdempotencyKey(), lessonId: "licao-teste", exerciseId: "t-pr-guiado", variantId: "t-pr-guiado-v2", answer: { value: "10" }, confidence: 3, durationMs: 1000,
    });
    expect(r).toMatchObject({ ok: true, result: { correct: true, preview: true } });
    for (const t of ["attempt", "action_receipt", "lesson_view"]) expect((data.db().prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n).toBe(0);
  });

  it("sem WEKODA_DEV_MODE o rascunho não abre exercícios nem o seletor, mesmo com ?versao", async () => {
    delete process.env.WEKODA_DEV_MODE;
    try {
      const { html } = await page("t-pr-guiado-v2");
      expect(html).not.toContain("Distância a 5 m/s por 2 s?");
      expect(html).not.toContain("preview-versions");
    } finally {
      process.env.WEKODA_DEV_MODE = "1";
    }
  });
});
