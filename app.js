/* Cashbook — personal cash & finance manager (Option D)
   Data lives in this browser (localStorage) and, with cloud sync on, in your private cloud account.
   Every entry is stored as double-entry postings so balances, P&L,
   trial balance and net worth always agree. */
'use strict';

const KEY = 'cashbook-v1' + (window.CASHBOOK_PROFILE || '');   // profile suffix is only used by tests
const APP_VERSION = '1.1.0';
const ONLINE_URL = 'https://ujithskbj-source.github.io/cashbook/';
const LOCAL_FILE = location.protocol === 'file:';   // opened by double-clicking index.html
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
let saveFailed = false;
function save() {
  S.updated = Date.now(); usedCache = null;
  try { localStorage.setItem(KEY, JSON.stringify(S)); saveFailed = false; }
  catch (e) {   // storage full or blocked: say so loudly, the cloud copy and backups still get the change
    if (!saveFailed) { saveFailed = true; setTimeout(() => toast('This device could not save — storage is full. Download a backup in Settings.'), 50); }
  }
  window.Cloud?.changed(); window.Backup?.changed();
}

/* ---------- books as small records ("items") ----------
   One record per entry, account, cash count, budget year and bank reconciliation, plus one for the
   general settings. Cloud sync uploads only the records that changed; Undo and merging use them too. */
function bookItems(b) {
  const m = {};
  m.meta = JSON.stringify({name: b.name, created: b.created, currency: b.settings.currency, closed: b.closed, reviewed: b.reviewed});
  b.accounts.forEach((a, i) => { const {o, ...rest} = a; m['ac_' + a.id] = JSON.stringify({...rest, o: i}); });   // o: its place in the list
  b.txns.forEach(t => { m['tx_' + t.id] = JSON.stringify(t); });
  b.counts.forEach(c => { m['cn_' + c.id] = JSON.stringify(c); });
  for (const y in b.budgets) m['bu_' + y] = JSON.stringify(b.budgets[y]);
  for (const k in b.recon) m['rc_' + k] = JSON.stringify(b.recon[k]);
  return m;
}
function upsertById(arr, id, v) { const i = arr.findIndex(x => x.id === id); if (v == null) { if (i >= 0) arr.splice(i, 1); } else if (i >= 0) arr[i] = v; else arr.push(v); }
/** put one record into a book; str null removes it */
function applyBookItem(b, key, str) {
  const cut = key.indexOf('_'), p = cut < 0 ? key : key.slice(0, cut), id = key.slice(cut + 1), v = str == null ? null : JSON.parse(str);
  if (p === 'meta') { if (v) { b.name = v.name; b.created = v.created; b.settings.currency = v.currency || 'LKR'; b.closed = v.closed || []; b.reviewed = v.reviewed || {}; } }
  else if (p === 'ac') {   // keep the list order: the others stay where they are, this one goes to its place o
    const pos = new Map(b.accounts.map((a, i) => [a.id, i]));
    if (v) { pos.set(id, (v.o ?? 1e9) - 0.5); delete v.o; }   // just before whatever is at that place now
    upsertById(b.accounts, id, v);
    b.accounts.sort((x, y) => (pos.get(x.id) ?? 1e9) - (pos.get(y.id) ?? 1e9));
  }
  else if (p === 'tx') upsertById(b.txns, id, v);
  else if (p === 'cn') upsertById(b.counts, id, v);
  else if (p === 'bu') { if (v) b.budgets[id] = v; else delete b.budgets[id]; }
  else if (p === 'rc') { if (v) b.recon[id] = v; else delete b.recon[id]; }
  if (b === S) usedCache = null;
}
/** add to book b everything src has that b doesn't (b's own copy wins where both have a record); returns entries added */
function mergeBooks(b, src) {
  const have = bookItems(b), add = bookItems(src); let n = 0;
  for (const k in add) {
    if (k === 'meta') { const v = JSON.parse(add[k]); b.closed = [...new Set([...b.closed, ...(v.closed || [])])].sort(); b.reviewed = {...(v.reviewed || {}), ...b.reviewed}; continue; }
    if (k.startsWith('bu_')) { const y = k.slice(3), v = JSON.parse(add[k]); b.budgets[y] ||= {}; for (const id in v) b.budgets[y][id] ||= v[id]; continue; }
    if (!(k in have)) { applyBookItem(b, k, add[k]); if (k.startsWith('tx_')) n++; }
  }
  return n;
}
/** run a change (usually a delete), save it, and offer Undo for the next few seconds */
function undoable(msg, change) {
  const before = bookItems(S);
  change(); save();
  const after = bookItems(S), keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(k => before[k] !== after[k]);
  render();
  toast(msg, () => { keys.forEach(k => applyBookItem(S, k, before[k] ?? null)); save(); render(); toast('Restored'); });
}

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
/** "Main › Sub" name of an account */
function fullName(a) { const parts = []; for (let x = a, n = 0; x && n < 8; x = x.parent ? acct(x.parent) : null, n++) parts.unshift(x.name); return parts.join(' › '); }
const aName = id => { const a = acct(id); return a ? fullName(a) : '(deleted)'; };
const accts = (...types) => S.accounts.filter(a => types.includes(a.type) && !a.archived);
const allAccts = (...types) => S.accounts.filter(a => types.includes(a.type));   // hidden ones too: for totals and reports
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

