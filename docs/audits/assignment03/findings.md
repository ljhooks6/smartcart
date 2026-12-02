# Prioritized findings

Audit date: December 2, 2026, America/Chicago. Recommendations only; implementation requires owner approval. Priority names are Critical, High, Medium and Low; Critical means P0 for sequencing. Severity reflects customer consequence, not a claim of an exploited vulnerability. All observations use synthetic local data.

The top ten are UX-01 through UX-10, in order. UX-02/03 are draft release dependencies; UX-01 is the first correctness priority independently of PR18. Additional quick wins follow.

## UX-01 — Household settings do not reliably reach the active planning draft

- **Evidence/confidence:** Confirmed: rendered synthetic handoff plus exact source-merge reproduction; shared main/draft.
- **Severity / priority / complexity:** Critical / Critical / Medium.
- **Beneficiaries:** Both.
- **Current behavior and reproducible evidence:** Setup → Review; S08–S09, restriction-handoff-review.txt, handoff-reproduction.json. Newly entered Milk allergy is absent in Review; the pre-existing blank draft wins over serialized household defaults. No generation was submitted from that state.
- **Recommendation:** Make the handoff revision-aware. Reconcile newly saved household restrictions before Review/submission, preserve intentional weekly choices, and expose unresolved conflicts rather than silently choosing an empty draft. Keep server dietary enforcement.
- **Customer benefit:** Users can trust that their latest meaningful settings are actually being used.
- **Dependencies / risks:** Requires a separate correctness fix with draft/profile/active-state and server-boundary tests. Never overwrite intentional saved preferences indiscriminately or globally relax restrictions. Metadata persistence was mocked; hosted bypass is not demonstrated.
- **Ongoing costs:** No new paid service; ongoing state-transition regression maintenance.
- **Acceptance criteria:** Fresh/returning accounts, old blank drafts, changed restrictions, cleared ordinary preferences and malformed data all produce an accurate Review/request. A genuine new restriction cannot disappear during handoff.

## UX-02 — Saved Cook access depends on temporary generation-job retention

- **Evidence/confidence:** Confirmed in draft code and prior 02J review; not a released regression.
- **Severity / priority / complexity:** High / High / High.
- **Beneficiaries:** Both.
- **Current behavior and reproducible evidence:** lib/recipe-provenance.ts requires a completed job within 30 days for ordinary and Pantry Only meals, even cached/Vault recipes; newest-100 fallback also excludes some legacy contexts.
- **Recommendation:** Introduce durable, owner-bound versioned provenance; preserve readable legitimate legacy content without auto-certifying it. See architecture.md.
- **Customer benefit:** Saved recipes remain useful beyond job cleanup and preserve original restrictions.
- **Dependencies / risks:** Release blocker for PR18 as a whole. Signing/key lifecycle, saved JSON compatibility and legacy handling need approval; a migration only if existing JSON cannot support the contract. Do not remove verification as a shortcut.
- **Ongoing costs:** Small additional recipe metadata and key/review maintenance; no new service required in the smallest design.
- **Acceptance criteria:** Recipes still open after job expiry/deletion; wrong owner, altered forms/amounts/restrictions and stale cache fail; legacy content stays readable and clearly unverified.

## UX-03 — Planning and Cook advertise different capability coverage

- **Evidence/confidence:** Confirmed draft limitation: 4 of 6 clarified replay dinners lack a supported Cook method.
- **Severity / priority / complexity:** High / High / High.
- **Beneficiaries:** Both.
- **Current behavior and reproducible evidence:** 02J preserved replay/method eligibility; S20 supported mocked recipe. One real stew succeeded previously; this is not broad Cook coverage.
- **Recommendation:** Use a shared method-capability resolver in planning, selection, replacement, cache and Cook. Clearly separate unsupported ideas from confirmed Cook-ready plans.
- **Customer benefit:** Users can cook the meals they deliberately confirm without a late dead end.
- **Dependencies / risks:** Versioned method library, physical technique/yield review and durable provenance. Avoid repetitive menus merely to satisfy a count. Unsupported food forms remain blocked.
- **Ongoing costs:** Ongoing method development, physical testing and reference maintenance; covered deterministic methods can avoid a Cook provider call.
- **Acceptance criteria:** Every confirmed Cook-ready meal resolves the same supported version at Plan and Cook. Unsupported ideas are labelled before selection and never called purchase-free/verified.

## UX-04 — Confirmation overlay leaves keyboard focus in the background

