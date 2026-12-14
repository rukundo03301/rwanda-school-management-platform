import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {studioColumns,rowFromReport,rankRows,bandFor,parseTable,templateCsv,importTable,pasteBlock,autoComment,contentFromRow,cellProblem} from "../lib/report-studio.mjs";
import {cleanContent,missingForSubmit} from "../lib/report-templates.mjs";

const mods=[{name:"English",code:"CCMEN402"},{name:"Bakery",code:"FBOBK401"}];
const cols=studioColumns("tvet",mods,{CCMEN402:30});
const students=[{id:"a",name:"Ally SHYAKA",code:"STU-1"},{id:"b",name:"Divine UWASE",code:"STU-2"},{id:"c",name:"Paul MUGISHA",code:"STU-3"}];
const rows=students.map(s=>rowFromReport("tvet",s,null));

test("columns follow the level and the module maximum",()=>{
 assert.deepEqual(cols.map(c=>c.id+"/"+c.max),["CCMEN402|fa/30","CCMEN402|ia/30","CCMEN402|ca/30","FBOBK401|fa/100","FBOBK401|ia/100","FBOBK401|ca/100"]);
 assert.deepEqual(studioColumns("secondary",["Maths"]).map(c=>c.field+c.max),["unit25","project25","end_term50"]);
 assert.equal(cellProblem(cols[0],"31"),"Must be 0 to 30");assert.equal(cellProblem(cols[0],"x"),"Not a number");assert.equal(cellProblem(cols[0],"12,5"),"");
});

test("Excel paste, the CSV template and imports match students by ID, never by position alone",()=>{
 const m=parseTable("8\t9\t10\n5\t5\t5");assert.deepEqual(m,[["8","9","10"],["5","5","5"]]);
 const p=pasteBlock(m,cols,rows,1,0);assert.deepEqual(p.updates.b.marks,{"CCMEN402|fa":8,"CCMEN402|ia":9,"CCMEN402|ca":10});assert.deepEqual(p.problems,[]);
 const csv=templateCsv(cols,rows);assert.match(csv,/^﻿Student ID,Student name,English \(CCMEN402\) FA \/30/);
 const back=parseTable(csv.replace("﻿","").replace("STU-3,Paul MUGISHA,,,","STU-3,Paul MUGISHA,9,40,"));
 const imp=importTable(back,cols,rows);
 assert.deepEqual(imp.updates.c.marks,{"CCMEN402|fa":9});
 assert.equal(imp.problems.length,1);assert.match(imp.problems[0],/Row 4, English \(CCMEN402\) IA: Must be 0 to 30/);
 const bad=importTable([["Student ID","English (CCMEN402) FA"],["STU-9","4"],["STU-1","4"],["STU-1","5"]],cols,rows);
 assert.deepEqual(bad.problems,["Row 2: student STU-9 is not in this class.","Row 4: Ally SHYAKA appears twice."]);
 const semi=parseTable('Student ID;Student name\n"STU-1";"Ally; S"');assert.deepEqual(semi[1],["STU-1","Ally; S"]);
});

test("positions share ties, bands and comments come from the marks",()=>{
 const g=[{...rows[0],marks:{"CCMEN402|fa":30,"CCMEN402|ia":30,"CCMEN402|ca":30}},{...rows[1],marks:{"CCMEN402|fa":30,"CCMEN402|ia":30,"CCMEN402|ca":30}},{...rows[2],marks:{"CCMEN402|fa":3}}];
 const r=rankRows(g,cols);
 assert.deepEqual([r.a.position,r.b.position,r.c.position,r.a.of],[1,1,3,3]);assert.equal(r.a.pct,100);
 assert.equal(bandFor(100),"Excellent");assert.equal(bandFor(49.9),"Needs support");assert.equal(bandFor(null),"");
 assert.match(autoComment(g[2],cols,r.c),/^This term was difficult \(10%\)\. Paul needs close support, especially in English\.$/);
});

test("a grid row becomes valid report content with position and automatic competence",()=>{
 const base={modules:mods.map(m=>({...m,category:m.code.startsWith("CCM")?"complementary":"specific",max:100,fa:"",ia:"",ca:"",competence:""}))};
 const row={...rows[0],marks:{"CCMEN402|fa":18,"CCMEN402|ia":18,"CCMEN402|ca":24,"FBOBK401|fa":20,"FBOBK401|ia":20,"FBOBK401|ca":20}};
 const c=contentFromRow("tvet",base,row,cols,{position:2,of:19},cat=>cat==="specific"?70:50);
 assert.equal(c.classPosition,"2 out of 19");
 assert.deepEqual(c.modules.map(m=>[m.max,m.competence]),[[30,"competent"],[100,"not_yet_competent"]]);
 assert.deepEqual(missingForSubmit("tvet",cleanContent("tvet",c)),[]);
});

test("the server saves a class in one request, row by row, and the queue can sign many",()=>{
 const api=readFileSync(new URL("../app/api/school/[code]/term-reports/route.js",import.meta.url),"utf8");
 assert.match(api,/body\.action==="saveMany"[^]*slice\(0,80\)[^]*for\(const it of items\)\{\s*try\{/);
 const ui=readFileSync(new URL("../app/s/[code]/term-reports/TermReports.jsx",import.meta.url),"utf8");
 assert.match(ui,/Sign and approve selected/);assert.match(ui,/<ReportStudio /);
});

test("TVET: FA, IA and CA are each out of the module maximum (RTB report)",async()=>{
 const {rowCellProblem}=await import("../lib/report-studio.mjs");
 const row={marks:{"CCMEN402|fa":25,"CCMEN402|ia":25,"CCMEN402|ca":25}};
 assert.equal(rowCellProblem(row,cols[2],cols),"");
 assert.equal(rowCellProblem({marks:{"CCMEN402|ca":31}},cols[2],cols),"Must be 0 to 30");
});
