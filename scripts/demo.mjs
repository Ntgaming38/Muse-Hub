import {Store} from '../src/store.mjs';import {displayText} from '../src/display.mjs';import {createApi} from '../src/api.mjs';import {AGENTS} from '../src/config.mjs';import {randomBytes} from 'node:crypto';
const ids=['owner','muse-01','muse-02','muse-03'],keys=Object.fromEntries(ids.map(id=>[id,randomBytes(32).toString('hex')]));const store=new Store();const server=createApi(store,keys);
await new Promise(r=>server.listen(0,'127.0.0.1',r));const url=`http://127.0.0.1:${server.address().port}`;
async function api(who,path,data){const r=await fetch(url+path,{method:data===undefined?'GET':'POST',headers:{Authorization:`Bearer ${keys[who]}`,'Content-Type':'application/json'},...(data===undefined?{}:{body:JSON.stringify(data)})});if(!r.ok)throw Error(await r.text());return r.json();}
try{
 const {conversationId}=await api('owner','/v1/owner/conversations',{text:'Kiểm tra dự án mẫu và phân công công việc.',target:'muse-01'});
 async function work(id,text,followups=[]){const {task}=await api(id,'/v1/agent/claim',{});if(!task)throw Error('Không tìm thấy nhiệm vụ: '+(AGENTS[id]?.name||id));await api(id,`/v1/agent/tasks/${task.id}/complete`,{leaseToken:task.leaseToken,text,followups});}
 await work('muse-01','Tôi sẽ phân công cho AI Lập Trình và AI Kiểm Duyệt.',[{to:'muse-02',text:'Kiểm tra mã nguồn.'},{to:'muse-03',text:'Kiểm tra bảo mật.'}]);
 await Promise.all([work('muse-02','Đã kiểm tra mã nguồn (mô phỏng).',[{to:'muse-03',text:'Vui lòng kiểm duyệt kết quả.'}]),work('muse-03','Đã kiểm tra bảo mật (mô phỏng).')]);
 await work('muse-03','Đã kiểm duyệt xong (mô phỏng).',[{to:'muse-01',text:'Tổng hợp kết quả.'}]);await work('muse-01','Đã tổng hợp báo cáo (mô phỏng).');
 const c=await api('owner',`/v1/owner/conversations/${conversationId}`);
 const names={...Object.fromEntries(Object.entries(AGENTS).map(([id,agent])=>[id,agent.name])),owner:'Chủ sở hữu',system:'Hệ thống Muse AI Hub'};
 const states={active:'Đang thực hiện',finished:'Đã hoàn thành',cancelled:'Đã hủy'};
 for(const m of c.messages)console.log(`${names[m.sender]||m.sender}: ${displayText(m.text)}`);
 console.log('Trạng thái cuối:',states[c.state]||c.state,'| Số nhiệm vụ:',c.tasks.length);if(c.state!=='finished')throw Error('Cuộc hội thoại chưa hoàn thành');
}finally{await new Promise(r=>server.close(r));store.close();}
