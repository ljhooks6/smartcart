"use client";
import { PANTRY_INGREDIENT_OPTIONS as pantryQuickSelectOptions } from "../lib/ingredient-catalog";
import { DietarySafetySummary } from "./dietary-safety-summary";
import { readHousehold, householdPlanDefaults } from "../lib/account-experience";
import { dietForGeneration } from "../lib/dietary-request-value";
import { pantryQuantityProblem,fitPantryPlan } from "../lib/pantry-plan-quantities";
import {useActivePlanPantry} from "../hooks/use-active-plan-pantry";
import {activePantryForPlan,pantryRecoveryForStorage} from "../lib/active-plan-pantry";
import {cookingTimeLimitMinutes} from "../lib/cooking-time";
import {pantryMealMetadata} from "../lib/pantry-meal-metadata";

import { getMealRequestHeaders } from "../lib/meal-request-headers";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { signInMealCaddieEmail, signInMealCaddieGoogle } from "../lib/auth-redirect";
import { PersonalizedWelcome } from "./account-personalization";
import { MealCaddieLogo } from "./mealcaddie-logo";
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
import { SmartCartHeroHeader } from "./smart-cart-hero-header";
import { SmartCartAccountDialog } from "./smart-cart-account-dialog";
import { SmartCartScheduleDialog } from "./smart-cart-schedule-dialog";
import { bindNewMealOwner, mealsForOwner, assignCookingDay, normalizeCookingDay, setCookingDay, replaceScheduledRecipe, type CookingDay } from "../lib/meal-schedule";
import { replacementIngredientItems } from "../lib/recipe-ingredients";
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

type MealPlanItem = {
  pantryOnly?:boolean;pantryPlanId?:string;generationPlanId?:string;pantrySnapshotAt?:string;pantryTimeLimit?:number;prep_time_minutes?:number;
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
  pantryOnly?:boolean;pantryPlanId?:string;pantrySnapshotAt?:string;
  planning_notice?: string;
  meals: MealPlanItem[];
  restock_items: GroceryListItem[];
  estimated_total_cost: number;
  budget_summary: string;
  upgrade_available: boolean;
  desserts: Array<{
    servings?:number;
    title: string;
    description: string;
    ingredients: IngredientItem[];
    imageUrl?: string;
  }>;
};

type ReplaceMealResponse = {
  generationPlanId?:string;
  title: string;
  description: string;
  prepTime: number;
  ingredients: string[];
};

type ReplaceDessertResponse = {
  generationPlanId?:string;
  title: string;
  description: string;
  ingredients: IngredientItem[];
  imageUrl?: string;
};

type ToastTone = "success" | "error" | "info";
type MobileTab = "week" | "plan" | "meals" | "shop" | "cook" | "vault";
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
const mobileTabs: Array<{
  id: MobileTab;
  label: string;
  shortLabel: string;
  eyebrow: string;
  description: string;
  accentClass: string;
  badgeClass: string;
  panelClass: string;
  shellClass: string;
  headerClass: string;
  statusClass: string;
}> = [
  {
    id: "plan",
    label: "Plan",
    shortLabel: "Plan",
    eyebrow: "Planner",
    description: "Set the week up once around budget, pantry, time, and taste.",
    accentClass: "text-orange-700",
    badgeClass: "bg-orange-100 text-orange-700",
    panelClass: "border-orange-200 bg-[#fff7eb]",
    shellClass: "border-orange-200/80 bg-[#fff7eb]/95",
    headerClass: "border-orange-200 bg-gradient-to-r from-orange-100 via-amber-50 to-white",
    statusClass: "bg-white text-orange-700 shadow-sm",
  },
  {
    id: "meals",
    label: "Meals",
    shortLabel: "Meals",
    eyebrow: "Dinner flow",
    description: "Review breakfast, lunch, dinner, Sweet Treats, and swaps.",
    accentClass: "text-berry",
    badgeClass: "bg-rose-100 text-berry",
    panelClass: "border-rose-200 bg-[#fff8fb]",
    shellClass: "border-rose-200/80 bg-[#fff8fb]/95",
    headerClass: "border-rose-200 bg-gradient-to-r from-rose-100 via-pink-50 to-white",
    statusClass: "bg-white text-berry shadow-sm",
  },
  {
    id: "shop",
    label: "Shop",
    shortLabel: "Shop",
    eyebrow: "Grocery run",
    description: "Use the shopping list, budget progress, and pantry checks together.",
    accentClass: "text-emerald-700",
    badgeClass: "bg-emerald-100 text-emerald-700",
    panelClass: "border-emerald-200 bg-[#f4fbf7]",
    shellClass: "border-emerald-200/80 bg-[#f4fbf7]/95",
    headerClass: "border-emerald-200 bg-gradient-to-r from-emerald-100 via-green-50 to-white",
    statusClass: "bg-white text-emerald-700 shadow-sm",
  },
  {
    id: "cook",
    label: "Cook",
    shortLabel: "Cook",
    eyebrow: "Ready to cook",
    description: "Keep this week's meals handy and clear cooked items safely.",
    accentClass: "text-pine",
    badgeClass: "bg-amber-100 text-pine",
    panelClass: "border-amber-200 bg-[#f8f4ec]",
    shellClass: "border-amber-200/80 bg-[#f8f4ec]/95",
    headerClass: "border-amber-200 bg-gradient-to-r from-amber-100 via-orange-50 to-white",
    statusClass: "bg-white text-pine shadow-sm",
  },
  {
    id: "vault",
    label: "Vault",
    shortLabel: "Vault",
    eyebrow: "Saved library",
    description: "Save favorites, sync your week, and track what is coming next.",
    accentClass: "text-amber-800",
    badgeClass: "bg-amber-100 text-amber-800",
    panelClass: "border-amber-200 bg-[#f7f1e7]",
    shellClass: "border-amber-200/80 bg-[#f7f1e7]/95",
    headerClass: "border-amber-200 bg-gradient-to-r from-amber-100 via-yellow-50 to-white",
    statusClass: "bg-white text-amber-800 shadow-sm",
  },
  {
    id: "week", label: "Your Week", shortLabel: "Week", eyebrow: "Weekly overview",
    description: "Your meals, shopping progress, and next step in one place.",
    accentClass: "text-pine", badgeClass: "bg-green-100 text-pine",
    panelClass: "border-pine/20 bg-[#fffdf8]", shellClass: "border-pine/20 bg-[#fffdf8]/95",
    headerClass: "border-pine/20 bg-white", statusClass: "bg-white text-pine shadow-sm",
  },
];

