import { getMealRequestHeaders } from "./meal-request-headers";
import type { InventoryCommand, InventoryReceipt, InventoryState } from "./inventory-transactions";
import type { CookingReference } from "./kitchen-command-schema";
import type { KitchenRecipe, PreparedBatch } from "./kitchen-transactions";

export class InventoryRequestFailure extends Error {
  constructor(message: string, public readonly code?: string) { super(message); }
}

export async function requireDeviceInventoryWrites(owner:string) {
  const response=await fetch("/api/inventory-release-state",{
    headers:await getMealRequestHeaders(owner),cache:"no-store",
  });
  const result=await response.json();
  if (!response.ok || result.paused !== false) {
    throw new InventoryRequestFailure(result.error ?? "Pantry updates are paused. Your saved records are still available.",
      result.paused === true ? "maintenance" : "unavailable");
  }
}

export async function requestCloudInventory(owner: string, command?: InventoryCommand) {
  const response = await fetch("/api/pantry-inventory", {
    method:command ? "POST" : "GET",
    headers:await getMealRequestHeaders(owner),
    body:command ? JSON.stringify(command) : undefined,
    cache:"no-store",
  });
  const result = await response.json();
  if (!response.ok) throw new InventoryRequestFailure(result.error, result.code ?? (response.status===403 ? "forbidden" : "uncertain"));
  return result as InventoryState & {receipt?:InventoryReceipt};
}

type KitchenResult = InventoryState & {receipt?:InventoryReceipt;checked?:boolean;recipe?:KitchenRecipe;token?:string};
export async function requestKitchenInventory(owner:string, command:
  {action:"prepare";session:string;reference:CookingReference} |
  {action:"check-batch";batch:PreparedBatch} |
  {action:"commit";command:InventoryCommand;token?:string}) {
  const response=await fetch("/api/kitchen-inventory",{method:"POST",headers:await getMealRequestHeaders(owner),body:JSON.stringify(command),cache:"no-store"});
  const result=await response.json();
  if(!response.ok)throw new InventoryRequestFailure(result.error,[401,403].includes(response.status) ? "forbidden" : result.code ?? "uncertain");
  return result as KitchenResult;
}
