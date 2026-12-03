#!/usr/bin/env python3
"""Công cụ dòng lệnh để truyền dữ liệu từ skill/hook của Muse; không đánh thức hay giả lập mô hình."""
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
        raise ValueError('Cấu hình MUSE_BRIDGE_URL và MUSE_AGENT_KEY hoặc tệp agent.json riêng tư')
    if not (base.startswith('https://') or base.startswith('http://127.0.0.1:') or base.startswith('http://localhost:')):
        raise ValueError('Dùng HTTPS để kết nối cầu nối từ xa')
    cmd = sys.argv[1] if len(sys.argv)>1 else ''
    if cmd == 'peek': path, data = '/v1/agent/peek', None
    elif cmd == 'claim': path, data = '/v1/agent/claim', {}
    elif cmd in ('complete','renew') and len(sys.argv)==3:
        from uuid import UUID
        task_id = str(UUID(sys.argv[2]))
        path = f'/v1/agent/tasks/{task_id}/{cmd}'
        data = json.load(sys.stdin)
    else: raise ValueError('Cách dùng: muse_connector.py peek | claim | complete TASK_ID | renew TASK_ID (truyền JSON qua stdin)')
    request = urllib.request.Request(base+path, data=None if data is None else json.dumps(data).encode(), headers={'Authorization':'Bearer '+key,'Content-Type':'application/json'})
    # urllib sử dụng các biến HTTP(S)_PROXY và NO_PROXY tiêu chuẩn.
    with urllib.request.urlopen(request,timeout=20) as response:
        print(json.dumps(json.load(response),ensure_ascii=False))
if __name__ == '__main__':
    try: main()
    except urllib.error.HTTPError as exc:
        print('Lỗi HTTP:',exc.code,file=sys.stderr);sys.exit(1)
    except Exception as exc:
        print('Kết nối thất bại:',type(exc).__name__,file=sys.stderr);sys.exit(1)
