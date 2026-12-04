// Turns the raw workbook (from xlsx-reader) into clean site financials.
// The statements are rebuilt from the general-ledger tabs (Data_PL, Data_BS),
// the car-count tab and the allocation tab, so the app does not depend on
// Excel formulas having been recalculated. The visible statements are used
// only to cross-check the rebuilt totals.

const norm = (s) => String(s ?? '').trim().toLowerCase();
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v.replace(/[$,]/g, ''))) ? Number(v.replace(/[$,]/g, '')) : 0));
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function findSheet(wb, ...patterns) {
  for (const p of patterns) {
    const s = wb.sheets.find((sh) => p.test(sh.name));
    if (s) return s;
  }
  return null;
}

function findHeaderRow(rows, test, maxScan = 30) {
  for (let r = 0; r < Math.min(rows.length, maxScan); r++) {
    const row = (rows[r] || []).map(norm);
    if (test(row)) return r;
  }
  return -1;
}

function findCol(header, re, exclude) {
  return header.findIndex((h) => re.test(h) && !(exclude && exclude.test(h)));
}

// Short period label from a header such as "Site CY Oct25-Sep26" -> "Oct25-Sep26"
function periodLabel(h, fallback) {
  const m = /([A-Za-z]{3}\s?\d{2,4}\s?[-–]\s?[A-Za-z]{3}\s?\d{2,4})/.exec(String(h || ''));
  return m ? m[1].replace(/\s/g, '') : fallback;
}
function fyFromLabel(lbl) {
  const m = /[-–][A-Za-z]{3}\s?(\d{2,4})$/.exec(lbl || '');
  if (!m) return null;
  const y = parseInt(m[1], 10);
  return y < 100 ? 2000 + y : y;
}

// ---------- P&L classification by GL account ----------
export function classifyPL(acct, name) {
  const a = String(acct || '').trim();
  const n = norm(name);
  if (/depreciation|amortization/.test(n) && !/lease/.test(n)) return 'da';
  if (/^4/.test(a)) {
    if (/^41/.test(a)) return 'rev_wash';
    if (/^42/.test(a)) return 'rev_prepaid';
    if (/^43/.test(a)) return 'rev_fleet';
    if (/^45/.test(a)) return 'rev_allow';
    return 'rev_other';
  }
  if (/^51/.test(a) || /^184/.test(a)) return 'labor';
  if (/^55/.test(a) || /^18/.test(a)) return 'materials';
  if (/^60/.test(a)) return 'opex';
  if (/^6/.test(a) || /^812/.test(a)) return 'ga';
  if (/^7/.test(a)) return 'other_inc';
  if (/extinguish/.test(n)) return 'other_exp';
  if (/^803/.test(a) || /interest expense|interest$/.test(n)) return 'interest';
  if (/^806/.test(a) || /income tax/.test(n)) return 'tax';
  return 'other_exp';
}

export const PL_LABELS = {
  rev_wash: 'Car wash revenue (single washes & monthly unlimited)',
  rev_prepaid: 'Prepaid revenue (annual plans, washbooks, gift cards)',
  rev_fleet: 'Fleet revenue',
  rev_allow: 'Refunds, chargebacks & discounts',
  rev_other: 'Other revenue',
  labor: 'Site & maintenance labor',
  materials: 'Chemicals & site supplies',
  opex: 'Site operating expenses',
  ga: 'G&A incl. allocated overhead',
  da: 'Depreciation',
  other_inc: 'Other income (gain on sale, rebates, rent)',
  other_exp: 'Other expense (implementation, one-time items)',
  interest: 'Interest expense',
  tax: 'Income tax',
};

