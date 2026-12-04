export const AGENTS = Object.freeze({
  'muse-01': { name: 'AI Quản Lý', role: 'manager' },
  'muse-02': { name: 'AI Lập Trình', role: 'developer' },
  'muse-03': { name: 'AI Kiểm Duyệt', role: 'reviewer' },
});

const AGENT_ALIASES = new Map([
  ['all', 'all'],
  ...Object.entries(AGENTS).flatMap(([id, agent], index) => [
    [id, id],
    [`ai_0${index + 1}`, id],
    [agent.name.normalize('NFC').toLowerCase(), id],
  ]),
]);

export function resolveAgentId(value) {
  if (typeof value !== 'string') return value;
  const normalized = value.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase();
  return AGENT_ALIASES.get(normalized) ?? value;
}

function discordConfig(env) {
  const token = name => {
    const value = env[name];
    if (value === undefined || value === null) return '';
    if (typeof value !== 'string') throw Error('Token Discord phải là chuỗi ký tự.');
    return value.trim();
  };
  const legacy = token('DISCORD_TOKEN');
  const explicit = ['DISCORD_01_TOKEN', 'DISCORD_02_TOKEN', 'DISCORD_03_TOKEN'].map(token);
  const manager = explicit[0] || legacy;

  if (explicit.some(Boolean)) {
    const tokens = [manager, explicit[1], explicit[2]];
    if (tokens.some(value => !value)) {
      throw Error('Chế độ ba bot yêu cầu DISCORD_01_TOKEN (hoặc DISCORD_TOKEN), DISCORD_02_TOKEN và DISCORD_03_TOKEN.');
    }
    if (new Set(tokens).size !== 3) throw Error('Chế độ ba bot yêu cầu ba token Discord khác nhau.');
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
  const key = (current, legacy) => current === undefined || current === null || current === '' ? legacy : current;
  const keys = {
    owner: env.OWNER_API_KEY,
    'muse-01': key(env.AI_QUAN_LY_KEY, env.MUSE_01_KEY),
    'muse-02': key(env.AI_LAP_TRINH_KEY, env.MUSE_02_KEY),
    'muse-03': key(env.AI_KIEM_DUYET_KEY, env.MUSE_03_KEY),
  };
  const values = Object.values(keys);
  if (values.some(x => typeof x !== 'string' || x.length < 32) || new Set(values).size !== 4) throw Error('Kiểm tra OWNER_API_KEY, AI_QUAN_LY_KEY, AI_LAP_TRINH_KEY và AI_KIEM_DUYET_KEY: cần bốn khóa khác nhau, mỗi khóa dài ít nhất 32 ký tự. Dùng npm run init để tạo cấu hình mới.');
  // Botkeep uses SERVER_PORT for the externally routed HTTP listener.
  const port = Number(env.SERVER_PORT || env.PORT || 8787);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('PORT/SERVER_PORT không hợp lệ');
  const dashboardPassword = env.DASHBOARD_PASSWORD || '';
  if (typeof dashboardPassword !== 'string' || (dashboardPassword && dashboardPassword.length < 16)) {
    throw Error('DASHBOARD_PASSWORD phải dài ít nhất 16 ký tự nếu bật giao diện quản trị.');
  }
  const host = env.HOST || (env.SERVER_PORT ? '0.0.0.0' : '127.0.0.1');
  return { keys, host, port, dbPath: env.DB_PATH || './data/hub.sqlite',
    dashboardPassword, dashboardSecureCookie: env.NODE_ENV === 'production' || env.DASHBOARD_SECURE_COOKIE === 'true',
    ...discordConfig(env), ownerId: env.DISCORD_OWNER_ID || '', channelId: env.DISCORD_CHANNEL_ID || '', webhookUrl: env.DISCORD_WEBHOOK_URL || '' };
}
