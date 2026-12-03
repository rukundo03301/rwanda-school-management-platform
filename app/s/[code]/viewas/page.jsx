"use client";
import {useEffect,useState} from "react";
import {useParams} from "next/navigation";
import {saveViewAs} from "../../../../lib/view-as-client.js";

// Landing page for the platform owner's "View as" link. The pass arrives in the URL hash
// (never sent to the server), is kept only in this tab, then the member's workspace opens.
export default function ViewAsStart(){
 const {code}=useParams();
 const [err,setErr]=useState("");
 useEffect(()=>{
  try{
   const v=JSON.parse(decodeURIComponent(window.location.hash.slice(1)||""));
   if(!v?.pass||!v?.path||!String(v.path).startsWith("/s/"+code+"/"))throw Error();
   saveViewAs(code,v);
   history.replaceState(null,"",window.location.pathname);
   window.location.replace(v.path);
  }catch{setErr("This View as link is not valid. Open it again from the platform console.");}
 },[code]);
 return <main style={{padding:40,fontFamily:"system-ui"}}>{err||"Opening the member's view…"}</main>;
}
