import {SCHOOL_ROOT} from "./school-host.mjs";

// Puts <sub>.sfkgsn.com live with no manual steps:
// 1. adds the address to the Vercel project (same branch as the platform),
// 2. writes Vercel's ownership TXT record into the sfkgsn.com zone at IONOS,
// 3. asks Vercel to verify. DNS can take a few minutes, so verify is retried later too.
// Needs VERCEL_API_TOKEN, VERCEL_PROJECT_ID (VERCEL_TEAM_ID, VERCEL_GIT_BRANCH optional)
// and IONOS_API_KEY ("prefix.secret"), or IONOS_API_PREFIX plus IONOS_API_SECRET. Without them the address is saved and reported as manual.
const V="https://api.vercel.com";
function vercelCfg(){
 const token=process.env.VERCEL_API_TOKEN,project=process.env.VERCEL_PROJECT_ID;
 if(!token||!project)return null;
 const team=process.env.VERCEL_TEAM_ID?"?teamId="+encodeURIComponent(process.env.VERCEL_TEAM_ID):"";
 return {token,project:encodeURIComponent(project),team,branch:process.env.VERCEL_GIT_BRANCH||process.env.VERCEL_GIT_COMMIT_REF||null};
}
async function vfetch(c,path,opts={}){
 const r=await fetch(V+path+c.team,{...opts,headers:{Authorization:"Bearer "+c.token,"Content-Type":"application/json"}});
 const j=await r.json().catch(()=>({}));
 return {ok:r.ok,status:r.status,j};
}
async function ionosAddTxt(name,value){
 const pre=process.env.IONOS_API_PREFIX,sec=process.env.IONOS_API_SECRET;
 const key=process.env.IONOS_API_KEY||(pre&&sec?pre+"."+sec:null);
 if(!key)return "no_ionos_key";
 const H={"X-API-Key":key,"Content-Type":"application/json",Accept:"application/json"};
 const zr=await fetch("https://api.hosting.ionos.com/dns/v1/zones",{headers:H});
 if(!zr.ok)return "ionos_zone_error";
 const zone=(await zr.json()).find(z=>z.name===SCHOOL_ROOT);
 if(!zone)return "ionos_zone_missing";
 const existing=await fetch("https://api.hosting.ionos.com/dns/v1/zones/"+zone.id+"?suffix="+encodeURIComponent(name)+"&recordType=TXT",{headers:H}).then(r=>r.ok?r.json():null).catch(()=>null);
 if(existing?.records?.some(r=>String(r.content).replace(/"/g,"")===value))return "exists";
 const r=await fetch("https://api.hosting.ionos.com/dns/v1/zones/"+zone.id+"/records",{method:"POST",headers:H,
  body:JSON.stringify([{name,type:"TXT",content:value,ttl:3600,disabled:false}])});
 return r.ok?"added":"ionos_write_error";
}
export async function verifySchoolDomain(sub){
 const c=vercelCfg();if(!c)return "manual";
 const host=sub+"."+SCHOOL_ROOT;
 const r=await vfetch(c,"/v9/projects/"+c.project+"/domains/"+host+"/verify",{method:"POST"});
 return r.ok&&r.j.verified?"live":"pending";
}
export async function registerSchoolDomain(sub){
 const c=vercelCfg();if(!c)return {hosting:"manual"};
 const host=sub+"."+SCHOOL_ROOT;
 let r=await vfetch(c,"/v10/projects/"+c.project+"/domains",{method:"POST",body:JSON.stringify({name:host,...(c.branch?{gitBranch:c.branch}:{})})});
 if(!r.ok&&r.j?.error?.code==="domain_already_in_use"){
  r=await vfetch(c,"/v9/projects/"+c.project+"/domains/"+host);
 }
 if(!r.ok)return {hosting:"failed",detail:r.j?.error?.code||String(r.status)};
 if(r.j.verified)return {hosting:"live"};
 let dns="none";
 for(const ch of r.j.verification||[]){
  if(ch.type==="TXT"&&ch.domain&&ch.domain.endsWith(SCHOOL_ROOT))dns=await ionosAddTxt(ch.domain,ch.value);
 }
 return {hosting:await verifySchoolDomain(sub),dns};
}
export async function removeSchoolDomain(sub){
 const c=vercelCfg();if(!c||!sub)return "manual";
 const r=await vfetch(c,"/v9/projects/"+c.project+"/domains/"+sub+"."+SCHOOL_ROOT,{method:"DELETE"});
 return r.ok?"removed":"failed";
}
