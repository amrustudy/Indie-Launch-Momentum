"use strict";
const assert = require("assert");
const bs = require("../scripts/build-static.cjs");

function eng(id, momentum, extra) {
  return Object.assign({
    id, scoreMode: "engagement", scored: true, momentum,
    title: "Title " + id, url: "https://example.com/" + id,
    source: "hn_show", sourceLabel: "Show HN", band: "rising",
  }, extra || {});
}

// DayScore formula: velocity + proof + corroboration beat raw momentum
const day = { raw: [
  eng("hn:x", 90, { velocityPerHour: 1 }),
  eng("hn:y", 70, { velocityPerHour: 100, hype: { use: 90, label: "proof" }, crossSources: ["ph_posts", "devto"] }),
  { id: "gh:z", scoreMode: "velocity", scored: true, momentum: 99, title: "GH", url: "https://z.example" },
  eng("hn:none", null),
] };
const scored = bs.dayScores(day);
assert.strictEqual(scored.length, 2, "engagement-only, scored-only pool");
assert.strictEqual(scored[0].id, "hn:y", "velocity+proof outranks quiet-day momentum");
assert.strictEqual(scored[0].dayScore, 78.5); // .4*70 + .3*75 + .2*90 + .1*100
assert.strictEqual(scored[1].dayScore, 57.5); // .4*90 + .3*25 + .2*50 + .1*40
console.log("ok dayScores formula");

// mondayOf
assert.strictEqual(bs.mondayOf("2026-12-13"), "2026-12-07", "Sunday -> previous Monday");
assert.strictEqual(bs.mondayOf("2026-12-07"), "2026-12-07", "Monday -> itself");
assert.strictEqual(bs.mondayOf("2026-12-09"), "2026-12-07", "Wednesday -> that Monday");
console.log("ok mondayOf");

// aggregateWeek: top-2 per day, dedupe, WeekScore sums, badges
const weekDays = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"];
const weekSnaps = weekDays.map((date, i) => {
  const raw = [eng("hn:champ", 80), eng("hn:fill" + i, 50)];
  if (i < 3) raw.push(eng("hn:regular", 90));
  if (i === 3) raw.push(eng("hn:wonder", 99));
  return { date, raw };
});
const aggW = bs.aggregateWeek(weekSnaps, "2026-12-07", "2026-12-13");
assert.strictEqual(aggW.complete, true);
assert.strictEqual(aggW.daysCovered, 7);
assert.deepStrictEqual(aggW.entries.slice(0, 3).map((e) => e.id), ["hn:champ", "hn:regular", "hn:wonder"], "WeekScore order");
assert.strictEqual(aggW.entries[0].daysTop2, 7);
assert.strictEqual(aggW.entries[0].weekScore, 427, "7 days x DayScore 61");
assert.strictEqual(aggW.entries[0].weekBadge.name, "Everyday Legend");
assert.strictEqual(aggW.entries[1].daysTop2, 3);
assert.strictEqual(aggW.entries[1].weekBadge.name, "Rising Repeat");
assert.strictEqual(aggW.entries[2].daysTop2, 1);
assert.strictEqual(aggW.entries[2].weekBadge, null, "one-day pick gets no badge");
assert.strictEqual(bs.weekBadge(2).name, "Double Feature");
assert.strictEqual(bs.weekBadge(1), null);
const partial = bs.aggregateWeek(weekSnaps.slice(0, 6), "2026-12-07", "2026-12-13");
assert.strictEqual(partial.complete, false);
assert.strictEqual(partial.daysCovered, 6);
assert.strictEqual(partial.entries[0].weekBadge.name, "Nearly Unstoppable", "6/7 partial-week badge");
console.log("ok aggregateWeek + badges");

// aggregateMonth: daily #1s, MonthScore podium (sustained beats one-day peak)
function febSnaps(year, days) {
  const out = [];
  for (let d = 1; d <= days; d++) {
    const date = year + "-02-" + String(d).padStart(2, "0");
    out.push({ date, raw: [eng("hn:fill-" + date, 50)] });
  }
  return out;
}
const feb = febSnaps(2026, 28);
feb[0].raw.push(eng("hn:p", 90));
feb[1].raw.push(eng("hn:p", 85));
feb[2].raw.push(eng("hn:p", 80));
feb[3].raw.push(eng("hn:q", 92));
feb[4].raw.push(eng("hn:q", 88));
feb[5].raw.push(eng("hn:r", 99));
const aggM = bs.aggregateMonth(feb, "2026-02");
assert.strictEqual(aggM.daysInMonth, 28);
assert.strictEqual(aggM.complete, true);
assert.strictEqual(aggM.days.length, 28, "one daily winner per day");
assert.deepStrictEqual(aggM.podium.map((e) => e.id), ["hn:p", "hn:q", "hn:r"], "sustained P beats one-day-peak R");
assert.deepStrictEqual(aggM.podium.map((e) => e.monthBadge), ["Bolt of the Month", "Spark of the Month", "Flash of the Month"]);
assert.strictEqual(aggM.podium[0].wonDays, 3);
assert.strictEqual(aggM.podium[2].wonDays, 1);
const febLeap = febSnaps(2028, 29);
const aggLeap = bs.aggregateMonth(febLeap, "2028-02");
assert.strictEqual(aggLeap.daysInMonth, 29, "leap February has 29 days");
assert.strictEqual(aggLeap.complete, true);
console.log("ok aggregateMonth + podium badges");

// Render smoke: badges, durable daily links, formula section
const weekHtml = bs.renderHistoryWeek(aggW, { siteUrl: "https://example.com/site", base: "../../" });
assert.ok(weekHtml.includes("Everyday Legend"), "week badge rendered");
assert.ok(weekHtml.includes("../../daily/2026-12-07.html"), "week links to frozen daily page");
assert.ok(!weekHtml.includes("/launch/"), "history never links ephemeral launch pages");
assert.ok(weekHtml.includes("Week score"), "detail tiles rendered on cards");
assert.ok(weekHtml.includes("Top-2 days"), "days tile rendered on cards");
assert.ok(weekHtml.includes("Daily board that day"), "card CTA rendered");
assert.ok(weekHtml.includes("minmax(260px,1fr)"), "day-by-day mini-card grid rendered");
const monthHtml = bs.renderHistoryMonth(aggM, { siteUrl: "https://example.com/site", base: "../../" });
assert.ok(monthHtml.includes("Bolt of the Month"), "month podium badge rendered");
assert.ok(monthHtml.includes("Won 3 days"), "daily-winner repeat chip");
const idxHtml = bs.renderHistoryIndex([aggW], [aggM], { siteUrl: "https://example.com/site", base: "../" });
assert.ok(idxHtml.includes("How winners are picked"), "formula published on index");
assert.ok(idxHtml.includes("/recap/"), "index renders at recap path");
assert.ok(idxHtml.includes('href="../recap/"'), "header Recap link (About+Recap only)");
assert.ok(!idxHtml.includes(">History</a>"), "no History label remains");
assert.ok(weekHtml.includes('href="../../recap/"'), "week page header Recap link");
console.log("ok history renderers");

console.log("ALL HISTORY TESTS PASSED");
