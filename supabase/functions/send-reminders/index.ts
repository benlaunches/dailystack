// Daily Game Stack · Supabase Edge Function "send-reminders": daily reminders by text and email, and group nudge texts.
//
// NOT LIVE. Until REMINDERS_LIVE=yes AND a sender is set up (Twilio for texts, Resend for email), every run is a dry
// run: it works out who is due and what they'd get, and sends nothing. Players turn texts on themselves on the site.
//
// What it answers:
//   POST {}  (scheduled, every 15 minutes, "Authorization: Bearer <REMINDERS_CRON_SECRET>")
//        1. Asks the database who is due right now (reminders_due): past their chosen local time, a channel on and not
//           sent today, at least one game still unlogged today, played something in the last 14 days.
//        2. Sends each one a text (texts.ts) and/or an email (message.ts), then records it (reminder_mark) so nobody
//           gets two of the same in a day.
//        3. Texts any group nudge from the last 3 hours that the site didn't already text.
//   POST {"action":"confirm"}  (from the site, signed in) sends the "reply YES" text to the player's own number.
//   POST {"action":"nudge","group":"<id>"}  (from the site, signed in, right after a nudge) texts that nudge now.
//   POST ?sms=inbound  (from Twilio, signed by Twilio) a text came in: YES confirms, STOP stops, START unblocks.
//   GET/POST ?unsub=<token>  the one-click "stop these emails" link in every email.
//
// Deploy (when Ben says go): Supabase > Edge Functions > Deploy a new function > Via Editor, name send-reminders,
// paste this file, message.ts and texts.ts. Turn "Verify JWT" OFF (Twilio and the email link can't sign in; each
// part checks its own key instead).
// Secrets (Edge Functions > Secrets):
//   REMINDERS_CRON_SECRET        required: a long random string; the schedule sends it as "Authorization: Bearer ..."
//   REMINDERS_LIVE               "yes" to actually send. Anything else = dry run.
//   TWILIO_ACCOUNT_SID           texts: from the Twilio console
//   TWILIO_AUTH_TOKEN            texts: from the Twilio console (also proves incoming texts really come from Twilio)
//   TWILIO_MESSAGING_SERVICE_SID texts: the Messaging Service with the registered number (or TWILIO_FROM: +1...)
//   RESEND_API_KEY, REMINDER_FROM  email (optional): see README.md
//   SITE_URL                     default https://dailygamestack.com
// SUPABASE_URL and the project's secret key are provided by Supabase automatically.

import { createClient } from "npm:@supabase/supabase-js@2.119.1";
import { buildEmail, type Due } from "./message.ts";
import { buildConfirmText, buildNudgeText, buildText, cleanPhone, CONFIRMED_REPLY, firstWord, same, twilioSignature, twiml } from "./texts.ts";

const env = (k: string, d = "") => Deno.env.get(k) || d;
function serverKey(): string {
  try { const o = JSON.parse(env("SUPABASE_SECRET_KEYS", "{}")); const k = o.default || Object.values(o)[0]; if (typeof k === "string" && k) return k; } catch { /* fall through */ }
  return env("SUPABASE_SERVICE_ROLE_KEY");
}
const site = () => env("SITE_URL", "https://dailygamestack.com").replace(/\/$/, "");
const cors = {
  "Access-Control-Allow-Origin": site(),
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body, null, 2), { status, headers: { ...cors, "Content-Type": "application/json" } });
const page = (title: string, msg: string, status = 200) => new Response(
  `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>` +
  `<body style="font-family:-apple-system,system-ui,sans-serif;background:#f6f1e7;color:#1a1a1a;display:grid;place-items:center;min-height:90vh;margin:0">` +
  `<div style="max-width:360px;background:#fffdf8;border-radius:16px;padding:24px;text-align:center"><h1 style="font-size:20px">${title}</h1><p>${msg}</p>` +
  `<p><a href="${site()}" style="color:#1a1a1a">Back to Daily Game Stack</a></p></div>`,
  { status, headers: { "Content-Type": "text/html; charset=utf-8" } });

const live = () => env("REMINDERS_LIVE") === "yes";
const smsReady = () => live() && !!env("TWILIO_ACCOUNT_SID") && !!env("TWILIO_AUTH_TOKEN") && !!(env("TWILIO_MESSAGING_SERVICE_SID") || env("TWILIO_FROM"));
const emailReady = () => live() && !!env("RESEND_API_KEY") && !!env("REMINDER_FROM");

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

