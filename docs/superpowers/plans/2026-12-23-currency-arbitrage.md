# Currency Arbitrage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A hotkey reads the in-game Currency Exchange order book off the screen, stores one directed rate, and an overlay widget recomputes the user's arbitrage spreadsheet (loops, path calculator, quick reference).

**Architecture:** Main process captures the game window (Linux: Electron `desktopCapturer`; Windows: existing `screenshot()`), the existing OCR worker reads six raw strings off the panel, and sends them over the existing `MAIN->CLIENT::ocr-text` event. The renderer parses and validates them (pure, unit-tested), stores the rate in widget config, and a pure maths module drives a new single-instance widget.

**Tech Stack:** Electron, TypeScript, Vue 3, Tesseract + OpenCV WASM (`cv-ocr` bundle), vitest.

**Spec:** `docs/superpowers/specs/2026-12-23-currency-arbitrage-design.md`

## Global Constraints

- Currencies, fixed, in this order: Divine Orb, Chaos Orb, Orb of Annulment, Exalted Orb, Fracturing Orb. Ids: `divine`, `chaos`, `annul`, `exalted`, `fracturing`.
- A capture with Want = W, Have = H and available top `a : b` stores only `rate[H→W] = a / b`. The competing top is never the reverse rate.
- Target: Linux, X11 (KDE), 3440×1440, English client. Windows must keep working for existing features.
- Never send input to the game. Read the screen only on hotkey press.
- Stale threshold: setting, default 5 minutes.
- Posted tick: 1 when the large side of the ratio is ≥ 100, else 0.01; applied to the large side; strictly inside the spread.
- New code in fork-only files: `renderer/src/web/currency-arbitrage/`, `main/src/vision/CurrencyExchangeReader.ts`, `main/src/vision/capture.ts`. Edits to shared files stay minimal.
- Branch: `feature/currency-arbitrage` (from `dev`). Never commit to `master`.
- Checks (AGENTS.md) must pass before merging to `dev`:
  `cd renderer && npx vitest run && npm run check-types && npx eslint src/web`
  `cd main && npm run check-types && npx eslint src && node --test --experimental-strip-types src/is-newer-version.test.mjs`

## Review Focus

1. **Overlay drawn over the exchange panel at capture time.** Expected: the read is unaffected. Capture the game *window* (`types: ["window"]`), not the screen. Pinned by the manual check in Task 4.
2. **Thin market: empty competing book.** Expected: capture accepted, no posted figure, crossed-book check skipped. Empty *available* book: rejected ("no sellers"). Pinned by tests in Task 2.
3. **Hotkey pressed when the exchange isn't open.** Expected: "Currency Exchange panel not found", nothing stored. Pinned by Task 1's header check and Task 2's test for `[]`.
4. **OCR reads the stock separator as `.` (`3.256`).** Expected: stock is an integer, so both `,` and `.` count as thousands separators. Ratios keep `.` as decimal. Pinned by a test in Task 2.
5. **Same direction captured twice, or the reverse direction captured.** Expected: the same direction replaces the old rate and resets its age. The reverse is a separate entry. Pinned by a test in Task 5's store helper.

---

### Task 1: OCR gate — read the panel from the three screenshots

This is the spec's go/no-go gate. If the check script doesn't match all fixtures after reasonable preprocessing work, **stop and report to the user** with what was read. Don't continue to Task 2.