// ---------- Balance sheet classification by summarized line ----------
export function classifyBS(line, acct) {
  const l = norm(line);
  if (/intercompany|eliminat/.test(l)) return null;
  if (/deferred revenue|unearned/.test(l)) return 'deferred';
  if (/cash/.test(l)) return 'cash';
  if (/receivable/.test(l)) return 'ar';
  if (/inventor/.test(l)) return 'inv';
  if (/prepaid/.test(l)) return 'prepaid';
  if (/^land/.test(l)) return 'land';
  if (/building/.test(l)) return 'bldg';
  if (/depreciation/.test(l)) return 'accdep';
  if (/equipment|vehicle|sign/.test(l)) return 'equip';
  if (/right-of-use|rou /.test(l)) return 'rou';
  if (/deposit|other asset/.test(l)) return 'otherAssets';
  if (/accounts payable/.test(l)) return 'ap';
  if (/credit card/.test(l)) return 'cc';
  if (/accrued/.test(l)) return 'accrued';
  if (/deferred revenue|unearned/.test(l)) return 'deferred';
  if (/lease liab/.test(l)) return 'leaseLiab';
  if (/notes payable|debt|loan/.test(l)) return 'debt';
  if (/retained/.test(l)) return 're';
  if (/capital|draw|apic|stock/.test(l)) return 'owners';
  const a = String(acct || '').trim();
  if (/^1/.test(a)) return 'otherAssets';
  if (/^2/.test(a)) return 'accrued';
  if (/^3/.test(a)) return 'owners';
  return null;
}
const LIAB_EQ = new Set(['ap', 'cc', 'accrued', 'deferred', 'leaseLiab', 'debt', 're', 'owners']);

function parseDataPL(sheet, warnings) {
  const rows = sheet.rows;
  const h = findHeaderRow(rows, (r) => r.includes('account') && r.some((c) => /site/.test(c)));
  if (h < 0) throw new Error('Could not find the header row on the Data_PL tab.');
  const header = rows[h].map(norm);
  const cAcct = header.indexOf('account');
  const cName = findCol(header, /account name|name/);
  const cSitePY = findCol(header, /site.*\b(py|prior)/);
  const cSiteCY = findCol(header, /site.*\b(cy|current)/);
  const cAllPY = findCol(header, /alloc.*\b(py|prior)/);
  const cAllCY = findCol(header, /alloc.*\b(cy|current)/);
  const cTreat = findCol(header, /treatment/);
  if (cSitePY < 0 || cSiteCY < 0) throw new Error('Data_PL is missing the Site PY / Site CY columns.');
  const pyLabel = periodLabel(rows[h][cSitePY], 'Prior year');
  const cyLabel = periodLabel(rows[h][cSiteCY], 'Current year');
  const lines = [];
  for (let r = h + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const acct = row[cAcct];
    if (acct === null || acct === undefined || String(acct).trim() === '') continue;
    if (/^total/i.test(String(acct))) continue;
    const treat = cTreat >= 0 ? norm(row[cTreat]) : 'included';
    if (treat && !/^includ/.test(treat)) continue; // eliminated intercompany / PEO lines
    const name = cName >= 0 ? row[cName] : '';
    const py = num(row[cSitePY]) + (cAllPY >= 0 ? num(row[cAllPY]) : 0);
    const cy = num(row[cSiteCY]) + (cAllCY >= 0 ? num(row[cAllCY]) : 0);
    // Natural sign: debit +, credit -. Flip so revenue/income is positive and expense positive.
    const cat = classifyPL(acct, name);
    const isIncome = /^rev_|other_inc/.test(cat);
    lines.push({ acct: String(acct).trim(), name: String(name || ''), cat, py: isIncome ? -py : py, cy: isIncome ? -cy : cy, natPY: py, natCY: cy });
  }
  if (!lines.length) throw new Error('No general-ledger lines were found on Data_PL.');
  return { lines, pyLabel, cyLabel };
}

