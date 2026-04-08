/**
 * FlowGuard Electron Agent — Main Process
 * Captures: IPC, native crashes, Node.js errors, renderer monitoring
 *
 * Usage: require('./flowguard-electron-main') at top of main.js
 */
const { app, ipcMain, BrowserWindow } = require('electron');
const http = require('http');
const path = require('path');

const HUB_URL = process.env.FLOWGUARD_HUB || 'http://localhost:3800';
const APP_ID  = process.env.FLOWGUARD_APP_ID || app.getName() || 'electron-app';
let SESSION_ID = 'electron-' + Math.random().toString(36).slice(2, 12) + '-' + Date.now();
let seq = 0;

function sendEvent(partial) {
  const event = {
    fg_version: '1.0', session_id: SESSION_ID, source: 'electron',
    runtime: `Electron ${process.versions.electron} Node ${process.version}`,
    app_id: APP_ID, timestamp: Date.now(), sequence: ++seq,
    type: partial.type || 'log', severity: partial.severity || 'info',
    message: String(partial.message || '').slice(0, 800),
    stack: partial.stack || null, context: { pid: process.pid }, data: partial.data || {}, tags: partial.tags || [],
  };
  const body = JSON.stringify([event]);
  const urlObj = new URL(HUB_URL + '/ingest');
  const req = http.request({ hostname: urlObj.hostname, port: urlObj.port || 80, path: urlObj.pathname, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } });
  req.on('error', () => {});
  req.write(body);
  req.end();
}

// — Node.js errors (main process)
process.on('uncaughtException', (err) => {
  sendEvent({ type: 'error', severity: 'critical', message: 'Main process crash: ' + err.message, stack: err.stack, tags: ['crash', 'main-process'] });
});
process.on('unhandledRejection', (reason) => {
  const msg = reason instanceof Error ? reason.message : String(reason);
  sendEvent({ type: 'error', severity: 'error', message: 'Main process promise rejection: ' + msg, stack: reason instanceof Error ? reason.stack : null, tags: ['rejection', 'main-process'] });
});

// — IPC monitoring
const _origHandle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = function (channel, handler) {
  return _origHandle(channel, async (event, ...args) => {
    const t0 = Date.now();
    try {
      const result = await handler(event, ...args);
      sendEvent({ type: 'api', severity: 'debug', message: `IPC: ${channel}`, data: { ipc_channel: channel, duration_ms: Date.now() - t0 }, tags: ['ipc', 'electron'] });
      return result;
    } catch (err) {
      sendEvent({ type: 'error', severity: 'error', message: `IPC error [${channel}]: ${err.message}`, stack: err.stack, data: { ipc_channel: channel }, tags: ['ipc', 'error'] });
      throw err;
    }
  });
};

// — Auto-inject web agent into all renderer windows
function injectIntoWindow(win) {
  if (!win || win.isDestroyed()) return;
  const agentPath = path.join(__dirname, '..', '..', 'agent', 'flowguard-agent.js');
  win.webContents.on('did-finish-load', () => {
    win.webContents.executeJavaScript(`
      (function() {
        if (window.FlowGuard) return;
        const s = document.createElement('script');
        s.src = 'file://${agentPath.replace(/\\/g, '/')}';
        document.head.appendChild(s);
      })();
    `).catch(() => {});
  });

  // Capture renderer crashes
  win.webContents.on('render-process-gone', (e, details) => {
    sendEvent({ type: 'error', severity: 'critical', message: 'Renderer crash: ' + details.reason, data: { crash_reason: details.reason, pid: details.exitCode }, tags: ['crash', 'renderer'] });
  });

  // Capture renderer console errors
  win.webContents.on('console-message', (e, level, message, line, sourceId) => {
    if (level >= 2) { // 2=warning, 3=error
      sendEvent({ type: 'console', severity: level === 3 ? 'error' : 'warn', message: `Renderer: ${message}`, data: { source: sourceId, line }, tags: ['renderer', 'console'] });
    }
  });
}

// Hook BrowserWindow creation
const _OrigBrowserWindow = BrowserWindow;
// Note: can't easily subclass BrowserWindow, so expose a helper
function monitorWindows() {
  BrowserWindow.getAllWindows().forEach(injectIntoWindow);
  app.on('browser-window-created', (e, win) => injectIntoWindow(win));
}

app.whenReady().then(() => {
  monitorWindows();
  sendEvent({ type: 'connect', severity: 'info', message: 'FlowGuard Electron main agent active', tags: ['connect'] });
  console.log('[FlowGuard Electron] Main agent active — session:', SESSION_ID);
});

module.exports = { sendEvent, SESSION_ID };
