// Class report template (TSS): the report a class prints, set once by its teachers and used for
// every learner of that class. It holds the modules on the report (their order, group, name and
// Weight), the modules taken off it, which of FA, IA and CA the class uses, and the words at the
// top. It lives inside the school's report settings, one entry per class.
// Pure helpers shared by the API, the editor and the tests.
import {categoryFor, TVET_CATEGORIES} from "./report-templates.mjs";
import {cleanDesign, maxFor} from "./report-design.mjs";

export const ASSESSMENTS = ["fa", "ia", "ca"];
const text = (v, max) => (typeof v === "string" ? v.replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const codeOf = (v) => text(v, 20).toUpperCase();
const blank = (v) => v === null || v === undefined || v === "";
export const moduleKey = (m) => codeOf(m?.code) || "n:" + text(m?.name, 120).toLowerCase();
export const hasMarks = (m) => ["fa", "ia", "ca", "formative", "summative"].some((k) => !blank(m?.[k]));

export function cleanClassTemplate(input, problems = []) {
  const t = input && typeof input === "object" ? input : {};
  const uses = Array.isArray(t.uses) ? ASSESSMENTS.filter((k) => t.uses.includes(k)) : [...ASSESSMENTS];
  if (!uses.length) problems.push("Choose at least one of FA, IA and CA.");
  const seen = new Set(), modules = [], hidden = [];
  for (const m of Array.isArray(t.modules) ? t.modules.slice(0, 60) : []) {
    const code = codeOf(m?.code), name = text(m?.name, 120);
    if (!code && !name) { problems.push("Give every module a name."); continue; }
    const key = moduleKey({code, name});
    if (seen.has(key)) { problems.push((code || name) + " is on the report twice."); continue; }
    seen.add(key);
    const out = {code, name};
    if (TVET_CATEGORIES.some(([k]) => k === m.category) && m.category !== categoryFor(code)) out.category = m.category;
    if (!blank(m.max)) {
      const n = Number(m.max);
      if (Number.isFinite(n) && n >= 1 && n <= 1000) out.max = Math.round(n * 100) / 100;
      else problems.push("Weight for " + (code || name) + " must be a number from 1 to 1000.");
    }
    if (m.added === true) out.added = true;
    modules.push(out);
  }
  if (modules.length > 40) problems.push("A report can have at most 40 modules.");
  for (const m of Array.isArray(t.hidden) ? t.hidden.slice(0, 60) : []) {
    const h = {code: codeOf(m?.code), name: text(m?.name, 120)}, key = moduleKey(h);
    if ((h.code || h.name) && !seen.has(key)) { seen.add(key); hidden.push(h); }
  }
  return {reportTitle: text(t.reportTitle, 80), qualificationTitle: text(t.qualificationTitle, 80), trade: text(t.trade, 40),
    sector: text(t.sector, 60), uses: uses.length ? uses : [...ASSESSMENTS], modules, hidden};
}

// Names that are the same as the school's own module name are not stored twice.
export function compactTemplate(t, catalog) {
  const names = new Map((catalog || []).map((s) => [codeOf(s.code), s.name]));
  const slim = (m) => { const out = {...m}; if (m.code && names.get(m.code) === m.name) delete out.name; return out; };
  return {...t, modules: t.modules.map(slim), hidden: t.hidden.map(slim)};
}

// The modules a class prints: the template's own order first, then every subject given to the
// class since the template was saved, so a new subject always reaches the report.
// linked: subjects of the class. catalog: every subject of the school.
export function resolveTemplate(saved, linked, catalog = []) {
  const all = new Map([...catalog, ...linked].map((s) => [moduleKey(s), s])), inClass = new Set(linked.map(moduleKey));
  const fill = (m) => ({...m, name: m.name || all.get(moduleKey(m))?.name || m.code});
  const t = cleanClassTemplate(saved || {});
  const modules = (saved?.modules || []).map(fill).filter((m) => m.added || inClass.has(moduleKey(m)));
  const hidden = (saved?.hidden || []).map(fill);
  const known = new Set([...modules, ...hidden].map(moduleKey));
  const order = (a, b) => (a.code || a.name).localeCompare(b.code || b.name);
  for (const s of [...linked].sort(order)) if (!known.has(moduleKey(s))) { known.add(moduleKey(s)); modules.push({code: s.code || "", name: s.name}); }
  return {...t, modules: modules.map((m) => ({...m, category: m.category || categoryFor(m.code)})), hidden};
}

// The school's report design with this class's own words and Weights on top.
export function classDesign(design, saved) {
  const d = cleanDesign(design);
  if (!saved) return d;
  const t = cleanClassTemplate({...saved, modules: (saved.modules || []).map((m) => ({...m, name: m.name || m.code}))});
  return cleanDesign({...d, reportTitle: t.reportTitle || d.reportTitle, qualificationTitle: t.qualificationTitle, trade: t.trade,
    sector: t.sector || d.sector, uses: t.uses,
    moduleMax: {...d.moduleMax, ...Object.fromEntries(t.modules.filter((m) => m.code && m.max).map((m) => [m.code, m.max]))}});
}

// Brings one saved report in line with its class template without losing a mark:
//  - a module of the class that the report does not have yet is added, empty;
//  - a module taken off the template leaves the report; if it had marks they are set aside and
//    come back if the module is put back;
//  - a module the teacher removed for this one learner stays removed;
//  - a module the teacher added for this one learner stays.
// applyWeights also gives the report the template's Weights, except where a mark would be too big.
export function syncModules(content, template, design, {applyWeights = false} = {}) {
  const c = content && typeof content === "object" ? content : {};
  const saved = new Map((c.modules || []).map((m) => [moduleKey(m), m]));
  const aside = new Map((c.setAside || []).map((m) => [moduleKey(m), m]));
  const off = new Set(template.hidden.map(moduleKey));
  const modules = [], keptWeight = [];
  for (const m of template.modules) {
    const key = moduleKey(m);
    let row = saved.get(key);
    saved.delete(key);
    if (!row && aside.get(key)?.learner) continue;
    if (!row && aside.has(key)) { row = aside.get(key); aside.delete(key); }
    if (!row) row = {fa: "", ia: "", ca: "", competence: "", comment: "", max: m.max || maxFor(design, m.code)};
    const out = {...row, code: m.code, name: m.name, category: m.category};
    if (applyWeights && m.max && Number(out.max) !== m.max) {
      if (ASSESSMENTS.every((k) => blank(out[k]) || Number(out[k]) <= m.max)) out.max = m.max; else keptWeight.push(m.code || m.name);
    }
    modules.push(out);
  }
  for (const [key, m] of saved) {
    if (!off.has(key)) modules.push(m);
    else if (hasMarks(m)) aside.set(key, m);
  }
  const out = {...c, modules};
  if (aside.size) out.setAside = [...aside.values()]; else delete out.setAside;
  return {content: out, keptWeight};
}

// The teacher pressed Remove for one learner: remember it, so the class template does not bring
// the module back for that learner, and keep any marks it had.
export function removeForLearner(content, nextModules) {
  const now = new Set(nextModules.map(moduleKey));
  const gone = (content.modules || []).filter((m) => (m.code || m.name) && !now.has(moduleKey(m)));
  // Retyping a code or name changes the key but not the number of rows: that is an edit, not a removal.
  const removed = nextModules.length < (content.modules || []).length ? gone.map((m) => ({...m, learner: true})) : [];
  const setAside = [...(content.setAside || []).filter((m) => !now.has(moduleKey(m)) && !removed.some((r) => moduleKey(r) === moduleKey(m))), ...removed];
  const out = {...content, modules: nextModules};
  if (setAside.length) out.setAside = setAside; else delete out.setAside;
  return out;
}
