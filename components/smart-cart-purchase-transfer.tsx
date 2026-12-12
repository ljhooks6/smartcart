"use client";

import { useEffect, useRef, useState } from "react";
import { SmartCartDialog } from "./smart-cart-dialog";
import { InventoryError, parsePurchasedAmount, purchaseChanges, purchaseForms, purchaseUnits, stockLabel, type InventoryCommand, type InventoryReceipt, type PurchaseLine, type PurchaseUnit, type StockChange } from "../lib/inventory-transactions";
import { InventoryRequestFailure } from "../lib/inventory-client";
import { readIngredientIdentity } from "../lib/ingredient-identity";
import type { PantryEntry } from "../lib/pantry";
import { formatQuantity } from "../lib/ingredient-quantity";
import { clearPendingInventory, readPendingInventory, rememberPendingInventory } from "../lib/inventory-pending";

export type PurchaseCandidate = { source: string; name: string; shortage?: string; fingerprint: string };
type PurchaseDraft = PurchaseCandidate & { chosen: boolean; form: string; amount: string; unit: PurchaseUnit; existing: string };
type Props = {
  owner: string;
  mode: "device" | "cloud";
  revision: number;
  entries: PantryEntry[];
  receipts: InventoryReceipt[];
  candidates: PurchaseCandidate[];
  blocked: string;
  onCommit: (command: InventoryCommand, recovering: boolean) => Promise<InventoryReceipt>;
  onPantry: () => void;
  onRefresh: () => Promise<void>;
};
const primary = "min-h-11 rounded-xl bg-pine px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
const secondary = "min-h-11 rounded-xl border border-pine/25 bg-white px-4 py-2 text-sm font-semibold text-pine disabled:opacity-50";
const input = "mt-1 min-h-11 w-full min-w-0 rounded-lg border border-pine/25 bg-white px-3 py-2";
const actionTitle = (receipt: InventoryReceipt) => receipt.command.kind === "purchase" ? "Purchase transfer" : "Purchase correction";
const targetName = (line: PurchaseDraft) => line.form || line.name;
const label = (unit: PurchaseUnit) => unit === "cup" ? "cup (US)" : unit;

function StockChanges({changes}: {changes:StockChange[]}) {
  return <ul className="divide-y divide-pine/15 rounded-xl bg-cream px-4">
    {changes.map(({before,after})=><li className="space-y-1 py-3" key={before?.name ?? after?.name}>
      <strong className="block break-words">{after?.name ?? before?.name}</strong>
      <span className="block text-sm">Before: {stockLabel(before)} · After: {stockLabel(after)}</span>
    </li>)}
  </ul>;
}

