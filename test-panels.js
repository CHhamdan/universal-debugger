/**
 * FlowGuard Panel Fix & Populate Test
 * ────────────────────────────────────────────────────────────────
 * Populates all panels with generic FlowGuard demo data:
 * 1. Network  — sends API events with correct field names
 * 2. Screens  — writes PNG files to data/screenshots/
 * 3. Flow     — writes flow JSON to data/flows/
 * 4. Problems — error events with stack traces
 * 5. Memory   — heap stats
 * 6. Security — security leak events
 *
 * Run: node test-panels.js
 */

'use strict';
const WebSocket = require('ws');
const http      = require('http');
const fs        = require('fs');
const path      = require('path');

const HUB      = 'ws://localhost:3800/agent';
const API_BASE = 'http://localhost:3800';
const SESSION  = 'demo-app-' + Date.now();
const EXPLORER = 'explorer-demo-' + Date.now();
const ROOT     = path.join(__dirname);

const G='\x1b[32m',R='\x1b[31m',Y='\x1b[33m',C='\x1b[36m',B='\x1b[1m',D='\x1b[2m',X='\x1b[0m';
const ok  = m => console.log(`${G}  ✓${X} ${m}`);
const fail= m => console.log(`${R}  ✗${X} ${m}`);
const info= m => console.log(`${C}  ›${X} ${m}`);
const hdr = m => console.log(`\n${B}${m}${X}`);

function apiGet(p) {
  return new Promise((res,rej)=>http.get(API_BASE+p,r=>{let b='';r.on('data',d=>b+=d);r.on('end',()=>{try{res(JSON.parse(b))}catch{res(b)}})}).on('error',rej));
}
function apiPost(p,body) {
  return new Promise((resolve,reject)=>{
    const d=JSON.stringify(body);
    const req=http.request({hostname:'localhost',port:3800,path:p,method:'POST',headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(d)}},(r)=>{
      let b='';r.on('data',c=>b+=c);r.on('end',()=>{try{resolve({status:r.statusCode,body:JSON.parse(b)})}catch{resolve({status:r.statusCode,body:b})}});
    });
    req.on('error',reject);req.write(d);req.end();
  });
}

// Valid 1x1 PNG bytes
const PNG_BYTES = Buffer.from([
  0x89,0x50,0x4E,0x47,0x0D,0x0A,0x1A,0x0A,
  0x00,0x00,0x00,0x0D,0x49,0x48,0x44,0x52,
  0x00,0x00,0x00,0x01,0x00,0x00,0x00,0x01,
  0x08,0x02,0x00,0x00,0x00,0x90,0x77,0x53,0xDE,
  0x00,0x00,0x00,0x0C,0x49,0x44,0x41,0x54,
  0x08,0xD7,0x63,0xF8,0xCF,0xC0,0x00,0x00,0x00,0x02,0x00,0x01,
  0xE2,0x21,0xBC,0x33,
  0x00,0x00,0x00,0x00,0x49,0x45,0x4E,0x44,0xAE,0x42,0x60,0x82,
]);

function evt(type, severity, message, extra = {}) {
  return JSON.stringify({
    type, severity, message,
    source: 'demo-app', session_id: SESSION,
    timestamp: Date.now(),
    url: 'http://localhost:3800/demo',
    context: { route: '/demo', title: 'FlowGuard Demo App' },
    ...extra,
  });
}

function sendAll(ws, events, delay = 70) {
  return new Promise(resolve => {
    let i = 0;
    const t = setInterval(() => {
      if (i >= events.length) { clearInterval(t); resolve(); return; }
      ws.send(events[i++]);
    }, delay);
  });
}

