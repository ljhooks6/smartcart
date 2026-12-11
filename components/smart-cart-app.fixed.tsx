"use client";
import { PANTRY_INGREDIENT_OPTIONS as pantryQuickSelectOptions } from "../lib/ingredient-catalog";
import { DietarySafetySummary } from "./dietary-safety-summary";
import {weeklyHouseholdDefaults,reconcileHousehold,effectiveHouseholdDiet,weeklyPreferenceFields,type HouseholdBasis} from "../lib/household-continuity";
import {useHouseholdSettings} from "../hooks/use-household-settings";
import { dietForGeneration } from "../lib/dietary-request-value";

import { getMealRequestHeaders } from "../lib/meal-request-headers";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { signInMealCaddieEmail, signInMealCaddieGoogle } from "../lib/auth-redirect";
import { PersonalizedWelcome } from "./account-personalization";
import { PlannerPanel, PlannerShell } from "./planner/planner-shell";
import { TodaySummary } from "./planner/today-summary";
import { SmartCartPantryEditor } from "./smart-cart-pantry-editor";
import { plannerHref, readPlannerView, type PlannerView } from "../lib/planner-view";
import { SmartCartGenerationProgress } from "./smart-cart-generation-progress";
import { useGenerationJob } from "../hooks/use-generation-job";
import type { GenerationJob } from "../lib/generation-request";
import { SmartCartPantryCheck } from "./smart-cart-pantry-check";
import { SmartCartContextForm } from "./smart-cart-context-form";
import { SmartCartStoreMode } from "./smart-cart-store-mode";
import { SmartCartWeekDashboard } from "./smart-cart-week-dashboard";
import { deriveGroceryLists } from "../lib/grocery-list";
import {normalizePantry,readOwnedPantry,pantryStorageKey,pantryNames,generationPantryNames,pantryCloudPayload,type PantryEntry} from "../lib/pantry";
import {getIngredientKey} from "../lib/grocery-list";
import { restoreMealAtPosition, undoCookedEntry } from "../lib/meal-recovery";
import { countCookedThisWeek } from "../lib/week-progress";
import { getMealKind, mealKindLabel, hasRoomForMeal } from "../lib/meal-types";
import { recentRejections, type RejectedMealEntry } from "../lib/meal-variety";
import { recoverWeekDraft, weekDraftKey, weekSnapshot, saveErrorMessage } from "../lib/save-recovery";
import { SmartCartCookSections } from "./smart-cart-cook-sections";
import { SmartCartFeedback } from "./smart-cart-feedback";
import { SmartCartGrocerySidebar } from "./smart-cart-grocery-sidebar";
import { SmartCartPurchaseTransfer } from "./smart-cart-purchase-transfer";
import { SmartCartKitchenRecords, type CookingSelection } from "./smart-cart-kitchen-records";
import { useDeviceInventory } from "../hooks/use-device-inventory";
import { commitDeviceInventory, readDeviceInventory, saveDeviceInventory } from "../lib/inventory-device";
import { InventoryRequestFailure, requestCloudInventory, requestKitchenInventory, requireDeviceInventoryWrites } from "../lib/inventory-client";
import { InventoryError, stockLabel, type InventoryCommand, type InventoryState } from "../lib/inventory-transactions";

import { SmartCartAccountDialog } from "./smart-cart-account-dialog";
import { SmartCartScheduleDialog } from "./smart-cart-schedule-dialog";
import { bindNewMealOwner, mealsForOwner, assignCookingDay, normalizeCookingDay, setCookingDay, replaceScheduledRecipe, sortScheduledMeals, type CookingDay } from "../lib/meal-schedule";
import { getRecipeSourceKey, mealVersionKey, recipeSourceFields, replacementIngredientItems, type RecipeSourceMetadata } from "../lib/recipe-ingredients";
import { cookMethodIds } from "../lib/cook-capability";
import { formatQuantity, parseIngredient } from "../lib/ingredient-quantity";
import { useFreeActivePantry } from "../hooks/use-free-active-pantry";
import { fitPantryPlan } from "../lib/pantry-plan-quantities";
import { SmartCartWelcome } from "./smart-cart-welcome";
import { SmartCartLibrarySections } from "./smart-cart-library-sections";
import { SmartCartMealSections } from "./smart-cart-meal-sections";
import { SmartCartRecipeModal } from "./smart-cart-recipe-modal";
import { useFirstUseGuidance } from "../hooks/use-first-use-guidance";
import { useSmartCartGrocery } from "../hooks/use-smart-cart-grocery";
import { useSmartCartRecipe } from "../hooks/use-smart-cart-recipe";
import {
  ensureSmartCartProfile,
  type SmartCartPlan,
  type SmartCartProfile,
} from "../lib/smart-cart-membership";
import {
  clearStoredJson,
  fetchArchivedMealRows,
  fetchPantrySnapshot,
  fetchSavedMealRows,
  saveWeekToCloud,
  saveStoredJson,
  SMART_CART_ACTION_GUIDANCE_STORAGE_KEY,
  SMART_CART_FORM_STORAGE_KEY,
  SMART_CART_GENERATED_PLAN_STORAGE_KEY,
  SMART_CART_SAVED_DESSERTS_STORAGE_KEY,
  SMART_CART_WEEKLY_MENU_STORAGE_KEY,
  type SmartCartArchivedMealRow,
  type SmartCartSavedMealRow,
  loadStoredJson,
} from "../lib/smart-cart-persistence";

type IngredientItem = {
  name: string;
  amount: string;
  price?: number;
  checked?: boolean;
  skipped?: boolean;
};

type MealPlanItem = RecipeSourceMetadata & {
  dbId?: number | string;
  user_id: string;
  day: string;
  name: string;
  servings: number;
  notes: string;
  description?: string;
  dietaryRestrictions?: string;
  scheduledDay?: CookingDay;
  ingredients?: IngredientItem[];
  instructions?: string[];
  imageUrl?: string;
};

type GroceryListItem = {
  category: string;
  name: string;
  amount?: string;
  estimated_price: number;
};

type GenerateListResponse = {
  planning_notice?: string;
  meals: MealPlanItem[];
  restock_items: GroceryListItem[];
  estimated_total_cost: number;
  budget_summary: string;
  upgrade_available: boolean;
  desserts: Array<RecipeSourceMetadata & {
    title: string;
    description: string;
    ingredients: IngredientItem[];
    imageUrl?: string;
    servings?: number;
    dietaryRestrictions?: string;
  }>;
};

type ReplaceMealResponse = RecipeSourceMetadata & {
  title: string;
  description: string;
  prepTime: number;
  ingredients: string[];
  servings?: number;
  dietaryRestrictions?: string;
};

type ReplaceDessertResponse = RecipeSourceMetadata & {
  title: string;
  description: string;
  ingredients: IngredientItem[];
  imageUrl?: string;
  servings?: number;
  dietaryRestrictions?: string;
};

type ToastTone = "success" | "error" | "info";

type ActionGuidancePreferences = {
  skipPermanentDeleteConfirm: boolean;
  skipRemoveFromMenuConfirm: boolean;
  skipSaveToMenuConfirm: boolean;
  skipVaultConfirm: boolean;
};

type FormState = {
  budget: string;
  diet: string;
  cuisinePreference: string;
  householdSize: string;
  mealSourceMode: "pantry-and-store" | "pantry-only";
  pantryItems: string;
  mustHaveIngredient: string;
  avoidIngredients: string;
  includeDessert: boolean;
  includeBreakfast: boolean;
  includeLunch: boolean;
  prepTime: string;
  adventureLevel: string;
  isBudgetTight: boolean;
  availableEquipment: string[];
};

const initialFormState: FormState = {
  budget: "75",
  diet: "No preference",
  cuisinePreference: "",
  householdSize: "2",
  mealSourceMode: "pantry-and-store",
  pantryItems: "",
  mustHaveIngredient: "",
  avoidIngredients: "",
  includeDessert: false,
  includeBreakfast: false,
  includeLunch: false,
  prepTime: "Under 30 mins",
  adventureLevel: "Mix it up",
  isBudgetTight: true,
  availableEquipment: ["Oven", "Stovetop", "Microwave"],
};

const clearedFormState: FormState = {
  budget: "",
  diet: "",
  cuisinePreference: "",
  householdSize: "",
  mealSourceMode: "pantry-and-store",
  pantryItems: "",
  mustHaveIngredient: "",
  avoidIngredients: "",
  includeDessert: false,
  includeBreakfast: false,
  includeLunch: false,
  prepTime: "Under 30 mins",
  adventureLevel: "Stick to basics",
  isBudgetTight: true,
  availableEquipment: ["Oven", "Stovetop", "Microwave"],
};

const FREE_VAULT_LIMIT = 10;

const prepTimeOptions = ["Under 30 mins", "Under 1 hour", "No limit"] as const;
const adventureLevelOptions = [
  "Stick to basics",
  "Mix it up",
  "Try new cuisines",
] as const;
const equipmentOptions = [
  "Oven",
  "Stovetop",
  "Microwave",
  "Grill",
  "Air Fryer",
  "Slow Cooker",
  "Blender",
] as const;


const SMART_CART_WAITLIST_ENDPOINT = "https://formspree.io/f/mqegdoly";
const safeTrim = (val: any) => (typeof val === "string" ? val.trim() : "");

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(value);
}

function formatCardEyebrow(day: string) {
  return safeTrim(day).toLowerCase().startsWith("sweet treat")
    ? "SWEET TREAT"
    : safeTrim(day);
}

function getMealEstimatedPrice(meal: MealPlanItem) {
  return (meal.ingredients ?? []).reduce((sum, ingredient) => {
    const price = typeof ingredient?.price === "number" ? ingredient.price : 0;
    return sum + price;
  }, 0);
}

function isSweetTreatMeal(meal: MealPlanItem) {
  return safeTrim(meal.day).toLowerCase().startsWith("sweet treat");
}

function normalizeIngredientName(itemName: string) {
  return safeTrim(itemName).toLowerCase();
}

function getAmountParts(amount: string) {
  const normalizedAmount = safeTrim(amount).toLowerCase();
  const match = normalizedAmount.match(/^(\d+(?:\.\d+)?)\s*(.+)$/);

  if (!match) {
    return null;
  }

  return {
    value: Number(match[1]),
    unit: safeTrim(match[2]),
  };
}

function mergeAmounts(baseAmount: string | undefined, nextAmount: string) {
  if (!baseAmount) {
    return safeTrim(nextAmount);
  }

  const normalizedBase = safeTrim(baseAmount);
  const normalizedNext = safeTrim(nextAmount);
  const baseParts = getAmountParts(normalizedBase);
  const nextParts = getAmountParts(normalizedNext);

  if (!baseParts || !nextParts) {
    return normalizedBase === normalizedNext
      ? normalizedBase
      : `${normalizedBase} + ${normalizedNext}`;
  }

  if (baseParts.unit !== nextParts.unit) {
    return normalizedBase;
  }

  const totalValue = baseParts.value + nextParts.value;
  const displayValue = Number.isInteger(totalValue) ? totalValue : totalValue.toFixed(2);
  return `${displayValue} ${baseParts.unit}`;
}

type LegacyPantryForm = Partial<FormState> & {selectedQuickItems?:string[];fullyStocked?:string[];runningLow?:string[];restock?:string[]};

