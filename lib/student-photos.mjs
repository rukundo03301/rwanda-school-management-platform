import sharp from "sharp";
import {ApiError,checked} from "./platform-server.js";

// Imports student photos the school shared as Google Drive links (file name = student name).
// Each photo is matched to one student by name, resized, and kept in the private
// student-photos bucket under <school_id>/students/. Photos are only shown through
// short-lived signed links to people allowed to see that student.
const norm=s=>String(s||"").normalize("NFKD").replace(/[̀-ͯ]/g,"").toUpperCase().replace(/\.[A-Z0-9]{2,5}$/,"").replace(/['’`]/g,"").split(/[^A-Z0-9]+/).filter(Boolean);
const key=tokens=>[...tokens].sort().join(" ");

export async function importStudentPhotos(db,schoolId,items){
 if(!Array.isArray(items)||!items.length)throw new ApiError(400,"No photos to import");
 if(items.length>10)throw new ApiError(400,"Send at most 10 photos at a time");
 const students=await checked(db.from("school_students").select("id,first_name,last_name").eq("school_id",schoolId).limit(5000));
 const byKey=new Map();
 for(const s of students){const k=key(norm(s.last_name+" "+s.first_name));byKey.set(k,byKey.has(k)?"dup":s);}
 await ensurePhotoBucket(db);
 const out=[];
 for(const it of items){
  const file=String(it.file||"").slice(0,160),driveId=String(it.driveId||"");
  if(!/^[A-Za-z0-9_-]{10,80}$/.test(driveId)){out.push({file,status:"bad_link"});continue;}
  let hit=byKey.get(key(norm(file)));
  if(!hit){
   const ft=norm(file);
   const cands=students.filter(s=>{const st=norm(s.last_name+" "+s.first_name);return st.length>=2&&st.every(t=>ft.includes(t))||ft.length>=2&&ft.every(t=>st.includes(t));});
   hit=cands.length===1?cands[0]:(cands.length>1?"dup":null);
  }
  if(!hit){out.push({file,status:"no_match"});continue;}
  if(hit==="dup"){out.push({file,status:"several_matches"});continue;}
  try{
   const r=await fetch("https://drive.usercontent.google.com/download?id="+encodeURIComponent(driveId)+"&export=download&confirm=t",{redirect:"follow"});
   const type=r.headers.get("content-type")||"";
   if(!r.ok||!type.startsWith("image/")){out.push({file,status:"not_shared",studentId:hit.id});continue;}
   const buf=Buffer.from(await r.arrayBuffer());
   if(buf.length>25*1024*1024){out.push({file,status:"too_large",studentId:hit.id});continue;}
   const jpg=await sharp(buf,{failOn:"none"}).rotate().resize(600,750,{fit:"cover",position:"attention"}).jpeg({quality:82,mozjpeg:true}).toBuffer();
   const path=schoolId+"/students/"+hit.id+".jpg";
   const {error}=await db.storage.from("student-photos").upload(path,jpg,{contentType:"image/jpeg",upsert:true});
   if(error){out.push({file,status:"store_failed",studentId:hit.id});continue;}
   out.push({file,status:"saved",studentId:hit.id,student:hit.last_name+" "+hit.first_name});
  }catch{out.push({file,status:"fetch_failed",studentId:hit.id});}
 }
 return out;
}

async function ensurePhotoBucket(db){
 const {data:bucket}=await db.storage.getBucket("student-photos");
 if(!bucket){
  const {error}=await db.storage.createBucket("student-photos",{public:false,fileSizeLimit:1048576,allowedMimeTypes:["image/jpeg"]});
  if(error&&!/exist/i.test(error.message||""))throw new ApiError(503,"Photo storage could not be prepared");
 }
}

/** A passport photo the school office took or chose for one student: cropped to 600x750 and saved privately. */
export async function saveStudentPhoto(db,schoolId,studentId,dataUrl){
 const m=/^data:image\/(jpeg|png|webp|heic|heif);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl||""));
 if(!m)throw new ApiError(400,"Choose a photo (JPG or PNG)");
 const buf=Buffer.from(m[2],"base64");
 if(buf.length<2000)throw new ApiError(400,"This photo is too small");
 if(buf.length>4*1024*1024)throw new ApiError(400,"This photo is too large. Choose a smaller one.");
 let jpg;
 try{jpg=await sharp(buf,{failOn:"none"}).rotate().resize(600,750,{fit:"cover",position:"attention"}).jpeg({quality:82,mozjpeg:true}).toBuffer();}
 catch{throw new ApiError(400,"This file is not a photo we can read");}
 await ensurePhotoBucket(db);
 const {error}=await db.storage.from("student-photos").upload(schoolId+"/students/"+studentId+".jpg",jpg,{contentType:"image/jpeg",upsert:true});
 if(error)throw new ApiError(503,"The photo could not be saved. Try again.");
 return {bytes:jpg.length};
}
export async function removeStudentPhoto(db,schoolId,studentId){
 const {error}=await db.storage.from("student-photos").remove([schoolId+"/students/"+studentId+".jpg"]);
 if(error)throw new ApiError(503,"The photo could not be removed. Try again.");
 return {removed:true};
}
