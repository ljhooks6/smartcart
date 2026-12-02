# Assignment 02I — Cook provenance and local release gate

Status on December 2, 2026: **real-provider Cook FAIL (two responses rejected); offline contract correction passes 32 focused tests, TypeScript, ESLint and the standard production build. Hold PR #18 in draft.** Based on 9ddfa3242c92fbeb6b331ad274e08dceb7b1be7a. No production, hosted configuration, migration, billing, entitlement or PR #9 changes.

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
- The pre-provider application passed focused ESLint, TypeScript and the standard `.next` build in normal PowerShell; all 451 recorded files matched before/after that build. The subsequent confirmed action-contract correction changes two application source files. Its 11 focused provenance/Cook tests plus 21 active-plan, SDK-bridge and food-quality regression tests pass, along with TypeScript and ESLint. The owner-assisted standard `.next` build also passed: exit 0, 453 file hashes unchanged, zero provider calls or production connections. A separate read of the receipt confirmed all current source hashes still matched before this documentation-only update. Receipt: `C:\Users\hooks\Documents\Codex\assignment02i-contract-fix-build\receipt.json`. Non-blocking build warnings: stale Browserslist data and the local QueueClient region default; no dependency or hosted-setting changes were made.
- Actual normal Chrome at 390px and 320px: eleven measured entries, six mocked dinners, one Monday stew, Save Week, current carrot quantity 8 → 0 → 7, shopping hold/recalculation, sign-out, separate-account Cook lineup and original-owner recovery. Free cloud saves included no pantry data. Existing Plus cloud behavior is covered by the retained tests and Assignment 02H evidence; this task did not repeat a broad Plus audit.
- Full restart: normal session 1 had zero Chrome processes at `2026-12-02T17:01:26.785Z`; Chrome then reopened using the same connected profile. The seven-carrot edit, Monday meal, stock-reconfirmation requirement, 1/9 ingredient checkoff and 1/7 step checkoff survived. After reconfirmation the nine requirements were covered. Mock request count remained three (one plan, two recipes); external requests remained zero.
- The first restart checker was overly broad: it counted Chrome in unrelated Windows sessions 3 and 4. Its STOP receipts remain intact. The corrected check still requires zero Chrome processes in the invoking normal Windows session and excludes other sessions; it never terminates processes, changes settings or treats missing metadata as a pass.

Evidence is outside Git under `C:\Users\hooks\Documents\Codex`: `assignment02i-final-regression.log`, `assignment02i-provenance-final.log`, `assignment02i-cache-final.log`, `assignment02i-replacement-grocery.log`, and `assignment02i-offline-lab\{build-receipt,journey,before-restart,after-restart,browser-stopped-session,session-restart-inspection}.json`. Browser screenshots: `assignment02i-after-restart-pantry-390.jpg`, `assignment02i-after-restart-hold-390.jpg`, `assignment02i-after-restart-cook-390.jpg`, `assignment02i-after-restart-cook-320.jpg`, and earlier `assignment02i-short-stock-390.jpg`.

## Actual bounded real-provider result — FAIL, ledger closed

The dedicated helper seeds the explicitly clarified six-dinner replay in a fresh disposable database through the real reservation/claim/finish functions, without a planning call. It saves only the chosen stew to the synthetic Free lineup. A new owner ID and plan ID prevent old mocked caches from passing as live evidence. The normal application/API remains responsible for access, provenance, current-stock checks and rendering.

Durable limits: **zero planning, at most two recipe, two total attempts**, including failures/corrections. One recipe/job/input binding, no SDK retries, 32,768 input-message bytes, 3,500 output tokens and freeze-on-uncertainty remain enforced. Tests deny all planning and a third recipe before transport, including reopened ledgers and failed attempts. Prior ledgers remain closed and unchanged.

