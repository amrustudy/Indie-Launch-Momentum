"use strict";
const assert = require("assert");
const core = require("../core.js");

const now = Date.parse("2026-12-08T12:00:00Z");
const isoH = (h) => new Date(now - h * 36e5).toISOString();

// percentile: ties share lowest rank, n<2 -> 1
assert.strictEqual(core.percentile([10], 10), 1);
assert.strictEqual(core.percentile([10, 20, 30], 10), 0);
assert.strictEqual(core.percentile([10, 20, 30], 20), 0.5);
assert.strictEqual(core.percentile([10, 20, 20, 30], 20), 1 / 3);
assert.strictEqual(core.percentile([10, 20, 30], 99), 1);
console.log("ok percentile");

// bands
assert.strictEqual(core.band(90), "breakout");
assert.strictEqual(core.band(89), "rising");
assert.strictEqual(core.band(50), "warming");
assert.strictEqual(core.band(10), "cool");
assert.strictEqual(core.band(null), "cool");
console.log("ok bands");

// per-hour flooring: 30 pts at 4 min old must not become 450/hr
assert.strictEqual(core.perHour(30, 4 / 60), 30);
assert.strictEqual(core.perHour(120, 2), 60);
console.log("ok perHour floor");

// engagement momentum: top of board near cap, never >95
const items = [
  { id: "hn:1", source: "hn_show", title: "A", url: "https://a.example", attention: 10, publishedAt: isoH(10), scoreMode: "engagement", scored: true },
  { id: "hn:2", source: "hn_show", title: "B", url: "https://b.example", attention: 300, publishedAt: isoH(3), scoreMode: "engagement", scored: true },
  { id: "gh:demo/x", source: "github_new", title: "demo/x — repo", url: "https://github.com/demo/x", attention: 900, publishedAt: isoH(48), scoreMode: "velocity", scored: true },
  { id: "hn:3", source: "hn_show", title: "C links repo", url: "https://github.com/demo/x", attention: 150, publishedAt: isoH(2), scoreMode: "engagement", scored: true },
];
const built = core.build(items, { now, histPrev: {} });
const byId = Object.fromEntries(built.raw.map((i) => [i.id, i]));
assert.strictEqual(byId["hn:2"].velocityPerHour, 100);
assert.ok(byId["hn:2"].momentum >= 85 && byId["hn:2"].momentum <= 95, "hn:2 momentum " + byId["hn:2"].momentum);
assert.ok(byId["hn:1"].momentum < byId["hn:2"].momentum);
assert.ok(byId["gh:demo/x"].momentum <= 99);
assert.ok(byId["gh:demo/x"].perDay > 0);
// cross-source: hn:3 url is the gh repo -> refs both ways, breakout listed
assert.ok((byId["hn:3"].crossRefs || []).includes("gh:demo/x"), "cross hn3->gh");
assert.ok((byId["gh:demo/x"].crossRefs || []).includes("hn:3"), "cross gh->hn3");
assert.ok(built.breakouts.some((b) => b.id === "hn:3"), "breakout hn:3");
// hype: gh item is proof track
assert.strictEqual(core.hypeLabel(90, 90), "Both loud and used");
assert.strictEqual(core.hypeLabel(90, 40), "Loud, thin proof");
assert.strictEqual(core.hypeLabel(40, 90), "Used a lot, hardly talked about");
console.log("ok build/cross/hype");

// hist: >1h reading yields per-hour pace; stale entries pruned at 72h
const histPrev = { "hn:2": { v: 100, ts: now - 2 * 36e5 }, "hn:gone": { v: 5, ts: now - 100 * 36e5 } };
const b2 = core.build(items, { now, histPrev });
const hn2 = b2.raw.find((i) => i.id === "hn:2");
assert.strictEqual(hn2.velocityPerHour, 100); // (300-100)/2h
assert.strictEqual(b2.hist["hn:gone"], undefined);
console.log("ok hist");

// receipts: first >=85 crossing pinned, merge keeps firstPeak
const rec = core.mergeReceipts([], built.raw, now);
assert.ok(rec.every((r) => r.momentum >= 85));
const rec2 = core.mergeReceipts(rec, built.raw, now + 864e5);
const r0 = rec2.find((r) => r.id === rec[0].id);
if (r0) assert.strictEqual(r0.firstPeak, rec[0].firstPeak);
console.log("ok receipts");

// followsMatch invalid regex must not throw
assert.strictEqual(core.followsMatch({ title: "x", url: "y" }, "["), false);
assert.ok(core.followsMatch({ title: "My Boilerplate thing", url: "" }, "boilerplate"));
console.log("ok follows");

