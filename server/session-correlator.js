'use strict';
const crypto = require('crypto');

/**
 * Links frontend session events to backend session events
 * using the shared session_id in the universal event schema.
 * Also builds basic session timelines.
 */
class SessionCorrelator {
  constructor() {
    this._sessions = new Map(); // session_id → meta
  }

  track(event) {
    const sid = event.session_id;
    if (!sid) return;

    if (!this._sessions.has(sid)) {
      this._sessions.set(sid, {
        session_id: sid,
        sources: new Set(),
        first_event: event.timestamp,
        last_event: event.timestamp,
        event_count: 0,
        error_count: 0,
        routes: [],
        api_calls: [],
      });
    }

    const sess = this._sessions.get(sid);
    sess.last_event = event.timestamp;
    sess.event_count++;
    sess.sources.add(event.source || 'unknown');

    if (event.severity === 'error' || event.severity === 'critical') {
      sess.error_count++;
    }

    if (event.type === 'route' && event.data && event.data.to) {
      const last = sess.routes[sess.routes.length - 1];
      if (last !== event.data.to) sess.routes.push(event.data.to);
      if (sess.routes.length > 50) sess.routes.shift();
    }

    if (event.type === 'api') {
      sess.api_calls.push({
        url: event.data && event.data.api_url,
        status: event.data && event.data.api_status,
        duration_ms: event.data && event.data.api_duration_ms,
        t: event.timestamp,
      });
      if (sess.api_calls.length > 100) sess.api_calls.shift();
    }
  }

  getSession(sessionId) {
    const sess = this._sessions.get(sessionId);
    if (!sess) return null;
    return { ...sess, sources: Array.from(sess.sources) };
  }

  getAllSessions() {
    return Array.from(this._sessions.values()).map(s => ({ ...s, sources: Array.from(s.sources) }));
  }

  // Compute a DOM structural hash for similarity comparison
  static structuralHash(html) {
    const stripped = html
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/\s+/g, ' ')
      .replace(/>[^<]+</g, '><')  // remove text nodes
      .replace(/\s*(src|href|style|class|id)="[^"]*"/gi, ''); // remove dynamic attrs
    return crypto.createHash('md5').update(stripped.slice(0, 5000)).digest('hex').slice(0, 16);
  }
}

module.exports = SessionCorrelator;