[GPT-6 Luna pricing](https://developers.openai.com/api/docs/models/gpt-6-luna), rechecked December 2: $0.10/million input, $0.125/million cache writes, $0.50/million output; 1,050,000-token context. A deliberately oversized estimate counts full-context input AND cache writes simultaneously at long-context rates, 3,500 output tokens and a further 10% uplift: `2 × (1,050,000 × (0.20 + 0.25) / 1e6 + 3,500 × 0.75 / 1e6) × 1.1 = $1.045275`, excluding tax. The actual 32,768-byte bound is much smaller; this estimate is not a guaranteed provider-side cap.

The original key prompt was canceled. The owner subsequently explicitly approved one replacement dedicated testing key in the existing OpenAI project, created and saved it privately, and supplied it only to the owner-started hidden prompt. Codex did not inspect the generated secret or store it in project files. One View Recipe action consumed the initial request and its one correction: **zero planning, two recipe, two total attempts**, both definite HTTP 200; the application rejected the final response with HTTP 422. No accepted live instructions were rendered, cached or represented as usable recipes.

| Hosted-provider stage in the isolated local lab | Actual result |
|---|---|
| Fresh synthetic identity and owner-scoped source | PASS; clarified replay seeded through disposable reservation/claim/finish, no planning provider call |
| Provenance/current-stock verification before dispatch | PASS for the selected nine-ingredient, two-serving stew |
| Provider transport and bounded accounting | PASS; two recipe attempts, zero planning, no uncertain responses or third dispatch |
| Action schema | FAIL twice: every `action` contained an instruction sentence instead of an enum code |
| Timing/practicality acceptance | NOT REACHED: schema failed first; second response also understated elapsed time in a deterministic counterfactual test |
| Accepted live rendering/cache/reload/Shop/Cook completion | NOT TESTED; no accepted recipe existed. Earlier mocked browser evidence remains separately labeled |
| Shutdown | PASS: helper stopped, ports absent, ledger closed, attempt counts preserved, older ledgers unchanged |

Actual usage: first response 457 input / 435 output tokens; correction 710 input / 424 output. Total **1,167 input + 859 output = 2,026 tokens**. At the verified uncached standard rates, estimated charge is **$0.0005462 excluding tax**, not an invoice or guaranteed spending cap. No additional provider request is authorized by this failure.

The exact rejected synthetic response bodies are retained in `tests/fixtures/cook-live-rejections.json`. First response: declared 37 minutes, stage durations `[5,1,8,1,1,15,1]`. Second: declared 37 minutes, durations `[5,1,8,1,1,20,1]`, which require at least 42 including the existing five-minute allowance. Both contain prose such as `"Chop the carrot, onion, garlic, and tomatoes."` where `"chop"` is required. The actual user-facing response was: **“Error 422: The Pantry Only cooking actions could not be verified against the measured ingredients, forms, equipment and time. No unverified instructions were returned.”** No full cooking instructions can be reported as an accepted live result.

### Confirmed contract defect and offline correction

The previous prompt described English cooking stages but omitted the literal enum requirement and machine-readable stage allocation. A schema exception also triggered the shared generic correction mentioning positive ingredient prices, irrelevant to this recipe contract. The corrected prompt explicitly supplies literal action codes, exact server-computed IDs and bounded durations. Prompting and deterministic validation now share the same stage specification. Failed schema parsing produces field-specific correction guidance; it does not coerce prose into enum codes. The existing two-attempt bound, stock, provenance, dietary, equipment and time checks are unchanged.

Regression coverage replays both exact rejected responses, verifies seven enum failures each, verifies that both remain rejected without rendering, checks the targeted correction prompt, and accepts a compliant **mocked** correction. Counterfactual tests substitute known codes only inside tests: the first timing fits 37 minutes; the second fails unless total time is at least 42. This does not claim the real provider has passed the revised prompt.

Private run evidence: `C:\Users\hooks\Documents\Codex\assignment02i-runs\2026-12-02T17-23-57-120Z-38ea6443\{attempts,synthetic-recipe-candidates,cleanup}.json`. Cleanup was verified at `2026-12-02T17:31:50.403Z`; no verifier calls occurred. Actual failed mobile screen: `C:\Users\hooks\Documents\Codex\assignment02i-live-cook-rejection-390.jpg`.

**Release recommendation: HOLD.** The offline correction is build-verified, but a successful real-provider Cook result remains unproven. Any fresh, tightly bounded Cook retest requires separate authorization and a new ledger; never rearm the consumed run. Additional owner review is required for the 30-day provenance compatibility limit and narrow practical method coverage. Local verification cannot establish hosted Auth/queue behavior or physical cooking safety. IMP-006 and IMP-008 remain proposed and unimplemented.
