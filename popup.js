import { countStats, dailyCounts, forecast, duration } from './lib.js';

const app = document.getElementById('app');
const DEFAULTS = { chatgpt: { limit: null, windowHours: 3 }, gemini: { limit: null, windowHours: 24 } };
const NAMES = { chatgpt: 'ChatGPT', gemini: 'Gemini' };

// textContent only: nothing from a website is ever parsed as HTML.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function bar(percent) {
  const level = percent >= 90 ? 'bad' : percent >= 70 ? 'warn' : '';
  const fill = el('div', { className: `fill ${level}` });
  fill.style.width = `${percent}%`;
  return el('div', { className: 'track' }, fill);
}

const muted = (text) => el('p', { className: 'muted', textContent: text });

function claudeCard(claude, samples, now) {
  const card = el('section', {}, el('h2', { textContent: 'Claude (reported by claude.ai)' }));
  if (claude?.error) card.append(el('p', { className: 'error', textContent: claude.error }));
  for (const m of claude?.meters ?? []) {
    const box = el('div', { className: 'meter' },
      el('div', { className: 'row' },
        el('span', { textContent: m.label }),
        el('strong', { textContent: `${Math.round(100 - m.used)}% left` })),
      bar(m.used));
    const passed = m.resetsAt && m.resetsAt <= now;
    box.append(muted(`${Math.round(m.used)}% used` +
      (passed ? ' · reset time passed, press Refresh' : m.resetsAt ? ` · resets in ${duration(m.resetsAt - now)}` : '')));
    const full = forecast(samples?.[m.key] ?? [], m.resetsAt, now);
    if (full) box.append(muted(`At your recent pace: full in about ${duration(full - now)}`));
    card.append(box);
  }
  if (claude?.updatedAt) card.append(muted(`Last read ${duration(now - claude.updatedAt)} ago`));
  else if (!claude?.error) card.append(muted('Not read yet. Press Refresh.'));
  return card;
}

function countCard(service, times, config, now) {
  const s = countStats(times, now, config);
  const card = el('section', {}, el('h2', { textContent: `${NAMES[service]} (counted in this browser)` }));
  card.append(el('div', { className: 'row' },
    el('span', { textContent: `Last ${config.windowHours}h: ${s.inWindow} sent` }),
    el('strong', { textContent: config.limit ? `about ${s.left} left` : 'limit not set' })));
  if (config.limit) card.append(bar(Math.min(100, (s.inWindow / config.limit) * 100)));
  if (s.freesAt) card.append(muted(`Next message frees up in about ${duration(s.freesAt - now)}`));
  card.append(muted(`Today ${s.today} · 7 days ${s.week} · 30 days ${s.month}`));

  const days = dailyCounts(times, now);
  const max = Math.max(1, ...days);
  const chart = el('div', { className: 'chart', title: 'Messages per day, last 14 days' });
  for (const n of days) {
    const col = el('div', { title: `${n}` });
    col.style.height = `${(n / max) * 100}%`;
    chart.append(col);
  }
  card.append(chart);

  const limit = el('input', { type: 'number', min: 1, max: 10000, value: config.limit ?? '' });
  const hours = el('input', { type: 'number', min: 1, max: 720, value: config.windowHours });
  const save = async (newLimit) => {
    const { config: all = {} } = await chrome.storage.local.get('config');
    const h = Math.min(720, Math.max(1, Math.round(Number(hours.value)) || config.windowHours));
    const l = newLimit > 0 ? Math.min(10000, Math.round(newLimit)) : null;
    await chrome.storage.local.set({ config: { ...all, [service]: { limit: l, windowHours: h } } });
  };
  limit.onchange = hours.onchange = () => save(Number(limit.value));
  card.append(el('div', { className: 'row' },
    el('label', {}, 'Limit ', limit), el('label', {}, 'per hours ', hours),
    el('button', {
      textContent: 'I just hit it',
      title: 'Use the number sent in this window as your limit',
      disabled: s.inWindow === 0,
      onclick: () => save(s.inWindow),
    })));
  return card;
}

async function render() {
  const { claude, samples, messages = {}, config = {} } = await chrome.storage.local.get(null);
  const now = Date.now();
  app.replaceChildren(
    claudeCard(claude, samples, now),
    ...Object.keys(NAMES).map((s) => countCard(s, messages[s] ?? [], { ...DEFAULTS[s], ...config[s] }, now)),
  );
}

const refresh = () => chrome.runtime.sendMessage({ type: 'refresh' });
document.getElementById('refresh').onclick = refresh;
document.getElementById('clear').onclick = async () => {
  if (!confirm('Delete all counts, limits and readings from this browser?')) return;
  await chrome.storage.local.clear();
  await chrome.action.setBadgeText({ text: '' });
};
chrome.storage.onChanged.addListener(render);
render();
refresh();
