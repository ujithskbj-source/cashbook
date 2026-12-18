/* Cashbook — budget planner and budget vs actual */
'use strict';

function budgetRow(y, id) { return (S.budgets[y]?.[id]) || Array(12).fill(0); }
function setBudget(y, id, mi, v) { S.budgets[y] ||= {}; S.budgets[y][id] ||= Array(12).fill(0); S.budgets[y][id][mi] = r2(v); }
function yearActual(id, y) { return movement(id, `${y}-01-01`, `${y}-12-31`); }

function budgetView() {
  const tabs = `<div class="tabs"><button class="${ui.budgetTab === 'plan' ? 'on' : ''}" data-act="btab" data-v="plan">Plan budget</button><button class="${ui.budgetTab === 'var' ? 'on' : ''}" data-act="btab" data-v="var">Budget vs Actual</button></div>`;
  return ui.budgetTab === 'var' ? varianceView(tabs) : planView(tabs);
}

/* ---------- Plan ---------- */
function planView(tabs) {
  const y = String(ui.budgetYear), py = String(+y - 1);
  const inc = accts('income'), exp = accts('expense').filter(a => !a.system || S.budgets[y]?.[a.id]);
  const tot = list => Array.from({length: 12}, (_, i) => list.reduce((s, a) => s + +budgetRow(y, a.id)[i], 0));
  const ti = tot(inc), te = tot(exp), sum = a => a.reduce((s, v) => s + v, 0);
  const TI = sum(ti), TE = sum(te);
  const yrs = [+today().slice(0, 4) - 1, +today().slice(0, 4), +today().slice(0, 4) + 1];
  // a main account with sub accounts is a subtotal row; you plan each sub account (and the main account's own "general" part, if it has one)
  const hasBudget = a => budgetRow(y, a.id).some(v => +v);
  const block = (label, list, totals, totLabel) => `
    <tr class="grp"><th class="lbl" colspan="15" style="text-align:left">${label} · ${esc(S.settings.currency)}</th></tr>
    ${treeLines(list, {general: a => hasOwn(a) || hasBudget(a)}).map(L => { const a = L.a, ind = `style="padding-left:${6 + L.depth * 16}px"`;
      if (L.par) { const tot = Array.from({length: 12}, (_, i) => L.ids.reduce((s, id) => s + +budgetRow(y, id)[i], 0));
        return `<tr class="par"><th class="lbl" ${ind}>${esc(a.name)}</th><td class="n sm">${fmt0(sumIds(L.ids, id => yearActual(id, py)))}</td>${tot.map(v => `<td class="n">${v ? fmt0(v) : ''}</td>`).join('')}<td class="n">${fmt0(sum(tot))}</td></tr>`; }
      const row = budgetRow(y, a.id), mode = modeOf(row);
      return `<tr><th class="lbl" style="font-weight:${L.depth ? 500 : 600};padding-left:${6 + L.depth * 16}px">${esc(lineName(L))}</th><td class="n sm">${fmt0(yearActual(a.id, py))}</td>
      ${row.map((v, i) => `<td class="c ${v && v !== mode ? 'diff' : ''}"><input data-k="${a.id}:${i}" value="${v ? fmt0(v) : ''}" inputmode="decimal" aria-label="${esc(aName(a.id))} ${MONTHS[i]}" placeholder="–"></td>`).join('')}
      <td class="n" style="font-weight:700">${fmt0(sum(row))}</td></tr>`; }).join('')}
    <tr class="sub"><th class="lbl">${totLabel}</th><td></td>${totals.map(v => `<td class="n">${fmt0(v)}</td>`).join('')}<td class="n">${fmt0(sum(totals))}</td></tr>`;
  return head('Budget', 'Set an amount for each month — the year total adds up by itself',
    `${tabs}<select class="sel" data-set="budgetYear" aria-label="Year">${yrs.map(v => `<option value="${v}" ${v === +y ? 'selected' : ''}>Year: ${v}</option>`).join('')}</select>`) +
  `<div class="tools">
     <button class="btn sm" data-act="copy-actuals">Copy ${py} actuals</button>
     <button class="btn sm" data-act="copy-budget">Copy ${py} budget</button>
     <button class="btn sm" data-act="spread">Enter a yearly amount → spread over 12 months</button>
     <button class="btn sm" data-act="increase">Increase all by %</button>
     ${S.budgets[y] ? `<button class="btn sm danger" data-act="clear-budget">Clear the ${y} budget</button>` : ''}
   </div>
   <section class="row">
     <div class="card kpi"><span class="l">Budgeted income · ${y}</span><span class="v num">${fmt(TI)}</span></div>
     <div class="card kpi"><span class="l">Budgeted expenses · ${y}</span><span class="v num">${fmt(TE)}</span></div>
     <div class="card kpi"><span class="l">Planned surplus · ${y}</span><span class="v num ${TI - TE < 0 ? 'bad' : ''}">${fmt(TI - TE)}</span><span class="s muted">${TI ? Math.round((TI - TE) / TI * 100) + '% of income' : '—'}</span></div>
   </section>
   <section class="card"><div class="tw"><table class="t bgrid"><thead><tr><th class="lbl" style="text-align:left">Category</th><th class="n">${py} actual</th>${MONTHS.map(m => `<th class="n">${m}</th>`).join('')}<th class="n">Year ${y}</th></tr></thead><tbody>
     ${block('INCOME', inc, ti, 'Total income')}
     ${block('EXPENSES', exp, te, 'Total expenses')}
     <tr class="tot"><th class="lbl">Planned surplus</th><td></td>${ti.map((v, i) => `<td class="n ${v - te[i] < 0 ? 'bad' : ''}">${fmt0(v - te[i])}</td>`).join('')}<td class="n">${fmt0(TI - TE)}</td></tr>
   </tbody></table></div>
   <p class="muted" style="margin:0;font-size:12px">Highlighted months differ from the usual amount — e.g. school costs in January, Avurudu in April, the festive season in December. Click any cell to change it; Tab moves to the next month.</p></section>`;
}
function modeOf(row) { const c = {}; let best = 0, m = 0; row.forEach(v => { c[v] = (c[v] || 0) + 1; if (c[v] > best) { best = c[v]; m = v; } }); return m; }
AFTER.budget = () => {
  $$('.bgrid input[data-k]').forEach(el => {
    el.addEventListener('focus', () => { el.value = el.value.replace(/,/g, ''); el.select(); });
    el.addEventListener('change', () => {
      const [id, mi] = el.dataset.k.split(':');
      setBudget(String(ui.budgetYear), id, +mi, parseNum(el.value)); save();
      setTimeout(() => { const k = document.activeElement?.dataset?.k, y = window.scrollY, sx = $('.bgrid')?.closest('.tw')?.scrollLeft;
        render(); window.scrollTo(0, y); const tw = $('.bgrid')?.closest('.tw'); if (tw && sx != null) tw.scrollLeft = sx;
        if (k) $(`.bgrid input[data-k="${k}"]`)?.focus(); }, 0);
    });
    el.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); el.blur(); } });
  });
};
Object.assign(ACTIONS, {
  btab: d => { ui.budgetTab = d.v; render(); },
  'copy-actuals': () => {
    const y = String(ui.budgetYear), py = String(+y - 1);
    confirmBox(`Copy ${py} actuals into the ${y} budget?`, `Each month of ${y} gets what you actually earned and spent in the same month of ${py}, rounded to the nearest 100. Existing ${y} amounts are replaced.`, 'Copy actuals', () => {
      accts('income', 'expense').forEach(a => { for (let i = 0; i < 12; i++) { const m = `${py}-${p2(i + 1)}`; setBudget(y, a.id, i, Math.round(movement(a.id, ...periodRange(m)) / 100) * 100); } });
      save(); toast('Copied'); render(); }, false);
  },
  'copy-budget': () => {
    const y = String(ui.budgetYear), py = String(+y - 1);
    if (!S.budgets[py]) return toast(`There is no ${py} budget to copy`);
    confirmBox(`Copy the ${py} budget into ${y}?`, `Existing ${y} amounts are replaced.`, 'Copy budget', () => { S.budgets[y] = JSON.parse(JSON.stringify(S.budgets[py])); save(); render(); }, false);
  },
  'clear-budget': () => {
    const y = String(ui.budgetYear);
    confirmBox(`Clear the ${y} budget?`, `Every budget amount for ${y} is removed. You can undo this for a few seconds afterwards.`, 'Clear budget', () => undoable(`${y} budget cleared`, () => { delete S.budgets[y]; }));
  },
  spread: () => {
    openModal(`<div class="mh"><h3>Spread a yearly amount</h3><button class="x" data-close>×</button></div>
      <div class="mb"><div class="fld"><label for="sp-c">Category</label><select id="sp-c" class="sel"><optgroup label="Income">${acctOptions(accts('income'))}</optgroup><optgroup label="Expenses">${acctOptions(accts('expense'))}</optgroup></select></div>
      <div class="fld"><label for="sp-v">Yearly amount for ${ui.budgetYear}</label><input id="sp-v" class="inp num" inputmode="decimal" autofocus></div>
      <p class="muted" style="margin:0;font-size:13px">Split evenly across the 12 months (rounded; any remainder goes in December).</p></div>
      <div class="mf"><div class="r"><button class="btn" data-close>Cancel</button><button class="btn pri" id="sp-ok">Spread</button></div></div>`);
    $('#sp-ok').onclick = () => {
      const v = parseNum($('#sp-v').value), id = $('#sp-c').value, each = Math.floor(v / 12);
      for (let i = 0; i < 12; i++) setBudget(String(ui.budgetYear), id, i, i === 11 ? v - each * 11 : each);
      save(); closeModal(); render();
    };
  },
  increase: () => {
    openModal(`<div class="mh"><h3>Increase all amounts</h3><button class="x" data-close>×</button></div>
      <div class="mb"><div class="fld"><label for="in-p">Percentage (use a minus sign to reduce)</label><input id="in-p" class="inp num" inputmode="decimal" placeholder="e.g. 5" autofocus></div>
      <div class="fld"><label for="in-w">Apply to</label><select id="in-w" class="sel"><option value="expense">Expenses only</option><option value="income">Income only</option><option value="both">Income and expenses</option></select></div></div>
      <div class="mf"><div class="r"><button class="btn" data-close>Cancel</button><button class="btn pri" id="in-ok">Apply</button></div></div>`);
    $('#in-ok').onclick = () => {
      const p = parseNum($('#in-p').value), w = $('#in-w').value, y = String(ui.budgetYear);
      const list = w === 'both' ? accts('income', 'expense') : accts(w);
      list.forEach(a => budgetRow(y, a.id).forEach((v, i) => setBudget(y, a.id, i, Math.round(v * (1 + p / 100) / 100) * 100)));
      save(); closeModal(); toast(`Changed by ${p}%`); render();
    };
  },
});

