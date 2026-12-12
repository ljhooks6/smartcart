"use client";

import {useEffect,useRef,useState} from "react";
import {SmartCartDialog} from "./smart-cart-dialog";
import {InventoryRequestFailure,requestKitchenInventory} from "../lib/inventory-client";
import {emptyInventory,InventoryError,prepareInventoryOperation,purchaseUnits,stockLabel,type InventoryCommand,type InventoryReceipt,type InventoryState} from "../lib/inventory-transactions";
import {clearPendingInventory,readPendingRecord,rememberPendingInventory} from "../lib/inventory-pending";
import {leftoversReheatingSource,leftoversStorageSource,leftoverStorageHold,plannedUse,type ActualUse,type CookCommand,type KitchenRecipe,type LeftoverCommand,type PreparedBatch} from "../lib/kitchen-transactions";
import {parseQuantity} from "../lib/ingredient-quantity";
import type {CookingReference} from "../lib/kitchen-command-schema";

export type CookingSelection = {id:string; reference:CookingReference};
type PreparedReview = {session:string;recipe:KitchenRecipe;token:string};
type UseDraft={source:ActualUse["source"];amount:string;unit:string};
type PortionDraft = Record<keyof CookCommand["yield"],string>;
type KitchenCommand=Extract<InventoryCommand,{kind:"cook"|"leftover"}>;
type Pending = ReturnType<typeof readPendingRecord>;
type Props={
  owner:string;mode:"cloud"|"device";state:InventoryState|null;initial:InventoryState["entries"];blocked:string;stockBlocked:string;
  selection:CookingSelection|null;onClearSelection:()=>void;onPantry:()=>void;
  onCommit:(command:KitchenCommand,token?:string,recovering?:boolean)=>Promise<InventoryReceipt>;
};
const primary="min-h-11 rounded-xl bg-pine px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
const secondary="min-h-11 rounded-xl border border-pine/25 bg-white px-4 py-2 text-sm font-semibold text-pine disabled:opacity-50";
const field="mt-1 min-h-11 w-full min-w-0 rounded-lg border border-pine/30 bg-white px-3 py-2";
const localTime=()=>{const date=new Date();return new Date(date.getTime()-date.getTimezoneOffset()*60_000).toISOString().slice(0,16);};
const receiptTitle=(item:InventoryReceipt)=>item.command.kind==="cook" ? "Cooking receipt" : "Leftover receipt";

function StockSummary({receipt}:{receipt:InventoryReceipt}) {
  const command=receipt.command;
  return <div className="space-y-3">
    {command.kind==="cook" ? <p className="break-words"><strong>{command.recipe.name}</strong><br />{command.yield.prepared} prepared · {command.yield.eaten} eaten · {command.yield.stored} stored · {command.yield.discarded} discarded · {command.yield.prepared-command.yield.eaten-command.yield.stored-command.yield.discarded} unaccounted</p> : null}
    {receipt.changes.length ? <ul className="divide-y divide-pine/15 rounded-xl bg-cream px-4">
      {receipt.changes.map(change=><li key={change.before?.name??change.after?.name} className="py-2 break-words"><strong>{change.before?.name??change.after?.name}</strong><p className="text-sm">Before: {stockLabel(change.before)} · After: {stockLabel(change.after)}</p></li>)}
    </ul> : <p className="text-sm text-ink/75">This record makes no raw Pantry deduction.</p>}
    {command.kind==="cook" && command.usage.some(item=>item.source==="untracked") ? <p className="rounded-xl bg-cream p-3 text-sm">Some ingredients came from outside measured Pantry stock. This receipt records their use without deducting them.</p> : null}
    {receipt.batch ? <p className="rounded-xl bg-sage/25 p-3 text-sm"><strong>{receipt.batch.after.name}</strong><br />Prepared portions remaining: {receipt.batch.after.remaining}</p> : null}
  </div>;
}

