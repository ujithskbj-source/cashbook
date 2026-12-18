/* Cashbook — view registry and start-up */
'use strict';

const VIEWS = {
  dashboard: dashboardView,
  income: () => listView('income'),
  expenses: () => listView('expenses'),
  transfers: () => listView('transfers'),
  journal: () => listView('journal'),
  cash: cashView,
  banks: banksView,
  budget: budgetView,
  reports: reportsView,
  masters: mastersView,
  settings: settingsView,
};

// keyboard shortcut: N = new entry (when not typing)
document.addEventListener('keydown', e => {
  if (!S || AppLock.blocking() || $('#modal-root').innerHTML || e.ctrlKey || e.metaKey || e.altKey) return;
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
  if (e.key === 'n' || e.key === 'N') { e.preventDefault(); ACTIONS.new(); }
});

S = load();
if (S) S = Object.assign(blankBook(), S);   // fill any fields added in newer versions
const start = location.hash.slice(1);
if (VIEWS[start]) ui.view = start;
AppLock.init();      // the login screen comes first
render();
Cloud.start();
Backup.init();
// ask the browser to keep Cashbook's saved data even when the device runs low on space
navigator.storage?.persist?.().catch(() => {});

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// "Install app" button: shown only when the browser offers to install Cashbook (Chrome / Edge, Android / Windows)
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); window.installPrompt = e; if (S) render(); });
window.addEventListener('appinstalled', () => { window.installPrompt = null; if (S) render(); toast('Cashbook is installed'); });
ACTIONS.install = async () => {
  const p = window.installPrompt; if (!p) return;
  p.prompt(); const r = await p.userChoice;
  if (r.outcome === 'accepted') { window.installPrompt = null; render(); }
};
