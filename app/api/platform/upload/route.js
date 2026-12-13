import sharp from "sharp";
import { authenticate,requirePermission,validateUuid,checked,jsonError,ApiError } from "../../../../lib/platform-server.js";
export const runtime="nodejs";
export async function POST(request) {
  try{
    const {actor,db}=await authenticate(request);
    requirePermission(actor,"tenants.brand");
    const contentLength=Number(request.headers.get("content-length")||0);
    if(contentLength>6*1024*1024)throw new ApiError(413,"Image too large (maximum 5 MB).");
    const form=await request.formData();
    const schoolId=validateUuid(form.get("schoolId"),"school");
    const kind=String(form.get("kind")||"");
    if(!["logo","hero","icon"].includes(kind))throw new ApiError(400,"Choose logo, hero or app icon image.");
    const image=form.get("image");
    if(!(image instanceof File)||!["image/jpeg","image/png","image/webp"].includes(image.type)||image.size>5*1024*1024||image.size===0)
      throw new ApiError(400,"Choose a JPEG, PNG or WebP photo under 5 MB.");
    const school=await checked(db.from("platform_schools")
      .select("id,status").eq("id",schoolId).single());
    if(!["active","onboarding"].includes(school.status))
      throw new ApiError(409,"School uploads are blocked while this tenant is paused or being deleted.");
    // Decode and rewrite to strip file metadata, unusual encodings and embedded scripts.
    // App icon: three square WebP sizes (browser tab, phone home screen, app) at fixed names,
    // so every school page finds them without a database change. Replacing the icon overwrites them.
    if(kind==="icon"){
      let sizes;
      try{
        const raw=Buffer.from(await image.arrayBuffer());
        const meta=await sharp(raw,{limitInputPixels:20000000,animated:false}).metadata();
        if(!["jpeg","png","webp"].includes(meta.format))throw new Error("Unsupported image format");
        const square=(n,bg)=>sharp(raw,{limitInputPixels:20000000}).rotate().resize(n,n,{fit:"contain",background:bg}).webp({quality:92,alphaQuality:100}).toBuffer();
        const clear={r:0,g:0,b:0,alpha:0};
        sizes={"512":await square(512,clear),"180":await square(180,{r:255,g:255,b:255,alpha:1}),"32":await square(32,clear)};
      }catch{throw new ApiError(400,"Unable to process this icon. Try a square PNG.");}
      const urls={};
      for(const [n,buf] of Object.entries(sizes)){
        const path=schoolId+"/app-icon-"+n+".webp";
        const {error}=await db.storage.from("school-branding").upload(path,buf,{contentType:"image/webp",cacheControl:"300",upsert:true});
        if(error)throw new ApiError(500,"Unable to store the app icon.");
        urls[n]=db.storage.from("school-branding").getPublicUrl(path).data.publicUrl+"?v="+Date.now();
      }
      return Response.json({url:urls["512"],icons:urls,kind},{headers:{"Cache-Control":"no-store"}});
    }
    let processed;
    try{
      const raw=Buffer.from(await image.arrayBuffer());
      const processor=sharp(raw,{limitInputPixels:20000000,animated:false});
      const meta=await processor.metadata();
      if(!["jpeg","png","webp"].includes(meta.format))throw new Error("Unsupported image format");
      processed=await processor.rotate().resize({
        width:kind==="logo"?750:2200,
        height:kind==="logo"?750:1350,
        fit:"inside",withoutEnlargement:true
      }).webp({quality:83,effort:4}).toBuffer();
    } catch {throw new ApiError(400,"Unable to process this image. Try a different JPEG, PNG or WebP.");}
    const path=schoolId+"/"+kind+"-"+crypto.randomUUID()+".webp";
    const {error}=await db.storage.from("school-branding").upload(path,processed,{
      contentType:"image/webp",cacheControl:"3600",upsert:false
    });
    if(error)throw new ApiError(500,"Unable to store image in school branding bucket.");
    // A delete could start after our first school lookup. Remove a file that
    // raced with tenant deactivation rather than leaving orphaned Storage bytes.
    let stillActive=false;
    try{
      const latest=await checked(db.from("platform_schools")
       .select("id,status").eq("id",schoolId).maybeSingle());
      stillActive=Boolean(latest&&["active","onboarding"].includes(latest.status));
    }catch{stillActive=false;}
    if(!stillActive){
      const {error:cleanupError}=await db.storage.from("school-branding").remove([path]);
      if(cleanupError)throw new ApiError(503,
       "School upload was stopped during tenant deletion; file cleanup requires review.");
      throw new ApiError(409,"School changed state during upload. The new file was removed.");
    }
    const {data}=db.storage.from("school-branding").getPublicUrl(path);
    return Response.json({url:data.publicUrl,kind},{headers:{"Cache-Control":"no-store"}});
  } catch(err){return jsonError(err);}
}
