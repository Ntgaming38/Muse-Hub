import test from 'node:test';
import assert from 'node:assert/strict';
import { displayName, displayText, displayForUser } from '../src/display.mjs';
import { sendDiscordResult, handleDiscordMessage } from '../src/discord.mjs';

const mentions = { parse: [], repliedUser: false };
const legacy = /(?<![\p{L}\p{N}_-])(?:muse[-_]0?[1-3]|ai[-_]0?[1-3])(?![\p{L}\p{N}_-])/iu;

test('all three internal IDs and old aliases become Vietnamese names in display text', () => {
  assert.equal(displayText('muse-01, MUSE-02, muse-03; AI_01 AI_02 ai_03'),
    'AI Quản Lý, AI Lập Trình, AI Kiểm Duyệt; AI Quản Lý AI Lập Trình AI Kiểm Duyệt');
  assert.equal(displayText('1. **AI Lập Trình** Xin chào! AI Lập Trình (muse-02) đã kết nối.'),
    '1. **AI Lập Trình** Xin chào! AI Lập Trình đã kết nối.');
  assert.equal(displayText('muse-020 x-muse-02 foo_muse-01 muse-02_test muse-04'), 'muse-020 x-muse-02 foo_muse-01 muse-02_test muse-04');
  assert.equal(displayName('muse-01'), 'AI Quản Lý');
  assert.equal(displayName('muse-02'), 'AI Lập Trình');
  assert.equal(displayName('muse-03'), 'AI Kiểm Duyệt');
  assert.equal(displayName('system'), 'Hệ thống Muse AI Hub');
});

test('CLI presentation is recursively human-readable without mutating raw API data', () => {
  const raw = { task: { agent: 'muse-02', sender: 'muse-01', text: 'AI_03 kiểm tra' },
    context: [{ sender: 'muse-03', text: 'muse-01 đã lập kế hoạch' }] };
  const shown = displayForUser(raw);
  assert.deepEqual(shown, { task: { agent: 'AI Lập Trình', sender: 'AI Quản Lý', text: 'AI Kiểm Duyệt kiểm tra' },
    context: [{ sender: 'AI Kiểm Duyệt', text: 'AI Quản Lý đã lập kế hoạch' }] });
  assert.equal(raw.task.agent, 'muse-02');
  assert.equal(raw.context[0].sender, 'muse-03');
});

test('single bot Discord results and its webhook hide codes even in Muse-generated prose', async () => {
  const sent = [], hooks = [];
  const channel = { send: async payload => { sent.push(payload); } };
  const webhook = { send: async payload => { hooks.push(payload); } };
  const message = { sender: 'muse-02', body: '1. **AI Lập Trình** AI Lập Trình (muse-02) sẵn sàng. @everyone / AI_03.' };
  await sendDiscordResult(channel, null, message);
  await sendDiscordResult(channel, null, message, {showName: false});
  await sendDiscordResult(channel, webhook, message);
  assert.equal(sent[0].content, '**AI Lập Trình**\n1. **AI Lập Trình** AI Lập Trình sẵn sàng. @everyone / AI Kiểm Duyệt.');
  assert.equal(sent[1].content, '1. **AI Lập Trình** AI Lập Trình sẵn sàng. @everyone / AI Kiểm Duyệt.');
  assert.equal(hooks[0].username, 'AI Lập Trình');
  assert.equal(hooks[0].content, sent[1].content);
  for (const payload of [...sent, ...hooks]) {
    assert.doesNotMatch(payload.content, legacy);
    assert.deepEqual(payload.allowedMentions, mentions);
  }
});

test('long results are converted before Discord splits into 800-character chunks', async () => {
  const sent = [], channel = {send: async payload => { sent.push(payload); }};
  const message = { sender: 'muse-03', body: 'x'.repeat(790) + ' (muse-01) ' + 'y'.repeat(900) + ' AI_02' };
  await sendDiscordResult(channel, null, message, {showName:false});
  assert.ok(sent.length >= 3);
  assert.ok(sent.every(p => Array.from(p.content).length <= 800));
  assert.equal(sent.map(p => p.content).join(''), displayText(message.body));
  assert.doesNotMatch(sent.map(p => p.content).join(''), legacy);
});

test('status and task detail embeds hide internal IDs even when store returns legacy labels', async () => {
  const sent = [];
  const channel = {send: async payload => {sent.push(payload);}};
  const cfg = {ownerId:'123456789012345678',channelId:'123456789012345679'};
  const make = content => ({content,id:'223456789012345678',author:{id:cfg.ownerId,bot:false},channelId:cfg.channelId,channel});
  const store = {
    status:()=>[{name:'muse-02',counts:{pending:1,processing:0},lastSeen:null}],
    conversation:()=>({id:'conversation-123',state:'active',tasks:[{agent:'muse-02',state:'pending',attempts:0}]}),
  };
  await handleDiscordMessage(make('!status'),store,cfg);
  await handleDiscordMessage(make('!show conversation-123'),store,cfg);
  assert.equal(sent.length,2);
  for(const payload of sent)assert.doesNotMatch(JSON.stringify(payload),legacy);
  assert.equal(sent[0].embeds[0].fields[0].name.includes('AI Lập Trình'),true);
  assert.equal(sent[1].embeds[0].fields[0].name,'AI Lập Trình');
});

test('no-embed permission fallback also displays only friendly names', async () => {
  const sent = [];
  const channel={send:async payload=>{
    if(payload.embeds)throw Object.assign(Error('no embed'),{code:50013});
    sent.push(payload);
  }};
  const cfg={ownerId:'123456789012345678',channelId:'123456789012345679'};
  const store={status:()=>[{name:'muse-03',counts:{},lastSeen:null}]};
  await handleDiscordMessage({content:'!status',id:'223456789012345678',author:{id:cfg.ownerId,bot:false},channelId:cfg.channelId,channel},store,cfg);
  assert.equal(sent.length,1);
  assert.match(sent[0].content,/AI Kiểm Duyệt/);
  assert.doesNotMatch(sent[0].content,legacy);
});
