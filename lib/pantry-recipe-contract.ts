import {z} from "zod";
import {preparationIssue} from "./pantry-preparation.ts";
import {fitPantryPlan,type PantryPlanInput} from "./pantry-plan-quantities.ts";
import {ingredientKey,parseQuantity,convertQuantity} from "./ingredient-quantity.ts";

type Ingredient={name:string;amount:string};
export const pantryActionSchema=z.object({
  prep_time_minutes:z.number().int().min(1).max(240),
  actions:z.array(z.object({action:z.enum(["chop","heat","saute","mix","simmer","rest","serve"]),ingredientIds:z.array(z.number().int().min(0)).min(1).max(40),minutes:z.number().int().min(0).max(120)}).strict()).min(3).max(20),
}).strict();
export type PantryActions=z.infer<typeof pantryActionSchema>;
const role=(name:string)=>{
  const key=ingredientKey(name);
  if(["carrot","onion"].includes(key))return "base";
  if(key==="garlic")return "garlic";
  if(key==="tomato")return "tomato";
  if(/^(?:cooked (?:chickpea|black bean)|canned (?:chickpea|black bean) drained)$/.test(key))return "legume";
  if(key==="olive oil")return "oil";
  if(key==="water")return "water";
  if(["salt","black pepper"].includes(key))return "seasoning";
  return "unsupported";
};
// One authoritative stage/ID/timing specification for prompting and validation.
// The model chooses bounded durations, never ingredient allocation or prose.
export function pantryCookingStages(ingredients:Ingredient[]){
  const stage=(action:PantryActions["actions"][number]["action"],roles:string[],minMinutes:number,maxMinutes:number)=>({action,ingredientIds:ingredients.flatMap((i,index)=>roles.includes(role(i.name))?[index]:[]),minMinutes,maxMinutes});
  const all=["base","garlic","tomato","legume","water","seasoning","oil"];
  return [stage("chop",["base","garlic","tomato"],5,12),stage("heat",["oil"],1,2),stage("saute",["base","oil"],8,12),stage("saute",["garlic","base","oil"],1,2),stage("mix",["tomato","legume","water","seasoning"],1,2),stage("simmer",all,15,20),stage("serve",all,1,2)];
}
// Initial practical scope: a small stovetop vegetable/cooked-legume stew.
// Raw proteins, dry grains/legumes and unreviewed techniques fail before AI.
export function pantryCookingScopeProblems(ingredients:Ingredient[],servings:number,maximum:number,equipment:string[]){
  const errors:string[]=[];
  if(servings<1||servings>4)errors.push("This initial cooking method supports one to four servings.");
  if(maximum<37)errors.push("The reviewed stew sequence needs at least 37 minutes; do not compress it.");
  if(!equipment.includes("Stovetop"))errors.push("This method needs a stovetop, saucepan, lid, knife and chopping board.");
  if(ingredients.some(i=>role(i.name)==="unsupported"))errors.push("This meal uses an unsupported cooking ingredient or technique. Dry rice needs a separately verified product-specific hydration method; no generic dry/cooked conversion or water ratio is assumed.");
  if(["carrot","onion","tomato","garlic","olive oil","water"].some(key=>!ingredients.some(i=>ingredientKey(i.name)===key)))errors.push("This initial stew method requires its measured carrots, onion, tomato, garlic, olive oil and water; missing ingredients are not invented.");
  if(ingredients.some(i=>!!preparationIssue(i.name)))errors.push("Preparation form is unresolved.");
  const total=(r:string,unit:string)=>ingredients.filter(i=>role(i.name)===r).reduce((n,i)=>{const q=parseQuantity(i.amount),v=q?convertQuantity(q,unit):null;return v===null?NaN:n+v;},0);
  const water=total("water","cup"),beans=total("legume","cup"),oil=total("oil","tbsp"),base=total("base","each"),tomatoes=total("tomato","each"),garlic=total("garlic","clove");
  if(!(water>=.5*servings&&water<=1.5*servings&&beans>=.5*servings&&beans<=1.5*servings&&oil>0&&oil<=servings&&base>=1&&base<=2*servings&&tomatoes>=1&&tomatoes<=2*servings&&garlic>0&&garlic<=2*servings))errors.push("The measured stew portions, hydration or preparation load are outside this initial method. No density or yield conversion was used.");
  for(const i of ingredients.filter(i=>role(i.name)==="seasoning")){const q=parseQuantity(i.amount),tsp=q?convertQuantity(q,"tsp"):null;if(tsp===null||tsp>servings*.5)errors.push("Seasoning amount needs review for this method.");}
  return errors;
}
export function pantryRecipeProblems(value:PantryActions,ingredients:Ingredient[],maximum:number,equipment:string[]) {
  const errors:string[]=[];
  if(value.prep_time_minutes>maximum||value.actions.reduce((n,a)=>n+a.minutes,0)+5>value.prep_time_minutes)errors.push("Elapsed preparation must include all stages and five minutes for bringing the liquid to a simmer, within the selected limit.");
  if(value.actions.at(-1)?.action!=="serve")errors.push("Finish by serving the meal.");
  const used=new Set<number>();
  const stages=pantryCookingStages(ingredients),expected=stages.map(s=>s.action);
  if(JSON.stringify(value.actions.map(a=>a.action))!==JSON.stringify(expected))errors.push("Use the reviewed sequence: prepare produce, warm oil, soften onion/carrot, briefly cook garlic, add remaining measured stew ingredients, simmer, serve.");
  value.actions.forEach((step,index)=>{
    const required=stages[index];
    if(!required||JSON.stringify([...step.ingredientIds].sort((a,b)=>a-b))!==JSON.stringify(required.ingredientIds))errors.push("Ingredient allocation does not match the reviewed cooking stage; do not add the same quantity twice.");
    if(!required||step.minutes<required.minMinutes||step.minutes>required.maxMinutes)errors.push("Cooking-stage timing is outside the reviewed range.");
  });
  for(const step of value.actions){
    if(new Set(step.ingredientIds).size!==step.ingredientIds.length||step.ingredientIds.some(i=>!ingredients[i])){errors.push("Unknown or repeated ingredient reference.");continue;}
    const names=step.ingredientIds.map(i=>ingredients[i].name);
    if(["heat","saute","simmer"].includes(step.action)&&!equipment.includes("Stovetop"))errors.push("Stovetop is required.");
    if(["chop","mix","serve"].includes(step.action)&&step.minutes>30)errors.push("Preparation action timing needs review.");
    if(step.action==="chop"&&names.some(n=>!["base","tomato","garlic"].includes(role(n))))errors.push("Unsupported chopping instruction.");
    if(["saute","mix","simmer"].includes(step.action))step.ingredientIds.forEach(i=>used.add(i));
  }
  if(ingredients.some((_,i)=>!used.has(i)))errors.push("Every listed ingredient must be used in the meal, not an extra side.");
  if(ingredients.some(i=>!!preparationIssue(i.name)))errors.push("Preparation form is unresolved or unsupported.");
  return [...new Set(errors)];
}
export function renderPantryActions(value:PantryActions,ingredients:Ingredient[],servings:number){
  // Natural text is fixed to reviewed stage semantics, never model prose.
  const describe=(roles:string[])=>ingredients.filter(i=>roles.includes(role(i.name))).map(i=>`${i.amount} ${i.name}`).join(", ");
  const t=value.actions.map(a=>a.minutes);
  return [
    `Prepare the listed produce (${describe(["base","garlic","tomato"])}): scrub the carrots and dice them small; peel and dice the onions; peel and mince the garlic; chop the tomatoes. Keep the prepared ingredients separate and retain their entire measured amounts. Allow ${t[0]} minutes.`,
    `Put all ${describe(["oil"])} in a saucepan. Warm over medium heat for ${t[1]} minute(s), without smoking. This is the only oil addition.`,
    `Add the measured carrots and onions to that same oil. Cook over medium heat for ${t[2]} minutes, stirring, until the onion softens and the carrot begins to soften. Do not add more oil.`,
    `Reduce to medium-low. Stir the measured garlic into the same vegetables for ${t[3]} minute(s), until fragrant; do not brown or burn it.`,
    `Add ${describe(["tomato","legume","water","seasoning"])}. Stir for ${t[4]} minute(s). These are the remaining measured ingredients, each added once; the legumes are already cooked, never dried substitutes.`,
    `Bring the mixture to a gentle bubbling simmer over medium heat, then reduce to low and partially cover. Simmer for ${t[5]} minutes, stirring occasionally, until carrots are tender. Check reheated cooked legumes/stew in several places with a food thermometer: at least 165°F/74°C. Timing alone is not a doneness or safe-storage check. Use only properly stored cooked legumes; uncertain handling cannot be repaired by reheating. If the measured liquid runs out or doneness is not reached within the plan's time, stop and review the meal rather than adding unlisted liquid or serving it underdone.`,
    `Turn off the heat. Divide the entire stew into ${servings} portions, allowing ${t[6]} minute(s) to serve. No additional sides, sauces or garnishes are included.`,
  ];
}
export function pantryRecipeStockProblems(ingredients:Ingredient[],inventory:PantryPlanInput){
  return fitPantryPlan([{ingredients}],[],inventory).omitted;
}
export function quantifiedPantryProse(name:string,ingredients:Ingredient[],servings:number){
  const style=/stir.fry|skillet|stew|soup|pilaf|ragout|salad|pasta/i.exec(name)?.[0].toLowerCase()??"dinner";
  const title=ingredients.slice(0,2).map(i=>i.name).join(" and ")+" "+style;
  return {name:title,description:`${servings} portions using ${ingredients.map(i=>i.name).join(", ")}. All required amounts are listed; no additional side is included.`,notes:"Use only the listed quantities and confirmed preparation forms. Recheck pantry amounts before cooking."};
}