function MobileTabIcon({
  tab,
  className = "h-4 w-4",
}: {
  tab: MobileTab;
  className?: string;
}) {
  if (tab === "plan" || tab === "week") {
    return (
      <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 24 24">
        <path
          d="M8 5.5h8M8 9.5h8M8 13.5h5M7 4h10a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm0 0v2.5"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.8"
        />
      </svg>
    );
  }

  if (tab === "meals") {
    return (
      <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 24 24">
        <path d="M7 4v7M10 4v7M7 8h3M15 4v16M19 4v7c0 1.657-1.343 3-3 3h-1" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" />
      </svg>
    );
  }

  if (tab === "shop") {
    return (
      <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 24 24">
        <path d="M4.5 7h15l-1.5 8.5H7L4.5 7Zm0 0-.6-2.5H2.5M9 19a.75.75 0 1 1-1.5 0A.75.75 0 0 1 9 19Zm8 0a.75.75 0 1 1-1.5 0A.75.75 0 0 1 17 19Z" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" />
      </svg>
    );
  }

  if (tab === "cook") {
    return (
      <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 24 24">
        <path d="M6 8h12M8 12h8M10 16h4M7 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" />
      </svg>
    );
  }

  return (
    <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 24 24">
      <path d="M12 4.5 6 7.5v4.8c0 3.4 2.16 6.58 6 7.7 3.84-1.12 6-4.3 6-7.7V7.5l-6-3Z" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" />
    </svg>
  );
}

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
  const [planning, setPlanning] = useState<{ owner: string; form: FormState; step: number; returning: boolean } | null>(null);
  const ownedPlanning = planning?.owner === planOwner ? planning : null;
  const formState = ownedPlanning?.form ?? initialFormState;

  function setFormState(update: FormState | ((current: FormState) => FormState)) {
    setPlanning(current => current?.owner === planOwner
      ? { ...current, form: typeof update === "function" ? update(current.form) : update }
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
  const newPantryRequest=useRef<number|null>(null);
  generationInFlight.current = isLoading;
  const [storedGeneratedPlan, setGeneratedPlan] =
    useState<GenerateListResponse | null>(null);
  const [pantrySnapshot,setPantrySnapshot]=useState<{owner:string;ready:boolean;entries:PantryEntry[]}>({owner:"",ready:false,entries:[]});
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
  const [confirmDontShowAgain, setConfirmDontShowAgain] = useState(false);
  const [storedWeeklyMenu, setWeeklyMenu] = useState<MealPlanItem[]>([]);
  const [storedDesserts, setSavedDesserts] = useState<MealPlanItem[]>([]);
  const [storedArchivedMeals, setArchivedMeals] = useState<MealPlanItem[]>([]);
  const currentOwner=user?.id??"";
  const weeklyMenu=useMemo(()=>mealsForOwner(storedWeeklyMenu,currentOwner),[storedWeeklyMenu,currentOwner]);
  const savedDesserts=useMemo(()=>mealsForOwner(storedDesserts,currentOwner),[storedDesserts,currentOwner]);
  const archivedMeals=useMemo(()=>mealsForOwner(storedArchivedMeals,currentOwner),[storedArchivedMeals,currentOwner]);
  const [isVaultOpen, setIsVaultOpen] = useState(false);
  const [replacingMealKey, setReplacingMealKey] = useState<string | null>(null);
  const [replacingDessertKey, setReplacingDessertKey] = useState<string | null>(null);
  const [rejectedHistory, setRejectedHistory] = useState<{ owner: string; entries: RejectedMealEntry[] }>({ owner: "", entries: [] });
  const [expandedDetailCards, setExpandedDetailCards] = useState<Set<string>>(
    new Set(),
  );
  const [hasLoadedGeneratedPlan, setHasLoadedGeneratedPlan] = useState(false);
  const [activeMobileTab, setActiveMobileTab] = useState<MobileTab>("week");
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const [mealToSchedule, setMealToSchedule] = useState<{ meal: MealPlanItem; fromVault: boolean;editing?:boolean } | null>(null);
  useEffect(() => { setMealToSchedule(null); }, [user?.id]);
  const mobileScrollPositions = useRef<Partial<Record<MobileTab, number>>>({});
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
  const generatedPlan=loadedPlanOwner===planOwner?storedGeneratedPlan:null;
  const activePantry=useActivePlanPantry(planOwner,hasResolvedAuthSession&&!isProfileLoading);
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
          setActiveMobileTab("week");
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
    if (!hasResolvedAuthSession) return;
    const stored = loadStoredJson<{ owner: string; form: Partial<FormState>; step: number }>(planningKey);
    const hasDraft = stored?.owner === planOwner && !!stored.form;
    const preferences = readHousehold(user?.user_metadata);
    const defaults = preferences.complete ? householdPlanDefaults(preferences) : {};
    const form = { ...initialFormState, ...defaults, ...(hasDraft ? stored.form : {}),
      pantryItems: "", includeBreakfast: false, includeLunch: false };
    setPlanning(current => current?.owner === planOwner ? current : {
      owner: planOwner, form, step: hasDraft && Number.isInteger(stored.step) ? Math.min(5, Math.max(0, stored.step)) : 0,
      returning: hasDraft || preferences.complete,
    });
    if (user) {
      try {
        const handoffKey = `mealcaddie-household-ready:${user.id}`;
        if (sessionStorage.getItem(handoffKey) === "yes") {
          sessionStorage.removeItem(handoffKey);
          setActiveMobileTab("plan");
        }
      } catch { /* Planning remains available without session storage. */ }
    }
  }, [hasResolvedAuthSession, planOwner, planningKey, user]);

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
    if (hasResolvedAuthSession && !user && guestStorageReady) saveStoredJson(SMART_CART_WEEKLY_MENU_STORAGE_KEY, weeklyMenu);
  }, [hasResolvedAuthSession, user, guestStorageReady, weeklyMenu]);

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
    if (hasResolvedAuthSession && !user && guestStorageReady) saveStoredJson(SMART_CART_SAVED_DESSERTS_STORAGE_KEY, savedDesserts);
  }, [hasResolvedAuthSession, user, guestStorageReady, savedDesserts]);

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



  useEffect(() => {
    if (typeof window === "undefined" || window.innerWidth >= 768) {
      return;
    }

    window.scrollTo({ top: mobileScrollPositions.current[activeMobileTab] ?? 0, behavior: "instant" });
  }, [activeMobileTab]);

  const pantryScope=!!generatedPlan?.pantryOnly||[...weeklyMenu,...savedDesserts].some(m=>m.pantryOnly)||(formState.mealSourceMode==="pantry-only"&&!!(generatedPlan||weeklyMenu.length||savedDesserts.length));
  const activePlanIds=[...new Set([generatedPlan?.pantryPlanId,...weeklyMenu.map(m=>m.pantryPlanId),...savedDesserts.map(m=>m.pantryPlanId)].filter((id):id is string=>!!id))];
  if(pantryScope&&!activePlanIds.length)activePlanIds.push(`legacy:${planOwner}`);
  const recoveredPantry=activePantryForPlan(activePantry.record,planOwner,activePlanIds);
  const previousPantryTier=useRef({owner:planOwner,plus:canPersistPantryMemory});
  useEffect(()=>{
    if(previousPantryTier.current.owner===planOwner&&previousPantryTier.current.plus&&!canPersistPantryMemory){
      const limited=recoveredPantry?pantryRecoveryForStorage(recoveredPantry).current:[];
      if(recoveredPantry)activePantry.edit(limited);
      setPantrySnapshot({owner:planOwner,ready:true,entries:limited});setFullyStocked(new Set());setRunningLow(new Set());setRestock(new Set());
    }
    previousPantryTier.current={owner:planOwner,plus:canPersistPantryMemory};
  },[planOwner,canPersistPantryMemory,recoveredPantry,activePantry]);
  const pantryEntries=useMemo(()=>!canPersistPantryMemory&&recoveredPantry?normalizePantry(recoveredPantry.current):pantrySnapshot.owner===planOwner&&pantrySnapshot.ready?normalizePantry([...Array.from(fullyStocked,name=>({name,status:"stocked"})),...Array.from(runningLow,name=>({name,status:"low"})),...Array.from(restock,name=>({name,status:"restock"})),...formState.pantryItems.split(",").map(v=>v.trim()).filter(Boolean),...pantrySnapshot.entries]):[],[canPersistPantryMemory,recoveredPantry,pantrySnapshot,planOwner,fullyStocked,runningLow,restock,formState.pantryItems]);
  const coverage=pantryScope&&(weeklyMenu.length||savedDesserts.length)?fitPantryPlan(weeklyMenu.map(m=>({ingredients:m.ingredients??[]})),savedDesserts.map(m=>({ingredients:m.ingredients??[]})),{combinedPantryItems:pantryEntries.map(i=>i.name).join(", "),pantryInventory:pantryEntries}):null;
  const pantryReviewRequired=pantryScope&&(!activePantry.ready||!recoveredPantry||!activePantry.confirmed||!!coverage?.omitted.length);
  const combinedPantryItems=useMemo(()=>formState.mealSourceMode === "pantry-only" ? generationPantryNames(pantryEntries) : pantryNames(pantryEntries),[pantryEntries,formState.mealSourceMode]);
  const pantryPayload=useMemo(()=>pantryCloudPayload(pantryEntries),[pantryEntries]);
  function changePantryEntries(entries:PantryEntry[]){
    if(recoveredPantry)activePantry.edit(entries);
    setPantrySnapshot({owner:planOwner,ready:true,entries:normalizePantry(entries)});
    setFullyStocked(new Set());setRunningLow(new Set());setRestock(new Set());
    setFormState(current=>({...current,pantryItems:""}));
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
    });
    setLocalSaveFailed(!stored);
    if (saveStatus !== "saving" && saveStatus !== "error") {
      setSaveStatus(dirty ? "idle" : "saved");
      setCloudSyncMessage(dirty
        ? stored ? "Changes saved on this computer. Save to sync them across devices." : "This browser could not keep a draft. Save to cloud before leaving."
        : canPersistPantryMemory ? "Your week and pantry are saved to cloud." : "Your week is saved to cloud. Pantry memory is a Plus feature.");
    }
  }, [user?.id, loadedCloudUser, recoveredDraftUser, currentSnapshot, savedSnapshot, weeklyMenu, savedDesserts, canPersistPantryMemory, combinedPantryItems,pantryPayload, saveStatus]);

  useEffect(() => {
    setLoadedCloudUser(null);
    newPantryRequest.current=null;
    setRecoveredDraftUser(null);
    setSavedSnapshot(null);
    setSaveStatus("idle");
    setCloudSyncMessage("");
    setArchivedMeals([]);
    setMealToSchedule(null);
    setVaultLoadError(null);
    setPantrySnapshot({owner:user?.id||"guest",ready:false,entries:[]});setPantryCloudReady(false);
    setFullyStocked(new Set());setRunningLow(new Set());setRestock(new Set());
    if (user?.id) {
      setGuestStorageReady(false);
      setWeeklyMenu([]);
      setSavedDesserts([]);
    }
  }, [user?.id]);

  useEffect(()=>{
    if(!hasResolvedAuthSession||isProfileLoading)return;
    const restored=canPersistPantryMemory?readOwnedPantry(loadStoredJson(pantryStorageKey(planOwner)),planOwner):[];
    setPantrySnapshot(current=>current.owner===planOwner&&current.ready?current:{owner:planOwner,ready:true,entries:restored});
  },[planOwner,canPersistPantryMemory,hasResolvedAuthSession,isProfileLoading]);
  useEffect(()=>{
    if(pantrySnapshot.owner===planOwner&&pantrySnapshot.ready&&canPersistPantryMemory)saveStoredJson(pantryStorageKey(planOwner),{owner:planOwner,entries:pantrySnapshot.entries});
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
    isGroceryOpen,
    newCustomItem,
    resetGroceryState,
    restoredItems,
    setCustomItemChecked,
    setGroceryOpen,
    setNewCustomItem,
    skippedGroceriesByCategory,
    toggleCheckedItem,
    totalCost,hasUnknownPrices,pantryRequirements,
    removeCustomItem,
    removeGroceryItem,
    removeRestoredItem,
    restoreSkippedItem,
    undoMessage,
    undoLastGroceryAction,
  } = useSmartCartGrocery({
    userId: safeTrim(user?.id),
    requirementsReady: shoppingRequirementsReady&&!pantryReviewRequired,
    formatCurrency,
    fullyStocked,
    pantryItems: [],pantryEntries,
    onCopyError: (message) => setRequestError(message),
    restock,
    runningLow,
    savedDesserts: shoppingRequirementsReady&&!pantryReviewRequired ? savedDesserts : [],
    weeklyMenu: shoppingRequirementsReady&&!pantryReviewRequired ? weeklyMenu : [],
  });

  const {
    activeRecipe,
    activeRecipeSource,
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
    pantryEntries,pantryReviewRequired,mealSourceMode:formState.mealSourceMode,
  });

  const savedMealKeys = useMemo(
    () => new Set(weeklyMenu.map((meal) => `${meal.day}::${meal.name}`)),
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
  const activeTabMeta = mobileTabs.find((tab) => tab.id === activeMobileTab) ?? mobileTabs[0];
  const hasMealSurfaceContent =
    Boolean(generatedPlan?.meals?.length) ||
    Boolean(generatedPlan?.desserts?.length);
  const hasCookSurfaceContent = weeklyMenu.length > 0 || savedDesserts.length > 0;
  const hasVaultSurfaceContent = archivedMeals.length > 0 || Boolean(user);

  const activeGroceries = displayGroceriesByCategory.flatMap(([, items]) => items);
  const groceryCount = activeGroceries.length + customItems.length;
  const collectedCount = activeGroceries.filter(item => checkedItems.has(item.item_key)).length + customItems.filter(item => item.isChecked).length;
  const pantryCount = skippedGroceriesByCategory.reduce((count, [, items]) => count + items.length, 0);
  const hasShoppingSurfaceContent = Boolean(generatedPlan) || hasCookSurfaceContent || groceryCount > 0 || checkPantryItems.length > 0;
  const cookedCount = cookedHistory.key === cookedStorageKey
    ? countCookedThisWeek(cookedHistory.entries) : 0;
  function navigateToStage(stage: MobileTab) {
    if (window.innerWidth < 768) mobileScrollPositions.current[activeMobileTab] = window.scrollY;
    setActiveMobileTab(stage);
    if (stage === "vault") setIsVaultOpen(true);
    if (stage === "shop") setGroceryOpen(true);
    window.requestAnimationFrame(() => {
      if (window.innerWidth < 768) window.scrollTo({ top: mobileScrollPositions.current[stage] ?? 0, behavior: "instant" });
      else (document.getElementById(`desktop-${stage}`) ?? document.getElementById("desktop-meals"))?.scrollIntoView({ block: "start", behavior: "instant" });
    });
  }
  const pantryCheck = checkPantryItems.length
    ? <SmartCartPantryCheck key={planOwner} items={checkPantryItems} onAnswer={answerPantry} />
    : undefined;
  function confirmCurrentPantry(){
    const issue=pantryQuantityProblem({mealSourceMode:"pantry-only",combinedPantryItems:pantryEntries.map(i=>i.name).join(", "),pantryInventory:pantryEntries});
    if(issue||coverage?.omitted.length){setRequestError(issue||coverage?.omitted.join(" ")||"Review your pantry.");navigateToStage("plan");return;}
    const required=new Set([...weeklyMenu,...savedDesserts,...(generatedPlan?.meals??[]),...(generatedPlan?.desserts??[])].flatMap(m=>m.ingredients??[]).map(i=>getIngredientKey(i.name)));
    activePantry.confirm(activePlanIds[0]??`legacy:${planOwner}`,pantryEntries.filter(e=>required.has(getIngredientKey(e.name))));
  }
  const pantryRecoveryNotice=pantryReviewRequired?<section role="status" aria-label="Review active-plan pantry" className="rounded-2xl border border-amber-400 bg-amber-50 p-4 text-ink">
    <h3 className="font-semibold">Review your pantry before shopping or cooking</h3>
    <p className="text-sm">{recoveredPantry?`Recovered this plan's current-device quantities. Snapshot: ${recoveredPantry.snapshotAt}.`:"This device has no confirmed pantry record for the active plan."} Historical quantities are not proof of what is still in your kitchen. Missing information is not a purchase requirement.</p>
    {coverage?.omitted.length?<p className="text-sm">{coverage.omitted.join(" ")}</p>:null}
    <button type="button" className="min-h-11 underline mr-4" onClick={()=>{setPlanning(current=>current?.owner===planOwner?{...current,step:3}:current);navigateToStage("plan");}}>Review pantry quantities and forms</button>
    <button type="button" className="min-h-11 underline" onClick={confirmCurrentPantry}>Confirm these amounts are still on hand</button>
  </section>:activePantry.storageFailed?<p role="alert">This browser could not save active-plan pantry recovery. Keep this page open and review your pantry again if you reload.</p>:null;
  const grocerySidebar = pantryReviewRequired ? <p className="text-sm text-ink/75">Shopping remains pending until you review the active-plan pantry above.</p> : (
    <SmartCartGrocerySidebar
      pantryCheck={pantryCheck}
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
                isGroceryOpen={isGroceryOpen}
                newCustomItem={newCustomItem}
                onAddCustomItem={handleAddCustomItem}
                onChangeCustomItem={setNewCustomItem}
                onCopyShoppingList={handleCopyShoppingList}
                onRemoveCustomItem={removeCustomItem}
                onRemoveGroceryItem={removeGroceryItem}
                onRemoveRestoredItem={removeRestoredItem}
                onRestoreSkippedItem={restoreSkippedItem}
                onSetCustomItemChecked={setCustomItemChecked}
                onToggleCheckedItem={toggleCheckedItem}
                onToggleGroceryOpen={() => setGroceryOpen(!isGroceryOpen)}
                parsedBudget={parsedBudget}
                rawBudgetPercentage={rawBudgetPercentage}
                restoredItems={restoredItems}
                skippedGroceriesByCategory={skippedGroceriesByCategory}
                totalCost={totalCost}
              />
  );
  const weekDashboard = <SmartCartWeekDashboard
    pantryReviewRequired={pantryReviewRequired}
    pantryCheckCount={checkPantryItems.length}
    dinners={weeklyMenu} desserts={savedDesserts} cookedCount={cookedCount}
    groceryCount={groceryCount} collectedCount={collectedCount} pantryCount={pantryCount}
    estimatedCost={pantryReviewRequired?"Pantry review needed":hasUnknownPrices?"Estimate unavailable":formatCurrency(totalCost)} pricingIncomplete={hasUnknownPrices||pantryReviewRequired} budget={formatCurrency(parsedBudget || 0)}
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

  function handleGenerationCompleted(job: GenerationJob) {
    const raw=job.result as GenerateListResponse;
    const only=job.input.mealSourceMode==="pantry-only";
    const metadata={generationPlanId:job.id,pantryOnly:only,pantryPlanId:only?job.id:undefined,pantrySnapshotAt:only?job.created_at:undefined,pantryTimeLimit:cookingTimeLimitMinutes(job.input.prepTime)??240};
    const data={...raw,...metadata,meals:raw.meals.map(m=>({...m,...metadata})),desserts:raw.desserts.map(d=>({...d,...metadata,servings:job.input.householdSize}))};
    const required=new Set([...raw.meals,...raw.desserts].flatMap(m=>m.ingredients??[]).map(i=>getIngredientKey(i.name)));
    if(only){if(activePantry.record?.planId!==job.id)activePantry.start(job.id,job.created_at,(job.input.pantryInventory??[]).filter(e=>required.has(getIngredientKey(e.name))),newPantryRequest.current!==null&&Date.parse(job.created_at)>=newPantryRequest.current-1000);}else activePantry.reset();
    newPantryRequest.current=null;
    setGeneratedPlan(data);
    persistGeneratedPlan(data);
    setHasAppliedUpgrades(Boolean(job.input.apply_upgrades));
    setExpandedDetailCards(new Set());
    showToast("Your meal options are ready. Open Meals to choose what to cook.", "success");
  }

  async function submitPlan(applyUpgrades = false) {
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

    if (formState.mealSourceMode === "pantry-only" && combinedPantryItems.length === 0) {
      setValidationError("Add an on-hand ingredient for pantry-only suggestions, or choose pantry and store.");
      return false;
    }

    const pantryProblem = pantryQuantityProblem({mealSourceMode:formState.mealSourceMode, combinedPantryItems:combinedPantryItems.join(", "), pantryInventory:pantryPayload});
    if (pantryProblem) { setValidationError(pantryProblem); return false; }
    newPantryRequest.current=Date.now();
    return generation.start({
          budget,
          diet: dietForGeneration(formState.diet),
          cuisinePreference: isPlusMember ? safeTrim(formState.cuisinePreference) : "",
          householdSize,
          mealSourceMode: formState.mealSourceMode,
          combinedPantryItems: combinedPantryItems.join(", "),
          pantryInventory: pantryPayload,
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
      setActiveMobileTab("plan");
    }
  }


  async function handleReplaceDessert(
    dessert: GenerateListResponse["desserts"][number],
    index: number,
  ) {
    if (!generatedPlan) {
      return;
    }
    if(generatedPlan.pantryOnly){setRequestError("Return to Plan to regenerate the complete measured Pantry Only plan. Individual replacements cannot change its stock allocation.");return;}

    const dessertKey = `${dessert.title}-${index}`;
    setReplacingDessertKey(dessertKey);
    setRequestError(null);

    try {
      const response = await fetch("/api/replace-dessert", {
        method: "POST",
        headers: await getMealRequestHeaders(user?.id),
        body: JSON.stringify({
          rejectedDessertTitle: dessert.title,
          generationPlanId:pantryMealMetadata(dessert).generationPlanId,pantryPlanId:pantryMealMetadata(dessert).pantryPlanId,sourceIngredients:dessert.ingredients,sourceServings:dessert.servings,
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

      if (!response.ok) {
        setRequestError(`Error ${response.status}: ${data.error || "Request failed."}`);
        return;
      }

      setGeneratedPlan((current) => {
        if (!current) {
          return current;
        }

        const nextPlan = {
          ...current,
          desserts: current.desserts.map((currentDessert, dessertIndex) =>
            dessertIndex === index
              ? {
                  title: data.title,generationPlanId:data.generationPlanId,servings:Number(formState.householdSize),
                  description: data.description,
                  ingredients: data.ingredients,
                  imageUrl: data.imageUrl,
                }
              : currentDessert,
          ),
        };

        persistGeneratedPlan(nextPlan);
        return nextPlan;
      });

      setSavedDesserts((current) =>
        current.map((savedDessert) =>
          savedDessert.name === dessert.title
            ? {
                ...savedDessert,
                day: `Sweet Treat ${index + 1}`,
                name: data.title,generationPlanId:data.generationPlanId,
                notes: "",
                description: data.description,
                dietaryRestrictions: formState.diet,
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
          name: data.title,generationPlanId:data.generationPlanId,
          servings: Number(formState.householdSize) || 2,
          notes: data.description,
          ingredients: data.ingredients,
          imageUrl: data.imageUrl,
        });
      }
    } catch (error) {
      setRequestError(
        error instanceof Error ? error.message : "Failed to replace dessert.",
      );
    } finally {
      setReplacingDessertKey(null);
    }
  }

  function performSaveToWeeklyMenu(meal: MealPlanItem) {
    const bound=bindNewMealOwner(meal,safeTrim(user?.id));
    if(!bound)return;
    meal=bound;
    const mealKey = `${meal.day}::${meal.name}`;
    const sweetTreat = isSweetTreatMeal(meal);
    const currentLineup = sweetTreat ? savedDesserts : weeklyMenu;
    if (currentLineup.some((item) => `${item.day}::${item.name}` === mealKey)) return;
    if (!sweetTreat && !hasRoomForMeal(weeklyMenu, meal)) {
      showToast(`This Week has five ${mealKindLabel(getMealKind(meal)).toLowerCase()} meals. Cook one before adding another.`, "info");
      return;
    }

    const addMeal = (current: MealPlanItem[]) =>
      current.some((item) => `${item.day}::${item.name}` === mealKey)
        ? current
        : [...current, meal];
    if (sweetTreat) setSavedDesserts(addMeal);
    else setWeeklyMenu(addMeal);

    setGeneratedPlan((current) => {
      if (!current) return current;
      const nextPlan = {
        ...current,
        meals: sweetTreat ? current.meals : current.meals.filter((item) => `${item.day}::${item.name}` !== mealKey),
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
    const mealKey = `${meal.day}::${meal.name}`;
    const sweetTreat = isSweetTreatMeal(meal);
    const lineup = sweetTreat ? savedDesserts : weeklyMenu;
    const position = lineup.findIndex((item) => `${item.day}::${item.name}` === mealKey);
    if (position < 0) return;
    if(meal.pantryOnly)activePantry.invalidate(); // Cooking changes physical stock; do not infer the remainder.
    const entry = { name: meal.name, cookedAt: new Date().toISOString() };
    setMealUndo({ meal: lineup[position], position, sweetTreat, entry, storageKey: cookedStorageKey });
    setCookedHistory((current) => ({ key: cookedStorageKey, entries: [...(current.key === cookedStorageKey ? current.entries : []), entry] }));
    const removeMeal = (current: MealPlanItem[]) => current.filter((item) => `${item.day}::${item.name}` !== mealKey);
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
          : candidate.name === meal.name;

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
        : candidate.name === meal.name;

    // Adding a favorite to this week keeps its reusable cloud Vault copy.

    if (isSweetTreatMeal(meal)) {
      setSavedDesserts((current) =>
        current.some((savedDessert) => mealMatcher(savedDessert))
          ? current
          : [...current, meal],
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

      return [...current, meal];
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
        : candidate.name === meal.name;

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
      ...pantryMealMetadata(dessert),
      user_id: safeTrim(user?.id),
      day: `Sweet Treat ${index + 1}`,
      name: dessert.title,
      servings: dessert.servings ?? (Number(formState.householdSize) || 2),
      notes: "",
      description: dessert.description,
      dietaryRestrictions: formState.diet,
      ingredients: dessert.ingredients,
      imageUrl: dessert.imageUrl,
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
    activePantry.reset();
    const userId = user?.id || "";

    setPlanning({ owner: planOwner, form: clearedFormState, step: 0, returning: false });
    setPantrySnapshot({owner:planOwner,ready:true,entries:[]});
    setValidationError(null);
    setRequestError(null);
    setGeneratedPlan(null);
    persistGeneratedPlan(null);
    setFullyStocked(new Set());
    setRunningLow(new Set());
    setRestock(new Set());
    setHasAppliedUpgrades(false);
    resetGroceryState();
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
    mobileScrollPositions.current = {};
    setCloudSyncMessage("");
    setSaveStatus("idle");
    setActiveMobileTab("plan");

    clearStoredJson(
      planningKey,
      SMART_CART_WEEKLY_MENU_STORAGE_KEY,
      SMART_CART_SAVED_DESSERTS_STORAGE_KEY,
      SMART_CART_GENERATED_PLAN_STORAGE_KEY,
    );

    if (userId) {
      try {
        await saveWeekToCloud(userId, [], canPersistPantryMemory ? [] : null);
        if (currentUserId.current === userId) setSavedSnapshot(weekSnapshot([], [], canPersistPantryMemory ? [] : null));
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

    setConfirmDialog(null);
    setConfirmDontShowAgain(false);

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
      pantryOnly:record&&"pantryOnly" in record?!!record.pantryOnly:undefined,
      pantryPlanId:record&&"pantryPlanId" in record?String(record.pantryPlanId??"")||undefined:undefined,
      generationPlanId:record&&"generationPlanId" in record?String(record.generationPlanId??"")||undefined:undefined,
      pantrySnapshotAt:record&&"pantrySnapshotAt" in record?String(record.pantrySnapshotAt??"")||undefined:undefined,
      pantryTimeLimit:record&&"pantryTimeLimit" in record?Number(record.pantryTimeLimit)||undefined:undefined,
      servings:
        Number(
          ("servings" in (record ?? {})
            ? (record as Partial<MealPlanItem>).servings
            : undefined) ?? fallback.servings,
        ) || 2,
      notes: resolvedNotes,
      description: record && "description" in record && typeof record.description === "string" ? record.description : undefined,
      dietaryRestrictions: record && "dietaryRestrictions" in record && typeof record.dietaryRestrictions === "string" ? record.dietaryRestrictions : undefined,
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
    if (cloudLoadInFlight.current === userId) return;
    cloudLoadInFlight.current = userId;
    setCloudLoadingUser(userId);
    const draft = recoverWeekDraft<MealPlanItem>(loadStoredJson(weekDraftKey(userId)), userId);
    if (draft?.dirty) {
      setWeeklyMenu(draft.dinners);
      setSavedDesserts(draft.desserts);
      if (canPersistPantryMemory) setPantrySnapshot({owner:userId,ready:true,entries:normalizePantry(draft.pantryEntries??draft.pantry)});
    }
    setCloudSyncMessage("Loading your saved week...");
    try {
      const [ownedPantryItems, { dinners: hydratedDinners, desserts: hydratedDesserts }] =
        await Promise.all([
          canPersistPantryMemory ? fetchPantrySnapshot(userId) : Promise.resolve({entries:[],supportsQuantities:false}),
          fetchSavedMeals(userId),
        ]);

      if (currentUserId.current !== userId) return;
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
      if(canPersistPantryMemory){setPantrySnapshot({owner:userId,ready:true,entries:draft?.dirty?normalizePantry(draft.pantryEntries??draft.pantry):resolvedPantryEntries});setFullyStocked(new Set());setRunningLow(new Set());setRestock(new Set());}

      setWeeklyMenu(resolvedWeeklyMenu);
      setSavedDesserts(resolvedSavedDesserts);
      setSavedSnapshot(weekSnapshot(hydratedDinners, hydratedDesserts, canPersistPantryMemory ? resolvedPantryItems : null));
      setLoadedCloudUser(userId);
      setSaveStatus("idle");
    } catch (error) {
      if (currentUserId.current !== userId) return;
      if (draft?.dirty) setRecoveredDraftUser(userId);
      setCloudSyncMessage(`Could not load your saved week. Retry Save will retry loading first. ${saveErrorMessage(error)}`);
      setSaveStatus("error");
    } finally {
      if (cloudLoadInFlight.current === userId) cloudLoadInFlight.current = null;
      setCloudLoadingUser((current) => current === userId ? null : current);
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
      await saveWeekToCloud(userId, weeklyMenuRows, canPersistPantryMemory ? pantryPayload : null);
      if (currentUserId.current !== userId) return;
      setSavedSnapshot(snapshotBeingSaved);
      const stillSaved = currentSnapshotRef.current === snapshotBeingSaved;
      setSaveStatus(stillSaved ? "saved" : "idle");
      setCloudSyncMessage(stillSaved ? "Your week is saved to cloud." : "The earlier version was saved. Save again to sync your latest changes.");
    } catch (error) {
      console.error("Supabase Save Error:", error);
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
    setActiveMobileTab("vault");
    showToast("MealCaddie Plus is not taking payments yet. Join the waitlist for early access.", "info");
  }

  async function handleReplaceMeal(meal: MealPlanItem, index: number) {
    if(meal.pantryOnly||generatedPlan?.pantryOnly){setRequestError("Return to Plan to regenerate the complete measured Pantry Only plan. Individual replacements cannot change its stock allocation.");return;}
    if (!generatedPlan) {
      return;
    }

    const mealKey = `${meal.day}::${meal.name}`;
    const budget = Number(formState.budget);
    const householdSize = Number(formState.householdSize);
    const currentMealsContext = Array.from(
      new Set(
        [...(generatedPlan.meals ?? []), ...weeklyMenu]
          .map((menuMeal) => safeTrim(menuMeal.name))
          .filter((name) => name && name !== safeTrim(meal.name)),
      ),
    ).join(", ");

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
            generationPlanId:meal.generationPlanId,pantryPlanId:meal.pantryPlanId,sourceIngredients:meal.ingredients,sourceServings:meal.servings,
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
        name: data.title,generationPlanId:data.generationPlanId,
        servings: householdSize,
        description: data.description,
        dietaryRestrictions: formState.diet,
        notes: `Approx. prep time: ${data.prepTime} minutes.`,
        ingredients: replacementIngredientItems(data.ingredients),
      };

      setGeneratedPlan((current) => {
        if (!current) {
          return current;
        }

        const nextMeals = [...current.meals];
        if (currentPlanOwner.current !== planOwner) return current;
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
          `${savedMeal.day}::${savedMeal.name}` === mealKey
            ? replaceScheduledRecipe(savedMeal,replacementMeal)
            : savedMeal,
        ),
      );

      if (
        activeRecipeMeal &&
        `${activeRecipeMeal.day}::${activeRecipeMeal.name}` === mealKey
      ) {
        setActiveRecipeMeal(current=>current&&`${current.day}::${current.name}`===mealKey?replaceScheduledRecipe(current,replacementMeal):current);
      }
    } catch (error) {
      setRequestError(
        error instanceof Error ? error.message : "Failed to replace meal.",
      );
    } finally {
      setReplacingMealKey(null);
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
        setActiveMobileTab(weeklyMenu.length || savedDesserts.length ? "week" : "plan");
        window.scrollTo({ top: 0, behavior: "instant" });
      }}
    />;
  }

  return (
      <main className="mealcaddie-surface min-h-screen flex flex-col items-center px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-4 md:pb-12 md:pt-8">
        <PersonalizedWelcome />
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
        <SmartCartGenerationProgress phase={generation.showProgress && isLoading ? generation.job?.status === "queued" ? "queued" : "building" : null} includeDessert={Boolean(generation.job?.input.includeDessert ?? formState.includeDessert)} includeBreakfast={Boolean(generation.job?.input.includeBreakfast ?? formState.includeBreakfast)} includeLunch={Boolean(generation.job?.input.includeLunch ?? formState.includeLunch)} onContinue={() => generation.setShowProgress(false)} />
        {(isLoading || generation.message) ? <div className="w-full max-w-7xl mb-4 rounded-2xl border border-pine/20 bg-white p-4" role="status" aria-live="polite">
          <p className="text-sm text-ink/80">{generation.message || (generation.job?.status === "queued" ? "Your plan is saved and waiting to start. You can keep using MealCaddie." : "Your plan is being prepared. You can leave and return to your finished meal options.")}</p>
          {isLoading ? <button type="button" onClick={() => generation.setShowProgress(true)} className="mt-2 text-sm font-semibold text-pine underline">View planning progress</button> : null}
        </div> : null}
        {pantryRecoveryNotice}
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
      <header className="sticky top-0 z-30 flex min-h-14 w-full max-w-7xl items-center justify-between border-b border-pine/15 bg-cream py-2 md:hidden">
        <MealCaddieLogo subtitle={activeTabMeta.label} />
        <button type="button" aria-haspopup="dialog" onClick={() => setIsAccountOpen(true)} className="flex min-h-11 items-center gap-2 rounded-full border border-pine/20 bg-sage/25 px-3 text-sm font-semibold text-pine">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="12" cy="8" r="4" /><path d="M4 21v-2a8 8 0 0 1 16 0v2" /></svg>Account
        </button>
      </header>
      <div className="w-full max-w-7xl mx-auto flex flex-col gap-4 md:gap-8 font-body">
        <div className="hidden md:block">
            <SmartCartHeroHeader
              authMessage={authMessage}
              email={email}
              isAuthLoading={isAuthLoading}
              isProfileLoading={isProfileLoading}
              onEmailChange={setEmail}
              onGoogleLogin={handleGoogleLogin}
              onSwitchGoogleAccount={handleSwitchGoogleAccount}
              onUpgrade={handleUpgradeToPlus}
              onLoginSubmit={handleLogin}
              onSignOut={() => {
                void supabase.auth.signOut();
              }}
              userPlan={membershipProfile?.plan ?? null}
              userEmail={safeTrim(user?.email)}
            />
        </div>

        <div className="grid gap-4 md:hidden">
            <section
              className={`min-w-0 py-4 ${
                activeMobileTab === "plan" ? `block ${activeTabMeta.panelClass}` : "hidden"
              }`}
            >
            <div className="md:hidden"><DietarySafetySummary compact diet={formState.diet} value={generatedPlan} /></div>
            <SmartCartContextForm
              key={planOwner}
              step={ownedPlanning?.step ?? 0}
              canQuickReview={ownedPlanning?.returning}
              onStepChange={(step) => setPlanning(current => current?.owner === planOwner ? { ...current, step } : current)}
              adventureLevelOptions={adventureLevelOptions}
              pantryEntries={pantryEntries}
              onPantryEntriesChange={changePantryEntries}
              pantryRequirements={pantryRequirements}
              equipmentOptions={equipmentOptions}
              featureError={validationError || requestError || generation.message}
              formState={formState}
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
          </section>

            <section
              className={`min-w-0 py-4 ${
                activeMobileTab === "meals" ? `block ${mobileTabs[1].panelClass}` : "hidden"
              }`}
            >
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
              </div>
            )}
            </section>

            <section
              className={`min-w-0 py-4 ${
                activeMobileTab === "shop" ? `block ${mobileTabs[2].panelClass}` : "hidden"
              }`}
            >
            {hasShoppingSurfaceContent ? (
              grocerySidebar
            ) : (
              <div className="rounded-[1.5rem] border border-dashed border-emerald-200 bg-white px-4 py-10 text-center text-ink/60">
                <p className="font-display text-2xl text-ink">Your grocery list will appear here</p>
                <p className="mt-3 text-sm leading-7">
                  Generate a menu first and MealCaddie will organize what you need to buy.
                </p>
              </div>
            )}
          </section>

            <section
              className={`min-w-0 py-4 ${
                activeMobileTab === "cook" ? `block ${mobileTabs[3].panelClass}` : "hidden"
              }`}
            >
              <div className="mb-4 flex items-center justify-between gap-3">
                <p className="text-sm text-ink/60">{cloudSyncMessage || "Keep this week ready across devices."}</p>
                <button type="button" disabled={isSaving || cloudLoadingUser === user?.id || !user} onClick={() => void saveSessionToCloud()} className="min-h-11 shrink-0 rounded-full bg-pine px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
                  {saveStatus === "saving" ? "Saving..." : saveStatus === "saved" ? "Saved" : saveStatus === "error" ? "Retry Save" : "Save Week"}
                </button>
              </div>
              <SmartCartCookSections
                {...firstUseGuidance.propsFor("cook")}
                expandedDetailCards={expandedDetailCards}
                onArchiveMeal={handleArchiveMeal}
                onGetRecipe={handleGetRecipe}
                onRemoveFromWeeklyMenu={handleRemoveFromWeeklyMenu}
                onToggleCardDetails={handleToggleCardDetails}
                recipeLoadingMeal={recipeLoadingMeal}
                savedDesserts={savedDesserts}
                weeklyMenu={weeklyMenu}
                onScheduleMeal={handleScheduleMeal} onManageSchedule={meal=>setMealToSchedule({meal,fromVault:false,editing:true})}
              />
            </section>

            <section
              className={`min-w-0 py-4 ${
                activeMobileTab === "vault" ? `block ${mobileTabs[4].panelClass}` : "hidden"
              }`}
            >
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
          </section>
        </div>

        <div className={activeMobileTab === "week" ? "block py-4 md:hidden" : "hidden"}>{weekDashboard}</div>
        <div className="hidden md:block">
          <div id="desktop-week" className="mb-8 scroll-mt-8">{weekDashboard}</div>
          <div id="desktop-plan" className="scroll-mt-8" />
          <SmartCartContextForm
              key={planOwner}
              step={ownedPlanning?.step ?? 0}
              canQuickReview={ownedPlanning?.returning}
              onStepChange={(step) => setPlanning(current => current?.owner === planOwner ? { ...current, step } : current)}
              adventureLevelOptions={adventureLevelOptions}
              pantryEntries={pantryEntries}
              onPantryEntriesChange={changePantryEntries}
              pantryRequirements={pantryRequirements}
              equipmentOptions={equipmentOptions}
              featureError={validationError || requestError || generation.message}
              formState={formState}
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
          <section className="mt-10 pb-16">
            {generationFailureNotice}
            {generatedPlan ? (
              <div id="desktop-meals" className="grid scroll-mt-8 grid-cols-1 lg:grid-cols-12 gap-8 items-start">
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
                <div id="desktop-shop" className="scroll-mt-8 lg:col-span-4">
                {grocerySidebar}
                </div>
              </div>
            ) : (
              <div id="desktop-meals" className="scroll-mt-8 rounded-[2rem] border border-dashed border-pine/20 bg-white/40 p-10 text-center text-ink/60">
                <p className="font-display text-2xl text-ink">Your generated plan will appear here</p>
                <p className="mt-3 text-sm leading-7">
                  Select your preferences and pantry items above to get started.
                </p>
              </div>
            )}
            {!generatedPlan && hasShoppingSurfaceContent ? <div id="desktop-shop" className="mt-8 scroll-mt-8">{grocerySidebar}</div> : null}
            <div id="desktop-cook" className="mt-8 scroll-mt-8">
              <SmartCartCookSections
                {...firstUseGuidance.propsFor("cook")}
                expandedDetailCards={expandedDetailCards}
                onArchiveMeal={handleArchiveMeal}
                onGetRecipe={handleGetRecipe}
                onRemoveFromWeeklyMenu={handleRemoveFromWeeklyMenu}
                onToggleCardDetails={handleToggleCardDetails}
                recipeLoadingMeal={recipeLoadingMeal}
                savedDesserts={savedDesserts}
                weeklyMenu={weeklyMenu}
                onScheduleMeal={handleScheduleMeal} onManageSchedule={meal=>setMealToSchedule({meal,fromVault:false,editing:true})}
              />
            </div>
            <div id="desktop-vault" className="scroll-mt-8" />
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
          </section>
        </div>
      </div>

      <nav aria-label="Main navigation" className="fixed inset-x-0 bottom-0 z-50 border-t border-pine/15 bg-cream pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_24px_rgba(23,75,60,0.08)] md:hidden">
        <div className="mx-auto grid max-w-2xl grid-cols-6 px-1">
          {[mobileTabs[5], ...mobileTabs.slice(0, 5)].map((tab) => {
            const isActive = activeMobileTab === tab.id;
            return <button
              key={tab.id}
              aria-current={isActive ? "page" : undefined}
              className={`flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 px-1 py-2 text-[0.7rem] font-semibold ${isActive ? "text-pine" : "text-ink/70"}`}
              onClick={() => navigateToStage(tab.id)}
              type="button"
            >
              <span className={`flex h-7 w-10 items-center justify-center rounded-full ${isActive ? "bg-pine text-white" : ""}`}><MobileTabIcon tab={tab.id} className="h-4 w-4" /></span>
              <span>{tab.shortLabel}</span>
            </button>;
          })}
        </div>
      </nav>

      <SmartCartRecipeModal
        diet={formState.diet}
        userId={safeTrim(user?.id)}
        onCooked={activeRecipeMeal && [...weeklyMenu, ...savedDesserts].some(meal => meal.day === activeRecipeMeal.day && meal.name === activeRecipeMeal.name) ? () => { closeRecipeModal(); void handleRemoveFromWeeklyMenu(activeRecipeMeal); } : undefined}
        activeRecipe={activeRecipe}
        activeRecipeSource={activeRecipeSource}
        activeRecipeMeal={activeRecipeMeal}
        onClose={closeRecipeModal}
        recipeError={recipeError}
        recipeLoadingMeal={recipeLoadingMeal}
      />
    </main>
  );
}
