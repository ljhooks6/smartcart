# Assignment 15 — Recipe identity and measured ingredients

## Decision

Use immutable, versioned HMAC recipe attestations stored alongside the existing recipe snapshots. The job worker and replacement endpoints issue them after validation. Week and Vault already preserve the snapshot in owner-scoped `recipe_data`; creating a separate table would duplicate records, require an additional authorization surface and introduce an extra write during generation. The signature checks instruction eligibility. The existing Auth check and database policies authorize access.

Each version has a random ID, a format version, its generated or replacement origin, the source mode, and a digest of the recipe name, description or notes, servings, and exact ordered ingredient names and amounts. Preparation forms and units are part of those stored strings. The signing input includes the authenticated owner and a domain for recipe sources. The envelope also binds the original diet, avoidance, allowed equipment and selected time cap. The envelope carries no email, pantry inventory, generation payload or job ID. A change to an ingredient, form, instruction-relevant description or serving count requires a new version. Schedule changes and collection progress are independent. A different owner with the same recipe content cannot use the token.

The server validates the signature and snapshot before a verified Cook request. It combines the stored and submitted restrictions, reads current household restrictions and checks them before provider dispatch and before showing or returning instructions. It intersects available equipment with the original selection. A different domain signs cached instructions over the exact recipe version, content, effective restrictions and household revision. Pantry Only also rechecks measured stock for the selected meal on both fresh and cached Cook requests. Its supported structured method remains a small stovetop vegetable and cooked-legume stew. The planner may still offer other measured dinners, with a notice about limited Cook coverage. Replacement for a verified Pantry Only meal requires regenerating the measured plan because replacing one dish cannot safely reallocate the whole week.

## Lifecycle and legacy

- **Generated and replacement versions.** No latest-100 scan or 30-day lookup is performed by Cook. Multiple versions may share a title. Replacements keep the original immutable, issue a separate proof and apply only to the still-selected version in the owner’s UI. The same client cannot queue duplicate replacement clicks while that version is in flight.
- **Existing ordinary and authored content.** The application does not backfill authenticity based on a title, legacy record, or expired generation job. A legacy/custom recipe can open the actual saved instructions when present, with a fresh restriction check. Otherwise it can use the existing ordinary recipe path as legacy content. It remains visibly unverified. A request that presents a verification reference or mode cannot fall back to the legacy path if the proof is missing, invalid or foreign.
- **Legacy boundary.** A standalone unsigned ordinary request carries no claim of generation provenance. Earlier production snapshots did not always preserve the original source mode. No safe automatic way to recover an absent historical classification has been established. New verified workflows always transmit both the source mode and proof. A request that discards all source metadata cannot obtain Pantry Only verification or reuse its signed cache. It can still submit separate, unverified ordinary recipe content under the same existing product and diet gates.
- **Unavailable proof.** Leave the content available. Reopen the exact originally saved meal or make a new generation under current rules. The application does not assume that a similar recipe can reconstruct the proof.
- **Keys.** Configure server-only `MEALCADDIE_RECIPE_KEYS` as comma-separated `key-id:64-hex-characters`. The first key signs new versions. Keep approved old verification keys as long as signed content is retained. Lose or revoke a key and its old proofs fail closed. The release needs a separate key-provisioning, rotation, backup and recovery review. Standard Pantry + store can operate in legacy mode prior to provisioning. New measured Pantry Only needs a valid key before reservation or provider work.
- **Deletion and backups.** An attestation is part of the saved recipe JSON and adds no independent data store. Deleting the Week or Vault row removes that copy. Authentication is still required even if someone copied an envelope. A signed reference copied by the same still-authorized owner remains verifiable as a snapshot, with current restrictions enforced. It does not prove the row still exists. Existing account deletion/export and backup processes retain their scope. Real-data recovery needs the matching retained keys separately from data backups. No revocation ledger or production migration is required for this design.

## Ingredient and stock contract

Names stay readable and unchanged except when the owner explicitly clarifies a Pantry entry. Existing grocery equivalences supply the base identity. The form-aware layer records a distinct normalized key plus the preparation form for compatibility review. An unknown form is not evidence that raw equals cooked, dried equals fresh, or canned equals drained. Confirming a new form clears the old amount. A matching entry already in Pantry is kept separately. The application never guesses a preparation yield.

