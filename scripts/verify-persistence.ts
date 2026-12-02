/**
 * Verifica que o progresso sobrevive a reiniciar o app (condição do Paulo na ADR-0015).
 *
 * Uso: npm run verify:persistence            (cria uma pasta temporária, nunca usa WEKODA_DATA_DIR)
 *      npm run verify:persistence -- --keep  (mantém a pasta para inspeção)
 *
 * Como: um PROCESSO grava (tentativa com variante, conclusão da lição, revisões, autoavaliação, palavra) com chaves de
 * idempotência, mais uma jogada do jogo der/die/das, e fecha o banco; OUTRO processo reabre o mesmo arquivo com o mesmo código de abertura/migração do app
 * (openProgressDb) e confere tudo: linhas, domínio recalculado, dimensões (inclusive a jogada como memorização), chaves ainda válidas, migrações sem reaplicar
 * e integridade do SQLite. Usa o conteúdo de TESTE em tests/fixtures/content (lições publicadas de mentira).
 * Também é usado pelo teste Vitest tests/persistence.test.ts (funções writeScenario e verifyScenario).
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { loadCatalog, type Catalog } from "../src/content/load";
import { ARTICLE_CONCEPT, articleExerciseId } from "../src/content/lifecycle";
import { migrate } from "../src/db/migrate";
import {
  completeLesson, computeStoredVsFresh, conceptDimensions, idempotent, masteryStates, openProgressDb, recordAttempt, registerCatalog,
  reviewCard, saveReflection, setWordStatus,
} from "../src/db/progress";

export const FIXTURE_CONTENT = resolve(import.meta.dirname, "../tests/fixtures/content");

/** Chaves fixas: a segunda abertura confere que elas continuam valendo (repetir não grava). */
export const KEYS = {
  attempt: "00000000-0000-4000-8000-000000000001",
  finish: "00000000-0000-4000-8000-000000000002",
  review: "00000000-0000-4000-8000-000000000003",
  reflection: "00000000-0000-4000-8000-000000000004",
  word: "00000000-0000-4000-8000-000000000005",
} as const;

const T0 = new Date("2026-11-01T15:00:00Z");
const at = (days: number, hours = 0) => new Date(T0.getTime() + days * 86_400_000 + hours * 3_600_000);

export function fixtureCatalog(): Catalog {
  const { catalog, errors } = loadCatalog(FIXTURE_CONTENT);
  if (errors.length) throw new Error(`conteúdo de teste inválido: ${errors.join("; ")}`);
  return catalog;
}

/** Grava o cenário. Tudo com data fixa, para o domínio esperado não depender do relógio. */
export function writeScenario(db: DatabaseSync, catalog: Catalog) {
  registerCatalog(db, catalog, T0);
  const lesson = catalog.lessons.find((l) => l.id === "licao-teste")!;
  const ex = (id: string) => [...lesson.sections.flatMap((s) => s.quickCheck), ...lesson.practice, ...lesson.assessment].find((e) => e.id === id)!;
  const attempt = (id: string, variantId: string | null, context: "quick_check" | "practice" | "assessment") =>
    recordAttempt(db, { exerciseId: id, conceptIds: ex(id).conceptIds, context, answer: { value: "x" }, correct: true, confidence: 3, durationMs: 20_000, contentVersion: 1, variantId }, T0);
  idempotent(db, { key: KEYS.attempt, action: "submitAttempt", subject: "licao-teste/t-av-aberto" }, () => { attempt("t-av-aberto", "t-av-aberto-v2", "assessment"); return { ok: true }; }, T0);
  attempt("t-av-transfer", null, "assessment");
  attempt("t-av-sem-transfer", null, "assessment");
  attempt("t-qc", null, "quick_check");
  attempt("t-pr-transfer", null, "practice");
  // jogada do jogo der/die/das (lição alemã de teste): conta como memorização (decisão do Paulo, 2026-12-02)
  recordAttempt(db, { exerciseId: articleExerciseId("Tisch"), conceptIds: [ARTICLE_CONCEPT], context: "practice", answer: { article: "der" }, correct: true, confidence: null, durationMs: 1_500, contentVersion: 1 }, T0);
  idempotent(db, { key: KEYS.finish, action: "finishLesson", subject: "licao-teste" }, () => ({ added: completeLesson(db, lesson, T0) }), T0);
  for (const card of ["t-card-1", "t-card-3"]) {
    const first = () => reviewCard(db, card, 3, 5_000, at(0, 1));
    if (card === "t-card-1") idempotent(db, { key: KEYS.review, action: "rateCard", subject: card }, () => { first(); return { ok: true }; }, at(0, 1));
    else first();
    reviewCard(db, card, 3, 5_000, at(2));
    reviewCard(db, card, 3, 5_000, at(5));
  }
  idempotent(db, { key: KEYS.reflection, action: "addReflection", subject: "licao-teste" }, () => saveReflection(db, "licao-teste", "A distância é velocidade vezes tempo.", 3, at(5)), at(5));
  idempotent(db, { key: KEYS.word, action: "markWord", subject: "licao-teste-alemao/Buch" }, () => {
    setWordStatus(db, { lemma: "Buch", status: "learning", front: "___ Buch", back: "das Buch", context: "Das ist ein Buch.", conceptIds: ["genero-artigo-definido"] }, at(5));
    return null;
  }, at(5));
}

