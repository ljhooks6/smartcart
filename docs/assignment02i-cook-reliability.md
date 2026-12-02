# Assignment 02I — Cook provenance and local release gate

Status on December 2, 2026: **offline gates PASS; real-provider Cook BLOCKED / NOT TESTED because the existing testing key is unavailable; hold PR #18 in draft.** Based on 9ddfa3242c92fbeb6b331ad274e08dceb7b1be7a. No production, hosted configuration, migration, billing, entitlement or PR #9 changes.

## Confirmed defects and corrections

The recipe endpoint previously chose its Pantry Only contract from client `pantryOnly` and `pantryPlanId`. It now resolves a completed generation record using both the authenticated user ID and `owner_key`, then matches the exact meal, ingredient names/forms/amounts and servings. Original restrictions, ingredient avoidance, equipment and time limits survive cleared or altered client fields. A contradictory mode, foreign ID or altered meal fails before provider dispatch. Omitting the mode cannot turn a server-verified Pantry Only meal into an ordinary request.

New meal/dessert, Week and Vault JSON preserve the generation ID. Existing ordinary meals can use an exact legacy lookup within the owner's latest 100 completed records, no older than 30 days. Ambiguous original constraints fail closed. Missing/expired provenance returns a clear 410; verification outages return 503. Existing saved content is retained, but new instructions and cached instruction display require verifiable provenance. **The existing job-retention window limits recipe availability; this is not permanent provenance for an indefinitely saved Vault recipe.** This compatibility limitation requires owner review before release.

Every cache open makes a no-provider verification request. Pantry Only cached actions and rendered instructions must still match the authoritative meal and current deterministic contract; modified ingredients, timings or instructions are rejected. Account changes immediately hide prior recipes. Checkoffs and cached recipes now share one owner/provenance-bound storage identity, correcting a separate progress-key mismatch. Current stock changes invalidate the applicable cache identity.

Individual Pantry Only replacements remain blocked, including forged ordinary-mode requests. Legitimate ordinary replacements append bounded provenance to their existing private job result with an `updated_at` compare-and-swap. Original input/meals are preserved; a competing write fails without automatic provider retry. No new database object or permission is required. Quantity strings from ordinary replacements use the existing conservative ingredient parser rather than losing their measurements in literal names.

## Practical method boundary

The old generic action grammar accepted unrealistic ordering and zero-time heating. The initial candidate now supports only a measured, small stovetop vegetable/already-cooked-legume stew (one to four servings), with exactly seven stages: prepare produce, warm the single oil allocation, soften carrot/onion, briefly cook garlic, add the remaining measured ingredients, simmer, serve. Durations have stage-specific bounds and an additional five-minute allowance for reaching a simmer. Server-rendered text supplies heat levels, texture checks, reheating/thermometer guidance and stop conditions; the model cannot add free-text foods, change forms or supply its own cooking instructions.

