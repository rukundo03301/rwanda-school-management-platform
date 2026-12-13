"use client";
import {useState} from "react";
import {browserSupabase} from "../../lib/client.js";
// "Send these details by email": a welcome email with the username, password, sign-in link and first steps.
export default function EmailLogin({code,who,username,password,kind="staff",email=""}){
 const [to,setTo]=useState(email),[busy,setBusy]=useState(false),[note,setNote]=useState(null);
 async function send(e){e.preventDefault();setBusy(true);setNote(null);
  try{
   const {data:{session}}=await browserSupabase().auth.getSession();if(!session)throw Error("Your sign-in has expired. Sign in again.");
   const r=await fetch("/api/school/"+code+"/send-login",{method:"POST",cache:"no-store",headers:{Authorization:"Bearer "+session.access_token,"Content-Type":"application/json"},body:JSON.stringify({to,who,username,password,kind})});
   const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||"The email could not be sent");
   setNote({ok:true,text:"Sent to "+j.to+". It has the username, password, the sign-in link and first steps."});
  }catch(err){setNote({ok:false,text:err.message});}finally{setBusy(false);}}
 return <form className="no-print" onSubmit={send} style={{display:"grid",gap:6,margin:"10px 0",padding:10,border:"1px dashed #93c5fd",borderRadius:10,background:"#eff6ff"}}>
  <b style={{fontSize:14}}>Send these details by email</b>
  <div style={{display:"flex",gap:6,flexWrap:"wrap"}}><input className="input" style={{flex:1,minWidth:200}} type="email" required placeholder="Type their email address" value={to} onChange={e=>setTo(e.target.value)}/>
   <button className="button small" disabled={busy}>{busy?"Sending…":"Send"}</button></div>
  {note&&<small style={{color:note.ok?"#166534":"#b91c1c"}}>{note.text}</small>}
 </form>;
}
