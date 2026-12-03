import { describe, expect, it, beforeEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { migrate } from "../src/db/migrate";
import { asPublished } from "./helpers";
import { articleGameNouns, loadCatalog } from "../src/content/load";
import {
  recordView, recordAttempt, registerCatalog, masteryStates, completeLesson, dueCards, reviewCard,
  setWordStatus, dashboard, assessmentResult, assessmentLocks,
} from "../src/db/progress";

const loaded = loadCatalog();
const errors = loaded.errors;
const catalog = asPublished(loaded.catalog); // cópia de teste: lições tratadas como publicadas
const physics = catalog.lessons.find((l) => l.id === "lancamento-obliquo")!;
let db: DatabaseSync;
const t0 = new Date("2026-12-01T15:00:00Z");
const day = (n: number) => new Date(t0.getTime() + n * 86_400_000);

beforeEach(() => {
  db = new DatabaseSync(":memory:");
  migrate(db, "progress");
  registerCatalog(db, catalog);
});

describe("conteúdo publicado", () => {
  it("o jogo de artigos não usa substantivos da avaliação", () => {
    const german = catalog.lessons.find((l) => l.discipline === "german")!;
    const nouns = articleGameNouns(german);
    expect(nouns.length).toBeGreaterThan(0);
    expect(nouns).not.toContain("Fenster");
    expect(nouns).not.toContain("Uhr");
  });
  it("passa nos schemas, equações e referências cruzadas", () => {
    expect(errors).toEqual([]);
    expect(catalog.lessons.map((l) => l.id).sort()).toEqual(["artigos-der-die-das", "escalares-e-vetores", "grandezas-e-unidades", "lancamento-obliquo", "movimento-retilineo-uniforme", "movimento-uniformemente-variado", "numeros-e-plural", "perguntas-w", "posicao-velocidade-aceleracao", "pronomes-pessoais", "queda-livre", "saudacoes-e-despedidas", "sein-und-haben", "sich-vorstellen"]);
  });
});

describe("progress.db", () => {
  it("abrir a lição marca os conceitos como expostos, não dominados", () => {
    recordView(db, physics, "duas-direcoes", t0);
    expect(masteryStates(db)).toMatchObject({ "componentes-velocidade": "exposed", "alcance-lancamento": "exposed" });
  });

  it("uma tentativa leva a em prática e entra no tempo do dia", () => {
    recordView(db, physics, null, t0);
    const m = recordAttempt(db, { exerciseId: "qc-componente-x", conceptIds: ["componentes-velocidade"], context: "quick_check", answer: { choice: "a" }, correct: true, confidence: 3, durationMs: 90_000, contentVersion: 1 }, t0);
    expect(m["componentes-velocidade"].state).toBe("practicing");
    expect(dashboard(db, t0).minutesToday).toBe(2);
    expect(dashboard(db, t0).week.at(-1)).toMatchObject({ label: "Hoje", studied: true });
  });

  it("concluir a lição cria cartões; revisões espaçadas + avaliação levam a dominado", () => {
    recordView(db, physics, null, t0);
    for (const e of physics.assessment) {
      recordAttempt(db, { exerciseId: e.id, conceptIds: e.conceptIds, context: "assessment", answer: {}, correct: true, confidence: 4, durationMs: 30_000, contentVersion: 1 }, t0);
    }
    expect(assessmentResult(db, physics)).toMatchObject({ total: physics.assessment.length, answered: physics.assessment.length, correct: physics.assessment.length });
    expect(Object.values(assessmentResult(db, physics).byConcept).every((c) => c.total > 0 && c.correct === c.total)).toBe(true);
    expect(Object.keys(assessmentLocks(db, physics, t0))).toHaveLength(physics.assessment.length);
    expect(assessmentLocks(db, physics, day(2))).toEqual({});
    expect(completeLesson(db, physics, t0)).toBe(physics.cards.length);
    expect(completeLesson(db, physics, t0)).toBe(0);
    expect(dueCards(db, t0)).toHaveLength(physics.cards.length);
    expect(dashboard(db, t0).due).toEqual({ total: physics.cards.length, physics: physics.cards.length, german: 0 });

    const ids = ["card-alcance-formula", "card-45-graus"];
    for (const id of ids) reviewCard(db, id, 3, 10_000, t0); // mesmo dia: não conta como espaçada
    expect(masteryStates(db)["alcance-lancamento"]).toBe("practicing");
    for (const id of ids) reviewCard(db, id, 3, 10_000, day(3));
    expect(masteryStates(db)["alcance-lancamento"]).toBe("practicing"); // dois cartões na mesma sessão = uma revisão espaçada
    reviewCard(db, "card-alcance-formula", 3, 10_000, day(10));
    expect(masteryStates(db)["alcance-lancamento"]).toBe("mastered");
    reviewCard(db, "card-45-graus", 1, 10_000, day(12)); // lapso
    expect(masteryStates(db)["alcance-lancamento"]).toBe("practicing");
    reviewCard(db, "card-45-graus", 3, 10_000, new Date(day(12).getTime() + 600_000)); // minutos depois: não recupera
    expect(masteryStates(db)["alcance-lancamento"]).toBe("practicing");
  });

  it("marcar palavra como aprendendo cria cartão; conhecida suspende", () => {
    setWordStatus(db, { lemma: "Buch", status: "learning", front: "das Buch", back: "livro", context: "Das Buch liegt auf dem Tisch." }, t0);
    expect(dueCards(db, t0).map((c) => c.cardId)).toEqual(["palavra-buch"]);
    setWordStatus(db, { lemma: "Buch", status: "known", front: "das Buch", back: "livro", context: "…" }, t0);
    expect(dueCards(db, t0)).toHaveLength(0);
  });

  it("retenção da semana usa as notas das revisões", () => {
    setWordStatus(db, { lemma: "Tisch", status: "learning", front: "der Tisch", back: "mesa", context: "Der Tisch ist klein." }, t0);
    reviewCard(db, "palavra-tisch", 3, 5_000, t0); // passo de aprendizagem: fora da taxa
    expect(dashboard(db, t0).retention.at(-1)).toMatchObject({ rate: null, n: 0 });
    reviewCard(db, "palavra-tisch", 3, 5_000, day(3));
    expect(dashboard(db, day(3)).retention.at(-1)).toMatchObject({ rate: 1, n: 1 });
  });
});
