import test from "node:test";
import assert from "node:assert/strict";
import { loader } from "./helpers/load-ts.mjs";

const load = loader();
const { readIngredientIdentity, needsMeasuredForm, measuredFormChoices } = load("lib/ingredient-identity.ts");
const { convertQuantity, parseQuantity, formatQuantity } = load("lib/ingredient-quantity.ts");
const { StockLedger } = load("lib/stock-allocation.ts");
const { fitPantryPlan } = load("lib/pantry-plan-quantities.ts");
const { assessSubstitution } = load("lib/ingredient-substitution.ts");
const { deriveGroceryLists } = load("lib/grocery-list.ts");
const entry = (name, quantity, unit = "g", status = "owned") => ({ name, quantity, unit, status });
const dish = (...items) => ({ ingredients: items.map(([name,amount])=>({name,amount})) });
const quantity = (value,unit="g") => ({value,unit});
const inventory = (...items) => ({ combinedPantryItems:items.map(item=>item.name).join(", "),pantryInventory:items });

test("exact identities retain user labels and separate physical forms and formulations", () => {
  for (const [a,b] of [
    ["Dry black beans","Canned black beans (drained)"], ["Dry white rice","Cooked white rice"],
    ["Raw chicken breast","Cooked chicken breast"], ["Fresh basil","Dried basil"],
    ["Whole cumin","Ground cumin"], ["Prepared stock","Concentrated stock"],
    ["Fresh spinach","Frozen spinach"], ["Almond milk","Almonds"], ["Soy sauce","Gluten-free soy sauce"],
  ]) assert.notEqual(readIngredientIdentity(a).key,readIngredientIdentity(b).key,`${a} and ${b}`);
  assert.equal(readIngredientIdentity("Scallions").key,readIngredientIdentity("Green onions").key);
  assert.equal(readIngredientIdentity("Garlic cloves, minced").key,readIngredientIdentity("Garlic").key);
  assert.equal(readIngredientIdentity("Jalapeño").label,"Jalapeño");
  assert.equal(readIngredientIdentity("Eggs or milk"),null);
});

test("unspecified rice or undrained legumes are unresolved until an explicit form is chosen", () => {
  for (const item of ["Rice","White rice","Uncooked rice","Chickpeas","Canned black beans"]) assert.ok(needsMeasuredForm(item),item);
  for (const item of ["Cooked rice","Dry white rice","Cooked chickpeas","Canned black beans (drained)","Frozen spinach"]) assert.equal(needsMeasuredForm(item),false,item);
  assert.deepEqual(measuredFormChoices("Canned black beans"),["Canned black bean (drained)"]);
});

test("P02: measured conversions validate dimensions, packages and nonfinite inputs", () => {
  assert.equal(convertQuantity(quantity(1,"kg"),"g"),1000);
  assert.equal(convertQuantity(quantity(3,"tsp"),"tbsp"),1);
  assert.equal(convertQuantity(parseQuantity("½ cup"),"tbsp"),8);
  assert.equal(convertQuantity(quantity(1,"count"),"each"),1);
  for (const unit of ["can","pinch","constructor","pack","tbsp"]) assert.equal(convertQuantity(quantity(1,"g"),unit),null);
  assert.equal(convertQuantity(quantity(1,"can"),"can"),null);
  assert.equal(convertQuantity(quantity(1,"pinch"),"pinch"),null);
  for (const value of [-1,NaN,Infinity]) assert.equal(convertQuantity(quantity(value),"g"),null);
  assert.notEqual(formatQuantity(quantity(1e-7)),"0 g");
});

test("P01: unknown and qualitative stock never certifies unlimited measurable coverage", () => {
  const result = new StockLedger([entry("Carrots",undefined,"g","stocked")]).allocate("Carrot",quantity(1000000));
  assert.deepEqual(result,{state:"unknown",reason:"measurement",covered:0,remaining:1000000});
});

test("partial and repeated use consumes one shared ledger with no source mutation", () => {
  const stock = [entry("Carrot",500)];
  const evaluate = () => {
    const ledger = new StockLedger(stock);
    return [ledger.allocate("Carrots",quantity(0.3,"kg")),ledger.allocate("Carrot",quantity(300)),ledger.allocate("Carrot",quantity(1))];
  };
  const result = evaluate();
  assert.deepEqual(result.map(item => item.state),["covered","partial","missing"]);
  assert.equal(result[1].remaining,100);
  assert.deepEqual(evaluate(),result);
  assert.equal(stock[0].quantity,500);
});

