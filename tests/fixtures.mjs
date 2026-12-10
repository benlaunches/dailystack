// Real result formats for every built-in game and every game in the shared library, with the score each must get.
// "real" = pasted by a player on dailygamestack.com (Dec 2026); "site" = the game's own share format.
// Add one whenever a game's format turns up that the site reads wrong, then fix scoring.js until the check passes.
export const RESULTS = [
  // ---- built-in games ----
  { game:'wordle', src:'real', text:'Wordle 1,997 5/6\n\n⬛⬛⬛⬛🟩\n⬛⬛🟨⬛🟩\n🟨⬛⬛⬛🟩\n⬛🟨⬛⬛🟨\n🟩🟩🟩🟩🟩', points:33, detail:'5/6' },
  { game:'wordle', src:'site', text:'Wordle 1,997 1/6\n\n🟩🟩🟩🟩🟩', points:100 },
  { game:'wordle', src:'site', text:'Wordle 1,997 6/6\n\n⬛⬛⬛⬛🟩\n⬛⬛🟨⬛🟩\n🟨⬛⬛⬛🟩\n⬛🟨⬛⬛🟨\n⬛🟩🟩🟩🟩\n🟩🟩🟩🟩🟩', points:17 },
  { game:'wordle', src:'site', text:'Wordle 1,997 X/6\n\n⬛⬛⬛⬛🟩\n⬛⬛🟨⬛🟩\n🟨⬛⬛⬛🟩\n⬛🟨⬛⬛🟨\n⬛🟩🟩🟩🟩\n⬛🟩🟩🟩🟩', points:8, detail:'X/6' },
  { game:'connections', src:'site', text:'Connections\nPuzzle #1,274\n🟨🟨🟨🟨\n🟩🟩🟩🟩\n🟦🟦🟦🟦\n🟪🟪🟪🟪', points:100 },
  { game:'connections', src:'site', text:'Connections\nPuzzle #1,274\n🟨🟩🟨🟨\n🟨🟨🟨🟨\n🟩🟩🟩🟩\n🟦🟪🟦🟦\n🟦🟦🟦🟦\n🟪🟪🟪🟪', points:50 },
  { game:'connections', src:'site', text:'Connections\nPuzzle #1,274\n🟨🟨🟨🟨\n🟩🟦🟩🟩\n🟩🟪🟩🟦\n🟦🟩🟪🟩\n🟪🟦🟩🟦', points:5 },
  { game:'strands', src:'site', text:'Strands #642\n“Over the moon”\n🔵🔵🟡🔵\n🔵🔵', points:100 },
  { game:'strands', src:'site', text:'Strands #642\n“Over the moon”\n💡🔵🔵🟡\n💡🔵🔵🔵', points:60 },
  { game:'mini', src:'site', text:'I solved the 12/7/2026 New York Times Mini Crossword in 0:42!\nhttps://www.nytimes.com/badges/games/mini.html?d=2026-12-07&t=42&c=x&smid=url-share', points:71, detail:'0:42' },
  { game:'crossword', src:'site', text:'I solved the Monday 12/7/2026 New York Times Daily Crossword in 12:34!\nhttps://www.nytimes.com/crosswords/game/daily/2026/12/07', points:100 },
  { game:'dialed', src:'real', text:'Color Memory Game — 32.90/50\n🟨🟨🟧🟥🟨\nhttps://dialedgg.com', points:66, detail:'32.9/50', detect:true },
  { game:'worldle', src:'site', text:'#Worldle #1449 (07.12.2026) 3/6 (100%)\n🟩🟩🟩🟨⬜⬅️\n🟩🟩🟩🟩🟨↗️\n🟩🟩🟩🟩🟩🎉\nhttps://worldle.teuteuf.fr', points:67, detect:true },
  { game:'worldle', src:'site', text:'#Worldle #1449 (07.12.2026) X/6 (92%)\n🟩🟩🟩🟨⬜⬅️\nhttps://worldle.teuteuf.fr', points:7, detect:true },
  { game:'nerdle', src:'site', text:'nerdlegame 1400 3/6\n\n🟪🟩⬛⬛🟪🟪⬛⬛\n🟩🟩🟪🟩⬛🟩🟪🟩\n🟩🟩🟩🟩🟩🟩🟩🟩', points:67, detect:true },
  { game:'costcodle', src:'site', text:'Costcodle #1090 4/6\n⬆️🟥\n⬇️🟨\n⬆️🟨\n✅\nhttps://costcodle.com', points:50, detect:true },
  { game:'pinpoint', src:'site', text:'Pinpoint #580 | 3 guesses\n🤔 🤔 📌 ⬜ ⬜\nlnkd.in/pinpoint.', points:60, detect:true },
  { game:'queens', src:'site', text:'Queens #590 | 1:23 and flawless\nFirst 👑s: 🟦 🟨 🟩\nlnkd.in/queens.', points:54, detect:true },
  { game:'tango', src:'site', text:'Tango #430 | 0:58 and flawless\nFirst 5 placements:\n1️⃣ 🌑\n2️⃣ 🌕\nlnkd.in/tango.', points:100, detect:true },
  { game:'zip', src:'site', text:'Zip #270 | 0:22 🏁\nWith 1 backtrack 🛑\nlnkd.in/zip.', points:100, detect:true },
  { game:'crossclimb', src:'site', text:'Crossclimb #580 | 1:30\n🪜 Ladder climbed\nlnkd.in/crossclimb.', points:100, detect:true },
  { game:'framed', src:'site', text:'Framed #1400\n🎥 🟥 🟥 🟩 ⬛ ⬛ ⬛\n\nhttps://framed.wtf', points:67, detect:true },
  { game:'bandle', src:'site', text:'Bandle #1200 3/6\n⬛🟥🟩⬜⬜⬜\nFound: 93%\n#Bandle #Heardle\nhttps://bandle.app/', points:67, detect:true },
  { game:'tradle', src:'site', text:'#Tradle #1400 4/6\n🟩🟩🟩🟩⬜\n🟩🟩🟩🟨⬜\n🟩🟩🟩🟩🟨\n🟩🟩🟩🟩🟩\nhttps://oec.world/en/games/tradle', points:50, detect:true },
  { game:'waffle', src:'real', text:'#waffle1781 X/5\n\n🟩⬛🟩🟩🟩\n🟩⬜🟩⬜🟩\n🟩🟩🟩🟩🟩\n🟩⬜🟩⬜🟩\n🟩⬛⬛🟩🟩\n\n💔 streak: 0\nwafflegame.net', points:13, detail:'X/5, 18/21 tiles', detect:true },
  { game:'waffle', src:'site', text:'#waffle1781 0/5\n\n🟩🟩🟩🟩🟩\n🟩⬜🟩⬜🟩\n🟩🟩🟩🟩🟩\n🟩⬜🟩⬜🟩\n🟩🟩🟩🟩🟩\n\n🔥 streak: 1\nwafflegame.net', points:20, detect:true },
  { game:'waffle', src:'site', text:'#waffle1781 5/5\n\n🟩🟩🟩🟩🟩\n🟩⭐🟩⭐🟩\n🟩🟩⭐🟩🟩\n🟩⭐🟩⭐🟩\n🟩🟩🟩🟩🟩\n\n🔥 streak: 9\nwafflegame.net #perfectwaffle', points:100, detect:true },
  { game:'globle', src:'site', text:'🌎 Dec 7, 2026 🌍\n🔥 3 | Avg. Guesses: 5.2\n🟧🟥🟩 = 3\n\nhttps://globle-game.com\n#globle', points:88, detect:true },
  { game:'quordle', src:'site', text:'Daily Quordle 1300\n6️⃣5️⃣\n4️⃣7️⃣\nm-w.com/games/quordle/\n⬜⬜⬜🟨⬜ ⬜🟨⬜⬜⬜', points:70, detect:true },
  { game:'contexto', src:'site', text:'I played contexto.me #1200 and got it in 25 guesses and 2 hints.\n\n🟩 5\n🟨 10\n🟥 10', points:49, detect:true },
  { game:'site:krillion.io', src:'real', text:'Krillion #145 🦐\n385\n\n🏮🫧⬛🦑🏮🦑🏮', points:55, detail:'385/700', detect:true },
  { game:'site:krillion.io', src:'real', text:'Krillion #145 🦐\n200\n\n🫧🐟🫧🐟🦑🐟🐟', points:29, detect:true },
  { game:'site:playseldom.com', src:'real', text:'Seldom #231 - BRILLIANT\n\nName a present-day country beginning with D, E or F\n\n🟧 9\n⬜⬜⬜⬜⬜ 50\n⬜⬜⬜ 28\n🟧 6\n⬛⬛⬛⬛⬛ 52\n\nScore 145 · no misses\nplayseldom.com', points:71, detail:'145 (lower is better)', detect:true },
  { game:'site:playdaily.org/noillirk', src:'real', text:"Noillirk 🎈 The Daily Climb · No. 72 · 4,663m\n\n🟦🟨🟧🟨🟦🟥🟥\n\nClimb today's prompts: https://playdaily.org/noillirk", points:100, detect:true, over:true }, // above 700 (Ben set 700 on Dec 10): capped at 100
  { game:'site:playdaily.org/noillirk', src:'real', text:"Noillirk 🎈 The Daily Climb · No. 75 · 105m\n\n🟦🟥🟦🟩🟩🟧🟦\n\nClimb today's prompts: https://playdaily.org/noillirk", points:15, detect:true }, // Ben, Dec 10: out of 700
  { game:'site:jetish.com/play', src:'real', text:'Plain #51 ✈️ 1,829 m\n🟧🟨🟥🟥🟧🟧🟥\nCan you beat me? 👇\nhttps://jetish.com/c/JUQNG9', points:18, detect:true },
  { game:'site:cliffle.net', src:'real', text:'Cliffle #32 · 33 m · 🔥 1\n10 · ✗ · ✗ · 8 · 3 · 7 · 8\ncliffle.net/#beat=32.33', points:47, detail:'33/70', detect:true },
  { game:'costcodle', src:'real', text:"Went full Bulk Buyer on today's Costcodle and walked out $22.49 off the mark!\n\nCostcodle Checkout #30\n1. BUBBLE TEA — off $5.49\n2. HEALTHY NUT — off $10.49\n3. SEED BUNS — off $2.51\n4. BARS ASSORT — off $0.01\n5. & CRACKERS — off $3.99\n\nPlay now at https://www.costcodle.com", points:55, detail:'$22.49 off', detect:true },
  { game:'costcodle', src:'made', text:"Perfect shop! $0.00 off.\n\nCostcodle Checkout #31\n1. A — off $0.00\n2. B — off $0.00\n3. C — off $0.00\n4. D — off $0.00\n5. E — off $0.00\n\nPlay now at https://www.costcodle.com", points:100, detail:'$0.00 off', detect:true },
  { game:'costcodle', src:'real', text:"Today's Costcodle had me hunting free samples with a $36.50 total off!\n\nCostcodle Checkout #28\n1. GREEN BEANS — off $18.01\n2. TUNA WATER — off $2.99\n3. SMO VARIETY — off $0.01\n4. ENERGY BARS — off $6.50\n5. CREAMER L — off $8.99\n\nPlay now at https://www.costcodle.com", points:27, detail:'$36.50 off', detect:true },
  // Pips: one score from Easy (20), Medium (30), Hard (50), by time. Real share texts (forums, Nov-Dec 2026).
  { game:'site:nytimes.com/games/pips', src:'real', text:"Pips #479 Easy 🟢\n0:16 🍪", points:20, detail:'🟢 0:16 · 🟡 – · 🔴 –', detect:true },
  { game:'site:nytimes.com/games/pips', src:'real', text:"Pips #479 Easy 🟢\n0:16 🍪\n\nPips #479 Medium 🟡\n1:50\n\nPips #479 Hard 🔴\n10:50", points:68, detail:'🟢 0:16 · 🟡 1:50 · 🔴 10:50', detect:true },
  { game:'site:nytimes.com/games/pips', src:'real', text:"Pips #456 Easy 🟢 0:18 🍪\nPips #456 Medium 🟡 3:34\nPips #456 Hard 🔴 5:27", points:79, detect:true },
  { game:'site:nytimes.com/games/pips', src:'site', text:'Pips #436 Hard 🔴\n3:01', points:50, detail:'🟢 – · 🟡 – · 🔴 3:01', detect:true },
  { game:'site:nytimes.com/games/pips', src:'site', text:'Pips #437 Easy 🟢\n0:20 🍪\nPips #437 Medium 🟡\n0:51\nPips #437 Hard 🔴\n10:40', points:73, detect:true },
  { game:'site:nytimes.com/games/pips', src:'real', text:"Pips #456 Hard 🔴\n1:27:37", points:3, detail:'🟢 – · 🟡 – · 🔴 1:27:37', detect:true },
  // ---- library games (scored by their library rule) ----
  { game:'site:kegillion.io', rule:{ type:'points', n:700 }, src:'real', text:'Kegillion #36: 265 pts\n🟥🟥🟨🟨🟫🟩🟫', points:38, detail:'265/700' },
  { game:'site:kegillion.io', rule:{ type:'points', n:700 }, src:'real', text:'Kegillion #36: 150 pts\n🟫🟫🟩🟫🟥🟫🟫', points:21 },
  { game:'site:perceptle.com', rule:{ type:'points', n:100 }, src:'real', text:'Perceptle #143 - F (38)\n🔢 10  🎯 6  📐 98  🥁 2  ✂️ 73\nhttps://perceptle.com', points:38 },
  { game:'site:perceptle.com', rule:{ type:'points', n:100 }, src:'real', text:'Perceptle #143 - D (48)\n🔢 4  🎯 97  📐 98  🥁 16  ✂️ 23\nhttps://perceptle.com', points:48 },
  { game:'site:dailyholes.com', rule:{ type:'strokes', n:3 }, src:'real', text:'Daily Holes — Round #341\nCraghill Links · -4 (33)\n⬜🟩🟩\n⬜⬜🟩\n🟩⬜⬜\nLongest 298 yds · 5/16 pured\nhttps://dailyholes.com/?beat=-4&d=2026-12-07&by=Calm+Bogey+64', points:70, detail:'33 strokes (-4, par 37)' },
  { game:'site:dailyholes.com', rule:{ type:'strokes', n:3 }, src:'real', text:'Daily Holes — Round #341\nCraghill Links · -5 (32)\n⬜🟩🟩\n⬜⬜🟩\n🟩⬜🟩\nLongest 292 yds · 7/18 pured\nhttps://dailyholes.com/?beat=-5&d=2026-12-07&by=Steady+Divot+18', points:75 },
  { game:'site:1shotgolf.com', rule:{ type:'strokes', n:5 }, src:'real', text:'One Shot Golf #10 ⛳ Jasmine Climb\nBirdie · 4 on a par 5 (1 under)\n🟩🟩🟨⬜⛳\nhttps://1shotgolf.com', points:65 },
  { game:'site:1shotgolf.com', rule:{ type:'strokes', n:5 }, src:'real', text:'One Shot Golf #10 ⛳ Jasmine Climb\nPar · 5 on a par 5 (even)\n🟩🟥🟩🟥🟩⛳\nhttps://1shotgolf.com', points:50 },
  { game:'site:dailytens.com', rule:{ type:'points', n:10 }, src:'real', text:'DailyTens #945\n\n 🏆 🏆\n 🏆 🏆\n 🏆 🏆\n 🏆 ❌\n 🏆 🏆\n\nhttps://dailytens.com/?ref=2178698', points:90, detail:'9/10' },
  { game:'site:dailytens.com', rule:{ type:'points', n:10 }, src:'real', text:'DailyTens #945\n\n 🏆 ❌\n 🏆 ❌\n 🏆 ❌\n 🏆 🏆\n 🏆 🏆\n\nhttps://dailytens.com/?ref=2178699', points:70 },
  { game:'site:timeguessr.com', rule:{ type:'points', n:50000 }, src:'real', text:'TimeGuessr #1286 — 26,941/50,000\n\n1️⃣ 🏆5,814 · 📅 3y · 🌍 1722.0mi\n2️⃣ 🏆5,207 · 📅 23y · 🌍 188.6mi\n3️⃣ 🏆5,637 · 📅 27y · 🌍 18.5mi\n4️⃣ 🏆510 · 📅 36y · 🌍 5412.1mi\n5️⃣ 🏆9,773 · 📅 2y · 🌍 5.9mi\n\nhttps://timeguessr.com', points:54, detail:'26,941/50,000' },
  { game:'site:cutoff101.com', rule:{ type:'points', n:100 }, src:'real', text:"Beat 10% of players on today's Cutoff. Your turn.\nhttps://cutoff101.com/s/xvqwz7nqnj", points:10 },
  { game:'site:headcountgame.com', rule:{ type:'points', n:100 }, src:'real', text:'Headcount #48 🏠 · 73 points\n🌔🌔🌔🌓🌔\nbeat 57% of the party\nhttps://headcountgame.com/?vs=T.73.48.xwxvg', points:57 },
];

