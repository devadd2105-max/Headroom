// Pure logic: no chrome.* or network calls, so it can be unit tested.
export const HOUR = 3600e3;
export const DAY = 24 * HOUR;
export const KEEP_MS = 30 * DAY;

const CLAUDE_LABELS = {
  five_hour: 'Current session (5 hours)',
  seven_day: 'Weekly (all models)',
  seven_day_opus: 'Weekly (Opus)',
  seven_day_sonnet: 'Weekly (Sonnet)',
};

/** Turn the usage response into meters. Unknown or malformed fields are ignored. */
export function parseClaudeUsage(json) {
  const meters = [];
  for (const [key, label] of Object.entries(CLAUDE_LABELS)) {
    const m = json?.[key];
    if (!m || typeof m.utilization !== 'number' || !Number.isFinite(m.utilization)) continue;
    const reset = Date.parse(m.resets_at);
    meters.push({
      key,
      label,
      used: Math.min(100, Math.max(0, m.utilization)),
      resetsAt: Number.isNaN(reset) ? null : reset,
    });
  }
  return meters;
}

export function pickOrg(orgs) {
  if (!Array.isArray(orgs)) return null;
  const org = orgs.find((o) => Array.isArray(o?.capabilities) && o.capabilities.includes('chat')) ?? orgs[0];
  return typeof org?.uuid === 'string' && /^[0-9a-f-]{36}$/i.test(org.uuid) ? org.uuid : null;
}

/** Which counted service, if any, a completed request is a sent message for. */
export function matchMessage(url, method, status) {
  if (method !== 'POST' || status < 200 || status >= 300) return null;
  const { hostname, pathname } = new URL(url);
  if (hostname === 'chatgpt.com' && /^\/backend-api\/(f\/)?conversation$/.test(pathname)) return 'chatgpt';
  if (hostname === 'gemini.google.com' && pathname.endsWith('/StreamGenerate')) return 'gemini';
  return null;
}

export const prune = (times, now) => times.filter((t) => now - t < KEEP_MS);

export const SITE = 'https://devadd2105-max.github.io/Headroom/';

/** Only the dashboard page may ask the extension for data. */
export const isDashboard = (url) => typeof url === 'string' && url.startsWith(SITE);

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
    return times.filter((t) => t >= d.getTime() && t < next.getTime()).length;
  });
}

/**
 * Estimate when a meter reaches 100% from recent readings {t, used}.
 * Returns null unless there is at least 10 minutes of rising usage
 * and the limit would be hit before it resets.
 */
export function forecast(samples, resetsAt, now) {
  let recent = samples.filter((s) => now - s.t <= HOUR);
  // A drop means the window reset; only use readings after the last drop.
  for (let i = recent.length - 1; i > 0; i--) {
    if (recent[i].used < recent[i - 1].used) { recent = recent.slice(i); break; }
  }
  if (recent.length < 2) return null;
  const first = recent[0];
  const last = recent[recent.length - 1];
  const dt = last.t - first.t;
  const du = last.used - first.used;
  if (dt < 10 * 60e3 || du <= 0 || last.used >= 100) return null;
  const at = last.t + ((100 - last.used) * dt) / du;
  return at > now && (!resetsAt || at < resetsAt) ? at : null;
}

export function duration(ms) {
  const mins = Math.max(0, Math.ceil(ms / 60e3));
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  if (d) return `${d}d ${h}h`;
  return h ? `${h}h ${mins % 60}m` : `${mins}m`;
}
