# Whole-Orb Trade Chains Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show every arbitrage loop and path-calculator route as whole-orb counts at each step. The app picks the starting currency and the smallest starting amount that ends at least one whole orb up.

**Architecture:** The pure maths module `arbitrage.ts` gains a whole-count chain (⌊given × rate⌋ per step, capped by top-row stock), plus a search over starting amounts and rotations. The widget's loops table and path calculator switch to those counts. The quick reference is unchanged.

**Tech Stack:** TypeScript, Vue 3, vitest.

**Spec:** `docs/superpowers/specs/2026-12-23-whole-orb-chains-design.md`

## Global Constraints

- Every step: received = ⌊given × rate⌋. Nothing given is lost.
- A step may not receive more than that leg's top-row `stock` (stock is in the received currency's units). Otherwise the chain is null.
- A loop pays when it ends ≥ start + 1 whole orbs.
- Search: start amounts 1, 2, 3, … up to a hard cap of 10,000. Stop at the first paying amount. Stop early once the stock cap is exceeded.
- Best rotation: the highest `wholePct` at its smallest paying amount. On a tie, take the smaller start. On a full tie, keep the earlier rotation (the canonical one).
- Loops listed: fractional `profitPct > 0`, as today.
- Quick reference stays fractional.
- Branch: `feature/whole-orb-chains`, from `dev`. Never commit to `master`.
- Checks: `cd renderer && npx vitest run && npm run check-types && npx eslint src/web`.

**Ruling (deviation from spec wording):** the spec says "`path` is the chosen rotation". The plan keeps `path` as the canonical cycle, which the existing tests and widget row keys rely on. It adds `rotation` for the chosen starting currency. If that's wrong, the cost is a rename.

## Review Focus

1. **Float error in ⌊ ⌋:** `100 × 1.15` is `114.99999999999999` in JS. Expected: 115. Floor with a small epsilon (`Math.floor(x + 1e-9)`). Test in Task 1.
2. **Path amount that is fractional, empty or ≤ 0:** expected: floor it, and treat < 1 as no route (all null). Test in Task 1.
3. **A step that rounds to 0** (1 Divine → 0 Fracturing at 1/2.6): expected: the chain shows 0 and never counts as paying. Covered by the bestPaths sheet test in Task 1.
4. **Stock smaller than the paying amount needs:** expected: `counts: null`, and the search stops instead of scanning to 10,000. Test in Task 1.
5. **Tied rotations:** expected: a deterministic choice (the canonical rotation). Test in Task 1.

---

### Task 1: Whole-count maths

**Files:**
- Modify: `renderer/src/web/currency-arbitrage/arbitrage.ts`
- Test: `renderer/specs/web/currency-arbitrage/arbitrage.test.ts` (reuse its `mk()` sheet fixture and `find()` helper)

**Interfaces:**
- Produces:
  - `wholeChain(book: RateBook, nodes: CurrencyId[], start: number): number[] | null`. It returns `[start, …]`, one count per node. It returns null if a leg is missing, `start < 1`, or a step exceeds that leg's stock.
  - `Loop`:
    - Removes `stockLimit`.
    - Adds `rotation: CurrencyId[]` (the same cycle, starting at the chosen currency).
    - Adds `counts: number[] | null`, `gain: number | null` (`counts.at(-1) - counts[0]`), `wholePct: number | null` (`gain / counts[0] × 100`).
    - Adds `postedCounts: number[] | null`: from the same start, the best ending count with exactly one leg's `postedRate`. Null if no leg has one or `counts` is null.
    - Keeps `path`, `product`, `profitPct`, `postedProfitPct` and `oldestAt` as they are.
  - `Route { via: CurrencyId[]; counts: number[] }`, which replaces `amount`.
  - `bestPaths(book, from, to, amount)` returns `{ direct: number[] | null; twoStep: Route | null; threeStep: Route | null }`.
    - It uses `Math.floor(amount)`.
    - It picks the best route by its ending count.
    - Any amount < 1 gives all null.

