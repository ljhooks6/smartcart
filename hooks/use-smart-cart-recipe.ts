"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getMealRequestHeaders } from "../lib/meal-request-headers";
import { getRecipeSourceKey, recipeSourceFields, type RecipeSourceMetadata } from "../lib/recipe-ingredients";
import { normalizeRecipe, normalizeSavedRecipes, recipeStorageKey, rememberRecipe, type GuidedCook } from "../lib/recipe-progress";
import { loadStoredJson, saveStoredJson } from "../lib/smart-cart-persistence";
import { pantryCloudPayload, type PantryEntry } from "../lib/pantry";

type IngredientItem = {
  name: string;
  amount: string;
  price?: number;
};

type MealPlanItem = RecipeSourceMetadata & {
  user_id: string;
  day: string;
  name: string;
  servings: number;
  notes: string;
  description?: string;
  dietaryRestrictions?: string;
  ingredients?: IngredientItem[];
  imageUrl?: string;
  instructions?: string[];
};

type GeneratedDessert = RecipeSourceMetadata & {
  title: string;
  description: string;
  ingredients: IngredientItem[];
  imageUrl?: string;
  servings?: number;
  dietaryRestrictions?: string;
};

type RecipeResponse = {
  title: string;
  prep_time_minutes: number;
  ingredients: string[];
  steps: string[];
  instructionProof?: string;
  guided?: GuidedCook;
};

type UseSmartCartRecipeArgs = {
  householdSize: number;
  userId: string;
  diet: string;
  avoidIngredients: string;
  availableEquipment: string[];
  pantryEntries?: PantryEntry[];
};

const safeTrim = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const emptyPantry: PantryEntry[] = [];

