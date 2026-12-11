"use strict";
/* Pre-renders SEO/shareable pages from the generated snapshots:
   - launch/<slug>/index.html  (top 50 scored, per-launch OG tags)
   - daily/<YYYY-MM-DD>.html + daily/index.html (from data/daily/*.json)
   - sitemap.xml (homepage + daily index/days + launch pages)
   Run after update-data.cjs in the workflow: node scripts/build-static.cjs
   Zero dependencies. Pure helpers are exported for tests. */
const fs = require("fs");
const path = require("path");
const core = require("../core.js");

const DEFAULT_SITE_URL = "https://amrustudy.github.io/Indie-Launch-Momentum";

function esc(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function slugify(title) {
  const s = String(title || "launch")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return s || "launch";
}

function launchSlug(item) {
  const tail = String(item.id || "").replace(/^[^:]*:/, "").replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase().slice(-16).replace(/^-+/, "");
  const base = slugify(item.title);
  return tail ? `${base}-${tail}` : base;
}

function fmt(n) { return n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, "") + "k" : String(n); }

const CSS = ":root{--bg:#f7f7f5;--surface:#fff;--line:#e5e5e1;--text:#1c1917;--muted:#57534e;--accent:#d97706}"
  + "@media (prefers-color-scheme:dark){:root{--bg:#0a0e13;--surface:#121922;--line:#212b36;--text:#f1f5f9;--muted:#94a3b8;--accent:#f59e0b}}"
  + "body{font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;line-height:1.55;margin:0;background:var(--bg);color:var(--text)}"
  + "a{color:var(--accent);transition:color .15s ease}a:hover{color:var(--text)}footer a{color:var(--muted)}footer a:hover{color:var(--accent)}footer a.lic{color:var(--muted)}footer a.lic:hover{color:var(--muted)}h1{font-size:26px;line-height:1.2;letter-spacing:-.01em}li{margin:.45em 0}"
  + ".meta{color:var(--muted);font-size:.9em}";

function pageShell(opt) {
  const ogTitle = opt.ogTitle || opt.title;
  const ogDesc = opt.ogDesc || opt.title;
  return "<!doctype html>\n<html lang=\"en\"><head><meta charset=\"utf-8\">"
    + `<title>${esc(opt.title)} | Indie Launch Momentum</title>`
    + `<meta name="description" content="${esc(ogDesc)}">`
    + `<meta property="og:title" content="${esc(ogTitle)}">`
    + `<meta property="og:description" content="${esc(ogDesc)}">`
    + `<meta property="og:type" content="${esc(opt.ogType || "website")}">`
    + `<meta name="twitter:card" content="summary">`
    + `<link rel="canonical" href="${esc(opt.canonical)}">`
    + `<script data-goatcounter="https://momentum.goatcounter.com/count" async src="//gc.zgo.at/count.js"><\/script>`
    + `<style>${CSS}</style></head><body>${opt.body}</body></html>\n`;
}

