/* Cashbook — reports (preview, print/PDF, Excel CSV) */
'use strict';

const REPORTS = [
  ['FINANCIAL STATEMENTS'], ['pl', 'Profit & Loss'], ['bs', 'Balance Sheet (net worth)'], ['tb', 'Trial Balance'],
  ['CASH & BANK'], ['cashbook', 'Cash in Hand (cash book)'], ['banktx', 'Bank Transactions'], ['brs', 'Bank Reconciliation Statement'],
  ['INCOME & EXPENSES'], ['income', 'Income Report'], ['expcat', 'Expenses by Category'], ['mom', 'Month-by-Month Comparison'], ['bva', 'Budget vs Actual (variance)'],
];
/* A report = {title, sub, tables:[{head:[], rows:[{c:[], cls}]}], note}. Numbers in c are formatted; strings shown as-is. */
const R = (c, cls = '', ind = 0) => ({c, cls, ind});
const grp = label => R([label], 'grp');
/** report rows for a list of accounts in tree order: main accounts carry the total of their sub accounts.
    vals(id) gives one account's own n figures; returns {rows, tot} with tot summed over the main accounts only */
function treeRows(list, vals, n, {weight} = {}) {
  const lines = treeLines(list, {general: a => vals(a.id).some(Boolean), weight}), rows = [], tot = Array(n).fill(0);
  for (const L of lines) {
    const v = L.ids.map(vals).reduce((s, x) => s.map((y, i) => r2(y + x[i])));
    if (!L.depth) v.forEach((x, i) => { tot[i] = r2(tot[i] + x); });
    if (v.some(Boolean)) rows.push(R([lineName(L), ...v], L.par ? 'par' : '', L.depth));
  }
  return {rows, tot};
}

function cmpPeriod(p) { return ui.rCompare === 'prev' ? prevPeriod(p) : ui.rCompare === 'ly' ? (p.length === 4 ? String(+p - 1) : `${+p.slice(0, 4) - 1}${p.slice(4)}`) : null; }
function capTo(p) { const [, t] = periodRange(p); return t > today() ? today() : t; }

