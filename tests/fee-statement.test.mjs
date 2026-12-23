import test from "node:test";
import assert from "node:assert/strict";
import {Pdf,textWidth,fit} from "../lib/pdf-lite.mjs";
import {statementPdf,statementSheets} from "../lib/fee-statement.mjs";
import {reminderText,billText,paidText} from "../lib/family-notices.mjs";

const sample={school:{name:"Ecole Sainte Marie",code:"RW-SCH-000001",color:"#204a78",phone:"0788000000",email:""},
 student:{name:"Jean Test",code:"STU-1",className:"S1 A"},
 events:[{date:"2026-09-01",ref:"RW-INV-1",what:"School fees (Term 1)",charge:150000,paid:0,balance:150000,order:0},
  {date:"2026-09-10",ref:"RW-RCT-1",what:"Payment, MTN MoMo ref 12345",charge:0,paid:100000,balance:50000,order:1}],
 pending:[{date:"2026-09-12",what:"Cash ref 999",amount:5000}],totals:{billed:150000,paid:100000,waived:0,balance:50000},generated:"2026-12-13T08:00:00Z"};
const latin1=b=>Buffer.from(b).toString("latin1");

test("the PDF has a correct cross-reference table",()=>{
 const s=latin1(statementPdf(sample,null));
 assert.ok(s.startsWith("%PDF-1.4"));assert.ok(s.trimEnd().endsWith("%%EOF"));
 const start=Number(/startxref\n(\d+)/.exec(s)[1]);assert.equal(s.slice(start,start+4),"xref");
 const offs=[...s.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].map(m=>Number(m[1]));
 offs.forEach((o,i)=>assert.equal(s.slice(o,o+(String(i+1)+" 0 obj").length),(i+1)+" 0 obj"));
});
test("the statement shows the school, the student and the balance",()=>{
 const s=latin1(statementPdf(sample,null));
 for(const t of ["Ecole Sainte Marie","FEE STATEMENT","Jean Test","STU-1","Balance due: 50,000 RWF","still being checked"])assert.ok(s.includes(t),t);
});
test("long statements continue on more pages",()=>{
 const many={...sample,events:Array.from({length:120},(_,i)=>({date:"2026-09-01",ref:"R"+i,what:"Item "+i,charge:1000,paid:0,balance:1000*(i+1),order:0}))};
 const s=latin1(statementPdf(many,null));
 assert.ok(/\/Count [3-9]/.test(s));assert.ok(s.includes("Page 1 of"));
});
test("text that does not fit is shortened, odd characters do not break the file",()=>{
 assert.ok(textWidth(fit("A very long school name that goes on and on",10,60),10)<=60);
 const p=new Pdf();p.text(10,10,"Umwana (w'ishuri) \\ “quote” – emoji 😀");
 assert.ok(latin1(p.bytes()).includes("Umwana \\(w'ishuri\\) \\\\"));
});
test("the Excel statement lists every line and the totals",()=>{
 const [sh]=statementSheets(sample);
 assert.equal(sh.columns.length,6);assert.ok(sh.rows.some(r=>r[2]==="Balance due"&&r[5]===50000));
 assert.ok(sh.rows.some(r=>r[2]==="Cash ref 999"));
});
test("parent messages say what is owed in plain words",()=>{
 const r=reminderText("Jean Test",{total:65000,bills:[{description:"Meals",owe:15000,dueOn:"2026-10-01"},{description:"School fees",owe:50000}]},"Ecole Sainte Marie");
 assert.match(r,/Meals: 15,000 RWF \(due 01\/10\/2026\)/);assert.match(r,/Total still to pay: 65,000 RWF/);
 assert.match(billText("Jean Test","School uniform",20000,"2026-11-30"),/School uniform, 20,000 RWF, due 30\/11\/2026/);
 assert.match(paidText("Jean Test",50000,"School fees","RW-RCT-9",0),/All fees are paid/);
 assert.match(paidText("Jean Test",5000,"Meals","",10000),/Still to pay: 10,000 RWF/);
});

import {paySheetPdf,payslipsPdf,paySheets,monthLabel} from "../lib/payroll-docs.mjs";
const run={period:"2026-11",status:"approved",total_rwf:330000,approved_at:"2026-11-28T10:00:00Z",lines:[
 {auth_user_id:"a",name:"Joseph Teacher",job_title:"Teacher",base_rwf:200000,bonus_rwf:20000,deductions_rwf:10000,net_rwf:210000,note:"Advance repaid",checkedByName:"Accountant"},
 {auth_user_id:"b",name:"Alice Cook",job_title:"Cook",base_rwf:120000,bonus_rwf:0,deductions_rwf:0,net_rwf:120000,note:""}]};
test("the pay sheet lists everyone and the total",()=>{
 const s=latin1(paySheetPdf("St Francis",run,{a:"mtn_momo"}));
 for(const t of ["SALARIES NOVEMBER 2026","Joseph Teacher","Alice Cook","MTN MoMo","Total to pay: 330,000 RWF"])assert.ok(s.includes(t),t);
});
test("there is one payslip page per person",()=>{
 const s=latin1(payslipsPdf("St Francis",run,run.lines,{}));
 assert.match(s,/\/Count 2/);assert.ok(s.includes("PAYSLIP"));assert.ok(s.includes("Advance repaid"));assert.ok(s.includes("210,000 RWF"));
});
test("the Excel pay sheet adds up",()=>{
 const [sh]=paySheets("St Francis",run,{});const tot=sh.rows[sh.rows.length-1];
 assert.equal(monthLabel("2026-11"),"November 2026");assert.deepEqual(tot.slice(4,10),[320000,20000,0,0,10000,330000]);
});
test("a long school name is shown in full by using a smaller font",()=>{
 const s=latin1(statementPdf({...sample,school:{...sample.school,name:"St Francis Good Shepherd B TSS"}},{bytes:new Uint8Array([255,216,255,217]),width:1,height:1}));
 assert.ok(s.includes("(St Francis Good Shepherd B TSS)"));
});
