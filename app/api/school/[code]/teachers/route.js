import {classroomContext,requiredSchoolId} from "../../../../../lib/school-classroom.mjs";
import {syncTeacherCovers} from "../../../../../lib/school-admin.mjs";
import {ApiError,checked,jsonError} from "../../../../../lib/platform-server.js";
import {createViewAsPass,viewableTeacher} from "../../../../../lib/view-as.mjs";
import {schoolWorkspacePath} from "../../../../../lib/school-roles.mjs";
import {AWAY_REASONS,REMOVE_REASONS,kigaliToday,addDays,checkCoverDates,isIsoDate} from "../../../../../lib/teacher-cover.mjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const noStore={"Cache-Control":"no-store"};
const COLS="teacher_id,class_id,subject_id,active,kind,starts_on,ends_on,covering_for,cover_reason,ended_at,paused_until,absence_id,assigned_at";
const note=(v,max=500)=>{if(v==null||v==="")return null;if(typeof v!=="string"||v.length>max)throw new ApiError(400,"The note is too long");return v.trim()||null;};
const ids=(v,label)=>{if(!Array.isArray(v)||!v.length||v.length>30)throw new ApiError(400,"Choose at least one "+label);return [...new Set(v.map(x=>requiredSchoolId(x,label)))];};

async function people(db,list){
 const out=await Promise.all([...new Set(list.filter(Boolean))].map(async id=>{
  const {data}=await db.auth.admin.getUserById(id);const u=data?.user;const m=u?.user_metadata||{};
  return {id,name:String(m.display_name||m.full_name||"").trim()||u?.email||"Teacher",email:u?.email||"",lastSignIn:u?.last_sign_in_at||null};
 }));
 return out.sort((a,b)=>a.name.localeCompare(b.name));
}
// The current year's active classes and their subjects. Every class/subject a change touches must be in here.
async function catalog(db,school){
 const year=await checked(db.from("school_academic_years").select("id,name").eq("school_id",school.id).eq("status","current").maybeSingle());
 const classes=year?await checked(db.from("school_classes").select("id,name,section,level,class_teacher_id").eq("school_id",school.id)
  .eq("academic_year_id",year.id).eq("status","active").order("name").limit(500)):[];
 const ids=classes.map(c=>c.id);
 const [subjects,maps]=await Promise.all([
  checked(db.from("school_subjects").select("id,code,name").eq("school_id",school.id).order("name").limit(500)),
  ids.length?checked(db.from("school_class_subjects").select("class_id,subject_id").eq("school_id",school.id).in("class_id",ids).limit(5000)):[]
 ]);
 return {year,classes,subjects,maps};
}
function needPair(cat,classId,subjectId){
 if(!cat.classes.some(c=>c.id===classId))throw new ApiError(400,"That class is not an active class this year");
 if(!cat.maps.some(m=>m.class_id===classId&&m.subject_id===subjectId))throw new ApiError(400,"That subject is not taught in this class. Add it to the class first.");
}
async function teacherIds(db,school){
 return new Set((await checked(db.from("school_memberships").select("auth_user_id").eq("school_id",school.id)
  .eq("role","teacher").eq("active",true).limit(1000))).map(m=>m.auth_user_id));
}
async function needTeacher(db,school,id){
 if(!(await teacherIds(db,school)).has(id))throw new ApiError(400,"That person is not an active teacher here. Give them the Teacher position first.");
}
const audit=(db,school,actor,event,id,metadata)=>checked(db.from("school_classroom_audit").insert({school_id:school.id,actor_id:actor,event,resource_id:id||null,metadata:metadata||{}}));

