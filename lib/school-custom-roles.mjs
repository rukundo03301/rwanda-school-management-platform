// School-defined job roles (Deputy Headteacher, Bursar, Librarian ...). Each custom role sits on one
// of the three system roles (administrator, teacher, staff) and carries a bundle of permissions that
// the platform already enforces. Assigning the role to a person applies that bundle.
import {SCHOOL_ADMIN_PERMISSIONS,normalizeSchoolAdminPermissions} from "./school-admin-permissions.mjs";
import {ADMISSIONS_PERMISSIONS} from "./school-admissions-permissions.mjs";

// Money and messages switches. Kept here (not imported from the server-side modules) so the
// browser can use the same lists.
export const FINANCE_SWITCHES=Object.freeze([
 {id:"finance.read",label:"See school fees, invoices, payments and money reports"},
 {id:"fees.manage",label:"Set and change school fees"},
 {id:"invoices.issue",label:"Bill students and classes"},
 {id:"payments.record",label:"Record payments received"},
 {id:"payments.approve",label:"Approve or reject recorded payments"}]);
export const COMMS_SWITCHES=Object.freeze([
 {id:"announcements.manage",label:"Send and archive school announcements"},
 {id:"timetable.manage",label:"Make and change class timetables"}]);
const FINANCE_IDS=FINANCE_SWITCHES.map(x=>x.id),COMMS_IDS=COMMS_SWITCHES.map(x=>x.id);

export const BASE_ROLES=Object.freeze([["school_admin","School Administrator"],["teacher","Teacher"],["staff","School Staff"]]);
export const REPORT_WORKFLOW=Object.freeze([
 {id:"reports.review",label:"Review term reports"},
 {id:"reports.approve",label:"Sign and approve term reports"},
 {id:"reports.publish",label:"Publish term reports to families"},
 {id:"reports.conduct",label:"Enter conduct marks for every class (discipline)"}]);
const REPORT_IDS=REPORT_WORKFLOW.map(x=>x.id);

// One-click starting points. Owners can rename them, change the switches or delete them.
export const SUGGESTED_ROLES=Object.freeze([
 {name:"Deputy Headteacher",description:"Runs the school day to day with the headteacher.",baseRole:"school_admin",
  adminPermissions:["people.read","academics.manage","audit.read"],admissionsPermissions:["admissions.read","enrollments.manage"],reportPermissions:["reports.review","reports.approve"]},
 {name:"Director of Studies",description:"Leads teaching, timetables, marks and reports.",baseRole:"school_admin",
  adminPermissions:["academics.manage"],admissionsPermissions:[],reportPermissions:["reports.review"]},
 {name:"Secretary / Registrar",description:"Admissions, student records, family contacts and announcements.",baseRole:"school_admin",
  adminPermissions:["people.read","academics.read"],admissionsPermissions:["admissions.read","admissions.manage","guardians.manage"],reportPermissions:[],
  financePermissions:["finance.read","payments.record"],commsPermissions:["announcements.manage"]},
 {name:"Head of Department",description:"Checks the reports of teachers in a subject area.",baseRole:"teacher",
  adminPermissions:[],admissionsPermissions:[],reportPermissions:["reports.review"]},
 {name:"Bursar / Accountant",description:"School fees, bills, payments, receipts and money reports.",baseRole:"staff",adminPermissions:[],admissionsPermissions:[],reportPermissions:[],
  financePermissions:["finance.read","fees.manage","invoices.issue","payments.record","payments.approve"]},
 {name:"Discipline Master",description:"Conduct marks, discipline and student welfare.",baseRole:"staff",adminPermissions:[],admissionsPermissions:[],reportPermissions:["reports.conduct"]},
 {name:"Librarian",description:"Library books and learning resources.",baseRole:"staff",adminPermissions:[],admissionsPermissions:[],reportPermissions:[]},
 {name:"School Nurse",description:"Sick bay and health records.",baseRole:"staff",adminPermissions:[],admissionsPermissions:[],reportPermissions:[]},
 {name:"Storekeeper",description:"Stock, supplies and school property.",baseRole:"staff",adminPermissions:[],admissionsPermissions:[],reportPermissions:[]}
]);

const clean=(v,max)=>String(v??"").replace(/\s+/g," ").trim().slice(0,max);
const pick=(list,allowed)=>Array.isArray(list)?[...new Set(list.filter(x=>typeof x==="string"&&allowed.includes(x)))]:[];

// Validates a custom role from the browser. Administrator and admissions switches only exist for the
// administrator base role, because the database ties those permissions to school_admin membership.
export function normalizeCustomRole(input){
 const b=input&&typeof input==="object"?input:{};
 const name=clean(b.name,60);
 if(name.length<2)throw new Error("Enter a role name of at least 2 characters");
 if(!BASE_ROLES.some(([k])=>k===b.baseRole))throw new Error("Choose what kind of account this role uses");
 const admin=b.baseRole==="school_admin";
 return {name,description:clean(b.description,300),baseRole:b.baseRole,
  adminPermissions:admin?normalizeSchoolAdminPermissions(pick(b.adminPermissions,SCHOOL_ADMIN_PERMISSIONS)):[],
  admissionsPermissions:admin?pick(b.admissionsPermissions,ADMISSIONS_PERMISSIONS):[],
  reportPermissions:pick(b.reportPermissions,REPORT_IDS),
  // Money switches work for administrator and staff accounts; announcements and timetables for administrators.
  financePermissions:b.baseRole==="teacher"?[]:pick(b.financePermissions,FINANCE_IDS),
  commsPermissions:admin?pick(b.commsPermissions,COMMS_IDS):[]};
}

