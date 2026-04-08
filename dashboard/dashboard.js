/* ============================================================
   FlowGuard Dashboard JS — IDE Terminal + AI Solve + Real-time
   ============================================================ */
'use strict';

const HUB_WS = (location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host + '/dashboard';
const API = '';

// ── STATE ────────────────────────────────────────────────────
let ws = null;
let allEvents = [];
let currentFilter = 'all';
let searchQuery = '';
let autoScroll = true;
let paused = false;
let mockRules = [];
let replHistory = [];
let replHistoryIdx = -1;
let memSeries = [];
let waterfallMax = 0;
let flowGraph = null;
let currentAIEvent = null;
let stats = { errors: 0, warns: 0, apis: 0, events: 0, leaks: 0 };

// ── ELEMENTS ─────────────────────────────────────────────────
const terminal       = document.getElementById('terminal');
const errorList      = document.getElementById('errorList');
const waterfall      = document.getElementById('waterfall');
const screenshotGrid = document.getElementById('screenshotGrid');
const flowCanvas     = document.getElementById('flowCanvas');
const memChart       = document.getElementById('memoryChart');
const replInput      = document.getElementById('replInput');
const replOutput     = document.getElementById('replOutput');
const mockRulesEl    = document.getElementById('mockRules');
const aiPanel        = document.getElementById('aiPanel');
const aiBackdrop     = document.getElementById('aiBackdrop');
const aiFix          = document.getElementById('aiFix');
const aiErrorMsg     = document.getElementById('aiErrorMsg');
const statusDot      = document.getElementById('statusDot');
const statusText     = document.getElementById('statusText');
const connBadge      = document.getElementById('connBadge');
const problemsIcon   = document.getElementById('problemsIcon');
const problemsBadge  = document.getElementById('problemsBadge');
const sessionSelect  = document.getElementById('sessionSelect');

// ── WEBSOCKET ────────────────────────────────────────────────
function connect() {
  ws = new WebSocket(HUB_WS);
  ws.onopen = () => {
    statusDot.className = 'conn-dot connected';
    statusText.textContent = 'Connected';
    connBadge.classList.add('connected');
    termLog('info', '✓ FlowGuard hub connected — ws://' + location.host + '/dashboard');
  };
  ws.onclose = () => {
    statusDot.className = 'conn-dot disconnected';
    statusText.textContent = 'Disconnected — retrying…';
    connBadge.classList.remove('connected');
    setTimeout(connect, 2000);
  };
  ws.onerror = () => {};
  ws.onmessage = (e) => {
    try {
      const msg = JSON.parse(e.data);
      if (msg.type === 'event')        handleEvent(msg.event);
      if (msg.type === 'repl_result')  handleReplResult(msg);
      if (msg.type === 'proc_start')   handleProcStart(msg);
      if (msg.type === 'proc_output')  handleProcOutput(msg);
      if (msg.type === 'proc_exit')    handleProcExit(msg);
      if (msg.type === 'proc_error')   handleProcError(msg);
      if (msg.type === 'proc_ai_fix')  handleProcAiFix(msg);
    } catch (ex) {}
  };
}

// ── EVENT HANDLER ─────────────────────────────────────────────
function handleEvent(event) {
  if (!event) return;
  allEvents.push(event);
  if (allEvents.length > 5000) allEvents.shift();

  stats.events++;
  if (event.severity === 'error' || event.severity === 'critical') stats.errors++;
  if (event.severity === 'warn') stats.warns++;
  if (event.type === 'api') stats.apis++;
  if (event.leak) stats.leaks++;
  updateStats();

  if (!paused && matchesFilter(event)) appendTerminalLine(event);

  if (event.severity === 'error' || event.severity === 'critical' || event.severity === 'warn') {
    prependErrorCard(event);
  }
  if (event.type === 'api')        appendWaterfallRow(event);
  if (event.type === 'memory')     updateMemory(event);
  if (event.type === 'breadcrumbs') showBreadcrumbToast(event);

  updateSessionSelector(event.session_id);
  updateStatusBar(event);
}

// ── STATUS BAR ───────────────────────────────────────────────
function updateStatusBar(event) {
  if (event.source) document.getElementById('sbSource').textContent = '⬣ ' + event.source;
  if (event.context && event.context.route) {
    document.getElementById('sbRoute').textContent = event.context.route.slice(0, 50);
  }
  const t = new Date(event.timestamp);
  document.getElementById('sbTime').textContent = t.toTimeString().slice(0, 8);
}

// ── TERMINAL ─────────────────────────────────────────────────
const TYPE_ICONS = {
  error:'🔴', console:'·', api:'→', click:'◈', dead_click:'✕', rage_click:'!!',
  dom:'·', route:'⇒', perf:'⚡', memory:'▣', storage:'▤', asset_error:'✗',
  ws_frame:'⇄', worker:'◎', a11y:'⊕', breadcrumbs:'·', render_storm:'⚠',
  connect:'✓', security:'⚿', crash:'✗', regression:'▼', ai_fix:'◆',
};

const SEV_COLOR = {
  debug: 'color:#484f58',
  info:  'color:#8b949e',
  warn:  'color:#d29922',
  error: 'color:#f85149',
  critical: 'color:#f85149;font-weight:700',
};

function appendTerminalLine(event) {
  const ts    = new Date(event.timestamp).toTimeString().slice(0, 8);
  const icon  = TYPE_ICONS[event.type] || '·';
  const type  = (event.type || 'log').padEnd(12);
  const src   = (event.source || 'web').slice(0, 8).padEnd(8);
  const msg   = event.message || '';
  const route = event.context && event.context.route ? event.context.route.slice(0, 30) : '';
  const isErr = event.severity === 'error' || event.severity === 'critical';
  const isWrn = event.severity === 'warn';

  const div = document.createElement('div');
  div.className = `log-line type-${event.type} sev-${event.severity}`;
  if (isErr) div.setAttribute('data-event', JSON.stringify(event));
  if (isErr) div.addEventListener('click', () => openAIPanel(event));

  div.innerHTML =
    `<span class="log-ts">${ts}</span>` +
    `<span class="log-source">${escHtml(src)}</span>` +
    `<span class="log-type">${icon} ${escHtml(type)}</span>` +
    `<span class="log-msg">${escHtml(msg)}</span>` +
    (route ? `<span class="log-route">${escHtml(route)}</span>` : '') +
    (event.leak ? `<span class="log-leak">⚠ ${escHtml(event.leak)}</span>` : '') +
    (isErr ? `<span class="log-ai-hint"> → AI Fix</span>` : '');

  if (isErr && event.stack) {
    const s = document.createElement('div');
    s.className = 'log-stack';
    s.textContent = (event.stack_parsed || event.stack).split('\n').slice(0, 3).join('\n');
    div.appendChild(s);
  }

  const welcome = terminal.querySelector('.terminal-welcome');
  if (welcome) welcome.remove();

  terminal.appendChild(div);
  if (autoScroll) terminal.scrollTop = terminal.scrollHeight;

  const lines = terminal.querySelectorAll('.log-line');
  if (lines.length > 800) lines[0].remove();
}

// ── PROCESS RUNNER ─────────────────────────────────────────
const runningProcs = {}; // id → { cmd }

function handleProcStart(msg) {
  runningProcs[msg.id] = { cmd: msg.cmd };
  appendProcLine(msg.id, 'start', `▶ Running: ${msg.cmd}  [${msg.id}]`);
  updateProcList();
}

function handleProcOutput(msg) {
  if (!msg.line || !msg.line.trim()) return;
  appendProcLine(msg.id, msg.stream, msg.line);
}

function handleProcExit(msg) {
  const isOk = msg.code === 0 || msg.code === null;
  appendProcLine(msg.id, isOk ? 'exit-ok' : 'exit-err',
    `${isOk ? '✓' : '✗'} Process exited — code ${msg.code} · ${(msg.durationMs/1000).toFixed(1)}s`);
  delete runningProcs[msg.id];
  updateProcList();
}

function handleProcError(msg) {
  // Show the detected error in the terminal with a red label
  appendProcLine(msg.proc_id, 'detected-error', `🔴 Error detected [${msg.error_type}]: ${msg.message}`);
  if (msg.stack) appendProcLine(msg.proc_id, 'stack', msg.stack);
  // Also push into the Problems panel
  prependErrorCard({
    type: 'error', severity: 'error',
    message: msg.message,
    stack: msg.stack,
    source: 'terminal',
    timestamp: msg.ts || Date.now(),
    session_id: msg.proc_id,
    context: { route: '<terminal>' },
    data: { cmd: msg.cmd, error_type: msg.error_type },
  });
  stats.errors++; updateStats();
}

function handleProcAiFix(msg) {
  // Auto-show AI fix panel without user clicking
  appendProcLine(msg.proc_id, 'ai-fix', `🤖 AI Fix ready → click to view`);
  // Auto-open the AI panel with the fix already loaded
  aiErrorMsg.textContent = msg.message || '';
  aiFix.className = 'ai-fix-body';
  aiFix.textContent = msg.fix;
  currentAIEvent = { message: msg.message, source: 'terminal', session_id: msg.proc_id };
  aiPanel.classList.add('open');
  aiBackdrop.classList.add('open');
}

function appendProcLine(id, type, text) {
  const div = document.createElement('div');
  div.className = 'log-line type-proc proc-' + type;
  const ts = new Date().toTimeString().slice(0, 8);
  const src = (id || 'proc').slice(0, 10).padEnd(10);
  let icon = '·';
  if (type === 'stderr' || type === 'detected-error') icon = '!';
  if (type === 'start')   icon = '▶';
  if (type === 'exit-ok') icon = '✓';
  if (type === 'exit-err') icon = '✗';
  if (type === 'ai-fix')  icon = '◆';
  div.innerHTML =
    `<span class="log-ts">${ts}</span>` +
    `<span class="log-source" style="color:#bc8cff">${escHtml(src)}</span>` +
    `<span class="log-type">${icon} proc      </span>` +
    `<span class="log-msg proc-${type}">${escHtml(text)}</span>`;
  if (type === 'ai-fix') {
    div.style.cursor = 'pointer';
    div.addEventListener('click', () => { aiPanel.classList.add('open'); aiBackdrop.classList.add('open'); });
  }
  const welcome = terminal.querySelector('.terminal-welcome');
  if (welcome) welcome.remove();
  terminal.appendChild(div);
  if (autoScroll) terminal.scrollTop = terminal.scrollHeight;
  const lines = terminal.querySelectorAll('.log-line');
  if (lines.length > 800) lines[0].remove();
}

function updateProcList() {
  const running = Object.entries(runningProcs);
  const el = document.getElementById('runningProcs');
  if (!el) return;
  el.innerHTML = running.length === 0 ? '' :
    running.map(([id, p]) =>
      `<span class="proc-chip" title="${escHtml(p.cmd)}">${escHtml(truncate(p.cmd, 20))} <button onclick="killProc('${id}')" title="Kill">✕</button></span>`
    ).join('');
}

window.killProc = function(id) {
  fetch(API + '/api/run/' + id, { method: 'DELETE' });
};

function runCommand(cmd, cwd) {
  if (!cmd.trim()) return;
  fetch(API + '/api/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cmd, cwd }),
  }).catch(() => {});
}

