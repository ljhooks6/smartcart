# Improvement backlog

Recommendations found during normal development. These are **not approved work** and do not amend the product roadmap. The owner decides what to approve and prioritize. Record evidence, affected tiers, complexity, priority, dependencies, risks and ongoing costs; distinguish confirmed issues from hypotheses. Avoid repeating previously recorded findings.

## IMP-001 — Consolidate repeated general safety guidance in Plan

- **Status:** Proposed; awaiting owner consideration. Not implemented in PR #8.
- **Evidence / confidence:** Confirmed in the rendered full application at 320px and 390px during PR #8 notice testing. Plan contains a compact dietary summary, the planning restriction notice and the general explanation inside Dietary settings. Their general cautions overlap. A detected ingredient conflict is useful distinct information and should remain prominent.
- **Problem / opportunity:** Several similar paragraphs add scrolling and can make important warnings harder to distinguish from routine guidance on a phone.
- **Recommendation / user benefit:** Review the general copy as one compact planning notice, with an accessible disclosure for supporting detail and an always-visible link to the complete safety notice. Keep current restrictions, the instruction not to remove genuine restrictions, and any detected ingredient conflict immediately visible. This could reduce repetition while making actionable warnings easier to identify.
- **Implementation complexity:** Low.
- **Priority:** Low; an optional usability improvement after the global-notice placement correction.
- **Beneficiaries:** Both Free and Plus.
- **Dependencies:** Owner approval of the copy/interaction; review against the existing safety notice; mobile, keyboard and screen-reader validation.
- **Risks:** Collapsing essential information could reduce safety awareness. Never hide detected conflicts or imply that a disclaimer replaces server enforcement. The production allergy restriction must remain unchanged.
- **Potential ongoing costs:** No new paid service, AI calls or storage. Minor copy, accessibility and regression-test maintenance.

No unrelated enhancement is authorized by this document.

## IMP-010 — Atomic concurrent household-settings saves

- **Status:** Proposed; awaiting owner consideration. Not implemented in Assignment 04.
- **Evidence / confidence:** Confirmed architectural limitation: existing preferences live in owner-controlled Supabase Auth metadata. Content-revision checks reject an already stale edit, but the metadata update API provides no application-level atomic compare-and-swap condition. Two simultaneous reviewed writes can race. This is not evidence of an observed production overwrite.
- **Problem / opportunity:** Two devices saving kitchen restrictions at the same instant could each pass the initial revision check and the last write would win.
- **Recommendation / user benefit:** If multi-device concurrent editing warrants it, use a versioned owner-scoped settings record with an atomic conditional update and explicit conflict recovery. Preserve existing meaningful restrictions during migration; never treat a revision as an authorization token. This would close the remaining concurrent-write gap.
- **Implementation complexity:** Medium. **Priority:** Medium. **Beneficiaries:** Both Free and Plus.
- **Dependencies:** Owner approval of the storage design and any migration; compatibility with existing Auth metadata, current-generation checks, account isolation, deletion/export and backups.
- **Risks:** A rushed dual-source transition could restore stale settings or erase restrictions. An immutable medical-history store is not implied and would need separate privacy review.
- **Potential ongoing costs:** No new paid service or AI calls required; small per-account database storage and ongoing conflict/security regression maintenance.

## IMP-005 — Review grocery identity aliases separately from search discovery

- **Status:** Proposed; awaiting owner consideration. Not implemented in PR #11.
- **Evidence / confidence:** Confirmed by focused code tests: search can find an existing Bicarb entry using Baking soda, while the unchanged grocery `ingredientKey` produces different keys for those stored names. A search alias alone does not authorize a grocery equivalence or stock conversion.
- **Problem / opportunity:** Some alternate pantry labels can be discoverable in the picker but still fail to offset a recipe requirement bearing another name.
- **Recommendation / user benefit:** Separately review a small, explicit set of true ingredient-identity aliases, then reconcile recipe/pantry matches conservatively while preserving existing stored names, quantity dimensions and user review of ambiguous formulations. This could reduce avoidable shopping duplicates.
- **Implementation complexity:** Medium. **Priority:** Medium. **Beneficiaries:** Both Free and Plus.
- **Dependencies:** Owner approval; reviewed equivalence data; compatibility tests for stored grocery keys, shopping marks, owner isolation, quantities and dietary qualifiers.
- **Risks:** Broad synonym merging could conflate formulations, fresh/dried forms or uncertain package contents. Search ranking must never establish allergen safety or authorize substitutions.
- **Potential ongoing costs:** No paid API required; ongoing alias curation and regression maintenance. Any storage migration would require separate review and approval.

## IMP-004 — Reconcile measured pantry stock after cooking

- **Status:** Implemented in the Assignment 18 draft and rehearsed in Assignment 19. Release approvals are tracked in the release register.
- **Evidence / confidence:** Confirmed during the quantity-accounting work: “Cooked It” removes a meal from This Week but does not measure what was actually used or update physical pantry inventory. Automatic deduction would also be unreliable when users change portions, substitute ingredients or skip cooking steps.
- **Problem / opportunity:** A quantity snapshot can become stale after cooking, producing an understated shortage for a later plan unless the user updates it.
- **Recommendation / user benefit:** Offer an optional, editable “Review pantry used” step after cooking. Show proposed compatible deductions once, require confirmation, and allow correction/undo. Never infer consumption merely from opening a recipe or regenerating a grocery list. This would help keep later shopping requirements accurate.
- **Implementation complexity:** Medium.
- **Priority:** Medium.
- **Beneficiaries:** Both tiers for current-session pantry use; Plus for persistent inventory.
- **Dependencies:** Owner approval; stable quantity model; idempotent owner-scoped consumption records and concurrency review before persistent updates. The current work explicitly tells users to update their snapshot after cooking.
- **Risks:** Incorrect automatic deductions, double consumption, stale cross-device quantities and accidental inventory loss. Existing food/dietary checks must not be replaced by inventory estimates.
- **Potential ongoing costs:** No paid ingredient API required. Possible small database/storage cost and continued conversion/undo regression maintenance.

## Retained redesign backlog

- **IMP-006 — Exploratory Pantry Ideas.** Keep exploratory suggestions separate from measured, Cook-ready planning. Approximate sufficiency remains deferred.
- **IMP-007 — Free pantry recovery.** Same-device active-plan recovery and remeasurement are implemented in the integrated draft. Cross-device memory remains a Plus entitlement.
- **IMP-008 — Ingredient-grounded meal presentation.** Review presentation density and copy separately from measured ingredient or cooking validation.
- **IMP-009 — Expand reviewed cooking methods.** Retain deterministic coverage limits. Physical cooking and review remain prerequisites for asserting practical quality.
- Defer leftover calendar allocations, arbitrary in-place scaling, expanded breakfast and lunch generation, seven active dinners and an independent Vault copy action. Keep the existing five-dinner limit, seven visible days and Sweet Treats behavior.
