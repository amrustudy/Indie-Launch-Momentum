"use strict";
const assert = require("assert");
const dg = require("../scripts/generate-digest.cjs");
const bs = require("../scripts/build-static.cjs");

const snap = {
  generatedAt: "2026-12-09T23:59:48Z",
  raw: [
    { id: "gh:1", source: "github_new", scoreMode: "velocity", scored: true, momentum: 99, title: "GH proof repo", url: "https://github.com/a/b", attention: 9999, attentionUnit: "stars", perDay: 3000, sourceLabel: "GitHub" },
    { id: "ph:1", source: "ph_posts", scoreMode: "engagement", scored: true, momentum: 88, band: "rising", title: "PH <b>Widget</b>", url: "https://example.com/?a=1&b=2", attention: 412, attentionUnit: "votes", velocityPerHour: 58.9, extra: { comments: 88 }, sourceLabel: "Product Hunt", crossSources: [] },
    { id: "hn:1", source: "hn_show", scoreMode: "engagement", scored: true, momentum: 95, band: "breakout", title: "Show HN: Big", url: "https://example.com/big", attention: 300, attentionUnit: "points", velocityPerHour: 100, extra: { comments: 200 }, sourceLabel: "Show HN", crossSources: ["ph_posts"], hype: { label: "Loud, thin proof" } },
    { id: "hn:2", source: "hn_show", scoreMode: "engagement", scored: true, momentum: 60, band: "warming", title: "Small", url: "https://example.com/small", attention: 10, attentionUnit: "points", velocityPerHour: 1, sourceLabel: "Show HN" },
    { id: "rss:1", source: "rss_startups", scored: false, title: "News item", url: "https://example.com/news" },
  ],
};
const picked = dg.pickDigestItems(snap, 5);
assert.strictEqual(picked.length, 3, "engagement-only, scored-only");
assert.strictEqual(picked[0].id, "hn:1", "highest momentum first");
assert.ok(!picked.some((i) => i.id === "gh:1"), "github velocity excluded from digest");
console.log("ok pickDigestItems");

const d = dg.buildDigest(snap, { bs, siteUrl: "https://example.com/site" });
assert.strictEqual(d.dateStr, "2026-12-09");
assert.ok(!d.html.includes("<b>Widget</b>"), "html escaped");
assert.ok(d.html.includes("&lt;b&gt;Widget&lt;/b&gt;"), "escaped form present");
assert.ok(d.html.includes("M95"), "momentum shown");
assert.ok(d.html.includes("/daily/"), "unresolved links fall back to daily (never 404)");
assert.ok(d.text.includes("Show HN: Big"), "text version title");
assert.ok(d.text.includes("CC BY 4.0"), "license line in text");
assert.ok(d.html.includes("CC BY 4.0"), "license line");
assert.ok(d.html.includes("Indie Launch Momentum"), "header wordmark");
assert.ok(d.html.includes("See the live board"), "footer CTA");
console.log("ok buildDigest render (fallback links)");

// resolveLaunchLinks: real dirs hit, missing dirs fall back, collisions suffix
const collA = { id: "hn:1", title: "Same Title", url: "https://a.example", scoreMode: "engagement", momentum: 90, scored: true };
const collB = { id: "hn:2", title: "Same Title 1", url: "https://b.example", scoreMode: "engagement", momentum: 89, scored: true };
const baseA = bs.launchSlug(collA); // "same-title-1"; collB's own slug is "same-title-1-2" (no collision)
const links = dg.resolveLaunchLinks([collA, collB], [baseA, bs.launchSlug(collB)], bs, "https://example.com/site");
assert.strictEqual(links[collA.id].resolved, true);
assert.strictEqual(links[collA.id].slug, baseA);
assert.strictEqual(links[collB.id].resolved, true);
assert.strictEqual(links[collB.id].slug, bs.launchSlug(collB));
const bigSlug = bs.launchSlug(picked[0]);
const bigLinks = dg.resolveLaunchLinks([picked[0]], [bigSlug], bs, "https://example.com/site");
assert.strictEqual(bigLinks[picked[0].id].url, `https://example.com/site/launch/${bigSlug}/`);
const miss = dg.resolveLaunchLinks([{ id: "hn:9", title: "Gone", url: "https://g.example" }], [], bs, "https://example.com/site");
assert.strictEqual(miss["hn:9"].resolved, false);
assert.ok(miss["hn:9"].url.endsWith("/daily/"), "missing slug falls back, never 404");
console.log("ok resolveLaunchLinks");

// sample vs email split (Plan 12): framed page carries mockup chrome, email body never does
assert.ok(d.sampleHtml.includes("what lands"), "sample heading present");
assert.ok(d.sampleHtml.includes("From:</strong> Indie Launch Momentum"), "display-name-only From line");
assert.ok(d.sampleHtml.includes("Subject"), "subject label in sample");
assert.ok(d.subject.includes("M95"), "subject from top item");
assert.ok(!d.html.includes("From:</strong>"), "email body has no mockup chrome");
assert.ok(d.sampleHtml.includes("Created with Love"), "caption footer in sample");
assert.ok(d.sampleHtml.includes('href="../"'), "board-only header link");
assert.ok(!d.sampleHtml.includes('href="../tools/"'), "sample header has no tools link");
console.log("ok sample/email split");

