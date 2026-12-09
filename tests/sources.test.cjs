"use strict";
/* Collector tests with fake http (no network, no real secrets).
   Regression guard for the 2026-12-09 PH bug: postedBefore must be the
   NEXT Pacific day, otherwise the window is empty and PH returns 0 posts
   while reporting state "ok". */
const assert = require("assert");
const config = require("../config/sources.js");

const ph = config.sources.find((s) => s.key === "ph_posts");
assert.ok(ph, "ph_posts source exists");

function fakeHttp(captured) {
  return {
    json: async (url, opt) => {
      captured.url = url;
      captured.opt = opt;
      captured.body = JSON.parse(opt.body);
      return {
        data: {
          posts: {
            edges: [{
              node: {
                id: "123", name: "Widget", tagline: "does things", votesCount: 42, commentsCount: 7,
                createdAt: "2026-12-09T15:00:00Z", url: "https://www.producthunt.com/posts/widget",
                website: "https://widget.example.com",
                topics: { edges: [{ node: { name: "dev-tools" } }] },
                makers: { edges: [{ node: { username: "maker1" } }] },
              },
            }],
          },
        },
      };
    },
  };
}

(async () => {
  const env = { PRODUCTHUNT_TOKEN: "test-token-not-a-real-secret" };

  // Regular day: 2026-12-09 19:00 UTC = 11:00 PT on Dec 9.
  let cap = {};
  let items = await ph.fetch({ http: fakeHttp(cap), env, now: Date.parse("2026-12-09T19:00:00Z") });
  assert.strictEqual(cap.url, "https://api.producthunt.com/v2/api/graphql");
  assert.strictEqual(cap.opt.method, "POST");
  assert.strictEqual(cap.opt.headers.Authorization, "Bearer test-token-not-a-real-secret");
  assert.deepStrictEqual(cap.body.variables, { day: "2026-12-09", nextDay: "2026-12-10" });
  assert.ok(cap.body.query.includes("postedAfter: $day, postedBefore: $nextDay"), "query bounds");
  assert.strictEqual(items.length, 1);
  assert.strictEqual(items[0].id, "ph:123");
  assert.strictEqual(items[0].attention, 42);
  assert.strictEqual(items[0].title, "Widget — does things");
  assert.deepStrictEqual(items[0].topics, ["dev-tools"]);
  assert.strictEqual(items[0].extra.comments, 7);
  console.log("ok ph window + mapping (regular day)");

  // DST spring-forward day in PT (2026-03-08): nextDay still +1 calendar day.
  cap = {};
  await ph.fetch({ http: fakeHttp(cap), env, now: Date.parse("2026-03-08T18:00:00Z") });
  assert.deepStrictEqual(cap.body.variables, { day: "2026-03-08", nextDay: "2026-03-09" });
  console.log("ok ph window (DST day)");

  // Month boundary: Dec 31 PT -> nextDay Jan 1 next year.
  cap = {};
  await ph.fetch({ http: fakeHttp(cap), env, now: Date.parse("2026-12-31T20:00:00Z") });
  assert.deepStrictEqual(cap.body.variables, { day: "2026-12-31", nextDay: "2027-01-01" });
  console.log("ok ph window (year boundary)");

  console.log("ALL SOURCE TESTS PASSED");
})().catch((e) => { console.error(e); process.exit(1); });
