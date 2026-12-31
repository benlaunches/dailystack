// Builds the plain, crawlable pages that Google and Bing read (no JavaScript needed to see them):
// one page per popular game, a list of daily games, How scoring works and FAQ, plus sitemap.xml.
// Run after editing this file:  node seo/build.mjs   (writes into public/; commit the results)
// The app itself stays at / (public/index.html). Keep the scoring facts here in step with public/scoring.js.
import { writeFileSync } from 'node:fs';

const SITE = 'https://dailygamestack.com';
const OUT = new URL('../public/', import.meta.url);
const UPDATED = '2026-12-31';
const GLOBAL_LIVE = false; // keep in step with globalBoard in public/index.html
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const strip = s => String(s).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

const LOGO = '<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="4" y="21.5" width="24" height="8" rx="3" fill="#2f6fed"/><rect x="7" y="12.5" width="23" height="8" rx="3" fill="#f26b4f"/><rect x="2" y="3.5" width="22" height="8" rx="3" fill="#ffc83d"/></svg>';

const CSS = `
@font-face{font-family:Rubik;src:url(/fonts/rubik.woff2) format('woff2');font-weight:300 900;font-display:swap}
:root{color-scheme:light dark;--bg:#f8f5ef;--card:#fff;--ink:#1d1b18;--soft:#625d55;--line:#e6e0d4;--btn:#1d1b18;--btnInk:#fff;--chip:#efe9dd}
@media(prefers-color-scheme:dark){:root{--bg:#131210;--card:#1d1b18;--ink:#f3efe7;--soft:#aaa397;--line:#2f2c27;--btn:#f3efe7;--btnInk:#131210;--chip:#2a2723}}
*{box-sizing:border-box}
html{hanging-punctuation:first last}
:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.6 Rubik,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",sans-serif;-webkit-text-size-adjust:100%}
a{color:inherit;text-underline-offset:3px}
.top{display:flex;align-items:center;justify-content:space-between;gap:12px;max-width:880px;margin:0 auto;padding:16px 20px}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;font-size:19px;letter-spacing:-.01em;text-decoration:none;min-height:44px}
.brand svg{width:30px;height:30px;flex:none}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:0 22px;border-radius:999px;background:var(--btn);color:var(--btnInk);font-weight:700;text-decoration:none;font-size:16px;white-space:nowrap}
.btn.sm{min-height:44px;padding:0 18px;font-size:15px}
main{max-width:880px;margin:0 auto;padding:8px 20px 48px}
.crumbs{font-size:14px;color:var(--soft);margin:8px 0 0}
.crumbs a{display:inline-block;padding:10px 0}
h1{font-size:clamp(30px,6vw,44px);line-height:1.12;letter-spacing:-.025em;margin:6px 0 12px}
.lead{font-size:clamp(18px,2.6vw,20px);color:var(--soft);margin:0 0 22px;max-width:640px}
h2{font-size:23px;letter-spacing:-.015em;margin:40px 0 10px;line-height:1.25}
h3{font-size:18px;margin:22px 0 4px}
p,li{max-width:680px;text-wrap:pretty}
h1,h2,h3{text-wrap:balance}
.card{background:var(--card);border:1px solid var(--line);border-radius:20px;padding:22px 24px;margin:18px 0}
.cta{display:flex;flex-wrap:wrap;align-items:center;gap:12px 18px;margin:0 0 8px}
.cta .note{color:var(--soft);font-size:15px}
table{border-collapse:collapse;width:100%;max-width:560px;font-size:16px;margin:10px 0}
th,td{text-align:left;padding:10px 12px;border-bottom:1px solid var(--line)}
th{font-size:14px;color:var(--soft);font-weight:600}
td:last-child,th:last-child{text-align:right;font-variant-numeric:tabular-nums}
pre{background:var(--chip);border-radius:14px;padding:14px 16px;font:15px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;overflow-x:auto;max-width:560px;white-space:pre-wrap;font-variant-numeric:slashed-zero;hanging-punctuation:none}
.games{list-style:none;padding:0;margin:0;columns:2;column-gap:40px;max-width:none}
.games li{max-width:none;break-inside:avoid}
.games a{display:block;border-bottom:1px solid var(--line);padding:12px 0;text-decoration:none;min-height:44px}
.games a:hover b{text-decoration:underline;text-underline-offset:3px}
.games a b{display:block;font-weight:650}
.games a span{color:var(--soft);font-size:15px}
.games+.cta{margin-top:32px}
.faq{max-width:720px}
details{border-bottom:1px solid var(--line)}
summary{cursor:pointer;font-weight:650;padding:14px 0;min-height:44px;list-style:none;display:flex;align-items:center;justify-content:space-between;gap:16px}
summary::-webkit-details-marker{display:none}
summary::after{content:'';flex:none;width:8px;height:8px;margin-right:4px;border-right:2px solid var(--soft);border-bottom:2px solid var(--soft);transform:translateY(-2px) rotate(45deg)}
details[open]>summary::after{transform:translateY(2px) rotate(-135deg)}
details p{margin:0 0 16px}
.soft{color:var(--soft)}
footer{border-top:1px solid var(--line);margin-top:24px}
footer .in{max-width:880px;margin:0 auto;padding:24px 20px 40px;font-size:15px;color:var(--soft)}
footer nav{display:flex;flex-wrap:wrap;gap:4px 18px;margin-bottom:12px}
footer nav a{display:inline-block;padding:10px 0}
@media(max-width:520px){.top .btn{padding:0 14px}.card{padding:18px}.games{columns:1}}
`;

