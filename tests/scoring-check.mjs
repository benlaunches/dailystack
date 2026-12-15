// Scoring audit: runs every known result format through the site's own scoring code (public/scoring.js) and checks
// the site reads it and gives the right 0-100 score. Run: node tests/scoring-check.mjs
// GitHub runs it on every change and every morning (.github/workflows/scoring-check.yml); a failure blocks nothing
// by itself but shows up as a red check and an email to the repository owner.
import { createRequire } from 'node:module';
import { RESULTS, FIRST_RESULT, PAGES } from './fixtures.mjs';
const require = createRequire(import.meta.url);
require('../public/scoring.js');
const D = globalThis.DGS;
let bad = 0; const rows = [];
const fail = (what, why) => { bad++; rows.push(`FAIL  ${what}\n      ${why}`); };
const ok = what => rows.push(`ok    ${what}`);
const short = t => t.split('\n')[0].slice(0, 48);

// 1. Every result reads, scores what it should, and is recognized as its game when pasted anywhere.
for (const f of RESULTS) {
  const p = D.presetById(f.game), sc = f.rule || p?.scoring, r = D.makeScore(f.rule ? null : p, sc, !!f.rule)(f.text);
  const what = `${f.game.padEnd(20)} ${short(f.text)}`;
  if (!r || r.detail === 'played') { fail(what, `not read (would be saved as played)`); continue; }
  if (r.points < 0 || r.points > 100 || !Number.isFinite(r.points)) { fail(what, `score ${r.points} is outside 0-100`); continue; }
  if (f.points != null && r.points !== f.points) { fail(what, `scored ${r.points} (${r.work}), expected ${f.points}`); continue; }
  if (f.detail && r.detail !== f.detail) { fail(what, `shown as "${r.detail}", expected "${f.detail}"`); continue; }
  if (r.over && !f.over) { fail(what, `read above the game's maximum: ${r.detail}`); continue; }
  if (f.detect) { const d = D.detectPreset(f.text); if (d?.id !== f.game) { fail(what, `pasted anywhere, it's taken for ${d ? d.name : 'no known game'}`); continue; } }
  ok(`${what} → ${r.points} (${r.detail})`);
}
// 2. Within each game, a failed result never outscores a solved one, and better results never score lower.
const byGame = {};
for (const f of RESULTS) { const p = D.presetById(f.game), r = D.makeScore(f.rule ? null : p, f.rule || p?.scoring, !!f.rule)(f.text); if (r) (byGame[f.game] ||= []).push({ ...r, fail:/\bX\/|not solved|groups/i.test(r.detail) }); }
for (const [g, rs] of Object.entries(byGame)) {
  const fails = rs.filter(r => r.fail), wins = rs.filter(r => !r.fail);
  if (fails.length && wins.length && Math.max(...fails.map(r => r.points)) >= Math.min(...wins.map(r => r.points))) fail(`${g} order`, 'a failed result scores as much as a solved one');
  for (const a of rs) for (const b of rs) if (a.kind === b.kind && a.cmp != null && b.cmp != null && a.cmp > b.cmp && a.points < b.points) fail(`${g} order`, `${a.detail} beats ${b.detail} head-to-head but scores lower (${a.points} < ${b.points})`);
}
// 3. A new game is set up right from its first pasted result alone.
for (const f of FIRST_RESULT) {
  const r = D.ruleFromShare(f.text), what = `first result ${short(f.text)}`;
  if (!r || r.type !== f.type || (f.n && r.n !== f.n)) fail(what, `set up as ${r ? `${r.type} ${r.n}` : 'nothing'}, expected ${f.type}${f.n ? ' ' + f.n : ''}`);
  else ok(`${what} → ${r.type} ${r.n} (sure ${r.conf})`);
}
// 4. ...or from its own page, before anyone has pasted a result.
for (const f of PAGES) {
  const r = D.ruleFromPage(f), what = `page of ${f.title.slice(0, 30)}`;
  if (r.type !== f.type || (f.n && r.n !== f.n)) fail(what, `set up as ${r.type} ${r.n}, expected ${f.type}${f.n ? ' ' + f.n : ''}`);
  else ok(`${what} → ${r.type} ${r.n}`);
}
// 5. Learning from many results: the maximum follows the best real score, the format is stable.
{ const s = D.ruleFromSamples(['Kegillion #36: 265 pts\n🟥', 'Kegillion #36: 150 pts\n🟫'], { type:'points', n:700 });
  if (!s || s.type !== 'points' || s.n !== 700) fail('samples Kegillion', `got ${JSON.stringify(s)}`); else ok('samples Kegillion keep the page maximum 700');
  const t = D.ruleFromSamples(['X #1: 900 pts', 'X #2: 650 pts', 'X #3: 720 pts'], { type:'points', n:500 });
  if (!t || t.n !== 1000) fail('samples raise maximum', `got ${JSON.stringify(t)}`); else ok(`samples raise a too-low maximum 500 → ${t.n}`);
  if (D.formatSig('Perceptle #143 - F (38)') !== D.formatSig('Otherle #9 - B (71)')) fail('format signature', 'two results with the same shape get different signatures'); else ok('format signature matches look-alike games'); }
// 5b. Pips: three pastes through the day add up to one score; a later paste of the same difficulty replaces it,
// and a new puzzle number starts over.
{ const id = 'site:nytimes.com/games/pips', f = D.makeScore(D.presetById(id), D.presetById(id).scoring);
  const e = 'Pips #479 Easy 🟢\n0:16 🍪', m = 'Pips #479 Medium 🟡\n1:50\nhttps://www.nytimes.com/games/pips', h = 'Pips #479 Hard 🔴\n10:50';
  const day = D.combineRaw(id, D.combineRaw(id, e, m), h), again = D.combineRaw(id, day, 'Pips #479 Medium 🟡\n1:20'), next = D.combineRaw(id, day, 'Pips #480 Easy 🟢\n0:25');
  const chk = (what, t, want) => { const r = f(t); if (!r || r.points !== want) fail(`pips ${what}`, `scored ${r?.points} (${r?.work}), expected ${want}`); else ok(`pips ${what} → ${r.points} (${r.detail})`); };
  chk('three pastes', day, 68); chk('medium pasted again', again, 73); chk('next day starts over', next, 20);
  if (D.combineRaw('wordle', 'Wordle 1,000 3/6', 'Wordle 1,000 4/6') !== 'Wordle 1,000 4/6') fail('combine others', 'a game that is not played in parts must keep only the new paste'); }
// 6. Every built-in game has at least one real format checked here.
for (const p of D.PRESETS) if (!RESULTS.some(f => f.game === p.id) && !['spellingbee', 'letterboxed'].includes(p.id)) fail(`${p.id} coverage`, 'no result format checked for this game');

// 7. learn-game must use this same file (deployed next to it as scoring.js), not a copy of its own.
{ const fs = await import('node:fs'); const ts = fs.readFileSync(new URL('../supabase/functions/learn-game/index.ts', import.meta.url), 'utf8');
  if (!/^import "\.\/scoring\.js";$/m.test(ts)) fail('learn-game', 'does not import ./scoring.js'); else ok('learn-game imports ./scoring.js'); }
console.log(rows.join('\n'));
console.log(`\n${bad ? `${bad} problem${bad === 1 ? '' : 's'}` : 'All good'}: ${RESULTS.length} results, ${FIRST_RESULT.length} first results, ${PAGES.length} pages checked.`);
process.exit(bad ? 1 : 0);
