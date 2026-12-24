import {reportBand} from "../../../../../lib/school-levels.mjs";
import {schoolVerifiedContext} from "../../../../../lib/school-admin.mjs";
import {ApiError,checked,jsonError,validateUuid} from "../../../../../lib/platform-server.js";
import {cleanContent,missingForSubmit} from "../../../../../lib/report-templates.mjs";
import {summarizeMarks} from "../../../../../lib/report-mark-sources.mjs";
import {studentPhotoUrls} from "../../../../../lib/student-photo-urls.mjs";
import {studentQrCodes} from "../../../../../lib/student-qr-codes.mjs";
import {attachYearTerms,reportHeaderDetails,YEAR_TEMPLATES,loadReportSettings,attachPositions} from "../../../../../lib/report-year-terms.mjs";
import {cleanDesign,designProblems} from "../../../../../lib/report-design.mjs";
import {cleanClassTemplate,compactTemplate,resolveTemplate,classDesign,syncModules} from "../../../../../lib/report-class-template.mjs";
import {getStaffSignature,signTermReport,clearSignature,withSignatures} from "../../../../../lib/signatures.mjs";
import {sendMail,mailReady} from "../../../../../lib/school-mail.mjs";
import {familyEmails,validReportEmail,reportEmail} from "../../../../../lib/report-email.mjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"no-store"};
const PERMS=["reports.review","reports.approve","reports.publish","reports.conduct"];

// Term reports for every level: teachers draft for the classes they teach (the owner for every class); the people the owner
// chooses review, approve and publish. Every rule is enforced again inside the database functions.
async function context(request,code){
 const base=await schoolVerifiedContext(request,code);
 const {db,school,user}=base;
 const rows=await checked(db.from("school_memberships").select("role").eq("school_id",school.id)
  .eq("auth_user_id",user.id).eq("active",true).in("role",["school_owner","school_admin","teacher","staff"]));
 const roles=rows.map(r=>r.role);
 if(!roles.length)throw new ApiError(403,"Term reports are for school staff.");
 const owner=roles.includes("school_owner");
 const granted=owner?PERMS:((await checked(db.from("school_report_roles").select("permissions").eq("school_id",school.id)
  .eq("auth_user_id",user.id).maybeSingle()))?.permissions||[]);
 const assignments=await checked(db.from("school_teacher_assignments").select("class_id").eq("school_id",school.id)
  .eq("teacher_id",user.id).eq("active",true).limit(500));
 // The school owner can write reports for every class, without a teacher assignment (the database
 // function school_report_teacher_ok allows the owner too).
 const ownerClasses=owner?(await checked(db.from("school_classes").select("id").eq("school_id",school.id).eq("status","active").limit(500))).map(c=>c.id):[];
 const teachClasses=[...new Set([...assignments.map(a=>a.class_id),...ownerClasses])];
 if(!teachClasses.length&&!granted.length)throw new ApiError(403,"You do not teach a class and have not been given report permissions.");
 return {...base,owner,perms:granted,teachClasses};
}
const nameOf=s=>s?(s.first_name+" "+s.last_name):"";
const hasSignature=async(db,school,user)=>!!(await getStaffSignature(db,school.id,user.id));
const sign=(db,school,report,as,user)=>signTermReport(db,school,report,as,user);

