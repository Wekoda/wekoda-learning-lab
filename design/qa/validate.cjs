const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const src = process.argv[2], out = process.argv[3];
const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"></head><body>${fs.readFileSync(src,'utf8')}</body></html>`;
const page_file = path.join(out, 'page.html'); fs.writeFileSync(page_file, html);
const axe = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
(async () => {
  const b = await chromium.launch({ proxy: { server: 'http://127.0.0.1:39641' } });
  const results = [];
  for (const scheme of ['light', 'dark']) for (const [w, h] of [[360, 780], [768, 1024], [1440, 900]]) for (const view of ['painel', 'fisica', 'alemao']) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, colorScheme: scheme, deviceScaleFactor: 1 });
    const p = await ctx.newPage(); const errs = [];
    await p.route('https://cdnjs.cloudflare.com/**', r => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(require.resolve('katex/dist/katex.min.js'),'utf8') }));
    p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
    await p.goto('file://' + page_file + '#' + view); await p.waitForTimeout(700);
    if (view === 'alemao') { await p.click('.w[data-k="buch"]'); }
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const mathml = await p.evaluate(() => !!document.querySelector('.eq-main math'));
    await p.addScriptTag({ content: axe });
    const ax = await p.evaluate(async () => { const r = await axe.run(document, { runOnly: ['wcag2a','wcag2aa','wcag21a','wcag21aa','best-practice'] }); return r.violations.map(v => ({ id: v.id, impact: v.impact, n: v.nodes.length, t: v.nodes.slice(0,2).map(n=>n.target.join(' ')) })); });
    await p.screenshot({ path: path.join(out, 'shots', `${view}-${w}-${scheme}.png`), fullPage: true });
    results.push({ view, w, scheme, overflow, mathml, errs, ax });
    await ctx.close();
  }
  // teclado: Tab pelo painel
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } }); const p = await ctx.newPage();
  await p.route('https://cdnjs.cloudflare.com/**', r => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(require.resolve('katex/dist/katex.min.js'),'utf8') }));
  await p.goto('file://' + page_file + '#alemao'); await p.waitForTimeout(500);
  const order = [];
  for (let i = 0; i < 14; i++) { await p.keyboard.press('Tab'); order.push(await p.evaluate(() => { const a = document.activeElement; const s = getComputedStyle(a); return (a.textContent||a.id||a.tagName).trim().slice(0,30) + ' | outline=' + s.outlineStyle + ' ' + s.outlineWidth; })); }
  await p.keyboard.press('Escape'); await p.evaluate(() => document.activeElement.blur());
  await p.keyboard.press('Space'); const revealed = await p.evaluate(() => !document.getElementById('flash-back').hidden);
  await p.keyboard.press('3'); const graded = await p.evaluate(() => document.getElementById('flash-count').textContent);
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify({ results, keyboard: { order, revealed, graded } }, null, 1));
  await b.close();
})();
