import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { parseEnv } from 'node:util';

const script = fileURLToPath(new URL('../scripts/rotate-owner.mjs', import.meta.url));
function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'muse-hub-owner-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return { directory, path: join(directory, '.env'), run: () => spawnSync(process.execPath, [script], { cwd: directory, encoding: 'utf8' }) };
}

test('đổi riêng khóa quản trị, giữ khóa AI và token, không in bí mật', t => {
  const f = fixture(t);
  const oldKey = 'old-owner-test-value-'.repeat(4);
  const source = '\uFEFF# Cấu hình thử\r\n' +
    `export OWNER_API_KEY = "${oldKey}" # khóa cũ\r\n` +
    'AI_QUAN_LY_KEY=" keep-this-key-exactly "\r\n' +
    'MUSE_02_KEY=legacy-test-key\r\nDISCORD_TOKEN=private-test-token\r\n' +
    ` OWNER_API_KEY=${oldKey}\r\nPORT=8787\r\n`;
  writeFileSync(f.path, source);
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  const changed = readFileSync(f.path, 'utf8');
  const key = parseEnv(changed).OWNER_API_KEY;
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.notEqual(key, oldKey);
  assert.equal(changed, source.replace(/^[ \t]*(?:export[ \t]+)?OWNER_API_KEY[ \t]*=[^\r\n]*/gm, 'OWNER_API_KEY=' + key));
  for (const secret of [oldKey, key, 'keep-this-key-exactly', 'legacy-test-key', 'private-test-token']) assert.ok(!(result.stdout + result.stderr).includes(secret));
  assert.deepEqual(readdirSync(f.directory), ['.env']);
});

test('chỉ thêm khóa quản trị còn thiếu và yêu cầu đúng tệp .env đang có', t => {
  const f = fixture(t);
  const missing = f.run();
  assert.equal(missing.status, 1);
  assert.deepEqual(readdirSync(f.directory), []);
  const source = 'AI_QUAN_LY_KEY=existing-test-key\nDISCORD_TOKEN=existing-test-token';
  writeFileSync(f.path, source);
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  const text = readFileSync(f.path, 'utf8');
  assert.ok(text.startsWith(source + '\nOWNER_API_KEY='));
  assert.match(parseEnv(text).OWNER_API_KEY, /^[0-9a-f]{64}$/);
  assert.deepEqual(readdirSync(f.directory), ['.env']);
});

test('khóa quản trị nhiều dòng bị từ chối và tệp cấu hình được giữ nguyên', t => {
  const f = fixture(t);
  const source = 'OWNER_API_KEY="first-private-line\nsecond-private-line"\nPORT=8787\n';
  writeFileSync(f.path, source);
  const result = f.run();
  assert.equal(result.status, 1);
  assert.equal(readFileSync(f.path, 'utf8'), source);
  assert.ok(!(result.stdout + result.stderr).includes('private-line'));
  assert.deepEqual(readdirSync(f.directory), ['.env']);
});

test('khóa quản trị nhiều dòng dùng dấu backtick cũng bị từ chối trước khi ghi', t => {
  const f = fixture(t);
  const source = 'OWNER_API_KEY=`first-private-backtick-line\nsecond-private-backtick-line`\nPORT=8787\n';
  writeFileSync(f.path, source);
  assert.equal(parseEnv(source).OWNER_API_KEY, 'first-private-backtick-line\nsecond-private-backtick-line');
  const result = f.run();
  assert.equal(result.status, 1);
  assert.equal(readFileSync(f.path, 'utf8'), source);
  assert.ok(!(result.stdout + result.stderr).includes('private-backtick-line'));
  assert.deepEqual(readdirSync(f.directory), ['.env']);
});

test('dòng giống khóa quản trị nằm trong giá trị nhiều dòng khác không bị sửa', t => {
  for (const quote of ['"', "'", '`']) {
    const f = fixture(t);
    const source = `OTHER_SETTING=${quote}first-private-setting-line\nOWNER_API_KEY=embedded-private-value\nlast-private-setting-line${quote}\n` +
      'OWNER_API_KEY=actual-private-owner-value\nDISCORD_TOKEN=unchanged-private-bot-token\n';
    writeFileSync(f.path, source);
    assert.ok(parseEnv(source).OTHER_SETTING.includes('OWNER_API_KEY=embedded-private-value'));
    const result = f.run();
    assert.equal(result.status, 1);
    assert.equal(readFileSync(f.path, 'utf8'), source);
    for (const secret of ['private-setting-line', 'embedded-private-value', 'actual-private-owner-value', 'unchanged-private-bot-token']) {
      assert.ok(!(result.stdout + result.stderr).includes(secret));
    }
    assert.deepEqual(readdirSync(f.directory), ['.env']);
  }
});
