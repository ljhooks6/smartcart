import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {loader} from './helpers/load-ts.mjs';
const require=createRequire(import.meta.url);
const defaults={householdSize:2,diet:'No preference',dislikes:'',restrictions:'Milk allergy',prepTime:'Under 30 mins',availableEquipment:['Stovetop'],budget:75,step:2,complete:true};
function fixture(){
 const states=[],refs=[],effects=[],pending=[];let si=0,ri=0,ei=0,person={profile:{userId:'a'},loading:false},revision='original',gets=0;const puts=[];
 const storage=new Map(),router={replace:()=>{}};
 const previous={window:global.window,sessionStorage:global.sessionStorage};
 global.window={location:{search:'?edit=1&next=%2Fplanner'}};
 global.sessionStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
 const hooks={...React,useState:v=>{const i=si++;if(!(i in states))states[i]=typeof v==='function'?v():v;return[states[i],change=>states[i]=typeof change==='function'?change(states[i]):change];},useRef:v=>{const i=ri++;return refs[i]??(refs[i]={current:v});},useEffect:(fn,deps)=>{const i=ei++,prior=effects[i];if(!prior||deps.some((v,j)=>v!==prior.deps[j])){pending.push(()=>{prior?.cleanup?.();effects[i]={deps,cleanup:fn()};});}}};
 const load=loader(),account=load('lib/account-experience.ts'),continuity=load('lib/household-continuity.ts');
 const overrides={react:hooks,'next/link':{default:'a'},'next/navigation':{useRouter:()=>router},'@/lib/supabase':{supabase:{auth:{getUser:async()=>({data:{user:{id:person.profile?.userId,user_metadata:{}}}})}}},'@/lib/account-client':{accountRequest:async(_url,body,method,owner)=>{if(method==='PUT'){puts.push(body);throw Error('Kitchen settings changed in another tab. Reload before saving.');}gets++;return{owner,preferences:{...defaults,restrictions:owner==='b'?'Sesame allergy':'Milk allergy'},revision};}},'@/lib/auth-destination':{requestedDestination:()=>'/planner',authDestination:v=>v},'@/lib/account-experience':account,'./account-personalization':{usePersonalization:()=>person},'./mealcaddie-logo':{MealCaddieLogo:()=>null},'@/lib/household-continuity':continuity};
 const loaded={exports:{}};
 const compiled=ts.transpileModule(readFileSync('components/household-onboarding.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 new Function('require','module','exports',compiled)(name=>name in overrides?overrides[name]:require(name),loaded,loaded.exports);
 function render(){si=ri=ei=0;const tree=loaded.exports.HouseholdOnboarding({enabled:true});pending.splice(0).forEach(fn=>fn());return tree;}
 function find(tree,predicate){if(!tree||typeof tree!=='object')return; if(predicate(tree))return tree;for(const child of [tree.props?.children].flat(Infinity)){const result=find(child,predicate);if(result)return result;}}
 return{render,find,states,puts,get gets(){return gets;},setPerson:v=>person=v,setRevision:v=>revision=v,flush:async()=>{await new Promise(resolve=>setImmediate(resolve));render();},restore:()=>{global.window=previous.window;global.sessionStorage=previous.sessionStorage;}};
}

test('same-owner Auth refresh preserves staged edits and original revision; stale save receives a conflict',async()=>{
 const f=fixture();try{
  f.render();await f.flush();let tree=f.render();
  f.find(tree,n=>n.type==='input'&&n.props.type==='number').props.onChange({target:{value:'4'}});
  for(let i=0;i<2;i++){tree=f.render();f.find(tree,n=>n.type==='form').props.onSubmit({preventDefault(){}});await f.flush();}
  assert.equal(f.states[0].step,2);assert.equal(f.states[0].householdSize,4);
  f.setPerson({profile:null,loading:true});tree=f.render();assert.equal(f.find(tree,n=>n.type==='form'),undefined);
  f.setRevision('newer');f.setPerson({profile:{userId:'a'},loading:false});tree=f.render();await f.flush();
  assert.equal(f.gets,1);assert.equal(f.states[0].step,2);assert.equal(f.states[0].householdSize,4);
  tree=f.render();f.find(tree,n=>n.type==='input'&&n.props.type==='checkbox'&&n.props.checked===false&&n.props.className==='mt-1').props.onChange({target:{checked:true}});
  tree=f.render();f.find(tree,n=>n.type==='form').props.onSubmit({preventDefault(){}});await f.flush();
  assert.equal(f.puts.length,1);assert.equal(f.puts[0].expectedRevision,'original');assert.equal(f.puts[0].preferences.householdSize,4);
  tree=f.render();assert.ok(f.find(tree,n=>n.type==='button'&&n.props.children==='Reload latest kitchen settings'));
 }finally{f.restore();}
});

test('switching owner immediately hides prior fields, then loads only the new owner; confirmed sign-out clears staged data',async()=>{
 const f=fixture();try{
  f.render();await f.flush();assert.equal(f.states[0].restrictions,'Milk allergy');
  f.setPerson({profile:{userId:'b'},loading:false});let tree=f.render();assert.equal(f.find(tree,n=>n.type==='form'),undefined);await f.flush();
  assert.equal(f.states[0].restrictions,'Sesame allergy');assert.equal(f.gets,2);
  f.setPerson({profile:null,loading:false});tree=f.render();assert.equal(f.find(tree,n=>n.type==='form'),undefined);assert.equal(f.states[0].restrictions,'');
 }finally{f.restore();}
});
