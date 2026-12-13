import {ApiError} from "./platform-server.js";
// Sends one email for a school. The sender is always the authenticated subdomain
// noreply@mail.sfkgsn.com; the school's name is the display name.
// Transport, in order: MAIL_RELAY_URL + MAIL_RELAY_TOKEN (a small relay on the school's own server
// that hands the mail to Brevo), or BREVO_API_KEY (Brevo's HTTP API). With neither, email is off.
const FROM="noreply@mail.sfkgsn.com";
export const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
export function mailReady(env=process.env){return !!((env.MAIL_RELAY_URL&&env.MAIL_RELAY_TOKEN)||env.BREVO_API_KEY);}
export function validEmail(v){const s=String(v||"").trim().toLowerCase();if(s.length>254||!/^[^\s@<>()",;]+@[^\s@<>()",;]+\.[a-z]{2,}$/.test(s))throw new ApiError(400,"Enter a correct email address");return s;}

export async function sendMail({to,fromName,subject,html,text},env=process.env,fetcher=fetch){
 const name=String(fromName||"School").replace(/[\r\n"<>]/g,"").slice(0,70);
 if(env.MAIL_RELAY_URL&&env.MAIL_RELAY_TOKEN){
  const r=await fetcher(env.MAIL_RELAY_URL,{method:"POST",signal:AbortSignal.timeout(15000),headers:{"Content-Type":"application/json",Authorization:"Bearer "+env.MAIL_RELAY_TOKEN},
   body:JSON.stringify({from:{name,email:FROM},to,subject,html,text})});
  if(!r.ok)throw new ApiError(502,"The email could not be sent ("+r.status+"). Print or copy the card instead.");
  return {via:"relay"};
 }
 if(env.BREVO_API_KEY){
  const r=await fetcher("https://api.brevo.com/v3/smtp/email",{method:"POST",signal:AbortSignal.timeout(15000),headers:{"Content-Type":"application/json",accept:"application/json","api-key":env.BREVO_API_KEY},
   body:JSON.stringify({sender:{name,email:FROM},to:[{email:to}],subject,htmlContent:html,textContent:text})});
  if(!r.ok)throw new ApiError(502,"The email could not be sent ("+r.status+"). Print or copy the card instead.");
  return {via:"brevo"};
 }
 throw new ApiError(503,"Email is not switched on for the school yet. Print or copy the card instead.");
}

const ROLE_WORD={teacher:"teacher",staff:"staff member",parent:"parent",student:"student",admin:"principal"};
// The welcome email with the sign-in details and short first steps.
export function loginEmail({school,who,username,password,url,kind}){
 const role=ROLE_WORD[kind]||"";
 const subject="Welcome to "+school+": your sign-in details";
 const steps=["Open the link and type your username and password.","Choose your own new password when asked. Keep it secret.",
  kind==="parent"?"Open Fees to see bills and download statements, and Messages to read the school's notes.":kind==="student"?"Your lessons, homework and report cards are on your page.":"Your page shows what you can do at the school.",
  "Forgot your password? Ask the school office for a new one."];
 const text="Hello "+who+",\n\nWelcome"+(role?" to "+school+" as a "+role:" to "+school)+". Here are your sign-in details:\n\nSign in at: "+url+"\nUsername: "+username+(password?"\nPassword: "+password:"")+
  "\n\nFirst steps:\n"+steps.map((s,i)=>(i+1)+". "+s).join("\n")+"\n\n"+school;
 const html='<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:auto;color:#111827">'+
  '<div style="background:#204a78;color:#fff;padding:18px 22px;border-radius:12px 12px 0 0"><h2 style="margin:0;font-size:20px">'+esc(school)+'</h2></div>'+
  '<div style="border:1px solid #e5e7eb;border-top:0;padding:22px;border-radius:0 0 12px 12px">'+
  '<p>Hello <b>'+esc(who)+'</b>,</p><p>Welcome'+(role?" to "+esc(school)+" as a "+esc(role):" to "+esc(school))+'. Here are your sign-in details:</p>'+
  '<table style="background:#f3f4f6;border-radius:8px;padding:12px;width:100%"><tr><td style="color:#6b7280">Username</td><td><b style="font-family:monospace;font-size:16px">'+esc(username)+'</b></td></tr>'+
  (password?'<tr><td style="color:#6b7280">Password</td><td><b style="font-family:monospace;font-size:16px">'+esc(password)+'</b></td></tr>':'')+'</table>'+
  '<p style="text-align:center;margin:22px 0"><a href="'+esc(url)+'" style="background:#1d4ed8;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold">Sign in to '+esc(school)+'</a></p>'+
  '<p style="font-size:13px;color:#6b7280">Or open: '+esc(url)+'</p><p><b>First steps</b></p><ol>'+steps.map(s=>'<li>'+esc(s)+'</li>').join("")+'</ol>'+
  '<p style="font-size:12px;color:#9ca3af">You received this because '+esc(school)+' created a sign-in for you.</p></div></div>';
 return {subject,html,text};
}
