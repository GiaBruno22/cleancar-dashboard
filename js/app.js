import { readWorkbook } from './xlsx-reader.js';
import { parseSite, PL_LABELS } from './parse.js';
import { defaultAssumptions, calcWACC, forecast, historicalCF, workingCapital, ratios, recommendations, fmt$, pct, MARKET_DEFAULTS } from './model.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let site = null, A = null, defaults = null, tab = 'overview';

// ---------------------------------------------------------------- slider spec
const P = (v) => pct(v, 1), D = (v) => v.toFixed(1) + ' d', N = (v) => String(Math.round(v)), M = (v) => fmt$(v);
const GROUPS = [
  { id: 'growth', title: 'Growth', tabs: ['overview', 'forecast'], items: [
    ['volGrowth', 'Car volume growth', -0.1, 0.25, 0.005, P],
    ['priceGrowth', 'Revenue per car growth', -0.05, 0.1, 0.005, P],
    ['years', 'Forecast years', 1, 5, 1, N],
  ] },
  { id: 'costs', title: 'Costs & capital spending (% of revenue)', tabs: ['overview', 'forecast'], items: [
    ['laborPct', 'Labor', 0.1, 0.6, 0.0025, P],
    ['materialsPct', 'Chemicals & supplies', 0, 0.15, 0.001, P],
    ['opexPct', 'Site operating expenses', 0.05, 0.4, 0.0025, P],
    ['gaPct', 'G&A incl. allocated overhead', 0.02, 0.3, 0.0025, P],
    ['daRate', 'Depreciation (% of beginning net PP&E)', 0, 0.15, 0.001, P],
    ['capexPct', 'Capital spending', 0, 0.6, 0.005, P],
    ['interestRate', 'Interest rate on debt', 0.03, 0.15, 0.001, P],
    ['forecastTax', 'Income tax rate (LLC pass-through = 0)', 0, 0.35, 0.005, P],
    ['payout', 'Owner distributions (% of profit)', 0, 1, 0.05, P],
  ] },
  { id: 'wc', title: 'Working capital targets', tabs: ['overview', 'forecast', 'wc'], items: [
    ['dso', 'DSO (days of revenue)', 0, 30, 0.1, D],
    ['dio', 'DIO (days of cost of sales)', 0, 90, 0.5, D],
    ['dpo', 'DPO (days of cost of sales)', -30, 90, 0.5, D],
    ['cashPct', 'Operating cash (% of revenue)', 0, 0.2, 0.0025, P],
    ['prepaidPct', 'Prepaids (% of revenue)', 0, 0.1, 0.001, P],
    ['ccPct', 'Credit cards payable (% of revenue)', -0.3, 0.2, 0.0025, P],
    ['accruedPct', 'Accrued liabilities (% of revenue)', 0, 0.15, 0.001, P],
    ['deferredPct', 'Deferred revenue (% of revenue)', 0, 0.15, 0.001, P],
  ] },
  { id: 'wacc', title: 'Cost of capital', tabs: ['overview', 'wacc'], items: [
    ['rf', 'Risk-free rate (10-yr Treasury)', 0.02, 0.07, 0.0005, (v) => pct(v, 2)],
    ['mrp', 'Market risk premium', 0.03, 0.08, 0.0005, (v) => pct(v, 2)],
    ['taxRate', 'Marginal tax rate (shield & Hamada)', 0, 0.4, 0.005, P],
    ['sizePremium', 'Private-company / size premium', 0, 0.08, 0.0025, P],
    ['targetDV', 'Target debt / value', 0, 0.9, 0.005, P],
    ['bondPrice', 'Debt price (per 100 face)', 70, 120, 0.5, (v) => v.toFixed(1)],
    ['bondCoupon', 'Debt coupon rate', 0.03, 0.15, 0.001, (v) => pct(v, 2)],
    ['bondYears', 'Years to maturity', 1, 30, 1, N],
  ] },
  { id: 'credit', title: 'Benchmarks & credit policy', tabs: ['wc'], items: [
    ['benchDSO', 'Benchmark DSO', 0, 30, 0.1, D],
    ['benchDIO', 'Benchmark DIO', 0, 60, 0.1, D],
    ['benchDPO', 'Benchmark DPO', 0, 90, 0.1, D],
    ['newDSO', 'Proposed DSO on credit sales', 0, 120, 1, D],
    ['salesChange', 'Change in credit sales', -0.3, 0.5, 0.01, P],
    ['badDebtOld', 'Bad debts now (% of credit sales)', 0, 0.1, 0.0025, P],
    ['badDebtNew', 'Bad debts under new policy', 0, 0.1, 0.0025, P],
  ] },
];

const TABS = [
  ['overview', 'Overview'], ['wacc', 'Cost of capital'], ['forecast', 'Forecast & EFN'], ['wc', 'Working capital'], ['statements', 'Historical statements'], ['checks', 'Data checks'],
];