// new-tab behaviour (Plan 12 follow-up): mail-body links open new tabs; heading pinned dark
assert.ok(d.html.includes('target="_blank" rel="noopener"'), "mail links open in new tabs");
assert.ok(d.html.includes("color:#1c1917\">Today"), "digest heading pinned to dark ink");
assert.ok(d.sampleHtml.includes('href="../">Board'), "sample header Board link stays same-tab (no target)");

// Plan 13: week window (last completed Mon-Sun UTC before generation)
assert.deepStrictEqual(dg.weekWindowFor("2026-12-14"), { startDate: "2026-12-07", endDate: "2026-12-13" }, "Monday gen -> last Mon-Sun");
assert.deepStrictEqual(dg.weekWindowFor("2026-12-13"), { startDate: "2026-11-30", endDate: "2026-12-06" }, "Sunday gen -> previous completed week");
assert.deepStrictEqual(dg.weekWindowFor("2026-12-09"), { startDate: "2026-11-30", endDate: "2026-12-06" }, "midweek gen -> last completed week");
assert.strictEqual(dg.fmtDayRange("2026-12-07", "2026-12-13"), "Dec 7–Dec 13");
console.log("ok weekWindowFor");

// Plan 13: weekly recap aggregation over daily boards (peak per item)
const weekSnaps = [
  { date: "2026-12-06", raw: [{ id: "hn:old", scoreMode: "engagement", scored: true, momentum: 99, title: "Before window", url: "https://example.com/old" }] },
  { date: "2026-12-07", raw: [
    { id: "hn:a", scoreMode: "engagement", scored: true, momentum: 80, title: "A first", url: "https://example.com/a" },
    { id: "gh:9", scoreMode: "velocity", scored: true, momentum: 99, title: "GH", url: "https://example.com/gh" },
  ] },
  { date: "2026-12-09", raw: [
    { id: "hn:a", scoreMode: "engagement", scored: true, momentum: 93, title: "A peak", url: "https://example.com/a" },
    { id: "hn:b", scoreMode: "engagement", scored: true, momentum: 93, title: "B peak", url: "https://example.com/b" },
  ] },
  { date: "2026-12-12", raw: [
    { id: "hn:a", scoreMode: "engagement", scored: true, momentum: 85, title: "A late", url: "https://example.com/a" },
    { id: "hn:b", scoreMode: "engagement", scored: true, momentum: 90, title: "B late", url: "https://example.com/b" },
  ] },
  { date: "2026-12-13", raw: [{ id: "hn:c", scoreMode: "engagement", scored: true, momentum: 88, title: "C", url: "https://example.com/c" }] },
];
const recap = dg.pickWeeklyRecap(weekSnaps, "2026-12-07", "2026-12-13", 5);
assert.deepStrictEqual(recap.map((i) => i.id), ["hn:a", "hn:b", "hn:c"], "peak desc + days-present tiebreak; pre-window and velocity excluded");
assert.strictEqual(recap[0].peakDate, "2026-12-09");
assert.strictEqual(recap[0].daysPresent, 3);
assert.strictEqual(recap[0].title, "A peak", "representative stats from peak day");
console.log("ok pickWeeklyRecap");

// Plan 13: daily + weekly modes use durable daily-page links, never launch slugs
const dw = dg.buildDigest(snap, { bs, siteUrl: "https://example.com/site", mode: "daily" });
assert.ok(dw.html.includes("/daily/2026-12-09.html"), "daily links at generation-date daily page");
assert.ok(dw.html.includes("Today"), "daily heading");
assert.ok(dw.text.includes("daily digest"), "daily text title");
assert.ok(dw.links[picked[0].id].url.endsWith("/daily/2026-12-09.html"), "dailyLinks shape");
const wk = dg.buildDigest(snap, { siteUrl: "https://example.com/site", mode: "weekly", asOf: "2026-12-14", dailySnapshots: weekSnaps });
assert.deepStrictEqual(wk.window, { startDate: "2026-12-07", endDate: "2026-12-13" });
assert.strictEqual(wk.items[0].id, "hn:a");
assert.ok(wk.html.includes("/daily/2026-12-09.html"), "weekly links at peak-date daily page");
assert.ok(wk.html.includes("Last week"), "weekly heading");
assert.ok(wk.subject.includes("M93"), "weekly subject from peak");
assert.ok(wk.text.includes("weekly recap"), "weekly text title");
assert.ok(d.sampleHtml.includes("Digest sample preview"), "sample preview eyebrow");
// Plan 14: with bs present, weekly mode uses aggregateWeek (top-2/day + badges)
const wk2 = dg.buildDigest(snap, { bs, siteUrl: "https://example.com/site", mode: "weekly", asOf: "2026-12-14", dailySnapshots: weekSnaps });
assert.strictEqual(wk2.items[0].id, "hn:a", "shared engine keeps wk order on Plan 13 fixtures");
assert.strictEqual(wk2.items[0].weekBadge.name, "Rising Repeat", "3 top-2 days badge");
assert.ok(wk2.html.includes("Rising Repeat"), "badge shown in email stats");
assert.ok(wk2.html.includes("top 2 on 3 days"), "appearance count in email stats");
console.log("ok daily/weekly durable links");

console.log("ALL DIGEST TESTS PASSED");
