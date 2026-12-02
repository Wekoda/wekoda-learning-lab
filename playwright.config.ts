import { defineConfig, devices } from "@playwright/test";

/**
 * Testes de ponta a ponta: sobem o app de produção com um banco novo em .e2e-data/ (fora do Git).
 * No PC: `npx playwright install chromium` uma vez, depois `npm run test:e2e`.
 *
 * Conteúdo: o app lê uma CÓPIA de teste de content/ gerada por e2e/prepare-content.ts em .e2e-data/content
 * (via WEKODA_CONTENT_DIR), com uma lista fixa de lições marcadas como publicadas (as demais em revisão), porque só lição publicada
 * grava progresso. Ver o cabeçalho daquele arquivo.
 *
 * Dois servidores do mesmo build (iniciados em sequência pelo Playwright):
 * - 3210: uso normal (WEKODA_DEV_MODE vazio, mesmo que esteja definido no terminal);
 * - 3211: WEKODA_DEV_MODE=1 (modo prévia), com banco próprio em .e2e-data/dev para provar que nada é gravado.
 */
const PORT = 3210;
const DEV_PORT = 3211;
const content = ".e2e-data/content";
export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: "off" },
  // PLAYWRIGHT_CHANNEL (opcional, ex.: "msedge"): usa um navegador já instalado em vez do Chromium baixado pelo
  // Playwright. No PC do Paulo o download do Chromium falha (sem rota IPv6; o downloader tenta IPv6 primeiro e aborta
  // antes de cair para IPv4 no Node 26), então lá roda `$env:PLAYWRIGHT_CHANNEL="msedge"`. Sem a variável, nada muda.
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}) } }],
  webServer: [
    {
      command: `node -e "require('fs').rmSync('.e2e-data',{recursive:true,force:true})" && tsx e2e/prepare-content.ts ${content} && next build && next start --hostname 127.0.0.1 --port ${PORT}`,
      url: `http://127.0.0.1:${PORT}`,
      timeout: 240_000,
      reuseExistingServer: false,
      env: { WEKODA_DATA_DIR: ".e2e-data", WEKODA_CONTENT_DIR: content, WEKODA_DEV_MODE: "" },
    },
    {
      command: `next start --hostname 127.0.0.1 --port ${DEV_PORT}`,
      url: `http://127.0.0.1:${DEV_PORT}`,
      timeout: 60_000,
      reuseExistingServer: false,
      env: { WEKODA_DATA_DIR: ".e2e-data/dev", WEKODA_CONTENT_DIR: content, WEKODA_DEV_MODE: "1" },
    },
  ],
});
