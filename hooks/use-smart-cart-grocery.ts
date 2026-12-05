"use client";

import { useEffect, useMemo, useReducer, useState } from "react";
import { deriveGroceryLists, getIngredientKey, sortGroceryGroups, type GroceryListItem } from "../lib/grocery-list";

import { customCollection, emptyShoppingState, groceryCollection, parseShoppingProgress, shoppingReducer, type PantryAnswer } from "../lib/shopping-progress";
import { purchaseFoodName } from "../lib/inventory-transactions";
import type {PantryEntry} from "../lib/pantry";

type IngredientItem = {
  name: string;
  amount: string;
  price?: number;
};

type MealPlanItem = {
  day?: string;
  ingredients?: IngredientItem[];
  name?: string;
};

type UseSmartCartGroceryArgs = {
  userId: string;
  formatCurrency: (value: number) => string;
  fullyStocked: Set<string>;
  onCopyError: (message: string) => void;
  pantryItems: string[];
  pantryEntries?:PantryEntry[];
  restock: Set<string>;
  runningLow: Set<string>;
  savedDesserts: MealPlanItem[];
  weeklyMenu: MealPlanItem[];
  requirementsReady?:boolean;
};

const safeTrim = (value: unknown) => (typeof value === "string" ? value.trim() : "");

