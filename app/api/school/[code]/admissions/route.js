import {
 admissionsContext,requireAdmissions,admissionCan,normalizeAdmissionsPermissions,
 validName,validBirthDate
} from "../../../../../lib/school-admissions.mjs";
import {ApiError,checked,jsonError,validateUuid} from "../../../../../lib/platform-server.js";
import {requireSchoolPermission,schoolAdminText} from "../../../../../lib/school-admin.mjs";
import {saveStudentPhoto} from "../../../../../lib/student-photos.mjs";
import {cleanDetails,docInput,docBytesOk,contactsFromParents,yearDates,DOC_LIMIT,DOC_MAX_BYTES} from "../../../../../lib/admission-details.mjs";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const noStore={"Cache-Control":"no-store"};
const permittedDecisions=["under_review","admit","reject"];
const DOCS="admission-documents";
// The newest "Student passport photo" in an application becomes the student's photo.
async function photoToStudent(db,school,application,studentId){
  const photo=[...(application.details?.documents||[])].reverse().find(x=>x.kind==="photo");
  if(!photo||!studentId)return false;
  try{
    const dl=await db.storage.from(DOCS).download(photo.path);
    if(!dl.data)return false;
    const b64=Buffer.from(await dl.data.arrayBuffer()).toString("base64");
    await saveStudentPhoto(db,school.id,studentId,"data:"+(photo.mime||"image/jpeg")+";base64,"+b64);
    return true;
  }catch{return false;}
}
async function docBucket(db){
 const {data}=await db.storage.getBucket(DOCS);
 if(data)return;
 const {error}=await db.storage.createBucket(DOCS,{public:false,fileSizeLimit:DOC_MAX_BYTES,allowedMimeTypes:["application/pdf","image/jpeg","image/png","image/webp"]});
 if(error&&!/exist/i.test(error.message||""))throw new ApiError(503,"Document storage could not be prepared");
}
async function oneApplication(db,school,id){
 const a=await checked(db.from("school_admission_applications").select("id,status,details")
  .eq("school_id",school.id).eq("id",validateUuid(id,"application")).maybeSingle());
 if(!a)throw new ApiError(404,"Application not found");
 return a;
}
// Every row, 1000 at a time (the database answers at most 1000 per request), up to 10,000.
async function allRows(build){
 const out=[];
 for(let i=0;i<10000;i+=1000){const part=await checked(build().range(i,i+999));out.push(...part);if(part.length<1000)break;}
 return out;
}
const docsOf=a=>Array.isArray(a?.details?.documents)?a.details.documents:[];
const audit=(db,school,actor,event,id,metadata={})=>checked(db.from("school_admissions_audit").insert({school_id:school.id,actor_id:actor.id,event,resource_id:id,metadata}));

