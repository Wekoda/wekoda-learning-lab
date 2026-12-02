/**
 * Backups versionados e restauração testada (Fase 8.1, ADR-0021).
 *
 * Cada backup é uma pasta `auto-AAAA-MM-DD-HHmmss` em `<dados>/backups/` com:
 *   - knowledge.db e progress.db copiados pela API de backup do SQLite (cópia consistente mesmo com o app gravando);
 *   - config/: arquivos .env* do projeto (configuração local, nunca vão ao Git);
 *   - content/: cópia do conteúdo local (inclui edições ainda não commitadas);
 *   - MANIFEST.json: sha256 de cada arquivo, integridade, contagem de linhas por tabela, commit do código e o
 *     resultado do TESTE DE RESTAURAÇÃO (o backup é restaurado numa pasta temporária, migrado com o código do app e
 *     comparado). Backup sem restauração verificada fica marcado como `restoreTest.ok = false` e o comando falha.
 * Retenção (só pastas `auto-*`; backups manuais `pre-*` nunca são apagados): 7 diários, 4 semanais, 6 mensais.
 */
import { DatabaseSync, backup as sqliteBackup } from "node:sqlite";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, copyFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { migrate, type DbName } from "../db/migrate";

export const DBS: DbName[] = ["knowledge", "progress"];
export const RETENTION = { daily: 7, weekly: 4, monthly: 6 } as const;
const PREFIX = "auto-";

export type Manifest = {
  format: 1;
  createdAt: string;
  appCommit: string | null;
  node: string;
  dataDir: string;
  files: Record<string, { sha256: string; bytes: number }>;
  databases: Record<string, { integrity: string; counts: Record<string, number>; migrations: string[] }>;
  restoreTest: { ok: boolean; at: string; problems: string[] };
};

const pad = (n: number, w = 2) => String(n).padStart(w, "0");
/** Nome da pasta pela hora LOCAL (é o que o Paulo vê no Explorer). */
export function backupName(d: Date, prefix = PREFIX) {
  return `${prefix}${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

export function sha256(path: string) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
}

/** Integridade, contagem por tabela e migrações aplicadas de um banco (aberto só leitura). */
export function inspectDb(path: string) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const integrity = (db.prepare("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check;
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%_fts%' ORDER BY name").all() as { name: string }[]).map((r) => r.name);
    const counts = Object.fromEntries(tables.map((t) => [t, (db.prepare(`SELECT COUNT(*) n FROM "${t.replace(/"/g, '""')}"`).get() as { n: number }).n]));
    const migrations = tables.includes("_migration") ? (db.prepare("SELECT name FROM _migration ORDER BY name").all() as { name: string }[]).map((r) => r.name) : [];
    return { integrity, counts, migrations };
  } finally {
    db.close();
  }
}

function gitCommit(projectDir: string): string | null {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: projectDir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
  } catch {
    return null;
  }
}

/** `prefix`: "auto-" (entra na retenção) ou outro, como "pre-restore-" (nunca apagado). */
export type BackupOptions = { dataDir: string; projectDir: string; now?: Date; dest?: string; migrationsRoot?: string; prefix?: string };

