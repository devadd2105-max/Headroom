import { countStats, duration, cleanTimes, cleanConfig, parseSetting, asObject, SERVICES, MAXIMUM, VERSION, CLAUDE_USAGE_PAGE } from './lib.js';
import { el, muted, setText, usageBar, dayChart } from './ui.js';

const send = (message) => chrome.runtime.sendMessage(message);

function claudeCard() {
  return el('section', {}, el('h2', { textContent: 'Claude' }),
    muted('Headroom does not read your Claude usage. Claude shows it on its own page.'),
    el('a', { href: CLAUDE_USAGE_PAGE, target: '_blank', rel: 'noreferrer', textContent: 'Open Claude usage' }));
}

// Each card is built once and then updated in place.
function countCard(service) {
  const { name } = SERVICES[service];
  const windowText = el('span');
  const left = el('strong');
  const bar = usageBar();
  const frees = muted();
  const totals = muted();
  const chart = dayChart();
  const error = el('p', { className: 'error', hidden: true });
  error.setAttribute('role', 'alert');
  let saved = {};
  let sent = 0;

  const box = (field, label) => {
    const input = el('input', { type: 'number', min: 1, max: MAXIMUM[field] });
    input.setAttribute('aria-label', `${label} for ${name}`);
    input.onchange = () => {
      const result = parseSetting(field, input.value, input.validity.badInput);
      error.hidden = result.ok;
      if (result.ok) {
        saved = { ...saved, [field]: result.value };
        send({ type: 'setConfig', service, field, value: result.value });
      } else {
        setText(error, `Enter a number from 1 to ${MAXIMUM[field].toLocaleString('en')}. The old value was kept.`);
      }
      input.value = saved[field] ?? '';
    };
    return input;
  };
  const limit = box('limit', 'Limit');
  const hours = box('windowHours', 'per hours');
  const hit = el('button', {
    textContent: 'I just hit it',
    title: 'Use the number sent in this window as your limit',
    onclick: () => {
      error.hidden = true;
      saved = { ...saved, limit: sent };
      limit.value = sent;
      send({ type: 'setConfig', service, field: 'limit', value: sent });
    },
  });
  hit.setAttribute('aria-label', `I just hit it, ${name}`);

  const node = el('section', {}, el('h2', { textContent: `${name} (counted in this browser)` }),
    el('div', { className: 'row' }, windowText, left), bar.node, frees, totals, chart.node,
    el('div', { className: 'row' }, el('label', {}, 'Limit ', limit), el('label', {}, 'per hours ', hours), hit),
    error);

  return {
    node,
    set(times, config, now) {
      const s = countStats(times, now, config);
      saved = config;
      sent = s.inWindow;
      setText(windowText, `Last ${config.windowHours}h: ${s.inWindow} sent`);
      setText(left, config.limit ? `about ${s.left} left` : 'limit not set');
      bar.set(config.limit ? (s.inWindow / config.limit) * 100 : null);
      frees.hidden = !s.freesAt;
      if (s.freesAt) setText(frees, `Next message frees up in about ${duration(s.freesAt - now)}`);
      setText(totals, `Today ${s.today} · 7 days ${s.week} · 30 days ${s.month}`);
      chart.set(times, now);
      // Never overwrite a box someone is typing in.
      if (document.activeElement !== limit) limit.value = config.limit ?? '';
      if (document.activeElement !== hours) hours.value = config.windowHours;
      hit.disabled = s.inWindow === 0;
    },
  };
}

const cards = Object.fromEntries(Object.keys(SERVICES).map((s) => [s, countCard(s)]));
document.getElementById('app').append(claudeCard(), ...Object.values(cards).map((c) => c.node));

const chatsOn = document.getElementById('chats-on');
const full = document.getElementById('full');

let latest = 0;
async function render() {
  const mine = ++latest;
  const stored = await chrome.storage.local.get(['messages', 'config', 'chatsOn']);
  const { saveError } = await chrome.storage.session.get('saveError');
  if (mine !== latest) return;
  const now = Date.now();
  for (const [service, card] of Object.entries(cards)) {
    card.set(cleanTimes(asObject(stored.messages)[service]),
      cleanConfig(asObject(stored.config)[service], SERVICES[service]), now);
  }
  chatsOn.checked = stored.chatsOn === true;
  full.hidden = !saveError;
}
document.getElementById('app').addEventListener('focusout', () => setTimeout(render));

chatsOn.onchange = () => send({ type: chatsOn.checked ? 'chatsOn' : 'chatsOff' });
document.getElementById('clear-chats').onclick = () => send({ type: 'clearChats' });
document.getElementById('clear').onclick = async () => {
  if (!confirm('Delete all counts, limits and the saved chat list from this browser?')) return;
  await send({ type: 'clear' });
};
chrome.storage.onChanged.addListener(render);
setInterval(render, 30_000);
render();
send({ type: 'prune' });
// Page files are read fresh from disk, but the background part only updates on reload.
document.getElementById('stale').hidden = chrome.runtime.getManifest().version === VERSION;
