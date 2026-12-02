/**
 * Cálculos da rolagem do trilho de conceitos (sem DOM, para testar): onde rolar para mostrar o conceito
 * atual, para onde cada tecla leva e se há conteúdo escondido de cada lado.
 * Todas as medidas em px, relativas ao início do contêiner rolável.
 */

/** scrollLeft que centraliza o item na área visível, limitado ao intervalo válido [0, scrollWidth − viewWidth]. */
export function centerScroll(itemStart: number, itemWidth: number, viewWidth: number, scrollWidth: number): number {
  const max = Math.max(0, scrollWidth - viewWidth);
  return clamp(Math.round(itemStart - (viewWidth - itemWidth) / 2), 0, max);
}

type Span = { start: number; end: number };

/**
 * scrollLeft ao abrir: o conceito atual sempre visível e, se couberem junto, os conceitos em prática mais
 * próximos dele (do mais perto ao mais longe). O conjunto que cabe fica centralizado.
 */
export function focusScroll(current: Span, practicing: Span[], viewWidth: number, scrollWidth: number): number {
  let { start, end } = current;
  const mid = (x: Span) => (x.start + x.end) / 2;
  const near = [...practicing].sort((a, b) => Math.abs(mid(a) - mid(current)) - Math.abs(mid(b) - mid(current)));
  for (const x of near) {
    const s = Math.min(start, x.start), e = Math.max(end, x.end);
    if (e - s <= viewWidth) { start = s; end = e; }
  }
  return centerScroll(start, end - start, viewWidth, scrollWidth);
}

/**
 * Alvo da rolagem para uma tecla com o trilho em foco: Home/End vão ao início/fim; as setas andam um item
 * (para o início do próximo item ainda não alinhado à esquerda). Outras teclas: null (comportamento padrão).
 */
export function keyScrollTarget(key: string, itemStarts: number[], scrollLeft: number, max: number): number | null {
  // trilho que cabe inteiro não rola: devolve null para a tecla manter o comportamento normal (rolar a página)
  if (max <= 0) return null;
  const m = max;
  if (key === "Home") return 0;
  if (key === "End") return m;
  // alinha cada item onde o primeiro fica com rolagem 0 (desconta o padding inicial do contêiner)
  const pad = itemStarts[0] ?? 0;
  const aligned = itemStarts.map((s) => s - pad);
  if (key === "ArrowRight") {
    const next = aligned.find((s) => s > scrollLeft + 1);
    return clamp(next ?? m, 0, m);
  }
  if (key === "ArrowLeft") {
    const prev = [...aligned].reverse().find((s) => s < scrollLeft - 1);
    return clamp(prev ?? 0, 0, m);
  }
  return null;
}

/** Há conteúdo escondido antes (start) ou depois (end) da área visível? Tolerância de 1 px (arredondamento). */
export function scrollEdges(scrollLeft: number, viewWidth: number, scrollWidth: number): { start: boolean; end: boolean } {
  return { start: scrollLeft > 1, end: scrollLeft + viewWidth < scrollWidth - 1 };
}

/** Texto curto do trilho: "Posição 11 de 56 conceitos; atual: MRUV." */
export function trackSummary(names: string[], currentIndex: number): string {
  const n = names.length;
  const total = `${n} ${n === 1 ? "conceito" : "conceitos"}`;
  if (currentIndex < 0 || currentIndex >= n) return `${total} na trilha.`;
  return `Posição ${currentIndex + 1} de ${total}; atual: ${names[currentIndex]}.`;
}

function clamp(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, v));
}
