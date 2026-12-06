# Maintainer & Agent Guide — Box-Ticker Chess (`boxtickerchess.win`)

## Standard Maintenance Checklist
- **Automatic cache busting**: Never hardcode manual `?v=...` query strings in `index.html` or `*.webmanifest`. Deploy-time `scripts/fingerprint_assets.py` automatically stamps every local icon, manifest, stylesheet, script, and OG image with its 8-char SHA-256 content hash during `.github/workflows/deploy.yml`.
- **Visual / UI changes**: After changing gameplay art, HUD layout, or themes, run `node scripts/capture_media.mjs` to refresh `og-image.png`.
- **100% self-contained & private**: Keep all fonts, scripts, libraries, and models self-hosted with zero external runtime requests, zero trackers, and strict CSP in `_headers`.
- **Verification & PRs**: Run `npm test && npm run lint` locally, submit changes via pull request, wait for CI to pass, and merge to `main` (which deploys automatically to Cloudflare Pages).