// One text through Twilio. stopped: Twilio says this number has unsubscribed (error 21610), so we never try it again.
type Sent = { ok: boolean; detail: string; stopped?: boolean };
async function sendText(to: string, body: string): Promise<Sent> {
  const sid = env("TWILIO_ACCOUNT_SID");
  const form = new URLSearchParams({ To: to, Body: body });
  if (env("TWILIO_MESSAGING_SERVICE_SID")) form.set("MessagingServiceSid", env("TWILIO_MESSAGING_SERVICE_SID")); else form.set("From", env("TWILIO_FROM"));
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
    method: "POST",
    headers: { Authorization: "Basic " + btoa(`${sid}:${env("TWILIO_AUTH_TOKEN")}`), "Content-Type": "application/x-www-form-urlencoded" },
    body: form, signal: AbortSignal.timeout(15000),
  });
  const text = await r.text();
  let code = 0; try { code = Number(JSON.parse(text).code) || 0; } catch { /* not json */ }
  return { ok: r.ok, detail: `${r.status} ${code || ""} ${text.slice(0, 200)}`.trim(), stopped: code === 21610 };
}
const trySend = (to: string, body: string) => sendText(to, body).catch((err): Sent => ({ ok: false, detail: String(err).slice(0, 300) }));

// deno-lint-ignore no-explicit-any
type DB = any; // the Supabase client (its full type depends on generated database types we don't keep)
type Target = { user_id: string; phone: string; local_date: string; from_name: string; group_name: string };

