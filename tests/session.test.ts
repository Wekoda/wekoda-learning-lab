/** Fase 8.1: sessão de estudos do dia (src/learning/session.ts, ADR-0020). */
import { describe, expect, it, beforeEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { planSession, secondsPerCard, defaultBudget, type SessionInput } from "../src/learning/session";
import type { Recommendation } from "../src/learning/recommend";
import { migrate } from "../src/db/migrate";
import { loadCatalog } from "../src/content/load";
import { addLessonCards, recentReviewDurations, registerCatalog, reviewCard, dueCards } from "../src/db/progress";
import { asPublished } from "./helpers";

const rec = (r: Partial<Recommendation> & Pick<Recommendation, "id" | "kind">): Recommendation => ({ title: r.id, reason: "motivo.", ...r });
const base: SessionInput = {
  budgetMin: 30, recs: [], reviewsToday: 0, secondsPerCard: 20,
  lessonMinutes: { "lic-a": 25, "lic-b": 20, "pre-x": 15 }, assessmentLeft: {}, minutes7: { physics: 0, german: 0 },
};

describe("planSession", () => {
  it("revisões vêm primeiro e o tempo delas sai do orçamento", () => {
    const p = planSession({ ...base, reviewsToday: 30, recs: [rec({ id: "revisoes", kind: "review" }), rec({ id: "proxima-lic-b", kind: "next", discipline: "german", href: "/licao/lic-b" })] });
    expect(p.blocks[0]).toMatchObject({ kind: "review", minutes: 10 });
    expect(p.blocks[1]).toMatchObject({ kind: "next", minutes: 20 });
    expect(p.plannedMin).toBe(30);
  });

  it("revisões que não cabem são cortadas, nunca a ordem invertida", () => {
    const p = planSession({ ...base, budgetMin: 15, reviewsToday: 90, recs: [rec({ id: "revisoes", kind: "review" }), rec({ id: "proxima-lic-a", kind: "next", href: "/licao/lic-a" })] });
    expect(p.blocks).toHaveLength(1);
    expect(p.blocks[0].title).toBe("Fazer 45 revisões");
    expect(p.blocks[0].partial).toContain("45 de 90");
    expect(p.skipped.map((s) => s.title)).toContain("proxima-lic-a");
  });

  it("reforço de dificuldade entra antes da lição nova (no máximo 2)", () => {
    const recs = ["a", "b", "c"].map((c) => rec({ id: `reforcar-${c}`, kind: "reinforce" }));
    const p = planSession({ ...base, budgetMin: 60, recs: [...recs, rec({ id: "proxima-lic-a", kind: "next", href: "/licao/lic-a" })] });
    expect(p.blocks.map((b) => b.id)).toEqual(["reforcar-a", "reforcar-b", "proxima-lic-a"]);
  });

  it("lição maior que o tempo vira 'parte' só se sobrarem 10 min ou mais", () => {
    const next = rec({ id: "proxima-lic-a", kind: "next", href: "/licao/lic-a" });
    expect(planSession({ ...base, budgetMin: 12, recs: [next] }).blocks[0]).toMatchObject({ minutes: 12, partial: expect.stringContaining("25 min") });
    const small = planSession({ ...base, budgetMin: 8, recs: [next] });
    expect(small.blocks).toHaveLength(0);
    expect(small.skipped[0].why).toContain("25 min");
  });

  it("pré-requisito bloqueado: a sessão manda para a lição que libera, com o tempo dela", () => {
    const p = planSession({ ...base, recs: [rec({ id: "liberar-lic-a", kind: "next", href: "/licao/pre-x", discipline: "physics" })] });
    expect(p.blocks[0]).toMatchObject({ href: "/licao/pre-x", minutes: 15 });
  });

  it("começa pela disciplina menos estudada na semana e não repete a mesma lição", () => {
    const recs = [
      rec({ id: "proxima-lic-a", kind: "next", discipline: "physics", href: "/licao/lic-a" }),
      rec({ id: "proxima-lic-b", kind: "next", discipline: "german", href: "/licao/lic-b" }),
      rec({ id: "liberar-x", kind: "next", discipline: "german", href: "/licao/lic-b" }),
    ];
    const p = planSession({ ...base, budgetMin: 90, recs, minutes7: { physics: 120, german: 10 } });
    expect(p.blocks.map((b) => b.href)).toEqual(["/licao/lic-b", "/licao/lic-a"]);
  });

  it("avaliação começada usa os itens que faltam; prática intercalada só com sobra", () => {
    const p = planSession({ ...base, budgetMin: 20, assessmentLeft: { "lic-a": 4 }, recs: [rec({ id: "terminar-lic-a", kind: "finish" }), rec({ id: "intercalada", kind: "interleave" })] });
    expect(p.blocks.map((b) => [b.kind, b.minutes])).toEqual([["finish", 6], ["interleave", 8]]);
  });

  it("é determinística (mesma entrada, mesmo roteiro) e não usa recomendações de espera", () => {
    const recs = [rec({ id: "revisoes", kind: "review" }), rec({ id: "pausar-novas", kind: "wait" }), rec({ id: "intercalada", kind: "interleave" })];
    const a = planSession({ ...base, reviewsToday: 12, recs });
    expect(planSession({ ...base, reviewsToday: 12, recs })).toEqual(a);
    expect(a.blocks.some((b) => b.kind === "wait")).toBe(false);
    expect(a.skipped.map((x) => x.title)).toContain("pausar-novas"); // o aviso aparece com o motivo
  });
});

describe("tempo", () => {
  it("segundos por cartão: mediana limitada, padrão sem dados", () => {
    expect(secondsPerCard([])).toBe(20);
    expect(secondsPerCard([5000, 6000, 7000, 9000, 12000])).toBe(8);
    expect(secondsPerCard([30000, 31000, 32000, 33000, 34000])).toBe(32);
    expect(secondsPerCard(Array(9).fill(300000))).toBe(60);
  });
  it("orçamento padrão = o que falta da meta, mínimo 15", () => {
    expect(defaultBudget(45, 10)).toBe(35);
    expect(defaultBudget(45, 50)).toBe(15);
  });
});

describe("recentReviewDurations", () => {
  const catalog = asPublished(loadCatalog().catalog);
  let db: DatabaseSync;
  beforeEach(() => { db = new DatabaseSync(":memory:"); migrate(db, "progress"); registerCatalog(db, catalog); });
  it("lê as durações reais das revisões gravadas", () => {
    const t0 = new Date("2026-12-01T15:00:00Z");
    addLessonCards(db, catalog.lessons.find((l) => l.id === "queda-livre")!, t0);
    const cards = dueCards(db, t0, 3);
    cards.forEach((c, k) => reviewCard(db, c.cardId, 3, 10_000 * (k + 1), t0));
    expect(recentReviewDurations(db, t0).sort()).toEqual([10_000, 20_000, 30_000].slice(0, cards.length));
  });
});
