#!/bin/bash
# Fork build: upstream version + "-gamingalife" suffix, auto-updates from this fork.
# Kept out of upstream files so pulling upstream version bumps never conflicts.
set -euo pipefail
cd "$(dirname "$0")"

SUFFIX="gamingalife"
REPO_URL="https://github.com/fchyla/Exiled-Exchange-2.git"
# Schema: <upstream X.Y.Z>-gamingalife.<commit count>, e.g. 1.0.104-gamingalife.1937
# Commit count rises with every merge, so fork-only changes reach installed
# apps; an upstream bump (1.0.105-...) still sorts above any 1.0.104 build.
BUILD="$(git rev-list --count HEAD)"
VERSION="$(node -p "require('./main/package.json').version")-$SUFFIX.$BUILD"
[ -n "${GITHUB_OUTPUT:-}" ] && echo "version=$VERSION" >> "$GITHUB_OUTPUT"

(cd renderer && npm install --no-save && npm run build)
(cd main && npm install --no-save && npm run build)

cd main
# Updater must point at the fork: upstream's plain X.Y.Z sorts above
# X.Y.Z-gamingalife and would auto-replace this build. publish: "github"
# takes owner/repo from package.json "repository", so override that.
npx electron-builder build --linux --publish never \
  -c.extraMetadata.version="$VERSION" \
  -c.extraMetadata.repository.url="$REPO_URL" \
  -c.linux.artifactName='Exiled-Exchange-2-${version}.${ext}' # must match latest-linux.yml url
rm -rf squashfs-root # left behind by build/apprun-patch.test.mjs

echo "Built: main/dist/Exiled-Exchange-2-$VERSION.AppImage"
echo "Release: tag v$VERSION on the fork, upload the AppImage + main/dist/latest-linux.yml"
