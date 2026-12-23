import {SCHOOL_LEVELS} from "../../../../../lib/school-levels.mjs";
import {
  schoolAdminContext,requireSchoolPermission,requireSchoolOwner,
  validatedAdminPermissions,schoolAdminText,schoolAdminAudit,schoolAdminCan
} from "../../../../../lib/school-admin.mjs";
import {ApiError,checked,validateUuid,jsonError,supabaseConfig} from "../../../../../lib/platform-server.js";
import {catalogPosition,normalizeCustomRole,roleLabel,SUGGESTED_ROLES,REPORT_WORKFLOW,FINANCE_SWITCHES,COMMS_SWITCHES} from "../../../../../lib/school-custom-roles.mjs";
import {ADMISSIONS_PERMISSIONS} from "../../../../../lib/school-admissions-permissions.mjs";
import {generatePassword,usernameCandidates,usernameBase,staffLoginEmail,usernameFromEmail,nameParts,SCHOOL_ISSUED,ALREADY_TAKEN} from "../../../../../lib/school-staff-logins.mjs";

export const runtime="nodejs";
export const dynamic="force-dynamic";

const roles=["school_owner","school_admin","teacher","staff"];
const noStore={"Cache-Control":"no-store"};

function validDate(raw){
 if(typeof raw!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(raw))throw new ApiError(400,"Enter a valid YYYY-MM-DD date");
 const d=new Date(raw+"T00:00:00Z");
 if(Number.isNaN(d.getTime())||d.toISOString().slice(0,10)!==raw)
   throw new ApiError(400,"Enter an actual calendar date");
 return raw;
}
function allowedInvitedRole(role){
 if(!["school_admin","teacher","staff"].includes(role))
   throw new ApiError(400,"Only school administrators, teachers and staff can be invited in this module");
 return role;
}
const ROLE_COLS="id,name,description,base_role,admin_permissions,admissions_permissions,report_permissions,finance_permissions,comms_permissions,active,created_at";
const roleOut=r=>({id:r.id,name:r.name,description:r.description,baseRole:r.base_role,adminPermissions:r.admin_permissions||[],
 admissionsPermissions:r.admissions_permissions||[],reportPermissions:r.report_permissions||[],financePermissions:r.finance_permissions||[],commsPermissions:r.comms_permissions||[]});
const ROLES_NOT_READY="Custom roles are being switched on for this school. Try again in a few minutes.";
const missingTable=e=>!!e?.notReady;
// Custom role tables arrive with a database update; until then the page keeps working without them.
async function rq(promise){
 const {data,error}=await promise;
 if(!error)return data;
 if(/^(42P01|PGRST20[0-9])$/.test(String(error.code||""))||/does not exist|schema cache|Could not find the table/i.test(String(error.message||""))){
  const e=new ApiError(503,ROLES_NOT_READY);e.notReady=true;throw e;}
 return checked(Promise.resolve({data,error}));
}
async function customRole(db,schoolId,id){
 const row=await rq(db.from("school_custom_roles").select(ROLE_COLS).eq("school_id",schoolId).eq("id",validateUuid(id,"role")).eq("active",true).maybeSingle());
 if(!row)throw new ApiError(404,"That role no longer exists in this school");
 return row;
}
// Gives a member the permissions bundled in a custom role, through the same audited functions the
// individual switches use. Administrator and admissions switches apply to administrators only.
async function applyCustomRole(db,school,actor,target,role,reason){
 if(role.base_role==="school_admin"&&target!==actor.id){
  await checked(db.rpc("school_set_admin_permissions",{p_school_id:school.id,p_target:target,
   p_permissions:role.admin_permissions||[],p_reason:reason,p_actor:actor.id}));
  await checked(db.rpc("school_set_admissions_permissions",{p_school_id:school.id,p_target:target,
   p_permissions:role.admissions_permissions||[],p_reason:reason,p_actor:actor.id}));
 }
 await setAccess(db,school,actor,target,{reports:role.report_permissions||[],
  finance:role.base_role==="teacher"?null:(role.finance_permissions||[]),
  comms:role.base_role==="school_admin"&&target!==actor.id?(role.comms_permissions||[]):null},reason);
 await rq(db.from("school_member_custom_roles").upsert({school_id:school.id,auth_user_id:target,custom_role_id:role.id,
  assigned_by:actor.id,assigned_at:new Date().toISOString()},{onConflict:"school_id,auth_user_id"}));
}
// Report, money and messages switches of one person. null leaves an area as it is. Money works for
// administrator and staff accounts, messages for administrators (the database checks this again).
async function setAccess(db,school,actor,target,{reports,finance,comms},reason){
 const why=String(reason||"Access updated").padEnd(8,".").slice(0,500);
 if(reports)await checked(db.rpc("school_set_report_roles",{p_school:school.id,p_target:target,p_permissions:reports,p_actor:actor.id}));
 if(finance)await checked(db.rpc("school_finance_set_permissions",{p_school:school.id,p_target:target,p_permissions:finance,p_reason:why,p_actor:actor.id}));
 if(comms)await checked(db.rpc("school_set_comms_permissions",{p_school:school.id,p_target:target,p_permissions:comms,p_reason:why,p_actor:actor.id}));
}
const pickIds=(list,ids)=>Array.isArray(list)?[...new Set(list.filter(x=>ids.includes(x)))]:[];
// A position from the standard list becomes one of the school's own roles the first time it is used
// (a role with the same name, in any letter case, is reused).
async function positionRole(db,school,actor,name){
 const pos=catalogPosition(name);
 if(!pos)throw new ApiError(400,"That position is not in the list");
 const have=await rq(db.from("school_custom_roles").select(ROLE_COLS).eq("school_id",school.id).eq("active",true).limit(300));
 const found=have.find(r=>r.name.toLowerCase()===pos.name.toLowerCase());
 if(found)return found;
 const n=normalizeCustomRole(pos);
 const row=await rq(db.from("school_custom_roles").insert({school_id:school.id,name:n.name,description:n.description,base_role:n.baseRole,
  admin_permissions:n.adminPermissions,admissions_permissions:n.admissionsPermissions,report_permissions:n.reportPermissions,
  finance_permissions:n.financePermissions,comms_permissions:n.commsPermissions,created_by:actor.id}).select(ROLE_COLS).single());
 await schoolAdminAudit(db,school.id,actor.id,"people.custom_role_saved",{id:row.id,name:row.name});
 return row;
}
// A school-issued login (username + password) for one of this school's staff, teachers or administrators.
// Admins may only be handled by the school owner; nobody manages their own account or the owner's here.
async function issuedMember(db,school,actor,userId){
 const target=validateUuid(userId,"staff");
 if(target===actor.id)throw new ApiError(400,"Use Change my password for your own account");
 const rows=await checked(db.from("school_memberships").select("role,active").eq("school_id",school.id).eq("auth_user_id",target));
 if(rows.some(r=>r.role==="school_owner"))throw new ApiError(403,"The school owner's account cannot be changed here");
 const m=rows.find(r=>["school_admin","teacher","staff"].includes(r.role));
 if(!m)throw new ApiError(404,"This person is not on this school's team");
 if(m.role==="school_admin")requireSchoolOwner(actor);
 const {data:found}=await db.auth.admin.getUserById(target);
 const user=found?.user;
 if(!user)throw new ApiError(404,"Account not found");
 return {target,role:m.role,active:m.active,user,email:user.email||""};
}
// Usernames already used at this school that start like this name. Supabase answers a taken address on
// update with a generic error, so free names are found first instead of guessed from errors.
async function takenUsernames(code,first,last){
 const {url,secret}=supabaseConfig();
 const response=await fetch(url+"/auth/v1/admin/users?page=1&per_page=1000&filter="+encodeURIComponent(usernameBase(first,last)),
  {headers:{apikey:secret,Authorization:"Bearer "+secret},cache:"no-store"});
 if(!response.ok)throw new ApiError(502,"Usernames could not be checked. Try again.");
 const body=await response.json().catch(()=>({}));
 return new Set((body.users||[]).map(u=>usernameFromEmail(code,u.email)).filter(Boolean));
}
function requireIssued(email){
 if(!SCHOOL_ISSUED.test(email))
  throw new ApiError(409,"This person signs in with their own email address. They can use Forgot password on the sign-in page.");
}
async function assertSchoolRow(db,table,schoolId,id){
 const row=await checked(db.from(table).select("id").eq("school_id",schoolId).eq("id",id).maybeSingle());
 if(!row)throw new ApiError(404,"Record not found in this school");
 return row;
}

