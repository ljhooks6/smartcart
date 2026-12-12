import { NextResponse } from "next/server";
import { z } from "zod";
import { sameOrigin } from "@/lib/beta-onboarding-domain";
import { InventoryError, prepareInventoryOperation, purchaseUnits, type InventoryCommand, type InventoryReceipt, type InventoryState } from "@/lib/inventory-transactions";
import { getRequestMembership } from "@/lib/server-membership";
import { getSupabaseAdminClient } from "@/lib/supabase-admin";

const fields = { id: z.string().uuid(), revision: z.number().int().min(0).max(2_147_483_646) };
const commandSchema = z.discriminatedUnion("kind", [
  z.object({...fields, kind:z.literal("purchase"), lines:z.array(z.object({
    source:z.string().min(1).max(400), name:z.string().trim().min(1).max(160),
    quantity:z.number().positive().max(1_000_000), unit:z.enum(purchaseUnits),
    measuredBefore:z.number().min(0).max(1_000_000).optional(),
  }).strict()).min(1).max(40)}).strict(),
  z.object({...fields, kind:z.literal("correction"), receipt:z.string().uuid()}).strict(),
]);
const reply = (body: unknown, status=200) => NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
async function verifiedOwner(request: Request) {
  const member = await getRequestMembership(request);
  if ("status" in member) return reply({error:member.error},member.status);
  if (!member.userId || member.plan !== "plus") return reply({error:"Cloud Pantry requires eligible Plus access."},403);
  return member.userId;
}

function storageError(code?: string) {
  if(code==="MC001") return reply({code:"maintenance",error:"Pantry updates are paused. Keep this confirmation to recover or retry after maintenance."},503);
  if (["PGRST202","42883"].includes(code ?? "")) return reply({code:"unavailable",error:"Purchase transfers are waiting for the inventory update. Your list and pantry are unchanged."},503);
  if (code==="42501") return reply({error:"Cloud Pantry requires eligible Plus access."},403);
  if (code==="40001" || code==="23505") return reply({code:"stale",error:"Stock changed or an item was already transferred. Refresh and review the current Pantry first."},409);
  if (["22023","23514"].includes(code ?? "")) return reply({code:"invalid",error:"The inventory update could not be applied. Check the entered amounts."},422);
  return reply({code:"uncertain",error:"Pantry could not be checked. Retry the same confirmation to recover its result."},503);
}

type CloudState = InventoryState & {receipt:InventoryReceipt | null};
type InventoryRpc = {
  rpc(name:"mealcaddie_cloud_inventory"|"mealcaddie_kitchen_inventory", args:{p_owner:string;p_operation:string|null}):PromiseLike<{data:CloudState|null;error:{code?:string}|null}>;
  rpc(name:"mealcaddie_commit_inventory", args:{p_owner:string;p_command:InventoryCommand;p_changes:ReturnType<typeof prepareInventoryOperation>["receipt"]["changes"]}):PromiseLike<{data:CloudState|null;error:{code?:string}|null}>;
};
const inventoryRpc = () => getSupabaseAdminClient() as unknown as InventoryRpc;
async function read(owner: string, id?: string) {
  const scoped={p_owner:owner,p_operation:id ?? null};
  const kitchen=await inventoryRpc().rpc("mealcaddie_kitchen_inventory",scoped);
  if(!["PGRST202","42883"].includes(kitchen.error?.code ?? ""))return kitchen;
  return inventoryRpc().rpc("mealcaddie_cloud_inventory",scoped);
}

export async function GET(request: Request) {
  const owner=await verifiedOwner(request);
  if (typeof owner !== "string") return owner;
  const result=await read(owner);
  return result.error ? storageError(result.error.code) : reply(result.data);
}

export async function POST(request: Request) {
  if (!request.headers.get("origin") || !sameOrigin(request)) return reply({error:"Invalid request origin."},403);
  const owner=await verifiedOwner(request);
  if (typeof owner !== "string") return owner;
  let raw: unknown;
  try {
    const content=await request.text();
    if(content.length>30_000) return reply({code:"invalid",error:"This purchase review is too large."},413);
    raw=JSON.parse(content);
  } catch { return reply({code:"invalid",error:"This purchase review could not be read."},400); }
  const parsed=commandSchema.safeParse(raw);
  if (!parsed.success) return reply({code:"invalid",error:"Check the purchase identity, amounts and units."},422);
  const command: InventoryCommand=parsed.data;
  const result=await read(owner,command.id);
  if (result.error) return storageError(result.error.code);
  const state=result.data;
  if (!state) return storageError();
  try {
    // DB JSONB has sorted keys. Its equality check, inside the lock, is the
    // authority for exact replays; avoid treating ordering as a different request.
    const changes=state.receipt ? [] : prepareInventoryOperation(state,command,new Date().toISOString()).receipt.changes;
    const committed=await inventoryRpc().rpc("mealcaddie_commit_inventory",{p_owner:owner,p_command:command,p_changes:changes});
    if(committed.error)return storageError(committed.error.code);
    // A17 and A18 share the revision. The upgraded read includes prepared food
    // after a purchase and returns the same durable receipt.
    const latest=state.kitchen ? await read(owner,command.id) : committed;
    return latest.error ? storageError(latest.error.code) : reply(latest.data);
  } catch(error) {
    return error instanceof InventoryError ? reply({code:error.code,error:error.message},error.code==="invalid"?422:409) : storageError();
  }
}
