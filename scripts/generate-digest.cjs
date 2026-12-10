"use strict";
/* Weekly email digest generator (EmailOctopus manual-send workflow).
   Reads data/latest.json, picks the top-5 engagement launches, renders a
   self-contained email-safe HTML + plain-text digest, and writes:
     digest/latest.html / latest.txt   (paste into EO campaign editor)
     digest/<YYYY-MM-DD>.html/.txt     (dated archive)
   EmailOctopus provides signup forms + sending; this script only builds the
   campaign content. No sending happens here. Pure helpers exported for tests.
   Run: node scripts/generate-digest.cjs [--write]   (default: write) */
const fs = require("fs");
const path = require("path");

const DEFAULT_SITE_URL = "https://amrustudy.github.io/Indie-Launch-Momentum";

function esc(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function fmt(n) { return n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, "") + "k" : String(n); }

function launchSlugOf(item, bs) {
  return bs && bs.launchSlug ? bs.launchSlug(item) : "carry";
}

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

function renderDigestHtml(items, ctx) {
  const rows = items.map((it, i) => {
    const slug = launchSlugOf(it, ctx.bs);
    const stats = statLine(it);
    return `<tr><td style="padding:14px 0;border-bottom:1px solid #e5e5e1">`
      + `<div style="font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:#d97706;font-weight:700">${i + 1}. ${esc(it.band || "")} · ${esc(it.momentum != null ? "M" + it.momentum : "")}</div>`
      + `<div style="font-size:17px;font-weight:700;line-height:1.35;margin:4px 0"><a href="${esc(it.url)}" style="color:#1c1917;text-decoration:none">${esc(it.title)}</a></div>`
      + `<div style="font-size:13px;color:#57534e">${esc(stats)} · ${esc(it.sourceLabel || it.source || "")}</div>`
      + `<div style="font-size:13px;margin-top:4px"><a href="${esc(ctx.siteUrl)}/launch/${esc(slug)}/" style="color:#b45309">Details &amp; proof →</a></div>`
      + `</td></tr>`;
  }).join("\n");
  return "<!doctype html>\n<html><head><meta charset=\"utf-8\"></head><body style=\"font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;background:#f7f7f5;color:#1c1917;margin:0;padding:24px 12px\">"
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center"><table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;padding:28px 24px">`
    + `<tr><td><div style="font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:#d97706;font-weight:700">Indie Launch Momentum — weekly digest</div>`
    + `<h1 style="font-size:24px;line-height:1.2;margin:8px 0 4px">This week&rsquo;s biggest launch movers</h1>`
    + `<p style="font-size:13px;color:#57534e;margin:0 0 8px">${esc(ctx.dateStr)} · Ranked by momentum per hour across Show HN, Product Hunt, GitHub and dev.to.</p></td></tr>`
    + rows
    + `<tr><td style="padding-top:18px;font-size:13px;color:#57534e">See the full board at <a href="${esc(ctx.siteUrl)}/" style="color:#b45309">Indie Launch Momentum</a>. Data CC BY 4.0 with credit + link.</td></tr>`
    + `</table></td></tr></table></body></html>\n`;
}

function renderDigestText(items, ctx) {
  const lines = items.map((it) => {
    const slug = launchSlugOf(it, ctx.bs);
    return `${it.momentum != null ? "M" + it.momentum : ""} ${it.title}\n   ${statLine(it)} · ${it.sourceLabel || it.source || ""}\n   ${it.url}\n   Details: ${ctx.siteUrl}/launch/${slug}/`;
  });
  return `Indie Launch Momentum — weekly digest (${ctx.dateStr})\nThis week's biggest launch movers, ranked by momentum per hour.\n\n${lines.join("\n\n")}\n\nFull board: ${ctx.siteUrl}/\nData licensed CC BY 4.0 — reuse with credit + link.\n`;
}

function buildDigest(snapshot, opt) {
  opt = opt || {};
  const siteUrl = String(opt.siteUrl || process.env.SITE_URL || DEFAULT_SITE_URL).replace(/\/+$/, "");
  const dateStr = (snapshot.generatedAt || new Date().toISOString()).slice(0, 10);
  const items = pickDigestItems(snapshot, opt.n || 5);
  const ctx = { siteUrl, dateStr, bs: opt.bs || null };
  return { items, dateStr, siteUrl, html: renderDigestHtml(items, ctx), text: renderDigestText(items, ctx) };
}

if (require.main === module) {
  let bs = null;
  try { bs = require("./build-static.cjs"); } catch (e) { /* slugs fall back */ }
  const root = path.join(__dirname, "..");
  const snapshot = JSON.parse(fs.readFileSync(path.join(root, "data/latest.json"), "utf8"));
  const d = buildDigest(snapshot, { bs });
  const dir = path.join(root, "digest");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "latest.html"), d.html);
  fs.writeFileSync(path.join(dir, "latest.txt"), d.text);
  fs.writeFileSync(path.join(dir, `${d.dateStr}.html`), d.html);
  fs.writeFileSync(path.join(dir, `${d.dateStr}.txt`), d.text);
  console.log(`[digest] date=${d.dateStr} items=${d.items.length} -> digest/latest.html (+txt, dated copy)`);
  d.items.forEach((it, i) => console.log(`  ${i + 1}. M${it.momentum} ${String(it.title).slice(0, 70)}`));
}

module.exports = { esc, fmt, pickDigestItems, statLine, renderDigestHtml, renderDigestText, buildDigest, DEFAULT_SITE_URL };
