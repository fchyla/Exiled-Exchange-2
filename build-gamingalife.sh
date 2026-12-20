#!/bin/bash
# Fork build: upstream version + "-gamingalife" suffix, auto-updates from this fork.
# Kept out of upstream files so pulling upstream version bumps never conflicts.
set -euo pipefail
cd "$(dirname "$0")"

SUFFIX="gamingalife"
REPO_URL="https://github.com/fchyla/Exiled-Exchange-2.git"
VERSION="$(node -p "require('./main/package.json').version")-$SUFFIX"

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