export async function GET(request,{params}){
 try{
  const {code}=await params;
  const ctx=await context(request,code);
  const {db,school,owner,perms,teachClasses,user}=ctx;
  const url=new URL(request.url);
  const year=await checked(db.from("school_academic_years").select("id,name").eq("school_id",school.id).eq("status","current").maybeSingle());
  const allClasses=await checked(db.from("school_classes").select("id,name,level,section,level_band,academic_year_id").eq("school_id",school.id)
   .eq("status","active").limit(500));
  const classes=allClasses.filter(c=>c.academic_year_id===year?.id&&(teachClasses.includes(c.id)));
  // Read school-specific branding from the tenant record, not a shared default logo.
  // Only published school branding is used in printable institutional reports.
  const site=await checked(db.from("platform_school_sites")
   .select("logo_url,primary_color,is_published,tagline,contact_email,contact_phone").eq("school_id",school.id).maybeSingle());
  const publishedBrand=site?.is_published===true?site:null;
  const {design,templates}=await loadReportSettings(db,school.id);
  const canDesign=owner||perms.includes("reports.approve");
  const out={me:{owner,perms,teacher:teachClasses.length>0,hasSignature:await hasSignature(db,school,user),canDesign},year,design,
   school:{name:school.name,code:school.school_code,logoUrl:publishedBrand?.logo_url||null,
    primaryColor:publishedBrand?.primary_color||"#1E3A8A",tagline:publishedBrand?.tagline||"",
    ...(await reportHeaderDetails(db,school.id,publishedBrand))},
   classes:classes.map(c=>({id:c.id,name:c.name+(c.section?" "+c.section:""),level:reportBand(c)}))};
  const term=Number(url.searchParams.get("term")||1);
  const classId=url.searchParams.get("classId");
  if(classId&&year){
   const cid=validateUuid(classId,"class");
   if(!teachClasses.includes(cid))throw new ApiError(403,"You can only draft reports for classes you teach.");
   const cls=allClasses.find(c=>c.id===cid);
   const [enr,subjects,reports]=await Promise.all([
    checked(db.from("school_student_enrollments").select("student_id").eq("school_id",school.id).eq("class_id",cid)
     .eq("academic_year_id",year.id).eq("status","active").limit(200)),
    checked(db.from("school_class_subjects").select("subject_id").eq("school_id",school.id).eq("class_id",cid).limit(50)),
    checked(db.from("school_term_reports").select("id,student_id,academic_year_id,term_number,status,content,teacher_comment,reviewer_comment,headteacher_comment,return_reason,template,published_at")
     .eq("school_id",school.id).eq("class_id",cid).eq("academic_year_id",year.id).eq("term_number",term).limit(200))
   ]);
   const ids=enr.map(e=>e.student_id);
   const students=ids.length?await checked(db.from("school_students").select("id,first_name,last_name,student_code").eq("school_id",school.id).in("id",ids)):[];
   const subjectRows=subjects.length?await checked(db.from("school_subjects").select("id,name,code").eq("school_id",school.id).in("id",subjects.map(s=>s.subject_id))):[];
   const byStudent=new Map((await withSignatures(db,reports)).map(r=>[r.student_id,r]));
   const earlier=YEAR_TEMPLATES.includes(reportBand(cls))?await attachYearTerms(db,school.id,ids.map(id=>({template:reportBand(cls),student_id:id,academic_year_id:year.id,term_number:term}))):[];
   const earlierBy=new Map(earlier.map(e=>[e.student_id,e.year_terms||[]]));
   // Positions from the marks of the whole class, written into each learner's report and earlier terms.
   const placed=await attachPositions(db,school.id,ids.map(id=>{const r=byStudent.get(id);return {class_id:cid,academic_year_id:year.id,student_id:id,term_number:term,content:r?.content||{},year_terms:earlierBy.get(id)||[]};}),design);
   const placedBy=new Map(placed.map(p=>[p.student_id,p]));
   const [photos,qrs]=await Promise.all([studentPhotoUrls(db,school.id,students.map(s=>s.id)),studentQrCodes(db,school.id,students.map(s=>s.id))]);
   // The class's own report template: its modules, Weights and words. Reports still being written
   // follow it, so a subject added to the class after the first save also reaches every draft.
   const tvet=reportBand(cls)==="tvet";
   const classD=tvet?classDesign(design,templates[cid]):design;
   const catalog=tvet?await checked(db.from("school_subjects").select("name,code").eq("school_id",school.id).limit(1000)):[];
   const template=tvet?resolveTemplate(templates[cid],subjectRows.map(s=>({name:s.name,code:s.code||""})),catalog):null;
   const view=(report,placedContent)=>{const content=placedContent||report.content;
    return {...report,content:tvet&&["draft","returned"].includes(report.status)?syncModules(content,template,classD).content:content};};
   out.classView={id:cid,level:reportBand(cls),term,subjects:subjectRows.map(s=>s.name).sort(),design:classD,
    ...(tvet?{template,catalog:catalog.map(s=>({name:s.name,code:s.code||""})).sort((a,b)=>a.code.localeCompare(b.code)),templateSaved:!!templates[cid]}:{}),
    // TVET modules keep their RTB code so the report can group them (CCM, GEN, specific).
    modules:template?template.modules:subjectRows.map(s=>({name:s.name,code:s.code||""})).sort((a,b)=>(a.code||a.name).localeCompare(b.code||b.name)),
    students:students.sort((a,b)=>nameOf(a).localeCompare(nameOf(b))).map(s=>({id:s.id,name:nameOf(s),code:s.student_code,photo:photos.get(s.id)||null,qr:qrs.get(s.id)||null,yearTerms:placedBy.get(s.id)?.year_terms||earlierBy.get(s.id)||[],
     positions:{classPosition:placedBy.get(s.id)?.content?.classPosition||"",annualPosition:placedBy.get(s.id)?.content?.annualPosition||""},
     report:byStudent.has(s.id)?view(byStudent.get(s.id),placedBy.get(s.id)?.content):null}))};
  }
  if(perms.length&&year){
   const queue=await checked(db.from("school_term_reports").select("id,student_id,class_id,academic_year_id,term_number,template,status,content,teacher_comment,reviewer_comment,headteacher_comment,return_reason,drafted_by,updated_at,published_at")
    .eq("school_id",school.id).eq("academic_year_id",year.id).in("status",["submitted","reviewed","approved","published","returned"])
    .order("updated_at",{ascending:false}).limit(500));
   const sids=[...new Set(queue.map(q=>q.student_id))];
   const students=sids.length?await checked(db.from("school_students").select("id,first_name,last_name,student_code").eq("school_id",school.id).in("id",sids)):[];
   const sm=new Map(students.map(s=>[s.id,nameOf(s)])),studentCodes=new Map(students.map(s=>[s.id,s.student_code])),cm=new Map(allClasses.map(c=>[c.id,c.name+(c.section?" "+c.section:"")]));
   const [photos,qrs]=await Promise.all([studentPhotoUrls(db,school.id,sids),studentQrCodes(db,school.id,sids)]);
   out.queue=(await attachPositions(db,school.id,await attachYearTerms(db,school.id,await withSignatures(db,queue)),design)).map(q=>({...q,student:sm.get(q.student_id)||"",studentCode:studentCodes.get(q.student_id)||"",className:cm.get(q.class_id)||"",photo:photos.get(q.student_id)||null,qr:qrs.get(q.student_id)||null,yearTerms:q.year_terms||[],design:classDesign(design,templates[q.class_id])}));
   // Published reports: the parents' and students' email addresses, so they can be emailed the report.
   if(owner||perms.includes("reports.publish")){
    out.mailReady=mailReady();
    const pub=[...new Set(out.queue.filter(q=>q.status==="published").map(q=>q.student_id))];
    const pe=await familyEmails(db,school.id,pub).catch(()=>new Map());
    out.queue=out.queue.map(q=>q.status==="published"?{...q,familyEmails:(pe.get(q.student_id)||[]).map(x=>x.email)}:q);
   }
  }
  // Conduct marks (discipline office): every class of the year, one class at a time.
  if(perms.includes("reports.conduct")&&year){
   out.me.conduct=true;
   out.conductClasses=allClasses.filter(c=>c.academic_year_id===year.id).map(c=>({id:c.id,name:c.name+(c.section?" "+c.section:""),level:reportBand(c)}))
    .sort((a,b)=>a.name.localeCompare(b.name));
   const cq=url.searchParams.get("conductClass");
   if(cq){
    const cid=validateUuid(cq,"class"),cls=allClasses.find(c=>c.id===cid&&c.academic_year_id===year.id);
    if(!cls)throw new ApiError(404,"Class not found");
    const [enr,reps]=await Promise.all([
     checked(db.from("school_student_enrollments").select("student_id").eq("school_id",school.id).eq("class_id",cid).eq("academic_year_id",year.id).eq("status","active").limit(300)),
     checked(db.from("school_term_reports").select("student_id,status,content").eq("school_id",school.id).eq("academic_year_id",year.id).eq("term_number",term).limit(1000))]);
    const ids=enr.map(e=>e.student_id),rb=new Map(reps.map(r=>[r.student_id,r]));
    const st=ids.length?await checked(db.from("school_students").select("id,first_name,last_name,student_code").eq("school_id",school.id).in("id",ids)):[];
    const cd=reportBand(cls)==="tvet"?classDesign(design,templates[cid]):design;
    out.conductView={id:cid,term,level:reportBand(cls),conductMax:Number(cd.conductMax)||40,
     students:st.sort((a,b)=>nameOf(a).localeCompare(nameOf(b))).map(s=>{const r=rb.get(s.id),c=r?.content||{};
      return {id:s.id,name:nameOf(s),code:s.student_code,status:r?.status||"none",marks:c.conductMarks??"",comment:c.conduct||""};})};
   }
  }
  // Modules of the school with their code, so the report design can set each module's Max.
  if(canDesign){
   const subs=await checked(db.from("school_subjects").select("name,code").eq("school_id",school.id).not("code","is",null).limit(400));
   out.designModules=subs.filter(s=>String(s.code||"").trim()).map(s=>({name:s.name,code:String(s.code).trim().toUpperCase()})).sort((a,b)=>a.code.localeCompare(b.code));
  }
  if(owner){
   const members=await checked(db.from("school_memberships").select("auth_user_id,role").eq("school_id",school.id).eq("active",true)
    .in("role",["school_admin","teacher","staff"]).limit(300));
   const roleRows=await checked(db.from("school_report_roles").select("auth_user_id,permissions").eq("school_id",school.id).limit(300));
   const pm=new Map(roleRows.map(r=>[r.auth_user_id,r.permissions]));
   const uniq=[...new Map(members.map(m=>[m.auth_user_id,m])).values()];
   out.members=await Promise.all(uniq.map(async m=>{
    const {data}=await db.auth.admin.getUserById(m.auth_user_id);
    const meta=data?.user?.user_metadata||{};
    return {id:m.auth_user_id,role:m.role,email:data?.user?.email||"",name:meta.display_name||meta.full_name||"",permissions:pm.get(m.auth_user_id)||[]};
   }));
   out.members.sort((a,b)=>(a.role+a.email).localeCompare(b.role+b.email));
  }
  return Response.json(out,{headers});
 }catch(e){return jsonError(e);}
}

