# Modifier Scan Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An overlay widget that samples trade listings for a tablet type and price range, ranks the 10 modifiers that set expensive tablets apart, and saves an in-game search string for them.

**Architecture:** Pure modules do the analysis, the search string and the storage. One module does the network scan behind its own limits, sharing the price check's rate limiters. A Vue widget ties them together. Everything is in a fork-only folder, wired in like currency arbitrage.

**Tech Stack:** TypeScript, Vue 3, vitest. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-26-modifier-scan-design.md`

## Global Constraints

- Branch: `feature/modifier-scan`, from `dev`. Never commit to `master`. Stage files by name: the tree has unrelated untracked files and a modified `.gitignore`.
- New code goes in `renderer/src/web/modifier-scan/`, tests in `renderer/specs/web/modifier-scan/`. Paths below are relative to `renderer/`. Run commands from `renderer/`.
- No config version bump. No edits to `price-check/trade/*`.
- Samples: expensive = min to max, 4 bands of 20. Cheap = min/8 to min/2, 2 bands of 40.
- Limits: one scan at a time; 60 s between scan starts; at most 12 searches and 20 fetches per scan; reserve of 1 search and 2 fetches; on HTTP 429 stop, no retry.
- Target time is 10 to 20 seconds. Never exceed a limit to meet it.
- Search string is at most 250 characters.
- The widget says "asking prices, not sales".

## Review Focus

1. A price check during a scan must still get a slot (Task 4).
2. A cancelled or failed scan must leave the previous result and saved scans untouched (Task 5).
3. A listing with no price, a null fetch entry, or a currency with no known rate must be skipped, not crash the scan or count as cheap (Task 5).
4. Changing tablet type, or a scan with no ranked modifiers, must not leave the old type's modifiers in the string (Tasks 3 and 7).
5. Saving again after the user renamed or deleted the Stash Search widget must not lose their other entries or crash (Task 6).

## Files

| File | Responsibility |
|---|---|
| `src/web/modifier-scan/types.ts` | Shared types, the tablet list |
| `src/web/modifier-scan/analyze.ts` | Bands, sampling, counting, ranking, comparison |
| `src/web/modifier-scan/search-string.ts` | Fragments, suggestion, string |
| `src/web/modifier-scan/limits.ts` | Cooldown and request slots |
| `src/web/modifier-scan/scan.ts` | Trade requests, price conversion, scan loop |
| `src/web/modifier-scan/store.ts` | Widget config, saved scans, Stash Search entry |
| `src/web/modifier-scan/WidgetModifierScan.vue` | UI |

---

### Task 1: Check the trade site's behaviour

**Files:**
- Create: `specs/web/modifier-scan/listing.fixture.json`
- Modify: `../docs/superpowers/specs/2026-12-26-modifier-scan-design.md` (record the findings)

**Interfaces:**
- Produces: the fixture (an array of 2 fetched entries) and a recorded yes/no for each question below. Task 5 depends on the first answer.

- [ ] **Step 1: Search.** POST to `https://www.pathofexile.com/api/trade2/search/<league>` with a generic User-Agent and no personal details. Get the league from `/api/trade2/data/leagues`. Pick `min` and `max` in exalted around the current value of 1 divine.

```json
{"query":{"status":{"option":"securable"},"type":"Expedition Tablet","stats":[{"type":"and","filters":[]}],"filters":{"type_filters":{"filters":{"rarity":{"option":"nonunique"}}},"misc_filters":{"filters":{"identified":{"option":"true"}}},"trade_filters":{"filters":{"price":{"min":0,"max":0}}}}},"sort":{"price":"asc"}}
```

If the site refuses the request, ask the user to run the same request in the browser console on the trade page and paste the result. Do not work around the block.

- [ ] **Step 2: Fetch 10 ids** from `/api/trade2/fetch/<ids>?query=<id>` and answer:
  1. Do results include listings priced in `divine` as well as `exalted`? If the first 10 are all one currency, fetch 10 from the end of the list before answering no.
  2. Does each explicit modifier have a stat id, and is it in `explicitMods[].hash` or `extended.hashes.explicit`?
  3. Is a decimal `min` such as `0.5` accepted?
  4. What do the `x-rate-limit-*` headers say for search and fetch?

- [ ] **Step 3: Save the fixture.** Keep 2 entries. Replace account and character names with `seller1` and `seller2`, and remove whisper text and tokens.

- [ ] **Step 4: Record the four answers** under "Check against the live trade site first" in the spec.

- [ ] **Step 5: Commit** both files: `Record trade site behaviour for modifier scan`.

---

### Task 2: Analysis

**Files:**
- Create: `src/web/modifier-scan/types.ts`, `src/web/modifier-scan/analyze.ts`
- Test: `specs/web/modifier-scan/analyze.test.ts`

**Interfaces:**
- Produces, in `types.ts`:

```ts
export const TABLETS = [
  "Breach Tablet", "Expedition Tablet", "Delirium Tablet", "Ritual Tablet",
  "Irradiated Tablet", "Overseer Tablet", "Abyss Tablet", "Temple Tablet",
] as const;
export type TabletType = (typeof TABLETS)[number]; // also the item's refName
export interface ScanRange { min: number; max: number; currency: "exalted" | "divine" }
export interface Mod { id: string; text: string } // text: markup removed, numbers replaced by "#"
export interface Listing { id: string; account: string; priceEx: number; mods: Mod[] }
export interface ScanSummary extends ScanRange {
  at: number; league: string; type: TabletType;
  expensiveSize: number; cheapSize: number;
  counts: Record<string, [expensive: number, cheap: number]>;
}
export interface ScanResult extends ScanSummary {
  texts: Record<string, string[]>;               // every wording seen, both samples
  pairs: Record<string, Record<string, number>>; // expensive sample only, symmetric
}
export interface RankedMod {
  id: string; text: string; expensiveShare: number; cheapShare: number;
  score: number; oftenWith?: { id: string; share: number };
}
```

- Produces, in `analyze.ts`:

```ts
export function priceBands(min: number, max: number, count: number): Array<[number, number]>;
export function pickEvenly<T>(items: T[], count: number): T[];
export function dedupe(listings: Listing[]): Listing[];
export function summarize(expensive: Listing[], cheap: Listing[]):
  Pick<ScanResult, "expensiveSize" | "cheapSize" | "counts" | "texts" | "pairs">;
export function rankMods(result: ScanResult, sort: "score" | "common"): RankedMod[];
export function findComparison(current: ScanSummary, saved: ScanSummary[]): ScanSummary | undefined;
export function shareChange(id: string, current: ScanSummary, previous: ScanSummary): number | "new";
```

- [ ] **Step 1: Write the failing tests**

```ts
// mod(id) => ({ id, text: id }); listing(over) fills defaults
test("bands have equal price ratios", () => {
  expect(priceBands(1, 16, 4)).toEqual([[1, 2], [2, 4], [4, 8], [8, 16]]); // toBeCloseTo per number
});
test("pickEvenly spans the list, first and last included", () => {
  expect(pickEvenly([0, 1, 2, 3, 4, 5, 6, 7, 8], 3)).toEqual([0, 4, 8]);
  expect(pickEvenly([1, 2], 20)).toEqual([1, 2]);
  expect(pickEvenly([], 20)).toEqual([]);
});
test("dedupe drops repeated ids and one seller's same modifier set", () => {
  // same id twice -> 1; same account + mods a,b vs b,a -> 1;
  // same account, different mods -> 2; different accounts, same mods -> 2
});
test("summarize counts a modifier once per tablet", () => {
  // a tablet listing mod "a" twice gives counts.a = [1, 0]
});
test("score uses add-one smoothing", () => {
  // sizes 80/80, counts.a = [32, 5] -> score toBeCloseTo(5.5), shares 0.4 and 0.0625
});
test("rankMods drops modifiers seen fewer than 5 times, or no more common than in cheap", () => {
  // a [4, 0] excluded; b [5, 0] included; c [40, 40] excluded by "score"
});
test("common sort keeps c and orders by expensive share", () => {});
test("rankMods returns at most 10", () => {});
test("oftenWith is the most frequent partner", () => {
  // counts.a = [10, 0], pairs.a = { b: 7, c: 2 } -> { id: "b", share: 0.7 }
});
test("findComparison picks the newest scan at least 24 h older", () => {
  // ages 2 h, 30 h, 60 h -> the 30 h scan
});
test("findComparison falls back to the previous scan", () => {
  // ages 2 h and 5 h -> the 2 h scan
});
test("findComparison ignores another league, type, min, max or currency", () => {
  // -> undefined for each
});
test("shareChange is in points, or new", () => {
  // 0.62 vs 0.44 -> toBeCloseTo(18); no entry or a count of 0 in previous -> "new"
});
```

- [ ] **Step 2:** Run `npx vitest run specs/web/modifier-scan/analyze.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Score: `((a+1)/(n+2)) / ((b+1)/(m+2))`. `"common"` keeps the 5-listing minimum but drops the expensive-over-cheap condition. The displayed `text` is the first wording seen.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5: Commit** `Add modifier scan analysis`.

---

### Task 3: Search string

**Files:**
- Create: `src/web/modifier-scan/search-string.ts`
- Test: `specs/web/modifier-scan/search-string.test.ts`

**Interfaces:**
- Consumes: `ScanResult`, `RankedMod` from Task 2.
- Produces:

```ts
export const MAX_SEARCH_LENGTH = 250;
export interface Selection { must: string | null; any: string[] } // modifier ids
export function findFragment(id: string, texts: Record<string, string[]>, typeName: string): string;
export function suggestAny(must: string | null, ranked: RankedMod[], pairs: ScanResult["pairs"]): string[];
export function suggestSelection(ranked: RankedMod[], pairs: ScanResult["pairs"]): Selection;
export function buildSearch(typeName: string, sel: Selection, texts: Record<string, string[]>): string;
```

- [ ] **Step 1: Write the failing tests**

```ts
const texts = {
  remnant: ["Expeditions have #% Surpassing chance to contain an additional Verisium Remnant"],
  runic: ["Verisium Remnants have #% chance to add an additional Runic Modifier in Map"],
};
const TYPE = "Expedition Tablet";
test("fragment is short and unique", () => {
  expect(findFragment("remnant", texts, TYPE)).toBe("surpa");
  expect(findFragment("runic", texts, TYPE)).toBe("modif");
});
test("fragment is in every wording of the modifier", () => {
  // ["Map contains # additional Shrine", "Map contains # additional Shrines"]
  // -> both lowercased wordings include the fragment
});
test("fragment never crosses a number or a line break", () => {});
test("with no unique piece, uses the longest letters-and-spaces run", () => {
  // a: "#% increased Rarity", b: "#% increased Rarity of Waystones" -> a gives "increased rarity"
});
test("builds must-have plus any-of", () => {
  expect(buildSearch(TYPE, { must: "remnant", any: ["runic"] }, texts))
    .toBe('"expedition tablet" "surpa" "modif"');
});
test("joins any-of with a pipe, and leaves out empty groups", () => {
  // must null, any [remnant, runic] -> '"expedition tablet" "surpa|modif"'
  // must null, any [] -> '"expedition tablet"'
});
test("suggests partners seen at least 3 times, most frequent first, at most 5", () => {
  // pairs.m = { a: 3, b: 9, c: 2, d: 4, e: 5, f: 6, g: 7 }, all ranked -> [b, g, f, e, d]
});
test("suggestAny ignores partners outside the ranked list", () => {});
test("no ranked modifiers gives an empty selection", () => {
  expect(suggestSelection([], {})).toEqual({ must: null, any: [] });
});
```

- [ ] **Step 2:** Run `npx vitest run specs/web/modifier-scan/search-string.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Lowercase everything. Split each wording into runs of letters and spaces (`\p{L}`, so other client languages work). Candidates start at a word, have at least 5 characters and do not end in a space. Take the shortest that is in every wording and in no other modifier or `typeName`; break ties by the longer starting word, then by the earlier position. `suggestAny` returns `[]` when `must` is null.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5: Commit** `Add modifier scan search string builder`.

---

### Task 4: Rate limits

**Files:**
- Create: `src/web/modifier-scan/limits.ts`
- Test: `specs/web/modifier-scan/limits.test.ts`

**Interfaces:**
- Consumes: `RateLimiter` from `@/web/price-check/trade/RateLimiter`.
- Produces:

```ts
export const COOLDOWN_MS = 60_000;
export const MAX_REQUESTS = { SEARCH: 12, FETCH: 20 } as const;
export const RESERVE = { SEARCH: 1, FETCH: 2 } as const;
export type RequestKind = keyof typeof MAX_REQUESTS;
export class ScanGate {                 // one shared instance: export const scanGate
  start(now: number): void;             // throws if a scan is running or cooling down
  finish(): void;
  block(now: number, retryAfterSec: number | null): void; // max(60 s, retryAfter) from now
  remainingMs(now: number): number;     // 0 when a scan may start; ignores running
  readonly running: boolean;            // reactive, like the cooldown end
}
export class RequestBudget { use(kind: RequestKind): void } // throws past MAX_REQUESTS
export function hasFreeSlot(limiters: Iterable<RateLimiter>, reserve: number): boolean;
export function acquireSlot(limiters: Set<RateLimiter>, reserve: number, signal: AbortSignal): Promise<void>;
```

- [ ] **Step 1: Write the failing tests** (`vi.useFakeTimers()`)

```ts
test("a second scan cannot start while one runs, or within 60 s of the last start", () => {
  // start(0); start(1) throws; finish(); remainingMs(20_000) = 40_000;
  // start(59_999) throws; start(60_000) works
});
test("block waits for the longer of 60 s and Retry-After", () => {
  // block(0, 300) -> remainingMs(0) = 300_000; on a new gate, block(0, 5) and block(0, null) -> 60_000
});
test("budget throws on search 13 and fetch 21", () => {});
test("a single-slot limiter can be used when idle", () => {
  // new RateLimiter(1, 5), reserve 1 -> true; after wait() -> false
});
test("the scan leaves the reserve free for price checks", () => {
  // new RateLimiter(5, 10), reserve 1: after 4 wait() calls -> false, and limiter.available is 1
});
test("every limiter must have room", () => {});
test("acquireSlot waits, then takes one slot from each limiter", async () => {});
test("acquireSlot uses limiters added while it waits", async () => {
  // adjustRateLimits replaces the set's contents
});
test("acquireSlot rejects on abort and takes no slot", async () => {});
```

- [ ] **Step 2:** Run `npx vitest run specs/web/modifier-scan/limits.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** A limiter has room when `available > reserve` or its `stack` is empty. `acquireSlot` rereads the set every 250 ms. Once all have room it calls `wait()` on each in the same tick, so nothing can take the slot in between.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5: Commit** `Add modifier scan rate limits`.

---

### Task 5: Scan

**Files:**
- Create: `src/web/modifier-scan/scan.ts`
- Test: `specs/web/modifier-scan/scan.test.ts` (uses Task 1's fixture)

**Interfaces:**
- Consumes: Tasks 2 and 4; `Host.proxy`; `getTradeEndpoint`, `RATE_LIMIT_RULES`, `adjustRateLimits` from `@/web/price-check/trade/common`; `SearchResult` from `pathofexile-trade`; `parseAffixStrings` from `@/parser/Parser`; `getCurrencyDetailsId` from `@/web/price-check/trends/getDetailsId`.
- Produces:

```ts
export type PriceInDivines = (tradeCurrency: string) => number | undefined;
export function toExalted(amount: number, tradeCurrency: string, price: PriceInDivines): number | undefined;
export function parseListing(entry: unknown, price: PriceInDivines): Listing | undefined;
export interface ScanOptions {
  type: TabletType; typeName: string; range: ScanRange; league: string;
  listingType: "any" | "online" | "securable" | "available";
  price: PriceInDivines; signal: AbortSignal;
  onProgress: (done: number, total: number) => void; // requests
}
export function runScan(opts: ScanOptions): Promise<ScanResult>;
```

- [ ] **Step 1: Write the failing tests.** Mock `Host.proxy` and `acquireSlot`.

```ts
test("toExalted converts through divines", () => {
  // price: exalted 0.004, chaos 0.02 -> 2 divine = 500; 3 chaos = 15; 7 exalted = 7
  // unknown currency -> undefined; exalted works even when price() knows nothing
});
test("parseListing reads the live fixture", () => {
  // each fixture entry gives at least one mod; ids match /^stat_/; text has no digits or "["
});
test("parseListing ignores implicits and reads fractured, desecrated and crafted", () => {});
test("parseListing returns undefined for null, no price, or an unknown currency", () => {});
test("runScan makes 6 searches and 16 fetches when every band is full", async () => {});
test("runScan drops listings whose converted price is outside their sample", async () => {});
test("runScan searches by type name, non-unique, identified, with band prices in exalted", async () => {});
test("a divine range with no known rate throws before any request", async () => {});
test("an empty sample throws an error naming it", async () => {});
test("429 stops at once, blocks the gate for Retry-After, and is not retried", async () => {});
test("abort stops before the next request and rejects", async () => {});
test("the gate is released after success, error and abort", async () => {});
```

- [ ] **Step 2:** Run `npx vitest run specs/web/modifier-scan/scan.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.**
  - Validate the range and rate first, then `scanGate.start`, with `finish` in `finally`.
  - Per request, in this order: budget, `acquireSlot`, `Host.proxy` with the signal, `adjustRateLimits`, status check, JSON, `error` field. Requests run one at a time.
  - Modifier id: the `stat_...` part of the hash, from wherever Task 1 found it. If there is none, use the normalized text.
  - If Task 1 answered **yes** to question 1, send no currency option. If **no**, search each band twice, with `price.option` `exalted` and `divine` and the range converted for each, and split the band's listings by match total in multiples of 10. That keeps fetches at 16. Build only the variant that applies.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5: Commit** `Add modifier scan trade requests`.

---

### Task 6: Storage

**Files:**
- Create: `src/web/modifier-scan/store.ts`
- Modify: `src/web/overlay/widgets.ts`, `src/web/Config.ts` (next to `ensureArbitrageWidget`)
- Test: `specs/web/modifier-scan/store.test.ts`

**Interfaces:**
- Consumes: Task 2 types; `StashSearchWidget`.
- Produces, in `widgets.ts`:

```ts
export interface ModifierScanWidget extends Widget {
  anchor: Anchor;
  type: TabletType;
  ranges: Partial<Record<TabletType, ScanRange>>;
  latest: Partial<Record<TabletType, ScanResult>>;
  scans: ScanSummary[];
  stashWidgetId: number | null;
}
```

- Produces, in `store.ts`:

```ts
export const initModifierScanWidget: (wmId?: number) => ModifierScanWidget;
export function ensureModifierScanWidget(widgets: Widget[]): void;
export function pruneScans(scans: ScanSummary[], now: number): ScanSummary[];
export function recordScan(config: ModifierScanWidget, result: ScanResult): void;
export function saveToStashSearch(widgets: Widget[], config: ModifierScanWidget, name: string, text: string): void;
```

- [ ] **Step 1: Write the failing tests**

```ts
test("ensure adds one hidden widget with a free id, and only once", () => {});
test("prune keeps the newest scan per day for 7 days, plus the latest two", () => {
  // grouped by league and type; two scans today are both kept, a third older one today is dropped;
  // an 8-day-old scan is dropped unless it is one of the latest two
});
test("recordScan sets latest for the type, and stores a summary without texts or pairs", () => {});
test("first save creates a hidden Stash Search widget called Modifier scan", () => {
  // enableHotkeys true, one entry { name: "Expedition Tablet", hotkey: null }, stashWidgetId set
});
test("saving again replaces the text and keeps id and hotkey", () => {});
test("another type adds a second entry", () => {});
test("a renamed widget is still found, and its other entries survive", () => {});
test("a deleted widget is created again", () => {});
```

- [ ] **Step 2:** Run `npx vitest run specs/web/modifier-scan/store.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** The new widget is complete at creation (no `uninitialized` flag): `wmTitle: "Modifier scan"`, `wmWants: "hide"`, `wmFlags: ["invisible-on-blur"]`, type `Expedition Tablet`. Find the Stash Search widget by `stashWidgetId`, not by title. Call `ensureModifierScanWidget` right after `ensureArbitrageWidget`.
- [ ] **Step 4:** Run `npx vitest run`. Expected: PASS, including the existing config tests.
- [ ] **Step 5: Commit** `Store modifier scans and save strings to Stash Search`.

---

### Task 7: Widget

**Files:**
- Create: `src/web/modifier-scan/WidgetModifierScan.vue`
- Modify: `src/web/overlay/widget-registry.ts`, `public/data/en/app_i18n.json` (`"modifier_scan": { "name": "Modifier scan" }`), `../RELEASE_NOTES.md`, `../AGENTS.md` (Fork features)

**Interfaces:**
- Consumes: everything above; `usePoeninja`, `useLeagues`, `ITEM_BY_REF`, `saveConfig`, `pushHostConfig`. Follow `WidgetCurrencyArbitrage.vue` for structure and styling.

- [ ] **Step 1: Build the controls.** Type select, min, max, currency and Scan. Changing type loads that type's range and latest result, and recomputes the selection from that result (empty if there is none). Scan is disabled for an invalid range, no league, a running scan or cooldown, and shows the countdown. While scanning, show progress and Cancel.
- [ ] **Step 2: Connect the scan.** `typeName` is the localized name from `ITEM_BY_REF("ITEM", type)`. `price` uses `findPriceByQuery(getCurrencyDetailsId(currency))?.primaryValue`. `listingType` comes from the price-check settings, with `onlineleague` becoming `securable`. Call `queuePricesFetch()` when the widget is shown. On success: `recordScan`, new selection, `saveConfig()`. On error or cancel: show the message, change nothing else.
- [ ] **Step 3: Build the results.** Sample sizes, age, comparison date and "asking prices, not sales". A warning naming any sample under 30. The sort switch. Per row: must-have radio (clicking the selected one clears it), any-of checkbox (disabled for the must-have), text, both shares, change, and "often with". Changing the must-have calls `suggestAny`. With no ranked modifiers, say so.
- [ ] **Step 4: Build the string row.** The string, `length/250` and Save. Save is disabled over 250, with a message, or when nothing is selected. Save calls `saveToStashSearch`, `saveConfig()` and `pushHostConfig()`, then confirms.
- [ ] **Step 5: Register and document.** Add the widget to the registry and translations, a "Modifier scan" section to the release notes, and a line to AGENTS.md.
- [ ] **Step 6: Run all renderer checks.** `npx vitest run && npm run check-types && npx eslint src/web`. Expected: no failures.
- [ ] **Step 7: Commit** `Add modifier scan widget`.

---

### Task 8: Check it for real

- [ ] **Step 1:** Build with `../build-gamingalife.sh` and start the AppImage from `main/dist/`.
- [ ] **Step 2:** Scan Expedition Tablets with a range the user picks. Record the duration and request count. If scans regularly take over 20 seconds, reduce listings per band; do not touch the reserve.
- [ ] **Step 3:** Run a price check during a scan. Expected: it returns results, not "Retry after".
- [ ] **Step 4:** Cancel a scan. Expected: the previous result stays and the cooldown runs. Restart the app. Expected: the latest result is still there.
- [ ] **Step 5 (user, in game):** Save a string, open the tablet stash tab and click the entry. Expected: tablets with the must-have and at least one any-of modifier are highlighted. If not, copy one tablet's text and compare it with the fragments.
- [ ] **Step 6:** Commit any fixes, then use superpowers:finishing-a-development-branch.
