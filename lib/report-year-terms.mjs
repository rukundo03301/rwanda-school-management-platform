// Earlier term reports of the same learner and academic year, so a TVET or primary report can
// print Terms 1, 2 and 3 side by side. Families only ever receive published terms.
export const YEAR_TEMPLATES=["tvet","primary"];
import {checked} from "./platform-server.js";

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