- **Evidence/confidence:** Confirmed keyboard/AX and source; shared main/draft.
- **Severity / priority / complexity:** High / High / Low.
- **Beneficiaries:** Both.
- **Current behavior and reproducible evidence:** S16; vault-reminder-keyboard.txt. Opening Save reminder leaves focus on background Save; Tab moves to background Show Details. SmartCartFeedback uses plain fixed divs.
- **Recommendation:** Reuse one accessible dialog primitive with label/description, appropriate initial focus, focus containment, Escape/cancel and focus restoration.
- **Customer benefit:** Keyboard and screen-reader users can understand and control consequential actions.
- **Dependencies / risks:** Cover every confirmation variant, opt-out checkbox and destructive action. No permission or data-model changes required.
- **Ongoing costs:** No paid service; accessibility regression maintenance.
- **Acceptance criteria:** Background is inert to keyboard while modal is open; assistive technology announces it; Escape/cancel restores trigger; mobile actions stay reachable.

## UX-05 — Task navigation changes into a long document at tablet/desktop widths

- **Evidence/confidence:** Confirmed rendering; proposed Today home benefit is a hypothesis.
- **Severity / priority / complexity:** Medium / High / High.
- **Beneficiaries:** Both.
- **Current behavior and reproducible evidence:** S11 at 768px shows the hero instead of the selected Shop task; S22 at 1440px. Mobile and desktop pantry queries are separate component state.
- **Recommendation:** Keep one task model and shared state at all widths. Prototype a Today hub with Continue cooking, Tonight, Week and Shop; use desktop width for useful context, not every form.
- **Customer benefit:** Less scrolling, lost context and repeated searching.
- **Dependencies / risks:** Figma prototype/usability review before changing navigation. Preserve deep links, active task, current edits, browser back and keyboard order; avoid a wholesale rebrand.
- **Ongoing costs:** No new paid service/AI requirement; responsive navigation and state maintenance.
- **Acceptance criteria:** Switching 390↔768↔1440 preserves selected task/query/edit. The chosen task is visible immediately. Owner review confirms clearer starting actions.

## UX-06 — Pantry discovery asks for certainty before users know what they want

- **Evidence/confidence:** Confirmed measurement/all-suggestions contract; reduced friction is a product hypothesis.
- **Severity / priority / complexity:** Medium / High / High.
- **Beneficiaries:** Both.
- **Current behavior and reproducible evidence:** IMP-006; prior measured six-dinner run and source stock ledger. All suggestions compete for available stock, although users may regard them as alternatives.
- **Recommendation:** Prototype ideas first, then ask amounts/forms only for ingredients in selected meals. Validate the combined selection before confirming a stock-feasible plan.
- **Customer benefit:** Useful meal discovery without measuring the whole kitchen first.
- **Dependencies / risks:** Owner decisions on quota semantics and labels; mandatory dietary checks, server validation and no anonymous paid AI. No implication that unknown amounts suffice.
- **Ongoing costs:** Potential extra generation costs only if a new generation stage is chosen; prefer reusing ideas/results and deterministic validation.
- **Acceptance criteria:** Ideas are visibly unverified; selecting two meals checks their cumulative stock once. Unknown quantities/forms block confirmation, not honest exploration. Ordinary seven-dinner behavior is preserved.

## UX-07 — Save to Vault means remove from the active plan

- **Evidence/confidence:** Confirmed interface/source; audit write completion limited by fixture.
- **Severity / priority / complexity:** Medium / High / Medium.
- **Beneficiaries:** Both.
- **Current behavior and reproducible evidence:** S16 explicitly says saving removes the meal; Week describes saved favorites. The audited insert failed in the local array-body fixture, not the application.
- **Recommendation:** Separate Save a copy from Move/remove. Keep the current meal unless an explicit move is chosen; preserve limits, ownership and duplicate prevention.
- **Customer benefit:** Saving a favorite does not unexpectedly change the week or groceries.
- **Dependencies / risks:** Owner approval of changed action semantics, entitlement/idempotency tests and atomic failure behavior. Preserve existing content; no automatic migration is proposed.
- **Ongoing costs:** Small saved-copy storage and regression costs; no new service assumed.
- **Acceptance criteria:** Save copy leaves schedule/groceries unchanged; move is explicit; failure preserves the original; repeated action does not consume duplicate Vault capacity.

## UX-08 — Meal cards make comparison harder than necessary