// ---------------------------------------------------------------- loading
async function loadFile(file) {
  const err = $('loadError');
  err.hidden = true;
  try {
    if (!/\.xlsx$/i.test(file.name)) throw new Error('Please choose an Excel .xlsx workbook.');
    const buf = await file.arrayBuffer();
    const wb = await readWorkbook(buf);
    site = parseSite(wb);
    defaults = defaultAssumptions(site);
    defaults.targetDV = calcWACC({ ...defaults, targetDV: null }).compDV;
    A = structuredClone(defaults);
    $('landing').hidden = true; $('app').hidden = false;
    $('clearBtn').hidden = false; $('printBtn').hidden = false;
    $('siteTitle').textContent = `${site.title} · ${site.py.label} and ${site.cy.label}`;
    renderSidebar(); renderTabs(); render();
  } catch (e) {
    console.error(e);
    err.textContent = 'Could not read this workbook: ' + e.message;
    err.hidden = false;
    $('landing').hidden = false; $('app').hidden = true;
  }
}

function clearData() {
  site = null; A = null; defaults = null;
  $('view').innerHTML = ''; $('sidebar').innerHTML = ''; $('warnings').innerHTML = '';
  $('app').hidden = true; $('landing').hidden = false;
  $('clearBtn').hidden = true; $('printBtn').hidden = true;
  $('siteTitle').textContent = 'Upload a site workbook to begin';
  $('fileInput').value = '';
}

// ---------------------------------------------------------------- sidebar
function renderSidebar() {
  const sb = $('sidebar');
  let html = '<div class="sb-head"><span>Assumptions</span><button class="btn small ghost" id="resetBtn">Reset to actuals</button></div>';
  for (const g of GROUPS) {
    const open = g.tabs.includes(tab) ? ' open' : '';
    html += `<details class="group" data-group="${g.id}"${open}><summary>${esc(g.title)}</summary>`;
    for (const [key, label, min, max, step, f] of g.items) {
      const v = A[key];
      const lo = Math.min(min, defaults[key]), hi = Math.max(max, defaults[key]);
      html += `<div class="slider"><label for="s_${key}"><span>${esc(label)}</span><output id="o_${key}">${esc(f(v))}</output></label>
        <input type="range" id="s_${key}" data-key="${key}" min="${lo}" max="${hi}" step="${step}" value="${v}">
        <div class="slider-foot"><span>actual/default ${esc(f(defaults[key]))}</span></div></div>`;
    }
    html += '</details>';
  }
  sb.innerHTML = html;
  sb.querySelectorAll('input[type=range]').forEach((el) => el.addEventListener('input', () => {
    const k = el.dataset.key;
    A[k] = parseFloat(el.value);
    const spec = GROUPS.flatMap((g) => g.items).find((i) => i[0] === k);
    $('o_' + k).textContent = spec[5](A[k]);
    render();
  }));
  $('resetBtn').addEventListener('click', () => { A = structuredClone(defaults); renderSidebar(); render(); });
}

function renderTabs() {
  $('tabs').innerHTML = TABS.map(([id, t]) => `<button class="tab${id === tab ? ' active' : ''}" data-tab="${id}">${t}</button>`).join('');
  $('tabs').querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
    tab = b.dataset.tab; renderTabs();
    document.querySelectorAll('#sidebar details.group').forEach((d) => { const g = GROUPS.find((x) => x.id === d.dataset.group); d.open = g.tabs.includes(tab); });
    render();
  }));
}

// ---------------------------------------------------------------- helpers
const card = (label, value, sub = '', cls = '') => `<div class="kpi ${cls}"><div class="kpi-label">${esc(label)}</div><div class="kpi-value">${value}</div><div class="kpi-sub">${sub}</div></div>`;
const neg = (v) => (v < 0 ? ' neg' : '');
function table(headers, rows, opts = {}) {
  let h = `<div class="table-wrap"><table class="${opts.cls || ''}"><thead><tr>${headers.map((x, i) => `<th${i ? ' class="num"' : ''}>${x}</th>`).join('')}</tr></thead><tbody>`;
  for (const r of rows) {
    if (r.section) { h += `<tr class="section"><td colspan="${headers.length}">${esc(r.section)}</td></tr>`; continue; }
    const cls = r.total ? ' class="total"' : r.sub ? ' class="sub"' : '';
    h += `<tr${cls}>${r.cells.map((c, i) => (i ? `<td class="num${typeof c === 'number' ? neg(c) : ''}">${typeof c === 'number' ? (r.fmt || fmt$)(c) : c}</td>` : `<td>${esc(c)}</td>`)).join('')}</tr>`;
  }
  return h + '</tbody></table></div>';
}

