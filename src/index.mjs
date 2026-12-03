import {config} from './config.mjs';
import {Store} from './store.mjs';
import {createApi} from './api.mjs';
const cfg=config(),store=new Store(cfg.dbPath),server=createApi(store,cfg.keys);let stopDiscord;
const bridgeOnly=process.argv.includes('--bridge-only');
try {
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(cfg.port,cfg.host,resolve);});
  console.log('Muse AI Hub');
  console.log(`Bridge listening on http://${cfg.host}:${cfg.port}`);
  if(!bridgeOnly&&cfg.discordToken){const {startDiscord}=await import('./discord.mjs');stopDiscord=await startDiscord(store,cfg);}else console.log('Bridge only: no Discord connection.');
}catch(e){console.error('Startup failed:',e.name);server.close();store.close();process.exit(1);}
let closing=false;
async function shutdown(){
  if(closing)return;closing=true;
  const timeout=setTimeout(()=>process.exit(1),5000);timeout.unref();
  try{
    await Promise.all([stopDiscord?.(),new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()))]);
    store.close();clearTimeout(timeout);process.exit(0);
  }catch(e){console.error('Shutdown failed:',e.name);process.exit(1);}
}
process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
