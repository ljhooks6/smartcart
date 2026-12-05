# Assignment 17 — Shopping purchases and physical Pantry

## Decision

Keep recipe requirements, measured allocation, outstanding shortage, collected shopping checkmarks, submitted purchases, committed stock and corrections separate. A collected item only makes a food eligible for review. Review asks what was actually bought and shows the change to Pantry. The customer explicitly confirms the batch. A receipt is written with the inventory update or the whole transaction fails. Shopping, Today, Week and Cook read the new quantities through the existing planner state. Recipe provenance, generation inputs and historical snapshots retain their original identities.

| State | Trigger and consequence |
| --- | --- |
| Required and allocated | Selected meals express recipe requirements. One measured ledger allocates available stock. This step writes no inventory. |
| Shortfall or pantry question | Only shopping-enabled meal shortages become purchases to consider. Pantry Only gets its own unresolved stock check, including in a mixed week. |
| Collected | A local checkmark records one shopping action and an opaque collection ID. The checkmark leaves physical quantities alone. |
| Review | The user selects purchased food and enters actual amounts and units. A separately measured pre-existing amount is required for an unknown pantry entry. Review binds the current inventory revision and listed collection actions. |
| Submitted | The client records a recovery reference per operation and disables repeated confirmation. A retry uses the same UUID, owner and command. |
| Committed | Stock changes and the receipt commit atomically. Only matching collection actions are cleared, so untouched extras remain checked and a later legitimate purchase is possible. |
| Failure or uncertainty | A known rejection preserves the entered amounts. An uncertain outcome offers recovery with the original operation identity and payload. An outdated preview requires a fresh review. |
| Correction | An explicit compensating receipt can undo the newest purchase only while the exact Pantry revision still matches. After another write, reconcile by measuring and editing current stock. Original receipts are retained during the review window. |

## Exact identity and quantity behavior

Transfer uses the shared ingredient keys and preparation-form rules. Rice and legumes require known forms. Ambiguous meats prompt for raw, cooked or frozen form. Specific pantry forms stay separate. Discovery aliases can resolve a manual shopping label to a recognized catalog name; they do not automatically merge distinct stock identities. “Bag of rice” can enter the review as rice, with form, quantity and unit explicitly chosen. Household extras remain in Shop. Unknown or non-catalog food labels may be managed through ordinary Pantry editing after clarification.

Within a dimension the converter uses existing fixed conversion factors. Counts, cloves and packages require whole numbers. Equal package units can be counted as packages. The app never infers net or drained weight, package size, density or cooking yield. A same-name record with an incompatible dimension is left intact and the transfer asks for manual reconciliation. Two conflicting records for the same identity prevent that item from being transferred. Quantities are bounded and totals round to eight decimal places for stable persistence. Distinct recipe measurements are never overwritten with a package estimate or qualitative stock label.

| Example | Before | Actual bought | After |
| --- | --- | --- | --- |
| Raw chicken breast | 200 g, with a 300 g shortage | 0.5 kg | 700 g |
| Partial carrot trip | 2 on hand, 6 required | 3 each | 5 on hand, 1 still needed |
| Compatible oil units | 1 tbsp | 6 tsp | 3 tbsp |
| Tomatoes with unknown inventory | Unknown | User measures 1 at home and confirms buying 5 | 6 on hand |
| Incompatible cans | 500 g canned tomatoes | 1 can without measured contents | Transfer rejected. The 500 g is intact. |

## Storage, concurrency and privacy

