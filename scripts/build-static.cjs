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

const CSS = ":root{--bg:#f7f7f5;--surface:#fff;--surface2:#f1f1ee;--line:#e5e5e1;--text:#1c1917;--muted:#57534e;--accent:#d97706;--accent-soft:rgba(217,119,6,.10);--shadow:0 2px 6px rgba(28,25,23,.06),0 18px 44px -14px rgba(28,25,23,.18)}"
  + "@media (prefers-color-scheme:dark){:root{--bg:#0a0e13;--surface:#121922;--surface2:#1a232e;--line:#212b36;--text:#f1f5f9;--muted:#94a3b8;--accent:#f59e0b;--accent-soft:rgba(245,158,11,.14);--shadow:0 2px 6px rgba(0,0,0,.4),0 18px 44px -14px rgba(0,0,0,.6)}}"
  + "body{font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;line-height:1.55;margin:0;background:var(--bg);color:var(--text)}"
  + "a{color:var(--accent);transition:color .15s ease}a:hover{color:var(--text)}h1{font-size:26px;line-height:1.2;letter-spacing:-.01em}h2{font-size:19px}li{margin:.45em 0}"
  + ".meta{color:var(--muted);font-size:.9em}.wrap{max-width:860px;margin:0 auto;padding:0 20px}"
  + "header.site{position:sticky;top:0;z-index:10;border-bottom:1px solid var(--line);background:color-mix(in srgb,var(--bg) 82%,transparent);backdrop-filter:blur(8px)}"
  + ".bar{display:flex;align-items:center;gap:12px;height:60px}.logo{display:flex;align-items:center;gap:10px;text-decoration:none;color:var(--text);font-weight:700;font-size:15px}"
  + ".mark{display:grid;place-items:center;width:34px;height:34px;border-radius:10px;background:linear-gradient(135deg,#f59e0b,#ef4444);color:#fff}"
  + "nav.main{margin-left:auto;display:flex;gap:16px;font-size:13px}nav.main a{color:var(--muted);text-decoration:none}nav.main a:hover{color:var(--accent);text-decoration:underline}"
  + "main{max-width:860px;margin:0 auto;padding:28px 20px 8px}"
  + "footer.site{border-top:1px solid var(--line);margin-top:44px;padding:22px 0 30px;font-size:13px;color:var(--muted)}"
  + "footer.site a{color:var(--muted)}footer.site a:hover{color:var(--accent)}footer.site a.lic{color:var(--muted)}footer.site a.lic:hover{color:var(--muted)}"
  + ".statgrid{display:flex;flex-wrap:wrap;gap:14px 26px;margin:16px 0}.statgrid .v{font-size:20px;font-weight:800;font-variant-numeric:tabular-nums}.statgrid .k{font-size:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}"
  + ".dcard{border:1px solid var(--line);border-radius:14px;background:var(--surface);padding:14px 18px;margin:12px 0;transition:transform .15s ease,border-color .15s ease}.dcard:hover{transform:translateY(-2px);border-color:var(--accent);box-shadow:var(--shadow)}"
  + ".ttabs{display:inline-flex;flex-wrap:wrap;gap:4px;background:var(--surface2);border:1px solid var(--line);border-radius:999px;padding:4px;margin:14px 0 6px}"
  + ".ttab{border:0;background:transparent;color:var(--muted);font:inherit;font-weight:700;font-size:13px;border-radius:999px;padding:7px 16px;cursor:pointer;transition:color .15s ease,background-color .15s ease}"
  + ".ttab:hover{color:var(--accent)}"
  + ".ttab[aria-selected=true]{background:var(--surface);color:var(--text);box-shadow:var(--shadow)}"
  + "@media (prefers-reduced-motion:reduce){*{transition:none!important}}";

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
  const b = (ctx && ctx.base) || "../../";
  return '<header class="site"><div class="wrap bar">'
    + '<a class="logo" href="' + b + '"><span class="mark" aria-hidden="true">' + LOGO_SVG + '</span> Indie Launch Momentum</a>'
    + '<nav class="main" aria-label="Site">'
    + '<a href="' + b + '">Board</a>'
    + '<a href="' + b + 'about/">About</a>'
    + '<a href="' + b + 'recap/">Recap</a>'
    + '<a href="' + b + 'feeds/rss.xml">RSS</a>'
    + "</nav></div></header>";
}
function siteFooter(ctx) {
  const b = (ctx && ctx.base) || "../../";
  return '<footer class="site"><div class="wrap">'
    + '<p><a href="' + b + 'about/">About</a> · <a href="' + b + 'tools/">Tools</a> · <a href="' + b + 'daily/">Daily archive</a> · <a href="' + b + 'recap/">Recap</a> · <a href="' + b + 'trends/">Trending</a> · <a href="' + b + 'feeds/rss.xml">RSS</a> · code MIT · data <a class="lic" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a> · Created with Love</p>'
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

function dailySummary(snapshot) {
  const raw = (snapshot && snapshot.raw) || [];
  const scored = raw.filter((i) => i.scored !== false);
  const sorted = scored.slice().sort((a, b) => (b.momentum || 0) - (a.momentum || 0));
  return {
    tracked: raw.length,
    scored: scored.length,
    news: raw.filter((i) => i.scored === false).length,
    breakouts: ((snapshot && snapshot.breakouts) || []).length,
    verified: scored.filter((i) => i.verifiedTraction).length,
    top: sorted[0] || null,
  };
}

function statStrip(sum) {
  const cell = (k, v) => '<div><div class="v">' + esc(String(v)) + '</div><div class="k">' + esc(k) + "</div></div>";
  return '<div class="statgrid">' + cell("Tracked", sum.tracked) + cell("Scored", sum.scored) + cell("News", sum.news) + cell("Breakouts", sum.breakouts) + cell("★ Verified", sum.verified) + "</div>";
}

function dayNav(dates, current) {
  const i = dates.indexOf(current);
  const prev = i >= 0 && i + 1 < dates.length ? dates[i + 1] : null;
  const next = i > 0 ? dates[i - 1] : null;
  const link = (d, label) => d ? '<a href="' + esc(d) + '.html">' + label + "</a>" : "<span class='meta'>" + label + "</span>";
  return '<p style="display:flex;gap:16px;flex-wrap:wrap">' + link(next, "← Newer day") + link(prev, "Older day →") + "</p>";
}

function renderDailyPage(dateStr, snapshot, ctx) {
  const sum = dailySummary(snapshot);
  const items = scoredOf(snapshot).slice(0, 10);
  const cards = items.map((it) => {
    const slug = launchSlug(it);
    const color = bandColor(it.band);
    return '<div class="dcard"><div style="display:flex;gap:12px;align-items:flex-start">'
      + '<span aria-hidden="true" style="margin-top:5px;width:10px;height:10px;border-radius:50%;background:' + color + ';flex:none"></span>'
      + '<div style="min-width:0;flex:1"><a href="../launch/' + esc(slug) + '/" style="font-weight:600;font-size:15px;line-height:1.35">' + esc(it.title) + "</a>"
      + '<p class="meta" style="margin:4px 0 0">M' + it.momentum + " · " + esc(it.band || "") + " · " + esc(it.sourceLabel || it.source || "") + (it.attention != null ? " · " + fmt(it.attention) + " " + esc(it.attentionUnit || "") : "") + (it.verifiedTraction ? " · ★ Verified Traction" : "") + "</p></div></div></div>";
  }).join("\n");
  const body = siteHeader(ctx)
    + "<main>"
    + '<p class="eyebrow">Daily archive</p>'
    + "<h1>Indie launches — " + esc(dateStr) + "</h1>"
    + '<p class="meta">Top movers snapshot · ' + esc(String(snapshot.generatedAt || dateStr)) + "</p>"
    + statStrip(sum)
    + "<h2>Top 10 that day</h2>"
    + (cards || '<p class="meta">No scored items in this snapshot.</p>')
    + '<p class="meta">Full top-50 details live on each launch page above.</p>'
    + (ctx.dates ? dayNav(ctx.dates, dateStr) : "")
    + "</main>"
    + siteFooter(ctx);
  return pageShell({ title: `Indie launches ${dateStr}`, ogDesc: `Top indie launches by momentum on ${dateStr} across Show HN, Product Hunt, GitHub and dev.to.`, canonical: `${ctx.siteUrl}/daily/${dateStr}.html`, body });
}

function renderDailyIndex(dates, ctx) {
  const cards = (ctx.summaries || []).map((s) => {
    const top = s.top;
    const topLine = top ? 'Top: <a href="../launch/' + esc(launchSlug(top)) + '/">' + esc(top.title) + "</a> <span class='meta'>(M" + top.momentum + ")</span>" : "<span class='meta'>No scored items</span>";
    const weekday = (() => { try { return new Date(s.date + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" }); } catch (e) { return ""; } })();
    return '<div class="dcard"><p style="margin:0 0 4px"><a href="' + esc(s.date) + '.html" style="font-size:17px;font-weight:700">' + esc(s.date) + '</a> <span class="meta">' + esc(weekday) + "</span></p>"
      + '<p style="margin:4px 0">' + topLine + "</p>"
      + '<p class="meta" style="margin:0">' + s.tracked + " tracked · " + s.scored + " scored · " + s.breakouts + " breakouts · ★ " + s.verified + " verified</p></div>";
  }).join("\n");
  const body = siteHeader(ctx)
    + "<main>"
    + '<p class="eyebrow">Archive</p><h1>Daily archive</h1><p class="meta">One frozen board per day — what moved, newest first. Open a day for its top 10 and stats.</p>'
    + (cards || '<p class="meta">No snapshots yet.</p>')
    + "</main>"
    + siteFooter(ctx);
  return pageShell({ title: "Daily archive", ogDesc: "Daily snapshots of indie launch momentum across Show HN, Product Hunt, GitHub and dev.to.", canonical: `${ctx.siteUrl}/daily/`, body });
}

/* ---- Plan 14 History engine: weekly recaps + monthly winners ---- */

function percentileOf(values, v) {
  if (!values.length) return 50;
  let less = 0;
  let equal = 0;
  values.forEach((x) => { if (x < v) less++; else if (x === v) equal++; });
  return 100 * (less + equal / 2) / values.length;
}

function velocityOf(it) {
  if (it.velocityPerHour != null) return it.velocityPerHour;
  if (it.perDay != null) return it.perDay / 24;
  if (it.attention != null && it.ageHours) return it.attention / it.ageHours;
  return null;
}

/* Per-day winner ranking over engagement items. DayScore (published on
   /recap/): 40% momentum + 30% within-day velocity percentile +
   20% GitHub proof (hype.use, absent = neutral 50) +
   10% cross-source corroboration (40 + 30 per extra source, cap 100). */
function dayScores(snapshot) {
  const pool = ((snapshot && snapshot.raw) || []).filter((i) => i.scored !== false && i.momentum != null && i.scoreMode === "engagement");
  const velocities = pool.map(velocityOf).filter((v) => v != null);
  return pool.map((it) => {
    const vel = velocityOf(it);
    const velocity = vel == null ? 50 : percentileOf(velocities, vel);
    const proof = it.hype && it.hype.use != null ? it.hype.use : 50;
    const corroboration = Math.min(100, 40 + 30 * ((it.crossSources || []).length));
    const dayScore = 0.4 * it.momentum + 0.3 * velocity + 0.2 * proof + 0.1 * corroboration;
    return Object.assign({}, it, { dayScore, scoreParts: { momentum: it.momentum, velocity, proof, corroboration } });
  }).sort((a, b) => (b.dayScore - a.dayScore) || (b.momentum - a.momentum) || (b.scoreParts.velocity - a.scoreParts.velocity) || String(a.id).localeCompare(String(b.id)));
}

function addDays(dateStr, n) {
  const d = new Date(String(dateStr).slice(0, 10) + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function mondayOf(dateStr) {
  const d = new Date(String(dateStr).slice(0, 10) + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

function fmtDay(dateStr) {
  try { return new Date(String(dateStr).slice(0, 10) + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }); } catch (e) { return String(dateStr); }
}

const WEEK_BADGES = { 7: "Everyday Legend", 6: "Nearly Unstoppable", 5: "Week Regular", 4: "Strong Contender", 3: "Rising Repeat", 2: "Double Feature" };
function weekBadge(daysTop2) {
  return WEEK_BADGES[daysTop2] ? { days: daysTop2, name: WEEK_BADGES[daysTop2] } : null;
}

const MONTH_PODIUM_BADGES = ["Bolt of the Month", "Spark of the Month", "Flash of the Month"];

/* Week aggregation: top-2 per day deduped; WeekScore = sum of DayScores
   on days placed top-2. Badge tiers by days-in-top-2 (see WEEK_BADGES). */
function aggregateWeek(snapshots, startDate, endDate) {
  const inWin = (snapshots || []).filter((s) => {
    const d = s.date || String(s.generatedAt || "").slice(0, 10);
    return d >= startDate && d <= endDate;
  }).sort((a, b) => String(a.date || a.generatedAt).localeCompare(String(b.date || b.generatedAt)));
  const byId = new Map();
  const days = [];
  inWin.forEach((s) => {
    const date = s.date || String(s.generatedAt || "").slice(0, 10);
    const winners = dayScores(s).slice(0, 2);
    days.push({ date, winners });
    winners.forEach((it) => {
      let e = byId.get(it.id);
      if (!e) {
        e = { best: it, peakDate: date, peakDayScore: it.dayScore, weekScore: 0, top2Dates: [] };
        byId.set(it.id, e);
      }
      e.weekScore += it.dayScore;
      e.top2Dates.push(date);
      if (it.dayScore > e.peakDayScore) {
        e.peakDayScore = it.dayScore;
        e.best = it;
        e.peakDate = date;
      }
    });
  });
  const entries = [...byId.values()].map((e) => Object.assign({}, e.best, {
    weekScore: Math.round(e.weekScore * 10) / 10,
    peakDayScore: Math.round(e.peakDayScore * 10) / 10,
    daysTop2: e.top2Dates.length,
    daysPresent: e.top2Dates.length,
    top2Dates: e.top2Dates.slice(),
    peakDate: e.peakDate,
    weekBadge: weekBadge(e.top2Dates.length),
  })).sort((a, b) => (b.weekScore - a.weekScore) || (b.peakDayScore - a.peakDayScore) || String(a.id).localeCompare(String(b.id)));
  return { startDate, endDate, daysCovered: days.length, complete: days.length >= 7, days, entries };
}

/* Month aggregation: daily #1 per date present; MonthScore = peak
   DayScore + 0.3 x sum of DayScores on other days present.
   Podium badges: Bolt / Spark / Flash of the Month. */
function aggregateMonth(snapshots, yearMonth) {
  const inMonth = (snapshots || []).filter((s) => String(s.date || s.generatedAt || "").slice(0, 7) === yearMonth)
    .sort((a, b) => String(a.date || a.generatedAt).localeCompare(String(b.date || b.generatedAt)));
  const byId = new Map();
  const days = [];
  inMonth.forEach((s) => {
    const date = s.date || String(s.generatedAt || "").slice(0, 10);
    const ranked = dayScores(s);
    if (ranked.length) days.push({ date, winner: ranked[0] });
    ranked.forEach((it) => {
      let e = byId.get(it.id);
      if (!e) {
        e = { best: it, peakDate: date, peakDayScore: it.dayScore, sum: 0, days: new Set(), winDays: [] };
        byId.set(it.id, e);
      }
      e.sum += it.dayScore;
      e.days.add(date);
      if (it.dayScore > e.peakDayScore) {
        e.peakDayScore = it.dayScore;
        e.best = it;
        e.peakDate = date;
      }
      if (ranked.length && ranked[0].id === it.id) e.winDays.push(date);
    });
  });
  const entries = [...byId.values()].map((e) => Object.assign({}, e.best, {
    peakDate: e.peakDate,
    peakDayScore: Math.round(e.peakDayScore * 10) / 10,
    monthScore: Math.round((e.peakDayScore + 0.3 * (e.sum - e.peakDayScore)) * 10) / 10,
    daysPresent: e.days.size,
    winDays: e.winDays.slice(),
    wonDays: e.winDays.length,
  })).sort((a, b) => (b.monthScore - a.monthScore) || (b.peakDayScore - a.peakDayScore) || String(a.id).localeCompare(String(b.id)));
  const podium = entries.slice(0, 3).map((e, i) => Object.assign({}, e, { place: i + 1, monthBadge: MONTH_PODIUM_BADGES[i] }));
  const y = Number(yearMonth.slice(0, 4));
  const m = Number(yearMonth.slice(5, 7));
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { yearMonth, daysCovered: days.length, daysInMonth: dim, complete: days.length >= dim, days, entries, podium };
}

function badgeChip(text, bg, fg) {
  return '<span style="display:inline-block;background:' + bg + ';color:' + fg + ';font-size:11px;font-weight:700;border-radius:999px;padding:2px 9px">' + esc(text) + "</span>";
}

function weekBadgeChip(entry) {
  if (!entry.weekBadge) return "";
  const styles = {
    7: ["linear-gradient(135deg,#f59e0b,#ef4444)", "#fff"],
    6: ["#b45309", "#fff"],
    5: ["#d97706", "#fff"],
    4: ["var(--accent-soft)", "var(--text)"],
    3: ["var(--surface2)", "var(--text)"],
    2: ["var(--surface2)", "var(--muted)"],
  };
  const st = styles[entry.daysTop2] || styles[2];
  return badgeChip(entry.weekBadge.name + " · " + entry.daysTop2 + "/7 days", st[0], st[1]);
}

function monthBadgeChip(entry) {
  const styles = [
    ["linear-gradient(135deg,#f59e0b,#ef4444)", "#fff"],
    ["#94a3b8", "#fff"],
    ["#b45309", "#fff"],
  ];
  const st = styles[(entry.place || 1) - 1] || styles[2];
  return badgeChip(entry.place + " · " + entry.monthBadge, st[0], st[1]);
}

function rankMedallion(num, ring, featured) {
  const size = featured ? 64 : 56;
  return '<div aria-hidden="true" style="flex:none;width:' + size + 'px;height:' + size + 'px;border-radius:50%;border:5px solid ' + ring + ';display:grid;place-items:center;font-weight:800;font-size:' + (featured ? 22 : 19) + 'px;font-variant-numeric:tabular-nums">' + esc(String(num)) + "</div>";
}

function weekTiles(it) {
  return [
    ["Momentum", "M" + it.momentum + " · " + (it.band || "")],
    ["Week score", it.weekScore],
    ["Peak day", it.peakDate],
    ["Top-2 days", it.daysTop2 + "/7"],
    it.attention != null ? ["Attention", fmt(it.attention) + " " + (it.attentionUnit || "")] : null,
  ].filter(Boolean);
}

function monthTiles(it) {
  return [
    ["Momentum", "M" + it.momentum + " · " + (it.band || "")],
    ["Month score", it.monthScore],
    ["Peak day", it.peakDate],
    ["Won days", it.wonDays],
    ["Days present", it.daysPresent],
    it.attention != null ? ["Attention", fmt(it.attention) + " " + (it.attentionUnit || "")] : null,
  ].filter(Boolean);
}

/* Rich history card (Plan 14 follow-up): rank medallion, eyebrow, title +
   badge, detail tiles (launch-page pattern), accent CTA to the frozen
   daily board. Podium variant via opts.featured + opts.place. */
function historyCard(it, opts) {
  opts = opts || {};
  const src = core.safeHttpUrl(it.url, "");
  const color = bandColor(it.band);
  const titleSize = opts.featured ? 17 : 15;
  const title = src
    ? '<a href="' + esc(src) + '" target="_blank" rel="noopener" style="font-weight:600;font-size:' + titleSize + 'px;line-height:1.35">' + esc(it.title) + "</a>"
    : '<span style="font-weight:600;font-size:' + titleSize + 'px;line-height:1.35">' + esc(it.title) + "</span>";
  const ring = opts.place === 1 ? "#f59e0b" : opts.place === 2 ? "#94a3b8" : opts.place === 3 ? "#b45309" : color;
  const eyebrow = esc((it.band || "").toUpperCase()) + " · " + esc(it.sourceLabel || it.source || "") + (it.verifiedTraction ? " · ★ Verified Traction" : "");
  const tiles = (opts.tiles || []).filter((t) => t[1] != null && t[1] !== "").map((t) =>
    '<div style="min-width:108px"><div style="font-size:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)">' + esc(t[0]) + '</div><div style="font-size:14px;font-weight:600">' + esc(String(t[1])) + "</div></div>").join("");
  const dailyHref = esc(opts.base || "../../") + "daily/" + esc(opts.dailyDate || "") + ".html";
  return '<div class="dcard" style="padding:' + (opts.featured ? "20px 22px" : "18px 20px") + '"><div style="display:flex;gap:16px;align-items:flex-start">'
    + rankMedallion(opts.rank != null ? opts.rank : "—", ring, opts.featured)
    + '<div style="min-width:0;flex:1">'
    + '<p style="margin:0;font-size:11px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:' + color + '">' + eyebrow + "</p>"
    + '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:4px"><span style="flex:1;min-width:180px">' + title + "</span>" + (opts.badgeHtml || "") + "</div>"
    + (tiles ? '<div style="display:flex;flex-wrap:wrap;gap:14px 22px;margin-top:14px;padding-top:14px;border-top:1px solid var(--line)">' + tiles + "</div>" : "")
    + '<p style="margin:14px 0 0"><a href="' + dailyHref + '" style="display:inline-block;background:var(--accent);color:#fff;font-weight:700;font-size:13px;text-decoration:none;border-radius:10px;padding:8px 14px">Daily board that day →</a></p>'
    + "</div></div></div>";
}

function renderHistoryWeek(agg, ctx) {
  const base = ctx.base || "../../";
  const cards = agg.entries.map((it, i) => historyCard(it, { rank: i + 1, badgeHtml: weekBadgeChip(it), tiles: weekTiles(it), dailyDate: it.peakDate, base })).join("\n");
  const dayCards = agg.days.map((d) => {
    const titles = d.winners.map((w) => '<div style="font-weight:600;line-height:1.4">' + esc(w.title) + ' <span class="meta">(score ' + Math.round(w.dayScore * 10) / 10 + ")</span></div>").join("");
    return '<div class="dcard" style="margin:0"><p style="margin:0 0 6px"><a href="' + esc(base) + "daily/" + esc(d.date) + '.html" style="font-weight:700">' + esc(d.date) + "</a></p>" + (titles || '<span class="meta">No scored engagement items</span>') + "</div>";
  }).join("\n");
  const dayRows = dayCards ? '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px">' + dayCards + "</div>" : "";
  const status = agg.complete ? "Completed week" : "In progress — " + agg.daysCovered + " of 7 days have boards so far; badges provisional";
  const body = siteHeader(ctx)
    + "<main>"
    + '<p class="eyebrow">Recap · Weekly</p>'
    + "<h1>Week of " + esc(fmtDay(agg.startDate)) + " – " + esc(fmtDay(agg.endDate)) + "</h1>"
    + '<p class="meta">' + esc(status) + " · Ranked by WeekScore — the sum of daily scores on days an item placed in the day's top 2. Badges reward showing up again and again.</p>"
    + (cards || '<p class="meta">No weekly winners yet for this week.</p>')
    + "<h2>Day by day — top 2 each day</h2>"
    + (dayRows || '<p class="meta">No daily boards in this week yet.</p>')
    + '<p class="meta">How winners are picked: see <a href="' + esc(base) + 'recap/">Recap</a>. Daily scores combine momentum, velocity, GitHub proof and cross-source presence (weights on that page). Boards are end-of-day snapshots.</p>'
    + "</main>"
    + siteFooter(ctx);
  return pageShell({ title: `Weekly recap ${agg.startDate}`, ogDesc: `Top indie launch movers for the week of ${agg.startDate} to ${agg.endDate}, ranked by sustained daily scores.`, canonical: `${ctx.siteUrl}/recap/week/${agg.startDate}.html`, body });
}

function renderHistoryMonth(agg, ctx) {
  const base = ctx.base || "../../";
  const byId = new Map(agg.entries.map((e) => [e.id, e]));
  const podiumCards = agg.podium.map((it) => historyCard(it, { rank: it.place, place: it.place, featured: true, badgeHtml: monthBadgeChip(it), tiles: monthTiles(it), dailyDate: it.peakDate, base })).join("\n");
  const dayCards = agg.days.map((d) => {
    const w = d.winner;
    const entry = byId.get(w.id);
    const wonChip = entry && entry.wonDays > 1 ? " " + badgeChip("Won " + entry.wonDays + " days", "var(--accent-soft)", "var(--text)") : "";
    const src = core.safeHttpUrl(w.url, "");
    const title = src ? '<a href="' + esc(src) + '" target="_blank" rel="noopener" style="font-weight:600">' + esc(w.title) + "</a>" : esc(w.title);
    return '<div class="dcard" style="margin:0"><p style="margin:0 0 4px"><a href="' + esc(base) + "daily/" + esc(d.date) + '.html" style="font-weight:700">' + esc(d.date) + "</a>" + wonChip + '</p><p style="margin:0">' + title + ' <span class="meta">· Day score ' + Math.round(w.dayScore * 10) / 10 + " · M" + w.momentum + " · " + esc(w.sourceLabel || w.source || "") + "</span></p></div>";
  }).join("\n");
  const dayRows = dayCards ? '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px">' + dayCards + "</div>" : "";
  const status = agg.complete ? "Completed month" : "In progress — " + agg.daysCovered + " of " + agg.daysInMonth + " days so far; podium provisional";
  const body = siteHeader(ctx)
    + "<main>"
    + '<p class="eyebrow">Recap · Monthly winners</p>'
    + "<h1>" + esc(agg.yearMonth) + " — month in launches</h1>"
    + '<p class="meta">' + esc(status) + " · One daily winner per day; the month podium is ranked by MonthScore — peak daily score plus sustained presence across the month.</p>"
    + "<h2>Podium</h2>"
    + (podiumCards || '<p class="meta">No monthly podium yet.</p>')
    + "<h2>Daily winners</h2>"
    + (dayRows || '<p class="meta">No daily boards in this month yet.</p>')
    + '<p class="meta">How winners are picked: see <a href="' + esc(base) + 'recap/">Recap</a>. Daily scores combine momentum, velocity, GitHub proof and cross-source presence (weights on that page). Boards are end-of-day snapshots.</p>'
    + "</main>"
    + siteFooter(ctx);
  return pageShell({ title: `Monthly winners ${agg.yearMonth}`, ogDesc: `Daily winners and the top indie launches of ${agg.yearMonth} by sustained momentum.`, canonical: `${ctx.siteUrl}/recap/month/${agg.yearMonth}.html`, body });
}

function renderHistoryIndex(weeks, months, ctx) {
  const base = ctx.base || "../";
  const latestWeek = weeks[0];
  const latestMonth = months[0];
  const weekTop = latestWeek && latestWeek.entries.length
    ? latestWeek.entries.slice(0, 3).map((it, i) => historyCard(it, { rank: i + 1, badgeHtml: weekBadgeChip(it), tiles: weekTiles(it), dailyDate: it.peakDate, base })).join("\n")
    : '<p class="meta">No completed week yet.</p>';
  const monthPodium = latestMonth && latestMonth.podium.length
    ? latestMonth.podium.map((it) => historyCard(it, { rank: it.place, place: it.place, featured: true, badgeHtml: monthBadgeChip(it), tiles: monthTiles(it), dailyDate: it.peakDate, base })).join("\n")
    : '<p class="meta">No completed month yet.</p>';
  const weekLinks = weeks.map((w) => {
    const top = w.entries[0];
    const topLine = top ? '<p style="margin:6px 0 0;font-weight:600">' + esc(top.title) + " " + weekBadgeChip(top) + "</p>" : "";
    return '<div class="dcard"><p style="margin:0"><a href="week/' + esc(w.startDate) + '.html" style="font-size:16px;font-weight:700">Week of ' + esc(fmtDay(w.startDate)) + " – " + esc(fmtDay(w.endDate)) + '</a> <span class="meta">' + (w.complete ? "completed" : "in progress · " + w.daysCovered + "/7 days") + "</span></p>" + topLine + "</div>";
  }).join("\n");
  const monthLinks = months.map((m) => {
    const top = m.podium[0];
    const topLine = top ? '<p style="margin:6px 0 0;font-weight:600">' + esc(top.title) + " " + monthBadgeChip(top) + "</p>" : "";
    return '<div class="dcard"><p style="margin:0"><a href="month/' + esc(m.yearMonth) + '.html" style="font-size:16px;font-weight:700">' + esc(m.yearMonth) + '</a> <span class="meta">' + (m.complete ? "completed" : "in progress · " + m.daysCovered + "/" + m.daysInMonth + " days") + "</span></p>" + topLine + "</div>";
  }).join("\n");
  const body = siteHeader(ctx)
    + "<main>"
    + '<p class="eyebrow">Recap</p>'
    + "<h1>Last week &amp; last month, recapped.</h1>"
    + '<p class="meta">Who actually kept moving — daily winners rolled up into weekly and monthly honours, from the same frozen daily boards as the <a href="' + esc(base) + 'daily/">Daily archive</a>.</p>'
    + "<h2>Latest week</h2>" + weekTop
    + (latestWeek ? '<p><a href="week/' + esc(latestWeek.startDate) + '.html">Full week recap →</a></p>' : "")
    + "<h2>Latest month — podium</h2>" + monthPodium
    + (latestMonth ? '<p><a href="month/' + esc(latestMonth.yearMonth) + '.html">Full month page →</a></p>' : "")
    + "<h2>How winners are picked</h2>"
    + '<p class="meta" style="line-height:1.7">Every day, each scored launch gets a <strong>daily score</strong> out of 100: <strong>40%</strong> momentum (points/votes/reactions per hour vs that day&rsquo;s launches), <strong>30%</strong> velocity percentile (absolute pace that day), <strong>20%</strong> GitHub proof (stars where the same product is found on GitHub; launches without a GitHub match get a neutral 50, disclosed here rather than hidden), <strong>10%</strong> cross-source presence (also on Show HN / Product Hunt / dev.to / GitHub). Weekly honours go to the <strong>top 2 of each day</strong>; an item&rsquo;s WeekScore sums its daily scores on those days, and badges reward repeat appearances (2–7 days). Monthly honours start from each day&rsquo;s #1; the podium (Bolt / Spark / Flash of the Month) ranks by peak daily score plus sustained presence. Only launches people talked about (Show HN, Product Hunt, dev.to) can win days — GitHub stars count as proof, not buzz. Daily boards are end-of-day snapshots, so “peak” means best end-of-day standing that day.</p>'
    + "<h2>Archive — weeks</h2>" + (weekLinks || '<p class="meta">No weeks yet.</p>')
    + "<h2>Archive — months</h2>" + (monthLinks || '<p class="meta">No months yet.</p>')
    + "</main>"
    + siteFooter(ctx);
  return pageShell({ title: "Recap — weekly & monthly top movers", ogDesc: "Weekly recaps and monthly winners of Indie Launch Momentum, ranked by sustained daily momentum scores.", canonical: `${ctx.siteUrl}/recap/`, body });
}

/* ---- Plan 15 Trends page: GitHub + Hugging Face top-10 cards ---- */

function trendHue(str) {
  let h = 0;
  const s = String(str || "");
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % 360;
}

function trendRing(rank) {
  return rank === 1 ? "#fbbf24" : rank === 2 ? "#94a3b8" : rank === 3 ? "#7c2d12" : "#0284c7";
}

function trendTiles(pairs) {
  const html = pairs.filter((t) => t && t[1] != null && t[1] !== "").map((t) =>
    '<div style="min-width:96px"><div style="font-size:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)">' + esc(t[0]) + '</div><div style="font-size:14px;font-weight:600' + (t[2] ? ";color:var(--accent)" : "") + '">' + esc(String(t[1])) + "</div></div>").join("");
  return html ? '<div style="display:flex;flex-wrap:wrap;gap:12px 22px;margin-top:14px;padding-top:14px;border-top:1px solid var(--line)">' + html + "</div>" : "";
}

function trendChips(items) {
  if (!items || !items.length) return "";
  return '<p style="margin:8px 0 0;display:flex;flex-wrap:wrap;gap:6px">' + items.map((t) => badgeChip(t, "var(--surface2)", "var(--muted)")).join("") + "</p>";
}

function trendCardShell(rank, imageHtml, eyebrow, titleHtml, descHtml, chipsHtml, tilesHtml, ctaHtml) {
  return '<div class="dcard" style="padding:0;overflow:hidden;margin:0">'
    + imageHtml
    + '<div style="padding:16px 18px 18px"><div style="display:flex;gap:14px;align-items:flex-start">'
    + rankMedallion(rank, trendRing(rank), false)
    + '<div style="min-width:0;flex:1">'
    + '<p style="margin:0;font-size:11px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:var(--accent)">' + eyebrow + "</p>"
    + '<p style="margin:4px 0 0">' + titleHtml + "</p>"
    + descHtml + chipsHtml + tilesHtml
    + '<p style="margin:14px 0 0">' + ctaHtml + "</p>"
    + "</div></div></div></div>";
}

function trendCardGh(it, rank, base) {
  const src = core.safeHttpUrl(it.url, base + "trends/");
  const hue = trendHue(it.language || it.name);
  const og = "https://opengraph.githubassets.com/1/" + encodeURI(it.name || "");
  const monogram = esc(String(it.owner || it.name || "?").charAt(0).toUpperCase());
  const imageHtml = '<div style="position:relative;height:180px;overflow:hidden;background:linear-gradient(135deg,hsl(' + hue + ' 65% 42%),hsl(' + ((hue + 50) % 360) + ' 65% 30%))">'
    + '<div aria-hidden="true" style="position:absolute;inset:0;display:grid;place-items:center;font-size:52px;font-weight:800;color:rgba(255,255,255,.75)">' + monogram + "</div>"
    + '<img src="' + esc(og) + '" alt="" loading="lazy" onerror="this.remove()" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover">'
    + "</div>";
  const title = '<a href="' + esc(src) + '" target="_blank" rel="noopener" style="font-weight:700;font-size:16px;line-height:1.35">' + esc(it.name || it.title || "") + "</a>";
  const desc = it.description ? '<p style="margin:6px 0 0;font-size:13.5px;line-height:1.5;color:var(--muted);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">' + esc(it.description) + "</p>" : "";
  const flag = it.newAccountFlag ? " " + badgeChip("New account — verify stars", "var(--accent-soft)", "var(--text)") : "";
  const tilePairs = [
    ["TrendScore", Math.round(it.trendScore), true],
    ["Stars", fmt(it.stars)],
    ["Forks", fmt(it.forks)],
    ["Stars/day", it.starsPerDay],
  ];
  if (it.createdAt) tilePairs.push(["Opened", fmtDay(it.createdAt)]);
  const tiles = trendTiles(tilePairs);
  const cta = '<a href="' + esc(src) + '" target="_blank" rel="noopener" style="display:inline-block;background:var(--accent);color:#fff;font-weight:700;font-size:13px;text-decoration:none;border-radius:10px;padding:8px 14px">View on GitHub ↗</a>'
    + ' <button type="button" class="trshare" data-share-kind="github" data-share-index="' + (rank - 1) + '" style="background:transparent;color:var(--text);border:1px solid var(--line);font-weight:700;font-size:13px;border-radius:10px;padding:8px 14px;cursor:pointer;margin-left:8px">Share card</button>';
  return trendCardShell(rank, imageHtml, esc(it.language || "GitHub") + flag, title, desc, trendChips((it.topics || []).slice(0, 3)), tiles, cta);
}

function trendCardHf(it, rank, base) {
  const src = core.safeHttpUrl(it.url, base + "trends/");
  const hue = trendHue(it.pipeline || it.name);
  const monogram = esc(String(it.author || it.name || "?").slice(0, 2).toUpperCase());
  const imageHtml = '<div style="position:relative;height:180px;overflow:hidden;background:linear-gradient(135deg,hsl(' + hue + ' 65% 42%),hsl(' + ((hue + 50) % 360) + ' 65% 30%))">'
    + '<div aria-hidden="true" style="position:absolute;inset:0;display:grid;place-items:center;font-size:52px;font-weight:800;color:rgba(255,255,255,.85)">' + monogram + "</div>"
    + '<span style="position:absolute;left:10px;bottom:10px;background:rgba(12,10,8,.62);color:#fff;font-size:11px;font-weight:700;border-radius:999px;padding:3px 10px">' + esc(it.pipeline || it.library || "model") + "</span>"
    + "</div>";
  const title = '<a href="' + esc(src) + '" target="_blank" rel="noopener" style="font-weight:700;font-size:16px;line-height:1.35">' + esc(it.name || "") + "</a>";
  const descText = [it.pipeline, it.library].filter(Boolean).join(" · ");
  const desc = descText ? '<p style="margin:6px 0 0;font-size:13.5px;line-height:1.5;color:var(--muted)">' + esc(descText) + (it.author ? " by " + esc(it.author) : "") + "</p>" : "";
  const skipTag = (t) => /^(license:|region:|arxiv:|base_model)/.test(t) || t === "endpoints_compatible";
  const tilePairs = [
    ["TrendScore", Math.round(it.trendScore), true],
    ["Likes", fmt(it.likes)],
    ["Downloads", fmt(it.downloads)],
    ["Trending", Math.round(it.trendingScore).toLocaleString("en-US")],
  ];
  if (it.createdAt) tilePairs.push(["Released", fmtDay(it.createdAt)]);
  const tiles = trendTiles(tilePairs);
  const cta = '<a href="' + esc(src) + '" target="_blank" rel="noopener" style="display:inline-block;background:var(--accent);color:#fff;font-weight:700;font-size:13px;text-decoration:none;border-radius:10px;padding:8px 14px">View on Hugging Face ↗</a>'
    + ' <button type="button" class="trshare" data-share-kind="huggingface" data-share-index="' + (rank - 1) + '" style="background:transparent;color:var(--text);border:1px solid var(--line);font-weight:700;font-size:13px;border-radius:10px;padding:8px 14px;cursor:pointer;margin-left:8px">Share card</button>';
  return trendCardShell(rank, imageHtml, esc(it.library || "Hugging Face"), title, desc, trendChips((it.tags || []).filter((t) => !skipTag(t)).slice(0, 3)), tiles, cta);
}

function renderTrendsPage(trends, ctx) {
  const base = ctx.base || "../";
  const gh = trends.github || [];
  const hf = trends.huggingface || [];
  const gridStyle = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px';
  const ghCards = gh.length ? '<div style="' + gridStyle + '">' + gh.map((it, i) => trendCardGh(it, i + 1, base)).join("\n") + "</div>" : '<p class="meta">No GitHub trending items right now — the next refresh lands within the hour.</p>';
  const hfCards = hf.length ? '<div style="' + gridStyle + '">' + hf.map((it, i) => trendCardHf(it, i + 1, base)).join("\n") + "</div>" : '<p class="meta">No Hugging Face trending items right now — the next refresh lands within the hour.</p>';
  const updated = [trends.githubFetchedAt ? "GitHub refreshed " + trends.githubFetchedAt : null, trends.huggingfaceFetchedAt ? "Hugging Face refreshed " + trends.huggingfaceFetchedAt : null].filter(Boolean).join(" · ");
  const trendsJson = '<script type="application/json" id="trends-data">' + JSON.stringify({ github: gh, huggingface: hf }).replace(/</g, String.fromCharCode(92) + "u003c") + "<\/script>";
  const tabScript = `<script>
(function () {
  "use strict";
  var tabs = Array.prototype.slice.call(document.querySelectorAll('[role="tab"]'));
  function activate(tab) {
    tabs.forEach(function (t) {
      var on = t === tab;
      t.setAttribute("aria-selected", on ? "true" : "false");
      document.getElementById(t.getAttribute("data-panel")).hidden = !on;
    });
  }
  tabs.forEach(function (t, i) {
    t.addEventListener("click", function () { activate(t); });
    t.addEventListener("keydown", function (e) {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      e.preventDefault();
      var next = tabs[(i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length];
      activate(next); next.focus();
    });
  });
  if (location.hash === "#huggingface") activate(document.getElementById("tab-huggingface"));
})();
</script>`;
  const body = siteHeader(ctx)
    + "<main>"
    + '<p class="eyebrow">Trends</p>'
    + "<h1>Trending on GitHub &amp; Hugging Face</h1>"
    + '<p class="meta">The top 10 on each platform — not by raw stars or downloads alone, but re-ranked by our TrendScore (formula below). Candidates come from the official GitHub Search API and the Hugging Face Hub API.</p>'
    + (updated ? '<p class="meta">' + esc(updated) + "</p>" : "")
    + '<div class="ttabs" role="tablist" aria-label="Trending sources">'
    + '<button type="button" class="ttab" role="tab" id="tab-github" aria-selected="true" aria-controls="panel-github" data-panel="panel-github">GitHub</button>'
    + '<button type="button" class="ttab" role="tab" id="tab-huggingface" aria-selected="false" aria-controls="panel-huggingface" data-panel="panel-huggingface">Hugging Face</button>'
    + "</div>"
    + '<section id="panel-github" role="tabpanel" aria-labelledby="tab-github">' + ghCards + "</section>"
    + '<section id="panel-huggingface" role="tabpanel" aria-labelledby="tab-huggingface" hidden>' + hfCards + "</section>"
    + "<h2>How TrendScore works</h2>"
    + '<p class="meta" style="line-height:1.7"><strong>GitHub</strong> (repos created in the last 30 days, 100+ stars, quality-filtered): <strong>40%</strong> stars-per-day velocity percentile, <strong>30%</strong> total stars, <strong>15%</strong> forks, <strong>15%</strong> recency — all percentiles within the candidate pool. Brand-new accounts driving extreme velocity get a visible flag, never silent hiding. <strong>Hugging Face</strong> (top 50 by the Hub&rsquo;s own trending rank): <strong>40%</strong> trending score, <strong>25%</strong> downloads, <strong>20%</strong> likes, <strong>15%</strong> like-rate (likes ÷ downloads). Only the top 10 per platform are shown.</p>'
    + trendsJson
    + tabScript
    + '<script src="' + esc(base) + 'assets/trends-share.js" defer></script>'
    + "</main>"
    + siteFooter(ctx);
  return pageShell({ title: "Trending — GitHub & Hugging Face", ogDesc: "The top GitHub repos and Hugging Face models right now, re-ranked by Indie Launch Momentum's TrendScore.", canonical: `${ctx.siteUrl}/trends/`, body });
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
    fs.writeFileSync(path.join(dir, "index.html"), renderLaunchPage(it, { siteUrl, slug, receiptsById, generatedAt, base: "../../" }));
  });

  // Daily pages from snapshots.
  const dailyDir = path.join(root, "data/daily");
  const dates = fs.existsSync(dailyDir)
    ? fs.readdirSync(dailyDir).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).map((f) => f.replace(/\.json$/, "")).sort().reverse()
    : [];
  const outDaily = path.join(root, "daily");
  fs.mkdirSync(outDaily, { recursive: true });
  const summaries = dates.map((d) => {
    const snap = JSON.parse(fs.readFileSync(path.join(dailyDir, d + ".json"), "utf8"));
    return { date: d, snap, sum: dailySummary(snap) };
  });
  summaries.forEach(({ date: d, snap }) => {
    fs.writeFileSync(path.join(outDaily, d + ".html"), renderDailyPage(d, snap, { siteUrl, dates, base: "../" }));
  });
  fs.writeFileSync(path.join(outDaily, "index.html"), renderDailyIndex(dates, { siteUrl, base: "../", summaries: summaries.map((x) => Object.assign({ date: x.date }, x.sum)) }));

  // Recap pages (Plan 14, renamed from History 2026-12-13): weekly recaps + monthly winners from frozen daily boards.
  const snaps = summaries.map(({ date, snap }) => ({ date, generatedAt: snap.generatedAt, raw: snap.raw || [] }));
  const weekMondays = [...new Set(snaps.map((s) => mondayOf(s.date)))].sort().reverse();
  const weeks = weekMondays.map((monday) => aggregateWeek(snaps, monday, addDays(monday, 6)));
  const monthKeys = [...new Set(snaps.map((s) => s.date.slice(0, 7)))].sort().reverse();
  const months = monthKeys.map((ym) => aggregateMonth(snaps, ym));
  const outWeek = path.join(root, "recap", "week");
  const outMonth = path.join(root, "recap", "month");
  fs.mkdirSync(outWeek, { recursive: true });
  fs.mkdirSync(outMonth, { recursive: true });
  weeks.forEach((agg) => fs.writeFileSync(path.join(outWeek, agg.startDate + ".html"), renderHistoryWeek(agg, { siteUrl, base: "../../", generatedAt })));
  months.forEach((agg) => fs.writeFileSync(path.join(outMonth, agg.yearMonth + ".html"), renderHistoryMonth(agg, { siteUrl, base: "../../", generatedAt })));
  fs.writeFileSync(path.join(root, "recap", "index.html"), renderHistoryIndex(weeks, months, { siteUrl, base: "../", generatedAt }));

  // Trends page (Plan 15) from the collector's data/trends.json, when present.
  let trendsWritten = false;
  try {
    const trendsData = JSON.parse(fs.readFileSync(path.join(root, "data", "trends.json"), "utf8"));
    if (trendsData && (((trendsData.github || []).length) || ((trendsData.huggingface || []).length))) {
      fs.mkdirSync(path.join(root, "trends"), { recursive: true });
      fs.writeFileSync(path.join(root, "trends", "index.html"), renderTrendsPage(trendsData, { siteUrl, base: "../", generatedAt }));
      trendsWritten = true;
    }
  } catch (e) { /* trends collector has not run yet; page appears after its first run */ }

  // Sitemap: homepage + daily index/days + launch pages.
  const urls = [
    `<url><loc>${esc(siteUrl)}/</loc><lastmod>${esc(genDate)}</lastmod><changefreq>hourly</changefreq><priority>1.0</priority></url>`,
    `<url><loc>${esc(siteUrl)}/daily/</loc><lastmod>${esc(genDate)}</lastmod><changefreq>daily</changefreq><priority>0.8</priority></url>`,
    `<url><loc>${esc(siteUrl)}/tools/</loc><lastmod>${esc(genDate)}</lastmod><changefreq>weekly</changefreq><priority>0.6</priority></url>`,
    `<url><loc>${esc(siteUrl)}/about/</loc><lastmod>${esc(genDate)}</lastmod><changefreq>monthly</changefreq><priority>0.6</priority></url>`,
  ];
  dates.forEach((d) => urls.push(`<url><loc>${esc(siteUrl)}/daily/${esc(d)}.html</loc><lastmod>${esc(d)}</lastmod><changefreq>monthly</changefreq><priority>0.7</priority></url>`));
  urls.push(`<url><loc>${esc(siteUrl)}/recap/</loc><lastmod>${esc(genDate)}</lastmod><changefreq>weekly</changefreq><priority>0.7</priority></url>`);
  weeks.forEach((agg) => urls.push(`<url><loc>${esc(siteUrl)}/recap/week/${esc(agg.startDate)}.html</loc><lastmod>${esc(agg.endDate)}</lastmod><changefreq>monthly</changefreq><priority>0.7</priority></url>`));
  months.forEach((agg) => urls.push(`<url><loc>${esc(siteUrl)}/recap/month/${esc(agg.yearMonth)}.html</loc><lastmod>${esc(agg.days.length ? agg.days[agg.days.length - 1].date : genDate)}</lastmod><changefreq>monthly</changefreq><priority>0.7</priority></url>`));
  if (trendsWritten) urls.push(`<url><loc>${esc(siteUrl)}/trends/</loc><lastmod>${esc(genDate)}</lastmod><changefreq>daily</changefreq><priority>0.7</priority></url>`);
  slugs.forEach((s) => urls.push(`<url><loc>${esc(siteUrl)}/launch/${esc(s)}/</loc><lastmod>${esc(genDate)}</lastmod><changefreq>daily</changefreq><priority>0.8</priority></url>`));
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
  fs.writeFileSync(path.join(root, "sitemap.xml"), sitemap);

  return { launches: slugs, dailies: dates, histories: weeks.length + months.length, trends: trendsWritten ? 1 : 0, sitemapUrls: urls.length, generatedAt };
}

if (require.main === module) {
  const res = buildAll({});
  console.log(`[build-static] launches=${res.launches.length} dailies=${res.dailies.length} histories=${res.histories} trends=${res.trends} sitemapUrls=${res.sitemapUrls}`);
}

module.exports = { esc, slugify, launchSlug, fmt, pageShell, renderLaunchPage, renderDailyPage, renderDailyIndex, dailySummary, statStrip, dayNav, siteHeader, siteFooter, bandColor, scoredOf, buildAll, DEFAULT_SITE_URL, percentileOf, velocityOf, dayScores, mondayOf, addDays, fmtDay, WEEK_BADGES, weekBadge, MONTH_PODIUM_BADGES, aggregateWeek, aggregateMonth, renderHistoryWeek, renderHistoryMonth, renderHistoryIndex, renderTrendsPage, trendRing };
