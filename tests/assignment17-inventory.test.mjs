import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loader } from "./helpers/load-ts.mjs";

const load=loader();
const {emptyInventory,InventoryError,parsePurchasedAmount,prepareInventoryOperation,purchaseChanges,purchaseFoodName,trimInventoryHistory}=load("lib/inventory-transactions.ts");
const {clearPendingInventory,readPendingInventory,rememberPendingInventory}=load("lib/inventory-pending.ts");
const {deriveGroceryLists}=load("lib/grocery-list.ts");
const {shoppingReducer,emptyShoppingState,customCollection,groceryCollection}=load("lib/shopping-progress.ts");
const stock=(name,quantity,unit)=>({name,quantity,unit,status:"owned"});
const line=(name,quantity,unit, source=randomUUID())=>({name,quantity,unit,source});
const purchase=(revision,...lines)=>({id:randomUUID(),revision,kind:"purchase",lines});
const apply=(state,command)=>prepareInventoryOperation(state,command,"2026-12-05T16:00:00Z");
const initial=emptyInventory([stock("Raw chicken breast",200,"g"),stock("Olive oil",1,"tbsp"),stock("Carrots",2,"each")]);

test("actual quantities drive a partial basket, compatible mass and volume, fractional amounts and surplus",()=>{
 const result=apply(initial,purchase(0,line("Raw chicken breast",.5,"kg"),line("Olive oil",1.5,"tsp"),line("Carrots",3,"each")));
 assert.deepEqual(result.state.entries,[stock("Raw chicken breast",700,"g"),stock("Olive oil",1.5,"tbsp"),stock("Carrots",5,"each")]);
 assert.equal(result.receipt.command.lines[0].quantity,.5);
 assert.equal(initial.entries[0].quantity,200);
 assert.equal(parsePurchasedAmount("1/2","kg"),.5);
 assert.equal(parsePurchasedAmount("1/3","cup"),1/3);
 assert.equal(apply(result.state,purchase(1,line("Carrot",2,"each"))).state.entries[2].quantity,7);
});

test("unknown amounts need a real measurement and a correction restores the original uncertainty",()=>{
 const state=emptyInventory([stock("Tomatoes",undefined,undefined)]);
 assert.throws(()=>apply(state,purchase(0,line("Tomatoes",2,"each"))),/Measure the existing/);
 const bought=apply(state,purchase(0,{...line("Tomatoes",2,"each"),measuredBefore:3}));
 assert.equal(bought.state.entries[0].quantity,5);
 const corrected=apply(bought.state,{kind:"correction",id:randomUUID(),revision:1,receipt:bought.receipt.id});
 assert.equal(corrected.state.entries[0].quantity,undefined);
 assert.equal(corrected.state.receipts.length,2);
 assert.throws(()=>apply(corrected.state,{kind:"correction",id:randomUUID(),revision:2,receipt:bought.receipt.id}),/Pantry has changed/);
});

test("measured forms coexist without merging dried, cooked, canned and fresh foods",()=>{
 const names=["Dry white rice","Cooked rice","Dried chickpeas","Canned chickpeas (drained)","Fresh thyme","Dried thyme"];
 const state=apply(emptyInventory(),purchase(0,...names.map(name=>line(name,1,"cup")))).state;
 assert.deepEqual(state.entries.map(x=>x.name),names);
 for(const name of ["Rice","Chickpeas","Beans","Chicken breast","Dish soap","Salt and pepper","1 tbsp olive oil"])
  assert.throws(()=>purchaseChanges([], [line(name,1,"cup")]), InventoryError,name);
 assert.equal(purchaseFoodName("bag of rice"),"Rice");
 assert.equal(purchaseFoodName("paper towels"),undefined);
 assert.equal(purchaseFoodName("dish soap"),undefined);
});

