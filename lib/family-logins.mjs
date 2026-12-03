import {randomInt} from "node:crypto";
import {ApiError,checked} from "./platform-server.js";
import {studentLoginEmail} from "./school-roles.mjs";

// Bulk student and parent logins, run by the platform owner during onboarding.
// Students sign in with their Student ID (already generated as STU-xxxxxxx).
// Parents sign in with their phone number as the username. Both get a simple
// first password (a word and four digits) and must choose their own at first sign-in.
const WORDS=["amahoro","ubumwe","urukundo","ishuri","umucyo","intsinzi","imena","ineza","ituze","agaciro"];
export const simplePassword=()=>WORDS[randomInt(WORDS.length)]+String(randomInt(1000,10000));

async function createLogin(db,code,username,meta){
 const email=studentLoginEmail(code,username);
 const password=simplePassword();
 const {data,error}=await db.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{...meta,must_change_password:true}});
 if(error||!data?.user?.id)return {error:error?.code||"create_failed"};
 return {userId:data.user.id,password};
}

export async function familyLogins(db,actor,{schoolId,kind,offset=0,limit=40}){
 const school=await checked(db.from("platform_schools").select("id,school_code,status").eq("id",schoolId).single());
 if(!["onboarding","active"].includes(school.status))throw new ApiError(409,"This school is not open");
 const code=school.school_code,sid=school.id;
 const off=Math.max(0,Number(offset)||0),lim=Math.min(60,Math.max(1,Number(limit)||40));
 const issued=[],skipped=[];
 if(kind==="students"){
  const all=await checked(db.from("school_students").select("id,student_code,first_name,last_name").eq("school_id",sid).eq("status","active").order("student_code").limit(5000));
  const part=all.slice(off,off+lim);
  const have=new Set((await checked(db.from("school_student_accounts").select("student_id").eq("school_id",sid).in("student_id",part.map(s=>s.id).concat(["00000000-0000-0000-0000-000000000000"])))).map(a=>a.student_id));
  for(const s of part){
   const name=s.first_name+" "+s.last_name;
   if(have.has(s.id)){skipped.push({name,username:s.student_code,why:"already has a login"});continue;}
   const r=await createLogin(db,code,s.student_code,{student_login:true,school_code:code,display_name:name});
   if(r.error){skipped.push({name,username:s.student_code,why:r.error});continue;}
   try{
    await checked(db.from("school_memberships").insert({school_id:sid,auth_user_id:r.userId,role:"student",active:true}));
    await checked(db.from("school_student_accounts").insert({school_id:sid,student_id:s.id,auth_user_id:r.userId,active:true,authorized_by:actor.id}));
   }catch{
    await db.from("school_memberships").delete().eq("school_id",sid).eq("auth_user_id",r.userId);
    await db.auth.admin.deleteUser(r.userId);
    skipped.push({name,username:s.student_code,why:"could not be linked"});continue;
   }
   issued.push({name,role:"Student",username:s.student_code,password:r.password});
  }
  return {total:all.length,next:off+part.length<all.length?off+part.length:null,issued,skipped};
 }
 if(kind==="parents"){
  // One parent login per phone number; a parent with several children sees all of them.
  const contacts=await checked(db.from("school_student_contacts").select("student_id,phone").eq("school_id",sid).order("phone").limit(10000));
  const students=await checked(db.from("school_students").select("id,first_name,last_name,status").eq("school_id",sid).limit(5000));
  const sBy=new Map(students.filter(s=>s.status==="active").map(s=>[s.id,s]));
  const byPhone=new Map();
  for(const c of contacts){if(!sBy.has(c.student_id))continue;if(!byPhone.has(c.phone))byPhone.set(c.phone,new Set());byPhone.get(c.phone).add(c.student_id);}
  const phones=[...byPhone.keys()].sort();
  const part=phones.slice(off,off+lim);
  const {data:list}=await db.auth.admin.listUsers({page:1,perPage:1000});
  const existing=new Map((list?.users||[]).map(u=>[String(u.email||"").toLowerCase(),u]));
  for(const phone of part){
   const kids=[...byPhone.get(phone)].map(id=>sBy.get(id));
   const label="Parent of "+kids.map(k=>k.first_name+" "+k.last_name).join(", ");
   let userId,password=null;
   const found=existing.get(studentLoginEmail(code,phone).toLowerCase());
   if(found){userId=found.id;}
   else{
    const r=await createLogin(db,code,phone,{parent_login:true,school_code:code,display_name:label.slice(0,120),phone});
    if(r.error){skipped.push({name:label,username:phone,why:r.error});continue;}
    userId=r.userId;password=r.password;
   }
   try{
    const m=await checked(db.from("school_memberships").select("role").eq("school_id",sid).eq("auth_user_id",userId));
    if(!m.length)await checked(db.from("school_memberships").insert({school_id:sid,auth_user_id:userId,role:"parent",active:true}));
    for(const k of kids){
     const have=await checked(db.from("school_guardian_links").select("student_id").eq("school_id",sid).eq("student_id",k.id).eq("auth_user_id",userId));
     if(!have.length)await checked(db.from("school_guardian_links").insert({school_id:sid,student_id:k.id,auth_user_id:userId,relationship:"parent",active:true,verified_by:actor.id}));
    }
   }catch{skipped.push({name:label,username:phone,why:"could not be linked"});continue;}
   if(password)issued.push({name:label,role:"Parent",username:phone,password,children:kids.length});
   else skipped.push({name:label,username:phone,why:"already has a login"});
  }
  return {total:phones.length,next:off+part.length<phones.length?off+part.length:null,issued,skipped};
 }
 throw new ApiError(400,"Choose students or parents");
}
