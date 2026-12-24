// The QR codes of students the signed-in person is already allowed to see: Map(student id -> code).
// A problem here never stops the page (the report or card is then shown without the QR code).
export async function studentQrCodes(db,schoolId,studentIds){
 const out=new Map(),ids=[...new Set((studentIds||[]).filter(Boolean))];
 for(let i=0;i<ids.length;i+=200){
  const {data,error}=await db.from("school_student_qr").select("student_id,token").eq("school_id",schoolId).in("student_id",ids.slice(i,i+200));
  if(error){console.error("student qr codes",error.code||"",error.message||"");return out;}
  for(const r of data||[])out.set(r.student_id,r.token);
 }
 return out;
}
