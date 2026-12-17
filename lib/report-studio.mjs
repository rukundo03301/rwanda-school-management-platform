// Report Studio: one marks grid for a whole class and term. Students are rows, each subject's
// assessments are columns. Pure helpers shared by the page and the tests: columns per level,
// reading saved reports into the grid, pasting from Excel, CSV template in and out, totals,
// class positions, performance bands, automatic comments and turning a row back into content.

import {categoryFor} from "./report-templates.mjs";

// Default performance bands (lowest percentage for each). Schools may change them later.
export const BANDS = [[80, "Excellent"], [70, "Very good"], [60, "Good"], [50, "Satisfactory"], [0, "Needs support"]];
export const bandFor = (pct, bands = BANDS) => (pct == null ? "" : (bands.find(([min]) => pct >= min) || bands[bands.length - 1])[1]);

const FIELDS = {
  primary: [["continuous", "Continuous", 100], ["exam", "Exam", 100]],
  secondary: [["unit", "Unit", 25], ["project", "Project", 25], ["end_term", "Exam", 50]],
  tvet: [["fa", "FA", null], ["ia", "IA", null], ["ca", "CA", null]],
};
export const studioLevels = Object.keys(FIELDS);
const blank = (v) => v === null || v === undefined || v === "";
const r2 = (v) => Math.round(v * 100) / 100;
export const subjectKey = (s) => (typeof s === "string" ? s : s.code || s.name).trim();
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// subjects: names (primary/secondary) or {name, code} (TVET). maxes: TVET module maximum by key.
// uses: which of FA, IA and CA the class uses (its report template).
export function studioColumns(level, subjects, maxes = {}, uses = null) {
  const fields = (FIELDS[level] || []).filter(([f]) => level !== "tvet" || !uses?.length || uses.includes(f));
  return (subjects || []).flatMap((s) => {
    const key = subjectKey(s), name = typeof s === "string" ? s : s.name, code = typeof s === "string" ? "" : s.code || "";
    const moduleMax = Number(maxes[key]) || 100;
    // TVET FA, IA and CA are each marked out of the module maximum (RTB report).
    return fields.map(([field, label, max]) => ({id: key + "|" + field, subject: key, name, code, field, label,
      ...(level === "tvet" && typeof s !== "string" && s.category ? {category: s.category} : {}),
      max: max ?? moduleMax, pooled: false, header: (code ? name + " (" + code + ")" : name) + " " + label}));
  });
}

// Saved report content into one grid row.
export function rowFromReport(level, student, report) {
  const marks = {};
  const list = level === "tvet" ? report?.content?.modules : report?.content?.subjects;
  for (const item of list || []) {
    const key = level === "tvet" ? (item.code || item.name) : item.name;
    for (const [field] of FIELDS[level] || []) if (!blank(item[field])) marks[key + "|" + field] = item[field];
  }
  return {studentId: student.id, code: student.code || "", name: student.name, marks,
    comment: report?.teacher_comment || "", status: report?.status || "", locked: !!report && !["draft", "returned"].includes(report.status)};
}

export function maxesFromReports(reports) {
  const out = {};
  for (const r of reports) for (const m of r?.content?.modules || []) if (m.max) out[m.code || m.name] ??= m.max;
  return out;
}

export function scoreRow(row, columns) {
  let got = 0, max = 0, missing = 0;
  const pooled = new Set();
  for (const c of columns) {
    const v = row.marks[c.id];
    if (blank(v)) { missing++; continue; }
    got += Number(v);
    if (!c.pooled) max += c.max;
    else if (!pooled.has(c.subject)) { pooled.add(c.subject); max += c.max; }
  }
  return {got: r2(got), max, missing, pct: max ? r2((got / max) * 100) : null};
}

// Class positions: highest percentage first; equal percentages share a place (1, 2, 2, 4).
export function rankRows(rows, columns) {
  const scored = rows.map((r) => ({id: r.studentId, ...scoreRow(r, columns)})).filter((s) => s.pct != null);
  scored.sort((a, b) => b.pct - a.pct);
  const out = {};
  scored.forEach((s, i) => { out[s.id] = {position: i && scored[i - 1].pct === s.pct ? out[scored[i - 1].id].position : i + 1, of: scored.length, pct: s.pct, missing: s.missing}; });
  return out;
}

