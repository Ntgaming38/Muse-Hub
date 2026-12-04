import { AGENTS } from './config.mjs';

const OLD_NAMES = /(?<![\p{L}\p{N}_-])(?:muse[-_](0?[1-3])|ai[-_](0?[1-3]))(?![\p{L}\p{N}_-])/giu;
const SENDER_NAMES = { owner: 'Chủ sở hữu', system: 'Hệ thống Muse AI Hub' };

// Presentation only: keep the original identifiers in SQLite, API replies and Muse leases.
export function displayText(value) {
  if (typeof value !== 'string') return value;
  const shown = value.replace(OLD_NAMES, (_match, muse, oldAi) => AGENTS['muse-0' + Number(muse || oldAi)].name);
  return shown.replace(/(\*{0,2})(AI Quản Lý|AI Lập Trình|AI Kiểm Duyệt)\1\s*\(\s*\2\s*\)/giu, '$1$2$1');
}

export function displayName(id) {
  return AGENTS[id]?.name || SENDER_NAMES[id] || displayText(id);
}

// Interactive owner CLI only; raw REST API JSON is intentionally unchanged.
export function displayForUser(value) {
  if (typeof value === 'string') return displayText(value);
  if (Array.isArray(value)) return value.map(displayForUser);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, displayForUser(child)]));
  return value;
}
