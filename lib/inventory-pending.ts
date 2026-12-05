import type { InventoryCommand } from "./inventory-transactions";

type DeviceStorage = Pick<Storage,"length"|"key"|"getItem"|"setItem"|"removeItem">;
type Pending = { operation: InventoryCommand; createdAt: number };
const prefix = (owner:string, mode:string) => `mealcaddie-inventory-pending-v2:${mode}:${owner}:`;

export function readPendingInventory(storage:DeviceStorage, owner:string, mode:string) {
  const base=prefix(owner,mode);
  const pending:Pending[]=[];
  for (let i=0;i<storage.length;i++) {
    const key=storage.key(i);
    if(!key?.startsWith(base))continue;
    try {
      const record=JSON.parse(storage.getItem(key) ?? "null") as Pending|null;
      if(record?.operation?.id && key===base+record.operation.id && Number.isFinite(record.createdAt)
        && (record.operation.kind==="purchase" || record.operation.kind==="correction")) pending.push(record);
    } catch { /* Corrupt entries cannot become inventory commands. */ }
  }
  return pending.sort((a,b)=>a.createdAt-b.createdAt)[0]?.operation ?? null;
}

export function rememberPendingInventory(storage:DeviceStorage,owner:string,mode:string,operation:InventoryCommand) {
  // Each operation has its own storage key. Resolving one tab's confirmation
  // cannot overwrite or clear a second tab's recovery reference.
  storage.setItem(prefix(owner,mode)+operation.id,JSON.stringify({operation,createdAt:Date.now()}));
}

export function clearPendingInventory(storage:DeviceStorage,owner:string,mode:string,id:string) {
  storage.removeItem(prefix(owner,mode)+id);
}
