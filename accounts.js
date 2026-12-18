/* Cashbook — cash in hand, bank accounts & reconciliation, masters, settings, welcome */
'use strict';

// phone-only column: one signed amount in place of the separate in / out columns
const amtCell = v => `<td class="n show-m ${v > 0 ? 'acc' : ''}">${v > 0 ? '+' : '−'}${fmt(Math.abs(v))}</td>`;

/** running ledger of one account over a period: [{t, v, bal}] plus opening */
function ledger(id, from, to) {
  const open = from ? balance(id, prevDay(from)) : (+acct(id).opening || 0);
  let bal = open;
  const rows = sortedTx(S.txns.filter(t => (!from || t.date >= from) && t.date <= to)).map(t => {
    const v = r2(postings(t).filter(p => p.a === id).reduce((s, p) => s + p.v, 0) * sign(id));
    return v ? {t, v} : null;
  }).filter(Boolean).map(r => { bal = r2(bal + r.v); return {...r, bal}; });
  return {open, rows, close: bal};
}
function prevDay(d) { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() - 1); return `${x.getFullYear()}-${p2(x.getMonth() + 1)}-${p2(x.getDate())}`; }
function counterpart(t, id) {
  if (t.kind === 'transfer') return t.from === id ? `to ${aName(t.to)}` : `from ${aName(t.from)}`;
  if (t.kind === 'journal') return 'Journal';
  return aName(t.cat);
}