export function SmartCartApp() {
  const firstUseGuidance = useFirstUseGuidance();
  type SaveStatus = "idle" | "saving" | "saved" | "error";
  type ConfirmDialog =
    | { kind: "clear" }
    | { kind: "permanentDelete"; meal: MealPlanItem }
    | { kind: "removeFromMenu"; meal: MealPlanItem }
    | { kind: "saveToMenu"; meal: MealPlanItem }
    | { kind: "stashToVault"; meal: MealPlanItem }
    | null;
  const [user, setUser] = useState<User | null>(null);
  const planOwner = user?.id || "guest";
  const planningKey = `mealcaddie-planning-v1:${planOwner}`;
  const household=useHouseholdSettings(user?.id);
  type PlanningState={owner:string;form:FormState;step:number;returning:boolean;householdBasis?:HouseholdBasis;householdRevision?:string;weeklyOverrides?:string[];originalUnreadableDiet?:unknown;settingsNotice?:string};
  const [planning, setPlanning] = useState<PlanningState | null>(null);
  const ownedPlanning = planning?.owner === planOwner ? planning : null;
  const weeklyForm = ownedPlanning?.form ?? initialFormState;
  const formState = {...weeklyForm,diet:household.snapshot ? effectiveHouseholdDiet(weeklyForm.diet,household.snapshot) : weeklyForm.diet};

  function setFormState(update: FormState | ((current: FormState) => FormState)) {
    setPlanning(current => current?.owner === planOwner
      ? (()=>{const form=typeof update === "function" ? update(current.form) : update;const changed=weeklyPreferenceFields.filter(key=>JSON.stringify(form[key])!==JSON.stringify(current.form[key]));return {...current,form,weeklyOverrides:[...new Set([...(current.weeklyOverrides??[]),...changed])]};})()
      : current);
  }

  const [membershipProfile, setMembershipProfile] = useState<SmartCartProfile | null>(null);
  const [isProfileLoading, setIsProfileLoading] = useState(false);
  const [hasResolvedAuthSession, setHasResolvedAuthSession] = useState(false);
  const [hasContinuedAsGuest, setHasContinuedAsGuest] = useState(false);
  const [showLaunchAnimation, setShowLaunchAnimation] = useState(false);
  const [email, setEmail] = useState("");
  const [authMessage, setAuthMessage] = useState("");
  const [isAuthLoading, setIsAuthLoading] = useState(false);
  const [cloudSyncMessage, setCloudSyncMessage] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const saveInFlight = useRef(false);
  const currentUserId = useRef(user?.id);
  currentUserId.current = user?.id;
  const [loadedCloudUser, setLoadedCloudUser] = useState<string | null>(null);
  const [recoveredDraftUser, setRecoveredDraftUser] = useState<string | null>(null);
  const cloudLoadInFlight = useRef<string | null>(null);
  const [cloudLoadingUser, setCloudLoadingUser] = useState<string | null>(null);
  const [isVaultLoading, setIsVaultLoading] = useState(false);
  const [vaultLoadError, setVaultLoadError] = useState<string | null>(null);
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);
  const [localSaveFailed, setLocalSaveFailed] = useState(false);
  const [guestStorageReady, setGuestStorageReady] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);
  const generation = useGenerationJob({ userId: user?.id, enabled: hasResolvedAuthSession && Boolean(user || hasContinuedAsGuest), onCompleted: handleGenerationCompleted });
  const isLoading = generation.busy;
  const generationInFlight = useRef(false);
  generationInFlight.current = isLoading;
  const [generatedPlan, setGeneratedPlan] =
    useState<GenerateListResponse | null>(null);
  const [pantrySnapshot,setPantrySnapshot]=useState<{owner:string;ready:boolean;entries:PantryEntry[];cloud?:boolean}>({owner:"",ready:false,entries:[]});
  const [pantryCloudReady,setPantryCloudReady]=useState(false);
  const [fullyStocked, setFullyStocked] = useState<Set<string>>(new Set());
  const [runningLow, setRunningLow] = useState<Set<string>>(new Set());
  const [restock, setRestock] = useState<Set<string>>(new Set());
  const [hasAppliedUpgrades, setHasAppliedUpgrades] = useState(false);
  const [waitlistEmail, setWaitlistEmail] = useState("");
  const [waitlistStatus, setWaitlistStatus] = useState<
    "idle" | "submitting" | "success" | "error"
  >("idle");
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<ToastTone>("info");
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialog>(null);
  const confirmPending=useRef(false);
  const [confirmBusy,setConfirmBusy]=useState(false);
  const [confirmDontShowAgain, setConfirmDontShowAgain] = useState(false);
  const [storedWeeklyMenu, setWeeklyMenu] = useState<MealPlanItem[]>([]);
  const [storedDesserts, setSavedDesserts] = useState<MealPlanItem[]>([]);
  const [storedArchivedMeals, setArchivedMeals] = useState<MealPlanItem[]>([]);
  const currentOwner=user?.id??"";
  const ownedWeeklyMenu=useMemo(()=>mealsForOwner(storedWeeklyMenu,currentOwner),[storedWeeklyMenu,currentOwner]);
  const ownedDesserts=useMemo(()=>mealsForOwner(storedDesserts,currentOwner),[storedDesserts,currentOwner]);
  const archivedMeals=useMemo(()=>mealsForOwner(storedArchivedMeals,currentOwner),[storedArchivedMeals,currentOwner]);
  const [isVaultOpen, setIsVaultOpen] = useState(false);
  const [replacingMealKey, setReplacingMealKey] = useState<string | null>(null);
  const [replacingDessertKey, setReplacingDessertKey] = useState<string | null>(null);
  const replacementInFlight = useRef(new Set<string>());
  const [rejectedHistory, setRejectedHistory] = useState<{ owner: string; entries: RejectedMealEntry[] }>({ owner: "", entries: [] });
  const [expandedDetailCards, setExpandedDetailCards] = useState<Set<string>>(
    new Set(),
  );
  const [hasLoadedGeneratedPlan, setHasLoadedGeneratedPlan] = useState(false);
  const [activeView, setActiveView] = useState<PlannerView>("week");
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const [mealToSchedule, setMealToSchedule] = useState<{ meal: MealPlanItem; fromVault: boolean;editing?:boolean } | null>(null);
  useEffect(() => { setMealToSchedule(null); }, [user?.id]);

  const [isStoreMode, setIsStoreMode] = useState(false);
  const [cookedHistory, setCookedHistory] = useState<{ key: string; entries: Array<{ name: string; cookedAt: string }> }>({ key: "", entries: [] });
  const [mealUndo, setMealUndo] = useState<{
    meal: MealPlanItem;
    position: number;
    sweetTreat: boolean;
    entry: { name: string; cookedAt: string };
    storageKey: string;
  } | null>(null);
  const cookedStorageKey = `mealcaddie-cooked-${user?.id || "guest"}`;
  useEffect(() => {
    setMealUndo(null);
    const stored = loadStoredJson<Array<{ name: string; cookedAt: string }>>(cookedStorageKey);
    setCookedHistory({ key: cookedStorageKey, entries: Array.isArray(stored) ? stored.filter(entry => typeof entry?.name === "string" && typeof entry?.cookedAt === "string") : [] });
  }, [cookedStorageKey]);
  useEffect(() => {
    if (cookedHistory.key === cookedStorageKey) saveStoredJson(cookedStorageKey, cookedHistory.entries);
  }, [cookedHistory, cookedStorageKey]);
  const [actionGuidance, setActionGuidance] = useState<ActionGuidancePreferences>({
    skipPermanentDeleteConfirm: false,
    skipRemoveFromMenuConfirm: false,
    skipSaveToMenuConfirm: false,
    skipVaultConfirm: false,
  });
  const [betaFeature, setBetaFeature] = useState<{ userId: string; featurePlan: string; expiresAt: string | null; betaEnabled: boolean } | null>(null);
  useEffect(() => {
    let alive = true;
    setBetaFeature(null);
    const refresh = async () => {
      const { data } = await supabase.auth.getSession();
      if (!data.session || data.session.user.id !== user?.id) return;
      try {
        const response = await fetch("/api/feature-membership", { cache: "no-store", headers: { Authorization: `Bearer ${data.session.access_token}` } });
        const result = await response.json();
        if (alive) setBetaFeature(response.ok && result.userId === user?.id ? result : null);
      } catch { if (alive) setBetaFeature(null); }
    };
    if (user?.id) void refresh();
    const interval = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 30000);
    window.addEventListener("focus", refresh);
    return () => { alive = false; window.clearInterval(interval); window.removeEventListener("focus", refresh); };
  }, [user?.id]);
  const betaPlus = betaFeature?.userId === user?.id && betaFeature?.featurePlan === "plus" && (!betaFeature.expiresAt || new Date(betaFeature.expiresAt).getTime() > Date.now());
  const userPlan: SmartCartPlan = membershipProfile?.plan === "plus" || betaPlus ? "plus" : "free";
  const isPlusMember = userPlan === "plus";
  const canPersistPantryMemory = isPlusMember;

  const showToast = useCallback((message: string, tone: ToastTone = "info") => {
    setToastMessage(message);
    setToastTone(tone);
  }, []);

  useEffect(() => {
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);

    if (!isStandalone) {
      return;
    }

    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setShowLaunchAnimation(true);

    const timeoutId = window.setTimeout(
      () => setShowLaunchAnimation(false),
      prefersReducedMotion ? 900 : 4000,
    );

    return () => window.clearTimeout(timeoutId);
  }, []);

  const currentPlanOwner = useRef(planOwner);
  currentPlanOwner.current = planOwner;
  const rejectionStorageKey = `mealcaddie-rejected-meals:${planOwner}`;
  const recentRejectedMeals = rejectedHistory.owner === planOwner
    ? recentRejections(rejectedHistory.entries).map(entry => entry.title) : [];
  useEffect(() => {
    if (!hasResolvedAuthSession) return;
    setRejectedHistory({ owner: planOwner, entries: recentRejections(loadStoredJson(rejectionStorageKey)) });
  }, [hasResolvedAuthSession, planOwner, rejectionStorageKey]);
  useEffect(() => {
    if (hasResolvedAuthSession && rejectedHistory.owner === planOwner) {
      saveStoredJson(rejectionStorageKey, recentRejections(rejectedHistory.entries));
    }
  }, [hasResolvedAuthSession, planOwner, rejectionStorageKey, rejectedHistory]);
  const [loadedPlanOwner, setLoadedPlanOwner] = useState<string | null>(null);
  const persistGeneratedPlan = useCallback((plan: GenerateListResponse | null) => {
    if (!hasResolvedAuthSession || loadedPlanOwner !== planOwner) return;
    if (!plan) {
      clearStoredJson(`${SMART_CART_GENERATED_PLAN_STORAGE_KEY}:${planOwner}`);
      return;
    }

    saveStoredJson(`${SMART_CART_GENERATED_PLAN_STORAGE_KEY}:${planOwner}`, plan);
  }, [hasResolvedAuthSession, loadedPlanOwner, planOwner]);

  const loadMembershipProfile = useCallback(async (nextUser: User | null) => {
    if (!nextUser?.id) {
      setMembershipProfile(null);
      setIsProfileLoading(false);
      return;
    }

    setIsProfileLoading(true);

    try {
      const profile = await ensureSmartCartProfile(nextUser.id, safeTrim(nextUser.email));
      setMembershipProfile(profile);
    } catch (error) {
      console.error("MealCaddie profile load error:", error);
      setMembershipProfile(null);
      setCloudSyncMessage(
        error instanceof Error ? error.message : "Failed to load your MealCaddie profile.",
      );
    } finally {
      setIsProfileLoading(false);
    }
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session }, error }) => {
      const nextUser = session?.user ?? null;
      setUser(nextUser);
      setHasResolvedAuthSession(true);
      if (error) setAuthMessage("We couldn’t restore your sign-in. Please sign in again or continue as guest.");
      void loadMembershipProfile(nextUser);
    }).catch(() => {
      setHasResolvedAuthSession(true);
      setAuthMessage("We couldn’t restore your sign-in. Please sign in again or continue as guest.");
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT") {
        const nextUser = session?.user ?? null;
        setUser(nextUser);
        setHasResolvedAuthSession(true);
        if (event === "SIGNED_OUT" || currentUserId.current !== nextUser?.id) {
          setHasContinuedAsGuest(false);
          setActiveView(readPlannerView(window.location.search));
        }
        void loadMembershipProfile(nextUser);
      }
    });

    return () => subscription.unsubscribe();
  }, [loadMembershipProfile]);

  useEffect(() => {
    if (!toastMessage) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      setToastMessage(null);
    }, 2600);

    return () => window.clearTimeout(timeoutId);
  }, [toastMessage]);

  useEffect(() => {
    try {
      const savedActionGuidance =
        loadStoredJson<Partial<ActionGuidancePreferences>>(SMART_CART_ACTION_GUIDANCE_STORAGE_KEY);

      if (savedActionGuidance) {
        setActionGuidance({
          skipPermanentDeleteConfirm: Boolean(savedActionGuidance.skipPermanentDeleteConfirm),
          skipRemoveFromMenuConfirm: Boolean(savedActionGuidance.skipRemoveFromMenuConfirm),
          skipSaveToMenuConfirm: Boolean(savedActionGuidance.skipSaveToMenuConfirm),
          skipVaultConfirm: Boolean(savedActionGuidance.skipVaultConfirm),
        });
      }

      const parsed = loadStoredJson<LegacyPantryForm>(SMART_CART_FORM_STORAGE_KEY);

      if (!parsed) {
        return;
      }

      // The legacy global pantry has no owner. Preserve it privately, but do
      // not assign one account's pantry to the next person using this browser.
      if(!loadStoredJson("mealcaddie-legacy-pantry-unclaimed-v1")&&(parsed.pantryItems||parsed.fullyStocked?.length||parsed.selectedQuickItems?.length||parsed.runningLow?.length||parsed.restock?.length))saveStoredJson("mealcaddie-legacy-pantry-unclaimed-v1",{pantryItems:parsed.pantryItems,fullyStocked:parsed.fullyStocked,selectedQuickItems:parsed.selectedQuickItems,runningLow:parsed.runningLow,restock:parsed.restock});
    } catch {
      clearStoredJson(SMART_CART_FORM_STORAGE_KEY);
    }
  }, []);

  useEffect(() => {
    saveStoredJson(SMART_CART_ACTION_GUIDANCE_STORAGE_KEY, actionGuidance);
  }, [actionGuidance]);

  useEffect(() => {
    if (!hasResolvedAuthSession || !household.snapshot) return;
    const snapshot=household.snapshot;
    const stored=loadStoredJson<PlanningState>(planningKey);
    setPlanning(current=>{
      const source=current?.owner===planOwner?current:stored?.owner===planOwner?stored:null;
      if(source?.householdRevision===snapshot.revision&&current?.owner===planOwner)return current;
      const form=source?reconcileHousehold({...initialFormState,...source.form},snapshot,source.householdBasis,source.weeklyOverrides):{...initialFormState,...(snapshot.preferences.complete?weeklyHouseholdDefaults(snapshot.preferences):{})};
      return {owner:planOwner,form:{...form,pantryItems:"",includeBreakfast:false,includeLunch:false},step:source&&Number.isInteger(source.step)?Math.min(5,Math.max(0,source.step)):0,returning:!!source||snapshot.preferences.complete,householdBasis:snapshot.preferences,householdRevision:snapshot.revision,weeklyOverrides:Array.isArray(source?.weeklyOverrides)?source.weeklyOverrides.filter(key=>typeof key==="string"):[],originalUnreadableDiet:source?.originalUnreadableDiet??(source?.form&&typeof source.form.diet!=="string"?source.form.diet:undefined),settingsNotice:snapshot.malformed?"Saved kitchen settings need review. Your original data and weekly draft are preserved.":source?"Current kitchen restrictions are included below. Deliberate weekly choices are kept; unchanged inherited defaults follow your kitchen settings. Saved meals are unchanged.":""};
    });
    if (user) try {
      const key = `mealcaddie-household-ready:${user.id}`;
      if (sessionStorage.getItem(key) === "yes") {
        sessionStorage.removeItem(key);
        window.history.replaceState(null, "", plannerHref("plan", window.location.search));
        setActiveView("plan");
      }
    } catch { /* Review and server checks do not depend on storage. */ }
  },[hasResolvedAuthSession,planOwner,planningKey,user,household.snapshot]);

  useEffect(() => {
    if (ownedPlanning) saveStoredJson(planningKey, {
      ...ownedPlanning, form: { ...ownedPlanning.form, pantryItems: "" },
    });
  }, [ownedPlanning, planningKey]);

  useEffect(() => {
    if (!hasResolvedAuthSession || user) return;
    try {
      const parsed = loadStoredJson<MealPlanItem[]>(
        SMART_CART_WEEKLY_MENU_STORAGE_KEY,
      );

      setWeeklyMenu(Array.isArray(parsed) ? parsed.filter((meal) => meal && !meal.user_id) : []);
    } catch {
      clearStoredJson(SMART_CART_WEEKLY_MENU_STORAGE_KEY);
    }
  }, [hasResolvedAuthSession, user]);

  useEffect(() => {
    if (hasResolvedAuthSession && !user && guestStorageReady) saveStoredJson(SMART_CART_WEEKLY_MENU_STORAGE_KEY, ownedWeeklyMenu);
  }, [hasResolvedAuthSession, user, guestStorageReady, ownedWeeklyMenu]);

  useEffect(() => {
    if (!hasResolvedAuthSession || user) return;
    try {
      const parsed = loadStoredJson<MealPlanItem[]>(
        SMART_CART_SAVED_DESSERTS_STORAGE_KEY,
      );

      setSavedDesserts(Array.isArray(parsed) ? parsed.filter((meal) => meal && !meal.user_id) : []);
    } catch {
      clearStoredJson(SMART_CART_SAVED_DESSERTS_STORAGE_KEY);
    } finally {
      setGuestStorageReady(true);
    }
  }, [hasResolvedAuthSession, user]);

  useEffect(() => {
    if (hasResolvedAuthSession && !user && guestStorageReady) saveStoredJson(SMART_CART_SAVED_DESSERTS_STORAGE_KEY, ownedDesserts);
  }, [hasResolvedAuthSession, user, guestStorageReady, ownedDesserts]);

  useEffect(() => {
    if (!hasResolvedAuthSession) return;
    setHasLoadedGeneratedPlan(false);
    setGeneratedPlan(null);
    try {
      const parsed = loadStoredJson<GenerateListResponse | null>(
        `${SMART_CART_GENERATED_PLAN_STORAGE_KEY}:${planOwner}`,
      );

      if (!parsed || typeof parsed !== "object") {
        return;
      }
      setGeneratedPlan(parsed);
    } catch {
      clearStoredJson(`${SMART_CART_GENERATED_PLAN_STORAGE_KEY}:${planOwner}`);
    } finally {
      setHasLoadedGeneratedPlan(true);
      setLoadedPlanOwner(planOwner);
    }
  }, [hasResolvedAuthSession, planOwner]);

  useEffect(() => {
    if (!hasLoadedGeneratedPlan) {
      return;
    }

    persistGeneratedPlan(generatedPlan);
  }, [generatedPlan, hasLoadedGeneratedPlan, persistGeneratedPlan]);



  const pantryEntries=useMemo(()=>pantrySnapshot.owner===planOwner&&pantrySnapshot.cloud===canPersistPantryMemory&&pantrySnapshot.ready?normalizePantry([...Array.from(fullyStocked,name=>({name,status:"stocked"})),...Array.from(runningLow,name=>({name,status:"low"})),...Array.from(restock,name=>({name,status:"restock"})),...formState.pantryItems.split(",").map(v=>v.trim()).filter(Boolean),...pantrySnapshot.entries]):[],[pantrySnapshot,planOwner,canPersistPantryMemory,fullyStocked,runningLow,restock,formState.pantryItems]);
  const combinedPantryItems=useMemo(()=>formState.mealSourceMode === "pantry-only" ? generationPantryNames(pantryEntries) : pantryNames(pantryEntries),[pantryEntries,formState.mealSourceMode]);
  const pantryPayload=useMemo(()=>pantryCloudPayload(pantryEntries),[pantryEntries]);
  const [cloudInventory,setCloudInventory]=useState<{owner:string;inventory:InventoryState}|null>(null);
  const [inventoryNotice,setInventoryNotice]=useState<{owner:string;text:string}|null>(null);
  const [olderPantryDraft,setOlderPantryDraft]=useState<{owner:string;entries:PantryEntry[]}|null>(null);
  const [savingDevicePantry,setSavingDevicePantry]=useState(false);
  const [remeasuring,setRemeasuring]=useState<{owner:string;revision:number}|null>(null);
  const inventoryMode=canPersistPantryMemory ? "cloud" : "device";
  const cloud=canPersistPantryMemory && cloudInventory?.owner===planOwner ? cloudInventory.inventory : null;
  const device=useDeviceInventory(planOwner,Boolean(user)&&!isProfileLoading&&!canPersistPantryMemory);
  const inventory=cloud ?? device.state;
  const [cookingReview,setCookingReview]=useState<{scope:string;selection:CookingSelection}|null>(null);
  const completedOccurrences=inventory?.kitchen?.completed;
  const weeklyMenu=useMemo(()=>ownedWeeklyMenu.filter(meal=>!meal.occurrenceId||!completedOccurrences?.includes(meal.occurrenceId)),[ownedWeeklyMenu,completedOccurrences]);
  const savedDesserts=useMemo(()=>ownedDesserts.filter(meal=>!meal.occurrenceId||!completedOccurrences?.includes(meal.occurrenceId)),[ownedDesserts,completedOccurrences]);
  const remeasureReady=device.state && remeasuring?.owner===planOwner && remeasuring.revision===device.state.revision;
  const inventoryScope=`${planOwner}:${inventoryMode}`;
  const currentInventoryScope=useRef(inventoryScope);
  currentInventoryScope.current=inventoryScope;
  const pantryDirty=Boolean(inventory && weekSnapshot([],[],pantryPayload)!==weekSnapshot([],[],pantryCloudPayload(normalizePantry(inventory.entries))));
  const pantryBatches=[...weeklyMenu,...savedDesserts,...(generatedPlan?.meals??[]),...(generatedPlan?.desserts??[])].flatMap(meal=>
    meal.recipeMode==="pantry-only"&&meal.pantryBatchId?[meal.pantryBatchId]:[]);
  const freeActivePantry=useFreeActivePantry(planOwner,Boolean(user)&&!isProfileLoading&&!canPersistPantryMemory,pantryBatches);
  const pantryNeedsConfirmation=device.state ? device.needsConfirmation : Boolean(freeActivePantry.recovered);
  const pantryForCooking=pantryNeedsConfirmation ? undefined : pantryEntries;
  const measuredMealKeys=useMemo(()=>{
    if (!pantryForCooking) return new Set<string>();
    const meals=[...weeklyMenu,...savedDesserts].filter(meal=>meal.recipeMode==="pantry-only"&&meal.ingredients?.length)
      .map(meal=>({...meal,ingredients:meal.ingredients!}));
    return new Set(fitPantryPlan(sortScheduledMeals(meals),[],{pantryInventory:pantryForCooking,
      combinedPantryItems:generationPantryNames(pantryForCooking).join(", ")}).meals.map(mealVersionKey));
  },[weeklyMenu,savedDesserts,pantryForCooking]);
  function applyPantryEntries(entries:PantryEntry[]){
    const next=normalizePantry(entries);
    setPantrySnapshot({owner:planOwner,ready:true,entries:next,cloud:canPersistPantryMemory});
    setFullyStocked(new Set());setRunningLow(new Set());setRestock(new Set());
    setFormState(current=>({...current,pantryItems:""}));
  }
  function changePantryEntries(entries:PantryEntry[]){
    freeActivePantry.edit(pantryEntries,normalizePantry(entries));
    applyPantryEntries(entries);
  }
  function applyCloudStock(state: InventoryState) {
    setCloudInventory({owner:planOwner,inventory:state});
    applyPantryEntries(state.entries);
    setSavedSnapshot(previous=>{
      if(!previous) return previous;
      const snapshot=JSON.parse(previous) as {dinners:unknown[];desserts:unknown[]};
      const active=(items:unknown[])=>items.filter(item=>!item||typeof item!=="object"||!("occurrenceId" in item)||!state.kitchen?.completed.includes(String(item.occurrenceId)));
      return weekSnapshot(active(snapshot.dinners),active(snapshot.desserts),pantryCloudPayload(normalizePantry(state.entries)));
    });
  }
  async function refreshInventory() {
    if(inventoryMode==="device"){await device.refresh();return;}
    const state=await requestCloudInventory(planOwner);
    if(currentInventoryScope.current!==inventoryScope)return;
    if(pantryDirty) {
      const backup={owner:planOwner,entries:pantryEntries};
      if(!saveStoredJson(`${weekDraftKey(planOwner)}:pantry-review`,backup))throw new Error("Could not keep your unsaved pantry changes.");
      setOlderPantryDraft(backup);
    }
    applyCloudStock(state);
  }
  async function saveFreePantry() {
    if(savingDevicePantry || !device.state || device.needsConfirmation && !remeasureReady) return;
    setSavingDevicePantry(true);
    try {
      await requireDeviceInventoryWrites(planOwner);
      if(currentInventoryScope.current!==inventoryScope)return;
      const state=await saveDeviceInventory(planOwner,device.state.revision,pantryEntries);
      if(currentInventoryScope.current!==inventoryScope)return;
      device.adopt(state);
      setRemeasuring(null);
      setInventoryNotice({owner:planOwner,text:"Your measured pantry was saved on this device."});
    } catch(error) {
      if(currentInventoryScope.current===inventoryScope)setInventoryNotice({owner:planOwner,text:saveErrorMessage(error)});
    } finally {setSavingDevicePantry(false);}
  }
  function reviewDevicePantry() {
    if(!device.state)return;
    if(pantryDirty && pantryEntries.length) {
      const backup={owner:planOwner,entries:pantryEntries};
      setOlderPantryDraft(backup);
      saveStoredJson(`${weekDraftKey(planOwner)}:pantry-review`,backup);
    }
    if (device.measuredExpired) {
      applyPantryEntries([]);
      setRemeasuring({owner:planOwner,revision:device.state.revision});
    } else {
      applyPantryEntries(device.state.entries);
      device.confirm();
    }
  }

  const currentSnapshot = weekSnapshot(weeklyMenu, savedDesserts, canPersistPantryMemory ? pantryPayload : null);
  const currentSnapshotRef = useRef(currentSnapshot);
  currentSnapshotRef.current = currentSnapshot;

  useEffect(() => {
    if (!user?.id || (loadedCloudUser !== user.id && recoveredDraftUser !== user.id)) return;
    const dirty = currentSnapshot !== savedSnapshot;
    const stored = saveStoredJson(weekDraftKey(user.id), {
      userId: user.id, dinners: weeklyMenu, desserts: savedDesserts,
      pantry: canPersistPantryMemory ? combinedPantryItems : [], pantryEntries:canPersistPantryMemory?pantryPayload:[],dirty,
      pantryRevision:cloud?.revision,
    });
    setLocalSaveFailed(!stored);
    if (saveStatus !== "saving" && saveStatus !== "error") {
      setSaveStatus(dirty ? "idle" : "saved");
      setCloudSyncMessage(dirty
        ? stored ? "Changes saved on this computer. Save to sync them across devices." : "This browser could not keep a draft. Save to cloud before leaving."
        : canPersistPantryMemory ? "Your week and pantry are saved to cloud." : "Your week is saved to cloud. Pantry memory is a Plus feature.");
    }
  }, [user?.id, loadedCloudUser, recoveredDraftUser, currentSnapshot, savedSnapshot, weeklyMenu, savedDesserts, canPersistPantryMemory, combinedPantryItems,pantryPayload, saveStatus,cloud?.revision]);

  useEffect(() => {
    setArchivedMeals([]);
    setVaultLoadError(null);
  }, [user?.id]);

  useEffect(() => {
    setLoadedCloudUser(null);
    setRecoveredDraftUser(null);
    setSavedSnapshot(null);
    setSaveStatus("idle");
    setCloudSyncMessage("");
    setMealToSchedule(null);
    setPantrySnapshot({owner:user?.id||"guest",ready:false,entries:[]});setPantryCloudReady(false);
    setFullyStocked(new Set());setRunningLow(new Set());setRestock(new Set());
    if (user?.id) {
      setGuestStorageReady(false);
      setWeeklyMenu([]);
      setSavedDesserts([]);
    }
  }, [user?.id, canPersistPantryMemory]);

  useEffect(()=>{
    if(!hasResolvedAuthSession||isProfileLoading)return;
    const restored=canPersistPantryMemory?readOwnedPantry(loadStoredJson(pantryStorageKey(planOwner)),planOwner):[];
    setPantrySnapshot(current=>current.owner===planOwner&&current.cloud===canPersistPantryMemory&&current.ready?current:{owner:planOwner,ready:true,entries:restored,cloud:canPersistPantryMemory});
  },[planOwner,canPersistPantryMemory,hasResolvedAuthSession,isProfileLoading]);
  useEffect(()=>{
    if(pantrySnapshot.owner===planOwner&&pantrySnapshot.ready&&pantrySnapshot.cloud&&canPersistPantryMemory)saveStoredJson(pantryStorageKey(planOwner),{owner:planOwner,entries:pantrySnapshot.entries});
  },[pantrySnapshot,planOwner,canPersistPantryMemory]);
  const shoppingRequirementsReady = hasResolvedAuthSession && (user
    ? loadedCloudUser === user.id || recoveredDraftUser === user.id
    : guestStorageReady);
  const {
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
    setCustomItemChecked,
    skippedGroceriesByCategory,
    toggleCheckedItem,
    totalCost,hasUnknownPrices,pantryRequirements,purchaseCandidates,completePurchase,
    removeCustomItem,
    removeGroceryItem,
    removeRestoredItem,
    restoreSkippedItem,
    undoMessage,
    undoLastGroceryAction,
  } = useSmartCartGrocery({
    userId: safeTrim(user?.id),
    requirementsReady: shoppingRequirementsReady,
    formatCurrency,
    fullyStocked,
    pantryItems: [],pantryEntries:pantryForCooking ?? [],
    onCopyError: (message) => setRequestError(message),
    restock,
    runningLow,
    savedDesserts: shoppingRequirementsReady ? savedDesserts : [],
    weeklyMenu: shoppingRequirementsReady ? weeklyMenu : [],
  });

  async function commitPurchase(command:InventoryCommand,recovering:boolean) {
    if (inventoryMode==="device") {
      const previous = recovering ? await readDeviceInventory(planOwner) : null;
      if (!previous?.receipts.some(receipt=>receipt.id===command.id)) await requireDeviceInventoryWrites(planOwner);
      if (currentInventoryScope.current!==inventoryScope) throw new Error("Recover this record in the original account.");
    }
    const result=inventoryMode==="cloud"
      ? await requestCloudInventory(planOwner,command)
      : await commitDeviceInventory(planOwner,pantryEntries,command);
    if (currentInventoryScope.current!==inventoryScope || !result.receipt)
      throw new Error("Reopen the confirmation to recover its result.");
    if ("recordedAt" in result && typeof result.recordedAt==="number") {
      const confirmed=!recovering || !device.needsConfirmation && Boolean(device.state);
      device.adopt({...result,recordedAt:result.recordedAt},confirmed);
      if(confirmed)changePantryEntries(result.entries);
    } else applyCloudStock(result);
    if (command.kind==="purchase") completePurchase(command.lines.map(line=>line.source));
    return result.receipt;
  }

  async function commitKitchen(command:Extract<InventoryCommand,{kind:"cook"|"leftover"}>,token?:string,recovering=false) {
    if(inventoryMode==="cloud"){
      const result=await requestKitchenInventory(planOwner,{action:"commit",command,token});
      if(currentInventoryScope.current!==inventoryScope||!result.receipt)throw new Error("Recover this record in the original account.");
      applyCloudStock(result);
      return result.receipt;
    }
    const current=await readDeviceInventory(planOwner);
    const recorded=current?.receipts.find(item=>item.id===command.id);
    if(!recorded) {
      await requireDeviceInventoryWrites(planOwner);
      if(command.kind==="cook")await requestKitchenInventory(planOwner,{action:"commit",command,token});
      else if(command.action==="eat"){
        const batch=current?.kitchen?.batches.find(item=>item.id===command.batch);
        if(!batch)throw new InventoryError("This prepared batch could not be found on this device.");
        await requestKitchenInventory(planOwner,{action:"check-batch",batch});
      } else await getMealRequestHeaders(planOwner);
    }
    if(currentInventoryScope.current!==inventoryScope)throw new Error("Recover this record in the original account.");
    const result=await commitDeviceInventory(planOwner,pantryEntries,command);
    if(currentInventoryScope.current!==inventoryScope)throw new Error("Recover this record in the original account.");
    const confirmed=command.kind==="cook"&&!recovering || Boolean(device.state&&!device.needsConfirmation);
    device.adopt(result,confirmed);
    if(confirmed)changePantryEntries(result.entries);
    return result.receipt;
  }

  const {
    activeRecipe,
    activeRecipeMeal,
    closeRecipeModal,
    handleGetDessertRecipe,
    handleGetRecipe,
    recipeError,
    recipeLoadingMeal,
    resetRecipeState,
    setActiveRecipeMeal,
  } = useSmartCartRecipe({
    householdSize: Number(formState.householdSize) || 2,
    userId: safeTrim(user?.id),
    diet: formState.diet,
    avoidIngredients: formState.avoidIngredients,
    availableEquipment: formState.availableEquipment,
    pantryEntries: pantryForCooking ?? [],
  });

  function openCookingReview() {
    if (!user || !activeRecipe || !activeRecipeMeal) return;
    const fields = recipeSourceFields(activeRecipeMeal);
    const scheduled = [...weeklyMenu, ...savedDesserts].find(meal =>
      mealVersionKey(meal) === mealVersionKey(activeRecipeMeal));
    const vault = !scheduled && archivedMeals.find(meal => mealVersionKey(meal) === mealVersionKey(activeRecipeMeal));
    if (scheduled && !scheduled.occurrenceId) {
      showToast("Save Week and reopen this meal before recording the batch.", "info");
      return;
    }
    const ingredients = fields.ingredients ?? activeRecipe.ingredients.flatMap(line =>
      parseIngredient(line).map(({ name, amount }) => ({ name, amount })));
    if (!ingredients.length || (fields.recipeProof && !fields.ingredients)) {
      showToast("Open a recipe with a complete ingredient list before recording the batch.", "info");
      return;
    }
    setCookingReview({ scope: inventoryScope, selection: { id: crypto.randomUUID(), reference: {
      ...fields, servings: fields.servings ?? 2, ingredients,
      occurrence: scheduled?.occurrenceId, vaultId: vault && vault.dbId !== undefined ? String(vault.dbId) : undefined,
      originalDietaryRestrictions: activeRecipeMeal.dietaryRestrictions,
    } } });
    closeRecipeModal();
    navigateToStage("cook");
  }

  const savedMealKeys = useMemo(
    () => new Set(weeklyMenu.map((meal) => mealVersionKey(meal))),
    [weeklyMenu],
  );
  const savedDessertKeys = useMemo(
    () => new Set(savedDesserts.map((dessert) => dessert.name)),
    [savedDesserts],
  );
  const existingMealTitles = useMemo(
    () =>
      [...(generatedPlan?.meals ?? []), ...weeklyMenu]
        .map((meal) => meal?.name || "")
        .filter(Boolean)
        .join(", "),
    [generatedPlan?.meals, weeklyMenu],
  );

  const parsedBudget = Number(formState.budget);
  const targetBudget = Math.max(parsedBudget || 0, 1);
  const rawBudgetPercentage = (totalCost / targetBudget) * 100;
  const budgetPercentage = Math.min(rawBudgetPercentage, 100);
  const budgetProgressBarClass =
    hasUnknownPrices ? "bg-stone-400" : rawBudgetPercentage > 100
      ? "bg-red-500"
      : rawBudgetPercentage >= 80
        ? "bg-yellow-500"
        : "bg-green-500";
  const budgetStatusLabel =
    hasUnknownPrices ? "Budget check pending" : rawBudgetPercentage > 100
      ? "Over Budget"
      : rawBudgetPercentage >= 80
        ? "Nearing Limit"
        : "On Track";
  const budgetStatusTextClass =
    hasUnknownPrices ? "text-ink/65" : rawBudgetPercentage > 100
      ? "text-red-600"
      : rawBudgetPercentage >= 80
        ? "text-yellow-600"
        : "text-green-600";

  const hasMealSurfaceContent =
    Boolean(generatedPlan?.meals?.length) ||
    Boolean(generatedPlan?.desserts?.length);
  const hasVaultSurfaceContent = archivedMeals.length > 0 || Boolean(user);

  const activeGroceries = displayGroceriesByCategory.flatMap(([, items]) => items);
  const groceryCount = activeGroceries.length + customItems.length;
  const collectedCount = activeGroceries.filter(item => checkedItems.has(item.item_key)).length + customItems.filter(item => item.isChecked).length;
  const pantryCount = skippedGroceriesByCategory.reduce((count, [, items]) => count + items.length, 0);
  const loadingKitchen = Boolean(user && (isProfileLoading || cloudLoadingUser === user.id));
  const kitchenLoadError = cloudSyncMessage.startsWith("Could not load your saved week.") ? cloudSyncMessage : undefined;
  const recordedCooking = inventory?.receipts.flatMap(receipt =>
    receipt.command.kind === "cook" ? [{ name: receipt.command.recipe.name, cookedAt: receipt.command.preparedAt }] : []) ?? [];
  const cookedCount = countCookedThisWeek([
    ...(cookedHistory.key === cookedStorageKey ? cookedHistory.entries : []), ...recordedCooking,
  ]);
  const preparedCount = inventory?.kitchen?.batches.filter(batch => batch.remaining > 0).length ?? 0;
  useEffect(() => {
    function syncPlannerView() {
      const view = readPlannerView(window.location.search);
      setActiveView(view);
      if (view === "vault") setIsVaultOpen(true);
    }
    syncPlannerView();
    window.addEventListener("popstate", syncPlannerView);
    return () => window.removeEventListener("popstate", syncPlannerView);
  }, []);
  function navigateToStage(stage: PlannerView, { focus = true } = {}) {
    const href = plannerHref(stage, window.location.search);
    if (window.location.pathname + window.location.search !== href) window.history.pushState(null, "", href);
    setActiveView(stage);
    if (stage === "vault") setIsVaultOpen(true);
    if (focus) window.requestAnimationFrame(() => {
      window.scrollTo({ top: 0, behavior: "instant" });
      document.querySelector<HTMLElement>("[data-planner-heading]")?.focus({ preventScroll: true });
    });
  }
  function openShoppingPantryCheck() {
    navigateToStage("shop", { focus: false });
    window.requestAnimationFrame(() => {
      const disclosure = document.querySelector<HTMLDetailsElement>("[data-shop-pantry-check]");
      if (!disclosure) {
        document.querySelector<HTMLElement>("[data-planner-heading]")?.focus();
        return;
      }
      disclosure.open = true;
      disclosure.querySelector("summary")?.focus();
    });
  }
  const pantryCheck = checkPantryItems.length
    ? <SmartCartPantryCheck key={planOwner} items={checkPantryItems} onAnswer={answerPantry} onOpenPantry={()=>navigateToStage("pantry")} />
    : undefined;
  const grocerySidebar = (
    <SmartCartGrocerySidebar
      key={planOwner}
      pantryCheck={pantryCheck}
      pantryCheckCount={checkPantryItems.length}
      loading={loadingKitchen}
      loadError={kitchenLoadError}
      purchaseTransfer={user && !isProfileLoading ? <SmartCartPurchaseTransfer
        key={inventoryScope} owner={planOwner} mode={inventoryMode} revision={inventory?.revision ?? 0}
        entries={inventory?.entries ?? pantryEntries} receipts={inventory?.receipts.filter(item=>item.command.kind==="purchase"||item.command.kind==="correction") ?? []}
        candidates={purchaseCandidates}
        blocked={canPersistPantryMemory && !cloud ? "Cloud Pantry is unavailable for transfers right now."
          : !canPersistPantryMemory && (!device.ready || device.error) ? device.error || "Checking this device’s pantry."
          : pantryNeedsConfirmation ? "Review your current stock in Pantry first."
          : pantryDirty ? "Save your pantry edits before confirming purchases." : ""}
        onCommit={commitPurchase} onPantry={()=>navigateToStage("pantry")} onRefresh={refreshInventory}
      /> : undefined}
      hasUnknownPrices={hasUnknownPrices}
                {...firstUseGuidance.propsFor("shop")}
                onEnterStoreMode={() => setIsStoreMode(true)}
                undoMessage={undoMessage}
                onUndo={undoLastGroceryAction}
                budgetPercentage={budgetPercentage}
                budgetProgressBarClass={budgetProgressBarClass}
                budgetStatusLabel={budgetStatusLabel}
                budgetStatusTextClass={budgetStatusTextClass}
                checkedItems={checkedItems}
                copied={copied}
                customItems={customItems}
                displayGroceriesByCategory={displayGroceriesByCategory}
                formatCurrency={formatCurrency}
                onAddCustomItem={handleAddCustomItem}
                onCopyShoppingList={handleCopyShoppingList}
                onRemoveCustomItem={removeCustomItem}
                onRemoveGroceryItem={removeGroceryItem}
                onRemoveRestoredItem={removeRestoredItem}
                onRestoreSkippedItem={restoreSkippedItem}
                onSetCustomItemChecked={setCustomItemChecked}
                onToggleCheckedItem={toggleCheckedItem}
                parsedBudget={parsedBudget}
                rawBudgetPercentage={rawBudgetPercentage}
                restoredItems={restoredItems}
                skippedGroceriesByCategory={skippedGroceriesByCategory}
                totalCost={totalCost}
              />
  );
  const weekDashboard = <SmartCartWeekDashboard
    pantryCheckCount={checkPantryItems.length}
    dinners={weeklyMenu} desserts={savedDesserts} cookedCount={cookedCount}
    groceryCount={groceryCount} collectedCount={collectedCount} pantryCount={pantryCount}
    estimatedCost={hasUnknownPrices?"Estimate unavailable":formatCurrency(totalCost)} pricingIncomplete={hasUnknownPrices} budget={formatCurrency(parsedBudget || 0)}
    overBudget={totalCost > (parsedBudget || 0)}
    hasIngredients={[...weeklyMenu, ...savedDesserts].every(meal => Boolean(meal.ingredients?.length))}
    hasOptions={hasMealSurfaceContent} vaultCount={archivedMeals.length} onNavigate={navigateToStage}
  />;
  const candidatePlan = useMemo(() => deriveGroceryLists({ fullyStocked, runningLow, restock, pantryEntries, pantryItems: [],
    weeklyMenu: [...weeklyMenu, ...(generatedPlan?.meals ?? [])],
    savedDesserts: [...savedDesserts, ...(generatedPlan?.desserts ?? []).map(dessert => ({ name: dessert.title, ingredients: dessert.ingredients }))],
  }), [fullyStocked, runningLow, restock, pantryEntries, weeklyMenu, savedDesserts, generatedPlan]);
  const generationFailureNotice = generation.message && !isLoading ? (
    <div role="alert" className="mb-5 rounded-2xl border border-berry/30 bg-white p-4 text-sm text-ink">
      <p className="font-semibold text-berry">Meal planning did not finish</p>
      <p className="mt-2">{generation.message}</p>
      <button type="button" className="mt-3 min-h-11 font-semibold text-pine underline" onClick={() => navigateToStage("plan")}>
        Review your planning choices
      </button>
    </div>
  ) : null;
  const generationHandoff = generatedPlan ? <div className="mb-5 rounded-2xl border border-pine/20 bg-white p-5 lg:col-span-12" role="status">
    {generatedPlan.planning_notice ? <p className="mb-3 text-sm font-semibold text-pine">{generatedPlan.planning_notice}</p> : null}
    <p className="hidden md:block text-sm font-semibold text-pine">{(["dinner", "breakfast", "lunch"] as const).map((kind) => { const count = [...generatedPlan.meals, ...weeklyMenu].filter((meal) => getMealKind(meal) === kind).length; return count ? `${count} ${kind} options` : null; }).filter(Boolean).join(" · ")} · {generatedPlan.desserts.length + savedDesserts.length} sweet treats · {candidatePlan.skippedGroceryList.length} pantry ingredients used</p>
    <p className="text-sm font-semibold text-pine md:hidden">Your meal options are ready.</p>
    <p className="hidden md:block mt-2 text-sm leading-6 text-ink/65">Choose the meals you want to cook. Your Week tracks your choices and the groceries they need. Check pantry quantities before cooking.</p>
    <button type="button" onClick={() => navigateToStage("week")} className="mt-4 rounded-full bg-pine px-5 py-3 text-sm font-semibold text-white">Review Your Week</button>
  </div> : null;

  function handleGenerationCompleted(job: GenerationJob, submitted?: GenerationJob["input"]) {
    const data = job.result as GenerateListResponse;
    if (submitted?.mealSourceMode==="pantry-only"&&submitted.pantryInventory) {
      freeActivePantry.start(job.id,Date.parse(job.created_at),[...data.meals,...data.desserts].flatMap(meal=>meal.ingredients?.map(i=>i.name)??[]),submitted.pantryInventory,
        JSON.stringify(pantryPayload)===JSON.stringify(pantryCloudPayload(submitted.pantryInventory)));
    } else if (job.input.mealSourceMode!=="pantry-only"&&!weeklyMenu.some(meal=>meal.pantryBatchId)) freeActivePantry.clear();
    setGeneratedPlan(data);
    persistGeneratedPlan(data);
    setHasAppliedUpgrades(Boolean(job.input.apply_upgrades));
    setExpandedDetailCards(new Set());
    showToast("Your meal options are ready. Open Meals to choose what to cook.", "success");
  }

  async function reviewGenerationRecovery() {
    const recovery = generation.recovery;
    if (!recovery) return;
    const expectedUser = user?.id;
    navigateToStage("plan", { focus: false });
    setPlanning(current => current?.owner === planOwner ? { ...current, step: 5 } : current);
    window.requestAnimationFrame(() => {
      const heading = Array.from(document.querySelectorAll<HTMLElement>('[aria-label="Guided weekly planning"] h2'))
        .find(element => element.getClientRects().length);
      heading?.focus();
    });
    const fresh = await household.refresh();
    if (currentUserId.current !== expectedUser) return;
    if (!fresh || fresh.malformed) {
      setValidationError("Check your current kitchen preferences before generating again.");
      return;
    }
    setPlanning(current => current?.owner === planOwner ? {
      ...current, form: reconcileHousehold(current.form, fresh, current.householdBasis, current.weeklyOverrides),
      householdRevision: fresh.revision, householdBasis: fresh.preferences,
    } : current);
    generation.reviewRecovery(recovery.jobId, fresh.revision);
    setValidationError(null);
  }

  async function submitPlan(applyUpgrades = false) {
    const fresh=await household.refresh();
    if(!fresh){setValidationError("Your current kitchen settings could not be checked. Your draft is preserved. Retry later.");return false;}
    if(ownedPlanning?.householdRevision!==fresh.revision){setPlanning(current=>current?.owner===planOwner?{...current,form:reconcileHousehold(current.form,fresh,current.householdBasis,current.weeklyOverrides),householdRevision:fresh.revision,householdBasis:fresh.preferences,step:5,settingsNotice:"Your kitchen preferences changed. Review the updated effective settings before generating."}:current);setValidationError("Kitchen preferences changed. Review the current settings, then generate again.");return false;}
    if (generationInFlight.current) return false;
    setValidationError(null);
    setRequestError(null);

    const budget = Number(formState.budget);
    const householdSize = Number(formState.householdSize);

    if (!Number.isFinite(budget) || budget <= 0 || budget > 10000) {
      setValidationError("Enter a weekly budget greater than $0 and at most $10,000.");
      return false;
    }

    if (!Number.isInteger(householdSize) || householdSize < 1 || householdSize > 30) {
      setValidationError("Household size must be a whole number from 1 to 30.");
      return false;
    }

    if (formState.mealSourceMode === "pantry-only" && pantryNeedsConfirmation) {
      setValidationError("Review your current measurements in Pantry before planning with Pantry Only.");
      return;
    }
    if (formState.mealSourceMode === "pantry-only" && combinedPantryItems.length === 0) {
      setValidationError("Add an on-hand ingredient for pantry-only suggestions, or choose pantry and store.");
      return false;
    }

    return generation.start({
          householdRevision: fresh.revision,
          budget,
          diet: dietForGeneration(formState.diet),
          cuisinePreference: isPlusMember ? safeTrim(formState.cuisinePreference) : "",
          householdSize,
          mealSourceMode: formState.mealSourceMode,
          pantryInventory: formState.mealSourceMode === "pantry-only" ? pantryPayload : undefined,
          combinedPantryItems: combinedPantryItems.join(", "),
          fullyStocked: Array.from(fullyStocked),
          runningLow: Array.from(runningLow),
          restock: Array.from(restock),
          mustHaveIngredient: safeTrim(formState.mustHaveIngredient),
          avoidIngredients: safeTrim(formState.avoidIngredients),
          includeDessert: formState.includeDessert,
          includeBreakfast: false,
          includeLunch: false,
          adventureLevel: formState.adventureLevel,
          prepTime: formState.prepTime,
          availableEquipment: formState.availableEquipment,
          apply_upgrades: applyUpgrades,
          existingMeals: existingMealTitles,
          recentRejectedMeals,
        });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (generationInFlight.current) return;
    const didStartPlan = await submitPlan(false);
    if (didStartPlan) {
      navigateToStage("meals");
    } else {
      navigateToStage("plan");
    }
  }


  async function handleReplaceDessert(
    dessert: GenerateListResponse["desserts"][number],
    index: number,
  ) {
    if (!generatedPlan) {
      return;
    }

    const dessertKey = `${dessert.title}-${index}`;
    const source = recipeSourceFields({ ...dessert, name: dessert.title });
    const originalOwner = planOwner;
    const claim = JSON.stringify([originalOwner, "dessert", index, source.recipeProof ?? source]);
    if (replacementInFlight.current.has(claim)) return;
    replacementInFlight.current.add(claim);
    setReplacingDessertKey(dessertKey);
    setRequestError(null);

    try {
      const response = await fetch("/api/replace-dessert", {
        method: "POST",
        headers: await getMealRequestHeaders(user?.id),
        body: JSON.stringify({
          rejectedDessertTitle: dessert.title,
          originalRecipe: { ...source, originalDietaryRestrictions: dessert.dietaryRestrictions },
          avoidIngredients: safeTrim(formState.avoidIngredients),
          availableEquipment: formState.availableEquipment,
          prepTime: formState.prepTime,
          budget: Number(formState.budget),
          diet: dietForGeneration(formState.diet),
          householdSize: Number(formState.householdSize),
          combinedPantryItems: Array.from(
            new Set([...combinedPantryItems, ...Array.from(runningLow)]),
          ).join(", "),
          mealSourceMode: formState.mealSourceMode,
        }),
      });

      const data = (await response.json()) as ReplaceDessertResponse & {
        error?: string;
      };

      if(currentPlanOwner.current !== originalOwner) return;
      if (!response.ok) {
        setRequestError(`Error ${response.status}: ${data.error || "Request failed."}`);
        return;
      }

      setGeneratedPlan((current) => {
        if (!current || current.desserts[index] !== dessert) {
          return current;
        }

        const nextPlan = {
          ...current,
          desserts: current.desserts.map((currentDessert, dessertIndex) =>
            dessertIndex === index
              ? {
                  title: data.title,
                  description: data.description,
                  ingredients: data.ingredients,
                  imageUrl: data.imageUrl,
                  servings: data.servings,
                  dietaryRestrictions: data.dietaryRestrictions,
                  recipeMode: data.recipeMode,
                  recipeProof: data.recipeProof,
                }
              : currentDessert,
          ),
        };

        persistGeneratedPlan(nextPlan);
        return nextPlan;
      });

      setSavedDesserts((current) =>
        current.map((savedDessert) =>
          getRecipeSourceKey(savedDessert) === getRecipeSourceKey({ ...dessert, name: dessert.title, notes: savedDessert.notes, servings: dessert.servings ?? savedDessert.servings })
            ? {
                ...savedDessert,
                day: `Sweet Treat ${index + 1}`,
                name: data.title,
                notes: "",
                description: data.description,
                dietaryRestrictions: data.dietaryRestrictions ?? formState.diet,
                servings: data.servings ?? savedDessert.servings,
                recipeMode: data.recipeMode,
                recipeProof: data.recipeProof,
                ingredients: data.ingredients,
                imageUrl: data.imageUrl,
              }
            : savedDessert,
        ),
      );

      if (activeRecipeMeal?.name === dessert.title) {
        setActiveRecipeMeal({
          user_id: safeTrim(user?.id),
          day: `Sweet Treat ${index + 1}`,
          name: data.title,
          servings: data.servings ?? (Number(formState.householdSize) || 2),
          notes: data.description,
          ingredients: data.ingredients,
          imageUrl: data.imageUrl,
          recipeMode: data.recipeMode,
          recipeProof: data.recipeProof,
          dietaryRestrictions: data.dietaryRestrictions,
        });
      }
    } catch (error) {
      setRequestError(
        error instanceof Error ? error.message : "Failed to replace dessert.",
      );
    } finally {
      replacementInFlight.current.delete(claim);
      setReplacingDessertKey(current => current === dessertKey ? null : current);
    }
  }

  function performSaveToWeeklyMenu(meal: MealPlanItem) {
    const bound=bindNewMealOwner(meal,safeTrim(user?.id));
    if(!bound)return;
    meal={...bound,occurrenceId:crypto.randomUUID()};
    const mealKey = mealVersionKey(meal);
    const sweetTreat = isSweetTreatMeal(meal);
    const currentLineup = sweetTreat ? savedDesserts : weeklyMenu;
    if (currentLineup.some((item) => mealVersionKey(item) === mealKey)) return;
    if (!sweetTreat && !hasRoomForMeal(weeklyMenu, meal)) {
      showToast(`This Week has five ${mealKindLabel(getMealKind(meal)).toLowerCase()} meals. Cook one before adding another.`, "info");
      return;
    }

    const addMeal = (current: MealPlanItem[]) =>
      current.some((item) => mealVersionKey(item) === mealKey)
        ? current
        : [...current, meal];
    if (sweetTreat) setSavedDesserts(addMeal);
    else setWeeklyMenu(addMeal);

    setGeneratedPlan((current) => {
      if (!current) return current;
      const nextPlan = {
        ...current,
        meals: sweetTreat ? current.meals : current.meals.filter((item) => mealVersionKey(item) !== mealKey),
        desserts: sweetTreat ? current.desserts.filter((item) => item.title !== meal.name) : current.desserts,
      };
      persistGeneratedPlan(nextPlan);
      return nextPlan;
    });
    showToast(`${meal.name} is in This Week and included in your shopping list.`, "success");
  }

  function handleSaveToWeeklyMenu(meal: MealPlanItem) {
    const bound=bindNewMealOwner(meal,safeTrim(user?.id));
    if(!bound)return;
    setMealToSchedule({ meal:bound, fromVault: false });
  }

  function handleScheduleMeal(meal: MealPlanItem, day: CookingDay | undefined,mode:"move"|"swap"="move") {
    if(meal.user_id!==safeTrim(user?.id))return;
    const lineup=isSweetTreatMeal(meal)?savedDesserts:weeklyMenu;
    const result=assignCookingDay(lineup,meal,day,mode);
    if(!result.ok){showToast(result.message,"info");return;}
    if(isSweetTreatMeal(meal))setSavedDesserts(result.meals);else setWeeklyMenu(result.meals);
  }

  function performRemoveFromWeeklyMenu(meal: MealPlanItem) {
    const mealKey = mealVersionKey(meal);
    const sweetTreat = isSweetTreatMeal(meal);
    const lineup = sweetTreat ? savedDesserts : weeklyMenu;
    const position = lineup.findIndex((item) => mealVersionKey(item) === mealKey);
    if (position < 0) return;
    const entry = { name: meal.name, cookedAt: new Date().toISOString() };
    setMealUndo({ meal: lineup[position], position, sweetTreat, entry, storageKey: cookedStorageKey });
    setCookedHistory((current) => ({ key: cookedStorageKey, entries: [...(current.key === cookedStorageKey ? current.entries : []), entry] }));
    const removeMeal = (current: MealPlanItem[]) => current.filter((item) => mealVersionKey(item) !== mealKey);
    if (sweetTreat) setSavedDesserts(removeMeal);
    else setWeeklyMenu(removeMeal);
    setToastMessage(null);
    setToastTone("success");
  }

  function handleUndoCookedMeal() {
    if (!mealUndo || mealUndo.storageKey !== cookedStorageKey) return;
    const lineup = mealUndo.sweetTreat ? savedDesserts : weeklyMenu;
    if (!mealUndo.sweetTreat && !hasRoomForMeal(lineup, mealUndo.meal) && !lineup.some((meal) => meal.day === mealUndo.meal.day && meal.name === mealUndo.meal.name)) {
      setToastTone("info");
      return;
    }
    const restored = restoreMealAtPosition(lineup, mealUndo.meal, mealUndo.position);
    if (!restored) {
      setToastTone("info");
      return;
    }
    if (mealUndo.sweetTreat) setSavedDesserts(restored);
    else setWeeklyMenu(restored);
    setCookedHistory((current) => current.key === cookedStorageKey
      ? { ...current, entries: undoCookedEntry(current.entries, mealUndo.entry) }
      : current);
    setMealUndo(null);
    showToast(`${mealUndo.meal.name} is back in This Week. Your shopping list and cooked count are updated.`, "success");
  }

  function handleRemoveFromWeeklyMenu(meal: MealPlanItem) {
    if (!actionGuidance.skipRemoveFromMenuConfirm) {
      setConfirmDontShowAgain(false);
      setConfirmDialog({ kind: "removeFromMenu", meal });
      return;
    }

    performRemoveFromWeeklyMenu(meal);
  }

  async function performArchiveMeal(meal: MealPlanItem) {
      const userId = user?.id || "";
      if (!userId) {
        showToast("Please sign in before using the Recipe Vault.", "info");
        return;
    }
    if (isVaultLoading || vaultLoadError) {
      showToast("Your Vault has not finished loading. Open Vault and retry before saving another recipe.", "info");
      return;
    }

      const mealMatcher = (candidate: MealPlanItem) =>
        meal.dbId
          ? candidate.dbId === meal.dbId
          : mealVersionKey(candidate) === mealVersionKey(meal);

      if (!isPlusMember && archivedMeals.length >= FREE_VAULT_LIMIT) {
        showToast(
          `Free plans can save up to ${FREE_VAULT_LIMIT} recipes in the vault. MealCaddie Plus expands your library.`,
          "info",
        );
        return;
      }

    const rawPrice = (meal as { price?: string | number }).price;
    const cleanPrice =
      typeof rawPrice === "string"
        ? parseFloat(rawPrice.replace(/[^0-9.]/g, ""))
        : typeof rawPrice === "number"
          ? rawPrice
          : getMealEstimatedPrice(meal);

    const archivedPayload = {
      user_id: userId,
      name: meal.name,
      price: Number.isFinite(cleanPrice) ? cleanPrice : getMealEstimatedPrice(meal),
      ingredients: meal.ingredients ?? [],
      instructions: meal.instructions ?? [],
      recipe_data: meal,
      type: getMealKind(meal),
    };

    const { data, error } = await supabase
      .from("archived_meals")
      .insert([archivedPayload])
      .select();

    if (error) {
      console.error("Vault Save Error:", error);
      showToast(`Vault save failed. Your recipe is still here. ${saveErrorMessage(error)}`, "error");
      return;
    }

      if (data && data[0]) {
        const hydratedArchivedMeal = rehydrateMealRecord(
        ((data[0] as { recipe_data?: unknown }).recipe_data ??
          data[0]) as Partial<MealPlanItem> | GenerateListResponse["desserts"][number] | null,
        {
          dbId: (data[0] as { id?: number | string | null }).id ?? undefined,
          user_id: safeTrim((data[0] as { user_id?: string | null }).user_id) || userId,
          day: meal.day,
          servings: meal.servings,
        },
      );

        if (hydratedArchivedMeal) {
          setArchivedMeals((current) =>
            current.some((archivedMeal) => mealMatcher(archivedMeal))
              ? current
              : [...current, hydratedArchivedMeal],
          );
        }

        setGeneratedPlan((current) => {
          if (!current) {
            return current;
          }

          const nextPlan = {
            ...current,
            meals: current.meals.filter((generatedMeal) => !mealMatcher(generatedMeal)),
            desserts: current.desserts.filter((dessert) => dessert.title !== meal.name),
          };

          persistGeneratedPlan(nextPlan);
          return nextPlan;
        });
        setWeeklyMenu((current) => current.filter((savedMeal) => !mealMatcher(savedMeal)));
        setSavedDesserts((current) =>
          current.filter((savedDessert) => !mealMatcher(savedDessert)),
        );
        showToast(
          `${meal.name} is safe in your Recipe Vault for a future week.`,
          "success",
        );
    }
  }

  async function handleArchiveMeal(meal: MealPlanItem) {
    if (!actionGuidance.skipVaultConfirm) {
      setConfirmDontShowAgain(false);
      setConfirmDialog({ kind: "stashToVault", meal });
      return;
    }

    await performArchiveMeal(meal);
  }

  function handleRestoreMeal(meal: MealPlanItem) {
    setMealToSchedule({ meal, fromVault: true });
  }

  function performRestoreMeal(meal: MealPlanItem) {
    if (!hasRoomForMeal(weeklyMenu, meal)) {
      showToast(`This Week has five ${mealKindLabel(getMealKind(meal)).toLowerCase()} meals. Cook one before adding another.`, "info");
      return;
    }

    const mealMatcher = (candidate: MealPlanItem) =>
      meal.dbId
        ? candidate.dbId === meal.dbId
        : mealVersionKey(candidate) === mealVersionKey(meal);
    const occurrence = { ...meal, occurrenceId: crypto.randomUUID() };

    // Adding a favorite to this week keeps its reusable cloud Vault copy.

    if (isSweetTreatMeal(meal)) {
      setSavedDesserts((current) =>
        current.some((savedDessert) => mealMatcher(savedDessert))
          ? current
          : [...current, occurrence],
      );
      showToast(`${meal.name} is in This Week and included in your shopping list.`, "success");
      return;
    }

    setWeeklyMenu((current) => {
      if (current.some((savedMeal) => mealMatcher(savedMeal))) {
        return current;
      }

      if (!hasRoomForMeal(current, meal)) {
        return current;
      }

      return [...current, occurrence];
    });
    showToast(`${meal.name} is in This Week and included in your shopping list.`, "success");
  }

  async function performPermanentDelete(meal: MealPlanItem) {
    const userId = user?.id || "";
    if (!userId) {
      return;
    }

    const mealMatcher = (candidate: MealPlanItem) =>
      meal.dbId
        ? candidate.dbId === meal.dbId
        : mealVersionKey(candidate) === mealVersionKey(meal);

    const isVaultMeal = archivedMeals.some((archivedMeal) => mealMatcher(archivedMeal));

    try {
      if (isVaultMeal && meal.dbId) {
        const { error } = await supabase
          .from("archived_meals")
          .delete()
          .eq("id", meal.dbId)
          .eq("user_id", userId);

        if (error) {
          throw error;
        }
      } else if (meal.dbId) {
        const { error } = await supabase
          .from("weekly_menus")
          .delete()
          .eq("id", meal.dbId)
          .eq("user_id", userId);

        if (error) {
          throw error;
        }
      } else {
        const { error } = await supabase
          .from("weekly_menus")
          .delete()
          .eq("user_id", userId)
          .eq("meal_title", meal.name)
          .eq("status", "archived");

        if (error) {
          throw error;
        }
      }

      setWeeklyMenu((current) => current.filter((savedMeal) => !mealMatcher(savedMeal)));
      setSavedDesserts((current) =>
        current.filter((savedDessert) => !mealMatcher(savedDessert)),
      );
      setArchivedMeals((current) =>
        current.filter((archivedMeal) => !mealMatcher(archivedMeal)),
      );
      showToast(`${meal.name} was permanently deleted.`, "info");
    } catch (error) {
      setCloudSyncMessage(
        error instanceof Error ? error.message : "Failed to permanently delete meal.",
      );
    }
  }

  async function handlePermanentDelete(meal: MealPlanItem) {
    if (!actionGuidance.skipPermanentDeleteConfirm) {
      setConfirmDontShowAgain(false);
      setConfirmDialog({ kind: "permanentDelete", meal });
      return;
    }

    await performPermanentDelete(meal);
  }

  function handleToggleDessertSave(
    dessert: GenerateListResponse["desserts"][number],
    index: number,
  ) {
    const isAlreadySaved = savedDesserts.some(
      (savedDessert) => savedDessert.name === dessert.title,
    );
    const dessertMeal: MealPlanItem = {
      user_id: safeTrim(user?.id),
      day: `Sweet Treat ${index + 1}`,
      name: dessert.title,
      servings: dessert.servings ?? (Number(formState.householdSize) || 2),
      notes: "",
      description: dessert.description,
      dietaryRestrictions: dessert.dietaryRestrictions ?? formState.diet,
      ingredients: dessert.ingredients,
      imageUrl: dessert.imageUrl,
      recipeMode: dessert.recipeMode,
      recipeProof: dessert.recipeProof,
      cookMethod: dessert.cookMethod,
      pantryBatchId: dessert.pantryBatchId,
    };

    if (!isAlreadySaved) {
      handleSaveToWeeklyMenu(dessertMeal);
      return;
    }

    setSavedDesserts((current) =>
      current.filter((savedDessert) => savedDessert.name !== dessert.title),
    );

    setGeneratedPlan((current) => {
      if (!current) {
        return current;
      }

      const nextPlan = {
        ...current,
        desserts: current.desserts.some((currentDessert) => currentDessert.title === dessert.title)
          ? current.desserts
          : [...current.desserts, dessert],
      };

      persistGeneratedPlan(nextPlan);
      return nextPlan;
    });
    showToast(`Nice — ${dessert.title} is off this week’s cook lineup.`, "success");
  }

  function handleToggleCardDetails(cardKey: string) {
    setExpandedDetailCards((current) => {
      const next = new Set(current);
      if (next.has(cardKey)) {
        next.delete(cardKey);
      } else {
        next.add(cardKey);
      }
      return next;
    });
  }

  async function performClearForm() {
    const userId = user?.id || "";

    setPlanning({owner:planOwner,form:clearedFormState,step:0,returning:false,householdBasis:household.snapshot?.preferences,householdRevision:household.snapshot?.revision,weeklyOverrides:[]});
    if(!inventory) setPantrySnapshot({owner:planOwner,ready:true,entries:[],cloud:canPersistPantryMemory});
    setValidationError(null);
    setRequestError(null);
    setGeneratedPlan(null);
    persistGeneratedPlan(null);
    setFullyStocked(new Set());
    setRunningLow(new Set());
    setRestock(new Set());
    setHasAppliedUpgrades(false);
    resetGroceryState();
    freeActivePantry.clear();
    setMealUndo(null);
    setIsStoreMode(false);
    resetRecipeState();
    setWeeklyMenu([]);
    setSavedDesserts([]);
    setReplacingMealKey(null);
    setReplacingDessertKey(null);
    setRejectedHistory({ owner: planOwner, entries: [] });
    clearStoredJson(rejectionStorageKey);
    setExpandedDetailCards(new Set());

    setCloudSyncMessage("");
    setSaveStatus("idle");
    navigateToStage("plan");

    clearStoredJson(
      planningKey,
      SMART_CART_WEEKLY_MENU_STORAGE_KEY,
      SMART_CART_SAVED_DESSERTS_STORAGE_KEY,
      SMART_CART_GENERATED_PLAN_STORAGE_KEY,
    );

    if (userId) {
      try {
        await saveWeekToCloud(userId, [], null);
        if (currentUserId.current === userId) setSavedSnapshot(weekSnapshot([], [], canPersistPantryMemory ? pantryCloudPayload(cloud?.entries ?? pantryEntries) : null));
      } catch (error) {
        console.error("Failed to clear cloud session state:", error);
        setSaveStatus("error");
        setCloudSyncMessage(`The workspace was reset on this computer, but cloud reset failed. Retry Save to sync the empty week. ${saveErrorMessage(error)}`);
        showToast("Local workspace reset. Cloud reset failed; retry saving before leaving.", "error");
        return;
      }
    }

    showToast("Workspace reset. Your Recipe Vault is still safe.", "success");
  }

  function handleClearForm() {
    if (generationInFlight.current) { generation.setShowProgress(true); return; }
    setConfirmDontShowAgain(false);
    setConfirmDialog({ kind: "clear" });
  }

  async function handleConfirmDialogConfirm() {
    if(confirmPending.current)return;
    confirmPending.current=true;setConfirmBusy(true);
    try {
    const currentDialog = confirmDialog;

    if (!currentDialog) {
      return;
    }

    if (confirmDontShowAgain) {
      if (currentDialog.kind === "permanentDelete") {
        setActionGuidance((current) => ({ ...current, skipPermanentDeleteConfirm: true }));
      }

      if (currentDialog.kind === "removeFromMenu") {
        setActionGuidance((current) => ({ ...current, skipRemoveFromMenuConfirm: true }));
      }

      if (currentDialog.kind === "saveToMenu") {
        setActionGuidance((current) => ({ ...current, skipSaveToMenuConfirm: true }));
      }

      if (currentDialog.kind === "stashToVault") {
        setActionGuidance((current) => ({ ...current, skipVaultConfirm: true }));
      }
    }

    if (currentDialog.kind === "clear") {
      await performClearForm();
      return;
    }

    if (currentDialog.kind === "permanentDelete") {
      await performPermanentDelete(currentDialog.meal);
      return;
    }

    if (currentDialog.kind === "removeFromMenu") {
      performRemoveFromWeeklyMenu(currentDialog.meal);
      return;
    }

    if (currentDialog.kind === "saveToMenu") {
      performSaveToWeeklyMenu(currentDialog.meal);
      return;
    }

    if (currentDialog.kind === "stashToVault") {
      await performArchiveMeal(currentDialog.meal);
    }
    } finally {
      // Keep the modal mounted while asynchronous changes remove its trigger.
      // Its close effect can then choose a live fallback after the row is gone.
      setConfirmDialog(null);setConfirmDontShowAgain(false);
      confirmPending.current=false;setConfirmBusy(false);
    }
  }

  const confirmDialogTitle =
    confirmDialog?.kind === "permanentDelete"
      ? "Permanently Delete This Meal?"
      : confirmDialog?.kind === "removeFromMenu"
        ? "Cooked This Meal?"
      : confirmDialog?.kind === "saveToMenu"
      ? "Add This Meal to This Week?"
      : confirmDialog?.kind === "stashToVault"
        ? "Save This Meal to the Vault?"
        : "Reset Workspace?";

  const confirmDialogBody =
    confirmDialog?.kind === "permanentDelete"
      ? `This will permanently delete ${confirmDialog.meal.name}. It will not stay in your weekly lineup or your vault.`
      : confirmDialog?.kind === "removeFromMenu"
        ? `Mark ${confirmDialog.meal.name} as cooked and remove it from your Cook Lineup and shopping list. Your Week will record it as cooked on this device.`
      : confirmDialog?.kind === "saveToMenu"
      ? `This will move ${confirmDialog.meal.name} into your Cook lineup for this week and use it to help build your shopping list.`
      : confirmDialog?.kind === "stashToVault"
        ? `This will remove ${confirmDialog.meal.name} from the active plan and save it in your Recipe Vault so you can bring it back later.`
        : "This will clear your form and active Cook lineup, but your Recipe Vault will remain safe.";

  const confirmDialogConfirmLabel =
    confirmDialog?.kind === "permanentDelete"
      ? "Delete Forever"
      : confirmDialog?.kind === "removeFromMenu"
        ? "Cooked It"
      : confirmDialog?.kind === "saveToMenu"
      ? "Add to This Week"
      : confirmDialog?.kind === "stashToVault"
        ? "Save to Vault"
        : "Reset Workspace";

  const confirmDialogCancelLabel =
    confirmDialog?.kind === "clear" ? "Keep My Work" : "Cancel";

  const confirmDialogOptOutLabel =
    confirmDialog?.kind === "permanentDelete"
      ? "Don’t show this Permanent Delete reminder again."
      : confirmDialog?.kind === "removeFromMenu"
        ? "Don’t show this cooked-meal reminder again."
      : confirmDialog?.kind === "saveToMenu"
      ? "Don’t show this Cook lineup reminder again."
      : confirmDialog?.kind === "stashToVault"
        ? "Don’t show this Vault reminder again."
        : undefined;

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsAuthLoading(true);
    setAuthMessage("");

    let error: { message: string } | null;
    try {
      ({ error } = await signInMealCaddieEmail(supabase.auth, email, window.location.origin));
    } catch (cause) {
      error = { message: cause instanceof Error ? cause.message : "Unable to start sign-in. Please retry." };
    }

    if (error) {
      setAuthMessage(error.message);
    } else {
      setAuthMessage("✨ Check your email for the magic link!");
    }

    setIsAuthLoading(false);
  }

  async function startGoogleLogin() {
    try { return await signInMealCaddieGoogle(supabase.auth, window.location.origin); }
    catch { return { error: { message: "Please sign in from the official MealCaddie website or protected preview." } }; }
  }

  async function handleGoogleLogin() {
    setIsAuthLoading(true);
    setAuthMessage("");

    const { error } = await startGoogleLogin();

    if (error) {
      setAuthMessage(error.message);
      setIsAuthLoading(false);
      return;
    }

    setAuthMessage("Redirecting to Google...");
  }

  async function handleSwitchGoogleAccount() {
    setIsAuthLoading(true);
    setAuthMessage("");

    const { error: signOutError } = await supabase.auth.signOut({ scope: "local" });

    if (signOutError) {
      setAuthMessage(signOutError.message);
      setIsAuthLoading(false);
      return;
    }

    const { error } = await startGoogleLogin();

    if (error) {
      setAuthMessage(error.message);
      setIsAuthLoading(false);
      return;
    }

    setAuthMessage("Redirecting to Google account chooser...");
  }

  const rehydrateMealRecord = useCallback((
    record: Partial<MealPlanItem> | GenerateListResponse["desserts"][number] | null | undefined,
    fallback: Partial<MealPlanItem> = {},
  ): MealPlanItem | null => {
    const resolvedName = safeTrim(
      "name" in (record ?? {})
        ? (record as Partial<MealPlanItem>).name
        : (record as GenerateListResponse["desserts"][number] | undefined)?.title,
    );

    if (!resolvedName) {
      return null;
    }

    const resolvedNotes = safeTrim(
      "notes" in (record ?? {})
        ? (record as Partial<MealPlanItem>).notes
        : (record as GenerateListResponse["desserts"][number] | undefined)?.description,
    );

    const rawIngredients =
      record && "ingredients" in record && Array.isArray(record.ingredients)
        ? record.ingredients
        : [];

    const hydratedIngredients = (rawIngredients || [])
      .filter((ingredient: any) =>
        Boolean(ingredient && typeof ingredient === "object" && ingredient.name),
      )
      .map((ingredient: any) => ({
        ...ingredient,
        name: safeTrim(ingredient.name || ""),
        amount: safeTrim(ingredient.amount || ""),
        price: typeof ingredient.price === "number" ? ingredient.price : 0,
      })) as IngredientItem[];

    const rawInstructions =
      record &&
      "instructions" in record &&
      Array.isArray((record as Partial<MealPlanItem>).instructions)
        ? (record as Partial<MealPlanItem>).instructions
        : [];

    return {
      dbId: fallback.dbId,
      user_id: safeTrim(
        fallback.user_id ?? ("user_id" in (record ?? {})
          ? (record as Partial<MealPlanItem>).user_id
          : undefined),
      ),
      day: safeTrim(
        ("day" in (record ?? {}) ? (record as Partial<MealPlanItem>).day : undefined) ??
          fallback.day,
      ),
      name: resolvedName,
      servings:
        Number(
          ("servings" in (record ?? {})
            ? (record as Partial<MealPlanItem>).servings
            : undefined) ?? fallback.servings,
        ) || 2,
      notes: resolvedNotes,
      description: record && "description" in record && typeof record.description === "string" ? record.description : undefined,
      dietaryRestrictions: record && "dietaryRestrictions" in record && typeof record.dietaryRestrictions === "string" ? record.dietaryRestrictions : undefined,
      recipeMode: record?.recipeMode === "pantry-only" || record?.recipeMode === "pantry-and-store" ? record.recipeMode : undefined,
      recipeProof: record && typeof record.recipeProof === "string" ? record.recipeProof : undefined,
      cookMethod: cookMethodIds.find(id=>id===record?.cookMethod),
      pantryBatchId: record && typeof record.pantryBatchId === "string" ? record.pantryBatchId : undefined,
      occurrenceId: typeof record?.occurrenceId==="string" ? record.occurrenceId : fallback.dbId!==undefined ? String(fallback.dbId) : undefined,
      scheduledDay: normalizeCookingDay(record && "scheduledDay" in record ? record.scheduledDay : undefined),
      ingredients: hydratedIngredients,
      instructions: (rawInstructions || []).filter(
        (instruction): instruction is string => typeof instruction === "string",
      ),
      imageUrl: safeTrim(
        ("imageUrl" in (record ?? {}) ? (record as Partial<MealPlanItem>).imageUrl : undefined) ??
          fallback.imageUrl,
      ) || undefined,
    };
  }, []);

  const fetchSavedMeals = useCallback(async (userId: string) => {
    if (!userId) {
      return { dinners: [], desserts: [] };
    }

    const savedMealRows = await fetchSavedMealRows(userId);

    const sanitized = savedMealRows.map((row: SmartCartSavedMealRow) => ({
      ...row,
      name: safeTrim((row as { name?: string }).name),
      ingredients: Array.isArray((row as { ingredients?: unknown[] }).ingredients)
        ? ((row as { ingredients?: IngredientItem[] }).ingredients ?? [])
        : [],
      instructions: Array.isArray((row as { instructions?: unknown[] }).instructions)
        ? ((row as { instructions?: string[] }).instructions ?? [])
        : [],
    }));

    const dinners = sanitized
      .filter((row) => row.type === "dinner" || row.type === "breakfast" || row.type === "lunch")
      .map((row) =>
        rehydrateMealRecord((row.recipe_data ?? { ...row, name: row.meal_title }) as Partial<MealPlanItem> | null, {
          dbId: row.id ?? undefined,
          user_id: safeTrim(row.user_id),
          day: row.type === "breakfast" ? "Breakfast" : row.type === "lunch" ? "Lunch" : "",
        }),
      )
      .filter((meal): meal is MealPlanItem => Boolean(meal));

    const desserts = sanitized
      .filter((row) => row.type === "sweet_treat")
      .map((row, index) =>
        rehydrateMealRecord(
          row.recipe_data as GenerateListResponse["desserts"][number] | null,
          {
            dbId: row.id ?? undefined,
            user_id: safeTrim(row.user_id),
            day: `Sweet Treat ${index + 1}`,
            servings: Number(formState.householdSize) || 2,
          },
        ),
      )
      .filter((meal): meal is MealPlanItem => Boolean(meal));

    return { dinners, desserts };
  }, [formState.householdSize, rehydrateMealRecord]);

  const loadSessionFromCloud = useCallback(async (userId: string) => {
    const scope=`${userId}:${canPersistPantryMemory ? "cloud" : "device"}`;
    if (cloudLoadInFlight.current === scope) return;
    cloudLoadInFlight.current = scope;
    setCloudLoadingUser(userId);
    const draft = recoverWeekDraft<MealPlanItem>(loadStoredJson(weekDraftKey(userId)), userId);
    const pendingPantryKey=`${weekDraftKey(userId)}:pantry-review`;
    if (draft?.dirty) {
      setWeeklyMenu(draft.dinners);
      setSavedDesserts(draft.desserts);
    }
    setCloudSyncMessage("Loading your saved week...");
    try {
      const [ownedPantryItems, { dinners: hydratedDinners, desserts: hydratedDesserts }] =
        await Promise.all([
          canPersistPantryMemory ? requestCloudInventory(userId).then(state=>({entries:state.entries,supportsQuantities:true,state})).catch(error=>{
            if (error instanceof InventoryRequestFailure && error.code==="unavailable") return fetchPantrySnapshot(userId).then(result=>({...result,state:null}));
            throw error;
          }) : Promise.resolve({entries:[],supportsQuantities:false,state:null}),
          fetchSavedMeals(userId),
        ]);

      if (currentInventoryScope.current !== scope) return;
      // Retain an older account-owned unsynced lineup during the first upgrade.
      const legacyDinners = loadStoredJson<MealPlanItem[]>(SMART_CART_WEEKLY_MENU_STORAGE_KEY);
      const legacyDesserts = loadStoredJson<MealPlanItem[]>(SMART_CART_SAVED_DESSERTS_STORAGE_KEY);
      const ownedLegacyDinners = Array.isArray(legacyDinners) ? legacyDinners.filter((meal) => meal?.user_id === userId) : [];
      const ownedLegacyDesserts = Array.isArray(legacyDesserts) ? legacyDesserts.filter((meal) => meal?.user_id === userId) : [];
      const recoverLegacy = !draft && (ownedLegacyDinners.length > 0 || ownedLegacyDesserts.length > 0);
      const resolvedWeeklyMenu = draft?.dirty ? draft.dinners : recoverLegacy ? ownedLegacyDinners : hydratedDinners;
      const resolvedSavedDesserts = draft?.dirty ? draft.desserts : recoverLegacy ? ownedLegacyDesserts : hydratedDesserts;
      const resolvedPantryEntries=ownedPantryItems.entries;
      const resolvedPantryItems=pantryCloudPayload(resolvedPantryEntries);
      setPantryCloudReady(ownedPantryItems.supportsQuantities);
      if(canPersistPantryMemory){
        const storedDraft=loadStoredJson<{owner:string;entries:PantryEntry[]}>(pendingPantryKey);
        if(storedDraft?.owner===userId)setOlderPantryDraft(storedDraft);
        const useDraft=draft?.dirty && (!ownedPantryItems.state || draft.pantryRevision===ownedPantryItems.state.revision);
        if(ownedPantryItems.state && draft?.dirty && !useDraft){
          const backup={owner:userId,entries:normalizePantry(draft.pantryEntries??draft.pantry)};
          saveStoredJson(pendingPantryKey,backup);
          setOlderPantryDraft(backup);
        }
        setCloudInventory(ownedPantryItems.state ? {owner:userId,inventory:ownedPantryItems.state} : null);
        setPantrySnapshot({owner:userId,ready:true,entries:normalizePantry(useDraft ? draft?.pantryEntries??draft?.pantry : resolvedPantryEntries),cloud:true});
        setFullyStocked(new Set());setRunningLow(new Set());setRestock(new Set());
      }

      setWeeklyMenu(resolvedWeeklyMenu);
      setSavedDesserts(resolvedSavedDesserts);
      setSavedSnapshot(weekSnapshot(hydratedDinners, hydratedDesserts, canPersistPantryMemory ? resolvedPantryItems : null));
      setLoadedCloudUser(userId);
      setSaveStatus("idle");
    } catch (error) {
      if (currentInventoryScope.current !== scope) return;
      if (draft?.dirty) setRecoveredDraftUser(userId);
      setCloudSyncMessage(`Could not load your saved week. Retry Save will retry loading first. ${saveErrorMessage(error)}`);
      setSaveStatus("error");
    } finally {
      if (cloudLoadInFlight.current === scope) {
        cloudLoadInFlight.current = null;
        setCloudLoadingUser((current) => current === userId ? null : current);
      }
    }
  }, [canPersistPantryMemory, fetchSavedMeals]);

  const loadArchivedMeals = useCallback(async () => {
    if (!user?.id) {
      return;
    }

    setIsVaultLoading(true);
    setVaultLoadError(null);
    try {
      const archivedMealRows = await fetchArchivedMealRows(user.id);
      if (currentUserId.current !== user.id) return;

      const hydratedVaultMeals = archivedMealRows
        .map((row: SmartCartArchivedMealRow) =>
          rehydrateMealRecord(
            ((row as { recipe_data?: unknown }).recipe_data ??
              row) as
              | Partial<MealPlanItem>
              | GenerateListResponse["desserts"][number]
              | null,
            {
              dbId: (row as { id?: number | string | null }).id ?? undefined,
              user_id: safeTrim((row as { user_id?: string | null }).user_id),
              day:
                safeTrim((row as { type?: string | null }).type).toLowerCase() ===
                "sweet_treat"
                  ? "Sweet Treat"
                  : row.type === "breakfast" ? "Breakfast" : row.type === "lunch" ? "Lunch" : "",
              servings: Number(formState.householdSize) || 2,
            },
          ),
        )
        .filter((meal): meal is MealPlanItem => Boolean(meal));

      setArchivedMeals(hydratedVaultMeals);
    } catch (error) {
      if (currentUserId.current !== user.id) return;
      console.error("Vault Load Error:", error);
      setVaultLoadError(`Could not load your Vault. ${saveErrorMessage(error)}`);
    } finally {
      if (currentUserId.current === user.id) setIsVaultLoading(false);
    }
  }, [formState.householdSize, rehydrateMealRecord, user?.id]);

  useEffect(() => {
    const userId = user?.id || "";
    if (!userId || isProfileLoading || !membershipProfile || loadedCloudUser === userId) {
      return;
    }

    void loadSessionFromCloud(userId);
  }, [loadSessionFromCloud, user?.id, isProfileLoading, membershipProfile, loadedCloudUser]);

  useEffect(() => {
    void loadArchivedMeals();
  }, [loadArchivedMeals]);

  async function saveSessionToCloud() {
    const userId = user?.id || "";
    if (!userId || saveInFlight.current) {
      return;
    }

    if (loadedCloudUser !== userId) {
      if (isProfileLoading || !membershipProfile) return;
      await loadSessionFromCloud(userId);
      return;
    }

    saveInFlight.current = true;
    const snapshotBeingSaved = currentSnapshot;
    setIsSaving(true);
    setSaveStatus("saving");
    setCloudSyncMessage("");

    try {
      const activeDessertRows = savedDesserts.map((dessert) => ({
        meal_title: dessert.name,
        recipe_data: {
          ...dessert,
        },
        type: "sweet_treat",
        status: "active_week",
        user_id: userId,
      }));

      const weeklyMenuRows = [
        ...weeklyMenu.map((meal) => ({
          meal_title: meal.name,
          recipe_data: meal,
          type: getMealKind(meal),
          status: "active_week",
          user_id: userId,
        })),
        ...activeDessertRows,
      ];

      if(canPersistPantryMemory&&!pantryCloudReady)throw new Error("Pantry quantity storage is not yet available. Your device draft is preserved; the reviewed database update is required before cloud sync.");
      const pantryToSave=canPersistPantryMemory && (!cloud || pantryDirty) ? pantryPayload : null;
      const revision=await saveWeekToCloud(userId, weeklyMenuRows, pantryToSave, pantryToSave ? cloud?.revision : undefined);
      if (currentUserId.current !== userId) return;
      if(revision!==undefined && pantryToSave) setCloudInventory(previous=>previous?.owner===userId
        ? {...previous,inventory:{...previous.inventory,revision,entries:normalizePantry(pantryToSave)}} : previous);
      setSavedSnapshot(snapshotBeingSaved);
      const stillSaved = currentSnapshotRef.current === snapshotBeingSaved;
      setSaveStatus(stillSaved ? "saved" : "idle");
      setCloudSyncMessage(stillSaved ? "Your week is saved to cloud." : "The earlier version was saved. Save again to sync your latest changes.");
    } catch (error) {
      if (currentUserId.current !== userId) return;
      setCloudSyncMessage(
        `Save failed. ${localSaveFailed ? "Keep this page open and retry." : "Your draft is still on this computer."} ${saveErrorMessage(error)}`,
      );
      setSaveStatus("error");
    } finally {
      saveInFlight.current = false;
      setIsSaving(false);
    }
  }

  async function handleWaitlistSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!safeTrim(waitlistEmail)) {
      return;
    }

    setWaitlistStatus("submitting");

    try {
      const response = await fetch(SMART_CART_WAITLIST_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ email: safeTrim(waitlistEmail) }),
      });

      if (!response.ok) {
        throw new Error("Failed to join the waitlist.");
      }

      setWaitlistStatus("success");
      setWaitlistEmail("");
    } catch (error) {
      setWaitlistStatus("error");
      setRequestError(
        error instanceof Error ? error.message : "Failed to join the waitlist.",
      );
    }
  }

  async function handleUpgradeToPlus() {
    const userId = safeTrim(user?.id);

    if (!userId) {
      showToast("Please sign in to preview MealCaddie Plus.", "info");
      return;
    }

    if (isPlusMember) {
      showToast("This account is already on MealCaddie Plus.", "info");
      return;
    }

    setWaitlistEmail((current) => current || safeTrim(user?.email));
    navigateToStage("vault");
    showToast("MealCaddie Plus is not taking payments yet. Join the waitlist for early access.", "info");
  }

  async function handleReplaceMeal(meal: MealPlanItem, index: number) {
    if (!generatedPlan) {
      return;
    }

    const mealKey = mealVersionKey(meal);
    const budget = Number(formState.budget);
    const householdSize = Number(formState.householdSize);
    const currentMealsContext = Array.from(
      new Set(
        [...(generatedPlan.meals ?? []), ...weeklyMenu]
          .map((menuMeal) => safeTrim(menuMeal.name))
          .filter((name) => name && name !== safeTrim(meal.name)),
      ),
    ).join(", ");

    const claim = JSON.stringify([planOwner, "dinner", mealKey]);
    if (replacementInFlight.current.has(claim)) return;
    replacementInFlight.current.add(claim);
    setReplacingMealKey(mealKey);
    setRequestError(null);
    // Record the user's rejection even if the replacement provider fails. Scope
    // it to this identity; switching accounts never reuses another user's list.
    setRejectedHistory(current => ({ owner: planOwner, entries: recentRejections([
      { title: meal.name, rejectedAt: new Date().toISOString() },
      ...(current.owner === planOwner ? current.entries : []),
    ]) }));

    try {
      const response = await fetch("/api/replace-meal", {
        method: "POST",
        headers: await getMealRequestHeaders(user?.id),
          body: JSON.stringify({
            budget,
            diet: dietForGeneration(formState.diet),
            cuisinePreference: isPlusMember ? safeTrim(formState.cuisinePreference) : "",
            householdSize,
            combinedPantryItems: combinedPantryItems.join(", "),
            rejectedMealTitle: meal.name,
            originalRecipe: { ...recipeSourceFields(meal), originalDietaryRestrictions: meal.dietaryRestrictions },
            mealSourceMode: formState.mealSourceMode,
            mealType: getMealKind(meal),
            prepTime: formState.prepTime,
            adventureLevel: formState.adventureLevel,
            mustHaveIngredient: safeTrim(formState.mustHaveIngredient),
            avoidIngredients: safeTrim(formState.avoidIngredients),
            availableEquipment: formState.availableEquipment,
          existingMeals: currentMealsContext || existingMealTitles,
          currentMealsContext,
          recentRejectedMeals,
        }),
      });

      const data = (await response.json()) as ReplaceMealResponse & {
        error?: string;
      };

      if (currentPlanOwner.current !== planOwner) return;

      if (!response.ok) {
        setRequestError(`Error ${response.status}: ${data.error || "Request failed."}`);
        return;
      }

      const replacementMeal: MealPlanItem = {
        user_id: safeTrim(meal.user_id) || safeTrim(user?.id),
        day: meal.day,
        name: data.title,
        servings: data.servings ?? meal.servings,
        description: data.description,
        dietaryRestrictions: data.dietaryRestrictions ?? formState.diet,
        recipeMode: data.recipeMode,
        recipeProof: data.recipeProof,
        notes: `Approx. prep time: ${data.prepTime} minutes.`,
        ingredients: replacementIngredientItems(data.ingredients),
      };

      setGeneratedPlan((current) => {
        if (!current) {
          return current;
        }

        const nextMeals = [...current.meals];
        if (currentPlanOwner.current !== planOwner || nextMeals[index] !== meal) return current;
        nextMeals[index] = replacementMeal;

        const nextPlan = {
          ...current,
          meals: nextMeals,
        };

        persistGeneratedPlan(nextPlan);
        return nextPlan;
      });

      setWeeklyMenu((current) =>
        current.map((savedMeal) =>
          mealVersionKey(savedMeal) === mealKey
            ? replaceScheduledRecipe(savedMeal,replacementMeal)
            : savedMeal,
        ),
      );

      if (
        activeRecipeMeal &&
        mealVersionKey(activeRecipeMeal) === mealKey
      ) {
        setActiveRecipeMeal(current=>current&&mealVersionKey(current)===mealKey?replaceScheduledRecipe(current,replacementMeal):current);
      }
    } catch (error) {
      setRequestError(
        error instanceof Error ? error.message : "Failed to replace meal.",
      );
    } finally {
      replacementInFlight.current.delete(claim);
      setReplacingMealKey(current => current === mealKey ? null : current);
    }
  }

  if (!hasResolvedAuthSession || (!user && !hasContinuedAsGuest)) {
    return <SmartCartWelcome
      ready={hasResolvedAuthSession}
      busy={isAuthLoading}
      email={email}
      message={authMessage}
      onEmailChange={setEmail}
      onGoogleLogin={handleGoogleLogin}
      onEmailLogin={handleLogin}
      onContinueAsGuest={() => {
        setHasContinuedAsGuest(true);
        navigateToStage(weeklyMenu.length || savedDesserts.length ? "week" : "plan");
        window.scrollTo({ top: 0, behavior: "instant" });
      }}
    />;
  }

  return (
      <PlannerShell view={activeView} onNavigate={navigateToStage} onAccount={() => setIsAccountOpen(true)}
        status={<>
        <SmartCartGenerationProgress phase={generation.showProgress && isLoading ? generation.job?.status === "queued" ? "queued" : "building" : null} includeDessert={Boolean(generation.job?.input.includeDessert ?? formState.includeDessert)} includeBreakfast={Boolean(generation.job?.input.includeBreakfast ?? formState.includeBreakfast)} includeLunch={Boolean(generation.job?.input.includeLunch ?? formState.includeLunch)} onContinue={() => generation.setShowProgress(false)} />
        {generation.recovery ? <div className="mb-4 w-full max-w-7xl rounded-2xl border border-pine/20 bg-white p-4">
          <p role="status" className="text-sm text-ink/80">
            {generation.statusCheck !== "confirmed"
              ? "Checking the status of your blocked planning request."
              : generation.recovery.status === "queued" || generation.recovery.status === "running"
                ? "Current kitchen preferences block this request. Wait for it to finish before starting another plan."
                : generation.recovery.status === "failed"
                  ? "This planning request ended. Review your current kitchen preferences before generating again."
                  : "A planning request was blocked. Review your current kitchen preferences before generating again."}
          </p>
          {activeView !== "today" ? <button type="button" className="mt-1 min-h-11 text-sm font-semibold text-pine underline" onClick={() => void reviewGenerationRecovery()}>
            Review current kitchen preferences
          </button> : null}
        </div> : null}
        {(isLoading || generation.message) ? <div className="w-full max-w-7xl mb-4 rounded-2xl border border-pine/20 bg-white p-4" role="status" aria-live="polite">
          <p className="text-sm text-ink/80">{generation.message || (generation.job?.status === "queued" ? "Your plan is saved and waiting to start. You can keep using MealCaddie." : "Your plan is being prepared. You can leave and return to your finished meal options.")}</p>
          {isLoading && activeView !== "today" ? <button type="button" onClick={() => generation.setShowProgress(true)} className="mt-2 min-h-11 text-sm font-semibold text-pine underline">View planning progress</button> : null}
        </div> : null}
        {activeView === "today" || activeView === "week" ? <PersonalizedWelcome /> : null}
        </>}
        overlays={<>
        <SmartCartStoreMode
          open={isStoreMode} onClose={() => setIsStoreMode(false)}
          pantryCheck={pantryCheck}
          groups={displayGroceriesByCategory} checkedItems={checkedItems} customItems={customItems}
          onToggleItem={toggleCheckedItem} onRemoveItem={removeGroceryItem}
          onCheckCustom={setCustomItemChecked} onRemoveCustom={removeCustomItem}
          undoMessage={undoMessage} onUndo={undoLastGroceryAction}
        />
        {showLaunchAnimation ? (
          <div
            aria-label="MealCaddie is opening"
            className="fixed inset-0 z-[70] flex items-center justify-center overflow-hidden bg-[#f8f0df]"
            role="status"
          >
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_35%_25%,rgba(248,180,109,0.34),transparent_30%),radial-gradient(circle_at_68%_72%,rgba(79,112,84,0.24),transparent_32%)]" />
            <div className="launch-cart-scene relative flex flex-col items-center px-6 text-center">
              <div className="launch-cart-badge mb-5 rounded-full border border-white/80 bg-white/70 px-4 py-2 text-xs font-bold uppercase tracking-[0.28em] text-pine shadow-lg backdrop-blur">
                MealCaddie
              </div>
              <div className="launch-cart-track relative h-28 w-72 max-w-[80vw]">
                <div className="launch-cart-shadow absolute bottom-2 left-1/2 h-4 w-40 -translate-x-1/2 rounded-full bg-ink/10 blur-sm" />
                <svg
                  aria-hidden="true"
                  className="launch-cart-icon absolute bottom-2 left-1/2 h-24 w-24 -translate-x-1/2 text-pine"
                  fill="none"
                  viewBox="0 0 120 120"
                >
                  <path
                    d="M25 28h10l10 45h43l9-31H43"
                    stroke="currentColor"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="7"
                  />
                  <path
                    d="M48 42c4-13 20-13 24 0"
                    stroke="#f39a63"
                    strokeLinecap="round"
                    strokeWidth="7"
                  />
                  <path
                    d="M56 42c-4-9 1-18 10-21 4 8 2 17-6 22"
                    fill="#8faa73"
                  />
                  <circle cx="52" cy="88" fill="#1b120d" r="7" />
                  <circle cx="84" cy="88" fill="#1b120d" r="7" />
                  <path
                    d="M47 56h42"
                    stroke="currentColor"
                    strokeLinecap="round"
                    strokeWidth="5"
                  />
                </svg>
              </div>
              <p className="launch-cart-title mt-6 font-display text-4xl text-ink">
                Carry less of the week.
              </p>
              <p className="launch-cart-copy mt-3 max-w-sm text-sm leading-6 text-ink/65">
                Pantry checked. Cart warmed up. Your calmer meal plan is ready.
              </p>
            </div>
          </div>
        ) : null}
        <SmartCartFeedback
          undoMessage={mealUndo?.storageKey === cookedStorageKey
            ? !mealUndo.sweetTreat && !hasRoomForMeal(weeklyMenu, mealUndo.meal) && !weeklyMenu.some((item) => item.day === mealUndo.meal.day && item.name === mealUndo.meal.name)
              ? `This Week is full. Make room to restore ${mealUndo.meal.name}, then use Undo.`
              : `${mealUndo.meal.name} marked cooked. Undo to put it back in This Week.`
            : null}
          onUndo={handleUndoCookedMeal}
          onDismissUndo={() => setMealUndo(null)}
        confirmBody={confirmDialogBody}
        confirmCancelLabel={confirmDialogCancelLabel}
        confirmConfirmLabel={confirmDialogConfirmLabel}
        confirmOpen={Boolean(confirmDialog)}
        confirmBusy={confirmBusy}
        confirmOptOutChecked={confirmDontShowAgain}
        confirmOptOutLabel={confirmDialogOptOutLabel}
        confirmTitle={confirmDialogTitle}
        onCancelConfirm={() => {
          setConfirmDialog(null);
          setConfirmDontShowAgain(false);
        }}
        onConfirm={() => {
          void handleConfirmDialogConfirm();
        }}
        onToggleConfirmOptOut={() => setConfirmDontShowAgain((current) => !current)}
        toastMessage={toastMessage}
        toastTone={toastTone}
      />
      {mealToSchedule ? <SmartCartScheduleDialog key={`${mealToSchedule.meal.day}::${mealToSchedule.meal.name}`} meal={mealToSchedule.meal} meals={weeklyMenu} editing={mealToSchedule.editing} onClose={() => setMealToSchedule(null)} onAdd={(day,mode="move") => {
        if(mealToSchedule.editing){handleScheduleMeal(mealToSchedule.meal,day,mode);setMealToSchedule(null);return;}
        if(!isSweetTreatMeal(mealToSchedule.meal)&&!hasRoomForMeal(weeklyMenu,mealToSchedule.meal)){showToast("Your weekly meal selection is full. Remove a meal before adding another.","info");return;}
        const result=assignCookingDay(weeklyMenu,mealToSchedule.meal,day,mode);
        if(!result.ok){showToast(result.message,"info");return;}
        if(mode==="swap"&&!isSweetTreatMeal(mealToSchedule.meal))setWeeklyMenu(result.meals.filter(item=>!(item.day===mealToSchedule.meal.day&&item.name===mealToSchedule.meal.name)));
        const meal = setCookingDay(mealToSchedule.meal, day);
        const fromVault = mealToSchedule.fromVault;
        setMealToSchedule(null);
        if (fromVault) performRestoreMeal(meal); else performSaveToWeeklyMenu(meal);
      }} /> : null}
      <SmartCartAccountDialog open={isAccountOpen} onClose={() => setIsAccountOpen(false)}
        authMessage={authMessage} email={email} isAuthLoading={isAuthLoading} isProfileLoading={isProfileLoading}
        onEmailChange={setEmail} onGoogleLogin={handleGoogleLogin} onSwitchGoogleAccount={handleSwitchGoogleAccount}
        onUpgrade={handleUpgradeToPlus} onLoginSubmit={handleLogin}
        onSignOut={() => { void supabase.auth.signOut(); }}
        betaEnabled={betaFeature?.betaEnabled} betaExpiresAt={betaFeature?.expiresAt} userPlan={membershipProfile?.plan ?? null} userEmail={safeTrim(user?.email)} />
      <SmartCartRecipeModal
        diet={formState.diet}
        userId={safeTrim(user?.id)}
        onCooked={activeRecipeMeal && [...weeklyMenu, ...savedDesserts].some(meal => mealVersionKey(meal)===mealVersionKey(activeRecipeMeal)) ? () => { closeRecipeModal(); void handleRemoveFromWeeklyMenu(activeRecipeMeal); } : undefined}
        onRecordCooking={user && activeRecipeMeal ? openCookingReview : undefined}
        activeRecipe={activeRecipe}
        activeRecipeMeal={activeRecipeMeal}
        onClose={closeRecipeModal}
        recipeError={recipeError}
        recipeLoadingMeal={recipeLoadingMeal}
        onReviewPantry={()=>{closeRecipeModal();navigateToStage("pantry");}}
      />
        </>}>
        <PlannerPanel view="today" active={activeView === "today"}>
          <TodaySummary
            onNavigate={navigateToStage}
            meals={sortScheduledMeals([...weeklyMenu, ...savedDesserts]).flatMap(meal => {
              const day = normalizeCookingDay(meal.scheduledDay);
              return day ? [{ name: meal.name, day }] : [];
            })}
            hasSelectedMeals={weeklyMenu.length + savedDesserts.length > 0}
            groceryCount={groceryCount}
            pantryCheckCount={checkPantryItems.length}
            collectedCount={collectedCount}
            vaultCount={archivedMeals.length}
            hasOptions={hasMealSurfaceContent}
            isPlanning={isLoading}
            loading={loadingKitchen}
            loadError={kitchenLoadError}
            onRetryWeek={user ? () => void loadSessionFromCloud(user.id) : undefined}
            onViewProgress={() => generation.setShowProgress(true)}
            onReviewRecovery={generation.recovery ? () => void reviewGenerationRecovery() : undefined}
            onReviewPantry={openShoppingPantryCheck}
            preparedCount={preparedCount}
          />
        </PlannerPanel>
        <PlannerPanel view="week" active={activeView === "week"}>{weekDashboard}</PlannerPanel>
            <PlannerPanel view="pantry" active={activeView === "pantry"}>
          <p className="mb-4 max-w-xl text-sm text-ink/75">{canPersistPantryMemory ? "Track what you have on hand. Save your week and Pantry to sync across devices." : "Track what you have on hand. Confirmed purchases stay on this device. Plus syncs Pantry across devices."}</p>
          {kitchenLoadError && canPersistPantryMemory ? <p role="alert" className="mb-3 rounded-xl border border-berry/25 bg-white p-3 text-sm">{kitchenLoadError}</p> : null}
          {inventoryNotice?.owner===planOwner ? <p role="status" className="mb-3 text-sm text-pine">{inventoryNotice.text}</p> : null}
          {olderPantryDraft?.owner===planOwner ? <details className="mb-3 rounded-xl border border-pine/15 bg-white p-3">
            <summary className="min-h-11 cursor-pointer font-semibold text-pine">Compare earlier Pantry edits</summary>
            <p className="mb-2 text-sm">These earlier edits were kept separately. Check actual stock before entering any of these amounts.</p>
            <ul className="space-y-1 text-sm">{olderPantryDraft.entries.map(entry=><li key={entry.name}>{entry.name} · {stockLabel(entry)}</li>)}</ul>
          </details> : null}
          {device.state && device.needsConfirmation && !remeasureReady ? <section aria-labelledby="purchased-stock-title" className="mb-4 rounded-2xl border border-pine/25 bg-white p-4">
            <h2 id="purchased-stock-title" className="font-display text-xl text-pine">Check stock from this device</h2>
            <p className="mb-2 text-sm">{device.measuredExpired ? "Measure current stock again before using older amounts." : "Check that the saved amounts still match what you have on hand."}</p>
            <details className="mb-2"><summary className="min-h-11 cursor-pointer py-2 font-semibold text-pine">See saved amounts</summary>
              <ul className="space-y-1 text-sm">{device.state.entries.map(entry=><li key={entry.name}>{entry.name} · {stockLabel(entry)}</li>)}</ul>
            </details>
            <button type="button" className="min-h-11 rounded-full bg-pine px-4 text-sm font-semibold text-white" onClick={reviewDevicePantry}>{device.measuredExpired ? "Start measuring current stock" : "These amounts still match"}</button>
          </section> : null}
          {cloud && pantryDirty ? <div className="mb-3 flex flex-wrap gap-2">
            <button type="button" className="min-h-11 rounded-full bg-pine px-4 text-sm font-semibold text-white" onClick={()=>void saveSessionToCloud()} disabled={isSaving}>Save Week and Pantry</button>
            <button type="button" className="min-h-11 px-3 text-sm font-semibold text-pine underline" onClick={()=>void refreshInventory().catch(error=>setInventoryNotice({owner:planOwner,text:saveErrorMessage(error)}))}>Load current Pantry</button>
          </div> : null}
          {device.state && (pantryDirty || remeasureReady) && (!device.needsConfirmation || remeasureReady) ? <button type="button" className="mb-3 min-h-11 rounded-full bg-pine px-4 text-sm font-semibold text-white" onClick={()=>void saveFreePantry()} disabled={savingDevicePantry}>Save pantry edits on this device</button> : null}
          {!device.state && freeActivePantry.recovered ? <section aria-labelledby="pantry-recovery-title" className="mb-4 rounded-2xl border border-pine/25 bg-white p-4">
            <h2 id="pantry-recovery-title" className="font-display text-xl text-pine">Review amounts from this device</h2>
            <p className="mt-2 text-sm">These are measurements from your active plan. Check what is still on hand. Your current pantry edits take priority.</p>
            <details className="mt-2 text-sm"><summary className="min-h-11 cursor-pointer py-3 font-semibold text-pine">See remembered amounts</summary>
              <ul className="space-y-1 pb-2">{freeActivePantry.recovered.current.map(item=><li key={item.name}>{item.name} · {item.quantity===undefined?"Amount unknown":formatQuantity({value:item.quantity,unit:item.unit??""})}</li>)}</ul>
            </details>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="min-h-11 rounded-full bg-pine px-4 py-2 text-sm font-semibold text-white" onClick={()=>{
                const recovered=freeActivePantry.confirm(pantryEntries);
                if(recovered){applyPantryEntries(recovered);showToast("Current pantry updated for this device.","success");}
                else showToast("Saved measurements are unavailable. Enter current amounts below.","info");
              }}>These amounts still match</button>
              <button type="button" className="min-h-11 px-3 font-semibold text-pine underline" onClick={()=>freeActivePantry.clear()}>Forget remembered amounts</button>
            </div>
          </section>:null}
          {freeActivePantry.storageFailed?<p role="status" className="mb-3 text-sm text-berry">This browser could not remember the active plan pantry. Enter current amounts again after restarting.</p>:null}
          <div>
            {activeView === "pantry" ? (
              pantrySnapshot.owner === planOwner && pantrySnapshot.ready
                ? <SmartCartPantryEditor key={planOwner} entries={pantryEntries} options={pantryQuickSelectOptions} onChange={changePantryEntries} requirements={pantryRequirements} />
                : <p role="status">Loading your pantry…</p>
            ) : null}
          </div>
        </PlannerPanel>
        <PlannerPanel view="plan" active={activeView === "plan"}>
            <DietarySafetySummary compact diet={formState.diet} value={generatedPlan} />
            <SmartCartContextForm
              key={planOwner}
              step={ownedPlanning?.step ?? 0}
              canQuickReview={ownedPlanning?.returning}
              onStepChange={(step) => setPlanning(current => current?.owner === planOwner ? { ...current, step } : current)}
              adventureLevelOptions={adventureLevelOptions}
              pantryEditorVisible={activeView === "plan"}
              pantryEntries={pantryEntries}
              onPantryEntriesChange={changePantryEntries}
              pantryRequirements={pantryRequirements}
              equipmentOptions={equipmentOptions}
              featureError={validationError || requestError || generation.message}
              formState={{...formState,diet:weeklyForm.diet}}
              effectiveDiet={formState.diet}
              settingsReady={!!household.snapshot&&!household.snapshot.malformed&&!household.error}
              settingsNotice={household.error||(!household.snapshot?"Checking your current kitchen preferences…":ownedPlanning?.settingsNotice)}
              onRetrySettings={()=>{void household.refresh();}}
              isLoading={isLoading}
              onBudgetChange={budget => setFormState(current => ({ ...current, budget }))}
              onCuisinePreferenceChange={cuisinePreference => setFormState(current => ({ ...current, cuisinePreference }))}
              onDietChange={diet => setFormState(current => ({ ...current, diet }))}
              onHouseholdSizeChange={householdSize => setFormState(current => ({ ...current, householdSize }))}
              onMealSourceModeChange={mealSourceMode => setFormState(current => ({ ...current, mealSourceMode }))}
              onIncludeDessertChange={includeDessert => setFormState(current => ({ ...current, includeDessert }))}
              onMustHaveIngredientChange={mustHaveIngredient => setFormState(current => ({ ...current, mustHaveIngredient }))}
              onAvoidIngredientsChange={avoidIngredients => setFormState(current => ({ ...current, avoidIngredients }))}
              onPrepTimeChange={prepTime => setFormState(current => ({ ...current, prepTime }))}
              onToggleEquipment={equipment => setFormState(current => ({
                ...current, availableEquipment: current.availableEquipment.includes(equipment)
                  ? current.availableEquipment.filter(item => item !== equipment)
                  : [...current.availableEquipment, equipment],
              }))}
              onToggleFeatureLevel={adventureLevel => setFormState(current => ({ ...current, adventureLevel }))}
              onClearForm={handleClearForm}
              onSubmit={handleSubmit}
              pantryQuickSelectOptions={pantryQuickSelectOptions}
              prepTimeOptions={prepTimeOptions}
              userPlan={userPlan}
            />
          </PlannerPanel>

            <PlannerPanel view="meals" active={activeView === "meals"}>
            {generationFailureNotice}
            {generatedPlan ? (
              <>
              {generationHandoff}
              <SmartCartMealSections
                cuisinePreference={formState.cuisinePreference}
                expandedDetailCards={expandedDetailCards}
                generatedPlan={generatedPlan}
                householdSize={Number(formState.householdSize) || 2}
                onArchiveMeal={handleArchiveMeal}
                onReplaceDessert={handleReplaceDessert}
                onReplaceMeal={handleReplaceMeal}
                onSaveToWeeklyMenu={handleSaveToWeeklyMenu}
                onToggleCardDetails={handleToggleCardDetails}
                onToggleDessertSave={handleToggleDessertSave}
                replacingDessertKey={replacingDessertKey}
                replacingMealKey={replacingMealKey}
                savedDessertKeys={savedDessertKeys}
                savedMealKeys={savedMealKeys}
                userPlan={userPlan}
                userId={safeTrim(user?.id)}
                weeklyMenu={weeklyMenu}
              />
              </>
            ) : (
              <div className="rounded-[1.5rem] border border-dashed border-rose-200 bg-rose-50 px-4 py-10 text-center text-ink/60">
                <p className="font-display text-2xl text-ink">Meals will land here</p>
                <p className="mt-3 text-sm leading-7">
                  Build your plan first, then return here to choose your meals and Sweet Treats.
                </p>
                <button type="button" className="mt-2 min-h-11 font-semibold text-pine underline" onClick={() => navigateToStage("plan")}>Open Plan</button>
              </div>
            )}
            </PlannerPanel>

            <PlannerPanel view="shop" active={activeView === "shop"}>
              {grocerySidebar}
          </PlannerPanel>

            <PlannerPanel view="cook" active={activeView === "cook"}>
              <div className="mb-4 flex items-center justify-between gap-3">
                <p className="text-sm text-ink/60">{cloudSyncMessage || "Keep this week ready across devices."}</p>
                <button type="button" disabled={isSaving || cloudLoadingUser === user?.id || !user} onClick={() => void saveSessionToCloud()} className="min-h-11 shrink-0 rounded-full bg-pine px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
                  {saveStatus === "saving" ? "Saving..." : saveStatus === "saved" ? "Saved" : saveStatus === "error" ? "Retry Save" : "Save Week"}
                </button>
              </div>
              {user && !isProfileLoading ? <SmartCartKitchenRecords
                key={inventoryScope} owner={planOwner} mode={inventoryMode} state={inventory} initial={pantryEntries}
                selection={cookingReview?.scope === inventoryScope ? cookingReview.selection : null}
                onClearSelection={() => setCookingReview(null)} onPantry={() => navigateToStage("pantry")} onCommit={commitKitchen}
                blocked={canPersistPantryMemory && !cloud?.kitchen ? "Cooking records are waiting for synced Pantry."
                  : !canPersistPantryMemory && (!device.ready || device.error) ? device.error || "Checking this device’s Pantry."
                  : canPersistPantryMemory && pantryDirty ? "Save your pantry edits before updating cooking records." : ""}
                stockBlocked={pantryNeedsConfirmation ? "Reconfirm current amounts in Pantry before recording cooking."
                  : pantryDirty ? "Save your pantry edits before recording cooking." : ""}
              /> : null}
              <SmartCartCookSections
                {...firstUseGuidance.propsFor("cook")}
                expandedDetailCards={expandedDetailCards}
                onArchiveMeal={handleArchiveMeal}
                onGetRecipe={handleGetRecipe}
                onRemoveFromWeeklyMenu={handleRemoveFromWeeklyMenu}
                onToggleCardDetails={handleToggleCardDetails}
                recipeLoadingMeal={recipeLoadingMeal}
                measuredMealKeys={measuredMealKeys}
                onReviewPantry={()=>navigateToStage("pantry")}
                savedDesserts={savedDesserts}
                weeklyMenu={weeklyMenu}
                onScheduleMeal={handleScheduleMeal} onManageSchedule={meal=>setMealToSchedule({meal,fromVault:false,editing:true})}
              />
            </PlannerPanel>

            <PlannerPanel view="vault" active={activeView === "vault"}>
            <SmartCartLibrarySections
                {...firstUseGuidance.propsFor("vault")}
              archivedMeals={archivedMeals}
              cloudSyncMessage={cloudSyncMessage}
              expandedDetailCards={expandedDetailCards}
              formatCardEyebrow={formatCardEyebrow}
              isSaving={isSaving || cloudLoadingUser === user?.id}
              saveStatus={saveStatus}
              isVaultOpen={isVaultOpen}
              isVaultLoading={isVaultLoading}
              vaultLoadError={vaultLoadError}
              onRetryVault={loadArchivedMeals}
              onGetRecipe={handleGetRecipe}
              onPermanentDelete={handlePermanentDelete}
              onRestoreMeal={handleRestoreMeal}
              onSaveSession={saveSessionToCloud}
              onToggleCardDetails={handleToggleCardDetails}
              onToggleVaultOpen={() => setIsVaultOpen(!isVaultOpen)}
              onWaitlistEmailChange={setWaitlistEmail}
              onWaitlistSubmit={handleWaitlistSubmit}
              recipeLoadingMeal={recipeLoadingMeal}
              userPlan={userPlan}
              userSignedIn={Boolean(user)}
              vaultLimit={FREE_VAULT_LIMIT}
              waitlistEmail={waitlistEmail}
              waitlistStatus={waitlistStatus}
            />
          </PlannerPanel>
      </PlannerShell>
  );
}
