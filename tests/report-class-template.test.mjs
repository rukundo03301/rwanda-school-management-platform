import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {cleanClassTemplate,compactTemplate,resolveTemplate,classDesign,syncModules,removeForLearner} from "../lib/report-class-template.mjs";
import {cleanDesign,maxFor} from "../lib/report-design.mjs";
import {cleanContent,missingForSubmit} from "../lib/report-templates.mjs";
import {studioColumns,rowFromReport,contentFromRow} from "../lib/report-studio.mjs";

const chem={code:"GENAC502",name:"Chemistry"},eco={code:"GENAB502",name:"Ecology"},eng={code:"CCMEN502",name:"English"},french={code:"TORFP303",name:"Français"};
const codes=l=>l.map(m=>m.code);
const design=cleanDesign({});
const draft=(...mods)=>cleanContent("tvet",{modules:mods});

test("a subject added to the class after the first save reaches the draft, and typed marks are kept",()=>{
 const t=resolveTemplate(null,[eng,french],[eng,french]);
 const c=syncModules(draft({...eng,max:30,fa:20,ca:25}),t,design).content;
 assert.deepEqual(codes(c.modules),["CCMEN502","TORFP303"]);
 assert.equal(c.modules[0].fa,20);assert.equal(c.modules[0].max,30);assert.equal(c.modules[1].max,100);
 assert.deepEqual(syncModules(c,t,design).content,c);
});

test("take Chemistry off, use Ecology: marks are set aside, never printed, and come back",()=>{
 const links=[chem,eco];
 const t=resolveTemplate({modules:[eco],hidden:[chem]},links,links);
 const s=cleanContent("tvet",syncModules(draft({...chem,fa:60,ca:70}),t,design).content);
 assert.deepEqual(codes(s.modules),["GENAB502"]);assert.equal(s.average,null);assert.equal(s.setAside[0].fa,60);
 const back=syncModules(s,resolveTemplate({modules:[chem,eco],hidden:[]},links,links),design).content;
 assert.deepEqual(back.modules.map(m=>[m.code,m.fa]),[["GENAC502",60],["GENAB502",null]]);assert.equal(back.setAside,undefined);
 assert.equal(syncModules(draft(chem),t,design).content.setAside,undefined);
});

test("a module removed for one learner stays removed, also after saving",()=>{
 const t=resolveTemplate(null,[chem,eco],[]);
 const c=draft({...chem,fa:10},eco);
 const r=cleanContent("tvet",removeForLearner(c,c.modules.slice(1)));
 assert.deepEqual(codes(syncModules(r,t,design).content.modules),["GENAB502"]);
 // Renaming a row is an edit, not a removal.
 assert.equal(removeForLearner(c,c.modules.map((m,i)=>i?m:{...m,code:"X1"})).setAside,undefined);
 // Typing a mark for it in the class grid puts it back with its old mark.
 const cols=studioColumns("tvet",t.modules),row=rowFromReport("tvet",{id:"a",name:"A"},{content:r});row.marks["GENAC502|ca"]=50;
 const g=contentFromRow("tvet",r,row,cols,null,()=>50);
 assert.equal(g.modules.find(m=>m.code==="GENAC502").ca,50);assert.deepEqual(g.setAside,[]);
});

test("the template sets order, name, group, Weight and words; a Weight below a typed mark is not forced",()=>{
 const saved=compactTemplate(cleanClassTemplate({qualificationTitle:"Tourism Level 5",modules:[{...eco,max:"20",category:"specific"},{...eng,max:30}],hidden:[]}),[eco,eng]);
 assert.equal(saved.modules[0].name,undefined);
 const t=resolveTemplate(saved,[eco,eng],[eco,eng]),d=classDesign(design,saved);
 assert.equal(t.modules[0].name,"Ecology");assert.equal(t.modules[0].category,"specific");assert.equal(maxFor(d,"GENAB502"),20);
 assert.equal(d.qualificationTitle,"Tourism Level 5");assert.equal(cleanDesign(d).qualificationTitle,"Tourism Level 5");
 const r=syncModules(draft({...eng,max:100,fa:80},{...eco,max:100,fa:15}),t,d,{applyWeights:true});
 assert.deepEqual(r.content.modules.map(m=>[m.code,m.max]),[["GENAB502",20],["CCMEN502",100]]);assert.deepEqual(r.keptWeight,["CCMEN502"]);
});

test("a class that gives no IA gets its decision from FA and CA",()=>{
 const d=classDesign(design,{uses:["fa","ca"],modules:[],hidden:[]});
 const c=cleanContent("tvet",{modules:[{...eng,max:30,fa:20,ca:25}]},undefined,d);
 assert.equal(c.modules[0].competence,"competent");assert.deepEqual(missingForSubmit("tvet",c,d),[]);
 assert.deepEqual(missingForSubmit("tvet",cleanContent("tvet",{modules:[{...eng,fa:20}]},undefined,d),d),["English marks (FA and CA)"]);
 assert.deepEqual(studioColumns("tvet",[eng],{},d.uses).map(x=>x.field),["fa","ca"]);
 assert.deepEqual(studioColumns("tvet",[eng]).map(x=>x.field),["fa","ia","ca"]);
});

test("bad templates are refused, and only people of the class can save, never touching submitted reports",()=>{
 const p=[];cleanClassTemplate({uses:[],modules:[eng,eng,{...eco,max:0}]},p);assert.equal(p.length,3);
 const api=readFileSync(new URL("../app/api/school/[code]/term-reports/route.js",import.meta.url),"utf8");
 const part=api.slice(api.indexOf('"template.save"'),api.indexOf("// Saves one"));
 assert.match(part,/teachClasses\.includes\(classId\)/);assert.match(part,/in\("status",\["draft","returned"\]\)/);assert.match(part,/eq\("updated_at",d\.updated_at\)/);
 assert.match(api,/design:\{\.\.\.clean,classTemplates:templates\}/);
 const fam=readFileSync(new URL("../app/api/school/[code]/published-reports/route.js",import.meta.url),"utf8");
 assert.match(fam,/const \{setAside,\.\.\.rest\}/);
});
