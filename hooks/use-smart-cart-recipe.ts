"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getMealRequestHeaders } from "../lib/meal-request-headers";
import { getRecipeSourceKey } from "../lib/recipe-ingredients";
import { normalizeRecipe, normalizeSavedRecipes, recipeStorageKey, rememberRecipe } from "../lib/recipe-progress";
import { loadStoredJson, saveStoredJson } from "../lib/smart-cart-persistence";
import type {PantryEntry} from "../lib/pantry";
import {pantryMealMetadata} from "../lib/pantry-meal-metadata";

type IngredientItem = {
  name: string;
  amount: string;
  price?: number;
};

type MealPlanItem = {
  pantryOnly?:boolean;pantryPlanId?:string;generationPlanId?:string;pantryTimeLimit?:number;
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
  servings?:number;
  title: string;
  description: string;
  ingredients: IngredientItem[];
  imageUrl?: string;
};

type RecipeResponse = {
  pantryActions?:unknown;
  title: string;
  prep_time_minutes: number;
  ingredients: string[];
  steps: string[];
};

type UseSmartCartRecipeArgs = {
  pantryEntries?:PantryEntry[];pantryReviewRequired?:boolean;mealSourceMode?:string;
  householdSize: number;
  userId: string;
  diet: string;
  avoidIngredients: string;
  availableEquipment: string[];
};

const safeTrim = (value: unknown) => (typeof value === "string" ? value.trim() : "");

