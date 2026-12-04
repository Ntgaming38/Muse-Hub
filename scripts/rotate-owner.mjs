import { readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

let temporary;
try {
  const path = '.env';
  const original = readFileSync(path, 'utf8');
  const bom = original.startsWith('\uFEFF') ? '\uFEFF' : '';
  let text = original.slice(bom.length);
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const pattern = /^[ \t]*(?:export[ \t]+)?OWNER_API_KEY[ \t]*=[^\r\n]*/gm;
  // Refuse multiline values before matching lines inside another variable's value.
  const assignments = /^[ \t]*(?:export[ \t]+)?[^#=\s]+[ \t]*=[^\r\n]*/gm;
  for (const match of text.matchAll(assignments)) {
    const value = match[0].slice(match[0].indexOf('=') + 1).trimStart();
    if (['"', "'", '`'].includes(value[0]) && !value.slice(1).includes(value[0])) throw Error('MultilineEnvValue');
  }
  const assignment = 'OWNER_API_KEY=' + randomBytes(32).toString('hex');
  if (pattern.test(text)) {
    pattern.lastIndex = 0;
    text = text.replace(pattern, assignment);
  } else {
    if (text && !/[\r\n]$/.test(text)) text += eol;
    text += assignment + eol;
  }
  temporary = `.env.rotate-${randomBytes(8).toString('hex')}.tmp`;
  writeFileSync(temporary, bom + text, { flag: 'wx', mode: 0o600 });
  renameSync(temporary, path);
  temporary = undefined;
  console.log('Đã thay OWNER_API_KEY trong .env. Khởi động lại Hub để áp dụng.');
} catch (error) {
  if (temporary) { try { unlinkSync(temporary); } catch {} }
  console.error('Không thể thay khóa quản trị. Kiểm tra tệp .env và quyền ghi; mọi giá trị có dấu nháy phải nằm trọn trên một dòng.', error.code || error.name);
  process.exitCode = 1;
}
