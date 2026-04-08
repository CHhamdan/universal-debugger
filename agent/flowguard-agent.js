/**
 * FlowGuard Universal Web Agent v1.0
 * Inject into ANY web app via: <script src="flowguard-agent.js"></script>
 * Then run the FlowGuard server: node server/index.js
 *
 * Captures: errors, console, fetch/XHR, clicks, DOM mutations,
 * routes, performance, memory, storage, assets, rage clicks,
 * dead clicks, WebSocket frames, shadow DOM, workers, service workers,
 * and security leaks — all streamed live to your terminal & dashboard.
 */
(function FlowGuard() {
  'use strict';

  // ===========================================================
  //  CONFIG — change hub URL if running server on different port
  // ===========================================================
  const CONFIG = {
    hubUrl: (window.__FLOWGUARD_HUB__ || window.FLOWGUARD_HUB || 'ws://localhost:3800')
              .replace(/^http:/, 'ws:').replace(/^https:/, 'wss:'),
    appId: (window.__FLOWGUARD_SOURCE__ || window.FLOWGUARD_APP_ID || document.title || 'unknown-app'),
    batchInterval: 60,       // ms — group events before sending
    maxBatchSize: 25,         // max events per batch
    deadClickDelay: 350,      // ms — if DOM unchanged after click, flag as dead
    rageClickWindow: 900,     // ms — window for rage click detection
    rageClickCount: 3,        // clicks to trigger rage alert
    similarApiWindow: 5000,   // ms — deduplicate same API error
    maxPayloadLength: 800,    // truncate long strings
    enabled: true,
  };

  // Disable in production unless overridden
  if (
    typeof process !== 'undefined' &&
    process.env &&
    process.env.NODE_ENV === 'production' &&
    !window.FLOWGUARD_FORCE
  ) {
    CONFIG.enabled = false;
  }

  if (!CONFIG.enabled) return;

  // ===========================================================
  //  UTILS
  // ===========================================================
  let _seq = 0;
  const sessionId = window.__FLOWGUARD_SESSION__ || ('fg-' + Math.random().toString(36).slice(2, 11) + '-' + Date.now());

  function uid() { return ++_seq; }

  function now() { return Date.now(); }

  function trunc(v, max) {
    if (v === null || v === undefined) return null;
    const s = typeof v === 'string' ? v : JSON.stringify(v);
    return s && s.length > max ? s.slice(0, max) + '…' : s;
  }

  function domPath(el) {
    if (!el || !el.tagName) return '';
    const path = [];
    let current = el;
    while (current && current !== document.body && path.length < 5) {
      let selector = current.tagName.toLowerCase();
      if (current.id) selector += '#' + current.id;
      else if (current.className && typeof current.className === 'string') {
        selector += '.' + current.className.trim().split(/\s+/).slice(0, 2).join('.');
      }
      path.unshift(selector);
      current = current.parentElement;
    }
    return path.join(' > ');
  }

  function getRoute() {
    return window.location.pathname + window.location.search + window.location.hash;
  }

  function getRuntime() {
    return navigator.userAgent.slice(0, 80);
  }

  // ===========================================================
  //  SECURITY LEAK HUNTER
  // ===========================================================
  const LEAK_PATTERNS = [
    { name: 'AWS Access Key',  re: /\bAKIA[0-9A-Z]{16}\b/ },
    { name: 'AWS Secret Key',  re: /(?:aws_secret|SecretAccessKey)[=:"\\s]+([A-Za-z0-9+/]{40})/ },
    { name: 'Private Key',     re: /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
    { name: 'Bearer Token',    re: /Authorization:\s*Bearer\s+[A-Za-z0-9\-._~+/]{20,}=*/i },
    { name: 'Supabase Key',    re: /(?:supabaseKey|SUPABASE_KEY|service_role)[=:"\\s]+eyJ[A-Za-z0-9_-]{30,}/ },
    { name: 'Firebase Key',    re: /AIza[0-9A-Za-z\-_]{35}/ },
    { name: 'Stripe Live Key', re: /\bsk_live_[0-9a-zA-Z]{24,}\b/ },
    { name: 'Stripe Test Key', re: /\bsk_test_[0-9a-zA-Z]{24,}\b/ },
    { name: 'GitHub Token',    re: /\bghp_[A-Za-z0-9]{36}\b/ },
    { name: 'Password Field',  re: /[\"']password[\"']\s*:\s*[\"'][^\"']{6,}[\"']/ },
    { name: 'Credit Card',     re: /\b(?:4[0-9]{3}[- ]?[0-9]{4}[- ]?[0-9]{4}[- ]?[0-9]{4}|5[1-5][0-9]{2}[- ]?[0-9]{4}[- ]?[0-9]{4}[- ]?[0-9]{4})\b/ },
    { name: 'US SSN',          re: /\b\d{3}[-]\d{2}[-]\d{4}\b/ },
    { name: 'JWT (non-auth)',  re: /(?<![?&=])eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}(?!\w)/ },
    { name: 'Twilio SID',      re: /\bAC[a-fA-F0-9]{32}\b/ },
    { name: 'Sendgrid Key',    re: /\bSG\.[A-Za-z0-9_\-]{22,}\.[A-Za-z0-9_\-]{22,}\b/ },
    { name: 'OpenAI Key',      re: /\bsk-[A-Za-z0-9]{32,}\b/ },
  ];

  function scanForLeaks(text) {
    if (!text || typeof text !== 'string') return null;
    for (const p of LEAK_PATTERNS) {
      if (p.re.test(text)) return p.name;
    }
    return null;
  }

  // ===========================================================
  //  WEBSOCKET HUB CONNECTION
  // ===========================================================
  let ws = null;
  let wsReady = false;
  let queue = [];
  let reconnectTimer = null;
  let reconnectDelay = 1000;

  function connect() {
    try {
      ws = new WebSocket(CONFIG.hubUrl + '/agent');
      ws.onopen = () => {
        wsReady = true;
        reconnectDelay = 1000;
        send({ type: 'connect', message: 'FlowGuard agent connected', severity: 'info' });
        flush();
      };
      ws.onclose = () => {
        wsReady = false;
        reconnectTimer = setTimeout(() => {
          reconnectDelay = Math.min(reconnectDelay * 2, 30000);
          connect();
        }, reconnectDelay);
      };
      ws.onerror = () => {};

      // ── RECEIVE COMMANDS FROM HUB (REPL + MOCK) ──
      ws.onmessage = (e) => {
        try {
          const msg = JSON.parse(e.data);

          // Remote REPL — execute code in the browser context
          if (msg.action === 'repl') {
            let result = null, error = null;
            try {
              // eslint-disable-next-line no-new-func
              result = (new Function('return (' + msg.code + ')')).call(window);
              if (result && typeof result.then === 'function') {
                result.then(r => {
                  ws.send(JSON.stringify({ type: 'repl_result', repl_id: msg.repl_id, result: JSON.stringify(r) }));
                }).catch(err => {
                  ws.send(JSON.stringify({ type: 'repl_result', repl_id: msg.repl_id, error: err.message }));
                });
                return;
              }
            } catch (err) { error = err.message; }
            ws.send(JSON.stringify({
              type: 'repl_result',
              repl_id: msg.repl_id,
              result: result !== undefined ? JSON.stringify(result) : null,
              error,
            }));
          }

          // Network Mocker — update intercept rules
          if (msg.action === 'mock') {
            _mockRules = Array.isArray(msg.rules) ? msg.rules : [];
            send({
              type: 'worker', severity: 'info',
              message: 'FlowGuard: ' + _mockRules.length + ' mock rule(s) active',
              tags: ['mocker'],
            });
          }
        } catch (ex) {}
      };
    } catch (e) {}
  }

  function flush() {
    if (!wsReady || !ws || ws.readyState !== 1) return;
    while (queue.length) {
      const batch = queue.splice(0, CONFIG.maxBatchSize);
      try { ws.send(JSON.stringify(batch)); } catch (e) { break; }
    }
  }

  // ===========================================================
  //  EVENT BATCHER
  // ===========================================================
  let batch = [];
  let batchTimer = null;

  function send(partial) {
    const event = {
      fg_version: '1.0',
      session_id: sessionId,
      source: 'web',
      runtime: getRuntime(),
      app_id: CONFIG.appId,
      timestamp: now(),
      sequence: uid(),
      type: partial.type || 'log',
      severity: partial.severity || 'info',
      message: trunc(partial.message, CONFIG.maxPayloadLength),
      stack: trunc(partial.stack, 2000) || null,
      context: {
        url: window.location.href,
        route: getRoute(),
        title: document.title,
        referrer: document.referrer || null,
        viewport: window.innerWidth + 'x' + window.innerHeight,
        language: navigator.language,
      },
      data: partial.data || {},
      tags: partial.tags || [],
      leak: partial.leak || null,
    };

    // Security scan on message
    const leakType = scanForLeaks(event.message);
    if (leakType) { event.leak = leakType; event.severity = 'warn'; }

    batch.push(event);

    if (!batchTimer) {
      batchTimer = setTimeout(() => {
        batchTimer = null;
        queue.push(...batch);
        batch = [];
        flush();
      }, CONFIG.batchInterval);
    }
  }

  // ===========================================================
  //  1. JS ERROR CAPTURE
  // ===========================================================
  const _origOnError = window.onerror;
  window.onerror = function (msg, src, line, col, err) {
    send({
      type: 'error',
      severity: 'error',
      message: String(msg),
      stack: err && err.stack,
      data: { source_file: src, line, col },
      tags: ['runtime-error'],
    });
    if (_origOnError) _origOnError.apply(this, arguments);
  };

  window.addEventListener('unhandledrejection', function (e) {
    const reason = e.reason;
    send({
      type: 'error',
      severity: 'error',
      message: reason instanceof Error ? reason.message : String(reason),
      stack: reason instanceof Error ? reason.stack : null,
      data: { promise_rejection: true },
      tags: ['unhandled-promise'],
    });
  });

  // ===========================================================
  //  2. CONSOLE OVERRIDE
  // ===========================================================
  const LEVELS = { log: 'debug', info: 'info', warn: 'warn', error: 'error', debug: 'debug' };
  const _origConsole = {};

  Object.keys(LEVELS).forEach((method) => {
    _origConsole[method] = console[method].bind(console);
    console[method] = function (...args) {
      _origConsole[method](...args);
      const msg = args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ');
      send({
        type: 'console',
        severity: LEVELS[method],
        message: msg,
        data: { console_method: method },
        tags: ['console'],
      });
    };
  });

  // ===========================================================
  //  NETWORK MOCKER — rules pushed from dashboard via WS
  // ===========================================================
  let _mockRules = [];

  function matchMock(url) {
    if (!_mockRules.length) return null;
    return _mockRules.find(r => r.enabled !== false && url && url.includes(r.url)) || null;
  }

  // ===========================================================
  //  3. FETCH INTERCEPTOR (with mock support)
  // ===========================================================
  const _origFetch = window.fetch;
  if (_origFetch) {
    window.fetch = async function (...args) {
      const url = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || '';
      const method = (args[1] && args[1].method) || 'GET';

      // ── Mock rule check ──
      const rule = matchMock(url);
      if (rule) {
        const mockDelay = rule.delay || 0;
        if (mockDelay > 0) await new Promise(r => setTimeout(r, mockDelay));
        let body = rule.body || '{}';
        try { JSON.parse(body); } catch (e) { body = JSON.stringify({ message: body }); }
        send({ type: 'api', severity: rule.status >= 400 ? 'warn' : 'info',
          message: '[MOCKED] ' + method + ' ' + url + ' → ' + rule.status,
          data: { api_url: url, api_method: method, api_status: rule.status, mocked: true, delay_ms: mockDelay },
          tags: ['network', 'mocked'] });
        return new Response(body, { status: rule.status, headers: { 'Content-Type': 'application/json', 'X-FlowGuard-Mock': 'true' } });
      }
      const t0 = now();
      // CAP-01: Peek body for GraphQL detection (non-destructive clone)
      let isGql = false, gqlOpName = null, gqlVarCount = 0;
      try {
        const initBody = args[1] && args[1].body;
        if (initBody && typeof initBody === 'string' && method === 'POST') {
          const parsed = JSON.parse(initBody);
          if (parsed && (parsed.query || parsed.operationName)) {
            isGql = true;
            gqlOpName = parsed.operationName || null;
            gqlVarCount = parsed.variables ? Object.keys(parsed.variables).length : 0;
          }
        }
      } catch (_) {}

      let status = null, ok = false;
      try {
        const res = await _origFetch(...args);
        status = res.status;
        ok = res.ok;
        const duration = now() - t0;
        send({
          type: 'api',
          severity: status >= 400 ? (status >= 500 ? 'error' : 'warn') : 'info',
          message: (isGql ? '[GQL] ' + (gqlOpName || 'anonymous') : method) + ' ' + url + ' → ' + status,
          data: {
            api_url: url, api_method: method, api_status: status,
            api_duration_ms: duration, api_ok: ok,
            ...(isGql ? { gql: true, gql_op: gqlOpName, gql_vars: gqlVarCount } : {}),
          },
          tags: ['network', status >= 400 ? 'api-error' : 'api-ok', ...(isGql ? ['graphql'] : [])],
        });
        return res;
      } catch (err) {
        send({
          type: 'api',
          severity: 'error',
          message: 'FETCH FAILED: ' + method + ' ' + url + ' — ' + err.message,
          stack: err.stack,
          data: { api_url: url, api_method: method, api_status: null, api_duration_ms: now() - t0 },
          tags: ['network', 'api-error', 'network-fail'],
        });
        throw err;
      }
    };
  }

  // ===========================================================
  //  4. XHR INTERCEPTOR
  // ===========================================================
  const _OrigXHR = window.XMLHttpRequest;
  if (_OrigXHR) {
    window.XMLHttpRequest = function () {
      const xhr = new _OrigXHR();
      let _method = 'GET', _url = '', _t0 = 0;
      const _origOpen = xhr.open.bind(xhr);
      xhr.open = function (method, url, ...rest) {
        _method = method; _url = url; _t0 = now();
        return _origOpen(method, url, ...rest);
      };
      xhr.addEventListener('loadend', function () {
        const duration = now() - _t0;
        const status = xhr.status;
        send({
          type: 'api',
          severity: status >= 400 ? (status >= 500 ? 'error' : 'warn') : 'info',
          message: _method + ' ' + _url + ' → ' + status + ' (XHR)',
          data: { api_url: _url, api_method: _method, api_status: status, api_duration_ms: duration, api_via: 'xhr' },
          tags: ['network', 'xhr', status >= 400 ? 'api-error' : 'api-ok'],
        });
      });
      return xhr;
    };
    // Copy static props
    Object.keys(_OrigXHR).forEach(k => { try { window.XMLHttpRequest[k] = _OrigXHR[k]; } catch (e) {} });
  }

  // ===========================================================
  //  5. CLICK TRACKER + RAGE CLICK + DEAD CLICK
  // ===========================================================
  const clickHistory = [];
  let lastClickTarget = null;
  let lastClickDomSnapshot = null;

  function getDomSnapshot() {
    return document.body ? document.body.innerHTML.length : 0;
  }

  document.addEventListener('click', function (e) {
    const el = e.target;
    const path = domPath(el);
    const label = el.innerText ? el.innerText.slice(0, 60) : (el.getAttribute('aria-label') || el.getAttribute('title') || '');
    const t = now();

    // Rage click detection
    clickHistory.push({ t, path });
    const recentClicks = clickHistory.filter(c => t - c.t < CONFIG.rageClickWindow && c.path === path);
    if (recentClicks.length >= CONFIG.rageClickCount) {
      send({
        type: 'rage_click',
        severity: 'warn',
        message: 'Rage click on: ' + path,
        data: { element: path, label, click_count: recentClicks.length },
        tags: ['rage-click', 'ux-issue'],
      });
    }
    // Trim history
    while (clickHistory.length > 50) clickHistory.shift();

    // Capture snapshot for dead click detection
    lastClickTarget = path;
    lastClickDomSnapshot = getDomSnapshot();

    send({
      type: 'click',
      severity: 'debug',
      message: 'Click: ' + path,
      data: {
        element: path,
        label,
        element_html: trunc(el.outerHTML, 200),
        x: e.clientX, y: e.clientY,
      },
      tags: ['interaction'],
    });

    // Dead click check — if DOM unchanged after deadClickDelay
    setTimeout(() => {
      if (lastClickTarget === path && getDomSnapshot() === lastClickDomSnapshot) {
        send({
          type: 'dead_click',
          severity: 'warn',
          message: 'Dead click (no DOM change): ' + path,
          data: { element: path, label },
          tags: ['dead-click', 'ux-issue'],
        });
      }
    }, CONFIG.deadClickDelay);
  }, true);

  // ===========================================================
  //  6. DOM MUTATION OBSERVER
  // ===========================================================
  let mutationCount = 0;
  let mutationStormTimer = null;

  const mutationObserver = new MutationObserver((mutations) => {
    mutationCount += mutations.length;

    // Render storm detection
    if (!mutationStormTimer) {
      mutationStormTimer = setTimeout(() => {
        if (mutationCount > 50) {
          send({
            type: 'render_storm',
            severity: 'warn',
            message: 'Render storm: ' + mutationCount + ' DOM mutations in 1s',
            data: { mutation_count: mutationCount },
            tags: ['performance', 'render-storm'],
          });
        }
        mutationCount = 0;
        mutationStormTimer = null;
      }, 1000);
    }

    mutations.forEach((m) => {
      if (m.type === 'childList') {
        m.addedNodes.forEach((n) => {
          if (n.nodeType === 1) {
            send({
              type: 'dom',
              severity: 'debug',
              message: 'DOM added: ' + domPath(n),
              data: { dom_action: 'added', element: domPath(n) },
              tags: ['dom'],
            });
          }
        });
      }
    });
  });

  if (document.body) {
    mutationObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'disabled'] });
  } else {
    document.addEventListener('DOMContentLoaded', () => {
      mutationObserver.observe(document.body, { childList: true, subtree: true, attributes: true });
    });
  }

  // ===========================================================
  //  7. ROUTE CHANGE DETECTION
  // ===========================================================
  let lastRoute = getRoute();

  function checkRouteChange() {
    const current = getRoute();
    if (current !== lastRoute) {
      send({
        type: 'route',
        severity: 'info',
        message: 'Route: ' + lastRoute + ' → ' + current,
        data: { from: lastRoute, to: current },
        tags: ['navigation'],
      });
      lastRoute = current;
    }
  }

  window.addEventListener('popstate', checkRouteChange);
  window.addEventListener('hashchange', checkRouteChange);

  // SPA route detection via MutationObserver on title
  const titleObserver = new MutationObserver(() => { checkRouteChange(); });
  const titleEl = document.querySelector('title');
  if (titleEl) titleObserver.observe(titleEl, { childList: true });

  // Also patch pushState/replaceState for React Router, Next.js, etc.
  ['pushState', 'replaceState'].forEach((method) => {
    const orig = history[method];
    history[method] = function (...args) {
      const result = orig.apply(this, args);
      setTimeout(checkRouteChange, 50);
      return result;
    };
  });

  // ===========================================================
  //  8. PERFORMANCE OBSERVER (LCP, FID, CLS, Long Tasks)
  // ===========================================================
  try {
    if (window.PerformanceObserver) {
      const perfObs = new PerformanceObserver((list) => {
        list.getEntries().forEach((entry) => {
          if (entry.entryType === 'largest-contentful-paint') {
            send({ type: 'perf', severity: 'info', message: 'LCP: ' + entry.startTime.toFixed(0) + 'ms', data: { metric: 'LCP', value_ms: entry.startTime }, tags: ['performance', 'lcp'] });
          } else if (entry.entryType === 'layout-shift') {
            if (entry.value > 0.1) {
              send({ type: 'perf', severity: 'warn', message: 'CLS shift: ' + entry.value.toFixed(4), data: { metric: 'CLS', value: entry.value }, tags: ['performance', 'cls'] });
            }
          } else if (entry.entryType === 'longtask') {
            send({ type: 'perf', severity: 'warn', message: 'Long task: ' + entry.duration.toFixed(0) + 'ms', data: { metric: 'LongTask', duration_ms: entry.duration, start_ms: entry.startTime }, tags: ['performance', 'long-task'] });
          } else if (entry.entryType === 'first-input') {
            send({ type: 'perf', severity: 'info', message: 'FID: ' + entry.processingStart.toFixed(0) + 'ms', data: { metric: 'FID', value_ms: entry.processingStart }, tags: ['performance', 'fid'] });
          }
        });
      });
      try { perfObs.observe({ entryTypes: ['largest-contentful-paint', 'layout-shift', 'longtask', 'first-input'] }); } catch (e) {}
    }
  } catch (e) {}

  // ===========================================================
  //  9. MEMORY TRACKER
  // ===========================================================
  setInterval(() => {
    const mem = performance && performance.memory;
    const heapMB = mem ? (mem.usedJSHeapSize / 1048576).toFixed(1) : null;
    const domNodes = document.querySelectorAll('*').length;
    send({
      type: 'memory',
      severity: heapMB > 200 ? 'warn' : 'debug',
      message: 'Memory: heap=' + heapMB + 'MB DOM=' + domNodes + ' nodes',
      data: { heap_mb: parseFloat(heapMB), dom_node_count: domNodes },
      tags: ['memory', 'perf'],
    });
  }, 15000);

  // ===========================================================
  //  10. STORAGE TRACKER (localStorage / sessionStorage / cookies)
  // ===========================================================
  function patchStorage(storageObj, name) {
    const _origSetItem = storageObj.setItem.bind(storageObj);
    const _origRemoveItem = storageObj.removeItem.bind(storageObj);
    storageObj.setItem = function (key, value) {
      const old = storageObj.getItem(key);
      _origSetItem(key, value);
      const leak = scanForLeaks(value);
      send({
        type: 'storage',
        severity: leak ? 'warn' : 'debug',
        message: name + '.setItem: ' + key,
        data: { storage: name, key, old_value: trunc(old, 100), new_value: trunc(value, 100) },
        tags: ['storage', leak ? 'security-leak' : ''],
        leak,
      });
    };
    storageObj.removeItem = function (key) {
      _origRemoveItem(key);
      send({ type: 'storage', severity: 'debug', message: name + '.removeItem: ' + key, data: { storage: name, key, action: 'remove' }, tags: ['storage'] });
    };
  }
  try { patchStorage(window.localStorage, 'localStorage'); } catch (e) {}
  try { patchStorage(window.sessionStorage, 'sessionStorage'); } catch (e) {}

  // ===========================================================
  //  11. FAILED ASSET LOAD TRACKER
  // ===========================================================
  document.addEventListener('error', function (e) {
    const el = e.target;
    if (!el || !el.tagName) return;
    const tag = el.tagName.toLowerCase();
    if (['img', 'script', 'link', 'source', 'video', 'audio'].includes(tag)) {
      const src = el.src || el.href || el.currentSrc || '';
      send({
        type: 'asset_error',
        severity: 'error',
        message: 'Failed asset: <' + tag + '> ' + src,
        data: { asset_tag: tag, asset_url: src },
        tags: ['asset-error', 'network'],
      });
    }
  }, true);

  // ===========================================================
  //  12. WEBSOCKET FRAME MONITORING (if app uses WS)
  // ===========================================================
  const _OrigWebSocket = window.WebSocket;
  if (_OrigWebSocket) {
    window.WebSocket = function (url, protocols) {
      if (url && url.includes('3800')) return new _OrigWebSocket(url, protocols); // don't intercept FlowGuard itself
      const sock = protocols ? new _OrigWebSocket(url, protocols) : new _OrigWebSocket(url);
      const _origSend = sock.send.bind(sock);
      sock.send = function (data) {
        send({ type: 'ws_frame', severity: 'debug', message: 'WS SEND → ' + url, data: { ws_url: url, direction: 'out', payload: trunc(data, 200) }, tags: ['websocket'] });
        return _origSend(data);
      };
      sock.addEventListener('message', (e) => {
        send({ type: 'ws_frame', severity: 'debug', message: 'WS RECV ← ' + url, data: { ws_url: url, direction: 'in', payload: trunc(e.data, 200) }, tags: ['websocket'] });
      });
      sock.addEventListener('error', () => {
        send({ type: 'ws_frame', severity: 'error', message: 'WS ERROR: ' + url, data: { ws_url: url }, tags: ['websocket', 'ws-error'] });
      });
      return sock;
    };
    Object.keys(_OrigWebSocket).forEach(k => { try { window.WebSocket[k] = _OrigWebSocket[k]; } catch (e) {} });
    window.WebSocket.prototype = _OrigWebSocket.prototype;
  }

  // ===========================================================
  //  13. SERVICE WORKER LIFECYCLE TRACKER
  // ===========================================================
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.ready.then((reg) => {
      send({ type: 'worker', severity: 'info', message: 'Service Worker active: ' + (reg.active && reg.active.scriptURL), data: { sw_url: reg.active && reg.active.scriptURL, sw_state: 'active' }, tags: ['service-worker'] });
    }).catch(() => {});
    navigator.serviceWorker.addEventListener('message', (e) => {
      send({ type: 'worker', severity: 'debug', message: 'SW message: ' + trunc(JSON.stringify(e.data), 200), data: { sw_message: e.data }, tags: ['service-worker'] });
    });
  }

  // ===========================================================
  //  14. WEB WORKER MONITORING (patch Worker constructor)
  // ===========================================================
  const _OrigWorker = window.Worker;
  if (_OrigWorker) {
    window.Worker = function (url, options) {
      const worker = options ? new _OrigWorker(url, options) : new _OrigWorker(url);
      worker.addEventListener('error', (e) => {
        send({ type: 'worker', severity: 'error', message: 'Worker error: ' + e.message + ' in ' + (e.filename || url), data: { worker_url: url, error: e.message }, tags: ['web-worker', 'error'] });
      });
      worker.addEventListener('messageerror', () => {
        send({ type: 'worker', severity: 'warn', message: 'Worker message serialization error: ' + url, data: { worker_url: url }, tags: ['web-worker'] });
      });
      return worker;
    };
  }

  // ===========================================================
  //  15. ACCESSIBILITY MINI AUDIT (runs once on load)
  // ===========================================================
  window.addEventListener('load', () => {
    setTimeout(() => {
      const issues = [];
      document.querySelectorAll('button, a, input, select, textarea').forEach((el) => {
        const hasLabel = el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') ||
          el.getAttribute('title') || el.innerText || el.getAttribute('alt') || el.getAttribute('placeholder');
        if (!hasLabel) {
          issues.push({ tag: el.tagName.toLowerCase(), path: domPath(el) });
        }
      });
      if (issues.length > 0) {
        send({
          type: 'a11y',
          severity: 'warn',
          message: 'Accessibility: ' + issues.length + ' element(s) missing labels',
          data: { a11y_issues: issues.slice(0, 10) },
          tags: ['accessibility', 'a11y'],
        });
      }

      // Page load timing
      const nav = performance.getEntriesByType('navigation')[0];
      if (nav) {
        send({
          type: 'perf',
          severity: 'info',
          message: 'Page load: TTFB=' + nav.responseStart.toFixed(0) + 'ms Load=' + nav.loadEventEnd.toFixed(0) + 'ms',
          data: { ttfb_ms: nav.responseStart, dom_interactive_ms: nav.domInteractive, load_ms: nav.loadEventEnd },
          tags: ['performance', 'page-load'],
        });
      }
    }, 2000);
  });

  // ===========================================================
  //  16. SESSION BREADCRUMB BUFFER (last 30s before crash)
  // ===========================================================
  const breadcrumbs = [];
  const MAX_BREADCRUMBS = 50;

  const _origSend = send;
  // Monkey-patch send to also push to breadcrumbs
  function sendWithCrumb(partial) {
    breadcrumbs.push({ t: now(), type: partial.type, msg: partial.message });
    if (breadcrumbs.length > MAX_BREADCRUMBS) breadcrumbs.shift();
    _origSend(partial);
  }

  // Override send with breadcrumb version (only for errors)
  const originalSend = send;
  // We capture breadcrumbs passively; on error events, attach last 10
  window.addEventListener('error', () => {
    send({
      type: 'breadcrumbs',
      severity: 'info',
      message: 'Last ' + Math.min(breadcrumbs.length, 10) + ' events before error',
      data: { breadcrumbs: breadcrumbs.slice(-10) },
      tags: ['breadcrumbs'],
    });
  });

  // ===========================================================
  //  17. GRAPHQL REQUEST ENHANCER (CAP-01)
  //  Parses the fetch body to extract operationName + query type
  // ===========================================================
  // (applied in the fetch interceptor via post-processing — see data.gql_operation)
  // Already captured via fetch, but we enrich it here at the WS level via onmessage.
  // The fetch interceptor already captures URL + method. For GraphQL, we also
  // patch it to read request body and extract operationName:
  const _fg_origFetch2 = window.fetch;
  if (_fg_origFetch2 && _fg_origFetch2 !== window._fg_gql_patched) {
    window._fg_gql_patched = true; // prevent double-patching
    const _inner = window.fetch;
    window.fetch = async function (...args) {
      // Detect GraphQL — body has 'query' field
      try {
        const opts = args[1];
        if (opts && opts.body) {
          const bodyStr = typeof opts.body === 'string' ? opts.body : null;
          if (bodyStr && bodyStr.includes('"query"')) {
            const parsed = JSON.parse(bodyStr);
            if (parsed.query) {
              const op = parsed.operationName || (parsed.query.trim().match(/^(query|mutation|subscription)\s+(\w+)/) || [])[2] || 'anonymous';
              const kind = (parsed.query.trim().match(/^(query|mutation|subscription)/) || ['query'])[0];
              send({
                type: 'api', severity: 'debug',
                message: 'GraphQL ' + kind + ': ' + op,
                data: { gql_operation: op, gql_kind: kind, api_url: typeof args[0] === 'string' ? args[0] : '' },
                tags: ['graphql', 'network'],
              });
            }
          }
        }
      } catch (e) {}
      return _inner.apply(this, args);
    };
  }

  // ===========================================================
  //  18. SCROLL DEPTH TRACKER (CAP-05)
  // ===========================================================
  const scrollDepth = {};
  document.addEventListener('scroll', function () {
    const route = getRoute();
    const scrolled = Math.round((window.scrollY + window.innerHeight) / document.documentElement.scrollHeight * 100);
    if (!scrollDepth[route] || scrolled > scrollDepth[route]) {
      scrollDepth[route] = scrolled;
    }
  }, { passive: true });

  // Report max scroll on route change or beforeunload
  function reportScrollDepth() {
    Object.entries(scrollDepth).forEach(([route, pct]) => {
      if (pct < 100) {
        send({
          type: 'perf', severity: 'debug',
          message: 'Scroll depth: ' + pct + '% on ' + route,
          data: { scroll_depth_pct: pct, route },
          tags: ['scroll', 'engagement'],
        });
      }
    });
  }
  window.addEventListener('beforeunload', reportScrollDepth);

  // ===========================================================
  //  19. TAB VISIBILITY TRACKER (CAP-06)
  // ===========================================================
  let visibilityStart = null;
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      visibilityStart = now();
      send({ type: 'worker', severity: 'debug', message: 'Tab hidden (user left)', data: { tab_hidden: true }, tags: ['tab', 'engagement'] });
    } else {
      const awayMs = visibilityStart ? now() - visibilityStart : 0;
      send({ type: 'worker', severity: 'debug', message: 'Tab visible — away for ' + awayMs + 'ms', data: { tab_hidden: false, away_ms: awayMs }, tags: ['tab', 'engagement'] });
      visibilityStart = null;
    }
  });

  // ===========================================================
  //  20. NETWORK OFFLINE TRACKER (CAP-07)
  // ===========================================================
  window.addEventListener('offline', () => {
    send({ type: 'error', severity: 'warn', message: 'Network: OFFLINE — user lost internet', data: { online: false }, tags: ['network', 'offline'] });
  });
  window.addEventListener('online', () => {
    send({ type: 'console', severity: 'info', message: 'Network: back ONLINE', data: { online: true }, tags: ['network', 'online'] });
  });

  // ===========================================================
  //  21. FORM SUBMISSION TRACKER (CAP-03)
  // ===========================================================
  document.addEventListener('submit', function (e) {
    const form = e.target;
    if (!form || form.tagName !== 'FORM') return;
    const fields = Array.from(form.elements)
      .filter(el => el.name && el.type !== 'hidden' && el.type !== 'password' && el.type !== 'submit')
      .map(el => el.name);
    send({
      type: 'click', severity: 'info',
      message: 'Form submit: ' + (form.action || getRoute()),
      data: { form_action: form.action, form_method: form.method, form_fields: fields },
      tags: ['form', 'interaction'],
    });
  }, true);

  // ===========================================================
  //  22. SCROLL DEPTH TRACKER (CAP-03)
  // ===========================================================
  (function () {
    const MILESTONES = [25, 50, 75, 100];
    let reached = new Set();
    let lastRoute = getRoute();

    function checkScroll() {
      const el = document.documentElement;
      const scrolled = el.scrollTop + el.clientHeight;
      const total = el.scrollHeight;
      if (total <= el.clientHeight) return; // page doesn't scroll
      const pct = Math.floor((scrolled / total) * 100);

      MILESTONES.forEach(m => {
        if (!reached.has(m) && pct >= m) {
          reached.add(m);
          send({
            type: 'perf', severity: 'info',
            message: 'Scroll depth: ' + m + '% on ' + getRoute(),
            data: { scroll_depth_pct: m, page_height_px: total, scroll_px: scrolled },
            tags: ['engagement', 'scroll'],
          });
        }
      });
    }

    window.addEventListener('scroll', checkScroll, { passive: true });

    // Reset milestones on route change so each page gets fresh tracking
    const _origPushState = history.pushState;
    history.pushState = function (...a) {
      _origPushState.apply(history, a);
      const r = getRoute();
      if (r !== lastRoute) { reached = new Set(); lastRoute = r; }
    };
    window.addEventListener('popstate', () => {
      const r = getRoute();
      if (r !== lastRoute) { reached = new Set(); lastRoute = r; }
    });
  })();

  // ===========================================================
  //  23. PRINT + COPY INSIGHT EVENTS (CAP-09)
  // ===========================================================
  window.addEventListener('beforeprint', () => {
    send({ type: 'worker', severity: 'info', message: 'User triggered print', data: { print: true }, tags: ['engagement', 'print'] });
  });
  document.addEventListener('copy', () => {
    const sel = window.getSelection ? window.getSelection().toString().slice(0, 100) : '';
    send({ type: 'worker', severity: 'debug', message: 'User copied text' + (sel ? ': ' + sel : ''), data: { copy: true, text_preview: sel }, tags: ['engagement', 'copy'] });
  });

  // CAP-04 extension: cut + paste with element context
  document.addEventListener('cut', () => {
    const sel = window.getSelection ? window.getSelection().toString().slice(0, 100) : '';
    send({ type: 'worker', severity: 'debug', message: 'User cut text' + (sel ? ': ' + sel : ''), data: { cut: true, text_preview: sel }, tags: ['engagement', 'cut'] });
  });
  document.addEventListener('paste', (e) => {
    const el = e.target;
    const tag = el ? el.tagName : '';
    const inputType = el ? (el.type || '') : '';
    const placeholder = el ? (el.placeholder || '').slice(0, 40) : '';
    const isSensitive = /password|token|secret|key|auth/i.test(placeholder + inputType);
    send({
      type: 'worker',
      severity: isSensitive ? 'warn' : 'debug',
      message: 'User pasted into ' + tag + (placeholder ? ' (' + placeholder + ')' : '') + (isSensitive ? ' ⚠ SENSITIVE FIELD' : ''),
      data: { paste: true, element_tag: tag, element_type: inputType, placeholder, sensitive: isSensitive },
      tags: ['engagement', 'paste', ...(isSensitive ? ['security'] : [])],
    });
  });

  // ===========================================================
  //  26. INDEXEDDB TRACKER (CAP-08)
  //  Patches IDBFactory + IDBObjectStore to capture PWA DB I/O
  // ===========================================================
  (function () {
    if (!window.indexedDB) return;
    const fired = new Set(); // throttle: once per db+op combo

    // Patch IDBFactory.open to record DB name
    const _origOpen = indexedDB.open.bind(indexedDB);
    indexedDB.open = function (name, version) {
      const req = _origOpen(name, version);
      const key = 'open:' + name;
      if (!fired.has(key)) {
        fired.add(key);
        send({
          type: 'worker', severity: 'debug',
          message: 'IndexedDB: open "' + name + '" v' + (version || 1),
          data: { idb_db: name, idb_op: 'open', idb_version: version || 1 },
          tags: ['storage', 'indexeddb'],
        });
      }
      return req;
    };

    // Patch IDBObjectStore prototype operations
    const OPS = ['get', 'getAll', 'put', 'add', 'delete', 'clear', 'count'];
    OPS.forEach(op => {
      const proto = IDBObjectStore.prototype[op];
      if (!proto) return;
      IDBObjectStore.prototype[op] = function (...args) {
        const storeName = this.name;
        const key = op + ':' + storeName;
        if (!fired.has(key)) {
          fired.add(key);
          send({
            type: 'worker', severity: 'debug',
            message: 'IndexedDB: ' + op + '() on store "' + storeName + '"',
            data: { idb_store: storeName, idb_op: op },
            tags: ['storage', 'indexeddb'],
          });
          // Clear throttle after 30s so repeated ops surface periodically
          setTimeout(() => fired.delete(key), 30000);
        }
        return proto.apply(this, args);
      };
    });
  })();

  // ===========================================================
  //  24. DOM SNAPSHOT CAPTURE (FLOW-07)
  //  Sends full outerHTML to hub on each unique route change
  // ===========================================================
  (function () {
    const snappedRoutes = new Set();
    const HUB = CONFIG.hubUrl.replace(/^ws/, 'http').replace(/\/agent$/, '');

    function snapDOM() {
      const route = getRoute();
      if (snappedRoutes.has(route)) return;
      snappedRoutes.add(route);
      try {
        const html = document.documentElement.outerHTML;
        // Fire-and-forget POST — don't block the page
        const body = JSON.stringify({
          route,
          html: html.slice(0, 51200), // 50 KB cap
          timestamp: now(),
        });
        if (navigator.sendBeacon) {
          const blob = new Blob([body], { type: 'application/json' });
          navigator.sendBeacon(HUB + '/api/sessions/' + sessionId + '/snapshot', blob);
        } else {
          fetch(HUB + '/api/sessions/' + sessionId + '/snapshot', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
            keepalive: true,
          }).catch(() => {});
        }
      } catch (_) {}
    }

    // Snap on load + every SPA route change
    if (document.readyState === 'complete') {
      setTimeout(snapDOM, 800);
    } else {
      window.addEventListener('load', () => setTimeout(snapDOM, 800));
    }
    window.addEventListener('popstate', () => setTimeout(snapDOM, 400));
    // pushState is already patched by scroll tracker — piggyback on it
    const _origPS = history.pushState;
    history.pushState = function (...a) { _origPS.apply(history, a); setTimeout(snapDOM, 400); };
  })();

  // ===========================================================
  //  25. CSS ANIMATION JANK DETECTOR (CAP-10)
  //  Watches rAF timing — reports when 3+ frames exceed 16ms
  // ===========================================================
  (function () {
    const FRAME_BUDGET = 16.67; // 60fps
    const JANK_THRESHOLD = 3;   // consecutive slow frames to trigger
    let lastFrame = 0;
    let jankCount = 0;
    let jankSum = 0;
    let sleeping = false;

    function rafLoop(ts) {
      if (sleeping) { requestAnimationFrame(rafLoop); return; }
      if (lastFrame) {
        const delta = ts - lastFrame;
        if (delta > FRAME_BUDGET * 1.5) { // 25ms+ = clearly janky
          jankCount++;
          jankSum += delta;
          if (jankCount >= JANK_THRESHOLD) {
            const avgMs = Math.round(jankSum / jankCount);
            send({
              type: 'perf', severity: 'warn',
              message: 'Animation jank: ' + jankCount + ' slow frames, avg ' + avgMs + 'ms (budget: 16ms)',
              data: {
                jank_frames: jankCount, avg_frame_ms: avgMs,
                max_frame_ms: Math.round(delta), route: getRoute(),
              },
              tags: ['perf', 'jank', 'animation'],
            });
            jankCount = 0; jankSum = 0;
            sleeping = true;
            setTimeout(() => { sleeping = false; }, 5000); // cooldown 5s
          }
        } else {
          jankCount = 0; jankSum = 0; // reset streak on good frame
        }
      }
      lastFrame = ts;
      requestAnimationFrame(rafLoop);
    }
    requestAnimationFrame(rafLoop);
  })();

  // ===========================================================
  //  START
  // ===========================================================
  connect();

  // Expose public API on window for manual usage
  window.FlowGuard = {
    version: '1.0',
    sessionId,
    send,
    config: CONFIG,
    breadcrumbs,
  };

  console.info('[FlowGuard] Agent active — session:', sessionId);

})();
