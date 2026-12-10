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
assert.ok(d.html.includes("/launch/show-hn-big-hn-1/") || d.html.includes("/launch/"), "details link present");
assert.ok(d.text.includes("Show HN: Big"), "text version title");
assert.ok(d.text.includes("Details: https://example.com/site/launch/"), "text details link");
assert.ok(d.html.includes("CC BY 4.0"), "license line");
console.log("ok buildDigest render");

console.log("ALL DIGEST TESTS PASSED");
