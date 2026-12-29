# Packaging
`packaging/` and `.github/workflows/release.yml`. Read before changing either, or a bundled tool.

## Making a release
1. Set the same version in `package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json` and `packaging/arch/PKGBUILD`.
2. Push a tag `v<version>`. The workflow builds the AppImage, the archives of sources and the Arch package, and drafts a release.
3. Try both, then publish the draft by hand, with its `sources` files: the GPL and LGPL need them there.

A push to the branch `packaging` builds the same without a release.

## Notices
- `scripts/notices.mjs` writes `src-tauri/licences/app.txt` with every build: Rust crates and npm packages.
- The other files there are for `scripts/fetch-tools.sh`, written by hand. **When a tool there changes, so do its notice and `sources.tsv`.**
- Tectonic calls itself MIT, but contains dvipdfmx (GPL-2.0+) and parts under Apache-2.0, so the binary is GPL-3.0+. It stays a separate program.
- `packaging/sources.sh` downloads what has to be offered, about 650 MB, and fails if an address or a sum has changed.

## Quirks
- Nothing may strip `biber-bin`: it has an archive at its end. Hence `!strip` and `NO_STRIP`.
- The AppImage's runtime is pinned in `packaging/appimage.sh`; a new one needs a new `appimage-runtime.txt` and rows in `sources.tsv`.
- An AppImage runs only where glibc is as new as where it was built, so it's built on Ubuntu 22.04, the oldest with WebKitGTK 4.1.
- The AppImage's environment points at its own libraries. Start the user's programs with `outside::command`, never `Command::new`.
- `makepkg` with a branch as its source, in place of the tag, tries the PKGBUILD before a release.
