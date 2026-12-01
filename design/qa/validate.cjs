// Validação do protótipo da Fase 3: axe-core, rolagem horizontal, MathML, erros de JS e teclado.
//
// Pacotes necessários (não fazem parte do app; instale numa pasta à parte):
//   npm install playwright@1 axe-core@4.10.3 katex@0.16.11
//   npx playwright install chromium
// Uso:
//   node design/qa/validate.cjs design/prototype/index.html <pasta-de-saída>
// Variáveis opcionais:
//   QA_PROXY=http://host:porta   proxy para o Chromium (ex.: ambiente de nuvem)
// O KaTeX é servido da cópia local (pacote katex) para o teste não depender da CDN.
// Sai com código 1 se houver violação axe, rolagem horizontal, fórmula sem MathML, erro de JS ou falha no teclado.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), { pathToFileURL } = require('url');

const [src, outArg] = process.argv.slice(2);
if (!src || !outArg) { console.error('uso: node validate.cjs <index.html> <pasta-de-saída>'); process.exit(2); }
const out = path.resolve(outArg);
fs.mkdirSync(path.join(out, 'shots'), { recursive: true });

const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"></head><body>${fs.readFileSync(src, 'utf8')}</body></html>`;
const pageFile = path.join(out, 'page.html');
fs.writeFileSync(pageFile, html);
const pageUrl = pathToFileURL(pageFile).href;
const axe = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const katexJs = fs.readFileSync(require.resolve('katex/dist/katex.min.js'), 'utf8');
const serveKatex = p => p.route('https://cdnjs.cloudflare.com/**', r => r.fulfill({ contentType: 'application/javascript', body: katexJs }));