export function cellProblem(column, value) {
  if (blank(value)) return "";
  const n = Number(String(value).replace(",", "."));
  if (!Number.isFinite(n)) return "Not a number";
  if (n < 0 || n > column.max) return "Must be 0 to " + column.max;
  return "";
}
// A cell's own problem (for TVET each of FA, IA, CA must be 0 to the module maximum).
export function rowCellProblem(row, column, columns) {
  const own = cellProblem(column, row.marks[column.id]);
  if (own || !column.pooled || blank(row.marks[column.id])) return own;
  const sum = columns.filter((c) => c.subject === column.subject).reduce((a, c) => a + (blank(row.marks[c.id]) ? 0 : Number(row.marks[c.id]) || 0), 0);
  return sum > column.max ? "FA + IA + CA is " + r2(sum) + ", above the maximum " + column.max : "";
}
export const cleanCell = (v) => { if (blank(v)) return ""; const n = Number(String(v).trim().replace(",", ".")); return Number.isFinite(n) ? n : String(v).trim(); };

// Reads text copied from Excel or Google Sheets (tab separated) or a CSV file.
export function parseTable(text) {
  const src = String(text || "").replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  if (!src) return [];
  const tab = src.includes("\t");
  const sep = tab ? "\t" : (src.split("\n")[0].split(";").length > src.split("\n")[0].split(",").length ? ";" : ",");
  const rows = []; let row = [], cell = "", quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  row.push(cell); rows.push(row);
  return rows.map((r) => r.map((c) => c.trim()));
}

