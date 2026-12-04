import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Store } from '../src/store.mjs';
import { createApi } from '../src/api.mjs';

const keys = {owner:'owner-test-token','muse-01':'manager-test-token','muse-02':'developer-test-token','muse-03':'reviewer-test-token'};
const PASSWORD='dashboard-pro-test-password-with-length';
async function fixture(t){
  const store=new Store(':memory:');
  const server=createApi(store,keys,{dashboardPassword:PASSWORD});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{
    await new Promise(resolve=>server.close(resolve));
    store.close();
  });
  const root='http://127.0.0.1:'+server.address().port;
  const req=(path,{method='GET',cookie,csrf,data}={})=>fetch(root+path,{method,
    headers:{...(cookie?{Cookie:cookie}:{}),...(csrf?{'X-CSRF-Token':csrf}:{}),
      ...(data!==undefined?{'Content-Type':'application/json'}:{})},
    ...(data===undefined?{}:{body:JSON.stringify(data)})});
  const login=await req('/dashboard/api/login',{method:'POST',data:{password:PASSWORD}});
  assert.equal(login.status,200);
  const session=await login.json();
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const call=(path,{method='GET',data}={})=>req(path,{method,cookie,csrf:session.csrfToken,data});
  return {store,req,call};
}
function finish(store,agent,text){
  const {task}=store.claim(agent);
  assert.ok(task);
  store.complete(agent,task.id,{leaseToken:task.leaseToken,text});
  return task;
}
test('Pro dashboard: overview totals, message activity and UTC daily trend use real DB',async t=>{
  const f=await fixture(t);
  const c=f.store.create({target:'all',text:'Thử nghiệm tiến độ'});
  finish(f.store,'muse-01','Kế hoạch đã sẵn sàng');
  finish(f.store,'muse-02','Đã viết code');
  const overview=await f.call('/dashboard/api/overview');
  assert.equal(overview.status,200);
  const data=await overview.json();
  assert.equal(data.overview.tasks.pending,1);
  assert.equal(data.overview.tasks.completed,2);
  assert.equal(data.overview.conversations,1);
  assert.equal(data.overview.last24h,3);
  assert.equal(data.overview.outboxPending,2);
  assert.ok(data.overview.oldestPendingAt>0);
  const activity=await f.call('/dashboard/api/activity?limit=10');
  const recent=(await activity.json()).items;
  assert.ok(recent.some(m=>m.sender==='AI Lập Trình'&&m.text.includes('viết code')));
  assert.ok(recent.some(m=>m.conversationId===c.conversationId));
  assert.ok(recent.every(m=>!m.leaseToken&&!m.apiKey));
  const trend=await f.call('/dashboard/api/trends?days=7');
  const trendData=(await trend.json()).items;
  assert.equal(trendData.length,7);
  assert.equal(trendData.at(-1).count,3);
  assert.equal((await f.call('/dashboard/api/trends?days=365')).status,400);
  assert.equal((await f.call('/dashboard/api/activity?limit=1000')).status,400);
});