function bandColor(band) {
  return { breakout: "#dc2626", rising: "#d97706", warming: "#0284c7", cool: "#6b7280" }[band] || "#6b7280";
}
function agoHuman(iso) {
  if (!iso) return "";
  const ms = Date.now() - Date.parse(iso);
  if (isNaN(ms)) return String(iso).slice(0, 10);
  const h = ms / 36e5;
  if (h < 1) return "just now";
  if (h < 24) return Math.round(h) + "h ago";
  return Math.round(h / 24) + "d ago";
}
const LOGO_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M13 2 4.5 13.5h6L11 22l8.5-11.5h-6L13 2Z"/></svg>';
function siteHeader(ctx) {
  return '<header style="position:sticky;top:0;z-index:10;border-bottom:1px solid var(--line);background:var(--bg)"><div style="max-width:860px;margin:0 auto;padding:0 20px;height:60px;display:flex;align-items:center;gap:12px">'
    + '<a href="../../" style="display:flex;align-items:center;gap:10px;text-decoration:none;color:var(--text);font-weight:700;font-size:15px"><span aria-hidden="true" style="display:grid;place-items:center;width:34px;height:34px;border-radius:10px;background:linear-gradient(135deg,#f59e0b,#ef4444);color:#fff">' + LOGO_SVG + '</span> Indie Launch Momentum</a>'
    + '<nav style="margin-left:auto;display:flex;gap:16px;font-size:13px">'
    + '<a href="../../" style="color:var(--muted);text-decoration:none">Board</a>'
    + '<a href="../../tools/" style="color:var(--muted);text-decoration:none">Tools</a>'
    + '<a href="../../daily/" style="color:var(--muted);text-decoration:none">Daily archive</a>'
    + '<a href="../../feeds/rss.xml" style="color:var(--muted);text-decoration:none">RSS</a>'
    + "</nav></div></header>";
}
function siteFooter(ctx) {
  return '<footer style="border-top:1px solid var(--line);margin-top:44px;padding:22px 0 30px;font-size:13px;color:var(--muted)"><div style="max-width:860px;margin:0 auto;padding:0 20px">'
    + '<p><a href="../../about/">About</a> · <a href="../../tools/">Tools</a> · <a href="../../daily/">Daily archive</a> · <a href="../../feeds/rss.xml">RSS</a> · code MIT · data <a class="lic" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a> · Created with Love</p>'
    + '<p>Indie Launch Momentum&rsquo;s own data files are licensed under CC BY 4.0: you can reuse them, including commercially, if you credit Indie Launch Momentum with a link.</p>'
    + '<p class="meta">Snapshot ' + esc(ctx.generatedAt || "") + " · Numbers as reported by each source when checked.</p>"
    + "</div></footer>";
}

function renderLaunchPage(item, ctx) {
  const siteUrl = ctx.siteUrl;
  const slug = ctx.slug;
  const canonical = `${siteUrl}/launch/${slug}/`;
  const receipt = ctx.receiptsById && ctx.receiptsById[item.id];
  const sourceUrl = core.safeHttpUrl(item.url, "");
  const ogDesc = `${item.momentum != null ? "Momentum " + item.momentum + " · " : ""}${item.attention != null ? fmt(item.attention) + " " + (item.attentionUnit || "") : ""}${item.velocityPerHour != null ? " · " + item.velocityPerHour + "/hr" : ""}${item.perDay != null ? " · ~" + fmt(item.perDay) + "/day" : ""} · ${item.sourceLabel || item.source || ""}`;
  const color = bandColor(item.band);
  const tiles = [
    ["Momentum", item.momentum != null ? `${item.momentum} · ${item.band || ""}` : null],
    ["Attention", item.attention != null ? `${fmt(item.attention)} ${item.attentionUnit || ""}` : null],
    ["Velocity", item.velocityPerHour != null ? `${item.velocityPerHour}/hr` : (item.perDay != null ? `~${fmt(item.perDay)}/day` : null)],
    ["Published", item.publishedAt ? `${String(item.publishedAt).slice(0, 10)} (${agoHuman(item.publishedAt)})` : null],
    ["Also on", item.crossSources && item.crossSources.length ? item.crossSources.join(", ") : null],
    ["Hype check", item.hype ? `${item.hype.label}${item.hype.proof ? " · GitHub proof: " + fmt(item.hype.proof.ghStars) + " stars" : ""}` : null],
    ["Receipt", receipt ? `crossed momentum 85 on ${receipt.firstPeak}` : null],
  ].filter((r) => r[1] != null && r[1] !== "");
  const tileHtml = tiles.map((r) => '<div style="min-width:130px"><div style="font-size:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)">' + esc(r[0]) + '</div><div style="font-size:14px;font-weight:600">' + esc(String(r[1])) + "</div></div>").join("");
  const shareText = encodeURIComponent(`${item.title} — M${item.momentum} on Indie Launch Momentum`);
  const body = siteHeader(ctx)
    + '<main style="max-width:860px;margin:0 auto;padding:28px 20px 8px">'
    + '<p><a href="../../">← Back to the board</a></p>'
    + '<section style="border:1px solid var(--line);border-radius:18px;background:var(--surface);padding:22px 22px 18px;margin:16px 0">'
    + '<div style="display:flex;gap:16px;align-items:flex-start">'
    + '<div aria-hidden="true" style="flex:none;width:64px;height:64px;border-radius:50%;border:5px solid ' + color + ';display:grid;place-items:center;font-weight:800;font-size:21px;font-variant-numeric:tabular-nums">' + (item.momentum != null ? item.momentum : "—") + "</div>"
    + '<div style="min-width:0">'
    + '<p style="margin:0;font-size:11px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:' + color + '">' + esc((item.band || "").toUpperCase()) + (item.verifiedTraction ? ' · ★ Verified Traction' : "") + "</p>"
    + '<h1 style="margin:6px 0 4px;font-size:24px;line-height:1.2">' + esc(item.title) + "</h1>"
    + '<p class="meta" style="margin:0">' + esc(ogDesc) + "</p>"
    + "</div></div>"
    + '<div style="display:flex;flex-wrap:wrap;gap:16px 22px;margin-top:18px;padding-top:16px;border-top:1px solid var(--line)">' + tileHtml + "</div>"
    + '<p style="margin:18px 0 0;display:flex;flex-wrap:wrap;gap:10px">'
    + (sourceUrl ? '<a href="' + esc(sourceUrl) + '" target="_blank" rel="noopener" style="display:inline-block;background:var(--accent);color:#fff;font-weight:700;font-size:13px;text-decoration:none;border-radius:10px;padding:10px 16px">View on source ↗</a>' : '<a href="../../daily/" style="display:inline-block;background:var(--accent);color:#fff;font-weight:700;font-size:13px;text-decoration:none;border-radius:10px;padding:10px 16px">See today&rsquo;s board</a>')
    + '<a href="https://twitter.com/intent/tweet?text=' + shareText + "&url=" + encodeURIComponent(canonical) + '" target="_blank" rel="noopener" style="display:inline-block;border:1px solid var(--line);color:var(--text);font-weight:700;font-size:13px;text-decoration:none;border-radius:10px;padding:10px 16px">Share on X</a>'
    + '<a href="../../daily/" style="display:inline-block;border:1px solid var(--line);color:var(--text);font-weight:700;font-size:13px;text-decoration:none;border-radius:10px;padding:10px 16px">Daily archive</a>'
    + "</p></section>"
    + '<p class="meta">Snapshot ' + esc(ctx.generatedAt || "") + " · Numbers as reported by each source when checked. Data CC BY 4.0 with credit + link.</p>"
    + "</main>"
    + siteFooter(ctx);
  return pageShell({ title: item.title, ogTitle: `${item.title} — Momentum ${item.momentum}`, ogDesc, ogType: "article", canonical, body });
}

