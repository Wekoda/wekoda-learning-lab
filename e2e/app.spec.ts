import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { DatabaseSync } from "node:sqlite";
import { createRequire } from "node:module";
import { startServer, stopServer, type ServerProcess } from "./server-process";

// Os testes compartilham um banco novo e rodam em ordem: cada um continua o progresso do anterior.
// Conteúdo: cópia de teste gerada por e2e/prepare-content.ts, com estados fixos (independentes do real): publicadas só
// movimento-uniformemente-variado, lancamento-obliquo, sich-vorstellen e perguntas-w; queda-livre não publicada
// (estado real, hoje em revisão); numeros-e-plural arquivada; todas as outras lições em revisão.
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

test("versão velha (stale): outra aba recebe aviso, troca para a versão atual, limpa a resposta e o reenvio grava", async ({ context }) => {
  // Dado de teste: o item tem base + 2 variantes só na cópia do e2e (ver VARIANT_ITEM em e2e/prepare-content.ts).
  const ID = "mruv-pr-onibus-velocidade", LESSON = "/licao/movimento-uniformemente-variado";
  const tries = () => {
    const db = new DatabaseSync(".e2e-data/progress.db", { readOnly: true });
    const r = db.prepare("SELECT variant_id v, context c FROM attempt WHERE exercise_id = ? ORDER BY id").all(ID) as { v: string | null; c: string }[];
    db.close();
    return r;
  };
  const a = await context.newPage(), b = await context.newPage();
  await a.goto(LESSON);
  await b.goto(LESSON);
  const prompt = (p: Page) => ex(p, ID).locator(".ex-prompt");
  const base = (await prompt(a).textContent())!;
  await expect(prompt(b)).toHaveText(base); // primeira vez: as duas abas mostram a base
  expect(tries()).toEqual([]);

  // Aba A: responde a base; "Tentar de novo" mostra uma variante; responde a variante. A versão esperada agora é a
  // outra variante (ainda não vista), e a base deixou de valer (não é a escolhida nem a da última tentativa).
  await answerValue(a, ID, "14");
  await ex(a, ID).getByRole("button", { name: "Tentar de novo" }).click();
  await expect(prompt(a)).not.toHaveText(base);
  const seenInA = (await prompt(a).textContent())!;
  await answerValue(a, ID, "1");
  const afterA = tries();
  expect(afterA.map((t) => t.v === null)).toEqual([true, false]);

  // Aba B: ainda mostra a base e envia. O servidor recusa (nada gravado) e o card troca para a versão atual.
  const fb = ex(b, ID);
  await fb.locator("input").first().fill("14");
  await fb.getByRole("button", { name: "Certeza", exact: true }).click();
  await fb.getByRole("button", { name: "Conferir resposta" }).click();
  await expect(fb).toContainText("Este item mudou de versão");
  await expect(fb).toContainText("Carregamos a versão atual");
  await expect(fb.locator(".feedback")).toHaveCount(0);
  await expect(prompt(b)).not.toHaveText(base);
  await expect(prompt(b)).not.toHaveText(seenInA);
  await expect(fb.locator("input").first()).toHaveValue(""); // resposta da versão velha limpa
  await expect(fb.getByRole("button", { name: "Certeza", exact: true })).toHaveAttribute("aria-pressed", "false");
  expect(tries()).toEqual(afterA);

  // Reenvio na versão nova: gravado, com a terceira versão (nem a base nem a vista na aba A).
  await answerValue(b, ID, "8");
  await expect(fb).not.toContainText("Este item mudou de versão");
  const all = tries();
  expect(all).toHaveLength(3);
  expect(all[2].c).toBe("practice");
  expect(all[2].v).not.toBeNull();
  expect(all[2].v).not.toBe(afterA[1].v);
  expect(new Set(all.map((t) => t.v)).size).toBe(3);
  await a.close();
  await b.close();
});

