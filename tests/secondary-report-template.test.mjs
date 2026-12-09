import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {cleanContent,contentProblems,missingForSubmit} from "../lib/report-templates.mjs";
import {secondaryAssessmentLayout,secondaryLevelLabel,scoreLabel,safeTenantReportColor,NESA_COMPONENT_SCHEME} from "../lib/secondary-report-format.mjs";
const read=(path)=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
const content={
 assessmentScheme:"nesa_25_25_50",
 subjects:[
  {name:"Mathematics",unit:17,project:19,end_term:34},
  {name:"English",unit:22,project:21,end_term:44},
  {name:"Kinyarwanda",unit:20,project:20,end_term:40},
  {name:"Biology",unit:19,project:18,end_term:39},
  {name:"Chemistry",unit:18,project:17,end_term:37},
  {name:"Physics",unit:16,project:19,end_term:38},
  {name:"History",unit:21,project:22,end_term:40},
  {name:"Geography",unit:20,project:19,end_term:42}
 ],attendance:{present:54,total:57},conduct:"Very good"
};
test("approved S2 design reproduces all eight example subject totals and 77.75% average",()=>{
 const report=cleanContent("secondary",content);
 assert.equal(report.assessmentScheme,NESA_COMPONENT_SCHEME);
 assert.deepEqual(report.subjects.map(x=>x.total),[70,87,80,76,72,73,83,81]);
 assert.equal(report.average,77.75);
 assert.equal(report.attendance.present,54);
 assert.equal(missingForSubmit("secondary",report).length,0);
 const layout=secondaryAssessmentLayout(report);
 assert.deepEqual(layout.columns,["UNIT (25)","PROJECT (25)","EXAM (50)","TOTAL / 100"]);
 assert.deepEqual(layout.rows[0].points,[17,19,34,70]);
});
test("marks are bounded by each assessment maximum; missing marks never become zero",()=>{
 assert.deepEqual(contentProblems("secondary",{...content,subjects:[{name:"Math",unit:26,project:5,end_term:20}]}).length,1);
 assert.deepEqual(contentProblems("secondary",{...content,subjects:[{name:"Math",unit:18,project:26,end_term:20}]}).length,1);
 assert.deepEqual(contentProblems("secondary",{...content,subjects:[{name:"Math",unit:18,project:25,end_term:51}]}).length,1);
 assert.throws(()=>cleanContent("secondary",{...content,subjects:[{name:"Math",unit:26,project:5,end_term:20}]}));
 const blank=cleanContent("secondary",{...content,subjects:[{name:"Math",unit:0,project:"",end_term:0}]});
 assert.equal(blank.average,null,"partial secondary results must not show a misleading average");
 assert.equal(blank.subjects[0].total,null);
 assert.deepEqual(missingForSubmit("secondary",blank),["Math marks"]);
 assert.equal(scoreLabel(blank.subjects[0].total),"—");
 const zero=cleanContent("secondary",{...content,subjects:[{name:"Math",unit:0,project:0,end_term:0}]});
 assert.equal(zero.subjects[0].total,0);
 assert.equal(scoreLabel(zero.subjects[0].total),"0");
});
test("historical secondary reports retain their original 50/50 calculation, primary is unchanged",()=>{
 const old=cleanContent("secondary",{subjects:[{name:"English",continuous:80,exam:60}]});
 assert.equal(old.assessmentScheme,"legacy_50_50");
 assert.equal(old.subjects[0].total,70);
 const original=cleanContent("primary",{subjects:[{name:"Math",continuous:80,exam:60}]});
 assert.equal(original.subjects[0].total,70);
 assert.equal(original.assessmentScheme,undefined);
 const layout=secondaryAssessmentLayout(old);
 assert.deepEqual(layout.columns,["CONTINUOUS %","EXAM %","TOTAL %"]);
});
test("class level and brand are derived from the selected school, with safe fallbacks",()=>{
 assert.equal(secondaryLevelLabel("Senior 2 Stream A"),"ORDINARY LEVEL");
 assert.equal(secondaryLevelLabel("S5 A"),"ADVANCED LEVEL");
 assert.equal(secondaryLevelLabel("Secondary A"),"SECONDARY EDUCATION");
 assert.equal(safeTenantReportColor("#2547C4"),"#2547C4");
 assert.equal(safeTenantReportColor("url(javascript:bad)"),"#1E3A8A");
});
test("teacher, school approver and published parent/student views all use the same branded template",()=>{
 const comp=read("app/ui/SecondaryReportTemplate.jsx");
 const dispatch=read("app/ui/TermReportView.jsx");
 const teacher=read("app/s/[code]/term-reports/TermReports.jsx");
 const family=read("app/s/[code]/report-card/PublishedReportCard.jsx");
 const api=read("app/api/school/[code]/term-reports/route.js");
 const published=read("app/api/school/[code]/published-reports/route.js");
 const css=read("app/ui/secondary-report.css");
 assert.match(comp,/logoUrl\?<img src=\{logoUrl\}/);
 assert.match(comp,/DRAFT — NOT PUBLISHED/);
 assert.match(comp,/secondaryLevelLabel\(className\)/);
 assert.match(dispatch,/if\(t==="secondary"\)return <SecondaryReportTemplate/);
 assert.match(teacher,/schoolName=\{data\.school\?\.name\}/);
 assert.match(teacher,/logoUrl=\{data\.school\?\.logoUrl\}/);
 assert.match(teacher,/Print draft \/ Save PDF/);
 assert.match(family,/\["primary","secondary","tvet"\]\.includes\(nursery\?\.template\)&&<TermReportView/);
 assert.match(family,/brandColor=\{school\.primaryColor\}/);
 assert.match(api,/from\("platform_school_sites"\)/);
 assert.match(api,/publishedBrand=site\?\.is_published===true\?site:null/);
 assert.match(published,/\.eq\("status","published"\)/);
 assert.match(published,/school_guardian_links/);
 assert.match(css,/@page\{size:A4 portrait;margin:10mm\}/);
 assert.match(css,/@media print/);
 assert.match(css,/print-color-adjust:exact/);
 assert.doesNotMatch(comp,/Remezo Demonstration|Aline Uwera|Eric Niyonsenga/);
});
