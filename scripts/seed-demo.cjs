"use strict";
/* Fictional demo items: offline smoke test (--demo / CI) and thin-network
   top-up. Always labelled demo:true in the UI. */
const H = 36e5, now = Date.now();
const iso = (hAgo) => new Date(now - hAgo * H).toISOString();

module.exports = [
  { id: "hn:demo1", source: "hn_show", title: "Show HN: InvoiceFlow — invoicing for freelancers, launched today", url: "https://example.com/invoiceflow", author: "demo", attention: 184, publishedAt: iso(5), topics: ["show-hn"], extra: { comments: 96 }, demo: true },
  { id: "hn:demo2", source: "hn_show", title: "Show HN: PromptVault — save and version your prompts", url: "https://github.com/demo/promptvault", author: "demo", attention: 96, publishedAt: iso(9), topics: ["show-hn"], extra: { comments: 41 }, demo: true },
  { id: "ph:demo1", source: "ph_posts", title: "ShipFast — waitlists and analytics for launch day", url: "https://example.com/shipfast", author: "demo", attention: 412, publishedAt: iso(7), topics: ["dev-tools"], extra: { comments: 88 }, demo: true },
  { id: "gh:demo/promptvault", source: "github_new", title: "demo/promptvault — prompt versioning CLI", url: "https://github.com/demo/promptvault", author: "demo", attention: 640, publishedAt: iso(30), topics: ["cli"], extra: { language: "TypeScript", forks: 54 }, demo: true },
  { id: "gh:demo/shipfast", source: "github_new", title: "demo/shipfast — open-source waitlist kit", url: "https://github.com/demo/shipfast", author: "demo", attention: 210, publishedAt: iso(50), topics: ["boilerplate"], extra: { language: "JavaScript", forks: 21 }, demo: true },
  { id: "reddit:demo1", source: "reddit_launches", title: "I built a boilerplate so you don't start from zero — feedback welcome", url: "https://www.reddit.com/r/SideProject/comments/demo1/", author: "demo", attention: 73, publishedAt: iso(3), topics: [], extra: { comments: 29, subreddit: "SideProject" }, demo: true },
  { id: "devto:demo1", source: "devto_launches", title: "How we got our first 100 waitlist signups in a weekend", url: "https://dev.to/demo/first-100-waitlist", author: "demo", attention: 58, publishedAt: iso(12), topics: ["indie"], extra: { comments: 17 }, demo: true },
  { id: "rss:demo1", source: "rss_startups", title: "Demo coverage: indie tools roundup", url: "https://example.com/news/demo", author: "demo", attention: null, publishedAt: iso(2), topics: [], extra: {}, demo: true },
];
