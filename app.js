/* Cashbook — personal cash & finance manager (Option D)
   Offline, single-file app. Data lives in this browser (localStorage).
   Every entry is stored as double-entry postings so balances, P&L,
   trial balance and net worth always agree. */
'use strict';

const KEY = 'cashbook-v1' + (window.CASHBOOK_PROFILE || '');   // profile suffix is only used by tests
const APP_VERSION = '1.0.0';
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const MONTHS_L = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const TYPES = {
  cash:      {label:'Cash in hand',         bs:true,  dr:true},
  bank:      {label:'Bank account',         bs:true,  dr:true},
  asset:     {label:'Other asset',          bs:true,  dr:true},
  liability: {label:'Liability / card / loan', bs:true, dr:false},
  income:    {label:'Income category',      bs:false, dr:false},
  expense:   {label:'Expense category',     bs:false, dr:true},
  equity:    {label:'Equity',               bs:true,  dr:false},
};
const DENOMS = [5000,2000,1000,500,100,50,20,10,5,2,1];

/* ---------- small helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const p2 = n => String(n).padStart(2, '0');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const r2 = n => Math.round((+n || 0) * 100) / 100;
function today() { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; }
const thisMonth = () => today().slice(0, 7);
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function fmt(n, dp = 2) {
  n = r2(n);
  const s = Math.abs(n).toLocaleString('en-US', {minimumFractionDigits: dp, maximumFractionDigits: dp});
  return (n < 0 ? '−' : '') + s;
}
const fmt0 = n => fmt(n, 0);
const fmtP = n => fmt(n).replace('−', '(') + (n < 0 ? ')' : '');   // accounting style
function parseNum(v) { const n = parseFloat(String(v).replace(/[^0-9.\-]/g, '')); return isNaN(n) ? 0 : n; }
function monthEnd(m) { const [y, mo] = m.split('-').map(Number); return `${m}-${p2(new Date(y, mo, 0).getDate())}`; }
function addMonths(m, k) { let [y, mo] = m.split('-').map(Number); mo += k; while (mo > 12) { mo -= 12; y++; } while (mo < 1) { mo += 12; y--; } return `${y}-${p2(mo)}`; }
function mLabel(m, long) { const [y, mo] = m.split('-'); return `${(long ? MONTHS_L : MONTHS)[+mo - 1]} ${y}`; }
function dLabel(d) { if (!d) return ''; const [y, m, dd] = d.split('-'); return `${+dd} ${MONTHS[+m - 1]} ${y}`; }
function dShort(d) { const [, m, dd] = d.split('-'); return `${+dd} ${MONTHS[+m - 1]}`; }
function periodRange(p) { return p.length === 4 ? [`${p}-01-01`, `${p}-12-31`] : [`${p}-01`, monthEnd(p)]; }
function periodLabel(p, long = true) { return p.length === 4 ? `Year ${p}` : mLabel(p, long); }
function prevPeriod(p) { return p.length === 4 ? String(+p - 1) : addMonths(p, -1); }

/* ---------- state ---------- */
let S = null;
const ui = {
  view: 'dashboard', month: thisMonth(), filterMonth: thisMonth(), search: '',
  bank: null, budgetTab: 'plan', budgetYear: +today().slice(0, 4), varMode: 'month', varMonth: thisMonth(),
  report: 'pl', rPeriod: thisMonth(), rCompare: 'prev', cashMonth: thisMonth(), sideOpen: false,
};

