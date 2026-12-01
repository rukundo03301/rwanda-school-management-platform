import {NextResponse} from "next/server";
import {schoolSubdomain} from "./lib/school-host.mjs";

// Each school has its own address, <subdomain>.sfkgsn.com. This maps that address to the
// school's pages, so stfrancis.sfkgsn.com shows St Francis and /login is its own sign-in.
import {SCHOOL_ROOT} from "./lib/school-host.mjs";
const ROOT=SCHOOL_ROOT;
const MAIN=(process.env.APP_PUBLIC_URL||"https://umurage."+ROOT).replace(/\/$/,"");
const cache=new Map();const TTL=5*60*1000;

async function schoolCode(sub){
 const hit=cache.get(sub);if(hit&&Date.now()-hit.t<TTL)return hit.code;
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SECRET_KEY;
 if(!url||!key)return null;
 try{
  const r=await fetch(url+"/rest/v1/platform_schools?select=school_code&subdomain=eq."+encodeURIComponent(sub)+"&limit=1",
   {headers:{apikey:key,Authorization:"Bearer "+key},cache:"no-store"});
  const rows=r.ok?await r.json():[];
  const code=rows?.[0]?.school_code||null;
  cache.set(sub,{code,t:Date.now()});
  return code;
 }catch{return null;}
}

export async function proxy(request){
 const sub=schoolSubdomain(request.headers.get("host"));
 if(!sub)return NextResponse.next();
 const {pathname,search}=request.nextUrl;
 if(pathname.startsWith("/api/"))return NextResponse.next();
 const code=await schoolCode(sub);
 if(!code)return NextResponse.redirect(MAIN+"/",307);
 if(pathname==="/platform"||pathname.startsWith("/platform/"))return NextResponse.redirect(MAIN+pathname+search,307);
 const m=pathname.match(/^\/s\/(RW-SCH-\d{6,16})(\/.*)?$/);
 if(m){
  // Another school's pages are not served from this school's address.
  if(m[1]!==code)return NextResponse.redirect(MAIN+pathname+search,307);
  return NextResponse.next();
 }
 const url=request.nextUrl.clone();
 url.pathname="/s/"+code+(pathname==="/"?"":pathname);
 return NextResponse.rewrite(url);
}

export const config={
 matcher:["/((?!_next/|favicon\\.ico|robots\\.txt|sitemap\\.xml|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|css|js|map|txt|woff2?)$).*)"]
};