export async function GET(request,{params}){
 try{
  const {code}=await params;
  const {db,school,actor}=await schoolAdminContext(request,code);
  const [publishedBrand,draftBrand]=await Promise.all([
    checked(db.from("platform_school_sites").select("logo_url,primary_color")
      .eq("school_id",school.id).maybeSingle()),
    checked(db.from("school_site_drafts").select("logo_url,primary_color")
      .eq("school_id",school.id).maybeSingle())
  ]);
  const brand=publishedBrand?.logo_url?publishedBrand:(draftBrand||publishedBrand);
  let admissionsPermissions=[];
  if(!actor.isOwner){
    const grants=await checked(db.from("school_admissions_permissions")
      .select("permissions").eq("school_id",school.id)
      .eq("auth_user_id",actor.id).maybeSingle());
    admissionsPermissions=Array.isArray(grants?.permissions)?grants.permissions:[];
  }
  let reportPermissions=[];
  if(!actor.isOwner){
    const grants=await checked(db.from("school_report_admin_permissions")
      .select("permissions").eq("school_id",school.id)
      .eq("auth_user_id",actor.id).maybeSingle());
    reportPermissions=Array.isArray(grants?.permissions)?grants.permissions:[];
  }
  let communicationPermissions=[];
  if(!actor.isOwner){
    const grants=await checked(db.from("school_communication_permissions")
      .select("permissions").eq("school_id",school.id)
      .eq("auth_user_id",actor.id).maybeSingle());
    communicationPermissions=Array.isArray(grants?.permissions)?grants.permissions:[];
  }
  let financePermissions=[];
  if(!actor.isOwner){
    const grants=await checked(db.from("school_finance_permissions")
      .select("permissions").eq("school_id",school.id)
      .eq("auth_user_id",actor.id).maybeSingle());
    financePermissions=Array.isArray(grants?.permissions)?grants.permissions:[];
  }
  const enrichedActor={...actor,admissionsPermissions,reportPermissions,communicationPermissions,financePermissions};
  const data={school:{name:school.name,code:school.school_code,status:school.status,
    logoUrl:brand?.logo_url||null,primaryColor:/^#[0-9a-f]{6}$/i.test(brand?.primary_color||"")?
      brand.primary_color:"#204a78"},
    actor:enrichedActor,team:[],invites:[],years:[],classes:[],subjects:[],classSubjects:[],audit:[]};
  if(schoolAdminCan(actor,"people.read")){
    const [members,invites]=await Promise.all([
      checked(db.from("school_memberships")
        .select("school_id,auth_user_id,role,active,joined_at")
        .eq("school_id",school.id).in("role",roles).order("joined_at",{ascending:false}).limit(300)),
      checked(db.from("school_role_invites")
        .select("id,email,role,permissions,status,expires_at,claimed_by,claimed_at,created_at")
        .eq("school_id",school.id).order("created_at",{ascending:false}).limit(300))
    ]);
    const claimEmails=new Map(invites.filter(inv=>inv.claimed_by).map(inv=>[inv.claimed_by+"#"+inv.role,inv.email]));
    data.team=members.map(m=>({...m,email:m.role==="school_owner"?school.owner_email:
      claimEmails.get(m.auth_user_id+"#"+m.role)||null}));
    data.invites=invites;
    // Names come from the account profile so the owner sees people, not account numbers.
    const ids=[...new Set(data.team.map(m=>m.auth_user_id))].slice(0,300);
    const profiles=new Map(await Promise.all(ids.map(async id=>{
      const {data:u}=await db.auth.admin.getUserById(id);const meta=u?.user?.user_metadata||{};
      return [id,{name:meta.display_name||meta.full_name||meta.name||"",email:u?.user?.email||"",lastSignIn:u?.user?.last_sign_in_at||null}];})));
    data.team=data.team.map(m=>{const p=profiles.get(m.auth_user_id)||{};
      const username=usernameFromEmail(school.school_code,p.email);
      const email=username||m.email||(p.email&&!/\.test$/i.test(p.email)?p.email:"")||p.email||"";
      return {...m,name:p.name||"",lastSignIn:p.lastSignIn||null,email,username,schoolIssued:SCHOOL_ISSUED.test(p.email||""),
        platformSupport:!!process.env.PLATFORM_OWNER_USER_ID&&m.auth_user_id===process.env.PLATFORM_OWNER_USER_ID.trim().toLowerCase()};});
    data.customRolesReady=true;data.customRoles=[];
    try{
      const [defs,held,inviteRoles]=await Promise.all([
        rq(db.from("school_custom_roles").select(ROLE_COLS).eq("school_id",school.id).eq("active",true).order("name").limit(200)),
        rq(db.from("school_member_custom_roles").select("auth_user_id,custom_role_id").eq("school_id",school.id).limit(1000)),
        rq(db.from("school_invite_custom_roles").select("invite_id,custom_role_id").eq("school_id",school.id).limit(1000))]);
      data.customRoles=defs.map(roleOut);
      const byRole=new Map(defs.map(r=>[r.id,r]));
      const holder=new Map(held.map(h=>[h.auth_user_id,h.custom_role_id]));
      // A person invited with a custom role receives it once they have accepted the invitation.
      if(actor.isOwner){
        const invRole=new Map(inviteRoles.map(x=>[x.invite_id,x.custom_role_id]));
        for(const inv of invites.filter(i=>i.claimed_by&&invRole.has(i.id)&&!holder.has(i.claimed_by))){
          const role=byRole.get(invRole.get(inv.id));
          if(!role||!data.team.some(m=>m.auth_user_id===inv.claimed_by&&m.active&&m.role===role.base_role))continue;
          try{await applyCustomRole(db,school,actor,inv.claimed_by,role,"Role given with the accepted invitation");holder.set(inv.claimed_by,role.id);}catch{}
        }
        data.invites=invites.map(i=>({...i,customRole:byRole.get(invRole.get(i.id))?.name||""}));
      }
      data.team=data.team.map(m=>{const r=byRole.get(holder.get(m.auth_user_id));return {...m,customRoleId:r?.id||null,customRole:r?.name||""};});
    }catch(e){if(!missingTable(e))console.error("custom roles unavailable",e?.message||e);data.customRolesReady=false;}
    if(actor.isOwner){
      const [ad,fi,co,re]=await Promise.all(["school_admissions_permissions","school_finance_permissions","school_communication_permissions","school_report_roles"]
        .map(t=>checked(db.from(t).select("auth_user_id,permissions").eq("school_id",school.id).limit(1000))));
      const by=rows=>new Map(rows.map(r=>[r.auth_user_id,r.permissions||[]]));
      const [mAd,mFi,mCo,mRe]=[by(ad),by(fi),by(co),by(re)];
      data.team=data.team.map(m=>({...m,access:{admissions:mAd.get(m.auth_user_id)||[],finance:mFi.get(m.auth_user_id)||[],comms:mCo.get(m.auth_user_id)||[],reports:mRe.get(m.auth_user_id)||[]}}));
    }
    const admins=data.team.filter(m=>m.role==="school_admin");
    if(admins.length){
      const grants=await checked(db.from("school_admin_permissions")
        .select("auth_user_id,permissions").eq("school_id",school.id));
      const byId=new Map(grants.map(g=>[g.auth_user_id,g.permissions]));
      data.team=data.team.map(m=>m.role==="school_admin"?
        {...m,permissions:byId.get(m.auth_user_id)||[]} : m);
    }
  }
  if(schoolAdminCan(actor,"academics.read")){
    // The levels the owner chose in School setup decide which levels a class can belong to.
    const setup=await checked(db.from("school_onboarding").select("education_levels").eq("school_id",school.id).maybeSingle());
    data.offeredLevels=Array.isArray(setup?.education_levels)?setup.education_levels:[];
    [data.years,data.classes,data.subjects,data.classSubjects]=await Promise.all([
      checked(db.from("school_academic_years")
        .select("id,name,starts_on,ends_on,status").eq("school_id",school.id)
        .order("starts_on",{ascending:false}).limit(250)),
      checked(db.from("school_classes")
        .select("id,academic_year_id,name,level,level_band,section,capacity,status").eq("school_id",school.id)
        .order("name",{ascending:true}).limit(500)),
      checked(db.from("school_subjects")
        .select("id,code,name").eq("school_id",school.id)
        .order("name",{ascending:true}).limit(500)),
      checked(db.from("school_class_subjects")
        .select("class_id,subject_id").eq("school_id",school.id).limit(1000))
    ]);
  }
  if(schoolAdminCan(actor,"audit.read")){
    data.audit=await checked(db.from("school_admin_audit")
      .select("id,event,actor_id,metadata,created_at")
      .eq("school_id",school.id).order("created_at",{ascending:false}).limit(100));
  }
  return Response.json(data,{headers:noStore});
 }catch(err){return jsonError(err)}
}