function load() {
  try { const raw = localStorage.getItem(KEY); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
function save() { S.updated = Date.now(); localStorage.setItem(KEY, JSON.stringify(S)); window.Cloud?.changed(); }

function blankBook(name) {
  const A = (id, name, type, extra = {}) => ({id, name, type, opening: 0, ...extra});
  return {
    v: 1, name: name || 'Personal Finance', created: Date.now(), updated: Date.now(), lastBackup: null,
    settings: {theme: 'dark', currency: 'LKR'},
    accounts: [
      A('cash', 'Cash in hand', 'cash'),
      A('inc-salary', 'Salary', 'income'), A('inc-interest', 'Bank interest', 'income'), A('inc-other', 'Other income', 'income'),
      A('exp-home', 'Home & rent', 'expense'), A('exp-food', 'Food & groceries', 'expense'), A('exp-util', 'Utilities', 'expense'),
      A('exp-transport', 'Transport & fuel', 'expense'), A('exp-edu', 'Education', 'expense'), A('exp-phone', 'Phone & internet', 'expense'),
      A('exp-health', 'Health & medical', 'expense'), A('exp-other', 'Other', 'expense'),
      A('exp-overshort', 'Cash over / short', 'expense', {system: true}),
      A('eq-open', 'Opening balances', 'equity', {system: true}),
    ],
    txns: [], budgets: {}, closed: [], reviewed: {}, counts: [], recon: {},
  };
}

/* ---------- accounting engine ---------- */
const acct = id => S.accounts.find(a => a.id === id);
const aName = id => acct(id)?.name ?? '(deleted)';
const accts = (...types) => S.accounts.filter(a => types.includes(a.type) && !a.archived);
const moneyAccts = () => accts('cash', 'bank', 'liability');
const isLocked = d => !!d && S.closed.includes(d.slice(0, 7));

function postings(t) {
  const a = r2(t.amount);
  switch (t.kind) {
    case 'expense':  return [{a: t.cat, v: a}, {a: t.from, v: -a}];
    case 'income':   return [{a: t.to, v: a}, {a: t.cat, v: -a}];
    case 'transfer': return [{a: t.to, v: a}, {a: t.from, v: -a}];
    case 'journal':  return (t.lines || []).map(l => ({a: l.acct, v: r2((+l.dr || 0) - (+l.cr || 0))}));
  }
  return [];
}
const sign = id => (TYPES[acct(id)?.type]?.dr ? 1 : -1);
/** natural-sign movement of an account between two dates (inclusive) */
function movement(id, from, to, onlyCleared) {
  let s = 0;
  for (const t of S.txns) {
    if ((from && t.date < from) || (to && t.date > to)) continue;
    if (onlyCleared && !t.clr?.[id]) continue;
    for (const p of postings(t)) if (p.a === id) s += p.v;
  }
  return r2(s * sign(id));
}
function balance(id, to) { const a = acct(id); return r2((TYPES[a.type].bs ? +a.opening || 0 : 0) + movement(id, null, to)); }
const sumBal = (list, to) => r2(list.reduce((s, a) => s + balance(a.id, to), 0));
const sumMove = (list, from, to) => r2(list.reduce((s, a) => s + movement(a.id, from, to), 0));
function budgetFor(id, y, mi) { return +(S.budgets[y]?.[id]?.[mi] || 0); }
function budgetRange(id, from, to) {   // from/to are YYYY-MM
  let s = 0, m = from;
  while (m <= to) { s += budgetFor(id, m.slice(0, 4), +m.slice(5) - 1); m = addMonths(m, 1); }
  return s;
}
/** describe an entry for lists */
function txDesc(t) {
  if (t.kind === 'journal') return t.note || 'Journal entry';
  return t.payee || t.note || (t.kind === 'transfer' ? 'Transfer' : aName(t.cat));
}
function txAccountLine(t) {
  if (t.kind === 'expense') return `${esc(aName(t.cat))} · from ${esc(aName(t.from))}`;
  if (t.kind === 'income') return `${esc(aName(t.cat))} · into ${esc(aName(t.to))}`;
  if (t.kind === 'transfer') return `${esc(aName(t.from))} → ${esc(aName(t.to))}`;
  return (t.lines || []).map(l => esc(aName(l.acct))).join(', ');
}
function monthsWithData() {
  const set = new Set(S.txns.map(t => t.date.slice(0, 7)));
  set.add(thisMonth());
  return [...set].sort().reverse();
}
function sortedTx(list) { return list.slice().sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : (a.created || 0) - (b.created || 0)); }

/* ---------- sample data (Jan–Dec 2026, matches the design) ---------- */
function sampleBook() {
  const b = blankBook('Personal Finance');
  b.accounts[0].opening = 12000;
  b.accounts.push(
    {id: 'bank-com', name: 'Commercial Bank', type: 'bank', opening: 95000},
    {id: 'bank-sam', name: 'Sampath Bank', type: 'bank', opening: 120000},
    {id: 'bank-hnb', name: 'HNB', type: 'bank', opening: 110000});
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const R = (lo, hi, step = 10) => Math.round((lo + rnd() * (hi - lo)) / step) * step;
  const tx = [], T = today();
  const add = (date, o) => { if (date <= T) tx.push({id: uid(), created: tx.length, date, ...o}); };
  const groceries = ['Keells', 'Cargills Food City', 'Arpico', 'Laugfs Super', 'Pola (market)'];
  for (let mo = 1; mo <= 12; mo++) {
    const m = `2026-${p2(mo)}`, d = n => `${m}-${p2(n)}`;
    add(d(1), {kind: 'expense', amount: 25000, cat: 'exp-home', from: 'bank-com', payee: 'House rent'});
    add(d(2), {kind: 'transfer', amount: 20000, from: 'bank-com', to: 'cash', payee: 'ATM withdrawal'});
    add(d(5), {kind: 'expense', amount: 8000, cat: 'exp-edu', from: 'bank-hnb', payee: 'Tuition fees'});
    add(d(6), {kind: 'expense', amount: 4980, cat: 'exp-phone', from: 'bank-com', payee: 'Dialog — fibre & mobile'});
    add(d(8), {kind: 'expense', amount: R(9800, 11200), cat: 'exp-util', from: 'bank-com', payee: 'CEB electricity'});
    add(d(9), {kind: 'expense', amount: R(3400, 4400), cat: 'exp-util', from: 'bank-com', payee: 'Water board'});
    add(d(10), {kind: 'income', amount: 185000, cat: 'inc-salary', to: 'bank-com', payee: 'Monthly salary'});
    add(d(11), {kind: 'transfer', amount: 50000, from: 'bank-com', to: 'bank-sam', payee: 'Monthly savings'});
    add(d(15), {kind: 'income', amount: mo === 12 ? 2340 : R(1000, 2100), cat: 'inc-interest', to: 'bank-sam', payee: 'Savings interest'});
    add(d(16), {kind: 'transfer', amount: 20000, from: 'bank-com', to: 'cash', payee: 'ATM withdrawal'});
    add(d(23), {kind: 'transfer', amount: 4000, from: 'bank-com', to: 'cash', payee: 'ATM withdrawal'});
    add(d(17), {kind: 'expense', amount: 6000, cat: 'exp-transport', from: 'cash', payee: 'Fuel'});
    add(d(24), {kind: 'expense', amount: R(4000, 6000), cat: 'exp-transport', from: 'cash', payee: 'Fuel'});
    [3, 10, 17, 24].forEach((n, i) => add(d(n), {kind: 'expense', amount: R(4200, 7200), cat: 'exp-food', from: 'cash', payee: groceries[(mo + i) % groceries.length], note: 'Weekly groceries'}));
    add(d(13), {kind: 'expense', amount: R(2500, 6500), cat: 'exp-other', from: 'cash', payee: 'Household items'});
    add(d(20), {kind: 'expense', amount: R(3000, 8000), cat: 'exp-other', from: 'bank-com', payee: 'Online shopping'});
    add(d(22), {kind: 'expense', amount: R(1500, 4500), cat: 'exp-health', from: 'cash', payee: 'Pharmacy'});
    add(d(27), {kind: 'expense', amount: R(2000, 5000), cat: 'exp-other', from: 'cash', payee: 'Dining out'});
    if (mo === 9) add(d(19), {kind: 'journal', note: 'Reclassify phone bill paid as "Other"', lines: [{acct: 'exp-phone', dr: 1200, cr: 0}, {acct: 'exp-other', dr: 0, cr: 1200}]});
  }
  b.txns = tx;
  // reconciled & closed months
  const clearTo = (bank, to) => tx.forEach(t => { if (t.date <= to && postings(t).some(p => p.a === bank)) (t.clr ||= {})[bank] = true; });
  S = b;  // engine helpers read S
  clearTo('bank-sam', '2026-11-30'); clearTo('bank-hnb', '2026-11-30'); clearTo('bank-com', '2026-10-31');
  b.recon = {'bank-sam': {through: '2026-11-30'}, 'bank-hnb': {through: '2026-11-30'}, 'bank-com': {through: '2026-10-31'}};
  // Commercial: November items reconciled except the last five
  tx.filter(t => t.date >= '2026-11-01' && t.date <= '2026-11-30' && postings(t).some(p => p.a === 'bank-com')).slice(0, -5).forEach(t => (t.clr ||= {})['bank-com'] = true);
  b.recon['bank-com'].through = '2026-11-30';
  Array.from({length: 11}, (_, i) => `2026-${p2(i + 1)}`).forEach(m => {
    b.closed.push(m); b.reviewed[m] = true;
    b.counts.push({id: uid(), date: monthEnd(m), counted: balance('cash', monthEnd(m)), book: balance('cash', monthEnd(m))});
  });
  // budgets 2026 and 2027
  const plan = {'inc-salary': 185000, 'inc-interest': 1500, 'exp-home': 25000, 'exp-food': 24000, 'exp-util': 16000, 'exp-transport': 12000,
    'exp-edu': 8000, 'exp-phone': 5000, 'exp-health': 4000, 'exp-other': 15000};
  for (const y of ['2026', '2027']) {
    b.budgets[y] = {};
    for (const [id, v] of Object.entries(plan)) b.budgets[y][id] = Array(12).fill(y === '2027' && id === 'inc-interest' ? 2000 : v);
    b.budgets[y]['exp-food'][3] = 32000; b.budgets[y]['exp-food'][11] = 30000;
    b.budgets[y]['exp-other'][3] = 20000; b.budgets[y]['exp-other'][11] = 26000;
    b.budgets[y]['exp-edu'][0] = 15000;
  }
  return b;
}

/* ---------- icons ---------- */
const ic = {
  dash: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  income: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v3h16v-3"/>',
  expenses: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  transfers: '<path d="M4 8h14l-4-4M20 16H6l4 4"/>',
  journal: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/>',
  cash: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>',
  banks: '<path d="M3 10l9-6 9 6"/><path d="M5 10v8M10 10v8M14 10v8M19 10v8M3 20h18"/>',
  budget: '<path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/>',
  reports: '<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4"/><path d="M9 13h6M9 17h4"/>',
  masters: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  more: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  install: '<path d="M12 3v12m0 0 5-5m-5 5-5-5M4 19h16"/>',
};
const svg = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ic[k]}</svg>`;
const NAV = [
  ['dashboard', 'Dashboard', 'dash'],
  ['TRANSACTIONS'], ['income', 'Income', 'income'], ['expenses', 'Expenses', 'expenses'], ['transfers', 'Transfers', 'transfers'], ['journal', 'Journal Entries', 'journal'],
  ['ACCOUNTS'], ['cash', 'Cash in Hand', 'cash'], ['banks', 'Bank Accounts', 'banks'],
  ['PLANNING & REPORTS'], ['budget', 'Budget', 'budget'], ['reports', 'Reports', 'reports'],
  ['SETUP'], ['masters', 'Masters', 'masters'], ['settings', 'Settings', 'settings'],
];

/* ---------- toast / modal ---------- */
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2600); }
function openModal(html, {wide, sticky} = {}) {   // sticky: only its own buttons close it
  $('#modal-root').innerHTML = `<div class="modal-bg" ${sticky ? "data-sticky" : "data-close-bg"}><div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">${html}</div></div>`;
  const f = $('#modal-root [autofocus]') || $('#modal-root input, #modal-root select'); if (f) setTimeout(() => f.focus(), 30);
}
function closeModal() { $('#modal-root').innerHTML = ''; window.Cloud?.flush(); }
function confirmBox(title, msg, okLabel, onOk, danger = true) {
  openModal(`<div class="mh"><h3>${esc(title)}</h3><button class="x" data-close>×</button></div>
    <div class="mb"><p style="margin:0;line-height:1.5">${msg}</p></div>
    <div class="mf"><div class="r"><button class="btn" data-close>Cancel</button><button class="btn ${danger ? 'danger' : 'pri'}" id="cfm-ok">${esc(okLabel)}</button></div></div>`);
  $('#cfm-ok').onclick = () => { closeModal(); onOk(); };
}
document.addEventListener('click', e => {
  if (e.target.matches('[data-close-bg]') || e.target.closest('[data-close]')) closeModal();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#modal-root').innerHTML && !$('#modal-root [data-sticky]')) closeModal(); });

function download(name, text, type = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], {type}));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ---------- shell & routing ---------- */
function go(view, extra = {}) { Object.assign(ui, {view, sideOpen: false}, extra); location.hash = view; render(); window.scrollTo(0, 0); }
window.addEventListener('hashchange', () => { const v = location.hash.slice(1); if (v && v !== ui.view && VIEWS[v]) { ui.view = v; render(); } });

