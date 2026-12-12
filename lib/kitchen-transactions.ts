import { InventoryError, type InventoryState, type StockChange } from "./inventory-transactions.ts";
import { needsMeasuredForm, readIngredientIdentity } from "./ingredient-identity.ts";
import { convertQuantity, isPackageUnit, measuredUnit, normalizeUnit, parseIngredient, parseQuantity } from "./ingredient-quantity.ts";
import type { PantryEntry } from "./pantry.ts";

export const usageSources = ["pantry", "untracked", "unused", "water"] as const;
export const storageMethods = ["refrigerated", "frozen", "unknown"] as const;
export type KitchenRecipe = {
  version: string; name: string; servings: number; verified: boolean; pantryOnly: boolean;
  ingredients: {name:string;amount:string}[]; originalDiet: string; avoid: string; occurrence?: string;
};
export type ActualUse = {index:number; source:typeof usageSources[number]; quantity?:number; unit?:string};
export type CookCommand = {
  kind:"cook"; session:string; recipe:KitchenRecipe; usage:ActualUse[];
  yield:{prepared:number;eaten:number;stored:number;discarded:number};
  preparedAt:string; storage?:typeof storageMethods[number]; promptlyStored:boolean;
};
export type LeftoverCommand = {kind:"leftover"; batch:string; action:"eat"|"discard"|"correct"; portions:number};
export type PreparedBatch = {
  id:string; recipeVersion:string; name:string; verified:boolean; ingredients:string[];
  originalDiet:string; avoid:string; prepared:number; initialStored:number; remaining:number;
  preparedAt:string; storage:typeof storageMethods[number]; promptlyStored:boolean;
};
export type KitchenHistory = {batches:PreparedBatch[]; completed:string[]; sessions:string[]};
export type BatchChange = {before:PreparedBatch|null;after:PreparedBatch};
export const emptyKitchen = ():KitchenHistory => ({batches:[],completed:[],sessions:[]});
function invalid(message:string):never {throw new InventoryError(message);}
const stale = (message:string):never => {throw new InventoryError(message,"stale");};
const DAY=86_400_000;
export const leftoversStorageSource = "https://ask.fsis.usda.gov/article/How-do-I-handle-leftovers-safely";
export const leftoversReheatingSource = "https://ask.fsis.usda.gov/article/What-methods-of-reheating-food-are-safe";

export function supportedRecipeServings(recipe:KitchenRecipe, intended:number) {
  return intended===recipe.servings;
}

export function portionBalance(yieldData:CookCommand["yield"]) {
  const {prepared,eaten,stored,discarded}=yieldData;
  if (![prepared,eaten,stored,discarded].every(n=>Number.isInteger(n)&&n>=0&&n<=100) || !prepared || eaten+stored+discarded>prepared)
    invalid("Enter whole portions. Eaten, stored and discarded portions cannot exceed the prepared yield.");
  return prepared-eaten-stored-discarded;
}

export function plannedUse(name:string,amount:string):{name:string;quantity?:number;unit?:string;review:boolean} {
  const [parsed,other]=parseIngredient(name,amount);
  const value=parsed && parseQuantity(parsed.amount);
  return {name:parsed?.name ?? name,quantity:value?.value,unit:value ? value.unit || "each" : undefined,
    review:!parsed || !!other || parsed.reviewRequired || !readIngredientIdentity(parsed.name)};
}

export function leftoverStorageHold(batch:PreparedBatch, now=Date.now()) {
  if (!batch.remaining) return "No portions remain.";
  if (!batch.promptlyStored || batch.storage==="unknown") return "Storage conditions are uncertain. MealCaddie cannot recommend eating this batch.";
  const age=now-Date.parse(batch.preparedAt);
  if(!Number.isFinite(age)||age<0) return "Check when this batch was prepared before using it.";
  if(batch.storage==="refrigerated" && age>=3*DAY) return "This batch is outside MealCaddie’s three-day refrigerated review window.";
  if(batch.storage==="frozen" && age>=90*DAY) return "This batch is outside MealCaddie’s 90-day frozen review window.";
  return "";
}

