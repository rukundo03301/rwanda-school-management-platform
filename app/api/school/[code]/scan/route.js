import {schoolVerifiedContext} from "../../../../../lib/school-admin.mjs";
import {ApiError,checked,jsonError,validateUuid} from "../../../../../lib/platform-server.js";
import {studentPhotoUrls} from "../../../../../lib/student-photo-urls.mjs";
import {studentQrCodes} from "../../../../../lib/student-qr-codes.mjs";
import {studentBalances} from "../../../../../lib/family-notices.mjs";
import {readStaffQr,readStudentQr,feeState,attendanceTime,kigaliDate} from "../../../../../lib/student-qr.mjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const noStore={"Cache-Control":"private, no-store"};
const MEALS=["breakfast","lunch","dinner"];
const nameOf=s=>s.first_name+" "+s.last_name;
const classOf=c=>c?c.name+(c.section?" "+c.section:""):"";
async function pages(build){const out=[];for(let i=0;i<10000;i+=1000){const part=await checked(build().range(i,i+999));out.push(...part);if(part.length<1000)break;}return out;}

// Scanning student cards: class attendance, meals and school fees. The database decides who may scan
// (owner, principals, discipline staff, and teachers for their own classes). Everyone who may scan sees
// whether fees are owed; the amount only shows to the owner and people with the finance.read right.
async function context(request,code){
 const base=await schoolVerifiedContext(request,code);
 const {db,school,user}=base;
 const level=await checked(db.rpc("school_scan_level",{p_school:school.id,p_actor:user.id}));
 if(!level)throw new ApiError(403,"Scanning is for teachers, principals and staff in charge of discipline. Ask the school owner to give you the discipline right in Staff & Positions.");
 const roles=(await checked(db.from("school_memberships").select("role").eq("school_id",school.id).eq("auth_user_id",user.id).eq("active",true))).map(r=>r.role);
 const owner=roles.includes("school_owner"),manager=owner||roles.includes("school_admin");
 const grant=owner?null:await checked(db.from("school_finance_permissions").select("permissions").eq("school_id",school.id).eq("auth_user_id",user.id).maybeSingle());
 const amounts=owner||!!grant?.permissions?.includes("finance.read");
 const year=await checked(db.from("school_academic_years").select("id,name").eq("school_id",school.id).eq("status","current").maybeSingle());
 return {...base,level,manager,amounts,year,today:kigaliDate(new Date())};
}
async function classesFor({db,school,user,level,year}){
 if(!year)return [];
 const all=await checked(db.from("school_classes").select("id,name,section,level").eq("school_id",school.id).eq("academic_year_id",year.id).eq("status","active").limit(1000));
 const mine=level==="all"?null:new Set((await checked(db.from("school_teacher_assignments").select("class_id").eq("school_id",school.id).eq("teacher_id",user.id).eq("active",true).limit(500))).map(a=>a.class_id));
 return all.map(c=>({id:c.id,name:classOf(c),level:c.level,section:c.section,mine:!mine||mine.has(c.id)})).sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));
}
async function studentsIn(db,sid,yearId,classId){
 const enr=await pages(()=>{let q=db.from("school_student_enrollments").select("student_id,class_id").eq("school_id",sid).eq("academic_year_id",yearId).eq("status","active");
  if(classId)q=q.eq("class_id",classId);return q.order("student_id");});
 const cls=new Map(enr.map(e=>[e.student_id,e.class_id])),ids=[...cls.keys()],out=[];
 for(let i=0;i<ids.length;i+=200)out.push(...await checked(db.from("school_students").select("id,student_code,first_name,last_name,date_of_birth,fees_free").eq("school_id",sid).eq("status","active").in("id",ids.slice(i,i+200))));
 return out.map(s=>({...s,class_id:cls.get(s.id)})).sort((a,b)=>nameOf(a).localeCompare(nameOf(b)));
}
// Staff cards: only the owner and principals. One row per working person, with their position.
const STAFF_ROLES=["school_admin","teacher","staff"],ROLE_NAMES={school_admin:"Principal",teacher:"Teacher",staff:"School Staff"};
const needManager=ctx=>{if(!ctx.manager)throw new ApiError(403,"Only the school owner and principals scan staff cards");};
async function staffOf(db,sid,only){
 let q=db.from("school_memberships").select("auth_user_id,role").eq("school_id",sid).eq("active",true).in("role",STAFF_ROLES);
 if(only)q=q.eq("auth_user_id",only);
 const [ms,held,defs]=await Promise.all([checked(q.limit(1000)),
  checked(db.from("school_member_custom_roles").select("auth_user_id,custom_role_id").eq("school_id",sid).limit(1000)),
  checked(db.from("school_custom_roles").select("id,name").eq("school_id",sid).eq("active",true).limit(500))]);
 const names=new Map(defs.map(r=>[r.id,r.name])),custom=new Map(held.map(h=>[h.auth_user_id,names.get(h.custom_role_id)])),ids=[...new Set(ms.map(m=>m.auth_user_id))],out=[];
 for(let i=0;i<ids.length;i+=40)out.push(...await Promise.all(ids.slice(i,i+40).map(async id=>{
  const {data}=await db.auth.admin.getUserById(id),m=data?.user?.user_metadata||{};
  return {id,name:String(m.display_name||m.full_name||m.name||"").trim()||data?.user?.email||"Staff member",
   position:custom.get(id)||STAFF_ROLES.filter(r=>ms.some(x=>x.auth_user_id===id&&x.role===r)).map(r=>ROLE_NAMES[r]).join(" + ")};})));
 return out.sort((a,b)=>a.name.localeCompare(b.name));
}