export function useSmartCartRecipe({ householdSize, userId, diet, avoidIngredients, availableEquipment,pantryEntries=[],pantryReviewRequired=false,mealSourceMode }: UseSmartCartRecipeArgs) {
  const [recipeCache, setRecipeCache] = useState<Record<string, RecipeResponse>>({});
  const recipeSources = useRef<Record<string, string>>({});
  const recipeBindings=useRef<Record<string,string>>({});
  const [verifiedSource,setVerifiedSource]=useState<string|null>(null);
  const [activeRecipeMeal, setActiveRecipeMeal] = useState<MealPlanItem | null>(null);
  const [recipeError, setRecipeError] = useState<string | null>(null);
  const [recipeLoadingMeal, setRecipeLoadingMeal] = useState<string | null>(null);

  // A recipe generated under different restrictions must not bypass new checks.
  const preferenceKey = JSON.stringify(["food-quality-v3-server-proof", userId, diet, avoidIngredients, availableEquipment]);
  const sourceFor = useCallback((meal: MealPlanItem) => `${getRecipeSourceKey(meal)}::${preferenceKey}${meal.pantryOnly?JSON.stringify(["pantry-actions-v1",meal.pantryPlanId,meal.pantryTimeLimit,pantryEntries,pantryReviewRequired]):""}`, [preferenceKey,pantryEntries,pantryReviewRequired]);
  const activeRecipe = useMemo(
    () => (activeRecipeMeal && verifiedSource===sourceFor(activeRecipeMeal) && !((activeRecipeMeal.pantryOnly||(activeRecipeMeal.pantryOnly===undefined&&mealSourceMode==="pantry-only"))&&(pantryReviewRequired||!activeRecipeMeal.pantryPlanId||!activeRecipeMeal.pantryTimeLimit)) && recipeSources.current[activeRecipeMeal.name] === sourceFor(activeRecipeMeal)
      ? recipeCache[activeRecipeMeal.name]
      : undefined),
    [activeRecipeMeal, recipeCache, sourceFor,mealSourceMode,pantryReviewRequired,verifiedSource],
  );

  async function fetchRecipeForMeal(meal: MealPlanItem) {
    const only=meal.pantryOnly||(meal.pantryOnly===undefined&&mealSourceMode==="pantry-only");
    setVerifiedSource(null);
    if(only&&(pantryReviewRequired||!meal.pantryPlanId||!meal.pantryTimeLimit)){setRecipeError("Review this plan's pantry quantities and preparation forms before cooking. Legacy Pantry Only meals need a newly validated plan.");return null;}
    const sourceKey = sourceFor(meal);
    const storageKey = recipeStorageKey(userId);
    const version = ++requestVersion.current;
    setRecipeError(null);
    setRecipeLoadingMeal(meal.name);

    try {
      const headers=await getMealRequestHeaders(userId||undefined);
      const rememberedCandidate=normalizeSavedRecipes(loadStoredJson(storageKey)).find(item=>item.source.startsWith(sourceKey+"::proof:"));
      const cachedCandidate=recipeSources.current[meal.name]===sourceKey?recipeCache[meal.name]:rememberedCandidate?.recipe;
      const payload={
          mealTitle: meal.name,
          generationPlanId:meal.generationPlanId,
          ...(only?{pantryOnly:true,pantryPlanId:meal.pantryPlanId,maximumMinutes:meal.pantryTimeLimit,pantryInventory:pantryEntries}:{}),
          diet, avoidIngredients, availableEquipment,
          mealNotes: meal.description || meal.notes,
          originalDietaryRestrictions: meal.dietaryRestrictions,
          servings: meal.servings,
          ingredients: meal.ingredients?.length ? meal.ingredients : undefined,
        };
      // Every cache read is authorized against the current owner-scoped source.
      // This request never dispatches a provider call, including on failure.
      const checked=await fetch("/api/get-recipe",{method:"POST",headers,body:JSON.stringify({...payload,verifyOnly:true,cachedRecipe:cachedCandidate})});
      const verification=await checked.json() as {recipeBinding?:string;recipeProvenanceVersion?:number;cachedRecipeValid?:boolean;error?:string};
      if(version!==requestVersion.current)return null;
      if(!checked.ok||!verification.recipeBinding||verification.recipeProvenanceVersion!==2){setRecipeError(verification.error||"This meal's provenance could not be verified. Saved content is unchanged.");return null;}
      const binding=verification.recipeBinding;
      if(verification.cachedRecipeValid&&recipeCache[meal.name]&&recipeSources.current[meal.name]===sourceKey&&recipeBindings.current[meal.name]===binding){setVerifiedSource(sourceKey);return recipeCache[meal.name];}
      const savedSource=sourceKey+"::proof:"+binding;
      const remembered=normalizeSavedRecipes(loadStoredJson(storageKey)).find(item=>item.source===savedSource);
      if(verification.cachedRecipeValid&&remembered){recipeSources.current[meal.name]=sourceKey;recipeBindings.current[meal.name]=binding;setRecipeCache(current=>({...current,[meal.name]:remembered.recipe}));setVerifiedSource(sourceKey);return remembered.recipe;}
      const response=await fetch("/api/get-recipe",{method:"POST",headers,body:JSON.stringify(payload)});

      const data = (await response.json()) as RecipeResponse & { error?: string;recipeBinding?:string;recipeProvenanceVersion?:number };
      if (version !== requestVersion.current) return null;

      if (!response.ok) {
        setRecipeError(`Error ${response.status}: ${data.error || "Request failed."}`);
        return null;
      }
      if(data.recipeBinding!==binding||data.recipeProvenanceVersion!==2){setRecipeError("The verified meal changed while cooking instructions were prepared. Reopen it; no stale recipe was cached.");return null;}

      const recipeData = normalizeRecipe({
        title: data.title,
        prep_time_minutes: data.prep_time_minutes,
        ingredients: data.ingredients,
        steps: data.steps,
        pantryActions:data.pantryActions,
      });
      if (!recipeData) { setRecipeError("This recipe was incomplete. Please close it and try again."); return null; }

      saveStoredJson(storageKey, rememberRecipe(normalizeSavedRecipes(loadStoredJson(storageKey)), { source: savedSource, recipe: recipeData, progress: { ingredients: [], steps: [] } }));

      recipeSources.current[meal.name] = sourceKey;
      recipeBindings.current[meal.name]=binding;setVerifiedSource(sourceKey);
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
    setVerifiedSource(null);
    setActiveRecipeMeal(meal);
    await fetchRecipeForMeal(meal);
  }

  async function handleGetDessertRecipe(dessert: GeneratedDessert, index: number) {
    const dessertMeal: MealPlanItem = {
      ...pantryMealMetadata(dessert),
      user_id: safeTrim(userId),
      day: `Sweet Treat ${index + 1}`,
      name: dessert.title,
      servings: dessert.servings??(householdSize || 2),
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
    requestVersion.current += 1;
    recipeSources.current = {};
    recipeBindings.current={};setVerifiedSource(null);
    setRecipeCache({});
    setActiveRecipeMeal(null);
    setRecipeError(null);
    setRecipeLoadingMeal(null);
  }, []);

  useEffect(() => { resetRecipeState(); return () => { requestVersion.current += 1; }; }, [userId, preferenceKey, resetRecipeState]);

  return {
    activeRecipe,
    activeRecipeSource:activeRecipeMeal&&activeRecipe?sourceFor(activeRecipeMeal)+"::proof:"+recipeBindings.current[activeRecipeMeal.name]:undefined,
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