export async function POST(request,{params}){
 try{
  const {code}=await params;
  const ctx=await context(request,code);
  const {db,school,user}=ctx;
  const body=await request.json().catch(()=>({}));
  let result;
  // Marks the school already holds for one learner: graded homework and quizzes, and the
  // assessment marks book (unit tests, projects and group work, end-of-term exams).
  if(body.action==="marks"){
   const classId=validateUuid(body.classId,"class"),studentId=validateUuid(body.studentId,"student");
   const term=Number(body.term);
   if(![1,2,3].includes(term))throw new ApiError(400,"Choose term 1, 2 or 3");
   if(!ctx.teachClasses.includes(classId))throw new ApiError(403,"You can only draft reports for classes you teach.");
   const year=await checked(db.from("school_academic_years").select("id").eq("school_id",school.id).eq("status","current").maybeSingle());
   if(!year)throw new ApiError(400,"Set the current academic year first");
   const enrolled=await checked(db.from("school_student_enrollments").select("student_id").eq("school_id",school.id).eq("class_id",classId)
    .eq("academic_year_id",year.id).eq("student_id",studentId).eq("status","active").maybeSingle());
   if(!enrolled)throw new ApiError(404,"This student is not in the class");
   const [links,termRow,credits]=await Promise.all([
    checked(db.from("school_class_subjects").select("subject_id").eq("school_id",school.id).eq("class_id",classId).limit(60)),
    checked(db.from("school_assessment_terms").select("id,begins_on,ends_on").eq("school_id",school.id).eq("academic_year_id",year.id).eq("term_number",term).maybeSingle()),
    checked(db.from("school_curriculum_class_subjects").select("subject_id,module_credits").eq("school_id",school.id).eq("class_id",classId).limit(60))]);
   const sids=links.map(l=>l.subject_id);
   const subjectRows=sids.length?await checked(db.from("school_subjects").select("id,name,code").eq("school_id",school.id).in("id",sids)):[];
   const creditBy=new Map(credits.map(c=>[c.subject_id,Number(c.module_credits)||null]));
   let hq=db.from("school_homework").select("id,subject_id").eq("school_id",school.id).eq("class_id",classId).in("status",["published","closed"]);
   if(termRow)hq=hq.gte("due_at",termRow.begins_on).lte("due_at",termRow.ends_on+"T23:59:59Z");
   const hw=await checked(hq.limit(1000));
   const subjectOf=new Map(hw.map(h=>[h.id,h.subject_id]));
   const subs=hw.length?await checked(db.from("school_homework_submissions").select("homework_id,score,max_score").eq("school_id",school.id)
    .eq("student_id",studentId).in("homework_id",hw.map(h=>h.id)).not("score","is",null).limit(1000)):[];
   const marks=termRow?await checked(db.from("school_assessment_marks").select("subject_id,category,score,maximum_marks").eq("school_id",school.id)
    .eq("term_id",termRow.id).eq("student_id",studentId).eq("class_id",classId).limit(1000)):[];
   result={subjects:subjectRows.map(s=>({id:s.id,name:s.name,code:s.code||"",credits:creditBy.get(s.id)||null})),
    summary:summarizeMarks({homework:subs.map(x=>({subject_id:subjectOf.get(x.homework_id),score:x.score,max_score:x.max_score})),marks}),
    window:termRow?{from:termRow.begins_on,to:termRow.ends_on}:null,homework:subs.length,assessments:marks.length};
   return Response.json({ok:true,result},{headers});
  }
  // The school's report design: every label, Max, pass line and the conduct maximum.
  // Only the owner and people allowed to approve reports may change it.
  if(body.action==="design.save"){
   if(!(ctx.owner||ctx.perms.includes("reports.approve")))throw new ApiError(403,"Only the school owner or a report approver can change the report design.");
   const problems=designProblems(body.design);
   if(problems.length)throw new ApiError(400,problems.slice(0,4).join(" "));
   const clean=cleanDesign(body.design);
   // Class templates live in the same row and are never touched by the school-wide design.
   const {templates}=await loadReportSettings(db,school.id);
   await checked(db.from("school_report_settings").upsert({school_id:school.id,design:{...clean,classTemplates:templates},updated_by:user.id,updated_at:new Date().toISOString()},{onConflict:"school_id"}));
   let updated=0;
   // Optionally give draft reports (not yet submitted) of this year the new Max for each module.
   if(body.applyToDrafts===true){
    const year=await checked(db.from("school_academic_years").select("id").eq("school_id",school.id).eq("status","current").maybeSingle());
    if(year){
     const drafts=await checked(db.from("school_term_reports").select("id,class_id,content").eq("school_id",school.id)
      .eq("academic_year_id",year.id).eq("template","tvet").in("status",["draft","returned"]).limit(2000));
     for(const d of drafts){
      // A class's own template goes before the school-wide Weight.
      const own=classDesign(clean,templates[d.class_id]);
      const mods=(d.content?.modules||[]).map(m=>{const k=String(m.code||"").trim().toUpperCase().replace(/[^A-Z0-9]/g,"");const want=(k&&own.moduleMax[k])||null;return want&&Number(m.max)!==want?{...m,max:want}:m;});
      if(JSON.stringify(mods)===JSON.stringify(d.content?.modules||[]))continue;
      let content;try{content=cleanContent("tvet",{...d.content,modules:mods},undefined,own);}catch(e){continue;}
      // Only the Max changes: status, teacher and comment stay as they are; submitted reports are never touched.
      const done=await checked(db.from("school_term_reports").update({content,updated_at:new Date().toISOString()}).eq("school_id",school.id).eq("id",d.id).in("status",["draft","returned"]).select("id"));
      updated+=done.length;
     }
    }
   }
   return Response.json({ok:true,result:{design:clean,updated}},{headers});
  }
  const {design:schoolDesign,templates}=await loadReportSettings(db,school.id);
  // One class's report template: teachers of the class set it once, every learner's report follows.
  if(body.action==="template.save"){
   const classId=validateUuid(body.classId,"class");
   if(!ctx.teachClasses.includes(classId)&&!(ctx.owner||ctx.perms.includes("reports.approve")))throw new ApiError(403,"You can only change the report template of classes you teach.");
   const cls=await checked(db.from("school_classes").select("id,name,level,level_band,academic_year_id").eq("school_id",school.id).eq("id",classId).maybeSingle());
   if(reportBand(cls)!=="tvet")throw new ApiError(400,"Report templates are for TSS classes.");
   const problems=[],clean=cleanClassTemplate(body.template,problems);
   if(problems.length)throw new ApiError(400,problems.slice(0,4).join(" "));
   if(!clean.modules.length)throw new ApiError(400,"Keep at least one module on the report.");
   const [links,catalog,row]=await Promise.all([
    checked(db.from("school_class_subjects").select("subject_id").eq("school_id",school.id).eq("class_id",classId).limit(60)),
    checked(db.from("school_subjects").select("id,name,code").eq("school_id",school.id).limit(1000)),
    checked(db.from("school_report_settings").select("design").eq("school_id",school.id).maybeSingle())]);
   const linked=catalog.filter(s=>links.some(l=>l.subject_id===s.id)),codes=new Set(linked.map(s=>String(s.code||"").toUpperCase()));
   // Modules that are not subjects of the class are remembered as added by hand.
   clean.modules=clean.modules.map(({added,...m})=>m.code&&codes.has(m.code)?m:{...m,added:true});
   const saved=compactTemplate(clean,catalog);
   const next={...(row?.design||{}),classTemplates:{...(row?.design?.classTemplates||{}),[classId]:saved}};
   if(JSON.stringify(next).length>38000)throw new ApiError(400,"The school's report templates are too large. Take unused modules off some classes first.");
   await checked(db.from("school_report_settings").upsert({school_id:school.id,design:next,updated_by:user.id,updated_at:new Date().toISOString()},{onConflict:"school_id"}));
   // Reports still being written follow the new template now. Submitted, approved and published ones never change.
   const template=resolveTemplate(saved,linked,catalog),classD=classDesign(schoolDesign,saved);
   const drafts=await checked(db.from("school_term_reports").select("id,content,updated_at").eq("school_id",school.id).eq("class_id",classId)
    .eq("academic_year_id",cls.academic_year_id).eq("template","tvet").in("status",["draft","returned"]).limit(1000));
   let updated=0,skipped=0;const keptWeight=new Set();
   for(const d of drafts){
    const s=syncModules(d.content,template,classD,{applyWeights:true});s.keptWeight.forEach(k=>keptWeight.add(k));
    let content;try{content=cleanContent("tvet",s.content,undefined,classD);}catch(e){skipped++;continue;}
    if(JSON.stringify(content)===JSON.stringify(d.content))continue;
    // Only when nobody saved the report in the meantime, so no teacher's new marks are overwritten.
    const done=await checked(db.from("school_term_reports").update({content,updated_at:new Date().toISOString()}).eq("school_id",school.id).eq("id",d.id)
     .eq("updated_at",d.updated_at).in("status",["draft","returned"]).select("id"));
    if(done.length)updated++;else skipped++;
   }
   await checked(db.from("school_report_audit").insert({school_id:school.id,actor_id:user.id,event:"report_template.saved",resource_id:classId,metadata:{modules:clean.modules.length,hidden:clean.hidden.length,updated}}));
   return Response.json({ok:true,result:{updated,skipped,keptWeight:[...keptWeight]}},{headers});
  }
  // Conduct marks from the discipline office: only the conduct of each learner changes.
  if(body.action==="conduct"){
   if(!ctx.perms.includes("reports.conduct"))throw new ApiError(403,"Only the person in charge of discipline can enter conduct marks.");
   const classId=validateUuid(body.classId,"class"),term=Number(body.term);
   if(![1,2,3].includes(term))throw new ApiError(400,"Choose term 1, 2 or 3");
   const cls=await checked(db.from("school_classes").select("name,level,level_band").eq("school_id",school.id).eq("id",classId).maybeSingle());
   if(!cls)throw new ApiError(404,"Class not found");
   const max=Number((reportBand(cls)==="tvet"?classDesign(schoolDesign,templates[classId]):schoolDesign).conductMax)||40;
   const items=Array.isArray(body.items)?body.items.slice(0,300):[];
   const results=[];
   for(const it of items){
    try{
     const raw=it.marks===""||it.marks==null?null:Number(it.marks);
     if(raw!=null&&!(Number.isFinite(raw)&&raw>=0&&raw<=max))throw new Error("Conduct must be between 0 and "+max);
     const comment=typeof it.comment==="string"?it.comment.trim().slice(0,300):"";
     await checked(db.rpc("school_term_report_set_conduct",{p_school:school.id,p_class:classId,p_student:validateUuid(it.studentId,"student"),
      p_term:term,p_marks:raw,p_comment:comment,p_actor:user.id}));
     results.push({studentId:it.studentId,ok:true});
    }catch(e){results.push({studentId:it.studentId,ok:false,error:e?.message||"Could not save"});}
   }
   return Response.json({ok:true,result:{results,saved:results.filter(r=>r.ok).length,failed:results.filter(r=>!r.ok).length}},{headers});
  }
  // Saves one learner's report; with submit the teacher signs and sends it for review.
  const saveOne=async(item,submit)=>{
   let result;
   const classId=validateUuid(item.classId,"class"),studentId=validateUuid(item.studentId,"student");
   const term=Number(item.term);
   if(![1,2,3].includes(term))throw new ApiError(400,"Choose term 1, 2 or 3");
   const cls=await checked(db.from("school_classes").select("name,level,level_band").eq("school_id",school.id).eq("id",classId).maybeSingle());
   if(!reportBand(cls))throw new ApiError(400,"Set this class's education level before drafting reports");
   const design=reportBand(cls)==="tvet"?classDesign(schoolDesign,templates[classId]):schoolDesign;
   let content;
   try{content=cleanContent(reportBand(cls),item.content,undefined,design);}catch(e){throw new ApiError(400,e.message);}
   // Conduct entered by the discipline office stays as they entered it.
   const prev=await checked(db.from("school_term_reports").select("content").eq("school_id",school.id).eq("student_id",studentId)
    .eq("class_id",classId).eq("term_number",term).maybeSingle());
   if(prev?.content?.conductBy){content={...content,conduct:prev.content.conduct||"",conductBy:prev.content.conductBy};
    if(prev.content.conductMarks!=null&&prev.content.conductMarks!=="")content.conductMarks=prev.content.conductMarks;else delete content.conductMarks;}
   const comment=typeof item.teacherComment==="string"?item.teacherComment.trim().slice(0,1500):"";
   if(submit){
    const missing=missingForSubmit(reportBand(cls),content,design);
    if(missing.length)throw new ApiError(400,"Complete before submitting: "+missing.slice(0,6).join(", "));
    if(comment.length<5)throw new ApiError(400,"Write the teacher comment before submitting");
   }
   if(submit&&!(await hasSignature(db,school,user)))throw new ApiError(400,"Add your e-signature before submitting. Open My e-signature at the top of this page.");
   result=await checked(db.rpc("school_term_report_save",{p_school:school.id,p_class:classId,p_student:studentId,
    p_term:term,p_content:content,p_teacher_comment:comment,p_actor:user.id}));
   // Saving rewrites the content without signatures, so the teacher always signs the final version.
   if(submit){
    result=await checked(db.rpc("school_term_report_advance",{p_school:school.id,p_report:result.id,
     p_action:"submit",p_comment:"",p_actor:user.id}));
    await sign(db,school,result.id,"teacher",user);
   }
   return result;
  };
  if(body.action==="save"){
   result=await saveOne(body,body.submit===true);
  }else if(body.action==="saveMany"){
   // Report Studio: a whole class at once. Each learner is saved on its own, so one bad row
   // never blocks the others; the page shows which rows need fixing.
   const items=Array.isArray(body.items)?body.items.slice(0,80):[];
   if(!items.length)throw new ApiError(400,"Choose at least one student");
   const submit=body.submit===true;
   if(submit&&!(await hasSignature(db,school,user)))throw new ApiError(400,"Add your e-signature before submitting. Open My e-signature at the top of this page.");
   const results=[];
   for(const it of items){
    try{const r=await saveOne({classId:body.classId,term:body.term,studentId:it.studentId,content:it.content,teacherComment:it.teacherComment},submit);
     results.push({studentId:it.studentId,ok:true,id:r?.id||null,status:r?.status||null});}
    catch(e){results.push({studentId:it.studentId,ok:false,error:e?.message||"Could not save"});}
   }
   result={results,saved:results.filter(r=>r.ok).length,failed:results.filter(r=>!r.ok).length};
  }else if(body.action==="advance"){
   const action=["review","approve","publish","return","withdraw"].includes(body.step)?body.step:null;
   if(!action)throw new ApiError(400,"Unknown report step");
   const reportId=validateUuid(body.reportId,"report");
   // Approving applies the approver's e-signature as the headteacher signature.
   if(action==="approve"){
    if(!(await hasSignature(db,school,user)))throw new ApiError(400,"Add your e-signature before approving. Open My e-signature at the top of this page.");
    await sign(db,school,reportId,"headteacher",user);
   }
   result=await checked(db.rpc("school_term_report_advance",{p_school:school.id,p_report:reportId,
    p_action:action,p_comment:typeof body.comment==="string"?body.comment.slice(0,1500):"",p_actor:user.id}));
   if(action==="return"||action==="withdraw")
    await clearSignature(db,school,reportId,"headteacher");
  }else if(body.action==="email"){
   // Email published report cards to the parents and students, or one report to an address the school types (marks, summary and a link to the full report).
   if(!ctx.owner&&!ctx.perms.includes("reports.publish"))throw new ApiError(403,"Only people who can publish reports can email them.");
   const ids=[...new Set(Array.isArray(body.reportIds)?body.reportIds:[])].slice(0,100).map(id=>validateUuid(id,"report"));
   if(!ids.length)throw new ApiError(400,"Choose the reports to email");
   const typed=body.to?validReportEmail(body.to):"";
   if(body.to&&!typed)throw new ApiError(400,"Check the email address");
   if(typed&&ids.length!==1)throw new ApiError(400,"Send one report at a time to a typed address");
   if(!mailReady())throw new ApiError(503,"Email is not switched on for the school yet. Use \"Open in my email app\" on each report instead.");
   const hourAgo=new Date(Date.now()-3600e3).toISOString();
   const {count}=await db.from("school_report_audit").select("id",{count:"exact",head:true}).eq("school_id",school.id).eq("event","term_report.emailed").gte("created_at",hourAgo);
   if((count||0)+ids.length>200)throw new ApiError(429,"At most 200 report emails an hour. Try the rest later.");
   const reps=await checked(db.from("school_term_reports").select("id,student_id,class_id,academic_year_id,term_number,template,status,content,teacher_comment,headteacher_comment")
    .eq("school_id",school.id).in("id",ids));
   const pub=reps.filter(r=>r.status==="published");
   const sids=[...new Set(pub.map(r=>r.student_id))];
   const [studs,cls,yrs,emails]=await Promise.all([
    sids.length?checked(db.from("school_students").select("id,first_name,last_name").eq("school_id",school.id).in("id",sids)):[],
    checked(db.from("school_classes").select("id,name,section").eq("school_id",school.id).in("id",[...new Set(pub.map(r=>r.class_id))])),
    checked(db.from("school_academic_years").select("id,name").eq("school_id",school.id).in("id",[...new Set(pub.map(r=>r.academic_year_id))])),
    typed?new Map(sids.map(id=>[id,[{email:typed,name:"",other:true}]])):familyEmails(db,school.id,sids)]);
   const sn=new Map(studs.map(s=>[s.id,nameOf(s)])),cn=new Map(cls.map(c=>[c.id,c.name+(c.section?" "+c.section:"")])),yn=new Map(yrs.map(y=>[y.id,y.name]));
   const url=(process.env.NEXT_PUBLIC_SITE_URL||new URL(request.url).origin).replace(/\/$/,"")+"/s/"+school.school_code+"/report-card";
   let sent=0;const noEmail=[],failed=[],audit=[];
   for(const r of pub){
    const student=sn.get(r.student_id)||"Student",to=emails.get(r.student_id)||[];
    if(!to.length){noEmail.push(student);continue;}
    let ok=0;
    for(const p of to){
     try{await sendMail({to:p.email,fromName:school.name,...reportEmail({school:school.name,student,className:cn.get(r.class_id)||"",term:r.term_number,yearName:yn.get(r.academic_year_id)||"",
      template:r.template,content:r.content||{},teacherComment:r.teacher_comment||"",headComment:r.headteacher_comment||"",url,parentName:p.name,to:p.other?"other":p.student?"student":"parent"})});ok++;sent++;}
     catch(e){failed.push(student+" ("+p.email+"): "+e.message);}
    }
    if(ok)audit.push({school_id:school.id,actor_id:user.id,event:"term_report.emailed",resource_id:r.id,metadata:{to:ok}});
   }
   if(audit.length)await checked(db.from("school_report_audit").insert(audit));
   result={sent,reports:audit.length,notPublished:ids.length-pub.length,noEmail,failed};
  }else if(body.action==="sign"){
   const as=body.as==="headteacher"?"headteacher":"teacher";
   result=await sign(db,school,validateUuid(body.reportId,"report"),as,user);
  }else if(body.action==="roles"){
   const perms=Array.isArray(body.permissions)?[...new Set(body.permissions)].filter(p=>PERMS.includes(p)):[];
   result=await checked(db.rpc("school_set_report_roles",{p_school:school.id,p_target:validateUuid(body.userId,"member"),
    p_permissions:perms,p_actor:user.id}));
  }else throw new ApiError(400,"Unsupported report action");
  return Response.json({ok:true,result},{headers});
 }catch(e){return jsonError(e);}
}
