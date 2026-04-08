/**
 * FlowGuard Smoke Test
 * ──────────────────────────────────────────────────────────────
 * 1. Connects to FlowGuard hub as a test agent (WebSocket)
 * 2. Fires ALL event types: error, warn, info, api, click, route,
 *    perf, crash, security, network, worker, memory, a11y, repl
 * 3. Waits 3 s then hits /api/agent-brief to verify receipt
 * 4. Prints a pass/fail report and exits with code 0 (pass) or 1 (fail)
 *
 * Run:  node test-flowguard.js
 */

'use strict';
const WebSocket = require('ws');
const http      = require('http');

const HUB      = process.env.FLOWGUARD_HUB || 'ws://localhost:3800/agent';
const API_BASE = process.env.FLOWGUARD_API || 'http://localhost:3800';
const SESSION  = 'smoke-test-' + Date.now();
const SOURCE   = 'smoke-test';

// ── Colours ─────────────────────────────────────────────────────
const C = {
  reset: '\x1b[0m',  green: '\x1b[32m', red:  '\x1b[31m',
  yellow:'\x1b[33m', cyan: '\x1b[36m',  bold: '\x1b[1m',
  dim:   '\x1b[2m',
};
const ok   = (m) => console.log(`${C.green}  ✓${C.reset} ${m}`);
const fail = (m) => console.log(`${C.red}  ✗${C.reset} ${m}`);
const info = (m) => console.log(`${C.cyan}  ›${C.reset} ${m}`);
const hdr  = (m) => console.log(`\n${C.bold}${m}${C.reset}`);

// ── All event types to fire ──────────────────────────────────────
const EVENTS = [
  // type,          severity,    message
  ['error',       'error',     'Uncaught TypeError: Cannot read properties of null'],
  ['error',       'critical',  'Unhandled rejection: Promise timed out after 5000ms'],
  ['warn',        'warn',      'Deprecated API: window.event is non-standard'],
  ['info',        'info',      'App bootstrapped in 312ms'],
  ['api',         'info',      'GET /api/pins 200 OK 142ms'],
  ['api',         'error',     'POST /api/upload 500 Internal Server Error'],
  ['click',       'info',      'Button#save-pin clicked — Pinterest board card'],
  ['route',       'info',      'Navigation: / → /dashboard'],
  ['route',       'warn',      'Slow route load: /analytics took 2.4s'],
  ['perf',        'warn',      'Long task: 380ms detected on main thread'],
  ['perf',        'warn',      'Animation jank: 5 slow frames avg 90ms'],
  ['crash',       'critical',  'App crash: Maximum update depth exceeded (React)'],
  ['security',    'warn',      'Possible XSS: unsanitized innerHTML detected'],
  ['network',     'error',     'WebSocket closed unexpectedly — code 1006'],
  ['worker',      'info',      'Service Worker registered — scope /'],
  ['memory',      'warn',      'Heap usage: 512MB — approaching limit'],
  ['a11y',        'warn',      'Image missing alt attribute: img#hero-banner'],
  ['console',     'error',     'console.error: Failed to parse JSON response'],
  ['connect',     'info',      'FlowGuard smoke-test agent connected'],
  ['ai_fix',      'info',      'AI fix applied — suggested null-check added'],
];

// ── Helper: POST one event to /ingest ────────────────────────────
function sendEvent(ws, type, severity, message) {
  const payload = JSON.stringify({
    type,
    severity,
    message,
    source:     SOURCE,
    session_id: SESSION,
    timestamp:  Date.now(),
    url:        'http://localhost:3800/smoke-test',
    context: {
      route:  '/smoke-test',
      title:  'FlowGuard Smoke Test',
      ua:     'SmokeTestBot/1.0',
    },
    data: {
      smoke_test: true,
      test_event: `${type}/${severity}`,
    },
  });
  ws.send(payload);
}

// ── Helper: GET JSON from API ────────────────────────────────────
function apiGet(path) {
  return new Promise((resolve, reject) => {
    const url = API_BASE + path;
    http.get(url, (res) => {
      let body = '';
      res.on('data', (c) => body += c);
      res.on('end', () => {
        try { resolve(JSON.parse(body)); }
        catch (e) { reject(new Error('Bad JSON from ' + url)); }
      });
    }).on('error', reject);
  });
}

