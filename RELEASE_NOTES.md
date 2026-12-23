## Exiled Exchange 2 — gamingalife build (Linux)

Fork of [Kvan7/exiled-exchange-2](https://github.com/Kvan7/exiled-exchange-2). Version `X.Y.Z-gamingalife.N` = upstream `X.Y.Z` + fork build `N`.

### Jewel check
Spot valuable jewels at a glance, without calling the trade API.
- **Settings → Jewel check** lists every mod for Ruby, Emerald, Sapphire, Diamond and their Time-Lost versions.
- Tag the ones you consider valuable, using the same 3 profiles as Map check.
- Item-check a non-unique jewel (hotkey) to see its mods coloured by your tags.

### Currency arbitrage
Find profitable currency loops from the in-game Currency Exchange.
- The **Currency arbitrage** widget is available in the overlay: it opens on its own the first time, and after you hide it, reopen it from its **Currency arbitrage** button in the widget menu. Its settings hold the capture hotkey and the stale threshold (default 5 minutes).
- Open a pair in the Currency Exchange and press the hotkey. One press stores one direction (Have → Want) at the top Available Trades rate. 20 captures cover all directions of Divine, Chaos, Annulment, Exalted and Fracturing.
- Shows profitable 2- and 3-step loops (instant profit, plus a "posted" figure for posting one tick inside the spread), the rate matrix with ages, a path calculator and a quick-reference table.
- Loops and paths are shown as whole-orb counts: the app picks the starting currency and the smallest amount that ends at least one orb up within the top row's stock.
- Bad reads are rejected and shown.
- Capture verified on Linux (X11). Needs OCR data installed, see `docs/ocr-guide.md`.

### Fixes
- Map/Jewel check no longer shows a false red **Outdated** tag on selected mods whose wording is shared by several stats (e.g. *increased maximum Energy Shield*).

### Updates
- Auto-updates from this fork's releases only.
- Shows when a newer upstream version exists ("Released upstream; fork build not available yet").

### Install
Download the `.AppImage` below, run `chmod +x` on it, and start it.

Known gap: the Time-Lost radius mod *"Notable Passive Skills in Radius also grant reduced Slowing Potency of Debuffs on You"* shows as not recognized (missing from upstream stat data).
