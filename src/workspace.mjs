import { randomUUID } from 'node:crypto';
import { AGENTS, resolveAgentId } from './config.mjs';

const fail=(message,status=400)=>{const error=new Error(message);error.status=status;throw error;};
const check=(value,message,status=400)=>{if(!value)fail(message,status);};
const str=(value,max,label,required=true)=>{
  check(typeof value==='string'&&value.length<=max&&(!required||value.trim()),label+' không hợp lệ (tối đa '+max+' ký tự)');
  return value.trim();
};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId=v=>typeof v==='string'&&UUID.test(v);
const states=['pending','processing','completed','failed','cancelled'];
const DAY=86400000,MAX_FILE=512*1024,MAX_BACKUP=12*1024*1024;
const FILE_TYPES=new Set(['text/plain','text/markdown','text/csv','application/json','application/pdf','image/png','image/jpeg','image/webp','image/gif','application/octet-stream']);
const TABLES=[
  'workspace_projects','workspace_docs','workspace_files','conversations','messages','tasks','conversation_meta',
  'workspace_links','workspace_file_links','workspace_metrics','workspace_workflows','workspace_approvals','workspace_schedules',
  'workspace_trash','workspace_notice_reads','deleted_sources'
];
const TRASH_TABLES=['conversations','messages','tasks','conversation_meta','workspace_links','workspace_file_links','workspace_metrics','workspace_workflows'];
const TASK_KEYS=Object.keys(AGENTS);
const names=Object.fromEntries(Object.entries(AGENTS).map(([id,a])=>[id,a.name]));

