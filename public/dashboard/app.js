'use strict';

const $ = id => document.getElementById(id);
const state = {csrf:'',page:'overview',items:[],offset:0,limit:30,more:true,selected:null,busy:false,mutating:false,clock:null};
const pageNames = {overview:'Tổng quan',tasks:'Nhiệm vụ',history:'Lịch sử'};
const statusNames = {pending:'Chờ nhận',processing:'Đang xử lý',completed:'Hoàn thành',failed:'Thất bại',cancelled:'Đã hủy'};
const nameIcons = {'AI Quản Lý':'♛','AI Lập Trình':'⌘','AI Kiểm Duyệt':'◇'};
const date = value => value ? new Intl.DateTimeFormat('vi-VN',{dateStyle:'short',timeStyle:'short'}).format(new Date(value)) : '—';
const timeAgo = value => {
  if (!value) return 'Chưa có tín hiệu';
  const mins = Math.floor((Date.now() - value) / 60_000);
  return mins < 1 ? 'Vừa kết nối' : mins < 60 ? mins + ' phút trước' : mins < 1440 ? Math.floor(mins/60) + ' giờ trước' : date(value);
};
const n = value => Number(value || 0);
const node = (tag, text='', className='') => {
  const e=document.createElement(tag);
  if (text !== undefined && text !== null) e.textContent=String(text);
  if (className) e.className=className;
  return e;
};
function badge(status) {
  return node('span',statusNames[status]||status||'Chưa rõ','badge '+(status||''));
}
let toastTimeout;
function toast(message,error=false) {
  const e=$('toast');
  e.textContent=message;
  e.className='toast visible'+(error?' error':'');
  clearTimeout(toastTimeout);
  toastTimeout=setTimeout(()=>e.className='toast',4200);
}
function logOutView(){
  state.csrf='';
  $('shell').hidden=true;
  $('loginScreen').hidden=false;
  $('password').value='';
  if (state.clock) clearInterval(state.clock);
  state.clock=null;
}
function showDashboard(){
  $('loginScreen').hidden=true;
  $('shell').hidden=false;
  navigate(state.page);
  if (!state.clock) state.clock=setInterval(()=>refresh().catch(e=>toast(e.message,true)),12_000);
}
async function api(path,{method='GET',data,login=false}={}) {
  const headers={Accept:'application/json'};
  if (method !== 'GET') {
    headers['Content-Type']='application/json';
    if (!login) headers['X-CSRF-Token']=state.csrf;
  }
  let res;
  try {
    res=await fetch('/dashboard/api'+path,{
      method,credentials:'same-origin',headers,
      ...(data===undefined?{}:{body:JSON.stringify(data)}),
    });
  } catch {throw Error('Không kết nối được với Hub. Kiểm tra mạng hoặc thử tải lại trang.');}
  let payload;
  try {payload=await res.json();}
  catch {throw Error('Máy chủ trả về dữ liệu không hợp lệ');}
  if (!res.ok) {
    if (res.status===401 && !login) logOutView();
    throw Error(payload.error || 'Yêu cầu thất bại ('+res.status+')');
  }
  return payload;
}
function navigate(page){
  if (!pageNames[page]) return;
  state.page=page;
  document.querySelectorAll('.page').forEach(e=>e.hidden=e.id!==page+'Page');
  document.querySelectorAll('.nav-item').forEach(e=>e.classList.toggle('active',e.dataset.page===page));
  $('breadcrumb').textContent=pageNames[page];
  if (page==='tasks') renderRows('taskRows',state.items.filter(e=>$('taskFilter').value==='all'||e.status===$('taskFilter').value));
  if (page==='history') renderRows('historyRows',state.items.filter(e=>['completed','failed','cancelled'].includes(e.status)));
}
function renderAgents(agents) {
  const target=$('agents');
  target.replaceChildren();
  const icons=['♛','⌘','◇'];
  agents.forEach((agent,i)=>{
    const card=node('article',undefined,'agent-card');
    const top=node('div',undefined,'agent-top');
    const avatar=node('div',nameIcons[agent.name]||icons[i]||'✦','agent-avatar '+(i===1?'dev':i===2?'review':''));
    const text=node('div');
    text.append(node('h3',agent.name,'agent-name'));
    const recent=agent.lastSeen!==null&&Date.now()-agent.lastSeen<180_000;
    const status=node('div',undefined,'agent-state');
    status.append(node('span',undefined,'state-dot'+(recent?' online':'')),document.createTextNode(recent?'Có tín hiệu gần đây':'Chưa có tín hiệu gần đây'));
    text.append(status);
    top.append(avatar,text);
    const divider=node('hr',undefined,'agent-divider');
    const counts=node('div',undefined,'agent-counts');
    for (const [label,value] of [['Chờ',n(agent.counts?.pending)],['Đang làm',n(agent.counts?.processing)],['Hoàn thành',n(agent.counts?.completed)]]) {
      const c=node('div');
      c.append(node('strong',value),node('span',label));
      counts.append(c);
    }
    card.append(top,divider,counts,node('p','Lần kết nối: '+timeAgo(agent.lastSeen),'small'));
    target.append(card);
  });
}
function renderStats(overview) {
  for (const [id,value] of [['statPending',overview.tasks.pending],['statProcessing',overview.tasks.processing],
    ['statCompleted',overview.tasks.completed],['statFailed',overview.tasks.failed]]) $(id).textContent=n(value).toLocaleString('vi-VN');
}
function renderRows(id,rows) {
  const parent=$(id);
  parent.replaceChildren();
  if (!rows.length) {
    const tr=node('tr');
    const td=node('td','Chưa có nhiệm vụ để hiển thị.','empty');
    td.colSpan=5;tr.append(td);parent.append(tr);return;
  }
  for (const row of rows) {
    const tr=node('tr');
    const desc=node('td');
    desc.append(node('span',row.preview||'Nhiệm vụ không có mô tả','truncate'));
    const stateTd=node('td');stateTd.append(badge(row.status));
    const progress=node('td',(n(row.completed)+n(row.failed))+'/'+n(row.total),'muted');
    const created=node('td',date(row.created),'muted');
    const action=node('td');
    const button=node('button','Chi tiết →','text-button');
    button.type='button';
    button.addEventListener('click',()=>openDetail(row.id));
    action.append(button);
    tr.append(desc,stateTd,progress,created,action);
    parent.append(tr);
  }
}
function renderConversations(){
  renderRows('recentRows',state.items.slice(0,6));
  renderRows('taskRows',state.items.filter(e=>$('taskFilter').value==='all'||e.status===$('taskFilter').value));
  renderRows('historyRows',state.items.filter(e=>['completed','failed','cancelled'].includes(e.status)));
  $('loadMore').hidden=!state.more;
  $('historyLoadMore').hidden=!state.more;
}
async function list({append=false}={}){
  const offset=append?state.items.length:0;
  const payload=await api('/conversations?limit='+state.limit+'&offset='+offset);
  if (append) state.items.push(...payload.items);
  else state.items=payload.items;
  state.more=payload.items.length===state.limit;
  state.offset=state.items.length;
  renderConversations();
}
async function refreshData() {
  const limit=Math.min(Math.max(state.items.length,30),100);
  const previousMore=state.more;
  const [info,history]=await Promise.all([
    api('/overview'),
    api('/conversations?limit='+limit+'&offset=0'),
  ]);
  renderAgents(info.agents);
  renderStats(info.overview);
  // Keep already loaded older pages and avoid duplicates when a new task arrives.
  const ids=new Set(history.items.map(item=>item.id));
  state.items=[...history.items,...state.items.filter(item=>!ids.has(item.id))];
  state.more=state.items.length>limit?previousMore:history.items.length===limit;
  state.offset=state.items.length;
  renderConversations();
  $('lastUpdated').textContent='Cập nhật '+new Intl.DateTimeFormat('vi-VN',{timeStyle:'short'}).format(new Date(info.serverTime));
}
async function refresh() {
  if (state.busy || state.mutating || $('shell').hidden) return;
  state.busy=true;
  try { await refreshData(); }
  finally { state.busy=false; }
}
async function openDetail(id) {
  try {
    const item=await api('/conversations/'+encodeURIComponent(id));
    state.selected=id;
    $('detailId').textContent=item.id;
    $('detailMeta').textContent='Tạo lúc '+date(item.created)+' • '+item.tasks.length+' nhiệm vụ • '+(item.state==='cancelled'?'Đã hủy':item.state==='finished'?'Đã kết thúc':'Đang mở');
    $('detailTasks').replaceChildren();
    item.tasks.forEach(task=>{
      const box=node('div',undefined,'task-step');
      box.append(node('strong',task.agent),badge(task.state));
      $('detailTasks').append(box);
    });
    $('detailMessages').replaceChildren();
    item.messages.forEach(message=>{
      const box=node('div',undefined,'timeline-item');
      box.append(node('strong',message.sender),node('time',date(message.created)),node('p',message.text));
      $('detailMessages').append(box);
    });
    const closed=item.state==='cancelled';
    $('replyForm').hidden=closed;
    $('cancelConversation').hidden=item.state!=='active';
    $('replyText').value='';
    $('detailDialog').showModal();
  } catch (e) {toast(e.message,true);}
}
async function mutate(action){
  if (state.mutating) throw Error('Đang gửi yêu cầu khác, hãy thử lại.');
  state.mutating=true;
  try {
    // Never silently skip a write while the 12-second background refresh is running.
    const result=await action();
    await refreshData();
    return result;
  } finally {state.mutating=false;}
}

