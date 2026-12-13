import sharp from "sharp";
import {schoolVerifiedContext} from "../../../../../lib/school-admin.mjs";
import {ApiError,checked,jsonError,validateUuid} from "../../../../../lib/platform-server.js";
import {loadStatement,statementPdf,statementSheets} from "../../../../../lib/fee-statement.mjs";
import {buildXlsx,MIME_XLSX} from "../../../../../lib/export-files.js";
export const runtime="nodejs";
export const dynamic="force-dynamic";

// GET ?student=<id>&format=pdf|xlsx : one student's fee statement as a file.
// Allowed: the school owner, staff with finance rights, a verified parent of this student, the student.
async function allowed(db,school,user,studentId){
 const sid=school.id;
 const [roles,grant,link,own]=await Promise.all([
  checked(db.from("school_memberships").select("role").eq("school_id",sid).eq("auth_user_id",user.id).eq("active",true)),
  checked(db.from("school_finance_permissions").select("permissions").eq("school_id",sid).eq("auth_user_id",user.id).maybeSingle()),
  checked(db.from("school_guardian_links").select("student_id").eq("school_id",sid).eq("auth_user_id",user.id).eq("student_id",studentId).eq("active",true)),
  checked(db.from("school_student_accounts").select("student_id").eq("school_id",sid).eq("auth_user_id",user.id).eq("student_id",studentId).eq("active",true))]);
 const r=roles.map(x=>x.role),p=Array.isArray(grant?.permissions)?grant.permissions:[];
 if(r.includes("school_owner"))return true;
 if(p.some(x=>["finance.read","payments.record","invoices.issue","payments.approve"].includes(x)))return true;
 if(r.includes("parent")&&link.length)return true;
 if(r.includes("student")&&own.length)return true;
 return false;
}
async function logoJpeg(url){
 if(!url||!/^https:\/\//.test(url))return null;
 // Only the school's own file storage, never an arbitrary address.
 try{if(new URL(url).host!==new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).host)return null;}catch{return null;}
 try{
  const r=await fetch(url,{signal:AbortSignal.timeout(5000)});if(!r.ok)return null;
  const buf=Buffer.from(await r.arrayBuffer());if(buf.length>8e6)return null;
  const {data,info}=await sharp(buf,{failOn:"none"}).resize(240,240,{fit:"contain",background:"#ffffff"}).flatten({background:"#ffffff"}).jpeg({quality:85}).toBuffer({resolveWithObject:true});
  return {bytes:data,width:info.width,height:info.height};
 }catch{return null;}
}
export async function GET(request,{params}){
 try{
  const {code}=await params;
  const {db,school,user}=await schoolVerifiedContext(request,code);
  const url=new URL(request.url);
  const studentId=validateUuid(url.searchParams.get("student"),"student");
  const format=url.searchParams.get("format")==="xlsx"?"xlsx":"pdf";
  if(!await allowed(db,school,user,studentId))throw new ApiError(403,"You cannot see this student's fee statement");
  const s=await loadStatement(db,school,studentId);
  if(!s)throw new ApiError(404,"Student not found");
  const name=("Fee-statement-"+s.student.code+"-"+s.generated.slice(0,10)).replace(/[^A-Za-z0-9._-]/g,"_");
  const bytes=format==="xlsx"?buildXlsx(statementSheets(s)):statementPdf(s,await logoJpeg(s.school.logoUrl));
  await db.from("school_admin_audit").insert({school_id:school.id,actor_id:user.id,event:"fees.statement_downloaded",metadata:{studentId,format}});
  return new Response(bytes,{headers:{"Content-Type":format==="xlsx"?MIME_XLSX:"application/pdf","Content-Disposition":'attachment; filename="'+name+"."+format+'"',"Cache-Control":"private, no-store"}});
 }catch(e){return jsonError(e);}
}
