/**
 * Inicia o servidor do Wekoda (build de produção) em 127.0.0.1:3000, com log diário. Chamado pela tarefa agendada
 * "Wekoda - Servidor" (ao fazer logon), via `conhost.exe --headless node.exe` para não abrir janela.
 * Substitui o start-wekoda.ps1: a tarefa com `powershell -ExecutionPolicy Bypass -WindowStyle Hidden` era desativada
 * pelo Windows/antivírus minutos depois de registrada (ver docs/OPERATIONS.md e ADR-0020).
 *
 * Seguro para rodar de novo: se o app já responde em /api/health, sai sem fazer nada.
 * Se o processo cair, sobe de novo até 5 vezes (espera crescente).
 *   node scripts/windows/start-wekoda.mjs [--data D:\WekodaData] [--port 3000]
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

if (await healthy()) { log("já está no ar; nada a fazer"); process.exit(0); }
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
    log(`processo ${child.pid} terminou com código ${await exited}`);
  } else {
    log("não respondeu em 60 s");
    if (child.exitCode === null) child.kill();
    await exited;
  }
  await sleep(Math.min(60, 5 * attempt) * 1000);
}
log("ERRO: desisti depois de 5 tentativas");
process.exit(1);
