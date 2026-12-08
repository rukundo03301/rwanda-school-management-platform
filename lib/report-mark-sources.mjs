// Fills a term report from marks the school already holds: graded homework (including
// auto-marked quizzes) and the assessment marks book (unit tests, projects or group work,
// end-of-term exams). Only empty cells are filled, so anything a teacher typed stays as typed.
// Every filled value can still be changed before the report is saved or submitted.

// Share of a TVET module's maximum given to each assessment when marks are pulled in.
export const TVET_WEIGHTS = {fa: 0.3, ia: 0.3, ca: 0.4};

const r2 = (v) => Math.round(v * 100) / 100;
const blank = (v) => v === null || v === undefined || v === "";
const key = (s) => String(s || "").trim().toLowerCase();

// Percentages per subject and source. A source with no marks is absent, never zero.
export function summarizeMarks({homework = [], marks = []}) {
  const out = {};
  const add = (subject, source, score, max) => {
    if (blank(score) || blank(max)) return;
    const s = Number(score), m = Number(max);
    if (!subject || !Number.isFinite(s) || !Number.isFinite(m) || m <= 0) return;
    const row = (out[subject] ||= {});
    const cell = (row[source] ||= {score: 0, max: 0, count: 0});
    cell.score += s; cell.max += m; cell.count += 1;
  };
  for (const h of homework) add(h.subject_id, "homework", h.score, h.max_score);
  for (const m of marks) if (["unit", "project", "end_term"].includes(m.category)) add(m.subject_id, m.category, m.score, m.maximum_marks);
  for (const row of Object.values(out)) for (const c of Object.values(row)) c.pct = r2((c.score / c.max) * 100);
  return out;
}

// Combines sources by total score over total maximum (a big test weighs more than a small quiz).
const combine = (row, ...sources) => {
  const cells = sources.map((s) => row?.[s]).filter(Boolean);
  const score = cells.reduce((a, c) => a + c.score, 0), max = cells.reduce((a, c) => a + c.max, 0);
  return max ? (score / max) * 100 : null;
};

export function applyMarkSources(level, content, subjects, summary) {
  const c = {...content};
  const filled = [];
  const byName = new Map(), byCode = new Map();
  for (const s of subjects || []) { byName.set(key(s.name), s); if (s.code) byCode.set(key(s.code), s); }
  const find = (row) => (row.code && byCode.get(key(row.code))) || byName.get(key(row.name));
  const put = (row, field, value, label) => {
    if (value == null || !blank(row[field])) return row;
    filled.push(label + " " + (row.name || row.code));
    return {...row, [field]: r2(value)};
  };
  if (level === "tvet") {
    c.modules = (c.modules || []).map((m) => {
      const subject = find(m);
      if (!subject) return m;
      let row = {...m};
      // Module credits from the curriculum set the maximum (RTB: credits x 10) unless the teacher changed it.
      if (subject.credits && (blank(row.max) || Number(row.max) === 100)) { row.max = subject.credits * 10; filled.push("Max " + row.name); }
      const max = Number(row.max) || 100, src = summary[subject.id];
      row = put(row, "fa", pctOf(combine(src, "homework", "unit"), max * TVET_WEIGHTS.fa), "FA");
      row = put(row, "ia", pctOf(combine(src, "project"), max * TVET_WEIGHTS.ia), "IA");
      row = put(row, "ca", pctOf(combine(src, "end_term"), max * TVET_WEIGHTS.ca), "CA");
      return row;
    });
  } else if (level === "secondary" && c.assessmentScheme === "nesa_25_25_50") {
    c.subjects = (c.subjects || []).map((s) => {
      const subject = find(s), src = subject && summary[subject.id];
      if (!src) return s;
      let row = put(s, "unit", pctOf(combine(src, "unit") ?? combine(src, "homework"), 25), "End-of-unit");
      row = put(row, "project", pctOf(combine(src, "project"), 25), "Project");
      return put(row, "end_term", pctOf(combine(src, "end_term"), 50), "Term exam");
    });
  } else if (level === "primary" || level === "secondary") {
    c.subjects = (c.subjects || []).map((s) => {
      const subject = find(s), src = subject && summary[subject.id];
      if (!src) return s;
      const row = put(s, "continuous", combine(src, "homework", "unit", "project"), "Continuous");
      return put(row, "exam", combine(src, "end_term"), "Exam");
    });
  }
  return {content: c, filled};
}

const pctOf = (pct, outOf) => (pct == null ? null : (pct / 100) * outOf);
