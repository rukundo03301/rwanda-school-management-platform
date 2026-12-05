// Short-lived links to student photos (private bucket student-photos, <school>/students/<student>.jpg).
// Only call this for students the signed-in person is already allowed to see.
export async function studentPhotoUrls(db,schoolId,studentIds,seconds=3600){
 const out=new Map();
 const ids=[...new Set((studentIds||[]).filter(Boolean))];
 if(!ids.length)return out;
 try{
  const folder=schoolId+"/students";
  const paths=ids.map(id=>folder+"/"+id+".jpg");
  for(let i=0;i<paths.length;i+=500){
   const {data}=await db.storage.from("student-photos").createSignedUrls(paths.slice(i,i+500),seconds);
   for(const x of data||[])if(x.signedUrl&&!x.error)out.set(x.path.slice(folder.length+1,-4),x.signedUrl);
  }
 }catch{}
 return out;
}
