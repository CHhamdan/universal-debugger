# Security Policy

## Supported Versions

| Version | Supported |
|---------|-----------|
| 1.x     | ✅ Yes    |

## Reporting a Vulnerability

FlowGard is a **local-only debugging tool** that runs on `localhost:3800`. It is not intended to be exposed to the public internet.

If you discover a security vulnerability:

1. **Do NOT open a public GitHub issue.**
2. Email a description to the maintainers (add your email here before publishing).
3. Include: steps to reproduce, potential impact, and any suggested fix.

We aim to respond within **72 hours** and issue a patch within **7 days** for confirmed vulnerabilities.

## Security Considerations for Users

- 🔒 **Never expose port 3800 publicly** — FlowGard has no authentication by default
- 🔒 **Do not use in production environments** without adding an auth layer
- 🔒 **Review injected event data** — FlowGard receives and stores raw payloads from connected apps
- 🔒 **AI API keys** are read from environment variables — never commit `.env` files

## Scope

Security issues in scope:
- Remote code execution via the event ingest API
- Path traversal in file-serving routes
- WebSocket authentication bypass
- Data injection attacks via malformed event payloads

Out of scope:
- Issues requiring local machine access (FlowGard is a local tool)
- Denial of service on localhost
- Issues in third-party AI providers (Ollama, OpenAI, Gemini)
