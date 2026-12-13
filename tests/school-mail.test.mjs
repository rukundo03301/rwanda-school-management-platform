import test from "node:test";
import assert from "node:assert/strict";
import {sendMail,loginEmail,validEmail,mailReady} from "../lib/school-mail.mjs";

test("the welcome email greets the person and has the link, username, password and steps",()=>{
 const m=loginEmail({school:"St Francis",who:"Joseph",username:"jmugisha",password:"Ab12cd34",url:"https://umurage.sfkgsn.com/s/RW-SCH-000006/login",kind:"teacher"});
 assert.match(m.subject,/Welcome to St Francis/);
 for(const t of ["Hello Joseph","as a teacher","jmugisha","Ab12cd34","https://umurage.sfkgsn.com/s/RW-SCH-000006/login","First steps"])assert.ok(m.text.includes(t),t);
 assert.ok(m.html.includes('href="https://umurage.sfkgsn.com/s/RW-SCH-000006/login"'));
});
test("names cannot inject HTML into the email",()=>{
 const m=loginEmail({school:"S",who:"<script>x</script>",username:"u",password:"p",url:"https://x",kind:"parent"});
 assert.ok(!m.html.includes("<script>"));assert.ok(m.html.includes("&lt;script&gt;"));
});
test("bad email addresses are refused",()=>{
 assert.equal(validEmail(" Joseph@Example.com "),"joseph@example.com");
 for(const v of ["","joseph","a@b","a b@c.com","x@y.com\nBcc: z@w.com"])assert.throws(()=>validEmail(v));
});
test("with no transport set, email is clearly off",async()=>{
 assert.equal(mailReady({}),false);
 await assert.rejects(sendMail({to:"a@b.co",fromName:"S",subject:"s",html:"h",text:"t"},{}),/not switched on/);
});
test("the relay gets the authenticated sender and the token",async()=>{
 let seen;const f=async(url,o)=>{seen={url,o};return {ok:true,status:200};};
 await sendMail({to:"a@b.co",fromName:"St \"Francis\"\n",subject:"s",html:"h",text:"t"},{MAIL_RELAY_URL:"https://relay.example/send",MAIL_RELAY_TOKEN:"tok"},f);
 const body=JSON.parse(seen.o.body);
 assert.equal(seen.o.headers.Authorization,"Bearer tok");assert.equal(body.from.email,"noreply@mail.sfkgsn.com");assert.equal(body.from.name,"St Francis");
});
test("Brevo errors are reported, not hidden",async()=>{
 await assert.rejects(sendMail({to:"a@b.co",fromName:"S",subject:"s",html:"h",text:"t"},{BREVO_API_KEY:"k"},async()=>({ok:false,status:401})),/could not be sent \(401\)/);
});
