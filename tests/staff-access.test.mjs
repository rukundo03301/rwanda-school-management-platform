import test from "node:test";
import assert from "node:assert/strict";
import {normalizeCustomRole,POSITION_CATALOG,catalogPosition,REPORT_WORKFLOW} from "../lib/school-custom-roles.mjs";
import {cleanContent} from "../lib/report-templates.mjs";
import {pageAllowed,portalNav} from "../lib/portal-nav.mjs";

test("job roles carry money and messages switches only where the account type allows them",()=>{
 const admin=normalizeCustomRole({name:"Accountant",baseRole:"school_admin",financePermissions:["finance.read","payments.record","bogus"],commsPermissions:["announcements.manage"]});
 assert.deepEqual(admin.financePermissions,["finance.read","payments.record"]);
 assert.deepEqual(admin.commsPermissions,["announcements.manage"]);
 const staff=normalizeCustomRole({name:"Cashier",baseRole:"staff",financePermissions:["payments.record"],commsPermissions:["announcements.manage"]});
 assert.deepEqual(staff.financePermissions,["payments.record"]);
 assert.deepEqual(staff.commsPermissions,[]);
 const teacher=normalizeCustomRole({name:"Trainer",baseRole:"teacher",financePermissions:["finance.read"]});
 assert.deepEqual(teacher.financePermissions,[]);
});

test("the positions the school asked for exist and open the right areas",()=>{
 const p=catalogPosition("headteacher / principal");
 assert.ok(p.admissionsPermissions.includes("admissions.read")&&p.financePermissions.includes("finance.read")&&p.adminPermissions.length===6);
 const legal=catalogPosition("Legal Representative");
 assert.equal(legal.baseRole,"school_admin");
 assert.ok(legal.financePermissions.includes("finance.read")&&legal.admissionsPermissions.includes("admissions.read")&&legal.reportPermissions.includes("reports.approve"));
 const acc=catalogPosition("Accountant");
 assert.deepEqual(acc.financePermissions,["finance.read","fees.manage","invoices.issue","payments.record","payments.approve"]);
 assert.ok(catalogPosition("Bursar / Accountant").financePermissions.includes("payments.record"));
 const sec=catalogPosition("Secretary / Registrar");
 assert.ok(sec.admissionsPermissions.includes("admissions.manage")&&sec.commsPermissions.includes("announcements.manage"));
 assert.ok(catalogPosition("Director of Discipline (DOD)").reportPermissions.includes("reports.conduct"));
 assert.ok(REPORT_WORKFLOW.some(r=>r.id==="reports.conduct"));
 // Every catalog position passes the same check the server uses.
 for(const pos of POSITION_CATALOG)assert.doesNotThrow(()=>normalizeCustomRole(pos),pos.name);
});

test("conduct entered by the discipline office stays marked on the report",()=>{
 const id="0b7c2f0e-1111-4c22-9d33-aaaaaaaaaaaa";
 const c=cleanContent("tvet",{modules:[],conductMarks:35,conduct:"Good",conductBy:id},undefined,{conductMax:40});
 assert.equal(c.conductBy,id);assert.equal(c.conductMarks,35);
 assert.equal(cleanContent("tvet",{modules:[],conductBy:"not-an-id"}).conductBy,undefined);
});

test("staff with report rights can open Report Cards",()=>{
 assert.equal(pageAllowed(["staff"],"term-reports"),true);
 assert.ok(portalNav("staff","RW-SCH-000006","").some(i=>i.href.endsWith("/term-reports")));
});
