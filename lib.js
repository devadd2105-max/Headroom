// Pure logic: no chrome.* or network calls, so it can be unit tested.
export const HOUR = 3600e3;
export const DAY = 24 * HOUR;
export const KEEP_MS = 30 * DAY;

export const VERSION = '0.5.0';
export const CLAUDE_USAGE_PAGE = 'https://claude.ai/settings/usage';

// The request Gemini's web page makes when a message is sent. Seen on the live site
// on 30 Nov 2026; Google can rename it at any time.
const GEMINI_SEND = 'PCck7e';

/** Which counted service, if any, a completed request is a sent message for. */
export function matchMessage(url, method, status) {
  if (method !== 'POST' || status < 200 || status >= 300) return null;
  const { hostname, pathname, searchParams } = new URL(url);
  if (hostname === 'chatgpt.com' && /^\/backend-api\/(f\/)?conversation$/.test(pathname)) return 'chatgpt';
  if (hostname === 'gemini.google.com' && pathname.endsWith('/BardChatUi/data/batchexecute')
    && searchParams.get('rpcids')?.split(',').includes(GEMINI_SEND)) return 'gemini';
  return null;
}

export const prune = (times, now) => times.filter((t) => now - t < KEEP_MS);

export const SERVICES = {
  chatgpt: { name: 'ChatGPT', limit: null, windowHours: 3 },
  gemini: { name: 'Gemini', limit: null, windowHours: 24 },
};
export const MAXIMUM = { limit: 10000, windowHours: 720 };

/** Stored data may be null or the wrong shape; treat that as empty. */
export const asObject = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});

/**
 * Check what was typed in a settings box. An empty limit box means "no limit";
 * anything else that is not a number of at least 1 is refused, not silently dropped.
 */
export function parseSetting(field, raw, badInput = false) {
  if (!badInput && raw === '' && field === 'limit') return { ok: true, value: null };
  const n = Number(raw);
  if (badInput || raw === '' || !Number.isFinite(n) || n < 1) return { ok: false };
  return { ok: true, value: Math.min(MAXIMUM[field], Math.round(n)) };
}

export const MAX_CHATS = 20;
const CHAT_PAGES = {
  claude: ['claude.ai', /^\/chat\/[\w-]+$/],
  chatgpt: ['chatgpt.com', /^(\/g\/[\w-]+)?\/c\/[\w-]+$/],
  gemini: ['gemini.google.com', /^(\/u\/\d+)?\/(app|gem\/[\w-]+)\/[\w-]+$/],
};
const GENERIC = /^(claude|chatgpt|gemini|google gemini|new chat)?$/i;

/** Returns {service, url} if the address is a single chat page, otherwise null. */
export function parseChat(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  for (const [service, [host, path]] of Object.entries(CHAT_PAGES)) {
    if (u.hostname === host && path.test(u.pathname)) return { service, url: `https://${host}${u.pathname}` };
  }
  return null;
}

/** Tab title without the site name; empty if it says nothing about the chat. */
export function chatTitle(title) {
  const t = String(title ?? '').replace(/\s+[-|\u2013]\s+(Claude|ChatGPT|Google Gemini|Gemini)$/i, '').trim();
  // While a page loads, Chrome uses its address as the title.
  return GENERIC.test(t) || /^(https?:|(claude\.ai|chatgpt\.com|gemini\.google\.com)\b)/i.test(t) ? '' : t.slice(0, 120);
}

export const cleanChats = (value, service) =>
  (Array.isArray(value) ? value : []).filter(
    (c) => parseChat(c?.url)?.service === service && typeof c.title === 'string' && Number.isFinite(c.at),
  ).slice(0, MAX_CHATS);

/** Put this chat at the top, keeping its earlier name if the new one is empty. */
export function addChat(list, url, title, now) {
  const old = list.find((c) => c.url === url);
  return [{ url, title: title || old?.title || '', at: now }, ...list.filter((c) => c.url !== url)].slice(0, MAX_CHATS);
}

/**
 * Choose the name to save once a tab has stopped changing. A name that still matches
 * the previous chat in the same tab is left over from it, so it is not used.
 */
export const settledTitle = (previous, url, title) =>
  (previous && previous.url !== url && previous.title === title ? '' : title);

/** Stored data may be damaged or edited, so never trust its shape. */
export const cleanTimes = (value) => (Array.isArray(value) ? value.filter(Number.isFinite) : []);

export function cleanConfig(value, fallback) {
  const whole = (n, max) => (Number.isFinite(n) && n >= 1 ? Math.min(max, Math.round(n)) : null);
  return {
    limit: whole(value?.limit, 10000),
    windowHours: whole(value?.windowHours, 720) ?? fallback.windowHours,
  };
}

export function startOfDay(now) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function countStats(times, now, { limit, windowHours }) {
  const windowMs = windowHours * HOUR;
  // Times after "now" can only come from a clock change; do not count them.
  times = times.filter((t) => t <= now);
  const inWindow = times.filter((t) => now - t < windowMs).sort((a, b) => a - b);
  const left = limit ? Math.max(0, limit - inWindow.length) : null;
  // When at the limit, a slot frees once enough old messages leave the window.
  const freesAt = limit && inWindow.length >= limit ? inWindow[inWindow.length - limit] + windowMs : null;
  return {
    inWindow: inWindow.length,
    left,
    freesAt,
    today: times.filter((t) => t >= startOfDay(now)).length,
    week: times.filter((t) => now - t < 7 * DAY).length,
    month: times.filter((t) => now - t < KEEP_MS).length,
  };
}

/** Messages per local day, oldest first. */
export function dailyCounts(times, now, days = 14) {
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(startOfDay(now));
    d.setDate(d.getDate() - (days - 1 - i));
    const next = new Date(d);
    next.setDate(next.getDate() + 1);
    return times.filter((t) => t >= d.getTime() && t < next.getTime() && t <= now).length;
  });
}

export function duration(ms) {
  const mins = Math.max(0, Math.ceil(ms / 60e3));
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  if (d) return `${d}d ${h}h`;
  return h ? `${h}h ${mins % 60}m` : `${mins}m`;
}

const plural = (n) => `${n} ${n === 1 ? 'message' : 'messages'}`;

/** Hover text for one day of the chart. */
export const dayLabel = (n, daysAgo) =>
  `${plural(n)}, ${daysAgo === 0 ? 'today' : daysAgo === 1 ? 'yesterday' : `${daysAgo} days ago`}`;

/** Text alternative for the whole chart. */
export const chartLabel = (days) => `Messages per day for the last ${days.length} days, oldest first: ${days.join(', ')}`;