const BUILD = {
  pl(p) {
    const c = cmpPeriod(p), [f, t] = periodRange(p), [cf, ct] = c ? periodRange(c) : [];
    const cols = ['', periodLabel(p, false), ...(c ? [periodLabel(c, false)] : [])];
    const sec = (type, label) => {
      const T = treeRows(allAccts(type), id => [movement(id, f, t), ...(c ? [movement(id, cf, ct)] : [])], c ? 2 : 1);
      return {rows: [R([label, ...cols.slice(1)], 'grp'), ...T.rows, R([`Total ${label.toLowerCase()}`, ...T.tot], 'sub')], tot: [T.tot[0], T.tot[1] || 0]};
    };
    const I = sec('income', 'INCOME'), E = sec('expense', 'EXPENSES');
    return {title: 'Profit & Loss Statement', sub: `${periodLabel(p)}${t > today() ? ` (to ${dShort(today())})` : ''}${c ? ` compared with ${periodLabel(c)}` : ''}`,
      tables: [{head: null, rows: [...I.rows, ...E.rows, R([I.tot[0] - E.tot[0] < 0 ? 'Net deficit' : 'Net surplus', r2(I.tot[0] - E.tot[0]), ...(c ? [r2(I.tot[1] - E.tot[1])] : [])], 'tot')]}]};
  },
  bs(p) {
    const at = capTo(p), c = cmpPeriod(p), cat = c ? capTo(c) : null;
    const cols = [`As at ${dShort(at)}`, ...(c ? [`As at ${dLabel(cat)}`] : [])];
    const sec = (types, label) => { const T = treeRows(allAccts(...types), id => [balance(id, at), ...(c ? [balance(id, cat)] : [])], c ? 2 : 1);
      return {rows: [R([label, ...cols], 'grp'), ...T.rows, R([`Total ${label.toLowerCase()}`, ...T.tot], 'sub')], a: T.tot[0], b: T.tot[1] || 0}; };
    const A = sec(['cash', 'bank', 'asset'], 'ASSETS'), L = sec(['liability'], 'LIABILITIES');
    const openNW = r2(S.accounts.filter(x => TYPES[x.type].bs && x.type !== 'equity').reduce((s, x) => s + (TYPES[x.type].dr ? 1 : -1) * (+x.opening || 0), 0));
    const eqMove = d => r2(S.accounts.filter(x => x.type === 'equity').reduce((s, x) => s + movement(x.id, null, d), 0));
    const surplus = d => r2(sumMove(allAccts('income'), null, d) - sumMove(allAccts('expense'), null, d));
    return {title: 'Balance Sheet (net worth)', sub: `As at ${dLabel(at)}`, tables: [{head: null, rows: [
      ...A.rows, ...L.rows,
      R(['NET WORTH', ...cols], 'grp'),
      R(['Opening net worth', r2(openNW + eqMove(at)), ...(c ? [r2(openNW + eqMove(cat))] : [])]),
      R(['Surplus since you started', surplus(at), ...(c ? [surplus(cat)] : [])]),
      R(['Net worth (assets − liabilities)', r2(A.a - L.a), ...(c ? [r2(A.b - L.b)] : [])], 'tot')]}]};
  },
  tb(p) {
    const at = capTo(p); let D = 0, C = 0;
    const rows = Object.keys(TYPES).flatMap(ty => S.accounts.filter(a => a.type === ty).map(a => {
      let raw = (TYPES[ty].bs ? (TYPES[ty].dr ? 1 : -1) * (+a.opening || 0) : 0) + movement(a.id, null, at) * (TYPES[ty].dr ? 1 : -1);  // debit-positive
      if (a.id === 'eq-open') raw -= S.accounts.filter(x => TYPES[x.type].bs && x.type !== 'equity').reduce((s, x) => s + (TYPES[x.type].dr ? 1 : -1) * (+x.opening || 0), 0);
      raw = r2(raw); if (!raw) return null;
      if (raw > 0) D += raw; else C -= raw;
      return R([aName(a.id), TYPES[ty].label, raw > 0 ? raw : '', raw < 0 ? -raw : '']);
    }).filter(Boolean));
    return {title: 'Trial Balance', sub: `As at ${dLabel(at)}`, tables: [{head: ['Account', 'Type', 'Debit', 'Credit'], rows: [...rows, R(['Total', '', r2(D), r2(C)], 'tot')]}],
      note: r2(D) === r2(C) ? 'Debits equal credits ✓' : 'Debits and credits do not agree — check opening balances.'};
  },
  cashbook(p) {
    const [f, t] = periodRange(p);
    return {title: 'Cash Book', sub: periodLabel(p), tables: ledgerAccts('cash').map(c => { const L = ledger(c.id, f, t);
      return {caption: aName(c.id), head: ['Date', 'Description', 'Category / account', 'In', 'Out', 'Balance'], rows: [
        R([dLabel(f), 'Balance brought forward', '', '', '', L.open], 'sub'),
        ...L.rows.map(r => R([dLabel(r.t.date), txDesc(r.t), counterpart(r.t, c.id), r.v > 0 ? r.v : '', r.v < 0 ? -r.v : '', r.bal])),
        R(['', 'Balance carried forward', '', r2(L.rows.filter(r => r.v > 0).reduce((s, r) => s + r.v, 0)), r2(L.rows.filter(r => r.v < 0).reduce((s, r) => s - r.v, 0)), L.close], 'tot')]}; })};
  },
  banktx(p) {
    const [f, t] = periodRange(p);
    return {title: 'Bank Transactions', sub: periodLabel(p), tables: ledgerAccts('bank').map(b => { const L = ledger(b.id, f, t);
      return {caption: aName(b.id), head: ['Date', 'Description', 'Category / account', 'Deposits', 'Withdrawals', 'Balance', 'Cleared'], rows: [
        R([dLabel(f), 'Opening balance', '', '', '', L.open, ''], 'sub'),
        ...L.rows.map(r => R([dLabel(r.t.date), txDesc(r.t), counterpart(r.t, b.id), r.v > 0 ? r.v : '', r.v < 0 ? -r.v : '', r.bal, r.t.clr?.[b.id] ? '✓' : ''])),
        R(['', 'Closing balance', '', '', '', L.close, ''], 'tot')]}; })};
  },
  brs(p) {
    const at = capTo(p);
    return {title: 'Bank Reconciliation Statement', sub: `As at ${dLabel(at)}`, tables: ledgerAccts('bank').map(b => {
      const book = balance(b.id, at);
      const un = sortedTx(S.txns.filter(t => t.date <= at && !t.clr?.[b.id])).map(t => ({t, v: r2(postings(t).filter(x => x.a === b.id).reduce((s, x) => s + x.v, 0))})).filter(x => x.v);
      const dep = un.filter(x => x.v > 0), pay = un.filter(x => x.v < 0);
      const sd = r2(dep.reduce((s, x) => s + x.v, 0)), sp = r2(pay.reduce((s, x) => s - x.v, 0));
      return {caption: `${aName(b.id)}${S.recon[b.id]?.through ? ` · last reconciled to ${dLabel(S.recon[b.id].through)}` : ''}`, head: ['', 'Date', 'Amount'], rows: [
        R(['Balance as per your books', '', book], 'sub'),
        R(['Less: deposits not yet on the statement'], 'grp'), ...dep.map(x => R([txDesc(x.t), dLabel(x.t.date), x.v])), R(['', '', -sd]),
        R(['Add: payments not yet on the statement'], 'grp'), ...pay.map(x => R([txDesc(x.t), dLabel(x.t.date), -x.v])), R(['', '', sp]),
        R(['Balance as per bank statement', '', r2(book - sd + sp)], 'tot')]}; })};
  },
  income(p) {
    const [f, t] = periodRange(p);
    const list = sortedTx(S.txns.filter(x => x.kind === 'income' && x.date >= f && x.date <= t));
    const by = {}; list.forEach(x => by[x.cat] = (by[x.cat] || 0) + x.amount);
    const tot = r2(list.reduce((s, x) => s + x.amount, 0));
    return {title: 'Income Report', sub: periodLabel(p), tables: [
      {caption: 'By category', head: ['Category', 'Amount', 'Share'], rows: [...Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, v]) => R([aName(k), v, tot ? (v / tot * 100).toFixed(1) + '%' : ''])), R(['Total income', tot, '100%'], 'tot')]},
      {caption: 'Details', head: ['Date', 'Received from', 'Category', 'Into', 'Amount'], rows: [...list.map(x => R([dLabel(x.date), txDesc(x), aName(x.cat), aName(x.to), x.amount])), R(['', '', '', 'Total', tot], 'tot')]}]};
  },
  expcat(p) {
    const c = cmpPeriod(p), [f, t] = periodRange(p), [cf, ct] = c ? periodRange(c) : [];
    const T = treeRows(allAccts('expense'), id => [movement(id, f, t), ...(c ? [movement(id, cf, ct)] : [])], c ? 2 : 1, {weight: id => movement(id, f, t)});
    const tot = T.tot[0], totw = T.tot[1] || 0;
    return {title: 'Expenses by Category', sub: `${periodLabel(p)}${c ? ` compared with ${periodLabel(c)}` : ''}`, tables: [{head: ['Category', periodLabel(p, false), 'Share', ...(c ? [periodLabel(c, false), 'Change'] : [])],
      rows: [...T.rows.map(r => { const [name, v, w] = r.c; return R([name, v, tot ? (v / tot * 100).toFixed(1) + '%' : '', ...(c ? [w, r2(v - w)] : [])], r.cls, r.ind); }), R(['Total expenses', tot, '100%', ...(c ? [totw, r2(tot - totw)] : [])], 'tot')]}]};
  },
  mom(p) {
    const y = p.slice(0, 4), ms = Array.from({length: 12}, (_, i) => `${y}-${p2(i + 1)}`);
    const yearSum = v => r2(v.reduce((s, x) => s + x, 0));
    const sec = (type, label) => { const T = treeRows(allAccts(type), id => ms.map(m => movement(id, ...periodRange(m))), 12);
      return [T.rows.map(r => R([...r.c, yearSum(r.c.slice(1))], r.cls, r.ind)), R([label, ...T.tot, yearSum(T.tot)], 'sub')]; };
    const [ri, ti] = sec('income', 'Total income'), [re, te] = sec('expense', 'Total expenses');
    return {title: 'Month-by-Month Comparison', sub: `Year ${y}`, wide: true, tables: [{head: ['', ...MONTHS, 'Year'], rows: [
      grp('INCOME'), ...ri, ti, grp('EXPENSES'), ...re, te,
      R(['Net surplus', ...ti.c.slice(1).map((v, i) => r2(v - te.c[i + 1]))], 'tot')]}]};
  },
  bva(p) {
    const m = p.length === 4 ? (p === today().slice(0, 4) ? thisMonth() : `${p}-12`) : p, mode = p.length === 4 ? 'ytd' : 'month';
    const D = varianceData(mode, m);
    const rows = (list, isInc) => list.map(r => { const x = varRow(r, isInc); return R([r.name, r.b, r.act, x.v ? Math.abs(x.v) : 0, x.tag, x.pct == null ? '' : x.pct.toFixed(1) + '%'], r.par ? 'par' : '', r.depth); });
    const tot = (list, label, isInc) => { const top = topRows(list), T = {b: r2(top.reduce((s, r) => s + r.b, 0)), act: r2(top.reduce((s, r) => s + r.act, 0))}, x = varRow(T, isInc); return [R([label, T.b, T.act, Math.abs(x.v), x.tag, x.pct == null ? '' : x.pct.toFixed(1) + '%'], 'sub'), T]; };
    const [ri, TI] = tot(D.inc, 'Total income', true), [re, TE] = tot(D.exp, 'Total expenses', false);
    const nb = r2(TI.b - TE.b), na = r2(TI.act - TE.act);
    return {title: 'Budget vs Actual', sub: mode === 'ytd' ? `${MONTHS[+D.fromM.slice(5) - 1]}–${MONTHS[+D.toM.slice(5) - 1]} ${m.slice(0, 4)}` : mLabel(m, true),
      tables: [{head: ['', 'Budget', 'Actual', 'Variance', 'A/F', 'Var %'], rows: [grp('INCOME'), ...rows(D.inc, true), ri, grp('EXPENSES'), ...rows(D.exp, false), re,
        R(['Net surplus', nb, na, Math.abs(r2(na - nb)), na < nb ? 'A' : na > nb ? 'F' : '', nb ? (Math.abs(na - nb) / Math.abs(nb) * 100).toFixed(1) + '%' : ''], 'tot')]}],
      note: 'A = adverse, worse than budget · F = favourable, better than budget · Var % = variance ÷ budget'};
  },
};

