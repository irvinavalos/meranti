#!/usr/bin/env bash
# Download the tools bundled with the app into src-tauri/binaries:
#   tectonic        the LaTeX engine (static build, runs on any distribution)
#   tectonic-biber  bibliography tool for biblatex. Must stay at the version
#                   matching the biblatex in Tectonic's package bundle
#                   (biblatex 3.17 needs biber 2.17).
#   texlab          completion and outlines (static build)
#   dictionaries/   for checking spelling, with their licences
# biber needs libcrypt.so.1, which many distributions no longer install, so
# that library is shipped next to it, in an old build that runs with any glibc
# since 2.25.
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

# DOWNLOADS may name a folder that has the archives already, as when a package is built.
fetch() { # url sha256 file
  if [ -f "${DOWNLOADS:-/nowhere}/$3" ]; then
    cp "$DOWNLOADS/$3" "$tmp/$3"
  else
    curl -fL --retry 3 -sS -o "$tmp/$3" "$1"
  fi
  echo "$2  $tmp/$3" | sha256sum -c --quiet -
}

fetch "https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%400.17.0/tectonic-0.17.0-x86_64-unknown-linux-musl.tar.gz" \
  8533d07f9ccbd7a65824b9e0459041bca34af1eb33daba48f59215593753a3b7 tectonic.tar.gz
fetch "https://sourceforge.net/projects/biblatex-biber/files/biblatex-biber/2.17/binaries/Linux/biber-linux_x86_64.tar.gz/download" \
  129d2e0332a57e985ffa253e5e9fbd28ef99af5a068d1b141145211969aa8999 biber.tar.gz
fetch "https://launchpad.net/ubuntu/+archive/primary/+files/libcrypt1_4.4.27-1_amd64.deb" \
  3fa566e9f861a08736cbc5a97562d9d6e4f0c00450fbeafcb6d7583423b04a98 libcrypt.deb

fetch "https://github.com/latex-lsp/texlab/releases/download/v5.26.0/texlab-x86_64-alpine.tar.gz" \
  66ed15ef745076a2d50594a13badbb9e8d54dd4eda2e2bbcf2bf9f8d97d27896 texlab.tar.gz

tar -xzf "$tmp/texlab.tar.gz" -C "$tmp" texlab
tar -xzf "$tmp/tectonic.tar.gz" -C "$tmp" tectonic
tar -xzf "$tmp/biber.tar.gz" -C "$tmp" biber
ar p "$tmp/libcrypt.deb" data.tar.zst | tar --zstd -xf - -C "$tmp"

install -m 755 "$tmp/tectonic" "$dest/tectonic"
install -m 755 "$tmp/texlab" "$dest/texlab"
install -m 755 "$tmp/biber" "$dest/biber-bin"
install -m 755 "$tmp/lib/x86_64-linux-gnu/libcrypt.so.1" "$dest/lib/libcrypt.so.1"
# biber was also linked with libnsl.so.1, which Fedora and others leave out, but calls nothing
# in it. An empty library will do.
cc -shared -nostdlib -Wl,-soname,libnsl.so.1 -o "$dest/lib/libnsl.so.1" -x c /dev/null
cat > "$dest/tectonic-biber" <<'EOF'
#!/bin/sh
dir=$(dirname "$(readlink -f "$0")")
LD_LIBRARY_PATH="$dir/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" exec "$dir/biber-bin" "$@"
EOF
chmod 755 "$dest/tectonic-biber"

dictionary() { # language package version sha256
  fetch "https://registry.npmjs.org/dictionary-$2/-/dictionary-$2-$3.tgz" "$4" "$1.tgz"
  mkdir -p "$tmp/$1" "$dest/dictionaries"
  tar -xzf "$tmp/$1.tgz" -C "$tmp/$1" --strip-components=1
  install -m 644 "$tmp/$1/index.aff" "$dest/dictionaries/$1.aff"
  install -m 644 "$tmp/$1/index.dic" "$dest/dictionaries/$1.dic"
  install -m 644 "$tmp/$1/license" "$dest/dictionaries/$1.license.txt"
}
dictionary en-US en 4.0.0 160cba5e6c0230d43d70b0c929e498566ff2c3c4bcf840318d98ce28e31ee756
dictionary en-GB en-gb 3.0.0 67b3ac7f78c31408927b9e4e4f55bbd6a338ae6596a5c09bd937e471694fa218
dictionary es es 4.0.0 b46986527b23ff1a578d601db7f1e6dc80cc36b728fdcb6044b5212e12e202d5
dictionary de de 3.0.0 50b5640b33c276a49cc15f426f2d31ee5faf397f4a27e92b1678e77f43f8d14a
dictionary fr fr 3.0.0 b20ab69249881bc36b1dcdfbfd2df226660a7cecc95f2cf122714008b491c78e
dictionary pt-BR pt 4.0.0 644a05af5c6d2c16eea1093c7ac4c14b45637170cf5b3dd1c07ae0f13256b54d
dictionary it it 2.0.0 d004e1a9b9f41c262590164ba957bd75d376db8b9457e449b5dae60b4d020387
dictionary nl nl 2.0.0 4e041c4622e51aa4dc1fd3a2cc2816c43808b26edc0c51511d4f716cf022d936
echo "Tools installed in $dest"