/* ---------- Budget vs Actual ---------- */
function varianceData(mode, m) {
  const y = m.slice(0, 4);
  const [fromM, toM] = mode === 'ytd' ? [`${y}-01`, m] : [m, m];
  const from = `${fromM}-01`, to = monthEnd(toM);
  const B = id => budgetRange(id, fromM, toM), A = id => movement(id, from, to);
  // one row per account in tree order; a main account's row adds up its sub accounts (par), so totals use the top rows only
  const rows = list => treeLines(list, {general: a => !!(B(a.id) || A(a.id))}).map(L => ({a: L.a, name: lineName(L), depth: L.depth, par: L.par, b: sumIds(L.ids, B), act: sumIds(L.ids, A)})).filter(r => r.b || r.act);
  return {from, to, fromM, toM, inc: rows(allAccts('income')), exp: rows(allAccts('expense'))};
}
const topRows = rows => rows.filter(r => !r.depth);
function varRow(r, isInc) {
  const v = r2(r.act - r.b), adverse = isInc ? v < 0 : v > 0, pct = r.b ? Math.abs(v) / r.b * 100 : null;
  const ach = r.b ? r.act / r.b * 100 : null;
  return {v, adverse, pct, ach, tag: !v ? '' : adverse ? 'A' : 'F'};
}
function varianceView(tabs) {
  const mode = ui.varMode, m = ui.varMonth, D = varianceData(mode, m);
  const sum = (l, k) => r2(topRows(l).reduce((s, r) => s + r[k], 0));
  const TI = {b: sum(D.inc, 'b'), act: sum(D.inc, 'act')}, TE = {b: sum(D.exp, 'b'), act: sum(D.exp, 'act')};
  const NP = r2(TI.b - TE.b), NA = r2(TI.act - TE.act);
  const per = mode === 'ytd' ? `${MONTHS[+D.fromM.slice(5) - 1]}–${MONTHS[+D.toM.slice(5) - 1]} ${m.slice(0, 4)}` : MONTHS_L[+m.slice(5) - 1];
  const yD = varianceData('ytd', m), yE = {b: sum(yD.exp, 'b'), act: sum(yD.exp, 'act')};
  const kpi = (label, act, b, isInc, planWord = 'Budget') => { const v = r2(act - b), adv = isInc ? v < 0 : v > 0;
    return `<div class="card kpi"><span class="l">${label}</span><span class="v num">${fmt(act)}</span><span class="s muted">${planWord} ${fmt(b)}</span>
      <span class="s ${!v ? 'muted' : adv ? 'bad' : 'acc'}">${!v ? 'On budget' : `${fmt0(Math.abs(v))} ${isInc ? (v < 0 ? 'below' : 'above') : (v > 0 ? 'over' : 'under')} ${planWord.toLowerCase()} · ${adv ? 'Adverse' : 'Favourable'}`}</span></div>`; };
  const table = (label, rows, isInc, T) => `
    <thead><tr><th>${label} · ${esc(S.settings.currency)}</th><th class="n">Budget</th><th class="n">Actual</th><th class="n">Variance</th><th class="n">Var %</th><th class="n">${isInc ? 'Achieved' : 'Used'}</th><th class="hide-m" style="width:120px"></th></tr></thead><tbody>
    ${rows.map(r => { const x = varRow(r, isInc);
      return `<tr class="${r.par ? 'par' : ''}"><th style="font-weight:${r.depth && !r.par ? 500 : 600};padding-left:${(r.depth ? 6 : 0) + r.depth * 16}px">${esc(r.name)}</th><td class="n">${fmt(r.b)}</td><td class="n">${fmt(r.act)}</td>
      <td class="n ${x.tag === 'A' ? 'bad' : x.tag === 'F' ? 'acc' : ''}">${x.v ? fmt0(Math.abs(x.v)) + ' ' + x.tag : '0'}</td><td class="n">${x.pct == null ? '—' : x.pct.toFixed(1) + '%'}</td>
      <td class="n">${x.ach == null ? '—' : (Math.round(x.ach * 10) / 10) + '%'}</td>
      <td class="hide-m"><div class="bar"><i class="${!isInc && x.ach > 100 ? 'over' : ''}" style="width:${Math.min(100, x.ach || 0)}%"></i></div></td></tr>`; }).join('')}
    ${(() => { const x = varRow(T, isInc); return `<tr class="sub"><th>Total ${label.toLowerCase()}</th><td class="n">${fmt(T.b)}</td><td class="n">${fmt(T.act)}</td><td class="n ${x.tag === 'A' ? 'bad' : x.tag === 'F' ? 'acc' : ''}">${x.v ? fmt0(Math.abs(x.v)) + ' ' + x.tag : '0'}</td><td class="n">${x.pct == null ? '—' : x.pct.toFixed(1) + '%'}</td><td class="n">${x.ach == null ? '—' : Math.round(x.ach) + '%' + (isInc ? '' : ' used')}</td><td class="hide-m"></td></tr>`; })()}
    </tbody>`;
  // narrative
  const leaf = l => l.filter(r => !r.par);   // name the categories themselves, not their main-account subtotals
  const over = leaf(D.exp).map(r => ({r, x: varRow(r, false)})).filter(o => o.x.tag === 'A').sort((a, b) => b.x.v - a.x.v);
  const under = leaf(D.exp).map(r => ({r, x: varRow(r, false)})).filter(o => o.x.tag === 'F').sort((a, b) => a.x.v - b.x.v);
  const incBad = leaf(D.inc).map(r => ({r, x: varRow(r, true)})).filter(o => o.x.tag === 'A');
  const parts = [];
  if (over.length) parts.push(over.slice(0, 2).map(o => `<b>${esc(aName(o.r.a.id))}</b> ran <span class="bad">${fmt0(o.x.v)} over</span>`).join(' and ') + '.');
  if (under.length) parts.push(under.slice(0, 2).map(o => `<b>${esc(aName(o.r.a.id))}</b> came in <span class="acc">${fmt0(-o.x.v)} under</span>`).join(' and ') + '.');
  if (incBad.length) parts.push(incBad.map(o => `<b>${esc(aName(o.r.a.id))}</b> was ${fmt0(-o.x.v)} below the plan`).join(', ') + '.');
  const noBudget = !TE.b && !TI.b;
  return head('Budget', 'How each month went against the plan',
    `${tabs}<div class="tabs"><button class="${mode === 'month' ? 'on' : ''}" data-act="vmode" data-v="month">Month</button><button class="${mode === 'ytd' ? 'on' : ''}" data-act="vmode" data-v="ytd">Year to date</button></div>${monthSelect('varMonth', m)}
     <button class="btn" data-act="open-report" data-r="bva" data-p="${m}">Report / Excel</button>`) +
  (noBudget ? `<section class="card"><div class="empty">No budget set for ${m.slice(0, 4)}. <button class="link" data-act="btab" data-v="plan">Plan your budget →</button></div></section>` : '') +
  `<section class="row">
    ${kpi(`Expenses · ${per}`, TE.act, TE.b, false)}
    ${kpi(`Income · ${per}`, TI.act, TI.b, true)}
    ${kpi(`Net surplus · ${per}`, NA, NP, true, 'Plan')}
    ${mode === 'month' ? kpi(`Expenses · Jan–${MONTHS[+m.slice(5) - 1]} ${m.slice(0, 4)}`, yE.act, yE.b, false) : ''}
  </section>
  <section class="card"><div class="tw"><table class="t">
    ${table('INCOME', D.inc, true, TI)}
    ${table('EXPENSES', D.exp, false, TE)}
    <tbody><tr class="tot"><th>Net surplus</th><td class="n">${fmt(NP)}</td><td class="n">${fmt(NA)}</td>
      <td class="n ${NA < NP ? 'bad' : 'acc'}">${NA === NP ? '0' : fmt0(Math.abs(NA - NP)) + (NA < NP ? ' A' : ' F')}</td><td class="n">${NP ? (Math.abs(NA - NP) / Math.abs(NP) * 100).toFixed(1) + '%' : '—'}</td>
      <td class="n" colspan="2" style="text-align:left;padding-left:12px">${NP ? Math.round(NA / NP * 100) + '% of planned saving' : ''}</td></tr></tbody>
  </table></div></section>
  ${parts.length ? `<section class="card"><h2>Where ${per} went off plan</h2><p style="margin:0;line-height:1.6">${parts.join(' ')}</p>
    <p class="muted" style="margin:0;font-size:12px">A = adverse, worse than budget · F = favourable, better than budget · Var % = variance ÷ budget</p></section>` : ''}`;
}
ACTIONS.vmode = d => { ui.varMode = d.v; render(); };
