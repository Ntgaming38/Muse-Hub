import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { AGENTS } from '../src/config.mjs';
import { startDiscord } from '../src/discord.mjs';

const OWNER = '123456789012345678';
const CHANNEL = '223456789012345678';
const BOT_IDS = { 'muse-01': '323456789012345678', 'muse-02': '423456789012345678', 'muse-03': '523456789012345678' };
const TOKENS = { 'muse-01': 'manager-test-token', 'muse-02': 'developer-test-token', 'muse-03': 'reviewer-test-token' };
const EVENTS = { ClientReady: 'clientReady', MessageCreate: 'messageCreate', Error: 'error' };
const gate = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };

function fixture(t, options = {}) {
  const store = new Store();
  const clients = [], hooks = [], intervals = new Map(), cleared = [], deliveredMessages = [];
  let stop, closed = false, nextMessage = 623456789012345678n, intervalCount = 0;

  class Client extends EventEmitter {
    constructor(settings) {
      super();
      this.settings = settings;
      this.ready = false;
      this.destroyed = 0;
      this.sent = [];
      this.sendAttempts = 0;
      this.reactions = [];
      this.channel = {
        isTextBased: () => true,
        send: async payload => {
          this.sendAttempts++;
          if (this.sendBehavior) await this.sendBehavior(payload);
          this.sent.push(payload);
          deliveredMessages.push({ agent: this.agent, payload });
          return { id: String(nextMessage++) };
        },
        messages: {
          fetch: async messageId => ({
            react: async emoji => this.reactions.push({ messageId, emoji }),
            reactions: { resolve: () => ({ users: { remove: async () => {} } }) },
          }),
        },
      };
      this.channels = { fetch: async channelId => {
        assert.equal(channelId, CHANNEL);
        return this.channel;
      } };
      clients.push(this);
    }
    async login(token) {
      this.agent = Object.keys(TOKENS).find(agent => TOKENS[agent] === token) || 'muse-01';
      this.user = { id: options.sameIdentity ? BOT_IDS['muse-01'] : BOT_IDS[this.agent], tag: `Test ${this.agent}` };
      if (token === options.failToken) throw new Error('Mock login rejected');
      if (token === options.pendingToken) return 'awaiting ready';
      this.ready = true;
      this.emit(EVENTS.ClientReady, this);
      return 'logged in';
    }
    isReady() { return this.ready; }
    async destroy() {
      this.destroyed++;
      this.ready = false;
      options.destroyStarted?.resolve();
      if (options.destroyGate) await options.destroyGate.promise;
      if (options.destroyReject) throw new Error('Mock asynchronous cleanup rejection');
    }
  }

  class WebhookClient {
    constructor(settings) { this.settings = settings; this.sent = []; this.destroyed = 0; hooks.push(this); }
    async send(payload) { this.sent.push(payload); }
    destroy() { this.destroyed++; }
  }

  const runtime = {
    Client, WebhookClient, Events: EVENTS,
    GatewayIntentBits: { Guilds: 1, GuildMessages: 512, MessageContent: 32768 },
    setInterval: (callback, delay) => {
      assert.equal(delay, 2000);
      const id = ++intervalCount;
      intervals.set(id, callback);
      return id;
    },
    clearInterval: id => { cleared.push(id); intervals.delete(id); },
  };
  const cfg = { ownerId: OWNER, channelId: CHANNEL, discordToken: TOKENS['muse-01'], discordTokens: { ...TOKENS } };
  const closeStore = () => { if (!closed) { store.close(); closed = true; } };
  t.after(async () => { await stop?.(); closeStore(); });

  return {
    store, clients, hooks, intervals, cleared, cfg, closeStore, deliveredMessages,
    start: async overrides => { stop = await startDiscord(store, { ...cfg, ...overrides }, runtime); return stop; },
    stop: () => stop?.(),
    client: agent => clients.find(client => client.agent === agent),
    flush: async () => { assert.equal(intervals.size, 1); await [...intervals.values()][0](); },
    dispatch: async (content, extra = {}) => {
      const message = { id: String(nextMessage++), author: { id: OWNER, bot: false }, channelId: CHANNEL, channel: clients[0].channel, content, ...extra };
      // Simulate Discord delivering the same channel event to every connected client.
      await Promise.all(clients.flatMap(client => client.listeners(EVENTS.MessageCreate).map(listener => listener(message))));
      return message;
    },
  };
}

function finish(store, agent, text, extra = {}) {
  const task = store.claim(agent).task;
  assert.ok(task, `${agent} must have a task to finish`);
  store.complete(agent, task.id, { leaseToken: task.leaseToken, text, ...extra });
  return task;
}

function queueResult(store, agent, text) {
  const conversation = store.create({ target: agent, text: `Prepare ${text}` });
  finish(store, agent, text);
  return conversation.conversationId;
}