function barChart(series, labels, opts = {}) {
  // series: [{name, values, cls}] ; grouped bars, SVG, no inline styles (CSP)
  const W = opts.w || 640, H = opts.h || 220, padL = 56, padB = 34, padT = 12;
  const all = series.flatMap((s) => s.values).concat([0]);
  const max = Math.max(...all), min = Math.min(...all);
  const span = max - min || 1;
  const y = (v) => padT + (max - v) / span * (H - padT - padB);
  const n = labels.length, gw = (W - padL - 8) / n, bw = Math.max(2, (gw * 0.8) / series.length);
  let s = `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="${esc(opts.title || 'chart')}">`;
  for (let i = 0; i <= 4; i++) { const v = min + span * i / 4; s += `<line x1="${padL}" x2="${W - 4}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${padL - 6}" y="${y(v) + 4}" class="axis" text-anchor="end">${esc(opts.fmt ? opts.fmt(v) : Math.round(v).toLocaleString())}</text>`; }
  labels.forEach((l, i) => {
    series.forEach((se, j) => { const v = se.values[i] || 0; const x = padL + i * gw + gw * 0.1 + j * bw; s += `<rect x="${x}" y="${Math.min(y(v), y(0))}" width="${bw - 1}" height="${Math.abs(y(v) - y(0))}" class="${se.cls}"><title>${esc(se.name)} ${esc(l)}: ${esc(opts.fmt ? opts.fmt(v) : Math.round(v).toLocaleString())}</title></rect>`; });
    if (n <= 14 || i % 2 === 0) s += `<text x="${padL + i * gw + gw / 2}" y="${H - padB + 14}" class="axis" text-anchor="middle">${esc(l)}</text>`;
  });
  s += `<line x1="${padL}" x2="${W - 4}" y1="${y(0)}" y2="${y(0)}" class="zero"/>`;
  s += '</svg>';
  s += `<div class="legend">${series.map((se) => `<span><i class="${se.cls}"></i>${esc(se.name)}</span>`).join('')}</div>`;
  return s;
}

// ---------------------------------------------------------------- render
function render() {
  if (!site) return;
  const w = calcWACC(A);
  const fc = forecast(site, A);
  const wc = workingCapital(site, A, w.wacc);
  const hcf = historicalCF(site);
  $('warnings').innerHTML = site.warnings.map((x) => `<div class="note">${esc(x)}</div>`).join('');
  const views = { overview, wacc: waccView, forecast: forecastView, wc: wcView, statements: statementsView, checks: checksView };
  $('view').innerHTML = views[tab]({ w, fc, wc, hcf });
  if (tab === 'wacc') bindComps();
}

function overview({ w, fc, wc }) {
  const y = site.cy, p = site.py, r = ratios(y);
  const f1 = fc[0];
  const roic = y.ebit * (1 - A.taxRate) / ((y.bs.debt || 0) + y.bs.equity || 1);
  const recs = recommendations(site, A, w, wc, fc);
  let h = `<h2>${esc(site.title)}: ${esc(y.label)} at a glance</h2><div class="kpis">`;
  h += card('Revenue', fmt$(y.revenue), `${esc(p.label)}: ${fmt$(p.revenue)}`);
  h += card('EBITDA', fmt$(y.ebitda), `${pct(r.ebitdaMargin)} margin`, y.ebitda < 0 ? 'bad' : '');
  h += card('Net income', fmt$(y.ni), `${pct(r.netMargin)} of revenue`, y.ni < 0 ? 'bad' : 'good');
  h += card('Cars washed', y.cars.toLocaleString(), `${fmt$(r.revPerCar, 2)} revenue per car`);
  h += card('WACC', pct(w.wacc, 2), `cost of equity ${pct(w.re, 2)}, debt ${pct(w.rdAfter, 2)} after tax`);
  h += card(`EFN ${f1.label}`, fmt$(f1.efn), f1.efn > 0 ? 'external funds needed' : 'surplus funds', f1.efn > 0 ? 'bad' : 'good');
  h += card('Free cash flow ' + f1.label, fmt$(f1.fcf), `NOPAT ${fmt$(f1.nopat)}`, f1.fcf < 0 ? 'bad' : '');
  h += card('Cash conversion cycle', wc.ccc.toFixed(1) + ' days', `benchmark ${wc.benchCCC.toFixed(1)} days`);
  h += '</div>';
  h += `<div class="grid2"><div class="panel"><h3>Monthly cars washed</h3>${barChart([
    { name: 'Site cars', values: site.months.map((m) => m.siteCars), cls: 's1' },
  ], site.months.map((m) => m.month.replace(/ 20(\d\d)/, " '$1")), { title: 'Monthly car counts' })}</div>`;
  h += `<div class="panel"><h3>Forecast</h3>${barChart([
    { name: 'Revenue', values: [y.revenue, ...fc.map((f) => f.revenue)], cls: 's1' },
    { name: 'EBITDA', values: [y.ebitda, ...fc.map((f) => f.ebitda)], cls: 's2' },
    { name: 'Net income', values: [y.ni, ...fc.map((f) => f.ni)], cls: 's3' },
  ], [y.label, ...fc.map((f) => f.label)], { fmt: (v) => '$' + Math.round(v / 1000) + 'k', title: 'Forecast' })}</div></div>`;
  h += `<div class="panel"><h3>Return vs. cost of capital</h3><p>Return on invested capital (EBIT after tax ÷ debt + equity) is <b>${pct(roic)}</b> against a WACC of <b>${pct(w.wacc)}</b>, an economic profit of <b class="${neg(roic - w.wacc)}">${fmt$((roic - w.wacc) * ((y.bs.debt || 0) + y.bs.equity))}</b> a year.</p></div>`;
  h += `<div class="panel"><h3>Recommendations</h3><ol class="recs">${recs.map((x) => `<li><b>${esc(x.title)}.</b> ${esc(x.text)} <span class="impact">Impact: ${fmt$(x.impact)} ${esc(x.unit)}</span></li>`).join('')}</ol><p class="muted">Recommendations update with the sliders.</p></div>`;
  return h;
}

