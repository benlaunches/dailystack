// Daily Game Stack · Supabase Edge Function "send-reminders": the daily "track your games" reminder.
//
// NOT LIVE. Until REMINDERS_LIVE=yes AND an email sender is set up, every run is a dry run: it works out who is due
// and what their email would say, and sends nothing. Nothing on the site lets anyone turn reminders on yet.
//
// What it does each run (meant to be called every 15 minutes by a schedule, see db/reminders.sql):
//   1. Asks the database who is due right now (reminders_due): reminders on, past their chosen local time,
//      none sent today, at least one game still unlogged today, played something in the last 14 days.
//   2. Builds each email (message.ts): games left today, streak, and one random game from the library to try.
//   3. Live: sends it, then records it (reminder_mark) so nobody gets two in a day. Dry run: returns previews.
// It also serves the one-click unsubscribe link in every email:  GET/POST  .../send-reminders?unsub=<token>
//
// Deploy (when Ben says go): Supabase > Edge Functions > Deploy a new function > Via Editor, name send-reminders,
// paste this file and message.ts. Turn "Verify JWT" OFF (the unsubscribe link is opened without signing in; the
// scheduled call is checked against REMINDERS_CRON_SECRET instead).
// Secrets (Edge Functions > Secrets):
//   REMINDERS_CRON_SECRET  required: a long random string; the schedule sends it as "Authorization: Bearer ..."
//   REMINDERS_LIVE         "yes" to actually send. Anything else = dry run.
//   RESEND_API_KEY         the email sender (resend.com). Needs dailygamestack.com verified there (DNS records
//                          added in Cloudflare) so mail isn't marked as spam.
//   REMINDER_FROM          e.g. "Daily Game Stack <reminders@dailygamestack.com>"
//   SITE_URL               default https://dailygamestack.com
// SUPABASE_URL and the project's secret key are provided by Supabase automatically.

import { createClient } from "npm:@supabase/supabase-js@2.119.1";
import { buildEmail, type Due } from "./message.ts";

const env = (k: string, d = "") => Deno.env.get(k) || d;
function serverKey(): string {
  try { const o = JSON.parse(env("SUPABASE_SECRET_KEYS", "{}")); const k = o.default || Object.values(o)[0]; if (typeof k === "string" && k) return k; } catch { /* fall through */ }
  return env("SUPABASE_SERVICE_ROLE_KEY");
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body, null, 2), { status, headers: { "Content-Type": "application/json" } });
const page = (title: string, msg: string, status = 200) => new Response(
  `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>` +
  `<body style="font-family:-apple-system,system-ui,sans-serif;background:#f6f1e7;color:#1a1a1a;display:grid;place-items:center;min-height:90vh;margin:0">` +
  `<div style="max-width:360px;background:#fffdf8;border-radius:16px;padding:24px;text-align:center"><h1 style="font-size:20px">${title}</h1><p>${msg}</p>` +
  `<p><a href="${env("SITE_URL", "https://dailygamestack.com")}" style="color:#1a1a1a">Back to Daily Game Stack</a></p></div>`,
  { status, headers: { "Content-Type": "text/html; charset=utf-8" } });

// Constant-time compare for the schedule's secret.
function same(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

async function sendResend(e: ReturnType<typeof buildEmail>, idem: string): Promise<{ ok: boolean; detail: string }> {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}`, "Content-Type": "application/json", "Idempotency-Key": idem },
    body: JSON.stringify({
      from: env("REMINDER_FROM"), to: [e.to], subject: e.subject, text: e.text, html: e.html,
      // Lets Gmail/Apple Mail show their own "Unsubscribe" button, which calls the link with POST.
      headers: { "List-Unsubscribe": `<${e.unsubscribe}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    }),
    signal: AbortSignal.timeout(15000),
  });
  const body = await r.text();
  return { ok: r.ok, detail: `${r.status} ${body.slice(0, 300)}` };
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const db = createClient(env("SUPABASE_URL"), serverKey(), { auth: { persistSession: false, autoRefreshToken: false } });

  // ---- One-click unsubscribe (no sign-in). ----
  const unsub = url.searchParams.get("unsub");
  if (unsub !== null) {
    if (!/^[0-9a-f-]{36}$/i.test(unsub)) return page("That link didn't work", "The link looks incomplete. You can turn reminders off in Me > Settings.", 400);
    const { data, error } = await db.rpc("reminder_unsubscribe", { p_token: unsub });
    if (error) return page("Something went wrong", "Please try the link again in a minute.", 500);
    if (req.method === "POST") return new Response(null, { status: data ? 200 : 404 });
    return data ? page("You're unsubscribed", "You won't get daily reminders any more.")
                : page("That link didn't work", "We couldn't find those reminders. They may already be off.", 404);
  }

  // ---- Scheduled run. ----
  if (req.method !== "POST") return new Response("Not found", { status: 404 });
  const secret = env("REMINDERS_CRON_SECRET");
  const auth = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!secret || !same(auth, secret)) return json({ error: "unauthorized" }, 401);

  const opts = await req.json().catch(() => ({})) as { now?: string; limit?: number; log?: boolean };
  const site = env("SITE_URL", "https://dailygamestack.com").replace(/\/$/, "");
  const fnUrl = `${env("SUPABASE_URL").replace(/\/$/, "")}/functions/v1/send-reminders`;
  const live = env("REMINDERS_LIVE") === "yes" && !!env("RESEND_API_KEY") && !!env("REMINDER_FROM");

  const { data, error } = await db.rpc("reminders_due", { p_now: opts.now || new Date().toISOString(), p_limit: Math.min(opts.limit || 500, 5000) });
  if (error) return json({ error: "reminders_due failed", detail: error.message }, 500);
  const due = (data || []) as Due[];

  const out = { live, due: due.length, sent: 0, failed: 0, previews: [] as unknown[] };
  for (const d of due) {
    const e = buildEmail(d, site, fnUrl);
    const mark = (status: string, detail: string | null) => db.rpc("reminder_mark", {
      p_user: d.user_id, p_local_date: d.local_date, p_status: status, p_games_left: d.games_left.length,
      p_try_game: d.try_game?.key ?? null, p_detail: detail,
    });
    if (!live) {
      // Dry run: show what would go out (no email addresses), and only log it when asked to.
      if (out.previews.length < 5) out.previews.push({ user: d.user_id, local_date: d.local_date, subject: e.subject, text: e.text });
      if (opts.log) await mark("dry_run", null);
      continue;
    }
    const res = await sendResend(e, `reminder-${d.user_id}-${d.local_date}`).catch(err => ({ ok: false, detail: String(err).slice(0, 300) }));
    await mark(res.ok ? "sent" : "failed", res.ok ? null : res.detail);
    if (res.ok) out.sent++; else out.failed++;
  }
  return json(out);
});
