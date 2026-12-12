import test from "node:test";
import assert from "node:assert/strict";
import {loader} from "./helpers/load-ts.mjs";

const {activePlanPantryKey,createActivePantry,readActivePantry,mergePantryEdits,confirmRecoveredPantry}=loader()("lib/active-plan-pantry.ts");
const mark=Date.parse("2026-12-05T00:00:00Z");
const carrots=quantity=>({name:"Carrots",quantity,unit:"each",status:"owned"});
const chickpeas=quantity=>({name:"Cooked chickpeas",quantity,unit:"cup",status:"owned"});
const original=[carrots(3),chickpeas(1),{name:"Unrelated food",quantity:8,status:"owned"}];
const create=()=>createActivePantry("synthetic-1","batch-a",mark,["Carrot","Cooked chickpeas"],original,mark);

test("only the active recipe ingredients are kept during reload and same-owner return",()=>{
 const record=create();
 assert.deepEqual(record.current,[carrots(3),chickpeas(1)]);
 assert.deepEqual(readActivePantry(JSON.parse(JSON.stringify(record)),"synthetic-1",mark+10000),record);
 assert.notEqual(activePlanPantryKey("synthetic-1"),activePlanPantryKey("synthetic-2"));
 for(const owner of ["synthetic-2","guest",""])assert.equal(readActivePantry(record,owner,mark),null);
});

test("stale, malformed, cleared or unavailable device data does not establish stock",()=>{
 const record=create();
 for(const value of [null,undefined,"malformed",{...record,names:[{}]},{...record,updatedAt:mark-1},{...record,version:1}]) {
  assert.equal(readActivePantry(value,"synthetic-1",mark),null);
 }
 assert.equal(readActivePantry(record,"synthetic-1",mark+8*86400000),null);
 assert.deepEqual(confirmRecoveredPantry(record,[carrots(0)]),[carrots(0),chickpeas(1)]);
});

test("newer edits remain separate from planning measurements and changes merge by ingredient",()=>{
 const record=create();
 const anotherTab=mergePantryEdits(record,original,[carrots(2),chickpeas(1)],mark+20);
 const merged=mergePantryEdits(anotherTab,original,[carrots(3),chickpeas(.5)],mark+25);
 assert.deepEqual(merged.original,[carrots(3),chickpeas(1)]);
 assert.deepEqual(merged.current,[carrots(2),chickpeas(.5)]);
 assert.equal(merged.measuredAt,mark);
 assert.deepEqual(mergePantryEdits(merged,merged.current,[carrots(2)],mark+30).current,[carrots(2)]);
});

test("confirming recovery commits a single confirmed stock transition and persists newer edits", () => {
 const owner="synthetic-1";
 let state, stored=create(), refresh;
 const windowBefore=globalThis.window;
 globalThis.window={addEventListener(){},removeEventListener(){}};
 try {
  const {useFreeActivePantry}=loader({
   react:{useState:initial=>[state??initial,next=>{state=next;}],useEffect:effect=>{refresh=effect;}},
   "../lib/smart-cart-persistence":{
    loadStoredJson:()=>stored, saveStoredJson:(_,value)=>{stored=value;return true;},clearStoredJson:()=>{stored=null;},
   },
  })("hooks/use-free-active-pantry.ts");
  const now=Date.now();
  stored={...stored,measuredAt:now,updatedAt:now};
  useFreeActivePantry(owner,true,["batch-a"]);
  refresh();
  const active=useFreeActivePantry(owner,true,["batch-a"]);
  assert.ok(active.recovered);
  const restored=active.confirm([carrots(2)]);
  assert.deepEqual(restored,[carrots(2),chickpeas(1)]);
  assert.equal(useFreeActivePantry(owner,true,["batch-a"]).recovered,null);
  assert.deepEqual(stored.current,restored);
  assert.deepEqual(stored.original,[carrots(3),chickpeas(1)]);
 } finally {
  if(windowBefore===undefined)delete globalThis.window;else globalThis.window=windowBefore;
 }
});