Mass, volume and count use the existing declared unit definitions, including compatible fractions, grams and kilograms, tablespoons and teaspoons, and explicit clove counts. Package quantities never convert to mass or volume without a verified contents basis. Unsupported units never fall back to another dimension. Precise positive remainders remain visible. Display and parsing keep 500 g and one can separate.

The measured stock ledger processes requirements in caller order. Pantry Only trials use returned dinner order followed by treats, and commit deductions within the calculation only for a complete candidate. A rejected dinner returns its temporary allocation to the ledger before evaluating the next one. Shop combines requirements for the selected week by matched ingredient and compatible dimension before drawing stock once. Schedule reordering does not change the total shortage. Identical duplicate snapshots count once, conflicting duplicates need a check. A 500 g stock with 300 g plus 300 g requested yields a 100 g shortage. Unknown amounts and stock labels do not satisfy measured planning, and weekly manual confirmation remains separate from measured quantities. No persistent stock transaction is created. Explicit measured water in a signed Pantry Only meal is available for cooking without creating a Shop item.

Suggestion eligibility is separate from exact matching. A red-to-yellow onion suggestion can be considered by trimmed mass for a stovetop sauté when equipment, time and restrictions permit it. This is a potential substitution that requires confirmation and recipe/stock revalidation. There is no automatic substitution UI, stock write or density/yield inference. Unresolved and restricted candidates cannot be returned as substitutions. Later work should submit the selected alternative as the actual requirement so it competes for the same stock as direct requests.

## PR #18 disposition

| PR #18 component | Disposition |
| --- | --- |
| Recent job lookup and latest-100 fallback | Superseded by owner-bound signed snapshots. Existing unverified content remains usable as legacy. No production backfill. |
| Pantry Only quantity and measured-unit prompt | Reused with corrections. The same ledger serves Shop and measured planning, rejects incompatible dimensions and applies atomic whole-dish trials. Uses the existing correction budget. |
| Ingredient preparation questions | Reused with corrections. Clarifying an existing entry requires explicit confirmation and remeasurement. |
| Free active-plan measurement recovery after device restart | Retained for follow-up. Verified meal requirements persist, while Free physical stock still needs to be re-entered after its current device session is lost. Plus cloud pantry continues through existing entitlements. |
| Cook cache binding and household checks | Reused with corrections. Bind signed source, rendered content and current household. Leave unverified caches on the legacy path with a fresh check. |
| Replacement record appended to generation job | Superseded by independent replacement versions. No mutation of old jobs. Verified Pantry Only replacement prompts the user to recalculate the plan. |
| Structured, server-rendered stew | Reused with corrections. An exact method and enough measured stock are required. Broader capability remains deferred to Assignment 16. |
| Real-provider test harness and previous ledgers | Retained as historical evidence only. No paid calls, session rearming or wholesale PR #18 merge. |

## Prototype regression references

| Defect | Regression outcome |
| --- | --- |
| P01. Plenty covers arbitrary demand | Unknown and qualitative stock cannot satisfy measured allocation. Approximate hints remain deferred. |
| P02. Unknown unit reused as a known unit | Unsupported measurements stay unresolved. Same-dimension conversion is explicit. |
| P03. Alternative and direct use both claim stock | Suggestions never allocate automatically. Explicit actual requirements share a ledger. |
| P04. Infeasible Pantry Only candidates pass | Only complete candidates fitting cumulative measured stock are accepted. Cook capability for every accepted dinner is a separate Assignment 16 requirement. |
| P05. Leftovers claimed before cooking produces surplus | No leftovers or physical inventory events are created by allocation. Surplus accounting remains deferred. |

## Integration and rollback

Review the existing #20 → #21 → #22 stack first, then this draft. Keep PR #18’s Cook coverage issue and Free active-plan recovery on the roadmap. No new database object, privilege, credential, or production deployment was applied. Before any future release, review the signing-key lifecycle and finish protected staging with an isolated backend. The exact-branch Preview exclusion is development-only. To roll back the app change, restore the prior reviewed deployment or revert the feature, retaining the optional JSON on existing saved rows and the verification key ring for a later rollout. No database reversal or data rewrite is necessary. Earlier builds do not understand the new proof, so consider returning to the verified implementation before continuing new Pantry Only generation, and preserve the key ring across rollback.
