'use strict';
(() => {
  const $=id=>document.getElementById(id);
  const tabs={chat:'Chat',projects:'Projects',workflows:'Workflows',schedules:'Schedules',approvals:'Approvals',library:'Library',notices:'Notices',trash:'Trash',backup:'Backup',reports:'Reports'};
  let data=null,tab='chat',chatId=null,projectId=null,seq=0,chatSeq=0,projectSeq=0,busy=false,threadSignature='';
  const titles={task:'Nhiệm vụ',chat:'Chat AI',workflow:'Quy trình'};
  const stages=['Lập kế hoạch','Triển khai','Kiểm duyệt'];
  const workflowStates={running:'Đang chạy',completed:'Hoàn tất',failed:'Thất bại',cancelled:'Đã hủy'};
  const approvalStates={pending:'Chờ duyệt',approved:'Đã duyệt',rejected:'Đã từ chối'};
  const agentNames={'muse-01':'AI Quản Lý','muse-02':'AI Lập Trình','muse-03':'AI Kiểm Duyệt',all:'Cả nhóm'};
  const apiWs=(path='',options={})=>api('/workspace'+path,options);
  const pathId=id=>encodeURIComponent(id);
  const createAction=(label,fn,style='btn-secondary')=>btn(label,()=>Promise.resolve().then(fn).catch(e=>toast(e.message,true)),'btn '+style);
  function empty(id,text){$(id).replaceChildren(el('div',text,'empty-state'));}
  function fill(id,items,render,message){
    const root=$(id);root.replaceChildren();
    if(!items?.length){empty(id,message);return;}
    for(const item of items)root.append(render(item));
  }
  function item(title,description,meta,actions=[],tag=null,selected=false){
    const box=el('article',undefined,'ws-item'+(selected?' active':''));
    const head=node(el('div',undefined,'ws-item-head'),el('strong',title));
    if(tag)head.append(el('span',tag,'pill pill-neutral'));
    box.append(head);
    if(description)box.append(el('p',description));
    if(meta)box.append(el('small',meta));
    if(actions.length)box.append(node(el('div',undefined,'ws-actions'),...actions));
    return box;
  }
  function options(id,rows,label,blank=null){
    const root=$(id),selected=new Set([...root.selectedOptions].map(o=>o.value));
    root.replaceChildren();
    if(blank!==null){const o=el('option',blank);o.value='';root.append(o);}
    for(const r of rows){
      const option=el('option',label(r));option.value=r.id;
      option.selected=selected.has(r.id);root.append(option);
    }
    if(!root.multiple&&!selected.size&&blank!==null)root.value='';
  }
  const selected=id=>[...$(id).selectedOptions].map(o=>o.value).filter(Boolean);
  function selects(){
    if(!data)return;
    options('wsProject',data.projects,r=>r.name,'Không gắn dự án');
    options('wsDocsSelect',data.docs,r=>r.title);
    options('wsFilesSelect',data.files,r=>r.name);
  }
  function noticeCounts(){
    const unread=(data?.notices||[]).filter(n=>!n.read).length;
    $('wsNoticeCount').textContent=unread?String(unread):'';
    $('workspaceNoticeCount').textContent=String(unread);$('workspaceNoticeCount').hidden=!unread;
  }
  async function changeTab(next){
    if(!Object.hasOwn(tabs,next))return;
    tab=next;
    for(const [k,p] of Object.entries(tabs))$('ws'+p+'Pane').hidden=k!==next;
    document.querySelectorAll('[data-ws-tab]').forEach(b=>{b.classList.toggle('active',b.dataset.wsTab===next);b.setAttribute('aria-current',b.dataset.wsTab===next?'page':'false');});
    if(data)await render();
  }
  function showComposer(kind='task',schedule=false){
    $('wsComposer').hidden=false;$('wsKind').value=kind;$('wsScheduleEnabled').checked=schedule;
    updateComposer();selects();$('wsTitle').focus();
    $('wsComposer').scrollIntoView({behavior:'auto',block:'start'});
  }
  function updateComposer(){
    const workflow=$('wsKind').value==='workflow',scheduled=$('wsScheduleEnabled').checked;
    $('wsTargetField').hidden=workflow;$('wsScheduleFields').hidden=!scheduled;$('wsDue').required=scheduled;
    $('wsSubmitRequest').textContent=scheduled?'Lưu lịch giao việc':$('wsRequireApproval').checked?'Gửi yêu cầu phê duyệt':'Giao yêu cầu';
    if(scheduled&&!$('wsDue').value){
      const d=new Date(Date.now()+300000);d.setMinutes(d.getMinutes()-d.getTimezoneOffset());$('wsDue').value=d.toISOString().slice(0,16);
    }
  }
  function draft(){
    return {kind:$('wsKind').value,target:$('wsTarget').value,title:$('wsTitle').value,text:$('wsText').value,priority:$('wsPriority').value,projectId:$('wsProject').value||null,docIds:selected('wsDocsSelect'),fileIds:selected('wsFilesSelect'),approval:$('wsRequireApproval').checked};
  }
  async function write(action,button=null,message='Đã lưu thay đổi.'){
    if(busy)throw Error('Không gian AI đang xử lý yêu cầu khác.');
    busy=true;if(button)button.disabled=true;
    try{
      const result=await action();toast(message);return result;
    }finally{busy=false;if(button)button.disabled=false;}
  }
  function formHandler(id,fn){
    $(id).addEventListener('submit',async e=>{
      e.preventDefault();const form=$(id),control=form.querySelector('[type=submit]')||form.querySelector('button:not([type=button])');
      try{await fn(form,control);}catch(err){toast(err.message,true);}
    });
  }
  async function refresh(){
    if(!state.csrf)return;
    const ticket=++seq;
    const next=await apiWs();
    if(ticket!==seq||!state.csrf)return;
    data=next;selects();noticeCounts();await render();
  }
  async function render(){
    if(!data||!state.csrf)return;
    if(tab==='chat'){
      renderChats();if(chatId)await loadChat(chatId,true);else empty('wsChatThread','Chọn hoặc tạo một phòng chat để bắt đầu.');
    }else if(tab==='projects'){
      renderProjects();if(projectId)await loadProject(projectId);
    }else if(tab==='workflows')renderWorkflows();
    else if(tab==='schedules')renderSchedules();
    else if(tab==='approvals')renderApprovals();
    else if(tab==='library')renderLibrary();
    else if(tab==='notices')renderNotices();
    else if(tab==='trash')renderTrash();
    else if(tab==='reports')renderReports();
  }
  function renderChats(){
    fill('wsChatList',data.chats,c=>item(c.title,'',date(c.created),[createAction('Mở chat',async()=>{chatId=c.id;threadSignature='';renderChats();await loadChat(c.id);})],c.state==='active'?'Đang mở':c.state==='cancelled'?'Đã hủy':'Đã trả lời',c.id===chatId),'Chưa có phòng chat. Nhấn + để tạo.');
    if(chatId&&!data.chats.some(c=>c.id===chatId)){chatId=null;threadSignature='';$('wsChatHeading').textContent='Chọn phòng chat';$('wsChatReply').hidden=true;$('wsChatDetail').disabled=true;}
  }
  async function loadChat(id,preserve=false){
    const ticket=++chatSeq;
    let d;
    try{d=await api('/conversations/'+pathId(id));}
    catch(e){if(ticket!==chatSeq||id!==chatId)return;throw e;}
    if(ticket!==chatSeq||id!==chatId||!state.csrf)return;
    $('wsChatHeading').textContent=d.meta?.title||'Chat AI';
    $('wsChatStatus').textContent=d.state==='cancelled'?'Hội thoại đã hủy':d.tasks.some(t=>['pending','processing'].includes(t.state))?'Đang chờ phản hồi từ Muse':'Đã nhận phản hồi · có thể gửi tiếp';
    $('wsChatReply').hidden=d.state==='cancelled';$('wsChatDetail').disabled=false;
    const signature=JSON.stringify(d.messages);
    if(signature===threadSignature&&preserve)return;
    threadSignature=signature;
    const root=$('wsChatThread'),atBottom=root.scrollHeight-root.scrollTop-root.clientHeight<80;
    root.replaceChildren();
    for(const message of d.messages){
      const box=el('article',undefined,'ws-msg'+(message.sender==='Chủ sở hữu'?' owner':''));
      box.append(el('strong',message.sender),el('div',message.text),el('time',date(message.created)));root.append(box);
    }
    if(!preserve||atBottom)root.scrollTop=root.scrollHeight;
  }
  function renderProjects(){
    fill('wsProjectsList',data.projects,p=>{
      const actions=[createAction('Xem nhiệm vụ',async()=>{projectId=p.id;renderProjects();await loadProject(p.id);}),createAction('Sửa',()=>{$('wsProjectEditId').value=p.id;$('wsProjectFormHeading').textContent='Sửa dự án';$('wsProjectName').value=p.name;$('wsProjectRepo').value=p.repo;$('wsProjectDesc').value=p.description;$('wsProjectName').focus();})];
      if(/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(p.repo)){const a=el('a','GitHub','btn btn-secondary ws-download');a.href=p.repo;a.target='_blank';a.rel='noopener noreferrer';actions.push(a);}
      return item(p.name,p.description,p.taskCount+' hội thoại',actions,null,p.id===projectId);
    },'Chưa có dự án. Tạo dự án đầu tiên.');
  }
  async function loadProject(id){
    const ticket=++projectSeq,p=data.projects.find(p=>p.id===id);
    if(!p){projectId=null;$('wsAssignForm').hidden=true;empty('wsProjectTasks','Chọn dự án.');return;}
    $('wsProjectTasksHeading').textContent=p.name+' · Nhiệm vụ';$('wsAssignForm').hidden=false;
    const rows=await apiWs('/projects/'+pathId(id));
    if(ticket!==projectSeq||id!==projectId||!state.csrf)return;
    fill('wsProjectTasks',rows.items,r=>item(r.title,'',date(r.created),[createAction('Mở chi tiết',()=>openDetail(r.id))],titles[r.kind]||r.kind),'Chưa có hội thoại gắn với dự án.');
  }
  function renderWorkflows(){
    fill('wsWorkflowsList',data.workflows,w=>{
      const box=item(w.title,workflowStates[w.state]||w.state,'Cập nhật '+date(w.updated),[createAction('Xem hội thoại',()=>openDetail(w.conversation_id))],stages[w.stage]||'—');
      const progress=el('div',undefined,'ws-progress'),fill=el('span');fill.style.width=(w.state==='completed'?100:(w.stage/3*100))+'%';progress.append(fill);box.append(progress);return box;
    },'Chưa có quy trình. Nhấn Tạo quy trình.');
  }
  function renderSchedules(){
    fill('wsSchedulesList',data.schedules,r=>item(r.draft.title||shorten(r.draft.text,70),
      (titles[r.draft.kind]||'Nhiệm vụ')+' · '+(r.repeat_ms===0?'Một lần':r.repeat_ms===86400000?'Mỗi 24 giờ':'Mỗi 7 ngày')+(r.draft.approval?' · Cần phê duyệt':'')+(r.last_error?'\nLỗi: '+r.last_error:''),
      'Lượt tiếp: '+date(r.next_at)+(r.last_run?' · Lần chạy trước: '+date(r.last_run):''),
      [
        createAction(r.enabled?'Tạm dừng':'Bật lại',async()=>{await write(()=>apiWs('/schedules/'+pathId(r.id)+'/toggle',{method:'POST',data:{enabled:!r.enabled}}));await refresh();}),
        createAction('Xóa lịch',async()=>{if(!confirm('Xóa lịch này? Nhiệm vụ đã giao không bị xóa.'))return;await write(()=>apiWs('/schedules/'+pathId(r.id),{method:'DELETE'}));await refresh();},'btn-danger'),
        ...(r.last_conversation?[createAction('Lượt gần nhất',()=>openDetail(r.last_conversation))]:[])
      ],r.enabled?'Đang bật':r.last_error?'Có lỗi':r.last_run&&!r.repeat_ms?'Đã thực hiện':'Tạm dừng'),'Chưa có lịch giao việc.');
  }
  function renderApprovals(){
    fill('wsApprovalsList',data.approvals,a=>{
      const actions=[];
      if(a.state==='pending'){
        for(const approved of [true,false])actions.push(createAction(approved?'Phê duyệt & giao việc':'Từ chối',async()=>{
          if(!confirm(approved?'Duyệt yêu cầu và giao ngay cho Muse?':'Từ chối yêu cầu này?'))return;
          await write(()=>apiWs('/approvals/'+pathId(a.id)+'/decide',{method:'POST',data:{approved}}),null,approved?'Đã phê duyệt.':'Đã từ chối.');await refresh();
        },approved?'btn-primary':'btn-danger'));
      }else if(a.conversation_id)actions.push(createAction('Mở nhiệm vụ',()=>openDetail(a.conversation_id)));
      return item(a.draft.title||titles[a.draft.kind]||'Yêu cầu',a.draft.text,(agentNames[a.draft.target]||a.draft.target)+' · '+date(a.created)+(a.draft.docIds.length?' · '+a.draft.docIds.length+' tài liệu':'')+(a.draft.fileIds.length?' · '+a.draft.fileIds.length+' tệp':''),actions,approvalStates[a.state]||a.state);
    },'Không có yêu cầu phê duyệt.');
  }
  function downloadLink(file,label=file.name){
    const a=el('a',label,'btn btn-secondary ws-download');a.href='/dashboard/api/workspace/files/'+pathId(file.id)+'/download';a.download=file.name;return a;
  }
  function showAttachments(files){
    const box=$('detailAttachments');box.replaceChildren();box.hidden=!files.length;
    if(files.length){box.append(el('strong','Tệp đính kèm'));for(const f of files)box.append(downloadLink(f,f.name+' · '+Math.ceil(f.size/1024)+' KB'));}
  }
  function renderLibrary(){
    fill('wsDocsList',data.docs,d=>item(d.title,d.preview,date(d.updated),[
      createAction('Đọc / sửa',async()=>{const doc=await apiWs('/documents/'+pathId(d.id));$('wsDocEditId').value=doc.id;$('wsDocTitle').value=doc.title;$('wsDocBody').value=doc.body;$('wsDocTitle').focus();}),
      createAction('Xóa',async()=>{if(!confirm('Xóa tài liệu này?'))return;await write(()=>apiWs('/documents/'+pathId(d.id),{method:'DELETE'}));if($('wsDocEditId').value===d.id)resetDoc();await refresh();},'btn-danger')
    ]),'Chưa có tài liệu dùng chung.');
    fill('wsFilesList',data.files,f=>item(f.name,f.mime,Math.ceil(f.size/1024)+' KB · '+date(f.created),[
      downloadLink(f,'Tải xuống'),
      createAction('Xóa',async()=>{if(!confirm('Xóa tệp này?'))return;await write(()=>apiWs('/files/'+pathId(f.id),{method:'DELETE'}));await refresh();},'btn-danger')
    ]),'Chưa tải tệp lên.');
  }
  function renderNotices(){
    fill('wsNoticesList',data.notices,n=>item(n.title,n.text,date(n.created),n.conversationId?[createAction('Xem nhiệm vụ',()=>openDetail(n.conversationId))]:[],n.read?'Đã đọc':n.level==='danger'?'Lỗi':'Mới'),'Không có cảnh báo.');
  }
  function renderTrash(){
    fill('wsTrashList',data.trash,r=>item(r.title,'Đã chuyển khỏi danh sách nhiệm vụ',date(r.deleted_at),[
      createAction('Khôi phục',async()=>{await write(()=>apiWs('/trash/'+pathId(r.id)+'/restore',{method:'POST',data:{}}),null,'Đã khôi phục lịch sử, không giao việc lại.');await refresh();await overview();}),
      createAction('Xóa vĩnh viễn',async()=>{const confirmation=prompt('Nhập XÓA VĨNH VIỄN để xóa không thể khôi phục.');if(confirmation!=='XÓA VĨNH VIỄN')return;await write(()=>apiWs('/trash/'+pathId(r.id)+'/purge',{method:'POST',data:{confirmation}}),null,'Đã xóa vĩnh viễn.');await refresh();},'btn-danger')
    ]),'Thùng rác đang trống.');
  }
  function duration(ms){if(ms===null||ms===undefined)return 'Chưa đo';if(ms<60000)return (ms/1000).toFixed(1)+' giây';if(ms<3600000)return (ms/60000).toFixed(1)+' phút';return (ms/3600000).toFixed(1)+' giờ';}
  function renderReports(){
    fill('wsReportsList',data.reports,r=>{
      const box=el('article',undefined,'ws-report-card');
      box.append(el('h3',r.agent),el('strong',r.successRate===null?'—':Math.round(r.successRate*100)+'%','ws-report-value'),el('p','Tỷ lệ hoàn thành','helper-text'));
      for(const [key,value]of [['Tổng nhiệm vụ',r.total],['Hoàn thành',r.completed],['Thất bại',r.failed],['Đang hoạt động',r.active],['Đã hủy',r.cancelled],['Thời gian xử lý TB',duration(r.avgMs)],['Thời gian chờ TB',duration(r.avgWaitMs)],['Mẫu đo thời gian',r.measured]])box.append(node(el('div',undefined,'ws-report-line'),el('span',key),el('strong',value)));
      return box;
    },'Chưa có số liệu.');
  }
  function resetProject(){$('wsProjectForm').reset();$('wsProjectEditId').value='';$('wsProjectFormHeading').textContent='Thêm dự án';}
  function resetDoc(){$('wsDocForm').reset();$('wsDocEditId').value='';}
  document.querySelectorAll('[data-ws-tab]').forEach(b=>b.addEventListener('click',()=>changeTab(b.dataset.wsTab).catch(e=>toast(e.message,true))));
  $('wsNewTask').addEventListener('click',()=>showComposer());
  $('wsNewChat').addEventListener('click',()=>showComposer('chat'));
  $('wsNewWorkflow').addEventListener('click',()=>showComposer('workflow'));
  $('wsNewSchedule').addEventListener('click',()=>showComposer('task',true));
  $('wsCloseComposer').addEventListener('click',()=>{$('wsComposer').hidden=true;});
  for(const id of ['wsKind','wsScheduleEnabled','wsRequireApproval'])$(id).addEventListener('change',updateComposer);
  $('wsProjectReset').addEventListener('click',resetProject);$('wsDocReset').addEventListener('click',resetDoc);
  $('wsChatDetail').addEventListener('click',()=>{if(chatId)openDetail(chatId);});
  $('wsReadAll').addEventListener('click',()=>write(()=>apiWs('/notices/read',{method:'POST',data:{}}),null,'Đã đánh dấu đã đọc.').then(refresh).catch(e=>toast(e.message,true)));
  formHandler('wsComposeForm',async(form,b)=>{
    const d=draft(),scheduled=$('wsScheduleEnabled').checked;
    let payload=d,url='/submit';
    if(scheduled){url='/schedules';payload={draft:d,nextAt:new Date($('wsDue').value).getTime(),repeatMs:Number($('wsRepeat').value)};}
    const result=await write(()=>apiWs(url,{method:'POST',data:payload}),b,scheduled?'Đã lưu lịch.':d.approval?'Đã gửi yêu cầu chờ duyệt.':'Đã giao yêu cầu.');
    form.reset();updateComposer();$('wsComposer').hidden=true;
    if(result.approvalId)await changeTab('approvals');
    else if(scheduled)await changeTab('schedules');
    else if(d.kind==='chat'){await refresh();chatId=result.conversationId;threadSignature='';await changeTab('chat');}
    else if(d.kind==='workflow')await changeTab('workflows');
    else if(result.conversationId)openDetail(result.conversationId);
    await refresh();await overview();
  });
  formHandler('wsChatReply',async(form,b)=>{
    if(!chatId)return;const id=chatId;
    await write(()=>api('/conversations/'+pathId(id)+'/reply',{method:'POST',data:{target:$('wsChatTarget').value,text:$('wsChatText').value.trim()}}),b,'Đã gửi tin.');
    $('wsChatText').value='';await loadChat(id);await overview();
  });
  formHandler('wsProjectForm',async(form,b)=>{
    await write(()=>apiWs('/projects',{method:'POST',data:{id:$('wsProjectEditId').value||undefined,name:$('wsProjectName').value,repo:$('wsProjectRepo').value,description:$('wsProjectDesc').value}}),b);
    resetProject();await refresh();
  });
  formHandler('wsAssignForm',async(form,b)=>{
    if(!projectId)throw Error('Hãy chọn dự án.');
    await write(()=>apiWs('/conversations/'+pathId($('wsAssignId').value.trim())+'/project',{method:'PATCH',data:{projectId}}),b,'Đã gán vào dự án.');
    form.reset();await refresh();
  });
  formHandler('wsDocForm',async(form,b)=>{
    await write(()=>apiWs('/documents',{method:'POST',data:{id:$('wsDocEditId').value||undefined,title:$('wsDocTitle').value,body:$('wsDocBody').value}}),b);
    resetDoc();await refresh();
  });
  formHandler('wsUploadForm',async(form,b)=>{
    const file=$('wsUploadFile').files[0];
    if(!file||file.size<1||file.size>512*1024)throw Error('Tệp phải nhỏ hơn hoặc bằng 512 KB.');
    let mime=file.type||'application/octet-stream';
    if(/\.(log|txt)$/i.test(file.name))mime='text/plain';
    else if(/\.md$/i.test(file.name))mime='text/markdown';
    else if(/\.csv$/i.test(file.name))mime='text/csv';
    else if(/\.json$/i.test(file.name))mime='application/json';
    const allowed=['text/plain','text/markdown','text/csv','application/json','application/pdf','image/png','image/jpeg','image/webp','image/gif','application/octet-stream'];
    if(!allowed.includes(mime))throw Error('Định dạng tệp chưa được hỗ trợ.');
    const encoded=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('Không đọc được tệp'));reader.readAsDataURL(file);});
    await write(()=>apiWs('/files',{method:'POST',data:{name:file.name,mime,data:encoded}}),b,'Đã tải tệp lên.');
    form.reset();await refresh();
  });
  formHandler('wsRestoreForm',async(form,b)=>{
    const file=$('wsBackupFile').files[0],confirmation=$('wsRestorePhrase').value.trim();
    if(confirmation!=='KHÔI PHỤC')throw Error('Hãy nhập KHÔI PHỤC để xác nhận.');
    if(!file||file.size>12*1024*1024)throw Error('Bản sao lưu tối đa 12 MB.');
    let backup;try{backup=JSON.parse(await file.text());}catch{throw Error('Tệp JSON không hợp lệ.');}
    const result=await write(()=>apiWs('/restore',{method:'POST',data:{backup,confirmation}}),b,'Đã khôi phục dữ liệu.');
    form.reset();await refresh();await overview();toast('Đã nhập '+result.conversations+' hội thoại; '+result.cancelled+' hội thoại đang hoạt động đã được hủy an toàn.');
  });
  window.museWorkspace={
    refresh,showAttachments,
    reset(){seq++;chatSeq++;projectSeq++;data=null;chatId=null;projectId=null;threadSignature='';$('wsChatHeading').textContent='Chọn phòng chat';$('wsChatReply').hidden=true;$('wsChatDetail').disabled=true;for(const id of ['wsChatThread','wsChatList','wsProjectsList','wsProjectTasks','wsWorkflowsList','wsSchedulesList','wsApprovalsList','wsDocsList','wsFilesList','wsNoticesList','wsTrashList','wsReportsList','detailAttachments'])$(id).replaceChildren();for(const id of ['wsComposeForm','wsChatReply','wsProjectForm','wsAssignForm','wsDocForm','wsUploadForm','wsRestoreForm'])$(id).reset();$('wsComposer').hidden=true;}
  };
})();
