import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DEFAULT_DESIGN,cleanDesign,designProblems,maxFor,deliberationLines,abbreviationsText} from "../lib/report-design.mjs";
import {cleanContent,contentProblems} from "../lib/report-templates.mjs";
import {buildTvetAnnual} from "../lib/tvet-annual.mjs";
import {classPositions,reportPercent,rankList} from "../lib/report-positions.mjs";

test("a school can change every word, Max, pass line and the conduct maximum; blanks fall back to the official layout",()=>{
 const d=cleanDesign({qualification:"TVET",reportTitle:"  School report <b> ",defaultMax:"20",moduleMax:{"ccmen 502":15,FBOBP501:"",GENAC502:"30"},
  labels:{fa:"F.A",to:""},passLines:{specific:"60"},conductMax:"50",autoPositions:false,deliberation:["My rule one"],trainerLabel:"Trainer"});
 assert.equal(d.qualification,"TVET");assert.equal(d.reportTitle,"School report b");assert.equal(d.defaultMax,20);
 assert.deepEqual(d.moduleMax,{CCMEN502:15,GENAC502:30});
 assert.equal(d.labels.fa,"F.A");assert.equal(d.labels.to,"TO");
 assert.deepEqual(d.passLines,{specific:60,general:50,complementary:50});assert.equal(d.conductMax,50);assert.equal(d.autoPositions,false);
 assert.equal(maxFor(d,"ccmen502"),15);assert.equal(maxFor(d,"FBOXX501"),20);assert.equal(maxFor(cleanDesign({}),"X"),100);
 assert.equal(deliberationLines(d)[0],"My rule one");assert.match(deliberationLines(d)[2],/specific modules is 60%/);
 assert.match(abbreviationsText(d),/^F\.A: Formative/);
 assert.deepEqual(cleanDesign(null),cleanDesign(DEFAULT_DESIGN));
 assert.deepEqual(designProblems({defaultMax:0,passLines:{general:120}}),["Default Weight must be a number from 1 to 1000.","Pass line for general modules must be a number from 0 to 100."]);
});

test("marks follow the school's Max, pass lines and conduct maximum, and never pass 100%",()=>{
 const d=cleanDesign({defaultMax:20,passLines:{specific:60},conductMax:50});
 const c=cleanContent("tvet",{modules:[{code:"FBOBP501",name:"Bakery",max:20,fa:13,ia:12,ca:12}],conductMarks:45},[],d);
 assert.equal(c.modules[0].total,37);assert.equal(c.modules[0].outOf,60);assert.equal(c.modules[0].competence,"competent"); // 61.7% >= 60
 assert.equal(cleanContent("tvet",{modules:[{code:"FBOBP501",name:"Bakery",max:20,fa:13,ia:12,ca:12}]},[]).modules[0].competence,"not_yet_competent"); // official 70%
 assert.deepEqual(contentProblems("tvet",{modules:[{name:"X",max:15,fa:16}]},d),["X FA must be a number from 0 to 15."]);
 assert.deepEqual(contentProblems("tvet",{conductMarks:45}),["Conduct marks must be a number from 0 to 40."]);
 const a=buildTvetAnnual([{term_number:1,content:c}],{passLines:d.passLines});
 assert.equal(a.rows[0].pct,61.67);assert.equal(a.rows[0].decision,"competent");assert.ok(a.annual.pct<=100);
});

test("positions come from the marks: highest first, equal marks share a place, the year so far adds the terms",()=>{
 const mod=(fa,ca,max=20)=>({modules:[{code:"FBOBP501",name:"Bakery",max,fa,ca}]});
 const reports=[
  {student_id:"a",term_number:1,template:"tvet",content:mod(18,18)},   // 90%
  {student_id:"b",term_number:1,template:"tvet",content:mod(15,15)},   // 75%
  {student_id:"c",term_number:1,template:"tvet",content:mod(15,15)},   // 75%
  {student_id:"d",term_number:1,template:"tvet",content:mod(10,10)},   // 50%
  {student_id:"e",term_number:1,template:"tvet",content:{modules:[{code:"FBOBP501",name:"Bakery",max:20}]}}, // no marks: not ranked
  {student_id:"a",term_number:2,template:"tvet",content:mod(4,4)},     // a falls in term 2
  {student_id:"b",term_number:2,template:"tvet",content:mod(20,20)},
 ];
 const p=classPositions(reports);
 assert.deepEqual(["a","b","c","d","e"].map(s=>p.term[1].get(s)||""),["1 out of 4","2 out of 4","2 out of 4","4 out of 4",""]);
 assert.deepEqual(["a","b"].map(s=>p.term[2].get(s)),["2 out of 2","1 out of 2"]);
 // Year so far after Term 2: b = (30+40)/160 = 87.5%, a = (36+8)/160 = 27.5%.
 assert.deepEqual(["a","b"].map(s=>p.annual[2].get(s)),["2 out of 2","1 out of 2"]);
 assert.equal(reportPercent("tvet",mod(77,63,100)),70);
 assert.equal(reportPercent("primary",{average:81.5}),81.5);
 assert.deepEqual([...rankList([{key:"x",pct:null}]).entries()],[]);
});

test("the report design is saved by the owner or approvers only, printed everywhere, and positions are not typed",()=>{
 const api=readFileSync(new URL("../app/api/school/[code]/term-reports/route.js",import.meta.url),"utf8");
 assert.match(api,/action==="design\.save"[^]*ctx\.owner\|\|ctx\.perms\.includes\("reports\.approve"\)/);
 assert.match(api,/in\("status",\["draft","returned"\]\)/);
 assert.match(api,/attachPositions\(db,school\.id,await attachYearTerms/);
 const fam=readFileSync(new URL("../app/api/school/[code]/published-reports/route.js",import.meta.url),"utf8");
 assert.match(fam,/attachPositions\(db,school\.id,await attachYearTerms\([^]*publishedOnly:true\}\),design\)/);
 const tpl=readFileSync(new URL("../app/ui/TvetReportTemplate.jsx",import.meta.url),"utf8");
 for(const s of ["D.reportTitle","D.qualification","D.conductMax","deliberationLines(D)","D.trainerLabel","L[k]"])assert.ok(tpl.includes(s),s);
 const sql=readFileSync(new URL("../database/school_report_settings_v1.sql",import.meta.url),"utf8");
 assert.match(sql,/enable row level security/);assert.match(sql,/platform_tenant_scope_manifest/);assert.doesNotMatch(sql,/\bdelete from\b|\bupdate public\./i);
});

test("Annual stays empty until Terms 1, 2 and 3 are all there (each term stands on its own)",()=>{
 const tpl=readFileSync(new URL("../app/ui/TvetReportTemplate.jsx",import.meta.url),"utf8");
 assert.match(tpl,/const ready=term===3&&T\.every\(t=>a\.terms\[t\]\.present\)/);
 for(const s of ["{ready?one(r.at):\"\"}","{ready?pc(r.pct):\"\"}","{ready?dc(r):\"\"}","{ready?pc(a.annual.pct):\"\"}","{ready?a.annual.position:\"\"}","\"Given after Term 3\""])assert.ok(tpl.includes(s),s);
});
