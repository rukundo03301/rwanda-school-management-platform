import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {normalizeCustomRole,SUGGESTED_ROLES,BASE_ROLES} from "../lib/school-custom-roles.mjs";

test("custom roles validate names, account type and permission bundles",()=>{
 const r=normalizeCustomRole({name:"  Deputy   Head ",baseRole:"school_admin",adminPermissions:["people.invite","bogus"],admissionsPermissions:["admissions.read"],reportPermissions:["reports.approve","x"]});
 assert.equal(r.name,"Deputy Head");assert.deepEqual(r.adminPermissions.sort(),["people.invite","people.read"]);
 assert.deepEqual(r.reportPermissions,["reports.approve"]);
 const staff=normalizeCustomRole({name:"Librarian",baseRole:"staff",adminPermissions:["audit.read"],admissionsPermissions:["admissions.read"]});
 assert.deepEqual(staff.adminPermissions,[]);assert.deepEqual(staff.admissionsPermissions,[]);
 assert.throws(()=>normalizeCustomRole({name:"X",baseRole:"staff"}),/at least 2/);
 assert.throws(()=>normalizeCustomRole({name:"Owner",baseRole:"school_owner"}),/account/);
});

test("suggested roles are valid and cover common school jobs",()=>{
 assert.ok(SUGGESTED_ROLES.length>=8);
 for(const r of SUGGESTED_ROLES)assert.doesNotThrow(()=>normalizeCustomRole(r));
 assert.deepEqual(BASE_ROLES.map(x=>x[0]),["school_admin","teacher","staff"]);
});

test("owner-only role actions and clickable people",()=>{
 const api=readFileSync(new URL("../app/api/school/[code]/admin/route.js",import.meta.url),"utf8");
 for(const a of ["role.save","role.suggested","role.archive","member.customRole"])
  assert.match(api,new RegExp('action==="'+a.replace(".","\\.")+'"\\)\\{\\n\\s*requireSchoolOwner\\(actor\\)'));
 const sql=readFileSync(new URL("../database/school_custom_roles_v1.sql",import.meta.url),"utf8");
 assert.match(sql,/enable row level security/);assert.match(sql,/revoke all on public\.school_custom_roles/);
 const page=readFileSync(new URL("../app/s/[code]/admin/SchoolAdmin.jsx",import.meta.url),"utf8");
 assert.match(page,/className="clickable"/);assert.match(page,/Add suggested roles/);
});

test("the position list covers every account type with valid, unique positions",async()=>{
 const {POSITION_CATALOG,catalogPosition}=await import("../lib/school-custom-roles.mjs");
 assert.ok(POSITION_CATALOG.length>=30);
 const names=POSITION_CATALOG.map(p=>p.name.toLowerCase());
 assert.equal(new Set(names).size,names.length,"position names are unique");
 for(const k of ["school_admin","teacher","staff"])assert.ok(POSITION_CATALOG.filter(p=>p.baseRole===k).length>=5,k);
 for(const p of POSITION_CATALOG)assert.doesNotThrow(()=>normalizeCustomRole(p),p.name);
 for(const r of SUGGESTED_ROLES)assert.ok(catalogPosition(r.name),"suggested role "+r.name+" is in the list");
 assert.equal(catalogPosition("  matron ")?.name,"Matron");
 assert.equal(catalogPosition("Chief Wizard"),null);
});