function waccView({ w }) {
  let h = '<h2>Cost of capital</h2><div class="kpis">';
  h += card('WACC (CleanCar, private)', pct(w.wacc, 2), `${pct(w.dv)} debt / ${pct(1 - w.dv)} equity`);
  h += card('Cost of equity', pct(w.re, 2), `CAPM: ${pct(A.rf, 2)} + ${w.bl.toFixed(2)} × ${pct(A.mrp, 2)}${A.sizePremium ? ' + ' + pct(A.sizePremium, 2) : ''}`);
  h += card('Pre-tax cost of debt (YTM)', pct(w.rd, 2), `after tax ${pct(w.rdAfter, 2)}`);
  h += card('Unlevered beta', w.bu.toFixed(3), `relevered ${w.bl.toFixed(3)} at D/E ${w.de.toFixed(2)}`);
  h += '</div>';
  h += `<div class="panel"><h3>1. Pure-play comparables, unlevered with Hamada</h3><p class="muted">β<sub>U</sub> = β<sub>L</sub> ÷ [1 + (1 − t) × D/E]. Edit the cells to change the comparables; amounts in $ millions.</p>
  <div class="table-wrap"><table class="comps"><thead><tr><th>Use</th><th>Company</th><th class="num">Levered β</th><th class="num">Debt</th><th class="num">Market equity</th><th class="num">Tax rate</th><th class="num">D/E</th><th class="num">D/V</th><th class="num">Unlevered β</th></tr></thead><tbody>`;
  A.comps.forEach((c, i) => {
    const row = w.rows.find((r) => r.name === c.name);
    h += `<tr><td><input type="checkbox" data-i="${i}" data-f="on" ${c.on ? 'checked' : ''}></td><td><input type="text" data-i="${i}" data-f="name" value="${esc(c.name)}"></td>
      <td class="num"><input type="number" step="0.01" data-i="${i}" data-f="beta" value="${c.beta}"></td>
      <td class="num"><input type="number" step="1" data-i="${i}" data-f="debt" value="${c.debt}"></td>
      <td class="num"><input type="number" step="1" data-i="${i}" data-f="equity" value="${c.equity}"></td>
      <td class="num"><input type="number" step="0.005" data-i="${i}" data-f="tax" value="${c.tax}"></td>
      <td class="num">${row ? row.de.toFixed(2) : '–'}</td><td class="num">${row ? pct(row.dv) : '–'}</td><td class="num">${row ? row.bu.toFixed(3) : '–'}</td></tr>`;
  });
  h += `<tr class="total"><td></td><td>Average</td><td></td><td></td><td></td><td></td><td></td><td class="num">${pct(w.compDV)}</td><td class="num">${w.bu.toFixed(3)}</td></tr></tbody></table></div>
  <button class="btn small" id="addComp">Add comparable</button></div>`;
  h += `<div class="grid2"><div class="panel"><h3>2. Relever at CleanCar's target structure</h3>
    <p>β<sub>L</sub> = ${w.bu.toFixed(3)} × [1 + (1 − ${pct(A.taxRate)}) × ${w.de.toFixed(2)}] = <b>${w.bl.toFixed(3)}</b></p>
    <p>Cost of equity = ${pct(A.rf, 2)} + ${w.bl.toFixed(3)} × ${pct(A.mrp, 2)}${A.sizePremium ? ' + ' + pct(A.sizePremium, 2) + ' private premium' : ''} = <b>${pct(w.re, 2)}</b></p>
    <p class="muted">The site's book equity is ${fmt$(site.cy.bs.equity)}, so book weights are not usable. The target D/V defaults to the comparables' average market weights (${pct(w.compDV)}).</p></div>
  <div class="panel"><h3>3. Cost of debt by yield to maturity</h3>
    <p>Price ${A.bondPrice.toFixed(1)}, coupon ${pct(A.bondCoupon, 2)}, ${A.bondYears} years, semiannual → YTM <b>${pct(w.rd, 2)}</b>; after tax ${pct(w.rdAfter, 2)}.</p>
    <p class="muted">The coupon defaults to the site's effective rate: interest expense ÷ average allocated debt (${pct(defaults.bondCoupon, 2)}). The company's loans are private, so price 100 means YTM equals that rate; move the price to see how a discount or premium changes the yield.</p></div></div>`;
  h += `<div class="panel"><h3>4. WACC</h3><p>WACC = ${pct(w.dv)} × ${pct(w.rdAfter, 2)} + ${pct(1 - w.dv)} × ${pct(w.re, 2)} = <b>${pct(w.wacc, 2)}</b></p>
    ${table(['Public comparable at its own structure', 'Cost of equity', 'WACC'], w.pub.map((p) => ({ cells: [p.name, pct(p.re, 2), pct(p.wacc, 2)] })))}
    <p class="muted">Public-company WACC uses each comparable's own levered beta and market weights with the same cost of debt; CleanCar's private WACC uses the relevered beta and target weights, plus any private-company premium from the slider.</p></div>`;
  h += `<div class="panel"><h3>Market inputs and sources</h3><ul class="sources">
    <li>Risk-free rate ${pct(MARKET_DEFAULTS.rf, 2)}: 10-year U.S. Treasury par yield, 3 Dec 2026 (U.S. Department of the Treasury daily par yield curve).</li>
    <li>Market risk premium ${pct(MARKET_DEFAULTS.mrp, 2)}: Damodaran implied equity risk premium for the S&amp;P 500 (trailing 12-month earnings, adjusted payout), 1 Dec 2026 (pages.stern.nyu.edu/~adamodar).</li>
    <li>Mister Car Wash (MCW): 5-year beta 1.29, debt $1,750m, market cap $2,340m, effective tax 26.8%, at the last trade before its May 2026 take-private by Leonard Green &amp; Partners at $7.00 a share (stockanalysis.com). Balance sheet ratios from the MCW financials workbook.</li>
    <li>Driven Brands (DRVN, car wash and auto services): 5-year beta 0.96, debt $2,220m, market cap $1,940m (stockanalysis.com, Oct 2026); tax rate assumed 25%.</li>
    <li>Marginal tax rate 25%: 21% federal plus Idaho/Utah state rate.</li></ul><p class="muted">Check each figure on the day of the demo and adjust the sliders if they have moved.</p></div>`;
  return h;
}

