# Daily reminders by text and email, and group nudge texts (not live)

Built on Ben's asks: email reminders (Dec 17) and text reminders with an unsubscribe system and nudge texts (Dec 27).
**Nothing is live.** The site hides it all until `texts.enabled` is set to `true` in `public/index.html`.

| Piece | File | State |
|---|---|---|
| Settings, opt-in, STOP list, "who is due", nudge targets | `db/reminders.sql` | Tested on a local copy of the database. **Not run on the live database.** |
| Sending job, Twilio replies, email unsubscribe link | `index.ts` | Written and type-checked. **Not deployed.** Dry run unless `REMINDERS_LIVE=yes` and a sender is set. |
| Text wording | `texts.ts` | Tested by `tests/reminders-check.mjs` (runs in the Scoring check). |
| Email wording | `message.ts` | Same tests. |
| Text reminders switch, sign-up box, Games page card, nudge texts | `public/index.html` | Built. Hidden until `texts.enabled: true`. |

## How texts work
- **Opt-in only.** A player ticks an unticked box (at sign-up, in "One last step", or in Me > Text reminders). The exact
  words they agreed to and the time are saved. A phone number given at sign-up is not consent, so nobody who signed up
  before this is texted unless they turn it on.
- **Reply YES.** We send one text asking them to reply YES. Nothing else goes to that number until YES comes back from
  it. That also protects against mistyped numbers.
- **Reminder:** one text a day at the player's chosen time (default 7 PM, their own time zone), only if they still have
  games to play today and they played something in the last 14 days. Example:
  `Daily Game Stack: 2 games left today: Connections and Dialed. Keep your 9-day streak going! https://dailygamestack.com Reply STOP to opt out.`
- **Nudge text:** when someone taps Nudge on a group, members with texts on who haven't played today get
  `Daily Game Stack: Ann nudged Family to play today. https://dailygamestack.com/#group/... Reply STOP to opt out.`
  At most one nudge text per person per day. Only these fixed words go out (names have links stripped), never the
  message the nudger typed for their group chat.
- **Unsubscribe:** reply STOP (or the other standard words) to any text, or Me > Text reminders > Turn off texts.
  STOP turns texts off for every account with that number until it texts START or YES. Changing your number pauses
  texts until the new number replies YES.

## To make it live (each step needs Ben's yes; Twilio costs money)
1. **Twilio account** (twilio.com, in Ben's name). Buy a US number and put it in a Messaging Service.
2. **Carrier registration (A2P 10DLC).** US carriers block texts from unregistered numbers. In Twilio, register the
   brand (Daily Game Stack) and a campaign of type "Account notifications" or "Mixed", with:
   - how people opt in: "Players tick an unticked box on dailygamestack.com (sign-up or Me page) and reply YES";
   - sample messages: the reminder and nudge examples above;
   - privacy policy: https://dailygamestack.com/privacy (it has a Text messages section).
   Approval usually takes days to a few weeks. Turn on Advanced Opt-Out in the Messaging Service so Twilio answers
   STOP, START and HELP itself (HELP: "Daily Game Stack reminders. Reply STOP to stop. Help: dailystack.app@gmail.com").
3. **Run `db/reminders.sql`** in the Supabase SQL Editor.
4. **Deploy `send-reminders`** (Verify JWT off) with `index.ts`, `message.ts` and `texts.ts`, and secrets
   `REMINDERS_CRON_SECRET`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_MESSAGING_SERVICE_SID`.
   Test with `REMINDERS_LIVE` unset: a POST with the secret returns previews and sends nothing.
5. In Twilio, set the Messaging Service's incoming-message webhook to
   `https://ehhnyosetqsdnhxeyqey.supabase.co/functions/v1/send-reminders?sms=inbound` (POST). It must be exactly this,
   because the function checks Twilio's signature against it.
6. **Schedule it** every 15 minutes (pg_cron snippet at the bottom of `db/reminders.sql`).
7. Set `REMINDERS_LIVE=yes`, then in `public/index.html` set `texts: { enabled: true, ..., number: '<the Twilio number>' }`.

Email reminders use the same job: add `RESEND_API_KEY` and `REMINDER_FROM` (Resend, with dailygamestack.com verified
in Cloudflare DNS). There's no email switch on the site yet.
