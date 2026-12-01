import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// Os testes compartilham um banco novo e rodam em ordem: cada um continua o progresso do anterior.
test.describe.configure({ mode: "serial" });

async function axe(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"]).analyze();
  return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`);
}
async function overflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}
const ex = (page: Page, id: string) => page.locator(`#ex-${id}`);
async function answerChoice(page: Page, id: string, option: string, conf = "Certeza") {
  const f = ex(page, id);
  await f.locator(`input[value="${option}"]`).check();
  await f.getByRole("button", { name: conf, exact: true }).click();
  await f.getByRole("button", { name: "Conferir resposta" }).click();
  await expect(f.locator(".feedback")).toBeVisible();
}
async function answerValue(page: Page, id: string, value: string, conf = "Bastante") {
  const f = ex(page, id);
  await f.locator("input").first().fill(value);
  await f.getByRole("button", { name: conf, exact: true }).click();
  await f.getByRole("button", { name: "Conferir resposta" }).click();
  await expect(f.locator(".feedback")).toBeVisible();
}

test("Painel novo: tudo zerado, sem progresso inventado", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/Bom dia|Boa tarde|Boa noite/);
  await expect(page.locator(".today .big")).toHaveText("0");
  await expect(page.getByText("0 de 9 conceitos dominados")).toBeVisible();
  await expect(page.getByRole("link", { name: "Abrir a lição" })).toHaveAttribute("href", "/licao/movimento-uniformemente-variado"); // primeira lição da trilha
  await expect(page.getByRole("link", { name: "Painel" })).toHaveAttribute("aria-current", "page");
});

test("Física: verificação exige confiança, grava a tentativa e muda o estado do conceito", async ({ page }) => {
  await page.goto("/licao/lancamento-obliquo");
  const f = ex(page, "qc-componente-x");
  await f.locator('input[value="a"]').check();
  await f.getByRole("button", { name: "Conferir resposta" }).click();
  await expect(f.getByText("Antes de conferir, diga quão confiante você está.")).toBeVisible();
  await f.getByRole("button", { name: "Certeza", exact: true }).click();
  await f.getByRole("button", { name: "Conferir resposta" }).click();
  await expect(f.locator(".feedback.ok")).toContainText("8,66");
  await expect(f.locator(".mastery-note")).toContainText("Componentes da velocidade inicial: em prática");

  await answerValue(page, "pr-alcance-30", "19,86");
  await expect(ex(page, "pr-alcance-30").locator(".feedback.ok")).toBeVisible();
  await answerValue(page, "pr-altura-60", "7");
  await expect(ex(page, "pr-altura-60").locator(".feedback.bad")).toContainText("Resposta esperada");

  await page.reload();
  await expect(page.locator(".head-pills")).toContainText("Componentes da velocidade inicial: em prática");
});

test("Simulação: lançar exige previsão e só então mostra o alcance", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/licao/lancamento-obliquo#simulacao");
  await page.getByRole("button", { name: "Lançar" }).click();
  await expect(page.getByText("Marque primeiro onde acha que a bola cai.")).toBeVisible();
  await expect(page.locator(".readout dd").first()).toHaveText("—");
  await page.locator("#pred").fill("40");
  await page.getByRole("button", { name: "Lançar" }).click();
  await expect(page.locator(".readout dd").first()).toHaveText("40,77 m");
  await expect(page.locator(".sim-score")).toContainText("1 de 1");
});

