"use client";
import {browserSupabase} from "./client.js";
// Downloads a student's fee statement (PDF or Excel) with the signed-in person's own access.
export async function downloadStatement(code,studentId,format="pdf"){
 const c=browserSupabase();const {data:{session}}=await c.auth.getSession();
 if(!session)throw Error("Your sign-in has expired. Sign in again.");
 const r=await fetch("/api/school/"+code+"/statement?student="+encodeURIComponent(studentId)+"&format="+format,{cache:"no-store",headers:{Authorization:"Bearer "+session.access_token}});
 if(!r.ok){const j=await r.json().catch(()=>({}));throw Error(j.error||"The statement could not be made");}
 const blob=await r.blob();const name=(/filename="([^"]+)"/.exec(r.headers.get("Content-Disposition")||"")||[])[1]||"fee-statement."+format;
 const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();
 setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},2000);
}
