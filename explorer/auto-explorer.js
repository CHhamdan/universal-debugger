'use strict';
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const http = require('http');

const DATA_DIR = path.join(__dirname, '..', 'data');
const SCREENSHOTS_DIR = path.join(DATA_DIR, 'screenshots');
const FLOWS_DIR = path.join(DATA_DIR, 'flows');
const HUB_URL = process.env.FLOWGUARD_HUB || 'http://localhost:3800';

fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
fs.mkdirSync(FLOWS_DIR, { recursive: true });

/**
 * FlowGuard Auto-Explorer
 * BFS-based Playwright crawler — explores every clickable element,
 * detects duplicate screens, builds a flow graph, captures screenshots.
 * Streams all events live to FlowGuard hub for real-time terminal display.
 *
 * Usage: node explorer/auto-explorer.js <url> [--depth=5] [--viewport=mobile]
 */

const args = process.argv.slice(2);
const targetUrl = args.find(a => !a.startsWith('--')) || 'http://localhost:3000';
const maxDepth = parseInt((args.find(a => a.startsWith('--depth=')) || '--depth=5').split('=')[1]);
const viewportMode = (args.find(a => a.startsWith('--viewport=')) || '--viewport=desktop').split('=')[1];
const cookiesFile = (args.find(a => a.startsWith('--cookies=')) || '').split('=')[1] || null;
const authToken = (args.find(a => a.startsWith('--token=')) || '').split('=')[1] || null;
const sessionId = 'explorer-' + Date.now();

const VIEWPORT = viewportMode === 'mobile'
  ? { width: 390, height: 844 }
  : { width: 1280, height: 800 };

// ── LIVE HUB INGEST ──────────────────────────────────────────
let _seq = 0;
function ingest(type, severity, message, data = {}, tags = []) {
  const event = {
    fg_version: '1.0', session_id: sessionId, source: 'explorer',
    app_id: 'auto-explorer', timestamp: Date.now(), sequence: ++_seq,
    type, severity, message, data, tags,
    context: { url: targetUrl, route: '/', title: 'Auto-Explorer', viewport: VIEWPORT.width + 'x' + VIEWPORT.height },
    stack: null, leak: null,
  };
  const body = JSON.stringify([event]);
  const parsed = new URL(HUB_URL);
  const req = http.request({ host: parsed.hostname, port: parsed.port || 3800, path: '/ingest', method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } });
  req.on('error', () => {}); // silent — don't crash explorer if hub is down
  req.write(body);
  req.end();
}

const CLICKABLE_SELECTORS = [
  'button:not([disabled])',
  'a[href]:not([href="#"]):not([href^="javascript"])',
  '[role="button"]',
  'input[type="submit"]',
  'input[type="button"]',
  '[onclick]',
  '[data-action]',
  '[tabindex="0"]',
];

const SELECTOR = CLICKABLE_SELECTORS.join(', ');

// Flow graph
const flowGraph = { nodes: {}, edges: [], session_id: sessionId, url: targetUrl };

// Visited DOM hashes
const visitedHashes = new Set();
// BFS queue
const queue = []; // { url, domHash, depth, parentHash }

let errorsFound = [];
let screenshotCount = 0;
let screenCount = 0;

function domHash(html) {
  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/>[^<]*</g, '><')
    .replace(/\s*(src|href|style|data-[^=]*)="[^"]*"/gi, '');
  return crypto.createHash('md5').update(stripped.slice(0, 8000)).digest('hex').slice(0, 16);
}

async function captureScreen(page, hash, label) {
  const imgPath = path.join(SCREENSHOTS_DIR, hash + '.png');
  if (!fs.existsSync(imgPath)) {
    try {
      await page.screenshot({ path: imgPath, fullPage: false, timeout: 3000 });
      screenshotCount++;
    } catch (e) {}
  }
  return imgPath;
}

async function getClickableElements(page) {
  try {
    return await page.$$(SELECTOR);
  } catch (e) { return []; }
}

async function getTextOf(el) {
  try {
    const text = await el.innerText();
    return (text || '').trim().slice(0, 50);
  } catch (e) { return ''; }
}

