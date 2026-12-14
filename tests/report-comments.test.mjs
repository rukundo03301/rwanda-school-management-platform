import test from "node:test";
import assert from "node:assert/strict";
import {commentGroups,TEACHER_COMMENTS,MODULE_COMMENTS} from "../lib/report-comments.mjs";

test("ready comments put the learner's own band first",()=>{
 const g=commentGroups(82.5);
 assert.equal(g[0][0],"Suggested for 82.5% (Excellent)");
 assert.equal(g.length,TEACHER_COMMENTS.length);
 assert.match(commentGroups(40)[0][0],/Needs support/);
 assert.equal(commentGroups(null)[0][0],"Excellent");
 for(const [,list] of TEACHER_COMMENTS)for(const c of list)assert.ok(c.length>=5);
 assert.ok(MODULE_COMMENTS.length>5);
});
