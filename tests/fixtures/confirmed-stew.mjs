// Explicitly clarified fake inventory and the preserved six-dinner response.
// Importing this fixture performs no service or provider operation.
import {readFileSync} from 'node:fs';
import {loader} from '../helpers/load-ts.mjs';
const load=loader(),{ingredientKey}=load('lib/ingredient-quantity.ts'),{quantifiedPantryProse}=load('lib/pantry-recipe-contract.ts');
export const originalSix=JSON.parse(readFileSync(new URL('./pantry-six-dinners.json',import.meta.url)));
const names={Rice:'Dry white rice','Black beans':'Cooked black beans',Chickpeas:'Cooked chickpeas'};
export const inventory=[['Dry white rice',8,'cup'],['Cooked black beans',6,'cup'],['Cooked chickpeas',6,'cup'],['Carrots',8,'each'],['Onions',6,'each'],['Tomatoes',6,'each'],['Garlic cloves',12,'clove'],['Olive oil',16,'tbsp'],['Salt',4,'tsp'],['Black pepper',2,'tsp'],['Water',24,'cup']].map(([name,quantity,unit])=>({name,quantity,unit,status:'owned'}));
export const input={budget:60,diet:'No preference',householdSize:2,mealSourceMode:'pantry-only',pantryInventory:inventory,combinedPantryItems:inventory.map(i=>i.name).join(', '),availableEquipment:['Stovetop'],prepTime:'Under 1 hour'};
export const clarifiedSix={...originalSix,meals:originalSix.meals.map(m=>{const ingredients=m.ingredients.map(i=>({...i,name:names[i.name]??i.name}));return {...m,...quantifiedPantryProse(m.name,ingredients,2),ingredients,pantryOnly:true};})};
export const stew=clarifiedSix.meals[1];
export function reviewedStewActions(ingredients){
 const ids=keys=>ingredients.flatMap((i,n)=>keys.includes(ingredientKey(i.name))?[n]:[]),all=ingredients.map((_,n)=>n);
 return {prep_time_minutes:40,actions:[['chop',ids(['tomato','onion','carrot','garlic']),8],['heat',ids(['olive oil']),1],['saute',ids(['onion','carrot','olive oil']),8],['saute',ids(['onion','carrot','garlic','olive oil']),1],['mix',ids(['cooked chickpea','cooked black bean','tomato','salt','black pepper','water']),1],['simmer',all,15],['serve',all,1]].map(([action,ingredientIds,minutes])=>({action,ingredientIds,minutes}))};
}
export const actions=reviewedStewActions(stew.ingredients);
