"use client";
import {useEffect,useState} from "react";
import {browserSupabase} from "../../../lib/client.js";
// Shown only to the signed-in owner of this school (the server checks). Visitors never see it.
export default function EditSite({code}){
 const [mine,setMine]=useState(false);
 useEffect(()=>{let live=true;(async()=>{
  const c=browserSupabase();if(!c)return;
  const {data:{session}}=await c.auth.getSession();if(!session)return;
  const r=await fetch("/api/school/"+code,{cache:"no-store",headers:{Authorization:"Bearer "+session.access_token}});
  if(live&&r.ok)setMine((await r.json().catch(()=>({}))).role==="school_owner");
 })().catch(()=>{});return()=>{live=false;};},[code]);
 if(!mine)return null;
 return <div className="site-announcement">You are the owner of this school. <a href={"/s/"+code+"/settings?section=homepage"} style={{color:"inherit",fontWeight:700,textDecoration:"underline"}}>Edit this website</a></div>;
}
