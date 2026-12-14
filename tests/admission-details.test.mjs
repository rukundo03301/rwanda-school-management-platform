import test from "node:test";
import assert from "node:assert/strict";
import {cleanDetails,cleanPhone,cleanEmail,docInput,docBytesOk,contactsFromParents,yearDates} from "../lib/admission-details.mjs";

test("phones: Rwandan forms become 07..., abroad keeps +, junk refused",()=>{
 assert.equal(cleanPhone("078 123 4567"),"0781234567");
 assert.equal(cleanPhone("+250 788 123 456"),"0788123456");
 assert.equal(cleanPhone("250722000111"),"0722000111");
 assert.equal(cleanPhone("+1 (617) 555-0100"),"+16175550100");
 assert.equal(cleanPhone(""),"");
 assert.throws(()=>cleanPhone("12345"));
});
test("emails are optional but must be valid",()=>{
 assert.equal(cleanEmail(" Parent@Mail.COM "),"parent@mail.com");
 assert.equal(cleanEmail(""),"");
 assert.throws(()=>cleanEmail("not-an-email"));
});
test("transfer student keeps previous school; new student drops it",()=>{
 const d=cleanDetails({coming:"transfer",previous:{school:" GS Kacyiru ",location:"Gasabo",level:"S3",section:"Tourism",yearLeft:"2026"},
  applyingFor:{level:"S4",section:"Tourism"},parents:[{name:"Jean Uwimana",relationship:"father",phone:"0788123456",email:""},{name:"",phone:"",email:""}],notes:"Brought S3 report"});
 assert.equal(d.previous.school,"GS Kacyiru");assert.equal(d.previous.section,"Tourism");
 assert.equal(d.parents.length,1);assert.equal(d.applyingFor.level,"S4");
 const n=cleanDetails({coming:"new",previous:{school:"X"},parents:[{name:"A B",phone:"0788000000"}]});
 assert.equal(n.previous,null);
});
test("rules: previous school name, parent with phone, parent name",()=>{
 assert.throws(()=>cleanDetails({coming:"transfer",previous:{},parents:[{name:"A",phone:"0788000000"}]}),/school the child is coming from/);
 assert.throws(()=>cleanDetails({parents:[]}),/at least one parent/);
 assert.throws(()=>cleanDetails({parents:[{name:"",phone:"0788000000"}]}),/name of each parent/);
 assert.doesNotThrow(()=>cleanDetails({parents:[]},{requireParent:false}));
 assert.equal(cleanDetails({parents:[{name:"A",relationship:"hacker",phone:"0788000000"}]}).parents[0].relationship,"guardian");
});
test("documents: only PDF and photos, type must match, real bytes checked",()=>{
 assert.deepEqual(docInput({fileName:"report.pdf",mimeType:"application/pdf",size:1000,kind:"report"}),{name:"report.pdf",ext:"pdf",mime:"application/pdf",size:1000,kind:"report",label:""});
 assert.equal(docInput({fileName:"a.JPG",mimeType:"image/jpeg",size:5,kind:"weird"}).kind,"other");
 assert.throws(()=>docInput({fileName:"a.exe",mimeType:"application/x",size:5}));
 assert.throws(()=>docInput({fileName:"a.pdf",mimeType:"image/png",size:5}));
 assert.throws(()=>docInput({fileName:"a.pdf",mimeType:"application/pdf",size:11*1024*1024}));
 assert.equal(docBytesOk("pdf",Buffer.from("%PDF-1.4")),true);
 assert.equal(docBytesOk("pdf",Buffer.from("<html>")),false);
 assert.equal(docBytesOk("jpg",Buffer.from([0xff,0xd8,0xff,0xe0])),true);
});
test("admitted child gets parent contacts with Rwandan numbers only",()=>{
 const c=contactsFromParents([{name:"Jean",relationship:"father",phone:"0788123456"},{name:"Ann",relationship:"mother",phone:"+16175550100"},{name:"Dup",relationship:"mother",phone:"0788123456"}]);
 assert.deepEqual(c,[{phone:"0788123456",label:"Father · Jean"}]);
});
test("academic year names give school dates",()=>{
 assert.deepEqual(yearDates("2027-2028"),{startsOn:"2027-09-01",endsOn:"2028-07-31"});
 assert.deepEqual(yearDates("2027/28"),{startsOn:"2027-09-01",endsOn:"2028-07-31"});
 assert.deepEqual(yearDates("2027"),{startsOn:"2027-01-01",endsOn:"2027-12-31"});
 assert.equal(yearDates("Next year"),null);
});
test("additional information: any name with its answer, empty rows skipped",()=>{
 const d=cleanDetails({parents:[{name:"A",phone:"0788000000"}],extra:[{label:" Religion ",value:"Catholic"},{label:"",value:""},{label:"Medical condition",value:"Asthma"}]});
 assert.deepEqual(d.extra,[{label:"Religion",value:"Catholic"},{label:"Medical condition",value:"Asthma"}]);
 assert.throws(()=>cleanDetails({parents:[{name:"A",phone:"0788000000"}],extra:[{label:"",value:"x"}]}),/Give each additional information a name/);
 assert.throws(()=>cleanDetails({parents:[{name:"A",phone:"0788000000"}],extra:[{label:"Religion",value:""}]}),/answer for Religion/);
 assert.throws(()=>cleanDetails({parents:[{name:"A",phone:"0788000000"}],extra:Array.from({length:13},(_,i)=>({label:"L"+i,value:"v"}))}),/up to 12/);
});
test("documents can carry their own name, e.g. a bank statement",()=>{
 assert.equal(docInput({fileName:"scan.pdf",mimeType:"application/pdf",size:10,kind:"statement",label:"  Bank   statement "}).label,"Bank statement");
 assert.equal(docInput({fileName:"scan.pdf",mimeType:"application/pdf",size:10,kind:"statement"}).kind,"statement");
 assert.throws(()=>docInput({fileName:"scan.pdf",mimeType:"application/pdf",size:10,label:"x".repeat(61)}));
});
test("the student photo is a picture, never a PDF",()=>{
 assert.equal(docInput({fileName:"student-photo.jpg",mimeType:"image/jpeg",size:10,kind:"photo"}).kind,"photo");
 assert.throws(()=>docInput({fileName:"photo.pdf",mimeType:"application/pdf",size:10,kind:"photo"}),/must be a picture/);
});
