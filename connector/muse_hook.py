#!/usr/bin/env python3
"""One recovery tick for a real Muse platform hook, scheduled every 30 seconds.

Never claims, renews or completes work. In decision mode the platform must
consume wake=true; in adapter mode it delegates a wake request to a local
platform-specific command. Neither mode simulates inference.
"""
import argparse
import contextlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
from uuid import UUID
from muse_connector import executable

AGENTS = ('muse-01', 'muse-02', 'muse-03')
RETRY = 90
POLL_TIMEOUT = 22
WAKE_TIMEOUT = 12
MAX_BACKOFF = 120
VERSION = 1

class PollError(Exception):
    pass

def uuid_string(value):
    if not isinstance(value, str):
        return False
    try:
        return str(UUID(value)) == value.lower()
    except ValueError:
        return False

def validate_heartbeat(result, agent):
    if not isinstance(result, dict) or result.get('agent') != agent:
        raise PollError('wrong_agent_or_heartbeat_unsupported')
    pending, ready, processing = (result.get(k) for k in ('pending', 'ready', 'processing'))
    head, active = result.get('nextTaskId'), result.get('activeTaskId')
    if (type(pending) is not int or pending < 0 or type(ready) is not bool or type(processing) is not bool
            or (not uuid_string(head) if pending else head is not None)
            or (not uuid_string(active) if processing else active is not None)
            or ready != (pending > 0 and not processing)):
        raise PollError('invalid_heartbeat')
    return pending, ready, processing, head

def default_state():
    return {'version': VERSION, 'head': None, 'last_attempt': None,
            'failures': 0, 'next_poll': 0, 'last_poll': None}

def read_state(path):
    try:
        raw = json.loads(path.read_text(encoding='utf-8'))
        if not isinstance(raw, dict) or raw.get('version') != VERSION:
            return default_state()
        result = default_state()
        if uuid_string(raw.get('head')):
            result['head'] = raw['head']
        for key in ('last_attempt', 'last_poll', 'next_poll'):
            value = raw.get(key)
            if type(value) in (int, float) and 0 <= value < 10**11:
                result[key] = value
        if type(raw.get('failures')) is int and 0 <= raw['failures'] <= 16:
            result['failures'] = raw['failures']
        return result
    except (OSError, ValueError, TypeError):
        return default_state()

def save_state(path, state):
    fd, name = tempfile.mkstemp(prefix='.hook-', dir=path.parent)
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as f:
            json.dump(state, f, separators=(',', ':'))
            f.flush()
            os.fsync(f.fileno())
        os.replace(name, path)
    finally:
        with contextlib.suppress(FileNotFoundError):
            os.unlink(name)