// Every common school position, for the "Position" list on a person. Picking one that the school has not
// created yet creates it from this list (the school can edit its switches later). Names are matched
// without regard to case, so a school's own role with the same name is used instead.
const P=(name,baseRole,description,reportPermissions=[],adminPermissions=[],admissionsPermissions=[],financePermissions=[],commsPermissions=[])=>
 ({name,baseRole,description,reportPermissions,adminPermissions,admissionsPermissions,financePermissions,commsPermissions});
const ALL_ADMIN=["people.read","people.invite","people.manage","academics.read","academics.manage","audit.read"];
const ALL_ADMISSIONS=["admissions.read","admissions.manage","enrollments.manage","guardians.manage"];
const ALL_FINANCE=["finance.read","fees.manage","invoices.issue","payments.record","payments.approve"];
export const POSITION_CATALOG=Object.freeze([
 // Leadership and administration (School Administrator account)
 P("Headteacher / Principal","school_admin","Leads the school: sees and runs every part of it.",["reports.review","reports.approve","reports.publish","reports.conduct"],ALL_ADMIN,ALL_ADMISSIONS,["finance.read"],["announcements.manage","timetable.manage"]),
 P("Legal Representative","school_admin","Represents the school's owners: sees every part of the school and approves reports.",["reports.review","reports.approve","reports.publish"],["people.read","academics.read","audit.read"],["admissions.read"],["finance.read"],["announcements.manage"]),
 ...SUGGESTED_ROLES.filter(r=>r.baseRole==="school_admin").map(r=>P(r.name,r.baseRole,r.description,r.reportPermissions,r.adminPermissions,r.admissionsPermissions,r.financePermissions,r.commsPermissions)),
 P("Director of Discipline (DOD)","school_admin","Conduct marks for every class, discipline and student welfare. Sees every report.",["reports.conduct"],["people.read","academics.read"],["admissions.read"],[],["announcements.manage"]),
 P("Accountant","school_admin","School fees, bills, payments, expenses and money reports.",[],["people.read"],["admissions.read"],ALL_FINANCE),
 P("Cashier","staff","Records payments received and prints receipts.",[],[],[],["finance.read","payments.record"]),
 P("Deputy in charge of Training (TSS)","school_admin","Leads trainers, modules and assessments.",["reports.review"],["academics.manage"]),
 P("Production Manager (TSS)","school_admin","Workshops, production units and work placements.",[],["academics.read"]),
 P("Human Resources Officer","school_admin","Staff records and recruitment.",[],["people.read","people.invite"]),
 P("Data Manager / ICT Officer","school_admin","School data, SDMS and computers.",[],["people.read","academics.read"]),
 // Teaching (Teacher account)
 P("Class Teacher","teacher","Looks after one class and writes its reports."),
 P("Subject Teacher","teacher","Teaches one or more subjects."),
 P("Trainer (TSS)","teacher","Teaches TSS modules."),
 ...SUGGESTED_ROLES.filter(r=>r.baseRole==="teacher").map(r=>P(r.name,r.baseRole,r.description,r.reportPermissions)),
 P("Senior Teacher","teacher","Experienced teacher who supports colleagues."),
 P("Examinations Officer","teacher","Exams timetable, marks and results.",["reports.review"]),
 P("Career Guidance Teacher","teacher","Careers and further studies advice."),
 P("Games / Sports Teacher","teacher","Sports, games and clubs."),
 P("Nursery Teacher / Caregiver","teacher","Teaches and cares for nursery children."),
 P("Teaching Assistant","teacher","Supports teachers in class."),
 // Support staff (School Staff account)
 ...SUGGESTED_ROLES.filter(r=>r.baseRole==="staff").map(r=>P(r.name,r.baseRole,r.description,r.reportPermissions,[],[],r.financePermissions)),
 P("Patron","staff","Boarding and welfare of boys."),
 P("Matron","staff","Boarding and welfare of girls."),
 P("Counsellor","staff","Guidance and counselling."),
 P("Chaplain / Animator","staff","Spiritual life and student activities."),
 P("Laboratory Technician","staff","Prepares and looks after the laboratory."),
 P("Workshop Technician","staff","Prepares and looks after workshop tools."),
 P("ICT Technician","staff","Computers, network and printers."),
 P("Receptionist / Office Assistant","staff","Front office, visitors and calls."),
 P("Cook / Kitchen Staff","staff","School meals."),
 P("Security Guard","staff","School gate and security."),
 P("Cleaner","staff","Keeps classrooms and buildings clean."),
 P("Driver","staff","School vehicles."),
 P("Maintenance Technician","staff","Repairs and maintenance."),
 P("Gardener / Grounds Staff","staff","Grounds and gardens.")
]);
export const catalogPosition=(name)=>POSITION_CATALOG.find(p=>p.name.toLowerCase()===String(name||"").trim().toLowerCase())||null;

export const roleLabel=(role)=>(BASE_ROLES.find(([k])=>k===role)||[,String(role||"").replaceAll("_"," ")])[1];
