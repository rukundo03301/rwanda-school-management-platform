import {createHmac,timingSafeEqual} from "node:crypto";
import {ApiError} from "./platform-server.js";

// Platform-owner "View as": the verified platform owner can open any school member's
// workspace exactly as that person sees it, without their password. The owner stays
// signed in as themself; a short-lived pass signed by the server names the person
// being viewed. Only reading is allowed: every change is refused while viewing.
const HEADER="x-view-as";
export const VIEW_AS_MINUTES=60;

function secret(){
 const s=process.env.SUPABASE_SECRET_KEY||"";
 if(!s)throw new ApiError(503,"View as is not configured");
 return "view-as:v1:"+s;
}
const b64=(buf)=>Buffer.from(buf).toString("base64url");
function sign(body){return b64(createHmac("sha256",secret()).update(body).digest());}

// kind "school": issued inside a school by its owner or principal to see a teacher's workspace.
export function createViewAsPass({ownerId,userId,schoolCode,role,name,kind}){
 const payload={o:ownerId,u:userId,s:schoolCode,r:role,n:String(name||"").slice(0,80),e:Date.now()+VIEW_AS_MINUTES*60000,...(kind==="school"?{k:"school"}:{})};
 const body=b64(JSON.stringify(payload));
 return {pass:body+"."+sign(body),expiresAt:new Date(payload.e).toISOString()};
}

function readPass(raw){
 const [body,sig]=String(raw||"").split(".");
 if(!body||!sig||raw.length>2000)throw new ApiError(401,"View as pass is invalid. Open it again from the platform console.");
 const want=Buffer.from(sign(body)),got=Buffer.from(sig);
 if(want.length!==got.length||!timingSafeEqual(want,got))throw new ApiError(401,"View as pass is invalid. Open it again from the platform console.");
 let p;try{p=JSON.parse(Buffer.from(body,"base64url").toString("utf8"));}catch{throw new ApiError(401,"View as pass is invalid.");}
 if(!p?.e||Date.now()>p.e)throw new ApiError(401,"View as session expired. Open it again from the platform console.");
 return p;
}

// Who may open a teacher's workspace from inside the school: the school owner, or a principal
// (school administrator) allowed to manage classes. Checked again on every request.
export async function schoolManagerOf(db,schoolCode,userId){
 const school=await db.from("platform_schools").select("id,status").eq("school_code",schoolCode).maybeSingle();
 if(school.error||!school.data||school.data.status!=="active")return null;
 const sid=school.data.id;
 const m=await db.from("school_memberships").select("role").eq("school_id",sid).eq("auth_user_id",userId).eq("active",true).in("role",["school_owner","school_admin"]);
 const roles=(m.data||[]).map(r=>r.role);
 if(roles.includes("school_owner"))return {schoolId:sid,role:"school_owner"};
 if(!roles.includes("school_admin"))return null;
 const g=await db.from("school_admin_permissions").select("permissions").eq("school_id",sid).eq("auth_user_id",userId).maybeSingle();
 return g.data?.permissions?.includes("academics.manage")?{schoolId:sid,role:"school_admin"}:null;
}
// The person viewed must be an active teacher of the school and not an owner or administrator.
export async function viewableTeacher(db,schoolId,userId){
 const m=await db.from("school_memberships").select("role").eq("school_id",schoolId).eq("auth_user_id",userId).eq("active",true);
 const roles=(m.data||[]).map(r=>r.role);
 return roles.includes("teacher")&&!roles.includes("school_owner")&&!roles.includes("school_admin");
}
// Pages a principal never opens in a teacher's name: their e-signature and their sign-in details.
const PRIVATE_FOR_SCHOOL_VIEW=/\/(signature|member-password|send-login|staff-logins|student-login)(\/|$)/;

// Drop-in replacement for authClient.auth.getUser(token) in school routes.
// Without the view-as header it behaves exactly like getUser.
export async function schoolUser(request,authClient,db,token){
 const result=await authClient.auth.getUser(token);
 const raw=request.headers.get(HEADER);
 if(!raw)return result;
 const owner=result?.data?.user;
 const p=readPass(raw);
 if(result.error||!owner)throw new ApiError(401,"Sign in again to view this account");
 if(p.k==="school"){
  // Inside a school: the owner or principal who opened it, viewing one of the school's teachers.
  if(p.o!==owner.id)throw new ApiError(403,"This view as pass belongs to another account");
  const path0=new URL(request.url).pathname;
  const m0=path0.match(/^\/api\/school\/(RW-SCH-\d{6,16})(\/|$)/);
  if(!m0||m0[1]!==p.s)throw new ApiError(403,"This view as pass is for a different school");
  if(!["GET","HEAD"].includes(request.method))throw new ApiError(403,"View only: changes are turned off while you are viewing a teacher's account.");
  if(PRIVATE_FOR_SCHOOL_VIEW.test(path0))throw new ApiError(403,"A teacher's e-signature and sign-in details stay private.");
  const mgr=await schoolManagerOf(db,p.s,owner.id);
  if(!mgr)throw new ApiError(403,"Only the school owner or a principal can view a teacher's account");
  if(!(await viewableTeacher(db,mgr.schoolId,p.u)))throw new ApiError(403,"You can only view the accounts of this school's teachers");
  const {data,error}=await db.auth.admin.getUserById(p.u);
  if(error||!data?.user)throw new ApiError(404,"That teacher's account no longer exists");
  return {data:{user:data.user},error:null};
 }
 const ownerId=(process.env.PLATFORM_OWNER_USER_ID||"").trim().toLowerCase();
 if(!ownerId||owner.id.toLowerCase()!==ownerId)
   throw new ApiError(403,"Only the platform owner can view as a school member");
 if(p.o!==owner.id)throw new ApiError(403,"This view as pass belongs to another account");
 const path=new URL(request.url).pathname;
 const m=path.match(/^\/api\/school\/(RW-SCH-\d{6,16})(\/|$)/);
 if(!m||m[1]!==p.s)throw new ApiError(403,"This view as pass is for a different school");
 if(!["GET","HEAD"].includes(request.method))
   throw new ApiError(403,"View only: changes are turned off while you are viewing as someone else.");
 const {data,error}=await db.auth.admin.getUserById(p.u);
 if(error||!data?.user)throw new ApiError(404,"That school member's account no longer exists");
 return {data:{user:data.user},error:null};
}
