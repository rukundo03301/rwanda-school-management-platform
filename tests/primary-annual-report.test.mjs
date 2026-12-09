import test from "node:test";
import assert from "node:assert/strict";
import {buildPrimaryAnnual} from "../lib/primary-annual.mjs";
import {cleanContent} from "../lib/report-templates.mjs";

const term=(k,marks,extra={})=>({term_number:k,teacher_comment:"T"+k,content:cleanContent("primary",{subjects:marks.map(([name,continuous,exam])=>({name,continuous,exam})),classPosition:k+" out of 5",...extra})});

test("primary annual average is the mean of term totals per subject",()=>{
 const a=buildPrimaryAnnual([term(1,[["Maths",80,70],["English",60,60]]),term(2,[["Maths",90,90],["English",70,50]]),term(3,[["Maths",70,70],["English",80,80]],{deliberation:"promoted",annualPosition:"2 out of 5"})]);
 const m=a.rows.find(r=>r.name==="Maths");
 assert.equal(m.terms[1].to,75);assert.equal(m.terms[2].to,90);assert.equal(m.annual,78.3);assert.equal(m.grade,"B");
 assert.equal(a.terms[2].position,"2 out of 5");assert.equal(a.annual.deliberation,"promoted");assert.equal(a.annual.position,"2 out of 5");
 assert.equal(a.annual.average,72.5);
});

test("missing terms stay blank and primary content keeps positions",()=>{
 const a=buildPrimaryAnnual([term(1,[["Maths",50,50]])]);
 assert.equal(a.terms[2].present,false);assert.equal(a.rows[0].terms[3],null);assert.equal(a.rows[0].annual,50);
 const c=cleanContent("primary",{subjects:[{name:"Maths",continuous:1,exam:1}],deliberation:"bogus",classPosition:"1 out of 3"});
 assert.equal(c.deliberation,"");assert.equal(c.classPosition,"1 out of 3");
 assert.equal(cleanContent("secondary",{subjects:[]}).classPosition,undefined);
});
