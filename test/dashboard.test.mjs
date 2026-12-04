import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.mjs';
import { createApi } from '../src/api.mjs';

const keys = {owner:'owner-key-test','muse-01':'manager-key-test','muse-02':'developer-key-test','muse-03':'reviewer-key-test'};
const PASSWORD = 'a-long-dashboard-password-for-tests';
async function fixture(t, options = {}) {
  const store = new Store();
  const server = createApi(store, keys, {dashboardPassword:PASSWORD, ...options});
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(async() => {
    await new Promise(resolve => server.close(resolve));
    store.close();
  });
  const root = 'http://127.0.0.1:' + server.address().port;
  const request = (path, {method='GET',cookie,csrf,data,authorization}={}) => fetch(root+path, {
    method,headers:{
      ...(cookie?{Cookie:cookie}:{}),
      ...(csrf?{'X-CSRF-Token':csrf}:{}),
      ...(data===undefined?{}:{'Content-Type':'application/json'}),
      ...(authorization?{Authorization:authorization}:{}),
    },...(data===undefined?{}:{body:JSON.stringify(data)}),
  });
  return {store,request};
}
async function session(f, password=PASSWORD) {
  const response=await f.request('/dashboard/api/login',{method:'POST',data:{password}});
  if (!response.ok) return {response};
  const data=await response.json();
  return {response,cookie:response.headers.get('set-cookie').split(';')[0],csrf:data.csrfToken};
}

test('dashboard assets are served and need a password before API access',async t=>{
  const f=await fixture(t);
  for(const [path,type] of [['/dashboard','text/html'],['/dashboard/app.js','text/javascript'],['/dashboard/app.css','text/css']]){
    const r=await f.request(path);
    assert.equal(r.status,200);
    assert.ok(r.headers.get('content-type').includes(type));
    assert.equal(r.headers.get('cache-control'),'no-store');
    assert.equal(r.headers.get('x-content-type-options'),'nosniff');
    assert.ok((await r.text()).length>100);
  }
  assert.equal((await f.request('/dashboard/api/me')).status,401);
  assert.equal((await f.request('/dashboard/api/overview')).status,401);
  assert.equal((await f.request('/dashboard/api/conversations')).status,401);
  assert.equal((await f.request('/dashboard/api/conversations',{method:'POST',data:{text:'unauthorized'}})).status,401);
  assert.equal((await f.request('/health')).status,200);
  assert.equal((await f.request('/v1/owner/status')).status,401);
});

test('dashboard password is independent of owner key and uses session cookie plus CSRF',async t=>{
  const f=await fixture(t,{dashboardSecureCookie:true});
  assert.equal((await session(f,keys.owner)).response.status,401);
  const {response,cookie,csrf}=await session(f);
  assert.equal(response.status,200);
  assert.match(response.headers.get('set-cookie'),/HttpOnly/);
  assert.match(response.headers.get('set-cookie'),/SameSite=Strict/);
  assert.match(response.headers.get('set-cookie'),/Secure/);
  assert.match(response.headers.get('set-cookie'),/Path=\/dashboard/);
  assert.ok(cookie);
  assert.ok(csrf);
  assert.equal((await f.request('/dashboard/api/me',{cookie})).status,200);
  assert.equal((await f.request('/dashboard/api/conversations',{cookie,method:'POST',data:{text:'without csrf'}})).status,403);
  assert.equal((await f.request('/dashboard/api/conversations',{cookie,csrf:'incorrect',method:'POST',data:{text:'bad csrf'}})).status,403);
  assert.equal((await f.request('/dashboard/api/conversations',{cookie,csrf,method:'POST',data:{target:'AI Quản Lý',text:'Hello from dashboard'}})).status,201);
  assert.equal((await f.request('/v1/owner/status',{cookie})).status,401);
  assert.equal((await f.request('/dashboard/api/logout',{cookie,csrf,method:'POST',data:{}})).status,200);
  assert.equal((await f.request('/dashboard/api/me',{cookie})).status,401);
});

test('dashboard can create, list, inspect, continue and cancel conversations without changing raw API',async t=>{
  const f=await fixture(t);
  const {cookie,csrf}=await session(f);
  const created=await f.request('/dashboard/api/conversations',{method:'POST',cookie,csrf,data:{target:'AI Lập Trình',text:'Kiểm tra Muse-02'}}); 
  assert.equal(created.status,201);
  const {conversationId}=await created.json();
  const overview=await (await f.request('/dashboard/api/overview',{cookie})).json();
  assert.equal(overview.overview.conversations,1);
  assert.equal(overview.overview.tasks.pending,1);
  assert.ok(overview.agents.some(a=>a.name==='AI Lập Trình'&&a.agent==='AI Lập Trình'));
  const list=await (await f.request('/dashboard/api/conversations?limit=30&offset=0',{cookie})).json();
  assert.equal(list.items.length,1);
  assert.equal(list.items[0].id,conversationId);
  assert.match(list.items[0].preview,/AI Lập Trình/);
  assert.doesNotMatch(list.items[0].preview,/Muse-02/i);
  const detail=await (await f.request('/dashboard/api/conversations/'+conversationId,{cookie})).json();
  assert.equal(detail.tasks[0].agent,'AI Lập Trình');
  assert.equal(detail.messages[0].sender,'Chủ sở hữu');
  assert.equal(f.store.conversation(conversationId).tasks[0].agent,'muse-02');
  const more=await f.request('/dashboard/api/conversations/'+conversationId+'/reply',{
    cookie,csrf,method:'POST',data:{target:'AI Kiểm Duyệt',text:'Kiểm duyệt'}
  });
  assert.equal(more.status,200);
  assert.equal(f.store.conversation(conversationId).tasks.length,2);
  const cancelled=await f.request('/dashboard/api/conversations/'+conversationId+'/cancel',{cookie,csrf,method:'POST',data:{}});
  assert.equal(cancelled.status,200);
  assert.equal(f.store.conversation(conversationId).state,'cancelled');
  assert.equal((await f.request('/dashboard/api/conversations?limit=101',{cookie})).status,400);
  assert.equal((await f.request('/dashboard/api/conversations?offset=-1',{cookie})).status,400);
  assert.equal((await f.request('/dashboard/api/conversations/nonexistent',{cookie})).status,404);
});

test('dashboard disabled leaves Bridge working but no login or static site',async t=>{
  const store=new Store();
  const server=createApi(store,keys);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));store.close();});
  const base='http://127.0.0.1:'+server.address().port;
  assert.equal((await fetch(base+'/health')).status,200);
  assert.equal((await fetch(base+'/dashboard')).status,503);
  assert.equal((await fetch(base+'/dashboard/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:PASSWORD})})).status,503);
});

test('login rate-limit rejects repeated incorrect passwords without revealing credentials',async t=>{
  const f=await fixture(t);
  for(let i=0;i<8;i++){
    const r=await f.request('/dashboard/api/login',{method:'POST',data:{password:'wrong'}});
    assert.equal(r.status,401);
    assert.doesNotMatch(await r.text(),/owner-key|dashboard-password-for-tests/);
  }
  const limited=await f.request('/dashboard/api/login',{method:'POST',data:{password:'wrong'}});
  assert.equal(limited.status,429);
});
