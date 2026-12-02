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

- **Status:** Proposed; awaiting owner consideration. Not implemented in this workstream.
- **Evidence / confidence:** Confirmed during the quantity-accounting work: “Cooked It” removes a meal from This Week but does not measure what was actually used or update physical pantry inventory. Automatic deduction would also be unreliable when users change portions, substitute ingredients or skip cooking steps.
- **Problem / opportunity:** A quantity snapshot can become stale after cooking, producing an understated shortage for a later plan unless the user updates it.
- **Recommendation / user benefit:** Offer an optional, editable “Review pantry used” step after cooking. Show proposed compatible deductions once, require confirmation, and allow correction/undo. Never infer consumption merely from opening a recipe or regenerating a grocery list. This would help keep later shopping requirements accurate.
- **Implementation complexity:** Medium.
- **Priority:** Medium.
- **Beneficiaries:** Both tiers for current-session pantry use; Plus for persistent inventory.
- **Dependencies:** Owner approval; stable quantity model; idempotent owner-scoped consumption records and concurrency review before persistent updates. The current work explicitly tells users to update their snapshot after cooking.
- **Risks:** Incorrect automatic deductions, double consumption, stale cross-device quantities and accidental inventory loss. Existing food/dietary checks must not be replaced by inventory estimates.
- **Potential ongoing costs:** No paid ingredient API required. Possible small database/storage cost and continued conversion/undo regression maintenance.


## Assignment 03 — Product experience review

The [December 2, 2026 audit](audits/assignment03/README.md) records ten review passes, thirty actual synthetic-local screenshots, current/proposed journeys and sixteen prioritized findings. These are recommendations, not approved implementation or roadmap changes. The [detailed findings](audits/assignment03/findings.md) provide acceptance criteria, tier effects, dependencies and ongoing costs. PR18 remains draft; the audit is published independently.

### Retained proposals from draft PR18

