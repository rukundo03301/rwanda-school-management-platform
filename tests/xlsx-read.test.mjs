import test from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import {xlsxToRows} from "../lib/xlsx-read.mjs";
import {importTable, studioColumns} from "../lib/report-studio.mjs";

// Builds a minimal .xlsx (zip) in memory, the way Excel lays it out.
function makeZip(files, {store = false} = {}) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text, "utf8");
    const data = store ? raw : zlib.deflateRawSync(raw);
    const nameBuf = Buffer.from(name, "utf8");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(store ? 0 : 8, 8);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(store ? 0 : 8, 10);
    central.writeUInt32LE(data.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data); centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, end]));
}

const WORKBOOK = `<workbook xmlns:r="r"><sheets><sheet name="Marks" sheetId="1" r:id="rId1"/></sheets></workbook>`;
const RELS = `<Relationships><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;
const SHARED = `<sst><si><t>Student ID</t></si><si><t>Student name</t></si><si><t>Maths (MAT101) FA /100</t></si>`
  + `<si><t>Teacher comment</t></si><si><t>STU-00000001</t></si><si><r><t>Uwase </t></r><r><t>Aline &amp; co</t></r></si></sst>`;
const SHEET = `<worksheet><sheetData>`
  + `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c></row>`
  + `<row r="2"><c r="A2" t="s"><v>4</v></c><c r="B2" t="s"><v>5</v></c><c r="C2"><v>27.000000000000004</v></c><c r="D2" t="inlineStr"><is><t>Good work</t></is></c></row>`
  + `<row r="3"><c r="A3" t="str"><v>STU-00000002</v></c><c r="C3"><v>18</v></c></row>`
  + `<row r="5"/></sheetData></worksheet>`;

test("reads shared strings, rich text, inline text, numbers and gaps from the first sheet", async () => {
  const rows = await xlsxToRows(makeZip({"xl/workbook.xml": WORKBOOK, "xl/_rels/workbook.xml.rels": RELS,
    "xl/sharedStrings.xml": SHARED, "xl/worksheets/sheet1.xml": SHEET}));
  assert.deepEqual(rows, [
    ["Student ID", "Student name", "Maths (MAT101) FA /100", "Teacher comment"],
    ["STU-00000001", "Uwase Aline & co", "27", "Good work"],
    ["STU-00000002", "", "18", ""],
  ]);
});

test("works with stored (uncompressed) zip entries and without a workbook map", async () => {
  const rows = await xlsxToRows(makeZip({"xl/sharedStrings.xml": SHARED, "xl/worksheets/sheet1.xml": SHEET}, {store: true}));
  assert.equal(rows.length, 3);
  assert.equal(rows[1][2], "27");
});

test("refuses a file that is not an .xlsx", async () => {
  await assert.rejects(() => xlsxToRows(new TextEncoder().encode("Student ID,Student name\n")), /not a valid Excel/);
});

test("an uploaded workbook imports into the Report Studio grid by Student ID", async () => {
  const rows = await xlsxToRows(makeZip({"xl/workbook.xml": WORKBOOK, "xl/_rels/workbook.xml.rels": RELS,
    "xl/sharedStrings.xml": SHARED, "xl/worksheets/sheet1.xml": SHEET}));
  const columns = studioColumns("tvet", [{id: "m1", name: "Maths", code: "MAT101"}], {});
  const gridRows = [{studentId: "s1", code: "STU-00000001", name: "Uwase Aline", marks: {}, comment: ""}];
  const {updates, problems} = importTable(rows, columns, gridRows);
  const fa = columns.find((c) => c.header + " /" + c.max === "Maths (MAT101) FA /100");
  assert.ok(fa, "template column exists");
  assert.equal(String(updates.s1?.marks?.[fa.id]), "27");
  assert.equal(updates.s1?.comment, "Good work");
  assert.ok(problems.some((p) => /STU-00000002/.test(p)), "unknown student is reported, not silently added");
});

test("uses the marks sheet even when an instructions sheet comes first", async () => {
  const wb = `<workbook xmlns:r="r"><sheets><sheet name="How to use" sheetId="2" r:id="rId2"/><sheet name="Marks" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const rels = `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>`;
  const help = `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>1. Fill in the marks</t></is></c></row></sheetData></worksheet>`;
  const rows = await xlsxToRows(makeZip({"xl/workbook.xml": wb, "xl/_rels/workbook.xml.rels": rels,
    "xl/sharedStrings.xml": SHARED, "xl/worksheets/sheet1.xml": SHEET, "xl/worksheets/sheet2.xml": help}));
  assert.equal(rows[0][0], "Student ID");
  assert.equal(rows[1][2], "27");
});

test("a title row above the headings is skipped and row numbers still match Excel", () => {
  const columns = studioColumns("tvet", [{id: "m1", name: "Maths", code: "MAT101"}], {});
  const gridRows = [{studentId: "s1", code: "STU-00000001", name: "Uwase Aline", marks: {}, comment: ""}];
  const matrix = [["L3 Term 1 marks", "", "", ""], ["", "", "", ""],
    ["Student ID", "Student name", "Maths (MAT101) FA /100", "Teacher comment"],
    ["STU-00000001", "Uwase Aline", "27", "Good"], ["STU-00000009", "Nobody", "5", ""]];
  const {updates, problems} = importTable(matrix, columns, gridRows);
  assert.equal(String(Object.values(updates.s1.marks)[0]), "27");
  assert.ok(problems.some((p) => p.startsWith("Row 5:")), problems.join(" | "));
});
