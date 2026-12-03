"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import {lockDialogScroll,unlockDialogScroll,restoreDialogFocus,containDialogTab} from "../lib/dialog-interactions";

export function SmartCartDialog({ open, title, description, busy=false, onClose, children }: {
  open: boolean;
  title: string;
  description?: string;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    lockDialogScroll(document,window);
    dialog.showModal();
    const initial=dialog.querySelector<HTMLElement>("[data-dialog-initial-focus]");
    initial?.focus({preventScroll:true});
    if (contentRef.current) contentRef.current.scrollTop = 0;
    return () => {
      dialog.close();
      unlockDialogScroll(document,window);
      restoreDialogFocus(document,opener);
    };
  }, [open]);

  if (!open) return null;
  return <dialog ref={dialogRef} tabIndex={-1} onKeyDown={event=>containDialogTab(event.currentTarget,event)} aria-labelledby={titleId} aria-describedby={description?descriptionId:undefined} aria-busy={busy} onCancel={(event) => { event.preventDefault(); if(!busy)onClose(); }} className="fixed inset-0 m-auto flex max-h-[92dvh] w-[calc(100%_-_1.5rem)] max-w-2xl flex-col overflow-hidden rounded-3xl border border-stone-200 bg-white p-0 text-ink shadow-xl backdrop:bg-ink/55 backdrop:backdrop-blur-sm">
    <header className="flex shrink-0 items-center justify-between gap-4 border-b border-pine/15 bg-cream px-5 py-3">
      <h2 id={titleId} className="font-display text-xl text-pine">{title}</h2>
      <button type="button" disabled={busy} aria-label={`Close ${title.toLowerCase()}`} onClick={onClose} className="min-h-11 shrink-0 rounded-full border border-stone-200 bg-white px-4 py-2 text-sm font-semibold hover:bg-cream disabled:opacity-50">Close</button>
    </header>
    <div ref={contentRef} className="min-h-0 overflow-y-auto overscroll-contain p-5 sm:p-8">{description?<p id={descriptionId} className="mb-4 break-words text-sm leading-6 text-ink/70">{description}</p>:null}{children}</div>
  </dialog>;
}
