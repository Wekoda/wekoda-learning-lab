"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { focusScroll, keyScrollTarget, scrollEdges } from "../lib/track-scroll";

/**
 * Envolve o trilho (<ol class="track-line">): ao carregar, rola só o trilho (nunca a página) até o conceito
 * atual (e os em prática, se couberem junto); Home/End e setas andam por item com o trilho em foco; marca as bordas com mais conteúdo.
 * Sem JavaScript o trilho continua rolável como antes.
 */
export function TrackScroller({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ start: false, end: false });
  useEffect(() => {
    const ol = ref.current?.querySelector<HTMLOListElement>("ol.track-line");
    if (!ol) return;
    const behavior = (): ScrollBehavior => (window.matchMedia("(prefers-reduced-motion: no-preference)").matches ? "smooth" : "auto");
    const update = () => setEdge((old) => {
      const e = scrollEdges(ol.scrollLeft, ol.clientWidth, ol.scrollWidth);
      return old.start === e.start && old.end === e.end ? old : e;
    });
    const span = (li: HTMLElement) => ({ start: li.offsetLeft, end: li.offsetLeft + li.offsetWidth });
    const cur = ol.querySelector<HTMLElement>(':scope > li[aria-current="step"]');
    const practicing = Array.from(ol.querySelectorAll<HTMLElement>(':scope > li[data-state="practicing"]'), span);
    if (cur) ol.scrollTo({ left: focusScroll(span(cur), practicing, ol.clientWidth, ol.scrollWidth), behavior: behavior() });
    update();
    const onKey = (e: KeyboardEvent) => {
      if (e.target !== ol || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const starts = Array.from(ol.children, (li) => (li as HTMLElement).offsetLeft);
      const left = keyScrollTarget(e.key, starts, ol.scrollLeft, ol.scrollWidth - ol.clientWidth);
      if (left === null) return;
      e.preventDefault();
      ol.scrollTo({ left, behavior: behavior() });
    };
    ol.addEventListener("scroll", update, { passive: true });
    ol.addEventListener("keydown", onKey);
    const ro = new ResizeObserver(update);
    ro.observe(ol);
    return () => {
      ol.removeEventListener("scroll", update);
      ol.removeEventListener("keydown", onKey);
      ro.disconnect();
    };
  }, []);
  return (
    <div ref={ref} className="track-scroll" data-more-start={edge.start ? "" : undefined} data-more-end={edge.end ? "" : undefined}>
      {children}
    </div>
  );
}