test('Pro dashboard: search, agent, status, pagination and history scope can be combined',async t=>{
  const f=await fixture(t);
  const first=f.store.create({target:'AI Lập Trình',text:'Kiểm tra UTF-8 and uniqueLabel'});
  const second=f.store.create({target:'AI Quản Lý',text:'Báo cáo tiến độ'});
  const third=f.store.create({target:'AI Kiểm Duyệt',text:'Kiểm tra lỗi sản phẩm'});
  finish(f.store,'muse-02','Báo cáo uniqueLabel trả lời thành công');
  f.store.cancel(third.conversationId);
  const qs=new URLSearchParams({search:'uniqueLabel',agent:'AI Lập Trình',status:'completed'});
  const result=await f.call('/dashboard/api/conversations?'+qs);
  assert.equal(result.status,200);
  const body=await result.json();
  assert.equal(body.total,1);
  assert.equal(body.items.length,1);
  assert.equal(body.items[0].id,first.conversationId);
  assert.equal(body.items[0].agents,'AI Lập Trình');
  assert.equal(body.items[0].status,'completed');
  const ownerOnly=await (await f.call('/dashboard/api/conversations?agent=AI%20Qu%E1%BA%A3n%20L%C3%BD')).json();
  assert.deepEqual(ownerOnly.items.map(x=>x.id),[second.conversationId]);
  const history=await(await f.call('/dashboard/api/conversations?scope=history')).json();
  assert.equal(history.total,2);
  assert.deepEqual(new Set(history.items.map(x=>x.status)),new Set(['completed','cancelled']));
  const page=await(await f.call('/dashboard/api/conversations?limit=1&offset=1')).json();
  assert.equal(page.items.length,1);
  assert.equal(page.total,3);
  assert.equal((await f.call('/dashboard/api/conversations?status=invalid')).status,400);
  assert.equal((await f.call('/dashboard/api/conversations?scope=wrong')).status,400);
  assert.equal((await f.call('/dashboard/api/conversations?agent=other')).status,400);
  assert.equal((await f.call('/dashboard/api/conversations?search='+'x'.repeat(121))).status,400);
});

test('Pro dashboard: CSV export requires authentication and neutralizes spreadsheet formulas',async t=>{
  const f=await fixture(t);
  f.store.create({text:'=HYPERLINK("https://bad.example","Click")'});
  assert.equal((await f.req('/dashboard/api/export/conversations.csv')).status,401);
  const response=await f.call('/dashboard/api/export/conversations.csv');
  assert.equal(response.status,200);
  assert.match(response.headers.get('content-type'),/text\/csv/);
  assert.match(response.headers.get('content-disposition'),/attachment/);
  assert.equal(response.headers.get('cache-control'),'no-store');
  const bytes=new Uint8Array(await response.arrayBuffer());
  assert.deepEqual([...bytes.slice(0,3)],[239,187,191]);
  const csv=new TextDecoder().decode(bytes);
  assert.match(csv,/"'=HYPERLINK\(""https:\/\/bad.example"",""Click""\)"/);
  assert.ok(csv.includes('Yêu cầu'));
  assert.ok(csv.includes('AI Quản Lý'));
  assert.equal((await f.call('/dashboard/api/export/conversations.csv?status=unknown')).status,400);
});

test('Pro dashboard: system diagnostics never disclose secrets or keys',async t=>{
  const f=await fixture(t);
  const response=await f.call('/dashboard/api/diagnostics');
  assert.equal(response.status,200);
  const data=await response.json();
  assert.equal(data.version,JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).version);
  assert.match(data.node,/^v\d+/);
  assert.equal(data.database,'connected');
  assert.equal(data.dashboard,'enabled');
  assert.ok(data.uptimeSeconds>=0);
  const str=JSON.stringify(data);
  assert.doesNotMatch(str,/dashboard-pro-test-password|owner-test-token|manager-test-token/);
  assert.equal((await f.req('/dashboard/api/diagnostics')).status,401);
});

test('Pro dashboard: all browser DOM references exist, no remote/CDN scripts',()=>{
  const js=readFileSync(new URL('../public/dashboard/app.js',import.meta.url),'utf8');
  const html=readFileSync(new URL('../public/dashboard/index.html',import.meta.url),'utf8');
  const ids=new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(item=>item[1]));
  const refs=new Set([...js.matchAll(/\$\('([^']+)'\)/g)].map(item=>item[1]));
  assert.deepEqual([...refs].filter(id=>!ids.has(id)),[]);
  assert.ok(refs.size>30);
  assert.ok(html.includes('data-page="analytics"'));
  assert.ok(html.includes('data-page="activity"'));
  assert.ok(html.includes('data-page="system"'));
  assert.ok(!/<script[^>]*src="https?:\/\//.test(html));
  assert.ok(!/<link[^>]*href="https?:\/\//.test(html));
});
