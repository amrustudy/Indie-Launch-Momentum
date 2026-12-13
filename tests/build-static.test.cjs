"use strict";
const assert = require("assert");
const bs = require("../scripts/build-static.cjs");

assert.strictEqual(bs.slugify("Show HN: My Cool App! (v2)"), "show-hn-my-cool-app-v2");
assert.strictEqual(bs.slugify("Café — déjà vu"), "cafe-deja-vu");
assert.strictEqual(bs.slugify("!!!"), "launch");
assert.ok(bs.slugify("x".repeat(100)).length <= 60);
const slug = bs.launchSlug({ id: "hn:50816362", title: "Show HN: Mcm Console Email Client" });
assert.ok(slug.startsWith("show-hn-mcm-console-email-client-"), slug);
assert.ok(slug.endsWith("50816362"), slug);
console.log("ok slugify/launchSlug");

const evil = {
  id: "ph:9", source: "ph_posts", sourceLabel: "Product Hunt — top launches",
  title: 'Bad <script>alert("x")</script> & "quotes"', url: "https://example.com/?a=1&b=2",
  attention: 412, attentionUnit: "votes", velocityPerHour: 58.9, perDay: null,
  momentum: 92, band: "breakout", publishedAt: "2026-12-09T15:00:00Z", crossSources: ["hn_show"],
  hype: { label: "Loud, thin proof", talk: 92, use: null, proof: null },
};
const html = bs.renderLaunchPage(evil, { siteUrl: "https://example.com/site", slug: "bad", receiptsById: { "ph:9": { firstPeak: "2026-12-09" } }, generatedAt: "2026-12-09T19:00:00Z" });
assert.ok(!html.includes("<script>alert"), "title must be escaped");
assert.ok(html.includes("&lt;script&gt;"), "escaped form present");
assert.ok(html.includes('property="og:title"'), "og title present");
assert.ok(html.includes("Momentum 92"), "momentum in og/desc");
assert.ok(html.includes("58.9/hr"), "velocity rendered");
assert.ok(html.includes("crossed momentum 85 on 2026-12-09"), "receipt rendered");
assert.ok(html.includes("https://example.com/site/launch/bad/"), "canonical");
console.log("ok renderLaunchPage escaping/og/receipt");

const daily = bs.renderDailyPage("2026-12-09", { generatedAt: "2026-12-09T19:00:00Z", raw: [evil, { id: "hn:1", source: "hn_show", title: "Second", url: "https://x.example", scored: true, momentum: 80, band: "rising", sourceLabel: "Show HN", attention: 10, attentionUnit: "points" }] }, { siteUrl: "https://example.com/site" });
assert.ok(daily.includes("/launch/bad-9/") || daily.includes("launch/"), "daily links launches");
assert.ok(daily.indexOf("Bad") < daily.indexOf("Second"), "daily sorted by momentum desc");
console.log("ok renderDailyPage sorting");

// dailySummary + enriched daily/index (Plan 11)
const daySnap = {
  generatedAt: "2026-12-10T23:50:00Z",
  raw: [
    { id: "hn:1", source: "hn_show", scoreMode: "engagement", scored: true, momentum: 95, band: "breakout", title: "Top One", url: "https://x.example", attention: 500, attentionUnit: "points", sourceLabel: "Show HN", verifiedTraction: true },
    { id: "gh:1", source: "github_new", scoreMode: "velocity", scored: true, momentum: 80, band: "rising", title: "Repo Two", url: "https://github.com/a/b", attention: 900, attentionUnit: "stars", sourceLabel: "GitHub" },
    { id: "rss:1", source: "rss_startups", scored: false, title: "News One", url: "https://n.example" },
  ],
  breakouts: [{ id: "hn:1" }],
};
const sum = bs.dailySummary(daySnap);
assert.strictEqual(sum.tracked, 3);
assert.strictEqual(sum.scored, 2);
assert.strictEqual(sum.news, 1);
assert.strictEqual(sum.breakouts, 1);
assert.strictEqual(sum.verified, 1);
assert.strictEqual(sum.top.id, "hn:1");
const dayHtml = bs.renderDailyPage("2026-12-10", daySnap, { siteUrl: "https://example.com/site", dates: ["2026-12-10", "2026-12-09"] });
assert.ok(dayHtml.includes("statgrid"), "day page stat strip");
assert.ok(dayHtml.includes("Top One"), "day page top item");
assert.ok(dayHtml.includes("dcard"), "day page mini-cards");
assert.ok(dayHtml.includes("Older day"), "day nav present");
assert.ok(dayHtml.includes("Indie Launch Momentum"), "site header present");
const idxHtml = bs.renderDailyIndex(["2026-12-10"], { siteUrl: "https://example.com/site", summaries: [Object.assign({ date: "2026-12-10" }, sum)] });
assert.ok(idxHtml.includes("Top One"), "index top launch");
assert.ok(idxHtml.includes("3 tracked"), "index counts");
console.log("ok dailySummary + daily pages");