test("Avaliação completa cria cartões; revisão pelo teclado grava a nota", async ({ page }) => {
  await page.goto("/licao/lancamento-obliquo");
  await page.getByRole("button", { name: "Concluir lição e criar cartões de revisão" }).click();
  await expect(page.getByText("Faltam itens da avaliação.")).toBeVisible();
  await answerValue(page, "av-alcance-40", "62,74");
  await answerValue(page, "av-tempo-50", "2,81");
  await answerValue(page, "av-componente-x", "28,19");
  await answerChoice(page, "av-topo", "a");
  await answerChoice(page, "av-dobro-velocidade", "a");
  // Avaliação: sem "Tentar de novo"; depois de recarregar, o item fica travado até amanhã.
  await expect(ex(page, "av-topo").getByRole("button", { name: "Tentar de novo" })).toHaveCount(0);
  await page.reload();
  await expect(ex(page, "av-topo")).toContainText("Você já respondeu este item.");
  await expect(ex(page, "av-topo").getByRole("button", { name: "Conferir resposta" })).toHaveCount(0);
  await page.getByRole("button", { name: "Concluir lição e criar cartões de revisão" }).click();
  await expect(page.getByText("Avaliação: 5 de 5 (100%).")).toBeVisible();
  await expect(page.getByText("3 de 3 cartões entraram na revisão.")).toBeVisible();

  await page.goto("/");
  await expect(page.locator(".today .big")).toHaveText("3");
  await expect(page.locator(".week li.today")).toHaveClass(/on/);

  await page.goto("/revisoes");
  await expect(page.getByText("Cartão 1 de 3")).toBeVisible();
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Space");
  await expect(page.locator(".flash .back")).toBeVisible();
  await page.keyboard.press("3");
  await expect(page.getByText("Cartão 2 de 3")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Cartão 1 de 2")).toBeVisible();
});

test("Alemão: palavra em Aprendendo vira cartão; jogo der/die/das grava jogadas", async ({ page }) => {
  await page.goto("/licao/sich-vorstellen");
  const reader = page.locator(".deu-grid").nth(1);
  await reader.locator(".w", { hasText: /^Buch$/ }).click();
  await expect(reader.locator(".lemma")).toHaveText("das Buch");
  await reader.getByRole("button", { name: "Aprendendo" }).click();
  await expect(reader.getByRole("button", { name: "Aprendendo" })).toHaveAttribute("aria-pressed", "true");

  const game = page.locator("#jogo-artigos");
  await game.getByRole("button", { name: "Tisch", exact: true }).click();
  await game.locator(".bin-btn").filter({ hasText: /^die/ }).click();
  await expect(game.getByText("✗ Não é die.")).toBeVisible();
  await expect(game.locator(".noun").last()).toHaveText("Tisch");
  await game.getByRole("button", { name: "Tisch", exact: true }).click();
  await game.locator(".bin-btn").filter({ hasText: /^der/ }).click();
  await expect(game.locator(".bin-der li")).toContainText("der Tisch");

  await page.reload();
  await expect(page.locator(".deu-grid").nth(1).locator(".w", { hasText: /^Buch$/ })).toHaveAttribute("data-s", "learning");
  await page.goto("/revisoes");
  await expect(page.getByText("Cartão 1 de 3")).toBeVisible();

  await page.goto("/");
  await expect(page.locator(".weak")).toContainText("der, die, das");
});

for (const width of [360, 1440]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`acessibilidade e layout a ${width}px, tema ${scheme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme: scheme });
      for (const path of ["/", "/fisica", "/alemao", "/licao/lancamento-obliquo", "/licao/movimento-uniformemente-variado", "/licao/queda-livre", "/licao/sich-vorstellen", "/licao/perguntas-w", "/licao/numeros-e-plural", "/revisoes"]) {
        await page.goto(path);
        expect(await axe(page), `${path}`).toEqual([]);
        expect(await overflow(page), `${path}: rolagem horizontal`).toBe(0);
      }
    });
  }
}

test("teclado: pular para o conteúdo e foco visível", async ({ page }) => {
  await page.goto("/fisica");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Pular para o conteúdo" });
  await expect(skip).toBeFocused();
  const outline = await skip.evaluate((el) => getComputedStyle(el).outlineWidth);
  expect(outline).toBe("3px");
  await page.keyboard.press("Enter");
  await expect(page.locator("#main")).toBeFocused();
});