- **Evidence/confidence:** Confirmed sparse card metadata/long titles; proposed conversion benefit unmeasured.
- **Severity / priority / complexity:** Medium / Medium / Medium.
- **Beneficiaries:** Both.
- **Current behavior and reproducible evidence:** S10, prior six-dinner titles, IMP-008. Title/servings are visible; description requires expansion; per-meal time/equipment are not prominent.
- **Recommendation:** Show a concise dish title, short grounded description, servings, existing time/equipment and truthful method status. Keep canonical forms/quantities in details/provenance.
- **Customer benefit:** Faster, more appetizing meal selection with fewer expansions.
- **Dependencies / risks:** Display formatting must not change identity/cache hashes or invent ingredients. Never imply allergen safety or supported Cook coverage.
- **Ongoing costs:** No new paid imagery/AI required; optional photos would require a separate licensing/cost decision.
- **Acceptance criteria:** Titles remain grounded; cards expose supported existing metadata without expansion; long names wrap at 320px; exact forms remain available.

## UX-09 — Pantry save/reconfirmation status is separated from the edit

- **Evidence/confidence:** Confirmed Plus mocked save/reload and draft recovery UI.
- **Severity / priority / complexity:** Medium / Medium / Medium.
- **Beneficiaries:** Both, with Plus-only cloud memory.
- **Current behavior and reproducible evidence:** S18/S23/S24; Plus Milk edited to 2 cups, then Cook → Save Week, reload preserved it. Free Carrots stayed 7 while Plus stayed 8. Raw ISO timestamp and duplicated reminders increase reading.
- **Recommendation:** Show current-device/cloud save state near the edit, human-readable snapshot age and one contextual reconfirmation action. Keep historical generation stock separate.
- **Customer benefit:** Users know what was saved and what still needs checking.
- **Dependencies / risks:** Retain IMP-007 policy. Any automatic sync needs owner/race/idempotency review; no Free cloud pantry entitlement. Stale stock must not become silently sufficient.
- **Ongoing costs:** Existing local/cloud storage only unless separately approved; save-status testing maintenance.
- **Acceptance criteria:** Save/failure/unsynced states are explicit near edits; reload retains current edits; no cross-owner data; stale/missing stock requests confirmation, not invented purchases.

## UX-10 — Completed kitchen preferences have no clear editing route

- **Evidence/confidence:** Confirmed UI and completed-onboarding redirect; shared main/draft.
- **Severity / priority / complexity:** Medium / Medium / Medium.
- **Beneficiaries:** Both.
- **Current behavior and reproducible evidence:** S21; Account offers preferred name, account switch, sign-out/install. Completed /account/onboarding redirects to planner.
- **Recommendation:** Provide an explicit Edit kitchen preferences path with review of how changes affect the current draft.
- **Customer benefit:** Preferences can evolve without resetting accounts or recreating plans.
- **Dependencies / risks:** Depends on UX-01 handoff design and clear distinction between household defaults and this-week overrides. Preserve meaningful restrictions and owner checks.
- **Ongoing costs:** No paid service; settings migration/compatibility tests if data shape later changes.
- **Acceptance criteria:** Completed users can inspect/edit their own settings; new restrictions reach Review; existing weekly overrides require explicit reconciliation.

## UX-11 — Preparation clarification occurs after quantity receives focus

- **Evidence/confidence:** Confirmed candidate pantry editor behavior.
- **Severity / priority / complexity:** Low / Medium / Low.
- **Beneficiaries:** Both.
- **Current behavior and reproducible evidence:** S25: adding Rice focuses Quantity although choosing dry/cooked form then clears it.
- **Recommendation:** Focus required preparation form first; explain why before asking a compatible amount. Show a small set of useful units while retaining explicit alternatives.
- **Customer benefit:** Avoids entering quantities twice and reduces raw/cooked mistakes.
- **Dependencies / risks:** Preserve conservative form-change reset, quantity dimensions and no inferred yields/density/package size.
- **Ongoing costs:** No new paid service; focused keyboard/quantity tests.
- **Acceptance criteria:** Ambiguous Rice/Beans/Chickpeas focus clarification first; confirmed form persists; quantity is never silently converted across forms.

## UX-12 — Shopping estimates repeat uncertainty on every row

