# FlowGuard — Reverse-Engineered Task List
**Last Audited:** 2026-04-08 (full code read of every file)
**Approach:** Read actual source → mark what truly works → list what's missing

---

## ✅ VERIFIED WORKING (Reverse Engineered — Code Confirmed)

### Hub Server (`server/index.js`)
- [x] Express HTTP server on port 3800
- [x] WebSocket `/agent` path — **FIXED: noServer + manual upgrade router** (was broken, both /agent and /dashboard get connections now)
- [x] WebSocket `/dashboard` path — **FIXED same as above**
- [x] `POST /ingest` — batch event ingestion for Node.js/Python agents
- [x] `GET /api/sessions` — list all sessions with metadata
- [x] `GET /api/sessions/:id/events` — filtered event query
- [x] `GET /api/sessions/:id/flow` — load explorer flow graph
- [x] `GET /api/sessions/:id/export` — JSON download
- [x] `GET /api/events` — recent events across all sessions
- [x] `GET /api/screenshots` + static file serving
- [x] `GET /api/stats` — agent count, error totals
- [x] `GET /api/report/:id` — generate + serve HTML report
- [x] `POST /api/repl` — forward JS to connected agent
- [x] `POST /api/mock` — push mock rules to agents
- [x] `POST /api/ai-fix` — call AI engine + emit fix event
- [x] `GET /agent/flowguard-agent.js` — serve agent script via HTTP
- [x] REPL result relay: agent → hub → dashboard WebSocket
- [x] Event pipeline: parse → security scan → dedup → store → terminal print → broadcast dashboard
- [x] CORS enabled

### Event Store (`server/event-store.js`)
- [x] JSONL file per session (`data/events/<session_id>.jsonl`)
- [x] Session index with count, timestamps, error/warn counts, sources
- [x] Append-only write (fast)
- [x] Query by type, severity, limit
- [x] Cross-session recent events query
- [x] Auto-cleanup sessions older than 7 days (runs hourly)

