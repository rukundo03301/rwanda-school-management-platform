import StudentRecords from "./StudentRecords.jsx";
// Student Records: owner, principals and office staff. Fee amounts need finance rights (checked by the API).
export const metadata={title:"Student Accounts",robots:{index:false,follow:false}};
export default async function StudentsPage({params}){
 const {code}=await params;
 return <StudentRecords code={code}/>;
}
