// Report templates, one per education level. The class's education level decides the template.
// Shared by the server (validation) and the browser (forms and the printed report).
export const TEMPLATE_LABEL = {
  nursery: "Early Years Learning and Development Report",
  primary: "Primary School Term Report",
  secondary: "Secondary School Term Report",
  tvet: "TVET Student Term Report",
  university: "University Semester Transcript",
};
export const NURSERY_AREAS = [
  ["language_communication", "Language and communication"],
  ["numeracy_early_math", "Numeracy and early mathematics"],
  ["social_emotional", "Social and emotional development"],
  ["physical_health", "Physical development and health"],
  ["creative_arts_culture", "Creative arts and culture"],
  ["environment_science", "Environment and science"],
];
export const NURSERY_DESCRIPTORS = [["developing", "Developing"], ["secure", "Secure"], ["extending", "Extending"]];
export const COMPETENCE = [["competent", "Competent"], ["not_yet_competent", "Not yet competent"]];

// Default grade scales, printed on every report so families can read the grades.
const SCALE = [[80, "A"], [70, "B"], [60, "C"], [50, "D"], [40, "E"], [0, "F"]];
const UNI = [[70, "A", 5], [60, "B", 4], [50, "C", 3], [45, "D", 2], [40, "E", 1], [0, "F", 0]];
export const gradeFor = (pct) => (SCALE.find(([m]) => pct >= m) || SCALE[SCALE.length - 1])[1];
export const uniGrade = (pct) => { const g = UNI.find(([m]) => pct >= m) || UNI[UNI.length - 1]; return { grade: g[1], points: g[2] }; };
export const SCALE_TEXT = {
  primary: "A 80 to 100, B 70 to 79, C 60 to 69, D 50 to 59, E 40 to 49, F below 40",
  secondary: "A 80 to 100, B 70 to 79, C 60 to 69, D 50 to 59, E 40 to 49, F below 40",
  university: "A 70+ (5), B 60 to 69 (4), C 50 to 59 (3), D 45 to 49 (2), E 40 to 44 (1), F below 40 (0)",
};

const text = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
// Numbers outside the allowed range are never dropped silently: each one is reported by name.
const numIn = (problems) => (v, min, max, label) => {
  if (v === "" || v == null) return null;
  const n = Number(v);
  if (Number.isFinite(n) && n >= min && n <= max) return Math.round(n * 100) / 100;
  problems.push(`${label} must be a number from ${min} to ${max}.`);
  return null;
};
const rows = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);

// Lists every value the teacher must correct before the report can be saved.
export function contentProblems(template, input) { const problems = []; cleanContent(template, input, problems); return problems; }

// Returns clean content for the template. Values that are out of range are collected in
// `problems` when given; otherwise the first one is thrown as a readable message.
export function cleanContent(template, input, problems) {
  const collect = Array.isArray(problems) ? problems : [];
  const num = numIn(collect);
  const out = buildContent(template, input, num);
  const a = out.attendance;
  if (a.present != null && a.total != null && a.present > a.total) collect.push("Days present cannot be more than school days.");
  if (!Array.isArray(problems) && collect.length) throw new Error(collect[0]);
  return out;
}

