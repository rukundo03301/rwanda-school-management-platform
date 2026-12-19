import test from "node:test";
import assert from "node:assert/strict";
import {reportRows,reportSummary,reportMailText} from "../lib/report-summary.mjs";
import {reportEmail} from "../lib/report-email.mjs";

test("TSS report rows and summary for the parent email",()=>{
 const c={modules:[{code:"CCM101",name:"Maths",total:150,outOf:200,competence:"competent"}],average:75,classPosition:"2 out of 30",conductMarks:38,attendance:{present:60,total:62},deliberation:"promoted"};
 assert.deepEqual(reportRows("tvet",c),[["CCM101 Maths","150 / 200","Competent"]]);
 assert.deepEqual(reportSummary("tvet",c).map(x=>x[0]),["Average","Position in class","Conduct","Attendance","Decision"]);
});

test("primary and nursery reports also give rows",()=>{
 assert.deepEqual(reportRows("primary",{subjects:[{name:"English",total:81.5,grade:"A"}]}),[["English","81.5 / 100","A"]]);
 assert.equal(reportRows("nursery",{areas:{}}).length>0,true);
});

test("the email escapes names and carries the report link",()=>{
 const m=reportEmail({school:"St <Francis>",student:"Ana",className:"L3",term:1,yearName:"2026-2027",template:"primary",content:{subjects:[]},url:"https://x/s/A/report-card"});
 assert.match(m.subject,/Ana: Term 1 report card/);
 assert.ok(m.html.includes("St &lt;Francis&gt;")&&!m.html.includes("<Francis>"));
 assert.ok(m.text.includes("https://x/s/A/report-card"));
 assert.ok(reportMailText({school:"S",student:"Ana",term:2,template:"tvet",content:{},url:"u"}).includes("Term 2"));
});
