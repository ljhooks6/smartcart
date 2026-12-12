import { readIngredientIdentity } from "./ingredient-identity.ts";
import { normalizePantry, type PantryEntry } from "./pantry.ts";

const maxAge = 7 * 86400000;
const maxFuture = 5 * 60000;
const key = (name: string) => readIngredientIdentity(name)?.key ?? "";
const ids = /^[a-z0-9-]{1,100}$/i;
export const activePlanPantryKey = (owner: string) => `mealcaddie:active-pantry-v2:${owner}`;
export type ActivePantry = {
  version: 2; owner: string; batch: string; measuredAt: number; updatedAt: number; names: string[];
  original: PantryEntry[]; current: PantryEntry[];
};

function limited(items: PantryEntry[], names: string[]) {
  const required = new Set(names);
  return normalizePantry(items).filter(item=>required.has(key(item.name))).map(({name,quantity,unit,status})=>({name,quantity,unit,status}));
}

export function createActivePantry(owner: string, batch: string, measuredAt: number, requirements: readonly string[], entries: PantryEntry[], now: number): ActivePantry | null {
  const names=[...new Set(requirements.map(key).filter(Boolean))].slice(0,200);
  return readActivePantry({version:2,owner,batch,measuredAt,updatedAt:now,names,original:limited(entries,names),current:limited(entries,names)},owner,now);
}

export function readActivePantry(value: unknown, owner: string, now: number): ActivePantry | null {
  if (!value || typeof value !== "object" || !owner || owner==="guest") return null;
  const item=value as ActivePantry;
  if (item.version!==2 || item.owner!==owner || typeof item.batch!=="string" || !ids.test(item.batch) ||
      !Number.isFinite(item.measuredAt) || !Number.isFinite(item.updatedAt) || item.measuredAt>item.updatedAt ||
      now-item.measuredAt>maxAge || item.updatedAt>now+maxFuture || !Array.isArray(item.names) || item.names.length>200 ||
      item.names.some(name=>typeof name!=="string" || !name || name.length>180) ||
      !Array.isArray(item.original) || item.original.length>200 || !Array.isArray(item.current) || item.current.length>200) return null;
  return {version:2,owner,batch:item.batch,measuredAt:item.measuredAt,updatedAt:item.updatedAt,names:item.names,
    original:limited(item.original,item.names),current:limited(item.current,item.names)};
}

export function mergePantryEdits(record: ActivePantry, previous: PantryEntry[], next: PantryEntry[], now: number): ActivePantry {
  const before=new Map(limited(previous,record.names).map(item=>[key(item.name),item]));
  const after=new Map(limited(next,record.names).map(item=>[key(item.name),item]));
  const current=new Map(record.current.map(item=>[key(item.name),item]));
  for(const name of new Set([...before.keys(),...after.keys()])) {
    if(JSON.stringify(before.get(name))===JSON.stringify(after.get(name))) continue;
    const item=after.get(name);
    if(item)current.set(name,item); else current.delete(name);
  }
  return {...record,current:[...current.values()],updatedAt:now};
}

export function confirmRecoveredPantry(record: ActivePantry, current: PantryEntry[]) {
  const latest=new Set(current.map(item=>key(item.name)));
  return [...current,...record.current.filter(item=>!latest.has(key(item.name)))];
}
