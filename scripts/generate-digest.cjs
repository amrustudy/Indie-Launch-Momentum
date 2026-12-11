"use strict";
/* Weekly email digest generator (EmailOctopus manual-send workflow).
   Reads data/latest.json, picks the top-5 engagement launches, resolves
   each pick's /launch/ slug against the ACTUAL launch/ directory built by
   build-static.cjs in the same checkout (falls back to /daily/ when a slug
   directory is missing), renders email-safe HTML + text, and writes:
     digest/latest.html / latest.txt   (paste into EO campaign editor)
     digest/<YYYY-MM-DD>.html/.txt     (dated archive)
   Run build-static FIRST (the weekly-digest workflow does). No sending
   happens here. Pure helpers exported for tests.
   Run: node scripts/generate-digest.cjs */
const fs = require("fs");
const path = require("path");
let core = null;
try { core = require("../core.js"); } catch (e) { core = null; }
function safeUrl(url, fallback) { return core && core.safeHttpUrl ? core.safeHttpUrl(url, fallback) : fallback; }

const DEFAULT_SITE_URL = "https://amrustudy.github.io/Indie-Launch-Momentum";
const LICENSE_LINE = "Indie Launch Momentum's own data files are licensed under CC BY 4.0: you can reuse them, including commercially, if you credit Indie Launch Momentum with a link.";

function esc(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function fmt(n) { return n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, "") + "k" : String(n); }

/* Top-5 digest set: engagement launches only (PH/HN/dev.to), highest momentum. */
function pickDigestItems(snapshot, n) {
  return ((snapshot && snapshot.raw) || [])
    .filter((i) => i.scored !== false && i.momentum != null && i.scoreMode === "engagement")
    .slice().sort((a, b) => (b.momentum || 0) - (a.momentum || 0))
    .slice(0, n || 5);
}

function statLine(it) {
  const bits = [];
  if (it.momentum != null) bits.push("Momentum " + it.momentum + " (" + (it.band || "") + ")");
  if (it.attention != null) bits.push(fmt(it.attention) + " " + (it.attentionUnit || ""));
  if (it.velocityPerHour != null) bits.push(it.velocityPerHour + "/hr");
  else if (it.perDay != null) bits.push("~" + fmt(it.perDay) + "/day");
  if (it.extra && it.extra.comments) bits.push(fmt(it.extra.comments) + " comments");
  if (it.crossSources && it.crossSources.length) bits.push("also on: " + it.crossSources.join(", "));
  if (it.hype && it.hype.label) bits.push(it.hype.label);
  return bits.join(" · ");
}

/* Resolve digest picks to real /launch/ URLs.
   existingSlugs: directory names actually present under launch/ (from
   build-static in the SAME checkout). Mirrors build-static's collision
   suffixing (-2, -3, ...) assigned in scored-descending order, so the nth
   item with a colliding base slug resolves to its suffixed directory.
   Items with no matching directory fall back to /daily/ (never a 404). */
function resolveLaunchLinks(items, existingSlugs, bs, siteUrl) {
  const existing = new Set(existingSlugs || []);
  const seen = new Map();
  const out = {};
  (items || []).forEach((it) => {
    const base = bs && bs.launchSlug ? bs.launchSlug(it) : "launch";
    let slug = base;
    if (seen.has(slug)) {
      let n = 2;
      while (seen.has(`${base}-${n}`)) n++;
      slug = `${base}-${n}`;
    }
    seen.set(slug, true);
    out[it.id] = existing.has(slug)
      ? { url: `${siteUrl}/launch/${slug}/`, slug, resolved: true }
      : { url: `${siteUrl}/daily/`, slug, resolved: false };
  });
  return out;
}

function bandColor(band) {
  return { breakout: "#dc2626", rising: "#d97706", warming: "#0284c7", cool: "#6b7280" }[band] || "#6b7280";
}

