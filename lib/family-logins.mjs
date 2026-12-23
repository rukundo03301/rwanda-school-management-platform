import {randomInt} from "node:crypto";
import {ApiError,checked} from "./platform-server.js";
import {studentLoginEmail,STUDENT_LOGIN_DOMAIN} from "./school-roles.mjs";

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

/** Rwanda mobile number as the school writes it: 07xxxxxxxx (accepts spaces, +250 and 250). */
export function normalPhone(value){
 let p=String(value||"").replace(/[\s-]+/g,"");
 if(p.startsWith("+250"))p="0"+p.slice(4);else if(p.startsWith("250")&&p.length===12)p="0"+p.slice(3);
 return /^07[0-9]{8}$/.test(p)?p:"";
}

async function userByEmail(db,email){
 const want=email.toLowerCase();
 for(let page=1;page<=20;page++){
  const {data,error}=await db.auth.admin.listUsers({page,perPage:1000});
  if(error)return null;
  const hit=(data?.users||[]).find(u=>String(u.email||"").toLowerCase()===want);
  if(hit)return hit;
  if((data?.users||[]).length<1000)return null;
 }
 return null;
}

// One parent, added from a student's page by the school office: the phone number is the username.
// If that phone already has a login at this school, the parent is linked to this child as well and
// keeps their password. Returns the username and, for a new login, the first password (shown once).
export async function linkParentByPhone(db,actor,{school,studentId,phone,name,relationship}){
 const code=school.school_code,sid=school.id;
 const student=await checked(db.from("school_students").select("id,first_name,last_name,status").eq("school_id",sid).eq("id",studentId).maybeSingle());
 if(!student||student.status!=="active")throw new ApiError(404,"Student not found in this school");
 const label=String(name||"").replace(/\s+/g," ").trim().slice(0,60)||"Parent of "+student.first_name+" "+student.last_name;
 const email=studentLoginEmail(code,phone);
 let user=await userByEmail(db,email),password=null;
 if(user){
  const owned=await checked(db.from("school_memberships").select("role").eq("school_id",sid).eq("auth_user_id",user.id));
  if(owned.some(m=>m.role!=="parent"))throw new ApiError(409,"This phone number is already the login of a staff member here");
 }else{
  const r=await createLogin(db,code,phone,{parent_login:true,school_code:code,display_name:label,phone});
  if(r.error)throw new ApiError(502,"The parent login could not be created. "+r.error);
  user={id:r.userId};password=r.password;
 }
 try{
  const m=await checked(db.from("school_memberships").select("role,active").eq("school_id",sid).eq("auth_user_id",user.id).eq("role","parent"));
  if(!m.length)await checked(db.from("school_memberships").insert({school_id:sid,auth_user_id:user.id,role:"parent",active:true}));
  else if(!m[0].active)await checked(db.from("school_memberships").update({active:true}).eq("school_id",sid).eq("auth_user_id",user.id).eq("role","parent"));
  const link=await checked(db.from("school_guardian_links").select("active").eq("school_id",sid).eq("student_id",studentId).eq("auth_user_id",user.id));
  if(!link.length)await checked(db.from("school_guardian_links").insert({school_id:sid,student_id:studentId,auth_user_id:user.id,relationship,active:true,verified_by:actor}));
  else if(!link[0].active)await checked(db.from("school_guardian_links").update({active:true,relationship,verified_by:actor,verified_at:new Date().toISOString()}).eq("school_id",sid).eq("student_id",studentId).eq("auth_user_id",user.id));
  const contact=await checked(db.from("school_student_contacts").select("id").eq("school_id",sid).eq("student_id",studentId).eq("phone",phone));
  if(!contact.length)await checked(db.from("school_student_contacts").insert({school_id:sid,student_id:studentId,phone,label,created_by:actor}));
 }catch(e){
  if(password){await db.from("school_memberships").delete().eq("school_id",sid).eq("auth_user_id",user.id);await db.auth.admin.deleteUser(user.id);}
  throw e;
 }
 return {userId:user.id,username:phone,password,name:label,existing:!password};
}

