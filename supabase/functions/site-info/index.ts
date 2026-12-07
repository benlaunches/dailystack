// Daily Stack · Supabase Edge Function "site-info": returns the <title> and the icon of a public web page so
// the dashboard can name a tile and show the game's own picture automatically. Optional: without it, tiles
// are named from the domain and show a colored letter picture.
// Deploy: Supabase dashboard > Edge Functions > Deploy a new function > Via Editor,
// name it site-info, paste this file, Deploy. Keep "Verify JWT" on. Only signed-in people can use it.

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// Refuse anything that is not an ordinary public https/http host name.
function allowed(u: URL): boolean {
  if (!/^https?:$/.test(u.protocol)) return false;
  if (u.username || u.password) return false;
  if (u.port && !["80", "443"].includes(u.port)) return false;
  const h = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!h.includes(".")) return false;
  if (/^[\d.]+$/.test(h) || h.includes(":") || /^0x/i.test(h)) return false; // raw IPv4 / IPv6 / hex
  if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp|svc|cluster\.local|supabase\.co|supabase\.in|nip\.io|sslip\.io|xip\.io|localtest\.me|lvh\.me|traefik\.me)$/.test(h)) return false;
  return true;
}
// Private, loopback, link-local, carrier-grade NAT, multicast and IPv6 local ranges.
// IPv6: only ordinary global addresses (2000::/3) pass, minus 6to4, Teredo and documentation ranges,
// so NAT64 (64:ff9b::), IPv4-mapped and other tunnels to an inside address are refused too.
const privateIp = (ip: string) =>
  ip.includes(":") ? !/^[23][0-9a-f]{3}:/i.test(ip) || /^(2002:|2001:0?:|2001:db8:)/i.test(ip)
  : /^(0\.|10\.|127\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|192\.0\.0\.|192\.0\.2\.|198\.1[89]\.|198\.51\.100\.|203\.0\.113\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|2(2[4-9]|[3-5]\d)\.)/.test(ip);
// Where the runtime can look names up, refuse names that point inside a network (e.g. 127.0.0.1.example.com).
async function resolvesPublic(host: string): Promise<boolean> {
  const rd = (Deno as unknown as { resolveDns?: (h: string, t: "A" | "AAAA") => Promise<string[]> }).resolveDns;
  if (typeof rd !== "function") return true;
  const ips: string[] = []; let failed = 0;
  for (const t of ["A", "AAAA"] as const) { try { ips.push(...await rd(host, t)); } catch (e) { failed++; if (t === "AAAA" && failed === 2) console.error("address lookup failed for", host, String(e)); } }
  if (!ips.length) return false; // a name that doesn't resolve can't be fetched anyway: fail closed
  return !ips.some(privateIp);
}
// fetch that checks every redirect hop before following it. Returns the response and the final address.
async function safeFetch(url: URL, init: RequestInit, hops = 4): Promise<{ res: Response; at: URL }> {
  let u = url;
  for (let i = 0; i <= hops; i++) {
    if (!allowed(u) || !(await resolvesPublic(u.hostname.replace(/\.$/, "")))) throw new Error("blocked address");
    const res = await fetch(u, { ...init, redirect: "manual" });
    const loc = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!loc) return { res, at: u };
    res.body?.cancel().catch(() => {}); u = new URL(loc, u);
  }
  throw new Error("too many redirects");
}

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
   .replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
   .replace(/\s+/g, " ").trim();

// The game's picture: the page's apple-touch-icon (usually 180px, made for home screens), else its largest
// <link rel="icon">, else its og:image. Only https addresses on an allowed host are returned.
const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, "i"))?.[1] || "";
function pickIcon(html: string, base: URL): string {
  const links = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]);
  const size = (tag: string) => Math.max(0, ...attr(tag, "sizes").split(/\s+/).map((s) => parseInt(s, 10) || 0));
  const touch = links.filter((l) => /apple-touch-icon/i.test(attr(l, "rel")));
  const icons = links.filter((l) => /(^|\s)icon(\s|$)/i.test(attr(l, "rel"))).sort((a, b) => size(b) - size(a));
  const ogImg = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] || "";
  for (const href of [...touch.map((l) => attr(l, "href")), ...icons.map((l) => attr(l, "href")), ogImg]) {
    if (!href || href.startsWith("data:")) continue;
    try {
      const u = new URL(decode(href), base);
      if (u.protocol === "https:" && allowed(u) && u.href.length <= 500) return u.href;
    } catch { /* skip */ }
  }
  return "";
}

// No icon declared in the page: try the usual places sites keep one.
async function guessIcon(base: URL): Promise<string> {
  for (const path of ["/apple-touch-icon.png", "/favicon.ico"]) {
    try {
      const u = new URL(path, base.origin); if (u.protocol !== "https:") return "";
      const { res: r, at } = await safeFetch(u, { signal: AbortSignal.timeout(2500), headers: { "User-Agent": "Mozilla/5.0 (compatible; DailyStackTileBot/1.0)" } });
      const ok = r.ok && /^image\//.test(r.headers.get("content-type") || "") && at.protocol === "https:";
      r.body?.cancel().catch(() => {});
      if (ok) return at.href.length <= 500 ? at.href : "";
    } catch { /* try the next */ }
  }
  return "";
}
// Only signed-in people may use it (otherwise it would be an open fetcher for anyone holding the public key).
async function signedIn(req: Request): Promise<boolean> {
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt || !jwt.includes(".")) return false;
  let key = "";
  try { const o = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}"); key = o.default || Object.values(o)[0] || ""; } catch { /* legacy */ }
  key ||= Deno.env.get("SUPABASE_ANON_KEY") || "";
  try {
    const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${jwt}` }, signal: AbortSignal.timeout(4000) });
    return r.ok;
  } catch { return false; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (!(await signedIn(req))) return json({ error: "sign in first" }, 401);
  let url: URL;
  try { url = new URL((await req.json()).url); } catch { return json({ error: "bad url" }, 400); }
  if (!allowed(url)) return json({ error: "url not allowed" }, 400);
  try {
    const { res, at: base } = await safeFetch(url, {
      signal: AbortSignal.timeout(4000),
      headers: { "User-Agent": "Mozilla/5.0 (compatible; DailyStackTileBot/1.0)", "Accept": "text/html" },
    });
    if (!(res.headers.get("content-type") || "").includes("html")) return json({ title: "", icon: "" });
    // Read at most 128 KB, stopping at </head>: the title and icon links live there.
    const reader = res.body!.getReader(); let html = ""; const dec = new TextDecoder();
    while (html.length < 131072) { const { done, value } = await reader.read(); if (done) break; html += dec.decode(value, { stream: true }); if (/<\/head>/i.test(html)) break; }
    reader.cancel().catch(() => {});
    const og = html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']{1,80})["']/i);
    const t = html.match(/<title[^>]*>([^<]{1,200})<\/title>/i);
    return json({ title: decode(og?.[1] || t?.[1] || "").slice(0, 60), icon: pickIcon(html, base) || await guessIcon(base) });
  } catch {
    return json({ title: "", icon: "" });
  }
});
