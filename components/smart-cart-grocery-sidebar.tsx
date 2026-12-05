"use client";

import { useRef, useState, type ReactNode } from "react";
import { SmartCartFirstUseGuide, type FirstUseGuidanceProps } from "./smart-cart-first-use-guide";
import { CollectionProgress, KitchenFilter } from "./planner/kitchen-experience";
import styles from "./planner/kitchen-experience.module.css";
import type { GroceryListItem } from "../lib/grocery-list";

type CustomItem = { id: string; name: string; isChecked: boolean };
type GroceryGroups = [string, GroceryListItem[]][];
type Props = FirstUseGuidanceProps & {
  purchaseTransfer?: ReactNode;
  onEnterStoreMode: () => void;
  undoMessage: string | null;
  onUndo: () => void;
  budgetPercentage: number;
  budgetProgressBarClass: string;
  budgetStatusLabel: string;
  budgetStatusTextClass: string;
  checkedItems: Set<string>;
  copied: boolean;
  customItems: CustomItem[];
  pantryCheck?: ReactNode;
  pantryCheckCount?: number;
  displayGroceriesByCategory: GroceryGroups;
  formatCurrency: (value: number) => string;
  onAddCustomItem: (name: string) => boolean;
  onCopyShoppingList: () => void;
  onRemoveCustomItem: (id: string) => void;
  onRemoveGroceryItem: (itemKey: string) => void;
  onRemoveRestoredItem: (name: string) => void;
  onRestoreSkippedItem: (name: string) => void;
  onSetCustomItemChecked: (id: string, isChecked: boolean) => void;
  onToggleCheckedItem: (key: string) => void;
  parsedBudget: number;
  restoredItems: string[];
  rawBudgetPercentage: number;
  skippedGroceriesByCategory: GroceryGroups;
  totalCost: number;
  hasUnknownPrices?: boolean;
  loading?: boolean;
  loadError?: string;
};

const filters = [
  { value: "all", label: "All" },
  { value: "outstanding", label: "To get" },
  { value: "collected", label: "Collected" },
] as const;
type ListFilter = typeof filters[number]["value"];

export function matchesCollectionFilter(filter: ListFilter, collected: boolean) {
  return filter === "all" || collected === (filter === "collected");
}

function GroceryDetails({ item, children }: { item: GroceryListItem; children: ReactNode }) {
  return <details className={styles.rowDetails}>
    <summary>Details <span className="sr-only">for {item.name}</span></summary>
    {item.needed_amount ? <p>Recipes use {item.needed_amount}</p> : null}
    {item.pantry_note ? <p>{item.pantry_note}</p> : null}
    {item.flexibility_note ? <p>{item.flexibility_note}</p> : null}
    {item.meal_names?.length ? <p>For {item.meal_names.join(", ")}</p> : null}
    {item.usage_notes?.map(note => <p key={note.meal}><strong>{note.meal}</strong> · {note.usage}</p>)}
    <div className={styles.subactions}>{children}</div>
  </details>;
}