function bindComps() {
  document.querySelectorAll('table.comps input').forEach((el) => el.addEventListener('change', () => {
    const c = A.comps[+el.dataset.i], f = el.dataset.f;
    c[f] = f === 'on' ? el.checked : f === 'name' ? el.value : parseFloat(el.value) || 0;
    render();
  }));
  $('addComp')?.addEventListener('click', () => { A.comps.push({ name: 'New comparable', beta: 1, debt: 100, equity: 100, tax: 0.25, on: true }); render(); });
}

function forecastView({ fc, w }) {
  const y = site.cy, b = y.bs;
  const hdr = ['', esc(y.label) + ' actual', ...fc.map((f) => esc(f.label))];
  const row = (label, a, f, o = {}) => ({ cells: [label, a, ...fc.map(f)], ...o });
  let h = `<h2>Forecast and external funds needed</h2><p class="muted">Revenue grows by (1 + car volume growth) × (1 + revenue per car growth) − 1 = ${pct(fc[0].growth)} a year. Costs and balance sheet items follow the sliders; interest is charged on beginning-of-year debt including earlier EFN.</p>`;
  h += '<div class="kpis">' + fc.map((f) => card(`EFN ${f.label}`, fmt$(f.efn), f.efn > 0 ? 'new funds needed' : 'surplus', f.efn > 0 ? 'bad' : 'good')).join('') + card('Cumulative EFN', fmt$(fc[fc.length - 1].bs.efnCum), `over ${fc.length} year(s)`) + '</div>';
  h += '<div class="panel"><h3>Pro forma income statement</h3>' + table(hdr, [
    row('Revenue', y.revenue, (f) => f.revenue, { total: true }),
    row('Labor', y.cat.labor || 0, (f) => f.labor),
    row('Chemicals & supplies', y.cat.materials || 0, (f) => f.materials),
    row('Gross profit', y.grossProfit, (f) => f.grossProfit, { total: true }),
    row('Site operating expenses', y.cat.opex || 0, (f) => f.opex),
    row('G&A incl. allocated overhead', y.cat.ga || 0, (f) => f.ga),
    row('EBITDA', y.ebitda, (f) => f.ebitda, { total: true }),
    row('Depreciation', y.cat.da || 0, (f) => f.da),
    row('EBIT', y.ebit, (f) => f.ebit, { total: true }),
    row('Other income less other expense', (y.cat.other_inc || 0) - (y.cat.other_exp || 0), () => 0),
    row('Interest expense', y.cat.interest || 0, (f) => f.interest),
    row('Income tax', y.cat.tax || 0, (f) => f.tax),
    row('Net income', y.ni, (f) => f.ni, { total: true }),
  ]) + '</div>';
  h += '<div class="panel"><h3>Pro forma balance sheet</h3>' + table(hdr, [
    { section: 'Assets' },
    row('Cash', b.cash, (f) => f.bs.cash), row('Accounts receivable', b.ar, (f) => f.bs.ar), row('Inventory & supplies', b.inv, (f) => f.bs.inv), row('Prepaids', b.prepaid, (f) => f.bs.prepaid),
    row('Net property & equipment', b.netPPE, (f) => f.bs.netPPE), row('Lease & other assets', (b.rou || 0) + (b.otherAssets || 0), (f) => f.bs.rou + f.bs.otherAssets),
    row('Total assets', b.totalAssets, (f) => f.bs.totalAssets, { total: true }),
    { section: 'Liabilities & equity' },
    row('Accounts payable', b.ap, (f) => f.bs.ap), row('Credit cards payable', b.cc, (f) => f.bs.cc), row('Accrued liabilities', b.accrued, (f) => f.bs.accrued), row('Deferred revenue', b.deferred, (f) => f.bs.deferred),
    row('Lease liabilities', b.leaseLiab || 0, (f) => f.bs.leaseLiab), row('Existing debt', b.debt, (f) => f.bs.debt),
    row('EFN plug (cumulative new funding)', 0, (f) => f.bs.efnCum, { sub: true }),
    row('Total liabilities', b.totalLiab, (f) => f.bs.totalLiab, { total: true }),
    row('Equity incl. home-office funding', b.equity, (f) => f.bs.equity),
    row('Total liabilities & equity', b.totalLiab + b.equity, (f) => f.bs.totalLiab + f.bs.equity, { total: true }),
    row('Balance check (assets − L&E)', b.totalAssets - b.totalLiab - b.equity, (f) => f.balanceCheck, { sub: true }),
  ]) + '</div>';
  const hcf = historicalCF(site);
  h += '<div class="panel"><h3>Cash flow statement and free cash flow</h3>' + table(hdr, [
    { section: 'Operating activities' },
    row('Net income', y.ni, (f) => f.ni), row('Depreciation', hcf.da, (f) => f.da), row('(Increase) in net working capital', -hcf.dNWC, (f) => -f.dNWC),
    row('Cash from operations', hcf.cfo, (f) => f.cfo, { total: true }),
    { section: 'Investing activities' },
    row('Capital spending & other assets', hcf.cfi, (f) => f.cfi), row('Cash from investing', hcf.cfi, (f) => f.cfi, { total: true }),
    { section: 'Financing activities' },
    row('New funding (EFN) / change in debt', hcf.dDebt, (f) => f.efn), row('Lease liabilities, distributions, home-office & allocation changes', hcf.dLease + hcf.other, (f) => f.cff - f.efn),
    row('Cash from financing', hcf.cff, (f) => f.cff, { total: true }),
    row('Change in cash', hcf.dCash, (f) => f.dCash, { total: true }),
    { section: 'Free cash flow' },
    row('EBIT × (1 − tax)', y.ebit * (1 - A.taxRate), (f) => f.nopat), row('+ Depreciation', hcf.da, (f) => f.da), row('− Capital spending', -hcf.capex, (f) => -f.capex), row('− Increase in net working capital', -hcf.dNWC, (f) => -f.dNWC),
    row('Free cash flow', y.ebit * (1 - A.taxRate) + hcf.da - hcf.capex - hcf.dNWC, (f) => f.fcf, { total: true }),
  ]) + `<p class="muted">The actual column is derived from the two year-end balance sheets. Financing in the actual year includes changes in home-office funding and in the site's allocation share, which the workbook uses to balance the site balance sheet.</p></div>`;
  return h;
}

