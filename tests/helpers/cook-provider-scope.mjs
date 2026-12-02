import {createHash} from 'node:crypto';
import {BudgetError} from './provider-attempt-budget.mjs';
import {authorizeLocalJob} from './local-real-provider-scope.mjs';
import {inventory,stew} from '../fixtures/confirmed-stew.mjs';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
export async function authorizeCook({budget,lab,prepared}){
 if(prepared.kind!=='recipe')throw new BudgetError('PLANNING_DENIED');
 let body;try{body=JSON.parse(prepared.request.messages.find(m=>m.role==='user')?.content);}catch{throw new BudgetError('STRUCTURED_COOK_ONLY');}
 const expected=stew.ingredients.map((i,id)=>({id,...i}));
 // Server emits names/amounts only; price is not a cooking quantity.
 const clean=items=>items.map(({id,name,amount})=>({id,name,amount}));
 if(body.mealTitle!==stew.name||body.servings!==2||body.maximumMinutes!==45||JSON.stringify(body.availableEquipment)!==JSON.stringify(['Stovetop'])||!Array.isArray(body.ingredients)||hash(clean(body.ingredients))!==hash(clean(expected)))throw new BudgetError('SELECTED_RECIPE_MISMATCH');
 await authorizeLocalJob({budget,lab,prepared,fixture:inventory.map(i=>[i.name,i.quantity,i.unit])});
}