Raw proteins, dry grains/legumes, missing ingredients and unreviewed techniques are rejected before spending. **Dry-rice Cook is not covered by this release gate.** The original eleven-entry fixture is not changed to cooked rice. Publisher directions illustrate why a generic dry-white-rice label cannot establish one water ratio: [Mahatma](https://mahatmarice.com/products/white-rice/) and [Ben's Original](https://www.bensoriginal.com/articles/rice-101-how-cook-store-and-reheat-rice) publish different product directions. The test instead selects the approved six-dinner replay's chickpea–tomato stew. The reheating target follows [USDA guidance](https://ask.fsis.usda.gov/article/How-do-I-reheat-leftovers-safely); timing alone does not establish safe handling or physical doneness.

These bounds and instructions are engineering candidates, not professionally reviewed recipes, guaranteed yields, nutritionally complete dinners or physical cooking validation. Broader practical Cook coverage remains incomplete.

## Selected synthetic dinner and documented quality checks

Cooked chickpeas and Tomatoes stew, two servings: cooked chickpeas 1 cup; tomatoes 2 each; onion 1 each; carrot 1 each; garlic 2 cloves; olive oil 1 tbsp; salt 0.5 tsp; black pepper 0.25 tsp; water 1.5 cups. The mocked sequence takes 40 minutes within the original meal's 45-minute declaration and the selected 60-minute preference.

| Check | Offline evidence / limitation |
|---|---|
| 1. Exact source and owner | Actual disposable PostgreSQL query; foreign/mismatched records and body identity changes rejected |
| 2. Ingredient completeness | Nine planned ingredients rendered; no side, garnish, sauce or extra water added |
| 3. Preparation forms | Explicit cooked chickpeas retained; dried/cooked substitution and generic dry-rice Cook rejected |
| 4. Household servings | Recipe and saved meal both show two; changed servings fail source matching |
| 5. Combined pantry stock | Six-dinner replay fits the measured ledger; selected stew fits current stock; unknown/zero stock does not establish coverage |
| 6. Logical sequence | Produce preparation precedes oil/vegetable/garlic stages, then liquid/legumes, simmer and serving |
| 7. Heat guidance | Medium for oil/vegetables, medium-low for garlic, low after reaching a simmer |
| 8. Real elapsed time | Positive bounded stage durations plus five minutes for reaching a simmer; no compressed zero-time heating |
| 9. Hydration | Listed 1.5 cups water, partial lid and dry-pan stop condition; no guessed grain hydration or unlisted additions |
| 10. Repeated references | Oil and softened vegetables are referenced again, explicitly without allocating another quantity |
| 11. Doneness/handling | Tender-carrot check and multiple-place 165°F/74°C reheating check; uncertain storage cannot be repaired by reheating |
| 12. Portions/practicality | Recognizable vegetable/legume stew with two modest portions; actual yield, satiety and physical technique remain untested |
| 13. Human-readable Cook | Actual mobile UI renders seven natural-language stages, separate exact ingredients and usable checkoffs |
| 14. Cache security | Altered cached steps, ingredients, action timing, expired source and changed owner cannot silently reuse instructions |
| 15. Purchase-free downstream | Nine covered requirements and $0 purchases after explicit reconfirmation; zero carrots produces a review hold |
| 16. Full browser restart | Normal Chrome exited completely in the invoking Windows session and was reopened; current edits and checkoffs recovered, without another mock request |

## Verification and evidence

- Relevant final suite: 143/144 passed in the restricted context; the remaining case stopped on a Windows `EPERM` read, not an assertion. Its complete eight-case file passed in normal PowerShell. Final provenance integration: 8/8; cache/progress checks: 12/12; replacement/grocery regressions: 15/15. Test receipts retain the initial failure rather than hiding it.
- Final focused ESLint, TypeScript and standard `.next` build PASS in normal PowerShell. All 451 recorded files matched before/after the build. Application sources still match that build; a later harness-only change gives the live session a fresh random synthetic Free identity to prevent mocked-cache reuse. No application rebuild is needed for that test-identity change.
- Actual normal Chrome at 390px and 320px: eleven measured entries, six mocked dinners, one Monday stew, Save Week, current carrot quantity 8 → 0 → 7, shopping hold/recalculation, sign-out, separate-account Cook lineup and original-owner recovery. Free cloud saves included no pantry data. Existing Plus cloud behavior is covered by the retained tests and Assignment 02H evidence; this task did not repeat a broad Plus audit.
- Full restart: normal session 1 had zero Chrome processes at `2026-12-02T17:01:26.785Z`; Chrome then reopened using the same connected profile. The seven-carrot edit, Monday meal, stock-reconfirmation requirement, 1/9 ingredient checkoff and 1/7 step checkoff survived. After reconfirmation the nine requirements were covered. Mock request count remained three (one plan, two recipes); external requests remained zero.
- The first restart checker was overly broad: it counted Chrome in unrelated Windows sessions 3 and 4. Its STOP receipts remain intact. The corrected check still requires zero Chrome processes in the invoking normal Windows session and excludes other sessions; it never terminates processes, changes settings or treats missing metadata as a pass.

Evidence is outside Git under `C:\Users\hooks\Documents\Codex`: `assignment02i-final-regression.log`, `assignment02i-provenance-final.log`, `assignment02i-cache-final.log`, `assignment02i-replacement-grocery.log`, and `assignment02i-offline-lab\{build-receipt,journey,before-restart,after-restart,browser-stopped-session,session-restart-inspection}.json`. Browser screenshots: `assignment02i-after-restart-pantry-390.jpg`, `assignment02i-after-restart-hold-390.jpg`, `assignment02i-after-restart-cook-390.jpg`, `assignment02i-after-restart-cook-320.jpg`, and earlier `assignment02i-short-stock-390.jpg`.

## Authorized real-provider scope — blocked before startup

The dedicated helper seeds the explicitly clarified six-dinner replay in a fresh disposable database through the real reservation/claim/finish functions, without a planning call. It saves only the chosen stew to the synthetic Free lineup. A new owner ID and plan ID prevent old mocked caches from passing as live evidence. The normal application/API remains responsible for access, provenance, current-stock checks and rendering.

Durable limits: **zero planning, at most two recipe, two total attempts**, including failures/corrections. One recipe/job/input binding, no SDK retries, 32,768 input-message bytes, 3,500 output tokens and freeze-on-uncertainty remain enforced. Tests deny all planning and a third recipe before transport, including reopened ledgers and failed attempts. Prior ledgers remain closed and unchanged.

[GPT-6 Luna pricing](https://developers.openai.com/api/docs/models/gpt-6-luna), rechecked December 2: $0.10/million input, $0.125/million cache writes, $0.50/million output; 1,050,000-token context. A deliberately oversized estimate counts full-context input AND cache writes simultaneously at long-context rates, 3,500 output tokens and a further 10% uplift: `2 × (1,050,000 × (0.20 + 0.25) / 1e6 + 3,500 × 0.75 / 1e6) × 1.1 = $1.045275`, excluding tax. The actual 32,768-byte bound is much smaller; this estimate is not a guaranteed provider-side cap.

The owner could not supply the existing testing credential and canceled the private prompt. The active-run marker is absent: no live ledger was created, no provider attempt was reserved or dispatched, no token usage or charges exist for Assignment 02I. No key was recovered, substituted, created or stored. The prior closed ledgers remain unchanged. Actual model output, model-assisted recipe practicality, final live rendering and live-run closure are **NOT TESTED**, rather than inferred from the mocked result.

Keep PR #18 draft and hold production release. The smallest remaining step is privately supplying an existing dedicated testing key, or separately approving an owner-created replacement in the existing OpenAI project. Creating a new credential is outside the existing-key-only authorization. Recheck the dated readiness receipt before starting; retain zero planning / two recipe attempts and the approved exposure ceiling. Complete the bounded live result/quality review and shutdown/ledger closure before a release recommendation. Local results will not prove hosted Auth, queues or provider integration, physical cooking safety or broad recipe-method coverage. IMP-006 and IMP-008 remain proposed and unimplemented.
