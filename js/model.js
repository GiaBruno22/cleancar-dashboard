// Financial models: cost of capital, three-statement forecast with an EFN plug,
// cash flow / free cash flow, and short-term asset management.
// Pure functions, no I/O.

export const MARKET_DEFAULTS = {
  rf: 0.0508, // 10-year U.S. Treasury par yield, 3 Dec 2026 (U.S. Treasury daily par yield curve)
  mrp: 0.0462, // Damodaran implied equity risk premium, S&P 500, 1 Dec 2026
  taxRate: 0.25, // 21% federal + ~4-5% state (Idaho / Utah), used for interest tax shield and Hamada
  sizePremium: 0.0, // optional private-company / size premium added to CAPM
  comps: [
    { name: 'Mister Car Wash (MCW)', beta: 1.29, debt: 1750, equity: 2340, tax: 0.268, on: true },
    { name: 'Driven Brands (DRVN)', beta: 0.96, debt: 2220, equity: 1940, tax: 0.25, on: true },
  ],
  // Benchmark days from Mister Car Wash FY2024 10-K figures (USD m):
  // AR 0.79, revenue 994.73 -> DSO 0.3; inventory 5.73, cost of revenue 290.71 -> DIO 7.2; AP 30.02 -> DPO 37.7
  bench: { dso: 0.79 / 994.73 * 365, dio: 5.73 / 290.71 * 365, dpo: 30.02 / 290.71 * 365, name: 'Mister Car Wash FY2024' },
};

