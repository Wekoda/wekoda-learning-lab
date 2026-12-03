/**
 * Fase 8.3: recálculo independente de TODOS os itens numéricos do lançamento oblíquo (itens e variantes).
 * As respostas são recalculadas aqui pelas fórmulas, sem ler a solução escrita na lição, e comparadas ao gabarito.
 */
import { describe, expect, it } from "vitest";
import { loadCatalog } from "../src/content/load";
import type { Exercise } from "../src/content/schemas";

const g = 9.8, rad = (d: number) => (d * Math.PI) / 180;
const R = (v: number, th: number) => (v * v * Math.sin(2 * rad(th))) / g;
const H = (v: number, th: number) => (v * Math.sin(rad(th))) ** 2 / (2 * g);
const T = (v: number, th: number) => (2 * v * Math.sin(rad(th))) / g;
const vx = (v: number, th: number) => v * Math.cos(rad(th));
const vy = (v: number, th: number) => v * Math.sin(rad(th));
const v0ForH = (h: number, th: number) => Math.sqrt(2 * g * h) / Math.sin(rad(th));

/** id → valor recalculado. Todo item numérico da lição precisa estar aqui (o teste falha se faltar). */
const EXPECTED: Record<string, number> = {
  "pr-componente-y": vy(20, 30),
  "pr-alcance-30": R(15, 30),
  "pr-altura-60": H(12, 60),
  "av-alcance-40": R(25, 40),
  "av-alcance-40-v2": R(22, 35),
  "av-tempo-50": T(18, 50),
  "av-tempo-50-v2": T(30, 25),
  "av-componente-x": vx(18, 50),
  "av-componente-x-v2": vx(20, 35),
  "av-componente-x-v3": vx(24, 30),
  "av-velocidade-para-altura": v0ForH(3.2, 55),
  "av-velocidade-para-altura-v2": v0ForH(2.5, 70),
};

describe("lançamento oblíquo: gabaritos recalculados", () => {
  const lesson = loadCatalog().catalog.lessons.find((l) => l.id === "lancamento-obliquo")!;
  const all: Exercise[] = [...lesson.sections.flatMap((s) => s.quickCheck), ...lesson.practice, ...lesson.assessment]
    .flatMap((e) => [e, ...((e as { variants?: Exercise[] }).variants ?? []).map((v) => ({ ...e, ...v }) as Exercise)]);
  const numeric = all.filter((e) => e.type === "numeric") as Extract<Exercise, { type: "numeric" }>[];

  it("todo item numérico tem recálculo", () => {
    expect(numeric.map((e) => e.id).sort()).toEqual(Object.keys(EXPECTED).sort());
  });
  for (const [id, want] of Object.entries(EXPECTED)) {
    it(`${id} = ${want.toFixed(4)}`, () => {
      const e = numeric.find((x) => x.id === id)!;
      expect(Math.abs(e.answer - want) / want).toBeLessThan(1e-4); // gabarito com 4–5 algarismos
    });
  }
});
