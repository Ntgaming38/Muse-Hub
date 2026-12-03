import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { config } from '../src/config.mjs';
import { Store } from '../src/store.mjs';
import { createApi } from '../src/api.mjs';
import { handleDiscordMessage } from '../src/discord.mjs';

const env = {
  OWNER_API_KEY: 'owner-test-key-'.repeat(4),
  MUSE_01_KEY: 'first-test-key-'.repeat(4),
  MUSE_02_KEY: 'second-test-key-'.repeat(4),
  MUSE_03_KEY: 'third-test-key-'.repeat(4),
};

test('API nhận tên AI thân thiện bằng khóa cũ và vẫn tách quyền từng Muse', async t => {
  const cfg = config(env), store = new Store();
  const server = createApi(store, cfg.keys);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    store.close();
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (key, path, body) => fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  assert.equal((await request('wrong-test-key', '/v1/agent/peek')).status, 401);
  assert.equal((await request(env.MUSE_02_KEY, '/v1/owner/status')).status, 404);
  const text = 'Giữ nguyên nội dung có AI_01 và muse-02 trong câu.';
  const created = await request(env.OWNER_API_KEY, '/v1/owner/conversations', { target: ' AI Quản Lý ', text });
  assert.equal(created.status, 200);
  const conversation = await created.json();
  assert.equal((await (await request(env.MUSE_02_KEY, '/v1/agent/claim', {})).json()).task, null);
  const { task } = await (await request(env.MUSE_01_KEY, '/v1/agent/claim', {})).json();
  assert.equal(task.agent, 'muse-01');
  assert.equal(task.text, text);
  assert.equal(task.conversationId, conversation.conversationId);
  const path = `/v1/agent/tasks/${task.id}/complete`;
  assert.equal((await request(env.MUSE_02_KEY, path, { leaseToken: task.leaseToken, text: 'Không đúng người nhận' })).status, 404);
  const completed = await request(env.MUSE_01_KEY, path, {
    leaseToken: task.leaseToken,
    text: 'Đã lập kế hoạch',
    followups: [{ to: 'AI Lập Trình', text: 'Thực hiện bản nháp' }],
  });
  assert.equal(completed.status, 200);
  assert.equal((await completed.json()).acceptedFollowups, 1);
  const next = (await (await request(env.MUSE_02_KEY, '/v1/agent/claim', {})).json()).task;
  assert.equal(next.agent, 'muse-02');
  assert.equal(next.sender, 'muse-01');
  assert.equal(next.conversationId, task.conversationId);
  assert.ok(next.context.some(message => message.sender === 'muse-01' && message.text === 'Đã lập kế hoạch'));
  assert.equal((await (await request(env.MUSE_03_KEY, '/v1/agent/claim', {})).json()).task, null);
  const reply = await request(env.OWNER_API_KEY, `/v1/owner/conversations/${task.conversationId}/reply`, {
    target: 'AI_03', text: 'Kiểm tra bổ sung',
  });
  assert.equal(reply.status, 200);
  assert.equal((await (await request(env.MUSE_03_KEY, '/v1/agent/claim', {})).json()).task.agent, 'muse-03');
});

test('Bí danh không cho phép tự chuyển việc và tên Unicode vẫn tới đúng hàng đợi', t => {
  const store = new Store();
  t.after(() => store.close());
  const created = store.create({ target: 'AI_01', text: 'Lập kế hoạch' });
  const task = store.claim('muse-01').task;
  for (const to of ['AI Quản Lý', '  ai   quản   lý  ', 'AI Quản Lý'.normalize('NFD'), 'AI_01', 'muse-01']) {
    assert.throws(() => store.complete('muse-01', task.id, {
      leaseToken: task.leaseToken, text: 'Không được tự giao lại', followups: [{ to, text: 'Lặp lại' }],
    }), error => error.status === 400);
  }
  assert.equal(store.conversation(created.conversationId).tasks[0].state, 'processing');
  assert.equal(store.outbox().length, 0);
  store.complete('muse-01', task.id, {
    leaseToken: task.leaseToken,
    text: 'Chuyển đúng người nhận',
    followups: [{ to: '  ai   lập   trình  '.normalize('NFD'), text: 'Thực hiện' }],
  });
  const next = store.claim('muse-02').task;
  assert.equal(next.agent, 'muse-02');
  assert.equal(next.sender, 'muse-01');
  assert.equal(next.text, 'Thực hiện');
  store.complete('muse-02', next.id, {
    leaseToken: next.leaseToken,
    text: 'Đã thực hiện',
    followups: [{ to: 'AI Kiểm Duyệt', text: 'Kiểm tra' }],
  });
  assert.equal(store.claim('muse-03').task.conversationId, created.conversationId);
});

