#!/usr/bin/env bash
# Download the tools bundled with the app into src-tauri/binaries:
#   tectonic        the LaTeX engine (static build, runs on any distribution)
#   tectonic-biber  bibliography tool for biblatex. Must stay at the version
#                   matching the biblatex in Tectonic's package bundle
#                   (biblatex 3.17 needs biber 2.17).
#   texlab          completion and outlines (static build)
# biber needs libcrypt.so.1, which many distributions no longer install, so
# that library is shipped next to it.
set -euo pipefail

host=$(rustc -vV | sed -n 's/^host: //p')
if [ "$host" != x86_64-unknown-linux-gnu ]; then
  echo "No pinned tools for $host yet" >&2
  exit 1
fi

dest="$(cd "$(dirname "$0")/.." && pwd)/src-tauri/binaries"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$dest/lib"

fetch() { # url sha256 file
  curl -fL --retry 3 -sS -o "$tmp/$3" "$1"
  echo "$2  $tmp/$3" | sha256sum -c --quiet -
}

fetch "https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%400.17.0/tectonic-0.17.0-x86_64-unknown-linux-musl.tar.gz" \
  8533d07f9ccbd7a65824b9e0459041bca34af1eb33daba48f59215593753a3b7 tectonic.tar.gz
fetch "https://sourceforge.net/projects/biblatex-biber/files/biblatex-biber/2.17/binaries/Linux/biber-linux_x86_64.tar.gz/download" \
  129d2e0332a57e985ffa253e5e9fbd28ef99af5a068d1b141145211969aa8999 biber.tar.gz
fetch "https://archive.archlinux.org/packages/l/libxcrypt-compat/libxcrypt-compat-4.5.2-1-x86_64.pkg.tar.zst" \
  89476037bf6a96561b86b8b61a2b1d5c34ea2d07036bc9427abdf799d57e934c libcrypt.tar.zst

fetch "https://github.com/latex-lsp/texlab/releases/download/v5.26.0/texlab-x86_64-alpine.tar.gz" \
  66ed15ef745076a2d50594a13badbb9e8d54dd4eda2e2bbcf2bf9f8d97d27896 texlab.tar.gz

tar -xzf "$tmp/texlab.tar.gz" -C "$tmp" texlab
tar -xzf "$tmp/tectonic.tar.gz" -C "$tmp" tectonic
tar -xzf "$tmp/biber.tar.gz" -C "$tmp" biber
tar --zstd -xf "$tmp/libcrypt.tar.zst" -C "$tmp" usr/lib

install -m 755 "$tmp/tectonic" "$dest/tectonic"
install -m 755 "$tmp/texlab" "$dest/texlab"
install -m 755 "$tmp/biber" "$dest/biber-bin"
install -m 755 "$tmp/usr/lib/libcrypt.so.1" "$dest/lib/libcrypt.so.1"
cat > "$dest/tectonic-biber" <<'EOF'
#!/bin/sh
dir=$(dirname "$(readlink -f "$0")")
LD_LIBRARY_PATH="$dir/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" exec "$dir/biber-bin" "$@"
EOF
chmod 755 "$dest/tectonic-biber"
echo "Tools installed in $dest"
