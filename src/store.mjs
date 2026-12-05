import { DatabaseSync } from 'node:sqlite';
import { randomUUID, createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { AGENTS, resolveAgentId } from './config.mjs';
import { Workspace } from './workspace.mjs';
export class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const assert = (condition, message, status = 400) => { if (!condition) throw new HttpError(status, message); };
const clean = (value, max = 12000) => { assert(typeof value === 'string' && value.trim().length > 0 && value.length <= max, `Nội dung phải có từ 1 đến ${max} ký tự`); return value.trim(); };
const validAgent = id => Object.hasOwn(AGENTS, id);
export class Store {
  constructor(path = ':memory:', { clock = Date.now, leaseMs = 300000, maxAttempts = 3, maxTurns = 9 } = {}) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path); this.clock = clock; this.leaseMs = leaseMs; this.maxAttempts = maxAttempts; this.maxTurns = maxTurns;
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS conversations(id TEXT PRIMARY KEY, state TEXT NOT NULL, created INTEGER NOT NULL, source_id TEXT UNIQUE);
      CREATE TABLE IF NOT EXISTS messages(seq INTEGER PRIMARY KEY AUTOINCREMENT, conversation_id TEXT NOT NULL REFERENCES conversations(id), sender TEXT NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL, delivered INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id), agent TEXT NOT NULL, sender TEXT NOT NULL, body TEXT NOT NULL, state TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, lease_token TEXT, lease_until INTEGER, created INTEGER NOT NULL, result TEXT);
      CREATE INDEX IF NOT EXISTS tasks_agent ON tasks(agent,state,created);
      CREATE TABLE IF NOT EXISTS presence(agent TEXT PRIMARY KEY, seen INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS deleted_sources(source_id TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS conversation_meta(
        conversation_id TEXT PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE,
        title TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
        pinned INTEGER NOT NULL DEFAULT 0 CHECK(pinned IN (0,1)),
        priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high')),
        updated INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS discord_feedback(message_id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id), last_state TEXT NOT NULL DEFAULT '');
      CREATE INDEX IF NOT EXISTS tasks_conversation_state ON tasks(conversation_id,state);
      CREATE INDEX IF NOT EXISTS discord_feedback_conversation ON discord_feedback(conversation_id);
      CREATE INDEX IF NOT EXISTS messages_outbox_sender ON messages(delivered,sender,seq);`);
    this.txDepth=0;this.workspace=new Workspace(this);
  }
  close() { this.db.close(); }
  q(sql, ...args) { return this.db.prepare(sql).all(...args); }
  one(sql, ...args) { return this.db.prepare(sql).get(...args); }
  run(sql, ...args) { return this.db.prepare(sql).run(...args); }
  tx(fn) {
    const nested=this.txDepth>0,savepoint='muse_nested_'+this.txDepth;
    this.db.exec(nested?'SAVEPOINT '+savepoint:'BEGIN IMMEDIATE');this.txDepth++;
    try {
      const result=fn();this.db.exec(nested?'RELEASE '+savepoint:'COMMIT');return result;
    }catch(e){
      if(nested)this.db.exec('ROLLBACK TO '+savepoint+'; RELEASE '+savepoint);
      else this.db.exec('ROLLBACK');
      throw e;
    }finally{this.txDepth--;}
  }
  message(cid, sender, body, delivered = 0) { this.run('INSERT INTO messages(conversation_id,sender,body,created,delivered) VALUES(?,?,?,?,?)', cid,sender,body,this.clock(),delivered); }
  enqueue(cid, agent, sender, body) { const id = randomUUID(); this.run("INSERT INTO tasks(id,conversation_id,agent,sender,body,state,created) VALUES(?,?,?,?,?,'pending',?)",id,cid,agent,sender,body,this.clock()); return id; }
  create({target='muse-01', text, sourceId=null, title='', priority='normal'} = {}) {
    target=resolveAgentId(target);
    text=clean(text); assert(target==='all'||validAgent(target),'Không xác định được người nhận');
    assert(typeof title==='string'&&title.length<=100,'Tên nhiệm vụ tối đa 100 ký tự');
    assert(['low','normal','high'].includes(priority),'Mức độ ưu tiên không hợp lệ');
    title=title.trim();
    if(sourceId!==null) assert(typeof sourceId==='string' && sourceId.length<=100,'sourceId không hợp lệ');
    return this.tx(()=>{
      if(sourceId!==null) { const previous=this.one('SELECT id FROM conversations WHERE source_id=?',sourceId); if(previous) return {conversationId:previous.id,duplicate:true}; if(this.one('SELECT source_id FROM deleted_sources WHERE source_id=?',sourceId))return {conversationId:null,duplicate:true,deleted:true}; }
      const id=randomUUID(); this.run("INSERT INTO conversations VALUES(?,'active',?,?)",id,this.clock(),sourceId);
      if(title||priority!=='normal')this.run('INSERT INTO conversation_meta(conversation_id,title,priority,updated) VALUES(?,?,?,?)',id,title,priority,this.clock());
      this.message(id,'owner',text,1);
      const targets=target==='all'?Object.keys(AGENTS):[target];
      const taskIds=targets.map(agent=>this.enqueue(id,agent,'owner',text)); return {conversationId:id,taskIds};
    });
  }
  reply(cid,{target='muse-01',text}={}) {
    target=resolveAgentId(target);
    text=clean(text);assert(target==='all'||validAgent(target),'Không xác định được người nhận');
    return this.tx(()=>{const c=this.one('SELECT state FROM conversations WHERE id=?',cid);assert(c,'Không tìm thấy cuộc hội thoại',404);assert(c.state!=='cancelled','Cuộc hội thoại đã bị hủy',409);
      assert(!this.workspace.managed(cid),'Quy trình tự động đang chạy; hãy chờ hoàn tất hoặc hủy trước khi giao việc thủ công',409);
      const targets=target==='all'?Object.keys(AGENTS):[target];const count=this.one('SELECT COUNT(*) AS n FROM tasks WHERE conversation_id=?',cid).n;
      assert(count+targets.length<=this.maxTurns,'Đã đạt giới hạn số lượt; hãy bắt đầu cuộc hội thoại mới',409);
      this.run("UPDATE conversations SET state='active' WHERE id=?",cid);this.message(cid,'owner',text,1);
      return {conversationId:cid,taskIds:targets.map(agent=>this.enqueue(cid,agent,'owner',text))};});
  }
  touch(agent) { this.run('INSERT INTO presence(agent,seen) VALUES(?,?) ON CONFLICT(agent) DO UPDATE SET seen=excluded.seen',agent,this.clock()); }
  settle(cid) { const active=this.one("SELECT COUNT(*) AS n FROM tasks WHERE conversation_id=? AND state IN ('pending','processing')",cid).n; if(!active) this.run("UPDATE conversations SET state='finished' WHERE id=? AND state='active'",cid); }
  recover() {
    const expired=this.q("SELECT * FROM tasks WHERE state='processing' AND lease_until<=?",this.clock());
    for(const t of expired) {
      const failed=t.attempts>=this.maxAttempts;
      this.run('UPDATE tasks SET state=?,lease_token=NULL,lease_until=NULL WHERE id=?',failed?'failed':'pending',t.id);
      if(failed){this.message(t.conversation_id,'system',`${AGENTS[t.agent]?.name||t.agent}: nhiệm vụ thất bại sau khi hết thời hạn xử lý.`);this.workspace.finishMetric(t.id);this.workspace.advanceWorkflow(t.conversation_id);}
      this.settle(t.conversation_id);
    }
  }
  peek(agent) { return this.tx(()=>{this.touch(agent);this.recover();const pending=this.one("SELECT COUNT(*) AS n FROM tasks WHERE agent=? AND state='pending'",agent).n;return {pending,ready:pending>0&&!this.one("SELECT id FROM tasks WHERE agent=? AND state='processing'",agent)};}); }
  // Versioned, authenticated heartbeat. No claim or lease renewal occurs here.
  heartbeat(agent) {
    return this.tx(()=>{
      this.touch(agent);this.recover();
      const pending=this.one("SELECT COUNT(*) AS n FROM tasks WHERE agent=? AND state='pending'",agent).n;
      const next=this.one("SELECT id FROM tasks WHERE agent=? AND state='pending' ORDER BY created,rowid LIMIT 1",agent);
      const current=this.one("SELECT id,lease_until FROM tasks WHERE agent=? AND state='processing'",agent);
      return {agent,pending,ready:pending>0&&!current,nextTaskId:next?.id??null,
        processing:Boolean(current),activeTaskId:current?.id??null,leaseUntil:current?.lease_until??null,serverTime:this.clock()};
    });
  }
  claim(agent) { return this.tx(()=>{
    this.touch(agent); this.recover();
    if(this.one("SELECT id FROM tasks WHERE agent=? AND state='processing'",agent)) return {task:null};
    const t=this.one("SELECT * FROM tasks WHERE agent=? AND state='pending' ORDER BY created,rowid LIMIT 1",agent); if(!t) return {task:null};
    const leaseToken=randomUUID(),leaseUntil=this.clock()+this.leaseMs;
    this.run("UPDATE tasks SET state='processing',attempts=attempts+1,lease_token=?,lease_until=? WHERE id=?",leaseToken,leaseUntil,t.id);
    this.workspace.startMetric(t.id);
    const attachments=this.workspace.filesForConversation(t.conversation_id).map(f=>({...f,path:'/v1/agent/tasks/'+t.id+'/files/'+f.id}));
    const context=this.q('SELECT sender,body AS text,created FROM messages WHERE conversation_id=? ORDER BY seq',t.conversation_id);
    return {task:{id:t.id,conversationId:t.conversation_id,agent:t.agent,sender:t.sender,text:t.body,leaseToken,leaseUntil,context,turnBudgetRemaining:Math.max(0,this.maxTurns-this.one('SELECT COUNT(*) AS n FROM tasks WHERE conversation_id=?',t.conversation_id).n),...(attachments.length?{attachments}:{})}};
  }); }
  activeTask(agent,id,token) { const t=this.one('SELECT * FROM tasks WHERE id=? AND agent=?',id,agent); assert(t,'Không tìm thấy nhiệm vụ',404); assert(t.state==='processing' && typeof token==='string' && t.lease_token===token && t.lease_until>this.clock(),'Quyền xử lý nhiệm vụ đã hết hạn, bị hủy hoặc không hợp lệ',409); return t; }
  renew(agent,id,token) { return this.tx(()=>{this.activeTask(agent,id,token);this.touch(agent);const leaseUntil=this.clock()+this.leaseMs;this.run('UPDATE tasks SET lease_until=? WHERE id=?',leaseUntil,id);return {leaseUntil};}); }
  complete(agent,id,{leaseToken,text,followups=[],failed=false}={}) {
    text=clean(text); assert(Array.isArray(followups)&&followups.length<=2,'Chỉ được chuyển giao tối đa hai nhiệm vụ tiếp theo'); assert(typeof failed==='boolean','Giá trị failed không hợp lệ');
    followups=followups.map(f=>{const to=resolveAgentId(f?.to);assert(f && validAgent(to)&&to!==agent,'Nhiệm vụ chuyển giao phải gửi cho một Muse khác');return {to,text:clean(f.text,4000)};});
    assert(!failed||followups.length===0,'Nhiệm vụ thất bại không thể chuyển giao công việc tiếp theo');
    return this.tx(()=>{
      const previous=this.one('SELECT state,lease_token FROM tasks WHERE id=? AND agent=?',id,agent);
      if(previous && ['completed','failed'].includes(previous.state) && typeof leaseToken==='string' && previous.lease_token===leaseToken) return {duplicate:true,acceptedFollowups:0};
      const t=this.activeTask(agent,id,leaseToken); this.touch(agent);
      this.run('UPDATE tasks SET state=?,result=?,lease_until=NULL WHERE id=?',failed?'failed':'completed',text,id);
      this.message(t.conversation_id,agent,failed?`[THẤT BẠI] ${text}`:text);
      const count=this.one('SELECT COUNT(*) AS n FROM tasks WHERE conversation_id=?',t.conversation_id).n;
      const managed=this.workspace.managed(t.conversation_id);
      const accepted=managed?[]:followups.slice(0,Math.max(0,this.maxTurns-count));
      for(const f of accepted) {this.message(t.conversation_id,agent,`→ ${AGENTS[f.to].name}: ${f.text}`);this.enqueue(t.conversation_id,f.to,agent,f.text);}
      if(accepted.length<followups.length) this.message(t.conversation_id,'system',managed?'Hub tự điều phối quy trình; không tạo lượt chuyển giao thủ công.':'Cuộc hội thoại đã đạt giới hạn số lượt. Đã dừng giao thêm nhiệm vụ.');
      this.workspace.finishMetric(id);this.workspace.advanceWorkflow(t.conversation_id);
      this.settle(t.conversation_id);return {acceptedFollowups:accepted.length,blockedFollowups:followups.length-accepted.length};
    });
  }
  cancel(cid) { return this.tx(()=>{const c=this.one('SELECT state FROM conversations WHERE id=?',cid);assert(c,'Không tìm thấy cuộc hội thoại',404);if(c.state!=='active')return {state:c.state};this.run("UPDATE conversations SET state='cancelled' WHERE id=?",cid);this.run("UPDATE tasks SET state='cancelled',lease_token=NULL,lease_until=NULL WHERE conversation_id=? AND state IN ('pending','processing')",cid);this.workspace.cancelWorkflow(cid);this.message(cid,'system','Đã hủy theo yêu cầu của chủ sở hữu.');return {state:'cancelled'};}); }
  // The snapshot represents the exact set and eligibility of conversations at confirmation time.
  deleteSnapshot() {
    const rows=this.q("SELECT c.id,c.state,EXISTS(SELECT 1 FROM tasks t WHERE t.conversation_id=c.id AND t.state IN ('pending','processing')) AS busy FROM conversations c ORDER BY c.id");
    const active=rows.filter(c=>c.state==='active'||c.busy).length;
    const snapshot=createHash('sha256').update(JSON.stringify(rows.map(c=>[c.id,c.state,c.busy]))).digest('hex');
    return {total:rows.length,active,deletable:rows.length-active,snapshot};
  }
  previewDeleteAll() { return this.tx(()=>this.deleteSnapshot()); }
  deleteConversations({mode,ids,snapshot,confirmation}={}) {
    assert(mode==='selected'||mode==='all','Chế độ xóa không hợp lệ');
    if(mode==='selected'){
      assert(Array.isArray(ids)&&ids.length>0&&ids.length<=300&&ids.every(id=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)),'Hãy chọn từ 1 đến 300 nhiệm vụ hợp lệ');
      ids=[...new Set(ids)];
    }else{
      assert(typeof snapshot==='string'&&/^[a-f0-9]{64}$/.test(snapshot)&&confirmation==='XÓA TẤT CẢ','Cần xác nhận xóa tất cả nhiệm vụ');
    }
    return this.tx(()=>{
      if(mode==='all'){
        const current=this.deleteSnapshot();
        assert(current.snapshot===snapshot,'Danh sách nhiệm vụ đã thay đổi. Hãy mở lại hộp xác nhận.',409);
        assert(current.active===0,'Hãy hủy hoặc hoàn tất các nhiệm vụ đang hoạt động trước khi xóa tất cả.',409);
        for(const row of this.q('SELECT id FROM conversations'))this.workspace.historySnapshot(row.id);
        // One atomic move to trash; retain source identifiers solely to prevent Discord event replay.
        this.run('INSERT OR IGNORE INTO deleted_sources(source_id) SELECT source_id FROM conversations WHERE source_id IS NOT NULL');
        for(const table of ['discord_feedback','conversation_meta','messages','tasks','conversations'])this.run('DELETE FROM '+table);
        return {deletedCount:current.total};
      }
      // Validate every selected item before making changes; a conflict rolls back the whole batch.
      const rows=ids.map(id=>{
        const c=this.one('SELECT id,state,source_id FROM conversations WHERE id=?',id);
        assert(c,'Một nhiệm vụ đã không còn tồn tại. Hãy làm mới danh sách.',404);
        const busy=this.one("SELECT COUNT(*) AS n FROM tasks WHERE conversation_id=? AND state IN ('pending','processing')",id).n;
        assert(c.state!=='active'&&!busy,'Hãy hủy nhiệm vụ đang chờ hoặc đang xử lý trước khi xóa.',409);
        return c;
      });
      for(const c of rows){
        this.workspace.historySnapshot(c.id);
        if(c.source_id!==null)this.run('INSERT OR IGNORE INTO deleted_sources(source_id) VALUES(?)',c.source_id);
        for(const table of ['discord_feedback','conversation_meta','messages','tasks'])this.run('DELETE FROM '+table+' WHERE conversation_id=?',c.id);
        this.run('DELETE FROM conversations WHERE id=?',c.id);
      }
      return {deletedCount:rows.length};
    });
  }
  deleteConversation(id) {
    this.deleteConversations({mode:'selected',ids:[id]});
    return {deleted:true,conversationId:id};
  }
  status() { return this.tx(()=>{this.recover();return Object.keys(AGENTS).map(agent=>({agent,...AGENTS[agent],lastSeen:this.one('SELECT seen FROM presence WHERE agent=?',agent)?.seen??null,counts:Object.fromEntries(this.q('SELECT state,COUNT(*) AS n FROM tasks WHERE agent=? GROUP BY state',agent).map(r=>[r.state,r.n]))}));}); }
  conversation(id) { const c=this.one('SELECT id,state,created FROM conversations WHERE id=?',id);assert(c,'Không tìm thấy cuộc hội thoại',404);return {...c,messages:this.q('SELECT sender,body AS text,created FROM messages WHERE conversation_id=? ORDER BY seq',id),tasks:this.q('SELECT id,agent,state,attempts FROM tasks WHERE conversation_id=? ORDER BY rowid',id)}; }
  getConversationMeta(id) {
    assert(this.one('SELECT id FROM conversations WHERE id=?',id),'Không tìm thấy cuộc hội thoại',404);
    const row=this.one('SELECT title,note,pinned,priority,updated FROM conversation_meta WHERE conversation_id=?',id);
    return {title:row?.title||'',note:row?.note||'',pinned:Boolean(row?.pinned),priority:row?.priority||'normal',updated:row?.updated??null};
  }
  updateConversationMeta(id,changes={}) {
    assert(changes&&typeof changes==='object'&&!Array.isArray(changes),'Dữ liệu cập nhật không hợp lệ');
    const keys=Object.keys(changes);
    assert(keys.length>0&&keys.every(key=>['title','note','priority','pinned'].includes(key)),'Trường cập nhật không hợp lệ');
    const current=this.getConversationMeta(id);
    const next={...current};
    if('title' in changes){
      assert(typeof changes.title==='string'&&changes.title.length<=100,'Tên nhiệm vụ tối đa 100 ký tự');
      next.title=changes.title.trim();
    }
    if('note' in changes){
      assert(typeof changes.note==='string'&&changes.note.length<=3000,'Ghi chú tối đa 3000 ký tự');
      next.note=changes.note.trim();
    }
    if('priority' in changes){
      assert(['low','normal','high'].includes(changes.priority),'Mức độ ưu tiên không hợp lệ');
      next.priority=changes.priority;
    }
    if('pinned' in changes){
      assert(typeof changes.pinned==='boolean','Trạng thái ghim không hợp lệ');
      next.pinned=changes.pinned;
    }
    return this.tx(()=>{
      this.run('INSERT INTO conversation_meta(conversation_id,title,note,pinned,priority,updated) VALUES(?,?,?,?,?,?) ON CONFLICT(conversation_id) DO UPDATE SET title=excluded.title,note=excluded.note,pinned=excluded.pinned,priority=excluded.priority,updated=excluded.updated',
        id,next.title,next.note,next.pinned?1:0,next.priority,this.clock());
      return this.getConversationMeta(id);
    });
  }
  dashboardOverview() {
    this.recover();
    const byState=Object.fromEntries(this.q('SELECT state,COUNT(*) AS n FROM tasks GROUP BY state').map(row=>[row.state,row.n]));
    const conversations=this.one('SELECT COUNT(*) AS n FROM conversations').n;
    const outboxPending=this.one('SELECT COUNT(*) AS n FROM messages WHERE delivered=0').n;
    const oldestPendingAt=this.one("SELECT MIN(created) AS first FROM tasks WHERE state='pending'").first;
    const last24h=this.one('SELECT COUNT(*) AS n FROM tasks WHERE created>=?',this.clock()-86400000).n;
    return {conversations,outboxPending,oldestPendingAt,last24h,tasks:{
      pending:byState.pending||0,processing:byState.processing||0,
      completed:byState.completed||0,failed:byState.failed||0,cancelled:byState.cancelled||0
    }};
  }
  dashboardTrends(days=7) {
    assert(Number.isInteger(days)&&days>=1&&days<=31,'Số ngày thống kê không hợp lệ');
    const today=new Date(this.clock()).toISOString().slice(0,10);
    const first=this.clock()-(days+1)*86400000;
    const rows=this.q("SELECT strftime('%Y-%m-%d',created/1000,'unixepoch') AS day,COUNT(*) AS n FROM tasks WHERE created>=? GROUP BY day",first);
    const counts=new Map(rows.map(r=>[r.day,r.n]));
    const result=[];
    const base=new Date(today+'T00:00:00.000Z').getTime();
    for(let i=days-1;i>=0;i--) {
      const day=new Date(base-i*86400000).toISOString().slice(0,10);
      result.push({day,count:counts.get(day)||0});
    }
    return result;
  }
  recentActivity(limit=12) {
    assert(Number.isInteger(limit)&&limit>=1&&limit<=30,'Giới hạn hoạt động không hợp lệ');
    return this.q('SELECT seq,conversation_id AS conversationId,sender,body AS text,created FROM messages ORDER BY seq DESC LIMIT ?',limit)
      .map(row=>({...row,text:row.text.slice(0,420)}));
  }
  conversationFilters({status='all',search='',agent='all',scope='all',pinned='all',priority='all',sort='recent'}={}) {
    assert(['all','pending','processing','completed','failed','cancelled'].includes(status),'Trạng thái lọc không hợp lệ');
    assert(typeof search==='string'&&search.length<=120,'Từ khóa tìm kiếm không hợp lệ');
    assert(scope==='all'||scope==='history','Phạm vi lọc không hợp lệ');
    assert(pinned==='all'||pinned==='true','Bộ lọc ghim không hợp lệ');
    assert(priority==='all'||['low','normal','high'].includes(priority),'Bộ lọc ưu tiên không hợp lệ');
    assert(['recent','oldest','priority'].includes(sort),'Thứ tự sắp xếp không hợp lệ');
    const normalized=resolveAgentId(agent);
    assert(agent==='all'||Object.hasOwn(AGENTS,normalized),'Bộ lọc AI không hợp lệ');
    const where=[],args=[];
    if(status!=='all'){where.push('status=?');args.push(status);}
    if(scope==='history')where.push("status IN ('completed','failed','cancelled')");
    if(pinned==='true')where.push('pinned=1');
    if(priority!=='all'){where.push('priority=?');args.push(priority);}
    if(search.trim()){
      const needle=search.trim();
      where.push('(instr(lower(preview),lower(?))>0 OR instr(lower(id),lower(?))>0 OR instr(lower(title),lower(?))>0 OR instr(lower(note),lower(?))>0 OR EXISTS(SELECT 1 FROM messages m WHERE m.conversation_id=rows.id AND instr(lower(m.body),lower(?))>0))');
      args.push(needle,needle,needle,needle,needle);
    }
    if(agent!=='all'){where.push('EXISTS(SELECT 1 FROM tasks t WHERE t.conversation_id=rows.id AND t.agent=?)');args.push(normalized);}
    const base=[
      'WITH rows AS (',
      'SELECT c.id,c.state,c.created,c.rowid AS sortrow,',
      '(SELECT m.body FROM messages m WHERE m.conversation_id=c.id ORDER BY m.seq LIMIT 1) AS preview,',
      "(SELECT GROUP_CONCAT(DISTINCT t.agent) FROM tasks t WHERE t.conversation_id=c.id) AS agents,",
      "COALESCE((SELECT x.title FROM conversation_meta x WHERE x.conversation_id=c.id),'') AS title,",
      "COALESCE((SELECT x.note FROM conversation_meta x WHERE x.conversation_id=c.id),'') AS note,",
      "COALESCE((SELECT x.priority FROM conversation_meta x WHERE x.conversation_id=c.id),'normal') AS priority,",
      "COALESCE((SELECT x.pinned FROM conversation_meta x WHERE x.conversation_id=c.id),0) AS pinned,",
      '(SELECT COUNT(*) FROM tasks t WHERE t.conversation_id=c.id) AS total,',
      "(SELECT COUNT(*) FROM tasks t WHERE t.conversation_id=c.id AND t.state='pending') AS pending,",
      "(SELECT COUNT(*) FROM tasks t WHERE t.conversation_id=c.id AND t.state='processing') AS processing,",
      "(SELECT COUNT(*) FROM tasks t WHERE t.conversation_id=c.id AND t.state='completed') AS completed,",
      "(SELECT COUNT(*) FROM tasks t WHERE t.conversation_id=c.id AND t.state='failed') AS failed,",
      "CASE WHEN c.state='cancelled' THEN 'cancelled'",
      "WHEN EXISTS(SELECT 1 FROM tasks t WHERE t.conversation_id=c.id AND t.state='processing') THEN 'processing'",
      "WHEN EXISTS(SELECT 1 FROM tasks t WHERE t.conversation_id=c.id AND t.state='pending') THEN 'pending'",
      "WHEN EXISTS(SELECT 1 FROM tasks t WHERE t.conversation_id=c.id AND t.state='failed') THEN 'failed'",
      "ELSE 'completed' END AS status FROM conversations c )"
    ].join(' ');
    return {base,where:where.length?' WHERE '+where.join(' AND '):'',args};
  }
  countConversations(options={}) {
    this.recover();
    const {base,where,args}=this.conversationFilters(options);
    return this.one(base+' SELECT COUNT(*) AS n FROM rows'+where,...args).n;
  }
  listConversations({limit=30,offset=0,status='all',search='',agent='all',scope='all',pinned='all',priority='all',sort='recent'}={}) {
    assert(Number.isInteger(limit)&&limit>=1&&limit<=100&&Number.isInteger(offset)&&offset>=0&&offset<=100000,'Phân trang không hợp lệ');
    this.recover();
    const {base,where,args}=this.conversationFilters({status,search,agent,scope,pinned,priority,sort});
    const order=sort==='oldest'?'created ASC,sortrow ASC':
      sort==='priority'?"pinned DESC,CASE priority WHEN 'high' THEN 3 WHEN 'normal' THEN 2 ELSE 1 END DESC,created DESC,sortrow DESC":
      'pinned DESC,created DESC,sortrow DESC';
    return this.q(base+' SELECT id,state,created,preview,agents,title,note,priority,pinned,total,pending,processing,completed,failed,status FROM rows'+where+
      ' ORDER BY '+order+' LIMIT ? OFFSET ?',...args,limit,offset);
  }
  trackDiscord(cid,messageId) { if(typeof messageId==='string'&&/^\d{17,20}$/.test(messageId))this.run('INSERT OR IGNORE INTO discord_feedback(message_id,conversation_id) VALUES(?,?)',messageId,cid); }
  discordConversationId(messageId) {
    if(messageId)return this.one('SELECT conversation_id AS id FROM discord_feedback WHERE message_id=?',messageId)?.id??this.one('SELECT id FROM conversations WHERE source_id=?',messageId)?.id;
    return this.one('SELECT conversation_id AS id FROM discord_feedback ORDER BY rowid DESC LIMIT 1')?.id??this.one('SELECT id FROM conversations WHERE source_id IS NOT NULL ORDER BY created DESC,rowid DESC LIMIT 1')?.id;
  }
  discordFeedback() { return this.tx(()=>{this.recover();return this.q(`WITH states AS (
    SELECT c.id,CASE WHEN c.state='cancelled' THEN 'cancelled'
      WHEN EXISTS(SELECT 1 FROM tasks t WHERE t.conversation_id=c.id AND t.state='processing') THEN 'processing'
      WHEN EXISTS(SELECT 1 FROM tasks t WHERE t.conversation_id=c.id AND t.state='pending') THEN 'pending'
      WHEN EXISTS(SELECT 1 FROM tasks t WHERE t.conversation_id=c.id AND t.state='failed') THEN 'failed'
      ELSE 'completed' END AS next_state FROM conversations c WHERE EXISTS(SELECT 1 FROM discord_feedback f WHERE f.conversation_id=c.id)
    ) SELECT f.message_id,f.last_state,s.next_state FROM discord_feedback f JOIN states s ON s.id=f.conversation_id WHERE f.last_state<>s.next_state ORDER BY f.rowid LIMIT 20`);}); }
  markDiscordFeedback(messageId,state) { this.run('UPDATE discord_feedback SET last_state=? WHERE message_id=?',state,messageId); }
  outbox(sender) {
    const senders=sender===undefined?null:Array.isArray(sender)?sender:[sender];
    if(senders?.length===0)return [];
    const filter=senders?` AND m.sender IN (${senders.map(()=>'?').join(',')})`:'';
    return this.q(`SELECT m.seq,m.conversation_id,m.sender,m.body,c.source_id FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE m.delivered=0${filter} ORDER BY m.seq LIMIT 20`,...(senders||[]));
  }
  delivered(seq) { this.run('UPDATE messages SET delivered=1 WHERE seq=?',seq); }
}
