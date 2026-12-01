import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { DatabaseSync } from "node:sqlite";
import { spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";

// Os testes compartilham um banco novo e rodam em ordem: cada um continua o progresso do anterior.
// Conteúdo: cópia de teste gerada por e2e/prepare-content.ts (queda-livre não publicada; numeros-e-plural arquivada; o resto publicado).
test.describe.configure({ mode: "serial" });
const DEV = "http://127.0.0.1:3211"; // mesmo build com WEKODA_DEV_MODE=1 e banco próprio (.e2e-data/dev)
const rows = (file: string, sql: string, ...p: string[]) => {
  const db = new DatabaseSync(file, { readOnly: true });
  const n = (db.prepare(sql).get(...p) as { n: number }).n;
  db.close();
  return n;
};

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
  await expect(page.getByText("0 de 56 conceitos dominados")).toBeVisible();
  await expect(page.locator(".today").getByRole("link", { name: "Abrir a lição" })).toHaveAttribute("href", "/licao/movimento-uniformemente-variado"); // primeira lição da trilha
  // Sem resultados, as recomendações só apontam a próxima lição de cada laboratório.
  await expect(page.locator(".recs li")).toHaveCount(2);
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

  await answerValue(page, "pr-alcance-30", "19,88");
  await expect(ex(page, "pr-alcance-30").locator(".feedback.ok")).toBeVisible();
  await answerValue(page, "pr-altura-60", "7");
  await expect(ex(page, "pr-altura-60").locator(".feedback.bad")).toContainText("Resposta esperada");

  await page.reload();
  await expect(page.locator(".head-pills")).toContainText("Componentes da velocidade inicial: em prática");
});

test("duplo clique rápido em Conferir grava 1 tentativa (e dois envios no mesmo instante também)", async ({ page }) => {
  await page.goto("/licao/movimento-uniformemente-variado");
  const count = (id: string) => rows(".e2e-data/progress.db", "SELECT COUNT(*) n FROM attempt WHERE exercise_id = ?", id);
  const f = ex(page, "mruv-qc-significado-a");
  await f.locator('input[value="a"]').check();
  await f.getByRole("button", { name: "Certeza", exact: true }).click();
  await f.getByRole("button", { name: "Conferir resposta" }).dblclick();
  await expect(f.locator(".feedback.ok")).toBeVisible();
  expect(count("mruv-qc-significado-a")).toBe(1);
  expect(rows(".e2e-data/progress.db", "SELECT COUNT(*) n FROM action_receipt WHERE action = ? AND subject = ?", "submitAttempt", "movimento-uniformemente-variado/mruv-qc-significado-a")).toBe(1);
  // dois envios do formulário no mesmo tique (antes de o React desabilitar o botão)
  const g = ex(page, "mruv-qc-v-apos-2s");
  await g.locator('input[value="a"]').check();
  await g.getByRole("button", { name: "Bastante", exact: true }).click();
  await g.evaluate((form: HTMLFormElement) => { form.requestSubmit(); form.requestSubmit(); });
  await expect(g.locator(".feedback.ok")).toBeVisible();
  expect(count("mruv-qc-v-apos-2s")).toBe(1);
});

test("Simulação: lançar exige previsão e só então mostra o alcance", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/licao/lancamento-obliquo#simulacao");
  await page.getByRole("button", { name: "Lançar" }).click();
  await expect(page.getByText("Marque primeiro onde acha que a bola cai.")).toBeVisible();
  await expect(page.locator(".readout dd").first()).toHaveText("—");
  await page.locator("#pred").fill("40");
  await page.getByRole("button", { name: "Lançar" }).click();
  await expect(page.locator(".readout dd").first()).toHaveText("40,82 m");
  await expect(page.locator(".sim-score")).toContainText("1 de 1");
});