test("packages never become measured stock, fractional counts and inconsistent quantities are blocked",()=>{
 assert.throws(()=>purchaseChanges([stock("Canned tomatoes",500,"g")],[line("Canned tomatoes",1,"can")]),/different measurements/);
 assert.throws(()=>purchaseChanges([stock("Olive oil",500,"g")],[line("Olive oil",1,"cup")]),/different measurements/);
 assert.equal(purchaseChanges([stock("Canned tomatoes",2,"can")],[line("Canned tomatoes",1,"can")])[0].after.quantity,3);
 for(const [value,unit] of [[-1,"cup"],[NaN,"g"],[Infinity,"kg"],[1000001,"g"],[.5,"each"],[.5,"can"],[1,"pinch"]])
  assert.throws(()=>purchaseChanges([], [line("Tomatoes",value,unit)]),InventoryError);
 assert.throws(()=>purchaseChanges([],[]),/Select between/);
 assert.throws(()=>purchaseChanges([stock("Carrots",2,"each"),stock("Carrot",1,"each")],[line("Carrots",2,"each")]),/duplicate/);
 assert.throws(()=>purchaseChanges([], [line("Carrot",1,"each"),line("Carrots",2,"each")]),/single line/);
});

test("operation and collection replay, stale revision and complete atomic rollback on invalid basket",()=>{
 const command=purchase(0,line("Carrots",3,"each"));
 const first=apply(initial,command);
 assert.equal(apply(first.state,command).replay,true);
 assert.throws(()=>apply(first.state,{...command,lines:[{...command.lines[0],quantity:8}]}),/different amounts/);
 assert.throws(()=>apply(first.state,purchase(1,...command.lines)),/already transferred/);
 assert.throws(()=>apply(first.state,purchase(0,line("Carrots",1,"each"))),/review again/);
 assert.throws(()=>apply(initial,purchase(0,line("Carrots",3,"each"),line("Dish soap",2,"each"))));
 assert.equal(initial.entries[2].quantity,2);
 assert.equal(initial.receipts.length,0);
});

test("collected is separate from physical stock, and a receipt consumes only its exact collection",()=>{
 let state=shoppingReducer(emptyShoppingState(),{type:"check",key:"carrot",name:"Carrots",collection:"one"});
 state=shoppingReducer(state,{type:"check",key:"tomato",name:"Tomatoes",collection:"two"});
 state=shoppingReducer(state,{type:"custom-add",item:{id:"x",name:"Bag of rice",isChecked:false}});
 state=shoppingReducer(state,{type:"custom-check",id:"x",checked:true,collection:"three"});
 assert.equal(initial.entries[2].quantity,2);
 assert.equal(groceryCollection(state,"carrot"),"one");
 assert.equal(customCollection(state.custom[0]),"three");
 const committed=shoppingReducer(state,{type:"transfer-completed",sources:["one","three"]});
 assert.deepEqual(committed.checked,["tomato"]);
 assert.equal(committed.custom[0].isChecked,false);
 const newer=shoppingReducer(committed,{type:"check",key:"carrot",name:"Carrots",collection:"later"});
 assert.deepEqual(shoppingReducer(newer,{type:"transfer-completed",sources:["one"]}).checked,["tomato","carrot"]);
});

test("shared grocery requirements recalculate after partial purchases without inventing Pantry Only purchases",()=>{
 const base={fullyStocked:new Set(),runningLow:new Set(),restock:new Set(),savedDesserts:[]};
 const meal=mode=>({name:"Carrot bowl",recipeMode:mode,ingredients:[{name:"Carrots",amount:"3 each"}]});
 const weeklyMenu=[meal("pantry-and-store"),meal("pantry-and-store")];
 const before=deriveGroceryLists({...base,weeklyMenu,pantryEntries:initial.entries});
 assert.match(before.derivedGroceryList[0].shortage_amount,/4/);
 const gained=apply(initial,purchase(0,line("Carrots",3,"each")));
 const after=deriveGroceryLists({...base,weeklyMenu,pantryEntries:gained.state.entries});
 assert.match(after.derivedGroceryList[0].shortage_amount,/^1 /);
 const strict=deriveGroceryLists({...base,weeklyMenu:[meal("pantry-only"),meal("pantry-only")],pantryEntries:gained.state.entries});
 assert.equal(strict.derivedGroceryList.length,0);
 assert.equal(strict.checkPantryList.length,1);
 const mixed=deriveGroceryLists({...base,weeklyMenu:[meal("pantry-only"),meal("pantry-and-store")],pantryEntries:initial.entries});
 assert.equal(mixed.checkPantryList[0].item_key,"pantry-plan:carrot");
 assert.equal(mixed.derivedGroceryList[0].item_key,"carrot");
 assert.equal(mixed.derivedGroceryList[0].shortage_amount,"3 each");
 const combined=deriveGroceryLists({...base,weeklyMenu:[meal("pantry-only"),meal("pantry-and-store")],pantryEntries:gained.state.entries});
 assert.equal(combined.checkPantryList.length,0);
 assert.equal(combined.derivedGroceryList[0].shortage_amount,"1 each");
});

