"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { accountRequest } from "@/lib/account-client";
import { authDestination, requestedDestination } from "@/lib/auth-destination";
import { cookingEquipment, emptyHousehold, householdPreferences, type HouseholdPreferences } from "@/lib/account-experience";
import { usePersonalization } from "./account-personalization";
import { MealCaddieLogo } from "./mealcaddie-logo";
import {inspectHousehold} from "@/lib/household-continuity";
const control = "mt-2 min-h-12 w-full rounded-xl border border-pine bg-white px-3 py-2 text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine";
const action = "min-h-12 rounded-xl bg-pine px-5 py-3 font-semibold text-white disabled:opacity-50";
export function HouseholdOnboarding({ enabled }: { enabled: boolean }) {
  const { profile, loading, refresh } = usePersonalization(); const router = useRouter();
  const owner = profile?.userId;
  const [draft, setDraft] = useState<HouseholdPreferences>(emptyHousehold), [loadedOwner, setLoadedOwner] = useState("");
  const [name, setName] = useState(""), [username, setUsername] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const editing=useRef(false),baseRevision=useRef(""),originalRestrictions=useRef(""),loadedFor=useRef("");
  const [reviewed,setReviewed]=useState(false),[repair,setRepair]=useState<string|null>(null);
  function changeDraft(update:(current:HouseholdPreferences)=>HouseholdPreferences){setReviewed(false);setDraft(update);}
  const destination = useRef("/planner"), heading = useRef<HTMLHeadingElement>(null), alert = useRef<HTMLParagraphElement>(null);
  useEffect(() => { const next = requestedDestination(window.location.search); destination.current = next === "/" || next === "/account/onboarding" ? "/planner" : next;editing.current=new URLSearchParams(window.location.search).get("edit")==="1"; }, []);
  useEffect(() => {
    // Auth refresh temporarily clears the profile. Preserve a same-owner edit
    // and its original revision so a newer reviewed save produces a conflict.
    if (loading && !owner) return;
    if (owner && loadedFor.current === owner) return;
    loadedFor.current = "";
    let alive = true; setLoadedOwner(""); setName(""); setUsername(""); setDraft(emptyHousehold()); setError("");
    setReviewed(false); setRepair(null); baseRevision.current=""; originalRestrictions.current="";
    if (!enabled || !owner) return;
    void Promise.all([accountRequest("/api/account/onboarding", undefined, "GET", owner), supabase.auth.getUser()]).then(([result, identity]) => {
      if (!alive || result.owner !== owner || identity.data.user?.id !== owner) return;
      const saved = householdPreferences.parse(result.preferences);
      if (saved.complete && !editing.current) { router.replace(authDestination(destination.current)); return; }
      baseRevision.current=result.revision??inspectHousehold({mealcaddie_household_v1:saved}).revision;
      originalRestrictions.current=saved.restrictions;
      setRepair(result.malformed?JSON.stringify(result.originalSettings,null,2):null);
      let resumed = {...saved,step:editing.current?0:saved.step};
      try { const cached=JSON.parse(sessionStorage.getItem(`mealcaddie-household-draft:${owner}`) ?? "null");const candidate = householdPreferences.safeParse(cached?.preferences); if (cached?.revision===baseRevision.current&&candidate.success) resumed = candidate.data; } catch { /* Cloud progress remains available; do not apply an unverified old draft. */ }
      loadedFor.current=owner;
      setDraft(resumed); setName(identity.data.user.user_metadata.preferred_name ?? ""); setUsername(identity.data.user.user_metadata.requested_username ?? ""); setLoadedOwner(owner);
    }).catch(() => { if (alive) setError("Your setup couldn’t load. Please retry from Account."); });
    return () => { alive = false; };
  }, [owner, loading, enabled, router]);
  useEffect(() => { if (owner && loadedOwner === owner) try { sessionStorage.setItem(`mealcaddie-household-draft:${owner}`, JSON.stringify({preferences:draft,revision:baseRevision.current})); } catch { /* Explicit saving remains available. */ } }, [owner, loadedOwner, draft]);
  useEffect(() => { heading.current?.focus(); }, [draft.step]);
  useEffect(() => { if (error) alert.current?.focus(); }, [error]);
  async function advance(back = false) {
    if (!owner || loadedOwner !== owner || busy) return; setBusy(true); setError("");
    const capturedOwner = owner;
    try {
      if(draft.step===2&&!back&&!reviewed)throw Error("Review the changes below and confirm before saving.");
      const check = await supabase.auth.getUser();
      if (check.data.user?.id !== capturedOwner) throw Error("Your account changed. Reopen setup for your current account.");
      if (draft.step === 0 && !back && !editing.current) {
        if (name.trim()) await accountRequest("/api/account/profile", { name }, "PUT", capturedOwner);
        if (username.trim()) await accountRequest("/api/account/username", { username }, "PUT", capturedOwner);
      }
      const next = { ...draft, step: Math.max(0, Math.min(2, draft.step + (back ? -1 : 1))), complete: !back && draft.step === 2 };
      // An edit is one reviewed save, never three partial overwrites of current
      // restrictions while the user navigates between fields.
      if(!next.complete){setDraft(next);return;}
      const result = await accountRequest("/api/account/onboarding", {preferences:next,expectedRevision:baseRevision.current,reviewed:next.complete&&reviewed}, "PUT", capturedOwner);
      baseRevision.current=result.revision;
      const current = await supabase.auth.getUser();
      if (current.data.user?.id !== capturedOwner || result.owner !== capturedOwner) return;
      if (next.complete) {
        try { sessionStorage.removeItem(`mealcaddie-household-draft:${owner}`); sessionStorage.setItem(`mealcaddie-household-ready:${owner}`, "yes"); } catch { /* Preferences remain on the account. */ }
        try{localStorage.setItem(`mealcaddie-household-changed:${owner}`,String(Date.now()));}catch{/* Focus and server checks also refresh settings. */}
        window.dispatchEvent(new Event("mealcaddie-household-updated"));
        await supabase.auth.refreshSession(); await refresh(); router.replace(destination.current);
      } else setDraft(next);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Your draft is still here. Please retry."); }
    finally { setBusy(false); }
  }
  const ready = enabled && owner && loadedOwner === owner;
  if(enabled&&!ready)return <main className="min-h-screen bg-cream px-4 py-8 text-ink"><div className="mx-auto max-w-xl space-y-5 rounded-3xl bg-white p-6"><MealCaddieLogo /><h1 className="font-display text-3xl text-pine">Kitchen preferences</h1><p role="status">{loading?"Checking your account…":error|| (owner?"Loading your saved answers…":"Sign in with your verified invited account to save your setup.")}</p><Link className="inline-block min-h-11 py-3 underline" href="/planner">Return to your planner</Link></div></main>;
  return <main className="min-h-screen bg-cream px-4 py-8 text-ink"><div className="mx-auto max-w-xl space-y-5 rounded-3xl bg-white p-6 sm:p-8"><MealCaddieLogo /><p className="text-sm font-semibold text-pine">Your kitchen, your pace · Step {draft.step + 1} of 3</p><h1 ref={heading} tabIndex={-1} className="font-display text-3xl font-bold text-pine">{(editing.current ? ["Your household", "Food preferences", "Practical kitchen settings"] : ["Let’s make this feel like you", "A few dinner preferences", "Set up a practical week"])[draft.step]}</h1><p>Every answer is optional. Kitchen preferences are saved only after your final review; interrupted answers stay on this device for your account. Weekly overrides stay separate; saved meals are not rewritten. Completing setup does not grant beta access.</p>
    {!enabled ? <p role="status">Household setup is disabled in this review environment.</p> : null}
    {enabled && !ready ? <p role="status">{loading ? "Checking your account…" : owner ? "Loading your saved answers…" : "Sign in with your verified invited account to save your setup."}</p> : null}
    <form className="space-y-5" aria-busy={busy} onSubmit={event => { event.preventDefault(); void advance(); }}>
      <fieldset disabled={!ready || busy} className="space-y-4">
        <legend className="sr-only">Optional kitchen preferences</legend>{editing.current ? <p className="font-semibold">Edit kitchen preferences</p> : null}{repair !== null ? <div role="alert" className="rounded-xl border border-berry p-3"><p>Saved kitchen settings could not be read. Nothing has been removed. Review the original entry before explicitly replacing it.</p><details><summary className="min-h-11 cursor-pointer py-2">Original saved settings</summary><pre className="whitespace-pre-wrap break-words text-sm">{repair}</pre></details></div> : null}
        {draft.step === 0 ? <>
          {!editing.current ? <>
          <label className="block font-semibold">What should we call you?<input className={control} value={name} onChange={e => setName(e.target.value)} autoComplete="given-name" maxLength={60} /></label>
          <label className="block font-semibold">Username (optional for existing accounts)<input className={control} value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" pattern="[A-Za-z][A-Za-z0-9_]{2,29}" maxLength={30} /><span className="mt-2 block text-sm font-normal">Verified accounts may claim one available username. Email and Google remain available if you skip it.</span></label>
          </> : null}
          <label className="block font-semibold">How many people are you cooking for?<input className={control} type="number" min={1} max={12} inputMode="numeric" value={draft.householdSize ?? ""} onChange={e => changeDraft(current => ({ ...current, householdSize: e.target.value ? Number(e.target.value) : null }))} /></label>
        </> : draft.step === 1 ? <>
          <label className="block font-semibold">Food preference<select className={control} value={draft.diet} onChange={e => changeDraft(current => ({ ...current, diet: e.target.value as HouseholdPreferences["diet"] }))}>{["No preference", "Vegetarian", "Vegan", "Pescatarian"].map(value => <option key={value}>{value}</option>)}</select></label>
          <label className="block font-semibold">Ingredients you dislike<input className={control} maxLength={300} value={draft.dislikes} onChange={e => changeDraft(current => ({ ...current, dislikes: e.target.value }))} /></label>
          <label className="block font-semibold">Food allergies or medical restrictions<textarea className={control} maxLength={300} value={draft.restrictions} onChange={e => changeDraft(current => ({ ...current, restrictions: e.target.value }))} aria-describedby="restriction-help" /></label><p id="restriction-help" className="text-sm">Optional; avoid medical history. Allergy-dependent and medical-diet generation remains restricted. Entering a restriction does not make generation suitable or verified safe. <Link className="underline" href="/legal/safety">Read the safety notice</Link>.</p>
        </> : <>
          <label className="block font-semibold">Time for dinner<select className={control} value={draft.prepTime} onChange={e => changeDraft(current => ({ ...current, prepTime: e.target.value as HouseholdPreferences["prepTime"] }))}>{["Under 30 mins", "Under 1 hour", "No limit"].map(value => <option key={value}>{value}</option>)}</select></label>
          <fieldset><legend className="font-semibold">Available equipment</legend><div className="mt-2 grid gap-2 sm:grid-cols-2">{cookingEquipment.map(value => <label key={value} className="flex min-h-11 items-center gap-3 rounded-lg border border-pine/20 p-3"><input type="checkbox" checked={draft.availableEquipment.includes(value)} onChange={e => changeDraft(current => ({ ...current, availableEquipment: e.target.checked ? [...current.availableEquipment, value] : current.availableEquipment.filter(item => item !== value) }))} />{value}</label>)}</div></fieldset>
          <label className="block font-semibold">Optional weekly grocery budget (USD)<input className={control} type="number" min={1} max={10000} step="0.01" inputMode="decimal" value={draft.budget ?? ""} onChange={e => changeDraft(current => ({ ...current, budget: e.target.value ? Number(e.target.value) : null }))} /></label><p className="text-sm">These are starting preferences, not a purchase or a promise about grocery prices. You’ll review your plan before generating anything.</p>
        </>}
      </fieldset>
      {draft.step === 2 ? <section aria-label="Review kitchen preference changes" className="space-y-3 rounded-xl border border-pine p-4"><h2 className="font-semibold">Review before saving</h2><p>Household: {draft.householdSize ?? "Not specified"}. Preference: {draft.diet}. Time: {draft.prepTime}. Budget: {draft.budget === null ? "Not specified" : `${draft.budget}`}.</p><p>Equipment: {draft.availableEquipment.join(", ") || "Not specified"}. Avoid: {draft.dislikes || "None entered"}.</p><p>Previously saved restrictions: {originalRestrictions.current || "None entered"}</p><p>Restrictions to save: {draft.restrictions || "None entered"}</p><p>Current kitchen restrictions apply to new generation and recipe requests. Separate weekly restrictions remain in the planner until explicitly reviewed there. Unchanged inherited answers update; deliberate weekly overrides stay. Existing meals, schedules, pantry and saved content are not rewritten. Removing a real restriction to obtain generation is unsafe.</p><label className="flex min-h-12 items-start gap-3"><input className="mt-1" type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)} disabled={!ready||busy} /><span>I reviewed these settings and intentionally approve the changes{repair !== null ? ", including replacement of the unreadable saved entry" : ""}.</span></label></section> : null}
      <div className="flex flex-wrap gap-3">{draft.step > 0 ? <button type="button" disabled={!ready || busy} className="min-h-12 px-4 py-3 font-semibold text-pine underline disabled:opacity-50" onClick={() => void advance(true)}>Back</button> : null}<button disabled={!ready || busy} className={action}>{busy ? "Saving…" : draft.step === 2 ? "Save reviewed kitchen preferences" : "Next"}</button></div>
      <p className="text-sm">Leave optional answers blank to skip them, then choose Next. Already finished? <Link className="underline" href="/planner">Return to your planner</Link>.</p>
    </form><p role="alert" ref={alert} tabIndex={-1} className="text-berry">{error}</p>{error.includes("another tab") ? <button type="button" className="min-h-12 font-semibold underline" onClick={()=>window.location.reload()}>Reload latest kitchen settings</button> : null}<button type="button" disabled={busy} className="inline-block min-h-11 py-3 font-semibold text-pine underline" onClick={() => { void supabase.auth.signOut({ scope: "local" }).then(result => { if (result.error) setError("We couldn’t sign out. Please retry."); else router.replace("/auth/sign-in?next=%2Faccount%2Fonboarding"); }); }}>Sign out and switch accounts</button></div></main>;
}
