/**
 * FlowGuard — Vite Plugin (flowguard-vite-plugin.js)
 * ====================================================
 * Auto-injects the FlowGuard agent into Vite's dev server HTML
 * and forwards Vite build errors and HMR errors to the FlowGuard hub.
 *
 * USAGE in vite.config.ts:
 *   import { flowguardVitePlugin } from '../flowguard/agent/flowguard-vite-plugin.js';
 *
 *   export default defineConfig({
 *     plugins: [
 *       flowguardVitePlugin({ hub: 'http://localhost:3800', source: 'vite' }),
 *     ]
 *   });
 *
 * What it does:
 *   ✓ Injects <script src="HUB/agent/flowguard-agent.js"> into every dev page
 *   ✓ Forwards Vite build errors to the FlowGuard hub via HTTP POST
 *   ✓ Forwards HMR (Hot Module Reload) errors
 *   ✓ Logs plugin registration to FlowGuard on server start
 */

import http from 'http';
import https from 'https';

function sendToHub(hubUrl, events) {
  if (!Array.isArray(events)) events = [events];
  const body = JSON.stringify(events);
  try {
    const url = new URL(hubUrl + '/ingest');
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request({
      hostname: url.hostname,
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: '/ingest',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    }, () => {});
    req.on('error', () => {}); // silent — don't crash if hub is offline
    req.write(body);
    req.end();
  } catch (_) {}
}

export function flowguardVitePlugin(opts = {}) {
  const HUB    = (opts.hub    || 'http://localhost:3800').replace(/\/$/, '');
  const SOURCE = opts.source || 'vite';
  const SESSION = SOURCE + '-' + Date.now();

  return {
    name: 'flowguard',
    enforce: 'pre',

    // ── Dev server started ──────────────────────────────────────────
    configureServer(server) {
      // Register with hub on server start
      sendToHub(HUB, [{
        type: 'worker', severity: 'info',
        message: `[Vite] Dev server started — ${SOURCE}`,
        source: SOURCE, session_id: SESSION, timestamp: Date.now(),
        context: { route: '<vite-server>', title: SOURCE },
        tags: ['vite', 'server-start'],
        data: { hub: HUB },
      }]);

      // Forward HMR errors from Vite to FlowGuard
      server.ws.on('error', (err) => {
        sendToHub(HUB, [{
          type: 'error', severity: 'error',
          message: '[Vite HMR] ' + (err && err.message ? err.message : String(err)),
          stack: err && err.stack ? err.stack.slice(0, 2000) : null,
          source: SOURCE, session_id: SESSION, timestamp: Date.now(),
          context: { route: '<hmr>', title: 'Vite HMR' },
          tags: ['vite', 'hmr', 'error'],
        }]);
      });
    },

    // ── Build/transform errors ──────────────────────────────────────
    buildStart() {
      sendToHub(HUB, [{
        type: 'worker', severity: 'debug',
        message: `[Vite] Build started — ${SOURCE}`,
        source: SOURCE, session_id: SESSION, timestamp: Date.now(),
        context: { route: '<build>', title: SOURCE },
        tags: ['vite', 'build'],
      }]);
    },

    buildEnd(err) {
      if (err) {
        sendToHub(HUB, [{
          type: 'error', severity: 'error',
          message: '[Vite Build Error] ' + (err.message || String(err)),
          stack: err.stack ? err.stack.slice(0, 2000) : null,
          source: SOURCE, session_id: SESSION, timestamp: Date.now(),
          context: { route: '<build>', title: SOURCE },
          tags: ['vite', 'build', 'error'],
          data: { plugin: err.plugin, id: err.id, loc: err.loc },
        }]);
      }
    },

    // ── Inject agent script into every served HTML page ─────────────
    // This auto-injects FlowGuard into the dev server without touching index.html
    transformIndexHtml(html) {
      const scriptTag = `\n  <!-- FlowGuard Auto-Injected by vite plugin -->\n  <script src="${HUB}/agent/flowguard-agent.js" onerror="console.warn('[FlowGuard] Hub offline')"></script>`;
      // Check if already manually injected to avoid double-injection
      if (html.includes('flowguard-agent.js')) return html;
      return html.replace('</body>', scriptTag + '\n</body>');
    },
  };
}

// CJS compat shim for projects that use require()
export default { flowguardVitePlugin };
