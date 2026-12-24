import {Suspense} from "react";
import ScanDesk from "./ScanDesk.jsx";
export const metadata={title:"Scan Student Cards",robots:{index:false,follow:false}};
export default async function ScanPage({params}){
 const {code}=await params;
 return <Suspense fallback={<section className="ds-panel"><p>Loading…</p></section>}><ScanDesk code={code}/></Suspense>;
}
