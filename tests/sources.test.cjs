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
                makers: [{ username: "maker1" }],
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
  assert.deepStrictEqual(cap.body.variables, { from: "2026-12-09T08:00:00Z", to: "2026-12-10T08:00:00Z" });
  assert.ok(cap.body.query.includes("postedAfter: $from, postedBefore: $to"), "query bounds");
  assert.ok(cap.body.query.includes("makers { username }"), "makers is a list in the PH schema");
  assert.strictEqual(items.length, 1);
  assert.strictEqual(items[0].author, "maker1");
  assert.strictEqual(items[0].id, "ph:123");
  assert.strictEqual(items[0].attention, 42);
  assert.strictEqual(items[0].title, "Widget — does things");
  assert.deepStrictEqual(items[0].topics, ["dev-tools"]);
  assert.strictEqual(items[0].extra.comments, 7);
  console.log("ok ph window + mapping (regular day)");

  // DST spring-forward in PT (2026-03-08): midnight Mar 8 is PST (UTC-8),
  // midnight Mar 9 is PDT (UTC-7) — bounds shift from :08:00Z to :07:00Z.
  cap = {};
  await ph.fetch({ http: fakeHttp(cap), env, now: Date.parse("2026-03-08T18:00:00Z") });
  assert.deepStrictEqual(cap.body.variables, { from: "2026-03-08T08:00:00Z", to: "2026-03-09T07:00:00Z" });
  console.log("ok ph window (DST spring)");

  // DST fall-back in PT (2026-11-01): midnight Nov 1 is PDT, Nov 2 is PST.
  cap = {};
  await ph.fetch({ http: fakeHttp(cap), env, now: Date.parse("2026-11-01T19:00:00Z") });
  assert.deepStrictEqual(cap.body.variables, { from: "2026-11-01T07:00:00Z", to: "2026-11-02T08:00:00Z" });
  console.log("ok ph window (DST fall)");

  // Year boundary: Dec 31 PT -> Jan 1 next year, both PST (UTC-8).
  cap = {};
  await ph.fetch({ http: fakeHttp(cap), env, now: Date.parse("2026-12-31T20:00:00Z") });
  assert.deepStrictEqual(cap.body.variables, { from: "2026-12-31T08:00:00Z", to: "2027-01-01T08:00:00Z" });
  console.log("ok ph window (year boundary)");

  // GraphQL errors (HTTP 200 + errors[]) must surface, not become silent 0.
  const errHttp = { json: async () => ({ errors: [{ message: "Variable $from was not provided" }], data: null }) };
  await assert.rejects(() => ph.fetch({ http: errHttp, env, now: Date.parse("2026-12-09T19:00:00Z") }), /PH GraphQL: Variable \$from/);
  console.log("ok ph GraphQL errors surface");

  console.log("ALL SOURCE TESTS PASSED");
})().catch((e) => { console.error(e); process.exit(1); });