// ═══════════════════════════════════════════════════════════════════
async function main() {
  hdr('═══════════════════════════════════════════════════════════════');
  hdr('🛡  FlowGuard — Demo Data Loader');
  hdr('═══════════════════════════════════════════════════════════════');

  let passed = 0, failed = 0;

  // ① Server health ────────────────────────────────────────────────
  hdr('① Server health check');
  try {
    const b = await apiGet('/api/agent-brief');
    ok(`Server alive — health: ${b.status?.health}`);
    passed++;
  } catch(e) { fail('Server unreachable — start it first'); process.exit(1); }

  // ② Open WebSocket ───────────────────────────────────────────────
  hdr('② WebSocket connection');
  const ws = await new Promise((resolve,reject)=>{
    const sock = new WebSocket(HUB);
    sock.on('open', () => { ok('WebSocket /agent open'); resolve(sock); });
    sock.on('error', reject);
  });
  passed++;

  // ═══════════════════════════════════════════════════════════════════
  // PANEL 1 — NETWORK (waterfall)
  // ═══════════════════════════════════════════════════════════════════
  hdr('③ NETWORK panel — API demo events');
  const NET = [
    { url:'/api/users',              method:'GET',    status:200, dur:112  },
    { url:'/api/users',              method:'POST',   status:201, dur:87   },
    { url:'/api/products',           method:'GET',    status:200, dur:64   },
    { url:'/api/search?q=widget',    method:'GET',    status:200, dur:298  },
    { url:'/api/orders',             method:'GET',    status:429, dur:11   },
    { url:'/api/payments',           method:'POST',   status:500, dur:3200 },
    { url:'/api/profile',            method:'PATCH',  status:413, dur:19   },
    { url:'/api/items/42',           method:'DELETE', status:204, dur:52   },
    { url:'/api/feed',               method:'GET',    status:200, dur:388  },
    { url:'/api/notifications',      method:'GET',    status:200, dur:73   },
    { url:'/api/health',             method:'GET',    status:200, dur:8    },
    { url:'/api/auth/token',         method:'POST',   status:401, dur:44   },
  ];

  const netEvents = NET.map(n => evt('api', n.status >= 500 ? 'error' : n.status >= 400 ? 'warn' : 'info',
    `${n.method} ${n.url} → ${n.status}`,
    { data: {
        api_url:         n.url,
        api_method:      n.method,
        api_status:      n.status,
        api_duration_ms: n.dur,
        request_body:    n.method !== 'GET' ? JSON.stringify({ demo: true }) : undefined,
        response_body:   JSON.stringify({ ok: n.status < 400 }),
      }
    }
  ));
  await sendAll(ws, netEvents);
  ok(`Sent ${netEvents.length} API events`);
  info('  → Should appear in Network tab waterfall');
  passed++;

  // ═══════════════════════════════════════════════════════════════════
  // PANEL 2 — SCREENSHOTS
  // ═══════════════════════════════════════════════════════════════════
  hdr('④ SCREENSHOTS panel — writing demo PNG files');
  const screensDir = path.join(ROOT, 'data', 'screenshots');
  fs.mkdirSync(screensDir, { recursive: true });

  const screens = [
    { name: 'app-dashboard.png',    label: 'App Dashboard — initial load'   },
    { name: 'user-list.png',        label: 'User List — data loaded'        },
    { name: 'product-detail.png',   label: 'Product Detail — item view'     },
    { name: 'checkout-flow.png',    label: 'Checkout — step 2 of 3'         },
    { name: 'error-boundary.png',   label: 'Error Boundary — 500 caught'    },
    { name: 'settings-page.png',    label: 'Settings — account page'        },
  ];

  for (const s of screens) {
    fs.writeFileSync(path.join(screensDir, s.name), PNG_BYTES);
    info(`  Wrote ${s.name}`);
  }
  ok(`Created ${screens.length} PNG files in data/screenshots/`);

  const shots = await apiGet('/api/screenshots');
  if (Array.isArray(shots) && shots.length >= screens.length) {
    ok(`/api/screenshots returns ${shots.length} files`);
    passed++;
  } else {
    fail(`/api/screenshots only returned ${JSON.stringify(shots).slice(0,80)}`);
    failed++;
  }

  // ═══════════════════════════════════════════════════════════════════
  // PANEL 3 — FLOW GRAPH
  // ═══════════════════════════════════════════════════════════════════
  hdr('⑤ FLOW GRAPH panel — creating demo explorer session');

  ws.send(evt('connect','info','FlowGuard demo session started', {
    session_id: EXPLORER,
    source: 'demo-app',
  }));

  const flowDir = path.join(ROOT, 'data', 'flows');
  fs.mkdirSync(flowDir, { recursive: true });

  const flowGraph = {
    session_id: EXPLORER,
    nodes: [
      { id: '/',            label: '/',             type: 'page', visits: 4, errors: 0 },
      { id: '/login',       label: '/login',        type: 'page', visits: 3, errors: 0 },
      { id: '/dashboard',   label: '/dashboard',    type: 'page', visits: 6, errors: 0 },
      { id: '/products',    label: '/products',     type: 'page', visits: 9, errors: 1 },
      { id: '/products/:id',label: '/products/:id', type: 'page', visits: 5, errors: 0 },
      { id: '/cart',        label: '/cart',         type: 'page', visits: 4, errors: 0 },
      { id: '/checkout',    label: '/checkout',     type: 'page', visits: 2, errors: 1 },
      { id: '/settings',    label: '/settings',     type: 'page', visits: 1, errors: 0 },
      { id: '/profile',     label: '/profile',      type: 'page', visits: 2, errors: 0 },
    ],
    edges: [
      { from: '/',             to: '/login',       count: 3, avgMs: 110  },
      { from: '/login',        to: '/dashboard',   count: 3, avgMs: 220  },
      { from: '/dashboard',    to: '/products',    count: 5, avgMs: 95   },
      { from: '/products',     to: '/products/:id',count: 5, avgMs: 48   },
      { from: '/products/:id', to: '/cart',        count: 4, avgMs: 62   },
      { from: '/cart',         to: '/checkout',    count: 2, avgMs: 140  },
      { from: '/dashboard',    to: '/settings',    count: 1, avgMs: 55   },
      { from: '/dashboard',    to: '/profile',     count: 2, avgMs: 48   },
      { from: '/',             to: '/dashboard',   count: 1, avgMs: 280  },
    ],
  };

  fs.writeFileSync(
    path.join(flowDir, EXPLORER + '.json'),
    JSON.stringify(flowGraph, null, 2)
  );
  ok(`Flow JSON written to data/flows/${EXPLORER}.json`);

  const explorerEvents = [
    JSON.stringify({ type:'route', severity:'info', message:'/ → /dashboard',
      source:'demo-app', session_id: EXPLORER, timestamp: Date.now(),
      url:'http://localhost:3800/', context:{ route:'/', title:'Home' } }),
    JSON.stringify({ type:'route', severity:'info', message:'/dashboard → /products',
      source:'demo-app', session_id: EXPLORER, timestamp: Date.now(),
      url:'http://localhost:3800/products', context:{ route:'/products', title:'Products' } }),
    JSON.stringify({ type:'route', severity:'info', message:'/products → /checkout',
      source:'demo-app', session_id: EXPLORER, timestamp: Date.now(),
      url:'http://localhost:3800/checkout', context:{ route:'/checkout', title:'Checkout' } }),
  ];
  for (const e of explorerEvents) { ws.send(e); await new Promise(r=>setTimeout(r,80)); }
  ok(`Injected ${explorerEvents.length} explorer route events`);

  await new Promise(r=>setTimeout(r,1000));
  const sessions = await apiGet('/api/sessions');
  const explorerSess = Array.isArray(sessions) && sessions.find(s => s.session_id === EXPLORER);
  if (explorerSess) {
    ok(`Explorer session found: ${EXPLORER}`);
    passed++;
  } else {
    fail(`Explorer session NOT in /api/sessions`);
    info(`  Sessions: ${Array.isArray(sessions) ? sessions.map(s=>s.session_id).slice(-3).join(', ') : 'none'}`);
    failed++;
  }

  // ── Other panels ────────────────────────────────────────────────
  hdr('⑥ Other panels — Terminal, Problems, Memory, Security');

  const otherEvents = [
    // Terminal logs
    evt('info','info','Server started on port 4000 — 280ms'),
    evt('warn','warn','Bundle size exceeded 2MB warning threshold'),
    evt('info','debug','Config hot-reload triggered — watching for changes'),
    evt('info','info','Database connection pool initialized (10 connections)'),

    // Problems — real-looking errors
    evt('error','error','TypeError: Cannot read properties of undefined (reading "id")',{
      stack:`TypeError: Cannot read properties of undefined (reading 'id')\n  at ProductCard (ProductCard.jsx:31)\n  at renderWithHooks (react-dom.js:14985)\n  at updateFunctionComponent (react-dom.js:17269)`,
      data:{ file:'ProductCard.jsx', line:31 }
    }),
    evt('error','critical','Unhandled Promise Rejection: Network request failed',{
      stack:`Error: Network request failed\n  at fetchWithTimeout (api.js:88)\n  at checkoutOrder (checkout.js:42)\n  at async handleSubmit (CheckoutForm.jsx:67)`,
      data:{ component:'CheckoutForm', route:'/checkout' }
    }),
    evt('error','error','ReferenceError: cartStore is not defined',{
      stack:`ReferenceError: cartStore is not defined\n  at CartPage (CartPage.jsx:12)\n  at renderWithHooks (react-dom.js:14985)`,
      data:{ file:'CartPage.jsx', line:12 }
    }),

    // Memory
    evt('memory','info','Heap: 98MB',{ data:{ heap_mb:98, dom_node_count:840, rss_mb:180 } }),
    evt('memory','warn','Heap: 267MB — elevated usage detected',{ data:{ heap_mb:267, dom_node_count:1960, rss_mb:380 } }),
    evt('memory','warn','Heap: 340MB — possible memory leak',{ data:{ heap_mb:340, dom_node_count:3100, rss_mb:510 } }),

    // Security
    evt('security','warn','Potential XSS: innerHTML assigned with user-controlled data',{ data:{ file:'ProductDescription.jsx', line:54 } }),
    evt('security','warn','Sensitive key "api_token" found in localStorage',{ data:{ key:'api_token', context:'localStorage' } }),

    // Performance
    evt('perf','warn','Long task: 520ms blocked main thread',{ data:{ duration:520, type:'longtask' } }),
    evt('perf','info','LCP: 2.1s',{ data:{ metric:'LCP', value:2100, rating:'needs-improvement' } }),
    evt('perf','info','FID: 48ms',{ data:{ metric:'FID', value:48, rating:'good' } }),
  ];
  await sendAll(ws, otherEvents);
  ok(`Sent ${otherEvents.length} events for other panels`);
  passed++;

  ws.close();

  // ── Final API verification ────────────────────────────────────
  hdr('⑦ Final verification');
  await new Promise(r=>setTimeout(r,2000));

  const checks = [
    ['/api/screenshots',    s => Array.isArray(s) && s.length >= 5, 'Screenshots: 5+ files'],
    ['/api/sessions',       s => Array.isArray(s) && s.some(x=>x.session_id.startsWith('explorer-')), 'Sessions: explorer- prefix found'],
    [`/api/sessions/${EXPLORER}/flow`, s => s.nodes?.length > 0, 'Flow graph: has nodes'],
  ];

  for (const [ep, check, label] of checks) {
    try {
      const data = await apiGet(ep);
      if (check(data)) { ok(`${label}`); passed++; }
      else { fail(`${label} — got: ${JSON.stringify(data).slice(0,100)}`); failed++; }
    } catch(e) { fail(`${label} — ${e.message}`); failed++; }
  }

  // ── Summary ──────────────────────────────────────────────────────────
  hdr('═══════════════════════════════════════════════════════════════');
  hdr(`📊 RESULTS: ${G}${passed} passed${X}${B}, ${failed > 0 ? R : G}${failed} failed${X}${B}`);
  hdr('═══════════════════════════════════════════════════════════════');

  console.log(`\n${B}Now refresh http://localhost:3800 and check:${X}`);
  console.log(`  ${G}Network tab${X}  → ${NET.length} API calls in waterfall`);
  console.log(`  ${G}Screens tab${X}  → click Load → ${screens.length} screenshots`);
  console.log(`  ${G}Flow tab${X}     → click Load → route graph renders`);
  console.log(`  ${G}Problems tab${X} → 3 errors with stack traces`);
  console.log(`  ${G}Memory tab${X}   → heap chart 98MB → 267MB → 340MB\n`);

  process.exit(failed === 0 ? 0 : 1);
}

main().catch(e => { fail(`Fatal: ${e.message}\n${e.stack}`); process.exit(1); });