function renderReportHTML(rep) {
  const cell = (r, v, i) => typeof v === 'number' ? `<td class="n">${fmtP(v)}</td>` : `<td style="${i ? '' : 'font-weight:inherit;'}${!i && r.ind ? `padding-left:${10 + r.ind * 16}px` : ''}">${esc(v)}</td>`;
  return rep.tables.map(tb => `${tb.caption ? `<h4 style="margin:18px 0 6px;font-size:14px">${esc(tb.caption)}</h4>` : ''}<div class="tw"><table class="t">
    ${tb.head ? `<thead><tr>${tb.head.map((h, i) => `<th class="${i && i >= tb.head.length - 4 ? 'n' : ''}">${esc(h)}</th>`).join('')}</tr></thead>` : ''}
    <tbody>${tb.rows.map(r => r.cls === 'grp' ? `<tr class="grp">${r.c.map((v, i) => `<td class="${i ? 'n' : ''}">${esc(v)}</td>`).join('')}</tr>`
      : `<tr class="${r.cls}">${r.c.map((v, i) => cell(r, v, i)).join('')}</tr>`).join('')}</tbody></table></div>`).join('');
}
function reportCSV(rep) {
  const rows = [[S.name], [rep.title], [rep.sub], []];
  rep.tables.forEach(tb => { if (tb.caption) rows.push([tb.caption]); if (tb.head) rows.push(tb.head); tb.rows.forEach(r => rows.push(r.c.map((v, i) => typeof v === 'number' ? r2(v) : !i && r.ind ? '    '.repeat(r.ind) + v : v))); rows.push([]); });
  if (rep.note) rows.push([rep.note]);
  return '\ufeff' + toCSV(rows);
}