export async function GET(request,{params}){
 try{
  const {code}=await params;
  const {db,school,actor}=await admissionsContext(request,code);
  const docQ=new URL(request.url).searchParams;
  if(docQ.get("doc")){
    requireAdmissions(actor,"admissions.read");
    const a=await oneApplication(db,school,docQ.get("application"));
    const d=docsOf(a).find(x=>x.id===docQ.get("doc"));
    if(!d)throw new ApiError(404,"Document not found");
    const signed=await db.storage.from(DOCS).createSignedUrl(d.path,120);
    if(signed.error||!signed.data?.signedUrl)throw new ApiError(500,"The document could not be opened right now");
    return Response.json({url:signed.data.signedUrl,name:d.name},{headers:noStore});
  }
  const [published,draft]=await Promise.all([
    checked(db.from("platform_school_sites").select("logo_url,primary_color")
      .eq("school_id",school.id).maybeSingle()),
    checked(db.from("school_site_drafts").select("logo_url,primary_color")
      .eq("school_id",school.id).maybeSingle())
  ]);
  const brand=published?.logo_url?published:(draft||published);
  const result={
    school:{name:school.name,code:school.school_code,
      logoUrl:brand?.logo_url||null,
      primaryColor:/^#[0-9a-f]{6}$/i.test(brand?.primary_color||"")?
        brand.primary_color:"#204a78"},
    actor,
    applications:[],students:[],enrollments:[],
    years:[],classes:[],guardianInvites:[],guardianLinks:[],adminGrants:[]
  };
  if(admissionCan(actor,"admissions.read")){
    [result.applications,result.students,result.enrollments,result.years,result.classes]=await Promise.all([
      allRows(()=>db.from("school_admission_applications").select(
        "id,application_code,first_name,last_name,date_of_birth,academic_year_id,status,submitted_at,reviewed_at,details"
      ).eq("school_id",school.id).order("submitted_at",{ascending:false}).order("id")),
      allRows(()=>db.from("school_students").select(
        "id,student_code,first_name,last_name,date_of_birth,status,created_at,source_application_id"
      ).eq("school_id",school.id).order("student_code",{ascending:false}).order("id")),
      allRows(()=>db.from("school_student_enrollments").select(
        "id,student_id,academic_year_id,class_id,status,enrolled_at"
      ).eq("school_id",school.id).order("enrolled_at",{ascending:false}).order("id")),
      checked(db.from("school_academic_years").select(
        "id,name,status,starts_on,ends_on"
      ).eq("school_id",school.id).order("starts_on",{ascending:false}).limit(100)),
      checked(db.from("school_classes").select(
        "id,academic_year_id,name,level,section,capacity,status"
      ).eq("school_id",school.id).order("name",{ascending:true}).limit(1000))
    ]);
  }
  if(result.students.length){
    // Login status for the Student Registry (the official registration page).
    const ids=result.students.map(s=>s.id);
    const accounts=[];
    for(let i=0;i<ids.length;i+=300)accounts.push(...await checked(db.from("school_student_accounts").select("student_id,active").eq("school_id",school.id).in("student_id",ids.slice(i,i+300))));
    const by=new Map(accounts.map(a=>[a.student_id,a.active]));
    result.students=result.students.map(s=>({...s,login:by.has(s.id)?(by.get(s.id)?"active":"off"):"none"}));
  }
  if(admissionCan(actor,"guardians.manage")){
    [result.guardianInvites,result.guardianLinks]=await Promise.all([
      allRows(()=>db.from("school_guardian_invitations")
        .select("id,student_id,email,relationship,status,expires_at,claimed_by,claimed_at")
        .eq("school_id",school.id).order("invited_at",{ascending:false}).order("id")),
      allRows(()=>db.from("school_guardian_links")
        .select("student_id,auth_user_id,relationship,active,verified_at")
        .eq("school_id",school.id).order("verified_at",{ascending:false}).order("auth_user_id").order("student_id"))
    ]);
  }
  if(actor.isOwner){
    const [admins,grants,claimedInvites]=await Promise.all([
      checked(db.from("school_memberships").select("auth_user_id,role,active")
        .eq("school_id",school.id).eq("role","school_admin").eq("active",true).limit(250)),
      checked(db.from("school_admissions_permissions").select("auth_user_id,permissions")
        .eq("school_id",school.id).limit(250)),
      checked(db.from("school_role_invites").select("claimed_by,email")
        .eq("school_id",school.id).eq("role","school_admin")
        .eq("status","claimed").not("claimed_by","is",null).limit(250))
    ]);
    const grantMap=new Map(grants.map(g=>[g.auth_user_id,g.permissions]));
    const emailMap=new Map(claimedInvites.map(i=>[i.claimed_by,i.email]));
    result.adminGrants=admins.map(a=>({userId:a.auth_user_id,
      email:emailMap.get(a.auth_user_id)||null,
      permissions:grantMap.get(a.auth_user_id)||[]}));
  }
  return Response.json(result,{headers:noStore});
 }catch(e){return jsonError(e);}
}

