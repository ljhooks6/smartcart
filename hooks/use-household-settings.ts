"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {accountRequest} from "../lib/account-client";
import {inspectHousehold,type HouseholdSnapshot} from "../lib/household-continuity";

export function useHouseholdSettings(owner?:string) {
  const ownerRef=useRef(owner);ownerRef.current=owner;
  const epoch=useRef(0);
  const [state,setState]=useState<{owner?:string;snapshot:HouseholdSnapshot|null;error:string}>({owner,snapshot:null,error:""});
  const refresh=useCallback(async()=>{
    const expected=owner,version=++epoch.current;
    if(!expected){const snapshot=inspectHousehold();setState({owner:expected,snapshot,error:""});return snapshot;}
    try {
      const result=await accountRequest("/api/account/onboarding",undefined,"GET",expected);
      if(ownerRef.current!==expected||epoch.current!==version||result.owner!==expected)return null;
      const snapshot:HouseholdSnapshot={preferences:result.preferences,revision:result.revision,malformed:result.malformed,present:result.present};
      if(typeof snapshot.revision!=="string")throw Error("Settings could not be checked.");
      setState(current=>current.owner===expected&&current.snapshot?.revision===snapshot.revision&&!current.error?current:{owner:expected,snapshot,error:""});
      return snapshot;
    } catch {
      if(ownerRef.current===expected&&epoch.current===version)setState(current=>({owner:expected,snapshot:current.owner===expected?current.snapshot:null,error:"Current kitchen preferences could not be checked. Last checked restrictions and your draft are preserved. Retry before generating."}));
      return null;
    }
  },[owner]);
  useEffect(()=>{
    const requests=epoch;
    void refresh();
    const visible=()=>{if(!document.hidden)void refresh();};
    const storage=(event:StorageEvent)=>{if(event.key===`mealcaddie-household-changed:${owner}`)void refresh();};
    window.addEventListener("focus",visible);document.addEventListener("visibilitychange",visible);window.addEventListener("storage",storage);window.addEventListener("mealcaddie-household-updated",visible);
    return()=>{requests.current++;window.removeEventListener("focus",visible);document.removeEventListener("visibilitychange",visible);window.removeEventListener("storage",storage);window.removeEventListener("mealcaddie-household-updated",visible);};
  },[owner,refresh]);
  return {snapshot:state.owner===owner?state.snapshot:null,error:state.owner===owner?state.error:"",refresh};
}
