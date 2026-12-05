import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.mjs';
import { createApi } from '../src/api.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

test('heartbeat identifies each authenticated agent, exposes queue head but never a lease token, and leaves peek compatible',async t=>{
  const s=new Store();
  const keys={owner:'owner-test','muse-01':'manager-test','muse-02':'developer-test','muse-03':'reviewer-test'};
  const server=createApi(s,keys);
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(async()=>{await new Promise(r=>server.close(r));s.close();});
  const base='http://127.0.0.1:'+server.address().port;
  const get=(agent,path)=>fetch(base+path,{headers:{Authorization:'Bearer '+(keys[agent]||'bad')}});
  const p='/v1/agent/heartbeat';
  assert.equal((await get('bad',p)).status,401);
  assert.equal((await get('owner',p)).status,404);
  const c=s.create({target:'all',text:'Synthetic recovery test'});
  for(const [i,agent] of ['muse-01','muse-02','muse-03'].entries()){
    const data=await (await get(agent,p)).json();
    assert.equal(data.agent,agent);
    assert.equal(data.pending,1);assert.equal(data.ready,true);
    assert.equal(data.nextTaskId,c.taskIds[i]);assert.equal(data.activeTaskId,null);
    assert.equal(data.processing,false);assert.equal(data.leaseUntil,null);
    assert.deepEqual(await (await get(agent,'/v1/agent/peek')).json(),{pending:1,ready:true});
    assert.ok(s.status().find(a=>a.agent===agent).lastSeen);
  }
  const task=s.claim('muse-02').task;
  const extra=s.create({target:'muse-02',text:'Another task'});
  const busy=await (await get('muse-02',p)).json();
  assert.equal(busy.nextTaskId,extra.taskIds[0]);
  assert.equal(busy.ready,false);assert.equal(busy.processing,true);
  assert.equal(busy.activeTaskId,task.id);
  assert.equal(busy.leaseUntil,task.leaseUntil);
  assert.ok(!JSON.stringify(busy).includes(task.leaseToken));
  assert.equal(s.claim('muse-02').task,null);
  s.complete('muse-02',task.id,{leaseToken:task.leaseToken,text:'Done'});
  const ready=await (await get('muse-02',p)).json();
  assert.equal(ready.ready,true);assert.equal(ready.nextTaskId,extra.taskIds[0]);
});

test('heartbeat after restart recovers expired lease, never auto-claims or auto-renews, keeps queues isolated',()=>{
  const dir=mkdtempSync(join(tmpdir(),'muse-heartbeat-')),db=join(dir,'hub.sqlite');
  let now=1000,s=new Store(db,{clock:()=>now,leaseMs:100});
  try{
    const a=s.create({target:'muse-02',text:'Recover this'});
    const first=s.claim('muse-02').task;
    now=1050;
    assert.equal(s.heartbeat('muse-02').leaseUntil,1100);
    s.close();s=new Store(db,{clock:()=>now,leaseMs:100});
    now=1101;
    const data=s.heartbeat('muse-02');
    assert.equal(data.ready,true);assert.equal(data.nextTaskId,a.taskIds[0]);assert.equal(data.processing,false);
    assert.equal(s.heartbeat('muse-03').pending,0);
    assert.equal(s.conversation(a.conversationId).tasks[0].attempts,1);
    const again=s.claim('muse-02').task;
    assert.equal(again.id,first.id);assert.notEqual(again.leaseToken,first.leaseToken);
    assert.throws(()=>s.complete('muse-02',first.id,{leaseToken:first.leaseToken,text:'stale'}),e=>e.status===409);
    s.cancel(a.conversationId);
    const empty=s.heartbeat('muse-02');
    assert.equal(empty.ready,false);assert.equal(empty.processing,false);assert.equal(empty.nextTaskId,null);
  }finally{s.close();rmSync(dir,{recursive:true,force:true});}
});
