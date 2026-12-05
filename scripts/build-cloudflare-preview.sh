#!/usr/bin/env bash
# Only the designated Cloudflare preview project/branch should use this build.
set -euo pipefail
test "${CF_PAGES:-}" = 1
test "${CF_PAGES_BRANCH:-}" = feat/camp-studio-interactive-scenes-20261119
cd "$(dirname "$0")/.."
rm -rf preview-dist
mkdir preview-dist
cp -R assets camp car-stay data fishing guides app.js engine.js home.css index.html products.js style.css preview-dist/
# Newest public catalog only; never relax the recommendation engine's verification gates.
curl --fail --silent --show-error --retry 2 --connect-timeout 10 --max-time 30 \
  https://raw.githubusercontent.com/stusaurus/sotojitaku/main/data/products.json \
  -o preview-dist/data/products.json.tmp
node --input-type=module -e '
import fs from "node:fs";
const p="preview-dist/data/products.json.tmp";
const d=JSON.parse(fs.readFileSync(p,"utf8"));
const t=Date.parse(d.updatedAt);
if(d.version!==1||!Array.isArray(d.products)||!Number.isFinite(t)||t>Date.now()) process.exit(1);
fs.renameSync(p,"preview-dist/data/products.json");
'
cp scripts/cloudflare-preview-worker.mjs preview-dist/_worker.js
printf '%s\n' '{"version":1,"include":["/*"],"exclude":[]}' > preview-dist/_routes.json
printf '%s\n' '/*' '  X-Robots-Tag: noindex, nofollow, noarchive' '  Cache-Control: private, no-store' '  Referrer-Policy: no-referrer' "  Content-Security-Policy: script-src 'self' 'unsafe-inline'; connect-src 'self' https://stusaurus.github.io" > preview-dist/_headers
# The platform must also be configured Fail closed, prior to deploying this build.
# Never print or embed PREVIEW_PASSWORD in output.
