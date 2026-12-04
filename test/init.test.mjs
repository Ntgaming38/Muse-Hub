import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { parseEnv } from 'node:util';
import { config } from '../src/config.mjs';

const initScript = fileURLToPath(new URL('../scripts/init.mjs', import.meta.url));
const keyNames = ['OWNER_API_KEY', 'AI_QUAN_LY_KEY', 'AI_LAP_TRINH_KEY', 'AI_KIEM_DUYET_KEY'];

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'muse-hub-init-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return { directory, envPath: join(directory, '.env'), run: () => spawnSync(process.execPath, [initScript], { cwd: directory, encoding: 'utf8' }) };
}

test('init generates four distinct 64-hex API keys under the new names in the actual template', t => {
  const f = fixture(t);
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  const content = readFileSync(f.envPath, 'utf8');
  const env = parseEnv(content);
  for (const name of keyNames) assert.match(env[name] || '', /^[a-f0-9]{64}$/);
  assert.equal(new Set(keyNames.map(name => env[name])).size, 4);
  assert.ok(!Object.keys(env).some(name => /^MUSE_0[123]_KEY$/.test(name)));
  const cfg = config(env);
  assert.deepEqual(Object.values(cfg.keys), keyNames.map(name => env[name]));
  for (const name of keyNames) assert.ok(!(result.stdout + result.stderr).includes(env[name]));
  const second = f.run();
  assert.equal(second.status, 0, second.stderr);
  assert.equal(readFileSync(f.envPath, 'utf8'), content);
});

test('init preserves an existing legacy env file and all keys byte for byte', t => {
  const f = fixture(t);
  const content = '# Existing installation\r\nOWNER_API_KEY=keep-owner\r\nMUSE_01_KEY=keep-manager\r\nMUSE_02_KEY=keep-developer\r\nMUSE_03_KEY=keep-reviewer\r\nDISCORD_TOKEN=keep-bot\r\n';
  writeFileSync(f.envPath, content);
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(f.envPath, 'utf8'), content);
  assert.ok(!(result.stdout + result.stderr).includes('keep-'));
});
