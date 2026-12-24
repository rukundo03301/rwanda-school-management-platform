import {attendanceTime} from "../../../../../lib/student-qr.mjs";
import {guardianContext} from "../../../../../lib/school-admissions.mjs";
import {ApiError,checked,jsonError,validateUuid} from "../../../../../lib/platform-server.js";
export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function GET(request,{params}){
 try{
  const {code}=await params;
  const {db,user,school,isLinkedParent}=await guardianContext(request,code);
  const invitations=await checked(db.from("school_guardian_invitations")
    .select("student_id,relationship,expires_at")
    .eq("school_id",school.id)
    .eq("email",user.email.trim().toLowerCase())
    .eq("status","pending").gt("expires_at",new Date().toISOString())
    .limit(50));
  let children=[];
  if(isLinkedParent){
    const links=await checked(db.from("school_guardian_links")
      .select("student_id,relationship,verified_at")
      .eq("school_id",school.id).eq("auth_user_id",user.id)
      .eq("active",true).limit(100));
    if(links.length){
      const ids=links.map(x=>x.student_id);
      const currentYear=await checked(db.from("school_academic_years")
        .select("id").eq("school_id",school.id).eq("status","current").maybeSingle());
      const students=await checked(db.from("school_students")
        .select("id,student_code,first_name,last_name,status")
        .eq("school_id",school.id).in("id",ids).eq("status","active"));
      // No arbitrary "first active" enrollment from a previous year.
      const enrollments=currentYear?await checked(db.from("school_student_enrollments")
        .select("student_id,class_id,academic_year_id,status")
        .eq("school_id",school.id).eq("academic_year_id",currentYear.id)
        .in("student_id",ids).eq("status","active")):[];
      const classIds=[...new Set(enrollments.map(x=>x.class_id))];
      const classes=classIds.length?await checked(db.from("school_classes")
        .select("id,name,section,level,level_band").eq("school_id",school.id).in("id",classIds)):[];
      const classMap=new Map(classes.map(c=>[c.id,c]));
      const linkMap=new Map(links.map(l=>[l.student_id,l]));
      const [hwAll,subAll,attAll,subjAll]=classIds.length?await Promise.all([
        checked(db.from("school_homework").select("id,title,due_at,subject_id,class_id,status").eq("school_id",school.id).in("class_id",classIds).in("status",["published","closed"]).or("release_at.is.null,release_at.lte."+new Date().toISOString()).order("due_at",{ascending:false}).limit(300)),
        checked(db.from("school_homework_submissions").select("homework_id,student_id,submitted_at,is_late,score,max_score,feedback,graded_at,released_at").eq("school_id",school.id).in("student_id",ids).limit(600)),
        checked(db.from("school_attendance_records").select("student_id,attendance_on,status,class_id,recorded_at,scanned_at").eq("school_id",school.id).in("student_id",ids).in("class_id",classIds).order("attendance_on",{ascending:false}).limit(900)),
        checked(db.from("school_subjects").select("id,name").eq("school_id",school.id).limit(200))
      ]):[[],[],[],[]];
      const subjMap=new Map(subjAll.map(x=>[x.id,x.name]));
      children=students.map(stu=>{
        const enrollment=enrollments.find(e=>e.student_id===stu.id);
        const cls=enrollment?classMap.get(enrollment.class_id):null;
        return {
          id:stu.id,studentCode:stu.student_code,
          name:stu.first_name+" "+stu.last_name,
          relationship:linkMap.get(stu.id)?.relationship,
          classId:enrollment?.class_id||null,
          className:cls?cls.name+(cls.section?" — "+cls.section:""):null,
          earlyYears:cls?.level_band==="nursery",
          homework:enrollment?hwAll.filter(h=>h.class_id===enrollment.class_id).slice(0,20).map(h=>{const sub0=subAll.find(x=>x.homework_id===h.id&&x.student_id===stu.id);const sub=sub0&&!sub0.released_at?{...sub0,score:null,max_score:null,feedback:null,graded_at:null}:sub0;return {id:h.id,status:h.status,title:h.title,subject:subjMap.get(h.subject_id)||null,dueAt:h.due_at,submittedAt:sub?.submitted_at||null,isLate:Boolean(sub?.is_late),score:sub?.score??null,maxScore:sub?.max_score??null,feedback:sub?.feedback||null};}):[],
          attendance:(()=>{const rows=enrollment?attAll.filter(x=>x.student_id===stu.id&&x.class_id===enrollment.class_id):[];const count=k=>rows.filter(x=>x.status===k).length;return {recorded:rows.length,present:count("present"),absent:count("absent"),late:count("late"),excused:count("excused"),days:rows.map(x=>({on:x.attendance_on,status:x.status,at:attendanceTime(x),scanned:!!x.scanned_at}))};})()
        };
      });
    }
  }
  // Messages the school office wrote to this family about one of the linked children.
  let schoolMessages=[];
  if(children.length){
   try{
    const rows=await checked(db.from("school_family_notices").select("id,student_id,body,created_at").eq("school_id",school.id)
     .in("student_id",children.map(c=>c.id)).order("created_at",{ascending:false}).limit(30));
    const read=rows.length?new Set((await checked(db.from("school_family_notice_reads").select("notice_id").eq("school_id",school.id)
     .eq("auth_user_id",user.id).in("notice_id",rows.map(r=>r.id)))).map(r=>r.notice_id)):new Set();
    const nameOf=new Map(children.map(c=>[c.id,c.name]));
    schoolMessages=rows.map(r=>({id:r.id,studentId:r.student_id,child:nameOf.get(r.student_id)||"",body:r.body,at:r.created_at,read:read.has(r.id)}));
   }catch{schoolMessages=[];}
  }
  // Never expose names or personal details for pending/unclaimed invitations.
  return Response.json({schoolMessages,
    school:{name:school.name,code:school.school_code},
    invitations:invitations.map(i=>({studentId:i.student_id,relationship:i.relationship,
      expiresAt:i.expires_at})),children
  },{headers:{"Cache-Control":"no-store"}});
 }catch(e){return jsonError(e);}
}
export async function POST(request,{params}){
 try{
  const {code}=await params;
  const {db,user,school}=await guardianContext(request,code);
  const body=await request.json().catch(()=>({}));
  if(body.action==="messages.read"){
    // Mark the school's messages about this parent's own linked children as read.
    const ids=(Array.isArray(body.ids)?body.ids:[]).slice(0,50).map(x=>validateUuid(x,"message"));
    if(!ids.length)return Response.json({ok:true,result:{read:0}},{headers:{"Cache-Control":"no-store"}});
    const links=await checked(db.from("school_guardian_links").select("student_id").eq("school_id",school.id).eq("auth_user_id",user.id).eq("active",true).limit(100));
    const mine=await checked(db.from("school_family_notices").select("id").eq("school_id",school.id).in("id",ids)
     .in("student_id",links.map(l=>l.student_id).concat(["00000000-0000-0000-0000-000000000000"])));
    if(mine.length)await checked(db.from("school_family_notice_reads").upsert(mine.map(m=>({school_id:school.id,notice_id:m.id,auth_user_id:user.id})),{onConflict:"notice_id,auth_user_id",ignoreDuplicates:true}));
    return Response.json({ok:true,result:{read:mine.length}},{headers:{"Cache-Control":"no-store"}});
  }
  if(body.action!=="claim")throw new ApiError(400,"Unsupported family action");
  if(body.accepted!==true)throw new ApiError(400,"Accept your verified school family link");
  const studentId=validateUuid(body.studentId,"invitation");
  const result=await checked(db.rpc("school_claim_guardian_invitation",{
    p_school_id:school.id,p_student_id:studentId,
    p_auth_user_id:user.id,p_verified_email:user.email.toLowerCase().trim()
  }));
  return Response.json({ok:true,result},{headers:{"Cache-Control":"no-store"}});
 }catch(e){return jsonError(e);}
}
