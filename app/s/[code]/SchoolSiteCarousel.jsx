"use client";
import {useEffect,useState} from "react";

// Each slide is derived from this tenant's approved media, never another school
// and never stock images presented as the school's campus.
export default function SchoolSiteCarousel({slides=[],schoolName=""}){
 const [current,setCurrent]=useState(0);
 const [paused,setPaused]=useState(false);
 useEffect(()=>{
  if(slides.length<2||paused)return;
  const motion=window.matchMedia("(prefers-reduced-motion: reduce)");
  if(motion.matches)return;
  const timer=setInterval(()=>setCurrent(n=>(n+1)%slides.length),6500);
  return()=>clearInterval(timer);
 },[slides.length,paused]);
 if(!slides.length)return <div className="site-carousel-empty" aria-hidden="true">
  <span className="site-deco-orb one"/><span className="site-deco-orb two"/><span className="site-deco-grid"/><span className="site-deco-ring"/>
 </div>;
 return <div className="site-carousel" aria-label={schoolName+" school photo carousel"}
  onMouseEnter={()=>setPaused(true)} onMouseLeave={()=>setPaused(false)}
  onFocusCapture={()=>setPaused(true)} onBlurCapture={e=>{if(!e.currentTarget.contains(e.relatedTarget))setPaused(false)}}>
  {slides.map((s,i)=><img key={s.url} className={"site-carousel-image"+(i===current?" active":"")}
   src={s.url} alt="" width="1920" height="1080" fetchPriority={i===0?"high":"auto"}
   loading={i===0?"eager":"lazy"} aria-hidden="true"/>)}
  {slides.length>1&&<div className="site-carousel-controls" aria-label="Choose school photograph">
   {slides.map((slide,i)=><button key={slide.url} type="button" className={i===current?"active":""}
    aria-label={"Show school photograph "+(i+1)} aria-pressed={i===current}
    onClick={()=>setCurrent(i)} />)}
  </div>}
 </div>;
}
