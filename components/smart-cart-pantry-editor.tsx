"use client";

import { useId, useState, useEffect, useLayoutEffect, useRef, useMemo } from "react";
import { normalizePantry, addPantryEntry, type PantryEntry } from "../lib/pantry";
import { ingredientKey, parseQuantity, isPackageUnit } from "../lib/ingredient-quantity";
import { measuredFormChoices, readIngredientIdentity } from "../lib/ingredient-identity";
import { PANTRY_PAGE_SIZE, matchesPantryAmount, pantryAmountLabel, pantryFormLabel, pantryGroups, pantryPickerMatches, type PantryAmountFilter } from "../lib/pantry-picker";
import type { GroceryListItem } from "../lib/grocery-list";
import { KitchenFilter } from "./planner/kitchen-experience";
import styles from "./planner/kitchen-experience.module.css";

const control = "min-h-11 w-full min-w-0 rounded-xl border border-pine/30 bg-white px-3 py-2 text-base text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine";
const button = "min-h-11 rounded-xl px-3 py-2 text-sm font-semibold text-pine focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine";
const amountFilters = [
  { value: "all", label: "All ingredients" },
  { value: "measured", label: "Measured" },
  { value: "unknown", label: "Amount unknown" },
] as const;

// Only mounted for the one open ingredient. Collapsed inventories have no forms.
function PantryDetails({ entry, need, onChange, onRemove, onDone }: {
  entry: PantryEntry; need?: GroceryListItem;
  onChange: (value: PantryEntry) => void; onRemove: () => void; onDone: () => void;
}) {
  const [amount, setAmount] = useState(entry.quantity?.toString() ?? "");
  const [error, setError] = useState("");
  const id = useId();
  const quantityRef = useRef<HTMLInputElement>(null);
  const [formChoice, setFormChoice] = useState("");
  const formChoices = measuredFormChoices(entry.name);
  useEffect(() => { quantityRef.current?.focus(); }, []);
  useEffect(() => { setAmount(entry.quantity?.toString() ?? ""); }, [entry.quantity]);
  const units = ["each", "g", "kg", "oz", "lb", "tsp", "tbsp", "cup", "ml", "l", "clove", "bottle", "can", "jar", "pack", "bag", "box"];

  function commitAmount() {
    const q = parseQuantity(amount);
    if (amount.trim() && (!q || q.unit)) {
      setError("Use zero, a positive number or a fraction, or leave blank.");
      return false;
    }
    setError("");
    if (q?.value !== entry.quantity) onChange({ ...entry, quantity: q?.value, unit: entry.unit || "each", confirmedFor: undefined });
    return true;
  }

  return <div className="border-t border-pine/15 bg-cream/50 p-3" onKeyDown={event => {
    if (event.key === "Escape" && event.target instanceof HTMLInputElement) {
      event.preventDefault(); event.stopPropagation();
      if (commitAmount()) onDone();
    }
  }}>
    {formChoices.length > 0 && <div className="mb-3">
      <label className="block text-sm">Preparation form
        <select className={control} value={formChoice} onChange={event => setFormChoice(event.target.value)}>
          <option value="">Choose the form you have</option>
          {formChoices.map(choice => <option key={choice} value={choice}>{choice}</option>)}
        </select>
      </label>
      <p className="mt-1 text-xs">Confirming the form clears the old amount. Measure the ingredient in its confirmed form.</p>
      <button className={button} type="button" disabled={!formChoice} onClick={() => {
        if (formChoices.includes(formChoice)) onChange({ name: formChoice, status: entry.status });
      }}>Confirm preparation form</button>
    </div>}
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <label htmlFor={`${id}-quantity`} className="min-w-0 text-sm">Quantity (optional)
        <input ref={quantityRef} id={`${id}-quantity`} className={control} inputMode="decimal" value={amount} placeholder="Unknown"
          aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined}
          onChange={event => setAmount(event.target.value)} onBlur={commitAmount}
          onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); if (commitAmount()) onDone(); } }} />
      </label>
      <label htmlFor={`${id}-unit`} className="min-w-0 text-sm">Unit
        <select id={`${id}-unit`} className={control} value={entry.unit || "each"} onChange={event => onChange({ ...entry, unit: event.target.value, confirmedFor: undefined })}>
          {[...new Set([...units, ...(entry.unit ? [entry.unit] : [])])].map(unit => <option key={unit} value={unit}>{unit === "cup" ? "cup (US)" : unit}</option>)}
        </select>
      </label>
    </div>
    <label className="mt-3 block text-sm">Stock label
      <select className={control} value={entry.status} onChange={event => onChange({ ...entry, status: event.target.value as PantryEntry["status"], confirmedFor: undefined })}>
        <option value="owned">Have some</option><option value="stocked">Have some (previously fully stocked)</option><option value="low">Running low</option><option value="restock">Need to buy</option>
      </select>
    </label>
    {error ? <p id={`${id}-error`} role="alert" className="mt-2 text-sm text-berry">{error}</p> : null}
    {need ? <div className="mt-3 text-sm"><p>Selected recipes use: {need.needed_amount}</p>
      {entry.confirmedFor === need.requirement_key ? <p className="font-semibold text-pine">Enough confirmed for the current selection</p> : entry.quantity === undefined ? <button type="button" onClick={() => onChange({ ...entry, confirmedFor: need.requirement_key })} className={`${button} mt-1 underline`}>I have enough for this week</button> : null}
    </div> : null}
    <p className="mt-2 text-xs leading-5 text-ink/75">Stock labels do not measure an amount. Choose the unit you measured; changing units does not convert the quantity.</p>
    {entry.unit && isPackageUnit(entry.unit) ? <p className="mt-1 text-xs leading-5">Package size is unknown. A bottle or can cannot be converted to cups or grams automatically.</p> : null}
    <div className="mt-3 flex flex-wrap justify-between gap-2">
      <button type="button" aria-label={`Remove ${entry.name} from pantry`} onClick={onRemove} className={`${button} text-berry underline`}>Remove</button>
      <button type="button" onClick={() => { if (commitAmount()) onDone(); }} className={`${button} border border-pine/30 bg-white`}>Done editing</button>
    </div>
  </div>;
}

