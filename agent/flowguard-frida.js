/**
 * FlowGuard — Frida Injection Script for Any Android APK
 * =======================================================
 * Injects the FlowGuard browser agent into any WebView-based Android app
 * WITHOUT needing the app's source code.
 *
 * Requires:
 *   1. frida-tools on PC:    pip install frida-tools
 *   2. frida-server on device:
 *        adb push frida-server /data/local/tmp/
 *        adb shell chmod 777 /data/local/tmp/frida-server
 *        adb shell su -c "/data/local/tmp/frida-server &"
 *
 * Run:
 *   frida -U -n com.your.app.package -l flowguard-frida.js
 *   # or to spawn:
 *   frida -U -f com.your.app.package -l flowguard-frida.js --no-pause
 *
 * IMPORTANT: Change HUB_IP to your PC's WiFi IP address.
 * Find it:  ipconfig → "IPv4 Address" (Windows)
 *           ifconfig | grep "inet " (Mac/Linux)
 */

// ── CONFIG — change these ────────────────────────────────────────────────────
var HUB_IP    = '192.168.1.100';  // ← YOUR PC's local network IP
var HUB_PORT  = 3800;
var SOURCE    = 'android-apk';
var HUB_URL   = 'http://' + HUB_IP + ':' + HUB_PORT;
var SESSION   = SOURCE + '-' + Date.now();

// ── HELPERS ──────────────────────────────────────────────────────────────────
function sendToHub(event) {
  try {
    Java.scheduleOnMainThread(function () {
      try {
        var url   = new java.net.URL(HUB_URL + '/ingest');
        var conn  = url.openConnection();
        conn.setRequestMethod('POST');
        conn.setRequestProperty('Content-Type', 'application/json');
        conn.setConnectTimeout(3000);
        conn.setReadTimeout(3000);
        conn.setDoOutput(true);

        event.session_id = event.session_id || SESSION;
        event.source     = event.source     || SOURCE;
        event.timestamp  = event.timestamp  || java.lang.System.currentTimeMillis();
        event.context    = { route: '<android>', title: SOURCE };

        var body = JSON.stringify([event]);
        var out  = conn.getOutputStream();
        out.write(new java.lang.String(body).getBytes('UTF-8'));
        out.flush();
        conn.getResponseCode(); // required to send
      } catch (e) { /* swallow — never crash the app */ }
    });
  } catch (e) {}
}

