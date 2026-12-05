"use client";
import {useEffect,useState} from "react";
import {browserSupabase} from "../../lib/client.js";
import SignaturePad from "./SignaturePad.jsx";
import "./signature.css";

// Shown to staff until they save an e-signature, which every term report they sign uses.
export default function SignatureReminder({code}){
 const [missing,setMissing]=useState(false),[open,setOpen]=useState(false);
 const check=async()=>{try{const c=browserSupabase();const {data:{session}}=await c.auth.getSession();if(!session)return;
  const r=await fetch("/api/school/"+code+"/signature",{headers:{Authorization:"Bearer "+session.access_token},cache:"no-store"});
  if(!r.ok)return;const d=await r.json();setMissing(!d.signature);}catch{}};
 useEffect(()=>{check();},[code]);
 if(!missing&&!open)return null;
 return <>{missing&&<div className="sig-panel missing" role="status"><div><strong>Add your e-signature</strong><small>Term reports you submit are signed with it. It takes a few seconds: draw it with your finger or mouse, or type it.</small></div>
  <button type="button" className="button small" onClick={()=>setOpen(true)}>Set up my e-signature</button></div>}
  {open&&<SignaturePad code={code} onClose={()=>{setOpen(false);check();}} onSaved={check}/>}</>;
}