function InventoryRow({ entry, expanded, searching, need, onOpen, onClose, onChange, onRemove }: {
  entry: PantryEntry; expanded: boolean; searching: boolean; need?: GroceryListItem;
  onOpen: () => void; onClose: () => void; onChange: (value: PantryEntry) => void; onRemove: () => void;
}) {
  const id = useId();
  const rowRef = useRef<HTMLButtonElement>(null);
  const form = pantryFormLabel(entry.name);
  return <li className="min-w-0 overflow-hidden rounded-xl border border-pine/15 bg-white">
    <button ref={rowRef} type="button" aria-expanded={expanded} aria-controls={expanded ? id : undefined}
      onClick={expanded ? onClose : onOpen} data-pantry-row className="flex min-h-14 w-full min-w-0 items-center justify-between gap-3 px-3 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-pine">
      <span className="min-w-0">
        <span className="block break-words text-sm font-semibold text-ink">{entry.name}</span>
        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink/75">
          {searching ? <span>Already added</span> : null}
          <span className={`${styles.quantity} ${entry.quantity === undefined ? styles.unknown : ""}`}>{pantryAmountLabel(entry)}</span>
          {form ? <span>{form}</span> : null}
          {entry.status === "low" ? <span>Running low</span> : entry.status === "restock" ? <span>Need to buy</span> : null}
        </span>
      </span>
      <span className="shrink-0 text-xs font-semibold text-pine">{expanded ? "Close" : "Edit"}<span className="sr-only"> {entry.name}</span></span>
    </button>
    {expanded ? <div id={id}><PantryDetails entry={entry} need={need} onChange={onChange} onRemove={onRemove}
      onDone={() => { onClose(); rowRef.current?.focus(); }} /></div> : null}
  </li>;
}

