import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync,readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/store.mjs';
import { createApi } from '../src/api.mjs';

const MANAGER='muse-01',DEV='muse-02',REVIEW='muse-03';
const DAY=86400000;
const complete=(s,agent,text='Done',extras={})=>{
  const {task}=s.claim(agent);assert.ok(task);
  const result=s.complete(agent,task.id,{leaseToken:task.leaseToken,text,...extras});
  return {task,result};
};

test('workspace projects, knowledge and file attachments are linked to a real AI chat',()=>{
  const s=new Store();
  try{
    const w=s.workspace,p=w.saveProject({name:'Project A',repo:'https://github.com/example/demo',description:'Scope'}),doc=w.saveDoc({title:'Policy',body:'Use test fixtures.'});
    assert.throws(()=>w.saveProject({name:'Bad repo',repo:'javascript:alert(1)'}),e=>e.status===400);
    const file=w.uploadFile({name:'test.log',mime:'text/plain',data:Buffer.from('Synthetic log').toString('base64')});
    const {conversationId:id}=w.submit({kind:'chat',target:'AI Lập Trình',title:'Chat one',text:'Fix issue',projectId:p.id,docIds:[doc.id],fileIds:[file.id]});
    const {task}=s.claim(DEV);
    assert.equal(task.conversationId,id);
    assert.match(task.text,/Project A/);
    assert.match(task.text,/Use test fixtures/);
    assert.match(task.text,/Synthetic log/);
    assert.equal(task.attachments[0].id,file.id);
    assert.equal(task.attachments[0].path,'/v1/agent/tasks/'+task.id+'/files/'+file.id);
    assert.equal(w.fileForAgent(DEV,task.id,file.id,task.leaseToken).data,Buffer.from('Synthetic log').toString('base64'));
    assert.throws(()=>w.fileForAgent(MANAGER,task.id,file.id,task.leaseToken),e=>e.status===404);
    assert.throws(()=>w.fileForAgent(DEV,task.id,file.id,'wrong'),e=>e.status===409);
    assert.throws(()=>w.deleteFile(file.id),e=>e.status===409);
    s.complete(DEV,task.id,{leaseToken:task.leaseToken,text:'Fixed'});
    assert.throws(()=>w.fileForAgent(DEV,task.id,file.id,task.leaseToken),e=>e.status===409);
    s.reply(id,{target:'all',text:'Everyone review'});
    assert.equal(s.conversation(id).tasks.length,4);
    assert.equal(w.projectRows(p.id)[0].id,id);
    assert.equal(w.list().chats[0].id,id);
    assert.equal(w.list().projects[0].taskCount,1);
    assert.throws(()=>w.uploadFile({name:'bad.html',mime:'text/html',data:'YQ=='}),e=>e.status===400);
    assert.throws(()=>w.uploadFile({name:'bad.log',mime:'text/plain',data:'%%%%'}),e=>e.status===413);
  }finally{s.close();}
});

test('automatic workflow is strictly sequential, prevents manual extra jobs, records metrics and stops on failure',()=>{
  let now=1700000000000;
  const s=new Store(':memory:',{clock:()=>now});
  try{
    const w=s.workspace,{conversationId:id}=w.submit({kind:'workflow',text:'Build app'});
    assert.equal(s.peek(DEV).pending,0);assert.equal(s.peek(REVIEW).pending,0);
    assert.throws(()=>s.reply(id,{target:'all',text:'Unexpected extra work'}),e=>e.status===409);
    const {task:plan}=s.claim(MANAGER);now+=2500;
    const accepted=s.complete(MANAGER,plan.id,{leaseToken:plan.leaseToken,text:'Plan',followups:[{to:DEV,text:'Do duplicate work'}]});
    assert.equal(accepted.acceptedFollowups,0);assert.equal(accepted.blockedFollowups,1);
    assert.equal(s.peek(DEV).pending,1);
    assert.equal(s.complete(MANAGER,plan.id,{leaseToken:plan.leaseToken,text:'Plan'}).duplicate,true);
    assert.equal(s.conversation(id).tasks.length,2);
    const {task:build}=s.claim(DEV);assert.ok(build.context.some(m=>m.text==='Plan'));now+=4000;
    s.complete(DEV,build.id,{leaseToken:build.leaseToken,text:'Build result'});
    const {task:review}=s.claim(REVIEW);assert.ok(review.context.some(m=>m.text==='Build result'));now+=1000;
    s.complete(REVIEW,review.id,{leaseToken:review.leaseToken,text:'Review passed'});
    assert.equal(s.conversation(id).state,'finished');assert.equal(s.conversation(id).tasks.length,3);
    assert.equal(w.list().workflows.find(r=>r.conversation_id===id).state,'completed');
    assert.equal(w.reports().find(r=>r.agent==='AI Lập Trình').avgMs,4000);
    assert.equal(w.reports().find(r=>r.agent==='AI Quản Lý').successRate,1);
    const failed=w.submit({kind:'workflow',text:'Broken plan'}).conversationId;
    complete(s,MANAGER,'No plan',{failed:true});
    assert.equal(w.list().workflows.find(r=>r.conversation_id===failed).state,'failed');
    assert.equal(s.conversation(failed).tasks.length,1);assert.equal(s.peek(DEV).pending,0);
    const cancelled=w.submit({kind:'workflow',text:'Cancel this'}).conversationId;
    s.cancel(cancelled);
    assert.equal(w.list().workflows.find(r=>r.conversation_id===cancelled).state,'cancelled');
  }finally{s.close();}
});