// internal terminal log (connection status etc)
function termLog(type, msg) {
  const div = document.createElement('div');
  div.className = 'log-line type-connect sev-info';
  const ts = new Date().toTimeString().slice(0, 8);
  div.innerHTML =
    `<span class="log-ts">${ts}</span>` +
    `<span class="log-source">system  </span>` +
    `<span class="log-type">✓ connect   </span>` +
    `<span class="log-msg">${escHtml(msg)}</span>`;
  const welcome = terminal.querySelector('.terminal-welcome');
  if (welcome) welcome.remove();
  terminal.appendChild(div);
  if (autoScroll) terminal.scrollTop = terminal.scrollHeight;
}

// ── ERROR PANEL ───────────────────────────────────────────────
function prependErrorCard(event) {
  const empty = errorList.querySelector('.empty-state');
  if (empty) empty.remove();

  const ts  = new Date(event.timestamp).toTimeString().slice(0, 8);
  const sev = event.severity === 'critical' ? 'error' : event.severity;
  const card = document.createElement('div');
  card.className = `error-card ${sev}`;

  const eventJson = escHtml(JSON.stringify(event));
  card.innerHTML = `
    <div class="error-card-header">
      <div class="error-card-msg">${escHtml(event.message || '')}</div>
      <span class="badge badge-${sev}">${(event.severity || 'info').toUpperCase()}</span>
    </div>
    <div class="error-card-meta">
      <span class="error-source">${event.source || 'web'}</span>
      <span class="error-route">${event.context && event.context.route ? event.context.route.slice(0, 35) : ''}</span>
      <span class="error-ts">${ts}</span>
      ${event.leak ? `<span class="badge badge-error">⚠ ${escHtml(event.leak)}</span>` : ''}
    </div>
    ${event.stack ? `<div class="error-stack">${escHtml(event.stack.slice(0, 300))}</div>` : ''}
    <div class="error-actions">
      <button class="error-btn primary" onclick='openAIPanel(${JSON.stringify(event).replace(/'/g,"&#39;")})'>🤖 AI Fix</button>
      <button class="error-btn" onclick="copyToClipboard('${escHtml(event.message || '')}')">📋 Copy</button>
    </div>`;

  errorList.insertBefore(card, errorList.firstChild);
  const cards = errorList.querySelectorAll('.error-card');
  if (cards.length > 100) cards[cards.length - 1].remove();
}

