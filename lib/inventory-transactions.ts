import { measuredFormChoices, needsMeasuredForm, readIngredientIdentity } from "./ingredient-identity.ts";
import { catalogSuggestion } from "./ingredient-search.ts";
import { convertQuantity, formatQuantity, isPackageUnit, parseIngredient, parseQuantity } from "./ingredient-quantity.ts";
import type { PantryEntry } from "./pantry.ts";
import { prepareKitchenOperation, type BatchChange, type CookCommand, type KitchenHistory, type LeftoverCommand } from "./kitchen-transactions.ts";

export const purchaseUnits = ["each", "clove", "g", "kg", "oz", "lb", "ml", "l", "cup", "fl oz", "tsp", "tbsp", "can", "bag", "box", "jar", "bottle", "pack"] as const;
export type PurchaseUnit = typeof purchaseUnits[number];
export type PurchaseLine = { source: string; name: string; quantity: number; unit: PurchaseUnit; measuredBefore?: number };
export type StockChange = { before: PantryEntry | null; after: PantryEntry | null };
export type InventoryCommand = { id: string; revision: number } & ({ kind: "purchase"; lines: PurchaseLine[] } | { kind: "correction"; receipt: string } | CookCommand | LeftoverCommand);
export type InventoryReceipt = {
  id: string; revision: number; at: string; command: InventoryCommand; changes: StockChange[]; batch?:BatchChange;
};
export type InventoryState = { revision: number; entries: PantryEntry[]; receipts: InventoryReceipt[]; retired?: {id:string;sources:string[]}[]; kitchen?:KitchenHistory };
export class InventoryError extends Error {
  constructor(message: string, public readonly code: "invalid" | "stale" | "conflict" = "invalid") { super(message); }
}
export const emptyInventory = (entries: PantryEntry[] = []): InventoryState => ({ revision: 0, entries, receipts: [] });
export const inventoryReceiptAge = 90 * 86400000;

export function trimInventoryHistory<T extends InventoryState>(state:T, now:number) {
  const receipts:InventoryReceipt[]=[];
  const retired=[...(state.retired ?? [])];
  for (const receipt of state.receipts) {
    if (now-Date.parse(receipt.at) <= inventoryReceiptAge) receipts.push(receipt);
    else retired.push({id:receipt.id,sources:receipt.command.kind==="purchase" ? receipt.command.lines.map(line=>line.source) : []});
  }
  return {...state,receipts,retired};
}

export function quantityAllowed(value: number, unit: string, zero = false) {
  return Number.isFinite(value) && value >= (zero ? 0 : 0.000001) && value <= 1_000_000 &&
    (!(unit === "each" || unit === "clove" || isPackageUnit(unit)) || Number.isInteger(value));
}

export function parsePurchasedAmount(value: string, unit: PurchaseUnit, zero = false) {
  const parsed = parseQuantity(value);
  return parsed && !parsed.unit && quantityAllowed(parsed.value, unit, zero) ? parsed.value : undefined;
}

// Resolve a manual shopping label only to an explicit catalog match. A leading
// package label can help discover the identity but never supplies an amount.
export function purchaseFoodName(label: string) {
  const cleaned = label.replace(/^\s*(?:a\s+)?(?:bag|can|box|bottle|jar|pack)\s+of\s+/i, "");
  const parsed = parseIngredient(cleaned);
  return parsed.length === 1 && !parsed[0].reviewRequired ? catalogSuggestion(parsed[0].name)?.name : undefined;
}

export function purchaseForms(name: string): string[] {
  if (needsMeasuredForm(name)) return measuredFormChoices(name);
  const identity = readIngredientIdentity(name);
  if (identity?.form === "unknown" && /\b(?:chicken|turkey|beef|pork|salmon|cod|shrimp)\b/i.test(identity.base)) {
    return ["Raw", "Cooked", "Frozen"].map(form => `${form} ${name.toLowerCase()}`);
  }
  return [];
}

function invalid(message: string): never { throw new InventoryError(message); }
const lookup = (entry: PantryEntry) => readIngredientIdentity(entry.name)?.key;
const normalizeAmount = (amount: number) => Number(amount.toFixed(8));

