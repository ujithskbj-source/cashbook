/* Cashbook — dashboard, transaction lists, entry forms */
'use strict';

function monthSelect(key, val, {all, years} = {}) {
  const ms = monthsWithData();
  const ys = [...new Set(ms.map(m => m.slice(0, 4)))];
  return `<select class="sel" data-set="${key}" aria-label="Period">
    ${all ? `<option value="all" ${val === 'all' ? 'selected' : ''}>All months</option>` : ''}
    ${ms.map(m => `<option value="${m}" ${m === val ? 'selected' : ''}>${mLabel(m, true)}${m === thisMonth() ? ' (this month)' : ''}</option>`).join('')}
    ${years ? ys.map(y => `<option value="${y}" ${y === val ? 'selected' : ''}>Year ${y}</option>`).join('') : ''}
  </select>`;
}
function head(title, sub, tools = '') {
  return `<header class="head"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div><div class="tools">${tools}</div></header>`;
}

/* ---------- Dashboard ---------- */
function closeTarget() {
  const ms = monthsWithData().slice().sort();
  return ms.find(m => !S.closed.includes(m) && m <= thisMonth()) || thisMonth();
}
function closeSteps(m) {
  const end = monthEnd(m), banks = ledgerAccts('bank'), steps = [];
  const done = banks.filter(b => S.recon[b.id]?.through >= end);
  if (done.length) steps.push({ok: true, label: `${done.map(b => aName(b.id)).join(' & ')} reconciled`});
  banks.filter(b => !(S.recon[b.id]?.through >= end)).forEach(b => { const thr = S.recon[b.id]?.through;
    steps.push({ok: false, label: `Reconcile ${aName(b.id)} to ${dShort(end)}${thr && thr.slice(0, 7) === m ? ` (done to ${dShort(thr)})` : ''}`, go: 'banks', bank: b.id}); });
  const counted = S.counts.some(c => c.date.slice(0, 7) === m);
  steps.push({ok: counted, label: counted ? 'Cash in hand counted' : 'Count cash in hand', go: 'cash'});
  const jn = S.txns.filter(t => t.kind === 'journal' && t.date.slice(0, 7) === m).length;
  steps.push({ok: !!S.reviewed[m], label: `Review journal entries${jn ? ` (${jn})` : ''}`, review: m});
  return steps;
}
function sixMonthChart(endM) {
  const months = Array.from({length: 6}, (_, i) => addMonths(endM, i - 5));
  const inc = allAccts('income'), exp = allAccts('expense');
  const data = months.map(m => { const [f, t] = periodRange(m); return {m, i: sumMove(inc, f, t), e: sumMove(exp, f, t)}; });
  const max = Math.max(1, ...data.flatMap(d => [d.i, d.e]));
  const step = [1000, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 1e6, 2.5e6, 5e6].find(s => max / s <= 5) || 1e7;
  const top = Math.ceil(max / step) * step, H = 180, W = 600, L = 44, B = 22, cw = (W - L) / 6;
  const y = v => H - B - (Math.max(0, v) / top) * (H - B - 8);
  let g = '';
  for (let v = 0; v <= top; v += step) g += `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="var(--muted)">${v >= 1000 ? v / 1000 + 'k' : v}</text>`;
  data.forEach((d, k) => {
    const x = L + k * cw + cw / 2;
    g += `<rect x="${x - 20}" y="${y(d.i)}" width="18" height="${H - B - y(d.i)}" rx="3" fill="var(--inc)"><title>${mLabel(d.m)} income ${fmt(d.i)}</title></rect>`;
    g += `<rect x="${x + 2}" y="${y(d.e)}" width="18" height="${H - B - y(d.e)}" rx="3" fill="var(--exp)"><title>${mLabel(d.m)} expenses ${fmt(d.e)}</title></rect>`;
    g += `<text x="${x}" y="${H - 5}" text-anchor="middle" font-size="12" fill="var(--muted)">${MONTHS[+d.m.slice(5) - 1]}</text>`;
  });
  const lbl = data.map(d => `${mLabel(d.m)}: income ${fmt0(d.i)}, expenses ${fmt0(d.e)}`).join('; ');
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(lbl)}" style="max-height:230px">${g}</svg>`;
}
function unclearedCount(bankId, to) {
  return S.txns.filter(t => t.date <= to && !t.clr?.[bankId] && postings(t).some(p => p.a === bankId)).length;
}
function dashboardView() {
  const m = ui.month, [f, t] = periodRange(m), asAt = t < today() ? t : today();
  const inc = allAccts('income'), exp = allAccts('expense');
  const I = sumMove(inc, f, t), E = sumMove(exp, f, t), N = r2(I - E);
  const y = m.slice(0, 4), mi = +m.slice(5) - 1;
  const EB = exp.reduce((s, a) => s + budgetFor(a.id, y, mi), 0);
  const cashA = allAccts('cash'), banks = allAccts('bank');
  const cash = sumBal(cashA, asAt), bank = sumBal(banks, asAt);
  const pm = addMonths(m, -1), prevClosed = S.closed.includes(pm);
  const incLines = topLines(treeLines(inc)).map(L => [L.a, sumIds(L.ids, id => movement(id, f, t))]).filter(x => x[1]);
  const cashL = ledgerAccts('cash'), bankL = ledgerAccts('bank');
  const ct = closeTarget(), steps = closeSteps(ct), doneN = steps.filter(s => s.ok).length, allDone = doneN === steps.length;
  const ctName = MONTHS_L[+ct.slice(5) - 1];
  const cashIds = new Set(cashA.map(c => c.id));
  const cashTx = sortedTx(S.txns.filter(x => x.date <= asAt && postings(x).some(p => cashIds.has(p.a)))).slice(-4).reverse();
  return head('Dashboard', `${mLabel(m, true)}${m === thisMonth() ? ` · to ${dShort(today())}` : ''}`,
    `${prevClosed ? `<span class="pill">✓ ${MONTHS_L[+pm.slice(5) - 1]} closed</span>` : ''}
     ${monthSelect('month', m)}
     <button class="btn pri" data-act="new">+ New entry</button>`) +
  (Backup.needsSetup || Backup.paused ? `<section class="card nudge"><div><b>${Backup.paused ? 'Google Drive backups are paused' : 'Turn on automatic Google Drive backups'}</b>
      <span class="muted">${Backup.paused ? 'Your browser needs your OK to keep writing to the backup folder.' : 'Every 2 minutes, a full backup into a folder in your Google Drive.'}</span></div>
      <button class="btn pri sm" data-act="${Backup.paused ? 'drive-resume' : 'drive-choose'}">${Backup.paused ? 'Resume backups' : 'Choose folder'}</button></section>` : '') +
  `<section class="row" aria-label="Summary">
    <div class="card kpi"><span class="l">Income</span><span class="v num">${fmt(I)}</span><span class="s acc">${incLines.map(x => esc(x[0].name)).join(' · ') || 'No income yet'}</span></div>
    <div class="card kpi"><span class="l">Expenses</span><span class="v num">${fmt(E)}</span><span class="s ${EB && E > EB ? 'bad' : 'expc'}">${EB ? `${Math.round(E / EB * 100)}% of ${fmt0(EB)} budget` : 'No budget set'}</span></div>
    <div class="card kpi"><span class="l">Net surplus (P&amp;L)</span><span class="v num ${N < 0 ? 'bad' : ''}">${fmt(N)}</span><span class="s muted">${I ? `${(N / I * 100).toFixed(1)}% of income saved` : '—'}</span></div>
    <div class="card kpi"><span class="l">Cash in hand ${m === thisMonth() ? '<span class="live">LIVE</span>' : ''}</span><span class="v num">${fmt(cash)}</span><span class="s muted">${cashL.length === 1 ? esc(aName(cashL[0].id)) : cashL.length + ' cash accounts'}</span></div>
    <div class="card kpi"><span class="l">Bank balances</span><span class="v num">${fmt(bank)}</span><span class="s muted">${bankL.length} account${bankL.length === 1 ? '' : 's'}</span></div>
  </section>
  <div class="row">
    <section class="card" style="flex:3 1 460px">
      <div class="ch"><h2>Income vs expenses · last 6 months</h2>
      <div style="display:flex;gap:14px;font-size:12px" class="muted"><span><i style="display:inline-block;width:10px;height:10px;border-radius:3px;background:var(--inc)"></i> Income</span><span><i style="display:inline-block;width:10px;height:10px;border-radius:3px;background:var(--exp)"></i> Expenses</span></div></div>
      ${sixMonthChart(m)}
    </section>
    <section class="card" style="flex:2 1 300px">
      <div class="ch"><h2>Profit &amp; Loss · ${MONTHS_L[mi]}</h2><span class="muted" style="font-size:12px">${esc(S.settings.currency)}</span></div>
      <table class="t"><tbody>
        ${incLines.map(([a, v]) => `<tr><th class="muted" style="font-weight:500">${esc(a.name)}</th><td class="n">${fmt(v)}</td></tr>`).join('')}
        <tr><th>Total income</th><td class="n" style="font-weight:600">${fmt(I)}</td></tr>
        <tr><th>Less: total expenses</th><td class="n" style="font-weight:600">${fmtP(-E)}</td></tr>
      </tbody></table>
      <div class="net ${N < 0 ? 'neg' : ''}"><span>Net ${N < 0 ? 'deficit' : 'surplus'}</span><span class="num">${fmt(N)}</span></div>
      <button class="link" style="margin-top:auto;text-align:left" data-act="open-report" data-r="pl">Full P&amp;L report →</button>
    </section>
  </div>
  <div class="row">
    <section class="card" style="flex:1 1 280px">
      <div class="ch"><h2>Cash in Hand</h2><button class="link" data-act="count">Count cash</button></div>
      <span class="big num">${esc(S.settings.currency)} ${fmt(cash)}</span>
      <div class="sep">${cashTx.length ? cashTx.map(x => { const v = postings(x).filter(p => cashIds.has(p.a)).reduce((s, p) => s + p.v, 0);
        return `<div class="line" style="cursor:pointer;padding:3px 0" data-act="edit" data-id="${x.id}"><span>${esc(txDesc(x))}</span><span class="num ${v > 0 ? 'acc' : ''}" style="font-weight:600">${v > 0 ? '+' : ''}${fmt(v)}</span></div>`; }).join('') : '<span class="muted">No cash entries yet</span>'}</div>
    </section>
    <section class="card" style="flex:1 1 280px">
      <div class="ch"><h2>Bank Accounts</h2><button class="link" data-go="banks">Reconcile</button></div>
      ${bankL.length ? bankL.map(b => { const un = unclearedCount(b.id, asAt), thr = S.recon[b.id]?.through;
        return `<div class="line" style="padding:8px 0;border-bottom:1px solid var(--line);cursor:pointer" data-act="open-bank" data-id="${b.id}"><span style="display:flex;flex-direction:column;gap:2px"><b style="font-size:14px">${esc(aName(b.id))}</b>
        <span style="font-size:12px;font-weight:600" class="${un ? 'expc' : 'muted'}">${un ? `${un} item${un > 1 ? 's' : ''} to reconcile` : thr ? `✓ Reconciled to ${dShort(thr)}` : 'Nothing to reconcile'}</span></span>
        <span class="num" style="font-size:14px;font-weight:600">${fmt(balance(b.id, asAt))}</span></div>`; }).join('') : `<span class="muted">No bank accounts yet.</span><button class="btn sm" data-go="masters">Add a bank account</button>`}
    </section>
    <section class="card" style="flex:1 1 280px">
      <div class="ch"><h2>Month close · ${ctName}</h2><span class="muted" style="font-size:12px">${doneN} of ${steps.length} done</span></div>
      ${steps.map(s => `<div class="step" ${s.go && !s.ok ? `style="cursor:pointer" data-act="close-step" data-go2="${s.go}" data-bank="${s.bank || ''}"` : s.review && !s.ok ? `style="cursor:pointer" data-act="review" data-m="${s.review}"` : ''}>
        <span class="dot ${s.ok ? 'ok' : ''}">${s.ok ? '✓' : ''}</span><span>${esc(s.label)}</span>${s.review && !s.ok ? '<span class="link" style="margin-left:auto">Mark reviewed</span>' : ''}</div>`).join('')}
      <button class="btn ${allDone ? 'pri' : ''}" style="margin-top:4px;justify-content:center" data-act="close-month" data-m="${ct}" ${allDone ? '' : 'disabled'}>
        ${allDone ? `Close ${ctName}` : `Close ${ctName} — after all ${steps.length} steps`}</button>
    </section>
  </div>`;
}
Object.assign(ACTIONS, {
  'open-report': d => go('reports', {report: d.r, rPeriod: ui.month}),
  'open-bank': d => go('banks', {bank: d.id}),
  'close-step': d => go(d.go2, d.bank ? {bank: d.bank} : {}),
  review: d => { S.reviewed[d.m] = true; save(); toast(`Journal entries for ${mLabel(d.m)} marked as reviewed`); render(); },
  'close-month': d => {
    if (d.m >= thisMonth() && today() < monthEnd(d.m)) {
      confirmBox(`${mLabel(d.m, true)} isn't over yet`, `Closing now locks the month while you may still spend in it. Close it anyway?`, 'Close anyway', () => doClose(d.m), false);
    } else confirmBox(`Close ${mLabel(d.m, true)}?`,
      `Entries dated in ${mLabel(d.m, true)} will be locked so the reconciled figures can't change by accident. You can reopen the month in Settings.`,
      'Close month', () => doClose(d.m), false);
  },
});
function doClose(m) { if (!S.closed.includes(m)) S.closed.push(m); S.closed.sort(); save(); toast(`${mLabel(m, true)} closed`); render(); }

