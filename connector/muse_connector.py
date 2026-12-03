#!/usr/bin/env python3
"""Transport CLI only. Run from a Muse skill/hook; does not wake or emulate the model."""
import os, sys, json, urllib.request, urllib.error
from pathlib import Path

def main():
    config_path = Path.home() / '.config' / 'muse-ai-hub' / 'agent.json'
    if not config_path.exists():
        config_path = Path.home() / '.config' / 'tcg-muse-hub' / 'agent.json'
    config = json.loads(config_path.read_text()) if config_path.exists() else {}
    base = (os.getenv('MUSE_BRIDGE_URL') or config.get('url', '')).rstrip('/')
    key = os.getenv('MUSE_AGENT_KEY') or config.get('key', '')
    if not base or not key:
        raise ValueError('Configure MUSE_BRIDGE_URL and MUSE_AGENT_KEY or private agent.json')
    if not (base.startswith('https://') or base.startswith('http://127.0.0.1:') or base.startswith('http://localhost:')):
        raise ValueError('Use HTTPS for remote Bridge')
    cmd = sys.argv[1] if len(sys.argv)>1 else ''
    if cmd == 'peek': path, data = '/v1/agent/peek', None
    elif cmd == 'claim': path, data = '/v1/agent/claim', {}
    elif cmd in ('complete','renew') and len(sys.argv)==3:
        from uuid import UUID
        task_id = str(UUID(sys.argv[2]))
        path = f'/v1/agent/tasks/{task_id}/{cmd}'
        data = json.load(sys.stdin)
    else: raise ValueError('Usage: muse_connector.py peek | claim | complete TASK_ID | renew TASK_ID (JSON via stdin)')
    request = urllib.request.Request(base+path, data=None if data is None else json.dumps(data).encode(), headers={'Authorization':'Bearer '+key,'Content-Type':'application/json'})
    # urllib honors standard HTTP(S)_PROXY and NO_PROXY variables.
    with urllib.request.urlopen(request,timeout=20) as response:
        print(json.dumps(json.load(response),ensure_ascii=False))
if __name__ == '__main__':
    try: main()
    except urllib.error.HTTPError as exc:
        print('HTTP error:',exc.code,file=sys.stderr);sys.exit(1)
    except Exception as exc:
        print('Connector failed:',type(exc).__name__,file=sys.stderr);sys.exit(1)