$('loginForm').addEventListener('submit',async event=>{
  event.preventDefault();
  const button=event.currentTarget.querySelector('button');
  button.disabled=true;
  $('loginError').textContent='';
  try{
    const result=await api('/login',{method:'POST',data:{password:$('password').value},login:true});
    state.csrf=result.csrfToken;
    showDashboard();
    await refresh();
  }catch(e){$('loginError').textContent=e.message;}
  finally{button.disabled=false;}
});
$('logout').addEventListener('click',async()=>{
  try {await api('/logout',{method:'POST'});} catch {}
  logOutView();
});
document.querySelectorAll('[data-page]').forEach(button=>button.addEventListener('click',()=>navigate(button.dataset.page)));
document.querySelectorAll('[data-create]').forEach(button=>button.addEventListener('click',()=>{$('createDialog').showModal();$('taskText').focus();}));
document.querySelectorAll('[data-close]').forEach(button=>button.addEventListener('click',()=>button.closest('dialog').close()));
$('taskFilter').addEventListener('change',renderConversations);
$('createForm').addEventListener('submit',async event=>{
  event.preventDefault();
  const target=$('target').value,text=$('taskText').value.trim();
  if (!text) return;
  try{
    await mutate(async()=>await api('/conversations',{method:'POST',data:{target,text}}));
    $('createDialog').close();$('taskText').value='';
    toast('Đã tạo nhiệm vụ thành công');navigate('tasks');
  }catch(e){toast(e.message,true);}
});
$('replyForm').addEventListener('submit',async event=>{
  event.preventDefault();
  const target=$('replyTarget').value,text=$('replyText').value.trim(),id=state.selected;
  if (!id||!text)return;
  try{
    await mutate(async()=>await api('/conversations/'+encodeURIComponent(id)+'/reply',{method:'POST',data:{target,text}}));
    $('detailDialog').close();
    toast('Đã giao nhiệm vụ tiếp');
  }catch(e){toast(e.message,true);}
});
$('cancelConversation').addEventListener('click',async()=>{
  if (!state.selected||!confirm('Hủy các nhiệm vụ còn chờ hoặc đang xử lý trong hội thoại này?'))return;
  try{
    await mutate(async()=>await api('/conversations/'+encodeURIComponent(state.selected)+'/cancel',{method:'POST',data:{}}));
    $('detailDialog').close();toast('Đã hủy nhiệm vụ');
  }catch(e){toast(e.message,true);}
});
async function loadMore(){
  try {await list({append:true});}catch(e){toast(e.message,true);}
}
$('loadMore').addEventListener('click',loadMore);
$('historyLoadMore').addEventListener('click',loadMore);
(async()=>{
  try{
    const result=await api('/me');
    state.csrf=result.csrfToken;
    showDashboard();
    await refresh();
  }catch{logOutView();}
})();
