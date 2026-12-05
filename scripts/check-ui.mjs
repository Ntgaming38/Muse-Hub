// Browser smoke test for both themes, real session and responsive navigation.
// Uses a local Chromium-family browser through DevTools; no new npm dependencies.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { Store } from '../src/store.mjs';
import { createApi } from '../src/api.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const secret = () => randomBytes(32).toString('hex');
const candidates = [
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ...[process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
    .filter(Boolean).flatMap(p => [join(p, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      join(p, 'Microsoft', 'Edge', 'Application', 'msedge.exe')]),
].filter(Boolean);
const executable = candidates.find(p => existsSync(p));
if (!executable) throw Error('Install Chrome/Chromium/Edge or set CHROME_PATH to the browser executable.');
const store = new Store(':memory:');
const password = secret();
const keys = {owner:secret(),'muse-01':secret(),'muse-02':secret(),'muse-03':secret()};
const server = createApi(store,keys,{dashboardPassword:password});
const profile = mkdtempSync(join(tmpdir(),'muse-glass-browser-'));
const screenDir = process.env.UI_SCREENSHOT_DIR ? resolve(process.env.UI_SCREENSHOT_DIR) : null;
let browser, socket, sequence=0, log='', launchError;
const pending = new Map(), errors = [];
const wait = async (predicate,label,timeout=15000) => {
  const end=Date.now()+timeout;
  while(Date.now()<end){
    try{const result=await predicate();if(result)return result;}catch(e){
      if(launchError)throw launchError;
      if(browser?.exitCode!==null&&browser?.exitCode!==undefined)throw Error('Browser exited: '+log);
    }
    await sleep(120);
  }
  throw Error('Timed out: '+label+' '+log.slice(-500));
};
function cdp(method,params={}){
  return new Promise((resolve,reject)=>{
    const id=++sequence;
    const timeout=setTimeout(()=>{pending.delete(id);reject(Error('DevTools timeout: '+method));},12000);
    pending.set(id,{resolve,reject,timeout});
    socket.send(JSON.stringify({id,method,params}));
  });
}
async function evaluate(expression){
  const response=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(response.exceptionDetails)throw Error(response.exceptionDetails.text);
  return response.result.value;
}
async function view(width,height,mobile=false){
  await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
}
async function click(selector){
  await evaluate('document.querySelector('+JSON.stringify(selector)+').click()');
}
async function screenshot(name){
  if(!screenDir)return;
  mkdirSync(screenDir,{recursive:true});
  const result=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false,fromSurface:true});
  writeFileSync(join(screenDir,name+'.png'),Buffer.from(result.data,'base64'));
}
async function checkTheme(name){
  await wait(()=>evaluate('document.documentElement.dataset.theme === '+JSON.stringify(name)),name+' theme');
  const current=await evaluate("(()=>{const panel=document.querySelector('.metric-card'),s=getComputedStyle(panel);return {background:s.backgroundColor,blur:s.backdropFilter,foreground:s.color,canvas:getComputedStyle(document.body).backgroundImage,overflow:document.documentElement.scrollWidth-innerWidth}})()");
  assert.match(current.canvas,/radial-gradient/);
  assert.match(current.background,/rgba\(/,name+' glass surface should have alpha');
  assert.match(current.blur,/blur\(/,name+' glass should use backdrop blur');
  assert.ok(current.overflow<=1,name+' viewport overflow: '+current.overflow);
  return current;
}

try{
  const sample=store.create({target:'AI Lập Trình',title:'Dashboard quality check',priority:'high',text:'Synthetic local browser test. No real AI work.'});
  store.peek('muse-01');
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const url='http://127.0.0.1:'+server.address().port+'/dashboard';
  const args=['--headless=new','--disable-dev-shm-usage','--no-first-run','--no-default-browser-check',
    '--disable-background-networking','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0',
    '--user-data-dir='+profile,'about:blank'];
  // Linux CI runs an isolated temporary browser against a synthetic local site.
  if(process.platform==='linux'&&(process.env.CI||process.getuid?.()===0))args.unshift('--no-sandbox');
  browser=spawn(executable,args,{stdio:['ignore','ignore','pipe'],windowsHide:true});
  browser.once('error',e=>{launchError=e;});
  browser.stderr.on('data',chunk=>{log=(log+chunk.toString()).slice(-2000);});
  const port=await wait(()=>{if(launchError)throw launchError;const f=join(profile,'DevToolsActivePort');return existsSync(f)&&Number(readFileSync(f,'utf8').split('\n')[0]);},'DevTools port',30000);
  const page=await wait(async()=>{const r=await fetch('http://127.0.0.1:'+port+'/json/list');return (await r.json()).find(x=>x.type==='page');},'browser page');
  socket=new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
  socket.addEventListener('message',event=>{
    const msg=JSON.parse(event.data);
    if(msg.method==='Runtime.exceptionThrown')errors.push(msg.params.exceptionDetails.exception?.description||msg.params.exceptionDetails.text);
    if(msg.id&&pending.has(msg.id)){
      const item=pending.get(msg.id);pending.delete(msg.id);clearTimeout(item.timeout);
      if(msg.error)item.reject(Error(msg.error.message));else item.resolve(msg.result);
    }
  });
  await cdp('Runtime.enable');
  await cdp('Page.enable');
  await view(1440,1050);
  await cdp('Page.navigate',{url});
  await wait(()=>evaluate("document.readyState==='complete' && !!document.getElementById('password') && !document.getElementById('loginScreen').hidden"),'login page');
  await screenshot('01-login-light');
  await evaluate("document.getElementById('password').value="+JSON.stringify(password)+";document.querySelector('#loginForm button[type=submit]').click()");
  await wait(()=>evaluate("!document.getElementById('shell').hidden && document.getElementById('statPending').textContent==='1' && document.querySelectorAll('#overviewAgents .agent-card').length===3"),'authenticated overview');
  await wait(()=>evaluate("document.querySelectorAll('#overviewAgents .presence-badge.online').length===1 && document.querySelectorAll('#overviewAgents .presence-badge.offline').length===2"),'online/offline agent badges');
  assert.ok(await evaluate("document.querySelector('#overviewAgents .agent-card').textContent.includes('AI Quản Lý') && document.querySelector('#overviewAgents .agent-card').textContent.includes('Online')"));
  assert.match(await evaluate("document.getElementById('sidebarPresence').textContent"),/1\/3 AI Online/);
  await click('.nav-link[data-page="agents"]');
  await wait(()=>evaluate("!document.getElementById('agentsPage').hidden && document.querySelectorAll('#agentsGrid .presence-badge.online').length===1 && document.querySelectorAll('#agentsGrid .presence-badge.offline').length===2"),'agent detail presence');
  await click('.nav-link[data-page="overview"]');
  const light=await checkTheme('light');
  await screenshot('02-overview-light');
  await click('#themeButton');
  const dark=await checkTheme('dark');
  assert.notEqual(dark.background,light.background);
  assert.notEqual(dark.foreground,light.foreground);
  await screenshot('03-overview-dark');
  await click('.nav-link[data-page="tasks"]');
  await wait(()=>evaluate("!document.getElementById('tasksPage').hidden && !!document.querySelector('#taskRows .row-action')"),'task list');
  await click('#boardView');
  await wait(()=>evaluate("!document.getElementById('kanbanContent').hidden && !!document.querySelector('#kanbanBoard .kanban-task')"),'Kanban');
  await screenshot('04-kanban-dark');
  await click('#kanbanBoard .kanban-task');
  await wait(()=>evaluate("document.getElementById('detailDialog').open && document.getElementById('detailHeading').textContent.includes('Dashboard quality check')"),'task detail');
  await screenshot('05-detail-dark');
  // Active work cannot be deleted; confirm cancel first, then use the Kanban trash control.
  assert.ok(await evaluate("document.getElementById('deleteConversation').hidden"));
  await click('#detailDialog [data-close]');
  await click('#kanbanBoard .delete-action');
  await wait(()=>evaluate("document.getElementById('detailDialog').open && !document.getElementById('cancelConversation').hidden"),'active delete blocked');
  await click('#detailDialog [data-close]');
  store.cancel(sample.conversationId);
  await click('#refreshButton');
  await wait(()=>evaluate("document.querySelector('#kanbanBoard .delete-action[title=\"Xóa nhiệm vụ\"]')!==null"),'cancelled task refreshed');
  await click('#kanbanBoard .delete-action[title="Xóa nhiệm vụ"]');
  await wait(()=>evaluate("document.getElementById('deleteDialog').open"),'delete confirmation');
  await click('#deleteBack');
  await wait(()=>evaluate("!document.getElementById('deleteDialog').open"),'delete dismissed');
  assert.equal(store.conversation(sample.conversationId).state,'cancelled');
  await click('#kanbanBoard .delete-action[title="Xóa nhiệm vụ"]');
  await wait(()=>evaluate("document.getElementById('deleteDialog').open"),'delete reconfirmed');
  await screenshot('08-delete-confirmation');
  await click('#deleteConfirm');
  await wait(()=>evaluate("!document.getElementById('deleteDialog').open && document.querySelectorAll('#kanbanBoard .kanban-task').length===0 && document.getElementById('taskTotal').textContent.includes('0 / 0')"),'task deleted');
  assert.throws(()=>store.conversation(sample.conversationId),e=>e.status===404);
  const first=store.create({text:'Bulk selection A',title:'Bulk selection A'}).conversationId;
  const second=store.create({text:'Bulk selection B',title:'Bulk selection B'}).conversationId;
  const active=store.create({text:'Keep active',title:'Keep active'}).conversationId;
  store.cancel(first);store.cancel(second);
  await wait(async()=>{await click('#refreshButton');return evaluate("document.querySelectorAll('#kanbanBoard .kanban-task').length===3");},'bulk fixture visible');
  await click('#listView');
  assert.equal(await evaluate("document.querySelectorAll('#taskRows .bulk-task-check:disabled').length"),1);
  await click('#selectLoadedTasks');
  await wait(()=>evaluate("document.getElementById('bulkSelectedCount').textContent==='Đã chọn 2'"),'select loaded eligible');
  await click('#boardView');
  assert.equal(await evaluate("document.querySelectorAll('#kanbanBoard .bulk-task-check:checked').length"),2);
  await click('#deleteSelectedTasks');
  await wait(()=>evaluate("document.getElementById('bulkDeleteDialog').open && !document.getElementById('bulkDeleteConfirm').disabled"),'selected delete confirmation');
  await screenshot('09-bulk-selected-confirmation');
  await click('#bulkDeleteConfirm');
  await wait(()=>evaluate("!document.getElementById('bulkDeleteDialog').open && document.querySelectorAll('#kanbanBoard .kanban-task').length===1 && !document.getElementById('deleteAllTasks').disabled"),'selected deletion');
  assert.equal(store.countConversations(),1);
  assert.equal(store.conversation(active).state,'active');
  await click('#deleteAllTasks');
  await wait(()=>evaluate("document.getElementById('bulkDeleteSummary').textContent.includes('1 đang hoạt động')"),'all deletion blocks active');
  await evaluate("(()=>{const p=document.getElementById('bulkDeletePhrase');p.value='XÓA TẤT CẢ';p.dispatchEvent(new Event('input'));})()");
  assert.ok(await evaluate("document.getElementById('bulkDeleteConfirm').disabled"));
  await click('#bulkDeleteBack');
  store.cancel(active);
  const more=store.create({text:'Delete across filters'}).conversationId;store.cancel(more);
  await click('#deleteAllTasks');
  await wait(()=>evaluate("document.getElementById('bulkDeleteSummary').textContent.includes('2 nhiệm vụ') && document.getElementById('bulkDeleteSummary').textContent.includes('0 đang hoạt động')"),'all delete preview');
  assert.ok(await evaluate("document.getElementById('bulkDeleteConfirm').disabled"));
  await evaluate("(()=>{const p=document.getElementById('bulkDeletePhrase');p.value='XÓA TẤT CẢ';p.dispatchEvent(new Event('input'));})()");
  await screenshot('10-bulk-all-confirmation');
  await click('#bulkDeleteConfirm');
  await wait(()=>evaluate("!document.getElementById('bulkDeleteDialog').open && document.getElementById('taskTotal').textContent.includes('0 / 0')"),'all deletion');
  assert.equal(store.countConversations(),0);
  await click('.nav-link[data-page="workspace"]');
  await wait(()=>evaluate("!document.getElementById('workspacePage').hidden && document.getElementById('wsChatList').textContent.includes('Chưa có phòng chat')"),'workspace initialized');
  await click('[data-ws-tab="projects"]');
  await evaluate("document.getElementById('wsProjectName').value='Browser project';document.getElementById('wsProjectRepo').value='https://github.com/example/demo';document.getElementById('wsProjectForm').requestSubmit()");
  await wait(()=>evaluate("document.getElementById('wsProjectsList').textContent.includes('Browser project')"),'workspace project created');
  await click('[data-ws-tab="library"]');
  await evaluate("document.getElementById('wsDocTitle').value='Browser guide';document.getElementById('wsDocBody').value='Synthetic guidance';document.getElementById('wsDocForm').requestSubmit()");
  await wait(()=>evaluate("document.getElementById('wsDocsList').textContent.includes('Browser guide')"),'workspace document created');
  await evaluate("(()=>{const dt=new DataTransfer();dt.items.add(new File(['test log'],'browser.log',{type:'text/plain'}));document.getElementById('wsUploadFile').files=dt.files;document.getElementById('wsUploadForm').requestSubmit();})()");
  await wait(()=>evaluate("document.getElementById('wsFilesList').textContent.includes('browser.log')"),'workspace file uploaded');
  await click('[data-ws-tab="chat"]');
  await click('#wsNewChat');
  await evaluate("(()=>{document.getElementById('wsTitle').value='Browser chat';document.getElementById('wsText').value='Chat test';document.getElementById('wsProject').selectedIndex=1;document.getElementById('wsDocsSelect').options[0].selected=true;document.getElementById('wsFilesSelect').options[0].selected=true;document.getElementById('wsComposeForm').requestSubmit();})()");
  await wait(()=>evaluate("document.getElementById('wsChatHeading').textContent==='Browser chat' && document.getElementById('wsChatThread').textContent.includes('Synthetic guidance')"),'workspace chat created and displayed');
  assert.equal(store.workspace.list().chats.length,1);
  await screenshot('11-workspace-chat');
  await evaluate("document.getElementById('wsChatText').value='Follow-up message';document.getElementById('wsChatReply').requestSubmit()");
  await wait(()=>evaluate("document.getElementById('wsChatThread').textContent.includes('Follow-up message')"),'workspace chat reply');
  await click('[data-ws-tab="workflows"]');
  await click('#wsNewWorkflow');
  await evaluate("document.getElementById('wsTitle').value='Browser approval flow';document.getElementById('wsText').value='Synthetic plan';document.getElementById('wsRequireApproval').checked=true;document.getElementById('wsComposeForm').requestSubmit()");
  await wait(()=>evaluate("!document.getElementById('wsApprovalsPane').hidden && document.getElementById('wsApprovalsList').textContent.includes('Browser approval flow')"),'workspace approval gated');
  assert.equal(store.workspace.list().workflows.length,0);
  await evaluate("window.confirm=()=>true;[...document.querySelectorAll('#wsApprovalsList button')].find(b=>b.textContent.includes('Phê duyệt')).click()");
  await wait(()=>evaluate("document.getElementById('wsApprovalsList').textContent.includes('Đã duyệt')"),'workspace approval accepted');
  await click('[data-ws-tab="workflows"]');
  await wait(()=>evaluate("document.getElementById('wsWorkflowsList').textContent.includes('Browser approval flow')"),'workspace flow visible');
  await screenshot('12-workspace-workflow');
  await click('[data-ws-tab="schedules"]');
  await click('#wsNewSchedule');
  await evaluate("document.getElementById('wsTitle').value='Browser schedule';document.getElementById('wsText').value='Scheduled test';document.getElementById('wsComposeForm').requestSubmit()");
  await wait(()=>evaluate("document.getElementById('wsSchedulesList').textContent.includes('Browser schedule')"),'workspace schedule created');
  await click('[data-ws-tab="notices"]');
  await wait(()=>evaluate("document.getElementById('wsNoticesList').textContent.includes('Offline')"),'workspace notifications');
  await click('#wsReadAll');
  await wait(()=>evaluate("document.getElementById('wsNoticesList').textContent.includes('Đã đọc')"),'workspace notifications read');
  await click('[data-ws-tab="trash"]');
  await wait(()=>evaluate("document.getElementById('wsTrashList').textContent.includes('Dashboard quality check')"),'workspace trash populated');
  await evaluate("[...document.querySelectorAll('#wsTrashList .ws-item')].find(r=>r.textContent.includes('Dashboard quality check')).querySelector('button').click()");
  await wait(()=>evaluate("!document.getElementById('wsTrashList').textContent.includes('Dashboard quality check')"),'workspace trash restored');
  assert.equal(store.conversation(sample.conversationId).state,'cancelled');
  await click('[data-ws-tab="backup"]');
  await wait(()=>evaluate("!document.getElementById('wsBackupPane').hidden && !!document.querySelector('#wsBackupPane a')"),'workspace backup controls');
  await click('[data-ws-tab="reports"]');
  await wait(()=>evaluate("document.querySelectorAll('#wsReportsList .ws-report-card').length===3"),'workspace report cards');
  await screenshot('13-workspace-reports');
  await click('.nav-link[data-page="overview"]');
  await view(375,812,true);
  await wait(()=>evaluate('innerWidth === 375'),'mobile viewport');
  await checkTheme('dark');
  assert.ok(await evaluate("document.getElementById('logout').getBoundingClientRect().width>0"),'logout must be reachable on mobile');
  await screenshot('06-mobile-dark');
  await click('#themeButton');
  await checkTheme('light');
  await screenshot('07-mobile-light');
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'reduce'}]});
  if(await evaluate("matchMedia('(prefers-reduced-transparency: reduce)').matches")){
    const reduced=await evaluate("getComputedStyle(document.querySelector('.metric-card')).backdropFilter");
    assert.equal(reduced,'none','reduced transparency disables blur');
  }
  await click('#logout');
  await wait(()=>evaluate("document.getElementById('shell').hidden && !document.getElementById('loginScreen').hidden"),'logout');
  assert.deepEqual(errors,[],'browser runtime exceptions');
  console.log('BROWSER UI OK: light/dark glass, login, task list, Kanban, detail, online/offline, single/selected/all delete, workspace project/doc/file/chat/approval/workflow/schedule/notices/trash/backup/report, 375px mobile, logout');
}finally{
  for(const item of pending.values()){clearTimeout(item.timeout);item.reject(Error('Test closed'));}
  if(socket)socket.close();
  if(browser&&browser.exitCode===null&&browser.signalCode===null){
    const done=new Promise(resolve=>browser.once('exit',resolve));browser.kill();
    await Promise.race([done,sleep(2000)]);
    if(browser.exitCode===null&&browser.signalCode===null)browser.kill('SIGKILL');
  }
  if(server.listening){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
  store.close();
  try{rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200});}catch{}
}
