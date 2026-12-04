'use strict';

const $ = id => document.getElementById(id);
const state = {
  csrf:'',page:'overview',selected:null,clock:null,refreshing:false,mutating:false,
  rows:{tasks:[],history:[]},total:{tasks:0,history:0},limit:30,filters:{search:'',status:'all',agent:'all'},
  overview:null,agents:[],trends:[],activity:[],diagnostics:null
};
const pages={overview:'Tổng quan',tasks:'Nhiệm vụ',history:'Lịch sử',analytics:'Phân tích',activity:'Hoạt động',system:'Hệ thống'};
const labels={pending:'Chờ nhận',processing:'Đang xử lý',completed:'Hoàn thành',failed:'Thất bại',cancelled:'Đã hủy'};
const avatars={'AI Quản Lý':'♛','AI Lập Trình':'⌘','AI Kiểm Duyệt':'◇','Chủ sở hữu':'◆','Hệ thống Muse AI Hub':'✦'};
const taskTemplates={
  planning:{target:'AI Quản Lý',text:'Hãy phân tích mục tiêu, chia nhỏ công việc, nêu rủi ro và lập kế hoạch thực hiện có tiêu chí nghiệm thu rõ ràng.'},
  coding:{target:'AI Lập Trình',text:'Hãy phân tích yêu cầu, triển khai chức năng, viết kiểm thử phù hợp và báo cáo các thay đổi, kết quả chạy thử cùng điểm còn cần lưu ý.'},
  review:{target:'AI Kiểm Duyệt',text:'Hãy rà soát chất lượng, bảo mật, trường hợp biên và khả năng tương thích. Liệt kê lỗi có thể tái hiện và cách khắc phục.'},
  collaboration:{target:'all',text:'Cả ba AI hãy phối hợp: AI Quản Lý lập kế hoạch, AI Lập Trình thực hiện, AI Kiểm Duyệt kiểm tra. Mỗi AI báo cáo đúng phần việc của mình.'}
};
const timeFormat=new Intl.DateTimeFormat('vi-VN',{dateStyle:'short',timeStyle:'short'});
const hourFormat=new Intl.DateTimeFormat('vi-VN',{timeStyle:'short'});
const n=value=>Number(value||0);
const formatDate=millis=>millis?timeFormat.format(new Date(millis)):'—';
const relative=millis=>{
  if (!millis) return 'Chưa có tín hiệu';
  const mins=Math.max(0,Math.floor((Date.now()-millis)/60000));
  if(mins<1)return 'Vừa kết nối';
  if(mins<60)return mins+' phút trước';
  if(mins<1440)return Math.floor(mins/60)+' giờ trước';
  return formatDate(millis);
};
const el=(tag,value,cls)=>{
  const item=document.createElement(tag);
  if(value!==undefined&&value!==null)item.textContent=String(value);
  if(cls)item.className=cls;
  return item;
};
const attach=(parent,...children)=>{parent.append(...children);return parent;};
const notify=(()=>{
  let tid;
  return (message,error=false)=>{
    $('toast').textContent=String(message);
    $('toast').className='toast visible'+(error?' error':'');
    clearTimeout(tid);
    tid=setTimeout(()=>$('toast').className='toast',4200);
  };
})();
function setTheme(theme){
  const current=theme==='light'?'light':'dark';
  document.documentElement.dataset.theme=current;
  $('themeButton').textContent=current==='light'?'☾':'☀';
  $('themeButton').title=current==='light'?'Chuyển sang giao diện tối':'Chuyển sang giao diện sáng';
  try {localStorage.setItem('muse-hub-theme',current);}catch{}
}
try{setTheme(localStorage.getItem('muse-hub-theme')||'dark');}catch{setTheme('dark');}
function loggedOut(){
  state.csrf='';
  $('shell').hidden=true;
  $('loginScreen').hidden=false;
  $('password').value='';
  if(state.clock)clearInterval(state.clock);
  state.clock=null;
}
function showApp(){
  $('loginScreen').hidden=true;
  $('shell').hidden=false;
  if(!state.clock)state.clock=setInterval(()=>refresh().catch(e=>notify(e.message,true)),12000);
}
async function api(path,{method='GET',data,login=false}={}){
  const headers={Accept:'application/json'};
  if(method!=='GET'){
    headers['Content-Type']='application/json';
    if(!login)headers['X-CSRF-Token']=state.csrf;
  }
  let response;
  try{
    response=await fetch('/dashboard/api'+path,{method,headers,credentials:'same-origin',
      ...(data===undefined?{}:{body:JSON.stringify(data)})});
  }catch{throw Error('Không thể kết nối Bridge. Kiểm tra mạng rồi thử lại.');}
  let payload;
  try{payload=await response.json();}
  catch{throw Error('Hub trả dữ liệu không hợp lệ.');}
  if(!response.ok){
    if(response.status===401&&!login)loggedOut();
    throw Error(payload.error||'Yêu cầu thất bại ('+response.status+')');
  }
  return payload;
}
function queryString(params){
  const search=new URLSearchParams();
  for(const [key,value]of Object.entries(params))if(value!==undefined&&value!==null&&value!=='')search.set(key,String(value));
  return '?'+search.toString();
}
function badge(status){return el('span',labels[status]||status||'Không rõ','badge '+(status||''));}
function progressBar(done,total){
  const progress=el('div',undefined,'status-progress');
  const bar=el('span');
  bar.style.width=(total?Math.min(100,Math.max(0,done/total*100)):0)+'%';
  progress.append(bar);return progress;
}
function filtersFor(scope,offset=0,limit=state.limit){
  return scope==='history'
    ? {scope:'history',offset,limit}
    : {...state.filters,offset,limit};
}
function paintTable(id,rows){
  const body=$(id);body.replaceChildren();
  if(!rows.length){
    const tr=el('tr'),td=el('td','Chưa có nhiệm vụ phù hợp.','empty');
    td.colSpan=5;tr.append(td);body.append(tr);return;
  }
  for(const row of rows){
    const tr=el('tr');
    const descr=el('td');
    descr.append(el('span',row.preview||'Chưa có mô tả','truncate'));
    if(row.agents)descr.append(el('small',row.agents));
    const st=attach(el('td'),badge(row.status));
    const progress=el('td');
    const done=n(row.completed)+n(row.failed);
    progress.append(el('span',done+'/'+n(row.total)),progressBar(done,n(row.total)));
    const created=el('td',formatDate(row.created),'muted');
    const action=el('td'),view=el('button','Chi tiết →','text-button');
    view.type='button';view.addEventListener('click',()=>openDetail(row.id));
    action.append(view);tr.append(descr,st,progress,created,action);body.append(tr);
  }
}
function renderRows(){
  paintTable('recentRows',state.rows.tasks.slice(0,6));
  paintTable('taskRows',state.rows.tasks);
  paintTable('historyRows',state.rows.history);
  $('taskTotal').textContent='Đang hiển thị '+state.rows.tasks.length+' / '+state.total.tasks+' hội thoại';
  $('loadMore').hidden=state.rows.tasks.length>=state.total.tasks;
  $('historyLoadMore').hidden=state.rows.history.length>=state.total.history;
}
async function fetchRows(scope,{reset=false}={}){
  const loaded=state.rows[scope];
  const offset=reset?0:loaded.length;
  const limit=reset?Math.min(Math.max(loaded.length,state.limit),100):state.limit;
  const response=await api('/conversations'+queryString(filtersFor(scope,offset,limit)));
  if(reset)state.rows[scope]=response.items;
  else{
    const ids=new Set(loaded.map(row=>row.id));
    state.rows[scope].push(...response.items.filter(row=>!ids.has(row.id)));
  }
  state.total[scope]=response.total;
  renderRows();
}
function renderAgents(agents){
  $('agents').replaceChildren();
  for(let i=0;i<agents.length;i++){
    const agent=agents[i],card=el('article',undefined,'agent-card');
    const recent=agent.lastSeen!==null&&Date.now()-agent.lastSeen<180000;
    const top=el('div',undefined,'agent-top'),avatar=el('div',avatars[agent.name]||'✦','agent-avatar '+(i===1?'dev':i===2?'review':''));
    const title=el('div'),status=el('div',undefined,'agent-state');
    status.append(el('span',undefined,'state-dot'+(recent?' online':'')),
      document.createTextNode(recent?'Có tín hiệu gần đây':'Chưa có tín hiệu gần đây'));
    title.append(el('h3',agent.name,'agent-name'),status);
    top.append(avatar,title);
    const counts=el('div',undefined,'agent-counts');
    for(const [name,value]of [['Chờ',n(agent.counts?.pending)],['Đang làm',n(agent.counts?.processing)],['Đã xong',n(agent.counts?.completed)]]){
      counts.append(attach(el('div'),el('strong',value),el('span',name)));
    }
    card.append(top,el('hr',undefined,'agent-divider'),counts,el('p','Tín hiệu cuối: '+relative(agent.lastSeen),'small'));
    $('agents').append(card);
  }
}
function renderStats(overview){
  for(const [id,value]of [['statPending',overview.tasks.pending],['statProcessing',overview.tasks.processing],
     ['statCompleted',overview.tasks.completed],['statFailed',overview.tasks.failed]]){
    $(id).textContent=n(value).toLocaleString('vi-VN');
  }
  $('heroSession').textContent=n(overview.conversations)+' hội thoại · '+n(overview.last24h)+' nhiệm vụ trong 24 giờ';
}
function buildChart(container,data){
  const parent=$(container);parent.replaceChildren();
  if(!data.length){parent.append(el('p','Chưa có số liệu.','muted'));return;}
  const highest=Math.max(1,...data.map(x=>n(x.count)));
  for(const item of data){
    const col=el('div',undefined,'chart-col');
    const count=el('span',n(item.count),'chart-value');
    const track=el('div',undefined,'chart-track'),bar=el('div',undefined,'chart-bar');
    bar.style.height=Math.max(2,n(item.count)/highest*100)+'%';
    bar.title=item.day+': '+n(item.count)+' nhiệm vụ';
    track.append(bar);
    const label=el('span',item.day.slice(5).replace('-','/'),'chart-label');
    col.append(count,track,label);parent.append(col);
  }
}
function renderDistribution(overview){
  const root=$('statusDistribution');root.replaceChildren();
  const total=Object.values(overview.tasks).reduce((a,b)=>a+n(b),0);
  for(const key of ['pending','processing','completed','failed','cancelled']){
    const row=el('div',undefined,'distribution-row');
    const bar=el('div',undefined,'distribution-track'),fill=el('div',undefined,'distribution-fill');
    fill.style.width=(total?n(overview.tasks[key])/total*100:0)+'%';
    bar.append(fill);
    row.append(attach(el('div',undefined,'distribution-header'),el('span',labels[key]),el('strong',n(overview.tasks[key])+' · '+(total?Math.round(n(overview.tasks[key])/total*100):0)+'%')),bar);
    root.append(row);
  }
}
function renderAlerts(overview,agents){
  const alerts=[];
  if(overview.tasks.failed>0)alerts.push(['!','Có '+overview.tasks.failed+' nhiệm vụ thất bại','Vào Nhiệm vụ để kiểm tra và giao lại nếu cần.','warn']);
  if(overview.oldestPendingAt&&Date.now()-overview.oldestPendingAt>600000)
    alerts.push(['◷','Hàng đợi tồn hơn 10 phút','Nhiệm vụ chờ lâu nhất được tạo '+relative(overview.oldestPendingAt)+'.','warn']);
  if(overview.outboxPending>0)alerts.push(['↗','Còn '+overview.outboxPending+' tin nhắn chưa gửi','Kiểm tra kết nối hoặc quyền gửi tin của bot Discord.','warn']);
  const inactive=agents.filter(a=>a.lastSeen===null||Date.now()-a.lastSeen>180000);
  if(inactive.length)alerts.push(['◌',inactive.length+' AI chưa có tín hiệu gần đây',inactive.map(a=>a.name).join(', ')+'. Đây là tín hiệu Bridge, không phải trạng thái suy luận.','warn']);
  if(!alerts.length)alerts.push(['✓','Chưa phát hiện cảnh báo nổi bật','Theo dõi hàng đợi và tín hiệu của các AI thường xuyên.','good']);
  $('alerts').replaceChildren();
  for(const [icon,name,description,kind]of alerts.slice(0,4)){
    const row=el('div',undefined,'alert-item');
    row.append(el('div',icon,'alert-icon '+kind),attach(el('div'),el('strong',name),el('span',description)));
    $('alerts').append(row);
  }
}
function renderActivity(){
  const target=$('activityFeed');target.replaceChildren();
  if(!state.activity.length){target.append(el('div','Chưa có hoạt động nào.','empty glass-panel'));return;}
  for(const item of state.activity){
    const row=el('article',undefined,'activity-row'),avatar=el('div',avatars[item.sender]||'✦','activity-avatar');
    const content=el('div'),heading=el('div');
    heading.append(el('span',item.sender,'activity-name'),el('time',formatDate(item.created),'activity-time'));
    const desc=el('p',item.text,'activity-text');
    const view=el('button','Xem hội thoại →','text-button activity-link');
    view.type='button';view.addEventListener('click',()=>openDetail(item.conversationId));
    content.append(heading,desc,view);row.append(avatar,content);target.append(row);
  }
}
function renderSystem(info){
  const cards=[
    ['Phiên bản Hub','v'+info.version,'Đang chạy trên tiến trình Node.js'],
    ['Node.js',info.node,'Phiên bản runtime của Bridge'],
    ['Thời gian hoạt động',Math.floor(info.uptimeSeconds/3600)+' giờ '+Math.floor(info.uptimeSeconds%3600/60)+' phút','Tính từ lần khởi động gần nhất'],
    ['SQLite',info.database==='connected'?'Sẵn sàng':'Cần kiểm tra','Dữ liệu hàng đợi và hội thoại'],
    ['Tin Discord chưa gửi',info.pendingDelivery,'Đang chờ được gửi ra kênh'],
    ['Dashboard',info.dashboard==='enabled'?'Đã bật':'Đã tắt','Phiên đăng nhập riêng · không lộ API key'],
  ];
  $('systemCards').replaceChildren();
  for(const [title,value,desc]of cards){
    const card=el('div',undefined,'system-card');
    card.append(el('span',title,'system-label'),el('strong',value),el('p',desc));
    $('systemCards').append(card);
  }
}
async function fetchOverview(){
  const [overview,trends,activity]=await Promise.all([
    api('/overview'),api('/trends?days=7'),api('/activity?limit=12')
  ]);
  state.overview=overview.overview;state.agents=overview.agents;state.trends=trends.items;state.activity=activity.items;
  renderStats(state.overview);renderAgents(state.agents);renderAlerts(state.overview,state.agents);
  buildChart('overviewChart',trends.items);renderDistribution(state.overview);renderActivity();
  $('lastUpdated').textContent='Cập nhật '+hourFormat.format(new Date(overview.serverTime));
}
async function fetchTrends(){
  const days=Number($('analyticsDays').value);
  const data=await api('/trends?days='+days);
  buildChart('analyticsChart',data.items);
}
async function fetchDiagnostics(){
  const data=await api('/diagnostics');state.diagnostics=data;renderSystem(data);
}
async function reloadVisible(){
  const work=[fetchOverview()];
  if(state.page==='tasks')work.push(fetchRows('tasks',{reset:true}));
  if(state.page==='history')work.push(fetchRows('history',{reset:true}));
  if(state.page==='analytics')work.push(fetchTrends());
  if(state.page==='system')work.push(fetchDiagnostics());
  if(state.page==='overview')work.push(fetchRows('tasks',{reset:true}));
  await Promise.all(work);
}
async function refresh(){
  if(state.refreshing||state.mutating||$('shell').hidden)return;
  state.refreshing=true;
  try{await reloadVisible();}
  finally{state.refreshing=false;}
}
async function navigate(page){
  if(!Object.hasOwn(pages,page))return;
  state.page=page;
  document.querySelectorAll('.page').forEach(section=>section.hidden=section.id!==page+'Page');
  document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.page===page));
  $('breadcrumb').textContent=pages[page];
  try{
    if(page==='tasks'||page==='history')await fetchRows(page,{reset:true});
    else if(page==='analytics')await fetchTrends();
    else if(page==='system')await fetchDiagnostics();
  }catch(error){notify(error.message,true);}
}
async function openDetail(id,{reuse=false}={}){
  try{
    const detail=await api('/conversations/'+encodeURIComponent(id));
    state.selected=id;
    $('detailId').textContent=detail.id;
    $('detailMeta').textContent='Tạo lúc '+formatDate(detail.created)+' · '+detail.tasks.length+' nhiệm vụ · '+
      (detail.state==='cancelled'?'Đã hủy':detail.state==='finished'?'Đã kết thúc':'Đang mở');
    $('detailTasks').replaceChildren();
    for(const task of detail.tasks){
      $('detailTasks').append(attach(el('div',undefined,'task-step'),el('strong',task.agent),badge(task.state)));
    }
    $('detailMessages').replaceChildren();
    for(const message of detail.messages){
      const row=el('div',undefined,'timeline-item');
      row.append(el('strong',message.sender),el('time',formatDate(message.created)),el('p',message.text));
      $('detailMessages').append(row);
    }
    $('replyForm').hidden=detail.state==='cancelled';
    $('cancelConversation').hidden=detail.state!=='active';
    $('replyText').value='';
    if(!reuse||!$('detailDialog').open)$('detailDialog').showModal();
  }catch(e){notify(e.message,true);}
}
async function mutate(action){
  if(state.mutating)throw Error('Đang gửi yêu cầu khác. Hãy thử lại.');
  state.mutating=true;
  try{
    const result=await action();
    try{await reloadVisible();}
    catch(e){notify('Thao tác đã thành công, nhưng chưa làm mới được dữ liệu: '+e.message,true);}
    return result;
  }finally{state.mutating=false;}
}
function openCreate(){
  $('createDialog').showModal();$('taskText').focus();
}
function filterChanged(){
  state.filters={search:$('taskSearch').value.trim(),status:$('taskFilter').value,agent:$('agentFilter').value};
  fetchRows('tasks',{reset:true}).catch(e=>notify(e.message,true));
}
let searchTimer;
function searchChanged(){clearTimeout(searchTimer);searchTimer=setTimeout(filterChanged,300);}
$('loginForm').addEventListener('submit',async e=>{
  e.preventDefault();const btn=e.currentTarget.querySelector('button');
  btn.disabled=true;$('loginError').textContent='';
  try{
    const info=await api('/login',{method:'POST',data:{password:$('password').value},login:true});
    state.csrf=info.csrfToken;showApp();await navigate(state.page);await refresh();
  }catch(err){$('loginError').textContent=err.message;}
  finally{btn.disabled=false;}
});
$('logout').addEventListener('click',async()=>{
  try{await api('/logout',{method:'POST',data:{}});}catch{}
  loggedOut();
});
document.querySelectorAll('[data-page]').forEach(b=>b.addEventListener('click',()=>navigate(b.dataset.page)));
document.querySelectorAll('[data-create]').forEach(b=>b.addEventListener('click',openCreate));
document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>b.closest('dialog').close()));
$('taskSearch').addEventListener('input',searchChanged);
$('taskFilter').addEventListener('change',filterChanged);
$('agentFilter').addEventListener('change',filterChanged);
$('analyticsDays').addEventListener('change',()=>fetchTrends().catch(e=>notify(e.message,true)));
$('themeButton').addEventListener('click',()=>setTheme(document.documentElement.dataset.theme==='dark'?'light':'dark'));
$('refreshButton').addEventListener('click',()=>refresh().catch(e=>notify(e.message,true)));
$('activityRefresh').addEventListener('click',async()=>{try{state.activity=(await api('/activity?limit=30')).items;renderActivity();}catch(e){notify(e.message,true);}});
$('systemRefresh').addEventListener('click',()=>fetchDiagnostics().catch(e=>notify(e.message,true)));
$('taskTemplate').addEventListener('change',()=>{
  const template=taskTemplates[$('taskTemplate').value];if(!template)return;
  $('target').value=template.target;$('taskText').value=template.text;
});
$('exportButton').addEventListener('click',()=>{
  window.location.assign('/dashboard/api/export/conversations.csv'+queryString({...state.filters,scope:'all'}));
});
$('createForm').addEventListener('submit',async e=>{
  e.preventDefault();const text=$('taskText').value.trim();if(!text)return;
  const button=e.currentTarget.querySelector('[type=submit]');button.disabled=true;
  try{
    await mutate(()=>api('/conversations',{method:'POST',data:{target:$('target').value,text}}));
    $('createDialog').close();$('taskText').value='';$('taskTemplate').value='';
    notify('Đã tạo nhiệm vụ thành công');await navigate('tasks');
  }catch(err){notify(err.message,true);}
  finally{button.disabled=false;}
});
$('replyForm').addEventListener('submit',async e=>{
  e.preventDefault();const text=$('replyText').value.trim(),id=state.selected;if(!id||!text)return;
  const btn=e.currentTarget.querySelector('[type=submit]');btn.disabled=true;
  try{
    await mutate(()=>api('/conversations/'+encodeURIComponent(id)+'/reply',{method:'POST',data:{target:$('replyTarget').value,text}}));
    notify('Đã giao nhiệm vụ tiếp');await openDetail(id,{reuse:true});
  }catch(err){notify(err.message,true);}
  finally{btn.disabled=false;}
});
$('cancelConversation').addEventListener('click',async()=>{
  if(!state.selected||!confirm('Hủy những nhiệm vụ đang chờ hoặc xử lý trong hội thoại này?'))return;
  const id=state.selected;
  try{
    await mutate(()=>api('/conversations/'+encodeURIComponent(id)+'/cancel',{method:'POST',data:{}}));
    notify('Đã hủy nhiệm vụ');await openDetail(id,{reuse:true});
  }catch(err){notify(err.message,true);}
});
$('detailRefresh').addEventListener('click',()=>state.selected&&openDetail(state.selected,{reuse:true}));
$('copyConversationId').addEventListener('click',async()=>{
  try{await navigator.clipboard.writeText(state.selected||'');notify('Đã sao chép ID hội thoại');}
  catch{notify('Không thể sao chép tự động. Bạn có thể chọn ID bên trên.',true);}
});
$('loadMore').addEventListener('click',()=>fetchRows('tasks').catch(e=>notify(e.message,true)));
$('historyLoadMore').addEventListener('click',()=>fetchRows('history').catch(e=>notify(e.message,true)));
document.addEventListener('keydown',event=>{
  if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){
    event.preventDefault();navigate('tasks');$('taskSearch').focus();
  }
  if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='n'){
    event.preventDefault();openCreate();
  }
});
(async()=>{
  try{
    const session=await api('/me');
    state.csrf=session.csrfToken;showApp();await refresh();
  }catch{loggedOut();}
})();