/** Faz o backup, grava o manifesto e roda o teste de restauração. Devolve a pasta e o manifesto. */
export async function createBackup(o: BackupOptions): Promise<{ dir: string; manifest: Manifest }> {
  const now = o.now ?? new Date();
  const root = o.dest ?? join(o.dataDir, "backups");
  const dir = join(root, backupName(now, o.prefix));
  if (existsSync(dir)) throw new Error(`a pasta de backup já existe: ${dir}`);
  mkdirSync(dir, { recursive: true });

  for (const name of DBS) {
    const src = join(o.dataDir, `${name}.db`);
    if (!existsSync(src)) continue; // knowledge.db pode não existir num PC novo
    const db = new DatabaseSync(src, { readOnly: true });
    try {
      await sqliteBackup(db, join(dir, `${name}.db`));
    } finally {
      db.close();
    }
  }
  const cfg = readdirSync(o.projectDir).filter((f) => /^\.env(\..+)?$/.test(f) && f !== ".env.example");
  if (cfg.length) {
    mkdirSync(join(dir, "config"));
    for (const f of cfg) copyFileSync(join(o.projectDir, f), join(dir, "config", f));
  }
  if (existsSync(join(o.projectDir, "content"))) cpSync(join(o.projectDir, "content"), join(dir, "content"), { recursive: true });

  const files = Object.fromEntries(walk(dir).map((p) => [relative(dir, p).split("\\").join("/"), { sha256: sha256(p), bytes: statSync(p).size }]));
  const databases = Object.fromEntries(DBS.filter((n) => existsSync(join(dir, `${n}.db`))).map((n) => [n, inspectDb(join(dir, `${n}.db`))]));
  const manifest: Manifest = {
    format: 1, createdAt: now.toISOString(), appCommit: gitCommit(o.projectDir), node: process.version, dataDir: resolve(o.dataDir),
    files, databases, restoreTest: { ok: false, at: new Date().toISOString(), problems: ["ainda não testado"] },
  };
  writeFileSync(join(dir, "MANIFEST.json"), JSON.stringify(manifest, null, 2));
  manifest.restoreTest = testRestore(dir, o.migrationsRoot);
  writeFileSync(join(dir, "MANIFEST.json"), JSON.stringify(manifest, null, 2));
  if (!manifest.restoreTest.ok) {
    // backup reprovado sai da retenção (não pode ocupar o lugar de um bom) e fica para inspeção
    const failed = join(root, `failed-${dir.split(/[\\/]/).pop()}`);
    renameSync(dir, failed);
    return { dir: failed, manifest };
  }
  return { dir, manifest };
}

export function readManifest(dir: string): Manifest {
  return JSON.parse(readFileSync(join(dir, "MANIFEST.json"), "utf8")) as Manifest;
}

/** Confere sha256 de todos os arquivos do backup contra o manifesto. */
export function verifyFiles(dir: string, m = readManifest(dir)): string[] {
  const problems: string[] = [];
  for (const [rel, f] of Object.entries(m.files)) {
    const p = join(dir, rel);
    if (!existsSync(p)) problems.push(`falta ${rel}`);
    else if (sha256(p) !== f.sha256) problems.push(`sha256 diferente em ${rel}`);
  }
  return problems;
}

/**
 * Restaura o backup numa pasta temporária isolada, aplica as migrações do código atual (como o app faria ao abrir)
 * e confere: sha256, integridade e as contagens de linhas iguais às do manifesto. Nunca toca na pasta de dados real.
 */
