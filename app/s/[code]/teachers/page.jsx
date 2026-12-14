import {Suspense} from "react";
import TeachersHub from "./TeachersHub.jsx";
// Teachers & Classes: owner and principals manage who teaches what and covers; a teacher sees My Classes.
export const metadata={title:"Teachers & Classes",robots:{index:false,follow:false}};
export default async function TeachersPage({params}){
 const {code}=await params;
 return <Suspense fallback={<section className="ds-panel"><p>Loading teachers and classes…</p></section>}><TeachersHub code={code}/></Suspense>;
}
