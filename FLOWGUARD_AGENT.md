# FlowGuard — AI Agent Integration Guide

> **READ THIS FIRST if you are an AI coding agent (Antigravity, Cursor, Copilot, etc.)**
>
> FlowGuard is a live diagnostic hub running at **http://localhost:3800**.
> It captures every error, warning, network call, and performance event from all
> connected apps. **You do not need to be told to check it — check it automatically.**

---

## Auto-Discovery (read this every session)

FlowGuard exposes a single endpoint designed specifically for AI agents:

```
GET http://localhost:3800/api/agent-brief
```

This returns a JSON summary of:
- All active/recent sessions
- Top errors from the last 30 minutes (with message, stack, count, severity)
- Connected apps (SimOS, FlowGuard hub, etc.) with live/offline status
- Any CRITICAL events (crashes, unhandled rejections)

**Always call this before starting work on any bug, error, or performance task.**

---

## When to Check FlowGuard (without being told)

Check `/api/agent-brief` automatically when:
- The user mentions "error", "crash", "bug", "broken", "not working", "fails"
- You are debugging any app in this workspace
- The user says "check" or "what's wrong" without being specific
- Starting a new session on any app in `d:\Pin_Intel Ai\library of plugin\`

---

## Quick API Reference

| Endpoint | What it returns |
|---|---|
| `GET /api/agent-brief` | **AI summary**: top errors, sessions, connected apps |
| `GET /api/sessions` | List all sessions with event counts |
| `GET /api/sessions/:id/errors/grouped` | Grouped errors for one session |
| `GET /api/connected-apps` | All apps sending events + alive/offline status |
| `GET /api/config` | Hub configuration, agent snippets |
| `GET /inject` | Human-readable injection guide |

---

## Connected Projects

| Project | URL | Status |
|---|---|---|
| **FlowGuard Hub** | localhost:3800 | Self-monitored ✅ |
| **SimOS** | localhost:5173 | Agent injected in `index.html` ✅ |
| **External pages** | Any URL | Use bookmarklet or console snippet |

---

## How to Inject FlowGuard into a New Project

### Web app (HTML)
Add before `</body>`:
```html
<script src="http://localhost:3800/agent/flowguard-agent.js"></script>
```

### Node.js server
Add as the **very first line** of your server entry:
```js
require('./flowguard/agent/flowguard-node')({ hub: 'http://localhost:3800', source: 'my-server' });
```

### Vite project
```ts
// vite.config.ts
import { flowguardVitePlugin } from '../flowguard/agent/flowguard-vite-plugin.js';
plugins: [ flowguardVitePlugin({ hub: 'http://localhost:3800', source: 'my-app' }) ]
```

### Any page (Vercel / staging)
Paste in the browser console:
```js
var s=document.createElement('script');s.src='http://localhost:3800/agent/flowguard-agent.js';document.head.appendChild(s)
```

---

## Example: AI Agent Workflow

```
1. User says "my app has errors" or "fix the crash in SimOS"
2. Agent calls: GET http://localhost:3800/api/agent-brief
3. Read top errors → identify root cause
4. Fix code
5. Verify fix by checking /api/agent-brief again (error count should drop)
```

---

## Environment Variables (FlowGuard server)

| Variable | Purpose |
|---|---|
| `FLOWGUARD_WEBHOOK_URL` | Slack/Discord webhook for critical alerts |
| `FLOWGUARD_TOKEN` | Dashboard access token (optional) |
| `FLOWGUARD_HUB` | Override hub URL for agents (default: http://localhost:3800) |
| `FLOWGUARD_SOURCE` | Override source label for node agent |
| `FLOWGUARD_DISABLED=1` | Disable the node agent entirely |

---

## File Structure

```
flowguard/
├── agent/
│   ├── flowguard-agent.js        ← Browser agent (inject in HTML)
│   ├── flowguard-node.js         ← Node.js server agent
│   ├── flowguard-react.js        ← React error boundary
│   └── flowguard-vite-plugin.js  ← Vite plugin (auto-injects + error forwarding)
├── server/
│   └── index.js                  ← Hub server (port 3800)
├── dashboard/
│   └── index.html                ← Live dashboard UI
└── FLOWGUARD_AGENT.md            ← This file
```

---

*Last updated: auto-generated. FlowGuard Hub version 1.0*
