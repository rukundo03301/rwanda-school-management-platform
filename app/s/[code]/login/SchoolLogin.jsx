"use client";
import {useEffect,useState} from "react";
import {browserSupabase} from "../../../../lib/client.js";
import {studentLoginEmail} from "../../../../lib/school-roles.mjs";

export default function SchoolLogin({code,name,logo,color,unavailable,embedded=false}) {
 const [client,setClient]=useState(null);
 const [email,setEmail]=useState("");
 const [password,setPassword]=useState("");
 const [mode,setMode]=useState("login");
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState("");
 const [error,setError]=useState("");
 const [signedIn,setSignedIn]=useState(false);
 useEffect(()=>{
   const c=browserSupabase();setClient(c);
   if(!c)return;
   c.auth.getSession().then(({data})=>{
     if(data?.session)setSignedIn(true);
   });
 },[code]);
 async function submit(e){
   e.preventDefault();setBusy(true);setError("");setMessage("");
   try{
     if(!client)throw Error("School sign-in is not configured");
     if(mode==="forgot"){
if(!email.includes("@"))throw Error("Student ID passwords are reset by the school office. Ask your teacher or the school secretary.");
       const {error}=await client.auth.resetPasswordForEmail(email.trim(),{
         redirectTo:window.location.origin+"/s/"+code+"/reset-password"
       });
       if(error)throw error;
       setMessage("If the account exists, we have emailed recovery instructions.");
     } else {
       // A value without @ is a school-issued Student ID.
let loginEmail=email.trim();
if(!loginEmail.includes("@")){
// Parents sign in with their phone number: accept spaces and +250.
if(/^[+0-9 ]+$/.test(loginEmail)){loginEmail=loginEmail.replace(/\s+/g,"");if(loginEmail.startsWith("+250"))loginEmail="0"+loginEmail.slice(4);else if(loginEmail.startsWith("250")&&loginEmail.length===12)loginEmail="0"+loginEmail.slice(3);}
try{loginEmail=studentLoginEmail(code,loginEmail);}
catch{throw Error("Enter your email, Student ID or phone number exactly as the school gave it to you");}
}
const {data:signed,error}=await client.auth.signInWithPassword({email:loginEmail,password});
if(error)throw Error(error.message==="Invalid login credentials"?"The username and password do not match":error.message);
// A first or reset password from the school must be replaced before continuing.
window.location.assign("/s/"+code+(signed?.user?.user_metadata?.must_change_password===true?"/password":"/portal"));
     }
   }catch(e){setError(e.message||"Sign-in failed");}
   finally{setBusy(false);}
 }
 async function google(){
   setError("");setBusy(true);
   const {error}=await client.auth.signInWithOAuth({
     provider:"google",options:{redirectTo:window.location.origin+"/s/"+code+"/portal"}
   });
   if(error){setError(error.message);setBusy(false);}
 }
 const loginPanel=<section className="school-auth-panel"><div className="school-auth-card">
     <div className="row" style={{marginBottom:20}}>
       {logo?<img src={logo} alt={name+" official logo"} width="62" height="62" style={{objectFit:"contain"}}/>:<div className="site-icon">✦</div>}
       <div><strong>{name}</strong><div className="micro">Secure School Portal</div></div>
     </div>
     <h2>{mode==="login"?"Sign in to your school":"Reset your password"}</h2>
     {mode==="login"&&<p className="muted">Sign in with the account approved by your school. Your teacher, parent, student or administrative workspace is selected automatically from your verified membership.</p>}
     <p className="muted">Only people verified and invited by this school can access its private workspace.</p>
     {unavailable&&<div className="notice error">This school is currently unavailable. Contact its administrator.</div>}
     {error&&<div className="notice error">{error}</div>}
     {message&&<div className="notice ok">{message}</div>}
     {signedIn&&mode==="login"?<div className="notice info">
       <strong>You're already signed in.</strong>
       <p>Continue to your assigned school workspace, or sign out to use another account.</p>
       <div className="row"><button className="button" type="button" disabled={unavailable} onClick={()=>window.location.assign("/s/"+code+"/portal")}>Continue to my school workspace</button>
         <button className="button secondary" type="button" onClick={async()=>{await client.auth.signOut();setSignedIn(false);}}>Use another account</button></div>
     </div>:<form onSubmit={submit}>
       <label className="field">Email, Student ID or parent phone number<input className="input" required type="text" autoCapitalize="none" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)}/></label>
       {mode==="login"&&<label className="field">Password<input className="input" required type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)}/></label>}
       <button className="button" type="submit" disabled={!client||busy||unavailable} style={{width:"100%"}}>{busy?"Please wait…":mode==="login"?"Sign in to your school":"Email reset link"}</button>
     </form>}
     {mode==="login"&&!signedIn&&<>
       <div className="auth-divider"><span>or</span></div>
       <button className="button secondary" style={{width:"100%"}} disabled={!client||busy||unavailable} onClick={google}>Continue with Google</button>
     </>}
     <div className="auth-links">
       <button className="button flat" onClick={()=>{setMode(mode==="login"?"forgot":"login");setError("");setMessage("");}}>{mode==="login"?"Forgot password?":"Back to sign in"}</button>
     </div>
     <p className="micro" style={{marginTop:18}}>Your school administrator assigns and manages roles. A role cannot be selected or granted from this login page.</p>
   </div></section>;
 if(embedded)return <aside className="site-login-integrated" aria-label={"Sign in to "+name}>{loginPanel}</aside>;
 return <main className="school-auth" style={{"--school-color":/^#[0-9a-f]{6}$/i.test(color||"")?color:"#204a78"}}>
 <section className="school-auth-side"><div className="school-auth-hero">
     <span className="site-eyebrow">Your school. Your community.</span>
     <h1>{name}</h1><p>A private school workspace built around your institution's identity.</p>
     <a href={"/s/"+code}>Explore the school homepage</a>
   </div></section>
 {loginPanel}
 </main>;
}