test("Simulação: lançar exige previsão e só então mostra o alcance", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/licao/lancamento-obliquo#simulacao");
  await page.getByRole("button", { name: "Lançar" }).click();
  await expect(page.getByText("Marque primeiro onde acha que a bola cai.")).toBeVisible();
  const value = (dt: string) => page.locator(".readout dt", { hasText: dt }).locator("xpath=following-sibling::dd[1]");
  await expect(value("Alcance (fórmula)")).toHaveText("—");
  // decomposição vetorial visível desde a mira (20 m/s a 45°)
  await expect(value("v₀ₓ")).toHaveText("14,14 m/s");
  await expect(value("v₀ᵧ")).toHaveText("14,14 m/s");
  await expect(page.locator("#tpick")).toHaveCount(0);
  await page.locator("#pred").fill("40");
  await page.getByRole("button", { name: "Lançar" }).click();
  await expect(value("Alcance (fórmula)")).toHaveText("40,82 m");
  await expect(value("Altura máxima")).toHaveText("10,20 m");
  await expect(value("Tempo de voo")).toHaveText("2,89 s");
  await expect(page.locator(".sim-score")).toContainText("1 de 1");
  // no meio do voo (topo): vₓ igual a v₀ₓ e vᵧ = 0
  await page.locator("#tpick").fill("0.5");
  await expect(value("No instante: vₓ, vᵧ")).toHaveText("14,1 m/s, 0,0 m/s");
  await expect(value("No instante: x, y")).toHaveText("20,4 m, 10,2 m");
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
  await expect(page.getByText("6 de 6 cartões entraram na revisão.")).toBeVisible();
  // Autoavaliação (P9)
  await page.getByRole("button", { name: "Salvar autoavaliação" }).click();
  await expect(page.getByText("Escreva algumas palavras")).toBeVisible();
  await page.getByLabel("Em duas ou três frases").fill("Os movimentos em x e em y são independentes.");
  await page.getByRole("button", { name: "Entendi bem" }).click();
  await page.getByRole("button", { name: "Salvar autoavaliação" }).click();
  await expect(page.getByText("Autoavaliação salva.")).toBeVisible();

  await page.goto("/");
  await expect(page.locator(".today .big")).toHaveText("6");
  await expect(page.locator(".week li.today")).toHaveClass(/on/);

  await page.goto("/revisoes");
  await expect(page.getByText("Cartão 1 de 6")).toBeVisible();
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Space");
  await expect(page.locator(".flash .back")).toBeVisible();
  await page.keyboard.press("3");
  await expect(page.getByText("Cartão 2 de 6")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Cartão 1 de 5")).toBeVisible();
});

test("Alemão: palavra em Aprendendo vira cartão; jogo der/die/das grava jogadas", async ({ page }) => {
  await page.goto("/licao/sich-vorstellen");
  // lacuna sem instrução no texto ganha uma instrução visível, que também nomeia o formulário
  await expect(ex(page, "pr-der-tisch-frase").locator(".ex-note").first()).toHaveText("Complete a lacuna.");
  await expect(page.getByRole("form", { name: /^Complete a lacuna\. .*Tisch ist klein\./ })).toHaveCount(1);
  const reader = page.locator(".deu-grid").nth(1);
  await reader.locator(".w", { hasText: /^Buch$/ }).click();
  await expect(reader.locator(".lemma")).toHaveText("das Buch");
  await reader.getByRole("button", { name: "Aprendendo" }).click();
  await expect(reader.getByRole("button", { name: "Aprendendo" })).toHaveAttribute("aria-pressed", "true");

  const game = page.locator("#jogo-artigos");
  await game.getByRole("button", { name: "Apfel", exact: true }).click();
  await game.locator(".bin-btn").filter({ hasText: /^die/ }).click();
  await expect(game.getByText("✗ Não é die.")).toBeVisible();
  await expect(game.locator(".noun").last()).toHaveText("Apfel");
  await game.getByRole("button", { name: "Apfel", exact: true }).click();
  await game.locator(".bin-btn").filter({ hasText: /^der/ }).click();
  await expect(game.locator(".bin-der li")).toContainText("der Apfel");

  await page.reload();
  await expect(page.locator(".deu-grid").nth(1).locator(".w", { hasText: /^Buch$/ })).toHaveAttribute("data-s", "learning");
  await page.goto("/revisoes");
  // 5 cartões do lançamento oblíquo que ficaram do teste anterior + o cartão de "Buch"
  await expect(page.getByText("Cartão 1 de 6")).toBeVisible();

  await page.goto("/");
  await expect(page.locator(".weak")).toContainText("der, die, das");
});