export function testRestore(dir: string, migrationsRoot?: string): Manifest["restoreTest"] {
  const m = readManifest(dir);
  const problems = verifyFiles(dir, m);
  // pasta temporária ao lado dos backups (no disco de dados, não no C:)
  const tmp = mkdtempSync(join(dirname(dir), ".restore-test-"));
  try {
    for (const [name, info] of Object.entries(m.databases)) {
      copyFileSync(join(dir, `${name}.db`), join(tmp, `${name}.db`));
      const db = new DatabaseSync(join(tmp, `${name}.db`));
      try {
        migrate(db, name as DbName, migrationsRoot);
      } catch (e) {
        problems.push(`${name}: migração falhou ao restaurar (${(e as Error).message})`);
      } finally {
        db.close();
      }
      const got = inspectDb(join(tmp, `${name}.db`));
      if (got.integrity !== "ok") problems.push(`${name}: integrity_check = ${got.integrity}`);
      for (const [t, n] of Object.entries(info.counts)) {
        if (t === "_migration") continue; // o código atual pode aplicar migrações novas
        if (got.counts[t] !== n) problems.push(`${name}.${t}: ${got.counts[t] ?? "ausente"} linhas restauradas, ${n} no backup`);
      }
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  return { ok: problems.length === 0, at: new Date().toISOString(), problems };
}

/** Quais backups automáticos ficam: o mais recente de cada um dos últimos 7 dias, 4 semanas e 6 meses com backup. */
export function selectKeep(names: string[]): Set<string> {
  const auto = names.filter((n) => /^auto-\d{4}-\d{2}-\d{2}-\d{6}$/.test(n)).sort().reverse(); // mais recente primeiro
  const keep = new Set<string>();
  const bucket = (key: (n: string) => string, max: number) => {
    const seen = new Set<string>();
    for (const n of auto) {
      const k = key(n);
      if (seen.has(k)) continue;
      if (seen.size >= max) break;
      seen.add(k);
      keep.add(n);
    }
  };
  const day = (n: string) => n.slice(5, 15);
  const week = (n: string) => {
    const d = new Date(`${day(n)}T12:00:00Z`);
    const monday = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86_400_000);
    return monday.toISOString().slice(0, 10);
  };
  bucket(day, RETENTION.daily);
  bucket(week, RETENTION.weekly);
  bucket((n) => n.slice(5, 12), RETENTION.monthly);
  return keep;
}

/** Apaga backups automáticos fora da retenção (e reprovados além dos 5 mais recentes). Devolve os nomes apagados. */
export function prune(root: string): string[] {
  if (!existsSync(root)) return [];
  const names = readdirSync(root);
  const keep = selectKeep(names);
  const failed = names.filter((n) => n.startsWith("failed-")).sort().reverse().slice(5);
  const gone = [...names.filter((n) => n.startsWith(PREFIX) && !keep.has(n)), ...failed];
  for (const n of gone) rmSync(join(root, n), { recursive: true, force: true });
  return gone;
}

/** Copia a pasta do backup para um espelho (outro disco) e aplica a mesma retenção lá. */
export function mirror(dir: string, mirrorRoot: string): string {
  const target = join(mirrorRoot, dir.split(/[\\/]/).pop()!);
  mkdirSync(mirrorRoot, { recursive: true });
  cpSync(dir, target, { recursive: true });
  const problems = verifyFiles(target);
  if (problems.length) throw new Error(`espelho com problema: ${problems.join("; ")}`);
  prune(mirrorRoot);
  return target;
}

/**
 * Restauração real: só com o servidor parado. Primeiro copia os bancos do backup para `<nome>.db.restaurando`;
 * depois move os atuais para `<dados>/substituido-<data>` (não apaga) e troca. Se qualquer passo falhar (arquivo
 * travado no Windows, por exemplo), desfaz o que já tinha trocado: nunca deixa um banco novo com outro antigo.
 * As migrações do código atual são aplicadas na próxima abertura.
 */
export function restore(dir: string, dataDir: string, now = new Date()): { movedTo: string; restored: string[] } {
  const m = readManifest(dir);
  const problems = verifyFiles(dir, m);
  if (problems.length) throw new Error(`backup corrompido, nada foi restaurado: ${problems.join("; ")}`);
  const names = Object.keys(m.databases);
  const movedTo = join(dataDir, `substituido-${backupName(now).slice(PREFIX.length)}`);
  for (const name of names) copyFileSync(join(dir, `${name}.db`), join(dataDir, `${name}.db.restaurando`));
  mkdirSync(movedTo, { recursive: true });
  const done: [string, string][] = []; // [de, para], para desfazer
  try {
    for (const name of names) {
      for (const ext of ["", "-wal", "-shm"]) {
        const p = join(dataDir, `${name}.db${ext}`);
        if (existsSync(p)) { renameSync(p, join(movedTo, `${name}.db${ext}`)); done.push([p, join(movedTo, `${name}.db${ext}`)]); }
      }
    }
    for (const name of names) { renameSync(join(dataDir, `${name}.db.restaurando`), join(dataDir, `${name}.db`)); done.push([join(dataDir, `${name}.db.restaurando`), join(dataDir, `${name}.db`)]); }
  } catch (e) {
    for (const [from, to] of done.reverse()) { try { renameSync(to, from); } catch { /* segue desfazendo o resto */ } }
    for (const name of names) rmSync(join(dataDir, `${name}.db.restaurando`), { force: true });
    throw new Error(`restauração desfeita, nada mudou (${(e as Error).message}). O servidor ou outro programa está com o banco aberto?`);
  }
  return { movedTo, restored: names };
}
