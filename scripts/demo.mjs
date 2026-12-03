import {Store} from '../src/store.mjs';import {createApi} from '../src/api.mjs';import {randomBytes} from 'node:crypto';
const ids=['owner','muse-01','muse-02','muse-03'],keys=Object.fromEntries(ids.map(id=>[id,randomBytes(32).toString('hex')]));const store=new Store();const server=createApi(store,keys);
await new Promise(r=>server.listen(0,'127.0.0.1',r));const url=`http://127.0.0.1:${server.address().port}`;
async function api(who,path,data){const r=await fetch(url+path,{method:data===undefined?'GET':'POST',headers:{Authorization:`Bearer ${keys[who]}`,'Content-Type':'application/json'},...(data===undefined?{}:{body:JSON.stringify(data)})});if(!r.ok)throw Error(await r.text());return r.json();}
try{
 const {conversationId}=await api('owner','/v1/owner/conversations',{text:'Kiem tra du an mau va phan cong cong viec.',target:'muse-01'});
 async function work(id,text,followups=[]){const {task}=await api(id,'/v1/agent/claim',{});if(!task)throw Error('Missing task: '+id);await api(id,`/v1/agent/tasks/${task.id}/complete`,{leaseToken:task.leaseToken,text,followups});}
 await work('muse-01','Toi se phan cong cho Developer va Reviewer.',[{to:'muse-02',text:'Kiem tra code.'},{to:'muse-03',text:'Kiem tra bao mat.'}]);
 await Promise.all([work('muse-02','Da kiem tra code (mo phong).',[{to:'muse-03',text:'Vui long review ket qua.'}]),work('muse-03','Da kiem tra bao mat (mo phong).')]);
 await work('muse-03','Review xong (mo phong).',[{to:'muse-01',text:'Tong hop ket qua.'}]);await work('muse-01','Da tong hop bao cao (mo phong).');
 const c=await api('owner',`/v1/owner/conversations/${conversationId}`);for(const m of c.messages)console.log(`${m.sender}: ${m.text}`);console.log('Final state:',c.state,'| tasks:',c.tasks.length);if(c.state!=='finished')throw Error('Conversation not finished');
}finally{await new Promise(r=>server.close(r));store.close();}
