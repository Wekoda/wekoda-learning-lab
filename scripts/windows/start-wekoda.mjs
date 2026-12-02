/**
 * Inicia o servidor do Wekoda (build de produção) em 127.0.0.1:3000, com log diário, e faz o backup do dia.
 * Chamado pelo atalho "Wekoda" da pasta Inicializar do Windows (scripts/windows/install-startup.ps1), via
 * `conhost.exe --headless node.exe` para não abrir janela. Ver docs/OPERATIONS.md e ADR-0020/0021.
 *
 * Backup: 10 min depois de subir e depois a cada hora, se ainda não existe um `auto-<hoje>` em <dados>\backups,
 * roda `scripts/backup.ts create` (mesmo que `npm run backup`). Assim o PC ligado por dias também tem um por dia.
 *
 * Seguro para rodar de novo: se o app já responde em /api/health, só confere o backup do dia e sai.
 * Se o processo cair, sobe de novo até 5 vezes (espera crescente).
 *   node scripts/windows/start-wekoda.mjs [--data D:\WekodaData] [--port 3000] [--sem-backup]
 */
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, statSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const project = resolve(import.meta.dirname, "..", "..");
const dataDir = arg("--data", process.env.WEKODA_DATA_DIR || "D:\\WekodaData");
const port = Number(arg("--port", "3000"));
const logDir = join(dataDir, "logs");
mkdirSync(logDir, { recursive: true });
const day = () => new Date().toLocaleDateString("sv-SE"); // AAAA-MM-DD na hora local
const logFile = () => join(logDir, `server-${day()}.log`);
const log = (m) => appendFileSync(logFile(), `${new Date().toISOString()} [start] ${m}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function healthy() {
  try { return (await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(3000) })).ok; } catch { return false; }
}

// logs com mais de 14 dias saem
for (const f of readdirSync(logDir)) {
  if (/^server-.*\.log$/.test(f) && Date.now() - statSync(join(logDir, f)).mtimeMs > 14 * 86_400_000) rmSync(join(logDir, f), { force: true });
}

// ---- backup do dia ----
const backupsDir = join(dataDir, "backups");
const today = () => day(); // mesmo formato de backupName (hora local)
const hasTodayBackup = () => existsSync(backupsDir) && readdirSync(backupsDir).some((n) => n.startsWith(`auto-${today()}-`));
let backupRunning = false;
async function dailyBackup() {
  if (process.argv.includes("--sem-backup") || backupRunning) return;
  if (hasTodayBackup()) { log(`backup do dia: já existe auto-${today()}, nada a fazer`); return; }
  backupRunning = true;
  log("backup do dia: iniciando (scripts/backup.ts create)");
  const tsx = join(project, "node_modules", "tsx", "dist", "cli.mjs");
  const code = await new Promise((r) => {
    const b = spawn(process.execPath, [tsx, join(project, "scripts", "backup.ts"), "create", "--data", dataDir], {
      cwd: project, windowsHide: true, stdio: "ignore", env: { ...process.env, WEKODA_DATA_DIR: dataDir },
    });
    b.on("error", (e) => { log(`backup do dia: não iniciou: ${e.message}`); r(-1); });
    b.on("exit", (c) => r(c));
  });
  log(`backup do dia: ${code === 0 ? "ok" : `FALHOU (código ${code}); detalhes em logs\\backup.log`}`);
  backupRunning = false;
}
const BACKUP_FIRST_MS = 10 * 60_000, BACKUP_EVERY_MS = 60 * 60_000;
let backupTimer = null;
function scheduleBackups() {
  if (backupTimer) return;
  backupTimer = setTimeout(function tick() { dailyBackup().finally(() => { backupTimer = setTimeout(tick, BACKUP_EVERY_MS); }); }, BACKUP_FIRST_MS);
}

if (await healthy()) {
  log("já está no ar; só confiro o backup do dia");
  await dailyBackup();
  process.exit(0);
}
if (!existsSync(join(project, ".next", "BUILD_ID"))) { log("ERRO: falta o build (.next). Rode 'npm run build' no projeto."); process.exit(1); }
const next = join(project, "node_modules", "next", "dist", "bin", "next");

for (let attempt = 1; attempt <= 5; attempt++) {
  log(`subindo (tentativa ${attempt}): ${process.execPath} next start em 127.0.0.1:${port}, dados em ${dataDir}`);
  const child = spawn(process.execPath, [next, "start", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: project, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, WEKODA_DATA_DIR: dataDir, NODE_ENV: "production" },
  });
  const pipe = (s) => s.on("data", (b) => appendFileSync(logFile(), b));
  pipe(child.stdout); pipe(child.stderr);
  const exited = new Promise((r) => child.on("exit", (code) => r(code)));
  let up = false;
  for (let i = 0; i < 30 && child.exitCode === null; i++) { if ((up = await healthy())) break; await sleep(2000); }
  if (up) {
    log(`no ar (PID ${child.pid})`);
    scheduleBackups();
    log(`processo ${child.pid} terminou com código ${await exited}`);
  } else {
    log("não respondeu em 60 s");
    if (child.exitCode === null) child.kill();
    await exited;
  }
  await sleep(Math.min(60, 5 * attempt) * 1000);
}
log("ERRO: desisti depois de 5 tentativas");
if (backupTimer) clearTimeout(backupTimer);
process.exit(1);
