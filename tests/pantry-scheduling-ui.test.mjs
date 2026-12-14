import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import ts from 'typescript';
import {readFileSync,existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
const require=createRequire(import.meta.url);
function load(file){const compiled={exports:{}};const source=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;new Function('require','module','exports',source)(name=>{if(name.endsWith('.css'))return {};if(name.startsWith('.')||name.startsWith('@/')){const base=name.startsWith('@/')?path.resolve(name.slice(2)):path.resolve(path.dirname(file),name);return load(/\.tsx?$/.test(base)?base:existsSync(base+'.tsx')?base+'.tsx':base+'.ts');}return require(name);},compiled,compiled.exports);return compiled.exports;}
const noop=()=>{};

test('Review renders effective household restrictions while the editable weekly preference remains separate',()=>{
 const {SmartCartContextForm}=load(path.resolve('components/smart-cart-context-form.tsx'));
 const {inspectHousehold,effectiveHouseholdDiet}=load(path.resolve('lib/household-continuity.ts'));
 const weekly='Vegetarian',snapshot=inspectHousehold({mealcaddie_household_v1:{complete:true,restrictions:'Milk allergy'}});
 const html=renderToStaticMarkup(React.createElement(SmartCartContextForm,{step:5,effectiveDiet:effectiveHouseholdDiet(weekly,snapshot),formState:{budget:'60',householdSize:'2',diet:weekly,availableEquipment:['Stovetop'],mustHaveIngredient:'',avoidIngredients:''}}));
 assert.match(html,/Milk allergy/);assert.match(html,/Vegetarian/);assert.doesNotMatch(html,/MealCaddie dietary settings v1|&quot;allergies&quot;/);
});

test('Review renders parsed dietary labels and malformed warnings without exposing serialization',()=>{
 const {SmartCartContextForm}=load(path.resolve('components/smart-cart-context-form.tsx'));
 const {DietarySettings}=load(path.resolve('components/dietary-settings.tsx'));
 const {writeDiet}=load(path.resolve('lib/dietary-safety.ts'));
 const diet=writeDiet('No mushrooms',{preferences:['Vegetarian'],allergies:['Milk','Sesame'],customAllergies:'Kiwi',intolerances:'Lactose',medical:'Review with clinician'});
 const props={step:5,formState:{budget:'60',householdSize:'2',diet,availableEquipment:[],mustHaveIngredient:'',avoidIngredients:''}};
 const html=renderToStaticMarkup(React.createElement(SmartCartContextForm,props));
 for(const text of ['Preferences: Vegetarian','Allergies: Milk, Sesame','Other allergies: Kiwi','Intolerances: Lactose','No mushrooms'])assert.ok(html.includes(text));
 assert.doesNotMatch(html,/MealCaddie dietary settings v1|&quot;allergies&quot;/);
 for(const diet of ['Original\nMealCaddie dietary settings v1: {bad}','MealCaddie dietary settings v1: {bad}']){
  const review=renderToStaticMarkup(React.createElement(SmartCartContextForm,{...props,formState:{...props.formState,diet}}));
  assert.match(review,/role="alert"/);assert.doesNotMatch(review,/MealCaddie dietary settings v1|\{bad\}/);
  const editor=renderToStaticMarkup(React.createElement(DietarySettings,{value:diet,onChange:noop}));
  assert.match(editor,/readonly=""/i);assert.match(editor,/Your original entry is kept/i);assert.doesNotMatch(editor,/MealCaddie dietary settings v1|\{bad\}/);
 }
 assert.equal(props.formState.diet,diet);
});

test('Plan has one unified pantry picker and leaves breakfast/lunch disabled for every tier',()=>{
 const {SmartCartContextForm}=load(path.resolve('components/smart-cart-context-form.tsx'));
 for(const userPlan of ['guest','free','plus']){
  const props=new Proxy({userPlan,pantryEntries:[],combinedPantryItems:[],fullyStocked:new Set(),adventureLevelOptions:[],equipmentOptions:[],prepTimeOptions:[],pantryCategoryStyles:{},pantryQuickSelectOptions:{Staples:['Rice']},isPantryOpen:true,isPantrySelectionOpen:true,formState:{budget:'60',householdSize:'2',diet:'No preference',cuisinePreference:'',mealSourceMode:'pantry-and-store',pantryItems:'',mustHaveIngredient:'',avoidIngredients:'',includeDessert:false,includeBreakfast:true,includeLunch:true,prepTime:'',adventureLevel:'',availableEquipment:['Stovetop']}},{get:(o,k)=>typeof k==='string'&&k.startsWith('on')?noop:o[k]});
  const html=renderToStaticMarkup(React.createElement(SmartCartContextForm,{...props,step:3,onStepChange:noop}));
  assert.equal((html.match(/Search or add ingredients/g)||[]).length,1);assert.doesNotMatch(html,/Pantry Check|Pantry Quick-Select|Pantry Snapshot/);
  const treats=renderToStaticMarkup(React.createElement(SmartCartContextForm,{...props,step:4,onStepChange:noop}));
  assert.doesNotMatch(treats,/Breakfast|Lunch/);
  assert.match(treats,/Include sweet treats/);
  assert.match(treats,/Not this week/);
  assert.doesNotMatch(treats,/type="checkbox"|Search or add ingredients/);
 }
});

test('final requests are editable only on Review and neither field is required', () => {
 const {SmartCartContextForm}=load(path.resolve('components/smart-cart-context-form.tsx'));
 const props = {userPlan:'free', prepTimeOptions:[], adventureLevelOptions:[]};
 const formState = {budget:'60', householdSize:'2', diet:'No preference', prepTime:'Under 1 hour', availableEquipment:[]};
 const render = (step, mustHaveIngredient, avoidIngredients) => renderToStaticMarkup(React.createElement(
   SmartCartContextForm, {...props, step, formState:{...formState, mustHaveIngredient, avoidIngredients}},
 ));
 assert.doesNotMatch(render(2,'Chicken','Mushrooms'), /Any final requests|e\.g\., Chicken, pasta|e\.g\., Mushrooms, seafood/);
 for (const [include, avoid] of [['',''],['Chicken',''],['','Mushrooms'],['Chicken','Mushrooms']]) {
   const html = render(5,include,avoid);
   const fields = html.match(/<input[^>]*>/g);
   assert.equal(fields.length,2);
   assert.ok(fields.every(field => !/\brequired\b/.test(field)));
   assert.match(html, /<label[^>]+for="[^"]+-include"[^>]*>Foods to include \(optional\)/);
   assert.match(html, /<label[^>]+for="[^"]+-avoid"[^>]*>Foods to skip \(optional\)/);
   assert.match(fields[0],new RegExp(`value="${include}"`));
   assert.match(fields[1],new RegExp(`value="${avoid}"`));
   assert.match(html,/Any final requests for your week\?[\s\S]*Add food allergies[\s\S]*>Generate meals<\/button>/);
 }
});

test('pantry starts compact with unknown-amount guidance, without mounting edit forms',()=>{
 const {SmartCartPantryEditor}=load(path.resolve('components/smart-cart-pantry-editor.tsx'));
 const html=renderToStaticMarkup(React.createElement(SmartCartPantryEditor,{entries:[{name:'Rice',status:'owned'}],options:{Staples:['Rice']},onChange:noop,requirements:[{item_key:'rice',needed_amount:'2 cups',requirement_key:'current'}]}));
 assert.match(html,/Amount unknown/);assert.match(html,/Check unknown amounts before cooking/);assert.match(html,/Staples/);assert.match(html,/aria-expanded="false"/);
 assert.doesNotMatch(html,/Quantity \(optional\)|<select|Remove Rice from pantry/);
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(new Set(ids).size,ids.length);
});

test('71 pantry entries render category disclosures rather than 71 hidden editors',()=>{
 const {SmartCartPantryEditor}=load(path.resolve('components/smart-cart-pantry-editor.tsx'));
 const entries=Array.from({length:71},(_,i)=>({name:`Custom ingredient ${i}`,status:'owned',quantity:i,unit:'each'}));
 const html=renderToStaticMarkup(React.createElement(SmartCartPantryEditor,{entries,options:{},onChange:noop}));
 assert.match(html,/71 ingredients/);assert.match(html,/Other &amp; custom/);
 assert.equal((html.match(/type="search"/g)||[]).length,1);
 assert.equal((html.match(/type="radio"/g)||[]).length,3);
 assert.doesNotMatch(html,/<select|Custom ingredient 70|Quantity \(optional\)/);
 assert.doesNotMatch(html,/overflow-y-auto|max-h-/);
});

test('day controls expose occupancy and the explicit swap, including a way to remove assignments',()=>{
 const meal={day:'Day 1',name:'Soup',scheduledDay:'Monday'},other={day:'Day 2',name:'Roast',scheduledDay:'Tuesday'};
 const {SmartCartDayPicker}=load(path.resolve('components/smart-cart-day-picker.tsx'));
 const html=renderToStaticMarkup(React.createElement(SmartCartDayPicker,{value:'Monday',meal,meals:[meal,other],onChange:noop}));
 assert.equal((html.match(/<option/g)||[]).length,8);assert.match(html,/<option value="Tuesday" disabled="">Tuesday — Roast/);assert.match(html,/Sunday — Available/);
 const {SmartCartScheduleDialog}=load(path.resolve('components/smart-cart-schedule-dialog.tsx'));
 const dialog=renderToStaticMarkup(React.createElement(SmartCartScheduleDialog,{meal,meals:[meal,other],editing:true,onClose:noop,onAdd:noop}));
 assert.equal((dialog.match(/type="radio"/g)||[]).length,8);assert.match(dialog,/Occupied — Roast/);assert.match(dialog,/Flexible — no day assigned/);assert.match(dialog,/only changes your schedule/);
});

test('Shop renders shortages and incomplete prices without claiming a zero-cost budget',()=>{
 const {SmartCartGrocerySidebar}=load(path.resolve('components/smart-cart-grocery-sidebar.tsx'));
 const props=new Proxy({displayGroceriesByCategory:[['Produce',[{category:'Produce',name:'Carrot',item_key:'carrot',estimated_price:0,price_status:'unavailable',needed_amount:'3',shortage_amount:'1',pantry_note:'Pantry: 2 each available.',meal_names:['Soup','Roast']}]]],skippedGroceriesByCategory:[],restoredItems:[],checkedItems:new Set(),customItems:[],hasUnknownPrices:true,totalCost:0,parsedBudget:60,budgetPercentage:0,rawBudgetPercentage:0,budgetStatusLabel:'Budget check pending',budgetStatusTextClass:'text-ink/65',budgetProgressBarClass:'bg-stone-400',formatCurrency:n=>`$${n.toFixed(2)}`},{get:(o,k)=>typeof k==='string'&&k.startsWith('on')?noop:o[k]});
 const html=renderToStaticMarkup(React.createElement(SmartCartGrocerySidebar,props));
 assert.match(html,/Recipes use 3/);assert.match(html,/Still need 1/);assert.match(html,/Pantry: 2 each available/);assert.match(html,/Estimate unavailable/);assert.doesNotMatch(html,/\$0\.00/);assert.match(html,/Check package sizes and store prices before using this estimate/);
 for(const label of html.matchAll(/<label\b[^>]*>([\s\S]*?)<\/label>/g))assert.doesNotMatch(label[1],/<button/);
});
