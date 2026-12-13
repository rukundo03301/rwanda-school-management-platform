import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {summarizeMarks,applyMarkSources} from "../lib/report-mark-sources.mjs";

const subjects=[{id:"s1",name:"English",code:"CCMEN402",credits:3},{id:"s2",name:"Beverage service",code:"FBOBS401",credits:7}];
const summary=summarizeMarks({
 homework:[{subject_id:"s1",score:8,max_score:10},{subject_id:"s1",score:12,max_score:20},{subject_id:"s2",score:null,max_score:10}],
 marks:[{subject_id:"s1",category:"project",score:40,maximum_marks:50},{subject_id:"s1",category:"end_term",score:30,maximum_marks:50},{subject_id:"s2",category:"end_term",score:45,maximum_marks:50}]});

test("marks are combined by total score over total maximum, and missing sources stay missing",()=>{
 assert.equal(summary.s1.homework.pct,66.67);assert.equal(summary.s1.homework.count,2);
 assert.equal(summary.s2.homework,undefined);assert.equal(summary.s2.end_term.pct,90);
});

test("TVET: credits set the maximum, FA IA CA are filled from homework, projects and exams, typed marks are kept",()=>{
 const {content,filled}=applyMarkSources("tvet",{modules:[{code:"CCMEN402",name:"English",max:100,fa:"",ia:"",ca:""},{code:"FBOBS401",name:"Beverage service",max:100,fa:15,ia:"",ca:""}]},subjects,summary);
 const [en,bev]=content.modules;
 assert.equal(en.max,30);assert.equal(en.fa,6);assert.equal(en.ia,7.2);assert.equal(en.ca,7.2);
 assert.equal(bev.max,70);assert.equal(bev.fa,15);assert.equal(bev.ia,"");assert.equal(bev.ca,25.2);
 assert.ok(filled.includes("CA Beverage service"));assert.ok(!filled.some(f=>f==="FA Beverage service"));
});

test("secondary NESA and primary layouts take marks on their own scales",()=>{
 const sec=applyMarkSources("secondary",{assessmentScheme:"nesa_25_25_50",subjects:[{name:"English",unit:"",project:"",end_term:""}]},subjects,summary).content.subjects[0];
 assert.deepEqual([sec.unit,sec.project,sec.end_term],[16.67,20,30]);
 const pri=applyMarkSources("primary",{subjects:[{name:"English",continuous:"",exam:""}]},subjects,summary).content.subjects[0];
 assert.deepEqual([pri.continuous,pri.exam],[75,60]);
});

test("the server only pulls marks for a class the teacher teaches and a student in that class",()=>{
 const src=readFileSync(new URL("../app/api/school/[code]/term-reports/route.js",import.meta.url),"utf8");
 const block=src.slice(src.indexOf('body.action==="marks"'),src.indexOf('body.action==="save"'));
 assert.match(block,/teachClasses\.includes\(classId\)/);
 assert.match(block,/school_student_enrollments[^]*eq\("student_id",studentId\)/);
 assert.match(block,/school_homework_submissions[^]*eq\("student_id",studentId\)/);
});
