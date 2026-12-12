"use client";

import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { plannerHref, plannerMoreViews, plannerPrimaryViews, plannerViewLabels, type PlannerView } from "@/lib/planner-view";
import { MealCaddieLogo } from "../mealcaddie-logo";
import styles from "./planner-shell.module.css";

const iconPath = {
  today: "m3 11 9-7 9 7M5 10v10h14V10M10 20v-6h4v6",
  plan: "M7 3v4m10-4v4M4 9h16M5 5h14a1 1 0 0 1 1 1v14H4V6a1 1 0 0 1 1-1Zm3 8h8m-8 3h4",
  meals: "M5 3v6m3-6v6M5 6h3m-1.5 3v12m10-18c-2 2-3 6-3 10h4m0-10v18",
  shop: "M3 4h2l3 11h10l3-8H6M9 20h.01m8 0h.01",
  cook: "M5 13a4 4 0 1 1 2-7 5 5 0 0 1 10 0 4 4 0 1 1 2 7l-1 7H6Zm1 4h12",
  pantry: "M4 5h16v15H4Zm0 7h16m-12-3h8m-8 7h8",
  week: "M4 5h16v15H4Zm0 5h16M8 3v4m8-4v4M8 14h2m4 0h2m-8 3h2",
  vault: "M5 4h14v16H5Zm4 0v9l3-2 3 2V4",
  more: "M5 12h.01m7 0h.01m7 0h.01",
  account: "M5 20a7 7 0 0 1 14 0M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
};

export function PlannerIcon({ name }: { name: keyof typeof iconPath }) {
  return <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={iconPath[name]} /></svg>;
}

const shortLabel = (view: PlannerView) => view === "week" ? "Week" : view === "vault" ? "Vault" : plannerViewLabels[view];

export function PlannerShell({ view, onNavigate, onAccount, status, overlays, children }: {
  view: PlannerView;
  onNavigate: (view: PlannerView) => void;
  onAccount: () => void;
  status: ReactNode;
  overlays: ReactNode;
  children: ReactNode;
}) {
  const [more, setMore] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  const disclosure = useRef<HTMLDivElement>(null);
  const moreId = useId();
  const headingId = useId();
  const extraActive = plannerMoreViews.some(item => item === view);

  useEffect(() => {
    if (!more) return;
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !disclosure.current?.contains(event.target)) setMore(false);
    };
    document.addEventListener("pointerdown", dismissOutside);
    return () => document.removeEventListener("pointerdown", dismissOutside);
  }, [more]);

  function link(item: PlannerView) {
    const active = view === item;
    function follow(event: MouseEvent<HTMLAnchorElement>) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      setMore(false);
      onNavigate(item);
    }
    return <a key={item} href={plannerHref(item)} aria-current={active ? "page" : undefined} className={styles.navLink} onClick={follow}>
      <span className={styles.navIcon}><PlannerIcon name={item} /></span>
      <span>{shortLabel(item)}</span>
    </a>;
  }

  return <div className={styles.shell}>
    <a className={styles.skip} href="#planner-main">Skip to planner content</a>
    <aside className={styles.rail}>
      <div className={styles.railBrand}><MealCaddieLogo /></div>
      <nav className={styles.railNav} aria-label="Planner navigation">
        {plannerPrimaryViews.map(link)}
        <div className={styles.railDivider}>{plannerMoreViews.map(link)}</div>
      </nav>
    </aside>
    <div className={styles.workspace}>
      <header className={styles.header}>
        <div className={styles.mobileBrand}><MealCaddieLogo /></div>
        <span className={styles.desktopLabel}>Meal planner</span>
        <button className={styles.account} type="button" aria-haspopup="dialog" onClick={() => { setMore(false); onAccount(); }}>
          <PlannerIcon name="account" /> Account
        </button>
      </header>
      <main id="planner-main" className={styles.content} tabIndex={-1} aria-labelledby={headingId}>
        <h1 id={headingId} data-planner-heading tabIndex={-1} className={styles.title}>{plannerViewLabels[view]}</h1>
        {status}
        {children}
      </main>
    </div>
    <nav className={styles.dock} aria-label="Planner navigation">
      {plannerPrimaryViews.map(link)}
      <div ref={disclosure} className={styles.disclosure} onKeyDown={event => {
        if (event.key !== "Escape" || !more) return;
        event.preventDefault();
        setMore(false);
        moreButton.current?.focus();
      }} onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setMore(false);
      }}>
        <button ref={moreButton} className={styles.navLink} aria-expanded={more} aria-controls={moreId} data-active={extraActive || undefined} type="button" onClick={() => setMore(open => !open)}>
          <span className={styles.navIcon}><PlannerIcon name="more" /></span><span>More</span>
        </button>
        <div id={moreId} hidden={!more} className={styles.more}>{plannerMoreViews.map(link)}</div>
      </div>
    </nav>
    {overlays}
  </div>;
}

export function PlannerPanel({ active, view, children }: { active: boolean; view: PlannerView; children: ReactNode }) {
  return <section hidden={!active} aria-label={plannerViewLabels[view]} className={styles.panel}>{children}</section>;
}