export function SmartCartKitchenRecords({owner,mode,state,initial,blocked,stockBlocked,selection,onClearSelection,onPantry,onCommit}:Props) {
  const pendingMode=`kitchen-${mode}`;
  const [open,setOpen]=useState(false),[view,setView]=useState<"records"|"cook"|"batch">("records");
  const [loaded,setLoaded]=useState<PreparedReview|null>(null),[uses,setUses]=useState<UseDraft[]>([]);
  const [yieldDraft,setYield]=useState<PortionDraft>({prepared:"",eaten:"0",stored:"0",discarded:"0"});
  const [preparedTime,setPreparedTime]=useState(localTime),[storage,setStorage]=useState<CookCommand["storage"]>(),[prompt,setPrompt]=useState(false);
  const [batch,setBatch]=useState<PreparedBatch|null>(null),[batchAction,setBatchAction]=useState<LeftoverCommand["action"]>("eat"),[portions,setPortions]=useState("");
  const [batchChecked,setBatchChecked]=useState(false),[batchBusy,setBatchBusy]=useState(false);
  const [error,setError]=useState(""),[busy,setBusy]=useState(false),[pending,setPending]=useState<Pending|null>(null);
  const [preview,setPreview]=useState<InventoryReceipt|null>(null),[receipt,setReceipt]=useState<InventoryReceipt|null>(null);
  const locked=useRef(false), heading=useRef<HTMLHeadingElement>(null), alert=useRef<HTMLParagraphElement>(null);
  useEffect(()=>{
    const refresh=()=>{try{setPending(readPendingRecord(window.localStorage,owner,pendingMode));}catch{/* Storage is checked before submit. */}};
    refresh();window.addEventListener("storage",refresh);return()=>window.removeEventListener("storage",refresh);
  },[owner,pendingMode]);
  useEffect(()=>{
    if(!selection)return;
    let active=true;
    setOpen(true);setView("cook");setLoaded(null);setReceipt(null);setPreview(null);setError("");setBusy(true);
    void requestKitchenInventory(owner,{action:"prepare",session:selection.id,reference:selection.reference}).then(result=>{
      if(!active)return;
      if(!result.recipe||!result.token)throw new Error("The recipe could not be verified.");
      setLoaded({recipe:result.recipe,token:result.token,session:selection.id});
      setUses(result.recipe.ingredients.map(i=>{
        const planned=plannedUse(i.name,i.amount);
        return {source:planned.name.toLowerCase()==="water" && planned.quantity ? "water" : "pantry",amount:planned.quantity?.toString()??"",unit:planned.unit??"each"};
      }));
      setYield({prepared:"",eaten:"0",stored:"0",discarded:"0"});setPreparedTime(localTime());setStorage(undefined);setPrompt(false);
    }).catch(reason=>{if(active)setError(reason.message);}).finally(()=>{if(active)setBusy(false);});
    return()=>{active=false;};
  },[owner,selection]);
  const phase=receipt ? "receipt" : pending ? "pending" : preview ? "review" : view;
  useEffect(()=>{if(open)heading.current?.focus();},[open,phase]);
  useEffect(()=>{if(error)alert.current?.focus();},[error]);

  const inventory=state ?? emptyInventory(initial);
  const batches=(inventory.kitchen?.batches ?? []).filter(item=>item.remaining>0);
  const remaining=batches.reduce((sum,item)=>sum+item.remaining,0);
  const cookBlocked=blocked||stockBlocked;
  const history=inventory.receipts.filter(item=>item.command.kind==="cook"||item.command.kind==="leftover");
  function openRecords() {setOpen(true);setView("records");setReceipt(null);setPreview(null);setError("");}
  function close() {setOpen(false);onClearSelection();}
  function edit(index:number,patch:Partial<UseDraft>) {setUses(old=>old.map((row,i)=>i===index ? {...row,...patch} : row));}
  function showPreview() {
    setError("");
    try {
      const reason=view==="cook" ? cookBlocked : blocked;
      if(reason)throw new Error(reason);
      const common={id:crypto.randomUUID(),revision:inventory.revision};
      let command:KitchenCommand;
      if(view==="batch" && batch) {
        if(batchAction==="eat"&&!batchChecked)throw new Error("Review storage and current kitchen preferences first.");
        if(!portions.trim())throw new Error("Enter how many portions to record.");
        command={...common,kind:"leftover",batch:batch.id,action:batchAction,portions:Number(portions)};
      } else {
        if(!loaded || !yieldDraft.prepared.trim())throw new Error("Confirm how many portions you actually prepared.");
        const usage=uses.map((row,index):ActualUse=>{
          if(row.source==="unused")return {index,source:row.source};
          const amount=parseQuantity(row.amount);
          if(!amount||amount.unit)throw new Error("Enter the actual amount separately from its unit.");
          return {index,source:row.source,quantity:amount.value,unit:row.unit};
        });
        const yieldData={prepared:Number(yieldDraft.prepared),eaten:Number(yieldDraft.eaten),stored:Number(yieldDraft.stored),discarded:Number(yieldDraft.discarded)};
        const date=new Date(preparedTime);
        if(!Number.isFinite(date.valueOf()))throw new Error("Enter when the batch was prepared.");
        command={...common,kind:"cook",session:loaded.session,recipe:loaded.recipe,usage,yield:yieldData,preparedAt:date.toISOString(),
          ...(yieldData.stored>0&&storage ? {storage} : {}),promptlyStored:yieldData.stored>0&&prompt};
      }
      setPreview(prepareInventoryOperation(inventory,command,new Date().toISOString()).receipt);
    } catch(reason) {setError(reason instanceof Error?reason.message:"Review the current measurements.");}
  }
  function settle(id:string) {try{clearPendingInventory(window.localStorage,owner,pendingMode,id);setPending(readPendingRecord(window.localStorage,owner,pendingMode));}catch{setPending(null);}}
  async function submit(command:KitchenCommand,token?:string,recovering=false) {
    if(locked.current)return;
    if(!recovering) {
      const reason=command.kind==="cook" ? cookBlocked : blocked;
      if(reason||inventory.revision!==command.revision){setError(reason||"Inventory changed. Go back and review the latest amounts.");return;}
      try{rememberPendingInventory(window.localStorage,owner,pendingMode,command,token);}catch{setError("A recovery record could not be saved on this device. Nothing changed.");return;}
    }
    locked.current=true;setBusy(true);setError("");
    try {const committed=await onCommit(command,token,recovering);settle(command.id);setReceipt(committed);setPreview(null);if(command.kind==="cook")setLoaded(null);}
    catch(reason){
      if(reason instanceof InventoryError || reason instanceof InventoryRequestFailure && ["stale","invalid","conflict"].includes(reason.code??""))settle(command.id);
      else {try{setPending(readPendingRecord(window.localStorage,owner,pendingMode));}catch{/* Leave the original reference alone. */}}
      setError(reason instanceof Error?reason.message:"Recover this record before trying another one.");
    } finally {locked.current=false;setBusy(false);}
  }
  function viewBatch(item:PreparedBatch) {
    setBatch(item);setView("batch");setBatchAction("eat");setBatchChecked(false);setPortions("");setError("");
  }
  async function checkBatch(item:PreparedBatch) {
    setBatchBusy(true);setError("");
    try{await requestKitchenInventory(owner,{action:"check-batch",batch:item});setBatchChecked(true);}
    catch(reason){setError(reason instanceof Error?reason.message:"Could not review this batch.");}
    finally{setBatchBusy(false);}
  }

  return <>
    <section className="my-4 rounded-2xl border border-pine/15 bg-white p-4" aria-label="Leftovers and cooking records">
      <h2 className="font-display text-xl text-pine">Leftovers and cooking records</h2>
      <p className="my-2 text-sm leading-6">{batches.length ? `${remaining} recorded ${remaining===1?"portion":"portions"} across ${batches.length} prepared ${batches.length===1?"batch":"batches"}. Review storage before serving.` : "Stored portions appear here after you confirm a cooking record."}</p>
      {mode==="device" ? <p className="my-2 text-sm text-ink/70">Your cooking records stay on this device.</p> : null}
      <button type="button" className={secondary} onClick={openRecords}>{pending ? "Recover cooking record" : loaded && !receipt ? "Open cooking records or resume review" : "Open cooking records"}</button>
      {loaded&&!receipt&&!pending&&!open ? <button type="button" className={`ml-2 ${secondary}`} onClick={()=>{setView("cook");setOpen(true);}}>Resume cooking review</button> : null}
    </section>
    <SmartCartDialog open={open} title="Cooking records" description="Confirm what actually happened before changing Pantry or leftover portions." busy={busy} onClose={close}>
      <h3 tabIndex={-1} ref={heading} className="mb-3 font-display text-xl text-pine">{phase==="receipt" ? receiptTitle(receipt!) : phase==="pending" ? "Recover your confirmation" : phase==="review" ? "Check these changes" : phase==="cook" ? "Record your cooked batch" : phase==="batch" ? batch?.name : "Prepared food and recent receipts"}</h3>
      {error ? <p role="alert" ref={alert} tabIndex={-1} className="my-3 rounded-lg bg-cream p-3 text-sm text-berry">{error}</p> : null}
      {receipt ? <>
        <p role="status" className="mb-3">Your record is saved.</p><StockSummary receipt={receipt} />
        <p className="mt-3 text-sm text-ink/75">If something was entered incorrectly, measure current Pantry stock or correct the remaining batch. Raw stock is never restored by undoing a cooking record.</p>
        <button type="button" className={`mt-3 ${primary}`} onClick={openRecords}>Back to cooking records</button>
      </> : pending ? <>
        <p className="mb-3">Check the original confirmation. Retrying uses the same operation and cannot record it twice.</p>
        <button type="button" className={primary} disabled={busy} onClick={()=>void submit(pending.operation as KitchenCommand,pending.authorization,true)}>Recover this record</button>
      </> : preview ? <>
        <StockSummary receipt={preview}/>
        <div className="mt-4 flex flex-wrap gap-2"><button type="button" className={primary} disabled={busy} onClick={()=>void submit(preview.command as KitchenCommand,loaded?.token)}>{busy?"Recording…":preview.command.kind==="leftover"?"Confirm leftover record":"Confirm cooking record"}</button>
          <button type="button" className={secondary} disabled={busy} onClick={()=>{setError("");setPreview(null);}}>Back</button></div>
      </> : phase==="cook" ? loaded ? <div className="space-y-4">
        <p><strong>{loaded.recipe.name}</strong> · recipe serves {loaded.recipe.servings}</p>
        <p className="text-sm text-ink/75">The recipe’s planned servings stay fixed. Enter the portions you actually prepared below. Use a new plan to recalculate ingredients for different intended servings.</p>
        {!loaded.recipe.verified?<p className="rounded-lg bg-cream p-3 text-sm">Saved recipe without a verified source. Check its ingredients and report only what you used.</p>:null}
        {cookBlocked ? <p className="text-sm text-berry">{cookBlocked} <button type="button" className="min-h-11 font-semibold underline" onClick={()=>{close();onPantry();}}>Open Pantry</button></p>:null}
        <div className="space-y-2">{loaded.recipe.ingredients.map((item,index)=>{
          const row=uses[index];if(!row)return null;
          return <fieldset key={index} className="min-w-0 rounded-xl border border-pine/20 p-3"><legend className="max-w-full break-words px-1 font-semibold">{plannedUse(item.name,item.amount).name}</legend>
            <p className="text-sm text-ink/75">Planned: {item.amount||"see recipe"}.</p>
            <label className="block text-sm">Source<select className={field} value={row.source} onChange={event=>edit(index,{source:event.target.value as UseDraft["source"]})}>
              <option value="pantry">Deduct from measured Pantry</option>{!loaded.recipe.pantryOnly?<option value="untracked">Used from an untracked source</option>:null}
              {plannedUse(item.name,item.amount).name.toLowerCase()==="water" ? <option value="water">Listed tap water</option>:null}<option value="unused">Didn’t use this ingredient</option>
            </select></label>
            {row.source==="pantry"||row.source==="untracked"?<div className="grid gap-2 sm:grid-cols-2">
              <label className="block text-sm">Actual amount<input className={field} inputMode="decimal" value={row.amount} onChange={event=>edit(index,{amount:event.target.value})}/></label>
              <label className="block text-sm">Unit<select className={field} value={row.unit} onChange={event=>edit(index,{unit:event.target.value})}>{[...new Set([row.unit,...purchaseUnits])].map(unit=><option key={unit}>{unit}</option>)}</select></label>
            </div>:null}</fieldset>;
        })}</div>
        <fieldset className="grid gap-2 rounded-xl border border-pine/20 p-3 sm:grid-cols-2"><legend className="px-1 font-semibold">Portions</legend>
          {([["prepared","Actual portions prepared"],["eaten","Portions eaten"],["stored","Portions stored for later"],["discarded","Portions discarded"]] as const).map(([key,label])=><label key={key} className="text-sm">{label}<input className={field} type="number" min={key==="prepared"?1:0} max={100} step={1} value={yieldDraft[key]} onChange={event=>setYield(old=>({...old,[key]:event.target.value}))}/></label>)}
          <p className="text-sm text-ink/70 sm:col-span-2">Unaccounted portions stay unaccounted. Only confirmed stored portions become leftovers.</p>
        </fieldset>
        <label className="block text-sm">Prepared date and time<input type="datetime-local" className={field} value={preparedTime} onChange={event=>setPreparedTime(event.target.value)}/></label>
        {Number(yieldDraft.stored)>0?<fieldset className="rounded-xl border border-pine/20 p-3">
          <legend className="px-1 font-semibold">Storage for leftovers</legend>
          <label className="block text-sm">Storage method<select className={field} value={storage??""} onChange={event=>{setStorage((event.target.value||undefined) as CookCommand["storage"]);setPrompt(false);}}><option value="">Choose storage</option><option value="refrigerated">Refrigerated</option><option value="frozen">Frozen</option><option value="unknown">Unknown storage</option></select></label>
          {storage&&storage!=="unknown"?<label className="mt-3 flex items-start gap-2 text-sm"><input className="mt-1 h-5 w-5 shrink-0 accent-pine" type="checkbox" checked={prompt} onChange={event=>setPrompt(event.target.checked)}/>I chilled this promptly in shallow containers and kept it at the stated cold-storage temperature.</label>:null}
          <p className="mt-2 text-sm text-ink/75">Refrigerate at 40°F (4°C) or colder, or freeze at 0°F (-18°C) or colder. Chill within two hours, or within one hour above 90°F (32°C). <a href={leftoversStorageSource} className="underline">USDA storage guidance</a></p>
        </fieldset>:null}
        <button type="button" className={primary} disabled={Boolean(cookBlocked)} onClick={showPreview}>Review Pantry and portions</button>
      </div> : <p role="status">{busy ? "Checking the saved recipe…" : "Reopen the saved recipe to resume."}</p> : phase==="batch" && batch ? <div className="space-y-3">
        <p>{batch.remaining} of {batch.initialStored} stored portions remain. Prepared {new Date(batch.preparedAt).toLocaleString()}.</p>
        <p className="text-sm">Recorded storage: {batch.storage}. Storage and ingredient checks cannot verify whether an individual batch is safe.</p>
        <p className="text-sm">When reheating is appropriate, use a food thermometer and heat leftovers to 165°F (74°C). <a className="underline" href={leftoversReheatingSource}>USDA reheating guidance</a></p>
        {leftoverStorageHold(batch) ? <p className="rounded-lg bg-cream p-3 text-sm">{leftoverStorageHold(batch)}</p> : null}
        {blocked ? <p className="text-sm text-berry">{blocked}</p> : null}
        <label className="block text-sm">What happened?<select className={field} value={batchAction} onChange={event=>setBatchAction(event.target.value as LeftoverCommand["action"])}><option value="eat">Record portions eaten</option><option value="discard">Record portions discarded</option><option value="correct">Correct remaining portions downward</option></select></label>
        {batchAction==="eat" ? <button className={secondary} type="button" disabled={batchBusy||!!leftoverStorageHold(batch)} onClick={()=>void checkBatch(batch)}>{batchChecked?"Storage and preferences checked":"Review storage and preferences"}</button> : null}
        <label className="block text-sm">Number of portions<input className={field} type="number" min="1" max={batch.remaining} step="1" value={portions} onChange={event=>setPortions(event.target.value)} /></label>
        <div className="flex flex-wrap gap-2"><button type="button" className={primary} disabled={Boolean(blocked)||batchAction==="eat"&&!batchChecked} onClick={showPreview}>Review leftover change</button><button type="button" className={secondary} onClick={openRecords}>Back</button></div>
      </div> : <div className="space-y-3">
        {batches.length ? <ul className="divide-y divide-pine/15">{batches.map(item=><li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span><strong>{item.name}</strong><br />{item.remaining} portions · {new Date(item.preparedAt).toLocaleDateString()} · {item.storage}</span><button type="button" className={secondary} onClick={()=>viewBatch(item)}>Select batch</button></li>)}</ul> : <p>No stored portions are recorded.</p>}
        {history.length ? <ul className="divide-y divide-pine/15">{history.slice(0,20).map(item=><li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span>{receiptTitle(item)} · {new Date(item.at).toLocaleDateString()}</span><button type="button" className={secondary} onClick={()=>setReceipt(item)}>View receipt</button></li>)}</ul> : null}
        {loaded ? <button type="button" className={secondary} onClick={()=>setView("cook")}>Resume cooking review</button> : null}
      </div>}
    </SmartCartDialog>
  </>;
}
