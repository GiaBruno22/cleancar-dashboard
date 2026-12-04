// Minimal, dependency-free .xlsx reader.
// Runs entirely in the browser (or Node 18+). Nothing is uploaded anywhere:
// the file is read from memory, unzipped with the built-in DecompressionStream,
// and the sheet XML is parsed locally.
//
// readWorkbook(arrayBuffer) -> { sheets: [{ name, hidden, rows }] }
// rows is a 2-D array (rows[r][c]) of numbers / strings / booleans / null,
// using the cached values Excel stores with each cell.

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function decodeXml(s) {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return String.fromCodePoint(code);
    }
    return ENTITY[e];
  }).replace(/_x([0-9A-Fa-f]{4})_/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
}

async function inflateRaw(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot unzip files (DecompressionStream missing). Please use a current version of Chrome, Edge, Safari or Firefox.');
  }
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function unzip(buffer) {
  const u8 = new Uint8Array(buffer);
  const dv = new DataView(buffer);
  // find End Of Central Directory record
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('This file is not a valid .xlsx workbook (zip directory not found).');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const td = new TextDecoder();
  const files = {};
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Corrupt zip directory.');
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOff = dv.getUint32(p + 42, true);
    const name = td.decode(u8.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    const lnameLen = dv.getUint16(localOff + 26, true);
    const lextraLen = dv.getUint16(localOff + 28, true);
    const start = localOff + 30 + lnameLen + lextraLen;
    const data = u8.subarray(start, start + csize);
    files[name] = { method, data };
  }
  return {
    async text(name) {
      const f = files[name] || files[name.replace(/^\//, '')];
      if (!f) return null;
      const raw = f.method === 0 ? f.data : await inflateRaw(f.data);
      return td.decode(raw);
    },
    names: Object.keys(files),
  };
}

function colIndex(ref) {
  const m = /^([A-Z]+)/.exec(ref);
  let n = 0;
  for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function attr(tag, name) {
  const m = new RegExp('\\s' + name + '="([^"]*)"').exec(tag);
  return m ? decodeXml(m[1]) : null;
}

function parseSharedStrings(xml) {
  if (!xml) return [];
  const out = [];
  const re = /<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g;
  let m;
  while ((m = re.exec(xml))) {
    const body = (m[1] || '').replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
    let s = '';
    const tr = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let t;
    while ((t = tr.exec(body))) s += decodeXml(t[1]);
    out.push(s);
  }
  return out;
}

function parseSheet(xml, sst) {
  const rows = [];
  const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let m;
  let autoRow = -1;
  // Row numbers come from the cell references; fall back to order if absent.
  const sd = /<sheetData\b[^>]*>([\s\S]*?)<\/sheetData>/.exec(xml);
  if (!sd) return rows;
  const rowRe = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g;
  let rm;
  while ((rm = rowRe.exec(sd[1]))) {
    const rAttr = attr(' ' + rm[1], 'r');
    const r = rAttr ? parseInt(rAttr, 10) - 1 : autoRow + 1;
    autoRow = r;
    const body = rm[2] || '';
    let autoCol = -1;
    cellRe.lastIndex = 0;
    while ((m = cellRe.exec(body))) {
      const a = ' ' + m[1];
      const ref = attr(a, 'r');
      const c = ref ? colIndex(ref) : autoCol + 1;
      autoCol = c;
      const t = attr(a, 't');
      const inner = m[2] || '';
      let val = null;
      const v = /<v>([\s\S]*?)<\/v>/.exec(inner);
      if (t === 's') val = v ? (sst[parseInt(v[1], 10)] ?? null) : null;
      else if (t === 'inlineStr') {
        let s = '';
        const tr = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tt;
        while ((tt = tr.exec(inner))) s += decodeXml(tt[1]);
        val = s;
      } else if (t === 'str') val = v ? decodeXml(v[1]) : null;
      else if (t === 'b') val = v ? v[1] === '1' : null;
      else if (t === 'e') val = null;
      else if (v && v[1].trim() !== '') {
        const num = Number(v[1]);
        val = Number.isFinite(num) ? num : decodeXml(v[1]);
      }
      if (!rows[r]) rows[r] = [];
      rows[r][c] = val;
    }
  }
  for (let i = 0; i < rows.length; i++) {
    if (!rows[i]) rows[i] = [];
    for (let j = 0; j < rows[i].length; j++) if (rows[i][j] === undefined) rows[i][j] = null;
  }
  return rows;
}

export async function readWorkbook(buffer) {
  const zip = await unzip(buffer);
  const wbXml = await zip.text('xl/workbook.xml');
  if (!wbXml) throw new Error('This file is not an Excel .xlsx workbook.');
  const relsXml = (await zip.text('xl/_rels/workbook.xml.rels')) || '';
  const rels = {};
  const relRe = /<Relationship\b([^>]*)\/?>/g;
  let m;
  while ((m = relRe.exec(relsXml))) {
    const a = ' ' + m[1];
    rels[attr(a, 'Id')] = attr(a, 'Target');
  }
  const sst = parseSharedStrings(await zip.text('xl/sharedStrings.xml'));
  const sheets = [];
  const sheetRe = /<sheet\b([^>]*)\/?>/g;
  while ((m = sheetRe.exec(wbXml))) {
    const a = ' ' + m[1];
    const name = attr(a, 'name');
    const state = attr(a, 'state');
    const rid = attr(a, 'r:id');
    let target = rels[rid] || '';
    if (target.startsWith('/')) target = target.slice(1);
    else target = 'xl/' + target.replace(/^\.\//, '');
    const xml = await zip.text(target);
    sheets.push({ name, hidden: state === 'hidden' || state === 'veryHidden', rows: xml ? parseSheet(xml, sst) : [] });
  }
  return { sheets };
}