function render() {
  document.body.className = S?.settings?.theme === 'light' ? 'th-light' : 'th-dark';
  if (!S) { $('#app').innerHTML = welcomeView(); bindWelcome(); return; }
  const v = VIEWS[ui.view] ? ui.view : 'dashboard';
  $('#app').innerHTML = `<div class="shell">
    ${ui.sideOpen ? '<div class="scrim" data-act="side-close"></div>' : ''}
    <nav class="side ${ui.sideOpen ? 'open' : ''}" aria-label="Main">
      <div class="brand"><div class="logo">${logoSvg(44)}</div><div><b>${esc(S.name)}</b><span>Management System</span></div></div>
      ${NAV.map(n => n.length === 1 ? `<span class="sec">${esc(n[0])}</span>` :
        `<a class="nav ${v === n[0] ? 'on' : ''}" data-go="${n[0]}" ${v === n[0] ? 'aria-current="page"' : ''}>${svg(n[2])}${n[1]}</a>`).join('')}
      <div class="foot">
        ${window.installPrompt ? `<button class="btn inst" data-act="install">${svg('install')}Install app</button>` : ''}
        <div class="seg2" role="group" aria-label="Theme">
          <button class="${S.settings.theme !== 'light' ? 'on' : ''}" data-act="theme" data-v="dark">Dark</button>
          <button class="${S.settings.theme === 'light' ? 'on' : ''}" data-act="theme" data-v="light">Light</button>
        </div>
        <div class="sync" id="sync-status" aria-live="polite"></div>
      </div>
    </nav>
    <div style="flex:1;min-width:0;display:flex;flex-direction:column">
      <div class="mtop"><button class="x" data-act="side-open" aria-label="Menu">☰</button>${logoSvg(28)}<b>${esc(S.name)}</b>${window.installPrompt ? '<button class="btn sm pri inst-m" data-act="install">Install</button>' : ''}</div>
      <main id="main">${VIEWS[v]()}</main>
    </div>
    <button class="fab" data-act="new" aria-label="New entry">+</button>
    <nav class="bottom" aria-label="Quick">
      ${[['dashboard', 'Home', 'dash'], ['cash', 'Cash', 'cash'], ['banks', 'Banks', 'banks'], ['budget', 'Budget', 'budget']].map(([k, l, i]) =>
        `<button class="${v === k ? 'on' : ''}" data-go="${k}">${svg(i)}${l}</button>`).join('')}
      <button data-act="side-open">${svg('more')}More</button>
    </nav>
  </div>`;
  AFTER[v]?.();
  window.Cloud?.renderStatus();
}
function logoSvg(s) {   // the app icon itself; the simplified drawing reads better below 32 px
  return `<img src="${s < 32 ? 'icon-small.svg' : 'icon.svg'}" width="${s}" height="${s}" alt="" style="display:block">`;
}

