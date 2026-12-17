# Daily reminders (backend only, not live)

A once-a-day email for players who turn it on: which of their games they still haven't logged today, their streak,
and one random game from the shared library to try. Built Dec 17 on Ben's ask; **nothing is live**.

| Piece | File | State |
|---|---|---|
| Settings, log, "who is due", unsubscribe | `db/reminders.sql` | Written and tested locally. **Not run on the live database.** |
| Sending job + unsubscribe link | `index.ts` | Written. **Not deployed.** Dry run unless `REMINDERS_LIVE=yes` and a sender key are set. |
| Email wording | `message.ts` | Tested by `tests/reminders-check.mjs` (runs in the Scoring check). |
| On/off switch on the site | — | **Not built.** Calls `set_reminder_prefs(true, '19:00', <browser time zone>)`. |

## Who gets one, and when
Reminders on, and it's past their chosen local time (default 7 PM, their own time zone), and none sent yet that
day, and at least one game on their list isn't logged today, and they logged something in the last 14 days, and
their email is confirmed. At most one a day (enforced in the database). After 3 failed sends it stops for the day.

## The game to try
Random from the shared library, but the same one all day for each player. Only games at least 3 players use and
the library is confident about (≥ 0.6), never one already on the player's list. Players can turn this line off.

## To make it live (each step needs Ben's yes)
1. Run `db/reminders.sql` on Supabase.
2. Email sender. Supabase's built-in email only sends sign-in mail (a few an hour), so it can't send these.
   Suggested: Resend (resend.com). Add `dailygamestack.com` there and put its DNS records (SPF/DKIM) in Cloudflare.
   Their free plan is about 3,000 emails a month / 100 a day; paid starts around $20/month for 50,000. Any sender
   with an HTTPS API works; only `sendResend()` in `index.ts` would change.
3. Deploy `send-reminders` (Verify JWT off) with secrets `REMINDERS_CRON_SECRET`, `RESEND_API_KEY`, `REMINDER_FROM`.
   Test with `REMINDERS_LIVE` unset: POST with the secret returns previews and sends nothing.
4. Schedule it every 15 minutes (pg_cron snippet at the bottom of `db/reminders.sql`).
5. Add the on/off switch and time picker in Me > Settings, then set `REMINDERS_LIVE=yes`.
