# Reviewing a new game's scoring

Ben's rule (Dec 10): every game added to Daily Game Stack gets its scoring reviewed. Scoring is locked and the same
for every player (PR 27), so a fix always goes into the shared rule, never into one player's tile.

## Where the list comes from

- `db/review-feed-v11.sql` adds `review_feed()` to the live database: the shared game library with each game's rule,
  example result, result shapes, read rate and last night's audit problems (no player data).
- `.github/workflows/new-games.yml` runs `tests/new-games.mjs` every morning at 10:20 UTC (after the 09:00 UTC
  nightly audit). The run's summary, its `new-games` artifact, and the `NEW_GAMES_JSON {...}` line in the job log (read it with
  `gh api repos/benlaunches/dailystack/actions/jobs/<job id>/logs`) list every game that needs a look.
- A game drops off the list once it is reviewed: a preset in `public/scoring.js`, a real result in
  `tests/fixtures.mjs` with the same rule, or an entry in `tests/reviewed-games.json`. It comes back if its library
  rule changes.

## For each game on the list

1. Read the game's own rules / how-to-play page and, if possible, its share text format.
2. Decide the fair rule with the existing house rules (see `public/scoring.js` and the fixtures):
   - tries out of N: 1 try = 100, even steps down, a fail scores below the worst solve (partial credit for progress);
   - points out of the game's real maximum (from its rules page), lower-is-better with `low:1`;
   - golf: strokes against that day's par, read from the result;
   - time: a target where a typical result scores about 60;
   - percentile ("beat N%") reads as N;
   - never points just for playing (Ben, Dec 28). A result with no score in it isn't saved. If you can't find what the
     game's Share button copies, add a preset with `scoring:{ type:'done' }` and no `read`, put it on the `UNSCORED` list
     in `tests/scoring-check.mjs`, and tell Ben: players then see that it can't be scored yet and can send us a result.
3. Run the example result (and any formats listed) through `makeScore`.
4. If the library rule is right and a real result exists: add it to `tests/fixtures.mjs` with `rule:` and the expected
   points. If no real result exists yet: add the game to `tests/reviewed-games.json` with the rule, date and a one-line
   verdict.
5. If the rule is wrong, or results aren't read: add a preset with id `site:<key>` to `PRESETS` in `public/scoring.js`
   (name, url, colour, scoring, detect, `how`, a `read` function if needed) plus fixtures, and an example of its real share text in `EG`. A preset wins over the
   library everywhere, so no database change is needed. After any `scoring.js` change, the learn-game function needs
   redeploying (see project notes); ask Ben before doing that.
6. `node tests/scoring-check.mjs` must pass. Open a PR, merge it once CI is green, and tell Ben in one or two lines per
   game only what was found or changed. Say nothing when every game was already fine.
