# Currency arbitrage from the in-game exchange: design

Date: 2026-12-23
Status: draft, awaiting approval

## Intent

The user trades PoE2 currency for arbitrage and mispricing. Today they keep a
spreadsheet (`local-assets/poe2_currency_trader.ods`, untracked) with a 5×5
rate matrix that they fill by clicking through pairs in the in-game Currency
Exchange and typing ratios by hand. The sheet then shows:

- **Rates**: the matrix, `rate[A][B]` = how much B you receive for 1 A.
- **Arbitrage Detector**: every 2-cycle (A→B→A) and 3-cycle (A→B→C→A), rate
  product, profit %, profitable yes/no.
- **Path Calculator**: source, target, amount → direct rate, every 2-step route
  (via X), every 3-step route (via X→Y), best of each.
- **Quick Reference**: amount of each currency → value in every other.

Typing is the slow part, and opportunities last **no longer than a few
minutes**, so hourly data (GGG's public exchange digest, poe.ninja) is useless.
The in-game exchange has no live API. The only live source is the user's
screen.

**Feature:** while viewing a pair in the in-game Currency Exchange, the user
presses a hotkey. The app reads the order book off the screen, updates the
matrix with timestamps, and an overlay widget recomputes everything the sheet
does.

## Goals

- One hotkey press captures one directed rate (see Rate semantics).
- An overlay widget showing the matrix (with age per rate), profitable loops,
  the path calculator, and the quick reference, recomputed on every capture.
- Works on the user's setup: Linux, X11 (KDE), 3440×1440, English client.
- Rates survive app restart, but show as stale.

## Non-goals

- Currencies other than the sheet's five: Divine Orb, Chaos Orb, Orb of
  Annulment, Exalted Orb, Fracturing Orb. Fixed list, no editor.
- Trade-site bulk queries, poe.ninja, GGG's hourly digest as rate sources.
- Wayland, non-English clients. Windows must keep working for existing
  features but the new capture path is only verified on Linux/X11.
- Cycles longer than 3, or paths longer than 3 steps (matches the sheet).
- Order-book depth beyond the top row (stock at top row is shown, not used in
  maths).

## Anti-goals (failure even if it "works")

- A loop shown as profitable because of a misread digit. Bad reads must be
  rejected loudly, never silently stored.
- Posted-order profit presented as if it were a guaranteed fill.
- Anything that sends input to the game (clicking, typing, switching pairs).
  The app only reads the screen when the user presses the hotkey. This is the
  line GGG's third-party policy draws.

## What the screen looks like

Three reference screenshots: `local-assets/screenshot-000{2,3,4}.png`
(3440×1440, untracked). The exchange panel sits at roughly x 760–1810,
y 150–790 at that resolution. It contains:

- **I Want** box (left), **I Have** box (right), each with the currency name.
- **Available Trades**: header, `Ratio | Stock` columns, 5 rows, then an
  aggregate row prefixed `<`.
- **Competing Trades**: same layout, aggregate row prefixed `>`.
- Ratios are `a : b`. The 1 sits on whichever side is cheaper, so both forms
  appear: `296 : 1`, `293.50 : 1`, `1 : 25.49`. Stock uses thousands
  separators: `3,256`, `362,762`. A ratio can be shown with or without
  decimals (`12 : 1` and `12.00 : 1` both appear).

Expected top rows, used as test fixtures:

| Screenshot | Want | Have | Available top | Competing top |
|---|---|---|---|---|
| 0002 | Exalted Orb | Divine Orb | `296 : 1`, 3,256 | `299 : 1`, 13 |
| 0003 | Exalted Orb | Chaos Orb | `11.93 : 1`, 704 | `11.96 : 1`, 135 |
| 0004 | Divine Orb | Chaos Orb | `1 : 25.49`, 59 | `1 : 25.31`, 886 |

## Rate semantics

Agreed with the user: loops use the **top Available Trade** (instant fill).

A ratio row `a : b` on a screen with Want = W, Have = H means: a W for b H.

- **Available top** = sellers of W. Instant rate **H → W = a / b**. This is
  the only rate a capture stores: `rate[H][W]`.
- **Competing top** = other players on the same side (want W, pay H) whose
  orders are waiting. It is **not** the reverse rate (confirmed by the user:
  the two directions can differ). It is used only to validate the read and to
  define the posted-order figure.

So one capture fills one directed cell, and five currencies need **20
captures**: each pair opened both ways round (Want/Have swapped). Check:
0002 gives Div→Ex = 296.

In W-per-H terms the competing top always asks for more W than the available
top gives (0002: 299 > 296; 0003: 11.96 > 11.93; 0004: 1/25.31 > 1/25.49).
That is the "crossed book" check below.

**Posted-order figure (secondary).** The user sometimes posts one step inside
the spread, and those orders fill quickly. For every loop, also show the best
profit if exactly one leg uses a posted rate: the available top moved one
tick toward the competing top, never reaching or crossing it. Labelled
"posted" and visually distinct from the instant figure. *Tick size is my
call:* 1 when the large side of the ratio is ≥ 100, 0.01 otherwise, applied to
the large side of the displayed ratio (so `296 : 1` posts at `297 : 1`, and
`1 : 25.49` posts at `1 : 25.48`). If the spread is one tick or less, there is
no posted figure for that leg.

## Approaches considered

1. **Read the in-game exchange screen (chosen).** Same market and numbers the
   user trades on, fresh as their screen. Removes the typing. Still one hotkey
   press per pair. Risk: OCR accuracy across resolution and UI scale.
2. **Trade-site bulk listings** (`/api/trade2/exchange`, code exists in
   `renderer/src/web/price-check/trade/pathofexile-bulk.ts`). No clicking, but
   a different market from the in-game exchange, rate-limited, and must be
   on-demand only. Rejected: fast numbers from the wrong market.
3. **Both (2 to find candidates, 1 to confirm).** Possible later if clicking
   stays the bottleneck. Not now.

Hourly GGG digest and poe.ninja were ruled out on freshness, and poe.ninja
also gives a single value per currency, which hides the spread.

## Design

### Gate: OCR accuracy spike (first task, throwaway)

Before any product code: run the app's bundled Tesseract/OpenCV WASM
(`cv-ocr` data, see `docs/ocr-guide.md`) in a Node script on the three
screenshots. Pass = currency names and every top-row ratio and stock exactly
match the fixture table. Fail = stop and bring results back to the user; the
design changes (for example a digit-template matcher in place of Tesseract)
before building on it.

### Capture (main process)

- `electron-overlay-window`'s `screenshot()` is Windows-only, and
  `main/src/vision/wasm-bindings.ts` `init()` throws on non-win32. On Linux,
  capture with Electron's `desktopCapturer` (X11 needs no permission prompt),
  cropped to the game window bounds the overlay already tracks. Keep the
  existing Windows path for Windows.
- Lift the `win32` guard in `wasm-bindings.ts` and make sure the image handed
  to OpenCV is in the channel order it expects (it was only tested with
  Windows BGRA).
- If `cv-ocr` data is missing, the widget shows a message pointing at
  `docs/ocr-guide.md`, not a silent failure.

### Reading the panel (main process, OCR worker)

New file `main/src/vision/CurrencyExchangeReader.ts`, run in the existing OCR
worker (`link-worker.ts`) alongside `HeistGemFinder`.

- Normalise the screenshot by window height (as `HeistGemFinder` does with
  `REFERENCE_HEIGHT`), so UI scale follows resolution.
- Locate the panel and its regions (I Want name, I Have name, the two ratio
  and stock columns). How is the builder's call: anchor-image template match
  (as `heist-lock.bmp`), or fixed offsets from a matched header. Must work at
  3440×1440; other resolutions are nice-to-have.
- OCR names as text; OCR ratio/stock with a digits whitelist
  (`0123456789.,:`), ignoring the `<`/`>` aggregate rows.
- Return raw strings for both names and the top row of each book (ratio and
  stock). Parsing happens in the renderer so it is unit-testable without OCR.

New shortcut action `{ type: "ocr-text", target: "currency-exchange" }`,
wired in `main/src/shortcuts/Shortcuts.ts` next to `heist-gems`, results sent
as the existing `MAIN->CLIENT::ocr-text` event.

### Parsing and validation (renderer, pure)

- Match each name to one of the five currencies (exact after trimming; allow a
  small edit distance for OCR noise). Unknown name, or Want = Have → reject.
- Parse `a : b` with optional decimals and thousands separators; exactly one
  side may be 1-like; both sides > 0.
- Sanity: in W-per-H terms the competing top must ask for strictly more W than
  the available top gives. A crossed book means a misread → reject.
- On reject: the widget shows what was read and why it was refused, and the
  previous rate stays. On accept: a brief "captured Divine → Exalted: 296"
  toast so a misread that passed validation is still visible.

### Rate store (renderer)

- Keyed by directed pair (H → W). Holds the instant rate, the posted rate (if
  the spread allows one), top-row available stock, and `capturedAt`. The two
  directions of a pair are independent entries with their own ages.
- Persisted in the widget's config (same mechanism other widgets use), so it
  survives restart. Ages are computed from `capturedAt`, so stored rates show
  as stale after restart automatically.
- Stale threshold: setting, default 5 minutes.

### Maths (renderer, pure module)

Mirrors the sheet:

- All 2-cycles and 3-cycles over the five currencies: rate product, profit %,
  stock limit (smallest top-row stock in currency terms along the loop, shown,
  not used to rank), age of the oldest rate used, posted-order profit.
- Path calculator: source, target, amount → direct, best 2-step, best 3-step,
  with route.
- Quick reference: amount per row currency → value in each column.
- Any missing rate makes the loops/paths that need it absent, not zero.

Unit tests (vitest) feed the sheet's Rates matrix and assert the sheet's own
outputs, for example Div→Fracturing→Div = +0.769%, Div→Ex→Fracturing→Div =
+13.15%, best 2-step Div→Ex via Chaos = 302.031.

### Widget (renderer)

New single-instance widget `currency-arbitrage`, registered in
`renderer/src/web/overlay/widget-registry.ts`, settings for hotkey and stale
threshold. Files under `renderer/src/web/currency-arbitrage/` (fork-only, per
AGENTS.md).

```
┌ Currency Arbitrage ────────────────────── [hotkey: Ctrl+Alt+E] ┐
│ Last capture: Divine → Exalted 296         ✓ 12s ago           │
│                                                                │
│ Loops (instant)              profit  posted   stock    age     │
│ Div → Ex → Frac → Div        +13.2%  +13.6%   2 div   1m 40s   │
│ Chaos → Ex → Annul → Chaos   +9.9%   +10.3%   …       4m 10s   │
│ Div → Ex → Annul → Div       +7.5%   …                6m (grey) │
│                                                                │
│ Rates           Div    Chaos   Annul   Ex     Frac             │
│ Div              —     25.31   2.67    296    0.385   (ages)   │
│ …                                                              │
│                                                                │
│ Path: [Divine ▾] → [Exalted ▾]  amount [1]                     │
│   direct 296 · best 2-step 302.0 via Chaos · best 3-step …     │
│                                                                │
│ Quick reference: (sheet's table)                               │
└────────────────────────────────────────────────────────────────┘
```

Matrix cells with no capture yet show "—", so the user can see which of the
20 directions are still missing. Only profitable loops listed, sorted by
instant profit; stale loops greyed and
sorted last. A setting to show all loops is not needed (YAGNI).

### Release

Add the feature to `RELEASE_NOTES.md`, and note in it that OCR data must be
installed (`docs/ocr-guide.md`).

## Left to the builder

- How the panel is located (template vs. offsets), and the exact crop
  geometry.
- Image preprocessing for OCR (threshold, invert, upscale).
- Edit-distance threshold for name matching.
- Widget styling, following existing widgets.
- Whether the spike's script stays as a dev tool (it cannot run in CI; the
  screenshots are untracked).
