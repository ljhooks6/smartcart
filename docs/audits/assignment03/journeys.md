# Customer journeys and mental workload

These are observed local synthetic journeys, not participant usability sessions. Counts are recorded semantic UI actions, not literal keystrokes. “Entry” includes selecting a value from a control. Fixture sign-in, direct inspection URLs, viewport changes and screenshots are excluded. No human completion times or physical swipe counts were measured. Three early clicks without intermediate modal observation are excluded rather than inventing a complete first-plan benchmark.

## Current journeys

| Persona / goal | Observed path | Actions / decisions / entry | Friction and boundary |
|---|---|---|---|
| Visitor: understand value | Root → Explore → sample Shop → check oil → sample Cook → Apply | 5 taps after root; choose sample/task/application; no text entry | Attractive approved landing and useful bundled sample. No account, application or paid generation submitted. |
| New Free: set up kitchen | Optional setup → household → preferences → practical week → finish | 9 actions: 6 taps, 3 value changes (household/time/budget); explicit Oven/Stovetop choices included | Three setup screens, then the weekly wizard still exists. Old draft replaces new defaults. Preferred name unchanged; not counted as entry. |
| New Free: review/generate | Review saved answers → Generate → Show details | 3 clean taps; one generation decision | Mock reservation/worker/result succeeds; not a full week-creation completion benchmark. |
| Busy household: add another dinner | From Meals: Add → Tuesday → Confirm | 3 taps; choose dinner and day. Returning from Cook adds 1 navigation tap | Stays in Meals after confirmation. Option disappears; selected list/count would reduce memory work. No evidence for a forced Cook transition. |
| Busy household: change a day | Move/swap → occupied Tuesday → Confirm | 3 taps; target and swap decision | Occupied meal is named; deliberate swap works; no AI/quota consumed. Footer requires scroll at 390px. |
| Grocery shopper | Meals → Shop → Store Mode → carrots check → garlic check → Remaining → Exit | 6 taps including Shop entry; two collected-item decisions | Correct combined stock needs; repeated package uncertainty is visually costly. Settled remaining filter is correct. |
| Tonight: reuse existing dinner | Stock confirmation → Cook → View recipe | 3 taps; confirm physical stock and choose dinner | A much shorter journey than regenerating. Reviewing/editing quantities is extra; measured separately. |
| Returning Free: update stock | Review stock → search car → Edit carrots → 7 → Done → confirm | 6 actions: 4 taps/2 value changes | Current edits stay separate from historical snapshot; no leakage into Plus carrots. No assumption that historical stock still exists. |
| Returning Plus: persist pantry edit | From Plan: search Milk → Edit → 2 → cup → Done → Cook → Save Week | 7 actions: 4 taps/3 value changes; save decision separated from edit | Reload shows 2 cups. Cloud save is mocked; current UI path makes pantry persistence dependent on discovering Week saving. |
| Phone Cook | Cook → recipe → ingredient check → Steps | 4 taps from task navigation | Ordinary mock instructions test layout only. Existing 02J real stew and progress/reload results are reused, not rerun. |
| Save a favorite | More → Save to Vault → Confirm | 3 taps; reminder says active meal will be removed | Focus stays behind modal. Actual insert stopped at fixture limitation, so persistence completion is not claimed. |
| Registration | Inspect password-first interface; Tab to email | No submitted workflow benchmark | Email, username, password and confirmation are visible form requirements; long policy copy precedes them. Hosted registration/confirmation/recovery remain untested here. |

Repeated work: setup and weekly planning ask related defaults; pantry query is re-entered across mobile/desktop component instances; selected dinners must be remembered between Meals and Week; price caveats repeat by row; stock reconfirmation appears in multiple cards. Each recommendation preserves explicit user decisions, dietary constraints and mandatory consent.

`actions.json` retains the event-level observations. Counts measure this instrumented path only; they are not estimates of average completion effort. Opening Edit shows one form rather than all pantry forms, which already lowers visual load.

### Current flow map

~~~mermaid
flowchart TD
  Public[Public landing] --> Sample[Bundled guest sample]
  Public --> Apply[Application and separate consent]
  Apply --> Admin[Administrator review and recipient-bound invitation]
  Admin --> Register[Password-first account setup]
  Register --> Setup[Optional three-screen household setup]
  Setup --> Draft[Weekly planning draft]
  Draft --> Review[Review current submitted settings]
  Review --> Generate[Owner-scoped generation job]
  Generate --> Options[Meal options]
  Options --> Days[Choose day or flexible assignment]
  Days --> Week[Selected week]
  Week --> Shop[Grocery list and Store Mode]
  Week --> Cook[Recipe and cooking progress]
  Week --> Save[Save Week; Plus pantry sync]
  Week --> Vault[Save to Vault currently removes from active week]
  Pantry[Measured pantry and preparation forms] --> Review
  Pantry --> Shop
  History[Free current-device active-plan recovery] --> Reconfirm[Explicit stock reconfirmation]
  Reconfirm --> Shop
~~~

The setup → draft edge is defective (UX-01). The Cook edge is not available for all candidate Pantry Only ideas (UX-03). The generation-job history must not be the lifetime of saved Cook content (UX-02).

## Proposed journeys — design hypotheses, not new features

| Intention | Proposed shortest useful path | Required checks and unresolved decisions |
|---|---|---|
| Cook tonight | Today → existing dinner or clearly unverified pantry ideas → choose → confirm needed stock/forms → supported Cook | Do not regenerate by default; current restrictions, portions, method and availability checked. No guaranteed action/time savings yet. |
| Plan the week | Today → review remembered defaults/this-week overrides → choose ideas → confirm combined stock/purchases → schedule optionally | Show selected list throughout; never spend stock for alternatives or assume quantities. Ordinary seven suggestions still distinct from confirmed selections. |
| Shop | Today → current list → review uncertainties/staples explicitly → Store Mode | Keep checkmarks/extras; show required versus package quantities and honest missing estimates. |
| Continue cooking | Today → resume same recipe/version/step | No duplicate provider call; original/current restrictions and owner/version cache verified. |
| Save a favorite | Recipe/meal → Save a copy → saved feedback | Keep week/schedule; explicit Move remains separate. Owner must approve changed semantics. |
| Edit kitchen defaults | Account/Today settings → edit → review impact on active draft | No restriction may disappear; intentional weekly overrides explicitly reconciled. |

### Proposed flow map

~~~mermaid
flowchart TD
  Home[Today: choose your intention] --> Tonight[Cook tonight]
  Home --> Plan[Plan my week]
  Home --> Shop[Get ready to shop]
  Home --> Resume[Continue cooking]
  Home --> Upcoming[Upcoming meals]
  Tonight --> Reuse[Reuse an owned meal or explore labelled ideas]
  Plan --> Defaults[Review current defaults and weekly overrides]
  Defaults --> Ideas[Distinct meal ideas with visible capability]
  Ideas --> Select[Selected-meal summary]
  Reuse --> Select
  Select --> Clarify[Ask only needed amounts and preparation forms]
  Clarify --> Validate[Deterministic combined stock, restrictions and method check]
  Validate --> Confirmed[Confirmed meal/version; purchases explicit]
  Confirmed --> Schedule[Optional explicit scheduling]
  Confirmed --> Shop
  Confirmed --> Resume
  Confirmed --> Favorites[Save copy without removing dinner]
~~~

Targeted questions are a hypothesis for reduced friction, not permission to relax validation. Previewed ideas must never be labelled safe, stock-confirmed, purchase-free or Cook-ready without the corresponding checks. No new quota allowance, anonymous AI generation or entitlement is approved.
