import { useEffect, useState } from "react";
import type { PlannerView } from "@/lib/planner-view";
import { cookingDays } from "@/lib/meal-schedule";
import { PlannerIcon } from "./planner-shell";
import { CollectionProgress } from "./kitchen-experience";
import styles from "./planner-shell.module.css";

const nextActions = {
  plan: { title: "Plan something good.", description: "Start with your pantry, time and budget.", button: "Plan your week" },
  meals: { title: "Your meal options are ready.", description: "Choose the meals you want to make this week.", button: "Choose meals" },
  shop: { title: "Get ready to shop.", description: "Check what you have and see what still needs to be collected.", button: "Open shopping list" },
  pantry: { title: "Check what you have.", description: "Confirm amounts for the meals you chose. Unanswered items stay separate from purchases.", button: "Review pantry amounts" },
  cook: { title: "Choose what to cook.", description: "Open your lineup for ingredients and cooking instructions.", button: "Open Cook" },
} as const;

export function selectTodayTask({ needsReview, isPlanning, loading, loadError, scheduleToday, pantryCheckCount, groceryCount, collectedCount, hasSelectedMeals, hasOptions }: {
  needsReview: boolean; isPlanning: boolean; loading: boolean; loadError: boolean; scheduleToday: boolean;
  pantryCheckCount: number; groceryCount: number; collectedCount: number; hasSelectedMeals: boolean; hasOptions: boolean;
}) {
  if (needsReview) return "review";
  if (isPlanning) return "progress";
  if (loading) return "loading";
  if (loadError) return "unavailable";
  if (pantryCheckCount > 0) return "pantry";
  if (groceryCount > collectedCount) return "shop";
  if (scheduleToday || hasSelectedMeals) return "cook";
  return hasOptions ? "meals" : "plan";
}

export function TodaySummary({ onNavigate, meals, hasSelectedMeals, groceryCount, collectedCount, pantryCheckCount, vaultCount, hasOptions, isPlanning, loading = false, loadError, onViewProgress, onReviewRecovery, onRetryWeek, onReviewPantry, preparedCount = 0 }: {
  onNavigate: (view: PlannerView) => void;
  meals: { name: string; day: string }[];
  hasSelectedMeals: boolean;
  groceryCount: number;
  collectedCount: number;
  pantryCheckCount: number;
  vaultCount: number;
  hasOptions: boolean;
  isPlanning: boolean;
  loading?: boolean;
  loadError?: string;
  onRetryWeek?: () => void;
  onViewProgress: () => void;
  onReviewRecovery?: () => void;
  onReviewPantry?: () => void;
  preparedCount?: number;
}) {
  const [weekday, setWeekday] = useState<string | null>(null);
  useEffect(() => {
    function readDay() { setWeekday(cookingDays[(new Date().getDay() + 6) % 7]); }
    readDay();
    const timer = window.setInterval(readDay, 60_000);
    window.addEventListener("focus", readDay);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", readDay); };
  }, []);
  const scheduledToday = meals.filter(meal => meal.day === weekday);
  const otherMeals = meals.filter(meal => meal.day !== weekday);
  const task = selectTodayTask({ needsReview: !!onReviewRecovery, isPlanning, loading, loadError: !!loadError,
    scheduleToday: !!scheduledToday.length, pantryCheckCount, groceryCount, collectedCount, hasSelectedMeals, hasOptions });
  const action = task === "review"
    ? { title: "Review your kitchen preferences.", description: "Check the settings that apply to your next plan.", button: "Review current kitchen preferences" }
    : task === "progress"
      ? { title: "Your plan is underway.", description: "You can keep using MealCaddie while it prepares your meals.", button: "View planning progress" }
      : task === "loading" ? { title: "Loading your saved week…", description: "", button: null }
        : task === "unavailable" ? { title: "Your saved week couldn’t load.", description: loadError, button: onRetryWeek ? "Retry loading your week" : null }
          : task === "cook" && scheduledToday.length ? { ...nextActions.cook, title: "See what’s scheduled today." }
            : nextActions[task];
  const runAction = task === "review" ? onReviewRecovery : task === "progress" ? onViewProgress :
    task === "unavailable" ? onRetryWeek : task === "loading" ? undefined :
      task === "pantry" ? onReviewPantry ?? (() => onNavigate("shop")) : () => onNavigate(task);
  const icon = task === "review" || task === "progress" || task === "loading" || task === "unavailable" ? "plan" : task;

  return <div className={styles.today}>
    <section className={styles.next} aria-label="Next step">
      <div>
        <h2>{action.title}</h2>
        {action.description ? <p>{action.description}</p> : null}
        {action.button && runAction ? <button type="button" className={styles.primary} onClick={runAction}>{action.button} <span aria-hidden="true">→</span></button> : null}
      </div>
      <span className={styles.heroIcon}><PlannerIcon name={icon} /></span>
    </section>
    <div className={styles.quick} aria-label="Kitchen shortcuts">
      <button type="button" onClick={() => onNavigate("pantry")}><span className={styles.quickIcon}><PlannerIcon name="pantry" /></span>Check pantry</button>
      <button type="button" onClick={() => onNavigate("week")}><span className={styles.quickIcon}><PlannerIcon name="week" /></span>View your week</button>
      <button type="button" onClick={() => onNavigate("shop")}><span className={styles.quickIcon}><PlannerIcon name="shop" /></span>Shopping list</button>
    </div>
    {preparedCount ? <section className={styles.card} aria-label="Prepared leftovers">
      <h2>Prepared leftovers</h2>
      <p>{preparedCount} {preparedCount === 1 ? "batch" : "batches"} to review.</p>
      <button type="button" className={styles.textAction} onClick={() => onNavigate("cook")}>Open cooking records <span aria-hidden="true">→</span></button>
    </section> : null}
    <div className={styles.summary}>
      <section className={styles.card} aria-label="Scheduled meals">
        <h2>On your calendar</h2>
        {loading ? <p>Checking your schedule…</p> : loadError && !meals.length ? <p>Your schedule is unavailable.</p> :
          meals.length ? <ul className={styles.mealList}>{[...scheduledToday, ...otherMeals].slice(0, 3).map((meal, index) =>
            <li key={`${meal.day}-${meal.name}-${index}`}><span>{meal.day === weekday ? `Today · ${meal.day}` : meal.day}</span><strong>{meal.name}</strong></li>
          )}</ul> : <p>No meals scheduled yet.</p>}
        <button type="button" className={styles.textAction} onClick={() => onNavigate("week")}>Open your week <span aria-hidden="true">→</span></button>
      </section>
      <section aria-label="Shopping status">
        {loading || (loadError && !groceryCount) ? <p className={styles.card}>{loading ? "Checking your shopping list…" : "Your saved shopping list is unavailable."}</p> : <CollectionProgress total={groceryCount} collected={collectedCount} />}
        {pantryCheckCount > 0 ? <p>{pantryCheckCount} pantry {pantryCheckCount === 1 ? "item needs" : "items need"} a quantity check.</p> : null}
        {task !== "shop" && task !== "pantry" ? <button type="button" className={styles.textAction} onClick={() => onNavigate("shop")}>Open shopping list <span aria-hidden="true">→</span></button> : null}
      </section>
    </div>
    <button className={styles.vault} type="button" onClick={() => onNavigate("vault")}><PlannerIcon name="vault" /><strong>Recipe Vault</strong><span>{vaultCount} {vaultCount === 1 ? "recipe" : "recipes"}</span></button>
  </div>;
}
