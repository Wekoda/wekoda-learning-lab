/**
 * Persistência validada após reiniciar (condição do Paulo na ADR-0015): banco em ARQUIVO num diretório temporário.
 * Grava, fecha a conexão, reabre com o mesmo código de abertura/migração do app (openProgressDb) e confere tudo.
 * O mesmo cenário roda em dois processos separados em `npm run verify:persistence`.
 */
import { describe, expect, it } from "vitest";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { migrate } from "../src/db/migrate";
import { openProgressDb } from "../src/db/progress";
import { fixtureCatalog, verifyScenario, writeScenario } from "../scripts/verify-persistence";

describe("persistência em arquivo", () => {
  it("grava, fecha, reabre e encontra tudo: linhas, domínio, dimensões e chaves de idempotência", () => {
    const dir = mkdtempSync(join(tmpdir(), "wekoda-persist-test-"));
    const catalog = fixtureCatalog();
    const first = openProgressDb(dir);
    writeScenario(first, catalog);
    first.close();
    expect(existsSync(join(dir, "progress.db"))).toBe(true);

    const reopened = openProgressDb(dir); // mesmo código do app (getProgressDb usa openProgressDb)
    const checks = verifyScenario(reopened, catalog, migrate(reopened, "progress"));
    reopened.close();
    expect(checks.filter((c) => !c.ok)).toEqual([]);
    expect(checks.map((c) => c.name)).toEqual(expect.arrayContaining([
      "tentativas", "revisões", "conclusão da lição", "autoavaliação", "palavra marcada", "domínio recalculado", "jogo de artigos conta como memorização", "chaves de idempotência continuam valendo",
    ]));

    // terceira abertura: depois de conferir (e de repetir as chaves), nada mudou
    const third = openProgressDb(dir);
    expect(migrate(third, "progress")).toEqual([]);
    expect((third.prepare("SELECT COUNT(*) n FROM attempt").get() as { n: number }).n).toBe(6);
    third.close();
  });

  it("npm run verify:persistence passa em processos separados, numa pasta temporária", () => {
    const r = spawnSync(process.execPath, ["--import", "tsx", "scripts/verify-persistence.ts"], { encoding: "utf8", env: { ...process.env, WEKODA_DATA_DIR: "" } });
    expect(r.stderr).not.toContain("✗");
    expect(r.stdout).toContain("RESULTADO: 16 de 16 verificações ok.");
    expect(r.status).toBe(0);
  }, 60_000);
});
