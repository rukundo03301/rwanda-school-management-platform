// Earlier term reports of the same learner and academic year, so a TVET or primary report can
// print Terms 1, 2 and 3 side by side. Families only ever receive published terms.
export const YEAR_TEMPLATES=["tvet","primary"];
import {checked} from "./platform-server.js";
import {cleanDesign} from "./report-design.mjs";
import {classPositions} from "./report-positions.mjs";

export async function attachYearTerms(db,schoolId,rows,{publishedOnly=false}={}){
 const list=(rows||[]).filter(r=>r&&YEAR_TEMPLATES.includes(r.template)&&r.student_id&&r.academic_year_id);
 if(!list.length)return rows;
 const students=[...new Set(list.map(r=>r.student_id))],years=[...new Set(list.map(r=>r.academic_year_id))];
 let q=db.from("school_term_reports").select("id,student_id,academic_year_id,term_number,template,status,content,teacher_comment,headteacher_comment")
  .eq("school_id",schoolId).in("template",[...new Set(list.map(r=>r.template))]).in("student_id",students).in("academic_year_id",years);
 if(publishedOnly)q=q.eq("status","published");
 const all=await checked(q.limit(2000));
 return rows.map(r=>{
  if(!r||!YEAR_TEMPLATES.includes(r.template))return r;
  const year_terms=all.filter(x=>x.template===r.template&&x.student_id===r.student_id&&x.academic_year_id===r.academic_year_id&&x.id!==r.id&&x.term_number<r.term_number)
   .map(x=>({term_number:x.term_number,content:x.content||{},teacher_comment:x.teacher_comment||"",headteacher_comment:x.headteacher_comment||""}));
  return {...r,year_terms};
 });
}

// District and contact lines printed in the report header (published website details only).
export async function reportHeaderDetails(db,schoolId,site){
 const [sch,onb]=await Promise.all([
  checked(db.from("platform_schools").select("district").eq("id",schoolId).maybeSingle()),
  checked(db.from("school_onboarding").select("district").eq("school_id",schoolId).maybeSingle())]);
 return {district:sch?.district||onb?.district||"",email:site?.contact_email||"",phone:site?.contact_phone||""};
}

// The school's report design (labels, Max, pass lines, conduct maximum), cleaned, or the defaults.
export async function loadReportDesign(db,schoolId){
 return (await loadReportSettings(db,schoolId)).design;
}
// The design plus every class's own report template (lib/report-class-template.mjs), by class id.
export async function loadReportSettings(db,schoolId){
 const row=await checked(db.from("school_report_settings").select("design").eq("school_id",schoolId).maybeSingle());
 const templates=row?.design?.classTemplates;
 return {design:cleanDesign(row?.design||{}),templates:templates&&typeof templates==="object"?templates:{}};
}

// Positions are worked out from the marks of the whole class (see lib/report-positions.mjs) and
// written into each report's content (and its earlier terms) before it is shown, replacing any
// typed position. Schools that switch automatic positions off keep the typed ones.
export async function attachPositions(db,schoolId,rows,design){
 if(design&&design.autoPositions===false)return rows;
 const list=(rows||[]).filter(r=>r&&r.class_id&&r.academic_year_id&&r.student_id);
 if(!list.length)return rows;
 const classes=[...new Set(list.map(r=>r.class_id))],years=[...new Set(list.map(r=>r.academic_year_id))];
 const all=await checked(db.from("school_term_reports").select("student_id,class_id,academic_year_id,term_number,template,content")
  .eq("school_id",schoolId).in("class_id",classes).in("academic_year_id",years).limit(5000));
 const cache=new Map();
 const posFor=(cid,yid)=>{const k=cid+"|"+yid;if(!cache.has(k))cache.set(k,classPositions(all.filter(x=>x.class_id===cid&&x.academic_year_id===yid)));return cache.get(k);};
 return rows.map(r=>{
  if(!r||!r.class_id||!r.academic_year_id||!r.student_id)return r;
  const p=posFor(r.class_id,r.academic_year_id),t=Number(r.term_number);
  const put=(content,term,withAnnual)=>({...(content||{}),classPosition:p.term[term]?.get(r.student_id)||"",
   ...(withAnnual?{annualPosition:p.annual[term]?.get(r.student_id)||""}:{})});
  return {...r,content:put(r.content,t,true),
   ...(Array.isArray(r.year_terms)?{year_terms:r.year_terms.map(y=>({...y,content:put(y.content,Number(y.term_number),false)}))}:{})};
 });
}
