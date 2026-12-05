import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.mjs';
import { createApi } from '../src/api.mjs';

function add(store,text,closed=true,sourceId=null){
  const {conversationId:id}=store.create({text,sourceId});
  if(closed)store.cancel(id);
  return id;
}
test('bulk selected deletes exactly the requested unique finished conversations',()=>{
  const store=new Store();
  try{
    const a=add(store,'A'),b=add(store,'B'),c=add(store,'C',false);
    store.updateConversationMeta(a,{title:'Private title',note:'Private note'});
    assert.deepEqual(store.deleteConversations({mode:'selected',ids:[a,b,a]}),{deletedCount:2});
    assert.deepEqual(store.listConversations().map(r=>r.id),[c]);
    for(const table of ['tasks','messages','conversation_meta','discord_feedback'])
      assert.equal(store.one('SELECT COUNT(*) AS n FROM '+table+' WHERE conversation_id=? OR conversation_id=?',a,b).n,0);
    assert.deepEqual(store.q('PRAGMA foreign_key_check'),[]);
  }finally{store.close();}
});
test('selected deletion is all-or-nothing on active, missing, malformed or oversized selections',()=>{
  const store=new Store();
  try{
    const a=add(store,'A'),b=add(store,'B',false),missing='00000000-0000-0000-0000-000000000000';
    assert.throws(()=>store.deleteConversations({mode:'selected',ids:[a,b]}),e=>e.status===409);
    assert.throws(()=>store.deleteConversations({mode:'selected',ids:[a,missing]}),e=>e.status===404);
    for(const ids of [[],['invalid'],Array(301).fill(a)])
      assert.throws(()=>store.deleteConversations({mode:'selected',ids}),e=>e.status===400);
    assert.equal(store.countConversations(),2);
    assert.equal(store.conversation(a).state,'cancelled');
  }finally{store.close();}
});
test('delete all requires exact confirmation and a fresh snapshot, blocks active work, keeps heartbeat and replay protection',()=>{
  const store=new Store();
  try{
    const source='123456789012345678',a=add(store,'Original',true,source);
    store.trackDiscord(a,source);
    const b=add(store,'Active',false);
    store.peek('muse-01');
    const p=store.previewDeleteAll();
    assert.equal(p.total,2);assert.equal(p.active,1);assert.equal(p.deletable,1);
    assert.throws(()=>store.deleteConversations({mode:'all',snapshot:p.snapshot,confirmation:'XÓA TẤT CẢ'}),e=>e.status===409);
    assert.equal(store.countConversations(),2);
    store.cancel(b);
    const q=store.previewDeleteAll();
    assert.throws(()=>store.deleteConversations({mode:'all',snapshot:p.snapshot,confirmation:'XÓA TẤT CẢ'}),e=>e.status===409);
    assert.throws(()=>store.deleteConversations({mode:'all',snapshot:q.snapshot,confirmation:'yes'}),e=>e.status===400);
    add(store,'New conversation');
    assert.throws(()=>store.deleteConversations({mode:'all',snapshot:q.snapshot,confirmation:'XÓA TẤT CẢ'}),e=>e.status===409);
    assert.equal(store.countConversations(),3);
    const fresh=store.previewDeleteAll();
    assert.deepEqual(store.deleteConversations({mode:'all',snapshot:fresh.snapshot,confirmation:'XÓA TẤT CẢ'}),{deletedCount:3});
    for(const table of ['conversations','tasks','messages','conversation_meta','discord_feedback'])
      assert.equal(store.one('SELECT COUNT(*) AS n FROM '+table).n,0);
    assert.equal(store.create({text:'Replay',sourceId:source}).deleted,true);
    assert.ok(store.status().find(a=>a.agent==='muse-01').lastSeen);
    assert.deepEqual(store.q('PRAGMA foreign_key_check'),[]);
  }finally{store.close();}
});
test('bulk delete API is authenticated, protected against CSRF and counts all rows independent of filters',async t=>{
  const store=new Store();
  const server=createApi(store,{owner:'bulk-owner','muse-01':'bulk-manager','muse-02':'bulk-dev','muse-03':'bulk-review'},{dashboardPassword:'bulk-delete-password-test'});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));store.close();});
  const base='http://127.0.0.1:'+server.address().port+'/dashboard/api';
  const call=(path,{method='GET',headers={},data}={})=>fetch(base+path,{method,headers:{...headers,...(data===undefined?{}:{'Content-Type':'application/json'})},...(data===undefined?{}:{body:JSON.stringify(data)})});
  const login=await call('/login',{method:'POST',data:{password:'bulk-delete-password-test'}});
  assert.equal(login.status,200);
  const cookie=login.headers.get('set-cookie').split(';')[0],session=await login.json();
  const auth={Cookie:cookie,'X-CSRF-Token':session.csrfToken};
  const a=add(store,'First'),b=add(store,'Second');
  const path='/conversations/bulk-delete',data={mode:'selected',ids:[a]};
  assert.equal((await call('/conversations/delete-preview')).status,401);
  assert.equal((await call(path,{method:'POST',data})).status,401);
  assert.equal((await call(path,{method:'POST',headers:{Cookie:cookie},data})).status,403);
  assert.equal((await call(path,{method:'POST',headers:{...auth,'Sec-Fetch-Site':'cross-site'},data})).status,403);
  const selected=await call(path,{method:'POST',headers:auth,data});
  assert.equal(selected.status,200);assert.deepEqual(await selected.json(),{deletedCount:1});
  assert.equal(store.conversation(b).state,'cancelled');
  add(store,'Third');
  const preview=await (await call('/conversations/delete-preview?search=notfound&limit=1',{headers:auth})).json();
  assert.equal(preview.total,2);
  const all=await call(path,{method:'POST',headers:auth,data:{mode:'all',snapshot:preview.snapshot,confirmation:'XÓA TẤT CẢ'}});
  assert.equal(all.status,200);assert.deepEqual(await all.json(),{deletedCount:2});
  assert.equal(store.countConversations(),0);
});
test('bulk delete rolls back all data on a database error',()=>{
  const store=new Store();
  try{
    const a=add(store,'A'),b=add(store,'B');
    store.db.exec("CREATE TRIGGER prevent_bulk_delete BEFORE DELETE ON tasks BEGIN SELECT RAISE(ABORT,'block batch'); END;");
    const preview=store.previewDeleteAll();
    assert.throws(()=>store.deleteConversations({mode:'all',snapshot:preview.snapshot,confirmation:'XÓA TẤT CẢ'}),/block batch/);
    assert.equal(store.countConversations(),2);
    assert.equal(store.conversation(a).tasks.length,1);
    assert.equal(store.conversation(b).messages.length,2);
  }finally{store.close();}
});
