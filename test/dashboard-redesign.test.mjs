import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/store.mjs';
import { createApi } from '../src/api.mjs';

const KEYS={owner:'redesign-owner-test','muse-01':'redesign-manager-test','muse-02':'redesign-dev-test','muse-03':'redesign-review-test'};
const PASS='my-secure-dashboard-redesign-test-password';

async function server(t) {
  const store=new Store();
  const http=createApi(store,KEYS,{dashboardPassword:PASS});
  await new Promise(resolve=>http.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await new Promise(resolve=>http.close(resolve));store.close();});
  const base='http://127.0.0.1:'+http.address().port;
  const call=(path,{method='GET',cookie,csrf,data}={})=>fetch(base+path,{
    method,headers:{...(cookie?{Cookie:cookie}:{}),...(csrf?{'X-CSRF-Token':csrf}:{}),
      ...(data===undefined?{}:{'Content-Type':'application/json'})},
    ...(data===undefined?{}:{body:JSON.stringify(data)})
  });
  const login=await call('/dashboard/api/login',{method:'POST',data:{password:PASS}});
  assert.equal(login.status,200);
  const session=await login.json(),cookie=login.headers.get('set-cookie').split(';')[0];
  return {store,call,owner:(path,opts={})=>call(path,{...opts,cookie,csrf:session.csrfToken}),cookie,csrf:session.csrfToken};
}

test('v1.3.0 SQLite metadata is additive, durable, and does not disturb old Muse IDs or queues',()=>{
  const dir=mkdtempSync(join(tmpdir(),'muse-hub-meta-test-')),path=join(dir,'hub.sqlite');
  try{
    let store=new Store(path);
    const {conversationId}=store.create({target:'AI Lập Trình',text:'Write API',title:'API Quality',priority:'high'});
    assert.deepEqual(store.getConversationMeta(conversationId),{title:'API Quality',note:'',pinned:false,priority:'high',updated:store.getConversationMeta(conversationId).updated});
    const patched=store.updateConversationMeta(conversationId,{note:'Never expose secrets',pinned:true,priority:'low',title:'New title'});
    assert.equal(patched.note,'Never expose secrets');
    assert.equal(patched.priority,'low');
    assert.equal(patched.pinned,true);
    const before=store.conversation(conversationId);
    assert.equal(before.tasks[0].agent,'muse-02');
    store.close();
    store=new Store(path);
    const after=store.getConversationMeta(conversationId);
    assert.equal(after.title,'New title');
    assert.equal(after.note,'Never expose secrets');
    assert.equal(after.pinned,true);
    const {task}=store.claim('muse-02');
    assert.equal(task.conversationId,conversationId);
    assert.equal(task.text,'Write API');
    store.complete('muse-02',task.id,{leaseToken:task.leaseToken,text:'Done'});
    assert.equal(store.conversation(conversationId).state,'finished');
    store.close();
  }finally{rmSync(dir,{force:true,recursive:true});}
});

test('v1.3.0 metadata validation blocks invalid fields and keeps data unchanged',()=>{
  const store=new Store();
  try{
    const {conversationId:id}=store.create({text:'Test'});
    assert.throws(()=>store.updateConversationMeta(id,{pinned:'yes'}),/ghim/);
    assert.throws(()=>store.updateConversationMeta(id,{priority:'urgent'}),/ưu tiên/);
    assert.throws(()=>store.updateConversationMeta(id,{note:'a'.repeat(3001)}),/3000/);
    assert.throws(()=>store.updateConversationMeta(id,{title:'x'.repeat(101)}),/100/);
    assert.throws(()=>store.updateConversationMeta(id,{unknown:123}),/Trường cập nhật/);
    assert.throws(()=>store.create({text:'test',priority:'urgent'}),/ưu tiên/);
    assert.deepEqual(store.getConversationMeta(id).priority,'normal');
    assert.equal(store.listConversations().length,1);
    assert.equal(store.getConversationMeta(id).pinned,false);
    assert.throws(()=>store.getConversationMeta('missing'),e=>e.status===404);
  }finally{store.close();}
});

