import { readFile } from 'node:fs/promises';
import { readWorkbook } from '../js/xlsx-reader.js';
import { parseSite } from '../js/parse.js';
const buf = await readFile(process.argv[2]);
const wb = await readWorkbook(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
console.log(wb.sheets.map(s => s.name + (s.hidden ? '(h)' : '') + ':' + s.rows.length).join(', '));
const site = parseSite(wb);
const r = (o) => JSON.stringify(o, (k, v) => typeof v === 'number' ? Math.round(v * 100) / 100 : v);
console.log(site.title, site.fy);
for (const y of [site.py, site.cy]) { const { cat, bs, ...rest } = y; console.log(r(rest)); console.log(r(cat)); console.log(r(bs)); }
console.log(r(site.checks)); console.log(site.warnings);