// Text the members of a group for the nudges just claimed (only called when texts are live).
async function textNudges(db: DB, claimed: { group_id: string; from_user: string }[]) {
  let sent = 0, failed = 0;
  for (const n of claimed) {
    const { data, error } = await db.rpc("nudge_text_targets", { p_group: n.group_id, p_from: n.from_user });
    if (error) { failed++; continue; }
    for (const t of (data || []) as Target[]) {
      const res = await trySend(t.phone, buildNudgeText(t.from_name, t.group_name, n.group_id, site()));
      if (res.stopped) await db.rpc("sms_mark_stopped", { p_phone: t.phone });
      await db.rpc("reminder_mark", { p_user: t.user_id, p_local_date: t.local_date, p_status: res.ok ? "sent" : "failed",
                                      p_detail: res.ok ? null : res.detail, p_channel: "nudge" });
      if (res.ok) sent++; else failed++;
    }
  }
  return { sent, failed };
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const db = createClient(env("SUPABASE_URL"), serverKey(), { auth: { persistSession: false, autoRefreshToken: false } });

  // ---- One-click email unsubscribe (no sign-in). ----
  const unsub = url.searchParams.get("unsub");
  if (unsub !== null) {
    if (!/^[0-9a-f-]{36}$/i.test(unsub)) return page("That link didn't work", "The link looks incomplete. You can turn reminders off in Me > Settings.", 400);
    const { data, error } = await db.rpc("reminder_unsubscribe", { p_token: unsub });
    if (error) return page("Something went wrong", "Please try the link again in a minute.", 500);
    if (req.method === "POST") return new Response(null, { status: data ? 200 : 404 });
    return data ? page("You're unsubscribed", "You won't get daily reminder emails any more.")
                : page("That link didn't work", "We couldn't find those reminders. They may already be off.", 404);
  }

  // ---- A text came in (Twilio). Only requests signed with our Twilio auth token count. ----
  if (url.searchParams.get("sms") === "inbound") {
    if (req.method !== "POST") return new Response("Not found", { status: 404 });
    const token = env("TWILIO_AUTH_TOKEN");
    const form = await req.formData().catch(() => null);
    if (!token || !form) return new Response("Forbidden", { status: 403 });
    const params: Record<string, string> = {};
    for (const [k, v] of form.entries()) if (typeof v === "string") params[k] = v;
    // Twilio signs the exact address set in its console, which must be this one:
    const hook = `${env("SUPABASE_URL").replace(/\/$/, "")}/functions/v1/send-reminders?sms=inbound`;
    if (!same(req.headers.get("x-twilio-signature") || "", await twilioSignature(token, hook, params))) return new Response("Forbidden", { status: 403 });
    const from = cleanPhone(params.From), word = firstWord(params.Body);
    const xml = (m?: string) => new Response(twiml(m), { headers: { "Content-Type": "text/xml" } });
    if (!from || !word) return xml();
    const { data } = await db.rpc("sms_inbound", { p_phone: from, p_word: word });
    return xml(data === "confirmed" ? CONFIRMED_REPLY : undefined);
  }

  if (req.method !== "POST") return new Response("Not found", { status: 404 });
  const auth = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const opts = await req.json().catch(() => ({})) as { action?: string; group?: string; now?: string; limit?: number; log?: boolean };

  // ---- From the site, signed in: send my "reply YES" text, or text the nudge I just sent. ----
  if (opts.action === "confirm" || opts.action === "nudge") {
    const { data: who } = auth ? await db.auth.getUser(auth) : { data: null };
    const uid = who?.user?.id;
    if (!uid) return json({ error: "Sign in first." }, 401);
    if (!smsReady()) return json({ sent: false, texted: 0, reason: "not_live" }); // a nudge stays unclaimed for later
    if (opts.action === "confirm") {
      const { data: phone, error } = await db.rpc("sms_confirm_target", { p_user: uid });
      if (error) return json({ sent: false, reason: "error" }, 500);
      if (!phone) return json({ sent: false, reason: "not_now" }); // already confirmed, stopped, or asked too often
      const res = await trySend(String(phone), buildConfirmText());
      if (res.stopped) await db.rpc("sms_mark_stopped", { p_phone: String(phone) });
      return json({ sent: res.ok, reason: res.ok ? undefined : res.stopped ? "stopped" : "failed" });
    }
    if (!/^[0-9a-f-]{36}$/i.test(opts.group || "")) return json({ error: "Which group?" }, 400);
    const { data: claimed, error } = await db.rpc("nudge_claim", { p_user: uid, p_group: opts.group });
    if (error) return json({ texted: 0, reason: "error" }, 500);
    const r = await textNudges(db, (claimed || []) as { group_id: string; from_user: string }[]);
    return json({ texted: r.sent });
  }

  // ---- Scheduled run. ----
  const secret = env("REMINDERS_CRON_SECRET");
  if (!secret || !same(auth, secret)) return json({ error: "unauthorized" }, 401);

  const fnUrl = `${env("SUPABASE_URL").replace(/\/$/, "")}/functions/v1/send-reminders`;
  const { data, error } = await db.rpc("reminders_due", { p_now: opts.now || new Date().toISOString(), p_limit: Math.min(opts.limit || 500, 5000) });
  if (error) return json({ error: "reminders_due failed", detail: error.message }, 500);
  const due = (data || []) as Due[];

  const out = { live: live(), texts_ready: smsReady(), email_ready: emailReady(), due: due.length,
                texts_sent: 0, emails_sent: 0, nudge_texts: 0, failed: 0, previews: [] as unknown[] };
  for (const d of due) {
    const mark = (channel: string, status: string, detail: string | null) => db.rpc("reminder_mark", {
      p_user: d.user_id, p_local_date: d.local_date, p_status: status, p_games_left: d.games_left.length,
      p_try_game: channel === "email" ? d.try_game?.key ?? null : null, p_detail: detail, p_channel: channel,
    });
    if (d.phone) {
      const t = buildText(d, site());
      if (!smsReady()) {
        // Dry run: show what would go out (no numbers), and only log it when asked to.
        if (out.previews.length < 5) out.previews.push({ user: d.user_id, channel: "sms", text: t.body });
        if (opts.log) await mark("sms", "dry_run", null);
      } else {
        const res = await trySend(t.to, t.body);
        if (res.stopped) await db.rpc("sms_mark_stopped", { p_phone: t.to });
        await mark("sms", res.ok ? "sent" : "failed", res.ok ? null : res.detail);
        if (res.ok) out.texts_sent++; else out.failed++;
      }
    }
    if (d.email) {
      const e = buildEmail(d, site(), fnUrl);
      if (!emailReady()) {
        if (out.previews.length < 5) out.previews.push({ user: d.user_id, channel: "email", subject: e.subject, text: e.text });
        if (opts.log) await mark("email", "dry_run", null);
      } else {
        const res = await sendResend(e, `reminder-${d.user_id}-${d.local_date}`).catch(err => ({ ok: false, detail: String(err).slice(0, 300) }));
        await mark("email", res.ok ? "sent" : "failed", res.ok ? null : res.detail);
        if (res.ok) out.emails_sent++; else out.failed++;
      }
    }
  }

  // Nudges the site didn't text right away (the player closed the page first, say).
  if (smsReady()) {
    const { data: claimed } = await db.rpc("nudge_claim", {});
    const r = await textNudges(db, (claimed || []) as { group_id: string; from_user: string }[]);
    out.nudge_texts = r.sent; out.failed += r.failed;
  }
  return json(out);
});
