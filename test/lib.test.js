import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../lib.js';

const NOW = new Date(2026, 10, 28, 18, 0).getTime();
const MIN = 60e3;

test('parses Claude meters and ignores bad fields', () => {
  const m = L.parseClaudeUsage({
    five_hour: { utilization: 42, resets_at: '2026-11-28T12:00:00Z' },
    seven_day: { utilization: 130, resets_at: null },
    seven_day_opus: null,
    seven_day_sonnet: { utilization: '5' },
    extra: { utilization: 1 },
  });
  assert.deepEqual(m.map((x) => [x.key, x.used]), [['five_hour', 42], ['seven_day', 100]]);
  assert.equal(m[1].resetsAt, null);
  assert.deepEqual(L.parseClaudeUsage(null), []);
});

test('picks the chat organisation and rejects unsafe ids', () => {
  const a = '11111111-1111-1111-1111-111111111111';
  const b = '22222222-2222-2222-2222-222222222222';
  assert.equal(L.pickOrg([{ uuid: a, capabilities: ['api'] }, { uuid: b, capabilities: ['chat'] }]), b);
  assert.equal(L.pickOrg([{ uuid: '../../x' }]), null);
  assert.equal(L.pickOrg({}), null);
});

test('counts only successful message requests', () => {
  const c = 'https://chatgpt.com/backend-api/f/conversation';
  assert.equal(L.matchMessage(c, 'POST', 200), 'chatgpt');
  assert.equal(L.matchMessage('https://chatgpt.com/backend-api/conversation', 'POST', 200), 'chatgpt');
  assert.equal(L.matchMessage(`${c}/prepare`, 'POST', 200), null);
  assert.equal(L.matchMessage(c, 'GET', 200), null);
  assert.equal(L.matchMessage(c, 'POST', 429), null);
  assert.equal(L.matchMessage('https://evil.example/backend-api/conversation', 'POST', 200), null);
  assert.equal(L.matchMessage('https://gemini.google.com/_/BardChatUi/data/x.BardFrontendService/StreamGenerate?bl=1', 'POST', 200), 'gemini');
});

test('window stats, remaining and free time', () => {
  const times = [NOW - 4 * L.HOUR, NOW - 2 * L.HOUR, NOW - L.HOUR, NOW - MIN];
  const s = L.countStats(times, NOW, { limit: 3, windowHours: 3 });
  assert.equal(s.inWindow, 3);
  assert.equal(s.left, 0);
  assert.equal(s.freesAt, NOW + L.HOUR);
  assert.equal(s.month, 4);
  assert.equal(L.countStats(times, NOW, { limit: null, windowHours: 3 }).left, null);
  // Over the limit: two messages must expire before one can be sent.
  assert.equal(L.countStats(times, NOW, { limit: 2, windowHours: 3 }).freesAt, NOW + 2 * L.HOUR);
});

test('daily counts and pruning', () => {
  const days = L.dailyCounts([NOW, NOW - L.DAY, NOW - L.DAY], NOW, 3);
  assert.deepEqual(days, [0, 2, 1]);
  assert.deepEqual(L.prune([NOW - 31 * L.DAY, NOW], NOW), [NOW]);
});

test('forecast', () => {
  const rising = [{ t: NOW - 20 * MIN, used: 40 }, { t: NOW, used: 60 }];
  assert.equal(L.forecast(rising, NOW + 5 * L.HOUR, NOW), NOW + 40 * MIN);
  assert.equal(L.forecast(rising, NOW + 30 * MIN, NOW), null);
  assert.equal(L.forecast([{ t: NOW - 20 * MIN, used: 90 }, { t: NOW, used: 5 }], null, NOW), null);
  assert.equal(L.forecast([{ t: NOW - MIN, used: 1 }, { t: NOW, used: 50 }], null, NOW), null);
});

test('duration text', () => {
  assert.equal(L.duration(90 * MIN), '1h 30m');
  assert.equal(L.duration(26 * L.HOUR), '1d 2h');
  assert.equal(L.duration(-5), '0m');
});

test('survives damaged input', () => {
  assert.doesNotThrow(() => L.pickOrg([null, { uuid: 1, capabilities: true }]));
  assert.deepEqual(L.cleanTimes('junk'), []);
  assert.deepEqual(L.cleanTimes([1, null, '2', NaN]), [1]);
  assert.deepEqual(L.cleanConfig({ limit: 'x', windowHours: 0 }, { windowHours: 24 }), { limit: null, windowHours: 24 });
  assert.deepEqual(L.cleanConfig({ limit: 1e9, windowHours: 2.4 }, { windowHours: 24 }), { limit: 10000, windowHours: 2 });
});

test('only the dashboard may read data', () => {
  assert.ok(L.isDashboard('https://devadd2105-max.github.io/Headroom/'));
  assert.ok(!L.isDashboard('https://devadd2105-max.github.io/other/'));
  assert.ok(!L.isDashboard('https://devadd2105-max.github.io.evil.com/Headroom/'));
  assert.ok(!L.isDashboard(undefined));
});

test('recognises chat pages only', () => {
  assert.equal(L.parseChat('https://claude.ai/chat/ab-12?x=1').url, 'https://claude.ai/chat/ab-12');
  assert.equal(L.parseChat('https://chatgpt.com/g/g-abc/c/123').service, 'chatgpt');
  assert.equal(L.parseChat('https://gemini.google.com/u/1/app/9f').service, 'gemini');
  for (const u of ['https://claude.ai/new', 'https://claude.ai/settings/usage', 'https://chatgpt.com/', 'https://gemini.google.com/app',
    'http://claude.ai/chat/1', 'https://claude.ai.evil.com/chat/1', 'javascript:alert(1)', undefined]) assert.equal(L.parseChat(u), null, u);
});

test('chat titles and list limits', () => {
  assert.equal(L.chatTitle('Trip plan - Claude'), 'Trip plan');
  assert.equal(L.chatTitle('ChatGPT'), '');
  assert.equal(L.chatTitle('gemini.google.com/app/c3'), '');
  let list = [];
  for (let i = 0; i < 30; i++) list = L.addChat(list, `https://claude.ai/chat/${i}`, `t${i}`, i);
  assert.equal(list.length, L.MAX_CHATS);
  list = L.addChat(list, 'https://claude.ai/chat/15', '', 99);
  assert.deepEqual([list[0].title, list.length], ['t15', L.MAX_CHATS]);
  assert.deepEqual(L.cleanChats([{ url: 'javascript:alert(1)', title: 'x', at: 1 }], 'claude'), []);
});
