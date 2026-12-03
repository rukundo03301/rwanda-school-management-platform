import test from "node:test";
import assert from "node:assert/strict";
process.env.SUPABASE_SECRET_KEY="test-secret";
process.env.PLATFORM_OWNER_USER_ID="11111111-1111-4111-8111-111111111111";
const {createViewAsPass,schoolUser}=await import("../lib/view-as.mjs");
const OWNER={id:"11111111-1111-4111-8111-111111111111",email:"o@x.test"};
const TARGET={id:"22222222-2222-4222-8222-222222222222",email:"t@x.test"};
const auth=(user)=>({auth:{getUser:async()=>({data:{user},error:null})}});
const db={auth:{admin:{getUserById:async(id)=>({data:{user:id===TARGET.id?TARGET:null},error:null})}}};
const req=(url,method,pass)=>new Request("https://h"+url,{method,headers:pass?{"x-view-as":pass}:{}});
const pass=()=>createViewAsPass({ownerId:OWNER.id,userId:TARGET.id,schoolCode:"RW-SCH-000006",role:"teacher",name:"T"}).pass;

test("no header: identity unchanged",async()=>{
  const r=await schoolUser(req("/api/school/RW-SCH-000006/x","GET"),auth(OWNER),db,"t");
  assert.equal(r.data.user.id,OWNER.id);
});
test("owner with valid pass reads as target",async()=>{
  const r=await schoolUser(req("/api/school/RW-SCH-000006/x","GET",pass()),auth(OWNER),db,"t");
  assert.equal(r.data.user.id,TARGET.id);
});
test("writes are refused while viewing",async()=>{
  await assert.rejects(schoolUser(req("/api/school/RW-SCH-000006/x","POST",pass()),auth(OWNER),db,"t"),/View only/);
});
test("non-owner cannot use a pass",async()=>{
  await assert.rejects(schoolUser(req("/api/school/RW-SCH-000006/x","GET",pass()),auth(TARGET),db,"t"),/Only the platform owner/);
});
test("pass is bound to its school",async()=>{
  await assert.rejects(schoolUser(req("/api/school/RW-SCH-000001/x","GET",pass()),auth(OWNER),db,"t"),/different school/);
});
test("tampered pass is rejected",async()=>{
  const p=pass();const bad=p.slice(0,-3)+(p.endsWith("A")?"BBB":"AAA");
  await assert.rejects(schoolUser(req("/api/school/RW-SCH-000006/x","GET",bad),auth(OWNER),db,"t"),/invalid/);
});
