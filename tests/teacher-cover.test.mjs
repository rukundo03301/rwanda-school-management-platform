import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {kigaliToday,addDays,checkCoverDates,rowState,coverSuggestions,clashFor,isIsoDate} from "../lib/teacher-cover.mjs";

test("Kigali date and day maths",()=>{
 assert.equal(kigaliToday(Date.parse("2026-12-13T22:30:00Z")),"2026-12-14"); // 00:30 in Kigali
 assert.equal(kigaliToday(Date.parse("2026-12-13T21:30:00Z")),"2026-12-13");
 assert.equal(addDays("2026-12-31",1),"2027-01-01");
 assert.equal(isIsoDate("2026-02-30"),false);
});

test("cover dates must make sense",()=>{
 const t="2026-12-14";
 assert.equal(checkCoverDates(t,"2026-12-20",t),null);
 assert.match(checkCoverDates("2026-12-20",t,t),/before the start/);
 assert.match(checkCoverDates("2026-10-01","2026-12-20",t),/30 days ago/);
 assert.match(checkCoverDates("2026-12-01","2026-12-10",t),/already passed/);
 assert.match(checkCoverDates(t,"2028-01-01",t),/one year/);
 assert.match(checkCoverDates("","",t),/Choose/);
});

test("what a row means today",()=>{
 const t="2026-12-14";
 assert.equal(rowState({kind:"regular",active:true},t),"regular");
 assert.equal(rowState({kind:"regular",active:false,paused_until:"2026-12-20"},t),"paused");
 assert.equal(rowState({kind:"cover",active:true,starts_on:"2026-12-10",ends_on:"2026-12-20"},t),"cover");
 assert.equal(rowState({kind:"cover",active:false,starts_on:"2026-12-16",ends_on:"2026-12-20"},t),"cover-soon");
 assert.equal(rowState({kind:"cover",active:false,starts_on:"2026-12-01",ends_on:"2026-12-13"},t),"ended");
 assert.equal(rowState({kind:"cover",active:false,starts_on:"2026-12-10",ends_on:"2026-12-20",ended_at:"x"},t),"ended");
});

test("cover suggestions: same subject first, then the class, then the least busy; the away teacher is left out",()=>{
 const T=[{id:"a",name:"Alice"},{id:"b",name:"Bosco"},{id:"c",name:"Claire"},{id:"d",name:"Didier"}];
 const A=[
  {teacher_id:"a",class_id:"S5",subject_id:"chem",kind:"regular",active:true},
  {teacher_id:"b",class_id:"S3",subject_id:"chem",kind:"regular",active:true},
  {teacher_id:"b",class_id:"S2",subject_id:"bio",kind:"regular",active:true},
  {teacher_id:"c",class_id:"S5",subject_id:"math",kind:"regular",active:true},
 ];
 const s=coverSuggestions({teachers:T,assignments:A,classId:"S5",subjectId:"chem",awayIds:["a"],today:"2026-12-14"});
 assert.deepEqual(s.map(x=>x.id),["b","c","d"]);
 assert.equal(s[0].sameSubject,true);assert.equal(s[1].knowsClass,true);assert.equal(s[2].load,0);
 assert.deepEqual(clashFor(A,"d","S5","chem","2026-12-14"),["a"]);
});

test("the database change keeps one active switch and lists the new tables for the demo-school delete",()=>{
 const sql=readFileSync(new URL("../database/school_teacher_cover_v1.sql",import.meta.url),"utf8");
 for(const t of ["school_teacher_absences","school_teacher_class_requests"]){
  assert.match(sql,new RegExp("create table if not exists public\\."+t));
  assert.match(sql,new RegExp("enable row level security[\\s\\S]*"+t+"|"+t+" enable row level security"));
 }
 assert.match(sql,/array\['school_teacher_absences','school_teacher_class_requests'\]/);
 assert.match(sql,/revoke all on function public\.school_sync_teacher_covers\(uuid\) from public,anon,authenticated/);
 assert.match(sql,/Africa\/Kigali/);
});

test("teachers page is in both menus and a teacher may open it",async()=>{
 const nav=await import("../lib/portal-nav.mjs");
 assert.ok(nav.ROLE_PAGES.teacher.includes("teachers"));
 assert.ok(nav.FRAMED_PAGES.includes("teachers"));
 assert.ok(nav.portalNav("teacher","RW-SCH-000006","teachers").some(i=>i.label==="My Classes"&&i.active));
 assert.ok(nav.portalNav("school_owner","RW-SCH-000006","teachers").some(i=>i.label==="Teachers & Classes"&&i.active));
});
