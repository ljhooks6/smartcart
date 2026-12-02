# Proposed Assignment 04 — Continuity and task clarity

Proposal for owner approval, not automatic implementation. UX improvements remain the primary outcome; durable provenance/method coverage are separate correctness tracks rather than a reason to redesign every screen.

## Independently reviewable assignments

| Work item | Scope | Evidence of completion required | Approval / dependencies |
|---|---|---|---|
| 04A — Settings continuity | Fix UX-01; explicit completed kitchen editing; reconcile defaults/current draft without discarding meaningful restrictions | Synthetic fresh/returning/draft/profile cases, exact Review/request match, server restriction gates, keyboard edit flow | Approve focused correctness work; no blanket safety relaxation or new hosted test implied |
| 04B — Accessible confirmations and small clarity fixes | UX-04, preparation-first focus, formatted snapshot age, empty-state navigation, concise repeated price uncertainty | Keyboard focus/escape/restore, screen-reader announcements, 320/390/desktop, unchanged quantities/limits | Approve selected quick wins; detected safety conflicts and full notice links remain visible |
| 04C — Figma-first task architecture | Today hub, consistent task navigation across widths, selected-meal summary, truthful meal decision cards | Clickable mobile/desktop flows and owner review; task goals/label comprehension, not cosmetic approval alone | Prototype before changing app state/navigation; external participant recruitment needs separate approval |
| 04D — Pantry discovery prototype (IMP-006) | Unverified ideas → selected meals → targeted amounts/forms → combined stock confirmation | Users distinguish ideas vs confirmed meals, unknown stock vs shortage, this-device vs Plus memory | Approve product labels, generation/quota policy and validation boundary before implementation |
| 04E — Saved-recipe semantics prototype | Save copy vs Move; recipe version/readability states; current/cloud save feedback | No unexpected week/grocery changes; clear failure/undo and entitlement messaging | Owner decision on action semantics; coordinate durable provenance track |

Do not start 04C/D by rebuilding the entire app. Use a small set of representative flows: Tonight from an existing meal; new weekly plan; choose two pantry ideas and clarify only needed stock; shop; resume Cook; save a favorite. Compare the current recorded actions with new prototype paths, then measure with an approved user study. Do not promise a percentage improvement before measurement.

## Home and navigation direction

Keep the approved public recruitment landing separate from the signed-in workspace. Signed-in home should prioritize the user's next useful action: Continue cooking when progress exists, Tonight when there is a dinner, Plan my week when empty, then Shop and upcoming days. Always keep direct task navigation; users should not have to pass through a dashboard to reach a known task.

Proposed primary vocabulary: Today, Plan, Meals, Shop, Cook, Saved recipes. Decide whether Week becomes Today/upcoming or remains a named task in a prototype; do not silently remove the familiar Week view. Preserve deep links, selected task, unfinished form, search query and browser back at all breakpoints. Use one shared stateful task surface, with desktop side context where useful, rather than two independently stateful mobile/desktop forms.

Show status near the affected action: Current device saved, Saving, Cloud saved (Plus), Unsaved/retry, Stock needs reconfirmation, Idea only, Cook-ready for supported method. Do not call all successful storage states “synced,” and do not imply that cached quantities are physical inventory measurements.

## Design-system recommendations

| Keep | Refine | Acceptance direction |
|---|---|---|
| Warm cream/pine/ink identity, rounded cards and approved landing | Consistent spacing/type hierarchy between marketing and task screens | Task heading/action visible before long background copy; no rebrand |
| Nunito/system rounded body and existing display face | Document roles/tokens for heading/body/caption/error; avoid multiple equally prominent paragraphs | 320px readability, wrapping and zoom; contrast measured before asserting compliance |
| Comfortable existing primary buttons | One primary action per section; consistent secondary/destructive variants | Minimum 44px target for new controls; visible focus; destructive meaning not color-only |
| Compact categorized pantry and explicit Add/Edit | Required preparation before quantity; inline save state and contextual help | One expanded editor, no hidden 71-form tree; keyboard removal restores sensible focus |
| Meal-card progressive details | Dish title + short grounded description + time/servings/equipment/method status | Scan without opening every card; no invented ingredient, food photo or readiness promise |
| Store Mode department navigation/checkoff/remaining filter | Condense package uncertainty and improve selected-list continuity | Preserve required quantities, extras, provenance and marks; no fake prices |
| Existing recipe dialog Escape/restore behavior | Reuse accessible overlay primitives for all confirmations | Labelled dialog, contained focus, background inert, scrollable content and reachable actions |
| Explicit stock and dietary warnings | Separate actionable conflicts from supporting general explanation | Critical conflict stays visible; full safety notice always reachable |
| Existing progress and error messages | Consistent status/loading/error/empty-state components and reduced-motion handling | No indefinite spinner; uncertainty tells user whether retry is safe; no automatic paid retry |

Use a small documented spacing scale (proposed 4/8/12/16/24/32px) and shared radius/control tokens; validate against the existing palette before adding new values. Typography and contrast need real measurement, not a visual-only accessibility claim. Icons require visible text or a reliable accessible name. Animation should communicate state, honor reduced motion and avoid delaying navigation. No paid icon/image service is needed for this proposal.

## Validation plan and limits

Before release of approved changes: targeted state/security tests, keyboard/AX, actual 320/390/tablet/desktop, owner isolation and entitlement regressions. Include full screen-reader (Windows Narrator or NVDA and a mobile reader) and physical-device checks on approved synthetic environments. Those were not completed in this audit. Do not start paid generation, external outreach or a hosted signup rehearsal without separate scope/approval.

Preserve the audit README's complete protection list. Keep IMP-006, IMP-007, IMP-008 and IMP-009: exploration, current-device recovery, concise display labels and reviewed cooking methods are related but different decisions. Do not turn backlog recommendations into approved roadmap commitments.
