# Cloudflare Pages private CAMP preview (Draft only)

This does not change the public site or the recommendation engine.
The existing Pages project must continue to serve its placeholder until all settings below are ready.

1. Settings > Variables and Secrets: Production, encrypted secret PREVIEW_PASSWORD, user-generated 24–128 ASCII printable characters (password manager recommended). Never send it in chat or commit it.
2. Settings > Runtime > Fail open / closed: **Fail closed**. If this setting is unavailable or cannot be verified, do not deploy the real site.
3. Build branch must remain feat/camp-studio-interactive-scenes-20261119. Disable other branch preview builds if possible. Build command: bash scripts/build-cloudflare-preview.sh; output preview-dist.
4. Redeploy only the separate preview project, not GitHub Pages. From a fresh unauthenticated browser verify 401 (or Access login) at root, /camp/, /data/products.json, /camp/app.js, /assets/scene-0.webp and deployment aliases. Authenticate as preview, verify actual pages and assets. If anything is accessible without credentials, restore placeholder and stop.
5. Shared Workers Free quota: Pages Functions count toward the same daily limit; fail closed prevents asset serving on quota exhaustion. No Zero Trust purchase required for this design.
6. Existing old placeholder deployments contain no draft content. Do not enable fail open after deploying the real preview.

The build contains only the existing site files, public catalog and preview runtime. It intentionally does not copy the repository root, docs, tests, Git metadata or configuration files. No secrets are compiled into assets.

Cloudflare references:
- https://developers.cloudflare.com/pages/functions/advanced-mode/
- https://developers.cloudflare.com/pages/functions/routing/#fail-open--closed
- https://developers.cloudflare.com/pages/functions/bindings/#secrets
- https://developers.cloudflare.com/pages/functions/pricing/
