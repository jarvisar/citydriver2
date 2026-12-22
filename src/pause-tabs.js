import { pressOnRelease } from './touch-stick.js';

// The pause menu's pages: Drive (the garage, the city map, the modes and the
// run), Places, Controls and Settings, under tabs in its pinned bar. L1 / LB
// and R1 / RB switch them on a controller, the arrow keys on a keyboard.
export function setupPauseTabs(overlay) {
  const tabs = [...overlay.querySelectorAll('[data-pause-tab]')];
  const page = tab => document.getElementById(`pause-${tab.dataset.pauseTab}`);
  let current = tabs[0];
  function select(name) {
    current = tabs.find(tab => tab.dataset.pauseTab === name) ?? current;
    for (const tab of tabs) {
      tab.setAttribute('aria-selected', String(tab === current)); tab.tabIndex = tab === current ? 0 : -1;
      page(tab).hidden = tab !== current;
    }
    overlay.scrollTop = 0;
  }
  // The page before or after, its tab in focus
  function step(by) {
    select(tabs[(tabs.indexOf(current) + by + tabs.length) % tabs.length].dataset.pauseTab);
    current.focus({ preventScroll: true });
  }
  for (const tab of tabs) {
    pressOnRelease(tab, () => select(tab.dataset.pauseTab), { keepFocus: true });
    tab.addEventListener('keydown', event => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!by) return;
      event.preventDefault(); event.stopPropagation(); step(by);
    });
  }
  select(current.dataset.pauseTab);
  return { select, step, get current() { return current.dataset.pauseTab; } };
}
