/* core.js — isomorphic scoring engine (Node + browser).
   Percentile momentum, adapted for indie launches: per-HOUR velocity for
   engagement sources (launch cycles are hours, not days), GitHub
   stars/day kept as the velocity/proof track. No dependencies, no I/O. */
(function (global) {
  "use strict";

  var BANDS = { breakout: 90, rising: 75, warming: 50 };
  var HIST_WRITE_MS = 60 * 60 * 1000;  // write a new reading at most hourly
  var HIST_PACE_MS = 60 * 60 * 1000;   // >1h old reading yields a true /hr pace
  var HIST_EXPIRE_MS = 72 * 60 * 60 * 1000;

  function band(m) {
    if (m == null) return "cool";
    if (m >= BANDS.breakout) return "breakout";
    if (m >= BANDS.rising) return "rising";
    if (m >= BANDS.warming) return "warming";
    return "cool";
  }

  /* Percentile: ascending sort, first-occurrence index / (n-1). Ties share
     the lowest rank. n < 2 -> 1. */
  function percentile(sortedAsc, v) {
    var n = sortedAsc.length;
    if (n < 2) return 1;
    for (var i = 0; i < n; i++) if (sortedAsc[i] >= v) return i / (n - 1);
    return 1;
  }

  function ageMsOf(iso, now) {
    if (!iso) return null;
    var t = Date.parse(iso);
    if (Number.isNaN(t)) return null;
    return Math.max(0, now - t);
  }
  function ageDaysOf(iso, now) {
    var ms = ageMsOf(iso, now);
    return ms == null ? null : ms / 864e5;
  }
  function ageHoursOf(iso, now) {
    var ms = ageMsOf(iso, now);
    return ms == null ? null : ms / 36e5;
  }

  /* attention per hour. Age floored at 1h so a 4-minute-old post with
     30 points is not scored as 450/hr. */
  function perHour(attention, ageHours) {
    if (attention == null || ageHours == null) return null;
    return attention / Math.max(1, ageHours);
  }
  function perDay(attention, ageDays) {
    if (attention == null || ageDays == null) return null;
    return attention / Math.max(ageDays, 1 / 24);
  }

  /* Engagement: min(95, 45 + 40*p(attention/hr)), freshness <= +6 over 24h.
     Velocity:  min(99, 45 + 45*p(attention/day) + max(0, 9 - ageDays)). */
  function momentumOf(item, sortedValues, now) {
    var mode = item.scoreMode;
    if (mode === "velocity") {
      var ad = ageDaysOf(item.publishedAt, now);
      var vpd = perDay(item.attention, ad);
      var p = vpd == null ? 0 : percentile(sortedValues, vpd);
      var fresh = ad == null ? 0 : Math.max(0, 9 - ad);
      return { momentum: Math.min(99, Math.round(45 + 45 * p + fresh)), base: Math.round(45 + 45 * p), fresh: Math.round(fresh) };
    }
    if (mode === "engagement") {
      var ah = ageHoursOf(item.publishedAt, now);
      var vph = perHour(item.attention, ah);
      var p2 = vph == null ? 0 : percentile(sortedValues, vph);
      var fresh2 = ah == null || ah >= 24 ? 0 : Math.max(0, Math.round(6 * (1 - ah / 24)));
      var base2 = Math.round(45 + 40 * p2);
      return { momentum: Math.min(95, base2 + fresh2), base: base2, fresh: fresh2 };
    }
    return { momentum: null, base: null, fresh: 0 };
  }

  function followsMatch(item, pattern) {
    if (!pattern) return false;
    try {
      var re = new RegExp(pattern, "i");
      return re.test(item.title || "") || re.test(item.url || "");
    } catch (e) { return false; }
  }

  /* Cross-source identity (v1, conservative): exact URL match, or a GitHub
     repo (owner/repo) extracted from a PH/HN/dev.to URL matching a gh: item. */
  function ghSlugOfUrl(url) {
    if (!url) return null;
    var m = String(url).match(/github\.com\/([\w.-]+\/[\w.-]+)/i);
    return m ? m[1].replace(/\.git$/i, "").toLowerCase() : null;
  }
  function normUrl(url) {
    if (!url) return null;
    return String(url).replace(/#.*$/, "").replace(/\/$/, "").toLowerCase();
  }
  function crossRefsOf(items) {
    var byUrl = {}, byGh = {}, out = {};
    items.forEach(function (it) {
      var u = normUrl(it.url);
      if (u) (byUrl[u] = byUrl[u] || []).push(it);
      var slug = ghSlugOfUrl(it.url);
      if (slug) (byGh[slug] = byGh[slug] || []).push(it);
      if (it.source === "github_new") {
        var s2 = String(it.id).replace(/^gh:/i, "").toLowerCase();
        (byGh[s2] = byGh[s2] || []).push(it);
      }
    });
    items.forEach(function (it) {
      var refs = {};
      [normUrl(it.url) ? byUrl[normUrl(it.url)] : null,
       ghSlugOfUrl(it.url) ? byGh[ghSlugOfUrl(it.url)] : null,
       it.source === "github_new" ? byGh[String(it.id).replace(/^gh:/i, "").toLowerCase()] : null]
        .forEach(function (group) {
          (group || []).forEach(function (other) {
            if (other.id !== it.id && other.source !== it.source) refs[other.id] = other.source;
          });
        });
      var ids = Object.keys(refs);
      if (ids.length) out[it.id] = ids;
    });
    return out;
  }

  /* Hype check: talk (engagement momentum) vs real use (GitHub proof). */
  function hypeLabel(talk, use) {
    if (talk == null && use == null) return null;
    var t = talk != null && talk >= 75, u = use != null && use >= 75;
    if (t && u) return "Both loud and used";
    if (t) return "Loud, thin proof";
    if (u) return "Used a lot, hardly talked about";
    return "Neither yet";
  }

  /* History maintenance: prune >72h, per-hour pace from >1h-old readings. */
  function applyHist(items, histPrev, now) {
    var hist = {};
    Object.keys(histPrev || {}).forEach(function (k) {
      var r = histPrev[k];
      if (now - r.ts <= HIST_EXPIRE_MS) hist[k] = r;
    });
    items.forEach(function (it) {
      if (it.scored === false || it.attention == null) return;
      var prev = hist[it.id];
      if (prev) {
        var dtH = (now - prev.ts) / 36e5;
        if (now - prev.ts > HIST_PACE_MS && dtH > 0) {
          var rate = (it.attention - prev.v) / dtH;
          it.velocityPerHour = Math.round(rate * 10) / 10;
          it.grow = prev.v > 0 ? Math.round(((it.attention - prev.v) / prev.v) * 100 / dtH) : null;
          it.est = false;
        }
      }
      if (!prev || now - prev.ts >= HIST_WRITE_MS) hist[it.id] = { v: it.attention, ts: now };
    });
    return hist;
  }

  /* Main entry: enrich + sort raw items. Pure w.r.t. inputs except hist copy. */
  function build(input, opt) {
    opt = opt || {};
    var now = opt.now || Date.now();
    var items = (input || []).map(function (x) { return Object.assign({}, x); });
    var bySource = {};
    items.forEach(function (it) {
      if (it.scored === false || !it.scoreMode) return;
      (bySource[it.source] = bySource[it.source] || []).push(it);
    });
    Object.keys(bySource).forEach(function (src) {
      var group = bySource[src];
      var mode = group[0].scoreMode;
      var vals = group.map(function (it) {
        return mode === "velocity"
          ? perDay(it.attention, ageDaysOf(it.publishedAt, now)) || 0
          : perHour(it.attention, ageHoursOf(it.publishedAt, now)) || 0;
      }).sort(function (a, b) { return a - b; });
      group.forEach(function (it) {
        var r = momentumOf(it, vals, now);
        it.momentum = r.momentum; it.base = r.base; it.fresh = r.fresh;
        it.band = band(r.momentum);
        it.ageDays = ageDaysOf(it.publishedAt, now);
        it.ageHours = ageHoursOf(it.publishedAt, now);
        it.velocityPerHour = mode === "engagement"
          ? (function () { var v = perHour(it.attention, it.ageHours); return v == null ? null : Math.round(v * 10) / 10; })()
          : null;
        it.perDay = mode === "velocity"
          ? (function () { var v = perDay(it.attention, it.ageDays); return v == null ? null : Math.round(v); })()
          : null;
      });
    });
    items.forEach(function (it) {
      if (it.momentum == null && it.scored !== false) return;
      if (it.ageDays == null) it.ageDays = ageDaysOf(it.publishedAt, now);
      if (it.ageHours == null) it.ageHours = ageHoursOf(it.publishedAt, now);
    });

    var hist = applyHist(items, opt.histPrev || {}, now);
    var refs = crossRefsOf(items);
    var byId = {};
    items.forEach(function (it) { byId[it.id] = it; });
    items.forEach(function (it) {
      var ids = refs[it.id] || [];
      it.crossRefs = ids;
      it.crossSources = ids.map(function (id) { return byId[id] ? byId[id].source : null; }).filter(Boolean);
      if (new Set([it.source].concat(it.crossSources)).size < 2) it.crossSources = [];
    });

    var breakouts = items.filter(function (it) { return it.crossSources && it.crossSources.length; })
      .sort(function (a, b) { return (b.momentum || 0) - (a.momentum || 0); });

    var hype = [];
    items.forEach(function (it) {
      var talk = (it.scoreMode === "engagement" && it.momentum != null) ? it.momentum : null;
      var use = null, proof = null;
      var gh = it.source === "github_new" ? it : null;
      if (!gh && it.crossRefs) {
        for (var i = 0; i < it.crossRefs.length; i++) {
          var other = byId[it.crossRefs[i]];
          if (other && other.source === "github_new") { gh = other; break; }
        }
      }
      if (gh) { use = gh.momentum; proof = { ghId: gh.id, ghStars: gh.attention, starsPerDay: gh.perDay }; }
      if (it.source === "github_new") { use = it.momentum; talk = null; }
      var label = hypeLabel(talk, use);
      // Verified Traction (Plan 4): buzz AND GitHub proof both at Rising+.
      if (label === "Both loud and used") it.verifiedTraction = true;
      // Only meaningful hype signals surface (chips tab): loud, used, or both.
      // "Neither yet" items stay unlabelled instead of noise-tagging the board.
      var meaningful = (talk != null && talk >= BANDS.rising) || (use != null && use >= BANDS.rising) || (talk != null && use != null);
      if (label && meaningful) { it.hype = { talk: talk, use: use, proof: proof, label: label }; hype.push(it); }
    });
    hype.sort(function (a, b) { return ((b.hype.talk || 0) + (b.hype.use || 0)) - ((a.hype.talk || 0) + (a.hype.use || 0)); });

    items.sort(function (a, b) {
      if (a.scored === false && b.scored !== false) return 1;
      if (b.scored === false && a.scored !== false) return -1;
      return (b.momentum || 0) - (a.momentum || 0);
    });

    return { raw: items, hist: hist, breakouts: breakouts, hype: hype, refs: refs };
  }

  /* First-crossing receipts: momentum >= 85, date-pinned, merged by id.
     Rolling 30-day window (Plan 4): entries older than the window by
     firstPeak date are pruned on merge, keeping the log fresh and bounded. */
  var RECEIPT_WINDOW_MS = 30 * 864e5;
  function pruneReceipts(receipts, now, windowMs) {
    var win = windowMs == null ? RECEIPT_WINDOW_MS : windowMs;
    var cutoff = new Date(now - win).toISOString().slice(0, 10);
    return (receipts || []).filter(function (r) { return !r.firstPeak || r.firstPeak >= cutoff; });
  }
  function mergeReceipts(prev, scoredItems, now) {
    var byId = {};
    pruneReceipts(prev, now).forEach(function (r) { byId[r.id] = r; });
    var today = new Date(now).toISOString().slice(0, 10);
    scoredItems.forEach(function (it) {
      if (it.momentum == null || it.momentum < 85) return;
      var ex = byId[it.id];
      if (!ex) {
        byId[it.id] = { id: it.id, title: it.title, url: it.url, source: it.source, firstPeak: today, momentum: it.momentum };
      } else {
        ex.lastPeak = today;
        if (it.momentum > ex.momentum) ex.momentum = it.momentum;
      }
    });
    return Object.values(byId).sort(function (a, b) { return b.momentum - a.momentum; });
  }

  /* GitHub quality guard: profile repos (.github) are not launches, and
     thin-description/low-fork repos are usually bought-star spam. */
  function githubQualityOk(repo) {
    if (!repo || !repo.name) return false;
    if (repo.name === ".github") return false;
    var desc = String(repo.description || "").trim();
    var forks = repo.forks_count || 0;
    if (desc.length < 10 && forks < 10) return false;
    return true;
  }

  /* Public-payload sanitizer (Plan 2): the public snapshot must never carry
     collector internals. Drops per-source auth/docs/error messages, folds
     counts into meta aggregates, purges legacy hist keys (removed `reddit:`
     source, `:demo` keys). Operator detail lives in Actions run summaries. */
  function sanitizePublic(payload) {
    var out = Object.assign({}, payload);
    var sources = Array.isArray(payload.sources) ? payload.sources : [];
    var meta = Object.assign({}, payload.meta || {});
    meta.sourcesOnline = sources.filter(function (s) { return s.state === "ok"; }).length;
    meta.sourcesTotal = sources.filter(function (s) { return s.enabled !== false; }).length;
    out.meta = meta;
    delete out.sources;
    delete out.stale;
    var errs = {};
    Object.keys(payload.errors || {}).forEach(function (k) {
      var e = payload.errors[k] || {};
      errs[k] = { code: e.code || "error" };
    });
    out.errors = errs;
    if (payload.hist) {
      var hist = {};
      Object.keys(payload.hist).forEach(function (k) {
        if (k.indexOf("reddit:") === 0 || k.indexOf(":demo") !== -1) return;
        hist[k] = payload.hist[k];
      });
      out.hist = hist;
    }
    return out;
  }

  /* Owner-age guard helpers (flag-only, Plan 3): new accounts driving
     extreme velocity deserve a visible chip, never silent hiding. */
  function accountAgeDays(createdAt, now) {
    if (!createdAt) return null;
    var t = Date.parse(createdAt);
    if (Number.isNaN(t)) return null;
    return Math.max(0, (now - t) / 864e5);
  }
  function ownerFlag(repo, ownerCreatedAt, now) {
    if (!repo || !ownerCreatedAt) return null;
    var age = accountAgeDays(ownerCreatedAt, now);
    if (age == null) return null;
    var starsPerDay = perDay(repo.stargazers_count, ageDaysOf(repo.created_at, now));
    if (age < 7 && starsPerDay != null && starsPerDay >= 100) return "new-account:";
    return null;
  }

  /* Outbound URL safety (Plan 6): only absolute http(s) URLs pass;
     null/empty/relative/script URLs fall back to a same-site target.
     Rule adopted from user: never emit random/placeholder links. */
  function safeHttpUrl(url, fallback) {
    if (!url || typeof url !== "string") return fallback || "#";
    var u = url.trim();
    if (!/^https?:\/\//i.test(u)) return fallback || "#";
    try {
      var parsed = new URL(u);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return fallback || "#";
      return u;
    } catch (e) {
      return fallback || "#";
    }
  }

  /* Receipts pagination (Plan 9): pure slicing math for the UI pager. */
  var RECEIPTS_PAGE = 30;
  function paginateReceipts(receipts, shown) {
    var list = Array.isArray(receipts) ? receipts : [];
    var total = list.length;
    var n = Math.max(0, Math.min(shown == null ? RECEIPTS_PAGE : shown, total));
    return { items: list.slice(0, n), shown: n, total: total, hasMore: n < total };
  }

  /* Trends scoring (Plan 15): pure candidate ranking for /trends/.
     GitHub TrendScore: 40% stars/day percentile + 30% stars +
     15% forks + 15% recency (younger ranks higher), all percentiles
     within the candidate pool (core percentile: ties share lowest rank).
     Hugging Face TrendScore: 40% trendingScore + 25% downloads +
     20% likes + 15% like-rate (likes/downloads). Returns top 10. */
  function pctOf(values, v) {
    var sorted = values.slice().sort(function (a, b) { return a - b; });
    return percentile(sorted, v) * 100;
  }
  function round1(n) { return Math.round(n * 10) / 10; }

  function scoreGithubTrends(candidates, now) {
    var list = (candidates || []).filter(function (c) { return c && c.stars != null; }).map(function (c) {
      var age = ageDaysOf(c.createdAt, now);
      var ageDays = age == null ? 30 : Math.max(age, 1 / 24);
      var out = Object.assign({}, c, { starsPerDay: round1(c.stars / ageDays) });
      out._vel = c.stars / ageDays;
      out._age = ageDays;
      return out;
    });
    var vels = list.map(function (c) { return c._vel; });
    var starVals = list.map(function (c) { return c.stars; });
    var forkVals = list.map(function (c) { return c.forks || 0; });
    var negAges = list.map(function (c) { return -c._age; });
    return list.map(function (c) {
      var parts = {
        velocity: pctOf(vels, c._vel),
        stars: pctOf(starVals, c.stars),
        forks: pctOf(forkVals, c.forks || 0),
        recency: pctOf(negAges, -c._age),
      };
      var out = Object.assign({}, c, {
        trendScore: round1(0.4 * parts.velocity + 0.3 * parts.stars + 0.15 * parts.forks + 0.15 * parts.recency),
        scoreParts: parts,
      });
      delete out._vel;
      delete out._age;
      return out;
    }).sort(function (a, b) { return (b.trendScore - a.trendScore) || (b.stars - a.stars) || String(a.name).localeCompare(String(b.name)); })
      .slice(0, 10);
  }

  function scoreHfTrends(candidates) {
    var list = (candidates || []).filter(function (c) { return c && c.trendingScore != null; }).map(function (c) {
      var out = Object.assign({}, c);
      out._likeRate = c.downloads > 0 ? (c.likes || 0) / c.downloads : 0;
      return out;
    });
    var trVals = list.map(function (c) { return c.trendingScore; });
    var dlVals = list.map(function (c) { return c.downloads || 0; });
    var lkVals = list.map(function (c) { return c.likes || 0; });
    var lrVals = list.map(function (c) { return c._likeRate; });
    return list.map(function (c) {
      var parts = {
        trending: pctOf(trVals, c.trendingScore),
        downloads: pctOf(dlVals, c.downloads || 0),
        likes: pctOf(lkVals, c.likes || 0),
        likeRate: pctOf(lrVals, c._likeRate),
      };
      var out = Object.assign({}, c, {
        trendScore: round1(0.4 * parts.trending + 0.25 * parts.downloads + 0.2 * parts.likes + 0.15 * parts.likeRate),
        scoreParts: parts,
      });
      delete out._likeRate;
      return out;
    }).sort(function (a, b) { return (b.trendScore - a.trendScore) || (b.downloads - a.downloads) || String(a.name).localeCompare(String(b.name)); })
      .slice(0, 10);
  }

  var api = {
    BANDS: BANDS, band: band, percentile: percentile,
    ageDaysOf: ageDaysOf, ageHoursOf: ageHoursOf,
    perHour: perHour, perDay: perDay, momentumOf: momentumOf,
    followsMatch: followsMatch, crossRefsOf: crossRefsOf, ghSlugOfUrl: ghSlugOfUrl,
    hypeLabel: hypeLabel, applyHist: applyHist, build: build, mergeReceipts: mergeReceipts,
    githubQualityOk: githubQualityOk, sanitizePublic: sanitizePublic,
    pruneReceipts: pruneReceipts, RECEIPT_WINDOW_MS: RECEIPT_WINDOW_MS,
    paginateReceipts: paginateReceipts, RECEIPTS_PAGE: RECEIPTS_PAGE,
    accountAgeDays: accountAgeDays, ownerFlag: ownerFlag, safeHttpUrl: safeHttpUrl,
    scoreGithubTrends: scoreGithubTrends, scoreHfTrends: scoreHfTrends,
    HIST_WRITE_MS: HIST_WRITE_MS, HIST_PACE_MS: HIST_PACE_MS, HIST_EXPIRE_MS: HIST_EXPIRE_MS,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.ILM = api;
})(typeof window !== "undefined" ? window : globalThis);
