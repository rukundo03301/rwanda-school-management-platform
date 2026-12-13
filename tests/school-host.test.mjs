import test from "node:test";
import assert from "node:assert/strict";
import {schoolSubdomain,validSubdomain,suggestSubdomain} from "../lib/school-host.mjs";
test("school subdomain is read from the host",()=>{
  assert.equal(schoolSubdomain("stfrancis.sfkgsn.com"),"stfrancis");
  assert.equal(schoolSubdomain("STFRANCIS.sfkgsn.com:443"),"stfrancis");
  assert.equal(schoolSubdomain("umurage.sfkgsn.com"),null);
  assert.equal(schoolSubdomain("test.sfkgsn.com"),null);
  assert.equal(schoolSubdomain("sfkgsn.com"),null);
  assert.equal(schoolSubdomain("a.b.sfkgsn.com"),null);
  assert.equal(schoolSubdomain("evil.com"),null);
});
test("reserved and malformed addresses are refused",()=>{
  for(const s of ["www","mail","ab","-abc","abc-","Abc","a_b"])assert.equal(validSubdomain(s),false,s);
  assert.equal(validSubdomain("remezo"),true);
});
test("address suggestion from school name",()=>{
  assert.equal(suggestSubdomain("St Francis Good Shepherd B TSS"),"stfrancis");
  assert.equal(suggestSubdomain("Remezo Primary School"),"remezo");
});
