import {ApiError,checked} from "./platform-server.js";

// Staff e-signatures, kept in the private storage bucket "staff-signatures":
//   <school>/staff/<user>.json            the person's current signature (name, title, image file)
//   <school>/staff/<user>/<time>.png      every signature image ever saved, never overwritten
// Signing a term report copies a snapshot (name, title, image file, time) into the report's
// content.signatures, so a later change of signature never alters a report already signed.
export const SIGNATURE_MAX_CHARS=160000;
const BUCKET="staff-signatures";
const PNG_MAGIC=[0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a];

// Returns a clean signature record or an error message. Never trusts the browser's image.
export function cleanSignature(input){
 const b=input&&typeof input==="object"?input:{};
 const image=typeof b.image==="string"?b.image:"";
 if(!image.startsWith("data:image/png;base64,"))return {error:"Draw or type your signature first"};
 if(image.length>SIGNATURE_MAX_CHARS)return {error:"That signature image is too large. Clear it and sign again."};
 const raw=image.slice(22);
 if(!/^[A-Za-z0-9+/]+=*$/.test(raw))return {error:"That signature image could not be read"};
 const bytes=Buffer.from(raw,"base64");
 if(bytes.length<100||PNG_MAGIC.some((v,i)=>bytes[i]!==v))return {error:"That signature image could not be read"};
 const name=typeof b.name==="string"?b.name.replace(/\s+/g," ").trim():"";
 if(name.length<2||name.length>120)return {error:"Write the name to print under your signature"};
 const title=typeof b.title==="string"?b.title.replace(/\s+/g," ").trim().slice(0,80):"";
 const method=b.method==="type"?"type":"draw";
 return {value:{bytes,name,title,method}};
}

async function bucket(db){
 const {data}=await db.storage.getBucket(BUCKET);
 if(data)return;
 const {error}=await db.storage.createBucket(BUCKET,{public:false,fileSizeLimit:262144,allowedMimeTypes:["image/png","application/json"]});
 if(error&&!/exist/i.test(error.message||""))throw new ApiError(503,"Signature storage could not be prepared");
}
const pointer=(school,user)=>school+"/staff/"+user+".json";

export async function getStaffSignature(db,schoolId,userId){
 const {data,error}=await db.storage.from(BUCKET).download(pointer(schoolId,userId));
 if(error||!data)return null;
 try{const j=JSON.parse(await data.text());return j&&j.file&&j.name?j:null;}catch{return null;}
}
export async function saveStaffSignature(db,schoolId,userId,s){
 await bucket(db);
 const file=schoolId+"/staff/"+userId+"/"+Date.now()+".png";
 const up=await db.storage.from(BUCKET).upload(file,s.bytes,{contentType:"image/png",upsert:false});
 if(up.error)throw new ApiError(503,"Your signature could not be saved. Try again.");
 const rec={name:s.name,title:s.title,method:s.method,file,updatedAt:new Date().toISOString()};
 const p=await db.storage.from(BUCKET).upload(pointer(schoolId,userId),Buffer.from(JSON.stringify(rec)),{contentType:"application/json",upsert:true});
 if(p.error)throw new ApiError(503,"Your signature could not be saved. Try again.");
 return rec;
}
// Removes the current signature only. Images already used on reports stay, so those reports still print.
export async function removeStaffSignature(db,schoolId,userId){
 await db.storage.from(BUCKET).remove([pointer(schoolId,userId)]);
}
export async function signatureUrls(db,files,seconds=3600){
 const out=new Map(),list=[...new Set(files.filter(f=>typeof f==="string"&&f))];
 for(let i=0;i<list.length;i+=500){
  const {data}=await db.storage.from(BUCKET).createSignedUrls(list.slice(i,i+500),seconds);
  for(const x of data||[])if(x.signedUrl&&!x.error)out.set(x.path,x.signedUrl);
 }
 return out;
}