export async function POST(request,{params}){
 try{
  const {code}=await params;
  const {db,school,actor,token}=await admissionsContext(request,code);
  const body=await request.json().catch(()=>({}));
  const action=String(body.action||"");
  let result;
  if(action==="application.submit"){
    requireAdmissions(actor,"admissions.manage");
    const first=validName(body.firstName),last=validName(body.lastName);
    const dob=validBirthDate(body.dateOfBirth);
    const yearId=validateUuid(body.yearId,"academic year");
    const details=cleanDetails(body.details);
    result=await checked(db.rpc("school_submit_admission",{
      p_school_id:school.id,p_first:first,p_last:last,
      p_dob:dob,p_year_id:yearId,p_actor:actor.id
    }));
    await checked(db.from("school_admission_applications").update({details:{...details,documents:[]}})
      .eq("school_id",school.id).eq("id",result.id).select("id").single());
  }else if(action==="application.review"){
    requireAdmissions(actor,"admissions.manage");
    const decision=String(body.decision||"");
    if(!permittedDecisions.includes(decision))throw new ApiError(400,"Invalid application decision");
    if(decision==="admit")requireAdmissions(actor,"enrollments.manage");
    
    const appId=validateUuid(body.applicationId,"application");
    const classId=decision==="admit"?validateUuid(body.classId,"class"):null;
    result=await checked(db.rpc("school_review_admission",{
      p_school_id:school.id,p_application_id:appId,p_class_id:classId,
      p_decision:decision,p_actor:actor.id
    }));
    if(result?.status==="admitted"&&result.student_id){
      const a=await oneApplication(db,school,appId);
      const rows=contactsFromParents(a.details?.parents).map(c=>({school_id:school.id,student_id:result.student_id,phone:c.phone,label:c.label,created_by:actor.id}));
      if(rows.length){const {error}=await db.from("school_student_contacts").upsert(rows,{onConflict:"student_id,phone",ignoreDuplicates:true});
        result={...result,contactsAdded:error?0:rows.length};}
      result={...result,photoCopied:await photoToStudent(db,school,a,result.student_id)};
    }
  }else if(action==="application.update"){
    requireAdmissions(actor,"admissions.manage");
    const a=await oneApplication(db,school,body.applicationId);
    if(!["submitted","under_review"].includes(a.status)&&a.status!=="admitted")throw new ApiError(409,"A rejected application cannot be changed");
    const details={...cleanDetails(body.details,{requireParent:false}),documents:docsOf(a)};
    const patch={details};
    if(a.status!=="admitted"){
      patch.first_name=validName(body.firstName);patch.last_name=validName(body.lastName);
      patch.date_of_birth=validBirthDate(body.dateOfBirth);
      if(body.yearId)patch.academic_year_id=validateUuid(body.yearId,"academic year");
    }
    await checked(db.from("school_admission_applications").update(patch).eq("school_id",school.id).eq("id",a.id).select("id").single());
    await audit(db,school,actor,"application.updated",a.id);
    result={id:a.id};
  }else if(action==="doc.init"){
    requireAdmissions(actor,"admissions.manage");
    const a=await oneApplication(db,school,body.applicationId);
    if(docsOf(a).length>=DOC_LIMIT)throw new ApiError(400,"This application already has "+DOC_LIMIT+" documents");
    const d=docInput(body);
    await docBucket(db);
    const path=school.id+"/"+a.id+"/"+crypto.randomUUID()+"."+d.ext;
    const up=await db.storage.from(DOCS).createSignedUploadUrl(path);
    if(up.error||!up.data?.token)throw new ApiError(500,"Document storage is not ready");
    result={path,token:up.data.token,bucket:DOCS};
  }else if(action==="doc.finish"){
    requireAdmissions(actor,"admissions.manage");
    const a=await oneApplication(db,school,body.applicationId);
    const path=String(body.path||"");
    if(!path.startsWith(school.id+"/"+a.id+"/")||!/^[0-9a-f-]+\/[0-9a-f-]+\/[0-9a-f-]{36}\.(pdf|png|jpe?g|webp)$/.test(path))throw new ApiError(400,"Unknown document");
    const d=docInput(body);
    const dl=await db.storage.from(DOCS).download(path);
    const bytes=dl.data?Buffer.from(await dl.data.arrayBuffer()):null;
    if(!bytes||!bytes.length||bytes.length>DOC_MAX_BYTES||!docBytesOk(path.split(".").pop(),bytes)){
      await db.storage.from(DOCS).remove([path]);
      throw new ApiError(400,"The document did not upload correctly or is not a real PDF or photo. Try again.");
    }
    const doc={id:crypto.randomUUID(),kind:d.kind,label:d.label,name:d.name,mime:d.mime,size:bytes.length,path,addedAt:new Date().toISOString(),addedBy:actor.id};
    const fresh=await oneApplication(db,school,a.id);
    const documents=[...docsOf(fresh),doc].slice(-DOC_LIMIT);
    await checked(db.from("school_admission_applications").update({details:{...(fresh.details||{}),documents}}).eq("school_id",school.id).eq("id",a.id).select("id").single());
    await audit(db,school,actor,"application.document_added",a.id,{kind:d.kind,label:d.label||null});
    result={id:doc.id};
    if(d.kind==="photo"&&fresh.status==="admitted"){
      const st=await checked(db.from("school_students").select("id").eq("school_id",school.id).eq("source_application_id",a.id).maybeSingle());
      if(st)result.photoCopied=await photoToStudent(db,school,{details:{documents}},st.id);
    }
  }else if(action==="doc.remove"){
    requireAdmissions(actor,"admissions.manage");
    const a=await oneApplication(db,school,body.applicationId);
    const d=docsOf(a).find(x=>x.id===body.docId);
    if(!d)throw new ApiError(404,"Document not found");
    await checked(db.from("school_admission_applications").update({details:{...a.details,documents:docsOf(a).filter(x=>x.id!==d.id)}}).eq("school_id",school.id).eq("id",a.id).select("id").single());
    await db.storage.from(DOCS).remove([d.path]);
    await audit(db,school,actor,"application.document_removed",a.id,{kind:d.kind});
    result={removed:true};
  }else if(action==="year.create"){
    requireAdmissions(actor,"admissions.manage");
    requireSchoolPermission(actor,"academics.manage");
    const name=schoolAdminText(body.name||"",40);
    const dates=yearDates(name)||{startsOn:String(body.startsOn||""),endsOn:String(body.endsOn||"")};
    if(!/^\d{4}-\d{2}-\d{2}$/.test(dates.startsOn)||!/^\d{4}-\d{2}-\d{2}$/.test(dates.endsOn)||dates.startsOn>dates.endsOn)
      throw new ApiError(400,"Write the year like 2027-2028, or give its start and end dates");
    const {data,error}=await db.from("school_academic_years").insert({school_id:school.id,name,starts_on:dates.startsOn,ends_on:dates.endsOn,status:"planned",created_by:actor.id}).select("id,name,status").single();
    if(error)throw new ApiError(error.code==="23505"?409:400,error.code==="23505"?"That academic year already exists":"The academic year could not be added");
    result=data;
  }else if(action==="guardian.invite"){
    requireAdmissions(actor,"guardians.manage");
    const studentId=validateUuid(body.studentId,"student");
    const email=String(body.email||"").trim().toLowerCase();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)
      throw new ApiError(400,"Enter a valid guardian email");
    const relation=String(body.relationship||"");
    if(!["parent","legal_guardian"].includes(relation))
      throw new ApiError(400,"Choose a verified family relationship");
    if(body.verificationAttested!==true)
      throw new ApiError(400,"Confirm that the school verified this guardian's relationship offline");
    result=await checked(db.rpc("school_invite_guardian",{
      p_school_id:school.id,p_student_id:studentId,p_email:email,
      p_relationship:relation,p_attested:true,p_actor:actor.id
    }));
    let mailStatus="not_sent";
    const base=String(process.env.APP_PUBLIC_URL||"").replace(/\/$/,"");
    if(/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(base)||
       /^http:\/\/localhost(?::\d+)?$/.test(base)){
      const {error}=await db.auth.admin.inviteUserByEmail(email,{
        redirectTo:base+"/s/"+school.school_code+"/login?role=parent"
      });
      mailStatus=error?"provider_rejected_or_existing_account":"provider_accepted";
    }
    result={...result,mailStatus,
      parentLoginPath:"/s/"+school.school_code+"/login?role=parent"};
  }else if(action==="guardian.revoke"){
    requireAdmissions(actor,"guardians.manage");
    const studentId=validateUuid(body.studentId,"student");
    const guardianUserId=validateUuid(body.userId,"guardian user");
    const reason=String(body.reason||"").trim();
    if(reason.length<8||reason.length>500)throw new ApiError(400,"Enter a reason between 8 and 500 characters");
    result=await checked(db.rpc("school_revoke_guardian",{
      p_school_id:school.id,p_student_id:studentId,
      p_guardian_user_id:guardianUserId,p_reason:reason,p_actor:actor.id
    }));
  }else if(action==="admissions.permissions"){
    if(!actor.isOwner)throw new ApiError(403,"Only the school owner can edit admissions access");
    
    const userId=validateUuid(body.userId,"administrator");
    const permissions=normalizeAdmissionsPermissions(body.permissions||[]);
    const reason=String(body.reason||"").trim();
    if(reason.length<8||reason.length>500)
      throw new ApiError(400,"Explain the permission change in 8–500 characters");
    result=await checked(db.rpc("school_set_admissions_permissions",{
      p_school_id:school.id,p_target:userId,
      p_permissions:permissions,p_reason:reason,p_actor:actor.id
    }));
  }else{
    throw new ApiError(400,"Unsupported admissions action");
  }
  return Response.json({ok:true,result},{headers:noStore});
 }catch(e){return jsonError(e);}
}
