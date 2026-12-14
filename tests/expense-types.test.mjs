import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {EXPENSE_GROUPS,expenseType,isBuiltInType,customIdOf,cleanTypeName} from "../lib/expense-types.mjs";
import {periodRange} from "../lib/finance-periods.mjs";

test("every expense type is one thing, with a unique key and name",()=>{
 const keys=[],labels=[];
 for(const g of EXPENSE_GROUPS)for(const [k,l] of g.items){keys.push(k);labels.push(l);assert.match(k,/^[a-z_]{2,40}$/);}
 assert.equal(new Set(keys).size,keys.length);
 assert.equal(new Set(labels).size,labels.length);
 assert.ok(keys.length>=40);
 for(const k of ["food","kitchen","electricity","water","cooking_gas","vehicle_fuel","rent","other"])assert.ok(isBuiltInType(k),k);
 assert.ok(!labels.some(l=>/ and (kitchen|water|cooking gas|transport|maintenance|stationery|buildings|internet)$/i.test(l)),"no mixed names like Food and kitchen");
});

test("custom and old types still get a name",()=>{
 const id="0b9d4f1e-3c2a-4e5b-9f6a-1a2b3c4d5e6f";
 assert.equal(customIdOf("custom:"+id),id);
 assert.equal(expenseType("custom:"+id,[{id,name:"Bread for students"}]).label,"Bread for students");
 assert.equal(expenseType("utilities").label,"Electricity and water (old)");
 assert.equal(expenseType("water").label,"Water (WASAC)");
 assert.equal(cleanTypeName("  Bread   for students "),"Bread for students");
 assert.equal(cleanTypeName("x"),null);
 assert.equal(cleanTypeName("<script>"),null);
});

test("report periods",()=>{
 assert.deepEqual(periodRange({kind:"fy",fy:2026}),{from:"2026-01-01",to:"2026-12-31",label:"Fiscal year 2026"});
 assert.equal(periodRange({kind:"quarter",fy:2028,quarter:1}).to,"2028-03-31");
 assert.equal(periodRange({kind:"month",month:"2028-02"}).to,"2028-02-29");
 assert.equal(periodRange({kind:"custom",from:"2026-05-01",to:"2026-04-01"}),null);
 const periods={years:[{id:"y1",name:"2026",starts_on:"2026-01-05",ends_on:"2026-11-20"}],terms:[{academic_year_id:"y1",term_number:2,begins_on:"2026-04-20",ends_on:"2026-07-24"}]};
 assert.equal(periodRange({kind:"year",yearId:"y1"},periods).label,"Academic year 2026");
 assert.deepEqual(periodRange({kind:"term",termKey:"y1#2"},periods),{from:"2026-04-20",to:"2026-07-24",label:"Term 2 2026"});
});

test("database change keeps old expenses and adds the new table to the purge manifest",()=>{
 const sql=readFileSync(new URL("../database/school_expense_types_v1.sql",import.meta.url),"utf8");
 assert.match(sql,/drop constraint if exists school_expenses_category_check/);
 assert.match(sql,/create table if not exists public\.school_expense_types/);
 assert.match(sql,/revoke all on table public\.school_expense_types from public,anon,authenticated/);
 assert.match(sql,/'school_expense_types'/);
 assert.doesNotMatch(sql,/delete from|truncate|update public\.school_expenses/i);
});