test("Avaliação completa cria cartões; revisão pelo teclado grava a nota", async ({ page }) => {
  await page.goto("/licao/lancamento-obliquo");
  await page.getByRole("button", { name: "Concluir lição e criar cartões de revisão" }).click();
  await expect(page.getByText("Faltam itens da avaliação.")).toBeVisible();
  await answerValue(page, "av-alcance-40", "62,81");
  await answerValue(page, "av-tempo-50", "2,81");
  await answerValue(page, "av-componente-x", "11,57");
  await answerValue(page, "av-velocidade-para-altura", "9,67");
  await answerChoice(page, "av-por-que-45", "a");
  await answerChoice(page, "av-topo", "a");
  await answerChoice(page, "av-dobro-velocidade", "a");
  // Avaliação: sem "Tentar de novo"; depois de recarregar, o item fica travado até amanhã.
  await expect(ex(page, "av-topo").getByRole("button", { name: "Tentar de novo" })).toHaveCount(0);
  await page.reload();
  await expect(ex(page, "av-topo")).toContainText("Você já respondeu este item.");
  await expect(ex(page, "av-topo").getByRole("button", { name: "Conferir resposta" })).toHaveCount(0);
  await page.getByRole("button", { name: "Concluir lição e criar cartões de revisão" }).click();
  await expect(page.getByText("Avaliação: 7 de 7 (100%).")).toBeVisible();
  await expect(page.getByText("3 de 3 cartões entraram na revisão.")).toBeVisible();
  // Autoavaliação (P9)
  await page.getByRole("button", { name: "Salvar autoavaliação" }).click();
  await expect(page.getByText("Escreva algumas palavras")).toBeVisible();
  await page.getByLabel("Em duas ou três frases").fill("Os movimentos em x e em y são independentes.");
  await page.getByRole("button", { name: "Entendi bem" }).click();
  await page.getByRole("button", { name: "Salvar autoavaliação" }).click();
  await expect(page.getByText("Autoavaliação salva.")).toBeVisible();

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

test("Hoje: recomendações com motivo e prática intercalada grava como intercalada", async ({ page }) => {
  await page.goto("/hoje");
  await expect(page.getByRole("heading", { level: 1, name: "Hoje" })).toBeVisible();
  expect(await page.locator(".recs li").count()).toBeGreaterThan(0);
  await expect(page.locator(".rec-why").first()).not.toBeEmpty();
  const mix = page.locator("#intercalada .exercise");
  expect(await mix.count()).toBeGreaterThanOrEqual(2);
  const first = mix.first();
  const id = (await first.getAttribute("id"))!.replace(/^ex-/, "");
  expect(id.startsWith("av-")).toBe(false); // nunca item de avaliação
  const opt = first.locator('input[type="radio"]');
  if (await opt.count()) await opt.first().check();
  else for (const inp of await first.locator('input:not([type="radio"])').all()) await inp.fill("1");
  await first.getByRole("button", { name: "Pouco", exact: true }).click();
  await first.getByRole("button", { name: "Conferir resposta" }).click();
  await expect(first.locator(".feedback")).toBeVisible();
  // gravou com contexto "interleaved", não como prática da lição
  const db = new DatabaseSync(".e2e-data/progress.db", { readOnly: true });
  const row = db.prepare("SELECT context FROM attempt WHERE exercise_id = ? ORDER BY id DESC LIMIT 1").get(id) as { context: string };
  db.close();
  expect(row.context).toBe("interleaved");
});

test("Catálogo: rascunhos visíveis com o estado escrito, planejados na ordem da trilha e filtro na URL", async ({ page }) => {
  await page.goto("/fisica");
  const items = page.locator(".lesson-list > ul > li");
  await expect(items.first()).toContainText("Unidades SI");
  await expect(items.first()).toContainText("Planejado");
  await expect(items.filter({ hasText: "Queda livre e lançamento vertical" })).toContainText("Em revisão");
  await expect(items.filter({ hasText: "Queda livre e lançamento vertical" }).getByRole("link", { name: "Ver resumo" })).toBeVisible();
  await expect(items.filter({ hasText: "Movimento uniformemente variado" })).toContainText("Publicada");
  const titles = await items.locator("h3").allTextContents();
  expect(titles.indexOf("MRU")).toBeLessThan(titles.indexOf("Movimento uniformemente variado (MRUV)"));
  expect(titles.indexOf("Queda livre e lançamento vertical")).toBeLessThan(titles.indexOf("Lançamento oblíquo"));

  await page.getByRole("navigation", { name: "Filtrar por estado" }).getByRole("link", { name: /^Em revisão/ }).click();
  await expect(page).toHaveURL(/\/fisica\?status=in_review$/);
  await expect(page.getByRole("link", { name: /^Em revisão/ })).toHaveAttribute("aria-current", "page");
  await expect(items).toHaveCount(1);
  await expect(items.first()).toContainText("Queda livre e lançamento vertical");

  await page.goto("/alemao");
  await expect(page.getByText("Auf dem Markt: números e plural")).toHaveCount(0); // arquivada: oculta por padrão
  await page.getByRole("link", { name: /^Arquivada/ }).click();
  await expect(page).toHaveURL(/\/alemao\?status=archived$/);
  await expect(items).toHaveCount(1);
  await expect(items.first()).toContainText("Arquivada");
  await expect(items.first()).toContainText("Auf dem Markt: números e plural");
});

test("Lição não publicada: abre com aviso, sem exercícios e sem gravar a visita", async ({ page }) => {
  await page.goto("/licao/queda-livre");
  await expect(page.getByText("Esta lição ainda não está publicada.")).toBeVisible();
  await expect(page.locator(".head-pills, .page-head")).toContainText("Em revisão");
  await expect(page.locator("form.exercise")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Conferir resposta" })).toHaveCount(0);
  expect(rows(".e2e-data/progress.db", "SELECT COUNT(*) n FROM lesson_view WHERE lesson_id = ?", "queda-livre")).toBe(0);
});

test("Modo prévia (WEKODA_DEV_MODE=1): lição inteira, exercício corrigido e nada gravado", async ({ page }) => {
  await page.goto(`${DEV}/licao/queda-livre`);
  await expect(page.getByText("Modo prévia: nada é gravado.")).toBeVisible();
  await answerChoice(page, "ql-qc-velocidade-3s", "a");
  await expect(ex(page, "ql-qc-velocidade-3s").locator(".feedback.ok")).toBeVisible();
  await expect(ex(page, "ql-qc-velocidade-3s").locator(".mastery-note")).toHaveText("Modo prévia: resposta corrigida, nada foi gravado.");
  await expect(page.getByRole("button", { name: "Concluir lição e criar cartões de revisão" })).toHaveCount(0);
  // avaliação oculta na prévia: só a contagem e o aviso, nenhum item (o gabarito estragaria a avaliação real)
  await expect(page.getByText("Avaliação oculta na prévia para não estragar a avaliação real.")).toBeVisible();
  await expect(page.locator("#avaliacao form.exercise")).toHaveCount(0);
  await page.reload();
  for (const t of ["attempt", "lesson_view", "lesson_progress", "concept_mastery", "card"]) {
    expect(rows(".e2e-data/dev/progress.db", `SELECT COUNT(*) n FROM ${t}`), t).toBe(0);
  }
  // lição publicada no mesmo servidor não mostra o selo de prévia
  await page.goto(`${DEV}/licao/movimento-uniformemente-variado`);
  await expect(page.getByText("Modo prévia: nada é gravado.")).toHaveCount(0);
});

test("Histórico mostra critérios, autoavaliação e eventos; Ajustes valida e salva", async ({ page }) => {
  await page.goto("/historico");
  await expect(page.getByRole("heading", { name: "Está funcionando?" })).toBeVisible();
  await expect(page.locator(".criteria")).toContainText("1 de 1");
  await expect(page.getByText("Os movimentos em x e em y são independentes.")).toBeVisible();
  await expect(page.locator(".events").first()).toContainText("em prática");

  await page.goto("/ajustes");
  await page.getByLabel("Limite de revisões por dia").fill("5");
  await page.getByRole("button", { name: "Salvar ajustes" }).click();
  await expect(page.getByText("Limite de revisões: entre 10 e 300 por dia.")).toBeVisible();
  await page.getByLabel("Limite de revisões por dia").fill("10");
  await page.getByRole("button", { name: "Salvar ajustes" }).click();
  await expect(page.getByText("Ajustes salvos.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Limite de revisões por dia")).toHaveValue("10");
});

test("reiniciar o servidor não perde o progresso", async ({ page }) => {
  test.setTimeout(180_000);
  // servidor próprio (mesmo build), banco próprio em .e2e-data/restart; é parado e iniciado de novo no meio do teste
  const PORT = 3212, URL = `http://127.0.0.1:${PORT}`, DATA = ".e2e-data/restart";
  const nextBin = createRequire(import.meta.url).resolve("next/dist/bin/next");
  const start = async (): Promise<ChildProcess> => {
    const child = spawn(process.execPath, [nextBin, "start", "--hostname", "127.0.0.1", "--port", String(PORT)], {
      env: { ...process.env, WEKODA_DATA_DIR: DATA, WEKODA_CONTENT_DIR: ".e2e-data/content", WEKODA_DEV_MODE: "" }, stdio: "ignore",
    });
    for (let i = 0; i < 120; i++) {
      try { if ((await fetch(URL)).ok) return child; } catch { /* ainda subindo */ }
      await new Promise((r) => setTimeout(r, 500));
    }
    child.kill();
    throw new Error("servidor de reinício não subiu");
  };
  const stop = async (child: ChildProcess) => {
    const gone = new Promise((r) => child.once("exit", r));
    child.kill();
    await gone;
    for (let i = 0; i < 40; i++) { // porta livre de novo
      try { await fetch(URL); } catch { return; }
      await new Promise((r) => setTimeout(r, 250));
    }
  };

  let server = await start();
  try {
    await page.goto(`${URL}/licao/lancamento-obliquo`);
    await answerChoice(page, "qc-componente-x", "a");
    await expect(ex(page, "qc-componente-x").locator(".mastery-note")).toContainText("Componentes da velocidade inicial: em prática");
    await stop(server);
    server = await start();
    await page.goto(`${URL}/licao/lancamento-obliquo`);
    await expect(page.locator(".head-pills")).toContainText("Componentes da velocidade inicial: em prática");
    await page.goto(`${URL}/historico`);
    await expect(page.locator("#h-conc ~ .table-wrap")).toContainText("Componentes da velocidade inicial");
    expect(rows(`${DATA}/progress.db`, "SELECT COUNT(*) n FROM attempt WHERE exercise_id = ?", "qc-componente-x")).toBe(1);
    expect(rows(`${DATA}/progress.db`, "SELECT COUNT(*) n FROM action_receipt")).toBeGreaterThanOrEqual(1);
  } finally {
    await stop(server);
  }
});

for (const width of [360, 1440]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`acessibilidade e layout a ${width}px, tema ${scheme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme: scheme });
      for (const path of ["/", "/fisica", "/alemao", "/fisica?status=in_review", "/alemao?status=archived", "/fisica?status=planned", "/licao/lancamento-obliquo", "/licao/movimento-uniformemente-variado", "/licao/queda-livre", "/licao/sich-vorstellen", "/licao/perguntas-w", "/licao/numeros-e-plural", `${DEV}/licao/queda-livre`, "/revisoes", "/hoje", "/historico", "/ajustes"]) {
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

test("segurança: Host estranho recebe 421 e as páginas não podem ir para um iframe", async ({ request }) => {
  const { request: httpReq } = await import("node:http");
  const status = await new Promise<number>((resolve, reject) => {
    const r = httpReq({ host: "127.0.0.1", port: 3210, path: "/", headers: { Host: "ataque.example:3210" } }, (res) => { res.resume(); resolve(res.statusCode ?? 0); });
    r.on("error", reject); r.end();
  });
  expect(status).toBe(421);
  const ok = await request.get("/");
  expect(ok.status()).toBe(200);
  expect(ok.headers()["x-frame-options"]).toBe("DENY");
  expect(ok.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(ok.headers()["x-content-type-options"]).toBe("nosniff");
});