/* ---------- Cash in hand ---------- */
function cashView() {
  const cashA = accts('cash');
  if (!cashA.length) return head('Cash in Hand', '') + `<section class="card"><div class="empty">No cash account. Add one in Masters.</div></section>`;
  const m = ui.cashMonth, [f, t] = periodRange(m);
  const counts = S.counts.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
  return head('Cash in Hand', 'Your cash book — every rupee in and out of your wallet',
    `${monthSelect('cashMonth', m)}<button class="btn" data-act="count">Count cash</button><button class="btn pri" data-act="new-kind" data-kind="expense">+ Cash expense</button>`) +
  cashA.map(c => { const L = ledger(c.id, f, t);
    const inT = r2(L.rows.filter(r => r.v > 0).reduce((s, r) => s + r.v, 0)), outT = r2(L.rows.filter(r => r.v < 0).reduce((s, r) => s - r.v, 0));
    return `<div class="row">
      <div class="card kpi"><span class="l">${esc(c.name)} · now <span class="live">LIVE</span></span><span class="v num">${fmt(balance(c.id, today()))}</span><span class="s muted">Balance today</span></div>
      <div class="card kpi"><span class="l">Opening · ${dShort(f)}</span><span class="v num">${fmt(L.open)}</span><span class="s muted">Brought forward</span></div>
      <div class="card kpi"><span class="l">Cash in</span><span class="v num acc">${fmt(inT)}</span><span class="s muted">ATM withdrawals, cash received</span></div>
      <div class="card kpi"><span class="l">Cash out</span><span class="v num expc">${fmt(outT)}</span><span class="s muted">Spent in cash</span></div>
    </div>
    <section class="card"><div class="ch"><h2>Cash book · ${mLabel(m, true)}</h2>${isLocked(f) ? '<span class="tag">🔒 Closed</span>' : ''}</div>
    <div class="tw"><table class="t"><thead><tr><th>Date</th><th>Description</th><th class="hide-m">Category / account</th><th class="n hide-m">In</th><th class="n hide-m">Out</th><th class="n show-m">Amount</th><th class="n">Balance</th></tr></thead><tbody>
      <tr class="sub"><td>${dShort(f)}</td><td>Balance brought forward</td><td class="hide-m"></td><td class="n hide-m"></td><td class="n hide-m"></td><td class="show-m"></td><td class="n">${fmt(L.open)}</td></tr>
      ${L.rows.map(r => `<tr class="click" data-act="edit" data-id="${r.t.id}"><td style="white-space:nowrap">${dShort(r.t.date)}</td><td class="desc">${esc(txDesc(r.t))}</td><td class="sm hide-m">${esc(counterpart(r.t, c.id))}</td>
        <td class="n acc hide-m">${r.v > 0 ? fmt(r.v) : ''}</td><td class="n hide-m">${r.v < 0 ? fmt(-r.v) : ''}</td>${amtCell(r.v)}<td class="n" style="font-weight:600">${fmt(r.bal)}</td></tr>`).join('')}
    </tbody><tfoot><tr class="tot"><td colspan="2">Balance carried forward</td><td class="hide-m"></td><td class="n hide-m">${fmt(inT)}</td><td class="n hide-m">${fmt(outT)}</td><td class="show-m"></td><td class="n">${fmt(L.close)}</td></tr></tfoot></table></div></section>`; }).join('') +
  `<section class="card"><div class="ch"><h2>Cash counts</h2><button class="link" data-act="count">Count now</button></div>
    ${counts.length ? `<div class="tw"><table class="t"><thead><tr><th>Date</th><th class="n">Book balance</th><th class="n">Counted</th><th class="n">Difference</th></tr></thead><tbody>
    ${counts.map(c => { const dif = r2(c.counted - c.book); return `<tr><td style="white-space:nowrap"><span class="hide-m">${dLabel(c.date)}</span><span class="show-mi">${dShort(c.date)}</span></td><td class="n">${fmt(c.book)}</td><td class="n">${fmt(c.counted)}</td><td class="n wrapm ${dif ? 'bad' : 'acc'}">${dif ? fmt(dif) + (c.adjusted ? ' <span class="sm">· adjusted</span>' : '') : '✓ agrees'}</td></tr>`; }).join('')}
    </tbody></table></div>` : '<span class="muted">Count the cash in your wallet at least once a month. Any difference can be posted as cash over/short.</span>'}
  </section>`;
}
function countModal() {
  const cashA = accts('cash'); if (!cashA.length) return toast('No cash account');
  const st = {acct: cashA[0].id, date: today(), q: {}};
  const draw = () => {
    const book = balance(st.acct, st.date);
    const total = r2(DENOMS.reduce((s, d) => s + d * (+st.q[d] || 0), 0)), dif = r2(total - book);
    $('#modal-root .modal').innerHTML = `
      <div class="mh"><h3>Count cash in hand</h3><button class="x" data-close>×</button></div>
      <div class="mb">
        <div class="grid2">${cashA.length > 1 ? `<div class="fld"><label for="c-acct">Account</label><select id="c-acct" class="sel">${cashA.map(a => `<option value="${a.id}" ${a.id === st.acct ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div>` : ''}
        <div class="fld"><label for="c-date">Date</label><input id="c-date" type="date" class="inp" value="${st.date}"></div></div>
        <div class="den muted" style="font-weight:600;font-size:12px"><span>Note / coin</span><span class="right">How many</span><span class="right">Amount</span></div>
        ${DENOMS.map(d => `<div class="den"><span>${d >= 20 ? 'Rs. ' + d.toLocaleString() : 'Rs. ' + d + ' coin'}</span><input class="inp num" data-den="${d}" inputmode="numeric" value="${st.q[d] || ''}" placeholder="0" aria-label="Number of Rs. ${d}"><span class="num right">${fmt((+st.q[d] || 0) * d)}</span></div>`).join('')}
        <div class="preview"><span>Counted</span><b class="num g" style="font-size:18px">${fmt(total)}</b></div>
        <div class="preview"><span>Book balance on ${dShort(st.date)}</span><b class="num">${fmt(book)}</b></div>
        <div class="preview"><span>Difference</span><b class="num ${dif ? 'bad' : 'acc'}">${dif ? (dif > 0 ? 'Over by ' : 'Short by ') + fmt(Math.abs(dif)) : '✓ Agrees with the books'}</b></div>
        ${dif ? `<label style="display:flex;gap:8px;align-items:center;font-size:13px"><input type="checkbox" id="c-adj" checked> Post the difference to “Cash over / short” so the book matches the count</label>` : ''}
      </div>
      <div class="mf"><div class="r"><button class="btn" data-close>Cancel</button><button class="btn pri" id="c-save" ${total ? '' : 'disabled'}>Save count</button></div></div>`;
    const m = $('#modal-root .modal');
    $$('[data-den]', m).forEach(el => el.addEventListener('input', () => { st.q[el.dataset.den] = el.value.replace(/\D/g, '');
      const pos = el.selectionStart, k = el.dataset.den; draw(); const n = $(`[data-den="${k}"]`); n.focus(); n.setSelectionRange(pos, pos); }));
    $('#c-date').onchange = e => { st.date = e.target.value; draw(); };
    $('#c-acct')?.addEventListener('change', e => { st.acct = e.target.value; draw(); });
    $('#c-save').onclick = () => {
      const rec = {id: uid(), date: st.date, acct: st.acct, counted: total, book};
      if (dif && $('#c-adj')?.checked) {
        if (isLocked(st.date)) return toast(`${mLabel(st.date, true)} is closed — can't post the adjustment`);
        const over = 'exp-overshort';
        S.txns.push({id: uid(), created: Date.now(), kind: 'journal', date: st.date, note: `Cash count ${dif > 0 ? 'over' : 'short'} by ${fmt(Math.abs(dif))}`,
          lines: dif > 0 ? [{acct: st.acct, dr: Math.abs(dif), cr: 0}, {acct: over, dr: 0, cr: Math.abs(dif)}] : [{acct: over, dr: Math.abs(dif), cr: 0}, {acct: st.acct, dr: 0, cr: Math.abs(dif)}]});
        rec.adjusted = true;
      }
      S.counts.push(rec); save(); closeModal(); toast(dif ? 'Count saved' + (rec.adjusted ? ' and difference posted' : '') : 'Cash agrees with the books ✓'); render();
    };
  };
  openModal(''); draw();
}
ACTIONS.count = () => countModal();

