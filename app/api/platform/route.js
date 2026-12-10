import {randomInt} from "node:crypto";
import sharp from "sharp";
import { authenticate, requirePermission, requireOwner,  validateUuid, safeText, checked, audit, jsonError, ApiError } from "../../../lib/platform-server.js";
import { loadDashboardExtras, dashboardAction } from "../../../lib/platform-dashboard.js";
import { canTransition, normalizePermissions, ROLE_DEFAULTS, validateTenantInput } from "../../../lib/access.mjs";
import { validateManualPayment,parseDate } from "../../../lib/billing-clock.mjs";
import {validSchoolCodeConfirmation,removeTenantStorage,TENANT_DELETE_PHRASE} from "../../../lib/tenant-purge.mjs";
import {tenantSetup} from "../../../lib/tenant-setup.mjs";
import {createViewAsPass} from "../../../lib/view-as.mjs";
import {importStudentPhotos} from "../../../lib/student-photos.mjs";
import {familyLogins} from "../../../lib/family-logins.mjs";
import {LANDMARKS,landmarkPath} from "../../../lib/rwanda-landmarks.mjs";
import {validSubdomain,suggestSubdomain,schoolAddress} from "../../../lib/school-host.mjs";
import {registerSchoolDomain,verifySchoolDomain,removeSchoolDomain} from "../../../lib/school-domains.mjs";
import {schoolWorkspacePath,validSchoolRole} from "../../../lib/school-roles.mjs";

