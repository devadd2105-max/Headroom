// Small helpers shared by the popup and the dashboard.
import { dailyCounts, dayLabel, chartLabel } from './lib.js';

// textContent only: nothing from a website is ever parsed as HTML.
export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

export const muted = (text = '') => el('p', { className: 'muted', textContent: text });

// Elements are changed only when needed, so focus, clicks and hovering are never interrupted.
export function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

export function usageBar() {
  const fill = el('div', { className: 'fill' });
  const track = el('div', { className: 'track', hidden: true }, fill);
  track.setAttribute('aria-hidden', 'true'); // the same figures are written next to it
  return {
    node: track,
    set(percent) {
      track.hidden = percent === null;
      if (percent === null) return;
      fill.className = `fill ${percent >= 90 ? 'bad' : percent >= 70 ? 'warn' : ''}`.trim();
      fill.style.width = `${Math.min(100, percent)}%`;
    },
  };
}

export function dayChart() {
  const columns = Array.from({ length: 14 }, () => el('div'));
  const node = el('div', { className: 'chart' }, ...columns);
  node.setAttribute('role', 'img');
  return {
    node,
    set(times, now) {
      const days = dailyCounts(times, now, columns.length);
      const max = Math.max(1, ...days);
      days.forEach((n, i) => {
        columns[i].style.height = `${(n / max) * 100}%`;
        columns[i].title = dayLabel(n, columns.length - 1 - i);
      });
      node.setAttribute('aria-label', chartLabel(days));
    },
  };
}
