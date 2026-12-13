import {createHmac,timingSafeEqual} from "node:crypto";
import {ApiError} from "./platform-server.js";

// Platform-owner "View as": the verified platform owner can open any school member's
// workspace exactly as that person sees it, without their password. The owner stays
// signed in as themself; a short-lived pass signed by the server names the person
// being viewed. Only reading is allowed: every change is refused while viewing.
const HEADER="x-view-as";
export const VIEW_AS_MINUTES=60;

function secret(){
 const s=process.env.SUPABASE_SECRET_KEY||"";
 if(!s)throw new ApiError(503,"View as is not configured");
 return "view-as:v1:"+s;
}
const b64=(buf)=>Buffer.from(buf).toString("base64url");
function sign(body){return b64(createHmac("sha256",secret()).update(body).digest());}

export function createViewAsPass({ownerId,userId,schoolCode,role,name}){
 const payload={o:ownerId,u:userId,s:schoolCode,r:role,n:String(name||"").slice(0,80),e:Date.now()+VIEW_AS_MINUTES*60000};
 const body=b64(JSON.stringify(payload));
 return {pass:body+"."+sign(body),expiresAt:new Date(payload.e).toISOString()};
}

function readPass(raw){
 const [body,sig]=String(raw||"").split(".");
 if(!body||!sig||raw.length>2000)throw new ApiError(401,"View as pass is invalid. Open it again from the platform console.");
 const want=Buffer.from(sign(body)),got=Buffer.from(sig);
 if(want.length!==got.length||!timingSafeEqual(want,got))throw new ApiError(401,"View as pass is invalid. Open it again from the platform console.");
 let p;try{p=JSON.parse(Buffer.from(body,"base64url").toString("utf8"));}catch{throw new ApiError(401,"View as pass is invalid.");}
 if(!p?.e||Date.now()>p.e)throw new ApiError(401,"View as session expired. Open it again from the platform console.");
 return p;
}

// Drop-in replacement for authClient.auth.getUser(token) in school routes.
// Without the view-as header it behaves exactly like getUser.
export async function schoolUser(request,authClient,db,token){
 const result=await authClient.auth.getUser(token);
 const raw=request.headers.get(HEADER);
 if(!raw)return result;
 const owner=result?.data?.user;
 const ownerId=(process.env.PLATFORM_OWNER_USER_ID||"").trim().toLowerCase();
 if(result.error||!owner||!ownerId||owner.id.toLowerCase()!==ownerId)
   throw new ApiError(403,"Only the platform owner can view as a school member");
 const p=readPass(raw);
 if(p.o!==owner.id)throw new ApiError(403,"This view as pass belongs to another account");
 const path=new URL(request.url).pathname;
 const m=path.match(/^\/api\/school\/(RW-SCH-\d{6,16})(\/|$)/);
 if(!m||m[1]!==p.s)throw new ApiError(403,"This view as pass is for a different school");
 if(!["GET","HEAD"].includes(request.method))
   throw new ApiError(403,"View only: changes are turned off while you are viewing as someone else.");
 const {data,error}=await db.auth.admin.getUserById(p.u);
 if(error||!data?.user)throw new ApiError(404,"That school member's account no longer exists");
 return {data:{user:data.user},error:null};
}
