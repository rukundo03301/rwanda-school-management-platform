"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {browserSupabase} from "../../lib/client.js";
import "./signature.css";

const W=640,H=200,INK="#1b3a8f";

// Lets a staff member draw (finger, pen or mouse) or type their signature and save it for this school.
// Reports they submit or approve are then signed with it automatically.
// With onSubmit (parents and students signing one report) nothing is stored as a reusable signature.
export default function SignaturePad({code,onClose,onSaved,onSubmit,heading,help,defaultName}){
 const once=typeof onSubmit==="function";
 const canvas=useRef(null),drawing=useRef(false),last=useRef(null),drawn=useRef(false);
 const [mode,setMode]=useState("draw"),[name,setName]=useState(""),[title,setTitle]=useState(""),[typed,setTyped]=useState("");
 const [current,setCurrent]=useState(null),[busy,setBusy]=useState(false),[msg,setMsg]=useState(""),[fontReady,setFontReady]=useState(false);
 const call=useCallback(async(method,body)=>{
  const c=browserSupabase();const {data:{session}}=await c.auth.getSession();
  if(!session)throw Error("Please sign in again.");
  const r=await fetch("/api/school/"+code+"/signature",{method,cache:"no-store",
   headers:{Authorization:"Bearer "+session.access_token,...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
  const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||"Request failed");return d;
 },[code]);
 useEffect(()=>{if(once){setName(defaultName||"");setTyped(defaultName||"");return;}call("GET").then(d=>{setCurrent(d.signature);setName(d.signature?.name||d.suggestedName||"");
  setTitle(d.signature?.title||d.suggestedTitle||"");setTyped(d.signature?.name||d.suggestedName||"");}).catch(e=>setMsg(e.message));},[call,once,defaultName]);
 useEffect(()=>{try{const f=new FontFace("UmurageSignature","url(/fonts/signature-great-vibes.woff2)");
  f.load().then(x=>{document.fonts.add(x);setFontReady(true);}).catch(()=>setFontReady(true));}catch{setFontReady(true);}},[]);
 const ctx=()=>{const c=canvas.current;const x=c.getContext("2d");x.lineCap="round";x.lineJoin="round";x.strokeStyle=INK;x.fillStyle=INK;return x;};
 const clear=()=>{const x=ctx();x.clearRect(0,0,W,H);drawn.current=false;};
 const renderTyped=useCallback(()=>{
  if(mode!=="type"||!canvas.current)return;const x=ctx();x.clearRect(0,0,W,H);
  const t=typed.trim();drawn.current=!!t;if(!t)return;
  let size=86;x.font=size+"px UmurageSignature, cursive";
  while(x.measureText(t).width>W-40&&size>30){size-=4;x.font=size+"px UmurageSignature, cursive";}
  x.textBaseline="middle";x.textAlign="center";x.fillText(t,W/2,H/2+6);
 },[mode,typed]);
 // Typed mode redraws when the text or font changes. Draw mode only clears when the person switches
 // to it, never when the saved name or the font finishes loading (that used to wipe a drawing on slow phones).
 useEffect(()=>{if(mode==="type")renderTyped();},[mode,typed,fontReady,renderTyped]);
 useEffect(()=>{if(mode==="draw"&&canvas.current)clear();},[mode]);
 const pos=e=>{const r=canvas.current.getBoundingClientRect();return [(e.clientX-r.left)*W/r.width,(e.clientY-r.top)*H/r.height];};
 const down=e=>{if(mode!=="draw")return;e.preventDefault();canvas.current.setPointerCapture?.(e.pointerId);drawing.current=true;last.current=pos(e);};
 const move=e=>{if(!drawing.current)return;e.preventDefault();const p=pos(e),x=ctx();
  const w=e.pressure&&e.pointerType==="pen"?1.5+e.pressure*3:2.8;x.lineWidth=w;
  x.beginPath();x.moveTo(...last.current);x.lineTo(...p);x.stroke();last.current=p;drawn.current=true;};
 const up=()=>{drawing.current=false;};
 // Crop to the ink and add a little margin so the saved image stays small and sits well on reports.
 const exportPng=()=>{
  const c=canvas.current,x=c.getContext("2d"),d=x.getImageData(0,0,W,H).data;let a=W,b=H,cMax=0,dMax=0;
  for(let y=0;y<H;y++)for(let i=0;i<W;i++)if(d[(y*W+i)*4+3]>10){if(i<a)a=i;if(i>cMax)cMax=i;if(y<b)b=y;if(y>dMax)dMax=y;}
  if(cMax<=a||dMax<=b)return null;
  const pad=10,sx=Math.max(0,a-pad),sy=Math.max(0,b-pad),sw=Math.min(W,cMax+pad)-sx,sh=Math.min(H,dMax+pad)-sy;
  const out=document.createElement("canvas");out.width=sw;out.height=sh;out.getContext("2d").drawImage(c,sx,sy,sw,sh,0,0,sw,sh);
  return out.toDataURL("image/png");
 };
 const save=async()=>{
  setMsg("");if(!drawn.current){setMsg(mode==="draw"?"Sign in the box first.":"Type your name first.");return;}
  const image=exportPng();if(!image){setMsg("Sign in the box first.");return;}
  setBusy(true);try{if(once){await onSubmit({image,name,method:mode});setMsg("Signed. Thank you.");onSaved&&onSaved();return;}
   await call("POST",{image,name,title,method:mode});setCurrent({image,name,title});onSaved&&onSaved();setMsg("Saved. Reports you submit or approve will carry this signature.");}
  catch(e){setMsg(e.message);}finally{setBusy(false);}
 };
 return <div className="sig-modal" role="dialog" aria-modal="true" aria-label={heading||"My e-signature"}>
  <div className="sig-card">
   <header><h2>{heading||"My e-signature"}</h2><button type="button" className="button small secondary" onClick={onClose}>Close</button></header>
   <p className="sig-help">{help||"Your signature is printed on every term report you submit (as class teacher) or approve (as headteacher). Each report keeps the signature it was signed with."}</p>
   {current&&<div className="sig-current"><span>Saved signature</span><img src={current.image} alt={"Saved signature of "+current.name}/><small>{current.name}{current.title?" · "+current.title:""}</small></div>}
   <div className="sig-tabs" role="tablist">
    <button type="button" role="tab" aria-selected={mode==="draw"} className={mode==="draw"?"on":""} onClick={()=>setMode("draw")}>Draw</button>
    <button type="button" role="tab" aria-selected={mode==="type"} className={mode==="type"?"on":""} onClick={()=>setMode("type")}>Type</button>
   </div>
   {mode==="type"&&<label className="sig-field">Signature text<input className="input" maxLength={60} value={typed} onChange={e=>setTyped(e.target.value)} placeholder="For example E. Mugisha"/></label>}
   <div className="sig-box">
    <canvas ref={canvas} width={W} height={H} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} onPointerCancel={up}
     style={{touchAction:"none",cursor:mode==="draw"?"crosshair":"default"}} aria-label={mode==="draw"?"Draw your signature here":"Typed signature preview"}/>
    <div className="sig-baseline" aria-hidden="true"><span>✕</span></div>
   </div>
   {mode==="draw"&&<button type="button" className="button small secondary" onClick={clear}>Clear and sign again</button>}
   <div className="sig-row">
    <label className="sig-field">Name printed under the signature<input className="input" maxLength={120} value={name} onChange={e=>setName(e.target.value)}/></label>
    {!once&&<label className="sig-field">Title<input className="input" maxLength={80} value={title} onChange={e=>setTitle(e.target.value)} placeholder="Class teacher"/></label>}
   </div>
   {msg&&<p className="sig-msg" role="status">{msg}</p>}
   <div className="sig-actions"><button type="button" className="button" disabled={busy} onClick={save}>{busy?"Saving…":once?"Sign the report":"Save my signature"}</button></div>
  </div>
 </div>;
}

// A signature as printed on a report: the saved image, name, title and when it was applied.
export function SignatureLine({sig,role,emptyText}){
 const when=sig?.signed_at?new Date(sig.signed_at).toLocaleString("en-RW",{timeZone:"Africa/Kigali",year:"numeric",month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"}):"";
 return <div className={"sig-line"+(sig?(sig.preview?" preview":" signed"):"")}>
  {sig?<>{sig.preview?<span className="sig-ok sig-prev">Preview</span>:<span className="sig-ok">✓ Signed</span>}<img src={sig.image} alt={"Signature of "+sig.name}/></>:<span className="sig-wait">{emptyText||"Not signed yet"}</span>}
  <div className="sig-rule"><strong>{sig?.name||role}</strong><small>{sig?(sig.preview?[sig.title||role,sig.preview===true?"applied when signed":sig.preview].join(" · "):[sig.title||role,when].filter(Boolean).join(" · ")):"Date: ________________"}</small></div>
 </div>;
}
