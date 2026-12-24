import qrcode from "qrcode-generator";

// The student's QR code. It holds a web link with a random code and nothing about the child:
// the scan page of the school turns it into a student, for signed-in school staff only.
export const studentQrLink=(origin,schoolCode,token)=>origin+"/s/"+schoolCode+"/scan?c="+token;

// A staff card holds the same kind of link, with ?p= so the two kinds of card are never mixed up.
export const staffQrLink=(origin,schoolCode,token)=>origin+"/s/"+schoolCode+"/scan?p="+token;
const STAFF_LINK=/\/s\/(RW-SCH-\d{6,16})\/scan\?p=([0-9A-Fa-f]{20})(?:[&#].*)?$/;
export function readStaffQr(text,schoolCode){
 const t=String(text??"").trim(),link=STAFF_LINK.exec(t);
 if(link)return schoolCode&&link[1]!==schoolCode?{error:"This card is from another school."}:{token:link[2].toUpperCase()};
 if(/\/scan\?c=/.test(t))return {error:"This is a student card. Choose Class attendance, Meals or School fees."};
 return {error:"This is not a staff card of this school."};
}

// Reads what a camera saw (or what someone typed). Returns {token} , {studentCode} or {error}.
export function readStudentQr(text,schoolCode){
 const t=String(text??"").trim();
 const link=/\/s\/(RW-SCH-\d{6,16})\/scan\?c=([0-9A-Fa-f]{20})(?:[&#].*)?$/.exec(t);
 if(link)return schoolCode&&link[1]!==schoolCode?{error:"This card is from another school."}:{token:link[2].toUpperCase()};
 if(/^[0-9A-Fa-f]{20}$/.test(t))return {token:t.toUpperCase()};
 const id=/^(?:STU-?)?(\d{1,12})$/i.exec(t);
 if(STAFF_LINK.test(t))return {error:"This is a staff card. Choose Staff arrivals."};
 if(id)return {studentCode:"STU-"+id[1].padStart(8,"0")};
 return {error:"This is not a student card of this school."};
}

export function qrMatrix(text){
 const q=qrcode(0,"M");q.addData(text,"Byte");q.make();
 const n=q.getModuleCount();
 return {n,dark:(r,c)=>q.isDark(r,c)};
}
// One SVG path for the whole code, with the white border that cameras need.
export function qrShape(text,border=3){
 const {n,dark}=qrMatrix(text);let d="";
 for(let r=0;r<n;r++)for(let c=0;c<n;){
  if(!dark(r,c)){c++;continue;}
  let w=1;while(c+w<n&&dark(r,c+w))w++;
  d+="M"+(c+border)+" "+(r+border)+"h"+w+"v1h-"+w+"z";c+=w;
 }
 return {size:n+border*2,d};
}
export function qrSvg(text,label="Student QR code"){
 const {size,d}=qrShape(text);
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+size+" "+size+'" shape-rendering="crispEdges" role="img" aria-label="'+label+'"><rect width="'+size+'" height="'+size+'" fill="#fff"/><path d="'+d+'" fill="#000"/></svg>';
}

// Dates and times as people in Rwanda read them.
export const kigaliTime=v=>v?new Date(v).toLocaleTimeString("en-GB",{timeZone:"Africa/Kigali",hour:"2-digit",minute:"2-digit"}):"";
export const kigaliDate=v=>new Date(v).toLocaleDateString("en-CA",{timeZone:"Africa/Kigali"});
// The time shown for one attendance day: the scan, or when the teacher marked it by hand that same day.
export function attendanceTime(row){
 if(!row||!["present","late"].includes(row.status))return null;
 if(row.scanned_at)return row.scanned_at;
 return row.recorded_at&&kigaliDate(row.recorded_at)===row.attendance_on?row.recorded_at:null;
}
// What the person scanning sees about school fees.
export function feeState({feesFree,balance,hasBills}){
 if(feesFree)return {state:"free",label:"Studies free"};
 if(balance&&balance.total>0)return {state:"owes",label:"Owes school fees"};
 return hasBills?{state:"paid",label:"All fees paid"}:{state:"none",label:"No bill yet"};
}
export function mealNow(date=new Date()){
 const h=Number(date.toLocaleString("en-GB",{timeZone:"Africa/Kigali",hour:"2-digit",hour12:false}).slice(0,2));
 return h<10?"breakfast":h<16?"lunch":"dinner";
}
// The weeks of one month, Monday first, for the attendance calendar. month: "2026-12".
export function monthWeeks(month){
 const [y,m]=month.split("-").map(Number),days=new Date(Date.UTC(y,m,0)).getUTCDate(),lead=(new Date(Date.UTC(y,m-1,1)).getUTCDay()+6)%7;
 const cells=[...Array(lead).fill(null),...Array.from({length:days},(_,i)=>month+"-"+String(i+1).padStart(2,"0"))];
 while(cells.length%7)cells.push(null);
 return Array.from({length:cells.length/7},(_,i)=>cells.slice(i*7,i*7+7));
}
export function moveMonth(month,by){const [y,m]=month.split("-").map(Number);return new Date(Date.UTC(y,m-1+by,1)).toISOString().slice(0,7);}