test("Hoje: recomendações com motivo e prática intercalada grava como intercalada", async ({ page }) => {
  await page.goto("/hoje");
  await expect(page.getByRole("heading", { level: 1, name: "Hoje" })).toBeVisible();
  // sessão do dia (ADR-0020): roteiro com tempo por passo; o tempo escolhido muda o roteiro
  await expect(page.getByRole("heading", { name: "Sessão de hoje" })).toBeVisible();
  await page.getByRole("navigation", { name: "Tempo disponível" }).getByRole("link", { name: "15 min" }).click();
  await expect(page).toHaveURL(/tempo=15/);
  await expect(page.locator(".session-sum")).toContainText("de 15 min");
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

test("Lacuna cujo texto já instrui não ganha instrução duplicada", async ({ page }) => {
  await page.goto("/licao/perguntas-w");
  const f = ex(page, "av-wf-montar-wohin");
  await expect(f).toContainText("Complete a pergunta");
  await expect(f).not.toContainText("Complete a lacuna");
  await expect(f).not.toContainText("Complete as lacunas");
});

test("Catálogo: rascunhos visíveis com o estado escrito, planejados na ordem da trilha e filtro na URL", async ({ page }) => {
  await page.goto("/fisica");
  // lições reais primeiro, na ordem da trilha (publicadas e em revisão juntas)
  const items = page.locator(".lesson-cards > li");
  await expect(items.first()).toContainText("Grandezas físicas e unidades");
  await expect(items.filter({ hasText: "Queda livre e lançamento vertical" })).toContainText("Em revisão");
  await expect(items.filter({ hasText: "Queda livre e lançamento vertical" }).getByRole("link", { name: "Ver resumo" })).toBeVisible();
  await expect(items.filter({ hasText: "Movimento uniformemente variado" })).toContainText("Publicada");
  const titles = await items.locator("h4").allTextContents();
  expect(titles).toEqual([
    "Grandezas físicas e unidades", "Escalares e vetores", "Posição, velocidade e aceleração", "Movimento retilíneo uniforme (MRU)",
    "Movimento uniformemente variado (MRUV)", "Queda livre e lançamento vertical", "Lançamento oblíquo",
  ]);
  // depois, a trilha completa numerada em lista compacta; o conceito com lição traz o link da lição
  const outline = page.locator(".outline-list > li");
  await expect(page.getByRole("heading", { name: "Trilha completa: 56 conceitos, 44 sem lição" })).toBeVisible();
  await expect(outline).toHaveCount(56);
  await expect(outline.first()).toContainText("Unidades SI");
  await expect(outline.nth(7)).toContainText("MRU · requer Unidades SI, Velocidade média");
  await expect(outline.nth(10)).toContainText("MRUV");
  await expect(outline.nth(10).getByRole("link")).toHaveAttribute("href", "/licao/movimento-uniformemente-variado");
  await expect(outline.nth(7).getByRole("link")).toHaveAttribute("href", "/licao/movimento-retilineo-uniforme");
  // conceito sem lição: sem link (posição 4, Derivada)
  await expect(outline.nth(3)).toContainText("Derivada");
  await expect(outline.nth(3).getByRole("link")).toHaveCount(0);
  // lição não publicada na lista compacta: com o estado, sem parecer que o conceito já conta
  await expect(outline.nth(11)).toContainText("(em revisão, fora do estudo)");
  await expect(outline.nth(7)).toContainText("(em revisão, fora do estudo)");
  await expect(outline.nth(10)).not.toContainText("fora do estudo");
  await expect(page.getByText("Conceito da trilha ainda sem lição.")).toHaveCount(0);
  // Planejado: só a lista compacta, com a posição de cada conceito na trilha
  await page.goto("/fisica?status=planned");
  await expect(items).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Planejado: 44 conceitos sem lição" })).toBeVisible();
  await expect(outline).toHaveCount(44);
  // posições 1–3 e 6–12 têm lição (publicada ou em revisão): os primeiros itens são as posições 4, 5 e 13
  await expect(outline.nth(0)).toContainText("Derivada");
  await expect(outline.nth(0)).toHaveAttribute("value", "4");
  await expect(outline.nth(2)).toContainText("Antiderivada");
  await expect(outline.nth(2)).toHaveAttribute("value", "13");
  await expect(outline.getByRole("link")).toHaveCount(0);
  await page.goto("/fisica");

  await page.getByRole("navigation", { name: "Filtrar por estado" }).getByRole("link", { name: /^Em revisão/ }).click();
  await expect(page).toHaveURL(/\/fisica\?status=in_review$/);
  await expect(page.getByRole("link", { name: /^Em revisão/ })).toHaveAttribute("aria-current", "page");
  // só as em revisão, na ordem da trilha: nenhuma publicada (MRUV, oblíqua) entra
  await expect(items.locator("h3")).toHaveText([
    "Grandezas físicas e unidades", "Escalares e vetores", "Posição, velocidade e aceleração", "Movimento retilíneo uniforme (MRU)",
    "Queda livre e lançamento vertical",
  ]);

  await page.goto("/alemao");
  await expect(page.getByText("Auf dem Markt: números e plural")).toHaveCount(0); // arquivada: oculta por padrão
  await page.getByRole("link", { name: /^Arquivada/ }).click();
  await expect(page).toHaveURL(/\/alemao\?status=archived$/);
  await expect(items).toHaveCount(1);
  await expect(items.first()).toContainText("Arquivada");
  await expect(items.first()).toContainText("Auf dem Markt: números e plural");
});

test("Trilha a 360 px: abre no conceito atual sem rolar a página; Home/End e setas por item; posição no total", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/fisica");
  const ol = page.locator("ol.track-line");
  const inside = (sel: string) => ol.evaluate((el, s) => {
    const box = el.getBoundingClientRect();
    const r = el.querySelector(s)!.getBoundingClientRect();
    return r.left >= box.left - 1 && r.right <= box.right + 1;
  }, sel);
  const current = ol.locator('li[aria-current="step"]');
  await expect(current).toHaveCount(1);
  const pos = (await ol.locator("li").evaluateAll((lis) => lis.findIndex((li) => li.getAttribute("aria-current") === "step"))) + 1;
  expect(pos).toBeGreaterThan(4); // fora da primeira tela: só aparece porque o trilho rolou
  await expect.poll(() => inside('li[aria-current="step"]')).toBe(true);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page.locator(".track-pos")).toHaveText(new RegExp(`^Posição ${pos} de 56 conceitos; atual: .+\\.$`));
  await expect(ol).toHaveAttribute("aria-describedby", "trilha-pos-mecanica-classica");
  await expect(page.locator(".track-scroll")).toHaveAttribute("data-more-start", "");
  await expect(page.locator(".track-scroll")).toHaveAttribute("data-more-end", "");

  await ol.focus();
  await page.keyboard.press("Home");
  await expect.poll(() => ol.evaluate((el) => el.scrollLeft)).toBe(0);
  await expect(page.locator(".track-scroll")).not.toHaveAttribute("data-more-start");
  const w = await ol.locator("li").first().evaluate((li) => (li as HTMLElement).offsetWidth);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => ol.evaluate((el) => el.scrollLeft)).toBeGreaterThanOrEqual(2 * w - 2);
  expect(await ol.evaluate((el) => el.scrollLeft)).toBeLessThanOrEqual(2 * w + 4); // dois itens, não 2 × 40 px
  await page.keyboard.press("End");
  await expect.poll(() => inside("li:last-child")).toBe(true);
  await expect(page.locator(".track-scroll")).not.toHaveAttribute("data-more-end");
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test("Legenda com a cor do laboratório; gráficos com texto ≥ 11 px e conceitos em blocos a 360 px", async ({ page }) => {
  await page.goto("/alemao");
  const color = (sel: string) => page.locator(sel).first().evaluate((el) => getComputedStyle(el).stroke);
  const deu = await page.locator(".page").evaluate((el) => getComputedStyle(el).getPropertyValue("--deu").trim());
  expect(await color(".legend li:last-child .node circle")).toBe(await page.evaluate((hex) => {
    const d = document.createElement("div"); d.style.color = hex; document.body.append(d);
    const c = getComputedStyle(d).color; d.remove(); return c;
  }, deu));

  await page.setViewportSize({ width: 360, height: 800 });
  for (const path of ["/", "/historico"]) {
    await page.goto(path);
    const sizes = await page.locator(".plot").evaluateAll((plots) => plots.flatMap((p) => [...p.querySelectorAll("*")]
      .filter((el) => !el.closest("svg") && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()) && el.getBoundingClientRect().width > 0)
      .map((el) => parseFloat(getComputedStyle(el).fontSize))));
    expect(sizes.length, path).toBeGreaterThan(0);
    expect(Math.min(...sizes), path).toBeGreaterThanOrEqual(11);
    expect(await page.locator("svg text").count(), path).toBe(0); // nenhum texto dentro de SVG que encolhe
  }
  await expect(page.locator(".concept-blocks")).toBeVisible();
  await expect(page.locator("#h-conc ~ .table-wrap")).toBeHidden();
  await expect(page.locator(".concept-blocks li").first().locator("dt").first()).toHaveText("Estado");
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
  // abrir lição aparece como "exposto"; o texto não diz que abrir "não conta" (aparece, mas nunca como domínio)
  await expect(page.locator(".page-head p")).toContainText("Abrir uma lição publicada aparece como “exposto”, que nunca conta como domínio.");
  // a revisão do mesmo dia não é espaçada: o gráfico diz isso, em vez de "sem revisões"
  const ret = page.locator("section:has(#h-ret) .plot");
  await expect(ret).toContainText("Sem revisões espaçadas ainda (a partir de 1 dia depois da anterior).");
  await expect(ret).toHaveAttribute("aria-label", /^Ainda não há revisões espaçadas registradas/);
  await expect(page.locator("#calibracao .plot-cols")).toContainText("Chutei (");
  // dimensão pela operação cognitiva (2026-12-02): as jogadas do der/die/das (teste do alemão) contam na memorização
  await expect(page.locator("#dim-help")).toContainText("inclui o jogo der, die, das");
  await expect(page.locator("#dim-help")).toContainText("limites provisórios");
  const art = page.locator("table.data tr", { has: page.locator("th", { hasText: /^der, die, das/ }) });
  await expect(art.locator("td").nth(1)).toHaveAttribute("title", /de memorização/);
  await expect(art.locator("td").nth(2)).toHaveAttribute("title", "sem itens publicados");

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
  // servidor próprio (mesmo build), banco próprio em .e2e-data/restart; é parado e iniciado de novo no meio do teste.
  // startServer recusa porta ocupada e falha na hora se o filho sair; stopServer não trava com filho já morto.
  const PORT = 3212, URL = `http://127.0.0.1:${PORT}`, DATA = ".e2e-data/restart";
  const nextBin = createRequire(import.meta.url).resolve("next/dist/bin/next");
  const start = () => startServer({
    port: PORT, command: process.execPath, args: [nextBin, "start", "--hostname", "127.0.0.1", "--port", String(PORT)],
    env: { ...process.env, WEKODA_DATA_DIR: DATA, WEKODA_CONTENT_DIR: ".e2e-data/content", WEKODA_DEV_MODE: "" },
  });

  let server: ServerProcess | undefined;
  try {
    server = await start();
    await page.goto(`${URL}/licao/lancamento-obliquo`);
    await answerChoice(page, "qc-componente-x", "a");
    await expect(ex(page, "qc-componente-x").locator(".mastery-note")).toContainText("Componentes da velocidade inicial: em prática");
    await stopServer(server, PORT);
    server = undefined;
    server = await start();
    await page.goto(`${URL}/licao/lancamento-obliquo`);
    await expect(page.locator(".head-pills")).toContainText("Componentes da velocidade inicial: em prática");
    await page.goto(`${URL}/historico`);
    await expect(page.locator("#h-conc ~ .table-wrap")).toContainText("Componentes da velocidade inicial");
    expect(rows(`${DATA}/progress.db`, "SELECT COUNT(*) n FROM attempt WHERE exercise_id = ?", "qc-componente-x")).toBe(1);
    expect(rows(`${DATA}/progress.db`, "SELECT COUNT(*) n FROM action_receipt")).toBeGreaterThanOrEqual(1);
  } finally {
    await stopServer(server, PORT); // garantida: filho vivo é parado (SIGKILL se preciso); filho morto não trava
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
