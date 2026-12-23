"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import EmailLogin from "../../../ui/EmailLogin.jsx";
import {browserSupabase} from "../../../../lib/client.js";
import {SCHOOL_ADMIN_ACTIONS} from "../../../../lib/school-admin-permissions.mjs";
import {ADMISSIONS_ACTIONS} from "../../../../lib/school-admissions-permissions.mjs";
import {BASE_ROLES,POSITION_CATALOG,REPORT_WORKFLOW,FINANCE_SWITCHES,COMMS_SWITCHES,roleLabel} from "../../../../lib/school-custom-roles.mjs";
import {listedTwice,nameKey} from "../../../../lib/same-name.mjs";
const LEVEL_NAME={nursery:"Nursery",primary:"Primary",secondary:"Secondary",tvet:"TSS",private:"Private candidates",university:"University"};

const SECTIONS=[
 {id:"overview",name:"Overview",icon:"◫"},
 {id:"team",name:"People & Access",icon:"♙"},
 {id:"academics",name:"Academic Setup",icon:"▤"},
 {id:"activity",name:"School Activity",icon:"◷"}
];
const DATE=(v)=>v?new Date(v).toLocaleDateString("en-RW",{timeZone:"Africa/Kigali",year:"numeric",month:"short",day:"numeric"}):"—";
function Dialog({title,close,children}){
 return <div className="school-admin-modal-wrap" role="presentation" onClick={e=>{if(e.target===e.currentTarget)close();}}>
   <div role="dialog" aria-modal="true" aria-label={title} className="school-admin-modal">
     <div className="row" style={{justifyContent:"space-between",alignItems:"center",marginBottom:16}}>
       <h2>{title}</h2><button className="button secondary small" onClick={close} aria-label="Close">✕</button>
     </div>{children}
   </div>
 </div>;
}
function Field({label,children}){return <label className="field" style={{marginBottom:15}}><strong>{label}</strong>{children}</label>}
function Empty({name,hint}){return <div className="school-admin-empty"><strong>{name}</strong><p>{hint}</p></div>}
function Permissions({value,onChange,disabled=false}) {
 return <div className="table-wrap"><table><thead>
   <tr><th>Module</th><th>Permission</th><th style={{textAlign:"center"}}>Access</th></tr>
 </thead><tbody>{SCHOOL_ADMIN_ACTIONS.map(p=><tr key={p.id}>
   <td><small>{p.group}</small></td>
   <td><strong>{p.title}</strong><div className="micro">{p.id}</div></td>
   <td><label className="switch">
     <input type="checkbox" role="switch" disabled={disabled} checked={value.includes(p.id)}
       aria-label={"Allow "+p.title}
       onChange={e=>onChange(p.id,e.target.checked)}/>
     <span className="switch-track" aria-hidden="true"/>
   </label></td></tr>)}</tbody></table></div>;
}
// Every area one person can be given, and which account types each area works for.
const ACCESS_AREAS=[
 {key:"admin",label:"School management (staff list, classes, subjects, activity)",items:SCHOOL_ADMIN_ACTIONS,admin:true},
 {key:"admissions",label:"Students, admissions and families",items:ADMISSIONS_ACTIONS,admin:true},
 {key:"finance",label:"Money: fees, bills, payments, expenses",items:FINANCE_SWITCHES,money:true},
 {key:"comms",label:"Announcements and timetables",items:COMMS_SWITCHES,admin:true},
 {key:"reports",label:"Report cards",items:REPORT_WORKFLOW}];
function accessForm(team,m){
 const rows=team.filter(x=>x.auth_user_id===m.auth_user_id&&x.active);
 const adminRow=rows.find(x=>x.role==="school_admin"),a=m.access||{};
 return {member:m,isAdmin:!!adminRow,money:rows.some(x=>x.role==="school_admin"||x.role==="staff"),
  admin:[...(adminRow?.permissions||[])],admissions:[...(a.admissions||[])],finance:[...(a.finance||[])],comms:[...(a.comms||[])],reports:[...(a.reports||[])],reason:""};
}
function Checks({items,value,onChange,label}){
 return <fieldset className="role-checks"><legend>{label}</legend>{items.map(p=><label key={p.id} className="role-check">
  <input type="checkbox" checked={(value||[]).includes(p.id)} onChange={e=>onChange(e.target.checked?[...(value||[]),p.id]:(value||[]).filter(x=>x!==p.id))}/>
  <span>{p.title||p.label}</span></label>)}</fieldset>;
}
const ADMIN_TITLE=Object.fromEntries([...SCHOOL_ADMIN_ACTIONS.map(a=>[a.id,a.title]),...ADMISSIONS_ACTIONS.map(a=>[a.id,a.label]),...REPORT_WORKFLOW.map(a=>[a.id,a.label])]);
function roleSummary(r){const all=[...(r.adminPermissions||[]),...(r.admissionsPermissions||[]),...(r.reportPermissions||[])];
 return all.length?all.map(x=>ADMIN_TITLE[x]||x).join(" · "):"Sign-in and their own workspace only";}
function Metric({title,value,description,onClick,href}){
 const body=<><small>{title}</small><strong>{value}</strong><span>{description}</span></>;
 if(href)return <a className="school-admin-metric clickable" href={href}>{body}</a>;
 if(onClick)return <button type="button" className="school-admin-metric clickable" onClick={onClick}>{body}</button>;
 return <div className="school-admin-metric">{body}</div>;}