// What a brand-new game must be set up as from its first pasted result alone (no page, no library).
export const FIRST_RESULT = [
  { text:'DailyTens #945\n\n 🏆 🏆\n 🏆 🏆\n 🏆 🏆\n 🏆 ❌\n 🏆 🏆\n\nhttps://dailytens.com/?ref=2178698', type:'points', n:10 },
  { text:'TimeGuessr #1286 — 26,941/50,000\n\n1️⃣ 🏆5,814 · 📅 3y\n2️⃣ 🏆5,207 · 📅 23y', type:'points', n:50000 },
  { text:"Beat 10% of players on today's Cutoff. Your turn.\nhttps://cutoff101.com/s/xvqwz7nqnj", type:'points', n:100 },
  { text:'Headcount #48 🏠 · 73 points\n🌔🌔🌔🌓🌔\nbeat 57% of the party', type:'points', n:100 },
  { text:'Kegillion #36: 265 pts\n🟥🟥🟨🟨🟫🟩🟫', type:'points' },
  { text:'Perceptle #143 - F (38)\n🔢 10  🎯 6  📐 98  🥁 2  ✂️ 73\nhttps://perceptle.com', type:'points', n:100 },
  { text:'Krillion #145 🦐\n200\n\n🫧🐟🫧🐟🦑🐟🐟', type:'points' },
  { text:'Daily Holes — Round #341\nCraghill Links · -4 (33)\n⬜🟩🟩\nLongest 298 yds · 5/16 pured', type:'strokes', n:37 },
  { text:'One Shot Golf #10 ⛳ Jasmine Climb\nBirdie · 4 on a par 5 (1 under)', type:'strokes', n:5 },
  { text:'Color Memory Game — 32.90/50\n🟨🟨🟧🟥🟨\nhttps://dialedgg.com', type:'points', n:50 },
  { text:'Somegame #12 3/6\n⬛🟨🟩⬛⬛\n🟩🟩🟩🟩🟩', type:'guesses', n:6 },
  { text:'Speedgame #88 | 1:23 🏁', type:'time' },
];

// What a game's own page must set it up as, when no result has been pasted yet (no AI).
export const PAGES = [
  { title:'Kegillion: The Daily College Party Trivia Game', text:'Each answer lands in a rarity tier. TierPoints Freshman 10 Pledge 15 One in a Beauty (the rarest pick) 100. A perfect Rush is 700 points. Each prompt has one hand-picked answer.', type:'points', n:700 },
  { title:'Krillion', text:'7 prompts, up to 100 points each. The rarer your answer, the more you score.', type:'points', n:700 },
  { title:'Daily Holes', text:'A daily golf game. Nine holes, par changes every day. Fewest strokes wins.', type:'strokes' },
  { title:'Somedle', text:'Guess the word in six tries.', type:'guesses', n:6 },
];