export function useSmartCartRecipe({ householdSize, userId, diet, avoidIngredients, availableEquipment, pantryEntries = emptyPantry }: UseSmartCartRecipeArgs) {
  const [recipeCache, setRecipeCache] = useState<Record<string, RecipeResponse>>({});
  const recipeSources = useRef<Record<string, string>>({});
  const [activeRecipeMeal, setActiveRecipeMeal] = useState<MealPlanItem | null>(null);
  const [recipeError, setRecipeError] = useState<string | null>(null);
  const [recipeLoadingMeal, setRecipeLoadingMeal] = useState<string | null>(null);
  const [checkedSource,setCheckedSource]=useState<string|null>(null);
  const [checkedOwner,setCheckedOwner]=useState<string|null>(null);
  const [checkedPantry,setCheckedPantry]=useState<PantryEntry[] | null>(null);
  const currentOwner=useRef(userId);currentOwner.current=userId;
  const currentPantry=useRef(pantryEntries);currentPantry.current=pantryEntries;
  const cacheOwner=useRef(userId);
  const requests=useRef(new Set<string>());

  // A recipe generated under different restrictions must not bypass new checks.
  const preferenceKey = JSON.stringify(["food-quality-v2", diet, avoidIngredients, availableEquipment]);
  const pantryPayload = useMemo(() => pantryCloudPayload(pantryEntries), [pantryEntries]);
  const sourceFor = useCallback((meal: MealPlanItem) => `${getRecipeSourceKey(meal)}::${preferenceKey}`, [preferenceKey]);
  const activeRecipe = useMemo(
    () => (activeRecipeMeal && checkedOwner===userId && checkedSource === sourceFor(activeRecipeMeal) &&
      (activeRecipeMeal.recipeMode !== "pantry-only" || checkedPantry === pantryEntries) &&
      recipeSources.current[activeRecipeMeal.name] === sourceFor(activeRecipeMeal)
      ? recipeCache[activeRecipeMeal.name]
      : undefined),
    [activeRecipeMeal, recipeCache, sourceFor,checkedSource,checkedOwner,userId,checkedPantry,pantryEntries],
  );

  async function fetchRecipeForMeal(meal: MealPlanItem) {
    setCheckedSource(null);
    const expectedOwner=userId;
    if(meal.user_id&&meal.user_id!==expectedOwner){setRecipeError("Your account changed. Reopen this meal from your current account.");return null;}
    const sourceKey = sourceFor(meal);
    const storageKey = recipeStorageKey(userId);
    const remembered = normalizeSavedRecipes(loadStoredJson(storageKey)).find(item => item.source === sourceKey);
    const cached=cacheOwner.current===expectedOwner&&recipeCache[meal.name]&&recipeSources.current[meal.name]===sourceKey;
    const checkVersion=++requestVersion.current;
    const payload = { ...recipeSourceFields(meal), diet, avoidIngredients, availableEquipment,
      originalDietaryRestrictions: meal.dietaryRestrictions,
      pantryInventory: meal.recipeMode === "pantry-only" ? pantryPayload : undefined };
    const legacySaved = !meal.recipeMode && !meal.recipeProof && meal.instructions?.length && meal.ingredients?.length
      ? normalizeRecipe({ title: meal.name, prep_time_minutes: 0, ingredients: meal.ingredients.map(i => `${i.amount} ${i.name}`.trim()), steps: meal.instructions })
      : null;
    const checkedRecipe = cached ? recipeCache[meal.name] : remembered?.recipe ?? legacySaved;
    // An owner/current restriction check also runs before showing cached instructions.
    if(checkedRecipe)try {
      const check=await fetch("/api/get-recipe",{method:"POST",headers:await getMealRequestHeaders(userId||undefined),body:JSON.stringify({...payload,verifyHouseholdOnly:true,cachedRecipe:checkedRecipe,instructionProof:checkedRecipe.instructionProof})});
      const checked=await check.json();
      if(checkVersion!==requestVersion.current||currentOwner.current!==expectedOwner||(meal.recipeMode==="pantry-only"&&currentPantry.current!==pantryEntries))return null;
      if(!check.ok||!checked.verified){
        if(checked.code === "RECIPE_CACHE_UNVERIFIED"){
          saveStoredJson(storageKey, normalizeSavedRecipes(loadStoredJson(storageKey)).filter(item => item.source !== sourceKey));
          delete recipeSources.current[meal.name];
        }
        setRecipeError(checked.error||"Your current kitchen restrictions could not be checked.");setRecipeLoadingMeal(null);return null;
      }
      setCheckedSource(sourceKey);
      setCheckedOwner(expectedOwner);
      setCheckedPantry(pantryEntries);
    }catch{if(checkVersion===requestVersion.current)setRecipeError("Your current kitchen restrictions could not be checked. Saved content is unchanged.");return null;}
    if (cached) {
      setRecipeError(null);
      setRecipeLoadingMeal(null);
      return recipeCache[meal.name];
    }

    if (checkedRecipe) {
      setRecipeError(null);
      setRecipeLoadingMeal(null);
      recipeSources.current[meal.name] = sourceKey;
      cacheOwner.current=expectedOwner;
      setRecipeCache(current => ({ ...current, [meal.name]: checkedRecipe }));
      return checkedRecipe;
    }

    const version = ++requestVersion.current;
    setRecipeError(null);
    setRecipeLoadingMeal(meal.name);

    try {
      const response = await fetch("/api/get-recipe", {
        method: "POST",
        headers: await getMealRequestHeaders(userId || undefined),
        body: JSON.stringify(payload),
      });

      const data = (await response.json()) as RecipeResponse & { error?: string };
      if (version !== requestVersion.current||currentOwner.current!==expectedOwner||(meal.recipeMode==="pantry-only"&&currentPantry.current!==pantryEntries)) return null;

      if (!response.ok) {
        setRecipeError(`Error ${response.status}: ${data.error || "Request failed."}`);
        return null;
      }

      const recipeData = normalizeRecipe({
        title: data.title,
        prep_time_minutes: data.prep_time_minutes,
        ingredients: data.ingredients,
        steps: data.steps,
        instructionProof: data.instructionProof,
        guided: data.guided,
      });
      if (!recipeData) { setRecipeError("This recipe was incomplete. Please close it and try again."); return null; }

      saveStoredJson(storageKey, rememberRecipe(normalizeSavedRecipes(loadStoredJson(storageKey)), { source: sourceKey, recipe: recipeData, progress: { ingredients: [], steps: [] } }));

      recipeSources.current[meal.name] = sourceKey;
      setCheckedSource(sourceKey);
      setCheckedOwner(expectedOwner);
      setCheckedPantry(pantryEntries);
      cacheOwner.current=expectedOwner;
      setRecipeCache((current) => ({
        ...current,
        [meal.name]: recipeData,
      }));

      return recipeData;
    } catch (error) {
      if (version === requestVersion.current) setRecipeError(error instanceof Error ? error.message : "Failed to fetch recipe.");
      return null;
    } finally {
      if (version === requestVersion.current) setRecipeLoadingMeal(null);
    }
  }

  async function handleGetRecipe(meal: MealPlanItem) {
    const key=JSON.stringify([userId,sourceFor(meal)]);
    if(requests.current.has(key))return;
    requests.current.add(key);
    requestVersion.current += 1;
    setActiveRecipeMeal(meal);
    try { await fetchRecipeForMeal(meal); } finally { requests.current.delete(key); }
  }

  async function handleGetDessertRecipe(dessert: GeneratedDessert, index: number) {
    const dessertMeal: MealPlanItem = {
      user_id: safeTrim(userId),
      day: `Sweet Treat ${index + 1}`,
      name: dessert.title,
      servings: dessert.servings ?? (householdSize || 2),
      notes: dessert.description,
      dietaryRestrictions: dessert.dietaryRestrictions,
      ingredients: dessert.ingredients,
      imageUrl: dessert.imageUrl,
      recipeMode: dessert.recipeMode,
      recipeProof: dessert.recipeProof,
    };

    await handleGetRecipe(dessertMeal);
  }

  function closeRecipeModal() {
    requestVersion.current += 1;
    setActiveRecipeMeal(null);
    setRecipeError(null);
    setRecipeLoadingMeal(null);
  }

  const requestVersion = useRef(0);
  const resetRecipeState = useCallback(() => {
    setCheckedSource(null);
    setCheckedOwner(null);
    cacheOwner.current=currentOwner.current;
    requestVersion.current += 1;
    recipeSources.current = {};
    setRecipeCache({});
    setActiveRecipeMeal(null);
    setRecipeError(null);
    setRecipeLoadingMeal(null);
  }, []);

  useEffect(() => { resetRecipeState(); return () => { requestVersion.current += 1; }; }, [userId, preferenceKey, resetRecipeState]);

  return {
    activeRecipe,
    activeRecipeMeal,
    closeRecipeModal,
    handleGetDessertRecipe,
    handleGetRecipe,
    recipeCache,
    recipeError,
    recipeLoadingMeal,
    resetRecipeState,
    setActiveRecipeMeal,
  };
}
