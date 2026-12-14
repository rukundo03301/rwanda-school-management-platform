// Ready-made comments teachers pick from instead of typing. The list for the learner's
// result band comes first, so the usual choice is one click away. Any comment can still be edited.
import {bandFor} from "./report-studio.mjs";

export const TEACHER_COMMENTS = [
  ["Excellent", [
    "Excellent work this term. Keep up this high standard.",
    "Outstanding results. A hard-working and focused learner.",
    "Excellent performance in theory and practice. Well done.",
  ]],
  ["Very good", [
    "Very good results this term. Keep working hard.",
    "Very good progress. Aim even higher next term.",
    "A committed learner with very good results.",
  ]],
  ["Good", [
    "Good progress this term. Keep practising.",
    "Good work. More practice will bring better results.",
    "Good effort this term. Keep going.",
  ]],
  ["Satisfactory", [
    "A fair term. More effort is needed in the weaker modules.",
    "Satisfactory results. Revise regularly and ask questions in class.",
    "Can do better with more practice and attention in class.",
  ]],
  ["Needs support", [
    "This term was difficult. Needs close support and more practice.",
    "Results are below the expected level. Must work harder and attend all classes.",
    "Needs extra help. Parents and teachers should follow up closely.",
  ]],
];

// Short comments for one module or subject.
export const MODULE_COMMENTS = [
  "Excellent", "Very good", "Good", "Fair", "Needs more practice", "Needs support",
  "Good practical skills", "Improve theory", "Improve practical work", "Reassessment needed",
];

// Groups for a select box: the learner's own band first, labelled as suggested.
export function commentGroups(pct) {
  const band = pct == null ? "" : bandFor(pct);
  const mine = TEACHER_COMMENTS.find(([b]) => b === band);
  const rest = TEACHER_COMMENTS.filter(([b]) => b !== band);
  return mine ? [["Suggested for " + pct + "% (" + band + ")", mine[1]], ...rest] : TEACHER_COMMENTS;
}
