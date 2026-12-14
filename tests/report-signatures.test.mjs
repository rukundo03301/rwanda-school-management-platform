import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {cleanSignature} from "../lib/signatures.mjs";
import {cleanContent,missingForSubmit} from "../lib/report-templates.mjs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
// Smallest valid PNG header followed by padding, base64 encoded.
const png="data:image/png;base64,"+Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),Buffer.alloc(120,1)]).toString("base64");

test("a signature must be a real PNG with a printed name",()=>{
 assert.equal(cleanSignature({image:png,name:"Eric Mugisha",title:"Class teacher"}).value.name,"Eric Mugisha");
 assert.match(cleanSignature({image:"data:image/jpeg;base64,AAAA",name:"Eric"}).error,/Draw or type/);
 assert.match(cleanSignature({image:"data:image/png;base64,"+Buffer.alloc(200,7).toString("base64"),name:"Eric"}).error,/could not be read/);
 assert.match(cleanSignature({image:png,name:" "}).error,/name/);
 assert.match(cleanSignature({image:png+"A".repeat(170000),name:"Eric"}).error,/too large/);
 assert.equal(cleanSignature({image:png,name:"Eric",method:"type"}).value.method,"type");
});

test("TVET competence follows the marks unless the teacher chooses it",()=>{
 const c=cleanContent("tvet",{modules:[{name:"Bar operations",formative:38,summative:37,competence:"",hours:90},{name:"English",competence:"competent"},{name:"ICT",code:"CCMICT",fa:10,ia:"",ca:""}]});
 assert.equal(c.modules[0].total,75);
 assert.equal(c.modules[0].competence,"competent");
 assert.equal(c.modules[0].competenceAuto,true);
 assert.equal(c.modules[1].total,null);
 assert.equal(c.modules[1].competenceAuto,false);
 assert.deepEqual(missingForSubmit("tvet",c),["ICT marks (FA, IA and CA)"]);
 // Specific modules need 70%, general and complementary 50%.
 const d=cleanContent("tvet",{modules:[{name:"Cooking",fa:20,ia:20,ca:25},{name:"English",code:"CCMEN",fa:20,ia:20,ca:15},{name:"Maths",code:"GENAT",fa:20,ia:20,ca:15,competence:"not_yet_competent"}]});
 assert.deepEqual(d.modules.map(m=>m.competence),["not_yet_competent","competent","not_yet_competent"]);
 // An automatic decision is worked out again when the marks change.
 const e=cleanContent("tvet",{modules:[{...d.modules[0],ca:35}]});
 assert.equal(e.modules[0].competence,"competent");
 assert.throws(()=>cleanContent("tvet",{modules:[{name:"X",formative:60}]}),/formative/);
});

test("submitting and approving sign the report; edits and returns remove stale signatures",()=>{
 const api=read("app/api/school/[code]/term-reports/route.js");
 assert.match(api,/Add your e-signature before submitting/);
 assert.match(api,/sign\(db,school,result\.id,"teacher",user\)/);
 assert.match(api,/Add your e-signature before approving/);
 assert.match(api,/sign\(db,school,reportId,"headteacher",user\)/);
 assert.match(api,/clearSignature\(db,school,reportId,"headteacher"\)/);
 const lib=read("lib/signatures.mjs");
 assert.match(lib,/school_report_teacher_ok/);
 assert.match(lib,/p_permission:"reports\.approve"/);
 assert.match(lib,/upsert:false/);
 assert.match(lib,/createBucket\(BUCKET,\{public:false/);
});

test("staff manage only their own signature and reports print the signed snapshot",()=>{
 const route=read("app/api/school/[code]/signature/route.js");
 assert.match(route,/eq\("auth_user_id",ctx\.user\.id\)/);
 assert.match(route,/getStaffSignature\(db,school\.id,user\.id\)/);
 assert.match(route,/E-signatures are for school staff/);
 for(const f of ["app/ui/SecondaryReportTemplate.jsx","app/ui/TvetReportTemplate.jsx"]){
  const t=read(f);
  assert.match(t,/sig=\{report\?\.teacher_signature\}/);
  assert.match(t,/sig=\{report\?\.headteacher_signature\}/);
 }
 const pub=read("app/api/school/[code]/published-reports/route.js");
 assert.match(pub,/withSignatures\(db,/);
 assert.match(pub,/studentPhotoUrls\(db,school\.id/);
});

test("parents and students sign only published reports they are allowed to see",()=>{
 const pub=read("app/api/school/[code]/published-reports/route.js");
 assert.match(pub,/body\.action==="sign"/);
 assert.match(pub,/Only the student or a verified parent can sign this report/);
 assert.match(pub,/eq\("status","published"\)\.in\("student_id",studentIds\)/);
 assert.match(pub,/Only the student can sign as student/);
 const lib=read("lib/signatures.mjs");
 assert.match(lib,/This report is already signed/);
 assert.match(lib,/parent_signature:view\(signatures\?\.parent\)/);
 for(const f of ["app/ui/SecondaryReportTemplate.jsx","app/ui/TvetReportTemplate.jsx"]){
  const t=read(f);
  assert.match(t,/sig=\{report\?\.parent_signature\}/);
 }
 assert.match(read("app/s/[code]/report-card/PublishedReportCard.jsx"),/Sign this report/);
});