- [ ] **Step 1: Write the failing tests** in `arbitrage.test.ts`:
  - Build small books with a helper. Captures have `postedRate: null`, `stock: 1e9` and `capturedAt: 0` unless stated.
  - **`wholeChain` rounding:**
    - `divine>chaos` 24.88, start 1 → `[1, 24]`.
    - Rate 1.15, start 100 → `[100, 115]` (float epsilon).
    - Start 0 → null.
  - **Smallest paying start:** with `divine>chaos` 10.5 and `chaos>divine` 1/10, `find(b, "divine","chaos","divine")` has:
    - `counts` `[20, 210, 21]`, `gain` 1, `wholePct` 5;
    - `rotation` `["divine","chaos","divine"]`.
  - **Rotation choice:** with `divine>chaos` 0.27 and `chaos>divine` 3.9:
    - the divine start pays at `[26, 7, 27]` (3.85%), and the chaos start pays at `[20, 78, 21]` (5%);
    - expect `rotation` `["chaos","divine","chaos"]` and `counts` `[20, 78, 21]`;
    - `path` stays `["divine","chaos","divine"]`.
  - **Tie:** with `divine>chaos` 25.5 and `chaos>divine` 1/25, both rotations pay at start 50 with +1. Expect `rotation` equal to `path`, and `counts` `[50, 1275, 51]`.
  - **Stock cap:** as in "smallest paying start", but `divine>chaos` stock 100 → `counts` null and `gain` null.
  - **Posted:** as in "smallest paying start", but `chaos>divine.postedRate` = 1/9.9 → `postedCounts` `[20, 210, 21]`. (⌊210/9.9⌋ = 21, which shows the posted leg isn't always better.) Then also set `divine>chaos.postedRate` = 11. Now the best single posted leg is the first, `[20, 220, 22]`, which beats `[20, 210, 21]`. A loop with no posted legs → null.
  - **`bestPaths` on the sheet `mk()`:**
    - amount 1: `direct` `[1, 298]`; `twoStep` `{ via: ["chaos"], counts: [1, 27, 299] }`; `threeStep` `{ via: ["annul","chaos"], counts: [1, 2, 19, 210] }`.
    - amount 10: `direct` `[10, 2980]`; `twoStep.counts` `[10, 272, 3019]`; `threeStep.counts` `[10, 26, 254, 2819]`.
    - amount 2.7 equals amount 2. Amount 0 gives all null.
  - **Remove** the `stockLimit` test. Update the "missing leg" test to `expect(bestPaths(...).direct).toBeNull()`. Keep every other existing test as it is.
- [ ] **Step 2: Run to verify they fail.** `cd renderer && npx vitest run specs/web/currency-arbitrage/arbitrage.test.ts`. Expected: FAIL (`wholeChain` not exported, new fields undefined).
- [ ] **Step 3: Implement** in `arbitrage.ts`.
  - `wholeChain` uses `Math.floor(x + 1e-9)`.
  - The search is per rotation: `for n in 1..10000`, `c = wholeChain(rot, n)`. If `c` is null, break (the stock is exceeded and larger n won't fit). If `c.at(-1) >= n + 1`, take it.
  - Pick the best rotation per the Global Constraints. `oldestAt` and the fractional fields stay per cycle.
  - Remove `chain()`'s use in `bestPaths`. Keep it for `quickReference`.
- [ ] **Step 4: Run to verify they pass.** Same command. Expected: all PASS. Then run `npm run check-types`. Expected: errors **only** in `WidgetCurrencyArbitrage.vue` (`stockLimit`, `Route.amount`), which Task 2 fixes.
- [ ] **Step 5: Commit.**
  `git add renderer/src/web/currency-arbitrage/arbitrage.ts renderer/specs/web/currency-arbitrage/arbitrage.test.ts && git commit -m "Compute whole-orb trade chains for loops and paths"`

### Task 2: Widget shows whole chains

**Files:**
- Modify: `renderer/src/web/currency-arbitrage/WidgetCurrencyArbitrage.vue` (loops table, around lines 30–56; `loops` computed, around 214–219; path calculator text, around 105–110; `route()` helper)

**Interfaces:**
- Consumes: Task 1's `Loop` (`rotation`, `counts`, `gain`, `wholePct`, `postedCounts`), `Route.counts`, and `bestPaths` returning `number[] | null` for `direct`.

- [ ] **Step 1: Loops table.**
  - Columns: `Loop` | `chain` | `gain` | `posted` | `age`. The `stock` column is removed.
  - Loop cell: `l.rotation` joined with " → ".
  - Chain cell: `counts.join(" → ")`.
  - Gain cell: `+{gain} ({wholePct.toFixed(1)}%)`.
  - Posted cell, in the existing posted style: `postedCounts.at(-1)` or "…".
  - When `counts` is null, the chain, gain and posted cells become one cell reading exactly `needs more stock than the top row has`, and the row is greyed.
- [ ] **Step 2: Sorting** in the `loops` computed: stale last, then paying (`counts != null`) before non-paying, then `wholePct` descending (paying) or `profitPct` descending (non-paying).
- [ ] **Step 3: Path calculator.**
  - `direct`: show `direct.at(-1)` or "—".
  - Routes: `route(r)` renders `${r.counts.at(-1)} via ${via} (${r.counts.join(" → ")})`.
  - Leave the amount input and the quick reference unchanged.
- [ ] **Step 4: Run the checks.** `cd renderer && npx vitest run && npm run check-types && npx eslint src/web`. Expected: all pass, with no type errors.
- [ ] **Step 5: Commit.**
  `git add renderer/src/web/currency-arbitrage/WidgetCurrencyArbitrage.vue && git commit -m "Show whole-orb chains in arbitrage widget"`
- [ ] **Step 6: Release notes.**
  - In `RELEASE_NOTES.md`'s Currency arbitrage section, add one line: loops and paths are shown as whole-orb counts; the app picks the starting currency and the smallest amount that ends at least one orb up within the top row's stock.
  - `git add RELEASE_NOTES.md && git commit -m "Note whole-orb chains in release notes"`

Merging to `dev` and the local build need the user's go-ahead.
