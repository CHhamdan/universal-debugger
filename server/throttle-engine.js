'use strict';
const crypto = require('crypto');

/**
 * Deduplicates / throttles similar events to prevent log flooding
 * Same error (same message+stack fingerprint) within 5s window → skip
 */
class ThrottleEngine {
  constructor({ windowMs = 5000, maxSame = 3 } = {}) {
    this._seen = new Map(); // fingerprint → { count, first_seen, last_seen }
    this._windowMs = windowMs;
    this._maxSame = maxSame;

    // Cleanup old entries every 30s
    setInterval(() => {
      const cutoff = Date.now() - this._windowMs * 10;
      this._seen.forEach((v, k) => {
        if (v.last_seen < cutoff) this._seen.delete(k);
      });
    }, 30000);
  }

  _fingerprint(event) {
    const key = [
      event.type,
      event.source,
      event.message ? event.message.slice(0, 100) : '',
      event.stack ? event.stack.slice(0, 150) : '',
    ].join('|');
    return crypto.createHash('md5').update(key).digest('hex').slice(0, 12);
  }

  isDuplicate(event) {
    // Never deduplicate connect/disconnect events or unique interaction events
    if (['connect', 'disconnect', 'route', 'click', 'rage_click', 'dead_click', 'breadcrumbs'].includes(event.type)) return false;

    const fp = this._fingerprint(event);
    const now = Date.now();
    const entry = this._seen.get(fp);

    if (!entry) {
      this._seen.set(fp, { count: 1, first_seen: now, last_seen: now });
      return false;
    }

    if (now - entry.last_seen > this._windowMs) {
      // Window expired, reset
      this._seen.set(fp, { count: 1, first_seen: now, last_seen: now });
      return false;
    }

    entry.count++;
    entry.last_seen = now;

    if (entry.count === this._maxSame + 1) {
      // Emit a single "suppressed" warning (caller handles via return value)
      return false; // let it through as a summary
    }

    return entry.count > this._maxSame;
  }
}

module.exports = ThrottleEngine;
