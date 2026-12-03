export const AGENTS = Object.freeze({
  'muse-01': { name: 'Muse 01 | Manager', role: 'manager' },
  'muse-02': { name: 'Muse 02 | Developer', role: 'developer' },
  'muse-03': { name: 'Muse 03 | Reviewer', role: 'reviewer' },
});
export function config(env = process.env) {
  const keys = { owner: env.OWNER_API_KEY, 'muse-01': env.MUSE_01_KEY, 'muse-02': env.MUSE_02_KEY, 'muse-03': env.MUSE_03_KEY };
  const values = Object.values(keys);
  if (values.some(x => typeof x !== 'string' || x.length < 32) || new Set(values).size !== 4) throw Error('Run npm run init: four distinct keys of at least 32 characters are required.');
  const port = Number(env.PORT || 8787);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid PORT');
  return { keys, host: env.HOST || '127.0.0.1', port, dbPath: env.DB_PATH || './data/hub.sqlite', discordToken: env.DISCORD_TOKEN || '', ownerId: env.DISCORD_OWNER_ID || '', channelId: env.DISCORD_CHANNEL_ID || '', webhookUrl: env.DISCORD_WEBHOOK_URL || '' };
}
