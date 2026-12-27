// Checks the daily reminder email and texts (supabase/functions/send-reminders/message.ts and texts.ts).
// Run: node tests/reminders-check.mjs   (Node 22.18+ reads the .ts files directly.)
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { buildEmail } from '../supabase/functions/send-reminders/message.ts';
import { buildText, buildNudgeText, buildConfirmText, cleanName, firstWord, cleanPhone, twilioSignature, same, twiml, CONSENT_TEXT, STOP_LINE }
  from '../supabase/functions/send-reminders/texts.ts';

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

// ---------- Texts ----------
const site = 'https://dailygamestack.com';
let t = buildText({ ...base, phone: '+15551234567' }, site);
assert.equal(t.to, '+15551234567');
assert.equal(t.body, 'Daily Game Stack: 2 games left today: Connections and Dialed. Keep your 9-day streak going! https://dailygamestack.com Reply STOP to opt out.');
assert.ok(t.body.length <= 160, `reminder text fits one text (${t.body.length})`);
t = buildText({ ...base, phone: '+15551234567', streak: 0, games_left: [{ id: 'wordle', name: 'Wordle', url: null }] }, site);
assert.equal(t.body, 'Daily Game Stack: Wordle is still waiting for you today. https://dailygamestack.com Reply STOP to opt out.');
t = buildText({ ...base, phone: '+1', games_left: ['Alpha Puzzle Deluxe','B','C','D'].map(n => ({ id: n, name: n, url: null })) }, site);
assert.match(t.body, /4 games left today: Alpha Puzzle Deluxe, B and C and 1 more\./);
// Every text says who it's from and how to stop.
for (const body of [t.body, buildNudgeText('Ann', 'Family', 'g1', site), buildConfirmText()]) {
  assert.ok(body.startsWith('Daily Game Stack: '), body);
  assert.ok(/\bSTOP\b/.test(body), body);
}
assert.ok(buildConfirmText().length <= 320);
assert.match(CONSENT_TEXT, /Msg & data rates may apply/); assert.match(CONSENT_TEXT, /STOP/);

// Nudge texts: fixed words, the group's link, and no links smuggled in through names.
assert.equal(buildNudgeText('Ann Lee', 'Family', '10000000-0000-0000-0000-000000000001', site),
  'Daily Game Stack: Ann Lee nudged Family to play today. https://dailygamestack.com/#group/10000000-0000-0000-0000-000000000001 Reply STOP to opt out.');
const sneaky = buildNudgeText('Win cash at bit.ly/x9 now', 'https://evil.example/go www.spam.com', 'g', site);
assert.ok(!/bit\.ly|evil|spam\.com/.test(sneaky), sneaky);
assert.match(sneaky, /nudged your group to play today/);
assert.equal(cleanName('Free iPhone visit WIN.COM today'), 'Free iPhone visit today');
assert.equal(cleanName('A very long name that goes on and on', 12), 'A very long…');
assert.equal(cleanName(null), '');
assert.equal(buildNudgeText('', null, 'g', site).split(' nudged')[0], 'Daily Game Stack: Someone');

// Incoming texts.
assert.equal(firstWord(' yes! '), 'YES'); assert.equal(firstWord('Stop.'), 'STOP'); assert.equal(firstWord('STOP please'), 'STOP');
assert.equal(firstWord(''), ''); assert.equal(firstWord(null), '');
assert.equal(cleanPhone('+15551234567'), '+15551234567'); assert.equal(cleanPhone('5551234567'), ''); assert.equal(cleanPhone('+1 555'), '');

// Twilio's signature: same answer as Node's own HMAC-SHA1 over url + sorted fields.
const params = { From: '+15551234567', Body: 'YES', To: '+18005551212', MessageSid: 'SM123' };
const hook = 'https://x.supabase.co/functions/v1/send-reminders?sms=inbound';
const expect = createHmac('sha1', 'secret-token').update(hook + Object.keys(params).sort().map(k => k + params[k]).join('')).digest('base64');
assert.equal(await twilioSignature('secret-token', hook, params), expect);
assert.notEqual(await twilioSignature('other-token', hook, params), expect);
assert.ok(same('abc', 'abc') && !same('abc', 'abd') && !same('', '') && !same('ab', 'abc'));
assert.equal(twiml(), '<?xml version="1.0" encoding="UTF-8"?><Response></Response>');
assert.match(twiml('Hi & <bye>'), /<Message>Hi &amp; &lt;bye&gt;<\/Message>/);
assert.ok(STOP_LINE.includes('STOP'));

// The box on the site must show the same words that the database keeps as the player's consent.
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
assert.ok(html.includes(`const TEXT_CONSENT = '${CONSENT_TEXT}';`), 'index.html TEXT_CONSENT matches texts.ts CONSENT_TEXT');

console.log('Reminder email and text checks passed.');
