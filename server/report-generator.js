'use strict';
const fs = require('fs');
const path = require('path');

class ReportGenerator {
  static async generate(sessionId, store) {
    const events = store.getEvents(sessionId, {});
    const errors = events.filter(e => e.severity === 'error' || e.severity === 'critical');
    const warnings = events.filter(e => e.severity === 'warn');
    const apis = events.filter(e => e.type === 'api');
    const apiErrors = apis.filter(e => e.data && e.data.api_status >= 400);
    const routes = events.filter(e => e.type === 'route');
    const leaks = events.filter(e => e.leak);

    const screenshotDir = path.join(__dirname, '..', 'data', 'screenshots');
    let screenshots = [];
    if (fs.existsSync(screenshotDir)) {
      screenshots = fs.readdirSync(screenshotDir).filter(f => f.endsWith('.png'));
    }

    const errorRows = errors.map(e => `
      <tr class="error-row">
        <td>${new Date(e.timestamp).toISOString().slice(0, 19).replace('T', ' ')}</td>
        <td><span class="badge badge-${e.severity}">${e.severity.toUpperCase()}</span></td>
        <td>${e.source || 'web'}</td>
        <td>${escHtml(e.message || '')}</td>
        <td><pre class="stack-trace">${escHtml((e.stack || '').slice(0, 300))}</pre></td>
      </tr>`).join('');

    const apiRows = apiErrors.map(e => `
      <tr>
        <td>${new Date(e.timestamp).toISOString().slice(0, 19).replace('T', ' ')}</td>
        <td><code>${e.data.api_method || 'GET'}</code></td>
        <td>${escHtml(e.data.api_url || '')}</td>
        <td><span class="badge badge-${e.data.api_status >= 500 ? 'error' : 'warn'}">${e.data.api_status}</span></td>
        <td>${e.data.api_duration_ms || 0}ms</td>
      </tr>`).join('');

    const routeTrail = routes.map(e => `<span class="route-tag">${escHtml(e.data && e.data.to || '')}</span>`).join(' → ');

    const screenshotGrid = screenshots.slice(0, 20).map(f =>
      `<div class="screenshot-card"><img src="/screenshots/${f}" alt="${f}" /><p>${f.slice(0, 20)}</p></div>`
    ).join('');

    const leakRows = leaks.map(e => `
      <tr>
        <td>${new Date(e.timestamp).toISOString().slice(0, 19).replace('T', ' ')}</td>
        <td><strong>${escHtml(e.leak)}</strong></td>
        <td>${e.source || 'web'}</td>
        <td>${escHtml((e.message || '').slice(0, 100))}</td>
      </tr>`).join('');

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>FlowGuard Report — ${sessionId}</title>
  <link rel="icon" type="image/svg+xml" href="/favicon.svg">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500;700&display=swap" rel="stylesheet">
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    :root{
      --bg:#0d1117;--bg2:#161b22;--bg3:#21262d;--bg4:#30363d;
      --text:#e6edf3;--text2:#8b949e;--text3:#484f58;
      --red:#f85149;--yellow:#d29922;--green:#3fb950;
      --blue:#58a6ff;--purple:#bc8cff;--cyan:#79c0ff;
      --border:#30363d;
    }
    html{scroll-behavior:smooth}
    body{font-family:'Inter',sans-serif;background:var(--bg);color:var(--text);min-height:100vh}
    /* HERO */
    .report-hero{
      background:linear-gradient(135deg,#0d1117 0%,#0d1f2e 60%,#0d1117 100%);
      border-bottom:1px solid rgba(88,166,255,.15);
      padding:28px 32px 24px;position:relative;overflow:hidden;
    }
    .report-hero::before{
      content:'';position:absolute;inset:0;
      background:radial-gradient(ellipse 50% 100% at 80% 50%,rgba(31,111,235,.07),transparent);
    }
    .hero-inner{max-width:1100px;margin:0 auto;position:relative}
    .hero-row{display:flex;align-items:center;gap:14px;margin-bottom:6px}
    .hero-icon{font-size:32px;line-height:1;filter:drop-shadow(0 0 12px rgba(88,166,255,.5))}
    .hero-title{
      font-size:24px;font-weight:800;letter-spacing:-.3px;
      background:linear-gradient(135deg,#58a6ff,#79c0ff);
      -webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text;
    }
    .hero-sub{color:var(--text2);font-size:12px;font-weight:500}
    .hero-meta{
      display:flex;gap:16px;align-items:center;flex-wrap:wrap;
      font-size:11px;color:var(--text2);font-family:'JetBrains Mono',monospace;
      margin-top:10px;
    }
    .meta-chip{
      background:var(--bg2);border:1px solid var(--border);
      border-radius:20px;padding:3px 12px;
    }
    .meta-chip b{color:var(--text);font-weight:700}
    /* PRINT BUTTON */
    .print-btn{
      margin-left:auto;padding:6px 18px;border-radius:8px;cursor:pointer;
      background:linear-gradient(135deg,#1f6feb,#1158c7);
      border:1px solid rgba(88,166,255,.4);color:#fff;
      font-size:11px;font-weight:700;letter-spacing:.3px;
      transition:all .15s;white-space:nowrap;
    }
    .print-btn:hover{box-shadow:0 0 12px rgba(31,111,235,.4)}
    @media print{.print-btn{display:none}}
    /* BODY */
    .page-body{max-width:1100px;margin:0 auto;padding:28px 32px 60px}
    h2{
      font-size:13px;font-weight:800;text-transform:uppercase;
      letter-spacing:.7px;color:var(--text2);
      margin:28px 0 12px;padding-bottom:8px;
      border-bottom:1px solid var(--border);
      display:flex;align-items:center;gap:8px;
    }
    /* STAT GRID */
    .stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin-bottom:8px}
    .stat{
      background:linear-gradient(135deg,var(--bg2),#131920);
      border:1px solid var(--border);border-radius:10px;
      padding:14px 16px;text-align:center;position:relative;overflow:hidden;
      transition:transform .15s,box-shadow .15s;
    }
    .stat:hover{transform:translateY(-2px);box-shadow:0 4px 16px rgba(0,0,0,.3)}
    .stat-num{font-size:2rem;font-weight:900;line-height:1.1;font-variant-numeric:tabular-nums}
    .stat-label{font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:.5px;margin-top:4px;font-weight:600}
    .stat-num.red{color:var(--red);text-shadow:0 0 12px rgba(248,81,73,.3)}
    .stat-num.yellow{color:var(--yellow);text-shadow:0 0 12px rgba(210,153,34,.3)}
    .stat-num.green{color:var(--green);text-shadow:0 0 12px rgba(63,185,80,.3)}
    .stat-num.blue{color:var(--blue);text-shadow:0 0 12px rgba(88,166,255,.3)}
    /* TABLE */
    table{width:100%;border-collapse:collapse;border-radius:10px;overflow:hidden;border:1px solid var(--border);font-size:12px;margin-bottom:8px}
    th{background:var(--bg3);padding:8px 12px;text-align:left;color:var(--text2);font-size:10px;text-transform:uppercase;letter-spacing:.5px;font-weight:700}
    td{padding:8px 12px;border-bottom:1px solid rgba(48,54,61,.5);color:var(--text);vertical-align:top;word-break:break-word}
    tr:last-child td{border-bottom:none}
    tr:hover td{background:rgba(88,166,255,.03)}
    .err-row td:first-child{border-left:3px solid var(--red)}
    /* BADGES */
    .badge{display:inline-flex;align-items:center;padding:2px 8px;border-radius:10px;font-size:10px;font-weight:800;letter-spacing:.3px}
    .badge-error,.badge-critical{background:rgba(248,81,73,.15);border:1px solid rgba(248,81,73,.3);color:var(--red)}
    .badge-warn{background:rgba(210,153,34,.12);border:1px solid rgba(210,153,34,.25);color:var(--yellow)}
    .badge-info{background:rgba(88,166,255,.1);border:1px solid rgba(88,166,255,.2);color:var(--blue)}
    .badge-debug{background:var(--bg3);border:1px solid var(--border);color:var(--text3)}
    .method-badge{background:rgba(121,192,255,.1);border:1px solid rgba(121,192,255,.2);color:var(--cyan);font-family:'JetBrains Mono',monospace;font-size:10px;padding:1px 7px;border-radius:4px;font-weight:700}
    .status-badge-ok{background:rgba(63,185,80,.12);border:1px solid rgba(63,185,80,.25);color:var(--green);border-radius:4px;padding:1px 6px;font-weight:700;font-size:11px}
    .status-badge-err{background:rgba(248,81,73,.12);border:1px solid rgba(248,81,73,.25);color:var(--red);border-radius:4px;padding:1px 6px;font-weight:700;font-size:11px}
    /* STACK TRACE */
    .stack-trace{
      font-family:'JetBrains Mono',monospace;font-size:10px;color:var(--text3);
      white-space:pre-wrap;max-height:72px;overflow:hidden;line-height:1.5;
      border-left:2px solid var(--border);padding-left:8px;margin-top:4px;
    }
    code{background:var(--bg3);padding:2px 6px;border-radius:4px;font-family:'JetBrains Mono',monospace;font-size:10.5px;color:var(--cyan)}
    /* ROUTE TRAIL */
    .route-trail{display:flex;flex-wrap:wrap;gap:4px;align-items:center;padding:4px 0 8px}
    .route-tag{
      background:rgba(31,111,235,.1);border:1px solid rgba(88,166,255,.2);
      color:var(--blue);padding:3px 10px;border-radius:4px;
      font-size:11px;font-family:'JetBrains Mono',monospace;
    }
    .route-arrow{color:var(--text3);font-size:12px;padding:0 2px}
    /* SCREENSHOT GRID */
    .screenshot-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px}
    .screenshot-card{
      background:var(--bg2);border:1px solid var(--border);
      border-radius:8px;overflow:hidden;
      transition:all .18s;cursor:pointer;
    }
    .screenshot-card:hover{border-color:var(--blue);transform:translateY(-2px);box-shadow:0 4px 16px rgba(31,111,235,.2)}
    .screenshot-card img{width:100%;height:110px;object-fit:cover;display:block}
    .screenshot-card p{padding:6px 8px;font-size:10px;color:var(--text2);font-family:'JetBrains Mono',monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;background:var(--bg3);border-top:1px solid var(--border)}
    /* EMPTY */
    .no-data{color:var(--text3);font-style:italic;padding:12px 0;font-size:12px}
    /* FOOTER */
    footer{
      margin-top:48px;padding:20px 0;
      border-top:1px solid var(--border);
      text-align:center;color:var(--text3);font-size:11px;
      display:flex;align-items:center;justify-content:center;gap:16px;
    }
    footer a{color:var(--blue);text-decoration:none}
  </style>
</head>
<body>
<div class="report-hero">
  <div class="hero-inner">
    <div class="hero-row">
      <img src="/flowguard-icon.svg" alt="FlowGuard" style="width:52px;height:52px;object-fit:contain;filter:drop-shadow(0 0 10px rgba(0,200,255,0.4))">
      <div>
        <div style="font-family:'Inter','Segoe UI',sans-serif;font-size:22px;font-weight:900;letter-spacing:2px;text-transform:uppercase;line-height:1">
          <span style="background:linear-gradient(135deg,#58a6ff,#00c8ff);-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text">FLOW</span><span style="color:#e6edf3;font-weight:900">GARD</span>
        </div>
        <div class="hero-sub">Universal Observability Hub</div>
      </div>
      <button class="print-btn" onclick="window.print()">🖨 Print / Save PDF</button>
    </div>
    <div class="hero-meta">
      <span class="meta-chip">Session: <b>${sessionId}</b></span>
      <span class="meta-chip">Generated: <b>${new Date().toISOString().replace('T', ' ').slice(0, 19)} UTC</b></span>
      <span class="meta-chip">Events: <b>${events.length}</b></span>
    </div>
  </div>
</div>

<div class="page-body">
  <div class="stats">
    <div class="stat"><div class="stat-num red">${errors.length}</div><div class="stat-label">Errors</div></div>
    <div class="stat"><div class="stat-num yellow">${warnings.length}</div><div class="stat-label">Warnings</div></div>
    <div class="stat"><div class="stat-num blue">${apis.length}</div><div class="stat-label">API Calls</div></div>
    <div class="stat"><div class="stat-num red">${apiErrors.length}</div><div class="stat-label">Failed APIs</div></div>
    <div class="stat"><div class="stat-num green">${routes.length}</div><div class="stat-label">Nav Changes</div></div>
    <div class="stat"><div class="stat-num ${leaks.length > 0 ? 'red' : 'green'}">${leaks.length}</div><div class="stat-label">Leaks</div></div>
    <div class="stat"><div class="stat-num blue">${events.length}</div><div class="stat-label">Total Events</div></div>
    <div class="stat"><div class="stat-num blue">${screenshots.length}</div><div class="stat-label">Screenshots</div></div>
  </div>

  <h2>🔴 Errors (${errors.length})</h2>
  ${errors.length ? `<table><thead><tr><th>Time</th><th>Sev</th><th>Source</th><th>Message</th><th>Stack</th></tr></thead><tbody>${errorRows}</tbody></table>` : '<p class="no-data">No errors recorded in this session.</p>'}

  <h2>🔵 Failed API Calls (${apiErrors.length})</h2>
  ${apiErrors.length ? `<table><thead><tr><th>Time</th><th>Method</th><th>URL</th><th>Status</th><th>Duration</th></tr></thead><tbody>${apiRows}</tbody></table>` : '<p class="no-data">No API errors recorded.</p>'}

  <h2>🔐 Security Leaks (${leaks.length})</h2>
  ${leaks.length ? `<table><thead><tr><th>Time</th><th>Leak Type</th><th>Source</th><th>Context</th></tr></thead><tbody>${leakRows}</tbody></table>` : '<p class="no-data">✅ No security leaks detected.</p>'}

  <h2>🔀 Navigation Trail</h2>
  <div class="route-trail">${routeTrail || '<span class="no-data">No navigation recorded.</span>'}</div>

  <h2>📸 Screenshots (${screenshots.length})</h2>
  ${screenshots.length ? `<div class="screenshot-grid">${screenshotGrid}</div>` : '<p class="no-data">No screenshots captured. Run the auto-explorer first.</p>'}

  <footer>
    <span>🛡️ Generated by <b>FlowGuard</b> v1.0</span>
    <span>•</span>
    <span>Universal Debug Agent</span>
    <a href="/">← Dashboard</a>
  </footer>
</div>
</body>
</html>`;
  }
}

function escHtml(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

module.exports = ReportGenerator;
