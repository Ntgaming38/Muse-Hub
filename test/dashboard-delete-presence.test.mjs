import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/store.mjs';
import { createApi } from '../src/api.mjs';

const KEYS={owner:'delete-test-owner','muse-01':'delete-test-manager','muse-02':'delete-test-developer','muse-03':'delete-test-reviewer'};
const PASS='delete-and-presence-test-password';
async function fixture(t){
  const store=new Store();
  const server=createApi(store,KEYS,{dashboardPassword:PASS});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));store.close();});
  const base='http://127.0.0.1:'+server.address().port;
  const call=(path,{method='GET',data,headers={}}={})=>fetch(base+path,{method,headers:{...headers,...(data===undefined?{}:{'Content-Type':'application/json'})},...(data===undefined?{}:{body:JSON.stringify(data)})});
  const res=await call('/dashboard/api/login',{method:'POST',data:{password:PASS}});
  assert.equal(res.status,200);
  const cookie=res.headers.get('set-cookie').split(';')[0],session=await res.json();
  const auth={Cookie:cookie,'X-CSRF-Token':session.csrfToken};
  const owner=(path,opts={})=>call(path,{...opts,headers:{...auth,...opts.headers}});
  return {store,call,owner,auth};
}
test('delete blocks pending and processing work, then removes cancelled data and invalidates old leases',()=>{
  const store=new Store();
  try{
    const a=store.create({target:'all',text:'Remove only this conversation',title:'Delete test'});
    const b=store.create({target:'AI Lập Trình',text:'Keep this'});
    store.updateConversationMeta(a.conversationId,{note:'Private note',pinned:true});
    assert.throws(()=>store.deleteConversation(a.conversationId),e=>e.status===409);
    const {task}=store.claim('muse-01');
    assert.equal(task.conversationId,a.conversationId);
    assert.throws(()=>store.deleteConversation(a.conversationId),e=>e.status===409);
    store.cancel(a.conversationId);
    assert.deepEqual(store.deleteConversation(a.conversationId),{deleted:true,conversationId:a.conversationId});
    for(const table of ['messages','tasks','conversation_meta','discord_feedback'])
      assert.equal(store.one('SELECT COUNT(*) AS n FROM '+table+' WHERE conversation_id=?',a.conversationId).n,0);
    assert.throws(()=>store.complete('muse-01',task.id,{leaseToken:task.leaseToken,text:'Late completion'}),e=>e.status===404);
    assert.throws(()=>store.deleteConversation(a.conversationId),e=>e.status===404);
    assert.deepEqual(store.listConversations().map(r=>r.id),[b.conversationId]);
    assert.equal(store.dashboardOverview().conversations,1);
    assert.ok(store.recentActivity().every(m=>m.conversationId!==a.conversationId));
    assert.deepEqual(store.q('PRAGMA foreign_key_check'),[]);
  }finally{store.close();}
});
test('finished conversation deletion persists across restart and prevents replay of its original Discord event',()=>{
  const dir=mkdtempSync(join(tmpdir(),'muse-delete-')),path=join(dir,'hub.sqlite'),sourceId='123456789012345678';
  let store=new Store(path);
  try{
    const {conversationId:id}=store.create({text:'Original Discord message',sourceId});
    store.trackDiscord(id,sourceId);
    const {task}=store.claim('muse-01');
    store.complete('muse-01',task.id,{leaseToken:task.leaseToken,text:'Finished'});
    assert.equal(store.conversation(id).state,'finished');
    assert.equal(store.outbox().length,1);
    store.deleteConversation(id);
    assert.equal(store.outbox().length,0);
    assert.equal(store.discordFeedback().length,0);
    store.close();store=new Store(path);
    assert.throws(()=>store.conversation(id),e=>e.status===404);
    assert.deepEqual(store.create({text:'Repeated event',sourceId}),{conversationId:null,duplicate:true,deleted:true});
    assert.equal(store.countConversations(),0);
  }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});
test('deletion is atomic if any related database operation fails',()=>{
  const store=new Store();
  try{
    const {conversationId:id}=store.create({text:'Keep when transaction fails',title:'Rollback'});
    store.cancel(id);
    store.db.exec("CREATE TRIGGER prevent_task_deletion BEFORE DELETE ON tasks BEGIN SELECT RAISE(ABORT,'test blocked delete'); END;");
    assert.throws(()=>store.deleteConversation(id),/test blocked delete/);
    assert.equal(store.conversation(id).messages.length,2);
    assert.equal(store.getConversationMeta(id).title,'Rollback');
    assert.equal(store.conversation(id).tasks.length,1);
  }finally{store.close();}
});
test('DELETE requires dashboard session and CSRF, rejects cross-site or active conversations and leaves other data unchanged',async t=>{
  const f=await fixture(t);
  const {conversationId:id}=f.store.create({text:'Remove me'});
  const {conversationId:other}=f.store.create({text:'Keep me'});
  const path='/dashboard/api/conversations/'+id;
  assert.equal((await f.call(path,{method:'DELETE'})).status,401);
  assert.equal((await f.call(path,{method:'DELETE',headers:{Cookie:f.auth.Cookie}})).status,403);
  assert.equal((await f.owner(path,{method:'DELETE',headers:{'Sec-Fetch-Site':'cross-site'}})).status,403);
  assert.equal((await f.owner(path,{method:'DELETE'})).status,409);
  assert.equal((await f.owner(path+'/cancel',{method:'POST',data:{}})).status,200);
  const removed=await f.owner(path,{method:'DELETE'});
  assert.equal(removed.status,200);
  assert.deepEqual(await removed.json(),{deleted:true,conversationId:id});
  assert.equal((await f.owner(path)).status,404);
  const list=await (await f.owner('/dashboard/api/conversations')).json();
  assert.equal(list.total,1);
  assert.equal(list.items[0].id,other);
  const csv=await (await f.owner('/dashboard/api/export/conversations.csv')).text();
  assert.doesNotMatch(csv,/Remove me/);
  assert.match(csv,/Keep me/);
});
test('dashboard reports individual online/offline connection states with real heartbeat timestamps',async t=>{
  const f=await fixture(t);
  f.store.peek('muse-01');
  f.store.run('INSERT INTO presence(agent,seen) VALUES(?,?)','muse-02',Date.now()-181000);
  const path='/dashboard/api/overview';
  const response=await (await f.owner(path)).json();
  assert.equal(response.presenceTimeoutMs,180000);
  const status=Object.fromEntries(response.agents.map(a=>[a.name,a]));
  assert.equal(status['AI Quản Lý'].connection,'online');
  assert.equal(status['AI Lập Trình'].connection,'offline');
  assert.equal(status['AI Kiểm Duyệt'].connection,'offline');
  assert.equal(status['AI Kiểm Duyệt'].lastSeen,null);
  assert.ok(status['AI Quản Lý'].lastSeen>0);
  f.store.peek('muse-02');
  const next=await (await f.owner(path)).json();
  assert.equal(next.agents.find(a=>a.name==='AI Lập Trình').connection,'online');
  assert.equal((await f.call(path)).status,401);
});
