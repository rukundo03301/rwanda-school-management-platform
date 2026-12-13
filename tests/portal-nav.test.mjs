import test from "node:test";
import assert from "node:assert/strict";
import { portalNav, primaryRole, currentSegment, initialTab, FRAMED_PAGES, pageAllowed as allowedPage } from "../lib/portal-nav.mjs";

test("primary role follows school authority order", () => {
  assert.equal(primaryRole(["parent", "teacher"]), "teacher");
  assert.equal(primaryRole(["student"]), "student");
  assert.equal(primaryRole([]), null);
});
test("every role gets a sidebar and every link stays inside its own school", () => {
  for (const role of ["school_owner", "school_admin", "teacher", "staff", "parent", "student"]) {
    const nav = portalNav(role, "RW-SCH-000004", "communications");
    assert.ok(nav.length >= 5, role);
    for (const n of nav) assert.ok(n.href.startsWith("/s/RW-SCH-000004/"), n.href);
  }
});
test("the open module is highlighted and other schools lose the demo-only library", () => {
  assert.equal(portalNav("parent", "RW-SCH-000004", "communications").find((n) => n.active).label, "Messages");
  assert.ok(!portalNav("parent", "RW-SCH-000009", "").some((n) => n.label === "Learning Resources"));
});
test("tab links only accept known tab names", () => {
  assert.equal(currentSegment("/s/RW-SCH-000004/report-card"), "report-card");
  assert.equal(initialTab("?tab=homework", ["dashboard", "homework"], "dashboard"), "homework");
  assert.equal(initialTab("?tab=<script>", ["dashboard", "homework"], "dashboard"), "dashboard");
  assert.ok(FRAMED_PAGES.includes("fees") && !FRAMED_PAGES.includes("login"));
});

test("each role opens only its own pages; owners and principals open every page",async()=>{
 const {pageAllowed,ROLE_PAGES,HOME,portalNav}=await import("../lib/portal-nav.mjs");
 for(const seg of ["admin","settings","money","admissions","learning","family"]){
  assert.equal(pageAllowed(["school_owner"],seg),true);assert.equal(pageAllowed(["school_admin"],seg),true);}
 for(const seg of ["admin","settings","money","admissions","staff-logins","student-logins","home","classroom","family","term-reports"])
  assert.equal(pageAllowed(["student"],seg),false,"student "+seg);
 for(const seg of ["admin","settings","money","admissions","learning","classroom","term-reports"])
  assert.equal(pageAllowed(["parent"],seg),false,"parent "+seg);
 for(const seg of ["admin","settings","money","admissions","family","learning","home"])
  assert.equal(pageAllowed(["teacher"],seg),false,"teacher "+seg);
 assert.equal(pageAllowed(["teacher","parent"],"family"),true,"several roles open each role's pages");
 // Every page in a role's own menu is allowed for that role, and so is its dashboard.
 for(const role of Object.keys(ROLE_PAGES)){
  assert.ok(pageAllowed([role],HOME[role]),role+" home");
  for(const item of portalNav(role,"RW-SCH-000001","",["nursery"])){
   const seg=new URL(item.href,"https://x").pathname.split("/")[3];
   assert.ok(pageAllowed([role],seg),role+" menu item "+item.label+" ("+seg+")");}
 }
});

test("only the owner and principals open the People page",()=>{
 assert.equal(allowedPage(["school_owner"],"people"),true);
 assert.equal(allowedPage(["school_admin"],"people"),true);
 for(const r of ["teacher","staff","parent","student"])assert.equal(allowedPage([r],"people"),false,r);
});