test('approval and durable schedules are transactional and never enqueue duplicate missed intervals',()=>{
  const dir=mkdtempSync(join(tmpdir(),'muse-workspace-test-')),db=join(dir,'hub.sqlite');
  let now=1700000000000,s=new Store(db,{clock:()=>now});
  try{
    let w=s.workspace;
    const pending=w.submit({kind:'task',target:DEV,text:'Approve first',approval:true});
    assert.equal(s.peek(DEV).pending,0);assert.equal(s.countConversations(),0);
    const accepted=w.decide(pending.approvalId,true);
    assert.equal(s.peek(DEV).pending,1);
    assert.throws(()=>w.decide(pending.approvalId,true),e=>e.status===409);
    assert.equal(s.countConversations(),1);assert.ok(accepted.conversationId);
    const rejected=w.submit({text:'No',approval:true});
    w.decide(rejected.approvalId,false);assert.equal(s.countConversations(),1);
    const schedule=w.schedule({draft:{text:'Daily',target:MANAGER},nextAt:now+5000,repeatMs:DAY});
    const gated=w.schedule({draft:{text:'Scheduled approval',approval:true},nextAt:now+5000});
    assert.equal(w.tick(),0);now+=5000+DAY*2;
    assert.equal(w.tick(),2);assert.equal(s.countConversations(),2);
    assert.equal(w.list().approvals.filter(a=>a.state==='pending').length,1);
    const saved=w.list().schedules.find(r=>r.id===schedule.id);
    assert.ok(saved.next_at>now);assert.equal(saved.next_at,now+DAY);
    assert.equal(w.list().schedules.find(r=>r.id===gated.id).enabled,0);
    assert.equal(w.tick(),0);
    s.close();s=new Store(db,{clock:()=>now});w=s.workspace;
    assert.equal(w.tick(),0);assert.equal(s.countConversations(),2);
    now+=DAY;
    assert.equal(w.tick(),1);assert.equal(s.countConversations(),3);
    w.scheduleAction(schedule.id,false);now+=DAY;assert.equal(w.tick(),0);
    w.removeSchedule(schedule.id);
  }finally{s.close();rmSync(dir,{recursive:true,force:true});}
});

test('trash restores closed conversation metadata, project and files without replaying messages or leases',()=>{
  const s=new Store();
  try{
    const w=s.workspace,p=w.saveProject({name:'Archive'}),file=w.uploadFile({name:'note.txt',mime:'text/plain',data:'aGVsbG8='});
    const {conversationId:id}=w.submit({kind:'chat',text:'History',projectId:p.id,fileIds:[file.id],title:'Restore me'});
    s.updateConversationMeta(id,{note:'Private note',pinned:true});
    const {task}=complete(s,MANAGER,'Result');
    assert.equal(s.outbox().length,1);
    s.deleteConversation(id);assert.equal(s.countConversations(),0);assert.equal(w.list().trash.length,1);
    assert.equal(s.outbox().length,0);assert.throws(()=>w.deleteFile(file.id),e=>e.status===409);
    assert.equal(w.restoreTrash(id).restored,true);
    assert.equal(w.list().trash.length,0);assert.equal(s.conversation(id).state,'finished');
    assert.equal(s.getConversationMeta(id).note,'Private note');assert.equal(w.projectRows(p.id)[0].id,id);
    assert.equal(w.filesForConversation(id)[0].id,file.id);assert.equal(s.outbox().length,0);
    assert.throws(()=>s.complete(MANAGER,task.id,{leaseToken:task.leaseToken,text:'Old result'}),e=>e.status===409);
    s.deleteConversation(id);
    assert.throws(()=>w.purgeTrash(id,'no'),e=>e.status===400);
    assert.equal(w.purgeTrash(id,'XÓA VĨNH VIỄN').deleted,true);
    assert.equal(w.list().trash.length,0);assert.equal(w.deleteFile(file.id).deleted,true);
    assert.deepEqual(s.q('PRAGMA foreign_key_check'),[]);
  }finally{s.close();}
});