test('Đổi tên giao việc không thay dữ liệu cũ hoặc làm mất quyền xử lý khi khởi động lại', t => {
  const directory = mkdtempSync(join(tmpdir(), 'muse-hub-names-'));
  const path = join(directory, 'hub.sqlite');
  let store = new Store(path, { clock: () => 100 });
  t.after(() => {
    store?.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const original = store.create({ target: 'muse-01', text: 'Nội dung cũ muse-01 AI_01', sourceId: '123456789012345678' });
  store.trackDiscord(original.conversationId, '123456789012345678');
  const task = store.claim('muse-01').task;
  store.create({ target: 'muse-02', text: 'Hàng đợi cũ' });
  store.create({ target: 'muse-03', text: 'Kết quả cũ' });
  const completed = store.claim('muse-03').task;
  store.complete('muse-03', completed.id, { leaseToken: completed.leaseToken, text: 'Giữ nguyên muse-03 và AI Kiểm Duyệt' });
  const tables = ['conversations', 'tasks', 'messages', 'presence', 'discord_feedback'];
  const before = Object.fromEntries(tables.map(table => [table, store.q(`SELECT * FROM ${table} ORDER BY rowid`)]));
  store.close();
  store = null;
  store = new Store(path, { clock: () => 100 });
  const after = Object.fromEntries(tables.map(table => [table, store.q(`SELECT * FROM ${table} ORDER BY rowid`)]));
  assert.deepEqual(after, before);
  assert.equal(store.claim('muse-01').task, null);
  store.renew('muse-01', task.id, task.leaseToken);
  store.complete('muse-01', task.id, {
    leaseToken: task.leaseToken,
    text: 'Hoàn thành công việc đang làm từ bản cũ',
    followups: [{ to: 'AI Lập Trình', text: 'Công việc mới dùng tên hiển thị' }],
  });
  assert.equal(store.peek('muse-02').pending, 2);
  assert.equal(store.claim('muse-02').task.text, 'Hàng đợi cũ');
  assert.ok(store.conversation(original.conversationId).messages.some(message => message.text === 'Nội dung cũ muse-01 AI_01'));
});

test('Discord giao đúng người bằng tên thân thiện, bí danh số và cú pháp cũ', async t => {
  const store = new Store(), sent = [];
  t.after(() => store.close());
  const cfg = { ownerId: '123456789012345678', channelId: '123456789012345679' };
  const channel = { send: async payload => sent.push(payload) };
  let nextId = 223456789012345678n;
  const message = content => ({ id: String(nextId++), author: { id: cfg.ownerId, bot: false }, channelId: cfg.channelId, channel, content });
  for (const [prefix, agent] of [
    ['@AI Quản Lý', 'muse-01'],
    ['@AI Lập Trình', 'muse-02'],
    ['@AI Kiểm Duyệt', 'muse-03'],
    ['@ai  quản  lý'.normalize('NFD'), 'muse-01'],
    ['@AI_02', 'muse-02'],
    ['@muse-03', 'muse-03'],
  ]) {
    const body = 'Nội dung giữ nguyên AI Quản Lý và muse-01'.normalize('NFD');
    const msg = message(`${prefix} ${body}`);
    await handleDiscordMessage(msg, store, cfg);
    const conversation = store.conversation(store.discordConversationId(msg.id));
    assert.equal(conversation.tasks.length, 1);
    assert.equal(conversation.tasks[0].agent, agent);
    assert.equal(conversation.messages[0].text, body);
  }
  const conversationId = store.discordConversationId();
  const reply = message(`!reply ${conversationId} AI Lập Trình Sửa bản nháp`);
  await handleDiscordMessage(reply, store, cfg);
  assert.equal(store.discordConversationId(reply.id), conversationId);
  assert.equal(store.conversation(conversationId).tasks.at(-1).agent, 'muse-02');
  assert.equal(store.conversation(conversationId).messages.at(-1).text, 'Sửa bản nháp');
  assert.equal(sent.length, 0);
});
