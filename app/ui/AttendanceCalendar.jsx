"use client";
import {useState} from "react";
import {monthWeeks,moveMonth,kigaliDate,kigaliTime} from "../../lib/student-qr.mjs";
import "./attendance-calendar.css";
// A month of attendance for one child: the colour of the day and the time the child was recorded.
// days: [{on:"2026-12-24",status,at,scanned}]
const LABEL={present:"Present",late:"Late",absent:"Absent",excused:"Excused"};
export default function AttendanceCalendar({days}){
 const today=kigaliDate(new Date()),latest=days.length?days.reduce((a,d)=>d.on>a?d.on:a,""):today;
 const [month,setMonth]=useState(()=>latest.slice(0,7)),[pick,setPick]=useState(null);
 const by=new Map(days.map(d=>[d.on,d])),inMonth=days.filter(d=>d.on.startsWith(month));
 const title=new Date(month+"-01T00:00:00Z").toLocaleDateString("en-GB",{timeZone:"UTC",month:"long",year:"numeric"});
 const sel=pick&&pick.startsWith(month)?pick:null,one=sel?by.get(sel):null;
 const long=d=>new Date(d+"T00:00:00Z").toLocaleDateString("en-GB",{timeZone:"UTC",weekday:"long",day:"numeric",month:"long",year:"numeric"});
 return <div className="ac">
  <div className="ac-head"><button type="button" aria-label="Previous month" onClick={()=>setMonth(moveMonth(month,-1))}>‹</button>
   <b aria-live="polite">{title}</b><button type="button" aria-label="Next month" disabled={month>=today.slice(0,7)} onClick={()=>setMonth(moveMonth(month,1))}>›</button></div>
  <table className="ac-grid"><thead><tr>{["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map(d=><th key={d} scope="col">{d}</th>)}</tr></thead>
   <tbody>{monthWeeks(month).map((w,i)=><tr key={i}>{w.map((d,j)=>{if(!d)return <td key={j}/>;const r=by.get(d);
    return <td key={j}><button type="button" className={"ac-day "+(r?.status||"none")+(d===today?" today":"")+(d===sel?" sel":"")} onClick={()=>setPick(d)}
     aria-label={long(d)+": "+(r?LABEL[r.status]+(r.at?" at "+kigaliTime(r.at):""):"nothing recorded")}>
     <i>{Number(d.slice(8))}</i>{r&&<><span>{LABEL[r.status]}</span>{r.at&&<em>{kigaliTime(r.at)}</em>}</>}</button></td>;})}</tr>)}</tbody></table>
  <p className="ac-note" role="status">{sel?<><b>{long(sel)}:</b> {one?<>{LABEL[one.status]}{one.at?(one.scanned?", card scanned at ":", marked at ")+kigaliTime(one.at):""}.</>:"nothing recorded."}</>
   :inMonth.length?"Press a day to see it. Times are Rwanda time.":"Nothing recorded this month."}</p>
 </div>;
}