export function SmartCartPantryEditor({ entries, options, onChange, requirements = [] }: {
  entries: PantryEntry[]; options: Record<string, readonly string[]>;
  onChange: (entries: PantryEntry[]) => void; requirements?: GroceryListItem[];
}) {
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [openCategories, setOpenCategories] = useState<Record<string, boolean>>({});
  const [limits, setLimits] = useState<Record<string, number>>({});
  const [searchLimit, setSearchLimit] = useState(PANTRY_PAGE_SIZE);
  const [amountFilter, setAmountFilter] = useState<PantryAmountFilter>("all");
  const id = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const inventoryRef = useRef<HTMLElement>(null);
  const pendingRemoval = useRef<{ targets: HTMLButtonElement[]; top: number } | null>(null);
  const resultsRef = useRef<HTMLUListElement>(null);
  const groups = useMemo(() => pantryGroups(entries, options), [entries, options]);
  const unknownCount = entries.filter(entry => entry.quantity === undefined).length;
  const searching = !!query.trim();
  const matches = searching ? pantryPickerMatches(entries, options, query) : [];
  const canAddCustom = searching && !!ingredientKey(query) && !matches.some(match => match.exact);

  function add(name: string) {
    const next = addPantryEntry(entries, name);
    const key = ingredientKey(name);
    const entry = next.find(item => ingredientKey(item.name) === key);
    if (!entry) { setMessage("Pantry limit reached. Remove an ingredient before adding another."); return; }
    if (next !== entries) onChange(next);
    setAmountFilter("all");
    setMessage(next === entries ? `${entry.name} is already added. Edit it below.` : `${entry.name} added. Its amount is unknown until you enter a quantity or confirm enough for this week.`);
    const group = pantryGroups(next, options).find(group => group.entries.some(item => ingredientKey(item.name) === key));
    if (group) {
      setOpenCategories(current => ({ ...current, [group.name]: true }));
      const position = group.entries.findIndex(item => ingredientKey(item.name) === key);
      setLimits(current => ({ ...current, [group.name]: Math.max(current[group.name] ?? PANTRY_PAGE_SIZE, position + 1) }));
    }
    setQuery(""); setExpanded(key);
  }
  useLayoutEffect(() => {
    const removal = pendingRemoval.current;
    if (!removal) return;
    pendingRemoval.current = null;
    const nearby = removal.targets.find(button => button.isConnected);
    const replacement = resultsRef.current?.querySelector<HTMLButtonElement>("[data-pantry-suggestion]");
    const target = nearby ?? replacement ??
      inventoryRef.current?.querySelector<HTMLButtonElement>("[data-pantry-category]") ?? searchRef.current;
    target?.focus({ preventScroll: true });
    window.scrollTo({ top: removal.top, behavior: "instant" });
    // The list can become shorter. Bring the fallback into view only if needed.
    const bounds = target?.getBoundingClientRect();
    if (bounds && (bounds.bottom < 0 || bounds.top > window.innerHeight)) {
      target?.scrollIntoView({ block: "nearest", behavior: "instant" });
    }
  }, [entries]);

  function remove(entry: PantryEntry, key: string) {
    const openRow = inventoryRef.current?.querySelector<HTMLButtonElement>('[data-pantry-row][aria-expanded="true"]');
    const rows = Array.from(openRow?.closest("ul")?.querySelectorAll<HTMLButtonElement>("[data-pantry-row]") ?? []);
    const index = openRow ? rows.indexOf(openRow) : -1;
    const category = openRow?.closest("[data-pantry-group]")?.querySelector<HTMLButtonElement>("[data-pantry-category]");
    pendingRemoval.current = {
      targets: [rows[index + 1], rows[index - 1], category].filter((target): target is HTMLButtonElement => !!target),
      top: window.scrollY,
    };
    onChange(entries.filter(item => ingredientKey(item.name) !== key));
    setExpanded(null);
    setMessage(`${entry.name} removed from pantry.`);
  }

  function row(entry: PantryEntry) {
    const key = ingredientKey(entry.name);
    return <InventoryRow key={key} entry={entry} expanded={expanded === key} searching={searching} need={requirements.find(need => need.item_key === key)}
      onOpen={() => setExpanded(key)} onClose={() => setExpanded(null)}
      onChange={value => {
        const nextKey = ingredientKey(value.name);
        if (nextKey !== key && entries.some(item => item !== entry && readIngredientIdentity(item.name)?.key === readIngredientIdentity(value.name)?.key)) {
          setMessage(`${value.name} is already in your pantry. Edit that entry first. The original was kept.`);
          return;
        }
        if (!matchesPantryAmount(amountFilter, value)) setAmountFilter("all");
        const next = normalizePantry(entries.map(item => ingredientKey(item.name) === key ? value : item));
        onChange(next);
        if (nextKey !== key) {
          const group = pantryGroups(next, options).find(group => group.entries.some(item => ingredientKey(item.name) === nextKey));
          if (group) {
            setOpenCategories(current => ({ ...current, [group.name]: true }));
            setLimits(current => ({ ...current, [group.name]: Math.max(current[group.name] ?? PANTRY_PAGE_SIZE, group.entries.findIndex(item => ingredientKey(item.name) === nextKey) + 1) }));
          }
          setQuery("");
          setExpanded(nextKey);
        }
        setMessage(nextKey === key ? `${value.name} updated for this week.` : `${value.name} confirmed. Enter its measured amount.`);
      }}
      onRemove={() => remove(entry, key)} />;
  }

  return <section ref={inventoryRef} className={`${styles.layout} [overflow-anchor:none]`} aria-label="Pantry ingredients">
    <div className={styles.card}>
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
      <h2 className={styles.introTitle}>Your pantry</h2>
      <p className="text-sm text-ink/75">{entries.length} {entries.length === 1 ? "ingredient" : "ingredients"} · {unknownCount} amount{unknownCount === 1 ? "" : "s"} unknown</p>
    </div>
    <label htmlFor={id} className="mb-1 block text-sm font-semibold">Search or add ingredients</label>
    <div className={styles.pantrySearch}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="10" cy="10" r="6" /><path d="m15 15 6 6" /></svg>
      <input ref={searchRef} id={id} className={control} type="search" value={query} maxLength={200}
        aria-describedby={`${id}-help ${id}-status`} aria-controls={searching ? `${id}-results` : undefined}
        onChange={event => { setQuery(event.target.value); setExpanded(null); setSearchLimit(PANTRY_PAGE_SIZE); setMessage(""); }}
        onKeyDown={event => {
          if (event.key === "Enter") event.preventDefault();
          if (event.key === "ArrowDown") { event.preventDefault(); resultsRef.current?.querySelector<HTMLButtonElement>("button")?.focus(); }
          if (event.key === "Escape") { event.preventDefault(); setQuery(""); setExpanded(null); }
        }} placeholder="e.g., chickpeas or olive oil" />
    </div>
    <p id={`${id}-help`} className="mt-2 text-sm text-ink/75">Search your pantry and ingredient suggestions. An unknown amount still needs a quantity check.</p>
    <p id={`${id}-status`} role="status" aria-live="polite" className="mt-2 text-sm font-medium">{message || (searching ? `${matches.length} matches, ordered by relevance. Already-added ingredients have Edit.` : "")}</p>
    </div>
    {searching ? <div onKeyDown={event => { if (event.key === "Escape" && event.target instanceof HTMLButtonElement) { event.preventDefault(); setQuery(""); setExpanded(null); searchRef.current?.focus(); } }}>
      <ul id={`${id}-results`} ref={resultsRef} aria-label="Ingredient search results" className="space-y-2">
        {matches.slice(0, searchLimit).map(match => match.entry ? row(match.entry) : <li key={match.key}>
          <button type="button" data-pantry-suggestion onClick={() => add(match.name)} className={`${button} flex w-full min-w-0 items-center justify-between gap-3 border border-pine/20 bg-white text-left`}>
            <span className="min-w-0 break-words">{match.name}</span><span className="shrink-0">Add<span className="sr-only"> {match.name} to pantry</span></span>
          </button>
        </li>)}
        {canAddCustom ? <li><button type="button" onClick={() => add(query.trim())} className={`${button} w-full break-words border border-pine/30 bg-orange-50 text-left`}>Add custom ingredient: {query.trim()}</button></li> : null}
      </ul>
      {matches.some(match => !!match.entry) ? <p className="mt-2 text-xs text-ink/75">Ingredients with Edit are already added to your pantry.</p> : null}
      {matches.length > searchLimit ? <button type="button" className={`${button} mt-2 underline`} onClick={() => setSearchLimit(current => current + PANTRY_PAGE_SIZE)}>Show more matches ({matches.length - searchLimit} remaining)</button> : null}
      {!matches.length && !canAddCustom ? <p className="text-sm">Enter an ingredient name to see suggestions.</p> : null}
      <button type="button" className={`${button} mt-2 underline`} onClick={() => { setQuery(""); setExpanded(null); searchRef.current?.focus(); }}>Clear search</button>
    </div> : <>
      {entries.length ? <KitchenFilter label="Filter pantry by measured amount" value={amountFilter} choices={amountFilters} onChange={next => { setExpanded(null); setAmountFilter(next); }} /> : null}
      {!entries.length ? <p className={styles.empty}>Your pantry is empty. Search above to add an ingredient.</p> : null}
      {entries.length && !entries.some(entry => matchesPantryAmount(amountFilter, entry)) ? <p role="status" className={styles.empty}>No pantry ingredients match this filter.</p> : null}
      <div className={styles.pantryGroups}>
      {groups.map((group, index) => {
        const visibleEntries = group.entries.filter(entry => matchesPantryAmount(amountFilter, entry));
        if (!visibleEntries.length) return null;
        const isOpen = !!openCategories[group.name];
        const limit = limits[group.name] ?? PANTRY_PAGE_SIZE;
        return <div key={group.name} data-pantry-group className={styles.inventoryGroup}>
          <h3><button type="button" data-pantry-category aria-expanded={isOpen} aria-controls={isOpen ? `${id}-category-${index}` : undefined}
            onClick={() => { setOpenCategories(current => ({ ...current, [group.name]: !isOpen })); if (isOpen && group.entries.some(entry => ingredientKey(entry.name) === expanded)) setExpanded(null); }}
            className={`${button} flex w-full min-w-0 items-center justify-between gap-3 text-left`}>
            <span className="min-w-0 break-words">{group.name} <span className="font-normal">({visibleEntries.length})</span></span><span aria-hidden="true" className="shrink-0">{isOpen ? "−" : "+"}</span>
          </button></h3>
          {isOpen ? <div id={`${id}-category-${index}`} className="px-2 pb-2"><ul aria-label={`${group.name} inventory`} className="space-y-1">{visibleEntries.slice(0, limit).map(row)}</ul>
            {visibleEntries.length > limit ? <button type="button" className={`${button} mt-2 underline`} onClick={() => setLimits(current => ({ ...current, [group.name]: limit + PANTRY_PAGE_SIZE }))}>Show more in {group.name} ({visibleEntries.length - limit} remaining)</button> : null}
          </div> : null}
        </div>;
      })}
    </div></>}
  </section>;
}