export async function GET(request,{params}){
 try{
  const {code}=await params;
  const ctx=await classroomContext(request,code);
  const {db,school,role,actorId}=ctx;
  const today=kigaliToday();
  const cat=await catalog(db,school);
  const classIds=new Set(cat.classes.map(c=>c.id));
  // Everything still in force: normal classes, covers today or later, classes paused while someone is away.
  let q=db.from("school_teacher_assignments").select(COLS).eq("school_id",school.id)
   .or("active.eq.true,paused_until.not.is.null,and(kind.eq.cover,ended_at.is.null,ends_on.gte."+today+")");
  if(!role.manager)q=q.eq("teacher_id",actorId);
  const rows=(await checked(q.limit(5000))).filter(a=>classIds.has(a.class_id));
  let absQ=db.from("school_teacher_absences").select("id,teacher_id,reason,note,starts_on,ends_on,pause_access,status,created_at")
   .eq("school_id",school.id).eq("status","active").order("starts_on");
  if(!role.manager)absQ=absQ.eq("teacher_id",actorId);
  const absences=await checked(absQ.limit(500));
  let reqQ=db.from("school_teacher_class_requests").select("id,teacher_id,class_id,subject_ids,note,status,decided_at,decision_note,created_at")
   .eq("school_id",school.id).order("created_at",{ascending:false});
  if(!role.manager)reqQ=reqQ.eq("teacher_id",actorId);
  const requests=(await checked(reqQ.limit(200))).filter(r=>r.status==="pending"||Date.parse(r.decided_at||r.created_at)>Date.now()-30*86400000);
  const teacherSet=role.manager?await teacherIds(db,school):new Set([actorId]);
  const teachers=await people(db,[...teacherSet]);
  // Names of people mentioned in rows (who a cover is for), so the page never shows a bare id.
  const known=new Set(teachers.map(t=>t.id));
  const others=await people(db,[...rows.map(r=>r.covering_for),...requests.map(r=>r.teacher_id),...cat.classes.map(c=>c.class_teacher_id)].filter(id=>id&&!known.has(id)));
  // A teacher may ask for any class; they see who already teaches it only as "taken".
  let taken=[];
  if(!role.manager){
   taken=(await checked(db.from("school_teacher_assignments").select("class_id,subject_id").eq("school_id",school.id).eq("active",true).neq("teacher_id",actorId).limit(5000)))
    .map(a=>a.class_id+"#"+a.subject_id);
  }
  // For the owner and principal: what each teacher is doing this year (report cards and homework).
  let activity={};
  if(role.manager&&cat.year&&teacherSet.size){
   const tids=[...teacherSet];
   const [reps,hw]=await Promise.all([
    checked(db.from("school_term_reports").select("drafted_by,status,updated_at").eq("school_id",school.id).eq("academic_year_id",cat.year.id).in("drafted_by",tids).limit(10000)),
    checked(db.from("school_homework").select("teacher_id,status,created_at").eq("school_id",school.id).in("teacher_id",tids).in("class_id",[...classIds].length?[...classIds]:["00000000-0000-0000-0000-000000000000"]).limit(10000))]);
   const since=Date.now()-30*86400000;
   for(const id of tids){
    const r=reps.filter(x=>x.drafted_by===id),h=hw.filter(x=>x.teacher_id===id);
    const by=s=>r.filter(x=>x.status===s).length;
    const last=[...r.map(x=>x.updated_at),...h.map(x=>x.created_at)].filter(Boolean).sort().pop()||null;
    activity[id]={reports:{draft:by("draft")+by("returned"),waiting:by("submitted")+by("reviewed"),approved:by("approved"),published:by("published")},
     homework:{total:h.length,last30:h.filter(x=>Date.parse(x.created_at)>=since).length},lastWork:last};
   }
  }
  return Response.json({
   school:{name:school.name,code:school.school_code},today,activity,
   actor:{id:actorId,manager:role.manager,teacher:role.teacher,owner:role.owner},
   year:cat.year,classes:cat.classes,subjects:cat.subjects,classSubjects:cat.maps,
   teachers,others,assignments:rows,absences,requests,taken,
   reasons:{away:AWAY_REASONS,remove:REMOVE_REASONS}
  },{headers:noStore});
 }catch(e){return jsonError(e);}
}

