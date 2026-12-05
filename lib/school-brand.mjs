import {cache} from "react";
import {clients} from "./platform-server.js";

// The school's browser and phone icons, from its brand kit (school-branding/<school>/brand.json).
// Falls back to the published logo. Returns null for unknown or hidden schools.
export const schoolIcons=cache(async(code)=>{
 if(typeof code!=="string"||!/^RW-SCH-\d{6,16}$/.test(code))return null;
 try{
  const {db}=clients();
  const {data:school}=await db.from("platform_schools").select("id,name,status").eq("school_code",code).maybeSingle();
  if(!school||school.status!=="active")return null;
  const base=(process.env.NEXT_PUBLIC_SUPABASE_URL||"").replace(/\/$/,"")+"/storage/v1/object/public/school-branding/";
  let icons=null;
  try{const r=await fetch(base+school.id+"/brand.json",{next:{revalidate:300}});if(r.ok)icons=(await r.json())?.icons||null;}catch{}
  const ok=u=>typeof u==="string"&&u.startsWith(base+school.id+"/");
  if(icons&&ok(icons["512"]))return {name:school.name,icon:[{url:icons["32"]&&ok(icons["32"])?icons["32"]:icons["512"],sizes:"32x32"},{url:icons["512"],sizes:"512x512"}],apple:ok(icons["180"])?icons["180"]:icons["512"]};
  const {data:site}=await db.from("platform_school_sites").select("logo_url,is_published").eq("school_id",school.id).maybeSingle();
  if(site?.is_published&&site.logo_url)return {name:school.name,icon:site.logo_url,apple:site.logo_url};
  return {name:school.name};
 }catch{return null;}
});
export async function schoolIconMetadata(code){
 const b=await schoolIcons(code);
 return b?.icon?{icons:{icon:b.icon,apple:b.apple}}:{};
}