export class Workspace {
  constructor(store) {
    this.s=store;
    store.db.exec([
      "CREATE TABLE IF NOT EXISTS workspace_projects(id TEXT PRIMARY KEY,name TEXT NOT NULL,repo TEXT NOT NULL,description TEXT NOT NULL,created INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS workspace_docs(id TEXT PRIMARY KEY,title TEXT NOT NULL,body TEXT NOT NULL,updated INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS workspace_files(id TEXT PRIMARY KEY,name TEXT NOT NULL,mime TEXT NOT NULL,data TEXT NOT NULL,size INTEGER NOT NULL,created INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS workspace_links(conversation_id TEXT PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE,project_id TEXT REFERENCES workspace_projects(id),kind TEXT NOT NULL CHECK(kind IN ('task','chat','workflow')))",
      "CREATE INDEX IF NOT EXISTS workspace_project_links ON workspace_links(project_id,kind)",
      "CREATE TABLE IF NOT EXISTS workspace_file_links(conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,file_id TEXT NOT NULL REFERENCES workspace_files(id),PRIMARY KEY(conversation_id,file_id))",
      "CREATE TABLE IF NOT EXISTS workspace_metrics(task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,first_started INTEGER NOT NULL,last_started INTEGER NOT NULL,finished INTEGER)",
      "CREATE TABLE IF NOT EXISTS workspace_workflows(conversation_id TEXT PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE,stage INTEGER NOT NULL CHECK(stage BETWEEN 0 AND 2),state TEXT NOT NULL CHECK(state IN ('running','completed','failed','cancelled')),updated INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS workspace_approvals(id TEXT PRIMARY KEY,draft TEXT NOT NULL,state TEXT NOT NULL CHECK(state IN ('pending','approved','rejected')),created INTEGER NOT NULL,decided INTEGER,conversation_id TEXT)",
      "CREATE TABLE IF NOT EXISTS workspace_schedules(id TEXT PRIMARY KEY,draft TEXT NOT NULL,next_at INTEGER NOT NULL,repeat_ms INTEGER NOT NULL CHECK(repeat_ms IN (0,86400000,604800000)),enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),created INTEGER NOT NULL,last_run INTEGER,last_error TEXT NOT NULL DEFAULT '',last_conversation TEXT)",
      "CREATE INDEX IF NOT EXISTS workspace_schedules_due ON workspace_schedules(enabled,next_at)",
      "CREATE TABLE IF NOT EXISTS workspace_trash(id TEXT PRIMARY KEY,title TEXT NOT NULL,payload TEXT NOT NULL,deleted_at INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS workspace_notice_reads(id TEXT PRIMARY KEY,read_at INTEGER NOT NULL)"
    ].join(';')+';');
  }
  get(table,id,label) {
    const row=this.s.one('SELECT * FROM '+table+' WHERE id=?',id);
    check(row,'Không tìm thấy '+label,404);return row;
  }
  saveProject(input) {
    const name=str(input.name,100,'Tên dự án'),description=str(input.description??'',2000,'Mô tả',false);
    let repo=str(input.repo??'',400,'GitHub URL',false);
    if(repo){
      let url;try{url=new URL(repo);}catch{fail('Đường dẫn GitHub không hợp lệ');}
      check(url.protocol==='https:'&&url.hostname==='github.com'&&!url.username&&!url.password&&!url.search&&!url.hash&&/^\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/?$/.test(url.pathname),'Chỉ nhập URL repository GitHub HTTPS');
      repo=url.origin+url.pathname.replace(/\/$/,'');
    }
    const id=input.id??randomUUID();check(isId(id),'ID dự án không hợp lệ');
    if(input.id)this.get('workspace_projects',id,'dự án');
    this.s.run('INSERT INTO workspace_projects(id,name,repo,description,created) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,repo=excluded.repo,description=excluded.description',id,name,repo,description,this.s.clock());
    return this.get('workspace_projects',id,'dự án');
  }
  saveDoc(input) {
    const title=str(input.title,100,'Tên tài liệu'),body=str(input.body,8000,'Nội dung tài liệu'),id=input.id??randomUUID();
    check(isId(id),'ID tài liệu không hợp lệ');if(input.id)this.get('workspace_docs',id,'tài liệu');
    this.s.run('INSERT INTO workspace_docs VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,body=excluded.body,updated=excluded.updated',id,title,body,this.s.clock());
    return {id,title,body,updated:this.s.clock()};
  }
  deleteDoc(id) {
    this.get('workspace_docs',id,'tài liệu');
    check(!this.s.one("SELECT id FROM workspace_approvals WHERE state='pending' AND instr(draft,?)>0",id)&&!this.s.one('SELECT id FROM workspace_schedules WHERE instr(draft,?)>0',id),'Tài liệu đang được sử dụng trong yêu cầu phê duyệt hoặc lịch giao việc.',409);
    this.s.run('DELETE FROM workspace_docs WHERE id=?',id);return {deleted:true};
  }
  uploadFile(input) {
    const name=str(input.name,150,'Tên tệp');
    check(!/[\x00-\x1f\x7f\\/]/.test(name),'Tên tệp không hợp lệ');
    const mime=input.mime||'application/octet-stream',data=input.data;
    check(FILE_TYPES.has(mime),'Định dạng tệp chưa được hỗ trợ');
    check(typeof data==='string'&&data.length>0&&data.length<=Math.ceil(MAX_FILE/3)*4&&/^[A-Za-z0-9+/]*={0,2}$/.test(data),'Tệp vượt giới hạn 512 KB hoặc mã hóa không hợp lệ',413);
    const bytes=Buffer.from(data,'base64');
    check(bytes.length>0&&bytes.length<=MAX_FILE&&bytes.toString('base64')===data,'Dữ liệu tệp không hợp lệ');
    const size=bytes.length;
    // Bound the library to prevent unbounded disk growth on a small Botkeep instance.
    const used=this.s.one('SELECT COALESCE(SUM(size),0) AS n FROM workspace_files').n;
    check(used+size<=8*1024*1024,'Kho tệp đã đạt giới hạn 8 MB. Hãy xóa tệp không dùng.',413);
    const id=randomUUID(),created=this.s.clock();
    this.s.run('INSERT INTO workspace_files VALUES(?,?,?,?,?,?)',id,name,mime,data,size,created);
    return {id,name,mime,size,created};
  }
  deleteFile(id) {
    this.get('workspace_files',id,'tệp');
    check(!this.s.one('SELECT file_id FROM workspace_file_links WHERE file_id=?',id)&&
      !this.s.one('SELECT id FROM workspace_trash WHERE instr(payload,?)>0',id)&&
      !this.s.one("SELECT id FROM workspace_approvals WHERE state='pending' AND instr(draft,?)>0",id)&&
      !this.s.one('SELECT id FROM workspace_schedules WHERE instr(draft,?)>0',id),'Tệp đang được sử dụng bởi nhiệm vụ, thùng rác, phê duyệt hoặc lịch.',409);
    this.s.run('DELETE FROM workspace_files WHERE id=?',id);return {deleted:true};
  }
  file(id) {return this.get('workspace_files',id,'tệp');}
  filesForConversation(id) {
    return this.s.q('SELECT f.id,f.name,f.mime,f.size FROM workspace_files f JOIN workspace_file_links l ON l.file_id=f.id WHERE l.conversation_id=? ORDER BY f.created,f.id',id);
  }
  fileForAgent(agent,taskId,fileId,token) {
    const task=this.s.activeTask(agent,taskId,token);
    check(this.s.one('SELECT file_id FROM workspace_file_links WHERE conversation_id=? AND file_id=?',task.conversation_id,fileId),'Không tìm thấy tệp của nhiệm vụ',404);
    this.s.touch(agent);return this.file(fileId);
  }
  validateDraft(input) {
    const kind=input.kind??'task',target=resolveAgentId(input.target??'muse-01');
    check(['task','chat','workflow'].includes(kind),'Loại công việc không hợp lệ');
    check(kind!=='workflow'||this.s.maxTurns>=3,'Quy trình cần cấu hình tối thiểu 3 lượt');
    check(target==='all'||Object.hasOwn(AGENTS,target),'AI nhận việc không hợp lệ');
    const title=str(input.title??'',100,'Tên nhiệm vụ',false);
    const text=str(input.text,10000,'Nội dung nhiệm vụ');
    const priority=input.priority??'normal';
    check(['low','normal','high'].includes(priority),'Ưu tiên không hợp lệ');
    const projectId=input.projectId||null;
    if(projectId){check(isId(projectId),'ID dự án không hợp lệ');this.get('workspace_projects',projectId,'dự án');}
    const select=(value,table,label)=>{
      check(Array.isArray(value)&&value.length<=3&&value.every(isId),'Chọn tối đa 3 '+label);
      const ids=[...new Set(value)];ids.forEach(id=>this.get(table,id,label));return ids;
    };
    const docIds=select(input.docIds??[],'workspace_docs','tài liệu');
    const fileIds=select(input.fileIds??[],'workspace_files','tệp');
    const approval=input.approval??false;
    check(typeof approval==='boolean','Yêu cầu phê duyệt không hợp lệ');
    return {kind,target,title,text,priority,projectId,docIds,fileIds,approval};
  }
  prompt(draft) {
    let text=draft.text;
    if(draft.projectId){
      const p=this.get('workspace_projects',draft.projectId,'dự án');
      text+='\n\n[Dự án] '+p.name+(p.repo?'\nGitHub: '+p.repo:'')+(p.description?'\n'+p.description:'');
    }
    for(const id of draft.docIds){
      const d=this.get('workspace_docs',id,'tài liệu');
      text+='\n\n[Tài liệu do chủ sở hữu chọn: '+d.title+']\n'+d.body;
    }
    for(const id of draft.fileIds){
      const f=this.file(id);
      text+='\n\n[Tệp đính kèm: '+f.name+'; ID '+f.id+'; '+f.mime+']';
      if(f.mime.startsWith('text/')||f.mime==='application/json'){
        const excerpt=Buffer.from(f.data,'base64').toString('utf8').slice(0,2200);
        text+='\n'+excerpt+(f.size>Buffer.byteLength(excerpt)?'\n[Đoạn trích; tệp đầy đủ có thể lấy qua Bridge.]':'');
      }else text+='\nTệp có thể lấy qua API tệp của nhiệm vụ, nếu connector hỗ trợ.';
    }
    if(draft.kind==='workflow')text+='\n\n[Quy trình Hub] Bước 1/3: lập kế hoạch. Hãy hoàn thành phần việc của bạn; Hub sẽ tự giao bước tiếp theo, không yêu cầu followup.';
    check(text.length<=12000,'Nội dung và tài liệu đính kèm vượt quá 12.000 ký tự. Hãy rút gọn yêu cầu hoặc chọn ít tài liệu.');
    return text;
  }
  dispatch(draft,sourceId=null) {
    const d=this.validateDraft(draft);
    const result=this.s.create({target:d.kind==='workflow'?'muse-01':d.target,text:this.prompt(d),title:d.title||(d.kind==='chat'?'Chat '+(names[d.target]||'cả nhóm'):d.kind==='workflow'?'Quy trình tự động':''),priority:d.priority,sourceId});
    if(result.duplicate)return result;
    const cid=result.conversationId;
    this.s.run('INSERT INTO workspace_links VALUES(?,?,?)',cid,d.projectId,d.kind);
    for(const id of d.fileIds)this.s.run('INSERT INTO workspace_file_links VALUES(?,?)',cid,id);
    if(d.kind==='workflow')this.s.run("INSERT INTO workspace_workflows VALUES(?,0,'running',?)",cid,this.s.clock());
    return result;
  }
  submit(input) {
    return this.s.tx(()=>{
      const d=this.validateDraft(input);this.prompt(d);
      if(!d.approval)return this.dispatch(d);
      const id=randomUUID();
      this.s.run("INSERT INTO workspace_approvals(id,draft,state,created) VALUES(?,?,'pending',?)",id,JSON.stringify(d),this.s.clock());
      return {approvalId:id,state:'pending'};
    });
  }
  decide(id,approved) {
    check(typeof approved==='boolean','Quyết định không hợp lệ');
    return this.s.tx(()=>{
      const a=this.get('workspace_approvals',id,'yêu cầu phê duyệt');
      check(a.state==='pending','Yêu cầu đã được xử lý',409);
      const result=approved?this.dispatch(JSON.parse(a.draft),'approval:'+id):null;
      this.s.run('UPDATE workspace_approvals SET state=?,decided=?,conversation_id=? WHERE id=?',approved?'approved':'rejected',this.s.clock(),result?.conversationId??null,id);
      return {state:approved?'approved':'rejected',conversationId:result?.conversationId??null};
    });
  }
  assignProject(cid,projectId) {
    this.s.conversation(cid);
    if(projectId!==null){check(isId(projectId),'ID dự án không hợp lệ');this.get('workspace_projects',projectId,'dự án');}
    this.s.run("INSERT INTO workspace_links VALUES(?,?,'task') ON CONFLICT(conversation_id) DO UPDATE SET project_id=excluded.project_id",cid,projectId);
    return {ok:true};
  }
  managed(cid) {return this.s.one("SELECT conversation_id FROM workspace_workflows WHERE conversation_id=? AND state='running'",cid);}
  startMetric(id) {
    const now=this.s.clock();
    this.s.run('INSERT INTO workspace_metrics(task_id,first_started,last_started) VALUES(?,?,?) ON CONFLICT(task_id) DO UPDATE SET last_started=excluded.last_started,finished=NULL',id,now,now);
  }
  finishMetric(id) {this.s.run('UPDATE workspace_metrics SET finished=? WHERE task_id=?',this.s.clock(),id);}
  advanceWorkflow(cid) {
    const w=this.s.one("SELECT * FROM workspace_workflows WHERE conversation_id=? AND state='running'",cid);
    if(!w)return;
    const last=this.s.one('SELECT * FROM tasks WHERE conversation_id=? ORDER BY rowid DESC LIMIT 1',cid);
    if(!last||last.state==='pending'||last.state==='processing')return;
    if(last.state!=='completed'){
      this.s.run('UPDATE workspace_workflows SET state=?,updated=? WHERE conversation_id=?',last.state==='cancelled'?'cancelled':'failed',this.s.clock(),cid);
      return;
    }
    if(w.stage===2){this.s.run("UPDATE workspace_workflows SET state='completed',updated=? WHERE conversation_id=?",this.s.clock(),cid);return;}
    const step=w.stage+1,to=TASK_KEYS[step];
    const text=step===1?'[Quy trình Hub 2/3] Dựa trên yêu cầu gốc và kế hoạch trong hội thoại, triển khai phần kỹ thuật và báo cáo kết quả. Hub sẽ giao kiểm duyệt tự động.':'[Quy trình Hub 3/3] Rà soát yêu cầu, kế hoạch và kết quả triển khai trong hội thoại. Kiểm thử, nêu lỗi và kết luận đạt/chưa đạt.';
    this.s.message(cid,'system',names[to]+': '+text,1);
    this.s.enqueue(cid,to,'system',text);
    this.s.run("UPDATE workspace_workflows SET stage=?,updated=? WHERE conversation_id=?",step,this.s.clock(),cid);
  }
  cancelWorkflow(cid) {this.s.run("UPDATE workspace_workflows SET state='cancelled',updated=? WHERE conversation_id=? AND state='running'",this.s.clock(),cid);}
  schedule(input) {
    return this.s.tx(()=>{
      const d=this.validateDraft(input.draft??{});this.prompt(d);
      const nextAt=input.nextAt,repeatMs=input.repeatMs??0;
      check(Number.isSafeInteger(nextAt)&&nextAt>=this.s.clock()-60000&&nextAt<=this.s.clock()+366*DAY,'Thời gian giao việc không hợp lệ');
      check([0,DAY,7*DAY].includes(repeatMs),'Chu kỳ không hợp lệ');
      const id=randomUUID();
      this.s.run('INSERT INTO workspace_schedules(id,draft,next_at,repeat_ms,enabled,created) VALUES(?,?,?,?,1,?)',id,JSON.stringify(d),nextAt,repeatMs,this.s.clock());
      return {id,nextAt,repeatMs,enabled:true};
    });
  }
  scheduleAction(id,enabled) {
    check(typeof enabled==='boolean','Trạng thái lịch không hợp lệ');
    const row=this.get('workspace_schedules',id,'lịch');
    check(!(enabled&&!row.repeat_ms&&row.last_run!==null),'Lịch một lần đã thực hiện, hãy tạo lịch mới',409);
    this.s.run("UPDATE workspace_schedules SET enabled=?,last_error='' WHERE id=?",enabled?1:0,id);return {ok:true};
  }
  removeSchedule(id) {
    this.get('workspace_schedules',id,'lịch');this.s.run('DELETE FROM workspace_schedules WHERE id=?',id);return {deleted:true};
  }
  tick() {
    const now=this.s.clock(),due=this.s.q('SELECT id FROM workspace_schedules WHERE enabled=1 AND next_at<=? ORDER BY next_at LIMIT 20',now);
    for(const {id} of due){
      try{
        this.s.tx(()=>{
          const row=this.get('workspace_schedules',id,'lịch');
          if(!row.enabled||row.next_at>now)return;
          const d=this.validateDraft(JSON.parse(row.draft));
          let result;
          if(d.approval)result=this.submit(d);
          else result=this.dispatch(d,'schedule:'+id+':'+row.next_at);
          const next=row.repeat_ms?row.next_at+(Math.floor((now-row.next_at)/row.repeat_ms)+1)*row.repeat_ms:row.next_at;
          this.s.run("UPDATE workspace_schedules SET next_at=?,enabled=?,last_run=?,last_error='',last_conversation=? WHERE id=?",next,row.repeat_ms?1:0,now,result.conversationId??null,id);
        });
      }catch(e){
        this.s.run('UPDATE workspace_schedules SET enabled=0,last_error=? WHERE id=?',String(e.status?e.message:'Lỗi xử lý lịch').slice(0,250),id);
      }
    }
    return due.length;
  }
  projectRows(id) {
    this.get('workspace_projects',id,'dự án');
    return this.s.q("SELECT c.id,c.state,c.created,l.kind,COALESCE(NULLIF(m.title,''),(SELECT substr(body,1,160) FROM messages WHERE conversation_id=c.id ORDER BY seq LIMIT 1),'') AS title FROM workspace_links l JOIN conversations c ON c.id=l.conversation_id LEFT JOIN conversation_meta m ON m.conversation_id=c.id WHERE l.project_id=? ORDER BY c.created DESC,c.rowid DESC LIMIT 100",id);
  }
  notices() {
    const now=this.s.clock(),items=[];
    for(const a of this.s.status()){
      if(!a.lastSeen||now-a.lastSeen>=180000)items.push({id:'offline:'+a.agent+':'+(a.lastSeen??0),level:'warning',title:a.name+' Offline',text:'Chưa có tín hiệu Bridge trong 3 phút.',created:a.lastSeen??now});
    }
    for(const t of this.s.q("SELECT id,agent,conversation_id,created FROM tasks WHERE state='failed' OR (state IN ('pending','processing') AND created<=?) ORDER BY created DESC LIMIT 50",now-600000)){
      const row=this.s.one('SELECT state FROM tasks WHERE id=?',t.id);
      items.push({id:row.state==='failed'?'failed:'+t.id:'overdue:'+t.id,level:row.state==='failed'?'danger':'warning',title:names[t.agent]+' · '+(row.state==='failed'?'Nhiệm vụ thất bại':'Nhiệm vụ quá 10 phút'),text:'Mở hội thoại để kiểm tra.',created:t.created,conversationId:t.conversation_id});
    }
    for(const a of this.s.q("SELECT id,created FROM workspace_approvals WHERE state='pending' ORDER BY created DESC LIMIT 50"))items.push({id:'approval:'+a.id,level:'info',title:'Chờ phê duyệt',text:'Có yêu cầu chưa được chủ sở hữu duyệt.',created:a.created});
    for(const r of this.s.q("SELECT id,created,last_error FROM workspace_schedules WHERE last_error<>'' ORDER BY created DESC LIMIT 30"))items.push({id:'schedule:'+r.id+':'+r.last_error,level:'danger',title:'Lịch đã tạm dừng',text:r.last_error,created:r.created});
    return items.sort((a,b)=>b.created-a.created).map(a=>({...a,read:Boolean(this.s.one('SELECT id FROM workspace_notice_reads WHERE id=?',a.id))})).slice(0,100);
  }
  markNotices() {
    return this.s.tx(()=>{const items=this.notices();for(const n of items)this.s.run('INSERT OR IGNORE INTO workspace_notice_reads VALUES(?,?)',n.id,this.s.clock());return {read:items.length};});
  }
  reports() {
    return TASK_KEYS.map(agent=>{
      const totals=this.s.one("SELECT COUNT(*) AS total,SUM(state='completed') AS completed,SUM(state='failed') AS failed,SUM(state='cancelled') AS cancelled,SUM(state IN ('pending','processing')) AS active FROM tasks WHERE agent=?",agent);
      const times=this.s.one("SELECT COUNT(*) AS measured,AVG(m.finished-m.last_started) AS avgMs,AVG(m.first_started-t.created) AS avgWaitMs FROM workspace_metrics m JOIN tasks t ON t.id=m.task_id WHERE t.agent=? AND t.state IN ('completed','failed') AND m.finished>=m.last_started",agent);
      const completed=Number(totals.completed||0),failed=Number(totals.failed||0);
      return {agent:names[agent],total:totals.total,completed,failed,cancelled:Number(totals.cancelled||0),active:Number(totals.active||0),successRate:completed+failed?completed/(completed+failed):null,...times};
    });
  }
  list() {
    const s=this.s;
    const draftRows=table=>s.q('SELECT * FROM '+table+' ORDER BY created DESC,rowid DESC LIMIT 100').map(({draft,...row})=>({...row,draft:JSON.parse(draft)}));
    return {
      projects:s.q('SELECT p.*, (SELECT COUNT(*) FROM workspace_links l WHERE l.project_id=p.id) AS taskCount FROM workspace_projects p ORDER BY p.created DESC,p.rowid DESC LIMIT 100'),
      chats:s.q("SELECT c.id,c.state,c.created,l.project_id,COALESCE(NULLIF(m.title,''),'Chat AI') AS title FROM workspace_links l JOIN conversations c ON c.id=l.conversation_id LEFT JOIN conversation_meta m ON m.conversation_id=c.id WHERE l.kind='chat' ORDER BY c.created DESC,c.rowid DESC LIMIT 100"),
      workflows:s.q("SELECT w.*,COALESCE(NULLIF(m.title,''),'Quy trình tự động') AS title FROM workspace_workflows w LEFT JOIN conversation_meta m ON m.conversation_id=w.conversation_id ORDER BY w.updated DESC LIMIT 100"),
      schedules:draftRows('workspace_schedules'),approvals:draftRows('workspace_approvals'),
      docs:s.q('SELECT id,title,substr(body,1,180) AS preview,updated FROM workspace_docs ORDER BY updated DESC LIMIT 100'),
      files:s.q('SELECT id,name,mime,size,created FROM workspace_files ORDER BY created DESC,rowid DESC LIMIT 100'),
      trash:s.q('SELECT id,title,deleted_at FROM workspace_trash ORDER BY deleted_at DESC,rowid DESC LIMIT 100'),
      notices:this.notices(),reports:this.reports()
    };
  }
  columns(table) {check(TABLES.includes(table),'Bảng sao lưu không hợp lệ');return this.s.q('PRAGMA table_info('+table+')').map(c=>c.name);}
  insertRow(table,row,{omitSeq=false}={}) {
    const cols=this.columns(table).filter(c=>!(omitSeq&&c==='seq'));
    check(row&&typeof row==='object'&&!Array.isArray(row)&&cols.every(c=>Object.hasOwn(row,c)),'Dữ liệu sao lưu không hợp lệ: '+table);
    const values=cols.map(c=>row[c]);
    check(values.every(v=>v===null||typeof v==='string'||typeof v==='number'&&Number.isFinite(v)),'Kiểu dữ liệu sao lưu không hợp lệ');
    this.s.run('INSERT INTO '+table+' ('+cols.join(',')+') VALUES ('+cols.map(()=>'?').join(',')+')',...values);
  }
  historySnapshot(id) {
    const tables={};
    for(const table of TRASH_TABLES){
      if(table==='conversations')tables[table]=this.s.q('SELECT * FROM conversations WHERE id=?',id);
      else if(table==='workspace_metrics')tables[table]=this.s.q('SELECT m.* FROM workspace_metrics m JOIN tasks t ON t.id=m.task_id WHERE t.conversation_id=?',id);
      else tables[table]=this.s.q('SELECT * FROM '+table+' WHERE conversation_id=?'+(table==='messages'?' ORDER BY seq':''),id);
    }
    for(const row of tables.tasks){row.lease_token=null;row.lease_until=null;}
    for(const row of tables.messages)row.delivered=1;
    const title=tables.conversation_meta[0]?.title||tables.messages[0]?.body?.slice(0,100)||'Hội thoại';
    this.s.run('INSERT INTO workspace_trash VALUES(?,?,?,?)',id,title,JSON.stringify(tables),this.s.clock());
  }
  restoreTrash(id) {
    return this.s.tx(()=>{
      const trash=this.get('workspace_trash',id,'mục thùng rác'),tables=JSON.parse(trash.payload);
      check(tables&&TRASH_TABLES.every(t=>Array.isArray(tables[t]))&&tables.conversations.length===1&&tables.conversations[0].id===id,'Dữ liệu thùng rác không hợp lệ');
      const cid=tables.conversations[0];
      check(['finished','cancelled'].includes(cid.state)&&tables.tasks.every(r=>r.conversation_id===id&&['completed','failed','cancelled'].includes(r.state)),'Chỉ khôi phục lịch sử đã kết thúc');
      check(['messages','conversation_meta','workspace_links','workspace_file_links','workspace_workflows'].every(t=>tables[t].every(r=>r.conversation_id===id)),'Dữ liệu thùng rác không hợp lệ');
      const taskIds=new Set(tables.tasks.map(r=>r.id));
      check(tables.workspace_metrics.every(r=>taskIds.has(r.task_id)),'Chỉ số thùng rác không hợp lệ');
      for(const row of tables.tasks){check(isId(row.id)&&TASK_KEYS.includes(row.agent),'Nhiệm vụ thùng rác không hợp lệ');row.lease_token=null;row.lease_until=null;}
      for(const row of tables.messages)row.delivered=1;
      for(const row of tables.workspace_workflows)if(row.state==='running')row.state='cancelled';
      for(const table of TRASH_TABLES)for(const row of tables[table])this.insertRow(table,row,{omitSeq:table==='messages'});
      this.s.run('DELETE FROM workspace_trash WHERE id=?',id);return {restored:true,conversationId:id};
    });
  }
  purgeTrash(id,confirmation) {
    check(confirmation==='XÓA VĨNH VIỄN','Cần xác nhận xóa vĩnh viễn');
    this.get('workspace_trash',id,'mục thùng rác');
    this.s.run('DELETE FROM workspace_trash WHERE id=?',id);return {deleted:true};
  }
  backup() {
    return this.s.tx(()=>{
      const tables=Object.fromEntries(TABLES.map(t=>[t,this.s.q('SELECT * FROM '+t)]));
      for(const r of tables.tasks){r.lease_token=null;r.lease_until=null;}
      const backup={format:'muse-hub-workspace',version:1,createdAt:this.s.clock(),tables};
      check(Buffer.byteLength(JSON.stringify(backup))<=MAX_BACKUP,'Bản sao lưu vượt giới hạn 12 MB. Hãy sao lưu SQLite khi Hub đã dừng.',413);
      return backup;
    });
  }
  restoreBackup(backup,confirmation) {
    check(confirmation==='KHÔI PHỤC','Cần xác nhận khôi phục');
    check(backup&&backup.format==='muse-hub-workspace'&&backup.version===1&&backup.tables&&typeof backup.tables==='object','Định dạng sao lưu không hợp lệ');
    check(Buffer.byteLength(JSON.stringify(backup))<=MAX_BACKUP,'Bản sao lưu quá lớn',413);
    const tables=backup.tables;
    check(Object.keys(tables).length===TABLES.length&&TABLES.every(t=>Array.isArray(tables[t])&&tables[t].length<=50000),'Các bảng sao lưu không hợp lệ');
    return this.s.tx(()=>{
      for(const t of TABLES.filter(t=>!['deleted_sources','workspace_notice_reads'].includes(t)))check(this.s.one('SELECT COUNT(*) AS n FROM '+t).n===0,'Chỉ khôi phục vào Hub trống. Không ghi đè dữ liệu đang có.',409);
      // Restore historical data only. Never re-execute a restored lease, Discord
      // outbox, scheduled job, workflow, or approval without new owner action.
      const live=new Set(tables.conversations.filter(r=>r.state==='active').map(r=>r.id));
      for(const r of tables.conversations){
        check(isId(r.id)&&['active','finished','cancelled'].includes(r.state),'Hội thoại sao lưu không hợp lệ');
        if(live.has(r.id))r.state='cancelled';
      }
      for(const r of tables.tasks){
        check(isId(r.id)&&isId(r.conversation_id)&&TASK_KEYS.includes(r.agent)&&states.includes(r.state),'Nhiệm vụ sao lưu không hợp lệ');
        if(['pending','processing'].includes(r.state)){r.state='cancelled';live.add(r.conversation_id);}
        r.lease_token=null;r.lease_until=null;
      }
      for(const r of tables.conversations)if(live.has(r.id))r.state='cancelled';
      for(const r of tables.messages)r.delivered=1;
      for(const r of tables.workspace_workflows)if(r.state==='running')r.state='cancelled';
      for(const r of tables.workspace_projects){
        check(isId(r.id)&&typeof r.name==='string'&&r.name.length<=100&&typeof r.description==='string'&&r.description.length<=2000&&typeof r.repo==='string'&&(!r.repo||/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(r.repo)),'Dự án sao lưu không hợp lệ');
      }
      for(const r of tables.workspace_docs)check(isId(r.id)&&typeof r.title==='string'&&r.title.length<=100&&typeof r.body==='string'&&r.body.length<=8000,'Tài liệu sao lưu không hợp lệ');
      for(const r of [...tables.workspace_schedules,...tables.workspace_approvals]){
        let d;try{d=JSON.parse(r.draft);}catch{fail('Yêu cầu trong bản sao lưu không hợp lệ');}
        check(d&&['task','chat','workflow'].includes(d.kind)&&(d.target==='all'||TASK_KEYS.includes(d.target))&&typeof d.title==='string'&&typeof d.text==='string'&&d.title.length<=100&&d.text.length<=10000&&['low','normal','high'].includes(d.priority)&&typeof d.approval==='boolean'&&Array.isArray(d.docIds)&&Array.isArray(d.fileIds)&&d.docIds.length<=3&&d.fileIds.length<=3&&d.docIds.every(isId)&&d.fileIds.every(isId)&&(!d.projectId||isId(d.projectId)),'Yêu cầu sao lưu không hợp lệ');
      }
      for(const r of tables.workspace_schedules)r.enabled=0;
      for(const r of tables.workspace_approvals)if(r.state==='pending')r.state='rejected';
      let fileBytes=0;
      for(const r of tables.workspace_files){
        check(isId(r.id)&&typeof r.name==='string'&&r.name.length<=150&&!/[\x00-\x1f\x7f\\/]/.test(r.name)&&FILE_TYPES.has(r.mime)&&typeof r.data==='string'&&r.data.length<=Math.ceil(MAX_FILE/3)*4,'Tệp sao lưu không hợp lệ');
        const b=Buffer.from(r.data,'base64');check(b.length===r.size&&b.length>0&&b.length<=MAX_FILE&&b.toString('base64')===r.data,'Tệp sao lưu không hợp lệ');
        fileBytes+=b.length;
      }
      check(fileBytes<=8*1024*1024,'Kho tệp sao lưu vượt giới hạn',413);
      for(const r of tables.workspace_trash){
        check(isId(r.id)&&typeof r.payload==='string','Thùng rác sao lưu không hợp lệ');
        let payload;try{payload=JSON.parse(r.payload);}catch{fail('Thùng rác sao lưu không hợp lệ');}
        check(payload&&TRASH_TABLES.every(t=>Array.isArray(payload[t])),'Thùng rác sao lưu không hợp lệ');
      }
      for(const t of TABLES){
        for(const row of tables[t]){
          if(t==='deleted_sources'||t==='workspace_notice_reads'){
            const key=t==='deleted_sources'?'source_id':'id';
            if(this.s.one('SELECT '+key+' FROM '+t+' WHERE '+key+'=?',row[key]))continue;
          }
          this.insertRow(t,row);
        }
      }
      return {restored:true,conversations:tables.conversations.length,cancelled:live.size};
    });
  }
}
