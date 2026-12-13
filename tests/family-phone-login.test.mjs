import test from "node:test";
import assert from "node:assert/strict";
import {normalPhone,usernameOf} from "../lib/family-logins.mjs";
import {studentLoginEmail} from "../lib/school-roles.mjs";

test("parent phone numbers are written the Rwandan way",()=>{
 assert.equal(normalPhone("0788123456"),"0788123456");
 assert.equal(normalPhone("+250 788 123 456"),"0788123456");
 assert.equal(normalPhone("250788123456"),"0788123456");
 assert.equal(normalPhone("078-812-3456"),"0788123456");
 assert.equal(normalPhone("0688123456"),"");
 assert.equal(normalPhone("12345"),"");
 assert.equal(normalPhone(""),"");
});

test("a school-issued login turns back into the username the parent types",()=>{
 const code="RW-SCH-000006";
 assert.equal(usernameOf(code,studentLoginEmail(code,"0788123456")),"0788123456");
 assert.equal(usernameOf(code,"parent@gmail.com"),"");
 assert.equal(usernameOf("RW-SCH-000007",studentLoginEmail(code,"0788123456")),"");
});
