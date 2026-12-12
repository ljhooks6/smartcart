# Assignment 16 — Guided Cook and measured pantry recovery

## Architecture decision

Use AI to propose varied meals. For a new confirmed Pantry Only dinner, the planner must supply an implemented method and exact measured ingredients. The same method library validates the result and renders Cook. Signed, owner-bound recipe proof includes the method, original settings and exact recipe version. Cook checks current household restrictions, available equipment, the original time limit and measured stock before serving instructions. The server checks the current household revision again before returning newly rendered instructions. Cache proofs bind instructions, method metadata, the owner and current settings. An ordinary Pantry + store recipe retains its existing generation and cache path.

This design removes an instruction-model call for each supported Pantry Only recipe opened for the first time. A verified reload uses cached instructions and makes no model call. Pantry Only planning retains its existing bounded initial and correction requests. More flexible AI-assisted recipe methods remain possible after a method-specific validation design can verify that the result fits the same ingredient, technique, time and quantity rules. Deterministic methods favor repeatability and low latency. Review and maintenance are per method and per version. Ordinary AI assistance retains breadth at the cost of more validation and provider dependence.

## Method coverage

| Method | Readiness and limits |
| --- | --- |
| Stovetop legume stew v1 | 12 min prep, 32 min cook; servings 1–4. Already-cooked chickpeas or black beans, plain carrots, onions, tomato and measured water and oil. Uses a lidded saucepan and a food thermometer. |
| Vegetable and legume skillet v1 | 10 min prep, 21 min cook; servings 1–4. Already-cooked legumes, small-diced vegetables, oil and measured water; wide lidded skillet and thermometer. |
| No-cook legume salad v1 | 15 min prep; servings 1–4. Freshly opened intact commercial canned chickpeas or black beans, drained and measured; raw cucumber and tomato; knife and clean board. |
| Fresh fruit cups v1 | 9 min prep; servings 1–4. Apples and bananas by count; knife and clean board; Sweet Treat only. |
| Dry rice or other dry grains | Unsupported. A specific product's instructions, suitable equipment, measured hydration and cooked-to-dry accounting require validation before eligibility. Matching units cannot verify cooked yield. |
| Other techniques and forms | Raw animal proteins, frozen produce, unidentified or package-only amounts, dry legumes, pasta, stir-fries and oven dishes remain outside the deterministic method library. Ordinary recipes retain their existing validation. |

