'use strict';
const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const EventStore = require('./event-store');
const TerminalPrinter = require('./terminal-printer');
const StackParser = require('./stack-parser');
const ThrottleEngine = require('./throttle-engine');
const SecurityScanner = require('./security-scanner');
const SessionCorrelator = require('./session-correlator');
const { computeDomHash, computeImageSimilarity } = require('./similarity-engine');
const ReportGenerator = require('./report-generator');
const AIEngine = require('./ai-engine');
const procManager = require('./process-manager');

// ── SELF-MONITORING: FlowGuard watches its own server errors ──────────────────
// This means hub crashes, unhandled rejections, and console.error calls
// from inside the server are captured as events in the dashboard.
// source='flowguard-hub' so they're easy to filter.
require('../agent/flowguard-node')({
  hub:     'http://localhost:3800',
  source:  'flowguard-hub',
  session: 'flowguard-hub-' + process.pid,
});

// procManager events are wired AFTER broadcastToDashboard is defined (see bottom of file).


const PORT_HUB = parseInt(process.env.FLOWGUARD_PORT || '3800');
const PORT_API = PORT_HUB + 1; // 3801 for REST
const DASHBOARD_DIR = path.join(__dirname, '..', 'dashboard');

const app = express();
app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use(express.static(DASHBOARD_DIR));

const store = new EventStore();
const printer = new TerminalPrinter();
const throttle = new ThrottleEngine();
const correlator = new SessionCorrelator();
const security = new SecurityScanner();

// ============================================================
//  HTTP SERVER + WEBSOCKET
//  Use noServer + manual upgrade routing so BOTH /agent and
//  /dashboard paths receive connections (ws lib only routes
//  upgrade events to the first server when using 'path' option)
// ============================================================
const server = http.createServer(app);
const wss   = new WebSocket.Server({ noServer: true });   // agents
const wsDash = new WebSocket.Server({ noServer: true });  // dashboard

server.on('upgrade', (req, socket, head) => {
  const url = req.url && req.url.split('?')[0];
  if (url === '/agent') {
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  } else if (url === '/dashboard') {
    wsDash.handleUpgrade(req, socket, head, (ws) => wsDash.emit('connection', ws, req));
  } else {
    socket.destroy();
  }
});

const dashboardClients = new Set();

wsDash.on('connection', (ws) => {
  dashboardClients.add(ws);
  ws.on('close', () => dashboardClients.delete(ws));

  // Handle Remote REPL commands from dashboard
  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw);
      if (msg.action === 'repl') {
        broadcastToAgents({ action: 'repl', code: msg.code, repl_id: msg.repl_id });
      } else if (msg.action === 'mock') {
        broadcastToAgents({ action: 'mock', rules: msg.rules });
      }
    } catch (e) {}
  });
});

function broadcastToDashboard(data) {
  const payload = JSON.stringify(data);
  dashboardClients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  });
}

// Track connected agents for REPL/mock commands
const agentSockets = new Set();

function broadcastToAgents(data) {
  const payload = JSON.stringify(data);
  agentSockets.forEach((sock) => {
    if (sock.readyState === WebSocket.OPEN) sock.send(payload);
  });
}

// ============================================================
//  AGENT EVENT PROCESSING
// ============================================================
function processEvents(events, source) {
  events.forEach((event) => {
    // Normalize source
    event.source = event.source || source || 'unknown';

    // Parse stack trace to unified format
    if (event.stack) {
      event.stack_parsed = StackParser.parse(event.stack, event.source);
    }

    // Security scan
    const leak = security.scan(event.message) || security.scan(JSON.stringify(event.data || {}));
    if (leak) {
      event.leak = leak;
      event.severity = event.severity === 'debug' ? 'warn' : event.severity;
    }

    // Deduplication / throttle
    if (throttle.isDuplicate(event)) return;

    // Session correlation
    correlator.track(event);

    // Store event
    store.save(event);

    // Print to terminal
    printer.print(event);

    // Broadcast to dashboard
    broadcastToDashboard({ type: 'event', event });

    // SRV-02: Webhook alert on error/critical severity
    if (event.severity === 'error' || event.severity === 'critical') {
      sendWebhookAlert(event).catch(() => {});
    }
  });
}

// ============================================================
//  WEBSOCKET — AGENT MESSAGES (batched events)
// ============================================================
wss.on('connection', (ws, req) => {
  agentSockets.add(ws);
  printer.info('Agent connected from ' + (req.socket.remoteAddress || 'unknown'));

  ws.on('message', (raw) => {
    try {
      const parsed = JSON.parse(raw);
      // Handle REPL results from agent → relay to dashboard
      if (!Array.isArray(parsed) && parsed.type === 'repl_result') {
        broadcastToDashboard({ type: 'repl_result', result: parsed.result, error: parsed.error, repl_id: parsed.repl_id });
        return;
      }
      const events = Array.isArray(parsed) ? parsed : [parsed];
      processEvents(events, 'web');
    } catch (e) {
      printer.warn('Malformed event from agent: ' + e.message);
    }
  });

  ws.on('close', () => {
    agentSockets.delete(ws);
    printer.info('Agent disconnected');
  });

  ws.on('error', (err) => {
    agentSockets.delete(ws);
  });
});