function renderDigestHtml(items, ctx) {
  const links = ctx.links || {};
  const rows = items.map((it, i) => {
    const link = links[it.id];
    const href = link ? link.url : `${ctx.siteUrl}/daily/`;
    const detailLabel = link && link.resolved ? "Details &amp; proof →" : "Today&rsquo;s board →";
    const stats = statLine(it);
    const verified = it.verifiedTraction ? ` <span style="color:#b45309;font-weight:700">★ Verified Traction</span>` : "";
    return `<tr><td style="padding:16px 0;border-bottom:1px solid #e5e5e1">`
      + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>`
      + `<td width="44" valign="top"><div style="width:34px;height:34px;border-radius:50%;background:${bandColor(it.band)};color:#fff;font-weight:800;font-size:15px;text-align:center;line-height:34px">${i + 1}</div></td>`
      + `<td valign="top">`
      + `<div style="font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#d97706;font-weight:700">${esc(it.band || "")} · ${esc(it.momentum != null ? "M" + it.momentum : "")}${verified}</div>`
      + `<div style="font-size:17px;font-weight:700;line-height:1.35;margin:4px 0"><a href="${esc(safeUrl(it.url, href))}" target="_blank" rel="noopener" style="color:#1c1917;text-decoration:none">${esc(it.title)}</a></div>`
      + `<div style="font-size:13px;color:#57534e">${esc(stats)} · ${esc(it.sourceLabel || it.source || "")}</div>`
      + `<div style="font-size:13px;margin-top:4px"><a href="${esc(href)}" target="_blank" rel="noopener" style="color:#b45309">${detailLabel}</a></div>`
      + `</td></tr></table></td></tr>`;
  }).join("\n");
  const head = `<tr><td style="padding-bottom:6px;border-bottom:3px solid #f59e0b">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>`
    + `<td width="52" valign="middle"><div style="width:44px;height:44px;border-radius:12px;background:linear-gradient(135deg,#f59e0b,#ef4444);color:#fff;text-align:center;line-height:44px"><svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true" style="vertical-align:middle"><path d="M13 2 4.5 13.5h6L11 22l8.5-11.5h-6L13 2Z"/></svg></div></td>`
    + `<td valign="middle"><div style="font-size:19px;font-weight:800;color:#1c1917">Indie Launch Momentum</div><div style="font-size:12px;color:#57534e">Weekly digest · ${esc(ctx.dateStr)}</div></td>`
    + `<td align="right" valign="middle"><a href="${esc(ctx.siteUrl)}/" target="_blank" rel="noopener" style="font-size:13px;color:#b45309;font-weight:600;text-decoration:none">Live board →</a></td>`
    + `</tr></table></td></tr>`
    + `<tr><td style="padding:16px 0 4px"><h1 style="font-size:24px;line-height:1.2;margin:0 0 8px;color:#1c1917">This week&rsquo;s biggest launch movers</h1>`
    + `<p style="font-size:14px;line-height:1.55;color:#44403c;margin:0">The fastest-moving indie launches this week, ranked by momentum per hour across Show HN, Product Hunt, GitHub and dev.to — buzz shown next to GitHub proof.</p>`
    + `<p style="font-size:13px;color:#57534e;margin:6px 0 0">Top movers:</p></td></tr>`;
  const foot = `<tr><td style="padding-top:20px">`
    + `<div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:14px;padding:18px 20px">`
    + `<div style="font-size:15px;font-weight:700;color:#1c1917">Keep watching the climb</div>`
    + `<p style="font-size:13px;line-height:1.55;color:#57534e;margin:6px 0 10px">The board refreshes every 10 minutes with new launches, momentum scores, and dated receipts the moment anything breaks out.</p>`
    + `<a href="${esc(ctx.siteUrl)}/" target="_blank" rel="noopener" style="display:inline-block;background:#d97706;color:#fff;font-size:13px;font-weight:700;text-decoration:none;border-radius:10px;padding:10px 18px">See the live board</a> `
    + `<a href="${esc(ctx.siteUrl)}/daily/" target="_blank" rel="noopener" style="display:inline-block;background:#ffffff;color:#b45309;border:1px solid #fed7aa;font-size:13px;font-weight:700;text-decoration:none;border-radius:10px;padding:10px 18px">Daily archive</a> `
    + `<a href="${esc(ctx.siteUrl)}/tools/" target="_blank" rel="noopener" style="display:inline-block;background:#ffffff;color:#b45309;border:1px solid #fed7aa;font-size:13px;font-weight:700;text-decoration:none;border-radius:10px;padding:10px 18px">Launch tools</a>`
    + `</div>`
    + `<p style="font-size:12px;line-height:1.55;color:#78716c;margin:16px 0 0">${esc(LICENSE_LINE)}</p>`
    + `<p style="font-size:12px;color:#78716c;margin:6px 0 0">You&rsquo;re receiving this from Indie Launch Momentum&rsquo;s weekly digest. Unsubscribe anytime via the link in this email&rsquo;s footer.</p>`
    + `</td></tr>`;
  return "<!doctype html>\n<html><head><meta charset=\"utf-8\"><style>a:hover{color:#f59e0b!important}</style></head><body style=\"font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;background:#f7f7f5;color:#1c1917;margin:0;padding:24px 12px\">"
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center"><table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;padding:28px 24px">`
    + head + rows + foot
    + `</table></td></tr></table></body></html>\n`;
}

function renderDigestText(items, ctx) {
  const links = ctx.links || {};
  const lines = items.map((it) => {
    const link = links[it.id];
    const href = link ? link.url : `${ctx.siteUrl}/daily/`;
    return `${it.momentum != null ? "M" + it.momentum : ""} ${it.title}${it.verifiedTraction ? " ★ Verified Traction" : ""}\n   ${statLine(it)} · ${it.sourceLabel || it.source || ""}\n   ${it.url}\n   Details: ${href}`;
  });
  return `Indie Launch Momentum — weekly digest (${ctx.dateStr})\nThis week's biggest launch movers, ranked by momentum per hour.\nBuzz is shown next to GitHub traction; both strong earns ★ Verified Traction.\n\n${lines.join("\n\n")}\n\nFull board: ${ctx.siteUrl}/\nDaily archive: ${ctx.siteUrl}/daily/\nLaunch tools: ${ctx.siteUrl}/tools/\n${LICENSE_LINE}\nYou're receiving this from Indie Launch Momentum's weekly digest.\n`;
}

/* Framed WEB sample page (Plan 12): site header (Board only) + intro +
   mail mockup (From/Subject/Date/sources) around the email body +
   caption-only footer. The email body itself (renderDigestHtml) stays
   paste-clean for EmailOctopus — mockup chrome never enters real mail. */
function digestSubject(items) {
  const top = (items || [])[0];
  return top ? `This week’s biggest launches — M${top.momentum} leads` : "This week’s biggest launches";
}

function renderSamplePage(emailHtml, items, ctx) {
  const subject = digestSubject(items);
  const when = (() => {
    try { return new Date(ctx.generatedAt || ctx.dateStr).toLocaleString("en-US", { weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }); }
    catch (e) { return ctx.dateStr; }
  })();
  const bodyInner = String(emailHtml).replace(/^<!doctype html>\n<html><head><meta charset="utf-8"><style>a:hover\{color:#f59e0b!important\}<\/style><\/head><body[^>]*>/i, "").replace(/<\/body><\/html>\s*$/i, "");
  const head = '<header class="site"><div class="wrap bar">'
    + '<a class="logo" href="../"><span class="mark" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M13 2 4.5 13.5h6L11 22l8.5-11.5h-6L13 2Z"/></svg></span> Indie Launch Momentum</a>'
    + '<nav class="main" aria-label="Site"><a href="../">Board</a></nav>'
    + "</div></header>";
  const intro = '<main><p class="eyebrow">Weekly digest sample</p>'
    + "<h1>Here&rsquo;s what you&rsquo;ll get in every weekly digest.</h1>"
    + '<p class="meta" style="max-width:620px">This is a real sample of the Monday email — the week&rsquo;s five fastest-moving indie launches, ranked by momentum per hour, with buzz shown next to GitHub proof. Subscribe on the <a href="../">board</a> to get it in your inbox.</p>'
    + '<div style="border:1px solid var(--line);border-radius:16px;overflow:hidden;margin:22px 0;background:var(--surface)">'
    + '<div style="padding:16px 20px;border-bottom:1px solid var(--line);background:var(--surface2)">'
    + '<p style="margin:0;font-size:13px;color:var(--muted)"><strong style="color:var(--text)">From:</strong> Indie Launch Momentum</p>'
    + '<p style="margin:4px 0 0;font-size:15px;font-weight:700;color:var(--text)"><span style="color:var(--muted);font-weight:600">Subject:</span> ' + esc(subject) + "</p>"
    + '<p style="margin:4px 0 0;font-size:12px;color:var(--muted)">' + esc(when) + " · Sources: Show HN · Product Hunt · GitHub · dev.to · One email, every Monday</p>"
    + "</div>"
    + '<div style="padding:8px 4px 4px">' + bodyInner + "</div>"
    + "</div></main>";
  const foot = '<footer class="site"><div class="wrap">'
    + '<p>code MIT · data <a class="lic" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a> · Created with Love</p>'
    + "<p>" + esc(LICENSE_LINE) + "</p>"
    + "</div></footer>";
  const css = ":root{--bg:#f7f7f5;--surface:#fff;--surface2:#f1f1ee;--line:#e5e5e1;--text:#1c1917;--muted:#57534e;--accent:#d97706;--accent-soft:rgba(217,119,6,.10)}"
    + "@media (prefers-color-scheme:dark){:root{--bg:#0a0e13;--surface:#121922;--surface2:#1a232e;--line:#212b36;--text:#f1f5f9;--muted:#94a3b8;--accent:#f59e0b;--accent-soft:rgba(245,158,11,.14)}}"
    + "*{box-sizing:border-box}body{font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;line-height:1.55;margin:0;background:var(--bg);color:var(--text)}"
    + "header.site{position:sticky;top:0;z-index:10;border-bottom:1px solid var(--line);background:color-mix(in srgb,var(--bg) 82%,transparent);backdrop-filter:blur(8px)}"
    + ".wrap{max-width:860px;margin:0 auto;padding:0 20px}.bar{display:flex;align-items:center;gap:12px;height:60px}"
    + ".logo{display:flex;align-items:center;gap:10px;text-decoration:none;color:var(--text);font-weight:700;font-size:15px}"
    + ".mark{display:grid;place-items:center;width:34px;height:34px;border-radius:10px;background:linear-gradient(135deg,#f59e0b,#ef4444);color:#fff}"
    + "nav.main{margin-left:auto;display:flex;gap:16px;font-size:13px}nav.main a{color:var(--muted);text-decoration:none}nav.main a:hover{color:var(--accent);text-decoration:underline}"
    + "main{max-width:860px;margin:0 auto;padding:28px 20px 8px}h1{font-size:27px;letter-spacing:-.01em;margin:6px 0 8px}"
    + ".eyebrow{font-size:11px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:var(--accent)}"
    + ".meta{color:var(--muted);font-size:13.5px;line-height:1.6}a{color:var(--accent)}"
    + "footer.site{border-top:1px solid var(--line);margin-top:44px;padding:22px 0 30px;font-size:13px;color:var(--muted)}footer.site a{color:var(--muted)}footer.site a:hover{color:var(--accent)}footer.site a.lic{color:var(--muted)}footer.site a.lic:hover{color:var(--muted)}"
    + "@media (prefers-color-scheme:dark){a{color:var(--accent)}}";
  return "<!doctype html>\n<html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">"
    + "<title>Weekly digest sample | Indie Launch Momentum</title>"
    + '<meta name="description" content="A sample of the Indie Launch Momentum weekly digest — the week&rsquo;s five fastest-moving indie launches.">'
    + '<meta property="og:title" content="Weekly digest sample — Indie Launch Momentum">'
    + '<meta property="og:type" content="website"><meta name="twitter:card" content="summary">'
    + '<link rel="canonical" href="' + esc(ctx.siteUrl) + '/digest/latest.html">'
    + '<script data-goatcounter="https://momentum.goatcounter.com/count" async src="//gc.zgo.at/count.js"><\/script>'
    + "<style>" + css + "</style></head><body>" + head + intro + foot + "</body></html>\n";
}

function buildDigest(snapshot, opt) {
  opt = opt || {};
  const siteUrl = String(opt.siteUrl || process.env.SITE_URL || DEFAULT_SITE_URL).replace(/\/+$/, "");
  const dateStr = (snapshot.generatedAt || new Date().toISOString()).slice(0, 10);
  const items = pickDigestItems(snapshot, opt.n || 5);
  const links = resolveLaunchLinks(items, opt.existingSlugs || [], opt.bs || null, siteUrl);
  const ctx = { siteUrl, dateStr, bs: opt.bs || null, links, generatedAt: snapshot.generatedAt || dateStr };
  const emailHtml = renderDigestHtml(items, ctx);
  return { items, dateStr, siteUrl, links, subject: digestSubject(items), html: emailHtml, sampleHtml: renderSamplePage(emailHtml, items, ctx), text: renderDigestText(items, ctx) };
}

function listLaunchDirs(root) {
  const dir = path.join(root, "launch");
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch (e) { return []; }
}

if (require.main === module) {
  let bs = null;
  try { bs = require("./build-static.cjs"); } catch (e) { /* slugs fall back */ }
  const root = path.join(__dirname, "..");
  const snapshot = JSON.parse(fs.readFileSync(path.join(root, "data/latest.json"), "utf8"));
  const existingSlugs = listLaunchDirs(root);
  if (!existingSlugs.length) console.warn("[digest] WARNING: launch/ is empty — run build-static.cjs first; all Details links will fall back to /daily/");
  const d = buildDigest(snapshot, { bs, existingSlugs });
  const dir = path.join(root, "digest");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "latest.html"), d.sampleHtml);
  fs.writeFileSync(path.join(dir, "email.html"), d.html);
  fs.writeFileSync(path.join(dir, "latest.txt"), d.text);
  fs.writeFileSync(path.join(dir, `${d.dateStr}.html`), d.sampleHtml);
  fs.writeFileSync(path.join(dir, `${d.dateStr}.txt`), d.text);
  console.log(`[digest] date=${d.dateStr} items=${d.items.length} launchDirs=${existingSlugs.length} -> digest/latest.html (sample) + email.html (paste-in) (+txt)`);
  d.items.forEach((it, i) => {
    const l = d.links[it.id];
    console.log(`  ${i + 1}. M${it.momentum} ${String(it.title).slice(0, 60)} -> ${l && l.resolved ? "launch/" + l.slug : "FALLBACK /daily/"}`);
  });
}

module.exports = { esc, fmt, pickDigestItems, statLine, resolveLaunchLinks, renderDigestHtml, renderDigestText, renderSamplePage, digestSubject, buildDigest, listLaunchDirs, LICENSE_LINE, DEFAULT_SITE_URL };
