'use strict';
const $=id=>document.getElementById(id);
const NS='http://www.w3.org/2000/svg';
const pages={overview:'Tổng quan',tasks:'Nhiệm vụ',history:'Lịch sử',agents:'Đội ngũ AI',activity:'Hoạt động',analytics:'Phân tích',system:'Hệ thống',workspace:'Không gian AI'};
const statuses={pending:'Đang chờ',processing:'Đang xử lý',completed:'Hoàn thành',failed:'Thất bại',cancelled:'Đã hủy'};
const priorities={low:'Thấp',normal:'Bình thường',high:'Cao'};
const agentInfo={
 'AI Quản Lý':{role:'Điều phối & chiến lược',desc:'Lên kế hoạch, phân công và điều phối công việc giữa các thành viên.',icon:'crown'},
 'AI Lập Trình':{role:'Kỹ thuật & phát triển',desc:'Viết code, xử lý lỗi và triển khai những yêu cầu kỹ thuật.',icon:'code'},
 'AI Kiểm Duyệt':{role:'Chất lượng & phản biện',desc:'Kiểm tra chức năng, rà soát chất lượng, bảo mật và kết quả.',icon:'shield'}
};
const templates={
 planning:{target:'AI Quản Lý',title:'Lập kế hoạch',text:'Hãy phân tích mục tiêu, chia nhỏ công việc, nêu rủi ro, thứ tự thực hiện và tiêu chí nghiệm thu.'},
 coding:{target:'AI Lập Trình',title:'Phát triển chức năng',text:'Hãy phân tích yêu cầu, triển khai code phù hợp, thực hiện kiểm thử và báo cáo những thay đổi.'},
 review:{target:'AI Kiểm Duyệt',title:'Kiểm duyệt chất lượng',text:'Hãy rà soát chức năng, trường hợp biên, bảo mật, khả năng tương thích và tổng hợp vấn đề cần khắc phục.'},
 collaboration:{target:'all',title:'Hợp tác nhóm AI',text:'AI Quản Lý lập kế hoạch, AI Lập Trình triển khai và AI Kiểm Duyệt kiểm thử. Hãy phối hợp và báo cáo kết quả rõ ràng.'}
};
const state={csrf:'',page:'overview',theme:'light',view:'list',overview:null,agents:[],activity:[],diagnostics:null,
 rows:{tasks:[],history:[]},totals:{tasks:0,history:0},requests:{tasks:0,history:0},selectedTasks:new Set(),
 filters:{search:'',status:'all',agent:'all',priority:'all',pinned:'all',sort:'recent'},
 detail:null,detailTab:'messages',timer:null,refreshing:false,mutating:false};