// Plan 15 Trends page: About-style tabs (GitHub default), rich cards
const trendsHtml = bs.renderTrendsPage({
  generatedAt: "2026-12-13T00:00:00Z",
  githubFetchedAt: "2026-12-13T00:00:00Z",
  huggingfaceFetchedAt: "2026-12-13T00:00:00Z",
  github: [
    { name: "owner/repo", owner: "owner", repo: "repo", description: "A <b>trending</b> repo", url: "https://github.com/owner/repo", language: "TypeScript", topics: ["ai", "cli"], stars: 5000, forks: 500, starsPerDay: 166.7, trendScore: 65, newAccountFlag: "new-account:", createdAt: "2026-12-10T00:00:00.000Z" },
  ],
  huggingface: [
    { name: "org/model-x", author: "org", model: "model-x", pipeline: "text-generation", library: "transformers", tags: ["gguf", "license:apache-2.0", "region:us"], likes: 100, downloads: 1000, trendingScore: 2329.6, trendScore: 77.5, url: "https://huggingface.co/org/model-x", createdAt: "2026-12-03T00:00:00.000Z" },
  ],
}, { siteUrl: "https://example.com/site", base: "../" });
assert.ok(trendsHtml.includes('id="tab-github" aria-selected="true"'), "GitHub tab selected by default");
assert.ok(trendsHtml.includes('id="panel-huggingface" role="tabpanel" aria-labelledby="tab-huggingface" hidden'), "HF panel hidden initially");
assert.ok(trendsHtml.includes("https://opengraph.githubassets.com/1/owner/repo"), "GitHub card uses official OG preview image");
assert.ok(trendsHtml.includes("TrendScore") && trendsHtml.includes(">65<"), "trend score tile on GitHub card (details box)");
assert.ok(!trendsHtml.includes("top:10px;right:10px"), "no TrendScore badge overlaid on image");
assert.ok(trendsHtml.includes(">78<"), "HF TrendScore rounded to integer tile");
assert.ok(trendsHtml.includes(">2,330<") && !trendsHtml.includes(">2329.6<"), "HF trending tile rounded integer, no decimals displayed");
assert.ok(trendsHtml.includes("Opened") && trendsHtml.includes("Dec 10"), "GitHub opened-date tile");
assert.ok(trendsHtml.includes("Released") && trendsHtml.includes("Dec 3"), "HF released-date tile");
assert.ok(trendsHtml.includes("#fbbf24"), "rank-1 gold ring rendered");
assert.strictEqual(bs.trendRing(1), "#fbbf24");
assert.strictEqual(bs.trendRing(3), "#7c2d12");
assert.strictEqual(bs.trendRing(9), "#0284c7");
assert.strictEqual(new Set([bs.trendRing(1), bs.trendRing(2), bs.trendRing(3), bs.trendRing(9)]).size, 4, "rank ring colours all distinct");
assert.ok(trendsHtml.includes("New account — verify stars"), "owner-age flag chip shown");
assert.ok(trendsHtml.includes("A &lt;b&gt;trending&lt;/b&gt; repo") && !trendsHtml.includes("<b>trending</b>"), "description escaped");
assert.ok(trendsHtml.includes("View on Hugging Face"), "HF CTA present");
assert.strictEqual((trendsHtml.match(/data-share-kind=/g) || []).length, 2, "share button on each card");
assert.ok(trendsHtml.includes('id="trends-data"'), "embedded trends JSON for share buttons");
assert.ok(trendsHtml.includes("assets/trends-share.js"), "share script included");
assert.ok(!trendsHtml.includes(">license:apache-2.0<"), "internal HF tags filtered from chips");
assert.ok(trendsHtml.includes("How TrendScore works"), "formula published");
assert.ok(trendsHtml.includes('href="../recap/"'), "generated header links Recap");
console.log("ok renderTrendsPage");

console.log("ALL BUILD-STATIC TESTS PASSED");
