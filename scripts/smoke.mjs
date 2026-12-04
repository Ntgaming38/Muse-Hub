import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const secret = () => randomBytes(32).toString('hex');
const tmp = mkdtempSync(join(tmpdir(), 'muse-hub-live-smoke-'));
const keys = {
  owner: secret(),
  manager: secret(),
  developer: secret(),
  reviewer: secret(),
};
const password = secret();
let child;
let output = '';

async function availablePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

async function shutdown() {
  const current = child;
  child = undefined;
  if (!current || current.exitCode !== null || current.signalCode !== null) return;
  let exited = false;
  const done = new Promise(resolve => current.once('exit', () => { exited = true; resolve(); }));
  current.kill('SIGTERM');
  await Promise.race([done, sleep(2500)]);
  if (!exited) {
    current.kill('SIGKILL');
    await done;
  }
}

async function main() {
  const port = await availablePort();
  const origin = 'http://127.0.0.1:' + port;
  const call = (path, {method = 'GET', cookie, csrf, token, data} = {}) => fetch(origin + path, {
    method,
    headers: {
      ...(cookie ? {Cookie: cookie} : {}),
      ...(csrf ? {'X-CSRF-Token': csrf} : {}),
      ...(token ? {Authorization: 'Bearer ' + token} : {}),
      ...(data === undefined ? {} : {'Content-Type': 'application/json'}),
    },
    ...(data === undefined ? {} : {body: JSON.stringify(data)}),
  });
  async function launch() {
    output = '';
    child = spawn(process.execPath, ['src/index.mjs', '--bridge-only'], {
      cwd: new URL('../', import.meta.url),
      env: {
        ...process.env,
        HOST: '127.0.0.1',
        SERVER_PORT: String(port),
        PORT: '9929',
        NODE_ENV: 'test',
        DB_PATH: join(tmp, 'hub.sqlite'),
        OWNER_API_KEY: keys.owner,
        AI_QUAN_LY_KEY: keys.manager,
        AI_LAP_TRINH_KEY: keys.developer,
        AI_KIEM_DUYET_KEY: keys.reviewer,
        DASHBOARD_PASSWORD: password,
        DISCORD_TOKEN: '',
        DISCORD_01_TOKEN: '',
        DISCORD_02_TOKEN: '',
        DISCORD_03_TOKEN: '',
      },
      stdio: ['ignore','pipe','pipe'],
    });
    child.stdout.on('data', data => { output = (output + data.toString()).slice(-2000); });
    child.stderr.on('data', data => { output = (output + data.toString()).slice(-2000); });
    for (let attempt = 0; attempt < 100; attempt++) {
      if (child.exitCode !== null) throw Error('Hub exited during startup: ' + output);
      try {
        const reply = await call('/health');
        if (reply.status === 200 && (await reply.json()).ok === true) return;
      } catch {}
      await sleep(50);
    }
    throw Error('Hub failed to serve health in time: ' + output);
  }
  async function login() {
    const response = await call('/dashboard/api/login', {method:'POST',data:{password}});
    assert.equal(response.status, 200, 'Dashboard login must work');
    const data = await response.json();
    assert.ok(data.csrfToken);
    const cookie = response.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie?.startsWith('muse_hub_session='));
    return {cookie,csrf:data.csrfToken};
  }
  await launch();
  try {
    const health = await call('/health');
    assert.equal(health.status, 200);
    assert.equal((await health.json()).ok, true);
    const staticPage = await call('/dashboard');
    assert.equal(staticPage.status, 200);
    assert.match(await staticPage.text(),/Muse AI Hub/);
    assert.equal((await call('/dashboard/api/overview')).status, 401);
    assert.equal((await call('/dashboard/api/login', {method:'POST',data:{password:'incorrect'}})).status, 401);
    const {cookie,csrf} = await login();
    const created = await call('/dashboard/api/conversations', {
      method:'POST',cookie,csrf,data:{target:'AI Lập Trình',text:'Kiểm tra tích hợp end-to-end'}
    });
    assert.equal(created.status,201);
    const {conversationId} = await created.json();
    assert.ok(conversationId);
    const overview = await (await call('/dashboard/api/overview', {cookie})).json();
    assert.equal(overview.overview.tasks.pending,1);
    const peek = await call('/v1/agent/peek',{token:keys.developer});
    assert.equal(peek.status,200);
    assert.deepEqual(await peek.json(),{pending:1,ready:true});
    const claim = await call('/v1/agent/claim',{method:'POST',token:keys.developer,data:{}});
    assert.equal(claim.status,200);
    const {task} = await claim.json();
    assert.equal(task.agent,'muse-02');
    const completed = await call('/v1/agent/tasks/'+task.id+'/complete',{
      method:'POST',token:keys.developer,data:{leaseToken:task.leaseToken,text:'Kết quả thử nghiệm thành công',followups:[]}
    });
    assert.equal(completed.status,200);
    const details = await (await call('/dashboard/api/conversations/'+conversationId,{cookie})).json();
    assert.equal(details.state,'finished');
    assert.equal(details.tasks[0].agent,'AI Lập Trình');
    assert.ok(details.messages.some(item=>item.sender==='AI Lập Trình'&&item.text==='Kết quả thử nghiệm thành công'));
    await shutdown();

    // Confirm that actual SQLite data survives a process restart.
    await launch();
    assert.equal((await call('/dashboard/api/me',{cookie})).status,401,'Sessions must not survive a restart');
    const second = await login();
    const history = await (await call('/dashboard/api/conversations?limit=30&offset=0',{cookie:second.cookie})).json();
    assert.ok(history.items.some(item=>item.id===conversationId&&item.status==='completed'),'Task result persists in SQLite');
    const logout = await call('/dashboard/api/logout',{method:'POST',cookie:second.cookie,csrf:second.csrf,data:{}});
    assert.equal(logout.status,200);
    assert.equal((await call('/dashboard/api/me',{cookie:second.cookie})).status,401);
    console.log('LIVE HTTP SMOKE OK: health, dashboard login, CSRF session, task create, Muse peek/claim/complete, SQLite restart, logout');
  } finally {
    await shutdown();
  }
}

try {
  await main();
} finally {
  await shutdown();
  rmSync(tmp,{recursive:true,force:true});
}
