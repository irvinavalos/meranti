# Roadmap
Only what is open, and what was left out on purpose. What is done is in `git log`, and what the app can do in `docs/guide.md`.

## Status (Dec 2026)
All features planned for v1 are built, and it is released.

## Next
1. **What a QA round found missing** (Dec 2026): links and selecting text in the PDF; remembering its place; changing `\input` when a file is renamed, and moving files up; exporting settings and snippets; pasting tables and BibTeX; shortcuts for more commands.
2. **Other desktops and distributions.** Tried only with sway: on Arch, and the AppImage with the files of Ubuntu 22.04 and Fedora 44. Not yet with GNOME, KDE, X11 or NVIDIA.
3. **The name.** No register of trademarks has been searched for Meranti.
4. **`yay -S meranti-bin`.** Waits for the user to make an account on aur.archlinux.org with an SSH key. Then: a `PKGBUILD` that takes the package from the GitHub release, and a step in the release build that updates it.

## Later; ask before beginning
- Faster still: every pass rewrites the whole PDF, most of the time when figures are large (46 of 51 s in one thesis).
- Two files side by side; the app is built around one editor.
- Git: starting a rebase or a stash, finishing `git am`, amending, the history of one file.
- One outline across `\include`d files.
- Headings that stay at the top while scrolling, a focus mode, searching the settings, reordering or pinning tabs.

## Not in v1
Real-time collaboration, Word-like editing, comparing PDFs between commits, GitHub pull requests, macOS and Windows, AI features. For scripts: cells, a debugger, looking at variables, installing packages.
