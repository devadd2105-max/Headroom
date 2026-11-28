import { parseClaudeUsage, pickOrg, matchMessage, prune, cleanTimes, isDashboard, parseChat, chatTitle, cleanChats, addChat, HOUR } from './lib.js';

// Serialise storage updates so two quick events cannot overwrite each other.
let queue = Promise.resolve();
function enqueue(task) {
  queue = queue.then(task).catch((e) => console.error('storage update failed', e));
  return queue;
}
function update(key, fallback, change, stillWanted = () => true) {
  return enqueue(async () => {
    if (!stillWanted()) return;
    const { [key]: value = fallback } = await chrome.storage.local.get(key);
    await chrome.storage.local.set({ [key]: change(value) });
  });
}

// Bumped by "Delete my data" so a refresh already in flight cannot write old data back.
let generation = 0;
function clearData() {
  generation += 1;
  return enqueue(async () => {
    await chrome.storage.local.clear();
    await chrome.action.setBadgeText({ text: '' });
  });
}

async function getJson(path) {
  let res;
  try {
    res = await fetch(`https://claude.ai${path}`, {
      credentials: 'include',
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new Error('Could not reach claude.ai. Check your connection.');
  }
  if (res.status === 401 || res.status === 403) throw new Error('Sign in at claude.ai, then press Refresh.');
  if (!res.ok) throw new Error(`claude.ai returned ${res.status}. Try again later.`);
  try {
    return await res.json();
  } catch {
    throw new Error('claude.ai sent an unexpected reply. Open claude.ai, then press Refresh.');
  }
}

// Overlapping refreshes share one run, so an older result cannot overwrite a newer one.
let running = null;
function refreshClaude() {
  running ??= readClaude().finally(() => { running = null; });
  return running;
}

async function readClaude() {
  const now = Date.now();
  const started = generation;
  const current = () => generation === started;
  const badge = (text, color) => enqueue(async () => {
    if (!current()) return;
    await chrome.action.setBadgeText({ text });
    if (color) await chrome.action.setBadgeBackgroundColor({ color });
  });
  try {
    const org = pickOrg(await getJson('/api/organizations'));
    if (!org) throw new Error('No Claude account found.');
    const meters = parseClaudeUsage(await getJson(`/api/organizations/${org}/usage`));
    if (!meters.length) throw new Error('No usage data. Free plans may not report it, or the format changed.');
    await update('claude', {}, () => ({ meters, updatedAt: now, error: null }), current);
    await update('samples', {}, (samples) => {
      for (const m of meters) {
        const old = Array.isArray(samples[m.key]) ? samples[m.key] : [];
        samples[m.key] = [...old.filter((s) => now - s.t <= HOUR), { t: now, used: m.used }];
      }
      return samples;
    }, current);
    const session = meters.find((m) => m.key === 'five_hour');
    const color = session?.used >= 90 ? '#c62828' : session?.used >= 70 ? '#b26a00' : '#2e7d32';
    await badge(session ? `${Math.round(session.used)}` : '', session && color);
  } catch (e) {
    // Keep the last good reading, but mark it as stale.
    await update('claude', { meters: [] }, (c) => ({ ...c, error: e.message }), current);
    await badge('?');
  }
}

// Only URL, method and status are observed. Message text is never requested.
chrome.webRequest.onResponseStarted.addListener(
  ({ url, method, statusCode }) => {
    const service = matchMessage(url, method, statusCode);
    if (!service) return;
    const now = Date.now();
    update('messages', {}, (all) => ({ ...all, [service]: prune([...cleanTimes(all[service]), now], now) }));
  },
  { urls: ['https://chatgpt.com/backend-api/*', 'https://gemini.google.com/_/*'] },
);

async function ensureAlarm() {
  if (!(await chrome.alarms.get('refresh'))) await chrome.alarms.create('refresh', { periodInMinutes: 5 });
}
ensureAlarm();
chrome.alarms.onAlarm.addListener(refreshClaude);
chrome.runtime.onInstalled.addListener(refreshClaude);
chrome.runtime.onStartup.addListener(refreshClaude);

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const task = {
    refresh: refreshClaude,
    clear: clearData,
    clearChats: () => enqueue(() => chrome.storage.local.remove('chats')),
    chatsOn: () => enqueue(() => chrome.storage.local.set({ chatsOn: true })),
    chatsOff: () => enqueue(async () => {
      await chrome.storage.local.set({ chatsOn: false });
      await chrome.storage.local.remove('chats');
    }),
  }[msg?.type];
  if (sender.id !== chrome.runtime.id || !task) return;
  task().then(() => reply(true));
  return true;
});

// The dashboard website may read usage figures. It cannot change, delete or refresh anything.
chrome.runtime.onMessageExternal.addListener((msg, sender, reply) => {
  if (!isDashboard(sender.url) || msg?.type !== 'get') return;
  chrome.storage.local.get(['claude', 'samples', 'messages', 'config', 'chats', 'chatsOn']).then(reply);
  return true;
});

// Recent chats: only the tab's address and title, only on chat pages, and only if switched on.
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (!change.url && !change.title) return;
  const chat = parseChat(tab.url);
  if (!chat || tab.incognito) return;
  // Take a name only when the title changes: after an in-page move the old title lingers.
  const title = chatTitle(change.title);
  const now = Date.now();
  enqueue(async () => {
    const { chatsOn, chats = {} } = await chrome.storage.local.get(['chatsOn', 'chats']);
    if (chatsOn !== true) return;
    const list = addChat(cleanChats(chats[chat.service], chat.service), chat.url, title, now);
    await chrome.storage.local.set({ chats: { ...chats, [chat.service]: list } });
  });
});
