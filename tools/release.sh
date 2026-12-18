#!/bin/sh
# Publish an APK as a GitHub release. Usage: tools/release.sh 1.37.0
# Needs the GitHub CLI (gh) signed in, or GH_TOKEN set in the environment. The token is never stored in the repo.
set -e
cd "$(dirname "$0")/.."
V="$1"; [ -n "$V" ] || { echo "usage: tools/release.sh <version>"; exit 1; }
APK="Flow-$V.apk"; [ -f "$APK" ] || { echo "$APK not found. Build it first with ./build.sh"; exit 1; }
NOTES=$(awk -v v="## $V" '$0==v{f=1;next} /^## /{f=0} f' CHANGELOG.md)
gh release create "v$V" "$APK" --title "Flow $V" --notes "${NOTES:-Flow $V}"
