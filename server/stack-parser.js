'use strict';

/**
 * Smart stack trace parser — handles JS, Python, Java/Kotlin, Rust, Go formats
 * Returns a unified, reformatted string
 */
class StackParser {
  static parse(stack, source) {
    if (!stack) return null;
    const s = String(stack);
    try {
      if (source === 'python') return StackParser._python(s);
      if (source === 'android' || source === 'java') return StackParser._java(s);
      if (source === 'rust') return StackParser._rust(s);
      if (source === 'go') return StackParser._go(s);
      return StackParser._js(s);
    } catch (e) { return s; }
  }

  static _js(stack) {
    // Chrome/Node format:  "  at functionName (file.js:line:col)"
    return stack.split('\n').map(line => {
      const m = line.match(/at\s+([^\s(]+)\s+\((.+):(\d+):(\d+)\)/);
      if (m) return `  ↳ ${m[1]} @ ${m[2]}:${m[3]}`;
      const m2 = line.match(/at\s+(.+):(\d+):(\d+)/);
      if (m2) return `  ↳ (anon) @ ${m2[1]}:${m2[2]}`;
      return line;
    }).join('\n');
  }

  static _python(stack) {
    // Python format: "  File "file.py", line N, in func"
    return stack.split('\n').map(line => {
      const m = line.match(/File "(.+)", line (\d+), in (\S+)/);
      if (m) return `  ↳ ${m[3]} @ ${m[1]}:${m[2]}`;
      return line;
    }).join('\n');
  }

  static _java(stack) {
    // Java format: "\tat com.example.Class.method(File.java:42)"
    return stack.split('\n').map(line => {
      const m = line.match(/at\s+([\w.$]+)\.([\w$]+)\((.+):(\d+)\)/);
      if (m) return `  ↳ ${m[1]}.${m[2]} @ ${m[3]}:${m[4]}`;
      return line;
    }).join('\n');
  }

  static _rust(stack) {
    // Rust panic format: "  N: module::function\n         at src/file.rs:line"
    return stack.split('\n').map(line => {
      const m = line.match(/^\s*\d+:\s+(.+)$/);
      if (m) return `  ↳ ${m[1].trim()}`;
      const at = line.match(/at\s+(.+):(\d+)/);
      if (at) return `     @ ${at[1]}:${at[2]}`;
      return line;
    }).join('\n');
  }

  static _go(stack) {
    // Go panic: "goroutine 1 [running]:\nmain.functionName(...)\n\t/path/file.go:42"
    return stack.split('\n').map(line => {
      const m = line.match(/^(.+\.go):(\d+)/);
      if (m) return `  ↳ @ ${m[1]}:${m[2]}`;
      return line;
    }).join('\n');
  }
}

module.exports = StackParser;