export async function POST(request,{params}){
 try{
  const {code}=await params;
  const ctx=await classroomContext(request,code);
  const {db,school,role,actorId}=ctx;
  const body=await request.json().catch(()=>({}));
  const action=String(body.action||"");
  const today=kigaliToday();
  const manager=()=>{if(!role.manager)throw new ApiError(403,"Only the owner or a principal allowed to manage classes can do this");};
  const cat=await catalog(db,school);
  const rpc=(fn,args)=>checked(db.rpc(fn,args));
  const row=async(teacherId,classId,subjectId)=>checked(db.from("school_teacher_assignments").select(COLS).eq("school_id",school.id)
   .eq("teacher_id",teacherId).eq("class_id",classId).eq("subject_id",subjectId).maybeSingle());
  // For good. A cover of the same class ends first, so the database turns the row into a normal one.
  const assign=async(teacherId,classId,subjectId)=>{
   const r=await row(teacherId,classId,subjectId);
   if(r?.kind==="cover"&&r.active)await checked(db.from("school_teacher_assignments").update({active:false,ended_at:new Date().toISOString()})
    .eq("school_id",school.id).eq("teacher_id",teacherId).eq("class_id",classId).eq("subject_id",subjectId));
   return rpc("school_assign_teacher",{p_school_id:school.id,p_teacher:teacherId,p_class:classId,p_subject:subjectId,p_actor:actorId});
  };
  let result={};

  // The owner or principal opens a teacher's workspace to see exactly what they see. View only:
  // every change is refused, and the teacher's e-signature and sign-in details stay private.
  if(action==="viewAs"){
   manager();
   const teacherId=requiredSchoolId(body.teacherId,"teacher");
   if(!(await viewableTeacher(db,school.id,teacherId)))throw new ApiError(400,"You can only view the accounts of this school's teachers");
   const {data}=await db.auth.admin.getUserById(teacherId);
   const meta=data?.user?.user_metadata||{};
   const name=String(meta.display_name||meta.full_name||data?.user?.email||"Teacher").slice(0,80);
   const pass=createViewAsPass({ownerId:actorId,userId:teacherId,schoolCode:school.school_code,role:"teacher",name,kind:"school"});
   await audit(db,school,actorId,"teacher.viewed_as",teacherId,{});
   return Response.json({ok:true,result:{...pass,name,role:"teacher",path:schoolWorkspacePath(school.school_code,"teacher"),back:"/s/"+school.school_code+"/teachers"}},{headers:noStore});
  }

  if(action==="assign"){
   manager();
   const teacherId=requiredSchoolId(body.teacherId,"teacher"),classId=requiredSchoolId(body.classId,"class");
   const subjectIds=ids(body.subjectIds,"subject");
   await needTeacher(db,school,teacherId);
   for(const s of subjectIds)needPair(cat,classId,s);
   for(const s of subjectIds)await assign(teacherId,classId,s);
   result={assigned:subjectIds.length};
  }else if(action==="remove"){
   manager();
   const teacherId=requiredSchoolId(body.teacherId,"teacher"),classId=requiredSchoolId(body.classId,"class"),subjectId=requiredSchoolId(body.subjectId,"subject");
   const reason=REMOVE_REASONS.includes(body.reason)?body.reason:null;
   const r=await row(teacherId,classId,subjectId);
   if(!r)throw new ApiError(404,"This class is not on the teacher's list");
   if(r.kind==="cover"){
    await checked(db.from("school_teacher_assignments").update({active:false,ended_at:new Date().toISOString()}).eq("school_id",school.id)
     .eq("teacher_id",teacherId).eq("class_id",classId).eq("subject_id",subjectId));
    await audit(db,school,actorId,"teacher.cover_ended",null,{teacher_id:teacherId,class_id:classId,subject_id:subjectId});
    await syncTeacherCovers(db,school.id,true);
   }else if(!r.active&&r.paused_until){
    await checked(db.from("school_teacher_assignments").update({paused_until:null,absence_id:null}).eq("school_id",school.id)
     .eq("teacher_id",teacherId).eq("class_id",classId).eq("subject_id",subjectId));
    await audit(db,school,actorId,"teacher.assignment_revoked",null,{teacher_id:teacherId,class_id:classId,subject_id:subjectId,reason:reason||"Removed while away"});
   }else{
    if(!reason)throw new ApiError(400,"Choose why this class is being removed");
    await rpc("school_revoke_teacher_assignment",{p_school_id:school.id,p_teacher:teacherId,p_class:classId,p_subject:subjectId,p_reason:reason,p_actor:actorId});
   }
   result={removed:true};
  }else if(action==="give"){
   manager();
   const fromId=requiredSchoolId(body.fromId,"teacher"),toId=requiredSchoolId(body.toId,"teacher"),classId=requiredSchoolId(body.classId,"class");
   if(fromId===toId)throw new ApiError(400,"Choose a different teacher");
   const subjectIds=ids(body.subjectIds,"subject");
   await needTeacher(db,school,toId);
   for(const s of subjectIds)needPair(cat,classId,s);
   let moved=0;
   for(const s of subjectIds){
    const r=await row(fromId,classId,s);
    await assign(toId,classId,s);
    if(r?.active)await rpc("school_revoke_teacher_assignment",{p_school_id:school.id,p_teacher:fromId,p_class:classId,p_subject:s,p_reason:"Given to another teacher",p_actor:actorId});
    else if(r?.paused_until)await checked(db.from("school_teacher_assignments").update({paused_until:null,absence_id:null}).eq("school_id",school.id).eq("teacher_id",fromId).eq("class_id",classId).eq("subject_id",s));
    moved++;
   }
   const cls=cat.classes.find(c=>c.id===classId);
   if(cls?.class_teacher_id===fromId&&body.classTeacherToo===true){
    await checked(db.from("school_classes").update({class_teacher_id:toId}).eq("school_id",school.id).eq("id",classId));
   }
   result={moved};
  }else if(action==="classTeacher"){
   manager();
   const classId=requiredSchoolId(body.classId,"class");
   if(!cat.classes.some(c=>c.id===classId))throw new ApiError(400,"That class is not an active class this year");
   const teacherId=body.teacherId?requiredSchoolId(body.teacherId,"teacher"):null;
   if(teacherId)await needTeacher(db,school,teacherId);
   await checked(db.from("school_classes").update({class_teacher_id:teacherId}).eq("school_id",school.id).eq("id",classId));
   await audit(db,school,actorId,"teacher.class_teacher_set",classId,{teacher_id:teacherId});
   result={classTeacher:teacherId};
  }else if(action==="away"){
   manager();
   const teacherId=requiredSchoolId(body.teacherId,"teacher");
   await needTeacher(db,school,teacherId);
   const reason=AWAY_REASONS.some(([k])=>k===body.reason)?body.reason:null;
   if(!reason)throw new ApiError(400,"Choose why the teacher is away");
   const bad=checkCoverDates(body.startsOn,body.endsOn,today);if(bad)throw new ApiError(400,bad);
   const covers=Array.isArray(body.covers)?body.covers.slice(0,80):[];
   const team=await teacherIds(db,school);
   for(const c of covers){
    c.classId=requiredSchoolId(c.classId,"class");c.subjectId=requiredSchoolId(c.subjectId,"subject");
    if(c.teacherId){c.teacherId=requiredSchoolId(c.teacherId,"teacher");
     if(c.teacherId===teacherId)throw new ApiError(400,"A teacher cannot cover their own class");
     if(!team.has(c.teacherId))throw new ApiError(400,"A cover teacher is not an active teacher here");}
    needPair(cat,c.classId,c.subjectId);
   }
   const open=await checked(db.from("school_teacher_absences").select("id,starts_on,ends_on").eq("school_id",school.id).eq("teacher_id",teacherId).eq("status","active"));
   if(open.some(a=>a.starts_on<=body.endsOn&&a.ends_on>=body.startsOn))throw new ApiError(409,"This teacher is already marked away on some of these dates. Change that absence instead.");
   const abs=await checked(db.from("school_teacher_absences").insert({school_id:school.id,teacher_id:teacherId,reason,note:note(body.note),
    starts_on:body.startsOn,ends_on:body.endsOn,pause_access:body.pauseAccess===true,created_by:actorId}).select("id").single());
   await audit(db,school,actorId,"teacher.absence_started",abs.id,{teacher_id:teacherId,reason,starts_on:body.startsOn,ends_on:body.endsOn});
   let added=0,already=0;
   for(const c of covers.filter(c=>c.teacherId)){
    const r=await rpc("school_put_teacher_cover",{p_school:school.id,p_teacher:c.teacherId,p_class:c.classId,p_subject:c.subjectId,
     p_starts:body.startsOn,p_ends:body.endsOn,p_for:teacherId,p_absence:abs.id,p_reason:reason,p_actor:actorId});
    if(r==="added")added++;else already++;
   }
   await syncTeacherCovers(db,school.id,true);
   result={absenceId:abs.id,added,already,uncovered:covers.filter(c=>!c.teacherId).length};
  }else if(action==="absence.end"||action==="absence.change"){
   manager();
   const absenceId=requiredSchoolId(body.absenceId,"absence");
   let ends=addDays(today,-1);
   if(action==="absence.change"){
    if(!isIsoDate(body.endsOn)||body.endsOn<today)throw new ApiError(400,"Choose a new end date from today on");
    if(body.endsOn>addDays(today,366))throw new ApiError(400,"A cover can last at most one year");
    ends=body.endsOn;
   }
   result={status:await rpc("school_change_teacher_absence",{p_school:school.id,p_absence:absenceId,p_ends:ends,p_actor:actorId})};
  }else if(action==="cover"){
   manager();
   const teacherId=requiredSchoolId(body.teacherId,"teacher"),classId=requiredSchoolId(body.classId,"class"),subjectId=requiredSchoolId(body.subjectId,"subject");
   const forId=body.forId?requiredSchoolId(body.forId,"teacher"):null;
   if(forId===teacherId)throw new ApiError(400,"Choose a different teacher");
   const bad=checkCoverDates(body.startsOn,body.endsOn,today);if(bad)throw new ApiError(400,bad);
   await needTeacher(db,school,teacherId);needPair(cat,classId,subjectId);
   const r=await rpc("school_put_teacher_cover",{p_school:school.id,p_teacher:teacherId,p_class:classId,p_subject:subjectId,
    p_starts:body.startsOn,p_ends:body.endsOn,p_for:forId,p_absence:null,p_reason:"cover",p_actor:actorId});
   if(r==="already")throw new ApiError(409,"That teacher already teaches this class and subject");
   result={cover:true};
  }else if(action==="request.create"){
   if(!role.teacher)throw new ApiError(403,"Only teachers can ask for a class");
   const classId=requiredSchoolId(body.classId,"class");
   const subjectIds=ids(body.subjectIds,"subject");
   for(const s of subjectIds)needPair(cat,classId,s);
   const mine=await checked(db.from("school_teacher_assignments").select("subject_id").eq("school_id",school.id).eq("teacher_id",actorId).eq("class_id",classId).eq("active",true));
   const want=subjectIds.filter(s=>!mine.some(m=>m.subject_id===s));
   if(!want.length)throw new ApiError(400,"You already teach these subjects in this class");
   const pending=await checked(db.from("school_teacher_class_requests").select("id").eq("school_id",school.id).eq("teacher_id",actorId).eq("class_id",classId).eq("status","pending"));
   if(pending.length)throw new ApiError(409,"You already asked for this class. Wait for the answer or cancel that request.");
   const r=await checked(db.from("school_teacher_class_requests").insert({school_id:school.id,teacher_id:actorId,class_id:classId,subject_ids:want,note:note(body.note)}).select("id").single());
   await audit(db,school,actorId,"teacher.class_requested",r.id,{class_id:classId,subject_ids:want});
   result={requestId:r.id};
  }else if(action==="request.cancel"){
   const id=requiredSchoolId(body.requestId,"request");
   const r=await checked(db.from("school_teacher_class_requests").update({status:"cancelled",decided_at:new Date().toISOString()})
    .eq("school_id",school.id).eq("id",id).eq("teacher_id",actorId).eq("status","pending").select("id"));
   if(!r.length)throw new ApiError(404,"This request is no longer waiting");
   result={cancelled:true};
  }else if(action==="request.decide"){
   manager();
   const id=requiredSchoolId(body.requestId,"request");
   const approve=body.decision==="approve";
   if(!approve&&body.decision!=="decline")throw new ApiError(400,"Choose approve or decline");
   const req=await checked(db.from("school_teacher_class_requests").select("*").eq("school_id",school.id).eq("id",id).maybeSingle());
   if(!req||req.status!=="pending")throw new ApiError(404,"This request is no longer waiting");
   if(approve){
    await needTeacher(db,school,req.teacher_id);
    for(const s of req.subject_ids)needPair(cat,req.class_id,s);
    for(const s of req.subject_ids)await assign(req.teacher_id,req.class_id,s);
   }
   const done=await checked(db.from("school_teacher_class_requests").update({status:approve?"approved":"declined",decided_by:actorId,
    decided_at:new Date().toISOString(),decision_note:note(body.note)}).eq("school_id",school.id).eq("id",id).eq("status","pending").select("id"));
   if(!done.length)throw new ApiError(409,"Someone else already answered this request");
   await audit(db,school,actorId,approve?"teacher.request_approved":"teacher.request_declined",id,{teacher_id:req.teacher_id,class_id:req.class_id});
   result={status:approve?"approved":"declined"};
  }else throw new ApiError(400,"Unknown action");
  return Response.json({ok:true,...result},{headers:noStore});
 }catch(e){return jsonError(e);}
}