// ── AI FIX PANEL ──────────────────────────────────────────────
window.openAIPanel = function(event) {
  currentAIEvent = event;
  aiErrorMsg.textContent = event.message || '';
  aiFix.className = 'ai-fix-body ai-fix-thinking';
  aiFix.textContent = '🤖 Analyzing error…';
  aiPanel.classList.add('open');
  aiBackdrop.classList.add('open');

  // Animate thinking dots
  let dots = 0;
  const thinkTimer = setInterval(() => {
    dots = (dots + 1) % 4;
    if (aiFix.classList.contains('ai-fix-thinking')) {
      aiFix.textContent = '🤖 Analyzing' + '.'.repeat(dots) + ' '.repeat(3 - dots);
    } else clearInterval(thinkTimer);
  }, 400);

  fetch(API + '/api/ai-fix', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event }),
  })
  .then(r => r.json())
  .then(res => {
    clearInterval(thinkTimer);
    aiFix.className = 'ai-fix-body';
    aiFix.textContent = res.fix || 'No suggestion available.\n\nSet FLOWGUARD_AI_PROVIDER=ollama (or openai/gemini) in your .env file.';
  })
  .catch(() => {
    clearInterval(thinkTimer);
    aiFix.className = 'ai-fix-body';
    aiFix.textContent = 'AI provider not reachable.\n\nSet FLOWGUARD_AI_PROVIDER and restart the server.';
  });
};

function closeAIPanel() {
  aiPanel.classList.remove('open');
  aiBackdrop.classList.remove('open');
}

document.getElementById('aiCloseBtn').addEventListener('click', closeAIPanel);
document.getElementById('aiCloseBtnBottom').addEventListener('click', closeAIPanel);
aiBackdrop.addEventListener('click', closeAIPanel);

document.getElementById('aiCopyBtn').addEventListener('click', () => {
  copyToClipboard(aiFix.textContent);
  document.getElementById('aiCopyBtn').textContent = '✓ Copied!';
  setTimeout(() => document.getElementById('aiCopyBtn').textContent = '📋 Copy Fix', 1500);
});

// "Test in Browser" — sends the suggested fix to REPL and switches to REPL tab
document.getElementById('aiTestReplBtn').addEventListener('click', () => {
  const fixText = aiFix.textContent;
  // Extract code blocks from the fix suggestion
  const codeMatch = fixText.match(/```(?:js|javascript)?\n?([\s\S]+?)```/);
  const code = codeMatch ? codeMatch[1].trim() : fixText.trim();

  // Switch to REPL panel
  setActivePanel('repl');

  // Send code to REPL
  setTimeout(() => {
    sendRepl(code);
    closeAIPanel();
  }, 300);
});

// ── NETWORK WATERFALL ─────────────────────────────────────────
function appendWaterfallRow(event) {
  const d = event.data || {};
  if (!d.api_url) return;
  const empty = waterfall.querySelector('.empty-state');
  if (empty) empty.remove();

  const dur = d.api_duration_ms || 0;
  if (dur > waterfallMax) waterfallMax = dur;
  const barPct = waterfallMax > 0 ? Math.max(3, Math.round((dur / waterfallMax) * 96)) : 10;
  const status = d.api_status || 0;
  const sClass = status >= 500 ? 'err' : status >= 400 ? 'warn' : 'ok';

  const row = document.createElement('div');
  row.className = 'waterfall-row';
  row.innerHTML =
    `<div class="waterfall-url" title="${escHtml(d.api_url)}">${escHtml(truncate(d.api_url, 45))}</div>` +
    `<div class="waterfall-method">${d.api_method || 'GET'}</div>` +
    `<div class="waterfall-status ${sClass}">${status || '—'}</div>` +
    `<div class="waterfall-dur">${dur}ms</div>` +
    `<div class="waterfall-bar-cell"><div class="waterfall-bar bar-${sClass}" style="width:${barPct}%"></div></div>`;
  waterfall.insertBefore(row, waterfall.firstChild);
  const rows = waterfall.querySelectorAll('.waterfall-row');
  if (rows.length > 200) rows[rows.length - 1].remove();
}

// ── MEMORY CHART ──────────────────────────────────────────────
const memCtx = memChart ? memChart.getContext('2d') : null;
function updateMemory(event) {
  const d = event.data || {};
  document.getElementById('memHeap').textContent  = d.heap_mb   || '—';
  document.getElementById('memNodes').textContent = d.dom_node_count || '—';
  document.getElementById('memRss').textContent   = d.rss_mb    || '—';
  memSeries.push({ t: event.timestamp, heap: parseFloat(d.heap_mb) || 0 });
  if (memSeries.length > 60) memSeries.shift();
  drawMemoryChart();
}

