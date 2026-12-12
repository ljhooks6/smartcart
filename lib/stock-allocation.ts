import { needsMeasuredForm, readIngredientIdentity } from "./ingredient-identity.ts";
import { convertQuantity, measuredUnit, normalizeUnit, type Quantity } from "./ingredient-quantity.ts";

type Stock = { name: string; quantity?: number; unit?: string; status?: string };
export type StockResult = {
  state: "covered" | "partial" | "unknown" | "missing" | "incompatible";
  covered: number;
  remaining: number;
  reason?: "measurement" | "form" | "duplicate" | "unit";
};

// Evaluate in caller order. Stock is local to the computation. Identical duplicate
// measurements count once; conflicting measurements require confirmation.
export class StockLedger {
  private readonly stock = new Map<string, { identity: NonNullable<ReturnType<typeof readIngredientIdentity>>; quantity?: Quantity; conflict: boolean }>();

  constructor(entries: readonly Stock[]) {
    for (const entry of entries) {
      const identity = readIngredientIdentity(entry.name);
      if (!identity) continue;
      const unit = normalizeUnit(entry.unit ?? "");
      const value = entry.status === "restock" ? 0 : entry.quantity;
      const quantity = typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1000000 ? { value, unit } : undefined;
      const prior = this.stock.get(identity.key);
      if (prior) {
        if (prior.quantity && quantity && (prior.quantity.unit === unit ? prior.quantity.value !== quantity.value : convertQuantity(quantity, prior.quantity.unit) !== prior.quantity.value)) prior.conflict = true;
        if (!prior.quantity) prior.quantity = quantity;
      } else this.stock.set(identity.key, { identity, quantity, conflict: false });
    }
  }

  allocate(name: string, required: Quantity, strictForm = false): StockResult {
    const identity = readIngredientIdentity(name);
    const outstanding = (state: StockResult["state"], reason?: StockResult["reason"]): StockResult =>
      ({ state, remaining: required.value, covered: 0, reason });
    if (!identity || strictForm && needsMeasuredForm(name)) return outstanding("incompatible", "form");
    if (!Number.isFinite(required.value) || required.value <= 0 || !measuredUnit(required.unit)) return outstanding("incompatible", "unit");
    const entry = this.stock.get(identity.key);
    if (!entry) return [...this.stock.values()].some(other => other.identity.base === identity.base)
      ? outstanding("incompatible", "form") : outstanding("missing");
    if (entry.conflict) return outstanding("unknown", "duplicate");
    if (!entry.quantity) return outstanding("unknown", "measurement");
    if (entry.quantity.value === 0) return outstanding("missing");
    const used = convertQuantity(required, entry.quantity.unit);
    if (used === null) return outstanding("incompatible", "unit");
    const initial = entry.quantity.value;
    // Only relative floating point noise is tolerated. A real tiny requirement
    // can never be covered by zero or a fixed rounding threshold.
    if (used - initial <= Math.max(used, initial) * Number.EPSILON * 4) {
      entry.quantity.value = Math.max(0, initial - used);
      return { state: "covered", covered: required.value, remaining: 0 };
    }
    const covered = Math.min(required.value, convertQuantity(entry.quantity, required.unit)!);
    entry.quantity.value = 0;
    return { state: "partial", remaining: required.value - covered, covered };
  }

  // Discard deductions for a rejected dinner so later candidates can use the
  // same stock. No exception handler can accidentally commit a partial trial.
  tryDish(check: (ledger: StockLedger) => boolean) {
    const trial = new StockLedger([]);
    for (const [key, entry] of this.stock) trial.stock.set(key, { ...entry, quantity: entry.quantity && { ...entry.quantity } });
    if (!check(trial)) return false;
    for (const [key, entry] of trial.stock) this.stock.set(key, entry);
    return true;
  }
}

