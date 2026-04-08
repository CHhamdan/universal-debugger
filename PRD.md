# FlowGuard — Product Requirements Document (PRD)
**Version:** 1.0  
**Created:** 2026-04-08  
**Status:** Draft → Approved

---

## 1. Overview

### 1.1 Product Name
**FlowGuard** — Universal Debug Agent & Auto-Flow Intelligence System

### 1.2 Problem Statement
Developers waste hours of time manually debugging apps and websites:
- Clicking every button to find broken flows
- Reading cryptic error logs across multiple tools
- Repeating the same checks after every code change
- Using 5+ separate tools (Sentry, LogRocket, Playwright, Percy, Chrome DevTools) that don't talk to each other
- No single tool works across different languages (JS, Python, Java, Swift, Rust)
- No tool auto-explores the app like a human tester would

### 1.3 Vision
FlowGuard is the **one universal tool** that every developer injects once — and it handles everything automatically:
- Live error streaming to terminal (any language, any platform)
- Auto-exploring every screen and flow without manual effort
- Visual similarity detection to skip duplicate screens
- AI-powered bug detection and fix suggestions
- Works across web, mobile (Android/iOS), desktop (Electron), browser extensions, backend (Node.js, Python, etc.)

### 1.4 Target Users
- Frontend developers (React, Vue, Svelte, Vanilla JS)
- Backend developers (Node.js, Python, Java, Go, Rust)
- Mobile developers (Android/Kotlin, iOS/Swift, React Native)
- QA engineers doing manual regression testing
- Solo developers and indie hackers who can't afford a QA team
- Dev teams doing rapid iteration and CI/CD pipelines

---

## 2. Goals & Non-Goals

### 2.1 Goals
- ✅ **Universal**: Works with any language, any framework, any app type
- ✅ **Zero-config**: Inject one script / one package / one command — done
- ✅ **Real-time**: All events stream to terminal + dashboard instantly via WebSocket
- ✅ **Auto-exploration**: Playwright-powered BFS crawler explores entire app automatically
- ✅ **Visual intelligence**: Screenshot + DOM similarity detection avoids duplicate work
- ✅ **AI-enhanced**: Fix suggestions, anomaly detection, automatic regression alerts
- ✅ **Privacy-safe**: Runs 100% locally, no data sent to external servers
- ✅ **Open source friendly**: MIT license, self-hostable

### 2.2 Non-Goals (v1.0)
- ❌ Not a production monitoring tool (use Sentry for that)
- ❌ Not a full load testing system (use k6 for that)
- ❌ Not a security penetration testing tool
- ❌ No cloud-hosted SaaS offering in v1 (local only)

---

## 3. Features & Requirements

### 3.1 Module 1 — Universal Agent / SDK Layer

**Requirement:** FlowGuard must have a thin adapter for every major language/platform that sends a unified event schema to the FlowGuard Hub.

#### 3.1.1 Web Agent (JavaScript)
- Injected via `<script src="flowguard-agent.js">` OR `import 'flowguard'`
- Captures:
  - `window.onerror` — JS runtime errors
  - `window.onunhandledrejection` — unhandled promise rejections
  - Console override: `log`, `warn`, `error`, `info`, `debug`
  - `fetch()` and `XMLHttpRequest` interception — URL, method, status, duration, response body (truncated)
  - `document.addEventListener('click')` — element, selector, text
  - DOM Mutation Observer — node additions/removals, attribute changes
  - Route changes — `popstate`, `hashchange`, SPA router hooks
  - Performance timing — LCP, FID, CLS, TTFB, long tasks >50ms
  - Memory usage — heap size, DOM node count, event listener count
  - `localStorage` / `sessionStorage` / cookie change tracking
  - WebSocket frames (in/out) if app uses WS
  - Failed asset loads (`<img>`, `<script>`, `<link>` error events)
  - Rage click detection (3+ clicks on same element in <1s)
  - Dead click detection (click → no DOM change after 300ms)
  - Shadow DOM and iframe content inspection
  - WebWorker message monitoring
  - Service Worker lifecycle events

#### 3.1.2 Node.js Agent
- `require('flowguard/node')` or `import 'flowguard/node'`
- Captures: `process.uncaughtException`, `unhandledRejection`, `console.*`, `http/https` requests, file I/O errors, process CPU/memory
- Auto-instruments: Express, Fastify, Koa middleware (request/response logging)

#### 3.1.3 Python SDK
- `pip install flowguard`
- `import flowguard; flowguard.init()`
- Captures: `sys.excepthook`, logging module hook, `requests` library wrapper, Django/Flask middleware
- Context manager: `with flowguard.trace('checkout_flow'):`
- Decorator: `@flowguard.watch`

#### 3.1.4 Android / Java / Kotlin Agent
- Gradle plugin: `apply plugin: 'flowguard'`
- ADB Bridge: connects to `adb logcat` and streams filtered logs
- Captures: `Thread.UncaughtExceptionHandler`, `OkHttp` interceptor, `Retrofit` error observer, ANR detection, crash stack traces
- Works on emulator AND real device

