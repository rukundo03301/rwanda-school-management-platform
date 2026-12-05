import {schoolVerifiedContext} from "../../../../../lib/school-admin.mjs";
import {ApiError,checked,jsonError} from "../../../../../lib/platform-server.js";
import {cleanSignature,getStaffSignature,saveStaffSignature,removeStaffSignature,signatureUrls} from "../../../../../lib/signatures.mjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store"};
const STAFF=["school_owner","school_admin","teacher","staff"];
const TITLE={school_owner:"Headteacher",school_admin:"Principal",teacher:"Class teacher",staff:"Staff"};

// Each staff member manages only their own e-signature for this school.
async function staff(request,code){
 const ctx=await schoolVerifiedContext(request,code);
 const rows=await checked(ctx.db.from("school_memberships").select("role").eq("school_id",ctx.school.id)
  .eq("auth_user_id",ctx.user.id).eq("active",true).in("role",STAFF));
 if(!rows.length)throw new ApiError(403,"E-signatures are for school staff");
 const roles=rows.map(r=>r.role);
 return {...ctx,roles,defaultTitle:TITLE[STAFF.find(r=>roles.includes(r))]};
}
export async function GET(request,{params}){
 try{
  const {code}=await params;
  const {db,school,user,defaultTitle}=await staff(request,code);
  const row=await getStaffSignature(db,school.id,user.id);
  const image=row?(await signatureUrls(db,[row.file])).get(row.file)||null:null;
  const meta=user.user_metadata||{};
  return Response.json({signature:row?{name:row.name,title:row.title,image,method:row.method,updatedAt:row.updatedAt}:null,
   suggestedName:String(meta.display_name||meta.full_name||"").trim(),suggestedTitle:defaultTitle},{headers});
 }catch(e){return jsonError(e)}
}
export async function POST(request,{params}){
 try{
  const {code}=await params;
  const {db,school,user}=await staff(request,code);
  const body=await request.json().catch(()=>({}));
  const clean=cleanSignature(body);
  if(clean.error)throw new ApiError(400,clean.error);
  const s=clean.value;
  await saveStaffSignature(db,school.id,user.id,s);
  await checked(db.from("school_report_audit").insert({school_id:school.id,actor_id:user.id,event:"signature.saved",resource_id:user.id,metadata:{method:s.method}}));
  return Response.json({ok:true},{headers});
 }catch(e){return jsonError(e)}
}
export async function DELETE(request,{params}){
 try{
  const {code}=await params;
  const {db,school,user}=await staff(request,code);
  await removeStaffSignature(db,school.id,user.id);
  return Response.json({ok:true},{headers});
 }catch(e){return jsonError(e)}
}
