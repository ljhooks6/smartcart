"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { deviceStockNeedsMeasurement, readDeviceInventory, watchDeviceInventory, type DeviceInventory } from "../lib/inventory-device";

type Session = {owner:string; data:DeviceInventory|null; confirmed:number|null; failed:boolean};

export function useDeviceInventory(owner: string, enabled: boolean) {
  const [session, setSession] = useState<Session|null>(null);
  const scope=`${enabled}:${owner}`;
  const active=useRef(scope);
  active.current=scope;
  const refresh = useCallback(async()=>{
    if (!enabled) return;
    try {
      const data=await readDeviceInventory(owner);
      if(active.current!==scope)return;
      setSession(previous=>({owner,data,failed:false,confirmed:previous?.owner===owner && previous.data?.revision===data?.revision ? previous.confirmed : null}));
    } catch { if(active.current===scope)setSession({owner,data:null,confirmed:null,failed:true}); }
  },[enabled,owner,scope]);
  useEffect(()=>{
    if (!enabled) {setSession(null);return;}
    void refresh();
    return watchDeviceInventory(owner,()=>void refresh());
  },[owner,enabled,refresh]);
  const current=enabled && session?.owner===owner ? session : null;
  const measuredExpired=Boolean(current?.data && deviceStockNeedsMeasurement(current.data));
  return {
    ready: current!==null,
    error: current?.failed ? "Device inventory could not be opened. Your current draft is still available." : "",
    state: current?.data ?? null,
    measuredExpired,
    needsConfirmation: Boolean(current?.data && (measuredExpired || current.confirmed!==current.data.revision)),
    refresh,
    adopt(data:DeviceInventory, confirmed=true) { setSession({owner,data,failed:false,confirmed:confirmed ? data.revision : null}); },
    confirm() { if (current?.data && !measuredExpired) setSession({...current,confirmed:current.data.revision}); },
  };
}
