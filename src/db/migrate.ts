/**
 * Aplica as migrações SQL de db/migrations/<banco>/ em ordem, uma única vez cada.
 * Usa node:sqlite (embutido no Node; ver ADR-0003 em docs/DECISIONS.md).
 *
 * Uso: npx tsx src/db/migrate.ts            (aplica em WEKODA_DATA_DIR)
 */
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

export type DbName = "progress" | "knowledge";

// No app (empacotado pelo Next) import.meta.dirname não existe; lá o processo roda na raiz do projeto.
const MIGRATIONS_ROOT = import.meta.dirname
  ? resolve(import.meta.dirname, "../../db/migrations")
  : join(/*turbopackIgnore: true*/ process.cwd(), "db", "migrations");

export function migrate(db: DatabaseSync, name: DbName, root = MIGRATIONS_ROOT): string[] {
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(
    "CREATE TABLE IF NOT EXISTS _migration (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))",
  );
  const done = new Set(
    (db.prepare("SELECT name FROM _migration").all() as { name: string }[]).map((r) => r.name),
  );
  const dir = join(root, name);
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  const applied: string[] = [];
  for (const f of files) {
    if (done.has(f)) continue;
    const sql = readFileSync(join(dir, f), "utf8");
    db.exec("BEGIN");
    try {
      db.exec(sql);
      db.prepare("INSERT INTO _migration(name) VALUES (?)").run(f);
      db.exec("COMMIT");
      applied.push(f);
    } catch (e) {
      db.exec("ROLLBACK");
      throw new Error(`migração ${name}/${f} falhou: ${(e as Error).message}`);
    }
  }
  return applied;
}

export function openDb(name: DbName, dataDir = process.env.WEKODA_DATA_DIR ?? "./data"): DatabaseSync {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(join(dataDir, `${name}.db`));
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA busy_timeout = 5000;"); // dois processos (app + script) não falham na hora por banco ocupado
  return db;
}

if (import.meta.filename && process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  for (const name of ["knowledge", "progress"] as const) {
    const db = openDb(name);
    const applied = migrate(db, name);
    console.log(`${name}: ${applied.length ? applied.join(", ") : "nada a aplicar"}`);
    db.close();
  }
}
