// Display-only formatting. Never invent a missing mark or recompute approved reports.
export const NESA_COMPONENT_SCHEME="nesa_25_25_50";
export function secondaryLevelLabel(className=""){
 const name=String(className||"").trim();
 if(/(?:^|\b)(?:senior|s)\s*[456](?:\b|[a-z])/i.test(name)||/advanced/i.test(name))return "ADVANCED LEVEL";
 if(/(?:^|\b)(?:senior|s)\s*[123](?:\b|[a-z])/i.test(name)||/ordinary/i.test(name))return "ORDINARY LEVEL";
 return "SECONDARY EDUCATION";
}
export function secondaryAssessmentLayout(content={}){
 const nesa=content.assessmentScheme===NESA_COMPONENT_SCHEME;
 return {
  nesa,
  columns:nesa?["UNIT (25)","PROJECT (25)","EXAM (50)","TOTAL / 100"]:["CONTINUOUS %","EXAM %","TOTAL %"],
  rows:(Array.isArray(content.subjects)?content.subjects:[]).map(s=>({
   name:String(s.name||"Subject"),
   points:nesa?[s.unit,s.project,s.end_term,s.total]:[s.continuous,s.exam,s.total],
   grade:s.grade||"",comment:s.comment||""
  })),
  average:content.average??null,
  conduct:content.conduct||"",
  attendance:content.attendance||{}
 };
}
export function scoreLabel(value){
 if(value===null||value===undefined||value==="")return "—";
 const n=Number(value);return Number.isFinite(n)?n.toLocaleString("en-RW",{maximumFractionDigits:2}):"—";
}
export function safeTenantReportColor(value){
 return typeof value==="string"&&/^#[0-9a-f]{6}$/i.test(value)?value:"#1E3A8A";
}
