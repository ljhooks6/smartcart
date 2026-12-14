# Plain language review

The founder acceptance report identified long explanations and unfamiliar terms across the planner. This change simplifies the presentation and leaves decisions about food safety, accounts, inventory and transactions in their existing code.

## What changed

| Surface | Changes |
| --- | --- |
| Landing and guest dinner | Shorter introduction, screenshot captions and next steps. Example and invitation disclosures remain. |
| Sign-in and onboarding | Clarifies the invited email and account steps. Shortens help and review copy. Keeps the separate review of restrictions. |
| Today, Week and Meals | Puts the next action first. Shortens status, shopping estimates and empty states. |
| Pantry and Pantry Only | Gives plain instructions for unknown amounts, units and forms. Keeps measured amounts, supported methods and the possibility of fewer dinners visible. |
| Shop and purchase reviews | Shortens list and recovery messages. Retains confirmation, before and after amounts and uncertainty about saving. |
| Cook and leftovers | Uses clear serving and cooking record labels. Keeps time and temperature advice, safety holds and what will change in Pantry. |
| Vault and Account | Clarifies saving and device storage. Summarizes Free and Plus and puts secondary plan limits in a native disclosure. |
| Notifications and errors | Replaces technical recovery wording with the next safe action. Keeps status and alert semantics. |

Consent language, legal notices, data rules, security checks, plan eligibility, and API behavior remain in their existing files. The draft branch follows the repository's existing Vercel exclusion pattern because its Preview backend was not verified. Production branch behavior is unaffected.

## Visible words

Chrome counts use the same synthetic states at 390 and 1440 CSS pixels. They cover rendered main content or the open dialog, including text below the fold. Closed disclosure content and screen-reader-only labels are excluded. These are screen copy counts, not a readability score.

| Screen | Mobile 390 px | Desktop 1440 px |
| --- | ---: | ---: |
| Founding Testers landing | 800 → 601 | 800 → 601 |
| Guest sample dinner | 162 → 109 | 162 → 109 |
| Today | 63 → 54 | 63 → 54 |
| Week | 95 → 90 | 95 → 90 |
| Pantry | 54 → 33 | 54 → 33 |
| Shop | 117 → 93 | 117 → 93 |
| Cook | 114 → 109 | 114 → 109 |
| Plan Review | 215 → 144 | 215 → 144 |
| Plus Account | 121 → 46 | 121 → 46 |

## Verification approach

1. **Comprehension.** Read the default copy in task order and compared it with the original language. Removed repeated directions and kept the immediate choice.
2. **Responsive layout.** Checked Chrome at 320, 390, 768 and 1440 CSS pixels for page overflow and verified the main task layout.
3. **Keyboard navigation.** Checked keyboard search in Pantry, Escape and focus return in cooking records, and opening and reading plan details with the keyboard.
4. **Accessible structure.** Retained form labels, named dialogs, live status, alerts, and focus behavior. Checked its markup with the component tests and exercised it in Chrome. A screen reader was not available.
5. **Planning and context.** Opened Review, edited an optional request, navigated through Preferences to Pantry Only and checked that the request persisted.
6. **Dietary safety.** Checked that the restriction warning, label and cross-contact advice, and safety link remained visible. Compared the server safety guard to its deployed baseline in the regression suite.
7. **Shopping and quantities.** Checked a purchase review with before and after amounts and canceled without committing stock changes. Regression coverage also exercises shortage and stale inventory behavior.
8. **Cook and leftovers.** Checked records and retained temperature thresholds, storage holds, batch warnings and consent controls. Existing transaction tests exercise ingredient use, receipts and leftover operations.
9. **Accounts and access.** Used synthetic Free and Plus accounts. Confirmed the distinction between device-only and synced pantry behavior in the existing flows. Verified fail-closed consent and invitation controls with component tests.
10. **Scope and regression.** Reviewed the diff for changes to data and provider boundaries. Ran the full suite, focused final tests, ESLint, TypeScript and the production build.

Testing used a disposable synthetic database and a loopback provider. No real applications, guest registrations, customer data writes, or paid generation were needed.

## Rollback

Revert the copy change or restore the previous known-good application deployment. The change has no migrations or data backfill.
