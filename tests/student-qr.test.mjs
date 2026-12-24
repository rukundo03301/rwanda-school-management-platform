import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import jsqr from "jsqr";
import {readStaffQr,staffQrLink,readStudentQr,studentQrLink,qrMatrix,qrShape,attendanceTime,kigaliTime,feeState,mealNow,monthWeeks,moveMonth} from "../lib/student-qr.mjs";
import {cardsHtml} from "../lib/id-card.mjs";
import {pageAllowed,portalNav,FRAMED_PAGES,PAGE_TITLE} from "../lib/portal-nav.mjs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const jsQR=jsqr.default||jsqr;
const T="0123456789ABCDEF0123",S="RW-SCH-000006";

test("a camera reads the code back to the same student link",()=>{
 const link=studentQrLink("https://umurage.sfkgsn.com",S,T),{n,dark}=qrMatrix(link),k=5,b=4,w=(n+2*b)*k,px=new Uint8ClampedArray(w*w*4).fill(255);
 for(let y=0;y<w;y++)for(let x=0;x<w;x++){const r=Math.floor(y/k)-b,c=Math.floor(x/k)-b;if(r>=0&&c>=0&&r<n&&c<n&&dark(r,c)){const i=(y*w+x)*4;px[i]=px[i+1]=px[i+2]=0;}}
 const seen=jsQR(px,w,w);assert.equal(seen.data,link);assert.deepEqual(readStudentQr(seen.data,S),{token:T});
 const {size,d}=qrShape(link);assert.equal(size,n+6);assert.ok(d.startsWith("M3 3h7v1"));
});
test("only student cards of this school are accepted",()=>{
 assert.deepEqual(readStudentQr("https://stfrancis.sfkgsn.com/s/"+S+"/scan?c="+T.toLowerCase(),S),{token:T});
 assert.match(readStudentQr(studentQrLink("https://x.y","RW-SCH-000009",T),S).error,/another school/);
 for(const bad of ["","https://example.com","hello",T+"00","STU-","<script>"])assert.ok(readStudentQr(bad,S).error,bad);
 assert.deepEqual(readStudentQr(" stu-728 ",S),{studentCode:"STU-00000728"});
 assert.deepEqual(readStudentQr("STU-00000728",S),{studentCode:"STU-00000728"});
});
test("the parent sees the time of the scan, in Rwanda time",()=>{
 const row={status:"present",attendance_on:"2026-12-24",scanned_at:"2026-12-24T05:42:10Z",recorded_at:"2026-12-24T09:00:00Z"};
 assert.equal(kigaliTime(attendanceTime(row)),"07:42");
 assert.equal(kigaliTime(attendanceTime({...row,scanned_at:null})),"11:00");
 assert.equal(attendanceTime({...row,scanned_at:null,recorded_at:"2026-12-25T09:00:00Z"}),null,"marked on a later day: no time");
 assert.equal(attendanceTime({...row,status:"absent"}),null);
});
test("fees, meals and the calendar",()=>{
 assert.equal(feeState({feesFree:true,balance:{total:5}}).state,"free");
 assert.equal(feeState({balance:{total:5},hasBills:true}).state,"owes");
 assert.equal(feeState({hasBills:true}).state,"paid");assert.equal(feeState({hasBills:false}).state,"none");
 assert.deepEqual(["05:00","11:00","17:30","22:30"].map(h=>mealNow(new Date("2026-12-24T"+h+":00Z"))),["breakfast","lunch","dinner","breakfast"]);
 const w=monthWeeks("2026-12");assert.equal(w[0].indexOf("2026-12-01"),1);assert.equal(w.flat().filter(Boolean).length,31);assert.ok(w.every(x=>x.length===7));
 assert.equal(moveMonth("2026-12",1),"2027-01");assert.equal(moveMonth("2026-01",-1),"2025-12");
});
test("the ID card carries the QR code and escapes names",()=>{
 const s={name:"<b>Ana</b> Uwase",code:"STU-00000001",qr:T,placement:{level:"L3",className:"L3 A",year:"2026-2027"}};
 const h=cardsHtml({school:{name:"X"},code:S,origin:"https://umurage.sfkgsn.com",students:[s,{...s,name:"Ben",qr:null}]});
 assert.equal((h.match(/class="qr"/g)||[]).length,1);assert.equal((h.match(/class="pair"/g)||[]).length,2);
 assert.ok(!h.includes("<b>Ana</b> Uwase"));assert.match(h,/Print 2 cards/);assert.match(h,/<\/script><\/body>/);
});
test("teachers, staff, principals and the owner have the scan page; parents and students do not",()=>{
 assert.ok(FRAMED_PAGES.includes("scan")&&PAGE_TITLE.scan);
 for(const r of ["school_owner","school_admin","teacher","staff"]){assert.equal(pageAllowed([r],"scan"),true);assert.ok(portalNav(r,S,"").some(n=>n.href.endsWith("/scan")),r);}
 for(const r of ["parent","student"])assert.equal(pageAllowed([r],"scan"),false);
});
test("the server decides who scans, keeps amounts private and hides fees during attendance",()=>{
 const api=read("app/api/school/[code]/scan/route.js"),sql=read("database/school_student_qr_v1.sql");
 assert.match(api,/rpc\("school_scan_level"/);assert.match(api,/if\(ctx\.amounts\)fees\.owed/);
 const cls=api.slice(api.indexOf('if(action==="class")'),api.indexOf("const [owe,bill]"));assert.ok(!/fee_|studentBalances|feeState/.test(cls));
 assert.match(sql,/reports\.conduct/);assert.match(sql,/after insert on public\.school_students/);
 assert.ok(!/grant [^;]*to (anon|authenticated|public)/i.test(sql));
 for(const t of ["school_student_qr","school_meal_scans"])assert.ok(sql.split("platform_tenant_scope_manifest")[1].includes(t)||sql.includes("'"+t+"'"));
 assert.match(read("next.config.mjs"),/camera=\(self\), microphone=\(\)/);
});
test("staff cards and student cards are never mixed up",()=>{
 const l=staffQrLink("https://umurage.sfkgsn.com",S,T);
 assert.deepEqual(readStaffQr(l,S),{token:T});assert.match(readStaffQr(l,"RW-SCH-000009").error,/another school/);
 assert.match(readStudentQr(l,S).error,/staff card/);assert.match(readStaffQr(studentQrLink("https://x.y",S,T),S).error,/student card/);
 for(const bad of ["",T,"STU-00000728","hello"])assert.ok(readStaffQr(bad,S).error,bad);
 const h=cardsHtml({school:{name:"X"},code:S,origin:"https://umurage.sfkgsn.com",staff:true,students:[{name:"<i>Ana</i> U",position:"Teacher",qr:T}]});
 assert.match(h,/STAFF IDENTITY CARD/);assert.match(h,/Staff QR code/);assert.ok(!h.includes("<i>Ana")&&!h.includes("Student login"));
});
test("only the owner and principals scan staff, checked by the server and again by the database",()=>{
 const api=read("app/api/school/[code]/scan/route.js"),sql=read("database/school_staff_qr_v1.sql");
 assert.equal((api.match(/needManager\(ctx\);/g)||[]).length,2);assert.match(api,/rpc\("school_scan_staff"/);
 assert.match(sql,/role in \('school_owner','school_admin'\)\)\s+then raise exception/);
 assert.ok(!/grant [^;]*to (anon|authenticated|public)/i.test(sql));assert.match(sql,/platform_tenant_scope_manifest/);
});
