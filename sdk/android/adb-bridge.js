'use strict';
/**
 * FlowGuard Android ADB Bridge
 * Reads logcat from connected Android device/emulator and streams to FlowGuard hub.
 *
 * Usage: node sdk/android/adb-bridge.js --package=com.example.app
 *        node sdk/android/adb-bridge.js --tag=MyApp --level=E
 */
const { spawn } = require('child_process');
const http = require('http');

const args = process.argv.slice(2);
const packageName = (args.find(a => a.startsWith('--package=')) || '').split('=')[1] || '';
const filterLevel  = (args.find(a => a.startsWith('--level=')) || '--level=W').split('=')[1];
const filterTag    = (args.find(a => a.startsWith('--tag=')) || '').split('=')[1] || '';
const HUB_URL      = process.env.FLOWGUARD_HUB || 'http://localhost:3800';
const SESSION_ID   = 'android-adb-' + Date.now();

let seq = 0;

// Java/Kotlin stack trace parser
function parseAndroidStack(raw) {
  return raw.split('\n').map(line => {
    const m = line.match(/at\s+([\w.$]+)\.([\w$]+)\((.+):(\d+)\)/);
    if (m) return `  ↳ ${m[1]}.${m[2]} @ ${m[3]}:${m[4]}`;
    return line;
  }).join('\n');
}

function mapLevel(logcatLevel) {
  const map = { V: 'debug', D: 'debug', I: 'info', W: 'warn', E: 'error', F: 'critical', S: 'debug' };
  return map[logcatLevel] || 'info';
}

function sendEvent(partial) {
  const event = {
    fg_version: '1.0',
    session_id: SESSION_ID,
    source: 'android',
    runtime: 'Android/ADB',
    app_id: packageName || 'android-app',
    timestamp: Date.now(),
    sequence: ++seq,
    type: partial.type || 'log',
    severity: partial.severity || 'info',
    message: partial.message || '',
    stack: partial.stack || null,
    context: { package: packageName },
    data: partial.data || {},
    tags: partial.tags || [],
  };
  const body = JSON.stringify([event]);
  const urlObj = new URL(HUB_URL + '/ingest');
  const req = http.request({ hostname: urlObj.hostname, port: urlObj.port || 80, path: urlObj.pathname, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } });
  req.on('error', () => {});
  req.write(body);
  req.end();
}

// Build adb logcat command
const adbArgs = ['logcat', '-v', 'brief'];
if (packageName) {
  // Filter by package (requires API 24+)
  adbArgs.push('--pid');
}
if (filterTag) {
  adbArgs.push(filterTag + ':' + filterLevel, '*:S');
} else {
  adbArgs.push('*:' + filterLevel);
}

console.log('\n🛡️  FlowGuard ADB Bridge');
console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
console.log('📱  Package:  ' + (packageName || 'all apps'));
console.log('🔍  Level:    ' + filterLevel + '+');
console.log('📡  Hub:      ' + HUB_URL);
console.log('🔑  Session:  ' + SESSION_ID);
console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
console.log('Starting logcat… (ensure device is connected via USB or emulator is running)\n');

const adb = spawn('adb', adbArgs, { stdio: ['ignore', 'pipe', 'pipe'] });

let stackBuffer = '';
let lastTag = '';
let lastPid = '';
let lastLevel = '';

adb.stdout.on('data', (chunk) => {
  const lines = chunk.toString().split('\n');
  for (const line of lines) {
    if (!line.trim()) continue;

    // Detect ANR
    if (line.includes('ANR in') || line.includes('Application Not Responding')) {
      sendEvent({ type: 'error', severity: 'critical', message: 'ANR DETECTED: ' + line.trim(), tags: ['anr', 'crash'] });
      continue;
    }

    // Parse logcat brief format: "W/MyTag(1234): message"
    const m = line.match(/^([VDIWEFS])\/([^(]+)\(\s*(\d+)\):\s(.*)$/);
    if (m) {
      const [, level, tag, pid, msg] = m;
      const severity = mapLevel(level);
      lastLevel = level; lastTag = tag.trim(); lastPid = pid;

      // Detect start of Java stack trace
      if (msg.includes('AndroidRuntime') && msg.includes('FATAL EXCEPTION')) {
        stackBuffer = msg;
        continue;
      }
      if (stackBuffer && (msg.trim().startsWith('at ') || msg.trim().startsWith('Caused by:'))) {
        stackBuffer += '\n' + msg;
        continue;
      }
      if (stackBuffer && !msg.trim().startsWith('at ')) {
        // Flush stack buffer
        sendEvent({ type: 'error', severity: 'critical', message: 'FATAL EXCEPTION: ' + lastTag, stack: parseAndroidStack(stackBuffer), data: { tag: lastTag, pid: lastPid }, tags: ['crash', 'fatal'] });
        stackBuffer = '';
      }

      sendEvent({
        type: severity === 'error' || severity === 'critical' ? 'error' : 'console',
        severity,
        message: `[${tag.trim()}/${pid}] ${msg}`,
        data: { logcat_tag: tag.trim(), logcat_level: level, pid },
        tags: ['android', 'logcat'],
      });
    } else {
      // Raw line (might be continuation of javash stack)
      console.log(line);
    }
  }
});

adb.stderr.on('data', (data) => {
  const msg = data.toString().trim();
  if (msg.includes('error:')) {
    console.error('[ADB ERROR]', msg);
    console.log('\nTips:');
    console.log('  • Make sure adb is in PATH (install Android Platform Tools)');
    console.log('  • Enable USB Debugging on device: Settings → Developer Options → USB Debugging');
    console.log('  • Or start an emulator: emulator -avd <name>');
    console.log('  • Verify: adb devices');
  }
});

adb.on('close', (code) => {
  console.log('\nADB bridge closed (code:', code, ')');
});

sendEvent({ type: 'connect', severity: 'info', message: 'ADB Bridge started — filtering: ' + (packageName || 'all'), tags: ['connect'] });