// ── MAIN INJECTION ───────────────────────────────────────────────────────────
Java.perform(function () {
  console.log('[FlowGuard] Frida script loaded — connecting to ' + HUB_URL);

  // ── 1. WebView: inject agent on every page load ───────────────────────────
  try {
    var WebView = Java.use('android.webkit.WebView');

    // Intercept loadUrl — most common
    WebView.loadUrl.overload('java.lang.String').implementation = function (url) {
      this.loadUrl.call(this, url);
      injectAgent(this, url);
    };

    // Also loadUrl with headers
    WebView.loadUrl.overload('java.lang.String', 'java.util.Map').implementation = function (url, headers) {
      this.loadUrl.call(this, url, headers);
      injectAgent(this, url);
    };

    // loadDataWithBaseURL (used by some hybrid apps)
    WebView.loadDataWithBaseURL.implementation = function (baseUrl, data, mimeType, encoding, historyUrl) {
      this.loadDataWithBaseURL.call(this, baseUrl, data, mimeType, encoding, historyUrl);
      injectAgent(this, baseUrl || 'data:');
    };

    function injectAgent(webview, url) {
      setTimeout(function () {
        var script = [
          "(function(){",
          "  if(window.__FLOWGUARD__) return;", // skip if already injected
          "  var s=document.createElement('script');",
          "  s.src='" + HUB_URL + "/agent/flowguard-agent.js';",
          "  s.onerror=function(){",
          // Fallback: inline the hub URL in case src fails
          "    window.__FG_HUB='" + HUB_URL + "';",
          "    console.warn('[FlowGuard] Agent load failed, is hub running at " + HUB_URL + "?');",
          "  };",
          "  document.head.appendChild(s);",
          "})();"
        ].join('');
        try {
          webview.evaluateJavascript(script, null);
          console.log('[FlowGuard] Agent injected into: ' + url);
        } catch (e) {
          // Try older API
          try { webview.loadUrl('javascript:' + script); } catch (_) {}
        }

        sendToHub({
          type: 'worker', severity: 'info',
          message: '[Android] FlowGuard agent injected into WebView: ' + url,
          tags: ['android', 'frida', 'inject'],
        });
      }, 800); // short delay to let page DOM initialize
    }

    console.log('[FlowGuard] WebView hook installed ✓');
  } catch (e) {
    console.error('[FlowGuard] WebView hook failed: ' + e);
  }

  // ── 2. Capture native Android crashes ────────────────────────────────────
  try {
    var Thread = Java.use('java.lang.Thread');
    var originalHandler = Thread.getDefaultUncaughtExceptionHandler();

    Thread.setDefaultUncaughtExceptionHandler(Java.implement(
      Java.use('java.lang.Thread$UncaughtExceptionHandler'),
      {
        uncaughtException: function (thread, throwable) {
          sendToHub({
            type: 'error', severity: 'critical',
            message: '[Native Crash] ' + throwable.getMessage(),
            stack:   throwable.toString() + '\n' + Java.use('android.util.Log').getStackTraceString(throwable),
            tags:    ['android', 'native', 'crash'],
          });
          // Rethrow to original handler so app still shows crash dialog
          if (originalHandler) originalHandler.uncaughtException(thread, throwable);
        }
      }
    ));
    console.log('[FlowGuard] Native crash handler installed ✓');
  } catch (e) {
    console.error('[FlowGuard] Crash handler failed: ' + e);
  }

  // ── 3. Intercept Android Log.e / Log.w calls ──────────────────────────────
  try {
    var Log = Java.use('android.util.Log');

    Log.e.overload('java.lang.String', 'java.lang.String').implementation = function (tag, msg) {
      sendToHub({
        type: 'error', severity: 'error',
        message: '[Android Log.e] [' + tag + '] ' + msg,
        tags: ['android', 'log', 'error'],
      });
      return this.e(tag, msg);
    };

    Log.e.overload('java.lang.String', 'java.lang.String', 'java.lang.Throwable').implementation = function (tag, msg, tr) {
      sendToHub({
        type: 'error', severity: 'error',
        message: '[Android Log.e] [' + tag + '] ' + msg,
        stack:   tr ? tr.toString() : null,
        tags:    ['android', 'log', 'error'],
      });
      return this.e(tag, msg, tr);
    };

    Log.w.overload('java.lang.String', 'java.lang.String').implementation = function (tag, msg) {
      sendToHub({
        type: 'error', severity: 'warn',
        message: '[Android Log.w] [' + tag + '] ' + msg,
        tags: ['android', 'log', 'warn'],
      });
      return this.w(tag, msg);
    };

    console.log('[FlowGuard] Log.e/Log.w hooks installed ✓');
  } catch (e) {
    console.error('[FlowGuard] Log hook failed: ' + e);
  }

  // ── 4. Intercept OkHttp network calls (most popular Android HTTP client) ──
  try {
    var OkHttpClient = Java.use('okhttp3.OkHttpClient');
    var Chain = Java.use('okhttp3.Interceptor$Chain');

    // We inject an interceptor by hooking the builder
    var Builder = Java.use('okhttp3.OkHttpClient$Builder');
    Builder.build.implementation = function () {
      // Add our interceptor before building
      var Interceptor = Java.registerClass({
        name: 'com.flowguard.OkHttpInterceptor',
        implements: [Java.use('okhttp3.Interceptor')],
        methods: {
          intercept: function (chain) {
            var request  = chain.request();
            var url      = request.url().toString();
            var method   = request.method();
            var t0       = java.lang.System.currentTimeMillis();
            var response = chain.proceed(request);
            var elapsed  = java.lang.System.currentTimeMillis() - t0;

            sendToHub({
              type: 'api', severity: 'debug',
              message: method + ' ' + url + ' → ' + response.code() + ' (' + elapsed + 'ms)',
              tags: ['android', 'network', 'okhttp'],
              data: { url: url, method: method, status: response.code(), duration_ms: elapsed },
            });
            return response;
          }
        }
      });
      this.addInterceptor(Interceptor.$new());
      return this.build.call(this);
    };
    console.log('[FlowGuard] OkHttp interceptor installed ✓');
  } catch (e) {
    // OkHttp might not be in this app — that's fine
    console.log('[FlowGuard] OkHttp not found (skipping network hooks)');
  }

  // ── DONE ──────────────────────────────────────────────────────────────────
  sendToHub({
    type: 'worker', severity: 'info',
    message: '[FlowGuard Frida] Fully hooked — WebView, Log, native crash handler active',
    tags: ['android', 'frida', 'ready'],
  });
  console.log('[FlowGuard] All hooks installed. Dashboard: ' + HUB_URL);
});