/* ---------- Transaction lists ---------- */
const LISTS = {
  income: {title: 'Income', kind: 'income', btn: '+ New income', sub: 'Money coming in — salary, interest and other income'},
  expenses: {title: 'Expenses', kind: 'expense', btn: '+ New expense', sub: 'Everything you spend, by category'},
  transfers: {title: 'Transfers', kind: 'transfer', btn: '+ New transfer', sub: 'Moves between cash and bank accounts — ATM withdrawals, deposits, savings'},
  journal: {title: 'Journal Entries', kind: 'journal', btn: '+ New journal', sub: 'Corrections and adjustments, in debits and credits'},
};
function listView(key) {
  const L = LISTS[key], fm = ui.filterMonth, q = ui.search.trim().toLowerCase();
  let list = S.txns.filter(t => t.kind === L.kind && (fm === 'all' || t.date.startsWith(fm)));
  if (q) list = list.filter(t => [txDesc(t), t.note, txAccountLine(t), String(t.amount)].join(' ').toLowerCase().includes(q));
  list = sortedTx(list).reverse();
  const tools = `${monthSelect('filterMonth', fm, {all: true})}<input class="inp" data-search placeholder="Search…" value="${esc(ui.search)}" style="width:170px" aria-label="Search"><button class="btn pri" data-act="new-kind" data-kind="${L.kind}">${L.btn}</button>`;
  const empty = `<section class="card"><div class="empty">No ${L.title.toLowerCase()} ${fm === 'all' ? 'yet' : 'in ' + mLabel(fm, true)}${q ? ' matching your search' : ''}.</div></section>`;
  if (!list.length) return head(L.title, L.sub, tools) + empty;
  if (L.kind === 'journal') {
    return head(L.title, L.sub, tools) + `<section class="card"><div class="tw"><table class="t"><thead><tr><th>Date</th><th>Narration</th><th>Account</th><th class="n">Debit</th><th class="n">Credit</th><th class="del"></th></tr></thead><tbody>
      ${list.map(t => (t.lines || []).map((l, i) => `<tr class="click" data-act="edit" data-id="${t.id}">
        <td style="white-space:nowrap">${i ? '' : `<span class="hide-m">${dLabel(t.date)}</span><span class="show-mi">${dShort(t.date)}</span>`}${!i && isLocked(t.date) ? ' <span class="lock">🔒</span>' : ''}</td><td class="desc">${i ? '' : esc(t.note || '')}</td>
        <td>${+l.cr ? '&nbsp;&nbsp;&nbsp;&nbsp;' : ''}${esc(aName(l.acct))}</td><td class="n">${+l.dr ? fmt(l.dr) : ''}</td><td class="n">${+l.cr ? fmt(l.cr) : ''}</td>
        <td class="del">${i || isLocked(t.date) ? '' : delBtn(t)}</td></tr>`).join('')).join('')}
      </tbody></table></div></section>`;
  }
  const total = r2(list.reduce((s, t) => s + +t.amount, 0));
  const by = {};
  list.forEach(t => { const k = L.kind === 'transfer' ? `${aName(t.from)} → ${aName(t.to)}` : aName(t.cat); by[k] = (by[k] || 0) + +t.amount; });
  const cats = Object.entries(by).sort((a, b) => b[1] - a[1]);
  const summary = cats.length > 1 ? `<div class="row">${cats.slice(0, 5).map(([k, v]) => `<div class="card kpi"><span class="l">${esc(k)}</span><span class="v num" style="font-size:19px">${fmt(v)}</span><span class="s muted">${Math.round(v / total * 100)}% of total</span></div>`).join('')}</div>` : '';
  return head(L.title, L.sub, tools) + summary + `<section class="card"><div class="tw"><table class="t"><thead><tr><th>Date</th><th>Description</th><th class="hide-m">${L.kind === 'transfer' ? 'From → To' : 'Category · account'}</th><th class="n">Amount</th><th class="del"></th></tr></thead><tbody>
    ${list.map(t => `<tr class="click" data-act="edit" data-id="${t.id}"><td style="white-space:nowrap"><span class="hide-m">${dLabel(t.date)}</span><span class="show-mi">${dShort(t.date)}</span>${isLocked(t.date) ? ' <span class="lock" title="Month closed">🔒</span>' : ''}</td>
      <td class="desc"><b style="font-weight:600">${esc(txDesc(t))}</b>${t.note && t.payee ? `<div class="sm">${esc(t.note)}</div>` : ''}<div class="sm show-mb">${txAccountLine(t)}</div></td>
      <td class="sm hide-m">${txAccountLine(t)}</td><td class="n" style="font-weight:600">${fmt(t.amount)}</td><td class="del">${isLocked(t.date) ? '' : delBtn(t)}</td></tr>`).join('')}
    </tbody><tfoot><tr class="tot"><td colspan="2">Total · ${list.length} entr${list.length === 1 ? 'y' : 'ies'}</td><td class="hide-m"></td><td class="n">${fmt(total)}</td><td></td></tr></tfoot></table></div></section>`;
}
const delBtn = t => `<button class="ib" data-act="tx-del" data-id="${t.id}" title="Delete" aria-label="Delete ${esc(txDesc(t))}">${svg('trash')}</button>`;
/** delete an entry straight away; Undo brings it back */
function deleteTx(id, after) {
  const t = S.txns.find(x => x.id === id); if (!t) return;
  if (isLocked(t.date)) return toast(`${mLabel(t.date, true)} is closed — reopen it in Settings to delete this entry`);
  const counts = S.counts.filter(c => c.adjId === id);   // a cash count's over/short entry: the count stays, marked not adjusted
  undoable(`Deleted: ${txDesc(t)} · ${fmt(t.kind === 'journal' ? t.lines.reduce((s, l) => s + +l.dr, 0) : t.amount)}`, () => {
    S.txns = S.txns.filter(x => x.id !== id);
    counts.forEach(c => { delete c.adjusted; delete c.adjId; });
    after?.();
  });
}
ACTIONS['tx-del'] = d => deleteTx(d.id);