/* ---------- Bank accounts & reconciliation ---------- */
function banksView() {
  const banks = accts('bank');
  if (!banks.length) return head('Bank Accounts', '') + `<section class="card"><div class="empty">No bank accounts yet.<br><br><button class="btn pri" data-act="acct-new" data-type="bank">+ Add bank account</button></div></section>`;
  if (!banks.some(b => b.id === ui.bank)) ui.bank = banks[0].id;
  const b = acct(ui.bank), T = today();
  const rec = S.recon[b.id] || {};
  ui.stmtDate ||= monthEnd(addMonths(thisMonth(), -1)) > (rec.through || '') ? monthEnd(addMonths(thisMonth(), -1)) : T;
  const sd = ui.stmtDate;
  const items = sortedTx(S.txns.filter(t => t.date <= sd && postings(t).some(p => p.a === b.id)));
  const unclr = items.filter(t => !t.clr?.[b.id]);
  const clearedBal = r2((+b.opening || 0) + movement(b.id, null, sd, true));
  const sb = ui.stmtBal ?? '';
  const diff = sb === '' ? null : r2(parseNum(sb) - clearedBal);
  const m = ui.bankMonth || thisMonth(), [f, t] = periodRange(m), L = ledger(b.id, f, t);
  return head('Bank Accounts', 'Balances, statements and reconciliation', `<button class="btn" data-act="acct-new" data-type="bank">+ Add bank</button><button class="btn pri" data-act="new-kind" data-kind="transfer">+ Transfer</button>`) +
  `<div class="row">${banks.map(x => { const un = unclearedCount(x.id, T), thr = S.recon[x.id]?.through;
    return `<button class="card kpi" style="text-align:left;cursor:pointer;${x.id === b.id ? 'outline:2px solid var(--acct);outline-offset:-1px' : ''}" data-act="open-bank" data-id="${x.id}">
      <span class="l">${esc(x.name)}</span><span class="v num">${fmt(balance(x.id, T))}</span>
      <span class="s ${un ? 'expc' : 'muted'}">${thr ? `Reconciled to ${dShort(thr)}` : 'Not reconciled yet'}${un ? ` · ${un} uncleared` : ''}</span></button>`; }).join('')}</div>
  <div class="row">
    <section class="card" style="flex:2 1 480px">
      <div class="ch"><h2>${esc(b.name)} · transactions</h2><select class="sel" data-set="bankMonth" aria-label="Month">${monthsWithData().map(x => `<option value="${x}" ${x === m ? 'selected' : ''}>${mLabel(x, true)}</option>`).join('')}</select></div>
      <div class="tw"><table class="t"><thead><tr><th>Date</th><th>Description</th><th class="n hide-m">Deposits</th><th class="n hide-m">Withdrawals</th><th class="n show-m">Amount</th><th class="n">Balance</th><th title="Cleared on statement">✓</th></tr></thead><tbody>
        <tr class="sub"><td>${dShort(f)}</td><td>Opening balance</td><td class="hide-m"></td><td class="hide-m"></td><td class="show-m"></td><td class="n">${fmt(L.open)}</td><td></td></tr>
        ${L.rows.map(r => `<tr><td style="white-space:nowrap" class="click" data-act="edit" data-id="${r.t.id}">${dShort(r.t.date)}</td><td class="desc click" data-act="edit" data-id="${r.t.id}" style="cursor:pointer">${esc(txDesc(r.t))}<div class="sm">${esc(counterpart(r.t, b.id))}</div></td>
          <td class="n acc hide-m">${r.v > 0 ? fmt(r.v) : ''}</td><td class="n hide-m">${r.v < 0 ? fmt(-r.v) : ''}</td>${amtCell(r.v)}<td class="n" style="font-weight:600">${fmt(r.bal)}</td>
          <td>${r.t.clr?.[b.id] ? '<span class="acc" title="Cleared">✓</span>' : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">No transactions this month.</td></tr>'}
      </tbody><tfoot><tr class="tot"><td colspan="2">Closing balance</td><td class="hide-m"></td><td class="hide-m"></td><td class="show-m"></td><td class="n">${fmt(L.close)}</td><td></td></tr></tfoot></table></div>
    </section>
    <section class="card" style="flex:1 1 340px">
      <div class="ch"><h2>Reconcile with statement</h2>${rec.through ? `<span class="tag">Last: ${dShort(rec.through)}</span>` : ''}</div>
      <p class="muted" style="margin:0;font-size:13px">Tick each item that appears on your bank statement. When the cleared balance equals the statement balance, you're reconciled.</p>
      <div class="grid2"><div class="fld"><label for="r-date">Statement date</label><input id="r-date" type="date" class="inp" value="${sd}" data-act-change="stmt-date"></div>
      <div class="fld"><label for="r-bal">Statement balance</label><input id="r-bal" class="inp num" inputmode="decimal" value="${esc(sb)}" placeholder="${fmt(clearedBal)}"></div></div>
      <div style="max-height:340px;overflow:auto;border:1px solid var(--line);border-radius:8px">
        ${unclr.length ? unclr.map(t => { const v = r2(postings(t).filter(p => p.a === b.id).reduce((s, p) => s + p.v, 0));
          return `<label style="display:flex;gap:10px;align-items:center;padding:8px 10px;border-bottom:1px solid var(--line);font-size:13px;cursor:pointer">
            <input type="checkbox" data-clr="${t.id}"><span style="flex:1">${dShort(t.date)} · ${esc(txDesc(t))}</span><span class="num ${v > 0 ? 'acc' : ''}">${v > 0 ? '+' : ''}${fmt(v)}</span></label>`; }).join('')
          : '<div class="empty" style="padding:16px">Everything up to this date is cleared ✓</div>'}
      </div>
      <div class="preview"><span>Cleared balance</span><b class="num">${fmt(clearedBal)}</b></div>
      ${diff !== null ? `<div class="preview"><span>Difference</span><b class="num ${diff ? 'bad' : 'acc'}">${diff ? fmt(diff) : '✓ 0.00'}</b></div>` : ''}
      <button class="btn ${diff === 0 ? 'pri' : ''}" style="justify-content:center" data-act="finish-rec" ${diff === 0 ? '' : 'disabled'}>Finish — reconciled to ${dShort(sd)}</button>
      ${diff ? `<span class="muted" style="font-size:12px">Not matching? Look for a missing bank charge or interest entry, or a wrong amount.</span>` : ''}
    </section>
  </div>`;
}
const AFTER = {};
AFTER.banks = () => {
  const b = ui.bank;
  $$('[data-clr]').forEach(el => el.addEventListener('change', () => {
    const t = S.txns.find(x => x.id === el.dataset.clr); if (!t) return;
    (t.clr ||= {})[b] = el.checked; if (!el.checked) delete t.clr[b];
    save(); keepFocus(() => render(), `[data-clr="${t.id}"]`);
  }));
  const rd = $('#r-date'); if (rd) rd.addEventListener('change', () => { ui.stmtDate = rd.value; render(); });
  const rb = $('#r-bal'); if (rb) rb.addEventListener('change', () => { ui.stmtBal = rb.value; render(); });
};
function keepFocus(fn, sel) { const y = window.scrollY; fn(); window.scrollTo(0, y); if (sel) $(sel)?.focus(); }
Object.assign(ACTIONS, {
  'finish-rec': () => {
    const b = ui.bank;
    S.recon[b] = {through: ui.stmtDate, bal: r2(parseNum(ui.stmtBal))};
    save(); toast(`${aName(b)} reconciled to ${dLabel(ui.stmtDate)} ✓`); ui.stmtBal = undefined; render();
  },
});
const _openBank = ACTIONS['open-bank'];
ACTIONS['open-bank'] = d => { ui.stmtBal = undefined; ui.stmtDate = undefined; _openBank(d); };

/* ---------- Masters (chart of accounts) ---------- */
function mastersView() {
  const groups = [['cash', 'Cash'], ['bank', 'Bank accounts'], ['liability', 'Credit cards & loans'], ['asset', 'Other assets'], ['income', 'Income categories'], ['expense', 'Expense categories']];
  return head('Masters', 'Your accounts and categories. Opening balances are the amounts on the day you started.', `<button class="btn pri" data-act="acct-new" data-type="expense">+ Add account or category</button>`) +
  `<div class="row">${groups.map(([ty, label]) => { const list = S.accounts.filter(a => a.type === ty);
    return `<section class="card" style="flex:1 1 340px"><div class="ch"><h2>${label}</h2><button class="link" data-act="acct-new" data-type="${ty}">+ Add</button></div>
      ${list.length ? `<table class="t"><tbody>${list.map(a => `<tr class="click" data-act="acct-edit" data-id="${a.id}"><td>${esc(a.name)} ${a.archived ? '<span class="tag">Hidden</span>' : ''}${a.system ? '<span class="tag">System</span>' : ''}</td>
        <td class="n">${TYPES[ty].bs ? fmt(balance(a.id, today())) : `<span class="sm">${fmt(movement(a.id, ...periodRange(today().slice(0, 4))))} this year</span>`}</td></tr>`).join('')}</tbody></table>` : '<span class="muted">None yet</span>'}
    </section>`; }).join('')}</div>`;
}
function acctModal(a0) {
  const isNew = !a0.id, used = !isNew && S.txns.some(t => postings(t).some(p => p.a === a0.id));
  openModal(`<div class="mh"><h3>${isNew ? 'New account' : 'Edit ' + esc(a0.name)}</h3><button class="x" data-close>×</button></div>
    <div class="mb">
      <div class="fld"><label for="a-name">Name</label><input id="a-name" class="inp" value="${esc(a0.name || '')}" placeholder="e.g. Commercial Bank, Food & groceries" autofocus></div>
      <div class="fld"><label for="a-type">Type</label><select id="a-type" class="sel" ${used || a0.system ? 'disabled' : ''}>${Object.entries(TYPES).filter(([k]) => k !== 'equity').map(([k, v]) => `<option value="${k}" ${k === a0.type ? 'selected' : ''}>${v.label}</option>`).join('')}</select></div>
      <div class="fld" id="a-open-f"><label for="a-open">Opening balance (${esc(S.settings.currency)})</label><input id="a-open" class="inp num" inputmode="decimal" value="${a0.opening || ''}" placeholder="0.00">
        <span class="muted" style="font-size:12px">For a card or loan, enter the amount you owe.</span></div>
      ${!isNew && !a0.system ? `<label style="display:flex;gap:8px;align-items:center;font-size:13px"><input type="checkbox" id="a-arch" ${a0.archived ? 'checked' : ''}> Hide from entry forms (keeps its history)</label>` : ''}
      <div class="err" id="a-err"></div>
    </div>
    <div class="mf">${!isNew && !used && !a0.system ? '<button class="btn danger" id="a-del">Delete</button>' : ''}<div class="r"><button class="btn" data-close>Cancel</button><button class="btn pri" id="a-save">Save</button></div></div>`);
  const tsel = $('#a-type'), of = $('#a-open-f');
  const upd = () => of.classList.toggle('hidden', !TYPES[tsel.value].bs); upd(); tsel.onchange = upd;
  $('#a-save').onclick = () => {
    const name = $('#a-name').value.trim(); if (!name) { $('#a-err').textContent = 'Enter a name.'; return; }
    const type = a0.system ? a0.type : tsel.value;
    if (S.accounts.some(x => x.id !== a0.id && x.type === type && x.name.toLowerCase() === name.toLowerCase())) { $('#a-err').textContent = 'There is already one with that name.'; return; }
    const a = isNew ? {id: type.slice(0, 3) + '-' + uid(), type} : acct(a0.id);
    Object.assign(a, {name, type, opening: TYPES[type].bs ? r2(parseNum($('#a-open').value)) : 0});
    if ($('#a-arch')) a.archived = $('#a-arch').checked;
    if (isNew) S.accounts.push(a);
    save(); closeModal(); toast('Saved'); render();
  };
  $('#a-del')?.addEventListener('click', () => confirmBox(`Delete ${esc(a0.name)}?`, 'It has no entries, so nothing else changes.', 'Delete', () => {
    S.accounts = S.accounts.filter(x => x.id !== a0.id); for (const y in S.budgets) delete S.budgets[y][a0.id]; save(); render(); }));
}
Object.assign(ACTIONS, {
  'acct-new': d => acctModal({type: d.type}),
  'acct-edit': d => acctModal(acct(d.id)),
});

/* ---------- Settings ---------- */
function settingsView() {
  const closed = S.closed.slice().reverse();
  return head('Settings', `Cashbook ${APP_VERSION}`) +
  `<div class="row">
    <section class="card" style="flex:1 1 340px"><h2>General</h2>
      <div class="fld"><label for="s-name">Book name (shown in the sidebar)</label><input id="s-name" class="inp" value="${esc(S.name)}"></div>
      <div class="fld"><label for="s-cur">Currency label</label><input id="s-cur" class="inp" value="${esc(S.settings.currency)}" style="max-width:120px"></div>
      <div class="fld"><span class="lb">Theme</span><div class="tabs" style="align-self:flex-start"><button class="${S.settings.theme !== 'light' ? 'on' : ''}" data-act="theme" data-v="dark">Dark</button><button class="${S.settings.theme === 'light' ? 'on' : ''}" data-act="theme" data-v="light">Light</button></div></div>
      <button class="btn pri" data-act="save-settings" style="align-self:flex-start">Save</button>
    </section>
    <section class="card" style="flex:1 1 340px"><h2>Backup</h2>
      <p class="muted" style="margin:0;font-size:13px;line-height:1.5">Keep a backup file in Google Drive or OneDrive, even with cloud sync on. A backup also moves your books to another device by hand.</p>
      <div class="preview"><span>Last backup</span><b>${S.lastBackup ? new Date(S.lastBackup).toLocaleString() : 'Never'}</b></div>
      <div class="tools"><button class="btn pri" data-act="backup">Download backup</button><button class="btn" data-act="restore">Restore from backup</button><input type="file" id="restore-file" accept=".json,application/json" class="hidden"></div>
      <div class="tools"><button class="btn sm" data-act="export-csv">Export all entries (CSV)</button></div>
    </section>
  </div>
  <div class="row">${Cloud.settingsCard()}</div>
  <div class="row">
    <section class="card" style="flex:1 1 340px"><h2>Closed months</h2>
      ${closed.length ? `<table class="t"><tbody>${closed.map(m => `<tr><td>🔒 ${mLabel(m, true)}</td><td class="n"><button class="link" data-act="reopen" data-m="${m}">Reopen</button></td></tr>`).join('')}</tbody></table>` : '<span class="muted">No months closed yet. Close a month from the dashboard once its banks are reconciled and cash counted.</span>'}
    </section>
    <section class="card" style="flex:1 1 340px"><h2>Start over</h2>
      <p class="muted" style="margin:0;font-size:13px">Download a backup first. These can't be undone.</p>
      <div class="tools"><button class="btn" data-act="load-sample">Replace with sample data</button><button class="btn danger" data-act="wipe">Delete all my data</button></div>
    </section>
  </div>`;
}
function backupNow() {
  S.lastBackup = Date.now(); save();
  download(`cashbook-backup-${today()}.json`, JSON.stringify(S, null, 1), 'application/json');
  toast('Backup downloaded'); render();
}
Object.assign(ACTIONS, {
  'save-settings': () => { S.name = $('#s-name').value.trim() || 'Personal Finance'; S.settings.currency = $('#s-cur').value.trim() || 'LKR'; save(); toast('Settings saved'); render(); },
  backup: backupNow,
  restore: () => { const f = $('#restore-file'); f.onchange = () => restoreFile(f.files[0]); f.click(); },
  reopen: d => confirmBox(`Reopen ${mLabel(d.m, true)}?`, 'Entries in this month can be changed again. Close it again when you are done.', 'Reopen', () => { S.closed = S.closed.filter(x => x !== d.m); save(); toast(`${mLabel(d.m, true)} reopened`); render(); }, false),
  'load-sample': () => confirmBox('Replace with sample data?', 'All your current entries, accounts and budgets will be replaced by sample data' +
    (Cloud.signedIn ? ' — on every device, because cloud sync is on.' : '.'), 'Replace', () => { S = sampleBook(); save(); go('dashboard'); }),
  wipe: () => confirmBox('Delete all data?', Cloud.signedIn
    ? 'This device is signed out of cloud sync and its copy is deleted. Your cloud copy is kept, so you can sign in again to get it back.'
    : 'Every entry, account, budget and setting in this browser will be deleted. This cannot be undone.',
    'Delete everything', async () => { if (Cloud.signedIn) await Cloud.signOut(); localStorage.removeItem(KEY); S = null; render(); }),
  'export-csv': () => {
    const rows = [['Date', 'Type', 'Description', 'Account', 'Debit', 'Credit', 'Note']];
    sortedTx(S.txns).forEach(t => postings(t).forEach(p => rows.push([t.date, t.kind, txDesc(t), aName(p.a), p.v > 0 ? p.v : '', p.v < 0 ? -p.v : '', t.note || ''])));
    download(`cashbook-entries-${today()}.csv`, '\ufeff' + toCSV(rows), 'text/csv');
  },
});
function restoreFile(file, fromWelcome) {
  if (!file) return;
  const rd = new FileReader();
  rd.onload = () => {
    try {
      const d = JSON.parse(rd.result);
      if (!d || !Array.isArray(d.accounts) || !Array.isArray(d.txns)) throw new Error('not a Cashbook backup');
      const go2 = () => { S = Object.assign(blankBook(), d); save(); toast(`Restored ${d.txns.length} entries`); go('dashboard'); };
      if (fromWelcome) go2();
      else confirmBox('Restore this backup?', `It has ${d.txns.length} entries and ${d.accounts.length} accounts. Everything currently in this browser will be replaced${Cloud.signedIn ? ', on every device (cloud sync is on)' : ''}.`, 'Restore', go2);
    } catch (e) { toast('That file is not a Cashbook backup'); }
  };
  rd.readAsText(file);
}
function toCSV(rows) { return rows.map(r => r.map(c => { c = String(c ?? ''); return /[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c; }).join(',')).join('\r\n'); }

/* ---------- Welcome ---------- */
function welcomeView() {
  return `<div class="welcome">
    <div style="display:flex;align-items:center;gap:12px"><div class="brand" style="padding:0"><div class="logo">${logoSvg(28)}</div></div><h1>Cashbook</h1></div>
    <p class="muted" style="margin:0;font-size:15px;line-height:1.6">Track your cash in hand and bank accounts, plan a budget, and get proper reports — P&amp;L, net worth, bank reconciliation. Everything stays in this browser; nothing is uploaded.</p>
    <section class="card"><h2>Start my books</h2>
      <div class="grid2"><div class="fld"><label for="w-name">Name for your books</label><input id="w-name" class="inp" value="Personal Finance"></div>
      <div class="fld"><label for="w-cash">Cash in hand today (LKR)</label><input id="w-cash" class="inp num" inputmode="decimal" placeholder="0.00"></div></div>
      <div class="fld"><span class="lb">Bank accounts and today's balances</span><div id="w-banks" style="display:flex;flex-direction:column;gap:8px"></div>
        <button class="link" id="w-addbank" style="align-self:flex-start">+ Add another bank</button></div>
      <button class="btn pri" id="w-start" style="align-self:flex-start">Start</button>
    </section>
    <div class="tools"><button class="btn" id="w-sample">Try it with sample data</button><button class="btn" id="w-restore">Restore from a backup</button>${Cloud.enabled ? '<button class="btn pri" id="w-cloud">Sign in to get my books from the cloud</button>' : ''}<input type="file" id="w-file" accept=".json" class="hidden"></div>
  </div>`;
}
function bindWelcome() {
  const box = $('#w-banks');
  const addRow = (n = '', v = '') => { const d = document.createElement('div'); d.className = 'grid2';
    d.innerHTML = `<input class="inp" placeholder="Bank name, e.g. Commercial Bank" value="${esc(n)}" data-bn><input class="inp num" inputmode="decimal" placeholder="Balance" value="${esc(v)}" data-bv>`; box.appendChild(d); };
  addRow(); addRow();
  $('#w-addbank').onclick = () => addRow();
  $('#w-sample').onclick = () => { S = sampleBook(); save(); go('dashboard'); toast('Sample data loaded — delete it in Settings when you are ready'); };
  $('#w-cloud')?.addEventListener('click', () => Cloud.signInModal());
  $('#w-restore').onclick = () => { const f = $('#w-file'); f.onchange = () => restoreFile(f.files[0], true); f.click(); };
  $('#w-start').onclick = () => {
    const b = blankBook($('#w-name').value.trim());
    b.accounts[0].opening = r2(parseNum($('#w-cash').value));
    $$('#w-banks .grid2').forEach(r => { const n = $('[data-bn]', r).value.trim(); if (n) b.accounts.push({id: 'ban-' + uid(), name: n, type: 'bank', opening: r2(parseNum($('[data-bv]', r).value))}); });
    S = b; save(); go('dashboard'); toast('Your books are ready — add your first entry with + New entry');
  };
}