function wcView({ wc, w }) {
  const y = site.cy;
  let h = '<h2>Short-term asset management</h2><div class="kpis">';
  h += card('DSO', wc.dso.toFixed(1) + ' days', `benchmark ${A.benchDSO.toFixed(1)}`, wc.dso > A.benchDSO ? 'bad' : 'good');
  h += card('DIO', wc.dio.toFixed(1) + ' days', `benchmark ${A.benchDIO.toFixed(1)}`, wc.dio > A.benchDIO ? 'bad' : 'good');
  h += card('DPO', wc.dpo.toFixed(1) + ' days', `benchmark ${A.benchDPO.toFixed(1)}`, wc.dpo < A.benchDPO ? 'bad' : 'good');
  h += card('Cash conversion cycle', wc.ccc.toFixed(1) + ' days', `benchmark ${wc.benchCCC.toFixed(1)} days`, wc.ccc > wc.benchCCC ? 'bad' : 'good');
  h += '</div>';
  h += `<div class="panel"><h3>Days compared with the benchmark</h3>${barChart([
    { name: site.title, values: [wc.dso, wc.dio, wc.dpo, wc.ccc], cls: 's1' },
    { name: MARKET_DEFAULTS.bench.name, values: [A.benchDSO, A.benchDIO, A.benchDPO, wc.benchCCC], cls: 's2' },
  ], ['DSO', 'DIO', 'DPO', 'CCC'], { fmt: (v) => v.toFixed(0) + 'd', h: 200 })}
  <p class="muted">DSO = receivables ÷ revenue × 365. DIO and DPO use cost of sales (labor, chemicals and supplies). CCC = DSO + DIO − DPO. Balances are at ${esc(y.bsDate)}. Benchmark defaults: ${esc(MARKET_DEFAULTS.bench.name)} 10-K figures; adjust them in the sidebar.</p></div>`;
  h += '<div class="panel"><h3>Benchmark gaps in dollars</h3>' + table(['Item', 'Site days', 'Benchmark days', 'Cash released at benchmark', 'Yearly value at WACC'], [
    { cells: ['Receivables', wc.dso.toFixed(1), A.benchDSO.toFixed(1), fmt$(wc.relAR), fmt$(wc.relAR * w.wacc)] },
    { cells: ['Inventory & supplies', wc.dio.toFixed(1), A.benchDIO.toFixed(1), fmt$(wc.relInv), fmt$(wc.relInv * w.wacc)] },
    { cells: ['Payables', wc.dpo.toFixed(1), A.benchDPO.toFixed(1), fmt$(wc.relAP), fmt$(wc.relAP * w.wacc)] },
    { cells: ['Total', '', '', fmt$(wc.relTotal), fmt$(wc.relTotal * w.wacc)], total: true },
  ]) + `<p class="muted">At the slider targets (DSO ${A.dso.toFixed(1)}, DIO ${A.dio.toFixed(1)}, DPO ${A.dpo.toFixed(1)}) the site releases <b>${fmt$(wc.tgtTotal)}</b>, worth ${fmt$(wc.tgtTotal * w.wacc)} a year at the ${pct(w.wacc)} WACC. The same targets drive the forecast balance sheet.</p>`;
  if (wc.dpo < 0) h += `<div class="note">Accounts payable has a debit balance at year-end (${fmt$(y.bs.ap)}), so DPO is negative. This usually means vendors were prepaid or payments were posted before invoices; it ties up cash.</div>`;
  h += '</div>';
  h += `<div class="panel"><h3>Credit policy change (fleet and dealership accounts)</h3>
    <p>Credit sales ${fmt$(A.creditSales)} a year carry receivables of ${fmt$(y.bs.ar)}, a DSO on credit sales of <b>${wc.curCreditDSO.toFixed(0)} days</b>.</p>` + table(['Effect of the proposed policy', 'Per year'], [
    { cells: ['Extra contribution from sales change', wc.dContribution] },
    { cells: ['Change in bad debts', -wc.dBadDebt] },
    { cells: [`Carrying cost of receivables change (${fmt$(wc.dAR)} × ${pct(wc.v)} variable cost × ${pct(w.wacc)} WACC)`, -wc.dCarrying] },
    { cells: ['Net annual benefit', wc.creditNet], total: true },
  ]) + `<p class="muted">Set the proposed DSO, the expected change in credit sales and bad debts in the sidebar. One-time cash released by the receivables change: ${fmt$(-wc.dAR)}.</p></div>`;
  return h;
}