// ── Main ─────────────────────────────────────────────────────────
async function main() {
  hdr('══════════════════════════════════════════════════════');
  hdr('🛡  FlowGuard Smoke Test — All Event Types');
  hdr('══════════════════════════════════════════════════════');
  info(`Hub:     ${HUB}`);
  info(`Session: ${SESSION}`);
  info(`Events:  ${EVENTS.length} types to fire\n`);

  // ── 1. Verify server is reachable ────────────────────────────
  hdr('① Checking server health…');
  let brief;
  try {
    brief = await apiGet('/api/agent-brief');
    ok(`Server alive — health: ${brief.status?.health || 'unknown'}, sessions: ${brief.status?.total_sessions}`);
  } catch (e) {
    fail(`Cannot reach FlowGuard at ${API_BASE} — is the server running? (${e.message})`);
    process.exit(1);
  }

  // ── 2. Open WebSocket and fire all events ────────────────────
  hdr('② Connecting WebSocket and firing all event types…');
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(HUB);
    ws.on('open', () => {
      ok('WebSocket connected to /agent');

      // Send init handshake
      ws.send(JSON.stringify({
        type:       'connect',
        source:     SOURCE,
        session_id: SESSION,
        url:        'http://localhost:3800/smoke-test',
        ua:         'SmokeTestBot/1.0',
        timestamp:  Date.now(),
      }));

      // Fire every event type with 80ms spacing (avoid throttle)
      let i = 0;
      const interval = setInterval(() => {
        if (i >= EVENTS.length) {
          clearInterval(interval);
          ok(`All ${EVENTS.length} events sent!`);
          setTimeout(() => {
            ws.close();
            resolve();
          }, 500);
          return;
        }
        const [type, severity, message] = EVENTS[i];
        sendEvent(ws, type, severity, message);
        info(`  → [${String(i+1).padStart(2)}/${EVENTS.length}] ${severity.padEnd(8)} ${type.padEnd(12)} ${C.dim}${message.slice(0,60)}${C.reset}`);
        i++;
      }, 80);
    });

    ws.on('error', (e) => {
      fail(`WebSocket error: ${e.message}`);
      reject(e);
    });

    ws.on('close', (code) => {
      if (code !== 1000 && code !== undefined) {
        info(`WebSocket closed (code ${code})`);
      }
    });
  });

  // ── 3. Wait for server to index the events ───────────────────
  hdr('③ Waiting 3s for events to be indexed…');
  await new Promise(r => setTimeout(r, 3000));

  // ── 4. Verify via API ─────────────────────────────────────────
  hdr('④ Verifying via /api/agent-brief and /api/sessions…');
  let passed = 0;
  let failed  = 0;

  const brief2 = await apiGet('/api/agent-brief');

  // Check hub alive
  if (brief2.status?.hub_alive) { ok('Hub alive: true'); passed++; }
  else { fail('Hub alive: false!'); failed++; }

  // Health can be RED because we intentionally sent crash/error events — that's correct
  const health = brief2.status?.health;
  if (health === 'GREEN' || health === 'RED' || health === 'YELLOW') {
    ok(`Health: ${health} (hub is responding — RED is expected when errors were injected)`);
    passed++;
  } else {
    fail(`Health missing or unexpected: ${health}`);
    failed++;
  }

  // Check our session exists
  const sessions = brief2.sessions || [];
  const mySession = sessions.find(s => s.session_id === SESSION);
  if (mySession) {
    ok(`Session found: ${SESSION}`);
    ok(`  Events received: ${mySession.event_count}`);
    ok(`  Errors logged:   ${mySession.error_count}`);
    passed++;

    // Check we got at least the error events
    const criticalCount = EVENTS.filter(e => e[1] === 'critical').length;
    const errorCount    = EVENTS.filter(e => e[1] === 'error').length;
    if (mySession.error_count >= criticalCount + errorCount) {
      ok(`  Error count matches (got ${mySession.error_count}, expected ≥ ${criticalCount + errorCount})`);
      passed++;
    } else {
      fail(`  Error count low — got ${mySession.error_count}, expected ≥ ${criticalCount + errorCount}`);
      failed++;
    }
  } else {
    fail(`Session NOT found in brief: ${SESSION}`);
    info('  Known sessions: ' + sessions.map(s => s.session_id).join(', '));
    failed++;
  }

  // Check connected apps
  const appCount = brief2.status?.connected_apps || 0;
  if (appCount >= 1) { ok(`Connected apps: ${appCount}`); passed++; }
  else { fail('No connected apps registered'); failed++; }

  // Check API endpoints work
  const endpoints = [
    '/api/sessions',
    '/api/connected-apps',
  ];
  for (const ep of endpoints) {
    try {
      const data = await apiGet(ep);
      ok(`Endpoint OK: GET ${ep} → ${Array.isArray(data) ? data.length + ' items' : 'object'}`);
      passed++;
    } catch (e) {
      fail(`Endpoint FAILED: GET ${ep} — ${e.message}`);
      failed++;
    }
  }

  // ── 5. Final report ──────────────────────────────────────────
  hdr('══════════════════════════════════════════════════════');
  hdr(`📊 RESULTS:  ${C.green}${passed} passed${C.reset}${C.bold},  ${failed > 0 ? C.red : C.green}${failed} failed${C.reset}${C.bold}`);
  hdr('══════════════════════════════════════════════════════');

  if (failed === 0) {
    console.log(`\n${C.green}${C.bold}✅  ALL CHECKS PASSED — FlowGuard is working correctly!${C.reset}`);
    console.log(`${C.dim}   Dashboard: http://localhost:3800`);
    console.log(`   Session:   ${SESSION}${C.reset}\n`);
    process.exit(0);
  } else {
    console.log(`\n${C.red}${C.bold}❌  ${failed} CHECK(S) FAILED — see above for details.${C.reset}\n`);
    process.exit(1);
  }
}

main().catch(e => {
  fail(`Unexpected error: ${e.message}`);
  process.exit(1);
});