// ---------- Pages ----------
const GAMES = [
  { slug:'wordle-leaderboard', name:'Wordle', short:'Wordle leaderboard with friends',
    title:'Wordle Leaderboard with Friends · Daily Game Stack',
    desc:'Make a free Wordle leaderboard with your friends. Paste your Wordle result, get a fair score out of 100, and see who wins today, this week and this month.',
    h1:'A Wordle leaderboard for you and your friends',
    lead:'Paste your Wordle result after you play. Daily Game Stack scores it out of 100 and ranks you against your friends, your group chat, or every Wordle player on the site.',
    share:'Wordle 1,628 3/6\n\n⬛🟨⬛⬛🟩\n🟩⬛🟩🟨🟩\n🟩🟩🟩🟩🟩',
    table:[['1/6','100'],['2/6','83'],['3/6','67'],['4/6','50'],['5/6','33'],['6/6','17'],['X/6 (not solved)','0 to 8']],
    scoring:'<p>Every extra guess costs the same, about 17 points. A miss still earns 2 points for each green square in your last row (up to 8), so a near miss beats a blank, but it never beats a solve.</p>',
    extra:'<h2>Why not just compare guesses?</h2><p>Comparing "3/6" in a group chat works for one day. Over a week, people skip days, play at different times and forget who won. Daily Game Stack keeps every result, counts only that day\'s official puzzle, and adds it up so the weekly and monthly winners are clear. Your friends see your pasted grid, so nobody can claim a 2 they didn\'t get.</p>',
    faq:[['How do I share my Wordle score?','When you finish, tap Share in Wordle. That copies your result. Open Daily Game Stack, tap Log a result, and paste. The site reads the puzzle number and your guesses for you.'],
         ['Does a Wordle miss count as zero?','Not quite. An X/6 earns 2 points for each green in your last row, up to 8. The worst solve (6/6) is still worth 17, so solving always beats missing.'],
         ['Can I make a Wordle group with friends?','Yes. Create a group and send the invite link to your group chat. Everyone in the group is ranked on the same board, and you can add other daily games too.']] },
  { slug:'connections-leaderboard', name:'Connections', short:'Connections score tracker',
    title:'Connections Score Tracker & Leaderboard · Daily Game Stack',
    desc:'Track your NYT Connections scores and compare with friends. Paste your result, see your mistakes turned into a score out of 100, and climb the leaderboard.',
    h1:'Track your Connections scores and beat your friends',
    lead:'Paste your Connections grid after you play. Daily Game Stack turns your mistakes into a score out of 100, keeps your history, and ranks you against your friends.',
    share:'Connections\nPuzzle #571\n🟨🟨🟨🟨\n🟩🟦🟩🟩\n🟩🟩🟩🟩\n🟦🟦🟦🟦\n🟪🟪🟪🟪',
    table:[['Solved, no mistakes','100'],['Solved, 1 mistake','75'],['Solved, 2 mistakes','50'],['Solved, 3 mistakes','25'],['Not solved','5 per group found']],
    scoring:'<p>A perfect grid is 100, and each mistake costs 25. If you run out of mistakes, you still get 5 points for every group you found, so finding three groups beats finding none.</p>',
    extra:'<h2>Connections with your group chat</h2><p>Most people already paste their Connections grid into a group chat. Paste it into Daily Game Stack instead (or as well) and the site does the counting: who solved it, who did it with no mistakes, and who has the best week. Add Wordle, Strands and the Mini to the same stack and see one combined score.</p>',
    faq:[['How is a Connections score worked out?','From your pasted grid. Each row of four same-colour squares is a group you found, and each mixed row is a mistake. 0, 1, 2 or 3 mistakes score 100, 75, 50 or 25.'],
         ['What if I don\'t solve Connections?','You get 5 points for each group you found, so a near miss still counts for something.'],
         ['Is this made by the New York Times?','No. Daily Game Stack is an independent score tracker. You play Connections on the New York Times site or app and paste your result here.']] },
  { slug:'strands-leaderboard', name:'Strands', short:'Strands score tracker',
    title:'Strands Score Tracker & Leaderboard · Daily Game Stack',
    desc:'Keep score in NYT Strands with friends. Paste your Strands result, get a score out of 100 based on hints used, and see who tops the leaderboard.',
    h1:'Keep score in Strands with your friends',
    lead:'Strands doesn\'t give you a score, so Daily Game Stack makes one: fewer hints, more points. Paste your result and compare with friends every day.',
    share:'Strands #283\n“Fresh start”\n🔵🔵💡🔵\n🔵🟡🔵🔵',
    table:[['No hints','100'],['1 hint','80'],['2 hints','60'],['3 hints','40'],['4 or more hints','20']],
    scoring:'<p>Every hint (💡) costs 20 points, down to a minimum of 20 for finishing. The spangram and theme words don\'t change the score, so it\'s a fair race on hints alone.</p>',
    extra:'',
    faq:[['How do I share my Strands result?','Finish the puzzle, tap Share, then paste into Log a result on Daily Game Stack.'],
         ['Do hints lower my Strands score?','Yes. Each hint costs 20 points, from 100 with no hints down to a minimum of 20.']] },
  { slug:'mini-crossword-leaderboard', name:'The Mini', short:'Mini Crossword leaderboard',
    title:'NYT Mini Crossword Leaderboard with Friends · Daily Game Stack',
    desc:'Compare Mini Crossword times with friends. Paste your Mini time, get a score out of 100, and see daily, weekly and monthly leaders in one place.',
    h1:'A Mini Crossword leaderboard for your friends',
    lead:'Race your friends on the Mini every day. Paste your time, and Daily Game Stack turns it into a score out of 100 so it adds up with all your other daily games.',
    share:'I solved the 12/11/2026 New York Times Mini Crossword in 0:42!',
    table:[['0:30 or faster','100'],['0:45','67'],['1:00','50'],['2:00','25']],
    scoring:'<p>The target is 30 seconds. At or under the target scores 100. Slower times score the target divided by your time, so twice the target is 50.</p>',
    extra:'<h2>Why use a score instead of the time?</h2><p>Times are great for one game, but they can\'t be added to Wordle guesses or Connections mistakes. A score out of 100 can. That\'s how Daily Game Stack gives you one number for your whole daily routine.</p>',
    faq:[['How do I log my Mini Crossword time?','After you solve it, tap Share in the Crossword app or site, then paste the message into Log a result.'],
         ['What counts as a good Mini time?','On Daily Game Stack, 30 seconds or faster is a perfect 100. A minute is 50. As more players log results, scores also reflect how your time ranks against everyone else\'s.']] },
  { slug:'pips-leaderboard', name:'Pips', short:'Pips score tracker',
    title:'Pips Score Tracker: Easy, Medium & Hard · Daily Game Stack',
    desc:'Track NYT Pips with friends. Paste your Easy, Medium and Hard results and get one daily score out of 100. See who has the best Pips week.',
    h1:'One daily Pips score from all three puzzles',
    lead:'Pips has three puzzles a day. Paste each one as you finish it, and Daily Game Stack adds them into one score out of 100 for the day.',
    share:'Pips #479 Easy 🟢\n0:24\n\nPips #479 Medium 🟡\n1:12\n\nPips #479 Hard 🔴\n4:05',
    table:[['Easy (target 0:30)','up to 20'],['Medium (target 1:30)','up to 30'],['Hard (target 5:00)','up to 50'],['All three at or under target','100']],
    scoring:'<p>Each puzzle is full marks at or under its target time and half marks at twice the target. Paste them one at a time through the day and they add up. A puzzle you skip earns 0, so playing Hard matters most.</p>',
    extra:'',
    faq:[['Do I have to paste all three Pips puzzles at once?','No. Paste each one after you finish it. The site adds them up for that day, and the newest result for each difficulty wins.'],
         ['What if I only play Easy?','You can earn up to 20 for the day. Medium adds up to 30 and Hard up to 50.']] },
  { slug:'linkedin-games-leaderboard', name:'LinkedIn games', short:'Queens, Tango, Zip & Pinpoint',
    title:'Queens, Tango, Zip & Pinpoint Leaderboard · Daily Game Stack',
    desc:'Compare LinkedIn\'s daily games with friends outside LinkedIn. Paste Queens, Tango, Zip, Crossclimb or Pinpoint results and get one score out of 100.',
    h1:'A leaderboard for Queens, Tango, Zip and Pinpoint',
    lead:'Play LinkedIn\'s daily puzzles, then paste your results here to compare with any friend, whether they\'re your LinkedIn connection or not.',
    share:'Queens #586 | 0:52 👑',
    table:[['Queens (target 0:30)','100 at target'],['Tango (target 0:30)','100 at target'],['Zip (target 0:15)','100 at target'],['Crossclimb (target 1:00)','100 at target'],['Pinpoint (guesses out of 5)','1 guess = 100']],
    scoring:'<p>The timed games score 100 at or under their target and half at twice the target. Pinpoint is scored on guesses: 1 guess is 100 and each extra guess costs 20.</p>',
    extra:'',
    faq:[['Do I need a LinkedIn connection to compare scores?','No. Anyone can join your group on Daily Game Stack with an invite link.'],
         ['Can I mix LinkedIn games with Wordle?','Yes. Every game gets a score out of 100, so your whole daily stack adds up to one total.']] },
  { slug:'daily-golf-games', name:'Daily golf games', short:'Daily golf game scores',
    title:'Daily Golf Game Leaderboard with Friends · Daily Game Stack',
    desc:'Play a daily golf game and compare with friends. Paste your score from any daily golf game and get a fair score against that day\'s par.',
    h1:'A leaderboard for daily golf games',
    lead:'Daily golf games give you one hole or one round a day. Paste your result from any of them, and Daily Game Stack scores it against that day\'s par.',
    share:'⛳ Daily golf #212\nBirdie! 2 strokes (-1), par 3',
    table:[['Even par','50'],['1 under on one hole','65'],['2 under on one hole','80'],['1 over on one hole','35']],
    scoring:'<p>Even par is 50, and each stroke under or over par on a single hole is worth 15. For longer rounds the strokes are spread out (divided by the square root of the number of holes), so a 9-hole round isn\'t worth nine times as much. Par and holes are read from each day\'s result.</p>',
    extra:'<h2>Works with any golf game</h2><p>Paste the address of any daily golf game and Daily Game Stack learns its name, picture and scoring. Players already use it for games like One Shot Golf, Daily Holes and Kinda Hard Golf.</p>',
    faq:[['Which golf games work?','Any daily golf game that gives you a result to share. Paste its address in Add a game and the site sets it up for everyone.'],
         ['Is golf scored the same every day?','Each day is scored against that day\'s par, read from your result, so a tough course doesn\'t punish everyone.']] },
];

