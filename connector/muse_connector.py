#!/usr/bin/env python3
"""Shared Muse transport CLI. No model inference, automatic claim, or secret logging.

An existing Secure Vault adapter may implement the same command interface.
The adapter is an explicitly configured local executable, not a remote command.
"""
import json
import os
from pathlib import Path
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from uuid import UUID

TIMEOUT = 15
MAX_RESPONSE = 2 * 1024 * 1024

class ConnectorError(Exception):
    def __init__(self, reason, status=None):
        super().__init__(reason)
        self.reason = reason
        self.status = status

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        # Do not forward a bearer key to a different host (or follow any redirect).
        return None

def executable(path):
    p = Path(path).expanduser()
    if not p.is_absolute() or not p.is_file():
        raise ConnectorError('adapter_path_invalid')
    return [sys.executable, str(p)] if p.suffix.lower() == '.py' else [str(p)]

def parse_command(args, stdin):
    if len(args) == 1 and args[0] in ('health', 'heartbeat', 'peek', 'claim'):
        cmd = args[0]
        return ('/health' if cmd == 'health' else '/v1/agent/' + cmd,
                {} if cmd == 'claim' else None, {})
    if len(args) == 2 and args[0] in ('complete', 'renew'):
        task_id = str(UUID(args[1]))
        data = json.load(stdin)
        if not isinstance(data, dict):
            raise ConnectorError('invalid_json_payload')
        return '/v1/agent/tasks/' + task_id + '/' + args[0], data, {}
    if len(args) == 3 and args[0] == 'file':
        task_id, file_id = str(UUID(args[1])), str(UUID(args[2]))
        data = json.load(stdin)
        token = data.get('leaseToken') if isinstance(data, dict) else None
        if not isinstance(token, str) or not token or len(token) > 128 or any(c in token for c in '\r\n'):
            raise ConnectorError('invalid_lease')
        return '/v1/agent/tasks/' + task_id + '/files/' + file_id, None, {'X-Lease-Token': token}
    raise ConnectorError('usage: health | heartbeat | peek | claim | complete TASK_ID | renew TASK_ID | file TASK_ID FILE_ID')

def load_config():
    p = Path.home() / '.config' / 'muse-ai-hub' / 'agent.json'
    if not p.exists():
        p = Path.home() / '.config' / 'tcg-muse-hub' / 'agent.json'
    # Env values have precedence; a Vault helper needs neither env key nor file.
    config = json.loads(p.read_text(encoding='utf-8')) if p.exists() else {}
    if not isinstance(config, dict):
        raise ConnectorError('invalid_config')
    base = (os.getenv('MUSE_BRIDGE_URL') or config.get('url', '')).rstrip('/')
    key = os.getenv('MUSE_AGENT_KEY') or config.get('key', '')
    if not isinstance(base, str) or not isinstance(key, str):
        raise ConnectorError('invalid_config')
    u = urllib.parse.urlsplit(base)
    if (u.username is not None or u.password is not None or u.query or u.fragment
            or u.path not in ('', '/') or not u.hostname
            or not (u.scheme == 'https' or (u.scheme == 'http' and u.hostname in ('127.0.0.1', 'localhost', '::1')))):
        raise ConnectorError('bridge_url_invalid')
    return base, key

def decode(raw):
    if len(raw) > MAX_RESPONSE:
        raise ConnectorError('response_too_large')
    result = json.loads(raw)
    if not isinstance(result, dict):
        raise ConnectorError('invalid_response')
    return result

def direct_opener(base):
    if urllib.parse.urlsplit(base).scheme == 'http':
        # load_config permits HTTP only for loopback. Do not instantiate an
        # unused HTTPSHandler (which eagerly initializes OpenSSL on Python 3.14)
        # or send loopback credentials through a system-configured proxy.
        opener = urllib.request.OpenerDirector()
        for handler in (urllib.request.HTTPHandler(),
                        urllib.request.HTTPDefaultErrorHandler(),
                        NoRedirect(), urllib.request.HTTPErrorProcessor()):
            opener.add_handler(handler)
        return opener
    # Remote requests use the normal verified TLS context and configured proxy.
    # SSL initialization/certificate errors fail closed, never downgrade to HTTP.
    return urllib.request.build_opener(NoRedirect())

def call_direct(path, data, extra_headers):
    base, key = load_config()
    if path != '/health' and not key:
        raise ConnectorError('agent_key_missing')
    headers = {'Accept': 'application/json', 'Content-Type': 'application/json', **extra_headers}
    if path != '/health':
        headers['Authorization'] = 'Bearer ' + key
    req = urllib.request.Request(base + path, data=None if data is None else json.dumps(data).encode('utf-8'), headers=headers)
    with direct_opener(base).open(req, timeout=TIMEOUT) as response:
        return decode(response.read(MAX_RESPONSE + 1))

def call_helper(helper, args, payload):
    env = os.environ.copy()
    env.pop('MUSE_CONNECTOR_HELPER', None)  # guard against accidental recursion
    env.pop('MUSE_AGENT_KEY', None)        # Vault adapter owns its secret lookup
    result = subprocess.run(executable(helper) + args, input=payload, text=True,
                            capture_output=True, timeout=TIMEOUT, env=env, check=False)
    if result.returncode:
        # Only a numeric HTTP status is allowed through from a helper's stderr.
        import re
        match = re.fullmatch(r'\s*(?:Lỗi HTTP:|HTTP)\s*([1-5][0-9]{2})\s*', result.stderr or '')
        raise ConnectorError('helper_http_error' if match else 'helper_failed',
                             int(match.group(1)) if match else None)
    return decode(result.stdout.encode('utf-8'))

def request(args, stdin=sys.stdin):
    path, data, extra_headers = parse_command(args, stdin)
    helper = os.getenv('MUSE_CONNECTOR_HELPER')
    expected = os.getenv('MUSE_EXPECTED_AGENT')
    if expected and expected not in ('muse-01', 'muse-02', 'muse-03'):
        raise ConnectorError('expected_agent_invalid')
    def heartbeat():
        return call_helper(helper, ['heartbeat'], '') if helper else call_direct('/v1/agent/heartbeat', None, {})
    def verify(result):
        if expected and result.get('agent') != expected:
            raise ConnectorError('wrong_agent')
        return result
    # Bind mutations to the configured identity before sending them. No
    # mutation is retried automatically, even if its response is lost.
    if expected and args[0] in ('claim', 'complete', 'renew', 'file'):
        verify(heartbeat())
    if args[0] == 'heartbeat':
        return verify(heartbeat())
    if helper:
        payload = json.dumps(data if data is not None else {'leaseToken': extra_headers['X-Lease-Token']}) if data is not None or extra_headers else ''
        return call_helper(helper, args, payload)
    return call_direct(path, data, extra_headers)

def main():
    try:
        print(json.dumps(request(sys.argv[1:]), ensure_ascii=False))
    except urllib.error.HTTPError as exc:
        print('Lỗi HTTP:', exc.code, file=sys.stderr)
        return 1
    except ConnectorError as exc:
        if exc.status:
            print('Lỗi HTTP:', exc.status, file=sys.stderr)
        else:
            print('Connector:', exc.reason, file=sys.stderr)
        return 1
    except Exception as exc:
        # Never print request body, URLs, authorization, helper stderr or traceback.
        print('Kết nối thất bại:', type(exc).__name__, file=sys.stderr)
        return 1
    return 0

if __name__ == '__main__':
    sys.exit(main())