export async function GET(request,{params}){
 try{
  const {code}=await params,ctx=await context(request,code),{db,school,year,today}=ctx,sid=school.id;
  const q=new URL(request.url).searchParams,list=q.get("list");
  const classes=await classesFor(ctx);
  if(!list)return Response.json({school:{name:school.name},level:ctx.level,manager:ctx.manager,amounts:ctx.amounts,today,year,classes},{headers:noStore});
  if(list==="staff"||list==="staffcards"){
   needManager(ctx);
   const people=await staffOf(db,sid);
   if(list==="staffcards"){
    const qr=new Map((await checked(db.from("school_staff_qr").select("auth_user_id,token").eq("school_id",sid).limit(1000))).map(r=>[r.auth_user_id,r.token]));
    return Response.json({list,rows:people.map(p=>({...p,qr:qr.get(p.id)||null}))},{headers:noStore});
   }
   const on=q.get("on")||today;
   if(!/^\d{4}-\d{2}-\d{2}$/.test(on)||Number.isNaN(Date.parse(on))||on>today)throw new ApiError(400,"Choose today or an earlier day");
   const came=new Map((await checked(db.from("school_staff_arrivals").select("auth_user_id,arrived_at").eq("school_id",sid).eq("arrived_on",on).limit(1000))).map(r=>[r.auth_user_id,r.arrived_at]));
   return Response.json({list,on,today,rows:people.map(p=>({id:p.id,name:p.name,code:p.position,at:came.get(p.id)||null}))},{headers:noStore});
  }
  if(!year)throw new ApiError(400,"The school has no current school year yet");
  const classId=q.get("classId")?validateUuid(q.get("classId"),"class"):null;
  const cls=classId?classes.find(c=>c.id===classId):null;
  if(classId&&!cls)throw new ApiError(404,"Class not found");
  if(list!=="meal"&&!cls)throw new ApiError(400,"Choose a class");
  const students=await studentsIn(db,sid,year.id,classId);
  const row=(s,x)=>({id:s.id,name:nameOf(s),code:s.student_code,className:classes.find(c=>c.id===s.class_id)?.name||"",...x});
  let rows;
  if(list==="class"){
   if(!cls.mine)throw new ApiError(403,"This is not one of your classes");
   const att=new Map((await checked(db.from("school_attendance_records").select("student_id,status,attendance_on,recorded_at,scanned_at").eq("school_id",sid).eq("class_id",classId).eq("attendance_on",today).limit(1000))).map(a=>[a.student_id,a]));
   rows=students.map(s=>{const a=att.get(s.id);return row(s,{status:a?.status||null,at:attendanceTime(a)});});
  }else if(list==="meal"){
   const meal=q.get("meal");if(!MEALS.includes(meal))throw new ApiError(400,"Choose breakfast, lunch or dinner");
   const ate=new Map((await pages(()=>db.from("school_meal_scans").select("student_id,served_at").eq("school_id",sid).eq("served_on",today).eq("meal",meal).order("id"))).map(m=>[m.student_id,m.served_at]));
   rows=students.map(s=>row(s,{at:ate.get(s.id)||null}));
  }else if(list==="fees"){
   const owe=await studentBalances(db,sid,students.map(s=>s.id));
   rows=students.map(s=>{const b=s.fees_free?null:owe.get(s.id);return row(s,{owes:!!b,free:!!s.fees_free,...(ctx.amounts&&b?{owed:b.total}:{})});});
  }else if(list==="cards"){
   if(!ctx.manager)throw new ApiError(403,"Only the school owner and principals print the cards of a class");
   const ids=students.map(s=>s.id),[photos,qrs]=await Promise.all([studentPhotoUrls(db,sid,ids),studentQrCodes(db,sid,ids)]);
   rows=students.map(s=>row(s,{dateOfBirth:s.date_of_birth,photo:photos.get(s.id)||null,qr:qrs.get(s.id)||null,placement:{level:cls.level,option:cls.section,className:cls.name,year:year.name}}));
  }else throw new ApiError(400,"Unknown list");
  return Response.json({list,today,rows},{headers:noStore});
 }catch(e){return jsonError(e);}
}

