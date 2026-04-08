'use strict';
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');

/**
 * Compares current session vs previous session to detect regressions.
 * Outputs: new errors, fixed errors, same errors.
 */
class RegressionDetector {
  constructor(store) {
    this.store = store;
  }

  compare(currentSessionId, previousSessionId) {
    const current = this.store.getEvents(currentSessionId, { severity: 'error' });
    const previous = previousSessionId
      ? this.store.getEvents(previousSessionId, { severity: 'error' })
      : [];

    const fingerprint = (e) => [e.type, (e.message || '').slice(0, 80), (e.stack || '').slice(0, 100)].join('|');

    const prevSet = new Set(previous.map(fingerprint));
    const currSet = new Set(current.map(fingerprint));

    const newErrors = current.filter(e => !prevSet.has(fingerprint(e)));
    const fixedErrors = previous.filter(e => !currSet.has(fingerprint(e)));
    const sameErrors = current.filter(e => prevSet.has(fingerprint(e)));

    return { newErrors, fixedErrors, sameErrors, hasRegression: newErrors.length > 0 };
  }

  async run(currentSessionId) {
    const sessions = this.store.listSessions();
    const sorted = sessions.filter(s => s.session_id !== currentSessionId).sort((a, b) => b.last_seen - a.last_seen);
    const prevSession = sorted[0];

    const result = this.compare(currentSessionId, prevSession && prevSession.session_id);

    console.log('\n📉 REGRESSION ANALYSIS');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log(`🆕 New errors:     ${result.newErrors.length}`);
    console.log(`✅ Fixed errors:   ${result.fixedErrors.length}`);
    console.log(`↔  Same errors:    ${result.sameErrors.length}`);

    if (result.newErrors.length > 0) {
      console.log('\n🔴 NEW REGRESSIONS:');
      result.newErrors.forEach(e => console.log('  • ' + e.message));
    }

    if (result.fixedErrors.length > 0) {
      console.log('\n✅ FIXED SINCE LAST RUN:');
      result.fixedErrors.forEach(e => console.log('  • ' + e.message));
    }

    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    // Exit code 2 if regressions (for CI)
    if (result.hasRegression) {
      process.exitCode = 2;
    }

    return result;
  }
}

module.exports = RegressionDetector;
