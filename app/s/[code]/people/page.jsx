import {Suspense} from "react";
import PeopleHub from "./PeopleHub.jsx";
// People: staff, students and parents in one place, each with its own Add button. Owner and principals.
export const metadata={title:"People",robots:{index:false,follow:false}};
export default async function PeoplePage({params}){
 const {code}=await params;
 return <Suspense fallback={<section className="ds-panel"><p>Loading people…</p></section>}><PeopleHub code={code}/></Suspense>;
}
