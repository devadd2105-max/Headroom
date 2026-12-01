import { countStats, duration, cleanTimes, cleanConfig, cleanChats, asObject, SERVICES, VERSION, CLAUDE_USAGE_PAGE } from './lib.js';
import { el, muted, setText, usageBar, dayChart } from './ui.js';

function claudeCard() {
  return el('section', {}, el('h2', { textContent: 'Claude' }),
    muted('Headroom does not read your Claude usage. Claude shows it on its own page.'),
    el('p', {}, el('a', { href: CLAUDE_USAGE_PAGE, target: '_blank', rel: 'noreferrer', textContent: 'Open Claude usage' })));
}

function countCard(service) {
  const big = el('p', { className: 'big' });
  const detail = el('p');
  const bar = usageBar();
  const frees = muted();
  const totals = muted();
  const chart = dayChart();
  const node = el('section', {}, el('h2', { textContent: SERVICES[service].name }), muted('Counted in this browser'),
    big, detail, bar.node, frees, totals, chart.node, muted('Messages per day, last 14 days'));
  return {
    node,
    set(times, c, now) {
      const s = countStats(times, now, c);
      setText(big, c.limit ? `about ${s.left} left` : `${s.inWindow} sent`);
      setText(detail, `${s.inWindow} sent in the last ${c.windowHours}h` + (c.limit ? ` of your limit of ${c.limit}` : ' · no limit set'));
      bar.set(c.limit ? (s.inWindow / c.limit) * 100 : null);
      frees.hidden = !s.freesAt;
      if (s.freesAt) setText(frees, `Next message frees up in about ${duration(s.freesAt - now)}`);
      setText(totals, `Today ${s.today} · 7 days ${s.week} · 30 days ${s.month}`);
      chart.set(times, now);
    },
  };
}

function chatCard(service, name) {
  const empty = muted();
  const list = el('ul');
  const node = el('section', {}, el('h2', { textContent: `Recent ${name} chats` }), empty, list);
  let shown = '';
  let ages = [];
  return {
    node,
    set(value, on, now) {
      const chats = cleanChats(value, service);
      empty.hidden = chats.length > 0;
      setText(empty, on ? 'None yet. Open a chat on this computer.' : 'Off. Switch it on in the Headroom popup.');
      const key = JSON.stringify(chats.map((c) => [c.url, c.title]));
      if (key !== shown) {
        shown = key;
        ages = chats.map(() => muted());
        list.replaceChildren(...chats.map((c, i) => el('li', {},
          el('a', { href: c.url, target: '_blank', rel: 'noreferrer', textContent: c.title || 'Untitled chat' }), ages[i])));
      }
      chats.forEach((c, i) => setText(ages[i], `Opened ${duration(now - c.at)} ago`));
    },
  };
}

const counters = Object.fromEntries(Object.keys(SERVICES).map((s) => [s, countCard(s)]));
const chatLists = Object.fromEntries([['claude', 'Claude'], ['chatgpt', 'ChatGPT'], ['gemini', 'Gemini']]
  .map(([s, name]) => [s, chatCard(s, name)]));
document.getElementById('counters').append(claudeCard(), ...Object.values(counters).map((c) => c.node));
document.getElementById('chats').append(...Object.values(chatLists).map((c) => c.node));

let latest = 0;
async function render() {
  const mine = ++latest;
  const stored = await chrome.storage.local.get(['messages', 'config', 'chats', 'chatsOn']);
  const { saveError } = await chrome.storage.session.get('saveError');
  if (mine !== latest) return;
  const now = Date.now();
  for (const [service, card] of Object.entries(counters)) {
    card.set(cleanTimes(asObject(stored.messages)[service]),
      cleanConfig(asObject(stored.config)[service], SERVICES[service]), now);
  }
  for (const [service, card] of Object.entries(chatLists)) {
    card.set(asObject(stored.chats)[service], stored.chatsOn === true, now);
  }
  document.getElementById('full').hidden = !saveError;
}
chrome.storage.onChanged.addListener(render);
setInterval(render, 30_000);
render();
chrome.runtime.sendMessage({ type: 'prune' });
document.getElementById('stale').hidden = chrome.runtime.getManifest().version === VERSION;
