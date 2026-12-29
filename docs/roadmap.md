# Roadmap
Only what is open, and what was left out on purpose. What is done is in `git log`, and what the app can do in `README.md`.

## Status (Dec 2026)
All features planned for v1 are built. Next: a release others can install.

## Next: a release
1. **Licence.** The user decides; suggested: GPL-3.0, or MIT.
2. **Notices** for bundled tools and libraries. So far: Tectonic MIT, texlab GPL-3.0, biber Artistic 2.0, libxcrypt LGPL 2.1+, the fonts Inter and JetBrains Mono OFL 1.1, KaTeX and its fonts MIT, spellbook MPL-2.0, ureq MIT or Apache-2.0, tex-fmt MIT, and the dictionaries, each with its licence beside it (German GPL-2.0 or 3.0, Italian GPL-3.0; the others are freer). Check what is packed inside the binaries.
3. **Arch package and AppImage.** Packagers strip programs, which may break biber's self-contained binary. An AppImage's library paths must not reach the system's `git`, `ssh` and `latexmk`.
4. **Other desktops and distributions.** So far only tried on one Arch machine with sway.
5. **The name.** No register of trademarks has been searched for Meranti.

## Later; ask before beginning
- Faster still: every pass rewrites the whole PDF, most of the time when figures are large (46 of 51 s in one thesis).
- Two files side by side; the app is built around one editor.
- Git: starting a rebase or a stash, finishing `git am`, discarding changes, amending, the history of one file.
- Correcting `\input` and the like when a file is renamed. One outline across `\include`d files.
- Headings that stay at the top while scrolling, a focus mode, searching the settings, reordering or pinning tabs, exporting settings.

## Not in v1
Real-time collaboration, Word-like editing, comparing PDFs between commits, GitHub pull requests, macOS and Windows, AI features. For scripts: cells, a debugger, looking at variables, installing packages.
