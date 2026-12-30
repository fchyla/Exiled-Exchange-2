# AGENTS.md

Fork of [Kvan7/exiled-exchange-2](https://github.com/Kvan7/exiled-exchange-2) (`origin` = `fchyla/Exiled-Exchange-2`). Releases are Linux AppImages built by GitHub Actions.

## Branches and release flow

- `master`: release branch, protected, changes only via pull request. Every merge builds and publishes a release.
- `dev`: integration branch. All work is merged here first.
- Feature branches: one per change, branched from `dev` (e.g. `feature/<name>`, `fix/<name>`, `docs/<name>`).

Flow:
1. `git checkout -b feature/<name> dev`, then commit the work.
2. Run the checks (below) on the feature branch.
3. Merge the feature branch into `dev`.
4. Verify a local build on `dev`: `./build-gamingalife.sh`, then start the AppImage in `main/dist/`.
5. Push `dev`.
6. Release: open a PR `dev` → `master` on GitHub. Merging it triggers the release workflow.

Never push or commit directly to `master`.

## Checks

```bash
cd renderer && npx vitest run && npm run check-types && npx eslint src/web
cd main && npm run check-types && npx eslint src && node --test --experimental-strip-types src/is-newer-version.test.mjs
```

## Build and versioning

- `./build-gamingalife.sh` builds the AppImage into `main/dist/`.
- Version: `<upstream X.Y.Z>-gamingalife.<commit count>`, e.g. `1.0.104-gamingalife.1939`. `X.Y.Z` comes from upstream's `main/package.json`, so never edit that version by hand.
- The app installs updates only from this fork's releases. It also reports a newer upstream version without downloading it.
- `.github/workflows/build-gamingalife.yml` runs on push to `master` (i.e. PR merge) or manually. It publishes release `v<version>` using `RELEASE_NOTES.md` as the description, so update that file when features change.
- Upstream workflows (`main.yml`, `test.yml`, `pages.yml`) are disabled in the fork's GitHub settings. Leave their files unchanged.

## Syncing upstream

```bash
git remote add upstream https://github.com/Kvan7/exiled-exchange-2.git  # once
git fetch upstream
git checkout -b sync/upstream-<version> dev
git merge upstream/master
```

Then follow the normal flow. Keep fork changes in fork-only files where possible, to keep merges conflict-free.

## Fork features

- Jewel check: `renderer/src/web/jewel-check/`. It reuses the Map check UI (`renderer/src/web/map-check/`). The mod list in `jewel-mods.ts` was generated from the jewel mod dumps (`*.txt` in the repo root, untracked). `renderer/specs/web/jewel-check/jewel-mods.test.ts` checks it against the stat data.
- Upstream update notice: `main/src/AppUpdater.ts`, `main/src/is-newer-version.ts`.
- Currency arbitrage: `renderer/src/web/currency-arbitrage/` (widget), `main/src/vision/CurrencyExchangeReader.ts` and `main/src/vision/capture.ts` (screen capture + OCR). Dev check: `main/scripts/check-exchange-ocr.ts`, needs the untracked screenshots in `local-assets/`.
- Modifier scan: `renderer/src/web/modifier-scan/`. Samples trade listings with its own limits in `limits.ts`, on top of the price check's rate limiters. The trade site's behaviour it relies on is recorded in `docs/superpowers/specs/2026-12-26-modifier-scan-design.md`.
