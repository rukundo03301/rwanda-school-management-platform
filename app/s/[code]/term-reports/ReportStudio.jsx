"use client";
import {useEffect,useMemo,useRef,useState} from "react";
import TermReportView from "../../../ui/TermReportView.jsx";
import {studioColumns,rowFromReport,maxesFromReports,rankRows,bandFor,rowCellProblem,cleanCell,parseTable,templateCsv,importTable,pasteBlock,autoComment,contentFromRow} from "../../../../lib/report-studio.mjs";
import {applyMarkSources} from "../../../../lib/report-mark-sources.mjs";
import {xlsxToRows} from "../../../../lib/xlsx-read.mjs";
import {PASS_LINE} from "../../../../lib/tvet-annual.mjs";
import {maxFor} from "../../../../lib/report-design.mjs";
import {cleanContent,contentProblems,missingForSubmit} from "../../../../lib/report-templates.mjs";
import {commentGroups} from "../../../../lib/report-comments.mjs";
import "./report-studio.css";

const STATUS={draft:"Draft",submitted:"Waiting for review",reviewed:"Waiting for approval",approved:"Approved, not published",published:"Published",returned:"Returned to you"};
const merge=(rows,updates,locked)=>{const next={...rows};for(const [id,up] of Object.entries(updates)){const r=next[id];if(!r||r.locked){if(r)locked.push(r.name);continue;}
 next[id]={...r,marks:{...r.marks,...up.marks},...(up.comment!==undefined?{comment:up.comment}:{})};}return next;};

