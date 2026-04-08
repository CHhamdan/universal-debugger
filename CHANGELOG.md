# Changelog

All notable changes to FlowGard are documented here.

Format based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

---

## [1.0.0] — 2025-04-09 — 🎉 Open Source Release

### Added
- **Universal Hub** — Express + WebSocket server on port 3800
- **Browser Dashboard** — VS Code-style dark UI with 9 panels
  - Network panel, Flow map, Problems, Memory, Console, Sessions, AI Fix, Screenshots, Reports
- **AI Fix Panel** — Sliding drawer with AI-powered error analysis
  - Supports Ollama (local), OpenAI, Google Gemini
- **Debug Reports** — Printable HTML reports per session (`/api/report/:id`)
- **Injection Guides** — Platform-specific snippets (Web, Android, Extension, Backend)
- **Self-Monitoring** — FlowGard monitors its own server errors
- **Theme Engine** — Persistent dark/light mode with CSS variable scoping
- **Generic Demo Data** — `test-panels.js` with realistic e-commerce scenarios
- **Node.js Agent** — `agent/flowguard-node.js` for backend injection
- **Security Scanner** — Detects auth failures, SQL patterns, suspicious payloads
- **Session Correlator** — Groups events by session, tracks user flows
- **Stack Parser** — Normalises error stack traces across platforms
- **Throttle Engine** — Rate-limits noisy event sources

### API Endpoints
- `GET /api/sessions` — list all debug sessions
- `GET /api/sessions/:id/events` — raw events
- `GET /api/sessions/:id/flow` — flow graph data
- `POST /api/ingest` — receive events from any source
- `POST /api/ingest-screenshot` — store UI screenshot
- `GET /api/connected-apps` — list connected apps
- `POST /api/register-app` — register an app
- `GET /api/ai-fix` — AI-powered fix suggestions
- `GET /api/report/:id` — generate HTML debug report
- `WS /agent` — WebSocket for agents
- `WS /dashboard` — WebSocket for browser dashboard

### Branding
- FlowGard logo (SVG, transparent background)
- Dark-mode optimised colour palette
- FLOWGARD styled typography matching logo font

---

## [Unreleased]

### Planned
- Go agent adapter
- Rust agent adapter
- Python pip package (`pip install flowguard-agent`)
- MCP server for Cursor / Windsurf / Continue
- Docker image (`docker run -p 3800:3800 flowguard/hub`)
- Cloud relay mode (remote teams)
- Slack / Discord error notifications
- GitHub Actions integration
