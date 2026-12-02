/**
 * Backups do Wekoda (ADR-0021). Usa WEKODA_DATA_DIR (padrão ./data).
 *
 *   npm run backup [-- --data <pasta>]      faz backup + teste de restauração + retenção (+ espelho se WEKODA_BACKUP_MIRROR)
 *   npm run backup -- list                  lista os backups e o resultado do teste de restauração
 *   npm run backup -- test <pasta>          repete o teste de restauração de um backup (pasta temporária)
 *   npm run backup -- restore <pasta> --confirm   restauração real (servidor parado; bancos atuais vão para substituido-*)
 *
 * Saída e código de retorno pensados para o backup do dia do start-wekoda.mjs: 0 = ok; 1 = falha (o log fica em <dados>/logs).
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { createBackup, mirror, prune, readManifest, restore, testRestore } from "../src/ops/backup";

// --data <pasta> (usado pelo start-wekoda.mjs, que não define variáveis de ambiente) tem precedência sobre WEKODA_DATA_DIR
const argv = process.argv.slice(2);
const di = argv.indexOf("--data");
const dataArg = di >= 0 ? argv.splice(di, 2)[1] : undefined;
const dataDir = resolve(dataArg ?? process.env.WEKODA_DATA_DIR ?? "./data");
process.env.WEKODA_DATA_DIR = dataDir;
const projectDir = resolve(import.meta.dirname, "..");
const root = join(dataDir, "backups");
const [cmd = "create", arg, flag] = argv;

function log(msg: string) {
  const line = `${new Date().toISOString()} ${msg}`;
  console.log(msg);
  try {
    mkdirSync(join(dataDir, "logs"), { recursive: true });
    appendFileSync(join(dataDir, "logs", "backup.log"), line + "\n");
  } catch { /* log em arquivo é conveniência */ }
}

async function serverUp(): Promise<boolean> {
  try {
    const r = await fetch(`http://127.0.0.1:${process.env.PORT ?? 3000}/api/health`, { signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch {
    return false;
  }
}

async function main() {
  if (cmd === "create") {
    const { dir, manifest } = await createBackup({ dataDir, projectDir });
    const rows = Object.entries(manifest.databases).map(([n, d]) => `${n}: ${d.integrity}, ${Object.entries(d.counts).filter(([t]) => ["attempt", "review_log", "card", "card_state", "source", "segment"].includes(t)).map(([t, c]) => `${t}=${c}`).join(" ")}`);
    log(`backup ${dir}\n  ${rows.join("\n  ")}\n  restauração testada: ${manifest.restoreTest.ok ? "ok" : "FALHOU: " + manifest.restoreTest.problems.join("; ")}`);
    if (!manifest.restoreTest.ok) process.exit(1); // createBackup já moveu para failed-*; a retenção não roda
    const gone = prune(root);
    if (gone.length) log(`retenção: removidos ${gone.join(", ")}`);
    if (process.env.WEKODA_BACKUP_MIRROR) log(`espelho: ${mirror(dir, process.env.WEKODA_BACKUP_MIRROR)}`);
    return;
  }
  if (cmd === "list") {
    if (!existsSync(root)) return console.log("nenhum backup");
    for (const n of readdirSync(root).sort()) {
      const p = join(root, n);
      if (!existsSync(join(p, "MANIFEST.json"))) { console.log(`${n}  (manual, sem manifesto)`); continue; }
      const m = readManifest(p);
      console.log(`${n}  commit ${m.appCommit ?? "?"}  restauração ${m.restoreTest.ok ? "ok" : "FALHOU"} em ${m.restoreTest.at}`);
    }
    return;
  }
  if (cmd === "test") {
    if (!arg) throw new Error("informe a pasta do backup");
    const r = testRestore(resolve(arg));
    log(`teste de restauração ${arg}: ${r.ok ? "ok" : "FALHOU: " + r.problems.join("; ")}`);
    if (!r.ok) process.exit(1);
    return;
  }
  if (cmd === "restore") {
    if (!arg || flag !== "--confirm") throw new Error("uso: restore <pasta> --confirm (pare o servidor antes)");
    if (await serverUp()) throw new Error("o servidor está no ar em 127.0.0.1: pare a tarefa Wekoda antes de restaurar");
    const pre = testRestore(resolve(arg));
    if (!pre.ok) throw new Error(`o backup não passou no teste de restauração: ${pre.problems.join("; ")}`);
    // o estado atual também vira backup (fora da retenção); se nem isso der (banco corrompido), os arquivos atuais
    // ainda são movidos intactos para substituido-* pela restauração
    let safety = "não foi possível (os arquivos atuais vão intactos para substituido-*)";
    try { safety = (await createBackup({ dataDir, projectDir, prefix: "pre-restore-" })).dir; } catch (e) { log(`backup de segurança falhou: ${(e as Error).message}`); }
    const r = restore(resolve(arg), dataDir);
    log(`restaurado ${r.restored.join(", ")} de ${arg}; bancos anteriores em ${r.movedTo}; backup de segurança: ${safety}`);
    return;
  }
  throw new Error(`comando desconhecido: ${cmd}`);
}

main().catch((e) => {
  log(`ERRO: ${(e as Error).message}`);
  process.exit(1);
});