// Report Studio: the whole class on one marks grid. Teachers type, paste from Excel or upload the
// CSV template, pull marks from homework and assessments, preview and download each report, and
// generate every report at once, signed and sent for review.
export default function ReportStudio({data,cv,classId,term,level,call,reload,setNote,needSignature,blankContent,mySig,onDirty}){
 const subjects=level==="tvet"&&cv.modules?.length?cv.modules:cv.subjects;
 const byId=useMemo(()=>new Map(cv.students.map(s=>[s.id,s])),[cv]);
 const [setup,setSetup]=useState({mode:"all",count:10,picked:[],source:"saved"});
 const [started,setStarted]=useState(false);
 const [ids,setIds]=useState([]);
 const [rows,setRows]=useState({});
 const [maxes,setMaxes]=useState({});
 const [chosen,setChosen]=useState([]);
 const [focus,setFocus]=useState("");
 const [sel,setSel]=useState({r:0,c:0});
 const [paste,setPaste]=useState(null);
 const [problems,setProblems]=useState([]);
 const [rowErrors,setRowErrors]=useState({});
 const [preview,setPreview]=useState(null);
 const [printIds,setPrintIds]=useState([]);
 const [busy,setBusy]=useState("");
 const fileRef=useRef(null);
 const className=cv.name||data.classes.find(c=>c.id===classId)?.name||"Class";
 // The school's report design with this class's template on top: pass lines for the automatic decision and each module's starting Max.
 const design=cv.design||data.design;
 const passLine=cat=>design?.passLines?.[cat]??PASS_LINE[cat]??70;
 const designMaxes=()=>level==="tvet"?Object.fromEntries(subjects.map(s=>[s.code||s.name,s.max||maxFor(design,s.code)])):{};

 // Only the FA, IA and CA this class uses; a column that already has marks always shows.
 const uses=useMemo(()=>["fa","ia","ca"].filter(f=>(design?.uses||["fa","ia","ca"]).includes(f)||Object.values(rows).some(r=>Object.entries(r.marks).some(([k,v])=>k.endsWith("|"+f)&&v!==""&&v!=null))),[design,rows]);
 const columns=useMemo(()=>studioColumns(level,subjects,maxes,uses),[level,subjects,maxes,uses.join()]);
 useEffect(()=>()=>onDirty?.(false),[]);
 const visible=focus?columns.filter(c=>c.subject===focus):columns;
 const list=ids.map(id=>rows[id]).filter(Boolean);
 const rank=useMemo(()=>rankRows(list,columns),[list,columns]);
 const groups=[...new Map(visible.map(c=>[c.subject,c])).values()];

 // Keep report statuses current after saving, without losing marks typed in the grid.
 useEffect(()=>{setRows(rs=>{const next={...rs};for(const id of Object.keys(next)){const s=byId.get(id);if(!s)continue;const fresh=rowFromReport(level,s,s.report);
  next[id]={...next[id],status:fresh.status,locked:fresh.locked,...(fresh.locked?{marks:fresh.marks,comment:fresh.comment}:{})};}return next;});},[byId,level]);
 useEffect(()=>{if(!printIds.length)return;const old=document.title;
  document.title=printIds.length===1?(rows[printIds[0]]?.name||"Report")+" - "+className+" Term "+term:className+" Term "+term+" reports";
  const t=setTimeout(()=>{window.print();document.title=old;setPrintIds([]);},400);return()=>clearTimeout(t);},[printIds]);

 const baseContent=id=>{const s=byId.get(id),r=s?.report,base=blankContent(level,subjects,design);return r?{...base,...r.content}:base;};
 const contentOf=id=>contentFromRow(level,baseContent(id),rows[id],columns,rank[id],passLine);

 const start=async()=>{
  const all=cv.students.map(s=>s.id);
  const pick=setup.mode==="all"?all:setup.mode==="count"?all.slice(0,Math.max(1,Math.min(all.length,Number(setup.count)||1))):all.filter(id=>setup.picked.includes(id));
  if(!pick.length){setNote("Choose at least one student.");return;}
  const built={};for(const id of pick)built[id]=rowFromReport(level,byId.get(id),byId.get(id).report);
  setRows(built);setIds(pick);setChosen(pick.filter(id=>!built[id].locked));
  setMaxes({...designMaxes(),...maxesFromReports(pick.map(id=>byId.get(id).report).filter(Boolean))});
  setStarted(true);setProblems([]);setRowErrors({});
  if(setup.source==="homework")setTimeout(()=>fillFromMarks(pick,built),0);
  if(setup.source==="paste")setPaste({text:""});
 };

 const fillFromMarks=async(target=ids,current=rows)=>{
  setBusy("Pulling marks");let next={...current},nextMax={...maxes},filled=0,done=0;
  try{for(const id of target){const row=next[id];if(!row||row.locked)continue;
   const r=(await call({action:"marks",classId,studentId:id,term})).result;
   const base=contentFromRow(level,baseContent(id),row,studioColumns(level,subjects,nextMax,uses),null,()=>101);
   if(level==="tvet")base.modules=base.modules.map(m=>({...m,competence:baseContent(id).modules?.find(x=>(x.code||x.name)===(m.code||m.name))?.competence||""}));
   const out=applyMarkSources(level,base,r.subjects,r.summary);filled+=out.filled.length;done++;
   const got=rowFromReport(level,byId.get(id),{content:out.content});
   next[id]={...row,marks:{...got.marks,...Object.fromEntries(Object.entries(row.marks).filter(([,v])=>v!==""))}};
   if(level==="tvet")for(const m of out.content.modules||[])if(m.max&&(nextMax[m.code||m.name]==null||Number(nextMax[m.code||m.name])===100))nextMax[m.code||m.name]=m.max;
   setBusy("Pulling marks ("+done+" of "+target.length+")");}
   setRows(next);setMaxes(nextMax);if(filled)onDirty?.(true);
   setNote(filled?"Filled "+filled+" empty cells from graded homework, quizzes and assessment marks. Check them, then save.":"No graded homework, quizzes or assessment marks were found for the empty cells.");}
  catch(e){setNote(e.message);}finally{setBusy("");}
 };

 const applyTable=(matrix,from)=>{
  const head=(matrix[0]||[]).join(" ").toLowerCase();
  const hasHeader=/student id|student name|teacher comment/.test(head)||columns.some(c=>head.includes(c.header.toLowerCase()));
  const editable=list.filter(r=>!r.locked);
  const out=hasHeader?importTable(matrix,columns,list):pasteBlock(matrix,visible,editable,from?.r??0,from?.c??0);
  const locked=[];onDirty?.(true);setRows(merge(rows,out.updates,locked));
  const msgs=[...out.problems,...(locked.length?["Already submitted, not changed: "+locked.join(", ")+"."]:[])];
  setProblems(msgs);const n=Object.values(out.updates).reduce((a,u)=>a+Object.keys(u.marks).length+(u.comment?1:0),0);
  setNote(n?"Added "+n+(n===1?" value":" values")+(msgs.length?". Some rows need attention, see the list above the grid.":"."):"Nothing was added. Check the list above the grid.");
 };
 const onCellPaste=(e,r,c)=>{const text=e.clipboardData.getData("text");if(!/[\t\n]/.test(text.trim()))return;e.preventDefault();applyTable(parseTable(text),{r,c});};
 const setMark=(id,col,v)=>{if(v!==rows[id]?.marks?.[col])onDirty?.(true);setRows(rs=>({...rs,[id]:{...rs[id],marks:{...rs[id].marks,[col]:v}}}));};
 const setComment=(id,v)=>{onDirty?.(true);setRows(rs=>({...rs,[id]:{...rs[id],comment:v}}));};

 const downloadTemplate=()=>{const blob=new Blob([templateCsv(columns,list)],{type:"text/csv;charset=utf-8"});const a=document.createElement("a");
  a.href=URL.createObjectURL(blob);a.download=(className+" Term "+term+" marks.csv").replace(/[^\w .-]+/g,"");a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);};
 const upload=async f=>{if(!f)return;
  if(/\.xls$/i.test(f.name)){setNote("This is an old Excel .xls file. In Excel choose File, Save As, Excel Workbook (.xlsx) or CSV, then upload that file.");return;}
  if(/\.xlsx$/i.test(f.name)){let table;try{table=await xlsxToRows(await f.arrayBuffer());}catch(e){setNote((e?.message||"This Excel file could not be read.")+" You can also copy the cells and paste them into the grid.");return;}applyTable(table);return;}
  applyTable(parseTable(await f.text()));};
 const autoComments=()=>{const next={...rows};let n=0;for(const id of ids){const r=next[id];if(!r||r.locked||String(r.comment||"").trim())continue;const c=autoComment(r,columns,rank[id]);if(c){next[id]={...r,comment:c};n++;}}
  setRows(next);setNote(n?"Wrote "+n+" comments from each student's results. Edit any of them before you generate.":"Every selected student already has a comment, or has no marks yet.");};
 const save=async submit=>{
  const target=chosen.filter(id=>rows[id]&&!rows[id].locked);
  if(!target.length){setNote("Tick at least one student whose report is not yet submitted.");return;}
  if(submit&&!data.me.hasSignature){needSignature();return;}
  const items=target.map(id=>({studentId:id,content:contentOf(id),teacherComment:rows[id].comment||""}));
  const errors={},ready=[],drafts=[];
  for(const it of items){const p=contentProblems(level,it.content,design);if(p.length){errors[it.studentId]=p.slice(0,3).join(" ");continue;}
   if(!submit){drafts.push(it);continue;}
   const miss=missingForSubmit(level,cleanContent(level,it.content,[],design),design);
   if(miss.length||String(it.teacherComment).trim().length<5){errors[it.studentId]=(miss.length?"Missing: "+miss.slice(0,4).join(", "):"Write a comment of at least 5 letters")+". Saved as draft.";drafts.push(it);}
   else ready.push(it);}
  setBusy(submit?"Generating and signing reports":"Saving drafts");
  try{
   const res=[];
   for(let i=0;i<drafts.length;i+=40)res.push(...(await call({action:"saveMany",classId,term,items:drafts.slice(i,i+40)})).result.results);
   for(let i=0;i<ready.length;i+=40)res.push(...(await call({action:"saveMany",classId,term,submit:true,items:ready.slice(i,i+40)})).result.results);
   for(const r of res)if(!r.ok)errors[r.studentId]=r.error;
   setRowErrors(errors);if(!Object.keys(errors).length&&target.length===ids.filter(id=>!rows[id].locked).length)onDirty?.(false);await reload();
   const sent=res.filter(r=>r.ok&&r.status==="submitted").length,kept=res.filter(r=>r.ok&&r.status!=="submitted").length;
   setNote(submit?sent+(sent===1?" report":" reports")+" signed by you and sent to the head of school for review and signature."+(kept?" "+kept+" kept as drafts because marks or comments are missing.":"")+(Object.keys(errors).length?" See the rows marked in red.":"")
    :kept+(kept===1?" draft saved.":" drafts saved.")+(Object.keys(errors).length?" Some rows need fixing, marked in red.":""));
  }catch(e){setNote(e.message);}finally{setBusy("");}
 };

 const view=id=>{const s=byId.get(id),row=rows[id],r=s.report;
  const report=row.locked?{...r,term_number:term}:{...(r||{}),template:level,content:cleanContent(level,contentOf(id),[],design),teacher_comment:row.comment,term_number:term,status:r?.status||"draft",
   teacher_signature:mySig?{...mySig,preview:"applied when you generate"}:null,headteacher_signature:null,parent_signature:null};
  return <TermReportView report={report} student={s.name} studentCode={s.code} className={className} yearName={data.year?.name}
   schoolName={data.school?.name} schoolCode={data.school?.code} logoUrl={data.school?.logoUrl} brandColor={data.school?.primaryColor}
   tagline={data.school?.tagline} photo={s.photo} qr={s.qr} yearTerms={s.yearTerms} district={data.school?.district} email={data.school?.email} phone={data.school?.phone} design={design}/>;};

 if(!started)return <section className="rs-modal-wrap"><div className="rs-modal" role="dialog" aria-label="Start the Report Studio">
  <h2>{className} · Term {term}</h2>
  <p>Fill marks for many students at once, then generate every report in one click.</p>
  <fieldset><legend>Which students?</legend>
   <label><input type="radio" checked={setup.mode==="all"} onChange={()=>setSetup({...setup,mode:"all"})}/> All {cv.students.length} students</label>
   <label><input type="radio" checked={setup.mode==="count"} onChange={()=>setSetup({...setup,mode:"count"})}/> The first <input type="number" min={1} max={cv.students.length} value={setup.count} onChange={e=>setSetup({...setup,mode:"count",count:e.target.value})} style={{width:70}}/> students</label>
   <label><input type="radio" checked={setup.mode==="pick"} onChange={()=>setSetup({...setup,mode:"pick"})}/> Let me pick</label>
   {setup.mode==="pick"&&<div className="rs-pick">{cv.students.map(s=><label key={s.id}><input type="checkbox" checked={setup.picked.includes(s.id)}
    onChange={e=>setSetup({...setup,picked:e.target.checked?[...setup.picked,s.id]:setup.picked.filter(x=>x!==s.id)})}/> {s.name}</label>)}</div>}
  </fieldset>
  <fieldset><legend>Where do the marks come from?</legend>
   <label><input type="radio" checked={setup.source==="saved"} onChange={()=>setSetup({...setup,source:"saved"})}/> I will type them (marks already saved are kept)</label>
   <label><input type="radio" checked={setup.source==="homework"} onChange={()=>setSetup({...setup,source:"homework"})}/> Pull them from homework, quizzes and assessment marks</label>
   <label><input type="radio" checked={setup.source==="paste"} onChange={()=>setSetup({...setup,source:"paste"})}/> Paste or upload them from Excel</label>
  </fieldset>
  <div className="rem-resource-links"><button type="button" className="button" onClick={start}>Open the marks grid</button></div>
 </div></section>;

 const scored=list.map(r=>rank[r.studentId]).filter(Boolean);
 const avg=scored.length?Math.round(scored.reduce((a,s)=>a+s.pct,0)/scored.length*10)/10:null;
 const missing=list.reduce((a,r)=>a+(r.locked?0:visible.filter(c=>r.marks[c.id]===""||r.marks[c.id]==null).length),0);
 const support=scored.filter(s=>bandFor(s.pct)==="Needs support").length;

 return <section className="rs">
  {!printIds.length&&<>
  <div className="rs-top">
   <strong>{className} · Term {term} · {data.year?.name}</strong>
   <span className="rs-grow"/>
   <button type="button" className="button small secondary" onClick={downloadTemplate}>Download Excel template</button>
   <button type="button" className="button small secondary" onClick={()=>fileRef.current?.click()}>Upload filled template</button>
   <input ref={fileRef} type="file" accept=".csv,.txt,.xlsx,.xls" hidden onChange={e=>{upload(e.target.files?.[0]);e.target.value="";}}/>
   <button type="button" className="button small secondary" onClick={()=>setPaste({text:""})}>Paste from Excel</button>
   <button type="button" className="button small secondary" disabled={!!busy} onClick={()=>fillFromMarks()}>Fill from homework and assessments</button>
   <button type="button" className="button small secondary" onClick={()=>setStarted(false)}>Change students</button>
  </div>
  <div className="rs-cards">
   <div><small>Students</small><b>{list.length}</b></div>
   <div><small>Class average</small><b>{avg==null?"—":avg+"%"}</b></div>
   <div className={missing?"rs-warn":""}><small>Empty mark cells</small><b>{missing}</b></div>
   <div className={support?"rs-bad":""}><small>Needs support</small><b>{support}</b></div>
  </div>
  {busy&&<p className="rem-resource-banner" role="status">{busy}…</p>}
  {problems.length>0&&<div className="rem-resource-banner rs-problems" role="alert"><strong>Please check:</strong><ul>{problems.slice(0,12).map(p=><li key={p}>{p}</li>)}</ul>{problems.length>12&&<p>and {problems.length-12} more.</p>}
   <button type="button" className="button small secondary" onClick={()=>setProblems([])}>Hide</button></div>}
  {paste&&<div className="rs-paste"><label>Copy the cells in Excel or Google Sheets (with or without the header row), then paste here.
   <textarea rows={6} value={paste.text} onChange={e=>setPaste({text:e.target.value})} placeholder={"Student ID\tStudent name\t"+(columns[0]?.header||"Marks")+"\n"+(list[0]?.code||"STU-0001")+"\t"+(list[0]?.name||"")+"\t12"}/></label>
   <div className="rem-resource-links"><button type="button" className="button small" onClick={()=>{applyTable(parseTable(paste.text),sel);setPaste(null);}}>Add to the grid</button>
   <button type="button" className="button small secondary" onClick={()=>setPaste(null)}>Cancel</button></div>
   <small>Tip: you can also click a cell in the grid and press Ctrl+V. The block is filled from that cell.</small></div>}
  {groups.length>1||focus?<div className="rs-top"><label>Show<select value={focus} onChange={e=>setFocus(e.target.value)}><option value="">All {level==="tvet"?"modules":"subjects"}</option>
   {[...new Map(columns.map(c=>[c.subject,c])).values()].map(c=><option key={c.subject} value={c.subject}>{c.code?c.code+" ":""}{c.name}</option>)}</select></label>
   <small>Teach one module? Show only it, then paste one column.</small></div>:null}

  <div className="rs-grid-wrap"><table className="rs-grid">
   <thead><tr><th rowSpan={2} className="rs-sticky"><input type="checkbox" aria-label="Select all students" checked={chosen.length===list.filter(r=>!r.locked).length&&chosen.length>0}
     onChange={e=>setChosen(e.target.checked?list.filter(r=>!r.locked).map(r=>r.studentId):[])}/> Student</th>
    <th rowSpan={2}>Total</th><th rowSpan={2}>Position</th><th rowSpan={2}>Band</th>
    {groups.map(g=>{const n=visible.filter(c=>c.subject===g.subject).length;return <th key={g.subject} colSpan={n} className="rs-group" title={g.name}>
     <span>{g.code||g.name}</span>{level==="tvet"&&<label className="rs-max">Weight<input type="number" min={1} max={1000} value={maxes[g.subject]??maxFor(design,g.code)}
      onChange={e=>setMaxes({...maxes,[g.subject]:e.target.value})} aria-label={"Maximum for "+g.name}/></label>}</th>;})}
    <th rowSpan={2} className="rs-comment-h">Teacher comment</th></tr>
    <tr>{visible.map(c=><th key={c.id} className="rs-f">{c.label}<small>/{c.max}</small></th>)}</tr></thead>
   <tbody>{list.map((r,ri)=>{const k=rank[r.studentId];const b=k?bandFor(k.pct):"";return <tr key={r.studentId} className={(r.locked?"rs-locked ":"")+(rowErrors[r.studentId]?"rs-err":"")}>
    <td className="rs-sticky"><input type="checkbox" disabled={r.locked} aria-label={"Select "+r.name} checked={chosen.includes(r.studentId)}
     onChange={e=>setChosen(e.target.checked?[...chosen,r.studentId]:chosen.filter(x=>x!==r.studentId))}/> <span>{r.name}<small>{r.code}{r.status?" · "+STATUS[r.status]:""}</small>
     {rowErrors[r.studentId]&&<em>{rowErrors[r.studentId]}</em>}
     {r.status==="returned"&&byId.get(r.studentId)?.report?.return_reason&&<em>Returned: {byId.get(r.studentId).report.return_reason}</em>}</span>
     <button type="button" className="rs-prev" onClick={()=>setPreview(r.studentId)}>Preview</button></td>
    <td className="rs-num">{k?k.pct+"%":"—"}</td><td className="rs-num">{k?k.position+" / "+k.of:"—"}</td>
    <td>{b&&<span className={"rs-band rs-band-"+b.replace(/\s/g,"").toLowerCase()}>{b}</span>}</td>
    {visible.map((c,ci)=>{const v=r.marks[c.id]??"";const p=rowCellProblem(r,c,columns);return <td key={c.id} className={p?"rs-bad-cell":v===""?"rs-empty":""}>
     <input value={v} disabled={r.locked} inputMode="decimal" title={p||c.header} aria-label={r.name+", "+c.header}
      onFocus={()=>setSel({r:list.filter(x=>!x.locked).indexOf(r),c:ci})} onPaste={e=>onCellPaste(e,list.filter(x=>!x.locked).indexOf(r),ci)}
      onChange={e=>setMark(r.studentId,c.id,e.target.value)} onBlur={e=>setMark(r.studentId,c.id,cleanCell(e.target.value))}/></td>;})}
    <td>{!r.locked&&<select className="rs-pickc" value="" aria-label={"Ready comment for "+r.name} onChange={e=>{if(e.target.value)setComment(r.studentId,e.target.value);}}>
     <option value="">Pick a ready comment</option>{commentGroups(k?k.pct:null).map(([g,l])=><optgroup key={g} label={g}>{l.map(x=><option key={x} value={x}>{x}</option>)}</optgroup>)}</select>}
     <textarea rows={2} value={r.comment||""} disabled={r.locked} maxLength={1500} aria-label={"Comment for "+r.name} onChange={e=>setComment(r.studentId,e.target.value)}/></td>
    </tr>;})}</tbody>
  </table></div>

  <div className="rs-actions">
   <span>{chosen.length} selected</span><span className="rs-grow"/>
   <button type="button" className="button secondary" onClick={autoComments}>Write comments automatically</button>
   <button type="button" className="button secondary" disabled={!!busy} onClick={()=>save(false)}>Save drafts</button>
   <button type="button" className="button secondary" disabled={!chosen.length&&!list.some(r=>r.locked)} onClick={()=>setPrintIds((chosen.length?chosen:list.map(r=>r.studentId)))}>Download PDFs</button>
   <button type="button" className="button" disabled={!!busy} onClick={()=>save(true)}>Generate and send for signatures</button>
  </div>
  <p className="rs-route"><b>Signatures:</b> you sign as class teacher when you generate. The head of school signs when approving (Review, approve and publish tab, where all reports can be signed at once). Parents sign in the parent portal after the report is published.</p>

  {preview&&rows[preview]&&<div className="rs-modal-wrap rs-preview" role="dialog" aria-label={"Preview for "+rows[preview].name} onClick={e=>{if(e.target===e.currentTarget)setPreview(null);}}>
   <div className="rs-modal rs-modal-wide">
    <div className="rs-top"><strong>{rows[preview].name}</strong><span className="rs-grow"/>
     <button type="button" className="button small secondary" disabled={ids.indexOf(preview)<1} onClick={()=>setPreview(ids[ids.indexOf(preview)-1])}>Previous</button>
     <button type="button" className="button small secondary" disabled={ids.indexOf(preview)>=ids.length-1} onClick={()=>setPreview(ids[ids.indexOf(preview)+1])}>Next</button>
     <button type="button" className="button small" onClick={()=>setPrintIds([preview])}>Download PDF</button>
     <button type="button" className="button small secondary" onClick={()=>setPreview(null)}>Close</button></div>
    {view(preview)}
   </div></div>}
  </>}
  {printIds.length>0&&<div className="rs-print">{printIds.filter(id=>rows[id]).map(id=><div key={id} className="rs-page">{view(id)}</div>)}</div>}
 </section>;
}
