"use client";

import { useId, type ReactNode } from "react";
import styles from "./kitchen-experience.module.css";

export function KitchenFilter<T extends string>({ label, choices, value, onChange }: {
  label: string;
  choices: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const name = useId();
  return <fieldset className={styles.filters}>
    <legend className="sr-only">{label}</legend>
    {choices.map(choice => <label key={choice.value}>
      <input type="radio" name={name} value={choice.value} checked={value === choice.value} onChange={() => onChange(choice.value)} />
      <span>{choice.label}</span>
    </label>)}
  </fieldset>;
}

export function CollectionProgress({ total, collected, children }: { total: number; collected: number; children?: ReactNode }) {
  return <div className={styles.progressCard}>
    <div className={styles.progressInfo}>
      <h2>Shopping progress</h2>
      <p role="status">{total > 0 ? `${collected} of ${total} items collected` : "No items on your shopping list yet."}</p>
      {total > 0 ? <progress aria-label="Grocery collection progress" value={collected} max={total} /> : null}
    </div>
    {children}
  </div>;
}
