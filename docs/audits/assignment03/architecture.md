# Architecture and release dependencies

Read-only recommendation. No schema, secret, function or application change was made. Existing source and previous local evidence were reused; no hosted database audit or paid call was repeated. UX findings remain the primary audit; these dependencies explain why the current PR18 should remain draft.

## A. Durable recipe availability

### Confirmed current limits

[resolveRecipeProvenance](https://github.com/ljhooks6/smartcart/blob/5a46734638c0f8a5c0e5e732539f06c23aee2a9c/lib/recipe-provenance.ts) queries completed owner-scoped jobs from the last 30 days, including requests with explicit plan IDs. Legacy title/ingredient lookup searches at most 100 records and rejects ambiguous original contexts. Ordinary recipes and cache access also require this proof. [The reservation SQL](https://github.com/ljhooks6/smartcart/blob/5a46734638c0f8a5c0e5e732539f06c23aee2a9c/docs/supabase-generation-jobs.sql) deletes jobs older than 30 days. Saved weekly/Vault data is not thereby deleted, but Cook can become unavailable (410). Recreating a plan is not an acceptable substitute for retaining a saved favorite.

Existing weekly_menus.recipe_data and archived_meals.recipe_data JSON are the smallest candidate persistence surfaces. The [current weekly-save RPC](https://github.com/ljhooks6/smartcart/blob/5a46734638c0f8a5c0e5e732539f06c23aee2a9c/supabase/migrations/20261019045435_pantry_quantity_accounting.sql) copies recipe_data within an owner-checked transaction and preserves existing entitlement checks. This is schema/source evidence, not a fresh database inspection. Saving arbitrary JSON currently does not make its contents authoritative; client-authored signatures must never be trusted.

### Smallest sustainable proposal

Add a compact server-issued, signed, versioned recipe envelope to existing owned recipe JSON, independent of generation-job retention. Issue only after authoritative validation, then preserve it across weekly saving and Vault copy/version operations. Proposed fields:

- Envelope version, stable recipe UUID/version, owner ID, source class and original plan reference as historical metadata, not a lifetime dependency.
- Canonical ingredient identities, exact quantities/units, preparation forms and household servings, or an immutable canonical payload plus its cryptographic digest. Hash-only storage is insufficient if the signed canonical data is later lost.
- Original restrictions/exclusions, relevant equipment/time constraints, method/validator version, parent/replacement reference and issued-at time.
- Signature algorithm/version, key ID and signature over a stable canonical serialization. A plain client-computable hash is not an authenticity mechanism. Canonicalization needs explicit Unicode/number/ordering rules and cross-version test vectors.

The server authenticates the owner and verifies the signature before Cook, replacements and cache use. It merges original and current restrictions conservatively, narrows equipment/time as required and binds output/cache to recipe and method versions. A renamed display title must not rewrite canonical food identity. Altered amounts/forms/servings, wrong owner, unknown/revoked key or incompatible method version fail with a useful, non-destructive explanation.

**Free/Plus boundary:** this envelope contains recipe requirements, not a full pantry inventory or a claim about current physical stock. Free active-plan inventory remains owner-scoped/current-device under IMP-007. Plus reusable cloud pantry is unchanged. Never put an entire Free pantry snapshot into cloud recipe JSON as a shortcut.

Key requirements: separately approved hosted signing secret/public verification material, key rotation with retained verification keys for valid older saved versions, compromise/revocation procedure and independently recoverable key configuration. Do not reuse Supabase Auth or provider credentials. Key loss must not erase readable customer content. Signed data is tamper-evident, not evidence of professional recipe validation or allergen safety.

Legacy behavior: preserve readable ordinary/Vault content as legacy/unverified. Do not silently mint a trusted proof from arbitrary saved JSON, remove restrictions or route Pantry Only to ordinary generation. Recent authoritative records can support a separately reviewed conversion; older content missing original constraints needs explicit revalidation/clarification before new verified Cook actions. A migration/backfill that changes customer records requires approval. Preserve original bytes/version where practical and support a non-destructive read-only fallback.

Existing JSON may avoid a shared migration initially, subject to save-size/contracts and atomic-version review. If durable server lookup/revocation or independently mutable versions cannot safely fit, propose a private owner-bound recipe_provenance table: stable recipe/version key, owner FK, canonical validated JSON/hash, source/method/restriction versions, service-only issuance and owner-limited reads/RLS; auth deletion cascade and no generation-job TTL. Do not execute this proposal. Avoid an FK that deletes proof when a temporary job disappears.

Storage: compact per-recipe metadata adds bounded JSON, not image/provider-payload archives; measure representative canonical payload sizes before setting limits or promising costs. Existing database/backup policy must cover recipe JSON or the proposed table; key recovery is separate. Account deletion must remove owned persisted/cache data. Rollback should stop issuing a new envelope version while retaining old verification/readability; never delete saved recipes or casually discard old verification keys. No new backup infrastructure was investigated here.

## B. Hybrid cooking method library

| Approach | Reliability / culinary usefulness | Extensibility / maintenance | Latency / ongoing cost |
|---|---|---|---|
| Deterministic reviewed method | Avoids provider formatting/retry failure for already fixed stages. Still needs physical timing, yield, handling and technique review. | Versioned method definitions with regression recipes and bounded parameters; no arbitrary minimum-time selection. | No extra Cook provider call for covered methods; verification and storage still take time. |
| Current AI-assisted stew | AI selects bounded durations and repeats fixed codes/IDs; server renders all instructions. Culinary benefit of varying times is not established. | Tight prompt/schema/render coupling adds failure modes alongside the same necessary food-method review. | One request normally, at most one correction. Prior real test estimate $0.0001793, not an invoice or guaranteed future cost. |
| Recommended hybrid | AI proposes creative plans within explicit capabilities; reviewed deterministic methods produce supported instructions. Unsupported ideas stay unverified. | Common method interface, shared capability resolver, versioned food forms and review evidence. Broader methods require real testing, not just more prompts. | Removes redundant Cook calls where fully specified; planning calls retain quotas/bounds. Review and method maintenance remain ongoing costs. |

The present stew supplies exact stages, ingredient IDs and rendering. A deterministic timing profile is the smallest useful experiment after appropriate physical timing/yield review. Do not infer that a schema-valid mocked 40-minute profile is ready to ship. Keep all provenance, stock, restrictions, servings and equipment checks even if the provider request is removed.

Proposed method definition: ID/version/review status; supported ingredient roles and explicit forms; compatible quantity dimensions/ranges; household bounds; equipment; ordered stages; ingredient-use accounting; heat/hydration/timing profiles; doneness/stop guidance; and fixture/physical-review evidence. Separate food-specific parameters from reusable technique stages. Each stage must add measured ingredients once while later references do not double-count. User instructions remain natural language generated from reviewed templates, not literal action codes.

Small initial engineering coverage: (1) current cooked-legume vegetable stew, (2) cooked-legume/vegetable skillet filling, (3) egg/vegetable scramble or omelet. These are proposed distinct methods, not approved recipes or professional validation. Confirm actual menu usefulness and practical yields before shipping; require physical cooking tests for each applicable form/quantity/equipment range. Dry grains, raw protein, ambiguous canned/drained states and unsupported equipment remain blocked until product-specific hydration/time/doneness guidance is adequately reviewed. Existing production allergy restriction stays in place; this is not PR9 activation.

## C. One Plan-to-Cook capability contract

Use one server-side resolveCookingCapability-style contract over the validated meal: exact ingredients/forms/quantities, servings, restrictions, equipment and total available time. Return Supported(method/version/bindings), Needs clarification, Idea only or Blocked with a useful reason. Client flags do not establish support.

Apply it at planning validation, selected-plan stock confirmation, replacements, saved-version handling, Shop requirement derivation and Cook/cache reads. A confirmed Cook-ready result must still resolve the same supported method/version later; incompatible upgrades cannot silently reinterpret saved meals. Unknown ingredient data, changed quantities or missing water cannot be hidden in descriptions, sides or instructions. Preserve original and current dietary guards.

Four of six measured replay dinners use dry rice and lack current supported methods; only two pass current eligibility. The ragout has not had a new live/physical cook test. Do not produce repetitive stews or force seven meals just to meet coverage. Pantry Only can honestly offer fewer feasible options. IMP-006 permits useful exploratory ideas only with conspicuous unverified labels, selected-meal quantity/form questions and deterministic confirmation before any purchase-free/Cook-ready claim. New generation/quota semantics need owner approval.

## D. Independent release sequence

| Slice | Dependencies | Can ship independently? / gate |
|---|---|---|
| 0. Household/settings continuity | UX-01; current draft/profile merge and deliberate override semantics | Separate urgent correctness fix on main; no need to wait for method-library redesign. |
| A. Free active-plan recovery and stock-state clarity | Owner-scoped snapshot transport, local persistence hook, Shop missing/stale state, current-vs-historical distinction | Potentially yes after extracting a focused patch and tests; preserve Free/Plus cloud policy. Not simply cherry-picking entire shared app files. |
| B. Measured Pantry Only contract/forms | Request inventory types/metadata, prompt, deterministic cumulative quantities, clear errors; coordinate A | Can improve engineering validation independently, but not market a complete Cook-ready experience without C/D. Never reopen client-flag downgrade. |
| C. Durable recipe compatibility | Owner/version signatures or approved durable lookup, saved JSON, legacy ordinary/Vault tests, key rotation | Required before applying global recipe/cache provenance restrictions to existing saved content. Migration only if separately justified/approved. |
| D. Method library and shared capability | C plus explicit forms/stock/servings/equipment/time; physical review | Required for a coherent confirmed Pantry Only Plan → Cook release. Preserve blocked unsupported techniques. |
| E. UX refinement | Approved prototypes for navigation, ideas/confirmation, meal cards, save-copy semantics | Incremental independent UI work where state/security contracts are stable; no need to bundle all into PR18. |

Recommended order: urgent 0 and accessible confirmation fix; review/extract A; establish C; integrate B+D into a coherent measured/Cook contract; prototype E alongside that work. B may be prepared sooner, but completing it alone does not resolve Cook readiness. All extraction must be reviewed against main with focused regressions for ordinary saved recipes, account switching, quotas and inventory state. No branches were split or application changes implemented by this audit.

**PR18 recommendation: keep draft and unmerged.** Its verified recovery work is worth retaining; the entire branch is not release-ready while UX-02/03 remain. Local real-provider success is not hosted queue/Auth/RLS verification or physical cooking safety.
