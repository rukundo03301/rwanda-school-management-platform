import {ApiError} from "./platform-server.js";

// Extra admission details kept with each application (school_admission_applications.details):
// where the child comes from, what they apply for, the parents, notes and the documents they brought.
import {DOC_KINDS,RELATIONS} from "./admission-constants.mjs";
export {DOC_KINDS,RELATIONS};
export const DOC_TYPES={pdf:"application/pdf",png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",webp:"image/webp"};
export const DOC_MAX_BYTES=10*1024*1024;
export const DOC_LIMIT=12;
export const EXTRA_LIMIT=12;

const txt=(v,max)=>String(v??"").replace(/\s+/g," ").trim().slice(0,max);
const field=(v,label,max)=>{const s=String(v??"").replace(/\s+/g," ").trim();if(s.length>max)throw new ApiError(400,label+" is too long (up to "+max+" characters)");return s;};

// Rwandan numbers become 07XXXXXXXX. Numbers from abroad are kept as +<country><number>.
export function cleanPhone(v){
 const raw=String(v??"").replace(/[\s().-]/g,"");
 if(!raw)return "";
 let m=/^(?:\+?250|0)?(7[2389]\d{7})$/.exec(raw);
 if(m)return "0"+m[1];
 m=/^(?:\+|00)([1-9]\d{7,14})$/.exec(raw);
 if(m)return "+"+m[1];
 throw new ApiError(400,"Write the phone like 078 123 4567 (or +country code for a number abroad)");
}
export function cleanEmail(v,whose="the parent's"){
 const e=String(v??"").trim().toLowerCase();
 if(!e)return "";
 if(e.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))throw new ApiError(400,"Check "+whose+" email address");
 return e;
}

export function cleanDetails(input,{requireParent=true}={}){
 const b=input&&typeof input==="object"?input:{};
 const coming=b.coming==="transfer"?"transfer":"new";
 const p=b.previous&&typeof b.previous==="object"?b.previous:{};
 const previous=coming==="transfer"?{
  school:field(p.school,"Previous school",120),location:field(p.location,"Location of the previous school",120),
  level:field(p.level,"Class completed",40),section:field(p.section,"Section / combination",80),
  yearLeft:field(p.yearLeft,"Year left",20)
 }:null;
 if(previous&&!previous.school)throw new ApiError(400,"Write the name of the school the child is coming from");
 const a=b.applyingFor&&typeof b.applyingFor==="object"?b.applyingFor:{};
 const applyingFor={level:field(a.level,"Class applied for",40),section:field(a.section,"Section / combination applied for",80)};
 const list=Array.isArray(b.parents)?b.parents.slice(0,6):[];
 const parents=[];
 for(const x of list){
  if(!x||typeof x!=="object")continue;
  const name=field(x.name,"Parent name",90),phone=cleanPhone(x.phone),email=cleanEmail(x.email);
  if(!name&&!phone&&!email)continue;
  if(!name)throw new ApiError(400,"Write the name of each parent or guardian");
  const relationship=RELATIONS.some(r=>r[0]===x.relationship)?x.relationship:"guardian";
  parents.push({name,relationship,phone,email});
 }
 if(parents.length>4)throw new ApiError(400,"Add up to 4 parents or guardians");
 if(requireParent&&!parents.some(x=>x.phone))throw new ApiError(400,"Add at least one parent or guardian with a phone number");
 const notes=field(b.notes,"Notes",1000);
 // Additional information the school wants to keep: any label with its answer (religion, medical, boarding...).
 const extra=[];
 for(const x of Array.isArray(b.extra)?b.extra.slice(0,30):[]){
  if(!x||typeof x!=="object")continue;
  const label=field(x.label,"Information name",60),value=field(x.value,"Information",500);
  if(!label&&!value)continue;
  if(!label)throw new ApiError(400,"Give each additional information a name (for example Religion)");
  if(!value)throw new ApiError(400,"Write the answer for "+label);
  extra.push({label,value});
 }
 if(extra.length>EXTRA_LIMIT)throw new ApiError(400,"Add up to "+EXTRA_LIMIT+" pieces of additional information");
 const studentEmail=cleanEmail(b.studentEmail,"the student's");
 return {coming,previous,applyingFor,parents,notes,extra,studentEmail};
}

// Validates a document the office is about to upload; returns the stored name, type and extension.
export function docInput(body){
 const name=String(body?.fileName??"").split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f<>:"|?*]/g,"").trim().slice(-120);
 const ext=(/\.([A-Za-z0-9]{2,5})$/.exec(name)?.[1]||"").toLowerCase();
 if(!name||!DOC_TYPES[ext])throw new ApiError(400,"Upload a PDF or a photo (JPG, PNG, WebP)");
 if(String(body?.mimeType||"")!==DOC_TYPES[ext])throw new ApiError(400,"The file type does not match its name");
 const size=Number(body?.size);
 if(!Number.isInteger(size)||size<1||size>DOC_MAX_BYTES)throw new ApiError(400,"Each document must be under 10 MB");
 const kind=DOC_KINDS.some(k=>k[0]===body?.kind)?body.kind:"other";
 if(kind==="photo"&&ext==="pdf")throw new ApiError(400,"The student photo must be a picture (JPG, PNG or WebP)");
 const label=String(body?.label??"").replace(/\s+/g," ").trim();
 if(label.length>60)throw new ApiError(400,"The document name is too long (up to 60 characters)");
 return {name,ext,mime:DOC_TYPES[ext],size,kind,label};
}
export function docBytesOk(ext,b){
 const at=(i,...v)=>v.every((x,k)=>b[i+k]===x);
 if(ext==="pdf")return at(0,0x25,0x50,0x44,0x46);
 if(ext==="png")return at(0,0x89,0x50,0x4e,0x47);
 if(ext==="jpg"||ext==="jpeg")return at(0,0xff,0xd8,0xff);
 if(ext==="webp")return at(0,0x52,0x49,0x46,0x46)&&at(8,0x57,0x45,0x42,0x50);
 return false;
}

// Parents with a Rwandan mobile number, ready for school_student_contacts when the child is admitted.
export function contactsFromParents(parents){
 const rel=Object.fromEntries(RELATIONS);
 const seen=new Set(),out=[];
 for(const p of parents||[]){
  if(!/^07\d{8}$/.test(p?.phone||"")||seen.has(p.phone))continue;
  seen.add(p.phone);
  out.push({phone:p.phone,label:txt((rel[p.relationship]||"Parent")+" · "+p.name,60)});
 }
 return out;
}

// "2026-2027" → 1 Sep 2026 to 31 Jul 2027; "2027" → the calendar year.
export function yearDates(name){
 const n=String(name||"").trim();
 let m=/^(\d{4})\s*[-/–]\s*(\d{2}|\d{4})$/.exec(n);
 if(m){const a=+m[1],b=m[2].length===2?+(String(a).slice(0,2)+m[2]):+m[2];
  if(b===a+1)return {startsOn:a+"-09-01",endsOn:b+"-07-31"};}
 m=/^(\d{4})$/.exec(n);
 if(m)return {startsOn:m[1]+"-01-01",endsOn:m[1]+"-12-31"};
 return null;
}
