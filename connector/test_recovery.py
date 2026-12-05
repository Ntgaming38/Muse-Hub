import contextlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch
from uuid import uuid4

import muse_connector as connector
import muse_hook as hook

A, B, C = (str(uuid4()) for _ in range(3))

def heartbeat(head=A, agent='muse-02', busy=False, pending=1):
    return dict(agent=agent, pending=pending, ready=bool(pending and not busy),
                nextTaskId=head if pending else None, processing=busy,
                activeTaskId=C if busy else None, leaseUntil=1000 if busy else None)

class HookTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name)/'hook.json'
        self.now = 1000
        self.calls = 0
        self.current = heartbeat()
    def beat(self):
        self.calls += 1
        if isinstance(self.current, Exception):
            raise self.current
        return self.current
    def tick(self, **kwargs):
        return hook.tick('muse-02', self.path, self.beat, clock=lambda: self.now, **kwargs)
    def step(self, seconds, **kwargs):
        self.now += seconds
        return self.tick(**kwargs)
    def test_lost_wake_same_pending_retries_without_count_change(self):
        self.assertTrue(self.tick()['wake'])
        self.assertFalse(self.step(30)['wake'])
        self.assertFalse(self.step(30)['wake'])
        self.assertTrue(self.step(30)['wake'])
        self.assertEqual(self.calls, 4)
        self.assertEqual(json.loads(self.path.read_text())['head'], A)
    def test_reconnect_retries_even_same_head(self):
        self.assertTrue(self.tick()['wake'])
        self.current = hook.PollError('http_503')
        self.assertEqual(self.step(30)['retryInSeconds'],30)
        self.assertEqual(self.step(10)['reason'],'backoff')
        self.current = heartbeat()
        result=self.step(20)
        self.assertTrue(result['wake'])
        self.assertEqual(result['reason'],'reconnected')
    def test_backoff_is_bounded_and_resets_after_success(self):
        self.current=hook.PollError('http_401')
        for elapsed,expected in [(0,30),(30,60),(60,120),(120,120)]:
            self.assertEqual(self.step(elapsed)['retryInSeconds'],expected)
        self.current=heartbeat()
        self.assertTrue(self.step(120)['wake'])
        self.current=hook.PollError('connector_timeout')
        self.assertEqual(self.step(30)['retryInSeconds'],30)
    def test_busy_empty_and_same_count_changed_task(self):
        self.tick()
        self.current=heartbeat(B)
        self.assertTrue(self.step(30)['wake'])
        self.current=heartbeat(B,busy=True)
        self.assertEqual(self.step(30)['reason'],'busy')
        self.current=heartbeat(B)
        self.assertTrue(self.step(30)['wake'])
        self.current=heartbeat(pending=0)
        self.assertEqual(self.step(30)['reason'],'empty')
        self.current=heartbeat(B)
        self.assertTrue(self.step(30)['wake'])
    def test_wrong_identity_and_invalid_response_never_wake(self):
        self.current=heartbeat(agent='muse-01')
        self.assertEqual(self.tick()['reason'],'wrong_agent_or_heartbeat_unsupported')
        self.current={**heartbeat(), 'processing':True}
        self.assertEqual(self.step(30)['reason'],'invalid_heartbeat')
    def test_failed_adapter_retries_and_never_claims(self):
        events=[]
        def wake(event):
            events.append(event)
            return False
        result=self.tick(wake_adapter=wake)
        self.assertFalse(result['wake']);self.assertTrue(result['wakeRequested'])
        self.assertFalse(result['wakeAccepted']);self.assertEqual(result['reason'],'wake_failed')
        self.assertFalse(self.step(30,wake_adapter=wake)['wake'])
        self.assertEqual(len(events),1)
        self.assertTrue(self.step(60,wake_adapter=lambda e:True)['wakeAccepted'])
        self.assertNotIn('leaseToken',json.dumps(events))
    def test_dry_run_does_not_dispatch_or_mark_attempt(self):
        result=self.tick(dry_run=True,wake_adapter=lambda e:self.fail('wake called'))
        self.assertTrue(result['wouldWake']);self.assertFalse(result['wake'])
        self.assertFalse(self.path.exists())
        self.assertTrue(self.tick()['wake'])
    def test_corrupt_state_and_clock_rollback_recover(self):
        self.path.write_text('not json')
        self.assertTrue(self.tick()['wake'])
        self.assertTrue(self.step(-200)['wake'])
    def test_parallel_invocation_uses_kernel_lock(self):
        path=self.path.with_suffix('.lock')
        with hook.lock(path) as acquired:
            self.assertTrue(acquired)
            with hook.lock(path) as again:
                self.assertFalse(again)
        with hook.lock(path) as acquired:
            self.assertTrue(acquired)
    def test_each_agent_has_independent_state_and_identity(self):
        for agent in hook.AGENTS:
            path=self.path.with_name(agent+'.json')
            result=hook.tick(agent,path,lambda:heartbeat(agent=agent),clock=lambda:self.now)
            self.assertTrue(result['wake']);self.assertEqual(result['agent'],agent)

@contextlib.contextmanager
def connector_env(values):
    # Preserve SystemRoot, PATH, OpenSSL provider settings and other Windows
    # runtime variables; isolate only connector configuration, not the OS.
    with patch.dict(os.environ, {}, clear=False):
        for key in ('MUSE_BRIDGE_URL','MUSE_AGENT_KEY','MUSE_CONNECTOR_HELPER','MUSE_EXPECTED_AGENT'):
            os.environ.pop(key, None)
        os.environ.update(values)
        yield