function reportsView() {
  const key = ui.report, p = ui.rPeriod, rep = BUILD[key](p);
  const ms = monthsWithData(), ys = [...new Set(ms.map(m => m.slice(0, 4)))];
  const noCompare = ['tb', 'cashbook', 'banktx', 'brs', 'income', 'mom', 'bva'].includes(key);
  const now = new Date();
  return head('Reports', 'Pick a report, check it on screen, then print, save as PDF or download for Excel',
    `<select class="sel" data-set="rPeriod" aria-label="Period">${ms.map(m => `<option value="${m}" ${m === p ? 'selected' : ''}>Period: ${mLabel(m, true)}</option>`).join('')}${ys.map(y => `<option value="${y}" ${y === p ? 'selected' : ''}>Period: Year ${y}</option>`).join('')}</select>
     ${noCompare ? '' : `<select class="sel" data-set="rCompare" aria-label="Compare"><option value="prev" ${ui.rCompare === 'prev' ? 'selected' : ''}>Compare: ${periodLabel(prevPeriod(p))}</option><option value="ly" ${ui.rCompare === 'ly' ? 'selected' : ''}>Compare: same period last year</option><option value="none" ${ui.rCompare === 'none' ? 'selected' : ''}>No comparison</option></select>`}`) +
  `<div class="rep">
    <nav class="card rlist" aria-label="Reports">${REPORTS.map(r => r.length === 1 ? `<div class="sec">${esc(r[0])}</div>` : `<button class="${r[0] === key ? 'on' : ''}" data-act="pick-report" data-r="${r[0]}">${esc(r[1])}</button>`).join('')}</nav>
    <section class="card" style="gap:14px">
      <div class="ch noprint"><h2>Preview</h2><div class="tools"><button class="btn sm" data-act="print">Save as PDF</button><button class="btn sm" data-act="csv">Download Excel</button><button class="btn sm" data-act="print">Print</button></div></div>
      <div class="paper">
        <div class="ph"><small>${esc(S.name.toUpperCase())}</small><h3>${esc(rep.title)}</h3><p>${esc(rep.sub)} · amounts in ${esc(S.settings.currency)}</p></div>
        ${renderReportHTML(rep)}
        ${rep.note ? `<p style="font-size:12px;color:#56616D;margin:12px 0 0">${esc(rep.note)}</p>` : ''}
        <div class="pf"><span>Prepared ${dLabel(today())}, ${now.toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'})}</span><span>Cashbook</span></div>
      </div>
    </section>
  </div>`;
}
Object.assign(ACTIONS, {
  'pick-report': d => { ui.report = d.r; render(); },
  'open-report': d => go('reports', {report: d.r, rPeriod: d.p || ui.month}),
  print: () => window.print(),
  csv: () => { const rep = BUILD[ui.report](ui.rPeriod); download(`${rep.title.replace(/[^\w]+/g, '-')}-${ui.rPeriod}.csv`, reportCSV(rep), 'text/csv'); toast('Downloaded — opens in Excel'); },
});