function scoredOf(snapshot) {
  return ((snapshot && snapshot.raw) || []).filter((i) => i.scored !== false && i.momentum != null)
    .slice().sort((a, b) => (b.momentum || 0) - (a.momentum || 0));
}

function renderDailyPage(dateStr, snapshot, ctx) {
  const items = scoredOf(snapshot).slice(0, 50);
  const newsCount = ((snapshot && snapshot.raw) || []).filter((i) => i.scored === false).length;
  const lis = items.map((it) => {
    const slug = launchSlug(it);
    return `<li><a href="../launch/${esc(slug)}/">${esc(it.title)}</a> <span class="meta">— M${it.momentum} (${esc(it.band || "")}) · ${esc(it.sourceLabel || it.source || "")}${it.attention != null ? " · " + fmt(it.attention) + " " + esc(it.attentionUnit || "") : ""}</span></li>`;
  }).join("\n");
  const body = `<p><a href="../">← Indie Launch Momentum</a> · <a href="./">Daily archive</a></p>`
    + `<h1>Indie launches — ${esc(dateStr)}</h1>`
    + `<p class="meta">Top movers snapshot · ${esc(String(snapshot.generatedAt || dateStr))} · ${newsCount} news items tracked</p>`
    + `<ol>${lis || "<li>No scored items in this snapshot.</li>"}</ol>`;
  return pageShell({ title: `Indie launches ${dateStr}`, ogDesc: `Top indie launches by momentum on ${dateStr} across Show HN, Product Hunt, GitHub and dev.to.`, canonical: `${ctx.siteUrl}/daily/${dateStr}.html`, body });
}

function renderDailyIndex(dates, ctx) {
  const lis = dates.map((d) => `<li><a href="${esc(d)}.html">${esc(d)}</a></li>`).join("\n");
  const body = `<p><a href="../">← Indie Launch Momentum</a></p><h1>Daily archive</h1><p class="meta">One snapshot per day, newest first.</p><ul>${lis || "<li>No snapshots yet.</li>"}</ul>`;
  return pageShell({ title: "Daily archive", ogDesc: "Daily snapshots of indie launch momentum across Show HN, Product Hunt, GitHub and dev.to.", canonical: `${ctx.siteUrl}/daily/`, body });
}

