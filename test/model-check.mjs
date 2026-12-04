import { readFile } from 'node:fs/promises';
import { readWorkbook } from '../js/xlsx-reader.js';
import { parseSite } from '../js/parse.js';
import { defaultAssumptions, calcWACC, forecast, historicalCF, workingCapital, recommendations, fmt$, pct } from '../js/model.js';
const buf = await readFile(process.argv[2]);
const site = parseSite(await readWorkbook(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)));
const a = defaultAssumptions(site); a.targetDV = calcWACC({ ...a, targetDV: null }).compDV;
const w = calcWACC(a), fc = forecast(site, a), wc = workingCapital(site, a, w.wacc), h = historicalCF(site);
let fail = 0; const ok = (c, m) => { if (!c) { fail++; console.log('FAIL', m); } };
console.log(site.title, site.py.label, site.cy.label, 'checks', site.checks.map(c => c.ok).join(','));
site.checks.forEach(c => ok(c.ok, c.label));
console.log('WACC', pct(w.wacc,2), 're', pct(w.re,2), 'rd', pct(w.rd,2), 'bu', w.bu.toFixed(3), 'bl', w.bl.toFixed(3), 'D/V', pct(w.dv));
for (const f of fc) { console.log(f.label, 'rev', fmt$(f.revenue), 'ebitda', fmt$(f.ebitda), 'ni', fmt$(f.ni), 'efn', fmt$(f.efn), 'fcf', fmt$(f.fcf), 'bal', f.balanceCheck.toFixed(6), 'cf', f.cfCheck.toFixed(6));
  ok(Math.abs(f.balanceCheck) < 0.01, 'balance ' + f.label); ok(Math.abs(f.cfCheck) < 0.01, 'cash flow ties ' + f.label); }
console.log('hist CFO', fmt$(h.cfo), 'CFI', fmt$(h.cfi), 'CFF', fmt$(h.cff), 'dCash', fmt$(h.dCash), 'other', fmt$(h.other));
console.log('WC dso', wc.dso.toFixed(1), 'dio', wc.dio.toFixed(1), 'dpo', wc.dpo.toFixed(1), 'ccc', wc.ccc.toFixed(1), 'rel', fmt$(wc.relTotal), 'credit net', fmt$(wc.creditNet));
// With defaults the first forecast-year working-capital balances should equal the actual days
ok(Math.abs(a.dso - wc.dso) < 1e-9, 'default DSO = actual');
// YTM sanity: price 100 => ytm = coupon
ok(Math.abs(w.rd - a.bondCoupon) < 1e-6, 'YTM at par');
for (const r of recommendations(site, a, w, wc, fc)) console.log('-', r.title, fmt$(r.impact), r.unit);
console.log(fail ? `${fail} FAILED` : 'ALL CHECKS PASSED'); process.exit(fail ? 1 : 0);