**Plus cloud.** The reviewed Week data model and existing pantry rows are retained. The migration adds owner-scoped revisions, receipts and unique collection claims in the private schema. An authenticated API resolves the owner from the verified bearer session and uses service-only RPCs. The RPC rechecks the verified user, accessibility gate and effective Plus entitlement inside the mutation boundary. Public or authenticated roles cannot call the service RPC or write pantry rows directly. Week writes derive their owner from Auth, reuse the existing Week implementation and share the same per-owner transaction lock and revision. A stale manual save fails without changing either Week or pantry. The old Pantry-bearing Week call fails closed. The predecessor can still read stock and save Week using a null Pantry payload. [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) · [PostgreSQL advisory locks](https://www.postgresql.org/docs/17/functions-admin.html#FUNCTIONS-ADVISORY-LOCKS)

**Free device.** A same-origin IndexedDB read-write transaction stores stock, revision and receipt together under the signed-in owner's device record. It performs command and collection replay checks inside the transaction. A cross-tab update invalidates stale confirmation; a device storage failure prevents a transfer. Reauthentication as the same owner can recover local data. Reload requires physical reconfirmation, and stock older than seven days requires remeasurement. Older planning snapshots never take precedence over committed device stock. Free remains device-only and the cloud store stays inaccessible after downgrade. This cannot recover from browser-storage deletion or loss of the device. [IndexedDB transactions](https://developer.mozilla.org/en-US/docs/Web/API/IDBDatabase/transaction)

A collection claim protects one recorded shopping action. There is no merchant receipt import or durable shared list across devices, so two independently collected actions cannot be inferred to represent the same real purchase. An ID cannot be used for stock twice. The owner sees the latest 20 detailed receipts within 90 days. Older details are omitted on read and dropped on the next inventory write; retired IDs and collection claims remain to prevent replay, with a compact command hash in PostgreSQL. A dormant account or offline device has no background pruning job. Account deletion cascades through cloud transaction records. Local data can be removed through browser storage controls. No payment details, store identity, receipts from merchants, dietary fields or unrelated personal data are recorded.

A direct browser-table write was rejected because it would bypass version checks. A browser-only ledger for Plus could diverge across devices. Independent pantry and receipt writes could acknowledge an incomplete transfer. Full before-and-after inventory snapshots for every receipt were avoided, keeping only affected entries. Incompatible units use an explicit resolution workflow; allowing duplicate rows would make existing allocation ambiguous.

## Integration and safe rollback

The preferred stack is #20 → #21 → #22 → #23 → #24 → this draft. PR #18 is historical evidence at 5a46734 and remains open independently. Production main was b72f865 when checked. The pinned prototype is a visual reference for grouped shopping, a batch review and accessible actions; its shortage-based transfer math was not adopted.

The candidate is local-only and includes a schema migration. Before production review, confirm the current Supabase schema and grants, rehearse on isolated hosted infrastructure, record the migration checksum, and extend the recovery scope to the private revision, receipt and claim tables with owner relationships. Release needs an explicit cutover plan for old tabs and an independently approved migration and deploy. The version-aware build can run before the migration with Plus purchase transfer unavailable and existing Week storage intact. After applying the reviewed migration, refresh old clients before trying to save Pantry. Keep the exact review branch excluded from deployment.

If a post-commit rollback is needed, keep the migration applied, keep the owner grants and receipt tables, and pause transfer and versioned pantry writes through a reviewed configuration or a forward-compatible app build. Week-only saves and reads can continue. An unadapted predecessor's Pantry-bearing Week save returns a clear stale-client error instead of overwriting purchases. Restore a version-aware build to resume writes. Do not re-enable unversioned writes or reverse physical stock in bulk. A correction is valid only with its matching current revision. Backup restoration must preserve stock, revisions, receipts and claims together.

Assignment 18 can reuse the owner lock, revision, command binding, stock-change applied/rejected outcome and receipt contract. It needs a distinct consumption command with exact recipe/version, measured amounts, consumed servings, validated actual yield and independent cooked-leftover identity, followed by a retention and reversal review. Assignment 17 does not deduct groceries when a recipe is opened, completed or rescheduled.

## Implementation files

| Files | Purpose |
| --- | --- |
| `lib/inventory-transactions.ts`, `lib/inventory-device.ts`, `lib/inventory-pending.ts`, `lib/inventory-client.ts` | Shared stock validation, atomic device persistence, independent browser recovery references and authenticated JSON transport. |
| `app/api/pantry-inventory/route.ts`, `supabase/migrations/20261205160000_transactional_pantry_inventory.sql` | Owner derivation, request validation, service-only persistence, revisioned Week writes and restraint on predecessor writes. |
| `components/smart-cart-purchase-transfer.tsx`, `components/smart-cart-grocery-sidebar.tsx`, `components/smart-cart-app.fixed.tsx`, `hooks/use-device-inventory.ts` | Shop review, receipt, correction, owner-scoped recovery, shared stock and planner integration. |
| `lib/grocery-accuracy.ts`, `lib/shopping-progress.ts`, `hooks/use-smart-cart-grocery.ts`, `lib/save-recovery.ts`, `lib/smart-cart-persistence.ts` | One shared measured allocation, separate strict and ordinary shortages, collection IDs, draft revisions and safe Week persistence. |
| `tests/assignment17-inventory*.test.mjs`, `tests/helpers/inventory-postgres-fixture.mjs`, `tests/fixtures/assignment17-native-inventory-concurrency.cjs`, `vercel.json` | Deterministic tests, disposable database fixture, native PostgreSQL race harness and exact-branch deployment exclusion. |

The standard test command covers the PGlite migration and data-integrity checks. With an existing local Docker engine and the pinned image already cached, run `node tests/fixtures/assignment17-native-inventory-concurrency.cjs` for real two-connection races. It refuses remote engines and never pulls an image. It uses disposable tmpfs, no network, no ports and no host mounts.

## Ten review passes

| Pass | Finding and evidence |
| --- | --- |
| Atomicity | A late database constraint failure rolled back inventory, revision, receipt and collection claim. Free browser double-click produced one receipt. |
| Concurrency | Native PostgreSQL 17.11 used two client connections. Same-command requests returned one committed receipt; two incompatible revisions produced one winner. A concurrent Week write could not bypass the shared lock. Per-operation browser recovery references prevent one tab from erasing another's pending reference. |
| Forms | Dry rice and cooked rice, dry legumes and drained canned legumes, and fresh and dried herbs remain distinct. A manually collected bag of rice required a choice of form. |
| Quantities | Verified partial and excess purchases, mass and volume conversion, fractions, whole counts, and the 500 g plus one can rejection. Chrome displayed an incompatibility error for an oil bottle against measured tablespoons. |
| Reconciliation | The first pass found that mixed weeks could add Pantry Only shortages to ordinary purchases. The separate strict allocation supplies a pantry check and contributes none of its missing amount to Shop. A confirmed partial trip left a one-carrot shortage. |
| Recovery and correction | Reload during Plus commit exposed the pending operation. Recover returned the original receipt. The safe Free correction restored the prior stock and kept both receipts. A later manual edit removed the automatic correction option. |
| Ownership and tiers | Browser/API, PostgreSQL grants, RLS, synthetic foreign-account checks and effective Plus expiry were exercised. Free on-device history did not appear in Plus or the administrator session. |
| UX and accessibility | The native dialog had accessible names and focus restoration. Workspace widths were measured at 320, 390, 768, 1024 and 1440 px. A standalone HTML review embeds the visual evidence. Spoken screen-reader, real-device and hosted tests were outside these results. |
| Baseline compatibility | The full regression suite, TypeScript, linked-branch comparison, isolated migration tests and standard build cover predecessor behavior. The legacy Week function can save without touching stock after cutover. |
| Deployment and extension | The draft is isolated and excluded from Vercel deployment. Migration and protected environment gates remain separate from implementation. Cook progress left stock unchanged. |