/* ---------- main accounts and sub accounts ----------
   Any account or category can sit under a main account of the same type (a.parent).
   Balances stay per account; a main account's figure in lists and reports is its own plus its sub accounts'. */
let usedCache = null;
/** ids of every account that has at least one entry (rebuilt after each save and render) */
const usedSet = () => usedCache ||= new Set(S.txns.flatMap(t => postings(t).map(p => p.a)));
const kids = (id, list = S.accounts) => list.filter(a => a.parent === id && a.id !== id);
const hasKids = id => S.accounts.some(a => a.parent === id && a.id !== id);
function subtree(id, list = S.accounts) {   // the account and every sub account below it
  const out = [id];
  for (let i = 0; i < out.length; i++) kids(out[i], list).forEach(c => { if (!out.includes(c.id)) out.push(c.id); });
  return out;
}
const hasOwn = a => usedSet().has(a.id) || !!+a.opening;
/** accounts you post to: all of them except a main account whose entries all sit in its sub accounts */
const ledgerAccts = (...types) => accts(...types).filter(a => !hasKids(a.id) || hasOwn(a));
const moneyAccts = () => ledgerAccts('cash', 'bank', 'liability');
const sumIds = (ids, fn) => r2(ids.reduce((s, id) => s + fn(id), 0));
/** accounts in tree order, each main account followed by its sub accounts: [{a, depth, ids, par, gen}].
    par: has sub accounts, so its figure is the total over ids. gen: the main account's own entries,
    shown as "(general)" under it. weight(id) sorts each level, biggest first. */
function treeLines(list, {general = hasOwn, weight} = {}) {
  const inList = new Set(list.map(a => a.id)), seen = new Set(), out = [];
  const order = arr => weight ? arr.map(a => [a, sumIds(subtree(a.id, list), weight)]).sort((x, y) => y[1] - x[1]).map(x => x[0]) : arr;
  const walk = (a, depth) => {
    if (seen.has(a.id)) return; seen.add(a.id);
    const ch = kids(a.id, list).filter(c => !seen.has(c.id));
    if (!ch.length) { out.push({a, depth, ids: [a.id]}); return; }
    out.push({a, depth, ids: subtree(a.id, list), par: true});
    if (general(a)) out.push({a, depth: depth + 1, ids: [a.id], gen: true});
    order(ch).forEach(c => walk(c, depth + 1));
  };
  order(list.filter(a => !a.parent || !inList.has(a.parent))).forEach(a => walk(a, 0));
  list.forEach(a => walk(a, 0));   // a broken parent link shows the account as a main account rather than hiding it
  return out;
}
const lineName = L => L.gen ? `${L.a.name} (general)` : L.a.name;
const topLines = lines => lines.filter(L => !L.depth);
/** <option>s in tree order; a main account with sub accounts is a heading, pick one of its sub accounts */
function acctOptions(list, sel) {
  return treeLines(list, {general: a => a.id === sel || hasOwn(a)}).map(L =>
    `<option value="${L.a.id}" ${L.par ? 'disabled' : L.a.id === sel ? 'selected' : ''}>${'\u2003'.repeat(L.depth)}${esc(lineName(L))}</option>`).join('');
}