- **Evidence/confidence:** Confirmed rendered ordinary shopping list.
- **Severity / priority / complexity:** Low / Medium / Low.
- **Beneficiaries:** Both.
- **Current behavior and reproducible evidence:** S11 AX, S13. Duplicate estimate-unavailable/package-size explanations accompany tiny seasoning needs. Aggregated carrots 3 each, garlic 4 cloves, oil 2 tbsp and salt 0.75 tsp were correct.
- **Recommendation:** Use a clear list-level pricing legend and concise per-row package action/detail. Offer an explicit staple check instead of assuming water/oil/salt are owned.
- **Customer benefit:** A shorter list while preserving honest quantities and price uncertainty.
- **Dependencies / risks:** Never replace missing prices with invented totals or assume packages/stock. Preserve manual extras/checkmarks and required-meal breakdown.
- **Ongoing costs:** No paid price API proposed; copy/component tests.
- **Acceptance criteria:** No duplicated price warning per row; quantities and checkoffs unchanged; uncertain package costs remain explicitly unavailable.

## UX-13 — Selection progress is scattered across Meals and Week

- **Evidence/confidence:** Confirmed selection stays in Meals; no forced Cook navigation defect.
- **Severity / priority / complexity:** Low / Medium / Medium.
- **Beneficiaries:** Both.
- **Current behavior and reproducible evidence:** Second meal required Add → Tuesday → Confirm; selected option disappears from the remaining list. S14 exposes occupied names and explicit swaps correctly.
- **Recommendation:** Prototype a compact selected-meal summary and optional batch scheduling. Keep deliberate move/swap/remove and a flexible unscheduled state.
- **Customer benefit:** Users can choose dinners without losing track or repeatedly visiting Week.
- **Dependencies / risks:** Preserve seven-day uniqueness, meal identity, shopping recalculation and zero-AI rescheduling. Sticky dialog actions must not obscure content.
- **Ongoing costs:** No provider request required; schedule/state tests.
- **Acceptance criteria:** Selection count and names remain visible; swap requires consent; keyboard/mobile footer reachable; schedule survives reload unchanged.

## UX-14 — Welcome, recovery and policy copy dominate the active task

- **Evidence/confidence:** Confirmed rendered clutter; wording benefit hypothesis.
- **Severity / priority / complexity:** Low / Medium / Low.
- **Beneficiaries:** Both.
- **Current behavior and reproducible evidence:** S07/S18/S23: fresh account sees Welcome back; global and Week stock prompts overlap; pantry falls below repeated notices. S03/S04 have substantial policy text before fields.
- **Recommendation:** Use state-specific welcome text, concise primary instructions and progressive supporting detail. Keep safety notice links and actionable conflicts visible.
- **Customer benefit:** Lower reading burden without hiding important conditions.
- **Dependencies / risks:** Coordinate IMP-001; privacy/consent/safety review of copy. Never collapse a detected conflict or imply disclaimers replace enforcement.
- **Ongoing costs:** No new service; copy and accessibility maintenance.
- **Acceptance criteria:** First-time/returning copy is accurate; one stock action per task; all mandatory consent and full safety links remain available.

## UX-15 — Vault empty-state vocabulary does not guide the next action

- **Evidence/confidence:** Confirmed rendered empty state.
- **Severity / priority / complexity:** Low / Low / Low.
- **Beneficiaries:** Both.
- **Current behavior and reproducible evidence:** S17: Close Recipe Vault on a normal navigation page and an upsell before a useful saved meal. Vault save persistence itself was not retested successfully due to the mock adapter.
- **Recommendation:** Use consistent Saved recipes/Vault terminology and a direct Choose meals action; explain value before tier limits.
- **Customer benefit:** Clearer recovery from an empty area.
- **Dependencies / risks:** Preserve Free ten-recipe cap and current Plus policy; no billing activation.
- **Ongoing costs:** No service cost; small copy/navigation tests.
- **Acceptance criteria:** Empty state links to Meals; no misleading modal-close action; limits remain accurate and no account upgrade is performed.

## UX-16 — Roadmap tier description still advertises paused breakfast/lunch

- **Evidence/confidence:** Confirmed documentation mismatch, not an enabled UI defect.
- **Severity / priority / complexity:** Low / Low / Low.
- **Beneficiaries:** Both.
- **Current behavior and reproducible evidence:** docs/product-roadmap.md Current tier direction says optional breakfast/lunch; production policy/server/UI pause is preserved.
- **Recommendation:** Correct the future roadmap wording in a separately approved documentation update; distinguish planned from available.
- **Customer benefit:** Avoids contradictory expectations for future contributors and product copy.
- **Dependencies / risks:** Owner review of roadmap; audit does not amend approved roadmap.
- **Ongoing costs:** No ongoing paid cost.
- **Acceptance criteria:** Roadmap availability claims match the active breakfast/lunch pause; historical saved meals remain intact.
