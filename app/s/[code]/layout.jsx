import PortalFrame from "../../ui/PortalFrame.jsx";
import {schoolIconMetadata} from "../../../lib/school-brand.mjs";
// Every page of a school (website, login, portals) shows that school's own icon in the browser tab.
export async function generateMetadata({params}){
 const {code}=await params;
 return await schoolIconMetadata(code);
}
export default async function SchoolLayout({children,params}){
 const {code}=await params;
 return <PortalFrame code={code}>{children}</PortalFrame>;
}