// Input validators throw plain Errors; report them as 400s with their message
// instead of a generic 500.
const valid = (fn) => {
  try { return fn(); }
  catch (e) { if (e instanceof ApiError) throw e; throw new ApiError(400, e?.message || "Invalid input."); }
};

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request) {
  try {
    const { actor, db } = await authenticate(request);
    if (!actor.active) {
      // Signed-in school members belong in their school, not in the platform console. Only the caller's own memberships are returned.
      const { data: mem } = await db.from("school_memberships").select("school_id,role").eq("auth_user_id", actor.id).eq("active", true);
      let schools = [];
      if (mem && mem.length) {
        const { data: rows } = await db.from("platform_schools").select("id,school_code,name,status").in("id", mem.map((m) => m.school_id));
        schools = (rows || []).filter((r) => ["onboarding", "active"].includes(r.status)).map((r) => ({ code: r.school_code, name: r.name }));
      }
      return Response.json({ actor, needsApproval: true, schools }, { headers: { "Cache-Control": "no-store" } });
    }
    const can = (permission) => actor.isOwner || actor.permissions.includes(permission);
    const data = { actor, needsApproval: false, tenants: [], tickets: [], staff: [], requests: [], methods: [], feeTerms: [], manualPayments: [], sites: [], onboardingReviews: [], audit: [] };
    if (can("tenants.read")) {
      data.tenants = await checked(db.from("platform_schools")
        .select("id,school_code,name,owner_email,status,is_demo,legal_hold,subdomain,created_at,updated_at,company_id,platform_companies(company_code,name)")
        .order("created_at", { ascending: false }).limit(200));
    }
    {
      const extra = await loadDashboardExtras(db, data.tenants);
      data.tenants = data.tenants.map((t) => ({ ...t, ...(extra.profiles[t.id] || {}) }));
      data.plans = extra.plans; data.announcements = extra.announcements; data.health = extra.health; data.reports = extra.reports;
    }
    if (data.tenants.length) {
      // Read-only health summary per school, computed from each school's own records. Never exposes student names.
      try {
        const ids = data.tenants.map((t) => t.id);
        const since = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
        const [stu, att, inv, pay, mem2] = await Promise.all([
          checked(db.from("school_students").select("school_id,created_at").eq("status", "active").in("school_id", ids).limit(20000)),
          checked(db.from("school_attendance_records").select("school_id,status").gte("attendance_on", since).in("school_id", ids).limit(50000)),
          checked(db.from("school_fee_invoices").select("school_id,amount_rwf").eq("status", "issued").in("school_id", ids).limit(50000)),
          checked(db.from("school_fee_payments").select("school_id,amount_rwf").eq("status", "posted").in("school_id", ids).limit(50000)),
          checked(db.from("school_memberships").select("auth_user_id,role").eq("active", true).in("school_id", ids).limit(100000)),
        ]);
        const stats = {};
        for (const id of ids) stats[id] = { students: 0, marked: 0, present: 0, invoiced: 0, collected: 0 };
        for (const r of stu) stats[r.school_id].students += 1;
        for (const r of att) { stats[r.school_id].marked += 1; if (r.status === "present" || r.status === "late") stats[r.school_id].present += 1; }
        for (const r of inv) stats[r.school_id].invoiced += Number(r.amount_rwf) || 0;
        for (const r of pay) stats[r.school_id].collected += Number(r.amount_rwf) || 0;
        data.schoolStats = stats;
        const byMonth = {};
        for (const r of stu) { const k = String(r.created_at).slice(0, 7); byMonth[k] = (byMonth[k] || 0) + 1; }
        data.platformStats = {
          users: new Set(mem2.map((m) => m.auth_user_id)).size,
          teachers: mem2.filter((m) => m.role === "teacher").length,
          studentsByMonth: byMonth,
        };
      } catch (e) { data.schoolStats = {}; }
    }
    if (can("billing.read")) {
      data.feeTerms = await checked(db.from("platform_fee_terms")
        .select("school_id,monthly_fee_rwf,last_paid_on,next_due_on,updated_at").order("next_due_on",{ascending:true}));
      data.manualPayments = await checked(db.from("platform_manual_payments")
        .select("id,school_id,paid_on,amount_rwf,method,reference,notes,state,recorded_at,void_reason")
        .order("recorded_at",{ascending:false}).limit(300));
    }
    if (can("tenants.brand")) {
      data.sites = await checked(db.from("platform_school_sites")
        .select("school_id,tagline,about_text,announcement,logo_url,hero_url,primary_color,contact_email,contact_phone,is_published")
        .limit(200));
    }
    if (actor.isOwner) {
      // Schools where the platform owner has switched on support access (an owner membership of their own).
      const mine = await checked(db.from("school_memberships").select("school_id")
        .eq("auth_user_id", actor.id).eq("role", "school_owner").eq("active", true));
      data.supportSchools = (mine || []).map((m) => m.school_id);
    }
    if (can("tenants.read")) {
      data.onboardingReviews = await checked(db.from("school_onboarding").select("school_id,review_requested_at,current_step")
        .not("review_requested_at","is",null)
        .order("review_requested_at",{ascending:false}).limit(200));
    }
    if (can("tickets.read")) {
      data.tickets = await checked(db.from("platform_tickets")
        .select("id,school_id,title,description,priority,status,assigned_to,created_at,updated_at")
        .order("created_at", { ascending: false }).limit(100));
    }
    if (can("billing.methods")) {
      data.methods = await checked(db.from("platform_payment_methods")
        .select("id,label,type,enabled,is_default,created_at")
        .order("created_at", { ascending: true }));
    }
    if (can("staff.read") || actor.isOwner) {
      data.staff = await checked(db.from("platform_staff")
        .select("auth_user_id,email,role,permissions,active,created_at").order("created_at", { ascending: false }));
    }
    if (actor.isOwner) {
      data.requests = await checked(db.from("platform_staff_requests")
        .select("id,auth_user_id,email,reason,status,created_at").eq("status", "pending")
        .order("created_at", { ascending: false }));
    }
    if (can("audit.read")) {
      data.audit = await checked(db.from("platform_audit")
        .select("id,actor_id,event,resource_id,metadata,created_at").order("created_at", { ascending: false }).limit(80));
    }
    const stats = await checked(db.rpc("platform_owner_stats"));
    const financial = can("billing.read")
      ? { manualCollectedRwf: Number(stats.manualCollectedRwf),
          monthlyExpectedRwf: Number(stats.monthlyExpectedRwf),
          pastDue: Number(stats.pastDue), dueToday: Number(stats.dueToday) }
      : {};
    if (can("billing.read") && !Object.values(financial).every(Number.isSafeInteger)) {
      throw new ApiError(500,"Platform financial totals exceed safe whole-RWF display limits.");
    }
    const totals = {
      tenants: can("tenants.read") ? Number(stats.tenants) : 0,
      ...Object.fromEntries(["onboarding","active","paused","suspended","archived","deletion_requested"]
        .map(state => [state, can("tenants.read") ? Number(stats[state]) : 0])),
      ticketsOpen: can("tickets.read") ? Number(stats.ticketsOpen) : 0,
      ...financial
    };
    return Response.json({
      ...data, totals, roleDefaults: actor.isOwner ? ROLE_DEFAULTS : undefined
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) { return jsonError(err); }
}

export async function POST(request) {
  try {
    const { actor, db, token } = await authenticate(request);
    const body = await request.json().catch(() => ({}));
    const action = String(body?.action || "");
    let result = null;

    if (action === "tenant.demo.create") {
      requireOwner(actor); 
      result=await checked(db.rpc("platform_create_demo_school",{p_actor:actor.id}));
      // Sample branding is physically stored in this school's own Storage
      // prefix, so the permanent-deletion flow can exercise actual file cleanup.
      const demoId=result.school_id;
      const svg='<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">'+
        '<rect width="512" height="512" rx="112" fill="#176B75"/>'+
        '<circle cx="256" cy="225" r="150" fill="#effaf7" opacity="0.15"/>'+
        '<path d="M128 300l128-56 128 56-128 54z" fill="#f7d78c"/>'+
        '<path d="M177 324v45c32 24 126 24 158 0v-45" fill="none" stroke="#f7d78c" stroke-width="17"/>'+
        '<text x="256" y="212" text-anchor="middle" font-family="Arial,sans-serif" font-size="102" font-weight="bold" fill="#fff">KLA</text>'+
        '<text x="256" y="443" text-anchor="middle" font-family="Arial,sans-serif" font-size="36" font-weight="bold" fill="#fff">DEMO</text>'+
        '</svg>';
      try{
        const logo=await sharp(Buffer.from(svg)).webp({quality:85}).toBuffer();
        const path=demoId+"/demo-logo.webp";
        const {error:assetError}=await db.storage.from("school-branding")
          .upload(path,logo,{contentType:"image/webp",upsert:false});
        if(assetError)throw assetError;
        const {data:assetUrl}=db.storage.from("school-branding").getPublicUrl(path);
        await checked(db.from("platform_school_sites").update({
          logo_url:assetUrl.publicUrl
        }).eq("school_id",demoId));
        await checked(db.from("school_site_drafts").update({
          logo_url:assetUrl.publicUrl
        }).eq("school_id",demoId));
        result={...result,demo_logo_uploaded:true};
      }catch(e){
        // The demo already exists. Report partial branding honestly; owner may
        // reupload a logo rather than creating duplicate demo schools.
        result={...result,demo_logo_uploaded:false,
          demo_logo_warning:"Sample logo could not be saved. Demo school was created."};
      }
    } else if (action === "tenant.purge.preview") {
      requireOwner(actor);
      const id=validateUuid(body.schoolId,"school");
      result=await checked(db.rpc("platform_preview_tenant_purge",{p_school:id}));
    } else if (action === "tenant.purge") {
      requireOwner(actor);
      const schoolId=validateUuid(body.schoolId,"school");
      const confirmCode=String(body.confirmSchoolCode||"");
      const confirmPhrase=String(body.confirmPhrase||"");
      const reason=safeText(body.reason,500);
      if(reason.length<12)throw new ApiError(400,"Enter a clear deletion reason of at least 12 characters");
      if(confirmPhrase!==TENANT_DELETE_PHRASE)
        throw new ApiError(400,"Type the exact permanent-deletion confirmation phrase");
      const before=await checked(db.rpc("platform_preview_tenant_purge",{p_school:schoolId}));
      if(!validSchoolCodeConfirmation(before.school_code,confirmCode,confirmPhrase))
        throw new ApiError(400,"Type the exact School ID and full deletion phrase");
      if(before.legal_hold)throw new ApiError(409,
        "Deletion blocked: school is under a legal hold. Review legal retention obligations.");
      // Immediately block school users while objects are removed. If file
      // cleanup fails, the tenant remains deletion_requested for safe retry.
      if(before.status!=="deletion_requested"){
        await checked(db.rpc("platform_change_school_state",{
          p_school_id:schoolId,p_target:"deletion_requested",
          p_reason:"Permanent data purge requested: "+reason,p_actor:actor.id
        }));
      }
      const prepared=await checked(db.rpc("platform_preview_tenant_purge",{p_school:schoolId}));
      const storageRemoved=await removeTenantStorage(db,prepared,schoolId);
      const verifiedFiles=await checked(db.rpc("platform_preview_tenant_purge",{p_school:schoolId}));
      if(Number(verifiedFiles.stored_files)!==0)
        throw new ApiError(409,"School storage still contains objects. Database purge was not run. Retry after resolving storage.");
      const deleted=await checked(db.rpc("platform_purge_tenant_data",{
        p_school:schoolId,p_school_code:confirmCode,p_actor:actor.id
      }));
      const remaining=await checked(db.from("platform_schools")
        .select("id").eq("id",schoolId).maybeSingle());
      if(remaining)throw new ApiError(500,"School record remains; deletion cannot be confirmed");
      result={...deleted,storage_objects_removed:storageRemoved,
        school_code:confirmCode,verification:"school_removed_and_storage_empty"};
    } else if (["school.profile", "plan.save", "announce.create", "announce.toggle", "report.save", "report.delete"].includes(action)) {
      result = await dashboardAction(action, body, { db, actor, token });
    } else if (action === "tenant.create") {
      requirePermission(actor,"tenants.create");
      const payload = valid(()=>validateTenantInput(body));
      result = await checked(db.rpc("platform_register_school", {
        p_company_name: payload.company_name, p_school_name: payload.school_name,
        p_owner_email: payload.owner_email, p_actor: actor.id
      }));
      await autoSubdomain(db,payload.owner_email,payload.school_name);
    } else if (action === "tenant.setup") {
      requireOwner(actor);
      result = await tenantSetup(db, actor, body);
      await audit(db, actor, "tenant.setup_" + String(body.phase || ""), body.schoolId || null, {
        phase: result.phase, students: result.studentsCreated, people: result.created, classes: result.classesCreated });
    } else if (action === "tenant.addSchool") {
      requirePermission(actor,"tenants.create");
      const companyId=validateUuid(body.companyId,"company");
      const payload=valid(()=>validateTenantInput({
        companyName:"Existing company",schoolName:body.schoolName,ownerEmail:body.ownerEmail
      }));
      result=await checked(db.rpc("platform_add_school_to_company",{
        p_company_id:companyId,p_school_name:payload.school_name,
        p_owner_email:payload.owner_email,p_actor:actor.id
      }));
      await autoSubdomain(db,payload.owner_email,payload.school_name);
    } else if (action === "fee.terms") {
      requirePermission(actor,"billing.record"); 
      const schoolId=validateUuid(body.schoolId,"school");
      const monthlyAmount=Number(body.monthlyAmountRwf);
      if(!Number.isSafeInteger(monthlyAmount)||monthlyAmount<0) throw new ApiError(400,"Invalid whole-RWF monthly amount");
      valid(()=>parseDate(body.firstDueOn));
      result=await checked(db.rpc("platform_set_monthly_terms",{
        p_school_id:schoolId,p_amount_rwf:monthlyAmount,
        p_first_due_on:body.firstDueOn,p_actor:actor.id
      }));
    } else if (action === "fee.paid") {
      requirePermission(actor,"billing.record"); 
      const schoolId=validateUuid(body.schoolId,"school");
      const info=valid(()=>validateManualPayment(body));
      if(!["mobile_money","bank_transfer","cash","other"].includes(body.method))throw new ApiError(400,"Invalid recorded payment method");
      result=await checked(db.rpc("platform_record_monthly_payment",{
        p_school_id:schoolId,p_paid_on:info.paidOn,
        p_amount_rwf:info.amountRwf,p_method:body.method,
        p_reference:info.reference,p_notes:info.notes,p_actor:actor.id
      }));
    } else if (action === "fee.void") {
      requireOwner(actor); 
      const id=validateUuid(body.id,"payment");
      const reason=safeText(body.reason,500);
      if(reason.length<8)throw new ApiError(400,"Enter a correction reason");
      result=await checked(db.rpc("platform_void_manual_payment",{
        p_payment_id:id,p_reason:reason,p_actor:actor.id
      }));
    } else if (action === "tenant.brandKit") {
      // Applies a school's brand kit (crest logo, colour, motto) without touching
      // any other website content. Saved to the published site and the draft alike.
      requirePermission(actor,"tenants.brand");
      const schoolId=validateUuid(body.schoolId,"school");
      const prefix="https://stgqhkhfpnqmsiyrvvhe.supabase.co/storage/v1/object/public/school-branding/"+schoolId+"/";
      const asset=v=>{if(v==null||v==="")return undefined;if(typeof v!=="string"||!v.startsWith(prefix)||v.length>1000)throw new ApiError(400,"Use images uploaded for this school");return v;};
      const patch={};
      const logo=asset(body.logoUrl);if(logo)patch.logo_url=logo;
      if(body.primaryColor!=null&&body.primaryColor!==""){if(!/^#[0-9a-f]{6}$/i.test(String(body.primaryColor)))throw new ApiError(400,"Invalid school colour");patch.primary_color=String(body.primaryColor);}
      if(typeof body.tagline==="string"&&body.tagline.trim())patch.tagline=body.tagline.trim().slice(0,160);
      if(!Object.keys(patch).length)throw new ApiError(400,"Nothing to update");
      if(Object.keys(patch).length){
        const now=new Date().toISOString();
        const site=await checked(db.from("platform_school_sites").select("school_id").eq("school_id",schoolId).maybeSingle());
        if(site)await checked(db.from("platform_school_sites").update({...patch,updated_at:now}).eq("school_id",schoolId).select("school_id"));
        else await checked(db.from("platform_school_sites").insert({school_id:schoolId,...patch,updated_at:now}).select("school_id"));
        const draft=await checked(db.from("school_site_drafts").select("school_id").eq("school_id",schoolId).maybeSingle());
        const draftPatch={...(patch.logo_url?{logo_url:patch.logo_url}:{}),...(patch.primary_color?{primary_color:patch.primary_color}:{}),...(patch.tagline?{tagline:patch.tagline}:{})};
        if(draft&&Object.keys(draftPatch).length)await checked(db.from("school_site_drafts").update(draftPatch).eq("school_id",schoolId).select("school_id"));
      }
      await audit(db,actor,"tenant.brand_kit",schoolId,{fields:Object.keys(patch)});
      result={updated:Object.keys(patch)};
    } else if (action === "tenant.brand") {
      requirePermission(actor,"tenants.brand");
      const schoolId=validateUuid(body.schoolId,"school");
      const validLine=(v,max)=>String(v??"").trim().slice(0,max);
      const color=String(body.primaryColor||"#204a78");
      if(!/^#[0-9a-f]{6}$/i.test(color))throw new ApiError(400,"Invalid school theme color");
      const permittedAsset=(v)=>{
        if(!v)return null;
        const trustedPrefix="https://stgqhkhfpnqmsiyrvvhe.supabase.co/storage/v1/object/public/school-branding/";
        if(typeof v!=="string"||!v.startsWith(trustedPrefix)||v.length>1000)throw new ApiError(400,"Only uploaded school branding images are permitted.");
        return v;
      };
      const record={
        school_id:schoolId,
        tagline:validLine(body.tagline,160),
        about_text:validLine(body.aboutText,2000),
        announcement:validLine(body.announcement,300),
        primary_color:color,
        logo_url:permittedAsset(body.logoUrl),
        hero_url:permittedAsset(body.heroUrl),
        contact_email:validLine(body.contactEmail,254)||null,
        contact_phone:validLine(body.contactPhone,60)||null,
        is_published:Boolean(body.isPublished),
        updated_at:new Date().toISOString()
      };
      result=await checked(db.from("platform_school_sites").upsert(record,{onConflict:"school_id"}).select("school_id").single());
      await audit(db,actor,"tenant.brand_updated",schoolId,{published:record.is_published});
    } else if (action === "tenant.people") {
      requireOwner(actor);
      const schoolId=validateUuid(body.schoolId,"school");
      const school=await checked(db.from("platform_schools").select("id,school_code,name,status").eq("id",schoolId).single());
      const members=await checked(db.from("school_memberships").select("auth_user_id,role,active").eq("school_id",schoolId).eq("active",true));
      const accounts=await checked(db.from("school_student_accounts").select("auth_user_id,student_id").eq("school_id",schoolId).eq("active",true));
      const studentIds=[...new Set((accounts||[]).map(a=>a.student_id))];
      const studentName={};
      for(let i=0;i<studentIds.length;i+=200){
        const rows=await checked(db.from("school_students").select("id,first_name,last_name").eq("school_id",schoolId).in("id",studentIds.slice(i,i+200)));
        for(const r of rows||[])studentName[r.id]=[r.first_name,r.last_name].filter(Boolean).join(" ");
      }
      const byAccount={};for(const a of accounts||[])byAccount[a.auth_user_id]=studentName[a.student_id]||"";
      const users={};
      for(let page=1;page<=20;page++){
        const {data,error}=await db.auth.admin.listUsers({page,perPage:1000});
        if(error)throw new ApiError(503,"Accounts are unavailable");
        for(const u of data?.users||[])users[u.id]=u;
        if(!data?.users||data.users.length<1000)break;
      }
      const order=["school_owner","school_admin","teacher","staff","parent","student"];
      const people=(members||[]).filter(m=>validSchoolRole(m.role)).map(m=>{
        const u=users[m.auth_user_id];
        const name=byAccount[m.auth_user_id]||String(u?.user_metadata?.display_name||u?.user_metadata?.full_name||"").trim()||String(u?.email||"").split("@")[0];
        return {userId:m.auth_user_id,role:m.role,name,lastSignIn:u?.last_sign_in_at||null,hasAccount:!!u};
      }).sort((a,b)=>order.indexOf(a.role)-order.indexOf(b.role)||a.name.localeCompare(b.name));
      result={school:{id:school.id,code:school.school_code,name:school.name,status:school.status},people};
    } else if (action === "tenant.viewAs") {
      requireOwner(actor);
      const schoolId=validateUuid(body.schoolId,"school");
      const userId=validateUuid(body.userId,"person");
      const role=String(body.role||"");
      if(!validSchoolRole(role))throw new ApiError(400,"Choose a valid role");
      const school=await checked(db.from("platform_schools").select("id,school_code,name,status").eq("id",schoolId).single());
      if(!["onboarding","active"].includes(school.status))throw new ApiError(403,"This school is not open right now");
      if(school.status!=="active"&&role!=="school_owner")
        throw new ApiError(409,"Teachers, staff, parents and students can only be viewed after you approve this school");
      const member=await checked(db.from("school_memberships").select("role").eq("school_id",schoolId)
        .eq("auth_user_id",userId).eq("role",role).eq("active",true).maybeSingle());
      if(!member)throw new ApiError(404,"That person is not an active member of this school in that role");
      const name=safeText(body.name||"School member",80);
      const pass=createViewAsPass({ownerId:actor.id,userId,schoolCode:school.school_code,role,name});
      await audit(db,actor,"tenant.view_as",schoolId,{userId,role});
      result={...pass,code:school.school_code,role,name,path:school.status==="active"?schoolWorkspacePath(school.school_code,role):"/s/"+school.school_code+"/setup"};
    } else if (action === "tenant.supportAccess") {
      // Support access: the platform owner becomes an owner of this school (a real, visible, audited
      // membership) to help it, and removes it again when done. Works from the console or the school sign-in.
      requireOwner(actor);
      const q=db.from("platform_schools").select("id,school_code,name,status,owner_email");
      const school=body.schoolId?await checked(q.eq("id",validateUuid(body.schoolId,"school")).maybeSingle())
        :/^RW-SCH-\d{6,16}$/.test(String(body.schoolCode||""))?await checked(q.eq("school_code",body.schoolCode).maybeSingle()):null;
      if(!school)throw new ApiError(404,"School not found");
      const on=body.on!==false;
      if(on){
        if(!["onboarding","active"].includes(school.status))throw new ApiError(403,"This school is not open right now");
        await checked(db.from("school_memberships").upsert({school_id:school.id,auth_user_id:actor.id,role:"school_owner",active:true},{onConflict:"school_id,auth_user_id,role"}));
      }else{
        if(String(school.owner_email||"").toLowerCase()===String(actor.email||"").toLowerCase())
          throw new ApiError(409,"You are this school's registered owner, so your owner access stays.");
        const {error}=await db.from("school_memberships").delete().eq("school_id",school.id).eq("auth_user_id",actor.id).eq("role","school_owner");
        // Rows made while helping may still point at the membership: then it is switched off instead.
        if(error)await checked(db.from("school_memberships").update({active:false}).eq("school_id",school.id).eq("auth_user_id",actor.id).eq("role","school_owner"));
      }
      await checked(db.from("school_admin_audit").insert({school_id:school.id,actor_id:actor.id,
        event:on?"platform.support_access_on":"platform.support_access_off",metadata:{by:"platform_owner"}}));
      await audit(db,actor,on?"tenant.support_access_on":"tenant.support_access_off",school.id,{});
      result={code:school.school_code,on,path:on?"/s/"+school.school_code+(school.status==="onboarding"?"/setup":"/home"):null};
    } else if (action === "school.subdomain") {
      requireOwner(actor);
      const schoolId=validateUuid(body.schoolId,"school");
      const sub=String(body.subdomain||"").trim().toLowerCase();
      if(!validSubdomain(sub))throw new ApiError(400,"Use 3 to 40 lowercase letters, numbers or dashes, not a reserved name");
      result=await setSubdomain(db,schoolId,sub);
      await audit(db,actor,"school.subdomain_set",schoolId,{subdomain:sub,hosting:result.hosting});
    } else if (action === "school.subdomain.check") {
      requireOwner(actor);
      const schoolId=validateUuid(body.schoolId,"school");
      const row=await checked(db.from("platform_schools").select("subdomain").eq("id",schoolId).single());
      if(!row.subdomain)throw new ApiError(400,"This school has no web address yet");
      const reg=await registerSchoolDomain(row.subdomain);
      result={subdomain:row.subdomain,address:schoolAddress(row.subdomain),...reg};
    } else if (action === "tenant.logins") {
      // The platform owner issues first passwords and hands them to the school.
      requireOwner(actor);
      const schoolId=validateUuid(body.schoolId,"school");
      const school=await checked(db.from("platform_schools").select("id,school_code,name,status,subdomain").eq("id",schoolId).single());
      const ids=Array.isArray(body.userIds)?body.userIds.slice(0,300).map(x=>validateUuid(x,"person")):[];
      if(!ids.length)throw new ApiError(400,"Choose at least one person");
      const rows=await checked(db.from("school_memberships").select("auth_user_id,role").eq("school_id",schoolId).eq("active",true).in("auth_user_id",ids));
      const roleOf={};for(const r of rows||[])roleOf[r.auth_user_id]=[...(roleOf[r.auth_user_id]||[]),r.role];
      const ALPHA="abcdefghjkmnpqrstuvwxyz23456789";
      const temp=()=>{let o="";for(let i=0;i<10;i++)o+=ALPHA[randomInt(ALPHA.length)];return o;};
      const issued=[],skipped=[];
      for(const id of ids){
        const roles=roleOf[id];
        if(!roles){skipped.push({userId:id,why:"not an active member"});continue;}
        if(roles.includes("student")){skipped.push({userId:id,why:"students use Student logins"});continue;}
        const {data:found}=await db.auth.admin.getUserById(id);
        const u=found?.user;if(!u){skipped.push({userId:id,why:"account missing"});continue;}
        const password=temp();
        const {error}=await db.auth.admin.updateUserById(id,{password,user_metadata:{...(u.user_metadata||{}),must_change_password:true}});
        if(error){skipped.push({userId:id,why:"password could not be set"});continue;}
        issued.push({userId:id,name:String(u.user_metadata?.display_name||u.user_metadata?.full_name||u.email).trim(),roles,login:u.email,password});
      }
      await audit(db,actor,"tenant.logins_issued",schoolId,{count:issued.length,userIds:issued.map(i=>i.userId)});
      result={school:{name:school.name,code:school.school_code,signIn:school.subdomain?schoolAddress(school.subdomain)+"/login":null},issued,skipped};
    } else if (action === "tenant.studentPhotos") {
      requireOwner(actor);
      const schoolId=validateUuid(body.schoolId,"school");
      const items=await importStudentPhotos(db,schoolId,body.items);
      await audit(db,actor,"tenant.student_photos",schoolId,{saved:items.filter(i=>i.status==="saved").length,total:items.length});
      result={items};
    } else if (action === "tenant.familyLogins") {
      requireOwner(actor);
      const schoolId=validateUuid(body.schoolId,"school");
      result=await familyLogins(db,actor,{schoolId,kind:String(body.kind||""),offset:body.offset,limit:body.limit});
      await audit(db,actor,"tenant.family_logins_"+(body.kind==="parents"?"parents":"students"),schoolId,{issued:result.issued.length,offset:Number(body.offset)||0});
    } else if (action === "tenant.removeMember") {
      // Removes a platform-made preview or test account from a school completely.
      requireOwner(actor);
      const schoolId=validateUuid(body.schoolId,"school");
      const userId=validateUuid(body.userId,"person");
      const {data:found}=await db.auth.admin.getUserById(userId);
      const u=found?.user;
      if(!u)throw new ApiError(404,"Account not found");
      const school=await checked(db.from("platform_schools").select("school_code").eq("id",schoolId).single());
      if(String(u.user_metadata?.imported_by_school||"")!==school.school_code||!/^platform preview/i.test(String(u.user_metadata?.display_name||"")))
        throw new ApiError(409,"Only platform preview accounts can be removed this way");
      await db.from("school_teacher_assignments").delete().eq("school_id",schoolId).eq("teacher_id",userId);
      await db.from("school_admin_permissions").delete().eq("school_id",schoolId).eq("auth_user_id",userId);
      await db.from("school_memberships").delete().eq("school_id",schoolId).eq("auth_user_id",userId);
      const {error}=await db.auth.admin.deleteUser(userId);
      if(error)await db.auth.admin.updateUserById(userId,{ban_duration:"876000h"});
      await audit(db,actor,"tenant.preview_removed",schoolId,{userId,deleted:!error});
      result={removed:true,deleted:!error};
    } else if (action === "platform.landmarks") {
      // Copies the Rwanda landmark photos into platform storage once, so sites never hotlink.
      requireOwner(actor);
      const done=[];
      for(const l of LANDMARKS){
        try{
          const r=await fetch("https://commons.wikimedia.org/wiki/Special:FilePath/"+encodeURIComponent(l.file.replace(/ /g,"_"))+"?width=2000",
            {headers:{"User-Agent":"RwandaEducationPlatform/1.0 (schools@mail.sfkgsn.com)"},redirect:"follow"});
          if(!r.ok||!(r.headers.get("content-type")||"").startsWith("image/")){done.push({key:l.key,ok:false,status:r.status});continue;}
          const img=await sharp(Buffer.from(await r.arrayBuffer()),{limitInputPixels:60000000}).rotate()
            .resize({width:2000,height:1200,fit:"cover",position:"attention"}).webp({quality:78,effort:4}).toBuffer();
          const {error}=await db.storage.from("school-branding").upload(landmarkPath(l.key),img,{contentType:"image/webp",cacheControl:"604800",upsert:true});
          done.push({key:l.key,ok:!error,bytes:img.length});
        }catch(e){done.push({key:l.key,ok:false,error:String(e?.message||e).slice(0,80)});}
      }
      result={landmarks:done};
    } else if (action === "school.inviteOwner") {
      requireOwner(actor);
      const schoolId=validateUuid(body.schoolId,"school");
      const school=await checked(db.from("platform_schools")
        .select("id,school_code,name,owner_email,status").eq("id",schoolId).single());
      if(!["onboarding","active"].includes(school.status))
        throw new ApiError(403,"This school's tenant state does not allow invitations");
      const email=String(school.owner_email||"").trim().toLowerCase();
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new ApiError(400,"School owner email is invalid");
      const invitation=await checked(db.from("school_owner_invites")
        .select("status,claimed_by").eq("school_id",schoolId).eq("email",email).maybeSingle());
      if(!invitation||invitation.status==="revoked")
        throw new ApiError(409,"No authorized school owner invitation available");
      if(invitation.status==="claimed")
        throw new ApiError(409,"School owner has already claimed this invitation");
      const base=(process.env.APP_PUBLIC_URL||"").replace(/\/$/,"");
      if(!/^https?:\/\/[^/]+/.test(base))
        throw new ApiError(503,"Configure APP_PUBLIC_URL to send a school-owner invitation");
      const {error:invErr}=await db.auth.admin.inviteUserByEmail(email,{
        redirectTo:base+"/s/"+school.school_code+"/login"
      });
      if(invErr)throw new ApiError(409,
        "Invitation email could not be sent. If the school owner already has a confirmed account, they can sign in to their school using that account. Verify invitation/email settings.");
      await audit(db,actor,"school.owner_email_invited",schoolId,{email});
      result={invited:true,school_code:school.school_code,owner_email:email};
    } else if (action === "tenant.state") {
      requirePermission(actor,"tenants.lifecycle");
      const schoolId = validateUuid(body.id, "school");
      const reason = safeText(body.reason, 500);
      if (reason.length < 8) throw new ApiError(400,"Enter a meaningful reason (at least 8 characters).");
      const target = String(body.status || "");
      const current = await checked(db.from("platform_schools").select("status,school_code,is_demo").eq("id",schoolId).single());
      if (!canTransition(current.status,target)) throw new ApiError(400, "This tenant status change is not permitted.");
      // Activation always requires a requested onboarding review, whatever the
      // current state, so pausing and reactivating cannot skip the review.
      if (target==="active" && !current.is_demo) {
        const review=await checked(db.from("school_onboarding")
          .select("review_requested_at").eq("school_id",schoolId).maybeSingle());
        if(!review?.review_requested_at){
          // The platform owner may run the whole onboarding for a school and approve it directly.
          if(actor?.isOwner!==true)throw new ApiError(400,
            "The school owner must complete onboarding and request platform review before activation.");
          const now=new Date().toISOString();
          if(review)await checked(db.from("school_onboarding").update({review_requested_at:now,current_step:5,updated_at:now,updated_by:actor.id}).eq("school_id",schoolId).select("school_id").single());
          else await checked(db.from("school_onboarding").insert({school_id:schoolId,review_requested_at:now,current_step:5,updated_by:actor.id}).select("school_id").single());
          await audit(db,actor,"tenant.platform_onboarded",schoolId,{reason});
        }
      }
      if (target === "deletion_requested") { requireOwner(actor);  if (String(body.confirmSchoolCode || "") !== current.school_code) throw new ApiError(400,"Type the exact School ID to request deletion."); }
      result = await checked(db.rpc("platform_change_school_state", {
        p_school_id: schoolId, p_target: target, p_reason: reason, p_actor: actor.id
      }));
      if(target==="active"){
        // Make sure the school's own address is live when it opens.
        const row=await checked(db.from("platform_schools").select("subdomain,name,owner_email").eq("id",schoolId).single());
        if(row.subdomain){try{await registerSchoolDomain(row.subdomain);}catch{}}
        else await autoSubdomain(db,row.owner_email,row.name);
      }
    } else if (action === "ticket.create") {
      requirePermission(actor,"tickets.manage");
      const schoolId = validateUuid(body.schoolId,"school");
      const title = safeText(body.title, 160);
      const description = safeText(body.description, 2000);
      const priority = String(body.priority || "normal");
      if (!["low","normal","urgent"].includes(priority)) throw new ApiError(400,"Invalid ticket priority.");
      result = await checked(db.from("platform_tickets").insert({
        school_id:schoolId,title,description,priority,status:"open",created_by:actor.id
      }).select("id").single());
      await audit(db,actor,"ticket.created",result.id,{school_id:schoolId,priority});
    } else if (action === "ticket.update") {
      requirePermission(actor,"tickets.manage");
      const id = validateUuid(body.id,"ticket");
      const status = String(body.status||"");
      if (!["open","in_progress","resolved"].includes(status)) throw new ApiError(400,"Invalid ticket status.");
      result = await checked(db.from("platform_tickets").update({status,updated_at:new Date().toISOString()}).eq("id",id).select("id").single());
      await audit(db,actor,"ticket.status_changed",id,{status});
    } else if (action === "ticket.priority") {
      requirePermission(actor,"tickets.manage");
      const id = validateUuid(body.id,"ticket");
      const priority = String(body.priority||"");
      if (!["low","normal","urgent"].includes(priority)) throw new ApiError(400,"Invalid ticket priority.");
      result = await checked(db.from("platform_tickets").update({priority,updated_at:new Date().toISOString()}).eq("id",id).select("id").single());
      await audit(db,actor,"ticket.priority_changed",id,{priority});
    } else if (action === "ticket.history") {
      requirePermission(actor,"tickets.read");
      const id = validateUuid(body.id,"ticket");
      // Ticket history is the audit trail of events recorded against this ticket.
      result = await checked(db.from("platform_audit")
        .select("id,actor_id,event,metadata,created_at").eq("resource_id",id)
        .like("event","ticket.%").order("created_at",{ascending:true}).limit(200));
    } else if (action === "ticket.assign") {
      requirePermission(actor,"tickets.manage");
      requirePermission(actor,"staff.read");
      const id=validateUuid(body.id,"ticket");
      const assigneeId=validateUuid(body.assigneeId,"staff");
      const staff=await checked(db.from("platform_staff").select("active,permissions")
        .eq("auth_user_id",assigneeId).single());
      if (!staff.active || !staff.permissions.includes("tickets.manage")) throw new ApiError(400,"Select an active colleague with ticket management permission.");
      result=await checked(db.from("platform_tickets").update({
        assigned_to:assigneeId,status:"in_progress",updated_at:new Date().toISOString()
      }).eq("id",id).select("id").single());
      await audit(db,actor,"ticket.assigned",id,{assigned_to:assigneeId});
    } else if (action === "staff.invite") {
      requireOwner(actor);
      const email=String(body.email||"").trim().toLowerCase();
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)throw new ApiError(400,"Invalid staff email");
      const role=String(body.role||"");
      if(!ROLE_DEFAULTS[role])throw new ApiError(400,"Invalid staff role");
      const permissions=valid(()=>normalizePermissions(body.permissions??ROLE_DEFAULTS[role]));
      const {data:invite,error:inviteError}=await db.auth.admin.inviteUserByEmail(email,{
        redirectTo:(process.env.APP_PUBLIC_URL||"http://localhost:3000")+"/platform"
      });
      if(inviteError||!invite?.user?.id)throw new ApiError(409,"Unable to invite this user. For an existing account, ask them to submit an access request.");
      await checked(db.from("platform_staff").insert({
        auth_user_id:invite.user.id,email,role,permissions,active:true
      }));
      await audit(db,actor,"staff.invited",invite.user.id,{email,role,permissions});
      result={invited:true,email};
    } else if (action === "staff.approve") {
      requireOwner(actor); 
      const requestId = validateUuid(body.id,"request");
      const role = String(body.role||"");
      if (!ROLE_DEFAULTS[role]) throw new ApiError(400,"Invalid staff role.");
      const permissions = valid(()=>normalizePermissions(body.permissions ?? ROLE_DEFAULTS[role]));
      const req = await checked(db.from("platform_staff_requests")
        .select("auth_user_id,email,status").eq("id",requestId).single());
      if (req.status !== "pending" || req.auth_user_id === actor.id) throw new ApiError(409,"Staff request cannot be approved.");
      result = await checked(db.rpc("platform_approve_staff_request", {
        p_request_id:requestId,p_role:role,p_permissions:permissions,p_actor:actor.id
      }));
    } else if (action === "staff.permissions") {
      requireOwner(actor); 
      const staffId = validateUuid(body.id,"staff");
      if (staffId===actor.id) throw new ApiError(400,"You cannot edit your own owner permissions.");
      const role = String(body.role||"");
      if (!ROLE_DEFAULTS[role]) throw new ApiError(400,"Invalid staff role.");
      const permissions = valid(()=>normalizePermissions(body.permissions));
      const reason = safeText(body.reason,500);
      if (reason.length < 8) throw new ApiError(400,"Explain the permission change.");
      const staff = await checked(db.from("platform_staff")
        .select("active").eq("auth_user_id",staffId).single());
      if (!staff.active) throw new ApiError(409,"This account is disabled; you must approve access again.");
      result=await checked(db.rpc("platform_update_staff_permissions",{
        p_staff_id:staffId,p_role:role,p_permissions:permissions,
        p_reason:reason,p_actor:actor.id
      }));
    } else if (action === "staff.disable") {
      requireOwner(actor); 
      const staffId = validateUuid(body.id,"staff");
      if (staffId === actor.id) throw new ApiError(400,"You cannot disable your own owner account.");
      result = await checked(db.rpc("platform_disable_staff", {p_staff_id:staffId,p_actor:actor.id}));
    } else if (action === "method.create") {
      requirePermission(actor,"billing.methods");
      const label = safeText(body.label, 80);
      const type = String(body.type || "");
      if (!["mobile_money","bank","card","other"].includes(type)) throw new ApiError(400,"Invalid payment channel.");
      result = await checked(db.from("platform_payment_methods")
        .insert({label,type,enabled:false,is_default:false}).select("id").single());
      await audit(db,actor,"billing.method_added",result.id,{type,label});
    } else if (action === "method.toggle" || action === "method.default") {
      requirePermission(actor,"billing.methods");
      const id = validateUuid(body.id,"payment method");
      
      result = await checked(db.rpc("platform_configure_payment_method", {
        p_method_id:id,p_set_default:action === "method.default",
        p_enabled: action === "method.toggle" ? Boolean(body.enabled) : true,p_actor:actor.id
      }));
    } else {
      throw new ApiError(400,"Unsupported action.");
    }

    return Response.json({ok:true,result},{headers:{"Cache-Control":"no-store"}});
  } catch (err) {return jsonError(err);}
}

async function setSubdomain(db,schoolId,sub){
  const taken=await checked(db.from("platform_schools").select("id").eq("subdomain",sub).neq("id",schoolId).maybeSingle());
  if(taken)throw new ApiError(409,"That address is already used by another school");
  const before=await checked(db.from("platform_schools").select("subdomain").eq("id",schoolId).single());
  await checked(db.from("platform_schools").update({subdomain:sub}).eq("id",schoolId).select("id").single());
  if(before?.subdomain&&before.subdomain!==sub)await removeSchoolDomain(before.subdomain);
  return {subdomain:sub,address:schoolAddress(sub),...(await registerSchoolDomain(sub))};
}
async function autoSubdomain(db,ownerEmail,schoolName){
  try{
    const row=await checked(db.from("platform_schools").select("id,subdomain").eq("owner_email",ownerEmail).eq("name",schoolName)
      .order("created_at",{ascending:false}).limit(1).maybeSingle());
    if(!row||row.subdomain)return null;
    const base=suggestSubdomain(schoolName);
    for(let i=0;i<20;i++){
      const sub=i?(base.slice(0,36)+"-"+(i+1)):base;
      if(!validSubdomain(sub))continue;
      const taken=await checked(db.from("platform_schools").select("id").eq("subdomain",sub).maybeSingle());
      if(!taken)return await setSubdomain(db,row.id,sub);
    }
  }catch(e){console.error("auto subdomain failed",e?.message||"");}
  return null;
}
