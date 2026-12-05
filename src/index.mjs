import {config} from './config.mjs';
import {Store} from './store.mjs';
import {createApi} from './api.mjs';
const cfg=config(),store=new Store(cfg.dbPath),server=createApi(store,cfg.keys,{dashboardPassword:cfg.dashboardPassword,dashboardSecureCookie:cfg.dashboardSecureCookie});let stopDiscord,scheduler;
const bridgeOnly=process.argv.includes('--bridge-only');
try {
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(cfg.port,cfg.host,resolve);});
  const tick=()=>{try{store.workspace.tick();}catch(e){console.error('Lỗi bộ lập lịch:',e.name);}};
  tick();scheduler=setInterval(tick,5000);scheduler.unref();
  console.log('Muse AI Hub');
  console.log(`Cầu nối đang lắng nghe tại http://${cfg.host}:${cfg.port}`);
  if(cfg.dashboardPassword)console.log('Dashboard đã bật tại /dashboard (yêu cầu mật khẩu riêng).');
  if(!bridgeOnly&&cfg.discordToken){const {startDiscord}=await import('./discord.mjs');stopDiscord=await startDiscord(store,cfg);}else console.log('Chỉ chạy cầu nối: chưa kết nối Discord.');
}catch(e){console.error('Khởi động thất bại:',e.name);clearInterval(scheduler);server.close();store.close();process.exit(1);}
let closing=false;
async function shutdown(){
  if(closing)return;closing=true;clearInterval(scheduler);
  const timeout=setTimeout(()=>process.exit(1),5000);timeout.unref();
  try{
    await Promise.all([stopDiscord?.(),new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()))]);
    store.close();clearTimeout(timeout);process.exit(0);
  }catch(e){console.error('Dừng ứng dụng thất bại:',e.name);process.exit(1);}
}
process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
