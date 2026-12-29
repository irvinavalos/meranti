#!/usr/bin/env bash
# Collects the source code that has to be offered with the bundled programs: every line of
# licences/sources.tsv for which it is required, or wise.  sources.sh <folder for the result>
set -euo pipefail
cd "$(dirname "$0")/.."
export out=${1:?folder}/sources-tools
mkdir -p "$out"

get() { # name version url sha256
  # Names repeat, and those in addresses can be plain "download".
  local file; file="$out/$(printf '%s-%s-%s' "$1" "$2" "${4:0:8}" | tr -c 'A-Za-z0-9.+_\n-' '_')"
  case ${3%/download} in *.tar.gz|*.tgz|*.crate) file+=.tar.gz ;; *.tar.xz) file+=.tar.xz ;; *.tar.bz2) file+=.tar.bz2 ;; *.zip) file+=.zip ;; esac
  [ -f "$file" ] && return
  curl -fsSL --retry 5 --retry-all-errors -A meranti-release -o "$file.part" "$3" || { echo "Couldn't get $3" >&2; return 1; }
  echo "$4  $file.part" | sha256sum -c --quiet - || { echo "Changed: $3" >&2; return 1; }
  mv "$file.part" "$file"
}
export -f get
awk -F'\t' 'NR > 1 && $5 ~ /required|precaution/ { printf "%s\0%s\0%s\0%s\0", $1, $2, $3, $4 }' src-tauri/licences/sources.tsv |
  xargs -0 -n 4 -P 4 bash -c 'get "$@"' _
cp src-tauri/licences/sources.tsv scripts/fetch-tools.sh "$out/"
echo "$(find "$out" -type f | wc -l) files, $(du -sh "$out" | cut -f1)"

# Of the system's libraries in the AppImage, when packaging/appimage.sh ran here. Launchpad has
# every version; Ubuntu's archive only the newest.
system() { # source=version
  local api=https://api.launchpad.net/1.0/ubuntu/+archive/primary entry urls
  entry=$(curl -fsS --retry 5 --retry-all-errors -G "$api" -d ws.op=getPublishedSources -d exact_match=true --data-urlencode "source_name=${1%%=*}" --data-urlencode "version=${1#*=}" | jq -r '.entries[0].self_link // empty')
  [ -n "$entry" ] || { echo "Launchpad doesn't have $1" >&2; return 1; }
  urls=$(curl -fsS --retry 5 --retry-all-errors "$entry?ws.op=sourceFileUrls" | jq -r '.[]')
  local folder=$1; mkdir -p "$folder"; cd "$folder"
  local url; for url in $urls; do curl -fsSL --retry 5 --retry-all-errors -o "$(basename "${url//%2B/+}")" "$url"; done
  # Every file has to be there, and be the one that the description names.
  sed -n '/^Checksums-Sha256:/,/^[^ ]/s/^ \([0-9a-f]\{64\}\) [0-9]* /\1  /p' ./*.dsc > sums
  [ -s sums ] && sha256sum -c --quiet sums && rm sums
}
export -f system
list=src-tauri/target/release/bundle/appimage/system-sources
if [ -f "$list" ]; then
  list=$(realpath "$list")
  mkdir -p "$out/../sources-system"
  cd "$out/../sources-system"
  sort -u "$list" | xargs -P 4 -I{} bash -euo pipefail -c 'system "$1"' _ {}
  echo "$(find . -name '*.dsc' | wc -l) of $(sort -u "$list" | wc -l) system sources, $(du -sh . | cut -f1)"
fi
