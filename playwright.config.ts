import { defineConfig, devices } from "@playwright/test";

/**
 * Testes de ponta a ponta: sobem o app de produção com um banco novo em .e2e-data/ (fora do Git).
 * No PC: `npx playwright install chromium` uma vez, depois `npm run test:e2e`.
 */
const PORT = 3210;
export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: "off" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `node -e "require('fs').rmSync('.e2e-data',{recursive:true,force:true})" && next build && next start --hostname 127.0.0.1 --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}`,
    timeout: 240_000,
    reuseExistingServer: false,
    env: { WEKODA_DATA_DIR: ".e2e-data" },
  },
});
