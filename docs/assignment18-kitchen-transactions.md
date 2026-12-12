# Cooking transactions, servings and prepared food

## Decision

Extend Assignment 17’s inventory revision and receipt model. One confirmed operation can change raw Pantry stock, create a prepared-food batch, settle the selected cooking session and record a receipt. An existing Week occurrence can be completed exactly once. Cooking the same recipe again is a new physical session.

The recipe snapshot describes the planned meal and its original servings. Assignment 15’s proof binds the prepared reference to its owner and exact recipe content. A separately scoped cooking authorization binds the session to that recipe, original restrictions and scheduled occurrence. The server rereads current household restrictions. An unsigned saved recipe must match the owner’s stored reference and is labelled unverified. Opening a recipe, adjusting a schedule and checking a step have no inventory effect.

| Stage | State and effect |
| --- | --- |
| Plan and choose | The original recipe and its proof stay intact. Week keeps its existing five active dinners and seven days. |
| Cook | Guided ingredients and step checkmarks remain progress only. Users can finish without recording inventory. |
| Review | Compare planned measurements with actual usage. Measured Pantry, unused ingredients and listed tap water are explicit. Ordinary recipes may also report an untracked source. |
| Account for yield | Enter actual prepared, eaten, stored and discarded whole portions. Any difference remains unaccounted. Only explicit stored portions create a batch. |
| Preview and commit | Show raw stock before and after and proposed portions. Confirmation submits one idempotency key at the reviewed inventory revision. |
| Recover | Replay the original pending command after an uncertain result. A returned existing receipt is evidence of the original commit. A stale new command requires a fresh review. |
| Select and use | Select a particular prepared batch in Cook. Check storage and current household restrictions before recording eaten portions. Discard and downward counting correction update only that batch. |

## Servings, forms and stock

Planning servings remain fixed on the selected recipe. A different intended yield goes through existing planning and recipe validation so ingredients, equipment, method bounds and timing can be checked together. Recording actual yield does not scale or re-sign a recipe. For example, a recipe serves two and lists 300 g chicken. If the user reports 350 g used and four prepared portions from 500 g measured stock, the receipt deducts 350 g and leaves 150 g. Reporting two eaten and two stored produces a separate two-portion batch. Eating one later leaves one prepared portion and 150 g raw stock.

Deduction requires the exact supported ingredient and preparation form and a compatible measurement dimension. If multiple rows refer to the same inventory entry, their usage is cumulative. Unknown and insufficient amounts require a remeasurement or an explicit untracked source for ordinary meals. Pantry Only has no untracked option. Package size, density and preparation yield cannot be inferred. An actual-usage receipt does not approve substitutions or altered cooking instructions.

Batch IDs are cooking operation IDs under the owner key, independent of recipe version. Batches retain the name, exact recipe version, preparation date, storage state, original restrictions and ingredient names needed for review, and the initially stored and remaining portions. Two batches with the same meal name remain separate. The review does not merge cooked food into raw Pantry.

Calendar reservations are deferred. A shared prepared-portion reservation would need durable changes to the Week payload alongside a transaction that checks allocations on move, replacement, cancellation and consumption. Selection and consumption work now without reserving or removing portions simply because a calendar action occurs. Leftovers never add raw grocery requirements. Cooking removes the completed occurrence from outstanding requirements, so overlapping ingredients for future uncooked meals are recalculated.

## Persistence, privacy and recovery

| Boundary | Behavior |
| --- | --- |
| Free | Same-device, owner-scoped IndexedDB applies the stock, batch, receipt, revision and completion marker in one transaction. Confirmed Week writes can omit locally completed occurrences. Another device may still show an older saved Week until the updated Week is saved. Sign-out and account changes hide local data. Lost device storage removes access to its device-only records. |
| Plus | Postgres serializes existing purchase, manual Pantry, cooking and leftover writes under the same owner lock and revision. Scheduled completion archives the exact active row in the same transaction. Older Week writers cannot put an occurrence with the same ID back into the active week. |
| Entitlement changes | A temporary Plus expiration blocks cloud reads and writes. It leaves cloud history intact and does not copy it into the Free device store. |
| Receipts | Details are visible for 90 days with a recent list and exact-ID recovery. Existing lazy cleanup removes retired detail when the owner writes again. Minimal idempotency and completion claims remain and survive receipt-detail retirement. Active batch details remain available until portions are accounted for. Account deletion cascades the new tables when pre-existing account deletion dependencies are cleared. |
| Corrections | Measure current raw stock through the existing versioned flow. Correct prepared-food counts downward or explicitly discard portions. A cooking reversal is deliberately unavailable because the application cannot verify restoration of physically consumed stock or keep a reversal consistent with later leftover use. Purchase correction keeps its existing preconditions. |