/* ---------- sample data (Jan–Dec 2026, matches the design) ---------- */
function sampleBook() {
  const b = blankBook('Personal Finance');
  b.accounts[0].opening = 12000;
  b.accounts.push(
    {id: 'bank-com', name: 'Commercial Bank', type: 'bank', opening: 95000},
    {id: 'bank-sam', name: 'Sampath Bank', type: 'bank', opening: 120000},
    {id: 'bank-hnb', name: 'HNB', type: 'bank', opening: 110000},
    {id: 'exp-util-power', name: 'Electricity', type: 'expense', opening: 0, parent: 'exp-util'},
    {id: 'exp-util-water', name: 'Water', type: 'expense', opening: 0, parent: 'exp-util'});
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
    add(d(8), {kind: 'expense', amount: R(9800, 11200), cat: 'exp-util-power', from: 'bank-com', payee: 'CEB electricity'});
    add(d(9), {kind: 'expense', amount: R(3400, 4400), cat: 'exp-util-water', from: 'bank-com', payee: 'Water board'});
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
  const plan = {'inc-salary': 185000, 'inc-interest': 1500, 'exp-home': 25000, 'exp-food': 24000, 'exp-util-power': 11500, 'exp-util-water': 4500, 'exp-transport': 12000,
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
  lock: '<rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  finger: '<path d="M12 11v4.5c0 2.2-.6 4.2-1.7 5.8"/><path d="M8.6 7.6A4 4 0 0 1 16 10v3.5c0 2.6-.5 5-1.4 7"/><path d="M5.6 15.5c.3-1 .4-2.1.4-3.5V10a6 6 0 0 1 10.9-3.5"/><path d="M19.3 9.2c.4.9.7 1.8.7 2.8v1.5c0 1.7-.2 3.3-.6 4.8"/><path d="M4.3 8a8 8 0 0 1 3-3.8"/>',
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
/** a short message at the bottom; with undo, it carries an Undo button for 9 seconds */
function toast(msg, undo) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button">Undo</button>' : ''}`;
  if (undo) t.querySelector('button').onclick = () => { t.classList.remove('on', 'act'); clearTimeout(toastT); undo(); };
  t.classList.toggle('act', !!undo); t.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on', 'act'), undo ? 9000 : 2600);
}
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
  usedCache = null;
  if (LOCAL_FILE) { $('#app').innerHTML = movedView(); return; }
  if (window.AppLock?.blocking()) { if (!AppLock.shown()) $('#app').innerHTML = ''; return; }   // nothing shows until you log in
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
        <div class="sync" id="backup-status"></div>
        ${window.AppLock?.canLock() ? `<button class="btn lockb" data-act="lock-now">${svg('lock')}Lock</button>` : ''}
      </div>
    </nav>
    <div style="flex:1;min-width:0;display:flex;flex-direction:column">
      <div class="mtop"><button class="x" data-act="side-open" aria-label="Menu">☰</button>${logoSvg(28)}<b>${esc(S.name)}</b>
        <span class="msync" id="sync-m" data-go="settings"></span>${window.installPrompt ? '<button class="btn sm pri inst-m" data-act="install">Install</button>' : ''}</div>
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
  window.Backup?.renderStatus();
}
/* index.html opened straight from the PC's folder: its data can't sync, so point to the online app */
function movedView() {
  const has = !!S && (S.txns.length > 0 || S.accounts.some(a => a.type === 'bank'));
  return `<div class="welcome">
    <div style="display:flex;align-items:center;gap:12px">${logoSvg(48)}<h1>Cashbook has moved online</h1></div>
    <p class="muted" style="margin:0;font-size:15px;line-height:1.6">Your PC and phone now share the same books through the online app, with a login and automatic backups. This copy, opened from the folder, can't sync, so it is no longer used.</p>
    <section class="card">
      ${has ? `<h2>1. Take your data from this copy</h2>
        <p class="muted" style="margin:0;font-size:13px">This copy has ${S.txns.length} entries. Save them to a file, then add them to the online app.</p>
        <button class="btn" id="mv-dl" style="align-self:flex-start">Download my data</button>
        <h2>2. Open Cashbook online and add the file</h2>
        <p class="muted" style="margin:0;font-size:13px">In the online app: <b>Settings › Restore from backup</b>, pick the file, then choose <b>Add to my books</b>.</p>` : '<h2>Open Cashbook online</h2>'}
      <a class="btn pri" href="${ONLINE_URL}" style="align-self:flex-start;text-decoration:none">Open Cashbook</a>
    </section>
  </div>`;
}
document.addEventListener('click', e => {
  if (e.target.id === 'mv-dl') { download(`cashbook-backup-${today()}.json`, JSON.stringify(S, null, 1), 'application/json'); toast('Saved to your Downloads folder'); }
});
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
