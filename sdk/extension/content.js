/**
 * FlowGuard Extension — Content Script
 * Injects the full web agent into every page automatically.
 * Bridges page events → background service worker.
 */
(function () {
  'use strict';

  // Inject the web agent script into the page context
  const script = document.createElement('script');
  script.src = chrome.runtime.getURL('flowguard-agent.js');
  script.dataset.flowguardExtension = 'true';
  (document.head || document.documentElement).appendChild(script);

  // Listen for page postMessage events from the injected agent
  window.addEventListener('message', (e) => {
    if (e.data && e.data.__flowguard) {
      chrome.runtime.sendMessage({ type: 'fg_event', event: e.data.__flowguard });
    }
  });
})();