async function explore(page, depth, parentHash, parentLabel) {
  if (depth > maxDepth) return;

  const url = page.url();
  const html = await page.content().catch(() => '');
  const hash = domHash(html);

  if (visitedHashes.has(hash)) return;
  visitedHashes.add(hash);
  screenCount++;

  const label = `${url.replace(targetUrl, '').slice(0, 40) || '/'} [${hash.slice(0, 6)}]`;

  // Add node to flow graph
  flowGraph.nodes[hash] = {
    id: hash, url, label, screenshot: hash + '.png', depth, error_count: 0,
  };

  // Add edge from parent
  if (parentHash && parentHash !== hash) {
    flowGraph.edges.push({ from: parentHash, to: hash, label: parentLabel || 'nav' });
  }

  // Capture screenshot
  await captureScreen(page, hash, label);

  // 🔴 Stream screen discovery to hub live
  ingest('route', 'info', '🔍 Screen: ' + label,
    { url, dom_hash: hash, depth, screen_index: screenCount }, ['explorer', 'screen']);

  // Catch JS errors on this page
  page.on('pageerror', (err) => {
    errorsFound.push({ hash, url, error: err.message, stack: err.stack });
    if (flowGraph.nodes[hash]) flowGraph.nodes[hash].error_count++;
    // 🔴 Stream error live
    ingest('error', 'error', err.message, { url, dom_hash: hash }, ['explorer', 'js-error']);
  });

  // Get clickable elements
  const elements = await getClickableElements(page);
  const toClick = [];

  for (const el of elements) {
    try {
      const visible = await el.isVisible().catch(() => false);
      const enabled = await el.isEnabled().catch(() => false);
      if (visible && enabled) {
        const text = await getTextOf(el);
        const elHtml = await el.evaluate(e => e.outerHTML.slice(0, 150)).catch(() => '');
        toClick.push({ el, text, elHtml });
      }
    } catch (e) {}
  }

  process.stdout.write(`\r🔍 Depth ${depth} | Screens: ${screenCount} | Errors: ${errorsFound.length} | Elements: ${toClick.length}   `);

  for (const { el, text, elHtml } of toClick) {
    // Save current state
    const currentUrl = page.url();
    const currentHtml = await page.content().catch(() => '');
    const currentHash = domHash(currentHtml);

    try {
      await el.click({ timeout: 2000, force: false });
      await page.waitForTimeout(800);

      const newUrl = page.url();
      const newHtml = await page.content().catch(() => '');
      const newHash = domHash(newHtml);

      if (newHash !== currentHash || newUrl !== currentUrl) {
        // State changed — recurse
        await explore(page, depth + 1, currentHash, text || '→');

        // Navigate back
        if (newUrl !== currentUrl) {
          try { await page.goBack({ timeout: 3000 }); await page.waitForTimeout(500); } catch (e) {}
        } else {
          // Restore DOM state by re-navigating if needed
          const afterBackHash = domHash(await page.content().catch(() => ''));
          if (afterBackHash !== currentHash) {
            try { await page.goto(currentUrl, { timeout: 5000 }); await page.waitForTimeout(800); } catch (e) {}
          }
        }
      }
    } catch (e) {
      // Click failed — not a bug, just dynamic content
    }
  }
}

async function run() {
  console.log('\n🛡️  FlowGuard Auto-Explorer');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`🌐  Target:    ${targetUrl}`);
  console.log(`📏  Max depth: ${maxDepth}`);
  console.log(`📱  Viewport:  ${viewportMode} (${VIEWPORT.width}x${VIEWPORT.height})`);
  console.log(`🔑  Session:   ${sessionId}`);
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: VIEWPORT });
  const page = await context.newPage();

  // Inject auth
  if (cookiesFile && fs.existsSync(cookiesFile)) {
    const cookies = JSON.parse(fs.readFileSync(cookiesFile, 'utf8'));
    await context.addCookies(cookies);
  }
  if (authToken) {
    await context.setExtraHTTPHeaders({ Authorization: 'Bearer ' + authToken });
  }

  // Capture console errors
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errorsFound.push({ url: page.url(), error: msg.text(), type: 'console' });
      ingest('console', 'error', msg.text(), { url: page.url() }, ['explorer', 'console-error']);
    }
  });

  ingest('connect', 'info', '🛡️ Explorer started — target: ' + targetUrl,
    { max_depth: maxDepth, viewport: viewportMode }, ['explorer', 'start']);

  try {
    await page.goto(targetUrl, { timeout: 15000, waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    await explore(page, 0, null, 'start');
  } catch (e) {
    console.error('\n❌ Navigation error:', e.message);
  }

  await browser.close();

  // Save flow graph
  const flowPath = path.join(FLOWS_DIR, sessionId + '.json');
  fs.writeFileSync(flowPath, JSON.stringify(flowGraph, null, 2));

  // 🔴 Stream final summary to hub
  ingest('perf', errorsFound.length > 0 ? 'warn' : 'info',
    `✅ Explorer done — ${screenCount} screens, ${errorsFound.length} errors, ${screenshotCount} screenshots`,
    { screen_count: screenCount, error_count: errorsFound.length, screenshot_count: screenshotCount, flow_path: flowPath },
    ['explorer', 'done']);

  // Print summary
  console.log('\n\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('✅  EXPLORATION COMPLETE');
  console.log(`📊  Unique screens:  ${screenCount}`);
  console.log(`📸  Screenshots:     ${screenshotCount}`);
  console.log(`🔴  Errors found:    ${errorsFound.length}`);
  console.log(`🗺️   Flow graph:      ${flowPath}`);

  if (errorsFound.length > 0) {
    console.log('\n🔴 ERRORS FOUND:');
    errorsFound.forEach((e, i) => {
      console.log(`  ${i + 1}. [${e.url}] ${e.error}`);
      if (e.stack) console.log('     ' + e.stack.split('\n').slice(0, 2).join('\n     '));
    });
  }

  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

  // Exit code 1 if errors found (for CI)
  if (errorsFound.length > 0) process.exit(1);
}

run().catch(e => { console.error(e); process.exit(1); });
