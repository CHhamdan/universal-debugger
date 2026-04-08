/**
 * FlowGuard — Node.js / Server-Side Agent (CAP-NODE)
 * ====================================================
 * Monitors your Node.js process and sends all errors, warnings,
 * and unhandled exceptions to the FlowGuard hub.
 *
 * USAGE — add ONE line at the very top of your server entry:
 *   require('./flowguard-node')({ hub: 'http://localhost:3800', source: 'server' });
 *
 * Or via the served URL:
 *   require('http').get('http://localhost:3800/agent/flowguard-node.js', (r) => {
 *     let s = ''; r.on('data', d => s += d);
 *     r.on('end', () => eval(s));
 *   });
 *
 * What it captures:
 *   ✓ console.error / console.warn
 *   ✓ process.on('uncaughtException')
 *   ✓ process.on('unhandledRejection')
 *   ✓ process.on('warning')
 *   ✓ Periodic: memory / CPU usage (every 30s)
 *
 * Safe: all errors are swallowed inside the agent itself.
 * Does not interfere with your app if the hub is offline.
 */

'use strict';

const http  = require('http');
const https = require('https');
const os    = require('os');

module.exports = function initFlowGuardNode(opts = {}) {
  const HUB        = (opts.hub    || process.env.FLOWGUARD_HUB || 'http://localhost:3800').replace(/\/$/, '');
  const SOURCE      = opts.source || process.env.FLOWGUARD_SOURCE || 'node';
  const SESSION_ID  = opts.session || [`${SOURCE}`, process.pid, Date.now()].join('-');
  const DISABLED    = process.env.FLOWGUARD_DISABLED === '1';

  if (DISABLED) return;

  // ── Ingest helper ─────────────────────────────────────────
  const INGEST = HUB + '/ingest';
  const queue  = [];
  let flushing = false;

  function send(events) {
    if (!Array.isArray(events)) events = [events];
    events.forEach(e => {
      e.session_id = SESSION_ID;
      e.source     = SOURCE;
      e.timestamp  = e.timestamp || Date.now();
      e.context    = e.context || { route: '<server>', title: SOURCE };
      queue.push(e);
    });
    if (!flushing) flush();
  }

  function flush() {
    if (!queue.length) { flushing = false; return; }
    flushing = true;
    const batch = queue.splice(0, 20);
    const body  = JSON.stringify(batch);
    const url   = new URL(INGEST);
    const lib   = url.protocol === 'https:' ? https : http;

    const req = lib.request({
      hostname: url.hostname,
      port:     url.port || (url.protocol === 'https:' ? 443 : 80),
      path:     url.pathname,
      method:   'POST',
      headers: {
        'Content-Type':   'application/json',
        'Content-Length': Buffer.byteLength(body),
        'X-FG-Source':    SOURCE,
      },
    }, () => flush()); // flush next batch when done
    req.on('error', () => { flushing = false; }); // swallow, try again later
    req.write(body);
    req.end();
  }

  // ── Patch console ─────────────────────────────────────────
  const _error = console.error.bind(console);
  const _warn  = console.warn.bind(console);

  console.error = function (...args) {
    _error(...args);
    const msg = args.map(a => (a instanceof Error ? a.stack || a.message : String(a))).join(' ');
    send({ type: 'error', severity: 'error', message: '[console.error] ' + msg.slice(0, 500),
           tags: ['node', 'console'], data: { pid: process.pid } });
  };

  console.warn = function (...args) {
    _warn(...args);
    const msg = args.map(a => String(a)).join(' ');
    send({ type: 'error', severity: 'warn', message: '[console.warn] ' + msg.slice(0, 300),
           tags: ['node', 'console'], data: { pid: process.pid } });
  };

  // ── Global error hooks ────────────────────────────────────
  process.on('uncaughtException', (err) => {
    send({
      type: 'error', severity: 'critical',
      message: '[uncaughtException] ' + (err && err.message ? err.message : String(err)),
      stack:   err && err.stack ? err.stack.slice(0, 2000) : null,
      tags:    ['node', 'crash', 'uncaughtException'],
      data:    { pid: process.pid, name: err && err.name },
    });
  });

  process.on('unhandledRejection', (reason) => {
    const msg = reason instanceof Error ? reason.message : String(reason);
    const stk = reason instanceof Error ? reason.stack  : null;
    send({
      type: 'error', severity: 'error',
      message: '[unhandledRejection] ' + msg.slice(0, 400),
      stack:   stk ? stk.slice(0, 2000) : null,
      tags:    ['node', 'promise', 'unhandledRejection'],
      data:    { pid: process.pid },
    });
  });

  process.on('warning', (warning) => {
    send({
      type: 'error', severity: 'warn',
      message: '[Node Warning] ' + (warning.name || '') + ': ' + (warning.message || ''),
      tags:    ['node', 'warning'],
      data:    { code: warning.code, detail: warning.detail, pid: process.pid },
    });
  });

  // ── Periodic memory + CPU health ping ────────────────────
  function healthPing() {
    const mem = process.memoryUsage();
    const cpu = process.cpuUsage();
    send({
      type: 'memory', severity: 'debug',
      message: `Server: heap ${Math.round(mem.heapUsed / 1048576)}MB / ${Math.round(mem.heapTotal / 1048576)}MB RSS=${Math.round(mem.rss / 1048576)}MB`,
      tags: ['node', 'health'],
      data: {
        heap_used_mb:  Math.round(mem.heapUsed  / 1048576 * 10) / 10,
        heap_total_mb: Math.round(mem.heapTotal / 1048576 * 10) / 10,
        rss_mb:        Math.round(mem.rss       / 1048576 * 10) / 10,
        external_mb:   Math.round((mem.external || 0) / 1048576 * 10) / 10,
        cpu_user_ms:   Math.round(cpu.user   / 1000),
        cpu_system_ms: Math.round(cpu.system / 1000),
        pid:           process.pid,
        node_version:  process.version,
        platform:      os.platform(),
        hostname:      os.hostname(),
      },
    });
  }
  const healthTimer = setInterval(healthPing, 30_000);
  if (healthTimer.unref) healthTimer.unref(); // don't block exit

  // ── Startup announcement ──────────────────────────────────
  send({
    type: 'worker', severity: 'info',
    message: `FlowGuard Node agent connected — ${SOURCE} (pid ${process.pid}, Node ${process.version})`,
    tags: ['node', 'connect'],
    data: { pid: process.pid, cwd: process.cwd(), argv: process.argv.slice(1, 3) },
  });

  return { send, sessionId: SESSION_ID };
};