Count-based produce has controlled per-serving quantity bounds and assumed household produce sizes. The instructions use observable texture and measured temperature checks for heating previously cooked legumes. They direct the cook to stop when measured liquid runs out or safe doneness cannot be verified. The accepted methods have automated and synthetic integration evidence. Physical cooking, taste, nutrition, broad pantry variety and thermometer availability have yet to be established. Food-safety references are [FDA produce handling](https://www.fda.gov/consumers/consumer-updates/7-tips-cleaning-fruits-vegetables) and [USDA reheating](https://ask.fsis.usda.gov/article/How-do-I-reheat-leftovers-safely).

## Preserved PR #18 replay

The fixture is the six accepted meals from Assignment 02G. The historical result was two Cook candidates. With explicitly clarified forms, two are still eligible. Four dry-rice dishes still require preparation evidence. The planner now filters unsupported meals before confirmation and explains an honest partial result. The salad and skillet broaden useful coverage on measured synthetic fixtures and fruit cups cover a treat. Changing a confirmed meal requires full measured replanning for cumulative stock; existing replacement provenance continues to issue an independently signed version for ordinary replacements.

| Replay meal | Before | Assignment 16 |
| --- | --- | --- |
| Black Bean and Rice Skillet | Unavailable | Rejected before confirmation · dry rice |
| Chickpea Tomato Stew | Eligible after form clarification | Eligible · stovetop stew at 44 min |
| Vegetable Chickpea Stir-Fry | Unavailable | Rejected before confirmation · dry rice and unsupported technique |
| Simple Bean and Vegetable Soup | Unavailable | Rejected before confirmation · dry rice |
| Chickpea and Carrot Rice Pilaf | Unavailable | Rejected before confirmation · dry rice |
| Hearty Tomato and Bean Ragout | Eligible after form clarification | Eligible · stovetop stew at 44 min |

## Free pantry recovery

The current device stores only the ingredients used by the active validated generation, scoped to its authenticated owner and selected batch. Original measured quantities and timestamp remain separate from current edits. Recovery requires explicit reconfirmation, preserves newer explicit changes and expires after seven days. If inventory is missing or uncertain, an exclusively Pantry Only shortfall remains a pantry check instead of a suggested purchase. Same-origin browser storage, same account and matching active plan are required. Clearing the device data removes it. Sign-out and account switching hide the account’s data. A deleted account can no longer use recovered data; local browser data removal remains a device action. Plus retains existing reusable cloud pantry storage and cross-device access. There is no migration or entitlement expansion.

Kitchen capability and stock status are separate. Completing the guided checklist changes only version-scoped progress and never causes a physical stock transaction or creates leftovers. Existing calendar, dinner capacity and Vault move semantics remain.

## Signing-key release runbook

1. In isolated staging, use dedicated cryptographic randomness of 32 bytes per key and a distinct non-secret identifier. Configure the server-only value as a comma-separated ring of identifier and 64 hexadecimal characters joined by a colon. The first entry signs; every retained entry verifies. Use the approved secret manager for the ring and independent encrypted recovery. Never paste values into tickets, logs, source, receipts or client-visible environment.
2. Use synthetic fixtures to test issuance and verification, then stage the next key first and retain the previous key. Verify both existing meal and instruction proofs, and confirm new artifacts use the new identifier. Unknown or malformed configuration fails verification. During incident response, remove a compromised key only through reviewed rotation; identify affected saved recipe versions and preserve underlying content.
3. Test recovery by restoring the original key through the approved secret system into isolated staging and verifying a known synthetic artifact. If key material is lost, ownership or content alone cannot verify an older signature. Preserve the content and fail closed for generation-derived Cook. A newly validated plan can obtain a fresh proof.
4. Keep the new verification keys during a rollback. The predecessor verifies its own format; pre-Assignment 16 strict readers do not recognize the newly signed method field. Keep stored recipe JSON intact. Expect new method-bound instructions to be temporarily unavailable if reverting directly to the older binary. Restore the compatible release to recover them; never strip proof or method fields or silently downgrade to ordinary generation.

Release remains gated on owner-approved key provisioning and a protected environment with established isolation. Production data, entitlements and hosted credentials are outside this development assignment.

## PR #18 disposition

| Item | Disposition on the Assignment 15/16 stack |
| --- | --- |
| Saved-recipe retention and latest-100 lookup | Covered for new signed sources by Assignment 15. Legacy content remains accessible with its existing verification limits. |
| Free active-plan pantry recovery | Implemented on the current device. Expiration, storage deletion, interruption and account changes require the documented recovery behavior. |
| Pantry Only quantity validation and preparation forms | Shared measured allocation and conservative form checks retained. New method rules fail closed when form or technique is unsupported. |
| Recipe-cache binding and replacement provenance | Owner, version, settings and instruction binding retained. Measured Pantry Only replacements require a new plan. |
| Planning-to-Cook coverage | The mismatch is addressed for new confirmed plans. Four historical dry-rice recipes remain unsupported. |
| Deterministic architecture | Implemented for three savory families and one fruit treat. Coverage expansion remains incremental. |

Keep PR #18 open and unchanged until founder review accepts this stack and confirms its residual differences. Integrate Assignment 15 first, provision and rehearse signing keys separately, then adopt Assignment 16. Assignment 17 should consume these validated identities and preserve the distinction between measured confirmation and exploratory ideas. Physical stock transactions, serving rescaling, yield and leftovers remain deferred.

## Verification and quality review

The final isolated run passed 458 tests, TypeScript, changed-file ESLint and the standard Next.js production build. Chrome inspected synthetic Free, Plus and administrator states. Measured viewport widths were 320, 390, 768, 1024 and 1440 px. Document scroll width matched its available client width for Cook at all five. The loopback job was reserved, claimed, persisted and saved once. The worker made one mock planning request. Guided Cook and reopening its cache made zero provider requests. The pinned prototype and local screenshots are embedded in the offline companion report.

| Review pass | Evidence or limit |
| --- | --- |
| Contract compatibility | The preserved replay rejects four dry-rice dinners before confirmation. Unidentified forms and packaging fail targeted tests. |
| Cumulative quantities | Automated allocation tests reject stock reuse. Chrome showed a half-cup shortfall as a pantry check and no purchase. |
| Method practicality | Fixed stages sum to the reported time, account for each ingredient once and describe observable conditions. Physical trials remain open. |
| Planning and persistence | A bounded partial plan was returned, then assigned to Monday and saved. Planned quantities and two servings persisted. |
| Owner and provenance | Signed source, different owners, data tampering and stale settings are covered by API tests. Separate Plus/Admin browser sessions did not show the Free owner's inventory. |
| Pantry recovery | Reload required confirmation. The first browser run exposed a state reset after confirmation. The corrected run resumed at step two and kept the later 0.5 cup edit after sign-out, tab reopening and reauthentication. |
| Keyboard and semantics | Chrome showed an accessible dialog name, labelled controls and progress; Enter advanced and focused the next step, and Escape restored focus. Spoken screen-reader and physical-device testing remain open. |
| Responsive layout | Actual Chrome checks cover the five requested viewports. The measured width excludes Chrome's scrollbar where visible. |
| Legacy, cache and rollback | Existing Vault instructions opened with provenance caveat. Tests cover signing-key rotation, loss, proof and cache tampering. Old binaries cannot verify the new signed method field. |
| Entitlements and accounting | Regression tests preserve Plus cloud pantry and Free boundaries. A synthetic plan and Cook completed with zero external requests. Step checkoffs left Pantry stock unchanged. |
