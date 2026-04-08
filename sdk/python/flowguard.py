"""
FlowGuard Python SDK
pip install requests  (only external dep — or use stdlib http.client)

Usage:
  import flowguard
  flowguard.init(hub_url='http://localhost:3800', app_id='my-python-app')

  @flowguard.watch
  def my_function():
      ...

  with flowguard.trace('checkout'):
      ...
"""
import sys
import os
import json
import time
import traceback
import threading
import urllib.request
import urllib.error
import uuid
import functools

_HUB_URL = os.environ.get('FLOWGUARD_HUB', 'http://localhost:3800')
_APP_ID  = os.environ.get('FLOWGUARD_APP_ID', os.path.basename(os.getcwd()))
_SESSION_ID = 'py-' + uuid.uuid4().hex[:12] + '-' + str(int(time.time()))
_SEQ = [0]
_ENABLED = True
_BATCH = []
_LOCK = threading.Lock()

def init(hub_url=None, app_id=None, session_id=None):
    global _HUB_URL, _APP_ID, _SESSION_ID, _ENABLED
    if hub_url: _HUB_URL = hub_url
    if app_id:  _APP_ID  = app_id
    if session_id: _SESSION_ID = session_id

    # Hook uncaught exceptions
    _orig = sys.excepthook
    def _hook(exc_type, exc_value, exc_tb):
        send_event({
            'type': 'error',
            'severity': 'critical',
            'message': f'Uncaught {exc_type.__name__}: {exc_value}',
            'stack': ''.join(traceback.format_tb(exc_tb)),
            'tags': ['crash', 'uncaught'],
        })
        _orig(exc_type, exc_value, exc_tb)
    sys.excepthook = _hook

    # Hook threading exceptions
    try:
        _orig_threading = threading.excepthook
        def _threading_hook(args):
            send_event({
                'type': 'error', 'severity': 'error',
                'message': f'Thread crash: {args.exc_type.__name__}: {args.exc_value}',
                'stack': ''.join(traceback.format_tb(args.exc_traceback)),
                'tags': ['thread', 'crash'],
            })
            _orig_threading(args)
        threading.excepthook = _threading_hook
    except AttributeError:
        pass

    send_event({'type': 'connect', 'severity': 'info', 'message': f'FlowGuard Python agent — PID {os.getpid()}', 'tags': ['connect']})
    print(f'[FlowGuard] Python agent active — session: {_SESSION_ID}')

def _next_seq():
    _SEQ[0] += 1
    return _SEQ[0]

def send_event(partial):
    if not _ENABLED: return
    event = {
        'fg_version': '1.0',
        'session_id': _SESSION_ID,
        'source': 'python',
        'runtime': f'Python {sys.version.split()[0]} {sys.platform}',
        'app_id': _APP_ID,
        'timestamp': int(time.time() * 1000),
        'sequence': _next_seq(),
        'type': partial.get('type', 'log'),
        'severity': partial.get('severity', 'info'),
        'message': str(partial.get('message', ''))[:800],
        'stack': str(partial.get('stack', ''))[:2000] if partial.get('stack') else None,
        'context': {'pid': os.getpid(), 'cwd': os.getcwd()},
        'data': partial.get('data', {}),
        'tags': partial.get('tags', []),
    }
    threading.Thread(target=_post_event, args=([event],), daemon=True).start()

def _post_event(events):
    try:
        body = json.dumps(events).encode()
        req = urllib.request.Request(
            _HUB_URL + '/ingest',
            data=body,
            headers={'Content-Type': 'application/json'},
            method='POST'
        )
        urllib.request.urlopen(req, timeout=3)
    except Exception:
        pass

