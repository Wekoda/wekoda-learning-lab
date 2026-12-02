/** Fase 6: fila diária, ajustes, histórico, critérios do §8 e recomendações. */
import { describe, expect, it, beforeEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { migrate } from "../src/db/migrate";
import { asPublished } from "./helpers";
import { loadCatalog } from "../src/content/load";
import {
  completeLesson, conceptStats, dailyQueue, designCriteria, exerciseHistory, getSettings, history, interleave,
  masteredLast7Days, masteryStates, recordAttempt, registerCatalog, reflections, reviewCard, saveReflection, saveSettings, DEFAULT_SETTINGS,
} from "../src/db/progress";
import { pickInterleaved, recommend, type RecommendInput } from "../src/learning/recommend";
import { preview, newCardRow } from "../src/learning/scheduler";

const catalog = asPublished(loadCatalog().catalog); // cópia de teste: lições tratadas como publicadas
const lesson = (id: string) => catalog.lessons.find((l) => l.id === id)!;
const physics = lesson("lancamento-obliquo");
const discOf = (c: string) => catalog.tracks.find((t) => t.concepts.some((x) => x.id === c))?.discipline;
let db: DatabaseSync;
const t0 = new Date("2026-12-01T15:00:00Z");
const day = (n: number) => new Date(t0.getTime() + n * 86_400_000);

beforeEach(() => {
  db = new DatabaseSync(":memory:");
  migrate(db, "progress");
  registerCatalog(db, catalog);
});

function answerAll(l = physics, at = t0, correct = true) {
  for (const e of l.assessment) {
    recordAttempt(db, { exerciseId: e.id, conceptIds: e.conceptIds, context: "assessment", answer: {}, correct, confidence: 3, durationMs: 30_000, contentVersion: 1 }, at);
  }
}

describe("ajustes", () => {
  it("começa nos padrões e salva em transação", () => {
    expect(getSettings(db)).toEqual(DEFAULT_SETTINGS);
    saveSettings(db, { desiredRetention: 0.85, reviewCap: 20, minutesPerDay: 30, conceptsPerWeek: 3 }, t0);
    expect(getSettings(db)).toEqual({ desiredRetention: 0.85, reviewCap: 20, minutesPerDay: 30, conceptsPerWeek: 3 });
  });
  it("retenção mais alta encurta os intervalos", () => {
    const r = newCardRow("x", t0);
    const lo = preview(r, t0, 0.8)[3], hi = preview(r, t0, 0.97)[3];
    expect(lo).toBeTruthy(); expect(hi).toBeTruthy();
    const a = reviewCardDays(0.8), b = reviewCardDays(0.97);
    expect(b).toBeLessThan(a);
  });
});

function reviewCardDays(ret: number) {
  const d = new DatabaseSync(":memory:");
  migrate(d, "progress"); registerCatalog(d, catalog);
  saveSettings(d, { ...DEFAULT_SETTINGS, desiredRetention: ret }, t0);
  answerAllOn(d);
  completeLesson(d, physics, t0);
  const id = (d.prepare("SELECT card_id FROM card LIMIT 1").get() as { card_id: string }).card_id;
  let next = reviewCard(d, id, 3, 5000, day(1));
  next = reviewCard(d, id, 3, 5000, new Date(next.due));
  next = reviewCard(d, id, 3, 5000, new Date(next.due));
  return next.scheduled_days;
}
function answerAllOn(d: DatabaseSync) {
  for (const e of physics.assessment) recordAttempt(d, { exerciseId: e.id, conceptIds: e.conceptIds, context: "assessment", answer: {}, correct: true, confidence: 3, durationMs: 1000, contentVersion: 1 }, t0);
}

describe("fila diária", () => {
  it("respeita o limite e desconta o que já foi revisado hoje", () => {
    answerAll(); completeLesson(db, physics, t0);
    saveSettings(db, { ...DEFAULT_SETTINGS, reviewCap: 2 }, t0);
    const q = dailyQueue(db, day(1));
    expect(q.dueTotal).toBe(physics.cards.length);
    expect(q.cards).toHaveLength(2);
    reviewCard(db, q.cards[0].cardId, 3, 1000, day(1));
    expect(dailyQueue(db, day(1)).cards).toHaveLength(1);
  });
  it("cartões em aprendizagem não esperam o limite; dueTotal conta tudo (Fase 7)", () => {
    answerAll(); completeLesson(db, physics, t0);
    saveSettings(db, { ...DEFAULT_SETTINGS, reviewCap: 10 }, t0);
    const first = dailyQueue(db, day(1)).cards[0];
    reviewCard(db, first.cardId, 1, 1000, day(1)); // "De novo": volta a reaprender no mesmo dia
    saveSettings(db, { ...DEFAULT_SETTINGS, reviewCap: 10 }, day(1));
    const later = new Date(day(1).getTime() + 3_600_000);
    const q = dailyQueue(db, later);
    expect(q.dueTotal).toBe(physics.cards.length);
    expect(q.cards.some((c) => c.cardId === first.cardId)).toBe(true);
  });
  it("intercala disciplinas e evita a mesma lição em seguida", () => {
    const items = [
      { cardId: "1", discipline: "physics", group: "a" }, { cardId: "2", discipline: "physics", group: "a" },
      { cardId: "3", discipline: "physics", group: "b" }, { cardId: "4", discipline: "german", group: "c" },
    ];
    const out = interleave(items).map((x) => x.cardId);
    expect(out).toHaveLength(4);
    expect(new Set(out).size).toBe(4);
    const disc = interleave(items).map((x) => x.discipline);
    expect(disc.slice(0, 2)).toContain("german");
  });
});

describe("histórico e critérios", () => {
  it("mudança de estado vira evento; meta semanal conta conceitos dominados", () => {
    recordAttempt(db, { exerciseId: "qc-componente-x", conceptIds: ["componentes-velocidade"], context: "quick_check", answer: {}, correct: true, confidence: 4, durationMs: 60_000, contentVersion: 1 }, t0);
    const ev = history(db, discOf, t0).events;
    expect(ev.some((e) => e.conceptId === "componentes-velocidade" && e.to === "practicing")).toBe(true);
    expect(masteredLast7Days(db, t0)).toEqual([]);
  });
  it("minutos por disciplina e calibração vêm das tentativas", () => {
    recordAttempt(db, { exerciseId: "pr-alcance-30", conceptIds: ["componentes-velocidade"], context: "practice", answer: {}, correct: false, confidence: 4, durationMs: 120_000, contentVersion: 1 }, t0);
    recordAttempt(db, { exerciseId: "pr-altura-60", conceptIds: ["componentes-velocidade"], context: "practice", answer: {}, correct: true, confidence: 1, durationMs: 60_000, contentVersion: 1 }, t0);
    const h = history(db, discOf, t0);
    expect(h.days.at(-1)).toMatchObject({ physics: 3, german: 0 });
    expect(h.calibration.find((c) => c.confidence === 4)).toEqual({ confidence: 4, n: 1, ok: 0 });
    expect(conceptStats(db, t0).get("componentes-velocidade")).toMatchObject({ attempts: 2, correct: 1, overconfidentErrors: 1 });
  });
  it("autoavaliação conta nos critérios, sem virar evidência de domínio", () => {
    answerAll(); completeLesson(db, physics, t0);
    const before = masteryStates(db);
    saveReflection(db, physics.id, "Entendi que x e y são independentes.", 3, t0);
    expect(reflections(db)).toHaveLength(1);
    expect(masteryStates(db)).toEqual(before);
    expect(designCriteria(db, [], t0).reflections).toEqual({ completed: 1, reflected: 1 });
  });
  it("a tabela reflection recusa texto vazio", () => {
    expect(() => saveReflection(db, physics.id, "", 2, t0)).toThrow();
  });
});

describe("recomendações", () => {
  const base = (): RecommendInput => ({
    queue: { dueTotal: 0, cap: 60, doneToday: 0 }, lessons: catalog.lessons, statuses: {}, states: {}, details: {},
    stats: new Map(), conceptName: (id) => id, assessment: {}, gate: () => ({ locked: false, blocking: [] }),
    minutes7: { physics: 0, german: 0 }, hasInterleaving: false,
  });
  it("sem dados: só a próxima lição de cada disciplina, nada inventado", () => {
    const r = recommend(base());
    expect(r.map((x) => x.kind)).toEqual(["next", "next"]);
    expect(r.every((x) => x.reason.length > 0)).toBe(true);
  });
  it("revisões vencidas vêm primeiro e respeitam o limite", () => {
    const r = recommend({ ...base(), queue: { dueTotal: 80, cap: 60, doneToday: 10 } });
    expect(r[0]).toMatchObject({ kind: "review", title: "Fazer 50 revisões" });
    expect(r[0].reason).toContain("30 ficam para amanhã");
  });
  it("erros recentes e esquecimentos geram reforço com os números", () => {
    const stats = new Map([["componentes-velocidade", { attempts: 5, correct: 2, recentAttempts: 5, recentErrors: 3, overconfidentErrors: 2, reviews: 2, lapses: 1, recentLapses: 1, lastAt: t0.toISOString() }]]);
    const r = recommend({ ...base(), stats, states: { "componentes-velocidade": "practicing" } });
    const w = r.find((x) => x.kind === "reinforce")!;
    expect(w.reason).toContain("3 erros em 5 tentativas");
    expect(w.reason).toContain("1 revisão esquecida");
    expect(w.href).toMatch(/^\/licao\/lancamento-obliquo#/);
  });
  it("visualização sozinha não gera reforço nem domínio", () => {
    const r = recommend({ ...base(), states: { "componentes-velocidade": "exposed" } });
    expect(r.some((x) => x.kind === "reinforce")).toBe(false);
  });
  it("lição bloqueada diz o que falta para liberar", () => {
    const r = recommend({
      ...base(), gate: (l) => (l.discipline === "physics" ? { locked: true, blocking: ["mruv"] } : { locked: false, blocking: [] }),
      details: { mruv: { state: "practicing", score: 0.9, evidence: 5, detail: { assessed: 4, assessmentScore: 1, spacedReviews: 1, lapsedRecently: false, transferItems: 0, transferCorrect: 0 } } },
    });
    const l = r.find((x) => x.id.startsWith("liberar-"))!;
    expect(l.reason).toBe("Falta: 1 revisão espaçada em dias diferentes.");
    expect(l.kind).toBe("wait");
  });
  it("fila maior que um dia de revisões: pausa lições novas (Fase 7)", () => {
    const r = recommend({ ...base(), queue: { dueTotal: 200, cap: 60, doneToday: 0 } });
    expect(r.some((x) => x.id === "pausar-novas")).toBe(true);
    expect(r.some((x) => x.kind === "next")).toBe(false);
    expect(recommend({ ...base(), queue: { dueTotal: 100, cap: 60, doneToday: 0 } }).some((x) => x.id === "pausar-novas")).toBe(false);
  });
  it("não manda terminar a avaliação de uma lição bloqueada (Fase 7)", () => {
    const assessment = { [physics.id]: { answered: 2, total: physics.assessment.length } };
    const locked = recommend({ ...base(), assessment, gate: (l) => ({ locked: l.id === physics.id, blocking: l.id === physics.id ? ["x"] : [] }) });
    expect(locked.some((x) => x.id === `terminar-${physics.id}`)).toBe(false);
    expect(recommend({ ...base(), assessment }).some((x) => x.id === `terminar-${physics.id}`)).toBe(true);
  });
  it("desequilíbrio entre os laboratórios aparece", () => {
    const r = recommend({ ...base(), minutes7: { physics: 45, german: 0 } });
    expect(r.some((x) => x.id === "equilibrio-german")).toBe(true);
  });
});

describe("prática intercalada", () => {
  it("só usa prática e verificação rápida de conceitos já praticados, no máximo 2 por conceito", () => {
    recordAttempt(db, { exerciseId: "pr-alcance-30", conceptIds: ["componentes-velocidade"], context: "practice", answer: {}, correct: false, confidence: 2, durationMs: 1000, contentVersion: 1 }, t0);
    recordAttempt(db, { exerciseId: "pr-altura-60", conceptIds: ["alcance-lancamento"], context: "practice", answer: {}, correct: true, confidence: 2, durationMs: 1000, contentVersion: 1 }, t0);
    const picked = pickInterleaved(catalog.lessons, masteryStates(db), conceptStats(db, t0), exerciseHistory(db), 6, day(1));
    const assessmentIds = new Set(catalog.lessons.flatMap((l) => l.assessment.map((e) => e.id)));
    expect(picked.length).toBeGreaterThan(0);
    expect(picked.every((p) => !assessmentIds.has(p.exercise.id))).toBe(true);
    const per = new Map<string, number>();
    for (const p of picked) per.set(p.exercise.conceptIds[0], (per.get(p.exercise.conceptIds[0]) ?? 0) + 1);
    expect(Math.max(...per.values())).toBeLessThanOrEqual(2);
    expect(picked.every((p) => ["componentes-velocidade", "alcance-lancamento"].includes(p.exercise.conceptIds[0]))).toBe(true);
  });
  it("sem prática anterior, nada é escolhido", () => {
    expect(pickInterleaved(catalog.lessons, {}, new Map(), new Map(), 6, t0)).toEqual([]);
  });
});
