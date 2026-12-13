// Background photos of well-known places in Rwanda for school websites.
// All are from Wikimedia Commons under free licences; credits are shown on every site.
export const LANDMARKS=[
 {key:"volcanoes",place:"Volcanoes National Park",file:"Volcanoes National Park Rwanda.jpg",author:"Nina R",license:"CC BY 2.0"},
 {key:"kivu",place:"Lake Kivu, Gisenyi",file:"Gisenyi view at kivu lac.jpg",author:"Davyimage",license:"CC BY-SA 4.0"},
 {key:"nyungwe",place:"Nyungwe canopy walk",file:"Nyungwe Canopy Walk.jpg",author:"Alex Niragira",license:"CC BY-SA 4.0"},
 {key:"tea",place:"Sorwathe tea hills",file:"Sorwathe Tea Plantation, Rwanda.jpg",author:"Jeremy Weate",license:"CC BY 2.0"},
 {key:"kigali",place:"Kigali city",file:"Kigali2018.jpg",author:"Adrien K",license:"CC BY 2.0"}
];
export const landmarkPath=key=>"platform/landmarks/"+key+".webp";
export const landmarkSourcePage=file=>"https://commons.wikimedia.org/wiki/File:"+encodeURIComponent(file.replace(/ /g,"_"));
export function landmarkUrl(key){
 const base=(process.env.NEXT_PUBLIC_SUPABASE_URL||"").replace(/\/$/,"");
 return base+"/storage/v1/object/public/school-branding/"+landmarkPath(key);
}
