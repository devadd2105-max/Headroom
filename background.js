import { matchMessage, prune, cleanTimes, isDashboard, parseChat, chatTitle, cleanChats, addChat } from './lib.js';

// Serialise storage updates so two quick events cannot overwrite each other.
let queue = Promise.resolve();
function enqueue(task) {
  queue = queue.then(task).catch((e) => console.error('storage update failed', e));
  return queue;
}
function update(key, fallback, change) {
  return enqueue(async () => {
    const { [key]: value = fallback } = await chrome.storage.local.get(key);
    await chrome.storage.local.set({ [key]: change(value) });
  });
}
const clearData = () => enqueue(() => chrome.storage.local.clear());

// Only URL, method and status are observed. Message text is never requested.
chrome.webRequest.onResponseStarted.addListener(
  ({ url, method, statusCode }) => {
    const service = matchMessage(url, method, statusCode);
    if (!service) return;
    const now = Date.now();
    update('messages', {}, (all) => ({ ...all, [service]: prune([...cleanTimes(all[service]), now], now) }));
  },
  { urls: ['https://chatgpt.com/backend-api/*', 'https://gemini.google.com/_/*', 'https://gemini.google.com/u/*'] },
);

// Earlier versions stored Claude readings. Remove them.
enqueue(() => chrome.storage.local.remove(['claude', 'samples']));

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const task = {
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

// The dashboard website may read counts and the chat list. It cannot change or delete anything.
chrome.runtime.onMessageExternal.addListener((msg, sender, reply) => {
  if (!isDashboard(sender.url) || msg?.type !== 'get') return;
  chrome.storage.local.get(['messages', 'config', 'chats', 'chatsOn'])
    // The loaded manifest's version, so the page can spot an extension that needs reloading.
    .then((data) => reply({ ...data, version: chrome.runtime.getManifest().version }));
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