export async function POST(request,{params}){
 try{
  const {code}=await params,ctx=await context(request,code),{db,school,user,year,today}=ctx,sid=school.id;
  const body=await request.json().catch(()=>({})),action=String(body.action||"");
  if(action==="staff"){
   needManager(ctx);
   // From the camera (scan) or, when a card is lost, from the name in the list (userId).
   let id;
   if(body.userId)id=validateUuid(body.userId,"staff member");
   else{
    const seen=readStaffQr(body.scan,school.school_code);
    if(seen.error)throw new ApiError(400,seen.error);
    const qr=await checked(db.from("school_staff_qr").select("auth_user_id").eq("school_id",sid).eq("token",seen.token).maybeSingle());
    if(!qr)throw new ApiError(404,"This QR code is not known at this school");
    id=qr.auth_user_id;
   }
   const [p]=await staffOf(db,sid,id);
   if(!p)throw new ApiError(400,"This person no longer works at the school");
   const person={id:p.id,name:p.name,code:p.position,className:"",photo:null};
   if(body.save===false){
    const had=await checked(db.from("school_staff_arrivals").select("arrived_at").eq("school_id",sid).eq("auth_user_id",id).eq("arrived_on",today).maybeSingle());
    return Response.json({action,student:person,...(had?{arrival:{already:true,at:had.arrived_at}}:{confirm:true})},{headers:noStore});
   }
   const arrival=await checked(db.rpc("school_scan_staff",{p_school:sid,p_user:id,p_actor:user.id}));
   return Response.json({action,student:person,arrival},{headers:noStore});
  }
  if(!["look","class","meal"].includes(action))throw new ApiError(400,"Unknown action");
  const seen=readStudentQr(body.scan,school.school_code);
  if(seen.error)throw new ApiError(400,seen.error);
  let query=db.from("school_students").select("id,student_code,first_name,last_name,status,fees_free").eq("school_id",sid);
  if(seen.token){
   const qr=await checked(db.from("school_student_qr").select("student_id").eq("school_id",sid).eq("token",seen.token).maybeSingle());
   if(!qr)throw new ApiError(404,"This QR code is not known at this school");
   query=query.eq("id",qr.student_id);
  }else query=query.eq("student_code",seen.studentCode);
  const s=await checked(query.maybeSingle());
  if(!s)throw new ApiError(404,"No student with this Student ID at this school");
  if(s.status!=="active")throw new ApiError(400,nameOf(s)+" is no longer a student at this school");
  const enr=year?await checked(db.from("school_student_enrollments").select("class_id").eq("school_id",sid).eq("student_id",s.id).eq("academic_year_id",year.id).eq("status","active").maybeSingle()):null;
  const [cls,photos]=await Promise.all([
   enr?checked(db.from("school_classes").select("name,section").eq("school_id",sid).eq("id",enr.class_id).maybeSingle()):null,
   studentPhotoUrls(db,sid,[s.id],900)]);
  const student={id:s.id,name:nameOf(s),code:s.student_code,className:classOf(cls),photo:photos.get(s.id)||null};
  if(action==="class"){
   // Fees are never shown while attendance is taken in front of the class.
   const attendance=await checked(db.rpc("school_scan_attendance",{p_school:sid,p_student:s.id,p_status:String(body.status||"present"),p_actor:user.id}));
   return Response.json({action,student,attendance},{headers:noStore});
  }
  const [owe,bill]=await Promise.all([studentBalances(db,sid,[s.id]),
   checked(db.from("school_fee_invoices").select("id").eq("school_id",sid).eq("student_id",s.id).eq("status","issued").limit(1))]);
  const b=owe.get(s.id),fees=feeState({feesFree:s.fees_free,balance:b,hasBills:bill.length>0});
  if(fees.state==="owes"){
   fees.lateSince=b.bills.map(x=>x.dueOn).filter(d=>d&&d<today).sort()[0]||null;
   if(ctx.amounts)fees.owed=b.total;
  }
  if(action==="meal"){
   const meal=String(body.meal||"");
   if(!MEALS.includes(meal))throw new ApiError(400,"Choose breakfast, lunch or dinner");
   // A student who owes fees is not written down until the person at the door decides.
   if(fees.state==="owes"&&body.allow!==true){
    const had=await checked(db.from("school_meal_scans").select("served_at").eq("school_id",sid).eq("student_id",s.id).eq("served_on",today).eq("meal",meal).maybeSingle());
    return Response.json({action,student,fees,...(had?{meal:{already:true,meal,at:had.served_at}}:{decide:true})},{headers:noStore});
   }
   const done=await checked(db.rpc("school_scan_meal",{p_school:sid,p_student:s.id,p_meal:meal,p_actor:user.id}));
   return Response.json({action,student,fees,meal:done},{headers:noStore});
  }
  const [att,meals]=await Promise.all([
   checked(db.from("school_attendance_records").select("status,attendance_on,recorded_at,scanned_at").eq("school_id",sid).eq("student_id",s.id).eq("attendance_on",today).limit(1)),
   checked(db.from("school_meal_scans").select("meal,served_at").eq("school_id",sid).eq("student_id",s.id).eq("served_on",today).order("served_at"))]);
  return Response.json({action,student,fees,day:{attendance:att[0]?{status:att[0].status,at:attendanceTime(att[0])}:null,meals:meals.map(m=>({meal:m.meal,at:m.served_at}))}},{headers:noStore});
 }catch(e){return jsonError(e);}
}
