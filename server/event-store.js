'use strict';
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data', 'events');
const MAX_EVENTS_PER_SESSION = 5000;
const RETENTION_DAYS = 7;

class EventStore {
  constructor() {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    this._cache = {}; // session_id → events[]
    this._index = {}; // session_id → { count, first_seen, last_seen, sources }
    this._loadIndex();
    this._scheduleCleanup();
  }

  _sessionPath(sessionId) {
    return path.join(DATA_DIR, sessionId + '.jsonl');
  }

  _indexPath() {
    return path.join(DATA_DIR, '_index.json');
  }

  _loadIndex() {
    try {
      if (fs.existsSync(this._indexPath())) {
        this._index = JSON.parse(fs.readFileSync(this._indexPath(), 'utf8'));
      }
    } catch (e) { this._index = {}; }
  }

  _saveIndex() {
    try { fs.writeFileSync(this._indexPath(), JSON.stringify(this._index, null, 2)); } catch (e) {}
  }

  save(event) {
    const sid = event.session_id || 'unknown';

    // Update index
    if (!this._index[sid]) {
      this._index[sid] = { count: 0, first_seen: event.timestamp, last_seen: event.timestamp, sources: [], error_count: 0, warn_count: 0 };
    }
    const idx = this._index[sid];
    idx.count++;
    idx.last_seen = event.timestamp;
    if (event.source && !idx.sources.includes(event.source)) idx.sources.push(event.source);
    if (event.severity === 'error' || event.severity === 'critical') idx.error_count = (idx.error_count || 0) + 1;
    if (event.severity === 'warn') idx.warn_count = (idx.warn_count || 0) + 1;

    // Write to JSONL file (append)
    try {
      fs.appendFileSync(this._sessionPath(sid), JSON.stringify(event) + '\n');
    } catch (e) {}

    // Save index every 50 events
    if (idx.count % 50 === 0) this._saveIndex();
  }

  _readSession(sessionId) {
    const p = this._sessionPath(sessionId);
    if (!fs.existsSync(p)) return [];
    try {
      return fs.readFileSync(p, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map(line => JSON.parse(line));
    } catch (e) { return []; }
  }

  getEvents(sessionId, { type, severity, limit = 500 } = {}) {
    let events = this._readSession(sessionId);
    if (type) events = events.filter(e => e.type === type);
    if (severity) events = events.filter(e => e.severity === severity);
    return events.slice(-limit);
  }

  getRecentEvents({ type, severity, limit = 200, source } = {}) {
    const sessions = this.listSessions().slice(-10); // last 10 sessions
    let all = [];
    sessions.forEach(s => all.push(...this._readSession(s.session_id)));
    all.sort((a, b) => a.timestamp - b.timestamp);
    if (type) all = all.filter(e => e.type === type);
    if (severity) all = all.filter(e => e.severity === severity);
    if (source) all = all.filter(e => e.source === source);
    return all.slice(-limit);
  }

  listSessions() {
    this._saveIndex();
    return Object.entries(this._index).map(([id, meta]) => ({
      session_id: id,
      count: meta.count,
      first_seen: meta.first_seen,
      last_seen: meta.last_seen,
      error_count: meta.error_count || 0,
      warn_count: meta.warn_count || 0,
      sources: Array.isArray(meta.sources) ? meta.sources : Array.from(meta.sources || []),
    })).sort((a, b) => b.last_seen - a.last_seen);
  }

  _scheduleCleanup() {
    setInterval(() => {
      const cutoff = Date.now() - RETENTION_DAYS * 86400000;
      const sessions = this.listSessions();
      sessions.forEach(s => {
        if (s.last_seen < cutoff) {
          try { fs.unlinkSync(this._sessionPath(s.session_id)); } catch (e) {}
          delete this._index[s.session_id];
        }
      });
      this._saveIndex();
    }, 3600000); // every hour
  }
}

module.exports = EventStore;
