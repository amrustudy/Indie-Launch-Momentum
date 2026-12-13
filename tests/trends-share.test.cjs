"use strict";
const assert = require("assert");

// Minimal Path2D stub (browser API absent in Node): records paths
global.Path2D = class {
  constructor(d) { this.d = d; Path2D.instances.push(this); }
};
Path2D.instances = [];

const share = require("../assets/trends-share.js");

function stubCtx() {
  const calls = [];
  const grad = { addColorStop() {} };
  return {
    calls,
    fillStyle: "", strokeStyle: "", lineWidth: 1, font: "", textAlign: "left", textBaseline: "alphabetic", globalAlpha: 1,
    createLinearGradient() { return grad; },
    createRadialGradient() { return grad; },
    fillRect(...a) { calls.push(["fillRect", ...a]); },
    fillText(t, x, y) { calls.push(["fillText", String(t), x, y]); },
    beginPath() {},
    arc(...a) { calls.push(["arc", ...a]); },
    stroke() { calls.push(["stroke"]); },
    fill() { calls.push(["fill"]); },
    save() {}, restore() {}, translate() {}, scale() {}, clip() {},
    closePath() {}, moveTo() {}, lineTo() {}, arcTo() {},
    measureText(t) { return { width: String(t).length * 10 }; },
    drawImage(...a) { calls.push(["drawImage", ...a]); },
    // roundRect intentionally absent: fallback path must work
  };
}

// Spec: GitHub
const gh = { name: "owner/repo", owner: "owner", description: "A tiny cli for demos", url: "https://github.com/owner/repo", language: "TypeScript", stars: 5000, forks: 500, starsPerDay: 166.7, trendScore: 65.4 };
const spec = share.buildShareSpec(gh, "github", 1);
assert.strictEqual(spec.siteName, "Indie Launch Momentum");
assert.strictEqual(spec.imageUrl, "https://opengraph.githubassets.com/1/owner/repo");
assert.strictEqual(spec.trendScore, 65, "integer display score");
assert.strictEqual(spec.ring, "#fbbf24");
assert.deepStrictEqual(spec.stats.map((s) => s[0]), ["Stars", "Forks", "Stars/day"]);
console.log("ok buildShareSpec github");

// Spec: Hugging Face (no photo, rounded trending, monogram from author)
const hf = { name: "org/model-x", author: "org", pipeline: "text-generation", library: "transformers", likes: 100, downloads: 1000, trendingScore: 2329.6, trendScore: 77.5, url: "https://huggingface.co/org/model-x" };
const specHf = share.buildShareSpec(hf, "huggingface", 2);
assert.strictEqual(specHf.imageUrl, null);
assert.strictEqual(specHf.stats[2][1], "2,330");
assert.strictEqual(specHf.monogram, "OR");
assert.strictEqual(specHf.ring, "#94a3b8");
console.log("ok buildShareSpec huggingface");

// Draw fallback (no image): brand lockup, title, monogram, footer; no drawImage
let ctx = stubCtx();
Path2D.instances = [];
share.drawShareCard(ctx, spec, null);
const texts = ctx.calls.filter((c) => c[0] === "fillText").map((c) => c[1]);
assert.ok(texts.includes("Indie Launch Momentum"), "site name drawn");
assert.ok(texts.includes("owner/repo"), "title drawn");
assert.ok(texts.includes("O"), "monogram fallback drawn");
assert.ok(texts.includes("amrustudy.github.io/Indie-Launch-Momentum"), "site url footer drawn");
assert.ok(texts.includes("65"), "trend score drawn");
assert.ok(Path2D.instances.some((p) => p.d === share.BOLT_PATH), "bolt logo path drawn");
assert.ok(!ctx.calls.some((c) => c[0] === "drawImage"), "no photo drawn in fallback");
console.log("ok drawShareCard fallback");

// Draw with loaded photo: drawImage used, brand still present
ctx = stubCtx();
share.drawShareCard(ctx, spec, { width: 800, height: 400 });
assert.ok(ctx.calls.some((c) => c[0] === "drawImage"), "photo drawn when loaded");
assert.ok(ctx.calls.filter((c) => c[0] === "fillText").some((c) => c[1] === "Indie Launch Momentum"), "brand still drawn with photo");
console.log("ok drawShareCard with image");

console.log("ALL TRENDS-SHARE TESTS PASSED");
