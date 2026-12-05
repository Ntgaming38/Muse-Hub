import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { HttpError } from './store.mjs';
import { displayForUser, displayName, displayText } from './display.mjs';

const root = new URL('../public/dashboard/', import.meta.url);
const VERSION = JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).version;
const assets = Object.freeze({
  '/dashboard': ['text/html; charset=utf-8', readFileSync(new URL('index.html', root))],
  '/dashboard/app.js': ['text/javascript; charset=utf-8', readFileSync(new URL('app.js', root))],
  '/dashboard/app.css': ['text/css; charset=utf-8', readFileSync(new URL('app.css', root))],
  '/dashboard/workspace.js': ['text/javascript; charset=utf-8', readFileSync(new URL('workspace.js', root))],
});
const digest = value => createHash('sha256').update(value).digest('hex');
const COOKIE = 'muse_hub_session';
const TTL = 12 * 60 * 60 * 1000;
const csrfHeader = 'x-csrf-token';
const securityHeaders = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};

function send(res, status, payload, extra = {}) {
  res.writeHead(status, { ...securityHeaders, 'Content-Type': 'application/json; charset=utf-8', ...extra });
  res.end(JSON.stringify(payload));
}
async function jsonBody(req, maxBytes=16384) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) throw new HttpError(415, 'Cần Content-Type: application/json');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw new HttpError(413, 'Yêu cầu vượt quá giới hạn dung lượng');
    chunks.push(chunk);
  }
  let data;
  try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new HttpError(400, 'JSON không hợp lệ'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new HttpError(400, 'JSON phải là object');
  return data;
}
function requestCookie(req) {
  const piece = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(COOKIE + '='));
  const token = piece?.slice(COOKIE.length + 1) || '';
  return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : '';
}
function publicConversation(store, id) {
  const c = store.conversation(id);
  return {
    ...c,
    meta: store.getConversationMeta(id),
    projectId:store.one('SELECT project_id FROM workspace_links WHERE conversation_id=?',id)?.project_id??null,
    attachments:store.workspace.filesForConversation(id),
    messages: c.messages.map(m => ({...m,sender:displayName(m.sender),text:displayText(m.text)})),
    tasks: c.tasks.map(t => ({...t,agent:displayName(t.agent)})),
  };
}