class ConnectorTests(unittest.TestCase):
    def test_vault_helper_works_without_env_key_or_agent_json(self):
        with tempfile.TemporaryDirectory() as td:
            p=Path(td)/'adapter.py'
            p.write_text("import json,os,sys\nassert 'MUSE_CONNECTOR_HELPER' not in os.environ\nassert 'MUSE_AGENT_KEY' not in os.environ\nprint(json.dumps({'command':sys.argv[1], 'payload':sys.stdin.read()}))\n")
            with connector_env({'MUSE_CONNECTOR_HELPER':str(p),'MUSE_AGENT_KEY':'not-forwarded'}):
                self.assertEqual(connector.request(['heartbeat'],io.StringIO(''))['command'],'heartbeat')
                out=connector.request(['complete',A],io.StringIO('{"leaseToken":"test","text":"done"}'))
                self.assertEqual(json.loads(out['payload'])['text'],'done')
                out=connector.request(['file',A,B],io.StringIO('{"leaseToken":"test"}'))
                self.assertEqual(json.loads(out['payload']),{'leaseToken':'test'})
    def test_expected_identity_blocks_mutation_before_claim(self):
        with connector_env({'MUSE_EXPECTED_AGENT':'muse-02'}), patch.object(connector,'call_direct',return_value={'agent':'muse-01'}) as call:
            with self.assertRaises(connector.ConnectorError) as exc:
                connector.request(['claim'])
            self.assertEqual(str(exc.exception),'wrong_agent')
            call.assert_called_once_with('/v1/agent/heartbeat',None,{})
        with connector_env({'MUSE_EXPECTED_AGENT':'muse-02'}), patch.object(connector,'call_direct',side_effect=[{'agent':'muse-02'},{'task':None}]) as call:
            self.assertEqual(connector.request(['claim']),{'task':None})
            self.assertEqual(call.call_count,2)
    def test_helper_failure_never_discloses_stderr(self):
        with tempfile.TemporaryDirectory() as td:
            p=Path(td)/'adapter.py'
            p.write_text("import sys\nprint('private-secret-value',file=sys.stderr)\nsys.exit(1)\n")
            with connector_env({'MUSE_CONNECTOR_HELPER':str(p)}):
                with self.assertRaises(connector.ConnectorError) as exc:
                    connector.request(['peek'],io.StringIO(''))
                self.assertEqual(str(exc.exception),'helper_failed')
    def test_live_http_methods_and_no_redirect_with_credentials(self):
        calls=[]
        class Handler(BaseHTTPRequestHandler):
            def log_message(self,*args): pass
            def do_GET(self):
                calls.append((self.command,self.path,self.headers.get('Authorization')))
                if self.path=='/v1/agent/peek':
                    self.send_response(302);self.send_header('Location','/redirected');self.end_headers();return
                self.send_response(200);self.end_headers();self.wfile.write(b'{"ok":true}')
            def do_POST(self):
                calls.append((self.command,self.path,self.headers.get('Authorization')))
                self.rfile.read(int(self.headers.get('Content-Length','0')))
                self.send_response(200);self.end_headers();self.wfile.write(b'{"task":null}')
        server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
        thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        try:
            with tempfile.TemporaryDirectory() as td, patch.object(Path,'home',return_value=Path(td)), connector_env({'MUSE_BRIDGE_URL':'http://127.0.0.1:'+str(server.server_port),'MUSE_AGENT_KEY':'test-only','NO_PROXY':'127.0.0.1'}):
                with patch.object(connector.urllib.request.HTTPSHandler, '__init__', side_effect=RuntimeError('SSL initialization must not run for loopback HTTP')):
                    self.assertEqual(connector.request(['health']),{'ok':True})
                    self.assertEqual(connector.request(['heartbeat']),{'ok':True})
                    self.assertEqual(connector.request(['claim']),{'task':None})
                    import urllib.error
                    with self.assertRaises(urllib.error.HTTPError) as exc:
                        connector.request(['peek'])
                    self.assertEqual(exc.exception.code,302)
            self.assertEqual(calls,[('GET','/health',None),('GET','/v1/agent/heartbeat','Bearer test-only'),('POST','/v1/agent/claim','Bearer test-only'),('GET','/v1/agent/peek','Bearer test-only')])
        finally:
            server.shutdown();server.server_close();thread.join()
    def test_remote_https_does_not_fallback_when_ssl_initialization_fails(self):
        import ssl
        with tempfile.TemporaryDirectory() as td, patch.object(Path,'home',return_value=Path(td)), connector_env({'MUSE_BRIDGE_URL':'https://example.invalid','MUSE_AGENT_KEY':'test-only'}):
            with patch.object(connector.urllib.request.HTTPSHandler,'__init__',side_effect=ssl.SSLError('simulated TLS initialization failure')):
                with self.assertRaises(ssl.SSLError):
                    connector.request(['heartbeat'])
    def test_remote_https_uses_verified_tls_and_redirect_guard(self):
        import ssl
        opener=connector.direct_opener('https://example.invalid')
        handler=next(h for h in opener.handlers if isinstance(h,connector.urllib.request.HTTPSHandler))
        self.assertEqual(handler._context.verify_mode,ssl.CERT_REQUIRED)
        self.assertTrue(handler._context.check_hostname)
        self.assertTrue(any(isinstance(h,connector.NoRedirect) for h in opener.handlers))
    def test_remote_plain_http_is_rejected(self):
        with tempfile.TemporaryDirectory() as td,patch.object(Path,'home',return_value=Path(td)),connector_env({'MUSE_BRIDGE_URL':'http://example.invalid','MUSE_AGENT_KEY':'test'}):
            with self.assertRaises(connector.ConnectorError) as exc:
                connector.request(['heartbeat'])
            self.assertEqual(str(exc.exception),'bridge_url_invalid')

if __name__=='__main__':
    unittest.main()
