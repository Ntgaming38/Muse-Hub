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
      assert.match(error.message, /Three-bot mode requires/);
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
      assert.match(error.message, /three distinct Discord bot tokens/);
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
  assert.throws(() => config({ ...base, MUSE_01_KEY: base.MUSE_02_KEY }), /four distinct keys/);
  assert.throws(() => config({ ...base, PORT: '0' }), /Invalid PORT/);
});
