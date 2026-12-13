// A tiny dependency-free PDF writer for school documents (statements, payslips).
// A4 pages, Helvetica / Helvetica-Bold (WinAnsi), filled rectangles, lines and one optional JPEG logo.
const A4={w:595.28,h:841.89};
const latin=s=>{const out=[];for(const ch of String(s??"")){const c=ch.codePointAt(0);
 if(c===0x2019||c===0x2018)out.push(0x27);else if(c===0x201c||c===0x201d)out.push(0x22);else if(c===0x2013||c===0x2014)out.push(0x2d);
 else if(c===0x2026){out.push(0x2e,0x2e,0x2e);}else if(c>=32&&c<=255)out.push(c);else if(c===9)out.push(32);else out.push(0x3f);}return out;};
const pdfStr=s=>"("+latin(s).map(c=>c===0x28||c===0x29||c===0x5c?"\\"+String.fromCharCode(c):c<128?String.fromCharCode(c):"\\"+c.toString(8).padStart(3,"0")).join("")+")";
const n=v=>(Math.round(v*100)/100).toString();
const rgb=hex=>{const m=/^#?([0-9a-f]{6})$/i.exec(hex||"");const v=m?parseInt(m[1],16):0;return [(v>>16&255)/255,(v>>8&255)/255,(v&255)/255].map(x=>n(x)).join(" ");};

// Helvetica widths (per 1000) for ASCII 32..126; other characters use 556.
const HW=[278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const HB=[278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
export function textWidth(s,size,bold=false){const t=bold?HB:HW;return latin(s).reduce((a,c)=>a+(c>=32&&c<=126?t[c-32]:556),0)*size/1000;}
// The biggest font size from sizes at which the text fits in max (the last size if none fit).
export function sizeToFit(s,sizes,max,bold=false){for(const z of sizes)if(textWidth(s,z,bold)<=max)return z;return sizes[sizes.length-1];}
export function fit(s,size,max,bold=false){s=String(s??"");if(textWidth(s,size,bold)<=max)return s;while(s.length>1&&textWidth(s+"...",size,bold)>max)s=s.slice(0,-1);return s+"...";}

export class Pdf{
 constructor(){this.pages=[];this.image=null;this.page();}
 get w(){return A4.w;} get h(){return A4.h;}
 page(){this.cur=[];this.pages.push(this.cur);return this;}
 // y is measured from the TOP of the page, like a screen.
 text(x,y,str,{size=10,bold=false,color="#111827",align="left"}={}){
  let px=x;if(align!=="left"){const w=textWidth(str,size,bold);px=align==="right"?x-w:x-w/2;}
  this.cur.push("BT /"+(bold?"F2":"F1")+" "+n(size)+" Tf "+rgb(color)+" rg "+n(px)+" "+n(A4.h-y)+" Td "+pdfStr(str)+" Tj ET");return this;}
 rect(x,y,w,h,{fill="#f3f4f6",stroke=null}={}){
  this.cur.push((fill?rgb(fill)+" rg ":"")+(stroke?rgb(stroke)+" RG 0.6 w ":"")+n(x)+" "+n(A4.h-y-h)+" "+n(w)+" "+n(h)+" re "+(fill&&stroke?"B":fill?"f":"S"));return this;}
 line(x1,y1,x2,y2,{color="#d1d5db",width=0.6}={}){this.cur.push(rgb(color)+" RG "+n(width)+" w "+n(x1)+" "+n(A4.h-y1)+" m "+n(x2)+" "+n(A4.h-y2)+" l S");return this;}
 // JPEG bytes (Buffer/Uint8Array) with its pixel size; drawn on the current page.
 jpeg(bytes,pw,ph,x,y,w,h){this.image={bytes,pw,ph};this.cur.push("q "+n(w)+" 0 0 "+n(h)+" "+n(x)+" "+n(A4.h-y-h)+" cm /Im1 Do Q");return this;}
 bytes(){
  const enc=new TextEncoder(),chunks=[],offs=[];let len=0;
  const push=b=>{const u=typeof b==="string"?enc.encode(b):b;chunks.push(u);len+=u.length;};
  const obj=(id,body)=>{offs[id]=len;push(id+" 0 obj\n");if(Array.isArray(body))body.forEach(push);else push(body);push("\nendobj\n");};
  push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  const np=this.pages.length,img=this.image;
  // 1 catalog, 2 pages, 3 F1, 4 F2, 5 image, then page/content pairs from 6
  const pageIds=this.pages.map((_,i)=>6+i*2);
  obj(1,"<< /Type /Catalog /Pages 2 0 R >>");
  obj(2,"<< /Type /Pages /Count "+np+" /Kids ["+pageIds.map(i=>i+" 0 R").join(" ")+"] >>");
  obj(3,"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  obj(4,"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  if(img)obj(5,["<< /Type /XObject /Subtype /Image /Width "+img.pw+" /Height "+img.ph+" /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+img.bytes.length+" >>\nstream\n",new Uint8Array(img.bytes),"\nendstream"]);
  else obj(5,"<< >>");
  this.pages.forEach((ops,i)=>{
   const content=enc.encode(ops.join("\n"));
   obj(pageIds[i],"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "+n(A4.w)+" "+n(A4.h)+"] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>"+(img?" /XObject << /Im1 5 0 R >>":"")+" >> /Contents "+(pageIds[i]+1)+" 0 R >>");
   obj(pageIds[i]+1,["<< /Length "+content.length+" >>\nstream\n",content,"\nendstream"]);
  });
  const total=6+np*2,xref=len;
  push("xref\n0 "+total+"\n0000000000 65535 f \n");
  for(let i=1;i<total;i++)push(String(offs[i]||0).padStart(10,"0")+" 00000 n \n");
  push("trailer\n<< /Size "+total+" /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n");
  const out=new Uint8Array(len);let o=0;for(const c of chunks){out.set(c,o);o+=c.length;}return out;
 }
}