test('v1.3.0 filtering, sorting, pinned, priority and private notes work with same SQLite',()=>{
  const store=new Store();
  try{
    const a=store.create({target:'AI Quản Lý',text:'First design',title:'Plan alpha',priority:'low'});
    const b=store.create({target:'AI Lập Trình',text:'Build beta',title:'Backend beta',priority:'high'});
    const c=store.create({target:'AI Kiểm Duyệt',text:'Review gamma'});
    store.updateConversationMeta(a.conversationId,{note:'Special-search-token',pinned:true});
    store.updateConversationMeta(b.conversationId,{pinned:true});
    const recent=store.listConversations();
    assert.deepEqual(recent.map(r=>r.id),[b.conversationId,a.conversationId,c.conversationId]);
    assert.equal(recent[0].priority,'high');
    assert.equal(recent[1].pinned,1);
    assert.deepEqual(store.listConversations({sort:'oldest'}).map(r=>r.id),[a.conversationId,b.conversationId,c.conversationId]);
    assert.deepEqual(store.listConversations({sort:'priority'}).map(r=>r.id),[b.conversationId,a.conversationId,c.conversationId]);
    assert.deepEqual(store.listConversations({pinned:'true'}).map(r=>r.id),[b.conversationId,a.conversationId]);
    assert.deepEqual(store.listConversations({priority:'high'}).map(r=>r.id),[b.conversationId]);
    assert.deepEqual(store.listConversations({search:'Special-search-token'}).map(r=>r.id),[a.conversationId]);
    assert.deepEqual(store.listConversations({search:'backend beta'}).map(r=>r.id),[b.conversationId]);
    assert.equal(store.countConversations({priority:'high'}),1);
    assert.throws(()=>store.listConversations({sort:'SELECT *'}),/sắp xếp/);
    assert.throws(()=>store.listConversations({pinned:'on'}),/ghim/);
  }finally{store.close();}
});

test('v1.3.0 dashboard metadata PATCH is protected by session and CSRF',async t=>{
  const f=await server(t);
  const created=await f.owner('/dashboard/api/conversations',{method:'POST',data:{target:'AI Lập Trình',text:'Develop new dashboard',title:'Dashboard new',priority:'high'}});
  assert.equal(created.status,201);
  const {conversationId:id}=await created.json();
  assert.equal((await f.call('/dashboard/api/conversations/'+id+'/meta',{method:'PATCH',data:{pinned:true}})).status,401);
  assert.equal((await f.call('/dashboard/api/conversations/'+id+'/meta',{method:'PATCH',cookie:f.cookie,data:{pinned:true}})).status,403);
  const patch=await f.owner('/dashboard/api/conversations/'+id+'/meta',{method:'PATCH',data:{pinned:true,note:'Review by team',priority:'low'}});
  assert.equal(patch.status,200);
  assert.equal((await patch.json()).pinned,true);
  const detail=await (await f.owner('/dashboard/api/conversations/'+id)).json();
  assert.equal(detail.meta.title,'Dashboard new');
  assert.equal(detail.meta.note,'Review by team');
  assert.equal(detail.tasks[0].agent,'AI Lập Trình');
  assert.equal(f.store.conversation(id).tasks[0].agent,'muse-02');
  assert.equal((await f.owner('/dashboard/api/conversations?priority=low&pinned=true')).status,200);
  const result=await (await f.owner('/dashboard/api/conversations?priority=low&pinned=true')).json();
  assert.equal(result.total,1);
  assert.equal(result.items[0].id,id);
  assert.equal(result.items[0].pinned,1);
  assert.equal((await f.owner('/dashboard/api/conversations?sort=malicious')).status,400);
  const csv=await f.owner('/dashboard/api/export/conversations.csv?priority=low');
  assert.equal(csv.status,200);
  const text=await csv.text();
  assert.match(text,/Dashboard new/);
  assert.match(text,/Thấp|low/);
  const unsafe=await f.owner('/dashboard/api/conversations/'+id+'/meta',{method:'PATCH',data:{bogus:'secret'}});
  assert.equal(unsafe.status,400);
  assert.equal((await f.call('/v1/owner/status',{cookie:f.cookie})).status,401);
});

test('v1.3.0 visual product structure has all mapped DOM elements and local-only assets',()=>{
  const html=readFileSync(new URL('../public/dashboard/index.html',import.meta.url),'utf8');
  const css=readFileSync(new URL('../public/dashboard/app.css',import.meta.url),'utf8');
  const js=readFileSync(new URL('../public/dashboard/app.js',import.meta.url),'utf8');
  const ids=new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]));
  const refs=new Set([...js.matchAll(/\$\('([^']+)'\)/g)].map(x=>x[1]));
  assert.deepEqual([...refs].filter(id=>!ids.has(id)),[]);
  assert.ok(ids.size>=100);
  for(const page of ['overview','tasks','history','agents','activity','analytics','system'])
    assert.ok(html.includes('id="'+page+'Page"'));
  for(const key of ['kanbanBoard','detailNoteInput','detailPriorityInput','pinButton','taskSearch','analyticsChart','loginForm','systemCards'])
    assert.ok(ids.has(key));
  assert.ok(css.includes(':focus-visible'));
  assert.ok(css.includes('prefers-reduced-motion'));
  assert.ok(css.includes('data-theme="dark"'));
  assert.ok(!/<script[^>]*src=["']https?:\/\//.test(html));
  assert.ok(!/<link[^>]*href=["']https?:\/\//.test(html));
  assert.ok(!js.includes('innerHTML'));
  assert.ok(!/onclick\s*=/.test(html));
});
