import { matchMessage, prune, cleanTimes, asObject, parseChat, chatTitle, cleanChats, addChat, settledTitle, SERVICES, MAXIMUM } from './lib.js';

// Serialise storage updates so two quick events cannot overwrite each other.
let queue = Promise.resolve();
function enqueue(task) {
  queue = queue.then(task).catch((e) => console.error('storage update failed', e));
  return queue;
}

// If Chrome refuses a write (storage full), say so on the toolbar and in the popup.
async function setSaveError(on) {
  await chrome.storage.session.set({ saveError: on });
  await chrome.action.setBadgeText({ text: on ? '!' : '' });
  if (on) await chrome.action.setBadgeBackgroundColor({ color: '#c62828' });
}
async function write(items) {
  try {
    await chrome.storage.local.set(items);
  } catch (e) {
    await setSaveError(true);
    throw e;
  }
  if ((await chrome.storage.session.get('saveError')).saveError) await setSaveError(false);
}

function update(key, change) {
  return enqueue(async () => {
    const { [key]: value } = await chrome.storage.local.get(key);
    await write({ [key]: change(asObject(value)) });
  });
}

// Drop times older than 30 days even if nothing new is being sent.
const pruneOld = () => enqueue(async () => {
  const { messages } = await chrome.storage.local.get('messages');
  const now = Date.now();
  let changed = false;
  const kept = {};
  for (const [service, value] of Object.entries(asObject(messages))) {
    kept[service] = prune(cleanTimes(value), now);
    changed ||= !Array.isArray(value) || kept[service].length !== value.length;
  }
  if (changed) await write({ messages: kept });
});

// Only URL, method and status are observed. Message text is never requested.
chrome.webRequest.onResponseStarted.addListener(
  ({ url, method, statusCode }) => {
    const service = matchMessage(url, method, statusCode);
    if (!service) return;
    const now = Date.now();
    update('messages', (all) => ({ ...all, [service]: prune([...cleanTimes(all[service]), now], now) }));
  },
  { urls: ['https://chatgpt.com/backend-api/*', 'https://gemini.google.com/_/*', 'https://gemini.google.com/u/*'] },
);

// Earlier versions stored Claude readings. Remove them.
enqueue(() => chrome.storage.local.remove(['claude', 'samples']));
pruneOld();

// Messages come only from this extension's own pages. No website can talk to the extension.
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const task = {
    clear: () => enqueue(async () => {
      await chrome.storage.local.clear();
      await setSaveError(false);
    }),
    prune: pruneOld,
    setConfig: () => {
      const { service, field, value } = msg;
      if (!Object.hasOwn(SERVICES, service) || !Object.hasOwn(MAXIMUM, field)) return Promise.resolve();
      // Change one box at a time, so two open popups cannot undo each other.
      return update('config', (all) => ({ ...all, [service]: { ...asObject(all[service]), [field]: value } }));
    },
    clearChats: () => enqueue(() => chrome.storage.local.remove('chats')),
    chatsOn: () => enqueue(() => write({ chatsOn: true })),
    chatsOff: () => enqueue(async () => {
      await write({ chatsOn: false });
      await chrome.storage.local.remove('chats');
    }),
  }[msg?.type];
  if (sender.id !== chrome.runtime.id || !task) return;
  task().then(() => reply(true));
  return true;
});

// Recent chats: only the tab's address and title, only on chat pages, and only if switched on.
function saveChat(chat, title) {
  const now = Date.now();
  return enqueue(async () => {
    const stored = await chrome.storage.local.get(['chatsOn', 'chats']);
    if (stored.chatsOn !== true) return;
    const chats = asObject(stored.chats);
    const list = addChat(cleanChats(chats[chat.service], chat.service), chat.url, title, now);
    await write({ chats: { ...chats, [chat.service]: list } });
  });
}

// Sites change the address and the title at different moments, so a name is only
// saved once both have stayed still for a moment.
const SETTLE_MS = 1500;
const timers = new Map();
const lastNamed = new Map();

async function nameChat(tabId) {
  timers.delete(tabId);
  let tab;
  try { tab = await chrome.tabs.get(tabId); } catch { return; }
  const chat = parseChat(tab.url);
  if (!chat || tab.incognito) return;
  const title = settledTitle(lastNamed.get(tabId), chat.url, chatTitle(tab.title));
  if (!title) return;
  lastNamed.set(tabId, { url: chat.url, title });
  await saveChat(chat, title);
}

chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (!change.url && !change.title) return;
  const chat = parseChat(tab.url);
  if (!chat || tab.incognito) return;
  if (change.url) saveChat(chat, ''); // remember the visit now; the name follows
  clearTimeout(timers.get(tabId));
  timers.set(tabId, setTimeout(() => nameChat(tabId), SETTLE_MS));
});
chrome.tabs.onRemoved.addListener((tabId) => {
  clearTimeout(timers.get(tabId));
  timers.delete(tabId);
  lastNamed.delete(tabId);
});