export function SmartCartGrocerySidebar({
  showGuidance, onDismissGuidance, onEnterStoreMode, undoMessage, onUndo, budgetPercentage,
  budgetProgressBarClass, budgetStatusLabel, budgetStatusTextClass, checkedItems, copied, customItems,
  displayGroceriesByCategory, pantryCheck, pantryCheckCount = 0, formatCurrency, onAddCustomItem,
  onCopyShoppingList, onRemoveCustomItem, onRemoveGroceryItem, onRemoveRestoredItem, onRestoreSkippedItem,
  onSetCustomItemChecked, onToggleCheckedItem, parsedBudget, rawBudgetPercentage, restoredItems,
  skippedGroceriesByCategory, totalCost, hasUnknownPrices = false, loading = false, loadError, purchaseTransfer,
}: Props) {
  const [filter, setFilter] = useState<ListFilter>("all");
  const [newCustomItem, setNewCustomItem] = useState("");
  const [extrasMessage, setExtrasMessage] = useState("");
  const listHeading = useRef<HTMLHeadingElement>(null);
  const extrasHeading = useRef<HTMLHeadingElement>(null);
  const extrasInput = useRef<HTMLInputElement>(null);
  const coveredHeading = useRef<HTMLElement>(null);
  const items = displayGroceriesByCategory.flatMap(([, rows]) => rows);
  const total = items.length + customItems.length;
  const collected = items.filter(item => checkedItems.has(item.item_key)).length + customItems.filter(item => item.isChecked).length;
  const visibleGroups = displayGroceriesByCategory.map(([category, rows]) => ({
    category, rows: rows.filter(item => matchesCollectionFilter(filter, checkedItems.has(item.item_key))),
  })).filter(group => group.rows.length);
  const visibleExtras = customItems.filter(item => matchesCollectionFilter(filter, item.isChecked));
  const progressLabel = total > 0 && collected === total ? "Everything on this list is collected." : undefined;

  if (loading && total === 0 && !pantryCheck) return <p role="status" className={styles.card}>Loading your shopping list…</p>;

  return <div className={styles.layout}>
    {loadError ? <p role="alert" className={styles.empty}>{loadError}</p> : null}
    <CollectionProgress total={total} collected={collected}>
      <button type="button" className={styles.primary} onClick={onEnterStoreMode} disabled={!total && !pantryCheck}>Enter Store Mode</button>
    </CollectionProgress>
    {purchaseTransfer}
    <div aria-live="polite">
      {progressLabel ? <p className={styles.lede}>{progressLabel}{pantryCheck ? " Pantry questions are still open." : ""}</p> : null}
      {undoMessage ? <div className={styles.subactions}><p>{undoMessage}</p><button type="button" className={styles.secondary} onClick={onUndo}>Undo</button></div> : null}
    </div>
    {pantryCheck ? <details className={styles.card} data-shop-pantry-check>
      <summary className="min-h-11 cursor-pointer py-2 font-semibold text-pine">
        Check pantry amounts{pantryCheckCount ? ` · ${pantryCheckCount} to review` : ""}
      </summary>
      {pantryCheck}
    </details> : null}
    <KitchenFilter label="Show shopping items" value={filter} choices={filters} onChange={setFilter} />
    <div className={styles.shopContent}>
      <div className={styles.shoppingList}>
        <section className={styles.card} aria-label="Groceries">
          <h2 ref={listHeading} tabIndex={-1} className={styles.focusTarget}>Groceries</h2>
          {visibleGroups.length ? visibleGroups.map(({ category, rows }) => <section className={styles.category} key={category}>
            <h3>{category}</h3>
            <ul>{rows.map(item => {
              const isCollected = checkedItems.has(item.item_key);
              const isRestored = restoredItems.includes(item.item_key);
              const name = /bell pepper/i.test(item.name) && !/\b(red|green|yellow|orange)\b/i.test(item.name) ? `${item.name} (Any color)` : item.name;
              const amount = item.buy_amount ? `Buy ${item.buy_amount}` : item.shortage_amount ? `Still need ${item.shortage_amount}` : item.needed_amount ? `Recipes use ${item.needed_amount}` : "";
              return <li key={item.item_key} className={styles.row} data-collected={isCollected || undefined}>
                <label>
                  <input type="checkbox" aria-label={`Collect ${name}`} checked={isCollected} onChange={() => {
                    if (filter !== "all") listHeading.current?.focus({ preventScroll: true });
                    onToggleCheckedItem(item.item_key);
                  }} />
                  <span><span className={styles.rowName}>{name}</span>
                    <span className={styles.rowAmount}>{[amount, item.restock_requested || item.category === "Restock" ? "Restock" : "", isCollected ? "Collected" : ""].filter(Boolean).join(" · ")}</span>
                  </span>
                </label>
                <GroceryDetails item={item}>
                  {item.buy_amount && item.shortage_amount ? <p>Still need {item.shortage_amount}</p> : null}
                  <p>{item.price_status === "unavailable" ? "Estimate unavailable" : `Package estimate ${formatCurrency(item.estimated_price)}`}</p>
                  <button type="button" className={styles.remove} onClick={() => {
                    listHeading.current?.focus({ preventScroll: true });
                    onRemoveGroceryItem(item.item_key);
                  }}>Remove {name} from list</button>
                  {isRestored ? <button type="button" className={styles.remove} onClick={() => {
                    listHeading.current?.focus({ preventScroll: true });
                    onRemoveRestoredItem(item.name);
                  }}>Undo added-back item</button> : null}
                </GroceryDetails>
              </li>;
            })}</ul>
          </section>) : <p className={styles.empty}>{filter === "all" ? "Groceries appear when you choose meals. You can add shopping extras below." : filter === "collected" ? "No collected groceries yet." : "No outstanding groceries."}</p>}
        </section>
        <section className={styles.card} aria-label="Shopping extras">
          <h2 ref={extrasHeading} tabIndex={-1} className={styles.focusTarget}>Shopping extras</h2>
          <p className={styles.lede}>Add anything you want to remember. Extras stay outside the meal budget.</p>
          {visibleExtras.length ? <ul>{visibleExtras.map(item => <li key={item.id} className={styles.row} data-collected={item.isChecked || undefined}>
            <div className="flex flex-wrap items-center justify-between gap-x-3">
              <label><input type="checkbox" aria-label={`Collect ${item.name}`} checked={item.isChecked} onChange={() => {
                if (filter !== "all") extrasHeading.current?.focus({ preventScroll: true });
                onSetCustomItemChecked(item.id, !item.isChecked);
              }} /><span><span className={styles.rowName}>{item.name}</span>{item.isChecked ? <span className={styles.rowAmount}>Collected</span> : null}</span></label>
              <button type="button" className={styles.remove} aria-label={`Remove shopping extra ${item.name}`} onClick={() => {
                extrasInput.current?.focus({ preventScroll: true });
                onRemoveCustomItem(item.id);
                setExtrasMessage(`${item.name} removed from shopping extras.`);
              }}>Remove</button>
            </div>
          </li>)}</ul> : null}
          <form className="mt-2 flex flex-wrap gap-2" onSubmit={event => {
            event.preventDefault();
            if (!newCustomItem.trim()) return;
            if (!onAddCustomItem(newCustomItem)) {
              setExtrasMessage("The list is still loading. Try adding the item again in a moment.");
              return;
            }
            if (filter === "collected") setFilter("all");
            setExtrasMessage(`${newCustomItem.trim()} added to shopping extras.`);
            setNewCustomItem("");
            extrasInput.current?.focus();
          }}>
            <input ref={extrasInput} type="text" aria-label="Add a shopping extra" value={newCustomItem} onChange={event => setNewCustomItem(event.target.value)} placeholder="e.g., paper towels" className="min-h-11 min-w-0 flex-1 rounded-xl border border-pine/30 px-3 text-base" />
            <button type="submit" disabled={!newCustomItem.trim()} className={styles.secondary}>Add item</button>
          </form>
          <p role="status" className="mt-2 text-sm">{extrasMessage}</p>
        </section>
      </div>
      <aside className={styles.shoppingAside} aria-label="Shopping information">
        {skippedGroceriesByCategory.length ? <details className={styles.card}>
          <summary ref={coveredHeading} className="min-h-11 cursor-pointer py-2 font-semibold text-pine">Covered by pantry</summary>
          <p className={styles.lede}>Compatible measured amounts or your confirmation cover these items for the current selection.</p>
          {skippedGroceriesByCategory.map(([category, rows]) => <section className={styles.category} key={category}>
            <h3>{category}</h3>
            <ul>{rows.map(item => <li key={item.item_key} className={styles.row}>
              <strong className={styles.rowName}>{item.name}</strong>
              <GroceryDetails item={item}><button type="button" className={styles.secondary} onClick={() => {
                coveredHeading.current?.focus({ preventScroll: true });
                onRestoreSkippedItem(item.name);
              }}>Add {item.name} back</button></GroceryDetails>
            </li>)}</ul>
          </section>)}
        </details> : null}
        <section className={styles.card}>
          <h2>Meal budget</h2>
          <p className="mt-2 font-semibold">{hasUnknownPrices ? "Estimate unavailable" : formatCurrency(totalCost)} / {formatCurrency(parsedBudget)}</p>
          <p className={budgetStatusTextClass}>{budgetStatusLabel}</p>
          {hasUnknownPrices ? <p className={styles.lede}>Confirm package sizes and prices at your store. An incomplete estimate cannot verify your budget.</p> : <>
            <div className="mt-3 h-3 overflow-hidden rounded-full bg-stone-200"><div className={`h-full ${budgetProgressBarClass}`} style={{ width: `${budgetPercentage}%` }} /></div>
            <p className={styles.lede}>{Math.round(rawBudgetPercentage)}% of budget used</p>
          </>}
          <button type="button" onClick={onCopyShoppingList} className={styles.secondary} disabled={!total}>Copy shopping list</button>
          <p role="status" className="mt-1 text-sm">{copied ? "Shopping list copied." : ""}</p>
        </section>
        <SmartCartFirstUseGuide area="shop" showGuidance={showGuidance} onDismissGuidance={onDismissGuidance} />
      </aside>
    </div>
  </div>;
}
