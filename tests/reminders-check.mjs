// Checks the daily reminder email (supabase/functions/send-reminders/message.ts). Run: node tests/reminders-check.mjs
// (Node 22.18+ reads the .ts file directly.)
import assert from 'node:assert/strict';
import { buildEmail } from '../supabase/functions/send-reminders/message.ts';

const base = {
  user_id: 'u1', email: 'a@example.com', display_name: 'Ann Lee', local_date: '2026-12-17', tz: 'America/New_York',
  games_left: [{ id: 'connections', name: 'Connections', url: 'https://www.nytimes.com/games/connections' },
               { id: 'site:dialed.gg', name: 'Dialed', url: 'https://dialed.gg' }],
  games_done: 1, games_total: 3, streak: 9,
  try_game: { key: 'framed.wtf', name: 'Framed', url: 'https://framed.wtf', image: null },
  token: '8cc8fc91-5047-4676-9ad5-25cee6b8237d',
};
const fn = 'https://x.supabase.co/functions/v1/send-reminders';

let e = buildEmail(base, 'https://dailygamestack.com', fn);
assert.equal(e.to, 'a@example.com');
assert.equal(e.subject, 'Keep your 9-day streak going: 2 games left today');
assert.match(e.text, /^Hi Ann,/);
assert.match(e.text, /logged 1 of 3 today\. Still to play: Connections and Dialed\./);
assert.match(e.text, /Something new to try: Framed \(https:\/\/framed\.wtf\/\)/);
assert.match(e.text, /Stop these reminders: https:\/\/x\.supabase\.co\/functions\/v1\/send-reminders\?unsub=8cc8fc91/);
assert.ok(e.html.includes('Framed') && e.html.includes('Log your scores'));
assert.equal(e.unsubscribe, `${fn}?unsub=${base.token}`);

// One game left, no streak, no game to try, an email address as the name (never echo it as a first name).
e = buildEmail({ ...base, display_name: 'a@example.com', streak: 0, games_done: 0, games_total: 1, try_game: null,
                 games_left: [{ id: 'wordle', name: 'Wordle', url: null }] }, 'https://dailygamestack.com', fn);
assert.equal(e.subject, 'Wordle is still waiting for you today');
assert.match(e.text, /^Hi,\n/);
assert.doesNotMatch(e.text, /new to try|streak/i);

// Names and links from players are escaped; non-web links are dropped.
e = buildEmail({ ...base, streak: 1, games_left: [{ id: 'x', name: '<img src=x onerror=alert(1)>', url: 'javascript:alert(1)' }],
                 try_game: { key: 'k', name: 'Bad', url: 'data:text/html,hi' } }, 'https://dailygamestack.com', fn);
assert.ok(!e.html.includes('<img src=x') && e.html.includes('&lt;img'));
assert.ok(!e.html.includes('javascript:') && !e.text.includes('javascript:'));
assert.ok(!/new to try/.test(e.text), 'a game to try with a bad link is left out');
assert.match(e.text, /1-day streak/);

// Many games: list the first three, then "and N more".
e = buildEmail({ ...base, games_done: 0, games_total: 5, games_left: ['A','B','C','D','E'].map(n => ({ id: n.toLowerCase(), name: n, url: null })) });
assert.match(e.text, /On your list: A, B and C and 2 more\./);

console.log('Reminder email checks passed.');
