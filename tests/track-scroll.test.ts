/** Trilho de conceitos: rolagem até o conceito atual, teclas e indicação de conteúdo dos lados. */
import { describe, expect, it } from "vitest";
import { centerScroll, focusScroll, keyScrollTarget, scrollEdges, trackSummary } from "../src/lib/track-scroll";

// 56 itens de 88 px a partir de 2 px (padding do <ol>), área visível de 300 px
const starts = Array.from({ length: 56 }, (_, i) => 2 + i * 88);
const scrollWidth = 2 + 56 * 88 + 2;
const view = 300;
const max = scrollWidth - view;

describe("centerScroll", () => {
  it("centraliza o item atual e mantém o item inteiro dentro da área visível", () => {
    const i = 10; // posição 11
    const left = centerScroll(starts[i], 88, view, scrollWidth);
    expect(starts[i] - left).toBeGreaterThanOrEqual(0);
    expect(starts[i] + 88 - left).toBeLessThanOrEqual(view);
    expect(Math.abs(starts[i] + 44 - (left + view / 2))).toBeLessThanOrEqual(1);
  });
  it("não passa do início nem do fim", () => {
    expect(centerScroll(starts[0], 88, view, scrollWidth)).toBe(0);
    expect(centerScroll(starts[55], 88, view, scrollWidth)).toBe(max);
    expect(centerScroll(0, 88, 1000, 500)).toBe(0); // cabe tudo: nada a rolar
  });
});

describe("focusScroll", () => {
  const item = (i: number) => ({ start: starts[i], end: starts[i] + 88 });
  it("mostra o atual e os em prática quando cabem juntos (largura grande)", () => {
    const wide = 1000;
    const left = focusScroll(item(10), [item(16), item(17)], wide, scrollWidth);
    for (const i of [10, 16, 17]) {
      expect(starts[i] - left).toBeGreaterThanOrEqual(0);
      expect(starts[i] + 88 - left).toBeLessThanOrEqual(wide);
    }
  });
  it("quando não cabem, o atual manda (centralizado); os que cabem entram do mais perto ao mais longe", () => {
    expect(focusScroll(item(10), [item(16), item(17)], view, scrollWidth)).toBe(centerScroll(starts[10], 88, view, scrollWidth));
    const left = focusScroll(item(10), [item(40), item(11)], view, scrollWidth);
    expect(starts[10] - left).toBeGreaterThanOrEqual(0);
    expect(starts[11] + 88 - left).toBeLessThanOrEqual(view);
  });
});

describe("keyScrollTarget", () => {
  it("Home e End vão ao início e ao fim", () => {
    expect(keyScrollTarget("Home", starts, 900, max)).toBe(0);
    expect(keyScrollTarget("End", starts, 0, max)).toBe(max);
  });
  it("setas andam exatamente um item (a partir do início, já a primeira tecla anda)", () => {
    // item i alinhado = rolagem i × 88 (o padding de 2 px do primeiro item é descontado)
    expect(keyScrollTarget("ArrowRight", starts, 0, max)).toBe(88);
    expect(keyScrollTarget("ArrowRight", starts, 88, max)).toBe(176);
    expect(keyScrollTarget("ArrowRight", starts, 3 * 88, max)).toBe(4 * 88);
    expect(keyScrollTarget("ArrowLeft", starts, 4 * 88, max)).toBe(3 * 88);
    // no meio de um item: a seta para a esquerda alinha o início dele
    expect(keyScrollTarget("ArrowLeft", starts, 4 * 88 + 30, max)).toBe(4 * 88);
  });
  it("setas param nas pontas", () => {
    expect(keyScrollTarget("ArrowLeft", starts, 0, max)).toBe(0);
    expect(keyScrollTarget("ArrowRight", starts, max, max)).toBe(max);
  });
  it("outras teclas seguem o padrão do navegador", () => {
    expect(keyScrollTarget("Tab", starts, 0, max)).toBeNull();
    expect(keyScrollTarget("ArrowDown", starts, 0, max)).toBeNull();
  });
  it("trilho que cabe inteiro (não rola): nenhuma tecla é capturada", () => {
    for (const k of ["Home", "End", "ArrowLeft", "ArrowRight"]) expect(keyScrollTarget(k, starts.slice(0, 3), 0, 0)).toBeNull();
  });
});

describe("scrollEdges", () => {
  it("indica conteúdo escondido só do lado em que existe", () => {
    expect(scrollEdges(0, view, scrollWidth)).toEqual({ start: false, end: true });
    expect(scrollEdges(400, view, scrollWidth)).toEqual({ start: true, end: true });
    expect(scrollEdges(max, view, scrollWidth)).toEqual({ start: true, end: false });
    expect(scrollEdges(0, 1000, 800)).toEqual({ start: false, end: false });
  });
});

describe("trackSummary", () => {
  it("diz a posição do conceito atual no total", () => {
    expect(trackSummary(["A", "B", "C"], 1)).toBe("Posição 2 de 3 conceitos; atual: B.");
    expect(trackSummary(["A", "B", "C"], -1)).toBe("3 conceitos na trilha.");
    expect(trackSummary(["A"], -1)).toBe("1 conceito na trilha.");
  });
});