test("old receipt details expire while replay identity survives",()=>{
 const command=purchase(0,line("Carrots",2,"each"));
 const state=apply(initial,command).state;
 const trimmed=trimInventoryHistory(state,Date.parse("2027-04-01T16:00:00Z"));
 assert.equal(trimmed.receipts.length,0);
 assert.deepEqual(trimmed.retired,[{id:command.id,sources:command.lines.map(row=>row.source)}]);
 assert.throws(()=>apply(trimmed,command),/expired/);
 assert.throws(()=>apply(trimmed,purchase(1,...command.lines)),/already transferred/);
 assert.equal(trimmed.entries[2].quantity,4);
});

test("multiple tabs keep separate recovery references for the same owner and never cross accounts or tiers",()=>{
 const data=new Map();
 const storage={get length(){return data.size;},key:index=>[...data.keys()][index],getItem:key=>data.get(key),
  setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)};
 const first=purchase(0,line("Carrots",1,"each"));
 const second=purchase(1,line("Carrots",5,"each"));
 rememberPendingInventory(storage,"one","cloud",first);
 rememberPendingInventory(storage,"one","cloud",second);
 assert.deepEqual(readPendingInventory(storage,"one","cloud"),first);
 assert.equal(readPendingInventory(storage,"one","device"),null);
 assert.equal(readPendingInventory(storage,"two","cloud"),null);
 clearPendingInventory(storage,"one","cloud",first.id);
 assert.deepEqual(readPendingInventory(storage,"one","cloud"),second);
});

test("authenticated API refuses foreign owners, cross-origin, invalid quantities and device-to-cloud escalation",async()=>{
 const owner=randomUUID();
 let identity={userId:owner,plan:"free"}, rpcCalls=[];
 const {GET,POST}=loader({
  "next/server":{NextResponse:{json:(value,options)=>Response.json(value,options)}},
  "@/lib/server-membership":{getRequestMembership:async()=>identity},
  "@/lib/supabase-admin":{getSupabaseAdminClient:()=>({rpc:async(name,args)=>{
   rpcCalls.push({name,args});
   return {data:{...initial,receipt:null},error:null};
  }})},
 })("app/api/pantry-inventory/route.ts");
 const request=(body,origin="http://localhost")=>new Request("http://localhost/api/pantry-inventory",{method:"POST",headers:{origin},body:JSON.stringify(body)});
 const valid=purchase(0,line("Carrots",2,"each"));
 assert.equal((await POST(request(valid))).status,403);
 assert.equal((await POST(request(valid,"https://outside.example"))).status,403);
 assert.equal(rpcCalls.length,0);
 identity={userId:owner,plan:"plus"};
 assert.equal((await POST(request({...valid,owner:randomUUID()}))).status,422);
 assert.equal((await POST(request(purchase(0,line("Carrots",-1,"each"))))).status,422);
 assert.equal(rpcCalls.length,0);
 assert.equal((await GET(new Request("http://localhost/api/pantry-inventory?owner=foreign"))).status,200);
 assert.equal(rpcCalls[0].args.p_owner,owner);
 assert.equal((await POST(request(valid))).status,200);
 assert.equal(rpcCalls.at(-1).args.p_owner,owner);
});