function drawMemoryChart() {
  if (!memCtx || !memSeries.length) return;
  const cw = memChart.offsetWidth || 460, ch = 200;
  memChart.width = cw; memChart.height = ch;
  memCtx.clearRect(0, 0, cw, ch);
  memCtx.fillStyle = '#0d1117';
  memCtx.fillRect(0, 0, cw, ch);

  const maxV = Math.max(10, ...memSeries.map(s => s.heap));
  const sx = 36, sy = 12, ex = cw - 12, ey = ch - 20;
  const pw = ex - sx, ph = ey - sy;

  // Grid
  [0.25, 0.5, 0.75, 1].forEach(p => {
    const y = ey - p * ph;
    memCtx.strokeStyle = '#21262d'; memCtx.lineWidth = 1;
    memCtx.beginPath(); memCtx.moveTo(sx, y); memCtx.lineTo(ex, y); memCtx.stroke();
    memCtx.fillStyle = '#484f58'; memCtx.font = '9px JetBrains Mono, monospace';
    memCtx.fillText((maxV * p).toFixed(0) + 'M', 2, y + 3);
  });

  const pts = memSeries.map((s, i) => ({
    x: sx + (i / Math.max(1, memSeries.length - 1)) * pw,
    y: ey - (s.heap / maxV) * ph,
  }));

  // Fill
  const grad = memCtx.createLinearGradient(0, sy, 0, ey);
  grad.addColorStop(0, 'rgba(88,166,255,.35)');
  grad.addColorStop(1, 'rgba(88,166,255,.02)');
  memCtx.beginPath();
  memCtx.moveTo(pts[0].x, ey);
  pts.forEach(p => memCtx.lineTo(p.x, p.y));
  memCtx.lineTo(pts[pts.length - 1].x, ey);
  memCtx.closePath();
  memCtx.fillStyle = grad;
  memCtx.fill();

  // Line
  memCtx.beginPath();
  memCtx.strokeStyle = '#58a6ff'; memCtx.lineWidth = 2;
  pts.forEach((p, i) => i === 0 ? memCtx.moveTo(p.x, p.y) : memCtx.lineTo(p.x, p.y));
  memCtx.stroke();

  // Dots
  if (pts.length > 0) {
    const last = pts[pts.length - 1];
    memCtx.beginPath();
    memCtx.arc(last.x, last.y, 4, 0, Math.PI * 2);
    memCtx.fillStyle = '#58a6ff'; memCtx.fill();
  }
}

// ── FLOW GRAPH ────────────────────────────────────────────────
function drawFlowGraph(graph) {
  if (!flowCanvas || !graph || !graph.nodes) return;
  flowGraph = graph;
  const ctx = flowCanvas.getContext('2d');
  const nodes = Object.values(graph.nodes);
  const edges = graph.edges || [];
  const cw = flowCanvas.offsetWidth || 400;
  const ch = 400;
  flowCanvas.width = cw; flowCanvas.height = ch;
  ctx.clearRect(0, 0, cw, ch);
  ctx.fillStyle = '#0d1117'; ctx.fillRect(0, 0, cw, ch);

  if (!nodes.length) {
    ctx.fillStyle = '#484f58'; ctx.font = '12px Inter'; ctx.textAlign = 'center';
    ctx.fillText('No flow data — run: npm run explore -- <url>', cw / 2, ch / 2);
    return;
  }

  const n = nodes.length;
  const positions = {};
  nodes.forEach((node, i) => {
    const angle = (i / n) * Math.PI * 2 - Math.PI / 2;
    const r = Math.min(cw, ch) * (n <= 3 ? 0.2 : 0.34);
    positions[node.id] = {
      x: cw / 2 + Math.cos(angle) * r,
      y: ch / 2 + Math.sin(angle) * r,
    };
  });

  // Edges
  edges.forEach(edge => {
    const from = positions[edge.from], to = positions[edge.to];
    if (!from || !to) return;
    ctx.strokeStyle = '#30363d'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(to.x, to.y); ctx.stroke();
    const a = Math.atan2(to.y - from.y, to.x - from.x);
    const ax = to.x - 16 * Math.cos(a), ay = to.y - 16 * Math.sin(a);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax - 7 * Math.cos(a - .45), ay - 7 * Math.sin(a - .45));
    ctx.lineTo(ax - 7 * Math.cos(a + .45), ay - 7 * Math.sin(a + .45));
    ctx.closePath(); ctx.fillStyle = '#30363d'; ctx.fill();
    if (edge.label) {
      ctx.fillStyle = '#484f58'; ctx.font = '9px Inter'; ctx.textAlign = 'center';
      ctx.fillText(truncate(edge.label, 10), (from.x + to.x) / 2, (from.y + to.y) / 2 - 4);
    }
  });

  // Nodes
  nodes.forEach(node => {
    const pos = positions[node.id];
    if (!pos) return;
    const hasErr = node.error_count > 0;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 20, 0, Math.PI * 2);
    ctx.fillStyle = hasErr ? '#1a0000' : '#161b22';
    ctx.fill();
    ctx.strokeStyle = hasErr ? '#f85149' : '#1f6feb'; ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = hasErr ? '#f85149' : '#e6edf3';
    ctx.font = 'bold 11px JetBrains Mono, monospace';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(hasErr ? '✗' : '●', pos.x, pos.y);

    ctx.fillStyle = '#8b949e'; ctx.font = '9px Inter';
    ctx.textBaseline = 'top'; ctx.textAlign = 'center';
    ctx.fillText(truncate(node.label || node.id, 18), pos.x, pos.y + 24);
  });
}

document.getElementById('loadFlowBtn').addEventListener('click', async () => {
  const info = document.getElementById('flowInfo');
  info.textContent = 'Loading…';
  const sessions = await fetch(API + '/api/sessions').then(r => r.json()).catch(() => []);
  const exp = sessions.filter(s => s.session_id.startsWith('explorer-'));
  if (!exp.length) { info.textContent = 'No explorer sessions. Run: npm run explore -- <url>'; return; }
  const graph = await fetch(API + '/api/sessions/' + exp[0].session_id + '/flow').then(r => r.json()).catch(() => null);
  if (graph) { drawFlowGraph(graph); info.textContent = exp[0].session_id.slice(0, 28); }
  else info.textContent = 'No flow data yet';
});

