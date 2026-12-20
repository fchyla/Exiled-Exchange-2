## Exiled Exchange 2 — gamingalife build (Linux)

Fork of [Kvan7/exiled-exchange-2](https://github.com/Kvan7/exiled-exchange-2). Version `X.Y.Z-gamingalife.N` = upstream `X.Y.Z` + fork build `N`.

### Jewel check
Spot valuable jewels at a glance, without calling the trade API.
- **Settings → Jewel check** lists every mod for Ruby, Emerald, Sapphire, Diamond and their Time-Lost versions.
- Tag the ones you consider valuable, using the same 3 profiles as Map check.
- Item-check a non-unique jewel (hotkey) to see its mods coloured by your tags.

### Fixes
- Map/Jewel check no longer shows a false red **Outdated** tag on selected mods whose wording is shared by several stats (e.g. *increased maximum Energy Shield*).

### Updates
- Auto-updates from this fork's releases only.
- Shows when a newer upstream version exists ("Released upstream; fork build not available yet").

### Install
Download the `.AppImage` below, run `chmod +x` on it, and start it.

Known gap: the Time-Lost radius mod *"Notable Passive Skills in Radius also grant reduced Slowing Potency of Debuffs on You"* shows as not recognized (missing from upstream stat data).
