import SchoolHome,{generateMetadata as schoolWebsiteMetadata} from "../page.jsx";

// Every school login URL keeps the same published tenant homepage and places
// the functional sign-in card inside it, rather than replacing the website.
export const dynamic="force-dynamic";
export async function generateMetadata(ctx){
 const metadata=await schoolWebsiteMetadata(ctx);
 return {...metadata,robots:{index:false,follow:false}};
}
export default async function SchoolLoginPage({params}){
 return <SchoolHome params={params} loginMode={true}/>;
}
