// Expense types a school in Rwanda pays for. Each item is ONE thing (food is not kitchen,
// electricity is not water), grouped only so the list is easy to scan.
// Shared by the money API (to check a type) and the Money page (to show it).
// A school can add its own types; those are stored as "custom:<uuid>".

export const EXPENSE_GROUPS=[
 {group:"Food and kitchen",color:"#ea580c",items:[
  ["food","Food for students and staff"],
  ["kitchen","Kitchen equipment and utensils"],
  ["cooking_gas","Cooking gas"],
  ["firewood","Firewood and charcoal"],
  ["drinking_water","Drinking water"]]},
 {group:"Electricity, water and internet",color:"#0891b2",items:[
  ["electricity","Electricity (REG / Cash Power)"],
  ["water","Water (WASAC)"],
  ["internet","Internet"],
  ["phone","Phone and airtime"],
  ["tv","TV and subscriptions"]]},
 {group:"Buildings and compound",color:"#4d7c0f",items:[
  ["rent","Rent"],
  ["construction","Construction"],
  ["repairs","Building repairs"],
  ["furniture","Furniture (desks, chairs, beds)"],
  ["cleaning","Cleaning materials"],
  ["hygiene","Toilets and hygiene supplies"],
  ["security","Security guards"],
  ["compound","Garden and compound"]]},
 {group:"Transport",color:"#7c3aed",items:[
  ["vehicle_fuel","Fuel for vehicles"],
  ["vehicle_repairs","Vehicle repairs"],
  ["vehicle_insurance","Vehicle insurance"],
  ["travel","Staff travel and fares"],
  ["bus_hire","Bus hire for students"]]},
 {group:"Teaching and learning",color:"#0d9488",items:[
  ["stationery","Stationery and office supplies"],
  ["textbooks","Textbooks and library books"],
  ["teaching_materials","Teaching materials"],
  ["laboratory","Laboratory supplies"],
  ["workshop","Workshop materials (TVET)"],
  ["computers","Computers and IT equipment"],
  ["printing","Printing and photocopying"],
  ["exams","Exams and marking"],
  ["sports","Sports equipment"]]},
 {group:"Students",color:"#db2777",items:[
  ["medical","Medical care and first aid"],
  ["uniforms","Uniforms"],
  ["boarding","Boarding supplies (mattresses, bedding)"],
  ["sanitary","Sanitary pads"],
  ["trips","Student trips"],
  ["events","Events and ceremonies"]]},
 {group:"Staff",color:"#9333ea",items:[
  ["training","Staff training"],
  ["allowances","Staff allowances"],
  ["casual_labour","Casual workers"]]},
 {group:"Office and fees",color:"#2563eb",items:[
  ["bank_charges","Bank charges"],
  ["momo_charges","Mobile money charges"],
  ["taxes","Taxes (RRA)"],
  ["licences","Licences and permits"],
  ["insurance","Insurance (buildings, students)"],
  ["accounting","Audit and accounting"],
  ["legal","Legal fees"],
  ["advertising","Advertising"],
  ["meetings","Meetings and visitors"],
  ["postage","Post and courier"],
  ["software","Software and apps"],
  ["community","Community support and donations"]]},
 {group:"Other",color:"#64748b",items:[
  ["other","Other costs"]]}
];

// Types used before this list existed. They stay valid for old expenses but are not offered any more.
// ("food", "rent" and "other" keep their key and simply get the clearer new name.)
export const OLD_EXPENSE_TYPES={utilities:"Electricity and water (old)",fuel:"Fuel and cooking gas (old)",vehicles:"Vehicles and transport (old)",
 maintenance:"Repairs and maintenance (old)",supplies:"Supplies and stationery (old)",communication:"Phone and internet (old)"};

const BUILT_IN=new Map();
for(const g of EXPENSE_GROUPS)for(const [key,label] of g.items)BUILT_IN.set(key,{label,color:g.color,group:g.group});

export const CUSTOM_COLOR="#b45309";
export const isBuiltInType=key=>BUILT_IN.has(key);
export const customKey=id=>"custom:"+id;
export const customIdOf=key=>typeof key==="string"&&/^custom:[0-9a-f-]{36}$/i.test(key)?key.slice(7):null;

// Name and colour of any type, including a school's own ones (custom = [{id,name}]).
export function expenseType(key,custom=[]){
 if(BUILT_IN.has(key))return BUILT_IN.get(key);
 const id=customIdOf(key);
 if(id){const c=custom.find(x=>x.id===id);return {label:c?c.name:"Custom type",color:CUSTOM_COLOR,group:"Your own types"};}
 if(OLD_EXPENSE_TYPES[key])return {label:OLD_EXPENSE_TYPES[key],color:"#64748b",group:"Old types"};
 return {label:key||"Other costs",color:"#64748b",group:"Other"};
}

// A custom type name: 2 to 60 characters, letters, numbers and simple punctuation.
export function cleanTypeName(v){
 const t=typeof v==="string"?v.replace(/\s+/g," ").trim():"";
 if(t.length<2||t.length>60||!/^[\p{L}\p{N} ()&,.'\/-]+$/u.test(t))return null;
 return t;
}
