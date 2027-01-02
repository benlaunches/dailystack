// Daily Game Stack · scoring.js: how a pasted result becomes a 0-100 score. No page or database code in here.
// One copy, used everywhere: the site loads it (<script src="/scoring.js">), the learn-game function imports it from
// the live site, and the automatic check (tests/scoring-check.mjs, run by GitHub on every change and every day) runs
// every known result format through it. Everything is exposed as globalThis.DGS.
//
// Stays game-agnostic: four generic rules (tries, points, time, strokes) read any game; the presets at the bottom are
// only removable shortcuts for popular games.
// Ben (Dec 28): no game gives points just for playing. A score only ever comes from what the pasted result says. A
// result with no score we can read is not saved, and the player is told what to paste.
(function (root) {
'use strict';
const clamp = (x,a,b) => Math.max(a, Math.min(b, x));
const pad2 = n => String(n).padStart(2,'0');
const fmtT = v => v >= 3600 ? `${Math.floor(v/3600)}:${pad2(Math.floor(v%3600/60))}:${pad2(v%60)}` : `${Math.floor(v/60)}:${pad2(Math.round(v%60))}`;
// Links and dates are never the score.
const strip = raw => String(raw || '').replace(/https?:\/\/\S+/g, ' ').replace(/\b\d{1,4}([\/.-])\d{1,2}\1\d{1,4}\b/g, ' ');

const guessPts = (v, max) => v == null ? 0 : Math.round(100 * (Math.max(1,max) + 1 - v) / Math.max(1,max));
const r1 = x => Math.round(x*10)/10;
// Reads a points score from a result, in any of the common shapes:
//   "32.90/50" or "7 out of 10" (a different maximum than the tile's is converted to the tile's),
//   "265 pts", "Score: 38", "38 points", a letter grade with the number "F (38)",
//   or just the number on a line of its own ("Krillion #145 🦐" then "435").
// Puzzle numbers ("#145", "No. 12", "Round #341"), links and dates are never the score.
// Returns the value, or undefined if there isn't exactly one candidate.
const num = x => +String(x).replace(/,/g, '');
// A number as players write it: "26,941" or "32.90".
const NUM = '(\\d{1,3}(?:,\\d{3})+|\\d+(?:\\.\\d+)?)';
// "Beat 57% of players", "better than 80%", "top 5%": where you finished among everyone, as 0-100 (higher is better).
function percentile(raw){
  const t = strip(raw); let m = t.match(/\b(?:beat|better than|outscored|ahead of)\s+(\d{1,3}(?:\.\d+)?)\s*%/i);
  if (m && +m[1] <= 100) return +m[1];
  m = t.match(/\btop\s+(\d{1,3}(?:\.\d+)?)\s*%/i); return m && +m[1] <= 100 ? 100 - +m[1] : undefined;
}
// Rows of ticks and crosses ("🏆 🏆 / 🏆 ❌"): right answers out of all of them. Coloured squares aren't counted
// (they mean different things in every game), only marks that plainly mean right or wrong.
function tally(raw){
  const t = strip(raw), hits = (t.match(/🏆|✅|✔|☑|🎯/gu) || []).length, miss = (t.match(/❌|✗|✘|✖|❎/gu) || []).length;
  return hits >= 1 && hits + miss >= 3 ? { hits, total:hits + miss } : null;
}
function pointsValue(raw, n){
  const t = String(raw || '');
  let m = n ? t.match(new RegExp(`(?:^|[^\\d.,])${NUM}\\s*(?:/|out of)\\s*${String(n).replace(/\B(?=(\d{3})+$)/g, ',?')}(?![\\d.,])`, 'i')) : null;
  if (m) return num(m[1]);
  const s = strip(t).replace(/(?:#|\bNo\.)\s*\d[\d,]*/gi, ' ').replace(/\b(?:round|rush|day|puzzle|game|level|edition|issue)\s+\d[\d,]*/gi, ' ');
  m = s.match(new RegExp(`(?:^|[^\\d\\/.,])${NUM}\\s*(?:\\/|out of)\\s*${NUM}(?![\\d.,\\/])`, 'i'));
  if (m && num(m[2]) >= 3 && num(m[1]) <= num(m[2])) return n ? Math.round(num(m[1]) / num(m[2]) * n * 100) / 100 : num(m[1]);
  const pc = percentile(t); if (pc != null && (!n || n === 100)) return pc;
  const lab = new Set([...s.matchAll(/\b(?:score|points?|pts|total)\b[^\S\n]*[:=]?[^\S\n]*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(?![\d:\/.]|\s*(?:\/|out of))|(?:^|[^\d.,:\/])(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)[^\S\n]*(?:pts?|points?)\b/gim)].map(x => num(x[1] ?? x[2])));
  if (lab.size === 1) return [...lab][0];
  if (lab.size > 1) return undefined;
  // A height, depth or distance in metres ("4,663m", "1,829 m", "33 m", "4.6 km"): games that score as a climb or dive.
  const dist = new Set([...s.matchAll(/(?:^|[\s·:|(])(-?\d{1,3}(?:,\d{3})+|-?\d+(?:\.\d+)?)[^\S\n]*(km|m)(?![\w²³])/gim)].map(x => num(x[1]) * (x[2].toLowerCase() === 'km' ? 1000 : 1)));
  if (dist.size === 1) return Math.max(0, [...dist][0]);
  if (dist.size > 1) return undefined;
  m = s.match(/(?:^|[\s\-–—:·|])[A-F][+\-]?[^\S\n]*\([^\S\n]*(\d{1,3}(?:\.\d+)?)[^\S\n]*%?[^\S\n]*\)/m);
  if (m) return +m[1];
  const c = [...s.matchAll(/^[^\S\n]*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)[^\S\n]*$/gm)].map(x => num(x[1]));
  if (c.length === 1) return c[0];
  const k = c.length ? null : tally(t);
  return k ? (n ? Math.round(k.hits / k.total * n * 100) / 100 : k.hits) : undefined;
}
// A sensible maximum when a game shares only its score ("265 pts"): a round number comfortably above it (so a first
// result scores about 60, not 100). A guess, so learn-game
// prefers what the game's own page says ("A perfect Rush is 700 points") and raises it when a higher score turns up.
const niceMax = v => [5, 10, 20, 25, 50, 100, 150, 200, 250, 300, 400, 500, 1000, 2000, 2500, 5000, 10000, 20000, 50000, 100000].find(x => x >= v) || 100000;
const RULES = {
  guesses: { label:'Number of tries', nLabel:'Maximum tries', def:6,
    pts:(v,n) => guessPts(v,n), fmt:(v,n) => `${v == null ? 'X' : v}/${n}`, manualLabel:n => `Tries (1-${n}, or 0 if you didn't get it)`, ok:(v,n) => Number.isInteger(v) && v >= 0 && v <= n, fromManual:v => v === 0 ? null : v,
    parse:(t,n) => { const m = t.match(new RegExp(`(?:^|[^\\d/.,])(\\d{1,2}|X)\\s*(?:/|out of)\\s*${n}(?![\\d/])`, 'i')); if (!m) return undefined; const v = m[1].toUpperCase() === 'X' ? null : +m[1]; return v != null && (v < 1 || v > n) ? undefined : v; },
    work:(v,n,p) => v == null ? 'Not solved = 0' : `(${n} + 1 − ${v}) ÷ ${n} × 100 = ${p}`,
    how:n => `1/${n} = 100, each extra try takes off ${r1(100/Math.max(1,n))}, so ${n}/${n} = ${guessPts(n,n)}; not solved = 0` },
  points: { label:'Points out of a maximum', nLabel:'Maximum points', def:100,
    pts:(v,n) => Math.round(clamp(v/n,0,1)*100), fmt:(v,n) => `${v >= 1e3 ? v.toLocaleString('en-US') : v}/${n >= 1e3 ? n.toLocaleString('en-US') : n}`, manualLabel:n => `Points (0-${n})`, ok:(v,n) => v >= 0 && v <= n, fromManual:v => v,
    parse:(t,n) => pointsValue(t, n), // a result above the maximum still reads (scored 100); the library then raises the maximum
    work:(v,n,p) => `${v} ÷ ${n} × 100 = ${p}`, how:n => `your share of ${n}` },
  time: { label:'Time against a target', nLabel:'Target time in seconds', def:60,
    pts:(v,n) => v <= n ? 100 : Math.max(1, Math.round(100 * n / v)), fmt:v => fmtT(v), manualLabel:() => 'Your time in seconds', ok:v => v > 0 && v < 86400, fromManual:v => v,
    parse:t => { const m = t.replace(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g,'').match(/(?:^|[^\d:])(?:(\d+):)?(\d{1,2}):(\d\d)(?![\d:])/); return m ? (+(m[1]||0))*3600 + (+m[2])*60 + (+m[3]) : undefined; },
    work:(v,n,p) => v <= n ? `${fmtT(v)} is at or under the ${fmtT(n)} target = 100` : `${n}s target ÷ ${v}s × 100 = ${p}`,
    how:n => `${fmtT(n)} or faster = 100, twice as long (${fmtT(n*2)}) = 50` },
  strokes: { label:'Strokes against par', def:3,
    pts:(v,n) => clamp(50 + (n-v)*15, 0, 100), fmt:(v,n) => `${v} strokes (${v === n ? 'E' : (v > n ? '+' : '') + (v-n)})`, manualLabel:() => 'Strokes taken', ok:v => Number.isInteger(v) && v >= 1 && v < 100, fromManual:v => v,
    parse:t => { const m = t.match(/(?:^|\D)(\d{1,2})\s*(?:strokes?|shots?|moves?|putts?)\b/i); return m ? +m[1] : undefined; },
    work:(v,n,p) => `50 + (par ${n} − ${v}) × 15 = ${50 + (n-v)*15}${p !== 50 + (n-v)*15 ? ` → ${p} (kept between 0 and 100)` : ''}`,
    how:() => 'even par = 50, each stroke under or over par is 15. Each day\'s par and number of holes are read from that day\'s result, so nothing to set up' },
  // Not a rule: a game whose scoring isn't known yet. It reads nothing and scores nothing.
  done: { label:'Not set up yet', def:0,
    pts:() => 0, fmt:() => '', manualLabel:() => '', ok:() => false, fromManual:v => v,
    parse:() => undefined, work:() => '', how:() => 'not set up yet: the first pasted result with a score in it sets it up' }
};
const hasRule = t => typeof t === 'string' && Object.hasOwn(RULES, t);
// How a scoring rule reads in a sentence ("tries out of 6").
const ruleText = sc => ({ guesses:`tries out of ${sc.n}`, points:`points out of ${sc.n}${sc.low ? ', lower is better' : ''}`, time:`time, ${fmtT(sc.n)} target`, strokes:'strokes against that day\'s par', done:'not set up yet' })[sc.type] || 'not set up yet';
// The shared game library's key for an address: host without www, plus the path, lower case. learn-game uses the same rule.
const catKey = u => { try { const x = new URL(u); return (x.hostname.toLowerCase().replace(/^www\./,'').replace(/\.$/,'') + x.pathname.toLowerCase().replace(/\/index\.html?$/,'').replace(/\/+$/,'').replace(/(\/(\d+|\d{4}-\d{2}-\d{2}))+$/,'')).slice(0,190); } catch(e) { return ''; } };
// Works out a game's scoring from one pasted result. Same function as in learn-game; keep them in step.
// Golf: par changes from game to game and day to day (one hole, nine holes, a full round), so every result is read
// against its own par: "+2", "E", "3 under", or strokes with "Par 36". The tile's par is only used when the result
// doesn't say. Friends are compared on strokes against that day's par; the 0-100 score spreads longer rounds out.
function golfRead(raw, defPar){
  const t = String(raw || '').replace(/https?:\/\/\S+/g, ' ').replace(/\b\d{1,4}([\/.-])\d{1,2}\1\d{1,4}\b/g, ' ');
  const pm = t.match(/\bpar\s*:?\s*(\d{1,3})\b/i), par = pm && +pm[1] >= 2 ? +pm[1] : null;
  const hm = t.match(/\b(\d{1,2})[ \t]*-?[ \t]*holes?\b/i);
  const sm = t.match(/(\d{1,3})\s*(?:strokes?|shots?|putts?)\b(?!\s*golf)/i) || t.match(/\b(?:strokes?|shots?|putts?|score)\b\s*[:=]?\s*(\d{1,3})(?![\d:\/])/i) || t.match(/\b(\d{1,3})\s+on\s+(?:a\s+)?par\s*\d/i), st = sm ? +sm[1] : par && /\b(?:hole[\s-]in[\s-]one|ace)\b/i.test(t) ? 1 : null;
  // Most reliable first: strokes with the day's par, then a labelled total, then "3 under", then a lone +2 or E.
  let rel = par && st >= 1 ? st - par : null, m;
  // "-5 (32)": score to par with the strokes in brackets (Daily Holes and others), so that day's par is 32 + 5.
  let parB = null;
  if (rel == null && (m = t.match(/(?:^|[\s(\[:·•|])([+\-−]\d{1,2}|E|EVEN)\s*\(\s*(\d{1,3})\s*(?:strokes?|shots?)?\s*\)/im))) {
    const r0 = /^e/i.test(m[1]) ? 0 : +m[1].replace('−', '-'), s0 = +m[2];
    if (s0 - r0 >= 2) { rel = r0; parB = s0 - r0; }
  }
  if (rel == null && (m = t.match(/\b(?:total|score|round)\b\s*:?\s*([+\-−]\d{1,2}|E)(?![\w])/i))) rel = m[1].toUpperCase() === 'E' ? 0 : +m[1].replace('−', '-');
  if (rel == null && (m = t.match(/\b(\d{1,2})\s*(under|over)\b/i))) rel = (m[2].toLowerCase() === 'under' ? -1 : 1) * +m[1];
  if (rel == null && (m = t.match(/(?:^|[\s(\[:])([+\-−]\d{1,2})(?=$|[\s)\],.!])/m))) rel = +m[1].replace('−', '-');
  if (rel == null && /(?:^|[\s(\[:])(?:E|EVEN|[Ee]ven par)(?=$|[\s)\],.!])/m.test(t)) rel = 0;
  // Golf words, for one-hole games that only say how it went: "Birdie!", "Hole in one", "Double bogey".
  if (rel == null && st == null && (m = t.match(/\b(hole[\s-]in[\s-]one|ace|condor|albatross|double\s+eagle|eagle|birdie|par(?!\s*:?\s*\d)|quadruple\s+bogey|triple\s+bogey|double\s+bogey|bogey)\b/i))) {
    const w = m[1].toLowerCase().replace(/[\s-]+/g, ' ');
    if (w === 'hole in one' || w === 'ace') { if (!par) return golfRead('1 stroke ' + t, defPar); }
    else rel = { condor:-4, albatross:-3, 'double eagle':-3, eagle:-2, birdie:-1, par:0, bogey:1, 'double bogey':2, 'triple bogey':3, 'quadruple bogey':4 }[w] ?? null;
  }
  const P = par || parB || Math.max(1, +defPar || 3);
  if (rel == null && (st == null || st < 1)) return null;
  const relGiven = rel != null;
  if (rel == null) rel = st - P;
  // Holes: said outright ("9 holes"), else one numbered ⛳ line per hole (One Shot Golf "1. 🟩🟩⛳ 3"), else about a
  // hole per 4 par when the result gives its par. With no par either, 3 or more under/over can't be one hole: 9.
  const lines = (String(raw || '').match(/^\s*\d{1,2}[.)]\s.*⛳/gmu) || []).length;
  const holes = hm && +hm[1] >= 1 ? +hm[1] : lines >= 2 ? lines : par || parB ? Math.max(1, Math.floor(P / 4)) : Math.max(Math.abs(rel) > 2 ? 9 : 1, Math.floor(P / 4)), k = Math.sqrt(holes);
  const points = clamp(Math.round(50 - 15 * rel / k), 0, 100), r = rel === 0 ? 'E' : (rel > 0 ? '+' : '') + rel;
  // Par only matters when the result gives strokes without it; a result that says +2 or E needs no par at all.
  const where = `${par || parB ? `par ${P}` : relGiven ? 'that day\'s par' : `par ${P} (the result didn't say, so assumed)`}${holes > 1 ? `, ${holes} holes${hm ? '' : ' (from the course)'}` : ''}`;
  return { points, detail:(st != null || parB ? `${st ?? parB + rel} stroke${(st ?? parB + rel) === 1 ? '' : 's'} (${r}, par ${P})` : `${r}${holes > 1 && hm ? `, ${holes} holes` : ''}`).slice(0, 100),
    work:`${r} against ${where}: 50 − 15 × (${rel})${holes > 1 ? ` ÷ √${holes}` : ''} = ${points}`, cmp:-rel, kind:'strokes' };
}
function ruleFromShare(raw){
  const t = String(raw || '').replace(/https?:\/\/\S+/g, ' ').replace(/\b\d{1,4}([\/.-])\d{1,2}\1\d{1,4}\b/g, ' ');
  const grid = /[\u{1F7E5}-\u{1F7EB}\u2B1B\u2B1C]/u.test(t);
  // Golf first: a result that talks golf and reads as strokes/to-par is golf, whatever other numbers it carries.
  const golfy0 = /⛳|🏌|\bpar\b|\bholes?\b|\bbirdie|\bbogey|\beagle|\bgolf/i.test(t), gr = golfy0 && golfRead(t, 3);
  if (gr) { const par = t.match(/\bpar\s*:?\s*(\d{1,3})/i), b = t.match(/([+\-−]\d{1,2}|E|EVEN)\s*\(\s*(\d{1,3})/i);
    return { type:'strokes', n:par ? +par[1] : b ? +b[2] - (/^e/i.test(b[1]) ? 0 : +b[1].replace('−', '-')) : 3, conf:.85 }; }
  let m = t.match(/(?:^|[^\d\/.,])(\d{1,2}|X)\s*\/\s*(\d{1,2})(?![\d\/.])/i);
  if (m) { const n = +m[2], x = m[1].toUpperCase() === 'X';
    if (n >= 2 && n <= 12 && (x || +m[1] <= n)) return grid || x || /guess|tries|try|attempt/i.test(t) ? { type:'guesses', n, conf:.85 } : { type:'points', n, conf:.6 }; }
  m = t.match(new RegExp(`(?:^|[^\\d.,])${NUM}\\s*(?:\\/|out of)\\s*${NUM}(?![\\d.,])`, 'i'));
  if (m && num(m[2]) > 0 && num(m[1]) <= num(m[2])) return { type:'points', n:Math.round(num(m[2])), conf:.8 };
  // "Beat 57% of players": scored as that percentage, out of 100.
  if (percentile(t) != null) return { type:'points', n:100, conf:.8 };
  // Ticks and crosses: right answers out of all of them.
  const k = tally(t); if (k && pointsValue(t, 0) === k.hits) return { type:'points', n:k.total, conf:.75 };
  // "265 pts", "Score: 38", "F (38)": a score with no maximum shown. The maximum is a guess (guessN) that the game's
  // page or later results correct. A letter grade's number is out of 100.
  const pv = pointsValue(t, 0), grade = /(?:^|[\s\-–—:·|])[A-F][+\-]?[^\S\n]*\([^\S\n]*\d{1,3}(?:\.\d+)?[^\S\n]*%?[^\S\n]*\)/m.test(t);
  const labelled = /\b(?:score|points?|pts|total)\b[^\S\n]*[:=]?[^\S\n]*\d|\d[^\S\n]*(?:pts?|points?)\b/i.test(t);
  if (pv != null && grade && !labelled && pv <= 100) return { type:'points', n:100, conf:.75 };
  if (pv != null && labelled) return { type:'points', n:niceMax(pv / .6), conf:.65, guessN:true };
  if (/(?:^|[^\d:])(?:\d+:)?\d{1,2}:\d\d(?![\d:])/.test(t)) return { type:'time', n:60, conf:.75 };
  m = t.match(/(\d{1,3})\s*(?:strokes?|shots?|putts?)\b(?!\s*golf)/i);
  const golfy = /⛳|🏌|\bpar\b|\bholes?\b|\bbirdie|\bbogey|\beagle|\bgolf/i.test(t);
  if (m || (golfy && golfRead(t, 3))) { const par = t.match(/\bpar\s*:?\s*(\d{1,3})/i); return { type:'strokes', n:par ? +par[1] : 3, conf:.8 }; }
  // Just a number on a line of its own: a points score whose maximum we don't know yet.
  if (pv != null && pv > 0) return { type:'points', n:niceMax(pv / .6), conf:.55, guessN:true };
  return null;
}
// A tile still learning its scoring takes the rule from its first readable result.

// ---------- Optional presets: removable suggestions. Users can add any site. ----------
// NYT Pips: three puzzles a day (Easy, Medium, Hard), each with its own Share button. They make ONE score for the day:
// Easy is worth up to 20, Medium 30, Hard 50. Each part is full marks at or under its target time and half at twice
// the target (like the time rule), so a part you skip earns 0. Pastes arrive one at a time through the day: each new
// paste is added to what's already saved for that day (pipsCombine), and the newest result for a difficulty wins.
const PIPS = [{ k:'easy', name:'Easy', dot:'🟢', share:20, target:30 }, { k:'medium', name:'Medium', dot:'🟡', share:30, target:90 }, { k:'hard', name:'Hard', dot:'🔴', share:50, target:300 }];
// Each "Pips #479 Easy 🟢" header with the lines up to the next header: { no, k, time (seconds or null), cookie, text }.
function pipsParts(raw){
  const t = String(raw || ''), hs = [...t.matchAll(/\bPips\s*#\s*(\d[\d,]*)\s*(Easy|Medium|Hard)\b/gi)], out = [];
  hs.forEach((h, i) => {
    const text = t.slice(h.index, i + 1 < hs.length ? hs[i + 1].index : t.length).replace(/https?:\/\/\S+/g, '').trim();
    const m = text.slice(h[0].length).match(/(?:^|[^\d:])(?:(\d+):)?(\d{1,2}):(\d\d)(?![\d:])/);
    const time = m ? (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]) : null;
    out.push({ no:num(h[1]), k:h[2].toLowerCase(), time:time > 0 && time < 86400 ? time : null, cookie:/🍪/u.test(text), text:text.split('\n').map(l => l.trim()).filter(Boolean).slice(0, 3).join('\n') });
  });
  return out;
}
// The day's results so far (prev) plus a new paste (next), as one text: Easy, Medium, Hard in order, newest wins.
// A paste of a different puzzle number starts over, so yesterday's leftovers can't mix with today's.
function pipsCombine(prev, next){
  const a = pipsParts(prev), b = pipsParts(next); if (!b.length) return next;
  const no = b[b.length - 1].no, keep = {};
  for (const p of [...a, ...b]) if (p.no === no) keep[p.k] = p;
  return PIPS.filter(d => keep[d.k]).map(d => keep[d.k].text).join('\n\n');
}
function pipsRead(t){
  const all = pipsParts(t), no = Math.max(-1, ...all.map(p => p.no)), got = {};
  for (const p of all) if (p.no === no && p.time != null) got[p.k] = p; // the newest puzzle only; a later paste of a difficulty wins
  if (!Object.keys(got).length) return null;
  const parts = PIPS.map(d => { const p = got[d.k]; if (!p) return { d, pts:0 };
    return { d, p, pts:Math.max(1, Math.round(d.share * Math.min(1, d.target / p.time))) }; });
  const points = clamp(parts.reduce((s, x) => s + x.pts, 0), 0, 100);
  // Short enough for a phone tile: a coloured dot for each puzzle that's in, a white one for each still to come.
  const detail = parts.map(x => x.p ? x.d.dot : '⚪').join('');
  const work = parts.map(x => !x.p ? `${x.d.name} not pasted = 0 of ${x.d.share}`
    : x.p.time <= x.d.target ? `${x.d.name} ${fmtT(x.p.time)} (at or under ${fmtT(x.d.target)}) = ${x.pts} of ${x.d.share}`
    : `${x.d.name} ${fmtT(x.p.time)}: ${x.d.share} × ${fmtT(x.d.target)} ÷ ${fmtT(x.p.time)} = ${x.pts} of ${x.d.share}`).join(' · ') + ` · total ${points}`;
  return { points, detail, work, cmp:points, kind:'read:pips' };
}
// Dead On: { points, detail } from the share text. Reads the target and the best try's miss ("1.075s late",
// "0.004s early"), or a best time ("Best: 8.985s") compared with the target.
function deadOnRead(raw){
  const t = String(raw || '').replace(/https?:\/\/\S+/g, ' ');
  if (!/\bDead\s*On\s*#\s*\d+/i.test(t)) return null;
  const tg = t.match(/\btarget\b\s*:?\s*(\d{1,3}(?:\.\d+)?)\s*s\b/i), target = tg ? +tg[1] : null;
  const best = (t.match(/\bbest\b\s*:?\s*([^\n]*)/i) || [])[1] || '';
  let err = null, side = '', m;
  if ((m = best.match(/(\d{1,3}(?:\.\d+)?)\s*s?\s*(late|early|over|under|off)\b/i))) { err = +m[1]; side = /late|over/i.test(m[2]) ? 'late' : /early|under/i.test(m[2]) ? 'early' : ''; }
  else if (target && (m = best.match(/(\d{1,3}(?:\.\d+)?)\s*s\b/i))) { err = Math.abs(+m[1] - target); side = +m[1] > target ? 'late' : +m[1] < target ? 'early' : ''; }
  else if (/\(\s*dead\s*on\s*\)|\bdead\s*on\s*!/i.test(best)) err = 0;
  if (err == null || !isFinite(err)) return null;
  err = Math.round(err * 1000) / 1000;
  const T = target > 0 ? target : 6.5, pct = err / T * 100, f = x => x.toFixed(3) + 's';
  const points = err <= 0.010 ? 100 : clamp(Math.round(100 - 5 * pct), 1, 99);
  const detail = err <= 0.010 ? `Dead On (${f(err)})` : `${f(err)} ${side || 'off'}`;
  const work = err <= 0.010 ? `${f(err)} from the target, within 0.010s = Dead On = 100`
    : `${f(err)} off a ${target > 0 ? f(target) : '6.5s (target not shown, so assumed)'} target = ${r1(pct)}% off: 100 − ${r1(pct)} × 5 = ${points}${points === 1 ? ' (minimum 1)' : ''}`;
  return { points, detail, work, cmp:-pct, kind:'read:dead-on' };
}
const combineRaw = (id, prev, next) => { const p = presetById(id); return p && p.combine && prev && next ? p.combine(prev, next) : next; };
const PRESETS = [
  { id:'wordle', color:'#15803d', name:'Wordle', url:'https://www.nytimes.com/games/wordle/index.html', tags:'nyt words', scoring:{ type:'guesses', n:6 }, detect:/\bWordle\s+[\d,.]+\s+[1-6X]\/6/i,
    // Not solved: 2 for each green in the last row (4 greens = 8), still below the worst solve (6/6 = 17).
    read:t => { const m = t.match(/\bWordle\s+[\d,.]+\s+([1-6X])\/6/i); if (!m) return null;
      if (m[1].toUpperCase() !== 'X') { const v = +m[1], p = guessPts(v, 6); return { points:p, detail:`${v}/6`, work:RULES.guesses.work(v, 6, p), cmp:-v, kind:'guesses' }; }
      const rows = t.match(/^(?:[⬛⬜🟨🟩🟦🟧]\uFE0F?){5}$/gmu) || [], g = rows.length ? (rows[rows.length - 1].match(/[🟩🟧]/gu) || []).length : 0, p = Math.min(8, g * 2);
      return { points:p, detail:'X/6', work:p ? `Not solved: ${g} green${g === 1 ? '' : 's'} in the last row × 2 = ${p} (a solve always scores at least 17)` : 'Not solved = 0', cmp:-99, kind:'guesses' }; },
    how:'1/6 = 100, each extra try takes off 16.7, so 6/6 = 17; not solved = 2 for each green in the last row (up to 8)' },
  { id:'connections', color:'#7c3aed', name:'Connections', url:'https://www.nytimes.com/games/connections', tags:'nyt words groups', scoring:{ type:'points', n:4 }, detect:/\bConnections\s*\n?\s*Puzzle\s*#/i,
    read:t => { const rows = t.match(/^[🟨🟩🟦🟪]{4}$/gmu) || []; if (!rows.length) return null; const solved = rows.filter(r => new Set([...r]).size === 1).length, miss = rows.length - solved;
      return solved === 4 ? { points:[100,75,50,25][miss] ?? 25, detail:`${miss} mistake${miss===1?'':'s'}`, work:`Solved with ${miss} mistake${miss===1?'':'s'}: 0/1/2/3 mistakes = 100/75/50/25`, cmp:([100,75,50,25][miss] ?? 25) / 100, kind:'points' } : { points:solved*5, detail:`${solved}/4 groups`, work:`Not solved: ${solved} group${solved===1?'':'s'} × 5 = ${solved*5}`, cmp:solved * 5 / 100, kind:'points' }; },
    manual:{ label:'Mistakes (0-3), or 4 if you didn\'t solve it', ok:v => Number.isInteger(v) && v >= 0 && v <= 4,
      score:v => v < 4 ? { points:[100,75,50,25][v], detail:`${v} mistake${v===1?'':'s'}`, work:`Solved with ${v} mistake${v===1?'':'s'}: 0/1/2/3 mistakes = 100/75/50/25`, cmp:[100,75,50,25][v] / 100, kind:'points' } : { points:0, detail:'not solved', work:'Not solved = 0 (paste the result to get 5 a group found)', cmp:0, kind:'points' } },
    how:'solved with 0/1/2/3 mistakes = 100/75/50/25; not solved = 5 a group found' },
  { id:'strands', color:'#0d9488', name:'Strands', url:'https://www.nytimes.com/games/strands', tags:'nyt words', scoring:{ type:'done' }, detect:/\bStrands\s*#\d+/i,
    read:t => { if (!/[🔵🟡]/u.test(t)) return null; const h = (t.match(/💡/gu) || []).length; return { points:clamp(100 - h*20, 20, 100), detail:`${h} hint${h===1?'':'s'}`, work:`100 − ${h} hint${h===1?'':'s'} × 20 = ${clamp(100 - h*20, 20, 100)}${100-h*20 < 20 ? ' (minimum 20)' : ''}` }; },
    how:'100 minus 20 a hint, minimum 20' },
  { id:'mini', color:'#2563eb', name:'The Mini', url:'https://www.nytimes.com/crosswords/game/mini', tags:'nyt crossword', scoring:{ type:'time', n:30 }, detect:/Mini Crossword/i },
  { id:'dialed', color:'#db2777', name:'Dialed', url:'https://dialedgg.com/', tags:'color colour', scoring:{ type:'points', n:50 }, detect:/\bdialed\b|dialedgg\.com|Color Memory Game/i },
  { id:'worldle', color:'#0284c7', name:'Worldle', url:'https://worldle.teuteuf.fr/', tags:'geography map country', scoring:{ type:'guesses', n:6 }, detect:/#Worldle\s*#\d+/i,
    // Not found: up to 8 for how close your best guess got (the % in the result), still below the worst solve (6/6 = 17).
    read:t => { const m = t.match(/#Worldle\s*#\d+[^\n]*?\s([1-6X])\/6(?:\s*\((\d{1,3})%\))?/i); if (!m) return null;
      if (m[1].toUpperCase() !== 'X') { const v = +m[1], p = guessPts(v, 6); return { points:p, detail:`${v}/6`, work:RULES.guesses.work(v, 6, p), cmp:-v, kind:'guesses' }; }
      const pct = Math.min(99, +(m[2] || 0)), p = Math.round(8 * pct / 100);
      return { points:p, detail:'X/6', work:p ? `Not found: closest guess ${pct}% × 8 = ${p} (a solve always scores at least 17)` : 'Not found = 0', cmp:-99 + pct / 100, kind:'guesses' }; },
    how:'1/6 = 100, each extra try takes off 16.7, so 6/6 = 17; not found = up to 8 for how close you got' },
  { id:'nerdle', color:'#a16207', name:'Nerdle', url:'https://nerdlegame.com/', tags:'math numbers', scoring:{ type:'guesses', n:6 }, detect:/nerdlegame\s+\d+/i },
  { id:'costcodle', color:'#dc2626', name:'Costcodle', url:'https://costcodle.com/', image:'https://costcodle.com/public/apple-touch-icon.png', tags:'price', scoring:{ type:'guesses', n:6 }, detect:/Costcodle\s*(?:(?:Checkout|Classic)\s*)?#?\d+/i,
    // Checkout mode: 5 prices, scored by the total dollars you were off (lower is better). Classic (x/6) reads as tries.
    // The opening line changes wording daily ("$36.50 total off", "walked out $22.49 off the mark"), so add up the
    // five "— off $x" item lines first and fall back to the first dollar amount before the Checkout line.
    // Classic not solved (X/6): 2 for each 🟨 guess (within 25% of the price), up to 8, still below the worst solve (6/6 = 17).
    read:t => { if (!/Costcodle\s+Checkout/i.test(t)) { if (!/Costcodle\b[^\n]*?\bX\/6\b/i.test(t)) return null;
        const close = (t.match(/🟨/gu) || []).length, p = Math.min(8, close * 2);
        return { points:p, detail:'X/6', work:p ? `Not solved: ${close} close guess${close === 1 ? '' : 'es'} (🟨) × 2 = ${p}${close > 4 ? ' (up to 8)' : ''} (a solve always scores at least 17)` : 'Not solved, no close guesses = 0', cmp:-99 + close / 10, kind:'guesses' }; }
      const items = [...t.matchAll(/^\s*\d+\.\s.*?\boff\s*\$\s*(\d[\d,]*(?:\.\d+)?)\s*$/gim)].map(x => num(x[1]));
      const head = t.split(/Costcodle\s+Checkout/i)[0].match(/\$\s*(\d[\d,]*(?:\.\d+)?)/);
      const v = items.length ? Math.round(items.reduce((a, b) => a + b, 0) * 100) / 100 : head ? num(head[1]) : null; if (v == null || !isFinite(v)) return null;
      const p = clamp(Math.round(100 - v * 2), 0, 100); return { points:p, detail:`$${v.toFixed(2)} off`, work:`100 − $${v.toFixed(2)} × 2 = ${p} (each dollar off costs 2)`, kind:'read:costcodle-checkout' }; },
    how:'Checkout: $0 off = 100, each dollar you were off in total costs 2 points ($25 off = 50, $50 or more = 0). Classic: tries out of 6 (not solved = 2 for each close 🟨 guess, up to 8)' },
  { id:'pinpoint', color:'#ea580c', name:'Pinpoint', url:'https://www.linkedin.com/games/pinpoint/', tags:'linkedin words', scoring:{ type:'guesses', n:5 }, detect:/\bPinpoint\s*(?:No\.|#)\s*\d+/i,
    // Solved: the last clue is a 100% match and carries the 📌. No 100% and no 📌 = not solved: up to 8 for the closest
    // guess, below the worst solve (5/5 = 20).
    read:t => { const pct = [...t.matchAll(/(\d{1,3})\s*%\s*match/gi)].map(x => +x[1]), pin = /📌/u.test(t), m = t.match(/(\d)\s*guess/i);
      if (/\bX\s*\/\s*5\b/i.test(t) || (!pin && (/🤔/u.test(t) || (pct.length && !pct.includes(100))))) { const best = Math.min(99, Math.max(0, ...pct)), p = Math.round(8 * best / 100);
        return { points:p, detail:'X/5', work:p ? `Not solved: closest guess ${best}% × 8 = ${p} (a solve always scores at least 20)` : 'Not solved = 0', cmp:-99 + best / 100, kind:'guesses' }; }
      if (!m || +m[1] < 1 || +m[1] > 5) return null; const p = guessPts(+m[1],5); return { points:p, detail:`${m[1]}/5`, work:RULES.guesses.work(+m[1],5,p), cmp:-(+m[1]), kind:'guesses' }; },
    how:'1 guess = 100, each extra guess takes off 20, so 5 guesses = 20; not solved = up to 8 for your closest guess' },
  { id:'queens', color:'#334155', name:'Queens', url:'https://www.linkedin.com/games/queens/', tags:'linkedin logic', scoring:{ type:'time', n:30 }, detect:/\bQueens\s*(?:No\.|#)\s*\d+/i },
  { id:'tango', color:'#0f766e', name:'Tango', url:'https://www.linkedin.com/games/tango/', tags:'linkedin logic sun moon', scoring:{ type:'time', n:30 }, detect:/\bTango\s*(?:No\.|#)\s*\d+/i },
  { id:'zip', color:'#b45309', name:'Zip', url:'https://www.linkedin.com/games/zip/', tags:'linkedin path', scoring:{ type:'time', n:15 }, detect:/\bZip\s*(?:No\.|#)\s*\d+/i },
  { id:'crossclimb', color:'#4f46e5', name:'Crossclimb', url:'https://www.linkedin.com/games/crossclimb/', tags:'linkedin words ladder', scoring:{ type:'time', n:60 }, detect:/\bCrossclimb\s*(?:No\.|#)\s*\d+/i },
  // LinkedIn's newer games share like Zip ("Wend #185 | 0:44 🌀"). Targets ≈ a quick solve, so a typical one scores about 60-75.
  { id:'site:linkedin.com/games/mini-sudoku', color:'#0e7490', name:'Mini Sudoku', url:'https://www.linkedin.com/games/mini-sudoku/', tags:'linkedin sudoku numbers logic', scoring:{ type:'time', n:45 }, detect:/\bMini Sudoku\s*(?:No\.|#)\s*\d+/i },
  { id:'site:linkedin.com/games/patches', color:'#9d174d', name:'Patches', url:'https://www.linkedin.com/games/patches/', tags:'linkedin shapes logic', scoring:{ type:'time', n:30 }, detect:/\bPatches\s*(?:No\.|#)\s*\d+/i },
  { id:'site:linkedin.com/games/wend', color:'#4338ca', name:'Wend', url:'https://www.linkedin.com/games/wend/', tags:'linkedin words path', scoring:{ type:'time', n:30 }, detect:/\bWend\s*(?:No\.|#)\s*\d+/i },
  { id:'site:linkedin.com/games/sumbreak', color:'#15803d', name:'Sumbreak', url:'https://www.linkedin.com/games/sumbreak/', tags:'linkedin math numbers', scoring:{ type:'time', n:30 }, detect:/\bSumbreak\s*(?:No\.|#)\s*\d+/i },
  // Can't be scored yet: nobody has pasted a result of these three and we haven't seen what their Share buttons copy, so
  // there's nothing to read a score from (scoring 'done' with no read function; see canScore). Once a real result turns
  // up, add a read function and a fixture. Known so far: Spelling Bee's own ranks are shares of the day's points
  // (Genius 70%, Queen Bee 100%); Letter Boxed is won in as few words as you can.
  { id:'spellingbee', color:'#ca8a04', name:'Spelling Bee', url:'https://www.nytimes.com/puzzles/spelling-bee', tags:'nyt words bee', scoring:{ type:'done' }, detect:/\bSpelling Bee\b/i },
  { id:'letterboxed', color:'#be123c', name:'Letter Boxed', url:'https://www.nytimes.com/puzzles/letter-boxed', tags:'nyt words', scoring:{ type:'done' }, detect:/\bLetter Boxed\b/i },
  // Ultimate Roster (played Dec 28): pick 5 NFL players; each gets a grade out of 100 and the day's grade is their
  // average, shown as a letter ("A-") beside the fantasy points. The points can't be scored alone: the most you could
  // get changes every day. Share results copies text we haven't seen yet; the grade is what to read from it.
  { id:'site:ultimateroster.com', color:'#c81e1e', name:'Ultimate Roster', url:'https://www.ultimateroster.com/', tags:'nfl football fantasy sports players trivia', scoring:{ type:'done' }, detect:/\bUltimate\s*Roster\b/i },
  { id:'crossword', color:'#1e3a8a', name:'The Crossword', url:'https://www.nytimes.com/crosswords/game/daily', tags:'nyt crossword daily', scoring:{ type:'time', n:1200 }, detect:/\bDaily Crossword\b/i },
  { id:'framed', color:'#9f1239', name:'Framed', url:'https://framed.wtf/', tags:'movie film', scoring:{ type:'guesses', n:6 }, detect:/\bFramed\s*#\d+/i,
    read:t => { const row = (t.match(/🎥([^\n]*)/u) || [])[1]; if (!row) return null; const sq = [...row].filter(c => /[🟥🟩⬛]/u.test(c)); if (!sq.length) return null; const i = sq.indexOf('🟩'); const p = i < 0 ? 0 : guessPts(i + 1, 6); return { points:p, detail:i < 0 ? 'X/6' : `${i + 1}/6`, work:i < 0 ? 'Not solved = 0' : RULES.guesses.work(i + 1, 6, p), cmp:i < 0 ? -99 : -(i + 1), kind:'guesses' }; } },
  { id:'bandle', color:'#7e22ce', name:'Bandle', url:'https://bandle.app/', tags:'music song', scoring:{ type:'guesses', n:6 }, detect:/\bBandle\s*#\d+/i },
  { id:'tradle', color:'#0369a1', name:'Tradle', url:'https://oec.world/en/games/tradle', tags:'geography country exports', scoring:{ type:'guesses', n:6 }, detect:/#Tradle\s*#\d+/i },
  { id:'waffle', color:'#d97706', name:'Waffle', url:'https://wafflegame.net/daily', tags:'words swap', scoring:{ type:'points', n:5 }, detect:/#waffle\s*\d+/i,
    // Solved: 20, plus 16 a star left (5 stars = 100), so the worst solve (0 stars) still beats any fail.
    // Not solved: up to 15 for the tiles you got right (the green squares in the grid), so 18 of 21 = 13.
    read:t => { const m = t.match(/#waffle\s*\d+\s+([0-5X])\/5/i); if (!m) return null; const x = m[1].toUpperCase() === 'X', v = x ? 0 : +m[1];
      const rows = t.match(/^(?:[🟩🟨⬛⬜]\uFE0F?){5}$/gmu) || [], green = rows.slice(0, 5).join('').match(/🟩/gu)?.length || 0;
      if (!x) { const p = 20 + v * 16; return { points:p, detail:`${v}/5 stars`, work:`Solved: 20 + ${v} star${v === 1 ? '' : 's'} × 16 = ${p}`, cmp:p / 100, kind:'points' }; }
      const p = rows.length >= 5 ? Math.round(15 * Math.min(21, green) / 21) : 0;
      return { points:p, detail:rows.length >= 5 ? `X/5, ${green}/21 tiles` : 'X/5', work:rows.length >= 5 ? `Not solved: ${green} of 21 tiles right × 15 ÷ 21 = ${p} (a solve always scores at least 20)` : 'Not solved = 0', cmp:p / 100, kind:'points' }; },
    how:'solved = 20 plus 16 a star left (5 stars = 100); not solved = up to 15 for the tiles you got right' },
  { id:'globle', color:'#16a34a', name:'Globle', url:'https://globle-game.com/', tags:'geography country map', scoring:{ type:'done' }, detect:/#globle\b(?!-)|globle-game\.com(?!\/capitals)/i, typed:v => `= ${v}`,
    read:t => { const m = t.match(/=\s*(\d{1,3})\b/); if (!m) return null; const v = +m[1], p = clamp(Math.round(100 - (v - 1) * 6), 10, 100); return { points:p, detail:`${v} guess${v === 1 ? '' : 'es'}`, work:`100 − (${v} − 1) × 6 = ${p}${p === 10 ? ' (minimum 10)' : ''}`, cmp:-v, kind:'guesses' }; },
    how:'1 guess = 100, minus 6 a guess, minimum 10' },
  { id:'quordle', color:'#c2410c', name:'Quordle', url:'https://www.merriam-webster.com/games/quordle/', tags:'words four wordle', scoring:{ type:'done' }, detect:/\bQuordle\b/i,
    read:t => { const d = [...t.matchAll(/([1-9])\uFE0F?\u20E3|🟥/gu)].map(m => m[1] ? +m[1] : 13); if (d.length < 4) return null; const T = d.slice(0,4).reduce((a,b) => a + b, 0), p = clamp(Math.round(100 - (T - 10) * 2.5), 0, 100);
      return { points:p, detail:`${T} tries in all`, work:`100 − (${T} − 10) × 2.5 = ${p} (a missed word counts as 13 tries)`, cmp:-T, kind:'quordle' }; },
    how:'the four words\' tries added up: 10 (the best possible) = 100, minus 2.5 a try; a missed word counts as 13' },
  { id:'site:nytimes.com/games/pips', color:'#7c3aed', name:'Pips', url:'https://www.nytimes.com/games/pips', image:'https://www.nytimes.com/games-assets/v2/metadata/pips-apple-touch-icon.png', tags:'nyt logic dominoes easy medium hard', scoring:{ type:'points', n:100 }, detect:/\bPips\s*#\s*\d[\d,]*\s*(?:Easy|Medium|Hard)\b/i,
    read:pipsRead, combine:pipsCombine,
    how:'one score for all three puzzles: Easy is worth up to 20, Medium 30, Hard 50. Each is full marks at or under its target time (Easy 0:30, Medium 1:30, Hard 5:00) and half at twice the target. Paste each one as you finish it; they add up, and a puzzle you skip earns 0' },
  // Dead On (daily-games.app): stop a hidden timer as close to the day's target (3-10 s) as you can; best of 3 tries.
  // Share: "Dead On #47\nTarget 7.910s 🟥🟥🟥\nBest: 1.075s late (Off)". Within 0.010 s is "Dead On" = 100. Otherwise
  // how far off you were as a share of the target: each 1% off costs 5 points (5% off = 75, 20% or more = 1), so a
  // 3-second and a 10-second target are equally hard.
  { id:'site:daily-games.app/play/dead-on', color:'#15803d', name:'Dead On', url:'https://daily-games.app/play/dead-on', tags:'timing reflex stopwatch clock', scoring:{ type:'points', n:100 }, detect:/\bDead\s*On\s*#\s*\d+/i,
    read:deadOnRead,
    how:'within 0.010s of the target ("Dead On") = 100. Otherwise your best try\'s miss as a share of the target: each 1% off costs 5 points, so 5% off = 75, 10% = 50, 20% or more = 1' },
  // Noillirk: 7 prompts, each worth Sky High 100 / Jet Stream 64 / Cloud Nine 32 / Kite 16 / Treetop 8 / Grounded 4 /
  // no answer 0, so a perfect day is 700 points. The metres in the share are NOT points: the balloon climbs faster the
  // higher it gets (375 m can be ~190 points, 9,606 m ~556). The game's own share code (playdaily.org) colours each
  // prompt by its tier: 🟨 100, 🟥 64, 🟧 32, 🟩 16, 🟦 4 or 8 (counted as 6), ⬛ 0. Score = those points ÷ 700.
  { id:'site:playdaily.org/noillirk', color:'#0ea5e9', name:'Noillirk', url:'https://playdaily.org/noillirk', tags:'words common answers survey climb', scoring:{ type:'points', n:700 }, detect:/\bNoillirk\b.*\bNo\.\s*\d+/i,
    read:t => { const row = (t.match(/^[ \t]*((?:[🟨🟥🟧🟩🟦⬛]️?){3,})[ \t]*$/mu) || [])[1]; if (!row) return null;
      const V = { '🟨':100, '🟥':64, '🟧':32, '🟩':16, '🟦':6, '⬛':0 }, sq = [...row].filter(c => c in V), pts = sq.reduce((a, c) => a + V[c], 0), n = Math.max(7, sq.length) * 100;
      const p = clamp(Math.round(pts / n * 100), 0, 100), m = (t.match(/·\s*([\d,]+)\s*m\b/) || [])[1];
      return { points:p, detail:`${pts}/${n} pts${m ? ` (${m} m)` : ''}`, work:`${sq.join('')} = ${pts} points (🟨100 🟥64 🟧32 🟩16 🟦6 ⬛0): ${pts} ÷ ${n} × 100 = ${p}`, cmp:pts / n, kind:'read:noillirk' }; },
    how:'7 prompts scored by the game\'s own tiers, shown as the coloured squares: 🟨 Sky High 100, 🟥 Jet Stream 64, 🟧 Cloud Nine 32, 🟩 Kite 16, 🟦 4-8, ⬛ 0. Your points ÷ 700. (The metres aren\'t points: the climb speeds up as you go)' },
  { id:'site:jetish.com/play', color:'#f97316', name:'Jetish', url:'https://jetish.com/play', tags:'numbers size scale plain plane', scoring:{ type:'points', n:10000 }, detect:/\b(?:Jetish|Plain)\s+#\s*\d+\s*✈/iu,
    how:'7 rounds, the altitude in metres out of 10,000 (the ceiling)' },
  { id:'site:cliffle.net', color:'#78716c', name:'Cliffle', url:'https://cliffle.net/', tags:'lists top 10 trivia', scoring:{ type:'points', n:70 }, detect:/\bCliffle\s+#\s*\d+/i,
    how:'7 lists, up to 10 metres each: your metres out of 70' },
  { id:'site:playseldom.com', color:'#a855f7', name:'Seldom', url:'https://playseldom.com/', tags:'words rare answers trivia', scoring:{ type:'points', n:500, low:1 }, detect:/\bSeldom\s+#\s*\d+/i,
    how:'5 answers, each 0-100 (how many of 100 people would say it). Lower is better: (500 − your total) ÷ 500 × 100' },
  { id:'site:doomscrillionguide.com', color:'#7c3aed', name:'Doom Scroll Krillion', url:'https://doomscrillionguide.com/', tags:'words rare answers trivia internet', scoring:{ type:'points', n:700 }, detect:/\bDoom\s*Scroll\s*Krillion\b/i,
    // Fan-made Krillion-style game: 7 prompts, 10-100 points each by rarity (streak and Clutch bonuses can push past 700; capped at 100).
    how:'7 prompts, up to 100 points each (NPC 10 … Terminally Online 100): your points out of 700. Bonuses above 700 still count as 100' },
  { id:'site:wonderhop.io', color:'#0284c7', name:'Wonderhop', url:'https://wonderhop.io/', tags:'words popular rare answers sky abyss', scoring:{ type:'points', n:700 }, detect:/\bWonderhop\b/i,
    how:'7 questions, up to 100 points each: your points out of 700' },
  { id:'site:spotle.io', color:'#16a34a', name:'Spotle', url:'https://spotle.io/', tags:'music artists spotify guess', scoring:{ type:'guesses', n:10 }, detect:/\bSpotle\b/i,
    // Guess the artist in 10 tries. Reads "N/10", else the share's squares: one line = one square per guess (🟩 last = solved);
    // several lines = one row per guess (an all-🟩 row = solved).
    read:t => { if (/\b(?:\d{1,2}|X)\s*\/\s*10\b/i.test(t)) return null;
      const rows = t.split('\n').map(l => l.replace(/[\s️]/g, '')).filter(l => l && /^[⬛⬜\u{1F7E5}-\u{1F7EB}]+$/u.test(l)).map(l => [...l]);
      if (!rows.length) return null;
      const one = rows.length === 1, k = one ? rows[0].length : rows.length;
      const solved = one ? rows[0][k - 1] === '🟩' : rows[k - 1].every(c => c === '🟩');
      if (k > 10) return null;
      return makeScore(null, { type:'guesses', n:10 }, true)(`${solved ? k : 'X'}/10`); },
    how:'guess the artist in 10 tries: fewer tries is better, like Wordle with 10 rows' },
  { id:'site:krillion.io', color:'#0e7490', name:'Krillion', url:'https://krillion.io/', tags:'words rare answers dive ocean', scoring:{ type:'points', n:700 }, detect:/\bKrillion\s+#\s*\d+/i,
    how:'7 prompts, up to 100 points each: your share of 700' },
  { id:'site:betweenle.com', color:'#0369a1', name:'Betweenle', url:'https://betweenle.com/', tags:'words dictionary between', scoring:{ type:'points', n:5 }, detect:/\bBetweenle\s+\d+\s*-\s*[0-5]\s*\/\s*5/i,
    // "Betweenle 1365 - 3/5": the game's own score out of 5 (it starts at 5 and drops as you use up guesses).
    read:t => { const m = t.match(/\bBetweenle\s+\d+\s*-\s*([0-5])\s*\/\s*5/i); if (!m) return null; const v = +m[1], p = v * 20; return { points:p, detail:`${v}/5`, work:`${v} ÷ 5 × 100 = ${p}`, cmp:v / 5, kind:'points' }; },
    how:'the game\'s own score out of 5: 5/5 = 100, each point is 20' },
  { id:'site:maptap.gg', color:'#0f766e', name:'MapTap', url:'https://maptap.gg/', tags:'geography map cities', scoring:{ type:'points', n:1000 }, detect:/maptap\.gg[\s\S]{0,200}?Final score/i,
    // "www.maptap.gg August 14 / 100🎯 92🏆 100🎯 100🎯 97🔥 / Final score: 983": 5 taps, the game's final score out of 1000.
    read:t => { const m = t.match(/Final score:?\s*(\d{1,4})\b/i); if (!m || +m[1] > 1000) return null; const v = +m[1], p = Math.round(v / 10); return { points:p, detail:`${v}/1000`, work:`${v} ÷ 1000 × 100 = ${p}`, cmp:v / 1000, kind:'points' }; },
    how:'the final score out of 1,000 (5 taps): 932 = 93' },
  // Headcount: five rooms × 20 = a night out of 100. The share has the game's own score ("73 points") and a percentile
  // ("beat 57% of the party"); use the game's own score like every other game (the rank blend handles hard nights).
  { id:'site:headcountgame.com', color:'#7c3aed', name:'Headcount', url:'https://headcountgame.com/', tags:'party survey guess', scoring:{ type:'points', n:100 }, detect:/\bHeadcount\s*#\s*\d+/i,
    read:t => { const m = t.match(/\bHeadcount\s*#\s*\d+[^\n]*?(\d{1,3})\s*points?\b/i); if (!m || +m[1] > 100) return null; const v = +m[1]; return { points:v, detail:`${v}/100`, work:`${v} ÷ 100 × 100 = ${v}`, cmp:v / 100, kind:'points' }; },
    how:'the night\'s own score out of 100 (5 rooms × 20)' },
  // Fermi (fermi.gg): 3 estimates a day, each scored as how many times off you were ("2.18×"); the day's score is their
  // average multiple (1× = perfect, lower is better, the game caps it at 1,000×). Share, from the game's own code:
  // "Fermi · No. 141 / 01 ↑ 1.45× / … / ───── / 1.94× score · top 8%". Scored on the game's own log scale (it measures
  // closeness as log10(multiple) ÷ 3): 1× = 100, 10× off = 67, 100× = 33, 1,000× = 0.
  { id:'site:fermi.gg', color:'#b45309', name:'Fermi', url:'https://fermi.gg/', tags:'estimate numbers math guess', scoring:{ type:'points', n:100 }, detect:/\bFermi\s*[·•\-]?\s*No\.\s*\d+/i,
    read:t => { const m = t.match(/(\d{1,3}(?:,\d{3})*(?:\.\d+)?)\s*[×x]\s*score/i); if (!m) return null; const v = Math.min(1000, Math.max(1, num(m[1]))), p = clamp(Math.round(100 * (1 - Math.log10(v) / 3)), 0, 100);
      return { points:p, detail:`${m[1]}× off`, work:`100 × (1 − log10(${m[1]}) ÷ 3) = ${p}`, cmp:-v, kind:'read:fermi' }; },
    how:'your day\'s score is how many times off your guesses were (1× = perfect). On the game\'s own scale: 1× = 100, 10× off = 67, 100× = 33, 1,000× = 0' },
  // One Shot Golf: a built-in game so links to its share page (1shotgolf.com/score, "Can you beat my score on One Shot
  // Golf?") map to it instead of becoming a second game. Each day's par and holes are read from the share.
  { id:'site:1shotgolf.com', color:'#65a30d', name:'One Shot Golf', url:'https://1shotgolf.com/', tags:'golf sports holes par', scoring:{ type:'strokes', n:12 }, detect:/\bOne\s*Shot\s*Golf\s*#\s*\d+/i,
    how:'golf against that day\'s par (read from your result): even par = 50, better or worse moves it up or down' },
  // Just3Golf: three new holes a day, par 4 + par 3 + par 5 = par 12 (its how-to-play page). Golf rule against par 12;
  // a paste that gives its own par or a score against par ("-1", "E") is read as usual.
  { id:'site:just3golf.com', color:'#15803d', name:'Just3Golf', url:'https://just3golf.com/', tags:'golf sports holes par', scoring:{ type:'strokes', n:12 }, detect:/\bJust\s*3\s*Golf\b/i,
    how:'3 holes (par 4, 3 and 5, so par 12), scored like the other golf games: even par = 50, better or worse moves it up or down' },
  // Dec 25 review. Real shares from the library:
  // "⛳ Closest To The Pin · Dec 24 / 🏈 NFL: 100 / 🏀 NBA: 80 / ⚾ MLB: 98 / Total: 278 / 300": 3 sports, up to 100 each.
  { id:'site:closest2thepin.app', color:'#166534', name:'Closest To The Pin', url:'https://closest2thepin.app/', tags:'sports nfl nba mlb guess numbers', scoring:{ type:'points', n:300 }, detect:/Closest\s*(?:To\s*The|2\s*the)\s*Pin/i,
    read:t => { const m = t.match(/Total:?\s*(\d{1,3})\s*\/\s*300\b/i); if (!m || +m[1] > 300) return null; const v = +m[1], p = Math.round(v / 3); return { points:p, detail:`${v}/300`, work:`${v} ÷ 300 × 100 = ${p}`, cmp:v / 300, kind:'points' }; },
    how:'3 sports, up to 100 points each: your total out of 300' },
  // SMUSH (Hank Green): "www.hankgreen.com/smush · 24 Dec / 407 pts · ★★ pangram first · … / 🥞 grid". No fixed maximum
  // (bonuses multiply); strong games land around 700-1,000 (smush-solver's simulations), so points out of 1,000, capped at 100.
  { id:'site:hankgreen.com/smush', color:'#d97706', name:'SMUSH', url:'https://www.hankgreen.com/smush', tags:'words letters pangram hank green', scoring:{ type:'points', n:1000 }, detect:/hankgreen\.com\/smush|\bSmush\s*#\s*\d+/i,
    read:t => { const m = t.match(/(\d[\d,]*)\s*pts\b/i); if (!m) return null; const v = +m[1].replace(/,/g, ''), p = Math.min(100, Math.round(v / 10)); return { points:p, detail:`${v.toLocaleString('en-US')}/1,000`, work:`${v} ÷ 1000 × 100 = ${p}${v > 1000 ? ' (capped at 100)' : ''}`, cmp:v / 1000, kind:'points' }; },
    how:'the game\'s points out of 1,000 (it has no fixed maximum; 1,000 or more = 100)' },
  // SmallUniverse: "SMALLUNIVERSE #48 🔭 / 986 - 3 connections / 🚀🌑🌑🌕 / ________ / Top 2%". The score has no published
  // maximum, so it's scored by the game's own percentile: Top 2% = 98.
  { id:'site:smalluniverse.io', color:'#4338ca', name:'SmallUniverse', url:'https://smalluniverse.io/', tags:'words links connections space', scoring:{ type:'points', n:100 }, detect:/\bSMALL\s*UNIVERSE\b/i,
    read:t => { const m = t.match(/\bTop\s*(\d{1,3}(?:\.\d+)?)\s*%/i); if (!m || +m[1] > 100) return null; const p = clamp(Math.round(100 - +m[1]), 0, 100); return { points:p, detail:`top ${m[1]}%`, work:`top ${m[1]}% = better than ${p}% of players = ${p}`, cmp:p / 100, kind:'points' }; },
    how:'the game\'s own ranking: top 2% of players = 98, top 50% = 50' },
  // Puzzorium (puzzorium.com): four daily games added from player report #11 (Dec 21). No share text seen yet, so these read
  // the time in the paste, with each hint or mistake adding 0:30 (the games count both on screen). Yearspan has no clock:
  // fewer hints is better (its own page says every hint counts in your score).
  ...[['submarine-spotter','Submarine Spotter','#1e3a8a','logic battleship submarines sonar grid',/\b(?:Submarine|Sub)\s*Spotter\b/i,120],
      // WellDig was called Campsite until Dec 24 (same game, wells and houses instead of tents and trees). The id keeps
      // the old 'campsite' slug so tiles and scores already saved under it carry on; the link points at the new page.
      ['campsite','WellDig','#15803d','logic wells houses tents trees grid campsite',/\b(?:Well\s*Dig|Campsite)\b/i,90,'welldig'],
      ['first-to-last','First to Last','#7e22ce','logic order clues people',/\bFirst\s*to\s*Last\b/i,90]].map(([slug, name, color, tags, detect, n, page = slug]) => ({
    id:'site:puzzorium.com/' + slug, color, name, url:`https://puzzorium.com/${page}/`, tags:'puzzorium ' + tags, scoring:{ type:'time', n }, detect,
    read:t => { const m = t.match(/(?:^|[^\d:])(?:(\d+):)?(\d{1,2}):(\d\d)(?![\d:])/m); if (!m) return null; const sec = (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]);
      const cnt = re => +((t.match(re) || [])[1] || 0), h = cnt(/(\d+)\s*hints?\b/i) || cnt(/💡\s*(\d+)/u), x = cnt(/(\d+)\s*mistakes?\b/i) || cnt(/❌\s*(\d+)/u);
      const v = sec + 30 * (h + x), p = v <= n ? 100 : Math.max(1, Math.round(100 * n / v)), extra = [h && `${h} hint${h === 1 ? '' : 's'}`, x && `${x} mistake${x === 1 ? '' : 's'}`].filter(Boolean).join(', ');
      return { points:p, detail:fmtT(sec) + (extra ? ` + ${extra}` : ''), work:`${fmtT(sec)}${h + x ? ` + ${h + x} × 0:30 = ${fmtT(v)}` : ''}${v <= n ? ` is at or under the ${fmtT(n)} target = 100` : `: ${n}s target ÷ ${v}s × 100 = ${p}`}`, cmp:-v, kind:'read:puzzorium' }; },
    how:`time, with each hint or mistake adding 0:30: ${fmtT(n)} or faster = 100, ${fmtT(n * 2)} = 50` })),
  { id:'site:puzzorium.com/yearspan', color:'#b45309', name:'Yearspan', url:'https://puzzorium.com/yearspan/', tags:'puzzorium history order events years', scoring:{ type:'done' }, detect:/\bYear\s*span\b/i,
    read:t => { if (/\b(?:not solved|failed|gave up)\b|❌/i.test(t)) return { points:10, detail:'not solved', work:'not solved = 10', cmp:-99, kind:'read:yearspan' };
      const m = t.match(/(\d+)\s*hints?\b/i) || t.match(/💡\s*(\d+)/u) || (/\bno hints\b/i.test(t) ? [0, '0'] : null); if (!m) return null;
      const h = +m[1], p = Math.max(25, 100 - 15 * h); return { points:p, detail:h ? `${h} hint${h === 1 ? '' : 's'}` : 'no hints', work:`100 − 15 × ${h} hint${h === 1 ? '' : 's'} = ${p}${p === 25 && h ? ' (lowest for a solve: 25)' : ''}`, cmp:-h, kind:'read:yearspan' }; },
    how:'put 6 events in order; fewer hints is better: no hints = 100, each hint −15, lowest solve 25, not solved 10' },
  // Stars (Inkwell Games): a star-battle logic puzzle. Share, from the game's own code: "Inkwell Games - Stars /
  // Monday, December 14 / ⭐ 4:32 🎯 a perfect game" (or "💡 2 hints/checks"). Scored on time; each hint or check adds
  // 30 seconds. Target 2:00, so 4:00 = 50.
  { id:'site:inkwellgames.com/games/stars', color:'#ca8a04', name:'Stars', url:'https://inkwellgames.com/games/stars', tags:'logic stars star battle grid', scoring:{ type:'time', n:120 }, detect:/Inkwell Games\s*-\s*Stars\b/i,
    read:t => { const m = t.match(/(?:^|[^\d:])(?:(\d+):)?(\d{1,2}):(\d\d)(?![\d:])/m); if (!m) return null; const sec = (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]);
      const h = +((t.match(/💡\s*(\d+)\s*hints?/u) || [])[1] || 0), v = sec + 30 * h, p = v <= 120 ? 100 : Math.max(1, Math.round(100 * 120 / v));
      return { points:p, detail:`${fmtT(sec)}${h ? ` + ${h} hint${h === 1 ? '' : 's'}` : ''}`, work:`${fmtT(sec)}${h ? ` + ${h} × 0:30 = ${fmtT(v)}` : ''}${v <= 120 ? ' is at or under the 2:00 target = 100' : `: 120s target ÷ ${v}s × 100 = ${p}`}`, cmp:-v, kind:'read:stars' }; },
    how:'time, with each hint or check adding 0:30: 2:00 or faster = 100, 4:00 = 50' },
  // elect.horse: draw districts so the horse wins. Share, from the game's own code: "elect.horse Day 53 · Normal /
  // 🐴 Horse wins · ⏱️ 1:23 · 💡 no hints". Win = 100 minus 10 a hint (never below 60); a tie 40; a loss 15.
  { id:'site:elect.horse', color:'#a16207', name:'elect.horse', url:'https://elect.horse/', tags:'logic map districts gerrymandering', scoring:{ type:'points', n:100 }, detect:/\belect\.horse\s+Day\s+\d+/i,
    read:t => { const m = t.match(/Horse\s+(wins|ties|loses)\b/i); if (!m) return null; const o = m[1].toLowerCase(), h = /no hints/i.test(t) ? 0 : +((t.match(/(\d+)\s*hints?/i) || [])[1] || 0);
      const p = o === 'wins' ? Math.max(60, 100 - 10 * h) : o === 'ties' ? 40 : 15;
      return { points:p, detail:`horse ${o}${h ? `, ${h} hint${h === 1 ? '' : 's'}` : ''}`, work:o === 'wins' ? `Won: 100 − ${h} hint${h === 1 ? '' : 's'} × 10 = ${p}${p === 60 && h > 4 ? ' (minimum 60)' : ''}` : o === 'ties' ? 'Tie = 40' : 'Lost = 15 (any win scores at least 60)', cmp:p, kind:'read:elect-horse' }; },
    how:'the horse wins = 100, minus 10 a hint (never below 60); a tie = 40; a loss = 15' },
  { id:'site:poople.io', color:'#92400e', name:'Poople', url:'https://poople.io/', tags:'words ladder poop', scoring:{ type:'done' }, detect:/\bPoople\b/i,
    // Word ladder to POOP: fewer steps is better; each puzzle has a par (its best solution). Real share (Dec 15):
    // "Poople #487 5/5" = your steps / par, then a grid with a row per word. Older or other wordings: "N steps", "par N".
    // At or under par = 100, each step over par costs 15, each hint 10 (minimum 10). Players see "best 5", not "par 5":
    // par made it look like a golf game (Ben, Dec 28).
    read:t => { if (!/\bPoople\b/i.test(t)) return null;
      const m = t.match(/\bPoople\s*#\s*[\d,]+\s+(\d{1,2})\s*\/\s*(\d{1,2})\b/i), said = t.match(/(\d{1,2})\s*(?:steps?|moves?)\b/i);
      const rows = (t.match(/^\s*(?:[🟫⬜🟩🟨⬛🟧]️?\s?){4}\s*$/gmu) || []).length;
      const v = m ? +m[1] : said ? +said[1] : rows ? rows - 1 : 0; if (!v) return null;
      const par = m ? +m[2] : +((t.match(/\bpar\s*:?\s*(\d{1,2})\b/i) || [])[1] || 0), h = +((t.match(/(\d{1,2})\s*hints?\b/i) || [])[1] || 0);
      const base = par ? Math.min(100, 100 - (v - par) * 15) : 100 - Math.max(0, v - 4) * 15, p = clamp(Math.round(base - h * 10), 10, 100);
      return { points:p, detail:`${v} step${v === 1 ? '' : 's'}${par ? ` (best ${par})` : ''}${h ? `, ${h} hint${h === 1 ? '' : 's'}` : ''}`,
        work:`${par ? `${v} steps, best possible ${par}: matching it = 100, each extra step −15` : '4 steps or fewer = 100, each step more −15'}${h ? `, each hint −10` : ''} = ${p}${p === 10 ? ' (minimum 10)' : ''}`, cmp:-(v + h), kind:'read:poople' }; },
    how:'your steps against the fewest possible that day: matching it = 100, each extra step costs 15, each hint 10 (minimum 10)' },
  { id:'site:dailyorbs.com', color:'#2563eb', name:'Daily Orbs', url:'https://dailyorbs.com/', tags:'trivia orbs hearts', scoring:{ type:'done' }, detect:/\bDaily\s*Orbs\b/i,
    // 4 trivia puzzles a day, each worth 3 orbs with 3 hearts (wrong answers). 6 orbs wins the day (🏆). Share: one symbol
    // per answer, coloured by puzzle: a circle = right (an orb), a heart = wrong (a heart lost).
    // Win: 100 minus 8 a heart lost (at least 50). No win: up to 40 for the orbs you got (always below any win).
    read:t => { if (!/\bDaily\s*Orbs\b/i.test(t)) return null;
      const body = t.replace(/https?:\/\/\S+/g, ''), orbs = (body.match(/[🔵🟢🟡🟣🔴🟠🟤⚪⚫]/gu) || []).length, hearts = (body.match(/[💙💚💛💜🧡🤎🖤🤍]|❤️?/gu) || []).length;
      if (!orbs && !hearts) return null; const win = /🏆/u.test(body);
      const p = win ? Math.max(50, 100 - hearts * 8) : Math.round(40 * Math.min(6, orbs) / 6);
      return { points:p, detail:win ? `won, ${hearts} heart${hearts === 1 ? '' : 's'} lost` : `${orbs}/6 orbs`, work:win ? `Won: 100 − ${hearts} × 8 = ${p}${p === 50 && 100 - hearts * 8 < 50 ? ' (a win is at least 50)' : ''}` : `Not won: ${Math.min(6, orbs)} of 6 orbs × 40 = ${p} (a win always scores at least 50)`, cmp:win ? 1 - hearts / 100 : orbs / 100, kind:'read:dailyorbs' }; },
    how:'won (6 orbs, 🏆) = 100 minus 8 for each heart lost, at least 50; not won = up to 40 for the orbs you got' },
  // Weddle (NFL player guesser, 8 tries): "Weddle Classic 2026-12-16 5/8" and a 6-column grid. Solves score like any
  // 8-try game (8/8 = 13). Not solved: 2 for each green in the last row (5 greens = 10), still below the worst solve.
  { id:'site:weddlegame.com', color:'#b45309', name:'Weddle', url:'https://www.weddlegame.com/', tags:'nfl football sports players', scoring:{ type:'guesses', n:8 }, detect:/\bWeddle\b[^\n]*\b[1-8X]\/8\b/i,
    read:t => { const m = t.match(/\bWeddle\b[^\n]*?\b([1-8X])\/8\b/i); if (!m) return null;
      if (m[1].toUpperCase() !== 'X') { const v = +m[1], p = guessPts(v, 8); return { points:p, detail:`${v}/8`, work:RULES.guesses.work(v, 8, p), cmp:-v, kind:'guesses' }; }
      const rows = t.match(/^(?:[⬛⬜🟨🟩]\uFE0F?){6}$/gmu) || [], g = rows.length ? (rows[rows.length - 1].match(/🟩/gu) || []).length : 0, p = Math.min(12, g * 2);
      return { points:p, detail:'X/8', work:p ? `Not solved: ${g} green${g === 1 ? '' : 's'} in the last row × 2 = ${p} (a solve always scores at least 13)` : 'Not solved = 0', cmp:-99 + g / 10, kind:'guesses' }; },
    how:'1/8 = 100, each extra try takes off 12.5, so 8/8 = 13; not solved = 2 for each green in the last row (up to 12)' },
  { id:'contexto', color:'#0891b2', name:'Contexto', url:'https://contexto.me/', tags:'words meaning', scoring:{ type:'done' }, detect:/\bcontexto\b/i,
    typed:v => `${v} guesses`,
    read:t => { const m = t.match(/(\d{1,4})\s*guess/i); if (!m) return null; if (/gave up|give up|desisti/i.test(t)) return { points:0, detail:'gave up', work:'Gave up = 0', cmp:-99999, kind:'guesses' };
      const h = +((t.match(/(\d{1,3})\s*hints?/i) || [])[1] || 0), v = +m[1] + h * 5, p = clamp(Math.round(100 - (v - 1) * 1.5), 10, 100); return { points:p, detail:`${v} guess${v === 1 ? '' : 'es'}`, work:`100 − (${v} − 1) × 1.5 = ${p}${p === 10 ? ' (minimum 10)' : ''}`, cmp:-v, kind:'guesses' }; },
    how:'1 guess = 100, minus 1.5 a guess (a hint counts as 5 guesses), minimum 10; giving up = 0' },
];

// What each game's Share button copies, shown to a player whose paste has no score in it. Only real formats (each one is
// checked by tests/scoring-check.mjs): a game whose share text we haven't seen has none.
const EG = {
  wordle:'Wordle 1,997 4/6\n\n⬛🟨⬛⬛🟩\n⬛⬛🟨⬛🟩\n⬛🟩🟩⬛🟩\n🟩🟩🟩🟩🟩', connections:'Connections\nPuzzle #1276\n🟨🟨🟨🟨\n🟩🟦🟩🟩\n🟩🟩🟩🟩\n🟦🟦🟦🟦\n🟪🟪🟪🟪',
  strands:'Strands #1023\n“Peace together”\n💡🔵🔵🔵\n🔵🟡🔵', mini:'I solved the 12/18/2026 New York Times Mini Crossword in 0:41!', dialed:'Color Memory Game — 32.90/50\n🟨🟨🟧🟥🟨',
  worldle:'#Worldle #1449 (07.12.2026) 3/6 (100%)\n🟩🟩🟩🟨⬜⬅️\n🟩🟩🟩🟩🟨↗️\n🟩🟩🟩🟩🟩🎉', nerdle:'nerdlegame 1784 3/6\n\n⬛🟪⬛⬛⬛🟩⬛⬛\n🟪🟪🟪⬛⬛🟩⬛⬛\n🟩🟩🟩🟩🟩🟩🟩🟩',
  costcodle:'Costcodle Classic #1178 4/6\n⬆️🟨\n⬆️🟨\n⬆️🟨\n✅', pinpoint:'Pinpoint #954 | 3 guesses\n1️⃣ | 60% match\n2️⃣ | 6% match\n3️⃣ | 100% match 📌',
  queens:'Queens #954 | 1:19 with no mistakes\nFirst 👑s: 🟦 🟧 🟨', tango:'Tango #794 | 0:43 with no mistakes & no hints', zip:'Zip #633 | 0:25 🏁\nWith no hints', crossclimb:'Crossclimb #951 | 1:53\nFill order: 2️⃣ 4️⃣ 5️⃣ 3️⃣ 1️⃣ 🔼 🔽 🪜',
  'site:linkedin.com/games/mini-sudoku':'Mini Sudoku #486 | 0:58 with no hints ✏️', 'site:linkedin.com/games/patches':'Patches #268 | 0:43 🧶\nWith no hints & 5 redraws', 'site:linkedin.com/games/wend':'Wend #185 | 0:44 🌀\nWith no hints & 1 backtrack', 'site:linkedin.com/games/sumbreak':'Sumbreak #23 | 0:41 🔢\nWith 8 backtracks.',
  crossword:'I solved the Monday 12/7/2026 New York Times Daily Crossword in 32:34!', framed:'Framed #1734\n🎥 🟥 🟥 🟩 ⬛ ⬛ ⬛', bandle:'Bandle #1287 3/6\n⬛⬛🟩⬜⬜⬜\nFound: 21/24 (87.5%)', tradle:'#Tradle #1400 4/6\n🟩🟩🟩🟩⬜\n🟩🟩🟩🟨⬜\n🟩🟩🟩🟩🟨\n🟩🟩🟩🟩🟩',
  waffle:'#waffle1786 2/5\n\n🟩🟩🟩🟩🟩\n🟩⭐🟩⬜🟩\n🟩🟩🟩🟩🟩\n🟩⬜🟩⭐🟩\n🟩🟩🟩🟩🟩', globle:'🌎 Dec 24, 2026 🌍\n🔥 1 | Avg. Guesses: 18.4\n⬜🟧🟧🟧🟨🟨🟥🟥\n🟥🟧🟥🟥🟩 = 13\n#globle', quordle:'🙂 Daily Quordle 1781\n5️⃣7️⃣\n4️⃣6️⃣',
  contexto:'I played contexto.me #1068 and got it in 39 guesses and 5 hints.\n\n🟩🟩🟩🟩🟩🟩 27\n🟨 5\n🟥🟥🟥 12', 'site:nytimes.com/games/pips':'Pips #479 Easy 🟢\n0:16 🍪', 'site:daily-games.app/play/dead-on':'Dead On #51\nTarget 4.460s 🟥🟥🟨\nBest: 0.194s early (Good)',
  'site:playdaily.org/noillirk':'Noillirk 🎈 The Daily Climb · No. 75 · 105m\n\n🟦🟥🟦🟩🟩🟧🟦', 'site:jetish.com/play':'Plain #53 ✈️ 3,015 m\n🎯🟨🟨🟥🟥🟥🟥', 'site:cliffle.net':'Cliffle #33 · 10 m · 🔥 1\n✗ · 7 · ✗ · 4 · ✗ · ✗ · 7',
  'site:playseldom.com':'Seldom #234\n\nName a musical instrument you blow into\n…\nScore 335 · no misses', 'site:spotle.io':'Spotle #677🎧\n⬜⬜⬜⬜⬜⬜⬜🟩', 'site:krillion.io':'Krillion #145 🦐\n385\n\n🏮🫧⬛🦑🏮🦑🏮', 'site:betweenle.com':'Betweenle 1365 - 3/5:\n\n🏆🏆🏆',
  'site:maptap.gg':'www.maptap.gg December 14\n91👑 80👏 97🔥 6👽 80🤗\nFinal score: 623', 'site:headcountgame.com':'Headcount #48 🏠 · 73 points\n🌔🌔🌔🌓🌔', 'site:fermi.gg':'Fermi · No. 148\n01 ↓ 2.41×\n02 ↑ 7.00×\n03 ↑ 3.80×\n─────────\n4.00× score · top 46%',
  'site:just3golf.com':'Just3Golf Dec 28, 2026\n13 strokes, par 12 (+1)\n\n🟩🟩🟩🟩\n🟩🟩🟩🟥\n🟩🟩🟩🟩🟩', 'site:closest2thepin.app':'⛳ Closest To The Pin · Dec 24\n🏈 NFL: 100\n🏀 NBA: 80\n⚾ MLB: 98\nTotal: 278 / 300', 'site:hankgreen.com/smush':'www.hankgreen.com/smush · 24 Dec\n407 pts · ★★ pangram first',
  'site:smalluniverse.io':'SMALLUNIVERSE #48 🔭\n986 - 3 connections\n🚀🌑🌑🌕\nTop 2%', 'site:inkwellgames.com/games/stars':'Inkwell Games - Stars\nMonday, December 14\n⭐ 4:32 🎯 a perfect game', 'site:elect.horse':'elect.horse Day 53 · Normal\n🐴 Horse wins · ⏱️ 1:23 · 💡 no hints',
  'site:poople.io':'Poople #487 5/5\n⬜⬜⬜⬜\n🟫⬜⬜⬜\n🟫🟫⬜⬜\n🟫🟫🟫🟫', 'site:dailyorbs.com':'DailyOrbs December 15 2026\n🔵🔵💙🔵🟢💚🟢💚🟢🏆', 'site:weddlegame.com':'Weddle Classic 2026-12-16 5/8\n⬛⬛⬛🟨⬛⬛\n⬛⬛🟩🟩⬛⬛\n⬛🟨🟩🟨⬛🟨\n⬛🟨🟩⬛🟨🟩\n🟩🟩🟩🟩🟩🟩'
};
PRESETS.forEach(p => { if (EG[p.id]) p.eg = EG[p.id]; });

const presetById = id => PRESETS.find(p => p.id === id) || null;
// Built-in games we can't score yet: no rule, and nothing to read a result with.
const canScore = p => !!p && ((p.scoring && p.scoring.type !== 'done') || !!p.read);
const detectPreset = t => PRESETS.find(p => p.detect && p.detect.test(t)) || null;

// The score function for one tile: p = the preset it's built on (or null), sc = { type, n } its rule,
// custom = the tile has its own rule (so the preset's special reader is skipped). Returns
// { points, detail, work, cmp, kind } or null when nothing in the text reads as a score (nothing is saved then).
function makeScore(p, sc, custom){
  p = p || {}; sc = sc && hasRule(sc.type) ? sc : { type:'done' };
  const R = RULES[sc.type], n = Math.max(1, +sc.n || R.def || 1), man = !custom && p.manual;
  return (text, manual) => {
    if (text && p.read && !custom) { const r = p.read(text); if (r) return { cmp:r.points, ...r, kind:r.kind || 'read:' + p.id }; }
    if (sc.type === 'done') return null; // no rule to fall back on: a paste without a score is worth nothing
    if (text && sc.type === 'strokes') { const gr = golfRead(text, n); if (gr) return gr; }
    let v = text ? R.parse(text, n) : undefined;
    if (v != null && sc.type === 'time' && !R.ok(v, n)) v = undefined; // 28 hours and more is not a real time
    if (v === undefined && man && manual !== '' && manual != null && !isNaN(+manual)) return man.ok(+manual) ? man.score(+manual) : null;
    if (v === undefined && manual !== '' && manual != null && !isNaN(+manual)) { const m = +manual; if (!R.ok(m,n)) return null; v = R.fromManual(m); }
    if (v === undefined) return null;
    // Points where lower is better (sc.low): a total of what you lost, out of the most you could lose.
    if (sc.type === 'points' && sc.low) { const points = clamp(Math.round((n - v) / n * 100), 0, 100);
      return { points, detail:`${v} (lower is better)`, work:`(${n} − ${v}) ÷ ${n} × 100 = ${points}`, cmp:clamp(1 - v / n, 0, 1), kind:'points' }; }
    const points = clamp(Math.round(R.pts(v,n)),0,100);
    const cmp = sc.type === 'guesses' ? -(v == null ? 99 : v) : sc.type === 'points' ? v / n : -v; // bigger is better
    return { points, detail:R.fmt(v,n), work:R.work(v,n,points), cmp, kind:sc.type, ...(sc.type === 'points' && v > n ? { over:true } : {}) };
  };
}

// ---------- Learning from many results ----------
// A result's shape with the specifics taken out, so two games that share the same way can be matched:
// "Perceptle #143 - F (38)" and "Otherle #9 - B (71)" both become "w #9 - w (9)". Numbers -> 9, words -> w,
// emoji and coloured squares -> e. The first four lines are enough.
function formatSig(raw){
  return strip(raw).split('\n').map(l => l.trim()).filter(Boolean).slice(0, 4).map(l => l
    .replace(/\d[\d,.]*/g, '9').replace(/\p{L}[\p{L}'’]*/gu, 'w')
    .replace(/[\p{Extended_Pictographic}⬛⬜\u{1F7E5}-\u{1F7EB}️⃣‍]+/gu, 'e')
    .replace(/\s+/g, ' ').replace(/\b(w)( w)+\b/g, 'w').replace(/e( ?e)+/g, 'e').trim()).join(' / ').slice(0, 120);
}

// Works out a game's rule from all its pasted results at once (newest first is fine). Every result votes for a rule;
// the most common wins. "Out of how many" comes from the results when they show it; when they don't (only "265 pts"),
// it's the larger of the page's maximum (hint) and the best score anyone has posted, rounded up.
// Golf par is never fixed here: it's read from each day's result. Time games get a target from how people do:
// about 60% of the middle time, so a typical result scores around 60.
// Returns { type, n, conf, support, total, read } or null. read = share of the results the rule can score.
function ruleFromSamples(texts, hint){
  const xs = (texts || []).map(String).filter(t => t.trim().length >= 3).slice(0, 300);
  const reads = xs.map(ruleFromShare).filter(Boolean);
  if (!reads.length) return null;
  const tally = {};
  for (const r of reads) { const k = r.type; (tally[k] = tally[k] || { n:0, conf:0 }); tally[k].n++; tally[k].conf += r.conf; }
  const [type, T] = Object.entries(tally).sort((a, b) => b[1].n - a[1].n || b[1].conf - a[1].conf)[0];
  const mine = reads.filter(r => r.type === type), mode = a => { const c = {}; a.forEach(v => c[v] = (c[v] || 0) + 1); return +Object.entries(c).sort((x, y) => y[1] - x[1] || +y[0] - +x[0])[0][0]; };
  let n;
  if (type === 'points') {
    const shown = mine.filter(r => !r.guessN).map(r => r.n);
    if (shown.length) n = mode(shown);
    else { const best = Math.max(0, ...xs.map(t => pointsValue(t, 0)).filter(v => v != null && isFinite(v)));
      n = hint && hint.type === 'points' ? (+hint.n >= best ? +hint.n : niceMax(best)) : niceMax(xs.length >= 10 ? best : best / .6); }
  } else if (type === 'time') {
    const ts = xs.map(t => RULES.time.parse(strip(t))).filter(v => v > 0 && v < 86400).sort((a, b) => a - b);
    n = ts.length >= 5 ? Math.max(5, Math.round(ts[Math.floor(ts.length / 2)] * .6)) : hint && hint.type === 'time' ? +hint.n : 60;
  } else if (type === 'strokes') n = hint && hint.type === 'strokes' ? +hint.n : mode(mine.map(r => r.n));
  else n = mode(mine.map(r => r.n));
  const sc = { type, n }, f = makeScore(null, sc, true), read = xs.filter(t => f(t)).length / xs.length;
  const share = T.n / reads.length, conf = Math.min(.95, (T.conf / T.n + .03 * Math.min(5, T.n - 1)) * share * (.5 + .5 * read));
  return { type, n, conf:Math.round(conf * 100) / 100, support:T.n, total:xs.length, read:Math.round(read * 100) / 100 };
}

// A first guess from the game's own page (title, description, how-to-play text), used only when no result
// has been pasted yet and no AI is set up. Rough, so low confidence except where the page states it plainly.
function ruleFromPage(p){
  const t = `${p.title || ''} ${p.description || ''} ${p.text || ''}`;
  const words = { two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9, ten:10 };
  let m = t.match(/\b(\d{1,2}|six|five|four|eight|ten)\s+(?:tries|guesses|attempts|chances)\b/i);
  if (m) { const n = words[m[1].toLowerCase()] || +m[1]; if (n >= 2 && n <= 20) return { type:'guesses', n, conf:.6, why:`The page says ${m[0]}.` }; }
  m = t.match(/\bpar\s*(?:of\s*)?(\d{1,2})\b/i);
  const golf = /\bgolf\b|⛳/i.test(t), golfTalk = /\b(par|strokes?|holes?|birdies?|bogeys?|fairway|putts?)\b/i.test(t);
  if (golf && golfTalk) {
    const holes = t.match(/\b(\d{1,2}|nine|eighteen|three|one|single)[\s-]*holes?\b/i);
    const hn = holes ? ({ nine:9, eighteen:18, three:3, one:1, single:1 })[holes[1].toLowerCase()] || +holes[1] : 1;
    return { type:'strokes', n:m ? +m[1] : hn > 1 ? hn * 4 : 3, conf:.85, why:`A golf game${hn > 1 ? ` (${hn} holes)` : ''}: strokes against each day's par, read from your result.` };
  }
  if (m || /\b(strokes|golf)\b/i.test(t)) return { type:'strokes', n:m ? +m[1] : 3, conf:.6, why:'The page talks about strokes and par.' };
  // "A perfect Rush is 700 points", "up to 1,000 points", "maximum score of 50", "7 prompts, up to 100 points each".
  const P = '(\\d{1,3}(?:,\\d{3})+|\\d{1,6})';
  m = t.match(new RegExp(`\\b(?:perfect|max(?:imum)?|top|highest|best possible)\\b[^.!?\\n]{0,40}?\\b(?:is|of|=|:)\\s*${P}\\s*(?:points?|pts)?\\b`, 'i'))
    || t.match(new RegExp(`\\b${P}\\s*(?:points?|pts)\\s*(?:is|=)?\\s*(?:a\\s+)?(?:perfect|max(?:imum)?|the most|possible)\\b`, 'i'))
    || t.match(new RegExp(`\\bup to\\s*${P}\\s*(?:points?|pts)\\b(?!\\s*(?:each|per|a|an|for each)\\b)`, 'i'))
    || t.match(new RegExp(`\\bscore\\s+out of\\s*${P}\\b`, 'i'));
  if (m && num(m[1]) > 1) return { type:'points', n:num(m[1]), conf:.7, why:`The page says ${m[0].trim().slice(0, 80)}.` };
  // "7 prompts ... up to 100 points each" -> 700
  const each = t.match(new RegExp(`\\b(\\d{1,2}|seven|five|six|ten|eight|three|four)\\s+(?:prompts|questions|rounds|clues|puzzles|categories|levels)\\b[^.!?]{0,120}?\\b(?:up to|max(?:imum)?(?: of)?)\\s*${P}\\s*(?:points?|pts)\\s*(?:each|per|a)\\b`, 'i'));
  if (each) { const k = words[each[1].toLowerCase()] || +each[1], v = num(each[2]); if (k > 1 && v > 0) return { type:'points', n:k * v, conf:.65, why:`The page says ${k} rounds of up to ${v} points.` }; }
  m = t.match(/\bout of (\d{1,5})\b/i);
  if (m && +m[1] > 1) return { type:'points', n:+m[1], conf:.5, why:`The page mentions a score ${m[0]}.` };
  if (/\b(timer|stopwatch|as fast as|fastest time|beat the clock|against the clock)\b/i.test(t)) return { type:'time', n:60, conf:.45, why:'The page talks about a timer.' };
  if (/\b(points?|pts)\b/i.test(t) && /\bscore\b/i.test(t)) return { type:'points', n:100, conf:.35, why:'The page talks about points.' };
  return { type:'done', n:0, conf:.3, why:"Couldn't tell how it scores from the page." };
}

root.DGS = { clamp, fmtT, strip, guessPts, r1, RULES, hasRule, ruleText, catKey, golfRead, ruleFromShare, pointsValue, niceMax,
  PRESETS, presetById, detectPreset, canScore, combineRaw, pipsParts, makeScore, formatSig, ruleFromSamples, ruleFromPage, version:'2026-12-28' };
})(typeof globalThis !== 'undefined' ? globalThis : this);
