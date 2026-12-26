# Modifier scan: design

Date: 2026-12-26
Status: approved 2026-12-26, with the rate limit requirement added

## Intent

The user wants to know which modifiers make an item valuable right now, and to
find those items in game with one search string. The existing price check goes
from item to price. This goes the other way: item type and price range in, top
10 modifiers out. The valuable modifiers shift as the league progresses, so the
user will repeat the scan and wants to see what changed.

Example: a valuable Expedition Tablet has "Expeditions have #% Surpassing chance
to contain an additional Verisium Remnant" and "Verisium Remnants have #% chance
to add an additional Runic Modifier in Map".

poe.ninja's builds page is the model for the overview (modifiers ranked by
percentage), not a data source.

## Goals

- Pick a tablet type and a price range, press Scan, see the top 10 modifiers.
- See which modifiers appear together on expensive tablets.
- Turn a selection into an in-game search string of at most 250 characters and
  save it to Stash Search, where it can have a hotkey.
- See how each modifier moved since an earlier scan.

## Non-goals

- Item types other than the eight tablets. The user wants all item types later,
  so the type list is data, but nothing else is built for that now.
- Automatic or background scans.
- Exact counts for each modifier (a possible later "Verify" button).
- Filtering by roll value, in the ranking or in the search string.
- Predicting prices. Listings are asking prices, not sales; the widget says so.

## Anti-goals (failure even if it "works")

- A top 10 full of modifiers that are common at every price.
- A scan that blocks the user's normal price checks, or breaks the trade site's
  rate limits.
- Small-sample noise presented as a finding.
- A string that misses good tablets. An occasional false match is acceptable:
  the user would rather check one by hand than search repeatedly.

## Approaches

1. **Sample listings (picked).** Read about 80 tablets from the range and 80
   cheap ones, then count modifiers. About 6 searches and 16 fetches. It shows
   which modifiers appear together. Percentages are estimates.
2. **One search per modifier, reading the match count.** Closer to exact, but
   about 75 searches, and pairs need hundreds more.
3. **Sample, then verify the top 10 with counts.** About 22 more searches.

The user picked 1: estimates are good enough, it is light enough to repeat, and
it extends best to gear, which has far more modifiers.

Also decided by the user: rank by over-representation against cheap tablets, not
by raw frequency; scan on demand and compare with saved scans; build strings as
one must-have modifier plus any of several others.

## Scan

**Types:** Breach, Expedition, Delirium, Ritual, Irradiated, Overseer, Abyss and
Temple Tablet. Search by base type, non-unique, identified, in the app's
selected league, with the listing type from the price-check settings
(`onlineleague` becomes `securable`, as `createTradeRequest` does).

**Range:** minimum, maximum, and exalted or divine. All required, minimum above
0 and below maximum. Remembered per type.

**Currency:** reuse the price check's conversion, `usePoeninja()` in
`renderer/src/web/background/Prices.ts`. Write no new rate code.

- A tablet worth half a divine is listed in exalted, so filtering on one listing
  currency would lose most of the cheap sample. Query in exalted equivalents.
- `findPriceByQuery` gives prices in divines, so exalted per divine is 1 divided
  by the price of an Exalted Orb. This works whichever core currency the user
  has set, unlike `xchgRate`.
- Convert each fetched listing's price with the same data and drop listings that
  fall outside their sample's range, or whose currency has no known price.
- If no rates are loaded, refuse to scan and say why, also for an exalted range:
  divine and chaos listings could not be valued. Private leagues have no rates.

**Bands:** results come back cheapest first, so one search over a wide range
would sample only its bottom. Split by equal price ratios:

| Sample | Range | Bands | Listings per band |
|---|---|---|---|
| Expensive | min to max | 4 | 20 |
| Cheap | min/8 to min/2 | 2 | 40 |

Take listings evenly spaced through each band's returned ids, not the first N.
Drop duplicate listing ids. Count listings from one seller with the same set of
modifiers once.

**Counting:** count each modifier at most once per tablet. Identify it by the
trade stat id, ignoring the roll. Read the explicit, fractured, desecrated and
crafted groups; ignore implicits (every tablet of a type has the same one).

**Ranking:** with `a` of `n` expensive and `b` of `m` cheap tablets, score is
`((a+1)/(n+2)) / ((b+1)/(m+2))`. Include a modifier only if `a >= 5` and its
expensive share is higher than its cheap share. Show the top 10, or fewer.
"Sort by most common" shows the top 10 by expensive share instead, without the
second condition.

**Thin data:** if either sample has fewer than 30 tablets, show the result with
a warning that names the sample and its size. If either is empty, show an error
and no ranking.

## Rate limits

The user requires a rate limit on this feature, accepts waiting 10 to 20 seconds
for a result, and will not scan often.

**Trade site limits.** `requestTradeResultList` throws instead of waiting when
the limiter is busy, so the scan needs its own request loop. It shares
`RATE_LIMIT_RULES` and calls `adjustRateLimits` on every response, as the price
check does. Requests go out one at a time. Before each one, wait until every
limiter for that endpoint has more free slots than the reserve, or is completely
free (the starting limiter has a single slot). The reserve is 1 search and 2
fetches, which is what one price check needs at first.

