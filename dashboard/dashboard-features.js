// ═══════════════════════════════════════════════════════════════════════════════
// FlowGuard — dashboard-features.js
// Handles: source filter pills, split-view terminal, connected-apps panel
// NOTE: escHtml and API are already defined in dashboard.js — don't redeclare!
// ═══════════════════════════════════════════════════════════════════════════════

// ── Helpers (escHtml not in dashboard.js so we define it here) ───────────────
function escHtml(s) {
  return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// SOURCE_COLORS — used by both features in this file
const SOURCE_COLORS = {
  'web':            '#58a6ff',
  'flowguard-hub':  '#f78166',
  'simulator-os':   '#3fb950',
  'vite':           '#bc8cff',
  'node':           '#d29922',
  'react':          '#79c0ff',
  'android':        '#a8ff3e',
  'python':         '#ffd43b',
  'php':            '#a78bfa',
};

function getSourceColor(source = '') {
  const k = String(source).toLowerCase();
  for (const [key, val] of Object.entries(SOURCE_COLORS)) {
    if (k.includes(key)) return val;
  }
  return '#8b949e';
}

// ── Source Filter Bar ─────────────────────────────────────────────────────────
// The bar itself is rendered in index.html — we just wire the pills here.
const filterBar  = document.getElementById('sourceFilterBar');
const activeSrcs = new Set(['all']);

function addSourcePill(src) {
  if (!src || src === 'undefined') return;
  if (document.querySelector(`.source-pill[data-source="${CSS.escape(src)}"]`)) return;

  const color = getSourceColor(src);
  const pill  = document.createElement('button');
  pill.className    = 'source-pill';
  pill.dataset.source = src;
  pill.title        = `Show only events from "${src}" — Ctrl+Click to multi-select`;
  pill.textContent  = '● ' + src;
  pill.style.cssText = `
    font-size:10px;padding:2px 10px;border-radius:10px;cursor:pointer;
    border:1px solid ${color}44;background:var(--bg4,#21262d);color:${color};
    transition:all .15s;white-space:nowrap;
  `;
  pill.addEventListener('click', (e) => {
    if (e.ctrlKey || e.metaKey) {
      activeSrcs.delete('all');
      activeSrcs.has(src) ? activeSrcs.delete(src) : activeSrcs.add(src);
      if (!activeSrcs.size) activeSrcs.add('all');
    } else {
      activeSrcs.clear();
      activeSrcs.add(src);
    }
    updatePillStyles();
    applySourceFilter();
  });

  // Insert before the flex spacer (last two children: spacer + Split View btn)
  const spacer = filterBar?.querySelector('span[style*="flex:1"]');
  if (spacer) filterBar.insertBefore(pill, spacer);
  else filterBar?.appendChild(pill);
}

function updatePillStyles() {
  document.querySelectorAll('.source-pill').forEach(pill => {
    const src     = pill.dataset.source;
    const active  = activeSrcs.has(src);
    const color   = getSourceColor(src);
    if (active) {
      pill.style.background = src === 'all'
        ? 'linear-gradient(135deg,#1f6feb44,#1158c722)'
        : `linear-gradient(135deg,${color}44,${color}22)`;
      pill.style.border     = `1px solid ${src === 'all' ? '#58a6ff' : color}`;
      pill.style.color      = src === 'all' ? '#58a6ff' : color;
      pill.style.fontWeight = '700';
    } else {
      pill.style.background = 'var(--bg4,#21262d)';
      pill.style.border     = `1px solid ${color}33`;
      pill.style.color      = '#484f58';
      pill.style.fontWeight = '400';
    }
  });
}

function applySourceFilter() {
  const all = activeSrcs.has('all');
  document.querySelectorAll('#terminal .log-line, #terminalLog .log-line').forEach(line => {
    const src = (line.dataset.source || line.querySelector('.log-source')?.textContent || '').toLowerCase();
    line.style.display = (all || [...activeSrcs].some(s => src.includes(s) || s.includes(src))) ? '' : 'none';
  });
}

// Wire "All Sources" pill click (already in DOM)
document.querySelector('.source-pill[data-source="all"]')?.addEventListener('click', () => {
  activeSrcs.clear();
  activeSrcs.add('all');
  updatePillStyles();
  applySourceFilter();
});

// ── Split View ────────────────────────────────────────────────────────────────
// splitViewContainer is already in the DOM (display:none). We fill and show it.
const splitContainer = document.getElementById('splitViewContainer');
const splitToggleBtn = document.getElementById('splitViewToggle');
const sourceState    = {};   // source → { paused, count }
let   splitActive    = false;

function buildSplitView(sources) {
  if (!splitContainer) return;
  splitContainer.innerHTML = '';
  splitContainer.style.cssText = `
    display:flex; flex-shrink:0; height:240px;
    background:var(--bg,#0d1117); border-bottom:2px solid var(--border,#30363d);
    overflow:hidden;
  `;

  sources.forEach((src, i) => {
    if (!sourceState[src]) sourceState[src] = { paused: false, count: 0 };
    const color = getSourceColor(src);

    const col = document.createElement('div');
    col.style.cssText = `
      flex:1;display:flex;flex-direction:column;min-width:0;
      ${i < sources.length - 1 ? 'border-right:4px solid var(--bg,#0d1117)' : ''}
    `;

    // Column header
    const hdr = document.createElement('div');
    hdr.style.cssText = `
      display:flex;align-items:center;gap:6px;padding:4px 10px;
      background:${color}18;border-bottom:2px solid ${color}44;flex-shrink:0;
    `;
    hdr.innerHTML = `
      <span style="width:7px;height:7px;border-radius:50%;background:${color};
        box-shadow:0 0 6px ${color};display:inline-block;flex-shrink:0;
        animation:blink 1.5s ease-in-out infinite"></span>
      <span style="font-size:11px;font-weight:700;color:${color};flex:1;
        overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(src)}</span>
      <span id="spCount-${src}" style="font-size:9px;color:#8b949e">0 events</span>
      <button id="spPause-${src}" style="
        font-size:9px;background:none;border:1px solid #30363d;color:#8b949e;
        border-radius:4px;padding:2px 8px;cursor:pointer;transition:all .15s;
        font-family:inherit
      " title="Pause/Resume this source">⏸ Pause</button>
      <button id="spClear-${src}" style="
        font-size:9px;background:none;border:1px solid #30363d;color:#8b949e;
        border-radius:4px;padding:2px 8px;cursor:pointer;transition:all .15s;
        font-family:inherit
      " title="Clear this pane">🗑</button>
    `;

    const logEl = document.createElement('div');
    logEl.id = `spLog-${src}`;
    logEl.style.cssText = `
      flex:1;overflow-y:auto;font-family:var(--mono,'JetBrains Mono',monospace);
      font-size:10px;padding:2px 0;background:var(--bg,#0d1117);
    `;

    col.appendChild(hdr);
    col.appendChild(logEl);
    splitContainer.appendChild(col);

    // Store log element reference
    sourceState[src].el = logEl;

    // Pause btn
    document.getElementById(`spPause-${src}`)?.addEventListener('click', function() {
      sourceState[src].paused = !sourceState[src].paused;
      this.textContent  = sourceState[src].paused ? '▶ Resume' : '⏸ Pause';
      this.style.color  = sourceState[src].paused ? '#d29922' : '#8b949e';
    });
    // Clear btn
    document.getElementById(`spClear-${src}`)?.addEventListener('click', () => {
      logEl.innerHTML = '';
      sourceState[src].count = 0;
      const c = document.getElementById(`spCount-${src}`);
      if (c) c.textContent = '0 events';
    });
  });
}

function appendToSplitLog(source, event) {
  const state = sourceState[source];
  if (!state?.el || state.paused) return;

  state.count++;
  const countEl = document.getElementById(`spCount-${source}`);
  if (countEl) countEl.textContent = `${state.count} evt`;

  const color    = getSourceColor(source);
  const sev      = (event.severity || 'debug').toLowerCase();
  const sevColor = { error:'#f85149',critical:'#ff6e6e',warn:'#d29922',info:'#58a6ff',debug:'#484f58' }[sev] || '#484f58';
  const ts       = new Date(event.timestamp || Date.now()).toTimeString().slice(0,8);
  const msg      = String(event.message || '').slice(0, 140);

  const line = document.createElement('div');
  line.style.cssText = `
    display:flex;gap:6px;padding:2px 8px;align-items:baseline;
    border-bottom:1px solid var(--border2,#1c2129);
    ${sev === 'error' || sev === 'critical' ? 'background:#f8514910;' : ''}
  `;
  line.innerHTML =
    `<span style="color:#484f58;font-size:9px;flex-shrink:0">${ts}</span>` +
    `<span style="color:${sevColor};font-size:9px;font-weight:700;flex-shrink:0;min-width:28px">${sev.toUpperCase().slice(0,4)}</span>` +
    `<span style="color:var(--text,#e6edf3);font-size:10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escHtml(msg)}">${escHtml(msg)}</span>`;

  state.el.appendChild(line);
  state.el.scrollTop = state.el.scrollHeight;
  // Cap at 300 lines per pane
  while (state.el.children.length > 300) state.el.removeChild(state.el.firstChild);
}

// Wire the Split View button
splitToggleBtn?.addEventListener('click', () => {
  if (splitActive) {
    splitContainer.style.display = 'none';
    splitContainer.innerHTML     = '';
    splitActive = false;
    splitToggleBtn.textContent   = '⊞ Split View';
    splitToggleBtn.style.background = 'linear-gradient(135deg,#1f6feb,#1158c7)';
    splitToggleBtn.style.color   = '#fff';
  } else {
    let srcs = Object.keys(sourceState).filter(s => sourceState[s].count > 0 || sourceState[s].el);
    if (!srcs.length) srcs = ['simulator-os', 'flowguard-hub'];

    // Ensure state objects exist
    srcs.forEach(s => { if (!sourceState[s]) sourceState[s] = { paused: false, count: 0 }; });

    buildSplitView(srcs);
    splitContainer.style.display = 'flex';
    splitActive = true;
    splitToggleBtn.textContent   = '⊠ Close Split';
    splitToggleBtn.style.background = 'linear-gradient(135deg,#238636,#1a6b2a)';
    splitToggleBtn.style.color   = '#fff';
  }
});

// ── Observe terminal log and route new lines to split panes + add source pills
const _splitTermLog = document.getElementById('terminal') || document.querySelector('.terminal-body') || document.getElementById('terminalLog');
if (_splitTermLog) {
  new MutationObserver(mutations => {
    mutations.forEach(m => m.addedNodes.forEach(node => {
      if (node.nodeType !== 1) return;
      const src = node.dataset?.source ||
                  node.querySelector?.('.log-source')?.textContent?.trim() || 'web';
      addSourcePill(src);

      if (splitActive) {
        if (!sourceState[src]) sourceState[src] = { paused: false, count: 0 };
        if (!sourceState[src].el) {
          // Add a new column on the fly for unknown sources
          buildSplitView(Object.keys(sourceState));
        }
        appendToSplitLog(src, {
          message:   node.querySelector?.('.log-msg')?.textContent || node.textContent?.slice(0,150) || '',
          severity:  node.querySelector?.('.log-sev,.log-type')?.textContent?.toLowerCase() || 'debug',
          timestamp: Date.now(),
        });
      }
    }));
  }).observe(_splitTermLog, { childList: true });

  // Seed pills from existing lines
  _splitTermLog.querySelectorAll('[data-source]').forEach(l => addSourcePill(l.dataset.source));
}

// Initial pill styles
updatePillStyles();


// ═══════════════════════════════════════════════════════════════════════════════
// CONNECTED APPS PANEL
// ═══════════════════════════════════════════════════════════════════════════════
// NOTE: 'API' variable is already declared in dashboard.js as const API = '';
// We use the global API variable directly.

async function loadConnectedApps() {
  const list = document.getElementById('appsList');
  if (!list) return;
  list.innerHTML = '<div style="font-size:11px;color:#58a6ff;padding:6px 8px">Loading…</div>';

  const apps = await fetch(API + '/api/connected-apps')
    .then(r => r.json()).catch(() => []);

  if (!apps.length) {
    list.innerHTML = `
      <div style="text-align:center;padding:20px;color:#484f58;font-size:12px">
        No apps connected yet.<br>
        <a href="/inject" target="_blank" style="color:#58a6ff">Open Inject Guide →</a>
      </div>`;
    return;
  }

  list.innerHTML = '';
  apps.forEach(app => {
    const color = getSourceColor(app.source || app.name || '');
    const alive = app.alive !== false;

    const card = document.createElement('div');
    card.style.cssText = `
      display:flex;align-items:center;gap:10px;padding:8px 12px;margin:4px 6px;
      background:var(--bg3,#161b22);border:1px solid var(--border,#30363d);
      border-radius:6px;border-left:3px solid ${alive ? color : '#484f58'};
      opacity:${alive ? '1' : '0.55'};transition:opacity .2s;
    `;

    const dot = `<span style="width:7px;height:7px;border-radius:50%;
      background:${alive ? color : '#484f58'};flex-shrink:0;display:inline-block;
      ${alive ? `box-shadow:0 0 5px ${color}` : ''}"></span>`;

    const ago = alive ? 'Live' : (app.last_seen_ago_s < 120 ? `${app.last_seen_ago_s}s ago` : 'Offline');

    card.innerHTML = `
      ${dot}
      <div style="flex:1;min-width:0">
        <div style="display:flex;align-items:center;gap:6px">
          <span style="font-size:12px;font-weight:600;color:${color}">${escHtml(app.name || app.source || 'Unknown')}</span>
          <span style="font-size:9px;padding:1px 6px;border-radius:8px;
            background:${alive ? color + '22' : '#21262d'};
            border:1px solid ${alive ? color + '44' : '#30363d'};
            color:${alive ? color : '#484f58'}">
            ${alive ? '● LIVE' : '○ Offline'}
          </span>
        </div>
        ${app.url ? `<a href="${escHtml(app.url)}" target="_blank" style="font-size:9px;color:#484f58">${escHtml(app.url)}</a>` : ''}
      </div>
      <div style="text-align:right;font-size:10px;color:${alive ? color : '#484f58'}">${ago}</div>
    `;
    list.appendChild(card);
  });
}

// Load when Apps tab clicked
document.querySelectorAll('[data-panel="apps"]').forEach(btn =>
  btn.addEventListener('click', () => loadConnectedApps())
);
document.getElementById('refreshAppsBtn')?.addEventListener('click', () => loadConnectedApps());

// Auto-refresh while panel is visible
setInterval(() => {
  if (document.getElementById('panel-apps')?.classList.contains('active')) {
    loadConnectedApps();
  }
}, 15_000);


// ═══════════════════════════════════════════════════════════════════════════════
// AI FIX BUTTON — opens the sliding panel with the most recent error
// ═══════════════════════════════════════════════════════════════════════════════
document.getElementById('aifixBtn')?.addEventListener('click', async () => {
  let latestError = null;

  // Try agent-brief for critical issues first
  try {
    const brief = await fetch(API + '/api/agent-brief').then(r => r.json());
    if (brief && brief.critical_issues && brief.critical_issues.length > 0) {
      latestError = {
        type: 'error', severity: 'critical',
        message: brief.critical_issues[0],
        source: 'flowguard-hub',
        session_id: brief.session_id || 'unknown',
        timestamp: Date.now(),
      };
    }
  } catch(e) {}

  // Fallback: grab first session's latest error event
  if (!latestError) {
    try {
      const sessions = await fetch(API + '/api/sessions').then(r => r.json());
      if (sessions && sessions.length > 0) {
        const sid = sessions[0].session_id;
        const evs = await fetch(API + `/api/sessions/${sid}/events?type=error&limit=1`).then(r => r.json()).catch(() => []);
        if (evs && evs.length > 0) latestError = evs[0];
      }
    } catch(e) {}
  }

  if (latestError) {
    openAIPanel(latestError);
  } else {
    // No errors — open panel with healthy state
    const panel    = document.getElementById('aiPanel');
    const backdrop = document.getElementById('aiBackdrop');
    const errMsg   = document.getElementById('aiErrorMsg');
    const fixEl    = document.getElementById('aiFix');
    errMsg.textContent = '';
    fixEl.className = 'ai-fix-body';
    fixEl.textContent = '✅ No errors detected.\n\nAll systems appear healthy.\nErrors will appear here as they are captured from connected apps.';
    panel.classList.add('open');
    backdrop.classList.add('open');
  }
});