// githubQualityOk: profile repos + thin/low-fork spam excluded
assert.strictEqual(core.githubQualityOk({ name: ".github", description: "profile readme long enough", forks_count: 99 }), false);
assert.strictEqual(core.githubQualityOk({ name: "x", description: "", forks_count: 2 }), false);
assert.strictEqual(core.githubQualityOk({ name: "x", description: "short", forks_count: 15 }), true);
assert.strictEqual(core.githubQualityOk({ name: "x", description: "a real launch description here", forks_count: 0 }), true);
console.log("ok githubQualityOk");

// sanitizePublic: no sources/auth/env/message leaks; aggregates in meta; legacy hist purged
const dirty = {
  generatedAt: "2026-12-09T00:00:00Z", count: 2,
  sources: [
    { key: "hn_show", state: "ok", count: 60, auth: { type: "none", env: [] }, doc: "secret-ish doc" },
    { key: "ph_posts", state: "key-missing", count: null, auth: { type: "bearer (required)", env: ["PRODUCTHUNT_TOKEN"] }, enabled: true },
    { key: "rss_betalist", state: "disabled", count: null, enabled: false },
  ],
  errors: { ph_posts: { code: "key-missing", message: "Missing env: PRODUCTHUNT_TOKEN blah" } },
  stale: ["ph_posts"],
  hist: { "hn:1": { v: 1, ts: 1 }, "reddit:abc": { v: 5, ts: 1 }, "hn:demo1": { v: 9, ts: 1 } },
  meta: { cronMinutes: 10 },
  raw: [],
};
const clean = core.sanitizePublic(dirty);
assert.strictEqual(clean.sources, undefined);
assert.strictEqual(clean.stale, undefined);
assert.strictEqual(clean.meta.sourcesOnline, 1);
assert.strictEqual(clean.meta.sourcesTotal, 2);
assert.deepStrictEqual(clean.errors, { ph_posts: { code: "key-missing" } });
assert.deepStrictEqual(Object.keys(clean.hist), ["hn:1"]);
const cleanJson = JSON.stringify(clean);
["PRODUCTHUNT_TOKEN", "auth", "Missing env", "reddit:"].forEach((bad) => assert.ok(!cleanJson.includes(bad), "leak: " + bad));
assert.strictEqual(dirty.sources.length, 3, "input not mutated");
console.log("ok sanitizePublic");

// ownerFlag v2 (flag-only): new account + extreme velocity flags; others don't
const newOwner = new Date(now - 2 * 864e5).toISOString();
const oldOwner = new Date(now - 400 * 864e5).toISOString();
const hotRepo = { stargazers_count: 900, created_at: new Date(now - 2 * 864e5).toISOString() };
assert.strictEqual(core.ownerFlag(hotRepo, newOwner, now), "new-account:");
assert.strictEqual(core.ownerFlag(hotRepo, oldOwner, now), null);
assert.strictEqual(core.ownerFlag({ stargazers_count: 5, created_at: hotRepo.created_at }, newOwner, now), null, "slow new repo not flagged");
assert.strictEqual(core.ownerFlag(hotRepo, null, now), null);
assert.strictEqual(core.accountAgeDays(new Date(now - 864e5).toISOString(), now), 1);
console.log("ok ownerFlag (guard v2)");

// receipts window (Plan 4): 30d prune by firstPeak, peak updates survive
const recs = [
  { id: "a", firstPeak: "2026-11-06", momentum: 90 }, // 32d before test clock (Dec 8) -> dropped
  { id: "b", firstPeak: "2026-11-11", momentum: 88 }, // 27d before -> kept
  { id: "c", firstPeak: "2026-12-07", momentum: 95 },
];
const pruned = core.pruneReceipts(recs, now);
assert.deepStrictEqual(pruned.map((r) => r.id), ["b", "c"]);
assert.strictEqual(core.RECEIPT_WINDOW_MS, 30 * 864e5);
const merged = core.mergeReceipts(recs, [{ id: "b", title: "B", url: "https://b.example", source: "hn_show", momentum: 97 }], now);
const bRec = merged.find((r) => r.id === "b");
assert.strictEqual(bRec.firstPeak, "2026-11-11", "firstPeak preserved");
assert.strictEqual(bRec.momentum, 97, "peak updated");
assert.ok(!merged.some((r) => r.id === "a"), "stale receipt pruned on merge");
console.log("ok receipts window");

// verifiedTraction (Plan 4): only Both-loud-and-used items get the flag
const vtItems = [
  { id: "hn:v1", source: "hn_show", title: "Both", url: "https://github.com/demo/both", attention: 900, publishedAt: isoH(2), scoreMode: "engagement", scored: true },
  { id: "gh:demo/both", source: "github_new", title: "demo/both", url: "https://github.com/demo/both", attention: 900, publishedAt: isoH(30), scoreMode: "velocity", scored: true },
  { id: "hn:v2", source: "hn_show", title: "Loud only", url: "https://example.com/loud", attention: 40, publishedAt: isoH(1), scoreMode: "engagement", scored: true },
];
const vtBuilt = core.build(vtItems, { now, histPrev: {} });
const vtById = Object.fromEntries(vtBuilt.raw.map((i) => [i.id, i]));
assert.strictEqual(vtById["hn:v1"].verifiedTraction, true, "both sides rising -> verified");
assert.strictEqual(vtById["gh:demo/both"].verifiedTraction, undefined, "proof repo itself not badged");
assert.ok(!vtById["hn:v2"].verifiedTraction, "loud-only not badged");
console.log("ok verifiedTraction");

