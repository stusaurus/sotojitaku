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
# The local catalog must carry the browser's Basic credentials. The remote
# public-catalog fallback must never receive those credentials. Only adjust
# the isolated build copy and update its HTML fingerprint.
python3 - <<'PY'
from pathlib import Path
import hashlib, re
p=Path("preview-dist/camp/app.js")
s=p.read_text()
before="credentials:'omit',referrerPolicy:'no-referrer',signal"
after="credentials:url===localCatalog?'same-origin':'omit',referrerPolicy:'no-referrer',signal"
assert s.count(before)==1, "Unexpected catalog reader; review preview compatibility"
p.write_text(s.replace(before,after))
h=Path("preview-dist/camp/index.html")
html,n=re.subn(r'((?:\./)?app\.js\?v=)[a-z0-9]+',lambda m:m.group(1)+hashlib.sha256(p.read_bytes()).hexdigest()[:12],h.read_text())
assert n==1, "Missing or ambiguous CAMP app fingerprint"
h.write_text(html)
PY
cp scripts/cloudflare-preview-worker.mjs preview-dist/_worker.js
printf '%s\n' '{"version":1,"include":["/*"],"exclude":[]}' > preview-dist/_routes.json
printf '%s\n' '/*' '  X-Robots-Tag: noindex, nofollow, noarchive' '  Cache-Control: private, no-store' '  Referrer-Policy: no-referrer' "  Content-Security-Policy: script-src 'self' 'unsafe-inline'; connect-src 'self' https://stusaurus.github.io" > preview-dist/_headers
# The platform must also be configured Fail closed, prior to deploying this build.
# Never print or embed PREVIEW_PASSWORD in output.