// ============================================================
//  REST — HTTP INGEST ENDPOINT (for Node.js / Python agents)
// ============================================================
app.post('/ingest', rateLimitIngest, (req, res) => {
  let events = req.body;
  if (!Array.isArray(events)) events = [events];
  processEvents(events, events[0] && events[0].source);
  res.json({ ok: true, count: events.length });
});

// ============================================================
//  SERVE AGENT SCRIPTS (inject via <script src="...">)
// ============================================================
const AGENT_DIR = path.join(__dirname, '..', 'agent');

// Main web agent — inject into any page to start tracking
app.get('/agent/flowguard-agent.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Access-Control-Allow-Origin', '*'); // allow cross-origin injection
  res.sendFile(path.join(AGENT_DIR, 'flowguard-agent.js'));
});

// React error boundary module (CAP-02)
app.get('/agent/flowguard-react.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.sendFile(path.join(AGENT_DIR, 'flowguard-react.js'));
});

// Node.js / server-side agent (CAP-NODE)
// Usage: require at the top of any Node server entry file
app.get('/agent/flowguard-node.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.sendFile(path.join(AGENT_DIR, 'flowguard-node.js'));
});

// Vite plugin — can be imported in vite.config.js from the hub URL
app.get('/agent/flowguard-vite-plugin.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.sendFile(path.join(AGENT_DIR, 'flowguard-vite-plugin.js'));
});

// Android WebView bridge + setup guide
app.get('/agent/flowguard-android.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.sendFile(path.join(AGENT_DIR, 'flowguard-android.js'));
});

// Frida script — download and run with: frida -U -n com.app -l flowguard-frida.js
app.get('/agent/flowguard-frida.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.sendFile(path.join(AGENT_DIR, 'flowguard-frida.js'));
});

// ── /inject — Bookmarklet injection page ──────────────────────────────────────
// Open this in any browser to inject FlowGuard into the current tab,
// or use the bookmarklet to inject into ANY page (including Vercel / staging).
const connectedApps = new Map(); // app origin → { lastSeen, sessionId, userAgent }

app.get('/inject', (req, res) => {
  // Full universal injection guide — Web, Android APK, Extension, Backend, React, Any language
  res.sendFile(path.join(DASHBOARD_DIR, 'inject.html'));
});

// Track connected app registrations (agents POST here on first connect)
app.post('/api/register-app', (req, res) => {
  const { name, url, source, session_id } = req.body || {};
  if (url || source) {
    connectedApps.set(source || url, {
      name: name || source || url,
      url, source, session_id,
      lastSeen: Date.now(),
      userAgent: req.headers['user-agent'] || '',
    });
  }
  res.json({ ok: true, hub: `http://localhost:${PORT_HUB}` });
});

// Connected apps status — used by the "Apps" panel in dashboard
app.get('/api/connected-apps', (req, res) => {
  const now = Date.now();
  const ALIVE_WINDOW = 2 * 60 * 1000; // 2 minutes = still "live"
  const apps = [...connectedApps.values()].map(a => ({
    ...a,
    alive: (now - a.lastSeen) < ALIVE_WINDOW,
    last_seen_ago_s: Math.round((now - a.lastSeen) / 1000),
  }));
  // Always include the hub itself as a connected app
  apps.unshift({
    name: 'FlowGuard Hub',
    source: 'flowguard-hub',
    url: `http://localhost:${PORT_HUB}`,
    alive: true, last_seen_ago_s: 0,
    note: 'Self-monitoring enabled',
  });
  res.json(apps);
});

// Config endpoint — shows what's enabled on this hub (useful for team onboarding)
app.get('/api/config', (req, res) => {
  res.json({
    hub_version: '1.0',
    port: PORT_HUB,
    auth_enabled: !!DASHBOARD_TOKEN,
    webhook_enabled: !!WEBHOOK_URL,
    ai_provider: process.env.FLOWGUARD_AI_PROVIDER || 'none',
    self_monitoring: true,
    agents: {
      web:    `<script src="http://localhost:${PORT_HUB}/agent/flowguard-agent.js"></script>`,
      react:  `import { FlowGuardBoundary } from 'http://localhost:${PORT_HUB}/agent/flowguard-react.js'`,
      node:   `require('./flowguard-node')({ hub: 'http://localhost:${PORT_HUB}', source: 'my-server' })`,
      inject: `http://localhost:${PORT_HUB}/inject`,
    },
    docs: {
      ingest:        `POST http://localhost:${PORT_HUB}/ingest`,
      sessions:      `GET  http://localhost:${PORT_HUB}/api/sessions`,
      har:           `GET  http://localhost:${PORT_HUB}/api/sessions/:id/har`,
      test:          `GET  http://localhost:${PORT_HUB}/api/sessions/:id/playwright-test`,
      diff:          `GET  http://localhost:${PORT_HUB}/api/diff?s1=<session1>&s2=<session2>&file=<screen.png>`,
      connected_apps:`GET  http://localhost:${PORT_HUB}/api/connected-apps`,
      inject_page:   `http://localhost:${PORT_HUB}/inject`,
    },
  });
});

