<div align="center">

<img src="flowguard-banner.jpg" alt="FlowGuard — Universal Debugger App" width="520" style="border-radius:12px"/>

<br/>

# FlowGard — Universal Debugger

**The open-source debugging terminal for every language, IDE, and AI agent.**

[![MIT License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18.0-brightgreen.svg)](https://nodejs.org)
[![Open Source](https://img.shields.io/badge/Open%20Source-%E2%9D%A4-red.svg)](https://github.com/yourusername/flowguard)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)
[![Dashboard](https://img.shields.io/badge/dashboard-localhost%3A3800-5865F2.svg)](http://localhost:3800)
[![Stars](https://img.shields.io/github/stars/yourusername/flowguard?style=social)](https://github.com/yourusername/flowguard)

**`universal-debugger`  `debug-terminal`  `ai-debugging`  `live-error-monitor`  `ide-debugger`  `app-debugger`  `flowguard`**

> Inject one snippet. See every error, network call, and performance event **live** in your terminal and browser dashboard — from any app, any platform, any language.

</div>

---

## 🔍 What Is FlowGard?

**FlowGard** is a **universal, open-source debugging hub** that runs locally and collects real-time telemetry from anything you connect to it — web apps, Android APKs, VS Code extensions, Node.js servers, Python scripts, and even AI agents.

You inject a tiny agent (one line of code), and FlowGard captures:

- 🔴 **Errors & Crashes** — with full stack traces
- 🌐 **Network Requests** — latency, status codes, payloads
- 🧠 **AI Agent Actions** — what your agent did and why it failed
- 📊 **Performance Metrics** — memory, CPU, render timing
- 🔄 **App State / Flow** — user paths and state transitions
- 📸 **Screenshots** — UI snapshots on error

---

## 📊 How It Works — Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                      YOUR APPS & TOOLS                          │
│                                                                 │
│  🌐 Web App   📱 Android   🤖 AI Agent   ⚙️ Backend   🧩 VSCode  │
│       │            │            │             │           │     │
│  <script>     SDK (JS)    HTTP POST      require()   Extension │
└───────┬────────────┬────────────┬─────────────┬───────────┬────┘
        │            │            │             │           │
        └────────────┴────────────┴─────────────┴───────────┘
                                  │
                    WebSocket / HTTP  (port 3800)
                                  │
                                  ▼
┌─────────────────────────────────────────────────────────────────┐
│                  FLOWGARD HUB  (:3800)                          │
│                                                                 │
│  ┌──────────────┐  ┌──────────────┐  ┌────────────────────┐   │
│  │  WS Agent    │  │  REST API    │  │  Event Store       │   │
│  │  (:3800/ws)  │  │  /api/*      │  │  data/events.jsonl │   │
│  └──────────────┘  └──────────────┘  └────────────────────┘   │
│                                                                 │
│  ┌──────────────┐  ┌──────────────┐  ┌────────────────────┐   │
│  │  AI Engine   │  │  Screenshot  │  │  Report Generator  │   │
│  │  (Ollama /   │  │  Store       │  │  /api/report/:id   │   │
│  │   GPT/Gemini)│  │  data/imgs/  │  │                    │   │
│  └──────────────┘  └──────────────┘  └────────────────────┘   │
└───────────────────────────────┬─────────────────────────────────┘
                                │
                   WebSocket Dashboard Push
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────┐
│          BROWSER DASHBOARD  (http://localhost:3800)             │
│                                                                 │
│  [Network] [Flow] [Problems] [Memory] [Logs] [AI Fix] [Report]  │
└─────────────────────────────────────────────────────────────────┘
```

---

## 📈 Dashboard Panels

```
╔═══════════════╦═══════════════╦═══════════════╦═══════════════╗
║   NETWORK     ║    ERRORS     ║    MEMORY     ║   TIMELINE    ║
║               ║               ║               ║               ║
║  GET /api  ●  ║  TypeError ●  ║  JS Heap      ║  ████░░░ 72% ║
║  200  12ms    ║  line 47      ║  ████─── 45MB ║               ║
║               ║               ║               ║  req/s: 142   ║
║  POST /auth ● ║  404 /users ● ║  External     ║  err/s: 0.1   ║
║  401  5ms     ║  component.js ║  ██──────18MB ║               ║
╠═══════════════╬═══════════════╬═══════════════╬═══════════════╣
║   FLOW MAP    ║   SESSIONS    ║   AI FIX      ║   CONSOLE     ║
║               ║               ║               ║               ║
║  login ──► ●  ║  user-a3f  ●  ║  ► Analyzing  ║  [info] boot  ║
║  cart  ──► ●  ║  user-c91  ●  ║  ► Fix found  ║  [warn] slow  ║
║  checkout     ║  3 active     ║  Apply? [Y]   ║  [err] crash  ║
╚═══════════════╩═══════════════╩═══════════════╩═══════════════╝
```

---

## ⚡ Quick Start (30 seconds)

```bash
# 1. Clone
git clone https://github.com/yourusername/flowguard
cd flowguard

# 2. Install
npm install

# 3. Run
npm start
# → FlowGard hub live at http://localhost:3800

# 4. Load demo data (optional)
node test-panels.js
```

Open **http://localhost:3800** in your browser. Done. ✅

---

## 🔌 Connect Anything — All Injection Methods

### 🌐 Web App (HTML / React / Vue / Next.js / Angular)

Drop this **one line** in your `<head>` or `index.html`:

```html
<script src="http://localhost:3800/agent/web.js"
        data-source="my-frontend"
        data-session="user-123">
</script>
```

**Or for React/Next.js:**
```js
// app.js or _app.tsx
import { useEffect } from 'react';

useEffect(() => {
  const s = document.createElement('script');
  s.src = 'http://localhost:3800/agent/web.js';
  s.dataset.source = 'my-react-app';
  document.head.appendChild(s);
}, []);
```

---

### ⚙️ Node.js / Express / Fastify Backend

```js
// One line at the top of your server file
require('http://localhost:3800/agent/node')({
  hub: 'http://localhost:3800',
  source: 'my-api-server',
  session: `server-${process.pid}`
});
```

**Or install the local agent:**
```bash
# Copy agent to your project
cp /path/to/flowguard/agent/flowguard-node.js ./

# In your server.js
require('./flowguard-node')({ hub: 'http://localhost:3800', source: 'api' });
```

---

### 🐍 Python (Flask / FastAPI / Django / Script)

```python
# flowguard_agent.py — paste at top of your app
import requests, sys, traceback, threading, time

FLOWGUARD_HUB = "http://localhost:3800"
SOURCE = "my-python-app"

def emit(event_type, data):
    try:
        requests.post(f"{FLOWGUARD_HUB}/api/ingest", json={
            "type": event_type, "source": SOURCE,
            "session": "py-session-1", "data": data
        }, timeout=1)
    except: pass

# Capture all exceptions
_orig_hook = sys.excepthook
def _hook(t, v, tb):
    emit("error", {"message": str(v), "stack": "".join(traceback.format_tb(tb))})
    _orig_hook(t, v, tb)
sys.excepthook = _hook
```

---

### 📱 Android / React Native

**React Native** — add to your root `index.js`:
```js
import { NativeModules } from 'react-native';

const FlowGuard = {
  emit: async (type, data) => {
    await fetch('http://10.0.2.2:3800/api/ingest', { // 10.0.2.2 = localhost on Android emulator
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, source: 'android-app', session: 'rn-1', data })
    });
  }
};

// Track errors
ErrorUtils.setGlobalHandler((error, isFatal) => {
  FlowGuard.emit('error', { message: error.message, stack: error.stack, fatal: isFatal });
});
```

**Native Android (Kotlin):**
```kotlin
// FlowGuard.kt
object FlowGuard {
    fun emit(type: String, data: Map<String, Any>) {
        Thread {
            val url = URL("http://10.0.2.2:3800/api/ingest")
            val conn = url.openConnection() as HttpURLConnection
            conn.requestMethod = "POST"
            conn.setRequestProperty("Content-Type", "application/json")
            conn.doOutput = true
            val body = JSONObject(mapOf("type" to type, "source" to "android",
                "session" to "kotlin-1", "data" to data)).toString()
            conn.outputStream.write(body.toByteArray())
            conn.responseCode // trigger send
        }.start()
    }
}

// In your Application.onCreate()
Thread.setDefaultUncaughtExceptionHandler { _, e ->
    FlowGuard.emit("crash", mapOf("message" to e.message, "stack" to e.stackTraceToString()))
}
```

---

### 🧩 VS Code Extension

```js
// extension.js — activate()
const axios = require('axios');

const guard = {
  emit: (type, data) => axios.post('http://localhost:3800/api/ingest', {
    type, source: 'vscode-extension', session: 'ext-1', data
  }).catch(() => {})
};

// Track command errors
vscode.commands.registerCommand('myExt.run', async () => {
  try {
    await myCommand();
  } catch (err) {
    guard.emit('error', { message: err.message, stack: err.stack, command: 'myExt.run' });
  }
});
```

---

### 🤖 AI Agent Integration (Cursor / Claude / GPT / Windsurf)

#### Method 1 — Tell Your Agent in Plain English

Just say this to your AI agent:

```
Connect to FlowGard at http://localhost:3800 to monitor errors.
Use POST http://localhost:3800/api/ingest with JSON body:
{ "type": "error", "source": "my-agent", "session": "agent-1", "data": { "message": "..." } }

After every code change, check for errors by calling:
GET http://localhost:3800/api/sessions
Then GET http://localhost:3800/api/sessions/{id}/events?type=error

If errors found, call GET http://localhost:3800/api/ai-fix?session={id}
to get AI-powered fix suggestions.
```

#### Method 2 — MCP Config (Cursor / Windsurf / Continue)

Add to your `.cursor/mcp.json` or `~/.config/windsurf/mcp.json`:

```json
{
  "mcpServers": {
    "flowguard": {
      "command": "node",
      "args": ["path/to/flowguard/mcp-server.js"],
      "env": { "FLOWGUARD_HUB": "http://localhost:3800" }
    }
  }
}
```

#### Method 3 — Agent Prompt Template

Copy this into your agent system prompt or `.cursorrules`:

```
## FlowGard Debugging Protocol

You have access to FlowGard Universal Debugger at http://localhost:3800.

ALWAYS do this after writing or modifying code:
1. Check errors:
   GET http://localhost:3800/api/sessions
   GET http://localhost:3800/api/sessions/latest/events?type=error&limit=10

2. If errors found:
   GET http://localhost:3800/api/ai-fix?session=SESSION_ID
   Apply the suggested fix.

3. Emit your own events:
   POST http://localhost:3800/api/ingest
   Body: { "type": "agent-action", "source": "cursor-agent",
           "session": "dev", "data": { "action": "...", "file": "..." } }

4. View live dashboard: http://localhost:3800
5. Generate debug report: http://localhost:3800/api/report/SESSION_ID
```

---

## 🛠 All Commands

```bash
# ─── SERVER ───────────────────────────────────────────────
npm start                          # Start FlowGard hub on :3800
node server/index.js               # Same, explicit
FLOWGUARD_PORT=4000 npm start      # Custom port

# ─── DEMO DATA ────────────────────────────────────────────
node test-panels.js                # Inject 50+ demo events (all panels)

# ─── AI ENGINE ────────────────────────────────────────────
# Ollama (local, recommended)
FLOWGUARD_AI_PROVIDER=ollama npm start

# OpenAI
FLOWGUARD_AI_PROVIDER=openai \
OPENAI_API_KEY=sk-... npm start

# Google Gemini
FLOWGUARD_AI_PROVIDER=gemini \
GEMINI_API_KEY=... npm start

# ─── DASHBOARD URLS ───────────────────────────────────────
open http://localhost:3800                     # Main dashboard
open http://localhost:3800/inject.html         # Injection guide
open http://localhost:3800/api/report/SESSION  # Debug report

# ─── REST API ─────────────────────────────────────────────
curl http://localhost:3800/api/sessions                  # All sessions
curl http://localhost:3800/api/sessions/ID/events        # Events for session
curl http://localhost:3800/api/sessions/ID/flow          # Flow map
curl http://localhost:3800/api/connected-apps            # Connected apps
curl http://localhost:3800/api/ai-fix?session=ID         # AI fix suggestion
curl http://localhost:3800/api/report/ID                 # HTML report
curl http://localhost:3800/api/screenshots               # Screenshots list

# ─── EMIT CUSTOM EVENT (cURL) ─────────────────────────────
curl -X POST http://localhost:3800/api/ingest \
  -H "Content-Type: application/json" \
  -d '{"type":"error","source":"my-app","session":"s1","data":{"message":"Test error"}}'
```

---

## 📡 Full API Reference

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/sessions` | List all debug sessions |
| `GET` | `/api/sessions/:id` | Session details |
| `GET` | `/api/sessions/:id/events` | Raw events for session |
| `GET` | `/api/sessions/:id/flow` | Visual flow map data |
| `POST` | `/api/ingest` | Ingest event from any app |
| `POST` | `/api/ingest-screenshot` | Upload UI screenshot |
| `GET` | `/api/connected-apps` | List connected apps |
| `POST` | `/api/register-app` | Register app with FlowGard |
| `GET` | `/api/ai-fix` | AI-generated fix suggestions |
| `GET` | `/api/report/:id` | Generate printable HTML report |
| `GET` | `/api/screenshots` | List captured screenshots |
| `WS` | `/agent` | WebSocket for app agents |
| `WS` | `/dashboard` | WebSocket for browser dashboard |

---

## 📋 What Gets Captured

| Category | Events Tracked |
|----------|----------------|
| **Errors** | JS exceptions, unhandled rejections, crashes |
| **Network** | XHR, fetch, Axios — method, URL, status, latency |
| **Performance** | Page load, FID, CLS, LCP, memory usage |
| **Console** | log, warn, error, debug with file/line |
| **User Flow** | Click events, navigation, state transitions |
| **AI Actions** | Agent decisions, tool calls, outcomes |
| **Screenshots** | UI snapshots on error or event |
| **WebSocket** | Real-time message tracking |
| **Auth Events** | Login/logout, token refresh, failures |
| **API Server** | Express/Fastify request/response logging |
| **Custom** | Any JSON payload you POST to `/api/ingest` |

---

## 🧠 AI Fix Panel

When an error occurs, click **"AI Fix"** in the dashboard or call the API:

```bash
curl http://localhost:3800/api/ai-fix?session=YOUR_SESSION_ID
```

FlowGard will:
1. Collect the error + stack trace + surrounding events
2. Send context to your AI provider (Ollama / OpenAI / Gemini)
3. Return a structured fix suggestion with code patch

**Supported AI providers:**
- 🟢 **Ollama** (local, free, private) — `llama3`, `deepseek-coder`, `codestral`
- 🔵 **OpenAI** — `gpt-4o`, `gpt-4-turbo`
- 🔴 **Google Gemini** — `gemini-1.5-pro`

---

## 🗂 Project Structure

```
flowguard/
├── server/
│   ├── index.js              # Main Express + WebSocket server
│   ├── event-store.js        # JSONL event persistence
│   ├── ai-engine.js          # Ollama / OpenAI / Gemini adapter
│   ├── report-generator.js   # HTML report builder
│   ├── security-scanner.js   # Security event detector
│   ├── stack-parser.js       # Error stack trace parser
│   └── session-correlator.js # Session management
├── dashboard/
│   ├── index.html            # Main dashboard UI
│   ├── inject.html           # Injection guide
│   ├── dashboard.css         # Styles + theme engine
│   ├── dashboard.js          # Dashboard WebSocket + panels
│   ├── dashboard-features.js # AI fix, reports, charts
│   └── flowguard-icon.svg    # App icon
├── agent/
│   └── flowguard-node.js     # Node.js agent (self-monitoring)
├── data/
│   ├── flows/                # Flow graph data per session
│   └── screenshots/          # PNG captures
├── test-panels.js            # Demo data injector
├── package.json
└── README.md
```

---

## 🌍 Platform Support

| Platform | Method | Setup Time |
|----------|--------|-----------|
| Web / HTML | `<script>` tag | **5 seconds** |
| React / Vue / Angular | `useEffect` hook | **30 seconds** |
| Next.js | `_app.tsx` | **30 seconds** |
| Node.js / Express | `require()` | **10 seconds** |
| Python | Copy 15-line snippet | **1 minute** |
| React Native | `ErrorUtils` hook | **2 minutes** |
| Android (Kotlin) | `FlowGuard.kt` class | **5 minutes** |
| VS Code Extension | `axios.post()` | **2 minutes** |
| Chrome Extension | `fetch()` in background.js | **2 minutes** |
| Electron App | `require()` in main.js | **1 minute** |
| Deno | `fetch()` | **1 minute** |
| Go | `http.Post()` | **2 minutes** |
| Rust | `reqwest::post()` | **5 minutes** |
| AI Agent (Cursor) | `.cursorrules` file | **1 minute** |
| AI Agent (Claude) | System prompt | **30 seconds** |

---

## 🤝 Connect Your AI Agent — Quick Reference

```
┌────────────────────────────────────────────────────────┐
│           TELL YOUR AI AGENT THIS:                     │
├────────────────────────────────────────────────────────┤
│                                                        │
│  "Use FlowGard at http://localhost:3800                │
│                                                        │
│   Check errors:  GET /api/sessions                     │
│   Get events:    GET /api/sessions/ID/events           │
│   AI fix:        GET /api/ai-fix?session=ID            │
│   Send error:    POST /api/ingest                      │
│   View report:   GET /api/report/ID                    │
│                                                        │
│   Body format for POST /api/ingest:                    │
│   {                                                    │
│     type: 'error',                                     │
│     source: 'my-agent',                               │
│     session: 'dev',                                    │
│     data: { message: '...', stack: '...' }            │
│   }"                                                   │
└────────────────────────────────────────────────────────┘
```

---

## 🔧 Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `FLOWGUARD_PORT` | `3800` | Hub port |
| `FLOWGUARD_AI_PROVIDER` | `ollama` | `ollama` / `openai` / `gemini` |
| `OLLAMA_URL` | `http://localhost:11434` | Ollama endpoint |
| `OPENAI_API_KEY` | — | OpenAI API key |
| `GEMINI_API_KEY` | — | Google Gemini key |
| `OLLAMA_MODEL` | `llama3` | Model for AI fix |

---

## 🤲 Contributing

```bash
# Fork → Clone → Branch → Code → PR
git clone https://github.com/yourusername/flowguard
git checkout -b feature/my-feature
# ... make changes ...
git push origin feature/my-feature
# Open a Pull Request on GitHub
```

All contributions welcome — new agent adapters, UI improvements, AI integrations, docs, translations.

---

## 📄 License

**MIT** — Free for personal and commercial use.

---

<div align="center">
  <img src="flowguard-banner.jpg" alt="FlowGuard" width="200" style="border-radius:8px"/>
  <br/>
  <b>FlowGard — Universal Debugger App</b><br/>
  <sub>Built for developers who ship fast and debug faster</sub><br/><br/>

  **Keywords:** `universal debugger` · `debug terminal` · `live error monitor` · `ai debugging tool` · `open source debugger` · `ide debugger` · `app debugger` · `flowguard` · `debug dashboard` · `error tracker` · `crash reporter` · `websocket debug` · `agent debugger`
</div>
