import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as L from '../lib.js';

const NOW = new Date(2026, 10, 28, 18, 0).getTime();
const MIN = 60e3;

test('counts only successful message requests', () => {
  const c = 'https://chatgpt.com/backend-api/f/conversation';
  assert.equal(L.matchMessage(c, 'POST', 200), 'chatgpt');
  assert.equal(L.matchMessage('https://chatgpt.com/backend-api/conversation', 'POST', 200), 'chatgpt');
  assert.equal(L.matchMessage(`${c}/prepare`, 'POST', 200), null);
  assert.equal(L.matchMessage(c, 'GET', 200), null);
  assert.equal(L.matchMessage(c, 'POST', 429), null);
  assert.equal(L.matchMessage('https://evil.example/backend-api/conversation', 'POST', 200), null);
  const g = 'https://gemini.google.com/_/BardChatUi/data/batchexecute';
  assert.equal(L.matchMessage(`${g}?rpcids=PCck7e&source-path=%2Fapp`, 'POST', 200), 'gemini');
  assert.equal(L.matchMessage(`${g}?rpcids=ESY5D%2CPCck7e`, 'POST', 200), 'gemini');
  assert.equal(L.matchMessage('https://gemini.google.com/u/1/_/BardChatUi/data/batchexecute?rpcids=PCck7e', 'POST', 200), 'gemini');
  // Requests Gemini makes on page load, while typing and after a reply must not count.
  for (const id of ['ESY5D', 'VxUbXb', 'aPya6c', 'TUa2Cd', 'sJBwce', 'PCck7eX']) assert.equal(L.matchMessage(`${g}?rpcids=${id}`, 'POST', 200), null, id);
  assert.equal(L.matchMessage(g, 'POST', 200), null);
  assert.equal(L.matchMessage(`${g}?rpcids=PCck7e`, 'GET', 200), null);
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

test('duration text', () => {
  assert.equal(L.duration(90 * MIN), '1h 30m');
  assert.equal(L.duration(26 * L.HOUR), '1d 2h');
  assert.equal(L.duration(-5), '0m');
});

test('survives damaged input', () => {
  assert.deepEqual(L.cleanTimes('junk'), []);
  assert.deepEqual(L.cleanTimes([1, null, '2', NaN]), [1]);
  assert.deepEqual(L.cleanConfig({ limit: 'x', windowHours: 0 }, { windowHours: 24 }), { limit: null, windowHours: 24 });
  assert.deepEqual(L.cleanConfig({ limit: 1e9, windowHours: 2.4 }, { windowHours: 24 }), { limit: 10000, windowHours: 2 });
});

test('no website can talk to the extension', () => {
  const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url)));
  assert.equal(manifest.externally_connectable, undefined);
  assert.equal(manifest.web_accessible_resources, undefined);
  assert.ok(!readFileSync(new URL('../background.js', import.meta.url), 'utf8').includes('onMessageExternal'));
});

test('settings boxes refuse invalid values instead of erasing', () => {
  assert.deepEqual(L.parseSetting('limit', ''), { ok: true, value: null });
  for (const v of ['0', '-5', '0.4']) assert.equal(L.parseSetting('limit', v).ok, false, v);
  assert.equal(L.parseSetting('limit', '', true).ok, false);
  assert.equal(L.parseSetting('windowHours', '').ok, false);
  assert.deepEqual(L.parseSetting('limit', '2.6'), { ok: true, value: 3 });
  assert.deepEqual(L.parseSetting('windowHours', '99999'), { ok: true, value: 720 });
});

test('future times are not counted', () => {
  const s = L.countStats([NOW + 2 * L.DAY, NOW + MIN, NOW], NOW, { limit: 5, windowHours: 3 });
  assert.deepEqual([s.inWindow, s.today, s.week, s.month, s.left], [1, 1, 1, 1, 4]);
  assert.deepEqual(L.dailyCounts([NOW + MIN, NOW], NOW, 2), [0, 1]);
});

test('empty or wrong-shaped storage counts as empty', () => {
  for (const v of [null, undefined, 5, 'x', []]) assert.deepEqual(L.asObject(v), {});
});

test('a name left over from the previous chat is not reused', () => {
  const previous = { url: 'a', title: 'Chat A' };
  assert.equal(L.settledTitle(previous, 'b', 'Chat A'), '');
  assert.equal(L.settledTitle(previous, 'b', 'Chat B'), 'Chat B');
  assert.equal(L.settledTitle(previous, 'a', 'Chat A'), 'Chat A');
  assert.equal(L.settledTitle(undefined, 'b', 'Chat B'), 'Chat B');
});

test('chart wording', () => {
  assert.equal(L.dayLabel(1, 0), '1 message, today');
  assert.equal(L.dayLabel(0, 1), '0 messages, yesterday');
  assert.equal(L.dayLabel(3, 5), '3 messages, 5 days ago');
  assert.ok(L.chartLabel([0, 2]).endsWith('oldest first: 0, 2'));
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

test('version numbers agree, so the reload warning is accurate', () => {
  for (const f of ['manifest.json', 'package.json']) {
    assert.equal(JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url))).version, L.VERSION, f);
  }
});
