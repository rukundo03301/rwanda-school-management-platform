import {cache} from "react";
import {clients} from "./platform-server.js";

// The school's browser and phone icons from its brand kit (school-branding/<school>/app-icon-*.webp).
// Falls back to the published logo. Returns null for unknown or hidden schools.
export const schoolIcons=cache(async(code)=>{
 if(typeof code!=="string"||!/^RW-SCH-\d{6,16}$/.test(code))return null;
 try{
  const {db}=clients();
  const {data:school}=await db.from("platform_schools").select("id,name,status").eq("school_code",code).maybeSingle();
  if(!school||school.status!=="active")return null;
  const base=(process.env.NEXT_PUBLIC_SUPABASE_URL||"").replace(/\/$/,"")+"/storage/v1/object/public/school-branding/";
  // App icons are saved at fixed names by the platform upload (kind "icon").
  const icon=n=>base+school.id+"/app-icon-"+n+".webp";
  let has=false;
  try{const r=await fetch(icon("512"),{method:"HEAD",next:{revalidate:300}});has=r.ok;}catch{}
  if(has)return {name:school.name,icon:[{url:icon("32"),sizes:"32x32",type:"image/webp"},{url:icon("512"),sizes:"512x512",type:"image/webp"}],apple:icon("180")};
  const {data:site}=await db.from("platform_school_sites").select("logo_url,is_published").eq("school_id",school.id).maybeSingle();
  if(site?.is_published&&site.logo_url)return {name:school.name,icon:site.logo_url,apple:site.logo_url};
  return {name:school.name};
 }catch{return null;}
});
export async function schoolIconMetadata(code){
 const b=await schoolIcons(code);
 return b?.icon?{icons:{icon:b.icon,apple:b.apple}}:{};
}
