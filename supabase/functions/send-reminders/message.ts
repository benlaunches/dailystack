// Daily Game Stack · the daily reminder email (texts are in texts.ts), as plain functions (no Deno or network), so tests can run it in Node.
// index.ts gives it one row from reminders_due() and sends what it returns.

export type Game = { id: string; name: string; url?: string | null };
export type TryGame = { key: string; name: string; url: string; image?: string | null } | null;
export type Due = {
  user_id: string; email: string | null; phone?: string | null; display_name: string; local_date: string; tz: string;
  games_left: Game[]; games_done: number; games_total: number; streak: number; try_game: TryGame; token: string;
};
export type Email = { to: string; subject: string; text: string; html: string; unsubscribe: string };

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
// Only ordinary web links go in an email; anything else (javascript:, data:...) is dropped.
const safeUrl = (u?: string | null) => { try { const x = new URL(u || ""); return /^https?:$/.test(x.protocol) ? x.toString() : ""; } catch { return ""; } };
const firstName = (n: string) => { const f = (n || "").trim().split(/\s+/)[0] || ""; return /@/.test(f) || !f ? "" : f.slice(0, 30); };
const list = (names: string[]) => names.length <= 1 ? names.join("") : names.length === 2 ? `${names[0]} and ${names[1]}`
  : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

export function buildEmail(d: Due, site = "https://dailygamestack.com", fnUrl = ""): Email {
  const left = d.games_left || [];
  const n = left.length;
  const hi = firstName(d.display_name);
  const streak = d.streak || 0;
  const unsubscribe = `${fnUrl || site}?unsub=${encodeURIComponent(d.token)}`;

  // Subject: lead with the streak when there is one worth keeping, else with what's left.
  const names = left.slice(0, 3).map(g => g.name);
  const subject = streak >= 2
    ? `Keep your ${streak}-day streak going: ${n} game${n === 1 ? "" : "s"} left today`
    : n === 1 ? `${left[0].name} is still waiting for you today`
    : `${n} games left to play today`;

  const lead = d.games_done > 0
    ? `You've logged ${d.games_done} of ${d.games_total} today. Still to play: ${list(names)}${n > 3 ? ` and ${n - 3} more` : ""}.`
    : `You haven't logged a game yet today. On your list: ${list(names)}${n > 3 ? ` and ${n - 3} more` : ""}.`;
  const streakLine = streak >= 2 ? `Your streak is ${streak} days. Log one game today to keep it.`
    : streak === 1 ? `You're on a 1-day streak. Make it 2.` : "";
  const t = d.try_game && safeUrl(d.try_game.url) ? d.try_game : null;

  const text = [
    hi ? `Hi ${hi},` : "Hi,",
    "",
    lead,
    streakLine,
    "",
    ...left.map(g => `- ${g.name}${safeUrl(g.url) ? `: ${safeUrl(g.url)}` : ""}`),
    "",
    t ? `Something new to try: ${t.name} (${safeUrl(t.url)})` : "",
    "",
    `Log your scores: ${site}`,
    "",
    `Stop these reminders: ${unsubscribe}`,
  ].filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n").trim() + "\n";

  const row = (g: Game) => {
    const u = safeUrl(g.url);
    return `<tr><td style="padding:6px 0;font-size:16px">${u ? `<a href="${esc(u)}" style="color:#1a1a1a">${esc(g.name)}</a>` : esc(g.name)}</td></tr>`;
  };
  const html = `<!doctype html><html><body style="margin:0;background:#f6f1e7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1a1a1a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#fffdf8;border-radius:16px;padding:24px">
<tr><td style="font-weight:700;font-size:14px;letter-spacing:.02em;color:#6b6257;padding-bottom:12px">Daily Game Stack</td></tr>
<tr><td style="font-size:20px;font-weight:700;padding-bottom:8px">${esc(hi ? `Hi ${hi},` : "Hi,")}</td></tr>
<tr><td style="font-size:16px;line-height:1.5;padding-bottom:8px">${esc(lead)}</td></tr>
${streakLine ? `<tr><td style="font-size:16px;line-height:1.5;padding-bottom:8px">🔥 ${esc(streakLine)}</td></tr>` : ""}
<tr><td><table role="presentation" cellpadding="0" cellspacing="0">${left.map(row).join("")}</table></td></tr>
${t ? `<tr><td style="padding-top:16px;font-size:16px;line-height:1.5"><b>Something new to try:</b> <a href="${esc(safeUrl(t.url))}" style="color:#1a1a1a">${esc(t.name)}</a></td></tr>` : ""}
<tr><td style="padding-top:20px"><a href="${esc(site)}" style="display:inline-block;background:#1a1a1a;color:#fffdf8;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:999px">Log your scores</a></td></tr>
<tr><td style="padding-top:24px;font-size:12px;color:#6b6257">You turned on daily reminders. <a href="${esc(unsubscribe)}" style="color:#6b6257">Stop these reminders</a></td></tr>
</table></td></tr></table></body></html>`;

  return { to: d.email || "", subject, text, html, unsubscribe };
}