/* ---------- Entry modal (expense / income / transfer) ---------- */
function entryModal(t0) {
  const isNew = !t0.id;
  // money accounts you post to, plus whichever this entry already uses
  const money = S.accounts.filter(a => moneyAccts().includes(a) || [t0.from, t0.to].includes(a.id));
  if (!money.length) { toast('Add a cash or bank account in Masters first'); return; }
  const st = {kind: t0.kind || 'expense', amount: t0.amount ?? '', cat: t0.cat, from: t0.from, to: t0.to, payee: t0.payee || '', note: t0.note || '', date: t0.date || today()};
  const locked = !isNew && isLocked(t0.date);
  const defCat = k => {   // the category used last for this kind, else the first one you can post to
    const last = sortedTx(S.txns.filter(t => t.kind === k && acct(t.cat) && !acct(t.cat).archived && !(hasKids(t.cat) && !hasOwn(acct(t.cat))))).pop();
    return last?.cat || accts(k === 'income' ? 'income' : 'expense').filter(a => !a.system && !hasKids(a.id))[0]?.id;
  };
  const firstBank = money.find(a => a.type === 'bank')?.id, firstCash = money.find(a => a.type === 'cash')?.id;
  st.cat ||= defCat(st.kind);
  st.from ||= (st.kind === 'transfer' ? firstBank : firstCash) || money[0].id;
  st.to ||= (st.kind === 'transfer' ? firstCash : firstBank) || money[0].id;
  if (st.kind === 'transfer' && st.from === st.to) st.to = money.find(a => a.id !== st.from)?.id || st.to;
  const payees = [...new Set(S.txns.filter(t => t.payee).map(t => t.payee))].slice(-300);

  const sync = () => {
    const g = id => document.getElementById(id);
    if (g('e-amt')) st.amount = g('e-amt').value;
    if (g('e-cat')) st.cat = g('e-cat').value;
    if (g('e-payee')) st.payee = g('e-payee').value;
    if (g('e-note')) st.note = g('e-note').value;
    if (g('e-date')) st.date = g('e-date').value;
  };
  const previewHtml = () => {
    const k = st.kind, amt = r2(parseNum(st.amount)), pa = k === 'income' ? st.to : st.from;
    if (!pa || !acct(pa)) return '';
    let before = balance(pa, '9999-12-31');
    if (!isNew) before = r2(before - postings(t0).filter(p => p.a === pa).reduce((s, p) => s + p.v, 0) * sign(pa));
    const after = r2(before + (k === 'income' ? amt : -amt) * sign(pa));
    return `<span>${esc(aName(pa))} after saving</span><b class="num">${fmt(before)} → <span class="${after < 0 && acct(pa).type !== 'liability' ? 'bad' : 'acc'}">${fmt(after)}</span></b>`;
  };
  const draw = () => {
    const k = st.kind, cats = accts(k === 'income' ? 'income' : 'expense');
    const chips = (field, label) => `<div class="fld"><span class="lb">${label}</span><div class="chips">${money.map(a =>
      `<button type="button" class="chip ${st[field] === a.id ? 'on' : ''}" data-f="${field}" data-v="${a.id}">${st[field] === a.id ? '✓ ' : ''}${esc(aName(a.id))}</button>`).join('')}</div></div>`;
    $('#modal-root .modal').innerHTML = `
      <div class="mh"><h3>${isNew ? 'New entry' : 'Edit entry'}</h3><button class="x" data-close aria-label="Close">×</button></div>
      <div class="mb">
        ${locked ? `<div class="pill warn">🔒 ${mLabel(t0.date, true)} is closed — reopen it in Settings to change this entry.</div>` : ''}
        <div class="tabs" role="tablist" style="align-self:flex-start">${['expense', 'income', 'transfer'].map(x => `<button type="button" class="${k === x ? 'on' : ''}" data-kind="${x}">${x[0].toUpperCase() + x.slice(1)}</button>`).join('')}</div>
        <div class="fld"><label for="e-amt">Amount (${esc(S.settings.currency)})</label><input id="e-amt" class="inp amt num" inputmode="decimal" value="${esc(st.amount)}" placeholder="0.00" autofocus autocomplete="off"></div>
        ${k === 'expense' ? chips('from', 'Paid from') : k === 'income' ? chips('to', 'Received into') : chips('from', 'From') + chips('to', 'To')}
        ${k !== 'transfer' ? `<div class="fld"><label for="e-cat">Category</label><select id="e-cat" class="sel">${acctOptions(S.accounts.filter(a => cats.includes(a) || a.id === st.cat), st.cat)}</select></div>` : ''}
        <div class="grid2">
          <div class="fld"><label for="e-payee">${k === 'income' ? 'Received from' : k === 'transfer' ? 'Description' : 'Payee / shop'}</label><input id="e-payee" class="inp" list="payees" value="${esc(st.payee)}" placeholder="${k === 'transfer' ? 'ATM withdrawal' : k === 'income' ? 'Employer' : 'Keells'}" autocomplete="off"><datalist id="payees">${payees.map(p => `<option value="${esc(p)}">`).join('')}</datalist></div>
          <div class="fld"><label for="e-date">Date</label><input id="e-date" type="date" class="inp" value="${st.date}"></div>
        </div>
        <div class="fld"><label for="e-note">Note</label><input id="e-note" class="inp" value="${esc(st.note)}" placeholder="Optional"></div>
        <div class="preview" id="e-prev">${previewHtml()}</div>
        <div class="err" id="e-err"></div>
      </div>
      <div class="mf">${!isNew && !locked ? '<button class="btn danger" id="e-del">Delete</button>' : ''}
        <div class="r"><button class="btn" data-close>Cancel</button>${locked ? '' : `<button class="btn pri" id="e-save">Save ${k}</button>`}</div></div>`;
    const m = $('#modal-root .modal');
    $$('[data-kind]', m).forEach(b => b.onclick = () => {
      sync();
      if (st.kind !== b.dataset.kind) {
        st.kind = b.dataset.kind; st.cat = defCat(st.kind);
        if (st.kind === 'transfer') { st.from = firstBank || money[0].id; st.to = firstCash || money.find(a => a.id !== st.from)?.id; }
        if (st.kind === 'expense') st.from = firstCash || money[0].id;
        if (st.kind === 'income') st.to = firstBank || money[0].id;
      }
      draw();
    });
    $$('[data-f]', m).forEach(b => b.onclick = () => { sync(); st[b.dataset.f] = b.dataset.v; draw(); });
    $('#e-amt').addEventListener('input', () => { sync(); $('#e-prev').innerHTML = previewHtml(); });
    $('#e-save')?.addEventListener('click', submit);
    $('#e-del')?.addEventListener('click', () => { closeModal(); deleteTx(t0.id); });
    m.onkeydown = e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !e.target.list) { e.preventDefault(); submit(); } };
  };
  const submit = () => {
    if (locked) return;
    sync();
    const amt = r2(parseNum(st.amount)), err = $('#e-err');
    if (!(amt > 0)) { err.textContent = 'Enter an amount greater than zero.'; return; }
    if (!st.date) { err.textContent = 'Pick a date.'; return; }
    if (isLocked(st.date)) { err.textContent = `${mLabel(st.date, true)} is closed. Pick a date in an open month, or reopen the month in Settings.`; return; }
    if (st.kind === 'transfer' && st.from === st.to) { err.textContent = 'From and To must be different accounts.'; return; }
    const t = {id: t0.id || uid(), created: t0.created || Date.now(), date: st.date, kind: st.kind, amount: amt, payee: st.payee.trim(), note: st.note.trim()};
    if (st.kind === 'expense') { t.cat = st.cat; t.from = st.from; }
    if (st.kind === 'income') { t.cat = st.cat; t.to = st.to; }
    if (st.kind === 'transfer') { t.from = st.from; t.to = st.to; }
    // keep bank-reconciliation ticks only when the amount and date are unchanged
    if (t0.clr && t0.amount === amt && t0.date === st.date) { t.clr = {}; for (const k in t0.clr) if (postings(t).some(p => p.a === k)) t.clr[k] = true; }
    if (isNew) S.txns.push(t); else S.txns[S.txns.findIndex(x => x.id === t0.id)] = t;
    save(); closeModal(); toast(isNew ? `${st.kind[0].toUpperCase() + st.kind.slice(1)} saved` : 'Entry updated'); render();
  };
  openModal('');
  draw();
  setTimeout(() => $('#e-amt')?.focus(), 30);
}