export function cookingDeductions(entries:readonly PantryEntry[], command:CookCommand):StockChange[] {
  if (command.usage.length!==command.recipe.ingredients.length || !command.usage.length) invalid("Review every listed ingredient.");
  const identities=new Set<number>();
  const changes=new Map<string,{before:PantryEntry;after:PantryEntry}>();
  for (const amount of command.usage) {
    const ingredient=command.recipe.ingredients[amount.index];
    if (!ingredient || identities.has(amount.index)) invalid("Each recipe ingredient needs one actual-use entry.");
    identities.add(amount.index);
    const planned=plannedUse(ingredient.name,ingredient.amount);
    if(amount.source==="unused") {
      if(amount.quantity!==undefined || amount.unit!==undefined) invalid("Mark an unused ingredient without entering a quantity.");
      continue;
    }
    const identity=readIngredientIdentity(planned.name);
    if(amount.source==="water") {
      if(identity?.key!=="water" || !planned.quantity || amount.unit!==planned.unit || amount.quantity!==planned.quantity)
        invalid("Only use the listed tap water amount for this review option.");
      continue;
    }
    const {quantity,unit}=amount;
    if(quantity===undefined || !Number.isFinite(quantity) || quantity<0.000001 || quantity>1_000_000 || !unit)
      invalid(`Enter the actual amount used for ${planned.name}.`);
    if(amount.source==="untracked") {
      if(command.recipe.pantryOnly) invalid("Pantry Only use must come from measured and compatible Pantry stock.");
      if(!measuredUnit(unit)&&!isPackageUnit(unit))invalid(`Choose a supported unit for ${planned.name}.`);
      continue;
    }
    if(amount.source!=="pantry") invalid("Choose a supported source for the ingredient you used.");
    if (!identity || planned.review || needsMeasuredForm(planned.name) || isPackageUnit(unit))
      invalid(`Clarify the form and measured unit for ${planned.name} in Pantry.`);
    if(planned.unit && convertQuantity({value:quantity,unit},planned.unit)===null)
      invalid(`Use a compatible measurement for ${planned.name}. Package size and preparation yield cannot be inferred.`);
    const matches=entries.filter(entry=>readIngredientIdentity(entry.name)?.key===identity.key);
    if(matches.length!==1) invalid(`Review matching Pantry stock for ${planned.name}. No deduction was made.`);
    const before=matches[0];
    const previous=changes.get(identity.key)?.after ?? before;
    if(previous.quantity===undefined || previous.unit===undefined || previous.status==="restock") invalid(`Measure existing ${planned.name} in Pantry first.`);
    const converted=convertQuantity({value:quantity,unit},normalizeUnit(previous.unit));
    if(converted===null) invalid(`The Pantry unit for ${planned.name} is incompatible with the amount used.`);
    const available=previous.quantity;
    if(converted-available>Math.max(converted,available)*Number.EPSILON*4)
      invalid(`There is not enough measured ${planned.name}. Remeasure it in Pantry or review its source.`);
    const remaining=Number(Math.max(0,available-converted).toFixed(8));
    changes.set(identity.key,{before,after:{...previous,quantity:remaining}});
  }
  return [...changes.values()];
}

export function prepareKitchenOperation(state:InventoryState, id:string, command:CookCommand|LeftoverCommand, at:string) {
  const kitchen=state.kitchen ?? emptyKitchen();
  if (command.kind==="leftover") {
    const batch=kitchen.batches.find(item=>item.id===command.batch);
    if (!batch) return invalid("This prepared batch could not be found.");
    if (!Number.isInteger(command.portions)||command.portions<1||command.portions>batch.remaining) return invalid("Enter a whole number of portions still present in this batch.");
    if (command.action==="eat") {
      const blocked=leftoverStorageHold(batch,Date.parse(at));
      if (blocked) return invalid(blocked);
    }
    const after={...batch,remaining:batch.remaining-command.portions};
    return {changes:[],batch:{before:batch,after},kitchen:{...kitchen,batches:kitchen.batches.map(item=>item.id===batch.id ? after : item)}};
  }
  if(kitchen.sessions.includes(command.session) || command.recipe.occurrence && kitchen.completed.includes(command.recipe.occurrence))
    return stale("This cooking session or scheduled meal was already recorded. Start a separate session for another batch.");
  portionBalance(command.yield);
  const elapsed=Date.parse(at)-Date.parse(command.preparedAt);
  if(!Number.isFinite(elapsed)||elapsed<0||elapsed>7*DAY) return invalid("Enter when you prepared this batch, within the last seven days.");
  if(command.yield.stored>0 && !command.storage) return invalid("Choose the storage method, or mark it unknown.");
  if(command.yield.stored===0 && (command.storage || command.promptlyStored))return invalid("Storage details are for portions you set aside.");
  if(command.storage==="unknown" && command.promptlyStored)return invalid("Confirm the storage method before confirming prompt chilling.");
  const changes=cookingDeductions(state.entries,command);
  const batch:PreparedBatch|null=command.yield.stored && command.storage ? {
    id,recipeVersion:command.recipe.version,name:command.recipe.name,verified:command.recipe.verified,
    ingredients:command.recipe.ingredients.map(i=>plannedUse(i.name,i.amount).name),
    originalDiet:command.recipe.originalDiet,avoid:command.recipe.avoid,prepared:command.yield.prepared,initialStored:command.yield.stored,
    remaining:command.yield.stored,preparedAt:command.preparedAt,storage:command.storage,promptlyStored:command.promptlyStored,
  } : null;
  return {changes,batch:batch ? {before:null,after:batch} : undefined,kitchen:{
    batches:batch ? [batch,...kitchen.batches] : kitchen.batches,
    completed:command.recipe.occurrence ? [command.recipe.occurrence,...kitchen.completed] : kitchen.completed,
    sessions:[command.session,...kitchen.sessions],
  }};
}
