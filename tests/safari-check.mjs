// Loads public/ in Safari (through a local server) and the live site, and fails on any page error.
import { Builder } from 'selenium-webdriver';
import http from 'node:http'; import { readFileSync, existsSync, writeFileSync } from 'node:fs'; import { extname, join } from 'node:path';
const root = new URL('../public/', import.meta.url).pathname;
const CATCH = `<script>window.__errs=[];addEventListener('error',e=>__errs.push(String(e.message)+' @'+e.lineno+':'+e.colno));addEventListener('unhandledrejection',e=>__errs.push('rejection: '+String(e.reason)))</script>`;
const srv = http.createServer((q, r) => { let p = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (p === '/') p = '/index.html'; if (!extname(p)) p += '.html';
  const f = join(root, p); if (!existsSync(f)) { r.writeHead(404); return r.end(); }
  let b = readFileSync(f); if (p.endsWith('.html')) b = Buffer.from(String(b).replace('<meta charset="utf-8">', '<meta charset="utf-8">' + CATCH));
  r.writeHead(200, { 'content-type': { '.html':'text/html', '.js':'text/javascript', '.png':'image/png', '.svg':'image/svg+xml', '.xml':'application/xml', '.webmanifest':'application/manifest+json' }[extname(p)] || 'text/plain' }); r.end(b); }).listen(8787);
const d = await new Builder().forBrowser('safari').build(); let bad = 0;
const pages = ['http://localhost:8787/', 'http://localhost:8787/#leaderboard', 'http://localhost:8787/wordle-leaderboard', 'https://dailygamestack.com/'];
for (const [w, h] of [[1440, 900], [390, 844]]) {
  await d.manage().window().setRect({ width:w, height:h });
  for (const u of pages) {
    await d.get(u); await d.sleep(4000);
    const r = await d.executeScript(`return { errs: window.__errs || null, page: document.body.dataset.page || null, who: (document.querySelector('#who')||{}).innerText || '', hero: ((document.querySelector('#hero')||{}).innerText || '').slice(0,80), ua: navigator.userAgent }`);
    console.log(w, u, JSON.stringify(r));
    if ((r.errs && r.errs.length) || (u.includes('dailygamestack.com/') || u.endsWith(':8787/')) && !u.includes('leaderboard') && !r.page) bad++;
    writeFileSync(`safari-${w}-${u.replace(/\W+/g, '_')}.png`, await d.takeScreenshot(), 'base64');
  }
}
await d.quit(); srv.close(); console.log(bad ? `${bad} problem(s)` : 'Safari check passed'); process.exit(bad ? 1 : 0);
