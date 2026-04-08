/**
 * FlowGuard Extension — Background Service Worker
 * Captures: extension errors, message passing, storage changes
 */
const HUB = 'http://localhost:3800/ingest';
const APP_ID = 'browser-extension';
const SESSION_ID = 'ext-' + Math.random().toString(36).slice(2, 12) + '-' + Date.now();
let seq = 0;

function sendEvent(partial) {
  const event = {
    fg_version: '1.0', session_id: SESSION_ID, source: 'extension',
    runtime: navigator.userAgent.slice(0, 60), app_id: APP_ID,
    timestamp: Date.now(), sequence: ++seq,
    type: partial.type || 'log', severity: partial.severity || 'info',
    message: partial.message || '', stack: partial.stack || null,
    context: {}, data: partial.data || {}, tags: partial.tags || [],
  };
  fetch(HUB, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify([event]) }).catch(() => {});
}

// Extension errors
self.addEventListener('error', (e) => {
  sendEvent({ type: 'error', severity: 'error', message: 'Extension error: ' + e.message, stack: e.error && e.error.stack, data: { filename: e.filename, lineno: e.lineno }, tags: ['extension-error'] });
});

// Message passing monitor
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  sendEvent({ type: 'worker', severity: 'debug', message: 'Extension message from tab ' + (sender.tab && sender.tab.id), data: { message: JSON.stringify(msg).slice(0, 200), sender_url: sender.url }, tags: ['extension', 'message'] });
});

// Storage change monitor
chrome.storage.onChanged.addListener((changes, area) => {
  Object.entries(changes).forEach(([key, { oldValue, newValue }]) => {
    sendEvent({ type: 'storage', severity: 'debug', message: `storage.${area}.${key} changed`, data: { storage: area, key, old_value: JSON.stringify(oldValue).slice(0, 100), new_value: JSON.stringify(newValue).slice(0, 100) }, tags: ['extension', 'storage'] });
  });
});

// Tab navigation monitor
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.url) {
    sendEvent({ type: 'route', severity: 'info', message: 'Tab navigated: ' + tab.url.slice(0, 80), data: { tab_id: tabId, url: tab.url }, tags: ['extension', 'navigation'] });
  }
});

sendEvent({ type: 'connect', severity: 'info', message: 'FlowGuard Extension background active', tags: ['connect'] });
console.log('[FlowGuard Extension] Background worker active — session:', SESSION_ID);
