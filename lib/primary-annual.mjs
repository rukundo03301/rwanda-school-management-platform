// Terms 1, 2 and 3 of a primary report side by side: per subject the continuous, exam and
// total percentages of each term, then the annual average of the term totals and its grade.
import {gradeFor} from "./report-templates.mjs";

const n = (v) => v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v);
const r1 = (v) => v == null ? null : Math.round(v * 10) / 10;
const mean = (xs) => { const v = xs.filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };

export function buildPrimaryAnnual(termReports) {
  const byTerm = {1: null, 2: null, 3: null};
  for (const t of termReports || []) { const k = Number(t.term_number); if (k >= 1 && k <= 3) byTerm[k] = t; }
  const names = [];
  for (const k of [1, 2, 3]) for (const s of byTerm[k]?.content?.subjects || []) if (s?.name && !names.includes(s.name)) names.push(s.name);
  const rows = names.map((name) => {
    const terms = {};
    for (const k of [1, 2, 3]) {
      const s = (byTerm[k]?.content?.subjects || []).find((x) => x.name === name);
      terms[k] = s ? {ca: n(s.continuous), ex: n(s.exam), to: n(s.total)} : null;
    }
    const avg = mean([1, 2, 3].map((k) => terms[k]?.to ?? null));
    return {name, terms, annual: r1(avg), grade: avg == null ? "" : gradeFor(avg)};
  });
  const terms = {};
  for (const k of [1, 2, 3]) {
    const t = byTerm[k], c = t?.content || {};
    terms[k] = {present: !!t, average: n(c.average), grade: c.overallGrade || "", position: c.classPosition || "",
      conduct: c.conduct || "", attendance: c.attendance?.total ? c.attendance.present + "/" + c.attendance.total : "",
      comment: t?.teacher_comment || ""};
  }
  const avg = mean([1, 2, 3].map((k) => terms[k].average));
  const last = [3, 2, 1].map((k) => byTerm[k]).find(Boolean);
  return {rows, terms, annual: {average: r1(avg), grade: avg == null ? "" : gradeFor(avg),
    position: last?.content?.annualPosition || "", deliberation: byTerm[3]?.content?.deliberation || "",
    headteacher: last?.headteacher_comment || ""}};
}