These identifiers are retained, not renumbered or newly approved. Detailed historical evidence remains pinned to [PR18's reviewed documentation](https://github.com/ljhooks6/smartcart/tree/5a46734638c0f8a5c0e5e732539f06c23aee2a9c/docs). Reconcile the full entries if that draft is later integrated; do not treat their presence here as a release.

## IMP-006 — Separate pantry exploration from stock-confirmed planning

- **Status/confidence:** Proposed, not implemented. Measured quantities and cumulative allocation across all suggestions are confirmed; lower first-use friction is an unmeasured product hypothesis.
- **Recommendation/benefit:** Label exploratory ideas as unverified; ask for forms/amounts for selected meals, then validate their combined stock before confirming. Less up-front measuring without assuming sufficiency.
- **Complexity / priority / tiers:** High / High / Both. Plus-only cloud pantry remains distinct.
- **Dependencies/risks/costs:** Owner-approved labels and generation/quota semantics, dietary guards, selected-plan accounting and method capability. Unknown stock must not become safe/sufficient; additional AI stages could cost more and are not approved. See UX-06 and the architecture report.

## IMP-007 — Preserve a usable Free Pantry Only plan after reload

- **Status/confidence:** Owner-approved policy, implemented only in draft PR18; previous local recovery tests and this audit reused. Not production-released.
- **Recommendation/benefit:** Retain owner-scoped current-device active-plan quantities, historical snapshot/timestamp and explicit reconfirmation, separate from current edits. Avoid an unexplained purchase list after reload.
- **Complexity / priority / tiers:** Medium / High / Primarily Free; consistent state also benefits Plus.
- **Dependencies/risks/costs:** Account-switch/sign-out/reset/storage-failure/expiry tests, snapshot transport and conservative Shop handling. No Free cloud pantry entitlement, no stale-stock sufficiency or cross-owner cache reuse. Small local storage/maintenance; no paid service required. See UX-09 and release slice A.

## IMP-008 — Shorten ingredient-grounded meal display titles

- **Status/confidence:** Proposed. Long preparation-form titles are confirmed; improved scanability needs usability review.
- **Recommendation/benefit:** Grounded concise display titles and useful meal metadata, while exact forms/amounts remain in details and authoritative recipe identity.
- **Complexity / priority / tiers:** Low to Medium / Medium within the broader decision-card work / Both. Earlier standalone title priority was Low; audit raises the combined comparison opportunity, not an implementation commitment.
- **Dependencies/risks/costs:** Separate display text from canonical IDs/cache/signatures; never add title-only ingredients or imply unsupported safety. No paid imagery/AI service needed. See UX-08.

## IMP-009 — Expand and test explicit Pantry Only cooking methods

- **Status/confidence:** Proposed broader library; one bounded candidate method exists in PR18. Two of six replay dinners meet current eligibility; four remain unsupported. One local real-provider stew passed, not broad/physical Cook validation.
- **Recommendation/benefit:** Versioned reviewed methods and a shared Plan-to-Cook capability contract. Avoid redundant AI requests where stages/rendering are already fixed; improve useful coverage without fake variety.
- **Complexity / priority / tiers:** High / High / Both.
- **Dependencies/risks/costs:** Durable provenance, explicit forms, physical timing/yield review and original/current dietary guards. Overgeneralized methods could mislead users. Ongoing method curation/physical review; external costs require separate approval. See UX-03 and the architecture report. PR9 is untouched.

## IMP-010 — Reconcile household settings with an existing planning draft

- **Status/confidence:** New confirmed issue in main and draft: old draft values replace new household defaults. Rendered synthetic Review omitted a newly entered Milk allergy; exact source-merge reproduction confirms the failure mechanism. No restricted generation or hosted bypass was tested.
- **Recommendation/benefit:** Revision-aware reconciliation and accurate Review/request settings; preserve meaningful restrictions and deliberate weekly overrides. Users can trust their latest saved settings.
- **Complexity / priority / tiers:** Medium / Critical / Both.
- **Dependencies/risks/costs:** Focused profile/draft/current-state/server-boundary tests and completed-settings editing. Never discard saved dietary data or globally relax validation. No new paid service, continued regression maintenance. See UX-01/10.

## IMP-011 — Use accessible confirmation dialogs consistently

- **Status/confidence:** New confirmed keyboard/source defect: Vault reminder leaves focus in the background and Tab reaches background controls. Shared confirmation overlay lacks dialog/focus semantics.
- **Recommendation/benefit:** Reuse a labelled, focus-contained dialog with appropriate Escape/cancel/restore behavior and reachable mobile actions.
- **Complexity / priority / tiers:** Low / High / Both.
- **Dependencies/risks/costs:** All reminder/destructive variants, keyboard and actual screen-reader checks. Preserve explicit confirmation and opt-out policy. No paid service; a11y regression maintenance. See UX-04.

## IMP-012 — Keep task navigation consistent across screen sizes

- **Status/confidence:** New confirmed context loss at 768px: selected task gives way to long workspace/hero; mobile/desktop pantry queries have separate UI state. A Today home improving completion is a hypothesis.
- **Recommendation/benefit:** Prototype one task model with direct Tonight/Week/Shop/Continue actions, shared current state and useful desktop context.
- **Complexity / priority / tiers:** High / High / Both.
- **Dependencies/risks/costs:** Figma/owner review, deep links/back/focus/state preservation; avoid a wholesale redesign. No new paid service or AI required, continued responsive-state testing. See UX-05 and Assignment04.

## IMP-013 — Distinguish saving a favorite from moving a dinner

- **Status/confidence:** New confirmed semantic mismatch: Save to Vault removes the active meal, despite favorites framing. Successful write was limited by the audit's mock adapter; that failure is not a production defect.
- **Recommendation/benefit:** Explicit Save copy versus Move/remove so favorites do not unexpectedly alter schedules/groceries.
- **Complexity / priority / tiers:** Medium / High / Both.
- **Dependencies/risks/costs:** Owner product decision, capacity/idempotency/atomicity tests, preserved existing records. Possible small saved-copy storage and maintenance, no new service assumed. See UX-07.

## IMP-014 — Make saved-recipe provenance durable beyond job retention

- **Status/confidence:** New confirmed draft release blocker: all recipe/cache modes depend on jobs created within 30 days; indefinite ordinary/Vault Cook availability can regress.
- **Recommendation/benefit:** Compact owner-bound signed/versioned proof in existing recipe JSON where feasible; preserve readable legacy content without automatic certification. See the durable-provenance proposal.
- **Complexity / priority / tiers:** High / High / Both.
- **Dependencies/risks/costs:** Key rotation/recovery, original/current restrictions, replacement/cache versions, legacy compatibility. Any necessary migration or hosted signing-secret change requires separate approval. Added metadata/key maintenance; avoid full Free pantry cloud snapshots. See UX-02 and architecture.md.

Additional lower-cost findings (preparation-first focus, concise price uncertainty, accurate welcome/snapshot copy and Vault empty state) are tracked once in the detailed audit rather than duplicated as unrelated implementation commitments.
