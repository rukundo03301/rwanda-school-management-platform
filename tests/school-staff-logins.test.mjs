import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {generatePassword,usernameBase,usernameCandidates,staffLoginEmail,usernameFromEmail,nameParts,SCHOOL_ISSUED} from "../lib/school-staff-logins.mjs";

test("username is first initial + last name, lowercase",()=>{
 assert.equal(usernameBase("John","Doe"),"jdoe");
 assert.equal(usernameBase(" Érica ","Mukamana-Uwase"),"emukamanauwase");
 assert.equal(usernameBase("A","B"),"abuser".slice(0,6));
 assert.match(usernameBase("1","2"),/^[a-z][a-z0-9]{2,}$/);
});

test("taken usernames get a number: jdoe, jdoe2, jdoe3",()=>{
 const it=usernameCandidates("John","Doe");
 assert.deepEqual([it.next().value,it.next().value,it.next().value],["jdoe","jdoe2","jdoe3"]);
 const skip=usernameCandidates("John","Doe","jdoe");
 assert.equal(skip.next().value,"jdoe2");
});

test("password: 8 letters and digits, mixed, never the same twice",()=>{
 const seen=new Set();
 for(let i=0;i<3000;i++){
  const p=generatePassword();
  assert.equal(p.length,8);assert.match(p,/^[A-Za-z0-9]{8}$/);
  assert.match(p,/[a-z]/);assert.match(p,/[A-Z]/);assert.match(p,/[0-9]/);
  assert.doesNotMatch(p,/[0O1lI]/);
  seen.add(p);
 }
 assert.equal(seen.size,3000);
});

test("username maps to a private per-school address and back",()=>{
 const e=staffLoginEmail("RW-SCH-123456","jdoe2");
 assert.equal(e,"jdoe2.rw-sch-123456@students.school-example.test");
 assert.match(e,SCHOOL_ISSUED);
 assert.equal(usernameFromEmail("RW-SCH-123456",e),"jdoe2");
 assert.equal(usernameFromEmail("RW-SCH-999999",e),"");
 assert.equal(usernameFromEmail("RW-SCH-123456","head@gmail.com"),"");
});

test("names split from a display name when needed",()=>{
 assert.deepEqual(nameParts({first_name:"Ann",last_name:"Uwase"}),{first:"Ann",last:"Uwase"});
 assert.deepEqual(nameParts({display_name:"Jean Paul Habimana"}),{first:"Jean",last:"Paul Habimana"});
});

test("login actions are gated and wired into People & Access",()=>{
 const api=readFileSync(new URL("../app/api/school/[code]/admin/route.js",import.meta.url),"utf8");
 for(const a of ["member.createLogin","member.newPassword","member.newUsername","member.setAccess"])
  assert.match(api,new RegExp('action==="'+a.replace(".","\\.")+'"'));
 assert.match(api,/member\.createLogin"\)\{\n\s*requireSchoolPermission\(actor,"people\.invite"\)/);
 assert.match(api,/must_change_password:true/);
 assert.match(api,/ban_duration:"876000h"/);
 const ui=readFileSync(new URL("../app/s/[code]/admin/SchoolAdmin.jsx",import.meta.url),"utf8");
 for(const t of ["Generate login","New password","New username","Turn off access","Turn on access"])assert.ok(ui.includes(t),t);
});
