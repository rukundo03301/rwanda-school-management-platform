// Report design: what each school can change on its printed learner's assessment report
// (TVET / TSS). Every word, the default and per-module Max, the pass lines, the conduct maximum
// and the deliberation text are the school's to edit. The maths never changes: FA, IA and CA are
// each out of the module Max, TO is their sum, percentages and positions come from the marks.
// Pure helpers shared by the API, the editor, the preview and the tests.

export const DEFAULT_DESIGN = Object.freeze({
  countryLine: "REPUBLIC OF RWANDA",
  ministryLine: "MINISTRY OF EDUCATION",
  reportTitle: "LEARNER'S ASSESSMENT REPORT",
  qualification: "TSS",
  sector: "",
  // Set per class by its report template (lib/report-class-template.mjs).
  qualificationTitle: "",
  trade: "",
  uses: ["fa", "ia", "ca"],
  defaultMax: 100,
  moduleMax: {},
  labels: {fa: "FA", ia: "IA", ca: "CA", to: "TO", at: "AT"},
  groupLabels: {complementary: "COMPLEMENTARY MODULES", core: "CORE MODULES", general: "GENERAL MODULES", specific: "SPECIFIC MODULES"},
  passLines: {specific: 70, general: 50, complementary: 50},
  conductMax: 40,
  autoPositions: true,
  deliberation: ["", "", ""],
  abbreviations: "",
  trainerLabel: "Class trainer",
  headLabel: "Head of school",
  parentLabel: "Parent / Guardian",
  commentsLabel: "CLASS TRAINER'S COMMENTS & REMARKS",
  footerNote: "",
});

const text = (v, max, fallback) => {
  const s = typeof v === "string" ? v.replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
  return s || fallback;
};
const numberIn = (v, min, max, fallback, label, problems) => {
  if (v === "" || v === null || v === undefined) return fallback;
  const n = Number(v);
  if (Number.isFinite(n) && n >= min && n <= max) return Math.round(n * 100) / 100;
  problems.push(label + " must be a number from " + min + " to " + max + ".");
  return fallback;
};
const codeKey = (c) => String(c || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20);

// Cleans what the school saved. Missing or blank values fall back to the official defaults.
export function cleanDesign(input, problems = []) {
  const d = input && typeof input === "object" ? input : {};
  const D = DEFAULT_DESIGN;
  const moduleMax = {};
  for (const [k, v] of Object.entries(d.moduleMax && typeof d.moduleMax === "object" ? d.moduleMax : {}).slice(0, 300)) {
    const key = codeKey(k);
    if (!key || v === "" || v == null) continue;
    const n = numberIn(v, 1, 1000, null, "Weight for " + key, problems);
    if (n != null) moduleMax[key] = n;
  }
  const L = d.labels || {}, G = d.groupLabels || {}, P = d.passLines || {};
  const delib = Array.isArray(d.deliberation) ? d.deliberation : [];
  return {
    countryLine: text(d.countryLine, 80, D.countryLine),
    ministryLine: text(d.ministryLine, 80, D.ministryLine),
    reportTitle: text(d.reportTitle, 80, D.reportTitle),
    qualification: text(d.qualification, 40, D.qualification),
    sector: text(d.sector, 60, ""),
    qualificationTitle: text(d.qualificationTitle, 80, ""),
    trade: text(d.trade, 40, ""),
    uses: Array.isArray(d.uses) && D.uses.some((k) => d.uses.includes(k)) ? D.uses.filter((k) => d.uses.includes(k)) : [...D.uses],
    defaultMax: numberIn(d.defaultMax, 1, 1000, D.defaultMax, "Default Weight", problems),
    moduleMax,
    labels: Object.fromEntries(Object.entries(D.labels).map(([k, v]) => [k, text(L[k], 8, v)])),
    groupLabels: Object.fromEntries(Object.entries(D.groupLabels).map(([k, v]) => [k, text(G[k], 60, v)])),
    passLines: Object.fromEntries(Object.entries(D.passLines).map(([k, v]) => [k, numberIn(P[k], 0, 100, v, "Pass line for " + k + " modules", problems)])),
    conductMax: numberIn(d.conductMax, 1, 1000, D.conductMax, "Conduct maximum", problems),
    autoPositions: d.autoPositions !== false,
    deliberation: [0, 1, 2].map((i) => text(delib[i], 200, "")),
    abbreviations: text(d.abbreviations, 600, ""),
    trainerLabel: text(d.trainerLabel, 40, D.trainerLabel),
    headLabel: text(d.headLabel, 40, D.headLabel),
    parentLabel: text(d.parentLabel, 40, D.parentLabel),
    commentsLabel: text(d.commentsLabel, 60, D.commentsLabel),
    footerNote: text(d.footerNote, 300, ""),
  };
}

export const designProblems = (input) => { const p = []; cleanDesign(input, p); return p; };

// The Max a new report uses for a module: the school's Max for that code, else its default.
export function maxFor(design, code) {
  const d = design || DEFAULT_DESIGN;
  const k = codeKey(code);
  return (k && d.moduleMax?.[k]) || d.defaultMax || 100;
}

// Deliberation lines printed on the report: the school's own, or written from its pass lines.
export function deliberationLines(design) {
  const d = design || DEFAULT_DESIGN, p = d.passLines || DEFAULT_DESIGN.passLines;
  const auto = [
    "Each module is independently deliberated.",
    "The passing line for complementary and general modules is " + p.general + "%" + (p.complementary !== p.general ? " (complementary " + p.complementary + "%)" : "") + ".",
    "The passing line for specific modules is " + p.specific + "%.",
  ];
  return auto.map((a, i) => (d.deliberation?.[i] || a));
}

export function abbreviationsText(design) {
  const d = design || DEFAULT_DESIGN, L = d.labels || DEFAULT_DESIGN.labels;
  return d.abbreviations || (L.fa + ": Formative Assessment · " + L.ia + ": Integrated Assessment · " + L.ca +
    ": Comprehensive Assessment (each out of Weight) · " + L.to + ": Total marks · " + L.at + ": Annual total · Rk: Rank · Dc: Decision · C: Competent · NYC: Not Yet Competent · N/A: not given");
}