/* ---------- Journal modal ---------- */
function journalModal(t0 = {}) {
  const isNew = !t0.id, locked = !isNew && isLocked(t0.date);
  const st = {date: t0.date || today(), note: t0.note || '', lines: (t0.lines || [{acct: '', dr: '', cr: ''}, {acct: '', dr: '', cr: ''}]).map(l => ({...l}))};
  const opts = sel => Object.keys(TYPES).map(ty => { const g = S.accounts.filter(a => a.type === ty && (!a.archived || a.id === sel));
    return g.length ? `<optgroup label="${TYPES[ty].label}">${acctOptions(g, sel)}</optgroup>` : ''; }).join('');
  const sync = () => {
    st.date = $('#j-date').value; st.note = $('#j-note').value;
    $$('#modal-root [data-l]').forEach(el => { st.lines[+el.dataset.l][el.dataset.k] = el.value; });
  };
  const draw = () => {
    const dr = r2(st.lines.reduce((s, l) => s + parseNum(l.dr), 0)), cr = r2(st.lines.reduce((s, l) => s + parseNum(l.cr), 0));
    $('#modal-root .modal').innerHTML = `
      <div class="mh"><h3>${isNew ? 'New journal entry' : 'Edit journal entry'}</h3><button class="x" data-close>×</button></div>
      <div class="mb">
        ${locked ? `<div class="pill warn">🔒 ${mLabel(t0.date, true)} is closed.</div>` : ''}
        <div class="grid2"><div class="fld"><label for="j-date">Date</label><input id="j-date" type="date" class="inp" value="${st.date}"></div>
        <div class="fld"><label for="j-note">Narration</label><input id="j-note" class="inp" value="${esc(st.note)}" placeholder="What is this adjustment for?"></div></div>
        <div class="jl muted" style="font-size:12px;font-weight:600"><span>Account</span><span class="right">Debit</span><span class="right">Credit</span><span></span></div>
        ${st.lines.map((l, i) => `<div class="jl"><select class="sel" data-l="${i}" data-k="acct" aria-label="Account, line ${i + 1}"><option value="">Choose account…</option>${opts(l.acct)}</select>
          <input class="inp num right" data-l="${i}" data-k="dr" inputmode="decimal" value="${esc(l.dr || '')}" placeholder="0.00" aria-label="Debit, line ${i + 1}">
          <input class="inp num right" data-l="${i}" data-k="cr" inputmode="decimal" value="${esc(l.cr || '')}" placeholder="0.00" aria-label="Credit, line ${i + 1}">
          <button class="x" data-rm="${i}" aria-label="Remove line" ${st.lines.length <= 2 ? 'disabled' : ''}>×</button></div>`).join('')}
        <button class="link" id="j-add" style="align-self:flex-start">+ Add line</button>
        <div class="preview"><span>Totals</span><b class="num">Dr ${fmt(dr)} · Cr ${fmt(cr)} ${dr === cr && dr > 0 ? '<span class="acc">✓ balanced</span>' : `<span class="bad">off by ${fmt(Math.abs(dr - cr))}</span>`}</b></div>
        <div class="err" id="j-err"></div>
      </div>
      <div class="mf">${!isNew && !locked ? '<button class="btn danger" id="j-del">Delete</button>' : ''}
        <div class="r"><button class="btn" data-close>Cancel</button>${locked ? '' : '<button class="btn pri" id="j-save">Save journal</button>'}</div></div>`;
    const m = $('#modal-root .modal');
    $$('[data-l]', m).forEach(el => el.addEventListener('change', () => { sync(); draw(); }));
    $$('[data-rm]', m).forEach(b => b.onclick = () => { sync(); st.lines.splice(+b.dataset.rm, 1); draw(); });
    $('#j-add').onclick = () => { sync(); st.lines.push({acct: '', dr: '', cr: ''}); draw(); };
    $('#j-save')?.addEventListener('click', submit);
    $('#j-del')?.addEventListener('click', () => { closeModal(); deleteTx(t0.id); });
  };
  const submit = () => {
    sync();
    const err = $('#j-err');
    const lines = st.lines.filter(l => l.acct && (parseNum(l.dr) || parseNum(l.cr))).map(l => ({acct: l.acct, dr: r2(parseNum(l.dr)), cr: r2(parseNum(l.cr))}));
    const dr = r2(lines.reduce((s, l) => s + l.dr, 0)), cr = r2(lines.reduce((s, l) => s + l.cr, 0));
    if (lines.length < 2) { err.textContent = 'A journal needs at least two lines with an account and an amount.'; return; }
    if (lines.some(l => l.dr && l.cr)) { err.textContent = 'Put each line in either Debit or Credit, not both.'; return; }
    if (dr !== cr) { err.textContent = `Debits and credits must be equal (off by ${fmt(Math.abs(dr - cr))}).`; return; }
    if (isLocked(st.date)) { err.textContent = `${mLabel(st.date, true)} is closed.`; return; }
    const t = {id: t0.id || uid(), created: t0.created || Date.now(), kind: 'journal', date: st.date, note: st.note.trim(), lines};
    if (isNew) S.txns.push(t); else S.txns[S.txns.findIndex(x => x.id === t0.id)] = t;
    save(); closeModal(); toast('Journal saved'); render();
  };
  openModal('', {wide: true}); draw();
}
