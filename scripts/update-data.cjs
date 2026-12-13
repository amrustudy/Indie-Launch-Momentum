"use strict";
/* Cron pipeline: fetch every enabled source -> normalize -> core.js scores
   -> write data/latest.json (+ jsonp twin, receipts, daily), feeds/rss.xml.
   Sources missing keys are skipped, not hidden: the gap is public in
   errors{} / sources[].state and rendered on the Status tab. Every error
   message is redacted (any env value -> ***). Run: node scripts/update-data.cjs [--demo] */
const fs = require("fs");
const path = require("path");
const core = require("../core.js");
const config = require("../config/sources.js");
const seedDemo = require("./seed-demo.cjs");

const ROOT = path.join(__dirname, "..");
const DEMO = process.argv.includes("--demo");
const now = Date.now();
const TIMEOUT_MS = 12000, PAUSE_MS = 250;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function redact(msg, env) {
  let s = String(msg);
  Object.values(env || {}).forEach((v) => { if (v && String(v).length > 3) s = s.split(String(v)).join("***"); });
  return s.slice(0, 500);
}

function makeHttp(env) {
  async function req(url, opt) {
    opt = opt || {};
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), opt.timeout || TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        method: opt.method || "GET", headers: Object.assign({ "User-Agent": "indie-launch-momentum/1.0" }, opt.headers || {}),
        body: opt.body, signal: ctrl.signal,
      });
      const text = await res.text();
      if (!res.ok) throw new Error(url.replace(/^https?:\/\//, "") + " HTTP " + res.status);
      return text;
    } finally { clearTimeout(t); }
  }
  return {
    json: async (url, opt) => JSON.parse(await req(url, opt)),
    text: (url, opt) => req(url, opt),
    rssItems(xml) {
      const out = [];
      const blocks = String(xml).match(/<item[\s\S]*?<\/item>/gi) || String(xml).match(/<entry[\s\S]*?<\/entry>/gi) || [];
      const give = (b, tag) => {
        const m = b.match(new RegExp("<" + tag + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + tag + ">", "i"));
        return m ? m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]+>/g, "").trim() : "";
      };
      const linkOf = (b) => {
        const m = b.match(/<link[^>]*href="([^"]+)"/i);
        if (m) return m[1];
        return give(b, "link");
      };
      blocks.slice(0, 30).forEach((b) => {
        const link = linkOf(b);
        let title = give(b, "title");
        if (!title) {
          // Title-less feeds (e.g. Mastodon hashtag RSS): derive from description.
          const desc = give(b, "description")
            .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
            .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
          title = desc.slice(0, 140);
        }
        if (!link || !title) return;
        out.push({ title, link, pubDate: give(b, "pubDate") || give(b, "published") || give(b, "updated"), author: give(b, "dc:creator") || give(b, "author") });
      });
      return out;
    },
  };
}

function escapePipe(s) { return String(s == null ? "" : s).replace(/\|/g, "\\|").replace(/\n/g, " "); }