const csvCell = (v) => { const s = String(v ?? ""); return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export function templateCsv(columns, rows) {
  const head = ["Student ID", "Student name", ...columns.map((c) => c.header + " /" + c.max), "Teacher comment"];
  const body = rows.map((r) => [r.code, r.name, ...columns.map((c) => r.marks[c.id] ?? ""), r.comment || ""]);
  return "﻿" + [head, ...body].map((l) => l.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

// A table with a header row (the template, or any sheet with "Student ID" and matching column
// names). Students are matched by Student ID; a name is used only when it is unique in the class.
export function importTable(matrix, columns, rows) {
  const problems = [], updates = {};
  if (!matrix.length) return {updates, problems: ["Nothing to import."]};
  // Teachers often type a title above the headings: use the first row that has a Student ID or name heading.
  const isHead = (r) => r.map(norm).some((h) => ["student id", "student code", "sdms id", "student name"].includes(h));
  const skip = Math.max(0, matrix.slice(0, 15).findIndex(isHead));
  if (skip) matrix = matrix.slice(skip);
  const head = matrix[0].map(norm);
  const idCol = head.findIndex((h) => h === "student id" || h === "student code" || h === "sdms id" || h === "id");
  const nameCol = head.findIndex((h) => h === "student name" || h === "name" || h === "student");
  const commentCol = head.findIndex((h) => h.startsWith("teacher comment") || h === "comment");
  const colMap = head.map((h) => columns.find((c) => norm(c.header + " /" + c.max) === h || norm(c.header) === h || norm(c.header).replace(/\s*\(.*?\)\s*/, " ") === h) || null);
  if (idCol < 0 && nameCol < 0) return {updates, problems: ["Add a \"Student ID\" column so each row can be matched to a student."]};
  if (!colMap.some(Boolean) && commentCol < 0) return {updates, problems: ["No column matches this class's subjects. Download the Excel template to get the right column names."]};
  const byCode = new Map(rows.map((r) => [norm(r.code), r]));
  const names = new Map(); rows.forEach((r) => names.set(norm(r.name), names.has(norm(r.name)) ? null : r));
  const seen = new Set();
  matrix.slice(1).forEach((line, i) => {
    if (!line.some((c) => c !== "")) return;
    const at = "Row " + (i + 2 + skip);
    const row = (idCol >= 0 && byCode.get(norm(line[idCol]))) || (nameCol >= 0 && names.get(norm(line[nameCol]))) || null;
    if (!row) { problems.push(at + ": student " + (line[idCol] || line[nameCol] || "?") + " is not in this class."); return; }
    if (seen.has(row.studentId)) { problems.push(at + ": " + row.name + " appears twice."); return; }
    seen.add(row.studentId);
    const up = {marks: {}};
    colMap.forEach((c, j) => {
      if (!c || line[j] === undefined || line[j] === "") return;
      const p = cellProblem(c, line[j]);
      if (p) problems.push(at + ", " + c.header + ": " + p + ".");
      else up.marks[c.id] = cleanCell(line[j]);
    });
    if (commentCol >= 0 && line[commentCol]) up.comment = line[commentCol].slice(0, 1500);
    updates[row.studentId] = up;
  });
  return {updates, problems};
}

// Plain block paste (no header): fills from the chosen cell, row by row, column by column.
export function pasteBlock(matrix, columns, rows, startRow, startCol) {
  const updates = {}, problems = [];
  matrix.forEach((line, i) => {
    const row = rows[startRow + i];
    if (!row) { if (line.some((c) => c !== "")) problems.push("Pasted row " + (i + 1) + " has no student below the grid."); return; }
    const up = (updates[row.studentId] ||= {marks: {}});
    line.forEach((v, j) => {
      const c = columns[startCol + j];
      if (!c || v === "") return;
      const p = cellProblem(c, v);
      if (p) problems.push(row.name + ", " + c.header + ": " + p + ".");
      else up.marks[c.id] = cleanCell(v);
    });
  });
  return {updates, problems};
}

// A short comment from the band and the weakest subject; teachers may rewrite it.
export function autoComment(row, columns, rank, name) {
  if (!rank) return "";
  const first = String(name || row.name).split(" ").find((w) => w && w !== w.toUpperCase()) || String(name || row.name).split(" ")[0];
  const bySubject = {};
  for (const c of columns) { const v = row.marks[c.id]; if (blank(v)) continue; const s = (bySubject[c.subject] ||= {name: c.name, got: 0, max: 0}); s.got += Number(v); s.max += c.max; }
  const weakest = Object.values(bySubject).filter((s) => s.max).sort((a, b) => a.got / a.max - b.got / b.max)[0];
  const opening = {Excellent: "Excellent work this term", "Very good": "Very good results this term", Good: "Good progress this term",
    Satisfactory: "A fair term", "Needs support": "This term was difficult"}[bandFor(rank.pct)];
  const tail = bandFor(rank.pct) === "Needs support" ? " needs close support, especially in " : " should keep practising ";
  return opening + " (" + rank.pct + "%). " + first + (weakest ? tail + weakest.name + "." : " should keep it up.");
}

// One grid row back into the report content the server validates.
export function contentFromRow(level, base, row, columns, rank, passLine) {
  const c = {...base};
  if (level === "tvet") {
    // Marks typed for a module this learner's report does not have yet put the module on the report.
    const have = new Set((c.modules || []).map((m) => m.code || m.name));
    const extra = [...new Map(columns.filter((x) => !have.has(x.subject) && !blank(row.marks[x.id])).map((x) => [x.subject, x])).values()];
    const back = new Map((c.setAside || []).map((m) => [m.code || m.name, m]));
    const added = extra.map((x) => { const {learner, ...old} = back.get(x.subject) || {}; return {comment: "", competence: "", ...old, code: x.code, name: x.name, category: x.category || old.category || categoryFor(x.code)}; });
    if (added.length && c.setAside) c.setAside = c.setAside.filter((m) => !extra.some((x) => x.subject === (m.code || m.name)));
    c.modules = [...(c.modules || []), ...added].map((m) => {
      const key = m.code || m.name, out = {...m};
      for (const col of columns.filter((x) => x.subject === key)) { out[col.field] = row.marks[col.id] ?? ""; out.max = col.max; }
      const fields = columns.filter((x) => x.subject === key).map((x) => x.field);
      const parts = ["fa", "ia", "ca"].filter((f) => fields.includes(f) || !blank(out[f])).map((f) => out[f]);
      if (!out.competence && parts.length && parts.every((v) => !blank(v))) {
        const pct = (parts.reduce((a, v) => a + Number(v), 0) / ((Number(out.max) || 100) * parts.length)) * 100;
        out.competence = pct >= passLine(out.category) ? "competent" : "not_yet_competent";
        out.competenceAuto = true; // worked out again whenever the marks change
      }
      return out;
    });
    if (rank) c.classPosition = rank.position + " out of " + rank.of;
  } else {
    c.subjects = (c.subjects || []).map((s) => {
      const out = {...s};
      for (const col of columns.filter((x) => x.subject === s.name)) out[col.field] = row.marks[col.id] ?? "";
      return out;
    });
    if (rank && level === "primary") c.classPosition = rank.position + " out of " + rank.of;
  }
  return c;
}