test('three bot connections receive owner commands once and route mentions to the correct agent', async t => {
  const f = fixture(t);
  await f.start();
  assert.equal(f.clients.length, 3);
  const cases = [
    ['A task for the manager', 'muse-01', 'A task for the manager'],
    [`<@${BOT_IDS['muse-02']}> Build a draft`, 'muse-02', 'Build a draft'],
    [`<@!${BOT_IDS['muse-03']}> Review this draft`, 'muse-03', 'Review this draft'],
    ['@muse-02 Legacy command', 'muse-02', 'Legacy command'],
  ];
  for (const [input, agent, body] of cases) {
    const message = await f.dispatch(input);
    const cid = f.store.discordConversationId(message.id);
    const conversation = f.store.conversation(cid);
    assert.equal(conversation.tasks.length, 1);
    assert.equal(conversation.tasks[0].agent, agent);
    assert.equal(conversation.messages[0].text, body);
  }
  const broadcast = await f.dispatch('@all Shared task');
  const cid = f.store.discordConversationId(broadcast.id);
  assert.deepEqual(f.store.conversation(cid).tasks.map(task => task.agent).sort(), Object.keys(TOKENS));
  await f.dispatch('@all Shared task', { id: broadcast.id });
  assert.equal(f.store.conversation(cid).tasks.length, 3);
  await f.dispatch('!status');
  assert.equal(f.client('muse-01').sent.length, 1);
  assert.ok(f.client('muse-01').sent[0].embeds);
  assert.equal(f.client('muse-02').sent.length, 0);
  assert.equal(f.client('muse-03').sent.length, 0);
});

test('bot messages, webhook messages, other users and other channels never create work', async t => {
  const f = fixture(t);
  await f.start();
  const ignored = [
    { author: { id: OWNER, bot: true } },
    { author: { id: BOT_IDS['muse-02'], bot: true } },
    { webhookId: '723456789012345678' },
    { author: { id: '823456789012345678', bot: false } },
    { channelId: '923456789012345678' },
  ];
  for (const extra of ignored) await f.dispatch('@all Do not enqueue this', extra);
  assert.equal(f.store.discordConversationId(), undefined);
  assert.ok(f.store.status().every(agent => Object.keys(agent.counts).length === 0));
  assert.ok(f.clients.every(client => client.sent.length === 0));
});

test('unknown and empty mentions produce guidance without creating tasks', async t => {
  const f = fixture(t);
  await f.start();
  await f.dispatch('<@923456789012345678> Unknown bot');
  await f.dispatch(`<@${BOT_IDS['muse-02']}>`);
  await f.dispatch('@muse-03');
  assert.equal(f.store.discordConversationId(), undefined);
  assert.equal(f.client('muse-01').sent.length, 3);
});

test('each Muse result uses its own bot identity while system notices use Manager', async t => {
  const f = fixture(t);
  await f.start({ webhookUrl: 'https://example.invalid/ignored-hook' });
  assert.equal(f.hooks.length, 0);
  const source = await f.dispatch('@all Produce one result');
  for (const agent of Object.keys(TOKENS)) finish(f.store, agent, `${agent} result @everyone`);
  await f.flush();
  for (const agent of Object.keys(TOKENS)) {
    const messages = f.client(agent).sent;
    assert.equal(messages.length, 1);
    assert.equal(messages[0].content, `${AGENTS[agent].name} result @everyone`);
    assert.doesNotMatch(messages[0].content, /muse-0[123]|AI_0[123]/i);
    assert.equal(messages[0].reply.messageReference, source.id);
    assert.deepEqual(messages[0].allowedMentions, { parse: [], repliedUser: false });
  }
  const next = await f.dispatch('A task that will be cancelled');
  f.store.cancel(f.store.discordConversationId(next.id));
  await f.flush();
  assert.match(f.client('muse-01').sent[1].content, /^\*\*Hệ thống Muse AI Hub\*\*\n/);
  assert.equal(f.client('muse-02').sent.length, 1);
  assert.equal(f.client('muse-03').sent.length, 1);
  assert.equal(f.store.outbox().length, 0);
});

