# Assignment 04A/B — Settings continuity and accessible confirmations

Prepared for owner review on 2026-12-02 (America/Chicago). Independent branch `fix/settings-continuity-confirmations`, based on production main `b72f8656b81516a68cfa30a98d48a03ba8436ab3`. No merge or production deployment is authorized. PR18 and PR19 remain unchanged.

## Settings continuity — UX-01 / UX-10

The audit reproduced a stale planning draft overwriting new household restrictions: an empty or “No preference” draft erased a newly saved Milk allergy during the household/default merge. The already-restored active planner also ignored later same-owner changes. See the [original exact-source reproduction](https://github.com/ljhooks6/smartcart/blob/b1940772f685a9a7fe95ef42931b74fecf60aaac/docs/audits/assignment03/evidence/handoff-reproduction.json); that evidence explicitly distinguishes source-level reproduction from a hosted bypass.

Current kitchen settings now come from the verified owner's existing `mealcaddie_household_v1` Auth metadata. A canonical content revision and the draft's household basis distinguish inherited answers from deliberate weekly overrides. Budget, time, household size, equipment, ordinary preferences and dislikes remain editable weekly. Legacy meaningful answers are retained when their intent cannot be established.

Household restrictions are merged separately with weekly restrictions for both Review and the generation request. A blank/stale draft cannot remove them. Malformed household or weekly data remains blocked and preserved; non-string legacy dietary values retain their original owner-scoped entry alongside an explicit unreadable-data warning. A household restriction can be intentionally changed in the reviewed settings flow without silently removing a separate weekly restriction.

Completed accounts have **Edit kitchen preferences** in Account and Plan. Next/Back stages an edit; only the final reviewed save updates settings. It shows previous/new restrictions, explains defaults versus weekly overrides and requires an explicit checkbox. Unreadable original settings are available to their owner before replacement. Current meals, pantry, schedules and Vault records are not rewritten by changing preferences.

Focus/visibility and owner-scoped cross-tab notifications refresh the planner, with another fresh check before Generate. Auth refresh preserves a same-owner staged settings edit and its original revision. Another tab's newer save causes an explicit conflict with **Reload latest kitchen settings**, rather than silently resetting the form or overwriting the new settings. Account changes immediately hide the previous owner's fields and load only the current owner.

## Server boundaries and cache protection

The server reads current metadata using `auth.admin.getUserById` for the already authenticated owner. Client fields, saved drafts and old JWT metadata are not authoritative. Owner metadata is a preference source, never an entitlement or authorization claim.

Fresh checks run before generation reservation/redispatch, worker dispatch, every provider/correction attempt and persistence. Recipe and replacement routes check entry, each attempt and returned results. Changes, malformed data or unavailable current settings stop further work with a useful error. A response already in flight may incur its existing charge, but cannot trigger another attempt or be returned as current after a detected settings change.

Cached recipes stay hidden until a private, no-store current-household check succeeds. Owner changes hide them synchronously and late responses are discarded. Uncached recipes use the normal guarded route. This adds no generation-job expiry requirement to ordinary or saved Vault recipes and does not introduce PR18's provenance architecture.

Existing dietary restrictions, membership, quotas, original-recipe safety checks and retry limits remain in force. No allergy-aware candidate is activated. No migration, new metadata field, dependency, Auth-hook change or new secret is required.

### Revision limitation

The content revision is an exact change tag, not a signed permission token, durable history or atomic compare-and-swap facility. It contains preference values and must not be logged. An already stale sequential save is rejected; two truly simultaneous reviewed owner saves can still follow Supabase Auth's last-write-wins behavior. Strict concurrent-write protection or immutable restriction history would require a separately reviewed storage decision (IMP-010). This implementation does not claim either property.

An older client without a current revision may need to reload and Review. Old queued requests can fail closed and release unused allowance through the existing failure policy. No uncertain request is automatically reissued.

## Accessible confirmations — UX-04

The shared reminders use the existing native `dialog.showModal()` primitive, a labelled title, described body, visible Close and initial Cancel focus. Native modal behavior prevents background interaction. Explicit Tab/Shift+Tab wrapping avoids a browser-chrome focus gap, respects radio groups and applies only to the top modal. Content scrolls within the viewport; close/actions remain reachable.

Escape and cancellation restore the visible trigger. If it disappears, focus moves to a visible current task or heading. Nested primitives retain a reference-counted scroll lock and prefer an existing modal for fallback focus. The actual Recipe → Cooked It flow closes Recipe before opening its confirmation; it was not misreported as a two-modal browser test.

Asynchronous confirmations stay mounted and busy until the action completes, so restoration runs after any removed row disappears. Busy controls and synchronous submission locks prevent duplicate operations. Opt-out is committed only with confirmation. Existing **Save to Vault means Move** behavior is unchanged; copy-versus-move redesign is deferred.

## Ten documented quality passes

All runtime tests used disposable local identities/data and mocked transport. No actual restricted generation request, real signup or email was submitted in the browser.

| Pass | Verification and evidence | Result |
|---|---|---|
| 1. Fresh/returning drafts | Empty/default/meaningful drafts, inherited defaults and explicit weekly overrides; fresh browser account has blank restrictions and no foreign values | PASS |
| 2. Explicit settings changes | Completed-edit route; review checkbox required; previous/new restrictions; malformed original retained for repair | PASS |
| 3. Cross-tab continuity | Planner receives new Milk restriction while weekly $42 override remains; staged four-person edit survives another tab's save and its stale submission is rejected | PASS |
| 4. Server request enforcement | Actual mocked API/worker paths: stale/manipulated input, changed queued settings and corrections, malformed/unavailable metadata; no provider dispatch on rejection | PASS |
| 5. Account isolation | Fresh owner lookups, foreign/late responses, cached instructions and immediate owner-switch hiding; Free/Plus fixture switching | PASS |
| 6. Membership/content compatibility | Existing Free week/Vault limits and Plus cloud pantry regressions; browser Free 11 grocery needs versus Plus 6; changing settings leaves saved two-dinner lineup intact | PASS |
| 7. Dialog semantics | All confirmation variants have native modal state, name/description, initial Cancel, explicit opt-out and disabled busy actions | PASS |
| 8. Keyboard/background | Actual Tab/Shift+Tab cycle remains inside; Escape restores Clear workspace or Save to Vault; backdrop does not activate Account; nested scroll/focus regression tests | PASS |
| 9. Responsive layout | Actual Chrome 320×844, 390×844, 768×1024 and 1440×1000; bounded dialogs and no horizontal overflow; keyboard swap exposes occupied meal and explicit destination | PASS |
| 10. Real action lifecycle | Synthetic swap/removal keeps two dinners and six needs; one Vault move gives one remaining dinner and exactly two Vault entries; final focus returns to Cook; Permanent Delete cancellation preserves content | PASS |

Additional cache check: one local mock recipe response, then cached reopening after fresh household verification. Cooked It cancellation returns to View Recipe. No culinary-quality or physical-cooking claim is made from the mock instructions.

## Regression, build and cleanup evidence

Coverage comprises **410 unique tests**, with preserved full-run and targeted rerun evidence; it is not represented as one uninterrupted 410-test execution. The normal-context full run passed 395/405; ten checks in two files were blocked by a child-process Git PATH omission. The existing Git executable on a process-only PATH let all 18 tests in those files pass, covering all ten blocked cases without double-counting eight earlier passes. Five new browser-driven cases bring the total to 410.

The 43 affected settings/dialog/cache tests and the later 23 affected asynchronous-focus/scheduling/recovery tests pass. TypeScript, application/new-test ESLint and the standard `.next` production build pass. Original failed receipts remain preserved locally. Test-harness lint corrections only renamed local aliases; no lint rule or security setting was disabled.

The final owner-assisted cleanup receipt confirms stopped helpers, no listeners on 3052/3053, closed disposable PostgreSQL, 428 unchanged tested files, zero external provider/production connections and four unchanged closed prior provider ledgers. Sanitized summaries and evidence hashes are in [verification.json](assignment04-evidence/verification.json). Local logs and helpers remain outside Git; no credential, fixture-session URL or raw browser body dump is included.

## Before / after evidence

- Before: [audit Review at 320px](https://github.com/ljhooks6/smartcart/blob/b1940772f685a9a7fe95ef42931b74fecf60aaac/docs/audits/assignment03/evidence/S09-review-320.jpg), [old Vault reminder](https://github.com/ljhooks6/smartcart/blob/b1940772f685a9a7fe95ef42931b74fecf60aaac/docs/audits/assignment03/evidence/S16-vault-confirmation-390.jpg).
- After: [effective settings at 390px](assignment04-evidence/effective-restrictions-390.jpg), [stale-edit observations](assignment04-evidence/stale-edit-conflict.json), [keyboard-contained reset at 320px](assignment04-evidence/reset-keyboard-320.jpg), [Vault confirmation at 390px](assignment04-evidence/vault-confirmation-390.jpg), [tablet swap](assignment04-evidence/schedule-swap-768.jpg), [desktop shared recipe modal](assignment04-evidence/recipe-modal-1440.jpg), [final move focus](assignment04-evidence/vault-move-focus-390.jpg).

The earlier responsive evidence is reused after the narrowly tested asynchronous completion fix. The final actual move uses the latest build. Transitional resize frames, a no-change accessibility diff and the stale-edit screenshot that did not paint the error are excluded. The conflict receipt explicitly transcribes the error observed in the earlier CUA result; it is not presented as a raw accessibility export.

## Remaining verification and release recommendation

Ready for owner code/UX review as a **draft**, not approved for production. Full spoken screen-reader verification (Windows Narrator/NVDA plus a mobile reader), physical-device checks and hosted current-metadata/queue smoke verification have not been completed. Keyboard and accessibility-tree evidence does not certify spoken announcements or clinical safety.

Manual screen-reader script on approved synthetic data: open a reminder; verify its name/body are announced; Tab/Shift+Tab through opt-out and actions; Escape and verify trigger context; confirm one reversible Vault move and verify current-task fallback; repeat at a small width. Inspect malformed settings without saving or submitting restricted generation.

Deploy matching client/server changes together only after separate approval. Preserve fresh server guards and reload/Review behavior for old tabs. A blanket rollback would restore the P0 stale-restriction defect: prefer a focused UI roll-forward, or separately approve an exact safe restriction of affected generation paths. No schema rollback, customer-data rewrite or draft deletion is needed.

Deferred unchanged: UX-05 task navigation; UX-06/IMP-006 exploratory pantry discovery; UX-07 Save-copy versus Move; UX-08/IMP-008 meal presentation; UX-09 pantry feedback; UX-02 durable provenance; UX-03/IMP-009 hybrid Cook capability. IMP-007 remains on the separate PR18 track. PR9's allergy candidate is untouched.