const dateFmt=new Intl.DateTimeFormat('vi-VN',{dateStyle:'short',timeStyle:'short'});
const hourFmt=new Intl.DateTimeFormat('vi-VN',{hour:'2-digit',minute:'2-digit'});
const num=v=>Number(v||0);
const date=v=>v?dateFmt.format(new Date(v)):'—';
const relative=v=>{if(!v)return 'Chưa có tín hiệu';const m=Math.max(0,Math.floor((Date.now()-v)/60000));return m<1?'Vừa xong':m<60?m+' phút trước':m<1440?Math.floor(m/60)+' giờ trước':date(v);};
const shorten=(v,n=95)=>{const t=String(v||'').replace(/\s+/g,' ').trim();return t.length>n?t.slice(0,n-1)+'…':t;};
const titleOf=r=>shorten(r.title||r.preview||'Hội thoại chưa có tiêu đề',85);
function el(tag,text,cls){const e=document.createElement(tag);if(text!==undefined&&text!==null)e.textContent=String(text);if(cls)e.className=cls;return e;}
function icon(name){const e=document.createElementNS(NS,'svg'),u=document.createElementNS(NS,'use');e.setAttribute('class','ico');e.setAttribute('aria-hidden','true');u.setAttribute('href','#i-'+name);e.append(u);return e;}
function node(parent,...children){parent.append(...children);return parent;}
function btn(text,handler,cls='link-btn',symbol=null){const b=el('button',undefined,cls);b.type='button';if(symbol)b.append(icon(symbol));b.append(document.createTextNode(text));if(handler)b.addEventListener('click',handler);return b;}
function badge(status){return el('span',statuses[status]||status||'—','pill '+(Object.hasOwn(statuses,status)?status:'pill-neutral'));}
function prio(v){return el('span',priorities[v]||'Bình thường','priority '+(priorities[v]?v:'normal'));}
function query(data){const u=new URLSearchParams();for(const [k,v] of Object.entries(data))if(v!==undefined&&v!==null&&v!=='')u.set(k,String(v));return '?'+u.toString();}
let toastTimer;
function toast(message,err=false){$('toast').textContent=String(message);$('toast').className='toast visible'+(err?' error':'');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').className='toast',4600);}
function theme(value){state.theme=value==='dark'?'dark':'light';document.documentElement.dataset.theme=state.theme;$('themeButton').querySelector('use').setAttribute('href','#i-'+(state.theme==='dark'?'sun':'moon'));$('themeButton').title=state.theme==='dark'?'Bật giao diện sáng':'Bật giao diện tối';try{localStorage.setItem('muse-hub-theme',state.theme);}catch{}}
try{theme(localStorage.getItem('muse-hub-theme')||'light');}catch{theme('light');}
function logoutView(){window.museWorkspace?.reset();state.selectedTasks.clear();document.querySelectorAll('dialog[open]').forEach(d=>d.close());state.csrf='';$('shell').hidden=true;$('loginScreen').hidden=false;$('password').value='';if(state.timer)clearInterval(state.timer);state.timer=null;}
function loginView(){$('shell').hidden=false;$('loginScreen').hidden=true;if(!state.timer)state.timer=setInterval(()=>refresh().catch(e=>toast(e.message,true)),12000);}
async function api(path,{method='GET',data,login=false}={}){const headers={Accept:'application/json'};if(method!=='GET'){headers['Content-Type']='application/json';if(!login)headers['X-CSRF-Token']=state.csrf;}let response;try{response=await fetch('/dashboard/api'+path,{method,headers,credentials:'same-origin',...(data===undefined?{}:{body:JSON.stringify(data)})});}catch{throw Error('Không kết nối được với Bridge. Hãy thử lại.');}let result;try{result=await response.json();}catch{throw Error('Dữ liệu Hub trả về không hợp lệ.');}if(!response.ok){if(response.status===401&&!login)logoutView();throw Error(result.error||'Yêu cầu thất bại ('+response.status+')');}return result;}
async function exportCsv(scope='all'){try{const filters=scope==='history'?{scope:'history'}:scope==='filtered'?state.filters:{};const res=await fetch('/dashboard/api/export/conversations.csv'+query(filters),{credentials:'same-origin'});if(!res.ok){if(res.status===401)logoutView();throw Error('Không thể xuất CSV ('+res.status+')');}const url=URL.createObjectURL(await res.blob()),a=el('a');a.href=url;a.download='muse-hub-'+new Date().toISOString().slice(0,10)+'.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);toast('Đã xuất báo cáo CSV.');}catch(e){toast(e.message,true);}}
function agentNames(value){return String(value||'').split(',').map(x=>x.trim()).filter(Boolean);}
function makeRow(row,selectable=false){const tr=el('tr'),c1=el('td');const title=el('span',titleOf(row),'task-name');if(row.pinned)title.prepend(el('span','◆','pin-mini'));c1.append(title);if(row.title)c1.append(el('span',shorten(row.preview,80),'task-preview'));
 const c2=el('td'),names=agentNames(row.agents);c2.append(el('span',names[0]||'—','task-agent'));if(names.length>1)c2.append(el('span','+'+(names.length-1)+' AI khác','task-agent-more'));
 const c3=node(el('td'),badge(row.status)),c4=node(el('td'),prio(row.priority)),c5=el('td',date(row.created),'muted');
 const c6=el('td'),view=el('button',undefined,'row-action');view.type='button';view.title='Xem chi tiết';view.setAttribute('aria-label','Xem chi tiết '+titleOf(row));view.append(icon('chevron'));view.addEventListener('click',()=>openDetail(row.id));const controls=el('div',undefined,'row-controls');controls.append(view,deleteControl(row));c6.append(controls);if(selectable)tr.append(node(el('td',undefined,'selection-cell'),taskCheckbox(row)));tr.append(c1,c2,c3,c4,c5,c6);return tr;}
function table(id,rows){const body=$(id);body.replaceChildren();if(!rows.length){const td=el('td',undefined,'empty-state');td.colSpan=id==='taskRows'?7:6;td.append(icon('list'),el('div','Chưa có nhiệm vụ phù hợp.'));body.append(node(el('tr'),td));return;}rows.forEach(r=>body.append(makeRow(r,id==='taskRows')));}
function kanban(){const root=$('kanbanBoard');root.replaceChildren();for(const status of ['pending','processing','completed','failed','cancelled']){const rows=state.rows.tasks.filter(x=>x.status===status),col=el('section',undefined,'kanban-column'),head=el('div',undefined,'kanban-column-head');head.append(el('strong',statuses[status]),el('small',rows.length));col.append(head);if(!rows.length)col.append(el('div','Chưa có nhiệm vụ','kanban-empty'));for(const r of rows){const card=el('button',undefined,'kanban-task');card.type='button';card.append(prio(r.priority),el('strong',titleOf(r)),el('small',shorten(r.agents||'Không rõ AI',44)),el('small',date(r.created)));if(r.pinned)card.append(el('small','◆ Đã ghim'));card.addEventListener('click',()=>openDetail(r.id));const wrap=el('div',undefined,'kanban-entry');wrap.classList.add('selectable-kanban');wrap.append(card,taskCheckbox(r),deleteControl(r));col.append(wrap);}root.append(col);}}
function renderRows(){pruneTaskSelection();table('recentRows',state.rows.tasks.slice(0,6));table('taskRows',state.rows.tasks);table('historyRows',state.rows.history);$('taskTotal').textContent='Đang hiển thị '+state.rows.tasks.length+' / '+state.totals.tasks+' hội thoại';$('listSummary').textContent=state.rows.tasks.length+' / '+state.totals.tasks+' hội thoại';$('historyCount').textContent=state.rows.history.length+' / '+state.totals.history+' hội thoại';$('loadMore').hidden=state.rows.tasks.length>=state.totals.tasks;$('historyLoadMore').hidden=state.rows.history.length>=state.totals.history;if(state.view==='board')kanban();syncBulkControls();}
function listQuery(scope,limit,offset){return {...(scope==='history'?{scope:'history'}:state.filters),limit,offset};}
async function loadRows(scope,{reset=false,preserve=false}={}){const previous=state.rows[scope],seq=++state.requests[scope],limit=reset?Math.min(100,Math.max(30,preserve?previous.length:30)):30,offset=reset?0:previous.length;const data=await api('/conversations'+query(listQuery(scope,limit,offset)));if(state.requests[scope]!==seq)return;if(reset){if(preserve&&previous.length>limit){const ids=new Set(data.items.map(x=>x.id));state.rows[scope]=data.items.concat(previous.filter(x=>!ids.has(x.id)));}else state.rows[scope]=data.items;}else{const ids=new Set(previous.map(x=>x.id));state.rows[scope]=previous.concat(data.items.filter(x=>!ids.has(x.id)));}state.totals[scope]=data.total;renderRows();}
function setView(value){state.view=value==='board'?'board':'list';$('listContent').hidden=state.view!=='list';$('kanbanContent').hidden=state.view!=='board';for(const name of ['list','board']){const b=$(name+'View'),active=name===state.view;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));}if(state.view==='board')kanban();try{localStorage.setItem('muse-hub-task-view',state.view);}catch{}}
try{setView(localStorage.getItem('muse-hub-task-view')||'list');}catch{setView('list');}
function drawChart(id,data){const root=$(id);root.replaceChildren();if(!data?.length){root.append(el('span','Chưa có số liệu.'));return;}const max=Math.max(1,...data.map(x=>num(x.count)));for(const item of data){const col=el('div',undefined,'chart-col'),track=el('div',undefined,'chart-bar-track'),bar=el('div',undefined,'chart-bar');bar.style.height=Math.max(2,num(item.count)/max*100)+'%';bar.title=item.day+': '+num(item.count)+' nhiệm vụ';track.append(bar);col.append(el('span',num(item.count),'chart-num'),track,el('span',item.day.slice(5).replace('-','/'),'chart-date'));root.append(col);}}
function showStats(){if(!state.overview)return;for(const [id,key]of [['statPending','pending'],['statProcessing','processing'],['statCompleted','completed'],['statFailed','failed']])$(id).textContent=num(state.overview.tasks[key]).toLocaleString('vi-VN');const count=num(state.overview.tasks.pending),badge=$('navPending');badge.textContent=count;badge.hidden=!count;}
function agentCard(a,i,full=false){const info=agentInfo[a.name]||{role:'Thành viên',desc:'',icon:'users'},connection=presenceFresh?a.connection:'unknown',card=el('article',undefined,full?'agent-detail-card':'agent-card'),top=el('div',undefined,'agent-top'),avatar=el('div',undefined,'agent-avatar '+(i===1?'dev':i===2?'review':''));avatar.append(icon(info.icon));top.append(avatar,node(el('div'),el('h3',a.name),el('span',info.role,'role')));const status=presenceBadge(connection);const last=el('div',a.lastSeen===null?'Chưa từng kết nối':'Kết nối cuối: '+relative(a.lastSeen),'agent-last-seen');if(a.lastSeen!==null)last.title=date(a.lastSeen);card.append(top,status,last);if(full)card.append(el('p',info.desc));const counts=el('div',undefined,'agent-counts');for(const [label,value]of [['Chờ',a.counts?.pending],['Đang làm',a.counts?.processing],['Đã xong',a.counts?.completed]])counts.append(node(el('div'),el('strong',num(value)),el('small',label)));card.append(counts);if(full){card.append(btn('Xem nhiệm vụ',()=>{$('agentFilter').value=a.name;applyFilters();navigate('tasks').catch(e=>toast(e.message,true));},'btn btn-secondary','arrow'));}return card;}
let presenceFresh=false,overviewSequence=0;
function presenceBadge(connection){const mode=['online','offline'].includes(connection)?connection:'unknown',item=el('span',undefined,'presence-badge '+mode);item.append(el('span',undefined,'presence-dot'),document.createTextNode(mode==='online'?'Online':mode==='offline'?'Offline':'Chưa xác định'));return item;}
function renderPresence(){const online=state.agents.filter(a=>a.connection==='online').length,offline=state.agents.length-online;for(const id of ['overviewPresence','agentsPresence']){const root=$(id);root.replaceChildren();if(!presenceFresh){root.append(presenceBadge('unknown'));continue;}const on=presenceBadge('online'),off=presenceBadge('offline');on.append(document.createTextNode(' · '+online));off.append(document.createTextNode(' · '+offline));root.append(on,off);} $('sidebarPresence').textContent=presenceFresh?online+'/'+state.agents.length+' AI Online · '+offline+' Offline':'Chưa xác định trạng thái AI';}
function renderAgents(){renderPresence();for(const id of ['overviewAgents','agentsGrid'])$(id).replaceChildren();state.agents.forEach((a,i)=>{$('overviewAgents').append(agentCard(a,i));$('agentsGrid').append(agentCard(a,i,true));});}
function renderAlerts(){const data=state.overview,root=$('alertList');root.replaceChildren();if(!data)return;const alarms=[];if(num(data.tasks.failed))alarms.push(['alert','danger',data.tasks.failed+' nhiệm vụ thất bại','Mở danh sách nhiệm vụ để xem và giao lại nếu cần.']);if(data.oldestPendingAt&&Date.now()-data.oldestPendingAt>600000)alarms.push(['clock','warning','Hàng đợi lâu hơn 10 phút','Nhiệm vụ cũ nhất được tạo '+relative(data.oldestPendingAt)+'.']);if(num(data.outboxPending))alarms.push(['message','warning',data.outboxPending+' tin Discord chưa gửi','Kiểm tra bot và quyền gửi tin nhắn nếu kéo dài.']);const offline=state.agents.filter(a=>a.connection==='offline');if(!presenceFresh)alarms.push(['activity','warning','Chưa xác định kết nối AI','Dashboard chưa cập nhật được trạng thái Bridge.']);else if(offline.length)alarms.push(['activity','warning',offline.length+' AI Offline',offline.map(a=>a.name).join(', ')]);if(!alarms.length)alarms.push(['check','good','Chưa có cảnh báo nổi bật','Hàng đợi và kết nối hiện không có dấu hiệu bất thường.']);for(const [ic,level,text,desc]of alarms.slice(0,4)){const row=el('div',undefined,'alert-row'),symbol=el('span',undefined,'alert-symbol '+level);symbol.append(icon(ic));row.append(symbol,node(el('div'),el('strong',text),el('p',desc)));root.append(row);}const notice=$('overviewNotice');notice.hidden=!num(data.tasks.failed);notice.textContent=num(data.tasks.failed)?'Có '+data.tasks.failed+' nhiệm vụ thất bại cần kiểm tra.':'';}
function renderDistribution(){const root=$('statusDistribution');root.replaceChildren();if(!state.overview)return;const total=Object.values(state.overview.tasks).reduce((a,v)=>a+num(v),0);for(const key of ['pending','processing','completed','failed','cancelled']){const count=num(state.overview.tasks[key]),pct=total?Math.round(count/total*100):0,row=el('div',undefined,'distribution-row'),head=el('div',undefined,'distribution-top'),bar=el('div',undefined,'distribution-bar'),fill=el('span');fill.style.width=pct+'%';bar.append(fill);head.append(el('span',statuses[key]),el('strong',count+' · '+pct+'%'));row.append(head,bar);root.append(row);}}
function renderWorkload(){const root=$('agentWorkload');root.replaceChildren();const totals=state.agents.map(a=>Object.values(a.counts||{}).reduce((sum,c)=>sum+num(c),0)),max=Math.max(1,...totals);state.agents.forEach((a,i)=>{const bar=el('div',undefined,'workload-track'),fill=el('span');fill.style.width=totals[i]/max*100+'%';bar.append(fill);root.append(node(el('div',undefined,'workload-row'),el('strong',a.name),bar,el('span',totals[i]+' nhiệm vụ')));});}
function renderActivity(){const root=$('activityFeed');root.replaceChildren();if(!state.activity.length){root.append(el('div','Chưa có hoạt động nào được ghi.','empty-state'));return;}for(const a of state.activity){const row=el('article',undefined,'activity-row'),avatar=el('div',undefined,'activity-avatar'),info=el('div',undefined,'activity-info'),head=el('div',undefined,'activity-head');avatar.append(icon(agentInfo[a.sender]?.icon||(a.sender==='Chủ sở hữu'?'users':'message')));head.append(el('strong',a.sender),el('time',date(a.created)));info.append(head,el('p',shorten(a.text,620),'activity-text'),btn('Xem hội thoại',()=>openDetail(a.conversationId),'link-btn activity-link','arrow'));row.append(avatar,info);root.append(row);}}
function renderSystem(){const d=state.diagnostics;if(!d)return;const rows=[['Phiên bản','Muse Hub v'+d.version,'Phiên bản đang chạy'],['Node.js',d.node,'Môi trường thực thi'],['Uptime',Math.floor(d.uptimeSeconds/3600)+' giờ '+Math.floor(d.uptimeSeconds%3600/60)+' phút','Tính từ lần khởi động gần nhất'],['SQLite',d.database==='connected'?'Đã kết nối':'Cần kiểm tra','Cơ sở dữ liệu hàng đợi'],['Discord chưa gửi',d.pendingDelivery,'Tin nhắn đang chờ'],['Dashboard','Đã bật','Bảo vệ bằng phiên riêng']];const root=$('systemCards');root.replaceChildren();for(const [title,value,desc]of rows)root.append(node(el('article',undefined,'system-card'),el('small',title),el('strong',value),el('p',desc)));$('footerStatus').textContent=d.database==='connected'?'Bridge đang chạy':'Cần kiểm tra';}
async function overview(){const seq=++overviewSequence;let data,trends,act;try{[data,trends,act]=await Promise.all([api('/overview'),api('/trends?days=7'),api('/activity?limit=12')]);}catch(e){if(seq===overviewSequence){presenceFresh=false;renderAgents();renderAlerts();}throw e;}if(seq!==overviewSequence)return;presenceFresh=true;state.overview=data.overview;const wsCount=$('workspaceNoticeCount');wsCount.textContent=String(data.noticeCount||0);wsCount.hidden=!data.noticeCount;state.agents=data.agents;state.activity=act.items;showStats();renderAgents();renderAlerts();renderDistribution();renderWorkload();renderActivity();drawChart('overviewChart',trends.items);$('lastUpdated').textContent='Cập nhật '+hourFmt.format(new Date(data.serverTime));}
async function analytics(){const info=await api('/trends?days='+$('analyticsDays').value);drawChart('analyticsChart',info.items);}
async function diagnostics(){state.diagnostics=await api('/diagnostics');renderSystem();}
async function refresh(){if(state.refreshing||state.mutating||$('shell').hidden)return;state.refreshing=true;try{await overview();const jobs=[];if(state.page==='overview'||state.page==='tasks')jobs.push(loadRows('tasks',{reset:true,preserve:true}));if(state.page==='history')jobs.push(loadRows('history',{reset:true,preserve:true}));if(state.page==='analytics')jobs.push(analytics());if(state.page==='system')jobs.push(diagnostics());if(state.page==='workspace'&&window.museWorkspace)jobs.push(window.museWorkspace.refresh());await Promise.all(jobs);}finally{state.refreshing=false;}}
async function navigate(name){if(!Object.hasOwn(pages,name))return;state.page=name;$('breadcrumb').textContent=pages[name];document.querySelectorAll('.page').forEach(e=>e.hidden=e.id!==name+'Page');document.querySelectorAll('.nav-link').forEach(e=>e.classList.toggle('active',e.dataset.page===name));if(name==='tasks'||name==='history')await loadRows(name,{reset:true,preserve:true});if(name==='analytics')await analytics();if(name==='system')await diagnostics();if(name==='workspace'&&window.museWorkspace)await window.museWorkspace.refresh();}
const tabs={messages:'detailMessagesPane',tasks:'detailTasksPane',notes:'detailNotesPane'};
function setDetailTab(page){if(!Object.hasOwn(tabs,page))return;state.detailTab=page;for(const [name,id]of Object.entries(tabs))$(id).hidden=name!==page;document.querySelectorAll('[data-detail-tab]').forEach(b=>{const selected=b.dataset.detailTab===page;b.classList.toggle('active',selected);b.setAttribute('aria-selected',String(selected));});}
function taskState(d){return d.state==='cancelled'?'cancelled':d.tasks.some(t=>t.state==='processing')?'processing':d.tasks.some(t=>t.state==='pending')?'pending':d.tasks.some(t=>t.state==='failed')?'failed':'completed';}
async function openDetail(id,keepTab=false){try{const d=await api('/conversations/'+encodeURIComponent(id));state.detail=d;window.museWorkspace?.showAttachments(d.attachments||[]);$('detailId').textContent=d.id;$('detailHeading').textContent=shorten(d.meta?.title||d.messages[0]?.text||'Chi tiết hội thoại',70);$('detailStatus').className='pill '+taskState(d);$('detailStatus').textContent=statuses[taskState(d)];$('detailTitleInput').value=d.meta?.title||'';$('detailNoteInput').value=d.meta?.note||'';$('detailPriorityInput').value=d.meta?.priority||'normal';const pin=$('pinButton');pin.setAttribute('aria-pressed',String(Boolean(d.meta?.pinned)));pin.replaceChildren(icon('pin'),document.createTextNode(d.meta?.pinned?' Bỏ ghim':' Ghim'));$('cancelConversation').hidden=d.state!=='active';$('deleteConversation').hidden=d.state==='active';$('replyForm').hidden=d.state==='cancelled';$('detailMessages').replaceChildren();for(const m of d.messages){const av=el('div',undefined,'message-avatar'),heading=el('div',undefined,'message-head'),content=el('div',undefined,'message-content');av.append(icon(agentInfo[m.sender]?.icon||(m.sender==='Chủ sở hữu'?'users':'message')));heading.append(el('strong',m.sender),el('time',date(m.created)));content.append(heading,el('div',m.text,'message-body'));$('detailMessages').append(node(el('article',undefined,'message-item'),av,content));}$('detailTasks').replaceChildren();for(const t of d.tasks){const head=el('div',undefined,'task-step-head'),entry=el('div',undefined,'task-step');head.append(el('strong',t.agent),badge(t.state));entry.append(head,el('small','Số lần nhận: '+t.attempts));if(t.state==='failed')entry.append(btn('Chuẩn bị giao lại',()=>{$('replyTarget').value=t.agent;$('replyText').value=d.messages[0]?.text||'Hãy thực hiện lại nhiệm vụ và giải thích lỗi trước đó.';setDetailTab('messages');$('replyText').focus();},'link-btn','refresh'));$('detailTasks').append(entry);}setDetailTab(keepTab?state.detailTab:'messages');if(!$('detailDialog').open)$('detailDialog').showModal();}catch(e){toast(e.message,true);}}
async function mutate(action){if(state.mutating)throw Error('Một thao tác khác đang thực hiện.');state.mutating=true;syncBulkControls();try{const result=await action();try{await overview();await loadRows('tasks',{reset:true,preserve:true});if(state.page==='history')await loadRows('history',{reset:true,preserve:true});}catch(e){toast('Đã lưu thay đổi nhưng chưa tải lại: '+e.message,true);}return result;}finally{state.mutating=false;syncBulkControls();}}
function applyFilters(){state.selectedTasks.clear();state.filters={search:$('taskSearch').value.trim(),status:$('taskFilter').value,agent:$('agentFilter').value,priority:$('priorityFilter').value,sort:$('sortFilter').value,pinned:$('pinnedFilter').getAttribute('aria-pressed')==='true'?'true':'all'};state.rows.tasks=[];state.totals.tasks=0;renderRows();loadRows('tasks',{reset:true}).catch(e=>toast(e.message,true));}
function clearFilters(){$('taskSearch').value='';$('taskFilter').value='all';$('agentFilter').value='all';$('priorityFilter').value='all';$('sortFilter').value='recent';$('pinnedFilter').setAttribute('aria-pressed','false');applyFilters();}
let pendingDelete=null,bulkRequest=null;
const BULK_LIMIT=300;
function selectableRows(){return state.rows.tasks.filter(row=>!isActive(row));}
function pruneTaskSelection(){
  const eligible=new Set(selectableRows().map(r=>r.id));
  for(const id of state.selectedTasks)if(!eligible.has(id))state.selectedTasks.delete(id);
}
function taskCheckbox(row){
  const input=el('input',undefined,'bulk-check bulk-task-check');
  input.type='checkbox';input.dataset.taskId=row.id;input.checked=state.selectedTasks.has(row.id);
  input.disabled=isActive(row);input.setAttribute('aria-label',(input.disabled?'Hủy trước khi chọn: ':'Chọn nhiệm vụ: ')+titleOf(row));
  input.addEventListener('change',()=>{
    if(input.checked&&state.selectedTasks.size>=BULK_LIMIT&&!state.selectedTasks.has(row.id)){input.checked=false;toast('Mỗi lần chỉ chọn tối đa '+BULK_LIMIT+' nhiệm vụ.',true);return;}
    if(input.checked&&!isActive(row))state.selectedTasks.add(row.id);else state.selectedTasks.delete(row.id);
    syncBulkControls();
  });
  return input;
}
function syncBulkControls(){
  const eligible=selectableRows(),count=state.selectedTasks.size,select=$('selectLoadedTasks');
  select.disabled=state.mutating||eligible.length===0;
  select.checked=eligible.length>0&&eligible.every(r=>state.selectedTasks.has(r.id));
  select.indeterminate=count>0&&!select.checked;
  $('bulkSelectedCount').textContent='Đã chọn '+count;
  $('deleteSelectedTasks').disabled=state.mutating||count===0;
  $('deleteAllTasks').disabled=state.mutating;
  $('clearTaskSelection').disabled=state.mutating||count===0;
  document.querySelectorAll('.bulk-task-check').forEach(input=>{input.checked=state.selectedTasks.has(input.dataset.taskId);});
}
$('selectLoadedTasks').addEventListener('change',()=>{
  if($('selectLoadedTasks').checked){
    for(const row of selectableRows()){if(state.selectedTasks.size>=BULK_LIMIT)break;state.selectedTasks.add(row.id);}
    if(selectableRows().length>BULK_LIMIT)toast('Đã chọn tối đa '+BULK_LIMIT+' nhiệm vụ.');
  }else state.selectedTasks.clear();
  syncBulkControls();
});
$('clearTaskSelection').addEventListener('click',()=>{state.selectedTasks.clear();syncBulkControls();});
function syncBulkConfirm(){
  $('bulkDeleteConfirm').disabled=!bulkRequest||state.mutating||bulkRequest.loading||bulkRequest.blocked||
    (bulkRequest.mode==='all'&&$('bulkDeletePhrase').value.trim()!=='XÓA TẤT CẢ');
}
async function openBulkDelete(mode){
  if(state.mutating||$('bulkDeleteDialog').open||$('deleteDialog').open)return;
  pruneTaskSelection();syncBulkControls();
  const ids=[...state.selectedTasks];
  if(mode==='selected'&&!ids.length)return;
  const request={mode,ids,loading:mode==='all',blocked:false};
  bulkRequest=request;
  $('bulkDeleteHeading').textContent=mode==='all'?'Xóa tất cả nhiệm vụ?':'Xóa các nhiệm vụ đã chọn?';
  $('bulkDeletePhrase').value='';$('bulkPhraseField').hidden=mode!=='all';
  $('bulkDeleteError').textContent='';
  $('bulkDeleteSummary').textContent=mode==='all'?'Đang kiểm tra toàn bộ dữ liệu…':ids.length+' nhiệm vụ đã chọn';
  $('bulkDeleteHint').textContent=mode==='all'?'Bao gồm mọi trang, bộ lọc và lịch sử.':'Chỉ xóa những mục đã chọn; các mục khác được giữ lại.';
  $('bulkDeleteDialog').showModal();$('bulkDeleteBack').focus();syncBulkConfirm();
  if(mode==='all'){
    try{
      const preview=await api('/conversations/delete-preview');
      if(bulkRequest!==request||!$('bulkDeleteDialog').open)return;
      request.loading=false;request.snapshot=preview.snapshot;
      request.blocked=preview.total===0||preview.active>0;
      $('bulkDeleteSummary').textContent=preview.total+' nhiệm vụ trong toàn bộ Hub · '+preview.active+' đang hoạt động';
      $('bulkDeleteHint').textContent=preview.active>0?'Hãy hoàn tất hoặc hủy '+preview.active+' nhiệm vụ đang chờ/đang xử lý trước khi xóa tất cả.':preview.total===0?'Không có nhiệm vụ nào để xóa.':'Tất cả hội thoại sẽ chuyển vào thùng rác, không bị giới hạn bởi bộ lọc.';
    }catch(e){
      if(bulkRequest!==request)return;
      request.loading=false;request.blocked=true;$('bulkDeleteError').textContent=e.message;
    }
    syncBulkConfirm();
  }
}
$('deleteSelectedTasks').addEventListener('click',()=>openBulkDelete('selected'));
$('deleteAllTasks').addEventListener('click',()=>openBulkDelete('all'));
$('bulkDeletePhrase').addEventListener('input',syncBulkConfirm);
$('bulkDeleteBack').addEventListener('click',()=>$('bulkDeleteDialog').close());
$('bulkDeleteDialog').addEventListener('cancel',e=>{if(state.mutating)e.preventDefault();});
$('bulkDeleteDialog').addEventListener('close',()=>{if(!$('bulkDeleteDialog').open)bulkRequest=null;});
$('bulkDeleteConfirm').addEventListener('click',async()=>{
  const request=bulkRequest;if(!request||state.mutating||$('bulkDeleteConfirm').disabled)return;
  state.mutating=true;syncBulkControls();syncBulkConfirm();$('bulkDeleteBack').disabled=true;
  $('bulkDeleteError').textContent='';
  try{
    const data=request.mode==='all'?{mode:'all',snapshot:request.snapshot,confirmation:$('bulkDeletePhrase').value.trim()}:{mode:'selected',ids:request.ids};
    const result=await api('/conversations/bulk-delete',{method:'POST',data});
    const removed=new Set(request.ids),all=request.mode==='all';
    overviewSequence++;
    for(const scope of ['tasks','history']){
      state.requests[scope]++;
      const previous=state.rows[scope];
      state.rows[scope]=all?[]:previous.filter(row=>!removed.has(row.id));
      state.totals[scope]=all?0:Math.max(0,state.totals[scope]-(previous.length-state.rows[scope].length));
    }
    state.selectedTasks.clear();
    state.activity=all?[]:state.activity.filter(item=>!removed.has(item.conversationId));
    renderRows();renderActivity();$('bulkDeleteDialog').close();
    if(state.detail&&(all||removed.has(state.detail.id))){state.detail=null;if($('detailDialog').open)$('detailDialog').close();}
    toast('Đã chuyển '+result.deletedCount+' nhiệm vụ vào thùng rác.');
    try{await Promise.all([overview(),loadRows('tasks',{reset:true,preserve:true}),loadRows('history',{reset:true,preserve:true})]);}
    catch(e){toast('Đã xóa nhưng chưa tải lại được dữ liệu: '+e.message,true);}
  }catch(e){$('bulkDeleteError').textContent=e.message;request.blocked=true;}
  finally{state.mutating=false;$('bulkDeleteBack').disabled=false;syncBulkControls();syncBulkConfirm();}
});

function isActive(row){return row.state==='active'||row.status==='pending'||row.status==='processing';}
function deleteControl(row){
  const b=el('button',undefined,'row-action delete-action');b.type='button';
  b.title=isActive(row)?'Hủy nhiệm vụ trước khi xóa':'Xóa nhiệm vụ';
  b.setAttribute('aria-label',b.title+' '+titleOf(row));b.append(icon('trash'));
  b.addEventListener('click',()=>requestDelete(row));return b;
}
function requestDelete(row){
  if(state.mutating||$('deleteDialog').open)return;
  if(isActive(row)){toast('Hãy hủy nhiệm vụ trước khi xóa.',true);openDetail(row.id);return;}
  pendingDelete={id:row.id,title:titleOf(row)};
  $('deleteTitle').textContent=pendingDelete.title;$('deleteError').textContent='';
  $('deleteDialog').showModal();$('deleteBack').focus();
}
$('deleteBack').addEventListener('click',()=>$('deleteDialog').close());
$('deleteDialog').addEventListener('cancel',e=>{if(state.mutating)e.preventDefault();});
$('deleteDialog').addEventListener('close',()=>{if(!$('deleteDialog').open)pendingDelete=null;});
$('deleteConfirm').addEventListener('click',async()=>{
  if(!pendingDelete||state.mutating)return;
  const id=pendingDelete.id,confirm=$('deleteConfirm'),back=$('deleteBack');
  confirm.disabled=true;back.disabled=true;$('deleteError').textContent='';
  state.mutating=true;syncBulkControls();
  try{
    await api('/conversations/'+encodeURIComponent(id),{method:'DELETE'});
    // Invalidate older requests and remove the item from every cached list.
    for(const scope of ['tasks','history']){
      state.requests[scope]++;
      const previous=state.rows[scope];
      state.rows[scope]=previous.filter(row=>row.id!==id);
      if(state.rows[scope].length<previous.length)state.totals[scope]=Math.max(0,state.totals[scope]-1);
    }
    state.activity=state.activity.filter(item=>item.conversationId!==id);
    renderRows();renderActivity();
    $('deleteDialog').close();
    if(state.detail?.id===id){state.detail=null;if($('detailDialog').open)$('detailDialog').close();}
    toast('Đã chuyển nhiệm vụ vào thùng rác.');
    try{await Promise.all([overview(),loadRows('tasks',{reset:true,preserve:true}),loadRows('history',{reset:true,preserve:true})]);}
    catch(e){toast('Đã xóa nhưng chưa tải lại được dữ liệu: '+e.message,true);}
  }catch(e){$('deleteError').textContent=e.message;}
  finally{state.mutating=false;confirm.disabled=false;back.disabled=false;syncBulkControls();}
});
$('deleteConversation').addEventListener('click',()=>{if(state.detail)requestDelete({id:state.detail.id,state:state.detail.state,title:state.detail.meta?.title,preview:state.detail.messages[0]?.text});});
function openCreate(){if(!$('createDialog').open)$('createDialog').showModal();$('newTitle').focus();}
async function copyText(v){try{await navigator.clipboard.writeText(v);toast('Đã sao chép.');}catch{toast('Không thể sao chép tự động. Hãy chọn nội dung để sao chép.',true);}}

$('loginForm').addEventListener('submit',async e=>{e.preventDefault();const b=e.currentTarget.querySelector('button');b.disabled=true;$('loginError').textContent='';try{const r=await api('/login',{method:'POST',login:true,data:{password:$('password').value}});state.csrf=r.csrfToken;loginView();await refresh();}catch(error){$('loginError').textContent=error.message;}finally{b.disabled=false;}});
$('logout').addEventListener('click',async()=>{try{await api('/logout',{method:'POST',data:{}});}catch{}logoutView();});
document.querySelectorAll('[data-page]').forEach(b=>b.addEventListener('click',()=>navigate(b.dataset.page).catch(e=>toast(e.message,true))));
document.querySelectorAll('[data-create]').forEach(b=>b.addEventListener('click',openCreate));
document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>b.closest('dialog').close()));
document.querySelectorAll('[data-detail-tab]').forEach(b=>b.addEventListener('click',()=>setDetailTab(b.dataset.detailTab)));
$('themeButton').addEventListener('click',()=>theme(state.theme==='light'?'dark':'light'));
$('globalSearch').addEventListener('click',()=>navigate('tasks').then(()=>$('taskSearch').focus()).catch(e=>toast(e.message,true)));
$('refreshButton').addEventListener('click',()=>refresh().catch(e=>toast(e.message,true)));
$('activityRefresh').addEventListener('click',async()=>{try{state.activity=(await api('/activity?limit=30')).items;renderActivity();toast('Đã cập nhật hoạt động.');}catch(e){toast(e.message,true);}});
$('systemRefresh').addEventListener('click',()=>diagnostics().catch(e=>toast(e.message,true)));
$('analyticsDays').addEventListener('change',()=>analytics().catch(e=>toast(e.message,true)));
$('listView').addEventListener('click',()=>setView('list'));
$('boardView').addEventListener('click',()=>setView('board'));
let searchTimer;
$('taskSearch').addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(applyFilters,320);});
for(const id of ['taskFilter','agentFilter','priorityFilter','sortFilter'])$(id).addEventListener('change',applyFilters);
$('pinnedFilter').addEventListener('click',()=>{const next=$('pinnedFilter').getAttribute('aria-pressed')!=='true';$('pinnedFilter').setAttribute('aria-pressed',String(next));applyFilters();});
$('clearFilters').addEventListener('click',clearFilters);
$('loadMore').addEventListener('click',()=>loadRows('tasks').catch(e=>toast(e.message,true)));
$('historyLoadMore').addEventListener('click',()=>loadRows('history').catch(e=>toast(e.message,true)));
$('overviewExport').addEventListener('click',()=>exportCsv());
$('exportButton').addEventListener('click',()=>exportCsv('filtered'));
$('historyExport').addEventListener('click',()=>exportCsv('history'));
$('exportAll').addEventListener('click',()=>exportCsv());
$('copyHealth').addEventListener('click',()=>copyText(new URL('/health',location.origin).href));
$('taskTemplate').addEventListener('change',()=>{const t=templates[$('taskTemplate').value];if(t){$('target').value=t.target;$('newTitle').value=t.title;$('taskText').value=t.text;}});
$('createForm').addEventListener('submit',async e=>{e.preventDefault();const text=$('taskText').value.trim();if(!text)return;const b=e.currentTarget.querySelector('[type=submit]');b.disabled=true;try{await mutate(()=>api('/conversations',{method:'POST',data:{target:$('target').value,text,title:$('newTitle').value.trim(),priority:$('newPriority').value}}));$('createDialog').close();$('createForm').reset();toast('Đã tạo nhiệm vụ.');await navigate('tasks');}catch(error){toast(error.message,true);}finally{b.disabled=false;}});
$('saveMetaButton').addEventListener('click',async()=>{if(!state.detail)return;const b=$('saveMetaButton');b.disabled=true;try{await mutate(()=>api('/conversations/'+encodeURIComponent(state.detail.id)+'/meta',{method:'PATCH',data:{title:$('detailTitleInput').value,priority:$('detailPriorityInput').value,note:$('detailNoteInput').value}}));await openDetail(state.detail.id,true);toast('Đã lưu ghi chú và độ ưu tiên.');}catch(e){toast(e.message,true);}finally{b.disabled=false;}});
$('pinButton').addEventListener('click',async()=>{if(!state.detail)return;const id=state.detail.id;try{await mutate(()=>api('/conversations/'+encodeURIComponent(id)+'/meta',{method:'PATCH',data:{pinned:!state.detail.meta?.pinned}}));await openDetail(id,true);toast('Đã cập nhật trạng thái ghim.');}catch(e){toast(e.message,true);}});
$('replyForm').addEventListener('submit',async e=>{e.preventDefault();if(!state.detail||!$('replyText').value.trim())return;const b=e.currentTarget.querySelector('[type=submit]'),id=state.detail.id;b.disabled=true;try{await mutate(()=>api('/conversations/'+encodeURIComponent(id)+'/reply',{method:'POST',data:{target:$('replyTarget').value,text:$('replyText').value.trim()}}));await openDetail(id,true);$('replyText').value='';toast('Đã gửi yêu cầu tiếp.');}catch(error){toast(error.message,true);}finally{b.disabled=false;}});
$('cancelConversation').addEventListener('click',async()=>{if(!state.detail||!confirm('Hủy các công việc còn đang chờ hoặc xử lý trong hội thoại này?'))return;const id=state.detail.id;try{await mutate(()=>api('/conversations/'+encodeURIComponent(id)+'/cancel',{method:'POST',data:{}}));await openDetail(id,true);toast('Đã hủy các nhiệm vụ chưa hoàn tất.');}catch(e){toast(e.message,true);}});
$('detailRefresh').addEventListener('click',()=>state.detail&&openDetail(state.detail.id,true));
$('copyConversationId').addEventListener('click',()=>state.detail&&copyText(state.detail.id));
document.querySelector('.header-user').addEventListener('click',()=>navigate('system').catch(e=>toast(e.message,true)));
document.addEventListener('keydown',e=>{const entry=['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName);if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();navigate('tasks').then(()=>$('taskSearch').focus()).catch(x=>toast(x.message,true));}else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='n'){e.preventDefault();openCreate();}else if(e.key==='/'&&!entry&&!e.ctrlKey&&!e.metaKey){e.preventDefault();navigate('tasks').then(()=>$('taskSearch').focus()).catch(x=>toast(x.message,true));}});
(async()=>{try{const session=await api('/me');state.csrf=session.csrfToken;loginView();await refresh();}catch{logoutView();}})();
