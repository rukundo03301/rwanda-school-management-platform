import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {saveStudentPhoto,removeStudentPhoto} from "../lib/student-photos.mjs";

function fakeDb(){
 const saved=new Map(),removed=[];
 const bucket={upload:async(path,buf)=>{saved.set(path,buf);return {error:null};},remove:async paths=>{removed.push(...paths);return {error:null};}};
 return {saved,removed,storage:{getBucket:async()=>({data:{name:"student-photos"}}),createBucket:async()=>({error:null}),from:()=>bucket}};
}

test("a passport photo is cropped to 600x750 JPEG and kept under the school's private folder",async()=>{
 const png=await sharp({create:{width:1200,height:900,channels:3,background:"#3366cc"}}).png().toBuffer();
 const db=fakeDb();
 await saveStudentPhoto(db,"school-1","student-9","data:image/png;base64,"+png.toString("base64"));
 const out=db.saved.get("school-1/students/student-9.jpg");
 assert.ok(out,"saved at the expected path");
 const meta=await sharp(out).metadata();
 assert.equal(meta.format,"jpeg");assert.equal(meta.width,600);assert.equal(meta.height,750);
});

test("files that are not photos are refused",async()=>{
 const db=fakeDb();
 await assert.rejects(saveStudentPhoto(db,"s","t","data:text/plain;base64,aGVsbG8="),/Choose a photo/);
 await assert.rejects(saveStudentPhoto(db,"s","t","data:image/png;base64,"+Buffer.alloc(5000,7).toString("base64")),/not a photo/);
 assert.equal(db.saved.size,0);
});

test("removing a photo deletes only that student's file",async()=>{
 const db=fakeDb();
 await removeStudentPhoto(db,"school-1","student-9");
 assert.deepEqual(db.removed,["school-1/students/student-9.jpg"]);
});