// Applies the signer's saved signature to a report.
// teacher: a teacher of the report's class, while it is a draft, returned or submitted.
// headteacher: someone the school allows to approve reports, while it waits for approval or is approved.
export async function signTermReport(db,school,reportId,as,user){
 const r=await checked(db.from("school_term_reports").select("id,class_id,status,content").eq("school_id",school.id).eq("id",reportId).maybeSingle());
 if(!r)throw new ApiError(404,"Report not found");
 const sig=await getStaffSignature(db,school.id,user.id);
 if(!sig)throw new ApiError(400,"Add your e-signature first");
 if(as==="teacher"){
  const ok=await checked(db.rpc("school_report_teacher_ok",{p_school:school.id,p_class:r.class_id,p_actor:user.id}));
  if(ok!==true)throw new ApiError(403,"Only a teacher of this class can sign as class teacher");
  if(!["draft","returned","submitted"].includes(r.status))throw new ApiError(409,"This report can no longer be signed by the class teacher");
 }else if(as==="headteacher"){
  const ok=await checked(db.rpc("school_report_allowed",{p_school:school.id,p_actor:user.id,p_permission:"reports.approve"}));
  if(ok!==true)throw new ApiError(403,"Only someone allowed to approve reports can sign as headteacher");
  if(!["submitted","reviewed","approved"].includes(r.status))throw new ApiError(409,"Only a report waiting for approval or approved can be signed by the headteacher");
 }else throw new ApiError(400,"Choose who is signing");
 const content=r.content&&typeof r.content==="object"?r.content:{};
 const snap={user_id:user.id,name:sig.name,title:sig.title,file:sig.file,signed_at:new Date().toISOString()};
 await checked(db.from("school_term_reports").update({content:{...content,signatures:{...(content.signatures||{}),[as]:snap}}})
  .eq("school_id",school.id).eq("id",r.id).eq("status",r.status).select("id").single());
 await checked(db.from("school_report_audit").insert({school_id:school.id,actor_id:user.id,event:"term_report.signed",resource_id:r.id,metadata:{as}}));
 return {id:r.id,signed_as:as};
}
export async function clearSignature(db,school,reportId,as){
 const r=await checked(db.from("school_term_reports").select("content").eq("school_id",school.id).eq("id",reportId).maybeSingle());
 if(!r?.content?.signatures?.[as])return;
 const sigs={...r.content.signatures};delete sigs[as];
 await checked(db.from("school_term_reports").update({content:{...r.content,signatures:sigs}}).eq("school_id",school.id).eq("id",reportId).select("id"));
}
// A parent or student signs a published report to confirm they have read it. The caller must
// already have checked that this person is the student or a verified guardian of the student.
export async function signPublishedReport(db,school,reportId,as,user,clean){
 if(!["parent","student"].includes(as))throw new ApiError(400,"Choose who is signing");
 const r=await checked(db.from("school_term_reports").select("id,status,content").eq("school_id",school.id).eq("id",reportId).maybeSingle());
 if(!r||r.status!=="published")throw new ApiError(404,"Report not found");
 const content=r.content&&typeof r.content==="object"?r.content:{};
 if(content.signatures?.[as])throw new ApiError(409,"This report is already signed");
 await bucket(db);
 const file=school.id+"/family/"+user.id+"/"+Date.now()+".png";
 const up=await db.storage.from(BUCKET).upload(file,clean.bytes,{contentType:"image/png",upsert:false});
 if(up.error)throw new ApiError(503,"Your signature could not be saved. Try again.");
 const snap={user_id:user.id,name:clean.name,title:as==="parent"?"Parent / Guardian":"Student",file,signed_at:new Date().toISOString()};
 await checked(db.from("school_term_reports").update({content:{...content,signatures:{...(content.signatures||{}),[as]:snap}}})
  .eq("school_id",school.id).eq("id",r.id).eq("status","published").select("id").single());
 await checked(db.from("school_report_audit").insert({school_id:school.id,actor_id:user.id,event:"term_report.signed",resource_id:r.id,metadata:{as}}));
 return {id:r.id,signed_as:as};
}
// Adds teacher_, headteacher_, parent_ and student_signature (each with a short-lived image link) to report rows.
export async function withSignatures(db,rows){
 const files=[];
 const ROLES=["teacher","headteacher","parent","student"];
 for(const r of rows)for(const k of ROLES)if(r?.content?.signatures?.[k]?.file)files.push(r.content.signatures[k].file);
 const urls=files.length?await signatureUrls(db,files):new Map();
 const view=s=>s&&urls.get(s.file)?{name:s.name,title:s.title,signed_at:s.signed_at,image:urls.get(s.file)}:null;
 return rows.map(r=>{const {signatures,...content}=r?.content||{};
  return {...r,content,teacher_signature:view(signatures?.teacher),headteacher_signature:view(signatures?.headteacher),
   parent_signature:view(signatures?.parent),student_signature:view(signatures?.student)};});
}
