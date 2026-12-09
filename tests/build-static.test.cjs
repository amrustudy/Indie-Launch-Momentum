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

console.log("ALL BUILD-STATIC TESTS PASSED");
