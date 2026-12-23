import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {payrollChanges,payRows,netOf} from "../lib/payroll-refresh.mjs";
import {listedTwice,nameKey} from "../lib/same-name.mjs";
import {familyEmails,reportEmail} from "../lib/report-email.mjs";
import {cleanDetails} from "../lib/admission-details.mjs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");

test("updating a prepared month adds, changes and takes off the right people",()=>{
 const people=[{id:"a",name:"Ana"},{id:"b",name:"Ben"},{id:"c",name:"Cy"},{id:"e",name:"Eve"}];
 const pay=[{auth_user_id:"a",job_title:"T",monthly_salary_rwf:1000},{auth_user_id:"b",job_title:"T",monthly_salary_rwf:"2500"},{auth_user_id:"c",job_title:"T",monthly_salary_rwf:900},
  {auth_user_id:"e",job_title:"T",monthly_salary_rwf:100},{auth_user_id:"gone",job_title:"T",monthly_salary_rwf:700}];
 const lines=[{id:"1",auth_user_id:"a",name:"Ana",base_rwf:1000,bonus_rwf:50,deductions_rwf:0},{id:"2",auth_user_id:"b",name:"Ben",base_rwf:2000,bonus_rwf:300,deductions_rwf:100},
  {id:"3",auth_user_id:"gone",name:"Gone",base_rwf:700,bonus_rwf:0,deductions_rwf:0},{id:"4",auth_user_id:"e",name:"Eve",base_rwf:500,bonus_rwf:0,deductions_rwf:300}];
 const items=[{auth_user_id:"a",kind:"canteen",amount_rwf:200},{auth_user_id:"a",kind:"reimbursement",amount_rwf:30},{auth_user_id:"d",kind:"reimbursement",amount_rwf:40}];
 const r=payrollChanges(pay,[...people,{id:"d",name:"Dan"}],lines,items);
 assert.deepEqual(r.add.map(x=>[x.name,x.base_rwf,x.net_rwf]),[["Cy",900,900],["Dan",0,40]]);
 assert.deepEqual(r.change.map(x=>[x.id,x.base_rwf,x.reimburse_rwf,x.charges_rwf,x.net_rwf]),[["1",1000,30,200,880],["2",2500,0,0,2700]]);
 assert.deepEqual(r.remove,["3"]);assert.deepEqual(r.short,["Eve"]);
});
test("the salary list shows account, additions, canteen and what each person will receive",()=>{
 const staff=[{id:"a",name:"Ana",pay:{active:true,monthly_salary_rwf:1000,payment_method:"mtn_momo",account_number:"0788"}},{id:"b",name:"Ben",pay:null},{id:"c",name:"Cy",pay:{active:true,monthly_salary_rwf:500}}];
 const items=[{auth_user_id:"a",kind:"canteen",amount_rwf:100},{auth_user_id:"a",kind:"advance",amount_rwf:50},{auth_user_id:"a",kind:"reimbursement",amount_rwf:20}];
 const [a,b]=payRows(staff,null,items);
 assert.deepEqual([a.account,a.base,a.reimburse,a.canteen,a.other,a.net],["0788",1000,20,100,50,870]);assert.equal(b.noSalary,true);
 const line={auth_user_id:"a",base_rwf:900,bonus_rwf:10,deductions_rwf:5,reimburse_rwf:20,charges_rwf:150};line.net_rwf=netOf(line);
 const rows=payRows(staff,{status:"draft",lines:[line]},items),x=rows[0];
 assert.deepEqual([x.net,x.other,x.old],[775,55,true]);assert.equal(x.base+x.bonus+x.reimburse-x.canteen-x.other,x.net);
 assert.deepEqual([rows[2].counts,rows[2].old],[false,true]);
 assert.deepEqual(payRows(staff,{status:"paid",lines:[line]},items).map(y=>y.name),["Ana"]);
});
test("the same name on two accounts is found in any order, but two roles of one person are not",()=>{
 assert.equal(nameKey("RURANGIRWA Émmanuel"),nameKey("Emmanuel Rurangirwa"));
 const t=[{auth_user_id:"1",name:"Emmanuel Rurangirwa",active:true},{auth_user_id:"2",name:"RURANGIRWA Emmanuel",active:true},
  {auth_user_id:"3",name:"Ana K",active:true,role:"teacher"},{auth_user_id:"3",name:"Ana K",active:true,role:"staff"},{auth_user_id:"4",name:"Ben",active:true},{auth_user_id:"5",name:"Ben",active:false},{auth_user_id:"6",name:"",active:true},{auth_user_id:"7",name:"",active:true}];
 assert.deepEqual(listedTwice(t).map(x=>[x.name,x.count]),[["Emmanuel Rurangirwa",2]]);
});
test("only the owner can approve their own school entry, never a parent claim, and the audit says so",()=>{
 const sql=read("database/school_fees_owner_self_approve_v1.sql");
 assert.match(sql,/own_entry and not \(payment\.source='school_operator'\s+and public\.school_finance_is_owner\(p_school,p_actor\)\)/);
 assert.match(sql,/not between 15 and 500/);assert.match(sql,/'approved_own_entry',own_entry/);
 assert.match(sql,/from public,anon,authenticated/);
});
test("report emails reach parents and the student's own email, but never a school-made login",async()=>{
 const rows={school_guardian_links:[{student_id:"s1",auth_user_id:"p"}],school_students:[{id:"s1",source_application_id:"a1"}],
  school_student_accounts:[{student_id:"s1",auth_user_id:"k"}],school_admission_applications:[{id:"a1",details:{studentEmail:"kid@mail.com",parents:[{email:"dad@mail.com",name:"Dad"}]}}]};
 const q=t=>{const o={then:(ok,no)=>Promise.resolve({data:rows[t],error:null}).then(ok,no)};for(const k of ["select","eq","in","limit"])o[k]=()=>o;return o;};
 const db={from:q,auth:{admin:{getUserById:async id=>({data:{user:{email:id==="p"?"mum@mail.com":"stu001@students.school-example.test",user_metadata:{}}}})}}};
 const got=(await familyEmails(db,"x",["s1"])).get("s1");
 assert.deepEqual(got.map(x=>[x.email,x.student]).sort(),[["dad@mail.com",false],["kid@mail.com",true],["mum@mail.com",false]]);
 const m=to=>reportEmail({school:"S",student:"Ana",term:1,template:"primary",content:{subjects:[]},url:"u",to}).html;
 assert.match(m("student"),/your report card/);assert.match(m("student"),/student login/);assert.match(m("parent"),/parent or guardian of Ana/);
});
test("a student email is optional on the admission form but must be valid",()=>{
 assert.equal(cleanDetails({},{requireParent:false}).studentEmail,"");
 assert.throws(()=>cleanDetails({studentEmail:"nope"},{requireParent:false}),/student's email/);
});
test("removing a person protects the owner and the person doing it",()=>{
 const api=read("app/api/school/[code]/admin/route.js"),b=api.slice(api.indexOf('action==="member.remove"'),api.indexOf('action==="role.save"'));
 for(const x of [/people\.manage/,/target===actor\.id/,/school_owner/,/requireSchoolOwner\(actor\)/,/school_revoke_member/,/schoolAdminAudit/])assert.match(b,x);
});