function parseDataBS(sheet, alloc, warnings) {
  const rows = sheet.rows;
  const h = findHeaderRow(rows, (r) => r.includes('account') && r.some((c) => /balance sheet line|line/.test(c)));
  if (h < 0) throw new Error('Could not find the header row on the Data_BS tab.');
  const header = rows[h].map(norm);
  const cAcct = header.indexOf('account');
  const cLine = findCol(header, /balance sheet line|^line/);
  const siteCols = header.map((c, i) => (/^site/.test(c) ? i : -1)).filter((i) => i >= 0);
  const poolCols = header.map((c, i) => (/pool|overhead|company/.test(c) ? i : -1)).filter((i) => i >= 0);
  if (siteCols.length < 2) throw new Error('Data_BS needs two Site balance columns (prior and current year-end).');
  const dateOf = (i) => { const m = /(\d{1,2}\/\d{1,2}\/\d{2,4})/.exec(String(rows[h][i])); return m ? m[1] : String(rows[h][i]); };
  const d0 = dateOf(siteCols[0]);
  const d1 = dateOf(siteCols[1]);
  const share = [alloc.share0, alloc.share1];
  const tot = [{}, {}];
  const detail = [];
  for (let r = h + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const acct = row[cAcct];
    if (acct === null || String(acct).trim() === '' || /^total/i.test(String(acct))) continue;
    const key = classifyBS(row[cLine], acct);
    if (!key) continue;
    const vals = [0, 1].map((k) => num(row[siteCols[k]]) + (poolCols[k] !== undefined ? num(row[poolCols[k]]) * share[k] : 0));
    const sign = LIAB_EQ.has(key) ? -1 : 1;
    for (const k of [0, 1]) tot[k][key] = (tot[k][key] || 0) + sign * vals[k];
    detail.push({ acct: String(acct), line: row[cLine], key });
  }
  return { bs: tot, d0, d1 };
}

function parseAllocation(sheet, warnings) {
  if (!sheet) { warnings.push('No allocation tab found: company balances were not allocated to the site.'); return { share0: 0, share1: 0 }; }
  const rows = sheet.rows;
  let site = [0, 0], total = [null, null], cached = [null, null];
  for (const row of rows) {
    if (!row) continue;
    const l = norm(row[0]);
    if (/^site fixed assets\s*-/.test(l)) { site[0] += num(row[1]); site[1] += num(row[2]); }
    else if (/^total fixed assets/.test(l)) { total = [num(row[1]), num(row[2])]; }
    else if (/share of fixed assets|allocation %/.test(l)) { cached = [isNum(row[1]) ? row[1] : null, isNum(row[2]) ? row[2] : null]; }
  }
  const share = [0, 1].map((k) => (total[k] ? site[k] / total[k] : (cached[k] ?? 0)));
  return { share0: share[0], share1: share[1], siteFA: site, totalFA: total };
}

function parseCarCounts(sheet, warnings) {
  if (!sheet) { warnings.push('No car count tab found: per-car metrics are unavailable.'); return { months: [] }; }
  const rows = sheet.rows;
  const h = findHeaderRow(rows, (r) => r.includes('month'));
  if (h < 0) { warnings.push('Car count tab has no "Month" header.'); return { months: [] }; }
  const header = rows[h].map(norm);
  const cMonth = header.indexOf('month');
  const cFY = findCol(header, /fiscal/);
  const cSiteCars = findCol(header, /site car/);
  const cCoCars = findCol(header, /company car/);
  const cSitePass = findCol(header, /site unlimited|site.*pass/, /share|per/);
  const cCoPass = findCol(header, /company unlimited|company.*pass/);
  const months = [];
  for (let r = h + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const fy = norm(row[cFY]);
    if (fy !== 'py' && fy !== 'cy') continue;
    months.push({ month: String(row[cMonth]), fy: fy.toUpperCase(), siteCars: num(row[cSiteCars]), coCars: num(row[cCoCars]), sitePasses: num(row[cSitePass]), coPasses: num(row[cCoPass]) });
  }
  return { months };
}

function crossCheck(wb) {
  const out = {};
  const is = findSheet(wb, /income statement/i);
  if (is) {
    for (const row of is.rows) {
      if (row && norm(row[0]) === 'net income') { out.niPY = isNum(row[1]) ? row[1] : null; out.niCY = isNum(row[3]) ? row[3] : null; }
      if (row && /^total - income$/.test(norm(row[0]))) { out.revPY = isNum(row[1]) ? row[1] : null; out.revCY = isNum(row[3]) ? row[3] : null; }
    }
    out.title = is.rows[0] && is.rows[0][0];
  }
  const bs = findSheet(wb, /balance sheet/i);
  if (bs) {
    for (const row of bs.rows) {
      if (row && norm(row[0]) === 'total assets') { out.taPY = isNum(row[1]) ? row[1] : null; out.taCY = isNum(row[2]) ? row[2] : null; }
    }
  }
  return out;
}