export type Check = { name: string; ok: boolean; detail: string };

/** Confere o cenário num banco reaberto. `appliedOnReopen` = o que migrate aplicou ao reabrir (deve ser nada). */
export function verifyScenario(db: DatabaseSync, catalog: Catalog, appliedOnReopen: string[]): Check[] {
  const n = (sql: string, ...p: string[]) => (db.prepare(sql).get(...p) as { n: number }).n;
  const checks: Check[] = [];
  const check = (name: string, ok: boolean, detail: string) => checks.push({ name, ok, detail });

  check("migrações idempotentes na reabertura", appliedOnReopen.length === 0, appliedOnReopen.length ? `reaplicou: ${appliedOnReopen.join(", ")}` : `nada reaplicado; ${n("SELECT COUNT(*) n FROM _migration")} migrações registradas`);
  check("integridade do SQLite", (db.prepare("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check === "ok", "PRAGMA integrity_check");
  check("tentativas", n("SELECT COUNT(*) n FROM attempt") === 6, `${n("SELECT COUNT(*) n FROM attempt")} de 6 (5 da lição + 1 jogada der/die/das)`);
  const v = db.prepare("SELECT variant_id FROM attempt WHERE exercise_id = 't-av-aberto'").get() as { variant_id: string | null } | undefined;
  check("variante da tentativa", v?.variant_id === "t-av-aberto-v2", `variant_id = ${v?.variant_id ?? "nenhum"}`);
  check("conclusão da lição", n("SELECT COUNT(*) n FROM lesson_progress WHERE lesson_id = 'licao-teste' AND status = 'completed'") === 1, "licao-teste concluída");
  check("cartões", n("SELECT COUNT(*) n FROM card") === 4, `${n("SELECT COUNT(*) n FROM card")} de 4 (3 da lição + 1 palavra)`);
  check("revisões", n("SELECT COUNT(*) n FROM review_log") === 6, `${n("SELECT COUNT(*) n FROM review_log")} de 6`);
  check("estado FSRS", n("SELECT COUNT(*) n FROM card_state WHERE card_id IN ('t-card-1','t-card-3') AND reps = 3") === 2, "t-card-1 e t-card-3 com 3 repetições");
  check("autoavaliação", n("SELECT COUNT(*) n FROM reflection") === 1, `${n("SELECT COUNT(*) n FROM reflection")} de 1`);
  const w = db.prepare("SELECT status FROM word_status WHERE lemma = 'Buch'").get() as { status: string } | undefined;
  check("palavra marcada", w?.status === "learning", `Buch: ${w?.status ?? "ausente"}`);

  // domínio gravado pelo processo 1, antes de qualquer recálculo
  const storedBefore = Object.fromEntries((db.prepare("SELECT concept_id, state FROM concept_mastery").all() as { concept_id: string; state: string }[]).map((r) => [r.concept_id, r.state]));
  registerCatalog(db, catalog, at(6)); // como o app faz na primeira requisição: recalcula o domínio em cache
  const states = masteryStates(db);
  check("domínio recalculado", states["conceito-teste"] === "mastered" && states["conceito-sem-transfer"] === "mastered",
    `conceito-teste: ${states["conceito-teste"]}; conceito-sem-transfer: ${states["conceito-sem-transfer"]}`);
  check("domínio gravado = domínio recalculado na reabertura", storedBefore["conceito-teste"] === states["conceito-teste"] && storedBefore["conceito-sem-transfer"] === states["conceito-sem-transfer"],
    `antes de recalcular: conceito-teste ${storedBefore["conceito-teste"]}, conceito-sem-transfer ${storedBefore["conceito-sem-transfer"]}`);
  const drift = computeStoredVsFresh(db, ["conceito-teste", "conceito-sem-transfer"]);
  check("cache de domínio = cálculo a partir da evidência", drift.length === 0, drift.length ? drift.join("; ") : "concept_mastery confere com attempt + review_log");
  const dm = conceptDimensions(db, ["conceito-teste"])["conceito-teste"];
  check("dimensões", dm.memorization.n === 1 && dm.comprehension.n === 2 && dm.application.correct === 2,
    `memorização ${dm.memorization.correct}/${dm.memorization.n}, compreensão ${dm.comprehension.correct}/${dm.comprehension.n}, aplicação ${dm.application.correct}/${dm.application.n}`);
  const art = conceptDimensions(db, [ARTICLE_CONCEPT])[ARTICLE_CONCEPT];
  check("jogo de artigos conta como memorização", art.memorization.items?.n === 1 && art.memorization.items.correct === 1 && art.comprehension.n === 0,
    `${ARTICLE_CONCEPT}: itens de memorização ${art.memorization.items?.correct ?? 0}/${art.memorization.items?.n ?? 0}, compreensão ${art.comprehension.n} itens`);

  const before = n("SELECT COUNT(*) n FROM attempt") + n("SELECT COUNT(*) n FROM review_log") + n("SELECT COUNT(*) n FROM reflection") + n("SELECT COUNT(*) n FROM card");
  const replays = [
    idempotent(db, { key: KEYS.attempt, action: "submitAttempt", subject: "licao-teste/t-av-aberto" }, () => { throw new Error("gravou de novo"); }),
    idempotent(db, { key: KEYS.finish, action: "finishLesson", subject: "licao-teste" }, () => { throw new Error("gravou de novo"); }),
    idempotent(db, { key: KEYS.review, action: "rateCard", subject: "t-card-1" }, () => { throw new Error("gravou de novo"); }),
    idempotent(db, { key: KEYS.reflection, action: "addReflection", subject: "licao-teste" }, () => { throw new Error("gravou de novo"); }),
    idempotent(db, { key: KEYS.word, action: "markWord", subject: "licao-teste-alemao/Buch" }, () => { throw new Error("gravou de novo"); }),
  ];
  const after = n("SELECT COUNT(*) n FROM attempt") + n("SELECT COUNT(*) n FROM review_log") + n("SELECT COUNT(*) n FROM reflection") + n("SELECT COUNT(*) n FROM card");
  check("chaves de idempotência continuam valendo", replays.every((r) => r.replayed) && before === after,
    `${replays.filter((r) => r.replayed).length} de ${replays.length} chaves devolveram o resultado guardado; nada gravado de novo`);
  return checks;
}

function phase(name: "write" | "verify", dir: string) {
  const catalog = fixtureCatalog();
  if (name === "write") {
    const db = openProgressDb(dir);
    writeScenario(db, catalog);
    db.close();
    return;
  }
  // reabre com o mesmo código do app; mede o que migrate aplicaria ainda (deve ser nada)
  const db = openProgressDb(dir);
  const applied = migrate(db, "progress");
  const checks = verifyScenario(db, catalog, applied);
  db.close();
  console.log(JSON.stringify(checks));
}

function main() {
  const keep = process.argv.includes("--keep");
  const dir = mkdtempSync(join(tmpdir(), "wekoda-persistencia-"));
  if (process.env.WEKODA_DATA_DIR && resolve(process.env.WEKODA_DATA_DIR) === resolve(dir)) throw new Error("pasta temporária coincide com WEKODA_DATA_DIR");
  console.log(`Verificação de persistência (pasta temporária: ${dir})`);
  // cada fase num processo novo do Node: nada fica em memória entre gravar e conferir, como ao reiniciar o app
  const run = (p: string) => spawnSync(process.execPath, [...process.execArgv, import.meta.filename, `--phase=${p}`, dir], { encoding: "utf8", env: { ...process.env, WEKODA_DATA_DIR: dir } });
  const w = run("write");
  if (w.status !== 0) {
    console.error(`✗ gravação falhou:\n${w.stderr}`);
    process.exit(1);
  }
  console.log("1. Processo 1: gravou tentativas (uma com variante), jogada der/die/das, conclusão, 6 revisões, autoavaliação e palavra; fechou o banco.");
  const v = run("verify");
  const line = v.stdout.trim().split("\n").at(-1) ?? "";
  if (v.status !== 0 || !line.startsWith("[")) {
    console.error(`✗ conferência falhou:\n${v.stderr}`);
    process.exit(1);
  }
  const checks = JSON.parse(line) as Check[];
  console.log("2. Processo 2: reabriu o mesmo arquivo com openProgressDb e conferiu:");
  for (const c of checks) console.log(`   ${c.ok ? "✓" : "✗"} ${c.name}: ${c.detail}`);
  if (!keep) rmSync(dir, { recursive: true, force: true });
  else console.log(`Pasta mantida: ${dir}`);
  const bad = checks.filter((c) => !c.ok).length;
  console.log(bad ? `RESULTADO: ${bad} de ${checks.length} verificações falharam.` : `RESULTADO: ${checks.length} de ${checks.length} verificações ok.`);
  process.exit(bad ? 1 : 0);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const p = process.argv.find((a) => a.startsWith("--phase="))?.slice("--phase=".length);
  if (p === "write" || p === "verify") phase(p, process.argv[process.argv.length - 1]);
  else main();
}
