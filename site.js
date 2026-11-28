import { countStats, dailyCounts, forecast, duration, cleanTimes, cleanConfig, cleanChats } from './lib.js';

const EXTENSION_ID = 'bfnkcnkdgmbjalfgdkpialnlakgloiln';
const SERVICES = { chatgpt: ['ChatGPT', 3], gemini: ['Gemini', 24] };
const status = document.getElementById('status');
const app = document.getElementById('app');

// textContent only: data is never parsed as HTML.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const muted = (text) => el('p', { className: 'muted', textContent: text });

function bar(percent) {
  const fill = el('div', { className: `fill ${percent >= 90 ? 'bad' : percent >= 70 ? 'warn' : ''}` });
  fill.style.width = `${Math.min(100, percent)}%`;
  return el('div', { className: 'track' }, fill);
}

function claudeCard({ claude, samples }, now) {
  const card = el('section', {}, el('h2', { textContent: 'Claude' }), muted('Reported by claude.ai'));
  if (claude?.error) card.append(el('p', { className: 'error', textContent: claude.error }));
  const meters = Array.isArray(claude?.meters) ? claude.meters : [];
  for (const m of meters) {
    card.append(el('p', { className: 'big', textContent: `${Math.round(100 - m.used)}% left` }),
      el('p', { textContent: m.label }), bar(m.used));
    card.append(muted(`${Math.round(m.used)}% used` + (m.resetsAt > now ? ` · resets in ${duration(m.resetsAt - now)}` : '')));
    const full = forecast(Array.isArray(samples?.[m.key]) ? samples[m.key] : [], m.resetsAt, now);
    if (full) card.append(muted(`At your recent pace: full in about ${duration(full - now)}`));
  }
  card.append(muted(claude?.updatedAt ? `Last read ${duration(now - claude.updatedAt)} ago` : 'Not read yet. Press Refresh in the extension.'));
  return card;
}

function countCard(service, { messages, config }, now) {
  const [name, windowHours] = SERVICES[service];
  const times = cleanTimes(messages?.[service]);
  const c = cleanConfig(config?.[service], { windowHours });
  const s = countStats(times, now, c);
  const card = el('section', {}, el('h2', { textContent: name }), muted('Counted in this browser'),
    el('p', { className: 'big', textContent: c.limit ? `about ${s.left} left` : `${s.inWindow} sent` }),
    el('p', { textContent: `${s.inWindow} sent in the last ${c.windowHours}h` + (c.limit ? ` of your limit of ${c.limit}` : ' · no limit set') }));
  if (c.limit) card.append(bar((s.inWindow / c.limit) * 100));
  if (s.freesAt) card.append(muted(`Next message frees up in about ${duration(s.freesAt - now)}`));
  card.append(muted(`Today ${s.today} · 7 days ${s.week} · 30 days ${s.month}`));
  const days = dailyCounts(times, now);
  const max = Math.max(1, ...days);
  const chart = el('div', { className: 'chart' });
  days.forEach((n, i) => {
    const col = el('div', { title: `${n} messages, ${13 - i} days ago` });
    col.style.height = `${(n / max) * 100}%`;
    chart.append(col);
  });
  card.append(chart, muted('Messages per day, last 14 days'));
  return card;
}

function ask() {
  return new Promise((resolve) => {
    if (!globalThis.chrome?.runtime?.sendMessage) return resolve(null);
    chrome.runtime.sendMessage(EXTENSION_ID, { type: 'get' }, (data) =>
      resolve(chrome.runtime.lastError ? null : data ?? null));
  });
}

function chatCard(service, name, { chats, chatsOn }, now) {
  const card = el('section', {}, el('h2', { textContent: `Recent ${name} chats` }));
  const list = cleanChats(chats?.[service], service);
  if (!list.length) {
    card.append(muted(chatsOn ? 'None yet. Open a chat on this computer.' : 'Off. Switch it on in the Headroom popup.'));
    return card;
  }
  card.append(el('ul', {}, ...list.map((c) => el('li', {},
    el('a', { href: c.url, target: '_blank', rel: 'noreferrer', textContent: c.title || 'Untitled chat' }),
    muted(`Opened ${duration(now - c.at)} ago`)))));
  return card;
}

async function render() {
  const data = await ask();
  if (!data) {
    app.replaceChildren();
    status.textContent = 'No data to show: the Headroom extension was not found in this browser. Install it in Chrome on your computer, then reload this page.';
    return;
  }
  const now = Date.now();
  status.textContent = 'Connected to your Headroom extension. These figures stay in this browser.';
  app.replaceChildren(claudeCard(data, now), ...Object.keys(SERVICES).map((s) => countCard(s, data, now)),
    ...[['claude', 'Claude'], ['chatgpt', 'ChatGPT'], ['gemini', 'Gemini']].map(([s, n]) => chatCard(s, n, data, now)));
}
render();
setInterval(() => {
  if (!app.matches(':hover') && !app.contains(document.activeElement)) render();
}, 5000);
