// Builds the RTB "Learner's Assessment Report" from one learner's term reports of one academic
// year: every module with its Term 1, 2 and 3 marks (FA, IA, CA, TO) and the annual result.
// Pure function, shared by the printed report and the tests. Missing marks stay blank, never zero.
import {TVET_CATEGORIES,categoryFor,PASS_LINE_BY_GROUP} from "./report-templates.mjs";

// Annual pass lines used when the assessor has not recorded a decision for the module.
export const PASS_LINE = PASS_LINE_BY_GROUP;

const n = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
const r2 = (v) => Math.round(v * 100) / 100;
const pct = (got, max) => (max ? r2((got / max) * 100) : null);
const sum = (list) => list.reduce((a, v) => a + v, 0);
const keyOf = (m) => (m.code ? "c:" + String(m.code).toUpperCase() : "n:" + String(m.name || "").trim().toLowerCase());

// As on the official RTB report, FA, IA and CA are each out of the module Max, so a term's TO is
// out of Max x the number of those marks entered (an empty IA is N/A and does not count).
// Example: Max 100, FA 77, CA 63 -> TO 140 out of 200 = 70%. Legacy term reports
// (formative /50 + summative /50) show their total in TO only, out of 100.
function termCell(m, max) {
  const legacy = m.fa === undefined && m.ia === undefined && m.ca === undefined;
  if (legacy) { const to = n(m.total); return {fa: null, ia: null, ca: null, to, outOf: to == null ? 0 : 100, legacy: true}; }
  const fa = n(m.fa), ia = n(m.ia), ca = n(m.ca);
  const parts = [fa, ia, ca].filter((v) => v != null);
  const to = parts.length ? r2(sum(parts)) : null;
  return {fa, ia, ca, to, outOf: max * parts.length};
}

export function buildTvetAnnual(termReports, {passLines = PASS_LINE} = {}) {
  const terms = [...(termReports || [])]
    .filter((t) => [1, 2, 3].includes(Number(t?.term_number)))
    .sort((a, b) => a.term_number - b.term_number);
  const latest = terms[terms.length - 1] || null;
  const modules = new Map();
  // Latest term first so module order, names and maximum follow the newest report.
  for (const t of [...terms].reverse()) {
    for (const m of t.content?.modules || []) {
      const k = keyOf(m);
      if (!modules.has(k)) modules.set(k, {code: m.code || "", name: m.name, category: m.category || categoryFor(m.code),
        max: n(m.max) || 100, terms: {}, decision: ""});
      const row = modules.get(k);
      if (!row.terms[t.term_number]) row.terms[t.term_number] = termCell(m, n(m.max) || 100);
      if (!row.decision && m.competence) row.decision = m.competence;
    }
  }
  const order = latest ? (latest.content?.modules || []).map(keyOf) : [];
  const rows = [...modules.entries()].sort((a, b) => {
    const ia = order.indexOf(a[0]), ib = order.indexOf(b[0]);
    return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
  }).map(([, row]) => {
    const done = [1, 2, 3].map((t) => row.terms[t]).filter((c) => c && c.to != null);
    const at = done.length ? r2(sum(done.map((c) => c.to))) : null;
    const atMax = sum(done.map((c) => c.outOf));
    const p = at == null ? null : pct(at, atMax);
    const decision = row.decision || (p == null ? "" : p >= (passLines?.[row.category] ?? PASS_LINE[row.category]) ? "competent" : "not_yet_competent");
    return {...row, at, atMax, pct: p, decision, decisionFromMarks: !row.decision && !!decision};
  });

  const termSummary = {};
  for (const t of [1, 2, 3]) {
    const report = terms.find((x) => x.term_number === t);
    const cells = rows.map((r) => r.terms[t]).filter(Boolean);
    const marked = cells.filter((c) => c.to != null);
    const part = (k) => { const v = cells.map((c) => c[k]).filter((v) => v != null); return v.length ? r2(sum(v)) : null; };
    const to = marked.length ? r2(sum(marked.map((c) => c.to))) : null;
    const max = sum(marked.map((c) => c.outOf));
    termSummary[t] = {present: !!report, fa: part("fa"), ia: part("ia"), ca: part("ca"), to, max,
      pct: to == null ? null : pct(to, max), position: report?.content?.classPosition || "",
      conduct: n(report?.content?.conductMarks), comment: report?.teacher_comment || ""};
  }
  const scored = rows.filter((r) => r.at != null);
  const at = scored.length ? r2(sum(scored.map((r) => r.at))) : null;
  const atMax = sum(scored.map((r) => r.atMax));
  const conducts = [1, 2, 3].map((t) => termSummary[t].conduct).filter((v) => v != null);
  const annual = {at, max: atMax, pct: at == null ? null : pct(at, atMax),
    position: latest?.content?.annualPosition || "",
    conduct: conducts.length ? Math.round(sum(conducts) / conducts.length) : null,
    remark: latest?.headteacher_comment || "", deliberation: latest?.content?.deliberation || "",
    competent: rows.filter((r) => r.decision === "competent").length, modules: rows.length};

  const groups = TVET_CATEGORIES.map(([key, label]) => ({key, label, rows: rows.filter((r) => r.category === key)}))
    .filter((g) => g.rows.length);
  return {groups, rows, terms: termSummary, annual, maxTotal: sum(rows.map((r) => r.max)), latestTerm: latest?.term_number || null};
}
