# Assignment 02J — Bounded Cook retest and architecture review

Reviewed target: `6d901c8aa9205e28627b071c705b24a630f86628`, draft PR #18. December 2, 2026. **Local real-provider stew retest PASS on the first attempt; cache/reload/progress and shutdown PASS. PR #18 remains draft and HOLD for separate compatibility/coverage decisions.** This document does not authorize production release or an architecture change.

## Scope and gates

One new disposable local PostgreSQL/synthetic-auth session and one fresh Free owner. Reuse the explicitly clarified chickpea/vegetable stew from Assignment 02I, household two. No hosted database or production records. No planning provider work: reservation/claim/finish seed the unchanged six-dinner replay locally. Existing dedicated credential is entered privately into the owner's hidden terminal prompt, stays in the broker process and is never passed to the Next child environment or arguments.

Maximum zero planning / two recipe / two total outbound attempts, including errors and corrections. One job and recipe binding, durable attempt reservation before transport, no SDK retries and freeze-on-uncertainty. Every planning request and third recipe are denied before transport; 13 focused accounting/scope tests pass. Prior ledgers remain closed and are hash-guarded, not rearmed. The fresh helper uses separate `assignment02j-*` artifacts and verifies 217 reviewed runtime files plus its own checksum before asking for the key.

Rechecked [official model pricing](https://developers.openai.com/api/docs/models/gpt-6-luna): standard input $0.10/million, cached input $0.01, cache writes $0.125, output $0.50; 1,050,000-token context. Requests enforce default tier, low reasoning, JSON text only, 32,768 input-message bytes and 3,500 output tokens, with a 40-second transport timeout. The conservative estimate deliberately overcounts full-context input plus cache writes at long-context rates and adds a 10% uplift: `2 * (1050000 * (.20 + .25) / 1e6 + 3500 * .75 / 1e6) * 1.1 = $1.045275` excluding tax. This is below the approved $5 estimate, not a guaranteed provider-side monetary cap.

The corrected application passed 32 focused tests, TypeScript, ESLint and its standard `.next` production build; 453 source hashes matched. Those completed checks are reused. Only bounded-accounting/scope checks were rerun for this assignment; no paid work occurred during preparation.

## Selected meal

Cooked chickpeas and Tomatoes stew, two servings: cooked chickpeas 1 cup; tomatoes 2 each; onions 1 each; carrots 1 each; garlic 2 cloves; olive oil 1 tbsp; salt 0.5 tsp; black pepper 0.25 tsp; water 1.5 cups. Source maximum is 45 minutes, within the saved under-one-hour preference. Stovetop only. The other pantry ingredients remain unchanged; dry white rice is not substituted with cooked rice.

## Live result and quality checks

One View Recipe action produced a schema-valid result, HTTP 200, without correction. Actual usage: **643 input + 230 output = 873 tokens** (including 56 reasoning tokens in the output total). Cached/write tokens were zero. Estimated standard token charge **$0.0001793 excluding tax**, not an invoice. Provider transport took 3.279 seconds; that is not a measurement of the complete UI journey. No second recipe call, planning call, hosted connection or uncertain outcome occurred.

| Stage | Literal code | Exact ingredient IDs | Minutes |
|---|---|---|---|
| 1 | `chop` | 1, 2, 3, 4 | 8 |
| 2 | `heat` | 5 | 1 |
| 3 | `saute` | 2, 3, 5 | 10 |
| 4 | `saute` | 2, 3, 4, 5 | 1 |
| 5 | `mix` | 0, 1, 6, 7, 8 | 1 |
| 6 | `simmer` | 0, 1, 2, 3, 4, 5, 6, 7, 8 | 18 |
| 7 | `serve` | 0, 1, 2, 3, 4, 5, 6, 7, 8 | 1 |

Ingredient IDs are zero-based in the nine-ingredient list above. Stage durations sum to 40 minutes; the declared 45 minutes includes the required five-minute allowance for reaching a simmer and equals the source maximum. The original 45-minute estimate remains unchanged.

### Ten documented quality and reliability checks

| Check | Actual evidence / result |
|---|---|
| 1. Literal contract and references | PASS: all seven exact codes and server-computed ingredient ID sets; no prose in action fields, missing ingredient or duplicate allocation |
| 2. Time and equipment | PASS: durations 8/1/10/1/1/18/1, all in range; 40 + 5 = 45 minutes, within original maximum and current preference; stovetop preserved |
| 3. Amounts, forms and servings | PASS: unchanged nine quantified ingredients, cooked chickpeas, two servings; no raw/dried substitution or extra food |
| 4. Sequence, heat and repeated references | PASS on inspection: small dice/mince first; one oil addition; soften carrot/onion, then brief garlic; measured liquid/legumes, simmer and serve |
| 5. Hydration and doneness | PASS for contract/guidance: listed 1.5 cups water, partial lid, tenderness and multiple-place reheating check, no unlisted top-up; stop if liquid/time/doneness is inadequate |
| 6. Recognizable practical meal | Plausible vegetable/chickpea stew on inspection; two modest portions. Physical yield, satiety, nutritional adequacy, actual timing and cooking safety NOT TESTED or certified |
| 7. Clear rendered instructions | PASS: all seven server-rendered strings match actual browser text; ingredients and steps readable at 390px with normal modal scrolling |
| 8. Current stock and shopping | PASS: measured quantities unchanged; reload requires explicit reconfirmation; nine requirements covered and no purchases/$0 after confirmation |
| 9. Cache, reload and progress | PASS: close/reopen then full page reload retained identical recipe, 1/9 ingredient and 1/7 step checkoffs, resuming at step 2; final ledger still one attempt |
| 10. Accounting, isolation and cleanup | PASS: fresh synthetic Free owner and owner-scoped seeded source; 13 bounded accounting/scope tests; 0 planning/1 recipe/0 corrections; helper/ports stopped, ledger closed and prior three ledgers unchanged |

The earlier full physical Chrome restart is retained as Assignment 02I evidence; this assignment tested full page reload, not another browser-process restart. Mocked auth/database/dispatch and seeded planning are distinct from the **real** recipe-provider response. Ordinary/foreign/malformed/restriction negative tests and the production build are reused from the verified target; no safety rule was relaxed.

### Exact rendered recipe

**Cooked chickpeas and Tomatoes stew — 45 minutes, serves 2.** Ingredient amounts and preparation forms are listed above. The following seven strings exactly match the actual browser output, including the existing unit wording:

1. Prepare the listed produce (2 each Tomatoes, 1 each Onions, 1 each Carrots, 2 clove Garlic cloves): scrub the carrots and dice them small; peel and dice the onions; peel and mince the garlic; chop the tomatoes. Keep the prepared ingredients separate and retain their entire measured amounts. Allow 8 minutes.

2. Put all 1 tbsp Olive oil in a saucepan. Warm over medium heat for 1 minute(s), without smoking. This is the only oil addition.

3. Add the measured carrots and onions to that same oil. Cook over medium heat for 10 minutes, stirring, until the onion softens and the carrot begins to soften. Do not add more oil.

4. Reduce to medium-low. Stir the measured garlic into the same vegetables for 1 minute(s), until fragrant; do not brown or burn it.

5. Add 1 cup Cooked chickpeas, 2 each Tomatoes, 0.5 tsp Salt, 0.25 tsp Black pepper, 1.5 cup Water. Stir for 1 minute(s). These are the remaining measured ingredients, each added once; the legumes are already cooked, never dried substitutes.

6. Bring the mixture to a gentle bubbling simmer over medium heat, then reduce to low and partially cover. Simmer for 18 minutes, stirring occasionally, until carrots are tender. Check reheated cooked legumes/stew in several places with a food thermometer: at least 165°F/74°C. Timing alone is not a doneness or safe-storage check. Use only properly stored cooked legumes; uncertain handling cannot be repaired by reheating. If the measured liquid runs out or doneness is not reached within the plan's time, stop and review the meal rather than adding unlisted liquid or serving it underdone.

7. Turn off the heat. Divide the entire stew into 2 portions, allowing 1 minute(s) to serve. No additional sides, sauces or garnishes are included.

### Evidence and closure

Private evidence: `C:\Users\hooks\Documents\Codex\assignment02j-runs\2026-12-02T17-52-45-386Z-8faa4ee9` contains the exact permitted synthetic provider JSON/usage, ledger, immutable replay, accepted rendered recipe, verification receipt, browser text snapshots and cleanup receipt. Provider request identifiers remain private. No private credential was read or retained in reports.

Screenshots outside Git: `assignment02j-cook-390.jpg`, `assignment02j-recovered-cook-390.jpg` and `assignment02j-shop-390.jpg` under `C:\Users\hooks\Documents\Codex`. Closure independently read from `cleanup.json`: PASS at `2026-12-02T17:58:22.103Z`, one attempt preserved, no verifier provider call. No ledger was rearmed.


## Architecture review — no implementation

The server already fixes the method, seven action codes, ingredient references, timing bounds and every human-readable instruction. The model currently chooses bounded durations and repeats server-known codes/IDs. It cannot contribute a new technique, ingredient, side or natural-language instruction. The Assignment 02I failure demonstrated an extra schema-failure mode rather than useful culinary variation.

| Approach | Reliability and culinary usefulness | Extensibility / maintenance | Response time / ongoing cost |
|---|---|---|---|
| Deterministic supported method | Eliminates provider format/retry failures; same provenance, stock, restriction, equipment and method checks remain mandatory. Does not prove doneness, yield or physical practicality. | Explicit versioned methods and reviewed timing profiles; reliable parameter bounds matter more than selecting arbitrary range endpoints. Each new method needs recipe/physical review. | No provider latency or token charge for that method; database verification and support/maintenance remain. |
| Current AI-assisted method | Model selects times within bounds but adds no new method or instruction content. Validation can reject output and must continue to do so. Culinary benefit of variable times is unproven. | Prompt/schema/validation coupling and provider regression monitoring, plus the same recipe-method review. Broader free-text AI would need much more validation and is not proposed as a fallback. | One provider call normally, one correction at most; network latency and measured token charges, including failed responses. |
| Hybrid method library | Deterministic reviewed methods for supported meals; AI may help select a supported method or plan within its verified limits. Unsupported food/form/technique still blocks. | Separate planner creativity from a versioned, explicit Cook capability contract. Any AI-generated method needs its own checks/review; no automatic elevation to reviewed status. | No extra Cook request for covered deterministic methods; optional selection/planning calls retain bounded accounting. Larger method-library curation cost. |

Recommendation for owner consideration under IMP-009: prefer deterministic timing/rendering for this already fixed method after appropriate timing/yield review. The existing mocked 40-minute candidate passes current method bounds; that is engineering evidence only, not authorization to ship it or proof of physical feasibility. Do not choose minimum durations simply to fit a user's limit. A hybrid reviewed-method library is a plausible longer-term extension. No architecture change was made during this assignment.

## Release limitations and options

### Thirty-day provenance and ordinary/Vault compatibility

`resolveRecipeProvenance` requires a completed owner-scoped generation record created within 30 days for **ordinary as well as Pantry Only recipes**. An explicit plan ID does not override that age limit. Legacy requests without an ID search only the owner's newest 100 completed records in that window and reject ambiguous original contexts. Cache display also performs this verification; the existence of a cached recipe is not a bypass.

Consequences: older ordinary meals and indefinitely saved Vault recipes can remain stored but lose usable Cook/cache access with HTTP 410. Even a newer legacy meal can fall outside the latest-100 search. A generation record can be absent without any saved-content deletion. Regenerating a new plan is the current error's workaround, but does not preserve the owner's original saved recipe workflow. This is a material release-compatibility issue, separate from a successful stew test.

Options requiring a separately reviewed implementation decision: (1) retain a compact, immutable owner-bound recipe provenance record independently of transient job retention; (2) preserve a server-signed/versioned canonical recipe snapshot with saved Week/Vault content, with owner checks, key rotation and original/current restriction handling; or (3) extend validated provenance retention with a bounded storage/cleanup policy. Durable schema or hosted-signing changes require separate approval. Migrate/backfill only from verifiable authoritative sources; never certify arbitrary legacy client JSON. None of these options should disable authorization or accept altered recipes just to recover access.

### Planning versus Cook coverage

The six-dinner replay passes quantified planning validation, but **only two of six meals pass the current Cook method eligibility predicate**: the selected chickpea/tomato stew and the cooked-black-bean/chickpea ragout. The four dry-rice meals fail; one also declares too little time, and the pilaf misses the required stew composition. This was a deterministic read-only check of the exact preserved fixture, not another provider generation or a live Cook test of the ragout.

Therefore Pantry Only planning can currently offer validated, purchase-free meals that cannot subsequently obtain instructions through the application. The two eligible compositions also do not establish broad practical Cook coverage. This should block describing the experience as a complete general-purpose Pantry Only product.

Options: constrain confirmed plans to explicit supported/versioned Cook methods before accepting them; show unsupported ideas as clearly labeled exploratory suggestions rather than Cook-ready dinners; and/or expand a reviewed method library with product-specific hydration, technique, portions and complete quantities. Preserve user time/equipment/stock/diet rules and avoid replacing variety with repeated stews merely to meet a dinner count. These are proposals, not changes included in this retest. Retain IMP-006, IMP-008 and IMP-009.

## Release recommendation

HOLD draft PR #18. The successful bounded stew retest establishes only this local method/provider path. It does not resolve ordinary/Vault provenance compatibility, unsupported plan-to-Cook coverage, hosted end-to-end operation or physical cooking safety. The smallest next product decisions are durable saved-recipe provenance and an explicit plan-to-Cook capability policy, followed by separately reviewed implementation. A further identical paid stew run is unnecessary. No migration, production deployment, merge, entitlement change or other-application/PR #9 modification is authorized.
