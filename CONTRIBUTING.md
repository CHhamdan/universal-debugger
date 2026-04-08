# Contributing to FlowGard

Thank you for helping make FlowGard better! 🎉

## Ways to Contribute

- 🐛 **Bug reports** — open an Issue with steps to reproduce
- 💡 **Feature requests** — describe the use case and expected behavior
- 🔌 **New agent adapters** — add support for new languages or frameworks
- 📖 **Documentation** — improve README, add examples, fix typos
- 🎨 **UI improvements** — dashboard panels, dark/light theme, responsiveness
- 🤖 **AI integrations** — new AI provider adapters (Anthropic, Mistral, etc.)

## Getting Started

```bash
# 1. Fork and clone
git clone https://github.com/YOUR_USERNAME/flowguard.git
cd flowguard

# 2. Install dependencies
npm install

# 3. Run in dev mode
npm run dev
# Dashboard at http://localhost:3800

# 4. Load demo data to test panels
npm run demo
```

## Project Structure

```
flowguard/
├── server/          # Express + WebSocket hub
├── dashboard/       # Browser UI (HTML + CSS + Vanilla JS)
├── agent/           # Node.js self-monitoring agent
├── sdk/             # Platform SDKs (Android, etc.)
├── explorer/        # Auto-flow explorer
└── data/            # Runtime data (gitignored)
```

## Adding a New Agent Adapter

1. Create `agent/flowguard-{platform}.{ext}`
2. Implement the `emit(type, data)` function that POSTs to `/api/ingest`
3. Add usage example to `dashboard/inject.html` in the right tab
4. Add a row to the platform table in `README.md`

## Code Style

- **JavaScript**: no transpiler, CommonJS, ES2020+, 2-space indent
- **CSS**: BEM-ish classes, CSS custom properties for theming, no frameworks
- **Commits**: `feat:`, `fix:`, `docs:`, `style:`, `refactor:`, `test:`

## Pull Request Checklist

- [ ] Code works with `npm run dev`
- [ ] `npm run demo` still loads all panels correctly
- [ ] No new `node_modules` added without good reason
- [ ] README or inject.html updated if adding new platform support
- [ ] Commit messages follow `feat:` / `fix:` / `docs:` convention

## Reporting Bugs

Open an Issue and include:
- FlowGard version (`package.json`)
- Node.js version (`node --version`)
- OS + browser
- Steps to reproduce
- What you expected vs what happened
- Console errors (if any)

## Questions?

Open a Discussion on GitHub — we're happy to help!
