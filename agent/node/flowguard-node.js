/**
 * FlowGuard Node.js Agent
 * Usage: require('./flowguard-node') at the top of your server entry point
 *        or: node -r ./flowguard-node server.js
 */
const http = require('http');
const https = require('https');
const os = require('os');

const HUB_URL = process.env.FLOWGUARD_HUB || 'http://localhost:3800';
const APP_ID  = process.env.FLOWGUARD_APP_ID || require('path').basename(process.cwd());
let sessionId = 'node-' + Math.random().toString(36).slice(2, 11) + '-' + Date.now();
let seq = 0;

// --- EVENT SENDER (HTTP POST — no external deps) ---
function sendEvent(partial) {
  const event = {
    fg_version: '1.0',
    session_id: sessionId,
    source: 'node',
    runtime: 'Node.js ' + process.version + ' ' + process.platform,
    app_id: APP_ID,
    timestamp: Date.now(),
    sequence: ++seq,
    type: partial.type || 'log',
    severity: partial.severity || 'info',
    message: partial.message || '',
    stack: partial.stack || null,
    context: {
      pid: process.pid,
      cwd: process.cwd(),
      uptime_s: process.uptime().toFixed(1),
    },
    data: partial.data || {},
    tags: partial.tags || [],
  };

  const body = JSON.stringify([event]);
  const isHttps = HUB_URL.startsWith('https');
  const lib = isHttps ? https : http;
  const urlObj = new URL(HUB_URL + '/ingest');

  const req = lib.request({
    hostname: urlObj.hostname,
    port: urlObj.port || (isHttps ? 443 : 80),
    path: urlObj.pathname,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
  });
  req.on('error', () => {}); // silently ignore if hub not running
  req.write(body);
  req.end();
}

// --- 1. UNCAUGHT EXCEPTION ---
process.on('uncaughtException', (err) => {
  sendEvent({ type: 'error', severity: 'critical', message: 'UncaughtException: ' + err.message, stack: err.stack, tags: ['crash', 'uncaught'] });
  setTimeout(() => process.exit(1), 500);
});

// --- 2. UNHANDLED REJECTION ---
process.on('unhandledRejection', (reason) => {
  const msg = reason instanceof Error ? reason.message : String(reason);
  const stack = reason instanceof Error ? reason.stack : null;
  sendEvent({ type: 'error', severity: 'error', message: 'UnhandledRejection: ' + msg, stack, tags: ['unhandled-promise'] });
});

// --- 3. CONSOLE OVERRIDE ---
const LEVELS = { log: 'debug', info: 'info', warn: 'warn', error: 'error' };
Object.keys(LEVELS).forEach((method) => {
  const orig = console[method].bind(console);
  console[method] = function (...args) {
    orig(...args);
    const msg = args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ');
    sendEvent({ type: 'console', severity: LEVELS[method], message: msg, data: { console_method: method }, tags: ['console'] });
  };
});

// --- 4. HTTP OUTGOING REQUEST INTERCEPTOR ---
function patchHttpModule(mod, proto) {
  const origRequest = mod.request.bind(mod);
  mod.request = function (options, callback) {
    const t0 = Date.now();
    const url = typeof options === 'string' ? options : ((options.protocol || 'http:') + '//' + (options.hostname || options.host || '') + (options.path || '/'));
    const req = origRequest(options, callback);
    req.on('response', (res) => {
      const status = res.statusCode;
      sendEvent({
        type: 'api', severity: status >= 400 ? (status >= 500 ? 'error' : 'warn') : 'info',
        message: (options.method || 'GET') + ' ' + url + ' → ' + status,
        data: { api_url: url, api_status: status, api_duration_ms: Date.now() - t0 },
        tags: ['network', 'outgoing-http'],
      });
    });
    req.on('error', (err) => {
      sendEvent({ type: 'api', severity: 'error', message: 'HTTP Request Error: ' + url + ' — ' + err.message, data: { api_url: url }, tags: ['network', 'api-error'] });
    });
    return req;
  };
}
patchHttpModule(http);
patchHttpModule(https);

// --- 5. MEMORY + CPU REPORTER (every 15s) ---
setInterval(() => {
  const mem = process.memoryUsage();
  const cpu = process.cpuUsage();
  sendEvent({
    type: 'memory', severity: 'debug',
    message: 'Node memory: rss=' + (mem.rss / 1048576).toFixed(1) + 'MB heap=' + (mem.heapUsed / 1048576).toFixed(1) + 'MB',
    data: { rss_mb: (mem.rss / 1048576).toFixed(1), heap_used_mb: (mem.heapUsed / 1048576).toFixed(1), heap_total_mb: (mem.heapTotal / 1048576).toFixed(1) },
    tags: ['memory', 'performance'],
  });
}, 15000);

// --- 6. EXPRESS MIDDLEWARE (auto-detected or manual) ---
function expressMiddleware(req, res, next) {
  const t0 = Date.now();
  const origEnd = res.end.bind(res);
  res.end = function (...args) {
    sendEvent({
      type: 'api', severity: res.statusCode >= 400 ? 'error' : 'info',
      message: req.method + ' ' + req.url + ' → ' + res.statusCode,
      data: { api_url: req.url, api_method: req.method, api_status: res.statusCode, api_duration_ms: Date.now() - t0 },
      tags: ['express', 'http-server'],
    });
    return origEnd(...args);
  };
  next();
}

// Connect signal
sendEvent({ type: 'connect', severity: 'info', message: 'FlowGuard Node agent connected — PID ' + process.pid, tags: ['connect'] });

module.exports = { sendEvent, expressMiddleware, sessionId };
console.info('[FlowGuard Node] Agent active — session:', sessionId);
