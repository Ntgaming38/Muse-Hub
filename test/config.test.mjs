import test from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../src/config.mjs';

const base = {
  OWNER_API_KEY: 'o'.repeat(32),
  MUSE_01_KEY: 'a'.repeat(32),
  MUSE_02_KEY: 'b'.repeat(32),
  MUSE_03_KEY: 'c'.repeat(32),
};

test('legacy one-bot configuration keeps tokens, IDs and webhook compatible', () => {
  const cfg = config({ ...base, DISCORD_TOKEN: '  legacy-token  ', DISCORD_OWNER_ID: 'owner-id', DISCORD_CHANNEL_ID: 'channel-id', DISCORD_WEBHOOK_URL: 'https://example.invalid/hook' });
  assert.equal(cfg.discordMode, 'single');
  assert.equal(cfg.discordToken, 'legacy-token');
  assert.deepEqual(cfg.discordTokens, { 'muse-01': 'legacy-token' });
  assert.equal(cfg.ownerId, 'owner-id');
  assert.equal(cfg.channelId, 'channel-id');
  assert.equal(cfg.webhookUrl, 'https://example.invalid/hook');
});

test('no bot tokens leaves the Bridge available without a Discord connection', () => {
  const cfg = config({ ...base, DISCORD_TOKEN: ' ', DISCORD_01_TOKEN: '', DISCORD_02_TOKEN: '\t', DISCORD_03_TOKEN: '' });
  assert.equal(cfg.discordMode, 'off');
  assert.equal(cfg.discordToken, '');
  assert.deepEqual(cfg.discordTokens, {});
  assert.equal(cfg.host, '127.0.0.1');
  assert.equal(cfg.port, 8787);
  assert.equal(cfg.dbPath, './data/hub.sqlite');
});

test('three-bot configuration maps trimmed tokens to the correct Muse identities', () => {
  const cfg = config({ ...base, DISCORD_TOKEN: 'unused-legacy-token', DISCORD_01_TOKEN: ' manager-token ', DISCORD_02_TOKEN: '\tdeveloper-token ', DISCORD_03_TOKEN: 'reviewer-token\n' });
  assert.equal(cfg.discordMode, 'multi');
  assert.equal(cfg.discordToken, 'manager-token');
  assert.deepEqual(cfg.discordTokens, { 'muse-01': 'manager-token', 'muse-02': 'developer-token', 'muse-03': 'reviewer-token' });
});

test('three-bot mode can reuse the existing bot as Manager', () => {
  const cfg = config({ ...base, DISCORD_TOKEN: 'existing-manager', DISCORD_01_TOKEN: ' ', DISCORD_02_TOKEN: 'developer', DISCORD_03_TOKEN: 'reviewer' });
  assert.equal(cfg.discordMode, 'multi');
  assert.equal(cfg.discordToken, 'existing-manager');
  assert.deepEqual(cfg.discordTokens, { 'muse-01': 'existing-manager', 'muse-02': 'developer', 'muse-03': 'reviewer' });
});

test('incomplete three-bot configuration fails clearly without exposing a token', () => {
  const secret = 'SENSITIVE_TOKEN_MUST_NOT_APPEAR';
  for (const partial of [
    { DISCORD_01_TOKEN: secret },
    { DISCORD_02_TOKEN: secret },
    { DISCORD_03_TOKEN: secret },
    { DISCORD_TOKEN: secret, DISCORD_02_TOKEN: 'developer' },
    { DISCORD_01_TOKEN: secret, DISCORD_03_TOKEN: 'reviewer' },
    { DISCORD_02_TOKEN: secret, DISCORD_03_TOKEN: 'reviewer' },
  ]) {
    assert.throws(() => config({ ...base, ...partial }), error => {
      assert.match(error.message, /Chế độ ba bot yêu cầu/);
      assert.ok(!error.message.includes(secret));
      return true;
    });
  }
});

test('duplicate Discord identities are rejected after trimming without exposing secrets', () => {
  const secret = 'SENSITIVE_DUPLICATE_TOKEN';
  for (const tokens of [
    { DISCORD_01_TOKEN: secret, DISCORD_02_TOKEN: ` ${secret} `, DISCORD_03_TOKEN: 'reviewer' },
    { DISCORD_TOKEN: secret, DISCORD_02_TOKEN: 'developer', DISCORD_03_TOKEN: secret },
  ]) {
    assert.throws(() => config({ ...base, ...tokens }), error => {
      assert.match(error.message, /ba token Discord khác nhau/);
      assert.ok(!error.message.includes(secret));
      return true;
    });
  }
});

test('adding Discord bots preserves Hub API keys exactly and keeps existing key and port validation', () => {
  const paddedKey = ` ${'a'.repeat(32)} `;
  const cfg = config({ ...base, MUSE_01_KEY: paddedKey, PORT: '9000', DISCORD_01_TOKEN: 'manager', DISCORD_02_TOKEN: 'developer', DISCORD_03_TOKEN: 'reviewer' });
  assert.equal(cfg.keys['muse-01'], paddedKey);
  assert.equal(cfg.keys.owner, base.OWNER_API_KEY);
  assert.equal(cfg.keys['muse-02'], base.MUSE_02_KEY);
  assert.equal(cfg.keys['muse-03'], base.MUSE_03_KEY);
  assert.equal(cfg.port, 9000);
  assert.throws(() => config({ ...base, MUSE_01_KEY: base.MUSE_02_KEY }), /bốn khóa khác nhau/);
  assert.throws(() => config({ ...base, PORT: '0' }), /PORT không hợp lệ/);
});

