import {Suspense} from "react";
import FeesDesk from "./FeesDesk.jsx";
// School Fees: every student, what they owe, and one click to take a payment or add a bill.
export const metadata={title:"School Fees",robots:{index:false,follow:false}};
export default async function SchoolFeesPage({params}){
 const {code}=await params;
 return <Suspense fallback={<section className="ds-panel"><p>Loading school fees…</p></section>}><FeesDesk code={code}/></Suspense>;
}
