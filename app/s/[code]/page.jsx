import {cache} from "react";
import {notFound} from "next/navigation";
import {clients} from "../../../lib/platform-server.js";
import SchoolSiteCarousel from "./SchoolSiteCarousel.jsx";
import SchoolLogin from "./login/SchoolLogin.jsx";
import "./site.css";
import "./site-v3.css";

export const dynamic="force-dynamic";

// Shown whenever a school's public website must stay hidden. It deliberately
// carries no school name, logo, colour or content.
const NEUTRAL={title:"School website",description:"Official school website.",robots:{index:false,follow:false}};
// Only levels a school selected itself are listed. These are level names, not
// invented course lists.
const LEVEL_LABELS={nursery:"Nursery",primary:"Primary",secondary:"Secondary",tvet:"TVET",university:"University"};

// One loader serves both the browser metadata and the page, so the title,
// logo, colour and content always come from the same school row.
const loadSchoolSite=cache(async(code)=>{
  if(typeof code!=="string"||!/^RW-SCH-\d{6,16}$/.test(code))return null;
  const {db}=clients();
  const {data:school,error}=await db.from("platform_schools")
    .select("id,name,status,school_code,district,province").eq("school_code",code).maybeSingle();
  if(error||!school)return null;
  // Published content is not even read unless the school is active.
  if(school.status!=="active")return {school,site:null,available:false};
  const {data:site}=await db.from("platform_school_sites").select(
    "tagline,about_text,announcement,logo_url,hero_url,primary_color,contact_email,contact_phone,is_published,mission_statement,vision_statement,leader_name,leader_title,leader_message,leader_photo_url,advertisements,address_text,programs_intro,admissions_intro,admissions_instructions,admissions_contact,gallery,education_levels"
  ).eq("school_id",school.id).maybeSingle();
  const available=school.status==="active"&&site?.is_published===true;
  // Official social pages the school saved in School Operations. Only shown while the site is published.
 let social=[];
 if(available){
  const {data:links}=await db.from("school_social_links").select("platform,url").eq("school_id",school.id);
  social=(links||[]).filter(l=>typeof l.url==="string"&&l.url.startsWith("https://"));
 }
 // Upcoming whole-school events from the school calendar. Class-only events are never shown publicly.
 let events=[];
 if(available){
  const {data:rows}=await db.from("school_calendar_events").select("id,title,details,starts_at,location")
    .eq("school_id",school.id).eq("status","scheduled").eq("audience","all").is("class_id",null)
    .gte("starts_at",new Date().toISOString()).order("starts_at",{ascending:true}).limit(6);
  events=rows||[];
 }
 return {school,site:available?site:null,available,social,events};
});

export async function generateMetadata({params}){
  const {code}=await params;
  try{
    const found=await loadSchoolSite(code);
    if(!found||!found.available)return NEUTRAL;
    const {school,site}=found;
    const description=site.tagline||("Official website of "+school.name+".");
    return {
      title:school.name+" · Official school website",description,
      robots:{index:true,follow:true},
      ...(site.logo_url?{icons:{icon:site.logo_url}}:{}),
      openGraph:{title:school.name,description,...(site.hero_url?{images:[site.hero_url]}:{})}
    };
  }catch{return NEUTRAL;}
}

