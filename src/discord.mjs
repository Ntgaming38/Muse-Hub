import { AGENTS, resolveAgentId } from './config.mjs';
import { displayName, displayText } from './display.mjs';

const NAMES = {...Object.fromEntries(Object.entries(AGENTS).map(([k,v])=>[k,v.name])),system:'Hệ thống Muse AI Hub'};
const CONVERSATION_LABELS = {active:'đang xử lý',finished:'đã hoàn thành',cancelled:'đã hủy'};
const ADDRESS_PATTERNS = [...new Set([1,...Object.values(AGENTS).map(agent=>agent.name.split(/\s+/u).length)])]
  .sort((a,b)=>b-a).map(words=>new RegExp(`^(\\S+(?:\\s+\\S+){${words-1}})(?:\\s+|$)`,'u'));
function addressedTask(input){
  for(const pattern of ADDRESS_PATTERNS){
    const match=input.match(pattern);if(!match)continue;
    const target=resolveAgentId(match[1]);
    if(target==='all'||Object.hasOwn(AGENTS,target))return {target,text:input.slice(match[0].length).trim()};
  }
  return null;
}
const LABELS = {pending:'\u{1F440} Chờ nhận',processing:'\u23F3 Đang xử lý',completed:'\u2705 Hoàn thành',failed:'\u274C Thất bại',cancelled:'\u{1F6D1} Đã hủy'};
const REACTIONS = {pending:'\u{1F440}',processing:'\u23F3',completed:'\u2705',failed:'\u274C',cancelled:'\u{1F6D1}'};
const COLORS = {pending:0x5865f2,processing:0xf0b232,completed:0x57f287,failed:0xed4245,cancelled:0x747f8d};
const mentions={parse:[],repliedUser:false};
const snowflake=id=>typeof id==='string'&&/^\d{17,20}$/.test(id);
const send=(channel,content)=>channel.send({content:displayText(content),allowedMentions:mentions});
const embed=async(channel,title,description,fields=[],color=0x5865f2)=>{
  title=displayText(title);
  description=displayText(description);
  fields=fields.map(f=>({...f,name:displayText(f.name),value:displayText(f.value)}));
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
    if(text==='!help')return await embed(channel,'Muse AI Hub | Hướng dẫn','Nhắn bình thường để giao việc cho AI Quản Lý. Có thể nhắc trực tiếp bot ở đầu tin nhắn hoặc gõ tên như bên dưới.',[
      {name:'Trò chuyện',value:'`@all <nội dung>` — cả nhóm\n`@AI Quản Lý <nội dung>` — điều phối công việc\n`@AI Lập Trình <nội dung>` — thực hiện công việc\n`@AI Kiểm Duyệt <nội dung>` — kiểm tra kết quả'},
      {name:'Quản lý công việc',value:'`!status` — trạng thái các AI\n`!show` — việc gần nhất (hoặc trả lời tin nhắn gốc)\n`!show ID` — xem chi tiết\n`!reply ID AI Lập Trình <nội dung>` — giao việc tiếp\n`!reply ID all <nội dung>` — tiếp tục với cả nhóm\n`!stop ID` — hủy nhiệm vụ'},
      {name:'Trạng thái',value:Object.values(LABELS).join('  · ')}]);
    if(text==='!status'){
      const agents=store.status();
      return await embed(channel,'Muse AI Hub | Đội ngũ AI','Tín hiệu gần đây xác nhận bộ kết nối đã liên lạc với Hub, chưa xác nhận AI đang xử lý công việc.',agents.map(a=>({name:`${a.lastSeen!==null&&Date.now()-a.lastSeen<180000?'\u{1F7E2}':'\u26AA'} ${a.name}`,value:`Chờ: **${a.counts.pending||0}** · Đang làm: **${a.counts.processing||0}**\nXong: **${a.counts.completed||0}** · Lỗi: **${a.counts.failed||0}**\n${a.lastSeen!==null?`Kết nối gần nhất: <t:${Math.floor(a.lastSeen/1000)}:R>`:'Chưa có tín hiệu kết nối'}`})));
    }
    if(text.startsWith('!reply ')){
      const m=text.match(/^!reply\s+(\S+)\s+([\s\S]+)$/),request=m?addressedTask(m[2]):null;
      if(!request?.text)return await send(channel,'Cú pháp: `!reply ID AI Lập Trình <nội dung>` hoặc `!reply ID all <nội dung>`');
      const r=store.reply(m[1],request);store.trackDiscord(r.conversationId,msg.id);return;
    }
    if(text.startsWith('!stop ')){const r=store.cancel(text.slice(6).trim());return await embed(channel,'Muse AI Hub | Hủy nhiệm vụ',r.state==='cancelled'?'Đã hủy các nhiệm vụ đang chờ và đang xử lý.':`Hội thoại ${CONVERSATION_LABELS[r.state]||'có trạng thái chưa xác định'}.`,[],COLORS.cancelled);}
    if(text==='!show'||text.startsWith('!show ')){
      const id=text==='!show'?store.discordConversationId(msg.reference?.messageId):text.slice(6).trim();
      if(!id)return await send(channel,'Không tìm thấy hội thoại. Dùng `!show ID` hoặc trả lời tin nhắn giao việc gốc bằng `!show`.');
      const c=store.conversation(id),state=conversationState(c);
      return await embed(channel,'Muse AI Hub | Chi tiết nhiệm vụ',`${LABELS[state]}\nMã hội thoại: \`${c.id}\``,c.tasks.map(t=>({name:NAMES[t.agent]||t.agent,value:`${LABELS[t.state]||t.state} · Số lần nhận: ${t.attempts}`})),COLORS[state]);
    }
    if(text.startsWith('!'))return await send(channel,'Lệnh không hợp lệ. Dùng `!help`.');
    const mention=text.match(/^<@!?(\d{17,20})>(?:\s+([\s\S]*))?$/);
    const request=text.startsWith('@')?addressedTask(text.slice(1)):null;
    let target='muse-01',body=text;
    if(mention){
      target=Object.entries(cfg.agentBotIds||{}).find(([,botId])=>botId===mention[1])?.[0];
      if(!target)return await send(channel,'Bot được nhắc đến không thuộc đội ngũ Muse AI Hub. Dùng `!help` để xem cách giao việc.');
      body=mention[2]?.trim()||'';
    }else if(request){target=request.target;body=request.text;}
    if(!body)return await send(channel,'Hãy nhập nội dung nhiệm vụ sau tên bot. Ví dụ: `@AI Lập Trình Lập bản nháp`.');
    const r=store.create({target,text:body,sourceId:msg.id});
    if(!r.deleted)store.trackDiscord(r.conversationId,msg.id);
  }catch(e){console.error('Không thể xử lý lệnh Discord:',e.name);await send(channel,e.status?e.message:'Không thể xử lý lệnh. Dùng `!help`.').catch(()=>{});}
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
        try{await message.reactions.resolve(REACTIONS[row.last_state])?.users.remove(botId);}catch(e){console.error('Không thể xóa biểu cảm trạng thái cũ:',e.code||e.name);}
      }
      if(!shouldStop())store.markDiscordFeedback(row.message_id,row.next_state);
    }catch(e){
      if(shouldStop())return;
      console.error('Không thể cập nhật biểu cảm trạng thái:',e.code||e.name);
      // Deleted message or missing access/permission: do not retry forever.
      if([10008,50001,50013].includes(Number(e.code)))store.markDiscordFeedback(row.message_id,row.next_state);
    }
  }
}
export async function sendDiscordResult(channel,webhook,m,{showName=true,shouldStop=()=>false}={}){
  const name=displayName(m.sender);
  const chars=Array.from(displayText(m.body));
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
  if(!snowflake(cfg.ownerId)||!snowflake(cfg.channelId))throw Error('Hãy cấu hình DISCORD_OWNER_ID và DISCORD_CHANNEL_ID');
  const tokens=cfg.discordTokens||{'muse-01':cfg.discordToken};
  const entries=Object.entries(tokens).filter(([,token])=>token);
  const multi=entries.length===3;
  if(!tokens['muse-01']||(!multi&&entries.length!==1)||entries.some(([agent])=>!Object.hasOwn(AGENTS,agent)))throw Error('Hãy cấu hình một bot AI Quản Lý hoặc đủ ba bot AI');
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
      .then(results=>{for(const result of results)if(result.status==='rejected')console.error('Không thể đóng kết nối Discord:',result.reason?.name||'Error');});
    return stopPromise;
  };
  const channelFor=async client=>{
    const channel=await client.channels.fetch(cfg.channelId);
    if(!channel?.isTextBased()||!channel.send)throw Error('Kênh Discord không hợp lệ');
    return channel;
  };
  const login=async(agent,token)=>{
    const client=clients.get(agent);
    let readyHandler,cancel,timeout;
    const ready=new Promise((resolve,reject)=>{
      readyHandler=resolve;
      cancel=()=>reject(Error('Đã hủy khởi động kết nối Discord'));
      startupCancels.add(cancel);
      client.once(Events.ClientReady,readyHandler);
      timeout=setTimeout(()=>reject(Error('Quá thời gian chờ khởi động kết nối Discord')),30000);
      timeout.unref?.();
    });
    try{
      await Promise.all([ready,Promise.resolve().then(()=>client.login(token))]);
      if(stopped)throw Error('Đã hủy khởi động kết nối Discord');
      console.log(`Discord đã sẵn sàng: ${NAMES[agent]} (${client.user.tag})`);
    }catch(e){
      console.error(`Đăng nhập Discord thất bại (${NAMES[agent]}):`,e.name);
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
      client.on(Events.Error,e=>console.error(`Lỗi kết nối Discord (${NAMES[agent]}):`,e.name));
    }
    if(!multi&&cfg.webhookUrl)webhook=new WebhookClient({url:cfg.webhookUrl});
    if(multi&&cfg.webhookUrl)console.log('Chế độ ba bot: kết quả được gửi bằng từng bot, bỏ qua DISCORD_WEBHOOK_URL.');
    await Promise.all(entries.map(([agent,token])=>login(agent,token)));

    const agentBotIds=Object.fromEntries([...clients].map(([agent,client])=>[agent,client.user.id]));
    if(new Set(Object.values(agentBotIds)).size!==entries.length)throw Error('Mỗi AI cần một tài khoản bot Discord khác nhau');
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
              if(!client.isReady())throw Error('Bot Discord đã mất kết nối');
              if(!channels.has(client))channels.set(client,await channelFor(client));
              if(stopped)return;
              await sendDiscordResult(channels.get(client),webhook,message,{showName:!multi,shouldStop:()=>stopped});
              if(stopped)return;
              store.delivered(message.seq);
              remaining--;
            }catch(e){
              if(stopped)return;
              console.error(`Không thể gửi kết quả Discord (${NAMES[agentFor(message.sender)]}):`,e.code||e.name);
              available=available.filter(sender=>clientFor(sender)!==client);
              break;
            }
          }
        }
        if(!stopped&&manager.isReady()){
          try{
            const channel=await channelFor(manager);
            if(!stopped&&channel.messages)await syncDiscordFeedback(store,channel,manager.user.id,()=>stopped);
          }catch(e){if(!stopped)console.error('Không thể cập nhật trạng thái Discord:',e.code||e.name);}
        }
      }catch(e){if(!stopped)console.error('Lỗi vòng gửi kết quả Discord:',e.code||e.name);}
      finally{busy=false;}
    },2000);
    return stop;
  }catch(e){await stop();throw e;}
}
