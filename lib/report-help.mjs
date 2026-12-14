// Plain guidance for report messages: when something stops a teacher or principal, say what to
// do next. Returns null for messages that only confirm success.
const RULES = [
  [/e-signature/i, "Your e-signature is needed", [
    "Press Set up my e-signature (below, or at the top of the page).",
    "Draw or type your signature, check your name and title, then press Save my signature.",
    "Press the same button again (Sign and submit, or Sign and approve).",
  ], "signature"],
  [/Complete before submitting|Still missing|not complete|kept as drafts|Missing:/i, "Some parts of the report are not finished", [
    "Enter the FA, IA and CA marks for every module named in the message. The decision C or NYC then fills itself.",
    "If the learner did not take a module this term, press Remove on that module's line.",
    "Make sure there is a teacher comment: pick a ready comment or type at least 5 letters.",
    "Press Save draft, then Sign and submit again.",
  ]],
  [/teacher comment|comment of at least/i, "The teacher comment is missing", [
    "Open Pick a ready comment above the comment box and choose one, or type at least 5 letters.",
    "Then press Sign and submit again.",
  ]],
  [/cannot be more than|must be a number|correct before saving/i, "A mark is not allowed", [
    "Each of FA, IA and CA is out of the module's Weight (like the RTB paper report).",
    "Each mark must be a number from 0 up to the Weight.",
    "Fix the marks named in the message, then save again.",
  ]],
  [/education level/i, "This class has no education level yet", [
    "Ask the school administrator to set the class level in School Settings, then open Report Cards again.",
  ]],
  [/Choose at least one|Tick at least one|None of the selected/i, "Nothing to do yet", [
    "Tick the students or reports you want, then press the button again.",
  ]],
  [/\.xls\b|Excel file could not/i, "This file cannot be read", [
    "In Excel choose File, Save As, Excel Workbook (.xlsx) or CSV, then upload that file.",
    "Or copy the cells and use Paste from Excel.",
  ]],
  [/sign in/i, "Please sign in again", [
    "Your session has ended. Sign in again, then repeat the step.",
  ]],
  [/Only |not allowed|permission/i, "You cannot do this step", [
    "Only people the school owner chooses can review, approve or publish reports.",
    "Ask the school owner to tick your name under Who can do what.",
  ]],
  [/Failed to fetch|network|timed out|offline/i, "No internet connection", [
    "Check the internet connection, then press the button again.",
  ]],
  [/Not done|Not sent|Could not|failed|unavailable|Unknown|Unsupported/i, "Something did not work", [
    "Read the message above, then try again.",
    "If it keeps happening, send a screenshot of this message to the school administrator.",
  ]],
];

export function reportHelp(message) {
  const text = String(message || "");
  if (!text) return null;
  const hit = RULES.find(([re]) => re.test(text));
  return hit ? { title: hit[1], steps: hit[2], action: hit[3] || "" } : null;
}