// ============================================================
//  REST — API ENDPOINTS FOR DASHBOARD
// ============================================================

// ── /api/agent-brief ─────────────────────────────────────────────────────────
// DESIGNED FOR AI CODING AGENTS (Antigravity, Cursor, Copilot, etc.)
// Returns a complete structured summary of all current errors, connected apps,
// and sessions — everything an agent needs to start debugging without
// being told manually what's wrong.
//
// AI agents: call this endpoint FIRST before any debugging task.
// Example: GET http://localhost:3800/api/agent-brief
// ─────────────────────────────────────────────────────────────────────────────
app.get('/api/agent-brief', (req, res) => {
  const now    = Date.now();
  const WINDOW = 30 * 60 * 1000; // 30 minutes
  const sessions = store.listSessions();

  // Gather all recent critical/error events across every session
  const criticalEvents = [];
  const warnEvents     = [];
  const sessionSummaries = [];

  sessions.forEach(s => {
    const events = store.getEvents(s.session_id, { limit: 200 });
    const recent  = events.filter(e => (now - (e.timestamp || 0)) < WINDOW);
    const errors  = recent.filter(e => e.severity === 'critical' || e.severity === 'error');
    const warns   = recent.filter(e => e.severity === 'warn');

    errors.slice(0, 10).forEach(e => criticalEvents.push({ ...e, session_id: s.session_id }));
    warns.slice(0, 5).forEach(e => warnEvents.push({ ...e, session_id: s.session_id }));

    sessionSummaries.push({
      session_id:    s.session_id,
      event_count:   s.event_count || events.length,
      error_count:   errors.length,
      warn_count:    warns.length,
      last_event_ago_s: s.last_event ? Math.round((now - s.last_event) / 1000) : null,
      source:        s.source || 'web',
    });
  });

  // Sort by severity then recency
  criticalEvents.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  warnEvents.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

  // Connected apps with alive status
  const ALIVE_WINDOW = 2 * 60 * 1000;
  const apps = [
    { name: 'FlowGuard Hub', source: 'flowguard-hub', url: `http://localhost:${PORT_HUB}`, alive: true, note: 'Self-monitored' },
    ...[...connectedApps.values()].map(a => ({
      ...a,
      alive: (now - a.lastSeen) < ALIVE_WINDOW,
      last_seen_ago_s: Math.round((now - a.lastSeen) / 1000),
    })),
  ];

  // Build agent-readable action items
  const actionItems = criticalEvents.slice(0, 5).map((e, i) => ({
    priority: i + 1,
    action:   `Fix ${e.severity} in session "${e.session_id}"`,
    error:    (e.message || '').slice(0, 200),
    stack:    e.stack ? e.stack.slice(0, 500) : null,
    source:   e.source || 'web',
    session:  e.session_id,
    how_to_get_more: `GET http://localhost:${PORT_HUB}/api/sessions/${encodeURIComponent(e.session_id)}/errors/grouped`,
  }));

  res.json({
    // Meta — agent reads this to understand the system
    _agent_note: 'This endpoint is designed for AI coding agents. Read action_items first.',
    hub:         `http://localhost:${PORT_HUB}`,
    dashboard:   `http://localhost:${PORT_HUB}`,
    inject_guide:`http://localhost:${PORT_HUB}/inject`,
    generated_at: new Date().toISOString(),
    window_minutes: 30,

    // STATUS
    status: {
      hub_alive:        true,
      total_sessions:   sessions.length,
      active_errors:    criticalEvents.length,
      active_warnings:  warnEvents.length,
      connected_apps:   apps.filter(a => a.alive).length,
      health:           criticalEvents.length === 0 ? 'GREEN' : criticalEvents.length < 5 ? 'YELLOW' : 'RED',
    },

    // TOP-PRIORITY ACTION ITEMS — read these first
    action_items: actionItems,

    // CONNECTED APPS
    connected_apps: apps,

    // SESSION SUMMARIES
    sessions: sessionSummaries,

    // TOP ERRORS (last 30min, all sessions)
    top_errors: criticalEvents.slice(0, 20).map(e => ({
      session_id: e.session_id,
      severity:   e.severity,
      message:    (e.message || '').slice(0, 300),
      stack:      e.stack ? e.stack.slice(0, 800) : null,
      source:     e.source || 'web',
      type:       e.type,
      timestamp:  e.timestamp,
      ago_s:      Math.round((now - (e.timestamp || now)) / 1000),
      tags:       e.tags || [],
    })),

    // TOP WARNINGS
    top_warnings: warnEvents.slice(0, 10).map(e => ({
      session_id: e.session_id,
      message:    (e.message || '').slice(0, 200),
      source:     e.source || 'web',
      ago_s:      Math.round((now - (e.timestamp || now)) / 1000),
    })),

    // HOW TO GET MORE DETAIL
    more_endpoints: {
      all_sessions:    `GET http://localhost:${PORT_HUB}/api/sessions`,
      errors_grouped:  `GET http://localhost:${PORT_HUB}/api/sessions/:id/errors/grouped`,
      events_for_session: `GET http://localhost:${PORT_HUB}/api/sessions/:id/events`,
      connected_apps:  `GET http://localhost:${PORT_HUB}/api/connected-apps`,
      visual_diff:     `GET http://localhost:${PORT_HUB}/api/diff?s1=<s1>&s2=<s2>&file=<file>`,
    },
  });
});