export function useSmartCartGrocery({
  userId,
  formatCurrency,
  fullyStocked,
  onCopyError,
  pantryItems,
  pantryEntries,
  restock,
  runningLow,
  savedDesserts,
  weeklyMenu,
  requirementsReady=true,
}: UseSmartCartGroceryArgs) {
  const [shopping, dispatchShopping] = useReducer(shoppingReducer, undefined, emptyShoppingState);
  const storageKey = `mealcaddie-shopping-v1-${userId || "guest"}`;
  const [loadedStorageKey, setLoadedStorageKey] = useState("");
  useEffect(() => {
    let stored: unknown = null;
    try { stored = JSON.parse(window.localStorage.getItem(storageKey) || "null"); } catch { /* Shopping still works when storage is unavailable. */ }
    dispatchShopping({ type: "load", progress: parseShoppingProgress(stored) });
    setLoadedStorageKey(storageKey);
  }, [storageKey]);
  useEffect(() => {
    if (loadedStorageKey !== storageKey) return;
    const { undo: _undo, ...progress } = shopping;
    try { window.localStorage.setItem(storageKey, JSON.stringify(progress)); } catch { /* Keep this visit usable. */ }
  }, [shopping, loadedStorageKey, storageKey]);
  const ownedShopping=loadedStorageKey===storageKey?shopping:emptyShoppingState();
  const restoredItems = ownedShopping.restored;
  const removedGroceryItems = ownedShopping.removed;
  const customItems = ownedShopping.custom;
  const [copied, setCopied] = useState(false);

  const complete = useMemo(() => deriveGroceryLists({
    fullyStocked, runningLow, restock, weeklyMenu, savedDesserts, pantryItems,pantryEntries, restoredItems, pantryDecisions: ownedShopping.pantryDecisions,
  }), [
    fullyStocked,
    pantryItems,
    pantryEntries,
    restock,
    restoredItems,
    ownedShopping.pantryDecisions,
    runningLow,
    savedDesserts,
    weeklyMenu,
  ]);
  const requirementFingerprints=Object.fromEntries([...complete.derivedGroceryList,...complete.checkPantryList,...complete.skippedGroceryList].map(i=>[i.item_key,JSON.stringify([i.requirement_key,i.shortage_amount ?? i.needed_amount])]));
  const checkedItems=new Set(ownedShopping.checked.filter(key=>!ownedShopping.fingerprints?.[key]||ownedShopping.fingerprints[key]===requirementFingerprints[key]));
  const requirementContext=JSON.stringify(requirementFingerprints);
  const pantryDecisionContext = JSON.stringify(Object.fromEntries(complete.pantryRequirements.map(item => [item.item_key, item.pantry_decision_key])));
  useEffect(()=>{if(loadedStorageKey===storageKey)dispatchShopping({type:"reconcile",requirements:JSON.parse(requirementContext),pantryRequirements:JSON.parse(pantryDecisionContext),ready:requirementsReady});},[requirementContext,loadedStorageKey,storageKey,requirementsReady,pantryDecisionContext]);
  const derivedGroceryList=complete.derivedGroceryList.filter(i=>!removedGroceryItems.includes(i.item_key)||(ownedShopping.fingerprints?.[i.item_key]&&ownedShopping.fingerprints[i.item_key]!==requirementFingerprints[i.item_key]));
  const skippedGroceryList=complete.skippedGroceryList;
  const checkPantryItems = complete.checkPantryList.filter(item => !removedGroceryItems.includes(item.item_key)
    || (ownedShopping.fingerprints?.[item.item_key] && ownedShopping.fingerprints[item.item_key] !== requirementFingerprints[item.item_key]));

  function answerPantry(item: GroceryListItem, answer: PantryAnswer) {
    if (loadedStorageKey !== storageKey || !requirementsReady || !item.pantry_decision_key) return;
    dispatchShopping({ type: "pantry-answer", key: item.item_key, decision: { answer, requirement: item.pantry_decision_key } });
  }

  const displayGroceriesByCategory = useMemo(() => {
    const grouped = derivedGroceryList.reduce<Record<string, GroceryListItem[]>>(
      (accumulator, item) => {
        const category = item.category || "Other";
        if (!accumulator[category]) {
          accumulator[category] = [];
        }
        accumulator[category].push(item);
        return accumulator;
      },
      {},
    );

    return sortGroceryGroups(grouped);
  }, [derivedGroceryList]);

  const skippedGroceriesByCategory = useMemo(() => {
    const grouped = skippedGroceryList.reduce<Record<string, GroceryListItem[]>>(
      (accumulator, item) => {
        const category = item.category || "Other";
        if (!accumulator[category]) {
          accumulator[category] = [];
        }
        accumulator[category].push(item);
        return accumulator;
      },
      {},
    );

    return sortGroceryGroups(grouped);
  }, [skippedGroceryList]);

  const shoppingListText = useMemo(() => {
    let listText = displayGroceriesByCategory
      .map(([category, items]) =>
        `${category}\n${items
          .map(
            (item) =>
              `- ${item.name}${item.needed_amount ? ` | Recipes use: ${item.needed_amount}` : ""}${item.shortage_amount ? ` | Still need: ${item.shortage_amount}` : ""}${item.buy_amount ? ` | Buy: ${item.buy_amount}` : ""}${item.meal_names?.length ? ` | For: ${item.meal_names.join(", ")}` : ""}${item.pantry_note?` | ${item.pantry_note}`:""} (${item.price_status==="unavailable"?"Estimate unavailable":formatCurrency(item.estimated_price)})`,
          )
          .join("\n")}`,
      )
      .join("\n\n");

    if (checkPantryItems.length) {
      listText += "\n\nCHECK PANTRY (not a purchase list):\n" + checkPantryItems.map(item => `- ${item.name} | Recipes use: ${item.needed_amount}`).join("\n");
    }

    if (customItems.length > 0) {
      listText += "\n\nEXTRAS & HOUSEHOLD:\n";
      listText += customItems
        .map((item) => `- [${item.isChecked ? "x" : " "}] ${item.name}`)
        .join("\n");
    }

    return listText;
  }, [checkPantryItems, customItems, displayGroceriesByCategory, formatCurrency]);

  const totalCost = useMemo(
    () => derivedGroceryList.reduce((sum, item) => sum + item.estimated_price, 0),
    [derivedGroceryList],
  );

  function toggleCheckedItem(itemKey: string) {
    dispatchShopping({ type: "check", key: itemKey, name: derivedGroceryList.find(item => item.item_key === itemKey)?.name || "Item", collection:crypto.randomUUID() });
  }

  async function handleCopyShoppingList() {
    try {
      await navigator.clipboard.writeText(shoppingListText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch (error) {
      onCopyError(error instanceof Error ? error.message : "Failed to copy shopping list.");
    }
  }

  function handleAddCustomItem(value: string) {
    const name = safeTrim(value);
    if (!name || loadedStorageKey !== storageKey) return false;

    dispatchShopping({ type: "custom-add", item: {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name, isChecked: false,
    } });
    return true;
  }

  function resetGroceryState() {
    dispatchShopping({ type: "reset" });
    setCopied(false);
  }

  return {
    answerPantry,
    checkPantryItems,
    checkedItems,
    copied,
    customItems,
    displayGroceriesByCategory,
    handleAddCustomItem,
    handleCopyShoppingList,
    resetGroceryState,
    restoredItems,
    setCustomItemChecked: (id: string, isChecked: boolean) => dispatchShopping({ type: "custom-check", id, checked: isChecked, collection:crypto.randomUUID() }),
    undoMessage: ownedShopping.undo?.message ?? null,
    undoLastGroceryAction: () => dispatchShopping({ type: "undo" }),
    skippedGroceriesByCategory,
    toggleCheckedItem,
    totalCost,
    hasUnknownPrices:checkPantryItems.length > 0 || derivedGroceryList.some(i=>i.price_status==="unavailable"),
    pantryRequirements:complete.pantryRequirements,
    purchaseCandidates:[
      ...derivedGroceryList.filter(item=>checkedItems.has(item.item_key)).map(item=>({source:groceryCollection(ownedShopping,item.item_key),name:item.name,shortage:item.shortage_amount ?? item.needed_amount, fingerprint:requirementFingerprints[item.item_key]})),
      ...customItems.flatMap(item=> {
        const food=item.isChecked && purchaseFoodName(item.name);
        return food ? [{source:customCollection(item),name:food,shortage:undefined,fingerprint:item.id}] : [];
      }),
    ],
    completePurchase: (sources: string[]) => dispatchShopping({type:"transfer-completed",sources}),
    removeCustomItem: (id: string) => dispatchShopping({ type: "custom-remove", id }),
    removeGroceryItem: (itemKey: string) => dispatchShopping({ type: "remove", key: itemKey, name: derivedGroceryList.find(item => item.item_key === itemKey)?.name || "Item" }),
    removeRestoredItem: (name: string) => dispatchShopping({ type: "unrestore", key: getIngredientKey(name), name }),
    restoreSkippedItem: (name: string) => dispatchShopping({ type: "restore", key: getIngredientKey(name), name }),
  };
}