// safeHttpUrl (Plan 6): only absolute http(s) passes; everything else falls back
assert.strictEqual(core.safeHttpUrl("https://example.com/x?a=1", "/daily/"), "https://example.com/x?a=1");
assert.strictEqual(core.safeHttpUrl("http://example.com", "/daily/"), "http://example.com");
assert.strictEqual(core.safeHttpUrl(null, "/daily/"), "/daily/");
assert.strictEqual(core.safeHttpUrl("", "/daily/"), "/daily/");
assert.strictEqual(core.safeHttpUrl(undefined, "#board"), "#board");
assert.strictEqual(core.safeHttpUrl("/relative/path", "/daily/"), "/daily/");
assert.strictEqual(core.safeHttpUrl("javascript:alert(1)", "/daily/"), "/daily/");
assert.strictEqual(core.safeHttpUrl("ftp://example.com/f", "/daily/"), "/daily/");
assert.strictEqual(core.safeHttpUrl("not a url", "/daily/"), "/daily/");
assert.strictEqual(core.safeHttpUrl("  https://example.com/spaced  ", "/daily/"), "https://example.com/spaced");
console.log("ok safeHttpUrl");

// paginateReceipts (Plan 9): 30/page slicing, clamping, exhaustion
const many = Array.from({ length: 206 }, (_, i) => ({ id: "r" + i }));
assert.strictEqual(core.RECEIPTS_PAGE, 30);
let pg = core.paginateReceipts(many, 30);
assert.strictEqual(pg.items.length, 30); assert.strictEqual(pg.hasMore, true); assert.strictEqual(pg.total, 206);
pg = core.paginateReceipts(many, 60);
assert.strictEqual(pg.items.length, 60); assert.strictEqual(pg.items[59].id, "r59");
pg = core.paginateReceipts(many, 9999);
assert.strictEqual(pg.items.length, 206); assert.strictEqual(pg.hasMore, false, "clamped at total");
pg = core.paginateReceipts(many.slice(0, 12), 30);
assert.strictEqual(pg.hasMore, false, "short list exhausts immediately");
assert.strictEqual(core.paginateReceipts(null, 30).total, 0);
console.log("ok paginateReceipts");

// Plan 15 TrendScore: GitHub (velocity/stars/forks/recency percentiles)
const tNow = Date.parse("2026-12-13T00:00:00Z");
const ghCands = [
  { name: "o/a", stars: 1000, forks: 100, createdAt: new Date(tNow - 10 * 864e5).toISOString() },
  { name: "o/b", stars: 5000, forks: 500, createdAt: new Date(tNow - 30 * 864e5).toISOString() },
  { name: "o/c", stars: 200, forks: 10, createdAt: new Date(tNow - 1 * 864e5).toISOString() },
];
const ghTop = core.scoreGithubTrends(ghCands, tNow);
assert.deepStrictEqual(ghTop.map((x) => x.name), ["o/b", "o/c", "o/a"], "github trend order by composite");
assert.strictEqual(ghTop[0].trendScore, 65); // .4*50 + .3*100 + .15*100 + .15*0
assert.strictEqual(ghTop[2].trendScore, 30); // .4*0 + .3*50 + .15*50 + .15*50
assert.strictEqual(ghTop[2].starsPerDay, 100);
assert.ok(ghTop[0].scoreParts.velocity === 50 && ghTop[0].scoreParts.recency === 0);
console.log("ok scoreGithubTrends");

// Plan 15 TrendScore: Hugging Face (trending/downloads/likes/like-rate)
const hfTop = core.scoreHfTrends([
  { name: "a/x", trendingScore: 100, downloads: 1000, likes: 100 },
  { name: "a/y", trendingScore: 50, downloads: 10000, likes: 500 },
  { name: "a/z", trendingScore: 10, downloads: 100, likes: 5 },
]);
assert.deepStrictEqual(hfTop.map((x) => x.name), ["a/x", "a/y", "a/z"], "hf trend order by composite");
assert.strictEqual(hfTop[0].trendScore, 77.5); // .4*100 + .25*50 + .2*50 + .15*100
assert.strictEqual(hfTop[1].trendScore, 65);
console.log("ok scoreHfTrends");

console.log("ALL CORE TESTS PASSED");