(async () => {
  const b = await chromium.launch(process.env.QA_PROXY ? { proxy: { server: process.env.QA_PROXY } } : {});
  const results = [], failures = [];
  for (const scheme of ['light', 'dark']) for (const [w, h] of [[360, 780], [768, 1024], [1440, 900]]) for (const view of ['painel', 'fisica', 'alemao']) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, deviceScaleFactor: 1 });
    const p = await ctx.newPage(); const errs = [];
    await serveKatex(p);
    p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
    await p.goto(pageUrl + '#' + view); await p.waitForTimeout(700);
    if (view === 'alemao') { await p.click('.w[data-k="buch"]'); }
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const mathml = await p.evaluate(() => !!document.querySelector('.eq-main math'));
    await p.addScriptTag({ content: axe });
    const ax = await p.evaluate(async () => { const r = await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] }); return r.violations.map(v => ({ id: v.id, impact: v.impact, n: v.nodes.length, t: v.nodes.slice(0, 2).map(n => n.target.join(' ')) })); });
    await p.screenshot({ path: path.join(out, 'shots', `${view}-${w}-${scheme}.png`), fullPage: true });
    const tag = `${view} ${w}px ${scheme}`;
    if (ax.length) failures.push(`${tag}: ${ax.length} violação(ões) axe (${ax.map(a => a.id).join(', ')})`);
    if (overflow > 0) failures.push(`${tag}: rolagem horizontal de ${overflow}px`);
    if (!mathml) failures.push(`${tag}: fórmula sem MathML`);
    if (errs.length) failures.push(`${tag}: erros de JS: ${errs.join(' | ')}`);
    results.push({ view, w, scheme, overflow, mathml, errs, ax });
    await ctx.close();
  }

  // Navegação: trecho da lição abre a tela certa; o link de pular não troca de tela.
  const ctxN = await b.newContext({ viewport: { width: 1440, height: 900 } }); const n = await ctxN.newPage();
  await serveKatex(n);
  await n.goto(pageUrl + '#s3'); await n.waitForTimeout(400);
  const fragment = await n.evaluate(() => ({ fisicaVisible: !document.getElementById('view-fisica').hidden, toc: document.querySelector('.toc a[aria-current="true"]')?.hash }));
  await n.goto(pageUrl + '#alemao'); await n.waitForTimeout(300);
  await n.keyboard.press('Tab'); await n.keyboard.press('Enter'); await n.waitForTimeout(200);
  const skipKeepsView = await n.evaluate(() => !document.getElementById('view-alemao').hidden);
  if (!fragment.fisicaVisible || fragment.toc !== '#s3') failures.push(`navegação: #s3 não abriu a lição (${JSON.stringify(fragment)})`);
  if (!skipKeepsView) failures.push('navegação: "Pular para o conteúdo" trocou de tela');
  await ctxN.close();

  // Interações da rodada 2: lançar exige previsão; jogo der/die/das; confiança antes de conferir.
  const ctxI = await b.newContext({ viewport: { width: 1440, height: 900 } }); const q = await ctxI.newPage(); const errsI = [];
  q.on('pageerror', e => errsI.push(e.message));
  await serveKatex(q);
  await q.emulateMedia({ reducedMotion: 'reduce' });
  await q.goto(pageUrl + '#fisica'); await q.waitForTimeout(400);
  await q.click('#launch');
  const needsPrediction = /Marque primeiro/.test(await q.textContent('#sim-fb')) && (await q.textContent('#r-an')).trim() === '—';
  await q.fill('#pred', '40'); await q.dispatchEvent('#pred', 'input'); await q.click('#launch');
  const launched = { fb: (await q.textContent('#sim-fb')).trim().slice(0, 40), range: await q.textContent('#r-an'), score: await q.textContent('#sim-score') };
  await q.check('input[value=b]'); await q.click('.confidence button >> nth=3'); await q.click('#mc button[type=submit]');
  const mastery = await q.textContent('#lesson-state');
  await q.goto(pageUrl + '#alemao'); await q.waitForTimeout(300);
  await q.click('.noun[data-w="Tisch"]'); await q.click('.bin-btn[data-a="die"]');
  const wrongBack = await q.evaluate(() => [...document.querySelectorAll('.noun')].pop().dataset.w);
  await q.click('.noun[data-w="Tisch"]'); await q.click('.bin-btn[data-a="der"]');
  const placed = await q.textContent('.bin[data-a="der"] ul'), artScore = await q.textContent('#art-score');
  const interactions = { needsPrediction, launched, mastery, wrongBack, placed, artScore, errsI };
  if (!needsPrediction) failures.push('simulação: lançou sem previsão ou mostrou o alcance antes');
  if (!/m$/.test(launched.range.trim()) || !/1$/.test(launched.score.trim())) failures.push(`simulação: lançamento não concluiu (${JSON.stringify(launched)})`);
  if (!/em prática/.test(mastery)) failures.push(`domínio: acerto com confiança não levou a "em prática" (${mastery})`);
  if (wrongBack !== 'Tisch' || !/der Tisch/.test(placed)) failures.push(`der/die/das: fluxo errado (${wrongBack}, ${placed})`);
  if (errsI.length) failures.push('interações: erros de JS: ' + errsI.join(' | '));
  await ctxI.close();

  // Teclado: ordem de Tab e atalhos do cartão.
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } }); const p = await ctx.newPage();
  await serveKatex(p);
  await p.goto(pageUrl + '#alemao'); await p.waitForTimeout(500);
  const order = [];
  for (let i = 0; i < 14; i++) { await p.keyboard.press('Tab'); order.push(await p.evaluate(() => { const a = document.activeElement; const s = getComputedStyle(a); return (a.textContent || a.id || a.tagName).trim().slice(0, 30) + ' | outline=' + s.outlineStyle + ' ' + s.outlineWidth; })); }
  await p.keyboard.press('Escape'); await p.evaluate(() => document.activeElement.blur());
  const firstCard = await p.evaluate(() => document.getElementById('flash-front').textContent);
  await p.keyboard.press('Space'); const revealed = await p.evaluate(() => !document.getElementById('flash-back').hidden);
  await p.keyboard.press('3');
  const graded = await p.evaluate(() => document.getElementById('flash-count').textContent);
  const nextCard = await p.evaluate(() => document.getElementById('flash-front').textContent);
  if (!revealed) failures.push('teclado: Espaço não revelou o cartão');
  if (!/^Cartão 2 de/.test(graded) || nextCard === firstCard) failures.push(`teclado: a tecla 3 não avançou para outro cartão (${graded}, ${firstCard} → ${nextCard})`);
  if (order.some(o => /outline=none/.test(o))) failures.push('teclado: elemento focado sem contorno visível');

  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify({ results, navigation: { fragment, skipKeepsView }, interactions, keyboard: { order, revealed, graded, firstCard, nextCard }, failures }, null, 1));
  await b.close();
  if (failures.length) { console.error(failures.join('\n')); process.exit(1); }
  console.log(`OK: ${results.length} combinações sem falhas; navegação, interações e teclado conferidos.`);
})().catch(e => { console.error(e); process.exit(1); });
