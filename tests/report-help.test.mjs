import test from "node:test";
import assert from "node:assert/strict";
import {reportHelp} from "../lib/report-help.mjs";

test("report problems come with what to do; success messages do not",()=>{
 assert.equal(reportHelp("Complete before submitting: ICT marks (FA, IA and CA)").title,"Some parts of the report are not finished");
 const sig=reportHelp("Add your e-signature before submitting. Open My e-signature at the top of this page.");
 assert.equal(sig.action,"signature");
 assert.equal(reportHelp("Write the teacher comment before submitting").title,"The teacher comment is missing");
 assert.equal(reportHelp("Applied Physics total (FA + IA + CA) cannot be more than 100.").title,"A mark is not allowed");
 assert.equal(reportHelp("Failed to fetch").title,"No internet connection");
 assert.equal(reportHelp("2 reports signed by you and sent for review. Still drafts, not complete: Ann (ICT marks)").title,"Some parts of the report are not finished");
 for(const ok of ["Draft saved.","3 reports signed by you and sent for review.","Report published. The family can now read it.",""])assert.equal(reportHelp(ok),null);
 for(const r of [sig])assert.ok(r.steps.length>=2);
});