export const ytm = (price, couponRate, years, face = 100, freq = 2) => {
  // Solve for yield to maturity by bisection (annualized, compounded `freq` times a year)
  const n = Math.max(1, Math.round(years * freq));
  const c = (couponRate * face) / freq;
  const pv = (y) => { const r = y / freq; let s = 0; for (let t = 1; t <= n; t++) s += c / Math.pow(1 + r, t); return s + face / Math.pow(1 + r, n); };
  let lo = -0.5, hi = 2;
  for (let i = 0; i < 200; i++) { const mid = (lo + hi) / 2; if (pv(mid) > price) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
};

export function defaultAssumptions(site) {
  const cy = site.cy, py = site.py, b = cy.bs, bp = py.bs;
  const R = cy.revenue || 1;
  const cogs = cy.cogs || 1;
  const avgDebt = ((b.debt || 0) + (bp.debt || 0)) / 2 || 1;
  const pct = (x) => (x || 0) / R;
  const capexHist = (b.netPPE - bp.netPPE) + (cy.cat.da || 0);
  return {
    // growth
    volGrowth: 0.05, // car volume growth (Raymond James: national tunnel volume growth ~8%; comparable sales +3.1% at MCW)
    priceGrowth: 0.03, // revenue per car growth
    years: 3,
    // cost structure, % of revenue (defaults = current year actuals)
    laborPct: pct(cy.cat.labor),
    materialsPct: pct(cy.cat.materials),
    opexPct: pct(cy.cat.opex),
    gaPct: pct(cy.cat.ga),
    daRate: bp.netPPE ? (cy.cat.da || 0) / bp.netPPE : 0.05, // % of beginning net PP&E
    capexPct: R ? Math.max(0, cy.cat.da || 0) / R : 0, // default: capex = depreciation (maintain the asset base)
    capexHistPct: R ? capexHist / R : 0,
    interestRate: (cy.cat.interest || 0) / avgDebt,
    forecastTax: 0, // pass-through LLC: income tax is paid by the owners
    payout: 0,
    // working capital
    cashPct: pct(b.cash),
    dso: (b.ar || 0) / R * 365,
    dio: (b.inv || 0) / cogs * 365,
    dpo: (b.ap || 0) / cogs * 365,
    prepaidPct: pct(b.prepaid),
    ccPct: pct(b.cc),
    accruedPct: pct(b.accrued),
    deferredPct: pct(b.deferred),
    // cost of capital
    ...structuredClone({ rf: MARKET_DEFAULTS.rf, mrp: MARKET_DEFAULTS.mrp, taxRate: MARKET_DEFAULTS.taxRate, sizePremium: MARKET_DEFAULTS.sizePremium, comps: MARKET_DEFAULTS.comps }),
    targetDV: null, // filled from comps on first calc
    bondPrice: 100,
    bondCoupon: (cy.cat.interest || 0) / avgDebt,
    bondYears: 5,
    // benchmarks & credit policy
    benchDSO: MARKET_DEFAULTS.bench.dso,
    benchDIO: MARKET_DEFAULTS.bench.dio,
    benchDPO: MARKET_DEFAULTS.bench.dpo,
    creditSales: cy.cat.rev_fleet || 0,
    newDSO: 30,
    salesChange: 0,
    badDebtOld: 0.01,
    badDebtNew: 0.01,
  };
}

export function calcWACC(a) {
  const comps = a.comps.filter((c) => c.on && c.equity > 0);
  const rows = comps.map((c) => {
    const de = c.debt / c.equity;
    const bu = c.beta / (1 + (1 - c.tax) * de);
    return { ...c, de, dv: c.debt / (c.debt + c.equity), bu };
  });
  const bu = rows.length ? rows.reduce((s, r) => s + r.bu, 0) / rows.length : 1;
  const compDV = rows.length ? rows.reduce((s, r) => s + r.dv, 0) / rows.length : 0.4;
  const dv = a.targetDV ?? compDV;
  const de = dv / Math.max(1e-6, 1 - dv);
  const bl = bu * (1 + (1 - a.taxRate) * de);
  const re = a.rf + bl * a.mrp + a.sizePremium;
  const rd = ytm(a.bondPrice, a.bondCoupon, a.bondYears);
  const rdAfter = rd * (1 - a.taxRate);
  const wacc = dv * rdAfter + (1 - dv) * re;
  // Public pure-play benchmark: average comp at its own structure
  const pub = rows.map((r) => {
    const reP = a.rf + r.beta * a.mrp;
    return { name: r.name, re: reP, wacc: r.dv * rd * (1 - r.tax) + (1 - r.dv) * reP };
  });
  return { rows, bu, compDV, dv, de, bl, re, rd, rdAfter, wacc, pub };
}

// Three-statement forecast with an external-funds-needed (EFN) plug.
// Interest is charged on beginning-of-year debt (including prior EFN) to avoid circularity.
export function forecast(site, a) {
  const base = site.cy;
  const b0 = base.bs;
  const years = [];
  let prev = {
    revenue: base.revenue, cars: base.cars,
    cash: b0.cash, ar: b0.ar, inv: b0.inv, prepaid: b0.prepaid, netPPE: b0.netPPE, rou: b0.rou || 0, otherAssets: b0.otherAssets || 0,
    ap: b0.ap, cc: b0.cc, accrued: b0.accrued, deferred: b0.deferred, leaseLiab: b0.leaseLiab || 0, debt: b0.debt, efnCum: 0, equity: b0.equity,
  };
  const g = (1 + a.volGrowth) * (1 + a.priceGrowth) - 1;
  for (let t = 1; t <= a.years; t++) {
    const R = prev.revenue * (1 + g);
    const labor = R * a.laborPct, materials = R * a.materialsPct, cogs = labor + materials;
    const opex = R * a.opexPct, ga = R * a.gaPct;
    const ebitda = R - cogs - opex - ga;
    const da = prev.netPPE * a.daRate;
    const ebit = ebitda - da;
    const interest = (prev.debt + prev.efnCum) * a.interestRate;
    const ebt = ebit - interest;
    const tax = Math.max(0, ebt) * a.forecastTax;
    const ni = ebt - tax;
    const dist = Math.max(0, ni) * a.payout;
    const capex = R * a.capexPct;
    const bs = {
      cash: R * a.cashPct, ar: R * a.dso / 365, inv: cogs * a.dio / 365, prepaid: R * a.prepaidPct,
      netPPE: prev.netPPE + capex - da, rou: prev.rou, otherAssets: prev.otherAssets,
      ap: cogs * a.dpo / 365, cc: R * a.ccPct, accrued: R * a.accruedPct, deferred: R * a.deferredPct,
      leaseLiab: prev.leaseLiab, debt: prev.debt,
    };
    bs.totalCA = bs.cash + bs.ar + bs.inv + bs.prepaid;
    bs.totalAssets = bs.totalCA + bs.netPPE + bs.rou + bs.otherAssets;
    const spont = bs.ap + bs.cc + bs.accrued + bs.deferred + bs.leaseLiab + bs.debt + prev.efnCum;
    const equity = prev.equity + ni - dist;
    const efnCum = bs.totalAssets - spont - equity + prev.efnCum; // cumulative plug needed so A = L + E
    const efn = efnCum - prev.efnCum; // new external funds this year
    bs.efnCum = efnCum;
    bs.equity = equity;
    bs.totalLiab = bs.ap + bs.cc + bs.accrued + bs.deferred + bs.leaseLiab + bs.debt + efnCum;
    // Cash flow statement (indirect)
    const nwc = (x) => x.ar + x.inv + x.prepaid - x.ap - x.cc - x.accrued - x.deferred;
    const dNWC = nwc(bs) - nwc(prev);
    const cfo = ni + da - dNWC;
    const cfi = -capex - (bs.rou - prev.rou) - (bs.otherAssets - prev.otherAssets);
    const cff = efn + (bs.leaseLiab - prev.leaseLiab) - dist;
    const dCash = bs.cash - prev.cash;
    const nopat = ebit * (1 - a.taxRate);
    const fcf = nopat + da - capex - dNWC;
    years.push({ t, label: `FY${site.fy ? site.fy + t : '+' + t}`, revenue: R, growth: g, cars: prev.cars * (1 + a.volGrowth), labor, materials, cogs, grossProfit: R - cogs, opex, ga, ebitda, da, ebit, interest, ebt, tax, ni, dist, capex, bs, dNWC, cfo, cfi, cff, dCash, cfCheck: cfo + cfi + cff - dCash, efn, nopat, fcf, balanceCheck: bs.totalAssets - bs.totalLiab - bs.equity });
    prev = { revenue: R, cars: prev.cars * (1 + a.volGrowth), ...bs };
  }
  return years;
}

// Historical cash flow statement for the current year, derived from two balance sheets.
export function historicalCF(site) {
  const y = site.cy, b1 = y.bs, b0 = site.py.bs;
  const d = (k) => (b1[k] || 0) - (b0[k] || 0);
  const da = y.cat.da || 0;
  const dNWC = d('ar') + d('inv') + d('prepaid') - d('ap') - d('cc') - d('accrued') - d('deferred');
  const cfo = y.ni + da - dNWC;
  const capex = d('netPPE') + da;
  const cfi = -capex - d('rou') - d('otherAssets');
  const dDebt = d('debt'), dLease = d('leaseLiab');
  const dCash = d('cash');
  const other = dCash - cfo - cfi - dDebt - dLease; // home-office funding, owner activity & allocation-share changes
  const cff = dDebt + dLease + other;
  const ebit = y.ebit;
  return { ni: y.ni, da, dAR: -d('ar'), dInv: -d('inv'), dPrepaid: -d('prepaid'), dAP: d('ap'), dCC: d('cc'), dAccrued: d('accrued'), dDeferred: d('deferred'), dNWC, cfo, capex, cfi, dDebt, dLease, other, cff, dCash, ebit };
}

export function workingCapital(site, a, wacc) {
  const y = site.cy, b = y.bs;
  const R = y.revenue, C = y.cogs;
  const dso = (b.ar || 0) / R * 365, dio = (b.inv || 0) / C * 365, dpo = (b.ap || 0) / C * 365;
  const ccc = dso + dio - dpo;
  const benchCCC = a.benchDSO + a.benchDIO - a.benchDPO;
  // Cash released if the site moved to benchmark days (positive = cash freed)
  const relAR = (dso - a.benchDSO) * R / 365;
  const relInv = (dio - a.benchDIO) * C / 365;
  const relAP = (a.benchDPO - dpo) * C / 365;
  // Cash released if the site moved to the slider targets used in the forecast
  const tgtAR = (dso - a.dso) * R / 365, tgtInv = (dio - a.dio) * C / 365, tgtAP = (a.dpo - dpo) * C / 365;
  // Credit policy (fleet / dealership accounts billed on terms)
  const S0 = a.creditSales, S1 = S0 * (1 + a.salesChange);
  const v = R ? C / R : 0.4; // variable cost ratio
  const curCreditDSO = S0 ? (b.ar || 0) / S0 * 365 : 0;
  const ar1 = S1 * a.newDSO / 365;
  const dAR = ar1 - (b.ar || 0);
  const dContribution = (S1 - S0) * (1 - v);
  const dBadDebt = S1 * a.badDebtNew - S0 * a.badDebtOld;
  const dCarrying = dAR * v * wacc; // investment in receivables at cost, financed at WACC
  const creditNet = dContribution - dBadDebt - dCarrying;
  return { dso, dio, dpo, ccc, benchCCC, relAR, relInv, relAP, relTotal: relAR + relInv + relAP, tgtAR, tgtInv, tgtAP, tgtTotal: tgtAR + tgtInv + tgtAP, curCreditDSO, ar1, dAR, dContribution, dBadDebt, dCarrying, creditNet, v };
}

export function ratios(y) {
  const b = y.bs, R = y.revenue;
  return {
    grossMargin: y.grossProfit / R,
    ebitdaMargin: y.ebitda / R,
    netMargin: y.ni / R,
    laborPct: (y.cat.labor || 0) / R,
    currentRatio: (() => { const cl = (b.ap || 0) + (b.cc || 0) + (b.accrued || 0) + (b.deferred || 0); return cl > 0 ? b.totalCA / cl : NaN; })(),
    debtToAssets: (b.debt || 0) / b.totalAssets,
    tie: y.ebit / (y.cat.interest || 1),
    assetTurnover: R / b.totalAssets,
    fixedAssetTurnover: R / b.netPPE,
    roa: y.ni / b.totalAssets,
    revPerCar: y.cars ? R / y.cars : 0,
    laborPerCar: y.cars ? (y.cat.labor || 0) / y.cars : 0,
    chemPerCar: y.cars ? (y.cat.materials || 0) / y.cars : 0,
    ebitdaPerCar: y.cars ? y.ebitda / y.cars : 0,
    passesPer100: y.cars ? y.passes / y.cars * 100 : 0,
  };
}

// Specific, quantified recommendations generated from the results.
export function recommendations(site, a, w, wc, fc) {
  const recs = [];
  const y = site.cy, R = y.revenue;
  const f1 = fc[0];
  // 1. Interest burden vs EBITDA / funding gap
  const interest = y.cat.interest || 0;
  if (interest > y.ebitda) {
    const rateCut = 0.01 * ((y.bs.debt || 0));
    recs.push({ title: 'Refinance or reduce the allocated debt', impact: rateCut, unit: 'per year for each 1-point rate cut',
      text: `Interest of ${fmt$(interest)} is ${(interest / Math.max(1, y.ebitda)).toFixed(1)}x the site's EBITDA of ${fmt$(y.ebitda)}, so the site cannot cover its financing costs from operations. Each 1 percentage point off the ${pct(a.interestRate)} effective rate on ${fmt$(y.bs.debt)} of allocated debt saves about ${fmt$(rateCut)} a year.` });
  }
  if (f1 && f1.efn > 0) recs.push({ title: 'Plan the external funding the forecast needs', impact: f1.efn, unit: `in ${f1.label}`,
    text: `With the current sliders the site needs ${fmt$(f1.efn)} of new funding in ${f1.label} (EFN), mostly to cover interest. Arrange it in advance from the home office or a credit line rather than letting payables and credit cards stretch.` });
  // 2. Working capital
  if (wc.tgtTotal > 1) recs.push({ title: 'Tighten working capital to the slider targets', impact: wc.tgtTotal, unit: `one-time cash, worth ${fmt$(wc.tgtTotal * w.wacc)} a year at the ${pct(w.wacc)} WACC`,
    text: `Moving to DSO ${a.dso.toFixed(1)}, DIO ${a.dio.toFixed(1)} and DPO ${a.dpo.toFixed(1)} days releases ${fmt$(wc.tgtTotal)} of cash.` });
  if (wc.relInv > 1) recs.push({ title: 'Cut inventory and site supplies toward the benchmark', impact: wc.relInv, unit: `one-time cash, worth ${fmt$(wc.relInv * w.wacc)} a year at WACC`,
    text: `DIO is ${wc.dio.toFixed(1)} days against ${a.benchDIO.toFixed(1)} for ${MARKET_DEFAULTS.bench.name}. Most of it is allocated warehouse parts and supplies; ordering soap and parts closer to use frees ${fmt$(wc.relInv)}.` });
  if (wc.relAR > 1) recs.push({ title: 'Collect fleet and dealership receivables faster', impact: wc.relAR, unit: `one-time cash, worth ${fmt$(wc.relAR * w.wacc)} a year at WACC`,
    text: `DSO is ${wc.dso.toFixed(1)} days of total sales, which is ${wc.curCreditDSO.toFixed(0)} days of credit (fleet) sales. Billing fleet accounts on card-on-file or 30-day terms would release ${fmt$(wc.relAR)}.` });
  if (wc.dpo < a.benchDPO) recs.push({ title: 'Use supplier terms', impact: wc.relAP, unit: `one-time cash, worth ${fmt$(wc.relAP * w.wacc)} a year at WACC`,
    text: `DPO is ${wc.dpo.toFixed(1)} days against ${a.benchDPO.toFixed(1)} for the benchmark. Paying chemical and parts vendors on their due date instead of early would hold ${fmt$(wc.relAP)} more cash.` });
  // 3. Labor productivity
  const laborPct = (y.cat.labor || 0) / R;
  if (laborPct > 0.30) {
    const save = (laborPct - 0.30) * R;
    recs.push({ title: 'Bring labor toward 30% of revenue', impact: save, unit: 'per year',
      text: `Labor is ${pct(laborPct)} of revenue (${fmt$((y.cat.labor || 0) / Math.max(1, y.cars), 2)} per car). Staffing to car-count forecasts by hour would save ${fmt$(save)} a year at 30%.` });
  }
  // 4. Membership mix
  const unl = site.lines.filter((l) => /monthly unlimited/i.test(l.name) && l.cat === 'rev_wash').reduce((t, l) => t + l.cy, 0);
  if (unl > 0 && y.passes > 0) {
    const perMember = unl / y.passes; // annual monthly-unlimited revenue per average active pass
    const extra = 100 * perMember * (1 - (a.materialsPct || 0));
    recs.push({ title: 'Grow unlimited memberships', impact: extra, unit: 'more contribution a year for each +100 members',
      text: `Monthly unlimited plans brought in ${fmt$(unl)} from an average of ${Math.round(y.passes).toLocaleString()} active passes, about ${fmt$(perMember)} per member a year. Recurring revenue steadies cash flow for the debt; each extra 100 members adds about ${fmt$(extra)} after chemicals.` });
  }
  return recs;
}

export const fmt$ = (v, d = 0) => {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  const s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  return v < 0 ? `($${s})` : `$${s}`;
};
export const pct = (v, d = 1) => (Number.isFinite(v) ? (v * 100).toFixed(d) + '%' : '–');
