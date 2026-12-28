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
  if (!r) { fail(what, `not read (the player would be told there's no score in it)`); continue; }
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
// The only exceptions are games we can't score yet, listed here by name so another one can't slip in.
const UNSCORED = ['spellingbee', 'letterboxed', 'site:ultimateroster.com'];
for (const p of D.PRESETS) if (!RESULTS.some(f => f.game === p.id) && !UNSCORED.includes(p.id)) fail(`${p.id} coverage`, 'no result format checked for this game');
for (const p of D.PRESETS) if (D.canScore(p) === UNSCORED.includes(p.id)) fail(`${p.id} scoring`, UNSCORED.includes(p.id) ? 'can be scored now: take it off the UNSCORED list' : 'has no way to score a result');
// 7. No points just for playing (Ben, Dec 28). Whatever the game or its rule, a paste with no score in it reads as
// nothing, and nothing pasted reads as nothing.
const NO_SCORE = n => ['', '   ', n, `I played ${n} today!`, `Just played ${n} 🎉 so much fun`, `${n} https://example.com/`, 'hello there, this is not a result'];
const nothing = (what, score) => { const got = NO_SCORE(what).map(t => [t, score(t)]).find(x => x[1]); if (got) fail(`${what} no score`, `"${got[0]}" scored ${got[1].points} (${got[1].work})`); return !got; };
let quiet = 0;
for (const p of D.PRESETS) quiet += nothing(p.name, D.makeScore(p, p.scoring, false));
for (const [type, n] of [['guesses', 6], ['points', 100], ['time', 60], ['strokes', 3], ['done', 0], [undefined, 0]]) quiet += nothing(`Rule ${type}`, D.makeScore(null, { type, n }, true));
for (const f of RESULTS) if (D.makeScore(null, { type:'done', n:0 }, true)(f.text)) fail('no rule', `a game with no rule yet scored ${short(f.text)}`);
ok(`no points without a score in the paste (${quiet} games and rules)`);
// 8. The example shown when a paste can't be read is a result the site does read, as that game.
for (const p of D.PRESETS) if (p.eg) { const r = D.makeScore(p, p.scoring, false)(p.eg), d = D.detectPreset(p.eg);
  if (!r) fail(`${p.id} example`, 'the example shown to players is not read'); else if (d?.id !== p.id) fail(`${p.id} example`, `taken for ${d ? d.name : 'no known game'}`); }

console.log(rows.join('\n'));
console.log(`\n${bad ? `${bad} problem${bad === 1 ? '' : 's'}` : 'All good'}: ${RESULTS.length} results, ${FIRST_RESULT.length} first results, ${PAGES.length} pages checked.`);
process.exit(bad ? 1 : 0);
