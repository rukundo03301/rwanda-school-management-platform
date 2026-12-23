import {randomBytes} from "node:crypto";
import {ApiError,checked} from "./platform-server.js";

// Platform-owner onboarding import for a newly registered school.
// The platform owner (the creator who approves tenants) loads the school's own records
// from the files the school sent: academic year, classes, modules, students with parent
// phones, school-issued staff logins and teaching assignments, and the homepage text.
// Every step is idempotent: running it twice never creates duplicates.
// Staff accounts are created locked (random password, never returned, no email sent);
// the school owner later issues first passwords from Staff Logins.

const BANDS=["nursery","primary","secondary","tvet","private","university"];
const ROLES=["teacher","staff","school_admin"];
const ADMIN_PERMS=["academics.read","academics.manage","people.read","audit.read"];
const t=(v,max)=>String(v??"").replace(/\s+/g," ").trim().slice(0,max);
const phoneOk=(p)=>/^07\d{8}$/.test(p);
const slug=(s)=>t(s,80).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g,"").replace(/[^a-z]+/g,".").replace(/^\.|\.$/g,"").split(".").slice(0,2).join(".")||"staff";

async function school(db,schoolId){
 const s=await checked(db.from("platform_schools").select("id,school_code,name,status").eq("id",schoolId).maybeSingle());
 if(!s)throw new ApiError(404,"School not found");
 if(!["onboarding","active"].includes(s.status))throw new ApiError(409,"This school cannot be set up in its current state");
 return s;
}
async function currentYear(db,sid){
 const y=await checked(db.from("school_academic_years").select("id,name,status").eq("school_id",sid).order("created_at").limit(20));
 return y.find(x=>x.status==="current")||null;
}

