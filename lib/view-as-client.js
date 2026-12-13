// Browser side of the platform owner's view-only "View as" mode. The pass lives only
// in this browser tab (sessionStorage), so other tabs keep the owner's own view.
const KEY=(code)=>"va:"+code;
export function readViewAs(code){
 if(typeof window==="undefined")return null;
 try{
  const v=JSON.parse(sessionStorage.getItem(KEY(code))||"null");
  if(!v?.pass)return null;
  if(v.exp&&Date.parse(v.exp)<Date.now()){sessionStorage.removeItem(KEY(code));return null;}
  return v;
 }catch{return null;}
}
export function saveViewAs(code,v){
 try{
  for(const k of Object.keys(sessionStorage))if(k.startsWith("pf3:"))sessionStorage.removeItem(k);
  sessionStorage.setItem(KEY(code),JSON.stringify(v));
 }catch{}
}
export function endViewAs(code){
 try{sessionStorage.removeItem(KEY(code));for(const k of Object.keys(sessionStorage))if(k.startsWith("pf3:"))sessionStorage.removeItem(k);}catch{}
}
// Adds the pass to this school's API requests. Installed once per tab, before any page loads data.
export function installViewAs(code){
 if(typeof window==="undefined"||window.__viewAsInstalled)return;
 window.__viewAsInstalled=true;
 const base=window.fetch.bind(window);
 window.fetch=(input,init={})=>{
  const v=readViewAs(code);
  const url=typeof input==="string"?input:input instanceof URL?input.pathname:input?.url||"";
  let path=url;try{path=new URL(url,window.location.origin).pathname;}catch{}
  if(!v||!(path==="/api/school/"+code||path.startsWith("/api/school/"+code+"/")))return base(input,init);
  const headers=new Headers(init.headers||(input instanceof Request?input.headers:undefined));
  headers.set("x-view-as",v.pass);
  return base(input,{...init,headers});
 };
}
