import {redirect} from "next/navigation";
// Student logins now live on the official student registration page (Admissions > Student Registry).
export default async function StudentLoginsPage({params}){
  const {code}=await params;
  redirect("/s/"+code+"/admissions?tab=students");
}
