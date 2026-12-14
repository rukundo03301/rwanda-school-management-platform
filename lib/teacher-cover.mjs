// Teachers page helpers shared by the browser and the server (no server imports here).
// A cover is a temporary class given to another teacher between two dates; it ends by itself.

export const AWAY_REASONS=[
 ["sick","Sick"],["maternity","Maternity leave"],["leave","Leave / holiday"],["training","Training or workshop"],["other","Other"]
];
export const REMOVE_REASONS=[
 "Timetable change","Teacher left the school","Class no longer has this subject","Given to another teacher","Assigned by mistake"
];
const DAY=86400000;
// Rwanda is UTC+2 all year (no daylight saving).
export function kigaliToday(now=Date.now()){return new Date(now+2*3600000).toISOString().slice(0,10);}
export function addDays(iso,n){return new Date(Date.parse(iso+"T00:00:00Z")+n*DAY).toISOString().slice(0,10);}
export function isIsoDate(v){
 if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
 const t=Date.parse(v+"T00:00:00Z");return !Number.isNaN(t)&&new Date(t).toISOString().slice(0,10)===v;
}
// Dates for an absence or a cover: start no more than 30 days back, end on or after start, at most a year long.
export function checkCoverDates(startsOn,endsOn,today=kigaliToday()){
 if(!isIsoDate(startsOn)||!isIsoDate(endsOn))return "Choose a start date and an end date";
 if(endsOn<startsOn)return "The end date is before the start date";
 if(startsOn<addDays(today,-30))return "The start date is more than 30 days ago";
 if(endsOn<today)return "The end date has already passed";
 if(endsOn>addDays(startsOn,366))return "A cover can last at most one year";
 return null;
}
// What a row means today: "regular", "cover" (on now), "cover-soon" (starts later), "paused" (owner is away).
export function rowState(a,today=kigaliToday()){
 if(a.kind==="cover"){
  if(a.ended_at)return "ended";
  if(a.ends_on<today)return "ended";
  return a.starts_on>today?"cover-soon":"cover";
 }
 if(a.paused_until)return "paused";
 return a.active?"regular":"off";
}
export function niceDate(iso){
 if(!isIsoDate(iso))return "";
 return new Date(iso+"T00:00:00Z").toLocaleDateString("en-GB",{day:"numeric",month:"short",timeZone:"UTC"});
}
// Who should cover a class and subject: teachers of the same subject first, then teachers who already know
// the class, then the least busy. The away teacher and anyone away on those dates are left out.
export function coverSuggestions({teachers,assignments,classId,subjectId,awayIds=[],today=kigaliToday()}){
 const live=assignments.filter(a=>{const s=rowState(a,today);return s==="regular"||s==="cover"||s==="cover-soon";});
 const load=new Map(),subj=new Set(),cls=new Set();
 for(const a of live){
  load.set(a.teacher_id,(load.get(a.teacher_id)||0)+1);
  if(a.subject_id===subjectId)subj.add(a.teacher_id);
  if(a.class_id===classId)cls.add(a.teacher_id);
 }
 const away=new Set(awayIds);
 return teachers.filter(t=>!away.has(t.id)).map(t=>({
  ...t,load:load.get(t.id)||0,sameSubject:subj.has(t.id),knowsClass:cls.has(t.id),
  score:(subj.has(t.id)?2:0)+(cls.has(t.id)?1:0)
 })).sort((a,b)=>b.score-a.score||a.load-b.load||String(a.name||a.email).localeCompare(String(b.name||b.email)));
}
// Another teacher already teaching this class and subject (shown to the principal before approving a request).
export function clashFor(assignments,teacherId,classId,subjectId,today=kigaliToday()){
 return assignments.filter(a=>a.class_id===classId&&a.subject_id===subjectId&&a.teacher_id!==teacherId&&rowState(a,today)==="regular").map(a=>a.teacher_id);
}
