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
    if(text==='!help')return await embed(channel,'Muse AI Hub | Hướng dẫn','Nhắn bình thường để giao việc cho Manager. Dùng các lệnh bên dưới để điều hành nhóm.',[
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
    const match=text.match(/^@(all|muse-0[123])\s+([\s\S]+)$/i);
    const r=store.create({target:match?match[1].toLowerCase():'muse-01',text:match?match[2]:text,sourceId:msg.id});
    store.trackDiscord(r.conversationId,msg.id);
  }catch(e){console.error('Discord command failed:',e.name);await send(channel,e.status?e.message:'Không thể xử lý lệnh. Dùng `!help`.').catch(()=>{});}
}
export async function syncDiscordFeedback(store,channel,botId){
  for(const row of store.discordFeedback()){
    try {
      const message=await channel.messages.fetch(row.message_id);
      await message.react(REACTIONS[row.next_state]);
      if(row.last_state&&row.last_state!==row.next_state){
        // Remove only this bot's old reaction, never another user's reaction.
        try{await message.reactions.resolve(REACTIONS[row.last_state])?.users.remove(botId);}catch(e){console.error('Discord reaction cleanup failed:',e.code||e.name);}
      }
      store.markDiscordFeedback(row.message_id,row.next_state);
    }catch(e){
      console.error('Discord reaction failed:',e.code||e.name);
      // Deleted message or missing access/permission: do not retry forever.
      if([10008,50001,50013].includes(Number(e.code)))store.markDiscordFeedback(row.message_id,row.next_state);
    }
  }
}
export async function sendDiscordResult(channel,webhook,m){
  const name=NAMES[m.sender]||m.sender;
  const chars=Array.from(m.body);
  for(let i=0;i<chars.length;i+=800){
    const part=chars.slice(i,i+800).join('');
    if(webhook)await webhook.send({username:name,content:part,allowedMentions:mentions});
    else {
      const payload={content:i===0?`**${name}**\n${part}`:part,allowedMentions:mentions};
      if(i===0&&snowflake(m.source_id)){
        try{await channel.send({...payload,reply:{messageReference:m.source_id,failIfNotExists:false}});}
        catch(e){if(![10008,50013].includes(Number(e.code)))throw e;await channel.send(payload);}
      }else await channel.send(payload);
    }
  }
}
export async function startDiscord(store,cfg){
  if(!snowflake(cfg.ownerId)||!snowflake(cfg.channelId))throw Error('Set DISCORD_OWNER_ID and DISCORD_CHANNEL_ID');
  const {Client,GatewayIntentBits,WebhookClient,Events}=await import('discord.js');
  const client=new Client({intents:[GatewayIntentBits.Guilds,GatewayIntentBits.GuildMessages,GatewayIntentBits.MessageContent]});
  const webhook=cfg.webhookUrl?new WebhookClient({url:cfg.webhookUrl}):null;
  let timer,busy=false;
  client.on(Events.MessageCreate,msg=>handleDiscordMessage(msg,store,cfg));
  client.once(Events.ClientReady,()=>{
    console.log('Discord ready:',client.user.tag);
    timer=setInterval(async()=>{
      if(busy)return;busy=true;
      try{
        const channel=await client.channels.fetch(cfg.channelId);if(!channel?.isTextBased()||!channel.send)throw Error('Invalid Discord channel');
        for(const m of store.outbox()){await sendDiscordResult(channel,webhook,m);store.delivered(m.seq);}
      }catch(e){console.error('Discord outbox failed:',e.code||e.name);}
      try{
        const channel=await client.channels.fetch(cfg.channelId);if(channel?.messages)await syncDiscordFeedback(store,channel,client.user.id);
      }catch(e){console.error('Discord feedback failed:',e.code||e.name);}finally{busy=false;}
    },2000);
  });
  client.on(Events.Error,e=>console.error('Discord client error:',e.name));
  await client.login(cfg.discordToken);return ()=>{clearInterval(timer);client.destroy();webhook?.destroy();};
}
