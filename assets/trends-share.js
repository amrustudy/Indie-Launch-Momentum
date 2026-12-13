/* trends-share.js — Plan 15 follow-up: per-card share PNG generation.
   Isomorphic (browser + Node tests): pure spec/draw functions take an
   injected canvas context; browser glue at the bottom wires the Share
   buttons on /trends/ to a 1200x630 branded card image (site bolt logo +
   name baked in). GitHub cards attempt the official OG preview image;
   any load/CORS failure falls back to the gradient/monogram tile, so
   generation can never fail or taint the canvas intentionally. */
(function (global) {
  "use strict";

  var SHARE_W = 1200;
  var SHARE_H = 630;
  var BOLT_PATH = "M13 2 4.5 13.5h6L11 22l8.5-11.5h-6L13 2Z";
  var SITE_NAME = "Indie Launch Momentum";
  var SITE_URL_LABEL = "amrustudy.github.io/Indie-Launch-Momentum";

  function rankRing(rank) {
    return rank === 1 ? "#fbbf24" : rank === 2 ? "#94a3b8" : rank === 3 ? "#7c2d12" : "#0284c7";
  }

  function fmtNum(n) {
    if (n == null) return "—";
    return n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, "") + "k" : String(n);
  }

  function hueOf(str) {
    var h = 0;
    var s = String(str || "");
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h % 360;
  }

  function buildShareSpec(item, kind, rank) {
    item = item || {};
    var isGh = kind === "github";
    var stats = isGh
      ? [["Stars", fmtNum(item.stars)], ["Forks", fmtNum(item.forks)], ["Stars/day", item.starsPerDay != null ? String(item.starsPerDay) : "—"]]
      : [["Likes", fmtNum(item.likes)], ["Downloads", fmtNum(item.downloads)], ["Trending", Math.round(item.trendingScore || 0).toLocaleString("en-US")]];
    return {
      kind: kind,
      rank: rank,
      ring: rankRing(rank),
      eyebrow: isGh ? "TRENDING ON GITHUB" : "TRENDING ON HUGGING FACE",
      tileLabel: isGh ? (item.language || "GitHub") : (item.pipeline || item.library || "model"),
      title: item.name || "",
      description: item.description || (isGh ? "" : [item.pipeline, item.library].filter(Boolean).join(" · ") + (item.author ? " by " + item.author : "")),
      monogram: isGh
        ? String(item.owner || item.name || "?").charAt(0).toUpperCase()
        : String(item.author || item.name || "?").slice(0, 2).toUpperCase(),
      hueSeed: isGh ? (item.language || item.name || "") : (item.pipeline || item.name || ""),
      imageUrl: isGh && item.name ? "https://opengraph.githubassets.com/1/" + encodeURI(item.name) : null,
      trendScore: Math.round(item.trendScore || 0),
      stats: stats,
      siteName: SITE_NAME,
      siteUrl: SITE_URL_LABEL,
    };
  }

  function wrapLines(ctx, text, maxWidth, maxLines) {
    var words = String(text || "").split(/\s+/).filter(Boolean);
    var lines = [];
    var line = "";
    for (var i = 0; i < words.length; i++) {
      var trial = line ? line + " " + words[i] : words[i];
      if (ctx.measureText(trial).width > maxWidth && line) {
        lines.push(line);
        line = words[i];
        if (lines.length >= maxLines) break;
      } else {
        line = trial;
      }
    }
    if (line && lines.length < maxLines) lines.push(line);
    if (lines.length === maxLines && i < words.length - 1) {
      lines[maxLines - 1] = lines[maxLines - 1].replace(/[\s\S]{0,1}$/, "…");
    }
    return lines;
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(x, y, w, h, r);
      return;
    }
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }

  function drawShareCard(ctx, spec, image) {
    var hue = hueOf(spec.hueSeed);
    var bg = ctx.createLinearGradient(0, 0, SHARE_W, SHARE_H);
    bg.addColorStop(0, "#141a24");
    bg.addColorStop(1, "#0a0e13");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, SHARE_W, SHARE_H);

    ctx.save();
    ctx.globalAlpha = 0.16;
    var glow = ctx.createRadialGradient(SHARE_W - 80, 40, 20, SHARE_W - 80, 40, 520);
    glow.addColorStop(0, "#f59e0b");
    glow.addColorStop(1, "rgba(245,158,11,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, SHARE_W, SHARE_H);
    ctx.restore();

    // Brand lockup: bolt logo + site name (top-left), section eyebrow (top-right).
    ctx.save();
    ctx.translate(56, 44);
    ctx.scale(2.3, 2.3);
    ctx.fillStyle = "#fbbf24";
    ctx.fill(new Path2D(BOLT_PATH));
    ctx.restore();
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillStyle = "#f8fafc";
    ctx.font = "800 34px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText(spec.siteName, 126, 72);
    ctx.textAlign = "right";
    ctx.fillStyle = "#f59e0b";
    ctx.font = "700 22px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText(spec.eyebrow, SHARE_W - 56, 72);
    ctx.textAlign = "left";

    // Image panel (right): photo if loaded, else gradient + monogram tile.
    var ix = 800, iy = 150, iw = 344, ih = 300;
    ctx.save();
    roundRectPath(ctx, ix, iy, iw, ih, 18);
    ctx.clip();
    if (image) {
      var scale = Math.max(iw / image.width, ih / image.height);
      var dw = image.width * scale;
      var dh = image.height * scale;
      ctx.drawImage(image, ix + (iw - dw) / 2, iy + (ih - dh) / 2, dw, dh);
    } else {
      var tg = ctx.createLinearGradient(ix, iy, ix + iw, iy + ih);
      tg.addColorStop(0, "hsl(" + hue + " 65% 42%)");
      tg.addColorStop(1, "hsl(" + ((hue + 50) % 360) + " 65% 30%)");
      ctx.fillStyle = tg;
      ctx.fillRect(ix, iy, iw, ih);
      ctx.fillStyle = "rgba(255,255,255,.85)";
      ctx.font = "800 120px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(spec.monogram, ix + iw / 2, iy + ih / 2 - 14);
      ctx.textAlign = "left";
      ctx.fillStyle = "rgba(255,255,255,.92)";
      ctx.font = "700 24px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
      ctx.fillText(spec.tileLabel, ix + 22, iy + ih - 36);
    }
    ctx.restore();

    // Rank medallion (left accent).
    ctx.lineWidth = 10;
    ctx.strokeStyle = spec.ring;
    ctx.beginPath();
    ctx.arc(122, 308, 62, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#f8fafc";
    ctx.font = "800 52px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(String(spec.rank), 122, 312);
    ctx.textAlign = "left";

    // Title + description (left column).
    ctx.fillStyle = "#f8fafc";
    ctx.font = "800 52px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
    var titleLines = wrapLines(ctx, spec.title, 560, 2);
    titleLines.forEach(function (line, i) {
      ctx.fillText(line, 216, 238 + i * 60);
    });
    ctx.fillStyle = "#cbd5e1";
    ctx.font = "400 27px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
    var descLines = wrapLines(ctx, spec.description, 560, 3);
    descLines.forEach(function (line, i) {
      ctx.fillText(line, 216, 392 + i * 38);
    });

    // Stats row + TrendScore (accent, first).
    var stats = [["TrendScore", String(spec.trendScore)]].concat(spec.stats);
    var sx = 56;
    stats.forEach(function (pair, i) {
      ctx.fillStyle = "#94a3b8";
      ctx.font = "700 19px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
      ctx.fillText(String(pair[0]).toUpperCase(), sx, 524);
      ctx.fillStyle = i === 0 ? "#fbbf24" : "#f8fafc";
      ctx.font = "800 38px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
      ctx.fillText(String(pair[1]), sx, 562);
      sx += 210;
    });

    // Footer: site URL (left), data source (right).
    ctx.fillStyle = "#64748b";
    ctx.font = "600 23px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText(spec.siteUrl, 56, SHARE_H - 34);
    ctx.textAlign = "right";
    ctx.fillText(spec.kind === "github" ? "Data: GitHub" : "Data: Hugging Face", SHARE_W - 56, SHARE_H - 34);
    ctx.textAlign = "left";
    return spec;
  }

  function loadImage(url) {
    return new Promise(function (resolve) {
      if (!url || typeof Image === "undefined") { resolve(null); return; }
      var img = new Image();
      img.crossOrigin = "anonymous";
      var done = false;
      var timer = setTimeout(function () { if (!done) { done = true; resolve(null); } }, 4000);
      img.onload = function () { if (!done) { done = true; clearTimeout(timer); resolve(img); } };
      img.onerror = function () { if (!done) { done = true; clearTimeout(timer); resolve(null); } };
      img.src = url;
    });
  }

  function saveBlob(blob, name) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    return true;
  }

  function downloadShareCard(item, kind, rank) {
    var spec = buildShareSpec(item, kind, rank);
    return loadImage(spec.imageUrl).then(function (image) {
      var canvas = document.createElement("canvas");
      canvas.width = SHARE_W;
      canvas.height = SHARE_H;
      drawShareCard(canvas.getContext("2d"), spec, image);
      return new Promise(function (resolve) {
        canvas.toBlob(function (blob) { resolve({ blob: blob, spec: spec }); }, "image/png");
      });
    }).then(function (result) {
      if (!result.blob) return false;
      var fileName = "trend-" + kind + "-" + rank + ".png";
      try {
        var file = new File([result.blob], fileName, { type: "image/png" });
        if (typeof navigator !== "undefined" && navigator.canShare && navigator.canShare({ files: [file] })) {
          return navigator.share({ files: [file], title: result.spec.title }).then(function () { return true; }, function (err) {
            if (err && err.name === "AbortError") return false;
            return saveBlob(result.blob, fileName);
          });
        }
      } catch (e) { /* fall through to download */ }
      return saveBlob(result.blob, fileName);
    });
  }

  var api = {
    SHARE_W: SHARE_W, SHARE_H: SHARE_H, BOLT_PATH: BOLT_PATH,
    rankRing: rankRing, buildShareSpec: buildShareSpec, drawShareCard: drawShareCard,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof window !== "undefined") window.ILM_SHARE = api;

  /* Browser glue: wire Share buttons to the embedded trends JSON. */
  if (typeof document !== "undefined") {
    document.addEventListener("DOMContentLoaded", function () {
      var dataEl = document.getElementById("trends-data");
      if (!dataEl) return;
      var data;
      try { data = JSON.parse(dataEl.textContent || "{}"); } catch (e) { return; }
      document.querySelectorAll("[data-share-kind]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var kind = btn.getAttribute("data-share-kind");
          var idx = Number(btn.getAttribute("data-share-index"));
          var items = data[kind] || [];
          var item = items[idx];
          if (!item || btn.disabled) return;
          var original = btn.textContent;
          btn.disabled = true;
          btn.textContent = "Preparing…";
          downloadShareCard(item, kind, idx + 1).then(function () {
            btn.disabled = false;
            btn.textContent = original;
          }, function () {
            btn.disabled = false;
            btn.textContent = original;
          });
        });
      });
    });
  }
})(typeof window !== "undefined" ? window : globalThis);
