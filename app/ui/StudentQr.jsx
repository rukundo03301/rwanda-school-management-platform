import {qrShape,studentQrLink} from "../../lib/student-qr.mjs";
// The student's QR code on report cards and in the registration box.
export default function StudentQr({schoolCode,token,className}){
 if(!token||!schoolCode||typeof window==="undefined")return null;
 const {size,d}=qrShape(studentQrLink(window.location.origin,schoolCode,token));
 return <svg className={className} viewBox={"0 0 "+size+" "+size} shapeRendering="crispEdges" role="img" aria-label="Student QR code">
  <rect width={size} height={size} fill="#fff"/><path d={d} fill="#000"/></svg>;
}