export function purchaseChanges(entries: readonly PantryEntry[], lines: readonly PurchaseLine[]): StockChange[] {
  if (lines.length < 1 || lines.length > 40) invalid("Select between 1 and 40 purchased food items.");
  const seen = new Set<string>();
  const sources = new Set<string>();
  return lines.map(line => {
    const [parsed] = parseIngredient(line.name);
    const identity = readIngredientIdentity(line.name);
    const key = identity?.key;
    if (!key || parsed.amount || parsed.preparation || purchaseForms(line.name).length || needsMeasuredForm(line.name))
      invalid(`Confirm the exact food and preparation form for ${line.name}.`);
    if (!catalogSuggestion(line.name) && !catalogSuggestion(identity.base))
      invalid(`Choose a recognized food for ${line.name}. Other items can stay on your shopping list.`);
    if (sources.has(line.source) || seen.has(key)) invalid("Combine matching food amounts into a single line before confirming.");
    sources.add(line.source);
    seen.add(key);
    if (!purchaseUnits.includes(line.unit) || !quantityAllowed(line.quantity, line.unit)) invalid(`Enter a valid purchased amount and unit for ${line.name}.`);
    const matches = entries.filter(item => lookup(item) === key);
    if (matches.length > 1) invalid(`Reconcile the duplicate Pantry entries for ${line.name} before transferring.`);
    const before = matches[0] ?? null;
    if (line.measuredBefore !== undefined && (!before || before.quantity !== undefined || !quantityAllowed(line.measuredBefore, line.unit, true)))
      invalid(`Check the previous amount for ${line.name} again.`);
    if (before && before.quantity === undefined && line.measuredBefore === undefined)
      invalid(`Measure the existing ${line.name} first, or exclude it from this transfer.`);
    const previousUnit = before?.unit === "" ? "each" : before?.unit;
    const unit = before?.quantity !== undefined && previousUnit ? previousUnit : line.unit;
    if (before?.quantity !== undefined && !previousUnit) invalid(`Confirm the unit of the existing ${line.name} in Pantry first.`);
    const added = line.unit === unit ? line.quantity : convertQuantity({value:line.quantity, unit:line.unit}, unit);
    if (added === null) invalid(`The amounts for ${line.name} use different measurements. Check the actual amount in Pantry or exclude this purchase. Package sizes are never inferred.`);
    const quantity = normalizeAmount((before?.quantity ?? line.measuredBefore ?? 0) + added);
    if (!quantityAllowed(quantity, unit)) invalid(`The resulting amount for ${line.name} is outside the supported range.`);
    return {before, after:{name:before?.name ?? line.name, quantity, unit, status:"owned"}};
  });
}

export function applyStockChanges(entries: readonly PantryEntry[], changes: readonly StockChange[]) {
  const records = new Map(changes.flatMap(change => change.before ? [[change.before.name, change.after] as const] : []));
  const next = entries.flatMap(item => records.has(item.name) ? records.get(item.name) ?? [] : item);
  return [...next, ...changes.flatMap(change => !change.before && change.after ? [change.after] : [])];
}

export function prepareInventoryOperation(state: InventoryState, command: InventoryCommand, at: string) {
  const prior = state.receipts.find(receipt => receipt.id === command.id);
  if (prior) {
    if (JSON.stringify(prior.command) !== JSON.stringify(command)) throw new InventoryError("This confirmation was already used for different amounts.", "conflict");
    return {state, receipt:prior, replay:true};
  }
  if (state.retired?.some(item=>item.id===command.id)) throw new InventoryError("This confirmation has expired. Check your current amounts in Pantry.", "conflict");
  if (command.revision !== state.revision) throw new InventoryError("Pantry changed since this review. Refresh the amounts and review again.", "stale");
  const outcome = command.kind==="cook" || command.kind==="leftover" ? prepareKitchenOperation(state,command.id,command,at) : undefined;
  const changes = outcome?.changes ?? (command.kind === "purchase" ? purchaseChanges(state.entries, command.lines) : command.kind==="correction" ? correctionChanges(state, command.receipt) : []);
  if (command.kind === "purchase") {
    const used = new Set([
      ...state.receipts.flatMap(item => item.command.kind === "purchase" ? item.command.lines.map(line => line.source) : []),
      ...(state.retired ?? []).flatMap(item=>item.sources),
    ]);
    if (command.lines.some(line => used.has(line.source))) throw new InventoryError("A collected item in this review was already transferred. Collect the item again for a new purchase.", "conflict");
  }
  const entries = applyStockChanges(state.entries, changes);
  if (entries.length > 200) invalid("Your pantry is full. Remove an unused item before transferring.");
  const receipt:InventoryReceipt = {id:command.id, revision:state.revision + 1, at, command, changes,...(outcome?.batch ? {batch:outcome.batch} : {})};
  return { receipt, replay:false, state:{...state,revision:receipt.revision, entries, receipts:[receipt,...state.receipts],...(outcome ? {kitchen:outcome.kitchen} : {})} };
}

function correctionChanges(state: InventoryState, id: string) {
  const receipt = state.receipts.find(item => item.id === id);
  if (receipt?.command.kind !== "purchase" || receipt.revision !== state.revision)
    throw new InventoryError("Pantry has changed since this purchase. Measure what you have and edit it in Pantry. The original receipt stays in your history.", "stale");
  return receipt.changes.map(({before,after}) => ({before:after,after:before}));
}

export function stockLabel(entry: PantryEntry | null) {
  return !entry ? "No entry" : entry.quantity === undefined ? "Amount unknown" : formatQuantity({value:entry.quantity,unit:entry.unit ?? ""});
}