export function parseSite(wb) {
  const warnings = [];
  const plSheet = findSheet(wb, /^data_pl$/i, /data.?pl/i);
  const bsSheet = findSheet(wb, /^data_bs$/i, /data.?bs/i);
  if (!plSheet || !bsSheet) throw new Error('This workbook does not have the Data_PL and Data_BS tabs. Please upload the CleanCar site workbook.');
  const alloc = parseAllocation(findSheet(wb, /allocation/i), warnings);
  const pl = parseDataPL(plSheet, warnings);
  const bsd = parseDataBS(bsSheet, alloc, warnings);
  const cars = parseCarCounts(findSheet(wb, /car count/i, /passes/i), warnings);
  const check = crossCheck(wb);
  const title = String(check.title || plSheet.rows[0]?.[0] || 'CleanCar site').replace(/\s*-\s*income statement.*$/i, '').replace(/^.*source data\s*-\s*/i, '');

  // Aggregate P&L by category for each year
  const agg = (k) => { const t = {}; for (const l of pl.lines) t[l.cat] = (t[l.cat] || 0) + l[k]; return t; };
  const years = ['py', 'cy'].map((k, i) => {
    const t = agg(k);
    const g = (c) => t[c] || 0;
    const revenue = g('rev_wash') + g('rev_prepaid') + g('rev_fleet') + g('rev_allow') + g('rev_other');
    const cogs = g('labor') + g('materials');
    const ebitda = revenue - cogs - g('opex') - g('ga');
    const ebit = ebitda - g('da');
    const ni = ebit + g('other_inc') - g('other_exp') - g('interest') - g('tax');
    const ym = cars.months.filter((m) => m.fy === (k === 'py' ? 'PY' : 'CY'));
    const carsN = ym.reduce((s, m) => s + m.siteCars, 0);
    const passes = ym.length ? ym.reduce((s, m) => s + m.sitePasses, 0) / ym.length : 0;
    const activeMonths = ym.filter((m) => m.siteCars > 0).length;
    return { key: k, label: k === 'py' ? pl.pyLabel : pl.cyLabel, cat: t, revenue, cogs, grossProfit: revenue - cogs, fourWall: revenue - cogs - g('opex'), ebitda, ebit, ni, cars: carsN, passes, activeMonths, bs: bsd.bs[i], bsDate: i ? bsd.d1 : bsd.d0, alloc: i ? alloc.share1 : alloc.share0 };
  });
  for (const y of years) {
    const b = y.bs;
    const g = (c) => b[c] || 0;
    b.netPPE = g('land') + g('bldg') + g('equip') + g('accdep');
    b.totalCA = g('cash') + g('ar') + g('inv') + g('prepaid');
    b.totalAssets = b.totalCA + b.netPPE + g('rou') + g('otherAssets');
    b.totalLiab = g('ap') + g('cc') + g('accrued') + g('deferred') + g('leaseLiab') + g('debt');
    b.equity = b.totalAssets - b.totalLiab; // includes home-office / intercompany funding plug
    b.homeOffice = b.equity - g('owners') - g('re');
  }

  // Validation against the workbook's own statements (when Excel cached them)
  const checks = [];
  const add = (label, mine, theirs) => { if (theirs !== null && theirs !== undefined) checks.push({ label, mine, theirs, ok: Math.abs(mine - theirs) < Math.max(2, Math.abs(theirs) * 1e-6) }); };
  add('Net income, ' + years[0].label, years[0].ni, check.niPY);
  add('Net income, ' + years[1].label, years[1].ni, check.niCY);
  add('Total income, ' + years[0].label, years[0].revenue, check.revPY);
  add('Total income, ' + years[1].label, years[1].revenue, check.revCY);
  add('Total assets, ' + years[0].bsDate, years[0].bs.totalAssets, check.taPY);
  add('Total assets, ' + years[1].bsDate, years[1].bs.totalAssets, check.taCY);
  if (!checks.length) warnings.push('The visible statements have no saved values to compare against (the file may not have been recalculated in Excel). Figures were rebuilt from the ledger tabs.');
  if (cars.months.length && years[0].activeMonths < 12) warnings.push(`The site had car counts in only ${years[0].activeMonths} of 12 months in ${years[0].label}, so prior-year growth rates are not meaningful.`);

  return { title, py: years[0], cy: years[1], lines: pl.lines, months: cars.months, alloc, checks, warnings, fy: fyFromLabel(pl.cyLabel) };
}