/* global click delegation */
document.addEventListener('click', e => {
  const g = e.target.closest('[data-go]'); if (g) { e.preventDefault(); go(g.dataset.go); return; }
  const a = e.target.closest('[data-act]'); if (!a || !S) return;
  const act = a.dataset.act, d = a.dataset;
  const A = ACTIONS[act]; if (A) { e.preventDefault(); A(d, a, e); }
});
const ACTIONS = {
  'side-open': () => { ui.sideOpen = true; render(); },
  'side-close': () => { ui.sideOpen = false; render(); },
  theme: d => { S.settings.theme = d.v; save(); render(); },
  new: () => entryModal({kind: ui.view === 'income' ? 'income' : ui.view === 'transfers' ? 'transfer' : 'expense'}),
  'new-kind': d => d.kind === 'journal' ? journalModal() : entryModal({kind: d.kind}),
  edit: d => { const t = S.txns.find(x => x.id === d.id); if (t) t.kind === 'journal' ? journalModal(t) : entryModal(t); },
  month: (d, el) => {},
};
document.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.set) {          // generic ui state setter
    ui[el.dataset.set] = el.type === 'number' ? +el.value : el.value; render();
  }
});
document.addEventListener('input', e => {
  const el = e.target;
  if (el.dataset.search !== undefined) {
    ui.search = el.value; const pos = el.selectionStart; render();
    const n = $('[data-search]'); if (n) { n.focus(); n.setSelectionRange(pos, pos); }
  }
});