// ── SCREENSHOTS ───────────────────────────────────────────────
async function loadScreenshots() {
  const shots = await fetch(API + '/api/screenshots').then(r => r.json()).catch(() => []);
  document.getElementById('screenshotCount').textContent = shots.length + ' captured';
  const empty = screenshotGrid.querySelector('.empty-state');
  if (empty && shots.length) empty.remove();
  shots.forEach(shot => {
    if (screenshotGrid.querySelector(`[data-name="${shot.name}"]`)) return;
    const card = document.createElement('div');
    card.className = 'screenshot-card';
    card.dataset.name = shot.name;
    card.innerHTML = `<img src="${shot.url}" alt="${shot.name}" loading="lazy"><div class="sc-name">${shot.name}</div>`;
    card.addEventListener('click', () => {
      document.getElementById('lightboxImg').src = shot.url;
      document.getElementById('lightboxLabel').textContent = shot.name;
      document.getElementById('lightbox').classList.add('open');
    });
    screenshotGrid.appendChild(card);
  });
}
document.getElementById('loadScreensBtn').addEventListener('click', loadScreenshots);
document.getElementById('lightboxClose').addEventListener('click', () => document.getElementById('lightbox').classList.remove('open'));
document.getElementById('lightboxBg').addEventListener('click', () => document.getElementById('lightbox').classList.remove('open'));

// ── REMOTE REPL ───────────────────────────────────────────────
function handleReplResult(msg) {
  const line = document.createElement('div');
  line.className = 'repl-line ' + (msg.error ? 'err' : 'output');
  line.textContent = msg.error ? msg.error : (msg.result || 'undefined');
  replOutput.appendChild(line);
  replOutput.scrollTop = replOutput.scrollHeight;
  // Also echo back to terminal
  appendTerminalLine({
    type: msg.error ? 'error' : 'console',
    severity: msg.error ? 'error' : 'info',
    message: 'REPL: ' + (msg.error ? msg.error : msg.result),
    source: 'repl', timestamp: Date.now(), session_id: 'repl',
    context: { route: '<repl>' }, data: {},
  });
}

function sendRepl(code) {
  if (!code.trim()) return;
  replHistory.unshift(code);
  replHistoryIdx = -1;

  const line = document.createElement('div');
  line.className = 'repl-line input';
  line.textContent = code;
  replOutput.appendChild(line);
  replOutput.scrollTop = replOutput.scrollHeight;

  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ action: 'repl', code, repl_id: Date.now().toString(36) }));
  } else {
    // Fallback to HTTP
    fetch(API + '/api/repl', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
  }
}

document.getElementById('replRunBtn').addEventListener('click', () => {
  sendRepl(replInput.value); replInput.value = '';
});
replInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter')     { sendRepl(replInput.value); replInput.value = ''; }
  if (e.key === 'ArrowUp' && replHistory.length) {
    replHistoryIdx = Math.min(replHistoryIdx + 1, replHistory.length - 1);
    replInput.value = replHistory[replHistoryIdx] || '';
  }
  if (e.key === 'ArrowDown') {
    replHistoryIdx = Math.max(-1, replHistoryIdx - 1);
    replInput.value = replHistoryIdx >= 0 ? replHistory[replHistoryIdx] : '';
  }
});

// ── NETWORK MOCKER ────────────────────────────────────────────
function renderMockRules() {
  if (!mockRules.length) {
    mockRulesEl.innerHTML = '<div class="empty-state">No mock rules. Add one above.</div>';
    return;
  }
  mockRulesEl.innerHTML = mockRules.map((r, i) => `
    <div class="mock-rule">
      <div class="mock-rule-info">
        <div class="mock-rule-url">${escHtml(r.url)}</div>
        <div class="mock-rule-detail">Status: ${r.status} | Delay: ${r.delay || 0}ms | ${r.enabled === false ? '⏸ Disabled' : '▶ Active'}</div>
      </div>
      <div class="mock-rule-actions">
        <button class="toggle-rule" onclick="toggleMockRule(${i})">${r.enabled !== false ? '⏸ Disable' : '▶ Enable'}</button>
        <button class="mock-rule-del" onclick="deleteMockRule(${i})">✕ Delete</button>
      </div>
    </div>`).join('');
}

function pushMockRules() {
  const active = mockRules.filter(r => r.enabled !== false);
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ action: 'mock', rules: active }));
  }
  fetch(API + '/api/mock', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rules: active }) });
}

document.getElementById('addMockBtn').addEventListener('click', () => {
  const url    = document.getElementById('mockUrl').value.trim();
  const status = parseInt(document.getElementById('mockStatus').value) || 200;
  const delay  = parseInt(document.getElementById('mockDelay').value) || 0;
  const body   = document.getElementById('mockBody').value.trim();
  if (!url) return;
  mockRules.push({ url, status, delay, body, enabled: true });
  renderMockRules(); pushMockRules();
  document.getElementById('mockUrl').value = '';
  document.getElementById('mockBody').value = '';
});
window.toggleMockRule = (i) => { mockRules[i].enabled = mockRules[i].enabled === false; renderMockRules(); pushMockRules(); };
window.deleteMockRule = (i) => { mockRules.splice(i, 1); renderMockRules(); pushMockRules(); };

// ── BREADCRUMB TOAST ──────────────────────────────────────────
function showBreadcrumbToast(event) {
  const crumbs = (event.data && event.data.breadcrumbs) || [];
  const trail = crumbs.map(c => c.type + '(' + (c.msg || '').slice(0, 18) + ')').join(' → ');
  document.getElementById('toastBody').textContent = trail;
  document.getElementById('breadcrumbToast').style.display = 'block';
  setTimeout(() => document.getElementById('breadcrumbToast').style.display = 'none', 8000);
}
document.getElementById('toastClose').addEventListener('click', () => {
  document.getElementById('breadcrumbToast').style.display = 'none';
});

