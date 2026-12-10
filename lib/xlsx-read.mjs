// Reads the first worksheet of an Excel .xlsx file into rows of text, with no extra packages.
// An .xlsx file is a zip of XML files; browsers and Node 18+ can unzip with DecompressionStream.
// Used by Report Studio so teachers can upload the marks file exactly as Excel saved it.

const td = new TextDecoder("utf-8");

async function inflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Lists the files inside a zip: name -> {method, size, offset}.
function zipEntries(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("This file is not a valid Excel .xlsx file.");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = new Map();
  for (let k = 0; k < count; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("This Excel file could not be read.");
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), noteLen = dv.getUint16(p + 32, true);
    const offset = dv.getUint32(p + 42, true);
    out.set(td.decode(buf.subarray(p + 46, p + 46 + nameLen)), {method, size, offset});
    p += 46 + nameLen + extraLen + noteLen;
  }
  return {dv, out};
}

async function readEntry(buf, zip, name) {
  const e = zip.out.get(name);
  if (!e) return null;
  const dv = zip.dv;
  if (dv.getUint32(e.offset, true) !== 0x04034b50) throw new Error("This Excel file could not be read.");
  const start = e.offset + 30 + dv.getUint16(e.offset + 26, true) + dv.getUint16(e.offset + 28, true);
  const data = buf.subarray(start, start + e.size);
  if (e.method === 0) return td.decode(data);
  if (e.method === 8) return td.decode(await inflateRaw(data));
  throw new Error("This Excel file uses a format that cannot be read. Save it again as .xlsx or CSV.");
}

const unescapeXml = (s) => s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (m, e) => {
  const k = e.toLowerCase();
  if (k === "lt") return "<"; if (k === "gt") return ">"; if (k === "quot") return "\""; if (k === "apos") return "'"; if (k === "amp") return "&";
  return String.fromCodePoint(k[1] === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10));
});
// All text runs inside one shared string or inline string (rich text keeps several <t> parts).
const textOf = (xml) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)].map((m) => unescapeXml(m[1] || "")).join("");
const colIndex = (ref) => { let n = 0; for (const ch of ref.replace(/\d+/g, "").toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
const numText = (v) => { const n = Number(v); return Number.isFinite(n) ? String(Math.round(n * 1e6) / 1e6) : v; };

// Sheet file paths in the order the tabs appear in Excel.
async function sheetPaths(buf, zip) {
  const wb = await readEntry(buf, zip, "xl/workbook.xml");
  const rels = await readEntry(buf, zip, "xl/_rels/workbook.xml.rels");
  const out = [];
  if (wb && rels) {
    const relList = [...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]);
    for (const m of wb.matchAll(/<sheet\b[^>]*\br:id="([^"]+)"/g)) {
      const rel = relList.find((r) => r.includes("Id=\"" + m[1] + "\""));
      const target = rel && rel.match(/Target="([^"]+)"/);
      if (target) out.push(target[1].startsWith("/") ? target[1].slice(1) : "xl/" + target[1].replace(/^\.\//, ""));
    }
  }
  if (!out.length) out.push(...[...zip.out.keys()].filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => parseInt(a.match(/\d+/)) - parseInt(b.match(/\d+/))));
  return out;
}

// A marks sheet has a "Student ID" (or name) heading somewhere in its first rows.
const HEAD = /^(student id|student code|sdms id|student name)$/i;
const looksLikeMarks = (rows) => rows.slice(0, 15).some((r) => r.some((c) => HEAD.test(String(c).trim())));

// Returns the marks worksheet (the first sheet with a Student ID heading, otherwise the first sheet)
// as an array of rows, each an array of cell text ("" for empty cells).
export async function xlsxToRows(input) {
  const buf = input instanceof Uint8Array ? input : new Uint8Array(input);
  const zip = zipEntries(buf);
  const paths = await sheetPaths(buf, zip);
  if (!paths.length) throw new Error("This Excel file has no worksheet.");
  const ssXml = await readEntry(buf, zip, "xl/sharedStrings.xml");
  const shared = ssXml ? [...ssXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1])) : [];
  let first = null;
  for (const p of paths) {
    const sheet = await readEntry(buf, zip, p);
    if (!sheet) continue;
    const rows = sheetRows(sheet, shared);
    if (looksLikeMarks(rows)) return rows;
    if (!first) first = rows;
  }
  if (!first) throw new Error("This Excel file has no worksheet.");
  return first;
}

function sheetRows(sheet, shared) {
  const rows = [];
  for (const rm of sheet.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const rAttr = rm[1].match(/\br="(\d+)"/);
    const rowIdx = rAttr ? Number(rAttr[1]) - 1 : rows.length;
    const row = [];
    let next = 0;
    for (const cm of (rm[2] || "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1], body = cm[2] || "";
      const ref = attrs.match(/\br="([A-Z]+\d*)"/i);
      const ci = ref ? colIndex(ref[1]) : next;
      next = ci + 1;
      const type = (attrs.match(/\bt="([^"]+)"/) || [])[1] || "n";
      const v = body.match(/<v>([\s\S]*?)<\/v>/);
      let text = "";
      if (type === "s") text = v ? (shared[Number(v[1])] ?? "") : "";
      else if (type === "inlineStr") text = textOf(body);
      else if (type === "str" || type === "e") text = v ? unescapeXml(v[1]) : "";
      else if (type === "b") text = v ? (v[1] === "1" ? "TRUE" : "FALSE") : "";
      else text = v ? numText(unescapeXml(v[1])) : "";
      while (row.length < ci) row.push("");
      row[ci] = text;
    }
    while (rows.length < rowIdx) rows.push([]);
    rows[rowIdx] = row;
  }
  // Drop trailing empty rows so the import does not report blank lines.
  while (rows.length && !rows[rows.length - 1].some((c) => String(c).trim())) rows.pop();
  const width = Math.max(0, ...rows.map((r) => r.length));
  return rows.map((r) => { const o = r.slice(); while (o.length < width) o.push(""); return o; });
}
