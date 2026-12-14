import test from "node:test";
import assert from "node:assert/strict";
process.env.SUPABASE_SECRET_KEY="test-secret";
process.env.PLATFORM_OWNER_USER_ID="99999999-9999-4999-8999-999999999999";
const {createViewAsPass,schoolUser}=await import("../lib/view-as.mjs");

// A principal (school_admin with academics.manage) opens a teacher's workspace, view only.
const SCHOOL="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const P={id:"11111111-1111-4111-8111-111111111111"},T={id:"22222222-2222-4222-8222-222222222222"},
 O={id:"33333333-3333-4333-8333-333333333333"},X={id:"44444444-4444-4444-8444-444444444444"};
const rows={
 platform_schools:[{id:SCHOOL,school_code:"RW-SCH-000006",status:"active"}],
 school_memberships:[{school_id:SCHOOL,auth_user_id:P.id,role:"school_admin",active:true},{school_id:SCHOOL,auth_user_id:T.id,role:"teacher",active:true},
  {school_id:SCHOOL,auth_user_id:O.id,role:"school_owner",active:true},{school_id:SCHOOL,auth_user_id:X.id,role:"school_admin",active:true}],
 school_admin_permissions:[{school_id:SCHOOL,auth_user_id:P.id,permissions:["academics.manage"]},{school_id:SCHOOL,auth_user_id:X.id,permissions:["people.read"]}]
};
function q(list){const f=[...list];const api={select:()=>api,eq:(k,v)=>{const r=f.filter(x=>x[k]===v);f.length=0;f.push(...r);return api;},
 in:(k,v)=>{const r=f.filter(x=>v.includes(x[k]));f.length=0;f.push(...r);return api;},
 maybeSingle:async()=>({data:f[0]||null,error:null}),then:(res)=>res({data:f,error:null})};return api;}
const db={from:t=>q(rows[t]||[]),auth:{admin:{getUserById:async id=>({data:{user:{id}},error:null})}}};
const auth=u=>({auth:{getUser:async()=>({data:{user:u},error:null})}});
const req=(url,method,pass)=>new Request("https://h"+url,{method,headers:{"x-view-as":pass}});
const pass=(by,who)=>createViewAsPass({ownerId:by.id,userId:who.id,schoolCode:"RW-SCH-000006",role:"teacher",name:"T",kind:"school"}).pass;
const U="/api/school/RW-SCH-000006/classroom";

test("principal sees the teacher's workspace",async()=>{
 const r=await schoolUser(req(U,"GET",pass(P,T)),auth(P),db,"t");assert.equal(r.data.user.id,T.id);
});
test("owner can view a teacher too",async()=>{
 const r=await schoolUser(req(U,"GET",pass(O,T)),auth(O),db,"t");assert.equal(r.data.user.id,T.id);
});
test("view only: changes refused",async()=>{
 await assert.rejects(schoolUser(req(U,"POST",pass(P,T)),auth(P),db,"t"),/View only/);
});
test("teacher e-signature and logins stay private",async()=>{
 await assert.rejects(schoolUser(req("/api/school/RW-SCH-000006/signature","GET",pass(P,T)),auth(P),db,"t"),/stay private/);
});
test("admin without class rights cannot view",async()=>{
 await assert.rejects(schoolUser(req(U,"GET",pass(X,T)),auth(X),db,"t"),/owner or a principal/);
});
test("cannot view the owner or another administrator",async()=>{
 await assert.rejects(schoolUser(req(U,"GET",pass(P,O)),auth(P),db,"t"),/this school's teachers/);
});
test("someone else cannot reuse the principal's pass",async()=>{
 await assert.rejects(schoolUser(req(U,"GET",pass(P,T)),auth(T),db,"t"),/another account/);
});
test("pass only works in its own school",async()=>{
 await assert.rejects(schoolUser(req("/api/school/RW-SCH-000001/x","GET",pass(P,T)),auth(P),db,"t"),/different school/);
});
