export const AGENTS = Object.freeze({
  'muse-01': { name: 'Muse 01 | Manager', role: 'manager' },
  'muse-02': { name: 'Muse 02 | Developer', role: 'developer' },
  'muse-03': { name: 'Muse 03 | Reviewer', role: 'reviewer' },
});

function discordConfig(env) {
  const token = name => {
    const value = env[name];
    if (value === undefined || value === null) return '';
    if (typeof value !== 'string') throw Error('Discord tokens must be strings.');
    return value.trim();
  };
  const legacy = token('DISCORD_TOKEN');
  const explicit = ['DISCORD_01_TOKEN', 'DISCORD_02_TOKEN', 'DISCORD_03_TOKEN'].map(token);
  const manager = explicit[0] || legacy;

  if (explicit.some(Boolean)) {
    const tokens = [manager, explicit[1], explicit[2]];
    if (tokens.some(value => !value)) {
      throw Error('Three-bot mode requires DISCORD_01_TOKEN (or DISCORD_TOKEN), DISCORD_02_TOKEN, and DISCORD_03_TOKEN.');
    }
    if (new Set(tokens).size !== 3) throw Error('Three-bot mode requires three distinct Discord bot tokens.');
    return {
      discordMode: 'multi',
      discordToken: manager,
      discordTokens: Object.fromEntries(Object.keys(AGENTS).map((agent, index) => [agent, tokens[index]])),
    };
  }

  return {
    discordMode: manager ? 'single' : 'off',
    discordToken: manager,
    discordTokens: manager ? { 'muse-01': manager } : {},
  };
}

export function config(env = process.env) {
  const keys = { owner: env.OWNER_API_KEY, 'muse-01': env.MUSE_01_KEY, 'muse-02': env.MUSE_02_KEY, 'muse-03': env.MUSE_03_KEY };
  const values = Object.values(keys);
  if (values.some(x => typeof x !== 'string' || x.length < 32) || new Set(values).size !== 4) throw Error('Run npm run init: four distinct keys of at least 32 characters are required.');
  const port = Number(env.PORT || 8787);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid PORT');
  return { keys, host: env.HOST || '127.0.0.1', port, dbPath: env.DB_PATH || './data/hub.sqlite', ...discordConfig(env), ownerId: env.DISCORD_OWNER_ID || '', channelId: env.DISCORD_CHANNEL_ID || '', webhookUrl: env.DISCORD_WEBHOOK_URL || '' };
}
