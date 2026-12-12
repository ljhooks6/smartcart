"use client";

import {useEffect,useState} from "react";
import {activePlanPantryKey,confirmRecoveredPantry,createActivePantry,mergePantryEdits,readActivePantry,type ActivePantry} from "../lib/active-plan-pantry";
import type {PantryEntry} from "../lib/pantry";
import {clearStoredJson,loadStoredJson,saveStoredJson} from "../lib/smart-cart-persistence";

export function useFreeActivePantry(owner: string, enabled: boolean, batches: string[]) {
  const [state,setState]=useState<{owner:string;record:ActivePantry|null;confirmed:boolean;failed:boolean}>({owner:"",record:null,confirmed:false,failed:false});
  const storageKey=activePlanPantryKey(owner);
  useEffect(()=>{
    function refresh() {
      if (!enabled) return;
      const stored=loadStoredJson(storageKey);
      const record=readActivePantry(stored,owner,Date.now());
      if(stored&&!record)clearStoredJson(storageKey);
      setState({owner,record,confirmed:false,failed:false});
    }
    refresh();
    const watch=(event:StorageEvent)=>{if(event.key===storageKey||event.key===null)refresh();};
    if(enabled)window.addEventListener("storage",watch);
    return ()=>window.removeEventListener("storage",watch);
  },[enabled,owner,storageKey]);
  const owned=enabled&&state.owner===owner?state:null;
  const record=owned?.record && batches.includes(owned.record.batch) ? owned.record : null;
  function persist(next: ActivePantry, confirmed: boolean) {
    const failed=!saveStoredJson(storageKey,next);
    setState({owner,record:next,confirmed,failed});
  }
  return {
    recovered:record&&!owned?.confirmed?record:null,
    storageFailed:owned?.failed??false,
    start(batch:string,measuredAt:number,names:string[],entries:PantryEntry[],fresh:boolean) {
      if(!enabled) return;
      const latest=readActivePantry(loadStoredJson(storageKey),owner,Date.now());
      if(latest?.batch===batch || latest && latest.measuredAt>measuredAt) return;
      const next=createActivePantry(owner,batch,measuredAt,names,entries,Date.now());
      if(next)persist(next,fresh);
    },
    edit(previous:PantryEntry[],next:PantryEntry[]) {
      if(!record) return;
      const latest=readActivePantry(loadStoredJson(storageKey),owner,Date.now());
      if(latest?.batch===record.batch || owned?.failed)persist(mergePantryEdits(latest??record,previous,next,Date.now()),owned?.confirmed??false);
    },
    confirm(current: PantryEntry[]) {
      const latest=readActivePantry(loadStoredJson(storageKey),owner,Date.now());
      const available=latest??(owned?.failed?record:null);
      if (!record||!available||available.batch!==record.batch)return null;
      const next=confirmRecoveredPantry(available,current);
      persist(mergePantryEdits(available,available.current,next,Date.now()),true);
      return next;
    },
    clear() {
      if (enabled)clearStoredJson(storageKey);
      setState({owner,record:null,confirmed:false,failed:false});
    },
  };
}
