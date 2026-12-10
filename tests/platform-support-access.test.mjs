import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const api=readFileSync(new URL("../app/api/platform/route.js",import.meta.url),"utf8");
const block=api.slice(api.indexOf('action === "tenant.supportAccess"'),api.indexOf('action === "school.subdomain"'));

test("support access is platform-owner only, audited both ways, and removable",()=>{
 assert.ok(block.length>200,"support access action exists");
 assert.match(block,/^action === "tenant.supportAccess"\) \{[\s\S]*?requireOwner\(actor\);/);
 assert.match(block,/role:"school_owner",active:true/);
 assert.match(block,/platform\.support_access_on/);
 assert.match(block,/platform\.support_access_off/);
 assert.match(block,/tenant\.support_access_on/);
 assert.match(block,/\.delete\(\)\.eq\("school_id",school\.id\)\.eq\("auth_user_id",actor\.id\)\.eq\("role","school_owner"\)/);
 assert.match(block,/registered owner/);
});

test("the school sign-in only offers it to the platform owner, never during View as",()=>{
 const access=readFileSync(new URL("../app/api/school/[code]/access/route.js",import.meta.url),"utf8");
 assert.match(access,/platformOwner:!request\.headers\.get\("x-view-as"\)&&!!process\.env\.PLATFORM_OWNER_USER_ID&&user\.id\.toLowerCase\(\)===/);
 const portal=readFileSync(new URL("../app/s/[code]/portal/SchoolPortal.jsx",import.meta.url),"utf8");
 assert.match(portal,/access\?\.platformOwner&&!approvedSchoolRoles\(access\.roles\)\.length/);
 assert.ok(portal.includes("Enter as school owner (support)"));
});
