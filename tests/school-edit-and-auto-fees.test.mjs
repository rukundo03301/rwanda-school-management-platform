import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {SCHOOL_LEVELS,reportBand} from "../lib/school-levels.mjs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const sql=read("database/school_students_edit_auto_fees_v1.sql");
const records=read("app/api/school/[code]/student-records/route.js"),fees=read("app/api/school/[code]/fees/route.js"),admin=read("app/api/school/[code]/admin/route.js");

test("private candidates are a level and use the report format of what they study",()=>{
 assert.ok(SCHOOL_LEVELS.includes("private"));
 assert.equal(reportBand({level_band:"private",name:"L5 ELT"}),"tvet");
 assert.equal(reportBand({level_band:"private",name:"Level 4 Plumbing"}),"tvet");
 assert.equal(reportBand({level_band:"private",name:"S6 MCB"}),"secondary");
 assert.equal(reportBand({level_band:"private",name:"P6 A"}),"primary");
 assert.equal(reportBand({level_band:"tvet",name:"S6"}),"tvet");
 assert.equal(reportBand({level_band:null}),null);
 for(const l of SCHOOL_LEVELS)assert.match(sql,new RegExp("school_classes_level_band_chk[\\s\\S]{0,120}'"+l+"'"));
});
test("no fee starts billing by itself and free students are always skipped",()=>{
 assert.match(sql,/auto_bill boolean not null default false/);
 assert.match(sql,/st\.status='active' and not st\.fees_free\s+where f\.school_id=p_school and f\.auto_bill/);
 assert.match(sql,/on conflict\(school_id,student_id,fee_id\)/);
 assert.match(sql,/school_fee_issue_class_invoices[\s\S]+?and st\.status='active' and not st\.fees_free/);
});
test("only the owner lets a student study free, with a reason, in the database and on the server",()=>{
 assert.match(sql,/not public\.school_finance_is_owner\(p_school,p_actor\)\s+then raise exception 'Only the school owner can let a student study free'/);
 assert.match(records,/action==="student\.free"\)\{\s+if\(!ctx\.owner\)/);
});
test("deleting a student keeps the records and needs the right to manage students",()=>{
 assert.doesNotMatch(sql,/delete from/i);
 for(const a of ["edit","remove","restore"])assert.match(records,new RegExp('action==="student\\.'+a+'"\\)\\{\\s+if\\(!ctx\\.enrol\\)'));
 assert.match(sql,/p_cancel_bills is true and not public\.school_finance_is_owner/);
});
test("automatic billing needs both money rights",()=>{
 for(const a of ["auto","change"])assert.match(fees,new RegExp('action==="fee\\.'+a+'"\\)\\{\\s+required\\(ctx,"fees\\.manage"\\);required\\(ctx,"invoices\\.issue"\\)'));
});
test("the new functions can only be called by the server",()=>{
 const listed=sql.slice(sql.indexOf("foreach fn"));
 for(const [,n] of sql.matchAll(/create or replace function public\.(\w+)\(/g))if(n!=="school_report_band")assert.ok(listed.includes("'"+n+"("),n);
 assert.match(sql,/revoke all on function public\.'\|\|fn\|\|' from public,anon,authenticated/);
});
test("a staff name can only be changed inside its own school",()=>{
 const part=admin.slice(admin.indexOf('action==="member.rename"'),admin.indexOf('action==="member.position"'));
 assert.match(part,/people\.manage/);assert.match(part,/held\.some\(m=>m\.school_id!==school\.id\)/);assert.match(part,/schoolAdminAudit/);
});