function statementsView() {
  const p = site.py, c = site.cy;
  const hdr = ['', esc(p.label), esc(c.label), 'Change', '% of revenue (CY)'];
  const r = (label, k, o = {}) => { const a = typeof k === 'function' ? k(p) : p.cat[k] || 0, b = typeof k === 'function' ? k(c) : c.cat[k] || 0; return { cells: [label, a, b, b - a, pct(b / c.revenue)], ...o }; };
  let h = '<h2>Historical statements (rebuilt from the ledger tabs)</h2><div class="panel"><h3>Income statement</h3>' + table(hdr, [
    r(PL_LABELS.rev_wash, 'rev_wash'), r(PL_LABELS.rev_prepaid, 'rev_prepaid'), r(PL_LABELS.rev_fleet, 'rev_fleet'), r(PL_LABELS.rev_allow, 'rev_allow'),
    r('Total revenue', (y) => y.revenue, { total: true }),
    r(PL_LABELS.labor, 'labor'), r(PL_LABELS.materials, 'materials'), r('Gross profit', (y) => y.grossProfit, { total: true }),
    r(PL_LABELS.opex, 'opex'), r('4-wall operating income', (y) => y.fourWall, { total: true }),
    r(PL_LABELS.ga, 'ga'), r('EBITDA', (y) => y.ebitda, { total: true }), r(PL_LABELS.da, 'da'), r('EBIT', (y) => y.ebit, { total: true }),
    r(PL_LABELS.other_inc, 'other_inc'), r(PL_LABELS.other_exp, 'other_exp'), r(PL_LABELS.interest, 'interest'), r(PL_LABELS.tax, 'tax'),
    r('Net income', (y) => y.ni, { total: true }),
  ]) + '</div>';
  const b = (label, k, o = {}) => { const a = typeof k === 'function' ? k(p.bs) : p.bs[k] || 0, v = typeof k === 'function' ? k(c.bs) : c.bs[k] || 0; return { cells: [label, a, v, v - a, ''], ...o }; };
  h += '<div class="panel"><h3>Balance sheet</h3>' + table(['', esc(p.bsDate), esc(c.bsDate), 'Change', ''], [
    b('Cash & deposits in transit', 'cash'), b('Accounts receivable', 'ar'), b('Inventory & site supplies', 'inv'), b('Prepaid expenses & deposits', 'prepaid'), b('Total current assets', 'totalCA', { total: true }),
    b('Land', 'land'), b('Buildings & improvements', 'bldg'), b('Equipment, signs, vehicles & other', 'equip'), b('Accumulated depreciation', 'accdep'), b('Net property & equipment', 'netPPE', { total: true }),
    b('Right-of-use & other assets', (x) => (x.rou || 0) + (x.otherAssets || 0)), b('Total assets', 'totalAssets', { total: true }),
    b('Accounts payable', 'ap'), b('Credit cards payable', 'cc'), b('Accrued liabilities & taxes', 'accrued'), b('Deferred revenue', 'deferred'), b('Operating lease liabilities', 'leaseLiab'), b('Notes payable & long-term debt', 'debt'), b('Total liabilities', 'totalLiab', { total: true }),
    b("Owners' capital, draws & APIC", 'owners'), b('Retained earnings', 're'), b('Home office / intercompany funding', 'homeOffice'), b('Total equity', 'equity', { total: true }),
  ]) + '</div>';
  const rp = ratios(p), rc = ratios(c);
  const rr = (label, k, f) => ({ cells: [label, f(rp[k]), f(rc[k]), '', ''] });
  h += '<div class="panel"><h3>Ratios and per-car metrics</h3>' + table(['', esc(p.label), esc(c.label), '', ''], [
    rr('Gross margin', 'grossMargin', pct), rr('EBITDA margin', 'ebitdaMargin', pct), rr('Net margin', 'netMargin', pct), rr('Labor % of revenue', 'laborPct', pct),
    rr('Current ratio', 'currentRatio', (v) => (Number.isFinite(v) ? v.toFixed(2) : 'n/m (payables carry debit balances)')), rr('Debt to assets', 'debtToAssets', pct), rr('Times interest earned', 'tie', (v) => v.toFixed(2) + 'x'),
    rr('Total asset turnover', 'assetTurnover', (v) => v.toFixed(2) + 'x'), rr('Fixed asset turnover', 'fixedAssetTurnover', (v) => v.toFixed(2) + 'x'), rr('Return on assets', 'roa', pct),
    rr('Revenue per car', 'revPerCar', (v) => fmt$(v, 2)), rr('Labor per car', 'laborPerCar', (v) => fmt$(v, 2)), rr('Chemicals per car', 'chemPerCar', (v) => fmt$(v, 2)), rr('EBITDA per car', 'ebitdaPerCar', (v) => fmt$(v, 2)),
  ]) + '<p class="muted">Comparable MCW ratios (FY2025): current ratio 0.32, debt to assets 58.5%, times interest earned 3.4x, total asset turnover 0.33x, net margin 9.8%.</p></div>';
  return h;
}

