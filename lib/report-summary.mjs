import {NURSERY_AREAS,NURSERY_DESCRIPTORS,COMPETENCE,DELIBERATION} from "./report-templates.mjs";
// Plain summary of a term report (any level), for emails to parents. Safe in the browser too.
const num=v=>v==null||v===""?"":String(Math.round(Number(v)*100)/100);
const label=(list,k)=>(list.find(([x])=>x===k)||[])[1]||"";

// Rows of the marks table for any report level: [subject, marks, result].
export function reportRows(template,c={}){
 if(template==="nursery")return NURSERY_AREAS.map(([k,name])=>[name,label(NURSERY_DESCRIPTORS,c.areas?.[k]?.descriptor)||"—",c.areas?.[k]?.summary||""]);
 if(template==="primary"||template==="secondary")return (c.subjects||[]).map(s=>[s.name,s.total==null?"—":num(s.total)+" / 100",s.grade||""]);
 if(template==="tvet")return (c.modules||[]).map(m=>[(m.code?m.code+" ":"")+m.name,m.total==null?"—":num(m.total)+" / "+num(m.outOf??m.max),label(COMPETENCE,m.competence)]);
 if(template==="university")return (c.courses||[]).map(k=>[(k.code?k.code+" ":"")+k.name,k.mark==null?"—":num(k.mark)+" / 100",k.grade||""]);
 return [];
}

// Short summary lines: average, position, conduct, attendance, decision.
export function reportSummary(template,c={}){
 const out=[];
 if(c.average!=null)out.push(["Average",num(c.average)+"%"+(c.overallGrade?" ("+c.overallGrade+")":"")]);
 if(c.gpa!=null)out.push(["GPA",num(c.gpa)]);
 if(c.classPosition)out.push(["Position in class",c.classPosition]);
 if(c.conductMarks!=null)out.push(["Conduct",num(c.conductMarks)+" marks"+(c.conduct?" · "+c.conduct:"")]);
 else if(c.conduct)out.push(["Conduct",c.conduct]);
 const a=c.attendance||{};if(a.present!=null&&a.total!=null)out.push(["Attendance",a.present+" of "+a.total+" days"]);
 if(c.deliberation)out.push(["Decision",label(DELIBERATION,c.deliberation)]);
 return out;
}


// Plain-text body for the school's own email app (mailto), when email is not switched on.
export function reportMailText({school,student,className,term,yearName,template,content,teacherComment,headComment,url}){
 const rows=reportRows(template,content),sum=reportSummary(template,content);
 return "Hello,\n\n"+school+" has published the Term "+term+(yearName?" ("+yearName+")":"")+" report card of "+student+(className?", "+className:"")+".\n\n"+
  rows.map(r=>"- "+r[0]+": "+r[1]+(r[2]?" ("+r[2]+")":"")).join("\n")+(rows.length?"\n\n":"")+
  sum.map(([k,v])=>k+": "+v).join("\n")+(sum.length?"\n":"")+
  (teacherComment?"\nClass teacher: "+teacherComment:"")+(headComment?"\nHeadteacher: "+headComment:"")+
  "\n\nSee and download the full report card (parent login): "+url+"\n\n"+school;
}