// Every position a school uses, grouped by account type: the school's own roles first, then the standard
// list. Picking a position from another group also changes the person's account type.
const GROUPS=[["school_admin","Leadership & administration"],["teacher","Teaching"],["staff","Support staff"]];
// Turns a Position choice ("base:teacher", "role:<id>", "cat:Matron") into its account type and job role.
function decodePosition(v,roles){
 const [kind,...rest]=(v||"").split(":");const val=rest.join(":");
 if(kind==="role"){const r=roles.find(x=>x.id===val);return r?{role:r.baseRole,customRoleId:r.id,label:r.name}:null;}
 if(kind==="cat"){const p=POSITION_CATALOG.find(x=>x.name===val);return p?{role:p.baseRole,position:p.name,label:p.name,description:p.description}:null;}
 if(kind==="base"&&["school_admin","teacher","staff"].includes(val))return {role:val,label:roleLabel(val)};
 return null;
}
function PositionGroups({roles,bases,owner}){
 const have=new Set(roles.map(r=>r.name.toLowerCase()));
 return GROUPS.filter(([k])=>bases.includes(k)).map(([k,l])=><optgroup key={k} label={l+" · "+roleLabel(k)+" account"}>
  <option value={"base:"+k}>{roleLabel(k)} (no job role)</option>
  {owner&&roles.filter(r=>r.baseRole===k).map(r=><option key={r.id} value={"role:"+r.id}>{r.name}</option>)}
  {owner&&POSITION_CATALOG.filter(p=>p.baseRole===k&&!have.has(p.name.toLowerCase())).map(p=><option key={p.name} value={"cat:"+p.name}>{p.name}</option>)}
 </optgroup>);
}
// One place to add anyone who works at the school: name, position, and how they sign in.
function AddStaff({form,setForm,roles,owner,busy,onSubmit,onNewRole}){
 const pick=decodePosition(form.position,roles);
 const byEmail=form.signIn==="email";
 return <form onSubmit={e=>{e.preventDefault();if(pick)onSubmit(pick);}}>
  <ol className="add-staff-steps"><li className={form.firstName?"done":""}>Name</li><li className={pick?"done":""}>Position</li><li>Sign-in</li></ol>
  <div className="row" style={{gap:12,alignItems:"flex-start"}}>
   <div style={{flex:1,minWidth:160}}><Field label="First name"><input className="input" required maxLength={60} value={form.firstName||""} onChange={e=>setForm({...form,firstName:e.target.value})}/></Field></div>
   <div style={{flex:1,minWidth:160}}><Field label="Last name"><input className="input" required maxLength={60} value={form.lastName||""} onChange={e=>setForm({...form,lastName:e.target.value})}/></Field></div>
  </div>
  <Field label="Position"><select className="input" required value={form.position||""} onChange={e=>{if(e.target.value==="custom"){onNewRole();return;}setForm({...form,position:e.target.value,permissions:[]});}}>
   <option value="" disabled>Choose what they do at the school…</option>
   <PositionGroups roles={roles} bases={owner?["school_admin","teacher","staff"]:["teacher","staff"]} owner={owner}/>
   {owner&&<optgroup label="Not in the list?"><option value="custom">+ Create a new custom role…</option></optgroup>}
  </select></Field>
  {pick&&<p className="micro">{pick.description||roles.find(r=>r.id===pick.customRoleId)?.description||""} Account: <strong>{roleLabel(pick.role)}</strong>.</p>}
  {pick?.role==="school_admin"&&!pick.customRoleId&&!pick.position&&<><h3>What this administrator can do</h3>
   <Permissions value={form.permissions||[]} onChange={(permission,on)=>setForm({...form,permissions:on?[...(form.permissions||[]),permission]:(form.permissions||[]).filter(x=>x!==permission)})}/></>}
  <Field label="How will they sign in?"><div className="add-staff-signin">
   <label><input type="radio" name="signin" checked={!byEmail} onChange={()=>setForm({...form,signIn:"login"})}/>
    <span><strong>Username and password</strong><small>No email needed. We make them now and show them to you once, to give to the person.</small></span></label>
   <label><input type="radio" name="signin" checked={byEmail} onChange={()=>setForm({...form,signIn:"email"})}/>
    <span><strong>Invitation to their email</strong><small>They get an email and choose their own password.</small></span></label>
  </div></Field>
  {byEmail&&<Field label="Their email"><input className="input" required type="email" autoComplete="off" value={form.email||""} onChange={e=>setForm({...form,email:e.target.value})}/></Field>}
  <button className="button" type="submit" disabled={busy||!pick}>{busy?"Adding…":byEmail?"Add and send invitation":"Add and make their login"}</button>
 </form>;
}
function PositionPicker({member,self,roles,value,busy,keepTeaching,onChange,onKeepTeaching,onSave,onEditSwitches,onRevoke}){
 const have=new Set(roles.map(r=>r.name.toLowerCase()));
 const [kind,...rest]=(value||"").split(":");const val=rest.join(":");
 const target=kind==="role"?roles.find(r=>r.id===val)?.baseRole:kind==="cat"?POSITION_CATALOG.find(p=>p.name===val)?.baseRole:kind==="base"?val:member.role;
 const changes=target&&target!==member.role;
 const unchanged=(value||"")===(member.customRoleId?"role:"+member.customRoleId:"");
 return <form onSubmit={e=>{e.preventDefault();onSave();}}>
  <Field label="Position"><select className="input" value={value||""} onChange={e=>onChange(e.target.value)}>
   <option value="">{member.customRoleId?"No job role":"None"} ({roleLabel(member.role)})</option>
   {GROUPS.map(([k,l])=><optgroup key={k} label={l+" · "+roleLabel(k)+" account"}>
     {k!==member.role&&<option value={"base:"+k}>{roleLabel(k)}, no job role</option>}
     {roles.filter(r=>r.baseRole===k).map(r=><option key={r.id} value={"role:"+r.id}>{r.name}</option>)}
     {POSITION_CATALOG.filter(p=>p.baseRole===k&&!have.has(p.name.toLowerCase())).map(p=><option key={p.name} value={"cat:"+p.name}>{p.name}</option>)}
   </optgroup>)}
   <optgroup label="Not in the list?"><option value="custom">+ Create a new custom role…</option></optgroup>
  </select></Field>
  {kind==="cat"&&<p className="micro">{POSITION_CATALOG.find(p=>p.name===val)?.description} This role will be added to your school roles; you can change what it can do later.</p>}
  {kind==="role"&&<p className="micro">{roles.find(r=>r.id===val)?.description||""}</p>}
  {changes&&!self&&<div className="notice info">This changes their account from <strong>{roleLabel(member.role)}</strong> to <strong>{roleLabel(target)}</strong>. Their sign-in stays the same.</div>}
  {changes&&self&&<div className="notice info">You will also get a <strong>{roleLabel(target)}</strong> account. Your current access stays.</div>}
  {changes&&!self&&member.role==="teacher"&&<label className="row" style={{gap:8,margin:"8px 0"}}><input type="checkbox" checked={keepTeaching} onChange={e=>onKeepTeaching(e.target.checked)}/>
   <span>They still teach classes (keep their Teacher access too)</span></label>}
  <div className="row">
   <button className="button" type="submit" disabled={busy||unchanged}>{busy?"Saving…":"Save position"}</button>
   {onEditSwitches&&!self&&<button type="button" className="button secondary" onClick={onEditSwitches}>Edit access</button>}
   {onRevoke&&!self&&<button type="button" className="button secondary danger" onClick={onRevoke}>Revoke access</button>}
  </div>
 </form>;
}