// A new first password for a parent who signs in with a phone number (school-issued login only).
export async function resetParentPassword(db,{school,studentId,userId}){
 const link=await checked(db.from("school_guardian_links").select("auth_user_id").eq("school_id",school.id).eq("student_id",studentId).eq("auth_user_id",userId).eq("active",true));
 if(!link.length)throw new ApiError(404,"This parent is not linked to this student");
 const {data}=await db.auth.admin.getUserById(userId);
 const u=data?.user;
 if(!u||!String(u.email||"").toLowerCase().endsWith("."+school.school_code.toLowerCase()+"@"+STUDENT_LOGIN_DOMAIN))
  throw new ApiError(409,"This parent signs in with their own email. They can use Forgot password on the login page.");
 const password=simplePassword();
 const {error}=await db.auth.admin.updateUserById(userId,{password,user_metadata:{...(u.user_metadata||{}),must_change_password:true}});
 if(error)throw new ApiError(502,"The password could not be reset. "+(error.code||""));
 return {username:usernameOf(school.school_code,u.email),password};
}
export const usernameOf=(code,email)=>{const e=String(email||"").toLowerCase(),tail="."+String(code||"").toLowerCase()+"@"+STUDENT_LOGIN_DOMAIN;return e.endsWith(tail)?e.slice(0,-tail.length):"";};

// Correct a parent's name or phone number. The phone number is their username, so a new number
// changes how they sign in; their password and their children stay the same.
export async function changeParent(db,{school,userId,name,phone}){
 const sid=school.id,code=school.school_code;
 const member=await checked(db.from("school_memberships").select("role").eq("school_id",sid).eq("auth_user_id",userId).eq("active",true));
 if(!member.some(m=>m.role==="parent"))throw new ApiError(404,"This parent is not at this school");
 const {data}=await db.auth.admin.getUserById(userId);const u=data?.user;
 const old=usernameOf(code,u?.email);
 if(!u||!old)throw new ApiError(409,"This parent signs in with their own email, so only they can change their name and email");
 const patch={user_metadata:{...(u.user_metadata||{}),display_name:name}};
 if(phone&&phone!==old){
  const email=studentLoginEmail(code,phone);
  if(await userByEmail(db,email))throw new ApiError(409,"This phone number already has a login at this school");
  Object.assign(patch,{email,email_confirm:true});patch.user_metadata.phone=phone;
 }
 const {error}=await db.auth.admin.updateUserById(userId,patch);
 if(error)throw new ApiError(502,"The parent could not be changed. "+(error.code||""));
 const kids=(await checked(db.from("school_guardian_links").select("student_id").eq("school_id",sid).eq("auth_user_id",userId).eq("active",true))).map(x=>x.student_id);
 if(kids.length)await db.from("school_student_contacts").update({label:name,...(patch.email?{phone}:{})}).eq("school_id",sid).eq("phone",old).in("student_id",kids);
 return {name,username:phone||old,signInChanged:!!patch.email};
}

// Take a parent off one child. With no child left at the school, their parent access ends too.
export async function unlinkParent(db,{school,userId,studentId}){
 const sid=school.id;
 const off=await checked(db.from("school_guardian_links").update({active:false}).eq("school_id",sid).eq("student_id",studentId).eq("auth_user_id",userId).eq("active",true).select("student_id"));
 if(!off.length)throw new ApiError(404,"This parent is not linked to this student");
 const left=await checked(db.from("school_guardian_links").select("student_id").eq("school_id",sid).eq("auth_user_id",userId).eq("active",true));
 if(!left.length)await checked(db.from("school_memberships").update({active:false}).eq("school_id",sid).eq("auth_user_id",userId).eq("role","parent").select("role"));
 return {childrenLeft:left.length};
}
