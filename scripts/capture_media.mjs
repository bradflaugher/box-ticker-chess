#!/usr/bin/env node
/* global console, process */
/**
 * Regenerate og-image.png (1200x630) for Box-Ticker Chess.
 *
 * Usage:
 *   node scripts/capture_media.mjs            # updates og-image.png
 *   node scripts/capture_media.mjs --dry-run  # writes to a temp file and verifies 0 errors
 *
 * Requires playwright or playwright-core, Chromium (CHROMIUM_PATH or /usr/bin/chromium).
 */

import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const serveDir = root;
const dryRun = process.argv.includes('--dry-run');
const outPath = dryRun
  ? path.join(os.tmpdir(), 'box-ticker-chess-og-dryrun.png')
  : path.join(root, 'og-image.png');
const require = createRequire(import.meta.url);

function loadPlaywright() {
  for (const candidate of ['playwright-core', 'playwright', '/home/brad/Work/pages/node_modules/playwright-core']) {
    try {
      return require(candidate);
    } catch {
      // Try next candidate
    }
  }
  throw new Error('Could not find playwright-core or playwright. Install it or set NODE_PATH.');
}

const { chromium } = loadPlaywright();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

if (!fs.existsSync(path.join(serveDir, 'index.html'))) {
  throw new Error(`Missing ${path.join(serveDir, 'index.html')}`);
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  const filePath = path.join(serveDir, urlPath === '/' ? 'index.html' : urlPath);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const baseUrl = `http://127.0.0.1:${server.address().port}/`;
const launchOpts = {
  headless: true,
};
const exe = process.env.CHROMIUM_PATH || '/usr/bin/chromium';
if (fs.existsSync(exe)) launchOpts.executablePath = exe;

const browser = await chromium.launch(launchOpts);

try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto(baseUrl, { waitUntil: 'networkidle', timeout: 25000 }).catch(() => {});
  await page.waitForTimeout(1200);
  await page.screenshot({ path: outPath });

  const bytes = fs.statSync(outPath).size;
  if (dryRun) fs.rmSync(outPath, { force: true });
  console.log(JSON.stringify({ ok: errors.length === 0, dryRun, errors, ogBytes: bytes }));
  if (errors.length > 0) process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
