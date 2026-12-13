// School-defined job roles (Deputy Headteacher, Bursar, Librarian ...). Each custom role sits on one
// of the three system roles (administrator, teacher, staff) and carries a bundle of permissions that
// the platform already enforces. Assigning the role to a person applies that bundle.
import {SCHOOL_ADMIN_PERMISSIONS,normalizeSchoolAdminPermissions} from "./school-admin-permissions.mjs";
import {ADMISSIONS_PERMISSIONS} from "./school-admissions-permissions.mjs";

export const BASE_ROLES=Object.freeze([["school_admin","School Administrator"],["teacher","Teacher"],["staff","School Staff"]]);
export const REPORT_WORKFLOW=Object.freeze([
 {id:"reports.review",label:"Review term reports"},
 {id:"reports.approve",label:"Sign and approve term reports"},
 {id:"reports.publish",label:"Publish term reports to families"}]);
const REPORT_IDS=REPORT_WORKFLOW.map(x=>x.id);

// One-click starting points. Owners can rename them, change the switches or delete them.
export const SUGGESTED_ROLES=Object.freeze([
 {name:"Deputy Headteacher",description:"Runs the school day to day with the headteacher.",baseRole:"school_admin",
  adminPermissions:["people.read","academics.manage","audit.read"],admissionsPermissions:["admissions.read","enrollments.manage"],reportPermissions:["reports.review","reports.approve"]},
 {name:"Director of Studies",description:"Leads teaching, timetables, marks and reports.",baseRole:"school_admin",
  adminPermissions:["academics.manage"],admissionsPermissions:[],reportPermissions:["reports.review"]},
 {name:"Secretary / Registrar",description:"Admissions, student records and family contacts.",baseRole:"school_admin",
  adminPermissions:["people.read"],admissionsPermissions:["admissions.read","admissions.manage","guardians.manage"],reportPermissions:[]},
 {name:"Head of Department",description:"Checks the reports of teachers in a subject area.",baseRole:"teacher",
  adminPermissions:[],admissionsPermissions:[],reportPermissions:["reports.review"]},
 {name:"Bursar / Accountant",description:"School fees, payments and receipts.",baseRole:"staff",adminPermissions:[],admissionsPermissions:[],reportPermissions:[]},
 {name:"Discipline Master",description:"Conduct, discipline and student welfare.",baseRole:"staff",adminPermissions:[],admissionsPermissions:[],reportPermissions:[]},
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
  reportPermissions:pick(b.reportPermissions,REPORT_IDS)};
}

// Every common school position, for the "Position" list on a person. Picking one that the school has not
// created yet creates it from this list (the school can edit its switches later). Names are matched
// without regard to case, so a school's own role with the same name is used instead.
const P=(name,baseRole,description,reportPermissions=[],adminPermissions=[],admissionsPermissions=[])=>
 ({name,baseRole,description,reportPermissions,adminPermissions,admissionsPermissions});
export const POSITION_CATALOG=Object.freeze([
 // Leadership and administration (School Administrator account)
 P("Headteacher / Principal","school_admin","Leads the school.",["reports.review","reports.approve","reports.publish"],["people.read","people.invite","academics.manage","audit.read"],["admissions.read","admissions.manage","enrollments.manage","guardians.manage"]),
 ...SUGGESTED_ROLES.filter(r=>r.baseRole==="school_admin").map(r=>P(r.name,r.baseRole,r.description,r.reportPermissions,r.adminPermissions,r.admissionsPermissions)),
 P("Director of Discipline (DOD)","school_admin","Student conduct, discipline and welfare.",[],["people.read"],["admissions.read"]),
 P("Deputy in charge of Training (TVET)","school_admin","Leads trainers, modules and assessments.",["reports.review"],["academics.manage"]),
 P("Production Manager (TVET)","school_admin","Workshops, production units and work placements.",[],["academics.read"]),
 P("Human Resources Officer","school_admin","Staff records and recruitment.",[],["people.read","people.invite"]),
 P("Data Manager / ICT Officer","school_admin","School data, SDMS and computers.",[],["people.read","academics.read"]),
 // Teaching (Teacher account)
 P("Class Teacher","teacher","Looks after one class and writes its reports."),
 P("Subject Teacher","teacher","Teaches one or more subjects."),
 P("Trainer (TVET)","teacher","Teaches TVET modules."),
 ...SUGGESTED_ROLES.filter(r=>r.baseRole==="teacher").map(r=>P(r.name,r.baseRole,r.description,r.reportPermissions)),
 P("Senior Teacher","teacher","Experienced teacher who supports colleagues."),
 P("Examinations Officer","teacher","Exams timetable, marks and results.",["reports.review"]),
 P("Career Guidance Teacher","teacher","Careers and further studies advice."),
 P("Games / Sports Teacher","teacher","Sports, games and clubs."),
 P("Nursery Teacher / Caregiver","teacher","Teaches and cares for nursery children."),
 P("Teaching Assistant","teacher","Supports teachers in class."),
 // Support staff (School Staff account)
 ...SUGGESTED_ROLES.filter(r=>r.baseRole==="staff").map(r=>P(r.name,r.baseRole,r.description)),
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
