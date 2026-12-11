// Search-engine check: every page in sitemap.xml exists in public/, has one <h1>, a title, a description,
// a canonical address matching the sitemap, valid JSON-LD, and internal links that point at real pages.
// Run: node tests/seo-check.mjs   (runs with the scoring check on every change)
import { readFileSync, existsSync } from 'node:fs';
const pub = new URL('../public/', import.meta.url), SITE = 'https://dailygamestack.com';
const sm = readFileSync(new URL('sitemap.xml', pub), 'utf8'), locs = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
const fileFor = p => p === '/' ? 'index.html' : p.slice(1) + '.html';
const ok = p => existsSync(new URL(fileFor(p), pub)) || existsSync(new URL(p.slice(1), pub));
let bad = 0; const fail = m => { bad++; console.log('FAIL ' + m); };
if (!readFileSync(new URL('robots.txt', pub), 'utf8').includes(`Sitemap: ${SITE}/sitemap.xml`)) fail('robots.txt has no Sitemap line');
for (const loc of locs) {
  const path = loc.replace(SITE, ''), f = fileFor(path);
  if (!existsSync(new URL(f, pub))) { fail(`${loc}: no ${f}`); continue; }
  const h = readFileSync(new URL(f, pub), 'utf8');
  if ((h.match(/<h1[\s>]/g) || []).length !== 1) fail(`${f}: needs exactly one <h1>`);
  const t = (h.match(/<title>([^<]+)<\/title>/) || [])[1]; if (!t || t.length > 70) fail(`${f}: title missing or over 70 characters`);
  const d = (h.match(/<meta name="description" content="([^"]+)"/) || [])[1]; if (!d || d.length > 170) fail(`${f}: description missing or over 170 characters`);
  const c = (h.match(/<link rel="canonical" href="([^"]+)"/) || [])[1]; if (c !== loc) fail(`${f}: canonical ${c} isn't ${loc}`);
  for (const m of h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) { try { JSON.parse(m[1]); } catch (e) { fail(`${f}: bad JSON-LD`); } }
  for (const m of h.matchAll(/href="(\/[^"#?]*)"/g)) if (m[1] !== '/' && !ok(m[1])) fail(`${f}: link to missing ${m[1]}`);
}
console.log(bad ? `${bad} problem(s)` : `SEO check passed: ${locs.length} pages`); process.exit(bad ? 1 : 0);