for (const outage of ['offline', 'send failure']) {
  test(`a Developer ${outage} does not hide Reviewer results behind more than one outbox batch`, async t => {
    const f = fixture(t);
    await f.start();
    for (let i = 0; i < 22; i++) queueResult(f.store, 'muse-02', `Developer result ${i}`);
    queueResult(f.store, 'muse-03', 'Reviewer result behind the backlog');
    assert.equal(f.store.outbox().length, 20);
    assert.ok(f.store.outbox().every(row => row.sender === 'muse-02'));
    const developer = f.client('muse-02');
    if (outage === 'offline') developer.ready = false;
    else developer.sendBehavior = async () => { throw Object.assign(new Error('Temporary transport failure'), { code: 'ECONNRESET' }); };
    await f.flush();
    assert.equal(developer.sent.length, 0);
    assert.equal(f.client('muse-03').sent.length, 1);
    assert.equal(f.client('muse-03').sent[0].content, 'Reviewer result behind the backlog');
    assert.equal(f.store.outbox('muse-02').length, 20);
    developer.ready = true;
    developer.sendBehavior = undefined;
    await f.flush();
    await f.flush();
    assert.equal(developer.sent.length, 22);
    assert.equal(new Set(developer.sent.map(message => message.content)).size, 22);
    assert.equal(f.client('muse-03').sent.length, 1);
    assert.equal(f.store.outbox().length, 0);
  });
}

test('healthy bots preserve global result order across a backlog larger than one batch', async t => {
  const f = fixture(t);
  await f.start();
  const expected = [];
  for (let i = 0; i < 25; i++) {
    const text = `Earlier Developer result ${i}`;
    expected.push(text);
    queueResult(f.store, 'muse-02', text);
  }
  for (const [agent, text] of [['muse-03', 'Reviewer result after all Developer results'], ['muse-01', 'Manager final summary']]) {
    expected.push(text);
    queueResult(f.store, agent, text);
  }
  await f.flush();
  assert.deepEqual(f.deliveredMessages.map(message => message.payload.content), expected.slice(0, 20));
  await f.flush();
  assert.deepEqual(f.deliveredMessages.map(message => message.payload.content), expected);
  assert.equal(f.store.outbox().length, 0);
});

test('a complete Manager, Developer, Reviewer and Manager handoff is displayed in conversation order', async t => {
  const f = fixture(t);
  await f.start();
  const message = await f.dispatch('Plan a small landing page together');
  const cid = f.store.discordConversationId(message.id);
  finish(f.store, 'muse-01', 'Manager prepared requirements', { followups: [{ to: 'muse-02', text: 'Prepare the draft' }] });
  finish(f.store, 'muse-02', 'Developer prepared the draft', { followups: [{ to: 'muse-03', text: 'Review the draft' }] });
  finish(f.store, 'muse-03', 'Reviewer approved the draft', { followups: [{ to: 'muse-01', text: 'Summarize the reviewed plan' }] });
  finish(f.store, 'muse-01', 'Manager final answer');
  const queued = f.store.outbox().map(row => ({ agent: row.sender, text: row.body }));
  await f.flush();
  assert.deepEqual(f.deliveredMessages.map(message => ({ agent: message.agent, text: message.payload.content })), queued);
  assert.equal(f.deliveredMessages.at(-1).payload.content, 'Manager final answer');
  assert.equal(f.store.conversation(cid).state, 'finished');
  assert.equal(f.store.conversation(cid).tasks.length, 4);
});

test('legacy single bot still sends all agent results with visible name prefixes', async t => {
  const f = fixture(t);
  await f.start({ discordTokens: undefined });
  assert.equal(f.clients.length, 1);
  for (const agent of Object.keys(TOKENS)) queueResult(f.store, agent, `${agent} single-bot result`);
  await f.flush();
  const messages = f.clients[0].sent;
  assert.equal(messages.length, 3);
  assert.match(messages[0].content, /^\*\*AI Quản Lý\*\*\n/);
  assert.match(messages[1].content, /^\*\*AI Lập Trình\*\*\n/);
  assert.match(messages[2].content, /^\*\*AI Kiểm Duyệt\*\*\n/);
  assert.equal(f.store.outbox().length, 0);
});

test('legacy single bot webhook keeps per-agent names and is cleaned up once', async t => {
  const f = fixture(t);
  await f.start({ discordTokens: undefined, webhookUrl: 'https://example.invalid/test-hook' });
  queueResult(f.store, 'muse-02', 'Webhook result');
  await f.flush();
  assert.equal(f.hooks.length, 1);
  assert.equal(f.hooks[0].sent.length, 1);
  assert.equal(f.hooks[0].sent[0].username, 'AI Lập Trình');
  assert.equal(f.hooks[0].sent[0].content, 'Webhook result');
  assert.equal(f.clients[0].sent.length, 0);
  await f.stop();
  await f.stop();
  assert.equal(f.hooks[0].destroyed, 1);
});

test('one failed login closes successful and pending clients without starting a sender loop', async t => {
  const f = fixture(t, { pendingToken: TOKENS['muse-02'], failToken: TOKENS['muse-03'] });
  await assert.rejects(f.start(), /Mock login rejected/);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.clients.length, 3);
  assert.ok(f.clients.every(client => client.destroyed === 1));
  assert.equal(f.intervals.size, 0);
  assert.ok(f.clients.every(client => client.listenerCount(EVENTS.ClientReady) === 0));
});

