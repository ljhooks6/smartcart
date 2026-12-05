import type { PlannerView } from "@/lib/planner-view";
import { PlannerIcon } from "./planner-shell";
import styles from "./planner-shell.module.css";

const nextActions = {
  plan: { title: "Plan something good.", description: "Start with your pantry, time and budget.", button: "Plan your week" },
  meals: { title: "Your meal options are ready.", description: "Choose the meals you want to make this week.", button: "Choose meals" },
  shop: { title: "Get ready to shop.", description: "Check what you have and see what still needs to be collected.", button: "Open shopping list" },
  cook: { title: "Choose what to cook.", description: "Open your lineup for ingredients and cooking instructions.", button: "Open Cook" },
} as const;

export function TodaySummary({ onNavigate, meals, hasSelectedMeals, groceryCount, collectedCount, pantryCheckCount, vaultCount, hasOptions, isPlanning, onViewProgress, onReviewRecovery }: {
  onNavigate: (view: PlannerView) => void;
  meals: { name: string; day: string }[];
  hasSelectedMeals: boolean;
  groceryCount: number;
  collectedCount: number;
  pantryCheckCount: number;
  vaultCount: number;
  hasOptions: boolean;
  isPlanning: boolean;
  onViewProgress: () => void;
  onReviewRecovery?: () => void;
}) {
  const task = hasSelectedMeals ? groceryCount > collectedCount || pantryCheckCount > 0 ? "shop" : "cook" : hasOptions ? "meals" : "plan";
  const action = onReviewRecovery
    ? { title: "Review your kitchen preferences.", description: "Check the settings that apply to your next plan.", button: "Review current kitchen preferences" }
    : isPlanning
      ? { title: "Your plan is underway.", description: "You can keep using MealCaddie while it prepares your meals.", button: "View planning progress" }
      : nextActions[task];
  const runAction = onReviewRecovery ?? (isPlanning ? onViewProgress : () => onNavigate(task));

  return <div className={styles.today}>
    <section className={styles.next} aria-label="Next step">
      <div>
        <h2>{action.title}</h2>
        <p>{action.description}</p>
        <button type="button" className={styles.primary} onClick={runAction}>{action.button} <span aria-hidden="true">→</span></button>
      </div>
      <span className={styles.heroIcon}><PlannerIcon name={task} /></span>
    </section>
    <div className={styles.quick} aria-label="Kitchen shortcuts">
      <button type="button" onClick={() => onNavigate("pantry")}><span className={styles.quickIcon}><PlannerIcon name="pantry" /></span>Check pantry</button>
      <button type="button" onClick={() => onNavigate("week")}><span className={styles.quickIcon}><PlannerIcon name="week" /></span>View your week</button>
      <button type="button" onClick={() => onNavigate("vault")}><span className={styles.quickIcon}><PlannerIcon name="vault" /></span>Open Recipe Vault</button>
    </div>
    <div className={styles.summary}>
      <section className={styles.card} aria-label="Scheduled meals">
        <h2>On your calendar</h2>
        {meals.length ? <ul className={styles.mealList}>{meals.slice(0, 3).map((meal, index) =>
          <li key={`${meal.day}-${meal.name}-${index}`}><span>{meal.day}</span><strong>{meal.name}</strong></li>
        )}</ul> : <p>No meals scheduled yet.</p>}
        <button type="button" className={styles.textAction} onClick={() => onNavigate("week")}>Open your week <span aria-hidden="true">→</span></button>
      </section>
      <section className={styles.card} aria-label="Shopping status">
        <h2>Shopping progress</h2>
        {groceryCount > 0 ? <><p>{collectedCount} of {groceryCount} items collected</p><progress className={styles.meter} aria-label="Grocery collection progress" max={groceryCount} value={collectedCount} /></> : <p>No items on your shopping list yet.</p>}
        {pantryCheckCount > 0 ? <p>{pantryCheckCount} pantry {pantryCheckCount === 1 ? "item needs" : "items need"} a quantity check.</p> : null}
        <button type="button" className={styles.textAction} onClick={() => onNavigate("shop")}>Open shopping list <span aria-hidden="true">→</span></button>
      </section>
    </div>
    <button className={styles.vault} type="button" onClick={() => onNavigate("vault")}><PlannerIcon name="vault" /><strong>Recipe Vault</strong><span>{vaultCount} {vaultCount === 1 ? "recipe" : "recipes"}</span></button>
  </div>;
}
