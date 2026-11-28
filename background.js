import { parseClaudeUsage, pickOrg, matchMessage, prune, HOUR } from './lib.js';

// Serialise storage updates so two quick events cannot overwrite each other.
let queue = Promise.resolve();
function update(key, fallback, change) {
  queue = queue
    .then(async () => {
      const { [key]: value = fallback } = await chrome.storage.local.get(key);
      await chrome.storage.local.set({ [key]: change(value) });
    })
    .catch((e) => console.error('storage update failed', e));
  return queue;
}

async function getJson(path) {
  const res = await fetch(`https://claude.ai${path}`, { credentials: 'include', cache: 'no-store' });
  if (res.status === 401 || res.status === 403) throw new Error('Sign in at claude.ai, then press Refresh.');
  if (!res.ok) throw new Error(`claude.ai returned ${res.status}. Try again later.`);
  return res.json();
}

// Overlapping refreshes share one run, so an older result cannot overwrite a newer one.
let running = null;
function refreshClaude() {
  running ??= readClaude().finally(() => { running = null; });
  return running;
}

async function readClaude() {
  const now = Date.now();
  try {
    const org = pickOrg(await getJson('/api/organizations'));
    if (!org) throw new Error('No Claude account found.');
    const meters = parseClaudeUsage(await getJson(`/api/organizations/${org}/usage`));
    if (!meters.length) throw new Error('No usage data. Free plans may not report it, or the format changed.');
    await chrome.storage.local.set({ claude: { meters, updatedAt: now, error: null } });
    await update('samples', {}, (samples) => {
      for (const m of meters) {
        samples[m.key] = [...(samples[m.key] ?? []).filter((s) => now - s.t <= HOUR), { t: now, used: m.used }];
      }
      return samples;
    });
    const session = meters.find((m) => m.key === 'five_hour');
    await chrome.action.setBadgeText({ text: session ? `${Math.round(session.used)}` : '' });
    if (session) {
      const color = session.used >= 90 ? '#c62828' : session.used >= 70 ? '#b26a00' : '#2e7d32';
      await chrome.action.setBadgeBackgroundColor({ color });
    }
  } catch (e) {
    // Keep the last good reading, but mark it as stale.
    await update('claude', { meters: [] }, (c) => ({ ...c, error: e.message }));
    await chrome.action.setBadgeText({ text: '?' });
  }
}

// Only URL, method and status are observed. Message text is never requested.
chrome.webRequest.onResponseStarted.addListener(
  ({ url, method, statusCode }) => {
    const service = matchMessage(url, method, statusCode);
    if (!service) return;
    const now = Date.now();
    update('messages', {}, (all) => ({ ...all, [service]: prune([...(all[service] ?? []), now], now) }));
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
  if (sender.id !== chrome.runtime.id || msg?.type !== 'refresh') return;
  refreshClaude().then(() => reply(true));
  return true;
});