// All sessions
app.get('/api/sessions', (req, res) => {
  res.json(store.listSessions());
});

// Events for a session
app.get('/api/sessions/:id/events', (req, res) => {
  const { type, severity, limit } = req.query;
  res.json(store.getEvents(req.params.id, { type, severity, limit: parseInt(limit) || 500 }));
});

// Recent events across all sessions
app.get('/api/events', (req, res) => {
  const { type, severity, limit, source } = req.query;
  res.json(store.getRecentEvents({ type, severity, limit: parseInt(limit) || 200, source }));
});

// Flow graph for a session
app.get('/api/sessions/:id/flow', (req, res) => {
  const flowPath = path.join(__dirname, '..', 'data', 'flows', req.params.id + '.json');
  if (fs.existsSync(flowPath)) {
    res.json(JSON.parse(fs.readFileSync(flowPath, 'utf8')));
  } else {
    res.json({ nodes: [], edges: [] });
  }
});

// Generate HTML report
app.get('/api/report/:id', async (req, res) => {
  try {
    const html = await ReportGenerator.generate(req.params.id, store);
    res.setHeader('Content-Type', 'text/html');
    res.send(html);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Session export (JSON download)
app.get('/api/sessions/:id/export', (req, res) => {
  const events = store.getEvents(req.params.id, {});
  res.setHeader('Content-Disposition', `attachment; filename=flowguard-${req.params.id}.json`);
  res.json({ session_id: req.params.id, exported_at: new Date().toISOString(), events });
});

// ── FLOW-01: HAR Export — convert API events to HTTP Archive format ──────────
app.get('/api/sessions/:id/har', (req, res) => {
  const events = store.getEvents(req.params.id, { type: 'api' });
  const session = store.listSessions().find(s => s.session_id === req.params.id);
  const startTs = session ? session.first_seen : (events[0] ? events[0].timestamp : Date.now());

  const entries = events
    .filter(e => e.data && e.data.api_url)
    .map(e => {
      const d = e.data;
      const dur = d.api_duration_ms || 0;
      const status = d.api_status || 200;
      const method = d.api_method || 'GET';
      const url = d.api_url || '';
      let parsedUrl = { hostname: '', pathname: url, port: '' };
      try { const u = new URL(url); parsedUrl = u; } catch (_) {}
      return {
        startedDateTime: new Date(e.timestamp).toISOString(),
        time: dur,
        request: {
          method,
          url,
          httpVersion: 'HTTP/1.1',
          cookies: [],
          headers: [{ name: 'User-Agent', value: e.runtime || 'FlowGuard' }],
          queryString: [],
          headersSize: -1,
          bodySize: -1,
        },
        response: {
          status,
          statusText: status >= 400 ? 'Error' : 'OK',
          httpVersion: 'HTTP/1.1',
          cookies: [],
          headers: [],
          content: { size: 0, mimeType: 'application/json' },
          redirectURL: '',
          headersSize: -1,
          bodySize: -1,
        },
        cache: {},
        timings: { send: 0, wait: Math.round(dur * 0.8), receive: Math.round(dur * 0.2) },
        serverIPAddress: parsedUrl.hostname || '',
        _source: e.source || 'web',
        _tags: e.tags || [],
      };
    });

  const har = {
    log: {
      version: '1.2',
      creator: { name: 'FlowGuard', version: '1.0', comment: 'Generated by FlowGuard Auto Debug Agent' },
      pages: [{
        startedDateTime: new Date(startTs).toISOString(),
        id: req.params.id,
        title: req.params.id,
        pageTimings: {},
      }],
      entries,
    },
  };

  res.setHeader('Content-Disposition', `attachment; filename=flowguard-${req.params.id}.har`);
  res.setHeader('Content-Type', 'application/json');
  res.json(har);
});

// ── FLOW-08: Error Grouping — group errors by fingerprint ─────────────────────
app.get('/api/sessions/:id/errors/grouped', (req, res) => {
  const events = store.getEvents(req.params.id, {});
  const errors = events.filter(e => e.severity === 'error' || e.severity === 'critical' || e.severity === 'warn');

  const groups = {};
  errors.forEach(e => {
    // Fingerprint: type + first line of message + first stack frame
    const stackKey = e.stack_parsed
      ? e.stack_parsed.split('\n').filter(l => l.includes('↳'))[0] || ''
      : (e.stack ? e.stack.split('\n')[1] || '' : '');
    const fingerprint = [e.type, (e.message || '').slice(0, 80), stackKey.slice(0, 60)].join('|');

    if (!groups[fingerprint]) {
      groups[fingerprint] = {
        fingerprint,
        type: e.type,
        severity: e.severity,
        message: e.message,
        stack: e.stack_parsed || e.stack,
        source: e.source,
        count: 0,
        first_seen: e.timestamp,
        last_seen: e.timestamp,
        sessions: new Set(),
        examples: [],
      };
    }
    const g = groups[fingerprint];
    g.count++;
    g.last_seen = Math.max(g.last_seen, e.timestamp);
    g.sessions.add(e.session_id);
    if (g.examples.length < 3) g.examples.push({ timestamp: e.timestamp, session_id: e.session_id });
  });

  const result = Object.values(groups)
    .map(g => ({ ...g, sessions: Array.from(g.sessions) }))
    .sort((a, b) => b.count - a.count);

  res.json(result);
});

// ── FLOW-03: Auto Playwright Test Generator ───────────────────────────────────
app.get('/api/sessions/:id/playwright-test', (req, res) => {
  const events = store.getEvents(req.params.id, {});
  const session = store.listSessions().find(s => s.session_id === req.params.id);
  const lines = [];
  const testName = req.params.id.replace(/[^a-zA-Z0-9-]/g, '-').slice(0, 40);

  lines.push(`// FlowGuard Auto-Generated Playwright Test`);
  lines.push(`// Session: ${req.params.id}`);
  lines.push(`// Generated: ${new Date().toISOString()}`);
  lines.push(`// ⚠  Review selectors before running — auto-generated from live recording`);
  lines.push('');
  lines.push(`import { test, expect } from '@playwright/test';`);
  lines.push('');
  lines.push(`test('${testName}', async ({ page }) => {`);

  const steps = [];
  const seenRoutes = new Set();
  const apiIntercepts = [];

  events.forEach(e => {
    // Route navigation steps
    if (e.type === 'route' && e.context && e.context.url) {
      const url = e.context.url;
      if (!seenRoutes.has(url)) {
        seenRoutes.add(url);
        if (seenRoutes.size === 1) {
          steps.push(`  // Navigate to starting URL`);
          steps.push(`  await page.goto('${url}');`);
          steps.push(`  await expect(page).toHaveURL(/${escapeRegex(getPathname(url))}/);`);
        } else {
          steps.push(`  // Route change detected`);
          steps.push(`  await expect(page).toHaveURL(/${escapeRegex(getPathname(url))}/);`);
        }
      }
    }

    // Click interactions
    if ((e.type === 'click' || e.type === 'dead_click') && e.data) {
      const d = e.data;
      const label = (d.label || '').trim().slice(0, 40);
      const tid = d.testid || d['data-testid'] || null;
      const ariaLabel = d.aria_label || null;
      const selector = tid
        ? `[data-testid="${tid}"]`
        : ariaLabel
          ? `[aria-label="${ariaLabel}"]`
          : label
            ? `text=${label}`
            : `/* unknown selector — path: ${(d.path || '').slice(0, 60)} */`;

      if (e.type === 'dead_click') {
        steps.push(`  // ⚠ Dead click — element may not be interactive`);
        steps.push(`  // await page.click('${selector}');`);
      } else {
        steps.push(`  await page.click('${selector}');`);
      }
    }

    // Form submissions
    if (e.type === 'click' && e.data && e.data.form_action) {
      steps.push(`  // Form submit: ${e.data.form_action}`);
      steps.push(`  await page.waitForNavigation({ waitUntil: 'networkidle' }).catch(() => {});`);
    }

    // Intercept 4xx/5xx API calls
    if (e.type === 'api' && e.data && e.data.api_status >= 400 && e.data.api_url) {
      const url = e.data.api_url;
      if (!apiIntercepts.includes(url)) {
        apiIntercepts.push(url);
      }
    }
  });

  // Emit intercepts first (before navigation)
  if (apiIntercepts.length) {
    lines.push(`  // Intercept known error routes`);
    apiIntercepts.slice(0, 5).forEach(url => {
      lines.push(`  await page.route('${url}', route => route.fulfill({ status: 200, body: '{}' }));`);
    });
    lines.push('');
  }

  lines.push(...steps);

  // Final assertion block
  lines.push('');
  lines.push(`  // Final state assertions`);
  lines.push(`  await expect(page.locator('body')).toBeVisible();`);
  lines.push(`  // TODO: add specific element assertions here`);
  lines.push(`});`);

  const code = lines.join('\n');
  res.setHeader('Content-Disposition', `attachment; filename=flowguard-${testName}.spec.js`);
  res.setHeader('Content-Type', 'text/javascript');
  res.send(code);
});

function getPathname(url) {
  try { return new URL(url).pathname; } catch (_) { return url; }
}
function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ── FLOW-07: DOM Snapshot Store ───────────────────────────────────────────────
const DOM_SNAP_DIR = path.join(__dirname, '..', 'data', 'snapshots');
if (!fs.existsSync(DOM_SNAP_DIR)) fs.mkdirSync(DOM_SNAP_DIR, { recursive: true });

// Store a DOM snapshot (POST from agent via ingest route or direct)
app.post('/api/sessions/:id/snapshot', (req, res) => {
  const { route, html, timestamp } = req.body;
  if (!html) return res.status(400).json({ error: 'html required' });
  const sid = req.params.id;
  const snapFile = path.join(DOM_SNAP_DIR, `${sid}.jsonl`);
  const record = JSON.stringify({
    session_id: sid,
    route: route || '/',
    timestamp: timestamp || Date.now(),
    html_length: html.length,
    // Store first 50KB only to keep disk usage sane
    html: html.slice(0, 51200),
  }) + '\n';
  fs.appendFile(snapFile, record, () => {});
  res.json({ ok: true });
});

// List DOM snapshots for a session
app.get('/api/sessions/:id/snapshots', (req, res) => {
  const snapFile = path.join(DOM_SNAP_DIR, `${req.params.id}.jsonl`);
  if (!fs.existsSync(snapFile)) return res.json([]);
  try {
    const snaps = fs.readFileSync(snapFile, 'utf8')
      .split('\n').filter(Boolean)
      .map(l => { try { return JSON.parse(l); } catch (_) { return null; } })
      .filter(Boolean)
      .map(({ html, ...meta }) => meta); // strip html from list response
    res.json(snaps);
  } catch (_) { res.json([]); }
});

// Get a single DOM snapshot (with HTML)
app.get('/api/sessions/:id/snapshots/:ts', (req, res) => {
  const snapFile = path.join(DOM_SNAP_DIR, `${req.params.id}.jsonl`);
  if (!fs.existsSync(snapFile)) return res.status(404).json({ error: 'not found' });
  try {
    const ts = parseInt(req.params.ts);
    const snap = fs.readFileSync(snapFile, 'utf8')
      .split('\n').filter(Boolean)
      .map(l => { try { return JSON.parse(l); } catch (_) { return null; } })
      .filter(Boolean)
      .find(s => s.timestamp === ts);
    if (!snap) return res.status(404).json({ error: 'snapshot not found' });
    res.json(snap);
  } catch (_) { res.status(500).json({ error: 'read error' }); }
});

// REPL execute — forward to connected agent
app.post('/api/repl', (req, res) => {
  const { code, session_id } = req.body;
  const repl_id = Date.now().toString(36);
  broadcastToAgents({ action: 'repl', code, repl_id });
  res.json({ ok: true, repl_id });
});

// Network mock rules — push to agent
app.post('/api/mock', (req, res) => {
  const { rules } = req.body;
  broadcastToAgents({ action: 'mock', rules });
  res.json({ ok: true, rules_count: rules.length });
});

// AI Fix Suggestion — analyze error and return suggested fix
app.post('/api/ai-fix', async (req, res) => {
  const { event } = req.body;
  if (!event) return res.status(400).json({ error: 'No event provided' });
  try {
    const fix = await AIEngine.suggestFix(event);
    if (fix) {
      // Also emit as a special event to terminal
      processEvents([{
        type: 'ai_fix', severity: 'info',
        message: '🤖 AI Fix for: ' + (event.message || '').slice(0, 80),
        data: { fix, original_message: event.message },
        session_id: event.session_id || 'ai',
        source: 'ai', tags: ['ai-fix'],
        timestamp: Date.now(), sequence: 0, fg_version: '1.0',
        context: event.context || {},
      }], 'ai');
    }
    res.json({ fix: fix || 'AI provider not configured. Set FLOWGUARD_AI_PROVIDER in .env (ollama | openai | gemini)' });
  } catch (e) {
    res.status(500).json({ fix: 'AI error: ' + e.message });
  }
});

// Serve the web agent file directly
app.get('/agent/flowguard-agent.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript');
  res.sendFile(path.join(__dirname, '..', 'agent', 'flowguard-agent.js'));
});

// ── PROCESS RUNNER ──────────────────────────────────────────
// POST /api/run { cmd, cwd } → starts process, streams output via WS
app.post('/api/run', (req, res) => {
  const { cmd, cwd } = req.body;
  if (!cmd) return res.status(400).json({ error: 'cmd is required' });
  const safeCwd = cwd || path.join(__dirname, '..');
  const id = procManager.run(cmd, safeCwd);
  res.json({ ok: true, id, cmd, cwd: safeCwd });
});

// DELETE /api/run/:id → kill process
app.delete('/api/run/:id', (req, res) => {
  const ok = procManager.kill(req.params.id);
  res.json({ ok });
});

// GET /api/processes → list all processes
app.get('/api/processes', (req, res) => {
  res.json(procManager.list());
});

// Screenshots list
app.get('/api/screenshots', (req, res) => {
  const dir = path.join(__dirname, '..', 'data', 'screenshots');
  if (!fs.existsSync(dir)) return res.json([]);
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.png'));
  res.json(files.map(f => ({ name: f, url: '/screenshots/' + f })));
});
app.use('/screenshots', express.static(path.join(__dirname, '..', 'data', 'screenshots')));

// Stats summary
app.get('/api/stats', (req, res) => {
  const sessions = store.listSessions();
  const recent = store.getRecentEvents({ limit: 1000 });
  const errorCount = recent.filter(e => e.severity === 'error' || e.severity === 'critical').length;
  const warnCount  = recent.filter(e => e.severity === 'warn').length;
  res.json({
    total_sessions: sessions.length,
    active_agents: agentSockets.size,
    dashboard_clients: dashboardClients.size,
    recent_errors: errorCount,
    recent_warnings: warnCount,
    recent_events: recent.length,
  });
});

// Serve dashboard index for root
app.get('/', (req, res) => {
  res.sendFile(path.join(DASHBOARD_DIR, 'index.html'));
});

// ── FLOW-06: Visual Regression Diff ──────────────────────────────────────────
// Compare two screenshots from different explorer sessions pixel-by-pixel.
// Returns a base64-encoded PNG showing changed pixels in red.
const SCREENSHOTS_DIR = path.join(__dirname, '..', 'data', 'screenshots');
const DIFFS_DIR       = path.join(__dirname, '..', 'data', 'diffs');

app.get('/api/diff', async (req, res) => {
  const { s1, s2, file } = req.query;
  if (!s1 || !s2 || !file) {
    return res.status(400).json({ error: 'Require query params: s1, s2, file' });
  }

  const { PNG } = (() => { try { return require('pngjs'); } catch (_) { return {}; } })();
  const pixelmatch = (() => { try { return require('pixelmatch'); } catch (_) { return null; } })();

  if (!PNG || !pixelmatch) {
    return res.status(501).json({ error: 'pixelmatch/pngjs not installed. Run: npm install pixelmatch pngjs' });
  }

  const path1 = path.join(SCREENSHOTS_DIR, s1, file);
  const path2 = path.join(SCREENSHOTS_DIR, s2, file);

  if (!fs.existsSync(path1) || !fs.existsSync(path2)) {
    return res.status(404).json({ error: 'One or both screenshots not found', path1, path2 });
  }

  try {
    const img1 = PNG.sync.read(fs.readFileSync(path1));
    const img2 = PNG.sync.read(fs.readFileSync(path2));

    const width  = Math.max(img1.width,  img2.width);
    const height = Math.max(img1.height, img2.height);

    // Re-pad smaller image to same dimensions if needed
    function padImage(img) {
      if (img.width === width && img.height === height) return img;
      const out = new PNG({ width, height });
      PNG.bitblt(img, out, 0, 0, img.width, img.height, 0, 0);
      return out;
    }
    const a = padImage(img1), b = padImage(img2);

    const diffPNG = new PNG({ width, height });
    const diffPixels = pixelmatch(a.data, b.data, diffPNG.data, width, height, {
      threshold: 0.1,
      includeAA: false,
      diffColor: [255, 50, 50],  // red diff
    });

    const totalPixels = width * height;
    const changedPct  = Math.round((diffPixels / totalPixels) * 100 * 10) / 10;

    // Save diff image to disk
    fs.mkdirSync(DIFFS_DIR, { recursive: true });
    const diffFile = path.join(DIFFS_DIR, `${s1}_vs_${s2}_${file}`);
    fs.writeFileSync(diffFile, PNG.sync.write(diffPNG));

    const base64 = fs.readFileSync(diffFile).toString('base64');
    res.json({
      changed_pixels: diffPixels,
      total_pixels:   totalPixels,
      changed_pct:    changedPct,
      width, height,
      session_a: s1, session_b: s2, file,
      diff_image: 'data:image/png;base64,' + base64,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// List screenshot files for a session (needed by diff tool)
app.get('/api/sessions/:id/screenshot-files', (req, res) => {
  const dir = path.join(SCREENSHOTS_DIR, req.params.id);
  if (!fs.existsSync(dir)) return res.json([]);
  try {
    const files = fs.readdirSync(dir).filter(f => f.endsWith('.png'));
    res.json(files);
  } catch (_) { res.json([]); }
});

// ── SRV-02: Webhook Alerts ────────────────────────────────────────────────────
// Set FLOWGUARD_WEBHOOK_URL=https://hooks.slack.com/... or a Discord webhook.
// A POST with JSON body is sent whenever a critical/error-severity event arrives.
const WEBHOOK_URL = process.env.FLOWGUARD_WEBHOOK_URL || null;
const webhookSent = new Map();  // dedupe: same message only once per 60s

async function sendWebhookAlert(event) {
  if (!WEBHOOK_URL) return;
  const key = (event.message || '').slice(0, 80);
  const lastSent = webhookSent.get(key) || 0;
  if (Date.now() - lastSent < 60_000) return;
  webhookSent.set(key, Date.now());

  const body = JSON.stringify({
    text: `🚨 *FlowGuard Alert* — ${event.severity?.toUpperCase() || 'ERROR'}\n` +
          `*${(event.message || '').slice(0, 200)}*\n` +
          `Route: ${event.context?.route || '?'} | Session: ${event.session_id || '?'}\n` +
          `Time: ${new Date(event.timestamp || Date.now()).toISOString()}`,
    // Discord compat
    content: `🚨 FlowGuard ${event.severity?.toUpperCase()}: ${(event.message || '').slice(0, 150)}`,
  });

  http.request(WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
  }, () => {}).on('error', () => {}).end(body);
}

// ── SRV-03: Rate Limiting on /ingest ─────────────────────────────────────────
// Prevents accidental event floods (e.g. a buggy agent firing 500 events/s).
// Limit: 300 requests per 10 seconds per IP.
const ingestRateMap = new Map();
function rateLimitIngest(req, res, next) {
  const ip = req.ip || req.connection.remoteAddress || 'unknown';
  const now = Date.now();
  const window = 10_000; // 10 second window
  const limit  = 300;

  if (!ingestRateMap.has(ip)) {
    ingestRateMap.set(ip, { count: 1, start: now });
    return next();
  }
  const entry = ingestRateMap.get(ip);
  if (now - entry.start > window) {
    entry.count = 1; entry.start = now;
    return next();
  }
  entry.count++;
  if (entry.count > limit) {
    res.status(429).json({
      error: 'Rate limit exceeded',
      detail: `Max ${limit} ingest requests per ${window / 1000}s. Slow down your agent event emission.`,
      retry_after_ms: window - (now - entry.start),
    });
    return;
  }
  next();
}

// ── SRV-04: Dashboard Auth Token ─────────────────────────────────────────────
// Set FLOWGUARD_TOKEN=mysecrettoken to require auth before accessing the dashboard.
// Pass ?token=<value> in the URL, or Authorization: Bearer <value> header.
const DASHBOARD_TOKEN = process.env.FLOWGUARD_TOKEN || null;

function authMiddleware(req, res, next) {
  if (!DASHBOARD_TOKEN) return next(); // no auth configured
  const headerToken = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const queryToken  = req.query.token || '';
  if (headerToken === DASHBOARD_TOKEN || queryToken === DASHBOARD_TOKEN) return next();
  // For browser requests to the dashboard root, serve a simple login page
  if (req.headers.accept && req.headers.accept.includes('text/html')) {
    res.status(401).send(`<!DOCTYPE html><html><head><title>FlowGuard — Login</title>
<style>body{background:#0d1117;color:#c9d1d9;font-family:monospace;display:flex;align-items:center;justify-content:center;height:100vh;margin:0}
.box{background:#161b22;border:1px solid #30363d;border-radius:8px;padding:32px;min-width:320px;text-align:center}
h2{color:#58a6ff;margin-bottom:16px}input{width:100%;padding:8px;background:#0d1117;border:1px solid #30363d;color:#c9d1d9;border-radius:4px;margin-bottom:12px;box-sizing:border-box}
button{width:100%;padding:8px;background:#1f6feb;border:none;color:#fff;border-radius:4px;cursor:pointer}
button:hover{background:#388bfd}small{color:#6e7681;display:block;margin-top:12px}</style></head><body>
<div class="box"><h2>🔒 FlowGuard</h2><p>Enter your access token to continue.</p>
<form onsubmit="event.preventDefault();window.location.href='/?token='+document.getElementById('t').value">
<input id="t" type="password" placeholder="Access token" autofocus>
<button type="submit">Access Dashboard</button></form>
<small>Set FLOWGUARD_TOKEN= env var to disable auth</small></div></body></html>`);
    return;
  }
  res.status(401).json({ error: 'Unauthorized. Pass ?token=<FLOWGUARD_TOKEN> or Authorization: Bearer <token>' });
}

// Apply auth to dashboard HTML and all API routes
app.use('/api', authMiddleware);

// ============================================================
//  START
// ============================================================
// Ensure data dirs exist
['data/events', 'data/screenshots', 'data/flows', 'data/reports', 'data/snapshots', 'data/diffs'].forEach(d => {
  fs.mkdirSync(path.join(__dirname, '..', d), { recursive: true });
});

// ── Wire process manager → dashboard (defined here so broadcastToDashboard is in scope)
procManager.on('start', ({ id, cmd, cwd }) => {
  broadcastToDashboard({ type: 'proc_start', id, cmd, cwd, ts: Date.now() });
});
procManager.on('output', ({ id, stream, line, ts }) => {
  if (!line) return;
  broadcastToDashboard({ type: 'proc_output', id, stream, line, ts });
});
procManager.on('exit', ({ id, code, signal, durationMs }) => {
  broadcastToDashboard({ type: 'proc_exit', id, code, signal, durationMs, ts: Date.now() });
});
procManager.on('error_detected', async (detected) => {
  broadcastToDashboard({ type: 'proc_error', ...detected, ts: Date.now() });
  try {
    const syntheticEvent = {
      type: 'error', severity: 'error',
      message: detected.message, stack: detected.stack, source: 'terminal',
      data: { cmd: detected.cmd, error_type: detected.error_type },
      context: { route: '<terminal>', title: detected.cmd },
      session_id: detected.proc_id, timestamp: Date.now(),
    };
    const fix = await AIEngine.suggestFix(syntheticEvent);
    if (fix) {
      broadcastToDashboard({ type: 'proc_ai_fix', proc_id: detected.proc_id, message: detected.message, fix, ts: Date.now() });
    }
  } catch (e) {}
});

server.listen(PORT_HUB, () => {
  printer.banner(PORT_HUB);
});

module.exports = { app, server, processEvents, broadcastToDashboard };
