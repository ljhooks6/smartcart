# Assignment 03 — MealCaddie product experience audit

December 2, 2026 · read-only audit and proposed direction, not an implementation approval.

The core opportunity is to help users choose and complete a task with less setup and navigation. The compact pantry picker, explicit scheduling and Store Mode are useful foundations. The next phase should preserve them while making current settings, chosen dinners, saved state and cooking readiness easier to understand.

**First fix:** an old planning draft can replace newly saved household settings, including a meaningful restriction. **Do not release PR18 as a whole yet:** the temporary provenance dependency can disable old ordinary/Vault Cook access, and four of six clarified replay dinners lack supported Cook instructions. A successful stew is narrower evidence. No functionality was changed by this audit.

## Deliverables

- [Prioritized findings and measurable acceptance criteria](findings.md), also [CSV](findings.csv).
- [Customer journeys and action counts](journeys.md).
- [Annotated screenshot inventory](screenshots.md), [local gallery](gallery.html).
- [Durable provenance, method library and release sequencing](architecture.md).
- [Assignment 04, navigation and design-system direction](assignment04.md).

## Baselines and evidence boundaries

| Baseline | Revision / treatment |
|---|---|
| Released main | `b72f8656b81516a68cfa30a98d48a03ba8436ab3`, independently confirmed remote and fetched once |
| Draft PR18 | `5a46734638c0f8a5c0e5e732539f06c23aee2a9c`, tested application `6d901c8aa9205e28627b071c705b24a630f86628` |
| Actual UI audit | Existing compiled candidate, normal Chrome, local mock Auth/REST/dispatcher/AI; synthetic Free, Plus, returning, fresh, denied and guest personas |
| Prior real-provider evidence | [Assignment 02J](https://github.com/ljhooks6/smartcart/blob/5a46734638c0f8a5c0e5e732539f06c23aee2a9c/docs/assignment02j-cook-retest.md): 0 planning / 1 recipe attempt, 643 input + 230 output tokens, estimated $0.0001793 ex tax; retained, not rerun |

Shared released behavior was checked by focused source comparison against main; candidate-only features are explicitly labelled. This was not a separately rebuilt/rendered main application or a production audit. No production connections, real Auth submissions, emails, registrations or applications occurred. Three loopback mock responses were used: one ordinary plan and two recipe responses. They are UI fixtures, not independent model-quality evidence.

The local application form lacks a compiled Turnstile key and cannot submit: **fixture limitation**, not a reported production outage. A Vault write hit the adapter's array-body owner check: **fixture limitation**, not a product persistence defect. An old Plus fixture cache lacked fresh-lab provenance: **fixture legacy state**, not proof of cross-account disclosure. Early selection clicks without intermediate observation are excluded from benchmarks. A transient Store Mode frame was followed by a correct settled filtered view.

## Customer journey coverage

| Persona / area | Actual evidence | Outcome / limit |
|---|---|---|
| First-time visitor / root / guest / application | S26–29 clean public view; S05–06 guest and separate consent | Clear brand and no-cost sample; form rendering only, no submission |
| New Free / onboarding / ordinary planning | S07–10; mocked job reservation → worker → persisted result | Seven mock dinners accepted; settings handoff discrepancy confirmed |
| Returning Free / Pantry Only | S18–20; owner-specific active snapshot and recipe | Stale stock requires confirmation; edits isolated; no new paid plan |
| Returning Plus / account / pantry | S21–25; Milk 2 cups saved with week and recovered | Plus cloud fixture path works; editing/saving discoverability needs improvement |
| Busy weekly household | Two selected dinners, named occupied days, explicit swap, Save Week | Scheduling and aggregation worked; selection summary fragmented |
| Tonight | Reconfirm stock → Cook → existing stew | Existing result reusable; unsupported-method ideas remain a draft gap |
| Grocery shopper | S11–13; check carrots/garlic, remaining filter, exit | Correct aggregation/progress; tablet task placement and row repetition add effort |
| Phone Cook / saved recipe | S15/S20; checkoffs and ordinary modal focus | Local layout/progress; prior 02J real stew retained separately; no physical cooking |
| Vault / empty state | S16–17; attempted save / reminder keyboard | Label means move; keyboard defect; successful write blocked only by adapter |
| Denied account / sign-out | S30; no other owner content visible | Local eligibility denial, not hosted RLS certification |

## Ten documented quality review passes

These are completed review passes with findings, not ten blanket test passes.

| Pass | Scope and result | Evidence / follow-up |
|---|---|---|
| 1. Functionality | Ordinary mock plan through persisted results, two meals, swap and quantities work; household handoff fails | UX-01, S09, exact merge reproduction; no restricted generation dispatched |
| 2. Navigation | Mobile task switching works; tablet/desktop lose immediate task context; completed settings lack edit route | UX-05/10/13/15, S11/S21/S22 |
| 3. Usability | Measurement-before-discovery, scattered selection/save controls and repetitive text increase effort | UX-06/08/09/14, recorded actions; no human completion-time claims |
| 4. Mobile responsiveness | Actual 320/390 and tablet/desktop captured; reviewed screens usable, no obvious blocking horizontal overflow; dialog footer requires scrolling | S03–29; public DOM scrollWidth equals clientWidth at all four widths |
| 5. Visual consistency | Warm cream/pine palette, rounded compact picker and clear primary buttons work; long workspace, dense copy and title treatment need hierarchy | S07/S10/S18/S22; retain approved landing design |
| 6. Accessibility | Planner heading focus, recipe Escape restoration and pantry remove focus work; shared confirmation overlay fails containment/semantics | UX-04; AX/keyboard receipts. Full Narrator/VoiceOver, contrast audit and physical-device checks NOT completed |
| 7. Privacy/security | Owner separation and local eligibility denial observed; provenance rejects altered/foreign data in prior targeted tests; settings handoff is safety-relevant | UX-01/02, S30; no production credential/data access or hosted security claim |
| 8. Entitlements | Free current-device active snapshot distinct from Plus cloud pantry; Plus save/reload and owner separation observed | S18–24; prior expiration/quota/Free ten-Vault-cap evidence reused, no billing activation or cloud entitlement expansion |
| 9. Reliability | Recovered stock remains uncertain until reconfirmed; checkoffs persist; draft provenance has 30-day/latest-100 compatibility limits | UX-02/09; previous browser-process restart/02J reload evidence reused, not repeated |
| 10. Customer value | Clear opportunity to simplify tonight/week/shop/cook and show meaningful meal comparisons | UX-05/06/08; proposed value requires user validation, not a measured retention/conversion gain |

## Confirmed correction priority and quick wins

1. Prioritize household-to-plan restriction continuity (UX-01) as a separate correctness assignment. Its default merge is identical after line-ending normalization in main and draft. The local UI showed the mismatch; a source-faithful pure-function reproduction uses the real default builder/parser. The mocked Auth save was not independently retrieved, and no hosted/provider bypass was tested.
2. Repair the shared confirmation dialog before relying on it for destructive actions (UX-04).
3. Prototype consistent task navigation, clearer meal cards and idea-versus-confirmed pantry planning (UX-05/06/08); evaluate before rebuilding.
4. Keep PR18 draft until durable recipe compatibility and Plan-to-Cook capability are addressed (UX-02/03).

Small reviewable opportunities: clarify preparation form before quantity (UX-11); format timestamp/merge duplicated general notices while preserving warnings (UX-09/14); concise shopping price uncertainty (UX-12); empty Vault action/copy (UX-15). Kitchen editing is not just a link: the completed-onboarding redirect and handoff require a real edit flow. Save-copy semantics and automatic pantry synchronization are product decisions, not quick automatic changes.

## Competitive opportunities — official feature references, not competitor usability tests

Mealime describes preferences/recipe choice leading to a generated grocery list in its [getting-started guide](https://support.mealime.com/article/151-getting-started-guide) and [plan guide](https://support.mealime.com/article/72-build-a-new-meal-plan). The opportunity is to reduce decision and shopping setup, not copy their interface.

Samsung Food documents saved recipes → planner → shopping in its [planner guide](https://support.samsungfood.com/hc/en-us/articles/35369657798548-Getting-Started-with-Meal-Planner); [Food+](https://samsungfood.com/food-plus/) describes ingredient-based search and food-list capabilities. MealCaddie should test whether selected-meal stock confirmation is clearer than a large up-front inventory task.

[Paprika's official feature overview](https://www.paprikaapp.com/) connects recipe management, planning, pantry and grocery tools. This supports evaluating continuity across those tasks; it does not establish a unique competitive feature or justify a visual clone.

Differentiation hypotheses: a low-effort Tonight flow reusing owned meals; honest stock uncertainty; exact cumulative selected-plan quantities; and visibly consistent Cook capability. None is claimed unique, professionally validated, allergen-safe or proven to improve retention. No competitor assets, branding or code were copied.

## Preserve list

- Current production allergy/intolerance/medical/ambiguous-data restrictions; original and current restrictions through recipe/replacement/cache; complete safety link and actionable conflicts. No PR9 activation.
- Invitation-only password-first new registration, existing Google/email sign-in, consent separation and owner/eligibility checks. No real submissions/emails in audit.
- Free 5 / Plus 20 weekly plans, Free ten Vault items, existing Plus Vault policy and disabled paid checkout. No new quota/AI policy implicitly approved.
- Owner-scoped jobs, idempotency, measured stock, compatible units only, unknown-not-sufficient, explicit preparation forms, cumulative allocation and no invented purchases.
- Free current-device active-plan recovery with timestamp/reconfirmation, separate current edits/history; Plus reusable cloud pantry; secure account switching/sign-out/reset/storage failure.
- Explicit schedule move/swap/remove, shopping extras/checkmarks, Store Mode progress, saved content, recipe versions and accurate cache provenance.
- Breakfast/lunch pause for new generation, historical saved meals retained; seven ordinary dinners and honest 1–7 Pantry Only feasibility.
- Existing approved landing design, synthetic screenshot disclosure, accessible image viewer, compact categorized picker and explicit custom Add.

## Evidence and remaining limits

All 30 actual screenshots, AX snapshots, actions, mocked journey and metadata receipts remain in `C:\Users\hooks\Documents\Codex\assignment03-audit-v2`. The accompanying gallery annotates frames without altering source pixels. No human timings, physical swipes, user research, full assistive-technology certification, physical cooking or complete hosted end-to-end result is claimed. Existing tests/build evidence is reused; no application build or full test rerun was warranted for this audit. Closure receipt PASS: helper stopped, loopback ports inactive, disposable database closed, 217 runtime file hashes and all four prior closed provider ledgers unchanged. Audit total: three mocked responses, zero external provider calls and zero hosted connections.