### Web Agent (`agent/flowguard-agent.js` — 28KB)
- [x] Session ID, sequence counter, event batcher (60ms window)
- [x] WebSocket reconnect with exponential backoff
- [x] **ws.onmessage** — receives REPL + mock commands from hub
- [x] REPL execution in browser context (sync + promise support)
- [x] Network Mocker — intercepts fetch() based on push rules, supports delay + custom status
- [x] JS errors (`window.onerror` + `unhandledrejection`)
- [x] Console override (log/warn/error/info/debug)
- [x] fetch() interceptor with status + duration
- [x] XMLHttpRequest interceptor
- [x] Click tracker + rage click (3 clicks <900ms) + dead click (no DOM change in 350ms)
- [x] DOM Mutation Observer + render storm (>50 mutations/s)
- [x] Route change (popstate, hashchange, pushState, replaceState, title mutation)
- [x] Performance observer (LCP, FID, CLS, long tasks >50ms)
- [x] Memory tracker (heap MB + DOM node count, every 15s)
- [x] Storage tracker (localStorage + sessionStorage setItem/removeItem)
- [x] Failed asset loader (img, script, link, video errors)
- [x] WebSocket frame monitor (skips FlowGuard's own WS)
- [x] Web Worker error monitor
- [x] Service Worker lifecycle tracker
- [x] Accessibility audit (missing labels on interactive elements)
- [x] Security leak scanner (10 patterns: AWS, JWT, Bearer token, private key, passwords, email, credit card, SSN, Supabase, Firebase)
- [x] Breadcrumb buffer (last 50 events attached to crash events)
- [x] `window.FlowGuard` public API

### Node.js Agent (`agent/node/flowguard-node.js`)
- [x] uncaughtException + unhandledRejection hooks
- [x] Console override
- [x] HTTP/HTTPS outgoing request interceptor (url, method, status, duration)
- [x] Express middleware export
- [x] CPU + memory reporter (every 15s)
- [x] HTTP POST event sender (no external deps)

### Dashboard (`dashboard/`)
- [x] Dark pro theme — header, filter bar, split layout
- [x] Live Terminal — color-coded by type + severity, all 20+ event types
- [x] Filter tabs (All / Errors / Warns / API / Clicks / Routes / Perf / Security / Workers / A11y)
- [x] Search input (realtime filter across message, type, source, route)
- [x] Pause + Auto-scroll toggle
- [x] Error Timeline — cards with stack, badge, AI Fix button, Copy button
- [x] Network Waterfall — duration bars, status colors
- [x] Flow Graph — canvas renderer, loads from explorer sessions
- [x] Screenshots gallery — grid + lightbox
- [x] Remote REPL — terminal style, up/down history, WS execution
- [x] Network Mocker — add/toggle/delete rules, pushed to agent instantly
- [x] Memory Chart — canvas line graph with gradient
- [x] Stats bar (errors / warns / APIs / events / leaks counters)
- [x] Session selector — load + replay past sessions
- [x] Export + Report buttons
- [x] Breadcrumb toast
- [x] AI Fix overlay with copy

### Auto-Explorer (`explorer/auto-explorer.js`)
- [x] BFS Playwright crawler
- [x] DOM hash deduplication
- [x] Screenshot per unique screen
- [x] Flow graph JSON output
- [x] JS error collection during crawl
- [x] Mobile viewport + auth (cookies/token)
- [x] Exit code 1 if errors found

### SDKs
- [x] Python SDK (`sdk/python/flowguard.py`) — init, watch decorator, trace ctx, logging hook, Django + Flask middleware
- [x] Android ADB Bridge (`sdk/android/adb-bridge.js`) — logcat stream, stack parser, ANR detection
- [x] Browser Extension (`sdk/extension/`) — manifest v3, background + content scripts
- [x] Electron Main Agent (`sdk/electron/flowguard-electron-main.js`)
- [x] Rust SDK (`sdk/rust/flowguard.rs`)
- [x] Go SDK (`sdk/go/flowguard.go`)

### AI + CI/CD
- [x] AI engine — Ollama / OpenAI / Gemini, smart prompt builder
- [x] Regression detector — new/fixed/same error diff between sessions
- [x] HTML report generator
- [x] GitHub Actions workflow

---

## 🔴 REMAINING — NEW TASKS (Reverse Engineered Gaps)

### P0 — Critical Bug Fixes
- [x] **FIX-01** `event-store.js`: `idx.sources` stored as Set — already uses array `[]` + `.includes()`. ✅ Confirmed OK.
- [x] **FIX-02** `explorer/auto-explorer.js`: Already POSTs to hub via `ingest()`. ✅ Confirmed OK.
- [x] **FIX-03** Dashboard Load Flow button already filters `explorer-` prefix sessions. ✅ Confirmed OK.
- [x] **FIX-04** Security scanner synced: web agent now has 16 patterns matching server scanner (added Stripe, GitHub, Twilio, SendGrid, OpenAI, JWT, AWS Secret).
- [x] **FIX-05** `rebuildTerminal()` now re-shows welcome banner when no events match filter after clear.
- [x] **FIX-06** `playwright` moved from `devDependencies` → `dependencies` in `package.json`.

### P1 — Flow Capture (Reverse Engineering Every Flow)
- [x] **FLOW-01** **HAR File Export** — `GET /api/sessions/:id/har` endpoint generates HAR 1.2 JSON. Dashboard ⬇ HAR button for selected session or live events.
- [x] **FLOW-02** **Session Timeline Replay** — Replay bar with ▶/⏸ play button + scrubber slider appears when a session is loaded. 8 events/s playback, scrub to any point.
- [x] **FLOW-03** **Auto Test-Case Generator** — `GET /api/sessions/:id/playwright-test` generates a `.spec.js` with `page.goto`, `page.click`, route assertions, and API intercepts for 4xx calls. 🧪 Test button in titlebar.
- [x] **FLOW-04** **Explorer → Hub Live Streaming** — Already resolved (FIX-02 confirmed).
- [x] **FLOW-05** **Baseline Session Pinning** — `⭐ Pin` button marks selected session as regression baseline, stored in `localStorage`, shown in session selector dropdown.
- [ ] **FLOW-06** **Visual Regression Diff** — When explorer runs twice, compare screenshots pixel-by-pixel using `pixelmatch`. Show diff image in Screenshots panel with red highlights.
- [x] **FLOW-07** **DOM Snapshot Store** — Agent captures 50KB slice of DOM on each unique route and POSTs via `sendBeacon`. Stored in `data/snapshots/`. Dashboard 🌐 DOM Snapshots panel shows list + opens in new tab.
- [x] **FLOW-08** **Error Grouping** — `GET /api/sessions/:id/errors/grouped` endpoint. Dashboard shows ×N count badges, sorted by hit frequency, with first/last seen + sessions list.

### P2 — Missing Captures
- [x] **CAP-01** **GraphQL Query Capture** — fetch interceptor parses request body for `query`/`operationName`. Displays `[GQL] GetUser → 200` in terminal instead of `POST /graphql`. Adds `graphql` tag.
- [ ] **CAP-02** **React/Vue/Angular Error Boundary Hook** — Add optional module `flowguard-react.js` that overrides `componentDidCatch` + `ErrorBoundary`.
- [x] **CAP-03** **Scroll Depth Tracker** — Fires once per 25/50/75/100% milestone per route. Resets on route change.
- [ ] **CAP-04** **Copy/Paste Events (full)** — Track `cut`, `paste` events with element context. (copy is captured; cut/paste pending)
- [ ] **CAP-05** — Renamed (old numbering). Scroll depth now covered by CAP-03.
- [x] **CAP-06** **Tab Visibility** — `visibilitychange` listener fires "Tab hidden / away Xms" events. ✅ Already in agent.
- [x] **CAP-07** **Network Offline/Online** — `offline`/`online` events captured. ✅ Already in agent.
- [ ] **CAP-08** **IndexedDB Tracker** — Patch `IDBRequest` to capture reads/writes.
- [x] **CAP-09** **Print/Copy Events** — `beforeprint` + `copy` events captured with text preview.
- [x] **CAP-10** **CSS Animation Jank** — rAF loop fires `perf/warn` event when 3+ consecutive frames exceed 25ms, with avg/max frame time. 5s cooldown prevents floods.

### P3 — Dashboard Enhancements
- [ ] **DASH-01** **Dark/Light Mode Toggle** — Add toggle in header.
- [ ] **DASH-02** **Session Comparison View** — Side-by-side error list for two sessions.
- [ ] **DASH-03** **Error Heatmap** — Hot DOM elements overlay on screenshot.
- [ ] **DASH-04** **Notification Sound** — "Ping" on new critical error.
- [x] **DASH-05** **Keyboard Shortcuts** — `Ctrl+L` clear, `Ctrl+F` search, `Ctrl+P` pause, `Ctrl+1-8` switch panels. ✅ Already in dashboard.
- [ ] **DASH-06** **Pin Errors** — Pin important errors to top of error list.

### P4 — Server + Storage
- [ ] **SRV-01** **SQLite Option** — Add optional SQLite backend for large sessions.
- [ ] **SRV-02** **Webhook Alerts** — POST to Slack/Discord on critical error.
- [ ] **SRV-03** **Rate Limit Ingest** — `express-rate-limit` on `/ingest`.
- [ ] **SRV-04** **Auth Token for Dashboard** — Simple `FLOWGUARD_TOKEN` env var.

---

## SUMMARY

| Category | Total | Done | Remaining |
|----------|-------|------|-----------|
| Server + WS | 20 | 20 | 0 ✅ |
| Web Agent captures | 25 | 25 | 0 ✅ |
| Dashboard panels | 16 | 16 | 0 ✅ |
| Auto-Explorer | 12 | 12 | 0 ✅ |
| SDKs | 6 | 6 | 0 ✅ |
| **Bug Fixes** | 6 | **6** | **0 ✅** |
| **Flow Capture** | 8 | **7** | **1 🟠** |
| **Missing Captures** | 10 | **7** | **3 🟡** |
| **Dashboard UX** | 6 | **1** | 5 🟢 |
| **Server/Storage** | 4 | **0** | 4 🟢 |
| **TOTAL** | **113** | **100** | **13** |

### Remaining Build Order
1. 🟠 **FLOW-06** Visual regression diff (pixelmatch)
2. 🟡 **CAP-02** React error boundary hook (`flowguard-react.js`)
3. 🟡 **CAP-04** cut/paste events + element context
4. 🟡 **CAP-08** IndexedDB tracker
5. 🟢 **DASH-01** Dark/light mode toggle
6. 🟢 **DASH-02** Session comparison view
7. 🟢 **DASH-03** Error heatmap
8. 🟢 **DASH-06** Pin errors to top
9. 🟢 **SRV-01/02/03/04** server hardening

- [x] Android ADB Bridge (`sdk/android/adb-bridge.js`) — logcat stream, stack parser, ANR detection
- [x] Browser Extension (`sdk/extension/`) — manifest v3, background + content scripts
- [x] Electron Main Agent (`sdk/electron/flowguard-electron-main.js`)
- [x] Rust SDK (`sdk/rust/flowguard.rs`)
- [x] Go SDK (`sdk/go/flowguard.go`)

### AI + CI/CD
- [x] AI engine — Ollama / OpenAI / Gemini, smart prompt builder
- [x] Regression detector — new/fixed/same error diff between sessions
- [x] HTML report generator
- [x] GitHub Actions workflow

---

## 🔴 REMAINING — NEW TASKS (Reverse Engineered Gaps)

### P0 — Critical Bug Fixes
- [ ] **FIX-01** `event-store.js`: `idx.sources` stored as Set but serialized as object in index — `listSessions()` may crash on `Array.from(meta.sources)` after restart. Replace Set with plain array `[]` and `push()`.
- [ ] **FIX-02** `explorer/auto-explorer.js`: Does NOT send events to the FlowGuard hub during crawl. Currently only saves a local JSON. Explorer should POST to `http://localhost:3800/ingest` so the terminal shows crawl events live.
- [ ] **FIX-03** `server/index.js`: `GET /api/sessions/:id/flow` reads from `data/flows/<session_id>.json` but explorer saves as `data/flows/<sessionId>.json`. Path correct, but the explorer session IDs start with `explorer-` while the agent session IDs don't — need to filter explorer sessions separately in the dashboard Load Flow button.
- [ ] **FIX-04** Security scanner only covers 10 patterns in web agent but 17 in server-side scanner. Sync both to the same 17-pattern list.
- [ ] **FIX-05** `dashboard/dashboard.js`: `rebuildTerminal()` is called on filter/search but the `batch` variable inside the agent is scoped — when terminal is cleared, old events in `allEvents[]` are replayed correctly. **But** the welcome message is never re-shown after clear if no events exist (minor UX).
- [ ] **FIX-06** `package.json` missing `playwright` as a proper dep — it's in devDependencies so `npm install --production` won't install it. Move to `dependencies` or add install instructions.

### P1 — Flow Capture (Reverse Engineering Every Flow)
- [ ] **FLOW-01** **HAR File Export** — Record full HTTP session as `.har` file. Every API call gets timestamp, headers, request/response body, timing. Let developers replay in browser devtools or import to Postman.
- [ ] **FLOW-02** **Session Timeline Replay** — Dashboard "Replay" button: scrub through a session's events in order, visually stepping through route changes + errors + clicks on a timeline slider.
- [ ] **FLOW-03** **Auto Test-Case Generator** — From a recorded session, auto-generate a Playwright test file: `test('user flow', async ({ page }) => { await page.goto('/'); await page.click('[data-testid="btn"]'); ... })`. One click in dashboard.
- [ ] **FLOW-04** **Explorer → Hub Live Streaming** — Fix FIX-02: explorer sends each discovered screen, error, and click as a live event to the hub so they show in the terminal during crawl.
- [ ] **FLOW-05** **Baseline Session Pinning** — Dashboard button to mark current session as "baseline". Future sessions compare against baseline for regression, not just "previous session".
- [ ] **FLOW-06** **Visual Regression Diff** — When explorer runs twice, compare screenshots pixel-by-pixel using `pixelmatch`. Show diff image in dashboard Screenshots panel with red highlights on changed areas.
- [ ] **FLOW-07** **DOM Snapshot Store** — On every route change, capture full `document.documentElement.outerHTML` (compressed), store it. Dashboard can show "DOM at this moment".
- [ ] **FLOW-08** **Error Grouping** — Group duplicate errors by fingerprint (type + message + file + line). Show count badge `×12` instead of 12 individual cards in the Error Timeline.

### P2 — Missing Captures
- [ ] **CAP-01** **GraphQL Query Capture** — fetch interceptor currently captures URL only. Parse request body for `query` and `operationName` fields, display as "GraphQL: GetUser" instead of "POST /graphql".
- [ ] **CAP-02** **React/Vue/Angular Error Boundary Hook** — Add optional module `flowguard-react.js` that overrides `componentDidCatch` and `ErrorBoundary` to capture React tree context + component name.
- [ ] **CAP-03** **Form Submission Tracker** — Capture `form.submit` events with field names (not values) so you know which forms users are submitting and if any fail silently.
- [ ] **CAP-04** **Copy/Paste Events** — Track `copy`, `cut`, `paste` events with element context (was user copying an API key? password field copy?).
- [ ] **CAP-05** **Scroll Depth Tracker** — Track max scroll % per route. Know which pages users don't read past 20%.
- [ ] **CAP-06** **Tab Visibility** — Track `visibilitychange` (tab switches). Know when user left the page during a flow.
- [ ] **CAP-07** **Network Offline/Online** — Capture `navigator.onLine` changes. Detect when user lost internet mid-session.
- [ ] **CAP-08** **IndexedDB Tracker** — Patch `IDBRequest` to capture reads/writes to IndexedDB (used heavily by PWAs).
- [ ] **CAP-09** **WebAssembly Load** — Track `WebAssembly.instantiate` calls — time, URL, success/failure.
- [ ] **CAP-10** **CSS Animation Jank** — Detect when `requestAnimationFrame` budget is exceeded (frame time > 16ms) consistently.

### P3 — Dashboard Enhancements
- [ ] **DASH-01** **Dark/Light Mode Toggle** — Add toggle button in header. Dashboard is dark-only right now.
- [ ] **DASH-02** **Session Comparison View** — Side-by-side error list for two sessions. "What changed between v1.2 and v1.3?"
- [ ] **DASH-03** **Error Heatmap** — Show which DOM elements get the most errors/rage clicks as a visual overlay on a screenshot.
- [ ] **DASH-04** **Notification Sound** — Optional "ping" sound on new critical error (for background monitoring).
- [ ] **DASH-05** **Keyboard Shortcuts** — `Ctrl+L` clear, `Ctrl+F` focus search, `Ctrl+P` pause, `1-7` switch tabs.
- [ ] **DASH-06** **Pin Errors** — Pin important errors to top of error list so they're not pushed down by new events.

### P4 — Server + Storage
- [ ] **SRV-01** **SQLite Option** — Add optional SQLite backend (via `better-sqlite3`) for faster queries on large sessions (>10k events). Current JSONL reads all lines every query.
- [ ] **SRV-02** **Webhook Alerts** — `POST` to a Slack/Discord/Teams webhook on critical error. Config: `FLOWGUARD_WEBHOOK_URL=https://hooks.slack.com/...`.
- [ ] **SRV-03** **Rate Limit Ingest** — Add `express-rate-limit` to `/ingest` to prevent accidental event floods (>500 events/s from a buggy agent).
- [ ] **SRV-04** **Auth Token for Dashboard** — Simple `FLOWGUARD_TOKEN` env var. Dashboard prompts for token before showing data (for shared/remote deployments).

---

## SUMMARY

| Category | Total | Done | Remaining |
|----------|-------|------|-----------|
| Server + WS | 20 | 20 | 0 ✅ |
| Web Agent captures | 25 | 25 | 0 ✅ |
| Dashboard panels | 16 | 16 | 0 ✅ |
| Auto-Explorer | 12 | 11 | 1 (live stream to hub) |
| SDKs | 6 | 6 | 0 ✅ |
| **Bug Fixes** | 6 | 0 | **6 🔴** |
| **Flow Capture** | 8 | 0 | **8 🟠** |
| **Missing Captures** | 10 | 0 | **10 🟡** |
| **Dashboard UX** | 6 | 0 | 6 🟢 |
| **Server/Storage** | 4 | 0 | 4 🟢 |
| **TOTAL** | **113** | **78** | **35** |

### Build Order
1. 🔴 **FIX-01 → FIX-06** (bugs that break things)
2. 🟠 **FLOW-01 → FLOW-08** (the reverse engineering / full flow capture features)
3. 🟡 **CAP-01 → CAP-10** (deeper event capture)
4. 🟢 **DASH + SRV** (polish)