test("duplicate measurements are deduplicated and conflicting records require review", () => {
  const matching = new StockLedger([entry("Carrots",500),entry("Carrot",0.5,"kg")]);
  assert.equal(matching.allocate("Carrot",quantity(600)).remaining,100);
  const conflict = new StockLedger([entry("Carrots",500),entry("Carrots",501)]);
  assert.equal(conflict.allocate("Carrot",quantity(1)).reason,"duplicate");
  assert.equal(new StockLedger([entry("Dry black beans",500)]).allocate("Cooked black beans",quantity(100)).reason,"form");
});

test("P03: an alternative is only potential and resolved requirements compete for the same stock", () => {
  const context = {diet:"No preference",availableEquipment:["Stovetop"],method:"stovetop-saute",minutesAvailable:20};
  assert.equal(assessSubstitution("Red onion","Yellow onion",quantity(120),context).state,"potential");
  assert.equal(assessSubstitution("Red onion","Yellow onion",quantity(120),{...context,avoidIngredients:"Yellow onion"}).reason,"restriction");
  assert.equal(assessSubstitution("Red onion","Yellow onion",quantity(120),{...context,diet:"Milk allergy"}).state,"unresolved");
  assert.equal(assessSubstitution("Red onion","Yellow onion",quantity(1,"can"),context).state,"unresolved");
  assert.equal(assessSubstitution("Red onion","Yellow onion",quantity(120),{...context,availableEquipment:[]}).state,"unresolved");
  // Future confirmed alternatives must arrive as the actual, revalidated input.
  const ledger = new StockLedger([entry("Yellow onion",200)]);
  assert.equal(ledger.allocate("Yellow onion",quantity(120)).remaining,0);
  assert.equal(ledger.allocate("Yellow onion",quantity(200)).remaining,120);
  assert.equal(assessSubstitution("Spinach","Peas",quantity(120),context).state,"unresolved");
});

test("P04: candidate rejection rolls back partial trial, including repeated ingredients", () => {
  const bad = dish(["Carrots","100 g"],["Carrots","100 g"]);
  const good = dish(["Carrot","125 g"],["Water","1 cup"]);
  const result = fitPantryPlan([bad,good],[dish(["Carrot","10 g"])],inventory(entry("Carrots",125)));
  assert.deepEqual(result.meals,[good]);
  assert.deepEqual(result.desserts,[]);
  assert.equal(fitPantryPlan([good],[],inventory()).meals.length,0);
  assert.equal(fitPantryPlan([dish(["Rice","1 cup"])],[],inventory(entry("Rice",2,"cup"))).meals.length,0);
  assert.equal(fitPantryPlan([dish(["Carrots","1 pinch"])],[],inventory(entry("Carrot",125))).meals.length,0);
});

test("Shop keeps 500 g and one can separate with measured partial shortages", () => {
  const base = {weeklyMenu:[dish(["Carrots","500 g"],["Carrot","1 can"])],savedDesserts:[],fullyStocked:new Set(),runningLow:new Set(),restock:new Set()};
  const without = deriveGroceryLists(base);
  assert.equal(without.derivedGroceryList[0].needed_amount,"500 g + 1 can");
  const review = deriveGroceryLists({...base,pantryEntries:[entry("Carrot",0.2,"kg")]});
  assert.equal(review.checkPantryList[0].needed_amount,"500 g + 1 can");
  const shortage = deriveGroceryLists({...base,weeklyMenu:[dish(["Carrots","200 g"]),dish(["Carrot","0.3 kg"])],pantryEntries:[entry("Carrots",200)]});
  assert.equal(shortage.derivedGroceryList[0].shortage_amount,"0.3 kg");
});

test("P05 boundary: nominal servings and a stock evaluation create no leftovers", () => {
  const stock = [entry("Carrots",100)];
  const dinner = {...dish(["Carrots","100 g"]),servings:2};
  assert.deepEqual(fitPantryPlan([dinner,dinner],[],inventory(...stock)).meals,[dinner]);
  assert.equal(stock[0].quantity,100);
});
