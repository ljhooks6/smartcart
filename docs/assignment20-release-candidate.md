# Assignment 20 release register

## Release status

| Gate | Evidence and remaining decision |
|---|---|
| Local candidate | Synthetic data, real Chromium, and native PostgreSQL 17.11. The founder walkthrough used loopback with one mock planning request and zero external provider calls. See verification below. |
| Hosted founder review | Blocked on a separate Supabase database, Auth project and credentials. The connected MealCaddie organization showed `SmartCart` as its only visible project and no development branches. The Vercel project is `smartcart`. Protection at Vercel cannot isolate shared upstream services. The candidate branch is excluded from automatic Vercel deployments. |
| Controlled pilot | Requires isolated hosted checks, founder review, support ownership, approved privacy/deletion policy and provider validation or an explicit mock-only pilot scope. |
| Production | Requires a verified real-data encrypted restore, production signing-key custody, approved migration manifest, rehearsed cutover/maintenance and separate release approval. |

## Integration manifest

| Source | Reviewed head | Scope |
|---|---|---|
| Production main | `b72f8656b81516a68cfa30a98d48a03ba8436ab3` | Production reference |
| #20 | `daa99c4` | Settings continuity and accessible confirmations |
| #21 | `23dfb2c` | Application shell and navigation |
| #22 | `999905b` | Today, Pantry and Shopping |
| #23 | `7f0738c` | Durable recipe provenance and ingredient identity |
| #24 | `66f6ca0` | Integrated planning and Guided Cook |
| #25 | `1904149` | Purchase and Pantry inventory transactions |
| #26 | `b5d33f1` | Cooking transactions and prepared portions |
| #27 | `bd4af112cf82721543607913abd19adc5031181a` | Integrated rehearsal and compatibility fixes |

The #27 base was 13 commits ahead of main and zero behind, with 139 changed files. Assignment 20 adds dependency updates, an additive write-maintenance migration and API, and verification tooling. Keep the stacked draft base so its own review shows only this increment. For a later release, fast-forward or merge the reviewed cumulative ancestry in a single coordinated change after checking the then-current main; avoid intermediate production deployments. Preserve drafts and exclude PRs #9, #18, #19 and unrelated beta work. The [Assignment 19 register](assignment19-release-register.md) records the approved Figma reference, design decisions, deferred work and prior evidence.

## Dependency advisories

`npm audit --omit=dev` before recorded 11 affected package entries (8 high, 3 moderate, 0 critical). After the update, the runtime scan reported zero. These counts include dependency chains and reflect the registry at scan time. `npm ci --ignore-scripts` reproduced the lock, and `npm ls` resolved the scoped overrides without invalid peers. The existing Vercel Queue remains on `0.8.0` and Next stays on `15.5.29`. Registry receipts include all advisories and affected ranges.

