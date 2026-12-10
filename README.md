# Indie Launch Momentum

What's climbing on Product Hunt and Show HN right now — cross-source launch
momentum, scored 0–100, refreshed every **10 minutes**, served as pure static
files. No runtime server, no database, no framework: a cron collects,
`core.js` scores, git commits, GitHub Pages serves.

**Data licence.** Indie Launch Momentum's own data files are licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/): you can reuse them,
including commercially, if you credit Indie Launch Momentum with a link.

## Quickstart (60 seconds, keyless)

```bash
node scripts/update-data.cjs --demo   # offline smoke test with labelled demo items
node scripts/update-data.cjs          # live HN/GitHub/dev.to/TechCrunch (no keys needed)
node scripts/serve.cjs                # http://localhost:8787
npm test                              # node tests/core.test.cjs
```

Works with Node 18+, zero npm dependencies. Product Hunt joins the moment
you set `PRODUCTHUNT_TOKEN` as a GitHub secret (or in a local `.env`); until
then it is skipped. Collector detail (auth, per-source states, error messages)
is operator-only — it appears in the Actions run summary, never in the
public data.

## How it works

```
GitHub Actions */10 ─▶ scripts/update-data.cjs
  1. fetch every enabled source in config/sources.js (sequential, 12s timeout,
     keys redacted from every public error message)
  2. normalize to one raw[] shape (stable prefixed ids: hn:/gh:/ph:/devto:)
  3. core.js: percentile momentum per hour + freshness edge, then
     cross-source breakouts, hype check, history, receipts
  4. write data/latest.json (+latest.jsonp.js, receipts.json, daily/<date>.json),
     feeds/rss.xml; embed-snapshot.cjs bakes the snapshot into index.html
git commit [skip ci] ─▶ GitHub Pages ─▶ index.html
```

## Momentum math (`core.js`, shared by Node + browser)

```
percentile p(v) = ascending sort, first-occurrence index / (n-1)   # ties share lowest; n<2 → 1

engagement (HN points, PH votes, dev.to reactions):
  momentum = min(95, 45 + 40·p(attention/hour))   # age floored at 1h, freshness ≤ +6 over 24h

velocity (GitHub — the proof track):
  momentum = min(99, round(45 + 45·p(stars/day) + max(0, 9 − ageDays)))
```

- Momentum is **relative**: percentile on today's same-source board. Bands (word + colour): ≥90 breakout · ≥75 rising · ≥50 warming · else cool.
- History rounds-trips in `data/latest.json` (`hist`): a reading >1h old yields a true `/hr` pace and growth; new readings written at most hourly; entries expire after 72h.
- **Breakouts**: same product on 2+ sources (exact-URL or GitHub-repo match), listed on the Breakouts tab.
- **Hype check**: talk momentum (PH/HN/dev.to) next to GitHub proof for matched products — "Loud, thin proof" is the launch-day vote-inflation tell.
- **Receipts**: first run an item crosses momentum 85 it is pinned in `data/receipts.json` with its date.

## Sources

| key | auth | default state |
|---|---|---|
| `hn_show`, `hn_front` | none (Algolia) | ✅ live |
| `github_new` | `GITHUB_TOKEN` optional | ✅ live (`created:>7d stars:>10 forks:>1` + profile/thin-repo quality guard in `core.js`) |
| `devto_launches` | none | ✅ live |
| `rss_startups` | none | ✅ live, unscored (News) |
| `rss_lobsters`, `rss_mastodon` | none | ✅ live, unscored (News pilots — chatter, not scored) |
| `ph_posts` | `PRODUCTHUNT_TOKEN` | ⏸ key-missing until set |
| `rss_betalist` | none | ⛔ disabled (feed 404, verified 2026-12-08) |

Add a source: copy a block in `config/sources.js` and keep its shape. Needs a key? Add `requires: ["MY_KEY"]` and the env var to
`.env`/Actions secrets — that is the whole auth story.

## Dashboard

Tabs: **Rising** (≥75) · **Fresh 24h** · **All** · **Everywhere now** · **Hype check** ·
**News** · **Receipts**. Source filter chips (Show HN / Product Hunt / GitHub /
dev.to) and a sort control (momentum / newest / most discussed) persist locally.
Follow topics with a saved regex
(`waitlist|boilerplate|chrome extension`) — matching cards get an accent ring
(`localStorage`). Previous-visit momentum deltas ("▲n since your last visit")
are kept locally. Feature card leads with the top *launch*, not GitHub. Every
card has a Share button (X intent, clipboard fallback). The footer **About**
link opens a short viewer guide (how to read scores, data licence). Makers can
submit a launch via GitHub Issues (`.github/ISSUE_TEMPLATE/submit_launch.yml`);
listings are manually curated, never pay-to-play. Launch tools live at
`/tools/` (PH day-end countdown + votes/hr calculator, Show HN checklist).
Subscribe via the footer form (EmailOctopus, double opt-in off); the bot
generates a weekly digest (`scripts/generate-digest.cjs`, Mondays 07:00 UTC
workflow) — EmailOctopus itself has no campaign-send API, so sending is a
short manual step in its dashboard (checklist in the workflow summary).
Motion: first-paint entrance only, then instant re-renders; hover gated to
fine pointers; reduced-motion keeps gentle opacity only.

## Deploy

Each run also pre-renders daily archive + per-launch pages and the sitemap
(`scripts/build-static.cjs`). Push to GitHub, enable Pages (branch `main`, `/root`), optionally add
`PRODUCTHUNT_TOKEN` secret. `.github/workflows/update.yml` runs
every 10 minutes and commits `[skip ci]`. $0. (Note: ~144 commits/day — hist
pruning keeps `latest.json` bounded; watch repo size.)

## File map

```
core.js                       isomorphic scoring engine
config/sources.js             source registry + auth matrix (the file you edit)
scripts/update-data.cjs       cron pipeline: fetch → normalize → score → persist
scripts/seed-demo.cjs         labelled demo items (--demo / thin-network top-up)
scripts/embed-snapshot.cjs    bake latest.json into index.html (file:// fallback)
scripts/serve.cjs             zero-dep local server :8787
index.html                    dashboard (tabs, source filters, sort, share, follows, breakouts, hype, receipts)
data/latest.json              generated snapshot (raw, hist, receipts, errors, sources)
data/receipts.json            "called it" log (momentum ≥85 first crossings)
data/daily/YYYY-MM-DD.json    daily snapshots
feeds/rss.xml                 top 30 by momentum
scripts/build-static.cjs      pre-renders daily/ + launch/ pages and sitemap.xml
robots.txt                    crawl rules + sitemap pointer
daily/<date>.html             generated archive page per snapshot day
launch/<slug>/index.html      generated per-launch page (top 50, per-launch OG)
```

## Honest limitations

- Percentile scores compare within today: a quiet day inflates everyone. It answers "who is moving today", not "who is big".
- PH token is manual-issue only; until it's set the board runs without Product Hunt.
- GitHub Search sorts by total stars, so a 6-hour rocket can trail a 7-day-old repo — narrowed with, but not eliminated by, the `stars:>10 forks:>1` guard.
- Cross-source matching v1 is conservative (exact URL / GitHub slug only); false negatives are fine, false positives would not be.
- Actions cron can drift by minutes under load; the header shows actual age.

Code MIT, generated data [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Inspired by the architecture of upcurrent.dev; not affiliated with it. `startingPoint/` is the original prototype snapshot, kept for reference.
