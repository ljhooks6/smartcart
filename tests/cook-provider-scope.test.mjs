import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {generationPostgresLab} from './helpers/generation-postgres-lab.mjs';
import {seedCookReplay} from './helpers/seed-cook-replay.mjs';
import {authorizeCook} from './helpers/cook-provider-scope.mjs';
import {openAttemptBudget,createBoundedProvider,cookLimits} from './helpers/provider-attempt-budget.mjs';
import {stew} from './fixtures/confirmed-stew.mjs';

test('Cook run uses a completed six-dinner replay, exact selected meal, owner and measured forms; all planning is denied',async()=>{
 const lab=await generationPostgresLab({freeUserId:'20000000-0000-4000-8000-000000000001'}),dir=fs.mkdtempSync(path.join(os.tmpdir(),'mc-cook-scope-'));
 try{
  const {row}=await seedCookReplay(lab);assert.equal(row.result.meals.length,6);
  fs.writeFileSync(path.join(dir,'attempts.json'),JSON.stringify({version:1,state:'prepared',limits:cookLimits,attempts:[]}));
  const budget=openAttemptBudget(dir,cookLimits);budget.arm();let calls=0;
  const handle=createBoundedProvider({budget,authorize:prepared=>authorizeCook({budget,lab,prepared}),transport:async()=>{calls++;return Response.json({choices:[{message:{content:'{}'}}],usage:{prompt_tokens:20,completion_tokens:10,total_tokens:30}});}});
  const payload={mealTitle:stew.name,ingredients:stew.ingredients.map(({name,amount},id)=>({id,name,amount})),servings:2,availableEquipment:['Stovetop'],maximumMinutes:45};
  const request=value=>({model:'gpt-6-luna',response_format:{type:'json_object'},messages:[{role:'system',content:'Fake Cook scope test.'},{role:'user',content:JSON.stringify(value)}]});
  await assert.rejects(handle({...request(payload),model:'gpt-4.1'}),/PLANNING_DENIED/);
  for(const patch of [{mealTitle:row.result.meals[0].name},{servings:4},{maximumMinutes:60},{ingredients:payload.ingredients.map((i,n)=>n?i:{...i,name:'Dried chickpeas'})},{ingredients:payload.ingredients.map((i,n)=>n?i:{...i,amount:'2 cup'})}])await assert.rejects(handle(request({...payload,...patch})),/SELECTED_RECIPE_MISMATCH/);
  assert.equal(calls,0);await handle(request(payload));assert.equal(calls,1);assert.equal(budget.read().jobId,row.id);
  await lab.db.query('update smartcart_generation_jobs set owner_key=$1,user_id=$2 where id=$3',['user:'+lab.people[1].id,lab.people[1].id,row.id]);
  await assert.rejects(handle(request(payload)),/NO_APPROVED_LOCAL_JOB/);assert.equal(calls,1);
  budget.close();assert.equal(budget.read().state,'closed');
 }finally{await lab.close();assert.ok(path.resolve(dir).startsWith(path.resolve(os.tmpdir())+path.sep));fs.rmSync(dir,{recursive:true,force:true});}
});