function xmlEsc(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function readJson(p, fallback) {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8")); } catch (e) { return fallback; }
}

/* Trends collectors (Plan 15): GitHub Search (official API, wider 30d
   window than the board's 7d) + Hugging Face Hub API trending models.
   Candidates are re-ranked by core TrendScore formulas; only the top 10
   per section are published. HF fetch is gated to ~hourly; any failure
   keeps the previous section (page never blanks). Demo mode: no network. */
async function collectTrends(http, env, now) {
  const prev = readJson("data/trends.json", null) || {};
  const out = {
    generatedAt: new Date(now).toISOString(),
    github: prev.github || [],
    huggingface: prev.huggingface || [],
    githubFetchedAt: prev.githubFetchedAt || null,
    huggingfaceFetchedAt: prev.huggingfaceFetchedAt || null,
  };
  if (DEMO) return out;
  try {
    const since = new Date(now - 30 * 864e5).toISOString().slice(0, 10);
    const q = encodeURIComponent("created:>" + since + " stars:>100 forks:>10");
    const headers = env.GITHUB_TOKEN ? { Authorization: "Bearer " + env.GITHUB_TOKEN } : {};
    const j = await http.json("https://api.github.com/search/repositories?q=" + q + "&sort=stars&order=desc&per_page=50", { headers });
    const cands = (j.items || []).filter((r) => core.githubQualityOk(r)).map((r) => ({
      id: "gh:" + r.full_name.toLowerCase(),
      name: r.full_name,
      owner: r.owner && r.owner.login,
      repo: String(r.full_name || "").split("/")[1] || r.full_name,
      description: r.description || "",
      url: r.html_url,
      language: r.language || "",
      topics: r.topics || [],
      stars: r.stargazers_count,
      forks: r.forks_count || 0,
      createdAt: r.created_at,
      newAccountFlag: core.ownerFlag(r, r.owner && r.owner.created_at, now),
    }));
    out.github = core.scoreGithubTrends(cands, now);
    out.githubFetchedAt = new Date(now).toISOString();
  } catch (e) {
    console.warn("[trends] github failed, keeping previous section:", redact(e && e.message ? e.message : String(e), env));
  }
  await sleep(PAUSE_MS);
  const hfAge = out.huggingfaceFetchedAt ? now - Date.parse(out.huggingfaceFetchedAt) : Infinity;
  if (!(hfAge < 55 * 60 * 1000)) {
    try {
      const j = await http.json("https://huggingface.co/api/models?sort=trendingScore&direction=-1&limit=50");
      const cands = (j || []).filter((m) => m && !m.private && (m.id || m.modelId)).map((m) => {
        const id = m.id || m.modelId;
        const slash = id.indexOf("/");
        return {
          id: "hf:" + id.toLowerCase(),
          name: id,
          author: slash > 0 ? id.slice(0, slash) : "",
          model: slash > 0 ? id.slice(slash + 1) : id,
          pipeline: m.pipeline_tag || "",
          library: m.library_name || "",
          tags: m.tags || [],
          likes: m.likes || 0,
          downloads: m.downloads || 0,
          trendingScore: m.trendingScore || 0,
          createdAt: m.createdAt || "",
          url: "https://huggingface.co/" + id,
        };
      });
      out.huggingface = core.scoreHfTrends(cands);
      out.huggingfaceFetchedAt = new Date(now).toISOString();
    } catch (e) {
      console.warn("[trends] huggingface failed, keeping previous section:", redact(e && e.message ? e.message : String(e), env));
    }
  }
  return out;
}

async function main() {
  const env = process.env;
  const http = makeHttp(env);
  const nowIso = new Date(now).toISOString();
  let raw = [], sourceStates = [], errors = {};

  if (DEMO) {
    raw = seedDemo.map((x) => Object.assign({}, x));
    // Stamp source metadata (labels/units) onto demo items downstream via config lookup in build step.
    sourceStates = config.sources.map((s) => Object.assign(publicSource(s), { state: s.enabled === false ? "disabled" : "demo", count: raw.filter((i) => i.source === s.key).length }));
  } else {
    for (const s of config.sources) {
      const pub = publicSource(s);
      if (s.enabled === false) { sourceStates.push(Object.assign(pub, { state: "disabled", count: null })); continue; }
      const missing = (s.requires || []).filter((k) => !env[k]);
      if (missing.length) {
        const code = "key-missing", message = `Missing env: ${missing.join(", ")} (source skipped; detail in operator summary only)`;
        errors[s.key] = { code, message: redact(message, env), ts: nowIso };
        sourceStates.push(Object.assign(pub, { state: "key-missing", count: null }));
        continue;
      }
      try {
        const items = await s.fetch({ http, env, now });
        const normalized = (items || []).map((it) => Object.assign({
          source: s.key, category: s.category, scored: s.scored !== false,
          sourceLabel: s.label, scoreMode: s.scoreMode, attentionUnit: s.unit,
          topics: it.topics || [], extra: it.extra || {},
        }, it));
        raw = raw.concat(normalized);
        sourceStates.push(Object.assign(pub, { state: "ok", count: normalized.length }));
      } catch (e) {
        const message = redact(e && e.message ? e.message : String(e), env);
        errors[s.key] = { code: "error", message, ts: nowIso };
        sourceStates.push(Object.assign(pub, { state: "error", count: null }));
      }
      await sleep(PAUSE_MS);
    }
    // Dedupe (same hn story via hn_show+hn_front): keep highest attention.
    const byId = new Map();
    raw.forEach((it) => {
      const ex = byId.get(it.id);
      if (!ex || (it.attention || 0) > (ex.attention || 0)) byId.set(it.id, it);
    });
    raw = Array.from(byId.values());
    // Never-empty board: clearly labelled demo top-up on thin network days.
    const scoredCount = raw.filter((i) => i.scored !== false).length;
    if (scoredCount < 20) {
      const have = new Set(raw.map((i) => i.id));
      seedDemo.forEach((d) => { if (!have.has(d.id)) raw.push(Object.assign({}, d)); });
      sourceStates.forEach((s) => { if (s.state === "ok") s.count = raw.filter((i) => i.source === s.key).length; });
    }
  }

  // Stamp metadata onto any item missing it (demo items).
  const srcByKey = {};
  config.sources.forEach((s) => { srcByKey[s.key] = s; });
  raw.forEach((it) => {
    const s = srcByKey[it.source];
    if (!s) return;
    if (!it.sourceLabel) it.sourceLabel = s.label;
    if (it.category == null) it.category = s.category;
    if (it.scored == null) it.scored = s.scored !== false;
    if (it.scoreMode == null) it.scoreMode = s.scoreMode;
    if (!it.attentionUnit) it.attentionUnit = s.unit;
  });

  const prev = readJson("data/latest.json", {});
  // Only reuse history from the same score version: v1 prototype hist is
  // per-day paced and must not contaminate v2 per-hour velocity.
  const sameVersion = prev.meta && prev.meta.scoreVersion === 2;
  const built = core.build(raw, { now, histPrev: sameVersion ? (prev.hist || {}) : {} });
  const prevReceipts = readJson("data/receipts.json", []);
  const receipts = core.mergeReceipts(prevReceipts, built.raw, now);
  const trends = await collectTrends(http, env, now);
  const scored = built.raw.filter((i) => i.scored !== false);

  // Public payload is sanitized (Plan 2): no per-source auth/docs/error
  // messages. Operator detail goes to the Actions run summary below.
  const out = core.sanitizePublic({
    generatedAt: nowIso, niche: config.niche,
    count: built.raw.length, scoredCount: scored.length,
    demo: DEMO || built.raw.some((i) => i.demo),
    sources: sourceStates, raw: built.raw,
    breakouts: built.breakouts.map(publicItem),
    hype: built.hype.map(publicItem),
    hist: built.hist, receipts, errors,
    stale: Object.keys(errors),
    meta: { cronMinutes: 10, scoreVersion: 2, generatedBy: "scripts/update-data.cjs", license: "https://creativecommons.org/licenses/by/4.0/" },
  });

  fs.mkdirSync(path.join(ROOT, "data"), { recursive: true });
  fs.mkdirSync(path.join(ROOT, "feeds"), { recursive: true });
  const json = JSON.stringify(out);
  fs.writeFileSync(path.join(ROOT, "data/latest.json"), json);
  fs.writeFileSync(path.join(ROOT, "data/latest.jsonp.js"), "window.ILM_DATA=" + json + ";\n");
  fs.writeFileSync(path.join(ROOT, "data/receipts.json"), JSON.stringify(receipts, null, 2) + "\n");
  fs.writeFileSync(path.join(ROOT, "data/trends.json"), JSON.stringify(trends, null, 2) + "\n");
  const day = nowIso.slice(0, 10);
  fs.mkdirSync(path.join(ROOT, "data/daily"), { recursive: true });
  fs.writeFileSync(path.join(ROOT, `data/daily/${day}.json`), json);

  const top = scored.slice(0, 30);
  const rss = `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel>\n<title>${xmlEsc(config.title)} — rising</title><link>./</link><description>Top indie launches by momentum, refreshed every 10 minutes. Data licensed CC BY 4.0 — reuse with credit and a link to Indie Launch Momentum.</description><lastBuildDate>${new Date(now).toUTCString()}</lastBuildDate>\n` +
    top.map((it) => `<item><title>${xmlEsc(it.title)}</title><link>${xmlEsc(it.url)}</link><guid>${xmlEsc(it.id)}</guid><pubDate>${it.publishedAt ? new Date(it.publishedAt).toUTCString() : new Date(now).toUTCString()}</pubDate><description>${xmlEsc("Momentum " + it.momentum + " · " + it.sourceLabel + (it.velocityPerHour != null ? " · " + it.velocityPerHour + "/hr" : ""))}</description></item>`).join("\n") +
    `\n</channel></rss>\n`;
  fs.writeFileSync(path.join(ROOT, "feeds/rss.xml"), rss);

  // Sitemap (homepage; extend when launch/daily pages land). SITE_URL env
  // overrides the default so a future custom domain needs no code change.
  const siteUrl = (env.SITE_URL || "https://amrustudy.github.io/Indie-Launch-Momentum").replace(/\/+$/, "");
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${xmlEsc(siteUrl)}/</loc><lastmod>${nowIso}</lastmod><changefreq>hourly</changefreq><priority>1.0</priority></url></urlset>\n`;
  fs.writeFileSync(path.join(ROOT, "sitemap.xml"), sitemap);

  console.log(`[update-data] ${DEMO ? "demo " : ""}count=${out.count} scored=${out.scoredCount} sources=${sourceStates.map((s) => s.key + ":" + s.state + "(" + (s.count == null ? "-" : s.count) + ")").join(" ")}`);
  if (Object.keys(errors).length) console.log("[update-data] errors:", Object.keys(errors).join(", "));

  // Operator-only status: GitHub Actions run summary (collaborators only,
  // never published in the public payload).
  if (env.GITHUB_STEP_SUMMARY) {
    const rows = sourceStates.map((s) => {
      const err = errors[s.key];
      return `| ${s.key} | ${s.state} | ${s.count == null ? "-" : s.count} | ${(s.auth.env || []).join(", ") || "-"} | ${err ? escapePipe(redact(err.message, env)) : ""} |`;
    }).join("\n");
    const summary = `\n## Collector status (private)\n\nGenerated ${nowIso} · count=${out.count} scored=${out.scoredCount} demo=${!!out.demo}\n\n| source | state | items | auth env | error |\n| --- | --- | --- | --- | --- |\n${rows}\n`;
    try { fs.appendFileSync(env.GITHUB_STEP_SUMMARY, summary); } catch (e) { /* local runs have no summary file */ }
  }
}

function publicSource(s) {
  return {
    key: s.key, label: s.label, category: s.category, scored: s.scored !== false,
    scoreMode: s.scoreMode || null, unit: s.unit || null,
    auth: { type: (s.auth && s.auth.type) || "none", env: (s.auth && s.auth.env) || [] },
    doc: s.doc || "", enabled: s.enabled !== false,
  };
}
function publicItem(it) {
  return { id: it.id, source: it.source, sourceLabel: it.sourceLabel, title: it.title, url: it.url, momentum: it.momentum, band: it.band, attention: it.attention, attentionUnit: it.attentionUnit, velocityPerHour: it.velocityPerHour, perDay: it.perDay, crossSources: it.crossSources || [], hype: it.hype || null, verifiedTraction: !!it.verifiedTraction, publishedAt: it.publishedAt };
}

main().catch((e) => { console.error("[update-data] fatal:", e.message); process.exit(1); });
