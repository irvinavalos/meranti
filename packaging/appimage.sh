#!/usr/bin/env bash
# Builds the AppImage. Meant for the oldest Ubuntu that should be able to run it (see
# .github/workflows/release.yml), since it won't start where glibc is older than here.
set -euo pipefail
cd "$(dirname "$0")/.."
out=src-tauri/target/release/bundle/appimage

# strip breaks biber, a program with an archive at its end. The tools need no FUSE this way.
export NO_STRIP=true APPIMAGE_EXTRACT_AND_RUN=1
rm -rf "$out"
pnpm tauri build --bundles appimage
appdir=$(echo "$out"/*.AppDir)

# linuxdeploy may have changed the bundled programs, which bring all they need.
cp -a src-tauri/binaries/. "$appdir/usr/lib/Meranti/binaries/"

# The licences of the system's libraries inside, and where their source is.
notes="$appdir/usr/lib/Meranti/licences/system"
mkdir -p "$notes"
: > "$out/system-sources"
echo "Libraries of $(. /etc/os-release; echo "$PRETTY_NAME") in this AppImage. The source of each is at the address given." > "$notes/SOURCES.txt"
# Those of the bundled tools have notices of their own.
find "$appdir/usr" -path '*/Meranti/binaries' -prune -o -name '*.so*' -printf '%f\n' | sort -u | while read -r lib; do
  owner=$(dpkg -S "*/$lib" 2>/dev/null | head -1 | cut -d: -f1 || true)
  if [ -n "$owner" ]; then echo "$owner"; else echo "No package has $lib" >&2; fi
done | sort -u | while read -r package; do
  cp "$(readlink -f "/usr/share/doc/$package/copyright")" "$notes/$package.txt"
  dpkg-query -W -f '${source:Package} ${source:Version}\n' "$package" |
    while read -r source version; do echo "$source=$version" >> "$out/system-sources"; echo "$package: https://launchpad.net/ubuntu/+source/$source/$version" >> "$notes/SOURCES.txt"; done
done

# The copyright files only refer to these.
cp -rL /usr/share/common-licenses "$notes/common-licenses"

# The one Tauri has just used.
tool=$(find ~/.cache/tauri -type f -name 'linuxdeploy-plugin-appimage*.AppImage' | head -1)
[ -n "$tool" ] || { echo "Tauri's linuxdeploy-plugin-appimage is gone from ~/.cache/tauri" >&2; exit 1; }
version=$(node -p "require('./package.json').version")
chmod +x "$tool"
# A fixed runtime, so that licences/appimage-runtime.txt and its sources stay true.
runtime=$PWD/src-tauri/target/appimage-runtime
curl -fsSL --retry 5 -o "$runtime" https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-x86_64
echo "2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d  $runtime" | sha256sum -c --quiet
export LDAI_RUNTIME_FILE=$runtime
# Tauri's AppRun is closed to other users, which the tool refuses.
chmod -R a+rX "$appdir"
(cd "$out" && rm -f ./*.AppImage && LDAI_OUTPUT="Meranti-$version-x86_64.AppImage" OUTPUT="Meranti-$version-x86_64.AppImage" ARCH=x86_64 "$tool" --appdir "$(basename "$appdir")")
ls -la "$out"