export default async function SchoolHome({params,loginMode=false}) {
  const {code}=await params;
  const found=await loadSchoolSite(code);
  if(!found)notFound();
  const {school,site,available}=found;
  if(!available&&loginMode)return <SchoolLogin code={code} name={school.name} logo={null} color="#204a78" unavailable={!["active","onboarding"].includes(school.status)}/>;
 if(!available)return <main className="site-landing">
    <header className="site-header"><div className="site-brand"><span aria-hidden="true" className="site-icon">✦</span><div><strong>School website</strong></div></div></header>
    <section className="site-maintenance"><h1>This school website is not currently available</h1><p>Please contact the school directly for assistance.</p></section>
    <footer className="site-footer">Rwanda Education Platform</footer>
  </main>;
  const color=/^#[0-9a-f]{6}$/i.test(site.primary_color||"")?site.primary_color:"#204a78";
  const contactHref=site.contact_email?"mailto:"+site.contact_email:null;
  const hasMission=Boolean(site.mission_statement?.trim()||site.vision_statement?.trim());
  const hasLeader=Boolean(site.leader_name?.trim()||site.leader_message?.trim());
  const promos=Array.isArray(site.advertisements)?site.advertisements.filter(a=>a?.enabled&&a?.title&&a?.description).slice(0,3):[];
  const levels=(Array.isArray(site.education_levels)?site.education_levels:[]).filter(l=>LEVEL_LABELS[l]);
  const programsIntro=site.programs_intro?.trim()||"";
  const hasPrograms=levels.length>0||Boolean(programsIntro);
  const admissionsIntro=site.admissions_intro?.trim()||"";
  const admissionSteps=(site.admissions_instructions||"").split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const admissionsContact=site.admissions_contact?.trim()||"";
  const admissionsEmail=/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(admissionsContact);
  const hasAdmissions=Boolean(admissionsIntro||admissionSteps.length||admissionsContact);
  // A gallery photograph is shown only when it sits in this school's own media folder.
  const ownMedia="/storage/v1/object/public/school-branding/"+school.id+"/";
  const gallery=(Array.isArray(site.gallery)?site.gallery:[])
    .filter(g=>typeof g?.url==="string"&&g.url.startsWith("https://")&&g.url.includes(ownMedia)).slice(0,12);
  const address=site.address_text?.trim()||"";
  const brand=<div className="site-brand">
    {site.logo_url?<img src={site.logo_url} alt={school.name+" official logo"} width="64" height="64" style={{objectFit:"contain"}}/>:
      <span aria-hidden="true" className="site-icon">✦</span>}
    <div><strong>{school.name}</strong><small>Official school website</small></div>
  </div>;
  // Show only approved media belonging to this tenant. Never substitute unrelated school photos.
  const slides=[...new Set([site.hero_url,...gallery.map(g=>g.url)].filter(Boolean))].slice(0,5).map(url=>({url}));
  const where=[school.district,school.province].filter(Boolean).join(", ");
  return <main id="top" className={"site-landing site-v2 site-v3"+(loginMode?" site-login-page":"")} style={{"--school-color":color,"--slides":slides.length}}>
    <header className="site-header">{brand}
      <input type="checkbox" id="site-menu-toggle" className="site-menu-toggle" aria-label="Show or hide the school website menu"/>
      <label htmlFor="site-menu-toggle" className="site-menu-button"><span aria-hidden="true">☰</span> Menu</label>
      <nav aria-label="School website"><a href="#top">Home</a><a href="#about">About</a>{hasMission&&<a href="#mission">Mission &amp; Vision</a>}{hasLeader&&<a href="#leadership">Leadership</a>}{hasPrograms&&<a href="#programs">Programs</a>}{hasAdmissions&&<a href="#admissions">Admissions</a>}{gallery.length>0&&<a href="#gallery">Gallery</a>}{promos.length>0&&<a href="#opportunities">News &amp; Events</a>}<a href="#contact">Contact</a><a href={loginMode?"#school-sign-in":"/s/"+code+"/login"} className="site-portal-link">{loginMode?"Sign in below":"Log In"}</a></nav></header>
    {site.announcement&&<div className="site-announcement">{site.announcement}</div>}
    <section className={"site-hero v2-hero site-modern-hero"+(loginMode?" with-login":"")} aria-label={"Welcome to "+school.name}>
      <SchoolSiteCarousel slides={slides} schoolName={school.name}/>
      <div className="v2-shade" aria-hidden="true"/>
      <div className="site-hero-grid">
        <div className="site-hero-content v2-hero-content">
          {site.logo_url&&<img className="v2-hero-logo" src={site.logo_url} alt="" width="92" height="92"/>}
          <span className="site-eyebrow v2-eyebrow">Welcome to your school</span>
          <h1>{school.name}</h1>
          <p>{site.tagline||"Explore our school, discover our programs and connect with our learning community."}</p>
          <div className="v2-actions">
            <a className="site-cta v2-cta" href={loginMode?"#about":"/s/"+code+"/login"}>{loginMode?"Discover our school":"Student, Parent & Staff Login"}</a>
            <a className="v2-cta-ghost" href={hasAdmissions?"#admissions":"#contact"}>{hasAdmissions?"Admissions information":"Contact the school"}</a>
          </div>
          <div className="site-hero-chips" aria-label="School website features"><span>School news</span><span>Our programs</span><span>Family portal</span></div>
        </div>
        {loginMode&&<div className="site-login-slot" id="school-sign-in"><SchoolLogin
          code={code} name={school.name} logo={site.logo_url} color={color} unavailable={false} embedded/></div>}
      </div>
    </section>
    <section className="v2-facts" aria-label="Quick facts">
      {levels.length>0&&<div><small>We teach</small><strong>{levels.map(l=>LEVEL_LABELS[l]).join(" · ")}</strong></div>}
      {where&&<div><small>Where we are</small><strong className="v2-cap">{where}</strong></div>}
      <div><small>Families</small><strong><a href={"/s/"+code+"/login"}>Parent &amp; student portal</a></strong></div>
    </section>
    <section className="site-modern-highlights" aria-label="Explore school website">
      <a className="site-highlight" href="#about"><span aria-hidden="true" className="site-highlight-symbol">✦</span><strong>Our school</strong><p>Get to know the institution, its values and its school community.</p><span className="site-highlight-arrow">Explore →</span></a>
      <a className="site-highlight" href={hasPrograms?"#programs":"#contact"}><span aria-hidden="true" className="site-highlight-symbol">▣</span><strong>Learning &amp; programs</strong><p>Discover the school's available programs and learning environment.</p><span className="site-highlight-arrow">Explore →</span></a>
      <a className="site-highlight" href={loginMode?"#school-sign-in":"/s/"+code+"/login"}><span aria-hidden="true" className="site-highlight-symbol">♡</span><strong>Family &amp; staff portal</strong><p>Secure access to authorized school information and learning services.</p><span className="site-highlight-arrow">Sign in →</span></a>
    </section>
    <section id="about" className="site-section"><span className="site-eyebrow">Our school</span><h2>About {school.name}</h2>
      <p>{site.about_text||"The school will publish its official introduction here."}</p></section>
    {hasMission&&<section id="mission" className="site-section site-alt">
      <span className="site-eyebrow">Our purpose</span><h2>Mission &amp; Vision</h2>
      <div className="site-info-grid">
        {site.mission_statement?.trim()&&<article className="site-info-card"><h3>Our Mission</h3><p>{site.mission_statement}</p></article>}
        {site.vision_statement?.trim()&&<article className="site-info-card"><h3>Our Vision</h3><p>{site.vision_statement}</p></article>}
      </div>
    </section>}
    {hasLeader&&<section id="leadership" className="site-section">
      <span className="site-eyebrow">Our school leadership</span><h2>Meet our leadership</h2>
      <div className="site-leadership">
        {site.leader_photo_url&&<img src={site.leader_photo_url} alt={"Portrait of "+(site.leader_name||"school leader")} width="240" height="285"/>}
        <div>
          {site.leader_name?.trim()&&<h3>{site.leader_name}</h3>}
          {site.leader_title?.trim()&&<strong className="site-leader-title">{site.leader_title}</strong>}
          {site.leader_message?.trim()&&<p>{site.leader_message}</p>}
        </div>
      </div>
    </section>}
    {hasPrograms&&<section id="programs" className="site-section site-alt">
      <span className="site-eyebrow">Learning</span><h2>Programs &amp; education levels</h2>
      {programsIntro&&<p>{programsIntro}</p>}
      {levels.length>0&&<ul className="site-level-grid" aria-label={"Education levels offered by "+school.name}>
        {levels.map(l=><li className="site-level-card" key={l}>{LEVEL_LABELS[l]}</li>)}
      </ul>}
    </section>}
    {hasAdmissions&&<section id="admissions" className="site-section">
      <span className="site-eyebrow">Join our school</span><h2>Admissions</h2>
      {admissionsIntro&&<p>{admissionsIntro}</p>}
      {admissionSteps.length>0&&<><h3>How to apply</h3><ol className="site-steps">{admissionSteps.map((s,i)=><li key={i}>{s}</li>)}</ol></>}
      {admissionsContact&&<p className="site-admissions-contact"><strong>Admissions contact:</strong> {admissionsEmail?<a href={"mailto:"+admissionsContact}>{admissionsContact}</a>:admissionsContact}</p>}
    </section>}
    {gallery.length>0&&<section id="gallery" className="site-section site-alt">
      <span className="site-eyebrow">Our school in pictures</span><h2>Photo gallery</h2>
      <div className="site-gallery">
        {gallery.map((g,i)=><figure key={g.url}>
          <img src={g.url} alt={g.caption||(school.name+" photograph "+(i+1))} loading="lazy" width="480" height="360"/>
          {g.caption&&<figcaption>{g.caption}</figcaption>}
        </figure>)}
      </div>
    </section>}
    {promos.length>0&&<section id="opportunities" className="site-section">
      <span className="site-eyebrow">School announcements &amp; opportunities</span><h2>What's happening at {school.name}</h2>
      <div className="site-info-grid site-ads">
        {promos.map((ad,i)=><article className="site-info-card site-promo-card" key={i}>
          {ad.imageUrl&&<img className="site-promo-image" src={ad.imageUrl} alt="" width="560" height="240" loading="lazy"/>}
          <div className="site-promo-body"><h3>{ad.title}</h3><p>{ad.description}</p><a href="#contact">Contact our school for details →</a></div>
        </article>)}
      </div>
    </section>}
    {found.events?.length>0&&<section id="events" className="site-section site-alt">
      <span className="site-eyebrow">School calendar</span><h2>Upcoming events</h2>
      <ul className="site-events">{found.events.map(e=><li key={e.id}><strong>{e.title}</strong> · {new Date(e.starts_at).toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric",timeZone:"Africa/Kigali"})}{e.location?" · "+e.location:""}{e.details&&<><br/><span>{e.details}</span></>}</li>)}</ul>
    </section>}
    <section id="contact" className="site-section"><span className="site-eyebrow">Let's connect</span><h2>Contact {school.name}</h2>
      {site.contact_email&&<p><a href={contactHref}>{site.contact_email}</a></p>}
      {site.contact_phone&&<p>{site.contact_phone}</p>}
      {address&&<p className="site-address">{address}</p>}
      {!site.contact_email&&!site.contact_phone&&!address&&<p>Official school contact details will be provided here.</p>}
    </section>
    <section className="site-modern-motto" aria-label="School motto">
      <span className="site-eyebrow">Our school · Our future</span>
      <h2>{site.tagline||school.name}</h2>
      <a href={loginMode?"#school-sign-in":"/s/"+code+"/login"}>Access your school portal</a>
    </section>
    <footer className="site-footer"><strong>{school.name}</strong> · Official school website{address&&<> · <span className="site-address">{address}</span></>} · {(found.social||[]).map(l=><span key={l.platform}><a href={l.url} target="_blank" rel="noopener noreferrer" style={{color:"white"}}>{({youtube:"YouTube",tiktok:"TikTok",facebook:"Facebook",instagram:"Instagram",x:"X",whatsapp:"WhatsApp"})[l.platform]||l.platform}</a> · </span>)}<a href={"/s/"+code+"/login"} style={{color:"white"}}>School Login</a>
</footer>
    <a href="#top" className="site-back-to-top" aria-label="Back to the top of the page"><span aria-hidden="true">↑</span> Top</a>
  </main>;
}
