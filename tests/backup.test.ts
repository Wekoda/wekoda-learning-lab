/** Fase 8.1: backup versionado, teste de restauração, retenção e restauração real (src/ops/backup.ts, ADR-0021). */
import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openDb, migrate } from "../src/db/migrate";
import { backupName, createBackup, prune, readManifest, restore, selectKeep, testRestore } from "../src/ops/backup";

let root: string, data: string, project: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "wekoda-bk-test-"));
  data = join(root, "data"); project = join(root, "proj");
  mkdirSync(join(project, "content", "physics"), { recursive: true });
  writeFileSync(join(project, "content", "physics", "x.json"), "{}");
  writeFileSync(join(project, ".env.local"), "WEKODA_DATA_DIR=D:\\WekodaData\n");
  writeFileSync(join(project, ".env.example"), "nao copiar\n");
  for (const n of ["progress", "knowledge"] as const) { const db = openDb(n, data); migrate(db, n); db.close(); }
  const db = openDb("progress", data);
  for (let k = 0; k < 5; k++) {
    db.prepare("INSERT INTO attempt(exercise_id, concept_ids, context, answer, correct, content_version, attempted_at) VALUES (?,?,?,?,?,?,?)")
      .run(`ex-${k}`, "[]", "practice", "{}", 1, 1, "2026-12-01T10:00:00Z");
  }
  db.close(); // o WAL fica pendente: o backup precisa pegar o que está nele
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("createBackup", () => {
  it("copia bancos (com o WAL), configuração e conteúdo, e o teste de restauração passa", async () => {
    const live = openDb("progress", data); // app aberto gravando ao mesmo tempo
    live.prepare("INSERT INTO attempt(exercise_id, concept_ids, context, answer, correct, content_version, attempted_at) VALUES ('ex-9','[]','practice','{}',0,1,'2026-12-01T11:00:00Z')").run();
    const { dir, manifest } = await createBackup({ dataDir: data, projectDir: project, now: new Date(2026, 11, 2, 3, 0, 0) });
    live.close();
    expect(dir.endsWith("auto-2026-12-02-030000")).toBe(true);
    expect(manifest.databases.progress.counts.attempt).toBe(6);
    expect(manifest.databases.progress.integrity).toBe("ok");
    expect(manifest.restoreTest).toMatchObject({ ok: true, problems: [] });
    expect(Object.keys(manifest.files).sort()).toEqual(["config/.env.local", "content/physics/x.json", "knowledge.db", "progress.db"]);
  });

  it("detecta backup adulterado", async () => {
    const { dir } = await createBackup({ dataDir: data, projectDir: project });
    writeFileSync(join(dir, "content", "physics", "x.json"), "{\"mudou\":1}");
    const r = testRestore(dir);
    expect(r.ok).toBe(false);
    expect(r.problems.join()).toContain("sha256 diferente em content/physics/x.json");
  });
});

describe("backup reprovado", () => {
  it("vai para failed-*, fora da retenção, e o comando sabe que falhou", async () => {
    const bad = join(root, "migr");
    mkdirSync(join(bad, "progress"), { recursive: true }); mkdirSync(join(bad, "knowledge"));
    writeFileSync(join(bad, "progress", "9999_quebrada.sql"), "ISTO NAO E SQL;");
    const { dir, manifest } = await createBackup({ dataDir: data, projectDir: project, migrationsRoot: bad, now: new Date(2026, 11, 2, 3, 0, 0) });
    expect(manifest.restoreTest.ok).toBe(false);
    expect(manifest.restoreTest.problems.join()).toContain("migração falhou");
    expect(dir.endsWith("failed-auto-2026-12-02-030000")).toBe(true);
    expect(selectKeep(readdirSync(join(data, "backups"))).size).toBe(0);
  });
  it("prune guarda só os 5 reprovados mais recentes", () => {
    const dir = join(root, "bk2");
    for (let k = 1; k <= 7; k++) mkdirSync(join(dir, `failed-auto-2026-12-0${k}-030000`), { recursive: true });
    expect(prune(dir).sort()).toEqual(["failed-auto-2026-12-01-030000", "failed-auto-2026-12-02-030000"]);
  });
  it("backup de segurança com outro prefixo nunca entra na retenção", async () => {
    const { dir } = await createBackup({ dataDir: data, projectDir: project, prefix: "pre-restore-" });
    expect(dir).toContain("pre-restore-");
    expect(prune(join(data, "backups"))).toEqual([]);
  });
});

describe("restore", () => {
  it("troca os bancos, guarda os antigos e preserva o progresso do backup", async () => {
    const { dir } = await createBackup({ dataDir: data, projectDir: project, now: new Date(2026, 11, 2, 3, 0, 0) });
    const db = openDb("progress", data);
    db.exec("DELETE FROM attempt"); // perda acidental depois do backup
    db.close();
    const r = restore(dir, data, new Date(2026, 11, 2, 9, 0, 0));
    expect(existsSync(join(r.movedTo, "progress.db"))).toBe(true);
    expect(readdirSync(data).some((f) => f.endsWith(".restaurando"))).toBe(false);
    const back = new DatabaseSync(join(data, "progress.db"), { readOnly: true });
    expect((back.prepare("SELECT COUNT(*) n FROM attempt").get() as { n: number }).n).toBe(5);
    back.close();
    expect(readManifest(dir).restoreTest.ok).toBe(true);
  });
  it("recusa backup corrompido sem mexer nos dados", async () => {
    const { dir } = await createBackup({ dataDir: data, projectDir: project });
    writeFileSync(join(dir, "progress.db"), "lixo");
    const before = readFileSync(join(data, "progress.db"));
    expect(() => restore(dir, data)).toThrow(/corrompido/);
    expect(readFileSync(join(data, "progress.db")).equals(before)).toBe(true);
  });
});

describe("retenção", () => {
  const names = (days: number) => Array.from({ length: days }, (_, k) => backupName(new Date(2026, 0, 1 + k, 3, 0, 0)));
  it("7 diários, 4 semanais e 6 mensais; manuais nunca entram na conta", () => {
    const all = [...names(400), "pre-fase7b", "2026-12-02-pre-fase7b"];
    const keep = selectKeep(all);
    expect(keep.size).toBeLessThanOrEqual(17);
    const last = all.filter((n) => n.startsWith("auto-")).sort().slice(-7);
    for (const n of last) expect(keep.has(n)).toBe(true);
    const months = new Set([...keep].map((n) => n.slice(5, 12)));
    expect(months.size).toBe(6);
  });
  it("vários backups no mesmo dia: fica o mais recente", () => {
    const keep = selectKeep(["auto-2026-12-02-030000", "auto-2026-12-02-150000"]);
    expect([...keep]).toEqual(["auto-2026-12-02-150000"]);
  });
  it("prune apaga só auto-* fora da retenção", () => {
    const dir = join(root, "bk");
    for (const n of [...names(20), "pre-x"]) mkdirSync(join(dir, n), { recursive: true });
    const gone = prune(dir);
    expect(gone.length).toBeGreaterThan(0);
    expect(readdirSync(dir)).toContain("pre-x");
    expect(gone).not.toContain("pre-x");
  });
});