export async function POST(request,{params}){
 try{
  const {code}=await params;
  const {db,school,actor,token}=await schoolAdminContext(request,code);
  const body=await request.json().catch(()=>({}));
  const action=String(body.action||"");
  let result;
  if(action==="member.invite"){
    requireSchoolPermission(actor,"people.invite");
    const email=schoolAdminText(body.email||"",254).toLowerCase();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new ApiError(400,"Enter a valid staff email address");
    const role=allowedInvitedRole(body.role);
    if(role==="school_admin")requireSchoolOwner(actor);
    if(body.position)requireSchoolOwner(actor);
    const custom=body.customRoleId?await customRole(db,school.id,body.customRoleId):body.position?await positionRole(db,school,actor,body.position):null;
    if(custom){requireSchoolOwner(actor);if(custom.base_role!==role)throw new ApiError(400,"That custom role uses a different account type");}
    const permissions=role==="school_admin"?validatedAdminPermissions(custom?custom.admin_permissions:(body.permissions||[])):[];
    result=await checked(db.rpc("school_invite_member",{
      p_school_id:school.id,p_email:email,p_role:role,
      p_permissions:permissions,p_actor:actor.id
    }));
    // The database grant is pending until the verified recipient claims it.
    // Invitation email uses Supabase Auth for NEW users only; existing users
    // can sign in at the same school's login URL and accept their pending role.
    let mailStatus="not_sent";
    const base=String(process.env.APP_PUBLIC_URL||"").replace(/\/$/,"");
    const loginPath="/s/"+school.school_code+"/login?role="+encodeURIComponent(role);
    if(/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(base)||
        /^http:\/\/localhost(?::\d+)?$/.test(base)){
      const {error:mailError}=await db.auth.admin.inviteUserByEmail(email,{
        redirectTo:base+loginPath
      });
      mailStatus=mailError?"provider_rejected_or_existing_user":"provider_accepted";
    }
    if(custom){const inviteId=result?.invite_id||result?.id;
      if(inviteId)await rq(db.from("school_invite_custom_roles").upsert({invite_id:inviteId,school_id:school.id,custom_role_id:custom.id},{onConflict:"invite_id"}));}
    result={...result,email,mailStatus,loginPath};
  }else if(action==="admin.permissions"){
    requireSchoolOwner(actor);
    const target=validateUuid(body.userId,"staff");
    const permissions=validatedAdminPermissions(body.permissions||[]);
    const reason=schoolAdminText(body.reason||"",500);
    if(reason.length<8)throw new ApiError(400,"Enter an audit reason of at least 8 characters");
    result=await checked(db.rpc("school_set_admin_permissions",{
      p_school_id:school.id,p_target:target,p_permissions:permissions,
      p_reason:reason,p_actor:actor.id
    }));
  }else if(action==="member.access"){
    // Everything one person may do, in one save: school management, admissions, money, messages and reports.
    requireSchoolOwner(actor);
    const target=validateUuid(body.userId,"staff");
    if(target===actor.id)throw new ApiError(400,"The school owner already has every permission");
    const reason=schoolAdminText(body.reason||"",500);
    if(reason.length<8)throw new ApiError(400,"Enter a reason of at least 8 characters");
    const held=await checked(db.from("school_memberships").select("role").eq("school_id",school.id).eq("auth_user_id",target).eq("active",true).in("role",["school_admin","teacher","staff"]));
    if(!held.length)throw new ApiError(404,"Choose an active member of this school");
    const admin=held.some(m=>m.role==="school_admin"),money=admin||held.some(m=>m.role==="staff");
    if(admin){
      await checked(db.rpc("school_set_admin_permissions",{p_school_id:school.id,p_target:target,p_permissions:validatedAdminPermissions(body.admin||[]),p_reason:reason,p_actor:actor.id}));
      await checked(db.rpc("school_set_admissions_permissions",{p_school_id:school.id,p_target:target,p_permissions:pickIds(body.admissions,ADMISSIONS_PERMISSIONS),p_reason:reason,p_actor:actor.id}));
    }
    await setAccess(db,school,actor,target,{reports:pickIds(body.reports,REPORT_WORKFLOW.map(x=>x.id)),
      finance:money?pickIds(body.finance,FINANCE_SWITCHES.map(x=>x.id)):null,
      comms:admin?pickIds(body.comms,COMMS_SWITCHES.map(x=>x.id)):null},reason);
    await schoolAdminAudit(db,school.id,actor.id,"people.access_changed",{target});
    result={saved:true};
  }else if(action==="member.revoke"){
    requireSchoolPermission(actor,"people.manage");
    const target=validateUuid(body.userId,"staff");
    const role=allowedInvitedRole(body.role);
    if(role==="school_admin")requireSchoolOwner(actor);
    const reason=schoolAdminText(body.reason||"",500);
    if(reason.length<8)throw new ApiError(400,"Enter an audit reason");
    result=await checked(db.rpc("school_revoke_member",{
      p_school_id:school.id,p_target:target,p_role:role,
      p_reason:reason,p_actor:actor.id
    }));
  }else if(action==="member.remove"){
    // Takes a person off the school's staff: every role they hold here, their classes and their sign-in.
    // Past records keep their name, and "Turn on access" brings them back.
    requireSchoolPermission(actor,"people.manage");
    const target=validateUuid(body.userId,"staff");
    if(target===actor.id)throw new ApiError(400,"You cannot remove yourself");
    const reason=schoolAdminText(body.reason||"",500);
    if(reason.length<8)throw new ApiError(400,"Write why this person is removed (at least 8 letters)");
    const held=await checked(db.from("school_memberships").select("role").eq("school_id",school.id).eq("auth_user_id",target).eq("active",true));
    if(held.some(r=>r.role==="school_owner"))throw new ApiError(403,"The school owner cannot be removed here");
    if(held.some(r=>r.role==="school_admin"))requireSchoolOwner(actor);
    if(!held.length)throw new ApiError(404,"This person is not on the staff list any more");
    for(const r of held)await checked(db.rpc("school_revoke_member",{p_school_id:school.id,p_target:target,p_role:r.role,p_reason:reason,p_actor:actor.id}));
    const freed=await checked(db.from("school_teacher_assignments").update({active:false}).eq("school_id",school.id).eq("teacher_id",target).eq("active",true).select("class_id"));
    // A school-issued login belongs to this school only, so the account is blocked from signing in.
    const {data:found}=await db.auth.admin.getUserById(target);
    let signInBlocked=true;
    if(SCHOOL_ISSUED.test(found?.user?.email||"")){const {error}=await db.auth.admin.updateUserById(target,{ban_duration:"876000h"});signInBlocked=!error;}
    await schoolAdminAudit(db,school.id,actor.id,"people.removed",{target,roles:held.map(r=>r.role),classes:freed.length,reason});
    result={userId:target,classes:freed.length,signInBlocked};
  }else if(action==="role.save"){
    requireSchoolOwner(actor);
    let role;try{role=normalizeCustomRole(body);}catch(e){throw new ApiError(400,e.message);}
    const row={school_id:school.id,name:role.name,description:role.description,base_role:role.baseRole,
      admin_permissions:role.adminPermissions,admissions_permissions:role.admissionsPermissions,report_permissions:role.reportPermissions,
      finance_permissions:role.financePermissions,comms_permissions:role.commsPermissions,updated_at:new Date().toISOString()};
    try{
      if(body.id){
        const before=await customRole(db,school.id,body.id);
        if(before.base_role!==role.baseRole){
          const held=await rq(db.from("school_member_custom_roles").select("auth_user_id").eq("school_id",school.id).eq("custom_role_id",before.id).limit(1));
          if(held.length)throw new ApiError(409,"People hold this role, so its account type cannot change. Create a new role instead.");
        }
        result=await rq(db.from("school_custom_roles").update(row).eq("school_id",school.id).eq("id",before.id).select(ROLE_COLS).single());
        // Everyone holding the role receives the updated switches.
        const held=await rq(db.from("school_member_custom_roles").select("auth_user_id").eq("school_id",school.id).eq("custom_role_id",before.id).limit(500));
        for(const h of held)await applyCustomRole(db,school,actor,h.auth_user_id,result,"Custom role "+result.name+" updated");
      }else{
        result=await rq(db.from("school_custom_roles").insert({...row,created_by:actor.id}).select(ROLE_COLS).single());
      }
    }catch(e){if(missingTable(e))throw new ApiError(503,ROLES_NOT_READY);if(e?.status===409)throw new ApiError(409,"A role with this name already exists");throw e;}
    await schoolAdminAudit(db,school.id,actor.id,"people.custom_role_saved",{id:result.id,name:result.name});
    result=roleOut(result);
  }else if(action==="role.suggested"){
    requireSchoolOwner(actor);
    try{
      const have=await rq(db.from("school_custom_roles").select("name").eq("school_id",school.id).eq("active",true).limit(200));
      const names=new Set(have.map(r=>r.name.toLowerCase()));
      const add=SUGGESTED_ROLES.filter(r=>!names.has(r.name.toLowerCase())).map(r=>({school_id:school.id,name:r.name,description:r.description,base_role:r.baseRole,
        admin_permissions:r.adminPermissions,admissions_permissions:r.admissionsPermissions,report_permissions:r.reportPermissions,
        finance_permissions:r.financePermissions||[],comms_permissions:r.commsPermissions||[],created_by:actor.id}));
      if(add.length)await rq(db.from("school_custom_roles").insert(add));
      result={added:add.length};
    }catch(e){if(missingTable(e))throw new ApiError(503,ROLES_NOT_READY);throw e;}
    await schoolAdminAudit(db,school.id,actor.id,"people.custom_roles_suggested",{added:result.added});
  }else if(action==="role.archive"){
    requireSchoolOwner(actor);
    const role=await customRole(db,school.id,body.id);
    await rq(db.from("school_member_custom_roles").delete().eq("school_id",school.id).eq("custom_role_id",role.id));
    await rq(db.from("school_custom_roles").update({active:false,updated_at:new Date().toISOString()}).eq("school_id",school.id).eq("id",role.id));
    await schoolAdminAudit(db,school.id,actor.id,"people.custom_role_removed",{id:role.id,name:role.name});
    result={removed:role.id};
  }else if(action==="member.customRole"){
    requireSchoolOwner(actor);
    const target=validateUuid(body.userId,"staff");
    const memberships=await checked(db.from("school_memberships").select("role").eq("school_id",school.id).eq("auth_user_id",target).eq("active",true).in("role",["school_admin","teacher","staff"]));
    if(!memberships.length)throw new ApiError(404,"Choose an active member of this school");
    if(!body.customRoleId){
      try{await rq(db.from("school_member_custom_roles").delete().eq("school_id",school.id).eq("auth_user_id",target));}
      catch(e){if(missingTable(e))throw new ApiError(503,ROLES_NOT_READY);throw e;}
      await schoolAdminAudit(db,school.id,actor.id,"people.custom_role_cleared",{target});
      result={cleared:true};
    }else{
      const role=await customRole(db,school.id,body.customRoleId);
      if(!memberships.some(m=>m.role===role.base_role))
        throw new ApiError(400,"This role is for "+role.base_role.replaceAll("_"," ")+" accounts. Invite the person with that account type first.");
      await applyCustomRole(db,school,actor,target,role,"Given the role "+role.name);
      await schoolAdminAudit(db,school.id,actor.id,"people.custom_role_assigned",{target,role:role.name});
      result={assigned:role.name};
    }
  }else if(action==="member.rename"){
    // Correct a staff member's name. It shows on their account, on reports they sign and on payroll.
    requireSchoolPermission(actor,"people.manage");
    const target=validateUuid(body.userId,"staff");
    const name=schoolAdminText(String(body.name||"").replace(/\s+/g," "),120);
    if(name.length<3)throw new ApiError(400,"Write the full name");
    const held=await checked(db.from("school_memberships").select("school_id,role").eq("auth_user_id",target).eq("active",true));
    const here=held.filter(m=>m.school_id===school.id&&m.role!=="student"&&m.role!=="parent");
    if(!here.length)throw new ApiError(404,"This person is not on the staff list any more");
    if(target!==actor.id&&here.some(m=>m.role==="school_owner"||m.role==="school_admin"))requireSchoolOwner(actor);
    if(process.env.PLATFORM_OWNER_USER_ID&&target===process.env.PLATFORM_OWNER_USER_ID.trim().toLowerCase())throw new ApiError(403,"This is the platform support account");
    if(held.some(m=>m.school_id!==school.id))throw new ApiError(409,"This person also uses this login at another school, so the name cannot be changed here");
    const {data:found}=await db.auth.admin.getUserById(target);
    if(!found?.user)throw new ApiError(404,"This person is not on the staff list any more");
    const before=String(found.user.user_metadata?.display_name||found.user.user_metadata?.full_name||"");
    const {error}=await db.auth.admin.updateUserById(target,{user_metadata:{...(found.user.user_metadata||{}),display_name:name,full_name:name}});
    if(error)throw new ApiError(502,"The name could not be saved");
    await schoolAdminAudit(db,school.id,actor.id,"people.renamed",{target,before,after:name});
    result={userId:target,name};
  }else if(action==="member.position"){
    // One step to change what someone does: pick a job role (the school's own, one from the position list,
    // or just an account type). If the job uses a different account type, the account type changes too.
    requireSchoolOwner(actor);
    const target=validateUuid(body.userId,"staff");
    // The owner may give themself a job too; their existing access is never removed (they cannot revoke themself).
    const self=target===actor.id;
    const fromRole=String(body.fromRole||"");
    if(!["school_admin","teacher","staff"].includes(fromRole))throw new ApiError(400,"Choose the person's current account");
    const current=await checked(db.from("school_memberships").select("role").eq("school_id",school.id).eq("auth_user_id",target).eq("active",true).in("role",["school_admin","teacher","staff"]));
    if(!current.some(m=>m.role===fromRole))throw new ApiError(404,"Choose an active member of this school");
    let role=null,newBase=fromRole;
    try{
      if(body.customRoleId)role=await customRole(db,school.id,body.customRoleId);
      else if(body.position)role=await positionRole(db,school,actor,body.position);
      else if(body.accountType){
        if(!["school_admin","teacher","staff"].includes(body.accountType))throw new ApiError(400,"Choose an account type");
        newBase=body.accountType;
      }
      if(role)newBase=role.base_role;
      const reason="Position changed to "+(role?.name||roleLabel(newBase));
      if(newBase!==fromRole){
        await checked(db.from("school_memberships").upsert({school_id:school.id,auth_user_id:target,role:newBase,active:true},{onConflict:"school_id,auth_user_id,role"}));
        if(!self&&!(fromRole==="teacher"&&body.keepTeaching===true)){
          if(fromRole==="school_admin"){
            await checked(db.rpc("school_set_admin_permissions",{p_school_id:school.id,p_target:target,p_permissions:[],p_reason:reason,p_actor:actor.id}));
            await checked(db.rpc("school_set_admissions_permissions",{p_school_id:school.id,p_target:target,p_permissions:[],p_reason:reason,p_actor:actor.id}));
          }
          await checked(db.rpc("school_revoke_member",{p_school_id:school.id,p_target:target,p_role:fromRole,p_reason:reason,p_actor:actor.id}));
        }
      }
      if(role)await applyCustomRole(db,school,actor,target,role,"Given the role "+role.name);
      else{
        await rq(db.from("school_member_custom_roles").delete().eq("school_id",school.id).eq("auth_user_id",target));
        if(newBase!==fromRole)await checked(db.rpc("school_set_report_roles",{p_school:school.id,p_target:target,p_permissions:[],p_actor:actor.id}));
      }
    }catch(e){if(missingTable(e))throw new ApiError(503,ROLES_NOT_READY);if(e?.status===409)throw new ApiError(409,"A role with this name already exists");throw e;}
    await schoolAdminAudit(db,school.id,actor.id,"people.position_changed",{target,from:fromRole,to:newBase,role:role?.name||null});
    result={accountType:newBase,role:role?.name||null};
  }else if(action==="member.createLogin"){
    requireSchoolPermission(actor,"people.invite");
    const first=schoolAdminText(body.firstName||"",60),last=schoolAdminText(body.lastName||"",60);
    const role=allowedInvitedRole(body.role);
    if(role==="school_admin")requireSchoolOwner(actor);
    if(body.position)requireSchoolOwner(actor);
    const custom=body.customRoleId?await customRole(db,school.id,body.customRoleId):body.position?await positionRole(db,school,actor,body.position):null;
    if(custom){requireSchoolOwner(actor);if(custom.base_role!==role)throw new ApiError(400,"That job role uses a different account type");}
    const password=generatePassword();
    let created=null,username="";
    for(const u of usernameCandidates(first,last)){
      const {data:made,error}=await db.auth.admin.createUser({email:staffLoginEmail(school.school_code,u),password,email_confirm:true,
        user_metadata:{display_name:(first+" "+last).trim(),first_name:first,last_name:last,staff_login:true,school_code:school.school_code,must_change_password:true}});
      if(made?.user?.id){created=made.user;username=u;break;}
      if(!ALREADY_TAKEN(error))throw new ApiError(502,"The login could not be created. "+(error?.code||""));
    }
    if(!created)throw new ApiError(409,"No free username for this name");
    try{
      await checked(db.from("school_memberships").insert({school_id:school.id,auth_user_id:created.id,role,active:true}));
      if(role==="school_admin"&&!custom)
        await checked(db.rpc("school_set_admin_permissions",{p_school_id:school.id,p_target:created.id,
          p_permissions:validatedAdminPermissions(body.permissions||[]),p_reason:"Login created by the school owner",p_actor:actor.id}));
      if(custom)await applyCustomRole(db,school,actor,created.id,custom,"Given the role "+custom.name);
    }catch(e){
      await db.from("school_memberships").delete().eq("school_id",school.id).eq("auth_user_id",created.id);
      await db.auth.admin.deleteUser(created.id);
      throw e;
    }
    await schoolAdminAudit(db,school.id,actor.id,"people.login_created",{target:created.id,role,username});
    result={userId:created.id,name:(first+" "+last).trim(),username,password,role};
  }else if(action==="member.newPassword"){
    requireSchoolPermission(actor,"people.manage");
    const m=await issuedMember(db,school,actor,body.userId);
    requireIssued(m.email);
    const password=generatePassword();
    const {error}=await db.auth.admin.updateUserById(m.target,{password,user_metadata:{...(m.user.user_metadata||{}),must_change_password:true}});
    if(error)throw new ApiError(502,"The password could not be changed. "+(error.code||""));
    await schoolAdminAudit(db,school.id,actor.id,"people.login_password_reset",{target:m.target});
    result={userId:m.target,username:usernameFromEmail(school.school_code,m.email),password};
  }else if(action==="member.newUsername"){
    requireSchoolPermission(actor,"people.manage");
    const m=await issuedMember(db,school,actor,body.userId);
    requireIssued(m.email);
    const current=usernameFromEmail(school.school_code,m.email);
    const {first,last}=nameParts(m.user.user_metadata);
    const taken=await takenUsernames(school.school_code,first,last);
    let username="";
    for(const u of usernameCandidates(first,last,current))if(!taken.has(u)){username=u;break;}
    if(!username)throw new ApiError(409,"No free username for this name");
    const {error}=await db.auth.admin.updateUserById(m.target,{email:staffLoginEmail(school.school_code,username),email_confirm:true});
    if(error)throw new ApiError(502,"The username could not be changed. "+[error.status,error.code,error.message].filter(Boolean).join(" "));
    await schoolAdminAudit(db,school.id,actor.id,"people.login_username_changed",{target:m.target,from:current,to:username});
    result={userId:m.target,username};
  }else if(action==="member.setAccess"){
    requireSchoolPermission(actor,"people.manage");
    const m=await issuedMember(db,school,actor,body.userId);
    const on=body.on===true;
    if(on){
      await checked(db.from("school_memberships").update({active:true}).eq("school_id",school.id).eq("auth_user_id",m.target).eq("role",m.role));
      if(SCHOOL_ISSUED.test(m.email))await db.auth.admin.updateUserById(m.target,{ban_duration:"none"});
    }else{
      if(m.active)await checked(db.rpc("school_revoke_member",{p_school_id:school.id,p_target:m.target,p_role:m.role,
        p_reason:"Access turned off from People & Access",p_actor:actor.id}));
      // A school-issued login belongs to this school only, so the account itself is blocked from signing in.
      if(SCHOOL_ISSUED.test(m.email)){
        const {error}=await db.auth.admin.updateUserById(m.target,{ban_duration:"876000h"});
        if(error)throw new ApiError(502,"Access was removed but sign-in could not be blocked. "+(error.code||""));
      }
    }
    await schoolAdminAudit(db,school.id,actor.id,on?"people.access_on":"people.access_off",{target:m.target,role:m.role});
    result={userId:m.target,active:on};
  }else if(action==="academic.year"){
    requireSchoolPermission(actor,"academics.manage");
    const name=schoolAdminText(body.name||"",40);
    if(name.length<3)throw new ApiError(400,"Enter an academic year name");
    const starts=validDate(body.startsOn),ends=validDate(body.endsOn);
    if(starts>ends)throw new ApiError(400,"End date cannot precede start date");
    result=await checked(db.from("school_academic_years").insert({
      school_id:school.id,name,starts_on:starts,ends_on:ends,status:"planned",
      created_by:actor.id
    }).select("id,name,status").single());
    await schoolAdminAudit(db,school.id,actor.id,"academic.year_created",{id:result.id,name});
  }else if(action==="academic.yearCurrent"){
    requireSchoolPermission(actor,"academics.manage");
    const id=validateUuid(body.id,"academic year");
    result=await checked(db.rpc("school_set_current_year",{
      p_school_id:school.id,p_year_id:id,p_actor:actor.id
    }));
  }else if(action==="academic.class"){
    requireSchoolPermission(actor,"academics.manage");
    const yearId=validateUuid(body.yearId,"academic year");
    await assertSchoolRow(db,"school_academic_years",school.id,yearId);
    const name=schoolAdminText(body.name||"",100);
    const level=schoolAdminText(body.level||"",100);
    const levelBand=String(body.levelBand||"");
    if(!SCHOOL_LEVELS.includes(levelBand))
      throw new ApiError(400,"Choose the education level this class belongs to");
    const section=schoolAdminText(body.section||"",50,{required:false});
    const cap=body.capacity==null||body.capacity===""?null:Number(body.capacity);
    if(cap!==null&&(!Number.isInteger(cap)||cap<1||cap>2000))
      throw new ApiError(400,"Class capacity must be between 1 and 2000");
    // A class that was removed comes back when the school adds it again with the same name.
    const old=await checked(db.from("school_classes").select("id").eq("school_id",school.id).eq("academic_year_id",yearId)
      .eq("name",name).eq("section",section).eq("status","inactive").maybeSingle());
    result=old?await checked(db.from("school_classes").update({level,level_band:levelBand,capacity:cap,status:"active"}).eq("school_id",school.id).eq("id",old.id).select("id,name").single())
     :await checked(db.from("school_classes").insert({
      school_id:school.id,academic_year_id:yearId,name,level,level_band:levelBand,section,capacity:cap,
      created_by:actor.id
    }).select("id,name").single());
    await schoolAdminAudit(db,school.id,actor.id,"academic.class_created",{id:result.id,yearId});
  }else if(action==="academic.yearEdit"){
    requireSchoolPermission(actor,"academics.manage");
    const id=validateUuid(body.id,"academic year"),name=schoolAdminText(body.name||"",40);
    if(name.length<3)throw new ApiError(400,"Enter an academic year name");
    const starts=validDate(body.startsOn),ends=validDate(body.endsOn);
    if(starts>ends)throw new ApiError(400,"End date cannot precede start date");
    const up=await db.from("school_academic_years").update({name,starts_on:starts,ends_on:ends}).eq("school_id",school.id).eq("id",id).select("id,name");
    if(up.error?.code==="23505")throw new ApiError(409,"Another school year already has this name");
    if(up.error||!up.data.length)throw new ApiError(404,"Academic year not found");
    result=up.data[0];
    await schoolAdminAudit(db,school.id,actor.id,"academic.year_edited",{id,name,starts,ends});
  }else if(action==="academic.classEdit"){
    requireSchoolPermission(actor,"academics.manage");
    const id=validateUuid(body.id,"class");
    const levelBand=String(body.levelBand||"");
    if(!SCHOOL_LEVELS.includes(levelBand))throw new ApiError(400,"Choose the education level this class belongs to");
    const cap=body.capacity==null||body.capacity===""?null:Number(body.capacity);
    if(cap!==null&&(!Number.isInteger(cap)||cap<1||cap>2000))throw new ApiError(400,"Class capacity must be between 1 and 2000");
    const before=await checked(db.from("school_classes").select("name,level,level_band,section,capacity").eq("school_id",school.id).eq("id",id).maybeSingle());
    if(!before)throw new ApiError(404,"Class not found");
    const next={name:schoolAdminText(body.name||"",100),level:schoolAdminText(body.level||body.name||"",100),section:schoolAdminText(body.section||"",50,{required:false}),capacity:cap,
      ...(levelBand!==before.level_band?{level_band:levelBand}:{})};
    const up=await db.from("school_classes").update(next).eq("school_id",school.id).eq("id",id).select("id,name");
    if(up.error?.code==="23505")throw new ApiError(409,"Another class already has this name and stream");
    if(up.error)throw new ApiError(400,/does not offer/.test(up.error.message||"")?"Tick this level under School levels first":"The class could not be saved");
    result=up.data[0];
    await schoolAdminAudit(db,school.id,actor.id,"academic.class_edited",{id,before,after:next});
  }else if(action==="academic.classRemove"){
    // Only a class with no students and no teacher can go; the database checks. Its marks and bills stay on record.
    requireSchoolPermission(actor,"academics.manage");
    const id=validateUuid(body.id,"class");
    const cls=await checked(db.rpc("school_class_remove",{p_school:school.id,p_class:id}));
    await schoolAdminAudit(db,school.id,actor.id,"academic.class_removed",cls);
    result={id,removed:true};
  }else if(action==="academic.subjectEdit"){
    requireSchoolPermission(actor,"academics.manage");
    const id=validateUuid(body.id,"subject"),name=schoolAdminText(body.name||"",100),codeText=schoolAdminText(body.code||"",20).toUpperCase();
    if(name.length<2)throw new ApiError(400,"Subject name is too short");
    if(!/^[A-Z0-9_-]{2,20}$/.test(codeText))throw new ApiError(400,"Subject code must be 2–20 letters/numbers");
    const before=await checked(db.from("school_subjects").select("code,name").eq("school_id",school.id).eq("id",id).maybeSingle());
    const up=await db.from("school_subjects").update({name,code:codeText}).eq("school_id",school.id).eq("id",id).select("id,code,name");
    if(up.error?.code==="23505")throw new ApiError(409,"Another subject already has this code");
    if(up.error||!up.data.length)throw new ApiError(404,"Subject not found");
    result=up.data[0];
    await schoolAdminAudit(db,school.id,actor.id,"academic.subject_edited",{id,before,after:{code:codeText,name}});
  }else if(action==="academic.subjectRemove"){
    requireSchoolPermission(actor,"academics.manage");
    const id=validateUuid(body.id,"subject");
    const used=await checked(db.from("school_class_subjects").select("class_id").eq("school_id",school.id).eq("subject_id",id).limit(1));
    if(used.length)throw new ApiError(409,"A class still studies this subject. Untick it in every class first.");
    const del=await db.from("school_subjects").delete().eq("school_id",school.id).eq("id",id).select("code,name");
    if(del.error)throw new ApiError(409,"This subject already has marks, homework or reports, so it stays.");
    if(!del.data.length)throw new ApiError(404,"Subject not found");
    await schoolAdminAudit(db,school.id,actor.id,"academic.subject_removed",del.data[0]);
    result={id,removed:true};
  }else if(action==="academic.subject"){
    requireSchoolPermission(actor,"academics.manage");
    const codeText=schoolAdminText(body.code||"",20).toUpperCase();
    if(!/^[A-Z0-9_-]{2,20}$/.test(codeText))throw new ApiError(400,"Subject code must be 2–20 letters/numbers");
    const name=schoolAdminText(body.name||"",100);
    if(name.length<2)throw new ApiError(400,"Subject name is too short");
    result=await checked(db.from("school_subjects").insert({
      school_id:school.id,code:codeText,name,created_by:actor.id
    }).select("id,code,name").single());
    await schoolAdminAudit(db,school.id,actor.id,"academic.subject_created",{id:result.id,code:codeText});
  }else if(action==="academic.classSubject"){
    requireSchoolPermission(actor,"academics.manage");
    const classId=validateUuid(body.classId,"class");
    const subjectId=validateUuid(body.subjectId,"subject");
    await Promise.all([
      assertSchoolRow(db,"school_classes",school.id,classId),
      assertSchoolRow(db,"school_subjects",school.id,subjectId)
    ]);
    result=await checked(db.from("school_class_subjects").upsert({
      school_id:school.id,class_id:classId,subject_id:subjectId,created_by:actor.id
    },{onConflict:"school_id,class_id,subject_id"}).select("class_id,subject_id").single());
    await schoolAdminAudit(db,school.id,actor.id,"academic.subject_assigned",{classId,subjectId});
  }else if(action==="academic.classSubjectRemove"){
    requireSchoolPermission(actor,"academics.manage");
    const classId=validateUuid(body.classId,"class");
    const subjectId=validateUuid(body.subjectId,"subject");
    const busy=await checked(db.from("school_teacher_assignments").select("teacher_id").eq("school_id",school.id)
      .eq("class_id",classId).eq("subject_id",subjectId).eq("active",true).limit(1));
    if(busy.length)throw new ApiError(409,"A teacher is still assigned to this subject in this class. Remove the teacher first.");
    const del=await db.from("school_class_subjects").delete().eq("school_id",school.id).eq("class_id",classId).eq("subject_id",subjectId);
    if(del.error)throw new ApiError(409,"This subject already has homework, marks or reports in this class, so it stays linked.");
    await schoolAdminAudit(db,school.id,actor.id,"academic.subject_unassigned",{classId,subjectId});
    result={classId,subjectId,removed:true};
  }else{
    throw new ApiError(400,"Unsupported school administration action");
  }
  return Response.json({ok:true,result},{headers:noStore});
 }catch(err){return jsonError(err)}
}