function buildAll(opt) {
  opt = opt || {};
  const root = opt.root || path.join(__dirname, "..");
  const siteUrl = String(opt.siteUrl || process.env.SITE_URL || DEFAULT_SITE_URL).replace(/\/+$/, "");
  const latest = JSON.parse(fs.readFileSync(path.join(root, "data/latest.json"), "utf8"));
  const generatedAt = latest.generatedAt || new Date().toISOString();
  const genDate = generatedAt.slice(0, 10);
  const receiptsById = {};
  (((latest.receipts) || [])).forEach((r) => { receiptsById[r.id] = r; });

  // Launch pages (top 50, regenerated from scratch so stale slugs vanish).
  const launchDir = path.join(root, "launch");
  fs.rmSync(launchDir, { recursive: true, force: true });
  fs.mkdirSync(launchDir, { recursive: true });
  const seen = new Map();
  const slugs = [];
  scoredOf(latest).slice(0, 50).forEach((it) => {
    let slug = launchSlug(it);
    if (seen.has(slug)) { const baseSlug = slug; let n = 2; while (seen.has(`${baseSlug}-${n}`)) n++; slug = `${baseSlug}-${n}`; }
    seen.set(slug, true);
    slugs.push(slug);
    const dir = path.join(launchDir, slug);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "index.html"), renderLaunchPage(it, { siteUrl, slug, receiptsById, generatedAt }));
  });

  // Daily pages from snapshots.
  const dailyDir = path.join(root, "data/daily");
  const dates = fs.existsSync(dailyDir)
    ? fs.readdirSync(dailyDir).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).map((f) => f.replace(/\.json$/, "")).sort().reverse()
    : [];
  const outDaily = path.join(root, "daily");
  fs.mkdirSync(outDaily, { recursive: true });
  dates.forEach((d) => {
    const snap = JSON.parse(fs.readFileSync(path.join(dailyDir, d + ".json"), "utf8"));
    fs.writeFileSync(path.join(outDaily, d + ".html"), renderDailyPage(d, snap, { siteUrl }));
  });
  fs.writeFileSync(path.join(outDaily, "index.html"), renderDailyIndex(dates, { siteUrl }));

  // Sitemap: homepage + daily index/days + launch pages.
  const urls = [
    `<url><loc>${esc(siteUrl)}/</loc><lastmod>${esc(genDate)}</lastmod><changefreq>hourly</changefreq><priority>1.0</priority></url>`,
    `<url><loc>${esc(siteUrl)}/daily/</loc><lastmod>${esc(genDate)}</lastmod><changefreq>daily</changefreq><priority>0.8</priority></url>`,
    `<url><loc>${esc(siteUrl)}/tools/</loc><lastmod>${esc(genDate)}</lastmod><changefreq>weekly</changefreq><priority>0.6</priority></url>`,
    `<url><loc>${esc(siteUrl)}/about/</loc><lastmod>${esc(genDate)}</lastmod><changefreq>monthly</changefreq><priority>0.6</priority></url>`,
  ];
  dates.forEach((d) => urls.push(`<url><loc>${esc(siteUrl)}/daily/${esc(d)}.html</loc><lastmod>${esc(d)}</lastmod><changefreq>monthly</changefreq><priority>0.7</priority></url>`));
  slugs.forEach((s) => urls.push(`<url><loc>${esc(siteUrl)}/launch/${esc(s)}/</loc><lastmod>${esc(genDate)}</lastmod><changefreq>daily</changefreq><priority>0.8</priority></url>`));
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
  fs.writeFileSync(path.join(root, "sitemap.xml"), sitemap);

  return { launches: slugs, dailies: dates, sitemapUrls: urls.length, generatedAt };
}

if (require.main === module) {
  const res = buildAll({});
  console.log(`[build-static] launches=${res.launches.length} dailies=${res.dailies.length} sitemapUrls=${res.sitemapUrls}`);
}

module.exports = { esc, slugify, launchSlug, fmt, pageShell, renderLaunchPage, renderDailyPage, renderDailyIndex, scoredOf, buildAll, DEFAULT_SITE_URL };