**Files:**
- Create: `main/src/vision/CurrencyExchangeReader.ts`
- Create: `main/scripts/check-exchange-ocr.ts` (dev tool; it needs the untracked screenshots, so it can't run in CI)
- Modify: `main/src/vision/wasm-bindings.ts` (remove the `win32` guard in `init`)
- Modify: `main/src/vision/link-worker.ts` (create the reader in `init`, expose `readCurrencyExchange`)

**Interfaces:**
- Produces: `class CurrencyExchangeReader { static create(): CurrencyExchangeReader; read(screenshot: ImageData): string[] }`. `ImageData` comes from `main/src/vision/utils.ts` (4 bytes per pixel, same as the Windows path).
- `read` returns `[]` when the panel isn't found. Otherwise it returns exactly 6 strings, in order: `[wantName, haveName, availableRatio, availableStock, competingRatio, competingStock]`. A book with no top row gives `""` for its two entries.
- Worker: `readCurrencyExchange(screenshot: ImageData): Promise<string[]>` on `WorkerBody`.

- [ ] **Step 1: Install OCR data locally.** Follow `docs/ocr-guide.md`: download `cv-ocr.zip` from the URL there and extract it so that `~/.config/exiled-exchange-2/apt-data/cv-ocr/tesseract-core-simd.js` exists.
- [ ] **Step 2: Write the check script.** `main/scripts/check-exchange-ocr.ts` takes the cv-ocr dir and the screenshot paths. It decodes each PNG to BGRA with `ffmpeg -loglevel error -i <png> -f rawvideo -pix_fmt bgra -` (spawnSync), then calls `Bindings.init` and `Bindings.changeLanguage("en", dir)`, runs `reader.read`, and compares against these fixtures (exact string match after whitespace normalisation to `a : b`). It exits 1 on any mismatch and prints actual vs expected.

| File | want | have | availRatio | availStock | compRatio | compStock |
|---|---|---|---|---|---|---|
| screenshot-0002.png | Exalted Orb | Divine Orb | 296 : 1 | 3,256 | 299 : 1 | 13 |
| screenshot-0003.png | Exalted Orb | Chaos Orb | 11.93 : 1 | 704 | 11.96 : 1 | 135 |
| screenshot-0004.png | Divine Orb | Chaos Orb | 1 : 25.49 | 59 | 1 : 25.31 | 886 |

- [ ] **Step 3: Run it to verify it fails.**
  Run (`SCRATCH` = any temp dir outside the repo): `cd main && npx esbuild scripts/check-exchange-ocr.ts --bundle --platform=node --format=esm --outfile=$SCRATCH/check.mjs && node $SCRATCH/check.mjs ~/.config/exiled-exchange-2/apt-data/cv-ocr ../local-assets/screenshot-000{2,3,4}.png`
  Expected: build or import error (the reader doesn't exist yet).
- [ ] **Step 4: Implement `CurrencyExchangeReader.read`.**
  - Scale the image to a reference height of 1440 (pattern: `HeistGemFinder`'s `REFERENCE_HEIGHT`).
  - Start with fixed crop boxes measured on screenshot-0002 (the panel is at the same place in all three; it spans roughly x 760–1810, y 150–790 at 3440×1440). Measure the boxes as offsets from the window's horizontal centre, so a 16:9 window has a chance of working.
  - Panel detection: OCR the "Available Trades" header box. If it doesn't contain `AVAILABLE` (case-insensitive), return `[]`.
  - Names: OCR in single-line mode (`tessedit_pageseg_mode` 7).
  - Ratio and stock boxes: grayscale, invert, upscale ×3, `tessedit_char_whitelist` `0123456789.,:`. Read only the first row of each book.
  - Use `tessApi.SetVariable` before each kind of read, so the heist reader's settings don't leak in.
- [ ] **Step 5: Run the check to verify it passes.** Same command as Step 3. Expected: `3/3 screenshots match`, exit 0. If it still fails after preprocessing work, stop here (see top of task).
- [ ] **Step 6: Expose it from the worker.** Add `readCurrencyExchange` to `link-worker.ts`. Then run `cd main && npm run check-types && npx eslint src`. Expected: clean.
- [ ] **Step 7: Commit.**
  `git add main/src/vision main/scripts/check-exchange-ocr.ts && git commit -m "Read currency exchange order book via OCR"`

### Task 2: Parse and validate a read (renderer, pure)

**Files:**
- Create: `renderer/src/web/currency-arbitrage/currencies.ts`
- Create: `renderer/src/web/currency-arbitrage/parse.ts`
- Test: `renderer/specs/web/currency-arbitrage/parse.test.ts`

**Interfaces:**
- Produces (`currencies.ts`):
  - `type CurrencyId = "divine" | "chaos" | "annul" | "exalted" | "fracturing"`
  - `const CURRENCIES: ReadonlyArray<{ id: CurrencyId; name: string }>`, in Global Constraints order.
  - `type RateKey = \`${CurrencyId}>${CurrencyId}\``, as `from>to`.
  - `interface Capture { from: CurrencyId; to: CurrencyId; rate: number; postedRate: number | null; stock: number; capturedAt: number }`. `rate` and `postedRate` are units of `to` received per 1 `from`. `stock` is in `to` units.
  - `type RateBook = Partial<Record<RateKey, Capture>>`
- Produces (`parse.ts`):
  - `interface Ratio { want: number; have: number }`
  - `parseRatio(s: string): Ratio | null`
  - `parseStock(s: string): number | null`
  - `matchCurrency(text: string): CurrencyId | null`. Exact match after trim and case fold, else Levenshtein ≤ 2 to exactly one name.
  - `postedRate(available: Ratio, competing: Ratio | null): number | null`
  - `parseExchangeRead(paragraphs: string[], now: number): { ok: true; capture: Capture } | { ok: false; reason: string; paragraphs: string[] }`

- [ ] **Step 1: Write the failing tests** in `parse.test.ts`:
  - `parseRatio`: `"296 : 1"` → `{want:296,have:1}`; `"293.50 : 1"` → `{293.5,1}`; `"1 : 25.49"` → `{1,25.49}`; `"12 : 1"` and `"12.00 : 1"` → `{12,1}`; `"< 293 : 1"` → `{293,1}`; `"29G : 1"`, `"296"` and `"0 : 1"` → `null`.
  - `parseStock`: `"3,256"` → 3256; `"362,762"` → 362762; `"3.256"` → 3256; `""` → null.
  - `matchCurrency`: `"Divine Orb"` → `divine`; `"Exalled Orb"` → `exalted`; `"Mirror of Kalandra"` → null.
  - `postedRate`: `({296,1},{299,1})` → 297; `({1,25.49},{1,25.31})` → `1/25.48`; `({11.93,1},{11.96,1})` → 11.94; `({296,1},{297,1})` → null (one tick would reach competing); `({296,1}, null)` → null.
  - `parseExchangeRead` with the screenshot-0002 strings at `now = 1000` → ok, `{from:"divine", to:"exalted", rate:296, postedRate:297, stock:3256, capturedAt:1000}`.
  - screenshot-0004 strings → ok, `from:"chaos", to:"divine"`, `rate` ≈ `1/25.49` (`toBeCloseTo`, 10 digits).
  - Rejections (`ok:false` with a non-empty `reason`): `[]` (panel not found); want = have; unknown name; available ratio `""` (no sellers); crossed book (available `"299 : 1"`, competing `"296 : 1"`).
  - Empty competing (`""`, `""`) → ok, `postedRate: null`.
  - A single-element paragraph list `["!ocr-unavailable"]` → `ok:false`, with a reason that mentions `docs/ocr-guide.md`.
- [ ] **Step 2: Run to verify they fail.** `cd renderer && npx vitest run specs/web/currency-arbitrage/parse.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `currencies.ts` and `parse.ts`.**
  - The rate in W-per-H is `want / have`.
  - The crossed check: the competing W-per-H must be strictly greater than the available W-per-H.
  - Posted: move the large side by one tick toward the competing side (up when `have === 1`, down when `want === 1`). Return null unless the result is strictly between available and competing in W-per-H.
  - Round the posted large side to 2 decimals to avoid float drift (`296 + 1`, `25.49 - 0.01`).
- [ ] **Step 4: Run to verify they pass.** Same command. Expected: all PASS.
- [ ] **Step 5: Commit.**
  `git add renderer/src/web/currency-arbitrage renderer/specs/web/currency-arbitrage && git commit -m "Parse and validate currency exchange reads"`

### Task 3: Arbitrage maths (renderer, pure)

**Files:**
- Create: `renderer/src/web/currency-arbitrage/arbitrage.ts`
- Test: `renderer/specs/web/currency-arbitrage/arbitrage.test.ts`

**Interfaces:**
- Consumes: `CurrencyId`, `CURRENCIES`, `RateBook`, `Capture` (Task 2).
- Produces:
  - `interface Loop { path: CurrencyId[]; product: number; profitPct: number; postedProfitPct: number | null; stockLimit: number; oldestAt: number }`. `path` starts and ends at the same currency. `stockLimit` is in start-currency units.
  - `findLoops(book: RateBook): Loop[]`. Covers all 2-cycles and 3-cycles whose every leg is in `book`. Rotations of the same cycle are deduped, keeping the rotation that starts at the currency earliest in `CURRENCIES`. Unordered, unfiltered.
  - `interface Route { via: CurrencyId[]; amount: number }`
  - `bestPaths(book: RateBook, from: CurrencyId, to: CurrencyId, amount: number): { direct: number | null; twoStep: Route | null; threeStep: Route | null }`. Intermediate currencies are distinct and never `from` or `to`.
  - `quickReference(book: RateBook, amounts: Record<CurrencyId, number>): Record<CurrencyId, Record<CurrencyId, number | null>>`. Gives `amount[row] × rate[row→col]`, `amount` on the diagonal, and null where the rate is missing.

- [ ] **Step 1: Write the failing tests.** Build a `RateBook` fixture from the user's sheet, with `capturedAt: 0`, `stock: 1e9` and `postedRate: null` unless stated:

| from \\ to | divine | chaos | annul | exalted | fracturing |
|---|---|---|---|---|---|
| divine | — | 27.21 | 2.67 | 298 | 1/2.6 |
| chaos | 1/27.4 | — | 0.1 | 11.1 | 1/71 |
| annul | 1/2.8 | 9.8 | — | 97.5 | 0.1 |
| exalted | 1/299 | 1/11.38 | 1/99 | — | 1/690 |
| fracturing | 2.62 | 69.5 | 5 | 674 | — |

  Assertions (`toBeCloseTo`, 6 digits):
  - `findLoops` returns 10 two-cycles and 20 three-cycles.
  - Loop `divine→fracturing→divine`: `product` 1.00769230769231, `profitPct` 0.769230769230767.
  - `divine→chaos→exalted→divine`: product 1.01013712374582.
  - `divine→exalted→fracturing→divine`: product 1.13153623188406.
  - Rotation dedupe: `chaos→exalted→fracturing→chaos` appears (chaos is the earliest of the three), `exalted→fracturing→chaos→exalted` does not; the opposite direction `chaos→annul→exalted→chaos` (product 0.85676625659051) is its own loop.
  - `bestPaths(book, "divine", "exalted", 1)`: `direct` 298; `twoStep` `{via:["chaos"], amount:302.031}`; `threeStep` `{via:["fracturing","chaos"], amount:296.711538461538}`.
  - `quickReference` with `exalted: 33`, others 1: `[exalted][divine]` 0.110367892976589; `[exalted][exalted]` 33.
  - With `divine>exalted` removed: no loop contains that leg, and `bestPaths(...).direct` is null.
  - `stockLimit`: with `divine>fracturing` stock = 2 (fracturing units), loop `divine→fracturing→divine` has `stockLimit` 5.2 (= 2 × 2.6 divine).
  - `postedProfitPct`: with `divine>fracturing.postedRate = 1/2.59`, the loop's `postedProfitPct` is `((1/2.59)*2.62 - 1)*100`. A loop with no posted leg gives null.
  - `oldestAt` is the min `capturedAt` over the loop's legs.
- [ ] **Step 2: Run to verify they fail.** `cd renderer && npx vitest run specs/web/currency-arbitrage/arbitrage.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `arbitrage.ts`.**
  - `stockLimit` = the minimum over legs *i* of `stock_i / (product of rates of legs 0..i)`, which gives start-currency units.
  - `postedProfitPct` = the best product when exactly one leg with a non-null `postedRate` swaps it in for `rate`. Null if no leg has one.
- [ ] **Step 4: Run to verify they pass.** Same command. Expected: all PASS.
- [ ] **Step 5: Commit.**
  `git add renderer/src/web/currency-arbitrage/arbitrage.ts renderer/specs/web/currency-arbitrage/arbitrage.test.ts && git commit -m "Add arbitrage maths"`

### Task 4: Capture on Linux and wire the hotkey (main + ipc)

**Files:**
- Create: `main/src/vision/capture.ts`
- Modify: `main/src/vision/link-main.ts` (add `readCurrencyExchange` passthrough, like `findHeistGems`)
- Modify: `main/src/shortcuts/Shortcuts.ts:233-260` (new branch next to `heist-gems`)
- Modify: `ipc/types.ts:28-29` (`target: "heist-gems" | "currency-exchange"`)

**Interfaces:**
- Consumes: `WorkerBody.readCurrencyExchange` (Task 1).
- Produces:
  - `captureGameWindow(poeWindow: GameWindow, windowTitle: string): Promise<ImageData>`. On win32 it wraps the existing `poeWindow.screenshot()` with `poeWindow.bounds`. On linux it calls `desktopCapturer.getSources({ types: ["window"], thumbnailSize: <bounds size × display scaleFactor> })`, picks the source whose `name === windowTitle`, and returns `thumbnail.toBitmap()` with `thumbnail.getSize()`. It throws if there's no such source.
  - IPC contract: the `MAIN->CLIENT::ocr-text` event with `target: "currency-exchange"` carries `paragraphs` = the reader's 6 strings, `[]` (panel not found), or `["!ocr-unavailable"]` (capture failed or OCR not initialised).

- [ ] **Step 1: Implement `capture.ts`** and the `link-main.ts` passthrough.
- [ ] **Step 2: Add the `currency-exchange` branch in `Shortcuts.ts`.** On press: `captureGameWindow` → `ocrWorker.readCurrencyExchange` → `sendEventTo("last-active", { name: "MAIN->CLIENT::ocr-text", payload: { target, pressTime, ocrTime, paragraphs } })`. Any rejection sends `paragraphs: ["!ocr-unavailable"]`. Use the configured window title the overlay already attaches to. Leave the heist branch unchanged.
- [ ] **Step 3: Type-check and lint.** `cd main && npm run check-types && npx eslint src`, then `cd renderer && npm run check-types`. Expected: clean.
- [ ] **Step 4: Commit.**
  `git add main/src ipc/types.ts && git commit -m "Capture game window on Linux for currency exchange OCR"`

The Linux capture is checked end to end in Task 5, Step 6, once a hotkey can be bound.

### Task 5: Rate store, widget, settings

**Files:**
- Create: `renderer/src/web/currency-arbitrage/store.ts`
- Create: `renderer/src/web/currency-arbitrage/WidgetCurrencyArbitrage.vue`
- Create: `renderer/src/web/currency-arbitrage/settings-currency-arbitrage.vue`
- Test: `renderer/specs/web/currency-arbitrage/store.test.ts`
- Modify: `renderer/src/web/overlay/widgets.ts` (add `CurrencyArbitrageWidget`)
- Modify: `renderer/src/web/overlay/widget-registry.ts` (register)
- Modify: `renderer/src/web/settings/SettingsWindow.vue:338-352` (`case "currency-arbitrage": return [[SettingsCurrencyArbitrage]]`)
- Modify: `renderer/src/web/Config.ts:858-867` (push the hotkey action in the per-widget loop: `{ shortcut: hotkey, keepModKeys: true, action: { type: "ocr-text", target: "currency-exchange" } }`)
- Modify: the English locale file that holds `notepad.name` (find it with `grep -rn '"notepad"' renderer/`), to add the `currency_arbitrage` keys.

**Interfaces:**
- Consumes: Tasks 2 and 3.
- Produces:
  - `interface CurrencyArbitrageWidget extends Widget { anchor: Anchor; hotkey: string | null; staleMinutes: number; rates: RateBook; pathFrom: CurrencyId; pathTo: CurrencyId; pathAmount: number; quickAmounts: Record<CurrencyId, number> }`
  - `store.ts`: `applyCapture(book: RateBook, c: Capture): RateBook`, which returns a new book with key `${c.from}>${c.to}` set. Also `isStale(capturedAt: number, now: number, staleMinutes: number): boolean`.

- [ ] **Step 1: Write the failing tests** in `store.test.ts`:
  - Applying a capture to `{}` sets `divine>exalted`.
  - Applying a second `divine>exalted` capture replaces the first (new rate and `capturedAt`).
  - Applying `exalted>divine` leaves `divine>exalted` untouched.
  - `isStale(0, 5*60000, 5)` is false. `isStale(0, 5*60000+1, 5)` is true.
- [ ] **Step 2: Run to verify they fail**, then **implement `store.ts`**, then **run to verify they pass.** `cd renderer && npx vitest run specs/web/currency-arbitrage/store.test.ts`.
- [ ] **Step 3: Build the widget.**
  - Single instance, type `currency-arbitrage`. Follow `WidgetNotepad.vue`'s `uninitialized` block for defaults: `hotkey: null`, `staleMinutes: 5`, `rates: {}`, `pathFrom: "divine"`, `pathTo: "exalted"`, `pathAmount: 1`, and every `quickAmounts` value 1.
  - Listen to `Host.onEvent("MAIN->CLIENT::ocr-text")` where `target === "currency-exchange"`. Run `parseExchangeRead(paragraphs, Date.now())`. If ok, `config.rates = applyCapture(...)`; if not, keep the old rate.
  - Show a status line: ok gives `Divine → Exalted 296`; a reject shows its reason plus the raw strings that were read.
  - Sections, per the spec sketch:
    - Loops: only `profitPct > 0`, sorted by profit, with stale loops greyed and sorted last. Columns: path, instant %, posted %, stock limit, age.
    - Rate matrix, with "—" for missing cells and an age for each cell.
    - Path calculator, with from/to `<select>`s and a number `<input>` bound to config.
    - Quick reference, with one amount input per row.
  - Re-render ages every second with a single `setInterval` cleared on unmount.
- [ ] **Step 4: Build the settings and registration.**
  - Settings page: one `HotkeysGeneric` entry for `hotkey` (pattern: `settings-item-search.vue`) and a number input for `staleMinutes`.
  - Register the widget, the settings case and the Config.ts shortcut. Add locale keys for the widget name, the hotkey label and the stale label.
- [ ] **Step 5: Run the renderer checks.** `cd renderer && npx vitest run && npm run check-types && npx eslint src/web`. Expected: all pass.
- [ ] **Step 6: Manual end-to-end check (Linux).**
  - Run `./build-gamingalife.sh`, start the AppImage, add the widget from the menu and bind a hotkey.
  - In game, open Want Exalted / Have Divine. Move a widget so it covers the exchange panel, then press the hotkey. Expected: the status shows `Divine → Exalted <current top available>` and the matrix cell fills.
  - Press the hotkey with the exchange closed. Expected: "panel not found", nothing stored.
  - Restart the app. Expected: the rates are still there and shown as stale.
- [ ] **Step 7: Commit.**
  `git add renderer && git commit -m "Add currency arbitrage widget"`

### Task 6: Release notes and branch checks

**Files:**
- Modify: `RELEASE_NOTES.md`
- Modify: `AGENTS.md` (the Fork features list)

- [ ] **Step 1: Update the docs.**
  - `RELEASE_NOTES.md`: add a "Currency arbitrage" entry covering what it does, the hotkey, the five currencies, and that OCR data must be installed per `docs/ocr-guide.md`.
  - `AGENTS.md` Fork features: add one line pointing at `renderer/src/web/currency-arbitrage/` and `main/src/vision/CurrencyExchangeReader.ts`, plus the dev check script.
- [ ] **Step 2: Run the full checks** from Global Constraints, then the OCR check script from Task 1, Step 3. Expected: all pass, `3/3 screenshots match`.
- [ ] **Step 3: Commit.**
  `git add RELEASE_NOTES.md AGENTS.md && git commit -m "Document currency arbitrage"`

Merging to `dev`, the local build check on `dev`, pushing and the `dev` → `master` PR follow AGENTS.md and need the user's go-ahead.
