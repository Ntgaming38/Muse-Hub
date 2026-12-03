import { AGENTS } from './config.mjs';

const NAMES = {...Object.fromEntries(Object.entries(AGENTS).map(([k,v])=>[k,v.name])),system:'Muse AI Hub System'};
const LABELS = {pending:'\u{1F440} Chờ nhận',processing:'\u23F3 Đang xử lý',completed:'\u2705 Hoàn thành',failed:'\u274C Thất bại',cancelled:'\u{1F6D1} Đã hủy'};
const REACTIONS = {pending:'\u{1F440}',processing:'\u23F3',completed:'\u2705',failed:'\u274C',cancelled:'\u{1F6D1}'};
const COLORS = {pending:0x5865f2,processing:0xf0b232,completed:0x57f287,failed:0xed4245,cancelled:0x747f8d};
const mentions={parse:[],repliedUser:false};
const snowflake=id=>typeof id==='string'&&/^\d{17,20}$/.test(id);
const send=(channel,content)=>channel.send({content,allowedMentions:mentions});
const embed=async(channel,title,description,fields=[],color=0x5865f2)=>{
  try{return await channel.send({embeds:[{title,description,fields,color,footer:{text:'Muse AI Hub'},timestamp:new Date().toISOString()}],allowedMentions:mentions});}
  catch(e){if(Number(e.code)!==50013)throw e;return send(channel,`**${title}**\n${description}\n${fields.map(f=>`**${f.name}**\n${f.value}`).join('\n\n')}`.slice(0,2000));}
};
export function conversationState(c){
  if(c.state==='cancelled')return 'cancelled';
  if(c.tasks.some(t=>t.state==='processing'))return 'processing';
  if(c.tasks.some(t=>t.state==='pending'))return 'pending';
  return c.tasks.some(t=>t.state==='failed')?'failed':'completed';
}
export async function handleDiscordMessage(msg,store,cfg){
  if(msg.author.bot||msg.webhookId||msg.author.id!==cfg.ownerId||msg.channelId!==cfg.channelId)return;
  const channel=msg.channel;
  try {
    const text=msg.content.trim();if(!text)return;
    if(text==='!help')return await embed(channel,'Muse AI Hub | Hướng dẫn','Nhắn bình thường để giao việc cho Manager. Có thể nhắc trực tiếp bot ở đầu tin nhắn để giao việc cho Muse tương ứng.',[
      {name:'Trò chuyện',value:'`@all <nội dung>` — cả nhóm\n`@muse-01 <nội dung>` — Manager\n`@muse-02 <nội dung>` — Developer\n`@muse-03 <nội dung>` — Reviewer'},
      {name:'Quản lý công việc',value:'`!status` — trạng thái Agent\n`!show` — việc gần nhất (hoặc reply tin nhắn gốc)\n`!show ID` — xem chi tiết\n`!reply ID all <nội dung>` — tiếp tục\n`!stop ID` — hủy nhiệm vụ'},
      {name:'Trạng thái',value:Object.values(LABELS).join('  · ')}]);
    if(text==='!status'){
      const agents=store.status();
      return await embed(channel,'Muse AI Hub | Đội ngũ AI','Heartbeat gần đây chỉ xác nhận connector đang kết nối.',agents.map(a=>({name:`${a.lastSeen!==null&&Date.now()-a.lastSeen<180000?'\u{1F7E2}':'\u26AA'} ${a.name}`,value:`Chờ: **${a.counts.pending||0}** · Đang làm: **${a.counts.processing||0}**\nXong: **${a.counts.completed||0}** · Lỗi: **${a.counts.failed||0}**\n${a.lastSeen!==null?`Heartbeat: <t:${Math.floor(a.lastSeen/1000)}:R>`:'Chưa có heartbeat'}`})));
    }
    if(text.startsWith('!reply ')){
      const m=text.match(/^!reply (\S+) (all|muse-0[123])\s+([\s\S]+)$/);if(!m)return await send(channel,'Cú pháp: `!reply ID all <nội dung>`');
      const r=store.reply(m[1],{target:m[2],text:m[3]});store.trackDiscord(r.conversationId,msg.id);return;
    }
    if(text.startsWith('!stop ')){const r=store.cancel(text.slice(6).trim());return await embed(channel,'Muse AI Hub | Hủy nhiệm vụ',r.state==='cancelled'?'Đã hủy các nhiệm vụ đang chờ và đang xử lý.':`Hội thoại đã ở trạng thái: ${r.state}`,[],COLORS.cancelled);}
    if(text==='!show'||text.startsWith('!show ')){
      const id=text==='!show'?store.discordConversationId(msg.reference?.messageId):text.slice(6).trim();
      if(!id)return await send(channel,'Không tìm thấy hội thoại. Dùng `!show ID` hoặc reply tin nhắn giao việc gốc.');
      const c=store.conversation(id),state=conversationState(c);
      return await embed(channel,'Muse AI Hub | Chi tiết nhiệm vụ',`${LABELS[state]}\nID: \`${c.id}\``,c.tasks.map(t=>({name:NAMES[t.agent]||t.agent,value:`${LABELS[t.state]||t.state} · Số lần nhận: ${t.attempts}`})),COLORS[state]);
    }
    if(text.startsWith('!'))return await send(channel,'Lệnh không hợp lệ. Dùng `!help`.');
    const mention=text.match(/^<@!?(\d{17,20})>(?:\s+([\s\S]*))?$/);
    const match=text.match(/^@(all|muse-0[123])(?:\s+([\s\S]*))?$/i);
    let target='muse-01',body=text;
    if(mention){
      target=Object.entries(cfg.agentBotIds||{}).find(([,botId])=>botId===mention[1])?.[0];
      if(!target)return await send(channel,'Bot được nhắc đến không thuộc đội ngũ Muse AI Hub. Dùng `!help` để xem cách giao việc.');
      body=mention[2]?.trim()||'';
    }else if(match){target=match[1].toLowerCase();body=match[2]?.trim()||'';}
    if(!body)return await send(channel,'Hãy nhập nội dung nhiệm vụ sau tên bot. Ví dụ: `@muse-02 Lập bản nháp`.');
    const r=store.create({target,text:body,sourceId:msg.id});
    store.trackDiscord(r.conversationId,msg.id);
  }catch(e){console.error('Discord command failed:',e.name);await send(channel,e.status?e.message:'Không thể xử lý lệnh. Dùng `!help`.').catch(()=>{});}
}
export async function syncDiscordFeedback(store,channel,botId,shouldStop=()=>false){
  if(shouldStop())return;
  for(const row of store.discordFeedback()){
    if(shouldStop())return;
    try {
      const message=await channel.messages.fetch(row.message_id);
      if(shouldStop())return;
      await message.react(REACTIONS[row.next_state]);
      if(shouldStop())return;
      if(row.last_state&&row.last_state!==row.next_state){
        // Remove only this bot's old reaction, never another user's reaction.
        try{await message.reactions.resolve(REACTIONS[row.last_state])?.users.remove(botId);}catch(e){console.error('Discord reaction cleanup failed:',e.code||e.name);}
      }
      if(!shouldStop())store.markDiscordFeedback(row.message_id,row.next_state);
    }catch(e){
      if(shouldStop())return;
      console.error('Discord reaction failed:',e.code||e.name);
      // Deleted message or missing access/permission: do not retry forever.
      if([10008,50001,50013].includes(Number(e.code)))store.markDiscordFeedback(row.message_id,row.next_state);
    }
  }
}
export async function sendDiscordResult(channel,webhook,m,{showName=true,shouldStop=()=>false}={}){
  const name=NAMES[m.sender]||m.sender;
  const chars=Array.from(m.body);
  for(let i=0;i<chars.length;i+=800){
    if(shouldStop())return;
    const part=chars.slice(i,i+800).join('');
    if(webhook)await webhook.send({username:name,content:part,allowedMentions:mentions});
    else {
      const payload={content:i===0&&(showName||m.sender==='system')?`**${name}**\n${part}`:part,allowedMentions:mentions};
      if(i===0&&snowflake(m.source_id)){
        try{await channel.send({...payload,reply:{messageReference:m.source_id,failIfNotExists:false}});}
        catch(e){if(shouldStop())return;if(![10008,50013].includes(Number(e.code)))throw e;await channel.send(payload);}
      }else await channel.send(payload);
    }
  }
}
export async function startDiscord(store,cfg,runtime){
  if(!snowflake(cfg.ownerId)||!snowflake(cfg.channelId))throw Error('Set DISCORD_OWNER_ID and DISCORD_CHANNEL_ID');
  const tokens=cfg.discordTokens||{'muse-01':cfg.discordToken};
  const entries=Object.entries(tokens).filter(([,token])=>token);
  const multi=entries.length===3;
  if(!tokens['muse-01']||(!multi&&entries.length!==1)||entries.some(([agent])=>!Object.hasOwn(AGENTS,agent)))throw Error('Configure one Manager bot or all three Muse bots');
  const discord=runtime||await import('discord.js');
  const {Client,GatewayIntentBits,WebhookClient,Events}=discord;
  const every=discord.setInterval||setInterval,clear=discord.clearInterval||clearInterval;
  const clients=new Map(),startupCancels=new Set();
  let webhook,timer,stopPromise,busy=false,stopped=false;

  const stop=()=>{
    if(stopped)return stopPromise;
    stopped=true;
    if(timer!==undefined)clear(timer);
    for(const cancel of startupCancels)cancel();
    const resources=[...clients.values(),...(webhook?[webhook]:[])];
    stopPromise=Promise.allSettled(resources.map(resource=>Promise.resolve().then(()=>resource.destroy())))
      .then(results=>{for(const result of results)if(result.status==='rejected')console.error('Discord cleanup failed:',result.reason?.name||'Error');});
    return stopPromise;
  };
  const channelFor=async client=>{
    const channel=await client.channels.fetch(cfg.channelId);
    if(!channel?.isTextBased()||!channel.send)throw Error('Invalid Discord channel');
    return channel;
  };
  const login=async(agent,token)=>{
    const client=clients.get(agent);
    let readyHandler,cancel,timeout;
    const ready=new Promise((resolve,reject)=>{
      readyHandler=resolve;
      cancel=()=>reject(Error('Discord startup cancelled'));
      startupCancels.add(cancel);
      client.once(Events.ClientReady,readyHandler);
      timeout=setTimeout(()=>reject(Error('Discord startup timed out')),30000);
      timeout.unref?.();
    });
    try{
      await Promise.all([ready,Promise.resolve().then(()=>client.login(token))]);
      if(stopped)throw Error('Discord startup cancelled');
      console.log(`Discord ready: ${client.user.tag} (${agent})`);
    }catch(e){
      console.error(`Discord login failed (${agent}):`,e.name);
      throw e;
    }finally{
      clearTimeout(timeout);
      startupCancels.delete(cancel);
      client.removeListener(Events.ClientReady,readyHandler);
    }
  };

  try{
    for(const [agent] of entries){
      const intents=agent==='muse-01'
        ?[GatewayIntentBits.Guilds,GatewayIntentBits.GuildMessages,GatewayIntentBits.MessageContent]
        :[GatewayIntentBits.Guilds];
      const client=new Client({intents});
      clients.set(agent,client);
      client.on(Events.Error,e=>console.error(`Discord client error (${agent}):`,e.name));
    }
    if(!multi&&cfg.webhookUrl)webhook=new WebhookClient({url:cfg.webhookUrl});
    if(multi&&cfg.webhookUrl)console.log('Three-bot mode: DISCORD_WEBHOOK_URL is ignored.');
    await Promise.all(entries.map(([agent,token])=>login(agent,token)));

    const agentBotIds=Object.fromEntries([...clients].map(([agent,client])=>[agent,client.user.id]));
    if(new Set(Object.values(agentBotIds)).size!==entries.length)throw Error('Each Muse requires a different Discord bot account');
    const manager=clients.get('muse-01');
    const messageConfig={...cfg,agentBotIds};
    // Only Manager receives commands. The shared Hub routes work to all three Muse queues.
    manager.on(Events.MessageCreate,msg=>{if(!stopped)return handleDiscordMessage(msg,store,messageConfig);});

    timer=every(async()=>{
      if(busy||stopped)return;
      busy=true;
      try{
        const agentFor=sender=>multi&&sender!=='system'?sender:'muse-01';
        const clientFor=sender=>clients.get(agentFor(sender));
        let available=[...Object.keys(AGENTS),'system'].filter(sender=>clientFor(sender).isReady());
        let remaining=20;
        const channels=new Map();
        // Keep chronological order, skipping only senders that cannot deliver this tick.
        while(remaining>0&&available.length&&!stopped){
          const pending=store.outbox(available).slice(0,remaining);
          if(!pending.length)break;
          for(const message of pending){
            if(stopped)return;
            const client=clientFor(message.sender);
            try{
              if(!client.isReady())throw Error('Discord client disconnected');
              if(!channels.has(client))channels.set(client,await channelFor(client));
              if(stopped)return;
              await sendDiscordResult(channels.get(client),webhook,message,{showName:!multi,shouldStop:()=>stopped});
              if(stopped)return;
              store.delivered(message.seq);
              remaining--;
            }catch(e){
              if(stopped)return;
              console.error(`Discord outbox failed (${agentFor(message.sender)}):`,e.code||e.name);
              available=available.filter(sender=>clientFor(sender)!==client);
              break;
            }
          }
        }
        if(!stopped&&manager.isReady()){
          try{
            const channel=await channelFor(manager);
            if(!stopped&&channel.messages)await syncDiscordFeedback(store,channel,manager.user.id,()=>stopped);
          }catch(e){if(!stopped)console.error('Discord feedback failed:',e.code||e.name);}
        }
      }catch(e){if(!stopped)console.error('Discord delivery loop failed:',e.code||e.name);}
      finally{busy=false;}
    },2000);
    return stop;
  }catch(e){await stop();throw e;}
}
