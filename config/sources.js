/* config/sources.js — source registry + auth matrix.
   This is the ONLY file to edit to add a source (Plan 1, §Sources).
   Requires Node 18+ fetch. Keyless sources run with no env vars; sources
   with `requires` are skipped (public key-missing error) until keys exist. */
const core = require("../core.js");

function hnItem(h, sourceKey) {
  return {
    id: "hn:" + h.objectID,
    source: sourceKey,
    title: h.title || "(untitled)",
    url: h.url || "https://news.ycombinator.com/item?id=" + h.objectID,
    author: h.author || null,
    attention: h.points == null ? 0 : h.points,
    publishedAt: h.created_at,
    topics: h._tags || [],
    extra: { comments: h.num_comments || 0 },
  };
}

module.exports = {
  niche: "indie-launch",
  title: "Indie Launch Momentum",
  sources: [
    {
      key: "hn_show", label: "Show HN", category: "launch", scored: true,
      scoreMode: "engagement", unit: "points",
      auth: { type: "none", env: [] }, enabled: true,
      doc: "HN Algolia search_by_date, last 72h. The classic indie launch channel; no key.",
      fetch: async ({ http, now }) => {
        const since = Math.floor((now - 72 * 36e5) / 1000);
        const j = await http.json(`https://hn.algolia.com/api/v1/search_by_date?tags=show_hn&hitsPerPage=60&numericFilters=created_at_i%3E${since}`);
        return (j.hits || []).map((h) => hnItem(h, "hn_show"));
      },
    },
    {
      key: "hn_front", label: "HN front page (traction)", category: "launch", scored: true,
      scoreMode: "engagement", unit: "points",
      auth: { type: "none", env: [] }, enabled: true,
      doc: "What already escaped the launcher crowd and hit the HN front page. Cross-listed items dedupe into one card.",
      fetch: async ({ http }) => {
        const j = await http.json("https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=30");
        return (j.hits || []).map((h) => hnItem(h, "hn_front"));
      },
    },
    {
      key: "github_new", label: "GitHub — brand-new repos gaining stars", category: "launch", scored: true,
      scoreMode: "velocity", unit: "stars",
      auth: { type: "bearer (optional)", env: ["GITHUB_TOKEN"] }, enabled: true,
      doc: "Search API created:>7d stars:>10 forks:>1 sort=stars. Forks floor is the bought-star guard; works key-less (10 req/min).",
      fetch: async ({ http, env }) => {
        const since = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
        const q = encodeURIComponent(`created:>${since} stars:>10 forks:>1`);
        const headers = env.GITHUB_TOKEN ? { Authorization: `Bearer ${env.GITHUB_TOKEN}` } : {};
        const j = await http.json(`https://api.github.com/search/repositories?q=${q}&sort=stars&order=desc&per_page=40`, { headers });
        return (j.items || []).filter((r) => core.githubQualityOk(r)).map((r) => ({
          id: "gh:" + r.full_name.toLowerCase(),
          source: "github_new",
          title: `${r.full_name} — ${r.description || "(no description)"}`,
          url: r.html_url,
          author: r.owner && r.owner.login,
          attention: r.stargazers_count,
          publishedAt: r.created_at,
          topics: r.topics || [],
          extra: { language: r.language, forks: r.forks_count },
        }));
      },
    },
    {
      key: "devto_launches", label: "dev.to — latest articles", category: "launch", scored: true,
      scoreMode: "engagement", unit: "reactions",
      auth: { type: "none", env: [] }, enabled: true,
      doc: "dev.to public API, latest articles. Reaction count is the attention signal; no key.",
      fetch: async ({ http }) => {
        const j = await http.json("https://dev.to/api/articles/latest?per_page=40");
        const arr = Array.isArray(j) ? j : [];
        return arr.map((a) => ({
          id: "devto:" + a.id,
          source: "devto_launches",
          title: a.title || "(untitled)",
          url: "https://dev.to" + (a.path || "/" + a.slug),
          author: a.user && a.user.username,
          attention: a.public_reactions_count || 0,
          publishedAt: a.published_at,
          topics: a.tag_list || [],
          extra: { comments: a.comments_count || 0 },
        }));
      },
    },
    {
      key: "ph_posts", label: "Product Hunt — top launches", category: "launch", scored: true,
      scoreMode: "engagement", unit: "votes",
      auth: { type: "bearer (required)", env: ["PRODUCTHUNT_TOKEN"] }, enabled: true,
      requires: ["PRODUCTHUNT_TOKEN"],
      doc: "GraphQL API v2, today (PT day), order VOTES. Free dev token at producthunt.com/v2/oauth/applications; skipped publicly until set (keyless start).",
      fetch: async ({ http, env, now }) => {
        // Today in Pacific time; PH launches reset at midnight PT. Bounds
        // are DateTime (ISO UTC midnights PT): postedAfter=today 00:00 PT,
        // postedBefore=tomorrow 00:00 PT. (Fixes 2026-12-09: the schema has
        // no `Date` scalar, and same-day bounds are an empty window — both
        // silently returned 0 posts with state "ok".)
        const TZ = "America/Los_Angeles";
        const ptParts = {};
        new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" })
          .formatToParts(new Date(now)).forEach((p) => { if (p.type === "year" || p.type === "month" || p.type === "day") ptParts[p.type] = p.value; });
        const tzOffsetMs = (instant) => {
          const o = {};
          new Intl.DateTimeFormat("en-US", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })
            .formatToParts(new Date(instant)).forEach((p) => { if (p.type !== "literal") o[p.type] = +p.value; });
          return Date.UTC(o.year, o.month - 1, o.day, o.hour % 24, o.minute, o.second) - Math.floor(instant / 1000) * 1000;
        };
        // Two-pass: offset depends on the instant itself around DST changes,
        // so estimate at noon UTC, then re-evaluate at the estimated midnight.
        const midnightUtc = (y, m, d) => {
          const wall = Date.UTC(y, m - 1, d);
          let t = wall - tzOffsetMs(wall + 12 * 36e5);
          t = wall - tzOffsetMs(t);
          return new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z");
        };
        const y = +ptParts.year, mo = +ptParts.month, da = +ptParts.day;
        const nextDate = new Date(Date.UTC(y, mo - 1, da + 1));
        const from = midnightUtc(y, mo, da);
        const to = midnightUtc(nextDate.getUTCFullYear(), nextDate.getUTCMonth() + 1, nextDate.getUTCDate());
        const query = `query($from: DateTime!, $to: DateTime!) { posts(postedAfter: $from, postedBefore: $to, order: VOTES, first: 30) { edges { node { id name tagline votesCount commentsCount createdAt url website topics { edges { node { name } } } makers { username } } } } }`;
        const j = await http.json("https://api.producthunt.com/v2/api/graphql", {
          method: "POST",
          headers: { Authorization: `Bearer ${env.PRODUCTHUNT_TOKEN}`, "Content-Type": "application/json" },
          body: JSON.stringify({ query, variables: { from, to } }),
        });
        // GraphQL errors arrive as HTTP 200 with data:null — surface them
        // (lands in the private operator summary) instead of fake "ok 0".
        if (j.errors && j.errors.length) throw new Error("PH GraphQL: " + j.errors.map((e) => e.message).join("; "));
        const edges = (((j.data || {}).posts || {}).edges) || [];
        return edges.map((e) => {
          const n = e.node;
          return {
            id: "ph:" + n.id,
            source: "ph_posts",
            title: `${n.name}${n.tagline ? " — " + n.tagline : ""}`,
            url: n.website || n.url,
            author: (n.makers && n.makers[0] && n.makers[0].username) || null,
            attention: n.votesCount || 0,
            publishedAt: n.createdAt,
            topics: (((n.topics || {}).edges) || []).map((t) => t.node.name),
            extra: { comments: n.commentsCount || 0, phUrl: n.url },
          };
        });
      },
    },
    {
      key: "rss_startups", label: "TechCrunch Startups (coverage)", category: "news", scored: false,
      scoreMode: null, unit: null,
      auth: { type: "none", env: [] }, enabled: true,
      doc: "Coverage context only — unscored, shown on the News tab.",
      fetch: async ({ http }) => {
        const xml = await http.text("https://techcrunch.com/category/startups/feed/");
        return http.rssItems(xml).map((x) => ({
          id: "rss:" + x.link,
          source: "rss_startups",
          title: x.title, url: x.link, author: x.author || null,
          attention: null, publishedAt: x.pubDate, topics: [], extra: {},
        }));
      },
    },
    {
      key: "rss_lobsters", label: "Lobsters (community)", category: "news", scored: false,
      scoreMode: null, unit: null,
      auth: { type: "none", env: [] }, enabled: true,
      doc: "Lobsters RSS newest feed. Developer-community chatter around launches; unscored News pilot (Plan 3) until a per-hour attention metric proves out.",
      fetch: async ({ http }) => {
        const xml = await http.text("https://lobste.rs/rss");
        return http.rssItems(xml).map((x) => ({
          id: "rss:" + x.link,
          source: "rss_lobsters",
          title: x.title, url: x.link, author: x.author || null,
          attention: null, publishedAt: x.pubDate, topics: [], extra: {},
        }));
      },
    },
    {
      key: "rss_mastodon", label: "Mastodon #indiehackers (chatter)", category: "news", scored: false,
      scoreMode: null, unit: null,
      auth: { type: "none", env: [] }, enabled: true,
      doc: "Mastodon hashtag RSS for #indiehackers. Maker chatter context only; unscored News pilot (Plan 3).",
      fetch: async ({ http }) => {
        const xml = await http.text("https://mastodon.social/tags/indiehackers.rss");
        return http.rssItems(xml).map((x) => ({
          id: "rss:" + x.link,
          source: "rss_mastodon",
          title: x.title, url: x.link, author: x.author || null,
          attention: null, publishedAt: x.pubDate, topics: ["indiehackers"], extra: {},
        }));
      },
    },
    {
      key: "rss_betalist", label: "BetaList (coverage)", category: "news", scored: false,
      scoreMode: null, unit: null,
      auth: { type: "none", env: [] }, enabled: false,
      doc: "Disabled stub: https://betalist.com/rss returned HTTP 404 on 2026-12-08. Flip enabled only after verifying a live feed URL.",
      fetch: async ({ http }) => {
        const xml = await http.text("https://betalist.com/rss");
        return http.rssItems(xml).map((x) => ({
          id: "rss:" + x.link,
          source: "rss_betalist",
          title: x.title, url: x.link, author: null,
          attention: null, publishedAt: x.pubDate, topics: [], extra: {},
        }));
      },
    },
  ],
};
