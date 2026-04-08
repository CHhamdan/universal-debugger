/**
 * FlowGuard — Android WebView Bridge Agent
 * =========================================
 * Gives a FlowGuard-connected JavaScript interface to Android apps
 * that use WebView (React Native, Ionic, Cordova, Capacitor, custom WebView).
 *
 * ── OPTION A: Inject into WebView via Java/Kotlin ────────────────────────────
 *
 *   // In your Activity or Fragment:
 *   webView.settings.javaScriptEnabled = true
 *   webView.addJavascriptInterface(FlowGuardBridge(this), "FlowGuardNative")
 *   webView.webViewClient = object : WebViewClient() {
 *     override fun onPageFinished(view: WebView, url: String) {
 *       // Inject the agent after page load
 *       view.evaluateJavascript("""
 *         var s = document.createElement('script');
 *         s.src = 'http://YOUR_PC_IP:3800/agent/flowguard-agent.js';
 *         document.head.appendChild(s);
 *       """, null)
 *     }
 *   }
 *
 * ── OPTION B: Frida dynamic injection (any APK, no source needed) ──────────
 *
 *   # 1. Install Frida on PC:  pip install frida-tools
 *   # 2. Push frida-server to device:
 *   #    adb push frida-server /data/local/tmp/frida-server
 *   #    adb shell chmod 777 /data/local/tmp/frida-server
 *   #    adb shell /data/local/tmp/frida-server &
 *   # 3. Run the inject script:
 *   #    frida -U -n com.your.package -l flowguard-frida.js
 *
 * ── OPTION C: SimOS (simulator already connected) ─────────────────────────
 *   SimOS at localhost:5173 already has the agent injected.
 *   All APK WebView events are captured automatically.
 *
 * ── What gets captured from Android WebView ───────────────────────────────
 *   ✓ JavaScript errors (window.onerror)
 *   ✓ Unhandled promise rejections
 *   ✓ console.error / console.warn
 *   ✓ Network fetch/XHR calls
 *   ✓ Performance (long tasks, memory)
 *   ✓ Custom native bridge errors (via FlowGuardNative.reportError)
 *
 * ── NOTE on IP address ────────────────────────────────────────────────────
 *   Replace 'YOUR_PC_IP' with your local machine IP (e.g. 192.168.1.100).
 *   Find it with: ipconfig (Windows) or ifconfig (Mac/Linux)
 *   The Android device/emulator must be on the same WiFi network.
 */

// ── Frida Script: flowguard-frida.js ─────────────────────────────────────────
// Use with: frida -U -n com.app.package -l flowguard-frida.js
const FRIDA_SCRIPT = `
Java.perform(function () {
  var WebView = Java.use('android.webkit.WebView');
  var HUB_IP  = '192.168.1.100'; // ← CHANGE THIS to your PC's local IP
  var HUB_PORT = 3800;

  // Intercept every WebView page load and inject the agent
  WebView.loadUrl.overload('java.lang.String').implementation = function (url) {
    this.loadUrl.call(this, url);
    var injectScript = [
      "setTimeout(function(){",
      "  var s=document.createElement('script');",
      "  s.src='http://" + HUB_IP + ":" + HUB_PORT + "/agent/flowguard-agent.js';",
      "  document.head.appendChild(s);",
      "},500);"
    ].join('');
    this.evaluateJavascript(injectScript, null);
    console.log('[FlowGuard] Injected agent into WebView: ' + url);
  };

  // Also intercept console errors from Java code
  var Log = Java.use('android.util.Log');
  Log.e.overload('java.lang.String', 'java.lang.String').implementation = function(tag, msg) {
    send({ type: 'android_log', level: 'error', tag: tag, message: msg });
    return this.e.call(this, tag, msg);
  };
});
`;

// ── Native Android Error Reporter (add to your Android app) ──────────────────
// In your Application class or MainActivity (Java/Kotlin):
const ANDROID_UNCAUGHT_HANDLER = `
// Kotlin — paste in your Application.kt
val hubUrl = "http://YOUR_PC_IP:3800/ingest"
val sessionId = "android-" + android.os.Build.MODEL.replace(" ", "-")

Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
    try {
        val body = org.json.JSONArray().apply {
            put(org.json.JSONObject().apply {
                put("type", "error")
                put("severity", "critical")
                put("session_id", sessionId)
                put("source", "android-native")
                put("message", "[UncaughtException] \${throwable.message}")
                put("stack", throwable.stackTraceToString().take(2000))
                put("timestamp", System.currentTimeMillis())
                put("context", org.json.JSONObject().apply {
                    put("route", "<android>")
                    put("title", "\${packageName}")
                })
            })
        }.toString()
        val url = java.net.URL(hubUrl)
        val conn = url.openConnection() as java.net.HttpURLConnection
        conn.requestMethod = "POST"
        conn.setRequestProperty("Content-Type", "application/json")
        conn.doOutput = true
        conn.outputStream.write(body.toByteArray())
        conn.responseCode // flush
    } catch (e: Exception) { /* silent — don't cause infinite crash loop */ }
}
`;

module.exports = { FRIDA_SCRIPT, ANDROID_UNCAUGHT_HANDLER };
