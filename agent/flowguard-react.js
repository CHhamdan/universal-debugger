/**
 * FlowGuard — React Error Boundary (CAP-02)
 * ==========================================
 * Catches React render errors and reports them to FlowGuard
 * with full component tree context (componentStack).
 *
 * USAGE (React 16+):
 *   import { FlowGuardBoundary } from './flowguard-react';
 *
 *   // Wrap your app or a subtree:
 *   <FlowGuardBoundary name="App">
 *     <App />
 *   </FlowGuardBoundary>
 *
 *   // Or use the HOC helper:
 *   export default withFlowGuard(MyComponent, 'MyComponent');
 *
 * REQUIREMENTS:
 *   - The FlowGuard web agent must be loaded on the page first.
 *   - React 16+ (uses componentDidCatch lifecycle).
 *   - Works with React 18 (concurrent mode safe).
 */

'use strict';

const React = (typeof require === 'function')
  ? require('react')
  : window.React;

if (!React) {
  console.warn('[FlowGuard] flowguard-react.js: React not found. Make sure React is loaded.');
}

// ─── Helper: send event to FlowGuard hub ──────────────────────────────────────
function fgSend(event) {
  // If the agent is on the page, use its public API
  if (window.FlowGuard && typeof window.FlowGuard.send === 'function') {
    window.FlowGuard.send(event);
    return;
  }
  // Fallback: POST directly to the hub
  const HUB = (window.__FLOWGUARD_HUB__ || 'http://localhost:3800') + '/ingest';
  try {
    const sessionId = (window.FlowGuard && window.FlowGuard.sessionId) || 'react-' + Date.now();
    fetch(HUB, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([{
        ...event,
        fg_version: '1.0',
        session_id: sessionId,
        source: 'react',
        timestamp: Date.now(),
        context: {
          url: window.location.href,
          route: window.location.pathname,
          title: document.title,
        },
      }]),
      keepalive: true,
    }).catch(() => {});
  } catch (_) {}
}

// ─── FlowGuardBoundary — Class Component (required for componentDidCatch) ──────
class FlowGuardBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    const boundaryName = this.props.name || 'Unknown';
    const componentStack = (info && info.componentStack) || '';

    // Extract component chain for quick debugging
    const components = componentStack
      .split('\n')
      .map(l => l.trim().replace(/^at\s+/, ''))
      .filter(Boolean)
      .slice(0, 8);

    fgSend({
      type: 'error',
      severity: 'critical',
      message: '[React] ' + (error && error.message ? error.message : String(error)),
      stack: error && error.stack ? error.stack : null,
      tags: ['react', 'error-boundary', 'crash'],
      data: {
        boundary_name: boundaryName,
        error_name: error && error.name ? error.name : 'Error',
        component_stack: componentStack.slice(0, 2000),
        component_chain: components,
        react_version: React.version || 'unknown',
      },
    });

    // Also call any user-provided onError prop
    if (typeof this.props.onError === 'function') {
      this.props.onError(error, info);
    }
  }

  render() {
    if (this.state.hasError) {
      // Render custom fallback if provided, else default FlowGuard UI
      if (this.props.fallback) {
        return typeof this.props.fallback === 'function'
          ? this.props.fallback(this.state.error)
          : this.props.fallback;
      }

      return React.createElement('div', {
        style: {
          fontFamily: 'monospace',
          background: '#1a0a0a',
          border: '1px solid #f85149',
          borderRadius: '6px',
          padding: '16px',
          margin: '8px',
          color: '#f85149',
        }
      },
        React.createElement('strong', null, '⚠ FlowGuard caught a crash'),
        React.createElement('br', null),
        React.createElement('small', { style: { color: '#8b949e' } },
          'Boundary: ' + (this.props.name || 'Unknown') + ' · ' +
          (this.state.error && this.state.error.message ? this.state.error.message : 'Unknown error')
        ),
        this.props.showResetButton !== false && React.createElement('div', {
          style: { marginTop: '10px' }
        },
          React.createElement('button', {
            onClick: () => this.setState({ hasError: false, error: null }),
            style: {
              background: '#21262d', border: '1px solid #30363d',
              color: '#c9d1d9', padding: '4px 12px',
              borderRadius: '4px', cursor: 'pointer', fontFamily: 'monospace',
            },
          }, '↺ Try again')
        )
      );
    }

    return this.props.children || null;
  }
}

// ─── HOC: withFlowGuard(Component, name?) ────────────────────────────────────
function withFlowGuard(WrappedComponent, name) {
  const displayName = name || WrappedComponent.displayName || WrappedComponent.name || 'Component';

  function WithFlowGuardWrapper(props) {
    return React.createElement(
      FlowGuardBoundary,
      { name: displayName },
      React.createElement(WrappedComponent, props)
    );
  }

  WithFlowGuardWrapper.displayName = 'FlowGuard(' + displayName + ')';
  return WithFlowGuardWrapper;
}

// ─── Exports ──────────────────────────────────────────────────────────────────
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { FlowGuardBoundary, withFlowGuard };
} else {
  window.FlowGuardBoundary = FlowGuardBoundary;
  window.withFlowGuard = withFlowGuard;
}
