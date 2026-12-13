// School-issued logins for staff, teachers and administrators. The owner clicks Generate and gets a
// username (first initial + last name: "jdoe", "jdoe2" if taken) and an 8-character password to hand
// out. Like Student IDs, the username maps to a private, non-deliverable address unique per school.
import {randomInt} from "node:crypto";
import {studentLoginEmail,STUDENT_LOGIN_DOMAIN} from "./school-roles.mjs";

// No look-alike characters (0/O, 1/l/I).
const LOWER="abcdefghijkmnpqrstuvwxyz",UPPER="ABCDEFGHJKLMNPQRSTUVWXYZ",DIGITS="23456789";
const ALL=LOWER+UPPER+DIGITS;

/** 8 letters and digits, always at least one lowercase, one uppercase and one digit. */
export function generatePassword(){
 for(;;){
  let pw="";
  for(let i=0;i<8;i++)pw+=ALL[randomInt(ALL.length)];
  if(/[a-z]/.test(pw)&&/[A-Z]/.test(pw)&&/[0-9]/.test(pw))return pw;
 }
}

/** First initial + last name, lowercase, accents removed, letters and digits only. */
export function usernameBase(first,last){
 const raw=(String(first||"").trim().slice(0,1)+String(last||"").trim()).normalize("NFD").replace(/[̀-ͯ]/g,"").toLowerCase();
 let base=raw.replace(/[^a-z0-9]/g,"").slice(0,30);
 if(!/^[a-z]/.test(base))base="u"+base;
 if(base.length<3)base=(base+"user").slice(0,30);
 return base;
}

/** jdoe, jdoe2, jdoe3 ... (skipping one the person already has). */
export function* usernameCandidates(first,last,skip=""){
 const base=usernameBase(first,last);
 for(let n=1;n<=200;n++){const u=n===1?base:base+n;if(u!==skip)yield u;}
}

export const staffLoginEmail=(code,username)=>studentLoginEmail(code,username);

/** The username behind a school-issued address of this school, or "" for anything else. */
export function usernameFromEmail(code,email){
 const e=String(email||"").toLowerCase(),tail="."+String(code||"").toLowerCase()+"@"+STUDENT_LOGIN_DOMAIN;
 return e.endsWith(tail)?e.slice(0,-tail.length):"";
}

// Addresses on reserved test domains can never receive email: the school issued this login.
export const SCHOOL_ISSUED=/@[^@\s]+\.(test|example|invalid|localhost)$/i;

/** Splits a stored display name when first/last names were not saved separately. */
export function nameParts(meta){
 const m=meta||{};
 if(m.first_name||m.last_name)return {first:String(m.first_name||""),last:String(m.last_name||"")};
 const parts=String(m.display_name||"").trim().split(/\s+/);
 return {first:parts[0]||"",last:parts.slice(1).join(" ")||parts[0]||""};
}

export const ALREADY_TAKEN=e=>/already|exists|registered|duplicate/i.test(String(e?.code||"")+" "+String(e?.message||""));
