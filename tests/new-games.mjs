// New-game scoring review list. Ben's rule (Dec 10): every game added to Daily Game Stack gets its scoring reviewed.
// Reads the shared game library from the live site (review_feed, db/review-feed-v11.sql), and lists every game whose
// scoring nobody has reviewed yet, or whose rule changed since it was reviewed. A game counts as reviewed when:
//   * it has a built-in rule in public/scoring.js (a preset with id 'site:<key>'), or
//   * tests/fixtures.mjs checks a real result of it with the same rule, or
//   * tests/reviewed-games.json says it was reviewed with the same rule (games with no result to check yet).
// It also runs the library's example result through scoring.js and flags anything that looks off.
// Run: node tests/new-games.mjs            (live library)
//      node tests/new-games.mjs feed.json  (a saved copy of review_feed's answer)
// Writes new-games.json (the full list, for the daily review) and prints a summary. Never fails the build.
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { RESULTS } from './fixtures.mjs';
const require = createRequire(import.meta.url);
require('../public/scoring.js');
const D = globalThis.DGS;
const here = new URL('.', import.meta.url);
const REVIEWED = JSON.parse(readFileSync(new URL('reviewed-games.json', here), 'utf8')).games;

// Golf's par is read from each day's result, so its n doesn't matter here.
const ruleKey = sc => sc ? JSON.stringify({ type:sc.type, n:sc.type === 'strokes' || sc.type === 'done' ? null : sc.n ?? null, low:sc.low ? 1 : 0 }) : 'null';
const ruleSay = sc => sc ? D.ruleText(sc) : 'none';

async function feed(){
  if (process.argv[2]) return JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const html = readFileSync(new URL('../public/index.html', here), 'utf8');
  const url = html.match(/supabaseUrl:\s*'([^']+)'/)?.[1], key = html.match(/supabaseAnonKey:\s*'([^']+)'/)?.[1];
  if (!url || !key) throw new Error('no Supabase address/key in public/index.html');
  const r = await fetch(url.replace(/\/$/, '') + '/rest/v1/rpc/review_feed', { method:'POST', headers:{ apikey:key, 'content-type':'application/json' }, body:'{}' });
  if (!r.ok) throw new Error(`review_feed answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

const games = (await feed()).map(g => {
  const id = 'site:' + g.key, preset = D.presetById(id), rk = ruleKey(g.scoring);
  const fx = RESULTS.filter(f => f.game === id);
  const rev = REVIEWED[g.key];
  let status, why;
  if (preset) { status = 'reviewed'; why = 'built-in rule in scoring.js'; }
  else if (fx.some(f => ruleKey(f.rule) === rk)) { status = 'reviewed'; why = 'real results checked in fixtures.mjs'; }
  else if (rev && ruleKey(rev.rule) === rk) { status = 'reviewed'; why = `reviewed ${rev.date}: ${rev.verdict.replace(/\.$/, '')}`; }
  else if (rev || fx.length) { status = 'needs review'; why = `rule changed since review: now ${ruleSay(g.scoring)}, was ${ruleSay(rev?.rule || fx[0].rule)}`; }
  else { status = 'needs review'; why = 'new game, never reviewed'; }
  // Auto checks (a hint for the reviewer, not a verdict).
  const flags = [];
  const sc = preset ? preset.scoring : g.scoring;
  // Ben (Dec 15): a game left without a rule is never done. Its scoring comes from its website (rules page, or the share
  // text its own code builds), so it stays on the list until it has a real rule, even if reviewed before.
  if (preset ? !D.canScore(preset) : !sc || sc.type === 'done') flags.push('no scoring yet, so its results can\'t be saved: work it out from its website');
  // Players pressed "Scoring doesn't make sense? Flag it for review" on this game's results.
  if (g.player_flags > 0) flags.push(`players flagged its scoring ${g.player_flags} time${g.player_flags === 1 ? '' : 's'} in the last 30 days`);
  // A game on a big site's sub-page sometimes gets the publisher's name ("The New York Times" for Pips).
  const words = String(g.name || '').toLowerCase().match(/[a-z0-9]{3,}/g) || [];
  if (!preset && g.key.includes('/') && !words.some(w => g.key.slice(g.key.indexOf('/')).includes(w))) flags.push(`name "${g.name}" may be the site's, not the game's`);
  if (!preset && status !== 'reviewed' && g.confidence < 0.7) flags.push(`library unsure (${g.confidence})`);
  if (g.read_rate != null && g.read_rate < 0.8) flags.push(`only ${Math.round(g.read_rate * 100)}% of results read`);
  // "library unsure" doesn't matter once a person has reviewed the rule.
  for (const i of g.issues || []) if (!(i === 'library_unsure' && status === 'reviewed')) flags.push(`last night's audit: ${i}`);
  let example = null;
  if (g.example) {
    const r = D.makeScore(preset || null, sc, !preset)(g.example);
    example = r ? { points:r.points, detail:r.detail, work:r.work } : { unread:true };
    if (example.unread && sc?.type !== 'done') flags.push('its example result is not read');
    if (r?.over) flags.push('its example scores above the maximum');
  }
  return { key:g.key, id, name:g.name, url:g.url, added:g.learned_at, rule:g.scoring, rule_text:ruleSay(sc), source:g.source, confidence:g.confidence,
    status, why, flags, example_text:g.example || null, example, formats:g.formats || [], has_results:!!g.has_results };
});

const todo = games.filter(g => g.status === 'needs review' || g.flags.length);
const full = ({ checked_at:new Date().toISOString(), total:games.length, todo:todo.length, games:todo, reviewed:games.filter(g => !todo.includes(g)).map(g => ({ key:g.key, name:g.name, why:g.why })) });
writeFileSync('new-games.json', JSON.stringify(full, null, 2));

const line = g => `- **${g.name}** (${g.url}) — ${g.status}: ${g.why}. Rule: ${g.rule_text}.${g.flags.length ? ' Flags: ' + g.flags.join('; ') + '.' : ''}`;
const out = [`## New-game scoring review`, ``, `${games.length} games in the shared library; ${todo.length} need a look.`, ``, ...todo.map(line)].join('\n');
console.log(out);
// One line the daily review can read from the run's log (the artifact host isn't reachable from every machine).
console.log('\nNEW_GAMES_JSON ' + JSON.stringify(full));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, out + '\n');