function checksView() {
  let h = '<h2>Data checks</h2><div class="panel"><h3>Rebuilt totals compared with the workbook</h3>';
  h += site.checks.length ? table(['Check', 'App', 'Workbook', 'Result'], site.checks.map((c) => ({ cells: [c.label, fmt$(c.mine, 2), fmt$(c.theirs, 2), c.ok ? '✔ ties' : '✖ differs'] }))) : '<p>No saved statement values to compare; figures were rebuilt from the ledger tabs.</p>';
  h += `<p class="muted">Balance sheet allocation share: ${pct(site.alloc.share0, 3)} (${esc(site.py.bsDate)}) and ${pct(site.alloc.share1, 3)} (${esc(site.cy.bsDate)}). Ledger lines used: ${site.lines.length}. Months of car counts: ${site.months.length}.</p></div>`;
  h += '<div class="panel"><h3>How each ledger account is classified</h3>' + table(['Account', 'Category', esc(site.py.label), esc(site.cy.label)], site.lines.map((l) => ({ cells: [`${l.acct} ${l.name}`, esc(PL_LABELS[l.cat] || l.cat), l.py, l.cy] }))) + '</div>';
  return h;
}

// ---------------------------------------------------------------- wiring
$('fileInput').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) loadFile(f); });
const dz = document.body;
dz.addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('dragging'); });
dz.addEventListener('dragleave', (e) => { if (e.target === document.body || !e.relatedTarget) document.body.classList.remove('dragging'); });
dz.addEventListener('drop', (e) => { e.preventDefault(); document.body.classList.remove('dragging'); const f = e.dataTransfer.files[0]; if (f) loadFile(f); });
$('clearBtn').addEventListener('click', clearData);
$('printBtn').addEventListener('click', () => window.print());

let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; $('installBtn').hidden = false; });
$('installBtn').addEventListener('click', async () => { if (!deferredPrompt) return; deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; $('installBtn').hidden = true; });
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