export async function tenantSetup(db,actor,body){
 const phase=String(body.phase||"");
 const s=await school(db,String(body.schoolId||""));
 const sid=s.id;
 const out={phase,school_code:s.school_code};

 if(phase==="structure"){
  const year=body.year||{};
  const name=t(year.name,40);
  if(name.length<3||!/^\d{4}-\d{2}-\d{2}$/.test(year.startsOn||"")||!/^\d{4}-\d{2}-\d{2}$/.test(year.endsOn||""))throw new ApiError(400,"Academic year name and dates are required");
  let y=await checked(db.from("school_academic_years").select("id,status").eq("school_id",sid).eq("name",name).maybeSingle());
  if(!y){
   const cur=await currentYear(db,sid);
   y=await checked(db.from("school_academic_years").insert({school_id:sid,name,starts_on:year.startsOn,ends_on:year.endsOn,status:cur?"planned":"current",created_by:actor.id}).select("id,status").single());
   out.yearCreated=true;
  }
  // The levels the school offers live in school_onboarding (classes are checked against it).
  const levels=BANDS.filter(l=>(Array.isArray(body.levels)?body.levels:[]).includes(l)||(Array.isArray(body.classes)?body.classes:[]).some(c=>c.levelBand===l));
  if(levels.length){
   const ob=await checked(db.from("school_onboarding").select("education_levels").eq("school_id",sid).maybeSingle());
   const merged=BANDS.filter(l=>levels.includes(l)||(ob?.education_levels||[]).includes(l));
   const row={education_levels:merged,school_type:merged.length===1&&merged[0]!=="private"?merged[0]:"mixed",academic_year:name,updated_by:actor.id,updated_at:new Date().toISOString()};
   if(ob)await checked(db.from("school_onboarding").update(row).eq("school_id",sid));
   else await checked(db.from("school_onboarding").insert({school_id:sid,...row}));
   await checked(db.from("platform_school_sites").upsert({school_id:sid,education_levels:merged,updated_at:new Date().toISOString()},{onConflict:"school_id"}));
  }
  const classes=Array.isArray(body.classes)?body.classes.slice(0,200):[];
  const have=await checked(db.from("school_classes").select("id,name").eq("school_id",sid).eq("academic_year_id",y.id));
  const byName=new Map(have.map(c=>[c.name,c.id]));
  const newClasses=[];
  for(const c of classes){
   const cn=t(c.name,100);if(!cn||byName.has(cn))continue;
   if(!BANDS.includes(c.levelBand))throw new ApiError(400,"Unknown education level for "+cn);
   newClasses.push({school_id:sid,academic_year_id:y.id,name:cn,level:t(c.level,100)||cn,section:t(c.section,50)||null,level_band:c.levelBand,status:"active",created_by:actor.id});
  }
  if(newClasses.length){const ins=await checked(db.from("school_classes").insert(newClasses).select("id,name"));for(const c of ins)byName.set(c.name,c.id);}
  const subjects=Array.isArray(body.subjects)?body.subjects.slice(0,1000):[];
  const haveS=await checked(db.from("school_subjects").select("id,code").eq("school_id",sid).limit(5000));
  const byCode=new Map(haveS.map(x=>[x.code,x.id]));
  const newS=[];
  for(const x of subjects){
   const code=t(x.code,20).toUpperCase();
   if(!/^[A-Z0-9_-]{2,20}$/.test(code))throw new ApiError(400,"Invalid module code "+code);
   if(byCode.has(code)||newS.some(n=>n.code===code))continue;
   newS.push({school_id:sid,code,name:t(x.name,100)||code,created_by:actor.id});
  }
  for(let i=0;i<newS.length;i+=200){const ins=await checked(db.from("school_subjects").insert(newS.slice(i,i+200)).select("id,code"));for(const r of ins)byCode.set(r.code,r.id);}
  const links=(Array.isArray(body.classSubjects)?body.classSubjects:[]).map(l=>({school_id:sid,class_id:byName.get(t(l.class,100)),subject_id:byCode.get(t(l.subject,20).toUpperCase()),created_by:actor.id}));
  const bad=links.filter(l=>!l.class_id||!l.subject_id).length;
  if(bad)throw new ApiError(400,bad+" class modules refer to an unknown class or module");
  for(let i=0;i<links.length;i+=300)await checked(db.from("school_class_subjects").upsert(links.slice(i,i+300),{onConflict:"school_id,class_id,subject_id",ignoreDuplicates:true}));
  Object.assign(out,{yearId:y.id,classes:byName.size,classesCreated:newClasses.length,subjects:byCode.size,subjectsCreated:newS.length,classModules:links.length});
 }

 else if(phase==="students"){
  const y=await currentYear(db,sid);if(!y)throw new ApiError(409,"Create the academic year first");
  const cls=await checked(db.from("school_classes").select("id,name").eq("school_id",sid).eq("academic_year_id",y.id));
  const byName=new Map(cls.map(c=>[c.name,c.id]));
  const rows=Array.isArray(body.students)?body.students.slice(0,600):[];
  const existing=await checked(db.from("school_student_enrollments").select("class_id,school_students(first_name,last_name)").eq("school_id",sid).eq("academic_year_id",y.id).limit(10000));
  const seen=new Set(existing.map(e=>e.class_id+"|"+(e.school_students?.first_name||"").toLowerCase()+"|"+(e.school_students?.last_name||"").toLowerCase()));
  const todo=[];let skipped=0;
  for(const r of rows){
   const classId=byName.get(t(r.class,100));if(!classId)throw new ApiError(400,"Unknown class "+t(r.class,40));
   const first=t(r.first,90),last=t(r.last,90);if(!first||!last)throw new ApiError(400,"Every student needs first and last names");
   const k=classId+"|"+first.toLowerCase()+"|"+last.toLowerCase();
   if(seen.has(k)){skipped++;continue;}seen.add(k);
   todo.push({classId,first,last,phones:(Array.isArray(r.phones)?r.phones:[]).map(p=>String(p).replace(/\D/g,"")).filter(phoneOk).slice(0,3)});
  }
  const now=new Date().toISOString();let created=0,contacts=0;
  for(let i=0;i<todo.length;i+=100){
   const part=todo.slice(i,i+100);
   const apps=await checked(db.from("school_admission_applications").insert(part.map(p=>({school_id:sid,first_name:p.first,last_name:p.last,academic_year_id:y.id,status:"admitted",reviewed_by:actor.id,reviewed_at:now,created_by:actor.id}))).select("id"));
   const studs=await checked(db.from("school_students").insert(part.map((p,j)=>({school_id:sid,first_name:p.first,last_name:p.last,source_application_id:apps[j].id,created_by:actor.id}))).select("id"));
   await checked(db.from("school_student_enrollments").insert(part.map((p,j)=>({school_id:sid,student_id:studs[j].id,academic_year_id:y.id,class_id:p.classId,enrolled_by:actor.id}))));
   const ph=[];part.forEach((p,j)=>p.phones.forEach((n,k)=>ph.push({school_id:sid,student_id:studs[j].id,phone:n,label:k===0?"Parent":"Parent (other number)",created_by:actor.id})));
   if(ph.length){await checked(db.from("school_student_contacts").insert(ph));contacts+=ph.length;}
   created+=part.length;
  }
  Object.assign(out,{studentsCreated:created,skippedExisting:skipped,parentPhones:contacts});
 }

 else if(phase==="people"){
  const people=Array.isArray(body.people)?body.people.slice(0,150):[];
  const y=await currentYear(db,sid);
  const cls=y?await checked(db.from("school_classes").select("id,name").eq("school_id",sid).eq("academic_year_id",y.id)):[];
  const subs=await checked(db.from("school_subjects").select("id,code").eq("school_id",sid).limit(5000));
  const classBy=new Map(cls.map(c=>[c.name,c.id])),subBy=new Map(subs.map(x=>[x.code,x.id]));
  const domain=s.school_code.toLowerCase()+".school.test";
  const {data:list,error}=await db.auth.admin.listUsers({page:1,perPage:1000});
  if(error)throw new ApiError(503,"Unable to check existing accounts");
  const taken=new Set(list.users.map(u=>u.email?.toLowerCase()));
  const mine=new Map(list.users.filter(u=>u.user_metadata?.imported_by_school===s.school_code).map(u=>[String(u.user_metadata?.display_name||"").toLowerCase(),u]));
  const res={created:0,reused:0,memberships:0,assignments:0,logins:[]};
  let n=0;
  for(const p of people){
   const name=t(p.name,120),role=String(p.role||"");
   if(!name||!ROLES.includes(role))throw new ApiError(400,"Each person needs a name and a teacher, staff or school_admin role");
   n++;
   let user=mine.get(name.toLowerCase());
   if(!user){
    let email,i=n;
    do{email=slug(name)+"."+String(i).padStart(3,"0")+"@"+domain;i+=100;}while(taken.has(email));
    const {data,error:e}=await db.auth.admin.createUser({email,password:randomBytes(27).toString("base64url"),email_confirm:true,
     user_metadata:{display_name:name,full_name:name,imported_by_school:s.school_code,job_title:t(p.jobTitle,80),phone:t(p.phone,20),contact_email:t(p.contactEmail,254)}});
    if(e||!data?.user?.id)throw new ApiError(502,"Account for "+name+" could not be created");
    user=data.user;taken.add(email);res.created++;
   }else res.reused++;
   const m=await checked(db.from("school_memberships").select("role").eq("school_id",sid).eq("auth_user_id",user.id));
   if(!m.length){await checked(db.from("school_memberships").insert({school_id:sid,auth_user_id:user.id,role,active:true}));res.memberships++;}
   if(role==="school_admin"){
    const g=await checked(db.from("school_admin_permissions").select("auth_user_id").eq("school_id",sid).eq("auth_user_id",user.id));
    if(!g.length)await checked(db.from("school_admin_permissions").insert({school_id:sid,auth_user_id:user.id,role:"school_admin",permissions:ADMIN_PERMS,updated_by:actor.id}));
   }
   if(role==="teacher"){
    const want=(Array.isArray(p.assignments)?p.assignments:[]).map(a=>({class_id:classBy.get(t(a.class,100)),subject_id:subBy.get(t(a.subject,20).toUpperCase())}));
    if(want.some(a=>!a.class_id||!a.subject_id))throw new ApiError(400,"Unknown class or module in "+name+"'s assignments");
    const have=await checked(db.from("school_teacher_assignments").select("class_id,subject_id").eq("school_id",sid).eq("teacher_id",user.id));
    const hk=new Set(have.map(h=>h.class_id+"|"+h.subject_id));
    const add=want.filter(a=>!hk.has(a.class_id+"|"+a.subject_id)).map(a=>({school_id:sid,teacher_id:user.id,teacher_role:"teacher",class_id:a.class_id,subject_id:a.subject_id,active:true,assigned_by:actor.id}));
    if(add.length){await checked(db.from("school_teacher_assignments").insert(add));res.assignments+=add.length;}
   }
   if(p.jobTitle){
    const pay=await checked(db.from("school_staff_pay").select("auth_user_id").eq("school_id",sid).eq("auth_user_id",user.id));
    if(!pay.length)await checked(db.from("school_staff_pay").insert({school_id:sid,auth_user_id:user.id,job_title:t(p.jobTitle,80),monthly_salary_rwf:0,pay_day:28,payment_method:"bank_transfer",active:true,updated_by:actor.id}));
   }
   res.logins.push({name,role,email:user.email});
  }
  Object.assign(out,res);
 }

 else if(phase==="site"){
  const x=body.site||{};
  // Draft columns are NOT NULL text (empty string when unset); keep both copies identical.
  const rec={school_id:sid,tagline:t(x.tagline,160),about_text:t(x.about,2000),announcement:t(x.announcement,300),
   mission_statement:t(x.mission,1000),vision_statement:t(x.vision,1000),leader_name:t(x.leaderName,120),leader_title:t(x.leaderTitle,120),
   contact_phone:t(x.phone,60)||null,contact_email:t(x.email,254)||null,address_text:t(x.address,300),
   primary_color:/^#[0-9a-f]{6}$/i.test(x.color||"")?x.color:"#1f3a68",updated_at:new Date().toISOString()};
  if(x.logoUrl){
   const prefix=(process.env.NEXT_PUBLIC_SUPABASE_URL||"").replace(/\/$/,"")+"/storage/v1/object/public/school-branding/";
   if(typeof x.logoUrl!=="string"||!x.logoUrl.startsWith(prefix))throw new ApiError(400,"Logo must be an uploaded school branding image");
   rec.logo_url=x.logoUrl;
  }
  await checked(db.from("school_site_drafts").upsert({...rec,updated_by:actor.id},{onConflict:"school_id"}));
  await checked(db.from("platform_school_sites").upsert({...rec,is_published:Boolean(x.publish)},{onConflict:"school_id"}));
  if(x.district||x.province)await checked(db.from("platform_schools").update({district:t(x.district,60)||null,province:["kigali","northern","southern","eastern","western"].includes(x.province)?x.province:null}).eq("id",sid));
  out.site="saved";
 }
 else throw new ApiError(400,"Unknown setup phase");
 return out;
}
