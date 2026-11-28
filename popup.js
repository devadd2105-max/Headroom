import { countStats, dailyCounts, forecast, duration, cleanTimes, cleanConfig } from './lib.js';

const app = document.getElementById('app');
let saving = Promise.resolve();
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
  for (const m of Array.isArray(claude?.meters) ? claude.meters : []) {
    const box = el('div', { className: 'meter' },
      el('div', { className: 'row' },
        el('span', { textContent: m.label }),
        el('strong', { textContent: `${Math.round(100 - m.used)}% left` })),
      bar(m.used));
    const passed = m.resetsAt && m.resetsAt <= now;
    box.append(muted(`${Math.round(m.used)}% used` +
      (passed ? ' · reset time passed, press Refresh' : m.resetsAt ? ` · resets in ${duration(m.resetsAt - now)}` : '')));
    const full = forecast(Array.isArray(samples?.[m.key]) ? samples[m.key] : [], m.resetsAt, now);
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
  // Read the boxes now, then save in order so quick edits cannot overwrite each other.
  const save = (newLimit) => {
    const next = cleanConfig({ limit: newLimit, windowHours: Number(hours.value) }, config);
    saving = saving.then(async () => {
      const { config: all = {} } = await chrome.storage.local.get('config');
      await chrome.storage.local.set({ config: { ...all, [service]: next } });
    });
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

let latest = 0;
async function render() {
  const mine = ++latest;
  const { claude, samples, messages, config } = await chrome.storage.local.get(null);
  // Skip stale reads, and never rebuild a box while someone is typing in it.
  if (mine !== latest || document.activeElement?.type === 'number') return;
  const now = Date.now();
  app.replaceChildren(
    claudeCard(claude, samples, now),
    ...Object.keys(NAMES).map((s) =>
      countCard(s, cleanTimes(messages?.[s]), cleanConfig(config?.[s] ?? DEFAULTS[s], DEFAULTS[s]), now)),
  );
}
// Catch up on anything skipped once typing ends.
app.addEventListener('focusout', () => setTimeout(render));

const chatsOn = document.getElementById('chats-on');
chatsOn.onchange = () => chrome.runtime.sendMessage({ type: chatsOn.checked ? 'chatsOn' : 'chatsOff' });
const showChatSetting = async () => {
  chatsOn.checked = (await chrome.storage.local.get('chatsOn')).chatsOn === true;
};
chrome.storage.onChanged.addListener(showChatSetting);
showChatSetting();
document.getElementById('clear-chats').onclick = () => chrome.runtime.sendMessage({ type: 'clearChats' });

const refresh = () => chrome.runtime.sendMessage({ type: 'refresh' });
document.getElementById('refresh').onclick = refresh;
document.getElementById('clear').onclick = async () => {
  if (!confirm('Delete all counts, limits and readings from this browser?')) return;
  await chrome.runtime.sendMessage({ type: 'clear' });
};
chrome.storage.onChanged.addListener(render);
render();
refresh();