function parseFilters(req, options = {}) {
  const params = new URL(req.url, 'http://localhost').searchParams;
  const limit = options.limit ?? Number(params.get('limit') ?? 30);
  const offset = options.offset ?? Number(params.get('offset') ?? 0);
  const status = params.get('status') || 'all';
  const search = params.get('search') || '';
  const agent = params.get('agent') || 'all';
  const scope = params.get('scope') || 'all';
  const pinned = params.get('pinned') || 'all';
  const priority = params.get('priority') || 'all';
  const sort = params.get('sort') || 'recent';
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0 || offset > 100000) {
    throw new HttpError(400, 'Giới hạn hoặc trang không hợp lệ');
  }
  if (search.length > 120) throw new HttpError(400, 'Từ khóa chỉ được tối đa 120 ký tự');
  return {limit, offset, status, search, agent, scope, pinned, priority, sort};
}
function csvCell(value) {
  const valueText = String(value ?? '');
  const protectedText = /^[\s\x00-\x1f]*[=+\-@]/.test(valueText) ? "'" + valueText : valueText;
  return '"' + protectedText.replaceAll('"','""') + '"';
}
function csvExport(store, filters) {
  const rows = [];
  for (let offset = 0; offset < 1000; offset += 100) {
    const page = store.listConversations({...filters,offset,limit:100});
    rows.push(...page);
    if (page.length < 100) break;
  }
  const lines = [['ID','Tên nhiệm vụ','Yêu cầu','AI tham gia','Ưu tiên','Ghim','Trạng thái','Hoàn thành','Tổng nhiệm vụ','Ngày tạo'].map(csvCell).join(',')];
  for (const row of rows) {
    lines.push([row.id,displayText(row.title),displayText(row.preview),displayText(row.agents),row.priority,row.pinned?'Có':'Không',row.status,row.completed,row.total,new Date(row.created).toISOString()].map(csvCell).join(','));
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

export function createDashboard(store, { password = '', secureCookie = false } = {}) {
  const sessions = new Map();
  const attempts = new Map();
  const passwordHash = password ? createHash('sha256').update(password).digest() : null;
  const cookie = (value, age = TTL / 1000) =>
    COOKIE + '=' + value + '; Path=/dashboard; HttpOnly; SameSite=Strict; Max-Age=' + age + (secureCookie ? '; Secure' : '');
  const cleanSessions = () => {
    for (const [key, entry] of sessions) if (entry.expires <= Date.now()) sessions.delete(key);
    while (sessions.size > 32) sessions.delete(sessions.keys().next().value);
  };
  const getSession = req => {
    cleanSessions();
    const token = requestCookie(req);
    return token ? sessions.get(digest(token)) : undefined;
  };
  const fail = (res, error) => {
    if (!error.status) console.error('Lỗi dashboard:', error.name);
    send(res, error.status || 500, { error: error.status ? error.message : 'Lỗi máy chủ' });
  };
  return async function dashboard(req, res, path) {
    if (path !== '/' && path !== '/dashboard' && !path.startsWith('/dashboard/')) return false;
    try {
      if (!passwordHash) {
        send(res, 503, { error: 'Dashboard chưa bật. Cấu hình DASHBOARD_PASSWORD (ít nhất 16 ký tự).' });
        return true;
      }
      if (path === '/') {
        res.writeHead(302, { ...securityHeaders, Location: '/dashboard' }); res.end();
        return true;
      }
      const staticPath = path === '/dashboard/' ? '/dashboard' : path;
      if (Object.hasOwn(assets, staticPath)) {
        if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Phương thức không hỗ trợ');
        const [type, content] = assets[staticPath];
        res.writeHead(200, { ...securityHeaders, 'Content-Type': type });
        res.end(req.method === 'HEAD' ? undefined : content);
        return true;
      }
      if (!path.startsWith('/dashboard/api/')) throw new HttpError(404, 'Không tìm thấy trang');
      const method = req.method;
      if (method === 'POST' && path === '/dashboard/api/login') {
        const key = req.socket.remoteAddress || 'unknown';
        const now = Date.now();
        let attempt = attempts.get(key);
        if (!attempt || attempt.start + 15 * 60_000 < now) attempt = { start: now, count: 0 };
        for (const [addr, entry] of attempts) if (entry.start + 15 * 60_000 < now) attempts.delete(addr);
        while (attempts.size > 500) attempts.delete(attempts.keys().next().value);
        if (attempt.count >= 8) throw new HttpError(429, 'Quá nhiều lần thử. Hãy thử lại sau 15 phút.');
        const payload = await jsonBody(req);
        const submitted = typeof payload.password === 'string' ? payload.password : '';
        const h = createHash('sha256').update(submitted).digest();
        if (!timingSafeEqual(h, passwordHash)) {
          attempt.count++;
          attempts.set(key, attempt);
          throw new HttpError(401, 'Mật khẩu không chính xác');
        }
        attempts.delete(key);
        cleanSessions();
        const token = randomBytes(32).toString('base64url');
        const session = { csrf: randomBytes(24).toString('base64url'), expires: now + TTL };
        sessions.set(digest(token), session);
        send(res, 200, { authenticated: true, csrfToken: session.csrf, expiresAt: session.expires }, { 'Set-Cookie': cookie(token) });
        return true;
      }
      const session = getSession(req);
      if (!session) throw new HttpError(401, 'Bạn cần đăng nhập');
      if (method === 'GET' && path === '/dashboard/api/me') {
        send(res, 200, { authenticated: true, csrfToken: session.csrf, expiresAt: session.expires });
        return true;
      }
      if (method === 'POST' || method === 'PATCH' || method === 'DELETE') {
        if (req.headers[csrfHeader] !== session.csrf || req.headers['sec-fetch-site'] === 'cross-site') {
          throw new HttpError(403, 'Yêu cầu không hợp lệ (CSRF)');
        }
      }
      if (method === 'POST' && path === '/dashboard/api/logout') {
        sessions.delete(digest(requestCookie(req)));
        send(res, 200, { ok: true }, { 'Set-Cookie': cookie('', 0) });
        return true;
      }
      if (method === 'GET' && path === '/dashboard/api/overview') {
        const serverTime=Date.now();
        const presenceTimeoutMs=180000;
        const agents=store.status().map(agent=>({...agent,connection:agent.lastSeen!==null&&serverTime-agent.lastSeen<presenceTimeoutMs?'online':'offline'}));
        send(res, 200, { agents: displayForUser(agents), overview: store.dashboardOverview(), serverTime, presenceTimeoutMs,noticeCount:store.workspace.notices().filter(n=>!n.read).length });
        return true;
      }
      if (method === 'GET' && path === '/dashboard/api/conversations') {
        const filters = parseFilters(req);
        const items = store.listConversations(filters);
        const total = store.countConversations(filters);
        send(res, 200, {items:displayForUser(items),offset:filters.offset,limit:filters.limit,total});
        return true;
      }
      if (method === 'GET' && path === '/dashboard/api/activity') {
        const params = new URL(req.url,'http://localhost').searchParams;
        const limit = Number(params.get('limit') ?? 12);
        if(!Number.isInteger(limit)||limit<1||limit>30) throw new HttpError(400,'Giới hạn hoạt động không hợp lệ');
        const items = store.recentActivity(limit).map(item=>({...item,sender:displayName(item.sender),text:displayText(item.text)}));
        send(res,200,{items});
        return true;
      }
      if (method === 'GET' && path === '/dashboard/api/trends') {
        const params = new URL(req.url,'http://localhost').searchParams;
        const days = Number(params.get('days') ?? 7);
        if (![7,14,30].includes(days)) throw new HttpError(400,'Khoảng thống kê không hợp lệ');
        send(res,200,{days,items:store.dashboardTrends(days)});
        return true;
      }
      if (method === 'GET' && path === '/dashboard/api/diagnostics') {
        const overview = store.dashboardOverview();
        send(res,200,{version:VERSION,uptimeSeconds:Math.floor(process.uptime()),node:process.version,
          time:Date.now(),database:'connected',dashboard:'enabled',pendingDelivery:overview.outboxPending});
        return true;
      }
      if (method === 'GET' && path === '/dashboard/api/export/conversations.csv') {
        const filters = parseFilters(req);
        const csv = csvExport(store,filters);
        res.writeHead(200,{...securityHeaders,'Content-Type':'text/csv; charset=utf-8',
          'Content-Disposition':'attachment; filename="muse-hub-conversations.csv"'});
        res.end(csv);
        return true;
      }
      if(path.startsWith('/dashboard/api/workspace')){
        const w=store.workspace,sub=path.slice('/dashboard/api/workspace'.length);
        if(method==='GET'&&sub===''){send(res,200,w.list());return true;}
        if(method==='POST'&&sub==='/projects'){send(res,200,w.saveProject(await jsonBody(req)));return true;}
        if(method==='POST'&&sub==='/documents'){send(res,200,w.saveDoc(await jsonBody(req)));return true;}
        if(method==='POST'&&sub==='/files'){send(res,201,w.uploadFile(await jsonBody(req,750000)));return true;}
        if(method==='POST'&&sub==='/submit'){send(res,201,w.submit(await jsonBody(req,65536)));return true;}
        if(method==='POST'&&sub==='/schedules'){send(res,201,w.schedule(await jsonBody(req,65536)));return true;}
        if(method==='POST'&&sub==='/notices/read'){send(res,200,w.markNotices());return true;}
        if(method==='GET'&&sub==='/backup'){send(res,200,w.backup(),{'Content-Disposition':'attachment; filename="muse-hub-backup.json"'});return true;}
        if(method==='POST'&&sub==='/restore'){
          const data=await jsonBody(req,13*1024*1024);send(res,200,w.restoreBackup(data.backup,data.confirmation));return true;
        }
        const match=sub.match(/^\/(projects|documents|files|approvals|schedules|trash|conversations)\/([0-9a-fA-F-]{36})(?:\/(download|decide|toggle|restore|purge|project))?$/);
        if(match){
          const [,kind,id,action]=match;
          if(method==='GET'&&kind==='projects'&&!action){send(res,200,{items:w.projectRows(id)});return true;}
          if(method==='GET'&&kind==='documents'&&!action){send(res,200,w.get('workspace_docs',id,'tài liệu'));return true;}
          if(method==='DELETE'&&kind==='documents'&&!action){send(res,200,w.deleteDoc(id));return true;}
          if(method==='DELETE'&&kind==='files'&&!action){send(res,200,w.deleteFile(id));return true;}
          if(method==='GET'&&kind==='files'&&action==='download'){
            const f=w.file(id);res.writeHead(200,{...securityHeaders,'Content-Type':'application/octet-stream','Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(f.name)});res.end(Buffer.from(f.data,'base64'));return true;
          }
          if(method==='POST'&&kind==='approvals'&&action==='decide'){const b=await jsonBody(req);send(res,200,w.decide(id,b.approved));return true;}
          if(method==='POST'&&kind==='schedules'&&action==='toggle'){const b=await jsonBody(req);send(res,200,w.scheduleAction(id,b.enabled));return true;}
          if(method==='DELETE'&&kind==='schedules'&&!action){send(res,200,w.removeSchedule(id));return true;}
          if(method==='POST'&&kind==='trash'&&action==='restore'){send(res,200,w.restoreTrash(id));return true;}
          if(method==='POST'&&kind==='trash'&&action==='purge'){const b=await jsonBody(req);send(res,200,w.purgeTrash(id,b.confirmation));return true;}
          if(method==='PATCH'&&kind==='conversations'&&action==='project'){const b=await jsonBody(req);send(res,200,w.assignProject(id,b.projectId??null));return true;}
        }
        throw new HttpError(404,'Không tìm thấy công cụ Workspace');
      }
      if (method === 'GET' && path === '/dashboard/api/conversations/delete-preview') {
        send(res, 200, store.previewDeleteAll()); return true;
      }
      if (method === 'POST' && path === '/dashboard/api/conversations/bulk-delete') {
        const payload=await jsonBody(req);
        send(res, 200, store.deleteConversations(payload)); return true;
      }
      const match = path.match(/^\/dashboard\/api\/conversations\/([0-9a-fA-F-]{36})(?:\/(reply|cancel|meta))?$/);
      if (match) {
        const [, id, action] = match;
        if (method === 'GET' && !action) {
          send(res, 200, publicConversation(store, id)); return true;
        }
        if (method === 'DELETE' && !action) {
          send(res, 200, store.deleteConversation(id)); return true;
        }
        if (method === 'PATCH' && action === 'meta') {
          const payload = await jsonBody(req);
          send(res, 200, store.updateConversationMeta(id, payload));
          return true;
        }
        if (method === 'POST' && action === 'reply') {
          const data = await jsonBody(req);
          send(res, 200, store.reply(id, { target: data.target, text: data.text }));
          return true;
        }
        if (method === 'POST' && action === 'cancel') {
          send(res, 200, store.cancel(id)); return true;
        }
        throw new HttpError(405, 'Phương thức không hỗ trợ');
      }
      if (method === 'POST' && path === '/dashboard/api/conversations') {
        const data = await jsonBody(req);
        send(res, 201, store.create({ target: data.target, text: data.text, title: data.title, priority: data.priority }));
        return true;
      }
      throw new HttpError(404, 'Không tìm thấy đường dẫn dashboard');
    } catch (error) {
      if (!res.headersSent) fail(res, error);
      return true;
    }
  };
}
