import { AGENTS } from './config.mjs';
export async function startDiscord(store,cfg) {
  if(!/^\d{17,20}$/.test(cfg.ownerId)||!/^\d{17,20}$/.test(cfg.channelId))throw Error('Set DISCORD_OWNER_ID and DISCORD_CHANNEL_ID');
  const {Client,GatewayIntentBits,WebhookClient,Events}=await import('discord.js');
  const client=new Client({intents:[GatewayIntentBits.Guilds,GatewayIntentBits.GuildMessages,GatewayIntentBits.MessageContent]});
  const webhook=cfg.webhookUrl?new WebhookClient({url:cfg.webhookUrl}):null;
  const send=(channel,content)=>channel.send({content,allowedMentions:{parse:[]}});
  const names={...Object.fromEntries(Object.entries(AGENTS).map(([k,v])=>[k,v.name])),system:'Muse AI Hub System'};
  let timer,busy=false;
  client.on(Events.MessageCreate,async msg=>{
    if(msg.author.bot||msg.webhookId||msg.author.id!==cfg.ownerId||msg.channelId!==cfg.channelId)return;
    try {
      const text=msg.content.trim(); if(!text)return;
      if(text==='!help')return await send(msg.channel,'`@all <text>` | `@muse-01 <text>` | `@muse-02 <text>` | `@muse-03 <text>` | `!status` | `!stop <conversationId>` | `!show <conversationId>`\nPlain text goes to Muse 01. Use `!reply ID all <text>` or `!reply ID muse-02 <text>` to continue the same conversation.');
      if(text==='!status')return await send(msg.channel,store.status().map(a=>`${a.name}: ${a.lastSeen&&Date.now()-a.lastSeen<180000?'recent heartbeat':'not seen recently'} | pending ${a.counts.pending||0} | processing ${a.counts.processing||0}`).join('\n'));
      if(text.startsWith('!reply ')){const m=text.match(/^!reply (\S+) (all|muse-0[123])\s+([\s\S]+)$/);if(!m)return await send(msg.channel,'Usage: !reply ID all <text>');const r=store.reply(m[1],{target:m[2],text:m[3]});return await send(msg.channel,`Accepted reply. ID: ${r.conversationId}`);}
      if(text.startsWith('!stop ')){const r=store.cancel(text.slice(6).trim());return await send(msg.channel,`State: ${r.state}`);}
      if(text.startsWith('!show ')){const r=store.conversation(text.slice(6).trim());return await send(msg.channel,`${r.id}: ${r.state}\n${r.tasks.map(t=>`${t.agent}: ${t.state}`).join('\n')}`);}
      if(text.startsWith('!'))return await send(msg.channel,'Unknown command. Use !help.');
      const match=text.match(/^@(all|muse-0[123])\s+([\s\S]+)$/i);
      const target=match?match[1].toLowerCase():'muse-01';
      const r=store.create({target,text:match?match[2]:text,sourceId:msg.id});
      if(!r.duplicate)await send(msg.channel,`Accepted for ${target}. ID: ${r.conversationId}`);
    } catch(e){console.error('Discord command failed:',e.name);await send(msg.channel,e.status?e.message:'Command failed.').catch(()=>{});}
  });
  client.once(Events.ClientReady,()=>{
    console.log('Discord ready:',client.user.tag);
    timer=setInterval(async()=>{
      if(busy)return;busy=true;
      try{
        const channel=await client.channels.fetch(cfg.channelId);if(!channel?.isTextBased()||!channel.send)throw Error('Invalid Discord channel');
        for(const m of store.outbox()){
          const prefix=`[${names[m.sender]||m.sender}] [${m.conversation_id}]\n`;
          // Codepoint-safe chunks with headroom for Discord's 2000 UTF-16 unit limit.
          const chars=Array.from(m.body);for(let i=0;i<chars.length;i+=800){const content=prefix+chars.slice(i,i+800).join('');if(webhook)await webhook.send({username:names[m.sender]||m.sender,content,allowedMentions:{parse:[]}});else await send(channel,content);}
          store.delivered(m.seq);
        }
      }catch(e){console.error('Discord outbox failed:',e.name);}finally{busy=false;}
    },2000);
  });
  client.on(Events.Error,e=>console.error('Discord client error:',e.name));
  await client.login(cfg.discordToken);return ()=>{clearInterval(timer);client.destroy();webhook?.destroy();};
}
