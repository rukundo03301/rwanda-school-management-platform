// Class positions worked out from the marks, never typed: who is 1st, 2nd, 3rd in the class for
// a term, and for the year so far. Highest percentage first; equal percentages share a place
// (1, 2, 2, 4). Learners with no marks are not ranked. Pure, shared by the API and the tests.
import {buildTvetAnnual} from "./tvet-annual.mjs";

const n = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
const r2 = (v) => Math.round(v * 100) / 100;

// A term report's percentage. TVET is worked out again from the marks (FA, IA, CA each out of
// the module Max), so reports saved under any earlier rule still rank correctly.
export function reportPercent(template, content) {
  const c = content || {};
  if (template === "tvet") {
    let got = 0, out = 0;
    for (const m of c.modules || []) {
      const max = n(m.max) || 100;
      const parts = [m.fa, m.ia, m.ca].map(n).filter((v) => v != null && Number.isFinite(v));
      if (parts.length) { got += parts.reduce((a, v) => a + v, 0); out += max * parts.length; }
      else if (n(m.total) != null && m.fa === undefined && m.ia === undefined && m.ca === undefined) { got += n(m.total); out += 100; }
    }
    return out ? r2((got / out) * 100) : null;
  }
  const a = n(c.average);
  return a != null && Number.isFinite(a) ? a : null;
}

// list: [{key, pct}] -> Map key -> "N out of M"
export function rankList(list) {
  const scored = list.filter((x) => x.pct != null).sort((a, b) => b.pct - a.pct);
  const out = new Map();
  let place = 0;
  scored.forEach((s, i) => {
    if (i === 0 || scored[i - 1].pct !== s.pct) place = i + 1;
    out.set(s.key, place + " out of " + scored.length);
  });
  return out;
}

// reports: every report of one class and academic year (any term), each
// {student_id, term_number, template, content}. Returns position text by term and by student,
// and the year-so-far position after each term.
export function classPositions(reports) {
  const term = {}, annual = {};
  for (const t of [1, 2, 3]) {
    const these = reports.filter((r) => Number(r.term_number) === t);
    term[t] = rankList(these.map((r) => ({key: r.student_id, pct: reportPercent(r.template, r.content)})));
    const students = [...new Set(these.map((r) => r.student_id))];
    annual[t] = rankList(students.map((sid) => {
      const mine = reports.filter((r) => r.student_id === sid && Number(r.term_number) <= t);
      return {key: sid, pct: yearPercent(mine)};
    }));
  }
  return {term, annual};
}

// The year-so-far percentage of one learner: TVET from the annual total (AT out of its maximum),
// other levels the mean of the term percentages.
export function yearPercent(reports) {
  if (!reports.length) return null;
  if (reports[0].template === "tvet") {
    return buildTvetAnnual(reports.map((r) => ({term_number: Number(r.term_number), content: r.content || {}}))).annual.pct;
  }
  const p = reports.map((r) => reportPercent(r.template, r.content)).filter((v) => v != null);
  return p.length ? r2(p.reduce((a, v) => a + v, 0) / p.length) : null;
}
