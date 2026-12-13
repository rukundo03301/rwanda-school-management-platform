import {schoolVerifiedContext} from "../../../../../lib/school-admin.mjs";
import {ApiError,checked,jsonError} from "../../../../../lib/platform-server.js";
import {sendMail,loginEmail,validEmail,mailReady} from "../../../../../lib/school-mail.mjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const KINDS=["teacher","staff","parent","student","admin"];
const clean=(v,max)=>String(v??"").replace(/[\r\n\t]+/g," ").trim().slice(0,max);

// GET: is email switched on?  POST {to,who,username,password,kind}: email a new sign-in to that person.
// Only the school owner and principals, at most 60 emails an hour per school.
async function managerContext(request,code){
 const ctx=await schoolVerifiedContext(request,code);
 const roles=(await checked(ctx.db.from("school_memberships").select("role").eq("school_id",ctx.school.id).eq("auth_user_id",ctx.user.id).eq("active",true))).map(r=>r.role);
 if(!roles.includes("school_owner")&&!roles.includes("school_admin"))throw new ApiError(403,"Only the school owner or a principal can email sign-in details");
 return ctx;
}
export async function GET(request,{params}){
 try{const {code}=await params;await managerContext(request,code);return Response.json({ready:mailReady()},{headers:{"Cache-Control":"no-store"}});}
 catch(e){return jsonError(e);}
}
export async function POST(request,{params}){
 try{
  const {code}=await params;
  const {db,school,user}=await managerContext(request,code);
  const b=await request.json().catch(()=>({}));
  const to=validEmail(b.to),who=clean(b.who,80)||"there",username=clean(b.username,120),password=clean(b.password,64);
  if(username.length<2)throw new ApiError(400,"The username is missing");
  const kind=KINDS.includes(b.kind)?b.kind:"staff";
  const hourAgo=new Date(Date.now()-3600e3).toISOString();
  const {count}=await db.from("school_admin_audit").select("id",{count:"exact",head:true}).eq("school_id",school.id).eq("event","login.emailed").gte("created_at",hourAgo);
  if((count||0)>=60)throw new ApiError(429,"Too many emails this hour. Try again later or print the cards.");
  const origin=process.env.NEXT_PUBLIC_SITE_URL||new URL(request.url).origin;
  const mail=loginEmail({school:school.name,who,username,password,url:origin.replace(/\/$/,"")+"/s/"+school.school_code+"/login",kind});
  await sendMail({to,fromName:school.name,...mail});
  await db.from("school_admin_audit").insert({school_id:school.id,actor_id:user.id,event:"login.emailed",metadata:{to,username,kind}});
  return Response.json({sent:true,to});
 }catch(e){return jsonError(e);}
}