#### 3.1.5 iOS / Swift Agent
- Swift Package Manager: `import FlowGuard`
- Captures: `NSException`, `URLSession` wrapper, SwiftUI view lifecycle, crash logs
- Connects via local WebSocket to FlowGuard Hub

#### 3.1.6 Browser Extension Agent
- Manifest V3 compatible
- Content script: same as web agent
- Background service worker: captures extension errors, message passing, storage changes
- Popup/sidepanel monitoring

#### 3.1.7 Electron App Agent
- NPM package for both main process and renderer process
- Main process: IPC monitoring, native crashes, Node.js errors
- Renderer: same as web agent

#### 3.1.8 CLI / Rust / Go / C++ Agents (Lightweight)
- HTTP POST client — fires events to FlowGuard hub on error/log/metric
- Rust: `flowguard::init!()` macro
- Go: `flowguard.Init()` with goroutine panic recovery
- C++: Header-only lib with signal handlers

---

### 3.2 Module 2 — FlowGuard Hub (Server)

**Requirement:** Central event router that receives from all agents and routes to terminal, dashboard, and storage.

- **WebSocket server** (port 3800): receives from agents, broadcasts to dashboard
- **REST API** (port 3801): serves history, session data, flow graph
- **Event Router**: categorizes by type, severity, source language, session
- **Language-Smart Stack Parser**: Python tracebacks, Java stack traces, Rust panics, Go goroutine dumps — all parsed into unified format
- **Session Correlator**: links frontend event with corresponding backend event using shared `session_id`
- **Event Store**: JSON-based storage, queryable, auto-rotates after 7 days
- **Similarity Engine**: DOM structural hash + pixel diff comparison
- **Throttle / Dedup Engine**: merges duplicate errors (same stack, same file/line) within 5s window
- **Security Leak Hunter**: scans log content for patterns matching API keys, passwords, PII (credit cards, emails, SSNs)
- **Terminal Printer**: Color-coded, icon-prefixed, formatted output

---

### 3.3 Module 3 — Auto-Explorer (Playwright)

**Requirement:** Headless browser that automatically explores every screen and flow of a web app.

- BFS (breadth-first) crawling strategy — all elements on current screen before going deeper
- Smart element selectors: `button`, `a[href]`, `[role="button"]`, `input[type="submit"]`, `[onclick]`, `[data-action]`
- **Loop detection**: DOM structural hash → skip if seen before
- **Depth limiter**: configurable (default: 5 levels)
- **Similarity skip**: if two screens are >90% similar → skip, mark as duplicate
- **State capture per screen**: screenshot, DOM HTML, URL, timestamp
- **Flow graph builder**: directed graph of state transitions
- **Error collection**: any JS error during exploration is recorded with screen context
- **Smart back-navigation**: uses hash comparison to verify successful back-navigate
- **Form fill simulator**: fills text inputs with test data before clicking submit
- **Auth-aware**: supports pre-login script (inject cookies/token before starting)
- **Mobile viewport simulation**: can run in iPhone/Android viewport
- **Configurable via CLI**: `flowguard explore https://myapp.com --depth=5 --viewport=mobile`

---

### 3.4 Module 4 — AI Intelligence Layer

**Requirement:** AI-powered analysis on top of raw debug data.

- **AI Fix Suggestion**: On error capture, sends stack trace + 10-line code context to local LLM (Ollama) or API → prints fix suggestion in terminal
- **Anomaly Detector**: ML-based baseline (after 5 runs) → alerts when new/unusual patterns appear
- **Auto Regression Diff**: Compares current session vs last session → highlights NEW errors introduced since last run
- **Flow Anomaly**: If a known good flow (e.g., Login → Dashboard) breaks, immediate alert with diff
- **Breadcrumb Analyzer**: Looks at events before a crash and suggests likely cause

---

### 3.5 Module 5 — Dashboard UI

**Requirement:** Beautiful, real-time debug dashboard accessible at `http://localhost:3802`.

#### Panels:
1. **Live Terminal**: Color-coded event stream. Filter by type, level, source language
2. **Network Waterfall**: Timeline bar chart of all API calls (like Chrome DevTools Network tab)
3. **Flow Graph**: Visual directed graph of explored screens. Click node to see screenshot + DOM
4. **Screenshot Gallery**: Grid of all captured screens. Side-by-side diff on select
5. **Error Timeline**: Chronological error list. Stack trace expand. AI fix button
6. **State Time-Travel**: Slider showing localStorage/sessionStorage state at each point in time
7. **Session Replay**: `rrweb`-powered pixel-perfect UI replay of a session
8. **Remote REPL**: Type JS/commands, executed in connected browser/app instantly
9. **Network Mocker**: Toggle force-errors or delays on API endpoints without touching backend
10. **Multi-Source View**: Side-by-side frontend + backend logs, time-synchronized
11. **Distributed Trace View**: A single user action → traced through frontend → backend → database, full chain timeline
12. **Accessibility Ghost**: Overlay on screenshots showing missing labels, poor contrast elements
13. **Memory Chart**: Real-time graph of JS heap, DOM node count, event listener count
14. **Custom Breakpoints**: Set conditions (e.g., "API status 500 on /checkout") → FlowGuard pauses and highlights