const LIST = [
  ['Wordle','Guess the five-letter word in six tries.','/wordle-leaderboard'],
  ['Connections','Sort 16 words into four groups.','/connections-leaderboard'],
  ['Strands','Find the theme words and the spangram.','/strands-leaderboard'],
  ['The Mini','A five-by-five crossword against the clock.','/mini-crossword-leaderboard'],
  ['Pips','Domino logic puzzles: Easy, Medium and Hard.','/pips-leaderboard'],
  ['Queens, Tango, Zip','LinkedIn\'s quick daily logic puzzles.','/linkedin-games-leaderboard'],
  ['Pinpoint, Crossclimb','LinkedIn\'s daily word puzzles.','/linkedin-games-leaderboard'],
  ['Daily golf games','One Shot Golf, Daily Holes and more.','/daily-golf-games'],
  ['Spelling Bee','Make words from seven letters.',''],
  ['Letter Boxed','Use every letter around the box.',''],
  ['The Crossword','The daily New York Times crossword.',''],
  ['Worldle','Name the country from its shape.',''],
  ['Globle','Find the mystery country on the globe.',''],
  ['Tradle','Guess the country from its exports.',''],
  ['Framed','Name the movie from its frames.',''],
  ['Bandle','Name the song as the band joins in.',''],
  ['Nerdle','Wordle with maths equations.',''],
  ['Quordle','Four Wordles at once.',''],
  ['Waffle','Swap letters to fix the grid.',''],
  ['Contexto','Find the secret word by meaning.',''],
  ['Costcodle','Guess the price of a Costco item.',''],
  ['Dialed','Remember a colour and dial it back in.',''],
  ['Krillion, Seldom, Cliffle','Answer games where rare answers win.',''],
];

