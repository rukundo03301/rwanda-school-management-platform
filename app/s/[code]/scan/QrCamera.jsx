"use client";
import {useEffect,useRef,useState} from "react";
// The phone camera, looking for QR codes until it is closed. Android Chrome reads them itself;
// iPhones and other browsers use the jsQR reader. onRead is called once per card (again after 4 seconds,
// or at once when the person changes what they are scanning for: purpose).
export default function QrCamera({onRead,onClose,purpose}){
 const video=useRef(null),cb=useRef(onRead),why=useRef(purpose),[err,setErr]=useState(""),[ready,setReady]=useState(false);
 useEffect(()=>{cb.current=onRead;why.current=purpose;},[onRead,purpose]);
 useEffect(()=>{
  let alive=true,stream=null,timer=null;const last={text:"",why:"",at:0};
  const canvas=document.createElement("canvas"),g=canvas.getContext("2d",{willReadFrequently:true});
  (async()=>{
   try{
    if(!navigator.mediaDevices?.getUserMedia)throw Object.assign(Error(),{name:"NoCamera"});
    stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:"environment"},width:{ideal:1280},height:{ideal:720}}});
    if(!alive){stream.getTracks().forEach(t=>t.stop());return;}
    const v=video.current;v.srcObject=stream;await v.play();
    let native=null;
    try{if("BarcodeDetector" in window&&(await window.BarcodeDetector.getSupportedFormats()).includes("qr_code"))native=new window.BarcodeDetector({formats:["qr_code"]});}catch{}
    const jsQR=native?null:(await import("jsqr")).default;
    if(!alive)return;setReady(true);
    const look=async()=>{
     if(!alive)return;
     try{
      if(v.readyState>=2&&v.videoWidth){
       let text="";
       if(native)text=(await native.detect(v))[0]?.rawValue||"";
       else{
        const k=Math.min(1,720/Math.max(v.videoWidth,v.videoHeight)),w=Math.round(v.videoWidth*k),h=Math.round(v.videoHeight*k);
        canvas.width=w;canvas.height=h;g.drawImage(v,0,0,w,h);
        text=jsQR(g.getImageData(0,0,w,h).data,w,h,{inversionAttempts:"dontInvert"})?.data||"";
       }
       const now=Date.now();
       if(alive&&text&&(text!==last.text||why.current!==last.why||now-last.at>4000)){last.text=text;last.why=why.current;last.at=now;cb.current(text);}
       else if(text)last.at=Math.max(last.at,now-3000);
      }
     }catch{}
     if(alive)timer=setTimeout(look,140);
    };
    look();
   }catch(e){
    if(!alive)return;
    setErr(e?.name==="NotAllowedError"?"The camera is blocked. Allow the camera for this website in your phone's browser settings, then press Open the camera again."
     :e?.name==="NotFoundError"||e?.name==="NoCamera"?"No camera was found on this device. Type the Student ID below instead.":"The camera could not start. Close other apps that use it and try again.");
   }
  })();
  return()=>{alive=false;clearTimeout(timer);stream?.getTracks().forEach(t=>t.stop());};
 },[]);
 return <div className="sc-cam">
  {err?<p role="alert" className="notice error">{err}</p>:<div className="sc-view"><video ref={video} playsInline muted/><i aria-hidden="true"/><span>{ready?"Point at the QR code on the card":"Starting the camera…"}</span></div>}
  <button type="button" className="button secondary" onClick={onClose}>Close the camera</button></div>;
}