**The feature's own limits:**

- One scan at a time. Scan is disabled while one runs.
- 60 seconds between scan starts, across all types, with a countdown on the
  button. A cancelled or failed scan counts too.
- At most 12 searches and 20 fetches per scan, enforced in the request loop.
- On HTTP 429, stop the scan, do not retry, and keep Scan disabled for the
  `Retry-After` time or 60 seconds, whichever is longer.

**Time.** 10 to 20 seconds is the target, not a guarantee: the trade site sets
the limits and recent price checks use the same allowance. Never exceed a limit
to meet it. The first live scan measures the real time. If it is regularly over
20 seconds, reduce the sample size before touching the reserve.

The widget shows progress and a Cancel button. On an error or cancel, drop the
partial scan and keep the previous result on screen.

## Saved scans

Store per scan: time, league, type, range, currency, sample sizes, and both
counts per modifier. The latest scan per type also keeps what is needed to show
it again after a restart (modifier texts and pair counts).

Compare with the most recent scan at least 24 hours older, or the previous scan
if there is none. Only compare scans with the same league, type, range and
currency, because a different range is not a market change. Show the change in
expensive share in points and the date compared with, or "new" if the modifier
was absent. Keep at most one scan per day for 7 days, plus the latest two.

## Search string

```
"expedition tablet" "<must-have>" "<any 1>|<any 2>|<any 3>"
```

Quoted groups are ANDed and `|` is OR. The type group is always there. The
must-have group and the any-of group are each optional.

- **Fragments:** for each modifier, use the shortest piece of its text that
  starts at a word, has at least 5 characters, contains only letters and spaces,
  and appears in no other modifier seen in either sample, nor in the type name.
  If the modifier was seen with several wordings (singular and plural), the
  piece must be in all of them. If no such piece exists, use the longest
  letters-and-spaces run and accept false matches.
- **Suggestion:** must-have is the top-ranked modifier. Any-of is up to 5 others
  from the top 10, best ranked first, that appear with it on at least 3 expensive
  tablets and have a score of at least 1.5. (Changed after the first live scan:
  ordering by how often they appear together suggested modifiers that are common
  at every price.) Changing the must-have recomputes any-of; the user can then
  tick and untick.
- **Limit:** show the length. Over 250 characters, disable Save and say so.
- **Save:** goes to a Stash Search widget called "Modifier scan", created on the
  first save. One entry per type, named after it. Saving again replaces the text
  and keeps the hotkey, so the hotkey always runs the latest string.

## Widget

```
Modifier scan                                   asking prices, not sales
[Expedition Tablet v]  [ 1 ] to [ 20 ] [divine v]  [ Scan ]
78 in range, 74 cheap · 5 min ago · compared with 24 Dec
sort: (o) over-represented  ( ) most common

must any  modifier                            range  cheap  change
(o)       Additional Verisium Remnant          41%     6%    +18
( ) [x]   Additional Runic Modifier            33%     4%    new
             often with: Additional Verisium Remnant (71%)
...
"expedition tablet" "verisium remnant" "runic mod"      47/250  [ Save ]
```

Figures and fragments are invented. "Often with" names the modifier that most
often shares an expensive tablet with this row's modifier. The must-have can be
cleared.

It is a single fork-only widget, hidden by default and opened from the overlay
menu. Like currency arbitrage, it is ensured on every config load, not added by
a config version bump. It has no settings page or hotkey of its own: all
controls live in the widget.

## Constraints

- Linux AppImage is the release target; nothing here is platform-specific.
- Keep code in `renderer/src/web/modifier-scan/` where possible, so upstream
  merges stay clean. Wiring touches `Config.ts`, `widgets.ts` and
  `widget-registry.ts`.
- No new dependencies.
- Modifier text must be in the game client's language, because the search string
  is matched against the client's text.

## What the live trade site does (checked 2026-12-26)

1. A price filter with no currency option works in exalted equivalents: one
   search returned chaos and exalted listings together, sorted by value. No
   per-currency searches are needed. No divine listing was in the 10 fetched.
2. Every explicit modifier has a stat id, in `explicitMods[].hash`, written as
   `stat.explicit.stat_1640965354`.
3. A decimal price is accepted.
4. Limits (requests:seconds): search 5:10, 15:60, 30:300, 600:21600; fetch 12:4,
   16:12, 50:300, 1000:21600. About three scans fit in five minutes.
5. A search returns at most 50 ids, not 100. With thousands of matches they all
   sit near the band's lowest price. So the bands act as price points: for 1 to
   20 divine, about 1, 2.1, 4.5 and 9.5 divine.
6. The site's currency rates differ from poe.ninja's (about 10% for chaos). The
   check on converted prices therefore allows 15% beyond a sample's range. The
   gap between cheap and expensive is a factor of 2, so they cannot mix.

In game, confirm that a generated string highlights the right tablets. The
search syntax and the 250 limit come from community guides.

## Tests

Unit tests in `renderer/specs/web/modifier-scan/` for bands, seller
de-duplication, counting and ranking, scan comparison, fragments, string
building including the 250 limit, and the feature's own rate limits. Network code is checked by a real scan.

## Left to the builder

File split, styling, storage field names, and wording of messages.
