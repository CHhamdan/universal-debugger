'use strict';
const { spawn } = require('child_process');
const EventEmitter = require('events');

/**
 * ProcessManager — runs any shell command and streams
 * stdout/stderr to FlowGuard dashboard in real-time.
 * Auto-detects errors/stack traces and emits them for AI analysis.
 */
class ProcessManager extends EventEmitter {
  constructor() {
    super();
    this.processes = new Map(); // id → { proc, cmd, cwd, startedAt, exitCode }
    this._idCounter = 0;
  }

  run(cmd, cwd = process.cwd(), env = {}) {
    const id = 'proc-' + (++this._idCounter);
    const startedAt = Date.now();

    // Detect OS shell
    const isWin = process.platform === 'win32';
    const shell = isWin ? 'cmd' : '/bin/sh';
    const shellFlag = isWin ? '/c' : '-c';

    const proc = spawn(shell, [shellFlag, cmd], {
      cwd,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const meta = { id, cmd, cwd, startedAt, exitCode: null, proc };
    this.processes.set(id, meta);

    this.emit('start', { id, cmd, cwd, startedAt });

    // Buffer for error detection (stack traces span multiple lines)
    let errBuffer = '';
    let errFlushTimer = null;

    const flushErrBuffer = () => {
      if (!errBuffer.trim()) { errBuffer = ''; return; }
      this._analyzeForErrors(id, cmd, errBuffer);
      errBuffer = '';
    };

    proc.stdout.on('data', (chunk) => {
      const lines = chunk.toString().split('\n');
      lines.forEach(line => {
        this.emit('output', { id, stream: 'stdout', line, ts: Date.now() });
      });
    });

    proc.stderr.on('data', (chunk) => {
      const text = chunk.toString();
      errBuffer += text;
      clearTimeout(errFlushTimer);
      errFlushTimer = setTimeout(flushErrBuffer, 400);

      const lines = text.split('\n');
      lines.forEach(line => {
        this.emit('output', { id, stream: 'stderr', line, ts: Date.now() });
      });
    });

    proc.on('error', (err) => {
      this.emit('output', { id, stream: 'stderr', line: '⚠ Spawn error: ' + err.message, ts: Date.now() });
      this.emit('exit', { id, code: -1, signal: null });
    });

    proc.on('close', (code, signal) => {
      clearTimeout(errFlushTimer);
      flushErrBuffer();
      meta.exitCode = code;
      this.emit('exit', { id, code, signal, durationMs: Date.now() - startedAt });
      // Keep in map for 5 minutes for reference
      setTimeout(() => this.processes.delete(id), 300000);
    });

    return id;
  }

  kill(id) {
    const meta = this.processes.get(id);
    if (!meta || !meta.proc) return false;
    try {
      if (process.platform === 'win32') {
        spawn('taskkill', ['/pid', meta.proc.pid, '/f', '/t']);
      } else {
        meta.proc.kill('SIGTERM');
      }
      return true;
    } catch (e) { return false; }
  }

  list() {
    return Array.from(this.processes.entries()).map(([id, m]) => ({
      id, cmd: m.cmd, cwd: m.cwd, startedAt: m.startedAt, exitCode: m.exitCode,
      running: m.exitCode === null,
    }));
  }

  // ── Error Pattern Detection ─────────────────────────────────
  _analyzeForErrors(procId, cmd, text) {
    const patterns = [
      { re: /\bError\b[:\s].+/i,              type: 'runtime_error' },
      { re: /\bException\b[:\s].+/i,          type: 'exception' },
      { re: /\bFailed\b[:\s].+/i,             type: 'failure' },
      { re: /\bTypeError\b.+/i,               type: 'type_error' },
      { re: /\bSyntaxError\b.+/i,             type: 'syntax_error' },
      { re: /\bReferenceError\b.+/i,          type: 'reference_error' },
      { re: /\bUnhandledPromiseRejection/i,   type: 'unhandled_promise' },
      { re: /\bERR_MODULE_NOT_FOUND\b/,       type: 'module_not_found' },
      { re: /\bECONNREFUSED\b/,              type: 'connection_refused' },
      { re: /\bENOENT\b/,                    type: 'file_not_found' },
      { re: /\bPERM_ERR\b|\bEACCES\b/,      type: 'permission_error' },
      { re: /FAILED.*tests?/i,               type: 'test_failure' },
      { re: /\b(crash|segfault|SIGSEGV)\b/i, type: 'crash' },
      { re: /\bcompilation failed\b/i,       type: 'compile_error' },
      { re: /Cannot find module/,            type: 'module_not_found' },
      { re: /\bwarning\b.+deprecated/i,      type: 'deprecation' },
    ];

    for (const { re, type } of patterns) {
      const match = text.match(re);
      if (match) {
        // Extract first matching line + up to 10 lines of context (stack)
        const lines = text.split('\n').filter(l => l.trim());
        const msgLine = lines.find(l => re.test(l)) || lines[0];
        const stack   = lines.slice(0, 12).join('\n');

        this.emit('error_detected', {
          proc_id: procId,
          cmd,
          error_type: type,
          message: msgLine.trim().slice(0, 300),
          stack: stack.trim(),
          raw: text.trim().slice(0, 2000),
        });
        break; // one event per stderr flush
      }
    }
  }
}

module.exports = new ProcessManager();
