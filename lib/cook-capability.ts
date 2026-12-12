import { readIngredientIdentity } from "./ingredient-identity.ts";
import { convertQuantity, parseIngredient, parseQuantity } from "./ingredient-quantity.ts";

export const cookMethodIds = ["legume-stew-v1", "legume-skillet-v1", "canned-legume-salad-v1", "fruit-cups-v1"] as const;
export type CookMethodId = typeof cookMethodIds[number];
type Ingredient = { name: string; amount: string };
type Group = "carrot" | "onion" | "garlic" | "tomato" | "cucumber" | "legume" | "oil" | "water" | "salt" | "pepper" | "fruit";
type Stage = { title: string; minutes: number; ingredientIds: number[]; instruction: string };
type Method = { label: string; prep: number; heat: number; hot: boolean; bounds: Partial<Record<Group, [string, number, number]>> };

// Bounds run per serving, except the absolute 1–4 serving capacity below.
// Timings are planning allowances. Instructions require observable checks.
const seasoning: Method["bounds"] = { salt: ["tsp", 0, .25], pepper: ["tsp", 0, .25], oil: ["tbsp", .25, 1] };
const methods: Record<CookMethodId, Method> = {
  "legume-stew-v1": {
    label: "Stovetop legume stew", prep: 12, heat: 32, hot: true,
    bounds: { carrot: ["each", .25, 1.25], onion: ["each", .25, 1], tomato: ["each", .25, 2], garlic: ["clove", .25, 2],
      legume: ["cup", .5, 1.25], water: ["cup", .5, 1.5], ...seasoning },
  },
  "legume-skillet-v1": {
    label: "Vegetable and legume skillet", prep: 10, heat: 21, hot: true,
    bounds: { carrot: ["each", .25, 1], onion: ["each", .25, .75], tomato: ["each", .25, 1], garlic: ["clove", 0, 2],
      legume: ["cup", .5, 1], water: ["tbsp", 1, 3], ...seasoning },
  },
  "canned-legume-salad-v1": {
    label: "No-cook legume salad", prep: 15, heat: 0, hot: false,
    bounds: { cucumber: ["each", .25, 1], tomato: ["each", .25, 1.5], onion: ["each", 0, .25], legume: ["cup", .5, 1.25], ...seasoning },
  },
  "fruit-cups-v1": {
    label: "Fresh fruit cups", prep: 9, heat: 0, hot: false,
    bounds: { fruit: ["each", .5, 1.5] },
  },
};

function groupOf(name: string): Group | undefined {
  const ingredient = readIngredientIdentity(name);
  if (!ingredient) return;
  const key = ingredient.key;
  if (/^(?:cooked (?:chickpea|black bean)|canned (?:chickpea|black bean) drained)$/.test(key)) return "legume";
  if (key === "olive oil") return "oil";
  if (key === "black pepper") return "pepper";
  if (key === "apple" || key === "banana") return "fruit";
  if (["carrot", "onion", "garlic", "tomato", "cucumber", "water", "salt"].includes(key)) return key as Group;
}

const stopHeating = "If the measured liquid runs out or the doneness checks cannot be met, stop and review the meal. Do not serve food that has not met those checks.";
const hotSafety = "Use appropriately stored, already-cooked legumes. Check several spots with a food thermometer and heat through to 165°F/74°C before serving.";
const washProduce = "Wash hands and use clean tools. Rinse the produce under running water before cutting. The rinse water is discarded.";

export function cookMethodGuidance() {
  return `Use one exact cookMethod per Pantry Only dinner. ${cookMethodIds.map(id => {
    const method=methods[id];
    const bounds=Object.entries(method.bounds).map(([group,[unit,min,max]])=>`${group} ${min}–${max} ${unit} per serving`).join(", ");
    return `${id} (${method.prep+method.heat} minutes, 1–4 servings, ${method.hot?"stovetop and food thermometer":id==="fruit-cups-v1"?"no heat; apple and banana only, dessert only":"no heat; only freshly opened commercial canned/drained chickpeas or black beans"}): ${bounds}`;
  }).join(". ")}. Legumes are already cooked or commercial canned and drained. Use plain carrots, onions, tomatoes, garlic and cucumber exactly as allowed by the chosen method. Use only ingredients and forms in the measured list. Do not use dry rice, grains, meat, dry beans, frozen or unidentified forms. Never invent a hydration ratio or change the method to force a match. Provide fewer distinct dinners or treats if needed.`;
}

export function legacyPantryCookMethod(title: string): CookMethodId | undefined {
  return /\b(?:stew|ragout)\b/i.test(title) ? "legume-stew-v1" : undefined;
}