@contextlib.contextmanager
def lock(path):
    """Kernel releases the advisory lock even if the hook process crashes."""
    with path.open('a+b') as f:
        if os.name == 'nt':
            import msvcrt
            f.seek(0, 2)
            if f.tell() == 0:
                f.write(b'\0')
                f.flush()
            f.seek(0)
            try:
                msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
            except OSError:
                yield False
                return
            try:
                yield True
            finally:
                f.seek(0)
                msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl
            try:
                fcntl.flock(f.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                yield False
                return
            try:
                yield True
            finally:
                fcntl.flock(f.fileno(), fcntl.LOCK_UN)

def poll(command):
    try:
        result = subprocess.run(command + ['heartbeat'], input='', text=True,
                                capture_output=True, timeout=POLL_TIMEOUT, check=False)
        if result.returncode:
            match = re.fullmatch(r'\s*(?:Lỗi HTTP:|HTTP)\s*([1-5][0-9]{2})\s*', result.stderr or '')
            raise PollError('http_' + match.group(1) if match else 'connector_failed')
        if len(result.stdout) > 65536:
            raise PollError('response_too_large')
        return json.loads(result.stdout)
    except subprocess.TimeoutExpired:
        raise PollError('connector_timeout') from None
    except (OSError, ValueError):
        raise PollError('connector_invalid_response') from None

def run_wake(command, event):
    # Adapter must enqueue a genuine platform wake and return promptly.
    # No credentials, task contents or lease tokens in the wake event.
    try:
        result = subprocess.run(command, input=json.dumps(event), text=True,
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                timeout=WAKE_TIMEOUT, check=False)
        return result.returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False

def tick(agent, path, heartbeat, wake_adapter=None, clock=time.time, dry_run=False):
    state = read_state(path)
    now = clock()
    response = {'agent': agent, 'ok': True, 'wake': False}
    # Clock rollback must not suppress polling indefinitely.
    if not dry_run and now < state['next_poll'] <= now + MAX_BACKOFF:
        return {**response, 'reason': 'backoff', 'retryInSeconds': max(1, int(state['next_poll'] - now + .999)), 'heartbeat': False}
    try:
        pending, ready, processing, head = validate_heartbeat(heartbeat(), agent)
    except PollError as exc:
        now = clock()
        failures = min(state['failures'] + 1, 16)
        delay = min(MAX_BACKOFF, 30 * 2**min(failures-1, 2))
        state.update(failures=failures, next_poll=now+delay)
        if not dry_run:
            save_state(path, state)
        return {**response, 'ok': False, 'heartbeat': False, 'reason': str(exc), 'retryInSeconds': delay}
    now = clock()
    recovered = state['failures'] > 0
    state.update(failures=0, next_poll=0, last_poll=now)
    response.update(heartbeat=True, pending=pending, ready=ready, processing=processing, nextTaskId=head)
    if not ready:
        state.update(head=None, last_attempt=None)
        if not dry_run:
            save_state(path, state)
        return {**response, 'reason': 'busy' if processing else 'empty'}
    last = state['last_attempt']
    reason = ('reconnected' if recovered else
              'new_task' if state['head'] != head else
              'retry' if last is None or now < last or now-last >= RETRY else None)
    if dry_run:
        return {**response, 'reason': reason or 'cooldown', 'wouldWake': bool(reason), 'dryRun': True}
    if reason is None:
        save_state(path, state)
        return {**response, 'reason': 'cooldown', 'retryInSeconds': max(1, int(RETRY-(now-last)+.999))}
    # Persist the attempt BEFORE dispatch, not a permanent "notified" flag.
    # Crash / discarded wake / non-changing pending count all retry after 90s.
    state.update(head=head, last_attempt=now)
    save_state(path, state)
    event = {**response, 'wake': True, 'reason': reason, 'retryInSeconds': RETRY}
    if wake_adapter is None:
        return {**event, 'mode': 'decision'}  # the caller must consume this JSON
    accepted = wake_adapter(event)
    return {**event, 'wake': False, 'wakeRequested': True, 'wakeAccepted': accepted,
            'ok': bool(accepted), 'mode': 'adapter',
            'reason': reason if accepted else 'wake_failed'}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--agent', required=True, choices=AGENTS)
    parser.add_argument('--connector', help='absolute path to existing Vault wrapper or connector Python file')
    parser.add_argument('--wake-command', help='absolute path to platform wake adapter; default outputs wake decision JSON')
    parser.add_argument('--state-dir', type=Path, help='private state directory; a subdirectory is created per agent')
    parser.add_argument('--dry-run', action='store_true', help='real heartbeat, no wake or change to retry state')
    args = parser.parse_args()
    try:
        connector = executable(args.connector) if args.connector else [sys.executable, str(Path(__file__).with_name('muse_connector.py').resolve())]
        wake = executable(args.wake_command) if args.wake_command else None
        root = (args.state_dir or Path.home()/'.local/state/muse-ai-hub')/args.agent
        root.mkdir(mode=0o700, parents=True, exist_ok=True)
        if os.name != 'nt':
            root.chmod(0o700)
        with lock(root/'hook.lock') as acquired:
            if not acquired:
                result = {'agent': args.agent, 'ok': True, 'wake': False, 'heartbeat': False, 'reason': 'already_running'}
            else:
                result = tick(args.agent, root/'hook.json', lambda: poll(connector),
                              (lambda event: run_wake(wake,event)) if wake else None,
                              dry_run=args.dry_run)
        print(json.dumps(result, ensure_ascii=False))
        # Recoverable failures are structured output, not fatal to the scheduler.
        # Configuration / local disk errors use a nonzero exit status.
        return 0
    except Exception as exc:
        print(json.dumps({'agent': args.agent, 'ok': False, 'wake': False,
                          'heartbeat': False, 'reason': 'local_'+type(exc).__name__}))
        return 1

if __name__ == '__main__':
    sys.exit(main())