# ── DECORATOR ──────────────────────────────────────────────────
def watch(func):
    @functools.wraps(func)
    def wrapper(*args, **kwargs):
        t0 = time.time()
        try:
            result = func(*args, **kwargs)
            send_event({
                'type': 'log', 'severity': 'debug',
                'message': f'{func.__name__} completed in {(time.time()-t0)*1000:.0f}ms',
                'data': {'function': func.__name__, 'duration_ms': round((time.time()-t0)*1000)},
                'tags': ['function-trace'],
            })
            return result
        except Exception as e:
            send_event({
                'type': 'error', 'severity': 'error',
                'message': f'{func.__name__} raised {type(e).__name__}: {e}',
                'stack': traceback.format_exc(),
                'data': {'function': func.__name__},
                'tags': ['function-error'],
            })
            raise
    return wrapper

# ── CONTEXT MANAGER ────────────────────────────────────────────
class trace:
    def __init__(self, label):
        self.label = label
        self.t0 = None

    def __enter__(self):
        self.t0 = time.time()
        send_event({'type': 'log', 'severity': 'debug', 'message': f'Trace start: {self.label}', 'tags': ['trace']})
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        duration = round((time.time() - self.t0) * 1000)
        if exc_type:
            send_event({
                'type': 'error', 'severity': 'error',
                'message': f'Trace FAILED [{self.label}] after {duration}ms — {exc_type.__name__}: {exc_val}',
                'stack': traceback.format_exc(),
                'data': {'trace_label': self.label, 'duration_ms': duration},
                'tags': ['trace', 'trace-error'],
            })
        else:
            send_event({
                'type': 'log', 'severity': 'debug',
                'message': f'Trace OK [{self.label}] {duration}ms',
                'data': {'trace_label': self.label, 'duration_ms': duration},
                'tags': ['trace'],
            })
        return False  # don't suppress exceptions

# ── LOGGING HOOK ───────────────────────────────────────────────
try:
    import logging

    class FlowGuardHandler(logging.Handler):
        def emit(self, record):
            sev_map = {logging.DEBUG: 'debug', logging.INFO: 'info', logging.WARNING: 'warn', logging.ERROR: 'error', logging.CRITICAL: 'critical'}
            send_event({
                'type': 'console',
                'severity': sev_map.get(record.levelno, 'info'),
                'message': self.format(record),
                'data': {'logger': record.name, 'module': record.module, 'lineno': record.lineno},
                'tags': ['logging'],
            })

    def attach_logger(logger_name='root'):
        log = logging.getLogger(logger_name)
        log.addHandler(FlowGuardHandler())
except ImportError:
    pass

# ── DJANGO MIDDLEWARE ───────────────────────────────────────────
class DjangoMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        t0 = time.time()
        response = self.get_response(request)
        dur = round((time.time() - t0) * 1000)
        send_event({
            'type': 'api', 'severity': 'error' if response.status_code >= 500 else 'warn' if response.status_code >= 400 else 'info',
            'message': f'{request.method} {request.path} → {response.status_code}',
            'data': {'api_url': request.path, 'api_method': request.method, 'api_status': response.status_code, 'api_duration_ms': dur},
            'tags': ['django', 'http-server'],
        })
        return response

# ── FLASK HELPER ───────────────────────────────────────────────
def attach_flask(app):
    try:
        import flask
        @app.before_request
        def _before():
            flask.g._fg_t0 = time.time()

        @app.after_request
        def _after(response):
            t0 = getattr(flask.g, '_fg_t0', time.time())
            dur = round((time.time() - t0) * 1000)
            send_event({
                'type': 'api', 'severity': 'error' if response.status_code >= 500 else 'warn' if response.status_code >= 400 else 'info',
                'message': f'{flask.request.method} {flask.request.path} → {response.status_code}',
                'data': {'api_url': flask.request.path, 'api_method': flask.request.method, 'api_status': response.status_code, 'api_duration_ms': dur},
                'tags': ['flask', 'http-server'],
            })
            return response
    except ImportError:
        print('[FlowGuard] Flask not installed, skipping Flask hooks')
