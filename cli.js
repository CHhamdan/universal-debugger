#!/usr/bin/env node
/**
 * FlowGuard CLI
 * Usage:
 *   flowguard server              — start hub + dashboard
 *   flowguard explore <url>       — run auto-explorer
 *   flowguard adb [--package=com.app] — start Android ADB bridge
 *   flowguard report [session-id] — generate HTML report
 *   flowguard help                — show help
 */
'use strict';
const path = require('path');
const { execSync, spawn } = require('child_process');

const [,, command, ...rest] = process.argv;

const commands = {
  server() {
    console.log('\n🛡️  Starting FlowGuard Hub + Dashboard...\n');
    const proc = spawn(process.execPath, [path.join(__dirname, 'server', 'index.js')], {
      stdio: 'inherit',
      env: { ...process.env },
    });
    proc.on('close', code => process.exit(code));
  },

  explore() {
    const url = rest.find(a => !a.startsWith('--')) || '';
    if (!url) {
      console.error('Usage: flowguard explore <url> [--depth=5] [--viewport=mobile]');
      process.exit(1);
    }
    console.log(`\n🛡️  Starting FlowGuard Auto-Explorer → ${url}\n`);
    const proc = spawn(process.execPath, [path.join(__dirname, 'explorer', 'auto-explorer.js'), ...rest], {
      stdio: 'inherit',
    });
    proc.on('close', code => process.exit(code));
  },

  adb() {
    console.log('\n🛡️  Starting FlowGuard ADB Bridge...\n');
    const proc = spawn(process.execPath, [path.join(__dirname, 'sdk', 'android', 'adb-bridge.js'), ...rest], {
      stdio: 'inherit',
    });
    proc.on('close', code => process.exit(code));
  },

  async report() {
    const EventStore = require('./server/event-store');
    const ReportGenerator = require('./server/report-generator');
    const fs = require('fs');
    const store = new EventStore();
    const sessions = store.listSessions();
    if (!sessions.length) { console.log('No sessions found. Run the server and inject the agent first.'); return; }
    const sid = rest[0] || sessions[0].session_id;
    console.log(`\nGenerating report for session: ${sid}...`);
    const html = await ReportGenerator.generate(sid, store);
    const outPath = path.join(__dirname, 'data', 'reports', `report-${sid.slice(0, 20)}.html`);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, html);
    console.log(`\n✅ Report saved to: ${outPath}`);
    try { execSync(`start "" "${outPath}"`, { stdio: 'ignore' }); } catch (e) {}
  },

  help() {
    console.log(`
🛡️  FlowGuard — Universal Debug Agent

Commands:
  server                    Start FlowGuard hub + dashboard (http://localhost:3800)
  explore <url>             Auto-explore all flows in a web app
  adb [--package=com.app]  Stream Android logcat to FlowGuard
  report [session-id]       Generate HTML report for a session
  help                      Show this message

Options for explore:
  --depth=5                 Max crawl depth (default: 5)
  --viewport=mobile         Use mobile viewport (390x844)
  --cookies=cookies.json    Load auth cookies before crawling
  --token=xxx               Set Authorization Bearer token

Environment Variables:
  FLOWGUARD_HUB             Hub URL (default: http://localhost:3800)
  FLOWGUARD_APP_ID          App name for grouping events
  FLOWGUARD_AI_PROVIDER     AI provider: ollama | openai | gemini
  OPENAI_API_KEY            OpenAI API key (if using openai provider)
  GEMINI_API_KEY            Gemini API key (if using gemini provider)

Agent Injection (Web):
  <script src="http://localhost:3800/agent/flowguard-agent.js"></script>

Node.js:
  require('./sdk/node/flowguard-node') // at top of entry file

Python:
  import flowguard; flowguard.init()

Android:
  flowguard adb --package=com.example.app

Browser Extension:
  Load sdk/extension/ as unpacked extension in Chrome
`);
  },
};

const cmd = commands[command];
if (!cmd) {
  if (command) console.error(`Unknown command: ${command}`);
  commands.help();
  if (command) process.exit(1);
} else {
  Promise.resolve(cmd()).catch(e => { console.error(e); process.exit(1); });
}
