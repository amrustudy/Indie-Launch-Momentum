"use strict";
/* Pre-renders SEO/shareable pages from the generated snapshots:
   - launch/<slug>/index.html  (top 50 scored, per-launch OG tags)
   - daily/<YYYY-MM-DD>.html + daily/index.html (from data/daily/*.json)
   - sitemap.xml (homepage + daily index/days + launch pages)
   Run after update-data.cjs in the workflow: node scripts/build-static.cjs
   Zero dependencies. Pure helpers are exported for tests. */
const fs = require("fs");
const path = require("path");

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

const CSS = "body{font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;line-height:1.55;margin:0 auto;max-width:860px;padding:24px 20px 64px;background:#f7f7f5;color:#1c1917}"
  + "@media (prefers-color-scheme:dark){body{background:#0a0e13;color:#f1f5f9}}"
  + "a{color:#b45309}@media (prefers-color-scheme:dark){a{color:#f59e0b}}"
  + "h1{font-size:26px;line-height:1.2;letter-spacing:-.01em}li{margin:.45em 0}"
  + ".meta{opacity:.75;font-size:.9em}.card{border:1px solid #8884;border-radius:12px;padding:14px 18px;margin:14px 0}"
  + "dt{font-weight:600}dd{margin:0 0 8px}";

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

function renderLaunchPage(item, ctx) {
  const siteUrl = ctx.siteUrl;
  const slug = ctx.slug;
  const canonical = `${siteUrl}/launch/${slug}/`;
  const receipt = ctx.receiptsById && ctx.receiptsById[item.id];
  const ogDesc = `${item.momentum != null ? "Momentum " + item.momentum + " · " : ""}${item.attention != null ? fmt(item.attention) + " " + (item.attentionUnit || "") : ""}${item.velocityPerHour != null ? " · " + item.velocityPerHour + "/hr" : ""}${item.perDay != null ? " · ~" + fmt(item.perDay) + "/day" : ""} · ${item.sourceLabel || item.source || ""}`;
  const rows = [
    ["Momentum", item.momentum != null ? `${item.momentum} (${item.band || ""})` : null],
    ["Attention", item.attention != null ? `${fmt(item.attention)} ${item.attentionUnit || ""}` : null],
    ["Velocity", item.velocityPerHour != null ? `${item.velocityPerHour}/hr` : (item.perDay != null ? `~${fmt(item.perDay)}/day` : null)],
    ["Source", item.sourceLabel || item.source],
    ["Published", item.publishedAt],
    ["Also on", item.crossSources && item.crossSources.length ? item.crossSources.join(", ") : null],
    ["Hype check", item.hype ? `${item.hype.label}${item.hype.proof ? " · GitHub proof: " + fmt(item.hype.proof.ghStars) + " stars" : ""}` : null],
    ["Receipt", receipt ? `crossed momentum 85 on ${receipt.firstPeak}` : null],
  ].filter((r) => r[1] != null && r[1] !== "");
  const body = `<p><a href="../../">← Indie Launch Momentum</a></p>`
    + `<h1>${esc(item.title)}</h1>`
    + `<p class="meta">${esc(ogDesc)}</p>`
    + `<dl class="card">${rows.map((r) => `<dt>${esc(r[0])}</dt><dd>${esc(String(r[1]))}</dd>`).join("")}</dl>`
    + `<p><a href="${esc(item.url)}" target="_blank" rel="noopener">View on source ↗</a></p>`
    + `<p class="meta">Snapshot ${esc(ctx.generatedAt || "")} · <a href="../../daily/">Daily archive</a> · Data CC BY 4.0 with credit + link.</p>`;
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