test('backup restore is non-overwriting, retains workspace history, and cancels active work instead of replaying it',()=>{
  const s=new Store(),dest=new Store();
  try{
    const w=s.workspace,p=w.saveProject({name:'Backup project'}),d=w.saveDoc({title:'Guide',body:'Synthetic context'});
    const f=w.uploadFile({name:'a.txt',mime:'text/plain',data:'YQ=='});
    const finished=w.submit({text:'Archived',projectId:p.id,docIds:[d.id],fileIds:[f.id]}).conversationId;
    complete(s,MANAGER);s.deleteConversation(finished);
    const active=w.submit({kind:'workflow',text:'Do not replay'}).conversationId;
    const {task}=s.claim(MANAGER);assert.ok(task.leaseToken);
    w.submit({text:'Awaiting',approval:true});
    w.schedule({draft:{text:'Daily backup test'},nextAt:Date.now()+10000,repeatMs:DAY});
    const backup=w.backup(),raw=JSON.stringify(backup);
    assert.ok(!raw.includes(task.leaseToken));
    assert.throws(()=>w.restoreBackup(JSON.parse(raw),'KHÔI PHỤC'),e=>e.status===409);
    assert.throws(()=>dest.workspace.restoreBackup(JSON.parse(raw),'incorrect'),e=>e.status===400);
    const bad=JSON.parse(raw);bad.tables.workspace_projects[0].repo='javascript:alert(1)';
    assert.throws(()=>dest.workspace.restoreBackup(bad,'KHÔI PHỤC'),e=>e.status===400);
    assert.equal(dest.countConversations(),0);
    const result=dest.workspace.restoreBackup(JSON.parse(raw),'KHÔI PHỤC');
    assert.deepEqual(result,{restored:true,conversations:1,cancelled:1});
    assert.equal(dest.conversation(active).state,'cancelled');
    assert.equal(dest.peek(MANAGER).pending,0);assert.equal(dest.outbox().length,0);
    const list=dest.workspace.list();
    assert.equal(list.workflows[0].state,'cancelled');assert.equal(list.schedules[0].enabled,0);
    assert.equal(list.approvals[0].state,'rejected');assert.equal(list.docs[0].title,'Guide');
    assert.equal(list.trash[0].id,finished);
    dest.workspace.restoreTrash(finished);assert.equal(dest.countConversations(),2);
    assert.equal(dest.workspace.filesForConversation(finished)[0].id,f.id);
    assert.deepEqual(dest.q('PRAGMA foreign_key_check'),[]);
  }finally{s.close();dest.close();}
});

test('notifications show offline, overdue, approval and failures; read state persists and reports distinguish old samples',()=>{
  let now=1700000000000;const s=new Store(':memory:',{clock:()=>now});
  try{
    const w=s.workspace;w.submit({text:'Late',target:DEV});w.submit({text:'Approve me',approval:true});
    now+=700000;s.peek(MANAGER);
    assert.equal(w.notices().filter(n=>n.id.startsWith('offline:')).length,2);
    assert.equal(w.notices().filter(n=>n.id.startsWith('overdue:')).length,1);
    assert.equal(w.notices().filter(n=>n.id.startsWith('approval:')).length,1);
    assert.ok(w.markNotices().read>=4);assert.ok(w.notices().every(n=>n.read));
    const {task}=s.claim(DEV);now+=3000;s.complete(DEV,task.id,{leaseToken:task.leaseToken,text:'Failed',failed:true});
    assert.ok(w.notices().some(n=>n.id.startsWith('failed:')&&!n.read));
    const report=w.reports().find(r=>r.agent==='AI Lập Trình');
    assert.equal(report.failed,1);assert.equal(report.successRate,0);assert.equal(report.measured,1);assert.equal(report.avgMs,3000);
    assert.equal(w.reports().find(r=>r.agent==='AI Kiểm Duyệt').avgMs,null);
  }finally{s.close();}
});