test('role-based API key names map to the existing authenticated agent identities', () => {
  const env = {
    OWNER_API_KEY: 'o'.repeat(32),
    AI_QUAN_LY_KEY: 'q'.repeat(32),
    AI_LAP_TRINH_KEY: 'l'.repeat(32),
    AI_KIEM_DUYET_KEY: 'k'.repeat(32),
  };
  assert.deepEqual(config(env).keys, {
    owner: env.OWNER_API_KEY,
    'muse-01': env.AI_QUAN_LY_KEY,
    'muse-02': env.AI_LAP_TRINH_KEY,
    'muse-03': env.AI_KIEM_DUYET_KEY,
  });
});

test('new and legacy API key variables can be mixed during migration', () => {
  const manager = 'q'.repeat(32), reviewer = 'k'.repeat(32);
  const cfg = config({ ...base, AI_QUAN_LY_KEY: manager, AI_KIEM_DUYET_KEY: reviewer });
  assert.deepEqual(cfg.keys, { owner: base.OWNER_API_KEY, 'muse-01': manager, 'muse-02': base.MUSE_02_KEY, 'muse-03': reviewer });
});

test('nonempty role-based keys override legacy values without changing their bytes', () => {
  const manager = ` ${'q'.repeat(32)} `;
  const developer = 'l'.repeat(32), reviewer = 'k'.repeat(32);
  const cfg = config({ ...base, AI_QUAN_LY_KEY: manager, AI_LAP_TRINH_KEY: developer, AI_KIEM_DUYET_KEY: reviewer });
  assert.equal(cfg.keys['muse-01'], manager);
  assert.equal(cfg.keys['muse-02'], developer);
  assert.equal(cfg.keys['muse-03'], reviewer);
  assert.throws(() => config({ ...base, AI_QUAN_LY_KEY: 'too-short' }), /ít nhất 32 ký tự/);
});

test('empty new API key variables fall back to the corresponding legacy keys', () => {
  const cfg = config({ ...base, AI_QUAN_LY_KEY: '', AI_LAP_TRINH_KEY: '', AI_KIEM_DUYET_KEY: '' });
  assert.deepEqual(cfg.keys, { owner: base.OWNER_API_KEY, 'muse-01': base.MUSE_01_KEY, 'muse-02': base.MUSE_02_KEY, 'muse-03': base.MUSE_03_KEY });
});

test('duplicate effective API keys are rejected across new and legacy variable names', () => {
  for (const overrides of [
    { AI_QUAN_LY_KEY: base.MUSE_02_KEY },
    { AI_QUAN_LY_KEY: base.OWNER_API_KEY },
    { AI_LAP_TRINH_KEY: 'x'.repeat(32), AI_KIEM_DUYET_KEY: 'x'.repeat(32) },
  ]) assert.throws(() => config({ ...base, ...overrides }), /bốn khóa khác nhau/);
});

test('API key validation names the new variables without exposing supplied values', () => {
  const env = {
    OWNER_API_KEY: 'PRIVATE_OWNER_VALUE'.repeat(3),
    AI_QUAN_LY_KEY: 'PRIVATE_MANAGER_VALUE'.repeat(3),
    AI_LAP_TRINH_KEY: 'PRIVATE_DEVELOPER_VALUE'.repeat(3),
    AI_KIEM_DUYET_KEY: 'short-value',
  };
  assert.throws(() => config(env), error => {
    for (const name of Object.keys(env)) assert.ok(error.message.includes(name));
    for (const value of Object.values(env)) assert.ok(!error.message.includes(value));
    return true;
  });
});

test('Botkeep assigned SERVER_PORT binds all interfaces without altering local defaults', () => {
  const hosted=config({...base,SERVER_PORT:'39241',PORT:'8787',DASHBOARD_PASSWORD:'dashboard-secret-value',NODE_ENV:'production'});
  assert.equal(hosted.port,39241);
  assert.equal(hosted.host,'0.0.0.0');
  assert.equal(hosted.dashboardSecureCookie,true);
  assert.equal(hosted.dashboardPassword,'dashboard-secret-value');
  const local=config(base);
  assert.equal(local.port,8787);
  assert.equal(local.host,'127.0.0.1');
  assert.equal(local.dashboardPassword,'');
  assert.equal(config({...base,SERVER_PORT:'9000',HOST:'127.0.0.1'}).host,'127.0.0.1');
});

test('dashboard password validation rejects short secrets and secure cookie can be explicit', () => {
  assert.throws(()=>config({...base,DASHBOARD_PASSWORD:'too-short'}),/DASHBOARD_PASSWORD/);
  const cfg=config({...base,DASHBOARD_PASSWORD:'long-password-for-dashboard',DASHBOARD_SECURE_COOKIE:'true'});
  assert.equal(cfg.dashboardSecureCookie,true);
  assert.equal(cfg.dashboardPassword,'long-password-for-dashboard');
});
