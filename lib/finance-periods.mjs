// Report periods for the Money pages: academic year, term, fiscal year, quarter, month or chosen dates.
// Pure date-text maths ("YYYY-MM-DD"), no time zones, so a date never moves by a day.

export const PERIOD_KINDS=[
 ["year","Academic year"],["term","Term"],["fy","Fiscal year (1 Jan to 31 Dec)"],
 ["quarter","Quarter"],["month","Month"],["custom","Choose dates"]];

const pad=n=>String(n).padStart(2,"0");
const lastDay=(y,m)=>new Date(Date.UTC(y,m,0)).getUTCDate();
const MONTHS=["January","February","March","April","May","June","July","August","September","October","November","December"];
const dmy=s=>{const [y,m,d]=String(s||"").split("-");return y&&m&&d?d+"/"+m+"/"+y:"";};
export const isDay=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v));

// p = {kind, yearId, termKey ("yearId#n"), fy (2026), quarter (1-4), month ("2026-11"), from, to}
// periods = {years:[{id,name,starts_on,ends_on}], terms:[{academic_year_id,term_number,begins_on,ends_on}]}
export function periodRange(p,periods={years:[],terms:[]}){
 const k=p?.kind;
 if(k==="year"){const y=periods.years.find(x=>x.id===p.yearId);if(!y)return null;
  return {from:y.starts_on,to:y.ends_on,label:"Academic year "+y.name};}
 if(k==="term"){const t=periods.terms.find(x=>x.academic_year_id+"#"+x.term_number===p.termKey);if(!t)return null;
  const y=periods.years.find(x=>x.id===t.academic_year_id);
  return {from:t.begins_on,to:t.ends_on,label:"Term "+t.term_number+(y?" "+y.name:"")};}
 if(k==="fy"){const y=Number(p.fy);if(!(y>=2000&&y<=2100))return null;
  return {from:y+"-01-01",to:y+"-12-31",label:"Fiscal year "+y};}
 if(k==="quarter"){const y=Number(p.fy),q=Number(p.quarter);if(!(y>=2000&&y<=2100)||!(q>=1&&q<=4))return null;
  const m1=(q-1)*3+1,m3=m1+2;
  return {from:y+"-"+pad(m1)+"-01",to:y+"-"+pad(m3)+"-"+pad(lastDay(y,m3)),label:"Q"+q+" "+y+" ("+MONTHS[m1-1].slice(0,3)+" to "+MONTHS[m3-1].slice(0,3)+")"};}
 if(k==="month"){const m=/^(\d{4})-(\d{2})$/.exec(p.month||"");if(!m)return null;const y=+m[1],mo=+m[2];if(mo<1||mo>12)return null;
  return {from:m[1]+"-"+m[2]+"-01",to:m[1]+"-"+m[2]+"-"+pad(lastDay(y,mo)),label:MONTHS[mo-1]+" "+y};}
 if(k==="custom"){if(!isDay(p.from)||!isDay(p.to)||p.from>p.to)return null;
  return {from:p.from,to:p.to,label:dmy(p.from)+" to "+dmy(p.to)};}
 return null;
}
