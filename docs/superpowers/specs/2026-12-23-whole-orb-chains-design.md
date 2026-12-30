# Whole-orb trade chains: design

Date: 2026-12-23
Status: approved by the user in conversation; this records it
Builds on: `2026-12-23-currency-arbitrage-design.md`

## Intent

The exchange only trades whole orbs, but the widget works in fractions.
A loop shows "+1.7%" and the path calculator shows "24.23 Chaos". Neither
tells the user what to put in or what they will actually get back. The
user wants every loop shown as whole counts at each step (start with N,
receive M, end with K), so it's clear whether a loop really pays once
rounding is applied.

## How the exchange fills (from the user, screenshots 13–20)

- The order form takes whole numbers for **I Want** and **I Have**. The
  exchange suggests pairs near the market ratio (20 Div ↔ 497 Chaos,
  64 Ex ↔ 5 Chaos).
- Any part of the I Have that doesn't fill is returned. You never pay over
  the ratio, though you may receive less of the wanted currency.
- The user sets the whole numbers so the rounding goes their way.

Rule used for every step: **received = ⌊given × rate⌋**, and none of the
amount given is lost.

## Goals

- For each loop, the app picks the starting currency and the smallest whole
  starting amount that ends **at least one whole orb** up, and shows the
  whole count at every step, e.g. `Chaos → Annul → Div → Chaos:
  98 → 9 → 4 → 99 (+1 Chaos, +1.0%)`.
- The path calculator shows whole counts at each step for the amount the
  user types.

## Non-goals

- The user entering their own holdings (they chose: the app picks).
- Order-book depth beyond the top row. Deeper rows have worse rates and are
  not modelled.
- The quick-reference table. It stays fractional, since it's a conversion
  table and not a trade.

## Anti-goals

- Showing a loop as paying when it can't end one whole orb up within the
  top-row stock.
- Hiding the rounding: every count shown must be a count the user can
  enter in the order form.

## Approach

One sensible way: **search over whole starting amounts.**

- For each loop and each rotation (each currency it could start from),
  try starting amounts 1, 2, 3, … with ⌊ ⌋ at every step.
- Stop at the first amount that ends ≥ start + 1.
- Never let a step receive more than that step's top-row stock (stock is
  in the received currency's units).

That's at most a few thousand cheap evaluations per capture.

A closed-form estimate (the smallest amount where the fractional profit
reaches 1) was rejected. It ignores the per-step rounding, which is
exactly what decides whether a loop pays, so it would still need checking
by search.

## Design

### Maths (`renderer/src/web/currency-arbitrage/arbitrage.ts`)

- **Step:** `wholeChain(book, path, start): number[] | null` returns the
  whole count after each step, beginning with `start`. It returns null if
  a rate is missing or a step would exceed its top-row stock.
- **Loop result:** `findLoops` still enumerates the same cycles (both
  directions, 2- and 3-cycles). For each cycle it evaluates every rotation
  and keeps the best paying one. Each `Loop` gains:
  - `counts: number[] | null`: the whole chain for the chosen rotation and
    start, or null if no rotation pays within stock. `path` is the chosen
    rotation.
  - `gain`: whole orbs gained (`counts.at(-1) - counts[0]`).
  - `wholePct`: `gain / counts[0] × 100`.
  - `postedCounts: number[] | null`: the same start amount with the best
    single posted leg, so it can be compared to `counts`.
- **Search bound:** the start amount goes up to the largest amount the
  first step's stock allows. *My call:* hard cap at 10,000.
- **Best rotation:** *my call:* the highest `wholePct` at its smallest paying
  amount. On a tie, take the smaller start.
- The existing fractional `product` / `profitPct` stay. They still decide
  which loops are listed at all.
- **Path calculator:** `bestPaths` takes a whole `amount` (⌊ ⌋ of the
  input) and returns whole counts per step for direct, best 2-step and best
  3-step. It picks the best by the ending count.

### Widget (`WidgetCurrencyArbitrage.vue`)

Loops table:

```
Loop                          chain                      gain      posted   age
Chaos → Annul → Div → Chaos   98 → 9 → 4 → 99            +1 (1.0%) 99→…101  1m
Div → Ex → Chaos → Div        12 → 3516 → 290 → 13       +1 (8.3%) …        3m
Div → Chaos → Div             needs more stock than the top row has        5m  (grey)
```

- **Listed:** loops with fractional `profitPct > 0`, as today.
- **Sort order:** paying loops (`counts` non-null) come first, by `wholePct`.
  Loops that can't pay within stock come next, greyed, with "needs more
  stock than the top row has". Stale loops are sorted last, as today.
- **Columns:** the "stock" column is replaced by the chain, since the
  chain already respects stock.
- **Posted figure:** the ending count with the posted leg, at the same start,
  in the posted style.

Path calculator: `direct 24 · best 2-step 23 via Fracturing (1 → 2 → 23) ·
best 3-step …`. The amount input is treated as a whole number.

### Tests (vitest, `renderer/specs/web/currency-arbitrage/arbitrage.test.ts`)

- `wholeChain` rounds down at every step: Div→Chaos at 24.88 with start 1
  gives `[1, 24]`. It returns null when a step exceeds stock.
- A loop that pays fractionally but not in whole orbs at 1 finds the
  smallest paying start. Use a hand-checkable 2-cycle, e.g. rates 10.5 and
  1/10: start 1 → 10 → 1 (no gain), start 10 → 105 → 10 (no gain), start
  20 → 210 → 21 (+1). Expect start 20.
- Rotation choice: the same cycle started from another currency pays at a
  smaller amount, and that rotation is chosen.
- A loop that can't pay within stock gives `counts: null`.
- The existing sheet-value tests for `product` / `profitPct` keep passing.
  The `bestPaths` tests move to whole counts.

## Left to the builder

- How the chain cell wraps on narrow widths.
- Whether `wholeChain` returns the counts or a richer per-step object, as
  long as the widget can show the counts.
