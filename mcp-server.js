#!/usr/bin/env node
/**
 * FlowGard MCP Server
 * Connects AI agents (Cursor, Windsurf, Continue) to FlowGard via Model Context Protocol.
 *
 * Add to your MCP config:
 * {
 *   "mcpServers": {
 *     "flowguard": {
 *       "command": "node",
 *       "args": ["path/to/flowguard/mcp-server.js"],
 *       "env": { "FLOWGUARD_HUB": "http://localhost:3800" }
 *     }
 *   }
 * }
 */

const readline = require('readline');
const http = require('http');

const HUB = process.env.FLOWGUARD_HUB || 'http://localhost:3800';

// ── MCP JSON-RPC helpers ──────────────────────────────────────────────────────
function send(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

function ok(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

function err(id, code, message) {
  send({ jsonrpc: '2.0', id, error: { code, message } });
}

// ── HTTP helper ───────────────────────────────────────────────────────────────
function hubGet(path) {
  return new Promise((resolve, reject) => {
    http.get(`${HUB}${path}`, res => {
      let data = '';
      res.on('data', d => data += d);
      res.on('end', () => {
        try { resolve(JSON.parse(data)); }
        catch { resolve({ raw: data }); }
      });
    }).on('error', reject);
  });
}

function hubPost(path, body) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const url = new URL(`${HUB}${path}`);
    const opts = {
      hostname: url.hostname, port: url.port || 3800,
      path: url.pathname, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
    };
    const req = http.request(opts, res => {
      let data = '';
      res.on('data', d => data += d);
      res.on('end', () => {
        try { resolve(JSON.parse(data)); }
        catch { resolve({ raw: data }); }
      });
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

// ── Tool definitions ──────────────────────────────────────────────────────────
const TOOLS = [
  {
    name: 'get_sessions',
    description: 'List all active FlowGard debug sessions.',
    inputSchema: { type: 'object', properties: {}, required: [] }
  },
  {
    name: 'get_errors',
    description: 'Get recent errors for a session. Returns stack traces.',
    inputSchema: {
      type: 'object',
      properties: {
        session_id: { type: 'string', description: 'Session ID (from get_sessions). Use "latest" for most recent.' },
        limit:      { type: 'number', description: 'Max errors to return (default 10)' }
      },
      required: ['session_id']
    }
  },
  {
    name: 'get_ai_fix',
    description: 'Get an AI-powered fix suggestion for errors in a session.',
    inputSchema: {
      type: 'object',
      properties: {
        session_id: { type: 'string', description: 'Session ID to analyze' }
      },
      required: ['session_id']
    }
  },
  {
    name: 'emit_event',
    description: 'Send a debug event to FlowGard (error, info, warning, agent-action, etc.)',
    inputSchema: {
      type: 'object',
      properties: {
        type:    { type: 'string', description: 'Event type: error | warning | info | agent-action' },
        source:  { type: 'string', description: 'Source name (e.g. "cursor-agent", "my-app")' },
        session: { type: 'string', description: 'Session ID to emit under' },
        message: { type: 'string', description: 'Human-readable message' },
        data:    { type: 'object', description: 'Additional structured data (optional)' }
      },
      required: ['type', 'source', 'message']
    }
  },
  {
    name: 'get_report_url',
    description: 'Get the URL for a debug report for a given session.',
    inputSchema: {
      type: 'object',
      properties: {
        session_id: { type: 'string', description: 'Session ID' }
      },
      required: ['session_id']
    }
  }
];

// ── Tool execution ────────────────────────────────────────────────────────────
async function callTool(name, args) {
  switch (name) {
    case 'get_sessions': {
      const sessions = await hubGet('/api/sessions');
      if (!sessions || !sessions.length) return 'No active sessions. Start your app and connect it to FlowGard.';
      return sessions.map(s =>
        `• ${s.id} | app: ${s.source || 'unknown'} | events: ${s.eventCount || 0} | errors: ${s.errorCount || 0}`
      ).join('\n');
    }

    case 'get_errors': {
      const sid = args.session_id === 'latest' ? 'latest' : args.session_id;
      const limit = args.limit || 10;
      const events = await hubGet(`/api/sessions/${sid}/events?type=error&limit=${limit}`);
      if (!events || !events.length) return `No errors found in session "${sid}".`;
      return events.map((e, i) =>
        `[${i+1}] ${e.data?.message || e.message || 'Unknown error'}\n    Source: ${e.source}\n    Stack: ${(e.data?.stack || '').split('\n')[1] || 'N/A'}`
      ).join('\n\n');
    }

    case 'get_ai_fix': {
      const fix = await hubGet(`/api/ai-fix?session=${args.session_id}`);
      if (!fix || fix.error) return `Could not generate fix: ${fix?.error || 'AI engine may not be configured.'}`;
      return `AI Fix Suggestion:\n\n${fix.suggestion || fix.fix || JSON.stringify(fix, null, 2)}`;
    }

    case 'emit_event': {
      await hubPost('/api/ingest', {
        type: args.type,
        source: args.source,
        session: args.session || 'agent',
        data: { message: args.message, ...(args.data || {}) }
      });
      return `Event "${args.type}" emitted to FlowGard. View at ${HUB}`;
    }

    case 'get_report_url': {
      return `Debug report URL: ${HUB}/api/report/${args.session_id}`;
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

// ── MCP server loop ───────────────────────────────────────────────────────────
const rl = readline.createInterface({ input: process.stdin });

rl.on('line', async line => {
  let msg;
  try { msg = JSON.parse(line.trim()); }
  catch { return; }

  const { id, method, params } = msg;

  try {
    if (method === 'initialize') {
      ok(id, {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'flowguard', version: '1.0.0' }
      });
    }
    else if (method === 'tools/list') {
      ok(id, { tools: TOOLS });
    }
    else if (method === 'tools/call') {
      const result = await callTool(params.name, params.arguments || {});
      ok(id, { content: [{ type: 'text', text: result }] });
    }
    else {
      err(id, -32601, `Method not found: ${method}`);
    }
  } catch (e) {
    err(id, -32000, e.message);
  }
});

process.stderr.write(`[FlowGard MCP] Connected to ${HUB}\n`);
