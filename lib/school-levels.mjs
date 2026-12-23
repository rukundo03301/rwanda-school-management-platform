// The levels a school can teach, in the order they are shown. "private" is for private candidates:
// people who study or sit exams with the school without being its regular students.
export const SCHOOL_LEVELS=Object.freeze(["nursery","primary","secondary","tvet","private","university"]);
// A private candidate class writes its term reports in the format of what it studies.
// The database function school_report_band uses the same rule.
export function reportBand(c){
 if(c?.level_band!=="private")return c?.level_band??null;
 const t=(c.name||"")+" "+(c.level||"");
 return /\bL[1-7]|\blevel ?[1-7]|\bTSS\b|\bTVET\b/i.test(t)?"tvet":/\bP[1-6]|primary/i.test(t)?"primary":"secondary";
}