function shell({ path, title, desc, h1, crumbs, body, ld = [] }) {
  const url = SITE + path;
  const crumbLd = crumbs ? { '@context':'https://schema.org', '@type':'BreadcrumbList', itemListElement:[{ '@type':'ListItem', position:1, name:'Daily Game Stack', item:SITE + '/' }, { '@type':'ListItem', position:2, name:crumbs, item:url }] } : null;
  const lds = [...ld, crumbLd].filter(Boolean).map(o => `<script type="application/ld+json">${JSON.stringify(o)}</script>`).join('\n');
  const nav = [['/', 'Open the app'], ['/daily-games', 'Daily games list'], ['/how-scoring-works', 'How scoring works'], ['/faq', 'FAQ'],
    ...GAMES.map(g => ['/' + g.slug, g.short]), ['/privacy', 'Privacy']];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
<meta name="theme-color" content="#f8f5ef" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#131210" media="(prefers-color-scheme: dark)">
<link rel="preload" href="/fonts/rubik.woff2" as="font" type="font/woff2" crossorigin>
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Daily Game Stack">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${SITE}/og-image.png">
<style>${CSS.trim()}</style>
${lds}
</head>
<body>
<header class="top"><a class="brand" href="/">${LOGO}Daily Game Stack</a><a class="btn sm" href="/">Open the app</a></header>
<main>
${crumbs ? `<p class="crumbs"><a href="/">Daily Game Stack</a> › ${esc(crumbs)}</p>` : ''}
<h1>${esc(h1)}</h1>
${body}
</main>
<footer><div class="in">
<nav aria-label="More from Daily Game Stack">${nav.map(([h, t]) => `<a href="${h}">${esc(t)}</a>`).join('')}</nav>
<p>Daily Game Stack is free and independent. It isn't made by, or affiliated with, The New York Times, LinkedIn or any game it tracks. Game names belong to their owners.</p>
</div></footer>
</body>
</html>
`;
}

const CTA = (note = 'Free. Sign in with Google or email.') => `<div class="cta"><a class="btn" href="/">Start your stack</a><span class="note">${note}</span></div>`;
const HOW = `<h2>How it works</h2>
<p>Add the games you play, either from the popular ones or by pasting any daily game's address. When you finish one, tap Share in the game and paste the result here. The site reads the puzzle, scores it out of 100, and shows who won today, this week and this month among your friends, your groups or everyone.</p>`;
const faqLd = list => ({ '@context':'https://schema.org', '@type':'FAQPage', mainEntity:list.map(([q, a]) => ({ '@type':'Question', name:q, acceptedAnswer:{ '@type':'Answer', text:strip(a) } })) });
const faqHtml = list => `<div class="faq">${list.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${a}</p></details>`).join('\n')}</div>`;

const pages = [];
for (const g of GAMES) {
  const others = GAMES.filter(x => x !== g).map(x => `<li><a href="/${x.slug}"><b>${esc(x.short)}</b><span>${esc(x.desc.split('. ')[0])}.</span></a></li>`).join('');
  const body = `<p class="lead">${esc(g.lead)}</p>
