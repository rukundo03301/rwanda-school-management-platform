// School web addresses: <subdomain>.sfkgsn.com
export const SCHOOL_ROOT=(process.env.SCHOOL_ROOT_DOMAIN||"sfkgsn.com").toLowerCase();
export const RESERVED_SUBDOMAINS=new Set(["www","umurage","test","mail","api","app","admin","platform","static","assets","cdn","smtp","email","support","help","status","docs","blog","dev","staging"]);
export function validSubdomain(sub){
 return typeof sub==="string"&&/^[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])$/.test(sub)&&!RESERVED_SUBDOMAINS.has(sub);
}
export function schoolSubdomain(host){
 const h=String(host||"").toLowerCase().split(":")[0];
 if(!h.endsWith("."+SCHOOL_ROOT))return null;
 const sub=h.slice(0,-(SCHOOL_ROOT.length+1));
 return validSubdomain(sub)?sub:null;
}
export function schoolAddress(sub){return sub?"https://"+sub+"."+SCHOOL_ROOT:null;}
export function suggestSubdomain(name){
 const words=String(name||"").toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]/g," ").split(/\s+/).filter(w=>w&&!["school","the","of","and","ltd","primary","secondary"].includes(w));
 let s=(words.slice(0,2).join("")||"school").slice(0,30);
 if(s.length<3)s=(s+"school").slice(0,10);
 return validSubdomain(s)?s:s+"-school";
}