export function cookCapability(input: { method?: string; ingredients: readonly Ingredient[]; servings: number; equipment: readonly string[]; maximumMinutes: number }) {
  const fail = (code: "method" | "form" | "quantity" | "equipment" | "time" | "servings", detail: string) => ({ ready: false as const, code, detail });
  const methodId = cookMethodIds.find(id=>id===input.method);
  if (!methodId) return fail("method", "Choose a supported stew, vegetable and legume skillet, no-cook legume salad or fresh fruit cup.");
  const method = methods[methodId];
  if (!Number.isInteger(input.servings) || input.servings < 1 || input.servings > 4) return fail("servings", "This method supports 1–4 servings. Start a new plan to recheck a different number.");
  if (method.hot && !input.equipment.includes("Stovetop")) return fail("equipment", "This method needs a stovetop, the pan listed in the steps, and a food thermometer.");
  const time = method.prep + method.heat;
  if (!Number.isFinite(input.maximumMinutes) || time > input.maximumMinutes) return fail("time", `Allow at least ${time} minutes for this method.`);
  const totals = new Map<Group, number>();
  const groups: Group[] = [];
  const identity = new Set<string>();
  for (const item of input.ingredients) {
    const [parsed, extra] = parseIngredient(item.name,item.amount);
    const key = readIngredientIdentity(item.name)?.key;
    const group = groupOf(item.name);
    const bound = group && method.bounds[group];
    if (!key || !group || !bound || !parsed || extra || parsed.reviewRequired ||
        methodId === "canned-legume-salad-v1" && group === "legume" && !key.startsWith("canned ")) {
      return fail("form", "This ingredient or preparation form is outside the method. Dry grains require verified product directions and are currently unsupported.");
    }
    if (identity.has(key)) return fail("quantity", "List each measured ingredient once in the recipe.");
    identity.add(key);
    const amount = parseQuantity(parsed.amount);
    const converted = amount && convertQuantity(amount,bound[0]);
    if (converted === null || converted <= 0) return fail("quantity", "Use positive amounts in compatible units. Package contents and preparation yields cannot be inferred.");
    totals.set(group,(totals.get(group) ?? 0)+converted);
    groups.push(group);
  }
  for (const [key,[,min,max]] of Object.entries(method.bounds)) {
    const perServing = (totals.get(key as Group) ?? 0)/input.servings;
    if (perServing < min || perServing > max) return fail("quantity", "The required ingredients, liquid, or portion amounts are outside this method's supported range.");
  }
  const steps: Stage[] = [];
  const stage = (title: string, minutes: number, include: Group[], instruction: (items: string)=>string) => {
    const ingredientIds=groups.flatMap((group,index)=>include.includes(group)?[index]:[]);
    const text=ingredientIds.map(index=>`${input.ingredients[index].amount} ${input.ingredients[index].name}`).join(", ");
    steps.push({title,minutes,ingredientIds,instruction:instruction(text)});
  };
  if (methodId === "fruit-cups-v1") {
    stage("Prepare the fruit",8,["fruit"],items=>`${washProduce} Core any listed apples and peel any listed bananas. Cut ${items} into bite-sized pieces.`);
  } else if (methodId === "canned-legume-salad-v1") {
    stage("Prepare the produce", 9, ["tomato","cucumber","onion"], items => `${washProduce} Dice ${items} on a clean board.`);
    stage("Drain and toss", 5, ["legume","oil","salt","pepper"], items => `Use freshly opened commercial ready-to-eat canned legumes from intact cans. Drain before measuring. Toss the chopped produce with ${items}.`);
  } else {
    const stew=methodId==="legume-stew-v1";
    stage("Prepare the produce", method.prep, [], () => `Set out a food thermometer and a ${stew?"lidded saucepan":"wide, lidded skillet"} before starting. ${washProduce} Dice carrots and onion small, dice the tomatoes, and mince garlic if listed. Keep them separate.`);
    stage("Warm the oil", 1, ["oil"], items => `Warm ${items} over medium heat in a ${stew?"lidded saucepan":"wide, lidded skillet"} without letting the oil smoke.`);
    stage("Soften the vegetables", stew?10:8, ["carrot","onion","garlic"], items => `Stir in ${items}, holding the listed garlic until the last minute. Cook and stir until the onion softens and the carrots begin to turn tender. Lower the heat if the pan starts to scorch.`);
    stage("Add the measured ingredients", 2, ["tomato","legume","water","salt","pepper"], items => `Stir in ${items}. Use all the listed amounts here. Do not add an extra side or more cooking liquid.`);
    stage(stew?"Simmer and check":"Cover and check", stew?18:9, [], () =>
      `Bring to a bubbling simmer, then lower the heat. ${stew?"Partially cover and simmer":"Cover and cook gently"}, stirring occasionally, until the carrots are tender. ${hotSafety} ${stopHeating}`);
  }
  stage("Serve",1,[],()=>`Divide the meal into ${input.servings} portions and serve promptly.`);
  const legumes = [...new Set(input.ingredients.filter((_,i)=>groups[i]==="legume").map(item=>/chickpea/i.test(item.name)?"chickpea":"black bean"))].join(" and ");
  const fruit = [...new Set(input.ingredients.map(item=>readIngredientIdentity(item.name)?.key))].join(" and ");
  const subject = legumes ? legumes[0].toUpperCase()+legumes.slice(1) : "";
  const title = methodId==="legume-stew-v1" ? `Tomato and ${legumes} stew` :
    methodId==="legume-skillet-v1" ? `${subject} and carrot skillet` :
      methodId==="canned-legume-salad-v1" ? `Cucumber and ${legumes} salad` : `${fruit[0].toUpperCase()+fruit.slice(1)} cups`;
  return {ready:true as const,methodId,label:method.label,title,prepMinutes:method.prep,cookMinutes:method.heat,totalMinutes:steps.reduce((sum,item)=>sum+item.minutes,0),steps};
}
