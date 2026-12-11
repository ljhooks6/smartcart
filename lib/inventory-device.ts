import { emptyInventory, InventoryError, prepareInventoryOperation, trimInventoryHistory, type InventoryCommand, type InventoryState } from "./inventory-transactions.ts";
import type { PantryEntry } from "./pantry.ts";

const storeName = "accounts";
const channelName = "mealcaddie-inventory-changes-v1";
// Older clients open their exact version. Preserve the store and fence out
// the versions that do not check the maintenance state before device writes.
const databaseVersion = 3;
export type DeviceInventory = InventoryState & { recordedAt: number };
const sevenDays = 7 * 86400000;
export function deviceStockNeedsMeasurement(state: DeviceInventory) {
  return !Number.isFinite(state.recordedAt) || Date.now() - state.recordedAt > sevenDays;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("mealcaddie-inventory-v1", databaseVersion);
    let blocked = false;
    request.onupgradeneeded = event => {
      if (blocked) {
        request.transaction?.abort();
      } else if (event.oldVersion === 0) {
        request.result.createObjectStore(storeName);
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      if (blocked) db.close();
      else resolve(db);
    };
    request.onerror = () => reject(request.error?.name === "VersionError"
      ? new InventoryError("Reload the current MealCaddie version to open this device’s inventory.", "stale")
      : request.error);
    request.onblocked = () => {
      blocked = true;
      reject(new InventoryError("Close older MealCaddie tabs, then reload to open device inventory.", "stale"));
    };
  });
}

async function transact<T>(owner: string, mode: IDBTransactionMode, update: (current: DeviceInventory | undefined) => { result: T; next?: DeviceInventory }) {
  if (!owner || owner === "guest") throw new InventoryError("Sign in to use device inventory.");
  const db = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const request = store.get(owner);
      let result: T;
      let failure: unknown;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure ?? tx.error ?? new Error("The device transaction was interrupted."));
      request.onsuccess = () => {
        try {
          const current = request.result as DeviceInventory | undefined;
          if (current && (!Array.isArray(current.entries) || !Array.isArray(current.receipts) || !Number.isSafeInteger(current.revision)))
            throw new Error("Saved device inventory needs review. This transfer was not applied.");
          const outcome = update(current);
          result = outcome.result;
          if (outcome.next) store.put(outcome.next, owner);
        } catch(error) { failure = error; tx.abort(); }
      };
    });
  } finally { db.close(); }
}

export const readDeviceInventory = (owner: string) => transact(owner, "readonly", current => ({result:current ? trimInventoryHistory(current,Date.now()) : null}));

function announce(owner: string) {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(channelName);
  channel.postMessage(owner);
  channel.close();
}

export function watchDeviceInventory(owner: string, callback: () => void) {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const channel = new BroadcastChannel(channelName);
  channel.onmessage = event => { if (event.data === owner) callback(); };
  return () => channel.close();
}

export async function commitDeviceInventory(owner: string, initial: PantryEntry[], command: InventoryCommand) {
  const result = await transact(owner, "readwrite", current => {
    const now=Date.now();
    const outcome = prepareInventoryOperation(trimInventoryHistory(current ?? emptyInventory(initial),now),command,new Date(now).toISOString());
    // Using prepared portions is independent of counting raw Pantry stock.
    const recordedAt = outcome.replay || command.kind === "leftover" ? current?.recordedAt ?? now : now;
    const next = {...outcome.state, recordedAt};
    return { result:{...next, receipt:outcome.receipt}, next:outcome.replay ? undefined : next };
  });
  announce(owner);
  return result;
}

export async function saveDeviceInventory(owner: string, revision: number, entries: PantryEntry[]) {
  const result = await transact(owner, "readwrite", current => {
    if (!current || current.revision !== revision) throw new InventoryError("Pantry changed in another tab. Review the latest stock before saving.", "stale");
    const now=Date.now();
    const next = {...trimInventoryHistory(current,now), revision:revision + 1, entries, recordedAt:now};
    return {result:next,next};
  });
  announce(owner);
  return result;
}
