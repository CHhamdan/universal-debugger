'use strict';
// Uses chalk v4 (CommonJS compatible)
let chalk;
try { chalk = require('chalk'); } catch (e) { chalk = { red: s => s, yellow: s => s, blue: s => s, green: s => s, magenta: s => s, cyan: s => s, gray: s => s, white: s => s, bold: { red: s => s, white: s => s }, bgRed: { white: s => s } }; }

const TYPE_CONFIG = {
  error:        { icon: '🔴', color: chalk.red,       label: 'ERROR    ' },
  console:      { icon: '⬜', color: chalk.white,     label: 'CONSOLE  ' },
  api:          { icon: '🔵', color: chalk.blue,       label: 'API      ' },
  click:        { icon: '🟢', color: chalk.green,      label: 'CLICK    ' },
  dead_click:   { icon: '💀', color: chalk.red,        label: 'DEADCLK  ' },
  rage_click:   { icon: '😤', color: chalk.yellow,     label: 'RAGECLK  ' },
  dom:          { icon: '🟣', color: chalk.magenta,    label: 'DOM      ' },
  route:        { icon: '🔀', color: chalk.cyan,       label: 'ROUTE    ' },
  perf:         { icon: '⚡', color: chalk.yellow,     label: 'PERF     ' },
  memory:       { icon: '🧠', color: chalk.gray,       label: 'MEMORY   ' },
  storage:      { icon: '💾', color: chalk.cyan,       label: 'STORAGE  ' },
  asset_error:  { icon: '📦', color: chalk.red,        label: 'ASSET    ' },
  ws_frame:     { icon: '📡', color: chalk.blue,       label: 'WS       ' },
  worker:       { icon: '🧵', color: chalk.magenta,    label: 'WORKER   ' },
  a11y:         { icon: '♿', color: chalk.yellow,     label: 'A11Y     ' },
  breadcrumbs:  { icon: '🍞', color: chalk.gray,       label: 'CRUMBS   ' },
  render_storm: { icon: '🌪️',  color: chalk.red,       label: 'STORM    ' },
  connect:      { icon: '🔌', color: chalk.green,      label: 'CONNECT  ' },
  security:     { icon: '🔐', color: chalk.red,        label: 'SECURITY ' },
  crash:        { icon: '💥', color: chalk.bgRed ? chalk.bgRed.white || chalk.red : chalk.red, label: 'CRASH    ' },
  regression:   { icon: '📉', color: chalk.red,        label: 'REGRESS  ' },
  ai_fix:       { icon: '🤖', color: chalk.cyan,       label: 'AI-FIX   ' },
};

const SEV_COLOR = {
  debug:    chalk.gray,
  info:     chalk.white,
  warn:     chalk.yellow,
  error:    chalk.red,
  critical: chalk.red,
};

class TerminalPrinter {
  banner(port) {
    console.log('\n');
    console.log(chalk.cyan('╔══════════════════════════════════════════════════════════╗'));
    console.log(chalk.cyan('║') + chalk.bold ? chalk.bold.white('  🛡️  FLOWGUARD — Universal Debug Agent                    ') + chalk.cyan('║') : '  FlowGuard — Universal Debug Agent');
    console.log(chalk.cyan('║') + chalk.green('  Hub    : ws://localhost:' + port + '/agent                      ') + chalk.cyan('║'));
    console.log(chalk.cyan('║') + chalk.green('  Ingest : http://localhost:' + port + '/ingest                   ') + chalk.cyan('║'));
    console.log(chalk.cyan('║') + chalk.blue('  Dashboard : http://localhost:' + port + '                        ') + chalk.cyan('║'));
    console.log(chalk.cyan('╚══════════════════════════════════════════════════════════╝'));
    console.log('');
  }

  print(event) {
    // Skip noisy memory/DOM debug events from terminal (but still store)
    if (event.type === 'memory' && event.severity === 'debug') return;
    if (event.type === 'dom' && event.severity === 'debug') return;
    if (event.type === 'click' && event.severity === 'debug') return;
    if (event.type === 'ws_frame' && event.severity === 'debug') return;
    if (event.type === 'console' && event.severity === 'debug') return;

    const cfg = TYPE_CONFIG[event.type] || { icon: '⚪', color: chalk.white, label: event.type.toUpperCase().padEnd(9) };
    const ts = new Date(event.timestamp).toISOString().replace('T', ' ').slice(0, 19);
    const src = (event.source || 'web').toUpperCase().slice(0, 6).padEnd(6);
    const sevColor = SEV_COLOR[event.severity] || chalk.white;
    const sev = (event.severity || 'info').toUpperCase().slice(0, 5).padEnd(5);
    const route = event.context && event.context.route ? chalk.gray(' [' + event.context.route.slice(0, 40) + ']') : '';
    const leak = event.leak ? chalk.red(' ⚠️  LEAK:' + event.leak) : '';

    const line = [
      chalk.gray(ts),
      chalk.cyan(src),
      cfg.color(cfg.icon + ' ' + cfg.label),
      sevColor(sev),
      cfg.color(event.message || ''),
      route,
      leak,
    ].join(' ');

    console.log(line);

    // Print stack trace for errors
    if ((event.severity === 'error' || event.severity === 'critical') && event.stack) {
      const stackLines = (event.stack_parsed || event.stack).split('\n').slice(0, 5);
      stackLines.forEach(l => console.log(chalk.gray('          ↳ ' + l.trim())));
    }

    // Print breadcrumbs inline
    if (event.type === 'breadcrumbs' && event.data && event.data.breadcrumbs) {
      const crumbs = event.data.breadcrumbs;
      const trail = crumbs.map(c => c.type + '(' + (c.msg || '').slice(0, 20) + ')').join(' → ');
      console.log(chalk.gray('  Trail: ' + trail));
    }
  }

  info(msg) {
    console.log(chalk.cyan('[FlowGuard] ') + chalk.white(msg));
  }

  warn(msg) {
    console.log(chalk.yellow('[FlowGuard WARN] ') + msg);
  }

  error(msg) {
    console.log(chalk.red('[FlowGuard ERROR] ') + msg);
  }
}

module.exports = TerminalPrinter;