// ── FILTER + SEARCH ───────────────────────────────────────────
document.getElementById('filterTabs').addEventListener('click', (e) => {
  const btn = e.target.closest('.filter-tab');
  if (!btn) return;
  document.querySelectorAll('.filter-tab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  currentFilter = btn.dataset.filter;
  rebuildTerminal();
});

document.getElementById('searchInput').addEventListener('input', (e) => {
  searchQuery = e.target.value.toLowerCase();
  rebuildTerminal();
});

function matchesFilter(event) {
  if (currentFilter !== 'all') {
    if (currentFilter === 'error' && event.severity !== 'error' && event.severity !== 'critical') return false;
    if (currentFilter === 'warn'  && event.severity !== 'warn') return false;
    if (currentFilter === 'security' && !event.leak) return false;
    if (!['error','warn','security'].includes(currentFilter) && event.type !== currentFilter) return false;
  }
  if (searchQuery) {
    const hay = (event.message || '') + (event.type || '') + (event.source || '') + (event.context && event.context.route || '');
    return hay.toLowerCase().includes(searchQuery);
  }
  return true;
}

function rebuildTerminal() {
  terminal.innerHTML = '';
  const visible = allEvents.filter(matchesFilter);
  visible.slice(-500).forEach(e => appendTerminalLine(e));
  // FIX-05: Re-show welcome banner when terminal is empty after clear/filter
  if (!visible.length && !terminal.querySelector('.log-line')) {
    const welcome = document.createElement('div');
    welcome.className = 'terminal-welcome';
    welcome.innerHTML =
      '<span style="color:#58a6ff;font-weight:700">FlowGuard</span> ' +
      '<span style="color:#484f58">— Waiting for events…</span> ' +
      '<span style="color:#30363d">Inject the agent or run the explorer to start capturing.</span>';
    terminal.appendChild(welcome);
  }
}

// ── ACTIVITY BAR PANEL SWITCHING ─────────────────────────────
function setActivePanel(name) {
  document.querySelectorAll('.ab-item[data-panel]').forEach(b => b.classList.toggle('active', b.dataset.panel === name));
  document.querySelectorAll('.panel-content').forEach(p => p.classList.toggle('active', p.id === 'panel-' + name));
  if (name === 'screens') loadScreenshots();
  if (name === 'memory')  drawMemoryChart();
}

document.querySelectorAll('.ab-item[data-panel]').forEach(btn => {
  btn.addEventListener('click', () => setActivePanel(btn.dataset.panel));
});

// ── CONTROLS ──────────────────────────────────────────────────
document.getElementById('autoScrollToggle').addEventListener('change', (e) => { autoScroll = e.target.checked; });

document.getElementById('pauseBtn').addEventListener('click', () => {
  paused = !paused;
  document.getElementById('pauseBtn').textContent = paused ? '▶' : '⏸';
  document.getElementById('pauseBtn').title = paused ? 'Resume' : 'Pause';
});

document.getElementById('clearBtn').addEventListener('click', () => {
  terminal.innerHTML = '';
  allEvents = [];
  stats = { errors: 0, warns: 0, apis: 0, events: 0, leaks: 0 };
  updateStats();
});

document.getElementById('exportBtn').addEventListener('click', async () => {
  const sid = sessionSelect.value;
  if (sid) { window.open(API + '/api/sessions/' + sid + '/export'); return; }
  const blob = new Blob([JSON.stringify(allEvents, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = 'flowguard-session.json'; a.click();
});

// FLOW-01: HAR Export
document.getElementById('harExportBtn').addEventListener('click', async () => {
  const sid = sessionSelect.value;
  if (sid) {
    window.open(API + '/api/sessions/' + sid + '/har');
    return;
  }
  // Build client-side HAR from live events
  const apiEvents = allEvents.filter(e => e.data && e.data.api_url);
  const entries = apiEvents.map(e => {
    const d = e.data;
    return {
      startedDateTime: new Date(e.timestamp).toISOString(),
      time: d.api_duration_ms || 0,
      request: { method: d.api_method || 'GET', url: d.api_url || '', httpVersion: 'HTTP/1.1', cookies: [], headers: [], queryString: [], headersSize: -1, bodySize: -1 },
      response: { status: d.api_status || 0, statusText: d.api_status >= 400 ? 'Error' : 'OK', httpVersion: 'HTTP/1.1', cookies: [], headers: [], content: { size: 0, mimeType: 'application/json' }, redirectURL: '', headersSize: -1, bodySize: -1 },
      cache: {},
      timings: { send: 0, wait: Math.round((d.api_duration_ms || 0) * 0.8), receive: Math.round((d.api_duration_ms || 0) * 0.2) },
    };
  });
  const har = { log: { version: '1.2', creator: { name: 'FlowGuard', version: '1.0' }, pages: [], entries } };
  const blob = new Blob([JSON.stringify(har, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = 'flowguard-live.har'; a.click();
});

document.getElementById('reportBtn').addEventListener('click', async () => {
  const sessions = await fetch(API + '/api/sessions').then(r => r.json()).catch(() => []);
  if (!sessions.length) { alert('No sessions yet — inject the agent and trigger some events first'); return; }
  window.open(API + '/api/report/' + sessions[0].session_id);
});

// FLOW-03: Playwright test generator
document.getElementById('playwrightBtn').addEventListener('click', async () => {
  const sid = sessionSelect.value;
  if (!sid) {
    alert('Select a session from the dropdown first');
    return;
  }
  window.open(API + '/api/sessions/' + sid + '/playwright-test');
});

// FLOW-07: DOM Snapshot loader
document.getElementById('loadSnapshotsBtn').addEventListener('click', async () => {
  const sid = sessionSelect.value;
  const snapshotList = document.getElementById('snapshotList');
  const snapshotCount = document.getElementById('snapshotCount');

  if (!sid) {
    snapshotList.innerHTML = '<div class="empty-state" style="font-size:11px;color:#d29922">Select a session first</div>';
    return;
  }

  snapshotList.innerHTML = '<div class="empty-state" style="font-size:11px;color:#58a6ff">Loading…</div>';
  const snaps = await fetch(API + '/api/sessions/' + sid + '/snapshots').then(r => r.json()).catch(() => []);
  snapshotCount.textContent = snaps.length + ' captured';

  if (!snaps.length) {
    snapshotList.innerHTML = '<div class="empty-state" style="font-size:11px">No DOM snapshots yet<br><span style="color:#484f58">Inject agent and navigate pages</span></div>';
    return;
  }

  snapshotList.innerHTML = '';
  snaps.forEach(s => {
    const card = document.createElement('div');
    card.className = 'snapshot-card';
    const ts = new Date(s.timestamp).toTimeString().slice(0, 8);
    const kb = (s.html_length / 1024).toFixed(1);
    card.innerHTML =
      `<span class="snap-route" title="${escHtml(s.route)}">${escHtml(truncate(s.route, 28))}</span>` +
      `<span class="snap-meta">${kb}KB · ${ts}</span>` +
      `<button class="panel-btn" style="font-size:9px;padding:1px 6px" title="View DOM">👁</button>`;

    card.querySelector('button').addEventListener('click', async () => {
      const full = await fetch(API + '/api/sessions/' + sid + '/snapshots/' + s.timestamp)
        .then(r => r.json()).catch(() => null);
      if (!full || !full.html) { alert('Snapshot not found'); return; }
      const win = window.open('', '_blank');
      win.document.write(full.html);
      win.document.close();
    });
    snapshotList.appendChild(card);
  });
});

// ── SESSION SELECTOR ──────────────────────────────────────────
const seenSessions = new Set();
function updateSessionSelector(sessionId) {
  if (!sessionId || seenSessions.has(sessionId)) return;
  seenSessions.add(sessionId);
  const opt = document.createElement('option');
  opt.value = sessionId;
  opt.textContent = sessionId.slice(0, 28);
  sessionSelect.appendChild(opt);
}

sessionSelect.addEventListener('change', async () => {
  const sid = sessionSelect.value;
  if (!sid) return;
  const events = await fetch(API + '/api/sessions/' + sid + '/events?limit=500').then(r => r.json()).catch(() => []);
  allEvents = events;
  rebuildTerminal();

  // FLOW-08: Load grouped errors instead of raw dump
  errorList.innerHTML = '<div class="empty-state" style="color:#58a6ff">Loading grouped errors…</div>';
  const grouped = await fetch(API + '/api/sessions/' + sid + '/errors/grouped').then(r => r.json()).catch(() => null);

  if (grouped && grouped.length) {
    errorList.innerHTML = '';
    grouped.forEach(g => {
      const card = document.createElement('div');
      card.className = `error-card ${g.severity === 'critical' ? 'error' : g.severity}`;
      const ts = new Date(g.last_seen).toTimeString().slice(0, 8);
      card.innerHTML = `
        <div class="error-card-header">
          <div class="error-card-msg">${escHtml(g.message || '')}</div>
          <span class="badge badge-${g.severity === 'critical' ? 'error' : g.severity}">${(g.severity || 'info').toUpperCase()}</span>
          ${g.count > 1 ? `<span class="badge" style="background:#1f6feb22;color:#58a6ff;border:1px solid #1f6feb55">×${g.count}</span>` : ''}
        </div>
        <div class="error-card-meta">
          <span class="error-source">${g.source || 'web'}</span>
          <span class="error-route">${g.type}</span>
          <span class="error-ts">${ts}</span>
        </div>
        ${g.stack ? `<div class="error-stack">${escHtml(g.stack.slice(0, 300))}</div>` : ''}
        <div class="error-actions">
          <button class="error-btn primary" onclick='openAIPanel(${JSON.stringify(g).replace(/'/g,"&#39;")})'>🤖 AI Fix</button>
          <button class="error-btn" onclick="copyToClipboard('${escHtml(g.message || '')}')">📋 Copy</button>
          ${g.count > 1 ? `<span style="opacity:.5;font-size:11px;margin-left:8px">First: ${new Date(g.first_seen).toTimeString().slice(0,8)} · Sessions: ${g.sessions.length}</span>` : ''}
        </div>`;
      errorList.appendChild(card);
    });
  } else if (grouped) {
    errorList.innerHTML = '<div class="empty-state">No errors in this session ✓</div>';
  } else {
    // Fallback to raw display if grouped endpoint fails
    const errs = events.filter(e => e.severity === 'error' || e.severity === 'warn');
    if (errs.length) { errorList.innerHTML = ''; errs.forEach(e => prependErrorCard(e)); }
    else errorList.innerHTML = '<div class="empty-state">No errors in this session</div>';
  }
});

// ── STATS ─────────────────────────────────────────────────────
function updateStats() {
  const set = (id, chipId, val) => {
    document.getElementById(id).textContent = val;
    document.getElementById(chipId).classList.toggle('has-data', val > 0);
  };
  set('statErrors', 'chipErrors', stats.errors);
  set('statWarns',  'chipWarns',  stats.warns);
  set('statApis',   'chipApis',   stats.apis);
  set('statEvents', 'chipEvents', stats.events);
  set('statLeaks',  'chipLeaks',  stats.leaks);
  // Update Problems sidebar icon
  if (problemsIcon) problemsIcon.textContent = stats.errors > 0 ? '🔴' : '⬛';
  if (problemsBadge) {
    problemsBadge.textContent  = stats.errors > 0 ? stats.errors : '';
    problemsBadge.style.display = stats.errors > 0 ? 'inline-flex' : 'none';
  }
}

// ── KEYBOARD SHORTCUTS (like VS Code) ─────────────────────────
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key === 'l') { document.getElementById('clearBtn').click(); e.preventDefault(); }
  if (e.ctrlKey && e.key === 'f') { document.getElementById('searchInput').focus(); e.preventDefault(); }
  if (e.ctrlKey && e.key === 'p') { document.getElementById('pauseBtn').click(); e.preventDefault(); }
  if (e.key === 'Escape') closeAIPanel();
  // Ctrl+1..8 → switch panels
  const panels = ['terminal','errors','network','flow','screens','repl','mocker','memory'];
  if (e.ctrlKey && e.key >= '1' && e.key <= '8') {
    setActivePanel(panels[parseInt(e.key) - 1]); e.preventDefault();
  }
});

// ── UTILS ─────────────────────────────────────────────────────
function escHtml(s) {
  return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function truncate(s, n) { return s && s.length > n ? s.slice(0, n) + '…' : (s || ''); }
function copyToClipboard(text) {
  navigator.clipboard && navigator.clipboard.writeText(String(text)).catch(() => {});
}
window.copyToClipboard = copyToClipboard;

// ── INIT ──────────────────────────────────────────────────────
connect();
setActivePanel('errors'); // Default right panel = Problems

// Wire Command Runner
const cmdInput  = document.getElementById('cmdInput');
const cmdRunBtn = document.getElementById('cmdRunBtn');
const cmdCwd    = document.getElementById('cmdCwd');

if (cmdRunBtn) {
  cmdRunBtn.addEventListener('click', () => {
    runCommand(cmdInput.value, cmdCwd.value);
    cmdInput.value = '';
  });
}

if (cmdInput) {
  cmdInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      runCommand(cmdInput.value, cmdCwd.value);
      cmdInput.value = '';
    }
  });
}

// Load past sessions on startup
fetch(API + '/api/sessions').then(r => r.json()).then(sessions => {
  sessions.forEach(s => updateSessionSelector(s.session_id));
}).catch(() => {});

// Keyboard shortcuts hint
console.info('[FlowGuard] Shortcuts: Ctrl+L=clear, Ctrl+F=search, Ctrl+P=pause, Ctrl+1-8=panels, Esc=close AI');

// ── FLOW-02: SESSION TIMELINE REPLAY ─────────────────────────────────────────
let replayEvents = [];
let replayIdx    = 0;
let replayTimer  = null;
let isReplaying  = false;

const replayBar      = document.getElementById('replayBar');
const replaySlider   = document.getElementById('replaySlider');
const replayTs       = document.getElementById('replayTs');
const replayPlayBtn  = document.getElementById('replayPlayBtn');

function startReplay(events) {
  replayEvents = [...events].sort((a, b) => a.timestamp - b.timestamp);
  replaySlider.max = Math.max(1, replayEvents.length - 1);
  replaySlider.value = 0;
  replayIdx = 0;
  replayBar.style.display = 'flex';
  updateReplayTs();
}

function updateReplayTs() {
  const total = replayEvents.length;
  const cur   = Math.min(parseInt(replaySlider.value), total);
  const ts    = replayEvents[cur] ? new Date(replayEvents[cur].timestamp).toTimeString().slice(0, 8) : '--:--:--';
  replayTs.textContent = `${ts}  ${cur}/${total}`;
}

function applyReplayAt(idx) {
  // Rebuild terminal up to idx
  terminal.innerHTML = '';
  replayEvents.slice(0, idx + 1).forEach(e => appendTerminalLine(e));
}

replaySlider.addEventListener('input', () => {
  replayIdx = parseInt(replaySlider.value);
  applyReplayAt(replayIdx);
  updateReplayTs();
});

replayPlayBtn.addEventListener('click', () => {
  if (isReplaying) {
    clearInterval(replayTimer);
    isReplaying = false;
    replayPlayBtn.textContent = '▶';
    return;
  }
  if (replayIdx >= replayEvents.length - 1) replayIdx = 0;
  isReplaying = true;
  replayPlayBtn.textContent = '⏸';

  replayTimer = setInterval(() => {
    replayIdx++;
    replaySlider.value = replayIdx;
    appendTerminalLine(replayEvents[replayIdx]);
    updateReplayTs();
    if (autoScroll) terminal.scrollTop = terminal.scrollHeight;

    if (replayIdx >= replayEvents.length - 1) {
      clearInterval(replayTimer);
      isReplaying = false;
      replayPlayBtn.textContent = '▶';
    }
  }, 120); // ~8 events/s — fast enough to feel live, slow enough to read
});

// Trigger replay when session changes — hook into existing session selector
const _origSessionChange = sessionSelect.onchange;
sessionSelect.addEventListener('change', () => {
  // After a brief delay to let the main handler load events, start replay
  setTimeout(() => {
    if (allEvents.length && sessionSelect.value) {
      startReplay(allEvents);
    } else {
      replayBar.style.display = 'none';
    }
  }, 800);
});

// ── FLOW-05: BASELINE SESSION PINNING ────────────────────────────────────────
let baselineSessionId = localStorage.getItem('fg_baseline_session') || null;

function updateBaselineBadges() {
  document.querySelectorAll('#sessionSelect option').forEach(opt => {
    const isBase = opt.value === baselineSessionId;
    opt.textContent = opt.value
      ? opt.value.slice(0, 24) + (isBase ? ' ⭐ baseline' : '')
      : 'All Sessions';
  });
}

// Add "Pin as Baseline" button after session selector load
const _origUpdateSessionSelector = updateSessionSelector;
function updateSessionSelector(sessionId) {
  if (!sessionId || seenSessions.has(sessionId)) return;
  seenSessions.add(sessionId);
  const opt = document.createElement('option');
  opt.value = sessionId;
  opt.textContent = sessionId.slice(0, 24) + (sessionId === baselineSessionId ? ' ⭐ baseline' : '');
  sessionSelect.appendChild(opt);
}

// ── FLOW-05: baseline button (injected into titlebar) ────────────────────────
(function injectBaselineBtn() {
  const btn = document.createElement('button');
  btn.className = 'tb-btn';
  btn.id = 'baselineBtn';
  btn.title = 'Pin selected session as regression baseline';
  btn.textContent = '⭐ Pin';
  btn.addEventListener('click', () => {
    const sid = sessionSelect.value;
    if (!sid) { alert('Select a session first'); return; }
    baselineSessionId = sid;
    localStorage.setItem('fg_baseline_session', sid);
    updateBaselineBadges();
    btn.textContent = '⭐ Pinned!';
    setTimeout(() => { btn.textContent = '⭐ Pin'; }, 1500);
  });
  // Insert before the export button
  const exportBtn = document.getElementById('exportBtn');
  exportBtn.parentNode.insertBefore(btn, exportBtn);
})();

// ── THEME TOGGLE ────────────────────────────────────────────────
(function initTheme() {
  const themeBtn = document.getElementById('themeToggleBtn');
  if (!themeBtn) return;

  // Restore saved preference
  const saved = localStorage.getItem('fg_theme') || 'dark';
  applyTheme(saved);

  themeBtn.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme') || 'dark';
    applyTheme(current === 'dark' ? 'light' : 'dark');
  });

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('fg_theme', theme);
    if (themeBtn) {
      themeBtn.textContent = theme === 'dark' ? '☀ Light' : '🌙 Dark';
      themeBtn.title = theme === 'dark' ? 'Switch to Light mode' : 'Switch to Dark mode';
    }
  }
})();
