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
  if (!S || $('#modal-root').innerHTML || e.ctrlKey || e.metaKey || e.altKey) return;
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
  if (e.key === 'n' || e.key === 'N') { e.preventDefault(); ACTIONS.new(); }
});

S = load();
if (S) S = Object.assign(blankBook(), S);   // fill any fields added in newer versions
const start = location.hash.slice(1);
if (VIEWS[start]) ui.view = start;
render();
Cloud.start();

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
