import { createServer } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { HttpError } from './store.mjs';
import { createDashboard } from './dashboard.mjs';
const hash = x => createHash('sha256').update(x).digest();
async function body(req) {
  let size=0; const chunks=[];
  for await(const chunk of req) {size+=chunk.length;if(size>65536)throw new HttpError(413,'Nội dung yêu cầu quá lớn');chunks.push(chunk);}
  try {const b=JSON.parse(Buffer.concat(chunks).toString()||'{}');if(!b||typeof b!=='object'||Array.isArray(b))throw Error();return b;} catch {throw new HttpError(400,'JSON không hợp lệ');}
}
export function createApi(store,keys,{dashboardPassword='',dashboardSecureCookie=false}={}) {
  const dashboard=createDashboard(store,{password:dashboardPassword,secureCookie:dashboardSecureCookie});
  const digests=Object.entries(keys).map(([id,key])=>[id,hash(key)]); const limits=new Map();
  return createServer({requestTimeout:15000,headersTimeout:10000},async(req,res)=>{
    const reply=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));};
    try {
      const path=new URL(req.url,'http://localhost').pathname,method=req.method;
      if(await dashboard(req,res,path))return;
      if(method==='GET'&&path==='/health')return reply(200,{ok:true});
      const auth=req.headers.authorization||'';
      const digest=hash(auth.startsWith('Bearer ')?auth.slice(7):''); const who=digests.find(([,h])=>timingSafeEqual(digest,h))?.[0];
      if(!who)throw new HttpError(401,'Chưa được xác thực');
      const minute=Math.floor(Date.now()/60000),limit=limits.get(who); const n=limit?.minute===minute?limit.n+1:1;limits.set(who,{minute,n});if(n>120)throw new HttpError(429,'Đã vượt giới hạn số yêu cầu');
      let data;
      if(who==='owner') {
        if(method==='POST'&&path==='/v1/owner/conversations')data=store.create(await body(req));
        else if(method==='GET'&&path==='/v1/owner/status')data=store.status();
        else if(method==='GET'&&/^\/v1\/owner\/conversations\/[^/]+$/.test(path))data=store.conversation(path.split('/').at(-1));
        else if(method==='POST'&&/^\/v1\/owner\/conversations\/[^/]+\/reply$/.test(path))data=store.reply(path.split('/').at(-2),await body(req));
        else if(method==='POST'&&/^\/v1\/owner\/conversations\/[^/]+\/cancel$/.test(path))data=store.cancel(path.split('/').at(-2));
        else throw new HttpError(404,'Không tìm thấy đường dẫn API dành cho chủ sở hữu');
      } else {
        if(method==='GET'&&path==='/v1/agent/peek')data=store.peek(who);
        else if(method==='GET'&&path==='/v1/agent/heartbeat')data=store.heartbeat(who);
        else if(method==='POST'&&path==='/v1/agent/claim')data=store.claim(who);
        else if(method==='POST'&&/^\/v1\/agent\/tasks\/[^/]+\/complete$/.test(path))data=store.complete(who,path.split('/').at(-2),await body(req));
        else if(method==='POST'&&/^\/v1\/agent\/tasks\/[^/]+\/renew$/.test(path))data=store.renew(who,path.split('/').at(-2),(await body(req)).leaseToken);
        else if(method==='GET'&&/^\/v1\/agent\/tasks\/[^/]+\/files\/[^/]+$/.test(path)){
          const parts=path.split('/');const f=store.workspace.fileForAgent(who,parts.at(-3),parts.at(-1),req.headers['x-lease-token']);
          data={id:f.id,name:f.name,mime:f.mime,size:f.size,data:f.data};
        }
        else throw new HttpError(404,'Không tìm thấy đường dẫn API dành cho Muse');
      }
      reply(200,data);
    } catch(e) {if(!res.headersSent&&!res.destroyed)reply(e.status||500,{error:e.status?e.message:'Lỗi nội bộ'});if(!e.status)console.error('Lỗi nội bộ API:',e.name);}
  });
}