export default function SchoolAdmin({code}){
 const [client,setClient]=useState(null);
 const [session,setSession]=useState(null);
 const [authReady,setAuthReady]=useState(false);
 const [data,setData]=useState(null);
 const [busy,setBusy]=useState(false);
 const [loading,setLoading]=useState(true);
 const [tab,setTab]=useState("overview");
 const [modal,setModal]=useState(null);
 const [form,setForm]=useState({});
 const [message,setMessage]=useState("");
 const [onlyName,setOnlyName]=useState("");
 const [error,setError]=useState("");

 useEffect(()=>{
   const c=browserSupabase();setClient(c);
   if(!c){setAuthReady(true);setLoading(false);return;}
   let alive=true;
   c.auth.getSession().then(({data})=>{if(alive){setSession(data?.session||null);setAuthReady(true);}});
   const {data:{subscription}}=c.auth.onAuthStateChange((_event,s)=>{if(alive)setSession(s);});
   return ()=>{alive=false;subscription.unsubscribe();};
 },[]);
 const call=useCallback(async(body)=>{
   if(!client)throw new Error("School authentication is not configured");
   const {data:{session:s}}=await client.auth.getSession();
   if(!s)throw new Error("Sign in to your school again");
   const response=await fetch("/api/school/"+code+"/admin",{
     method:body?"POST":"GET",
     headers:{"Authorization":"Bearer "+s.access_token,
       ...(body?{"Content-Type":"application/json"}:{})},
     ...(body?{body:JSON.stringify(body)}:{}),
     cache:"no-store"
   });
   const result=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(result.error||"Unable to access school management");
   return result;
 },[client,code]);
 const reload=useCallback(async()=>{
   setLoading(true);setError("");
   try{const res=await call();setData(res);}
   catch(e){setError(e.message);}
   finally{setLoading(false);}
 },[call]);
 useEffect(()=>{if(!authReady)return;if(!session){setLoading(false);setData(null);return;}reload();},[authReady,session?.user?.id,reload]);
 const allowed=(permission)=>!!data?.actor?.isOwner||!!data?.actor?.permissions?.includes(permission);
 // Deep links from the dashboard: /admin?tab=team&role=teacher opens that role's people.
 const deepLinked=useRef(false);
 useEffect(()=>{
  if(deepLinked.current||!data||typeof window==="undefined")return;deepLinked.current=true;
  const q=new URLSearchParams(window.location.search),t=q.get("tab"),r=q.get("role");
  if(["overview","team","academics","activity"].includes(t))setTab(t);
  const base=BASE_ROLES.find(([k])=>k===r);
  const who=t==="team"&&q.get("person")?data.team.filter(m=>m.auth_user_id===q.get("person")&&m.active):[];
  const one=who.find(m=>m.role==="school_owner")||who[0];
  if(one&&q.get("do")==="remove"&&one.role!=="school_owner"&&one.auth_user_id!==data.actor?.id&&(data.actor?.isOwner||data.actor?.permissions?.includes("people.manage")))open("revoke",{member:one,what:"all",reason:""});
  else if(one)open("person",{member:one,customRoleId:one.customRoleId||""});
  else if(t==="team"&&base)open("roleMembers",{baseRole:base[0],roleName:base[1]});
  else if(t==="team"&&q.get("add")==="1"&&(data.actor?.isOwner||data.actor?.permissions?.includes("people.invite")))open("add",{signIn:"login",permissions:[]});
 },[data]);
 function showRole(k){const base=BASE_ROLES.find(([x])=>x===k);setTab("team");open("roleMembers",{baseRole:k,roleName:base?.[1]||k});}
 function open(name,payload={}){setModal(name);setForm(payload);setMessage("");setError("");}
 // Create a role from a person's popup, then give it to that person in the same step.
 async function roleThenAssign(roleBody,member){
   setBusy(true);setError("");setMessage("");
   try{
     const made=await call(roleBody);
     await call({action:"member.position",userId:member.auth_user_id,fromRole:member.role,customRoleId:made.result.id});
     setModal(null);setForm({});setMessage("Role created and given to "+(member.name||member.email||"the person")+".");
     await reload();
   }catch(e){setError(e.message);}
   finally{setBusy(false);}
 }
 // Create a role from the "Add a staff member" dialog, then go back to it with that role chosen.
 async function roleThenAdd(roleBody,saved){
   setBusy(true);setError("");
   try{const made=await call(roleBody);await reload();setModal("add");setForm({...saved,position:"role:"+made.result.id});}
   catch(e){setError(e.message);}
   finally{setBusy(false);}
 }
 async function act(body){
   setBusy(true);setError("");setMessage("");
   try{
     const response=await call(body);
     setModal(null);setForm({});
     setMessage(body.action==="role.suggested"?"Suggested roles added. Open any role to change it.":body.action==="role.save"?"Role saved. Everyone holding it has the updated access.":body.action==="member.remove"?"Removed from the school."+(response.result?.classes?" "+response.result.classes+" of their classes or subjects now need a teacher.":"")+(response.result?.signInBlocked===false?" Their sign-in could not be blocked, but they can no longer open this school.":""):body.action==="member.customRole"||body.action==="member.position"?"Position saved and access applied.":body.action==="member.invite"?
       "Invitation saved. "+(response.result?.mailStatus==="provider_accepted"?
        "The email provider accepted the invitation.":"The recipient can use their school login link; email delivery was not confirmed."):
       "School record updated successfully.");
     await reload();
   }catch(e){setError(e.message);}
   finally{setBusy(false);}
 }
 // Generate login / new password / new username / access: the result (username, password) is shown once.
 async function loginAct(body){
   setBusy(true);setError("");setMessage("");
   try{
     const response=await call(body);
     const r=response.result||{};
     await reload();
     if(body.action==="member.setAccess"){setModal(null);setForm({});setMessage(r.active?"Access turned on.":"Access turned off. This person can no longer sign in.");}
     else{setModal("issued");setForm({issued:r,kind:body.action});}
   }catch(e){setError(e.message);}
   finally{setBusy(false);}
 }
 async function signOut(){await client?.auth.signOut();window.location.assign("/s/"+code+"/login");}
 if(!authReady||loading)return <main className="school-admin-loading">Opening your school management workspace…</main>;
 if(!session)return <main className="school-admin-loading"><h2>School sign-in required</h2>
   <p>Sign in using your school-approved account.</p><a className="button" href={"/s/"+code+"/login?role=school_admin"}>Go to school sign-in</a></main>;
 if(error&&!data)return <main className="school-admin-loading"><h2>School management is unavailable</h2>
   <p role="alert">{error}</p><a href={"/s/"+code+"/portal?role=school_admin"}>Return to school portal</a>
   <button className="button secondary" onClick={signOut}>Switch account</button></main>;
 if(!data)return <main className="school-admin-loading">No school data has been loaded.</main>;

 const school=data.school,actor=data.actor,owner=actor.isOwner;
 const currentYear=data.years.find(y=>y.status==="current");
 const adminCount=data.team.filter(x=>x.role==="school_admin"&&x.active).length;
 const teacherCount=data.team.filter(x=>x.role==="teacher"&&x.active).length;
 const twice=listedTwice(data.team),twiceKeys=new Set(twice.map(t=>t.key));
 const rolesOf=m=>data.team.filter(x=>x.auth_user_id===m.auth_user_id&&x.active).map(x=>x.role);
 const peopleRead=allowed("people.read"),academicRead=allowed("academics.read");

 return <div className="school-admin-shell" style={{"--school-color":school.primaryColor||"#204a78"}}>
   <aside className="school-admin-sidebar">
     <div className="school-admin-brand">
       {school.logoUrl?<img src={school.logoUrl} alt={school.name+" logo"}/>:<div className="site-icon">✦</div>}
       <div><strong>{school.name}</strong><small>School Administration</small></div>
     </div>
     <div className="school-admin-role">{owner?"School Owner":"School Administrator"}</div>
     <nav aria-label="School management sections">{SECTIONS.filter(x=>
       x.id==="overview" ||
       (x.id==="team"&&peopleRead) ||
       (x.id==="academics"&&academicRead) ||
       (x.id==="activity"&&allowed("audit.read"))).map(x=>
       <button key={x.id} onClick={()=>setTab(x.id)} className={tab===x.id?"active":""}>
         <span aria-hidden="true">{x.icon}</span>{x.name}
       </button>)}
       {(owner||["admissions.read","admissions.manage","enrollments.manage","guardians.manage"]
         .some(p=>actor.admissionsPermissions?.includes(p)))&&
         <a className="school-admin-nav-link" href={"/s/"+code+"/admissions"}><span aria-hidden="true">✧</span>Admissions & Students</a>}
       {(owner||actor.permissions?.includes("people.manage"))&&<a className="school-admin-nav-link" href={"/s/"+code+"/admissions?tab=students"}><span aria-hidden="true">☷</span>Student registration</a>}
       {owner&&<a className="school-admin-nav-link" href={"/s/"+code+"/staff-logins"}><span aria-hidden="true">☷</span>Staff & Parent Logins</a>}
       {owner&&<a className="school-admin-nav-link" href={"/s/"+code+"/security"}><span aria-hidden="true">⚿</span>Account Security</a>}
       {true&&<a className="school-admin-nav-link" href={"/s/"+code+"/password"}><span aria-hidden="true">⚿</span>Change My Password</a>}
       {(owner||actor.permissions?.includes("academics.manage"))&&
         <a className="school-admin-nav-link" href={"/s/"+code+"/classroom"}><span aria-hidden="true">▦</span>Classrooms & Teachers</a>}
       {(owner||actor.reportPermissions?.some(p=>["curriculum.manage","reports.read"].includes(p)))&&
         <a className="school-admin-nav-link" href={"/s/"+code+"/reports"}><span aria-hidden="true">▥</span>Curriculum & Reports</a>}
       {(owner||actor.communicationPermissions?.some(p=>["timetable.manage","announcements.manage"].includes(p)))&&
         <a className="school-admin-nav-link" href={"/s/"+code+"/communications"}><span aria-hidden="true">▣</span>School Community & Timetable</a>}
       {(owner||actor.financePermissions?.length>0)&&
         <a className="school-admin-nav-link" href={"/s/"+code+"/fees"}><span aria-hidden="true">₣</span>School Fees & RWF Finance</a>}
       <a className="school-admin-nav-link" href={"/s/"+code+"/resources"}><span aria-hidden="true">▣</span>Learning Library</a>
       <a className="school-admin-nav-link" href={"/s/"+code+"/operations"}><span aria-hidden="true">▤</span>Operations, Stock &amp; Board</a>
     </nav>
     <div className="school-admin-sidebottom">
       <a href={"/s/"+code} target="_blank" rel="noreferrer">School Homepage</a>
       {owner&&<a href={"/s/"+code+"/setup"}>Edit School Website</a>}
       <button onClick={signOut}>Sign out</button>
     </div>
   </aside>
   <main className="school-admin-main">
     <header className="school-admin-top">
       <div><div className="micro">SCHOOL MANAGEMENT / {tab.toUpperCase()}</div>
         <h1>{({overview:"School overview",team:"People & access",academics:"Academic structure",activity:"School activity"})[tab]}</h1>
         <p className="muted">Your institution's private workspace. Platform-owner billing is never shown here.</p></div>
       <span className="school-admin-code">{school.code}</span>
     </header>
     {message&&<div className="notice ok" role="status">{message}</div>}
     {error&&<div className="notice error" role="alert">{error}</div>}
     {tab==="overview"&&<>
       <div className="school-admin-metrics">
         <Metric title="School status" value="Active" description="School settings" href={"/s/"+code+"/settings"}/>
         <Metric title="Administrators listed" value={peopleRead?adminCount:"—"} description="Approved administrators" onClick={peopleRead?()=>showRole("school_admin"):undefined}/>
         <Metric title="Teachers listed" value={peopleRead?teacherCount:"—"} description="Assigned school identities" onClick={peopleRead?()=>showRole("teacher"):undefined}/>
         <Metric title="Classes listed" value={academicRead?data.classes.length:"—"} description="Academic setup only" onClick={academicRead?()=>setTab("academics"):undefined}/>
       </div>
       <div className="school-admin-columns">
         <section className="panel"><h2>Getting your school ready</h2>
           <div className="school-admin-steps">
             <a className="school-admin-step" href={"/s/"+code+"/setup"}><strong>1. School identity</strong><span>Logo, mission, vision, announcements and homepage.</span></a>
             <button type="button" className="school-admin-step" onClick={()=>setTab("academics")}><strong>2. Academic foundation</strong><span>Create your academic year, class names and subjects.</span></button>
             <button type="button" className="school-admin-step" onClick={()=>setTab("team")}><strong>3. School team</strong><span>Invite school administrators, teachers and staff securely.</span></button>
             <a className="school-admin-step" href={"/s/"+code+"/admissions"}><strong>4. Student enrollment</strong><span>Enroll students, link verified parents and follow attendance and homework.</span></a>
           </div>
           <div className="row" style={{marginTop:15}}>
             {owner&&<a className="button secondary small" href={"/s/"+code+"/setup"}>Edit School Website</a>}
             {allowed("academics.manage")&&<button className="button small" onClick={()=>setTab("academics")}>Academic Setup</button>}
             {(owner||actor.admissionsPermissions?.some(p=>["admissions.read","admissions.manage","enrollments.manage","guardians.manage"].includes(p)))&&
               <a className="button secondary small" href={"/s/"+code+"/admissions"}>Admissions & Students</a>}
           </div>
         </section>
         <section className="panel"><h2>Current academic year</h2>
           <p className="school-admin-year">{currentYear?.name||"Not configured"}</p>
           <p className="muted">{currentYear?DATE(currentYear.starts_on)+" – "+DATE(currentYear.ends_on):"Create an academic year before adding classes."}</p>
           {allowed("academics.manage")&&<button className="button secondary small" onClick={()=>open("year")}>+ Add year</button>}
           <hr/><h3>Secure staff access</h3>
           <p className="muted">Staff permissions are assigned by the school owner. Selecting a role at login does not grant access.</p>
         </section>
       </div>
     </>}
     {tab==="team"&&peopleRead&&<>
       <div className="school-admin-section-head"><div><h2>School team</h2><p className="muted">Only people approved for this school appear here.</p></div>
         {allowed("people.invite")&&<div className="row">
           <button className="button" onClick={()=>open("add",{signIn:"login",permissions:[]})}>+ Add staff member</button></div>}
       </div>
       {allowed("people.invite")&&<ol className="panel add-staff-howto">
         <li><strong>Add staff member</strong><span>Type their name.</span></li>
         <li><strong>Choose their position</strong><span>Teacher, Bursar, Matron, Driver… This decides what they can open.</span></li>
         <li><strong>Give them their login</strong><span>Username and password, or an email invitation.</span></li>
         <li><strong>Change it any time</strong><span>Click a role card or a person to change their position, password or access.</span></li>
       </ol>}
       <section className="panel school-roles">
         <div className="school-admin-section-head"><div><h2>School roles</h2>
           <p className="muted">Every school has its own jobs. Create a role once (Bursar, Librarian, Deputy Headteacher...), choose what it can do, then give it to people.</p></div>
           {owner&&data.customRolesReady!==false&&<div className="row">
             <button className="button secondary" disabled={busy} onClick={()=>act({action:"role.suggested"})}>Add suggested roles</button>
             <button className="button" onClick={()=>open("role",{baseRole:"staff",adminPermissions:[],admissionsPermissions:[],reportPermissions:[]})}>+ New role</button></div>}
         </div>
         {data.customRolesReady===false&&<div className="notice info">Custom roles are being switched on for this school. They will appear here shortly.</div>}
         <div className="role-grid">
           {BASE_ROLES.map(([k,l])=><button type="button" key={k} className="role-card system"
             onClick={()=>open("roleMembers",{baseRole:k,roleName:l})} title="See the people in this role">
             <small>Built-in</small><strong>{l}</strong>
             <span>{data.team.filter(m=>m.role===k&&m.active).length} people</span></button>)}
           <a className="role-card system family" href={"/s/"+code+"/students"} title="Each student's account: fees, parents, login and messages">
             <small>Built-in</small><strong>Students</strong><span>Fees, parents, login and messages</span>
             <em>Students see only their own learning pages</em></a>
           <a className="role-card system family" href={"/s/"+code+"/admissions?tab=guardians"} title="Link parents to their children">
             <small>Built-in</small><strong>Parents / Guardians</strong><span>Link a parent to their child</span>
             <em>Parents see only their own children</em></a>
           {(data.customRoles||[]).map(r=><button type="button" key={r.id} className="role-card"
             onClick={()=>open("roleMembers",{baseRole:r.baseRole,roleName:r.name,customRole:r})} title="See the people in this role">
             <small>{roleLabel(r.baseRole)}</small><strong>{r.name}</strong>
             <span>{data.team.filter(m=>m.customRoleId===r.id&&m.active).length} people</span>
             <em>{roleSummary(r)}</em></button>)}
         </div>
         {data.customRolesReady!==false&&!(data.customRoles||[]).length&&<p className="muted">No custom roles yet. Use "Add suggested roles" for common school jobs or create your own.</p>}
       </section>
       {twice.length>0&&<div className="notice info" role="status"><strong>Listed more than once:</strong> {twice.map(t=>
         <button key={t.key} type="button" className={"button small"+(onlyName===t.key?"":" secondary")} style={{margin:"4px 0 4px 8px"}} aria-pressed={onlyName===t.key} onClick={()=>setOnlyName(onlyName===t.key?"":t.key)}>{t.name} ({t.count})</button>)}
         <div className="micro">Press a name to see the copies side by side, then press Remove on the one you do not need. Keep the one the person signs in with.</div></div>}
       <section className="panel">{onlyName&&<p><button type="button" className="button small secondary" onClick={()=>setOnlyName("")}>Show everyone</button></p>}<div className="table-wrap"><table className="team-table">
         <thead><tr><th>Person</th><th>Role</th><th>Status</th><th>Access</th><th>Actions</th></tr></thead>
         <tbody>{data.team.filter(m=>!onlyName||nameKey(m.name)===onlyName).map(m=><tr key={m.auth_user_id+"#"+m.role} className="clickable" tabIndex={0}
           onClick={e=>{if(e.target.closest("button"))return;open("person",{member:m,customRoleId:m.customRoleId||""});}}
           onKeyDown={e=>{if(e.key==="Enter")open("person",{member:m,customRoleId:m.customRoleId||""});}}>
           <td><strong>{m.name||m.email||"School member"}</strong><div className="micro">{m.name?m.email:m.auth_user_id.slice(0,8)+"…"}</div>{twiceKeys.has(nameKey(m.name))&&m.active&&<div className="micro">Last sign-in: {m.lastSignIn?new Date(m.lastSignIn).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"Africa/Kigali"}):"never"}</div>}</td>
           <td>{m.customRole?<><strong>{m.customRole}</strong><div className="micro">{roleLabel(m.role)}</div></>:roleLabel(m.role)}{m.platformSupport&&<div className="micro">Platform support</div>}</td>
           <td><span className="school-admin-state">{m.active?"Active":"Off"}</span></td>
           <td>{m.role==="school_owner"?"School ownership":(()=>{const a=m.access||{},n=(m.role==="school_admin"?(m.permissions||[]).length:0)+["admissions","finance","comms","reports"].reduce((t,k)=>t+(a[k]||[]).length,0);return m.role==="teacher"&&!n?"Their classes":n+(n===1?" permission":" permissions");})()}</td>
           <td><div className="row">
             {owner&&m.active&&m.role!=="school_owner"&&data.customRolesReady!==false&&<button className="button small" onClick={()=>open("person",{member:m,customRoleId:m.customRoleId||""})}>Set role</button>}
             {owner&&m.role!=="school_owner"&&m.active&&m.auth_user_id!==actor.id&&<button className="button small secondary" onClick={()=>open("permissions",accessForm(data.team,m))}>Edit access</button>}
             {allowed("people.manage")&&!owner&&m.role==="school_admin"?null:
               allowed("people.manage")&&m.active&&m.role!=="school_owner"&&m.auth_user_id!==actor.id?
               <button className="button small secondary" onClick={()=>open("revoke",{member:m,reason:"",what:rolesOf(m).includes("school_owner")?m.role:"all"})}>Remove</button>:null}
           </div></td>
         </tr>)}</tbody>
       </table>{!data.team.length&&<Empty name="No school team yet" hint="Invite the school's verified administrators, teachers and staff."/>}</div></section>
       <section className="panel"><h2>Invitation queue</h2>
         <div className="table-wrap"><table><thead><tr><th>Email</th><th>Role</th><th>State</th><th>Expires</th></tr></thead>
         <tbody>{data.invites.map(inv=><tr key={inv.id}>
           <td>{inv.email}</td><td>{inv.customRole?inv.customRole+" ("+roleLabel(inv.role)+")":roleLabel(inv.role)}</td><td>{inv.status}</td><td>{DATE(inv.expires_at)}</td>
         </tr>)}</tbody></table>{!data.invites.length&&<Empty name="No invitations" hint="New approved invitations will appear here."/>}</div>
       </section>
     </>}
     {tab==="academics"&&academicRead&&<>
       <div className="school-admin-section-head"><div><h2>Academic years</h2><p className="muted">Define the school's real calendar and which year is current.</p></div>
         {allowed("academics.manage")&&<button className="button" onClick={()=>open("year")}>+ Add academic year</button>}</div>
       <section className="panel"><div className="table-wrap"><table><thead><tr><th>Academic year</th><th>Start</th><th>End</th><th>Status</th><th>Action</th></tr></thead><tbody>
         {data.years.map(y=><tr key={y.id}><td><strong>{y.name}</strong></td><td>{y.starts_on}</td><td>{y.ends_on}</td>
           <td><span className="school-admin-state">{y.status}</span></td><td>{allowed("academics.manage")&&y.status==="planned"&&<button className="button small secondary" disabled={busy} onClick={()=>act({action:"academic.yearCurrent",id:y.id})}>Set current</button>}</td></tr>)}
       </tbody></table>{!data.years.length&&<Empty name="No academic years" hint="Start with the school's real academic calendar."/>}</div></section>
       <div className="school-admin-section-head"><div><h2>Classes & sections</h2><p className="muted">Create class structures before enrolling students.</p></div>
         {allowed("academics.manage")&&<button className="button" disabled={!data.years.length} onClick={()=>open("class",{yearId:currentYear?.id||data.years[0]?.id||""})}>+ Add class</button>}</div>
       <section className="panel"><div className="table-wrap"><table><thead><tr><th>Class</th><th>Education level</th><th>Grade or stage</th><th>Section</th><th>Academic year</th><th>Subjects</th></tr></thead><tbody>
         {data.classes.map(c=><tr key={c.id}><td><strong>{c.name}</strong></td><td>{LEVEL_NAME[c.level_band]||"Not set"}</td><td>{c.level}</td><td>{c.section||"—"}</td>
           <td>{data.years.find(y=>y.id===c.academic_year_id)?.name||"—"}</td><td>{data.classSubjects.filter(x=>x.class_id===c.id).length}</td></tr>)}
       </tbody></table>{!data.classes.length&&<Empty name="No classes" hint="Add an academic year, then create class names and sections."/>}</div></section>
       <div className="school-admin-section-head"><div><h2>Subjects</h2><p className="muted">Define subjects once for this school, then assign them to classes.</p></div>
         <div className="row">{allowed("academics.manage")&&<><button className="button secondary" onClick={()=>open("subject")}>+ Subject</button>
           <button className="button" disabled={!data.subjects.length||!data.classes.length} onClick={()=>open("assignment",{classId:data.classes[0]?.id||"",subjectId:data.subjects[0]?.id||""})}>Assign to class</button></>}</div></div>
       <section className="panel"><div className="table-wrap"><table><thead><tr><th>Code</th><th>Subject</th><th>Assigned classes</th></tr></thead>
         <tbody>{data.subjects.map(s=><tr key={s.id}><td><kbd>{s.code}</kbd></td><td>{s.name}</td>
           <td>{data.classSubjects.filter(x=>x.subject_id===s.id).length}</td></tr>)}</tbody></table>
         {!data.subjects.length&&<Empty name="No subjects" hint="Add real subjects taught at your institution."/>}</div></section>
     </>}
     {tab==="activity"&&allowed("audit.read")&&<section className="panel"><h2>School administrative activity</h2>
       <p className="muted">This audit shows actions within this school, not your platform owner's private controls.</p>
       <div className="table-wrap"><table><thead><tr><th>When</th><th>Event</th><th>Actor</th></tr></thead><tbody>
         {data.audit.map(x=><tr key={x.id}><td>{DATE(x.created_at)}</td><td>{x.event.replaceAll("_"," ")}</td>
           <td className="micro">{x.actor_id.slice(0,8)}…</td></tr>)}</tbody></table>
         {!data.audit.length&&<Empty name="No activity recorded" hint="New school management actions will appear here."/>}</div>
     </section>}
     <p className="school-admin-footer">School-specific management · No SaaS subscription or private platform billing data.</p>
   </main>
   {modal&&<Dialog title={({roleMembers:form.roleName||"Role",login:"Generate a login",add:"Add a staff member",issued:"Sign-in details",invite:"Invite school colleague",role:form.id?"Edit role":"New school role",person:form.member?.name||form.member?.email||"School member",permissions:"Edit access",revoke:"Remove from the school",
     year:"Create academic year",class:"Create class",subject:"Create subject",assignment:"Assign subject to class"})[modal]} close={()=>{setModal(null);setError("");}}>
     {error&&<div className="notice error" role="alert">{error}</div>}
     {modal==="roleMembers"&&(()=>{
       // Everyone in one role: click a person to change their role, give a new password or username, or
       // turn their access off; or make a new login already set to this role.
       const people=data.team.filter(m=>form.customRole?m.customRoleId===form.customRole.id:m.role===form.baseRole);
       const canLogin=allowed("people.invite")&&(owner||form.baseRole!=="school_admin");
       return <div className="person-card">
         {form.customRole&&<p className="micro">{roleLabel(form.customRole.baseRole)} · {roleSummary(form.customRole)}</p>}
         {form.baseRole==="teacher"&&<p className="micro">The classes a teacher teaches (and writes term reports for) are given in <a href={"/s/"+code+"/classroom"}>Classrooms &amp; Teachers</a>.</p>}
         {people.length?<div className="table-wrap"><table className="team-table"><thead><tr><th>Person</th><th>Sign-in</th><th>Status</th></tr></thead>
           <tbody>{people.map(m=><tr key={m.auth_user_id+"#"+m.role} className="clickable" tabIndex={0}
             onClick={()=>open("person",{member:m,customRoleId:m.customRoleId||""})}
             onKeyDown={e=>{if(e.key==="Enter")open("person",{member:m,customRoleId:m.customRoleId||""});}}>
             <td><strong>{m.name||m.email||"School member"}</strong>{!form.customRole&&m.customRole&&<div className="micro">{m.customRole}</div>}</td>
             <td>{m.username?<kbd>{m.username}</kbd>:<span className="micro">{m.email||"—"}</span>}</td>
             <td><span className="school-admin-state">{m.active?"Active":"Off"}</span></td></tr>)}</tbody></table></div>:
           <p className="muted">No one has this role yet.</p>}
         {people.length>0&&<p className="micro">Click a person to change their role, give a new password or username, or turn their access off.</p>}
         <div className="row" style={{marginTop:10}}>
           {canLogin&&<button type="button" className="button" onClick={()=>open("login",{role:form.baseRole,permissions:[],customRoleId:form.customRole?.id||""})}>+ Generate login for this role</button>}
           {owner&&form.customRole&&<button type="button" className="button secondary" onClick={()=>open("role",{...form.customRole})}>Edit this role</button>}
         </div>
       </div>;})()}
     {modal==="add"&&<AddStaff form={form} setForm={setForm} roles={data.customRoles||[]} owner={owner} busy={busy}
       onNewRole={()=>open("role",{baseRole:"staff",adminPermissions:[],admissionsPermissions:[],reportPermissions:[],addAfter:{...form}})}
       onSubmit={pick=>{const job={customRoleId:pick.customRoleId||null,position:pick.position||undefined};
         if(form.signIn==="email")act({action:"member.invite",email:form.email,role:pick.role,permissions:form.permissions||[],...job});
         else loginAct({action:"member.createLogin",firstName:form.firstName,lastName:form.lastName,role:pick.role,permissions:form.permissions||[],...job});}}/>}
     {modal==="login"&&<form onSubmit={e=>{e.preventDefault();loginAct({action:"member.createLogin",firstName:form.firstName,lastName:form.lastName,
       role:form.role,permissions:form.permissions||[],customRoleId:form.customRoleId||null});}}>
       <p className="muted">We make the username (first initial + last name, like <kbd>jdoe</kbd>) and an 8-character password. Give them to the person; they choose their own password at first sign-in.</p>
       <Field label="First name"><input className="input" required maxLength={60} value={form.firstName||""} onChange={e=>setForm({...form,firstName:e.target.value})}/></Field>
       <Field label="Last name"><input className="input" required maxLength={60} value={form.lastName||""} onChange={e=>setForm({...form,lastName:e.target.value})}/></Field>
       <Field label="School role"><select className="input" value={form.role} onChange={e=>setForm({...form,role:e.target.value,permissions:[],customRoleId:""})}>
         {owner&&<option value="school_admin">School Administrator</option>}
         <option value="teacher">Teacher</option><option value="staff">School Staff</option>
       </select></Field>
       {owner&&(data.customRoles||[]).some(r=>r.baseRole===form.role)&&<Field label="Job role (optional)"><select className="input" value={form.customRoleId||""} onChange={e=>setForm({...form,customRoleId:e.target.value})}>
         <option value="">None, set it later</option>
         {(data.customRoles||[]).filter(r=>r.baseRole===form.role).map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
       </select></Field>}
       {form.role==="school_admin"&&!form.customRoleId&&<><h3>Administrator permission table</h3>
         <Permissions value={form.permissions||[]} onChange={(permission,on)=>setForm({
           ...form,permissions:on?[...(form.permissions||[]),permission]:(form.permissions||[]).filter(x=>x!==permission)
         })}/></>}
       <button className="button" disabled={busy} type="submit">{busy?"Generating…":"Generate username and password"}</button>
     </form>}
     {modal==="issued"&&<div className="person-card">
       {form.kind==="member.createLogin"&&<p><strong>{form.issued.name}</strong> can now sign in at <kbd>{typeof window!=="undefined"?window.location.origin:""}/s/{school.code}/login</kbd></p>}
       <dl className="person-facts">
         <dt>Username</dt><dd><kbd>{form.issued.username}</kbd></dd>
         {form.issued.password&&<><dt>Password</dt><dd><kbd>{form.issued.password}</kbd></dd></>}
       </dl>
       {form.issued.password?<p className="micro">Shown once. Write it down or copy it now. They will choose their own password at first sign-in.</p>:
         <p className="micro">Their password did not change. Tell them the new username.</p>}
       <EmailLogin code={school.code} who={form.issued.name||""} username={form.issued.username} password={form.issued.password||""} kind="staff" email={form.issued.email&&!/\.test$/.test(form.issued.email)?form.issued.email:""}/>
       <div className="row">
         <button type="button" className="button secondary" onClick={()=>navigator.clipboard?.writeText("Sign in: "+window.location.origin+"/s/"+school.code+"/login\nUsername: "+form.issued.username+(form.issued.password?"\nPassword: "+form.issued.password:"")).then(()=>setMessage("Copied."))}>Copy</button>
         <button type="button" className="button" onClick={()=>{setModal(null);setForm({});}}>Done</button>
       </div>
     </div>}
     {modal==="invite"&&<form onSubmit={e=>{e.preventDefault();act({action:"member.invite",email:form.email,role:form.role,permissions:form.permissions||[],customRoleId:form.customRoleId||null});}}>
       <p className="muted">An invitation is valid for 14 days and can only be claimed by the verified recipient at this school.</p>
       <Field label="Colleague email"><input className="input" required type="email" autoComplete="email" value={form.email||""} onChange={e=>setForm({...form,email:e.target.value})}/></Field>
       <Field label="School role"><select className="input" value={form.role} onChange={e=>setForm({...form,role:e.target.value,permissions:[],customRoleId:""})}>
         {owner&&<option value="school_admin">School Administrator</option>}
         <option value="teacher">Teacher</option><option value="staff">School Staff</option>
       </select></Field>
       {owner&&(data.customRoles||[]).some(r=>r.baseRole===form.role)&&<Field label="Job role (optional)"><select className="input" value={form.customRoleId||""} onChange={e=>setForm({...form,customRoleId:e.target.value})}>
         <option value="">None, set it later</option>
         {(data.customRoles||[]).filter(r=>r.baseRole===form.role).map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
       </select></Field>}
       {form.role==="school_admin"&&!form.customRoleId&&<><h3>Administrator permission table</h3>
         <Permissions value={form.permissions||[]} onChange={(permission,on)=>setForm({
           ...form,permissions:on?[...(form.permissions||[]),permission]:(form.permissions||[]).filter(x=>x!==permission)
         })}/></>}
       <div className="notice info">Requires authorization by your assigned school role. Email is sent where the authentication provider allows it; otherwise share the school's login page.</div>
       <button className="button" disabled={busy} type="submit">{busy?"Saving…":"Create verified invitation"}</button>
     </form>}
     {modal==="permissions"&&<form onSubmit={e=>{e.preventDefault();act({action:"member.access",userId:form.member.auth_user_id,
       admin:form.admin,admissions:form.admissions,finance:form.finance,comms:form.comms,reports:form.reports,reason:form.reason});}}>
       <p className="muted">Choose everything <strong>{form.member.name||form.member.email||"this person"}</strong> may see and do. Only what is ticked is allowed. All changes are recorded.</p>
       <div className="row" style={{gap:8,marginBottom:10}}>
         <button type="button" className="button small secondary" onClick={()=>setForm(f=>{const n={...f};for(const a of ACCESS_AREAS)if((!a.admin||f.isAdmin)&&(!a.money||f.money))n[a.key]=a.items.map(i=>i.id);return n;})}>Tick everything</button>
         <button type="button" className="button small secondary" onClick={()=>setForm(f=>{const n={...f};for(const a of ACCESS_AREAS)n[a.key]=[];return n;})}>Untick everything</button>
       </div>
       {ACCESS_AREAS.filter(a=>(!a.admin||form.isAdmin)&&(!a.money||form.money)).map(a=><Checks key={a.key} label={a.label} items={a.items} value={form[a.key]} onChange={v=>setForm({...form,[a.key]:v})}/>)}
       {!form.isAdmin&&<p className="micro">School management, admissions and announcements are for administrator accounts. To give them, change this person's position to an administrator one (for example Secretary / Registrar, Accountant or Legal Representative).</p>}
       <Field label="Reason for the change"><textarea className="input" required minLength={8} maxLength={500}
         value={form.reason||""} onChange={e=>setForm({...form,reason:e.target.value})}/></Field>
       <button className="button" disabled={busy} type="submit">{busy?"Saving…":"Save access"}</button>
     </form>}
     {modal==="role"&&<form onSubmit={e=>{e.preventDefault();const body={action:"role.save",id:form.id||undefined,name:form.name,description:form.description||"",
       baseRole:form.baseRole,adminPermissions:form.adminPermissions||[],admissionsPermissions:form.admissionsPermissions||[],reportPermissions:form.reportPermissions||[],
       financePermissions:form.financePermissions||[],commsPermissions:form.commsPermissions||[]};
       if(form.assignTo)roleThenAssign(body,form.assignTo);else if(form.addAfter)roleThenAdd(body,form.addAfter);else act(body);}}>
       {form.assignTo&&<p className="micro">The new role will be given to <strong>{form.assignTo.name||form.assignTo.email||"this person"}</strong> when you create it.</p>}
       <Field label="Role name"><input className="input" required minLength={2} maxLength={60} placeholder="e.g. Bursar, Librarian, Deputy Headteacher" value={form.name||""} onChange={e=>setForm({...form,name:e.target.value})}/></Field>
       <Field label="What this person does (optional)"><input className="input" maxLength={300} value={form.description||""} onChange={e=>setForm({...form,description:e.target.value})}/></Field>
       <Field label="Account type"><select className="input" value={form.baseRole} onChange={e=>setForm({...form,baseRole:e.target.value,adminPermissions:[],admissionsPermissions:[],commsPermissions:[],financePermissions:e.target.value==="teacher"?[]:form.financePermissions})}>
         {BASE_ROLES.map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></Field>
       <p className="micro">Administrators can be given management switches. Teachers get their classes. Staff get their own workspace.</p>
       {form.baseRole==="school_admin"&&<>
         <Checks label="School management" items={SCHOOL_ADMIN_ACTIONS} value={form.adminPermissions} onChange={v=>setForm({...form,adminPermissions:v})}/>
         <Checks label="Admissions and families" items={ADMISSIONS_ACTIONS} value={form.admissionsPermissions} onChange={v=>setForm({...form,admissionsPermissions:v})}/>
         <Checks label="Announcements and timetables" items={COMMS_SWITCHES} value={form.commsPermissions} onChange={v=>setForm({...form,commsPermissions:v})}/></>}
       {form.baseRole!=="teacher"&&<Checks label="Money" items={FINANCE_SWITCHES} value={form.financePermissions} onChange={v=>setForm({...form,financePermissions:v})}/>}
       <Checks label="Term reports" items={REPORT_WORKFLOW} value={form.reportPermissions} onChange={v=>setForm({...form,reportPermissions:v})}/>
       <div className="row" style={{justifyContent:"space-between"}}>
         <button className="button" type="submit" disabled={busy}>{busy?"Saving…":form.id?"Save role":"Create role"}</button>
         {form.id&&<button className="button secondary danger" type="button" disabled={busy} onClick={()=>{if(window.confirm("Remove the role "+form.name+"? People keep their account and current switches."))act({action:"role.archive",id:form.id});}}>Remove role</button>}
       </div>
     </form>}
     {modal==="person"&&allowed("people.manage")&&(owner||form.member.auth_user_id===actor.id||!["school_owner","school_admin"].includes(form.member.role))&&<form className="person-card" onSubmit={e=>{e.preventDefault();act({action:"member.rename",userId:form.member.auth_user_id,name:form.newName??form.member.name??""});}}>
       <Field label="Edit name"><input className="input" required minLength={3} maxLength={120} value={form.newName??form.member.name??""} onChange={e=>setForm({...form,newName:e.target.value})}/></Field>
       <button className="button" type="submit" disabled={busy||(form.newName??form.member.name??"").trim()===(form.member.name||"")}>Save name</button>
     </form>}
     {modal==="person"&&<div className="person-card">
       <dl className="person-facts">
         <dt>Name</dt><dd>{form.member.name||"Not given"}</dd>
         <dt>{form.member.username?"Username":"Sign-in"}</dt><dd>{form.member.username?<kbd>{form.member.username}</kbd>:(form.member.email||"—")}</dd>
         <dt>Account type</dt><dd>{roleLabel(form.member.role)}</dd>
         <dt>Job role</dt><dd>{form.member.customRole||"None"}</dd>
         <dt>Status</dt><dd>{form.member.active?"Active":"Off"}</dd>
         <dt>Joined</dt><dd>{DATE(form.member.joined_at)}</dd>
         {form.member.role==="school_admin"&&<><dt>Management switches</dt><dd>{(form.member.permissions||[]).map(x=>ADMIN_TITLE[x]||x).join(", ")||"None"}</dd></>}
       </dl>
       {owner&&form.member.active&&form.member.role!=="school_owner"&&data.customRolesReady!==false&&(
         <PositionPicker member={form.member} self={form.member.auth_user_id===actor.id} roles={data.customRoles||[]} busy={busy}
           value={form.position??(form.member.customRoleId?"role:"+form.member.customRoleId:"")}
           keepTeaching={!!form.keepTeaching}
           onChange={v=>{if(v==="custom"){open("role",{baseRole:form.member.role,adminPermissions:[],admissionsPermissions:[],reportPermissions:[],assignTo:form.member});return;}
             setForm({...form,position:v});}}
           onKeepTeaching={v=>setForm({...form,keepTeaching:v})}
           onSave={()=>{const v=form.position??"";const [kind,...rest]=v.split(":");const val=rest.join(":");
             act({action:"member.position",userId:form.member.auth_user_id,fromRole:form.member.role,keepTeaching:!!form.keepTeaching,
               ...(kind==="role"?{customRoleId:val}:kind==="cat"?{position:val}:kind==="base"?{accountType:val}:{accountType:form.member.role})});}}
           onEditSwitches={owner&&form.member.role!=="school_owner"?()=>open("permissions",accessForm(data.team,form.member)):null}
           onRevoke={allowed("people.manage")?()=>open("revoke",{member:form.member,what:"all",reason:""}):null}/>)}
     </div>}
     {modal==="person"&&allowed("people.manage")&&form.member.role!=="school_owner"&&form.member.auth_user_id!==actor.id&&(owner||form.member.role!=="school_admin")&&<div className="person-card">
       <h3>Login and access</h3>
       {form.member.schoolIssued&&form.member.active&&<div className="row">
         <button type="button" className="button secondary" disabled={busy} onClick={()=>loginAct({action:"member.newPassword",userId:form.member.auth_user_id})}>New password</button>
         <button type="button" className="button secondary" disabled={busy} onClick={()=>{if(window.confirm("Give "+(form.member.name||"this person")+" a new username? The old one stops working."))loginAct({action:"member.newUsername",userId:form.member.auth_user_id});}}>New username</button>
       </div>}
       {!form.member.schoolIssued&&<p className="micro">Signs in with their own email. They reset their password with Forgot password on the sign-in page.</p>}
       <div className="row" style={{marginTop:10}}>
         {form.member.active?
           <button type="button" className="button secondary danger" disabled={busy} onClick={()=>{if(window.confirm("Turn off access for "+(form.member.name||"this person")+"? They will not be able to sign in."))loginAct({action:"member.setAccess",userId:form.member.auth_user_id,on:false});}}>Turn off access</button>:
           <button type="button" className="button" disabled={busy} onClick={()=>loginAct({action:"member.setAccess",userId:form.member.auth_user_id,on:true})}>Turn on access</button>}
       </div>
     </div>}
     {modal==="revoke"&&<form onSubmit={e=>{e.preventDefault();act(form.what==="all"?{action:"member.remove",userId:form.member.auth_user_id,reason:form.reason}:
       {action:"member.revoke",userId:form.member.auth_user_id,role:form.what,reason:form.reason});}}>
       <p>Remove <strong>{form.member.name||form.member.email||"this person"}</strong> <span className="muted">({form.member.email||roleLabel(form.member.role)})</span> from <strong>{school.name}</strong>?</p>
       {rolesOf(form.member).length>1&&!rolesOf(form.member).includes("school_owner")&&<Field label="What to remove"><select className="input" value={form.what} onChange={e=>setForm({...form,what:e.target.value})}>
         <option value="all">The person, with all their roles</option>
         {rolesOf(form.member).map(r=><option key={r} value={r}>Only their {roleLabel(r)} role</option>)}</select></Field>}
       <p className="muted">{form.what==="all"?"They leave the staff list, can no longer sign in here, and their classes become free for another teacher. Marks and records they made stay. To bring them back, open the person and turn access on.":"They keep their other role and can still sign in."}</p>
       <Field label="Why? (for example: listed twice)"><textarea className="input" required minLength={8} maxLength={500}
         value={form.reason||""} onChange={e=>setForm({...form,reason:e.target.value})}/></Field>
       <button className="button danger" type="submit" disabled={busy}>{busy?"Removing…":"Yes, remove"}</button>
     </form>}
     {modal==="year"&&<form onSubmit={e=>{e.preventDefault();act({action:"academic.year",name:form.name,
       startsOn:form.startsOn,endsOn:form.endsOn});}}>
       <Field label="Academic year name"><input className="input" required placeholder="e.g. 2027–2028" value={form.name||""} onChange={e=>setForm({...form,name:e.target.value})}/></Field>
       <Field label="Start date"><input className="input" required type="date" value={form.startsOn||""} onChange={e=>setForm({...form,startsOn:e.target.value})}/></Field>
       <Field label="End date"><input className="input" required type="date" min={form.startsOn||undefined} value={form.endsOn||""} onChange={e=>setForm({...form,endsOn:e.target.value})}/></Field>
       <button className="button" type="submit" disabled={busy}>Create academic year</button>
     </form>}
     {modal==="class"&&<form onSubmit={e=>{e.preventDefault();act({action:"academic.class",yearId:form.yearId,
       name:form.name,level:form.level,levelBand:form.levelBand,section:form.section||"",capacity:form.capacity||null});}}>
       <Field label="Academic year"><select className="input" value={form.yearId} onChange={e=>setForm({...form,yearId:e.target.value})}>
         {data.years.map(y=><option key={y.id} value={y.id}>{y.name}</option>)}
       </select></Field>
       <Field label="Class name"><input className="input" required maxLength={100} placeholder="e.g. Primary 4" value={form.name||""} onChange={e=>setForm({...form,name:e.target.value})}/></Field>
       <Field label="Education level"><select className="input" required value={form.levelBand||""} onChange={e=>setForm({...form,levelBand:e.target.value})}>
         <option value="" disabled>Choose a level your school offers</option>
         {(data.offeredLevels||[]).map(l=><option key={l} value={l}>{LEVEL_NAME[l]||l}</option>)}
       </select></Field>
       {!(data.offeredLevels||[]).length&&<div className="notice info">Choose the levels your school offers in School setup first.</div>}
       <Field label="Grade or stage"><input className="input" required maxLength={100} placeholder="e.g. Primary 4, Nursery 1, Senior 2, Year 1" value={form.level||""} onChange={e=>setForm({...form,level:e.target.value})}/></Field>
       <Field label="Section (optional)"><input className="input" maxLength={50} value={form.section||""} onChange={e=>setForm({...form,section:e.target.value})}/></Field>
       <Field label="Capacity (optional)"><input className="input" type="number" min="1" max="2000" value={form.capacity||""} onChange={e=>setForm({...form,capacity:e.target.value})}/></Field>
       <button type="submit" className="button" disabled={busy}>Create class</button>
     </form>}
     {modal==="subject"&&<form onSubmit={e=>{e.preventDefault();act({action:"academic.subject",
       code:form.code,name:form.name});}}>
       <Field label="Subject code"><input className="input" required maxLength={20} placeholder="e.g. MATH" value={form.code||""} onChange={e=>setForm({...form,code:e.target.value})}/></Field>
       <Field label="Subject name"><input className="input" required maxLength={100} placeholder="Mathematics" value={form.name||""} onChange={e=>setForm({...form,name:e.target.value})}/></Field>
       <button type="submit" className="button" disabled={busy}>Create subject</button>
     </form>}
     {modal==="assignment"&&<form onSubmit={e=>{e.preventDefault();act({action:"academic.classSubject",
       classId:form.classId,subjectId:form.subjectId});}}>
       <Field label="Class"><select className="input" value={form.classId} onChange={e=>setForm({...form,classId:e.target.value})}>
         {data.classes.map(c=><option key={c.id} value={c.id}>{c.name} {c.section}</option>)}</select></Field>
       <Field label="Subject"><select className="input" value={form.subjectId} onChange={e=>setForm({...form,subjectId:e.target.value})}>
         {data.subjects.map(s=><option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}</select></Field>
       <button type="submit" className="button" disabled={busy}>Assign subject to class</button>
     </form>}
   </Dialog>}
 </div>;
}