${CTA()}
<h2>How ${esc(g.name)} is scored</h2>
<div class="card">
<table><thead><tr><th>Result</th><th>Score</th></tr></thead><tbody>${g.table.map(([a, b]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join('')}</tbody></table>
${g.scoring}
<p class="soft">That's the starting rule. Once 10 or more players have ${esc(g.name)} results in the last 30 days, your score also reflects how you rank against them. <a href="/how-scoring-works">How scoring works</a></p>
</div>
<h2>What you paste</h2>
<p>Finish the puzzle, tap the game's Share button, and paste the message. For example:</p>
<pre>${esc(g.share)}</pre>
<p>Only official results for that day's puzzle count on the leaderboard, so nobody can type in a better score.</p>
${HOW}
${g.extra}
<h2>Questions</h2>
${faqHtml(g.faq)}
<h2>More daily games</h2>
<ul class="games">${others}</ul>
${CTA('Add ' + esc(g.name) + ' and any other daily game you play.')}`;
  pages.push({ path:'/' + g.slug, file:g.slug + '.html', html:shell({ path:'/' + g.slug, title:g.title, desc:g.desc, h1:g.h1, crumbs:g.short, body,
    ld:[{ '@context':'https://schema.org', '@type':'WebPage', name:g.title, description:g.desc, url:SITE + '/' + g.slug, dateModified:UPDATED, isPartOf:{ '@type':'WebSite', name:'Daily Game Stack', url:SITE + '/' } }, faqLd(g.faq)] }) });
}

// Daily games list
{
  const body = `<p class="lead">The best daily puzzle games, all in one list. Play them, then keep every score in one place with Daily Game Stack and compare with your friends.</p>
${CTA()}
<h2>Popular daily games</h2>
<ul class="games">${LIST.map(([n, d, h]) => `<li>${h ? `<a href="${h}"><b>${esc(n)}</b><span>${esc(d)}</span></a>` : `<a href="/"><b>${esc(n)}</b><span>${esc(d)}</span></a>`}</li>`).join('')}</ul>
<h2>Don't see your game?</h2>
<p>Daily Game Stack works with any daily game. Open the app, tap Add a game and paste the game's web address. The site learns the game's name, picture and how it's scored, and saves it for everyone, so the next player can add it in one tap.</p>
${HOW}
<h2>Why keep your daily games in one place?</h2>
<p>Most people play three to five daily games and share results in a group chat. Daily Game Stack puts all of them on one page with a link to each game, tracks your streaks, and turns every result into a score out of 100, so you get one total for your whole routine and a leaderboard with your friends.</p>`;
  const ld = [{ '@context':'https://schema.org', '@type':'ItemList', name:'Popular daily games', itemListElement:LIST.map(([n], i) => ({ '@type':'ListItem', position:i + 1, name:n })) }];
  pages.push({ path:'/daily-games', file:'daily-games.html', html:shell({ path:'/daily-games', title:'Daily Games List: Wordle, Connections & More · Daily Game Stack',
    desc:'A list of the best daily puzzle games, like Wordle, Connections, Strands, Pips, Queens and daily golf. Track all your scores in one place and compare with friends.',
    h1:'Daily games list', crumbs:'Daily games list', body, ld }) });
}

// How scoring works
const RULES = [
  ['Each game gets a score out of 100', 'Your result is turned into a score from 0 to 100. Every extra try costs the same: Wordle 1/6 is 100, 2/6 is 83, 3/6 is 67, 4/6 is 50, 5/6 is 33, 6/6 is 17 and a miss is 0 to 8. A time twice the target scores 50, and golf at even par is 50 (15 per stroke under or over on one hole). In the app you can tap any score to see the maths.'],
  ['Misses get a little credit', 'A failed puzzle can still earn a few points when the result shows progress, like greens in your last Wordle row or groups found in Connections. It always stays below the worst solve.'],
  ['Scores learn from everyone', 'The rule above is a starting point. Once 10 or more other players have results for a game in the last 30 days, your score also reflects how your result ranks against theirs (the middle result is 50). With 50 or more other players, it\'s purely how you rank. So every game\'s scale gets fairer as more people play.'],
  ['Leaderboard: total points out of the counted games', 'Every counted game is worth up to 100 points, and your total adds up your scores, shown as a total of a maximum (for example 245 of 400 for 4 counted games). Everyone on the board has the same maximum, so a counted game you skip scores 0.'],
  ['When a game counts', 'A game counts on a day when at least 2 of you played it, so a game only you play earns nothing and doesn\'t raise the maximum. Each day\'s puzzle is its own counted game. On the All friends board, only games that at least half of you have in your games count.'],
  ['Friends, groups and global', 'Friends are people who accepted your friend request. Groups rank everyone in a group, friends or not, and you join with an invite link or code. ' + (GLOBAL_LIVE ? 'Global ranks every player on the site, counting only popular games, and shows display names and totals only.' : 'A Global leaderboard for every player on the site is coming soon.')],
  ['Official results only', 'Only results pasted from the game\'s Share button count, and only for that day\'s puzzle. Friends can see the pasted result, so scores stay honest.'],
  ['Ties', 'Highest total first. Ties go to most wins: puzzles where you beat everyone who played. Choose Today, 7 days or 30 days, and all games or a single game.'],
];
{
  const body = `<p class="lead">Every daily game is scored differently: guesses, mistakes, times, strokes. Daily Game Stack turns each result into a score out of 100, so they add up to one fair total.</p>
${CTA()}
${RULES.map(([h, t]) => `<h2>${esc(h)}</h2><p>${esc(t)}</p>`).join('\n')}
<h2>Scores for popular games</h2>
<ul class="games">${GAMES.map(x => `<li><a href="/${x.slug}"><b>${esc(x.name)}</b><span>See the full ${esc(x.name)} score table</span></a></li>`).join('')}</ul>`;
  pages.push({ path:'/how-scoring-works', file:'how-scoring-works.html', html:shell({ path:'/how-scoring-works', title:'How Scoring Works · Daily Game Stack',
    desc:'How Daily Game Stack turns Wordle guesses, Connections mistakes, Mini times and golf strokes into one fair score out of 100, and how the friends leaderboard adds up.',
    h1:'How scoring works', crumbs:'How scoring works', body,
    ld:[{ '@context':'https://schema.org', '@type':'Article', headline:'How scoring works on Daily Game Stack', dateModified:UPDATED, author:{ '@type':'Organization', name:'Daily Game Stack', url:SITE + '/' }, publisher:{ '@type':'Organization', name:'Daily Game Stack', logo:{ '@type':'ImageObject', url:SITE + '/icon-512.png' } }, image:SITE + '/og-image.png', mainEntityOfPage:SITE + '/how-scoring-works' }] }) });
}

// FAQ
const FAQ = [
  ['What is Daily Game Stack?', 'A free website that keeps all your daily games in one place. Add the games you play, paste your result after each one, and compare with friends on a leaderboard.'],
  ['Is it free?', 'Yes. There\'s no paid plan. The site shows a small sponsored game spot.'],
  ['Which games work?', 'Any daily game that lets you share a result. Popular games like <a href="/wordle-leaderboard">Wordle</a>, <a href="/connections-leaderboard">Connections</a>, <a href="/strands-leaderboard">Strands</a>, <a href="/mini-crossword-leaderboard">the Mini</a>, <a href="/pips-leaderboard">Pips</a> and <a href="/linkedin-games-leaderboard">LinkedIn\'s Queens, Tango and Zip</a> are built in, and you can paste the address of any other game to add it.'],
  ['How do I log a result?', 'Finish the game, tap its Share button, then open Daily Game Stack and tap Log a result. On Android you can share straight to Daily Game Stack, and on iPhone a one-time Shortcut does the same.'],
  ['How are scores worked out?', 'Each result becomes a score out of 100, using a rule for that game (guesses, mistakes, time, strokes or points). As more people play a game, scores also reflect how you rank against other players. See <a href="/how-scoring-works">How scoring works</a>.'],
  ['How do I compete with friends?', 'Send a friend request by username, or create a group and share its invite link in your group chat. Friends and groups each get their own leaderboard for today, 7 days and 30 days.'],
  ['Can people cheat?', 'Only results pasted from the game for that day\'s puzzle count, and your friends can see what you pasted. You can\'t type in a score for the leaderboard.'],
  ['Do I need to download an app?', 'No. It works in any browser on your phone or computer. You can add it to your home screen so it opens like an app.'],
  ['Who can see my results?', 'Only your friends and the people in your groups. ' + (GLOBAL_LIVE ? 'The Global board shows display names and point totals only, and you can hide yourself. ' : '') + 'See the <a href="/privacy">privacy page</a>.'],
  ['Is Daily Game Stack part of the New York Times or LinkedIn?', 'No. It\'s an independent score tracker. You play each game on its own site or app and paste your result here.'],
];
{
  const body = `<p class="lead">Quick answers about Daily Game Stack, the free way to track all your daily games and compare with friends.</p>
${CTA()}
${FAQ.map(([q, a]) => `<h2>${esc(q)}</h2><p>${a}</p>`).join('\n')}`;
  pages.push({ path:'/faq', file:'faq.html', html:shell({ path:'/faq', title:'FAQ · Daily Game Stack', desc:'Answers about Daily Game Stack: which daily games work, how scores are worked out, how to compete with friends, and who can see your results.',
    h1:'Frequently asked questions', crumbs:'FAQ', body, ld:[faqLd(FAQ)] }) });
}

for (const p of pages) writeFileSync(new URL(p.file, OUT), p.html);

// Sitemap: the app's home first, then every page above, then privacy.
const urls = [['/', '1.0'], ...pages.map(p => [p.path, p.path === '/daily-games' || p.path === '/how-scoring-works' ? '0.8' : '0.7']), ['/privacy', '0.3']];
writeFileSync(new URL('sitemap.xml', OUT), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(([u, pr]) => `  <url><loc>${SITE}${u}</loc><lastmod>${UPDATED}</lastmod><priority>${pr}</priority></url>`).join('\n')}
</urlset>
`);
writeFileSync(new URL('robots.txt', OUT), `# Daily Game Stack: every page may be read by search engines.
User-agent: *
Allow: /

Sitemap: ${SITE}/sitemap.xml
`);
console.log(`wrote ${pages.length} pages, sitemap.xml (${urls.length} addresses), robots.txt`);
export { pages };