test('workspace HTTP routes enforce session and CSRF, and agent file route requires matching active lease',async t=>{
  const store=new Store(),keys={owner:'workspace-owner','muse-01':'workspace-manager','muse-02':'workspace-dev','muse-03':'workspace-review'};
  const server=createApi(store,keys,{dashboardPassword:'workspace-tests-password'});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));store.close();});
  const base='http://127.0.0.1:'+server.address().port;
  const call=(path,{method='GET',headers={},data}={})=>fetch(base+path,{method,headers:{...headers,...(data!==undefined?{'Content-Type':'application/json'}:{})},...(data!==undefined?{body:JSON.stringify(data)}:{})});
  const login=await call('/dashboard/api/login',{method:'POST',data:{password:'workspace-tests-password'}});
  assert.equal(login.status,200);
  const headers={Cookie:login.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':(await login.json()).csrfToken};
  const api='/dashboard/api/workspace';
  assert.equal((await call(api)).status,401);
  assert.equal((await call(api+'/projects',{method:'POST',headers:{Cookie:headers.Cookie},data:{name:'X'}})).status,403);
  assert.equal((await call(api+'/projects',{method:'POST',headers:{...headers,'Sec-Fetch-Site':'cross-site'},data:{name:'X'}})).status,403);
  const p=await (await call(api+'/projects',{method:'POST',headers,data:{name:'HTTP project'}})).json();
  const file=await (await call(api+'/files',{method:'POST',headers,data:{name:'test.txt',mime:'text/plain',data:'aGVsbG8='}})).json();
  const submit=await call(api+'/submit',{method:'POST',headers,data:{kind:'chat',target:DEV,projectId:p.id,text:'Read file',fileIds:[file.id]}});
  assert.equal(submit.status,201);const {conversationId:id}=await submit.json();
  const claim=await (await call('/v1/agent/claim',{method:'POST',headers:{Authorization:'Bearer '+keys[DEV]}})).json();
  const attachment=claim.task.attachments[0],path=attachment.path;
  assert.equal((await call(path)).status,401);
  assert.equal((await call(path,{headers:{Authorization:'Bearer '+keys[MANAGER],'X-Lease-Token':claim.task.leaseToken}})).status,404);
  assert.equal((await call(path,{headers:{Authorization:'Bearer '+keys[DEV]}})).status,409);
  assert.equal((await(await call(path,{headers:{Authorization:'Bearer '+keys[DEV],'X-Lease-Token':claim.task.leaseToken}})).json()).data,'aGVsbG8=');
  const dl=await call(api+'/files/'+file.id+'/download',{headers});
  assert.equal(dl.headers.get('content-type'),'application/octet-stream');assert.match(dl.headers.get('content-disposition'),/attachment/);assert.equal(await dl.text(),'hello');
  assert.equal((await call(api+'/backup')).status,401);
  const backup=await (await call(api+'/backup',{headers})).json();
  assert.equal(backup.format,'muse-hub-workspace');
  assert.equal((await call(api+'/restore',{method:'POST',headers,data:{backup,confirmation:'KHÔI PHỤC'}})).status,409);
  assert.equal((await call('/dashboard/api/conversations/'+id,{headers})).status,200);
  assert.equal((await call('/dashboard/workspace.js')).status,200);
});

test('workspace browser controls match HTML IDs and do not inject HTML or remote scripts',()=>{
  const html=readFileSync(new URL('../public/dashboard/index.html',import.meta.url),'utf8');
  const js=readFileSync(new URL('../public/dashboard/workspace.js',import.meta.url),'utf8');
  const ids=new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]));
  const references=[...js.matchAll(/\$\('([^']+)'\)/g)].map(m=>m[1]);
  assert.deepEqual(references.filter(id=>!ids.has(id)),[]);
  for(const page of ['Chat','Projects','Workflows','Schedules','Approvals','Library','Notices','Trash','Backup','Reports'])assert.ok(ids.has('ws'+page+'Pane'));
  assert.ok(!js.includes('innerHTML'));
  assert.ok(!/<script[^>]*src=["']https?:\/\//.test(html));
});