---

### 3.6 Module 6 — CI/CD Integration

**Requirement:** FlowGuard runs automatically on every deploy.

- **GitHub Actions workflow**: `uses: flowguard/action@v1` — runs auto-explorer on PR preview URL
- **Pre-commit hook**: Runs quick sanity check before commit
- **Slack / Discord webhook**: Post error summary after each run
- **HTML Report Generator**: Generates static report (screenshots, errors, flow graph) as build artifact
- **Exit codes**: `0` = clean, `1` = errors found, `2` = regressions detected (useful for blocking bad deploys)

---

## 4. Universal Event Schema

All agents — regardless of language — send the same JSON structure:

```json
{
  "fg_version": "1.0",
  "session_id": "uuid-v4",
  "source": "web | node | python | android | ios | electron | extension | rust | go",
  "runtime": "Chromium 120 | CPython 3.11 | Android 14 | Node 20",
  "app_id": "my-app-name",
  "timestamp": 1712570000000,
  "sequence": 42,
  "type": "error | log | api | click | dom | route | perf | crash | storage | ws_frame | worker | a11y",
  "severity": "debug | info | warn | error | critical",
  "message": "Uncaught TypeError: Cannot read properties of null",
  "stack": "at checkout.js:142:5\n  at ...",
  "context": {
    "url": "https://app.com/checkout",
    "route": "/checkout",
    "user_agent": "...",
    "viewport": "1440x900",
    "language": "en-US"
  },
  "data": {
    "element": "<button id='pay-btn'>Pay Now</button>",
    "api_url": "/api/checkout",
    "api_status": 500,
    "api_duration_ms": 234,
    "dom_hash": "a3f2c1d9",
    "memory_heap_mb": 45.2,
    "previous_state": "{}",
    "new_state": "{\"cart\": []}"
  },
  "tags": ["checkout", "payment", "critical-path"],
  "ai_fix": null
}
```

---

## 5. Technical Stack

| Layer | Technology |
|-------|-----------|
| Agent (Web) | Vanilla JS (zero dependencies, <5KB gzip) |
| Agent (Node) | TypeScript, native Node.js APIs |
| Agent (Python) | Pure Python stdlib |
| Agent (Android) | Kotlin + OkHttp interceptor |
| Hub Server | Node.js + Express + `ws` |
| Similarity Engine | `pixelmatch` + structural DOM hashing |
| Auto-Explorer | Playwright (Chromium) |
| Session Replay | `rrweb` |
| AI Layer | Ollama (local) OR OpenAI / Gemini API |
| Dashboard | Vanilla HTML/CSS/JS (no framework) |
| Terminal Output | `chalk` + custom formatter |
| CI Integration | GitHub Actions YAML |
| Storage | JSON files + optional SQLite |

---

## 6. Success Metrics

| Metric | Target |
|--------|--------|
| Time to first event in terminal | < 2 seconds after injecting agent |
| Auto-explorer coverage | > 80% of clickable elements explored |
| False positive rate on error dedup | < 5% |
| Dashboard load time | < 1 second |
| Memory overhead of web agent | < 2MB heap |
| Agent bundle size | < 15KB gzip |
| Similarity detection accuracy | > 95% |

---

## 7. Milestones

| Phase | Deliverable | Priority |
|-------|------------|----------|
| **Phase 1 — Core** | Web Agent + Hub + Terminal Printer | 🔴 P0 |
| **Phase 1 — Core** | Node.js Agent | 🔴 P0 |
| **Phase 1 — Core** | Dashboard (Terminal + Network + Error panels) | 🔴 P0 |
| **Phase 2 — Explorer** | Playwright Auto-Explorer + Flow Graph | 🟠 P1 |
| **Phase 2 — Explorer** | Screenshot Gallery + Similarity Engine | 🟠 P1 |
| **Phase 3 — Universal** | Python SDK | 🟡 P2 |
| **Phase 3 — Universal** | Android ADB Bridge + Kotlin Agent | 🟡 P2 |
| **Phase 3 — Universal** | Browser Extension Agent | 🟡 P2 |
| **Phase 4 — AI** | AI Fix Suggestion + Regression Diff | 🟢 P3 |
| **Phase 4 — AI** | Session Replay (rrweb) + Remote REPL | 🟢 P3 |
| **Phase 5 — CI/CD** | GitHub Actions + HTML Report | 🔵 P4 |
| **Phase 5 — CI/CD** | iOS Agent + Rust/Go Agents | 🔵 P4 |

---

## 8. Open Questions / Decisions

- [ ] Should the AI fix suggestion use a local Ollama model (private) or cloud API (faster)?
- [ ] Should FlowGuard support a cloud sync mode for team sharing in v2?
- [ ] Should the dashboard have authentication (login) for team use?
- [ ] Should Android ADB bridge use `adb logcat` or a compiled APK agent embedded at build time?