| Package and scope | Advisory, observed exposure and disposition |
|---|---|
| Zod `3.25.76` / `4.1.11`, direct and transitive runtime, high | Oversized constrained collection validation can consume memory. Request validation is on an application boundary. Use `4.6.7`, including the Vercel CLI config dependency edge. `@vercel/cli-config 0.3.1`, `@vercel/oidc 3.8.10` and OpenAI `4.104.0` were reported through this chain. Migrated to OpenAI `6.49.0` with a compatible Zod peer. Verified schemas, server build and mock model transport. [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) |
| form-data `4.0.5`, transitive runtime, high | Multipart handling. The planning routes use structured completions and the rehearsal exercised that format. OpenAI 6 removes this dependency from runtime. [GHSA-hmw2-7cc7-3qxx](https://github.com/advisories/GHSA-hmw2-7cc7-3qxx) |
| minimatch `10.2.6`, transitive runtime, moderate | Glob resource use in the Queue's internal deployment path handling. Review found no app-provided user glob. Scoped `11.0.12` retains the callable `minimatch` export with the existing Queue client. Actual hosted queue dispatch remains untested. [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4), [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) |
| PostCSS `8.4.31`, Next transitive runtime, high | CSS parsing and processing. App build processes trusted source styles. Patched Next's nested copy to `8.5.34`, verified equivalent dependency resolution and standard build. [GHSA-6g55-p6wh-862q](https://github.com/advisories/GHSA-6g55-p6wh-862q), [GHSA-fxqj-rqcc-2cmp](https://github.com/advisories/GHSA-fxqj-rqcc-2cmp), [GHSA-qx2v-qp2m-jg93](https://github.com/advisories/GHSA-qx2v-qp2m-jg93), [GHSA-r28c-9q8g-f849](https://github.com/advisories/GHSA-r28c-9q8g-f849) |
| Sharp `0.34.5`, Next transitive runtime, high | Image decoder dependencies; app uses `next/image` for product imagery and branding. Patched to `0.35.6`; verify hosted optimizer for the exact deployment and architecture. [GHSA-f88m-g3jw-g9cj](https://github.com/advisories/GHSA-f88m-g3jw-g9cj), [GHSA-rgj7-g3m4-5g8c](https://github.com/advisories/GHSA-rgj7-g3m4-5g8c), [GHSA-wq5f-xc86-pv6w](https://github.com/advisories/GHSA-wq5f-xc86-pv6w) |
| ws `8.20.0`, Supabase transitive runtime, high | WebSocket frame/transport handling. SDK loads transport; application account and inventory calls use Auth and REST/RPC. Patched to `8.23.2`. [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr), [GHSA-58qx-3vcg-4xpx](https://github.com/advisories/GHSA-58qx-3vcg-4xpx), [GHSA-96hv-2xvq-fx4p](https://github.com/advisories/GHSA-96hv-2xvq-fx4p) |

Full-tree scan reports the following 12 development dependency package entries. These tools can process code/configuration at build or lint time. Remaining risk includes untrusted source and configuration in CI; use trusted builds and update compatible tooling before widening contributor/build access. The runtime scan used npm's standard scope option and the full scan remains in the evidence. Identifiers below resolve under `https://github.com/advisories/`.

| Development package and installed version | Severity and direct advisory or dependency path |
|---|---|
| `@humanfs/node 0.16.7` | Moderate, GHSA-p498-v437-472g |
| `@typescript-eslint/eslint-plugin 8.58.0` | Moderate, `type-utils` and `utils` |
| `@typescript-eslint/parser 8.58.0` | Moderate, `typescript-estree` |
| `@typescript-eslint/type-utils 8.58.0` | Moderate, `typescript-estree` and `utils` |
| `@typescript-eslint/typescript-estree 8.58.0` | Moderate, `minimatch` |
| `@typescript-eslint/utils 8.58.0` | Moderate, `typescript-estree` |
| `baseline-browser-mapping 2.10.13` | Moderate, GHSA-w5vr-8v7q-w6rv |
| `brace-expansion 1.1.13, 5.0.5` | High, GHSA-3jxr-9vmj-r5cp, GHSA-6j4f-fj2g-mc7p, GHSA-jxxr-4gwj-5jf2, GHSA-mh99-v99m-4gvg, GHSA-q2hr-2g5m-vwhr, GHSA-qhr7-859c-m2p7, GHSA-rgw5-rvv9-x895 |
| `browserslist 4.28.2` | High, GHSA-73wf-gq98-2v4g, GHSA-c83g-rgw3-j3cx |
| `js-yaml 4.1.1` | High, GHSA-2883-xcg3-v3hh, GHSA-52cp-r559-cp3m, GHSA-5p4m-2wfm-xmqj, GHSA-h67p-54hq-rp68 |
| `minimatch 10.2.5` | Moderate, GHSA-c859-jr93-m5j4, GHSA-g3hv-75wg-m249 |
| `postcss-selector-parser 6.1.2` | Moderate, GHSA-rj75-hqrm-r3gf, GHSA-w9m9-85wc-3x92 |

## Hosted isolation and founder access

Use an empty dedicated Supabase project if one can be authorized at no additional cost. The four Free slots were reported occupied and repurposing another app is excluded. The account returned a `$0` project tariff quote; that does not verify slot availability. No existing branch was visible. The branch quote was `$0.01344/hour` (about `$9.68` for 30 days), excluding plan requirements and applicable usage. A separate paid organization starts at `$25/month` before usage. A second Vercel project or protected Preview can isolate deployment access but still needs a separate database/Auth target. A hosted mock-only shell would not establish the requested Auth, reservation, queue, transaction and storage integration. [Supabase pricing](https://supabase.com/pricing)

Once a resource is approved, verify its project ID and empty Auth, Storage and app schema before any configuration. Apply the checked migrations only there. Use branch-specific protected Vercel settings, the Preview hostname only, a separate service credential and synthetic signing keyring. Use a dedicated queue/project and worker binding or a proven mock dispatch with live-queue checks clearly open. Ensure no production aliases, shared credentials, cron execution, paid provider, mail delivery or Stripe events. Seed synthetic Free, Plus, denied and admin accounts after checking role grants; keep invitation acceptance and existing consent conditions. Provide the founder an authenticated Preview link and privately delivered synthetic sign-in details only after verifying its commit and fixture. Never include login links or credentials in evidence. Teardown the Preview routing, synthetic credentials, queue bindings and isolated project/branch at the approved end date.

## Account deletion and retained data

The test-only executor has no hosted connection or application endpoint. It requires an authorized distinct operator and a confirmed request in review, binds owner and request, blocks synthetic admission, revokes synthetic sessions, drains expired access and running work, cancels queued work, stops for active billing, and commits or rolls back the owner deletion and detached recovery ledger together. An isolated restore must reconcile erased owners against the authenticated ledger before any restored database serves reads or accepts writes. The HMAC subject is pseudonymous and must be access-controlled. It is not anonymous while the identification key exists.

| Data | Rehearsed treatment and decision |
|---|---|
| Auth, profiles, preferences, owner sessions, username, Week, Pantry, Vault, shopping extras, revisions, receipts, claims, prepared batches, jobs, usage, entitlements | Owner deletion in rehearsal, including verified foreign-key cascades. Production still needs real Auth sign-in/refresh fencing, JWT expiry and in-flight work handling, actual Storage/signed-link inventory and a reviewed exhaustive live-schema map. |
| Consent/legal, beta applications and invitations, billing | Rehearsal can remove or retain detached minimum counts with an explicit future expiry. A founder and appropriate reviewer must approve purposes, minimum fields, retention periods, legal holds and approval/audit access. Billing support must resolve active billing separately. A count does not replace any retention evidence later found necessary. |
| Administrative and external-service records | Specify minimal operator decision history and retention. Review processors, mail, payment, queue and storage deletion obligations and processing windows before activation. App deletion does not cancel paid service or prove processor erasure. |
| Free device storage and backups | Sign-out owner scoping and device recovery stay intact. Provide owner-directed clearing on each device as required; server cannot erase offline browsers. Keep separately secured erasure ledger until affected backups expire and run reconciled restore before opening access. |

The synthetic test covers retry, wrong owner/operator, pending work, transactional rollback on an unknown FK, unrelated owner data, retained records and refusal of a tampered restore ledger. No real deletion or external requests took place. [Supabase signed-upload behavior](https://supabase.com/kb/troubleshooting/storage-uploads-continue-via-signed-urls-after-account-deletion-6be764), [FTC data retention and minimization guidance](https://www.ftc.gov/business-guidance/resources/protecting-personal-information-guide-business)

## Migration, maintenance and rollback

| Order | Exact SQL file | SHA-256 |
|---|---|---|
| 1 | `20261205160000_transactional_pantry_inventory.sql` | `95beebd860c97186ba469cf30ee84c26608c1d1f1ab1740d69167d8983158149` |
| 2 | `20261205180000_cooking_and_prepared_batches.sql` | `fd0f58590986d897aad5e16df907d6c6c343e573bb9b1dc2a7ca8dad39fd5289` |
| 3 | `20261210210000_guard_legacy_week_completion.sql` | `072d606c255366ab9df647affc26f679c74f31cee9db28f65466257985407fa2` |
| 4 | `20261210214227_inventory_write_maintenance.sql` | `382acfb5509151531c023ed79b7f973267404c2d791157097af0e1305e53524b` |

Production preflight must prove exact file/wrapper hashes, database identity, migration history, owner and permission baseline, old-client cutover plan and verified real backup. Apply only missing approved versions in order with each migration's transaction guard; verify row counts, RLS, roles and grants without role impersonation, constraints, existing saved data and date-occurrence fingerprints, signed Vault/Week content and the applied migration history before release. Test with a protected compatible release linked to its verified keyring. On failure stop further migrations/deployment and recheck what committed. Preserve additive schema and recipe proofs and recover forward.

The fourth migration defaults to open. For approved maintenance, a database operator runs a short explicit transaction with `SET LOCAL lock_timeout = '5s'` and `UPDATE mealcaddie_private.inventory_release_control SET paused = true WHERE singleton RETURNING paused`; expect one row and verify the service status. The trigger waits for an already-protected write to finish and vetoes new revision, Pantry and Week writes. The compatible client fails closed if status is unavailable; owner reads and completed receipt replay remain available. Confirm old clients are disconnected or reloaded at cutover. A device still running old JS can retain a local write until the new version opens the database; an already-started IndexedDB transaction may finish. The new version performs an in-place v3 upgrade and rejects older explicit versions after upgrade. Keep the compatible build active, keep the ordered keyring, and never reset IndexedDB, replay consumption as raw stock or roll back to a binary that cannot read the new data. Resume with the same transaction setting `paused = false` only after owner/receipt/portion checks and a postflight. A timed-out control change is not proof of pause.

## Encrypted recovery and key custody

Synthetic native backup used a consistent PostgreSQL snapshot and streamed binary archive to age v1.3.2. Recovered wrapped identity separately in the rehearsal, rejected corrupted ciphertext, matched stream hashes, restored under network-none/read-only-root with no host mounts or ports and verified effective 1 GiB/zero swap before handling data. Checked relationships, inventory, Vault and Week, receipt/claim replay, entitlements, SQL permissions and a new post-restore transaction. Cleaned temporary artifacts and container. Synthetic proof is independent of an original plain identity, with physical off-device retrieval outside its scope.

| Evidence | SHA-256 |
|---|---|
| Synthetic encrypted artifact | `0a7a05dddbe9bd545f1c4515f0c5b78af93c7f3d63317f73c08e11d99d43c537` |
| Original and decrypted stream | `6a4be6800651564730bada05321bd8f8d22bd04ee1ae0864e55e5820a8ee2ac6` |
| Restored application state | `d40104bf950afd8557a7444017b4f68643ef3568732a4fdcd6497b96a603a71f` |

Production preparation uses the reviewed exporter design against the verified SmartCart project with the approved host and certificate `verify-full`, private owner-entered credential and scoped consistent snapshot. Update and separately verify the exporter manifest for the deployed pre-cutover schema and exact recovery scope. Recover application owner relationships and data, including Week, Vault, Pantry, inventory revisions, purchase/cooking receipts, collection/completion claims, prepared batches, entitlements and relevant schema/RLS, grants and migration history wherever deployed at capture. Supabase Auth passwords, sessions, MFA, external Stripe, mail, queues and storage provider state are outside this partial restore. The earlier production backup stopped at connection, with no real export or restore. Resolve the owner-approved credential handoff and read-only connection diagnostic before authorizing another export; never reset credentials as part of this candidate.

The owner controls the existing age public recipient, passphrase and off-device identity. Local proof passed previously; Drive, Android and written fallback are owner-confirmed, with independent receipts unavailable. Proposed production destination `C:\Users\hooks\MealCaddie-Recovery\pr10\<UTC-run-id>` is outside Git and sync; verify owner-only ACL, encryption and exact destination again. Retain the encrypted artifact and sanitized checksums for 30 days, subject to approved requirements. Restore only in isolated protected storage, check live no-swap and verify SHA, restore schema/relationships and replay invariants, reconcile deletion ledger, and remove the scoped container and temporary data. If the engine becomes unavailable, preserve ciphertext and leave the target isolated. Once Docker is back verify the exact run ID/label before approved scoped cleanup; never remove an unrelated container. No plaintext dump or production secret appears in arguments, shell files, logs or receipts.

`MEALCADDIE_RECIPE_KEYS` uses ordered `id:64-hex` entries. An authorized custodian generates 32 CSPRNG bytes per key, uses a unique 1–24 character public ID, and provisions the complete ordered keyring in server-only secret management separately for each environment. The first key issues new proofs; retain previous keys while any Week, Vault, verified cache or rollback depends on them. Restore the full ordered keyring from an independently protected off-device copy; verify new and old proofs, snapshot and owner binding, changed restrictions, cache rejection and cook claims before cutover. Never recover or rotate by overwriting the only copy. Plan careful migration of affected content before removing a key unless incident response requires targeted revocation. The previously rehearsed key rotation, missing-key failure, cache and recovery checks used synthetic keys only.

## Verification and ten quality passes

The final integrated regression run passed **495 of 495** with zero skips. ESLint and TypeScript passed on the same source snapshot. The standard Next.js production build passed on matching application, configuration and lockfile hashes; subsequent changes were confined to test helpers and documentation. The raw-byte migration checks were run against all four files.

| Pass | Findings and evidence |
|---|---|
| 1. Dependency security | Reproducible install, clean peer tree, zero reported runtime advisories and documented dev findings. Hosted native image and queue still need a deployment check. |
| 2. Isolation | Queried project/branch/organization and deploy metadata. Local fixture used disposable Auth, Postgres and mock transport. Blocked hosted alias creation on independent DB/Auth and separate worker configuration. |
| 3. Connected functionality | Local mock generation and persisted Week exercised in the lab. Chrome Free Shop transferred four carrots; Cook used two, recorded four portions with two stored, and restored two on reload. A one-portion discard explicitly made no raw deduction. A Plus account's cloud notice and empty batch list confirmed separation from that Free record. Existing Plus Vault recipe and denied beta gate appeared. Wider workflow regression evidence is from Assignment 19 plus integrated tests. |
| 4. Privacy | Owner verification, synthetic session fence, pending job, active billing stop, atomic rollback, minimum retained evidence and post-restore reconciliation verified locally. Real provider fencing and policy remain gated. |
| 5. Database | Native PostgreSQL 17.11 ran 14 scenarios including nine concurrent races. Four reviewed migration hashes matched. Owner grants, replay, stale clients and integrity checks passed on disposable data. |
| 6. Recovery | Verified ciphertext rejection, exact stream hash and isolated native restore with no swap. Native test elapsed about 3.9 seconds; this is a local run, not a hosted latency or recovery-time commitment. |
| 7. Signing | Prior verified synthetic tests cover issuance, restricted-policy checks, rotation, recovery, invalid keys, cache compatibility and owner binding. Production secret custody and deployment proof remain open. |
| 8. Compatibility | Maintenance blocks new mutations while retaining receipt access and resumption. Two separate Chrome processes reopened a disposable profile and proved stock, prepared foods, stale measurement recognition, owner scoping and exactly-once pending-operation recovery. The first fixture attempt timed out before IndexedDB and was preserved; an explicit load completion signal fixed the harness. |
| 9. Accessibility and responsive layout | Automated application accessibility/semantic regressions and browser DOM checks plus a keyboard walkthrough. At 320, 390, 768, 1024 and 1440 CSS pixels the Week viewport had no horizontal document overflow. Verified purchase dialog name and initial focus, Enter to confirm, Escape to close and restored focus. Uncertain storage stopped the eat action. Physical device and spoken screen-reader validation remain open. |
| 10. Release accuracy | Baseline and branch ancestry verified, exact-branch automatic deployments disabled and the local mock lab closed. A production merge, hosted integration, live AI, real-data backup and production maintenance activation are separate gates. |

## Founder walkthrough

After a protected Preview is available, sign in to the synthetic Free account. From Today visit Week, Pantry, Shop, Cook and Vault. Add carrots and rice; enter only amounts you know and check that uncertain amounts stay separate. Plan a week and try sparse Pantry Only stock; expect fewer supported plans or a clear explanation, with planned meals and the schedule preserved when revisiting Week. Choose a short measured shop list; collect an item, verify review shows actual amount and only confirmed items are added. Open its saved recipe and confirm the meal, portions and ingredient forms. Follow the steps, confirm actual ingredient use and record what was prepared, eaten and stored. Reopen the app and check Free records on the same device. Where storage was recorded and confirmed, use part of a leftover batch and check only prepared portions change. Verify uncertain storage disables eating and allows recording disposal. Switch to the separate synthetic Plus account to verify different data; reopen on a second device to verify approved cloud continuity. Check a legacy Vault recipe separately and expect measurement/compatibility limits when applicable.

On a physical phone, check portrait/landscape and text zoom; on desktop use Tab, Shift+Tab, Enter and Escape. With VoiceOver or NVDA, listen for route headings, form errors, dialog names, focus return, status announcements and purchase/portion reviews. Record role, device, step and expected/actual behavior. Keep private details out of screenshots.

### Separate physical cooking trial

Select an approved supported dish (such as the prepared-ingredient cucumber and chickpea salad), write down the exact form, measured amounts, expected servings and equipment. Prepare it with those inputs, note actual prep/cook time, friction, yield, taste and confusing steps. Log substitutions separately instead of recording them as equivalent. Only store or serve leftovers after applying applicable food handling guidance, with device prompts treated as recordkeeping. Compare actual portions with the receipt and verify that the app records observed amounts. The synthetic carrot recipe is browser evidence only. [USDA leftovers and food safety](https://www.fsis.usda.gov/food-safety/safe-food-handling-and-preparation/food-safety-basics/leftovers-and-food-safety)

## Approvals and release sequence

| Decision | Exact approval and safeguards |
|---|---|
| Next action, founder Preview | Identify an eligible existing isolated Supabase resource for synthetic use, or approve a specific isolated provision after confirming plan eligibility, recurring cap, time limit and teardown owner. Vercel Preview must bind only that resource and isolated keys/queue/mocks. No customer data. |
| Privacy and pilot | Approve minimum retention by category, deletion/fencing/reconciliation operations and support escalation. Then authorize pilot cohort, consent, invitations, dates and monitoring separately. Any live provider test requires a named environment, capped attempts, cost and abort rules. |
| Production recovery and keys | Approve scoped TLS read-only production export, owner-held age recipient, exact private target, retention and isolated real-data restore after the connection diagnostic. Approve official custody and separately provision the signing keyring. Sensitive customer data only within encrypted recovery scope. |
| Migration, maintenance and release | Approve four exact migration versions and digests for the named target after preflight, compatible maintenance controls and rollback. Approve final production cutover only after a successful protected review, pilot gates, complete hosted smoke checks, recovery, privacy disposition and maintenance postflight. Preserve earlier production deployment for reference; rollback is forward-compatible. |

Deferred product work stays in the backlog: leftover calendar reservations, method-aware serving scaling, breakfast/lunch expansion, seven active dinners, approximate pantry intelligence, exploratory Ideas (IMP-006), independent Save a Copy to Vault and broader Pantry Only Cook coverage (IMP-009). Retain IMP-007 and IMP-008 evidence and keep PR #18 unmerged pending its own disposition.
