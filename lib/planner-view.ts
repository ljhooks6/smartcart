export const plannerViewLabels = {
  today: "Today", plan: "Plan", meals: "Meals", shop: "Shop", cook: "Cook",
  pantry: "Pantry", week: "Your Week", vault: "Recipe Vault",
} as const;

export type PlannerView = keyof typeof plannerViewLabels;

export const plannerPrimaryViews = ["today", "plan", "meals", "shop", "cook"] as const;
export const plannerMoreViews = ["pantry", "week", "vault"] as const;

export function readPlannerView(search: string): PlannerView {
  const view = new URLSearchParams(search).get("view");
  return view && Object.hasOwn(plannerViewLabels, view) ? view as PlannerView : "week";
}

export function plannerHref(view: PlannerView, search = "") {
  const params = new URLSearchParams(search);
  params.set("view", view);
  return `/planner?${params}`;
}
