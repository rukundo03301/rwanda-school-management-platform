"use client";
import {useEffect,useState} from "react";
import {usePathname} from "next/navigation";
import {browserSupabase} from "../../lib/client.js";
import {installViewAs,readViewAs,endViewAs} from "../../lib/view-as-client.js";
import {DashboardShell} from "./DashboardShell.jsx";
import {FRAMED_PAGES,PAGE_TITLE,ROLE_LABEL,primaryRole,portalNav,currentSegment} from "../../lib/portal-nav.mjs";

// Puts every module page (messages, report cards, fees, reports, admin...) inside the same
// header, sidebar and colours as the role dashboards. The role comes from the school-verified
// membership, and is remembered for ten minutes so moving between pages does not wait on the server.
const TTL=10*60*1000;
function cached(code,uid){
 try{const v=JSON.parse(sessionStorage.getItem("pf3:"+code+":"+uid)||"null");return v&&Date.now()-v.t<TTL?v:null;}catch{return null;}
}
export default function PortalFrame({code,children}){
 const path=usePathname(),seg=currentSegment(path);
 const framed=FRAMED_PAGES.includes(seg);
 installViewAs(code);
 const [info,setInfo]=useState(null),[user,setUser]=useState(null),[signedOut,setSignedOut]=useState(false),[va,setVa]=useState(null);
 useEffect(()=>{setVa(readViewAs(code));},[code]);
 useEffect(()=>{
  if(!framed)return;
  const c=browserSupabase();if(!c)return;
  let alive=true;
  c.auth.getSession().then(async({data})=>{
   const s=data.session;if(!alive)return;
   if(!s){setSignedOut(true);return;}
   setUser(s.user);
   const v=readViewAs(code),uid=v?"va-"+v.pass.slice(0,32):s.user.id;
   const hit=cached(code,uid);
   if(hit){setInfo(hit);return;}
   try{
    const r=await fetch("/api/school/"+code+"/access",{cache:"no-store",headers:{Authorization:"Bearer "+s.access_token}});
    if(!r.ok||!alive)return;
    const j=await r.json();
    const v={t:Date.now(),roles:j.roles||[],levels:j.levels||[],name:j.school?.name||"School",me:j.displayName||""};
    try{sessionStorage.setItem("pf3:"+code+":"+uid,JSON.stringify(v));}catch{}
    if(alive)setInfo(v);
   }catch{}
  });
  return()=>{alive=false;};
 },[framed,code]);
 const bar=va?<ViewAsBar va={va} code={code}/>:null;
 if(!framed)return bar?<>{bar}{children}</>:children;
 const role=primaryRole(info?.roles);
 const nav=signedOut?[{label:"Sign in",icon:"user",href:"/s/"+code+"/login"}]:role?portalNav(role,code,seg,info?.levels):[{label:"Loading…",icon:"home",href:"/s/"+code+"/portal"}];
 const signOut=va?()=>leaveViewAs(code):async()=>{const c=browserSupabase();try{await c?.auth.signOut();}catch{}try{sessionStorage.clear();}catch{}window.location.assign("/s/"+code+"/login");};
 return <DashboardShell code={code} school={{name:info?.name||"School portal",place:role?ROLE_LABEL[role]+" workspace":""}} title={PAGE_TITLE[seg]||"School"}
  nav={nav} user={{name:info?.me||va?.name||(user?.email||"Signed out").split("@")[0],role:role?ROLE_LABEL[role]:""}} onSignOut={signOut} portalHref={"/s/"+code+"/portal"}>
  {bar}<div className="pf-body">{children}</div></DashboardShell>;
}
const VA_LABEL={school_owner:"School owner",school_admin:"Administrator",teacher:"Teacher",staff:"Staff",parent:"Parent",student:"Student"};
function leaveViewAs(code){endViewAs(code);try{window.close();}catch{}setTimeout(()=>window.location.assign("/platform"),150);}
function ViewAsBar({va,code}){
 return <div role="status" style={{position:"sticky",top:0,zIndex:1000,display:"flex",gap:12,alignItems:"center",justifyContent:"center",flexWrap:"wrap",
  padding:"8px 14px",background:"#7c2d12",color:"#fff",fontSize:14,fontWeight:600}}>
  <span>Viewing as {va.name||"school member"} ({VA_LABEL[va.role]||va.role}). View only: changes are turned off.</span>
  <button type="button" onClick={()=>leaveViewAs(code)} style={{background:"#fff",color:"#7c2d12",border:0,borderRadius:6,padding:"4px 12px",fontWeight:700,cursor:"pointer"}}>Exit view</button>
 </div>;
}
