import { getMealRequestHeaders } from "./meal-request-headers";
import type { InventoryCommand, InventoryReceipt, InventoryState } from "./inventory-transactions";

export class InventoryRequestFailure extends Error {
  constructor(message: string, public readonly code?: string) { super(message); }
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