function buildContent(template, input, num) {
  const c = input && typeof input === "object" ? input : {};
  const attendance = { present: num(c.attendance?.present, 0, 400, "Days present"), total: num(c.attendance?.total, 0, 400, "School days") };
  if (template === "nursery") {
    const areas = {};
    for (const [key] of NURSERY_AREAS) {
      const a = c.areas?.[key] || {};
      const descriptor = NURSERY_DESCRIPTORS.some(([d]) => d === a.descriptor) ? a.descriptor : "";
      areas[key] = { descriptor, summary: text(a.summary, 600) };
    }
    return { areas, attendance };
  }
  if (template === "primary" || template === "secondary") {
    // New secondary forms use NESA 25/25/50 component points, each normalized
    // to a total of 100. Existing continuous/exam 50/50 reports remain in
    // their original scheme; never regrade historical marks merely on display.
    const nesa = template === "secondary" && c.assessmentScheme === "nesa_25_25_50";
    const subjects = rows(c.subjects, 30).map((s) => {
      const label = text(s.name, 100) || "Subject";
      if (nesa) {
        const unit = num(s.unit, 0, 25, `${label} end-of-unit points`);
        const project = num(s.project, 0, 25, `${label} project points`);
        const end_term = num(s.end_term, 0, 50, `${label} end-of-term points`);
        const total = unit == null || project == null || end_term == null ? null : Math.round((unit + project + end_term) * 100) / 100;
        return {name:text(s.name,100),unit,project,end_term,total,
          grade:total == null ? "" : gradeFor(total),comment:text(s.comment,300)};
      }
      const continuous = num(s.continuous, 0, 100, `${label} continuous mark`);
      const exam = num(s.exam, 0, 100, `${label} exam mark`);
      const total = continuous == null || exam == null ? null : Math.round((continuous * 0.5 + exam * 0.5) * 100) / 100;
      return {name:text(s.name,100),continuous,exam,total,
        grade:total == null ? "" : gradeFor(total),comment:text(s.comment,300)};
    }).filter((s) => s.name);
    const done = subjects.filter((s) => s.total != null);
    const average = done.length && (template!=="secondary" || done.length===subjects.length) ? Math.round(done.reduce((a, s) => a + s.total, 0) / done.length * 100) / 100 : null;
    return { subjects, average, overallGrade: average == null ? "" : gradeFor(average),
      conduct: text(c.conduct, 300), attendance,
      ...(template==="secondary"?{assessmentScheme:nesa?"nesa_25_25_50":"legacy_50_50"}:{}) };
  }
  if (template === "tvet") {
    // Optional marks: formative /50 and summative /50 make a total /100. The competence decision
    // stays the assessor's choice; it is never derived from the marks automatically.
    const modules = rows(c.modules, 30).map((m) => {
      const label = text(m.name, 120) || "Module";
      const formative = num(m.formative, 0, 50, `${label} formative marks`);
      const summative = num(m.summative, 0, 50, `${label} summative marks`);
      const total = formative == null || summative == null ? null : Math.round((formative + summative) * 100) / 100;
      return { code: text(m.code, 20), name: text(m.name, 120), formative, summative, total,
        competence: COMPETENCE.some(([k]) => k === m.competence) ? m.competence : "",
        hours: num(m.hours, 0, 2000, `${label} practical hours`), comment: text(m.comment, 300) };
    }).filter((m) => m.name);
    const marked = modules.filter((m) => m.total != null);
    const average = marked.length ? Math.round(marked.reduce((a, m) => a + m.total, 0) / marked.length * 100) / 100 : null;
    return { modules, average, conduct: text(c.conduct, 300), classPosition: text(c.classPosition, 20), attendance };
  }
  if (template === "university") {
    const courses = rows(c.courses, 30).map((k) => {
      const label = text(k.name, 120) || "Course"; const mark = num(k.mark, 0, 100, `${label} mark`), credits = num(k.credits, 0, 60, `${label} credits`);
      const g = mark == null ? { grade: "", points: null } : uniGrade(mark);
      return { code: text(k.code, 20), name: text(k.name, 120), credits, mark, grade: g.grade, points: g.points };
    }).filter((k) => k.name);
    const graded = courses.filter((k) => k.points != null && k.credits);
    const credits = graded.reduce((a, k) => a + k.credits, 0);
    const gpa = credits ? Math.round(graded.reduce((a, k) => a + k.points * k.credits, 0) / credits * 100) / 100 : null;
    return { courses, credits, gpa, attendance };
  }
  throw new Error("Unknown report template");
}

// What must be filled in before the teacher can submit.
export function missingForSubmit(template, c) {
  if (template === "nursery") return NURSERY_AREAS.filter(([k]) => !c.areas?.[k]?.descriptor || !c.areas?.[k]?.summary).map(([, l]) => l);
  if (template === "primary" || template === "secondary") return c.subjects?.length ? c.subjects.filter((s) => s.total == null).map((s) => s.name + " marks") : ["at least one subject"];
  if (template === "tvet") return c.modules?.length ? c.modules.filter((m) => !m.competence).map((m) => m.name + " competence") : ["at least one module"];
  if (template === "university") return c.courses?.length ? c.courses.filter((k) => k.mark == null || !k.credits).map((k) => k.name + " mark and credits") : ["at least one course"];
  return [];
}
