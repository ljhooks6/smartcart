"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getMealRequestHeaders } from "../lib/meal-request-headers";
import { getRecipeSourceKey } from "../lib/recipe-ingredients";
import { normalizeRecipe, normalizeSavedRecipes, recipeStorageKey, rememberRecipe } from "../lib/recipe-progress";
import { loadStoredJson, saveStoredJson } from "../lib/smart-cart-persistence";

type IngredientItem = {
  name: string;
  amount: string;
  price?: number;
};

type MealPlanItem = {
  user_id: string;
  day: string;
  name: string;
  servings: number;
  notes: string;
  description?: string;
  dietaryRestrictions?: string;
  ingredients?: IngredientItem[];
  imageUrl?: string;
};

type GeneratedDessert = {
  title: string;
  description: string;
  ingredients: IngredientItem[];
  imageUrl?: string;
};

type RecipeResponse = {
  title: string;
  prep_time_minutes: number;
  ingredients: string[];
  steps: string[];
};

type UseSmartCartRecipeArgs = {
  householdSize: number;
  userId: string;
  diet: string;
  avoidIngredients: string;
  availableEquipment: string[];
};

const safeTrim = (value: unknown) => (typeof value === "string" ? value.trim() : "");

export function useSmartCartRecipe({ householdSize, userId, diet, avoidIngredients, availableEquipment }: UseSmartCartRecipeArgs) {
  const [recipeCache, setRecipeCache] = useState<Record<string, RecipeResponse>>({});
  const recipeSources = useRef<Record<string, string>>({});
  const [activeRecipeMeal, setActiveRecipeMeal] = useState<MealPlanItem | null>(null);
  const [recipeError, setRecipeError] = useState<string | null>(null);
  const [recipeLoadingMeal, setRecipeLoadingMeal] = useState<string | null>(null);
  const [checkedSource,setCheckedSource]=useState<string|null>(null);
  const [checkedOwner,setCheckedOwner]=useState<string|null>(null);
  const currentOwner=useRef(userId);currentOwner.current=userId;
  const cacheOwner=useRef(userId);

  // A recipe generated under different restrictions must not bypass new checks.
  const preferenceKey = JSON.stringify(["food-quality-v2", diet, avoidIngredients, availableEquipment]);
  const sourceFor = useCallback((meal: MealPlanItem) => `${getRecipeSourceKey(meal)}::${preferenceKey}`, [preferenceKey]);
  const activeRecipe = useMemo(
    () => (activeRecipeMeal && checkedOwner===userId && checkedSource === sourceFor(activeRecipeMeal) && recipeSources.current[activeRecipeMeal.name] === sourceFor(activeRecipeMeal)
      ? recipeCache[activeRecipeMeal.name]
      : undefined),
    [activeRecipeMeal, recipeCache, sourceFor,checkedSource,checkedOwner,userId],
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
    // Cached instructions still require a fresh current-household check. This
    // adds no job-retention/provenance requirement to ordinary or Vault recipes.
    if(cached||remembered)try {
      const check=await fetch("/api/get-recipe",{method:"POST",headers:await getMealRequestHeaders(userId||undefined),body:JSON.stringify({verifyHouseholdOnly:true,mealTitle:meal.name,diet,avoidIngredients,availableEquipment,originalDietaryRestrictions:meal.dietaryRestrictions,servings:meal.servings,ingredients:meal.ingredients?.length?meal.ingredients:undefined})});
      const checked=await check.json();
      if(checkVersion!==requestVersion.current||currentOwner.current!==expectedOwner)return null;
      if(!check.ok||!checked.verified){setRecipeError(checked.error||"Your current kitchen restrictions could not be checked.");setRecipeLoadingMeal(null);return null;}
      setCheckedSource(sourceKey);
      setCheckedOwner(expectedOwner);
    }catch{if(checkVersion===requestVersion.current)setRecipeError("Your current kitchen restrictions could not be checked. Saved content is unchanged.");return null;}
    if (cached) {
      setRecipeError(null);
      setRecipeLoadingMeal(null);
      return recipeCache[meal.name];
    }

    if (remembered) {
      setRecipeError(null);
      setRecipeLoadingMeal(null);
      recipeSources.current[meal.name] = sourceKey;
      setRecipeCache(current => ({ ...current, [meal.name]: remembered.recipe }));
      return remembered.recipe;
    }

    const version = ++requestVersion.current;
    setRecipeError(null);
    setRecipeLoadingMeal(meal.name);

    try {
      const response = await fetch("/api/get-recipe", {
        method: "POST",
        headers: await getMealRequestHeaders(userId || undefined),
        body: JSON.stringify({
          mealTitle: meal.name,
          diet, avoidIngredients, availableEquipment,
          mealNotes: meal.description || meal.notes,
          originalDietaryRestrictions: meal.dietaryRestrictions,
          servings: meal.servings,
          ingredients: meal.ingredients?.length ? meal.ingredients : undefined,
        }),
      });

      const data = (await response.json()) as RecipeResponse & { error?: string };
      if (version !== requestVersion.current||currentOwner.current!==expectedOwner) return null;

      if (!response.ok) {
        setRecipeError(`Error ${response.status}: ${data.error || "Request failed."}`);
        return null;
      }

      const recipeData = normalizeRecipe({
        title: data.title,
        prep_time_minutes: data.prep_time_minutes,
        ingredients: data.ingredients,
        steps: data.steps,
      });
      if (!recipeData) { setRecipeError("This recipe was incomplete. Please close it and try again."); return null; }

      saveStoredJson(storageKey, rememberRecipe(normalizeSavedRecipes(loadStoredJson(storageKey)), { source: sourceKey, recipe: recipeData, progress: { ingredients: [], steps: [] } }));

      recipeSources.current[meal.name] = sourceKey;
      setCheckedSource(sourceKey);
      setCheckedOwner(expectedOwner);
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
    requestVersion.current += 1;
    setActiveRecipeMeal(meal);
    await fetchRecipeForMeal(meal);
  }

  async function handleGetDessertRecipe(dessert: GeneratedDessert, index: number) {
    const dessertMeal: MealPlanItem = {
      user_id: safeTrim(userId),
      day: `Sweet Treat ${index + 1}`,
      name: dessert.title,
      servings: householdSize || 2,
      notes: dessert.description,
      ingredients: dessert.ingredients,
      imageUrl: dessert.imageUrl,
    };

    await handleGetRecipe(dessertMeal);
  }

  function closeRecipeModal() {
    setActiveRecipeMeal(null);
    setRecipeError(null);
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