test('different tokens resolving to the same bot account fail before any sender loop starts', async t => {
  const f = fixture(t, { sameIdentity: true });
  await assert.rejects(f.start(), /tài khoản bot Discord khác nhau/);
  assert.ok(f.clients.every(client => client.destroyed === 1));
  assert.equal(f.intervals.size, 0);
});

test('failed startup waits for asynchronous cleanup and consumes cleanup rejections', async t => {
  const destroyStarted = gate(), destroyGate = gate();
  const f = fixture(t, { failToken: TOKENS['muse-03'], pendingToken: TOKENS['muse-02'], destroyStarted, destroyGate, destroyReject: true });
  let settled = false;
  const startup = f.start().then(
    () => { settled = true; return null; },
    error => { settled = true; return error; },
  );
  await destroyStarted.promise;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(settled, false);
  assert.ok(f.clients.every(client => client.destroyed === 1));
  destroyGate.resolve();
  const error = await startup;
  assert.match(error.message, /Mock login rejected/);
  assert.equal(f.intervals.size, 0);
});

test('ready events and idempotent shutdown keep one sender loop for all bots', async t => {
  const f = fixture(t);
  await f.start();
  assert.equal(f.intervals.size, 1);
  for (const client of f.clients) client.emit(EVENTS.ClientReady, client);
  assert.equal(f.intervals.size, 1);
  const firstStop = f.stop();
  const secondStop = f.stop();
  assert.equal(firstStop, secondStop);
  await firstStop;
  assert.equal(f.intervals.size, 0);
  assert.equal(f.cleared.length, 1);
  assert.ok(f.clients.every(client => client.destroyed === 1));
});

test('overlapping sender ticks do not duplicate an in-flight Discord message', async t => {
  const f = fixture(t);
  await f.start();
  queueResult(f.store, 'muse-01', 'Only send once');
  const started = gate(), release = gate();
  f.client('muse-01').sendBehavior = async () => { started.resolve(); await release.promise; };
  const firstTick = f.flush();
  await started.promise;
  await f.flush();
  assert.equal(f.client('muse-01').sendAttempts, 1);
  release.resolve();
  await firstTick;
  assert.equal(f.client('muse-01').sent.length, 1);
  assert.equal(f.store.outbox().length, 0);
});

test('a transient outbox read failure keeps the result queued and retries on the next tick', async t => {
  const f = fixture(t);
  await f.start();
  queueResult(f.store, 'muse-02', 'Deliver after the database recovers');
  const outbox = f.store.outbox.bind(f.store);
  let failNextRead = true;
  f.store.outbox = (...args) => {
    if (failNextRead) {
      failNextRead = false;
      throw Object.assign(new Error('Database is temporarily busy'), { code: 'SQLITE_BUSY' });
    }
    return outbox(...args);
  };
  await assert.doesNotReject(f.flush());
  assert.equal(outbox().length, 1);
  assert.equal(f.client('muse-02').sent.length, 0);
  await f.flush();
  assert.equal(f.client('muse-02').sent.length, 1);
  assert.equal(f.client('muse-02').sent[0].content, 'Deliver after the database recovers');
  assert.equal(outbox().length, 0);
});

test('shutdown during an in-flight send does not write to a closed database', async t => {
  const f = fixture(t);
  await f.start();
  queueResult(f.store, 'muse-01', 'Send in progress');
  const started = gate(), release = gate();
  f.client('muse-01').sendBehavior = async () => { started.resolve(); await release.promise; };
  const firstTick = f.flush();
  await started.promise;
  let lateWrites = 0;
  const delivered = f.store.delivered.bind(f.store);
  f.store.delivered = (...args) => { lateWrites++; return delivered(...args); };
  await f.stop();
  f.closeStore();
  release.resolve();
  await assert.doesNotReject(firstTick);
  assert.equal(lateWrites, 0);
});

test('shutdown during reaction fetch neither reacts nor writes to a closed database', async t => {
  const f = fixture(t);
  await f.start();
  await f.dispatch('Waiting task');
  const started = gate(), release = gate();
  let reacted = 0, lateWrites = 0;
  f.client('muse-01').channel.messages.fetch = async () => {
    started.resolve();
    await release.promise;
    return { react: async () => { reacted++; } };
  };
  const firstTick = f.flush();
  await started.promise;
  const mark = f.store.markDiscordFeedback.bind(f.store);
  f.store.markDiscordFeedback = (...args) => { lateWrites++; return mark(...args); };
  await f.stop();
  f.closeStore();
  release.resolve();
  await assert.doesNotReject(firstTick);
  assert.equal(reacted, 0);
  assert.equal(lateWrites, 0);
});
