import { ingredientKey, parseIngredient } from "./ingredient-quantity.ts";

type Form = "dry" | "cooked" | "raw" | "canned" | "canned-drained" | "fresh" | "frozen" | "whole" | "ground" | "concentrated" | "prepared" | "unknown";

// Match key is the existing grocery identity. Base and form describe compatibility
// for review; sharing a base is never permission to match or convert.
export function readIngredientIdentity(label: string) {
  const [parsed, extra] = parseIngredient(label);
  if (!parsed?.name || extra || parsed.reviewRequired) return null;
  const key = ingredientKey(parsed.name);
  if (!key) return null;
  if (key === "garlic") return { key, label, base: key, form: "whole" as const };
  const prefixes: ReadonlyArray<readonly [RegExp, Form]> = [
    [/^canned (.+) drained$/, "canned-drained"], [/^canned (.+)$/, "canned"],
    [/^(?:dry|dried) (.+)$/, "dry"], [/^cooked (.+)$/, "cooked"],
    [/^(?:raw|uncooked) (.+)$/, "raw"], [/^fresh (.+)$/, "fresh"],
    [/^frozen (.+)$/, "frozen"], [/^whole (.+)$/, "whole"],
    [/^ground (.+)$/, "ground"], [/^concentrated (.+)$/, "concentrated"],
    [/^prepared (.+)$/, "prepared"],
  ];
  for (const [pattern, form] of prefixes) {
    const match = pattern.exec(key);
    if (match) {
      const base = ingredientKey(match[1]);
      // Verified synonyms for uncooked dry rice, with variety retained.
      const identity = key.startsWith("dried ") ? "dry " + base : key;
      return { key: identity, label, base, form };
    }
  }
  return { key, label, base: key, form: "unknown" as const };
}

export function needsMeasuredForm(label: string) {
  const identity = readIngredientIdentity(label);
  if (!identity) return true;
  if (/\brice$/.test(identity.base)) return !["dry", "cooked", "frozen"].includes(identity.form);
  if (/\b(?:bean|chickpea|lentil)$/.test(identity.base) && !/\b(?:green|snap) bean$/.test(identity.base)) {
    return !["dry", "cooked", "canned-drained", "frozen"].includes(identity.form);
  }
  return false;
}

export function measuredFormChoices(label: string) {
  const identity = readIngredientIdentity(label);
  if (!identity || !needsMeasuredForm(label)) return [];
  const base = identity.base;
  if (base === "rice") return ["Dry white rice", "Dry brown rice", "Cooked rice"];
  if (/\brice$/.test(base)) return [`Dry ${base}`, `Cooked ${base}`];
  if (identity.form === "canned") return [`Canned ${base} (drained)`];
  return [`Dried ${base}`, `Cooked ${base}`, `Canned ${base} (drained)`];
}
