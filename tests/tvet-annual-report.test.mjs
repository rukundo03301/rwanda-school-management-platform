import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {cleanContent,contentProblems,categoryFor} from "../lib/report-templates.mjs";
import {buildTvetAnnual} from "../lib/tvet-annual.mjs";

test("TVET modules take FA, IA and CA out of the module maximum and group by RTB code",()=>{
 const c=cleanContent("tvet",{modules:[{code:"ccmen402",name:"English",max:30,fa:6,ia:7,ca:9},{code:"GENBA402",name:"Maths",max:60,fa:12},{code:"FBOBS401",name:"Beverage service",max:70}],conductMarks:38,deliberation:"promoted"});
 assert.deepEqual(c.modules.map(m=>[m.code,m.category,m.total]),[["CCMEN402","complementary",22],["GENBA402","general",12],["FBOBS401","specific",null]]);
 assert.equal(c.conductMarks,38);assert.equal(c.deliberation,"promoted");
 assert.deepEqual(contentProblems("tvet",{modules:[{name:"X",max:30,fa:20,ca:20}]}),[]);
 assert.deepEqual(contentProblems("tvet",{modules:[{name:"X",max:30,fa:31}]}),["X FA must be a number from 0 to 30."]);
 assert.deepEqual(contentProblems("tvet",{conductMarks:41}),["Conduct marks must be a number from 0 to 40."]);
 assert.equal(categoryFor("GENAC402"),"general");assert.equal(categoryFor(""),"specific");
});

test("annual report combines Terms 1 to 3, keeps blanks blank and follows the assessor's decision",()=>{
 const t=(n,to,extra={})=>({term_number:n,teacher_comment:"T"+n,content:{classPosition:n+" out of 9",conductMarks:36+n,
  modules:[{code:"CCMEN402",name:"English",category:"complementary",max:30,fa:to/3,ia:to/3,ca:to/3,total:to,...extra},
   {code:"FBOBS401",name:"Beverage",category:"specific",max:100,fa:20,ia:20,ca:20,total:60}]}});
 const a=buildTvetAnnual([t(2,24),t(1,18),{...t(3,27,{competence:"competent"}),headteacher_comment:"Promoted",content:{...t(3,27).content,annualPosition:"2 out of 9",deliberation:"promoted",modules:[{...t(3,27).content.modules[0],competence:"competent"},t(3,27).content.modules[1]]}}]);
 const en=a.rows.find(r=>r.code==="CCMEN402"),bev=a.rows.find(r=>r.code==="FBOBS401");
 assert.equal(en.at,69);assert.equal(en.atMax,270);assert.equal(en.pct,25.56);assert.equal(en.decision,"competent");assert.equal(en.decisionFromMarks,false);
 assert.equal(bev.pct,20);assert.equal(bev.decision,"not_yet_competent");assert.equal(bev.decisionFromMarks,true);
 assert.deepEqual(a.groups.map(g=>g.key),["complementary","specific"]);
 assert.equal(a.terms[1].to,78);assert.equal(a.terms[1].position,"1 out of 9");assert.equal(a.terms[2].conduct,38);
 assert.equal(a.annual.position,"2 out of 9");assert.equal(a.annual.deliberation,"promoted");assert.equal(a.annual.conduct,38);
 const only1=buildTvetAnnual([t(1,18)]);assert.equal(only1.terms[2].present,false);assert.equal(only1.terms[2].to,null);
});

test("legacy formative and summative reports still print their total",()=>{
 const c=cleanContent("tvet",{modules:[{name:"Bar",formative:38,summative:37}]});
 const a=buildTvetAnnual([{term_number:1,content:c}]);
 assert.equal(a.rows[0].terms[1].to,75);assert.equal(a.rows[0].terms[1].fa,null);
});

test("the printed report follows the RTB layout and families only see published terms",()=>{
 const ui=readFileSync(new URL("../app/ui/TvetReportTemplate.jsx",import.meta.url),"utf8")+readFileSync(new URL("../lib/report-design.mjs",import.meta.url),"utf8");
 for(const s of ["LEARNER'S ASSESSMENT REPORT","COMPLEMENTARY MODULES","CORE MODULES","GENERAL MODULES","SPECIFIC MODULES","TERM {t}","ANNUAL","PERCENTAGE","POSITION","CONDUCT","CLASS TRAINER'S COMMENTS","Deliberation conditions","Abbreviations","SDMS ID No","Parent / Guardian"])assert.ok(ui.includes(s),s);
 const pub=readFileSync(new URL("../app/api/school/[code]/published-reports/route.js",import.meta.url),"utf8");
 assert.match(pub,/attachYearTerms\([^]*publishedOnly:true/);
 const lib=readFileSync(new URL("../lib/report-year-terms.mjs",import.meta.url),"utf8");
 assert.match(lib,/x\.term_number<r\.term_number/);
});

test("each of FA, IA and CA is out of Max, exactly like the RTB paper report (never above 100%)",()=>{
 // Aisha's case: Max 100, FA 77, CA 63 -> TO 140 out of 200 = 70%, not 140%.
 const c=cleanContent("tvet",{modules:[{code:"CCMBO502",name:"Organize business",max:100,fa:77,ca:63},{code:"CCMCZ501",name:"Harmony",max:30,fa:24,ia:16}]});
 assert.deepEqual(c.modules.map(m=>[m.total,m.outOf]),[[140,200],[40,60]]);
 const a=buildTvetAnnual([{term_number:1,content:c}]);
 assert.equal(a.rows[0].pct,70);assert.equal(a.rows[1].pct,66.67);assert.equal(a.terms[1].max,260);
 assert.equal(a.rows[0].terms[1].ia,null);
 // Real paper report GS Akumunigo, ELTEM401 Max 100: T1 36+36, T2 48.6+44, T3 78.6+70+29.5 -> AT 342.7, 49.0%, NYC.
 const t=(n,fa,ia,ca)=>({term_number:n,content:cleanContent("tvet",{modules:[{code:"ELTEM401",name:"Install industrial electrical motors",max:100,fa,ia,ca}]})});
 const p=buildTvetAnnual([t(1,36,"",36),t(2,48.6,"",44),t(3,78.6,70,29.5)]).rows[0];
 assert.equal(p.at,342.7);assert.equal(p.atMax,700);assert.equal(p.pct,48.96);assert.equal(p.decision,"not_yet_competent");
 // ELTIA402 Max 200, only Term 3 with all three parts 186 -> 558 / 600 = 93%, competent.
 const w=buildTvetAnnual([{term_number:3,content:cleanContent("tvet",{modules:[{code:"ELTIA402",name:"Integrate the workplace",max:200,fa:186,ia:186,ca:186}]})}]).rows[0];
 assert.equal(w.pct,93);assert.equal(w.decision,"competent");
 for(const r of [...a.rows,p,w])assert.ok(r.pct<=100);
});
