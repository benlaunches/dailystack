// Daily Game Stack · the text messages (SMS), as plain functions (no Deno or network), so tests can run them in Node.
// index.ts sends what these return through Twilio, and checks Twilio's signature on texts that come in.
//
// Every text starts with "Daily Game Stack:" and ends with how to stop (the carriers require both). Names that
// other players typed (a display name, a group name, a game name) are cleaned first: anything that looks like a web
// address is taken out, so nobody can use a nudge to text a link to a group.

import type { Due } from "./message.ts";

export const BRAND = "Daily Game Stack";
export const STOP_LINE = "Reply STOP to opt out.";

// What the player agrees to by ticking the box on the site. The site sends these exact words and the database keeps
// them with the time they ticked it (set_text_reminders). Change both together.
export const CONSENT_TEXT =
  "Text me a daily reminder when I have games left to play, and when someone nudges my group. " +
  "Up to 1 reminder a day plus nudges. Msg & data rates may apply. Reply STOP to cancel, HELP for help.";

// Take out web addresses and odd spacing, and keep it short.
export function cleanName(s: string | null | undefined, max = 24): string {
  let t = String(s ?? "")
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S*/gi, " ")             // https://..., any scheme
    .replace(/\bwww\.\S*/gi, " ")
    .replace(/\b[\w-]+(\.[\w-]+)*\.[a-z]{2,24}(\/\S*)?/gi, " ") // bit.ly, example.com/x
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ").trim();
  if (t.length > max) t = t.slice(0, max - 1).trimEnd() + "…";
  return t;
}

const list = (names: string[]) => names.length <= 1 ? names.join("") : names.length === 2 ? `${names[0]} and ${names[1]}`
  : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

// The daily reminder text. Kept short: the games still to play (up to 3), the streak, the site, how to stop.
export function buildText(d: Due, site = "https://dailygamestack.com"): { to: string; body: string } {
  const left = (d.games_left || []).map(g => cleanName(g.name, 20)).filter(Boolean);
  const n = (d.games_left || []).length;
  const names = left.slice(0, 3);
  const more = n > 3 ? ` and ${n - 3} more` : "";
  const what = n === 1 && names[0] ? `${names[0]} is still waiting for you today.`
    : `${n} games left today${names.length ? `: ${list(names)}${more}` : ""}.`;
  const streak = (d.streak || 0) >= 2 ? ` Keep your ${d.streak}-day streak going!` : "";
  return { to: d.phone || "", body: `${BRAND}: ${what}${streak} ${site} ${STOP_LINE}` };
}

// The text for a group nudge. Only these fixed words go out, never the message the nudger typed for the group chat.
export function buildNudgeText(fromName: string, groupName: string | null, groupId: string, site = "https://dailygamestack.com"): string {
  const who = cleanName(fromName, 24) || "Someone";
  const grp = cleanName(groupName, 30);
  const link = `${site.replace(/\/$/, "")}/#group/${encodeURIComponent(groupId)}`;
  return `${BRAND}: ${who} nudged ${grp ? grp : "your group"} to play today. ${link} ${STOP_LINE}`;
}

// The one text asking the player to confirm their number.
export function buildConfirmText(): string {
  return `${BRAND}: reply YES to get a daily reminder when you have games left, plus texts when your groups nudge you. ` +
    `Msg & data rates may apply. Reply HELP for help, STOP to cancel.`;
}

// What we text back when YES comes in (STOP, START and HELP are answered by Twilio's own opt-out replies).
export const CONFIRMED_REPLY = `${BRAND}: you're in! We'll text you when you have games left to play. Reply STOP anytime to stop.`;

// The first word of a text that came in, in capitals, without punctuation ("Yes!" -> "YES", "stop." -> "STOP").
export function firstWord(body: string | null | undefined): string {
  const w = String(body ?? "").trim().split(/\s+/)[0] || "";
  return w.replace(/[^a-z]/gi, "").toUpperCase().slice(0, 20);
}

// A phone number as Twilio sends it (+15551234567), or "" if it isn't one.
export function cleanPhone(p: string | null | undefined): string {
  const t = String(p ?? "").trim();
  return /^\+[1-9][0-9]{6,14}$/.test(t) ? t : "";
}

// Twilio signs every request it sends us: base64(HMAC-SHA1(auth token, url + each POST field name and value, sorted
// by name)). https://www.twilio.com/docs/usage/webhooks/webhooks-security
export async function twilioSignature(authToken: string, url: string, params: Record<string, string>): Promise<string> {
  const data = url + Object.keys(params).sort().map(k => k + params[k]).join("");
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(authToken), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
  let bin = ""; for (const b of sig) bin += String.fromCharCode(b);
  return btoa(bin);
}

// Constant-time compare, for signatures and secrets.
export function same(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

// TwiML: Twilio's reply format. An empty <Response/> sends nothing back.
export function twiml(message?: string): string {
  const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c]!));
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${message ? `<Message>${esc(message)}</Message>` : ""}</Response>`;
}