export function SmartCartPurchaseTransfer({owner,mode,revision,entries,receipts,candidates,blocked,onCommit,onPantry,onRefresh}:Props) {
  const [open,setOpen] = useState(false);
  const [draft,setDraft] = useState<PurchaseDraft[]>([]);
  const [command,setCommand] = useState<InventoryCommand|null>(null);
  const [pending,setPending] = useState<InventoryCommand|null>(null);
  const [preview,setPreview] = useState<StockChange[]>([]);
  const [receipt,setReceipt] = useState<InventoryReceipt|null>(null);
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const claim = useRef(false);
  const stageHeading = useRef<HTMLHeadingElement>(null);
  const errorFocus = useRef<HTMLParagraphElement>(null);
  const stage = receipt ? "receipt" : pending ? "pending" : command ? "review" : "edit";

  useEffect(()=>{
    function recover(){ try{setPending(readPendingInventory(window.localStorage,owner,mode));}catch{/* Storage availability is checked before commit. */} }
    recover();
    window.addEventListener("storage",recover);
    return ()=>window.removeEventListener("storage",recover);
  },[owner,mode]);
  useEffect(()=>{ if(open) stageHeading.current?.focus(); },[open,stage]);
  useEffect(()=>{ if(error) errorFocus.current?.focus(); },[error]);

  function edit(source: string, patch:Partial<PurchaseDraft>) {
    setDraft(rows=>rows.map(row=>row.source===source ? {...row,...patch} : row));
  }
  function begin() {
    setReceipt(null);setCommand(null);setError("");
    try{setPending(readPendingInventory(window.localStorage,owner,mode));}catch{/* Checked at confirmation. */}
    setDraft(candidates.slice(0,40).map(candidate=>({...candidate,chosen:false,form:"",amount:"",unit:"each",existing:""})));
    setOpen(true);
  }
  function showReceipt(item: InventoryReceipt) {
    setReceipt(item);setCommand(null);setError("");setOpen(true);
  }
  function review() {
    setError("");
    try {
      if (blocked) throw new Error(blocked);
      const lines=draft.filter(row=>row.chosen).map((row):PurchaseLine=>{
        const name=targetName(row);
        const quantity=parsePurchasedAmount(row.amount,row.unit);
        const measuredBefore=row.existing.trim() ? parsePurchasedAmount(row.existing,row.unit,true) : undefined;
        if ((purchaseForms(row.name).length && !row.form) || quantity===undefined || (row.existing.trim() && measuredBefore===undefined))
          throw new Error(`Check the food form and bought amount for ${row.name}.`);
        return {source:row.source,name,quantity,unit:row.unit,...(measuredBefore===undefined ? {} : {measuredBefore})};
      });
      setPreview(purchaseChanges(entries,lines));
      setCommand({kind:"purchase",id:crypto.randomUUID(),revision,lines});
    } catch(reason) { setError(reason instanceof Error ? reason.message : "Check the selected purchases."); }
  }
  function reviewCorrection(item:InventoryReceipt) {
    if (blocked || item.revision!==revision || item.command.kind!=="purchase") return;
    setPreview(item.changes.map(({before,after})=>({before:after,after:before})));
    setReceipt(null);
    setCommand({kind:"correction",id:crypto.randomUUID(),revision,receipt:item.id});
    setError("");
  }
  async function commit(operation: InventoryCommand, retry=false) {
    if (claim.current) return;
    if (!retry) {
      if (blocked || operation.revision!==revision || (operation.kind==="purchase" && operation.lines.some(line=>
        !candidates.some(candidate=>candidate.source===line.source && candidate.fingerprint===draft.find(row=>row.source===line.source)?.fingerprint)
      ))) { setError("Shopping or Pantry changed. Go back and review the current amounts before confirming."); return; }
      try { rememberPendingInventory(window.localStorage,owner,mode,operation); }
      catch { setError("This device couldn’t keep a recovery reference. No stock was changed.");return; }
    }
    claim.current=true;setBusy(true);setError("");
    try {
      const result=await onCommit(operation,retry);
      settlePending(operation.id);
      setReceipt(result);setCommand(null);
    } catch(reason) {
      const known=reason instanceof InventoryError || reason instanceof InventoryRequestFailure && ["stale","conflict","invalid","unavailable"].includes(reason.code ?? "");
      if(known) settlePending(operation.id);
      else setPending(operation);
      setError(reason instanceof Error ? reason.message : "The result is unknown. Recover this confirmation before starting another.");
    } finally { claim.current=false;setBusy(false); }
  }

  function settlePending(id:string) {
    try {
      clearPendingInventory(window.localStorage,owner,mode,id);
      setPending(readPendingInventory(window.localStorage,owner,mode));
    } catch { setPending(null); }
  }

  return <section aria-labelledby="purchases-title" className="rounded-2xl border border-pine/15 bg-white p-4 sm:p-5">
    <h2 id="purchases-title" className="font-display text-xl text-pine">Add purchases to Pantry</h2>
    <p className="mt-1 text-sm leading-6">Check off groceries as you shop. Review the food you actually bought and enter the amount before adding it to Pantry.</p>
    {mode==="device" ? <p className="text-sm leading-6 text-ink/70">Purchases and receipts stay on this device.</p> : null}
    {blocked ? <p className="mt-2 text-sm text-berry">{blocked} <button type="button" onClick={onPantry} className="min-h-11 font-semibold underline">Open Pantry</button></p> : null}
    <button type="button" className={`mt-3 ${primary}`} onClick={begin} disabled={!pending && (!candidates.length || Boolean(blocked))}>{pending ? "Recover purchase transfer" : "Review collected food"}</button>
    {receipts.length ? <details className="mt-4"><summary className="min-h-11 cursor-pointer py-2 font-semibold text-pine">Recent Pantry receipts</summary>
      <ul className="divide-y divide-pine/10">{receipts.slice(0,20).map(item=><li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"><span>{actionTitle(item)} · {new Date(item.at).toLocaleDateString()} · {item.changes.length} {item.changes.length===1?"item":"items"}</span><button type="button" className={secondary} aria-label={`Open ${actionTitle(item).toLowerCase()} ${item.revision}`} onClick={()=>showReceipt(item)}>View receipt</button></li>)}</ul>
    </details> : null}
    <SmartCartDialog open={open} busy={busy} title="Review pantry purchase" onClose={()=>setOpen(false)} description="Only confirmed items change your stock. Your other checkmarks stay as they are.">
      <h3 tabIndex={-1} ref={stageHeading} className="mb-3 font-display text-xl text-pine">{stage==="receipt" ? actionTitle(receipt!) : stage==="pending" ? "Recover your confirmation" : stage==="review" ? "Check the stock changes" : "What did you buy?"}</h3>
      {error ? <p ref={errorFocus} tabIndex={-1} role="alert" className="mb-3 rounded-xl bg-cream p-3 text-sm text-berry">{error}</p> : null}
      {receipt ? <>
        <p className="mb-3" role="status">{receipt.command.kind==="purchase" ? "Purchase saved to Pantry." : "Correction applied. Both receipts are kept."}</p>
        {receipt.command.kind==="purchase" ? <ul className="mb-3 list-inside list-disc text-sm">{receipt.command.lines.map(line=><li key={line.source}>{formatQuantity({value:line.quantity,unit:line.unit})} {line.name}</li>)}</ul> : null}
        <StockChanges changes={receipt.changes} />
        <div className="mt-4 flex flex-wrap gap-2"><button type="button" className={primary} onClick={()=>setOpen(false)}>Done</button>
          {receipt.command.kind==="purchase" && receipt.revision===revision && !blocked ? <button type="button" className={secondary} onClick={()=>reviewCorrection(receipt)}>Review correction</button> : null}</div>
        {receipt.command.kind==="purchase" && receipt.revision!==revision ? <p className="mt-3 text-sm">Stock changed after this purchase. Measure current stock and edit it in Pantry if a correction is needed.</p> : null}
      </> : pending ? <>
        <p className="mb-4">Check the same confirmation for its result. It can only change stock once.</p>
        <button type="button" className={primary} disabled={busy} onClick={()=>void commit(pending,true)}>{busy?"Checking…":"Recover this transfer"}</button>
      </> : command ? <>
        {command.kind==="correction" ? <p className="mb-3">Use this when a purchase was entered by mistake. The original receipt stays in your history.</p> : null}
        <StockChanges changes={preview} />
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className={primary} disabled={busy} onClick={()=>void commit(command)}>{busy ? "Saving…" : command.kind==="purchase" ? "Confirm and add to Pantry" : "Confirm correction"}</button>
          <button type="button" className={secondary} disabled={busy} onClick={()=>{setCommand(null);setError("");}}>Back</button>
        </div>
        {error ? <button type="button" className="mt-2 min-h-11 text-sm font-semibold text-pine underline" onClick={()=>{setCommand(null);setError("");void onRefresh().catch(()=>setError("Could not refresh Pantry."));}}>Refresh Pantry and keep this review</button> : null}
      </> : <div className="space-y-3">
        {draft.map(row=>{
          const forms=purchaseForms(row.name);
          const identity=readIngredientIdentity(targetName(row))?.key;
          const before=entries.find(item=>readIngredientIdentity(item.name)?.key===identity);
          return <fieldset key={row.source} className="min-w-0 rounded-xl border border-pine/20 p-3">
            <legend className="max-w-full break-words px-1 font-semibold">{row.name}</legend>
            {row.shortage ? <p className="text-sm text-ink/65">Shopping list needs {row.shortage}.</p> : null}
            <label className="flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" className="h-5 w-5 accent-pine" checked={row.chosen} onChange={event=>edit(row.source,{chosen:event.target.checked})} /> Include {row.name} in this transfer</label>
            {row.chosen ? <div className="space-y-2">
              {forms.length ? <label className="block text-sm">Preparation form<select className={input} value={row.form} onChange={event=>edit(row.source,{form:event.target.value,existing:""})}><option value="">Choose a form</option>{forms.map(form=><option key={form}>{form}</option>)}</select></label> : null}
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="min-w-0 text-sm">Amount bought<input inputMode="decimal" maxLength={25} className={input} value={row.amount} onChange={event=>edit(row.source,{amount:event.target.value})} placeholder="e.g. 500 or 1/2" /></label>
                <label className="min-w-0 text-sm">Unit<select className={input} value={row.unit} onChange={event=>edit(row.source,{unit:event.target.value as PurchaseUnit,existing:""})}>{purchaseUnits.map(unit=><option value={unit} key={unit}>{label(unit)}</option>)}</select></label>
              </div>
              <p className="text-sm text-ink/70">Current Pantry: {stockLabel(before ?? null)}.</p>
              {before && before.quantity===undefined ? <label className="block text-sm">Measured amount already at home ({label(row.unit)})<input inputMode="decimal" maxLength={25} className={input} value={row.existing} onChange={event=>edit(row.source,{existing:event.target.value})} /><small className="block">Measure what was already there. Enter zero only if you checked that none remains.</small></label> : null}
            </div> : null}
          </fieldset>;
        })}
        <button type="button" onClick={review} className={primary} disabled={!draft.some(row=>row.chosen)}>Review Pantry changes</button>
      </div>}
    </SmartCartDialog>
  </section>;
}
