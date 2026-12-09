"use strict";
/* Bake data/latest.json into index.html between SNAPSHOT markers so the
   page also works as a lone single file (no server, no network). */
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const htmlPath = path.join(ROOT, "index.html");
const json = fs.readFileSync(path.join(ROOT, "data/latest.json"), "utf8").trim();
let html = fs.readFileSync(htmlPath, "utf8");
const re = /window\.ILM_EMBEDDED = \{[\s\S]*?\};\n(?=\/\* SNAPSHOT:END \*\/)/;
if (!re.test(html)) { console.error("[embed] SNAPSHOT block not found in index.html"); process.exit(1); }
html = html.replace(re, "window.ILM_EMBEDDED = " + json + ";\n");
fs.writeFileSync(htmlPath, html);
console.log("[embed] snapshot baked into index.html (" + json.length + " bytes)");
