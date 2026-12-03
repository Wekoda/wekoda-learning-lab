/**
 * Fase 8.2: uso pelo iPhone (ADR-0022). No Chromium com tela de celular; no CI também no WebKit (perfil iPhone 13).
 * O acesso real pelo Tailscale é conferido no PC e no iPhone do Paulo (VALIDATION.md); aqui fica o portão e o layout.
 */
import { expect, test } from "@playwright/test";
import { request as httpRequest } from "node:http";

const REMOTE = "wekoda-pc.tail0000.ts.net";
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

function get(path: string, headers: Record<string, string>) {
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const r = httpRequest({ host: "127.0.0.1", port: 3210, path, headers }, (res) => {
      let body = ""; res.on("data", (c) => (body += c)); res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
    });
    r.on("error", reject); r.end();
  });
}

test("acesso pelo nome do Tailscale: só o usuário autorizado; sem identidade, 403", async () => {
  expect((await get("/hoje", { Host: REMOTE })).status).toBe(403);
  expect((await get("/hoje", { Host: REMOTE, "Tailscale-User-Login": "intruso@example.com" })).status).toBe(403);
  const ok = await get("/hoje", { Host: REMOTE, "Tailscale-User-Login": "aluno@example.com" });
  expect(ok.status).toBe(200);
  expect(ok.body).toContain("Sessão de hoje");
  expect((await get("/api/health", { Host: REMOTE, "Tailscale-User-Login": "aluno@example.com" })).status).toBe(200);
  // pelo túnel com Host local (curl --connect-to): continua exigindo o usuário
  expect((await get("/hoje", { Host: "localhost", "X-Forwarded-For": "100.64.0.9" })).status).toBe(403);
});

test("Tela de Início: manifesto, ícone do iPhone e modo tela cheia", async ({ page, request }) => {
  await page.goto("/hoje");
  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(manifestHref).toBeTruthy();
  const m = await (await request.get(manifestHref!)).json();
  expect(m).toMatchObject({ short_name: "Wekoda", display: "standalone", start_url: "/hoje" });
  for (const icon of m.icons as { src: string }[]) {
    const r = await request.get(icon.src);
    expect(r.status(), icon.src).toBe(200);
    expect(r.headers()["content-type"]).toContain("image/png");
  }
  const apple = await page.locator('link[rel="apple-touch-icon"]').getAttribute("href");
  expect((await request.get(apple!)).status()).toBe(200);
  await expect(page.locator('meta[name="mobile-web-app-capable"], meta[name="apple-mobile-web-app-capable"]').first()).toHaveAttribute("content", "yes");
});

test("celular: Hoje, lição e revisões sem rolagem horizontal, navegação de baixo alcançável", async ({ page }) => {
  for (const path of ["/hoje", "/licao/queda-livre", "/revisoes", "/"]) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
  await page.goto("/hoje");
  const nav = page.getByRole("navigation", { name: "Principal" });
  await expect(nav).toBeVisible();
  const box = await nav.boundingBox();
  expect(box!.y + box!.height).toBeLessThanOrEqual(844 + 1); // fixa embaixo, dentro da tela
  await page.getByRole("navigation", { name: "Tempo disponível" }).getByRole("link", { name: "30 min" }).tap();
  await expect(page).toHaveURL(/tempo=30/);
});