Prepared food at an uncertain time or temperature is not recommended for consumption. Refrigeration is checked against a conservative three-day review window, and freezing against a 90-day review window. These are review thresholds, not expiration predictions. Prompt cooling, temperature and reheating guidance follow USDA. The application cannot verify handling, physical safety or whether the food was reheated appropriately. Current restrictions can still block use. [USDA leftover storage guidance](https://ask.fsis.usda.gov/article/How-do-I-handle-leftovers-safely) · [USDA reheating guidance](https://ask.fsis.usda.gov/article/What-methods-of-reheating-food-are-safe)

## Integration and rollback

1. Integrate the recipe and Cook prerequisites in the stack through PR #24 and transactional inventory in PR #25. Verify Assignment 17’s migration before applying this additive candidate in an isolated rehearsal.
2. Apply the new migration only in an approved environment, preserving service-only function execution, original signed recipe verification keys, checksum history, RLS and the existing account tiers. Confirm backup and restore coverage includes both new private tables, receipt detail, the shared revision and saved Week rows. Keep test keys distinct from hosted keys.
3. Enable only after the full integration and rollback rehearsal. Preserve the reviewed deployment policy. This branch explicitly excludes hosted Git deployment because the necessary isolated backends have not been provisioned.
4. If the application must roll back, stop new cooking submissions and preserve the migration and current data. Keep the versioned Pantry path and A18 Week completion filter in place. Pause affected Week writes from pre-occurrence clients until reload or a compatibility release. Old device code must preserve the added `kitchen` data before it may write to the same IndexedDB record. Do not roll back data by recreating portions or replacing current Pantry stock with an older snapshot.
5. Restore service by shipping a compatibility release that can read committed revisions, cooking receipts and batches. Treat physical stock disputes as manual remeasurements. Preserve the full keyring needed to verify existing signed recipes and recover any in-flight cooking authorizations.

Assignment 19 should exercise signed-reference and cache changes across Week and Vault, two authenticated devices, a Free account after device restart and reconfirmation, temporary Plus expiry and return, account deletion with the full schema, old-client rollback, data restore from the approved backup, and the complete Shop → Cook → prepared food flow using mocked providers. Calendar allocations, arbitrary method-aware serving scaling, and IMP-006, IMP-008 and IMP-009 remain deferred.

## Verification and release dependencies

Verification used synthetic accounts and a loopback mock only. The complete regression suite passed 487 tests, including 14 new cooking and database cases. TypeScript, ESLint and the standard production build passed. The cached PostgreSQL 17.11 image passed four concurrent races and was removed. Chrome exercised 320, 390, 768, 1024 and 1440 CSS pixels, with synthetic Free, Plus and administrator accounts. The self-contained local review contains 32 screenshots, including two frames from the checksummed Figma reference.

| Review pass | Evidence and outcome |
| --- | --- |
| 1. Transaction architecture | The database reversed all writes after invalid late batch insertion or a changed Week row. The operation can be reapplied only at the current revision. |
| 2. Ingredient quantities | Unit tests covered 300 g planned versus 350 g used, compatible conversions, same-entry aggregation, form conflicts and insufficient or unknown raw stock. In Chrome the user adjusted cucumber from one to half. |
| 3. Serving and prepared yield | A signed two-serving recipe accounted for four actual portions in Chrome. An invalid total failed before preview and focused the error. |
| 4. Prepared portions | The browser rejected an attempt to consume more than the available portions. Eating and downward correction created separate receipts and left raw stock alone. |
| 5. Idempotency and races | PostgreSQL tested duplicate cooking, purchase versus cooking, manual save versus cooking, and concurrent leftover consumption. A changed replay was rejected in database integration tests. |
| 6. Receipts and recovery | Exact-ID replay recovered the committed receipt. Focus and reload checks passed. An interrupted live browser response was represented by replay tests; no hosted failure was forced. |
| 7. Storage and restriction guidance | Uncertain handling blocked consumption. Browser review found that Free disposal was incorrectly blocked by unconfirmed raw stock. The correction permits disposal and retains the raw stock timestamp and confirmation requirement. |
| 8. Access, privacy and entitlements | Integration tests denied direct access, foreign-owner batches and expired Plus. Browser account switches showed no other owner’s receipt. Older A17 retirement clears new receipt detail too. |
| 9. Figma, accessibility and layout | The visual review compares exact Figma frames to guided Cook and confirmation. Enter committed; Escape returned focus to Cook; errors gained focus. Viewports showed no horizontal overflow. Spoken screen reader, physical devices and physical cooking were outside this verification. |
| 10. Release and rollback | Preserved the published A17 migration, rehearsed the additive order locally and left this branch excluded from hosted deployment. Full-stack rollback with an older application binary and real account-deletion orchestration remain Assignment 19 gates. |

Implementation entry points are `app/api/kitchen-inventory/route.ts`, the existing pantry inventory read endpoint, the guided Cook and Today components, and the extension of the shared Inventory command, pending receipt and IndexedDB code. The additive migration is `20261205180000_cooking_and_prepared_batches.sql`. It depends on `20261205160000_transactional_pantry_inventory.sql` and the existing saved-week, product-access and entitlement tables. No business-tier changes or new external services are required.
